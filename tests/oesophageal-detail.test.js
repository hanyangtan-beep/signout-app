// Oesophageal histological-detail enrichment (both templates): per-type morphology sentences
// in the resection "- Tumour histology:" paragraph, the structured budding / retraction /
// Barrett / HER2 / PD-L1 / MMR fields, and differentiation-graded cancer sentences in the
// biopsy template. House departures from the QMH GI-Esophagus page; pinned strings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, isVisible } from '../src/engine.js';
const schema = schemaSync('oesophageal_carcinoma');
import * as gen from '../generators/oesophageal_carcinoma.js';
const bxSchema = schemaSync('oesophageal_biopsy');
import * as bxGen from '../generators/oesophageal.js';
import { schemaSync } from './_schema.js';

const flat = (t) => t.replace(/\s+/g, ' ');
const part = (over = {}) => ({ label: 'A', templateId: 'oesophageal_carcinoma', values: { ...schema.example.parts[0].values, ...over } });
const runP = (over, options = schema.example.options) => generate(schema, gen, { case: schema.example.case, parts: [part(over)], options });

// The example case is an oesophagectomy for a moderately differentiated SCC invading the adventitia.
const MORPH = {
  'G1-pinned': { overrun: { grade: 'G1, well differentiated' }, s: 'prominent keratinisation, keratin pearls and conspicuous intercellular bridges; the invasive front is broad and pushing' },
  'SCC G3': { overrun: { grade: 'G3, poorly differentiated / undifferentiated' }, s: 'solid nests of basal-like cells with high nuclear to cytoplasmic ratios' },
  'Basaloid SCC': { overrun: { histType: 'Basaloid squamous cell carcinoma' }, s: 'peripherally palisading nuclei and central comedo-type necrosis; microcystic spaces contain basophilic basement membrane-like material without true glandular lumina' },
  'Spindle cell SCC': { overrun: { histType: 'Spindle cell squamous cell carcinoma' }, s: 'sarcomatoid metaplasia of the epithelial component' },
  'Verrucous SCC': { overrun: { histType: 'Verrucous squamous cell carcinoma' }, s: 'blunt, bulbous rete projections that invade with a uniformly pushing front; cytological atypia is minimal' },
  'Adenoca G1': { overrun: { histType: 'Adenocarcinoma', grade: 'G1, well differentiated' }, s: 'irregularly infiltrating tubular glands lined by a single layer of atypical columnar epithelium are set in desmoplastic stroma' },
  'Adenoca G3': { overrun: { histType: 'Adenocarcinoma', grade: 'G3, poorly differentiated / undifferentiated' }, s: 'fused, abortive glands and solid sheets of high-grade atypical cells with only occasional lumen formation' },
  'Mucinous adenoca': { overrun: { histType: 'Mucinous adenocarcinoma' }, s: 'Pools of extracellular mucin predominate and contain floating strips' },
  'Signet-ring': { overrun: { histType: 'Signet-ring cell carcinoma (poorly cohesive carcinoma)' }, s: 'intracytoplasmic mucin displacing the nucleus infiltrate the wall singly' },
  'Small cell NEC': { overrun: { histType: 'Small cell neuroendocrine carcinoma' }, s: 'marked nuclear moulding show crush artefact, extensive necrosis and numerous mitoses' },
  'NET G1': { overrun: { histType: 'G1: Well-differentiated neuroendocrine tumour' }, s: 'salt-and-pepper chromatin form organoid nests and trabeculae, with low mitotic activity' }
};

for (const [name, { overrun, s }] of Object.entries(MORPH)) {
  test(`morphology sentence — ${name}`, () => {
    const out = runP(overrun);
    assert.ok(flat(out.report).includes(s), `missing ${s}`);
  });
}

test('unrewarding types keep a bare opener', () => {
  for (const t of ['Carcinoma, type cannot be determined', 'Other']) {
    const out = runP({ histType: t, histTypeOther: t === 'Other' ? 'Rhabdoid carcinoma' : '' });
    assert.ok(!/bridges|glands|sheets|nests|trabeculae/.test(gen.histologyPara({ ...schema.example.parts[0].values, histType: t })), `${t} must not fabricate morphology`);
  }
});

