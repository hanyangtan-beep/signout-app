// Han Sign-out — Vertex AI Cloud Run proxy (us-central1).
//
// Security & clinical guardrails:
//   - Strict CORS: https://hanyangtan-beep.github.io only (plus localhost if ALLOW_LOCALHOST=true).
//   - Auth: verifies Google OAuth access token via userinfo, hashes canonical email with
//     `signout-gate:v1:`, and checks against the exact 7 BUILT_IN_ALLOWED digests from src/gate.js.
//   - PHI guard: blocks HKIDs, patient honorifics, HK phone numbers, DOB mentions, and accession
//     numbers with HTTP 400 before Vertex AI is ever called.
//   - Tiered routing + explicit thinking caps + automatic fallback on 403/429/503:
//       * intake / macro / extract -> gemini-3.5-flash-lite (LOW) -> gemini-helium (MINIMAL)
//       * label (Han Slide 768 px JPEG vision) -> gemini-helium (MINIMAL) -> gemini-3.5-flash-lite (LOW)
//       * block_key (Han Slide reconciliation) -> gemini-helium (LOW) -> gemini-3.8-flash (LOW)
//       * block_key_complex (multi-part escalation) -> gemini-4-neon (MEDIUM) -> gemini-helium (MEDIUM) -> gemini-3.8-flash (MEDIUM)
//       * proofread (biopsy/benign) -> gemini-helium (LOW) -> gemini-3.8-flash (LOW)
//       * proofread (cancer resection / biomarker) or audit ->
//           gemini-4-neon (MEDIUM) -> gemini-helium (MEDIUM) -> gemini-3.8-flash (MEDIUM)
//   - Zero prompt/image logging: stdout records only timing, model, token counts, and HTTP status.

import http from 'node:http';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { attachLiveVivaServer } from './live-viva.mjs';

const PORT = Number(process.env.PORT || 8080);
const PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || 'han-signout-app';
const VERTEX_LOCATION = process.env.VERTEX_LOCATION || 'global';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'https://hanyangtan-beep.github.io';
const ALLOW_LOCALHOST = process.env.ALLOW_LOCALHOST === 'true';
const MAX_BODY_BYTES = 128 * 1024; // 128 KB ceiling for text-only requests
const MAX_LABEL_BODY_BYTES = 1024 * 1024; // 1 MB ceiling for label/viewport vision requests
const MAX_IMAGE_BYTES = 768 * 1024; // 768 KB decoded image ceiling
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png']);

// Exact SHA-256 digests from src/gate.js (salted with "signout-gate:v1:").
export const BUILT_IN_ALLOWED = new Set(
  (process.env.ALLOWED_EMAIL_HASHES || [
    'f1affe86746a4d8e461fef5f1961910dd4f09e23b7cdb0c062036565708108e0',
    '4209ed95f6932b556ce4d6911b2d3d31723877b253ad50ac156096710e508fa7',
    '9f75c2117c0022709c3c07be3b1cfb546b2383f4cf91bd45d0babc5f6f75bf76',
    '01d0953041061cc52f50214eb3fd1c182db1c1def812bb96cfa5d29ea84af6a9',
    '648ff2ab33aa277eddbd5928f26539f77141e23fc6f2a02abda82bd108b7a093',
    'd1f9879157820c6ee00a67e40fabce322bb15e24452d92a7e88486e7c217b442',
    'b64c9f176b00a28bedd2c9e1cd34a913ee404e2921adb683e3539d60cb1a66ff'
  ].join(',')).split(',').map((s) => s.trim()).filter(Boolean)
);

const DIGEST_PREFIX = 'signout-gate:v1:';

// Mirrors src/gate.js canonicalEmail + emailDigest.
export function canonicalEmail(value) {
  const e = String(value ?? '').trim().toLowerCase();
  const at = e.lastIndexOf('@');
  if (at < 1 || at === e.length - 1) return e;
  let local = e.slice(0, at);
  let domain = e.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  if (domain === 'gmail.com') local = local.split('+')[0].replace(/\./g, '');
  return `${local}@${domain}`;
}

export function emailDigest(value) {
  const canon = canonicalEmail(value);
  if (!canon) return '';
  return crypto.createHash('sha256').update(DIGEST_PREFIX + canon).digest('hex');
}

