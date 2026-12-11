// Phase 4b item 18: dental / jaw cyst enucleation template. Wording is deliberate; update the strings only on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
import * as gen from '../generators/jawcyst.js';
import { sizePhrase, regionPhrase, toothPhrase, siteWord } from '../generators/jawcyst.js';
import { schemaSync } from './_schema.js';

const schema = schemaSync('jaw_cyst');
const run = (c) => generate(schema, gen, c);
const example = () => ({ ...JSON.parse(JSON.stringify(schema.example)), schemaId: schema.id });
const one = (values, options = {}) => {
  const c = createCase(schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  Object.assign(c.options, options);
  return c;
};

const RADICULAR_MICRO = 'Sections show a cyst lined by non-keratinised stratified squamous epithelium of variable thickness with arcading, supported by a fibrous wall containing a moderate chronic inflammatory infiltrate, cholesterol clefts and foamy macrophages. Rushton bodies are seen within the lining. The findings are those of a radicular cyst. There is no evidence of dysplasia or malignancy.';

test('metadata: benign head and neck resection with search aliases and complete defaults', () => {
  assert.equal(schema.id, 'jaw_cyst');
  assert.equal(schema.generator, 'jawcyst');
  assert.equal(schema.kind, 'benign resection');
  assert.equal(schema.system, 'Head and neck');
  assert.equal(schema.name, 'Dental / jaw cyst');
  assert.equal(schema.label, 'Jaw cyst');
  assert.equal(schema.organ, 'MANDIBLE');
  assert.equal(schema.rank, 41);
  assert.equal(schema.shortName, 'Jaw · cyst enucleation');
  assert.ok(schema.shortName.includes(' · '));
  assert.ok(schema.aliases.length >= 6);
  for (const a of ['dental cyst', 'jaw cyst', 'radicular cyst', 'periapical', 'dentigerous', 'odontogenic keratocyst', 'OKC', 'keratocyst', 'odontogenic', 'ameloblastoma', 'tooth', 'apicectomy', 'enucleation', 'periapical granuloma']) assert.ok(schema.aliases.includes(a), a);
  assert.equal(schema.maxParts, 3);
  assert.equal(schema.defaultParts, 1);
  assert.equal(schema.version, '2026.09');
  assert.deepEqual(Object.keys(schema).slice(0, 13), ['id', 'version', 'name', 'shortName', 'label', 'organ', 'system', 'kind', 'rank', 'aliases', 'match', 'macroExtract', 'specimenNoun']);
  for (const f of schema.fields) assert.ok('default' in f, `${f.id} has a default`);
  const ids = new Set(schema.fields.map((f) => f.id));
  for (const p of schema.example.parts) for (const k of Object.keys(p.values)) assert.ok(ids.has(k), `example key ${k} is a field`);
  for (const id of ids) assert.ok(id in schema.example.parts[0].values, `example sets ${id}`);
  assert.ok(schema.options.some((o) => o.id === 'includeHeader'));
  assert.ok(schema.options.some((o) => o.id === 'macro' && o.default === true));
  const macroFields = schema.fields.filter((f) => f.group === 'Macroscopy').map((f) => f.id);
  assert.deepEqual(macroFields, ['fragments', 'aggregateSize', 'wallThickness', 'contents', 'toothIncluded', 'toothPart', 'blocks']);
  assert.equal(schema.fields[0].id, 'specimenName');
  assert.equal(schema.fields[schema.fields.length - 1].id, 'additionalNotes');
  assert.deepEqual(schema.fields.find((f) => f.id === 'site').options, ['Mandible', 'Maxilla']);
  assert.equal(schema.fields.find((f) => f.id === 'cystType').options.length, 12);
  assert.equal(schema.fields.find((f) => f.id === 'tumourSubtype').options.length, 5);
  assert.deepEqual(schema.fields.find((f) => f.id === 'satelliteCysts').showIf, { field: 'cystType', is: 'Odontogenic keratocyst' });
  assert.deepEqual(schema.fields.find((f) => f.id === 'buddingBasal').showIf, { field: 'cystType', is: 'Odontogenic keratocyst' });
  assert.deepEqual(schema.fields.find((f) => f.id === 'okcFeatures').showIf, { field: 'cystType', is: 'Odontogenic keratocyst' });
  assert.equal(schema.fields.find((f) => f.id === 'tumourSubtype').showIf.field, 'cystType');
  assert.equal(schema.snippets.length, 3);
});

test('helpers: size, region, tooth and site phrases', () => {
  assert.equal(sizePhrase('1.5x1x0.3'), '1.5 x 1 x 0.3 cm');
  assert.equal(sizePhrase('2 X 1 × 0.5 cm'), '2 x 1 x 0.5 cm');
  assert.equal(sizePhrase(''), '');
  assert.equal(regionPhrase({ specimenName: 'left posterior mandible, 36 region' }), 'left posterior, 36 region');
  assert.equal(regionPhrase({ specimenName: 'left posterior' }), 'left posterior');
  assert.equal(regionPhrase({ specimenName: 'anterior maxilla.' }), 'anterior');
  assert.equal(regionPhrase({ specimenName: '' }), '');
  assert.equal(toothPhrase({ toothNumber: '36' }), '36 region');
  assert.equal(toothPhrase({ toothNumber: '11 region' }), '11 region');
  assert.equal(toothPhrase({ toothNumber: '' }), '');
  assert.equal(siteWord({ site: 'Maxilla' }), 'Maxilla');
  assert.equal(siteWord({ site: '' }), 'Mandible');
});

test('example: radicular cyst, left posterior mandible, enucleation with tooth root — house diagnosis line', () => {
  const r = run(example());
  assert.equal(r.specimens, 'Mandible, left posterior, 36 region, enucleation');
  assert.equal(r.macro, 'Received in formalin are multiple fragments of cyst wall measuring 1.5 x 1 x 0.3 cm in aggregate, together with a tooth root. All soft tissue embedded in 1 block; the tooth is not processed.');
  assert.equal(r.blockKey, '(1) Cyst wall, all embedded. Tooth retained, not processed.');
  assert.equal(r.microscopy, RADICULAR_MICRO);
  assert.equal(r.diagnosis, 'MANDIBLE, left posterior, enucleation - RADICULAR CYST');
  assert.equal(r.comment, '');
  assert.ok(!r.report.includes('(A)'));
  assert.ok(!r.report.includes('undefined'));
});

test('macro and block key print with (1)…(2) numbering and disappear when options.macro is false', () => {
  const on = run(one({ blocks: '2', toothIncluded: false, fragments: '3', aggregateSize: '2 x 1.5 x 0.4', wallThickness: '0.2', contents: ['Clear / straw fluid', 'Cheesy keratin'] }));
  assert.equal(on.macro, 'Received in formalin are 3 fragments of cyst wall measuring 2 x 1.5 x 0.4 cm in aggregate. The cyst wall measures up to 0.2 cm in thickness. The cyst contains clear straw-coloured fluid and cheesy keratinous material. All embedded in 2 blocks.');
  assert.equal(on.blockKey, '(1-2) Cyst wall, all embedded.');
  const single = run(one({ fragments: '1', aggregateSize: '1.2 x 0.8 x 0.3', toothIncluded: true, toothPart: 'Apex', contents: ['Purulent'] }));
  assert.equal(single.macro, 'Received in formalin is a single fragment of cyst wall measuring 1.2 x 0.8 x 0.3 cm, together with a root apex. The cyst contains purulent material. All soft tissue embedded in 1 block; the tooth is not processed.');
  const off = run(one({}, { macro: false }));
  assert.equal(off.macro, '');
  assert.equal(off.blockKey, '');
  assert.ok(!off.report.includes('Received in formalin'));
  assert.ok(!off.report.includes('(1)'));
  assert.ok(off.report.startsWith('Mandible, enucleation\n\nSections show'));
});

test('headers option labels the macro and block key blocks', () => {
  const r = run(one({}, { includeHeader: true }));
  assert.ok(r.report.includes('MACROSCOPIC DESCRIPTION:\nReceived in formalin are multiple fragments of cyst wall'));
  assert.ok(r.report.includes('BLOCK KEY:\n(1) Cyst wall, all embedded.'));
});

test('two-part case keeps (A)/(B) prefixes on every block', () => {
  const c = createCase(schema, 2);
  c.parts[0].values = { ...c.parts[0].values, specimenName: 'left posterior', toothNumber: '36' };
  c.parts[1].values = { ...c.parts[1].values, specimenName: 'anterior', site: 'Maxilla', procedure: 'Apicectomy', toothNumber: '11', cystType: 'Residual cyst', blocks: '2' };
  const r = run(c);
  assert.equal(r.specimens, '(A) Mandible, left posterior, 36 region, enucleation\n(B) Maxilla, anterior, 11 region, apicectomy');
  assert.ok(r.macro.startsWith('(A) Received in formalin'));
  assert.ok(r.macro.includes('\n\n(B) Received in formalin'));
  assert.equal(r.blockKey, '(A) (1) Cyst wall, all embedded.\n(B) (1-2) Cyst wall, all embedded.');
  assert.ok(r.microscopy.startsWith('(A) Sections show'));
  assert.ok(r.microscopy.includes('\n\n(B) Sections show'));
  assert.equal(r.diagnosis, '(A) MANDIBLE, left posterior, enucleation - RADICULAR CYST\n(B) MAXILLA, anterior, apicectomy - RESIDUAL CYST');
  for (const block of [r.specimens, r.macro, r.blockKey, r.microscopy, r.diagnosis]) assert.ok(block.includes('(A)') && block.includes('(B)'));
});

test('each cyst type yields the right capitalised diagnosis', () => {
  const dx = (cystType, extra = {}) => run(one({ specimenName: 'left posterior', cystType, ...extra })).diagnosis;
  const H = 'MANDIBLE, left posterior, enucleation - ';
  assert.equal(dx('Radicular (periapical) cyst'), `${H}RADICULAR CYST`);
  assert.equal(dx('Residual cyst'), `${H}RESIDUAL CYST`);
  assert.equal(dx('Dentigerous cyst'), `${H}DENTIGEROUS CYST`);
  assert.equal(dx('Odontogenic keratocyst'), `${H}ODONTOGENIC KERATOCYST`);
  assert.equal(dx('Odontogenic keratocyst', { satelliteCysts: true }), `${H}ODONTOGENIC KERATOCYST; satellite cysts present`);
  assert.equal(dx('Lateral periodontal cyst'), `${H}LATERAL PERIODONTAL CYST`);
  assert.equal(dx('Botryoid odontogenic cyst'), `${H}BOTRYOID ODONTOGENIC CYST`);
  assert.equal(dx('Glandular odontogenic cyst'), `${H}GLANDULAR ODONTOGENIC CYST`);
  assert.equal(dx('Nasopalatine duct cyst', { site: 'Maxilla', specimenName: 'anterior' }), `MAXILLA, anterior, enucleation - NASOPALATINE DUCT CYST`);
  assert.equal(dx('Periapical granuloma (no lining)', { procedure: 'Apicectomy' }), 'MANDIBLE, left posterior, apicectomy - PERIAPICAL GRANULOMA; no epithelial lining identified');
  assert.equal(dx('Radicular (periapical) cyst', { inflammation: 'Severe', procedure: 'Extraction with cyst' }), `MANDIBLE, left posterior, extraction with cyst - RADICULAR CYST; heavily inflamed`);
});

test('lining description follows the cyst type', () => {
  const micro = (cystType, extra = {}) => run(one({ cystType, ...extra })).microscopy;
  const clean = { inflammation: 'None', cholesterolClefts: false, rushtonBodies: false, foamyMacrophages: false };
  assert.equal(micro('Radicular (periapical) cyst', clean), 'Sections show a cyst lined by non-keratinised stratified squamous epithelium of variable thickness with arcading, supported by a fibrous wall. The findings are those of a radicular cyst. There is no evidence of dysplasia or malignancy.');
  assert.equal(micro('Dentigerous cyst', clean), 'Sections show a cyst lined by thin, regular non-keratinised epithelium two to four cells thick resembling reduced enamel epithelium, supported by a fibrous wall. The findings are those of a dentigerous cyst. There is no evidence of dysplasia or malignancy.');
  assert.equal(micro('Odontogenic keratocyst', { ...clean, satelliteCysts: true, buddingBasal: true }), 'Sections show a cyst lined by parakeratinised stratified squamous epithelium of uniform thickness, five to eight cells thick, with a corrugated surface and a palisaded, hyperchromatic basal layer, supported by a fibrous wall. Satellite (daughter) cysts are present within the wall. Budding of the basal layer into the wall is seen. The findings are those of an odontogenic keratocyst. There is no evidence of dysplasia or malignancy.');
  // OKC-only findings are ignored for other cyst types even if the hidden checkboxes remain ticked
  assert.ok(!micro('Radicular (periapical) cyst', { ...clean, satelliteCysts: true, buddingBasal: true }).includes('Satellite'));
  assert.ok(micro('Residual cyst', clean).includes('The findings are those of a residual (radicular) cyst.'));
  assert.ok(micro('Lateral periodontal cyst', clean).includes('one to three cells thick with focal plaque-like thickenings of clear cells, supported by a fibrous wall. The findings are those of a lateral periodontal cyst.'));
  assert.ok(micro('Botryoid odontogenic cyst', clean).includes('arranged as multiple cystic spaces, supported by a fibrous wall. The findings are those of a botryoid odontogenic cyst.'));
  assert.ok(micro('Glandular odontogenic cyst', clean).includes('eosinophilic cuboidal to columnar cells, intraepithelial microcysts, mucous cells and epithelial whorls, supported by a fibrous wall. The findings are those of a glandular odontogenic cyst.'));
  assert.ok(micro('Nasopalatine duct cyst', clean).includes('ciliated respiratory-type epithelium, supported by a fibrous wall. Neurovascular bundles are present within the wall. The findings are those of a nasopalatine duct cyst.'));
  assert.equal(micro('Periapical granuloma (no lining)', { ...clean, cholesterolClefts: true, foamyMacrophages: true }), 'Sections show inflamed granulation tissue and fibrous tissue containing a dense mixed chronic inflammatory infiltrate rich in plasma cells and lymphocytes, with cholesterol clefts and foamy macrophages. No epithelial lining is identified. The findings are those of a periapical granuloma. There is no evidence of malignancy.');
});

test('inflammation grade and wall findings are listed in one clause; Rushton bodies get their own sentence', () => {
  const m = (extra) => run(one({ inflammation: 'None', cholesterolClefts: false, rushtonBodies: false, foamyMacrophages: false, ...extra })).microscopy;
  assert.ok(m({ inflammation: 'Mild' }).includes('supported by a fibrous wall containing a mild chronic inflammatory infiltrate. The findings'));
  assert.ok(m({ inflammation: 'Severe', cholesterolClefts: true }).includes('containing a dense mixed inflammatory infiltrate and cholesterol clefts. The findings'));
  assert.ok(m({ foamyMacrophages: true }).includes('supported by a fibrous wall containing foamy macrophages. The findings'));
  assert.ok(m({ rushtonBodies: true }).includes('supported by a fibrous wall. Rushton bodies are seen within the lining. The findings'));
});

test('OKC and glandular odontogenic cyst auto-tick their recurrence comments', () => {
  const okc = run(one({ cystType: 'Odontogenic keratocyst' }));
  assert.equal(okc.comment, 'Odontogenic keratocysts have a recurrence risk and clinical and radiological follow-up is advised; if multiple, evaluation for Gorlin syndrome may be considered.');
  const goc = run(one({ cystType: 'Glandular odontogenic cyst' }));
  assert.ok(goc.comment.startsWith('Glandular odontogenic cysts have a significant recurrence rate'));
  assert.ok(goc.comment.includes('follow-up is advised.'));
  assert.equal(run(one({ cystType: 'Dentigerous cyst' })).comment, '');
});

test('odontogenic tumour options give a short diagnosis line and the QMH head and neck template comment', () => {
  const t = (tumourSubtype) => run(one({ specimenName: 'left posterior', cystType: 'Odontogenic tumour – see comment', tumourSubtype }));
  const uni = t('Unicystic ameloblastoma');
  assert.equal(uni.diagnosis, 'MANDIBLE, left posterior, enucleation - UNICYSTIC AMELOBLASTOMA; see comment');
  assert.ok(uni.microscopy.startsWith('Sections show a cyst lined by odontogenic epithelium with a palisaded columnar basal layer showing reverse nuclear polarity'));
  assert.ok(uni.microscopy.endsWith('The features are those of a unicystic ameloblastoma; see comment.'));
  assert.ok(!uni.microscopy.includes('no evidence of'));
  assert.equal(uni.comment, 'An odontogenic tumour is identified. This benign cyst template does not classify or stage the lesion; the QMH head and neck template should be used for the final report, and correlation with the radiological extent of the lesion is recommended.');
  assert.equal(t('Conventional ameloblastoma').diagnosis, 'MANDIBLE, left posterior, enucleation - AMELOBLASTOMA, CONVENTIONAL; see comment');
  assert.ok(t('Conventional ameloblastoma').microscopy.includes('The features are those of a conventional ameloblastoma; see comment.'));
  assert.equal(t('Odontoma').diagnosis, 'MANDIBLE, left posterior, enucleation - ODONTOMA; see comment');
  assert.ok(t('Odontoma').microscopy.includes('dentine, enamel matrix, cementum and pulpal tissue'));
  assert.equal(t('Other').diagnosis, 'MANDIBLE, left posterior, enucleation - ODONTOGENIC TUMOUR; see comment');
  assert.equal(t('Other').microscopy, 'Sections show an odontogenic tumour; see comment.');
  const c = createCase(schema, 2);
  c.parts[1].values.cystType = 'Odontogenic tumour – see comment';
  assert.ok(run(c).comment.includes('is identified (part B).'));
});

test('blank size, wall, tooth and region fields produce no dangling text', () => {
  const r = run(one({ specimenName: '', toothNumber: '', fragments: '', aggregateSize: '', wallThickness: '', contents: [], toothIncluded: false }));
  assert.equal(r.specimens, 'Mandible, enucleation');
  assert.equal(r.macro, 'Received in formalin are multiple fragments of cyst wall. All embedded in 1 block.');
  assert.equal(r.blockKey, '(1) Cyst wall, all embedded.');
  assert.equal(r.diagnosis, 'MANDIBLE, enucleation - RADICULAR CYST');
  assert.ok(!r.report.includes('undefined'));
  assert.ok(!r.report.includes('__'));
  assert.ok(!r.report.includes('measuring  '));
  assert.ok(!/\bcm\b/.test(r.macro));
  const region = run(one({ specimenName: 'left posterior mandible, 36 region', toothNumber: '' }));
  assert.equal(region.specimens, 'Mandible, left posterior, 36 region, enucleation');
  assert.equal(region.diagnosis, 'MANDIBLE, left posterior, 36 region, enucleation - RADICULAR CYST');
  const wallOnly = run(one({ aggregateSize: '', wallThickness: '0.3', toothIncluded: true, toothPart: 'Whole tooth' }));
  assert.ok(wallOnly.macro.startsWith('Received in formalin are multiple fragments of cyst wall, together with a tooth. The cyst wall measures up to 0.3 cm in thickness.'));
});

test('additional notes are appended to the microscopy', () => {
  const r = run(one({ additionalNotes: 'Fragments of vital lamellar bone are included.' }));
  assert.ok(r.microscopy.endsWith('There is no evidence of dysplasia or malignancy. Fragments of vital lamellar bone are included.'));
});

test('WHO 5th odontogenic cysts: orthokeratinised odontogenic cyst and calcifying odontogenic cyst', () => {
  const clean = { specimenName: 'left posterior', inflammation: 'None', cholesterolClefts: false, rushtonBodies: false, foamyMacrophages: false };

  const ooc = run(one({ ...clean, cystType: 'Orthokeratinised odontogenic cyst' }));
  assert.equal(ooc.diagnosis, 'MANDIBLE, left posterior, enucleation - ORTHOKERATINISED ODONTOGENIC CYST');
  assert.equal(
    ooc.microscopy,
    'Sections show a cyst lined by orthokeratinised stratified squamous epithelium with a prominent granular cell layer and a flat, non-palisaded basal layer, supported by a fibrous wall. The findings are those of an orthokeratinised odontogenic cyst. There is no evidence of dysplasia or malignancy.'
  );
  assert.equal(ooc.comment, '');
  assert.ok(!ooc.microscopy.includes('distinct from OKC'));

  const coc = run(one({ ...clean, cystType: 'Calcifying odontogenic cyst' }));
  assert.equal(coc.diagnosis, 'MANDIBLE, left posterior, enucleation - CALCIFYING ODONTOGENIC CYST');
  assert.equal(
    coc.microscopy,
    'Sections show a cyst lined by odontogenic epithelium with a palisaded basal layer of ameloblast-like cells, stellate reticulum-like suprabasal cells, ghost cell keratinisation and dystrophic calcification, supported by a fibrous wall. The findings are those of a calcifying odontogenic cyst. There is no evidence of dysplasia or malignancy.'
  );
  assert.equal(coc.comment, '');
});

test('WHO 5th odontogenic tumour: adenomatoid odontogenic tumour', () => {
  const aot = run(one({
    site: 'Maxilla',
    specimenName: 'anterior',
    cystType: 'Odontogenic tumour – see comment',
    tumourSubtype: 'Adenomatoid odontogenic tumour'
  }));
  assert.equal(aot.diagnosis, 'MAXILLA, anterior, enucleation - ADENOMATOID ODONTOGENIC TUMOUR; see comment');
  assert.equal(
    aot.microscopy,
    'Sections show an encapsulated proliferation of whorled spindle epithelial cells forming duct-like and rosette-like structures with eosinophilic amorphous droplets. The features are those of an adenomatoid odontogenic tumour; see comment.'
  );
  assert.ok(aot.comment.includes('An odontogenic tumour is identified.'));
  assert.equal(aot.issues.length, 0);
});

test('OKC progressive okcFeatures multiselect integrates and deduplicates with legacy checkboxes', () => {
  const clean = { specimenName: 'left posterior', cystType: 'Odontogenic keratocyst', inflammation: 'None', cholesterolClefts: false, rushtonBodies: false, foamyMacrophages: false };

  const feat = run(one({
    ...clean,
    okcFeatures: [
      'Daughter (satellite) cysts in wall',
      'Basal epithelial budding',
      'Focal inflammation with loss of characteristic lining'
    ]
  }));
  assert.equal(feat.diagnosis, 'MANDIBLE, left posterior, enucleation - ODONTOGENIC KERATOCYST; satellite cysts present');
  assert.ok(feat.microscopy.includes('Satellite (daughter) cysts are present within the wall.'));
  assert.ok(feat.microscopy.includes('Budding of the basal layer into the wall is seen.'));
  assert.ok(feat.microscopy.includes('Focal inflammation is associated with loss of the characteristic parakeratinised lining.'));

  // No duplication when both legacy checkboxes and okcFeatures are selected
  const both = run(one({
    ...clean,
    satelliteCysts: true,
    buddingBasal: true,
    okcFeatures: ['Daughter (satellite) cysts in wall', 'Basal epithelial budding']
  }));
  assert.equal(both.microscopy.match(/Satellite \(daughter\) cysts/g).length, 1);
  assert.equal(both.microscopy.match(/Budding of the basal layer/g).length, 1);
  assert.equal(both.diagnosis.match(/satellite cysts present/g).length, 1);

  // OKC features ignored for other cyst types even if left populated
  const other = run(one({
    ...clean,
    cystType: 'Orthokeratinised odontogenic cyst',
    okcFeatures: ['Daughter (satellite) cysts in wall', 'Focal inflammation with loss of characteristic lining']
  }));
  assert.ok(!other.microscopy.includes('Satellite'));
  assert.ok(!other.microscopy.includes('loss of the characteristic'));
  assert.ok(!other.diagnosis.includes('satellite cysts present'));
});

test('unicystic ameloblastoma progressive subtypes render crisp microscopy and diagnosis qualifiers', () => {
  const uni = (unicysticType) => run(one({
    specimenName: 'left posterior',
    cystType: 'Odontogenic tumour – see comment',
    tumourSubtype: 'Unicystic ameloblastoma',
    unicysticType
  }));

  const ns = uni('Not specified');
  assert.equal(ns.diagnosis, 'MANDIBLE, left posterior, enucleation - UNICYSTIC AMELOBLASTOMA; see comment');
  assert.ok(ns.microscopy.endsWith('The features are those of a unicystic ameloblastoma; see comment.'));

  const lum = uni('Luminal');
  assert.equal(lum.diagnosis, 'MANDIBLE, left posterior, enucleation - UNICYSTIC AMELOBLASTOMA, luminal type; see comment');
  assert.ok(lum.microscopy.includes('confined to the luminal surface of the cyst without intraluminal proliferation or wall invasion.'));
  assert.ok(lum.microscopy.endsWith('The features are those of a unicystic ameloblastoma (luminal type); see comment.'));

  const intra = uni('Intraluminal');
  assert.equal(intra.diagnosis, 'MANDIBLE, left posterior, enucleation - UNICYSTIC AMELOBLASTOMA, intraluminal type; see comment');
  assert.ok(intra.microscopy.includes('projects into the cyst lumen in an intraluminal growth pattern, without invasion of the fibrous wall.'));
  assert.ok(intra.microscopy.endsWith('The features are those of a unicystic ameloblastoma (intraluminal type); see comment.'));

  const mural = uni('Mural (wall invasion)');
  assert.equal(mural.diagnosis, 'MANDIBLE, left posterior, enucleation - UNICYSTIC AMELOBLASTOMA, mural type; see comment');
  assert.ok(mural.microscopy.includes('Infiltrating islands and strands of ameloblastomatous epithelium invade the fibrous cyst wall (mural invasion).'));
  assert.ok(mural.microscopy.endsWith('The features are those of a unicystic ameloblastoma (mural type); see comment.'));
  assert.ok(!mural.microscopy.includes('higher risk of local recurrence'));
});

test('conventional ameloblastoma progressive growth patterns render cleanly', () => {
  const conv = (ameloPattern) => run(one({
    specimenName: 'left posterior',
    cystType: 'Odontogenic tumour – see comment',
    tumourSubtype: 'Conventional ameloblastoma',
    ameloPattern
  }));

  const none = conv([]);
  assert.equal(none.diagnosis, 'MANDIBLE, left posterior, enucleation - AMELOBLASTOMA, CONVENTIONAL; see comment');
  assert.ok(!none.microscopy.includes('growth pattern'));

  const single = conv(['Follicular']);
  assert.equal(single.diagnosis, 'MANDIBLE, left posterior, enucleation - AMELOBLASTOMA, CONVENTIONAL, follicular pattern; see comment');
  assert.ok(single.microscopy.includes('The tumour shows a follicular growth pattern.'));

  const vowel = conv(['Acanthomatous']);
  assert.equal(vowel.diagnosis, 'MANDIBLE, left posterior, enucleation - AMELOBLASTOMA, CONVENTIONAL, acanthomatous pattern; see comment');
  assert.ok(vowel.microscopy.includes('The tumour shows an acanthomatous growth pattern.'));

  const multi = conv(['Follicular', 'Plexiform', 'Granular cell']);
  assert.equal(multi.diagnosis, 'MANDIBLE, left posterior, enucleation - AMELOBLASTOMA, CONVENTIONAL, follicular, plexiform and granular cell patterns; see comment');
  assert.ok(multi.microscopy.includes('The tumour shows follicular, plexiform and granular cell growth patterns.'));

  const rare = conv(['Basaloid', 'Desmoplastic']);
  assert.equal(rare.diagnosis, 'MANDIBLE, left posterior, enucleation - AMELOBLASTOMA, CONVENTIONAL, basaloid and desmoplastic patterns; see comment');
  assert.ok(rare.microscopy.includes('The tumour shows basaloid and desmoplastic growth patterns.'));
});

test('validate() Checks panel rules: OKC recurrence/Gorlin info, mural unicystic warn, conventional ameloblastoma info', () => {
  assert.equal(typeof gen.validate, 'function');
  assert.equal(gen.default.validate, gen.validate);

  // OKC without daughter cysts or basal budding -> no check
  const plainOkc = run(one({ cystType: 'Odontogenic keratocyst' }));
  assert.equal(plainOkc.issues.length, 0);

  // OKC with only focal inflammation loss -> no recurrence/Gorlin check
  const inflamOnlyOkc = run(one({
    cystType: 'Odontogenic keratocyst',
    okcFeatures: ['Focal inflammation with loss of characteristic lining']
  }));
  assert.equal(inflamOnlyOkc.issues.length, 0);

  // OKC with daughter cysts via okcFeatures -> info check
  const okcDaughter = run(one({
    cystType: 'Odontogenic keratocyst',
    okcFeatures: ['Daughter (satellite) cysts in wall']
  }));
  assert.equal(okcDaughter.issues.length, 1);
  assert.equal(okcDaughter.issues[0].level, 'info');
  assert.match(okcDaughter.issues[0].message, /local recurrence risk/i);
  assert.match(okcDaughter.issues[0].message, /Gorlin-Goltz/i);
  assert.ok(!okcDaughter.microscopy.includes('Gorlin-Goltz'));

  // OKC with legacy buddingBasal checkbox -> same info check
  const okcBudding = run(one({ cystType: 'Odontogenic keratocyst', buddingBasal: true }));
  assert.equal(okcBudding.issues.length, 1);
  assert.equal(okcBudding.issues[0].level, 'info');

  // Non-OKC with stray OKC checkboxes -> no check
  const radWithStray = run(one({ cystType: 'Radicular (periapical) cyst', satelliteCysts: true, buddingBasal: true }));
  assert.equal(radWithStray.issues.length, 0);

  // Unicystic ameloblastoma: Mural -> warn; Luminal / Intraluminal / Not specified -> none
  const mural = run(one({
    cystType: 'Odontogenic tumour – see comment',
    tumourSubtype: 'Unicystic ameloblastoma',
    unicysticType: 'Mural (wall invasion)'
  }));
  assert.equal(mural.issues.length, 1);
  assert.equal(mural.issues[0].level, 'warn');
  assert.equal(mural.issues[0].field, 'unicysticType');
  assert.match(mural.issues[0].message, /conventional ameloblastoma/i);
  assert.match(mural.issues[0].message, /enucleation alone/i);

  for (const sub of ['Not specified', 'Luminal', 'Intraluminal']) {
    const r = run(one({
      cystType: 'Odontogenic tumour – see comment',
      tumourSubtype: 'Unicystic ameloblastoma',
      unicysticType: sub
    }));
    assert.equal(r.issues.length, 0, `no check for unicysticType=${sub}`);
  }

  // Conventional ameloblastoma -> info check
  const conv = run(one({
    cystType: 'Odontogenic tumour – see comment',
    tumourSubtype: 'Conventional ameloblastoma'
  }));
  assert.equal(conv.issues.length, 1);
  assert.equal(conv.issues[0].level, 'info');
  assert.equal(conv.issues[0].field, 'tumourSubtype');
  assert.match(conv.issues[0].message, /curettage alone/i);
  assert.match(conv.issues[0].message, /margin/i);
  assert.ok(!conv.microscopy.includes('curettage alone'));

  // Odontoma -> no check
  const odontoma = run(one({
    cystType: 'Odontogenic tumour – see comment',
    tumourSubtype: 'Odontoma'
  }));
  assert.equal(odontoma.issues.length, 0);
});

test('progressive-disclosure visibility rules for okcFeatures, unicysticType and ameloPattern', () => {
  const field = (id) => schema.fields.find((f) => f.id === id);
  const okcF = field('okcFeatures');
  const uniF = field('unicysticType');
  const ameloF = field('ameloPattern');

  assert.equal(isVisible(okcF, { cystType: 'Odontogenic keratocyst' }), true);
  assert.equal(isVisible(okcF, { cystType: 'Orthokeratinised odontogenic cyst' }), false);
  assert.equal(isVisible(okcF, { cystType: 'Radicular (periapical) cyst' }), false);

  assert.equal(isVisible(uniF, { cystType: 'Odontogenic tumour – see comment', tumourSubtype: 'Unicystic ameloblastoma' }), true);
  assert.equal(isVisible(uniF, { cystType: 'Odontogenic tumour – see comment', tumourSubtype: 'Conventional ameloblastoma' }), false);
  assert.equal(isVisible(uniF, { cystType: 'Radicular (periapical) cyst', tumourSubtype: 'Unicystic ameloblastoma' }), false);

  assert.equal(isVisible(ameloF, { cystType: 'Odontogenic tumour – see comment', tumourSubtype: 'Conventional ameloblastoma' }), true);
  assert.equal(isVisible(ameloF, { cystType: 'Odontogenic tumour – see comment', tumourSubtype: 'Unicystic ameloblastoma' }), false);
  assert.equal(isVisible(ameloF, { cystType: 'Odontogenic tumour – see comment', tumourSubtype: 'Adenomatoid odontogenic tumour' }), false);
  assert.equal(isVisible(ameloF, { cystType: 'Dentigerous cyst', tumourSubtype: 'Conventional ameloblastoma' }), false);
});

test('legacy backward compatibility: saved case_json lacking new progressive fields generates and validates cleanly', () => {
  const legacyCase = {
    schemaId: 'jaw_cyst',
    caseTitle: '',
    options: { includeHeader: false, macro: true },
    parts: [
      {
        label: 'A',
        values: {
          specimenName: 'left posterior',
          site: 'Mandible',
          toothNumber: '36',
          procedure: 'Enucleation',
          fragments: 'multiple',
          aggregateSize: '1.5 x 1 x 0.3',
          wallThickness: '',
          contents: [],
          toothIncluded: true,
          toothPart: 'Root',
          blocks: '1',
          cystType: 'Radicular (periapical) cyst',
          tumourSubtype: 'Unicystic ameloblastoma',
          inflammation: 'Moderate',
          cholesterolClefts: true,
          rushtonBodies: true,
          foamyMacrophages: true,
          satelliteCysts: false,
          buddingBasal: false,
          additionalNotes: ''
        }
      }
    ]
  };
  const r = run(legacyCase);
  assert.equal(r.microscopy, RADICULAR_MICRO);
  assert.equal(r.diagnosis, 'MANDIBLE, left posterior, enucleation - RADICULAR CYST');
  assert.equal(r.issues.length, 0);
  assert.ok(!r.report.includes('undefined'));

  const legacyUni = JSON.parse(JSON.stringify(legacyCase));
  legacyUni.parts[0].values.cystType = 'Odontogenic tumour – see comment';
  const ru = run(legacyUni);
  assert.equal(ru.diagnosis, 'MANDIBLE, left posterior, enucleation - UNICYSTIC AMELOBLASTOMA; see comment');
  assert.equal(ru.issues.length, 0);

  const legacyOkc = JSON.parse(JSON.stringify(legacyCase));
  legacyOkc.parts[0].values.cystType = 'Odontogenic keratocyst';
  legacyOkc.parts[0].values.satelliteCysts = true;
  const ro = run(legacyOkc);
  assert.equal(ro.diagnosis, 'MANDIBLE, left posterior, enucleation - ODONTOGENIC KERATOCYST; satellite cysts present');
  assert.equal(ro.issues.length, 1);
  assert.equal(ro.issues[0].level, 'info');
});
