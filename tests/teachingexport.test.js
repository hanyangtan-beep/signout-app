import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TEACHING_EXPORT_SCHEMA,
  parseStemAgeSex,
  extractSiteAndDiagnosis,
  buildTeachingExportBundle,
  validateTeachingExportBundle
} from '../src/teachingexport.js';

test('parseStemAgeSex parses common clinical stem formats and ignores non-age tokens', () => {
  assert.deepEqual(parseStemAgeSex('F42'), { age: '42', sex: 'F' });
  assert.deepEqual(parseStemAgeSex('F42, thyroid nodule'), { age: '42', sex: 'F' });
  assert.deepEqual(parseStemAgeSex('42F with neck mass'), { age: '42', sex: 'F' });
  assert.deepEqual(parseStemAgeSex('42/F'), { age: '42', sex: 'F' });
  assert.deepEqual(parseStemAgeSex('54/F, breast lump'), { age: '54', sex: 'F' });
  assert.deepEqual(parseStemAgeSex('42-year-old female presenting with goitre'), { age: '42', sex: 'F' });
  assert.deepEqual(parseStemAgeSex('M68, haematuria'), { age: '68', sex: 'M' });
  assert.deepEqual(parseStemAgeSex('68yo male'), { age: '68', sex: 'M' });
  assert.deepEqual(parseStemAgeSex('68 yo male with raised PSA'), { age: '68', sex: 'M' });
  assert.deepEqual(parseStemAgeSex('Hx: 35 y/o woman with ovarian cyst'), { age: '35', sex: 'F' });
  assert.deepEqual(parseStemAgeSex('Male, 71, colonic polyp'), { age: '71', sex: 'M' });

  // Non-age clinical tokens must not falsely parse.
  assert.deepEqual(parseStemAgeSex(''), { age: '', sex: '' });
  assert.deepEqual(parseStemAgeSex(null), { age: '', sex: '' });
  assert.deepEqual(parseStemAgeSex('Thyroid nodule'), { age: '', sex: '' });
  assert.deepEqual(parseStemAgeSex('T3N1M0 rectal carcinoma'), { age: '', sex: '' });
  assert.deepEqual(parseStemAgeSex('18F-FDG avid pulmonary nodule'), { age: '', sex: '' });
  assert.deepEqual(parseStemAgeSex('F4 cirrhosis'), { age: '', sex: '' });
  assert.deepEqual(parseStemAgeSex('2M history of cough'), { age: '', sex: '' });
});

test('extractSiteAndDiagnosis extracts concise header and diagnosis without microscopic or macroscopic prose', () => {
  const biopsyOut = {
    specimens: '(A) Stomach, antrum, biopsy\n(B) Stomach, body, biopsy',
    macro: 'Received in formalin are 3 tan fragments.',
    microscopy: 'Sections show chronic active inflammation with Helicobacter organisms.',
    diagnosis: [
      '(A) STOMACH, antrum, biopsy - CHRONIC GASTRITIS, inactive',
      '(B) STOMACH, body, biopsy - HELICOBACTER ASSOCIATED CHRONIC ACTIVE GASTRITIS.'
    ].join('\n')
  };
  assert.deepEqual(extractSiteAndDiagnosis({ label: 'A' }, biopsyOut), {
    site: 'STOMACH, antrum, biopsy',
    diagnosis: 'CHRONIC GASTRITIS, inactive'
  });
  assert.deepEqual(extractSiteAndDiagnosis({ label: 'B' }, biopsyOut), {
    site: 'STOMACH, body, biopsy',
    diagnosis: 'HELICOBACTER ASSOCIATED CHRONIC ACTIVE GASTRITIS'
  });

  const synopticOut = {
    specimens: 'Breast, right, wide local excision',
    macro: 'The specimen consists of a right wide local excision specimen (32 g).',
    microscopy: 'Tumour histology: Sections show invasive carcinoma infiltrating fibrous stroma.',
    diagnosis: [
      'BREAST, right, wide local excision',
      '- INVASIVE CARCINOMA OF NO SPECIAL TYPE, grade 1, 9 mm; see synoptic report',
      '- 0 of 3 sentinel lymph nodes involved',
      '- pT1b pN0(sn) (AJCC 8th edition)'
    ].join('\n')
  };
  const syn = extractSiteAndDiagnosis({ label: 'A' }, synopticOut);
  assert.equal(syn.site, 'BREAST, right, wide local excision');
  assert.equal(syn.diagnosis, 'INVASIVE CARCINOMA OF NO SPECIAL TYPE, grade 1, 9 mm');
  assert.ok(!syn.diagnosis.includes('infiltrating fibrous stroma'));
  assert.ok(!syn.site.includes('32 g'));
});

