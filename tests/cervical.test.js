// Phase 4: cervical biopsy template. Wording is deliberate; update the strings only on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
import { loadAll } from '../src/registry.js';
import { squamousRank, glandularRank, organPhrase, squamousClause } from '../generators/cervical.js';

const registry = await loadAll();
const cx = registry.cervical_biopsy;
const run = (c) => generate(cx.schema, cx.generator, c);
const example = () => ({ ...JSON.parse(JSON.stringify(cx.schema.example)), schemaId: cx.schema.id });
const one = (values, caseFields = {}) => {
  const c = createCase(cx.schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  return { ...c, ...caseFields };
};
const field = (id) => cx.schema.fields.find((f) => f.id === id);

test('template is registered; third part defaults to endocervical curettings', () => {
  assert.ok(cx);
  const c = createCase(cx.schema, 3);
  assert.deepEqual(c.parts.map((p) => p.values.specimenType), ['Cervical biopsy', 'Cervical biopsy', 'Endocervical curettings']);
  assert.equal(cx.schema.caseFields[0].id, 'cytology');
});

test('ranking helpers and organ phrases', () => {
  assert.equal(squamousRank({ squamous: 'Negative', koilocytosis: 'Present' }), 1, 'koilocytosis alone is HPV effect');
  assert.equal(squamousRank({ squamous: 'HSIL (CIN III)' }), 4);
  assert.equal(squamousRank({ specimenType: 'Endocervical curettings', eccContent: 'Mucus and blood only (inadequate)', squamous: 'HSIL (CIN III)' }), 0, 'inadequate curettings carry no lesion');
  assert.equal(glandularRank({ glandular: 'Adenocarcinoma in situ, HPV-associated' }), 1);
  assert.equal(glandularRank({ glandular: 'Adenocarcinoma, HPV-associated (mucinous / intestinal type)' }), 2);
  assert.equal(glandularRank({ glandular: 'Adenocarcinoma, HPV-independent (clear cell type)' }), 2);
  assert.equal(glandularRank({ glandular: 'Adenocarcinoma, HPV-independent (mesonephric type)' }), 2);
  assert.equal(glandularRank({ glandular: 'Adenosquamous carcinoma' }), 2);
  assert.equal(glandularRank({ glandular: 'High-grade neuroendocrine carcinoma' }), 2);
  assert.equal(organPhrase({ values: { specimenType: 'Cervical biopsy', specimenName: '12 o\'clock' } }), "CERVIX, cervical biopsy at 12 o'clock");
  assert.equal(organPhrase({ values: { specimenType: 'Cervical biopsy', specimenName: 'Cervix 3 o\'clock' } }), "CERVIX, cervical biopsy at 3 o'clock");
  assert.equal(organPhrase({ values: { specimenType: 'Endocervical curettings' } }), 'ENDOCERVICAL CURETTINGS');
  assert.equal(organPhrase({ values: { specimenType: 'Cervical polyp' } }), 'CERVIX, polypectomy', 'the commonest released head (2026-10-05)');
});

test('default single biopsy is the house negative paragraph with no part letter', () => {
  const out = run(one({}));
  assert.equal(out.specimens, 'Cervix, biopsy');
  assert.equal(out.microscopy, 'Serial sections show a piece of cervical transformation zone mucosa. The squamous epithelium shows normal maturation and no CIN is seen. The endocervical glands are unremarkable. There is no evidence of squamous intraepithelial lesion, glandular dysplasia or malignancy.');
  assert.equal(out.diagnosis, 'CERVIX, cervical biopsy - NO EVIDENCE OF SQUAMOUS INTRAEPITHELIAL LESION OR MALIGNANCY');
});

test('LSIL with koilocytosis follows the house diagnosis string', () => {
  const out = run(one({ specimenName: "6 o'clock", tissue: 'Ectocervical mucosa', squamous: 'LSIL (CIN I)', koilocytosis: 'Present' }));
  assert.equal(out.diagnosis, "CERVIX, cervical biopsy at 6 o'clock - LOW GRADE SQUAMOUS INTRAEPITHELIAL LESION (LSIL / CIN I AND HPV EFFECT)");
  assert.equal(out.microscopy, 'Serial sections show a piece of ectocervical mucosa. Focally, the squamous epithelium shows enlarged hyperchromatic nuclei limited to the basal third, with maturation towards the surface. Koilocytosis is also seen. There is no evidence of high grade squamous intraepithelial lesion or malignancy.');
  const hpvOnly = run(one({ koilocytosis: 'Present' }));
  assert.match(hpvOnly.diagnosis, /- LOW GRADE SQUAMOUS INTRAEPITHELIAL LESION \(HPV EFFECT\)$/);
  assert.match(hpvOnly.microscopy, /no CIN is seen\. Koilocytosis is present\./);
});

test('HSIL: CIN grade, gland involvement, p16/Ki-67 sentence, invasion caveat', () => {
  const out = run(one({ specimenName: "12 o'clock", squamous: 'HSIL (CIN III)', glandInvolvement: 'Involved', p16: 'Block positive', ki67: 'Extends into the upper two-thirds' }));
  assert.equal(out.diagnosis, "CERVIX, cervical biopsy at 12 o'clock - HIGH GRADE SQUAMOUS INTRAEPITHELIAL LESION (HSIL / CIN III) with endocervical gland involvement");
  assert.match(out.microscopy, /full thickness loss of maturation .* The lesion extends into endocervical glands\. No stromal invasion is identified\. On immunohistochemistry, p16 shows strong diffuse block positivity and Ki-67 labels nuclei extending into the upper two-thirds of the epithelium, supporting a high grade lesion\. There is no evidence of invasive malignancy\.$/);
  assert.doesNotMatch(out.microscopy, /endocervical glands are unremarkable/);

  const cin2 = squamousClause({ squamous: 'HSIL (CIN II)', koilocytosis: 'Present', invasionSuspicious: 'Cannot be excluded' });
  assert.equal(cin2, 'HIGH GRADE SQUAMOUS INTRAEPITHELIAL LESION (HSIL / CIN II AND HPV EFFECT); early stromal invasion cannot be excluded, excision recommended for definitive assessment');
});

test('invasive squamous cell carcinoma and glandular lesions', () => {
  const scc = run(one({ squamous: 'Squamous cell carcinoma', sccType: 'Keratinising', invasionDepth: '3', lvi: 'Present' }));
  assert.equal(scc.diagnosis, 'CERVIX, cervical biopsy - INVASIVE SQUAMOUS CELL CARCINOMA, keratinising type, depth of invasion at least 3 mm, with lymphovascular invasion');
  assert.match(scc.microscopy, /invasive keratinising squamous cell carcinoma .* to a depth of at least 3 mm in this biopsy\. Lymphovascular invasion is present\./);
  assert.doesNotMatch(scc.microscopy, /no evidence of/);

  const ais = run(one({ squamous: 'HSIL (CIN II)', glandular: 'Adenocarcinoma in situ, HPV-associated' }));
  assert.equal(ais.diagnosis, 'CERVIX, cervical biopsy - HIGH GRADE SQUAMOUS INTRAEPITHELIAL LESION (HSIL / CIN II); ADENOCARCINOMA IN SITU, HPV-associated');
  assert.match(ais.microscopy, /adenocarcinoma in situ of HPV-associated type\. No stromal invasion is identified\. There is no evidence of invasive malignancy\.$/);

  const gastric = run(one({ glandular: 'Adenocarcinoma, HPV-independent (gastric type)' }));
  assert.equal(gastric.diagnosis, 'CERVIX, cervical biopsy - INVASIVE ADENOCARCINOMA, HPV-independent (gastric type)');
});

test('benign findings, cytology discordance comment, polyp and inadequate curettings', () => {
  const cerv = run(one({ benign: 'Chronic cervicitis', correlation: 'Lesion reported on cytology is not represented' }, { cytology: 'HSIL' }));
  assert.equal(cerv.diagnosis, 'CERVIX, cervical biopsy - CHRONIC CERVICITIS; no evidence of dysplasia or malignancy; see comment');
  assert.match(cerv.microscopy, /lymphocytes and plasma cells\. There is no evidence of squamous intraepithelial lesion, glandular dysplasia or malignancy\. The HSIL reported on cytology is not represented in this biopsy; correlation with the colposcopic findings and further sampling are suggested if clinically indicated\.$/);

  // 2026-10-05 (user request): a polyp is described as one and signed out by its type alone.
  const polyp = run(one({ specimenType: 'Cervical polyp', benign: 'Endocervical polyp' }));
  assert.equal(polyp.specimens, 'Cervix, polyp');
  assert.equal(polyp.diagnosis, 'CERVIX, polypectomy - ENDOCERVICAL POLYP', 'the benign pick is not repeated');
  assert.equal(polyp.microscopy, 'Sections show a polypoid piece of tissue composed of endocervical glands, some cystically dilated, lined by mucinous columnar epithelium and set in a fibrovascular stroma with a chronic inflammatory infiltrate. There is no evidence of squamous intraepithelial lesion, glandular dysplasia or malignancy.');

  const ecc = run(one({ specimenType: 'Endocervical curettings', eccContent: 'Mucus and blood only (inadequate)', squamous: 'HSIL (CIN III)' }));
  assert.equal(ecc.microscopy, 'Sections show mucus and blood only. No epithelium is present for assessment.');
  assert.equal(ecc.diagnosis, 'ENDOCERVICAL CURETTINGS - MUCUS AND BLOOD ONLY; NO EPITHELIUM FOR ASSESSMENT (INADEQUATE)');
});

test('example case renders three parts with a SUMMARY line', () => {
  const out = run(example());
  assert.equal(out.specimens, "(A) Cervix, 12 o'clock, biopsy\n(B) Cervix, 6 o'clock, biopsy\n(C) Endocervical curettings");
  assert.match(out.diagnosis, /^\(A\) CERVIX, cervical biopsy at 12 o'clock - HIGH GRADE SQUAMOUS INTRAEPITHELIAL LESION \(HSIL \/ CIN III\) with endocervical gland involvement\n\(B\) .*LSIL \/ CIN I AND HPV EFFECT\)\n\(C\) ENDOCERVICAL CURETTINGS - NO EVIDENCE OF SQUAMOUS INTRAEPITHELIAL LESION OR MALIGNANCY\n\nSUMMARY: Highest grade squamous lesion HSIL \(CIN III\) in part A\.$/);
  assert.match(out.microscopy, /\(C\) Sections show fragments of endocervical mucosa and mucus\. The endocervical glands are unremarkable\./);
  const c = example();
  c.options.summary = false;
  assert.doesNotMatch(run(c).diagnosis, /SUMMARY/);
});

test('progressive visibility of enriched cervical carcinoma fields', () => {
  const sccOnly = ['sccGrade', 'sccVariant', 'sccHpvStatus'];
  const invasiveFields = ['pni', 'tumourNecrosis'];
  for (const id of [...sccOnly, ...invasiveFields]) {
    assert.ok(!isVisible(field(id), { specimenType: 'Cervical biopsy', squamous: 'Negative', glandular: 'Negative' }), `${id} hidden on negative biopsy`);
    assert.ok(!isVisible(field(id), { specimenType: 'Cervical biopsy', squamous: 'HSIL (CIN III)', glandular: 'Negative' }), `${id} hidden on HSIL`);
    assert.ok(isVisible(field(id), { specimenType: 'Cervical biopsy', squamous: 'Squamous cell carcinoma', glandular: 'Negative' }), `${id} visible on cervical SCC`);
    assert.ok(!isVisible(field(id), { specimenType: 'Vulval biopsy', vulvaSquamous: 'Squamous cell carcinoma', squamous: 'Squamous cell carcinoma' }), `${id} hidden on vulval biopsy`);
    assert.ok(!isVisible(field(id), { specimenType: 'Vaginal biopsy', vaginaSquamous: 'Squamous cell carcinoma', squamous: 'Squamous cell carcinoma' }), `${id} hidden on vaginal biopsy`);
  }
  for (const id of invasiveFields) {
    assert.ok(isVisible(field(id), { specimenType: 'Cervical biopsy', squamous: 'Negative', glandular: 'Adenocarcinoma, HPV-independent (clear cell type)' }), `${id} visible on invasive glandular carcinoma`);
    assert.ok(!isVisible(field(id), { specimenType: 'Cervical biopsy', squamous: 'Negative', glandular: 'Adenocarcinoma in situ, HPV-associated' }), `${id} hidden on AIS`);
  }
  for (const id of sccOnly) {
    assert.ok(!isVisible(field(id), { specimenType: 'Cervical biopsy', squamous: 'Negative', glandular: 'Adenocarcinoma, HPV-associated' }), `${id} hidden on pure adenocarcinoma`);
  }
});

test('enriched cervical SCC: grade, WHO 2020 variants, HPV status, necrosis, PNI and backward compatibility', () => {
  const full = run(one({
    squamous: 'Squamous cell carcinoma',
    sccType: 'Non-keratinising',
    sccGrade: 'Moderately differentiated',
    sccVariant: 'Basaloid',
    sccHpvStatus: 'HPV-associated',
    invasionDepth: '4',
    lvi: 'Present',
    pni: 'Present',
    tumourNecrosis: 'Extensive',
    p16: 'Block positive',
  }));
  assert.equal(full.diagnosis, 'CERVIX, cervical biopsy - INVASIVE SQUAMOUS CELL CARCINOMA, moderately differentiated, non-keratinising type, basaloid variant, HPV-associated, depth of invasion at least 4 mm, with lymphovascular and perineural invasion');
  assert.match(full.microscopy, /invasive HPV-associated moderately differentiated non-keratinising squamous cell carcinoma/);
  assert.match(full.microscopy, /basaloid features.*peripheral palisading.*central comedonecrosis/);
  assert.match(full.microscopy, /Lymphovascular invasion is present\. Perineural invasion is present\. Extensive tumour necrosis is present\./);
  assert.deepEqual(full.issues, []);

  // All other WHO 2020 variants & necrosis/PNI options
  const variantExpectations = [
    ['Warty', /warty \(condylomatous\) features.*koilocytic atypia/, /warty variant/],
    ['Verrucous', /verrucous features.*pushing bulbous rete ridges.*keratinising/, /verrucous variant/],
    ['Papillary', /papillary architecture with fibrovascular cores/, /papillary variant/],
    ['Lymphoepithelioma-like', /lymphoepithelioma-like features.*syncytial sheets.*dense lymphoplasmacytic stroma/, /lymphoepithelioma-like variant/],
  ];
  for (const [variant, microRe, dxRe] of variantExpectations) {
    const out = run(one({ squamous: 'Squamous cell carcinoma', sccVariant: variant }));
    assert.match(out.microscopy, microRe, `${variant} microscopy`);
    assert.match(out.diagnosis, dxRe, `${variant} diagnosis`);
  }

  const negFeatures = run(one({ squamous: 'Squamous cell carcinoma', sccGrade: 'Poorly differentiated', sccHpvStatus: 'HPV-independent', pni: 'Not identified', tumourNecrosis: 'Absent' }));
  assert.match(negFeatures.microscopy, /invasive HPV-independent poorly differentiated non-keratinising squamous cell carcinoma/);
  assert.match(negFeatures.microscopy, /No perineural invasion is identified\. No tumour necrosis is identified\./);
  assert.match(negFeatures.diagnosis, /INVASIVE SQUAMOUS CELL CARCINOMA, poorly differentiated, non-keratinising type, HPV-independent$/);

  const focalNec = run(one({ squamous: 'Squamous cell carcinoma', tumourNecrosis: 'Focal' }));
  assert.match(focalNec.microscopy, /Focal tumour necrosis is present\./);

  // Backward compatibility: legacy saved part omitting new fields entirely
  const legacy = {
    schemaId: cx.schema.id,
    options: { includeHeader: false, summary: true },
    parts: [{ label: 'A', values: { specimenType: 'Cervical biopsy', tissue: 'Transformation zone mucosa', squamous: 'Squamous cell carcinoma', sccType: 'Keratinising', invasionDepth: '3', lvi: 'Present', glandular: 'Negative', benign: 'None' } }],
  };
  const legacyOut = run(legacy);
  assert.equal(legacyOut.diagnosis, 'CERVIX, cervical biopsy - INVASIVE SQUAMOUS CELL CARCINOMA, keratinising type, depth of invasion at least 3 mm, with lymphovascular invasion');
  assert.doesNotMatch(legacyOut.microscopy, /undefined|necrosis|perineural/i);
});

test('WHO 2020 glandular carcinoma subtypes on cervical biopsy', () => {
  const cases = [
    [
      'Adenocarcinoma, HPV-associated (mucinous / intestinal type)',
      /intracytoplasmic mucin and scattered goblet cells.*mucinous \(intestinal\) type\./,
      'CERVIX, cervical biopsy - INVASIVE ADENOCARCINOMA, HPV-associated, mucinous (intestinal) type',
    ],
    [
      'Adenocarcinoma, HPV-independent (clear cell type)',
      /tubulocystic, papillary and solid tumour nests with hyalinised fibrovascular cores.*hobnail cells.*clear cell adenocarcinoma\./,
      'CERVIX, cervical biopsy - INVASIVE ADENOCARCINOMA, HPV-independent (clear cell type)',
    ],
    [
      'Adenocarcinoma, HPV-independent (mesonephric type)',
      /dense eosinophilic intraluminal secretions.*nuclear grooves.*mesonephric adenocarcinoma\./,
      'CERVIX, cervical biopsy - INVASIVE ADENOCARCINOMA, HPV-independent (mesonephric type)',
    ],
    [
      'Adenosquamous carcinoma',
      /admixture of malignant glandular and malignant squamous components.*adenosquamous carcinoma\./,
      'CERVIX, cervical biopsy - ADENOSQUAMOUS CARCINOMA',
    ],
    [
      'High-grade neuroendocrine carcinoma',
      /finely stippled chromatin, nuclear moulding, brisk mitotic activity.*high-grade neuroendocrine carcinoma\./,
      'CERVIX, cervical biopsy - HIGH-GRADE NEUROENDOCRINE CARCINOMA',
    ],
  ];
  for (const [glandular, microRe, dx] of cases) {
    const out = run(one({ glandular }));
    assert.match(out.microscopy, microRe, `${glandular} microscopy`);
    assert.equal(out.diagnosis, dx, `${glandular} diagnosis`);
    assert.doesNotMatch(out.microscopy, /no evidence of/, `${glandular} has no benign closing negative`);
    assert.doesNotMatch(out.microscopy, /synaptophysin|FIGO|cut-off/i, `${glandular} keeps clinical guidance out of prose`);
  }

  // PNI and necrosis on invasive glandular carcinoma
  const ccPni = run(one({ glandular: 'Adenocarcinoma, HPV-independent (clear cell type)', pni: 'Present', tumourNecrosis: 'Focal' }));
  assert.equal(ccPni.diagnosis, 'CERVIX, cervical biopsy - INVASIVE ADENOCARCINOMA, HPV-independent (clear cell type), with perineural invasion');
  assert.match(ccPni.microscopy, /Perineural invasion is present\. Focal tumour necrosis is present\./);

  // Multi-part summary names adenosquamous / high-grade neuroendocrine carcinoma accurately
  const multi = createCase(cx.schema, 2);
  multi.parts[0].values.glandular = 'High-grade neuroendocrine carcinoma';
  multi.parts[1].values.glandular = 'Negative';
  assert.match(run(multi).diagnosis, /SUMMARY: High-grade neuroendocrine carcinoma in part A\.$/);
});

test('cervical biopsy Checks: HPV status vs p16 discordance and high-grade neuroendocrine IHC reminder', () => {
  const sccDiscord1 = run(one({ squamous: 'Squamous cell carcinoma', sccHpvStatus: 'HPV-associated', p16: 'Negative' }));
  assert.equal(sccDiscord1.issues.length, 1);
  assert.equal(sccDiscord1.issues[0].level, 'warn');
  assert.match(sccDiscord1.issues[0].message, /HPV-associated squamous cell carcinoma .* p16 is not block positive/);

  const sccDiscord2 = run(one({ squamous: 'Squamous cell carcinoma', sccHpvStatus: 'HPV-independent', p16: 'Block positive' }));
  assert.equal(sccDiscord2.issues.length, 1);
  assert.equal(sccDiscord2.issues[0].level, 'warn');
  assert.match(sccDiscord2.issues[0].message, /HPV-independent squamous cell carcinoma .* p16 is block positive/);

  const adenoDiscord1 = run(one({ glandular: 'Adenocarcinoma, HPV-associated (mucinous / intestinal type)', p16: 'Patchy / focal' }));
  assert.equal(adenoDiscord1.issues.length, 1);
  assert.equal(adenoDiscord1.issues[0].level, 'warn');
  assert.match(adenoDiscord1.issues[0].message, /HPV-associated adenocarcinoma .* p16 is not block positive/);

  const adenoDiscord2 = run(one({ glandular: 'Adenocarcinoma, HPV-independent (mesonephric type)', p16: 'Block positive' }));
  assert.equal(adenoDiscord2.issues.length, 1);
  assert.equal(adenoDiscord2.issues[0].level, 'warn');
  assert.match(adenoDiscord2.issues[0].message, /HPV-independent adenocarcinoma .* p16 is block positive/);

  const nec = run(one({ glandular: 'High-grade neuroendocrine carcinoma' }));
  assert.equal(nec.issues.length, 1);
  assert.equal(nec.issues[0].level, 'info');
  assert.match(nec.issues[0].message, /synaptophysin.*chromogranin.*INSM1.*Ki-67/);
});
