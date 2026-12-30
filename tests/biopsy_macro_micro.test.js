import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIntake, matchParts, presetValues } from '../src/intake.js';
import { extractConcept, extractMacro, applyMacroToCase } from '../src/macroparse.js';
import { createPart, generate } from '../src/engine.js';
import { loadTemplate } from '../src/registry.js';
import * as colonic from '../generators/colonic.js';
import * as oesophageal from '../generators/oesophageal.js';
import * as oralBiopsy from '../generators/oral_biopsy.js';
import * as skinInflammatory from '../generators/skin_inflammatory.js';
import * as peritonealNodule from '../generators/peritoneal_nodule.js';
import * as endometrial from '../generators/endometrial.js';

const manifest = JSON.parse(readFileSync(new URL('../templates/manifest.json', import.meta.url), 'utf8')).templates;
const schemaCache = {};
async function schemaOf(id) {
  if (!schemaCache[id]) schemaCache[id] = (await loadTemplate(id)).schema;
  return schemaCache[id];
}

function makePart(schema, index = 0, label = String.fromCharCode(65 + index)) {
  return { ...createPart(schema, index), label, templateId: schema.id };
}

test('26BX037135 end-to-end: site, leading ordinal tidying, macro piece count, and microscopy', async () => {
  const schema = await schemaOf('colonic_polyp');
  const specimen = "(A) Caecal polyp, (B) 1 Transverse colon polyp and (C) 2 Transverse colon polyp";
  const clinical = 'Colonic polyp\nPositive faecal occult blood';
  const macro = `(Specimen received in formalin)
(A) All embedded, 1 piece, 5.5 x 2.5 mm. 1 cassette, tan, soft.
(B) All embedded, 1 piece, 6 x 5 mm. 1 cassette, tan, soft.
(C) All embedded, 2 pieces, 4.5 x 3.5 mm each. 1 cassette, tan, soft.`;

  const parsed = parseIntake(specimen);
  const rows = matchParts(parsed, clinical, manifest);
  const parts = parsed.parts.map((p, i) => {
    const part = makePart(schema, i, p.label);
    Object.assign(part.values, presetValues(schema, p, rows[i]));
    return part;
  });

  const cs = { schemaId: 'colonic_polyp', options: { includeHeader: false, uppercaseDx: true }, parts, meta: { macro } };
  const filled = applyMacroToCase(cs, () => schema);
  assert.equal(filled, 3);

  const out = generate(schema, colonic, cs);
  assert.equal(out.specimens, '(A) Caecum polyp\n(B) Transverse colon polyp 1\n(C) Transverse colon polyp 2');

  assert.equal(parts[0].values.site, 'Cecum');
  assert.equal(parts[0].values.customSpecimen, '');
  assert.equal(parts[0].values.grossPattern, 'Single small piece');
  assert.match(out.microscopy, /\(A\)\s+Sections show a polypoid piece of large intestinal mucosa/);
  assert.match(out.diagnosis, /\(A\) CAECUM, polyp, polypectomy - TUBULAR ADENOMA with LOW GRADE DYSPLASIA\./);

  assert.equal(parts[1].values.site, 'Transverse colon');
  assert.equal(parts[1].values.customSpecimen, 'Transverse colon polyp 1');
  assert.equal(parts[1].values.grossPattern, 'Single small piece');
  assert.match(out.microscopy, /\(B\)\s+Sections show a polypoid piece of large intestinal mucosa/);
  assert.match(out.diagnosis, /\(B\) TRANSVERSE COLON, polyp 1, polypectomy - TUBULAR ADENOMA with LOW GRADE DYSPLASIA\./);

  assert.equal(parts[2].values.site, 'Transverse colon');
  assert.equal(parts[2].values.customSpecimen, 'Transverse colon polyp 2');
  assert.equal(parts[2].values.grossPattern, 'Multiple small pieces');
  assert.match(out.microscopy, /\(C\)\s+Sections show polypoid pieces of large intestinal mucosa/);
  assert.match(out.diagnosis, /\(C\) TRANSVERSE COLON, polyp 2, polypectomy - TUBULAR ADENOMA with LOW GRADE DYSPLASIA\./);
});

