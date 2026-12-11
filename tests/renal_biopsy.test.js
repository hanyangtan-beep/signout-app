// Unit tests for medical renal biopsy structured scoring, subtyping, Checks, visibility, and legacy compatibility.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
import { schemaSync } from './_schema.js';
import generator from '../generators/renal_biopsy.js';

const schema = schemaSync('renal_biopsy');

function run(overrides = {}, options = {}) {
  const c = createCase(schema, 1);
  c.options = { ...c.options, ...options };
  c.parts[0].values = { ...c.parts[0].values, ...overrides };
  return generate(schema, generator, c);
}

const fieldById = (id) => schema.fields.find((f) => f.id === id);

test('renal_biopsy schema has no duplicate field IDs and enforces progressive showIf visibility', () => {
  const ids = schema.fields.map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length, 'no duplicate field IDs');

  const iga = { primaryDx: 'IgA nephropathy' };
  const lupus = { primaryDx: 'Lupus nephritis (ISN/RPS)' };
  const fsgs = { primaryDx: 'Focal segmental glomerulosclerosis (FSGS)' };
  const memb = { primaryDx: 'Membranous nephropathy (PLA2R-associated / secondary)' };
  const amy = { primaryDx: 'Renal amyloidosis (AL / AA)' };

  for (const id of ['oxfordM', 'oxfordE', 'oxfordS', 'oxfordT', 'oxfordC', 'mestcScore']) {
    assert.equal(isVisible(fieldById(id), iga), true, `${id} visible for IgA nephropathy`);
    assert.equal(isVisible(fieldById(id), lupus), false, `${id} hidden for Lupus nephritis`);
  }
  for (const id of ['lupusClass', 'nihActivity', 'nihChronicity']) {
    assert.equal(isVisible(fieldById(id), lupus), true, `${id} visible for Lupus nephritis`);
    assert.equal(isVisible(fieldById(id), iga), false, `${id} hidden for IgA nephropathy`);
  }
  assert.equal(isVisible(fieldById('columbiaVariant'), fsgs), true);
  assert.equal(isVisible(fieldById('columbiaVariant'), iga), false);
  assert.equal(isVisible(fieldById('pla2r'), memb), true);
  assert.equal(isVisible(fieldById('pla2r'), iga), false);
  assert.equal(isVisible(fieldById('amyloidSubtyping'), amy), true);
  assert.equal(isVisible(fieldById('amyloidSubtyping'), iga), false);
});

test('IgA nephropathy: structured Oxford MEST-C selects render clean synoptic and diagnosis lines', () => {
  const full = run({
    primaryDx: 'IgA nephropathy',
    glomTotal: '15',
    oxfordM: 'M1',
    oxfordE: 'E0',
    oxfordS: 'S1',
    oxfordT: 'T0',
    oxfordC: 'C1'
  });
  assert.match(full.synoptic, /Oxford MEST-C score: M1 E0 S1 T0 C1/);
  assert.match(full.diagnosis, /Oxford classification M1 E0 S1 T0 C1/);
  assert.equal(full.issues.some((i) => /Oxford MEST-C/i.test(i.message)), false, 'no missing MEST-C info when scored');

  const partial = run({
    primaryDx: 'IgA nephropathy',
    glomTotal: '12',
    oxfordM: 'M1',
    oxfordS: 'S1'
  });
  assert.match(partial.synoptic, /Oxford MEST-C score: M1 S1/);

  const unscored = run({ primaryDx: 'IgA nephropathy', glomTotal: '12' });
  assert.doesNotMatch(unscored.synoptic, /Oxford MEST-C score:/);
  assert.ok(unscored.issues.some((i) => i.level === 'info' && /Oxford MEST-C/i.test(i.message)), 'info check recommends Oxford MEST-C');
});

test('Lupus nephritis: ISN/RPS class select and modified NIH Activity / Chronicity indices render and trigger info check', () => {
  const scored = run({
    primaryDx: 'Lupus nephritis (ISN/RPS)',
    glomTotal: '14',
    lupusClass: 'Class IV (diffuse)',
    nihActivity: '6/24',
    nihChronicity: '2/12'
  });
  assert.match(scored.synoptic, /ISN\/RPS Lupus Nephritis class: Class IV \(diffuse\)/);
  assert.match(scored.synoptic, /Modified NIH Activity Index: 6\/24/);
  assert.match(scored.synoptic, /Modified NIH Chronicity Index: 2\/12/);
  assert.match(scored.diagnosis, /Class IV \(diffuse\)/);
  assert.match(scored.diagnosis, /NIH Activity Index 6\/24, NIH Chronicity Index 2\/12/);
  assert.equal(scored.issues.some((i) => /NIH Activity/i.test(i.message)), false, 'no NIH info check when both indices recorded');

  for (const cls of ['Class III (focal)', 'Class IV (diffuse)', 'Class III + V', 'Class IV + V']) {
    const missing = run({ primaryDx: 'Lupus nephritis (ISN/RPS)', glomTotal: '14', lupusClass: cls });
    assert.ok(
      missing.issues.some((i) => i.level === 'info' && /NIH Activity/i.test(i.message) && /Chronicity/i.test(i.message)),
      `info check fires for ${cls} without NIH indices`
    );
  }

  const classV = run({ primaryDx: 'Lupus nephritis (ISN/RPS)', glomTotal: '14', lupusClass: 'Class V (membranous)' });
  assert.equal(classV.issues.some((i) => /NIH Activity/i.test(i.message)), false, 'Class V alone does not require NIH Class III/IV check');

  const neutral = run({ primaryDx: 'Lupus nephritis (ISN/RPS)', glomTotal: '14' });
  assert.doesNotMatch(neutral.synoptic, /Not specified/);
});

