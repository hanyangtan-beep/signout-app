// Pancreaticobiliary FNA / brushing (WHO 2023) — unit tests, Checks, intake routing,
// reference gallery audit, golden fixtures, and Layout-B algorithmic workstation tests.
// Regenerate fixtures deliberately with `node tests/pancreas_biliary_fna.test.js --update`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import {
  createCase,
  generate,
  applyLinkedDefaults,
  isVisible,
} from '../src/engine.js';
import {
  loadManifest,
  loadSchema,
  loadGenerator,
} from '../src/registry.js';
import {
  parseIntake,
  matchParts,
  presetValues,
} from '../src/intake.js';
import { findHospitalStain } from '../src/ihcinventory.js';
import { COMMON_SPECIAL_STAINS } from '../src/holdstains.js';
import { WHO_PB } from '../generators/pancreas_biliary_fna.js';
import {
  WHO_CAT,
  PANCREAS_FNA_MATRIX_GROUPS,
  pancreasFnaAlgoSupported,
  derivePanNetGradeFromKi67,
  derivePancreasBiliaryFna,
  buildPancreasBiliaryFnaMatrixCards,
  buildPancreasBiliaryFnaAlgoView,
  renderPancreasBiliaryFnaAlgoDrawer,
  resolveAtlasTarget,
} from '../src/pancreasfnaalgo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const FIX = path.join(here, 'fixtures', 'pancreas_biliary_fna');
const UPDATE = process.argv.includes('--update');

const schema = await loadSchema('pancreas_biliary_fna');
const generator = await loadGenerator('pancreas_biliary_fna');
const manifest = await loadManifest();
const testManifest = manifest.some((t) => t.id === 'pancreas_biliary_fna')
  ? manifest
  : [
    ...manifest,
    {
      id: schema.id,
      name: schema.name,
      shortName: schema.shortName,
      label: schema.label,
      organ: schema.organ,
      system: schema.system,
      kind: schema.kind,
      rank: schema.rank,
      generator: schema.generator,
      specimenNoun: schema.specimenNoun,
      maxParts: schema.maxParts,
      aliases: schema.aliases,
      match: schema.match,
    },
  ];

const SPECIAL_NAMES = new Set(COMMON_SPECIAL_STAINS.map((s) => s.name));

function run(values = {}, opts = {}, n = 1) {
  const cs = createCase(schema, n);
  Object.assign(cs.options, opts);
  Object.assign(cs.parts[0].values, values);
  return generate(schema, generator, cs);
}

function route(line, history = '') {
  const parsed = parseIntake(line);
  return matchParts(parsed, history, testManifest)[0];
}

function preset(line, history = '') {
  const m = route(line, history);
  return presetValues(schema, m, m);
}

function hasValidImageMagic(filePath) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = new Uint8Array(12);
    const n = fs.readSync(fd, buf, 0, 12, 0);
    if (n < 12) return false;
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47
      && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
    const isWebp = buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46
      && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50;
    return isJpeg || isPng || isWebp;
  } finally {
    fs.closeSync(fd);
  }
}

function makeDomHelper() {
  const dom = new JSDOM('<!doctype html><html><body><div id="drawer"></div></body></html>');
  const doc = dom.window.document;
  const el = (tag, attrs = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [k, val] of Object.entries(attrs)) {
      if (k === 'class') node.className = val;
      else if (k === 'text') node.textContent = val;
      else if (k.startsWith('on') && typeof val === 'function') node.addEventListener(k.slice(2), val);
      else if (val !== undefined && val !== null && val !== false) node.setAttribute(k, val === true ? '' : val);
    }
    for (const ch of children.flat()) {
      if (ch !== null && ch !== undefined && ch !== false) {
        node.append(typeof ch === 'string' ? doc.createTextNode(ch) : ch);
      }
    }
    return node;
  };
  return { doc, el, container: doc.getElementById('drawer') };
}

function refsForSchema(sc) {
  return sc.fields
    .filter((f) => f.reference)
    .map((f) => ({
      field: f,
      label: f.label || f.id,
      ref: f.reference,
      photoCount: (f.reference.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0),
    }));
}

test('pancreas_biliary_fna metadata, British style, WHO_PB table, and strict zero-ROSE rule across schema, generator, algo and docs', () => {
  assert.equal(schema.id, 'pancreas_biliary_fna');
  assert.equal(schema.version, 1);
  assert.equal(schema.kind, 'cytology');
  assert.equal(schema.system, 'Cytology');
  assert.equal(schema.organ, 'Pancreas');
  assert.equal(schema.label, 'Pancreaticobiliary FNA');
  assert.equal(schema.shortName, 'Pancreaticobiliary · FNA');
  assert.equal(schema.rank, 635);
  assert.equal(schema.generator, 'pancreas_biliary_fna');
  assert.equal(schema.specimenNoun, 'aspirate');
  assert.equal(schema.maxParts, 4);
  assert.equal(schema.style.british, true);

  for (const rel of [
    'schemas/pancreas_biliary_fna.json',
    'generators/pancreas_biliary_fna.js',
    'src/pancreasfnaalgo.js',
    'docs/reference/pancreas_biliary_fna-morphology.md',
  ]) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.doesNotMatch(content, /on-site|\bROSE\b/i, `${rel} must contain zero ROSE / on-site wording`);
  }

  assert.deepEqual(Object.keys(WHO_PB), [
    'I. Insufficient / inadequate / non-diagnostic',
    'II. Benign / negative for malignancy',
    'III. Atypical',
    'IV. Pancreaticobiliary neoplasm, low-risk / low-grade (PaN-low)',
    'V. Pancreaticobiliary neoplasm, high-risk / high-grade (PaN-high)',
    'VI. Suspicious for malignancy',
    'VII. Malignant',
  ]);
});

