import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createCase, generateCase } from '../src/engine.js';
import gen from '../generators/spleen_benign.js';

const ROOT = new URL('..', import.meta.url).pathname;
const schema = JSON.parse(readFileSync(join(ROOT, 'schemas/spleen_benign.json'), 'utf8'));
const registry = { spleen_benign: { schema, generator: gen } };

test('spleen_benign: example SANT report renders macro, microscopy, diagnosis and triphasic snippet', () => {
  const cs = { schemaId: 'spleen_benign', options: { macro: true, blockKey: true }, parts: schema.example.parts };
  const out = generateCase(registry, cs);
  assert.match(out.macro, /weighing 265 g/);
  assert.match(out.microscopy, /coalescing angiomatoid nodules/i);
  assert.match(out.diagnosis, /SCLEROSING ANGIOMATOID NODULAR TRANSFORMATION \(SANT\)/);
  assert.match(out.diagnosis, /Splenic hilar lymph nodes: reactive, negative for tumour/);
  assert.equal(out.issues.length, 0);
});

test('spleen_benign: EBV-positive inflammatory FDC sarcoma checks EBER and FDC markers', () => {
  const cs = createCase(schema);
  cs.parts[0].values.dx = 'EBV-positive inflammatory follicular dendritic cell sarcoma';
  cs.parts[0].values.eber = 'Not performed';
  cs.parts[0].values.ihcDone = [];
  const out = generateCase(registry, cs);
  assert.ok(out.issues.some((i) => i.field === 'eber' && i.level === 'warn'));
  assert.ok(out.issues.some((i) => i.field === 'ihcDone' && i.level === 'warn'));

  cs.parts[0].values.eber = 'Positive in neoplastic spindle cells';
  cs.parts[0].values.ihcDone = ['CD21', 'CD23'];
  const clean = generateCase(registry, cs);
  assert.equal(clean.issues.length, 0);
  assert.match(clean.diagnosis, /EBV-POSITIVE INFLAMMATORY FOLLICULAR DENDRITIC CELL SARCOMA/);
});

test('spleen_benign: splenic angiosarcoma warns when no vascular marker recorded', () => {
  const cs = createCase(schema);
  cs.parts[0].values.dx = 'Splenic angiosarcoma';
  const out = generateCase(registry, cs);
  assert.ok(out.issues.some((i) => i.field === 'ihcDone' && i.level === 'warn'));
  assert.match(out.diagnosis, /PRIMARY SPLENIC ANGIOSARCOMA/);
});

test('spleen_benign: every reference gallery image exists on disk with credit, license and url', () => {
  const dxField = schema.fields.find((f) => f.id === 'dx');
  assert.ok(dxField?.reference?.groups?.length >= 5);
  let count = 0;
  for (const g of dxField.reference.groups) {
    for (const im of g.images || []) {
      count++;
      assert.ok(existsSync(join(ROOT, im.src)), `missing image: ${im.src}`);
      assert.ok(im.credit && im.license && im.url, `incomplete attribution for ${im.src}`);
    }
  }
  assert.ok(count >= 10, `expected >= 10 reference images, got ${count}`);
});

test('spleen_benign: neutral defaults keep untouched traumatic rupture output clean with zero issues', () => {
  const cs = createCase(schema);
  assert.equal(cs.parts[0].values.vascularLesion, 'None');
  assert.deepEqual(cs.parts[0].values.parenchymalFeatures, []);
  assert.equal(cs.parts[0].values.incidentalMalignancy, 'None');
  const out = generateCase(registry, cs);
  assert.match(out.microscopy, /capsular disruption.*No underlying neoplasm is identified\./);
  assert.match(out.diagnosis, /SPLENIC RUPTURE \/ LACERATION with HAEMORRHAGE/);
  assert.equal(out.issues.length, 0);
});

