import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createServer, checkPhi, routeChain, callWithFallback, isAllowedOrigin } from './server.mjs';
import { clampSessionSeconds, validateVivaSetup, buildVivaSystemInstruction, translateLiveServerMessage } from './live-viva.mjs';

const ALLOW_AUTH = async (header) => {
  if (header === 'Bearer valid-token') return { ok: true, digest: 'test-digest' };
  return { ok: false, status: 401, error: 'Invalid token.' };
};

function startServer(opts = {}) {
  const server = createServer({ verifyToken: ALLOW_AUTH, ...opts });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port, base: `http://127.0.0.1:${port}`, wsUrl: `ws://127.0.0.1:${port}/v1/live/viva` });
    });
  });
}

function stopServer(server) {
  return new Promise((resolve) => server.close(() => resolve()));
}

function createMockAi() {
  const calls = { generateContent: [], embedContent: [], liveConnect: [] };
  const liveSessions = [];
  const aiClient = {
    models: {
      async generateContent(req) {
        calls.generateContent.push(req);
        if (req.config?.responseModalities?.includes('AUDIO')) {
          return {
            candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/wav', data: Buffer.from('RIFFfake').toString('base64') } }] } }],
            usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 120 }
          };
        }
        return {
          text: JSON.stringify({ scorePercent: 85, coveredPoints: [], missedPoints: [] }),
          usageMetadata: { promptTokenCount: 200, candidatesTokenCount: 80, thoughtsTokenCount: 50 }
        };
      },
      async embedContent(req) {
        calls.embedContent.push(req);
        const dims = req.config?.outputDimensionality || 768;
        return { embeddings: [{ values: new Array(dims).fill(0.25) }] };
      }
    },
    live: {
      async connect(params) {
        calls.liveConnect.push(params);
        const sent = { realtime: [], content: [], closed: false };
        const session = {
          sent,
          callbacks: params.callbacks,
          sendRealtimeInput(p) { sent.realtime.push(p); },
          sendClientContent(p) { sent.content.push(p); },
          close() { sent.closed = true; }
        };
        liveSessions.push(session);
        return session;
      }
    }
  };
  return { aiClient, calls, liveSessions };
}

function createQueue(ws) {
  const buf = [];
  const waiters = [];
  let closedInfo = null;
  ws.on('message', (raw) => {
    const msg = JSON.parse(String(raw));
    if (waiters.length) waiters.shift().resolve(msg);
    else buf.push(msg);
  });
  ws.on('close', (code, reason) => {
    closedInfo = { code, reason: String(reason) };
    while (waiters.length) waiters.shift().reject(new Error(`closed:${code}:${String(reason)}`));
  });
  return {
    next() {
      if (buf.length) return Promise.resolve(buf.shift());
      if (closedInfo) return Promise.reject(new Error(`closed:${closedInfo.code}:${closedInfo.reason}`));
      return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
    }
  };
}

