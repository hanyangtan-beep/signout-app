import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, applyDerived, applyPreset } from '../src/engine.js';
import * as gen from '../generators/prostate.js';
import {
  roundPct5,
  parseMmExpr,
  aggregateFromPatterns,
  tallySingleCore,
  singleCoreCalcView,
  singleCoreToRow,
  tallyContainer,
  prostateCalcView
} from '../generators/prostate_calculator.js';
import { schemaSync } from './_schema.js';

const schema = schemaSync('prostate_biopsy');
const run = (c) => generate(schema, gen, c);

test('roundPct5 rounds to 5% increments and uses <5 for trace pattern 4', () => {
  assert.equal(roundPct5(0), '');
  assert.equal(roundPct5(2.1), '<5');
  assert.equal(roundPct5(4.9), '<5');
  assert.equal(roundPct5(5), '5');
  assert.equal(roundPct5(17), '15');
  assert.equal(roundPct5(18), '20');
  assert.equal(roundPct5(98), '95');
  assert.equal(roundPct5(100), '100');
});

test('aggregateFromPatterns applies ISUP/GUPS needle-biopsy rules', () => {
  // Minor pattern 5 (<5%) is still included as secondary on needle biopsy
  const withMinor5 = aggregateFromPatterns(6, 3.7, 0.3);
  assert.equal(withMinor5.primary, '3');
  assert.equal(withMinor5.secondary, '5');
  assert.equal(withMinor5.gg, 4);

  // Lower-grade pattern <5% is ignored on needle biopsy (97% P4 + 3% P3 -> 4+4=8)
  const minorLower = aggregateFromPatterns(0.3, 9.7, 0);
  assert.equal(minorLower.primary, '4');
  assert.equal(minorLower.secondary, '4');
  assert.equal(minorLower.gg, 4);

  // Lower-grade pattern >=5% is included as secondary (90% P4 + 10% P3 -> 4+3=7)
  const keptLower = aggregateFromPatterns(1, 9, 0);
  assert.equal(keptLower.primary, '4');
  assert.equal(keptLower.secondary, '3');
  assert.equal(keptLower.gg, 3);
  assert.equal(keptLower.pct4Rounded, '90');
});

test('tallyContainer computes length-weighted aggregate grade, % GP4, summed discontinuous foci, and heterogeneity', () => {
  const rows = [
    { lengthMm: '14', tumourMm: '6', grade: '3+3', pct4: '', discontinuous: false },
    { lengthMm: '15', tumourMm: '4', grade: '3+4', pct4: '20', discontinuous: true },
    { lengthMm: '11', tumourMm: '', grade: 'Benign', pct4: '', discontinuous: false }
  ];
  const t = tallyContainer(rows);
  assert.equal(t.coresTotal, 3);
  assert.equal(t.coresPositive, 2);
  assert.equal(t.totalCoreMm, 40);
  assert.equal(t.totalTumourMm, 10);
  assert.equal(t.maxTumourMm, 6);
  assert.equal(t.pctTissue, 25);
  assert.equal(t.hasDiscontinuous, true);
  assert.equal(t.heterogeneous, true);
  // Pattern 4 = 0.8 mm out of 10 mm = 8% -> rounds to 10%, aggregate 3+4=7 (GG2)
  assert.equal(t.aggregate.primary, '3');
  assert.equal(t.aggregate.secondary, '4');
  assert.equal(t.aggregate.gg, 2);
  assert.equal(t.aggregate.pct4Rounded, '10');
  assert.equal(t.highestCore.coreIndex, 2);
  assert.equal(t.perCoreLines.length, 3);
  assert.ok(t.perCoreLines[1].includes('discontinuous foci summed'));
});

