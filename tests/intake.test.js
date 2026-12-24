// Specimen intake: LIS paste parser + template matcher (src/intake.js).
// Fixture: tests/fixtures/intake/cases.json — six house samples plus lists that reach every template.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIntake, matchParts, presetValues, deriveTitle, splitTriple, MAX_PARTS, GENERIC_ID, matchOption, matchOptions, sideOf, sideFor, clockSite, frozenScenario, readBreastMargin, breastMarginLine, nodeCriteria, sentinelCriteria, frozenSlnSite, frozenSlnLabel } from '../src/intake.js';
import { loadManifest, loadTemplate } from '../src/registry.js';
import { parseSitesFromTitle } from '../generators/gastric.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/intake/cases.json', import.meta.url), 'utf8'));
const manifest = await loadManifest();
const CNS_FS = 'CNS / pituitary';

test('parser: lettered markers only, LIS triples, prefix, history and one-per-line lists', () => {
  const s1 = parseIntake(fx.cases[0].text);
  assert.equal(s1.history, 'CA corpus');
  assert.deepEqual(s1.parts.map((p) => p.label), ['A', 'B', 'C', 'D']);
  assert.equal(s1.parts[0].text, 'Uterus and appendages, resection');
  assert.equal(s1.parts[3].text, 'Para aortic sentinel lymph node', 'trailing "and" and commas stripped');
  assert.deepEqual(s1.warnings, []);

  const s2 = parseIntake(fx.cases[1].text);
  assert.equal(s2.casePrefix, 'Breast, excision');
  assert.equal(s2.parts[0].text, 'Left 2-3H breast mass');
  assert.match(s2.history, /^Left breast mass \(fibroepithelial lesion, \?phyllodes\)\n/);
  assert.match(s2.history, /Date of specimen immersed in formalin/, 'fixation lines stay in the history block');

  const s3 = parseIntake(fx.cases[2].text);
  assert.equal(s3.parts.length, 13, 'list after a blank line without a specimen heading');
  assert.equal(s3.parts[12].text, 'Proximal margin of sigmoid');
  assert.match(s3.history, /necrotic\ntumor was seen/, 'wrapped history line kept');

  const s4 = parseIntake(fx.cases[3].text);
  assert.deepEqual(splitTriple(s4.parts[1].raw), { site: 'Lymph node', detail: 'right paratracheal LN', procedure: 'resection' });
  assert.equal(s4.parts[0].text, 'Lung, right upper lobe, resection');

  const s6 = parseIntake(fx.cases[5].text);
  assert.equal(s6.parts.length, 15, 'station numbers "(8a)" are not part markers');
  assert.equal(s6.parts[9].detail, 'Com. Hepatic A LN (8a)');
  assert.equal(s6.parts[0].text, 'Stomach, resection', 'duplicated site collapses');
  assert.equal(s6.history, 'Gastric Ca');
});

test('parser: warnings for gaps, empty pastes and the 26-part cap', () => {
  assert.deepEqual(parseIntake('').parts, []);
  assert.deepEqual(parseIntake('').warnings, []);
  // Deliberate change 2026-09-21: unlettered text is a specimen list, not a warning. The LIS letters
  // a list and not a specimen, so a one-part case carries no "(A)" and used to yield no parts at all.
  assert.deepEqual(parseIntake('Just some history').warnings, []);
  assert.equal(parseIntake('Just some history').parts.length, 1);
  assert.equal(parseIntake(', ;').parts.length, 0);
  assert.match(parseIntake(', ;').warnings[0], /No specimen text/);
  const gap = parseIntake('(A) Skin, excision, (C) Skin, excision');
  assert.match(gap.warnings[0], /labelled \(C\); expected \(B\)/);
  const many = parseIntake(Array.from({ length: 27 }, (_, i) => `(${String.fromCharCode(65 + (i % 26))}) Part`).join(', '));
  assert.ok(many.warnings.some((w) => w.includes(`at most ${MAX_PARTS}`)));
  // An unlettered list past 26 parts numbers the overflow rather than labelling it `undefined`.
  const over = parseIntake(Array.from({ length: 28 }, (_, i) => `Part ${i + 1}`).join(','));
  assert.equal(over.parts.length, 28);
  assert.equal(over.parts[26].label, '27');
  assert.ok(over.warnings.some((w) => w.includes(`at most ${MAX_PARTS}`)));
  assert.ok(!over.warnings.some((w) => /expected \(undefined\)/.test(w)));
});

test('parser: a single specimen carries no letter, and the export joins parts on a spaceless comma', () => {
  // The house LIS letters a list, not a specimen: 0 of 4545 rows in the 2024-2026 case export carry
  // "(A)" at all, so the unlettered paste is the normal single-part case rather than an error.
  const one = parseIntake('Antrum, biopsy');
  assert.equal(one.parts.length, 1);
  assert.equal(one.parts[0].label, 'A');
  assert.equal(one.parts[0].text, 'Antrum, biopsy');
  assert.equal(one.parts[0].site, 'Antrum');
  assert.equal(one.parts[0].procedure, 'biopsy');
  // A comma with no space after it separates parts; the same comma with a space is "Site, detail".
  assert.deepEqual(parseIntake('Antrum,Angular,Body').parts.map((p) => p.text), ['Antrum', 'Angular', 'Body']);
  assert.deepEqual(parseIntake('Antrum,Angular,Body').parts.map((p) => p.label), ['A', 'B', 'C']);
  assert.deepEqual(parseIntake('Breast, Right mastectomy').parts.map((p) => p.text), ['Breast, Right mastectomy']);
  assert.deepEqual(parseIntake('Others, segment 3 lesion,Others, segment 6 lesion,Gallbladder').parts.map((p) => p.text),
    ['segment 3 lesion', 'segment 6 lesion', 'Gallbladder']);
  // A procedure word alone after a spaceless comma is the same part typed without the space.
  assert.deepEqual(parseIntake('Antrum,biopsy').parts.map((p) => p.text), ['Antrum, biopsy']);
  // History above a blank line still separates, with no heading and no letters anywhere.
  const withHistory = parseIntake('Dyspepsia, H pylori eradicated\n\nAntrum');
  assert.equal(withHistory.history, 'Dyspepsia, H pylori eradicated');
  assert.deepEqual(withHistory.parts.map((p) => p.text), ['Antrum']);
  // One per line is a list too.
  assert.deepEqual(parseIntake('Specimen\nAntrum\nBody').parts.map((p) => p.text), ['Antrum', 'Body']);
  // A lettered list is untouched by any of this.
  assert.deepEqual(parseIntake('(A) Antrum and (B) Body').parts.map((p) => p.label), ['A', 'B']);
});

test('parser: the LIS null category and a repeated phrase are dropped from the part text', () => {
  // "Others" is the export's null category, not a site (959 of 6384 part-pieces); a part whose
  // category and description hold the same phrase (730 pieces) would otherwise print it twice.
  assert.equal(parseIntake('Others, vault biopsy').parts[0].text, 'vault biopsy');
  assert.equal(parseIntake('Placenta, Placenta').parts[0].text, 'Placenta');
  assert.equal(parseIntake('right knee tumor, right knee tumor').parts[0].text, 'right knee tumor');
  assert.equal(parseIntake('(A) Others, Left frontal tumour').parts[0].text, 'Left frontal tumour');
  // Not a repeat and not a null category: left exactly as the LIS wrote it.
  assert.equal(parseIntake('Soft tissue, right calf mass').parts[0].text, 'Soft tissue, right calf mass');
  assert.equal(parseIntake('Others').parts[0].text, 'Others');
});

test('matcher: a bare site word resolves where the corpus says it may, and stays a choice where it does not', () => {
  const one = (text, history = '') => matchParts(parseIntake(text), history, manifest)[0];
  // `match.bare` templates: the site word alone is evidence, because the rival specimen is always
  // named. Percentages are single-part rows of the 2024-2026 export naming no procedure, by test code.
  for (const text of ['antrum', 'Antrum', 'Gastric antrum', 'Body', 'Incisura', 'Angular', 'Stomach']) {
    const m = one(text);
    assert.equal(m.templateId, 'gastric_biopsy', `${text}: ${m.templateId}`);   // 157/179 biopsy
    assert.equal(m.tier, 'confident', `${text}: ${m.tier}`);
  }
  assert.equal(one('Endometrium, EA').templateId, 'endometrial_biopsy');        // 107/128 biopsy
  assert.equal(one('Thyroid, Right thyroid nodule').templateId, 'thyroid_fna'); // 125/137 cytology
  // Not flagged, and deliberately so: a bare colon segment is as likely a resection as a polyp
  // (125/162), a bare prostate as likely chips as cores (9/29), a bare cervix most often a smear.
  for (const text of ['Sigmoid', 'Ascending colon', 'Prostate', 'Cervix']) {
    assert.notEqual(one(text).tier, 'confident', `${text} should stay a choice`);
  }
  // The bonus is silence-only: name the resection and it goes away.
  assert.equal(one('Stomach, subtotal gastrectomy', 'Gastric Ca').templateId, 'gastric_carcinoma');
  assert.equal(one('Uterus and cervix, resection', 'Fibroids').templateId, 'uterus_benign');
  assert.equal(one('Thyroid, right hemithyroidectomy').templateId, 'thyroid_benign');
});

test('matcher: an organ with one routine operation beats its carcinoma twin until the history says otherwise', () => {
  const one = (text, history = '') => matchParts(parseIntake(text), history, manifest)[0];
  // A benign resection and its carcinoma twin both scored zero on a bare organ word, so the pair
  // tied and the part fell to the generic form. Every gallbladder (46 pieces) and appendix (18) in
  // the export is a surgical specimen, so the routine operation is the reading with nothing else said.
  for (const [text, id] of [['Gallbladder', 'gallbladder'], ['gallbladder, gallbladder', 'gallbladder'],
    ['Others, gallbladder', 'gallbladder'], ['Appendix', 'appendix'], ['appendix, appendix', 'appendix']]) {
    const m = one(text);
    assert.equal(m.templateId, id, `${text}: ${m.templateId}`);
    assert.equal(m.tier, 'confident', `${text}: ${m.tier}`);
  }
  // Clinical history still decides: the tie-break is only for silence, never against evidence.
  assert.equal(one('Appendix', 'Appendiceal adenocarcinoma').templateId, 'appendix_carcinoma');
  assert.equal(one('Endometrium', 'CA corpus').templateId, 'endometrial_carcinoma');
  assert.notEqual(one('Gallbladder', 'CA gallbladder').tier, 'confident');
});