test('FSGS Columbia variant, Membranous PLA2R, and Renal amyloidosis subtyping render cleanly with neutral defaults', () => {
  const fsgs = run({
    primaryDx: 'Focal segmental glomerulosclerosis (FSGS)',
    glomTotal: '12',
    columbiaVariant: 'Collapsing variant'
  });
  assert.match(fsgs.synoptic, /Columbia variant: Collapsing variant/);
  assert.match(fsgs.diagnosis, /Columbia classification: Collapsing variant/);

  const fsgsDefault = run({ primaryDx: 'Focal segmental glomerulosclerosis (FSGS)', glomTotal: '12' });
  assert.doesNotMatch(fsgsDefault.synoptic, /- Columbia variant:/);

  const membPos = run({
    primaryDx: 'Membranous nephropathy (PLA2R-associated / secondary)',
    glomTotal: '12',
    pla2r: 'Positive (supports primary membranous nephropathy)'
  });
  assert.match(membPos.synoptic, /PLA2R immunostaining: Positive \(supports primary membranous/);
  assert.match(membPos.diagnosis, /PLA2R positive/);

  const membNeg = run({
    primaryDx: 'Membranous nephropathy (PLA2R-associated / secondary)',
    glomTotal: '12',
    pla2r: 'Negative'
  });
  assert.match(membNeg.synoptic, /PLA2R immunostaining: Negative/);
  assert.match(membNeg.diagnosis, /PLA2R negative/);

  const amy = run({
    primaryDx: 'Renal amyloidosis (AL / AA)',
    glomTotal: '12',
    amyloidSubtyping: 'AL (lambda light chain)'
  });
  assert.match(amy.synoptic, /Amyloid subtyping: AL \(lambda light chain\)/);
  assert.match(amy.diagnosis, /Amyloid subtyping: AL \(lambda light chain\)/);

  const amyDefault = run({ primaryDx: 'Renal amyloidosis (AL / AA)', glomTotal: '12' });
  assert.doesNotMatch(amyDefault.synoptic, /Amyloid subtyping:/);
});

test('validate() Checks warn on low glomeruli count (native < 10, allograft < 7) and pauci-immune crescentic GN without leaking to report prose', () => {
  const nativeLow = run({ biopsyContext: 'Native kidney biopsy', glomTotal: '6', oxfordM: 'M1' });
  assert.ok(nativeLow.issues.some((i) => i.level === 'warn' && /limited glomerular sampling adequacy/i.test(i.message) && i.field === 'glomTotal'));

  const nativeOk = run({ biopsyContext: 'Native kidney biopsy', glomTotal: '10', oxfordM: 'M1' });
  assert.equal(nativeOk.issues.some((i) => /sampling adequacy/i.test(i.message)), false);

  const graftLow = run({
    biopsyContext: 'Transplant allograft kidney biopsy (Banff)',
    primaryDx: 'Allograft: No evidence of rejection (Banff Category 1)',
    glomTotal: '5',
    arteriesCount: '2'
  });
  assert.ok(graftLow.issues.some((i) => i.level === 'warn' && /limited glomerular sampling adequacy/i.test(i.message) && /Banff/i.test(i.message)));

  const pauci = run({
    primaryDx: 'Pauci-immune crescentic glomerulonephritis (ANCA-associated)',
    glomTotal: '12'
  });
  assert.ok(pauci.issues.some((i) => i.level === 'warn' && /prompt clinical communication/i.test(i.message)));
  assert.doesNotMatch(pauci.report, /prompt clinical communication/i, 'clinical guidance stays in Checks panel only');
});

test('legacy saved case payloads without new fields load and render cleanly', () => {
  const legacyIga = {
    schemaId: 'renal_biopsy',
    schemaVersion: '2026.11',
    options: { includeHeader: false, macro: true },
    parts: [{
      label: 'A',
      values: {
        biopsyContext: 'Native kidney biopsy',
        laterality: 'Left',
        coresCount: '2',
        glomTotal: '18',
        primaryDx: 'IgA nephropathy',
        mestcScore: 'M1 E0 S1 T0 C1',
        iftaPct: '10'
      }
    }]
  };
  const r1 = generate(schema, generator, legacyIga);
  assert.match(r1.synoptic, /Oxford MEST-C score: M1 E0 S1 T0 C1/);
  assert.match(r1.diagnosis, /Oxford classification M1 E0 S1 T0 C1/);
  assert.doesNotMatch(r1.report, /undefined|NaN|\[object|Not scored|Not specified|Not performed/);

  const legacyLupus = {
    schemaId: 'renal_biopsy',
    schemaVersion: '2026.11',
    options: { includeHeader: false, macro: true },
    parts: [{
      label: 'A',
      values: {
        biopsyContext: 'Native kidney biopsy',
        glomTotal: '14',
        primaryDx: 'Lupus nephritis (ISN/RPS)',
        lupusClass: 'Class IV, AI 8/24, CI 2/12'
      }
    }]
  };
  const r2 = generate(schema, generator, legacyLupus);
  assert.match(r2.synoptic, /Class IV, AI 8\/24, CI 2\/12/);
  assert.match(r2.diagnosis, /Class IV, AI 8\/24, CI 2\/12/);
  assert.equal(r2.issues.some((i) => /NIH Activity/i.test(i.message)), false, 'legacy AI/CI string satisfies NIH check');
  assert.doesNotMatch(r2.report, /undefined|NaN|\[object/);
});
