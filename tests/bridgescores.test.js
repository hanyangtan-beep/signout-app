// Unit tests for Han Bridge v2 score mapping, update planning, bookmark extraction,
// and slide completeness checks (src/bridgescores.js) against real expanded schemas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { schemaSync } from './_schema.js';
import { createPart } from '../src/engine.js';
import {
  SUPPORTED_SCORE_KINDS,
  scoresForPart,
  mapScoreToFields,
  planScoreUpdates,
  applyScorePlan,
  formatCompletenessChecks
} from '../src/bridgescores.js';

const SCHEMAS = Object.fromEntries([
  'breast_carcinoma',
  'breast_biomarkers',
  'breast_dcis',
  'breast_biopsy',
  'phyllodes',
  'pdl1_ihc',
  'stomach_biomarkers',
  'colon_her2',
  'gyn_biomarkers',
  'lymph_node',
  'soft_tissue_sarcoma',
  'melanoma',
  'gist_resection',
  'pancreas_net',
  'lung_carcinoma'
].map((id) => [id, schemaSync(id)]));

/** Assert every mapped update is strictly valid against the target schema definition. */
function assertValidForSchema(mapped, schema) {
  const byId = new Map(schema.fields.map((f) => [f.id, f]));
  const seen = new Set();
  for (const entry of mapped) {
    assert.ok(entry.fieldId, 'fieldId must be non-empty');
    assert.ok(!seen.has(entry.fieldId), `duplicate fieldId ${entry.fieldId}`);
    seen.add(entry.fieldId);
    assert.ok(typeof entry.summary === 'string' && entry.summary.length > 0, `summary missing for ${entry.fieldId}`);
    const def = byId.get(entry.fieldId);
    assert.ok(def, `${schema.id} has no field "${entry.fieldId}"`);
    if (def.type === 'select') {
      assert.equal(typeof entry.value, 'string', `${schema.id}.${entry.fieldId} must be string`);
      assert.ok(def.options.includes(entry.value), `${schema.id}.${entry.fieldId} value "${entry.value}" is not in schema options`);
    } else if (def.type === 'checkbox') {
      assert.equal(typeof entry.value, 'boolean', `${schema.id}.${entry.fieldId} must be boolean`);
    } else if (def.type === 'number') {
      assert.match(String(entry.value), /^-?\d+(?:\.\d+)?$/, `${schema.id}.${entry.fieldId} must be numeric string`);
    } else if (def.type === 'text' || def.type === 'textarea') {
      assert.equal(typeof entry.value, 'string');
      assert.ok(entry.value.trim().length > 0, `${schema.id}.${entry.fieldId} text must be non-empty`);
    }
  }
  return Object.fromEntries(mapped.map((m) => [m.fieldId, m.value]));
}

test('SUPPORTED_SCORE_KINDS lists all 8 Bridge v2 score kinds', () => {
  assert.deepEqual(SUPPORTED_SCORE_KINDS, [
    'mitoses', 'er', 'pr', 'her2_ihc', 'ki67', 'her2_dual_ish', 'pdl1', 'lymph_nodes'
  ]);
});