test('matcher: house subsite abbreviations need a specimen word beside them', () => {
  const one = (text, history = '') => matchParts(parseIntake(text), history, manifest)[0];
  // Counted in the 2021-2026 biopsy export, where each of these appears only in colorectal context:
  // AC 10 rows, ICV 7, TC 6, DC 4, HF 2. Before this they matched no site list and every part after
  // the first fell to the generic form - an eleven-part screening colonoscopy arrived with one
  // template suggested and ten blanks.
  for (const text of ['DC polyp 1', 'AC polyp 2', 'TC polyps', 'HF polyp 1', 'ICV biopsy', 'AC cancer', 'ICV SMT', 'DC tumour']) {
    assert.equal(one(text, 'Screening for colonic polyps').templateId, 'colonic_polyp', `${text}`);
  }
  // Two letters are weak evidence, so the abbreviation only counts when the part also names what was
  // taken. In the same corpus AC is the acromioclavicular joint and an axillary clearance margin.
  for (const text of ['AC joint, excision', 'superior AC final margin', 'AC', 'DC']) {
    const m = one(text);
    assert.notEqual(m.templateId, 'colonic_polyp', `${text} is not a colonic polyp`);
    assert.notEqual(m.templateId, 'colon_resection', `${text} is not a colon resection`);
  }
  // Excluded on the same evidence: in this corpus AV is the aortic valve and an arteriovenous
  // fistula as often as the anal verge, and SC is the squamocolumnar junction, never sigmoid colon.
  // "Rectum, 2cm from AV" already matches on "Rectum", so the anal verge loses nothing. Asserted on
  // the schema rather than on behaviour, because a rival template happens to outscore the colon on
  // these phrases either way - which would let the exclusion be reverted with every test still green.
  const ambiguous = ['AV', 'SC', 'LN', 'GU', 'POD', 'IC'];
  for (const t of manifest) {
    const abbrev = t.match?.siteAbbrev || [];
    for (const a of ambiguous) {
      assert.ok(!abbrev.includes(a), `${t.id} lists ${a}, which is not a subsite in this corpus`);
    }
  }
  assert.equal(one('Rectum, 2cm from AV, biopsy').templateId, 'colonic_polyp');
  assert.notEqual(one('Aortic valve, replacement').templateId, 'colonic_polyp');
  assert.notEqual(one('Stomach, SC junction biopsy').templateId, 'colonic_polyp');
  // Every abbreviation that is declared must be short enough to need the gate; a full word here
  // would silently stop matching when the part names no specimen.
  for (const t of manifest) {
    for (const a of t.match?.siteAbbrev || []) {
      assert.ok(a.length <= 4, `${t.id}: "${a}" is a word, and belongs in match.site`);
    }
  }
  // A word boundary keeps the short forms out of longer abbreviations that share their letters.
  assert.notEqual(one('Left breast, DCIS, mastectomy', 'DCIS on core').templateId, 'colonic_polyp');
  assert.notEqual(one('Skin, left cheek, SCC, excision').templateId, 'colonic_polyp');
});

test('matcher: an eleven-part screening colonoscopy resolves every part', () => {
  const specimen = '(A) Caecal polyp, (B) DC polyp 1, (C) DC polyp 2, (D) DC polyp 3, (E) DC polyp 4, '
    + '(F) DC polyp 5, (G) DC polyp 6, (H) DC polyp 7, (I) DC polyp 8, (J) DC polyp 9 and (K) DC polyp 10';
  const parsed = parseIntake(specimen);
  assert.equal(parsed.parts.length, 11);
  const rows = matchParts(parsed, 'Colonic polyp\nScreening for colonic polyps', manifest);
  assert.equal(rows.length, 11);
  for (const r of rows) assert.equal(r.templateId, 'colonic_polyp', `(${r.label}) ${r.text}`);
  for (const r of rows) assert.equal(r.tier, 'confident', `(${r.label}) should not need a choice`);
});

test('matcher: export vocabulary that matched no site list', () => {
  const one = (text, history = '') => matchParts(parseIntake(text), history, manifest)[0];
  assert.equal(one('Caecal Polyp').templateId, 'colonic_polyp');                    // 36 pieces, 33 biopsies
  assert.equal(one('Cecal polyp').templateId, 'colonic_polyp');
  assert.equal(one('Prostate, 4 right anterior sector').templateId, 'prostate_biopsy');  // 91 pieces, all coded B3
  assert.equal(one('Prostate, 6 right posterior sector').tier, 'confident');
  assert.equal(one('Left hemithyroid').templateId, 'thyroid_benign');
  // "Angular" is the house word for the incisura and reaches the subsite pick-list, not just the template.
  const angular = one('Angular');
  assert.equal(angular.templateId, 'gastric_biopsy');
  assert.equal(matchOption(['Unspecified', 'Antrum, greater curvature', 'Incisura angularis', 'Fundus'], 'Angular'), 'Incisura angularis');
  // "Antrum" alone still refuses to choose between the two antral options.
  assert.equal(matchOption(['Antrum, greater curvature', 'Antrum, lesser curvature'], 'Antrum'), '');
});

test('matcher: every fixture part gets the expected template; >=90% top-1 and no confident miss', () => {
  let total = 0; let top1 = 0; const misses = []; const confidentWrong = [];
  for (const c of fx.cases) {
    const parsed = parseIntake(c.text);
    if (c.casePrefix !== undefined) assert.equal(parsed.casePrefix, c.casePrefix, `${c.name}: prefix`);
    if (c.history !== undefined) assert.equal(parsed.history, c.history, `${c.name}: history`);
    const matched = matchParts(parsed, parsed.history, manifest);
    assert.equal(matched.length, c.expect.length, `${c.name}: part count`);
    matched.forEach((m, i) => {
      const e = c.expect[i];
      total++;
      assert.equal(m.label, e.label, `${c.name}: label ${i}`);
      const ok = m.templateId === e.templateId && m.tier === e.tier;
      if (ok) top1++; else misses.push(`${c.name} (${m.label}) ${m.text}: got ${m.templateId}/${m.tier}, expected ${e.templateId}/${e.tier}`);
      if (m.tier === 'confident' && m.templateId !== e.templateId) confidentWrong.push(`${c.name} (${m.label})`);
      if (c.texts?.[m.label]) assert.equal(m.text, c.texts[m.label], `${c.name}: display text ${m.label}`);
    });
  }
  assert.deepEqual(confidentWrong, [], 'confident tier must never be wrong');
  assert.ok(top1 / total >= 0.9, `top-1 ${top1}/${total}\n${misses.join('\n')}`);
  assert.deepEqual(misses, [], 'all fixture parts match (tighten deliberately if a template is added)');
});

test('matcher: biopsy templates never match resections; generic is the fallback', () => {
  const lung = matchParts(parseIntake('(A) Lung, right upper lobe, resection'), 'Lung Ca', manifest)[0];
  assert.equal(lung.templateId, 'lung_carcinoma', 'the lung carcinoma resection template (Phase 7) takes a lung resection with a cancer history');
  assert.ok(!lung.candidates.some((cd) => cd.id === 'lung_biopsy' && cd.score >= 0), 'lung_biopsy is penalised for a resection');
  const kidney = matchParts(parseIntake('(A) Kidney, right, resection'), 'RCC', manifest)[0];
  assert.equal(kidney.templateId, GENERIC_ID, 'no resection template for the organ: generic');
  const gastric = matchParts(parseIntake('(A) Stomach, stomach, Resection'), 'Gastric Ca', manifest)[0];
  assert.equal(gastric.templateId, 'gastric_carcinoma', 'the gastric carcinoma resection template (Phase 11) takes a gastric resection with a cancer history');
  assert.ok(gastric.candidates.some((cd) => cd.id === 'gastric_biopsy'), 'still offered in the dropdown');
  const unknown = matchParts(parseIntake('(A) Something odd'), '', manifest)[0];
  assert.equal(unknown.templateId, GENERIC_ID);
  assert.equal(unknown.tier, 'none');
  assert.deepEqual(unknown.candidates, []);
});

test('matcher: clinical history decides between templates of the same organ', () => {
  const list = '(A) Uterus, resection';
  assert.equal(matchParts(parseIntake(list), 'Fibroids', manifest)[0].templateId, 'uterus_benign');
  assert.equal(matchParts(parseIntake(list), 'CA corpus', manifest)[0].templateId, 'endometrial_carcinoma');
  assert.equal(matchParts(parseIntake(list), 'Leiomyomas', manifest)[0].templateId, 'uterus_benign');
  const serous = matchParts(parseIntake(list), 'Serous carcinoma', manifest)[0];
  assert.equal(serous.tier, 'choose', 'a bare cancer word does not fix the primary');
  const none = matchParts(parseIntake(list), '', manifest)[0];
  assert.equal(none.tier, 'choose');
});

test('presets: a house abbreviation reaches the Site field, but only where the field offers it', async () => {
  const polyp = (await loadTemplate('colonic_polyp')).schema;
  const ibd = (await loadTemplate('ibd_biopsy')).schema;
  const site = (schema, text) => {
    const m = matchParts(parseIntake(`(A) ${text}`), 'Screening for colonic polyps', manifest)[0];
    return presetValues(schema, m, m).site;
  };
  // Matching the template was only half of it: the part still arrived with an empty Site field, so
  // the subsite had to be picked eleven times by hand on a screening colonoscopy.
  assert.equal(site(polyp, 'DC polyp 1'), 'Descending colon');
  assert.equal(site(polyp, 'AC polyp 2'), 'Ascending colon');
  assert.equal(site(polyp, 'TC polyps'), 'Transverse colon');
  assert.equal(site(polyp, 'HF polyp 1'), 'Hepatic flexure');
  // The adjective names the same option as the noun.
  assert.equal(site(polyp, 'Caecal polyp'), 'Cecum');
  assert.equal(site(polyp, 'Cecal polyp'), 'Cecum');
  assert.equal(site(polyp, 'Rectal polyp'), 'Rectum');
  // Unchanged: a full site word, and a bare organ word that names no subsite.
  assert.equal(site(polyp, 'Descending colon polyp'), 'Descending colon');
  assert.equal(site(polyp, 'Sigmoid polyp'), 'Sigmoid');
  assert.equal(site(polyp, 'Colonic polyp'), 'Colon, site not specified', 'no subsite named, so explicit unspecified rather than Sigmoid default');
  // The expansion is contained by the field: it fires only when this list offers the result. ICV is
  // on the IBD list and not on the polyp list, so the polyp form is left as unspecified for the reporter
  // to set rather than rounded to the nearest neighbouring site or defaulting to Sigmoid.
  assert.equal(site(ibd, 'ICV biopsy'), 'Ileocaecal valve');
  assert.equal(site(polyp, 'ICV polyp'), 'Colon, site not specified', 'no ileocaecal option here, so no guess to Sigmoid');
});

test('presets: the abbreviations cannot leak onto a field that means something else by them', async () => {
  const { matchOption } = await import('../src/intake.js');
  // Expanding "AC" inserts the word "colon" into the text, and two shipped lists offer a bare
  // "Colon" option - one of them a staging field. Ungated, "AC margin" on a Whipple would set
  // pancreatic tumour extension to Colon, which is a pT change. So the expansion is asserted here
  // against the real lists rather than a made-up one: these are the fields that would actually be
  // hit. A synthetic list passed this test while the gate was removed.
  const optionsOf = async (id, fieldId) => {
    const schema = (await loadTemplate(id)).schema;
    const fields = Array.isArray(schema.fields) ? schema.fields : Object.values(schema.fields || {}).flat();
    return fields.find((f) => f.id === fieldId).options;
  };
  const pancreas = await optionsOf('pancreas_carcinoma', 'tumourExtension');
  const gist = await optionsOf('gist_resection', 'tumourSite');
  assert.ok(pancreas.includes('Colon') && gist.includes('Colon'), 'the bare Colon option moved; re-point this test');
  for (const text of ['AC margin', 'DC segment', 'TC lesion', 'AC joint', 'post AC chemotherapy']) {
    assert.equal(matchOption(pancreas, text), '', `pancreas extension took "${text}"`);
    assert.equal(matchOption(gist, text), '', `GIST site took "${text}"`);
  }
  // Still works where it is meant to: a spelled-out colon does reach those same lists.
  assert.equal(matchOption(gist, 'Colon, resection'), 'Colon');
  // And a list offering only a near-miss never takes the colonic expansion.
  assert.equal(matchOption(['Ascending aorta', 'Aortic arch', 'Descending aorta'], 'DC segment'), '');
  assert.equal(matchOption(['Superior', 'Inferior', 'Medial', 'Lateral'], 'AC margin'), '');
});

