// The connection to Han Slide for proofreading (src/hanslide.js, docs/specs/proofreading.md),
// against a stubbed fetch: what is sent, what comes back and what each failure says.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE, PORT, HanSlideError, normaliseCode, loadSettings, saveSettings,
  loadBridgeSync, saveBridgeSync, isBridgeV2, hasCapability,
  status, proofread, describeStatus,
  clinicalContext, clinicalFocus, clinicalScores, clinicalCompleteness, clinicalJump, teachingExport,
  parseCaseParam, stashPendingCase, clearPendingCase, takePendingCase, stripCaseParam
} from '../src/hanslide.js';
import { openCase } from '../src/drive.js';
import { accessionsMatch } from '../src/docformat.js';

const CODE = 'ab12-cd34-ef56-gh78';

/** A fetch that records each call and answers with `status` and `body`. */
function stub(statusCode = 200, body = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return { ok: statusCode >= 200 && statusCode < 300, status: statusCode, json: async () => body };
  };
  return { calls, fetchImpl };
}

function memoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    map: m
  };
}

test('Han Slide is asked on this computer only', () => {
  assert.equal(PORT, 47321);
  assert.equal(BASE, 'http://127.0.0.1:47321');
});

test('the pairing code is four groups of four, capitals and digits', () => {
  assert.equal(normaliseCode(' ab12 cd34-ef56_gh78 '), 'AB12-CD34-EF56-GH78');
  assert.equal(normaliseCode(''), '');
  assert.equal(normaliseCode(null), '');
});

test('the setting is per browser and off by default', () => {
  const storage = memoryStorage();
  assert.deepEqual(loadSettings(storage), { on: false, code: '' });
  saveSettings({ on: true, code: CODE }, storage);
  assert.deepEqual(loadSettings(storage), { on: true, code: 'AB12-CD34-EF56-GH78' });
  assert.deepEqual(JSON.parse(storage.map.get('signout.proofread.v1')), { on: true, code: 'AB12-CD34-EF56-GH78' });
  storage.setItem('signout.proofread.v1', 'not json');
  assert.deepEqual(loadSettings(storage), { on: false, code: '' });
  assert.deepEqual(loadSettings({ getItem: () => { throw new Error('private mode'); } }), { on: false, code: '' });
});

test('without a pairing code nothing is sent', async () => {
  const { calls, fetchImpl } = stub();
  await assert.rejects(status({ code: '', fetchImpl }), (err) => err instanceof HanSlideError && err.kind === 'code');
  await assert.rejects(proofread({ system: 's', prompt: 'p', maxTokens: 10, code: '  ', fetchImpl }), (err) => err.kind === 'code');
  assert.equal(calls.length, 0);
});

test('status: a GET with the code as a bearer token, no cookies, no referrer', async () => {
  const { calls, fetchImpl } = stub(200, { app: 'Han Slide', version: '1.13.0', api: 1, model: 'PPLX 27B', ready: true, why: '', paired: true });
  const s = await status({ code: CODE, fetchImpl });
  assert.equal(s.ready, true);
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url, 'http://127.0.0.1:47321/v1/status');
  assert.equal(init.method, 'GET');
  assert.deepEqual(init.headers, { Authorization: 'Bearer AB12-CD34-EF56-GH78' });
  assert.equal(init.body, undefined);
  assert.equal(init.credentials, 'omit');
  assert.equal(init.referrerPolicy, 'no-referrer');
  assert.equal(init.mode, 'cors');
  assert.equal(describeStatus(s), 'Connected to Han Slide 1.13.0: PPLX 27B is ready.');
  assert.equal(describeStatus({ app: 'Han Slide', version: '1.13.0', model: 'PPLX 27B', ready: false, why: 'the model is not downloaded' }),
    'Connected to Han Slide 1.13.0, but PPLX 27B is not ready: the model is not downloaded.');
});

test('proofread: a POST of the system prompt, the prompt and the token cap only', async () => {
  const { calls, fetchImpl } = stub(200, { text: '{"edits":[],"flags":[]}', seconds: 12.5, outputTokens: 9, model: 'PPLX 27B', version: '1.13.0' });
  const answer = await proofread({ system: 'SYS', prompt: 'TASK: proofread\n[DX]\nNAEVUS.', maxTokens: 1400, code: CODE, fetchImpl });
  assert.equal(answer.text, '{"edits":[],"flags":[]}');
  const { url, init } = calls[0];
  assert.equal(url, 'http://127.0.0.1:47321/v1/proofread');
  assert.equal(init.method, 'POST');
  assert.equal(init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(init.body), { system: 'SYS', prompt: 'TASK: proofread\n[DX]\nNAEVUS.', maxTokens: 1400 });
});