test('blank, default, empty/legacy values, multi-part lettering, linked defaults, and single-paragraph microscopy', () => {
  const def = run();
  assert.deepEqual((def.issues || []).filter((i) => i.level === 'error'), []);
  assert.ok(!def.report.includes('(A)'), 'single-part case drops (A)');
  assert.ok(!def.microscopy.includes('\n'), 'microscopy is a single paragraph');
  assert.ok(!/undefined|null|\bNaN\b/.test(def.report));
  assert.equal(def.specimens, 'Pancreas, head mass, EUS-FNA');
  assert.equal(def.diagnosis, 'PANCREAS, head mass, EUS-FNA - BENIGN DUCTAL AND ACINAR EPITHELIUM (WHO Pancreaticobiliary: Benign)');

  // Legacy empty values object generates cleanly without errors
  const cs = createCase(schema, 1);
  cs.parts[0].values = {};
  const legacy = generate(schema, generator, cs);
  assert.ok(legacy.report.includes('PANCREAS, EUS-FNA'));
  assert.ok(!legacy.microscopy.includes('\n'));
  assert.ok(!/undefined|null|\bNaN\b/.test(legacy.report));

  // Multi-part case uses bracketed letters (A), (B) and never "Part A"
  const multi = createCase(schema, 2);
  multi.parts[1].values.specimenType = 'Bile duct brushing';
  multi.parts[1].values.specimenName = 'common bile duct';
  const multiOut = generate(schema, generator, multi);
  assert.match(multiOut.specimens, /^\(A\) Pancreas, head mass, EUS-FNA\n\(B\) Bile duct, common bile duct, brushing$/);
  assert.doesNotMatch(multiOut.report, /\bPart [AB]\b/);

  // Multiline textarea free text still collapses to a single-paragraph microscopy
  const multiline = run({
    additionalFindings: 'First observation.\nSecond line observation',
    ancillary: 'Cell block PAS negative.\nAlcian blue positive',
  });
  assert.ok(!multiline.microscopy.includes('\n'), 'multiline textarea inputs stay in one microscopy paragraph');

  // Linked defaults on specimenType change
  const linkedCase = createCase(schema, 1);
  const p = linkedCase.parts[0];
  p.values.specimenType = 'Pancreatic cyst fluid (EUS-FNA)';
  applyLinkedDefaults(schema, p, 'specimenType', 'Pancreas EUS-FNA');
  assert.equal(p.values.specimenName, 'tail cyst');
  assert.equal(p.values.lesionType, 'Cystic lesion');
  assert.equal(p.values.giRoute, 'Transgastric');

  p.values.specimenType = 'Bile duct brushing';
  applyLinkedDefaults(schema, p, 'specimenType', 'Pancreatic cyst fluid (EUS-FNA)');
  assert.equal(p.values.specimenName, 'common bile duct');
  assert.equal(p.values.lesionType, 'Ductal stricture / brushing');
  assert.equal(p.values.giRoute, 'ERCP intraductal');

  // Field visibility gating
  const field = (id) => schema.fields.find((f) => f.id === id);
  assert.equal(isVisible(field('cystCea'), { specimenType: 'Pancreas EUS-FNA', lesionType: 'Solid mass' }), false);
  assert.equal(isVisible(field('cystCea'), { specimenType: 'Pancreas EUS-FNA', lesionType: 'Cystic lesion' }), true);
  assert.equal(isVisible(field('cystCea'), { specimenType: 'Pancreatic cyst fluid (EUS-FNA)', lesionType: 'Solid mass' }), true);
  assert.equal(isVisible(field('pannetGrade'), { category: WHO_CAT.VII, malignantDx: 'Ductal adenocarcinoma' }), false);
  assert.equal(isVisible(field('pannetGrade'), { category: WHO_CAT.VII, malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)' }), true);
});

test('cystic branches: PaN-low IPMN (CEA 480 / glucose 28 / KRAS+GNAS), PaN-high, Serous cystadenoma (WHO II), and Pseudocyst', () => {
  // 1. WHO IV PaN-low IPMN cyst fluid
  const panLow = run({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    specimenName: 'tail cyst',
    lesionType: 'Cystic lesion',
    giRoute: 'Transgastric',
    rinse: 'Clear',
    fluidVolume: '3.5',
    smearsAir: 0,
    smearsAlc: 2,
    cytospin: 1,
    cellBlock: 1,
    adequacy: 'Adequate',
    category: WHO_CAT.IV,
    panLowDx: 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst, low-grade',
    features: ['Thick colloid-like extracellular mucin', 'Mucinophages', 'Benign honeycomb ductal sheets'],
    stringSign: 'Positive (viscous / mucinous)',
    cystCea: 480,
    cystGlucose: 28,
    cystAmylase: 3200,
    cystMolecular: 'KRAS and GNAS mutations detected',
  });
  assert.deepEqual(panLow.issues.filter((i) => i.level === 'error'), []);
  assert.equal(panLow.specimens, 'Pancreas, tail cyst, EUS-FNA');
  assert.equal(panLow.macro, 'Received is 3.5 ml of clear cyst fluid, processed as direct smears (2 slides), cytospin (1 slide) and cell block (1 block).');
  assert.ok(!panLow.microscopy.includes('\n'));
  assert.match(panLow.microscopy, /Cyst-fluid analysis shows a positive string sign \(viscous fluid\), CEA 480 ng\/ml, glucose 28 mg\/dl and amylase 3200 U\/L\./);
  assert.match(panLow.microscopy, /Molecular profiling detects pathogenic KRAS and GNAS mutations\./);
  assert.equal(
    panLow.diagnosis,
    'PANCREAS, tail cyst, EUS-FNA - INTRADUCTAL PAPILLARY MUCINOUS NEOPLASM (IPMN) / MUCINOUS CYST, LOW-GRADE (WHO Pancreaticobiliary: PaN-low)'
  );
  assert.match(panLow.comment, /WHO Category IV, PaN-low/);
  assert.doesNotMatch(panLow.report, /192|<\s*50|250\s*U\/L|12\s*(?:um|micro)/i);

  // 2. WHO V PaN-high IPMN with <12 um high-N:C atypical cells, necrosis & late TP53/SMAD4/CDKN2A alteration
  const panHigh = run({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    specimenName: 'head cyst',
    lesionType: 'Cystic lesion',
    giRoute: 'Transduodenal',
    fluidVolume: '4',
    adequacy: 'Adequate',
    category: WHO_CAT.V,
    panHighDx: 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst with high-grade epithelial atypia',
    features: [
      'Thick colloid-like extracellular mucin',
      'Small high-N:C atypical epithelial cells (<12 um)',
      'Irregular nuclear membranes',
      'Necrosis',
    ],
    cystCea: 620,
    cystGlucose: 18,
    cystMolecular: 'KRAS / GNAS with high-risk TP53, SMAD4, CDKN2A or PIK3CA alteration',
  });
  assert.ok(!panHigh.microscopy.includes('\n'));
  assert.equal(
    panHigh.diagnosis,
    'PANCREAS, head cyst, EUS-FNA - INTRADUCTAL PAPILLARY MUCINOUS NEOPLASM (IPMN) / MUCINOUS CYST with HIGH-GRADE EPITHELIAL ATYPIA (WHO Pancreaticobiliary: PaN-high)'
  );
  assert.match(panHigh.comment, /Surgical consultation and multidisciplinary review are recommended/);
  assert.doesNotMatch(panHigh.report, /12\s*(?:um|micro)|192|<\s*50/i, 'textbook <12 um threshold never prints in report');

  // 3. WHO II Benign Serous cystadenoma
  const sca = run({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    specimenName: 'body cyst',
    lesionType: 'Cystic lesion',
    rinse: 'Clear',
    fluidVolume: '2.5',
    adequacy: 'Adequate',
    category: WHO_CAT.II,
    benignDx: 'Serous cystadenoma',
    features: ['Glycogen-rich cuboidal clear cells'],
    stringSign: 'Negative (watery / non-viscous)',
    cystCea: 1.8,
    cystGlucose: 92,
    cystAmylase: 45,
    cystMolecular: 'VHL alteration detected',
  });
  assert.deepEqual(sca.issues, []);
  assert.ok(!sca.microscopy.includes('\n'));
  assert.match(sca.microscopy, /bland glycogen-rich cuboidal clear cells/);
  assert.match(sca.microscopy, /Molecular profiling detects a VHL alteration\. Features are consistent with a serous cystadenoma; there is no evidence of malignancy\./);
  assert.equal(sca.diagnosis, 'PANCREAS, body cyst, EUS-FNA - SEROUS CYSTADENOMA (WHO Pancreaticobiliary: Benign)');

  // 4. WHO II Benign Pancreatic pseudocyst
  const pseudo = run({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    specimenName: 'peripancreatic collection',
    lesionType: 'Cystic lesion',
    rinse: 'Brown (cyst fluid)',
    fluidVolume: '12',
    adequacy: 'Adequate',
    category: WHO_CAT.II,
    benignDx: 'Pancreatic pseudocyst',
    features: ['Yellow hematoidin pigment and histiocytes'],
    cystCea: 3.1,
    cystAmylase: 8400,
  });
  assert.match(pseudo.macro, /Received is 12 ml of brown cyst fluid/);
  assert.match(pseudo.microscopy, /yellow haematoidin-like pigment/);
  assert.equal(pseudo.diagnosis, 'PANCREAS, peripancreatic collection, cyst fluid, EUS-FNA - PANCREATIC PSEUDOCYST (WHO Pancreaticobiliary: Benign)');
});

test('solid and brushing branches: PDAC, PanNET G1/G2, SPN, Bile duct brushing (III stent caveat, PaN-high, Cholangiocarcinoma), and Cat I', () => {
  // 1. Solid PDAC EUS-FNA
  const pdac = run({
    specimenType: 'Pancreas EUS-FNA',
    specimenName: 'head mass',
    lesionType: 'Solid mass',
    giRoute: 'Transduodenal',
    adequacy: 'Adequate',
    category: WHO_CAT.VII,
    malignantDx: 'Ductal adenocarcinoma',
    features: [
      'Drunken honeycomb sheets with loss of polarity',
      'Anisonucleosis (4:1 or greater nuclear size variation)',
      'Single intact malignant cells',
      'Irregular nuclear membranes',
      'Coarse chromatin or parachromatin clearing',
      'Necrosis',
    ],
    pbIhc: ['SMAD4 (DPC4) loss', 'p53 aberrant (overexpression or null)'],
  });
  assert.deepEqual(pdac.issues, []);
  assert.ok(!pdac.microscopy.includes('\n'));
  assert.match(pdac.microscopy, /Immunostaining on the cell block demonstrates loss of SMAD4 \(DPC4\) expression and aberrant p53 expression\. Features are those of ductal adenocarcinoma\./);
  assert.equal(pdac.diagnosis, 'PANCREAS, head mass, EUS-FNA - DUCTAL ADENOCARCINOMA (WHO Pancreaticobiliary: Malignant)');
  assert.doesNotMatch(pdac.report, /4:1/, '4:1 rule ratio never leaks into printed report');

  // 2. PanNET WHO Grade 1 & Grade 2 on cell-block Ki-67
  const netG1 = run({
    specimenType: 'Pancreas EUS-FNA',
    specimenName: 'tail mass',
    lesionType: 'Solid mass',
    giRoute: 'Transgastric',
    adequacy: 'Adequate',
    category: WHO_CAT.VII,
    malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)',
    pannetGrade: 'WHO Grade 1 (Ki-67 <3%)',
    features: ['Plasmacytoid cells with salt-and-pepper chromatin'],
    pbIhc: ['INSM1 / synaptophysin / chromogranin A positive'],
    ki67Pct: 2,
  });
  assert.deepEqual(netG1.issues, []);
  assert.ok(!netG1.microscopy.includes('\n'));
  assert.match(netG1.microscopy, /Immunostaining on the cell block demonstrates positivity for INSM1, synaptophysin and chromogranin A, with a Ki-67 proliferation index of 2%\. Features are those of a well-differentiated pancreatic neuroendocrine tumour \(WHO Grade 1\)\./);
  assert.equal(netG1.diagnosis, 'PANCREAS, tail mass, EUS-FNA - PANCREATIC NEUROENDOCRINE TUMOUR, WHO GRADE 1 (WHO Pancreaticobiliary: Malignant)');
  assert.doesNotMatch(netG1.report, /<3%|3-20%|>20%/, 'Ki-67 grade cut-off ranges never leak into printed report');

  const netG2 = run({
    specimenType: 'Pancreas EUS-FNA',
    specimenName: 'body mass',
    category: WHO_CAT.VII,
    malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)',
    pannetGrade: 'WHO Grade 2 (Ki-67 3-20%)',
    features: ['Plasmacytoid cells with salt-and-pepper chromatin'],
    pbIhc: ['INSM1 / synaptophysin / chromogranin A positive'],
    ki67Pct: 8,
  });
  assert.deepEqual(netG2.issues, []);
  assert.equal(netG2.diagnosis, 'PANCREAS, body mass, EUS-FNA - PANCREATIC NEUROENDOCRINE TUMOUR, WHO GRADE 2 (WHO Pancreaticobiliary: Malignant)');

  // 3. Solid pseudopapillary neoplasm (SPN)
  const spn = run({
    specimenType: 'Pancreas EUS-FNA',
    specimenName: 'tail solid-cystic mass',
    category: WHO_CAT.VII,
    malignantDx: 'Solid pseudopapillary neoplasm',
    features: ['Branching papillary fronds with myxoid fibrovascular stalks', 'Nuclear grooves'],
    cystMolecular: 'CTNNB1 mutation detected',
    pbIhc: ['Beta-catenin nuclear positive (with CD10 / LEF1)'],
  });
  assert.deepEqual(spn.issues, []);
  assert.ok(!spn.microscopy.includes('\n'));
  assert.match(spn.microscopy, /nuclear positivity for beta-catenin \(with CD10 and LEF1\)/);
  assert.equal(spn.diagnosis, 'PANCREAS, tail solid-cystic mass, EUS-FNA - SOLID PSEUDOPAPILLARY NEOPLASM (WHO Pancreaticobiliary: Malignant)');

  // 4. Bile duct brushing: WHO III Atypical (stent caveat), V PaN-high, and VII Cholangiocarcinoma
  const brushAtyp = run({
    specimenType: 'Bile duct brushing',
    specimenName: 'common bile duct',
    lesionType: 'Ductal stricture / brushing',
    giRoute: 'ERCP intraductal',
    category: WHO_CAT.III,
    features: ['Benign honeycomb ductal sheets', 'Irregular nuclear membranes'],
  });
  assert.equal(brushAtyp.specimens, 'Bile duct, common bile duct, brushing');
  assert.match(brushAtyp.macro, /brush rinse/);
  assert.equal(brushAtyp.diagnosis, 'BILE DUCT, common bile duct, brushing - ATYPICAL EPITHELIAL CELLS (WHO Pancreaticobiliary: Atypical)');
  assert.match(brushAtyp.comment, /Indwelling biliary stenting, cholangitis or calculus disease/);

  const brushHigh = run({
    specimenType: 'Bile duct brushing',
    specimenName: 'common bile duct',
    lesionType: 'Ductal stricture / brushing',
    giRoute: 'ERCP intraductal',
    category: WHO_CAT.V,
    panHighDx: 'High-grade biliary dysplasia / intraductal papillary neoplasm (BilIN-3 / IPNB)',
    features: ['Small high-N:C atypical epithelial cells (<12 um)', 'Coarse chromatin or parachromatin clearing'],
  });
  assert.equal(
    brushHigh.diagnosis,
    'BILE DUCT, common bile duct, brushing - HIGH-GRADE BILIARY DYSPLASIA / INTRADUCTAL PAPILLARY NEOPLASM (BILIN-3 / IPNB) (WHO Pancreaticobiliary: PaN-high)'
  );

  const brushCca = run({
    specimenType: 'Bile duct brushing',
    specimenName: 'perihilar stricture',
    lesionType: 'Ductal stricture / brushing',
    giRoute: 'ERCP intraductal',
    category: WHO_CAT.VII,
    malignantDx: 'Cholangiocarcinoma',
    features: [
      'Drunken honeycomb sheets with loss of polarity',
      'Anisonucleosis (4:1 or greater nuclear size variation)',
      'Single intact malignant cells',
    ],
    pbIhc: ['p53 aberrant (overexpression or null)'],
  });
  assert.equal(brushCca.diagnosis, 'BILE DUCT, perihilar stricture, brushing - CHOLANGIOCARCINOMA (WHO Pancreaticobiliary: Malignant)');

  // 5. WHO I Non-diagnostic due to GI contamination only
  const catI = run({
    adequacy: 'Inadequate',
    inadequacyReason: 'Gastrointestinal mucosal contamination only (gastric / duodenal epithelium and mucin)',
    category: WHO_CAT.I,
    features: ['Gastric foveolar / duodenal brush-border epithelium (contaminant)'],
  });
  assert.deepEqual(catI.issues.filter((i) => i.level === 'error'), []);
  assert.equal(
    catI.diagnosis,
    'PANCREAS, head mass, EUS-FNA - NON-DIAGNOSTIC, gastrointestinal mucosal contamination only (gastric / duodenal epithelium and mucin) (WHO Pancreaticobiliary: Non-diagnostic)'
  );
  assert.match(catI.comment, /WHO Pancreaticobiliary Category I/);
});