test('presets: lymph node station, breast margins and generic specimen name', async () => {
  const ln = (await loadTemplate('lymph_node')).schema;
  const br = (await loadTemplate('breast_excision')).schema;
  const gen = (await loadTemplate(GENERIC_ID)).schema;
  const gb = (await loadTemplate('gastric_biopsy')).schema;
  const lung = matchParts(parseIntake(fx.cases[3].text), 'Lung Ca', manifest);
  assert.deepEqual(presetValues(ln, lung[1], lung[1]), { specimenName: 'right paratracheal LN', procedure: 'Resection' });
  assert.equal(presetValues(gen, lung[0], lung[0]).specimenName, 'Lung, right upper lobe, resection');
  const s1 = matchParts(parseIntake(fx.cases[0].text), 'CA corpus', manifest);
  assert.equal(presetValues(ln, s1[1], s1[1]).procedure, 'Sentinel lymph node biopsy');
  assert.equal(presetValues(ln, s1[1], s1[1]).specimenName, 'Left sentinel pelvic lymph node');
  assert.equal(presetValues(ln, s1[3], s1[3]).side, undefined);
  const breast = matchParts(parseIntake(fx.cases[1].text), '', manifest);
  // The line goes into "Specimen as received" as written (2026-10-10).
  assert.deepEqual(presetValues(br, breast[0], breast[0]), { side: 'Left', specimenName: 'Left 2-3H breast mass', partType: 'Breast lesion excision', site: 'Left 2-3H breast mass' });
  assert.deepEqual(presetValues(br, breast[1], breast[1]), { side: 'Left', specimenName: 'Anterior margin', partType: 'Cavity shave margin', margin: 'Anterior', marginOther: '' }, 'margin side follows the main breast part');
  const odd = matchParts(parseIntake('Breast, excision: (A) Breast lump and (B) Superolateral margin'), '', manifest);
  assert.deepEqual(presetValues(br, odd[1], odd[1]), { side: 'Not stated', specimenName: 'Superolateral margin', partType: 'Cavity shave margin', margin: 'Other', marginOther: 'superolateral' }, 'side Not stated, never the form default, when the case does not say');
  const gastric = matchParts(parseIntake(fx.cases[6].text), '', manifest);
  assert.equal(presetValues(gb, gastric[0], gastric[0]).specimenName, 'antrum', 'match.fill from the LIS detail');
  // Fixture-declared values
  for (const c of fx.cases) {
    if (!c.values) continue;
    const matched = matchParts(parseIntake(c.text), parseIntake(c.text).history, manifest);
    for (const [label, want] of Object.entries(c.values)) {
      const m = matched.find((x) => x.label === label);
      const schema = (await loadTemplate(m.templateId)).schema;
      const got = presetValues(schema, m, m);
      for (const [k, v] of Object.entries(want)) assert.equal(got[k] ?? '', v, `${c.name} (${label}).${k}`); // '' in the fixture = must stay unset
    }
  }
});

test('subsite pre-fill: option matching from the specimen text', async () => {
  const ibd = ['Terminal ileum', 'Ileocaecal valve', 'Caecum', 'Ascending colon', 'Hepatic flexure', 'Transverse colon', 'Splenic flexure', 'Descending colon', 'Sigmoid colon', 'Rectosigmoid', 'Rectum', 'Random colon'];
  assert.equal(matchOption(ibd, 'Terminal ileum, biopsy'), 'Terminal ileum');
  assert.equal(matchOption(ibd, 'TI, biopsy'), 'Terminal ileum', 'TI shorthand');
  const proc = ['Right hemicolectomy', 'Anterior resection', 'Low anterior resection', 'Abdominoperineal resection', 'Other'];
  assert.equal(matchOption(proc, 'Sigmoid colon, anterior resection'), 'Anterior resection');
  assert.equal(matchOption(proc, 'Rectum, low anterior resection'), 'Low anterior resection', 'longest option wins');
  assert.equal(matchOption(proc, 'Rectum, APR'), 'Abdominoperineal resection', 'APR shorthand');
  assert.equal(matchOption(proc, 'Rectum, LAR'), 'Low anterior resection', 'LAR shorthand');
  assert.equal(matchOption(ibd, 'Cecum, biopsy'), 'Caecum', 'spelling folded');
  assert.equal(matchOption(ibd, 'Ascending, biopsy'), 'Ascending colon', '"colon" optional in the option');
  assert.equal(matchOption(ibd, 'Rectosigmoid junction, biopsy'), 'Rectosigmoid');
  assert.equal(matchOption(ibd, 'Rectum, biopsy'), 'Rectum', 'rectum does not match rectosigmoid');
  assert.equal(matchOption(ibd, 'Random colonic biopsies'), 'Random colon');
  assert.equal(matchOption(ibd, 'Colon, biopsy'), '', 'no site named → default kept');
  const ut = ['Uterus and cervix, total hysterectomy', 'Uterus, cervix and bilateral adnexa', 'Uterus, subtotal', 'Myomectomy', 'Left tube and ovary', 'Right tube and ovary', 'Fallopian tube(s), sterilisation'];
  assert.equal(matchOption(ut, 'Uterus and appendages, TLHBSO'), 'Uterus, cervix and bilateral adnexa', 'TLHBSO / appendages shorthand');
  assert.equal(matchOption(ut, 'Uterus, cervix, bilateral tubes and ovaries, TAHBSO'), 'Uterus, cervix and bilateral adnexa');
  assert.equal(matchOption(ut, 'Uterus, TAH'), 'Uterus and cervix, total hysterectomy', 'TAH shorthand');
  assert.equal(matchOption(ut, 'Right ovary and tube, excision'), 'Right tube and ovary');
  assert.equal(matchOption(ut, 'Bilateral fallopian tubes, sterilization'), 'Fallopian tube(s), sterilisation');
  assert.equal(matchOption(ut, 'Uterus, hysterectomy'), '', 'bare hysterectomy keeps the default');
  const gastric = ['Unspecified', 'Antrum, greater curvature', 'Antrum, lesser curvature', 'Incisura angularis', 'Body, greater curvature', 'Body, lesser curvature', 'Fundus', 'Cardia'];
  assert.equal(matchOption(gastric, 'Stomach, antrum, biopsy'), '', 'curvature unknown → Unspecified');
  assert.equal(matchOption(gastric, 'Stomach, antrum GC, biopsy'), 'Antrum, greater curvature');
  assert.equal(matchOption(gastric, 'Stomach, incisura, biopsy'), 'Incisura angularis');
  assert.equal(matchOption(['Mandible', 'Maxilla'], 'Left mandibular cyst, enucleation'), 'Mandible');
  assert.equal(matchOption(['Colon, not otherwise specified', 'Sigmoid colon', 'Rectum'], 'Colon, right hemicolectomy'), '', 'unspecific options never chosen');
  // through presetValues on the real schemas
  const ibdSchema = (await loadTemplate('ibd_biopsy')).schema;
  const rows = matchParts(parseIntake(fx.cases[8].text), parseIntake(fx.cases[8].text).history, manifest);
  assert.equal(presetValues(ibdSchema, rows[1], rows[1]).site, 'Ascending colon');
  const polyp = (await loadTemplate('colonic_polyp')).schema;
  const prow = matchParts(parseIntake('(A) Ascending colon, polypectomy'), 'polyp', manifest)[0];
  assert.equal(prow.templateId, 'colonic_polyp');
  assert.equal(presetValues(polyp, prow, prow).site, 'Ascending colon');
});

test('derived title feeds the gastric site parser for every letter A–Z', () => {
  const parsed = parseIntake(fx.cases[6].text);
  const title = deriveTitle(parsed.parts);
  assert.equal(title, fx.cases[6].title);
  assert.deepEqual(parseSitesFromTitle(title), { A: 'antrum', B: 'body' });
  const many = parseIntake(fx.cases[5].text);
  const sites = parseSitesFromTitle(deriveTitle(many.parts));
  assert.equal(Object.keys(sites).length, 15);
  assert.equal(sites.O, 'Hepatoduodenal LN (12a)');
  assert.equal(deriveTitle([]), '');
  assert.equal(deriveTitle(parseIntake('(A) Omentum').parts), '(A) Omentum');
});

test('generic template prints free text in the house layout and warns when empty', async () => {
  const { generateCase } = await import('../src/engine.js');
  const t = await loadTemplate(GENERIC_ID);
  const cs = {
    schemaId: GENERIC_ID, caseTitle: '', options: { includeHeader: false }, meta: {},
    parts: [
      { label: 'A', templateId: GENERIC_ID, values: { specimenName: 'Omentum, resection', macro: '', microscopy: 'Sections show fibroadipose tissue. There is no evidence of malignancy.', diagnosis: 'NO EVIDENCE OF MALIGNANCY' } },
      { label: 'B', templateId: GENERIC_ID, values: { specimenName: 'Spleen', macro: 'Received is a spleen weighing 120 g.', microscopy: 'Sections show ', diagnosis: '' } }
    ]
  };
  const out = generateCase({ [GENERIC_ID]: t }, cs);
  assert.equal(out.diagnosis, '(A) OMENTUM, resection - NO EVIDENCE OF MALIGNANCY\n(B) SPLEEN');
  assert.equal(out.microscopy, '(A) Sections show fibroadipose tissue. There is no evidence of malignancy.');
  assert.equal(out.macro, '(B) Received is a spleen weighing 120 g.');
  assert.deepEqual(out.issues.map((i) => `${i.part}:${i.message}`), ['B:Generic part has no microscopy text.', 'B:Generic part has no diagnosis.']);
  const single = generateCase({ [GENERIC_ID]: t }, { ...cs, parts: [cs.parts[0]] });
  assert.equal(single.diagnosis, 'OMENTUM, resection - NO EVIDENCE OF MALIGNANCY', 'single part drops the letter');
});