test('high-grade dysplasia / pT0 never gain morphology sentences', () => {
  assert.equal(gen.histologyPara({ ...schema.example.parts[0].values, tumourExtension: 'No evidence of primary tumour' }), 'No viable tumour cells are identified.');
  const cis = gen.histologyPara({ ...schema.example.parts[0].values, tumourExtension: 'High-grade dysplasia / carcinoma in situ' });
  assert.ok(!cis.includes('keratin') && !cis.includes('sheets'), 'pTis paragraph stays at the opener');
});

test('structured fields feed paragraph, items and diagnosis', () => {
  const out = runP({
    histType: 'Adenocarcinoma',
    tumourSite: 'Distal oesophagus (low thoracic oesophagus)',
    egjRelationship: 'Tumour located entirely within the tubular oesophagus and does not involve the EGJ',
    budding: 'Bd3 (high, 10 or more buds)',
    retraction: 'Present',
    barrett: 'Present'
  });
  const f = flat(out.report);
  assert.ok(f.includes('Tumour budding, counted as discrete foci of fewer than five cells'));
  assert.ok(f.includes('Retraction artefact is present around tumour nests.'));
  assert.ok(f.includes('Background Barrett-type columnar epithelium with intestinal metaplasia is present.'));
  assert.ok(out.report.includes('- Tumour budding: Bd3 (high, 10 or more buds)'));
  assert.ok(out.report.includes('- Retraction artefact: Present'));
  assert.ok(out.report.includes('- Background Barrett mucosa: Present'));
  assert.ok(f.includes('ADENOCARCINOMA, moderately differentiated, arising in Barrett mucosa'));
});

test('IHC joins the paragraph; HER2 / MMR / PD-L1 items print only when recorded', () => {
  const out = runP({ her2: 'Positive (IHC 3+)', pdl1Cps: '12', mmr: 'Retained nuclear expression (proficient mismatch repair)' });
  const f = flat(out.report);
  assert.ok(f.includes('Immunohistochemistry: HER2 positive (IHC 3+); mismatch repair proteins show retained nuclear expression (proficient mismatch repair); PD-L1 combined positive score 12.'));
  assert.ok(f.includes('- HER2 status: Positive (IHC 3+)'));
  assert.ok(f.includes('- PD-L1 combined positive score: 12'));
  assert.ok(f.includes('- Mismatch repair (MMR) immunohistochemistry: Retained nuclear expression (proficient mismatch repair)'));
  const bare = runP({});
  assert.ok(!bare.report.includes('Immunohistochemistry:'), 'no stray IHC sentence by default');
  assert.ok(!bare.report.includes('- HER2 status:') && !bare.report.includes('- Tumour budding:'), 'structured items hidden while blank');
});

test('MMR alone still earns an uncapitalised-prefix sentence', () => {
  const para = gen.histologyPara({ ...schema.example.parts[0].values, histType: '', mmr: 'Loss of MLH1 and PMS2', grade: 'GX, cannot be assessed' });
  assert.ok(para.includes('Mismatch repair immunohistochemistry shows loss of MLH1 and PMS2.'), para);
});

test('budding warns when the type is not adenocarcinoma', () => {
  const out = runP({ budding: 'Bd1 (low, 0-4 buds)' });
  assert.ok(out.issues.some((i) => i.level === 'warn' && /budding.*not adenocarcinoma/i.test(i.message)));
  const cc = runP({ budding: 'Bd1 (low, 0-4 buds)', histType: 'Adenocarcinoma', tumourSite: 'Distal oesophagus (low thoracic oesophagus)', egjRelationship: 'Tumour located entirely within the tubular oesophagus and does not involve the EGJ' });
  assert.ok(!cc.issues.some((i) => /budding.*not adenocarcinoma/i.test(i.message)));
});

// ---------- biopsy differentiation ----------

const bxPart = (over = {}) => ({ label: 'A', templateId: 'oesophageal_biopsy', values: { ...bxSchema.example.parts[0].values, ...over } });
const runBx = (over) => ({ report: generate(bxSchema, bxGen, { case: {}, parts: [bxPart(over)], options: bxSchema.example.options }).report });

