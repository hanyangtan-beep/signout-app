// Cytology suite: six templates share generators/cytology.js.
// Golden fixtures live in tests/fixtures/cytology/*.json ({templateId, values, report});
// regenerate deliberately with `node tests/cytology.test.js --update` after a wording change.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, generate, isVisible } from '../src/engine.js';
import { loadAll } from '../src/registry.js';
import { BETHESDA, MILAN, TIS } from '../generators/cytology.js';

const registry = await loadAll();
const IDS = ['thyroid_fna', 'salivary_fna', 'lymph_node_fna', 'effusion_cytology', 'urine_cytology', 'cervical_cytology'];
const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures', 'cytology');
const UPDATE = process.argv.includes('--update');

function run(id, values, n = 1, opts = {}) {
  const { schema, generator } = registry[id];
  const cs = createCase(schema, n);
  Object.assign(cs.options, opts);
  Object.assign(cs.parts[0].values, values);
  return generate(schema, generator, cs);
}
function fromExample(id, patch = {}) {
  const { schema, generator } = registry[id];
  const cs = JSON.parse(JSON.stringify(schema.example));
  Object.assign(cs.parts[0].values, patch);
  return generate(schema, generator, cs);
}

test('six cytology templates are registered under kind cytology / system Cytology', () => {
  for (const id of IDS) {
    const t = registry[id];
    assert.ok(t, `${id} missing`);
    assert.equal(t.schema.kind, 'cytology');
    assert.equal(t.schema.system, 'Cytology');
    assert.equal(t.schema.generator, 'cytology');
    assert.ok(t.schema.example, `${id} has an example`);
    // \bROSE\b, not ROSE: "rosettes" (cervical AIS features, Phase 55) is not on-site evaluation.
    assert.ok(!JSON.stringify(t.schema).match(/on-site|\bROSE\b/i), `${id} has no rapid on-site evaluation wording`);
  }
});

test('every example generates without validation errors', () => {
  for (const id of IDS) {
    const out = fromExample(id);
    const errors = (out.issues || []).filter((i) => i.level === 'error');
    assert.deepEqual(errors, [], `${id}: ${JSON.stringify(errors)}`);
    assert.ok(!out.report.includes('(A)'), `${id}: single part drops the letter`);
    assert.ok(!/undefined|null|\bNaN\b/.test(out.report), `${id}: no leaked blanks`);
  }
});

test('thyroid: preparations counted before microscopy, benign line and Bethesda tag', () => {
  const out = fromExample('thyroid_fna');
  assert.equal(out.specimens, 'Thyroid, right lobe nodule, ultrasound-guided fine needle aspiration');
  assert.equal(out.macro, 'Received are two air-dried and two alcohol-fixed smears and a needle rinse (blood-stained), processed as cytospin (1 slide) and cell block (1 block).');
  assert.ok(out.microscopy.startsWith('The smears (4 slides), cytospin (1 slide) and cell block (1 slide) are adequate for evaluation and show abundant colloid'));
  assert.ok(out.microscopy.endsWith('Features are those of a benign follicular nodule.'));
  assert.equal(out.diagnosis, 'THYROID, right lobe nodule, ultrasound-guided fine needle aspiration - BENIGN FOLLICULAR NODULE (Bethesda II: Benign)');
});

test('thyroid: nondiagnostic drops the interpretation, states the reason and suggests the ROM comment', () => {
  const out = fromExample('thyroid_fna', { category: 'I. Nondiagnostic', adequacy: 'Inadequate', inadequacyReason: 'Cyst fluid only', features: ['Haemosiderin-laden macrophages'] });
  assert.equal(out.microscopy, 'The smears (4 slides), cytospin (1 slide) and cell block (1 slide) are inadequate for evaluation (cyst fluid only), showing only haemosiderin-laden macrophages.');
  assert.equal(out.diagnosis, 'THYROID, right lobe nodule, ultrasound-guided fine needle aspiration - NONDIAGNOSTIC, CYST FLUID ONLY (Bethesda I: Nondiagnostic)');
  assert.ok(out.report.includes('estimated risk of malignancy of 13% (5-20%)'));
});

