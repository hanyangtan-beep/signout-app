import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate } from 'node:timers';
import { loadTemplate } from '../src/registry.js';
import { createCase, generateCase } from '../src/engine.js';
import { reportSections, ruleChecks } from '../src/proofread.js';
import { computeReadiness } from '../src/readiness.js';
import { saveCase, ensureFolder } from '../src/drive.js';
import { buildSite } from '../tools/build-lib.js';

test('generateCase exposes engineGenerated macro and blockKey even when LIS overrides are active', async () => {
  const tpl = await loadTemplate('skin_excision');
  const templates = { skin_excision: tpl };
  const cs = createCase(tpl.schema);
  cs.parts[0].values.specimenType = 'Ellipse';
  cs.parts[0].values.lengthMm = '25';
  cs.parts[0].values.widthMm = '12';
  cs.parts[0].values.depthMm = '6';
  cs.parts[0].values.blockCount = '3';
  const baseline = generateCase(templates, cs);
  assert.ok(baseline.macro.length > 0, 'expected generated macro');

  cs.meta = {
    ...(cs.meta || {}),
    macro: 'Received in formalin is a pasted LIS macroscopic description.',
    useLisMacro: true,
    blockKey: 'A1: pasted LIS block key.',
    useLisBlockKey: true
  };
  const overridden = generateCase(templates, cs);
  assert.equal(overridden.source.macro, 'lis');
  assert.equal(overridden.macro, cs.meta.macro);
  assert.equal(overridden.engineGenerated.macro, baseline.macro);
  assert.equal(overridden.engineGenerated.blockKey, baseline.blockKey);
});

test('computeReadiness produces identical results when reusing precomputed sections and ruleItems', async () => {
  const tpl = await loadTemplate('colonic_polyp');
  const templates = { colonic_polyp: tpl };
  const cs = createCase(tpl.schema);
  cs.meta = { accession: '26S12345', status: 'draft' };
  cs.parts[0].values.polypType = 'Tubular adenoma';
  cs.comment = 'Sections shows tubular adenoma..'; // triggers deterministic ruleChecks items
  const out = generateCase(templates, cs);
  const sections = reportSections(out);
  const ruleItems = ruleChecks(sections);
  assert.ok(ruleItems.length >= 1, 'expected at least one deterministic proofreading rule hit');

  const direct = computeReadiness({
    caseState: cs,
    out,
    schemas: [tpl.schema],
    userEdited: true
  });
  const reused = computeReadiness({
    caseState: cs,
    out,
    schemas: [tpl.schema],
    userEdited: true,
    sections,
    ruleItems
  });
  assert.deepEqual(reused, direct);
});

test('Drive ensureFolder memoises verified (account, folderId) per session and self-heals on mid-session 404', async () => {
  const FOLDER = 'application/vnd.google-apps.folder';
  const calls = [];
  let foldDeleted = false;
  let round = 0;
  let pending = null;

  const api = (_cfg, rawUrl, init = {}) => {
    if (!pending) {
      round += 1;
      pending = new Promise((resolve) => setImmediate(() => { pending = null; resolve(); }));
    }
    const url = decodeURIComponent(rawUrl);
    const method = init.method || 'GET';
    const entry = { round, method, url };
    calls.push(entry);
    return pending.then(() => {
      if (url.includes('values:batchGet')) {
        return { ok: true, status: 200, json: async () => ({ valueRanges: [{ values: [[]] }, { values: [[]] }] }) };
      }
      if (method === 'GET' && url.includes('/drive/v3/files/FOLD-1')) {
        if (foldDeleted) throw Object.assign(new Error('Google API 404: Folder missing'), { status: 404 });
        return { ok: true, status: 200, json: async () => ({ id: 'FOLD-1', mimeType: FOLDER, trashed: false, capabilities: { canAddChildren: true } }) };
      }
      if (method === 'GET' && url.includes('/drive/v3/files?')) {
        return { ok: true, status: 200, json: async () => ({ files: [{ id: 'FOLD-RECOVERED', name: 'Pathology reports' }] }) };
      }
      if (method === 'POST' && url.includes('uploadType=multipart')) {
        if (foldDeleted && String(init.body || '').includes('"FOLD-1"')) {
          throw Object.assign(new Error('Google API 404: Parent folder not found'), { status: 404 });
        }
        return { ok: true, status: 200, json: async () => ({ id: foldDeleted ? 'DOC-RECOVERED' : 'DOC-OK' }) };
      }
      if (method === 'POST' && url.includes(':append')) {
        return { ok: true, status: 200, json: async () => ({ updates: { updatedRange: 'Sheet1!A2:K2' } }) };
      }
      throw new Error(`Unexpected call: ${method} ${url}`);
    });
  };

  const out = { specimens: 'Stomach', microscopy: 'Mucosa.', diagnosis: 'STOMACH, biopsy: benign.' };
  const cfgA = { account: 'doc.a@example.org', clientId: 'x', folderId: 'FOLD-1', sheetId: 'SHEET-A', sheetName: 'Sign-out cases' };

  // First new save in session verifies FOLD-1 alongside lookupRow (4 calls).
  await saveCase(cfgA, { schemaId: 'gastric_biopsy', parts: [{}], meta: { accession: 'S26-101' } }, out, api);
  assert.equal(calls.filter((c) => c.method === 'GET' && c.url.includes('/drive/v3/files/FOLD-1')).length, 1);
  assert.equal(calls.length, 4);

  // Second new save in the same session for the same account skips the redundant folder GET (3 calls).
  calls.length = 0;
  await saveCase(cfgA, { schemaId: 'gastric_biopsy', parts: [{}], meta: { accession: 'S26-102' } }, out, api);
  assert.equal(calls.filter((c) => c.method === 'GET' && c.url.includes('/drive/v3/files/FOLD-1')).length, 0);
  assert.equal(calls.length, 3);

  // Different account on the same api instance still verifies folder access independently.
  const cfgB = { account: 'doc.b@example.org', clientId: 'x', folderId: 'FOLD-1', sheetId: 'SHEET-B', sheetName: 'Sign-out cases' };
  const resolvedB = await ensureFolder(cfgB, api);
  assert.equal(resolvedB, 'FOLD-1');
  assert.equal(calls.filter((c) => c.method === 'GET' && c.url.includes('/drive/v3/files/FOLD-1')).length, 1);

  // If FOLD-1 is deleted mid-session, writeDoc catches the 404, invalidates the folder cache, and recreates in FOLD-RECOVERED.
  foldDeleted = true;
  calls.length = 0;
  const savedRecovered = await saveCase(cfgA, { schemaId: 'gastric_biopsy', parts: [{}], meta: { accession: 'S26-103' } }, out, api);
  assert.equal(savedRecovered.docId, 'DOC-RECOVERED');
});

