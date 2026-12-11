// Phase 4b: skin lesion excision with margins (BCC / keratoacanthoma / benign lesions). Wording is deliberate; update the strings only on purpose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCase, generate, isVisible } from '../src/engine.js';
import * as gen from '../generators/skinexcision.js';
import { sizePhrase, mmPhrase, closestMargin, marginBlock, marginClause } from '../generators/skinexcision.js';
import { schemaSync } from './_schema.js';

const schema = schemaSync('skin_excision');
const run = (c) => generate(schema, gen, c);
const example = () => ({ ...JSON.parse(JSON.stringify(schema.example)), schemaId: schema.id });
const one = (values, options = {}) => {
  const c = createCase(schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...values };
  Object.assign(c.options, options);
  return c;
};
const MARGINS = { marginScheme: gen.SCHEME_ANATOMICAL, marginSuperior: '1.5', marginInferior: '2.5', marginLateral: '3.5', marginMedial: '6', marginDeep: '2.5' };
const MARGIN_LINES = '- Superior: 1.5 mm\n- Inferior: 2.5 mm\n- Lateral: 3.5 mm\n- Medial: 6 mm\n- Deep: 2.5 mm';
const BCC_PARA = 'Sections show a piece of hair bearing skin with epidermis and dermis. A basaloid tumour is seen arising from the epidermis and infiltrating into the dermis, forming solid nodules with peripheral palisading. The cells display oval basophilic nuclei, prominent nucleoli, pink cytoplasm and indistinct cytoplasmic borders. Areas of central keratinisation are seen within the tumour. Mitoses are occasionally seen. The findings are those of nodular basal cell carcinoma, keratotic variant.';

test('metadata: skin lesion excision with search aliases and complete defaults', () => {
  assert.equal(schema.id, 'skin_excision');
  assert.equal(schema.generator, 'skinexcision');
  assert.equal(schema.kind, 'benign resection');
  assert.equal(schema.kindLabel, 'Excision / biopsy');
  assert.equal(schema.system, 'Skin');
  assert.equal(schema.name, 'Skin lesion excision');
  assert.equal(schema.label, 'Skin excision');
  assert.equal(schema.organ, 'SKIN');
  assert.equal(schema.rank, 30);
  assert.equal(schema.shortName, 'Skin · excision, incision, shave, punch, curettings');
  assert.ok(schema.shortName.includes(' · '));
  assert.ok(schema.aliases.length >= 6);
  for (const a of ['BCC', 'basal cell carcinoma', 'keratoacanthoma', 'seborrhoeic keratosis', 'naevus', 'nevus', 'dermatofibroma', 'pyogenic granuloma', 'actinic keratosis', 'SCC in situ', 'Bowen', 'margins', 'ellipse', 'orientation suture']) assert.ok(schema.aliases.includes(a), a);
  assert.equal(schema.maxParts, 6, 'Phase 43: six, as multiple shaves or curettings come in one case');
  assert.equal(schema.defaultParts, 1);
  for (const f of schema.fields) assert.ok('default' in f, `${f.id} has a default`);
  const ids = new Set(schema.fields.map((f) => f.id));
  for (const p of schema.example.parts) for (const k of Object.keys(p.values)) assert.ok(ids.has(k), `example key ${k} is a field`);
  assert.ok(schema.options.some((o) => o.id === 'includeHeader'));
  assert.ok(schema.options.some((o) => o.id === 'macro' && o.default === true));
  const macroFields = schema.fields.filter((f) => f.group === 'Macroscopy').map((f) => f.id);
  assert.deepEqual(macroFields, ['ellipseSize', 'lesionSize', 'lesionAppearance', 'orientation', 'orientationOther', 'macroMargin', 'inking', 'blocks', 'blockScheme']);
  assert.equal(schema.fields[0].id, 'specimenName');
  assert.equal(schema.fields[schema.fields.length - 1].id, 'additionalNotes');
  assert.equal(schema.fields.find((f) => f.id === 'blocks').default, '3');
  assert.equal(schema.fields.find((f) => f.id === 'blockScheme').default, 'Ellipse serially sliced and all embedded');
  // 15 to Phase 39; Phase 40 added 26 benign lesions (tests/skin_excision_benign.test.js); Phase 43 added
  // four from the retired Skin lesion form (tests/skin_excision_procedures.test.js); Phase 72 added naevus
  // lipomatosus cutaneous superficialis (tests/skin_excision_site.test.js); +3 BCC subtypes (morphoeic,
  // basosquamous, pigmented nodular).
  assert.equal(schema.fields.find((f) => f.id === 'diagnosis').options.length, 49);
  assert.equal(schema.fields.find((f) => f.id === 'involvedMargins').type, 'multiselect');
});