test('thyroid: Bethesda 2023 risk-of-malignancy figures are the published means', () => {
  assert.equal(BETHESDA['I. Nondiagnostic'].rom, '13% (5-20%)');
  assert.equal(BETHESDA['II. Benign'].rom, '4% (2-7%)');
  assert.equal(BETHESDA['III. Atypia of undetermined significance'].rom, '22% (13-30%)');
  assert.equal(BETHESDA['IV. Follicular neoplasm'].rom, '30% (23-34%)');
  assert.equal(BETHESDA['V. Suspicious for malignancy'].rom, '74% (67-83%)');
  assert.equal(BETHESDA['VI. Malignant'].rom, '97% (97-100%)');
});

test('thyroid: adequacy inconsistent with category is an error; PTC nuclear features in a benign category warn', () => {
  const bad = fromExample('thyroid_fna', { adequacy: 'Inadequate', category: 'II. Benign' });
  assert.ok(bad.issues.some((i) => i.level === 'error' && /inadequate but the category/.test(i.message)));
  const warn = fromExample('thyroid_fna', { features: ['Nuclear grooves', 'Intranuclear pseudoinclusions'] });
  assert.ok(warn.issues.some((i) => i.level === 'warn' && /papillary carcinoma are ticked/.test(i.message)));
});

test('salivary: Milan IVb reads as SUMP with the excision comment; lymphoma suspicion suggests excisional biopsy', () => {
  const out = fromExample('salivary_fna', { category: 'IVb. Salivary gland neoplasm of uncertain malignant potential', sumpDx: 'Cellular basaloid neoplasm', features: ['Basaloid cells with hyaline globules'] });
  assert.equal(out.diagnosis, 'SALIVARY GLAND, left parotid, ultrasound-guided fine needle aspiration - CELLULAR BASALOID NEOPLASM OF UNCERTAIN MALIGNANT POTENTIAL (Milan IVb: SUMP)');
  assert.ok(out.report.includes('estimated risk of malignancy of 35%'));
  assert.equal(MILAN['IVa. Benign neoplasm'].rom, 'less than 3%');
  const ly = fromExample('salivary_fna', { category: 'V. Suspicious for malignancy', suspDx: 'Lymphoma', features: ['Polymorphous lymphoid background'] });
  assert.ok(ly.report.includes('Suggest excisional biopsy for definitive diagnosis.'));
  assert.ok(ly.diagnosis.endsWith('- SUSPICIOUS FOR LYMPHOMA (Milan V: Suspicious for malignancy)'));
});

test('lymph node: EBUS-TBNA station, IHC in the microscopy paragraph, Sydney tag; benign node adds the staging caveat', () => {
  const out = fromExample('lymph_node_fna');
  assert.equal(out.specimens, 'Lymph node, station 7, EBUS-TBNA');
  assert.ok(out.microscopy.includes('Immunostaining on the cell block shows the tumour cells to be positive for TTF-1 and CK7 and negative for p40. Features are those of metastatic adenocarcinoma, consistent with lung primary.'));
  assert.equal(out.diagnosis, 'LYMPH NODE, station 7, EBUS-TBNA - METASTATIC ADENOCARCINOMA, consistent with LUNG PRIMARY (Sydney System L5: Malignant)');
  assert.ok(!out.report.includes('does not exclude metastatic disease'));
  const neg = fromExample('lymph_node_fna', { category: 'L2. Benign', features: ['Polymorphous lymphoid population', 'Lymphoglandular bodies'], ancillary: '' });
  assert.equal(neg.diagnosis, 'LYMPH NODE, station 7, EBUS-TBNA - NO EVIDENCE OF MALIGNANCY; REACTIVE LYMPHOID POPULATION (Sydney System L2: Benign)');
  assert.ok(neg.report.includes('A negative nodal aspirate does not exclude metastatic disease'));
});

