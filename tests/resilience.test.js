import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ensureFolder, ensureSheet, listCases, openCase, fetchCohortRows, loadDriveAiRules, loadDrivePathExamState, isFolderInaccessibleError } from '../src/drive.js';
import { loadConfig, saveConfig, accountConfig, DEFAULTS } from '../src/config.js';
import { canAttemptReleaseRecovery } from '../src/offline.js';
import { saveLocalPathExamState, PATHEXAM_STATE_KEY, PATHEXAM_CATALOG_SCHEMA } from '../src/pathexam.js';
import {
  COHORT_CACHE_KEY,
  slimCohortRowsForCache,
  saveCohortCache,
  loadCohortCache,
  computeStageMigrationReport,
  computeClinicalQa,
  computeReadinessBlindSpots
} from '../src/observatory.js';
import { parseAuthHash, consumeRedirect, fetchUserInfo, gfetchQuiet, isSignedIn } from '../src/gauth.js';

async function withLocalStorage(initialObj, fn, { quotaLimitBytes = Infinity } = {}) {
  const map = new Map(Object.entries(initialObj || {}).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  const totalBytes = () => [...map.entries()].reduce((n, [k, v]) => n + k.length + v.length, 0);
  const prev = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      const str = String(v);
      const existing = map.get(k) || '';
      if (totalBytes() - existing.length + str.length > quotaLimitBytes) {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      }
      map.set(k, str);
    },
    removeItem: (k) => { map.delete(k); }
  };
  try {
    return await fn(map);
  } finally {
    if (prev === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prev;
  }
}

test('isFolderInaccessibleError only classifies 403/404 as inaccessible and never transient/5xx/429/network errors', () => {
  assert.equal(isFolderInaccessibleError(Object.assign(new Error('Forbidden'), { status: 403 })), true);
  assert.equal(isFolderInaccessibleError(Object.assign(new Error('Not found'), { status: 404 })), true);
  assert.equal(isFolderInaccessibleError(new Error('Google API 404: File not found')), true);
  assert.equal(isFolderInaccessibleError(new Error('Google API 403: Insufficient permissions')), true);

  assert.equal(isFolderInaccessibleError(new TypeError('Failed to fetch')), false);
  assert.equal(isFolderInaccessibleError(Object.assign(new Error('Rate limit'), { status: 429 })), false);
  assert.equal(isFolderInaccessibleError(Object.assign(new Error('Unavailable'), { status: 503 })), false);
  assert.equal(isFolderInaccessibleError(Object.assign(new Error('Not signed in'), { status: 401 })), false);
});

test('ensureFolder rethrows transient network/503/429 errors without overwriting folderId or wiping sheetId', async () => {
  for (const transientErr of [
    new TypeError('Failed to fetch'),
    Object.assign(new Error('Google API 503: Backend Error'), { status: 503 }),
    Object.assign(new Error('Google API 429: Rate Limit Exceeded'), { status: 429 })
  ]) {
    let extraCalls = 0;
    const api = async (_cfg, url) => {
      if (url.includes('/files/REAL_FOLDER?')) throw transientErr;
      extraCalls += 1;
      return { json: async () => ({ files: [{ id: 'WRONG_FOLDER' }] }) };
    };
    const initialCfg = { accounts: { 'doc@example.com': { folderId: 'REAL_FOLDER', sheetId: 'REAL_SHEET' } } };
    await withLocalStorage({ 'signout.config.v1': initialCfg }, async () => {
      const cfg = accountConfig(loadConfig(), 'doc@example.com');
      await assert.rejects(() => ensureFolder(cfg, api), (err) => err === transientErr);
      assert.equal(extraCalls, 0, 'must not search/create another folder on transient failure');
      assert.equal(cfg.folderId, 'REAL_FOLDER');
      assert.equal(cfg.sheetId, 'REAL_SHEET');
      const stored = accountConfig(loadConfig(), 'doc@example.com');
      assert.equal(stored.folderId, 'REAL_FOLDER');
      assert.equal(stored.sheetId, 'REAL_SHEET');
    });
  }
});