test('helpers: sizes, mm, closest margin, margin block and clause', () => {
  assert.equal(sizePhrase('2.5x1.2x0.6'), '2.5 x 1.2 x 0.6 cm');
  assert.equal(sizePhrase(''), '');
  assert.equal(mmPhrase('1.5'), '1.5 mm');
  assert.equal(mmPhrase('6'), '6 mm');
  assert.equal(mmPhrase('2mm'), '2 mm');
  assert.equal(mmPhrase(''), '');
  assert.deepEqual(closestMargin(MARGINS), { mm: 1.5, names: ['Superior'] });
  assert.deepEqual(closestMargin({ marginSuperior: '2', marginDeep: '2' }), { mm: 2, names: ['Superior', 'Deep'] });
  assert.equal(closestMargin({}), null);
  assert.equal(marginBlock({ ...MARGINS, completeness: 'Complete' }), `Excision is complete and the margins are as follows:\n${MARGIN_LINES}`);
  assert.equal(marginBlock({ completeness: 'Complete' }), 'Excision is complete.');
  assert.equal(marginClause({ ...MARGINS, completeness: 'Complete' }), 'completely excised (closest margin 1.5 mm, superior)');
  assert.equal(marginClause({ completeness: 'Involved – which', involvedMargins: ['Deep'] }), 'involved at the deep margin');
  assert.equal(marginClause({ completeness: 'Involved – which', involvedMargins: ['Deep', 'Lateral'] }), 'involved at the deep and lateral margins');
  assert.equal(marginClause({ completeness: 'Close < 1 mm', marginDeep: '0.5' }), 'excised but close (closest margin 0.5 mm, deep)');
});

test('example: nodular BCC, keratotic variant, left cheek, margins in the house form', () => {
  const r = run(example());
  assert.equal(r.specimens, 'Skin, left cheek nodule, excision');
  assert.equal(r.macro, "Received in formalin is an ellipse of skin measuring 2.5 x 1.2 x 0.6 cm bearing a nodule measuring 0.8 cm. A suture marks 12 o'clock, taken as superior. The lesion is 2 mm from the closest skin edge. The deep surface is inked. The ellipse is serially sliced and all embedded in 4 blocks.");
  assert.equal(r.blockKey, '(1) Tip A. (2-3) Lesion, cross-sections. (4) Tip B.');
  assert.equal(r.microscopy, `${BCC_PARA} There is no perineural invasion. Excision is complete and the margins are as follows:\n${MARGIN_LINES}`);
  assert.equal(r.diagnosis, 'SKIN, left cheek nodule, excision - NODULAR BASAL CELL CARCINOMA, keratotic variant; completely excised (closest margin 1.5 mm, superior)');
  assert.equal(r.comment, '');
  assert.ok(!r.report.includes('(A)'));
  assert.ok(!r.report.includes('undefined'));
});

test('macro and block key numbering; both disappear when options.macro is false', () => {
  assert.equal(run(one({ blocks: '3' })).blockKey, '(1) Tip A. (2) Lesion, cross-sections. (3) Tip B.');
  assert.equal(run(one({ blocks: '5' })).blockKey, '(1) Tip A. (2-4) Lesion, cross-sections. (5) Tip B.');
  assert.equal(run(one({ blocks: '2' })).blockKey, '(1-2) Lesion, cross-sections.');
  const rep = run(one({ blocks: '2', blockScheme: 'Representative sections' }));
  assert.equal(rep.blockKey, '(1-2) Lesion, representative sections.');
  assert.ok(rep.macro.endsWith('Representative sections in 2 blocks.'));
  const off = run(one({}, { macro: false }));
  assert.equal(off.macro, '');
  assert.equal(off.blockKey, '');
  assert.ok(!off.report.includes('Received in formalin'));
  assert.ok(!off.report.includes('Tip A'));
  assert.ok(off.report.startsWith('Skin, nodule, excision\n\nSections show'));
});

test('headers option labels the macro and block key blocks', () => {
  const r = run(one({}, { includeHeader: true }));
  assert.ok(r.report.includes('MACROSCOPIC DESCRIPTION:\nReceived in formalin is an ellipse of skin'));
  assert.ok(r.report.includes('BLOCK KEY:\n(1) Tip A. (2) Lesion, cross-sections. (3) Tip B.'));
});