test('biopsy: squamous differentiation grades the invasive SCC sentence', () => {
  const base = { mucosa: 'Squamous', squamousNeoplasia: 'SCC (invasive)' };
  assert.ok(runBx({ ...base, squamousDiff: 'Well differentiated' }).report.includes('prominent keratinisation, keratin pearls and conspicuous intercellular bridges'));
  assert.ok(runBx({ ...base, squamousDiff: 'Moderately differentiated' }).report.includes('focal keratinisation and identifiable intercellular bridges'));
  assert.ok(runBx({ ...base, squamousDiff: 'Poorly differentiated' }).report.includes('squamous differentiation is confirmed by focal individual cell keratinisation'));
  assert.ok(runBx({ ...base, squamousDiff: '' }).report.includes('Nests of malignant squamous cells with keratinisation and intercellular bridges infiltrate the lamina propria'), 'the undifferentiated sentence stays as the pre-enrichment default');
});

test('biopsy: adenocarcinoma differentiation grades both cancer sentences', () => {
  const base = { mucosa: 'Columnar', columnarType: 'With intestinal metaplasia', endoscopy: "Barrett's segment" };
  assert.ok(runBx({ ...base, glandularDysplasia: 'Invasive adenocarcinoma', adenocaDiff: 'Well differentiated' }).report.includes('well-formed infiltrating glands within desmoplastic stroma'));
  assert.ok(runBx({ ...base, glandularDysplasia: 'Invasive adenocarcinoma', adenocaDiff: 'Poorly differentiated' }).report.includes('poorly developed glands and solid sheets within desmoplastic stroma'));
  assert.ok(runBx({ ...base, glandularDysplasia: 'Intramucosal adenocarcinoma', adenocaDiff: 'Moderately differentiated' }).report.includes('moderately developed glands with focal cribriform architecture'));
  assert.ok(runBx({ ...base, glandularDysplasia: 'Invasive adenocarcinoma', adenocaDiff: '' }).report.includes('Infiltrating malignant glands are present, in keeping with invasive adenocarcinoma.'), 'no diff keeps the original sentence verbatim');
});

// ---------- biopsy carcinoma variants, subtypes, modifiers, biomarkers & checks ----------

const runBxFull = (over = {}, extraParts = null) => {
  const parts = extraParts || [bxPart(over)];
  return generate(bxSchema, bxGen, { case: {}, parts, options: bxSchema.example.options });
};
const bxField = (id) => bxSchema.fields.find((f) => f.id === id);

test('biopsy: SCC variants enrich microscopy and qualify diagnosis while Conventional stays unchanged', () => {
  const base = { mucosa: 'Squamous', squamousNeoplasia: 'SCC (invasive)', squamousDiff: '' };
  const conv = runBxFull({ ...base, sccVariant: 'Conventional' });
  assert.ok(conv.microscopy.includes('Nests of malignant squamous cells with keratinisation and intercellular bridges infiltrate the lamina propria'));
  assert.ok(conv.diagnosis.includes('- INVASIVE SQUAMOUS CELL CARCINOMA'));

  const basaloid = runBxFull({ ...base, sccVariant: 'Basaloid' });
  assert.ok(basaloid.microscopy.includes('peripheral palisading and central comedo-type necrosis'));
  assert.ok(basaloid.diagnosis.includes('- INVASIVE BASALOID SQUAMOUS CELL CARCINOMA'));

  const verrucous = runBxFull({ ...base, sccVariant: 'Verrucous' });
  assert.ok(verrucous.microscopy.includes('bulbous rete projections') && verrucous.microscopy.includes('surface hyperkeratosis'));
  assert.ok(verrucous.diagnosis.includes('- INVASIVE VERRUCOUS SQUAMOUS CELL CARCINOMA'));

  const spindle = runBxFull({ ...base, sccVariant: 'Spindle cell / sarcomatoid' });
  assert.ok(spindle.microscopy.includes('biphasic invasive proliferation of malignant pleomorphic spindle cells'));
  assert.ok(spindle.diagnosis.includes('- INVASIVE SPINDLE CELL (SARCOMATOID) SQUAMOUS CELL CARCINOMA'));

  const supBasaloid = runBxFull({ mucosa: 'Squamous', squamousNeoplasia: 'SCC (superficial sampling)', sccVariant: 'Basaloid' });
  assert.ok(supBasaloid.microscopy.includes('peripheral palisading and central comedo-type necrosis') && supBasaloid.microscopy.includes('biopsy is superficial'));
  assert.ok(supBasaloid.diagnosis.includes('BASALOID SQUAMOUS CELL CARCINOMA; invasion cannot be assessed in this superficial biopsy'));

  assert.equal(isVisible(bxField('sccVariant'), { mucosa: 'Squamous', squamousNeoplasia: 'SCC (invasive)' }), true);
  assert.equal(isVisible(bxField('sccVariant'), { mucosa: 'Squamous', squamousNeoplasia: 'High grade dysplasia' }), false);
  assert.equal(isVisible(bxField('sccVariant'), { mucosa: 'Columnar', squamousNeoplasia: 'SCC (invasive)' }), false);
});

