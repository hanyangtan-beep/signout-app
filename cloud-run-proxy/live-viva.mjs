// Han Bridge v2 — Real-time Gemini Live Viva WebSocket relay (/v1/live/viva).
//
// Security & privacy guardrails:
//   - Strict Origin allowlist checked on HTTP Upgrade before WebSocket handshake.
//   - Google OAuth Bearer verification via HTTP Upgrade Authorization header OR mandatory first
//     JSON auth frame (`{ type: "auth", token }`) within AUTH_TIMEOUT_MS (for browsers, which
//     cannot set custom Upgrade headers). Query-string tokens are rejected so tokens never enter
//     Cloud Run HTTP access logs.
//   - Server-side PHI guard (`checkPhi`, allowAccession: false) enforced on setup payload and any
//     client text frames before forwarding to Vertex AI.
//   - Hard server-side station timer (`maxSessionSeconds`, default 480 s, max 900 s) closes both
//     upstream Gemini Live and downstream client sockets so a mic stream can never linger.
//   - Zero audio/transcript/prompt logging: stdout logs counts, elapsed seconds, and close reason.

import { WebSocketServer } from 'ws';

const LIVE_PATH = '/v1/live/viva';
const AUTH_TIMEOUT_MS = 5000;
const SETUP_TIMEOUT_MS = 15000;
const DEFAULT_MAX_SECONDS = 480;
const MIN_MAX_SECONDS = 30;
const MAX_ALLOWED_SECONDS = 900;
const MAX_WS_PAYLOAD_BYTES = 1024 * 1024; // 1 MB ceiling per WebSocket frame
const ALLOWED_AUDIO_MIMES = new Set(['audio/pcm', 'audio/pcm;rate=16000', 'audio/pcm;rate=24000']);

const EXAMINER_STYLES = {
  hkcpath_two_panel_firm:
    'Conduct a realistic HKCPath Anatomical Pathology viva as a firm, fair two-examiner panel. Keep turns concise and spoken-natural (1-3 sentences), probe differential diagnoses, confirmatory IHC/molecular workup and WHO 5th-edition / ICCR / CAP reporting thresholds, interrupt politely if the candidate waffles, and stay on pace.',
  frcpath_part2_practical:
    'Conduct a realistic FRCPath Part 2 Histopathology oral station (Macro, Frozen or OSPE). Keep questions crisp and time-conscious, probe immediate clinical management, RCPath dataset essentials and pitfalls, and progress cleanly down the prompt ladder.',
  supportive_coach:
    'Act as a consultant histopathology examiner coaching a senior trainee. Keep turns concise, probe key discriminators and thresholds, and nudge constructively if an anchor is missed.'
};

/** Clamp station timeout to safe bounds [30, 900] seconds. */
export function clampSessionSeconds(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_MAX_SECONDS;
  return Math.max(MIN_MAX_SECONDS, Math.min(MAX_ALLOWED_SECONDS, Math.round(n)));
}

/** Validate viva setup payload and run server-side PHI check (accessions forbidden). */
export function validateVivaSetup(setup, { checkPhi }) {
  if (!setup || typeof setup !== 'object') {
    return { ok: false, code: 'invalid_setup', error: 'Setup payload must be a JSON object.' };
  }
  const stationTitle = String(setup.stationTitle || '').trim();
  const stem = String(setup.stem || '').trim();
  if (!stationTitle && !stem) {
    return { ok: false, code: 'invalid_setup', error: 'Setup must include stationTitle or stem.' };
  }
  const promptLadder = Array.isArray(setup.promptLadder)
    ? setup.promptLadder.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 12)
    : [];
  const anchors = Array.isArray(setup.anchors)
    ? setup.anchors.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 20)
    : [];
  const pressureTest = String(setup.pressureTest || '').trim();
  const examinerStyle = String(setup.examinerStyle || 'hkcpath_two_panel_firm').trim();
  const thinkingLevel = ['LOW', 'MEDIUM'].includes(String(setup.thinkingLevel || '').toUpperCase())
    ? String(setup.thinkingLevel).toUpperCase()
    : 'MEDIUM';
  const maxSessionSeconds = clampSessionSeconds(setup.maxSessionSeconds);
  const allowSlideViewportFrames = Boolean(setup.allowSlideViewportFrames);

  const combined = [stationTitle, stem, ...promptLadder, ...anchors, pressureTest].join('\n');
  const phiHits = checkPhi(combined, { allowAccession: false });
  if (phiHits.length) {
    return { ok: false, code: 'phi_blocked', error: `Blocked by PHI guard: ${phiHits.join(', ')}.` };
  }

  return {
    ok: true,
    setup: {
      stationTitle,
      stem,
      promptLadder,
      anchors,
      pressureTest,
      examinerStyle,
      thinkingLevel,
      maxSessionSeconds,
      allowSlideViewportFrames
    }
  };
}