test('an answer without the model text is a failure', async () => {
  const { fetchImpl } = stub(200, { seconds: 1 });
  await assert.rejects(proofread({ system: 's', prompt: 'p', code: CODE, fetchImpl }), (err) => err.kind === 'failed');
});

test('each refusal says what to do', async () => {
  for (const [code, body, kind, text] of [
    [401, { error: 'unpaired' }, 'code', /pairing code/],
    [403, {}, 'origin', /hanyangtan-beep\.github\.io/],
    [404, {}, 'unsupported', /does not support this Bridge v2 feature yet/],
    [409, { why: 'the model is loading' }, 'model', /PPLX 27B is not ready in Han Slide: the model is loading\./],
    [413, {}, 'size', /too long/],
    [429, {}, 'busy', /another question/],
    [504, {}, 'timeout', /5 minutes/],
    [500, { error: 'helper stopped' }, 'failed', /helper stopped \(500\)/]
  ]) {
    const { fetchImpl } = stub(code, body);
    await assert.rejects(proofread({ system: 's', prompt: 'p', code: CODE, fetchImpl }), (err) => err instanceof HanSlideError && err.kind === kind && err.status === code && text.test(err.message), `${code}`);
  }
});

test('Han Slide not answering, a time limit, and a stop', async () => {
  const offline = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(status({ code: CODE, fetchImpl: offline }), (err) => err.kind === 'offline' && /Open Han Slide/.test(err.message));
  const hang = (url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  await assert.rejects(status({ code: CODE, fetchImpl: hang, timeout: 20 }), (err) => err.kind === 'timeout');
  const controller = new AbortController();
  const pending = proofread({ system: 's', prompt: 'p', code: CODE, fetchImpl: hang, signal: controller.signal, timeout: 5000 });
  controller.abort();
  await assert.rejects(pending, (err) => err.kind === 'cancelled');
});

test('Bridge v2 sync preference defaults to true and persists under signout.bridge.v2.sync', () => {
  const storage = memoryStorage();
  assert.equal(loadBridgeSync(storage), true);
  saveBridgeSync(false, storage);
  assert.equal(loadBridgeSync(storage), false);
  assert.equal(storage.map.get('signout.bridge.v2.sync'), 'false');
  saveBridgeSync(true, storage);
  assert.equal(loadBridgeSync(storage), true);
  storage.setItem('signout.bridge.v2.sync', '{"sync":false}');
  assert.equal(loadBridgeSync(storage), false);
  storage.setItem('signout.bridge.v2.sync', 'corrupt-json');
  assert.equal(loadBridgeSync(storage), true);
  assert.equal(loadBridgeSync({ getItem: () => { throw new Error('private'); } }), true);
});

test('Bridge v2 capability detection and status description stay backwards-compatible with v1', () => {
  const v1 = { app: 'Han Slide', version: '1.13.0', api: 1, model: 'PPLX 27B', ready: true, why: '' };
  assert.equal(isBridgeV2(v1), false);
  assert.equal(hasCapability(v1, 'clinical_scores'), false);
  assert.equal(describeStatus(v1), 'Connected to Han Slide 1.13.0: PPLX 27B is ready.');

  const v2 = {
    app: 'Han Slide',
    version: '1.19.0',
    api: 2,
    paired: true,
    model: 'PPLX 27B',
    ready: true,
    why: '',
    capabilities: ['proofread', 'clinical_scores', 'clinical_part_sync', 'clinical_completeness', 'teaching_export']
  };
  assert.equal(isBridgeV2(v2), true);
  assert.equal(isBridgeV2({ api: 3 }), true);
  assert.equal(isBridgeV2(null), false);
  assert.equal(hasCapability(v2, 'clinical_scores'), true);
  assert.equal(hasCapability(v2, 'clinical_part_sync'), true);
  assert.equal(hasCapability(v2, 'unknown_cap'), false);
  const readyLine = describeStatus(v2);
  assert.match(readyLine, /^Connected to Han Slide 1\.19\.0: PPLX 27B is ready/);
  assert.match(readyLine, /Bridge v2/);
  assert.match(readyLine, /scores/);
  assert.match(readyLine, /part sync/);
  assert.match(readyLine, /completeness/);

  const v2NotReady = { ...v2, ready: false, why: 'model not loaded' };
  const notReadyLine = describeStatus(v2NotReady);
  assert.match(notReadyLine, /Bridge v2/);
  assert.match(notReadyLine, /not ready: model not loaded\.$/);
});

test('clinicalContext: GET /v2/clinical/context with bearer auth and strict fetch options', async () => {
  const payload = { accession: '26ZZ012345', part: 'A', block: 'A1', stain: 'H&E', slideID: 'S-1' };
  const { calls, fetchImpl } = stub(200, payload);
  const res = await clinicalContext({ code: CODE, fetchImpl });
  assert.deepEqual(res, payload);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:47321/v2/clinical/context');
  assert.equal(calls[0].init.method, 'GET');
  assert.deepEqual(calls[0].init.headers, { Authorization: 'Bearer AB12-CD34-EF56-GH78' });
  assert.equal(calls[0].init.body, undefined);
  assert.equal(calls[0].init.mode, 'cors');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.referrerPolicy, 'no-referrer');
});