// Mirrors src/docformat.js phiWarnings + src/suggest.js & Han Bridge v2 accession checks.
const HKID = /\b[A-Z]{1,2}\s?\d{6}\s?\([\dA]\)/i;
const HONORIFIC = /\b(Mr|Mrs|Ms|Miss|Mdm|Madam)\.?\s+[A-Z][a-z]+/;
const PHONE = /\b(\+?852[\s-]?)?[2-9]\d{3}[\s-]?\d{4}\b/;
const DOB = /\b(dob|date of birth|d\.o\.b)\b/i;
const ACCESSION = /\b[A-Z]{1,3}\s?\d{2}\s?[-/]\s?\d{4,6}\b/i;
const ACCESSION_COMPACT = /\b\d{2}[A-Z]{2}\d{5,6}\b/i;

export function checkPhi(text, { allowAccession = false } = {}) {
  const s = String(text || '');
  const hits = [];
  if (HKID.test(s)) hits.push('looks like an HKID');
  if (HONORIFIC.test(s)) hits.push('looks like a patient name');
  if (PHONE.test(s)) hits.push('looks like a phone number');
  if (DOB.test(s)) hits.push('mentions a date of birth');
  if (!allowAccession && (ACCESSION.test(s) || ACCESSION_COMPACT.test(s))) {
    hits.push('looks like an accession number');
  }
  return hits;
}

export function validateImage(image) {
  if (!image || typeof image !== 'object') return { ok: false, error: 'Invalid image payload.' };
  const mimeType = String(image.mimeType || '').trim().toLowerCase();
  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
    return { ok: false, error: 'Unsupported image MIME type (use image/jpeg or image/png).' };
  }
  const data = String(image.data || '').replace(/\s+/g, '');
  if (!data || !/^[A-Za-z0-9+/]+=*$/.test(data)) {
    return { ok: false, error: 'Image data must be valid base64.' };
  }
  const decodedBytes = Math.floor((data.length * 3) / 4);
  if (decodedBytes > MAX_IMAGE_BYTES) {
    return { ok: false, error: 'Image exceeds 768 KB decoded ceiling.' };
  }
  return { ok: true, image: { mimeType, data } };
}