test('pasted prostate specimen copies into Site and flows into the diagnosis line', async () => {
  const { schema } = await loadTemplate('prostate_biopsy');
  const site = (text) => {
    const row = matchParts(parseIntake(`Specimen\n${text}`), '', manifest)[0];
    assert.equal(row.templateId, 'prostate_biopsy', text);
    return presetValues(schema, row, row).specimenName || '';
  };
  // The LIS triple parses: the middle bit is the site.
  assert.equal(site('(A) Prostate, right base, biopsy'), 'Right base');
  assert.equal(site('(A) Prostate, systematic core, right lateral base, biopsy'), 'Right lateral base');
  // No trailing procedure word, so no triple — the whole pasted part is copied and tidied.
  assert.equal(site('(A) Prostate biopsy, left apex'), 'Left apex');
  assert.equal(site('(A) TRUS guided prostate biopsy, right mid'), 'Right mid');
  assert.equal(site('(A) Left apex prostatic cores'), 'Left apex');
  assert.equal(site('(A) Prostate, target 1 (left anterior), biopsy'), 'Target 1 (left anterior)');
  // Nothing but the organ and the procedure: Site stays empty rather than inventing one.
  assert.equal(site('(A) Prostate, transperineal biopsy'), '');

  const { generateCase } = await import('../src/engine.js');
  const t = await loadTemplate('prostate_biopsy');
  const build = (specimenName) => generateCase({ prostate_biopsy: t }, {
    schemaId: 'prostate_biopsy', caseTitle: '', options: { includeHeader: false, summary: false }, meta: {},
    parts: [{ label: 'A', templateId: 'prostate_biopsy', values: { specimenName, coresTotal: 2, category: 'Benign' } },
      { label: 'B', templateId: 'prostate_biopsy', values: { specimenName: 'Right base', coresTotal: 2, category: 'Benign' } }]
  }).diagnosis.split('\n')[0];
  assert.equal(build('Left apex'), '(A) PROSTATE, left apex, biopsy - NO EVIDENCE OF MALIGNANCY');
  assert.equal(build(''), '(A) PROSTATE, biopsy - NO EVIDENCE OF MALIGNANCY', 'no site, no "part a"');

  // The microscopy heading drops the site the same way, so a part with none reads "2 cores".
  const micro = (specimenName) => generateCase({ prostate_biopsy: t }, {
    schemaId: 'prostate_biopsy', caseTitle: '', options: { includeHeader: false, summary: false }, meta: {},
    parts: [{ label: 'A', templateId: 'prostate_biopsy', values: { specimenName, coresTotal: 2, category: 'Benign' } }]
  }).microscopy.split('\n')[0];
  assert.equal(micro('Left apex'), 'Left apex, 2 cores', 'single part drops the letter');
  assert.equal(micro(''), '2 cores');
});

test('matcher: Whipple phrasings route to the pancreas and ampulla synoptics', () => {
  const one = (text, history) => matchParts(parseIntake(`(A) ${text}`), history, manifest)[0];
  const panc = [
    ['Pancreas and duodenum, pancreaticoduodenectomy', 'CA pancreas'],
    ['Whipple resection', 'Pancreatic head mass'],
    ['Pancreas, head, Whipple', 'Pancreatic ductal adenocarcinoma'],
  ];
  for (const [text, history] of panc) {
    const m = one(text, history);
    assert.equal(m.templateId, 'pancreas_carcinoma', `${text}: ${m.templateId}`);
    assert.equal(m.tier, 'confident', `${text}: ${m.tier}`);
  }
  const amp = [
    ['Ampulla of Vater, pancreaticoduodenectomy', 'CA ampulla'],
    ['Ampullary carcinoma, Whipple resection', 'Ampullary carcinoma'],
    ['Periampullary tumour, Whipple', 'CA ampulla'],
  ];
  for (const [text, history] of amp) {
    const m = one(text, history);
    assert.equal(m.templateId, 'ampulla_carcinoma', `${text}: ${m.templateId}`);
    assert.equal(m.tier, 'confident', `${text}: ${m.tier}`);
  }
});

test('matcher: the other pancreatectomies route to the pancreatic synoptic and name the operation', async () => {
  const { schema } = await loadTemplate('pancreas_carcinoma');
  const one = (text, history) => matchParts(parseIntake(`(A) ${text}`), history, manifest)[0];
  const lines = [
    // [specimen line, history, procedure, spleen]
    ['Pancreas and spleen, distal pancreatectomy and splenectomy', 'PDAC', 'Distal pancreatectomy', 'Included (splenectomy)'],
    ['Distal pancreatectomy and splenectomy', 'Ca tail of pancreas', 'Distal pancreatectomy', 'Included (splenectomy)'],
    ['Pancreas, spleen-preserving distal pancreatectomy', 'Ca body of pancreas', 'Distal pancreatectomy', 'Not included (spleen-preserving)'],
    ['Pancreas, body and tail, resection', 'Ca pancreas', 'Distal pancreatectomy', undefined],
    ['Pancreas, subtotal pancreatectomy and splenectomy', 'PDAC', 'Distal pancreatectomy', 'Included (splenectomy)'],
    ['Pancreas and spleen, RAMPS', 'PDAC', 'Distal pancreatectomy', 'Included (splenectomy)'],
    ['Pancreas, total pancreatectomy, resection', 'Ca pancreas', 'Total pancreatectomy', undefined],
    ['Pancreas, central pancreatectomy', 'pancreatic body mass', 'Central pancreatectomy', undefined],
    ['Pancreas, enucleation', 'pancreatic lesion', 'Excisional biopsy (enucleation)', undefined],
    ['Pancreas, pylorus-preserving pancreaticoduodenectomy', 'Ca pancreas', 'Pylorus-preserving pancreaticoduodenectomy', undefined],
    ['Pancreas, whipple specimen, resection', 'Ca pancreas', 'Pancreaticoduodenectomy (Whipple resection)', undefined],
  ];
  for (const [text, history, procedure, spleen] of lines) {
    const m = one(text, history);
    assert.equal(m.templateId, 'pancreas_carcinoma', `${text}: ${m.templateId}`);
    assert.equal(m.tier, 'confident', `${text}: ${m.tier}`);
    const pv = presetValues(schema, m, m.candidates?.[0] || {});
    assert.equal(pv.procedure, procedure, `${text}: procedure`);
    assert.equal(pv.spleen, spleen, `${text}: spleen`);
  }
  // The LIS line is the specimen name, so the diagnosis head reads as requested (it used to keep
  // only the middle piece, "whipple specimen"); a line that is not a triple keeps the generated name.
  const whip = one('Pancreas, whipple specimen, resection', 'Ca pancreas');
  assert.equal(presetValues(schema, whip, whip.candidates?.[0] || {}).specimenName, 'Pancreas, whipple specimen, resection');
  const bare = one('Distal pancreatectomy and splenectomy', 'Ca tail of pancreas');
  assert.equal(presetValues(schema, bare, bare.candidates?.[0] || {}).specimenName, undefined);
  // "subtotal" is not "total".
  const sub = one('Pancreas, subtotal pancreatectomy', 'PDAC');
  assert.equal(presetValues(schema, sub, sub.candidates?.[0] || {}).procedure, 'Distal pancreatectomy');
  // The part of the gland written on its own reaches the site list ("Tail of pancreas"); a line that
  // names none sets no site, and the form's operation-linked default applies.
  const site = (text) => { const m = one(text, 'PDAC'); return presetValues(schema, m, m.candidates?.[0] || {}).tumourSite; };
  assert.deepEqual(site('Pancreas, tail, distal pancreatectomy'), ['Tail of pancreas']);
  assert.deepEqual(site('Pancreas, body and tail, resection'), ['Body of pancreas', 'Tail of pancreas']);
  assert.deepEqual(site('Pancreatic tail, resection'), ['Tail of pancreas']);
  assert.deepEqual(site('Pancreas, uncinate, Whipple'), ['Uncinate process']);
  assert.equal(site('Pancreas and spleen, distal pancreatectomy and splenectomy'), undefined);
  // Gated to the list that offers the expansion: a gastric body stays a gastric body.
  assert.deepEqual(matchOptions(['Antrum', 'Body', 'Fundus', 'Cardia'], 'Stomach, body, biopsy'), ['Body']);
});

test('sideOf: words, Lt / Rt, and the letter on a clock hour; nothing when unstated or both', () => {
  const cases = [
    ['breast, L11H lesion, biopsy', 'Left'], ['Breast, R2H mass, core biopsy', 'Right'], ['L 11H', 'Left'],
    ['L10-11H', 'Left'], ["R 2 o'clock", 'Right'], ['Lt 11H', 'Left'], ['Lt. breast', 'Left'], ['Rt axilla', 'Right'],
    ['Left breast, core biopsy', 'Left'], ["Right 2 O'clock 3cm FN", 'Right'], ['Parotid, right, excision', 'Right'],
    ['breast, 11H lesion, biopsy', ''], ['Breast, core biopsy', ''], ['Left breast and right axilla', ''],
    ['post-RT changes', ''], ['RT', ''], ['LN, core biopsy', ''], ['L 3 cores', ''], ['cleft', ''], ['2 H&E levels', '']
  ];
  for (const [text, side] of cases) assert.equal(sideOf(text), side, text);
});

test('clockSite: the breast site the house way, side and generic nouns out', () => {
  const cases = [
    ['L11H lesion', "11 o'clock"], ['R2H', "2 o'clock"], ['L 11H mass', "11 o'clock"], ['Lt 11H lesion', "11 o'clock"],
    ["Right 2 O'clock, 3cm FN", "2 o'clock, 3 cm FN"], ['R10-11H PA lesion', "10-11 o'clock, PA"], ['L10/11H', "10-11 o'clock"],
    ['left 11 oclock 2FN', "11 o'clock, 2 cm FN"], ["left breast 11 o\u2019clock", "11 o'clock"], ['3 cm from the nipple, 1H', "1 o'clock, 3 cm FN"],
    ['left UOQ', 'UOQ'], ['left axillary tail lesion', 'axillary tail'], ['left breast', ''], ['lesion', ''], ['', '']
  ];
  for (const [text, want] of cases) assert.equal(clockSite(text), want, text);
  assert.equal(clockSite('Left breast 11H lesion core biopsy', { tokensOnly: true }), "11 o'clock", 'not a triple: clock only');
  assert.equal(clockSite('Left breast core biopsy', { tokensOnly: true }), '');
});

test('pasted breast core: "L11H" gives the left side and the 11 o\'clock site, and the lines mirror it', async () => {
  const t = await loadTemplate('breast_biopsy');
  const { generateCase, createPart } = await import('../src/engine.js');
  const intake = (text) => {
    const row = matchParts(parseIntake(text), '', manifest)[0];
    assert.equal(row.templateId, 'breast_biopsy', text);
    return presetValues(t.schema, row, row);
  };
  assert.deepEqual(intake('breast, L11H lesion, biopsy'), { laterality: 'Left', specimenName: "11 o'clock" });
  assert.deepEqual(intake('Breast, R2H 3cm FN, core biopsy'), { laterality: 'Right', specimenName: "2 o'clock, 3 cm FN" });
  assert.deepEqual(intake("Breast, core biopsy, left 11 o'clock"), { laterality: 'Left', specimenName: "11 o'clock" }, 'not a triple');
  assert.deepEqual(intake('Left breast, core biopsy'), { laterality: 'Left' });
  // No side named: the chips stay blank rather than keeping the form's default Right.
  assert.deepEqual(intake('breast, 11H lesion, biopsy'), { laterality: '', specimenName: "11 o'clock" });

  const report = (values) => {
    const part = { ...createPart(t.schema, 0), templateId: 'breast_biopsy' };
    Object.assign(part.values, values);
    return generateCase({ breast_biopsy: t }, { schemaId: 'breast_biopsy', caseTitle: '', options: { includeHeader: false }, meta: {}, parts: [part] });
  };
  const left = report(intake('breast, L11H lesion, biopsy'));
  assert.equal(left.specimens, "Left breast, 11 o'clock, core biopsy");
  assert.equal(left.diagnosis.split('\n')[0], "BREAST, left 11 o'clock, core biopsy - FIBROADENOMA (B2)");
  assert.deepEqual(left.issues.filter((i) => /side/i.test(i.message)), []);
  const unstated = report(intake('breast, 11H lesion, biopsy'));
  assert.equal(unstated.specimens, "Breast, 11 o'clock, core biopsy");
  assert.equal(unstated.diagnosis.split('\n')[0], "BREAST, 11 o'clock, core biopsy - FIBROADENOMA (B2)");
  assert.ok(unstated.issues.some((i) => i.level === 'warn' && /Right or Left/.test(i.message)), 'the Checks panel asks for the side');
  assert.equal(report({ laterality: '', specimenName: '' }).diagnosis.split('\n')[0], 'BREAST, core biopsy - FIBROADENOMA (B2)', 'no empty comma');
  assert.equal(report({ laterality: '', category: 'LN', lnResult: 'Negative for malignancy' }).diagnosis.split('\n')[0], 'AXILLARY LYMPH NODE, core biopsy - NO EVIDENCE OF MALIGNANCY');
  assert.equal(report({}).diagnosis.split('\n')[0], 'BREAST, right, core biopsy - FIBROADENOMA (B2)', 'a part added by hand keeps the Right default');
});

