import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { generateCase, createPart } from '../src/engine.js';
import { extractLungStation, formatReconciliationForAudit, spliceEditedBlocks } from '../src/reconcile.js';
import { buildAuditPrompt, makeAuditRecord, auditChangedSections } from '../src/aiaudit.js';

import lymphNodeGen from '../generators/lymphnode.js';
import peritonealGen from '../generators/peritoneal_nodule.js';
import genericGen from '../generators/generic.js';
import lungGen from '../generators/lung_carcinoma.js';
import breastGen from '../generators/breast_carcinoma.js';
import colonGen from '../generators/colon_resection.js';
import endometrialGen from '../generators/endometrial_carcinoma.js';
import ovaryGen from '../generators/ovary_ft_peritoneum.js';
import appendixGen from '../generators/appendix_carcinoma.js';
import gastricGen from '../generators/gastric_carcinoma.js';
import oralGen from '../generators/oral_carcinoma.js';
import thyroidGen from '../generators/thyroid_carcinoma.js';
import cervicalGen from '../generators/cervical_carcinoma.js';
import bladderGen from '../generators/bladder_carcinoma.js';
import larynxGen from '../generators/larynx_carcinoma.js';

const loadSchema = (name) => JSON.parse(readFileSync(resolve(`schemas/${name}.json`), 'utf8'));

const templates = {
  lymph_node: { schema: loadSchema('lymph_node'), generator: lymphNodeGen },
  peritoneal_nodule: { schema: loadSchema('peritoneal_nodule'), generator: peritonealGen },
  generic: { schema: loadSchema('generic'), generator: genericGen },
  lung_carcinoma: { schema: loadSchema('lung_carcinoma'), generator: lungGen },
  breast_carcinoma: { schema: loadSchema('breast_carcinoma'), generator: breastGen },
  colon_resection: { schema: loadSchema('colon_resection'), generator: colonGen },
  endometrial_carcinoma: { schema: loadSchema('endometrial_carcinoma'), generator: endometrialGen },
  ovary_ft_peritoneum: { schema: loadSchema('ovary_ft_peritoneum'), generator: ovaryGen },
  appendix_carcinoma: { schema: loadSchema('appendix_carcinoma'), generator: appendixGen },
  gastric_carcinoma: { schema: loadSchema('gastric_carcinoma'), generator: gastricGen },
  oral_carcinoma: { schema: loadSchema('oral_carcinoma'), generator: oralGen },
  thyroid_carcinoma: { schema: loadSchema('thyroid_carcinoma'), generator: thyroidGen },
  cervical_carcinoma: { schema: loadSchema('cervical_carcinoma'), generator: cervicalGen },
  bladder_carcinoma: { schema: loadSchema('bladder_carcinoma'), generator: bladderGen },
  larynx_carcinoma: { schema: loadSchema('larynx_carcinoma'), generator: larynxGen }
};

function makePart(templateId, label, overrides = {}) {
  const base = createPart(templates[templateId].schema, 0);
  return { ...base, label, templateId, values: { ...base.values, ...overrides } };
}

test('extractLungStation parses numeric, named, and institutional IASLC stations', () => {
  assert.equal(extractLungStation('Station 4R lymph node'), '4R');
  assert.equal(extractLungStation('7 (subcarinal)'), '7');
  assert.equal(extractLungStation('Right station 11'), '11R');
  assert.equal(extractLungStation('Subcarinal lymph node'), 'subcarinal');
  assert.equal(extractLungStation('AP window lymph node'), '5');
  assert.equal(extractLungStation('A-P window'), '5');
  assert.equal(extractLungStation('Right parabronchial'), '10R');
  assert.equal(extractLungStation('Left parabronchial lymph node'), '10L');
  assert.equal(extractLungStation('Paraesophageal'), '8');
  assert.equal(extractLungStation('Subcarina'), '7');
  assert.equal(extractLungStation('Pre-vascular'), '3');
  assert.equal(extractLungStation('Lymph node, unspecified'), '');
});

