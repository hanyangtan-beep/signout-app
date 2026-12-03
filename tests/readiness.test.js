import { test } from 'node:test';
import assert from 'node:assert/strict';
import { READINESS_RUBRIC_VERSION, BUCKETS, computeReadiness, makeReadinessRecord } from '../src/readiness.js';
import { reportSections, sectionHashes, newRecord } from '../src/proofread.js';

function cleanCase({ schemaId = 'gastric_biopsy', kind = 'biopsy', parts = [{ label: 'A', values: {} }], audit = null, proofread = null, edits = {} } = {}) {
  const caseState = {
    schemaId,
    parts,
    meta: { accession: 'S26-00123', status: 'draft', clinical: 'Dyspepsia.', macro: 'Two fragments.', blockKey: 'A1' },
    edits,
    ...(audit ? { audit } : {}),
    ...(proofread ? { proofread } : {})
  };
  const out = {
    specimens: '(A) Stomach, antrum, biopsy',
    macro: 'Two fragments, all embedded in A1.',
    blockKey: 'A1',
    microscopy: 'Sections show gastric antral mucosa with mild chronic gastritis. No Helicobacter-like organisms or intestinal metaplasia seen.',
    diagnosis: '(A) STOMACH, antrum, biopsy - CHRONIC GASTRITIS',
    comment: '',
    issues: [],
    reconciliation: { items: [] },
    source: { macro: 'lis', blockKey: 'lis' }
  };
  const schemas = [{ id: schemaId, kind }];
  return { caseState, out, schemas };
}

test('rubric version and 6 weighted buckets sum to 100', () => {
  assert.equal(READINESS_RUBRIC_VERSION, 'v1');
  assert.equal(BUCKETS.length, 6);
  assert.equal(BUCKETS.reduce((s, b) => s + b.max, 0), 100);
});

test('clean biopsy reaches 100 and Ready to sign without requiring AI staging audit', () => {
  const r = computeReadiness(cleanCase());
  assert.equal(r.score, 100);
  assert.equal(r.band, 'ready');
  assert.equal(r.auditEligible, false);
  assert.equal(r.blockingCount, 0);
});

test('audit-eligible cancer resection with clean deterministic checks shows unverified until audited', () => {
  const base = cleanCase({ schemaId: 'colon_resection', kind: 'cancer' });
  const r1 = computeReadiness(base);
  assert.equal(r1.auditEligible, true);
  assert.equal(r1.aiVerified, false);
  assert.equal(r1.score, 100);
  assert.equal(r1.band, 'unverified');

  const sections = sectionHashes(reportSections(base.out));
  const audited = {
    ...base,
    caseState: {
      ...base.caseState,
      audit: { at: '2026-12-01T10:00:00.000Z', verdict: 'clear', sections, findings: [] }
    }
  };
  const r2 = computeReadiness(audited);
  assert.equal(r2.aiVerified, true);
  assert.equal(r2.stale, false);
  assert.equal(r2.band, 'ready');

  // Editing microscopy after audit makes the audit stale -> back to unverified
  const staleCase = {
    ...audited,
    out: { ...base.out, microscopy: base.out.microscopy + ' Additional note.' }
  };
  const r3 = computeReadiness(staleCase);
  assert.equal(r3.aiVerified, false);
  assert.equal(r3.stale, true);
  assert.equal(r3.band, 'unverified');
});

test('American spelling suggestions from proofread.js deduct 0 pts', () => {
  const base = cleanCase();
  base.out.microscopy = 'Sections show a tumor with hemorrhage.';
  const r = computeReadiness(base);
  assert.equal(r.score, 100);
  assert.equal(r.band, 'ready');
  const style = r.buckets.find((b) => b.id === 'style');
  assert.equal(style.score, 10);
});

test('real typos/grammar and rewrites deduct points and cap band at minor (<= 89)', () => {
  const base = cleanCase();
  const sections = reportSections(base.out);
  base.caseState.proofread = newRecord({
    items: [
      { key: 'k1', section: 'microscopy', kind: 'edit', find: 'mild', replace: 'moderate', why: 'Grammar', quote: 'mild chronic gastritis' },
      { key: 'k2', section: 'microscopy', kind: 'rewrite', find: 'Sections show gastric antral mucosa with mild chronic gastritis.', replace: 'Gastric antral mucosa shows mild chronic gastritis.', why: 'Flow', quote: 'Sections show gastric antral mucosa with mild chronic gastritis.' }
    ],
    dropped: [],
    sections,
    by: 'test',
    seconds: 1
  });
  const r = computeReadiness(base);
  assert.ok(r.score <= 89);
  assert.equal(r.band, 'minor');
});