test('two-part case keeps (A)/(B) prefixes on every block', () => {
  const c = createCase(schema, 2);
  c.parts[0].values = { ...c.parts[0].values, specimenName: 'left cheek', ...MARGINS, keratotic: true };
  c.parts[1].values = { ...c.parts[1].values, specimenName: 'right forearm', clinicalLabel: 'lesion', diagnosis: 'Seborrhoeic keratosis', lesionAppearance: 'Plaque', blocks: '2' };
  const r = run(c);
  assert.equal(r.specimens, '(A) Skin, left cheek nodule, excision\n(B) Skin, right forearm lesion, excision');
  assert.ok(r.macro.startsWith('(A) Received in formalin'));
  assert.ok(r.macro.includes('\n\n(B) Received in formalin is an ellipse of skin bearing a plaque.'));
  assert.equal(r.blockKey, '(A) (1) Tip A. (2) Lesion, cross-sections. (3) Tip B.\n(B) (1-2) Lesion, cross-sections.');
  assert.ok(r.microscopy.startsWith('(A) Sections show a piece of hair bearing skin'));
  assert.ok(r.microscopy.includes('\n\n(B) Sections show an acanthotic epidermis'));
  assert.equal(r.diagnosis, '(A) SKIN, left cheek nodule, excision - NODULAR BASAL CELL CARCINOMA, keratotic variant; completely excised (closest margin 1.5 mm, superior)\n(B) SKIN, right forearm lesion, excision - SEBORRHOEIC KERATOSIS; completely excised');
  for (const block of [r.specimens, r.macro, r.blockKey, r.microscopy, r.diagnosis]) assert.ok(block.includes('(A)') && block.includes('(B)'));
});

test('each diagnosis option yields the right capitalised diagnosis', () => {
  const dx = (diagnosis, extra = {}) => run(one({ specimenName: 'left cheek', diagnosis, ...extra })).diagnosis;
  const P = 'SKIN, left cheek nodule, excision - ';
  assert.equal(dx('Nodular basal cell carcinoma'), `${P}NODULAR BASAL CELL CARCINOMA; completely excised`);
  assert.equal(dx('Nodular basal cell carcinoma', { keratotic: true }), `${P}NODULAR BASAL CELL CARCINOMA, keratotic variant; completely excised`);
  assert.equal(dx('Superficial BCC'), `${P}SUPERFICIAL BASAL CELL CARCINOMA; completely excised`);
  assert.equal(dx('Infiltrative BCC'), `${P}INFILTRATIVE BASAL CELL CARCINOMA; completely excised`);
  assert.equal(dx('Micronodular BCC'), `${P}MICRONODULAR BASAL CELL CARCINOMA; completely excised`);
  assert.equal(dx('Keratoacanthoma'), `${P}KERATOACANTHOMA; completely excised`);
  assert.equal(dx('Seborrhoeic keratosis'), `${P}SEBORRHOEIC KERATOSIS; completely excised`);
  assert.equal(dx('Intradermal naevus'), `${P}INTRADERMAL NAEVUS; completely excised`);
  assert.equal(dx('Compound naevus'), `${P}COMPOUND NAEVUS; completely excised`);
  assert.equal(dx('Dermatofibroma'), `${P}DERMATOFIBROMA; completely excised`);
  assert.equal(dx('Pyogenic granuloma'), `${P}PYOGENIC GRANULOMA (LOBULAR CAPILLARY HAEMANGIOMA); completely excised`);
  assert.equal(dx('Actinic keratosis'), `${P}ACTINIC KERATOSIS; completely excised`);
  assert.equal(dx('Squamous cell carcinoma in situ (Bowen disease)'), `${P}SQUAMOUS CELL CARCINOMA IN SITU (BOWEN DISEASE); completely excised`);
  assert.equal(dx('Invasive SCC – see comment'), `${P}INVASIVE SQUAMOUS CELL CARCINOMA; see comment`);
  assert.equal(dx('Melanoma – see comment'), `${P}MELANOMA; see comment`);
  assert.equal(dx('Skin lesion, other'), `${P}SKIN LESION (see microscopic examination); completely excised`);
  assert.equal(dx('Benign, other'), `${P}BENIGN SKIN LESION (see microscopic examination); completely excised`);
  // keratotic flag is ignored outside BCC
  assert.equal(dx('Keratoacanthoma', { keratotic: true }), `${P}KERATOACANTHOMA; completely excised`);
});

test('BCC paragraph is the §4.9 house wording; keratotic sentence only when flagged', () => {
  const k = run(one({ keratotic: true, ...MARGINS })).microscopy;
  assert.ok(k.startsWith(BCC_PARA));
  const plain = run(one({ keratotic: false })).microscopy;
  assert.ok(!plain.includes('central keratinisation'));
  assert.ok(plain.includes('The findings are those of nodular basal cell carcinoma. There is no perineural invasion. Excision is complete.'));
  assert.ok(run(one({ diagnosis: 'Superficial BCC' })).microscopy.includes('Multiple buds and nests of basaloid cells with peripheral palisading arise from the undersurface of the epidermis'));
  assert.ok(run(one({ diagnosis: 'Infiltrative BCC', keratotic: true })).microscopy.includes('irregular, angulated strands and cords of cells with peripheral palisading, set in a fibrous stroma. The cells display oval basophilic nuclei, prominent nucleoli, pink cytoplasm and indistinct cytoplasmic borders. Areas of central keratinisation are seen within the tumour. Mitoses are occasionally seen. The findings are those of infiltrative basal cell carcinoma, keratotic variant.'));
  assert.ok(run(one({ diagnosis: 'Micronodular BCC' })).microscopy.includes('multiple small rounded nests of uniform size with peripheral palisading'));
});

