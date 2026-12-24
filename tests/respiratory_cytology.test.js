// Respiratory cytology (PSC) — unit tests, intake routing, Checks, and golden fixtures.
// Regenerate fixtures deliberately with `node tests/respiratory_cytology.test.js --update`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, generate, applyLinkedDefaults, isVisible } from '../src/engine.js';
import { loadAll, loadManifest } from '../src/registry.js';
import { parseIntake, matchParts, presetValues } from '../src/intake.js';
import { PSC_RESPIRATORY } from '../generators/cytology.js';

const registry = await loadAll();
const manifest = await loadManifest();
const { schema, generator } = registry.respiratory_cytology;
const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures', 'respiratory_cytology');
const UPDATE = process.argv.includes('--update');

function run(values = {}, opts = {}, n = 1) {
  const cs = createCase(schema, n);
  Object.assign(cs.options, opts);
  Object.assign(cs.parts[0].values, values);
  return generate(schema, generator, cs);
}

function route(line, history = '') {
  const parsed = parseIntake(line);
  return matchParts(parsed, history, manifest)[0];
}

function preset(line, history = '') {
  const m = route(line, history);
  return presetValues(schema, m, m);
}

test('respiratory_cytology is registered under kind cytology / system Cytology with British style', () => {
  assert.equal(schema.id, 'respiratory_cytology');
  assert.equal(schema.kind, 'cytology');
  assert.equal(schema.system, 'Cytology');
  assert.equal(schema.label, 'Respiratory');
  assert.equal(schema.generator, 'cytology');
  assert.equal(schema.style.british, true);
  assert.ok(!JSON.stringify(schema).match(/on-site|\bROSE\b/i), 'no rapid on-site evaluation wording');
});

test('blank, default, and partial/legacy saved values generate cleanly without errors', () => {
  const def = run();
  assert.deepEqual((def.issues || []).filter((i) => i.level === 'error'), []);
  assert.ok(!def.report.includes('(A)'));
  assert.ok(!/undefined|null|\bNaN\b/.test(def.report));

  const cs = createCase(schema, 1);
  cs.parts[0].values = {};
  const legacy = generate(schema, generator, cs);
  assert.ok(legacy.report.includes('SPUTUM'));
  assert.ok(!/undefined|null|\bNaN\b/.test(legacy.report));
});

test('PSC respiratory category table and linked preparation defaults work as expected', () => {
  assert.deepEqual(Object.keys(PSC_RESPIRATORY), [
    'Non-diagnostic',
    'Negative for malignancy',
    'Atypical',
    'Neoplasm',
    'Suspicious for malignancy',
    'Malignant',
  ]);
  const cs = createCase(schema, 1);
  const part = cs.parts[0];
  part.values.specimenType = 'Bronchial washing';
  applyLinkedDefaults(schema, part, 'specimenType', 'Sputum (spontaneous)');
  assert.equal(part.values.smearsAlc, 0);
  assert.equal(part.values.cytospin, 2);
  assert.equal(part.values.cellBlock, 1);
  assert.equal(part.values.appearance, 'Clear');
});

test('sputum adequacy rule: alveolar macrophages required for adequate negative sputum; squamous-only sputum triggers sampling caveat', () => {
  const missingMac = run({
    specimenType: 'Sputum (spontaneous)',
    adequacy: 'Adequate',
    category: 'Negative for malignancy',
    features: ['Benign bronchial epithelium'],
  });
  assert.ok(missingMac.issues.some((i) => i.level === 'warn' && /alveolar macrophages/.test(i.message)));

  const nd = run({
    specimenType: 'Sputum (spontaneous)',
    adequacy: 'Inadequate',
    inadequacyReason: 'Squamous cells only, no alveolar macrophages: not representative of the lower respiratory tract',
    category: 'Non-diagnostic',
    features: [],
  });
  assert.deepEqual(nd.issues.filter((i) => i.level === 'error'), []);
  assert.ok(nd.microscopy.includes('squamous cells only, no alveolar macrophages: not representative of the lower respiratory tract'));
  assert.equal(nd.diagnosis, 'SPUTUM - NON-DIAGNOSTIC, SQUAMOUS CELLS ONLY, NO ALVEOLAR MACROPHAGES; NOT REPRESENTATIVE OF THE LOWER RESPIRATORY TRACT (PSC: Non-diagnostic)');
  assert.ok(nd.report.includes('not representative of the lower respiratory tract and does not exclude malignancy'));
});

