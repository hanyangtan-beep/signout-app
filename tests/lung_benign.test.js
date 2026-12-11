// Lung — non-neoplastic / benign resection.
// Grounding: docs/reference/lung_benign-morphology.md (WHO 5th Thoracic Tumours,
// Stocker CPAM/sequestration classification, RCPath Thoracic Tissue Pathways).
// Wording is deliberate; update the strings only on purpose.
// Fixtures: tests/fixtures/lung_benign/*.json (golden; --update only after a deliberate change).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, generate, isVisible, applyLinkedDefaults } from '../src/engine.js';
import { parseIntake, matchParts, presetValues } from '../src/intake.js';
import { extractMacro } from '../src/macroparse.js';
import { rowGroups, rankTemplates } from '../src/picker.js';
import { iconIdFor } from '../src/organicons.js';
import { loadAll, loadManifest } from '../src/registry.js';
import { reportSections, ruleChecks } from '../src/proofread.js';
import {
  CAT_MALFORM, CAT_BULLA, CAT_INFECT, CAT_TUMOUR, CAT_VASC, CAT_DESC,
  MAL_NONE, MAL_CA, MAL_NET, MAL_AAH, cmDimsToMm, UPGRADE_TO
} from '../generators/lung_benign.js';

const registry = await loadAll();
const manifest = await loadManifest();
const t = registry.lung_benign;
const schema = t.schema;
const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures', 'lung_benign');
const UPDATE = process.argv.includes('--update');
const EXAMPLE = schema.example.parts[0].values;

