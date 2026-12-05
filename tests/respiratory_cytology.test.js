// Respiratory cytology (PSC) — unit tests, intake routing, Checks, and golden fixtures.
// Regenerate fixtures deliberately with `node tests/respiratory_cytology.test.js --update`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, generate, applyLinkedDefaults } from '../src/engine.js';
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
    ['Bile duct brushing', 'generic'],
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