test('validate surfaces Checks-only clinical guardrails and never leaks 192, 50, or 12 um cut-offs into report prose', () => {
  const assertNoCutoffLeak = (out) => {
    assert.doesNotMatch(out.report, /192|<\s*50|12\s*(?:um|micro)|4:1|<3%|3-20%|>20%/i, 'textbook cut-offs must never leak into report');
  };

  // 1. Adequacy vs category mismatch
  const badAdeq = run({ adequacy: 'Inadequate', category: WHO_CAT.II });
  assert.ok(badAdeq.issues.some((i) => i.level === 'error' && /Adequacy is marked Inadequate/.test(i.message)));
  assertNoCutoffLeak(badAdeq);

  const catIAdeq = run({ adequacy: 'Adequate', category: WHO_CAT.I });
  assert.ok(catIAdeq.issues.some((i) => i.level === 'warn' && /WHO Category I/.test(i.message)));

  // 2. Transgastric / transduodenal GI contaminant on PaN-low without neoplastic mucin / CEA >=192 / glucose <50 / KRAS-GNAS
  const giTrap = run({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    lesionType: 'Cystic lesion',
    giRoute: 'Transgastric',
    category: WHO_CAT.IV,
    features: [
      'Thin wispy mucin (possible gastric contaminant)',
      'Gastric foveolar / duodenal brush-border epithelium (contaminant)',
    ],
    cystCea: 34,
    cystGlucose: 78,
  });
  assert.ok(giTrap.issues.some((i) => i.level === 'warn' && /gastrointestinal contamination.*CEA >= 192/i.test(i.message)));
  assertNoCutoffLeak(giTrap);

  // Clears once CEA >= 192 or KRAS/GNAS is present
  const giCleared = run({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    lesionType: 'Cystic lesion',
    giRoute: 'Transgastric',
    category: WHO_CAT.IV,
    features: ['Gastric foveolar / duodenal brush-border epithelium (contaminant)'],
    cystCea: 245,
  });
  assert.ok(!giCleared.issues.some((i) => /gastrointestinal contamination/.test(i.message)));
  assertNoCutoffLeak(giCleared);

  // 3. PaN-low with <12 um high-N:C cells, necrosis, or high-risk TP53/SMAD4/CDKN2A -> upgrade warn
  const upgradeHigh = run({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    lesionType: 'Cystic lesion',
    category: WHO_CAT.IV,
    features: ['Thick colloid-like extracellular mucin', 'Small high-N:C atypical epithelial cells (<12 um)'],
    cystCea: 380,
  });
  assert.ok(upgradeHigh.issues.some((i) => i.level === 'warn' && /consider upgrading to Category V \(PaN-high\)/i.test(i.message)));
  assertNoCutoffLeak(upgradeHigh);

  const upgradeMol = run({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    lesionType: 'Cystic lesion',
    category: WHO_CAT.IV,
    features: ['Thick colloid-like extracellular mucin'],
    cystMolecular: 'KRAS / GNAS with high-risk TP53, SMAD4, CDKN2A or PIK3CA alteration',
  });
  assert.ok(upgradeMol.issues.some((i) => i.level === 'warn' && /consider upgrading to Category V \(PaN-high\)/i.test(i.message)));
  assertNoCutoffLeak(upgradeMol);

  // 4. Serous cystadenoma or Pseudocyst placed outside II. Benign
  const misplacedSca = run({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    lesionType: 'Cystic lesion',
    category: WHO_CAT.IV,
    features: ['Glycogen-rich cuboidal clear cells'],
    cystMolecular: 'VHL alteration detected',
  });
  assert.ok(misplacedSca.issues.some((i) => i.level === 'warn' && /serous cystadenoma.*Category II/i.test(i.message)));
  assertNoCutoffLeak(misplacedSca);

  const misplacedPseudo = run({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    lesionType: 'Cystic lesion',
    category: WHO_CAT.IV,
    features: ['Yellow hematoidin pigment and histiocytes'],
  });
  assert.ok(misplacedPseudo.issues.some((i) => i.level === 'warn' && /pseudocyst.*Category II/i.test(i.message)));
  assertNoCutoffLeak(misplacedPseudo);

  // 5. PanNET or Solid pseudopapillary neoplasm placed outside Categories VI-VII
  const misplacedNet = run({
    category: WHO_CAT.IV,
    features: ['Plasmacytoid cells with salt-and-pepper chromatin'],
    pbIhc: ['INSM1 / synaptophysin / chromogranin A positive'],
  });
  assert.ok(misplacedNet.issues.some((i) => i.level === 'warn' && /PanNET.*Category VII/i.test(i.message)));
  assertNoCutoffLeak(misplacedNet);

  const misplacedSpn = run({
    category: WHO_CAT.IV,
    features: ['Branching papillary fronds with myxoid fibrovascular stalks'],
    cystMolecular: 'CTNNB1 mutation detected',
  });
  assert.ok(misplacedSpn.issues.some((i) => i.level === 'warn' && /solid pseudopapillary.*Category VII/i.test(i.message)));
  assertNoCutoffLeak(misplacedSpn);

  // 6. Ki-67 vs pannetGrade mismatch
  const kiBadG1 = run({
    category: WHO_CAT.VII,
    malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)',
    pannetGrade: 'WHO Grade 1 (Ki-67 <3%)',
    ki67Pct: 6,
  });
  assert.ok(kiBadG1.issues.some((i) => i.level === 'warn' && /exceeds the WHO Grade 1 threshold/.test(i.message)));
  assertNoCutoffLeak(kiBadG1);

  const kiBadG2 = run({
    category: WHO_CAT.VII,
    malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)',
    pannetGrade: 'WHO Grade 2 (Ki-67 3-20%)',
    ki67Pct: 26,
  });
  assert.ok(kiBadG2.issues.some((i) => i.level === 'warn' && /outside the WHO Grade 2 range/.test(i.message)));
  assertNoCutoffLeak(kiBadG2);
});

