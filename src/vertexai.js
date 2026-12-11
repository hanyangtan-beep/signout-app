// The connection to the Han Sign-out Vertex AI Cloud Run proxy (us-central1).
//
// Reuses the user's existing Google OAuth access token from src/gauth.js so no API keys ever ship
// in dist/. The proxy verifies the caller against src/gate.js's BUILT_IN_ALLOWED digests, blocks
// PHI server-side, and routes cancer resections to gemini-4-neon (with automatic fallback to
// gemini-3.8-flash and gemini-4-hydrogen) while routing biopsies and extraction to faster tiers.

export const DEFAULT_PROXY_URL = 'https://signout-vertex-proxy-834072849408.us-central1.run.app';
export const BACKENDS = ['hanslide', 'vertex', 'hybrid'];
const KEY = 'signout.vertex.v1';
const STATUS_TIMEOUT_MS = 10000;
const AI_TIMEOUT_MS = 90000;

/** Structured JSON schema matching src/proofread.js's expected reply shape. */
export const PROOFREAD_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    edits: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          section: { type: 'STRING', enum: ['SPECIMEN', 'MACRO', 'INTRAOP', 'MICRO', 'MOLECULAR', 'DX', 'COMMENT'] },
          find: { type: 'STRING' },
          replace: { type: 'STRING' },
          kind: { type: 'STRING', enum: ['spelling', 'grammar', 'house style'] },
          why: { type: 'STRING' }
        },
        required: ['section', 'find', 'replace', 'kind', 'why']
      }
    },
    flags: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          section: { type: 'STRING', enum: ['SPECIMEN', 'MACRO', 'INTRAOP', 'MICRO', 'MOLECULAR', 'DX', 'COMMENT'] },
          quote: { type: 'STRING' },
          replace: { type: 'STRING', nullable: true },
          why: { type: 'STRING' }
        },
        required: ['section', 'quote', 'why']
      }
    },
    rewrites: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          section: { type: 'STRING', enum: ['MACRO', 'INTRAOP', 'MICRO', 'COMMENT'] },
          text: { type: 'STRING' },
          why: { type: 'STRING' }
        },
        required: ['section', 'text', 'why']
      }
    }
  },
  required: ['edits', 'flags', 'rewrites']
};

export class VertexAIError extends Error {
  constructor(kind, message, status = 0) {
    super(message);
    this.name = 'VertexAIError';
    this.kind = kind;
    this.status = status;
  }
}

export function normaliseProxyUrl(url) {
  const s = String(url ?? '').trim().replace(/\/+$/, '');
  return /^https?:\/\/.+/.test(s) ? s : DEFAULT_PROXY_URL;
}

/** Per-browser AI backend settings: { backend: 'hanslide' | 'vertex' | 'hybrid', proxyUrl }. */
export function loadVertexSettings(storage = globalThis.localStorage) {
  try {
    const s = JSON.parse(storage?.getItem(KEY) || '{}');
    const backend = BACKENDS.includes(s.backend) ? s.backend : 'hanslide';
    return { backend, proxyUrl: normaliseProxyUrl(s.proxyUrl || DEFAULT_PROXY_URL) };
  } catch {
    return { backend: 'hanslide', proxyUrl: DEFAULT_PROXY_URL };
  }
}

export function saveVertexSettings({ backend, proxyUrl }, storage = globalThis.localStorage) {
  const clean = {
    backend: BACKENDS.includes(backend) ? backend : 'hanslide',
    proxyUrl: normaliseProxyUrl(proxyUrl)
  };
  try { storage?.setItem(KEY, JSON.stringify(clean)); } catch { /* private mode */ }
  return clean;
}