test('biopsy: adenocarcinoma subtypes enrich microscopy and qualify diagnosis cleanly', () => {
  const base = { mucosa: 'Columnar', columnarType: 'With intestinal metaplasia', endoscopy: "Barrett's segment", glandularDysplasia: 'Invasive adenocarcinoma' };

  const tub = runBxFull({ ...base, adenoSubtype: 'Tubular / conventional' });
  assert.ok(tub.microscopy.includes('Infiltrating malignant glands are present, in keeping with invasive adenocarcinoma.'));
  assert.ok(tub.diagnosis.includes("INVASIVE ADENOCARCINOMA arising in Barrett's oesophagus"));

  const pap = runBxFull({ ...base, adenoSubtype: 'Papillary' });
  assert.ok(pap.microscopy.includes('papillary fronds with fibrovascular cores'));
  assert.ok(pap.diagnosis.includes("INVASIVE PAPILLARY ADENOCARCINOMA arising in Barrett's oesophagus"));

  const muc = runBxFull({ ...base, adenoSubtype: 'Mucinous' });
  assert.ok(muc.microscopy.includes('Abundant extracellular mucin pools containing floating strips'));
  assert.ok(muc.diagnosis.includes("INVASIVE MUCINOUS ADENOCARCINOMA arising in Barrett's oesophagus"));

  const pcc = runBxFull({ ...base, adenoSubtype: 'Poorly cohesive / signet-ring cell' });
  assert.ok(pcc.microscopy.includes('Discohesive poorly cohesive tumour cells, including signet-ring cells'));
  assert.ok(pcc.diagnosis.includes("INVASIVE POORLY COHESIVE (SIGNET-RING CELL) ADENOCARCINOMA arising in Barrett's oesophagus"));

  const imcMuc = runBxFull({ ...base, glandularDysplasia: 'Intramucosal adenocarcinoma', adenoSubtype: 'Mucinous' });
  assert.ok(imcMuc.microscopy.includes('intramucosal mucinous adenocarcinoma'));
  assert.ok(imcMuc.diagnosis.includes("INTRAMUCOSAL MUCINOUS ADENOCARCINOMA arising in Barrett's oesophagus"));

  assert.equal(isVisible(bxField('adenoSubtype'), { mucosa: 'Columnar', glandularDysplasia: 'Invasive adenocarcinoma' }), true);
  assert.equal(isVisible(bxField('adenoSubtype'), { mucosa: 'Columnar', glandularDysplasia: 'High grade' }), false);
});

