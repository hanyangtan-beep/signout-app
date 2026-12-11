// Joint fluid cytology — unit tests, intake routing, Checks, and golden fixtures.
// Regenerate fixtures deliberately with `node tests/joint_fluid_cytology.test.js --update`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, generate, isVisible } from '../src/engine.js';
import { loadAll, loadManifest } from '../src/registry.js';
import { parseIntake, matchParts, presetValues } from '../src/intake.js';

const registry = await loadAll();
const manifest = await loadManifest();
const { schema, generator } = registry.joint_fluid_cytology;
const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures', 'joint_fluid_cytology');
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

test('joint_fluid_cytology is registered under kind cytology / system Cytology with no reporting-system tag', () => {
  assert.equal(schema.id, 'joint_fluid_cytology');
  assert.equal(schema.kind, 'cytology');
  assert.equal(schema.system, 'Cytology');
  assert.equal(schema.label, 'Joint fluid');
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
  assert.ok(legacy.report.includes('JOINT FLUID'));
  assert.ok(!/undefined|null|\bNaN\b/.test(legacy.report));
});

test('crystal examination under polarised light covers MSU, CPPD, both, none seen, and not assessed', () => {
  const cppd = run({
    joint: 'Knee',
    side: 'Right',
    volume: '15',
    appearance: 'Turbid yellow',
    crystals: 'Calcium pyrophosphate dihydrate (positively birefringent rhomboids)',
    features: ['Acute inflammation (neutrophils)', 'Histiocytes / macrophages', 'Synovial lining cells'],
    interpretation: 'No malignant cells',
  });
  assert.ok(cppd.microscopy.includes('rhomboid, weakly positively birefringent crystals consistent with calcium pyrophosphate dihydrate (CPPD)'));
  assert.equal(cppd.diagnosis, 'JOINT FLUID, right knee - CALCIUM PYROPHOSPHATE DIHYDRATE CRYSTALS IDENTIFIED (consistent with pseudogout / CPPD); NO MALIGNANT CELLS');
  assert.ok(!cppd.report.includes('Crystals were sought under polarised light and none were identified'));

  const msu = run({
    joint: 'Ankle',
    side: 'Left',
    volume: '5',
    appearance: 'Turbid',
    crystals: 'Monosodium urate (negatively birefringent needles)',
    features: ['Acute inflammation (neutrophils)', 'Histiocytes / macrophages'],
  });
  assert.ok(msu.microscopy.includes('needle-shaped, strongly negatively birefringent crystals consistent with monosodium urate'));
  assert.equal(msu.diagnosis, 'JOINT FLUID, left ankle - MONOSODIUM URATE CRYSTALS IDENTIFIED (consistent with gout); NO MALIGNANT CELLS');

  const both = run({ crystals: 'Both monosodium urate and calcium pyrophosphate' });
  assert.ok(both.microscopy.includes('both needle-shaped, strongly negatively birefringent crystals (monosodium urate) and rhomboid, weakly positively birefringent crystals'));
  assert.ok(both.diagnosis.includes('MONOSODIUM URATE AND CALCIUM PYROPHOSPHATE DIHYDRATE CRYSTALS IDENTIFIED'));

  const neg = run({ crystals: 'None seen', appearance: 'Clear yellow' });
  assert.ok(neg.microscopy.includes('Polarised-light microscopy shows no birefringent crystals.'));
  assert.equal(neg.diagnosis, 'JOINT FLUID, right knee - NO CRYSTALS IDENTIFIED; NO MALIGNANT CELLS');
  assert.ok(neg.report.includes('Crystals were sought under polarised light and none were identified.'));

  const na = run({ crystals: 'Not assessed' });
  assert.ok(!na.microscopy.includes('Polarised-light microscopy'));
  assert.ok(na.issues.some((i) => i.level === 'warn' && /Not assessed/.test(i.message)));
});