test('benign lesion paragraphs close with the negative sentence before the margins', () => {
  const sk = run(one({ diagnosis: 'Seborrhoeic keratosis', ...MARGINS })).microscopy;
  assert.equal(sk, `Sections show an acanthotic epidermis with elongation of rete ridges and overlying papillomatosis forming a verrucous, exophytic configuration. The epidermis is composed of cytologically bland keratinocytes without significant nuclear atypia or dysplasia. The underlying dermis shows a mild superficial perivascular lymphocytic infiltrate. The features are those of a benign squamoproliferative lesion, suggestive of seborrhoeic keratosis. There is no evidence of dysplasia or malignancy. Excision is complete and the margins are as follows:\n${MARGIN_LINES}`);
  assert.ok(!sk.includes('perineural'));
  const ka = run(one({ diagnosis: 'Keratoacanthoma', ...MARGINS })).microscopy;
  assert.ok(ka.endsWith(`Overall features are consistent with keratoacanthoma. Excision is complete and the margins are as follows:\n${MARGIN_LINES}`));
  assert.ok(run(one({ diagnosis: 'Intradermal naevus' })).microscopy.includes('There is no junctional component. No atypical features are seen. The findings are those of an intradermal naevus. There is no evidence of malignancy. Excision is complete.'));
  assert.ok(run(one({ diagnosis: 'Compound naevus' })).microscopy.includes('nests of bland naevus cells at the dermo-epidermal junction and within the dermis'));
  assert.ok(run(one({ diagnosis: 'Dermatofibroma' })).microscopy.includes('entrapment of collagen bundles at the periphery. The overlying epidermis is acanthotic with basal hyperpigmentation. The findings are those of a dermatofibroma.'));
  assert.ok(run(one({ diagnosis: 'Pyogenic granuloma', ulceration: 'Present' })).microscopy.includes('The findings are those of a pyogenic granuloma (lobular capillary haemangioma). There is no evidence of malignancy. The overlying epidermis is ulcerated. Excision is complete.'));
  assert.ok(run(one({ diagnosis: 'Actinic keratosis' })).microscopy.includes('sparing of the adnexal ostia. The dermis shows solar elastosis. The findings are those of an actinic keratosis. There is no evidence of invasive malignancy.'));
  assert.ok(run(one({ diagnosis: 'Squamous cell carcinoma in situ (Bowen disease)' })).microscopy.includes('The basement membrane is intact and there is no evidence of invasion. The findings are those of squamous cell carcinoma in situ (Bowen disease). There is no perineural invasion.'));
});

test('involved and close margins: house sentences and diagnosis clauses', () => {
  const inv = run(one({ specimenName: 'left cheek', keratotic: true, ...MARGINS, marginDeep: 'involved', completeness: 'Involved – which', involvedMargins: ['Deep'] }));
  assert.equal(inv.diagnosis, 'SKIN, left cheek nodule, excision - NODULAR BASAL CELL CARCINOMA, keratotic variant; involved at the deep margin');
  assert.ok(inv.microscopy.includes('Excision is incomplete; the lesion involves the deep margin. The margins are as follows:\n- Superior: 1.5 mm\n- Inferior: 2.5 mm\n- Lateral: 3.5 mm\n- Medial: 6 mm\n- Deep: involved'));
  const two = run(one({ marginScheme: gen.SCHEME_ANATOMICAL, completeness: 'Involved – which', involvedMargins: ['Lateral', 'Deep'] }));
  assert.ok(two.microscopy.endsWith('Excision is incomplete; the lesion involves the lateral and deep margins.'));
  assert.ok(two.diagnosis.endsWith('; involved at the lateral and deep margins'));
  const none = run(one({ completeness: 'Involved – which', involvedMargins: [] }));
  assert.ok(none.diagnosis.endsWith('; margin involved'));
  const close = run(one({ specimenName: 'nose', ...MARGINS, marginDeep: '0.5', completeness: 'Close < 1 mm' }));
  assert.ok(close.microscopy.includes('Excision is complete but close (< 1 mm) and the margins are as follows:\n- Superior: 1.5 mm'));
  assert.ok(close.microscopy.endsWith('- Deep: 0.5 mm'));
  assert.equal(close.diagnosis, 'SKIN, nose nodule, excision - NODULAR BASAL CELL CARCINOMA; excised but close (closest margin 0.5 mm, deep)');
  const tie = run(one({ marginScheme: gen.SCHEME_ANATOMICAL, marginSuperior: '2', marginDeep: '2' }));
  assert.ok(tie.diagnosis.endsWith('; completely excised (closest margin 2 mm, superior and deep)'));
});

