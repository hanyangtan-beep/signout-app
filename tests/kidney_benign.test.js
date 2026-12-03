// Kidney — non-neoplastic nephrectomy (benign resections batch 4).
// Card: docs/roadmap.md "Kidney — non-neoplastic nephrectomy"; grounding in
// docs/reference/kidney_benign-morphology.md (RCPath G099 V3 §2.1, WHO 5th, Banff 2022).
// Wording is deliberate; update the strings only on purpose.
// Fixtures: tests/fixtures/kidney_benign/*.json (golden; --update only after a deliberate change).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, generate, isVisible, applyLinkedDefaults } from '../src/engine.js';
import { parseIntake, matchParts, presetValues } from '../src/intake.js';
import { extractMacro } from '../src/macroparse.js';
import { rowGroups } from '../src/picker.js';
import { iconIdFor } from '../src/organicons.js';
import { loadAll, loadManifest } from '../src/registry.js';
import {
  CAT_CYST, CAT_GRAFT, CAT_AML, CAT_DESC,
  MAL_NONE, MAL_ADENOMA, MAL_RCC, MAL_UC, URO_CIS, URO_INV, UPGRADE_TO
} from '../generators/kidney_benign.js';

const registry = await loadAll();
const manifest = await loadManifest();
const t = registry.kidney_benign;
const schema = t.schema;
const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures', 'kidney_benign');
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
const checksOf = (r) => r.issues.map((i) => [i.level, i.field]);

const ADPKD = {
  procedure: 'Simple nephrectomy',
  side: 'Right',
  weight: '1920',
  dimensions: '24.0 x 14.5 x 11.0',
  capsule: 'Bosselated by innumerable cysts',
  cutSurface: 'Replaced by innumerable thin-walled cysts',
  maxCystCm: '6.5',
  ureterLength: '5.0',
  blocks: '8',
  blockScheme: 'Representative sections',
  category: CAT_CYST,
  cystPattern: 'Autosomal dominant polycystic kidney disease (ADPKD)',
  cystLining: 'Flattened to cuboidal bland epithelium',
  cystWallFeatures: ['Compressed, sclerotic intervening renal parenchyma', 'Global glomerulosclerosis and tubular atrophy'],
  renalArtery: 'Atherosclerosis / arteriosclerosis',
  urothelium: 'Unremarkable',
  malignancy: MAL_NONE
};

const CYST_DEROOF = {
  procedure: 'Cyst deroofing',
  side: 'Left',
  dimensions: '4.5 x 3.0 x 0.2',
  maxCystCm: '5.5',
  blocks: '1',
  blockScheme: 'All embedded',
  category: CAT_CYST,
  cystPattern: 'Simple renal cyst',
  cystLining: 'Flattened to cuboidal bland epithelium',
  cystWallFeatures: ['Fibrous wall with chronic inflammation', 'No cytological atypia'],
  malignancy: MAL_NONE
};

const FAILED_GRAFT = {
  procedure: 'Graft nephrectomy',
  side: 'Right',
  weight: '185',
  dimensions: '11.5 x 6.5 x 4.5',
  capsule: 'Adherent; finely granular cortical surface',
  cutSurface: 'Swollen, haemorrhagic and infarcted parenchyma',
  blocks: '6',
  blockScheme: 'Representative sections',
  category: CAT_GRAFT,
  graftPattern: 'Chronic active T-cell-mediated rejection',
  graftThrombosis: 'Renal artery thrombosis',
  graftInfarction: 'Focal cortical infarction',
  graftFeatures: ['Global glomerulosclerosis', 'Severe interstitial fibrosis and tubular atrophy (IFTA)'],
  c4d: 'Negative (C4d0)',
  sv40: 'Negative',
  renalArtery: 'Chronic allograft arteriopathy',
  urothelium: 'Unremarkable',
  malignancy: MAL_NONE
};