test('reorderLeadingNum preserves plural counts and trailing numbers', async () => {
  const schema = await schemaOf('colonic_polyp');
  const pluralParsed = parseIntake('Transverse colon, 2 polyps, polypectomy');
  const pluralMatch = matchParts(pluralParsed, 'Colonoscopy, polyps', manifest)[0];
  const pluralPreset = presetValues(schema, pluralParsed.parts[0], pluralMatch);
  assert.equal(pluralPreset.customSpecimen, '2 polyps');

  const trailingParsed = parseIntake('Sigmoid colon polyp 1');
  const trailingMatch = matchParts(trailingParsed, 'Colonoscopy, polyps', manifest)[0];
  const trailingPreset = presetValues(schema, trailingParsed.parts[0], trailingMatch);
  assert.equal(trailingPreset.customSpecimen, 'polyp 1');
});

test('countOf guards ignore cut-up "into N pieces" and block counts matching trailing tissue', () => {
  const rule = { concept: 'count', unit: 'count', of: 'pieces?|fragments?|bits?|portions?|tissue' };
  assert.equal(extractConcept(rule, 'A polyp bisected into 2 pieces, all embedded in 1 block.'), null);
  assert.equal(extractConcept(rule, 'Submitted in 3 blocks of tissue.'), null);
  assert.equal(extractConcept(rule, 'All embedded, 2 pieces, 4.5 x 3.5 mm each. 1 cassette, tan, soft.'), '2');
  assert.equal(extractConcept(rule, '1 piece of grey tissue, bisected into 2 halves, embedded in 1 block.'), '1');
});

test('polypGross distinguishes small, multiple, pedunculated, larger intact, and piecemeal/EMR patterns', () => {
  const pg = (text) => extractConcept({ concept: 'polypGross' }, text);
  assert.equal(pg('(Specimen received in formalin) All embedded, 1 piece, 5.5 x 2.5 mm. 1 cassette, tan, soft.'), 'Single small piece');
  assert.equal(pg('All embedded, 2 pieces, 4.5 x 3.5 mm each. 1 cassette, tan, soft.'), 'Multiple small pieces');
  assert.equal(pg('All embedded, multiple pieces, up to 4 mm. 1 cassette, tan, soft.'), 'Multiple small pieces');
  assert.equal(pg('A pedunculated polyp measuring 1.8 x 1.2 x 1.0 cm with a stalk measuring 0.6 cm. Stalk inked, bisected into 2 pieces, all embedded in 2 blocks.'), 'Pedunculated polyp');
  assert.equal(pg('A sessile polyp measuring 2.2 x 1.8 x 0.4 cm, pinned on cork, serially sliced, all embedded in 5 blocks.'), 'Larger polyp / intact excision');
  assert.equal(pg('A polyp measuring 1.2 cm, bisected into 2 pieces, all embedded in 1 block.'), 'Larger polyp / intact excision');
  assert.equal(pg('An en bloc EMR specimen measuring 1.5 x 1.2 x 0.3 cm, pinned on cork, serially sectioned into 4 slices.'), 'Larger polyp / intact excision');
  assert.equal(pg('Multiple fragments of polypoid tissue measuring 2.5 x 2.0 x 0.8 cm in aggregate, all embedded in 3 cassettes.'), 'Piecemeal / EMR fragments');
  assert.equal(pg('Piecemeal EMR resection yielding 4 fragments up to 0.9 cm.'), 'Piecemeal / EMR fragments');
  assert.equal(pg(''), null);
});