test('mitoses maps cleanly across all 8 mitotic target schemas', () => {
  // 1. breast_carcinoma: Score 1 / 2 / 3 + count per 10 HPF
  const bc1 = assertValidForSchema(mapScoreToFields({ id: 'm1', kind: 'mitoses', fields: { per10Hpf: 6 } }, SCHEMAS.breast_carcinoma), SCHEMAS.breast_carcinoma);
  assert.deepEqual(bc1, { mitotic: 'Score 1', mitoticCount: '6' });

  const bc2 = assertValidForSchema(mapScoreToFields({ id: 'm2', kind: 'mitoses', fields: { count: 14, areaMm2: 2.38 } }, SCHEMAS.breast_carcinoma), SCHEMAS.breast_carcinoma);
  assert.deepEqual(bc2, { mitotic: 'Score 2', mitoticCount: '14' });

  const bc3 = assertValidForSchema(mapScoreToFields({ id: 'm3', kind: 'mitoses', fields: { per10Hpf: 22 } }, SCHEMAS.breast_carcinoma), SCHEMAS.breast_carcinoma);
  assert.deepEqual(bc3, { mitotic: 'Score 3', mitoticCount: '22' });

  const bcCannot = assertValidForSchema(mapScoreToFields({ id: 'm4', kind: 'mitoses', fields: { status: 'cannot_be_determined' } }, SCHEMAS.breast_carcinoma), SCHEMAS.breast_carcinoma);
  assert.deepEqual(bcCannot, { mitotic: 'Score cannot be determined' });

  // 2. breast_biopsy: '1' | '2' | '3'
  const bb = assertValidForSchema(mapScoreToFields({ id: 'm5', kind: 'mitoses', fields: { per10Hpf: 12 } }, SCHEMAS.breast_biopsy), SCHEMAS.breast_biopsy);
  assert.deepEqual(bb, { mitoses: '2' });

  // 3. phyllodes: per 10 HPF and per mm2
  const phyHpf = assertValidForSchema(mapScoreToFields({ id: 'm6', kind: 'mitoses', fields: { count: 7, unit: 'per_10_hpf' } }, SCHEMAS.phyllodes), SCHEMAS.phyllodes);
  assert.deepEqual(phyHpf, { mitoticMode: 'Mitoses per 10 high power fields', mitoticCount: '7' });

  const phyMm2 = assertValidForSchema(mapScoreToFields({ id: 'm7', kind: 'mitoses', fields: { perMm2: 3.5 } }, SCHEMAS.phyllodes), SCHEMAS.phyllodes);
  assert.deepEqual(phyMm2, { mitoticMode: 'Mitoses per square millimeter (mm2)', mitoticCount: '3.5' });

  // 4. soft_tissue_sarcoma: mitoticUnit + mitoticCount
  const stsHpf = assertValidForSchema(mapScoreToFields({ id: 'm8', kind: 'mitoses', fields: { count: 23, unit: 'per 10 HPF' } }, SCHEMAS.soft_tissue_sarcoma), SCHEMAS.soft_tissue_sarcoma);
  assert.deepEqual(stsHpf, { mitoticUnit: 'per 10 HPF (22 mm eyepiece, 40x objective)', mitoticCount: '23' });

  const stsMm2 = assertValidForSchema(mapScoreToFields({ id: 'm9', kind: 'mitoses', fields: { perMm2: 6 } }, SCHEMAS.soft_tissue_sarcoma), SCHEMAS.soft_tissue_sarcoma);
  assert.deepEqual(stsMm2, { mitoticUnit: 'per mm²', mitoticCount: '6' });

  // 5. melanoma: mitoticRate per mm2
  const mel = assertValidForSchema(mapScoreToFields({ id: 'm10', kind: 'mitoses', fields: { count: 4, areaMm2: 1.0 } }, SCHEMAS.melanoma), SCHEMAS.melanoma);
  assert.deepEqual(mel, { mitoticRate: '4' });

  // 6. gist_resection: mitoticStatus ('Counted') + mitoticCount per 5 mm2
  const gist = assertValidForSchema(mapScoreToFields({ id: 'm11', kind: 'mitoses', fields: { count: 8, areaMm2: 5.0 } }, SCHEMAS.gist_resection), SCHEMAS.gist_resection);
  assert.deepEqual(gist, { mitoticStatus: 'Counted', mitoticCount: '8' });

  // 7. pancreas_net: mitoticCount per 2 mm2
  const pnet = assertValidForSchema(mapScoreToFields({ id: 'm12', kind: 'mitoses', fields: { count: 5, areaMm2: 2.0 } }, SCHEMAS.pancreas_net), SCHEMAS.pancreas_net);
  assert.deepEqual(pnet, { mitoticCount: '5' });

  // 8. lung_carcinoma: mitoses per 2 mm2
  const lung = assertValidForSchema(mapScoreToFields({ id: 'm13', kind: 'mitoses', fields: { per2Mm2: 3 } }, SCHEMAS.lung_carcinoma), SCHEMAS.lung_carcinoma);
  assert.deepEqual(lung, { mitoses: '3' });
});