test('deriveProstate populates container fields from coreEntries and flags heterogeneity when aggregate differs from highest core', () => {
  const c = createCase(schema, 1);
  const p = c.parts[0];
  p.values.specimenName = 'Target 1 (right anterior TZ)';
  p.values.samplingType = 'MRI-targeted';
  p.values.pirads = 'PI-RADS 4';
  p.values.coreEntries = [
    { lengthMm: '15', tumourMm: '10', grade: '3+3', pct4: '', discontinuous: false },
    { lengthMm: '15', tumourMm: '2', grade: '4+4', pct4: '', discontinuous: false },
    { lengthMm: '10', tumourMm: '', grade: 'Benign', pct4: '', discontinuous: false }
  ];
  const changed = applyDerived(gen, p, 'coreEntries');
  assert.ok(changed.includes('secondary'));
  assert.equal(p.values.category, 'Adenocarcinoma');
  assert.equal(p.values.coresTotal, '3');
  assert.equal(p.values.coresPositive, '2');
  assert.equal(p.values.totalCoreMm, '40');
  assert.equal(p.values.totalTumourMm, '12');
  assert.equal(p.values.extentMm, '10');
  assert.equal(p.values.pctTissue, '30');
  // 10 mm GP3 + 2 mm GP4 = 16.7% GP4 -> 15%, aggregate 3+4=7 (GG2) while Core 2 is 4+4=8 (GG4)
  assert.equal(p.values.primary, '3');
  assert.equal(p.values.secondary, '4');
  assert.equal(p.values.pct45, '15');

  const view = prostateCalcView(p.values);
  assert.equal(view.heterogeneous, true);
  assert.ok(view.heteroNote.includes('Grade Group 2'));
  assert.ok(view.heteroNote.includes('Core 2 has 4+4=8 (Grade Group 4)'));

  // Optional per-core breakdown toggle prints each core in microscopy
  p.values.showCoreBreakdown = true;
  p.values.idcp = 'Present, IDC incorporated in grade';
  const r = run(c);
  assert.ok(r.microscopy.includes('[PI-RADS 4]'));
  assert.ok(r.microscopy.includes('Gleason score (aggregate): 3+4=7 (Grade Group 2)'));
  assert.ok(r.microscopy.includes('Total linear tumour length: 12 mm of 40 mm total core length'));
  assert.ok(r.microscopy.includes('Intraductal carcinoma: Present, IDC incorporated in grade'));
  assert.ok(r.microscopy.includes('- Per-core breakdown:\n  - Core 1: 3+3=6 (GG1), 10 mm of 15 mm (67%)'));
  assert.ok(r.diagnosis.includes('MRI-targeted biopsy'));
  assert.ok(!r.diagnosis.includes('needle core biopsy'));
  assert.ok(r.diagnosis.includes('intraductal carcinoma present (incorporated in grade)'));
});

test('case summary separates MRI-targeted and systematic biopsies with highest and aggregate grades', () => {
  const c = createCase(schema, 3);
  // Part A: Systematic sector with 3+3=6 (4 mm of 28 mm)
  Object.assign(c.parts[0].values, {
    specimenName: 'Right anterior sector',
    samplingType: 'Systematic / sector',
    coresTotal: '2',
    totalCoreMm: '28',
    category: 'Adenocarcinoma',
    primary: '3',
    secondary: '3',
    coresPositive: '1',
    totalTumourMm: '4',
    extentMm: '4',
    pctTissue: '14'
  });
  // Part B: Systematic sector benign (26 mm)
  Object.assign(c.parts[1].values, {
    specimenName: 'Left anterior sector',
    samplingType: 'Systematic / sector',
    coresTotal: '2',
    totalCoreMm: '26',
    category: 'Benign'
  });
  // Part C: MRI-targeted lesion with 4+3=7, 60% GP4 (10 mm of 36 mm)
  Object.assign(c.parts[2].values, {
    specimenName: 'Target 1',
    samplingType: 'MRI-targeted',
    pirads: 'PI-RADS 5',
    coresTotal: '3',
    totalCoreMm: '36',
    category: 'Adenocarcinoma',
    primary: '4',
    secondary: '3',
    pct45: '60',
    cribriform: 'Present',
    idcp: 'Present, IDC not incorporated in grade',
    coresPositive: '2',
    totalTumourMm: '10',
    extentMm: '6',
    pctTissue: '28'
  });

  const r = run(c);
  assert.ok(r.diagnosis.includes('SUMMARY:\n- MRI-targeted biopsies: Acinar adenocarcinoma in 2 of 3 cores (part C)'));
  assert.ok(r.diagnosis.includes('- Systematic biopsies: Acinar adenocarcinoma in 1 of 4 cores (part A)'));
  // Overall: 14 mm tumour (4 mm GP3 + 10 mm * 0.4 GP3 = 8 mm GP3; 6 mm GP4 -> 42.9% -> 45% GP4 -> 3+4=7 aggregate, while highest is 4+3=7!)
  assert.ok(r.diagnosis.includes('- Overall: Acinar adenocarcinoma in 3 of 7 cores; highest Gleason score 4+3=7 (Grade Group 3); overall (aggregate) Gleason score 3+4=7 (Grade Group 2), overall pattern 4 45%; total tumour length 14 mm of 90 mm (16%); maximum single-core extent 6 mm; cribriform pattern present; intraductal carcinoma present (not incorporated in grade).'));
});