test('intake routes pancreatic EUS-FNA, cyst fluid, and biliary brushing lines top-1 with presets and keeps resections, biopsies, FS, and other cytology off', () => {
  for (const [line, wantType, wantSite, wantLesion, wantRoute] of [
    ['Pancreas, head mass, EUS-FNA', 'Pancreas EUS-FNA', 'head mass', 'Solid mass', undefined],
    ['Pancreatic uncinate mass, transduodenal EUS-FNA', 'Pancreas EUS-FNA', 'uncinate mass', 'Solid mass', 'Transduodenal'],
    ['Pancreas, body mass, CT-guided FNA', 'Pancreas FNA', 'body mass', 'Solid mass', 'Percutaneous'],
    ['Pancreatic tail cyst fluid, EUS-FNA', 'Pancreatic cyst fluid (EUS-FNA)', 'tail cyst', 'Cystic lesion', undefined],
    ['Bile duct, common bile duct, brushing', 'Bile duct brushing', 'common bile duct', 'Ductal stricture / brushing', 'ERCP intraductal'],
    ['Common bile duct brushing', 'Bile duct brushing', 'common bile duct', 'Ductal stricture / brushing', 'ERCP intraductal'],
    ['CBD brushing, ERCP', 'Bile duct brushing', 'CBD', 'Ductal stricture / brushing', 'ERCP intraductal'],
    ['Bile duct, hilar stricture, ERCP brushing', 'Bile duct brushing', 'hilar stricture', 'Ductal stricture / brushing', 'ERCP intraductal'],
    ['Main pancreatic duct, brushing', 'Pancreatic duct brushing', 'main pancreatic duct', 'Ductal stricture / brushing', 'ERCP intraductal'],
  ]) {
    const m = route(line);
    assert.equal(m.templateId, 'pancreas_biliary_fna', `expected pancreas_biliary_fna for "${line}", got ${m.templateId}`);
    assert.equal(m.tier, 'confident', `expected confident tier for "${line}"`);
    const pv = preset(line);
    assert.equal(pv.specimenType, wantType, line);
    assert.equal(pv.specimenName, wantSite, line);
    assert.equal(pv.lesionType, wantLesion, line);
    if (wantRoute !== undefined) assert.equal(pv.giRoute, wantRoute, line);

    // Verify zero specimen-alignment issues when part.lis carries the pasted LIS line
    const cs = createCase(schema, 1);
    cs.parts[0].lis = line;
    Object.assign(cs.parts[0].values, pv);
    const out = generate(schema, generator, cs);
    assert.deepEqual(out.issues.filter((i) => /Specimen/.test(i.message)), [], `specimen alignment clean for "${line}" -> "${out.specimens}"`);
  }

  for (const [line, blocked] of [
    ['Pancreas, Whipple resection', 'pancreas_carcinoma'],
    ['Pancreas, tail, distal pancreatectomy', 'pancreas_carcinoma'],
    ['Pancreatic neck margin, frozen section', 'frozen_section'],
    ['Common bile duct margin, FS', 'frozen_section'],
    ['Lymph node, station 7, EBUS-TBNA', 'lymph_node_fna'],
    ['Thyroid, right lobe nodule, FNA', 'thyroid_fna'],
    ['Pleural fluid, right', 'effusion_cytology'],
    ['Ascitic fluid', 'effusion_cytology'],
    ['Bronchial brushing, RB3', 'respiratory_cytology'],
    ['Gallbladder, cholecystectomy', 'gallbladder'],
  ]) {
    const m = route(line);
    assert.notEqual(m.templateId, 'pancreas_biliary_fna', `"${line}" must NOT route to pancreas_biliary_fna`);
    assert.equal(m.templateId, blocked, line);
  }
});