test('clinicalFocus: POST /v2/clinical/focus with defaults and explicit options', async () => {
  const { calls, fetchImpl } = stub(200, { ok: true, highlightedSlides: 3 });
  const res = await clinicalFocus({ accession: '26ZZ012345', part: 'B' }, { code: CODE, fetchImpl });
  assert.deepEqual(res, { ok: true, highlightedSlides: 3 });
  assert.equal(calls[0].url, 'http://127.0.0.1:47321/v2/clinical/focus');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(calls[0].init.body), { accession: '26ZZ012345', part: 'B', block: '', activate: false });

  await clinicalFocus({ accession: '26ZZ012345', part: 'C', block: 'C2', activate: true }, { code: CODE, fetchImpl });
  assert.deepEqual(JSON.parse(calls[1].init.body), { accession: '26ZZ012345', part: 'C', block: 'C2', activate: true });
});

test('clinicalScores and clinicalCompleteness: GET with URL-encoded accession and guard on blank accession', async () => {
  const { calls, fetchImpl } = stub(200, { accession: 'S26/01234', scores: [] });
  await clinicalScores('S26/01234', { code: CODE, fetchImpl });
  assert.equal(calls[0].url, 'http://127.0.0.1:47321/v2/clinical/scores?accession=S26%2F01234');
  assert.equal(calls[0].init.method, 'GET');

  await clinicalCompleteness('26ZZ012345', { code: CODE, fetchImpl });
  assert.equal(calls[1].url, 'http://127.0.0.1:47321/v2/clinical/completeness?accession=26ZZ012345');
  assert.equal(calls[1].init.method, 'GET');

  await assert.rejects(clinicalScores('  ', { code: CODE, fetchImpl }), (err) => err instanceof HanSlideError && err.kind === 'invalid');
  await assert.rejects(clinicalCompleteness('', { code: CODE, fetchImpl }), (err) => err instanceof HanSlideError && err.kind === 'invalid');
  assert.equal(calls.length, 2);
});

test('clinicalJump: POST /v2/clinical/jump sends slide bookmark coordinates with default angle 0', async () => {
  const { calls, fetchImpl } = stub(200, { ok: true });
  await clinicalJump({ accession: '26ZZ012345', slideID: 'SLIDE-4', x: 0.42, y: 0.68, zoom: 20 }, { code: CODE, fetchImpl });
  assert.equal(calls[0].url, 'http://127.0.0.1:47321/v2/clinical/jump');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    accession: '26ZZ012345',
    slideID: 'SLIDE-4',
    x: 0.42,
    y: 0.68,
    zoom: 20,
    angle: 0
  });
});

test('teachingExport: POST /v2/teaching/export sends bundle and rejects invalid bundle', async () => {
  const bundle = {
    schema: 'han-teaching-export/v1',
    destination: 'local_pathexam_only',
    accession: '26ZZ012345',
    age: 42,
    sex: 'F',
    site: 'Thyroid',
    diagnosis: 'Papillary thyroid carcinoma'
  };
  const { calls, fetchImpl } = stub(200, { ok: true, id: 'pearl-1' });
  const res = await teachingExport(bundle, { code: CODE, fetchImpl });
  assert.deepEqual(res, { ok: true, id: 'pearl-1' });
  assert.equal(calls[0].url, 'http://127.0.0.1:47321/v2/teaching/export');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), bundle);
  await assert.rejects(teachingExport(null, { code: CODE, fetchImpl }), (err) => err instanceof HanSlideError && err.kind === 'invalid');
});

