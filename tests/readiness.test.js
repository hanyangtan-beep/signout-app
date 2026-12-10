import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  READINESS_RUBRIC_VERSION, BUCKETS, computeReadiness, makeReadinessRecord,
  PART_STATUSES, HOLD_REASONS, partStatusOf, partHoldReasonsOf, togglePartHoldReason, partPendingStainsOf,
  formatPartHoldDetail, summarisePartStatuses, nextPendingPartIndex
} from '../src/readiness.js';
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

test('every installed template stays in Drafting (null/pending) on blank drafts, empty accessions, presets, and LIS-only prefill until diagnostic inputs or Ready status are entered', async () => {
  const { loadAll } = await import('../src/registry.js');
  const { createCase, generateCase, applyPreset } = await import('../src/engine.js');
  const { applyMacroToCase } = await import('../src/macroparse.js');
  const all = await loadAll();
  const ids = Object.keys(all);
  assert.ok(ids.length >= 139);

  for (const [id, { schema }] of Object.entries(all)) {
    // 1. Fresh blank draft (no accession, defaultForFirstPart / partDefaults / defaultParts) -> never 89/100
    const blank = createCase(schema);
    blank.meta = { accession: '', status: 'draft', specimen: '', clinical: '', imaging: '', macro: '', blockKey: '' };
    const rBlank = computeReadiness({ caseState: blank, out: generateCase(all, blank), schemas: [schema] });
    assert.equal(rBlank.score, null, `${id}: blank draft scored ${rBlank.score} instead of null`);
    assert.equal(rBlank.band, 'pending', `${id}: blank draft band ${rBlank.band}`);

    // 2. Empty accession / saved shell draft (accession + LIS macro/clinical/specimen, status=draft, zero form inputs)
    const shell = createCase(schema);
    shell.meta = { accession: '26ZZ0001', status: 'draft', specimen: 'Biopsy', clinical: 'Query lesion', imaging: '', macro: 'Two fragments measuring 4 x 3 x 2 mm.', blockKey: 'A1' };
    shell.drive = { savedAt: '2026-12-06T12:00:00Z' };
    applyMacroToCase(shell, () => schema);
    const rShell = computeReadiness({ caseState: shell, out: generateCase(all, shell), schemas: [schema] });
    assert.equal(rShell.score, null, `${id}: empty accession shell scored ${rShell.score} instead of null`);
    assert.equal(rShell.band, 'pending', `${id}: empty accession shell band ${rShell.band}`);

    // 3. Presets (e.g. Sydney five-site gastric mapping) remain Drafting before findings are entered
    for (const pr of schema.presets || []) {
      const presetCs = applyPreset(schema, pr);
      presetCs.meta = { accession: '', status: 'draft' };
      const rPreset = computeReadiness({ caseState: presetCs, out: generateCase(all, presetCs), schemas: [schema] });
      assert.equal(rPreset.score, null, `${id} preset "${pr.label}" scored ${rPreset.score} instead of null`);
    }
  }

  // 4. Explicit UI form interaction (userEdited) or changing status to 'ready' activates Readiness scoring
  const gastricSchema = all.gastric_biopsy.schema;
  const activeCs = createCase(gastricSchema);
  activeCs.meta = { accession: '26ZZ0001', status: 'draft' };
  const activeOut = generateCase(all, activeCs);
  const rEdited = computeReadiness({ caseState: activeCs, out: activeOut, schemas: [gastricSchema], userEdited: true });
  assert.equal(rEdited.score, 100);
  assert.equal(rEdited.band, 'ready');

  const readyCs = createCase(gastricSchema);
  readyCs.meta = { accession: '26ZZ0001', status: 'ready' };
  const rReady = computeReadiness({ caseState: readyCs, out: generateCase(all, readyCs), schemas: [gastricSchema] });
  assert.equal(rReady.score, 100);
  assert.equal(rReady.band, 'ready');

  // 5. Diagnostic input entered while accession is still empty -> scores <= 89 (Minor edits)
  const noAccEdited = createCase(gastricSchema);
  noAccEdited.meta = { accession: '', status: 'draft' };
  const rNoAcc = computeReadiness({ caseState: noAccEdited, out: generateCase(all, noAccEdited), schemas: [gastricSchema], userEdited: true });
  assert.equal(rNoAcc.band, 'minor');
  assert.ok(rNoAcc.score <= 89);
});