test('colonic generator applies grossPattern across all polyp types and preserves Auto default', async () => {
  const schema = await schemaOf('colonic_polyp');
  const part = (overrides) => {
    const p = makePart(schema, 0, 'A');
    Object.assign(p.values, overrides);
    return p;
  };

  // Auto keeps legacy phrasing verbatim
  assert.match(colonic.microscopy(part({ type: 'tubularAdenoma', grossPattern: 'Auto' })), /Sections show a polypoid piece of large intestinal mucosa/);
  assert.match(colonic.microscopy(part({ type: 'tubulovillousAdenoma', grossPattern: 'Auto' })), /Sections show a polypoid fragment of large intestinal mucosa/);
  assert.match(colonic.microscopy(part({ type: 'sessileSerrated', dysplasia: 'No dysplasia', grossPattern: 'Auto' })), /Sections show large intestinal mucosa with architecturally distorted serrated crypts/);
  assert.match(colonic.microscopy(part({ type: 'perineurioma', grossPattern: 'Auto' })), /Sections show a poorly circumscribed proliferation of bland spindle cells/);

  // Multiple small pieces
  assert.match(colonic.microscopy(part({ type: 'tubularAdenoma', grossPattern: 'Multiple small pieces' })), /Sections show polypoid pieces of large intestinal mucosa featuring tubular crypts/);
  assert.match(colonic.microscopy(part({ type: 'tubulovillousAdenoma', grossPattern: 'Multiple small pieces' })), /Sections show polypoid pieces of large intestinal mucosa with tubulovillous architecture/);
  assert.match(colonic.microscopy(part({ type: 'villousAdenoma', grossPattern: 'Multiple small pieces' })), /Sections show polypoid pieces of large intestinal mucosa with predominant villous architecture/);
  assert.match(colonic.microscopy(part({ type: 'hyperplasticPolyp', dysplasia: 'Not applicable', grossPattern: 'Multiple small pieces' })), /Sections show polypoid pieces of large intestinal mucosa featuring hyperplastic crypts/);
  assert.match(colonic.microscopy(part({ type: 'sessileSerrated', dysplasia: 'No dysplasia', grossPattern: 'Multiple small pieces' })), /Sections show pieces of large intestinal mucosa with architecturally distorted serrated crypts/);
  assert.match(colonic.microscopy(part({ type: 'traditionalSerrated', grossPattern: 'Multiple small pieces' })), /Sections show polypoid pieces of large intestinal mucosa/);
  assert.match(colonic.microscopy(part({ type: 'perineurioma', grossPattern: 'Multiple small pieces' })), /Sections show pieces of large intestinal mucosa with a poorly circumscribed proliferation/);

  // Pedunculated / Larger intact / Piecemeal
  assert.match(colonic.microscopy(part({ type: 'tubularAdenoma', grossPattern: 'Pedunculated polyp' })), /Sections show a pedunculated polyp of large intestinal mucosa/);
  assert.match(colonic.microscopy(part({ type: 'tubularAdenoma', dysplasia: 'High grade dysplasia', grossPattern: 'Larger polyp / intact excision' })), /Sections show a polypoid lesion of large intestinal mucosa/);
  assert.match(colonic.microscopy(part({ type: 'sessileSerrated', dysplasia: 'No dysplasia', grossPattern: 'Piecemeal / EMR fragments' })), /Sections show multiple fragments of large intestinal mucosa with architecturally distorted serrated crypts/);
  assert.match(colonic.microscopy(part({ type: 'tubulovillousAdenoma', dysplasia: 'Invasive adenocarcinoma', caKind: 'Polypectomy', grossPattern: 'Pedunculated polyp' })), /Sections show a pedunculated polyp of large intestinal mucosa infiltrated by/);
  assert.match(colonic.microscopy(part({ type: 'tubulovillousAdenoma', dysplasia: 'Invasive adenocarcinoma', caKind: 'Biopsy of mass', grossPattern: 'Single small piece' })), /Sections show a piece of large intestinal mucosa infiltrated by/);
  assert.match(colonic.microscopy(part({ type: 'tubulovillousAdenoma', dysplasia: 'Invasive adenocarcinoma', caKind: 'Biopsy of mass', grossPattern: 'Multiple small pieces' })), /Sections show fragments of large intestinal mucosa infiltrated by/);
});

test('applyMacroToCase supports manual override, re-paste update, and clear revert on colonic grossPattern', async () => {
  const schema = await schemaOf('colonic_polyp');
  const part = makePart(schema, 0, 'A');
  const cs = { schemaId: 'colonic_polyp', parts: [part], meta: { macro: 'All embedded, 2 pieces, 4 x 3 mm. 1 cassette.' } };
  applyMacroToCase(cs, () => schema);
  assert.equal(part.values.grossPattern, 'Multiple small pieces');

  // Re-paste updates auto-filled value
  cs.meta.macro = 'All embedded, 1 piece, 5 x 3 mm. 1 cassette.';
  applyMacroToCase(cs, () => schema);
  assert.equal(part.values.grossPattern, 'Single small piece');

  // Manual override survives re-paste
  part.values.grossPattern = 'Pedunculated polyp';
  cs.meta.macro = 'All embedded, 2 pieces, 4 x 3 mm. 1 cassette.';
  applyMacroToCase(cs, () => schema);
  assert.equal(part.values.grossPattern, 'Pedunculated polyp');

  // Reverts to Auto only when not hand-edited
  const part2 = makePart(schema, 0, 'A');
  const cs2 = { schemaId: 'colonic_polyp', parts: [part2], meta: { macro: 'All embedded, 2 pieces, 4 x 3 mm. 1 cassette.' } };
  applyMacroToCase(cs2, () => schema);
  assert.equal(part2.values.grossPattern, 'Multiple small pieces');
  cs2.meta.macro = '';
  applyMacroToCase(cs2, () => schema);
  assert.equal(part2.values.grossPattern, 'Auto');
});