test('concurrent ensureFolder and ensureSheet calls on boot share a single in-flight lookup without creating duplicate folders/sheets', async () => {
  const calls = [];
  const api = async (_cfg, url, init = {}) => {
    const u = decodeURIComponent(url).replace(/\+/g, ' ');
    calls.push(`${init.method || 'GET'} ${u}`);
    await new Promise((r) => setTimeout(r, 15));
    if (u.includes('/files/SEED_OTHER?')) {
      throw Object.assign(new Error('Google API 404: File not found'), { status: 404 });
    }
    if (u.includes("mimeType='application/vnd.google-apps.folder'") && (init.method || 'GET') === 'GET') {
      return { json: async () => ({ files: [] }) };
    }
    if ((init.method || 'GET') === 'POST' && u.includes('files?fields=id')) {
      const body = JSON.parse(init.body);
      if (body.mimeType === 'application/vnd.google-apps.folder') return { json: async () => ({ id: 'CREATED_FOLDER' }) };
      return { json: async () => ({ id: 'CREATED_SHEET' }) };
    }
    if (u.includes("mimeType='application/vnd.google-apps.spreadsheet'")) {
      return { json: async () => ({ files: [] }) };
    }
    if (u.includes('ai-rules.json') || u.includes('pathexam-catalog.v1.json')) {
      return { json: async () => ({ files: [] }) };
    }
    if (init.method === 'PUT') return { json: async () => ({}) };
    throw new Error(`Unexpected call: ${init.method || 'GET'} ${u}`);
  };

  await withLocalStorage({}, async () => {
    const cfg = { ...DEFAULTS, folderId: 'SEED_OTHER', sheetId: '', account: 'newdoc@example.com' };
    const [aiRes, peRes, sheetId] = await Promise.all([
      loadDriveAiRules(cfg, api),
      loadDrivePathExamState(cfg, api),
      ensureSheet(cfg, api)
    ]);
    assert.equal(aiRes.found, false);
    assert.equal(peRes.found, false);
    assert.equal(sheetId, 'CREATED_SHEET');

    const folderCreates = calls.filter((c) => c.startsWith('POST ') && c.includes('files?fields=id'));
    // Exactly 1 folder POST + 1 spreadsheet POST (not 3 duplicate folders!)
    assert.equal(folderCreates.length, 2, `Expected 1 folder + 1 sheet creation, got: ${calls.join('\n')}`);
    assert.equal(cfg.folderId, 'CREATED_FOLDER');
    assert.equal(cfg.sheetId, 'CREATED_SHEET');
  });
});

test('listCases, openCase, and fetchCohortRows self-heal automatically when a cached sheetId returns 404', async () => {
  const sampleCase = { schemaId: 'gastric_biopsy', parts: [{ label: 'A', templateId: 'gastric_biopsy', values: { hp: 'Absent' } }], meta: { accession: '26S0001' } };
  const sampleRow = ['26S0001', '2026-12-06T10:00:00Z', 'draft', 'gastric_biopsy', '1', 'https://docs.google.com/document/d/D1/edit', 'D1', JSON.stringify(sampleCase), '95', 'ready', '2026-12-06T10:01:00Z'];

  const makeApi = () => async (_cfg, url) => {
    const u = decodeURIComponent(url);
    if (u.includes('/spreadsheets/STALE_SHEET/')) {
      throw Object.assign(new Error('Google API 404: Requested entity was not found.'), { status: 404 });
    }
    if (u.includes('/files/MY_FOLDER?')) {
      return { json: async () => ({ id: 'MY_FOLDER', trashed: false, mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true } }) };
    }
    if (u.includes("name='Sign-out+cases'") || u.includes("name='Sign-out cases'")) {
      return { json: async () => ({ files: [{ id: 'FRESH_SHEET', name: 'Sign-out cases' }] }) };
    }
    if (u.includes('/spreadsheets/FRESH_SHEET/values:batchGet')) {
      if (u.includes('majorDimension=ROWS')) {
        return { json: async () => ({ valueRanges: [{ values: [sampleRow.slice(0, 7)] }, { values: [sampleRow.slice(8, 11)] }] }) };
      }
      return { json: async () => ({ valueRanges: [{ values: [['26S0001']] }, { values: [['D1']] }] }) };
    }
    if (u.includes('/spreadsheets/FRESH_SHEET/values/A2:K2000')) {
      return { json: async () => ({ values: [sampleRow] }) };
    }
    if (u.includes('/spreadsheets/FRESH_SHEET/values/A2:K2')) {
      return { json: async () => ({ values: [sampleRow] }) };
    }
    throw new Error(`Unexpected URL: ${u}`);
  };

  await withLocalStorage({ 'signout.config.v1': { accounts: { 'doc@example.com': { folderId: 'MY_FOLDER', sheetId: 'STALE_SHEET' } } } }, async () => {
    const cfg1 = accountConfig(loadConfig(), 'doc@example.com');
    const listed = await listCases(cfg1, makeApi());
    assert.equal(listed.length, 1);
    assert.equal(listed[0].accession, '26S0001');
    assert.equal(cfg1.sheetId, 'FRESH_SHEET');

    const cfg2 = { ...cfg1, sheetId: 'STALE_SHEET' };
    const opened = await openCase(cfg2, '26S0001', makeApi());
    assert.equal(opened.meta.accession, '26S0001');
    assert.equal(cfg2.sheetId, 'FRESH_SHEET');

    const cfg3 = { ...cfg1, sheetId: 'STALE_SHEET' };
    const cohort = await fetchCohortRows(cfg3, makeApi());
    assert.equal(cohort.length, 1);
    assert.equal(cfg3.sheetId, 'FRESH_SHEET');
  });
});