test('per-part sign-out readiness helpers summarise 3-state progress, multi-reason holds, and cycle nextPendingPartIndex', () => {
  assert.deepEqual(PART_STATUSES, ['draft', 'hold', 'ready']);
  assert.ok(HOLD_REASONS.includes('IHC') && HOLD_REASONS.includes('Levels') && HOLD_REASONS.includes('Decal'));

  assert.equal(partStatusOf({ label: 'A', values: {} }), 'draft');
  assert.equal(partStatusOf({ label: 'A', partStatus: 'READY', values: {} }), 'ready');
  assert.equal(partStatusOf({ label: 'A', partStatus: 'hold', values: {} }), 'hold');

  // Legacy single holdReason stays backward-compatible
  assert.equal(formatPartHoldDetail({ partStatus: 'hold', holdReason: 'IHC', holdNote: 'TTF-1, p40' }), 'On hold (IHC: TTF-1, p40)');
  assert.equal(formatPartHoldDetail({ partStatus: 'hold', holdReason: 'Decal' }), 'On hold (Decal)');
  assert.equal(formatPartHoldDetail({ partStatus: 'hold', holdNote: 'deeper x3' }), 'On hold (deeper x3)');

  // Multi-reason hold (e.g. IHC + Levels simultaneously) + pending stain summary
  const multiHoldPart = { label: 'A', partStatus: 'hold', holdReason: 'IHC', values: {} };
  assert.deepEqual(partHoldReasonsOf(multiHoldPart), ['IHC']);
  togglePartHoldReason(multiHoldPart, 'Levels');
  assert.deepEqual(partHoldReasonsOf(multiHoldPart), ['IHC', 'Levels']);
  assert.equal(multiHoldPart.holdReason, 'IHC');
  assert.equal(formatPartHoldDetail(multiHoldPart), 'On hold (IHC + Levels)');
  multiHoldPart.pendingStains = [
    { name: 'TTF-1', category: 'IHC', block: 'A1', status: 'pending', note: '' },
    { name: 'p40', category: 'IHC', block: 'A1', status: 'pos', note: '' }
  ];
  assert.equal(partPendingStainsOf(multiHoldPart).length, 2);
  assert.equal(formatPartHoldDetail(multiHoldPart), 'On hold (IHC + Levels: 1/2 stains back)');
  togglePartHoldReason(multiHoldPart, 'IHC');
  assert.deepEqual(partHoldReasonsOf(multiHoldPart), ['Levels']);
  assert.equal(multiHoldPart.holdReason, 'Levels');

  const parts = [
    { label: 'A', partStatus: 'ready', values: {} },
    { label: 'B', partStatus: 'hold', holdReasons: ['IHC', 'Levels'], holdNote: 'TTF-1', values: {} },
    { label: 'C', values: {} }
  ];
  const ps = summarisePartStatuses(parts);
  assert.equal(ps.total, 3);
  assert.equal(ps.ready, 1);
  assert.equal(ps.hold, 1);
  assert.equal(ps.draft, 1);
  assert.equal(ps.allReady, false);
  assert.equal(ps.hasExplicitStatus, true);
  assert.equal(ps.summaryText, '1/3 ready · 1 on hold');

  assert.equal(nextPendingPartIndex(parts, 0), 1);
  assert.equal(nextPendingPartIndex(parts, 1), 2);
  assert.equal(nextPendingPartIndex(parts, 2), 1);

  parts[1].partStatus = 'ready';
  parts[2].partStatus = 'ready';
  assert.equal(summarisePartStatuses(parts).allReady, true);
  assert.equal(nextPendingPartIndex(parts, 0), -1);
});