test('perineural invasion and ulceration', () => {
  const r = run(one({ specimenName: 'left cheek', diagnosis: 'Infiltrative BCC', pni: 'Present', ulceration: 'Present', ...MARGINS }));
  assert.ok(r.microscopy.includes('The findings are those of infiltrative basal cell carcinoma. The overlying epidermis is ulcerated. Perineural invasion is present. Excision is complete and the margins are as follows:'));
  assert.equal(r.diagnosis, 'SKIN, left cheek nodule, excision - INFILTRATIVE BASAL CELL CARCINOMA; perineural invasion present; completely excised (closest margin 1.5 mm, superior)');
});

test('macro variants: appearance, orientation, inking and margins', () => {
  const r = run(one({ ellipseSize: '3x1.5', lesionSize: '1', lesionAppearance: 'Ulcerated nodule', orientation: 'Other – describe', orientationOther: 'Long suture lateral', macroMargin: '3mm', inking: 'Margins inked (see block key)', blocks: '4' }));
  assert.equal(r.macro, 'Received in formalin is an ellipse of skin measuring 3 x 1.5 cm bearing an ulcerated nodule measuring 1 cm. The specimen is orientated: long suture lateral. The lesion is 3 mm from the closest skin edge. The margins are inked (see block key). The ellipse is serially sliced and all embedded in 4 blocks.');
  assert.ok(run(one({ lesionAppearance: 'Pigmented lesion', inking: 'Not inked' })).macro.includes('bearing a pigmented lesion. The specimen is not orientated. The ellipse is serially sliced'));
  assert.ok(run(one({ lesionAppearance: 'Ulcer' })).macro.includes('bearing an ulcer.'));
  assert.ok(run(one({ orientation: 'Other – describe', orientationOther: '' })).macro.includes('bearing a nodule. The deep surface is inked.'));
});

test('blank size, margin and site fields produce no dangling text', () => {
  const r = run(one({ specimenName: '', clinicalLabel: '', ellipseSize: '', lesionSize: '', macroMargin: '' }));
  assert.equal(r.specimens, 'Skin, excision');
  assert.equal(r.macro, 'Received in formalin is an ellipse of skin bearing a nodule. The specimen is not orientated. The deep surface is inked. The ellipse is serially sliced and all embedded in 3 blocks.');
  assert.ok(r.microscopy.endsWith('There is no perineural invasion. Excision is complete.'));
  assert.equal(r.diagnosis, 'SKIN, excision - NODULAR BASAL CELL CARCINOMA; completely excised');
  assert.ok(!r.report.includes('undefined'));
  assert.ok(!r.report.includes('__'));
  assert.ok(!r.report.includes('measuring  '));
  assert.ok(!/\bcm\b/.test(r.macro));
  assert.ok(!r.microscopy.includes('as follows'));
  const partial = run(one({ marginDeep: '2' })).microscopy;
  assert.ok(partial.endsWith('Excision is complete and the margins are as follows:\n- Deep: 2 mm'));
});

test('invasive SCC and melanoma give a short line and the QMH skin cancer template comment', () => {
  const scc = run(one({ specimenName: 'left cheek', diagnosis: 'Invasive SCC – see comment', ...MARGINS }));
  assert.equal(scc.diagnosis, 'SKIN, left cheek nodule, excision - INVASIVE SQUAMOUS CELL CARCINOMA; see comment');
  assert.equal(scc.microscopy, 'Sections show an invasive squamous cell carcinoma arising from the epidermis and infiltrating the dermis; see comment.');
  assert.ok(!scc.microscopy.includes('margins are as follows'));
  assert.equal(scc.comment, 'An invasive skin cancer is identified. This template does not stage the lesion; the QMH skin cancer template should be used for the final synoptic report.');
  const mel = run(one({ diagnosis: 'Melanoma – see comment' }));
  assert.equal(mel.diagnosis, 'SKIN, nodule, excision - MELANOMA; see comment');
  assert.ok(mel.microscopy.includes('features of melanoma; see comment.'));
  assert.ok(mel.comment.includes('QMH skin cancer template'));
  assert.equal(run(one({ diagnosis: 'Nodular basal cell carcinoma' })).comment, '');
  const c = createCase(schema, 2);
  c.parts[1].values.diagnosis = 'Melanoma – see comment';
  assert.ok(run(c).comment.includes('is identified (part B).'));
});

test('additional notes are appended before the margin block', () => {
  const r = run(one({ additionalNotes: 'Solar elastosis is present in the adjacent dermis.', marginDeep: '3' }));
  assert.ok(r.microscopy.endsWith('There is no perineural invasion. Solar elastosis is present in the adjacent dermis. Excision is complete and the margins are as follows:\n- Deep: 3 mm'));
});