test('biopsy: neuroendocrine carcinoma and adenosquamous carcinoma print cleanly in microscopy, diagnosis and summary', () => {
  const cleanSq = {
    mucosa: 'Squamous', basalHyperplasia: 'Absent', papillae: 'Absent', spongiosis: 'Absent',
    eosPeak: '0', activity: 'Absent', lymphocytes: 'Not increased', candida: 'Absent',
    squamousNeoplasia: 'Absent', glandularDysplasia: 'Negative'
  };
  const scnec = runBxFull({ ...cleanSq, otherMalignancy: 'Small cell neuroendocrine carcinoma' });
  assert.ok(scnec.microscopy.includes('marked nuclear moulding') && scnec.microscopy.includes('small cell neuroendocrine carcinoma'));
  assert.ok(!scnec.microscopy.includes('no evidence of dysplasia or malignancy'));
  assert.ok(scnec.diagnosis.endsWith('- SMALL CELL NEUROENDOCRINE CARCINOMA'));
  assert.ok(!scnec.diagnosis.includes('NO SIGNIFICANT HISTOLOGICAL ABNORMALITY'));

  const lcnec = runBxFull({ ...cleanSq, otherMalignancy: 'Large cell neuroendocrine carcinoma' });
  assert.ok(lcnec.microscopy.includes('Organoid nests and trabeculae') && lcnec.microscopy.includes('large cell neuroendocrine carcinoma'));
  assert.ok(lcnec.diagnosis.endsWith('- LARGE CELL NEUROENDOCRINE CARCINOMA'));

  const adsq = runBxFull({ ...cleanSq, otherMalignancy: 'Adenosquamous carcinoma' });
  assert.ok(adsq.microscopy.includes('malignant squamous epithelium') && adsq.microscopy.includes('malignant glandular structures'));
  assert.ok(adsq.diagnosis.endsWith('- ADENOSQUAMOUS CARCINOMA'));

  const multi = runBxFull({}, [
    bxPart({ ...cleanSq, specimenName: 'Distal oesophagus', otherMalignancy: 'Small cell neuroendocrine carcinoma' }),
    { label: 'B', templateId: 'oesophageal_biopsy', values: { ...bxSchema.example.parts[2].values } }
  ]);
  assert.ok(multi.diagnosis.includes('SUMMARY: Small cell neuroendocrine carcinoma in part A.'));
});

test('biopsy: cross-carcinoma necrosis and LVI modifiers stay silent at defaults and print when entered', () => {
  const base = { mucosa: 'Squamous', squamousNeoplasia: 'SCC (invasive)' };
  const def = runBxFull({ ...base, tumourNecrosis: 'Not stated', lviBiopsy: 'Not assessable on biopsy' });
  assert.ok(!def.microscopy.includes('necrosis') && !def.microscopy.includes('Lymphovascular'));
  assert.ok(!def.diagnosis.includes('lymphovascular'));

  const pos = runBxFull({ ...base, tumourNecrosis: 'Extensive', lviBiopsy: 'Present' });
  assert.ok(pos.microscopy.includes('Extensive tumour necrosis is present.'));
  assert.ok(pos.microscopy.includes('Lymphovascular invasion is present.'));
  assert.ok(pos.diagnosis.includes('lymphovascular invasion present'));

  const neg = runBxFull({ ...base, tumourNecrosis: 'Absent', lviBiopsy: 'Not identified' });
  assert.ok(neg.microscopy.includes('Tumour necrosis is not identified.'));
  assert.ok(neg.microscopy.includes('Lymphovascular invasion is not identified.'));
  assert.ok(!neg.diagnosis.includes('lymphovascular'));

  const benign = runBxFull({ mucosa: 'Squamous', squamousNeoplasia: 'Absent', tumourNecrosis: 'Focal', lviBiopsy: 'Present' });
  assert.ok(!benign.microscopy.includes('necrosis') && !benign.microscopy.includes('Lymphovascular'), 'modifiers never print without carcinoma');

  assert.equal(isVisible(bxField('tumourNecrosis'), { mucosa: 'Squamous', squamousNeoplasia: 'SCC (invasive)', otherMalignancy: 'None' }), true);
  assert.equal(isVisible(bxField('tumourNecrosis'), { mucosa: 'Squamous', squamousNeoplasia: 'Absent', otherMalignancy: 'Small cell neuroendocrine carcinoma' }), true);
  assert.equal(isVisible(bxField('lviBiopsy'), { mucosa: 'Squamous', squamousNeoplasia: 'High grade dysplasia', otherMalignancy: 'None' }), false);
});