test('purulent aspirate triggers culture-correlation snippet and Checks enforce counts / consistency without printing cut-offs', () => {
  const pur = run({
    joint: 'Hip',
    side: 'Left',
    volume: '20',
    appearance: 'Purulent',
    wbcCount: '65000',
    neutrophilsPct: '92',
    lymphocytesPct: '5',
    monocytesPct: '3',
    crystals: 'None seen',
    features: ['Acute inflammation (neutrophils)', 'Fibrin'],
    interpretation: 'Acute inflammatory exudate; no malignant cells',
  });
  assert.ok(pur.report.includes('correlation with Gram stain and microbiological culture is recommended to exclude septic arthritis'));
  assert.ok(pur.microscopy.includes('total nucleated cell count is 65000/mm3 (92% neutrophils, 5% lymphocytes and 3% monocytes / macrophages)'));
  assert.ok(pur.issues.some((i) => i.level === 'info' && /50,000/.test(i.message)));
  assert.ok(!pur.report.includes('50,000'), 'textbook WBC threshold stays in Checks only');

  const badPct = run({ neutrophilsPct: '70', lymphocytesPct: '40' });
  assert.ok(badPct.issues.some((i) => i.level === 'warn' && /exceeds 100%/.test(i.message)));

  const badInad = run({ adequacy: 'Inadequate', interpretation: 'No malignant cells' });
  assert.ok(badInad.issues.some((i) => i.level === 'error' && /Adequacy is inadequate/.test(i.message)));
});

test('intake maps joint/synovial fluid top-1 with joint & side presets and keeps synovium/TKR/serous fluid off', () => {
  for (const [line, wantJoint, wantSide] of [
    ['Joint fluid, right knee', 'Knee', 'Right'],
    ['Joint fluid, left elbow', 'Elbow', 'Left'],
    ['Synovial fluid, knee', 'Knee', 'Not stated'],
    ['Right hip aspirate, cytology', 'Hip', 'Right'],
    ['Joint fluid, left shoulder', 'Shoulder', 'Left'],
    ['Joint fluid, right wrist', 'Wrist', 'Right'],
    ['Knee fluid', 'Knee', 'Not stated'],
  ]) {
    const m = route(line);
    assert.equal(m.templateId, 'joint_fluid_cytology', line);
    assert.equal(m.tier, 'confident', line);
    const pv = preset(line);
    assert.equal(pv.joint, wantJoint, line);
    assert.equal(pv.side, wantSide, line);
  }
  for (const [line, blocked] of [
    ['Synovium, right knee', 'bone_joint'],
    ['Right knee, TKR', 'bone_joint'],
    ['Pleural fluid, right', 'effusion_cytology'],
    ['Ascitic fluid', 'effusion_cytology'],
    ['Peritoneal fluid', 'effusion_cytology'],
    ['CSF, LP', 'csf_cytology'],
  ]) {
    assert.equal(route(line).templateId, blocked, line);
  }
});

test('golden fixtures reproduce byte-for-byte', () => {
  fs.mkdirSync(FIX, { recursive: true });
  const cases = [
    ['01-joint-cppd-knee', {
      joint: 'Knee',
      side: 'Right',
      volume: '15',
      appearance: 'Turbid yellow',
      cytospin: 2,
      wbcCount: '18500',
      neutrophilsPct: '80',
      lymphocytesPct: '15',
      monocytesPct: '5',
      crystals: 'Calcium pyrophosphate dihydrate (positively birefringent rhomboids)',
      adequacy: 'Adequate',
      features: ['Acute inflammation (neutrophils)', 'Histiocytes / macrophages', 'Synovial lining cells'],
      interpretation: 'No malignant cells',
    }],
    ['02-joint-negative-knee', {
      joint: 'Knee',
      side: 'Right',
      volume: '10',
      appearance: 'Clear yellow',
      cytospin: 2,
      crystals: 'None seen',
      adequacy: 'Adequate',
      features: ['Histiocytes / macrophages', 'Synovial lining cells'],
      interpretation: 'No malignant cells',
    }],
    ['03-joint-msu-gout', {
      joint: 'Ankle',
      side: 'Left',
      volume: '8',
      appearance: 'Turbid',
      cytospin: 2,
      wbcCount: '24000',
      neutrophilsPct: '85',
      lymphocytesPct: '10',
      monocytesPct: '5',
      crystals: 'Monosodium urate (negatively birefringent needles)',
      adequacy: 'Adequate',
      features: ['Acute inflammation (neutrophils)', 'Histiocytes / macrophages'],
      interpretation: 'No malignant cells',
    }],
    ['04-joint-purulent-septic', {
      joint: 'Knee',
      side: 'Left',
      volume: '20',
      appearance: 'Purulent',
      cytospin: 2,
      wbcCount: '65000',
      neutrophilsPct: '92',
      lymphocytesPct: '5',
      monocytesPct: '3',
      crystals: 'None seen',
      adequacy: 'Adequate',
      features: ['Acute inflammation (neutrophils)', 'Fibrin'],
      interpretation: 'Acute inflammatory exudate; no malignant cells',
    }],
  ];
  for (const [name, values] of cases) {
    const out = run(values);
    const file = path.join(FIX, `${name}.json`);
    const current = { templateId: 'joint_fluid_cytology', values, report: out.report };
    if (UPDATE || !fs.existsSync(file)) {
      fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n');
      continue;
    }
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(out.report, saved.report, `${file} changed; re-run with --update only after a deliberate wording change`);
  }
});

