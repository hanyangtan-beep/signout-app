import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createCase, generateCase } from '../src/engine.js';
import gen from '../generators/kidney_explant.js';

const ROOT = new URL('..', import.meta.url).pathname;
const schema = JSON.parse(readFileSync(join(ROOT, 'schemas/kidney_explant.json'), 'utf8'));
const registry = { kidney_explant: { schema, generator: gen } };

test('kidney_explant: example ADPKD report renders cleanly with zero issues', () => {
  const cs = { schemaId: 'kidney_explant', options: { macro: true, blockKey: true }, parts: schema.example.parts };
  const out = generateCase(registry, cs);
  assert.match(out.macro, /weighing 2150 g/);
  assert.match(out.microscopy, /numerous cysts of variable size/i);
  assert.match(out.diagnosis, /AUTOSOMAL DOMINANT POLYCYSTIC KIDNEY DISEASE \(ADPKD\)/);
  assert.equal(out.issues.length, 0);
});

test('kidney_explant: failed renal allograft ABMR checks C4d and BKV checks SV40', () => {
  const cs = createCase(schema);
  cs.parts[0].values.context = 'Failed renal allograft';
  cs.parts[0].values.allograftDx = 'Chronic active antibody-mediated rejection';
  cs.parts[0].values.c4d = 'Not performed';
  const out = generateCase(registry, cs);
  assert.ok(out.issues.some((i) => i.field === 'c4d' && i.level === 'warn'));

  cs.parts[0].values.allograftDx = 'BK polyomavirus nephropathy';
  cs.parts[0].values.sv40 = 'Not performed';
  const outBk = generateCase(registry, cs);
  assert.ok(outBk.issues.some((i) => i.field === 'sv40' && i.level === 'warn'));
});

test('kidney_explant: every reference gallery image exists on disk with credit, license and url', () => {
  const refs = schema.fields.filter((f) => f.reference);
  assert.ok(refs.length >= 2);
  let count = 0;
  for (const f of refs) {
    for (const g of f.reference.groups) {
      for (const im of g.images || []) {
        count++;
        assert.ok(existsSync(join(ROOT, im.src)), `missing image: ${im.src}`);
        assert.ok(im.credit && im.license && im.url, `incomplete attribution for ${im.src}`);
      }
    }
  }
  assert.ok(count >= 5);
});

test('kidney_explant: legacy payload without new fields matches neutral defaults byte-for-byte', () => {
  const legacyValues = { ...schema.example.parts[0].values };
  delete legacyValues.allograftFeatures;
  delete legacyValues.incidentalNeoplasia;
  const legacyOut = generateCase(registry, {
    schemaId: 'kidney_explant',
    options: { macro: true, blockKey: true },
    parts: [{ label: 'A', values: legacyValues }]
  });
  const defaultOut = generateCase(registry, {
    schemaId: 'kidney_explant',
    options: { macro: true, blockKey: true },
    parts: schema.example.parts
  });
  assert.equal(legacyOut.macro, defaultOut.macro);
  assert.equal(legacyOut.microscopy, defaultOut.microscopy);
  assert.equal(legacyOut.diagnosis, defaultOut.diagnosis);
  assert.deepEqual(legacyOut.issues, defaultOut.issues);
});

test('kidney_explant: allograftFeatures render prose, diagnosis lines, and SV40 polyomavirus info check', () => {
  const cs = createCase(schema);
  cs.parts[0].values.context = 'Failed renal allograft';
  cs.parts[0].values.allograftDx = 'Chronic active T-cell-mediated rejection';
  cs.parts[0].values.allograftFeatures = [
    'Chronic active T-cell-mediated rejection (chronic allograft arteriopathy / tubulitis)',
    'C4d positive in peritubular capillaries',
    'Polyomavirus nephropathy (SV40 positive)',
    'Thrombotic microangiopathy',
    'Calcineurin inhibitor nephrotoxicity (isometric tubular vacuolation / nodular arteriolar hyalinosis)',
    'Renal vein or artery thrombosis with cortical infarction'
  ];
  const out = generateCase(registry, cs);
  assert.match(out.microscopy, /chronic allograft arteriopathy and tubulitis/);
  assert.match(out.microscopy, /C4d positivity in peritubular capillaries/);
  assert.match(out.microscopy, /SV40 positivity, in keeping with polyomavirus nephropathy/);
  assert.match(out.microscopy, /thrombotic microangiopathy/);
  assert.match(out.microscopy, /isometric tubular vacuolation and nodular arteriolar hyalinosis/);
  assert.match(out.microscopy, /coagulative cortical infarction/);
  assert.match(out.diagnosis, /Peritubular capillary C4d positive/);
  assert.match(out.diagnosis, /Polyomavirus nephropathy \(SV40 positive\)/);
  assert.ok(out.issues.some((i) => i.level === 'info' && i.field === 'allograftFeatures' && /viral load monitoring/i.test(i.message)));
  assert.doesNotMatch(out.microscopy, /viral load|immunosuppression review/i);
});

test('kidney_explant: incidentalNeoplasia RCC, papillary adenoma, and PTLD render prose, diagnosis, and Checks', () => {
  const rccTypes = [
    'Clear cell renal cell carcinoma',
    'Papillary renal cell carcinoma',
    'Acquired cystic disease-associated renal cell carcinoma'
  ];
  for (const rcc of rccTypes) {
    const cs = createCase(schema);
    cs.parts[0].values.incidentalNeoplasia = rcc;
    const out = generateCase(registry, cs);
    assert.match(out.microscopy, new RegExp(rcc, 'i'));
    assert.doesNotMatch(out.microscopy, /No renal cell carcinoma or other malignancy is identified/);
    assert.match(out.diagnosis, new RegExp(`Incidental ${rcc}`, 'i'));
    assert.doesNotMatch(out.diagnosis, /No malignancy identified/);
    assert.ok(out.issues.some((i) => i.level === 'warn' && i.field === 'incidentalNeoplasia' && /kidney_carcinoma/.test(i.message) && /notify/i.test(i.message)));
    assert.doesNotMatch(out.microscopy, /kidney_carcinoma/);
    assert.ok(gen.flags(cs.parts).includes('incidentalRccSynoptic'));
  }

  const csAd = createCase(schema);
  csAd.parts[0].values.incidentalNeoplasia = 'Papillary adenoma';
  const outAd = generateCase(registry, csAd);
  assert.match(outAd.microscopy, /incidental papillary adenoma/i);
  assert.match(outAd.microscopy, /No renal cell carcinoma or other malignancy is identified/);
  assert.match(outAd.diagnosis, /Incidental papillary adenoma/);
  assert.match(outAd.diagnosis, /No malignancy identified/);
  assert.equal(outAd.issues.length, 0);

  const csPtld = createCase(schema);
  csPtld.parts[0].values.context = 'Failed renal allograft';
  csPtld.parts[0].values.incidentalNeoplasia = 'Post-transplant lymphoproliferative disorder (PTLD)';
  const outPtld = generateCase(registry, csPtld);
  assert.match(outPtld.microscopy, /post-transplant lymphoproliferative disorder \(PTLD\)/i);
  assert.match(outPtld.diagnosis, /Incidental post-transplant lymphoproliferative disorder \(PTLD\)/);
  assert.doesNotMatch(outPtld.diagnosis, /No malignancy identified/);
  assert.ok(outPtld.issues.some((i) => i.level === 'warn' && i.field === 'incidentalNeoplasia' && /EBER ISH/.test(i.message) && /immunophenotyping/i.test(i.message)));
  assert.doesNotMatch(outPtld.microscopy, /EBER ISH/);
});