test('er and pr map cleanly across breast templates and gyn_biomarkers', () => {
  for (const id of ['breast_carcinoma', 'breast_dcis', 'breast_biopsy']) {
    const schema = SCHEMAS[id];
    const erHigh = assertValidForSchema(mapScoreToFields({
      id: 'er1', kind: 'er', fields: { positivePct: 90, intensity: 3 }
    }, schema), schema);
    assert.deepEqual(erHigh, {
      biomarkers: 'Performed',
      er: 'Positive (>10% positive nuclei)',
      erIntensity: 'Strong staining (3)',
      erNuclei: '66-100% (5)'
    });

    const erLow = assertValidForSchema(mapScoreToFields({
      id: 'er2', kind: 'er', fields: { positivePct: 5, intensity: 'weak' }
    }, schema), schema);
    assert.deepEqual(erLow, {
      biomarkers: 'Performed',
      er: 'Low Positive (1-10% positive nuclei)',
      erIntensity: 'Weak staining (1)',
      erNuclei: '1-10% (2)'
    });

    // PR does NOT have a Low Positive option in QMH schemas — must map to valid Allred >2 option
    const prLow = assertValidForSchema(mapScoreToFields({
      id: 'pr1', kind: 'pr', fields: { positivePct: 5, intensity: 1 }
    }, schema), schema);
    assert.deepEqual(prLow, {
      biomarkers: 'Performed',
      pr: 'Positive (Allred score >2)',
      prIntensity: 'Weak staining (1)',
      prNuclei: '1-10% (2)'
    });

    const prNeg = assertValidForSchema(mapScoreToFields({
      id: 'pr2', kind: 'pr', fields: { positivePct: 0, intensity: 0, internalControl: 'present' }
    }, schema), schema);
    assert.deepEqual(prNeg, {
      biomarkers: 'Performed',
      pr: 'Negative, Internal control cells present and stain as expected',
      prIntensity: 'Negative (0)',
      prNuclei: 'None (0)'
    });
  }

  // gyn_biomarkers
  const gynEr = assertValidForSchema(mapScoreToFields({
    id: 'ger1', kind: 'er', fields: { positivePct: 75, status: 'positive' }
  }, SCHEMAS.gyn_biomarkers), SCHEMAS.gyn_biomarkers);
  assert.deepEqual(gynEr, { erStatus: 'Positive', erPct: '75' });

  const gynPr = assertValidForSchema(mapScoreToFields({
    id: 'gpr1', kind: 'pr', fields: { positivePct: 0, status: 'negative' }
  }, SCHEMAS.gyn_biomarkers), SCHEMAS.gyn_biomarkers);
  assert.deepEqual(gynPr, { prStatus: 'Negative', prPct: '0' });

  // Unsupported status ('Cannot be determined') is skipped on gyn_biomarkers rather than emitting invalid option
  const gynCannot = assertValidForSchema(mapScoreToFields({
    id: 'ger-c', kind: 'er', fields: { status: 'cannot_be_determined' }
  }, SCHEMAS.gyn_biomarkers), SCHEMAS.gyn_biomarkers);
  assert.deepEqual(gynCannot, {});
});