test('lung_carcinoma + multiple lymph_node stations reconciles and syncs to consolidated pN2b', () => {
  const cs = {
    templateId: 'lung_carcinoma',
    options: { printPTNM: true },
    meta: {},
    parts: [
      makePart('lung_carcinoma', 'A', { laterality: 'Right', tumourSizeMm: '25', invasiveSizeMm: '25', nodeStations: '12R: 0/2' }),
      makePart('lymph_node', 'B', { specimenName: 'Station 4R', nodesTotal: '3', result: 'Metastatic carcinoma', positiveNodes: '1', largestDeposit: '6', extranodal: 'Present' }),
      makePart('lymph_node', 'C', { specimenName: 'Station 7', nodesTotal: '4', result: 'Metastatic carcinoma', positiveNodes: '2', largestDeposit: '9' }),
      makePart('lymph_node', 'D', { specimenName: 'Station 11R', nodesTotal: '2', result: 'Negative - reactive' })
    ]
  };

  const out1 = generateCase(templates, cs);
  assert.equal(out1.reconciliation.items.length, 1);
  const item = out1.reconciliation.items[0];
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.totals.pNPreview, 'pN2b');
  assert.ok(item.patch);
  assert.equal(item.patch.fields.nodeStations, '12R: 0/2; 4R: 1/3 (ENE); 7: 2/4; 11R: 0/2');
  assert.equal(item.patch.fields.nodeEne, 'Present');
  assert.equal(item.patch.fields.nodeDepositMm, '9');

  // Apply patch and re-generate: status becomes synced and report prints pN2b
  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items[0].status, 'synced');
  assert.equal(out2.reconciliation.items[0].patch, null);
  assert.match(out2.synoptic, /pN2b/);
});

test('breast_carcinoma + separate SLN and axillary dissection lymph_node parts reconciles counts and sampling', () => {
  const cs = {
    templateId: 'breast_carcinoma',
    meta: {},
    parts: [
      makePart('breast_carcinoma', 'A', { nodeSampling: 'No nodes submitted' }),
      makePart('lymph_node', 'B', { specimenName: 'Right SLN1', procedure: 'Sentinel lymph node biopsy', criteria: 'Breast', nodesTotal: '2', result: 'Metastatic carcinoma', positiveNodes: '1', metCategory: 'Micrometastasis', largestDeposit: '1.5' }),
      makePart('lymph_node', 'C', { specimenName: 'Right axillary dissection', procedure: 'Dissection', criteria: 'Breast', nodesTotal: '12', result: 'Metastatic carcinoma', positiveNodes: '2', metCategory: 'Macrometastasis', largestDeposit: '8', extranodal: 'Present' })
    ]
  };

  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items[0];
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.patch.fields.nodeSampling, 'Sentinel node biopsy and axillary dissection');
  assert.equal(item.patch.fields.nodesExamined, '14');
  assert.equal(item.patch.fields.nodesSentinel, '2');
  assert.equal(item.patch.fields.nodesMacro, '2');
  assert.equal(item.patch.fields.nodesMicro, '1');
  assert.equal(item.patch.fields.nodesItc, '0');
  assert.equal(item.patch.fields.ene, 'Present');
  assert.equal(item.patch.fields.largestNodeMm, '8');

  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items[0].status, 'synced');
});

test('colon_resection + separate apical lymph_node adds apical count onto mesenteric nodes', () => {
  const cs = {
    templateId: 'colon_resection',
    meta: {},
    parts: [
      makePart('colon_resection', 'A', { nodesExamined: '14', nodesPositive: '1', apicalExamined: '', apicalPositive: '' }),
      makePart('lymph_node', 'B', { specimenName: 'Apical lymph node', nodesTotal: '2', result: 'Metastatic carcinoma', positiveNodes: '1' })
    ]
  };

  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items[0];
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.patch.fields.nodesExamined, '16');
  assert.equal(item.patch.fields.nodesPositive, '2');
  assert.equal(item.patch.fields.apicalExamined, '2');
  assert.equal(item.patch.fields.apicalPositive, '1');

  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items[0].status, 'synced');
});