test('bronchial washing SCC prints cell-block IHC in the same microscopy paragraph and auto-adds molecular / PD-L1 snippet', () => {
  const out = run({
    specimenType: 'Bronchial washing',
    specimenName: 'RUL',
    volume: '15',
    appearance: 'Blood-stained',
    smearsAlc: 0,
    cytospin: 2,
    cellBlock: 1,
    adequacy: 'Adequate',
    category: 'Malignant',
    malignantType: 'Squamous cell carcinoma',
    features: ['Benign bronchial epithelium', 'Keratinised atypical squamous cells', 'Marked pleomorphism', 'Necrosis'],
    ihcP40: 'Positive',
    ihcTtf1: 'Negative',
    ihcNapsin: 'Negative',
  });
  assert.deepEqual(out.issues.filter((i) => i.level === 'error'), []);
  assert.equal(out.specimens, 'Bronchial washing, RUL');
  assert.ok(!out.microscopy.includes('\n'), 'microscopy and cell-block IHC stay in one paragraph');
  assert.ok(out.microscopy.includes('Immunostaining on the cell block shows the tumour cells to be positive for p40 and negative for TTF-1 and napsin A. Features are those of squamous cell carcinoma.'));
  assert.equal(out.diagnosis, 'BRONCHIAL WASHING, RUL - SQUAMOUS CELL CARCINOMA (PSC: Malignant)');
  assert.ok(out.report.includes('PD-L1 and molecular profiling'));
});

test('BAL with Pneumocystis, granuloma GMS/ZN auto snippet, stains pending, and SCLC neuroendocrine IHC', () => {
  const pjp = run({
    specimenType: 'Bronchoalveolar lavage',
    specimenName: 'RML',
    volume: '25',
    appearance: 'Turbid',
    smearsAlc: 0,
    cytospin: 2,
    cellBlock: 1,
    adequacy: 'Adequate',
    category: 'Negative for malignancy',
    features: ['Alveolar macrophages', 'Benign bronchial epithelium', 'Pneumocystis'],
    ancillary: 'GMS stain highlights clustered cup- and helmet-shaped cysts consistent with Pneumocystis jirovecii',
  });
  assert.equal(pjp.diagnosis, 'BRONCHOALVEOLAR LAVAGE, RML - NEGATIVE FOR MALIGNANCY; Pneumocystis jirovecii identified (PSC: Negative for malignancy)');
  assert.ok(pjp.microscopy.includes('Pneumocystis jirovecii'));

  const gran = run({
    specimenType: 'Bronchial aspirate / trap',
    specimenName: 'LLL',
    smearsAlc: 0,
    cytospin: 2,
    cellBlock: 1,
    adequacy: 'Adequate',
    category: 'Negative for malignancy',
    features: ['Alveolar macrophages', 'Benign bronchial epithelium', 'Granuloma'],
  });
  assert.ok(gran.report.includes('Ziehl-Neelsen (ZN) and Grocott methenamine silver (GMS) stains are pending'));
  assert.equal(gran.diagnosis, 'BRONCHIAL ASPIRATE / TRAP, LLL - NEGATIVE FOR MALIGNANCY; GRANULOMATOUS INFLAMMATION (PSC: Negative for malignancy)');

  const pend = run({ stainsPending: true });
  assert.ok(pend.report.includes('Further special stains / immunocytochemistry are pending'));

  const sclc = run({
    specimenType: 'Bronchial brushing',
    specimenName: 'RB3',
    smearsAlc: 2,
    cytospin: 0,
    cellBlock: 1,
    adequacy: 'Adequate',
    category: 'Malignant',
    malignantType: 'Small cell carcinoma',
    features: ['Small cells with nuclear moulding', 'Necrosis'],
    ihcSyn: 'Positive',
    ihcCg: 'Focal positive',
    ihcInsm1: 'Positive',
    ihcTtf1: 'Positive',
    ihcP40: 'Negative',
  });
  assert.ok(sclc.microscopy.includes('positive for TTF-1, synaptophysin and INSM1, focally positive for chromogranin A and negative for p40'));
  assert.equal(sclc.diagnosis, 'BRONCHIAL BRUSHING, RB3 - SMALL CELL CARCINOMA (PSC: Malignant)');
  assert.ok(!sclc.report.includes('PD-L1 and molecular profiling'), 'SCLC does not auto-fire NSCC molecular snippet');
});