test('enrichment: synovialFeatures prose without numeric cut-offs, visibility, Checks, and legacy backward compatibility', () => {
  const synField = schema.fields.find((f) => f.id === 'synovialFeatures');
  assert.ok(synField, 'synovialFeatures field exists');
  assert.deepEqual(synField.default, []);
  for (const interp of ['No malignant cells', 'Acute inflammatory exudate; no malignant cells', 'Atypical cells present', 'Malignant cells present']) {
    assert.equal(isVisible(synField, { interpretation: interp }), true, `synovialFeatures visible on ${interp}`);
  }

  // All 5 synovial features weave cleanly into microscopy prose without numeric cut-offs
  const all = run({
    joint: 'Knee',
    side: 'Right',
    volume: '18',
    appearance: 'Turbid',
    crystals: 'Monosodium urate (negatively birefringent needles)',
    features: ['Acute inflammation (neutrophils)', 'Histiocytes / macrophages'],
    synovialFeatures: [
      'Markedly neutrophil-predominant / purulent exudate',
      'Ragocytes / rheumatoid-type synovitis',
      'Haemosiderin-laden macrophages',
      'Prosthetic wear debris (metallic / polyethylene particles)',
      'Intracellular bacteria seen on Gram / Giemsa stain',
    ],
  });
  assert.ok(!all.microscopy.includes('\n'), 'microscopy and synovial features stay in one paragraph');
  assert.ok(all.microscopy.includes('Synovial fluid features include a markedly neutrophil-predominant purulent exudate, ragocytes (consistent with rheumatoid-type synovitis), haemosiderin-laden macrophages and prosthetic wear debris (metallic / polyethylene particles). Intracellular bacteria are seen on Gram / Giemsa stain.'));
  assert.ok(!/>90%|90%/.test(all.report), 'numeric neutrophil cut-offs never appear in generated report prose');
  assert.ok(all.issues.some((i) => i.level === 'warn' && /Gram stain and microbiological culture.*septic arthritis.*crystal positivity does not exclude concurrent septic arthritis/i.test(i.message)));
  assert.ok(!all.report.includes('crystal positivity does not exclude'), 'Checks warning never leaks into report');

  // Intracellular bacteria alone (even with MSU crystals) triggers septic arthritis warn Check
  const bactWithCrystal = run({
    appearance: 'Turbid yellow',
    crystals: 'Monosodium urate (negatively birefringent needles)',
    synovialFeatures: ['Intracellular bacteria seen on Gram / Giemsa stain'],
  });
  assert.ok(bactWithCrystal.microscopy.includes('Intracellular bacteria are seen on Gram / Giemsa stain.'));
  assert.ok(bactWithCrystal.issues.some((i) => i.level === 'warn' && /septic arthritis/i.test(i.message)));

  // Non-purulent features alone do not trigger the septic arthritis warn Check
  const chronic = run({
    appearance: 'Clear yellow',
    crystals: 'None seen',
    synovialFeatures: [
      'Ragocytes / rheumatoid-type synovitis',
      'Haemosiderin-laden macrophages',
      'Prosthetic wear debris (metallic / polyethylene particles)',
    ],
  });
  assert.ok(chronic.microscopy.includes('ragocytes (consistent with rheumatoid-type synovitis), haemosiderin-laden macrophages and prosthetic wear debris (metallic / polyethylene particles).'));
  assert.ok(!chronic.issues.some((i) => i.level === 'warn' && /septic arthritis/i.test(i.message)));

  // Legacy saved case_json lacking synovialFeatures generates cleanly and identically
  const fresh = createCase(schema, 1);
  const legacy = JSON.parse(JSON.stringify(fresh));
  delete legacy.parts[0].values.synovialFeatures;
  const outFresh = generate(schema, generator, fresh);
  const outLegacy = generate(schema, generator, legacy);
  assert.equal(outLegacy.report, outFresh.report);
  assert.deepEqual(outLegacy.issues.filter((i) => i.level === 'error'), []);
});