test('endometrial_carcinoma + pelvic and para-aortic lymph_node parts routes into separate buckets', () => {
  const cs = {
    templateId: 'endometrial_carcinoma',
    meta: {},
    parts: [
      makePart('endometrial_carcinoma', 'A', { pelvicExamined: '0', paExamined: '0' }),
      makePart('lymph_node', 'B', { specimenName: 'Right pelvic sentinel node', procedure: 'Sentinel lymph node biopsy', nodesTotal: '2', result: 'Metastatic carcinoma', positiveNodes: '1', largestDeposit: '4' }),
      makePart('lymph_node', 'C', { specimenName: 'Left pelvic lymph nodes', nodesTotal: '5', result: 'Isolated tumour cells', positiveNodes: '1' }),
      makePart('lymph_node', 'D', { specimenName: 'Para-aortic lymph nodes', nodesTotal: '4', result: 'Negative - reactive' })
    ]
  };

  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items[0];
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.patch.fields.pelvicExamined, '7');
  assert.equal(item.patch.fields.pelvicMacro, '1');
  assert.equal(item.patch.fields.pelvicItc, '1');
  assert.equal(item.patch.fields.pelvicSentinel, true);
  assert.equal(item.patch.fields.pelvicLaterality, 'Bilateral');
  assert.equal(item.patch.fields.paExamined, '4');
  assert.equal(item.patch.fields.paMacro, '0');

  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items[0].status, 'synced');
});

test('generic cancer template (gastric_carcinoma) reconciles nodesExamined / nodesInvolved and feeds audit prompt', () => {
  const cs = {
    templateId: 'gastric_carcinoma',
    meta: {},
    parts: [
      makePart('gastric_carcinoma', 'A', { nodesExamined: '0', nodesInvolved: '0' }),
      makePart('lymph_node', 'B', { specimenName: 'Station 8a', nodesTotal: '5', result: 'Metastatic carcinoma', positiveNodes: '2' })
    ]
  };

  const out = generateCase(templates, cs);
  const item = out.reconciliation.items[0];
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.patch.fields.nodesExamined, '5');
  assert.equal(item.patch.fields.nodesInvolved, '2');

  const summary = formatReconciliationForAudit(out.reconciliation);
  assert.match(summary, /\[needs-sync\]/);
  const req = buildAuditPrompt({
    caseState: cs,
    parts: cs.parts,
    schemaFor: (p) => templates[p.templateId].schema,
    sections: [{ tag: 'DX', text: out.diagnosis }],
    reconciliation: out.reconciliation
  });
  assert.match(req.prompt, /\[MULTI-PART RECONCILIATION \(DETERMINISTIC\)\]/);
  assert.match(req.prompt, /\(B\)/);
});

test('endometrial_carcinoma + peritoneal_nodule (pelvic + omental) reconciles pelvicPeritoneum and distantMets to pM1 / IVB with (B)/(C) provenance', () => {
  const cs = {
    templateId: 'endometrial_carcinoma',
    options: { printPTNM: true },
    meta: {},
    parts: [
      makePart('endometrial_carcinoma', 'A', { pelvicPeritoneum: 'Not submitted', distantMets: ['Not identified'] }),
      makePart('peritoneal_nodule', 'B', { site: 'Pouch of Douglas', dx: 'Metastatic carcinoma', carcinomaType: 'Adenocarcinoma' }),
      makePart('peritoneal_nodule', 'C', { site: 'Omentum', dx: 'Metastatic carcinoma', carcinomaType: 'Adenocarcinoma' })
    ]
  };

  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'deposit');
  assert.ok(item);
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.patch.fields.pelvicPeritoneum, 'Present');
  assert.deepEqual(item.patch.fields.distantMets, ['Omentum']);
  assert.match(item.patch.fields.distantDetail, /Omentum \(C\)/);

  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'deposit').status, 'synced');
  assert.match(out2.synoptic, /pM1/);
  assert.match(out2.comment, /\(B\) Pouch of Douglas, \(C\) Omentum/);
});

test('ovary_ft_peritoneum + omental & diaphragmatic peritoneal_nodule updates otherInvolvement', () => {
  const cs = {
    templateId: 'ovary_ft_peritoneum',
    meta: {},
    parts: [
      makePart('ovary_ft_peritoneum', 'A', { otherInvolvement: ['Not identified'] }),
      makePart('peritoneal_nodule', 'B', { site: 'Omentum', dx: 'Metastatic carcinoma', carcinomaType: 'High-grade serous carcinoma' }),
      makePart('peritoneal_nodule', 'C', { site: 'Diaphragm', side: 'Right', dx: 'Metastatic carcinoma', carcinomaType: 'High-grade serous carcinoma' })
    ]
  };

  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'deposit');
  assert.equal(item.status, 'needs-sync');
  assert.deepEqual(item.patch.fields.otherInvolvement, ['Omentum', 'Diaphragm']);
  assert.match(item.patch.fields.extrapelvicSite, /Omentum, Right diaphragm/);

  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'deposit').status, 'synced');
});