const AML = {
  procedure: 'Partial nephrectomy',
  side: 'Left',
  weight: '68',
  dimensions: '5.5 x 4.5 x 4.0',
  capsule: 'Distorted by a circumscribed mass',
  cutSurface: 'Well-circumscribed yellow-tan solid mass',
  blocks: '5',
  blockScheme: 'Representative sections',
  category: CAT_AML,
  amlSubtype: 'Classic (triphasic) angiomyolipoma',
  amlSizeMm: '42',
  amlMargin: 'Clear (completely excised)',
  amlAtypia: 'Absent',
  amlIhc: ['HMB45 positive', 'Melan-A positive', 'SMA positive', 'AE1/AE3 negative', 'PAX8 negative'],
  renalArtery: 'Not identified / not sampled',
  urothelium: 'Not sampled',
  malignancy: MAL_NONE
};

test('template is registered under GU benign resection with Kidney label and organ icon', () => {
  assert.ok(t, 'registry has kidney_benign');
  assert.equal(schema.system, 'GU');
  assert.equal(schema.kind, 'benign resection');
  assert.equal(schema.label, 'Kidney');
  assert.equal(schema.organ, 'KIDNEY');
  assert.ok(schema.shortName.includes('·'), 'shortName is "Organ · procedure"');
  assert.equal(schema.style.british, true);
  assert.equal(iconIdFor(schema), 'kidney');
  const planned = JSON.parse(fs.readFileSync(path.join(here, '..', 'templates', 'planned.json'), 'utf8')).planned;
  const group = rowGroups(manifest, planned, 'bottom').find((g) => g.items.some((i) => i.id === 'kidney_benign'));
  assert.ok(group, 'in Resections & frozen row');
  assert.equal(group.system, 'GU');
});

test('the example case renders every expected block cleanly with zero issues', () => {
  const c = example();
  c.options = { ...c.options, includeHeader: true };
  const r = generate(schema, t.generator, c);
  for (const h of [/SPECIMENS?:/, /MACROSCOPIC DESCRIPTION:/, /BLOCK KEY:/, /MICROSCOPIC EXAMINATION:/, /DIAGNOSIS:/]) {
    assert.match(r.report, h);
  }
  assert.equal(r.specimens, 'Kidney, left, simple nephrectomy');
  assert.match(r.macro, /^Received in formalin is a left nephrectomy specimen weighing 95 g and measuring 8\.5 x 4\.5 x 3\.2 cm\./);
  assert.match(r.macro, /The renal cortex measures 3 mm in thickness\./);
  assert.equal(r.blockKey, '(1) Hilar vessels and ureteric margin. (2-4) Renal cortex, medulla and pelvicalyceal system, representative sections.');
  assert.match(r.microscopy, /chronic pyelonephritis/);
  assert.match(r.microscopy, /global glomerulosclerosis, tubular atrophy and interstitial fibrosis, thyroidisation of tubules and vascular sclerosis/);
  assert.match(r.microscopy, /The renal artery shows atherosclerosis and fibrointimal thickening\./);
  assert.match(r.microscopy, /There is no evidence of malignancy\.$/);
  assert.equal(r.diagnosis, 'KIDNEY, left, simple nephrectomy - END-STAGE KIDNEY with CHRONIC PYELONEPHRITIS');
  assert.deepEqual(r.issues, []);
});

