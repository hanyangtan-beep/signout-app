import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { generate, createCase } from '../src/engine.js';
import { parseIntake, presetValues } from '../src/intake.js';
import frozen from '../generators/frozen.js';

const schema = JSON.parse(fs.readFileSync(new URL('../schemas/frozen_section.json', import.meta.url), 'utf8'));

function runParts(partsList) {
  const c = createCase(schema, partsList.length);
  partsList.forEach((vals, i) => Object.assign(c.parts[i].values, vals));
  return generate(schema, frozen, c);
}

test('frozen PD scenario (b): CBD ring en face with denuded epithelium', () => {
  const out = runParts([{
    specimenName: 'Common bile duct margin',
    scenario: 'Pancreatic / bile duct margin',
    pdSite: 'Common bile duct',
    pdForm: 'Ring',
    pdEnFace: true,
    pdEpithelium: 'Denuded',
    pdResult: 'Denuded epithelium (cannot assess)',
    pieces: '1',
    tissueDesc: 'tan coloured tissue',
    size: '0.8 x 0.4 x 0.2 cm',
    handling: 'All embedded',
    blocks: '1',
  }]);
  assert.match(out.macro, /Submitted as a ring and embedded en face\./);
  assert.match(out.intraop, /Epithelium is denuded at the common bile duct margin; cannot assess for dysplasia or carcinoma\./);
  assert.match(out.microscopy, /bile duct wall with denuded surface epithelium\./);
  assert.doesNotMatch(out.microscopy, /no evidence of dysplasia or malignancy/i);
  assert.match(out.diagnosis, /EPITHELIUM DENUDED; CANNOT ASSESS MARGIN/);
});

test('frozen PD scenario (b): biliary BilIN-3 vs pancreatic PanIN-3 and denuded warning', () => {
  const outBile = runParts([{
    specimenName: 'Common hepatic duct margin',
    scenario: 'Pancreatic / bile duct margin',
    pdSite: 'Common hepatic duct',
    pdResult: 'High-grade dysplasia only',
  }]);
  assert.match(outBile.microscopy, /biliary epithelium with high-grade dysplasia \(BilIN-3\)/);

  const checks = frozen.validate({
    label: 'A',
    values: {
      scenario: 'Pancreatic / bile duct margin',
      pdSite: 'Common bile duct',
      pdEpithelium: 'Denuded',
      pdResult: 'Negative',
    }
  });
  assert.ok(checks.some((w) => w.level === 'warn' && /denuded/i.test(w.message)));
});

test('frozen PD scenario (b): stent atypia and peribiliary glands snippets exist', () => {
  const ids = (schema.snippets || []).map((s) => s.id);
  assert.ok(ids.includes('pd_stent_atypia'));
  assert.ok(ids.includes('pd_peribiliary_glands'));
});