test('effusion: fluid volume line, TIS categories and ROM, negative wording', () => {
  const out = fromExample('effusion_cytology');
  assert.equal(out.specimens, 'Pleural fluid, right');
  assert.equal(out.macro, 'Received is 50 ml of blood-stained fluid, processed as cytospin (2 slides) and cell block (1 block).');
  assert.equal(out.diagnosis, 'PLEURAL FLUID, right - METASTATIC ADENOCARCINOMA, consistent with LUNG PRIMARY (TIS: Malignant)');
  const neg = fromExample('effusion_cytology', { category: 'Negative for malignancy', features: ['Reactive mesothelial cells', 'Lymphocyte-predominant'], ancillary: '' });
  assert.equal(neg.microscopy, 'The cytospin (2 slides) and cell block (1 slide) are adequate for evaluation and show reactive mesothelial cells and a lymphocyte-predominant background. There is no evidence of malignancy.');
  assert.equal(neg.diagnosis, 'PLEURAL FLUID, right - NO EVIDENCE OF MALIGNANCY (TIS: Negative for malignancy)');
  assert.equal(TIS['Atypia of undetermined significance'].rom, '66%');
  const asc = fromExample('effusion_cytology', { specimenType: 'Peritoneal (ascitic) fluid', specimenName: '' });
  assert.equal(asc.specimens, 'Peritoneal fluid, ascitic');
});

test('urine: Paris 2.0 NHGUC default, LGUN flag under NHGUC, high grade features group as atypical urothelial cells', () => {
  const out = fromExample('urine_cytology');
  assert.equal(out.specimens, 'Urine, voided');
  assert.equal(out.diagnosis, 'URINE, voided - NEGATIVE FOR HIGH GRADE UROTHELIAL CARCINOMA (Paris System: NHGUC)');
  const lg = fromExample('urine_cytology', { lgun: true, features: ['Benign urothelial cells', 'Fibrovascular cores'] });
  assert.ok(lg.diagnosis.includes('NEGATIVE FOR HIGH GRADE UROTHELIAL CARCINOMA; LOW GRADE UROTHELIAL NEOPLASM CANNOT BE EXCLUDED'));
  assert.ok(lg.report.includes('Cytology cannot reliably distinguish low grade papillary urothelial neoplasms'));
  const hg = fromExample('urine_cytology', { category: 'High grade urothelial carcinoma', features: ['N:C ratio 0.7 or more', 'Hyperchromasia', 'Irregular nuclear membranes', 'Necrotic background'] });
  assert.ok(hg.microscopy.includes('a necrotic background and atypical urothelial cells with a nuclear-to-cytoplasmic ratio of 0.7 or more, nuclear hyperchromasia and irregular nuclear membranes'));
  assert.equal(hg.diagnosis, 'URINE, voided - HIGH GRADE UROTHELIAL CARCINOMA (Paris System: HGUC)');
  const wash = fromExample('urine_cytology', { specimenType: 'Ureteric washing (left)' });
  assert.equal(wash.specimens, 'Ureteric washing, left');
  const under = fromExample('urine_cytology', { category: 'High grade urothelial carcinoma', features: ['Hyperchromasia'] });
  assert.ok(under.issues.some((i) => /HGUC requires/.test(i.message)));
});

