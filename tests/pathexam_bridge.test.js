import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEntityCatalog } from '../tools/build-entity-catalog.mjs';
import {
  normalisePathExamCatalog,
  normalisePathologyText,
  indexPathExamCatalog,
  matchEntityToCatalog,
  computeCoverageReport,
  overrideKeyFor,
  buildCaseUrl,
  buildBrowseUrl,
  buildLessonUrl,
  normalisePathExamUrl,
  pushScanFlag,
  buildAiSuggestPrompt,
  parseAiSuggestResponse
} from '../src/pathexam.js';
import { loadDrivePathExamState, saveDrivePathExamState, fetchCohortRows } from '../src/drive.js';

const SAMPLE_PATHEXAM_CATALOG = {
  schema: 'pathexam-catalog/v1',
  generatedAt: '2026-12-05T12:00:00Z',
  totalSlides: 10,
  systems: { Gastrointestinal: 5, Thoracic: 2, Cytology: 2, 'Medical Renal': 1 },
  entities: [
    { key: 'gastrointestinal:colonic adenocarcinoma', label: 'Colonic adenocarcinoma', system: 'Gastrointestinal', isCytology: false, isMedical: false, count: 3, caseIds: [11, 12, 13], lessonSlugs: ['gi-crc'] },
    { key: 'gastrointestinal:sessile serrated lesion', label: 'Sessile serrated lesion', system: 'Gastrointestinal', isCytology: false, isMedical: false, count: 2, caseIds: [14, 15], lessonSlugs: [] },
    { key: 'thoracic:adenocarcinoma', label: 'Pulmonary adenocarcinoma', system: 'Thoracic', isCytology: false, isMedical: false, count: 2, caseIds: [21, 22], lessonSlugs: ['lung-adeno'] },
    { key: 'cytology:papillary thyroid carcinoma', label: 'Papillary thyroid carcinoma', system: 'Cytology', isCytology: true, isMedical: false, count: 2, caseIds: [31, 32], lessonSlugs: ['thyroid-fna'] },
    { key: 'medical_renal:iga nephropathy', label: 'IgA nephropathy', system: 'Medical Renal', isCytology: false, isMedical: true, count: 1, caseIds: [41], lessonSlugs: ['renal-iga'] }
  ],
  wishlist: {
    schema: 'pathexam-wishlist/v1',
    updatedAt: '2026-12-05T12:00:00Z',
    entities: [
      { id: 'membranous-nephropathy', name: 'Membranous nephropathy', organ: 'Medical Renal', priority: 'high', templates: [], keywords: ['Membranous nephropathy'] }
    ]
  },
  signoutFlags: [],
  lessons: [
    { slug: 'renal-iga', title: 'IgA Nephropathy', system: 'Medical Renal' }
  ]
};

test('buildEntityCatalog extracts all 132 clinical diagnostic templates cleanly', async () => {
  const cat = await buildEntityCatalog();
  assert.equal(cat.schema, 'signout-entities/v1');
  assert.ok(cat.templateCount >= 140);
  assert.ok(cat.coveredTemplateCount >= 130);
  assert.ok(cat.totalEntities >= 2000);
  const cns = cat.templates.find((t) => t.id === 'cns_tumour');
  assert.ok(cns && cns.entities.length >= 20);
  const prostate = cat.templates.find((t) => t.id === 'prostate_biopsy');
  assert.ok(prostate && prostate.entities.length >= 3);
  const cyto = cat.templates.find((t) => t.id === 'thyroid_fna');
  assert.equal(cyto.isCytology, true);
});