test('Checks catch adequacy/category mismatch and IHC discordance without leaking rules into report', () => {
  const bad = run({ adequacy: 'Inadequate', category: 'Negative for malignancy' });
  assert.ok(bad.issues.some((i) => i.level === 'error' && /inadequate but the category/.test(i.message)));

  const disc = run({
    specimenType: 'Bronchial washing',
    smearsAlc: 0,
    cytospin: 2,
    cellBlock: 1,
    category: 'Malignant',
    malignantType: 'Squamous cell carcinoma',
    ihcTtf1: 'Positive',
    ihcP40: 'Negative',
  });
  assert.ok(disc.issues.some((i) => i.level === 'warn' && /TTF-1 positive and p40 negative/.test(i.message)));
  assert.ok(!disc.report.includes('confirm classification'));
});

test('intake maps respiratory cytology lines top-1 with presets and keeps biopsies, resections, nodes, and other washings off', () => {
  for (const [line, wantType, wantSite] of [
    ['Sputum', 'Sputum (spontaneous)', undefined],
    ['Induced sputum', 'Sputum (induced)', undefined],
    ['Bronchial aspirate/trap/lavage, LLL', 'Bronchial aspirate / trap', 'LLL'],
    ['Bronchial washing', 'Bronchial washing', undefined],
    ['Bronchial washing, RUL', 'Bronchial washing', 'RUL'],
    ['BAL, RML', 'Bronchoalveolar lavage', 'RML'],
    ['BAL fluid, RML', 'Bronchoalveolar lavage', 'RML'],
    ['Bronchial brushing, RB3', 'Bronchial brushing', 'RB3'],
  ]) {
    const m = route(line);
    assert.equal(m.templateId, 'respiratory_cytology', line);
    assert.equal(m.tier, 'confident', line);
    const pv = preset(line);
    assert.equal(pv.specimenType, wantType, line);
    assert.equal(pv.specimenName, wantSite, line);
  }
  for (const [line, blocked] of [
    ['Lung, right lower lobe, transbronchial biopsy', 'lung_biopsy'],
    ['Bronchus, RUL, endobronchial biopsy', 'lung_biopsy'],
    ['Bronchial margin, frozen section', 'frozen_section'],
    ['Lymph node, station 7, EBUS-TBNA', 'lymph_node_fna'],
    ['Pleural fluid, right', 'effusion_cytology'],
    ['Peritoneal washing', 'effusion_cytology'],
    ['Bladder washing', 'urine_cytology'],
    ['Bile duct brushing', 'pancreas_biliary_fna'],
  ]) {
    assert.equal(route(line).templateId, blocked, line);
  }
});