test('new BCC subtypes: morphoeic, basosquamous and pigmented nodular microscopy, diagnosis and flags', () => {
  const AMERICAN = /\b(tumors?|morpheic|keratinization|artifact|hyalinized|edema)\b/i;
  const REGISTER = /\bWHO\b|by definition|exclude|favou?r|recommend|should|prognos|suggest|probabl|cannot|consistent with/i;
  const cases = [
    [
      'Morphoeic / sclerosing BCC',
      'MORPHOEIC (SCLEROSING) BASAL CELL CARCINOMA',
      'thin strands and cords of basaloid cells embedded in a dense sclerotic collagenous stroma with peripheral palisading',
      'The findings are those of morphoeic (sclerosing) basal cell carcinoma.'
    ],
    [
      'Basosquamous carcinoma',
      'BASOSQUAMOUS CARCINOMA',
      'basaloid nests with peripheral palisading merging with infiltrative zones of atypical squamous cells showing eosinophilic cytoplasm and keratinisation',
      'The findings are those of basosquamous carcinoma.'
    ],
    [
      'Pigmented nodular BCC',
      'PIGMENTED NODULAR BASAL CELL CARCINOMA',
      'nodular basaloid tumour is seen arising from the epidermis and infiltrating into the dermis with peripheral palisading, retraction artefact and prominent intralesional melanin pigment and melanophages',
      'The findings are those of pigmented nodular basal cell carcinoma.'
    ]
  ];
  for (const [dx, main, phrase, closer] of cases) {
    assert.equal(gen.isBcc({ diagnosis: dx }), true, dx);
    assert.equal(gen.isMalignant({ diagnosis: dx }), true, dx);
    const r = run(one({ specimenName: 'nose', diagnosis: dx, ...MARGINS }));
    assert.equal(r.diagnosis, `SKIN, nose nodule, excision - ${main}; completely excised (closest margin 1.5 mm, superior)`, dx);
    assert.ok(r.microscopy.includes(phrase), `${dx}: ${r.microscopy}`);
    assert.ok(r.microscopy.includes(`${closer} There is no perineural invasion. Excision is complete and the margins are as follows:`), `${dx}: ${r.microscopy}`);
    assert.ok(!AMERICAN.test(r.microscopy) && !AMERICAN.test(r.diagnosis), `${dx}: British spelling`);
    assert.ok(!REGISTER.test(r.microscopy) && !REGISTER.test(r.diagnosis), `${dx}: released-report register`);
  }
  const keratotic = run(one({ specimenName: 'nose', diagnosis: 'Morphoeic / sclerosing BCC', keratotic: true }));
  assert.equal(keratotic.diagnosis, 'SKIN, nose nodule, excision - MORPHOEIC (SCLEROSING) BASAL CELL CARCINOMA, keratotic variant; completely excised');
  assert.ok(keratotic.microscopy.includes('Areas of central keratinisation are seen within the tumour.'));
});

test('BCC progressive fields: bccUlceration, bccPni and bccLvi enrich prose only when set and never leak outside BCC', () => {
  const present = run(one({
    specimenName: 'left cheek',
    diagnosis: 'Basosquamous carcinoma',
    bccUlceration: 'Present',
    bccPni: 'Present',
    bccLvi: 'Present',
    ...MARGINS
  }));
  assert.ok(present.microscopy.includes('The findings are those of basosquamous carcinoma. The overlying epidermis is ulcerated. Perineural invasion is present. Lymphovascular invasion is present. Excision is complete'));
  assert.equal(present.diagnosis, 'SKIN, left cheek nodule, excision - BASOSQUAMOUS CARCINOMA; perineural invasion present; lymphovascular invasion present; completely excised (closest margin 1.5 mm, superior)');

  const absent = run(one({
    diagnosis: 'Pigmented nodular BCC',
    bccUlceration: 'Absent',
    bccPni: 'Not identified',
    bccLvi: 'Not identified'
  }));
  assert.ok(absent.microscopy.includes('The findings are those of pigmented nodular basal cell carcinoma. There is no epidermal ulceration. There is no perineural invasion. There is no lymphovascular invasion. Excision is complete.'));
  assert.equal(absent.microscopy.match(/There is no perineural invasion\./g).length, 1);

  // Setting both legacy and BCC fields never duplicates sentences
  const both = run(one({ diagnosis: 'Nodular basal cell carcinoma', ulceration: 'Present', bccUlceration: 'Present', pni: 'Present', bccPni: 'Present' }));
  assert.equal(both.microscopy.match(/The overlying epidermis is ulcerated\./g).length, 1);
  assert.equal(both.microscopy.match(/Perineural invasion is present\./g).length, 1);

  // Hidden BCC fields do not leak if diagnosis is switched to a benign lesion
  const leaked = run(one({ diagnosis: 'Seborrhoeic keratosis', bccUlceration: 'Present', bccPni: 'Present', bccLvi: 'Present' }));
  assert.ok(!leaked.microscopy.includes('ulcerated'));
  assert.ok(!leaked.microscopy.includes('Perineural'));
  assert.ok(!leaked.microscopy.includes('Lymphovascular'));
  assert.equal(leaked.diagnosis, 'SKIN, nodule, excision - SEBORRHOEIC KERATOSIS; completely excised');
});