test('cervical: adequacy clause with TZ status, NILM with organisms, HSIL colposcopy comment, unsatisfactory', () => {
  const out = fromExample('cervical_cytology');
  assert.equal(out.specimens, 'Cervix, liquid-based cytology');
  // Phase 55: each finding prints as its own descriptive sentence after the adequacy sentence, and the
  // HPV result comes last, after the interpretation.
  assert.equal(out.microscopy, 'The liquid-based preparation is satisfactory for evaluation, with an endocervical/transformation zone component present. Reactive cellular changes associated with inflammation are seen, with mild nuclear enlargement, smooth nuclear outlines, fine chromatin and small nucleoli. There is no intraepithelial lesion or malignancy. HPV testing: negative for high-risk HPV.');
  assert.equal(out.diagnosis, 'CERVIX, liquid-based cytology - NEGATIVE FOR INTRAEPITHELIAL LESION OR MALIGNANCY (NILM)');
  const tv = fromExample('cervical_cytology', { features: ['Trichomonas vaginalis'], hpv: 'Not performed' });
  assert.equal(tv.diagnosis, 'CERVIX, liquid-based cytology - NEGATIVE FOR INTRAEPITHELIAL LESION OR MALIGNANCY; Trichomonas vaginalis (NILM)');
  const hsil = fromExample('cervical_cytology', { interpretation: 'High grade squamous intraepithelial lesion (HSIL)', features: [], hpv: 'Positive for HPV 16' });
  assert.equal(hsil.diagnosis, 'CERVIX, liquid-based cytology - HIGH GRADE SQUAMOUS INTRAEPITHELIAL LESION (HSIL)');
  assert.ok(hsil.report.includes('Referral for colposcopy is advised.'));
  const uns = fromExample('cervical_cytology', { adequacy: 'Unsatisfactory', features: [], hpv: 'Not performed' });
  assert.equal(uns.microscopy, 'The liquid-based preparation is unsatisfactory for evaluation (scant squamous cellularity).');
  assert.equal(uns.diagnosis, 'CERVIX, liquid-based cytology - UNSATISFACTORY FOR EVALUATION, SCANT SQUAMOUS CELLULARITY');
  const conv = fromExample('cervical_cytology', { preparation: 'Conventional smear', adequacy: 'Satisfactory, transformation zone component absent', features: [] });
  assert.equal(conv.macro, 'Received is one conventional cervical smear.');
  assert.ok(conv.microscopy.startsWith('The smear is satisfactory for evaluation, with no endocervical/transformation zone component.'));
});

test('multi-part cytology case keeps letters and the macro toggle removes the preparations line', () => {
  const { schema, generator } = registry.thyroid_fna;
  const cs = createCase(schema, 2);
  cs.parts[0].values.specimenName = 'right lobe nodule';
  cs.parts[1].values.specimenName = 'left lobe nodule';
  const out = generate(schema, generator, cs);
  assert.ok(out.report.includes('(A) Thyroid, right lobe nodule') && out.report.includes('(B) Thyroid, left lobe nodule'));
  assert.ok(out.report.includes('(A) Received are'));
  cs.options.macro = false;
  const noMacro = generate(schema, generator, cs);
  assert.ok(!noMacro.report.includes('Received are'));
});

test('golden fixtures reproduce byte-for-byte', () => {
  fs.mkdirSync(FIX, { recursive: true });
  const cases = [
    ['thyroid_fna', {}],
    ['thyroid_fna', { category: 'IV. Follicular neoplasm', fnSubtype: 'Oncocytic follicular neoplasm', features: ['Scant colloid', 'Oncocytic (Hurthle) cells'] }],
    ['salivary_fna', {}],
    ['lymph_node_fna', {}],
    ['effusion_cytology', {}],
    ['urine_cytology', {}],
    ['cervical_cytology', {}],
    ['cervical_cytology', { interpretation: 'Atypical squamous cells of undetermined significance (ASC-US)', features: [], hpv: 'Positive for other high-risk HPV types' }],
  ];
  cases.forEach(([id, patch], i) => {
    const out = fromExample(id, patch);
    const file = path.join(FIX, `${String(i + 1).padStart(2, '0')}-${id}.json`);
    // A deliberate edit's reason lives in the fixture's description; --update keeps it.
    const kept = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).description : undefined;
    const current = { ...(kept ? { description: kept } : {}), templateId: id, patch, report: out.report };
    if (UPDATE || !fs.existsSync(file)) {
      fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n');
      return;
    }
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(out.report, saved.report, `${file} changed; re-run with --update only after a deliberate wording change`);
  });
});