describe('Han Bridge v2 — Vertex proxy unit helpers', () => {
  it('checkPhi blocks both hyphenated and compact HK accessions while allowing clinical stems', () => {
    assert.ok(checkPhi('Case S26-01185 report').some((h) => h.includes('accession')));
    assert.ok(checkPhi('Slide 26ZZ012345 thyroid').some((h) => h.includes('accession')));
    assert.equal(checkPhi('Slide 26ZZ012345 thyroid', { allowAccession: true }).length, 0);
    assert.equal(checkPhi('F42, thyroid nodule, lobectomy. pT2N1, HER2 3+, CD34+, B5b.').length, 0);
    assert.ok(checkPhi('Mr Chan A123456(7)').length >= 2);
  });

  it('routeChain maps exam_* tasks and abstract modelTier cleanly', () => {
    assert.equal(routeChain({ task: 'exam_essay' })[0].model, 'gemini-4-carbon');
    assert.equal(routeChain({ task: 'exam_essay' })[0].thinkingLevel, 'HIGH');
    assert.equal(routeChain({ task: 'exam_viva_debrief' })[0].model, 'gemini-4-carbon');
    assert.equal(routeChain({ task: 'exam_mcq_emq' })[0].model, 'gemini-4-carbon');
    assert.equal(routeChain({ task: 'exam_mcq_emq', modelTier: 'fast' })[0].model, 'gemini-helium');
    assert.equal(routeChain({ task: 'exam_mcq_emq', modelTier: 'flash' })[0].model, 'gemini-helium');
    assert.equal(routeChain({ task: 'exam_answer_diff' })[0].model, 'gemini-4-neon');
    assert.equal(routeChain({ task: 'exam_note_draft' })[0].model, 'gemini-4-neon');
    assert.equal(routeChain({ task: 'exam_answer_diff', modelTier: 'highest' })[0].model, 'gemini-4-carbon');
    assert.equal(routeChain({ task: 'review_chat' })[0].model, 'gemini-4-neon');
    assert.equal(routeChain({ task: 'review_chat' })[0].thinkingLevel, 'HIGH');
    assert.equal(routeChain({ task: 'review_chat' })[0].maxOutputTokens, 16384);
    assert.equal(routeChain({ task: 'review_chat', modelTier: 'fast' })[0].model, 'gemini-helium');
    assert.equal(routeChain({ task: 'review_chat', modelTier: 'fast' })[0].thinkingLevel, 'LOW');
    assert.equal(routeChain({ task: 'label' })[0].model, 'gemini-helium');
    assert.equal(routeChain({ task: 'label' })[0].thinkingLevel, 'MINIMAL');
  });

  it('callWithFallback clamps MINIMAL thinking down to LOW on non-Helium fallback', async () => {
    const seen = [];
    const aiClient = {
      models: {
        async generateContent(req) {
          seen.push({ model: req.model, thinkingLevel: req.config.thinkingConfig.thinkingLevel });
          if (req.model === 'gemini-helium') {
            const err = new Error('RESOURCE_EXHAUSTED');
            err.status = 429;
            throw err;
          }
          return { text: '{"lines":[]}', usageMetadata: {} };
        }
      }
    };
    const out = await callWithFallback(aiClient, { task: 'label', prompt: 'Read label', thinkingLevel: 'MINIMAL' });
    assert.equal(out.model, 'gemini-3.5-flash-lite');
    assert.equal(out.thinkingLevel, 'LOW');
    assert.equal(out.fallbackUsed, true);
    assert.equal(seen[0].thinkingLevel, 'MINIMAL');
    assert.equal(seen[seen.length - 1].thinkingLevel, 'LOW');
  });

  it('isAllowedOrigin supports EXTRA_ALLOWED_ORIGINS without allowing untrusted sites', () => {
    const prev = process.env.EXTRA_ALLOWED_ORIGINS;
    process.env.EXTRA_ALLOWED_ORIGINS = 'https://pathexam.example.ts.net, http://127.0.0.1:8765/';
    try {
      assert.equal(isAllowedOrigin('https://hanyangtan-beep.github.io'), true);
      assert.equal(isAllowedOrigin('https://pathexam.example.ts.net'), true);
      assert.equal(isAllowedOrigin('http://127.0.0.1:8765'), true);
      assert.equal(isAllowedOrigin('https://evil.example.com'), false);
    } finally {
      if (prev === undefined) delete process.env.EXTRA_ALLOWED_ORIGINS;
      else process.env.EXTRA_ALLOWED_ORIGINS = prev;
    }
  });

  it('live viva setup validation enforces bounds, builds rubric instruction, and translates server messages', () => {
    assert.equal(clampSessionSeconds(undefined), 480);
    assert.equal(clampSessionSeconds(5), 30);
    assert.equal(clampSessionSeconds(5000), 900);

    const bad = validateVivaSetup({ stem: '26ZZ012345 F42 thyroid' }, { checkPhi });
    assert.equal(bad.ok, false);
    assert.equal(bad.code, 'phi_blocked');

    const ok = validateVivaSetup({
      stationTitle: 'Module 06 — Thyroid',
      stem: 'F42. Thyroid nodule, lobectomy.',
      promptLadder: ['Opening diagnosis', 'Confirmatory IHC'],
      anchors: ['Nuclear grooves and pseudoinclusions'],
      pressureTest: 'What if TTF-1 is negative?',
      allowSlideViewportFrames: true
    }, { checkPhi });
    assert.equal(ok.ok, true);
    const instr = buildVivaSystemInstruction(ok.setup);
    assert.ok(instr.includes('British English'));
    assert.ok(instr.includes('F42. Thyroid nodule'));
    assert.ok(instr.includes('What if TTF-1 is negative?'));

    const events = translateLiveServerMessage({
      serverContent: {
        interrupted: true,
        inputTranscription: { text: 'Papillary thyroid carcinoma' },
        outputTranscription: { text: 'What nuclear features confirm that?' },
        modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'AQID' } }] },
        turnComplete: true
      }
    });
    assert.deepEqual(events.map((e) => e.type), ['interrupted', 'transcript', 'transcript', 'audio', 'turn_complete']);
  });
});

