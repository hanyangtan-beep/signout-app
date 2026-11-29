import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseFrozenBatch, buildFrozenBatchCase, standardiseDimensions, splitMultiPartFrozenDx, buildFrozenBatchAiPrompt, parseFrozenBatchAiReply, vetFrozenBatchAiReply } from '../src/frozenbatch.js';
import { generateCase, applyPreset } from '../src/engine.js';
import frozen, { marginOrgan, pairTemplate, stageable, isSkinFrozen } from '../generators/frozen.js';
import skinexcision from '../generators/skinexcision.js';

const frozenSchema = JSON.parse(fs.readFileSync(new URL('../schemas/frozen_section.json', import.meta.url), 'utf8'));
const skinSchema = JSON.parse(fs.readFileSync(new URL('../schemas/skin_excision.json', import.meta.url), 'utf8'));
const templates = {
  frozen_section: { schema: frozenSchema, generator: frozen },
  skin_excision: { schema: skinSchema, generator: skinexcision }
};

const SAMPLE_34 = `Specimen number 26BX30466. Specimen label: skin left breast 6H skin margin. Received an ellipse of skin measuring 1.3 by 0.4 cm in area and up to 0.5 cm thick. A stitch marks the tumour side. The stitch side is inked blue. The non-stitch side is inked black. Serially sectioned in a bread loaf fashion, all embedded in one block.

Specimen number 26BX30466. Specimen label: left breast 11H skin margin excision. Received fresh. An ellipse of skin measures 2 by 0.4 cm in area and up to 0.3 cm thick. A stitch marks the tumour side. The stitch side is inked blue. The non-stitched side is inked black. Serially sectioned in a bread loaf fashion, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX30467, sublabel A. Specimen label: left infraclavicular incisional biopsy skin. An ellipse of skin measures 1.1 by 0.5 by 0.2 cm. No orientation is given. The deep surface is inked black. Serially sectioned in a bread loaf fashion, all embedded in one block, subsequently converted to paraffin block.

Specimen number 26BX30467B. Skin left parasternal incisional biopsy. Received fresh. A piece of skin tissue measures 0.8 by 0.2 by 0.2 cm. No lesion is observed grossly. The deep surface is inked black. Serially sectioned, all embedded in one block.

Specimen number 26BX30468, sublabel A. Right lateral skin excision. An ellipse of skin with a stitch marking the tumour side. It measures 3 by 0.3 cm in area and up to 0.2 cm thick. The stitched side is inked blue. The non-stitched side is inked black.

Specimen number 26BX30468, sublabel B. Right medial skin excision. Received fresh. An ellipse of skin measures 3.5 by 0.2 by 0.2 cm. A stitch marks the tumour side. The non-stitch side is inked black.

Specimen number 26BX30468, sublabel C. Right inferior skin excision. Received fresh. An ellipse of skin measures 2.5 by 0.2 by 0.2 cm. A stitch marks the tumour side. The tumour side is inked blue. The non-tumour side is inked black. Serially sectioned, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX30468, sublabel D. Right superior skin excision. Received fresh. An ellipse of skin with a stitch marking the tumour side. The stitch side is inked blue. The non-stitch side is inked black. Serially sectioned, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX30473, sublabel A. Superior margin. Received a flat piece of fibroadipose tissue measuring 2 by 2 cm in area and up to 0.5 cm thick. A stitch marks the tumour side. A photo is taken. The stitch side is inked blue. The non-stitch side is inked black. All embedded in two frozen blocks, subsequently converted to paraffin blocks.

Specimen number 26BX30473, sublabel B. Inferior margin. Received a piece of fibroadipose tissue measuring 1 by 0.3 by 0.3 cm. One side has been stitched. The stitched side is inked blue. The non-stitched side is inked black. Serially sectioned in a bread loaf fashion, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX30473, sublabel C. Medial margin, right breast. Received fresh. A piece of fibroadipose tissue with a stitch on one side. The stitch side is inked blue. The non-stitch side is inked black. Serially sectioned in a bread loaf fashion, all embedded in two frozen blocks, subsequently converted to paraffin blocks.

Specimen number 26BX30473, sublabel D. Lateral margin, right breast. Received fresh. A piece of fibroadipose tissue measures 2 by 0.6 by 0.3 cm. A stitch marks the tumour side. Tumour side inked blue. Non-tumour side inked black. Serially sectioned, all embedded in two frozen blocks, subsequently converted to paraffin blocks.

Specimen number 26BX30473, sublabel E. Anterior margin, right breast. Received fresh. A piece of fibroadipose tissue with a stitch on one side. It measures 1.5 by 0.6 by 0.3 cm. The stitched side is inked blue. The non-stitched side is inked black. Serially sectioned, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX30474, sublabel A. Right axillary SLN one. Received fresh. A piece of fibroadipose tissue measuring 2 by 0.7 by 0.5 cm. The lymph node within measures approximately 1.5 cm in dimension.

Specimen number 26BX30474B. Right axillary marked lymph node. Received fresh. A piece of fibroadipose tissue measuring 2 by 1 by 0.8 cm. A lymph node is identified within, measuring 1 cm across. A metallic marker is identified within. Serially sectioned, all embedded in two frozen blocks, subsequently converted to paraffin blocks.

Specimen number 26BX30474, sublabel C. Right axillary SLN two. Received fresh. A piece of fibroadipose tissue measures 0.7 by 0.2 by 0.2 cm, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX30474, sublabel D. Right axillary SLN three. Received fresh. A piece of fibroadipose tissue measures 0.3 by 0.3 by 0.2 cm, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX30482. Specimen label: left superior skin margin excision. Received fresh. A piece of skin tissue which has been stitched marking the tumour side. It measures 2.5 by 0.2 by 0.5 cm. The stitch side is inked blue. The non-stitched side is inked black. Serially sectioned in a bread loaf fashion, all embedded in two frozen blocks, subsequently converted to paraffin blocks.

Specimen number 26BX30524, sublabel A. Left SLN one lymph node. Received fresh. A piece of fibroadipose tissue containing one lymph node. It measures 2 by 1 by 0.5 cm, and the lymph node within measures 0.7 cm across. The fatty tissue is stripped off. The lymph node is bisected, all embedded in two blocks. Block one: one bisected lymph node. Block two: fatty tissue.

Specimen number 26BX30524B. Specimen label: left SLN two lymph node. Received fresh. A piece of fibroadipose tissue measuring 2 by 1.5 by 0.5 cm. The lymph node within measures 0.7 cm across. The fatty tissue is stripped off. The lymph node is bisected, all embedded in two blocks. Block one: one bisected lymph node. Block two: fatty tissue.

Specimen number 26BX30524C. Specimen label: left SLN three lymph node. Received fresh. A large piece of fibroadipose tissue measures 3.5 by 3 by 1 cm. An enlarged lymph node is identified within, measuring 2.5 by 1 by 1 cm. The fatty tissue is stripped off. Serially sectioned, all embedded in three blocks. Blocks one and two: lymph node. Block three: fibrofatty tissue.

Specimen number 26BX30524, sublabel D. Left SLN four lymph node excision. Received fresh. A piece of fibroadipose tissue measuring 1.5 by 0.7 by 0.5 cm. The fatty tissue is stripped off, revealing a lymph node measuring 0.5 cm across. The lymph node is bisected, all embedded in one block, subsequently converted to paraffin block.

Specimen number 26BX31727. Specimen label: left RMT soft tissue. Received fresh two pieces of whitish tissue. They measure 0.3 x 0.2 x 0.2 cm and 0.4 x 0.2 x 0.2 cm.

Specimen number 26BX31728. Specimen label: left buccal soft tissue. Received fresh two pieces of whitish tissue. The larger piece measures 1.1 x 0.3 x 0.3 cm, and the smaller piece measures 0.5 x 0.2 x 0.2 cm. All embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX31735. Specimen label: lung left upper lobe wedge resection. Received fresh a wedge of lung tissue measuring 7 x 3 x 3 cm. It has been cut open prior to submission with an incision line measuring 4 cm long. The pleural surface appears smooth. A firm subpleural nodule is noted. The nodule measures approximately 1.3 cm across and comes to within 0.5 cm of the margin. One representative plot for frozen section, subsequently converted to paraffin section.

Specimen number 26BX31750. Specimen label: tissue on medial pterygoid. Received fresh a piece of cauterised tan coloured tissue measuring 0.5 x 0.2 x 0.2 cm. All embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX31753. Specimen label: soft tissue on TPS. Received fresh a piece of cauterised tan coloured tissue measuring 0.9 x 0.7 x 0.3 cm. All embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX31754. Specimen label: tissue under pterygoid plate. Received an irregular piece of tan coloured tissue measuring 2 x 1 x 0.3 cm. All embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX31809. Specimen label: right nasal BCC, stitch at superior. Received a circular piece of skin tissue with a stitch marking superior at twelve o'clock. The specimen measures 1.1 cm from twelve to six o'clock, 1.1 cm from three to nine o'clock, and 0.5 cm from superficial to deep. The twelve o'clock margin is inked blue. The six o'clock margin is inked black. Grossly, a nodule is seen on the skin surface spanning 0.7 cm from twelve to six o'clock, 0.6 cm from three to nine o'clock. It comes to within 0.2 cm of the peripheral margins. Block one: one slab from twelve to six o'clock. Block two: three o'clock. Block three: nine o'clock. Block four: one to two o'clock. Block five: four to five o'clock. Block six: seven to eight o'clock. Block seven: ten to eleven o'clock. All embedded in seven blocks.

Specimen number 26BX31812. Specimen label: left duct margin. Received fresh a piece of dried mucosa measuring 0.6 x 0.2 x 0.1 cm. All embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX32839. Specimen label: kidney graft kidney BX exploration. Continued two cores of tissue, whitish tissue measuring 1.2 x 1 x 1 cm and 1.5 x 1 x 1 cm, all embedded in one frozen block.

Specimen number 26BX32884. Specimen label: left nasal tumour excision. Received fresh an irregularly shaped piece of tan coloured tissue showing areas of haemorrhage. It measures 2 x 1 x 1 cm. No orientation is submitted with the specimen. One surface is inked blue. Bisected along the long axis, all embedded in two frozen blocks, subsequently converted to paraffin blocks.

Specimen number 26BX32891. Specimen label: right nose BCC, stitch at 12 o'clock. Received a circular piece of skin measuring 1.2 cm from 12 to 6 o'clock, 1.3 cm from 3 to 9 o'clock, and 0.3 cm from superficial to deep. A vague nodule is noted on the surface measuring 0.5 cm from 3 to 9 o'clock and 0.5 cm from 12 to 6 o'clock. It comes to within 0.2 cm of the 3 o'clock margin, and the remaining margins are clear by 0.4 cm. The margins are inked as follows: 12 o'clock blue, 6 o'clock black. Three representative blocks taken for frozen section, subsequently converted to paraffin:
- Block 1: one slab from 12 to 6 o'clock
- Block 2: 3 o'clock margin
- Block 3: 9 o'clock margin

The rest is submitted for paraffin section:
- Block 4: 1 to 2 o'clock radial margin
- Block 5: 4 to 5 o'clock radial margin
- Block 6: 7 and 8 o'clock radial margin
- Block 7: 10 and 11 o'clock radial margin

Specimen number 26BX32963. Specimen label: further nose deep margin excision. Received fresh a piece of fibrous tissue which has been stitched prior to submission. It measures 1 cm from 12 to 6 o'clock, 0.7 cm from 3 to 9 o'clock, and 0.2 cm from superficial to deep. One side has been inked black marking the tumour; the other side is inked blue. Four representative blocks:
- Block 1: 12 to 6 o'clock
- Block 2: 3 o'clock
- Block 3: 3 o'clock
- Block 4: 9 o'clock`;