test('coreLength extracts explicit aggregates, sums individual cores, multiplies "each", and refuses "up to"', () => {
  const cl = (t) => extractConcept({ concept: 'coreLength', unit: 'mm' }, t);
  assert.equal(cl('Two liver cores measuring 22 mm in aggregate length.'), '22');
  assert.equal(cl('Three renal core biopsies, total length 2.4 cm.'), '24');
  assert.equal(cl('Two needle cores measuring 1.5 cm and 1.2 cm in length.'), '27');
  assert.equal(cl('Two liver cores measuring 12 mm each.'), '24');
  assert.equal(cl('Three liver core biopsies up to 1.8 cm long.'), null);
  assert.equal(cl('Two needle cores measuring 1.5 cm to 2.0 cm, ranging in length.'), null);
});

test('9 wired biopsy schemas extract piece/fragment/core fields cleanly (including numeric default override)', async () => {
  const cases = [
    ['ibd_biopsy', 'All embedded, 3 pieces, 3 x 2 mm each. 1 cassette.', { pieces: '3' }],
    ['gvhd_biopsy', 'All embedded, 4 pieces, up to 3 mm. 1 cassette.', { pieces: '4' }],
    ['hirschsprung_biopsy', 'Two strips of rectal mucosa measuring 3 x 2 mm each. 1 cassette.', { fragments: '2' }],
    ['cns_biopsy', 'Five small fragments of greyish tissue, up to 0.3 cm. 1 block.', { pieces: '5' }],
    ['endomyocardial_biopsy', 'Received 4 tan-brown myocardial fragments, submitted entirely in 1 block.', { fragmentsTotal: '4' }],
    ['liver_biopsy', 'Two fragmented needle cores measuring 12 mm and 8 mm in length.', { cores: '2', coreLength: '20', fragmented: true }],
    ['liver_lesion_biopsy', 'Two needle cores measuring 15 mm in aggregate length.', { cores: '2', coreLength: '15' }],
    ['renal_biopsy', 'Received 3 needle cores of renal cortex.', { coresCount: '3' }],
    ['renal_mass_biopsy', 'Three CT-guided core biopsies measuring 10 mm each.', { cores: '3', coreLength: '30' }]
  ];

  for (const [id, macro, expect] of cases) {
    const schema = await schemaOf(id);
    const got = extractMacro(schema, macro);
    for (const [field, want] of Object.entries(expect)) {
      assert.equal(got[field], want, `${id}.${field} from "${macro}"`);
    }
    // Also verify applyMacroToCase overwrites numeric defaults (e.g. liver_lesion_biopsy cores: 1 -> 2)
    const part = makePart(schema, 0, 'A');
    const cs = { schemaId: id, parts: [part], meta: { macro } };
    applyMacroToCase(cs, () => schema);
    for (const [field, want] of Object.entries(expect)) {
      assert.equal(part.values[field], want, `applyMacroToCase ${id}.${field}`);
    }
  }

  // Ensure microscopic fragmentsMyocardium is NOT wired in endomyocardial_biopsy
  const emb = await schemaOf('endomyocardial_biopsy');
  assert.equal(emb.macroExtract.fragmentsMyocardium, undefined);
});

