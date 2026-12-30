// Comprehensive regression sweep for Priorities 1–4 across all affected templates:
//   - Priority 1A: FNA & cytology wrong-side / wrong-site defaults (thyroid, salivary, LN, effusion, breast, pancreas)
//   - Priority 1B: Cancer resection hardcoded sites (melanoma, rhabdomyosarcoma, ewing_sarcoma) & unsided ovarian_cyst
//   - Priority 2:  Skin excision vs skin_cyst hijacking, soft_tissue_benign vs bone_joint, renal_biopsy, ectopic, meningioma
//   - Priority 3:  Dropped site/laterality & duplicate words (jaw_cyst, turbt, liver_benign, nail_digit)
//   - Priority 4:  Widened AI extraction SITE_TEXT_ID_RE guardrails in src/aiextract.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIntake, matchParts, presetValues } from '../src/intake.js';
import { createCase, createPart, generate, normalisePart, applyLinkedDefaults } from '../src/engine.js';
import { loadAll, loadManifest } from '../src/registry.js';
import { vetExtractedFields } from '../src/aiextract.js';

const registry = await loadAll();
const manifest = await loadManifest();

function runLine(line, history = '') {
  const parsed = parseIntake(line);
  const row = matchParts(parsed, history, manifest)[0];
  const entry = registry[row.templateId];
  assert.ok(entry, `template loaded for ${row.templateId}`);
  const part = createPart(entry.schema, 0);
  const preset = presetValues(entry.schema, row, row);
  const before = { ...part.values };
  Object.assign(part.values, preset);
  for (const k of Object.keys(preset)) applyLinkedDefaults(entry.schema, part, k, before[k], preset);
  normalisePart(entry.schema, part);
  const cs = createCase(entry.schema, 1);
  cs.parts[0] = { ...cs.parts[0], values: part.values, lis: line };
  const out = generate(entry.schema, entry.generator, cs);
  return { row, preset, values: part.values, out, dx1: (out.diagnosis || '').split('\n')[0] };
}

function forceTemplate(id, line, history = '') {
  const entry = registry[id];
  const parsed = parseIntake(line);
  const row = matchParts(parsed, history, manifest)[0];
  const match = row.templateId === id ? row : { ...row, templateId: id, role: null };
  const part = createPart(entry.schema, 0);
  const preset = presetValues(entry.schema, row, match);
  const before = { ...part.values };
  Object.assign(part.values, preset);
  for (const k of Object.keys(preset)) applyLinkedDefaults(entry.schema, part, k, before[k], preset);
  normalisePart(entry.schema, part);
  const cs = createCase(entry.schema, 1);
  cs.parts[0] = { ...cs.parts[0], values: part.values, lis: line };
  const out = generate(entry.schema, entry.generator, cs);
  return { row, preset, values: part.values, out, dx1: (out.diagnosis || '').split('\n')[0] };
}

// ---------- Priority 1A: FNA & cytology ----------