test('gfetchQuiet drops a 401 token without navigating away, and fetchUserInfo retries once on a transient network blip', async () => {
  const prevWindow = globalThis.window;
  const prevSession = globalThis.sessionStorage;
  const prevDoc = globalThis.document;
  const prevHist = globalThis.history;
  const prevFetch = globalThis.fetch;

  const sessionMap = new Map();
  let assignedUrl = null;
  let redirectEvents = 0;

  globalThis.sessionStorage = {
    getItem: (k) => sessionMap.get(k) || null,
    setItem: (k, v) => sessionMap.set(k, String(v)),
    removeItem: (k) => sessionMap.delete(k)
  };
  globalThis.window = {
    location: {
      origin: 'https://hanyangtan-beep.github.io',
      pathname: '/signout-app/',
      hash: `#state=signin:1&access_token=ya29.test&expires_in=3600`,
      assign: (u) => { assignedUrl = u; }
    }
  };
  globalThis.history = { replaceState: () => {} };
  globalThis.document = { dispatchEvent: () => { redirectEvents += 1; } };

  try {
    assert.ok(parseAuthHash(globalThis.window.location.hash));
    consumeRedirect();
    assert.equal(isSignedIn(), true);

    // 1. Transient blip on first attempt of fetchUserInfo, succeeds on retry
    let aboutCalls = 0;
    globalThis.fetch = async (url) => {
      if (url.includes('drive/v3/about')) {
        aboutCalls += 1;
        if (aboutCalls === 1) throw new TypeError('Failed to fetch');
        return { ok: true, status: 200, json: async () => ({ user: { emailAddress: 'pathologist@example.com' } }) };
      }
      return { ok: false, status: 503, json: async () => ({}) };
    };
    const resolvedEmail = await fetchUserInfo('ya29.test');
    assert.equal(resolvedEmail, 'pathologist@example.com');
    assert.equal(aboutCalls, 2);

    // 2. gfetchQuiet receives 401: drops token cleanly and NEVER redirects window
    globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'Invalid Credentials' } }) });
    await assert.rejects(
      () => gfetchQuiet({ clientId: DEFAULTS.clientId }, 'https://www.googleapis.com/drive/v3/files'),
      (err) => err.status === 401 && /Not signed in/.test(err.message)
    );
    assert.equal(isSignedIn(), false);
    assert.equal(assignedUrl, null);
    assert.equal(redirectEvents, 0);
  } finally {
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevSession === undefined) delete globalThis.sessionStorage; else globalThis.sessionStorage = prevSession;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
    if (prevHist === undefined) delete globalThis.history; else globalThis.history = prevHist;
    globalThis.fetch = prevFetch;
  }
});

test('canAttemptReleaseRecovery prevents reload loops while allowing one recovery per build id', () => {
  const now = 1_700_000_000_000;
  assert.equal(canAttemptReleaseRecovery('', null, now), false);
  assert.equal(canAttemptReleaseRecovery('build-a', null, now), true);
  assert.equal(canAttemptReleaseRecovery('build-a', JSON.stringify({ build: 'build-a', at: now - 5_000 }), now), false);
  assert.equal(canAttemptReleaseRecovery('build-a', JSON.stringify({ build: 'build-a', at: now - 65_000 }), now), true);
  assert.equal(canAttemptReleaseRecovery('build-b', JSON.stringify({ build: 'build-a', at: now - 5_000 }), now), true);
  assert.equal(canAttemptReleaseRecovery('build-a', '{corrupt-json', now), true);
});

