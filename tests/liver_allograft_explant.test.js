import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createCase, generateCase } from '../src/engine.js';
import gen from '../generators/liver_allograft_explant.js';

const ROOT = new URL('..', import.meta.url).pathname;
const schema = JSON.parse(readFileSync(join(ROOT, 'schemas/liver_allograft_explant.json'), 'utf8'));
const registry = { liver_allograft_explant: { schema, generator: gen } };

test('liver_allograft_explant: example chronic rejection report renders cleanly with zero issues', () => {
  const cs = { schemaId: 'liver_allograft_explant', options: { macro: true, blockKey: true }, parts: schema.example.parts };
  const out = generateCase(registry, cs);
  assert.match(out.macro, /weighing 1280 g/);
  assert.match(out.microscopy, /Banff rejection activity index \(RAI\): 2\/9/);
  assert.match(out.diagnosis, /CHRONIC \(DUCTOPENIC\) ALLOGRAFT REJECTION/);
  assert.equal(out.issues.length, 0);
});

test('liver_allograft_explant: AMR warns without C4d; acute TCMR warns if RAI is 0/9', () => {
  const cs = createCase(schema);
  cs.parts[0].values.dx = 'Antibody-mediated rejection (acute or chronic AMR)';
  cs.parts[0].values.c4dLiver = 'Not performed';
  assert.ok(generateCase(registry, cs).issues.some((i) => i.field === 'c4dLiver' && i.level === 'warn'));

  cs.parts[0].values.dx = 'Acute / late-onset T-cell-mediated rejection (TCMR)';
  cs.parts[0].values.raiPortal = '0';
  cs.parts[0].values.raiBileDuct = '0';
  cs.parts[0].values.raiVenous = '0';
  assert.ok(generateCase(registry, cs).issues.some((i) => i.field === 'raiPortal' && i.level === 'warn'));
});

test('liver_allograft_explant: every reference gallery image exists on disk with credit, license and url', () => {
  const dxField = schema.fields.find((f) => f.id === 'dx');
  let count = 0;
  for (const g of dxField.reference.groups) {
    for (const im of g.images || []) {
      count++;
      assert.ok(existsSync(join(ROOT, im.src)), `missing image: ${im.src}`);
      assert.ok(im.credit && im.license && im.url, `incomplete attribution for ${im.src}`);
    }
  }
  assert.ok(count >= 6);
});

test('liver_allograft_explant: legacy payload without new fields matches neutral defaults byte-for-byte', () => {
  const legacyValues = { ...schema.example.parts[0].values };
  delete legacyValues.allograftFeatures;
  delete legacyValues.incidentalNeoplasia;
  const legacyOut = generateCase(registry, {
    schemaId: 'liver_allograft_explant',
    options: { macro: true, blockKey: true },
    parts: [{ label: 'A', values: legacyValues }]
  });
  const defaultOut = generateCase(registry, {
    schemaId: 'liver_allograft_explant',
    options: { macro: true, blockKey: true },
    parts: schema.example.parts
  });
  assert.equal(legacyOut.macro, defaultOut.macro);
  assert.equal(legacyOut.microscopy, defaultOut.microscopy);
  assert.equal(legacyOut.diagnosis, defaultOut.diagnosis);
  assert.deepEqual(legacyOut.issues, defaultOut.issues);
});

