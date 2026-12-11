// Endometrial biopsy: part letters in the microscopy (roadmap card, 2026-09-24).
// A multi-part case letters every microscopy paragraph, narrative or products-of-gestation
// checklist alike; the single-part rule drops the letter from a one-part case.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
import { loadAll } from '../src/registry.js';

const registry = await loadAll();
const { schema, generator } = registry.endometrial_biopsy;

const CURETTINGS = { specimenType: 'Endometrial curettings' };
const POG = { specimenType: 'Uterus, suction evacuation', phase: 'Gestational (decidua and hypersecretory glands)', villi: 'Present' };
const SCANTY = { specimenType: 'Endometrial curettings', amount: 'Scanty (inadequate for assessment)' };

function run(...parts) {
  const c = createCase(schema, parts.length);
  parts.forEach((values, i) => { c.parts[i].values = { ...c.parts[i].values, ...values }; });
  return generate(schema, generator, c).microscopy.split('\n\n');
}

function runOne(values) {
  const c = createCase(schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  return generate(schema, generator, c);
}

const field = (id) => schema.fields.find((f) => f.id === id);

test('two narrative parts: each paragraph opens with its letter', () => {
  const [a, b] = run(CURETTINGS, CURETTINGS);
  assert.match(a, /^\(A\) Sections show /);
  assert.match(b, /^\(B\) Sections show /);
});

test('checklist and narrative parts in one case are both lettered, in either order', () => {
  const [a1, b1] = run(POG, CURETTINGS);
  assert.match(a1, /^\(A\)\n- Chorionic villi/);
  assert.match(b1, /^\(B\) Sections show /);
  const [a2, b2] = run(CURETTINGS, POG);
  assert.match(a2, /^\(A\) Sections show /);
  assert.match(b2, /^\(B\)\n- Chorionic villi/);
});

test('the scanty path is lettered too', () => {
  const [a, b] = run(SCANTY, CURETTINGS);
  assert.match(a, /^\(A\) /);
  assert.match(b, /^\(B\) /);
});

test('single part: no letter on the narrative or the checklist', () => {
  const [n] = run(CURETTINGS);
  assert.match(n, /^Sections show /);
  const [p] = run(POG);
  assert.match(p, /^- Chorionic villi/);
});

test('the two-part example letters both paragraphs', () => {
  const c = { schemaId: schema.id, caseTitle: '', options: {}, parts: schema.example.parts.map((p, i) => ({ label: 'AB'[i], values: p.values })) };
  const micro = generate(schema, generator, c).microscopy.split('\n\n');
  assert.equal(micro.length, 2);
  assert.match(micro[0], /^\(A\) /);
  assert.match(micro[1], /^\(B\) /);
});

// ---------- enriched carcinoma histologic descriptions ----------

test('endometrioid carcinoma: grade-specific default prose for FIGO grades 1, 2 and 3', () => {
  const g1 = runOne({ carcinoma: 'Endometrioid carcinoma', figoGrade: '1' });
  assert.match(g1.microscopy, /confluent, back-to-back and branching cribriform glands.*5% or less/);
  assert.match(g1.microscopy, /stratified columnar cells displaying oval to elongated, mildly to moderately atypical nuclei, smooth luminal borders and scattered mitoses, consistent with endometrioid carcinoma, FIGO grade 1\./);
  assert.equal(g1.diagnosis, 'ENDOMETRIUM, aspirate - ENDOMETRIOID CARCINOMA, FIGO grade 1');

  const g2 = runOne({ carcinoma: 'Endometrioid carcinoma', figoGrade: '2' });
  assert.match(g2.microscopy, /admixed with solid non-squamous nests \(6-50% of the tumour\)/);
  assert.match(g2.microscopy, /moderately atypical, enlarged vesicular nuclei with visible nucleoli and frequent mitoses, consistent with endometrioid carcinoma, FIGO grade 2\./);

  const g3 = runOne({ carcinoma: 'Endometrioid carcinoma', figoGrade: '3' });
  assert.match(g3.microscopy, /predominantly of solid non-squamous sheets \(more than 50% of the tumour\) with focal residual confluent glandular structures/);
  assert.match(g3.microscopy, /moderate to marked nuclear pleomorphism.*brisk mitotic activity, consistent with endometrioid carcinoma, FIGO grade 3\./);
});

test('endometrioid carcinoma: custom architecture, nuclear atypia, differentiation, necrosis and LVI', () => {
  const out = runOne({
    carcinoma: 'Endometrioid carcinoma',
    figoGrade: '2',
    carcinomaArchitecture: ['Villoglandular', 'Cribriform'],
    nuclearAtypia: 'Marked (nuclear grade 3)',
    endometrioidDiff: ['Squamous differentiation', 'Mucinous differentiation', 'Corded and hyalinised (CHEC) pattern'],
    mitoticActivity: 'Brisk with atypical forms',
    tumourNecrosis: 'Focal',
    lviBiopsy: 'Present'
  });
  assert.match(out.microscopy, /predominantly villoglandular and cribriform architecture/);
  assert.match(out.microscopy, /markedly pleomorphic, hyperchromatic nuclei with prominent nucleoli \(nuclear grade 3\) and brisk mitotic activity with atypical forms/);
  assert.match(out.microscopy, /There is squamous differentiation with morules and keratinising nests, mucinous differentiation with intracytoplasmic mucin and a corded and hyalinised pattern with cords of epithelioid cells in a hyalinised stroma\./);
  assert.match(out.microscopy, /Focal tumour necrosis is present\./);
  assert.match(out.microscopy, /Lymphovascular invasion is present\./);
  assert.match(out.diagnosis, /ENDOMETRIOID CARCINOMA, FIGO grade 2; lymphovascular invasion present$/);
});

test('serous carcinoma and SEIC: enriched defaults, optional features and background deduplication', () => {
  const serDefault = runOne({ carcinoma: 'Serous carcinoma' });
  assert.match(serDefault.microscopy, /complex papillary and glandular architecture with slit-like spaces, epithelial budding and cellular tufting/);
  assert.match(serDefault.microscopy, /prominent macronucleoli, hobnailing and brisk mitotic activity with atypical forms, consistent with serous carcinoma\./);

  const serCustom = runOne({
    carcinoma: 'Serous carcinoma',
    serousFeatures: ['Complex papillary', 'Psammoma bodies', 'Associated SEIC']
  });
  assert.match(serCustom.microscopy, /predominantly complex papillary architecture with epithelial budding and cellular tufting\./);
  assert.match(serCustom.microscopy, /Psammoma bodies are present\./);
  assert.match(serCustom.microscopy, /Adjacent surface and glandular epithelium shows serous endometrial intraepithelial carcinoma \(SEIC\)\./);

  const seicPolyp = runOne({
    carcinoma: 'Serous endometrial intraepithelial carcinoma (SEIC)',
    seicSetting: 'Arising in an endometrial polyp',
    polyp: 'Present',
    phase: 'Inactive (atrophic)'
  });
  assert.match(seicPolyp.microscopy, /abruptly replaced by markedly pleomorphic cells.*prominent macronucleoli, hobnailing, epithelial tufting and frequent mitoses/);
  assert.match(seicPolyp.microscopy, /The lesion arises within fragments of an endometrial polyp\./);
  assert.doesNotMatch(seicPolyp.microscopy, /Fragments of endometrial polyp are also present\./, 'no duplicate polyp line');

  const seicAtrophic = runOne({
    carcinoma: 'Serous endometrial intraepithelial carcinoma (SEIC)',
    seicSetting: 'Arising in atrophic endometrium',
    phase: 'Inactive (atrophic)'
  });
  assert.match(seicAtrophic.microscopy, /The lesion arises in a background of inactive, atrophic endometrium\./);
  assert.doesNotMatch(seicAtrophic.microscopy, /The background endometrium is inactive\./, 'no duplicate atrophic background line');
});

test('clear cell carcinoma: default and tailored morphology features', () => {
  const ccDef = runOne({ carcinoma: 'Clear cell carcinoma' });
  assert.match(ccDef.microscopy, /admixture of tubulocystic, papillary and solid growth patterns, with hyalinised papillary cores/);
  assert.match(ccDef.microscopy, /clear to eosinophilic cytoplasm, distinct cell borders, hobnail nuclei.*modest mitotic activity, consistent with clear cell carcinoma\./);

  const ccCust = runOne({
    carcinoma: 'Clear cell carcinoma',
    clearCellFeatures: ['Tubulocystic', 'Papillary with hyalinised cores', 'Hobnail cells', 'Eosinophilic hyaline globules', 'Targetoid mucin'],
    mitoticActivity: 'Moderate / scattered'
  });
  assert.match(ccCust.microscopy, /an admixture of tubulocystic and papillary growth patterns, with hyalinised papillary cores\./);
  assert.match(ccCust.microscopy, /prominent hobnail nuclei.*scattered mitoses/);
  assert.match(ccCust.microscopy, /Intracytoplasmic eosinophilic hyaline globules are present\./);
  assert.match(ccCust.microscopy, /Focal targetoid intracytoplasmic mucin is noted\./);
});

test('carcinosarcoma: homologous default and heterologous components', () => {
  const hom = runOne({ carcinoma: 'Carcinosarcoma' });
  assert.match(hom.microscopy, /biphasic high-grade malignant neoplasm composed of a high-grade carcinomatous component intimately admixed with a homologous high-grade sarcomatous component of pleomorphic spindle cells; there is an abrupt transition/);
  assert.equal(hom.diagnosis, 'ENDOMETRIUM, aspirate - CARCINOSARCOMA');

  const het = runOne({
    carcinoma: 'Carcinosarcoma',
    csCarcinomatous: ['Serous', 'Endometrioid'],
    csSarcomatous: 'Heterologous, rhabdomyosarcoma'
  });
  assert.match(het.microscopy, /carcinomatous component with serous and endometrioid features intimately admixed with a heterologous sarcomatous component showing rhabdomyoblastic differentiation \(rhabdomyosarcoma\)/);

  const mixedHet = runOne({
    carcinoma: 'Carcinosarcoma',
    csSarcomatous: 'Heterologous, other or mixed (specify)',
    csSarcomatousDetail: 'chondrosarcoma and osteosarcoma.'
  });
  assert.match(mixedHet.microscopy, /heterologous sarcomatous component with chondrosarcoma and osteosarcoma;/);
});

test('undifferentiated vs dedifferentiated carcinoma, mesonephric-like and mixed carcinoma', () => {
  const ud = runOne({ carcinoma: 'Undifferentiated / dedifferentiated carcinoma' });
  assert.match(ud.microscopy, /discohesive small to intermediate-sized round to ovoid cells.*focal rhabdoid morphology/);
  assert.match(ud.microscopy, /areas of geographic necrosis, and no low-grade endometrioid component is identified, consistent with undifferentiated carcinoma\./);
  assert.equal(ud.diagnosis, 'ENDOMETRIUM, aspirate - UNDIFFERENTIATED CARCINOMA');

  const dd = runOne({
    carcinoma: 'Undifferentiated / dedifferentiated carcinoma',
    udSubtype: 'Dedifferentiated carcinoma (with FIGO grade 1 endometrioid component)',
    tumourNecrosis: 'Extensive / geographic'
  });
  assert.match(dd.microscopy, /well-demarcated FIGO grade 1 endometrioid carcinoma component is sharply juxtaposed/);
  assert.match(dd.microscopy, /consistent with dedifferentiated carcinoma\. Extensive geographic tumour necrosis is present\./);
  assert.doesNotMatch(dd.microscopy, /areas of geographic necrosis, consistent with dedifferentiated carcinoma/, 'no duplicate geographic necrosis');
  assert.equal(dd.diagnosis, 'ENDOMETRIUM, aspirate - DEDIFFERENTIATED CARCINOMA');

  const meso = runOne({ carcinoma: 'Mesonephric-like adenocarcinoma' });
  assert.match(meso.microscopy, /dense eosinophilic intraluminal secretions.*nuclear grooves, overlapping nuclei resembling those of papillary thyroid carcinoma/);
  assert.equal(meso.diagnosis, 'ENDOMETRIUM, aspirate - MESONEPHRIC-LIKE ADENOCARCINOMA');

  const mixed = runOne({ carcinoma: 'Mixed carcinoma (specify in notes)' });
  assert.match(mixed.microscopy, /mixed endometrial carcinoma showing two distinct malignant epithelial components/);
  assert.equal(mixed.diagnosis, 'ENDOMETRIUM, aspirate - MIXED CARCINOMA, see microscopic description');
});

test('carcinoma Checks warnings surface in Checks panel only, never in report text', () => {
  const g1Nuc3 = runOne({ carcinoma: 'Endometrioid carcinoma', figoGrade: '1', nuclearAtypia: 'Marked (nuclear grade 3)', p53: 'Aberrant (overexpression)' });
  assert.ok(g1Nuc3.issues.some((x) => /raises architectural grade 1 to FIGO grade 2/i.test(x.message)));
  assert.ok(g1Nuc3.issues.some((x) => /Aberrant p53 in a low-grade endometrioid/i.test(x.message)));
  assert.doesNotMatch(g1Nuc3.report, /raises architectural grade 1|Aberrant p53 in a low-grade/);

  const serWt = runOne({ carcinoma: 'Serous carcinoma', p53: 'Wild type' });
  assert.ok(serWt.issues.some((x) => /Wild-type p53 is unusual/i.test(x.message)));

  const csBlank = runOne({ carcinoma: 'Carcinosarcoma', csSarcomatous: 'Heterologous, other or mixed (specify)', csSarcomatousDetail: '' });
  assert.ok(csBlank.issues.some((x) => /Specify the heterologous sarcomatous/i.test(x.message)));
});

test('progressive disclosure and legacy case_json backward compatibility', () => {
  const visIds = (values) => ['figoGrade', 'carcinomaArchitecture', 'nuclearAtypia', 'endometrioidDiff', 'serousFeatures', 'seicSetting', 'clearCellFeatures', 'csCarcinomatous', 'csSarcomatous', 'udSubtype', 'tumourNecrosis', 'lviBiopsy']
    .filter((id) => isVisible(field(id), values));
  assert.deepEqual(visIds({ specimenType: 'Endometrial aspirate', amount: 'Moderate', carcinoma: 'None' }), []);
  assert.deepEqual(visIds({ specimenType: 'Endometrial aspirate', amount: 'Scanty (inadequate for assessment)', carcinoma: 'Endometrioid carcinoma' }), []);
  assert.deepEqual(visIds({ specimenType: 'Endometrial aspirate', amount: 'Moderate', carcinoma: 'Serous carcinoma' }), ['serousFeatures', 'tumourNecrosis', 'lviBiopsy']);
  assert.deepEqual(visIds({ specimenType: 'Endometrial aspirate', amount: 'Moderate', carcinoma: 'Serous endometrial intraepithelial carcinoma (SEIC)' }), ['seicSetting']);

  // Legacy saved payload without any of the new carcinoma fields
  const legacy = {
    schemaId: schema.id,
    caseTitle: '',
    options: { mmrLine: true },
    parts: [{
      label: 'A',
      values: {
        specimenType: 'Endometrial aspirate',
        amount: 'Moderate',
        phase: 'Inactive (atrophic)',
        carcinoma: 'Endometrioid carcinoma',
        figoGrade: '1',
        mi: 'Not assessable on biopsy',
        p53: 'Wild type',
        mmr: 'Retained (MMR proficient)',
        er: 'Positive',
        pr: 'Positive'
      }
    }]
  };
  const out = generate(schema, generator, legacy);
  assert.doesNotMatch(out.report, /undefined|null/);
  assert.match(out.microscopy, /consistent with endometrioid carcinoma, FIGO grade 1\./);
  assert.match(out.diagnosis, /ENDOMETRIOID CARCINOMA, FIGO grade 1/);
});