test('colon_resection + peritoneal_nodule reconciles Peritoneum into distantMetastasis (pM1c)', () => {
  const cs = {
    templateId: 'colon_resection',
    options: { printPTNM: true },
    meta: {},
    parts: [
      makePart('colon_resection', 'A', { distantMetastasis: ['Not applicable'] }),
      makePart('peritoneal_nodule', 'B', { site: 'Omentum', dx: 'Metastatic carcinoma', carcinomaType: 'Adenocarcinoma' })
    ]
  };

  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'deposit');
  assert.equal(item.status, 'needs-sync');
  assert.deepEqual(item.patch.fields.distantMetastasis, ['Peritoneum']);
  assert.match(item.patch.fields.metastasisDetail, /Omentum \(B\)/);

  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'deposit').status, 'synced');
  assert.match(out2.synoptic, /pM1c/);
});

test('appendix_carcinoma + peritoneal_nodule reconciles intraperitoneal metastasis (pM1b)', () => {
  const cs = {
    templateId: 'appendix_carcinoma',
    meta: {},
    parts: [
      makePart('appendix_carcinoma', 'A', { distantMets: ['Not applicable'] }),
      makePart('peritoneal_nodule', 'B', { site: 'Parietal peritoneum', dx: 'Metastatic carcinoma', carcinomaType: 'Mucinous adenocarcinoma' })
    ]
  };

  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'deposit');
  assert.equal(item.status, 'needs-sync');
  assert.deepEqual(item.patch.fields.distantMets, ['Intraperitoneal metastasis only (including peritoneal mucinous deposits containing tumour cells) (specify)']);

  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'deposit').status, 'synced');
});

test('colon_resection + separate clear distal donut margin reconciles distalMargin and prints (B) provenance', () => {
  const cs = {
    templateId: 'colon_resection',
    meta: {},
    parts: [
      makePart('colon_resection', 'A', { distalMargin: 'Involved by invasive carcinoma' }),
      makePart('generic', 'B', { specimenName: 'Distal anastomotic donut', diagnosis: 'No evidence of malignancy' })
    ]
  };

  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'margin');
  assert.ok(item);
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.patch.fields.distalMargin, 'Uninvolved by invasive carcinoma');

  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'margin').status, 'synced');
  assert.match(out2.comment, /\(B\) Distal anastomotic donut \(clear\)/);
});

test('breast_carcinoma + separate anterior cavity shave appends bracketed (B) line to marginsInvasive', () => {
  const cs = {
    templateId: 'breast_carcinoma',
    meta: {},
    parts: [
      makePart('breast_carcinoma', 'A', { marginsInvasive: 'Anterior margin: involved' }),
      makePart('generic', 'B', { specimenName: 'Anterior cavity shave', diagnosis: 'Uninvolved by invasive carcinoma, clearance 4 mm' })
    ]
  };

  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'margin');
  assert.ok(item);
  assert.equal(item.status, 'needs-sync');
  assert.match(item.patch.fields.marginsInvasive, /Anterior cavity shave \(B\): uninvolved by invasive carcinoma \(4 mm\)/);

  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'margin').status, 'synced');
  assert.match(out2.comment, /\(B\) Anterior cavity shave \(clear\)/);
});

