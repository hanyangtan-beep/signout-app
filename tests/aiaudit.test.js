import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasCpcContext, isAuditEligible, buildAuditPrompt, parseAuditReply, vetAuditFindings } from '../src/aiaudit.js';
import { buildDocText } from '../src/docformat.js';
import { computeReadiness } from '../src/readiness.js';

test('non-cancer biopsy becomes audit-eligible when imaging/clinical CPC notes are present', () => {
  const biopsySchema = [{ id: 'breast_core', kind: 'biopsy' }];
  assert.equal(hasCpcContext({ meta: { imaging: '' } }), false);
  assert.equal(isAuditEligible(biopsySchema, { meta: { imaging: '' } }), false);
  assert.equal(hasCpcContext({ meta: { imaging: 'BI-RADS 4C spiculated 1.8 cm mass in left breast.' } }), true);
  assert.equal(isAuditEligible(biopsySchema, { meta: { imaging: 'BI-RADS 4C spiculated 1.8 cm mass in left breast.' } }), true);
});

test('buildAuditPrompt includes [IMAGING / CLINICAL CONTEXT] when provided', () => {
  const cs = {
    meta: {
      clinical: 'Left breast mass.',
      imaging: 'Mammogram & US: BI-RADS 5 irregular 2.1 cm mass at 2 o\'clock left breast.'
    },
    parts: [{ label: 'A', values: {} }]
  };
  const req = buildAuditPrompt({
    caseState: cs,
    parts: cs.parts,
    schemaFor: () => ({ name: 'Breast core biopsy', fields: [] }),
    sections: [{ key: 'diagnosis', tag: 'DX', label: 'Diagnosis', text: 'LEFT BREAST, core biopsy - BENIGN BREAST TISSUE' }]
  });
  assert.ok(!req.error);
  assert.match(req.prompt, /\[IMAGING \/ CLINICAL CONTEXT\]/);
  assert.match(req.prompt, /BI-RADS 5 irregular 2\.1 cm mass/);
});

test('vetAuditFindings preserves and britishises suggestedComment on CPC findings', () => {
  const parsed = parseAuditReply(JSON.stringify({
    verdict: 'review',
    summary: 'Radiology-pathology discordance noted.',
    findings: [{
      severity: 'critical',
      category: 'cpc',
      title: 'BI-RADS 5 mass with benign core biopsy',
      detail: 'Imaging describes a suspicious mass but histology shows benign parenchyma only.',
      suggestedComment: 'In view of the suspicious tumor on imaging, correlation and repeat sampling are advised.'
    }]
  }));
  assert.equal(parsed.readable, true);
  const vetted = vetAuditFindings(parsed, [{ label: 'A', values: {} }], () => ({ fields: [] }), []);
  assert.equal(vetted.findings.length, 1);
  assert.equal(vetted.findings[0].category, 'cpc');
  assert.equal(vetted.findings[0].suggestedComment, 'In view of the suspicious tumour on imaging, correlation and repeat sampling are advised.');
});

test('buildDocText includes CLINICAL & IMAGING NOTES only when populated', () => {
  const base = {
    schemaId: 'gastric_biopsy',
    parts: [{ label: 'A', values: {} }],
    meta: { accession: 'S26-00123', status: 'draft', clinical: 'Epigastric pain.' }
  };
  const out = { specimens: 'Stomach', microscopy: 'Chronic gastritis.', diagnosis: 'STOMACH - CHRONIC GASTRITIS' };
  assert.ok(!buildDocText(base, out).includes('CLINICAL & IMAGING NOTES:'));

  const withImg = { ...base, meta: { ...base.meta, imaging: 'OGD: 2 cm ulcerated antral mass.' } };
  const doc = buildDocText(withImg, out);
  assert.ok(doc.includes('CLINICAL & IMAGING NOTES:\nOGD: 2 cm ulcerated antral mass.\n'));
});

test('Readiness Score marks biopsy with imaging notes as unverified until audited, and blocks on critical CPC discordance', () => {
  const caseState = {
    schemaId: 'gastric_biopsy',
    parts: [{ label: 'A', values: {} }],
    meta: { accession: 'S26-00123', status: 'draft', imaging: 'CT: 3 cm gastric wall thickening suspicious for carcinoma.' }
  };
  const out = {
    specimens: '(A) Stomach, antrum, biopsy',
    macro: 'Two fragments.',
    blockKey: 'A1',
    microscopy: 'Sections show mild chronic gastritis.',
    diagnosis: '(A) STOMACH, antrum, biopsy - CHRONIC GASTRITIS',
    issues: [],
    reconciliation: { items: [] }
  };
  const schemas = [{ id: 'gastric_biopsy', kind: 'biopsy' }];

  const r1 = computeReadiness({ caseState, out, schemas });
  assert.equal(r1.auditEligible, true);
  assert.equal(r1.band, 'unverified');

  const r2 = computeReadiness({
    caseState,
    out,
    schemas,
    auditResult: {
      verdict: 'review',
      findings: [{ key: 'cpc1', severity: 'critical', category: 'cpc', title: 'Suspicious mass vs benign biopsy' }]
    }
  });
  assert.equal(r2.band, 'blocked');
  assert.ok(r2.score <= 49);
});