const one = (values) => {
  const c = createCase(schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  return c;
};
const run = (values, options = {}) => {
  const c = one(values);
  c.options = { ...c.options, ...options };
  return generate(schema, t.generator, c);
};
const example = () => ({ ...JSON.parse(JSON.stringify(schema.example)), schemaId: schema.id });
const visible = (values) => schema.fields.filter((f) => isVisible(f, { ...one({}).parts[0].values, ...values })).map((f) => f.id);

const EXTRALOBAR_HYBRID = {
  procedure: 'Sequestrectomy',
  side: 'Left',
  lobe: 'Extralobar / separate thoracic mass',
  weight: '42',
  dimensions: '6.5 x 4.5 x 3.0',
  pleuralSurface: 'Separate complete visceral pleural investment (extralobar)',
  cutSurface: 'Multiple thin-walled cysts (CPAM-like)',
  aberrantVesselGross: 'Identified — systemic feeding artery present',
  lesionSizeCm: '1.2',
  blocks: '4',
  blockScheme: 'Representative sections',
  category: CAT_MALFORM,
  malformType: 'Hybrid lesion (bronchopulmonary sequestration with CPAM type 2)',
  systemicArtery: 'Present (unremarkable elastic artery)',
  malformFeatures: [
    'Separate complete visceral pleural investment',
    'No cytological atypia or cambium-like mesenchymal proliferation'
  ],
  mucinousProlif: 'Absent',
  backgroundLung: 'Not sampled',
  margins: 'Not applicable',
  lymphNodes: 'Not identified / not sampled',
  malignancy: MAL_NONE
};

const BULLECTOMY = {
  procedure: 'Bullectomy',
  side: 'Right',
  lobe: 'Upper lobe',
  dimensions: '5.5 x 3.0 x 1.5',
  pleuralSurface: 'Subpleural blebs / bullae',
  cutSurface: 'Emphysematous parenchyma with subpleural bullae',
  lesionSizeCm: '2.4',
  blocks: '2',
  blockScheme: 'All embedded',
  category: CAT_BULLA,
  bullaPattern: 'Apical subpleural scarring with blebs (spontaneous pneumothorax)',
  bullaFeatures: [
    'Visceral pleural fibrosis',
    'Reactive eosinophilic pleuritis',
    'No granulomas, Langerhans cell histiocytosis or LAM cells'
  ],
  backgroundLung: 'Emphysematous change',
  margins: 'Unremarkable / clear',
  lymphNodes: 'Not identified / not sampled',
  malignancy: MAL_NONE
};

const ASPERGILLOMA = {
  procedure: 'Lobectomy',
  side: 'Right',
  lobe: 'Upper lobe',
  weight: '210',
  dimensions: '14.5 x 9.0 x 5.5',
  pleuralSurface: 'Fibrous adhesions / thickened pleura',
  cutSurface: 'Cavitary lesion containing friable brown-grey fungal ball (mycetoma)',
  lesionSizeCm: '4.2',
  blocks: '6',
  blockScheme: 'Representative sections',
  category: CAT_INFECT,
  infectPattern: 'Aspergilloma (fungal ball / mycetoma)',
  infectFeatures: [
    'Bronchial dilatation with chronic mural inflammation',
    'Septate acute-angle branching fungal hyphae (Aspergillus-type)',
    'No fungal tissue invasion or angioinvasion'
  ],
  specialStains: 'Fungal hyphae identified (GMS / PAS positive), non-invasive',
  backgroundLung: 'Anthracosis and smoking-related change',
  margins: 'Unremarkable / clear',
  lymphNodes: 'Anthracotic and reactive, negative for malignancy',
  malignancy: MAL_NONE
};

const HAMARTOMA = {
  procedure: 'Wedge resection',
  side: 'Right',
  lobe: 'Middle lobe',
  weight: '28',
  dimensions: '5.0 x 3.5 x 2.5',
  pleuralSurface: 'Smooth and glistening',
  cutSurface: 'Well-circumscribed glistening lobulated cartilaginous nodule',
  lesionSizeCm: '1.8',
  blocks: '3',
  blockScheme: 'Representative sections',
  category: CAT_TUMOUR,
  benignTumourType: 'Pulmonary hamartoma',
  tumourSizeMm: '18',
  tumourMargin: 'Clear (completely excised)',
  tumourAtypia: 'Absent',
  tumourIhc: [],
  backgroundLung: 'Unremarkable',
  margins: 'Unremarkable / clear',
  lymphNodes: 'Not identified / not sampled',
  malignancy: MAL_NONE
};

test('template is registered under Thoracic benign resection with Lung label and lung icon', () => {
  assert.ok(t, 'registry has lung_benign');
  assert.equal(schema.system, 'Thoracic');
  assert.equal(schema.kind, 'benign resection');
  assert.equal(schema.label, 'Lung');
  assert.equal(schema.organ, 'LUNG');
  assert.ok(schema.shortName.includes('·'), 'shortName is "Organ · procedure"');
  assert.equal(schema.style.british, true);
  assert.equal(iconIdFor(schema), 'lung');
  const planned = JSON.parse(fs.readFileSync(path.join(here, '..', 'templates', 'planned.json'), 'utf8')).planned;
  const group = rowGroups(manifest, planned, 'bottom').find((g) => g.items.some((i) => i.id === 'lung_benign'));
  assert.ok(group, 'in Resections & frozen row');
  assert.equal(group.system, 'Thoracic');
  assert.equal(rankTemplates(manifest, 'Lung Ca')[0]?.id, 'lung_carcinoma', 'Lung Ca stays #1 in Command Palette');
  assert.equal(rankTemplates(manifest, 'sequestration')[0]?.id, 'lung_benign', 'sequestration ranks lung_benign #1');
  assert.equal(rankTemplates(manifest, 'lung sequestrum')[0]?.id, 'lung_benign', 'lung sequestrum ranks lung_benign #1');
});

test('the example intralobar sequestration case renders cleanly with zero issues', () => {
  const c = example();
  c.options = { ...c.options, includeHeader: true };
  const r = generate(schema, t.generator, c);
  for (const h of [/SPECIMENS?:/, /MACROSCOPIC DESCRIPTION:/, /BLOCK KEY:/, /MICROSCOPIC EXAMINATION:/, /DIAGNOSIS:/]) {
    assert.match(r.report, h);
  }
  assert.equal(r.specimens, 'Lung, left lower lobe, lobectomy');
  assert.match(r.macro, /^Received in formalin is a left lower lobe lobectomy specimen weighing 165 g and measuring 12\.0 x 8\.5 x 4\.5 cm\./);
  assert.match(r.macro, /A clipped\/ligated aberrant systemic feeding artery is identified\./);
  assert.equal(r.blockKey, '(1) Bronchial and vascular resection margins. (2) Aberrant systemic feeding artery. (3-5) Sequestered lung parenchyma, representative sections.');
  assert.match(r.microscopy, /intralobar bronchopulmonary sequestration/i);
  assert.match(r.microscopy, /thick-walled aberrant systemic elastic artery/);
  assert.match(r.microscopy, /There is no evidence of malignancy\.$/);
  assert.equal(r.diagnosis, 'LUNG, left lower lobe, lobectomy - INTRALOBAR BRONCHOPULMONARY SEQUESTRATION');
  assert.deepEqual(r.issues, []);
});

test('sequestration, hybrid lesion, CPAM types 1 & 4, and bronchogenic cyst branches and checks', () => {
  const hybrid = run(EXTRALOBAR_HYBRID);
  assert.equal(hybrid.specimens, 'Lung, left extralobar, sequestrectomy');
  assert.match(hybrid.macro, /invested by its own separate, complete visceral pleura/);
  assert.equal(hybrid.blockKey, '(1) Vascular pedicle (aberrant systemic feeding artery). (2-4) Sequestered lung parenchyma, representative sections.');
  assert.equal(hybrid.diagnosis, 'LUNG, left extralobar, sequestrectomy - BRONCHOPULMONARY SEQUESTRATION with CPAM TYPE 2-LIKE FEATURES (HYBRID LESION)');
  assert.deepEqual(hybrid.issues, []);

  // Sequestration with no vessel sampled triggers check + imaging correlation snippet
  const noVessel = run({
    ...EXAMPLE,
    aberrantVesselGross: 'Not identified / not stated',
    systemicArtery: 'Not sampled / not identified histologically (correlate with imaging)'
  });
  assert.ok(noVessel.issues.some((i) => i.level === 'warn' && i.field === 'systemicArtery'));
  assert.match(noVessel.comment, /preoperative CT angiography/);

  // Sequestration with secondary aspergilloma
  const seqAsp = run({
    ...EXAMPLE,
    malformFeatures: [...EXAMPLE.malformFeatures, 'Fungal colonisation / aspergilloma']
  });
  assert.equal(seqAsp.diagnosis, 'LUNG, left lower lobe, lobectomy - INTRALOBAR BRONCHOPULMONARY SEQUESTRATION with SECONDARY ASPERGILLOMA');

  // CPAM type 1 with extensive mucinous proliferation -> warning + snippet (KRAS warning stays in Checks, never in prose!)
  const cpam1 = run({
    side: 'Right', lobe: 'Lower lobe', dimensions: '10 x 7 x 4',
    category: CAT_MALFORM,
    malformType: 'Congenital pulmonary airway malformation (CPAM), type 1',
    mucinousProlif: 'Extensive mucinous proliferation — see comment'
  });
  assert.match(cpam1.diagnosis, /CONGENITAL PULMONARY AIRWAY MALFORMATION \(CPAM\), TYPE 1; extensive mucinous epithelial proliferation; see comment/);
  assert.ok(cpam1.issues.some((i) => i.level === 'warn' && i.field === 'mucinousProlif' && /KRAS/.test(i.message)));
  assert.ok(!/KRAS/.test(cpam1.microscopy), 'textbook gene pitfall stays in Checks, never in microscopy prose');
  assert.match(cpam1.comment, /invasive mucinous adenocarcinoma/);

  // CPAM type 4 -> DICER1/PPB warning + snippet
  const cpam4 = run({
    side: 'Left', lobe: 'Upper lobe', dimensions: '8 x 6 x 3',
    category: CAT_MALFORM,
    malformType: 'Congenital pulmonary airway malformation (CPAM), type 4'
  });
  assert.ok(cpam4.issues.some((i) => i.level === 'warn' && i.field === 'malformType' && /pleuropulmonary blastoma|PPB/.test(i.message)));
  assert.match(cpam4.comment, /pleuropulmonary blastoma/);

  // Bronchogenic cyst excision hides weight, backgroundLung, margins
  const cyst = run({
    procedure: 'Cyst excision', side: 'Right', dimensions: '4.0 x 3.2 x 2.0',
    lesionSizeCm: '4.0', blocks: '2', blockScheme: 'All embedded',
    category: CAT_MALFORM, malformType: 'Bronchogenic cyst'
  });
  assert.equal(cyst.diagnosis, 'LUNG, right, cyst excision - BRONCHOGENIC CYST');
  assert.equal(cyst.blockKey, '(1-2) Pulmonary cyst wall, all embedded.');
  assert.ok(!/background lung|resection margins/i.test(cyst.microscopy));
  for (const hidden of ['weight', 'backgroundLung', 'margins', 'systemicArtery', 'mucinousProlif']) {
    assert.ok(!visible({ procedure: 'Cyst excision', category: CAT_MALFORM, malformType: 'Bronchogenic cyst' }).includes(hidden), `${hidden} hidden on cyst excision`);
  }
});

test('emphysema / bullae / spontaneous & catamenial pneumothorax branches', () => {
  const b = run(BULLECTOMY);
  assert.equal(b.specimens, 'Lung, right upper lobe, bullectomy');
  assert.match(b.macro, /^Received in formalin is a right upper lobe bullectomy specimen measuring 5\.5 x 3\.0 x 1\.5 cm\./);
  assert.match(b.macro, /The largest bulla measures 2\.4 cm in greatest dimension\./);
  assert.equal(b.blockKey, '(1-2) Subpleural bullae and adjacent lung parenchyma, all embedded.');
  assert.match(b.microscopy, /No granulomas, Langerhans cell histiocytosis or lymphangioleiomyomatosis \(LAM\) cells are identified\./);
  assert.equal(b.diagnosis, 'LUNG, right upper lobe, bullectomy - SUBPLEURAL BLEBS AND APICAL SCARRING with REACTIVE EOSINOPHILIC PLEURITIS');
  assert.deepEqual(b.issues, []);
  assert.ok(!visible(BULLECTOMY).includes('weight'), 'weight hidden on bullectomy');

  // Catamenial pneumothorax / pleural endometriosis
  const catam = run({
    ...BULLECTOMY,
    bullaPattern: 'Catamenial pneumothorax / pleural endometriosis',
    bullaFeatures: ['Pleural endometriosis (endometrial glands and/or stroma)'],
    endoIhc: ['ER positive', 'PAX8 positive', 'CD10 positive']
  });
  assert.match(catam.microscopy, /positive for ER, PAX8 and CD10/);
  assert.equal(catam.diagnosis, 'LUNG, right upper lobe, bullectomy - PLEURAL ENDOMETRIOSIS (CATAMENIAL PNEUMOTHORAX)');
  assert.deepEqual(catam.issues, []);

  const catamNoIhc = run({
    ...BULLECTOMY,
    bullaPattern: 'Catamenial pneumothorax / pleural endometriosis',
    endoIhc: []
  });
  assert.ok(catamNoIhc.issues.some((i) => i.level === 'info' && i.field === 'endoIhc'));
});

test('bronchiectasis, aspergilloma, necrotising granulomatous inflammation, and special stain checks', () => {
  const asp = run(ASPERGILLOMA);
  assert.match(asp.macro, /fungal ball/);
  assert.match(asp.microscopy, /GMS\/PAS stains highlight septate fungal hyphae confined to the cavity lumen with no evidence of tissue invasion or angioinvasion\./);
  assert.ok(!/There is no evidence of fungal tissue invasion or angioinvasion\./.test(asp.microscopy), 'no duplicate non-invasion sentence when GMS/PAS already states it');
  assert.equal(asp.diagnosis, 'LUNG, right upper lobe, lobectomy - ASPERGILLOMA (FUNGAL BALL)');
  assert.deepEqual(asp.issues, []);

  const granNoStain = run({
    side: 'Left', lobe: 'Upper lobe', dimensions: '6 x 4 x 3', procedure: 'Wedge resection',
    category: CAT_INFECT, infectPattern: 'Necrotising granulomatous inflammation',
    infectFeatures: ['Caseous / necrotising epithelioid granulomas with Langhans giant cells'],
    specialStains: 'Not performed'
  });
  assert.ok(granNoStain.issues.some((i) => i.level === 'warn' && i.field === 'specialStains'));
  assert.match(granNoStain.comment, /mycobacterial and fungal culture/);

  const granAfb = run({
    side: 'Left', lobe: 'Upper lobe', dimensions: '6 x 4 x 3', procedure: 'Wedge resection',
    category: CAT_INFECT, infectPattern: 'Necrotising granulomatous inflammation',
    specialStains: 'Acid-fast bacilli identified (ZN positive)'
  });
  assert.equal(granAfb.diagnosis, 'LUNG, left upper lobe, wedge resection - NECROTISING GRANULOMATOUS INFLAMMATION; acid-fast bacilli identified');
});

test('benign pulmonary tumours: hamartoma, sclerosing pneumocytoma, SFT, IMT and IHC checks', () => {
  const ham = run(HAMARTOMA);
  assert.equal(ham.blockKey, '(1-2) Pulmonary lesion with interface and excision margin. (3) Background lung parenchyma.');
  assert.match(ham.microscopy, /mature hyaline cartilage/);
  assert.match(ham.microscopy, /The lesion measures 18 mm in greatest dimension\./);
  assert.equal(ham.diagnosis, 'LUNG, right middle lobe, wedge resection - PULMONARY HAMARTOMA; excision margin clear');
  assert.deepEqual(ham.issues, []);

  const sp = run({
    ...HAMARTOMA,
    benignTumourType: 'Sclerosing pneumocytoma',
    tumourIhc: ['TTF-1 positive', 'EMA positive', 'AE1/AE3 positive (surface cells only)']
  });
  assert.match(sp.microscopy, /positive for TTF-1 and EMA/);
  assert.match(sp.microscopy, /AE1\/AE3 highlights surface epithelial cells only/);
  assert.equal(sp.diagnosis, 'LUNG, right middle lobe, wedge resection - SCLEROSING PNEUMOCYTOMA; excision margin clear');
  assert.deepEqual(sp.issues, []);

  const sftNoStat6 = run({
    ...HAMARTOMA,
    benignTumourType: 'Solitary fibrous tumour',
    tumourIhc: ['CD34 positive']
  });
  assert.ok(sftNoStat6.issues.some((i) => i.level === 'warn' && i.field === 'tumourIhc' && /STAT6/.test(i.message)));
  assert.match(sftNoStat6.comment, /recurrence risk/);

  const imt = run({
    ...HAMARTOMA,
    benignTumourType: 'Inflammatory myofibroblastic tumour',
    tumourIhc: ['ALK positive', 'SMA positive'],
    tumourMargin: 'Involved'
  });
  assert.equal(imt.diagnosis, 'LUNG, right middle lobe, wedge resection - INFLAMMATORY MYOFIBROBLASTIC TUMOUR; excision margin involved');
  assert.ok(imt.issues.some((i) => i.level === 'info' && i.field === 'tumourIhc'));
});

test('vascular/ischaemic, descriptive, incidental carcinoma UPGRADE_TO -> lung_carcinoma, and multi-part', () => {
  const avm = run({
    side: 'Right', lobe: 'Lower lobe', procedure: 'Wedge resection', dimensions: '7 x 5 x 3',
    category: CAT_VASC, vascularPattern: 'Pulmonary arteriovenous malformation (AVM)'
  });
  assert.equal(avm.diagnosis, 'LUNG, right lower lobe, wedge resection - PULMONARY ARTERIOVENOUS MALFORMATION');
  assert.deepEqual(avm.issues, []);

  const desc = run({
    side: 'Left', lobe: 'Lower lobe', procedure: 'Wedge resection', dimensions: '4 x 3 x 2',
    category: CAT_DESC, descriptiveFinding: 'Unremarkable lung parenchyma'
  });
  assert.equal(desc.diagnosis, 'LUNG, left lower lobe, wedge resection - NO EVIDENCE OF MALIGNANCY');
  assert.ok(!/The background lung parenchyma is unremarkable\./.test(desc.microscopy), 'no redundant background line when parenchyma itself is unremarkable');
  assert.deepEqual(desc.issues, []);

  const aah = run({ ...EXAMPLE, malignancy: MAL_AAH });
  assert.match(aah.diagnosis, /ATYPICAL ADENOMATOUS HYPERPLASIA \/ FOCAL AIS; see comment/);

  // UPGRADE_TO -> lung_carcinoma (with cm -> mm dimension conversion)
  const incCa = run({ ...EXAMPLE, malignancy: MAL_CA });
  assert.match(incCa.diagnosis, /INCIDENTAL LUNG CARCINOMA; see comment/);
  assert.match(incCa.comment, /Lung carcinoma resection template/);
  assert.ok(incCa.issues.some((i) => i.level === 'warn' && i.field === 'malignancy'));
  assert.equal(UPGRADE_TO.to, 'lung_carcinoma');
  assert.equal(UPGRADE_TO.when({ ...EXAMPLE, malignancy: MAL_CA }), true);
  assert.equal(UPGRADE_TO.when({ ...EXAMPLE, malignancy: MAL_NET }), true);
  assert.equal(UPGRADE_TO.when(EXAMPLE), false);
  assert.equal(cmDimsToMm('12.0 x 8.5 x 4.5'), '120 x 85 x 45');
  assert.equal(cmDimsToMm('85 x 50 x 30 mm'), '85 x 50 x 30');
  assert.deepEqual(UPGRADE_TO.map(EXAMPLE), {
    specimenName: '',
    procedure: 'Lobectomy',
    laterality: 'Left',
    lobes: ['Lower lobe'],
    weight: '165',
    specimenDims: '120 x 85 x 45',
    blockKeyText: ''
  });

  // Multi-part case uses bracketed letters
  const two = createCase(schema, 2);
  two.parts[0].values = { ...two.parts[0].values, ...EXAMPLE };
  two.parts[1].values = { ...two.parts[1].values, ...BULLECTOMY };
  const multi = generate(schema, t.generator, two);
  assert.match(multi.specimens, /\(A\) Lung, left lower lobe, lobectomy/);
  assert.match(multi.specimens, /\(B\) Lung, right upper lobe, bullectomy/);
  assert.match(multi.macro, /\(A\) Received[\s\S]*\(B\) Received/);
  assert.match(multi.diagnosis, /\(A\) LUNG, left lower lobe, lobectomy[\s\S]*\(B\) LUNG, right upper lobe, bullectomy/);
});

test('linked defaults update category, malformType, blocks and blockScheme when procedure switches', () => {
  const c = createCase(schema, 1);
  const p = c.parts[0];
  p.values.procedure = 'Bullectomy';
  applyLinkedDefaults(schema, p, 'procedure', 'Lobectomy');
  assert.equal(p.values.category, CAT_BULLA);
  assert.equal(p.values.blocks, '2');
  assert.equal(p.values.blockScheme, 'All embedded');

  p.values.procedure = 'Cyst excision';
  applyLinkedDefaults(schema, p, 'procedure', 'Bullectomy');
  assert.equal(p.values.category, CAT_MALFORM);
  assert.equal(p.values.malformType, 'Bronchogenic cyst');
  assert.equal(p.values.blocks, '2');
  assert.equal(p.values.blockScheme, 'All embedded');
});

test('pasted LIS macroscopy fills weight, dimensions, blocks, sampling scheme and block key', () => {
  const got = extractMacro(
    schema,
    'Received in formalin is a left lower lobectomy specimen weighing 165 g and measuring 12 x 8.5 x 4.5 cm. Representative sections in 5 blocks. (1) Bronchial margin. (2) Feeding artery. (3)-(5) Lung parenchyma.'
  );
  assert.equal(got.weight, '165');
  assert.equal(got.dimensions, '12 x 8.5 x 4.5');
  assert.equal(got.blocks, '5');
  assert.equal(got.blockScheme, 'Representative sections');
  assert.match(got.blockKeyText || '', /Feeding artery/);
});

// ---------- intake ----------

const route = (line, history = '') => matchParts(parseIntake(line), history, manifest)[0];
const preset = (line, history = '') => {
  const parsed = parseIntake(line);
  const m = matchParts(parsed, history, manifest)[0];
  return presetValues(schema, parsed.parts[0], m);
};

test('intake: sequestration, CPAM, bullectomy, bronchiectasis, aspergilloma, hamartoma route top-1 to lung_benign', () => {
  const confidentLines = [
    ['Lung, left lower lobe, sequestration, lobectomy', ''],
    ['Left lower lobe, sequestrum, lobectomy', ''],
    ['Lung, LLL, lobectomy', 'Intralobar bronchopulmonary sequestration'],
    ['Pulmonary sequestrum, left lower lobe, excision', ''],
    ['Extralobar bronchopulmonary sequestration, sequestrectomy', ''],
    ['Lung, RLL, lobectomy', 'CPAM type 1'],
    ['Right lung, bronchogenic cyst, excision', ''],
    ['Lung, RUL apex, bullectomy', 'Spontaneous pneumothorax'],
    ['Lung, right upper lobe, blebectomy', ''],
    ['Lung, RLL, lobectomy', 'Bronchiectasis'],
    ['Lung, RUL, lobectomy', 'Aspergilloma'],
    ['Lung, right middle lobe, wedge resection', 'Pulmonary hamartoma'],
    ['Lung, LUL, wedge resection', 'Sclerosing pneumocytoma'],
    ['Lung, RLL, wedge resection', 'Solitary fibrous tumour'],
    ['Lung, RLL, wedge resection', 'Pulmonary AVM']
  ];
  for (const [line, history] of confidentLines) {
    const m = route(line, history);
    assert.deepEqual([m.templateId, m.tier], ['lung_benign', 'confident'], `${line} (${history}) -> got ${m.templateId} (${m.tier})`);
  }

  assert.deepEqual(preset('Lung, LLL, lobectomy', 'Intralobar bronchopulmonary sequestration'), {
    side: 'Left',
    procedure: 'Lobectomy',
    lobe: 'Lower lobe',
    category: CAT_MALFORM,
    malformType: 'Intralobar bronchopulmonary sequestration'
  });

  assert.deepEqual(preset('Extralobar bronchopulmonary sequestration, sequestrectomy'), {
    side: 'Not stated',
    procedure: 'Sequestrectomy',
    lobe: 'Extralobar / separate thoracic mass',
    category: CAT_MALFORM,
    malformType: 'Extralobar bronchopulmonary sequestration',
    blocks: '4'
  });

  assert.deepEqual(preset('Lung, RUL apex, bullectomy', 'Spontaneous pneumothorax'), {
    side: 'Right',
    procedure: 'Bullectomy',
    lobe: 'Upper lobe',
    category: CAT_BULLA,
    bullaPattern: 'Apical subpleural scarring with blebs (spontaneous pneumothorax)',
    blockScheme: 'All embedded',
    blocks: '2'
  });

  assert.deepEqual(preset('Lung, RML, wedge resection', 'Pulmonary hamartoma'), {
    side: 'Right',
    procedure: 'Wedge resection',
    lobe: 'Middle lobe',
    category: CAT_TUMOUR,
    benignTumourType: 'Pulmonary hamartoma',
    blocks: '3'
  });
});

test('intake: cancer resections, biopsies, cytology, frozen, mesothelioma, explants and bone sequestrum stay off lung_benign', () => {
  const offCases = [
    ['Lung, RUL, lobectomy', 'Adenocarcinoma', 'lung_carcinoma'],
    ['Lung, LLL, lobectomy', '', 'lung_carcinoma'],
    ['Lung, RLL, wedge resection', 'Pulmonary nodule, ?cancer', 'lung_carcinoma'],
    ['Lung, RUL, wedge resection', 'Part-solid GGO', 'lung_carcinoma'],
    ['Lung, LLL, lobectomy', 'Typical carcinoid', 'lung_carcinoma'],
    ['Lung, RLL, transbronchial biopsy', 'Bronchiectasis', 'lung_biopsy'],
    ['Lung, RUL, CT-guided core biopsy', 'Pulmonary hamartoma', 'lung_biopsy'],
    ['Bronchial washing', 'Aspergilloma', 'respiratory_cytology'],
    ['Lung, RLL, wedge, frozen section', 'Pulmonary hamartoma', 'frozen_section'],
    ['Right pleura, pleurectomy decortication', 'Pleural mesothelioma', 'mesothelioma'],
    ['Right tibia, bone sequestrum, excision', 'Chronic osteomyelitis', 'bone_joint'],
    ['Mandible, sequestrum, excision', 'Osteomyelitis', 'jaw_cyst']
  ];
  for (const [line, history, expected] of offCases) {
    const m = route(line, history);
    assert.notEqual(m.templateId, 'lung_benign', `${line} (${history}) must stay off lung_benign`);
    assert.equal(m.templateId, expected, `${line} (${history}) -> ${expected}`);
  }
  // Bone sequestrum with no organ and splenic sequestration never route to lung_benign
  assert.notEqual(route('Sequestrum, excision', 'Osteomyelitis').templateId, 'lung_benign');
  assert.notEqual(route('Spleen, splenic sequestration, splenectomy').templateId, 'lung_benign');
  assert.notEqual(route('Bilateral lung explant, cystic fibrosis').templateId, 'lung_benign');
});

test('reference gallery images exist on disk with complete attribution', () => {
  const field = schema.fields.find((f) => f.id === 'category');
  assert.ok(field?.reference?.groups?.length >= 4);
  for (const g of field.reference.groups) {
    for (const im of g.images || []) {
      assert.ok(fs.existsSync(path.join(here, '..', im.src)), `missing image ${im.src}`);
      assert.ok(im.caption && im.credit && im.license && /^https:\/\//.test(im.url), `complete attribution for ${im.src}`);
    }
  }
});

// ---------- golden fixtures ----------

const CASES = [
  ['01-intralobar-sequestration-lll', 'Left lower lobe lobectomy for intralobar bronchopulmonary sequestration (example)', EXAMPLE],
  ['02-extralobar-hybrid-cpam2', 'Left extralobar sequestrectomy for hybrid bronchopulmonary sequestration with CPAM type 2', EXTRALOBAR_HYBRID],
  ['03-apical-bullectomy-pneumothorax', 'Right upper lobe bullectomy for spontaneous pneumothorax with reactive eosinophilic pleuritis', BULLECTOMY],
  ['04-aspergilloma-rul-lobectomy', 'Right upper lobe lobectomy for cavitary aspergilloma (fungal ball) without tissue invasion', ASPERGILLOMA],
  ['05-pulmonary-hamartoma-wedge', 'Right middle lobe wedge resection for pulmonary hamartoma with clear margin', HAMARTOMA]
];

test('golden fixtures reproduce byte-for-byte with zero proofread flags', () => {
  fs.mkdirSync(FIX, { recursive: true });
  for (const [name, description, values] of CASES) {
    const out = run(values);
    assert.deepEqual(ruleChecks(reportSections(out)), [], `${name} has proofread flags`);
    const file = path.join(FIX, `${name}.json`);
    const current = { description, templateId: 'lung_benign', values, report: out.report, checks: out.issues };
    if (UPDATE || !fs.existsSync(file)) { fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n'); continue; }
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(out.report, saved.report, `${file} changed; re-run with --update only after a deliberate wording change`);
    assert.deepEqual(out.issues, saved.checks, `${file} checks changed`);
  }
});