test('her2_ihc maps all breast patterns plus stomach, colon, and gyn schemas', () => {
  for (const id of ['breast_carcinoma', 'breast_dcis', 'breast_biopsy']) {
    const schema = SCHEMAS[id];
    const h0 = assertValidForSchema(mapScoreToFields({ id: 'h0', kind: 'her2_ihc', fields: { score: '0' } }, schema), schema);
    assert.equal(h0.biomarkers, 'Performed');
    assert.equal(h0.her2Ihc, 'Negative for over-expression');
    assert.equal(h0.her2Score, 'No membrane staining detected (0 / absent membrane staining)');

    const h0u = assertValidForSchema(mapScoreToFields({ id: 'h0u', kind: 'her2_ihc', fields: { score: '0+' } }, schema), schema);
    assert.equal(h0u.her2Ihc, 'HER2-ultra-low (faint/barely perceptible and incomplete staining in <10% of tumor cells without amplification on FISH)');
    assert.equal(h0u.her2Score, 'Membrane staining that is incomplete and is faint / barely perceptible and in less than or equal to 10% of tumor cells (0+ / with membrane staining)');

    const h1 = assertValidForSchema(mapScoreToFields({ id: 'h1', kind: 'her2_ihc', fields: { score: '1+' } }, schema), schema);
    assert.equal(h1.her2Ihc, 'HER2-low (IHC 1+ or IHC 2+ & DISH-)');
    assert.equal(h1.her2Score, 'Incomplete membrane staining that is faint / barely perceptible and in greater than 10% of tumor cells (Score 1+)');

    const h2 = assertValidForSchema(mapScoreToFields({ id: 'h2', kind: 'her2_ihc', fields: { score: '2+' } }, schema), schema);
    assert.equal(h2.her2Ihc, 'Equivocal for over-expression');
    assert.equal(h2.her2Score, 'Weak to moderate complete membrane staining observed in greater than 10% of tumor cells (Score 2+)');

    const h2Het = assertValidForSchema(mapScoreToFields({ id: 'h2h', kind: 'her2_ihc', fields: { score: '2+', pattern: 'heterogeneous_intense_le10' } }, schema), schema);
    assert.equal(h2Het.her2Score, 'Less than or equal to 10% of the cancer has circumferential staining that is complete and intense (3+) (heterogeneous, but very limited in extent; consider results of additional samples) (Score 2+)');

    const h3 = assertValidForSchema(mapScoreToFields({ id: 'h3', kind: 'her2_ihc', fields: { score: '3+' } }, schema), schema);
    assert.equal(h3.her2Ihc, 'Positive for over-expression');
    assert.equal(h3.her2Score, 'Circumferential membrane staining that is complete, intense, and in greater than 10% of tumor cells (Score 3+)');
  }

  const stomach = assertValidForSchema(mapScoreToFields({ id: 'hs', kind: 'her2_ihc', fields: { score: '3+' } }, SCHEMAS.stomach_biomarkers), SCHEMAS.stomach_biomarkers);
  assert.deepEqual(stomach, {
    her2Ihc: 'Score 3+ (Positive — strong complete/basolateral/lateral in >= 10% resection or >= 5-cell cluster biopsy)'
  });

  const colon = assertValidForSchema(mapScoreToFields({ id: 'hc', kind: 'her2_ihc', fields: { score: '2+', stainedPct: 35 } }, SCHEMAS.colon_her2), SCHEMAS.colon_her2);
  assert.deepEqual(colon, {
    her2Ihc: 'Score 2+ (Equivocal: weak-to-moderate complete/basolateral/lateral staining in >= 10% — reflex ISH)',
    her2Pct: '35'
  });

  const gyn = assertValidForSchema(mapScoreToFields({ id: 'hg', kind: 'her2_ihc', fields: { score: '3+' } }, SCHEMAS.gyn_biomarkers), SCHEMAS.gyn_biomarkers);
  assert.deepEqual(gyn, {
    her2Ihc: 'Score 3+ (Positive — > 30% strong complete/basolateral)'
  });
});