test('Bowen disease features: default unchanged; ticked features enrich microscopy without duplicating ulceration', () => {
  const plain = run(one({ diagnosis: 'Squamous cell carcinoma in situ (Bowen disease)' }));
  assert.equal(plain.microscopy, 'Sections show full-thickness atypia of the epidermis with loss of maturation, nuclear pleomorphism, dyskeratotic cells and mitoses at all levels, with extension along adnexal structures. The basement membrane is intact and there is no evidence of invasion. The findings are those of squamous cell carcinoma in situ (Bowen disease). There is no perineural invasion. Excision is complete.');

  const rich = run(one({
    diagnosis: 'Squamous cell carcinoma in situ (Bowen disease)',
    bowenFeatures: ['Follicular / adnexal extension', 'Ulceration', 'Pagetoid spread']
  }));
  assert.ok(rich.microscopy.includes('Extension along follicular and adnexal structures is present.'));
  assert.ok(rich.microscopy.includes('Pagetoid spread of atypical keratinocytes is seen within the epidermis.'));
  assert.ok(rich.microscopy.includes('Surface ulceration is present.'));
  assert.ok(rich.microscopy.includes('The basement membrane is intact and there is no evidence of invasion.'));

  const noDup = run(one({
    diagnosis: 'Squamous cell carcinoma in situ (Bowen disease)',
    bowenFeatures: ['Ulceration'],
    ulceration: 'Present'
  }));
  assert.ok(!noDup.microscopy.includes('Surface ulceration is present.'));
  assert.equal(noDup.microscopy.match(/ulcerat/gi).length, 1);
});

test('invasive SCC and melanoma handover fields enrich referral microscopy while keeping see comment', () => {
  for (const [grade, expected] of [
    ['Well differentiated', 'well-differentiated squamous cell carcinoma'],
    ['Moderately differentiated', 'moderately differentiated squamous cell carcinoma'],
    ['Poorly differentiated', 'poorly differentiated squamous cell carcinoma']
  ]) {
    const r = run(one({ specimenName: 'left cheek', diagnosis: 'Invasive SCC – see comment', sccHandover: grade }));
    assert.ok(r.microscopy.includes(expected), grade);
    assert.ok(r.microscopy.endsWith('; see comment.'), grade);
    assert.equal(r.diagnosis, 'SKIN, left cheek nodule, excision - INVASIVE SQUAMOUS CELL CARCINOMA; see comment');
    assert.ok(r.comment.includes('QMH skin cancer template'));
  }

  for (const [subtype, expected] of [
    ['Melanoma in situ', 'features of melanoma in situ; see comment.'],
    ['Superficial spreading melanoma', 'features of superficial spreading melanoma; see comment.'],
    ['Nodular melanoma', 'features of nodular melanoma; see comment.'],
    ['Lentigo maligna melanoma', 'features of lentigo maligna melanoma; see comment.'],
    ['Acral lentiginous melanoma', 'features of acral lentiginous melanoma; see comment.']
  ]) {
    const r = run(one({ specimenName: 'back', diagnosis: 'Melanoma – see comment', melanomaHandover: subtype }));
    assert.ok(r.microscopy.includes(expected), subtype);
    assert.equal(r.diagnosis, 'SKIN, back nodule, excision - MELANOMA; see comment');
    assert.ok(r.comment.includes('QMH skin cancer template'));
  }
});

test('validate() Checks panel: high-risk BCC close/involved margins, BCC PNI, and invasive cancer template referrals', () => {
  assert.equal(typeof gen.default.validate, 'function');
  assert.deepEqual(run(example()).issues, [], 'standard nodular BCC with clear margins has no issues');

  // High-risk BCC subtypes with involved margin or closest margin < 1 mm -> warn
  for (const dx of ['Infiltrative BCC', 'Micronodular BCC', 'Morphoeic / sclerosing BCC', 'Basosquamous carcinoma']) {
    const inv = run(one({ diagnosis: dx, completeness: 'Involved – which', involvedMargins: ['Deep'] }));
    assert.ok(inv.issues.some((i) => i.level === 'warn' && i.message.includes('High-risk BCC') && i.message.includes('involved')), `${dx} involved`);

    const closeNum = run(one({ diagnosis: dx, marginScheme: gen.SCHEME_UNORIENTED, marginRadial: '0.6', marginDeep: '2' }));
    assert.ok(closeNum.issues.some((i) => i.level === 'warn' && i.message.includes('High-risk BCC') && i.message.includes('< 1 mm')), `${dx} numeric < 1 mm`);

    const closeFlag = run(one({ diagnosis: dx, completeness: 'Close < 1 mm' }));
    assert.ok(closeFlag.issues.some((i) => i.level === 'warn' && i.message.includes('High-risk BCC')), `${dx} close flag`);

    const clear = run(one({ diagnosis: dx, ...MARGINS }));
    assert.equal(clear.issues.length, 0, `${dx} with >= 1 mm margins has no warning`);
  }

  // Low-risk BCC does not fire high-risk BCC margin warning
  const lowRisk = run(one({ diagnosis: 'Pigmented nodular BCC', completeness: 'Close < 1 mm', marginDeep: '0.5' }));
  assert.equal(lowRisk.issues.length, 0);

  // BCC with bccPni === 'Present' -> warn noting perineural invasion in BCC
  const bccPni = run(one({ diagnosis: 'Nodular basal cell carcinoma', bccPni: 'Present' }));
  assert.ok(bccPni.issues.some((i) => i.level === 'warn' && /perineural invasion/i.test(i.message) && /high-risk/i.test(i.message) && i.field === 'bccPni'));

  // Invasive SCC referral -> info recommending skin_scc
  const scc = run(one({ diagnosis: 'Invasive SCC – see comment' }));
  assert.ok(scc.issues.some((i) => i.level === 'info' && i.message.includes('skin_scc')));

  // Melanoma referral -> info recommending melanoma
  const mel = run(one({ diagnosis: 'Melanoma – see comment' }));
  assert.ok(mel.issues.some((i) => i.level === 'info' && i.message.includes('melanoma')));

  // Guidance stays in Checks panel only, never printed in report prose
  assert.ok(!bccPni.report.includes('nerve calibre'));
  assert.ok(!scc.report.includes('skin_scc'));
  assert.ok(!mel.report.includes('Breslow'));
});