test('buildTeachingExportBundle emits han-teaching-export/v1 shape and strictly excludes clinical prose & meta.imaging', () => {
  const caseState = {
    schemaId: 'thyroid_carcinoma',
    meta: {
      accession: ' 26zz-012345 ',
      clinical: 'F42, right thyroid nodule.',
      imaging: 'PRIVATE IMAGING NOTE: US thyroid TIRADS 5, 2.4 cm solid hypoechoic nodule.',
      macro: 'PRIVATE MACRO: Right thyroid lobe weighing 21 g.'
    },
    parts: [
      { label: 'A', templateId: 'thyroid_carcinoma', values: { site: 'Right lobe' } }
    ]
  };
  const out = {
    specimens: 'Thyroid, right lobe, hemithyroidectomy',
    macro: 'Received in formalin is a right thyroid lobe weighing 21 g.',
    microscopy: 'UNIQUE MICROSCOPIC PROSE: Papillae with nuclear grooves and pseudoinclusions.',
    comment: 'UNIQUE COMMENT PROSE: Recommend MDT correlation.',
    diagnosis: 'THYROID, right lobe, hemithyroidectomy - PAPILLARY THYROID CARCINOMA, tall cell subtype'
  };

  const now = new Date('2026-12-05T06:00:00Z');
  const bundle = buildTeachingExportBundle({
    caseState,
    out,
    wishlistEntityID: 'thyroid-tall-cell',
    pearl: {
      histology: 'Tall cells >=3x height-to-width with abundant eosinophilic cytoplasm.',
      ihcMolecular: 'BRAF V600E frequently positive; TTF-1+, PAX8+.',
      ddx: ['Classic PTC', 'Columnar cell variant'],
      examPearl: 'Report tall cell subtype when >=30% of tumour shows tall cell morphology.'
    },
    includeLabelImageLocally: false,
    includeMacroImageLocally: true,
    now
  });

  assert.equal(bundle.schema, TEACHING_EXPORT_SCHEMA);
  assert.equal(bundle.createdAt, '2026-12-05T06:00:00.000Z');
  assert.equal(bundle.wishlistEntityID, 'thyroid-tall-cell');
  assert.equal(bundle.accession, '26ZZ012345');
  assert.equal(bundle.age, '42');
  assert.equal(bundle.sex, 'F');
  assert.equal(bundle.site, 'THYROID, right lobe, hemithyroidectomy');
  assert.equal(bundle.diagnosis, 'PAPILLARY THYROID CARCINOMA, tall cell subtype');
  assert.equal(
    bundle.suggestedFileName,
    '26ZZ012345 F42 THYROID, right lobe, hemithyroidectomy PAPILLARY THYROID CARCINOMA, tall cell subtype'
  );
  assert.ok(bundle.suggestedFileName.length <= 120);
  assert.deepEqual(bundle.crops, []);
  assert.deepEqual(bundle.annotations, []);
  assert.deepEqual(bundle.structuredNoteDraft, {
    histology: 'Tall cells >=3x height-to-width with abundant eosinophilic cytoplasm.',
    ihcMolecular: 'BRAF V600E frequently positive; TTF-1+, PAX8+.',
    ddx: ['Classic PTC', 'Columnar cell variant'],
    examPearl: 'Report tall cell subtype when >=30% of tumour shows tall cell morphology.'
  });
  assert.deepEqual(bundle.transferChecks, {
    destination: 'local_pathexam_only',
    patientNameExcluded: true,
    hkidAndDobExcluded: true,
    clinicalReportProseExcluded: true,
    includeLabelImageLocally: false,
    includeMacroImageLocally: true
  });

  // Strict privacy invariant: clinical prose and meta.imaging never leak anywhere in the bundle.
  const serialised = JSON.stringify(bundle);
  assert.ok(!serialised.includes('PRIVATE IMAGING NOTE'));
  assert.ok(!serialised.includes('TIRADS 5'));
  assert.ok(!serialised.includes('PRIVATE MACRO'));
  assert.ok(!serialised.includes('UNIQUE MICROSCOPIC PROSE'));
  assert.ok(!serialised.includes('UNIQUE COMMENT PROSE'));

  // Valid Tier 2 bundle with accession + age/sex/site passes validation cleanly.
  assert.deepEqual(validateTeachingExportBundle(bundle), { ok: true, errors: [] });
});