test('spleen_benign: vascularLesion renders rich WHO 5th microscopy, diagnosis clause, deduplication and IHC info check', () => {
  const cases = [
    ['Littoral cell angioma', /anastomosing, blood-filled vascular channels.*haemophagocytosis/i, /LITTORAL CELL ANGIOMA/, true],
    ['Sclerosing angiomatoid nodular transformation (SANT)', /coalescing angiomatoid nodules.*fibrosclerotic/i, /SCLEROSING ANGIOMATOID NODULAR TRANSFORMATION \(SANT\)/, true],
    ['Splenic hamartoma (splenoma)', /disorganised red pulp elements.*splenic hamartoma \(splenoma\)/i, /SPLENIC HAMARTOMA \(SPLENOMA\)/, false],
    ['Haemangioma / lymphangioma', /dilated, thin-walled channels.*haemangioma \/ lymphangioma/i, /BENIGN SPLENIC VASCULAR LESION \(HAEMANGIOMA \/ LYMPHANGIOMA\)/, false]
  ];
  for (const [opt, microRe, dxRe, expectIhcInfo] of cases) {
    const cs = createCase(schema);
    cs.parts[0].values.dx = 'Unremarkable spleen (incidental / staging)';
    cs.parts[0].values.vascularLesion = opt;
    const out = generateCase(registry, cs);
    assert.match(out.microscopy, microRe, opt);
    assert.doesNotMatch(out.microscopy, /No neoplasm is seen\./, opt);
    assert.match(out.diagnosis, dxRe, opt);
    if (expectIhcInfo) {
      assert.ok(out.issues.some((i) => i.field === 'ihcDone' && i.level === 'info' && /CD8.*CD31.*CD34|CD34.*CD31.*CD8/i.test(i.message)), opt);
    }
  }

  // Deduplication: selecting same entity in dx and vascularLesion should not duplicate diagnosis lines
  const dup = createCase(schema);
  dup.parts[0].values.dx = 'Littoral cell angioma';
  dup.parts[0].values.vascularLesion = 'Littoral cell angioma';
  const dupOut = generateCase(registry, dup);
  assert.equal((dupOut.diagnosis.match(/LITTORAL CELL ANGIOMA/g) || []).length, 1);
  assert.ok(dupOut.issues.some((i) => i.field === 'ihcDone' && i.level === 'info' && /CD68/.test(i.message)));
});

