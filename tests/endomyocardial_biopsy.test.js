// Unit tests for endomyocardial biopsy native subtyping, cardiac amyloidosis, pAMR markers, Checks, visibility, and legacy compatibility.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
import { schemaSync } from './_schema.js';
import generator from '../generators/endomyocardial_biopsy.js';

const schema = schemaSync('endomyocardial_biopsy');

function run(overrides = {}, options = {}) {
  const c = createCase(schema, 1);
  c.options = { ...c.options, ...options };
  c.parts[0].values = { ...c.parts[0].values, ...overrides };
  return generate(schema, generator, c);
}

const fieldById = (id) => schema.fields.find((f) => f.id === id);

test('endomyocardial_biopsy schema has no duplicate field IDs and enforces allograft vs native visibility', () => {
  const ids = schema.fields.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length, 'no duplicate field IDs');

  const graft = { biopsyContext: 'Cardiac allograft surveillance (ISHLT)' };
  const native = { biopsyContext: 'Native endomyocardial biopsy' };

  assert.equal(isVisible(fieldById('pamrMarkers'), graft), true);
  assert.equal(isVisible(fieldById('pamrMarkers'), native), false);
  for (const id of ['myocarditisType', 'amyloidStatus']) {
    assert.equal(isVisible(fieldById(id), native), true, `${id} visible in native context`);
    assert.equal(isVisible(fieldById(id), graft), false, `${id} hidden in allograft context`);
  }
});

test('allograft pAMR markers multiselect renders cleanly and stays silent on empty default', () => {
  const neutral = run({ biopsyContext: 'Cardiac allograft surveillance (ISHLT)' });
  assert.doesNotMatch(neutral.synoptic, /pAMR features:/);

  const marked = run({
    biopsyContext: 'Cardiac allograft surveillance (ISHLT)',
    pamrGrade: 'pAMR 2: Pathologic antibody-mediated rejection (both H+ and I+)',
    pamrMarkers: [
      'C4d capillary positivity',
      'CD68 intravascular macrophages',
      'Endothelial swelling / microvascular inflammation'
    ]
  });
  assert.match(marked.synoptic, /pAMR features: C4d capillary positivity; CD68 intravascular macrophages;/);
  assert.match(marked.synoptic, /C4d capillary positivity, CD68 intravascular macrophages and endothelial swelling \/ microvascular inflammation\./);
});

test('native myocarditis subtypes and cardiac amyloidosis status render without contradiction or duplication', () => {
  const gcm = run({
    biopsyContext: 'Native endomyocardial biopsy',
    nativeDx: 'Giant cell myocarditis',
    myocarditisType: 'Giant cell myocarditis'
  });
  assert.match(gcm.synoptic, /Myocarditis subtype: Giant cell myocarditis/);
  assert.match(gcm.diagnosis, /GIANT CELL MYOCARDITIS\./);
  assert.equal((gcm.diagnosis.match(/giant cell myocarditis/gi) || []).length, 1, 'no duplicate diagnosis clause');

  const subtypeOnly = run({
    biopsyContext: 'Native endomyocardial biopsy',
    nativeDx: 'No active myocarditis or infiltrative disease',
    myocarditisType: 'Eosinophilic myocarditis'
  });
  assert.match(subtypeOnly.synoptic, /Myocarditis subtype: Eosinophilic myocarditis/);
  assert.match(subtypeOnly.diagnosis, /EOSINOPHILIC MYOCARDITIS\./);
  assert.doesNotMatch(subtypeOnly.diagnosis, /NO ACTIVE MYOCARDITIS/i, 'no contradictory default negative diagnosis');

  const attr = run({
    biopsyContext: 'Native endomyocardial biopsy',
    nativeDx: 'Cardiac amyloidosis (Congo red positive — specify AL / ATTR)',
    amyloidStatus: 'ATTR amyloidosis'
  });
  assert.match(attr.synoptic, /Cardiac amyloidosis \/ Congo red status: ATTR amyloidosis/);
  assert.match(attr.diagnosis, /CARDIAC AMYLOIDOSIS/);
  assert.match(attr.diagnosis, /ATTR amyloidosis\./);

  const congoNeg = run({
    biopsyContext: 'Native endomyocardial biopsy',
    nativeDx: 'Non-specific myocyte hypertrophy and interstitial fibrosis (cardiomyopathy pattern)',
    amyloidStatus: 'Congo red negative'
  });
  assert.match(congoNeg.synoptic, /Cardiac amyloidosis \/ Congo red status: Congo red negative/);
  assert.match(congoNeg.synoptic, /Congo red stain is negative for amyloid deposition\./);
  assert.match(congoNeg.diagnosis, /Congo red negative for amyloid\./);

  const neutral = run({ biopsyContext: 'Native endomyocardial biopsy' });
  assert.doesNotMatch(neutral.synoptic, /Myocarditis subtype:|Cardiac amyloidosis \/ Congo red status:/);
});