test('chronic parenchymal damage branches: XGP, obstructive hydronephrosis, staghorn calculus, moderate severity', () => {
  const xgp = run({
    side: 'Right', dimensions: '13 x 8 x 6', chronicCause: 'Xanthogranulomatous pyelonephritis',
    calculi: 'Present — staghorn calculus', damageSeverity: 'Moderate',
    chronicFeatures: ['Foamy macrophages and giant cells', 'Tubular atrophy and interstitial fibrosis']
  });
  assert.match(xgp.macro, /A staghorn calculus occupies the pelvicalyceal system\./);
  assert.match(xgp.microscopy, /lipid-laden foamy macrophages/);
  assert.equal(xgp.diagnosis, 'KIDNEY, right, simple nephrectomy - XANTHOGRANULOMATOUS PYELONEPHRITIS; STAGHORN CALCULUS');

  const obs = run({
    side: 'Left', dimensions: '12 x 7 x 5', chronicCause: 'Obstructive nephropathy / hydronephrosis',
    damageSeverity: 'End-stage / severe', calculi: 'Present — renal pelvis / calyces'
  });
  assert.equal(obs.diagnosis, 'KIDNEY, left, simple nephrectomy - END-STAGE KIDNEY with OBSTRUCTIVE NEPHROPATHY / HYDRONEPHROSIS; NEPHROLITHIASIS');

  const nos = run({ side: 'Left', dimensions: '7 x 4 x 3', chronicCause: 'End-stage kidney, cause not determined' });
  assert.equal(nos.diagnosis, 'KIDNEY, left, simple nephrectomy - END-STAGE KIDNEY');

  const otherErr = run({ side: 'Left', dimensions: '8 x 4 x 3', chronicCause: 'Other', chronicCauseOther: '' });
  assert.ok(otherErr.issues.some((i) => i.level === 'error' && i.field === 'chronicCauseOther'));
});

test('cystic renal disease: ADPKD, ACKD, simple cyst deroofing, multicystic dysplasia, cystic nephroma exclusion', () => {
  const adpkd = run(ADPKD);
  assert.match(adpkd.macro, /weighing 1920 g and measuring 24\.0 x 14\.5 x 11\.0 cm/);
  assert.match(adpkd.macro, /The largest cyst measures 6\.5 cm in diameter\./);
  assert.match(adpkd.microscopy, /autosomal dominant polycystic kidney disease/);
  assert.equal(adpkd.diagnosis, 'KIDNEY, right, simple nephrectomy - AUTOSOMAL DOMINANT POLYCYSTIC KIDNEY DISEASE');
  assert.deepEqual(checksOf(adpkd), [['info', 'malignancy']]);

  const ackd = run({
    side: 'Left', dimensions: '8 x 4.5 x 3.5', category: CAT_CYST,
    cystPattern: 'Acquired cystic kidney disease (ACKD)',
    cystLining: 'Eosinophilic / hobnail epithelium (ACKD-type)',
    cystWallFeatures: ['Calcium oxalate crystals']
  });
  assert.match(ackd.microscopy, /acquired cystic kidney disease/);
  assert.match(ackd.microscopy, /eosinophilic hobnail epithelium/);
  assert.equal(ackd.diagnosis, 'KIDNEY, left, simple nephrectomy - ACQUIRED CYSTIC KIDNEY DISEASE');
  assert.match(ackd.comment, /acquired cystic disease-associated renal cell carcinoma/);
  assert.ok(ackd.issues.some((i) => i.level === 'info' && i.field === 'malignancy'));

  const deroof = run(CYST_DEROOF);
  assert.equal(deroof.specimens, 'Kidney, left, cyst deroofing');
  assert.equal(deroof.macro, 'Received in formalin is a piece of membranous cyst wall labelled left renal cyst, measuring 4.5 x 3.0 x 0.2 cm. The cyst measures up to 5.5 cm in diameter. All embedded in 1 block.');
  assert.equal(deroof.blockKey, '(1) Renal cyst wall, all embedded.');
  assert.match(deroof.microscopy, /^Sections show a simple renal cyst wall composed of fibrous connective tissue\. The cyst is lined by bland flattened to cuboidal epithelium\./);
  assert.ok(!/renal artery|urothelium/i.test(deroof.microscopy), 'cyst deroofing omits nephrectomy-only vessel and urothelium lines');
  assert.equal(deroof.diagnosis, 'KIDNEY, left, cyst deroofing - SIMPLE RENAL CYST');
  assert.deepEqual(deroof.issues, []);
  for (const hidden of ['weight', 'capsule', 'cutSurface', 'cortexMm', 'calculi', 'ureterLength', 'renalArtery', 'urothelium']) {
    assert.ok(!visible(CYST_DEROOF).includes(hidden), `${hidden} hidden on cyst deroofing`);
  }

  const mcdk = run({
    side: 'Right', dimensions: '7 x 5 x 4', category: CAT_CYST,
    cystPattern: 'Multicystic renal dysplasia',
    cystWallFeatures: ['Primitive ducts with fibromuscular collars', 'Metaplastic cartilage']
  });
  assert.match(mcdk.microscopy, /multicystic renal dysplasia/);
  assert.match(mcdk.microscopy, /metaplastic cartilage/);
  assert.equal(mcdk.diagnosis, 'KIDNEY, right, simple nephrectomy - MULTICYSTIC RENAL DYSPLASIA');

  const cnWarn = run({
    side: 'Left', dimensions: '6 x 5 x 4', category: CAT_CYST,
    cystPattern: 'Other benign cyst', cystOther: 'Cystic nephroma'
  });
  assert.ok(cnWarn.issues.some((i) => i.level === 'warn' && /Cystic nephroma/.test(i.message)));
});