describe('Han Bridge v2 — HTTP REST endpoints', () => {
  it('serves /v1/status v2, /v1/ai exam_essay with viewport image, blocks accession PHI, and serves /v1/tts & /v1/embed', async () => {
    const { aiClient, calls } = createMockAi();
    const { server, base } = await startServer({ aiClient });
    const headers = { Authorization: 'Bearer valid-token', 'Content-Type': 'application/json' };
    try {
      const st = await (await fetch(`${base}/v1/status`, { headers })).json();
      assert.equal(st.version, '2.0.0');
      assert.ok(st.capabilities.includes('live_viva'));
      assert.ok(st.examRoutes.examEssay[0].startsWith('gemini-4-carbon:'));

      const jpegB64 = Buffer.from('synthetic-tissue-viewport').toString('base64');
      const essayRes = await fetch(`${base}/v1/ai`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          task: 'exam_essay',
          modelTier: 'highest',
          prompt: 'F42, endometrial carcinoma molecular classification essay.',
          image: { mimeType: 'image/jpeg', data: jpegB64 }
        })
      });
      assert.equal(essayRes.status, 200);
      const essayJson = await essayRes.json();
      assert.equal(essayJson.model, 'gemini-4-carbon');
      assert.equal(essayJson.thinkingLevel, 'HIGH');

      const phiRes = await fetch(`${base}/v1/ai`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          task: 'exam_essay',
          prompt: 'Case 26ZZ012345 F42 endometrial carcinoma.',
          image: { mimeType: 'image/jpeg', data: jpegB64 }
        })
      });
      assert.equal(phiRes.status, 400);
      const phiJson = await phiRes.json();
      assert.ok(phiJson.error.includes('accession'));

      const imgDenied = await fetch(`${base}/v1/ai`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          task: 'proofread',
          prompt: 'Colonic tubular adenoma.',
          image: { mimeType: 'image/jpeg', data: jpegB64 }
        })
      });
      assert.equal(imgDenied.status, 400);

      const ttsRes = await fetch(`${base}/v1/tts`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt: 'Examiner A: Review POLE vs p53abn hierarchy.\nExaminer B: POLE takes precedence.',
          speakers: [
            { speaker: 'Examiner A', voiceName: 'Kore' },
            { speaker: 'Examiner B', voiceName: 'Puck' }
          ]
        })
      });
      assert.equal(ttsRes.status, 200);
      const ttsJson = await ttsRes.json();
      assert.equal(ttsJson.model, 'gemini-3.8-flash-tts');
      assert.equal(ttsJson.audio.mimeType, 'audio/wav');
      assert.ok(ttsJson.audio.data.length > 0);

      const ttsPhi = await fetch(`${base}/v1/tts`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ prompt: 'Discuss case 26ZZ012345 with Mr Chan.' })
      });
      assert.equal(ttsPhi.status, 400);

      const embRes = await fetch(`${base}/v1/embed`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: 'Nuclear pseudoinclusions and Orphan Annie eye nuclei',
          image: { mimeType: 'image/jpeg', data: jpegB64 },
          outputDimensionality: 768
        })
      });
      assert.equal(embRes.status, 200);
      const embJson = await embRes.json();
      assert.equal(embJson.model, 'gemini-embedding-2');
      assert.equal(embJson.dimensions, 768);
      assert.equal(calls.embedContent.length, 1);

      const badDim = await fetch(`${base}/v1/embed`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ text: 'Thyroid adenoma', outputDimensionality: 9999 })
      });
      assert.equal(badDim.status, 400);
    } finally {
      await stopServer(server);
    }
  });
});