test('isolated IDC-P is ungraded and auto-triggers caveat snippet', () => {
  const c = createCase(schema, 1);
  Object.assign(c.parts[0].values, {
    specimenName: 'Target 1',
    samplingType: 'MRI-targeted',
    pirads: 'PI-RADS 4',
    coresTotal: '3',
    category: 'Isolated IDC-P'
  });
  const r = run(c);
  assert.ok(r.microscopy.includes('without identifiable invasive carcinoma (not assigned a Gleason grade)'));
  assert.ok(r.diagnosis.includes('INTRADUCTAL CARCINOMA OF THE PROSTATE (IDC-P) without identifiable invasive carcinoma (not graded)'));
  assert.ok(r.comment.includes('not assigned a Gleason grade'));
});

test('validate checks catch missing %GP4, core/length overflow, tertiary5 on biopsy, and benign PI-RADS 4-5 without explanation', () => {
  const c = createCase(schema, 2);
  Object.assign(c.parts[0].values, {
    specimenName: 'Right mid',
    coresTotal: '2',
    totalCoreMm: '10',
    category: 'Adenocarcinoma',
    primary: '3',
    secondary: '4',
    tertiary5: 'Present',
    pct45: '',
    coresPositive: '3',
    totalTumourMm: '12',
    extentMm: '14'
  });
  Object.assign(c.parts[1].values, {
    specimenName: 'Target 1',
    samplingType: 'MRI-targeted',
    pirads: 'PI-RADS 5',
    coresTotal: '3',
    category: 'Benign',
    inflammation: 'Absent',
    atrophy: 'Absent'
  });
  const r = run(c);
  const msgs = r.issues.map((i) => i.message);
  assert.ok(msgs.some((m) => m.includes('exceeds total cores')));
  assert.ok(msgs.some((m) => m.includes('exceeds total core length')));
  assert.ok(msgs.some((m) => m.includes('record percentage of Gleason pattern 4')));
  assert.ok(msgs.some((m) => m.includes('incorporated into the secondary Gleason pattern')));
  assert.ok(msgs.some((m) => m.includes('Benign PI-RADS 5 MRI-targeted biopsy')));
});

test('multisector and MRI-targeted presets create expected parts', () => {
  assert.equal(schema.maxParts, 24);
  const ginsburg = schema.presets.find((p) => p.id === 'ginsburg_10');
  const tpMri = schema.presets.find((p) => p.id === 'tp12_plus_2mri');
  assert.ok(ginsburg && tpMri);
  const gCase = applyPreset(schema, ginsburg);
  assert.equal(gCase.parts.length, 10);
  assert.equal(gCase.parts[0].values.coresTotal, '2');
  const mCase = applyPreset(schema, tpMri);
  assert.equal(mCase.parts.length, 14);
  assert.equal(mCase.parts[12].values.samplingType, 'MRI-targeted');
  assert.equal(mCase.parts[12].values.pirads, 'PI-RADS 4');
});

test('parseMmExpr handles plain numbers, summed discontinuous foci, trailing separators, and rejects invalid text', () => {
  assert.deepEqual(parseMmExpr(''), { total: null, count: 0, parts: [], valid: true, incomplete: false });
  assert.deepEqual(parseMmExpr('0'), { total: 0, count: 0, parts: [], valid: true, incomplete: false });
  assert.deepEqual(parseMmExpr('4.5'), { total: 4.5, count: 1, parts: [4.5], valid: true, incomplete: false });
  assert.deepEqual(parseMmExpr('1.5 + 2.0 + 0.5'), { total: 4, count: 3, parts: [1.5, 2, 0.5], valid: true, incomplete: false });
  assert.deepEqual(parseMmExpr('1.2mm, 0.8mm'), { total: 2, count: 2, parts: [1.2, 0.8], valid: true, incomplete: false });
  // Trailing separator tolerated while typing
  const typing = parseMmExpr('1.5 + ');
  assert.equal(typing.valid, true);
  assert.equal(typing.total, 1.5);
  assert.equal(typing.incomplete, true);
  // Invalid / negative rejected
  assert.equal(parseMmExpr('abc').valid, false);
  assert.equal(parseMmExpr('-2').valid, false);
  assert.equal(parseMmExpr('1.5 + xyz').valid, false);
});

