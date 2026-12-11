// Phase 4b: bladder TURBT / bladder biopsy template. Wording is deliberate; update the strings only on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
import * as gen from '../generators/turbt.js';
import { sizePhrase, weightPhrase, fragmentPhrase, sitePhrase } from '../generators/turbt.js';
import { schemaSync } from './_schema.js';

const schema = schemaSync('turbt');
const run = (c) => generate(schema, gen, c);
const example = () => ({ ...JSON.parse(JSON.stringify(schema.example)), schemaId: schema.id });
const one = (values, options = {}) => {
  const c = createCase(schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  Object.assign(c.options, options);
  return c;
};
const HG = 'High grade papillary urothelial carcinoma';
const LG = 'Low grade papillary urothelial carcinoma';
const TUMOUR = { siteType: 'Bladder tumour, TURBT', site: 'left lateral wall' };

test('metadata: benign GU resection with search aliases and complete defaults', () => {
  assert.equal(schema.id, 'turbt');
  assert.equal(schema.generator, 'turbt');
  assert.equal(schema.kind, 'benign resection');
  assert.equal(schema.system, 'GU');
  assert.equal(schema.label, 'TURBT');
  assert.equal(schema.organ, 'URINARY BLADDER');
  assert.equal(schema.rank, 33);
  assert.equal(schema.name, 'Bladder TURBT / biopsy');
  assert.equal(schema.shortName, 'Bladder · TURBT');
  assert.ok(schema.shortName.includes(' · '));
  assert.ok(schema.aliases.length >= 6);
  for (const a of ['TURBT', 'PUNLMP', 'CIS', 'BCG', 'nephrogenic adenoma', 'random biopsies']) assert.ok(schema.aliases.includes(a), a);
  assert.equal(schema.maxParts, 6);
  assert.equal(schema.defaultParts, 1);
  for (const f of schema.fields) assert.ok('default' in f, `${f.id} has a default`);
  const ids = new Set(schema.fields.map((f) => f.id));
  for (const p of schema.example.parts) for (const k of Object.keys(p.values)) assert.ok(ids.has(k), `example key ${k} is a field`);
  for (const f of schema.fields) for (const p of schema.example.parts) assert.ok(f.id in p.values, `example part ${p.label} has ${f.id}`);
  assert.ok(schema.options.some((o) => o.id === 'includeHeader'));
  assert.ok(schema.options.some((o) => o.id === 'macro' && o.default === true));
  const macroFields = schema.fields.filter((f) => f.group === 'Macroscopy').map((f) => f.id);
  assert.deepEqual(macroFields, ['fragments', 'appearance', 'aggregateSize', 'aggregateWeight', 'blocks']);
  assert.equal(schema.fields[0].id, 'specimenName');
  assert.equal(schema.fields[schema.fields.length - 1].id, 'additionalNotes');
  const variant = schema.fields.find((f) => f.id === 'variant');
  assert.equal(variant.type, 'multiselect');
  assert.deepEqual(variant.default, []);
});

test('helpers: size, weight, fragment and site phrases', () => {
  assert.equal(sizePhrase('3x2x0.5'), '3 x 2 x 0.5 cm');
  assert.equal(sizePhrase('3 X 2 × 0.5 cm'), '3 x 2 x 0.5 cm');
  assert.equal(sizePhrase(''), '');
  assert.equal(weightPhrase('4'), '4 g');
  assert.equal(weightPhrase('4.5g'), '4.5 g');
  assert.equal(weightPhrase(''), '');
  assert.deepEqual(fragmentPhrase('3'), { n: 3, text: 'three' });
  assert.deepEqual(fragmentPhrase('Multiple'), { n: null, text: 'multiple' });
  assert.deepEqual(fragmentPhrase(''), { n: null, text: '' });
  assert.deepEqual(sitePhrase({ siteType: 'Bladder tumour, TURBT', site: 'Left lateral wall' }), { organ: 'Urinary bladder', rest: 'left lateral wall tumour, TURBT' });
  assert.deepEqual(sitePhrase({ siteType: 'Prostatic urethra, biopsy', site: '' }), { organ: 'Prostatic urethra', rest: 'biopsy' });
  assert.deepEqual(sitePhrase({ specimenName: 'Urinary bladder, dome, TURBT' }), { organ: 'Urinary bladder', rest: 'dome, TURBT' });
});

test('example: two parts - pT1 high grade TURBT and benign random biopsies', () => {
  const r = run(example());
  assert.equal(r.specimens, '(A) Urinary bladder, left lateral wall tumour, TURBT\n(B) Urinary bladder, random biopsies');
  assert.equal(r.macro, '(A) Received in formalin are multiple tan friable tissue chips measuring 3 x 2 x 0.5 cm in aggregate and weighing 4 g. All embedded in 2 blocks.\n\n(B) Received in formalin are four tan-brown mucosal fragments measuring 0.5 x 0.4 x 0.2 cm in aggregate. All embedded in 1 block.');
  assert.equal(r.blockKey, '(A) (1-2) Bladder chips, all embedded.\n(B) (1) Bladder biopsies, all embedded.');
  assert.equal(r.microscopy.split('\n\n')[0], '(A) Sections show fragments of bladder wall with a papillary urothelial neoplasm composed of fibrovascular cores lined by urothelium showing marked architectural and cytological disorder, with loss of polarity, nuclear pleomorphism and frequent mitoses. Nests of tumour cells infiltrate the lamina propria. Muscularis propria is present and uninvolved. There is no lymphovascular invasion.');
  assert.equal(r.microscopy.split('\n\n')[1], '(B) Sections show fragments of bladder mucosa lined by unremarkable urothelium with underlying lamina propria and muscularis propria. There is no evidence of dysplasia or malignancy.');
  assert.equal(r.diagnosis, '(A) URINARY BLADDER, left lateral wall tumour, TURBT - HIGH GRADE PAPILLARY UROTHELIAL CARCINOMA with LAMINA PROPRIA INVASION (pT1); muscularis propria present and uninvolved\n(B) URINARY BLADDER, random biopsies - NO EVIDENCE OF DYSPLASIA OR MALIGNANCY');
  assert.equal(r.comment, '');
  assert.ok(!r.report.includes('undefined'));
});

test('default single part is the benign house report without part letters', () => {
  const r = run(createCase(schema, 1));
  assert.equal(r.specimens, 'Urinary bladder, tumour, TURBT');
  assert.equal(r.macro, 'Received in formalin are multiple tan friable tissue chips. All embedded in 1 block.');
  assert.equal(r.blockKey, '(1) Bladder chips, all embedded.');
  assert.equal(r.microscopy, 'Sections show fragments of bladder mucosa lined by unremarkable urothelium with underlying lamina propria and muscularis propria. There is no evidence of dysplasia or malignancy.');
  assert.equal(r.diagnosis, 'URINARY BLADDER, tumour, TURBT - NO EVIDENCE OF DYSPLASIA OR MALIGNANCY');
  assert.ok(!r.report.includes('(A)'));
});

test('macro: block numbering, single fragment, blank size / weight leave no dangling text', () => {
  const r = run(one({ fragments: '1', appearance: 'Tan-brown mucosal fragments', aggregateSize: '0.3 x 0.2 x 0.1', aggregateWeight: '', blocks: '1' }));
  assert.equal(r.macro, 'Received in formalin is a single tan-brown mucosal fragment measuring 0.3 x 0.2 x 0.1 cm. All embedded in 1 block.');
  const r2 = run(one({ fragments: '', aggregateSize: '', aggregateWeight: '', blocks: '3' }));
  assert.equal(r2.macro, 'Received in formalin are tan friable tissue chips. All embedded in 3 blocks.');
  assert.equal(r2.blockKey, '(1-3) Bladder chips, all embedded.');
  assert.ok(!r2.report.includes(' cm'));
  assert.ok(!r2.report.includes(' g.'));
  const r3 = run(one({ siteType: 'Prostatic urethra, biopsy', aggregateWeight: '0.5 g' }));
  assert.ok(r3.macro.includes('weighing 0.5 g.'));
  assert.equal(r3.blockKey, '(1) Prostatic urethral biopsies, all embedded.');
  assert.equal(r3.specimens, 'Prostatic urethra, biopsy');
  assert.ok(r3.diagnosis.startsWith('PROSTATIC URETHRA, biopsy - '));
});

test('macro option off removes the macroscopic description and block key', () => {
  const r = run(one({}, { macro: false }));
  assert.equal(r.macro, '');
  assert.equal(r.blockKey, '');
  assert.ok(!r.report.includes('Received in formalin'));
  assert.ok(!r.report.includes('all embedded'));
  assert.ok(r.report.startsWith('Urinary bladder, tumour, TURBT\n\nSections show'));
});

test('headers option labels the macro and block key blocks', () => {
  const r = run(one({}, { includeHeader: true }));
  assert.ok(r.report.includes('MACROSCOPIC DESCRIPTION:\nReceived in formalin'));
  assert.ok(r.report.includes('BLOCK KEY:\n(1) Bladder chips, all embedded.'));
});

test('two-part case keeps (A)/(B) prefixes on every block', () => {
  const c = createCase(schema, 2);
  c.parts[1].values = { ...c.parts[1].values, siteType: 'Bladder, cold-cup biopsy', site: 'trigone', muscularisPropria: 'Not represented' };
  const r = run(c);
  assert.equal(r.specimens, '(A) Urinary bladder, tumour, TURBT\n(B) Urinary bladder, trigone, cold-cup biopsy');
  assert.ok(r.macro.startsWith('(A) Received in formalin'));
  assert.ok(r.macro.includes('\n\n(B) Received in formalin'));
  assert.equal(r.blockKey, '(A) (1) Bladder chips, all embedded.\n(B) (1) Bladder biopsies, all embedded.');
  assert.ok(r.microscopy.startsWith('(A) Sections show'));
  assert.ok(r.microscopy.includes('\n\n(B) Sections show fragments of bladder mucosa lined by unremarkable urothelium with underlying lamina propria. Muscularis propria is not represented in the sample. There is no evidence of dysplasia or malignancy.'));
  assert.equal(r.diagnosis.split('\n')[0], '(A) URINARY BLADDER, tumour, TURBT - NO EVIDENCE OF DYSPLASIA OR MALIGNANCY');
  assert.equal(r.diagnosis.split('\n')[1], '(B) URINARY BLADDER, trigone, cold-cup biopsy - NO EVIDENCE OF DYSPLASIA OR MALIGNANCY');
});

test('each neoplasm option yields the right capitalised diagnosis', () => {
  const dx = (values) => run(one({ ...TUMOUR, ...values })).diagnosis;
  const head = 'URINARY BLADDER, left lateral wall tumour, TURBT - ';
  assert.equal(dx({ neoplasm: 'None' }), `${head}NO EVIDENCE OF DYSPLASIA OR MALIGNANCY`);
  assert.equal(dx({ neoplasm: 'Urothelial papilloma' }), `${head}UROTHELIAL PAPILLOMA; muscularis propria present`);
  assert.equal(dx({ neoplasm: 'PUNLMP' }), `${head}PAPILLARY UROTHELIAL NEOPLASM OF LOW MALIGNANT POTENTIAL (PUNLMP); muscularis propria present`);
  assert.equal(dx({ neoplasm: LG }), `${head}LOW GRADE PAPILLARY UROTHELIAL CARCINOMA, NON-INVASIVE (pTa); muscularis propria present`);
  assert.equal(dx({ neoplasm: HG, invasion: 'Lamina propria invasion (pT1)' }), `${head}HIGH GRADE PAPILLARY UROTHELIAL CARCINOMA with LAMINA PROPRIA INVASION (pT1); muscularis propria present and uninvolved`);
  assert.equal(dx({ neoplasm: 'Urothelial carcinoma in situ' }), `${head}UROTHELIAL CARCINOMA IN SITU (pTis); muscularis propria present`);
  assert.equal(dx({ neoplasm: 'Invasive urothelial carcinoma, non-papillary' }), `${head}INVASIVE UROTHELIAL CARCINOMA, NON-PAPILLARY with LAMINA PROPRIA INVASION (pT1); muscularis propria present and uninvolved`);
  assert.equal(dx({ neoplasm: HG, invasion: 'Muscularis propria invasion (pT2 at least)' }), `${head}HIGH GRADE PAPILLARY UROTHELIAL CARCINOMA with INVASION OF MUSCULARIS PROPRIA (at least pT2); see comment`);
  assert.equal(dx({ neoplasm: HG, muscularisPropria: 'Not represented' }), `${head}HIGH GRADE PAPILLARY UROTHELIAL CARCINOMA, NON-INVASIVE (pTa); muscularis propria not represented`);
});

test('muscularis propria sentence is mandatory in every microscopy', () => {
  const micro = (values) => run(one({ ...TUMOUR, ...values })).microscopy;
  assert.ok(micro({}).includes('and muscularis propria.'));
  assert.ok(micro({ muscularisPropria: 'Not represented' }).includes('Muscularis propria is not represented in the sample.'));
  assert.ok(micro({ neoplasm: LG }).includes('There is no evidence of invasion of the lamina propria. Muscularis propria is present and uninvolved.'));
  assert.ok(micro({ neoplasm: LG, muscularisPropria: 'Not represented' }).includes('Muscularis propria is not represented in the sample.'));
  assert.ok(micro({ neoplasm: HG, invasion: 'Muscularis propria invasion (pT2 at least)' }).includes('Nests of tumour cells infiltrate the lamina propria and extend into the muscularis propria. Muscularis propria is present and is infiltrated by tumour.'));
});

test('muscularis propria invasion: either field triggers at least pT2 and the QMH cancer template comment', () => {
  const r = run(one({ ...TUMOUR, neoplasm: HG, muscularisPropria: 'Present and involved' }));
  assert.ok(r.diagnosis.includes('with INVASION OF MUSCULARIS PROPRIA (at least pT2); see comment'));
  const r2 = run(one({ ...TUMOUR, neoplasm: HG, invasion: 'Muscularis propria invasion (pT2 at least)' }));
  assert.equal(r2.comment, 'Invasion of the muscularis propria is identified in the TURBT material. The depth of invasion cannot be fully staged on transurethral resection specimens; the QMH bladder cancer template should be used for the cystectomy synoptic report.');
  assert.ok(r2.report.endsWith(r2.comment));
  assert.equal(run(one({ ...TUMOUR, neoplasm: HG })).comment, '');
});

test('associated CIS, variant histology and LVI print in microscopy and diagnosis', () => {
  const r = run(one({ ...TUMOUR, neoplasm: HG, invasion: 'Lamina propria invasion (pT1)', cis: 'Present', variant: ['Squamous', 'Glandular', 'Micropapillary'], lvi: 'Present' }));
  assert.ok(r.microscopy.includes('Nests of tumour cells infiltrate the lamina propria. The tumour shows squamous and glandular divergent differentiation and a micropapillary component. The adjacent flat urothelium shows urothelial carcinoma in situ. Muscularis propria is present and uninvolved. Lymphovascular invasion is present.'));
  assert.equal(r.diagnosis, 'URINARY BLADDER, left lateral wall tumour, TURBT - HIGH GRADE PAPILLARY UROTHELIAL CARCINOMA with LAMINA PROPRIA INVASION (pT1); with squamous and glandular divergent differentiation; micropapillary subtype; associated urothelial carcinoma in situ; lymphovascular invasion present; muscularis propria present and uninvolved');
  const r2 = run(one({ ...TUMOUR, neoplasm: HG, lvi: 'Indeterminate' }));
  assert.ok(r2.microscopy.includes('Lymphovascular invasion cannot be reliably assessed in this material.'));
  assert.ok(r2.diagnosis.includes('; lymphovascular invasion indeterminate;'));
});

test('carcinoma in situ alone has its own house paragraph', () => {
  const r = run(one({ siteType: 'Random bladder biopsies', neoplasm: 'Urothelial carcinoma in situ' }));
  assert.equal(r.microscopy, 'Sections show fragments of bladder mucosa in which the flat urothelium shows marked cytological atypia with nuclear enlargement, pleomorphism, hyperchromasia and loss of polarity extending through the full thickness of the epithelium, in keeping with urothelial carcinoma in situ. Muscularis propria is present and uninvolved. There is no lymphovascular invasion.');
  assert.equal(r.diagnosis, 'URINARY BLADDER, random biopsies - UROTHELIAL CARCINOMA IN SITU (pTis); muscularis propria present');
});

test('benign findings: cystitis patterns, squamous metaplasia, nephrogenic adenoma, reactive and denuded urothelium', () => {
  const dx = (values) => run(one({ siteType: 'Random bladder biopsies', ...values })).diagnosis;
  const head = 'URINARY BLADDER, random biopsies - ';
  assert.equal(dx({ cystitis: 'Cystitis cystica et glandularis' }), `${head}CYSTITIS CYSTICA ET GLANDULARIS`);
  assert.equal(dx({ cystitis: 'Follicular cystitis' }), `${head}FOLLICULAR CYSTITIS`);
  assert.equal(dx({ cystitis: 'Eosinophilic cystitis' }), `${head}EOSINOPHILIC CYSTITIS`);
  assert.equal(dx({ cystitis: 'BCG-related granulomatous cystitis' }), `${head}BCG-RELATED GRANULOMATOUS CYSTITIS`);
  assert.equal(dx({ cystitis: 'Radiation or chemotherapy change' }), `${head}RADIATION OR CHEMOTHERAPY CHANGE`);
  assert.equal(dx({ cystitis: 'Polypoid cystitis' }), `${head}POLYPOID CYSTITIS`);
  assert.equal(dx({ squamousMetaplasia: 'Present, keratinising', nephrogenicAdenoma: 'Present' }), `${head}KERATINISING SQUAMOUS METAPLASIA; nephrogenic adenoma`);
  assert.equal(dx({ urothelium: 'Reactive atypia', cystitis: 'Follicular cystitis' }), `${head}REACTIVE UROTHELIAL ATYPIA; follicular cystitis`);
  const r = run(one({ siteType: 'Random bladder biopsies', cystitis: 'Cystitis cystica et glandularis', squamousMetaplasia: 'Present, keratinising', nephrogenicAdenoma: 'Present' }));
  assert.equal(r.microscopy, 'Sections show fragments of bladder mucosa lined by unremarkable urothelium with underlying lamina propria and muscularis propria. The lamina propria contains von Brunn nests with cystic dilatation and glandular metaplasia, in keeping with cystitis cystica et glandularis. There is keratinising squamous metaplasia of the surface urothelium. There is a nephrogenic adenoma composed of small tubules lined by cuboidal cells with hobnail nuclei within the lamina propria. There is no evidence of dysplasia or malignancy.');
  const d = run(one({ siteType: 'Random bladder biopsies', urothelium: 'Denuded' }));
  assert.ok(d.microscopy.startsWith('Sections show fragments of bladder mucosa in which the urothelium is largely denuded'));
  assert.equal(d.diagnosis, `${head}NO EVIDENCE OF DYSPLASIA OR MALIGNANCY; urothelium largely denuded, see comment`);
  assert.ok(d.comment.startsWith('The urothelium is extensively denuded, which limits'));
});

test('typed specimen name overrides the site fields and additional notes are appended', () => {
  const r = run(one({ specimenName: 'Urinary bladder, dome, TURBT', site: 'ignored', additionalNotes: 'Scattered eosinophils are noted.' }));
  assert.equal(r.specimens, 'Urinary bladder, dome, TURBT');
  assert.ok(r.diagnosis.startsWith('URINARY BLADDER, dome, TURBT - '));
  assert.ok(r.microscopy.endsWith('There is no evidence of dysplasia or malignancy. Scattered eosinophils are noted.'));
});

test('inverted urothelial neoplasms: papilloma and low/high grade inverted papillary carcinomas', () => {
  const head = 'URINARY BLADDER, left lateral wall tumour, TURBT - ';
  const ip = run(one({ ...TUMOUR, neoplasm: 'Inverted urothelial papilloma' }));
  assert.equal(ip.diagnosis, `${head}INVERTED UROTHELIAL PAPILLOMA; muscularis propria present`);
  assert.ok(ip.microscopy.includes('endophytic urothelial neoplasm'));
  assert.ok(ip.microscopy.includes('peripheral palisading'));
  assert.ok(ip.microscopy.includes('There is no evidence of invasion.'));

  const ilgTa = run(one({ ...TUMOUR, neoplasm: 'Inverted papillary urothelial carcinoma, low grade' }));
  assert.equal(ilgTa.diagnosis, `${head}INVERTED PAPILLARY UROTHELIAL CARCINOMA, LOW GRADE, NON-INVASIVE (pTa); muscularis propria present`);
  assert.ok(ilgTa.microscopy.includes('endophytic papillary urothelial neoplasm'));
  assert.ok(ilgTa.microscopy.includes('There is no evidence of invasion of the lamina propria.'));

  const ilgT1 = run(one({ ...TUMOUR, neoplasm: 'Inverted papillary urothelial carcinoma, low grade', invasion: 'Lamina propria invasion (pT1)' }));
  assert.equal(ilgT1.diagnosis, `${head}INVERTED PAPILLARY UROTHELIAL CARCINOMA, LOW GRADE with LAMINA PROPRIA INVASION (pT1); muscularis propria present and uninvolved`);

  const ihgT1 = run(one({ ...TUMOUR, neoplasm: 'Inverted papillary urothelial carcinoma, high grade', invasion: 'Lamina propria invasion (pT1)' }));
  assert.equal(ihgT1.diagnosis, `${head}INVERTED PAPILLARY UROTHELIAL CARCINOMA, HIGH GRADE with LAMINA PROPRIA INVASION (pT1); muscularis propria present and uninvolved`);
  assert.ok(ihgT1.microscopy.includes('marked architectural and cytological disorder'));

  const ihgT2 = run(one({ ...TUMOUR, neoplasm: 'Inverted papillary urothelial carcinoma, high grade', invasion: 'Muscularis propria invasion (pT2 at least)' }));
  assert.equal(ihgT2.diagnosis, `${head}INVERTED PAPILLARY UROTHELIAL CARCINOMA, HIGH GRADE with INVASION OF MUSCULARIS PROPRIA (at least pT2); see comment`);
  assert.ok(ihgT2.comment.includes('QMH bladder cancer template'));
});

test('pure non-urothelial bladder carcinomas: squamous cell, adenocarcinoma, and small cell NEC', () => {
  const head = 'URINARY BLADDER, left lateral wall tumour, TURBT - ';

  const scc = run(one({ ...TUMOUR, neoplasm: 'Pure squamous cell carcinoma' }));
  assert.equal(scc.diagnosis, `${head}SQUAMOUS CELL CARCINOMA with LAMINA PROPRIA INVASION (pT1); muscularis propria present and uninvolved`);
  assert.ok(scc.microscopy.includes('keratinisation, keratin pearls and intercellular bridges'));
  assert.ok(scc.microscopy.includes('no conventional urothelial carcinoma component is identified'));

  const sccT2 = run(one({ ...TUMOUR, neoplasm: 'Pure squamous cell carcinoma', muscularisPropria: 'Present and involved' }));
  assert.equal(sccT2.diagnosis, `${head}SQUAMOUS CELL CARCINOMA with INVASION OF MUSCULARIS PROPRIA (at least pT2); see comment`);

  const adeno = run(one({ ...TUMOUR, neoplasm: 'Pure adenocarcinoma (specify subtype in notes)' }));
  assert.equal(adeno.diagnosis, `${head}ADENOCARCINOMA with LAMINA PROPRIA INVASION (pT1); muscularis propria present and uninvolved`);
  assert.ok(adeno.microscopy.includes('malignant neoplastic glands'));
  assert.ok(adeno.microscopy.includes('luminal mucin production'));

  const scnec = run(one({ ...TUMOUR, neoplasm: 'Pure small cell neuroendocrine carcinoma', invasion: 'Muscularis propria invasion (pT2 at least)' }));
  assert.equal(scnec.diagnosis, `${head}SMALL CELL NEUROENDOCRINE CARCINOMA with INVASION OF MUSCULARIS PROPRIA (at least pT2); see comment`);
  assert.ok(scnec.microscopy.includes('nuclear moulding, crush artefact'));
  assert.ok(scnec.microscopy.includes('Nests of tumour cells infiltrate the lamina propria and extend into the muscularis propria.'));
});

test('enriched variant and divergent histology prose prints for every variant option while preserving variantSentence', () => {
  const cases = [
    ['Squamous', 'keratinisation and intercellular bridges'],
    ['Glandular', 'true malignant glandular lumina containing mucin'],
    ['Micropapillary', 'delicate papillary tufts without fibrovascular cores lying within prominent retraction spaces'],
    ['Nested', 'deceptively bland nests and tubules of urothelial cells'],
    ['Plasmacytoid', 'discohesive infiltrative tumour cells with eccentric nuclei'],
    ['Sarcomatoid', 'pleomorphic malignant spindle cell proliferation'],
    ['Small cell', 'nuclear moulding, high mitotic activity and frequent necrosis']
  ];
  for (const [variant, phrase] of cases) {
    const r = run(one({ ...TUMOUR, neoplasm: HG, invasion: 'Lamina propria invasion (pT1)', variant: [variant] }));
    assert.ok(r.microscopy.includes(phrase), `${variant} histology detail`);
    assert.ok(!r.report.includes('undefined'));
  }
  assert.equal(
    gen.variantSentence({ variant: ['Squamous', 'Glandular', 'Micropapillary'] }),
    'The tumour shows squamous and glandular divergent differentiation and a micropapillary component.'
  );
});

test('progressive morphology fields: t1Extent, tumourNecrosis and growthFeatures', () => {
  const focal = run(one({
    ...TUMOUR, neoplasm: HG, invasion: 'Lamina propria invasion (pT1)',
    t1Extent: 'Focal / microinvasive (superficial lamina propria)',
    tumourNecrosis: 'Focal',
    growthFeatures: ['Inverted growth component', 'Prominent cautery / crush artefact', 'von Brunn nest involvement']
  }));
  assert.ok(focal.microscopy.includes('Nests of tumour cells infiltrate the lamina propria. Lamina propria invasion is focal and superficial (microinvasive).'));
  assert.ok(focal.microscopy.includes('Focal tumour necrosis is present.'));
  assert.ok(focal.microscopy.includes('An inverted (endophytic) growth component is present.'));
  assert.ok(focal.microscopy.includes('Prominent cautery and crush artefact is present, partially limiting histological evaluation.'));
  assert.ok(focal.microscopy.includes('There is tumour involvement of von Brunn nests.'));

  const ext = run(one({
    ...TUMOUR, neoplasm: 'Invasive urothelial carcinoma, non-papillary',
    t1Extent: 'Extensive (deep lamina propria / beyond muscularis mucosae)',
    tumourNecrosis: 'Extensive'
  }));
  assert.ok(ext.microscopy.includes('Lamina propria invasion is extensive, involving the deep lamina propria beyond the level of the muscularis mucosae.'));
  assert.ok(ext.microscopy.includes('Extensive tumour necrosis is present.'));

  const absNec = run(one({ ...TUMOUR, neoplasm: LG, tumourNecrosis: 'Absent', t1Extent: 'Focal / microinvasive (superficial lamina propria)' }));
  assert.ok(absNec.microscopy.includes('No tumour necrosis is identified.'));
  // t1Extent must not print on pTa non-invasive tumours
  assert.ok(!absNec.microscopy.includes('microinvasive'));
});

test('immunohistochemistry fields: urothelial stains, reactive atypia and free-text ihcOther', () => {
  const cisIhc = run(one({
    siteType: 'Random bladder biopsies',
    neoplasm: 'Urothelial carcinoma in situ',
    ihcUrothelial: ['CK20 diffuse full-thickness (supports CIS)', 'p53 aberrant overexpression'],
    ihcOther: 'Ki-67 proliferation index is high.'
  }));
  assert.ok(cisIhc.microscopy.includes('Immunohistochemistry demonstrates diffuse full-thickness CK20 positivity and aberrant diffuse p53 overexpression; Ki-67 proliferation index is high.'));
  assert.ok(!cisIhc.microscopy.includes('(supports CIS)'));

  const reactiveIhc = run(one({
    siteType: 'Random bladder biopsies',
    neoplasm: 'None',
    urothelium: 'Reactive atypia',
    ihcUrothelial: ['CK20 umbrella cells only (supports reactive)', 'p53 wild type', 'CD44 basal/diffuse (supports reactive)']
  }));
  assert.ok(reactiveIhc.microscopy.includes('Immunohistochemistry demonstrates CK20 staining confined to superficial umbrella cells, a wild-type p53 staining pattern and retained basal-to-full-thickness CD44 reactivity. There is no evidence of dysplasia or malignancy.'));
  assert.ok(!reactiveIhc.microscopy.includes('(supports reactive)'));

  const scnecIhc = run(one({
    ...TUMOUR,
    neoplasm: 'Pure small cell neuroendocrine carcinoma',
    ihcUrothelial: ['GATA3 positive', 'p63 positive', 'Synaptophysin / INSM1 positive']
  }));
  assert.ok(scnecIhc.microscopy.includes('Immunohistochemistry demonstrates GATA3 positivity, p63 positivity and positivity for synaptophysin and INSM1.'));

  const otherOnly = run(one({ ...TUMOUR, neoplasm: HG, ihcOther: 'GATA3 positive, PAX8 negative' }));
  assert.ok(otherOnly.microscopy.includes('Immunohistochemistry: GATA3 positive, PAX8 negative.'));

  // Hidden on benign normal urothelium: IHC does not print
  const hidden = run(one({ neoplasm: 'None', urothelium: 'Normal', ihcUrothelial: ['GATA3 positive'], ihcOther: 'should not print' }));
  assert.ok(!hidden.microscopy.includes('Immunohistochemistry'));
});

test('progressive disclosure visibility rules for new morphology and IHC fields', () => {
  const field = (id) => schema.fields.find((f) => f.id === id);
  const base = createCase(schema, 1).parts[0].values;

  // Benign normal: all new carcinoma/IHC fields hidden
  assert.equal(isVisible(field('t1Extent'), base), false);
  assert.equal(isVisible(field('tumourNecrosis'), base), false);
  assert.equal(isVisible(field('growthFeatures'), base), false);
  assert.equal(isVisible(field('ihcUrothelial'), base), false);
  assert.equal(isVisible(field('ihcOther'), base), false);

  // Benign reactive atypia: only IHC visible
  const reactive = { ...base, urothelium: 'Reactive atypia' };
  assert.equal(isVisible(field('t1Extent'), reactive), false);
  assert.equal(isVisible(field('tumourNecrosis'), reactive), false);
  assert.equal(isVisible(field('ihcUrothelial'), reactive), true);
  assert.equal(isVisible(field('ihcOther'), reactive), true);

  // Papillary HG pTa: necrosis/growth/IHC visible, t1Extent hidden
  const hgTa = { ...base, neoplasm: HG, invasion: 'No invasion (pTa)' };
  assert.equal(isVisible(field('t1Extent'), hgTa), false);
  assert.equal(isVisible(field('tumourNecrosis'), hgTa), true);
  assert.equal(isVisible(field('growthFeatures'), hgTa), true);
  assert.equal(isVisible(field('ihcUrothelial'), hgTa), true);

  // Papillary HG pT1: t1Extent visible unless muscularis propria is involved
  assert.equal(isVisible(field('t1Extent'), { ...hgTa, invasion: 'Lamina propria invasion (pT1)' }), true);
  assert.equal(isVisible(field('t1Extent'), { ...hgTa, invasion: 'Lamina propria invasion (pT1)', muscularisPropria: 'Present and involved' }), false);
  assert.equal(isVisible(field('t1Extent'), { ...hgTa, invasion: 'Muscularis propria invasion (pT2 at least)' }), false);

  // Non-papillary invasive / pure carcinomas without pT2: t1Extent visible
  assert.equal(isVisible(field('t1Extent'), { ...base, neoplasm: 'Invasive urothelial carcinoma, non-papillary' }), true);
  assert.equal(isVisible(field('t1Extent'), { ...base, neoplasm: 'Pure squamous cell carcinoma' }), true);
  assert.equal(isVisible(field('t1Extent'), { ...base, neoplasm: 'Pure squamous cell carcinoma', invasion: 'Muscularis propria invasion (pT2 at least)' }), false);

  // CIS only: IHC visible, carcinoma-only fields hidden
  const cisOnly = { ...base, neoplasm: 'Urothelial carcinoma in situ' };
  assert.equal(isVisible(field('ihcUrothelial'), cisOnly), true);
  assert.equal(isVisible(field('tumourNecrosis'), cisOnly), false);
  assert.equal(isVisible(field('growthFeatures'), cisOnly), false);
});

test('validate() Checks panel: repeat TURBT warning, aggressive subtypes, pure SCC and CIS/IHC discordance', () => {
  // 1. High-grade or pT1 without muscularis propria -> warn
  const hgNoMp = run(one({ ...TUMOUR, neoplasm: HG, muscularisPropria: 'Not represented' }));
  assert.ok(hgNoMp.issues.some((i) => i.level === 'warn' && i.field === 'muscularisPropria' && /repeat TURBT/i.test(i.message)));
  assert.ok(!hgNoMp.report.includes('repeat TURBT'), 'Checks guidance must never leak into report prose');

  const lgT1NoMp = run(one({ ...TUMOUR, neoplasm: LG, invasion: 'Lamina propria invasion (pT1)', muscularisPropria: 'Not represented' }));
  assert.ok(lgT1NoMp.issues.some((i) => i.level === 'warn' && i.field === 'muscularisPropria'));

  // Low grade pTa without MP does not trigger the high-grade/pT1 repeat TURBT warning
  const lgTaNoMp = run(one({ ...TUMOUR, neoplasm: LG, muscularisPropria: 'Not represented' }));
  assert.equal(lgTaNoMp.issues.length, 0);

  // pT2 overrides Not represented -> no missing MP warning
  const hgT2 = run(one({ ...TUMOUR, neoplasm: HG, invasion: 'Muscularis propria invasion (pT2 at least)', muscularisPropria: 'Not represented' }));
  assert.ok(!hgT2.issues.some((i) => i.field === 'muscularisPropria'));

  // 2. Aggressive subtypes and pure small cell NEC -> info
  for (const sub of ['Micropapillary', 'Plasmacytoid', 'Sarcomatoid', 'Nested', 'Small cell']) {
    const r = run(one({ ...TUMOUR, neoplasm: HG, variant: [sub] }));
    assert.ok(r.issues.some((i) => i.level === 'info' && i.field === 'variant' && i.message.includes(sub)), `${sub} info`);
  }
  const sqOnly = run(one({ ...TUMOUR, neoplasm: HG, variant: ['Squamous', 'Glandular'] }));
  assert.equal(sqOnly.issues.length, 0);

  const scnec = run(one({ ...TUMOUR, neoplasm: 'Pure small cell neuroendocrine carcinoma' }));
  assert.ok(scnec.issues.some((i) => i.level === 'info' && i.field === 'neoplasm' && /aggressive/i.test(i.message)));

  // 3. Pure SCC -> info for keratinising metaplasia / schistosomiasis / exclude urothelial origin
  const scc = run(one({ ...TUMOUR, neoplasm: 'Pure squamous cell carcinoma' }));
  assert.ok(scc.issues.some((i) => i.level === 'info' && i.field === 'neoplasm' && /schistosomiasis/i.test(i.message)));
  assert.ok(!scc.report.includes('schistosomiasis'), 'Checks guidance must never leak into report prose');

  // 4. CIS with reactive IHC pattern -> warn on IHC/morphology discordance
  const cisCk20 = run(one({
    siteType: 'Random bladder biopsies',
    neoplasm: 'Urothelial carcinoma in situ',
    ihcUrothelial: ['CK20 umbrella cells only (supports reactive)']
  }));
  assert.ok(cisCk20.issues.some((i) => i.level === 'warn' && i.field === 'ihcUrothelial' && /discordance/i.test(i.message)));

  const assocCisCd44 = run(one({
    ...TUMOUR,
    neoplasm: HG,
    cis: 'Present',
    ihcUrothelial: ['CD44 basal/diffuse (supports reactive)']
  }));
  assert.ok(assocCisCd44.issues.some((i) => i.level === 'warn' && i.field === 'ihcUrothelial' && /discordance/i.test(i.message)));

  // Concordant CIS IHC or benign reactive atypia with reactive IHC -> no discordance warning
  const cisConcordant = run(one({
    siteType: 'Random bladder biopsies',
    neoplasm: 'Urothelial carcinoma in situ',
    ihcUrothelial: ['CK20 diffuse full-thickness (supports CIS)', 'p53 aberrant overexpression']
  }));
  assert.equal(cisConcordant.issues.length, 0);

  const benignReactive = run(one({
    siteType: 'Random bladder biopsies',
    neoplasm: 'None',
    urothelium: 'Reactive atypia',
    ihcUrothelial: ['CK20 umbrella cells only (supports reactive)', 'CD44 basal/diffuse (supports reactive)']
  }));
  assert.equal(benignReactive.issues.length, 0);
});

test('legacy saved case_json payload without new fields loads, generates and validates cleanly', () => {
  const legacy = {
    schemaId: 'turbt',
    options: { includeHeader: false, macro: true },
    parts: [
      {
        label: 'A',
        values: {
          specimenName: '',
          siteType: 'Bladder tumour, TURBT',
          site: 'posterior wall',
          fragments: 'multiple',
          appearance: 'Tan friable chips',
          aggregateSize: '2 x 1.5 x 0.4',
          aggregateWeight: '2',
          blocks: '1',
          urothelium: 'Normal',
          neoplasm: HG,
          cis: 'Absent',
          invasion: 'Lamina propria invasion (pT1)',
          muscularisPropria: 'Present and uninvolved',
          variant: [],
          lvi: 'Absent',
          cystitis: 'None',
          squamousMetaplasia: 'Absent',
          nephrogenicAdenoma: 'Absent',
          additionalNotes: ''
        }
      }
    ]
  };
  const r = run(legacy);
  assert.ok(!r.report.includes('undefined'));
  assert.equal(r.diagnosis, 'URINARY BLADDER, posterior wall tumour, TURBT - HIGH GRADE PAPILLARY UROTHELIAL CARCINOMA with LAMINA PROPRIA INVASION (pT1); muscularis propria present and uninvolved');
  assert.equal(r.issues.length, 0);
});