test('biopsy: QMH OGJ biomarker panel matches gastric_lesions phrasing and visibility rules', () => {
  const adenoBase = {
    mucosa: 'Columnar', columnarType: 'With intestinal metaplasia', endoscopy: "Barrett's segment",
    glandularDysplasia: 'Invasive adenocarcinoma'
  };

  const full = runBxFull({
    ...adenoBase,
    her2: 'Score 2+',
    her2Ish: 'Amplified',
    mmr: 'Loss of MLH1 and PMS2',
    pdl1: 'Performed',
    pdl1Clone: '22C3',
    pdl1Cps: '15',
    claudin: 'Positive'
  });
  assert.ok(full.microscopy.includes('HER2 (4B5) is equivocal (score 2+). HER2 dual ISH shows amplification.'));
  assert.ok(full.microscopy.includes('Immunohistochemistry shows loss of nuclear expression of MLH1 and PMS2 in the tumour cells, with retained MSH2 and MSH6 (mismatch repair deficient).'));
  assert.ok(full.microscopy.includes('PD-L1 (22C3) combined positive score is 15.'));
  assert.ok(full.microscopy.includes('Claudin 18.2 (43-14A) is positive.'));
  assert.equal(bxGen.pdl1Text({ pdl1: 'Performed', pdl1Clone: '22C3', pdl1Cps: '15' }), 'PD-L1 (22C3) combined positive score is 15.', 'PD-L1 prints CPS without a positive/negative cut-off label');

  const zeroCps = runBxFull({ ...adenoBase, her2: 'Score 3+', mmr: 'Retained (MLH1, PMS2, MSH2, MSH6)', pdl1: 'Performed', pdl1Clone: '28-8', pdl1Cps: '0', claudin: 'Negative' });
  assert.ok(zeroCps.microscopy.includes('HER2 (4B5) is positive (score 3+).'));
  assert.ok(zeroCps.microscopy.includes('retained nuclear expression of MLH1, PMS2, MSH2 and MSH6 in the tumour cells (mismatch repair proficient)'));
  assert.ok(zeroCps.microscopy.includes('PD-L1 (28-8) combined positive score is 0.'));
  assert.ok(zeroCps.microscopy.includes('Claudin 18.2 (43-14A) is negative.'));

  const pending = runBxFull({ ...adenoBase, her2: 'Pending', mmr: 'Pending', pdl1: 'Pending', claudin: 'Pending' });
  assert.ok(pending.microscopy.includes('HER2, mismatch repair, PD-L1 and claudin 18.2 immunohistochemistry have been requested (results to follow).'));

  const ishPending = runBxFull({ ...adenoBase, her2: 'Score 2+', her2Ish: 'Pending', pdl1: 'Cannot be determined', pdl1Clone: 'SP263' });
  assert.ok(ishPending.microscopy.includes('HER2 (4B5) is equivocal (score 2+). HER2 dual ISH has been requested (result to follow).'));
  assert.ok(ishPending.microscopy.includes('PD-L1 (SP263) cannot be assessed.'));

  const sccWithClaudin = runBxFull({ mucosa: 'Squamous', squamousNeoplasia: 'SCC (invasive)', pdl1: 'Performed', pdl1Clone: '22C3', pdl1Cps: '20', claudin: 'Positive' });
  assert.ok(sccWithClaudin.microscopy.includes('PD-L1 (22C3) combined positive score is 20.'));
  assert.ok(!sccWithClaudin.microscopy.includes('Claudin 18.2'), 'claudin prints for adenocarcinoma only');

  const noCancer = runBxFull({ mucosa: 'Columnar', glandularDysplasia: 'High grade', her2: 'Score 3+', pdl1: 'Performed', pdl1Cps: '10' });
  assert.ok(!noCancer.microscopy.includes('HER2') && !noCancer.microscopy.includes('PD-L1'), 'biomarkers never print without carcinoma');

  assert.equal(isVisible(bxField('her2Ish'), { ...adenoBase, her2: 'Score 2+' }), true);
  assert.equal(isVisible(bxField('her2Ish'), { ...adenoBase, her2: 'Score 3+' }), false);
  assert.equal(isVisible(bxField('claudin'), adenoBase), true);
  assert.equal(isVisible(bxField('claudin'), { mucosa: 'Squamous', squamousNeoplasia: 'SCC (invasive)' }), false);
});