test('reference galleries on category (7 groups), malignantDx (4 groups), and features (3 groups) have valid <=150 KB open-licence images and zero orphans', () => {
  const fieldsById = new Map(schema.fields.map((f) => [f.id, f]));
  assert.equal(fieldsById.get('category').reference.groups.length, 7, 'category gallery covers all 7 WHO 2023 tiers');
  assert.equal(fieldsById.get('malignantDx').reference.groups.length, 4, 'malignantDx gallery covers 4 subtype groups');
  assert.equal(fieldsById.get('features').reference.groups.length, 3, 'features gallery covers 3 discriminator groups');

  const ownDir = 'assets/reference/pancreas_biliary_fna/';
  const usedOwnFiles = new Set();
  let totalPlacements = 0;

  for (const fid of ['category', 'malignantDx', 'features']) {
    const ref = fieldsById.get(fid).reference;
    assert.ok(ref && Array.isArray(ref.groups) && ref.groups.length >= 3, `${fid} has reference groups`);
    for (const grp of ref.groups) {
      assert.ok(grp.heading, `${fid} group heading`);
      assert.ok(Array.isArray(grp.points) && grp.points.length >= 1, `${fid}:${grp.heading} has diagnostic bullets`);
      assert.ok(Array.isArray(grp.images) && grp.images.length >= 2, `${fid}:${grp.heading} has >=2 images`);
      for (const im of grp.images) {
        totalPlacements += 1;
        const fullPath = path.join(root, im.src);
        assert.ok(fs.existsSync(fullPath), `missing image ${im.src}`);
        const size = fs.statSync(fullPath).size;
        assert.ok(size > 0 && size <= 150 * 1024, `${im.src} must be <=150 KB (${size} bytes)`);
        assert.ok(hasValidImageMagic(fullPath), `${im.src} has valid JPEG/PNG/WEBP magic bytes`);
        assert.ok(im.caption && im.credit, `${im.src} has caption and credit`);
        assert.match(im.license, /^(CC0|CC BY|Public domain)/i, `${im.src} has open Creative Commons / CC0 licence`);
        assert.match(im.url, /^https:\/\//, `${im.src} has https source URL`);
        if (im.src.startsWith(ownDir)) usedOwnFiles.add(im.src.slice(ownDir.length));
      }
    }
  }

  assert.ok(totalPlacements >= 35, `expected >=35 illustrated placements across 3 galleries, got ${totalPlacements}`);
  const diskOwnFiles = fs.readdirSync(path.join(root, ownDir)).sort();
  assert.deepEqual([...usedOwnFiles].sort(), diskOwnFiles, 'zero orphan files in assets/reference/pancreas_biliary_fna/');
});

test('5 golden fixtures under tests/fixtures/pancreas_biliary_fna/ reproduce byte-for-byte', () => {
  fs.mkdirSync(FIX, { recursive: true });
  const cases = [
    ['01-pancreas-head-pdac-eus-fna', {
      specimenType: 'Pancreas EUS-FNA',
      specimenName: 'head mass',
      lesionType: 'Solid mass',
      giRoute: 'Transduodenal',
      smearsAir: 2,
      smearsAlc: 2,
      rinse: 'Blood-stained',
      cytospin: 1,
      cellBlock: 1,
      adequacy: 'Adequate',
      category: WHO_CAT.VII,
      malignantDx: 'Ductal adenocarcinoma',
      features: [
        'Drunken honeycomb sheets with loss of polarity',
        'Anisonucleosis (4:1 or greater nuclear size variation)',
        'Single intact malignant cells',
        'Irregular nuclear membranes',
        'Coarse chromatin or parachromatin clearing',
        'Necrosis',
      ],
      pbIhc: [
        'SMAD4 (DPC4) loss',
        'p53 aberrant (overexpression or null)',
      ],
    }],
    ['02-pancreatic-cyst-ipmn-pan-low', {
      specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
      specimenName: 'tail cyst',
      lesionType: 'Cystic lesion',
      giRoute: 'Transgastric',
      smearsAir: 0,
      smearsAlc: 2,
      rinse: 'Clear',
      fluidVolume: '3.5',
      cytospin: 1,
      cellBlock: 1,
      adequacy: 'Adequate',
      category: WHO_CAT.IV,
      panLowDx: 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst, low-grade',
      features: [
        'Thick colloid-like extracellular mucin',
        'Mucinophages',
        'Benign honeycomb ductal sheets',
      ],
      stringSign: 'Positive (viscous / mucinous)',
      cystCea: 480,
      cystGlucose: 28,
      cystAmylase: 3200,
      cystMolecular: 'KRAS and GNAS mutations detected',
    }],
    ['03-pancreatic-cyst-serous-cystadenoma', {
      specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
      specimenName: 'body cyst',
      lesionType: 'Cystic lesion',
      giRoute: 'Transgastric',
      smearsAir: 0,
      smearsAlc: 0,
      rinse: 'Clear',
      fluidVolume: '2.5',
      cytospin: 2,
      cellBlock: 1,
      adequacy: 'Adequate',
      category: WHO_CAT.II,
      benignDx: 'Serous cystadenoma',
      features: [
        'Glycogen-rich cuboidal clear cells',
      ],
      stringSign: 'Negative (watery / non-viscous)',
      cystCea: 1.8,
      cystGlucose: 92,
      cystAmylase: 45,
      cystMolecular: 'VHL alteration detected',
    }],
    ['04-pancreas-tail-pannet-g1-cellblock', {
      specimenType: 'Pancreas EUS-FNA',
      specimenName: 'tail mass',
      lesionType: 'Solid mass',
      giRoute: 'Transgastric',
      smearsAir: 2,
      smearsAlc: 2,
      rinse: 'Blood-stained',
      cytospin: 1,
      cellBlock: 1,
      adequacy: 'Adequate',
      category: WHO_CAT.VII,
      malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)',
      pannetGrade: 'WHO Grade 1 (Ki-67 <3%)',
      features: [
        'Plasmacytoid cells with salt-and-pepper chromatin',
      ],
      pbIhc: [
        'INSM1 / synaptophysin / chromogranin A positive',
      ],
      ki67Pct: 2,
    }],
    ['05-bile-duct-brushing-pan-high', {
      specimenType: 'Bile duct brushing',
      specimenName: 'common bile duct',
      lesionType: 'Ductal stricture / brushing',
      giRoute: 'ERCP intraductal',
      smearsAir: 2,
      smearsAlc: 2,
      rinse: 'Blood-stained',
      cytospin: 1,
      cellBlock: 1,
      adequacy: 'Adequate',
      category: WHO_CAT.V,
      panHighDx: 'High-grade biliary dysplasia / intraductal papillary neoplasm (BilIN-3 / IPNB)',
      features: [
        'Small high-N:C atypical epithelial cells (<12 um)',
        'Irregular nuclear membranes',
        'Coarse chromatin or parachromatin clearing',
      ],
      pbIhc: [
        'p53 aberrant (overexpression or null)',
      ],
    }],
  ];

  for (const [name, values] of cases) {
    const out = run(values);
    assert.deepEqual(out.issues.filter((i) => i.level === 'error'), [], `${name} has 0 errors`);
    assert.ok(!out.microscopy.includes('\n'), `${name} microscopy is single-paragraph`);
    const file = path.join(FIX, `${name}.json`);
    const current = { templateId: 'pancreas_biliary_fna', values, report: out.report };
    if (UPDATE || !fs.existsSync(file)) {
      fs.writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`);
      continue;
    }
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(out.report, saved.report, `${file} changed; re-run with --update only after a deliberate wording change`);
  }
  assert.equal(fs.readdirSync(FIX).filter((f) => f.endsWith('.json')).length, 5, '5 golden fixtures stored');
});

test('src/pancreasfnaalgo.js: zero-DOM, British English, 4 Funnel gates, 5 Matrix groups (22 schema-valid cards), and 100% QMH stain audit', () => {
  const algoSrc = fs.readFileSync(path.join(root, 'src/pancreasfnaalgo.js'), 'utf8');
  assert.doesNotMatch(algoSrc, /\b(?:document|window)\b/, 'src/pancreasfnaalgo.js must have zero global document/window references');
  assert.doesNotMatch(
    algoSrc,
    /\b(tumors?|hyalinized|necrotizing|hemorrhag\w*|mucocele|characterize[sd]?|centers\b|color\b|gray\b|hybridization)\b/i,
    'src/pancreasfnaalgo.js uses strict British English'
  );

  assert.equal(pancreasFnaAlgoSupported('pancreas_biliary_fna'), true);
  assert.equal(pancreasFnaAlgoSupported(schema), true);
  assert.equal(pancreasFnaAlgoSupported('thyroid_fna'), false);

  // Live Ki-67 -> WHO PanNET grade boundaries
  assert.equal(derivePanNetGradeFromKi67(''), '');
  assert.equal(derivePanNetGradeFromKi67(1.8), 'WHO Grade 1 (Ki-67 <3%)');
  assert.equal(derivePanNetGradeFromKi67(3), 'WHO Grade 2 (Ki-67 3-20%)');
  assert.equal(derivePanNetGradeFromKi67(20), 'WHO Grade 2 (Ki-67 3-20%)');
  assert.equal(derivePanNetGradeFromKi67(25), 'WHO Grade 3 (Ki-67 >20%)');

  // Exact 4 Funnel gate IDs across blank, cystic, and solid states
  const blank = derivePancreasBiliaryFna({});
  assert.deepEqual(blank.funnelSteps.map((s) => s.id), [
    'route_adequacy_contamination',
    'cyst_chemistry_or_solid_arch',
    'pan_low_vs_pan_high_who2023',
    'cellblock_ki67_hold',
  ]);

  // Cystic IPMN derivation -> PaN-low vs upgrade to PaN-high when <12 um high-N:C cells appear
  const cystLow = derivePancreasBiliaryFna({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    lesionType: 'Cystic lesion',
    adequacy: 'Adequate',
    cystCea: 420,
    cystGlucose: 24,
    cystMolecular: 'KRAS and GNAS mutations detected',
    category: WHO_CAT.IV,
  });
  assert.equal(cystLow.isCystic, true);
  assert.equal(cystLow.derivedCategory, WHO_CAT.IV);
  assert.equal(cystLow.matchedMatrixGroup, 'mucinous_pan_low_high');
  assert.ok(cystLow.funnelSteps.every((s) => s.state === 'settled'));

  const cystHigh = derivePancreasBiliaryFna({
    specimenType: 'Pancreatic cyst fluid (EUS-FNA)',
    lesionType: 'Cystic lesion',
    adequacy: 'Adequate',
    cystCea: 420,
    features: ['Thick colloid-like extracellular mucin', 'Small high-N:C atypical epithelial cells (<12 um)'],
    category: WHO_CAT.IV,
  });
  assert.equal(cystHigh.derivedCategory, WHO_CAT.V);
  assert.equal(cystHigh.tierAligned, false);

  // Serous cystadenoma -> WHO 2023 Category II Benign; PanNET & SPN -> WHO 2023 Category VII Malignant
  const scaDer = derivePancreasBiliaryFna({
    lesionType: 'Cystic lesion',
    features: ['Glycogen-rich cuboidal clear cells'],
    cystMolecular: 'VHL alteration detected',
  });
  assert.equal(scaDer.derivedCategory, WHO_CAT.II);
  assert.equal(scaDer.derivedPatch.benignDx, 'Serous cystadenoma');

  const spnDer = derivePancreasBiliaryFna({
    features: ['Branching papillary fronds with myxoid fibrovascular stalks', 'Nuclear grooves'],
    cystMolecular: 'CTNNB1 mutation detected',
  });
  assert.equal(spnDer.derivedCategory, WHO_CAT.VII);
  assert.equal(spnDer.derivedPatch.malignantDx, 'Solid pseudopapillary neoplasm');

  // QMH stain inventory audit across all diagnostic branches
  const scenarios = [
    { category: WHO_CAT.III, features: ['Irregular nuclear membranes'] },
    { category: WHO_CAT.VII, malignantDx: 'Ductal adenocarcinoma' },
    { category: WHO_CAT.VII, malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)', features: ['Plasmacytoid cells with salt-and-pepper chromatin'] },
    { category: WHO_CAT.VII, malignantDx: 'Pancreatic neuroendocrine carcinoma (PanNEC)' },
    { category: WHO_CAT.VII, malignantDx: 'Solid pseudopapillary neoplasm', features: ['Nuclear grooves'] },
    { category: WHO_CAT.VII, malignantDx: 'Acinar cell carcinoma' },
    { category: WHO_CAT.II, benignDx: 'Serous cystadenoma', lesionType: 'Cystic lesion' },
    { category: WHO_CAT.II, benignDx: 'Autoimmune pancreatitis' },
    { category: WHO_CAT.II, benignDx: 'Intrapancreatic accessory spleen' },
    { category: WHO_CAT.V, lesionType: 'Cystic lesion' },
  ];
  for (const sc of scenarios) {
    const d = derivePancreasBiliaryFna(sc);
    for (const m of d.recommendedIhc) {
      const hit = findHospitalStain(m);
      assert.ok(hit, `"${m}" must exist in QMH HOSPITAL_IHC_INVENTORY`);
      assert.equal(hit.displayName, m, `"${m}" must use canonical QMH displayName`);
    }
    for (const sp of d.recommendedSpecial) {
      assert.ok(SPECIAL_NAMES.has(sp), `"${sp}" must exist in COMMON_SPECIAL_STAINS`);
    }
  }

  // All 5 Matrix groups, >=16 cards, >=3 criteria, resolved atlasTarget, and 100% schema-valid choosePatch
  assert.deepEqual(PANCREAS_FNA_MATRIX_GROUPS.map((g) => g.id), [
    'benign_pancreatitis_spleen',
    'non_mucinous_cysts',
    'mucinous_pan_low_high',
    'ductal_biliary_carcinoma',
    'neuroendocrine_spn_acinar',
  ]);

  const allRefs = refsForSchema(schema);
  const schemaFields = new Map(schema.fields.map((f) => [f.id, f]));
  let totalCards = 0;

  for (const grp of PANCREAS_FNA_MATRIX_GROUPS) {
    const cards = buildPancreasBiliaryFnaMatrixCards(grp.id, {});
    assert.ok(cards.length >= 4, `${grp.id} has >=4 discriminator cards`);
    totalCards += cards.length;
    for (const card of cards) {
      assert.ok(card.criteria.length >= 3, `${card.entity} has >=3 live criteria`);
      const atlasHit = resolveAtlasTarget(card.atlasTarget, allRefs);
      assert.ok(atlasHit && atlasHit.count >= 2, `${card.entity} resolves to >=2 atlas plates`);
      assert.ok(card.choosePatch && typeof card.choosePatch === 'object', `${card.entity} has choosePatch`);
      for (const [fid, val] of Object.entries(card.choosePatch)) {
        const f = schemaFields.get(fid);
        assert.ok(f, `${card.entity}: choosePatch key "${fid}" is a valid schema field`);
        if (Array.isArray(f.options)) {
          assert.ok(f.options.includes(val), `${card.entity}: "${val}" is a valid option of "${fid}"`);
        }
      }
    }
  }
  assert.equal(totalCards, 22, '22 discriminator cards across 5 Matrix groups');
});

test('Layout-B JSDOM drawer: renders Funnel, Matrix, Atlas plates, Apply derived WHO 2023 tier pill, cell-block IHC toggles, and Queue Hold', () => {
  const dom = makeDomHelper();
  const allRefs = refsForSchema(schema);
  const part = {
    label: 'A',
    values: {
      specimenType: 'Pancreas EUS-FNA',
      specimenName: 'tail mass',
      lesionType: 'Solid mass',
      giRoute: 'Transgastric',
      adequacy: 'Adequate',
      category: WHO_CAT.II,
      features: ['Plasmacytoid cells with salt-and-pepper chromatin'],
      pbIhc: [],
      ki67Pct: 2,
      cystMolecular: 'Not performed',
    },
  };
  const drawerState = { tab: 'funnel', fromTab: 'funnel', matrixGroup: '' };
  const view = buildPancreasBiliaryFnaAlgoView(part.values, drawerState);
  assert.equal(view.badge, 'WHO 2023 Pancreaticobiliary FNA');
  assert.equal(view.activeMatrixGroup, 'neuroendocrine_spn_acinar');
  assert.equal(view.footer.hasOverride, true, 'form has Cat II while plasmacytoid PanNET derives Cat VII');

  let openedAtlas = null;
  let appliedPatch = null;
  let queuedHold = null;
  let chosenCard = null;

  renderPancreasBiliaryFnaAlgoDrawer(dom.container, {
    el: dom.el,
    part,
    schema,
    allRefs,
    drawerState,
    onOpenAtlasTarget: (hit, from) => { openedAtlas = { hit, from }; },
    onApplyPatch: (patch) => { appliedPatch = patch; },
    onQueueHold: (hold, rawD) => { queuedHold = { hold, rawD }; },
    onChooseMatrixCard: (card) => { chosenCard = card; },
  });

  assert.equal(dom.container.querySelectorAll('.cns-step-card').length, 4);
  dom.container.querySelector('.cns-plate-pill').click();
  assert.equal(openedAtlas.from, 'funnel');
  assert.ok(openedAtlas.hit.count >= 2);

  // Click Gate 3 "Apply derived WHO 2023 tier (VII)" pill
  const applyTierBtn = dom.container.querySelector('[data-quick-pill="apply_derived_who2023"]');
  assert.ok(applyTierBtn, 'Gate 3 renders Apply derived WHO 2023 tier pill');
  applyTierBtn.click();
  assert.deepEqual(appliedPatch, {
    adequacy: 'Adequate',
    category: WHO_CAT.VII,
    malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)',
    pannetGrade: 'WHO Grade 1 (Ki-67 <3%)',
  });

  // Click Gate 4 cell-block IHC toggle pill
  const netIhcPill = [...dom.container.querySelectorAll('.cns-quick-pill')].find((b) => b.textContent.includes('INSM1 / Syn / CgA +'));
  assert.ok(netIhcPill, 'Gate 4 renders INSM1 / Syn / CgA + quickPill');
  netIhcPill.click();
  assert.deepEqual(appliedPatch.pbIhc, ['INSM1 / synaptophysin / chromogranin A positive']);
  assert.equal(appliedPatch.category, WHO_CAT.VII);

  // Click Queue Hold button
  const holdBtn = dom.container.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn, 'Queue Hold button rendered');
  holdBtn.click();
  assert.ok(queuedHold.hold.recommendedIhc.includes('Synaptophysin'));
  assert.ok(queuedHold.hold.recommendedIhc.includes('Chromogranin A'));
  assert.ok(queuedHold.hold.recommendedIhc.includes('SSTR2A'));
  assert.ok(queuedHold.hold.recommendedIhc.every((m) => Boolean(findHospitalStain(m))));

  // Switch to Matrix tab and choose Solid pseudopapillary neoplasm
  drawerState.tab = 'matrix';
  part.values = {
    ...part.values,
    features: ['Branching papillary fronds with myxoid fibrovascular stalks', 'Nuclear grooves'],
    cystMolecular: 'CTNNB1 mutation detected',
  };
  renderPancreasBiliaryFnaAlgoDrawer(dom.container, {
    el: dom.el,
    part,
    schema,
    allRefs,
    drawerState,
    onChooseMatrixCard: (card) => { chosenCard = card; },
  });
  const spnCard = dom.container.querySelector('.cns-matrix-card[data-entity="Solid pseudopapillary neoplasm"]');
  assert.ok(spnCard, 'Solid pseudopapillary neoplasm card rendered in Matrix');
  assert.ok(spnCard.querySelector('.cns-fit-badge.is-fit'), '3/3 fit badge rendered on SPN card');
  spnCard.querySelector('.cns-choose-entity').click();
  assert.deepEqual(chosenCard.choosePatch, {
    adequacy: 'Adequate',
    category: WHO_CAT.VII,
    malignantDx: 'Solid pseudopapillary neoplasm',
  });
});