test('spleen_benign: parenchymalFeatures render microscopy prose, deduplicate backgroundFeatures and flag necrotising granulomas', () => {
  const cs = createCase(schema);
  cs.parts[0].values.dx = 'Congestive splenomegaly';
  cs.parts[0].values.backgroundFeatures = ['Red pulp congestion', 'Gamna-Gandy bodies', 'Extramedullary haematopoiesis', 'Haemosiderosis'];
  cs.parts[0].values.parenchymalFeatures = [
    'Extramedullary haematopoiesis',
    'Non-necrotising epithelioid granulomas',
    'Necrotising granulomas (ZN / GMS performed)',
    'Foamy / storage-type histiocytes (Gaucher-like / sea-blue)',
    'Gamna-Gandy bodies (siderotic nodules)',
    'Haemophagocytosis',
    'Extensive red pulp congestion (ITP / haemolytic anaemia pattern)'
  ];
  const out = generateCase(registry, cs);
  assert.match(out.microscopy, /trilineage extramedullary haematopoiesis/i);
  assert.match(out.microscopy, /Non-necrotising epithelioid granulomas/i);
  assert.match(out.microscopy, /Necrotising epithelioid granulomas.*ZN and GMS/i);
  assert.match(out.microscopy, /Gaucher-like \/ sea-blue histiocytes/i);
  assert.match(out.microscopy, /Gamna-Gandy bodies \(siderotic nodules/i);
  assert.match(out.microscopy, /haemophagocytosis/i);
  assert.match(out.microscopy, /immune thrombocytopenia \/ haemolytic anaemia pattern/i);
  assert.match(out.microscopy, /The background splenic parenchyma shows haemosiderin deposition\./);
  assert.ok(out.issues.some((i) => i.field === 'parenchymalFeatures' && i.level === 'info' && /ZN.*GMS/i.test(i.message)));
});

test('spleen_benign: incidentalMalignancy renders microscopy, diagnosis and clinical work-up warnings', () => {
  const lymph = createCase(schema);
  lymph.parts[0].values.incidentalMalignancy = 'Suspected splenic lymphoma / lymphoproliferative disorder (see comment)';
  const lymphOut = generateCase(registry, lymph);
  assert.match(lymphOut.microscopy, /atypical lymphoid infiltrate.*suspicious for splenic lymphoma/i);
  assert.doesNotMatch(lymphOut.microscopy, /No underlying neoplasm is identified\./);
  assert.match(lymphOut.diagnosis, /SUSPECTED SPLENIC LYMPHOMA \/ LYMPHOPROLIFERATIVE DISORDER \(see comment\)/);
  assert.ok(lymphOut.issues.some((i) => i.field === 'incidentalMalignancy' && i.level === 'warn' && /spleen_lymphoma/.test(i.message) && /flow|clonality/i.test(i.message)));

  const met = createCase(schema);
  met.parts[0].values.incidentalMalignancy = 'Metastatic carcinoma (see comment)';
  const metOut = generateCase(registry, met);
  assert.match(metOut.microscopy, /Deposits of metastatic carcinoma/i);
  assert.match(metOut.diagnosis, /METASTATIC CARCINOMA \(see comment\)/);
  assert.ok(metOut.issues.some((i) => i.field === 'incidentalMalignancy' && i.level === 'warn' && /communication/i.test(i.message) && /cytokeratin/i.test(i.message)));

  const angio = createCase(schema);
  angio.parts[0].values.incidentalMalignancy = 'Angiosarcoma (see comment)';
  const angioOut = generateCase(registry, angio);
  assert.match(angioOut.microscopy, /malignant vasoformative neoplasm.*angiosarcoma/i);
  assert.match(angioOut.diagnosis, /ANGIOSARCOMA \(see comment\)/);
  assert.ok(angioOut.issues.some((i) => i.field === 'incidentalMalignancy' && i.level === 'warn' && /communication/i.test(i.message) && /CD31.*ERG/i.test(i.message)));
  assert.ok(gen.flags(angio.parts).includes('angiosarcoma'));
});

test('spleen_benign: spontaneous / atraumatic rupture triggers EBV / malaria / haematologic malignancy check', () => {
  const spont = createCase(schema);
  spont.parts[0].values.dx = 'Spontaneous / atraumatic rupture';
  spont.parts[0].values.capsule = 'Lacerated / ruptured with adherent blood clot';
  const spontOut = generateCase(registry, spont);
  assert.match(spontOut.diagnosis, /SPLENIC RUPTURE \(SPONTANEOUS \/ ATRAUMATIC\)/);
  assert.ok(spontOut.issues.some((i) => i.level === 'info' && /EBV.*malaria.*haematologic malignancy/i.test(i.message)));

  // Ruptured capsule with non-traumatic dx also triggers the spontaneous rupture info check
  const nonTraumaRupture = createCase(schema);
  nonTraumaRupture.parts[0].values.dx = 'Congestive splenomegaly';
  nonTraumaRupture.parts[0].values.capsule = 'Lacerated / ruptured with adherent blood clot';
  const ntOut = generateCase(registry, nonTraumaRupture);
  assert.ok(ntOut.issues.some((i) => i.field === 'capsule' && i.level === 'info' && /EBV.*malaria.*haematologic malignancy/i.test(i.message)));

  // Traumatic rupture with ruptured capsule does NOT trigger the spontaneous rupture check
  const trauma = createCase(schema);
  trauma.parts[0].values.dx = 'Traumatic rupture / laceration';
  trauma.parts[0].values.capsule = 'Lacerated / ruptured with adherent blood clot';
  const traumaOut = generateCase(registry, trauma);
  assert.equal(traumaOut.issues.length, 0);
});
