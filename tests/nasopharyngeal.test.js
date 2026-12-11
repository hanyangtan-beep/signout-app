// Phase 10: nasopharyngeal biopsy template (roadmap "Nasopharyngeal biopsy", Next -> Now by user request).
// Wording is deliberate; update the strings only on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible, snippetsFor } from '../src/engine.js';
import * as gen from '../generators/nasopharyngeal.js';
import { schemaSync } from './_schema.js';

const schema = schemaSync('nasopharyngeal_biopsy');
const run = (c) => generate(schema, gen, c);
const example = () => ({ ...JSON.parse(JSON.stringify(schema.example)), schemaId: schema.id });
const one = (values, extras = {}) => {
  const c = createCase(schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  return { ...c, ...extras };
};

const UNDIFF = 'Nasopharyngeal carcinoma, non-keratinising, undifferentiated';
const DIFF = 'Nasopharyngeal carcinoma, non-keratinising, differentiated';

// Minimal templates map for snippet checks (mirrors what the registry hands to the engine).
const templates = () => ({ [schema.id]: { schema, generator: gen } });
const activeSnippets = (c) => snippetsFor(templates(), c).filter((s) => s.active).map((s) => s.id);

test('default: reactive lymphoid tissue reads the house benign line', () => {
  const r = run(one({}));
  assert.equal(r.specimens, 'Nasopharynx, biopsy');
  assert.equal(r.microscopy,
    'Sections show nasopharyngeal mucosa lined by respiratory epithelium with underlying lymphoid tissue. ' +
    'The lymphoid tissue shows reactive follicular hyperplasia with polarised germinal centres containing tingible body macrophages; the overlying surface epithelium is unremarkable. ' +
    'There is no evidence of malignancy.');
  assert.equal(r.diagnosis, 'NASOPHARYNX, biopsy - REACTIVE LYMPHOID HYPERPLASIA');
  assert.ok(!r.report.includes('(A)'));
  // Accept: the EBER-pending snippet must NOT auto-tick for a benign finding.
  assert.deepEqual(activeSnippets(one({})), []);
});

test('example: non-keratinising undifferentiated NPC with EBER-positive IHC sentence and staging comment', () => {
  const c = example();
  const r = run(c);
  assert.equal(r.specimens, 'Nasopharynx, right fossa of Rosenmuller, biopsy');
  assert.equal(r.microscopy,
    'Sections show 2 pieces of nasopharyngeal mucosa lined by respiratory epithelium with underlying lymphoid tissue. ' +
    'There is an infiltrative malignant neoplasm composed of nests and syncytial sheets of large cells with vesicular nuclei, prominent eosinophilic nucleoli and indistinct cell borders, intimately admixed with a dense lymphoplasmacytic infiltrate, in keeping with nasopharyngeal carcinoma, non-keratinising undifferentiated type. ' +
    'All biopsy fragments are involved by tumour. ' +
    'On immunohistochemistry, the tumour cells are positive for cytokeratin AE1/AE3 and p63, and in-situ hybridisation for Epstein-Barr virus-encoded RNAs (EBER) is positive in the tumour cells.');
  assert.equal(r.diagnosis, 'NASOPHARYNX, right fossa of Rosenmuller, biopsy - NASOPHARYNGEAL CARCINOMA, non-keratinising undifferentiated type; EBER positive');
  assert.ok(r.comment.includes('plasma EBV DNA level and radiological staging investigations'));
  assert.deepEqual(activeSnippets(c), ['npc_ebv_staging']);
});

test('EBER pending: sentences in the microscopy and the addendum snippet auto-ticks', () => {
  const c = one({ finding: UNDIFF, eber: 'Pending' });
  const r = run(c);
  assert.ok(r.microscopy.includes('positive for cytokeratin AE1/AE3 and p63.'));
  assert.ok(r.microscopy.includes('In-situ hybridisation for EBER has been ordered; the result will be issued in an addendum report.'));
  assert.ok(!r.microscopy.includes('EBER) is positive'));
  assert.ok(!r.diagnosis.includes('EBER positive'));
  assert.deepEqual(activeSnippets(c).sort(), ['npc_eber_pending', 'npc_ebv_staging'].sort());
});

test('differentiated subtype and keratinising / basaloid variants carry their own sentences', () => {
  const diff = run(one({ finding: DIFF, tumourFragments: 'Some fragments involved', pni: 'Present' }));
  assert.ok(diff.microscopy.includes('non-keratinising differentiated type'));
  assert.ok(diff.microscopy.includes('Tumour involves some of the biopsy fragments; the remainder is covered by unremarkable mucosa.'));
  assert.ok(diff.microscopy.includes('Perineural invasion is present.'));
  assert.equal(diff.diagnosis, 'NASOPHARYNX, biopsy - NASOPHARYNGEAL CARCINOMA, non-keratinising differentiated type; EBER positive; perineural invasion present'.replace('; EBER positive', ''));

  const kscc = run(one({ finding: 'Nasopharyngeal carcinoma, keratinising squamous cell carcinoma', eber: 'Negative' }));
  assert.ok(kscc.microscopy.includes('keratinisation and intercellular bridges, accompanied by a desmoplastic stromal response'));
  assert.ok(kscc.microscopy.includes('In-situ hybridisation for EBER is negative.'));
  assert.equal(kscc.diagnosis, 'NASOPHARYNX, biopsy - NASOPHARYNGEAL CARCINOMA, keratinising squamous cell carcinoma type');

  const bscc = run(one({ finding: 'Nasopharyngeal carcinoma, basaloid squamous cell carcinoma', eber: 'Positive in the tumour cells' }));
  assert.ok(bscc.microscopy.includes('peripheral palisading, central comedo-type necrosis and basement membrane-like hyaline stromal material'));
  assert.equal(bscc.diagnosis, 'NASOPHARYNX, biopsy - NASOPHARYNGEAL CARCINOMA, basaloid squamous cell carcinoma type; EBER positive');
});

test('recurrence setting prefixes the diagnosis and adds post-radiotherapy changes', () => {
  const r = run(one({ finding: UNDIFF, setting: 'Suspected recurrence / persistence', eber: 'Positive in the tumour cells' }));
  assert.equal(r.diagnosis, 'NASOPHARYNX, biopsy - PERSISTENT / RECURRENT NASOPHARYNGEAL CARCINOMA, non-keratinising undifferentiated type; EBER positive');
  assert.ok(r.microscopy.includes('post-radiotherapy changes with stromal fibrosis'));
});

test('post-radiotherapy surveillance benign: RT changes and the no-recurrence line', () => {
  const r = run(one({ finding: 'Chronic nasopharyngitis with lymphoid follicles', setting: 'Post-radiotherapy surveillance' }));
  assert.equal(r.diagnosis, 'NASOPHARYNX, biopsy - POST-RADIOTHERAPY CHANGES; chronic nasopharyngitis with lymphoid follicles; no evidence of recurrent carcinoma');
  assert.ok(r.microscopy.includes('chronic inflammation of the mucosa with lymphoid follicle formation'));
  assert.ok(r.microscopy.includes('post-radiotherapy changes with stromal fibrosis'));
  assert.ok(r.microscopy.endsWith('There is no evidence of malignancy.'));
});

test('atypical lymphoid infiltrate: comment-referred wording and the work-up snippet', () => {
  const c = one({ finding: 'Atypical lymphoid infiltrate (? lymphoma)', eber: 'Not performed' });
  const r = run(c);
  assert.ok(r.microscopy.includes('effacing the normal architecture (see comment)'));
  assert.equal(r.diagnosis, 'NASOPHARYNX, biopsy - ATYPICAL LYMPHOID INFILTRATE; lymphoma cannot be excluded - immunohistochemical work-up recommended (see comment)');
  assert.deepEqual(activeSnippets(c), ['npc_lymphoma_workup']);
});

test('necrotising granulomatous inflammation: ZN/GMS negative and TB correlation; AFB positive tags the diagnosis', () => {
  const a = one({ finding: 'Granulomatous inflammation, necrotising', afStains: 'ZN and GMS negative' });
  const ra = run(a);
  assert.ok(ra.microscopy.includes('Necrotising epithelioid granulomas with multinucleated giant cells and caseous necrosis are present.'));
  assert.ok(ra.microscopy.includes('Ziehl-Neelsen and GMS stains do not highlight any acid-fast bacilli or fungal elements.'));
  assert.equal(ra.diagnosis, 'NASOPHARYNX, biopsy - NECROTISING GRANULOMATOUS INFLAMMATION; no acid-fast bacilli or fungal elements on special stains; tuberculosis to be correlated with microbiology');

  const b = run(one({ finding: 'Granulomatous inflammation, necrotising', afStains: 'Acid-fast bacilli identified (ZN)' }));
  assert.ok(b.microscopy.includes('Ziehl-Neelsen stain highlights acid-fast bacilli.'));
  assert.equal(b.diagnosis, 'NASOPHARYNX, biopsy - NECROTISING GRANULOMATOUS INFLAMMATION; ACID-FAST BACILLI IDENTIFIED on Ziehl-Neelsen stain');
});

test('suboptimal crushed material short-circuits the microscopy and keeps the notes', () => {
  const r = run(one({ adequacy: 'Crushed / scant fragments only (suboptimal)', additionalNotes: 'Repeat biopsy is suggested if clinical suspicion persists' }));
  assert.equal(r.microscopy,
    'Sections show small crushed fragments of tissue with crush artefact, limiting assessment. ' +
    'Repeat biopsy is suggested if clinical suspicion persists.');
  assert.equal(r.diagnosis, 'NASOPHARYNX, biopsy - CRUSHED / SCANT TISSUE ONLY, SUBOPTIMAL FOR ASSESSMENT; no definite malignancy identified');
});

test('other malignancies: papillary adenocarcinoma, salivary type and free-text malignancy', () => {
  const pa = run(one({ finding: 'Nasopharyngeal papillary adenocarcinoma' }));
  assert.ok(pa.microscopy.includes('in keeping with nasopharyngeal papillary adenocarcinoma'));
  assert.equal(pa.diagnosis, 'NASOPHARYNX, biopsy - NASOPHARYNGEAL PAPILLARY ADENOCARCINOMA');

  const sal = run(one({ finding: 'Salivary gland-type carcinoma', additionalNotes: 'The morphology is in keeping with low-grade salivary adenocarcinoma' }));
  assert.equal(sal.diagnosis, 'NASOPHARYNX, biopsy - SALIVARY GLAND-TYPE CARCINOMA (see microscopic description)');
  assert.ok(sal.microscopy.includes('morphologically of salivary gland type'));
  assert.ok(sal.microscopy.endsWith('low-grade salivary adenocarcinoma.'));

  const om = run(one({ finding: 'Other malignancy (describe in notes)' }));
  assert.equal(om.diagnosis, 'NASOPHARYNX, biopsy - MALIGNANT NEOPLASM (see microscopic description)');
});

test('benign pick-list: chronicity, surface epithelium, adenoid remnant, Tornwaldt cyst', () => {
  const dx = (values) => run(one(values)).diagnosis;
  assert.equal(dx({ finding: 'Chronic nasopharyngitis with lymphoid follicles' }), 'NASOPHARYNX, biopsy - CHRONIC NASOPHARYNGITIS with LYMPHOID FOLLICLES');
  assert.equal(dx({ finding: 'Benign surface epithelium (respiratory / squamous)' }), 'NASOPHARYNX, biopsy - BENIGN NASOPHARYNGEAL EPITHELIUM AND LYMPHOID TISSUE');
  assert.equal(dx({ finding: 'Adenoid remnant' }), 'NASOPHARYNX, biopsy - ADENOID REMNANT');
  assert.equal(dx({ finding: 'Tornwaldt cyst' }), 'NASOPHARYNX, biopsy - TORNWALDT CYST');
  assert.ok(run(one({ finding: 'Tornwaldt cyst' })).microscopy.includes('Tornwaldt cyst (nasopharyngeal bursa cyst)'));
});

test('adequacy caveat when only lymphoid tissue is sampled', () => {
  const r = run(one({ adequacy: 'Lymphoid tissue only (no surface epithelium)' }));
  assert.ok(r.microscopy.startsWith('Sections show nasopharyngeal lymphoid tissue without representation of the surface epithelium.'));
  assert.ok(r.microscopy.includes('a small submucosal lesion cannot be entirely excluded (see comment)'));
  assert.equal(r.diagnosis, 'NASOPHARYNX, biopsy - REACTIVE LYMPHOID HYPERPLASIA');
});

test('two parts keep (A)/(B) labels and join in a SUMMARY line', () => {
  const c = createCase(schema, 2);
  c.parts[0].values = { ...c.parts[0].values, specimenName: 'Nasopharynx, right fossa of Rosenmüller', site: 'Right fossa of Rosenmüller', finding: UNDIFF, eber: 'Positive in the tumour cells' };
  c.parts[1].values = { ...c.parts[1].values, specimenName: 'Nasopharynx, left fossa of Rosenmüller', site: 'Left fossa of Rosenmüller', finding: 'Reactive lymphoid hyperplasia' };
  const r = run(c);
  assert.equal(r.specimens, '(A) Nasopharynx, right fossa of Rosenmuller, biopsy\n(B) Nasopharynx, left fossa of Rosenmuller, biopsy');
  assert.match(r.microscopy, /^\(A\) Sections/);
  assert.match(r.microscopy, /\n\n\(B\) Sections/);
  assert.equal(r.diagnosis,
    '(A) NASOPHARYNX, right fossa of Rosenmuller, biopsy - NASOPHARYNGEAL CARCINOMA, non-keratinising undifferentiated type; EBER positive\n' +
    '(B) NASOPHARYNX, left fossa of Rosenmuller, biopsy - REACTIVE LYMPHOID HYPERPLASIA\n' +
    '\n' +
    'SUMMARY: nasopharyngeal carcinoma (non-keratinising undifferentiated) in (A); no evidence of malignancy in (B).');
});

test('metadata: biopsy kind, NPC label, aliases and the planned-card keys', () => {
  assert.equal(schema.kind, 'biopsy');
  assert.equal(schema.system, 'Head and neck');
  assert.equal(schema.label, 'NPC');
  assert.equal(schema.organ, 'NASOPHARYNX');
  assert.equal(schema.generator, 'nasopharyngeal');
  for (const a of ['nasopharynx', 'NPC', 'EBER', 'EBV', 'adenoid']) assert.ok(schema.aliases.includes(a), a);
  const ids = schema.fields.map((f) => f.id);
  for (const id of ['specimenName', 'site', 'adequacy', 'setting', 'finding', 'tumourFragments', 'lvi', 'pni', 'epithelialMarkers', 'eber', 'afStains', 'additionalNotes']) assert.ok(ids.includes(id), id);
  assert.equal(schema.snippets.length, 4);
});

test('salivary gland-type carcinoma subtypes update microscopy, diagnosis and multi-part summary', () => {
  const SAL = 'Salivary gland-type carcinoma';
  const cases = [
    ['Adenoid cystic carcinoma', 'cribriform and tubular nests of basaloid cells surrounding basophilic pseudocysts and eosinophilic hyalinised basement membrane material', 'ADENOID CYSTIC CARCINOMA'],
    ['Mucoepidermoid carcinoma', 'admixture of epidermoid, intermediate and mucin-producing cells forming solid nests and cystic spaces', 'MUCOEPIDERMOID CARCINOMA'],
    ['Polymorphous adenocarcinoma', 'uniform cells with oval vesicular nuclei arranged in tubules, cords, fascicles and concentric targetoid patterns', 'POLYMORPHOUS ADENOCARCINOMA'],
    ['Acinic cell carcinoma', 'sheets and acini of serous cells with basophilic granular cytoplasm and eccentric uniform nuclei', 'ACINIC CELL CARCINOMA'],
    ['Myoepithelial carcinoma', 'nodules and cords of epithelioid, plasmacytoid and spindle myoepithelial cells in a myxoid to hyalinised stroma', 'MYOEPITHELIAL CARCINOMA']
  ];
  for (const [sub, expectedMicro, expectedDx] of cases) {
    const r = run(one({ finding: SAL, salivarySubtype: sub }));
    assert.ok(r.microscopy.includes(expectedMicro), `${sub}: microscopy`);
    assert.equal(r.diagnosis, `NASOPHARYNX, biopsy - ${expectedDx}`, `${sub}: diagnosis`);
  }

  // Default "Not specified" keeps original generic salivary wording verbatim.
  const generic = run(one({ finding: SAL, salivarySubtype: 'Not specified' }));
  assert.ok(generic.microscopy.includes('morphologically of salivary gland type (see additional notes for subtyping).'));
  assert.equal(generic.diagnosis, 'NASOPHARYNX, biopsy - SALIVARY GLAND-TYPE CARCINOMA (see microscopic description)');

  // Multi-part summary names the specific salivary subtype.
  const two = createCase(schema, 2);
  two.parts[0].values = { ...two.parts[0].values, finding: SAL, salivarySubtype: 'Adenoid cystic carcinoma', pni: 'Present' };
  two.parts[1].values = { ...two.parts[1].values, finding: 'Reactive lymphoid hyperplasia' };
  const rt = run(two);
  assert.ok(rt.diagnosis.includes('(A) NASOPHARYNX, biopsy - ADENOID CYSTIC CARCINOMA; perineural invasion present'));
  assert.ok(rt.diagnosis.includes('SUMMARY: adenoid cystic carcinoma in (A); no evidence of malignancy in (B).'));
});

test('cross-carcinoma progressive morphology modifiers: necrosis, LVI, PNI and bone invasion', () => {
  // Tumour necrosis variants
  const necNone = run(one({ finding: UNDIFF, eber: 'Positive in the tumour cells', tumourNecrosis: 'Absent' }));
  assert.ok(necNone.microscopy.includes('No tumour necrosis is identified.'));
  const necFocal = run(one({ finding: UNDIFF, eber: 'Positive in the tumour cells', tumourNecrosis: 'Focal' }));
  assert.ok(necFocal.microscopy.includes('Focal tumour necrosis is present.'));
  const necExt = run(one({ finding: UNDIFF, eber: 'Positive in the tumour cells', tumourNecrosis: 'Extensive / comedo-type' }));
  assert.ok(necExt.microscopy.includes('Extensive comedo-type tumour necrosis is present.'));

  // Basaloid SCC avoids self-contradiction when necrosis is explicitly Absent
  const bsccNoNec = run(one({ finding: 'Nasopharyngeal carcinoma, basaloid squamous cell carcinoma', eber: 'Positive in the tumour cells', tumourNecrosis: 'Absent' }));
  assert.ok(!bsccNoNec.microscopy.includes('central comedo-type necrosis'));
  assert.ok(bsccNoNec.microscopy.includes('No tumour necrosis is identified.'));

  // Explicit "Not identified" for LVI and PNI vs "Present"
  const negInv = run(one({ finding: UNDIFF, eber: 'Positive in the tumour cells', lvi: 'Not identified', pni: 'Not identified' }));
  assert.ok(negInv.microscopy.includes('Lymphovascular invasion is not identified.'));
  assert.ok(negInv.microscopy.includes('Perineural invasion is not identified.'));
  assert.equal(negInv.diagnosis, 'NASOPHARYNX, biopsy - NASOPHARYNGEAL CARCINOMA, non-keratinising undifferentiated type; EBER positive');

  const posInv = run(one({ finding: UNDIFF, eber: 'Positive in the tumour cells', lvi: 'Present', pni: 'Present', boneInvasion: 'Present in submitted bone fragments' }));
  assert.ok(posInv.microscopy.includes('Lymphovascular invasion is present.'));
  assert.ok(posInv.microscopy.includes('Perineural invasion is present.'));
  assert.ok(posInv.microscopy.includes('Bone invasion is present in the submitted bone fragments.'));
  assert.equal(posInv.diagnosis, 'NASOPHARYNX, biopsy - NASOPHARYNGEAL CARCINOMA, non-keratinising undifferentiated type; EBER positive; lymphovascular invasion present; perineural invasion present; bone invasion present');

  const negBone = run(one({ finding: 'Salivary gland-type carcinoma', salivarySubtype: 'Adenoid cystic carcinoma', boneInvasion: 'Absent in submitted bone fragments' }));
  assert.ok(negBone.microscopy.includes('No bone invasion is identified in the submitted bone fragments.'));
  assert.equal(negBone.diagnosis, 'NASOPHARYNX, biopsy - ADENOID CYSTIC CARCINOMA');
});

test('post-radiotherapy progressive changes enrich microscopy without breaking post-RT diagnosis', () => {
  const atyp = run(one({
    finding: 'Chronic nasopharyngitis with lymphoid follicles',
    setting: 'Post-radiotherapy surveillance',
    rtChanges: 'Radiation epithelial and stromal atypia'
  }));
  assert.ok(atyp.microscopy.includes('reactive radiation-induced epithelial atypia characterised by enlarged, hyperchromatic smudgy nuclei'));
  assert.equal(atyp.diagnosis, 'NASOPHARYNX, biopsy - POST-RADIOTHERAPY CHANGES; chronic nasopharyngitis with lymphoid follicles; no evidence of recurrent carcinoma');

  const ulc = run(one({
    finding: 'Reactive lymphoid hyperplasia',
    setting: 'Post-radiotherapy surveillance',
    rtChanges: 'Ulceration, fibrinoid necrosis and radiation vasculopathy'
  }));
  assert.ok(ulc.microscopy.includes('mucosal ulceration, fibrinopurulent exudate, fibrinoid necrosis'));
  assert.ok(ulc.microscopy.includes('hyalinised thick-walled vessels'));
});

test('Checks (validate): EBER ISH confirmation, EBER-negative warning, lymphoma panel and granuloma stains', () => {
  // Default benign and EBER-positive NPC example have 0 Checks issues.
  assert.deepEqual(run(one({})).issues, []);
  assert.deepEqual(run(example()).issues, []);

  // Non-keratinising NPC without EBER recorded -> info
  for (const finding of [UNDIFF, DIFF]) {
    const np = run(one({ finding, eber: 'Not performed' }));
    assert.ok(np.issues.some((i) => i.level === 'info' && i.field === 'eber' && /EBER/.test(i.message)), `${finding} Not performed`);
    const pend = run(one({ finding, eber: 'Pending' }));
    assert.ok(pend.issues.some((i) => i.level === 'info' && i.field === 'eber' && /EBER/.test(i.message)), `${finding} Pending`);

    // Non-keratinising NPC with EBER Negative -> warn (HPV-associated SCC, basaloid SCC, salivary-type)
    const neg = run(one({ finding, eber: 'Negative' }));
    const w = neg.issues.find((i) => i.level === 'warn' && i.field === 'eber');
    assert.ok(w, `${finding} EBER negative warn`);
    assert.match(w.message, /HPV-associated squamous cell carcinoma/i);
    assert.match(w.message, /basaloid squamous cell carcinoma/i);
    assert.match(w.message, /salivary gland-type carcinoma/i);
    // Guidance stays in Checks panel only, never in generated report prose.
    assert.ok(!neg.report.includes('HPV-associated'));
  }

  // Keratinising SCC with EBER Negative does not trigger the non-keratinising EBER-negative warning.
  const ksccNeg = run(one({ finding: 'Nasopharyngeal carcinoma, keratinising squamous cell carcinoma', eber: 'Negative' }));
  assert.deepEqual(ksccNeg.issues, []);

  // Atypical lymphoid infiltrate without lymphoid IHC -> info recommending CD20, CD3, Ki-67, EBER, CD56
  const lym = run(one({ finding: 'Atypical lymphoid infiltrate (? lymphoma)', eber: 'Not performed' }));
  const lymInfo = lym.issues.find((i) => i.level === 'info' && /CD20/.test(i.message));
  assert.ok(lymInfo);
  assert.match(lymInfo.message, /CD3/);
  assert.match(lymInfo.message, /Ki-67/);
  assert.match(lymInfo.message, /EBER/);
  assert.match(lymInfo.message, /CD56/);
  assert.ok(!lym.report.includes('CD56'));

  // Clears once lymphoid IHC work-up is noted in additionalNotes.
  const lymNoted = run(one({ finding: 'Atypical lymphoid infiltrate (? lymphoma)', eber: 'Pending', additionalNotes: 'Lymphoid IHC panel (CD20, CD3, Ki-67, CD56) ordered' }));
  assert.equal(lymNoted.issues.length, 0);

  // Granulomatous inflammation without ZN/GMS -> info; clears once stains recorded.
  for (const gf of ['Granulomatous inflammation, necrotising', 'Granulomatous inflammation, non-necrotising']) {
    const gr = run(one({ finding: gf, afStains: 'Not performed' }));
    assert.ok(gr.issues.some((i) => i.level === 'info' && i.field === 'afStains' && /ZN/.test(i.message) && /GMS/.test(i.message)), gf);
    const grDone = run(one({ finding: gf, afStains: 'ZN and GMS negative' }));
    assert.equal(grDone.issues.length, 0, `${gf} cleared`);
  }

  // Post-RT radiation epithelial atypia surfaces info check; suboptimal crushed tissue suppresses finding checks.
  const rtAtyp = run(one({ finding: 'Reactive lymphoid hyperplasia', setting: 'Post-radiotherapy surveillance', rtChanges: 'Radiation epithelial and stromal atypia' }));
  assert.ok(rtAtyp.issues.some((i) => i.level === 'info' && i.field === 'rtChanges'));
  const crushed = run(one({ adequacy: 'Crushed / scant fragments only (suboptimal)', finding: UNDIFF, eber: 'Negative' }));
  assert.deepEqual(crushed.issues, []);
});

test('progressive field visibility (showIf) gates salivarySubtype, carcinoma modifiers and rtChanges', () => {
  const byId = Object.fromEntries(schema.fields.map((f) => [f.id, f]));
  const benignVals = one({}).parts[0].values;
  const npcVals = one({ finding: UNDIFF }).parts[0].values;
  const salVals = one({ finding: 'Salivary gland-type carcinoma' }).parts[0].values;
  const otherMalVals = one({ finding: 'Other malignancy (describe in notes)' }).parts[0].values;
  const lymVals = one({ finding: 'Atypical lymphoid infiltrate (? lymphoma)' }).parts[0].values;
  const postRtVals = one({ setting: 'Post-radiotherapy surveillance' }).parts[0].values;

  assert.equal(isVisible(byId.salivarySubtype, benignVals), false);
  assert.equal(isVisible(byId.salivarySubtype, npcVals), false);
  assert.equal(isVisible(byId.salivarySubtype, salVals), true);

  for (const id of ['tumourNecrosis', 'lvi', 'pni', 'boneInvasion']) {
    assert.equal(isVisible(byId[id], benignVals), false, `${id} hidden on benign`);
    assert.equal(isVisible(byId[id], lymVals), false, `${id} hidden on atypical lymphoid`);
    assert.equal(isVisible(byId[id], npcVals), true, `${id} visible on NPC`);
    assert.equal(isVisible(byId[id], salVals), true, `${id} visible on salivary`);
    assert.equal(isVisible(byId[id], otherMalVals), true, `${id} visible on other malignancy`);
  }

  assert.equal(isVisible(byId.rtChanges, benignVals), false);
  assert.equal(isVisible(byId.rtChanges, postRtVals), true);
  assert.equal(isVisible(byId.rtChanges, one({ setting: 'Suspected recurrence / persistence' }).parts[0].values), true);
});

test('legacy saved case payloads omitting new fields remain byte-for-byte compatible', () => {
  const legacyNpc = {
    schemaId: 'nasopharyngeal_biopsy',
    caseTitle: '',
    options: {},
    parts: [{
      label: 'A',
      values: {
        specimenName: 'Nasopharynx, right fossa of Rosenmüller',
        site: 'Right fossa of Rosenmüller',
        pieces: '2',
        adequacy: 'Epithelium and lymphoid tissue',
        setting: 'First diagnosis',
        finding: UNDIFF,
        tumourFragments: 'All fragments involved',
        lvi: 'Absent',
        pni: 'Absent',
        epithelialMarkers: 'Cytokeratin (AE1/AE3) and p63 positive',
        eber: 'Positive in the tumour cells',
        additionalNotes: ''
      }
    }]
  };
  const rLegacy = run(legacyNpc);
  const rCurrent = run(example());
  assert.equal(rLegacy.report, rCurrent.report);
  assert.deepEqual(rLegacy.issues, []);

  const legacySalivary = {
    schemaId: 'nasopharyngeal_biopsy',
    caseTitle: '',
    options: {},
    parts: [{
      label: 'A',
      values: {
        specimenName: '',
        site: 'Not specified',
        pieces: '',
        adequacy: 'Epithelium and lymphoid tissue',
        setting: 'First diagnosis',
        finding: 'Salivary gland-type carcinoma',
        lvi: 'Absent',
        pni: 'Absent',
        additionalNotes: ''
      }
    }]
  };
  const rSal = run(legacySalivary);
  assert.equal(rSal.diagnosis, 'NASOPHARYNX, biopsy - SALIVARY GLAND-TYPE CARCINOMA (see microscopic description)');
  assert.ok(rSal.microscopy.includes('morphologically of salivary gland type (see additional notes for subtyping).'));
});