/** Build the spoken examiner system instruction from a validated setup object. */
export function buildVivaSystemInstruction(setup) {
  const stylePrompt = EXAMINER_STYLES[setup.examinerStyle] || EXAMINER_STYLES.hkcpath_two_panel_firm;
  const lines = [
    stylePrompt,
    'Use British English medical terminology (tumour, oesophagus, naevus, haematoxylin, -ise).',
    'Never invent patient identifiers or lab accessions. Do not reveal the full anchor checklist prematurely; test the candidate systematically.',
    `Time budget: ${setup.maxSessionSeconds} seconds.`
  ];
  if (setup.stationTitle) lines.push(`Station: ${setup.stationTitle}`);
  if (setup.stem) lines.push(`Clinical stem: ${setup.stem}`);
  if (setup.promptLadder.length) {
    lines.push('Prompt ladder:');
    setup.promptLadder.forEach((step, idx) => lines.push(`${idx + 1}. ${step}`));
  }
  if (setup.anchors.length) {
    lines.push('Must-cover examiner anchors (internal rubric — probe gaps naturally):');
    setup.anchors.forEach((a) => lines.push(`- ${a}`));
  }
  if (setup.pressureTest) {
    lines.push(`Pressure test (deploy once core diagnosis is covered): ${setup.pressureTest}`);
  }
  if (setup.allowSlideViewportFrames) {
    lines.push('The candidate may share live zoomed tissue-only microscopic viewport frames; reference visible morphological features directly when frames arrive.');
  }
  return lines.join('\n');
}

function safeSend(ws, payload) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

/** Extract clean downstream event frames from a Vertex Live server message. */
export function translateLiveServerMessage(msg) {
  const out = [];
  if (!msg || typeof msg !== 'object') return out;
  const sc = msg.serverContent;
  if (!sc) return out;

  if (sc.interrupted) {
    out.push({ type: 'interrupted' });
  }
  if (sc.inputTranscription?.text) {
    out.push({ type: 'transcript', role: 'user', text: sc.inputTranscription.text });
  }
  if (sc.outputTranscription?.text) {
    out.push({ type: 'transcript', role: 'model', text: sc.outputTranscription.text });
  }
  const parts = sc.modelTurn?.parts;
  if (Array.isArray(parts)) {
    for (const part of parts) {
      if (part?.inlineData?.data && String(part.inlineData.mimeType || '').startsWith('audio/')) {
        out.push({
          type: 'audio',
          mimeType: part.inlineData.mimeType,
          data: part.inlineData.data
        });
      } else if (typeof part?.text === 'string' && part.text && !part.thought) {
        out.push({ type: 'text', role: 'model', text: part.text });
      }
    }
  }
  if (sc.turnComplete) {
    out.push({ type: 'turn_complete' });
  }
  return out;
}

/**
 * Attach the `/v1/live/viva` WebSocket relay onto an existing Node `http.Server`.
 * Returns the WebSocketServer instance (useful for clean shutdown in tests).
 */