test('suggestedFileName strips unsafe filesystem characters and caps length at 120 chars', () => {
  const bundle = buildTeachingExportBundle({
    caseState: { meta: { accession: 'S26/01234' }, parts: [{ label: 'A', values: {} }] },
    age: '68',
    sex: 'male',
    site: 'Lung: right upper lobe / wedge*',
    diagnosis: 'Invasive non-mucinous adenocarcinoma with micropapillary, solid, acinar and lepidic patterns involving visceral pleura and lymphovascular spaces'
  });

  assert.ok(bundle.suggestedFileName.startsWith('S2601234 M68 '));
  assert.ok(!/[/\\:*?"<>|]/.test(bundle.suggestedFileName));
  assert.ok(bundle.suggestedFileName.length <= 120);
});

test('validateTeachingExportBundle blocks HKID, honorific patient name, phone, DOB, empty diagnosis, and bad transferChecks', () => {
  const base = buildTeachingExportBundle({
    caseState: { meta: { accession: '26ZZ012345', clinical: '54/F' }, parts: [{ label: 'A', values: {} }] },
    site: 'Thyroid, right lobe',
    diagnosis: 'Papillary thyroid carcinoma',
    pearl: {
      histology: 'Orphan Annie eye nuclei.',
      ihcMolecular: 'TTF-1 positive',
      ddx: ['NIFTP'],
      examPearl: 'Check capsule carefully.'
    }
  });
  assert.equal(validateTeachingExportBundle(base).ok, true);

  const withHkid = { ...base, site: 'Thyroid A123456(7)' };
  const rHkid = validateTeachingExportBundle(withHkid);
  assert.equal(rHkid.ok, false);
  assert.ok(rHkid.errors.some((e) => /HKID/.test(e)));

  const withName = {
    ...base,
    structuredNoteDraft: { ...base.structuredNoteDraft, examPearl: 'Case of Mrs Chan from clinic.' }
  };
  const rName = validateTeachingExportBundle(withName);
  assert.equal(rName.ok, false);
  assert.ok(rName.errors.some((e) => /patient name/.test(e)));

  const withPhone = {
    ...base,
    structuredNoteDraft: { ...base.structuredNoteDraft, histology: 'Call 9123 4567 for follow-up.' }
  };
  const rPhone = validateTeachingExportBundle(withPhone);
  assert.equal(rPhone.ok, false);
  assert.ok(rPhone.errors.some((e) => /phone/.test(e)));

  const withDob = {
    ...base,
    structuredNoteDraft: { ...base.structuredNoteDraft, ddx: ['NIFTP', 'DOB 1972-03-04'] }
  };
  const rDob = validateTeachingExportBundle(withDob);
  assert.equal(rDob.ok, false);
  assert.ok(rDob.errors.some((e) => /date of birth/.test(e)));

  const wrongDest = {
    ...base,
    transferChecks: { ...base.transferChecks, destination: 'cloud_drive', clinicalReportProseExcluded: false }
  };
  const rDest = validateTeachingExportBundle(wrongDest);
  assert.equal(rDest.ok, false);
  assert.ok(rDest.errors.some((e) => /local_pathexam_only/.test(e)));
  assert.ok(rDest.errors.some((e) => /prose/.test(e)));

  const emptyDx = { ...base, diagnosis: '   ' };
  const rDx = validateTeachingExportBundle(emptyDx);
  assert.equal(rDx.ok, false);
  assert.ok(rDx.errors.some((e) => /Diagnosis/.test(e)));
});