test('a stated side reaches every template\'s side field (eight used to keep their default)', async () => {
  const side = async (id, text, key = 'laterality') => {
    const row = matchParts(parseIntake(text), '', manifest)[0];
    assert.equal(row.templateId, id, text);
    return presetValues((await loadTemplate(id)).schema, row, row)[key];
  };
  assert.equal(await side('salivary_benign', 'Parotid, right parotid, excision'), 'Right', 'default was Left');
  assert.equal(await side('lung_carcinoma', 'Lung, left lower lobe, lobectomy'), 'Left', 'default was Right');
  assert.equal(await side('breast_biopsy', 'Left breast, core biopsy'), 'Left', 'default was Right');
  // The CNS options are lower case; "Left" never matched them.
  assert.equal(await side('cns_biopsy', 'Brain, left frontal tumour, biopsy', 'side'), 'left', 'default was right');
  assert.equal(await side('cns_tumour', 'Brain, left frontal lesion, excision', 'side'), 'left', 'default was right');
  // The breast margin takes its side from the main part, shorthand included.
  const br = (await loadTemplate('breast_excision')).schema;
  const rows = matchParts(parseIntake('(A) Breast, L2-3H mass, excision\n(B) Anterior margin'), '', manifest);
  assert.equal(presetValues(br, rows[1], rows[1]).side, 'Left');
});

test('sideOf / sideFor: the CNS and lung spellings of a side', () => {
  const cases = [
    ['Brain, R CPA tumour', 'Right'], ['Brain, Rt temporal lesion', 'Right'], ['Brain, L sphenoidal wing', 'Left'],
    ['Lung, RLL, wedge resection', 'Right'], ['Lung, LUL wedge', 'Left'], ['Lung, L upper lobe', 'Left'],
    ['Lung, RUL and LLL', ''], ['Brain, midline posterior fossa', ''], ['Brain tumour', ''], ['L3 lesion', '']
  ];
  for (const [text, side] of cases) assert.equal(sideOf(text), side, text);
  const cns = ['', 'right', 'left', 'midline'];
  assert.equal(sideFor(cns, 'Brain, Lt frontal tumour'), 'left', 'spelt as the CNS options spell it');
  assert.equal(sideFor(cns, 'Brain, midline posterior fossa'), 'midline');
  assert.equal(sideFor([...cns, 'bilateral'], 'bilateral frontal lesions'), 'bilateral');
  assert.equal(sideFor(['Right', 'Left', 'Not specified'], 'Lung, LLL'), 'Left');
  assert.equal(sideFor(['Right', 'Left', 'Not specified'], 'Lung, midline'), '', 'midline only where the list offers it');
});

test('site words: a CNS lobe by its adjective and a lung lobe by its abbreviation, only onto an option the list offers', async () => {
  const opts = async (id, field) => (await loadTemplate(id)).schema.fields.find((f) => f.id === field).options;
  const bx = await opts('cns_biopsy', 'site');
  const cases = [
    ['Brain, left temporal tumour', 'Temporal lobe'], ['right occipital lesion', 'Occipital lobe'], ['R CPA tumour', 'Cerebellopontine angle'],
    ['left cerebellar lesion', 'Cerebellum'], ['pituitary tumour', 'Sellar'], ['suprasellar mass', 'Suprasellar'], ['brain stem lesion', 'Brainstem'],
    ['left sphenoid wing mass', 'Sphenoid wing'], ['parafalcine meningioma', 'Falx'],
    // Two lobes run together, a sinus, a bone, the scalp or the organ alone name no option: left for the pathologist.
    ['fronto-parietal tumour', ''], ['frontal sinus', ''], ['temporal bone', ''], ['occipital scalp lesion', ''], ['Brain', '']
  ];
  for (const [text, want] of cases) assert.equal(matchOption(bx, text), want, text);
  const tu = await opts('cns_tumour', 'site');
  assert.equal(matchOption(tu, 'right sphenoid wing meningioma'), 'Sphenoidal ridge');
  assert.equal(matchOption(tu, 'pituitary tumour'), 'Sellar region');
  assert.equal(matchOption(tu, 'trans-sphenoidal excision'), '', 'the approach is not the site');
  assert.equal(matchOption(tu, 'left insular glioma'), 'Insula');
  const lobes = await opts('lung_carcinoma', 'lobes');
  assert.deepEqual(matchOptions(lobes, 'Lung, RLL, wedge resection'), ['Lower lobe']);
  assert.deepEqual(matchOptions(lobes, 'Lung, right upper and middle lobes, bilobectomy'), ['Upper lobe', 'Middle lobe']);
  assert.deepEqual(matchOptions(lobes, 'Lung, lingular nodule'), ['Lingula']);
  assert.deepEqual(matchOptions(lobes, 'Lung, left, pneumonectomy'), []);
  const proc = await opts('lung_carcinoma', 'procedure');
  assert.equal(matchOption(proc, 'Lung, LLL wedge'), 'Wedge resection');
  assert.equal(matchOption(proc, 'Lung, completion left upper lobe'), 'Completion lobectomy');
  assert.equal(matchOption(proc, 'Lung, right lower lobectomy'), 'Lobectomy');
  assert.equal(matchOption(proc, 'Lung, wedge biopsy'), '', 'a wedge biopsy is not a wedge resection');
  // The expansion is gated on the list: "upper" means nothing to a list without Upper lobe.
  assert.equal(matchOption(['Upper lip', 'Lower lip'], 'upper lip lesion'), 'Upper lip');
});

test('pasted CNS and lung parts: the lines print the site the request names, or none, with a Checks prompt', async () => {
  const { generateCase, createPart } = await import('../src/engine.js');
  const run = async (id, text, clinical = '') => {
    const t = await loadTemplate(id);
    const part = { ...createPart(t.schema, 0), templateId: id };
    if (text !== null) {
      const row = matchParts(parseIntake(text), clinical, manifest)[0];
      Object.assign(part.values, presetValues(t.schema, row, row));
    }
    const out = generateCase({ [id]: t }, { schemaId: id, caseTitle: '', options: { includeHeader: false }, meta: {}, parts: [part] });
    return { head: out.diagnosis.split('\n')[0].split(' - ')[0], values: part.values, checks: out.issues.filter((i) => i.level === 'warn').map((i) => i.message) };
  };
  const ask = /^Choose the (site|side|lobe)|^Choose Right or Left/;
  let r = await run('cns_biopsy', 'Brain, left temporal tumour', 'Glioma');
  assert.equal(r.head, 'BRAIN, left temporal lobe, stereotactic biopsy', 'was "BRAIN, right frontal lobe"');
  assert.deepEqual(r.checks.filter((m) => ask.test(m)), []);
  r = await run('cns_biopsy', 'Brain', 'Glioma');
  assert.equal(r.head, 'BRAIN, stereotactic biopsy', 'no site and no side printed');
  assert.ok(r.checks.some((m) => /^Choose the site/.test(m)));
  r = await run('cns_biopsy', 'Brain, temporal lesion', 'Glioma');
  assert.equal(r.head, 'BRAIN, temporal lobe, stereotactic biopsy');
  assert.ok(r.checks.some((m) => /^Choose the side/.test(m)), 'a paired site with no side asks for it');
  r = await run('cns_biopsy', 'Brain, posterior fossa tumour', 'Medulloblastoma');
  assert.deepEqual(r.checks.filter((m) => ask.test(m)), [], 'a midline site does not ask for a side');
  r = await run('cns_tumour', 'Brain, right occipital lesion, excision', 'Glioma');
  assert.equal(r.head, 'BRAIN, right occipital lobe, craniotomy and excision');
  r = await run('cns_tumour', 'Brain tumour', 'Glioma');
  assert.equal(r.values.site, '');
  assert.ok(r.checks.some((m) => /^Choose the site/.test(m)));
  r = await run('cns_biopsy', null);
  assert.match(r.head, /^BRAIN, right frontal lobe, /, 'cns_biopsy: a part added by hand keeps its defaults');
  assert.deepEqual(r.checks.filter((m) => ask.test(m)), [], 'cns_biopsy: and asks nothing');
  r = await run('cns_tumour', null);
  assert.equal(r.head, 'BRAIN, craniotomy and excision', 'cns_tumour: starts neutral blank without fabricating right frontal lobe');
  assert.ok(r.checks.some((m) => /^Choose the site/.test(m)), 'cns_tumour: prompts for site until chosen');

  r = await run('lung_carcinoma', 'Lung, left lower lobe, lobectomy');
  assert.equal(r.head, 'LUNG, left lower lobe, lobectomy', 'was "LUNG, left upper lobe"');
  r = await run('lung_carcinoma', 'Lung, RLL, wedge resection');
  assert.equal(r.head, 'LUNG, right lower lobe, wedge resection', 'was "LUNG, right upper lobe, lobectomy"');
  r = await run('lung_carcinoma', 'Lung, LUL wedge');
  assert.equal(r.head, 'LUNG, left upper lobe, wedge resection');
  r = await run('lung_carcinoma', 'Lung');
  assert.equal(r.head, 'LUNG, lobectomy');
  assert.ok(r.checks.some((m) => /^Choose Right or Left/.test(m)) && r.checks.some((m) => /^Choose the lobe/.test(m)));
  r = await run('lung_carcinoma', 'Lung, left pneumonectomy');
  assert.equal(r.head, 'LUNG, left, pneumonectomy');
  assert.deepEqual(r.checks.filter((m) => ask.test(m)), [], 'a pneumonectomy has no lobe to ask for');
  r = await run('lung_carcinoma', null);
  assert.equal(r.head, 'LUNG, right upper lobe, lobectomy', 'a part added by hand keeps its defaults');
  assert.deepEqual(r.checks.filter((m) => ask.test(m)), []);
});