describe('Han Bridge v2 — Live Viva WebSocket relay (/v1/live/viva)', () => {
  it('rejects disallowed origin and query-string tokens at HTTP upgrade', async () => {
    const { aiClient } = createMockAi();
    const { server, wsUrl } = await startServer({ aiClient, liveOptions: { log: () => {} } });
    try {
      await assert.rejects(
        () => new Promise((res, rej) => {
          const ws = new WebSocket(wsUrl, { headers: { Origin: 'https://evil.example.com' } });
          ws.on('open', () => { ws.close(); res(); });
          ws.on('error', rej);
        }),
        /403/
      );
      await assert.rejects(
        () => new Promise((res, rej) => {
          const ws = new WebSocket(`${wsUrl}?token=valid-token`);
          ws.on('open', () => { ws.close(); res(); });
          ws.on('error', rej);
        }),
        /400/
      );
    } finally {
      await stopServer(server);
    }
  });

  it('authenticates via first-frame browser auth, blocks PHI, relays audio/viewport/transcripts, and closes cleanly', async () => {
    const { aiClient, liveSessions } = createMockAi();
    const { server, wsUrl } = await startServer({ aiClient, liveOptions: { log: () => {} } });
    try {
      const wsPhi = new WebSocket(wsUrl, { headers: { Origin: 'https://hanyangtan-beep.github.io' } });
      const qPhi = createQueue(wsPhi);
      await new Promise((r) => wsPhi.once('open', r));
      wsPhi.send(JSON.stringify({ type: 'auth', token: 'valid-token' }));
      assert.equal((await qPhi.next()).type, 'authenticated');
      wsPhi.send(JSON.stringify({ type: 'setup', stem: '26ZZ012345 F42 thyroid nodule' }));
      const phiErr = await qPhi.next();
      assert.equal(phiErr.type, 'error');
      assert.equal(phiErr.code, 'phi_blocked');
      assert.equal(liveSessions.length, 0);
      await new Promise((r) => wsPhi.once('close', r));

      const ws = new WebSocket(wsUrl, {
        headers: { Origin: 'https://hanyangtan-beep.github.io', Authorization: 'Bearer valid-token' }
      });
      const q = createQueue(ws);
      await new Promise((r) => ws.once('open', r));
      assert.equal((await q.next()).type, 'authenticated');

      ws.send(JSON.stringify({
        type: 'setup',
        stationTitle: 'Thyroid Frozen Section',
        stem: 'F42. Thyroid nodule, lobectomy.',
        anchors: ['Optically clear nuclei', 'Nuclear grooves'],
        allowSlideViewportFrames: true,
        maxSessionSeconds: 300
      }));
      const ready = await q.next();
      assert.equal(ready.type, 'ready');
      assert.equal(ready.model, 'gemini-4-live');
      assert.equal(ready.maxSessionSeconds, 300);
      assert.equal(liveSessions.length, 1);

      const pcmB64 = Buffer.from([1, 2, 3, 4]).toString('base64');
      const imgB64 = Buffer.from('tissue-only-40x-crop').toString('base64');
      ws.send(JSON.stringify({ type: 'audio', mimeType: 'audio/pcm;rate=16000', data: pcmB64 }));
      ws.send(JSON.stringify({ type: 'viewport', image: { mimeType: 'image/jpeg', data: imgB64 } }));
      await new Promise((r) => setTimeout(r, 30));
      assert.equal(liveSessions[0].sent.realtime.length, 2);
      assert.equal(liveSessions[0].sent.realtime[0].audio.mimeType, 'audio/pcm;rate=16000');
      assert.equal(liveSessions[0].sent.realtime[1].video.mimeType, 'image/jpeg');

      liveSessions[0].callbacks.onmessage({
        serverContent: {
          outputTranscription: { text: 'What immunostains would you order?' },
          turnComplete: true
        }
      });
      const tr = await q.next();
      assert.equal(tr.type, 'transcript');
      assert.equal(tr.role, 'model');
      assert.equal((await q.next()).type, 'turn_complete');

      ws.send(JSON.stringify({ type: 'end' }));
      assert.equal((await q.next()).type, 'ended');
      assert.equal(liveSessions[0].sent.closed, true);
      await new Promise((r) => ws.once('close', r));
    } finally {
      await stopServer(server);
    }
  });

  it('rings the hard station bell and closes upstream + client sockets at maxSessionSeconds', async () => {
    const { aiClient, liveSessions } = createMockAi();
    const { server, wsUrl } = await startServer({
      aiClient,
      liveOptions: { log: () => {}, sessionTimeoutMsFor: () => 60 }
    });
    try {
      const ws = new WebSocket(wsUrl, { headers: { Origin: 'https://hanyangtan-beep.github.io' } });
      const q = createQueue(ws);
      await new Promise((r) => ws.once('open', r));
      ws.send(JSON.stringify({
        type: 'setup',
        token: 'valid-token',
        stem: 'F42. Thyroid nodule, lobectomy.',
        maxSessionSeconds: 120
      }));
      assert.equal((await q.next()).type, 'authenticated');
      assert.equal((await q.next()).type, 'ready');
      const bell = await q.next();
      assert.equal(bell.type, 'bell');
      assert.equal(bell.reason, 'time_limit');
      await new Promise((r) => ws.once('close', r));
      assert.equal(liveSessions[0].sent.closed, true);
    } finally {
      await stopServer(server);
    }
  });
});