test('entity matching respects UK/US spelling, synonyms, organ affinity, cytology separation, and manual pins', () => {
  const index = indexPathExamCatalog(SAMPLE_PATHEXAM_CATALOG);

  // Synonym + UK/US spelling match (Sessile serrated adenoma -> Sessile serrated lesion, 2 slides = covered)
  const ssl = matchEntityToCatalog(
    { templateId: 'colonic_polyp', option: 'Sessile serrated adenoma', system: 'Gastrointestinal', isCytology: false },
    index
  );
  assert.equal(ssl.band, 'covered');
  assert.equal(ssl.count, 2);
  assert.deepEqual(ssl.caseIds, [14, 15]);

  // Thin band (1 slide) + lesson slug
  const iga = matchEntityToCatalog(
    { templateId: 'renal_biopsy', option: 'IgA nephropathy', system: 'Medical Renal', isCytology: false },
    index
  );
  assert.equal(iga.band, 'thin');
  assert.equal(iga.count, 1);
  assert.deepEqual(iga.lessonSlugs, ['renal-iga']);

  // Organ separation: generic "Adenocarcinoma" in Breast must NOT match Colonic or Pulmonary adenocarcinoma
  const breastAdeno = matchEntityToCatalog(
    { templateId: 'breast_carcinoma', option: 'Adenocarcinoma', system: 'Breast', isCytology: false },
    index
  );
  assert.equal(breastAdeno.band, 'gap');
  assert.equal(breastAdeno.count, 0);

  // Cytology separation: surgical thyroid PTC must NOT match Cytology PTC, while Thyroid FNA PTC DOES match
  const surgPtc = matchEntityToCatalog(
    { templateId: 'thyroid_carcinoma', option: 'Papillary thyroid carcinoma', system: 'Endocrine', isCytology: false },
    index
  );
  assert.equal(surgPtc.count, 0);

  const fnaPtc = matchEntityToCatalog(
    { templateId: 'thyroid_fna', option: 'Papillary thyroid carcinoma', system: 'Cytology', isCytology: true },
    index
  );
  assert.equal(fnaPtc.band, 'covered');
  assert.equal(fnaPtc.count, 2);

  // Manual pin override wins unconditionally
  const ovKey = overrideKeyFor('breast_carcinoma', 'Adenocarcinoma');
  const pinned = matchEntityToCatalog(
    { templateId: 'breast_carcinoma', option: 'Adenocarcinoma', system: 'Breast', isCytology: false },
    index,
    { [ovKey]: { keys: ['thoracic:adenocarcinoma'], ignore: false } }
  );
  assert.equal(pinned.matchType, 'pinned');
  assert.equal(pinned.count, 2);
  assert.equal(pinned.band, 'covered');
});

test('coverage report counts covered/thin/gap and wish-list priority accurately', () => {
  const miniEntities = {
    templates: [
      {
        id: 'renal_biopsy',
        name: 'Native renal biopsy',
        system: 'Medical Renal',
        isCytology: false,
        entities: [
          { fieldId: 'dx', option: 'IgA nephropathy' },
          { fieldId: 'dx', option: 'Membranous nephropathy' }
        ]
      }
    ]
  };
  const rep = computeCoverageReport(miniEntities, SAMPLE_PATHEXAM_CATALOG, {}, []);
  assert.equal(rep.totalEntities, 2);
  assert.equal(rep.thin, 1);
  assert.equal(rep.gap, 1);
  assert.equal(rep.covered, 0);
  const mnRow = rep.templates[0].rows.find((r) => r.option === 'Membranous nephropathy');
  assert.equal(mnRow.isWishlistPriority, true);
});

test('deep-link URL builders validate schemes and strip unsafe URLs', () => {
  assert.equal(normalisePathExamUrl('javascript:alert(1)'), '');
  assert.equal(normalisePathExamUrl('http://evil.example.com'), '');
  assert.equal(normalisePathExamUrl('http://127.0.0.1:8765/'), 'http://127.0.0.1:8765');
  assert.equal(buildCaseUrl('https://mac.tail-example.ts.net/', 42), 'https://mac.tail-example.ts.net/#case/42');
  assert.equal(buildBrowseUrl('https://mac.tail-example.ts.net', { q: 'IgA nephropathy', system: 'Medical Renal' }),
    'https://mac.tail-example.ts.net/#browse?q=IgA+nephropathy&system=Medical+Renal');
  assert.equal(buildLessonUrl('https://mac.tail-example.ts.net', 'renal-iga'), 'https://mac.tail-example.ts.net/#learn/renal-iga');
});

test('pushScanFlag blocks PHI, queues offline, and sends Bearer token when online', async () => {
  await assert.rejects(
    () => pushScanFlag({ baseUrl: '', token: '', flag: { entity: 'Tumour HKID A123456(7)' } }),
    /privacy guard/i
  );

  // Offline / no token queues cleanly
  const queued = await pushScanFlag({ baseUrl: '', token: '', flag: { entity: 'Minimal change disease', system: 'Medical Renal' } });
  assert.equal(queued.sent, false);
  assert.equal(queued.queued, true);

  // Online with token sends POST with Bearer header
  let captured = null;
  const sent = await pushScanFlag({
    baseUrl: 'https://mac.tail-example.ts.net',
    token: 'tok-123',
    flag: { entity: 'Minimal change disease', templateId: 'renal_biopsy', system: 'Medical Renal' },
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return { ok: true, status: 200 };
    }
  });
  assert.equal(sent.sent, true);
  assert.equal(captured.url, 'https://mac.tail-example.ts.net/api/wishlist/flag');
  assert.equal(captured.init.headers.Authorization, 'Bearer tok-123');
});

