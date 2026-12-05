// CSF cytology — unit tests, intake routing, Checks, low-volume caveat, and golden fixtures.
// Regenerate fixtures deliberately with `node tests/csf_cytology.test.js --update`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, generate } from '../src/engine.js';
import { loadAll, loadManifest } from '../src/registry.js';
import { parseIntake, matchParts, presetValues } from '../src/intake.js';

const registry = await loadAll();
const manifest = await loadManifest();
const { schema, generator } = registry.csf_cytology;
const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures', 'csf_cytology');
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

test('csf_cytology is registered under kind cytology / system Cytology with no reporting-system tag', () => {
  assert.equal(schema.id, 'csf_cytology');
  assert.equal(schema.kind, 'cytology');
  assert.equal(schema.system, 'Cytology');
  assert.equal(schema.label, 'CSF cytology');
  assert.equal(schema.generator, 'cytology');
  assert.equal(schema.style.british, true);
  assert.ok(!schema.fields.some((f) => f.id === 'category'), 'no reporting-system category field');
  assert.ok(!JSON.stringify(schema).match(/on-site|\bROSE\b/i));
});

test('blank, default, and partial/legacy saved values generate cleanly without errors', () => {
  const def = run();
  assert.deepEqual((def.issues || []).filter((i) => i.level === 'error'), []);
  assert.ok(!def.report.includes('(A)'));
  assert.ok(!/undefined|null|\bNaN\b/.test(def.report));

  const cs = createCase(schema, 1);
  cs.parts[0].values = {};
  const legacy = generate(schema, generator, cs);
  assert.ok(legacy.report.includes('CEREBROSPINAL FLUID'));
  assert.ok(!/undefined|null|\bNaN\b/.test(legacy.report));
});

test('cytocentrifuge preparation line and low-volume sampling caveat fire cleanly without printing threshold cut-off', () => {
  const normal = run({
    specimenType: 'Lumbar puncture',
    volume: '3',
    appearance: 'Clear and colourless',
    cytospin: 2,
    cellCount: '2',
    features: ['Lymphocytes', 'Monocytes / macrophages'],
    interpretation: 'Negative for malignancy',
  });
  assert.equal(normal.macro, 'Received is 3 ml of clear and colourless cerebrospinal fluid, processed as cytocentrifuge preparation (2 slides).');
  assert.ok(normal.microscopy.startsWith('The cytocentrifuge preparation (2 slides) is adequate for evaluation'));
  assert.equal(normal.diagnosis, 'CEREBROSPINAL FLUID, lumbar puncture - NEGATIVE FOR MALIGNANCY');
  assert.ok(!normal.report.includes('limited by the small sample volume'));

  const low = run({
    specimenType: 'Lumbar puncture',
    volume: '1',
    appearance: 'Clear and colourless',
    cytospin: 2,
    cellCount: '1',
    features: ['Lymphocytes', 'Monocytes / macrophages'],
    interpretation: 'Negative for malignancy',
  });
  assert.ok(low.report.includes('sensitivity of cerebrospinal fluid cytology for detecting malignancy is limited by the small sample volume received'));
  assert.ok(low.issues.some((i) => i.level === 'info' && /below the 2 ml adequacy threshold/.test(i.message)));
  assert.ok(!low.report.includes('2 ml'), 'adequacy threshold cut-off stays in Checks only');
});

test('malignant CSF branches: metastatic carcinoma, lymphoma / leukaemic infiltrate, and primary CNS tumour', () => {
  const meta = run({
    specimenType: 'Lumbar puncture',
    volume: '5',
    appearance: 'Slightly turbid',
    cytospin: 2,
    cellBlock: 1,
    cellCount: '24',
    features: ['Lymphocytes', 'Clusters of malignant epithelial cells', 'Mitotic figures'],
    interpretation: 'Malignant',
    malignantType: 'Metastatic carcinoma',
    favourPrimary: 'Consistent with lung primary',
    ancillary: 'Immunostaining on the cell block shows the malignant cells to be positive for TTF-1 and BerEP4',
  });
  assert.equal(meta.diagnosis, 'CEREBROSPINAL FLUID, lumbar puncture - METASTATIC CARCINOMA, consistent with LUNG PRIMARY');
  assert.ok(meta.report.includes('Correlation with cell-block immunocytochemistry'));

  const lymph = run({
    specimenType: 'Lumbar puncture',
    volume: '4',
    appearance: 'Turbid',
    cytospin: 2,
    cellCount: '180',
    features: ['Discohesive atypical lymphoid / blast cells', 'Mitotic figures'],
    interpretation: 'Malignant',
    malignantType: 'Lymphoma / leukaemic infiltrate',
  });
  assert.equal(lymph.diagnosis, 'CEREBROSPINAL FLUID, lumbar puncture - LYMPHOMA / LEUKAEMIC INFILTRATE');
  assert.ok(lymph.report.includes('Correlation with flow cytometry immunophenotyping'));
  assert.ok(lymph.issues.some((i) => i.level === 'info' && /flow cytometry/.test(i.message)));

  const cns = run({
    specimenType: 'Ventricular',
    volume: '3',
    cytospin: 2,
    features: ['Malignant cells'],
    interpretation: 'Malignant',
    malignantType: 'Primary CNS tumour',
    primaryCnsDetail: 'medulloblastoma',
  });
  assert.equal(cns.diagnosis, 'CEREBROSPINAL FLUID, ventricular - PRIMARY CNS TUMOUR (MEDULLOBLASTOMA)');
  assert.ok(cns.report.includes('Correlation with cell-block immunocytochemistry'));
});