function extraAllowedOrigins() {
  return String(process.env.EXTRA_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function isAllowedOrigin(origin) {
  const o = String(origin || '').trim().replace(/\/+$/, '');
  if (!o) return false;
  if (o === ALLOWED_ORIGIN.replace(/\/+$/, '')) return true;
  if (extraAllowedOrigins().includes(o)) return true;
  if ((ALLOW_LOCALHOST || process.env.ALLOW_LOCALHOST === 'true') && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) {
    return true;
  }
  return false;
}

/**
 * Ordered model fallback chain for each task + template kind + abstract modelTier.
 * Model IDs can be overridden via env vars without rebuilding the container.
 */
export function routeChain({ task = 'proofread', kind = '', modelTier = '' } = {}) {
  const flashLite = process.env.MODEL_FLASH_LITE || 'gemini-3.5-flash-lite';
  const helium = process.env.MODEL_HELIUM || 'gemini-helium';
  const flash38 = process.env.MODEL_FLASH_38 || 'gemini-3.8-flash';
  const neon = process.env.MODEL_NEON || 'gemini-4-neon';
  const carbon = process.env.MODEL_CARBON || 'gemini-4-carbon';

  const t = String(task).toLowerCase();
  const k = String(kind).toLowerCase();
  const tier = String(modelTier || '').trim().toLowerCase();
  const isComplex = k.includes('cancer') || k.includes('biomarker') || t === 'audit';

  if (t === 'exam_essay') {
    if (tier === 'neon') {
      return [
        { model: neon, thinkingLevel: 'HIGH', maxOutputTokens: 12000 },
        { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 },
        { model: flash38, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 }
      ];
    }
    if (tier === 'fast' || tier === 'flash') {
      return [
        { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 },
        { model: flash38, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 }
      ];
    }
    return [
      { model: carbon, thinkingLevel: 'HIGH', maxOutputTokens: 12000 },
      { model: neon, thinkingLevel: 'HIGH', maxOutputTokens: 12000 },
      { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 }
    ];
  }
  if (t === 'exam_viva_debrief') {
    if (tier === 'neon') {
      return [
        { model: neon, thinkingLevel: 'HIGH', maxOutputTokens: 8192 },
        { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 },
        { model: flash38, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 }
      ];
    }
    return [
      { model: carbon, thinkingLevel: 'HIGH', maxOutputTokens: 8192 },
      { model: neon, thinkingLevel: 'HIGH', maxOutputTokens: 8192 },
      { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 }
    ];
  }
  if (t === 'exam_mcq_emq') {
    if (tier === 'fast' || tier === 'flash') {
      return [
        { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 },
        { model: flash38, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 }
      ];
    }
    if (tier === 'neon') {
      return [
        { model: neon, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 },
        { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 }
      ];
    }
    return [
      { model: carbon, thinkingLevel: 'HIGH', maxOutputTokens: 8192 },
      { model: neon, thinkingLevel: 'HIGH', maxOutputTokens: 8192 },
      { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 }
    ];
  }
  if (t === 'exam_answer_diff' || t === 'exam_note_draft') {
    if (tier === 'highest') {
      return [
        { model: carbon, thinkingLevel: 'HIGH', maxOutputTokens: 4096 },
        { model: neon, thinkingLevel: 'MEDIUM', maxOutputTokens: 4096 },
        { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 4096 }
      ];
    }
    if (tier === 'fast' || tier === 'flash') {
      return [
        { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 4096 },
        { model: flash38, thinkingLevel: 'MEDIUM', maxOutputTokens: 4096 }
      ];
    }
    return [
      { model: neon, thinkingLevel: 'MEDIUM', maxOutputTokens: 4096 },
      { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 4096 },
      { model: flash38, thinkingLevel: 'MEDIUM', maxOutputTokens: 4096 }
    ];
  }

  if (t === 'label') {
    return [
      { model: helium, thinkingLevel: 'MINIMAL', maxOutputTokens: 1024 },
      { model: flashLite, thinkingLevel: 'LOW', maxOutputTokens: 1024 }
    ];
  }
  if (t === 'block_key') {
    return [
      { model: helium, thinkingLevel: 'LOW', maxOutputTokens: 2048 },
      { model: flash38, thinkingLevel: 'LOW', maxOutputTokens: 2048 }
    ];
  }
  if (t === 'block_key_complex') {
    return [
      { model: neon, thinkingLevel: 'MEDIUM', maxOutputTokens: 4096 },
      { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 4096 },
      { model: flash38, thinkingLevel: 'MEDIUM', maxOutputTokens: 4096 }
    ];
  }
  if (t === 'intake' || t === 'macro' || t === 'extract') {
    return [
      { model: flashLite, thinkingLevel: 'LOW', maxOutputTokens: 2048 },
      { model: helium, thinkingLevel: 'MINIMAL', maxOutputTokens: 4096 }
    ];
  }
  if (t === 'review_chat') {
    if (tier === 'fast' || tier === 'flash') {
      return [
        { model: helium, thinkingLevel: 'LOW', maxOutputTokens: 8192 },
        { model: flash38, thinkingLevel: 'LOW', maxOutputTokens: 8192 }
      ];
    }
    return [
      { model: neon, thinkingLevel: 'HIGH', maxOutputTokens: 16384 },
      { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 12000 },
      { model: flash38, thinkingLevel: 'MEDIUM', maxOutputTokens: 12000 }
    ];
  }
  if (isComplex) {
    return [
      { model: neon, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 },
      { model: helium, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 },
      { model: flash38, thinkingLevel: 'MEDIUM', maxOutputTokens: 8192 }
    ];
  }
  return [
    { model: helium, thinkingLevel: 'LOW', maxOutputTokens: 4096 },
    { model: flash38, thinkingLevel: 'LOW', maxOutputTokens: 4096 }
  ];
}

function isRetryableError(err) {
  const status = Number(err?.status || err?.code || 0);
  const msg = String(err?.message || err || '');
  return status === 403 || status === 429 || status === 500 || status === 503 || status === 504
    || /\b(403|429|500|503|504|PERMISSION_DENIED|RESOURCE_EXHAUSTED|UNAVAILABLE)\b/.test(msg);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Execute against Vertex AI with automatic fallback across the route chain. */
export async function callWithFallback(aiClient, { task, kind, modelTier = '', system, prompt, image = null, responseSchema, maxOutputTokens, thinkingLevel }) {
  const chain = routeChain({ task, kind, modelTier });
  const errors = [];
  const contents = image
    ? [{ text: prompt }, { inlineData: { mimeType: image.mimeType, data: image.data } }]
    : prompt;

  for (let i = 0; i < chain.length; i++) {
    const step = chain[i];
    let level = thinkingLevel && ['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'].includes(thinkingLevel) ? thinkingLevel : step.thinkingLevel;
    if (level === 'MINIMAL' && !/helium/i.test(step.model)) level = 'LOW';
    const cap = Math.min(Number(maxOutputTokens) || step.maxOutputTokens, 16384);

    // Try up to 2 attempts on the primary model for transient 403/429 before stepping down.
    const attempts = i === 0 ? 2 : 1;
    for (let a = 0; a < attempts; a++) {
      const start = Date.now();
      try {
        const config = {
          maxOutputTokens: cap,
          thinkingConfig: { thinkingLevel: level }
        };
        if (system) config.systemInstruction = system;
        if (responseSchema) {
          config.responseMimeType = 'application/json';
          config.responseSchema = responseSchema;
        }
        const res = await aiClient.models.generateContent({
          model: step.model,
          contents,
          config
        });
        const ms = Date.now() - start;
        const u = res.usageMetadata || {};
        const finishReason = String(res.candidates?.[0]?.finishReason || '');
        return {
          text: res.text || '',
          model: step.model,
          thinkingLevel: level,
          fallbackUsed: i > 0,
          ...(finishReason ? { finishReason } : {}),
          seconds: Math.round((ms / 1000) * 10) / 10,
          usage: {
            promptTokens: u.promptTokenCount || 0,
            outputTokens: u.candidatesTokenCount || 0,
            thinkingTokens: u.thoughtsTokenCount || 0
          }
        };
      } catch (err) {
        errors.push(`${step.model}: ${err?.status || ''} ${String(err?.message || err).slice(0, 140)}`);
        if (!isRetryableError(err)) throw err;
        if (a + 1 < attempts) await sleep(400);
      }
    }
  }

  const finalErr = new Error(`All Vertex AI routes failed (${errors.join(' | ')})`);
  finalErr.status = 502;
  throw finalErr;
}

/** Verify Google OAuth access token and match SHA-256 digest against BUILT_IN_ALLOWED. */
export async function verifyGoogleToken(authHeader, fetchImpl = globalThis.fetch) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(authHeader || '').trim());
  if (!m) return { ok: false, status: 401, error: 'Missing Bearer token.' };
  const headers = { Authorization: `Bearer ${m[1]}` };

  let email = '';
  let verified = true;
  let authed = false;

  // Browser tokens from src/gauth.js carry Drive + Sheets scopes (not userinfo.email),
  // so check Drive about first and fall back to oauth2/v3/userinfo for gcloud CLI tokens.
  const driveRes = await fetchImpl('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers }).catch(() => null);
  if (driveRes?.ok) {
    authed = true;
    const data = await driveRes.json().catch(() => null);
    email = data?.user?.emailAddress || '';
  }

  if (!email) {
    const infoRes = await fetchImpl('https://www.googleapis.com/oauth2/v3/userinfo', { headers }).catch(() => null);
    if (infoRes?.ok) {
      authed = true;
      const info = await infoRes.json().catch(() => null);
      email = info?.email || '';
      if (info?.email_verified === false) verified = false;
    }
  }

  if (!authed) return { ok: false, status: 401, error: 'Invalid or expired Google token.' };
  if (!email || !verified) return { ok: false, status: 403, error: 'Unverified Google account.' };

  const digest = emailDigest(email);
  if (!BUILT_IN_ALLOWED.has(digest)) {
    return { ok: false, status: 403, error: 'Account is not on the Han Sign-out allow-list.' };
  }
  return { ok: true, digest };
}

function readJsonBody(req, maxBytes = MAX_LABEL_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Request payload too large.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        resolve({ body: parsed, bytes: total });
      } catch {
        reject(Object.assign(new Error('Invalid JSON body.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data, origin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  };
  headers['X-Content-Type-Options'] = 'nosniff';
  if (origin && isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers.Vary = 'Origin';
  }
  res.writeHead(status, headers);
  res.end(JSON.stringify(data));
}

function buildSpeechConfig(body) {
  if (Array.isArray(body?.speakers) && body.speakers.length >= 2) {
    const speakerVoiceConfigs = body.speakers
      .slice(0, 4)
      .map((s) => ({
        speaker: String(s?.speaker || '').trim(),
        voiceConfig: { prebuiltVoiceConfig: { voiceName: String(s?.voiceName || 'Kore').trim() } }
      }))
      .filter((s) => s.speaker);
    if (speakerVoiceConfigs.length >= 2) {
      return { multiSpeakerVoiceConfig: { speakerVoiceConfigs } };
    }
  }
  if (typeof body?.voiceName === 'string' && body.voiceName.trim()) {
    return { voiceConfig: { prebuiltVoiceConfig: { voiceName: body.voiceName.trim() } } };
  }
  return null;
}

export function createServer({ aiClient, verifyToken = verifyGoogleToken, liveOptions = {} } = {}) {
  const ai = aiClient || new GoogleGenAI({ vertexai: true, project: PROJECT_ID, location: VERTEX_LOCATION });

  const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin || '';
    const url = new URL(req.url || '/', 'http://localhost');

    if (req.method === 'OPTIONS') {
      if (!isAllowedOrigin(origin)) return sendJson(res, 403, { error: 'Origin not allowed.' });
      res.writeHead(204, {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '3600',
        Vary: 'Origin'
      });
      res.end();
      return;
    }

    if (origin && !isAllowedOrigin(origin)) {
      return sendJson(res, 403, { error: 'Origin not allowed.' });
    }

    if (url.pathname === '/healthz' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true }, origin);
    }

    const auth = await verifyToken(req.headers.authorization);
    if (!auth.ok) {
      return sendJson(res, auth.status, { error: auth.error }, origin);
    }

    if (url.pathname === '/v1/status' && req.method === 'GET') {
      return sendJson(res, 200, {
        app: 'signout-vertex-proxy',
        version: '2.0.0',
        ready: true,
        project: PROJECT_ID,
        location: VERTEX_LOCATION,
        vertexTiers: ['fast', 'neon', 'highest', 'live'],
        capabilities: ['ai', 'exam_rest', 'live_viva', 'tts', 'embed'],
        liveModel: process.env.MODEL_LIVE || 'gemini-4-live',
        ttsModel: process.env.MODEL_TTS || 'gemini-3.8-flash-tts',
        embedModel: process.env.MODEL_EMBED || 'gemini-embedding-2',
        routes: {
          extract: routeChain({ task: 'extract' }).map((r) => `${r.model}:${r.thinkingLevel}`),
          label: routeChain({ task: 'label' }).map((r) => `${r.model}:${r.thinkingLevel}`),
          blockKey: routeChain({ task: 'block_key' }).map((r) => `${r.model}:${r.thinkingLevel}`),
          blockKeyComplex: routeChain({ task: 'block_key_complex' }).map((r) => `${r.model}:${r.thinkingLevel}`),
          proofreadBiopsy: routeChain({ task: 'proofread', kind: 'biopsy' }).map((r) => `${r.model}:${r.thinkingLevel}`),
          proofreadCancer: routeChain({ task: 'proofread', kind: 'cancer resection' }).map((r) => `${r.model}:${r.thinkingLevel}`)
        },
        examRoutes: {
          examEssay: routeChain({ task: 'exam_essay' }).map((r) => `${r.model}:${r.thinkingLevel}`),
          examVivaDebrief: routeChain({ task: 'exam_viva_debrief' }).map((r) => `${r.model}:${r.thinkingLevel}`),
          examMcqEmq: routeChain({ task: 'exam_mcq_emq' }).map((r) => `${r.model}:${r.thinkingLevel}`),
          examAnswerDiff: routeChain({ task: 'exam_answer_diff' }).map((r) => `${r.model}:${r.thinkingLevel}`),
          examNoteDraft: routeChain({ task: 'exam_note_draft' }).map((r) => `${r.model}:${r.thinkingLevel}`)
        }
      }, origin);
    }

    if (url.pathname === '/v1/ai' && req.method === 'POST') {
      try {
        const { body, bytes } = await readJsonBody(req);
        const task = String(body.task || 'proofread').toLowerCase();
        const isLabel = task === 'label';
        const isExam = task.startsWith('exam_');
        const imageAllowed = isLabel || isExam;
        if (!imageAllowed && bytes > MAX_BODY_BYTES) {
          return sendJson(res, 413, { error: 'Request payload too large.' }, origin);
        }
        if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
          return sendJson(res, 400, { error: 'Missing prompt.' }, origin);
        }
        let validImage = null;
        if (body.image != null) {
          if (!imageAllowed) {
            return sendJson(res, 400, { error: 'Image payloads are only allowed for task "label" or "exam_*" tasks.' }, origin);
          }
          const checked = validateImage(body.image);
          if (!checked.ok) {
            return sendJson(res, 400, { error: checked.error }, origin);
          }
          validImage = checked.image;
        }
        const phiHits = checkPhi(`${body.prompt}\n${body.system || ''}`, { allowAccession: isLabel });
        if (phiHits.length) {
          return sendJson(res, 400, { error: `Blocked by PHI guard: ${phiHits.join(', ')}.` }, origin);
        }

        const out = await callWithFallback(ai, {
          task,
          kind: body.kind || '',
          modelTier: typeof body.modelTier === 'string' ? body.modelTier : '',
          system: typeof body.system === 'string' ? body.system : '',
          prompt: body.prompt,
          image: validImage,
          responseSchema: body.responseSchema || null,
          maxOutputTokens: body.maxOutputTokens,
          thinkingLevel: body.thinkingLevel
        });

        // Metadata-only audit log (never logs report text, image bytes, or user email).
        console.log(JSON.stringify({
          ts: new Date().toISOString(),
          task,
          kind: body.kind || '',
          modelTier: typeof body.modelTier === 'string' ? body.modelTier : '',
          hasImage: Boolean(validImage),
          model: out.model,
          thinkingLevel: out.thinkingLevel,
          fallbackUsed: out.fallbackUsed,
          seconds: out.seconds,
          usage: out.usage,
          status: 200
        }));

        return sendJson(res, 200, out, origin);
      } catch (err) {
        const status = Number(err?.status || 500);
        console.error(JSON.stringify({ ts: new Date().toISOString(), status, error: String(err?.message || err).slice(0, 200) }));
        return sendJson(res, status, { error: err?.message || 'Vertex AI request failed.' }, origin);
      }
    }

    if (url.pathname === '/v1/tts' && req.method === 'POST') {
      try {
        const { body } = await readJsonBody(req, MAX_BODY_BYTES);
        const text = typeof body.prompt === 'string' ? body.prompt.trim() : (typeof body.text === 'string' ? body.text.trim() : '');
        if (!text) {
          return sendJson(res, 400, { error: 'Missing prompt or text for TTS.' }, origin);
        }
        const phiHits = checkPhi(text, { allowAccession: false });
        if (phiHits.length) {
          return sendJson(res, 400, { error: `Blocked by PHI guard: ${phiHits.join(', ')}.` }, origin);
        }
        const model = process.env.MODEL_TTS || 'gemini-3.8-flash-tts';
        const speechConfig = buildSpeechConfig(body);
        const start = Date.now();
        const resTts = await ai.models.generateContent({
          model,
          contents: text,
          config: {
            responseModalities: ['AUDIO'],
            ...(speechConfig ? { speechConfig } : {})
          }
        });
        const parts = resTts?.candidates?.[0]?.content?.parts || [];
        const audioPart = parts.find((p) => p?.inlineData?.data && String(p.inlineData.mimeType || '').startsWith('audio/'));
        if (!audioPart) {
          return sendJson(res, 502, { error: 'TTS model returned no audio data.' }, origin);
        }
        const seconds = Math.round(((Date.now() - start) / 1000) * 10) / 10;
        const u = resTts.usageMetadata || {};
        console.log(JSON.stringify({ ts: new Date().toISOString(), task: 'exam_audio_digest', model, seconds, status: 200 }));
        return sendJson(res, 200, {
          audio: { mimeType: audioPart.inlineData.mimeType, data: audioPart.inlineData.data },
          model,
          seconds,
          usage: { promptTokens: u.promptTokenCount || 0, outputTokens: u.candidatesTokenCount || 0 }
        }, origin);
      } catch (err) {
        const status = Number(err?.status || 500);
        console.error(JSON.stringify({ ts: new Date().toISOString(), task: 'exam_audio_digest', status, error: String(err?.message || err).slice(0, 200) }));
        return sendJson(res, status, { error: err?.message || 'Vertex AI TTS request failed.' }, origin);
      }
    }

    if (url.pathname === '/v1/embed' && req.method === 'POST') {
      try {
        const { body, bytes } = await readJsonBody(req, MAX_LABEL_BODY_BYTES);
        const texts = Array.isArray(body.texts)
          ? body.texts.map((t) => String(t ?? '').trim()).filter(Boolean)
          : (typeof body.text === 'string' && body.text.trim() ? [body.text.trim()] : []);
        let validImage = null;
        if (body.image != null) {
          const checked = validateImage(body.image);
          if (!checked.ok) {
            return sendJson(res, 400, { error: checked.error }, origin);
          }
          validImage = checked.image;
        } else if (bytes > MAX_BODY_BYTES) {
          return sendJson(res, 413, { error: 'Request payload too large.' }, origin);
        }
        if (!texts.length && !validImage) {
          return sendJson(res, 400, { error: 'Provide text, texts, or image to embed.' }, origin);
        }
        const phiHits = checkPhi(texts.join('\n'), { allowAccession: false });
        if (phiHits.length) {
          return sendJson(res, 400, { error: `Blocked by PHI guard: ${phiHits.join(', ')}.` }, origin);
        }
        const model = process.env.MODEL_EMBED || 'gemini-embedding-2';
        const config = {};
        if (body.outputDimensionality != null) {
          const dims = Number(body.outputDimensionality);
          if (!Number.isInteger(dims) || dims < 256 || dims > 3072) {
            return sendJson(res, 400, { error: 'outputDimensionality must be an integer between 256 and 3072.' }, origin);
          }
          config.outputDimensionality = dims;
        }
        if (typeof body.taskType === 'string' && body.taskType.trim()) {
          config.taskType = body.taskType.trim();
        }
        const contents = validImage
          ? [
              ...texts.map((t) => ({ text: t })),
              { inlineData: { mimeType: validImage.mimeType, data: validImage.data } }
            ]
          : texts;
        const start = Date.now();
        const resEmb = await ai.models.embedContent({ model, contents, config });
        const embeddings = (resEmb?.embeddings || (resEmb?.embedding ? [resEmb.embedding] : []))
          .map((e) => e?.values || []);
        const seconds = Math.round(((Date.now() - start) / 1000) * 10) / 10;
        const dimensions = embeddings[0]?.length || 0;
        console.log(JSON.stringify({
          ts: new Date().toISOString(),
          task: 'exam_multimodal_embed',
          model,
          count: embeddings.length,
          dimensions,
          hasImage: Boolean(validImage),
          seconds,
          status: 200
        }));
        return sendJson(res, 200, { embeddings, model, dimensions, seconds }, origin);
      } catch (err) {
        const status = Number(err?.status || 500);
        console.error(JSON.stringify({ ts: new Date().toISOString(), task: 'exam_multimodal_embed', status, error: String(err?.message || err).slice(0, 200) }));
        return sendJson(res, status, { error: err?.message || 'Vertex AI embed request failed.' }, origin);
      }
    }

    return sendJson(res, 404, { error: 'Not found.' }, origin);
  });

  const wss = attachLiveVivaServer(server, {
    ai,
    verifyToken,
    isAllowedOrigin,
    checkPhi,
    validateImage,
    ...liveOptions
  });
  server.on('close', () => wss.close());

  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createServer();
  server.listen(PORT, () => {
    console.log(JSON.stringify({ ts: new Date().toISOString(), event: 'listening', port: PORT, project: PROJECT_ID, location: VERTEX_LOCATION, origin: ALLOWED_ORIGIN }));
  });
}