test('frozen CNS and lung parts take their site and side, and the CNS line opens with the organ', async () => {
  const t = await loadTemplate('frozen_section');
  const { generateCase, createPart } = await import('../src/engine.js');
  const read = (text) => presetValues(t.schema, parseIntake(text).parts[0], {});
  const head = (values) => {
    const part = { ...createPart(t.schema, 0), templateId: 'frozen_section' };
    Object.assign(part.values, values);
    return generateCase({ frozen_section: t }, { schemaId: 'frozen_section', caseTitle: '', options: { includeHeader: false }, meta: {}, parts: [part] }).diagnosis.split(' - ')[0];
  };
  let v = read('Brain, left temporal tumour, frozen section');
  assert.equal(v.scenario, CNS_FS);
  assert.equal(v.cnsSite, 'Temporal lobe');
  assert.equal(v.cnsSide, 'left');
  assert.equal(head(v), 'BRAIN, left temporal lobe, biopsy x frozen section');
  assert.equal(read('Brain, right cerebellar lesion').cnsSite, 'Cerebellum', '"Brain" on the list does not tie with the site');
  assert.equal(read('Brain, right CPA tumour').cnsSite, 'Cerebellopontine angle');
  v = read('Brain, frozen section');
  assert.equal(v.cnsSite, undefined, 'the organ alone keeps the default Brain');
  assert.equal(head(v), 'BRAIN, biopsy x frozen section');
  assert.equal(head(read('Pituitary tumour')), 'PITUITARY, biopsy x frozen section');
  v = read('Lung, RLL wedge, frozen section');
  assert.equal(v.scenario, 'Lung wedge / nodule');
  assert.deepEqual([v.luSide, v.luLobe, v.luSpecimen], ['Right', 'Lower lobe', 'Wedge excision']);
  assert.equal(read('Lung, RUL nodule').cnsSite, undefined, 'the CNS rule stays inside the CNS scenario');
  // The lobe adjective alone is a CNS part unless the line names a surface or a node.
  for (const [text, want] of [['Left parietal lesion', CNS_FS], ['Right frontal tumour', CNS_FS], ['Parietal pleura nodule', 'Lung wedge / nodule'],
    ['Occipital scalp lesion', 'Nodule / mass'], ['Temporal artery', ''], ['Frontal sinus mucosa', '']]) {
    assert.equal(frozenScenario(text), want, text);
  }
});

// The frozen ovary and sentinel sides were never read from the request (2026-09-24): on the 2021-2026 frozen
// export 36 of 40 pasted sentinel parts named a side and none printed it. A request that names none leaves
// the field blank, the line names no side, and Checks asks. The fields default to blank, so a part added by
// hand gets the same prompt.
test('frozen ovary and sentinel parts take their side from the request, or none with a Checks prompt', async () => {
  const t = await loadTemplate('frozen_section');
  const { generateCase, createPart } = await import('../src/engine.js');
  const read = (text) => presetValues(t.schema, parseIntake(text).parts[0], {});
  const report = (values) => {
    const part = { ...createPart(t.schema, 0), templateId: 'frozen_section' };
    Object.assign(part.values, values);
    return generateCase({ frozen_section: t }, { schemaId: 'frozen_section', caseTitle: '', options: { includeHeader: false }, meta: {}, parts: [part] });
  };
  const sidePrompts = (r) => r.issues.filter((i) => /^Choose Right/.test(i.message)).map((i) => i.field);
  let v = read('Left SLN 1, frozen section');
  assert.equal(v.scenario, 'Sentinel lymph node');
  assert.equal(v.slnSide, 'Left');
  let r = report(v);
  assert.equal(r.diagnosis.split(' - ')[0], 'LYMPH NODE, left SLN 1, excision x frozen section', 'was "LYMPH NODE, SLN 1"');
  assert.deepEqual(sidePrompts(r), []);
  assert.equal(read('Right axillary sentinel lymph node').slnSide, 'Right');
  v = read('Sentinel lymph node');
  assert.equal(v.slnSide, undefined);
  r = report(v);
  assert.equal(r.diagnosis.split(' - ')[0], 'LYMPH NODE, SLN 1, excision x frozen section');
  assert.deepEqual(sidePrompts(r), ['slnSide']);
  v = read('Right ovary, cystectomy');
  assert.equal(v.scenario, 'Ovarian / adnexal mass');
  assert.equal(v.ovSide, 'Right');
  assert.deepEqual(sidePrompts(report(v)), []);
  assert.equal(read('Bilateral ovarian masses').ovSide, 'Bilateral');
  v = read('Ovarian mass');
  assert.equal(v.ovSide, undefined);
  assert.deepEqual(sidePrompts(report(v)), ['ovSide']);
  v = read('Left ureteric margin, frozen section');
  assert.deepEqual([v.ovSide, v.slnSide], [undefined, undefined], 'the rules stay inside their scenarios');
  assert.deepEqual([createPart(t.schema, 0).values.ovSide, createPart(t.schema, 0).values.slnSide], ['', '']);
});

// Phase 63 (2026-10-10, pulled by the user): the lab writes a cavity shave margin "Breast, left superior
// margin". It opened Generic, and a part switched to the excision form kept the right / superior defaults.
test('breast margins in the lab\'s form open the margin part with the side and margin from the line', async () => {
  const br = (await loadTemplate('breast_excision')).schema;
  const route = (text, history = '') => matchParts(parseIntake(text), history, manifest);
  const fill = (row, schema = br) => presetValues(schema, row, schema.id === row.templateId ? row : { ...row, templateId: schema.id, role: null });
  const one = (text, history) => { const [r] = route(text, history); return { id: r.templateId, tier: r.tier, role: r.role, ...fill(r) }; };
  const margin = (side, name, specimenName, other = '') => ({ id: 'breast_excision', tier: 'confident', role: 'breast_margin', side, specimenName, partType: 'Cavity shave margin', margin: name, marginOther: other });

  assert.deepEqual(one('Breast, left superior margin'), margin('Left', 'Superior', 'Breast, left superior margin'));
  const pair = route('(A) Breast, left superior margin, excision (B) Breast, left inferior margin, excision');
  assert.deepEqual(pair.map((r) => [r.templateId, r.tier, fill(r).side, fill(r).margin, fill(r).specimenName]), [
    ['breast_excision', 'confident', 'Left', 'Superior', 'Breast, left superior margin, excision'],
    ['breast_excision', 'confident', 'Left', 'Inferior', 'Breast, left inferior margin, excision']]);
  assert.deepEqual(one('Breast, superior margin', 'Left breast carcinoma'), margin('Left', 'Superior', 'Breast, superior margin'), 'side from the history');
  assert.deepEqual(one('Breast, superior margin'), margin('Not stated', 'Superior', 'Breast, superior margin'), 'no side anywhere: Not stated');
  assert.deepEqual(one('Lt breast superior margin'), margin('Left', 'Superior', 'Lt breast superior margin'));
  assert.deepEqual(one('Breast, L sup margin'), margin('Left', 'Superior', 'Breast, L sup margin'));
  assert.deepEqual(one('Breast, superior margin (L lumpectomy)'), margin('Left', 'Superior', 'Breast, superior margin (L lumpectomy)'));
  assert.deepEqual(one('Breast, superior margin, left breast mass'), margin('Left', 'Superior', 'Breast, superior margin, left breast mass'));
  assert.deepEqual(one('Breast, right new medial margin, re-excision'), margin('Right', 'Medial', 'Breast, right new medial margin, re-excision'));
  assert.deepEqual(one('Breast, posterior (deep) margin', 'Right breast IDC'), margin('Right', 'Posterior', 'Breast, posterior (deep) margin'));
  assert.deepEqual(one('Left superomedial margin', 'Left breast carcinoma'), margin('Left', 'Other', 'Left superomedial margin', 'superomedial'), 'no side word in the margin name');
  assert.deepEqual(one('Breast, left deep margin'), margin('Left', 'Other', 'Breast, left deep margin', 'deep'));
  const wle = route('(A) Right breast, wide local excision (B) Left superior margin');
  assert.equal(fill(wle[1]).side, 'Left', 'the line\'s own side beats the case\'s');

  // A side and a direction with no breast anywhere is rarely a breast margin in the exports: it stays
  // Generic, and picked onto the breast form by hand it is still read as the margin it names.
  const [bare] = route('Left superior margin');
  assert.equal(bare.templateId, GENERIC_ID);
  assert.deepEqual(fill(bare, br), { side: 'Left', specimenName: 'Left superior margin', partType: 'Cavity shave margin', margin: 'Superior', marginOther: '' });

  // Not hijacked: a frozen section margin, and a lesion excision that names its margins to orient it.
  assert.equal(route('Breast, left superior margin, frozen section')[0].templateId, 'frozen_section');
  assert.equal(route('(A) Left breast mass, wide local excision (B) Superior margin for frozen section')[1].templateId, 'frozen_section');
  const oriented = route('Left breast mass, WLE, superior margin short stitch')[0];
  assert.notEqual(oriented.role, 'breast_margin');
  assert.equal(fill(oriented, br).partType, 'Breast lesion excision');
  assert.equal(breastMarginLine('Superior margin, FS'), false);
  assert.deepEqual(readBreastMargin('Breast, left and right superior margins'), { margin: false, side: '', name: '', other: '' }, 'plural margins: not one margin specimen');
  assert.deepEqual(readBreastMargin('Breast, right superior margin, L 3H'), { margin: true, side: '', name: 'Superior', other: '' }, 'two sides named: none taken');
});

test('Win 4: non-sentinel axillary / breast / intramammary lymph nodes open on Breast criteria unless melanoma', async () => {
  const ln = (await loadTemplate('lymph_node')).schema;
  // Positive cases: non-sentinel axillary, breast, intramammary -> Breast; groin + vulva -> Vulva.
  assert.equal(nodeCriteria('Left axillary lymph nodes, dissection'), 'Breast');
  assert.equal(nodeCriteria('Lymph node, right axillary, excision'), 'Breast');
  assert.equal(nodeCriteria('Left intramammary lymph node, excision'), 'Breast');
  assert.equal(nodeCriteria('Right breast lymph node, excision'), 'Breast');
  assert.equal(sentinelCriteria('Left intramammary SLN'), 'Breast');
  assert.equal(nodeCriteria('Right inguinofemoral lymph node dissection', 'SCC vulva'), 'Vulva');

  // Negative guards: melanoma anywhere suppresses Breast; maxillary never matches \baxill; other non-sentinel nodes stay undefined.
  assert.equal(nodeCriteria('Left axillary lymph nodes, dissection', 'melanoma left forearm'), undefined);
  assert.equal(nodeCriteria('Left axillary lymph node, excision', '', '(A) Skin, left arm melanoma\n(B) Left axillary lymph node, excision'), undefined);
  assert.equal(nodeCriteria('Left intramammary lymph node', 'malignant melanoma'), undefined);
  assert.equal(nodeCriteria('Left maxillary lymph node, excision'), undefined, 'maxillary must never match \\baxill');
  assert.equal(nodeCriteria('Left neck lymph node, dissection'), undefined);
  assert.equal(nodeCriteria('Left pelvic lymph node, resection', 'CA corpus'), undefined);
  assert.equal(nodeCriteria('Lymph node, right paratracheal LN, resection', 'Lung Ca'), undefined);
  assert.equal(nodeCriteria('Right inguinofemoral lymph node dissection'), undefined);

  // End-to-end presetValues through matchParts.
  const pre = (text, history = '') => {
    const row = matchParts(parseIntake(text), history, manifest)[0];
    assert.equal(row.templateId, 'lymph_node', text);
    return presetValues(ln, row, row);
  };
  assert.equal(pre('Left axillary lymph nodes, dissection').criteria, 'Breast');
  assert.equal(pre('Left axillary lymph nodes, dissection').procedure, 'Dissection');
  assert.equal(pre('Left intramammary lymph node, excision').criteria, 'Breast');
  assert.equal('criteria' in pre('Left axillary lymph nodes, dissection', 'melanoma left arm'), false);
  assert.equal('criteria' in pre('Left maxillary lymph node, excision'), false);
});