test('failed renal allograft: rejection patterns, thrombosis, infarction, C4d/SV40 checks and correlation snippet', () => {
  const r = run(FAILED_GRAFT);
  assert.equal(r.specimens, 'Kidney, right, graft nephrectomy');
  assert.match(r.macro, /failed renal allograft nephrectomy specimen weighing 185 g/);
  assert.match(r.microscopy, /chronic active T-cell-mediated rejection/);
  assert.match(r.microscopy, /Vascular thrombosis is present \(renal artery thrombosis\)\./);
  assert.match(r.microscopy, /Focal cortical infarction is present\./);
  assert.match(r.microscopy, /C4d in peritubular capillaries is negative \(C4d0\)\./);
  assert.equal(r.diagnosis, 'KIDNEY, right, graft nephrectomy - FAILED RENAL ALLOGRAFT with CHRONIC ACTIVE T-CELL-MEDIATED REJECTION; RENAL ARTERY THROMBOSIS; FOCAL CORTICAL INFARCTION');
  assert.match(r.comment, /donor-specific HLA antibody/);
  assert.deepEqual(r.issues, []);

  const abmr = run({ ...FAILED_GRAFT, graftPattern: 'Chronic active antibody-mediated rejection', c4d: 'Not performed' });
  assert.ok(abmr.issues.some((i) => i.level === 'warn' && i.field === 'c4d'));

  const bkv = run({ ...FAILED_GRAFT, graftPattern: 'BK polyomavirus nephropathy', sv40: 'Not performed' });
  assert.ok(bkv.issues.some((i) => i.level === 'warn' && i.field === 'sv40'));
});

test('angiomyolipoma: classic triphasic, AMLEC, fat-poor IHC check, epithelioid warning and snippet', () => {
  const r = run(AML);
  assert.equal(r.specimens, 'Kidney, left, partial nephrectomy');
  assert.equal(r.blockKey, '(1-4) Renal mass with interface and margin. (5) Background renal parenchyma.');
  assert.match(r.microscopy, /triphasic mesenchymal neoplasm/);
  assert.match(r.microscopy, /The tumour measures 42 mm in greatest dimension\./);
  assert.match(r.microscopy, /positive for HMB45, Melan-A and SMA and negative for AE1\/AE3 and PAX8\./);
  assert.equal(r.diagnosis, 'KIDNEY, left, partial nephrectomy - ANGIOMYOLIPOMA; excision margin clear');
  assert.deepEqual(r.issues, []);

  const amlec = run({ ...AML, amlSubtype: 'Angiomyolipoma with epithelial cysts (AMLEC)' });
  assert.equal(amlec.diagnosis, 'KIDNEY, left, partial nephrectomy - ANGIOMYOLIPOMA with EPITHELIAL CYSTS; excision margin clear');

  const ep = run({ ...AML, amlSubtype: 'Epithelioid angiomyolipoma', amlIhc: [], amlAtypia: 'Present — see comment' });
  assert.equal(ep.diagnosis, 'KIDNEY, left, partial nephrectomy - EPITHELIOID ANGIOMYOLIPOMA; see comment; excision margin clear');
  assert.match(ep.comment, /Epithelioid angiomyolipoma/);
  assert.ok(ep.issues.some((i) => i.level === 'warn' && i.field === 'amlAtypia'));
  assert.ok(ep.issues.some((i) => i.level === 'info' && i.field === 'amlIhc'));
});