test('oral_carcinoma + bilateral neck dissection lymph_node parts reconciles levels, laterality, ENE, and pN3b', () => {
  const cs = {
    templateId: 'oral_carcinoma',
    options: { printPTNM: true },
    meta: {},
    parts: [
      makePart('oral_carcinoma', 'A', { laterality: 'Right', nodesExamined: '0', nodesInvolved: '0' }),
      makePart('lymph_node', 'B', { specimenName: 'Right neck level II', procedure: 'Dissection', nodesTotal: '8', result: 'Metastatic carcinoma', positiveNodes: '2', largestDeposit: '24', extranodal: 'Present', eneExtent: 'More than 2 mm' }),
      makePart('lymph_node', 'C', { specimenName: 'Left neck level II', procedure: 'Dissection', nodesTotal: '6', result: 'Metastatic carcinoma', positiveNodes: '1', largestDeposit: '12' })
    ]
  };

  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'nodes');
  assert.ok(item);
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.totals.pNPreview, 'pN3b');
  assert.equal(item.patch.fields.nodesExamined, '14');
  assert.equal(item.patch.fields.nodesInvolved, '3');
  assert.equal(item.patch.fields.nodeLaterality, 'Bilateral');
  assert.equal(item.patch.fields.ene, 'Present, major (more than 2 mm from the capsule)');
  assert.equal(item.patch.fields.largestDepositMm, '24');
  assert.match(item.patch.fields.nodeLevels, /\(B\) Right neck level II: 2\/8; \(C\) Left neck level II: 1\/6/);

  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'nodes').status, 'synced');
  assert.match(out2.comment, /\(B\) Right neck level II \(2\/8\), \(C\) Left neck level II \(1\/6\)/);
});

test('gastric_carcinoma + D2 regional stations, Station 16 (pM1), and separate omental margin reconciles pN + pM1', () => {
  const cs = {
    templateId: 'gastric_carcinoma',
    options: { printPTNM: true },
    meta: {},
    parts: [
      makePart('gastric_carcinoma', 'A', { nodesExamined: '0', nodesInvolved: '0', distantMets: ['Not identified'], omentalMargin: 'Cannot be assessed' }),
      makePart('lymph_node', 'B', { specimenName: 'Station 8a', nodesTotal: '6', result: 'Metastatic carcinoma', positiveNodes: '3', largestDeposit: '11', extranodal: 'Present' }),
      makePart('lymph_node', 'C', { specimenName: 'Station 16 para-aortic', nodesTotal: '3', result: 'Metastatic carcinoma', positiveNodes: '1' }),
      makePart('generic', 'D', { specimenName: 'Greater omental margin', diagnosis: 'No evidence of malignancy' })
    ]
  };

  const out1 = generateCase(templates, cs);
  const nodeItem = out1.reconciliation.items.find((i) => i.kind === 'nodes');
  const marginItem = out1.reconciliation.items.find((i) => i.kind === 'margin');
  assert.ok(nodeItem);
  assert.equal(nodeItem.status, 'needs-sync');
  assert.equal(nodeItem.totals.pNPreview, 'pN2');
  assert.equal(nodeItem.totals.pM1, true);
  assert.equal(nodeItem.patch.fields.nodesExamined, '6');
  assert.equal(nodeItem.patch.fields.nodesInvolved, '3');
  assert.equal(nodeItem.patch.fields.ene, 'Present');
  assert.equal(nodeItem.patch.fields.largestDepositMm, '11');
  assert.equal(nodeItem.patch.fields.largestNodeSite, 'Station 8a (B)');
  assert.deepEqual(nodeItem.patch.fields.distantMets, ['Non-regional lymph node(s)']);
  assert.match(nodeItem.patch.fields.distantDetail, /Station 16 para-aortic \(C\)/);
  assert.ok(marginItem);
  assert.equal(marginItem.patch.fields.omentalMargin, 'Uninvolved (specify distance)');

  Object.assign(cs.parts[0].values, nodeItem.patch.fields, marginItem.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'nodes').status, 'synced');
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'margin').status, 'synced');
  assert.match(out2.synoptic, /pN2/);
  assert.match(out2.synoptic, /pM1/);
});

test('thyroid_carcinoma + central (Level VI) and lateral (Level III) lymph_node parts reconciles pN1b', () => {
  const cs = {
    templateId: 'thyroid_carcinoma',
    options: { printPTNM: true },
    meta: {},
    parts: [
      makePart('thyroid_carcinoma', 'A', { centralExamined: '0', lateralExamined: '0' }),
      makePart('lymph_node', 'B', { specimenName: 'Central compartment level VI', nodesTotal: '5', result: 'Metastatic carcinoma', positiveNodes: '2', largestDeposit: '6' }),
      makePart('lymph_node', 'C', { specimenName: 'Right lateral neck level III', nodesTotal: '10', result: 'Metastatic carcinoma', positiveNodes: '1', largestDeposit: '14', extranodal: 'Present' })
    ]
  };
  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'nodes');
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.totals.pNPreview, 'pN1b');
  assert.equal(item.patch.fields.centralExamined, '5');
  assert.equal(item.patch.fields.centralInvolved, '2');
  assert.equal(item.patch.fields.lateralExamined, '10');
  assert.equal(item.patch.fields.lateralInvolved, '1');
  assert.equal(item.patch.fields.ene, 'Present');
  assert.equal(item.patch.fields.largestDepositMm, '14');
  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'nodes').status, 'synced');
  assert.match(out2.synoptic, /pN1b/);
});