test('Checks catch adequacy / interpretation mismatch and malignant features in a negative CSF', () => {
  const bad = run({ adequacy: 'Inadequate', interpretation: 'Negative for malignancy' });
  assert.ok(bad.issues.some((i) => i.level === 'error' && /Adequacy is inadequate/.test(i.message)));

  const warn = run({
    interpretation: 'Negative for malignancy',
    features: ['Clusters of malignant epithelial cells'],
  });
  assert.ok(warn.issues.some((i) => i.level === 'warn' && /Malignant cytomorphological features/.test(i.message)));
});

test('intake maps CSF lines top-1 with route presets and keeps brain biopsies and serous/joint fluids off', () => {
  for (const [line, wantType] of [
    ['CSF, LP', 'Lumbar puncture'],
    ['CSF', undefined],
    ['Cerebrospinal fluid, lumbar puncture', 'Lumbar puncture'],
    ['Cerebrospinal fluid, ventricular', 'Ventricular'],
    ['Ventricular fluid', 'Ventricular'],
    ['CSF, Ommaya reservoir', 'Shunt / reservoir'],
    ['Lumbar puncture', 'Lumbar puncture'],
  ]) {
    const m = route(line);
    assert.equal(m.templateId, 'csf_cytology', line);
    assert.equal(m.tier, 'confident', line);
    const pv = preset(line);
    assert.equal(pv.specimenType, wantType, line);
  }
  for (const [line, blocked] of [
    ['Brain, left frontal lesion, biopsy', 'cns_biopsy'],
    ['Pleural fluid, right', 'effusion_cytology'],
    ['Joint fluid, right knee', 'joint_fluid_cytology'],
    ['Sputum', 'respiratory_cytology'],
  ]) {
    assert.equal(route(line).templateId, blocked, line);
  }
});

test('golden fixtures reproduce byte-for-byte', () => {
  fs.mkdirSync(FIX, { recursive: true });
  const cases = [
    ['01-csf-negative', {
      specimenType: 'Lumbar puncture',
      volume: '3',
      appearance: 'Clear and colourless',
      cytospin: 2,
      cellCount: '2',
      adequacy: 'Adequate',
      features: ['Lymphocytes', 'Monocytes / macrophages'],
      interpretation: 'Negative for malignancy',
    }],
    ['02-csf-negative-low-volume', {
      specimenType: 'Lumbar puncture',
      volume: '1',
      appearance: 'Clear and colourless',
      cytospin: 2,
      cellCount: '1',
      adequacy: 'Adequate',
      features: ['Lymphocytes', 'Monocytes / macrophages'],
      interpretation: 'Negative for malignancy',
    }],
    ['03-csf-metastatic-carcinoma', {
      specimenType: 'Lumbar puncture',
      volume: '5',
      appearance: 'Slightly turbid',
      cytospin: 2,
      cellBlock: 1,
      cellCount: '24',
      adequacy: 'Adequate',
      features: ['Lymphocytes', 'Clusters of malignant epithelial cells', 'Mitotic figures'],
      interpretation: 'Malignant',
      malignantType: 'Metastatic carcinoma',
      favourPrimary: 'Consistent with lung primary',
      ancillary: 'Immunostaining on the cell block shows the malignant cells to be positive for TTF-1 and BerEP4',
    }],
    ['04-csf-lymphoma-flow', {
      specimenType: 'Lumbar puncture',
      volume: '4',
      appearance: 'Turbid',
      cytospin: 2,
      cellCount: '180',
      adequacy: 'Adequate',
      features: ['Discohesive atypical lymphoid / blast cells', 'Mitotic figures'],
      interpretation: 'Malignant',
      malignantType: 'Lymphoma / leukaemic infiltrate',
    }],
  ];
  for (const [name, values] of cases) {
    const out = run(values);
    const file = path.join(FIX, `${name}.json`);
    const current = { templateId: 'csf_cytology', values, report: out.report };
    if (UPDATE || !fs.existsSync(file)) {
      fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n');
      continue;
    }
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(out.report, saved.report, `${file} changed; re-run with --update only after a deliberate wording change`);
  }
});