test('Priority 1A: FNA and cytology templates preserve exact laterality/site and never invent defaults', () => {
  const tLeft = runLine('Left thyroid nodule, FNA');
  assert.deepEqual([tLeft.row.templateId, tLeft.row.tier], ['thyroid_fna', 'confident']);
  assert.equal(tLeft.values.specimenName, 'left nodule');
  assert.match(tLeft.out.specimens, /^Thyroid, left nodule,/);
  assert.doesNotMatch(tLeft.dx1, /\bright\b/i);

  const tUnsided = runLine('Thyroid nodule, FNA');
  assert.equal(tUnsided.values.specimenName, '');
  assert.doesNotMatch(tUnsided.dx1, /\b(left|right)\b/i);

  const tTriple = runLine('Thyroid, left lobe nodule, FNA');
  assert.equal(tTriple.values.specimenName, 'left lobe nodule');
  assert.match(tTriple.out.specimens, /^Thyroid, left lobe nodule,/);

  const sRight = runLine('Right parotid mass, FNA');
  assert.deepEqual([sRight.row.templateId, sRight.row.tier], ['salivary_fna', 'confident']);
  assert.equal(sRight.values.specimenName, 'right parotid');
  assert.match(sRight.out.specimens, /^Salivary gland, right parotid,/);
  assert.doesNotMatch(sRight.dx1, /\bleft\b/i);

  const sUnsided = runLine('Salivary gland mass, FNA');
  assert.equal(sUnsided.values.specimenName, '');
  assert.doesNotMatch(sUnsided.dx1, /\b(left|right|parotid)\b/i);

  const lnLeft = runLine('Left supraclavicular lymph node, FNA');
  assert.deepEqual([lnLeft.row.templateId, lnLeft.row.tier], ['lymph_node_fna', 'confident']);
  assert.equal(lnLeft.values.specimenName, 'left supraclavicular');
  assert.match(lnLeft.out.specimens, /^Lymph node, left supraclavicular,/);
  assert.doesNotMatch(lnLeft.dx1, /\b(right|cervical)\b/i);

  const lnUnsided = runLine('Lymph node, FNA');
  assert.equal(lnUnsided.values.specimenName, '');
  assert.doesNotMatch(lnUnsided.dx1, /\b(left|right|cervical)\b/i);

  const efLeft = runLine('Left pleural fluid, cytology');
  assert.deepEqual([efLeft.row.templateId, efLeft.row.tier], ['effusion_cytology', 'confident']);
  assert.equal(efLeft.values.specimenType, 'Pleural fluid');
  assert.equal(efLeft.values.specimenName, 'left');
  assert.equal(efLeft.out.specimens, 'Pleural fluid, left');

  const efAsc = runLine('Ascitic fluid, cytology');
  assert.equal(efAsc.values.specimenType, 'Peritoneal (ascitic) fluid');
  assert.equal(efAsc.values.specimenName, '');
  assert.equal(efAsc.out.specimens, 'Peritoneal fluid, ascitic');
  assert.doesNotMatch(efAsc.dx1, /\b(pleural|left|right)\b/i);

  const efPeri = runLine('Pericardial fluid, tap');
  assert.equal(efPeri.values.specimenType, 'Pericardial fluid');
  assert.equal(efPeri.values.specimenName, '');
  assert.doesNotMatch(efPeri.dx1, /\b(pleural|left|right)\b/i);

  const brUnsidedClock = runLine('Left breast, FNA');
  assert.equal(brUnsidedClock.values.side, 'Left');
  assert.equal(brUnsidedClock.values.specimenName, '');
  assert.doesNotMatch(brUnsidedClock.dx1, /2 o'clock/i);

  const brClock = runLine("Right breast 3 o'clock, FNA");
  assert.equal(brClock.values.side, 'Right');
  assert.equal(brClock.values.specimenName, "3 o'clock");

  const pancBare = runLine('Pancreas, EUS-FNA');
  assert.equal(pancBare.values.specimenName, '');
  assert.doesNotMatch(pancBare.dx1, /head mass/i);

  const pancTail = runLine('Pancreatic tail cyst, EUS-FNA');
  assert.equal(pancTail.values.specimenName, 'tail cyst');
  assert.match(pancTail.dx1, /tail cyst/i);
});

// ---------- Priority 1B: Cancer resections & ovarian cyst ----------

test('Priority 1B: melanoma, rhabdomyosarcoma, ewing_sarcoma, and ovarian_cyst do not invent default sites/sides', () => {
  const melSole = runLine('Left sole melanoma, wide local excision', 'Melanoma');
  assert.deepEqual([melSole.row.templateId, melSole.row.tier], ['melanoma', 'confident']);
  assert.match(melSole.dx1, /SKIN \(LEFT SOLE\), wide local excision:/);

  const melArm = runLine('Right upper arm melanoma, wide local excision', 'Melanoma');
  assert.deepEqual([melArm.row.templateId, melArm.row.tier], ['melanoma', 'confident']);
  assert.match(melArm.dx1, /SKIN \(RIGHT UPPER ARM\), wide local excision:/);

  const melBare = runLine('Skin melanoma, wide local excision', 'Melanoma');
  assert.equal(melBare.values.site, '');
  assert.equal(melBare.out.specimens, 'Skin, wide local excision');
  assert.doesNotMatch(melBare.dx1, /BACK|SKIN \(SKIN\)/i);

  const rms = runLine('Left orbit, excision', 'Rhabdomyosarcoma');
  assert.deepEqual([rms.row.templateId, rms.row.tier], ['rhabdomyosarcoma', 'confident']);
  assert.match(rms.dx1, /^LEFT ORBIT,/);
  assert.doesNotMatch(rms.dx1, /PARATESTICULAR/i);

  const ewing = runLine('Right humerus, resection', 'Ewing sarcoma');
  assert.deepEqual([ewing.row.templateId, ewing.row.tier], ['ewing_sarcoma', 'confident']);
  assert.match(ewing.dx1, /^RIGHT HUMERUS,/);
  assert.doesNotMatch(ewing.dx1, /DISTAL FEMUR/i);

  const ovUnsided = runLine('Ovary, cystectomy');
  assert.equal(ovUnsided.row.templateId, 'ovarian_cyst');
  assert.equal(ovUnsided.values.side, 'Not stated');
  assert.doesNotMatch(ovUnsided.dx1, /\b(left|right)\b/i);

  const ovLeft = runLine('Left ovary, cystectomy');
  assert.equal(ovLeft.values.side, 'Left');
  assert.match(ovLeft.dx1, /\bleft ovarian cyst\b/i);
});

// ---------- Priority 2: Routing & hijacking ----------

test('Priority 2: skin_excision beats skin_cyst on BCC/KA and handles body-site benign skin lesions', () => {
  for (const [line, hist, wantSite] of [
    ['Left cheek BCC, excision', 'BCC', 'left cheek'],
    ['Left cheek keratoacanthoma, excision', 'KA', 'left cheek'],
    ['Left temple seborrhoeic keratosis, excision', 'SK', 'left temple'],
    ['Right forearm dermatofibroma, excision', 'Dermatofibroma', 'right forearm'],
    ['Right forearm pyogenic granuloma, excision', 'Pyogenic granuloma', 'right forearm']
  ]) {
    const r = runLine(line, hist);
    assert.deepEqual([r.row.templateId, r.row.tier], ['skin_excision', 'confident'], line);
    assert.equal(r.values.specimenName, wantSite, line);
    assert.doesNotMatch(r.dx1, /seb cyst|EPIDERMAL CYST/i, line);
  }
  const naevus = runLine('Left calf naevus, excision', 'Pigmented lesion');
  assert.deepEqual([naevus.row.templateId, naevus.row.tier], ['melanocytic_excision', 'confident']);
  assert.equal(naevus.values.specimenName, 'left calf');
});

test('Priority 2: soft_tissue_benign handles Baker cyst, bursa, schwannoma, myxoma, Dupuytren with negative guards', () => {
  for (const [line, hist] of [
    ['Right knee Baker cyst, excision', 'Baker cyst'],
    ['Left elbow olecranon bursa, excision', 'Bursitis'],
    ['Right forearm schwannoma, excision', 'Schwannoma'],
    ['Left calf intramuscular myxoma, excision', 'Myxoma'],
    ['Right palm Dupuytren contracture, fasciectomy', 'Dupuytren']
  ]) {
    const r = runLine(line, hist);
    assert.deepEqual([r.row.templateId, r.row.tier], ['soft_tissue_benign', 'confident'], line);
    assert.notEqual(r.row.templateId, 'bone_joint', line);
  }

  for (const [line, badId] of [
    ['Acoustic schwannoma, CPA, excision', 'soft_tissue_benign'],
    ['Left atrial myxoma, excision', 'soft_tissue_benign'],
    ['Oral pyogenic granuloma, excision', 'skin_excision'],
    ['Ovarian dermoid cyst, excision', 'skin_cyst']
  ]) {
    const m = matchParts(parseIntake(line), '', manifest)[0];
    assert.notEqual(m.templateId, badId, `${line} should not route to ${badId}`);
  }
});

test('Priority 2: history-gated routing for renal_biopsy, fallopian_tube_ectopic, and meningioma', () => {
  const rbLeft = runLine('Left kidney, medical biopsy', 'Glomerulonephritis');
  assert.deepEqual([rbLeft.row.templateId, rbLeft.row.tier], ['renal_biopsy', 'confident']);
  assert.equal(rbLeft.values.laterality, 'Left');

  const rbUnsided = runLine('Kidney, medical biopsy', 'Nephrotic syndrome');
  assert.deepEqual([rbUnsided.row.templateId, rbUnsided.row.tier], ['renal_biopsy', 'confident']);
  assert.equal(rbUnsided.values.laterality, 'Not specified');

  const rm = matchParts(parseIntake('Right kidney mass, biopsy'), 'Renal mass', manifest)[0];
  assert.equal(rm.templateId, 'renal_mass_biopsy');

  const ectLeft = runLine('Left fallopian tube, salpingectomy', 'Ectopic pregnancy');
  assert.deepEqual([ectLeft.row.templateId, ectLeft.row.tier], ['fallopian_tube_ectopic', 'confident']);
  assert.equal(ectLeft.values.side, 'Left');

  const ectRight = runLine('Right fallopian tube, salpingectomy', 'Ectopic pregnancy');
  assert.deepEqual([ectRight.row.templateId, ectRight.row.tier], ['fallopian_tube_ectopic', 'confident']);
  assert.equal(ectRight.values.side, 'Right');

  const tubePlain = matchParts(parseIntake('Left fallopian tube, salpingectomy'), '', manifest)[0];
  assert.equal(tubePlain.templateId, 'uterus_benign');

  const mngRight = runLine('Right frontal lobe, resection', 'Meningioma');
  assert.deepEqual([mngRight.row.templateId, mngRight.row.tier], ['meningioma', 'confident']);
  assert.equal(mngRight.values.laterality, 'Right');
  assert.equal(mngRight.values.site, 'Cerebral convexity');

  const mngLeft = runLine('Left parietal lobe, resection', 'Meningioma');
  assert.deepEqual([mngLeft.row.templateId, mngLeft.row.tier], ['meningioma', 'confident']);
  assert.equal(mngLeft.values.laterality, 'Left');

  const mngBx = matchParts(parseIntake('Frontal lobe biopsy'), 'Meningioma', manifest)[0];
  assert.notEqual(mngBx.templateId, 'meningioma');
});

// ---------- Priority 3: Dropped site/laterality & duplicate words ----------

test('Priority 3: jaw_cyst, turbt, liver_benign keep site/laterality and nail_digit collapses duplicate toe', () => {
  const max = runLine('Right maxilla radicular cyst, enucleation', 'Periapical cyst');
  assert.equal(max.row.templateId, 'jaw_cyst');
  assert.match(max.dx1, /^MAXILLA, right, enucleation/i);

  const mand = runLine('Left mandible dentigerous cyst, enucleation', 'Dentigerous cyst');
  assert.equal(mand.row.templateId, 'jaw_cyst');
  assert.match(mand.dx1, /^MANDIBLE, left, enucleation/i);

  const tb = runLine('Posterior wall bladder tumour, TURBT', 'Bladder tumour');
  assert.equal(tb.row.templateId, 'turbt');
  assert.equal(tb.values.site, 'posterior wall');
  assert.equal(tb.dx1, 'URINARY BLADDER, posterior wall tumour, TURBT - NO EVIDENCE OF DYSPLASIA OR MALIGNANCY');

  const lv = runLine('Segment 4b hepatic haemangioma, wedge resection', 'Haemangioma');
  assert.equal(lv.row.templateId, 'liver_benign');
  assert.equal(lv.values.segment, 'segment 4b');
  assert.match(lv.dx1, /^LIVER, segment 4b, wedge resection/i);

  const toe = runLine('Right great toe ingrown toenail, excision', 'IGTN');
  assert.equal(toe.row.templateId, 'nail_digit');
  assert.match(toe.dx1, /^NAIL, right great toe, excision/);
  assert.doesNotMatch(toe.dx1, /\btoe\s+toe\b/i);

  // Sanity check that forced templates match too
  assert.match(forceTemplate('jaw_cyst', 'Right maxilla radicular cyst, enucleation').dx1, /right/i);
});

// ---------- Priority 4: AI extraction SITE_TEXT_ID_RE guardrails ----------

test('Priority 4: vetExtractedFields protects custom/alternate site text fields from template echoes and laterality loss', () => {
  const protectedIds = ['customSpecimen', 'specimenDetail', 'biopsySite', 'siteOther', 'tumourSiteOther', 'noduleSite'];
  const schema = {
    id: 'mock_site_test',
    name: 'Mock organ form',
    label: 'Mock organ',
    shortName: 'Mock · biopsy',
    organ: 'COLON',
    style: { british: true },
    layout: { macroFields: protectedIds },
    fields: [
      { id: 'customSpecimen', label: 'Specimen', type: 'text', default: '' },
      { id: 'specimenDetail', label: 'Detail', type: 'text', default: '' },
      { id: 'biopsySite', label: 'Biopsy site', type: 'text', default: '' },
      { id: 'siteOther', label: 'Site (other)', type: 'text', default: '' },
      { id: 'tumourSiteOther', label: 'Tumour site (other)', type: 'text', default: '' },
      { id: 'noduleSite', label: 'Nodule site', type: 'text', default: '' }
    ]
  };

  for (const id of protectedIds) {
    const echo = vetExtractedFields({
      fields: [
        { id, value: 'Mock organ form', evidence: 'echo' },
        { id, value: 'COLON', evidence: 'organ' }
      ]
    }, schema, { label: 'A', values: { [id]: '' } });
    assert.equal(echo.applied.length, 0, `${id} rejects template/organ echoes`);
    assert.equal(echo.skipped, 2, `${id} counts skipped echoes`);

    const dropped = vetExtractedFields({
      fields: [{ id, value: 'upper pole', evidence: 'Right upper pole' }]
    }, schema, { label: 'A', values: { [id]: 'right upper pole' } });
    assert.equal(dropped.applied.length, 0, `${id} refuses to drop laterality`);
    assert.equal(dropped.skipped, 1, `${id} counts skipped laterality drop`);

    const ok = vetExtractedFields({
      fields: [{ id, value: 'left upper pole', evidence: 'Left upper pole' }]
    }, schema, { label: 'A', values: { [id]: '' } });
    assert.equal(ok.applied.length, 1, `${id} accepts valid site with laterality`);
    assert.equal(ok.applied[0].after, 'left upper pole');
  }
  assert.ok(JSON.parse(readFileSync('./templates/manifest.json', 'utf8')).templates.length >= 147);
});