test('effusion enrichment: malignantMorphology and cellBlockIhc prose, visibility, and Checks', () => {
  const { schema } = registry.effusion_cytology;
  const field = (id) => schema.fields.find((f) => f.id === id);

  // Visibility rules & neutral defaults
  const morphField = field('malignantMorphology');
  const ihcField = field('cellBlockIhc');
  assert.equal(morphField.default, 'Not specified');
  assert.deepEqual(ihcField.default, []);
  for (const cat of ['Non-diagnostic', 'Negative for malignancy']) {
    assert.equal(isVisible(morphField, { category: cat }), false, `malignantMorphology hidden on ${cat}`);
    assert.equal(isVisible(ihcField, { category: cat }), false, `cellBlockIhc hidden on ${cat}`);
  }
  for (const cat of ['Atypia of undetermined significance', 'Suspicious for malignancy', 'Malignant']) {
    assert.equal(isVisible(morphField, { category: cat }), true, `malignantMorphology visible on ${cat}`);
    assert.equal(isVisible(ihcField, { category: cat }), true, `cellBlockIhc visible on ${cat}`);
  }

  // Adenocarcinoma + epithelial/site-specific IHC
  const adeno = run('effusion_cytology', {
    category: 'Malignant',
    malignantType: 'Metastatic adenocarcinoma',
    malignantMorphology: 'Adenocarcinoma (three-dimensional clusters / mucin vacuoles)',
    cellBlockIhc: ['Claudin-4 positive', 'Ber-EP4 / MOC-31 positive', 'TTF-1 positive'],
  });
  assert.ok(!adeno.microscopy.includes('\n'), 'microscopy and cell-block IHC remain in one paragraph');
  assert.ok(adeno.microscopy.includes('The malignant cells form cohesive three-dimensional clusters with intracytoplasmic mucin vacuoles.'));
  assert.ok(adeno.microscopy.includes('Immunostaining on the cell block shows the malignant cells to be positive for Claudin-4, Ber-EP4 / MOC-31 and TTF-1.'));
  assert.ok(!adeno.issues.some((i) => i.level === 'warn' && /discordance/.test(i.message)));

  // Mesothelioma + calretinin/WT1 + BAP1/MTAP loss -> prose + info Check
  const meso = run('effusion_cytology', {
    category: 'Malignant',
    malignantType: 'Mesothelioma',
    malignantMorphology: 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)',
    cellBlockIhc: ['Calretinin / WT1 positive', 'BAP1 loss', 'MTAP loss'],
  });
  assert.ok(meso.microscopy.includes('The malignant cells form large morulae with scalloped peripheral borders, intercellular windows and prominent macronucleoli.'));
  assert.ok(meso.microscopy.includes('Immunostaining on the cell block shows the malignant cells to be positive for calretinin / WT1, with loss of BAP1 and MTAP expression.'));
  assert.ok(meso.issues.some((i) => i.level === 'info' && /Homozygous loss.*mesothelioma over reactive/i.test(i.message)));
  assert.ok(!meso.report.includes('reactive mesothelial proliferation'), 'Checks guidance never leaks into released report');

  // Loss-only IHC on Suspicious uses "atypical cells"
  const lossOnly = run('effusion_cytology', {
    category: 'Suspicious for malignancy',
    malignantType: 'Mesothelioma',
    cellBlockIhc: ['BAP1 loss'],
  });
  assert.ok(lossOnly.microscopy.includes('Immunostaining on the cell block shows loss of BAP1 expression in the atypical cells.'));
  assert.ok(lossOnly.issues.some((i) => i.level === 'info' && /loss of BAP1 or MTAP/.test(i.message)));

  // Remaining morphology options (British spelling "moulding", lymphoma, melanoma) + site markers
  const sclc = run('effusion_cytology', {
    category: 'Malignant',
    malignantType: 'Metastatic small cell neuroendocrine carcinoma',
    malignantMorphology: 'Small cell carcinoma (nuclear moulding, finely granular chromatin)',
  });
  assert.ok(sclc.microscopy.includes('The malignant cells show prominent nuclear moulding and finely granular chromatin.'));

  const lymph = run('effusion_cytology', {
    category: 'Malignant',
    malignantType: 'Lymphoma',
    malignantMorphology: 'Lymphoma (monomorphic discohesive lymphoid cells)',
  });
  assert.ok(lymph.microscopy.includes('There is a monomorphic population of discohesive atypical lymphoid cells.'));

  const mel = run('effusion_cytology', {
    category: 'Malignant',
    malignantType: 'Metastatic melanoma',
    malignantMorphology: 'Melanoma (eccentric nuclei, prominent macronucleoli, melanin pigment)',
    cellBlockIhc: ['PAX8 positive', 'GATA3 positive', 'CDX2 positive', 'ER positive'],
  });
  assert.ok(mel.microscopy.includes('The malignant cells show eccentric nuclei, prominent macronucleoli and intracytoplasmic melanin pigment.'));
  assert.ok(mel.microscopy.includes('positive for PAX8, GATA3, CDX2 and ER.'));

  // Claudin-4 + Mesothelioma morphology -> warn discordance
  const disc = run('effusion_cytology', {
    category: 'Suspicious for malignancy',
    malignantType: 'Metastatic carcinoma, type undetermined',
    malignantMorphology: 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)',
    cellBlockIhc: ['Claudin-4 positive'],
  });
  assert.ok(disc.issues.some((i) => i.level === 'warn' && /Claudin-4.*carcinoma over mesothelioma/i.test(i.message)));

  // Hidden stale values on Negative for malignancy do not leak into report or Checks
  const stale = run('effusion_cytology', {
    category: 'Negative for malignancy',
    malignantMorphology: 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)',
    cellBlockIhc: ['Claudin-4 positive', 'BAP1 loss'],
  });
  assert.ok(!stale.microscopy.includes('morulae'));
  assert.ok(!stale.microscopy.includes('Claudin-4'));
  assert.ok(!stale.issues.some((i) => /Claudin-4|BAP1/.test(i.message)));
});