export function attachLiveVivaServer(httpServer, {
  ai,
  verifyToken,
  isAllowedOrigin,
  checkPhi,
  validateImage,
  getLiveModel = () => process.env.MODEL_LIVE || 'gemini-4-live',
  authTimeoutMs = AUTH_TIMEOUT_MS,
  setupTimeoutMs = SETUP_TIMEOUT_MS,
  sessionTimeoutMsFor = (seconds) => seconds * 1000,
  log = (entry) => console.log(JSON.stringify(entry))
} = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_WS_PAYLOAD_BYTES });

  httpServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname !== LIVE_PATH) {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const origin = req.headers.origin || '';
    if (origin && !isAllowedOrigin(origin)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    // Never allow OAuth tokens in query strings (they leak into Cloud Run access logs).
    if (url.searchParams.has('token') || url.searchParams.has('access_token') || url.searchParams.has('auth')) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws, req) => {
    const startedAt = Date.now();
    let authed = false;
    let authInFlight = false;
    let setupDone = false;
    let setupInFlight = false;
    let allowViewport = false;
    let liveSession = null;
    let sessionTimer = null;
    let closed = false;
    let closeReason = 'client_close';
    const stats = { audioChunksIn: 0, audioChunksOut: 0, viewportFrames: 0, textTurnsIn: 0 };

    const authTimer = setTimeout(() => {
      if (!authed && !closed) {
        closeReason = 'auth_timeout';
        safeSend(ws, { type: 'error', code: 'auth_timeout', error: 'Authentication required within timeout.' });
        ws.close(4401, 'auth_timeout');
      }
    }, authTimeoutMs);

    const setupTimer = setTimeout(() => {
      if (!setupDone && !closed) {
        closeReason = 'setup_timeout';
        safeSend(ws, { type: 'error', code: 'setup_timeout', error: 'Viva setup payload not received in time.' });
        ws.close(4408, 'setup_timeout');
      }
    }, setupTimeoutMs);

    function cleanup(reason) {
      if (closed) return;
      closed = true;
      if (reason) closeReason = reason;
      clearTimeout(authTimer);
      clearTimeout(setupTimer);
      clearTimeout(sessionTimer);
      try { liveSession?.close?.(); } catch { /* already closed */ }
      liveSession = null;
      log({
        ts: new Date().toISOString(),
        event: 'live_viva_closed',
        closeReason,
        elapsedSeconds: Math.round(((Date.now() - startedAt) / 1000) * 10) / 10,
        ...stats
      });
    }

    ws.on('close', () => cleanup());
    ws.on('error', () => cleanup('ws_error'));

    async function authenticate(authHeader) {
      authInFlight = true;
      try {
        const res = await verifyToken(authHeader);
        if (!res?.ok) {
          closeReason = 'auth_failed';
          safeSend(ws, { type: 'error', code: 'auth_failed', error: res?.error || 'Unauthorised.' });
          ws.close(res?.status === 403 ? 4403 : 4401, 'auth_failed');
          return false;
        }
        authed = true;
        clearTimeout(authTimer);
        safeSend(ws, { type: 'authenticated' });
        return true;
      } catch {
        closeReason = 'auth_error';
        safeSend(ws, { type: 'error', code: 'auth_failed', error: 'Token verification failed.' });
        ws.close(4401, 'auth_failed');
        return false;
      } finally {
        authInFlight = false;
      }
    }

    async function handleSetup(payload) {
      if (setupDone || setupInFlight) {
        safeSend(ws, { type: 'error', code: 'already_configured', error: 'Viva session is already configured.' });
        return;
      }
      const checked = validateVivaSetup(payload, { checkPhi });
      if (!checked.ok) {
        closeReason = checked.code;
        safeSend(ws, { type: 'error', code: checked.code, error: checked.error });
        ws.close(4400, checked.code);
        return;
      }

      setupInFlight = true;
      const cfg = checked.setup;
      const model = getLiveModel();
      const systemInstruction = buildVivaSystemInstruction(cfg);

      try {
        if (!ai?.live?.connect) {
          throw new Error('Vertex Live client is unavailable.');
        }
        liveSession = await ai.live.connect({
          model,
          config: {
            responseModalities: ['AUDIO'],
            systemInstruction,
            thinkingConfig: { thinkingLevel: cfg.thinkingLevel },
            inputAudioTranscription: {},
            outputAudioTranscription: {}
          },
          callbacks: {
            onmessage: (msg) => {
              if (closed) return;
              for (const ev of translateLiveServerMessage(msg)) {
                if (ev.type === 'audio') stats.audioChunksOut += 1;
                safeSend(ws, ev);
              }
            },
            onerror: (err) => {
              if (closed) return;
              closeReason = 'upstream_error';
              safeSend(ws, { type: 'error', code: 'upstream_error', error: String(err?.message || 'Vertex Live stream error.').slice(0, 180) });
              ws.close(1011, 'upstream_error');
            },
            onclose: () => {
              if (closed) return;
              closeReason = 'upstream_closed';
              safeSend(ws, {
                type: 'ended',
                reason: 'upstream_closed',
                elapsedSeconds: Math.round(((Date.now() - startedAt) / 1000) * 10) / 10
              });
              ws.close(1000, 'upstream_closed');
            }
          }
        });

        if (closed) {
          try { liveSession?.close?.(); } catch { /* ignore */ }
          return;
        }

        setupDone = true;
        allowViewport = cfg.allowSlideViewportFrames;
        clearTimeout(setupTimer);

        sessionTimer = setTimeout(() => {
          if (closed) return;
          closeReason = 'station_time_limit';
          const elapsedSeconds = Math.round(((Date.now() - startedAt) / 1000) * 10) / 10;
          safeSend(ws, { type: 'bell', reason: 'time_limit', elapsedSeconds });
          try { liveSession?.close?.(); } catch { /* ignore */ }
          ws.close(1000, 'station_time_limit');
        }, sessionTimeoutMsFor(cfg.maxSessionSeconds));

        log({
          ts: new Date().toISOString(),
          event: 'live_viva_started',
          model,
          thinkingLevel: cfg.thinkingLevel,
          maxSessionSeconds: cfg.maxSessionSeconds,
          allowSlideViewportFrames: allowViewport
        });

        safeSend(ws, {
          type: 'ready',
          model,
          thinkingLevel: cfg.thinkingLevel,
          maxSessionSeconds: cfg.maxSessionSeconds,
          allowSlideViewportFrames: allowViewport
        });
      } catch (err) {
        closeReason = 'upstream_connect_failed';
        safeSend(ws, { type: 'error', code: 'upstream_connect_failed', error: String(err?.message || 'Could not connect to Vertex Live.').slice(0, 180) });
        ws.close(1011, 'upstream_connect_failed');
      } finally {
        setupInFlight = false;
      }
    }

    // If the Upgrade request carried an Authorization header, verify immediately.
    const upgradeAuth = req.headers.authorization;
    const initialAuthPromise = upgradeAuth ? authenticate(upgradeAuth) : Promise.resolve(false);

    ws.on('message', async (raw) => {
      if (closed) return;
      let msg;
      try {
        msg = JSON.parse(String(raw || ''));
      } catch {
        safeSend(ws, { type: 'error', code: 'invalid_json', error: 'Messages must be valid JSON.' });
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      // Wait for upgrade-header auth if it is still resolving.
      if (authInFlight) await initialAuthPromise;

      if (!authed) {
        if (msg.type === 'auth' && typeof msg.token === 'string') {
          await authenticate(`Bearer ${msg.token.trim()}`);
          return;
        }
        // Convenience: allow combined `{ type: 'setup', token, ... }` for single-roundtrip browser setup.
        if (msg.type === 'setup' && typeof msg.token === 'string') {
          const ok = await authenticate(`Bearer ${msg.token.trim()}`);
          if (!ok || closed) return;
          await handleSetup(msg);
          return;
        }
        safeSend(ws, { type: 'error', code: 'unauthenticated', error: 'Authenticate with { type: "auth", token } first.' });
        ws.close(4401, 'unauthenticated');
        return;
      }

      if (msg.type === 'setup') {
        await handleSetup(msg);
        return;
      }

      if (msg.type === 'end') {
        closeReason = 'ended_by_client';
        safeSend(ws, {
          type: 'ended',
          reason: 'ended_by_client',
          elapsedSeconds: Math.round(((Date.now() - startedAt) / 1000) * 10) / 10
        });
        try { liveSession?.close?.(); } catch { /* ignore */ }
        ws.close(1000, 'ended_by_client');
        return;
      }

      if (!setupDone || !liveSession) {
        safeSend(ws, { type: 'error', code: 'not_ready', error: 'Send { type: "setup", ... } before streaming audio or frames.' });
        return;
      }

      if (msg.type === 'audio') {
        const mimeType = String(msg.mimeType || 'audio/pcm;rate=16000').trim().toLowerCase();
        const data = String(msg.data || '').replace(/\s+/g, '');
        if (!ALLOWED_AUDIO_MIMES.has(mimeType) || !data) {
          safeSend(ws, { type: 'error', code: 'invalid_audio', error: 'Audio frame requires valid PCM mimeType and base64 data.' });
          return;
        }
        stats.audioChunksIn += 1;
        liveSession.sendRealtimeInput({ audio: { mimeType, data } });
        return;
      }

      if (msg.type === 'audio_end') {
        liveSession.sendRealtimeInput({ audioStreamEnd: true });
        return;
      }

      if (msg.type === 'viewport') {
        if (!allowViewport) {
          safeSend(ws, { type: 'error', code: 'viewport_disabled', error: 'Viewport frames were not enabled in setup.' });
          return;
        }
        const checked = validateImage(msg.image);
        if (!checked.ok) {
          safeSend(ws, { type: 'error', code: 'invalid_image', error: checked.error });
          return;
        }
        stats.viewportFrames += 1;
        liveSession.sendRealtimeInput({ video: { mimeType: checked.image.mimeType, data: checked.image.data } });
        return;
      }

      if (msg.type === 'text') {
        const text = String(msg.text || '').trim();
        if (!text) return;
        const hits = checkPhi(text, { allowAccession: false });
        if (hits.length) {
          safeSend(ws, { type: 'error', code: 'phi_blocked', error: `Blocked by PHI guard: ${hits.join(', ')}.` });
          return;
        }
        stats.textTurnsIn += 1;
        liveSession.sendClientContent({
          turns: [{ role: 'user', parts: [{ text }] }],
          turnComplete: msg.turnComplete !== false
        });
      }
    });
  });

  return wss;
}