test('her2_dual_ish maps ASCO/CAP groups across breast schemas and stomach/colon schemas', () => {
  // Breast standalone DISH (Group 1 amplified + checkboxes + dishIhc)
  const bm = assertValidForSchema(mapScoreToFields({
    id: 'dish1',
    kind: 'her2_dual_ish',
    fields: {
      cells: 20,
      her2Mean: 7.4,
      cep17Mean: 2.1,
      ratio: 3.52,
      pctAmplified: 90,
      aneusomy: true,
      heterogeneousSignals: false,
      concurrentIhc: '2+'
    }
  }, SCHEMAS.breast_biomarkers), SCHEMAS.breast_biomarkers);
  assert.deepEqual(bm, {
    dishIhc: '2+',
    her2Dish: 'Positive (amplified, Group 1 result in greater than 10% of cell population)',
    dishCells: '20',
    dishHer2: '7.40',
    dishCep17: '2.10',
    dishRatio: '3.52',
    dishPctAmp: '90',
    dishAneusomy: true,
    dishHeteroSignals: false
  });

  // Group 2 with IHC 2+ (Negative) on breast_carcinoma, breast_dcis, breast_biopsy
  for (const id of ['breast_carcinoma', 'breast_dcis', 'breast_biopsy']) {
    const schema = SCHEMAS[id];
    const g2 = assertValidForSchema(mapScoreToFields({
      id: 'dish2',
      kind: 'her2_dual_ish',
      fields: { cells: 40, her2Mean: 3.2, cep17Mean: 1.4, concurrentIhc: '2+' }
    }, schema), schema);
    assert.equal(g2.biomarkers, 'Performed');
    assert.equal(g2.her2Dish, 'Negative, Group 2 ISH result (with IHC 0-2+)');
    assert.equal(g2.dishCells, '40');
    assert.equal(g2.dishRatio, '2.29');
  }

  // Group 5 (Not amplified)
  const g5 = assertValidForSchema(mapScoreToFields({
    id: 'dish5', kind: 'her2_dual_ish', fields: { cells: 20, her2Mean: 2.1, cep17Mean: 1.9 }
  }, SCHEMAS.breast_biomarkers), SCHEMAS.breast_biomarkers);
  assert.equal(g5.her2Dish, 'Negative (not amplified, Group 5 result)');

  // stomach_biomarkers & colon_her2
  const stIsh = assertValidForSchema(mapScoreToFields({
    id: 'dish-st', kind: 'her2_dual_ish', fields: { ratio: 2.8, her2Mean: 6.2, cep17Mean: 2.2 }
  }, SCHEMAS.stomach_biomarkers), SCHEMAS.stomach_biomarkers);
  assert.deepEqual(stIsh, { her2Ish: 'Amplified (HER2/CEP17 >= 2.0)' });

  const coIsh = assertValidForSchema(mapScoreToFields({
    id: 'dish-co', kind: 'her2_dual_ish', fields: { ratio: 1.35, her2Mean: 2.7, cep17Mean: 2.0 }
  }, SCHEMAS.colon_her2), SCHEMAS.colon_her2);
  assert.deepEqual(coIsh, { her2Ish: 'Not amplified (HER2/CEP17 < 2.0)', her2Ratio: '1.35' });
});

test('ki67 maps cleanly across breast templates and pancreas_net', () => {
  for (const id of ['breast_carcinoma', 'breast_dcis', 'breast_biopsy']) {
    const schema = SCHEMAS[id];
    const mapped = assertValidForSchema(mapScoreToFields({ id: 'k1', kind: 'ki67', fields: { pct: 24.5 } }, schema), schema);
    assert.deepEqual(mapped, { biomarkers: 'Performed', ki67: '24.5' });
  }
  const pnet = assertValidForSchema(mapScoreToFields({ id: 'k2', kind: 'ki67', fields: { indexPct: '12%' } }, SCHEMAS.pancreas_net), SCHEMAS.pancreas_net);
  assert.deepEqual(pnet, { ki67Pct: '12' });
});