test('Win 3a: frozen sentinel node site never stays on Breast for non-breast sites, and slnLabel keeps axillary / anatomical labels', async () => {
  const t = await loadTemplate('frozen_section');
  const { generateCase, createPart } = await import('../src/engine.js');
  const { slnSummary } = await import('../generators/frozen.js');

  // Unit checks for frozenSlnSite across every site option and negative guards.
  assert.deepEqual(frozenSlnSite('Left axillary SLN 1', 'melanoma left forearm'), { site: 'Skin (melanoma)', other: '' });
  assert.deepEqual(frozenSlnSite('Left groin SLN 1', 'melanoma of the vulva'), { site: 'Skin (melanoma)', other: '' });
  assert.deepEqual(frozenSlnSite('Left SLN 1', '', '(A) Skin, left thigh melanoma, WLE\n(B) Left SLN 1'), { site: 'Skin (melanoma)', other: '' });
  assert.deepEqual(frozenSlnSite('Vulva, left SLN 1'), { site: 'Vulva', other: '' });
  assert.deepEqual(frozenSlnSite('Left groin SLN 1', 'vulval SCC'), { site: 'Vulva', other: '' });
  assert.deepEqual(frozenSlnSite('Left SLN 1', '', '(A) Vulva, wide local excision\n(B) Left SLN 1'), { site: 'Vulva', other: '' });
  assert.deepEqual(frozenSlnSite('Penile SLN 1'), { site: 'Penis', other: '' });
  assert.deepEqual(frozenSlnSite('Right inguinal SLN 1', 'penile carcinoma'), { site: 'Penis', other: '' });
  assert.deepEqual(frozenSlnSite('Left SLN 1', 'SCC penis'), { site: 'Penis', other: '' });
  assert.deepEqual(frozenSlnSite('Left pelvic SLN 1', 'CA cervix'), { site: 'Cervix', other: '' });
  assert.deepEqual(frozenSlnSite('Right obturator SLN', 'cervical cancer'), { site: 'Cervix', other: '' });
  assert.deepEqual(frozenSlnSite('Left SLN 1', 'CA cervix', '(A) Uterus, radical hysterectomy\n(B) Left SLN 1'), { site: 'Cervix', other: '' });
  assert.deepEqual(frozenSlnSite('Left pelvic SLN 1', 'CA corpus'), { site: 'Endometrium', other: '' });
  assert.deepEqual(frozenSlnSite('Para-aortic SLN', 'endometrial carcinoma'), { site: 'Endometrium', other: '' });
  assert.deepEqual(frozenSlnSite('Left SLN 1', 'uterine cancer'), { site: 'Endometrium', other: '' });
  // Cervical lymph node / neck / oral cavity -> Oral cavity / head and neck (NEVER Cervix).
  for (const line of ['Left cervical SLN 1', 'Right cervical lymph node, sentinel', 'Left neck SLN 1',
    'Right submandibular SLN', 'Left submental SLN', 'Right parotid SLN', 'Floor of mouth, left SLN']) {
    assert.deepEqual(frozenSlnSite(line), { site: 'Oral cavity / head and neck', other: '' }, line);
  }
  for (const hist of ['SCC tongue', 'buccal SCC', 'oral cavity carcinoma', 'head and neck SCC']) {
    assert.deepEqual(frozenSlnSite('Left SLN 1', hist), { site: 'Oral cavity / head and neck', other: '' }, hist);
  }
  // Unqualified groin / pelvic -> Other ('Groin' / 'Pelvic'), never Breast.
  assert.deepEqual(frozenSlnSite('Left groin SLN 1'), { site: 'Other', other: 'Groin' });
  assert.deepEqual(frozenSlnSite('Right inguinal SLN'), { site: 'Other', other: 'Groin' });
  assert.deepEqual(frozenSlnSite('Left femoral SLN', 'CA breast'), { site: 'Other', other: 'Groin' });
  assert.deepEqual(frozenSlnSite('Left pelvic SLN 1'), { site: 'Other', other: 'Pelvic' });
  assert.deepEqual(frozenSlnSite('Right obturator SLN'), { site: 'Other', other: 'Pelvic' });
  assert.deepEqual(frozenSlnSite('Left external iliac SLN'), { site: 'Other', other: 'Pelvic' });
  assert.deepEqual(frozenSlnSite('Para-aortic SLN'), { site: 'Other', other: 'Pelvic' });
  // Breast / axillary / unqualified SLN -> Breast (including negative guards).
  assert.deepEqual(frozenSlnSite('Left axillary SLN 1'), { site: 'Breast', other: '' });
  assert.deepEqual(frozenSlnSite('Left axillary SLN 1', 'previous hysterectomy'), { site: 'Breast', other: '' });
  assert.deepEqual(frozenSlnSite('Left SLN 1'), { site: 'Breast', other: '' });
  assert.deepEqual(frozenSlnSite('Left SLN 1', 'previous hysterectomy', '(A) Left breast, WLE\n(B) Left SLN 1'), { site: 'Breast', other: '' });
  assert.deepEqual(frozenSlnSite('Left SLN 1', 'on oral tamoxifen'), { site: 'Breast', other: '' }, 'non-anatomical "oral" does not trigger head & neck');

  // Unit checks for frozenSlnLabel.
  assert.equal(frozenSlnLabel('Left axillary SLN 1', 'Left'), 'axillary SLN 1');
  assert.equal(frozenSlnLabel('Right axillary sentinel lymph node', 'Right'), 'axillary sentinel lymph node');
  assert.equal(frozenSlnLabel('Left groin SLN 1', 'Left'), 'groin SLN 1');
  assert.equal(frozenSlnLabel('Left SLN 2', 'Left'), 'SLN 2');
  assert.equal(frozenSlnLabel('Left SLN 1, frozen section', 'Left'), 'SLN 1');
  assert.equal(frozenSlnLabel('Lymph node, left axillary SLN 1, excision', 'Left'), 'axillary SLN 1');
  assert.equal(frozenSlnLabel('Sentinel lymph node', ''), '', 'bare phrase stays untouched');

  // End-to-end presetValues + generated report on frozen_section.
  const read = (text, history = '', caseText = '') => presetValues(t.schema, parseIntake(text).parts[0], { history, caseText });
  const head = (values) => {
    const part = { ...createPart(t.schema, 0), templateId: 'frozen_section' };
    Object.assign(part.values, values);
    return generateCase({ frozen_section: t }, { schemaId: 'frozen_section', caseTitle: '', options: { includeHeader: false }, meta: {}, parts: [part] }).diagnosis.split(' - ')[0];
  };
  let v = read('Left axillary SLN 1');
  assert.equal(v.slnSide, 'Left');
  assert.equal(v.slnSite, 'Breast');
  assert.equal(v.slnLabel, 'axillary SLN 1');
  assert.equal(head(v), 'LYMPH NODE, left axillary SLN 1, excision x frozen section');

  v = read('Right axillary sentinel lymph node');
  assert.equal(v.slnSide, 'Right');
  assert.equal(v.slnSite, 'Breast');
  assert.equal(v.slnLabel, 'axillary sentinel lymph node');
  assert.equal(head(v), 'LYMPH NODE, right axillary sentinel lymph node, excision x frozen section');

  v = read('Left groin SLN 1');
  assert.equal(v.slnSide, 'Left');
  assert.equal(v.slnSite, 'Other');
  assert.equal(v.slnSiteOther, 'Groin');
  assert.equal(v.slnLabel, 'groin SLN 1');
  assert.equal(head(v), 'LYMPH NODE, left groin SLN 1, excision x frozen section');
  assert.equal(slnSummary({ ...createPart(t.schema, 0).values, ...v }), null, 'groin SLN never links as a breast sentinel node');

  v = read('Left SLN 2');
  assert.equal(v.slnSide, 'Left');
  assert.equal(v.slnLabel, 'SLN 2');
  assert.equal(head(v), 'LYMPH NODE, left SLN 2, excision x frozen section');

  v = read('Left SLN 1');
  assert.equal(v.slnLabel, 'SLN 1');
  v = read('Sentinel lymph node');
  assert.equal(v.slnLabel, undefined);
  assert.equal(v.slnSite, 'Breast');

  v = read('Left axillary SLN 1', 'melanoma left arm');
  assert.equal(v.slnSite, 'Skin (melanoma)');
  assert.equal(v.slnLabel, 'axillary SLN 1');

  v = read('Left cervical SLN 1');
  assert.equal(v.slnSite, 'Oral cavity / head and neck');
  assert.equal(v.slnLabel, 'cervical SLN 1');
});

test('Win 3b: unsided pasted breast Ca, DCIS and phyllodes preset Not specified and warn in Checks', async () => {
  const { generateCase, createPart } = await import('../src/engine.js');
  for (const id of ['breast_carcinoma', 'breast_dcis', 'phyllodes']) {
    const t = await loadTemplate(id);
    // Schema default stays Left for hand-added parts (zero golden-fixture drift).
    assert.equal(t.schema.fields.find((f) => f.id === 'laterality').default, 'Left', `${id}: schema default kept`);
    assert.equal(t.schema.match.sideFromText, true, `${id}: sideFromText enabled`);

    // Unsided pasted line -> laterality: 'Not specified', no "not specified" in heads, Checks warns.
    const unsidedPreset = presetValues(t.schema, parseIntake('Breast, mastectomy').parts[0], {});
    assert.equal(unsidedPreset.laterality, 'Not specified', `${id}: unsided paste must not keep Left`);
    const part = { ...createPart(t.schema, 0), templateId: id };
    Object.assign(part.values, unsidedPreset);
    const out = generateCase({ [id]: t }, { schemaId: id, caseTitle: '', options: { includeHeader: false }, meta: {}, parts: [part] });
    assert.doesNotMatch(out.specimens, /not specified|left|right/i, `${id}: specimen head omits side`);
    assert.doesNotMatch(out.diagnosis.split(' - ')[0], /not specified|left|right/i, `${id}: diagnosis head omits side`);
    assert.match(out.synoptic, /- Specimen laterality: Not specified/, `${id}: synoptic prints Not specified`);
    assert.ok(out.issues.some((i) => i.level === 'warn' && i.field === 'laterality' && /^Choose Right or Left/.test(i.message)), `${id}: Checks warns to choose side`);

    // Sided pasted line -> takes stated side, no laterality warning.
    const rightPreset = presetValues(t.schema, parseIntake('Right breast, wide local excision').parts[0], {});
    assert.equal(rightPreset.laterality, 'Right', `${id}: stated Right`);
    const rightPart = { ...createPart(t.schema, 0), templateId: id };
    Object.assign(rightPart.values, rightPreset);
    const rightOut = generateCase({ [id]: t }, { schemaId: id, caseTitle: '', options: { includeHeader: false }, meta: {}, parts: [rightPart] });
    assert.ok(!rightOut.issues.some((i) => i.field === 'laterality' && /^Choose Right or Left/.test(i.message)), `${id}: no laterality prompt when side stated`);

    // Hand-added part (no preset) keeps Left default with no laterality prompt.
    const hand = { ...createPart(t.schema, 0), templateId: id };
    const handOut = generateCase({ [id]: t }, { schemaId: id, caseTitle: '', options: { includeHeader: false }, meta: {}, parts: [hand] });
    assert.equal(hand.values.laterality, 'Left', `${id}: hand-added default Left`);
    assert.ok(!handOut.issues.some((i) => i.field === 'laterality' && /^Choose Right or Left/.test(i.message)), `${id}: hand-added has no laterality prompt`);
  }
});