test('renal artery lesions, urothelium, incidental adenoma/RCC, UPGRADE_TO, descriptive and multi-part', () => {
  const fmd = run({ ...EXAMPLE, renalArtery: 'Fibromuscular dysplasia', urothelium: 'Squamous metaplasia' });
  assert.match(fmd.microscopy, /fibromuscular dysplasia/);
  assert.match(fmd.microscopy, /squamous metaplasia without dysplasia/);
  assert.equal(fmd.diagnosis, 'KIDNEY, left, simple nephrectomy - END-STAGE KIDNEY with CHRONIC PYELONEPHRITIS; FIBROMUSCULAR DYSPLASIA OF RENAL ARTERY');

  const cis = run({ ...EXAMPLE, urothelium: URO_CIS });
  assert.match(cis.microscopy, /There is no evidence of invasive malignancy\.$/);
  assert.match(cis.diagnosis, /UROTHELIAL CARCINOMA IN SITU/);

  const invUc = run({ ...EXAMPLE, urothelium: URO_INV });
  assert.match(invUc.diagnosis, /INVASIVE UROTHELIAL CARCINOMA; see comment/);
  assert.match(invUc.comment, /Ureter and renal pelvis urothelial carcinoma/);
  assert.ok(invUc.issues.some((i) => i.level === 'warn' && i.field === 'urothelium'));

  const adenoma = run({ ...EXAMPLE, malignancy: MAL_ADENOMA });
  assert.match(adenoma.diagnosis, /incidental PAPILLARY ADENOMA/);
  assert.match(adenoma.microscopy, /There is no evidence of malignancy\.$/);

  const incRcc = run({ ...EXAMPLE, malignancy: MAL_RCC });
  assert.match(incRcc.diagnosis, /INCIDENTAL RENAL CELL CARCINOMA; see comment/);
  assert.match(incRcc.comment, /Kidney carcinoma resection template/);
  assert.ok(incRcc.issues.some((i) => i.level === 'warn' && i.field === 'malignancy'));
  assert.equal(UPGRADE_TO.to, 'kidney_carcinoma');
  assert.equal(UPGRADE_TO.when({ ...EXAMPLE, malignancy: MAL_RCC }), true);
  assert.equal(UPGRADE_TO.when(EXAMPLE), false);
  assert.deepEqual(UPGRADE_TO.map(EXAMPLE), {
    specimenName: '',
    procedure: 'Total nephrectomy',
    laterality: 'Left',
    weight: '95',
    specimenDims: '8.5 x 4.5 x 3.2',
    blocks: '4'
  });

  const incUc = run({ ...EXAMPLE, malignancy: MAL_UC });
  assert.match(incUc.comment, /Ureter and renal pelvis urothelial carcinoma/);

  const desc = run({ side: 'Left', dimensions: '10 x 5 x 4', category: CAT_DESC, descriptiveFinding: 'Unremarkable renal parenchyma' });
  assert.equal(desc.diagnosis, 'KIDNEY, left, simple nephrectomy - NO EVIDENCE OF MALIGNANCY');
  assert.deepEqual(desc.issues, []);

  const noMacro = run(EXAMPLE, { macro: false });
  assert.equal(noMacro.macro, '');
  assert.equal(noMacro.blockKey, '');

  const customKey = run({ ...EXAMPLE, blockKeyText: '1. Renal artery and ureter\n2-3. Cortex' });
  assert.equal(customKey.blockKey, '(1) Renal artery and ureter.\n(2-3) Cortex.');

  const two = createCase(schema, 2);
  two.parts[0].values = { ...two.parts[0].values, ...EXAMPLE };
  two.parts[1].values = { ...two.parts[1].values, ...CYST_DEROOF, side: 'Right' };
  const multi = generate(schema, t.generator, two);
  assert.match(multi.specimens, /\(A\)/);
  assert.match(multi.specimens, /\(B\)/);
  assert.match(multi.macro, /\(A\) Received[\s\S]*\(B\) Received/);
  assert.match(multi.diagnosis, /\(A\) KIDNEY, left, simple nephrectomy[\s\S]*\(B\) KIDNEY, right, cyst deroofing/);
});