test('slimCohortRowsForCache strips clinical/imaging/macro/edits while preserving analytics, and saveConfig/saveLocalPathExamState evict cohort cache on quota pressure', async () => {
  const fullRows = [
    {
      rowNumber: 2,
      accession: '26ZZ001',
      updated: '2026-12-05T12:00:00Z',
      status: 'signed',
      template: 'endometrial_carcinoma',
      parts: '1',
      review_score: '92',
      review_band: 'ready',
      review_at: '2026-12-05T12:05:00Z',
      caseState: {
        schemaId: 'endometrial_carcinoma',
        meta: {
          accession: '26ZZ001',
          clinical: 'Sensitive clinical history text '.repeat(40),
          imaging: 'MRI pelvis private notes '.repeat(40),
          macro: 'Uterus weighing 120 g '.repeat(60),
          blockKey: 'A1-A8 tumour '.repeat(30)
        },
        edits: { microscopy: 'Edited block prose '.repeat(40) },
        review: { score: 92, band: 'ready', items: [{ category: 'staging', summary: 'Check LVSI count' }] },
        audit: { verdict: 'warn', summary: 'Review LVI', findings: [{ category: 'staging', summary: 'Substantial LVSI upstages FIGO 2023' }] },
        parts: [{
          label: 'A',
          templateId: 'endometrial_carcinoma',
          values: { histType: 'Endometrioid carcinoma, NOS', figoGrade: 'Grade 1', myoInvasion: '<50%', lvsi: 'Substantial (>=5 vessels)', ihc: 'p53 wild-type, MMR intact' }
        }]
      }
    }
  ];

  const aiEvents = [
    { workflow: 'proofread', action: 'accepted', templateId: 'endometrial_carcinoma', count: 2, tag: 'laterality' }
  ];

  const slim = slimCohortRowsForCache(fullRows);
  assert.equal(slim[0].caseState.meta, undefined, 'meta (imaging/clinical/macro) must never be written to cohort localStorage cache');
  assert.equal(slim[0].caseState.edits, undefined, 'edits must never be written to cohort localStorage cache');
  assert.deepEqual(computeStageMigrationReport(slim), computeStageMigrationReport(fullRows));
  assert.deepEqual(computeClinicalQa(slim), computeClinicalQa(fullRows));
  const blind = computeReadinessBlindSpots(slim, aiEvents);
  assert.deepEqual(blind, computeReadinessBlindSpots(fullRows, aiEvents));
  assert.ok(blind.topBlindSpots.some((b) => /Substantial LVSI/.test(b.label)));
  assert.ok(blind.topBlindSpots.some((b) => /proofread: laterality/.test(b.label) && b.count === 2));

  // Simulate tight localStorage quota occupied by cohort cache: both saveConfig and saveLocalPathExamState evict cohort cache and succeed!
  await withLocalStorage({}, async (map) => {
    saveCohortCache(fullRows);
    const cachedRaw = map.get(COHORT_CACHE_KEY);
    assert.ok(cachedRaw && !cachedRaw.includes('MRI pelvis private notes'));
    assert.equal(loadCohortCache().rows.length, 1);
  });

  await withLocalStorage(
    { [COHORT_CACHE_KEY]: 'x'.repeat(900) },
    async (map) => {
      saveConfig({ sheetId: 'CRITICAL_SHEET_ID' });
      assert.equal(map.has(COHORT_CACHE_KEY), false, 'disposable cohort cache evicted to make room for config');
      assert.equal(loadConfig().sheetId, 'CRITICAL_SHEET_ID');
    },
    { quotaLimitBytes: 1000 }
  );

  await withLocalStorage(
    { [COHORT_CACHE_KEY]: 'y'.repeat(900) },
    async (map) => {
      saveLocalPathExamState({
        version: 1,
        catalog: { schema: PATHEXAM_CATALOG_SCHEMA, totalSlides: 10, entities: [] }
      });
      assert.equal(map.has(COHORT_CACHE_KEY), false, 'disposable cohort cache evicted to make room for PathExam state');
      assert.ok(map.has(PATHEXAM_STATE_KEY));
    },
    { quotaLimitBytes: 1000 }
  );
});