test('per-part readiness caps multi-part cases until all parts are Ready, marks On hold band (<= 74), preserves legacy signed cases, and never leaks into generated report', async () => {
  const { loadAll } = await import('../src/registry.js');
  const { createCase, createPart, generateCase } = await import('../src/engine.js');
  const { buildDocText } = await import('../src/docformat.js');
  const { buildPayload } = await import('../src/lisbridge.js');
  const all = await loadAll();
  const gastricSchema = all.gastric_biopsy.schema;

  // 1. Single-part case explicitly put On hold activates Readiness, emits band 'hold', and caps at <= 74
  const single = createCase(gastricSchema);
  single.meta = { accession: '26ZZ0100', status: 'draft' };
  single.parts[0].partStatus = 'hold';
  single.parts[0].holdReasons = ['IHC', 'Levels'];
  single.parts[0].holdNote = 'H. pylori IHC pending';
  const outSingle = generateCase(all, single);
  const rSingleHold = computeReadiness({ caseState: single, out: outSingle, schemas: [gastricSchema] });
  assert.equal(rSingleHold.band, 'hold');
  assert.equal(rSingleHold.label, 'On hold');
  assert.ok(rSingleHold.score <= 74);
  assert.ok(!outSingle.report.includes('H. pylori IHC pending'));
  assert.ok(!buildPayload(outSingle).includes('H. pylori IHC pending'));
  assert.ok(!buildDocText(single, outSingle).includes('H. pylori IHC pending'));

  // 2. Multi-part case (A ready, B on hold for IHC + Levels, C still draft) -> band 'hold', caps at <= 74
  const multi = createCase(gastricSchema);
  multi.meta = { accession: '26ZZ0101', status: 'draft' };
  multi.parts.push(createPart(gastricSchema, 1), createPart(gastricSchema, 2));
  multi.parts[0].values.site = 'antrum';
  multi.parts[1].values.site = 'body';
  multi.parts[2].values.site = 'incisura';
  multi.parts[0].partStatus = 'ready';
  multi.parts[1].partStatus = 'hold';
  multi.parts[1].holdReasons = ['IHC', 'Levels'];
  multi.parts[1].holdNote = 'Synaptophysin, chromogranin';

  const outMulti = generateCase(all, multi);
  assert.ok(!outMulti.report.includes('Synaptophysin, chromogranin'));
  assert.ok(!outMulti.diagnosis.includes('On hold'));

  const rHold = computeReadiness({ caseState: multi, out: outMulti, schemas: [gastricSchema] });
  assert.equal(rHold.band, 'hold');
  assert.ok(rHold.score <= 74);
  assert.equal(rHold.partProgress.summaryText, '1/3 ready · 1 on hold');

  // 3. Part B IHC arrives and is marked Ready; Part C remains Draft -> caps at <= 89 (Minor edits)
  multi.parts[1].partStatus = 'ready';
  const rTwoOfThree = computeReadiness({ caseState: multi, out: generateCase(all, multi), schemas: [gastricSchema] });
  assert.equal(rTwoOfThree.band, 'minor');
  assert.ok(rTwoOfThree.score <= 89);
  assert.equal(rTwoOfThree.partProgress.summaryText, '2/3 ready');

  // 4. Part C marked Ready -> all 3/3 ready -> reaches 100/100 (Ready to sign)
  multi.parts[2].partStatus = 'ready';
  const rAllReady = computeReadiness({ caseState: multi, out: generateCase(all, multi), schemas: [gastricSchema] });
  assert.equal(rAllReady.score, 100);
  assert.equal(rAllReady.band, 'ready');
  assert.equal(rAllReady.partProgress.allReady, true);

  // 5. Legacy signed multi-part case saved before per-part status existed is not retroactively penalised
  const legacySigned = createCase(gastricSchema);
  legacySigned.meta = { accession: '25ZZ9999', status: 'signed' };
  legacySigned.parts.push(createPart(gastricSchema, 1));
  legacySigned.parts[1].values.site = 'body';
  const rLegacy = computeReadiness({ caseState: legacySigned, out: generateCase(all, legacySigned), schemas: [gastricSchema] });
  assert.equal(rLegacy.score, 100);
  assert.equal(rLegacy.band, 'ready');
});