test('progressive visibility: new fields show only for their corresponding diagnoses', () => {
  const vis = (diagnosis) => {
    const values = { ...createCase(schema, 1).parts[0].values, diagnosis };
    return new Set(schema.fields.filter((f) => isVisible(f, values)).map((f) => f.id));
  };
  for (const bcc of gen.BCC) {
    const v = vis(bcc);
    for (const id of ['keratotic', 'bccUlceration', 'bccPni', 'bccLvi']) assert.ok(v.has(id), `${bcc}: ${id} visible`);
    for (const id of ['bowenFeatures', 'sccHandover', 'melanomaHandover']) assert.ok(!v.has(id), `${bcc}: ${id} hidden`);
  }
  const bowen = vis('Squamous cell carcinoma in situ (Bowen disease)');
  assert.ok(bowen.has('bowenFeatures'));
  for (const id of ['keratotic', 'bccUlceration', 'bccPni', 'bccLvi', 'sccHandover', 'melanomaHandover']) assert.ok(!bowen.has(id), `Bowen: ${id} hidden`);

  const scc = vis('Invasive SCC – see comment');
  assert.ok(scc.has('sccHandover'));
  for (const id of ['bccUlceration', 'bccPni', 'bccLvi', 'bowenFeatures', 'melanomaHandover']) assert.ok(!scc.has(id), `SCC: ${id} hidden`);

  const mel = vis('Melanoma – see comment');
  assert.ok(mel.has('melanomaHandover'));
  for (const id of ['bccUlceration', 'bccPni', 'bccLvi', 'bowenFeatures', 'sccHandover']) assert.ok(!mel.has(id), `Melanoma: ${id} hidden`);

  const benign = vis('Seborrhoeic keratosis');
  for (const id of ['keratotic', 'bccUlceration', 'bccPni', 'bccLvi', 'bowenFeatures', 'sccHandover', 'melanomaHandover']) {
    assert.ok(!benign.has(id), `Benign: ${id} hidden`);
  }
});

test('legacy saved cases without new progressive fields generate identically with no undefined text', () => {
  const legacy = {
    schemaId: 'skin_excision',
    options: { includeHeader: false, macro: true },
    parts: [{
      label: 'A',
      values: {
        specimenName: 'left cheek',
        procedure: 'Excision',
        clinicalLabel: 'nodule',
        ellipseSize: '2.5 x 1.2 x 0.6',
        lesionSize: '0.8',
        lesionAppearance: 'Nodule',
        orientation: "Suture at 12 o'clock = superior",
        macroMargin: '2',
        inking: 'Deep surface inked',
        blocks: '4',
        blockScheme: 'Ellipse serially sliced and all embedded',
        diagnosis: 'Nodular basal cell carcinoma',
        keratotic: true,
        pni: 'Absent',
        ulceration: 'Absent',
        ...MARGINS,
        completeness: 'Complete',
        involvedMargins: []
      }
    }]
  };
  const r = run(legacy);
  assert.equal(r.microscopy, `${BCC_PARA} There is no perineural invasion. Excision is complete and the margins are as follows:\n${MARGIN_LINES}`);
  assert.equal(r.diagnosis, 'SKIN, left cheek nodule, excision - NODULAR BASAL CELL CARCINOMA, keratotic variant; completely excised (closest margin 1.5 mm, superior)');
  assert.ok(!r.report.includes('undefined'));
  assert.deepEqual(r.issues, []);
});