test('liver_allograft_explant: allograftFeatures render prose, diagnosis lines, and HAT vascular imaging info check', () => {
  const cs = createCase(schema);
  cs.parts[0].values.dx = 'Hepatic artery thrombosis / ischaemic cholangiopathy';
  cs.parts[0].values.allograftFeatures = [
    'Chronic rejection — ductopenia (bile duct loss)',
    'Chronic rejection — foam cell obliterative arteriopathy',
    'Acute T-cell-mediated rejection (portal inflammation, bile duct injury, venulitis)',
    'Hepatic artery thrombosis with ischaemic cholangiopathy / biliary necrosis',
    'Portal vein thrombosis',
    'Central perivenulitis / veno-occlusive change',
    'Recurrent primary liver disease (cirrhosis / steatohepatitis / autoimmune / biliary)'
  ];
  const out = generateCase(registry, cs);
  assert.match(out.microscopy, /ductopenia/i);
  assert.match(out.microscopy, /foam cell obliterative arteriopathy/i);
  assert.match(out.microscopy, /acute T-cell-mediated rejection/i);
  assert.match(out.microscopy, /ischaemic cholangiopathy and biliary epithelial necrosis/i);
  assert.match(out.microscopy, /Portal vein thrombosis/);
  assert.match(out.microscopy, /Central perivenulitis/);
  assert.match(out.microscopy, /recurrent primary liver disease/i);
  assert.match(out.diagnosis, /Hepatic artery thrombosis with ischaemic cholangiopathy/);
  assert.match(out.diagnosis, /Portal vein thrombosis/);
  assert.ok(out.issues.some((i) => i.level === 'info' && i.field === 'allograftFeatures' && /vascular imaging/i.test(i.message) && /anastomotic patency/i.test(i.message)));
  assert.doesNotMatch(out.microscopy, /anastomotic patency|vascular imaging/i);
  assert.ok(gen.flags(cs.parts).includes('hat'));
});

test('liver_allograft_explant: incidental HCC, cholangiocarcinoma, and PTLD render prose, diagnosis, and Checks', () => {
  const csHcc = createCase(schema);
  csHcc.parts[0].values.dx = 'Recurrent primary liver disease';
  csHcc.parts[0].values.incidentalNeoplasia = 'Hepatocellular carcinoma (recurrent / de novo)';
  const outHcc = generateCase(registry, csHcc);
  assert.match(outHcc.microscopy, /incidental hepatocellular carcinoma/i);
  assert.match(outHcc.diagnosis, /Incidental hepatocellular carcinoma \(recurrent \/ de novo\)/);
  assert.ok(outHcc.issues.some((i) => i.level === 'warn' && i.field === 'incidentalNeoplasia' && /\(hcc\)/.test(i.message) && /transplant oncology/i.test(i.message)));
  assert.doesNotMatch(outHcc.microscopy, /\(hcc\)|transplant oncology/i);

  const csIcc = createCase(schema);
  csIcc.parts[0].values.dx = 'Recurrent primary liver disease';
  csIcc.parts[0].values.incidentalNeoplasia = 'Intrahepatic cholangiocarcinoma';
  const outIcc = generateCase(registry, csIcc);
  assert.match(outIcc.microscopy, /incidental intrahepatic cholangiocarcinoma/i);
  assert.match(outIcc.diagnosis, /Incidental intrahepatic cholangiocarcinoma/);
  assert.ok(outIcc.issues.some((i) => i.level === 'warn' && i.field === 'incidentalNeoplasia' && /intrahepatic_cholangiocarcinoma/.test(i.message) && /transplant oncology/i.test(i.message)));
  assert.doesNotMatch(outIcc.microscopy, /intrahepatic_cholangiocarcinoma/);

  const csPtld = createCase(schema);
  csPtld.parts[0].values.dx = 'Recurrent primary liver disease';
  csPtld.parts[0].values.incidentalNeoplasia = 'Post-transplant lymphoproliferative disorder (PTLD)';
  const outPtld = generateCase(registry, csPtld);
  assert.match(outPtld.microscopy, /post-transplant lymphoproliferative disorder \(PTLD\)/i);
  assert.match(outPtld.diagnosis, /Incidental post-transplant lymphoproliferative disorder \(PTLD\)/);
  assert.ok(outPtld.issues.some((i) => i.level === 'warn' && i.field === 'incidentalNeoplasia' && /EBER ISH/.test(i.message) && /immunophenotyping/i.test(i.message)));
  assert.doesNotMatch(outPtld.microscopy, /EBER ISH/);
});