test('validate() Checks fire urgent warnings for Giant cell myocarditis, Grade 2R/3R ACR, pAMR 2/3, and ISHLT < 3 fragments', () => {
  const gcmViaType = run({
    biopsyContext: 'Native endomyocardial biopsy',
    myocarditisType: 'Giant cell myocarditis'
  });
  assert.ok(gcmViaType.issues.some((i) => i.level === 'warn' && /URGENT/i.test(i.message) && /immunosuppression/i.test(i.message)));
  assert.doesNotMatch(gcmViaType.report, /URGENT clinical communication/i, 'Checks guidance never prints in report');

  const gcmViaDx = run({
    biopsyContext: 'Native endomyocardial biopsy',
    nativeDx: 'Giant cell myocarditis'
  });
  assert.ok(gcmViaDx.issues.some((i) => i.level === 'warn' && /Giant cell myocarditis/i.test(i.message)));

  const acr2r = run({
    biopsyContext: 'Cardiac allograft surveillance (ISHLT)',
    acrGrade: 'Grade 2R: Moderate acute cellular rejection (>= 2 foci of infiltrate with associated myocyte damage)'
  });
  assert.ok(acr2r.issues.some((i) => i.level === 'warn' && /Grade 2R/i.test(i.message) && /transplant team/i.test(i.message)));

  const acr3r = run({
    biopsyContext: 'Cardiac allograft surveillance (ISHLT)',
    acrGrade: 'Grade 3R: Severe acute cellular rejection (diffuse infiltrate with multifocal myocyte damage, +/- oedema, haemorrhage or vasculitis)'
  });
  assert.ok(acr3r.issues.some((i) => i.level === 'warn' && /Grade 3R/i.test(i.message) && /urgent/i.test(i.message)));

  const pamr2 = run({
    biopsyContext: 'Cardiac allograft surveillance (ISHLT)',
    pamrGrade: 'pAMR 2: Pathologic antibody-mediated rejection (both H+ and I+)'
  });
  assert.ok(pamr2.issues.some((i) => i.level === 'warn' && /pAMR 2/i.test(i.message) && /transplant team/i.test(i.message)));

  const pamr3 = run({
    biopsyContext: 'Cardiac allograft surveillance (ISHLT)',
    pamrGrade: 'pAMR 3: Severe pathologic antibody-mediated rejection'
  });
  assert.ok(pamr3.issues.some((i) => i.level === 'warn' && /pAMR 3/i.test(i.message) && /urgent/i.test(i.message)));

  const calm = run({
    biopsyContext: 'Cardiac allograft surveillance (ISHLT)',
    fragmentsMyocardium: '4',
    acrGrade: 'Grade 1R: Mild acute cellular rejection (interstitial/perivascular infiltrate with up to 1 focus of myocyte damage)',
    pamrGrade: 'pAMR 0: Negative for pathologic antibody-mediated rejection'
  });
  assert.equal(calm.issues.length, 0, 'no warnings for adequate Grade 1R / pAMR 0 biopsy');

  const lowFrag = run({
    biopsyContext: 'Cardiac allograft surveillance (ISHLT)',
    fragmentsMyocardium: '2'
  });
  assert.ok(lowFrag.issues.some((i) => i.level === 'warn' && /ISHLT/i.test(i.message) && i.field === 'fragmentsMyocardium'));

  const nativeLowFrag = run({
    biopsyContext: 'Native endomyocardial biopsy',
    fragmentsMyocardium: '2'
  });
  assert.equal(nativeLowFrag.issues.some((i) => /ISHLT/i.test(i.message)), false, 'ISHLT allograft adequacy warning does not fire on native biopsy');
});

test('legacy saved case payloads without new fields load and render cleanly', () => {
  const legacyAllograft = {
    schemaId: 'endomyocardial_biopsy',
    schemaVersion: '2026.11',
    options: { includeHeader: false, macro: true },
    parts: [{
      label: 'A',
      values: {
        biopsyContext: 'Cardiac allograft surveillance (ISHLT)',
        fragmentsTotal: '4',
        fragmentsMyocardium: '4',
        acrGrade: 'Grade 0R: No acute cellular rejection',
        pamrGrade: 'pAMR 0: Negative for pathologic antibody-mediated rejection',
        c4dIhc: 'C4d negative (0); CD68 negative',
        quilty: 'Not identified'
      }
    }]
  };
  const r1 = generate(schema, generator, legacyAllograft);
  assert.match(r1.diagnosis, /GRADE 0R: NO ACUTE CELLULAR REJECTION/);
  assert.doesNotMatch(r1.report, /undefined|NaN|\[object|Not specified|Not suspected/);

  const legacyNative = {
    schemaId: 'endomyocardial_biopsy',
    schemaVersion: '2026.11',
    options: { includeHeader: false, macro: true },
    parts: [{
      label: 'A',
      values: {
        biopsyContext: 'Native endomyocardial biopsy',
        fragmentsTotal: '3',
        fragmentsMyocardium: '3',
        nativeDx: 'Cardiac sarcoidosis (granulomatous myocarditis)'
      }
    }]
  };
  const r2 = generate(schema, generator, legacyNative);
  assert.match(r2.diagnosis, /CARDIAC SARCOIDOSIS\./);
  assert.doesNotMatch(r2.report, /undefined|NaN|\[object|Not specified|Not suspected/);
});
