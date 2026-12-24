// Breast FNA (IAC Yokohama / WHO) — unit tests, intake routing, Checks, reference galleries,
// golden fixtures, and Layout-B Slide-over Algorithmic Workstation verification.
// Regenerate fixtures deliberately with `node tests/breast_fna.test.js --update`.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createCase, generate, isVisible } from '../src/engine.js';
import { loadSchema, loadManifest } from '../src/registry.js';
import { parseIntake, matchParts, presetValues } from '../src/intake.js';
import { computeReadiness } from '../src/readiness.js';
import { findHospitalStain } from '../src/ihcinventory.js';
import { COMMON_SPECIAL_STAINS } from '../src/holdstains.js';
import generator, { YOKOHAMA } from '../generators/breast_fna.js';
import {
  BREAST_FNA_MATRIX_GROUPS,
  breastFnaAlgoSupported,
  toggleBreastFeaturePatch,
  toggleBreastIhcPatch,
  deriveBreastFna,
  buildBreastFnaMatrixCards,
  buildBreastFnaAlgoView,
  renderBreastFnaAlgoDrawer,
  resolveAtlasTarget,
} from '../src/breastfnaalgo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const FIX = path.join(here, 'fixtures', 'breast_fna');
const UPDATE = process.argv.includes('--update');

const schema = await loadSchema('breast_fna');
const manifest = await loadManifest();
const testManifest = manifest.some((t) => t.id === 'breast_fna')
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