test('biopsy: validate() emits Checks panel warnings and info without leaking guidance into report prose', () => {
  const adenoBase = {
    mucosa: 'Columnar', columnarType: 'With intestinal metaplasia', endoscopy: "Barrett's segment",
    glandularDysplasia: 'Invasive adenocarcinoma'
  };

  // HER2 2+ without ISH -> warn
  const her2Warn = runBxFull({ ...adenoBase, her2: 'Score 2+', her2Ish: 'Not performed' });
  assert.ok(her2Warn.issues.some((i) => i.level === 'warn' && i.field === 'her2Ish' && /ISH/i.test(i.message)));
  const her2Pending = runBxFull({ ...adenoBase, her2: 'Score 2+', her2Ish: 'Pending' });
  assert.ok(!her2Pending.issues.some((i) => i.field === 'her2Ish'));

  // PD-L1 Performed without CPS -> warn
  const pdl1Warn = runBxFull({ ...adenoBase, pdl1: 'Performed', pdl1Cps: '' });
  assert.ok(pdl1Warn.issues.some((i) => i.level === 'warn' && i.field === 'pdl1Cps' && /CPS/i.test(i.message)));
  const pdl1Ok = runBxFull({ ...adenoBase, pdl1: 'Performed', pdl1Cps: '0' });
  assert.ok(!pdl1Ok.issues.some((i) => i.field === 'pdl1Cps'));

  // Barrett's / columnar high-grade dysplasia -> info (second pathologist + endoscopic correlation)
  const hgd = runBxFull({ mucosa: 'Columnar', columnarType: 'With intestinal metaplasia', endoscopy: "Barrett's segment", glandularDysplasia: 'High grade' });
  assert.ok(hgd.issues.some((i) => i.level === 'info' && /second pathologist/i.test(i.message) && /endoscopic/i.test(i.message)));
  assert.ok(!/second pathologist/i.test(hgd.report), 'clinical guidance stays in Checks only');

  // Invasive adenocarcinoma without HER2/MMR/PD-L1 -> info reminding OGJ biomarker panel
  const noBio = runBxFull({ ...adenoBase });
  assert.ok(noBio.issues.some((i) => i.level === 'info' && /HER2|biomarker/i.test(i.message) && /advanced|unresectable/i.test(i.message)));
  assert.ok(!/unresectable/i.test(noBio.report), 'biomarker reminder stays in Checks only');
  const withBio = runBxFull({ ...adenoBase, her2: 'Pending' });
  assert.ok(!withBio.issues.some((i) => i.level === 'info' && /unresectable/i.test(i.message)));
});

test('biopsy: backward compatibility with legacy saved payloads missing new fields', () => {
  const legacyCase = { case: {}, parts: bxSchema.example.parts, options: bxSchema.example.options };
  const legacyOut = generate(bxSchema, bxGen, legacyCase);
  assert.equal(legacyOut.issues.length, 0);
  assert.doesNotMatch(legacyOut.report, /undefined|NaN|\[object/);

  const explicitDefaults = {
    sccVariant: 'Conventional',
    adenoSubtype: 'Tubular / conventional',
    otherMalignancy: 'None',
    tumourNecrosis: 'Not stated',
    lviBiopsy: 'Not assessable on biopsy',
    her2: 'Not performed',
    her2Ish: 'Not performed',
    mmr: 'Not performed',
    pdl1: 'Not performed',
    pdl1Clone: '22C3',
    pdl1Cps: '',
    claudin: 'Not performed'
  };
  const explicitCase = {
    case: {},
    parts: bxSchema.example.parts.map((p) => ({ ...p, values: { ...p.values, ...explicitDefaults } })),
    options: bxSchema.example.options
  };
  const explicitOut = generate(bxSchema, bxGen, explicitCase);
  assert.equal(explicitOut.report, legacyOut.report, 'explicit neutral defaults stay byte-for-byte identical to legacy payload');
});