test('blocking findings cap total score at 49 and set band to blocked', () => {
  // 1. Engine error
  const c1 = cleanCase();
  c1.out.issues = [{ level: 'error', message: 'pT missing' }];
  const r1 = computeReadiness(c1);
  assert.ok(r1.score <= 49);
  assert.equal(r1.band, 'blocked');
  assert.equal(r1.blockingCount, 1);

  // 2. Placeholder text
  const c2 = cleanCase();
  c2.out.diagnosis = '(A) STOMACH - ___';
  const r2 = computeReadiness(c2);
  assert.ok(r2.score <= 49);
  assert.equal(r2.band, 'blocked');

  // 3. Specimen vs Diagnosis laterality conflict
  const c3 = cleanCase();
  c3.out.specimens = '(A) Left breast, core biopsy';
  c3.out.diagnosis = '(A) RIGHT BREAST, core biopsy - BENIGN';
  const r3 = computeReadiness(c3);
  assert.ok(r3.score <= 49);
  assert.equal(r3.band, 'blocked');

  // 4. Missing part letter in Diagnosis
  const c4 = cleanCase();
  c4.out.specimens = '(A) Stomach, antrum\n(B) Stomach, body';
  c4.out.diagnosis = '(A) STOMACH, antrum - CHRONIC GASTRITIS';
  const r4 = computeReadiness(c4);
  assert.ok(r4.score <= 49);
  assert.equal(r4.band, 'blocked');

  // 5. Critical AI audit finding (unless dismissed)
  const c5 = cleanCase({ schemaId: 'colon_resection', kind: 'resection' });
  const r5 = computeReadiness({
    ...c5,
    auditResult: { verdict: 'critical', findings: [{ key: 'a1', severity: 'critical', title: 'Stage mismatch' }] }
  });
  assert.ok(r5.score <= 49);
  assert.equal(r5.band, 'blocked');

  const r5d = computeReadiness({
    ...c5,
    auditResult: { verdict: 'critical', findings: [{ key: 'a1', severity: 'critical', title: 'Stage mismatch' }] },
    auditDismissed: new Set(['a1'])
  });
  assert.notEqual(r5d.band, 'blocked');
});

test('non-blocking cm vs mm unit mismatch (-5) and unclosed bracket (-2) deduct without blocking', () => {
  const c = cleanCase();
  c.out.macro = 'Three fragments measuring 1.2 cm in aggregate.';
  c.out.microscopy = 'Sections show a 4 mm focus (note unclosed.';
  const r = computeReadiness(c);
  assert.equal(r.blockingCount, 0);
  assert.equal(r.band, 'minor');
  assert.ok(r.score <= 89);
});

test('unsynced reconcile.js item deducts 12 and caps band at reconcile (<= 74)', () => {
  const c = cleanCase();
  c.out.reconciliation = { items: [{ primaryLabel: 'A', status: 'needs-sync', summary: 'Margin distance' }] };
  const r = computeReadiness(c);
  assert.equal(r.score, 74);
  assert.equal(r.band, 'reconcile');
});

test('untouched blank case shows neutral Drafting (pending) and null record instead of 100', () => {
  const schema = { id: 'gastric_biopsy', kind: 'biopsy', fields: [{ id: 'site', default: 'antrum' }] };
  const blankState = {
    schemaId: 'gastric_biopsy',
    parts: [{ label: 'A', values: { site: 'antrum' } }],
    meta: { accession: '', status: 'draft', specimen: '', clinical: '', imaging: '', macro: '', blockKey: '' },
    edits: {}
  };
  const r = computeReadiness({
    caseState: blankState,
    out: { specimens: 'Stomach', microscopy: 'Default mucosa.', diagnosis: 'STOMACH - NORMAL', issues: [] },
    schemas: [schema]
  });
  assert.equal(r.band, 'pending');
  assert.equal(r.score, null);
  assert.equal(r.label, 'Drafting');
  assert.equal(makeReadinessRecord(r), null);
});

test('active case without accession caps at Minor edits and empty diagnosis blocks at <= 49', () => {
  const c1 = cleanCase();
  c1.caseState.meta.accession = '';
  const r1 = computeReadiness(c1);
  assert.equal(r1.band, 'minor');
  assert.ok(r1.score <= 89);

  const c2 = cleanCase();
  c2.out.diagnosis = '';
  const r2 = computeReadiness(c2);
  assert.equal(r2.band, 'blocked');
  assert.ok(r2.score <= 49);

  const c3 = cleanCase();
  c3.out.microscopy = '';
  const r3 = computeReadiness(c3);
  assert.equal(r3.score, 90);
});

test('makeReadinessRecord produces compact persistence record', () => {
  const r = computeReadiness(cleanCase());
  const rec = makeReadinessRecord(r, '2026-12-01T12:00:00.000Z');
  assert.deepEqual(rec, {
    score: 100,
    band: 'ready',
    label: 'Ready to sign',
    verified: false,
    stale: false,
    rubricVersion: 'v1',
    at: '2026-12-01T12:00:00.000Z'
  });
});
