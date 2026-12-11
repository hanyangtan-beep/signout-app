import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createCase, generateCase, isVisible } from '../src/engine.js';
import gen from '../generators/heart_explant.js';

const ROOT = new URL('..', import.meta.url).pathname;
const schema = JSON.parse(readFileSync(join(ROOT, 'schemas/heart_explant.json'), 'utf8'));
const registry = { heart_explant: { schema, generator: gen } };

test('heart_explant: example HCM report renders cleanly with zero issues', () => {
  const cs = { schemaId: 'heart_explant', options: { macro: true, blockKey: true }, parts: schema.example.parts };
  const out = generateCase(registry, cs);
  assert.match(out.macro, /weighing 620 g/);
  assert.match(out.microscopy, /myofibre disarray/i);
  assert.doesNotMatch(out.microscopy, />10%/);
  assert.match(out.diagnosis, /HYPERTROPHIC CARDIOMYOPATHY \(HCM\)/);
  assert.equal(out.issues.length, 0);
});

test('heart_explant: cardiac amyloidosis warns without Congo red; allograft AMR warns without C4d', () => {
  const cs = createCase(schema);
  cs.parts[0].values.nativeDx = 'Cardiac amyloidosis (restrictive cardiomyopathy)';
  cs.parts[0].values.congoRed = 'Not performed';
  assert.ok(generateCase(registry, cs).issues.some((i) => i.field === 'congoRed' && i.level === 'warn'));

  cs.parts[0].values.context = 'Failed cardiac allograft (re-transplant)';
  cs.parts[0].values.allograftDx = 'Antibody-mediated rejection (ISHLT pAMR)';
  cs.parts[0].values.c4dHeart = 'Not performed';
  assert.ok(generateCase(registry, cs).issues.some((i) => i.field === 'c4dHeart' && i.level === 'warn'));
});

test('heart_explant: giant cell myocarditis warns URGENT clinical communication; eosinophilic and sarcoid emit recurrence info', () => {
  const gcm = createCase(schema);
  gcm.parts[0].values.nativeDx = 'Dilated cardiomyopathy (DCM)';
  gcm.parts[0].values.explantInfiltrate = 'Giant cell myocarditis';
  const gcmOut = generateCase(registry, gcm);
  assert.match(gcmOut.microscopy, /multinucleated giant cells and myocyte necrosis/i);
  assert.match(gcmOut.diagnosis, /Giant cell myocarditis/);
  assert.ok(gcmOut.issues.some((i) => i.level === 'warn' && i.field === 'explantInfiltrate' && /URGENT/i.test(i.message) && /recurrence/i.test(i.message)));

  const eos = createCase(schema);
  eos.parts[0].values.nativeDx = 'Dilated cardiomyopathy (DCM)';
  eos.parts[0].values.explantInfiltrate = 'Eosinophilic myocarditis';
  const eosOut = generateCase(registry, eos);
  assert.match(eosOut.microscopy, /eosinophil-rich inflammatory infiltrate/i);
  assert.match(eosOut.diagnosis, /Eosinophilic myocarditis/);
  assert.ok(eosOut.issues.some((i) => i.level === 'info' && i.field === 'explantInfiltrate' && /recurrence/i.test(i.message)));

  const sarc = createCase(schema);
  sarc.parts[0].values.nativeDx = 'Cardiac sarcoidosis';
  const sarcOut = generateCase(registry, sarc);
  assert.ok(sarcOut.issues.some((i) => i.level === 'info' && i.field === 'specialStains' && /Ziehl-Neelsen/i.test(i.message)));
  assert.ok(sarcOut.issues.some((i) => i.level === 'info' && i.field === 'nativeDx' && /systemic disease/i.test(i.message)));
});

test('heart_explant: amyloid pending subtyping emits info Check and clears once typed; amyloidType progressive disclosure works', () => {
  const amyloidField = schema.fields.find((f) => f.id === 'amyloidType');
  const cs = createCase(schema);
  assert.equal(isVisible(amyloidField, cs.parts[0].values), false);

  cs.parts[0].values.myocardialFeatures = ['Extracellular eosinophilic amyloid deposits', 'Mural thrombus'];
  assert.equal(isVisible(amyloidField, cs.parts[0].values), true);
  cs.parts[0].values.congoRed = 'Positive with apple-green birefringence under polarised light';
  cs.parts[0].values.amyloidType = 'Pending typing (IHC / mass spectrometry)';
  const pendingOut = generateCase(registry, cs);
  assert.match(pendingOut.microscopy, /mural thrombus/i);
  assert.ok(pendingOut.issues.some((i) => i.level === 'info' && i.field === 'amyloidType' && /subtyping/i.test(i.message)));

  cs.parts[0].values.amyloidType = 'ATTR (transthyretin)';
  const typedOut = generateCase(registry, cs);
  assert.equal(typedOut.issues.some((i) => i.field === 'amyloidType'), false);
  assert.match(typedOut.diagnosis, /ATTR \(transthyretin\)/);
});

test('heart_explant: legacy case payload without new fields generates cleanly', () => {
  const legacyValues = { ...schema.example.parts[0].values };
  delete legacyValues.explantInfiltrate;
  const out = generateCase(registry, {
    schemaId: 'heart_explant',
    options: { macro: true, blockKey: true },
    parts: [{ label: 'A', values: legacyValues }]
  });
  assert.match(out.diagnosis, /HYPERTROPHIC CARDIOMYOPATHY \(HCM\)/);
  assert.equal(out.issues.length, 0);
});

test('heart_explant: every reference gallery image exists on disk with credit, license and url', () => {
  const dxField = schema.fields.find((f) => f.id === 'nativeDx');
  let count = 0;
  for (const g of dxField.reference.groups) {
    for (const im of g.images || []) {
      count++;
      assert.ok(existsSync(join(ROOT, im.src)), `missing image: ${im.src}`);
      assert.ok(im.credit && im.license && im.url, `incomplete attribution for ${im.src}`);
    }
  }
  assert.ok(count >= 4);
});