test('AI batch suggester enforces zero-PHI and drops hallucinated catalog keys', () => {
  const { promptText, batchCount } = buildAiSuggestPrompt(
    [{ templateId: 'colonic_polyp', templateName: 'Colonic polyp', system: 'Gastrointestinal', isCytology: false, option: 'SSL' }],
    SAMPLE_PATHEXAM_CATALOG
  );
  assert.equal(batchCount, 1);
  assert.ok(promptText.includes('UNMAPPED_ENTITIES'));

  const parsed = parseAiSuggestResponse(
    '```json\n{"suggestions":[{"id":"colonic_polyp::ssl","keys":["gastrointestinal:sessile serrated lesion","hallucinated:key"],"reason":"WHO synonym"}]}\n```',
    SAMPLE_PATHEXAM_CATALOG
  );
  assert.equal(parsed.length, 1);
  assert.deepEqual(parsed[0].keys, ['gastrointestinal:sessile serrated lesion']);
  assert.equal(normalisePathologyText('Oesophageal tumour'), 'esophageal tumor');
  assert.equal(normalisePathExamCatalog({ schema: 'wrong' }), null);
});

test('Drive PathExam store saves/loads zero-PHI catalog and blocks PHI, and fetchCohortRows reads A2:K', async () => {
  const config = { folderId: 'folder1', sheetId: 'sheet1', folderName: 'Pathology reports', sheetName: 'Sign-out cases' };
  let stored = null;

  const fakeApi = async (_cfg, url, init = {}) => {
    const decoded = decodeURIComponent(url);
    if (decoded.includes('/files/folder1?')) return { json: async () => ({ id: 'folder1', mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true } }) };
    if (decoded.includes("name='pathexam-catalog.v1.json'")) return { json: async () => ({ files: stored ? [{ id: 'pe-file-1' }] : [] }) };
    if (decoded.includes('/upload/drive/v3/files?uploadType=multipart')) {
      const idx = init.body.lastIndexOf('\r\n\r\n');
      const end = init.body.lastIndexOf('\r\n--');
      stored = init.body.slice(idx + 4, end);
      return { json: async () => ({ id: 'pe-file-1' }) };
    }
    if (decoded.includes('/files/pe-file-1?alt=media')) return { json: async () => JSON.parse(stored) };
    if (decoded.includes('/values/A2:K2000')) {
      return {
        json: async () => ({
          values: [
            ['S26-00001', '2026-12-01T00:00:00Z', 'signed', 'prostate_biopsy', 'A', '', '', JSON.stringify({ schemaId: 'prostate_biopsy', parts: [{ label: 'A', templateId: 'prostate_biopsy', values: { category: 'Benign' } }] }), '92', 'ready', '2026-12-01T00:00:00Z']
          ]
        })
      };
    }
    throw new Error(`Unexpected API call: ${url}`);
  };

  // Blocks PHI in Drive catalog state
  await assert.rejects(
    () => saveDrivePathExamState(config, { catalog: SAMPLE_PATHEXAM_CATALOG, pendingScanFlags: [{ entity: 'HKID A123456(7)' }] }, fakeApi),
    /privacy guard/i
  );

  const saved = await saveDrivePathExamState(config, { catalog: SAMPLE_PATHEXAM_CATALOG, overrides: { 'a::b': { keys: ['k'] } }, pendingScanFlags: [] }, fakeApi);
  assert.equal(saved.fileId, 'pe-file-1');

  const loaded = await loadDrivePathExamState(config, fakeApi);
  assert.equal(loaded.found, true);
  assert.equal(loaded.state.catalog.totalSlides, 10);

  const cohort = await fetchCohortRows(config, fakeApi);
  assert.equal(cohort.length, 1);
  assert.equal(cohort[0].accession, 'S26-00001');
  assert.equal(cohort[0].caseState.parts[0].values.category, 'Benign');
});
