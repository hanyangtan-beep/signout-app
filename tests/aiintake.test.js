import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseIntake, matchParts } from '../src/intake.js';
import { isComplexIntake, buildIntakePrompt, vetIntakeParts, buildExtractPrompt, vetExtractedFields } from '../src/aiextract.js';

const manifest = JSON.parse(readFileSync('./templates/manifest.json', 'utf8')).templates;
const skinCystSchema = JSON.parse(readFileSync('./schemas/skin_cyst.json', 'utf8'));

const DEBULKING_RAW = 'A) Pelvic peritoneum, (B) POD tumor, (C) Omentum, (D) Transverse colon, (E) Uterus & appendages & pelvic peritoneum, (F) Sigmoid, (G) Proximal resection margin of colon, (H) Right paracolic gutter and (I) Appendix';

test('parseIntake rescues leading A) without opening parenthesis and routes debulking margins/appendix cleanly', () => {
  const parsed = parseIntake(DEBULKING_RAW);
  assert.equal(parsed.parts.length, 9);
  assert.equal(parsed.parts[0].label, 'A');
  assert.equal(parsed.parts[0].text, 'Pelvic peritoneum');

  const rows = matchParts(parsed, 'CA peritoneum', manifest);
  const byLabel = Object.fromEntries(rows.map((r) => [r.label, r]));
  assert.equal(byLabel.A.templateId, 'peritoneal_nodule');
  assert.equal(byLabel.B.templateId, 'peritoneal_nodule');
  assert.equal(byLabel.G.templateId, 'generic');
  assert.equal(byLabel.H.templateId, 'peritoneal_nodule');
  assert.equal(byLabel.I.templateId, 'appendix');
  assert.notEqual(byLabel.E.templateId, 'peritoneal_nodule');
});

test('buildIntakePrompt includes [MACRO] when provided', () => {
  const req = buildIntakePrompt({
    raw: DEBULKING_RAW,
    clinical: 'CA peritoneum',
    macro: '(E) Received a uterus with bilateral adnexa and pelvic peritoneal nodules.',
    manifest
  });
  assert.ok(!req.error);
  assert.match(req.prompt, /\[MACRO\]/);
  assert.match(req.prompt, /bilateral adnexa/);
});

test('vetIntakeParts clamps separate margin cancer assignments to generic and rescues deterministic confident matches', () => {
  const reply = {
    history: 'CA peritoneum',
    parts: [
      { label: 'A', text: 'Pelvic peritoneum', templateId: 'peritoneal_nodule', reason: 'peritoneal biopsy' },
      { label: 'B', text: 'POD tumor', templateId: 'generic', reason: 'unsure' },
      { label: 'E', text: 'Uterus & appendages & pelvic peritoneum', templateId: 'ovary_ft_peritoneum', reason: 'primary debulking' },
      { label: 'G', text: 'Proximal resection margin of colon', templateId: 'colon_resection', reason: 'colon margin' },
      { label: 'I', text: 'Appendix', templateId: 'appendix', reason: 'appendicectomy' }
    ]
  };
  const { rows } = vetIntakeParts(reply, manifest, 'CA peritoneum');
  const byLabel = Object.fromEntries(rows.map((r) => [r.label, r]));
  assert.equal(byLabel.B.templateId, 'peritoneal_nodule');
  assert.equal(byLabel.E.templateId, 'ovary_ft_peritoneum');
  assert.equal(byLabel.G.templateId, 'generic');
  assert.equal(byLabel.I.templateId, 'appendix');
});

test('isComplexIntake bumps 5+ part lists, long macro pastes, and debulking histories to Neon', () => {
  assert.equal(isComplexIntake({ raw: '(A) Antrum, biopsy', clinical: 'Gastritis', macro: '2 pieces', parsedParts: [{}] }), false);
  assert.equal(isComplexIntake({ raw: DEBULKING_RAW, clinical: 'CA peritoneum', parsedParts: parseIntake(DEBULKING_RAW).parts }), true);
  assert.equal(isComplexIntake({ raw: '(A) Colon', clinical: 'CRC', macro: 'x'.repeat(850), parsedParts: [{}] }), true);
  assert.equal(isComplexIntake({ raw: '(A) Uterus', clinical: 'Interval debulking', parsedParts: [{}] }), true);
});

test('buildExtractPrompt includes placeholder example and anti-template-title rule for skin_cyst specimenName', () => {
  const req = buildExtractPrompt({
    schema: skinCystSchema,
    part: { label: 'A', values: { specimenName: '' } },
    specimen: 'Right back seb cyst, excision',
    clinical: 'Skin'
  });
  assert.ok(!req.error);
  assert.match(req.prompt, /specimenName \| Site \| type: text \| example: right axilla/);
  assert.match(req.system, /NEVER copy the template title/);
});

test('vetExtractedFields rejects template-title echoes and laterality drops on specimenName', () => {
  const blankPart = { label: 'A', values: { specimenName: '' } };
  const echo = vetExtractedFields({
    fields: [
      { id: 'specimenName', value: 'Skin cyst', evidence: 'Skin cyst' },
      { id: 'specimenName', value: 'SKIN', evidence: 'Skin' }
    ]
  }, skinCystSchema, blankPart);
  assert.equal(echo.applied.length, 0);
  assert.ok(echo.skipped >= 1);

  const ok = vetExtractedFields({
    fields: [{ id: 'specimenName', value: 'right back', evidence: 'Right back seb cyst, excision' }]
  }, skinCystSchema, blankPart);
  assert.equal(ok.applied.length, 1);
  assert.equal(ok.applied[0].after, 'right back');

  const droppedLat = vetExtractedFields({
    fields: [{ id: 'specimenName', value: 'back', evidence: 'Right back' }]
  }, skinCystSchema, { label: 'A', values: { specimenName: 'right back' } });
  assert.equal(droppedLat.applied.length, 0);
  assert.equal(droppedLat.skipped, 1);
});