test('Win 3c: CNS LIS triples keep the organ in specimenName while 2-part lines leave specimenName blank', async () => {
  const { generateCase, createPart } = await import('../src/engine.js');
  const bx = await loadTemplate('cns_biopsy');
  const tu = await loadTemplate('cns_tumour');

  const run = (t, text) => {
    const row = parseIntake(text).parts[0];
    const preset = presetValues(t.schema, row, {});
    const part = { ...createPart(t.schema, 0), templateId: t.schema.id };
    Object.assign(part.values, preset);
    const out = generateCase({ [t.schema.id]: t }, { schemaId: t.schema.id, caseTitle: '', options: { includeHeader: false }, meta: {}, parts: [part] });
    return { preset, specimens: out.specimens, head: out.diagnosis.split('\n')[0].split(' - ')[0] };
  };

  // cns_biopsy LIS triple: from "siteDetail" keeps "Brain, left temporal tumour" -> generator appends procedure.
  const bxTriple = run(bx, 'Brain, left temporal tumour, biopsy');
  assert.equal(bxTriple.preset.specimenName, 'Brain, left temporal tumour');
  assert.equal(bxTriple.preset.side, 'left');
  assert.equal(bxTriple.preset.site, 'Temporal lobe');
  assert.equal(bxTriple.specimens, 'Brain, left temporal tumour, stereotactic biopsy');
  assert.equal(bxTriple.head, 'BRAIN, left temporal lobe, stereotactic biopsy');

  // cns_biopsy 2-part lines (no triple detail): specimenName stays blank so generated line prints as before.
  const bxTwo = run(bx, 'Brain, left temporal tumour');
  assert.equal(bxTwo.preset.specimenName, undefined);
  assert.equal(bxTwo.specimens, 'Brain, left temporal lobe, stereotactic biopsy');
  assert.equal(run(bx, 'Brain, biopsy').preset.specimenName, undefined);

  // cns_tumour LIS triple: from "triple" keeps full tidied triple verbatim.
  const tuTriple = run(tu, 'Brain, right occipital lesion, excision');
  assert.equal(tuTriple.preset.specimenName, 'Brain, right occipital lesion, excision');
  assert.equal(tuTriple.preset.side, 'right');
  assert.equal(tuTriple.preset.site, 'Occipital lobe');
  assert.equal(tuTriple.specimens, 'Brain, right occipital lesion, excision');
  assert.equal(tuTriple.head, 'BRAIN, right occipital lobe, craniotomy and excision');

  // cns_tumour 2-part lines (no triple detail): specimenName stays blank.
  assert.equal(run(tu, 'Brain, right occipital lesion').preset.specimenName, undefined);
  assert.equal(run(tu, 'Brain tumour').preset.specimenName, undefined);
  assert.equal(run(tu, 'Brain, excision').preset.specimenName, undefined);
});

test('biopsy location preservation: cervical, colonic polyp, IBD and sibling biopsies', async () => {
  const { generateCase, createPart } = await import('../src/engine.js');
  const { parseHarvest } = await import('../src/lisbridge.js');

  const runPart = async (id, text, history = '', opts = {}) => {
    const t = await loadTemplate(id);
    const parsed = parseIntake(text);
    const rows = matchParts(parsed, history, manifest);
    const r = rows[0];
    const pv = presetValues(t.schema, r, { ...r, templateId: id });
    const part = { ...createPart(t.schema, 0), label: r.label, templateId: id };
    Object.assign(part.values, pv);
    const out = generateCase({ [id]: t }, { schemaId: id, caseTitle: '', options: { includeHeader: false, summary: false, ...opts }, meta: {}, parts: [part] });
    return { row: r, preset: pv, dx: out.diagnosis.split('\n')[0] };
  };

  // Exact user cervical case via LIS capture
  const cap = parseHarvest([
    '<<<ACCESSION>>>', '26BX036521', '',
    '<<<HISTORY>>>', 'Dysplasia of cervix uteri', 'LSIL and hrHPV (16)', '',
    '<<<SPECIMEN>>>', "(A) Cervix 5 o'clock, (B) Cervix 11 o'clock and (C) Cervix 2 o'clock", '',
    '<<<MACRO>>>', '(Specimen received in formalin)', '(A) All embedded, 2 pieces, 5 x 1 mm to 3 x 2 mm. 1 cassette, tan, soft.'
  ].join('\n'));
  const cxParsed = parseIntake(cap.fields.specimen);
  const cxRows = matchParts(cxParsed, cap.fields.clinical, manifest);
  assert.deepEqual(cxRows.map((r) => [r.label, r.templateId, r.tier]), [
    ['A', 'cervical_biopsy', 'confident'],
    ['B', 'cervical_biopsy', 'confident'],
    ['C', 'cervical_biopsy', 'confident']
  ]);
  const cx = await loadTemplate('cervical_biopsy');
  const cxParts = cxRows.map((r) => {
    const part = { ...createPart(cx.schema, 0), label: r.label, templateId: 'cervical_biopsy' };
    Object.assign(part.values, presetValues(cx.schema, r, r));
    return part;
  });
  const cxOut = generateCase({ cervical_biopsy: cx }, { schemaId: 'cervical_biopsy', caseTitle: '', options: { includeHeader: false, summary: false }, meta: {}, parts: cxParts });
  assert.deepEqual(cxOut.diagnosis.split('\n'), [
    "(A) CERVIX, cervical biopsy at 5 o'clock - NO EVIDENCE OF SQUAMOUS INTRAEPITHELIAL LESION OR MALIGNANCY",
    "(B) CERVIX, cervical biopsy at 11 o'clock - NO EVIDENCE OF SQUAMOUS INTRAEPITHELIAL LESION OR MALIGNANCY",
    "(C) CERVIX, cervical biopsy at 2 o'clock - NO EVIDENCE OF SQUAMOUS INTRAEPITHELIAL LESION OR MALIGNANCY"
  ]);

  // Cervical variants, excision tie-break guard, and bare Cervix guard
  for (const [line, wantSite] of [
    ["Cervix, 5 o'clock, punch biopsy", "5 o'clock"],
    ["Cervical biopsy at 5 o'clock", "5 o'clock"],
    ['Cervix 5H', '5H'],
    ['Cervix, anterior lip', 'anterior lip'],
    ["Cervix, 6 o'clock, polyp", "6 o'clock"]
  ]) {
    const res = await runPart('cervical_biopsy', line, 'Dysplasia of cervix uteri');
    assert.equal(res.preset.specimenName, wantSite, line);
    assert.ok(res.dx.includes(`at ${wantSite}`), `${line}: ${res.dx}`);
  }
  assert.equal(matchParts(parseIntake("Cervix, LEEP, suture at 12 o'clock"), 'HSIL', manifest)[0].templateId, 'cervical_excision');
  assert.notEqual(matchParts(parseIntake('Cervix'), '', manifest)[0].tier, 'confident');

  // Colonic polyp locations & no fabricated Sigmoid
  for (const [line, wantSite, wantCustom, wantHead] of [
    ['Colon, 30 cm from anal verge, biopsy', 'Colon, site not specified', '30 cm from anal verge', 'COLON, 30 cm from anal verge, polypectomy'],
    ['Colon, 40 cm from anal verge, polyp', 'Colon, site not specified', '40 cm from anal verge, polyp', 'COLON, 40 cm from anal verge, polyp, polypectomy'],
    ['Sigmoid colon polyp 1', 'Sigmoid', 'polyp 1', 'SIGMOID, polyp 1, polypectomy'],
    ['Sigmoid colon polyp 2', 'Sigmoid', 'polyp 2', 'SIGMOID, polyp 2, polypectomy'],
    ['Rectum 8 cm from anal verge, biopsy', 'Rectum', '8 cm from anal verge', 'RECTUM, 8 cm from anal verge, polypectomy'],
    ['Colon, right, biopsy', 'Colon, site not specified', 'right', 'COLON, right, polypectomy'],
    ['DC polyp 1', 'Descending colon', 'polyp 1', 'DESCENDING COLON, polyp 1, polypectomy'],
    ['ICV polyp', 'Colon, site not specified', 'ICV polyp', 'COLON, ICV polyp, polypectomy'],
    ['Colonic polyp', 'Colon, site not specified', undefined, 'COLON, Colon polyp, polypectomy']
  ]) {
    const res = await runPart('colonic_polyp', line, 'Colonoscopy, polyps');
    assert.equal(res.preset.site, wantSite, `${line} site`);
    assert.equal(res.preset.customSpecimen, wantCustom, `${line} customSpecimen`);
    assert.ok(res.dx.startsWith(`${wantHead} - `), `${line} dx: ${res.dx}`);
  }

  // IBD biopsy locations & no broken empty comma or fabricated Rectum
  for (const [line, wantSite, wantDetail, wantHead] of [
    ['Colon 30cm', '', '30cm', 'COLON, 30cm, biopsy'],
    ['Colon 20cm', '', '20cm', 'COLON, 20cm, biopsy'],
    ['Sigmoid colon, ulcer edge, biopsy', 'Sigmoid colon', 'ulcer edge', 'COLON, sigmoid colon (ulcer edge), biopsy'],
    ['Right colon, biopsy', '', 'right', 'COLON, right, biopsy'],
    ['Rectum 10 cm, biopsy', 'Rectum', '10 cm', 'RECTUM (10 cm), biopsy']
  ]) {
    const res = await runPart('ibd_biopsy', line, 'Colitis');
    assert.equal(res.preset.site, wantSite, `${line} site`);
    assert.equal(res.preset.specimenDetail, wantDetail, `${line} specimenDetail`);
    assert.ok(res.dx.startsWith(`${wantHead} - `), `${line} dx: ${res.dx}`);
  }

  // Sibling biopsy templates
  const duo = await runPart('duodenal_biopsy', 'Duodenum D2');
  assert.ok(duo.dx.startsWith('DUODENUM, D2, biopsy - '), duo.dx);
  const oes = await runPart('oesophageal_biopsy', 'Oesophagus 35 cm');
  assert.ok(oes.dx.startsWith('OESOPHAGUS, 35 cm, biopsy - '), oes.dx);
  const lung = await runPart('lung_biopsy', 'Lung RLL transbronchial biopsy');
  assert.ok(lung.dx.startsWith('LUNG, RLL, transbronchial biopsy - '), lung.dx);
  const liv = await runPart('liver_lesion_biopsy', 'Liver segment 6 lesion biopsy');
  assert.ok(liv.dx.startsWith('LIVER, segment 6 lesion, biopsy - '), liv.dx);
  const npc = await runPart('nasopharyngeal_biopsy', 'Nasopharynx, left fossa of Rosenmuller, biopsy');
  assert.equal(npc.preset.site, 'Left fossa of Rosenmüller');
  assert.ok(npc.dx.startsWith('NASOPHARYNX, left fossa of Rosenmuller, biopsy - '), npc.dx);
});