test('pdl1 maps clones, TPS/CPS/IC, and canonical interpretations across pdl1_ihc and stomach_biomarkers', () => {
  const lungHigh = assertValidForSchema(mapScoreToFields({
    id: 'p1', kind: 'pdl1', stain: 'PD-L1 (22C3)', fields: { tps: 60, cps: 65, ic: 5 }
  }, SCHEMAS.pdl1_ihc), SCHEMAS.pdl1_ihc);
  assert.deepEqual(lungHigh, {
    pdl1Clone: '22C3 pharmDx (Dako)',
    tpsScore: '60',
    cpsScore: '65',
    icScore: '5',
    interpretation: 'High PD-L1 expression (TPS >= 50%)'
  });

  const lungLow = assertValidForSchema(mapScoreToFields({
    id: 'p2', kind: 'pdl1', fields: { clone: 'SP263', tps: 15 }
  }, SCHEMAS.pdl1_ihc), SCHEMAS.pdl1_ihc);
  assert.deepEqual(lungLow, {
    pdl1Clone: 'SP263 (Ventana)',
    tpsScore: '15',
    interpretation: 'Low / positive PD-L1 expression (TPS 1\u201349%)'
  });

  const cpsPos = assertValidForSchema(mapScoreToFields({
    id: 'p3', kind: 'pdl1', fields: { clone: '22C3', cps: 12 }
  }, SCHEMAS.pdl1_ihc), SCHEMAS.pdl1_ihc);
  assert.deepEqual(cpsPos, {
    pdl1Clone: '22C3 pharmDx (Dako)',
    cpsScore: '12',
    interpretation: 'Positive (CPS >= 10)'
  });

  const stomach = assertValidForSchema(mapScoreToFields({
    id: 'p4', kind: 'pdl1', fields: { clone: '22C3', cps: 8 }
  }, SCHEMAS.stomach_biomarkers), SCHEMAS.stomach_biomarkers);
  assert.deepEqual(stomach, { pdl1Clone: '22C3 pharmDx', pdl1Cps: '8' });

  // Unsupported clone on stomach_biomarkers (SP142) is skipped cleanly while CPS still maps
  const stomachSp142 = assertValidForSchema(mapScoreToFields({
    id: 'p5', kind: 'pdl1', fields: { clone: 'SP142', cps: 4 }
  }, SCHEMAS.stomach_biomarkers), SCHEMAS.stomach_biomarkers);
  assert.deepEqual(stomachSp142, { pdl1Cps: '4' });
});

test('lymph_nodes maps cleanly across lymph_node, breast_carcinoma, and breast_dcis', () => {
  const ln = assertValidForSchema(mapScoreToFields({
    id: 'ln1',
    kind: 'lymph_nodes',
    fields: { examined: 4, positive: 2, largestDepositMm: 6.5, ene: true, eneExtentMm: 2.5 }
  }, SCHEMAS.lymph_node), SCHEMAS.lymph_node);
  assert.deepEqual(ln, {
    nodesTotal: '4',
    positiveNodes: '2',
    largestDeposit: '6.5',
    extranodal: 'Present',
    eneExtent: 'More than 2 mm'
  });

  const lnFocal = assertValidForSchema(mapScoreToFields({
    id: 'ln2',
    kind: 'lymph_nodes',
    fields: { examined: 2, positive: 1, largestDepositMm: 1.8, eneExtentMm: 1.2 }
  }, SCHEMAS.lymph_node), SCHEMAS.lymph_node);
  assert.deepEqual(lnFocal, {
    nodesTotal: '2',
    positiveNodes: '1',
    largestDeposit: '1.8',
    extranodal: 'Present',
    eneExtent: '2 mm or less'
  });

  for (const id of ['breast_carcinoma', 'breast_dcis']) {
    const schema = SCHEMAS[id];
    const bn = assertValidForSchema(mapScoreToFields({
      id: 'bn1',
      kind: 'lymph_nodes',
      fields: {
        examined: 14,
        macro: 2,
        micro: 1,
        itc: 1,
        largestDepositMm: 9.5,
        largestNodeMm: 15,
        ene: true,
        eneExtent: '1 node, greater than 2 mm'
      }
    }, schema), schema);
    assert.deepEqual(bn, {
      nodesExamined: '14',
      nodesMacro: '2',
      nodesMicro: '1',
      nodesItc: '1',
      depositMm: '9.5',
      largestNodeMm: '15',
      ene: 'Present',
      eneExtent: '1 node, greater than 2 mm'
    });
  }
});

test('invalid score kinds, empty schemas, and invalid select options are safely ignored', () => {
  assert.deepEqual(mapScoreToFields({ id: 'x', kind: 'unknown_kind', fields: { value: 10 } }, SCHEMAS.breast_carcinoma), []);
  assert.deepEqual(mapScoreToFields({ id: 'x', kind: 'pdl1', fields: { tps: 50 } }, SCHEMAS.melanoma), []);
  assert.deepEqual(mapScoreToFields(null, SCHEMAS.breast_carcinoma), []);
  assert.deepEqual(mapScoreToFields({ id: 'x', kind: 'er', fields: { status: 'Not a real option' } }, SCHEMAS.gyn_biomarkers), []);
});