test('urine enrichment: parisFeatures prose without numeric cut-offs, visibility, and Checks', () => {
  const { schema } = registry.urine_cytology;
  const pf = schema.fields.find((f) => f.id === 'parisFeatures');
  assert.deepEqual(pf.default, []);
  assert.equal(isVisible(pf, { category: 'Non-diagnostic / unsatisfactory', lgun: false }), false);
  assert.equal(isVisible(pf, { category: 'Negative for high grade urothelial carcinoma', lgun: false }), false);
  assert.equal(isVisible(pf, { category: 'Negative for high grade urothelial carcinoma', lgun: true }), true);
  assert.equal(isVisible(pf, { category: 'Atypical urothelial cells', lgun: false }), true);
  assert.equal(isVisible(pf, { category: 'Suspicious for high grade urothelial carcinoma', lgun: false }), true);
  assert.equal(isVisible(pf, { category: 'High grade urothelial carcinoma', lgun: false }), true);
  assert.equal(isVisible(pf, { category: 'Other malignancy', lgun: false }), false);

  const hg = run('urine_cytology', {
    category: 'High grade urothelial carcinoma',
    features: ['Benign urothelial cells'],
    parisFeatures: [
      'Markedly increased N:C ratio',
      'Nuclear hyperchromasia',
      'Irregular nuclear membranes',
      'Coarse clumped chromatin',
      'Marked nuclear pleomorphism / mitoses',
      'Necrotic background',
    ],
  });
  assert.ok(hg.microscopy.includes('The atypical urothelial cells show a markedly increased nuclear-to-cytoplasmic ratio, nuclear hyperchromasia, irregular nuclear membranes, coarse, clumped chromatin and marked nuclear pleomorphism and mitotic figures, in a necrotic background.'));
  assert.ok(!/>0\.7|>=0\.7|\b0\.7\b/.test(hg.report), 'numeric N:C cut-offs stay out of released report prose');
  assert.ok(!hg.issues.some((i) => /Paris System HGUC requires/.test(i.message)));

  // Standalone necrotic background
  const necOnly = run('urine_cytology', {
    category: 'Suspicious for high grade urothelial carcinoma',
    parisFeatures: ['Necrotic background'],
  });
  assert.ok(necOnly.microscopy.includes('A necrotic background is present.'));

  // HGUC check fires only when parisFeatures is non-empty and omits mandatory major/minor criteria
  const incomplete = run('urine_cytology', {
    category: 'High grade urothelial carcinoma',
    features: ['N:C ratio 0.7 or more', 'Hyperchromasia', 'Irregular nuclear membranes'],
    parisFeatures: ['Irregular nuclear membranes'],
  });
  assert.ok(incomplete.issues.some((i) => i.level === 'warn' && /Paris System HGUC requires/.test(i.message)));

  const emptyParis = run('urine_cytology', {
    category: 'High grade urothelial carcinoma',
    features: ['N:C ratio 0.7 or more', 'Hyperchromasia', 'Irregular nuclear membranes'],
    parisFeatures: [],
  });
  assert.ok(!emptyParis.issues.some((i) => /Paris System HGUC requires/.test(i.message)), 'no extra noise when parisFeatures is empty');
});