test('cervical_carcinoma + pelvic sentinel and para-aortic lymph_node parts reconciles FIGO IIIC2', () => {
  const cs = {
    templateId: 'cervical_carcinoma',
    options: { printPTNM: true },
    meta: {},
    parts: [
      makePart('cervical_carcinoma', 'A', { pelvicExamined: '0', paExamined: '0' }),
      makePart('lymph_node', 'B', { specimenName: 'Right pelvic sentinel node', procedure: 'Sentinel lymph node biopsy', nodesTotal: '2', result: 'Negative - reactive' }),
      makePart('lymph_node', 'C', { specimenName: 'Para-aortic lymph nodes', nodesTotal: '6', result: 'Metastatic carcinoma', positiveNodes: '1', largestDeposit: '8' })
    ]
  };
  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'nodes');
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.totals.figoHint, 'FIGO IIIC2');
  assert.equal(item.patch.fields.pelvicExamined, '2');
  assert.equal(item.patch.fields.pelvicSentinel, '2');
  assert.equal(item.patch.fields.paExamined, '6');
  assert.equal(item.patch.fields.paMacro, '1');
  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'nodes').status, 'synced');
});

test('ovary_ft_peritoneum + lymph_node >10 mm reconciles nodesMacro and pN1b (FIGO IIIA1(ii))', () => {
  const cs = {
    templateId: 'ovary_ft_peritoneum',
    meta: {},
    parts: [
      makePart('ovary_ft_peritoneum', 'A', { nodesExamined: '' }),
      makePart('lymph_node', 'B', { specimenName: 'Right pelvic lymph nodes', nodesTotal: '7', result: 'Metastatic carcinoma', positiveNodes: '1', largestDeposit: '15' }),
      makePart('lymph_node', 'C', { specimenName: 'Para-aortic lymph nodes', nodesTotal: '4', result: 'Metastatic carcinoma', positiveNodes: '1', largestDeposit: '6' })
    ]
  };
  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'nodes');
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.patch.fields.nodesExamined, '11');
  assert.equal(item.patch.fields.nodesMacro, '1');
  assert.equal(item.patch.fields.nodesMicro, '1');
  assert.equal(item.patch.fields.nodeDepositMm, '15');
  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'nodes').status, 'synced');
});

test('bladder_carcinoma + common iliac lymph_node reconciles commonIliacInvolved to pN3', () => {
  const cs = {
    templateId: 'bladder_carcinoma',
    options: { printPTNM: true },
    meta: {},
    parts: [
      makePart('bladder_carcinoma', 'A', { nodesExamined: '0', nodesInvolved: '0' }),
      makePart('lymph_node', 'B', { specimenName: 'Right pelvic lymph nodes', nodesTotal: '8', result: 'Negative - reactive' }),
      makePart('lymph_node', 'C', { specimenName: 'Left common iliac lymph nodes', nodesTotal: '4', result: 'Metastatic carcinoma', positiveNodes: '1', largestDeposit: '9' })
    ]
  };
  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'nodes');
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.totals.pNPreview, 'pN3');
  assert.equal(item.patch.fields.nodesExamined, '12');
  assert.equal(item.patch.fields.nodesInvolved, '1');
  assert.equal(item.patch.fields.commonIliacInvolved, '1');
  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'nodes').status, 'synced');
  assert.match(out2.synoptic, /pN3/);
});