test('frozen PD distal pancreatectomy transection margin: prose, summary, pairTemplate and checks', () => {
  const siteOpt = 'Pancreatic transection (distal pancreatectomy)';
  const pdOpts = schema.fields.find((f) => f.id === 'pdSite').options;
  assert.equal(pdOpts[0], 'Pancreatic neck (transection)');
  assert.equal(pdOpts[1], siteOpt);
  assert.deepEqual(frozen.PD_SITES[siteOpt], {
    noun: 'pancreatic transection margin',
    field: 'proxPancMargin',
    mm: 'proxPancMarginMm',
    procedure: 'Distal pancreatectomy',
  });

  // Blank specimenName falls back cleanly to QMH house margin head.
  const neg = runParts([{
    specimenName: '',
    scenario: 'Pancreatic / bile duct margin',
    pdSite: siteOpt,
    pdResult: 'Negative',
    pdForm: 'Shave',
    pdEnFace: true,
    size: '1.2 x 0.5 x 0.3 cm',
  }]);
  assert.equal(neg.specimens, 'Frozen section: Pancreatic transection margin');
  assert.match(neg.macro, /Submitted as a shave and embedded en face\./);
  assert.match(neg.intraop, /No carcinoma or dysplasia at the pancreatic transection margin\./);
  assert.match(neg.microscopy, /pancreatic parenchyma and ducts lined by bland cuboidal epithelium\. There is no evidence of dysplasia or malignancy\./);
  assert.equal(neg.diagnosis, 'PANCREATIC TRANSECTION MARGIN, frozen section - NO EVIDENCE OF MALIGNANCY');

  const close = runParts([{
    specimenName: 'Pancreatic transection margin',
    scenario: 'Pancreatic / bile duct margin',
    pdSite: siteOpt,
    pdResult: 'Carcinoma close to margin',
    pdDistanceMm: '0.8',
  }]);
  assert.match(close.intraop, /No carcinoma at the pancreatic transection margin; carcinoma approaches to within 0\.8 mm\./);
  assert.match(close.diagnosis, /NO EVIDENCE OF MALIGNANCY; carcinoma within 0\.8 mm of the pancreatic transection margin/);
  assert.ok(close.issues.some((i) => i.level === 'warn' && /Pancreatic transection margin clearance of 0\.8 mm/.test(i.message)));

  const inv = runParts([{
    specimenName: 'Pancreatic transection margin',
    scenario: 'Pancreatic / bile duct margin',
    pdSite: siteOpt,
    pdResult: 'Carcinoma present at margin',
  }]);
  assert.match(inv.intraop, /Carcinoma present at the pancreatic transection margin\./);
  assert.match(inv.diagnosis, /PANCREATIC TRANSECTION MARGIN, frozen section - INVOLVED BY CARCINOMA/);

  const hgd = runParts([{
    specimenName: 'Pancreatic transection margin',
    scenario: 'Pancreatic / bile duct margin',
    pdSite: siteOpt,
    pdResult: 'High-grade dysplasia only',
  }]);
  assert.match(hgd.intraop, /High-grade dysplasia at the pancreatic transection margin; no invasive carcinoma\./);
  assert.match(hgd.microscopy, /ductal epithelium with high-grade dysplasia \(PanIN-3\)\. There is no evidence of invasive carcinoma\./);

  const noEp = frozen.validate({
    label: 'A',
    values: { scenario: 'Pancreatic / bile duct margin', pdSite: siteOpt, pdResult: 'No epithelium identified' },
  });
  assert.ok(noEp.some((i) => i.level === 'info' && /No ductal epithelium/.test(i.message)));

  // marginSummary and pairTemplate.
  const base = { scenario: 'Pancreatic / bile duct margin', pdSite: siteOpt, pdOrigin: 'Ampullary', pdResult: 'Negative', pdDistanceMm: '9' };
  assert.deepEqual(frozen.marginSummary(base), {
    site: siteOpt,
    field: 'proxPancMargin',
    mmField: 'proxPancMarginMm',
    result: 'Negative',
    distanceMm: 9,
    origin: 'Ampullary',
    involved: false,
    procedure: 'Distal pancreatectomy',
  });
  assert.equal(frozen.pairTemplate(base), 'pancreas_carcinoma', 'distal transection never pairs with ampulla_carcinoma');
  assert.equal(frozen.pairTemplate({ scenario: 'Pancreatic / bile duct margin', specimenName: 'Distal pancreatectomy, pancreatic margin', pdSite: 'Pancreatic neck (transection)', pdOrigin: 'Ampullary' }), 'pancreas_carcinoma');
});

test('frozen PD intake match.fill: presets pdSite for distal pancreatectomy and Whipple / biliary margins', () => {
  const read = (line, history = '') => presetValues(schema, parseIntake(line).parts[0], { history });

  assert.equal(read('Pancreatic transection margin, frozen section', 'Distal pancreatectomy for pancreatic tail carcinoma').pdSite, 'Pancreatic transection (distal pancreatectomy)');
  assert.equal(read('Distal pancreatectomy, pancreatic transection margin, frozen section').pdSite, 'Pancreatic transection (distal pancreatectomy)');
  assert.equal(read('Proximal pancreatic transection margin, FS').pdSite, 'Pancreatic transection (distal pancreatectomy)');
  assert.equal(read('Pancreatic neck margin, frozen section', 'Whipple resection for pancreatic head Ca').pdSite, 'Pancreatic neck (transection)');
  assert.equal(read('Pancreatic neck margin, frozen section', 'Whipple resection; CBD stent in situ').pdSite, 'Pancreatic neck (transection)');
  assert.equal(read('Pancreatic transection margin, frozen section', 'Whipple resection').pdSite, 'Pancreatic neck (transection)');
  assert.equal(read('Common bile duct margin, frozen section', 'Whipple resection').pdSite, 'Common bile duct');
  assert.equal(read('Pancreaticoduodenectomy, common hepatic duct margin, FS').pdSite, 'Common hepatic duct');
  assert.equal(read('Proximal bile duct margin, frozen section').pdSite, 'Proximal bile duct');
  assert.equal(read('Distal bile duct margin, frozen section').pdSite, 'Distal bile duct');
  assert.equal(read('Bile duct margin, frozen section').pdSite, 'Bile duct');
  assert.equal(read('Pancreas, uncinate margin, FS', 'Whipple resection').pdSite, 'Uncinate (superior mesenteric artery)');
  assert.equal(read('Ampulla, pancreatic duct margin, FS').pdSite, 'Pancreatic duct');
});

test('frozen H&N scenario (e): named-margin presets generate grouped intraop and x frozen section', () => {
  const presets = schema.presets || [];
  assert.ok(presets.length >= 5);
  const tongue5 = presets.find((p) => p.id === 'oral_tongue_5');
  assert.ok(tongue5);
  assert.equal(tongue5.parts.length, 5);
  const out = runParts(tongue5.parts.map((p) => p.values));
  assert.match(out.intraop, /\(A\)-\(E\) No malignancy\./);
  assert.match(out.diagnosis, /TONGUE, anterior margin, excision x frozen section - NO EVIDENCE OF MALIGNANCY/);
});