test('breast_fna registration, British style, zero-ROSE invariant, and blank/default/legacy safety', () => {
  assert.equal(schema.id, 'breast_fna');
  assert.equal(schema.version, 1);
  assert.equal(schema.name, 'Breast FNA (IAC Yokohama)');
  assert.equal(schema.shortName, 'Breast \u00b7 FNA');
  assert.equal(schema.label, 'Breast FNA');
  assert.equal(schema.organ, 'Breast');
  assert.equal(schema.system, 'Cytology');
  assert.equal(schema.kind, 'cytology');
  assert.equal(schema.rank, 625);
  assert.equal(schema.generator, 'breast_fna');
  assert.equal(schema.maxParts, 4);
  assert.equal(schema.specimenNoun, 'aspirate');
  assert.equal(schema.style?.british, true);

  for (const rel of [
    'schemas/breast_fna.json',
    'generators/breast_fna.js',
    'src/breastfnaalgo.js',
    'docs/reference/breast_fna-morphology.md',
  ]) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.doesNotMatch(content, /\bROSE\b|rapid\s+on-?site/i, `${rel} contains zero ROSE wording`);
  }

  // Default case & example generate cleanly with single-paragraph microscopy and no (A) on 1-part
  const def = run();
  assert.deepEqual((def.issues || []).filter((i) => i.level === 'error'), []);
  assert.ok(!def.report.includes('(A)'));
  assert.ok(!def.microscopy.includes('\n'), 'default microscopy is strictly a single paragraph');
  assert.ok(!/undefined|null|\bNaN\b/.test(def.report));
  assert.equal(def.specimens, "Breast, left, 2 o'clock nodule, ultrasound-guided fine needle aspiration");
  assert.equal(
    def.macro,
    'Received are two air-dried and two alcohol-fixed smears and a needle rinse (blood-stained), processed as cytospin (1 slide) and cell block (1 block).'
  );
  assert.equal(
    def.diagnosis,
    "BREAST, left, 2 o'clock nodule, ultrasound-guided fine needle aspiration - FIBROADENOMA (IAC Yokohama C2: Benign)"
  );

  // Empty legacy saved values {} generate cleanly without throwing or leaking undefined/null/NaN
  const legacyCase = createCase(schema, 1);
  legacyCase.parts[0].values = {};
  const legacyOut = generate(schema, generator, legacyCase);
  assert.ok(legacyOut.report.includes('BREAST, ultrasound-guided fine needle aspiration - SEE MICROSCOPY'));
  assert.ok(!legacyOut.microscopy.includes('\n'));
  assert.ok(!/undefined|null|\bNaN\b/.test(legacyOut.report));

  // Not stated side & empty site omit cleanly; multi-part retains (A) and (B)
  const twoPart = createCase(schema, 2);
  twoPart.parts[0].values.side = 'Not stated';
  twoPart.parts[0].values.specimenName = '';
  twoPart.parts[1].values.side = 'Right';
  twoPart.parts[1].values.specimenName = "10 o'clock";
  const twoOut = generate(schema, generator, twoPart);
  assert.match(twoOut.specimens, /^\(A\) Breast, ultrasound-guided fine needle aspiration\n\(B\) Breast, right, 10 o'clock, ultrasound-guided fine needle aspiration$/);
  assert.match(twoOut.diagnosis, /^\(A\) BREAST, ultrasound-guided fine needle aspiration - FIBROADENOMA \(IAC Yokohama C2: Benign\)\n\(B\) BREAST, right, 10 o'clock, ultrasound-guided fine needle aspiration - FIBROADENOMA \(IAC Yokohama C2: Benign\)$/);

  // Untouched fresh case opens in Drafting readiness state
  const fresh = createCase(schema, 1);
  const readiness = computeReadiness({ caseState: fresh, schemas: [schema], userEdited: false });
  assert.equal(readiness.band, 'pending');
  assert.equal(readiness.label, 'Drafting');
});

test('IAC Yokohama C1-C5 diagnostic branches, cell-block biomarkers, and single-paragraph microscopy', () => {
  assert.deepEqual(Object.keys(YOKOHAMA), [
    'C1. Insufficient / inadequate',
    'C2. Benign',
    'C3. Atypical',
    'C4. Suspicious of malignancy',
    'C5. Malignant',
  ]);

  // C1: Insufficient solid mass (7-fragment cut-off never prints in microscopy or diagnosis)
  const c1 = run({
    adequacy: 'Inadequate',
    inadequacyReason: 'Fewer than seven epithelial tissue fragments in a solid mass',
    category: 'C1. Insufficient / inadequate',
    features: [],
  });
  assert.deepEqual(c1.issues.filter((i) => i.level === 'error'), []);
  assert.ok(!c1.microscopy.includes('\n'));
  assert.ok(c1.microscopy.includes('inadequate for evaluation (scant epithelial cellularity)'));
  assert.doesNotMatch(c1.microscopy, /seven|\b7\b|\d+%/i, 'no fragment cut-off or ROM in microscopy prose');
  assert.doesNotMatch(c1.diagnosis, /seven|\b7\b/i, 'no fragment cut-off in diagnosis');
  assert.equal(
    c1.diagnosis,
    "BREAST, left, 2 o'clock nodule, ultrasound-guided fine needle aspiration - INSUFFICIENT, SCANT EPITHELIAL CELLULARITY (IAC Yokohama C1: Insufficient)"
  );
  assert.match(c1.comment, /2\.6-4\.8%/);

  // C2: Resolved apocrine cyst
  const c2Cyst = run({
    side: 'Right',
    specimenName: "9 o'clock cyst",
    procedure: 'Cyst aspiration',
    clinicalPresentation: 'Cystic lesion (resolved post-aspiration)',
    rinse: 'Brown (cyst fluid)',
    adequacy: 'Adequate',
    category: 'C2. Benign',
    benignDx: 'Apocrine cyst / metaplasia',
    features: ['Apocrine metaplastic sheets', 'Foamy macrophages and proteinaceous cyst fluid'],
  });
  assert.deepEqual(c2Cyst.issues.filter((i) => i.level === 'error' || i.level === 'warn'), []);
  assert.ok(!c2Cyst.microscopy.includes('\n'));
  assert.ok(c2Cyst.microscopy.includes('Features are in keeping with apocrine cyst / metaplasia; there is no evidence of malignancy.'));
  assert.equal(
    c2Cyst.diagnosis,
    "BREAST, right, 9 o'clock cyst, cyst aspiration - APOCRINE CYST / METAPLASIA (IAC Yokohama C2: Benign)"
  );
  assert.match(c2Cyst.comment, /triple assessment/);

  // C3: Papillary neoplasm, Cellular fibroepithelial lesion, and lowercase `with` connector
  const c3Pap = run({
    specimenName: 'subareolar duct',
    procedure: 'Nipple discharge smear',
    rinse: 'None',
    cytospin: 0,
    cellBlock: 1,
    category: 'C3. Atypical',
    atypicalDx: 'Papillary neoplasm',
    features: ['Branching papillary fronds with fibrovascular cores'],
    breastFnaIhc: ['p63 / SMMHC / calponin myoepithelial positive'],
  });
  assert.ok(!c3Pap.microscopy.includes('\n'));
  assert.equal(c3Pap.macro, 'Received are two air-dried and two alcohol-fixed smears, processed as cell block (1 block).');
  assert.ok(c3Pap.microscopy.includes('Immunostaining on the cell block demonstrates retained myoepithelial staining on p63 / SMMHC / calponin.'));
  assert.equal(
    c3Pap.diagnosis,
    'BREAST, left, subareolar duct, nipple discharge smear - PAPILLARY NEOPLASM (IAC Yokohama C3: Atypical)'
  );
  assert.match(c3Pap.comment, /13-15\.7%/);

  const c3Fel = run({
    category: 'C3. Atypical',
    atypicalDx: 'Cellular fibroepithelial lesion (phyllodes tumour cannot be excluded)',
    features: ['Cohesive monolayered / staghorn ductal sheets', 'Hypercellular stromal fragments with stromal atypia'],
  });
  assert.equal(
    c3Fel.diagnosis,
    "BREAST, left, 2 o'clock nodule, ultrasound-guided fine needle aspiration - CELLULAR FIBROEPITHELIAL LESION (phyllodes tumour cannot be excluded) (IAC Yokohama C3: Atypical)"
  );

  const c3Mild = run({
    category: 'C3. Atypical',
    atypicalDx: 'Proliferative epithelial lesion with mild atypia',
    features: ['Cohesive monolayered / staghorn ductal sheets'],
  });
  assert.match(c3Mild.diagnosis, /PROLIFERATIVE EPITHELIAL LESION with MILD ATYPIA \(IAC Yokohama C3: Atypical\)/);

  // C4: Suspicious for lobular carcinoma
  const c4Ilc = run({
    side: 'Right',
    specimenName: "11 o'clock, 3 cm FN",
    adequacy: 'Adequate, limited by low cellularity',
    category: 'C4. Suspicious of malignancy',
    suspDx: 'Lobular carcinoma',
    features: [
      'Small uniform cells in single-file chains with intracytoplasmic lumina',
      'Discohesive intact single atypical epithelial cells',
    ],
    breastFnaIhc: ['E-cadherin lost (lobular phenotype)'],
  });
  assert.deepEqual(c4Ilc.issues.filter((i) => i.level === 'error'), []);
  assert.ok(!c4Ilc.microscopy.includes('\n'));
  assert.ok(c4Ilc.microscopy.includes('limited by low cellularity'));
  assert.ok(c4Ilc.microscopy.includes('loss of membranous E-cadherin expression'));
  assert.ok(c4Ilc.microscopy.includes('Features are suspicious for lobular carcinoma, but fall short of a definitive diagnosis.'));
  assert.equal(
    c4Ilc.diagnosis,
    "BREAST, right, 11 o'clock, 3 cm FN, ultrasound-guided fine needle aspiration - SUSPICIOUS FOR LOBULAR CARCINOMA (IAC Yokohama C4: Suspicious of malignancy)"
  );
  assert.match(c4Ilc.comment, /84\.6-97\.1%/);

  // C5: Breast carcinoma NST with cell-block ER+/PR+/HER2 1+, Ki-67, multi-line textareas collapsed to 1 paragraph
  const c5Nst = run({
    side: 'Left',
    specimenName: "11 o'clock, 2 cm FN",
    category: 'C5. Malignant',
    malignantDx: 'Breast carcinoma, no special type',
    features: [
      'Crowded three-dimensional clusters with loss of myoepithelial cells',
      'Discohesive intact single atypical epithelial cells',
      'High-grade nuclear pleomorphism',
      'Mitoses',
    ],
    breastFnaIhc: ['p63 / SMMHC / calponin myoepithelial lost', 'GATA3 positive'],
    erStatus: 'Positive',
    prStatus: 'Positive',
    her2Ihc: '1+ (negative)',
    ki67Pct: 18,
    additionalFindings: 'Focal calcific debris is noted.\nNo benign bare bipolar nuclei are seen.',
    ancillary: 'Internal positive controls are satisfactory.\nNo lymphovascular assessment is possible on cytology.',
  });
  assert.deepEqual(c5Nst.issues.filter((i) => i.level === 'error' || i.level === 'warn'), []);
  assert.ok(!c5Nst.microscopy.includes('\n'), 'multi-line textarea inputs collapse into the single microscopy paragraph');
  assert.ok(c5Nst.microscopy.includes('Immunostaining on the cell block demonstrates absence of myoepithelial staining on p63 / SMMHC / calponin and GATA3 positivity.'));
  assert.ok(c5Nst.microscopy.includes('Cell-block biomarker immunostaining shows the tumour cells to be ER-positive, PR-positive and HER2-negative (score 1+), with a Ki-67 proliferation index of 18%.'));
  assert.ok(c5Nst.microscopy.includes('Features are those of breast carcinoma of no special type.'));
  assert.doesNotMatch(c5Nst.microscopy, /99-100%|seven|\b7\b/i);
  assert.equal(
    c5Nst.diagnosis,
    "BREAST, left, 11 o'clock, 2 cm FN, ultrasound-guided fine needle aspiration - BREAST CARCINOMA, NO SPECIAL TYPE (IAC Yokohama C5: Malignant)"
  );
  assert.match(c5Nst.comment, /99-100%/);

  // C5: Mucinous carcinoma with HER2 2+ DISH requested & pending PR
  const c5Muc = run({
    category: 'C5. Malignant',
    malignantDx: 'Mucinous carcinoma',
    features: [
      'Abundant extracellular mucin',
      'Delicate branching capillaries traversing mucin',
      'Crowded three-dimensional clusters with loss of myoepithelial cells',
    ],
    erStatus: 'Positive',
    prStatus: 'Pending',
    her2Ihc: '2+ (equivocal, DISH requested)',
  });
  assert.ok(!c5Muc.microscopy.includes('\n'));
  assert.ok(c5Muc.microscopy.includes('ER-positive and HER2-equivocal (score 2+; dual ISH requested)'));
  assert.ok(c5Muc.microscopy.includes('Cell-block immunostaining for PR is pending.'));
  assert.ok(c5Muc.microscopy.includes('Features are those of mucinous carcinoma.'));
  assert.equal(
    c5Muc.diagnosis,
    "BREAST, left, 2 o'clock nodule, ultrasound-guided fine needle aspiration - MUCINOUS CARCINOMA (IAC Yokohama C5: Malignant)"
  );
});

test('validate surfaces IAC Yokohama C1 exceptions, C2 false-negative traps, C5 false-positive guards, and granulomatous mastitis info in Checks only', () => {
  // 1. Adequacy vs category mismatch
  const badAdeq = run({ adequacy: 'Inadequate', category: 'C2. Benign' });
  assert.ok(badAdeq.issues.some((i) => i.level === 'error' && /not C1/.test(i.message)));

  const warnC1Adeq = run({ adequacy: 'Adequate', category: 'C1. Insufficient / inadequate' });
  assert.ok(warnC1Adeq.issues.some((i) => i.level === 'warn' && /marked adequate/.test(i.message)));

  // 2. C1 Yokohama exception warnings (atypia on C1; resolved cyst with macrophages on C1)
  const c1WithAtypia = run({
    adequacy: 'Inadequate',
    category: 'C1. Insufficient / inadequate',
    features: ['Discohesive intact single atypical epithelial cells'],
  });
  assert.ok(c1WithAtypia.issues.some((i) => i.level === 'warn' && /any cytological atypia precludes C1/.test(i.message)));
  assert.doesNotMatch(c1WithAtypia.report, /precludes C1/);

  const c1ResolvedCyst = run({
    clinicalPresentation: 'Cystic lesion (resolved post-aspiration)',
    adequacy: 'Inadequate',
    category: 'C1. Insufficient / inadequate',
    features: ['Foamy macrophages and proteinaceous cyst fluid'],
  });
  assert.ok(c1ResolvedCyst.issues.some((i) => i.level === 'warn' && /completely resolves post-aspiration/.test(i.message)));
  assert.doesNotMatch(c1ResolvedCyst.report, /seven epithelial fragments/);

  // 3. C2 false-negative warnings (intact single atypical cells, chicken-wire vessels in mucin, lost myoepithelial IHC)
  for (const patch of [
    { features: ['Discohesive intact single atypical epithelial cells'] },
    { features: ['Abundant extracellular mucin', 'Delicate branching capillaries traversing mucin'] },
    { breastFnaIhc: ['p63 / SMMHC / calponin myoepithelial lost'] },
  ]) {
    const out = run({ category: 'C2. Benign', benignDx: 'Fibroadenoma', ...patch });
    assert.ok(out.issues.some((i) => i.level === 'warn' && /review for C3, C4 or C5/.test(i.message)));
    assert.doesNotMatch(out.report, /review for C3/);
  }

  // 4. C5 fibroadenoma & lactational false-positive guards
  const c5FaTrap = run({
    category: 'C5. Malignant',
    malignantDx: 'Breast carcinoma, no special type',
    features: [
      'Cohesive monolayered / staghorn ductal sheets',
      'Numerous bare bipolar oval myoepithelial nuclei',
      'Fibromyxoid stromal fragments',
    ],
  });
  assert.ok(c5FaTrap.issues.some((i) => i.level === 'warn' && /False-positive guard.*fibroadenoma/i.test(i.message)));
  assert.doesNotMatch(c5FaTrap.report, /False-positive guard/);

  const c5LactTrap = run({
    category: 'C5. Malignant',
    malignantDx: 'Breast carcinoma, no special type',
    features: ['Fragile vacuolated cytoplasm with lipid-rich background (lactational)'],
  });
  assert.ok(c5LactTrap.issues.some((i) => i.level === 'warn' && /Lactational false-positive guard/i.test(i.message)));

  // 5. Granulomatous mastitis ZN / GMS / Corynebacterium Gram check -> info, cleared when recorded
  const granUnstained = run({
    category: 'C2. Benign',
    benignDx: 'Granulomatous mastitis',
    features: ['Epithelioid granulomas', 'Acute inflammatory exudate (neutrophils)'],
  });
  assert.ok(granUnstained.issues.some((i) => i.level === 'info' && /ZN, GMS and Gram.*Corynebacterium/i.test(i.message)));
  assert.doesNotMatch(granUnstained.report, /Corynebacterium/);

  const granStained = run({
    category: 'C2. Benign',
    benignDx: 'Granulomatous mastitis',
    features: ['Epithelioid granulomas'],
    ancillary: 'Cell-block ZN, GMS and Gram stains are negative for acid-fast bacilli, fungi and coryneform bacteria',
  });
  assert.ok(!granStained.issues.some((i) => /Corynebacterium/i.test(i.message)));
});

test('intake routes breast FNA, cyst aspirate and nipple discharge lines with clockSite + sideFromText and excludes biopsies, margins, WLE and HER2 DISH', () => {
  // Positive LIS triples & non-triples
  const p1 = route('Breast, L11H, 2cm FN, FNA');
  assert.equal(p1.templateId, 'breast_fna');
  assert.equal(p1.tier, 'confident');
  const pv1 = preset('Breast, L11H, 2cm FN, FNA');
  assert.equal(pv1.side, 'Left');
  assert.equal(pv1.specimenName, "11 o'clock, 2 cm FN");
  assert.equal(pv1.procedure, 'Fine needle aspiration');

  const pvTripleShort = preset('Breast, L11H, FNA');
  assert.equal(route('Breast, L11H, FNA').templateId, 'breast_fna');
  assert.equal(pvTripleShort.side, 'Left');
  assert.equal(pvTripleShort.specimenName, "11 o'clock");

  const pvRange = preset('Breast, R2-3H, 3 cm FN, aspirate');
  assert.equal(route('Breast, R2-3H, 3 cm FN, aspirate').templateId, 'breast_fna');
  assert.equal(pvRange.side, 'Right');
  assert.equal(pvRange.specimenName, "2-3 o'clock, 3 cm FN");

  const pvNonTriple = preset('Left breast lump, FNA');
  assert.equal(route('Left breast lump, FNA').templateId, 'breast_fna');
  assert.equal(pvNonTriple.side, 'Left');
  assert.equal(pvNonTriple.procedure, 'Fine needle aspiration');

  const pvNipple = preset('Right nipple discharge, smear');
  assert.equal(route('Right nipple discharge, smear').templateId, 'breast_fna');
  assert.equal(pvNipple.side, 'Right');
  assert.equal(pvNipple.procedure, 'Nipple discharge smear');

  const pvUsg = preset("Left breast, 2 o'clock, USG-guided FNA");
  assert.equal(route("Left breast, 2 o'clock, USG-guided FNA").templateId, 'breast_fna');
  assert.equal(pvUsg.side, 'Left');
  assert.equal(pvUsg.specimenName, "2 o'clock");
  assert.equal(pvUsg.procedure, 'Ultrasound-guided fine needle aspiration');

  const pvCyst = preset('Right breast cyst fluid, aspiration');
  assert.equal(route('Right breast cyst fluid, aspiration').templateId, 'breast_fna');
  assert.equal(pvCyst.side, 'Right');
  assert.equal(pvCyst.procedure, 'Cyst aspiration');

  // Unsided line sets side to "Not stated" via sideFromText: true
  const pvUnsided = preset('Breast, subareolar nodule, FNA');
  assert.equal(route('Breast, subareolar nodule, FNA').templateId, 'breast_fna');
  assert.equal(pvUnsided.side, 'Not stated');
  assert.equal(pvUnsided.specimenName, 'subareolar');

  // Strict negative guards — must NEVER route to breast_fna (even if clinical history mentions prior FNA)
  for (const [line, expectedNotBreastFna] of [
    ['Breast, left 11H, core biopsy', 'breast_biopsy'],
    ['Breast, R2H, vacuum-assisted biopsy', 'breast_biopsy'],
    ['Breast, left superior margin', 'breast_excision'],
    ['Left breast WLE', 'breast_excision'],
    ['Breast, HER-2 DISH', 'breast_biomarkers'],
    ["Breast, left 8 o'clock, 2 cm FN, core biopsy, paraffin block (26BX-012345), for HER-2 DISH test", 'breast_biomarkers'],
    ['Breast, sentinel lymph node, biopsy', 'lymph_node'],
    ['Breast, superior margin, frozen section', 'frozen_section'],
    ['Lymph node, left axilla, FNA', 'lymph_node_fna'],
  ]) {
    const m = route(line, 'Previous breast FNA C4');
    assert.notEqual(m.templateId, 'breast_fna', `${line} must never route to breast_fna`);
    assert.equal(m.templateId, expectedNotBreastFna, line);
  }
});

test('breast_fna reference galleries have verified <=150 KB single-frame micrographs, CC licences, https URLs and zero orphan files', () => {
  const fieldsById = new Map(schema.fields.map((f) => [f.id, f]));
  const expectedGalleryFields = ['category', 'benignDx', 'malignantDx', 'features'];
  const dir = 'assets/reference/breast_fna/';
  const referencedInDir = new Set();
  let totalPlacements = 0;

  assert.ok(fieldsById.get('category').reference.groups.length >= 5, 'category has >= 5 illustrated Yokohama groups');

  for (const fid of expectedGalleryFields) {
    const f = fieldsById.get(fid);
    assert.ok(f && f.reference, `${fid} carries a reference gallery`);
    assert.ok(Array.isArray(f.reference.groups) && f.reference.groups.length >= 4, `${fid} has >= 4 groups`);
    for (const grp of f.reference.groups) {
      assert.ok(grp.heading, `${fid} group heading`);
      assert.ok(Array.isArray(grp.images) && grp.images.length >= 2, `${fid} "${grp.heading}" is illustrated`);
      for (const im of grp.images) {
        const fullPath = path.join(root, im.src);
        assert.ok(fs.existsSync(fullPath), `${im.src} exists on disk`);
        const size = fs.statSync(fullPath).size;
        assert.ok(size > 0 && size <= 150 * 1024, `${im.src} is <= 150 KB (${size} bytes)`);
        assert.ok(hasValidImageMagic(fullPath), `${im.src} has valid JPEG/PNG/WEBP magic bytes`);
        assert.ok(im.caption && im.credit, `${im.src} has caption and credit`);
        assert.match(im.license, /^(CC0|CC BY|Public domain)/i, `${im.src} carries open CC licence`);
        assert.match(im.url, /^https:\/\//, `${im.src} carries https source URL`);
        if (im.src.startsWith(dir)) referencedInDir.add(im.src.slice(dir.length));
        totalPlacements += 1;
      }
    }
  }

  assert.ok(totalPlacements >= 35, `breast_fna galleries hold ${totalPlacements} placements`);
  const actualDirFiles = fs.readdirSync(path.join(root, dir)).sort();
  assert.deepEqual([...referencedInDir].sort(), actualDirFiles, 'zero orphan files in assets/reference/breast_fna/');
});

test('5 golden fixtures under tests/fixtures/breast_fna reproduce byte-for-byte', () => {
  fs.mkdirSync(FIX, { recursive: true });
  const cases = [
    ['01-c1-insufficient-solid-mass', {
      side: 'Left',
      specimenName: "3 o'clock nodule",
      procedure: 'Ultrasound-guided fine needle aspiration',
      clinicalPresentation: 'Solid mass / nodule',
      adequacy: 'Inadequate',
      inadequacyReason: 'Fewer than seven epithelial tissue fragments in a solid mass',
      category: 'C1. Insufficient / inadequate',
      features: [],
    }],
    ['02-c2-fibroadenoma', {
      side: 'Left',
      specimenName: "2 o'clock nodule",
      procedure: 'Ultrasound-guided fine needle aspiration',
      clinicalPresentation: 'Solid mass / nodule',
      adequacy: 'Adequate',
      category: 'C2. Benign',
      benignDx: 'Fibroadenoma',
      features: [
        'Cohesive monolayered / staghorn ductal sheets',
        'Numerous bare bipolar oval myoepithelial nuclei',
        'Fibromyxoid stromal fragments',
      ],
    }],
    ['03-c3-papillary-neoplasm', {
      side: 'Right',
      specimenName: 'subareolar duct',
      procedure: 'Ultrasound-guided fine needle aspiration',
      clinicalPresentation: 'Nipple discharge',
      adequacy: 'Adequate',
      category: 'C3. Atypical',
      atypicalDx: 'Papillary neoplasm',
      features: [
        'Branching papillary fronds with fibrovascular cores',
        'Overlying myoepithelial cells on epithelial clusters',
      ],
      breastFnaIhc: ['p63 / SMMHC / calponin myoepithelial positive'],
    }],
    ['04-c4-suspicious-lobular', {
      side: 'Right',
      specimenName: "10 o'clock, 3 cm FN",
      procedure: 'Ultrasound-guided fine needle aspiration',
      clinicalPresentation: 'Solid mass / nodule',
      adequacy: 'Adequate, limited by low cellularity',
      category: 'C4. Suspicious of malignancy',
      suspDx: 'Lobular carcinoma',
      features: [
        'Small uniform cells in single-file chains with intracytoplasmic lumina',
        'Discohesive intact single atypical epithelial cells',
      ],
      breastFnaIhc: ['E-cadherin lost (lobular phenotype)'],
    }],
    ['05-c5-carcinoma-nst-cellblock-biomarkers', {
      side: 'Left',
      specimenName: "11 o'clock, 2 cm FN",
      procedure: 'Ultrasound-guided fine needle aspiration',
      clinicalPresentation: 'Solid mass / nodule',
      adequacy: 'Adequate',
      category: 'C5. Malignant',
      malignantDx: 'Breast carcinoma, no special type',
      features: [
        'Crowded three-dimensional clusters with loss of myoepithelial cells',
        'Discohesive intact single atypical epithelial cells',
        'High-grade nuclear pleomorphism',
        'Mitoses',
      ],
      breastFnaIhc: ['p63 / SMMHC / calponin myoepithelial lost', 'GATA3 positive'],
      erStatus: 'Positive',
      prStatus: 'Positive',
      her2Ihc: '1+ (negative)',
      ki67Pct: 20,
    }],
  ];

  for (const [name, values] of cases) {
    const out = run(values);
    const file = path.join(FIX, `${name}.json`);
    const current = { templateId: 'breast_fna', values, report: out.report };
    if (UPDATE || !fs.existsSync(file)) {
      fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n');
    }
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(out.report, saved.report, `${file} changed; re-run with --update only after a deliberate wording change`);
  }
});

test('src/breastfnaalgo.js: zero-DOM, British English, 4 Yokohama gates, 19-card 5-group Matrix, QMH stain audit, and JSDOM Layout-B drawer', () => {
  const algoSrc = fs.readFileSync(path.join(root, 'src/breastfnaalgo.js'), 'utf8');
  assert.doesNotMatch(algoSrc, /\b(?:document|window)\b/, 'src/breastfnaalgo.js has zero global document/window references');

  const usSpellingRe = /\b(tumors?|hyalinized|necrotizing|hemorrhag\w*|mucocele|characterize[sd]?|centers\b|color\b|gray\b|hybridization|estrogen)\b/i;
  assert.doesNotMatch(algoSrc, usSpellingRe, 'src/breastfnaalgo.js uses strict British English');

  assert.equal(breastFnaAlgoSupported('breast_fna'), true);
  assert.equal(breastFnaAlgoSupported(schema), true);
  assert.equal(breastFnaAlgoSupported('thyroid_fna'), false);

  // Atomic multiselect helpers preserve canonical schema order and clear mutually exclusive IHC options
  const fp = toggleBreastFeaturePatch(
    { features: ['Mitoses'] },
    ['Cohesive monolayered / staghorn ductal sheets', 'Fibromyxoid stromal fragments']
  );
  assert.deepEqual(fp.features, [
    'Cohesive monolayered / staghorn ductal sheets',
    'Fibromyxoid stromal fragments',
    'Mitoses',
  ]);

  const ip1 = toggleBreastIhcPatch({}, 'p63 / SMMHC / calponin myoepithelial positive', ['p63 / SMMHC / calponin myoepithelial lost']);
  assert.deepEqual(ip1.breastFnaIhc, ['p63 / SMMHC / calponin myoepithelial positive']);
  const ip2 = toggleBreastIhcPatch(ip1, 'p63 / SMMHC / calponin myoepithelial lost', ['p63 / SMMHC / calponin myoepithelial positive']);
  assert.deepEqual(ip2.breastFnaIhc, ['p63 / SMMHC / calponin myoepithelial lost']);

  // 4 exact Gate IDs & Yokohama derivations
  const faDer = deriveBreastFna(schema.example.parts[0].values);
  assert.deepEqual(faDer.funnelSteps.map((s) => s.id), [
    'yokohama_adequacy_exceptions',
    'myoepithelial_cohesion_gate',
    'yokohama_pitfall_traps',
    'cellblock_biomarkers_rom',
  ]);
  assert.ok(faDer.funnelSteps.every((s) => s.state === 'settled'));
  assert.equal(faDer.yokohamaCode, 'C2');
  assert.equal(faDer.matchedMatrixGroup, 'fibroepithelial_spectrum');

  // Mucinous + chicken-wire vessels trap under C2 -> flags Gate 3 conflict & derives C5 Mucinous carcinoma
  const mucTrap = deriveBreastFna({
    adequacy: 'Adequate',
    category: 'C2. Benign',
    benignDx: 'Benign cyst contents',
    features: ['Abundant extracellular mucin', 'Delicate branching capillaries traversing mucin'],
  });
  assert.equal(mucTrap.tierMatchesDerived, false);
  assert.equal(mucTrap.derivedRecommendation.category, 'C5. Malignant');
  assert.equal(mucTrap.derivedRecommendation.subDx, 'Mucinous carcinoma');
  assert.equal(mucTrap.funnelSteps[2].state, 'next');

  // C1 atypia override -> Gate 1 unsettled & derives C4 Suspicious
  const c1Override = deriveBreastFna({
    adequacy: 'Inadequate',
    category: 'C1. Insufficient / inadequate',
    features: ['Discohesive intact single atypical epithelial cells'],
  });
  assert.equal(c1Override.funnelSteps[0].state, 'next');
  assert.equal(c1Override.derivedRecommendation.category, 'C4. Suspicious of malignancy');

  // QMH stain inventory & COMMON_SPECIAL_STAINS audit across every work-up branch
  const workupBranches = [
    { category: 'C2. Benign', benignDx: 'Granulomatous mastitis', features: ['Epithelioid granulomas'], cellBlock: 1 },
    { category: 'C3. Atypical', atypicalDx: 'Papillary neoplasm', features: ['Branching papillary fronds with fibrovascular cores'], cellBlock: 1 },
    { category: 'C3. Atypical', atypicalDx: 'Proliferative epithelial lesion with mild atypia', cellBlock: 1 },
    { category: 'C3. Atypical', atypicalDx: 'Mucinous lesion of uncertain nature', features: ['Abundant extracellular mucin'], cellBlock: 1 },
    { category: 'C4. Suspicious of malignancy', suspDx: 'Lobular carcinoma', cellBlock: 1 },
    { category: 'C4. Suspicious of malignancy', suspDx: 'Invasive breast carcinoma', cellBlock: 1 },
    { category: 'C5. Malignant', malignantDx: 'Breast carcinoma, no special type', cellBlock: 1 },
    { category: 'C5. Malignant', malignantDx: 'Invasive lobular carcinoma', cellBlock: 1 },
    { category: 'C5. Malignant', malignantDx: 'Apocrine carcinoma', cellBlock: 1 },
    { category: 'C5. Malignant', malignantDx: 'Metaplastic carcinoma', cellBlock: 1 },
    { category: 'C5. Malignant', malignantDx: 'Lymphoma', cellBlock: 1 },
    { category: 'C5. Malignant', malignantDx: 'Metastatic carcinoma', cellBlock: 1 },
  ];
  for (const br of workupBranches) {
    const d = deriveBreastFna(br);
    assert.ok(d.recommendedIhc.length + d.recommendedSpecial.length > 0, `branch ${JSON.stringify(br)} queues stains`);
    for (const m of d.recommendedIhc) {
      const hit = findHospitalStain(m);
      assert.ok(hit, `${m} resolves in QMH ihcinventory.js`);
      assert.equal(hit.displayName, m, `${m} uses exact QMH standard displayName`);
    }
    for (const sp of d.recommendedSpecial) {
      assert.ok(SPECIAL_NAMES.has(sp), `${sp} resolves in COMMON_SPECIAL_STAINS`);
    }
  }

  // 5 Matrix groups & 19 cards: every card has >=3 criteria, resolved atlasTarget, and schema-valid choosePatch
  assert.deepEqual(BREAST_FNA_MATRIX_GROUPS.map((g) => g.id), [
    'fibroepithelial_spectrum',
    'cyst_inflammatory_lactational',
    'proliferative_papillary_c3',
    'mucinous_lobular_special',
    'carcinoma_nst_highgrade',
  ]);

  const allRefs = refsForSchema(schema);
  const fieldsById = new Map(schema.fields.map((f) => [f.id, f]));
  let totalCards = 0;
  for (const grp of BREAST_FNA_MATRIX_GROUPS) {
    const cards = buildBreastFnaMatrixCards(grp.id, schema.example.parts[0].values);
    assert.ok(cards.length >= 3, `${grp.id} has >= 3 cards`);
    totalCards += cards.length;
    for (const card of cards) {
      assert.ok(card.criteria.length >= 3, `${card.entity} has >= 3 live criteria`);
      const hit = resolveAtlasTarget(card.atlasTarget, allRefs);
      assert.ok(hit && hit.count >= 2, `${card.entity} atlasTarget resolves to >= 2 plates`);
      for (const [fid, val] of Object.entries(card.choosePatch)) {
        const f = fieldsById.get(fid);
        assert.ok(f, `${card.entity} choosePatch field ${fid} exists in schema`);
        if (Array.isArray(f.options)) {
          assert.ok(f.options.includes(val), `${card.entity} choosePatch ${fid}="${val}" is a valid schema option`);
        }
        assert.equal(isVisible(f, { ...schema.example.parts[0].values, ...card.choosePatch }), true);
      }
      const patchedOut = run(card.choosePatch);
      assert.deepEqual(patchedOut.issues.filter((i) => i.level === 'error'), [], `${card.entity} choosePatch generates 0 errors`);
    }
  }
  assert.ok(totalCards >= 16, `expected >= 16 matrix cards, got ${totalCards}`);

  // Layout-B JSDOM drawer rendering across Funnel, quickPills, Queue Hold, and Matrix tabs
  const { el, container } = makeDomHelper();
  const part = {
    label: 'A',
    values: {
      ...schema.example.parts[0].values,
      category: 'C5. Malignant',
      malignantDx: 'Breast carcinoma, no special type',
      features: [
        'Crowded three-dimensional clusters with loss of myoepithelial cells',
        'Discohesive intact single atypical epithelial cells',
        'High-grade nuclear pleomorphism',
      ],
    },
  };
  const drawerState = { tab: 'funnel', fromTab: 'funnel', matrixGroup: '' };
  const view = buildBreastFnaAlgoView(part.values, drawerState);
  assert.equal(view.badge, 'IAC Yokohama Breast FNA');
  assert.equal(view.activeMatrixGroup, 'carcinoma_nst_highgrade');

  let openedAtlas = null;
  let appliedPatch = null;
  let queuedHold = null;
  let chosenCard = null;

  renderBreastFnaAlgoDrawer(container, {
    el,
    part,
    schema,
    allRefs,
    drawerState,
    onOpenAtlasTarget: (hit, from) => { openedAtlas = { hit, from }; },
    onApplyPatch: (patch) => { appliedPatch = patch; },
    onQueueHold: (hold, rawD) => { queuedHold = { hold, rawD }; },
    onChooseMatrixCard: (card) => { chosenCard = card; },
  });

  assert.equal(container.querySelectorAll('.cns-step-card').length, 4);
  assert.equal(container.querySelector('.cns-algo-badge').textContent, 'IAC Yokohama Breast FNA');

  container.querySelector('.cns-plate-pill').click();
  assert.equal(openedAtlas.from, 'funnel');
  assert.ok(openedAtlas.hit.count >= 2);

  const erPosPill = [...container.querySelectorAll('.cns-quick-pill')].find((b) => b.textContent === 'ER +');
  assert.ok(erPosPill, 'Gate 4 renders ER + quickPill');
  erPosPill.click();
  assert.deepEqual(appliedPatch, { erStatus: 'Positive' });

  const holdBtn = container.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn, 'Queue Hold button rendered when C5 cell-block receptors are unrecorded');
  holdBtn.click();
  assert.deepEqual(queuedHold.hold.recommendedIhc, ['ER', 'PR', 'HER2', 'Ki-67', 'GATA3']);

  // Switch to Matrix tab and select Breast carcinoma, no special type
  drawerState.tab = 'matrix';
  renderBreastFnaAlgoDrawer(container, {
    el,
    part,
    schema,
    allRefs,
    drawerState,
    onChooseMatrixCard: (card) => { chosenCard = card; },
  });
  const nstCard = container.querySelector('.cns-matrix-card[data-entity="Breast carcinoma, no special type"]');
  assert.ok(nstCard, 'NST card rendered in carcinoma_nst_highgrade matrix group');
  assert.ok(nstCard.querySelector('.cns-fit-badge.is-fit'), 'NST card shows positive 3/3 fit badge');
  nstCard.querySelector('.cns-choose-entity').click();
  assert.deepEqual(chosenCard.choosePatch, {
    adequacy: 'Adequate',
    category: 'C5. Malignant',
    malignantDx: 'Breast carcinoma, no special type',
  });
});