test('built site splits non-boot modules off startup, minifies JSON/CSS, and loads external fonts non-blockingly', async () => {
  const tmp = await mkdtemp(path.join(tmpdir(), 'signout-speed1-'));
  try {
    const outDir = path.join(tmp, 'dist');
    const built = await buildSite({ outDir, writeManifest: false });
    const html = await readFile(path.join(outDir, 'index.html'), 'utf8');
    const swList = JSON.parse(await readFile(path.join(outDir, 'sw-files.json'), 'utf8'));

    // 1. Non-render-blocking external font CSS + Fontshare preconnect
    assert.match(html, /<link rel="preconnect" href="https:\/\/api\.fontshare\.com" crossorigin \/>/);
    assert.match(html, /<link href="https:\/\/api\.fontshare\.com\/v2\/css[^"]*"[^>]*media="print" onload="this\.media='all'"/);
    assert.match(html, /<link href="https:\/\/fonts\.googleapis\.com\/css2[^"]*"[^>]*media="print" onload="this\.media='all'"/);
    assert.match(html, /<noscript>[\s\S]*api\.fontshare\.com[\s\S]*<\/noscript>/);

    // 2. Minified dist/styles.css and compacted dist JSON files (source manifest remains multi-line)
    const srcManifest = await readFile(path.resolve('templates/manifest.json'), 'utf8');
    const distManifest = await readFile(path.join(outDir, 'templates', 'manifest.json'), 'utf8');
    const distSchema = await readFile(path.join(outDir, 'schemas', 'gastric_biopsy.json'), 'utf8');
    const srcCss = await readFile(path.resolve('styles.css'), 'utf8');
    const distCss = await readFile(path.join(outDir, 'styles.css'), 'utf8');
    assert.ok(srcManifest.split('\n').length > 1000, 'source manifest stays pretty-printed');
    assert.equal(distManifest.trim().split('\n').length, 1, 'dist manifest is compacted to one line');
    assert.equal(distSchema.trim().split('\n').length, 1, 'dist schema JSON is compacted to one line');
    assert.ok(distManifest.length < srcManifest.length * 0.7, 'dist manifest saves >30% raw bytes');
    assert.ok(distCss.length < srcCss.length * 0.85, 'dist styles.css is minified');

    // 3. Lazy modules are split into dedicated chunks outside appChunks (startup JS) but kept in sw-files.json
    const allChunks = Object.keys(swList.files).filter((p) => p.startsWith('chunks/'));
    for (const prefix of [
      'frozenbatch-',
      'dish_calculator-',
      'prostate_calculator-',
      'panels-',
      'suggest-',
      'bridgescores-',
      'teachingexport-',
      'exampractice-',
      'aidraft-',
      'aiihc-',
      'aiblockkey-',
      'aiextract-'
    ]) {
      const chunk = allChunks.find((p) => p.startsWith(`chunks/${prefix}`));
      assert.ok(chunk, `expected lazy chunk chunks/${prefix}* in sw-files.json`);
      assert.ok(!built.appChunks.includes(chunk), `${chunk} must not be eagerly loaded in startup appChunks`);
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