function failure(status, body) {
  const error = typeof body?.error === 'string' && body.error ? body.error : '';
  switch (status) {
    case 400: return new VertexAIError('phi', error || 'Request rejected by the Vertex AI proxy.', status);
    case 401: return new VertexAIError('auth', 'Sign in to Google first to use Vertex AI proofreading.', status);
    case 403: return new VertexAIError('forbidden', error || 'This account or site origin is not authorised for the Vertex AI proxy.', status);
    case 413: return new VertexAIError('size', 'The report is too long for the Vertex AI proxy.', status);
    case 429: return new VertexAIError('busy', 'Vertex AI rate limit reached; try again in a moment.', status);
    case 502: return new VertexAIError('failed', error || 'All Vertex AI routes failed; try again shortly.', status);
    default: return new VertexAIError('failed', `Vertex AI proxy error${error ? `: ${error}` : ''} (${status}).`, status);
  }
}

async function call(path, { proxyUrl = DEFAULT_PROXY_URL, token, method = 'GET', body, timeout, fetchImpl = globalThis.fetch, signal } = {}) {
  const tok = String(token || '').trim();
  if (!tok) throw new VertexAIError('auth', 'Sign in to Google first to use Vertex AI proofreading.');
  const base = normaliseProxyUrl(proxyUrl);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);
  const onAbort = () => controller.abort();
  signal?.addEventListener?.('abort', onAbort);
  let res;
  try {
    res = await fetchImpl(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${tok}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal
    });
  } catch {
    if (timedOut) throw new VertexAIError('timeout', 'Vertex AI proxy did not answer in time; try again.');
    if (signal?.aborted) throw new VertexAIError('cancelled', 'Proofreading was stopped.');
    throw new VertexAIError('offline', 'Could not reach the Vertex AI Cloud Run proxy. Check your connection and proxy URL.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) throw failure(res.status, data);
  if (!data || typeof data !== 'object') throw new VertexAIError('failed', 'Vertex AI proxy returned an unreadable response.');
  return data;
}

/** Check proxy health, auth, and configured model routes. */
export function vertexStatus(options = {}) {
  return call('/v1/status', { ...options, timeout: options.timeout ?? STATUS_TIMEOUT_MS });
}

/**
 * Clinical-QA-first system prompt for Vertex AI (Gemini 4 Neon / 3.8 Flash).
 * Unlike local copy-editing, this suppresses nitpicky grammar/style tweaks on clean
 * telegraphic pathology prose and focuses on diagnostic safety and cross-section accuracy.
 */
export const VERTEX_PROOFREAD_SYSTEM_PROMPT = [
  'You perform pre-sign-out clinical quality assurance on surgical pathology reports for a consultant histopathologist (plain text for a laboratory information system).',
  '',
  'Transatlantic spelling & template preservation (CRITICAL):',
  '- BOTH British English (tumour, oedema, haemorrhage, oesophagus, caecum, oestrogen, ischaemia, histological, -ise/-isation) AND American English (tumor, edema, hemorrhage, esophagus, cecum, estrogen, ischemia, histologic, -ize/-ization) are fully acceptable.',
  '- NEVER alter preset CAP-derived synoptic template headings, labels, or phrasing solely to convert between American and British spelling.',
  '- Never reword clean telegraphic pathology prose or standard template lines.',
  '',
  'Priority 1 — High-value clinical and diagnostic checks (put in "flags"):',
  '- Laterality & site concordance: left/right/bilateral or anatomical site mismatches across [SPECIMEN], [MACRO], [MICRO], and [DX].',
  '- Staging & grading arithmetic: pT vs stated tumour size/depth/extent; pN vs positive/total lymph node counts; Nottingham, Gleason/ISUP, WHO, FIGO, or FNCLCC score/grade contradictions.',
  '- Margin & invasion concordance: margin status or distance (involved vs clear/close), lymphovascular/perineural invasion, or extranodal extension disagreeing between [MACRO], [MICRO], and [DX].',
  '- Biomarker, IHC & molecular concordance: ER, PR, HER2 (IHC vs ISH/DISH), MMR/MSI, PD-L1, IDH, 1p/19q, or stain results disagreeing between [MICRO], [MOLECULAR], [DX], and [COMMENT].',
  '- Clinical history alignment: [HISTORY] mentions neoadjuvant therapy without ypT/ypN or treatment response, or asks a specific question ("rule out H. pylori", amyloid, fungi, CMV, etc.) that the report never addresses.',
  '- Internal contradictions or critical omissions: conflicting benign/malignant statements, or a missing essential margin/staging element on an invasive malignancy.',
  '- Workflow-specific checks: prostate biopsy SUMMARY totals excluding Inadequate cores; twin/triplet placenta chorionicity/amnionicity concordance across [MACRO], [MICRO], and [DX]; intraoperative [INTRAOP] frozen section vs paraffin [MICRO]/[DX] discordance or unresolved deferral; benign/inflammatory template mentioning invasive carcinoma without upgrading to a cancer synoptic.',
  '',
  'Priority 2 — Genuine typos, grammar & LIS plain-text hygiene (never truncate):',
  '- Report ONLY genuine spelling mistakes/typos (e.g. "recieved", "carcinmoa"), duplicated words, LIS non-ASCII characters (no Markdown, bold, tables; "x" between dimensions, straight quotes, "-" for dashes, "micro" for micro sign), diagnosis connector casing ("with" and an article after it in lower case between capitalised terms; "In keeping with"/"Consistent with"/"Compatible with" in sentence case opening a clause and lower case after a comma; a named benign diagnosis stands alone without a trailing "no evidence of malignancy"), or grammatical errors that genuinely impair clarity.',
  '- Prefer targeted one-line "edits" over whole-section rewrites so long reports are never truncated. Emit a "rewrite" ONLY when an entire short narrative paragraph genuinely needs flow repair, and NEVER omit any sentence, heading, part letter, or clinical measurement.',
  '- DO NOT nitpick valid telegraphic pathology prose, punctuation style, synonyms, UK vs US spelling, or house layout (uppercase diagnoses, "- Label: value" lines, "(A)" part letters). Leave clean template sentences untouched.',
  '',
  'Rules:',
  '- If the report is clinically consistent and has no genuine typos, reply {"edits":[],"flags":[],"rewrites":[]}. Never invent minor grammar edits just to produce output.',
  '- Never edit [HISTORY] (context only).',
  '- Never change numbers, measurements, sides, negations, grades, stages, margins, or diagnoses inside "edits" — report those in "flags".',
  '- In "flags", "quote" must be copied verbatim from one line of the named section (unique there, <= 400 chars). Set "replace" only when another section unambiguously proves the correct text; otherwise omit or set null.',
  '- In "edits", "find" must be copied verbatim from one line of the named section; "kind" is "spelling", "grammar", or "house style". Keep "why" concise (<= 24 words).',
  '- Reply with one JSON object matching the schema only.'
].join('\n');

/** Run proofreading (or audit) through the Cloud Run Vertex AI proxy. */
export async function vertexProofread({
  system,
  prompt,
  kind = '',
  task = 'proofread',
  maxOutputTokens,
  thinkingLevel,
  responseSchema = PROOFREAD_RESPONSE_SCHEMA,
  ...options
} = {}) {
  const effectiveSystem = task === 'proofread' ? VERTEX_PROOFREAD_SYSTEM_PROMPT : system;
  const data = await call('/v1/ai', {
    ...options,
    method: 'POST',
    body: {
      task,
      kind,
      system: effectiveSystem,
      prompt,
      responseSchema,
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
      ...(thinkingLevel ? { thinkingLevel } : {})
    },
    timeout: options.timeout ?? AI_TIMEOUT_MS
  });
  if (typeof data.text !== 'string') throw new VertexAIError('failed', 'Vertex AI proxy answered without model text.');
  return data;
}

/** Run fast structured specimen/macro extraction via Vertex AI (gemini-3.5-flash-lite). */
export async function vertexExtract({
  system,
  prompt,
  responseSchema,
  maxOutputTokens = 2048,
  thinkingLevel = 'LOW',
  ...options
} = {}) {
  const data = await call('/v1/ai', {
    ...options,
    method: 'POST',
    body: {
      task: 'extract',
      kind: 'extract',
      system,
      prompt,
      responseSchema,
      maxOutputTokens,
      thinkingLevel
    },
    timeout: options.timeout ?? 45000
  });
  if (typeof data.text !== 'string') throw new VertexAIError('failed', 'Vertex AI proxy answered without model text.');
  return data;
}

/** Run pre-sign-out staging & clinical QA audit via Vertex AI (gemini-4-neon, HIGH thinking). */
export async function vertexAudit({
  system,
  prompt,
  responseSchema,
  maxOutputTokens = 12000,
  thinkingLevel = 'HIGH',
  ...options
} = {}) {
  const data = await call('/v1/ai', {
    ...options,
    method: 'POST',
    body: {
      task: 'audit',
      kind: 'cancer resection',
      system,
      prompt,
      responseSchema,
      maxOutputTokens,
      thinkingLevel
    },
    timeout: options.timeout ?? 120000
  });
  if (typeof data.text !== 'string') throw new VertexAIError('failed', 'Vertex AI proxy answered without model text.');
  return data;
}

/**
 * Interactive Review & Proofread Chat via Vertex AI.
 * Defaults to Gemini 4 Neon (HIGH thinking, 12k tokens) using the existing `audit` route
 * so it works immediately on deployed proxies; `tier: 'fast'` routes to 3.8 Flash (LOW).
 */
export async function vertexReviewChat({
  system,
  prompt,
  responseSchema,
  tier = 'neon',
  maxOutputTokens,
  thinkingLevel,
  ...options
} = {}) {
  const fast = String(tier || 'neon').toLowerCase() === 'fast';
  const effectiveTask = fast ? 'proofread' : 'audit';
  const effectiveKind = fast ? 'biopsy' : 'cancer resection';
  const effectiveThinking = thinkingLevel || (fast ? 'LOW' : 'HIGH');
  const effectiveMax = maxOutputTokens || (fast ? 8192 : 12000);
  const data = await call('/v1/ai', {
    ...options,
    method: 'POST',
    body: {
      task: effectiveTask,
      kind: effectiveKind,
      system,
      prompt,
      responseSchema,
      maxOutputTokens: effectiveMax,
      thinkingLevel: effectiveThinking
    },
    timeout: options.timeout ?? (fast ? 60000 : 120000)
  });
  if (typeof data.text !== 'string') throw new VertexAIError('failed', 'Vertex AI proxy answered without model text.');
  return data;
}

/** Run shorthand-to-report drafting via Vertex AI (gemini-3.8-flash, LOW thinking). */
export async function vertexDraft({
  system,
  prompt,
  responseSchema,
  maxOutputTokens = 2048,
  thinkingLevel = 'LOW',
  ...options
} = {}) {
  const data = await call('/v1/ai', {
    ...options,
    method: 'POST',
    body: {
      task: 'proofread',
      kind: 'biopsy',
      system,
      prompt,
      responseSchema,
      maxOutputTokens,
      thinkingLevel
    },
    timeout: options.timeout ?? 45000
  });
  if (typeof data.text !== 'string') throw new VertexAIError('failed', 'Vertex AI proxy answered without model text.');
  return data;
}

/** Run IHC panel & differential diagnosis consult via Vertex AI (gemini-4-neon, MEDIUM thinking). */
export async function vertexIhc({
  system,
  prompt,
  responseSchema,
  maxOutputTokens = 4096,
  thinkingLevel = 'MEDIUM',
  ...options
} = {}) {
  const data = await call('/v1/ai', {
    ...options,
    method: 'POST',
    body: {
      task: 'audit',
      kind: 'cancer resection',
      system,
      prompt,
      responseSchema,
      maxOutputTokens,
      thinkingLevel
    },
    timeout: options.timeout ?? AI_TIMEOUT_MS
  });
  if (typeof data.text !== 'string') throw new VertexAIError('failed', 'Vertex AI proxy answered without model text.');
  return data;
}

export function describeVertexStatus(s) {
  const cancer = s?.routes?.proofreadCancer?.[0] || 'gemini-4-neon';
  const biopsy = s?.routes?.proofreadBiopsy?.[0] || 'gemini-3.8-flash';
  return `Connected to Vertex AI (${s?.project || 'han-signout-app'}): ready (${cancer} for cancer resections, ${biopsy} for biopsies).`;
}