test('tallySingleCore & deriveProstate calculate Gleason, % GP4 (5% increments / <5%), tumour mm, % of core, and discontinuous foci', () => {
  const c = createCase(schema, 1);
  const p = c.parts[0];
  p.values.specimenName = 'Right mid';
  p.values.coresTotal = '1';
  p.values.category = 'Adenocarcinoma';
  // Discontinuous foci in GP3 ("1.5 + 2") + 1 mm GP4 on a 15 mm core -> 4.5 mm tumour (30%), GP4 = 22.2% -> 20%, GS 3+4=7 (GG2)
  p.values.singleCoreCalc = { coreMm: '15', gp3Mm: '1.5 + 2', gp4Mm: '1', gp5Mm: '', discontinuous: false };
  const changed = applyDerived(gen, p, 'singleCoreCalc');
  assert.ok(changed.includes('secondary'));
  assert.equal(p.values.totalCoreMm, '15');
  assert.equal(p.values.totalTumourMm, '4.5');
  assert.equal(p.values.extentMm, '4.5');
  assert.equal(p.values.pctTissue, '30');
  assert.equal(p.values.primary, '3');
  assert.equal(p.values.secondary, '4');
  assert.equal(p.values.pct45, '20');
  assert.equal(p.values.discontinuousFoci, 'Present (foci summed)');

  const r = run(c);
  assert.ok(r.diagnosis.startsWith('PROSTATE, right mid, biopsy - ACINAR ADENOCARCINOMA, Gleason score 3+4=7 (Grade Group 2), pattern 4/5 20%, involving 1 of 1 core, total tumour length 4.5 mm, maximum linear extent 4.5 mm, 30% of tissue; discontinuous foci summed'));

  // Contiguous mixed pattern (no '+') does NOT falsely tick discontinuous foci
  const contig = tallySingleCore({ coreMm: '12', gp3Mm: '3.8', gp4Mm: '0.1', gp5Mm: '', discontinuous: false });
  assert.equal(contig.discontinuous, false);
  assert.equal(contig.aggregate.primary, '3');
  assert.equal(contig.aggregate.secondary, '4');
  assert.equal(contig.pct45Field, '<5');
  assert.equal(contig.pctCore, 33);

  // Minor GP5 on biopsy is always incorporated as secondary (ISUP/GUPS rule)
  const minor5 = tallySingleCore({ coreMm: '14', gp3Mm: '4', gp4Mm: '1', gp5Mm: '0.2', discontinuous: false });
  assert.equal(minor5.aggregate.primary, '3');
  assert.equal(minor5.aggregate.secondary, '5');
  assert.equal(minor5.aggregate.gg, 4);
  assert.equal(minor5.totalTumourMm, 5.2);
  assert.equal(minor5.pctCore, 37);
});

test('singleCoreCalc inherits totalCoreMm fallback, shows container vs core % on multi-core pots, flags overflow, and converts to a core row', () => {
  const c = createCase(schema, 1);
  const p = c.parts[0];
  p.values.coresTotal = '2';
  p.values.coresPositive = '1';
  p.values.totalCoreMm = '26';
  p.values.category = 'Adenocarcinoma';
  // Leave coreMm blank -> falls back to totalCoreMm (26)
  p.values.singleCoreCalc = { coreMm: '', gp3Mm: '2', gp4Mm: '4', gp5Mm: '', discontinuous: false };
  applyDerived(gen, p, 'singleCoreCalc');
  assert.equal(p.values.primary, '4');
  assert.equal(p.values.secondary, '3');
  assert.equal(p.values.pct45, '65');
  assert.equal(p.values.pctTissue, '23');

  // Explicit single-core length (12 mm) inside a 2-core 26 mm container:
  // core view shows 50% of this core, containerNote shows 23% of container, and container pctTissue stays 23%
  p.values.singleCoreCalc = { coreMm: '12', gp3Mm: '2', gp4Mm: '4', gp5Mm: '', discontinuous: false };
  applyDerived(gen, p, 'singleCoreCalc');
  assert.equal(p.values.totalCoreMm, '26');
  assert.equal(p.values.pctTissue, '23');
  const view = singleCoreCalcView(p.values);
  assert.equal(view.pctCoreText, '50%');
  assert.ok(view.containerNote.includes('6 / 26 mm (23%)'));

  // Push single-core entry into coreEntries table seamlessly
  const row = singleCoreToRow(p.values.singleCoreCalc, 26);
  assert.equal(row.lengthMm, '12');
  assert.equal(row.gp3Mm, '2');
  assert.equal(row.gp4Mm, '4');
  assert.equal(row.grade, '4+3');
  assert.equal(row.pct4, '65');

  // Overflow: tumour > core warns in view and fails validate()
  p.values.singleCoreCalc = { coreMm: '5', gp3Mm: '4', gp4Mm: '3', gp5Mm: '', discontinuous: false };
  const overView = singleCoreCalcView(p.values);
  assert.equal(overView.state, 'warn');
  assert.equal(overView.pctCoreText, '>100%');
  assert.ok(overView.warningText.includes('exceeds core length'));
  const rOver = run(c);
  assert.ok(rOver.issues.some((i) => i.field === 'singleCoreCalc' && i.level === 'error'));
});