test('golden fixtures reproduce byte-for-byte', () => {
  fs.mkdirSync(FIX, { recursive: true });
  const cases = [
    ['01-benign-sputum', {
      specimenType: 'Sputum (spontaneous)',
      appearance: 'Mucoid',
      smearsAlc: 2,
      adequacy: 'Adequate',
      category: 'Negative for malignancy',
      features: ['Alveolar macrophages', 'Benign bronchial epithelium'],
    }],
    ['02-nondiagnostic-sputum', {
      specimenType: 'Sputum (spontaneous)',
      appearance: 'Mucoid',
      smearsAlc: 2,
      adequacy: 'Inadequate',
      inadequacyReason: 'Squamous cells only, no alveolar macrophages: not representative of the lower respiratory tract',
      category: 'Non-diagnostic',
      features: [],
    }],
    ['03-bronchial-washing-scc-ihc', {
      specimenType: 'Bronchial washing',
      specimenName: 'RUL',
      volume: '15',
      appearance: 'Blood-stained',
      smearsAlc: 0,
      cytospin: 2,
      cellBlock: 1,
      adequacy: 'Adequate',
      category: 'Malignant',
      malignantType: 'Squamous cell carcinoma',
      features: ['Benign bronchial epithelium', 'Keratinised atypical squamous cells', 'Marked pleomorphism', 'Necrosis'],
      ihcP40: 'Positive',
      ihcTtf1: 'Negative',
      ihcNapsin: 'Negative',
    }],
    ['04-bal-pneumocystis', {
      specimenType: 'Bronchoalveolar lavage',
      specimenName: 'RML',
      volume: '25',
      appearance: 'Turbid',
      smearsAlc: 0,
      cytospin: 2,
      cellBlock: 1,
      adequacy: 'Adequate',
      category: 'Negative for malignancy',
      features: ['Alveolar macrophages', 'Benign bronchial epithelium', 'Pneumocystis'],
      ancillary: 'GMS stain highlights clustered cup- and helmet-shaped cysts consistent with Pneumocystis jirovecii',
    }],
    ['05-bronchial-aspirate-granuloma', {
      specimenType: 'Bronchial aspirate / trap',
      specimenName: 'LLL',
      volume: '10',
      appearance: 'Mucoid',
      smearsAlc: 0,
      cytospin: 2,
      cellBlock: 1,
      adequacy: 'Adequate',
      category: 'Negative for malignancy',
      features: ['Alveolar macrophages', 'Benign bronchial epithelium', 'Granuloma'],
    }],
  ];
  for (const [name, values] of cases) {
    const out = run(values);
    const file = path.join(FIX, `${name}.json`);
    const current = { templateId: 'respiratory_cytology', values, report: out.report };
    if (UPDATE || !fs.existsSync(file)) {
      fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n');
      continue;
    }
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(out.report, saved.report, `${file} changed; re-run with --update only after a deliberate wording change`);
  }
});

