// Phase 4b: prostate chips (TURP) template. Wording is deliberate; update the strings only on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
import * as gen from '../generators/turp.js';
import { sizePhrase, weightPhrase, gradeGroup, gleasonText, stage, suggestedBlocks, formatPct, validate } from '../generators/turp.js';
import { schemaSync } from './_schema.js';

const schema = schemaSync('turp');
const run = (c) => generate(schema, gen, c);
const example = () => ({ ...JSON.parse(JSON.stringify(schema.example)), schemaId: schema.id });
const one = (values, options = {}) => {
  const c = createCase(schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  Object.assign(c.options, options);
  return c;
};
const CA = 'Present – incidental adenocarcinoma';
const DX = 'PROSTATE, chips, TURP - ';

test('metadata: benign GU resection with search aliases and complete defaults', () => {
  assert.equal(schema.id, 'turp');
  assert.equal(schema.generator, 'turp');
  assert.equal(schema.kind, 'benign resection');
  assert.equal(schema.system, 'GU');
  assert.equal(schema.name, 'Prostate chips (TURP)');
  assert.equal(schema.shortName, 'Prostate · TURP chips');
  assert.equal(schema.label, 'TURP');
  assert.equal(schema.organ, 'PROSTATE');
  assert.equal(schema.rank, 32);
  assert.ok(schema.shortName.includes(' · '));
  assert.ok(schema.aliases.length >= 6);
  for (const a of ['TURP', 'BPH', 'HoLEP', 'pT1a', 'pT1b', 'prostatitis']) assert.ok(schema.aliases.includes(a), `alias ${a}`);
  assert.equal(schema.maxParts, 2);
  assert.equal(schema.defaultParts, 1);
  for (const f of schema.fields) assert.ok('default' in f, `${f.id} has a default`);
  const ids = new Set(schema.fields.map((f) => f.id));
  for (const p of schema.example.parts) for (const k of Object.keys(p.values)) assert.ok(ids.has(k), `example key ${k} is a field`);
  for (const id of ids) assert.ok(id in schema.example.parts[0].values, `example carries ${id}`);
  assert.ok(schema.options.some((o) => o.id === 'includeHeader'));
  assert.ok(schema.options.some((o) => o.id === 'macro' && o.default === true));
  const macroFields = schema.fields.filter((f) => f.group === 'Macroscopy').map((f) => f.id);
  assert.deepEqual(macroFields, ['weight', 'dimensions', 'chipsDescription', 'sampling', 'blocks']);
  assert.equal(schema.fields[0].id, 'specimenName');
  assert.equal(schema.fields[schema.fields.length - 1].id, 'additionalNotes');
  for (const id of ['primary', 'secondary', 'pctInvolved', 'chipsInvolved', 'chipsTotal', 'pni', 'extent']) {
    const f = schema.fields.find((x) => x.id === id);
    assert.deepEqual(f.showIf, { field: 'carcinoma', is: CA }, `${id} shown only with carcinoma`);
  }
});

test('helpers: size, weight, Grade Group, stage and sampling rule', () => {
  assert.equal(sizePhrase('6x5x2'), '6 x 5 x 2 cm');
  assert.equal(sizePhrase('6 X 5 × 2 cm'), '6 x 5 x 2 cm');
  assert.equal(sizePhrase(''), '');
  assert.equal(weightPhrase('25'), '25 g');
  assert.equal(weightPhrase('12.5'), '12.5 g');
  assert.equal(weightPhrase('30g'), '30 g');
  assert.equal(weightPhrase(''), '');
  assert.equal(gradeGroup(3, 3), 1);
  assert.equal(gradeGroup(3, 4), 2);
  assert.equal(gradeGroup(4, 3), 3);
  assert.equal(gradeGroup(4, 4), 4);
  assert.equal(gradeGroup(4, 5), 5);
  assert.equal(gradeGroup('', 3), null);
  assert.equal(gleasonText('3', '4'), '3+4=7 (Grade Group 2)');
  assert.equal(stage('3'), 'pT1a');
  assert.equal(stage('5'), 'pT1a');
  assert.equal(stage('5.1'), 'pT1b');
  assert.equal(stage('20'), 'pT1b');
  assert.equal(stage(''), null);
  assert.equal(suggestedBlocks('10'), 8);
  assert.equal(suggestedBlocks('12'), 8);
  assert.equal(suggestedBlocks('25'), 11);
  assert.equal(suggestedBlocks('42'), 14);
  assert.equal(suggestedBlocks(''), 8);
});

test('example: 25 g TURP, nodular hyperplasia with chronic prostatitis, no carcinoma', () => {
  const r = run(example());
  assert.equal(r.specimens, 'Prostate, chips, TURP');
  assert.equal(r.macro, 'Received in formalin are multiple chips of prostatic tissue weighing 25 g in aggregate and measuring 6 x 5 x 2 cm. All embedded in 8 blocks.');
  assert.equal(r.blockKey, '(1-8) Prostatic chips, all embedded.');
  assert.equal(r.microscopy, 'Sections show chips of prostatic tissue with glandular and stromal nodular hyperplasia. The glands are lined by a layer of epithelial cells and basal cells. Chronic inflammatory cells are present within the stroma. There is no evidence of high grade prostatic intraepithelial neoplasia or malignancy.');
  assert.equal(r.diagnosis, `${DX}NODULAR HYPERPLASIA with CHRONIC PROSTATITIS`);
  assert.equal(r.comment, '');
  assert.ok(!r.report.includes('(A)'));
  assert.ok(!r.report.includes('undefined'));
});

test('default single part is the house benign TURP report', () => {
  const r = run(createCase(schema, 1));
  assert.equal(r.macro, 'Received in formalin are multiple chips of prostatic tissue. All embedded in 8 blocks.');
  assert.equal(r.blockKey, '(1-8) Prostatic chips, all embedded.');
  assert.equal(r.microscopy, 'Sections show chips of prostatic tissue with glandular and stromal nodular hyperplasia. The glands are lined by a layer of epithelial cells and basal cells. There is no evidence of high grade prostatic intraepithelial neoplasia or malignancy.');
  // User preference (2026-10-07, Phase 56): the benign line names the hyperplasia and stops, with no
  // trailing "no evidence of malignancy".
  assert.equal(r.diagnosis, `${DX}NODULAR HYPERPLASIA`);
});

test('macro option off removes the macroscopic description and block key', () => {
  const r = run(one({}, { macro: false }));
  assert.equal(r.macro, '');
  assert.equal(r.blockKey, '');
  assert.ok(!r.report.includes('Received in formalin'));
  assert.ok(!r.report.includes('Prostatic chips, all embedded'));
  assert.ok(r.report.startsWith('Prostate, chips, TURP\n\nSections show chips of prostatic tissue'));
});

test('headers option labels the macro and block key blocks', () => {
  const r = run(one({}, { includeHeader: true }));
  assert.ok(r.report.includes('MACROSCOPIC DESCRIPTION:\nReceived in formalin'));
  assert.ok(r.report.includes('BLOCK KEY:\n(1-8) Prostatic chips, all embedded.'));
});

test('two-part case keeps (A)/(B) prefixes on every block', () => {
  const c = createCase(schema, 2);
  c.parts[1].values = { ...c.parts[1].values, weight: '8', blocks: '4', infarction: 'Present with squamous metaplasia' };
  const r = run(c);
  assert.equal(r.specimens, '(A) Prostate, chips, TURP\n(B) Prostate, chips, TURP');
  assert.ok(r.macro.startsWith('(A) Received in formalin'));
  assert.ok(r.macro.includes('\n\n(B) Received in formalin are multiple chips of prostatic tissue weighing 8 g in aggregate. All embedded in 4 blocks.'));
  assert.equal(r.blockKey, '(A) (1-8) Prostatic chips, all embedded.\n(B) (1-4) Prostatic chips, all embedded.');
  assert.ok(r.microscopy.startsWith('(A) Sections show chips'));
  assert.ok(r.microscopy.includes('\n\n(B) Sections show chips'));
  assert.ok(r.microscopy.includes('Areas of infarction with surrounding squamous metaplasia are present.'));
  assert.equal(r.diagnosis.split('\n')[0], `(A) ${DX}NODULAR HYPERPLASIA`);
  assert.equal(r.diagnosis.split('\n')[1], `(B) ${DX}NODULAR HYPERPLASIA; infarction`);
});

test('each inflammation option yields the right capitalised diagnosis', () => {
  const dx = (inflammation) => run(one({ inflammation })).diagnosis;
  assert.equal(dx('Absent'), `${DX}NODULAR HYPERPLASIA`);
  assert.equal(dx('Chronic prostatitis'), `${DX}NODULAR HYPERPLASIA with CHRONIC PROSTATITIS`);
  assert.equal(dx('Acute and chronic prostatitis'), `${DX}NODULAR HYPERPLASIA with ACUTE AND CHRONIC PROSTATITIS`);
  assert.equal(dx('Granulomatous prostatitis – see comment'), `${DX}NODULAR HYPERPLASIA with GRANULOMATOUS PROSTATITIS; see comment`);
  assert.equal(dx('Post-BCG granulomatous prostatitis'), `${DX}NODULAR HYPERPLASIA with POST-BCG GRANULOMATOUS PROSTATITIS`);
});

test('hyperplasia pattern and inflammation sentences follow the house paragraph', () => {
  const r = run(one({ hyperplasia: 'Predominantly stromal', inflammation: 'Acute and chronic prostatitis' }));
  assert.equal(r.microscopy, 'Sections show chips of prostatic tissue with nodular hyperplasia which is predominantly stromal. The glands are lined by a layer of epithelial cells and basal cells. Acute and chronic inflammatory cells are present within the stroma and glandular lumina. There is no evidence of high grade prostatic intraepithelial neoplasia or malignancy.');
  assert.ok(run(one({ hyperplasia: 'Predominantly glandular' })).microscopy.startsWith('Sections show chips of prostatic tissue with nodular hyperplasia which is predominantly glandular.'));
  const g = run(one({ inflammation: 'Granulomatous prostatitis – see comment' }));
  assert.ok(g.microscopy.includes('There is a granulomatous inflammatory infiltrate of epithelioid histiocytes, multinucleated giant cells and lymphocytes centred on ruptured ducts and acini; see comment.'));
  assert.equal(g.comment, 'Granulomatous prostatitis is present. Ziehl-Neelsen and GMS stains show no organisms. The features are those of non-specific granulomatous prostatitis; correlation with any history of intravesical BCG therapy or prior instrumentation is suggested.');
  assert.ok(run(one({ inflammation: 'Post-BCG granulomatous prostatitis' })).microscopy.includes('in keeping with post-BCG granulomatous prostatitis.'));
});

test('secondary benign findings: infarction, basal cell hyperplasia, urothelial metaplasia, treatment effect, HGPIN', () => {
  const r = run(one({ infarction: 'Present with squamous metaplasia', basalCellHyperplasia: 'Present', urothelialMetaplasia: 'Present', hgpin: 'Present, focal' }));
  assert.equal(r.microscopy, 'Sections show chips of prostatic tissue with glandular and stromal nodular hyperplasia. The glands are lined by a layer of epithelial cells and basal cells. Areas of infarction with surrounding squamous metaplasia are present. Foci of basal cell hyperplasia and transitional (urothelial) metaplasia are seen. A focus of high grade prostatic intraepithelial neoplasia is present. There is no evidence of invasive malignancy.');
  assert.equal(r.diagnosis, `${DX}NODULAR HYPERPLASIA; infarction; focal high grade prostatic intraepithelial neoplasia; no evidence of invasive malignancy`);
  const t = run(one({ treatmentEffect: 'Hormonal / 5-alpha reductase inhibitor effect' }));
  assert.ok(t.microscopy.includes('in keeping with hormonal therapy effect.'));
  assert.equal(t.diagnosis, `${DX}NODULAR HYPERPLASIA; hormonal therapy effect`);
  assert.ok(run(one({ treatmentEffect: 'Radiotherapy effect' })).diagnosis.endsWith('; radiotherapy effect'));
  assert.ok(run(one({ basalCellHyperplasia: 'Present' })).microscopy.includes('Foci of basal cell hyperplasia are seen.'));
});

test('incidental carcinoma: Gleason / Grade Group, % of tissue, chips and pT1a', () => {
  const r = run(one({ inflammation: 'Chronic prostatitis', carcinoma: CA, primary: '3', secondary: '3', pctInvolved: '3', chipsInvolved: '2', chipsTotal: '40' }));
  assert.equal(r.microscopy, 'Sections show chips of prostatic tissue with glandular and stromal nodular hyperplasia. The glands are lined by a layer of epithelial cells and basal cells. Chronic inflammatory cells are present within the stroma. Infiltrating acinar adenocarcinoma is seen, Gleason score 3+3=6 (Grade Group 1), involving approximately 3% of the tissue (2 of 40 chips). Perineural invasion is not identified. The tumour involves 5% or less of the resected tissue (pT1a).');
  assert.equal(r.diagnosis, `${DX}NODULAR HYPERPLASIA with CHRONIC PROSTATITIS; INCIDENTAL ACINAR ADENOCARCINOMA, Gleason score 3+3=6 (Grade Group 1), involving 3% of chips (pT1a)`);
  assert.ok(!r.microscopy.includes('no evidence'));
  assert.ok(!r.diagnosis.includes('no evidence'));
  const plain = run(one({ carcinoma: CA, pctInvolved: '3' })).diagnosis;
  assert.equal(plain, `${DX}NODULAR HYPERPLASIA; INCIDENTAL ACINAR ADENOCARCINOMA, Gleason score 3+3=6 (Grade Group 1), involving 3% of chips (pT1a)`);
});

test('incidental carcinoma above 5% is pT1b with perineural invasion and extent', () => {
  const r = run(one({ carcinoma: CA, primary: '4', secondary: '3', pctInvolved: '15', chipsInvolved: '9', chipsTotal: '30', pni: 'Present', extent: 'present in chips from both lobes', hgpin: 'Present, focal' }));
  assert.ok(r.microscopy.includes('A focus of high grade prostatic intraepithelial neoplasia is present. Infiltrating acinar adenocarcinoma is seen, Gleason score 4+3=7 (Grade Group 3), involving approximately 15% of the tissue (9 of 30 chips). The tumour is present in chips from both lobes. Perineural invasion is present. The tumour involves more than 5% of the resected tissue (pT1b).'));
  assert.equal(r.diagnosis, `${DX}NODULAR HYPERPLASIA; INCIDENTAL ACINAR ADENOCARCINOMA, Gleason score 4+3=7 (Grade Group 3), involving 15% of chips (pT1b); perineural invasion present; focal high grade prostatic intraepithelial neoplasia`);
  assert.equal(stage('5'), 'pT1a');
  assert.ok(run(one({ carcinoma: CA, pctInvolved: '5' })).diagnosis.endsWith('involving 5% of chips (pT1a)'));
  assert.ok(run(one({ carcinoma: CA, pctInvolved: '6' })).diagnosis.endsWith('involving 6% of chips (pT1b)'));
});

test('carcinoma with blank percentage omits the stage and any dangling text', () => {
  const r = run(one({ carcinoma: CA, primary: '4', secondary: '4', chipsInvolved: '3', chipsTotal: '25' }));
  assert.ok(r.microscopy.includes('Infiltrating acinar adenocarcinoma is seen, Gleason score 4+4=8 (Grade Group 4), involving 3 of 25 chips. Perineural invasion is not identified.'));
  assert.ok(!r.microscopy.includes('pT1'));
  assert.equal(r.diagnosis, `${DX}NODULAR HYPERPLASIA; INCIDENTAL ACINAR ADENOCARCINOMA, Gleason score 4+4=8 (Grade Group 4), involving 3 of 25 chips`);
  const bare = run(one({ carcinoma: CA }));
  assert.ok(bare.microscopy.includes('Infiltrating acinar adenocarcinoma is seen, Gleason score 3+3=6 (Grade Group 1). Perineural invasion is not identified.'));
  assert.equal(bare.diagnosis, `${DX}NODULAR HYPERPLASIA; INCIDENTAL ACINAR ADENOCARCINOMA, Gleason score 3+3=6 (Grade Group 1)`);
  assert.ok(!bare.report.includes('undefined'));
});

test('macro variants: representative sampling, tissue description, HoLEP and enucleation', () => {
  const r = run(one({ weight: '42', dimensions: '9x7x3', chipsDescription: 'Multiple tan-grey chips of prostatic tissue', sampling: 'Representative', blocks: '14' }));
  assert.equal(r.macro, 'Received in formalin are multiple tan-grey chips of prostatic tissue weighing 42 g in aggregate and measuring 9 x 7 x 3 cm. Representative sections in 14 blocks.');
  assert.equal(r.blockKey, '(1-14) Prostatic chips, representative sections.');
  assert.ok(run(one({ blocks: '1' })).blockKey === '(1) Prostatic chips, all embedded.');
  const h = run(one({ specimenName: '', procedure: 'HoLEP', chipsDescription: 'Multiple morcellated fragments of prostatic tissue', weight: '60', blocks: '12' }));
  assert.equal(h.specimens, 'Prostate, chips, HoLEP');
  assert.equal(h.macro, 'Received in formalin are multiple morcellated fragments of prostatic tissue weighing 60 g in aggregate. All embedded in 12 blocks.');
  assert.equal(h.diagnosis, 'PROSTATE, chips, HoLEP - NODULAR HYPERPLASIA');
  const e = run(one({ specimenName: '', procedure: 'Simple prostatectomy (enucleation)', chipsDescription: 'Enucleated nodular prostatic tissue', weight: '95', dimensions: '7 x 6 x 5', blocks: '10' }));
  assert.equal(e.specimens, 'Prostate, enucleation, simple prostatectomy');
  assert.equal(e.macro, 'Received in formalin is enucleated nodular prostatic tissue weighing 95 g and measuring 7 x 6 x 5 cm. All embedded in 10 blocks.');
  assert.equal(e.blockKey, '(1-10) Prostatic tissue, all embedded.');
  assert.ok(e.microscopy.startsWith('Sections show enucleated prostatic tissue with glandular and stromal nodular hyperplasia.'));
  assert.equal(e.diagnosis, 'PROSTATE, enucleation, simple prostatectomy - NODULAR HYPERPLASIA');
});

test('blank weight and dimensions produce no dangling text', () => {
  const r = run(one({ weight: '', dimensions: '' }));
  assert.equal(r.macro, 'Received in formalin are multiple chips of prostatic tissue. All embedded in 8 blocks.');
  assert.ok(!r.report.includes('undefined'));
  assert.ok(!r.report.includes('__'));
  assert.ok(!r.report.includes('weighing  '));
  assert.ok(!r.report.includes('measuring  '));
  assert.ok(!/\bcm\b|\bg\b/.test(r.macro));
  const w = run(one({ weight: '12', dimensions: '' }));
  assert.equal(w.macro, 'Received in formalin are multiple chips of prostatic tissue weighing 12 g in aggregate. All embedded in 8 blocks.');
  const d = run(one({ weight: '', dimensions: '4 x 3 x 1' }));
  assert.equal(d.macro, 'Received in formalin are multiple chips of prostatic tissue measuring 4 x 3 x 1 cm. All embedded in 8 blocks.');
});

test('typed specimen name is used in the SPECIMENS block', () => {
  const r = run(one({ specimenName: 'Prostate, chips, TURP (bladder neck)' }));
  assert.equal(r.specimens, 'Prostate, chips, TURP (bladder neck)');
});

test('additional notes are appended to the microscopy', () => {
  const r = run(one({ additionalNotes: 'Corpora amylacea are prominent.' }));
  assert.ok(r.microscopy.endsWith('There is no evidence of high grade prostatic intraepithelial neoplasia or malignancy. Corpora amylacea are prominent.'));
});

test('progressive visibility: carcinoma morphology, % pattern 4/5, cribriform, IDC-P, LVI and IHC fields', () => {
  const field = (id) => schema.fields.find((f) => f.id === id);
  const benign = createCase(schema, 1).parts[0].values;
  for (const id of ['pct45', 'cribriform', 'idcp', 'lvi', 'carcinomaFeatures', 'ihcProstate', 'ihcOther']) {
    assert.equal(isVisible(field(id), benign), false, `${id} hidden for benign BPH`);
  }
  const hgpinOnly = { ...benign, hgpin: 'Present, focal' };
  for (const id of ['pct45', 'cribriform', 'idcp', 'lvi', 'carcinomaFeatures']) {
    assert.equal(isVisible(field(id), hgpinOnly), false, `${id} hidden for HGPIN alone`);
  }
  assert.equal(isVisible(field('ihcProstate'), hgpinOnly), true, 'ihcProstate shown for HGPIN');
  assert.equal(isVisible(field('ihcOther'), hgpinOnly), true, 'ihcOther shown for HGPIN');

  const ca33 = { ...benign, carcinoma: CA, primary: '3', secondary: '3' };
  assert.equal(isVisible(field('pct45'), ca33), false, 'pct45 hidden for Gleason 3+3');
  for (const id of ['cribriform', 'idcp', 'lvi', 'carcinomaFeatures', 'ihcProstate', 'ihcOther']) {
    assert.equal(isVisible(field(id), ca33), true, `${id} shown for carcinoma`);
  }

  for (const [primary, secondary] of [['3', '4'], ['4', '3'], ['4', '4'], ['3', '5'], ['5', '4']]) {
    assert.equal(isVisible(field('pct45'), { ...ca33, primary, secondary }), true, `pct45 shown for ${primary}+${secondary}`);
  }
});

test('incidental carcinoma: % pattern 4/5, cribriform, IDC-P and LVI prose and diagnosis clauses', () => {
  assert.equal(formatPct('20'), '20%');
  assert.equal(formatPct('20%'), '20%');
  assert.equal(formatPct('<5'), '<5%');
  assert.equal(formatPct('< 5%'), '<5%');
  assert.equal(formatPct(''), '');

  const r = run(one({
    carcinoma: CA,
    primary: '3',
    secondary: '4',
    pct45: '25',
    cribriform: 'Present',
    idcp: 'Present, IDC incorporated in grade',
    pctInvolved: '12',
    chipsInvolved: '6',
    chipsTotal: '40',
    pni: 'Present',
    lvi: 'Present'
  }));
  assert.ok(r.microscopy.includes('Gleason pattern 4/5 comprises approximately 25% of the tumour.'));
  assert.ok(r.microscopy.includes('Cribriform pattern 4 architecture is present.'));
  assert.ok(r.microscopy.includes('Intraductal carcinoma of the prostate (IDC-P) is present and is incorporated in the Gleason grade.'));
  assert.ok(r.microscopy.includes('Perineural invasion is present. Lymphovascular invasion is present.'));
  assert.equal(
    r.diagnosis,
    `${DX}NODULAR HYPERPLASIA; INCIDENTAL ACINAR ADENOCARCINOMA, Gleason score 3+4=7 (Grade Group 2), pattern 4/5 25%, involving 12% of chips (pT1b); cribriform pattern 4 present; intraductal carcinoma present (incorporated in grade); perineural invasion present; lymphovascular invasion present`
  );

  const lt5 = run(one({
    carcinoma: CA,
    primary: '3',
    secondary: '4',
    pct45: '<5',
    cribriform: 'Absent',
    idcp: 'Present, IDC not incorporated in grade',
    pctInvolved: '4',
    lvi: 'Not identified'
  }));
  assert.ok(lt5.microscopy.includes('Gleason pattern 4/5 comprises <5% of the tumour.'));
  assert.ok(lt5.microscopy.includes('No cribriform pattern 4 architecture is identified.'));
  assert.ok(lt5.microscopy.includes('Intraductal carcinoma of the prostate (IDC-P) is present and is not incorporated in the Gleason grade.'));
  assert.ok(lt5.microscopy.includes('Lymphovascular invasion is not identified.'));
  assert.equal(
    lt5.diagnosis,
    `${DX}NODULAR HYPERPLASIA; INCIDENTAL ACINAR ADENOCARCINOMA, Gleason score 3+4=7 (Grade Group 2), pattern 4/5 <5%, involving 4% of chips (pT1a); intraductal carcinoma present (not incorporated in grade)`
  );

  const absentIdcp = run(one({ carcinoma: CA, primary: '3', secondary: '3', pct45: '15', idcp: 'Absent' }));
  assert.ok(!absentIdcp.microscopy.includes('Gleason pattern 4/5'), 'stale pct45 suppressed for Gleason 3+3');
  assert.ok(!absentIdcp.diagnosis.includes('pattern 4/5'), 'stale pct45 suppressed in diagnosis for Gleason 3+3');
  assert.ok(absentIdcp.microscopy.includes('Intraductal carcinoma of the prostate (IDC-P) is not identified.'));
});

test('incidental carcinoma: histological features multiselect produces crisp idiomatic prose', () => {
  const f1 = run(one({
    carcinoma: CA,
    carcinomaFeatures: [
      'Crowded infiltrative small acini',
      'Prominent nucleoli and amphophilic cytoplasm',
      'Intraluminal crystalloids / mucin'
    ]
  }));
  assert.ok(
    f1.microscopy.includes('The tumour comprises crowded infiltrative small acini showing prominent nucleoli, amphophilic cytoplasm and intraluminal crystalloids/mucin.')
  );

  const f2 = run(one({
    carcinoma: CA,
    primary: '4',
    secondary: '5',
    carcinomaFeatures: [
      'Fused / poorly formed glands (pattern 4)',
      'Cribriform glands (pattern 4)',
      'Single cells / cords / comedonecrosis (pattern 5)'
    ]
  }));
  assert.ok(
    f2.microscopy.includes('The tumour comprises fused/poorly formed glands, cribriform glands and areas of single cells, cords and comedonecrosis.')
  );

  const f3 = run(one({
    carcinoma: CA,
    carcinomaFeatures: ['Prominent nucleoli and amphophilic cytoplasm']
  }));
  assert.ok(f3.microscopy.includes('The tumour cells show prominent nucleoli and amphophilic cytoplasm.'));

  const f4 = run(one({
    carcinoma: CA,
    carcinomaFeatures: ['Intraluminal crystalloids / mucin']
  }));
  assert.ok(f4.microscopy.includes('Intraluminal crystalloids and mucin are present within the malignant glands.'));
});

test('prostate IHC fields render standard stain names for carcinoma and HGPIN, and stay hidden for benign BPH', () => {
  const caIhc = run(one({
    carcinoma: CA,
    pctInvolved: '3',
    ihcProstate: [
      'p63 negative (absent basal cells)',
      '34betaE12 negative (absent basal cells)',
      'AMACR positive'
    ],
    ihcOther: 'NKX3.1 is strongly positive in the infiltrating glands'
  }));
  assert.ok(
    caIhc.microscopy.includes('Immunohistochemistry shows absence of basal cells (p63 and 34betaE12 negative) and AMACR positivity. NKX3.1 is strongly positive in the infiltrating glands.')
  );

  const hgpinIhc = run(one({
    hgpin: 'Present, focal',
    ihcProstate: [
      'AMACR positive',
      'Basal cells retained (p63 / 34betaE12 positive)'
    ]
  }));
  assert.ok(
    hgpinIhc.microscopy.includes('A focus of high grade prostatic intraepithelial neoplasia is present. Immunohistochemistry shows retained basal cells (p63 and 34betaE12 positive) and AMACR positivity. There is no evidence of invasive malignancy.')
  );

  const benignStale = run(one({
    carcinoma: 'Absent',
    hgpin: 'Absent',
    ihcProstate: ['AMACR positive'],
    ihcOther: 'PSA positive'
  }));
  assert.ok(!benignStale.microscopy.includes('Immunohistochemistry'));
  assert.ok(!benignStale.microscopy.includes('PSA positive'));
});

test('validate(): clinical Checks cover Gleason, % involvement, pattern 4/cribriform, representative pT1a, and granulomatous prostatitis', () => {
  assert.deepEqual(run(example()).issues, [], 'routine benign BPH has no Checks issues');

  // Missing Gleason pattern + missing pctInvolved
  const missingCore = run(one({ carcinoma: CA, primary: '', secondary: '3', pctInvolved: '' }));
  assert.ok(missingCore.issues.some((i) => i.level === 'warn' && i.field === 'primary'));
  assert.ok(missingCore.issues.some((i) => i.level === 'warn' && i.field === 'pctInvolved'));
  assert.ok(!missingCore.report.includes('record the estimated percentage'), 'Checks guidance never prints in report');

  // Missing secondary Gleason pattern
  const missingSec = validate({ label: 'A', values: { carcinoma: CA, primary: '3', secondary: '', pctInvolved: '3' } });
  assert.ok(missingSec.some((i) => i.level === 'warn' && i.field === 'secondary'));

  // Gleason 3+4 / 4+3 without pct45 or cribriform
  const gs7Missing = run(one({ carcinoma: CA, primary: '3', secondary: '4', pctInvolved: '10' }));
  assert.ok(gs7Missing.issues.some((i) => i.level === 'info' && i.field === 'pct45' && /pattern 4.*cribriform/i.test(i.message)));
  assert.ok(!gs7Missing.report.includes('ISUP/WHO/CAP'), 'Checks citations never print in report');

  const gs7OnlyPct = run(one({ carcinoma: CA, primary: '4', secondary: '3', pctInvolved: '10', pct45: '60' }));
  assert.ok(gs7OnlyPct.issues.some((i) => i.level === 'info' && i.field === 'cribriform'));

  const gs7OnlyCrib = run(one({ carcinoma: CA, primary: '3', secondary: '4', pctInvolved: '10', cribriform: 'Absent' }));
  assert.ok(gs7OnlyCrib.issues.some((i) => i.level === 'info' && i.field === 'pct45'));

  const gs7Complete = run(one({ carcinoma: CA, primary: '3', secondary: '4', pctInvolved: '10', pct45: '20', cribriform: 'Absent' }));
  assert.deepEqual(gs7Complete.issues, [], 'complete Gleason 3+4 pT1b case clears all Checks');

  // Gleason 3+3 does not trigger 3+4/4+3 info
  const gs6 = run(one({ carcinoma: CA, primary: '3', secondary: '3', pctInvolved: '3', sampling: 'All embedded' }));
  assert.deepEqual(gs6.issues, []);

  // Representative sampling with <=5% involvement reminds submitting remaining chips
  const repPt1a = run(one({ carcinoma: CA, primary: '3', secondary: '3', pctInvolved: '4', sampling: 'Representative' }));
  assert.ok(repPt1a.issues.some((i) => i.level === 'info' && i.field === 'sampling' && /remaining/i.test(i.message)));
  assert.ok(!repPt1a.report.includes('submitting the remaining'), 'sampling guidance stays in Checks only');

  const repPt1b = run(one({ carcinoma: CA, primary: '3', secondary: '3', pctInvolved: '10', sampling: 'Representative' }));
  assert.equal(repPt1b.issues.some((i) => i.field === 'sampling'), false, 'representative pT1b (>5%) does not trigger pT1a submission check');

  // Granulomatous and post-BCG prostatitis remind ZN/GMS special stains
  const gran = run(one({ inflammation: 'Granulomatous prostatitis – see comment' }));
  assert.ok(gran.issues.some((i) => i.level === 'info' && i.field === 'inflammation' && /ZN.*GMS/i.test(i.message)));
  const bcg = run(one({ inflammation: 'Post-BCG granulomatous prostatitis' }));
  assert.ok(bcg.issues.some((i) => i.level === 'info' && i.field === 'inflammation' && /ZN.*GMS/i.test(i.message)));
});

test('legacy saved case_json without new morphology/IHC fields loads and generates cleanly', () => {
  const legacyBenign = {
    schemaId: 'turp',
    caseTitle: '',
    options: { includeHeader: false, macro: true },
    parts: [{
      label: 'A',
      values: {
        specimenName: 'Prostate, chips, TURP',
        procedure: 'TURP',
        weight: '20',
        dimensions: '5 x 4 x 2',
        chipsDescription: 'Multiple chips of prostatic tissue',
        sampling: 'All embedded',
        blocks: '8',
        hyperplasia: 'Glandular and stromal',
        inflammation: 'Absent',
        infarction: 'Absent',
        basalCellHyperplasia: 'Absent',
        urothelialMetaplasia: 'Absent',
        treatmentEffect: 'Absent',
        hgpin: 'Absent',
        carcinoma: 'Absent',
        primary: '3',
        secondary: '3',
        pctInvolved: '',
        chipsInvolved: '',
        chipsTotal: '',
        pni: 'Absent',
        extent: '',
        additionalNotes: ''
      }
    }]
  };
  const rBenign = run(legacyBenign);
  assert.equal(rBenign.diagnosis, `${DX}NODULAR HYPERPLASIA`);
  assert.ok(!rBenign.report.includes('undefined'));
  assert.deepEqual(rBenign.issues, []);

  const legacyCa = JSON.parse(JSON.stringify(legacyBenign));
  Object.assign(legacyCa.parts[0].values, { carcinoma: CA, primary: '3', secondary: '3', pctInvolved: '3', chipsInvolved: '1', chipsTotal: '30' });
  const rCa = run(legacyCa);
  assert.equal(rCa.diagnosis, `${DX}NODULAR HYPERPLASIA; INCIDENTAL ACINAR ADENOCARCINOMA, Gleason score 3+3=6 (Grade Group 1), involving 3% of chips (pT1a)`);
  assert.ok(!rCa.report.includes('undefined'));
  assert.deepEqual(rCa.issues, []);
});