test('coreEntries supports per-core %, summed foci expressions, fragmented core lengths, and per-core GP3/4/5 pattern mode', () => {
  const rows = [
    // Fragmented core (8 + 6 = 14 mm) with exact GP3 + GP4 lengths (2.5 + 1.5 = 4 mm -> 29%, 40% GP4 -> 3+4=7)
    { lengthMm: '8 + 6', tumourMm: '', grade: 'Benign', pct4: '', gp3Mm: '2.5', gp4Mm: '1.5', gp5Mm: '', discontinuous: false },
    // Quick mode with summed discontinuous foci (1 + 2 = 3 mm of 12 mm -> 25%, auto-discontinuous)
    { lengthMm: '12', tumourMm: '1 + 2', grade: '3+3', pct4: '', gp3Mm: '', gp4Mm: '', gp5Mm: '', discontinuous: false }
  ];
  const t = tallyContainer(rows);
  assert.equal(t.totalCoreMm, 26);
  assert.equal(t.totalTumourMm, 7);
  assert.equal(t.maxTumourMm, 4);
  assert.equal(t.pctTissue, 27);
  assert.equal(t.hasDiscontinuous, true);
  assert.equal(t.estimatedPct4, false);
  // Exact mm: GP3 = 2.5 + 3 = 5.5 mm, GP4 = 1.5 mm -> 21.4% GP4 -> 20%
  assert.equal(t.aggregate.primary, '3');
  assert.equal(t.aggregate.secondary, '4');
  assert.equal(t.aggregate.pct4Rounded, '20');
  assert.equal(t.rowViews[0].pctCore, 29);
  assert.equal(t.rowViews[0].grade, '3+4');
  assert.equal(t.rowViews[0].pct4, '40');
  assert.equal(t.rowViews[1].pctCore, 25);
  assert.equal(t.rowViews[1].discontinuous, true);

  // Per-core overflow flagged by validate()
  const c = createCase(schema, 1);
  c.parts[0].values.category = 'Adenocarcinoma';
  c.parts[0].values.coreEntries = [
    { lengthMm: '6', tumourMm: '8', grade: '4+4', pct4: '', discontinuous: false }
  ];
  const r = run(c);
  assert.ok(r.issues.some((i) => i.field === 'coreEntries' && i.message.includes('Core 1')));
});

test('direct edits to totalCoreMm / totalTumourMm / extentMm auto-calculate pctTissue on Adenocarcinoma without overriding manual pctTissue', () => {
  const c = createCase(schema, 1);
  const p = c.parts[0];
  p.values.category = 'Adenocarcinoma';
  p.values.coresTotal = '1';
  p.values.coresPositive = '1';
  p.values.totalCoreMm = '16';
  p.values.totalTumourMm = '4';
  const changed = applyDerived(gen, p, 'totalTumourMm');
  assert.deepEqual(changed, ['pctTissue']);
  assert.equal(p.values.pctTissue, '25');

  // Changing totalCoreMm updates pctTissue live
  p.values.totalCoreMm = '20';
  applyDerived(gen, p, 'totalCoreMm');
  assert.equal(p.values.pctTissue, '20');

  // Single positive core with extentMm only (no totalTumourMm) also auto-calculates pctTissue
  p.values.totalTumourMm = '';
  p.values.extentMm = '5';
  applyDerived(gen, p, 'extentMm');
  assert.equal(p.values.pctTissue, '25');

  // Manual pctTissue edit is never overridden
  p.values.pctTissue = '30';
  assert.deepEqual(applyDerived(gen, p, 'pctTissue'), []);
  assert.equal(p.values.pctTissue, '30');
});