test('parseFrozenBatch parses all 34 real dictated entries into 19 grouped cases with QC flags', () => {
  const res = parseFrozenBatch(SAMPLE_34);
  assert.equal(res.entries.length, 34);
  assert.equal(res.cases.length, 19);
  assert.equal(res.unparsed.length, 0);

  const byAcc = Object.fromEntries(res.cases.map((c) => [c.accession, c]));

  // Duplicate accession without sublabels grouped and warned
  assert.equal(byAcc['26BX30466'].parts.length, 2);
  assert.deepEqual(byAcc['26BX30466'].parts.map((p) => p.assignedLabel), ['A', 'B']);
  assert.ok(byAcc['26BX30466'].warnings.some((w) => /Duplicate accession without sublabel/i.test(w)));

  // Mixed spoken sublabel and joined sublabel grouped cleanly
  assert.equal(byAcc['26BX30467'].parts.length, 2);
  assert.deepEqual(byAcc['26BX30467'].parts.map((p) => p.assignedLabel), ['A', 'B']);
  assert.equal(byAcc['26BX30473'].parts.length, 5);
  assert.equal(byAcc['26BX30474'].parts.length, 4);
  assert.equal(byAcc['26BX30524'].parts.length, 4);

  // STT typos and QC checks
  assert.ok(byAcc['26BX31735'].warnings.some((w) => /plot/i.test(w)));
  assert.ok(byAcc['26BX32839'].warnings.some((w) => /Continued/i.test(w)));
  assert.ok(byAcc['26BX32839'].warnings.some((w) => /1 x 1 cm/i.test(w)));
  assert.ok(byAcc['26BX32963'].warnings.some((w) => /Duplicate block label/i.test(w)));

  // Clock-face dimensions recognised without false-positive missing-dimensions warning
  assert.ok(!byAcc['26BX31809'].warnings.some((w) => /No specimen dimensions/i.test(w)));
  assert.ok(!byAcc['26BX32891'].warnings.some((w) => /No specimen dimensions/i.test(w)));
  assert.ok(!byAcc['26BX32963'].warnings.some((w) => /No specimen dimensions/i.test(w)));

  // Multi-paragraph block key preserved intact
  assert.match(byAcc['26BX32891'].parts[0].grossDescription, /Block 7: 10 and 11 o'clock radial margin/);
  assert.equal(byAcc['26BX32891'].hasFrozenDx, false);
});

test('buildFrozenBatchCase generates valid signout-app cases across all 19 grouped cases', () => {
  const res = parseFrozenBatch(SAMPLE_34);
  for (const bc of res.cases) {
    const cs = buildFrozenBatchCase(bc, frozenSchema, { standardiseDims: true, useVerbatimMacro: true, fsPathologists: 'Dr. HY Tan' });
    assert.equal(cs.meta.accession, bc.accession);
    assert.equal(cs.parts.length, bc.parts.length);
    assert.equal(cs.meta.useLisMacro, true);
    const out = generateCase(templates, cs);
    assert.ok(out.specimens.length > 0);
    assert.ok(out.macro.length > 0);
    assert.ok(out.diagnosis.length > 0);
  }

  // Spot check sentinel lymph node & lung wedge pre-fill
  const slnCase = buildFrozenBatchCase(res.cases.find((c) => c.accession === '26BX30524'), frozenSchema);
  assert.equal(slnCase.parts[0].values.scenario, 'Sentinel lymph node');
  assert.equal(slnCase.parts[0].values.slnSide, 'Left');
  assert.equal(slnCase.parts[0].values.slnNumber, '1');
  assert.match(slnCase.meta.macro, /2 x 1 x 0\.5 cm/);

  const lungCase = buildFrozenBatchCase(res.cases.find((c) => c.accession === '26BX31735'), frozenSchema);
  assert.equal(lungCase.parts[0].values.scenario, 'Lung wedge / nodule');
  assert.equal(lungCase.parts[0].values.luSide, 'Left');
  assert.equal(lungCase.parts[0].values.luLobe, 'Upper lobe');
});

test('parseFrozenBatch extracts explicit frozen section diagnoses when included and leaves null/empty when omitted', () => {
  const sample = `Specimen number 26BX40001, sublabel A. Right axillary SLN 1. Received fresh fibroadipose tissue measuring 2 by 1 by 0.5 cm. All embedded in one frozen block. Frozen section diagnosis: Macrometastasis, metastatic carcinoma.

Specimen number 26BX40001, sublabel B. Right axillary SLN 2. Received fresh fibroadipose tissue measuring 1.5 by 1 by 0.5 cm. All embedded in one frozen block. FS dx: Negative for malignancy.

Specimen number 26BX40002. Specimen label: tongue medial margin. Received fresh a piece of tan tissue measuring 0.8 by 0.4 by 0.2 cm. All embedded in one frozen block. Intraoperative diagnosis: Carcinoma present at margin.

Specimen number 26BX40003. Specimen label: left buccal margin. Received fresh a piece of tan tissue measuring 0.6 by 0.3 by 0.2 cm. All embedded in one frozen block.`;

  const res = parseFrozenBatch(sample);
  assert.equal(res.cases.length, 3);
  assert.equal(res.cases[0].hasFrozenDx, true);
  assert.equal(res.cases[0].parts[0].frozenDiagnosis, 'Macrometastasis, metastatic carcinoma.');
  assert.equal(res.cases[0].parts[1].frozenDiagnosis, 'Negative for malignancy.');
  assert.equal(res.cases[2].hasFrozenDx, false);
  assert.equal(res.cases[2].parts[0].frozenDiagnosis, '');

  const c1 = buildFrozenBatchCase(res.cases[0], frozenSchema);
  assert.equal(c1.parts[0].values.slnResult, 'Macrometastasis');
  assert.equal(c1.parts[1].values.slnResult, 'Negative');

  const c2 = buildFrozenBatchCase(res.cases[1], frozenSchema);
  assert.equal(c2.parts[0].values.marginResult, 'Positive');
});

test('standardiseDimensions converts numeric by chains without altering prose', () => {
  assert.equal(standardiseDimensions('measures 1.1 by 0.5 by 0.2 cm, clear by 0.4 cm'), 'measures 1.1 x 0.5 x 0.2 cm, clear by 0.4 cm');
});

test('parseFrozenBatch parses standalone bottom diagnosis + phone-report lines (bare and prefixed)', () => {
  const bottom = `26BX32822. Frozen section diagnosis: negative for malignancy. The frozen section diagnosis was phone reported to Dr Low at 19:28 on 16/12/2026. Final diagnosis: negative for malignancy.

Specimen number 26BX32823. Frozen section diagnosis: specimens A, B and C all negative for malignancy. The frozen section diagnosis was phone reported to Dr tang at 2000 on 16/12/2026.`;

  const res = parseFrozenBatch(bottom);
  assert.equal(res.unparsed.length, 0);
  assert.equal(res.cases.length, 2);

  const c1 = res.cases[0];
  assert.equal(c1.accession, '26BX32822');
  assert.equal(c1.hasFrozenDx, true);
  assert.equal(c1.fsReportedTo, 'Dr Low');
  assert.equal(c1.fsTime, '19:28');
  assert.equal(c1.fsDate, '16/12/2026');
  assert.equal(c1.finalDiagnosis, 'negative for malignancy');
  assert.equal(c1.parts.length, 1);

  const c2 = res.cases[1];
  assert.equal(c2.accession, '26BX32823');
  assert.equal(c2.fsReportedTo, 'Dr Tang');
  assert.equal(c2.fsTime, '2000');
  assert.equal(c2.fsDate, '16/12/2026');
  assert.deepEqual(c2.parts.map((p) => p.assignedLabel), ['A', 'B', 'C']);

  const built2 = buildFrozenBatchCase(c2, frozenSchema);
  assert.equal(built2.fsReportedTo, 'Dr Tang');
  assert.equal(built2.fsTime, '2000');
  assert.equal(built2.fsDate, '16/12/2026');
  const out2 = generateCase(templates, built2);
  assert.match(out2.intraop, /phone reported to Dr Tang at 2000 on 16\/12\/2026/);
});

test('parseFrozenBatch merges bottom diagnosis list back onto grossed multi-part cases and splits block keys', () => {
  const combined = `Specimen number 26BX32823, sublabel A. Right lateral skin excision. Received fresh an ellipse of skin measuring 2 by 0.3 by 0.2 cm. All embedded in one frozen block.

Specimen number 26BX32823, sublabel B. Right medial skin excision. Received fresh an ellipse of skin measuring 2.5 by 0.3 by 0.2 cm. All embedded in one frozen block.

Specimen number 26BX32823, sublabel C. Right inferior skin excision. Received fresh an ellipse of skin measuring 2 by 0.2 by 0.2 cm. All embedded in one frozen block.

Specimen number 26BX32891. Specimen label: right nose BCC, stitch at 12 o'clock. Received a circular piece of skin measuring 1.2 cm from 12 to 6 o'clock. Three representative blocks taken for frozen section:
- Block 1: one slab from 12 to 6 o'clock
- Block 2: 3 o'clock margin
- Block 3: 9 o'clock margin

Specimen number 26BX32823. Frozen section diagnosis: specimens A, B and C all negative for malignancy. The frozen section diagnosis was phone reported to Dr tang at 2000 on 16/12/2026.`;

  const res = parseFrozenBatch(combined);
  assert.equal(res.cases.length, 2);

  const c23 = res.cases.find((c) => c.accession === '26BX32823');
  assert.equal(c23.parts.length, 3);
  assert.equal(c23.fsReportedTo, 'Dr Tang');
  assert.equal(c23.fsTime, '2000');
  assert.equal(c23.fsDate, '16/12/2026');
  assert.ok(c23.parts.every((p) => /negative for malignancy/i.test(p.frozenDiagnosis)));

  const c91 = buildFrozenBatchCase(res.cases.find((c) => c.accession === '26BX32891'), frozenSchema);
  assert.equal(c91.meta.useLisBlockKey, true);
  assert.match(c91.meta.blockKey, /Block 1: one slab from 12 to 6 o'clock/);
  assert.doesNotMatch(c91.meta.macro, /Block 1: one slab/);
});

test('H&N shorthand organ aliases resolve RMT to ORAL CAVITY and pterygoid/TPS to SOFT TISSUE', () => {
  assert.equal(marginOrgan({ specimenName: 'left RMT soft tissue' }), 'ORAL CAVITY');
  assert.equal(marginOrgan({ specimenName: 'tissue on medial pterygoid' }), 'SOFT TISSUE');
  assert.equal(marginOrgan({ specimenName: 'tissue under pterygoid plate' }), 'SOFT TISSUE');
  assert.equal(marginOrgan({ specimenName: 'soft tissue on TPS' }), 'SOFT TISSUE');
});

test('slnClip prints metallic marker clip sentence in SLN and Lymph node macros and auto-detects in batch', () => {
  const slnPart = {
    label: 'A',
    values: { scenario: 'Sentinel lymph node', slnSide: 'Right', slnSize: '2 x 1 x 0.8', slnCount: '1', slnNodeSizes: '1', slnClip: true, slnBlocks: '2' }
  };
  const slnText = frozen.macro(slnPart, { options: { macro: true } });
  assert.match(slnText, /A metallic marker clip is identified within\./);

  const lnPart = {
    label: 'B',
    values: { scenario: 'Lymph node', tissueDesc: 'lymph node', size: '1.5 x 1 x 0.5', slnClip: true, blocks: '1' }
  };
  const lnText = frozen.macro(lnPart, { options: { macro: true } });
  assert.match(lnText, /A metallic marker clip is identified within\./);

  // Batch auto-detection on 26BX30474B ("A metallic marker is identified within.")
  const res = parseFrozenBatch(SAMPLE_34);
  const c74 = buildFrozenBatchCase(res.cases.find((c) => c.accession === '26BX30474'), frozenSchema);
  assert.equal(c74.parts[1].values.slnClip, true);
  assert.equal(c74.parts[0].values.slnClip, false);
});

test('breast frozen shave DCIS margin options, 2 mm validation, preset, snippet, and batch parsing', () => {
  const ctx = { case: { fsNegative: 'House default', register: 'Uppercase' } };

  // 1. DCIS present at new margin
  const pAt = { label: 'A', values: { scenario: 'Margin', mgOrgan: 'BREAST', mgDescriptor: 'superior', mgProcedure: 'shave', marginResult: 'DCIS present at margin' } };
  assert.match(frozen.intraop([pAt], ctx), /Ductal carcinoma in situ \(DCIS\) present at the new margin\./);
  assert.match(frozen.microscopy(pAt, ctx), /involving the inked new margin\. There is no evidence of invasive carcinoma\./);
  assert.match(frozen.diagnosis(pAt, ctx), /DUCTAL CARCINOMA IN SITU \(DCIS\) PRESENT AT THE NEW MARGIN; no evidence of invasive carcinoma/);

  // 2. DCIS close (< 2 mm) and 2 mm validation checks
  const pClose = { label: 'B', values: { scenario: 'Margin', mgOrgan: 'BREAST', mgDescriptor: 'inferior', mgProcedure: 'shave', marginResult: 'DCIS close to margin', marginDistance: '1' } };
  assert.match(frozen.intraop([pClose], ctx), /DCIS\) close to the new margin \(1 mm\)\./);
  assert.equal(frozen.validate(pClose, ctx).filter((x) => x.level === 'warn').length, 0);

  const pCloseTooFar = { label: 'B', values: { ...pClose.values, marginDistance: '3' } };
  assert.ok(frozen.validate(pCloseTooFar, ctx).some((x) => x.level === 'warn' && /2 mm or more/i.test(x.message)));

  const pClearTooClose = { label: 'C', values: { scenario: 'Margin', mgOrgan: 'BREAST', mgDescriptor: 'medial', mgProcedure: 'shave', marginResult: 'DCIS present, new margin clear', marginDistance: '1.5' } };
  assert.ok(frozen.validate(pClearTooClose, ctx).some((x) => x.level === 'warn' && /less than 2 mm/i.test(x.message)));

  // 3. Preset and snippet exist in schema
  const preset = frozenSchema.presets.find((p) => p.id === 'breast_cavity_shaves_5');
  assert.ok(preset);
  const presetCase = applyPreset(frozenSchema, preset);
  assert.equal(presetCase.parts.length, 5);
  assert.equal(presetCase.parts[0].values.mgOrgan, 'BREAST');
  assert.equal(presetCase.parts[0].values.mgProcedure, 'shave');
  assert.ok(frozenSchema.snippets.some((s) => s.id === 'breast_fs_dcis_caveat'));

  // 4. Batch parsing maps dictated DCIS diagnoses cleanly
  const dcisBatch = `Specimen number 26BX50001, sublabel A. Superior margin, right breast. Received fresh fibroadipose tissue measuring 2 by 1 by 0.5 cm. All embedded in one frozen block. Frozen section diagnosis: DCIS present on tumour side, new margin clear by 3 mm.

Specimen number 26BX50001, sublabel B. Inferior margin, right breast. Received fresh fibroadipose tissue measuring 2 by 1 by 0.5 cm. All embedded in one frozen block. Frozen section diagnosis: DCIS close to new margin (1 mm).

Specimen number 26BX50001, sublabel C. Medial margin, right breast. Received fresh fibroadipose tissue measuring 2 by 1 by 0.5 cm. All embedded in one frozen block. Frozen section diagnosis: DCIS present at new margin.`;

  const parsed = parseFrozenBatch(dcisBatch);
  const built = buildFrozenBatchCase(parsed.cases[0], frozenSchema);
  assert.equal(built.parts[0].values.marginResult, 'DCIS present, new margin clear');
  assert.equal(built.parts[0].values.marginDistance, '3');
  assert.equal(built.parts[1].values.marginResult, 'DCIS close to margin');
  assert.equal(built.parts[1].values.marginDistance, '1');
  assert.equal(built.parts[2].values.marginResult, 'DCIS present at margin');
});

test('skin frozen specimens pair with skin_excision and prefillFromFrozen maps site, orientation, and BCC', () => {
  // Cutaneous frozen part pairs and is stageable even when negative
  const noseBcc = { label: 'A', values: { scenario: 'Margin', specimenName: "right nose BCC, stitch at 12 o'clock", size: '1.2 x 1.3 x 0.3 cm', blocks: '3', marginResult: 'Negative', tumourType: 'basal cell carcinoma' } };
  assert.equal(isSkinFrozen(noseBcc.values), true);
  assert.equal(pairTemplate(noseBcc.values), 'skin_excision');
  assert.equal(stageable(noseBcc), true);

  // Breast skin margin must NOT pair with skin_excision
  const breastSkin = { label: 'A', values: { scenario: 'Margin', specimenName: 'skin left breast 6H skin margin', marginResult: 'Negative' } };
  assert.equal(isSkinFrozen(breastSkin.values), false);
  assert.equal(pairTemplate(breastSkin.values), '');
  assert.equal(stageable(breastSkin), false);

  // Generic unnamed margin remains unstageable (protects tests/frozen.test.js)
  assert.equal(stageable({ label: 'A', values: { scenario: 'Margin', marginResult: 'Positive' } }), false);

  // prefillFromFrozen maps key skin_excision fields cleanly
  const pre = skinexcision.prefillFromFrozen(noseBcc.values);
  assert.equal(pre.procedure, 'Excision');
  assert.equal(pre.ellipseSize, '1.2 x 1.3 x 0.3 cm');
  assert.equal(pre.blocks, '3');
  assert.equal(pre.orientation, "Suture at 12 o'clock");
  assert.equal(pre.marginScheme, 'Clock-face (12 / 3 / 6 / 9 / deep)');
  assert.equal(pre.diagnosis, 'Nodular basal cell carcinoma');
  assert.equal(pre.completeness, 'Complete');
});

test('Wave 1: multi-part differential frozen Dx, hyphenated DCIS, phone variants, SLN1, and safe Other fallback', () => {
  const segs = splitMultiPartFrozenDx('(A) Carcinoma present. (B)-(D)&(F) Negative. (E) Focal low grade dysplasia.');
  assert.equal(segs.length, 3);
  assert.deepEqual(segs[0].letters, ['A']);
  assert.deepEqual(segs[1].letters, ['B', 'C', 'D', 'F']);
  assert.deepEqual(segs[2].letters, ['E']);

  const transcript = `Specimen number 26BX70001, sublabel A. Right breast medial margin. Received fresh fibroadipose tissue measuring 2 by 1 by 0.5 cm. All embedded in one frozen block. Frozen section diagnosis: Ductal carcinoma in-situ (high grade), involves the non-stitched margin. The frozen section report was phone reported to Dr Mak at 11:39 on 12/07/2026.

Specimen number 26BX70002. Right breast medial margin. Received fresh fibroadipose tissue measuring 2 by 1 by 0.5 cm. All embedded in one frozen block. Frozen section diagnosis: DCIS with cancerization of lobules; 0.7 mm from non-stitched margin. The frozen section was phone reported to Dr Mak at 13:30 on 12/07/2026.

Specimen number 26BX70003. Left thyroid tumour. Received fresh a nodule measuring 2 by 1 by 1 cm. All embedded in one frozen block. Frozen section diagnosis: Follicular lesion with Hurthle cell change.

Specimen number 26BX70004. Right upper lobe bronchial resection margin. Received fresh a piece of tissue measuring 1 by 0.4 by 0.2 cm. All embedded in one frozen block. Frozen section diagnosis: No malignancy.`;

  const parsed = parseFrozenBatch(transcript);
  assert.equal(parsed.cases.length, 4);
  assert.equal(parsed.cases[0].fsReportedTo, 'Dr Mak');
  assert.equal(parsed.cases[1].fsTime, '13:30');

  const c1 = buildFrozenBatchCase(parsed.cases[0], frozenSchema);
  assert.equal(c1.parts[0].values.marginResult, 'DCIS present at margin');

  const c2 = buildFrozenBatchCase(parsed.cases[1], frozenSchema);
  assert.equal(c2.parts[0].values.marginResult, 'DCIS close to margin');
  assert.equal(c2.parts[0].values.marginDistance, '0.7');

  // Unmapped follicular/Hurthle lesion must fall back to Other (never Benign!)
  const c3 = buildFrozenBatchCase(parsed.cases[2], frozenSchema);
  assert.equal(c3.parts[0].values.scenario, 'Other');
  assert.match(generateCase(templates, c3).intraop, /Follicular lesion with Hurthle cell change/);

  // Bronchial resection margin must route to Margin (never Lung wedge -> Adenocarcinoma!)
  const c4 = buildFrozenBatchCase(parsed.cases[3], frozenSchema);
  assert.equal(c4.parts[0].values.scenario, 'Margin');
  assert.match(generateCase(templates, c4).intraop, /No malignancy\./);
});

test('Wave 2A: Peritoneum / omentum scenario routes cleanly and generates negative & metastatic reports', () => {
  const transcript = `Specimen number 26BX71001, sublabel A. Peritoneal biopsy. Received fresh a piece of fibroadipose tissue measuring 0.8 by 0.5 by 0.2 cm. All embedded in one frozen block.

Specimen number 26BX71001, sublabel B. Omentum biopsy. Received fresh a piece of fibroadipose tissue measuring 1 by 0.6 by 0.3 cm. All embedded in one frozen block.

26BX71001. Frozen section diagnosis: (A) Negative for malignancy. (B) Metastatic adenocarcinoma.`;

  const parsed = parseFrozenBatch(transcript);
  const built = buildFrozenBatchCase(parsed.cases[0], frozenSchema);
  assert.equal(built.parts[0].values.scenario, 'Peritoneum / omentum');
  assert.equal(built.parts[1].values.scenario, 'Peritoneum / omentum');
  assert.equal(built.parts[0].values.peritResult, 'Negative');
  assert.equal(built.parts[1].values.peritResult, 'Metastatic adenocarcinoma');
  const out = generateCase(templates, built);
  assert.match(out.intraop, /\(A\) Negative for malignancy\./);
  assert.match(out.intraop, /\(B\) Metastatic adenocarcinoma\./);
  assert.match(out.microscopy, /benign mesothelium/);
});

test('Wave 3A: AI batch transcript prompt, house-style gross formatting, block-key splitting, and vetting', () => {
  const req = buildFrozenBatchAiPrompt('Specimen number 26BX72001. BRIAN tumour. Received fresh 1 by 1 cm. Frozen section diagnosis: Meningioma.');
  assert.ok(!req.error && req.system && req.prompt);
  assert.match(req.system, /Received in a fresh state is/);
  assert.match(req.system, /subsequently converted to paraffin block/);
  assert.match(req.system, /- Block 1:/);
  const reply = parseFrozenBatchAiReply(JSON.stringify({
    cases: [{
      accession: '26bx72001',
      fsReportedTo: 'dr low',
      fsTime: '1530',
      fsDate: '16/12/2026',
      parts: [{
        sublabel: 'a',
        specimenLabel: 'Brain tumour, right frontal,',
        grossDescription: '(A) Received in a fresh state is a piece of soft whitish tissue measuring 1 x 1 cm. Smears are taken. All embedded in 3 frozen blocks, and subsequently converted to paraffin blocks.\n- Blocks 1-2: Tumour tissue\n- Block 3: Remaining tissue',
        frozenDiagnosis: 'Meningioma.'
      }]
    }],
    notes: ['Corrected STT typo BRIAN -> Brain']
  }));
  assert.equal(reply.readable, true);
  const vetted = vetFrozenBatchAiReply(reply);
  assert.equal(vetted.cases.length, 1);
  assert.equal(vetted.cases[0].accession, '26BX72001');
  assert.equal(vetted.cases[0].fsReportedTo, 'Dr Low');
  assert.equal(vetted.cases[0].parts[0].specimenLabel, 'Brain tumour, right frontal');
  assert.ok(!vetted.cases[0].parts[0].grossDescription.startsWith('(A)'));
  const built = buildFrozenBatchCase(vetted.cases[0], frozenSchema);
  assert.equal(built.parts[0].values.scenario, 'CNS / pituitary');
  assert.equal(built.parts[0].values.cnsResult, 'Meningioma');
  assert.equal(built.meta.useLisBlockKey, true);
  assert.match(built.meta.blockKey, /Blocks 1-2: Tumour tissue/);
  assert.doesNotMatch(built.meta.macro, /Blocks 1-2:/);
});

test('continuation sublabels without repeated accession, period before Sublabel A, colonless Specimen label, and ORGAN house head preservation', () => {
  const sample = `Specimen number 26BX33881. Sublabel A, left cheek skin. Received fresh two strips of skin tissue. The larger piece measures 1.5 x 0.1 x 0.1 cm, and the smaller piece measures 0.6 x 0.1 x 0.1 cm, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX33881B. Specimen label left lower lid margin. Received fresh a piece of cauterised tan coloured tissue measuring 0.3 x 0.1 x 0.1 cm, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen C, left upper lid margin. Received fresh a piece of cauterised tissue measuring 0.2 x 0.1 x 0.1 cm, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen D, left lower lid conjunctiva. Received fresh a strip of tan coloured tissue measuring 0.5 x 0.1 x 0.1 cm, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen E, left upper lid conjunctiva. A piece of tan coloured tissue measuring 0.2 x 0.1 x 0.1 cm, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen number 26BX33882A. Specimen label left lower lid skin. A strip of skin tissue measuring 1.0 x 0.1 x 0.1 cm, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen B, lateral skin. A strip of skin tissue measuring 2.2 x 0.1 x 0.1 cm, bisected, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen C, left orbital septum. A strip of tan coloured tissue measuring 1.8 x 0.1 x 0.1 cm, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen D, upper lid. A strip of skin tissue measuring 1.1 x 0.2 x 0.1 cm, all embedded in one frozen block, subsequently converted to paraffin block.

Specimen E, left lower lid OOM. A strip of cauterised tissue measuring 0.2 x 0.1 x 0.1 cm, all embedded in one frozen block, subsequently converted to paraffin block.`;

  const res = parseFrozenBatch(sample);
  assert.equal(res.unparsed.length, 0);
  assert.equal(res.cases.length, 2);
  assert.deepEqual(res.cases[0].parts.map((p) => p.assignedLabel), ['A', 'B', 'C', 'D', 'E']);
  assert.equal(res.cases[0].parts[0].specimenLabel, 'left cheek skin');
  assert.equal(res.cases[0].parts[1].specimenLabel, 'left lower lid margin');
  assert.equal(res.cases[0].parts[2].specimenLabel, 'left upper lid margin');
  assert.deepEqual(res.cases[1].parts.map((p) => p.assignedLabel), ['A', 'B', 'C', 'D', 'E']);
  assert.equal(res.cases[1].parts[0].specimenLabel, 'left lower lid skin');
  assert.equal(res.cases[1].parts[4].specimenLabel, 'left lower lid OOM');

  // AI-formatted ORGAN, site house head is preserved verbatim in diagnosis lines
  const aiVetted = vetFrozenBatchAiReply(parseFrozenBatchAiReply(JSON.stringify({
    cases: [{
      accession: '26BX33881',
      parts: [
        { sublabel: 'A', specimenLabel: 'SKIN, left cheek skin', grossDescription: 'Received in a fresh state are two strips of skin tissue measuring 1.5 x 0.1 x 0.1 cm and 0.6 x 0.1 x 0.1 cm. All embedded in 1 frozen block, and subsequently converted to paraffin block.' },
        { sublabel: 'B', specimenLabel: 'EYELID, left lower lid margin', grossDescription: 'Received in a fresh state is a piece of cauterised tan-coloured tissue measuring 0.3 x 0.1 x 0.1 cm. All embedded in 1 frozen block, and subsequently converted to paraffin block.' }
      ]
    }]
  })));
  const built = buildFrozenBatchCase(aiVetted.cases[0], frozenSchema);
  const out = generateCase(templates, built);
  assert.match(out.diagnosis, /\(A\) SKIN, left cheek skin, frozen section -/);
  assert.match(out.diagnosis, /\(B\) EYELID, left lower lid margin, frozen section -/);
});