test('enrichment: respCellBlockIhc and respInfectious visibility, prose, Checks, and legacy backward compatibility', () => {
  const field = (id) => schema.fields.find((f) => f.id === id);
  const ihcField = field('respCellBlockIhc');
  const infField = field('respInfectious');
  assert.ok(ihcField, 'respCellBlockIhc field exists');
  assert.ok(infField, 'respInfectious field exists');
  assert.deepEqual(ihcField.default, []);
  assert.deepEqual(infField.default, []);

  for (const cat of ['Non-diagnostic', 'Negative for malignancy', 'Atypical']) {
    assert.equal(isVisible(ihcField, { category: cat }), false, `respCellBlockIhc hidden on ${cat}`);
    assert.equal(isVisible(infField, { category: cat }), true, `respInfectious visible on ${cat}`);
  }
  for (const cat of ['Neoplasm', 'Suspicious for malignancy', 'Malignant']) {
    assert.equal(isVisible(ihcField, { category: cat }), true, `respCellBlockIhc visible on ${cat}`);
    assert.equal(isVisible(infField, { category: cat }), true, `respInfectious visible on ${cat}`);
  }

  // Adenocarcinoma panel with ALK (D5F3) and PD-L1 / molecular request
  const adeno = run({
    specimenType: 'Bronchial washing',
    specimenName: 'RUL',
    smearsAlc: 0,
    cytospin: 2,
    cellBlock: 1,
    category: 'Malignant',
    malignantType: 'Adenocarcinoma',
    features: ['Three-dimensional glandular clusters', 'Prominent nucleoli'],
    respCellBlockIhc: [
      'TTF-1 positive',
      'Napsin A positive',
      'ALK (D5F3) positive',
      'PD-L1 / molecular testing requested',
    ],
  });
  assert.ok(!adeno.microscopy.includes('\n'), 'microscopy and quick IHC panel stay in one paragraph');
  assert.ok(adeno.microscopy.includes('Immunostaining on the cell block shows the tumour cells to be positive for TTF-1, napsin A and ALK (D5F3). PD-L1 and molecular testing have been requested on the cell block.'));
  assert.ok(!adeno.issues.some((i) => i.level === 'info' && /TTF-1 \/ p40/.test(i.message)), 'recorded TTF-1/molecular status clears subtyping info');

  // Squamous p40 + CK5/6 panel
  const scc = run({
    specimenType: 'Bronchial brushing',
    category: 'Malignant',
    malignantType: 'Squamous cell carcinoma',
    respCellBlockIhc: ['p40 positive', 'CK5/6 positive'],
  });
  assert.ok(scc.microscopy.includes('Immunostaining on the cell block shows the tumour cells to be positive for p40 and CK5/6.'));
  assert.ok(!scc.issues.some((i) => i.level === 'info' && /TTF-1 \/ p40/.test(i.message)));

  // Neuroendocrine + high Ki-67 on Suspicious uses "atypical cells"; standalone high Ki-67 also reads cleanly
  const ne = run({
    specimenType: 'Bronchial washing',
    smearsAlc: 0,
    cytospin: 2,
    cellBlock: 1,
    category: 'Suspicious for malignancy',
    malignantType: 'Small cell carcinoma',
    respCellBlockIhc: ['Synaptophysin / chromogranin / INSM1 positive', 'Ki-67 proliferation index high'],
  });
  assert.ok(ne.microscopy.includes('Immunostaining on the cell block shows the atypical cells to be positive for synaptophysin / chromogranin A / INSM1, with a high Ki-67 proliferation index.'));

  const kiOnly = run({
    category: 'Malignant',
    malignantType: 'Small cell carcinoma',
    respCellBlockIhc: ['Ki-67 proliferation index high'],
  });
  assert.ok(kiOnly.microscopy.includes('Immunostaining on the cell block shows a high Ki-67 proliferation index in the tumour cells.'));
  assert.ok(kiOnly.issues.some((i) => i.level === 'info' && /subtyping.*PD-L1 and molecular testing/i.test(i.message)), 'Malignant without TTF-1/p40/molecular triggers info Check');
  assert.ok(!kiOnly.report.includes('preserve tissue for PD-L1'), 'Checks guidance never leaks into report');

  // Deduplication if both legacy ihcTtf1 and respCellBlockIhc TTF-1 positive are selected
  const dedup = run({
    category: 'Malignant',
    malignantType: 'Adenocarcinoma',
    ihcTtf1: 'Positive',
    respCellBlockIhc: ['TTF-1 positive', 'Napsin A positive'],
  });
  assert.ok(dedup.microscopy.includes('positive for TTF-1 and napsin A.'), 'TTF-1 is not duplicated');

  // Stale hidden respCellBlockIhc on Negative for malignancy does not leak into microscopy
  const stale = run({
    category: 'Negative for malignancy',
    respCellBlockIhc: ['TTF-1 positive', 'PD-L1 / molecular testing requested'],
  });
  assert.ok(!stale.microscopy.includes('TTF-1'));
  assert.ok(!stale.microscopy.includes('PD-L1'));

  // Opportunistic infectious organisms prose + warn Check
  const infAll = run({
    specimenType: 'Bronchoalveolar lavage',
    specimenName: 'RML',
    smearsAlc: 0,
    cytospin: 2,
    cellBlock: 1,
    category: 'Negative for malignancy',
    features: ['Alveolar macrophages', 'Benign bronchial epithelium'],
    respInfectious: [
      'Pneumocystis jirovecii (GMS positive)',
      'Septate branching fungal hyphae (Aspergillus-like)',
      'Viral cytopathic inclusions (CMV / HSV)',
      'Acid-fast bacilli (ZN positive)',
    ],
  });
  assert.ok(infAll.microscopy.includes('Also identified are Pneumocystis jirovecii cysts (confirmed on GMS stain), septate branching fungal hyphae (morphologically suggestive of Aspergillus species), viral cytopathic inclusions (consistent with CMV / HSV) and acid-fast bacilli (confirmed on ZN stain).'));
  assert.ok(infAll.issues.some((i) => i.level === 'warn' && /clinical and microbiology communication/i.test(i.message)));
  assert.ok(!infAll.report.includes('microbiology communication'), 'Checks warning never leaks into report');

  // Legacy saved case_json lacking respCellBlockIhc and respInfectious generates cleanly and identically
  const fresh = createCase(schema, 1);
  const legacy = JSON.parse(JSON.stringify(fresh));
  delete legacy.parts[0].values.respCellBlockIhc;
  delete legacy.parts[0].values.respInfectious;
  const outFresh = generate(schema, generator, fresh);
  const outLegacy = generate(schema, generator, legacy);
  assert.equal(outLegacy.report, outFresh.report);
  assert.deepEqual(outLegacy.issues.filter((i) => i.level === 'error'), []);
});