test('larynx_carcinoma reuses H&N nodal reconciliation with schema-specific ENE wording', () => {
  const cs = {
    templateId: 'larynx_carcinoma',
    meta: {},
    parts: [
      makePart('larynx_carcinoma', 'A', { laterality: 'Left', nodesExamined: '0', nodesInvolved: '0' }),
      makePart('lymph_node', 'B', { specimenName: 'Right neck level III', nodesTotal: '9', result: 'Metastatic carcinoma', positiveNodes: '1', largestDeposit: '18', extranodal: 'Present', eneExtent: 'More than 2 mm' })
    ]
  };
  const out1 = generateCase(templates, cs);
  const item = out1.reconciliation.items.find((i) => i.kind === 'nodes');
  assert.equal(item.status, 'needs-sync');
  assert.equal(item.patch.fields.nodeLaterality, 'Contralateral');
  assert.equal(item.patch.fields.ene, 'Present, major (> 2 mm)');
  assert.equal(item.patch.fields.largestNodeMm, '18');
  Object.assign(cs.parts[0].values, item.patch.fields);
  const out2 = generateCase(templates, cs);
  assert.equal(out2.reconciliation.items.find((i) => i.kind === 'nodes').status, 'synced');
});

test('spliceEditedBlocks updates changed staging lines inside manually edited blocks and preserves custom prose', () => {
  const beforeGen = {
    diagnosis: '(A) ASCENDING COLON, right hemicolectomy\n- INVASIVE ADENOCARCINOMA, moderately differentiated\n- margins clear\n- pT3 (AJCC 8th edition)'
  };
  const afterGen = {
    diagnosis: '(A) ASCENDING COLON, right hemicolectomy\n- INVASIVE ADENOCARCINOMA, moderately differentiated\n- 1 of 3 lymph nodes involved; margins clear\n- pT3 pN1a (AJCC 8th edition), stage IIIB (if cM0)'
  };
  // User customised the tumour wording but left the margin & stage lines untouched
  const edits = {
    diagnosis: '(A) ASCENDING COLON, right hemicolectomy\n- INVASIVE ADENOCARCINOMA, poorly differentiated with mucinous features (hand-edited)\n- margins clear\n- pT3 (AJCC 8th edition)'
  };
  const res = spliceEditedBlocks(edits, beforeGen, afterGen);
  assert.deepEqual(res.updated, ['diagnosis']);
  assert.deepEqual(res.skipped, []);
  assert.match(res.edits.diagnosis, /hand-edited/);
  assert.match(res.edits.diagnosis, /pT3 pN1a/);

  // Conflict case: user already hand-rewrote the staging line -> skip safely
  const conflict = spliceEditedBlocks({ diagnosis: '(A) COLON\n- custom stage line' }, beforeGen, afterGen);
  assert.deepEqual(conflict.updated, []);
  assert.deepEqual(conflict.skipped, ['diagnosis']);
  assert.equal(conflict.edits.diagnosis, '(A) COLON\n- custom stage line');
});

test('buildAuditPrompt tags manually edited blocks and includes previously dismissed notes', () => {
  const cs = { templateId: 'colon_resection', meta: {}, parts: [makePart('colon_resection', 'A', {})] };
  const req = buildAuditPrompt({
    caseState: cs,
    parts: cs.parts,
    schemaFor: (p) => templates[p.templateId].schema,
    sections: [{ key: 'diagnosis', tag: 'DX', label: 'Diagnosis', text: '(A) COLON - custom edited dx' }],
    edited: { diagnosis: true },
    dismissedNotes: ['margins: Radial margin distance pending further levels']
  });
  assert.match(req.prompt, /\[DX \(manually edited\)\]/);
  assert.match(req.prompt, /\[PREVIOUSLY REVIEWED & DISMISSED BY CONSULTANT\]/);
  assert.match(req.prompt, /Radial margin distance pending/);
});

test('makeAuditRecord and auditChangedSections track stale sections across revisions', () => {
  const s1 = [
    { key: 'microscopy', label: 'Synoptic', text: 'Synoptic v1' },
    { key: 'diagnosis', label: 'Diagnosis', text: 'Diagnosis v1' }
  ];
  const rec = makeAuditRecord({ verdict: 'clear', summary: 'Clear', findings: [] }, s1, ['k1'], ['staging: reviewed']);
  assert.deepEqual(auditChangedSections(rec, s1), []);
  const s2 = [
    { key: 'microscopy', label: 'Synoptic', text: 'Synoptic v1' },
    { key: 'diagnosis', label: 'Diagnosis', text: 'Diagnosis v2 (updated IHC)' }
  ];
  assert.deepEqual(auditChangedSections(rec, s2), ['Diagnosis']);
});