test('5 newly pluralised biopsy templates preserve Auto and switch singular/plural from macro', async () => {
  // 1. oesophageal_biopsy
  const oesSchema = await schemaOf('oesophageal_biopsy');
  assert.equal(extractMacro(oesSchema, 'All embedded, 1 piece, 4 x 2 mm.')?.pieceCount, 'Single piece');
  assert.equal(extractMacro(oesSchema, 'All embedded, 3 pieces, 3 x 2 mm each.')?.pieceCount, 'Multiple pieces');
  assert.equal(oesophageal.microscopy(makePart(oesSchema)), '(A) Sections show squamous mucosa. The squamous epithelium is of normal thickness and maturation with no significant intraepithelial eosinophilia. There is no evidence of dysplasia or malignancy.');
  const oes1 = makePart(oesSchema); oes1.values.pieceCount = 'Single piece';
  assert.match(oesophageal.microscopy(oes1), /^\(A\) Sections show a piece of squamous mucosa\./);
  const oes2 = makePart(oesSchema); oes2.values.pieceCount = 'Multiple pieces'; oes2.values.mucosa = 'Squamous and columnar';
  assert.match(oesophageal.microscopy(oes2), /^\(A\) Sections show pieces of squamous and columnar mucosa\./);

  // 2. oral_biopsy
  const oralSchema = await schemaOf('oral_biopsy');
  const oralAuto = makePart(oralSchema); oralAuto.values.finding = 'No significant abnormality';
  assert.match(oralBiopsy.microscopy(oralAuto), /Sections show fragments of squamous mucosa\./);
  const oral1 = makePart(oralSchema); oral1.values.finding = 'No significant abnormality'; oral1.values.pieceCount = 'Single piece';
  assert.match(oralBiopsy.microscopy(oral1), /Sections show a piece of squamous mucosa\./);
  const oral2 = makePart(oralSchema); oral2.values.finding = 'Lichen planus'; oral2.values.pieceCount = 'Multiple pieces';
  assert.match(oralBiopsy.microscopy(oral2), /Sections show pieces of squamous mucosa with a band-like/);
  const oralCyst = makePart(oralSchema); oralCyst.values.finding = 'Mucous retention cyst'; oralCyst.values.pieceCount = 'Single piece';
  assert.match(oralBiopsy.microscopy(oralCyst), /Sections show a cyst lined by ductal epithelium/);

  // 3. skin_inflammatory (pieceCount + size + handling + blocks)
  const skinSchema = await schemaOf('skin_inflammatory');
  const skinMacro = 'A punch biopsy of skin measuring 0.4 cm in diameter. Bisected, all embedded in 1 block.';
  const skinPart = makePart(skinSchema);
  applyMacroToCase({ schemaId: 'skin_inflammatory', parts: [skinPart], meta: { macro: skinMacro } }, () => skinSchema);
  assert.equal(skinPart.values.pieceCount, 'Single piece');
  assert.equal(skinPart.values.size, '0.4');
  assert.equal(skinPart.values.handling, 'Bisected');
  assert.equal(skinPart.values.blocks, '1');
  assert.match(skinInflammatory.microscopy(skinPart, { schema: skinSchema }), /^\(A\) Sections show a piece of skin down to the subcutis\./);
  skinPart.values.pieceCount = 'Multiple pieces';
  assert.match(skinInflammatory.microscopy(skinPart, { schema: skinSchema }), /^\(A\) Sections show pieces of skin down to the subcutis\./);

  // 4. peritoneal_nodule
  const perSchema = await schemaOf('peritoneal_nodule');
  const perAuto = makePart(perSchema);
  assert.match(peritonealNodule.microscopy(perAuto), /^\(A\) Sections show fibroadipose tissue\b/);
  const per1 = makePart(perSchema); per1.values.pieceCount = 'Single piece';
  assert.match(peritonealNodule.microscopy(per1), /^\(A\) Sections show a piece of fibroadipose tissue\b/);
  const per2 = makePart(perSchema); per2.values.pieceCount = 'Multiple pieces';
  assert.match(peritonealNodule.microscopy(per2), /^\(A\) Sections show pieces of fibroadipose tissue\b/);

  // 5. endometrial_biopsy
  const endoSchema = await schemaOf('endometrial_biopsy');
  const endoAuto = makePart(endoSchema);
  assert.match(endometrial.microscopy(endoAuto), /^\(A\) Sections show a moderate amount of fragmented endometrium\./);
  const endoSingle = makePart(endoSchema); endoSingle.values.pieceCount = 'Single piece';
  assert.match(endometrial.microscopy(endoSingle), /^\(A\) Sections show a piece of endometrium\./);
  const endoPolyp = makePart(endoSchema); endoPolyp.values.pieceCount = 'Single piece'; endoPolyp.values.polyp = 'Present';
  const endoPolypMicro = endometrial.microscopy(endoPolyp);
  assert.match(endoPolypMicro, /^\(A\) Sections show a polypoid piece of endometrium\./);
  assert.match(endoPolypMicro, /It shows fibrotic stroma and thick-walled vessels, in keeping with an endometrial polyp\./);
  const endoScanty = makePart(endoSchema); endoScanty.values.pieceCount = 'Single piece'; endoScanty.values.amount = 'Scanty (limited assessment)';
  assert.match(endometrial.microscopy(endoScanty), /^\(A\) Sections show scanty fragments of endometrium; assessment is limited\./);
});