test('scoresForPart matches case-insensitively and handles unassigned scores cleanly', () => {
  const payload = {
    accession: '26ZZ012345',
    scores: [
      { id: 's1', kind: 'mitoses', part: 'A', fields: { per10Hpf: 10 } },
      { id: 's2', kind: 'er', part: 'b', fields: { positivePct: 80 } },
      { id: 's3', kind: 'ki67', part: '', fields: { pct: 20 } }
    ]
  };
  // Multi-part payload: A gets only A, B gets only B (case-insensitive), C falls back to unassigned
  assert.deepEqual(scoresForPart(payload, 'A').map((s) => s.id), ['s1']);
  assert.deepEqual(scoresForPart(payload, 'B').map((s) => s.id), ['s2']);
  assert.deepEqual(scoresForPart(payload, '(b)').map((s) => s.id), ['s2']);
  assert.deepEqual(scoresForPart(payload, 'C').map((s) => s.id), ['s3']);

  // Single-part payload (only A assigned + unassigned): A includes unassigned score
  const singlePayload = {
    accession: '26ZZ012345',
    scores: [
      { id: 's1', kind: 'mitoses', part: 'A', fields: { per10Hpf: 10 } },
      { id: 's3', kind: 'ki67', part: '', fields: { pct: 20 } }
    ]
  };
  assert.deepEqual(scoresForPart(singlePayload, 'A').map((s) => s.id), ['s1', 's3']);
});

test('planScoreUpdates detects diffs accurately and applyScorePlan is non-destructive with bookmarks', () => {
  const schema = SCHEMAS.breast_carcinoma;
  const part = createPart(schema, 0); // defaults: mitotic='Score 1', mitoticCount='', biomarkers='Reported on the prior core biopsy'
  const originalSnapshot = structuredClone(part);

  const payload = {
    accession: '26ZZ012345',
    disclaimer: 'Calibrated Han Slide counts — verify against microscopy.',
    scores: [
      {
        id: 'sc-mit',
        kind: 'mitoses',
        part: 'A',
        block: 'A3',
        stain: 'H&E',
        updatedAt: '2026-12-05T05:30:00Z',
        fields: { per10Hpf: 6 }, // Score 1 matches default; mitoticCount '' -> '6' changes!
        bookmark: { slideID: 'SL-A3-HE', x: 0.31, y: 0.44, zoom: 40, angle: 0 }
      },
      {
        id: 'sc-er',
        kind: 'er',
        part: 'A',
        block: 'A3',
        stain: 'ER',
        updatedAt: '2026-12-05T05:35:00Z',
        fields: { positivePct: 90, intensity: 3 },
        bookmark: { slideID: 'SL-A3-ER', x: 0.52, y: 0.61, zoom: 20 }
      },
      {
        id: 'sc-pdl1-unmapped',
        kind: 'pdl1',
        part: 'A',
        block: 'A3',
        stain: 'PD-L1',
        fields: { tps: 50 } // Not present on breast_carcinoma -> excluded from plan.items
      },
      {
        id: 'sc-other-part',
        kind: 'ki67',
        part: 'B',
        block: 'B1',
        stain: 'Ki-67',
        fields: { pct: 30 } // Different part -> excluded
      }
    ]
  };

  const plan = planScoreUpdates(part, schema, payload);
  assert.equal(plan.accession, '26ZZ012345');
  assert.equal(plan.disclaimer, 'Calibrated Han Slide counts — verify against microscopy.');
  assert.deepEqual(plan.items.map((i) => i.scoreId), ['sc-mit', 'sc-er']);

  const mitChanges = Object.fromEntries(plan.items[0].changes.map((c) => [c.fieldId, c]));
  assert.equal(mitChanges.mitotic.currentValue, 'Score 1');
  assert.equal(mitChanges.mitotic.proposedValue, 'Score 1');
  assert.equal(mitChanges.mitotic.changed, false);
  assert.equal(mitChanges.mitoticCount.currentValue, '');
  assert.equal(mitChanges.mitoticCount.proposedValue, '6');
  assert.equal(mitChanges.mitoticCount.changed, true);

  // Changed fields: mitoticCount + biomarkers + er + erIntensity + erNuclei = 5
  assert.equal(plan.changedCount, 5);

  // Apply only sc-er
  const erOnly = applyScorePlan(part, plan, ['sc-er']);
  assert.deepEqual(erOnly.appliedFields, {
    biomarkers: 'Performed',
    er: 'Positive (>10% positive nuclei)',
    erIntensity: 'Strong staining (3)',
    erNuclei: '66-100% (5)'
  });
  assert.deepEqual(erOnly.bookmarks.er, {
    slideID: 'SL-A3-ER',
    x: 0.52,
    y: 0.61,
    zoom: 20,
    angle: 0,
    accession: '26ZZ012345',
    scoreId: 'sc-er',
    kind: 'er',
    stain: 'ER'
  });

  // Apply all items
  const all = applyScorePlan(part, plan);
  assert.equal(all.appliedFields.mitoticCount, '6');
  assert.equal('mitotic' in all.appliedFields, false); // unchanged from default 'Score 1'
  assert.equal(all.bookmarks.mitotic.slideID, 'SL-A3-HE'); // bookmark still captured for evidence jump
  assert.equal(all.bookmarks.mitoticCount.slideID, 'SL-A3-HE');

  // Verify part was NEVER mutated
  assert.deepEqual(part, originalSnapshot);
});

