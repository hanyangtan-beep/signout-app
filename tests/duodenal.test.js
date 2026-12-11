// Phase 4: duodenal biopsy template. Wording is deliberate; update the strings only on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
import { loadAll } from '../src/registry.js';
import { marsh, organPhrase, coeliacClause, validate } from '../generators/duodenal.js';

const registry = await loadAll();
const duo = registry.duodenal_biopsy;
const run = (c) => generate(duo.schema, duo.generator, c);
const example = () => ({ ...JSON.parse(JSON.stringify(duo.schema.example)), schemaId: duo.schema.id });
const one = (values) => {
  const c = createCase(duo.schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  return c;
};
const fieldById = (id) => duo.schema.fields.find((f) => f.id === id);

test('template is registered with D2 and bulb defaults', () => {
  assert.ok(duo);
  const c = createCase(duo.schema, 2);
  assert.deepEqual(c.parts.map((p) => p.values.specimenName), ['D2', 'Duodenal bulb']);
});

test('Marsh–Oberhuber derivation and override', () => {
  assert.equal(marsh({ villi: 'Normal', iel: 'Not increased' }), '0');
  assert.equal(marsh({ villi: 'Normal', iel: 'Increased', cryptHyperplasia: 'Absent' }), '1');
  assert.equal(marsh({ villi: 'Normal', iel: 'Increased', cryptHyperplasia: 'Present' }), '2');
  assert.equal(marsh({ villi: 'Mild blunting', iel: 'Increased' }), '3a');
  assert.equal(marsh({ villi: 'Marked blunting', iel: 'Increased' }), '3b');
  assert.equal(marsh({ villi: 'Flat (absent villi)', iel: 'Increased' }), '3c');
  assert.equal(marsh({ villi: 'Marked blunting', iel: 'Not increased' }), null, 'blunting without IELs is outside the scheme');
  assert.equal(marsh({ villi: 'Normal', iel: 'Not increased', marshOverride: '3a' }), '3a');
  assert.equal(marsh({ villi: 'Marked blunting', iel: 'Increased', marshOverride: 'Not stated' }), null);
});

test('organ phrase keeps D-level abbreviations and lower-cases free text', () => {
  const ctx = { schema: duo.schema };
  assert.equal(organPhrase({ values: { specimenName: 'D2' } }, ctx), 'DUODENUM, D2, biopsy');
  assert.equal(organPhrase({ values: { specimenName: 'Duodenal bulb' } }, ctx), 'DUODENUM, bulb, biopsy');
  assert.equal(organPhrase({ values: { specimenName: '' } }, ctx), 'DUODENUM, biopsy');
});

test('default single part is the house normal paragraph with no part letter', () => {
  const out = run(one({}));
  assert.equal(out.specimens, 'Duodenum, D2, biopsy');
  assert.equal(out.microscopy, 'Sections show a piece of duodenal mucosa. The villous and crypt architecture are intact. Intraepithelial lymphocytes are not increased. The lamina propria contains moderate numbers of plasma cells, lymphocytes and eosinophils. Metaplastic changes are absent. No cryptitis, crypt abscess, granuloma, viral cytopathic change or parasite is present. There is no evidence of ulceration, dysplasia or malignancy.');
  assert.equal(out.diagnosis, 'DUODENUM, D2, biopsy - DUODENAL MUCOSA with NO SIGNIFICANT HISTOLOGICAL ABNORMALITY');
  assert.deepEqual(out.issues, []);
});

test('coeliac pattern: Marsh 3b diagnosis, interpretive sentence, and option to suppress it', () => {
  const values = { pieces: '4', villi: 'Marked blunting', iel: 'Increased', ielCount: '45', cryptHyperplasia: 'Present', lpInflammation: 'Increased chronic inflammation' };
  const out = run(one(values));
  assert.equal(out.diagnosis, 'DUODENUM, D2, biopsy - VILLOUS ATROPHY with INTRAEPITHELIAL LYMPHOCYTOSIS AND CRYPT HYPERPLASIA (MARSH 3b), consistent with coeliac disease in the appropriate serological context');
  assert.match(out.microscopy, /^Sections show 4 pieces of duodenal mucosa\. The villi are markedly blunted, with crypt hyperplasia and a reduced villous to crypt ratio\. Intraepithelial lymphocytes are increased \(approximately 45 per 100 enterocytes\), including at the villous tips\./);
  assert.match(out.microscopy, /consistent with coeliac disease in the appropriate serological context; other causes/);
  const c = one(values);
  c.options.coeliacComment = false;
  assert.doesNotMatch(run(c).microscopy, /consistent with coeliac disease/);
});

test('Marsh 1 and blunting without IELs are flagged with a comment', () => {
  assert.equal(coeliacClause({ villi: 'Normal', iel: 'Increased', cryptHyperplasia: 'Absent' }), 'INCREASED INTRAEPITHELIAL LYMPHOCYTES WITH PRESERVED VILLOUS ARCHITECTURE (MARSH 1); see comment');
  const m1 = run(one({ iel: 'Increased' }));
  assert.match(m1.microscopy, /Correlation with coeliac serology is recommended\./);
  const blunt = run(one({ villi: 'Mild blunting' }));
  assert.equal(blunt.diagnosis, 'DUODENUM, D2, biopsy - VILLOUS BLUNTING without intraepithelial lymphocytosis; see comment');
  assert.match(blunt.microscopy, /not typical of coeliac disease/);
});

test('peptic duodenitis, giardiasis, Helicobacter and adenoma clauses', () => {
  const peptic = run(one({ specimenName: 'Duodenal bulb', brunner: 'Brunner gland hyperplasia', foveolar: 'Present', activity: 'Erosion', hpylori: 'Present' }));
  assert.equal(peptic.diagnosis, 'DUODENUM, bulb, biopsy - ACTIVE PEPTIC DUODENITIS with EROSION; Helicobacter-like organisms present');
  assert.match(peptic.microscopy, /There is surface erosion with reactive epithelial change and neutrophilic inflammation\. Brunner gland hyperplasia and gastric foveolar metaplasia of the surface epithelium are present\. Helicobacter-like organisms/);
  assert.doesNotMatch(peptic.microscopy, /No cryptitis/);
  assert.match(peptic.microscopy, /There is no evidence of ulceration, dysplasia or malignancy\.$/);

  const giardia = run(one({ giardia: 'Present' }));
  assert.equal(giardia.diagnosis, 'DUODENUM, D2, biopsy - GIARDIASIS');
  assert.match(giardia.microscopy, /Pear-shaped trophozoites consistent with Giardia/);
  assert.doesNotMatch(giardia.microscopy, /or parasite is present/);

  const adenoma = run(one({ neoplasia: 'Adenoma, low grade dysplasia' }));
  assert.equal(adenoma.diagnosis, 'DUODENUM, D2, biopsy - TUBULAR ADENOMA with LOW GRADE DYSPLASIA');
  assert.match(adenoma.microscopy, /There is no evidence of ulceration\.$/);
});

test('example case renders two parts with a SUMMARY line', () => {
  const out = run(example());
  assert.match(out.specimens, /^\(A\) Duodenal bulb, biopsy\n\(B\) Duodenum, D2, biopsy$/);
  assert.match(out.diagnosis, /\(A\) DUODENUM, bulb, biopsy - ACTIVE PEPTIC DUODENITIS\n\(B\) DUODENUM, D2, biopsy - VILLOUS ATROPHY/);
  assert.match(out.diagnosis, /\n\nSUMMARY: Highest Marsh.Oberhuber type 3b \(part B\); peptic duodenitis in part A\.$/);
  assert.deepEqual(out.issues, []);
  const c = example();
  c.options.summary = false;
  assert.doesNotMatch(run(c).diagnosis, /SUMMARY/);
});

test('progressive visibility of neoplasia fields follows showIf rules', () => {
  const adenoFields = ['adenoGrade', 'adenoSubtype', 'tumourNecrosis', 'lviBiopsy', 'mmr'];
  const netFields = ['netGrade', 'netKi67', 'netMitoses', 'netIhc'];
  const allNew = ['adenomaType', ...adenoFields, ...netFields, 'ihcOther'];

  const noneVals = createCase(duo.schema, 1).parts[0].values;
  for (const id of allNew) assert.equal(isVisible(fieldById(id), noneVals), false, `${id} hidden when neoplasia is None`);

  for (const neo of ['Adenoma, low grade dysplasia', 'Adenoma, high grade dysplasia']) {
    const v = { ...noneVals, neoplasia: neo };
    assert.equal(isVisible(fieldById('adenomaType'), v), true);
    assert.equal(isVisible(fieldById('ihcOther'), v), true);
    for (const id of [...adenoFields, ...netFields]) assert.equal(isVisible(fieldById(id), v), false);
  }

  const adenoVals = { ...noneVals, neoplasia: 'Adenocarcinoma' };
  for (const id of [...adenoFields, 'ihcOther']) assert.equal(isVisible(fieldById(id), adenoVals), true);
  for (const id of ['adenomaType', ...netFields]) assert.equal(isVisible(fieldById(id), adenoVals), false);

  const netVals = { ...noneVals, neoplasia: 'Neuroendocrine tumour' };
  for (const id of [...netFields, 'ihcOther']) assert.equal(isVisible(fieldById(id), netVals), true);
  for (const id of ['adenomaType', ...adenoFields]) assert.equal(isVisible(fieldById(id), netVals), false);

  for (const neo of ['Neuroendocrine carcinoma (poorly differentiated)', 'Brunner gland hamartoma / adenoma', 'Atypical lymphoid infiltrate']) {
    const v = { ...noneVals, neoplasia: neo };
    assert.equal(isVisible(fieldById('ihcOther'), v), true);
    for (const id of ['adenomaType', ...adenoFields, ...netFields]) assert.equal(isVisible(fieldById(id), v), false);
  }
});

test('adenoma types tailor microscopy and diagnosis for both LGD and HGD while keeping Tubular default intact', () => {
  const lgdCases = [
    ['Tubular (default)', 'TUBULAR ADENOMA with LOW GRADE DYSPLASIA', /adenoma composed of tubular glands/],
    ['Tubulovillous', 'TUBULOVILLOUS ADENOMA with LOW GRADE DYSPLASIA', /tubulovillous adenoma composed of mixed tubular and villous fronds/],
    ['Villous', 'VILLOUS ADENOMA with LOW GRADE DYSPLASIA', /villous adenoma composed of elongated papillary fronds/],
    ['Pyloric gland adenoma', 'PYLORIC GLAND ADENOMA with LOW GRADE DYSPLASIA', /pyloric gland adenoma composed of closely packed, dilated pyloric-type tubules.*ground-glass cytoplasm/],
    ['Gastric foveolar-type adenoma', 'GASTRIC FOVEOLAR-TYPE ADENOMA with LOW GRADE DYSPLASIA', /gastric foveolar-type adenoma.*apical neutral mucin caps/],
    ['Brunner gland adenoma / hamartoma', 'BRUNNER GLAND ADENOMA / HAMARTOMA with LOW GRADE DYSPLASIA', /polypoid Brunner gland lesion.*hyperplastic mucinous Brunner glands/],
  ];
  for (const [adenomaType, dxWant, microRe] of lgdCases) {
    const out = run(one({ neoplasia: 'Adenoma, low grade dysplasia', adenomaType }));
    assert.equal(out.diagnosis, `DUODENUM, D2, biopsy - ${dxWant}`);
    assert.match(out.microscopy, microRe);
    assert.match(out.microscopy, /No high grade dysplasia or invasive malignancy is seen\./);
  }

  const hgdCases = [
    ['Tubular (default)', 'ADENOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined', /adenoma showing complex glandular architecture/],
    ['Tubulovillous', 'TUBULOVILLOUS ADENOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined', /tubulovillous adenoma showing mixed tubular and villous architecture/],
    ['Villous', 'VILLOUS ADENOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined', /villous adenoma composed of complex elongated villous fronds/],
    ['Pyloric gland adenoma', 'PYLORIC GLAND ADENOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined', /pyloric gland adenoma.*ground-glass cytoplasm/],
    ['Gastric foveolar-type adenoma', 'GASTRIC FOVEOLAR-TYPE ADENOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined', /gastric foveolar-type adenoma.*mucin depletion/],
    ['Brunner gland adenoma / hamartoma', 'BRUNNER GLAND ADENOMA / HAMARTOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined', /polypoid Brunner gland lesion.*overlying dysplastic epithelium/],
  ];
  for (const [adenomaType, dxWant, microRe] of hgdCases) {
    const out = run(one({ neoplasia: 'Adenoma, high grade dysplasia', adenomaType }));
    assert.equal(out.diagnosis, `DUODENUM, D2, biopsy - ${dxWant}`);
    assert.match(out.microscopy, microRe);
    assert.match(out.microscopy, /No invasive malignancy is seen in the material examined\./);
  }
});

test('adenocarcinoma supports subtypes, grades, necrosis, LVI, MMR and extra IHC', () => {
  const base = run(one({ neoplasia: 'Adenocarcinoma' }));
  assert.equal(base.diagnosis, 'DUODENUM, D2, biopsy - ADENOCARCINOMA');
  assert.match(base.microscopy, /Infiltrating irregular glands lined by markedly atypical cells with a desmoplastic stromal response are present, consistent with adenocarcinoma\./);

  const pb = run(one({
    neoplasia: 'Adenocarcinoma',
    adenoGrade: 'Moderately differentiated',
    adenoSubtype: 'Pancreatobiliary / ampullary type',
    tumourNecrosis: 'Focal',
    lviBiopsy: 'Present',
    mmr: 'Loss of MLH1 and PMS2',
    ihcOther: 'MUC1 and CK7 positive; CDX2 and CK20 negative',
  }));
  assert.equal(pb.diagnosis, 'DUODENUM, D2, biopsy - MODERATELY DIFFERENTIATED ADENOCARCINOMA, PANCREATOBILIARY / AMPULLARY TYPE; lymphovascular invasion present; mismatch repair deficient (loss of MLH1 and PMS2)');
  assert.match(pb.microscopy, /small angulated tubular glands.*moderately differentiated adenocarcinoma of pancreatobiliary \/ ampullary type\./);
  assert.match(pb.microscopy, /Focal tumour necrosis is present\./);
  assert.match(pb.microscopy, /Lymphovascular invasion is present\./);
  assert.match(pb.microscopy, /loss of nuclear expression of MLH1 and PMS2 in the tumour cells, with retained MSH2 and MSH6 \(mismatch repair deficient\)\./);
  assert.match(pb.microscopy, /Immunohistochemistry: MUC1 and CK7 positive; CDX2 and CK20 negative\./);

  const muc = run(one({
    neoplasia: 'Adenocarcinoma',
    adenoGrade: 'Well differentiated',
    adenoSubtype: 'Mucinous adenocarcinoma',
    tumourNecrosis: 'Absent',
    lviBiopsy: 'Not identified',
    mmr: 'Retained (MLH1, PMS2, MSH2, MSH6)',
  }));
  assert.equal(muc.diagnosis, 'DUODENUM, D2, biopsy - WELL DIFFERENTIATED MUCINOUS ADENOCARCINOMA; mismatch repair proficient (retained MLH1, PMS2, MSH2 and MSH6)');
  assert.match(muc.microscopy, /Abundant pools of extracellular mucin.*well differentiated mucinous adenocarcinoma\./);
  assert.match(muc.microscopy, /No tumour necrosis is identified\./);
  assert.match(muc.microscopy, /No lymphovascular invasion is identified in the biopsy material\./);
  assert.match(muc.microscopy, /retained nuclear expression of MLH1, PMS2, MSH2 and MSH6 in the tumour cells \(mismatch repair proficient\)\./);

  const srcc = run(one({
    neoplasia: 'Adenocarcinoma',
    adenoGrade: 'Poorly differentiated',
    adenoSubtype: 'Poorly cohesive / signet-ring cell carcinoma',
    tumourNecrosis: 'Extensive',
    mmr: 'Loss of MSH2 and MSH6',
  }));
  assert.equal(srcc.diagnosis, 'DUODENUM, D2, biopsy - POORLY COHESIVE / SIGNET-RING CELL CARCINOMA, POORLY DIFFERENTIATED; mismatch repair deficient (loss of MSH2 and MSH6)');
  assert.match(srcc.microscopy, /signet-ring cells.*poorly cohesive \/ signet-ring cell carcinoma \(poorly differentiated\)\./);
  assert.match(srcc.microscopy, /Extensive tumour necrosis is present\./);

  const med = run(one({
    neoplasia: 'Adenocarcinoma',
    adenoSubtype: 'Medullary carcinoma',
    mmr: 'Isolated loss of PMS2',
  }));
  assert.equal(med.diagnosis, 'DUODENUM, D2, biopsy - MEDULLARY CARCINOMA; mismatch repair deficient (isolated loss of PMS2)');
  assert.match(med.microscopy, /intratumoural and peritumoural lymphocytic infiltrate.*consistent with medullary carcinoma\./);

  const msh6 = run(one({
    neoplasia: 'Adenocarcinoma',
    adenoGrade: 'Poorly differentiated',
    mmr: 'Isolated loss of MSH6',
    ihcOther: 'Immunohistochemistry shows CDX2 positivity.',
  }));
  assert.equal(msh6.diagnosis, 'DUODENUM, D2, biopsy - POORLY DIFFERENTIATED ADENOCARCINOMA; mismatch repair deficient (isolated loss of MSH6)');
  assert.match(msh6.microscopy, /Immunohistochemistry shows CDX2 positivity\./);
  assert.doesNotMatch(msh6.microscopy, /Immunohistochemistry: Immunohistochemistry/);
});

test('neuroendocrine tumour renders IHC confirmation, Ki-67, mitoses and WHO grade cleanly', () => {
  const ungraded = run(one({ neoplasia: 'Neuroendocrine tumour' }));
  assert.equal(ungraded.diagnosis, 'DUODENUM, D2, biopsy - WELL DIFFERENTIATED NEUROENDOCRINE TUMOUR; see comment');
  assert.match(ungraded.microscopy, /synaptophysin, chromogranin and Ki-67 are recommended for confirmation and grading\./);

  const g1 = run(one({
    neoplasia: 'Neuroendocrine tumour',
    netGrade: 'Grade 1 (G1)',
    netKi67: '2%',
    netMitoses: '<2 per 2 mm2',
    netIhc: ['Synaptophysin positive', 'Chromogranin A positive', 'INSM1 positive'],
  }));
  assert.equal(g1.diagnosis, 'DUODENUM, D2, biopsy - WELL DIFFERENTIATED NEUROENDOCRINE TUMOUR, GRADE 1');
  assert.match(g1.microscopy, /consistent with a well differentiated neuroendocrine tumour, grade 1\./);
  assert.match(g1.microscopy, /The mitotic count is <2 per 2 mm2\./);
  assert.match(g1.microscopy, /On immunohistochemistry, the tumour cells are positive for synaptophysin, chromogranin A and INSM1\./);
  assert.match(g1.microscopy, /The Ki-67 proliferation index is 2%\./);
  assert.doesNotMatch(g1.microscopy, /recommended for confirmation and grading/);
  assert.deepEqual(g1.issues, []);

  const g2 = run(one({
    neoplasia: 'Neuroendocrine tumour',
    netGrade: 'Grade 2 (G2)',
    netKi67: '8',
    netIhc: ['Synaptophysin positive', 'Gastrin positive'],
  }));
  assert.equal(g2.diagnosis, 'DUODENUM, D2, biopsy - WELL DIFFERENTIATED NEUROENDOCRINE TUMOUR, GRADE 2');
  assert.match(g2.microscopy, /positive for synaptophysin and gastrin\./);
  assert.match(g2.microscopy, /The Ki-67 proliferation index is 8%\./);
  assert.deepEqual(g2.issues, []);

  const ihcOnly = run(one({
    neoplasia: 'Neuroendocrine tumour',
    netIhc: ['Synaptophysin positive', 'Somatostatin positive'],
  }));
  assert.equal(ihcOnly.diagnosis, 'DUODENUM, D2, biopsy - WELL DIFFERENTIATED NEUROENDOCRINE TUMOUR');
  assert.match(ihcOnly.microscopy, /positive for synaptophysin and somatostatin\./);
  assert.match(ihcOnly.microscopy, /Ki-67 proliferation index is recommended for grading\./);
});

test('additional neoplasia entities (NEC and Brunner gland hamartoma) and multi-part summary', () => {
  const nec = run(one({ neoplasia: 'Neuroendocrine carcinoma (poorly differentiated)', ihcOther: 'Synaptophysin and INSM1 positive; Ki-67 >80%' }));
  assert.equal(nec.diagnosis, 'DUODENUM, D2, biopsy - POORLY DIFFERENTIATED NEUROENDOCRINE CARCINOMA');
  assert.match(nec.microscopy, /nuclear moulding, brisk mitotic activity and tumour necrosis.*poorly differentiated neuroendocrine carcinoma\./);
  assert.match(nec.microscopy, /Immunohistochemistry: Synaptophysin and INSM1 positive; Ki-67 >80%\./);

  const brunner = run(one({ specimenName: 'Duodenal bulb', neoplasia: 'Brunner gland hamartoma / adenoma' }));
  assert.equal(brunner.diagnosis, 'DUODENUM, bulb, biopsy - BRUNNER GLAND HAMARTOMA / ADENOMA');
  assert.match(brunner.microscopy, /lobules of bland mucinous Brunner glands.*No dysplasia or malignancy is seen\./);

  const multi = createCase(duo.schema, 2);
  multi.parts[0].values.neoplasia = 'Brunner gland hamartoma / adenoma';
  multi.parts[1].values.neoplasia = 'Neuroendocrine carcinoma (poorly differentiated)';
  const out = run(multi);
  assert.match(out.diagnosis, /SUMMARY: Brunner gland hamartoma \/ adenoma and poorly differentiated neuroendocrine carcinoma in parts A and B\.$/);
});

test('clinical Checks validate() flags MMR, NET grading/Ki-67 discordance, non-coeliac blunting and HGD biopsy', () => {
  const adenoNoMmr = run(one({ neoplasia: 'Adenocarcinoma' }));
  assert.ok(adenoNoMmr.issues.some((i) => i.level === 'info' && i.field === 'mmr' && /MMR|mismatch repair/i.test(i.message)));
  assert.doesNotMatch(adenoNoMmr.microscopy, /Lynch/i, 'clinical guidance stays in Checks, not report prose');

  const adenoWithMmr = run(one({ neoplasia: 'Adenocarcinoma', mmr: 'Retained (MLH1, PMS2, MSH2, MSH6)' }));
  assert.equal(adenoWithMmr.issues.filter((i) => i.field === 'mmr').length, 0);

  const netNoKi67 = run(one({ neoplasia: 'Neuroendocrine tumour', netGrade: 'Grade 1 (G1)' }));
  assert.ok(netNoKi67.issues.some((i) => i.level === 'info' && i.field === 'netKi67' && /Ki-67/i.test(i.message)));

  const netHighKi67G1 = run(one({ neoplasia: 'Neuroendocrine tumour', netGrade: 'Grade 1 (G1)', netKi67: '25%' }));
  assert.ok(netHighKi67G1.issues.some((i) => i.level === 'warn' && i.field === 'netGrade' && /discordance/i.test(i.message)));

  const netHighKi67G2 = run(one({ neoplasia: 'Neuroendocrine tumour', netGrade: 'Grade 2 (G2)', netKi67: '>20%' }));
  assert.ok(netHighKi67G2.issues.some((i) => i.level === 'warn' && i.field === 'netGrade' && /discordance/i.test(i.message)));

  const netHighKi67G3 = run(one({ neoplasia: 'Neuroendocrine tumour', netGrade: 'Grade 3 (G3)', netKi67: '25%' }));
  assert.equal(netHighKi67G3.issues.length, 0);

  const netMidKi67G1 = run(one({ neoplasia: 'Neuroendocrine tumour', netGrade: 'Grade 1 (G1)', netKi67: '10%' }));
  assert.ok(netMidKi67G1.issues.some((i) => i.level === 'warn' && i.field === 'netGrade' && /discordance/i.test(i.message)));

  const netUnder3G1 = run(one({ neoplasia: 'Neuroendocrine tumour', netGrade: 'Grade 1 (G1)', netKi67: '<3%' }));
  assert.equal(netUnder3G1.issues.length, 0);

  const bluntNoIel = run(one({ villi: 'Marked blunting', iel: 'Not increased' }));
  assert.ok(bluntNoIel.issues.some((i) => i.level === 'info' && i.field === 'villi' && /NSAIDs.*olmesartan/i.test(i.message)));

  const bluntWithIel = run(one({ villi: 'Marked blunting', iel: 'Increased' }));
  assert.equal(bluntWithIel.issues.length, 0);

  const hgd = run(one({ neoplasia: 'Adenoma, high grade dysplasia' }));
  assert.ok(hgd.issues.some((i) => i.level === 'info' && i.field === 'neoplasia' && /endoscop/i.test(i.message)));

  const lgd = run(one({ neoplasia: 'Adenoma, low grade dysplasia' }));
  assert.equal(lgd.issues.length, 0);

  assert.equal(validate({ values: {} }).length, 0);
});

test('legacy saved case_json payloads without new fields load and generate cleanly', () => {
  const legacyBase = {
    specimenName: 'D2',
    pieces: '2',
    villi: 'Normal',
    iel: 'Not increased',
    ielCount: '',
    cryptHyperplasia: 'Absent',
    lpInflammation: 'Normal',
    activity: 'Absent',
    eosinophils: 'Not increased',
    brunner: 'Not prominent',
    foveolar: 'Absent',
    hpylori: 'Not identified',
    giardia: 'Not identified',
    granuloma: 'Absent',
    other: 'None',
    neoplasia: 'None',
    marshOverride: 'Auto',
    additionalNotes: '',
  };
  const makeLegacy = (over = {}) => ({
    schemaId: 'duodenal_biopsy',
    caseTitle: '',
    options: { includeHeader: false, summary: true, coeliacComment: true },
    parts: [{ label: 'A', values: { ...legacyBase, ...over } }],
  });

  const lgd = run(makeLegacy({ neoplasia: 'Adenoma, low grade dysplasia' }));
  assert.equal(lgd.diagnosis, 'DUODENUM, D2, biopsy - TUBULAR ADENOMA with LOW GRADE DYSPLASIA');
  assert.match(lgd.microscopy, /There is an adenoma composed of tubular glands/);

  const hgd = run(makeLegacy({ neoplasia: 'Adenoma, high grade dysplasia' }));
  assert.equal(hgd.diagnosis, 'DUODENUM, D2, biopsy - ADENOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined');

  const adeno = run(makeLegacy({ neoplasia: 'Adenocarcinoma' }));
  assert.equal(adeno.diagnosis, 'DUODENUM, D2, biopsy - ADENOCARCINOMA');

  const net = run(makeLegacy({ neoplasia: 'Neuroendocrine tumour' }));
  assert.equal(net.diagnosis, 'DUODENUM, D2, biopsy - WELL DIFFERENTIATED NEUROENDOCRINE TUMOUR; see comment');
  assert.match(net.microscopy, /synaptophysin, chromogranin and Ki-67 are recommended for confirmation and grading\./);
});