test('salivary, thyroid, and lymph node enrichment: cytomorphology prose, visibility, and thyroid Check', () => {
  // Salivary FNA (milanFeatures)
  const salSchema = registry.salivary_fna.schema;
  const mf = salSchema.fields.find((f) => f.id === 'milanFeatures');
  assert.deepEqual(mf.default, []);
  for (const cat of ['I. Non-diagnostic', 'II. Non-neoplastic', 'III. Atypia of undetermined significance']) {
    assert.equal(isVisible(mf, { category: cat }), false, `milanFeatures hidden on ${cat}`);
  }
  for (const cat of ['IVa. Benign neoplasm', 'IVb. Salivary gland neoplasm of uncertain malignant potential', 'V. Suspicious for malignancy', 'VI. Malignant']) {
    assert.equal(isVisible(mf, { category: cat }), true, `milanFeatures visible on ${cat}`);
  }
  const sal = run('salivary_fna', {
    category: 'VI. Malignant',
    malignantDx: 'Adenoid cystic carcinoma',
    milanFeatures: [
      'Hyaline globules and basement membrane matrix',
      'High-grade nuclear atypia and necrosis',
    ],
  });
  assert.ok(sal.microscopy.includes('Cytomorphological features include hyaline globules with basement membrane matrix and high-grade nuclear atypia with necrosis.'));

  const salPa = run('salivary_fna', {
    category: 'IVa. Benign neoplasm',
    milanFeatures: [
      'Fibrillary metachromatic chondromyxoid matrix',
      'Oncocytic sheets in a lymphoid background',
      'Mucinous background with intermediate and epidermoid cells',
    ],
  });
  assert.ok(salPa.microscopy.includes('fibrillary metachromatic chondromyxoid matrix, cohesive oncocytic sheets in a lymphoid background and a mucinous background with intermediate and epidermoid cells.'));

  // Thyroid FNA (bethesdaFeatures + Benign PTC nuclear features Check)
  const thySchema = registry.thyroid_fna.schema;
  const bf = thySchema.fields.find((f) => f.id === 'bethesdaFeatures');
  assert.deepEqual(bf.default, []);
  assert.equal(isVisible(bf, { category: 'I. Nondiagnostic' }), false);
  for (const cat of ['II. Benign', 'III. Atypia of undetermined significance', 'IV. Follicular neoplasm', 'V. Suspicious for malignancy', 'VI. Malignant']) {
    assert.equal(isVisible(bf, { category: cat }), true, `bethesdaFeatures visible on ${cat}`);
  }
  const thyWarn = run('thyroid_fna', {
    category: 'II. Benign',
    bethesdaFeatures: [
      'Papillary nuclear features (clearing, grooves, pseudoinclusions)',
      'Cystic degeneration with haemosiderin-laden macrophages',
    ],
  });
  assert.ok(thyWarn.microscopy.includes('Cytomorphological features include papillary nuclear features including chromatin clearing, nuclear grooves and intranuclear pseudoinclusions and cystic degeneration with haemosiderin-laden macrophages.'));
  assert.ok(thyWarn.issues.some((i) => i.level === 'warn' && /review Bethesda category \(III\/V\/VI\)/.test(i.message)));

  const thyMal = run('thyroid_fna', {
    category: 'VI. Malignant',
    malignantDx: 'Medullary thyroid carcinoma',
    bethesdaFeatures: [
      'Microfollicular architecture with scant colloid',
      'Oncocytic (Hurthle) cell predominance',
      'Plasmacytoid / spindle cells with amyloid-like matrix',
    ],
  });
  assert.ok(thyMal.microscopy.includes('predominantly microfollicular architecture with scant colloid, a predominance of oncocytic (Hurthle) cells and dispersed plasmacytoid and spindle cells with amorphous amyloid-like matrix.'));
  assert.ok(!thyMal.issues.some((i) => /review Bethesda category/.test(i.message)));

  // Lymph node FNA (lnFnaFeatures)
  const lnSchema = registry.lymph_node_fna.schema;
  const lnf = lnSchema.fields.find((f) => f.id === 'lnFnaFeatures');
  assert.deepEqual(lnf.default, []);
  assert.equal(isVisible(lnf, { category: 'L1. Inadequate / non-diagnostic' }), false);
  for (const cat of ['L2. Benign', 'L3. Atypical cells of undetermined significance', 'L4. Suspicious for malignancy', 'L5. Malignant']) {
    assert.equal(isVisible(lnf, { category: cat }), true, `lnFnaFeatures visible on ${cat}`);
  }
  const ln = run('lymph_node_fna', {
    category: 'L5. Malignant',
    malignantDx: 'Hodgkin lymphoma, favour',
    lnFnaFeatures: [
      'Polymorphous lymphoid population with tingible body macrophages',
      'Large atypical lymphoid cells / Reed-Sternberg-like cells',
    ],
  });
  assert.ok(ln.microscopy.includes('Cytomorphological features include a polymorphous lymphoid population with tingible-body macrophages and large atypical lymphoid cells including Reed-Sternberg-like cells.'));

  const lnAll = run('lymph_node_fna', {
    category: 'L5. Malignant',
    lnFnaFeatures: [
      'Monomorphic small-to-intermediate lymphoid cells',
      'Epithelioid granulomas with necrosis',
      'Cohesive malignant epithelial clusters',
    ],
  });
  assert.ok(lnAll.microscopy.includes('a monomorphic population of small-to-intermediate lymphoid cells, epithelioid granulomas with necrosis and cohesive clusters of malignant epithelial cells.'));
});

test('legacy saved case_json payloads lacking all new enrichment fields generate cleanly and identically', () => {
  const newKeys = ['malignantMorphology', 'cellBlockIhc', 'parisFeatures', 'milanFeatures', 'bethesdaFeatures', 'lnFnaFeatures'];
  for (const id of ['effusion_cytology', 'urine_cytology', 'salivary_fna', 'thyroid_fna', 'lymph_node_fna']) {
    const { schema, generator } = registry[id];
    const fresh = createCase(schema, 1);
    const legacy = JSON.parse(JSON.stringify(fresh));
    for (const k of newKeys) delete legacy.parts[0].values[k];
    const outFresh = generate(schema, generator, fresh);
    const outLegacy = generate(schema, generator, legacy);
    assert.equal(outLegacy.report, outFresh.report, `${id}: legacy payload matches default report byte-for-byte`);
    assert.deepEqual((outLegacy.issues || []).filter((i) => i.level === 'error'), [], `${id}: no errors on legacy payload`);
  }
});