test('Bridge v2 non-proofread errors return feature-appropriate messages including 404 unsupported', async () => {
  const { fetchImpl: f404 } = stub(404, { error: 'not_found' });
  await assert.rejects(
    clinicalScores('26ZZ012345', { code: CODE, fetchImpl: f404 }),
    (err) => err instanceof HanSlideError && err.kind === 'unsupported' && err.status === 404 &&
      err.message === 'Han Slide does not support this Bridge v2 feature yet; update Han Slide.'
  );

  const { fetchImpl: f500 } = stub(500, { error: 'disk busy' });
  await assert.rejects(
    clinicalContext({ code: CODE, fetchImpl: f500 }),
    (err) => err instanceof HanSlideError && err.kind === 'failed' && err.status === 500 &&
      /Han Slide request failed: disk busy \(500\)\./.test(err.message)
  );

  const { fetchImpl: f409 } = stub(409, { why: 'no active case open' });
  await assert.rejects(
    clinicalFocus({ accession: '26ZZ012345', part: 'A' }, { code: CODE, fetchImpl: f409 }),
    (err) => err instanceof HanSlideError && err.status === 409 && /not ready for this request: no active case open/.test(err.message)
  );

  const hang = (url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
  const controller = new AbortController();
  const pending = clinicalContext({ code: CODE, fetchImpl: hang, signal: controller.signal, timeout: 5000 });
  controller.abort();
  await assert.rejects(pending, (err) => err.kind === 'cancelled' && /Request to Han Slide was cancelled/.test(err.message));
});

test('deep-link ?case= normalises accessions and survives OAuth redirect via sessionStorage', () => {
  assert.equal(parseCaseParam('?case=26ZZ012345'), '26ZZ012345');
  assert.equal(parseCaseParam('?case=s%2026-01185'), 'S2601185');
  assert.equal(parseCaseParam('?accession=26-zz_012345'), '26ZZ012345');
  assert.equal(parseCaseParam('?case=   '), '');
  assert.equal(parseCaseParam(''), '');

  const storage = memoryStorage();
  // Step 1: initial hit on ?case= before Google sign-in stashes it.
  assert.equal(stashPendingCase('?case=26ZZ012345', storage), '26ZZ012345');
  // Step 2: after Google redirects back to the bare URL (no ?case=), takePendingCase returns it once and clears it.
  assert.equal(takePendingCase('', storage), '26ZZ012345');
  assert.equal(takePendingCase('', storage), '');

  // Step 3: denied/cancelled sign-in clears any stashed accession.
  stashPendingCase('?case=26ZZ099999', storage);
  clearPendingCase(storage);
  assert.equal(takePendingCase('', storage), '');

  // Step 4: explicit URL parameter overrides stale storage and clears storage.
  stashPendingCase('?case=26ZZ011111', storage);
  assert.equal(takePendingCase('?case=26ZZ022222', storage), '26ZZ022222');
  assert.equal(takePendingCase('', storage), '');
});

test('stripCaseParam removes only case/accession query params and preserves others', () => {
  assert.equal(stripCaseParam('https://hanyangtan-beep.github.io/signout-app/?case=26ZZ012345'), '/signout-app/');
  assert.equal(stripCaseParam('https://hanyangtan-beep.github.io/signout-app/?foo=1&case=26ZZ012345#top'), '/signout-app/?foo=1#top');
  assert.equal(stripCaseParam('https://hanyangtan-beep.github.io/signout-app/?accession=S26-01185'), '/signout-app/');
  assert.equal(stripCaseParam('https://hanyangtan-beep.github.io/signout-app/'), null);
});

test('openCase tags missing accession errors with notFound = true', async () => {
  const api = async () => ({
    ok: true,
    json: async () => ({ valueRanges: [{ values: [['26ZZ012345']] }, { values: [['doc-1']] }] })
  });
  await assert.rejects(
    openCase({ sheetId: 'sheet-1' }, '26ZZ999999', api),
    (err) => err.notFound === true && /No saved case for 26ZZ999999/.test(err.message)
  );
});

test('accessionsMatch and openCase match padded and unpadded accessions', async () => {
  assert.equal(accessionsMatch('26ZZ012345', '26ZZ12345'), true);
  assert.equal(accessionsMatch('26ZZ-12345', '26ZZ012345'), true);
  assert.equal(accessionsMatch('S26-01185', 'S261185'), true);
  assert.equal(accessionsMatch('26ZZ012345', '26ZZ012346'), false);

  const savedCase = { meta: { accession: '26ZZ12345', status: 'draft' }, parts: [] };
  const api = async (_cfg, url) => {
    if (url.includes('values:batchGet')) {
      return { ok: true, json: async () => ({ valueRanges: [{ values: [['26ZZ12345']] }, { values: [['doc-9']] }] }) };
    }
    return {
      ok: true,
      json: async () => ({
        values: [['26ZZ12345', '2026-12-03', 'draft', 'prostate', '1', 'https://docs.google.com/d/doc-9', 'doc-9', JSON.stringify(savedCase)]]
      })
    };
  };
  const opened = await openCase({ sheetId: 'sheet-2' }, '26ZZ012345', api);
  assert.equal(opened.meta.accession, '26ZZ12345');
  assert.equal(opened.drive.docId, 'doc-9');
});