test('linked defaults update category, cystPattern, blocks and blockScheme when procedure switches', () => {
  const c = createCase(schema, 1);
  const p = c.parts[0];
  const before = p.values.procedure;
  p.values.procedure = 'Cyst deroofing';
  applyLinkedDefaults(schema, p, 'procedure', before);
  assert.equal(p.values.category, CAT_CYST);
  assert.equal(p.values.cystPattern, 'Simple renal cyst');
  assert.equal(p.values.blocks, '1');
  assert.equal(p.values.blockScheme, 'All embedded');

  p.values.procedure = 'Graft nephrectomy';
  applyLinkedDefaults(schema, p, 'procedure', 'Cyst deroofing');
  assert.equal(p.values.category, CAT_GRAFT);
  assert.equal(p.values.blocks, '4');
  assert.equal(p.values.blockScheme, 'Representative sections');
});

test('pasted LIS macroscopy fills weight, dimensions, blocks, sampling scheme and block key', () => {
  const got = extractMacro(
    schema,
    'Received in formalin is a left nephrectomy specimen weighing 110 g and measuring 9 x 5 x 3.5 cm. Representative sections in 5 blocks. (1) Hilar vessels. (2)-(5) Cortex and medulla.'
  );
  assert.equal(got.weight, '110');
  assert.equal(got.dimensions, '9 x 5 x 3.5');
  assert.equal(got.blocks, '5');
  assert.equal(got.blockScheme, 'Representative sections');
  assert.match(got.blockKeyText || '', /Hilar vessels/);
});

// ---------- intake ----------

const route = (line, history = '') => matchParts(parseIntake(line), history, manifest)[0];
const preset = (line, history = '') => {
  const parsed = parseIntake(line);
  const m = matchParts(parsed, history, manifest)[0];
  return presetValues(schema, parsed.parts[0], m);
};

test('intake: simple nephrectomy, cyst deroofing, ADPKD, graft nephrectomy and AML route top-1 to kidney_benign', () => {
  const confidentLines = [
    ['Left kidney, simple nephrectomy', ''],
    ['Renal cyst, deroofing', ''],
    ['Left renal cyst, deroofing', ''],
    ['Right kidney, cyst wall excision', ''],
    ['Right polycystic kidney, nephrectomy', ''],
    ['Left kidney, nephrectomy', 'End-stage kidney, chronic pyelonephritis'],
    ['Right kidney, nephrectomy', 'ADPKD'],
    ['Right kidney, graft nephrectomy', 'Failed renal allograft'],
    ['Left kidney, partial nephrectomy', 'Angiomyolipoma'],
    ['Right kidney, simple nephrectomy', 'Non-functioning kidney with staghorn calculus']
  ];
  for (const [line, history] of confidentLines) {
    const m = route(line, history);
    assert.deepEqual([m.templateId, m.tier], ['kidney_benign', 'confident'], `${line} (${history})`);
  }

  assert.deepEqual(preset('Left kidney, simple nephrectomy'), {
    side: 'Left',
    procedure: 'Simple nephrectomy'
  });
  assert.deepEqual(preset('Renal cyst, deroofing'), {
    side: 'Not stated',
    procedure: 'Cyst deroofing',
    category: CAT_CYST,
    cystPattern: 'Simple renal cyst',
    blockScheme: 'All embedded',
    blocks: '1'
  });
  assert.deepEqual(preset('Right polycystic kidney, nephrectomy'), {
    side: 'Right',
    procedure: 'Simple nephrectomy',
    category: CAT_CYST,
    cystPattern: 'Autosomal dominant polycystic kidney disease (ADPKD)'
  });
  assert.deepEqual(preset('Right kidney, graft nephrectomy', 'Failed allograft'), {
    side: 'Right',
    procedure: 'Graft nephrectomy',
    category: CAT_GRAFT
  });
  assert.deepEqual(preset('Left kidney, partial nephrectomy', 'Angiomyolipoma'), {
    side: 'Left',
    procedure: 'Partial nephrectomy',
    category: CAT_AML
  });
});