test('formatCompletenessChecks formats British-English advisory checks with zero PHI', () => {
  assert.deepEqual(formatCompletenessChecks(null), []);
  assert.deepEqual(formatCompletenessChecks({
    accession: '26ZZ012345',
    slidesTotal: 8,
    slidesReviewed: 8,
    unreviewedParts: [],
    missingFromBlockKeyCount: 0,
    missingRequestedStains: [],
    unresolvedFlagAnnotations: 0
  }), []);

  const checks = formatCompletenessChecks({
    accession: '26ZZ012345',
    slidesTotal: 14,
    slidesReviewed: 12,
    unreviewedParts: ['B', 'D'],
    missingFromBlockKeyCount: 2,
    missingRequestedStains: ['PAS-D'],
    unresolvedFlagAnnotations: 1
  });
  assert.deepEqual(checks, [
    { level: 'warn', code: 'bridge_unreviewed_slides', text: 'Han Slide: parts B, D have unreviewed slides (12/14 reviewed).' },
    { level: 'warn', code: 'bridge_missing_block_key', text: 'Han Slide: 2 slides are not listed in the block key.' },
    { level: 'warn', code: 'bridge_missing_stains', text: 'Han Slide: requested stains not yet linked: PAS-D.' },
    { level: 'info', code: 'bridge_unresolved_flags', text: 'Han Slide: 1 unresolved flag annotation remains on the slides.' }
  ]);
  for (const c of checks) {
    assert.ok(!c.text.includes('26ZZ012345'), 'completeness checks must never echo accession');
  }

  // Singular variants
  const singular = formatCompletenessChecks({
    slidesTotal: 5,
    slidesReviewed: 4,
    unreviewedParts: ['C'],
    missingFromBlockKeyCount: 1,
    missingRequestedStains: ['CK7', 'TTF-1'],
    unresolvedFlagAnnotations: 3
  });
  assert.equal(singular[0].text, 'Han Slide: part C has unreviewed slides (4/5 reviewed).');
  assert.equal(singular[1].text, 'Han Slide: 1 slide is not listed in the block key.');
  assert.equal(singular[2].text, 'Han Slide: requested stains not yet linked: CK7, TTF-1.');
  assert.equal(singular[3].text, 'Han Slide: 3 unresolved flag annotations remain on the slides.');
});