test('intake: lines naming tumours, RCC, Wilms, nephroureterectomy, biopsies, frozen or cystic nephroma stay off kidney_benign', () => {
  const offCases = [
    ['(A) Right kidney, radical nephrectomy', 'Renal mass', 'kidney_carcinoma'],
    ['(A) Left kidney, partial nephrectomy', 'Renal mass', 'kidney_carcinoma'],
    ['Left kidney, simple nephrectomy', 'Clear cell renal cell carcinoma', 'kidney_carcinoma'],
    ['Left kidney tumour, simple nephrectomy', '', 'kidney_carcinoma'],
    ['(A) Left kidney, radical nephrectomy', 'Wilms tumour', 'wilms_tumour'],
    ['(A) Right kidney and ureter, radical nephroureterectomy', 'Renal pelvis urothelial carcinoma', 'ureter_renal_pelvis_carcinoma'],
    ['(A) Kidney, right, resection', 'RCC', 'generic'],
    ['Native kidney biopsy', 'Proteinuria', 'renal_biopsy'],
    ['Right renal cyst, frozen section', '', 'frozen_section']
  ];
  for (const [line, history, expected] of offCases) {
    const m = route(line, history);
    assert.notEqual(m.templateId, 'kidney_benign', `${line} (${history}) must stay off kidney_benign`);
    assert.equal(m.templateId, expected, `${line} (${history}) -> ${expected}`);
  }
  assert.notEqual(route('Left kidney, cystic nephroma, partial nephrectomy').templateId, 'kidney_benign');
});

test('reference gallery images exist on disk with complete attribution', () => {
  const field = schema.fields.find((f) => f.id === 'category');
  assert.ok(field?.reference?.groups?.length >= 3);
  for (const g of field.reference.groups) {
    for (const im of g.images || []) {
      assert.ok(fs.existsSync(path.join(here, '..', im.src)), `missing image ${im.src}`);
      assert.ok(im.caption && im.credit && im.license && /^https:\/\//.test(im.url), `complete attribution for ${im.src}`);
    }
  }
});

// ---------- golden fixtures ----------

const CASES = [
  ['01-end-stage-chronic-pyelonephritis', 'End-stage left kidney with chronic pyelonephritis (example)', EXAMPLE],
  ['02-adpkd-nephrectomy', 'Right simple nephrectomy for autosomal dominant polycystic kidney disease (ADPKD)', ADPKD],
  ['03-simple-renal-cyst-deroofing', 'Left renal cyst deroofing showing a benign simple renal cyst', CYST_DEROOF],
  ['04-failed-renal-allograft', 'Right failed renal allograft nephrectomy with chronic active TCMR, arterial thrombosis and focal infarction', FAILED_GRAFT],
  ['05-angiomyolipoma-partial-nephrectomy', 'Left partial nephrectomy for classic triphasic angiomyolipoma with IHC confirmation', AML]
];

test('golden fixtures reproduce byte-for-byte', () => {
  fs.mkdirSync(FIX, { recursive: true });
  for (const [name, description, values] of CASES) {
    const out = run(values);
    const file = path.join(FIX, `${name}.json`);
    const current = { description, templateId: 'kidney_benign', values, report: out.report, checks: out.issues };
    if (UPDATE || !fs.existsSync(file)) { fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n'); continue; }
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(out.report, saved.report, `${file} changed; re-run with --update only after a deliberate wording change`);
    assert.deepEqual(out.issues, saved.checks, `${file} checks changed`);
  }
});
