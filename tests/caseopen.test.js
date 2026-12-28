import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterAccessionMatches,
  findExactAccessionRow,
  assessAccessionSwitch,
  signAndNewHoldPrompt,
  classifyCaseWorklist,
  countWorklistBuckets,
  filterWorklistCases,
  findNextReadyCase,
  detectCapturedDuplicate,
  mergeCapturedFieldsIntoCase,
  shouldStartFreshCaseOnMissingAccession,
  shouldStartFreshCaseOnCapture
} from '../src/caseopen.js';

const ROWS = [
  { accession: 'S26-04170', status: 'ready', review_band: 'ready', template: 'gastric_biopsy', updated: '2026-12-09T10:00:00Z' },
  { accession: 'S26-04182', status: 'draft', review_band: 'hold', template: 'lung_carcinoma', updated: '2026-12-09T11:30:00Z' },
  { accession: 'S26-14182', status: 'signed', review_band: 'ready', template: 'colonic_polyp', updated: '2026-12-09T12:00:00Z' },
  { accession: 'S26-041820', status: 'draft', review_band: 'minor', template: 'breast_biopsy', updated: '2026-12-09T12:10:00Z' }
];

test('filterAccessionMatches prioritises exact, then prefix, then substring matches by recency', () => {
  const res = filterAccessionMatches(ROWS, 's26-04182');
  assert.deepEqual(res.map((r) => r.accession), ['S26-04182', 'S26-041820']);

  const sub = filterAccessionMatches(ROWS, '4182');
  assert.deepEqual(sub.map((r) => r.accession), ['S26-041820', 'S26-14182', 'S26-04182']);

  const all = filterAccessionMatches(ROWS, '');
  assert.equal(all[0].accession, 'S26-041820');
  assert.equal(all.length, 4);
});

test('findExactAccessionRow normalises case and whitespace/hyphens', () => {
  assert.equal(findExactAccessionRow(ROWS, ' s26-04170 ')?.accession, 'S26-04170');
  assert.equal(findExactAccessionRow(ROWS, 'S26-041'), null);
});

test('assessAccessionSwitch switches seamlessly from a clean saved case and guards real content edits', () => {
  // Clean saved case -> typing another accession switches with zero discard confirm
  assert.deepEqual(
    assessAccessionSwitch({ currentAccession: 'S26-04170', targetAccession: 'S26-04182', inDrive: true, contentDirty: false }),
    { action: 'open', needsConfirm: false, prompt: '' }
  );

  // Already open clean/dirty saved case -> noop already-open
  assert.deepEqual(
    assessAccessionSwitch({ currentAccession: 'S26-04170', targetAccession: 's26-04170', inDrive: true, contentDirty: true }),
    { action: 'already-open', needsConfirm: false, prompt: '' }
  );

  // Real content edited -> prompts discard naming the current accession
  const dirty = assessAccessionSwitch({ currentAccession: 'S26-04170', targetAccession: 'S26-04182', inDrive: true, contentDirty: true });
  assert.equal(dirty.action, 'confirm-discard');
  assert.equal(dirty.needsConfirm, true);
  assert.match(dirty.prompt, /S2604170/);
  assert.match(dirty.prompt, /S2604182/);
});

test('signAndNewHoldPrompt confirms only when a part is explicitly marked On hold', () => {
  assert.equal(signAndNewHoldPrompt({
    meta: { accession: 'S26-04170' },
    parts: [{ label: 'A', partStatus: 'ready' }, { label: 'B', partStatus: 'draft' }]
  }), null);

  const single = signAndNewHoldPrompt({
    meta: { accession: 'S26-04182' },
    parts: [{ label: 'A', partStatus: 'ready' }, { label: 'B', partStatus: 'hold', holdReason: 'IHC' }]
  });
  assert.match(single, /Part \(B\) is still marked On hold/);
  assert.match(single, /S2604182/);

  const multi = signAndNewHoldPrompt({
    meta: { accession: 'S26-04183' },
    parts: [{ label: 'A', partStatus: 'hold' }, { label: 'C', partStatus: 'hold' }]
  });
  assert.match(multi, /Parts \(A\), \(C\) are still marked On hold/);
});

test('worklist triage classifies On hold, Ready, Active, and Signed buckets and finds Next Ready case', () => {
  assert.deepEqual(classifyCaseWorklist(ROWS[1]), { isSigned: false, isOnHold: true, isReady: false, isActive: true });
  assert.deepEqual(classifyCaseWorklist(ROWS[0]), { isSigned: false, isOnHold: false, isReady: true, isActive: true });
  assert.deepEqual(classifyCaseWorklist(ROWS[2]), { isSigned: true, isOnHold: false, isReady: false, isActive: false });

  assert.deepEqual(countWorklistBuckets(ROWS), { all: 4, active: 3, hold: 1, ready: 1, signed: 1 });
  assert.deepEqual(filterWorklistCases(ROWS, { filter: 'hold' }).map((r) => r.accession), ['S26-04182']);
  assert.deepEqual(filterWorklistCases(ROWS, { filter: 'ready' }).map((r) => r.accession), ['S26-04170']);
  assert.deepEqual(filterWorklistCases(ROWS, { filter: 'signed' }).map((r) => r.accession), ['S26-14182']);
  assert.deepEqual(filterWorklistCases(ROWS, { filter: 'active' }).map((r) => r.accession), ['S26-041820', 'S26-04182', 'S26-04170']);
  assert.deepEqual(filterWorklistCases(ROWS, { filter: 'all', query: 'lung' }).map((r) => r.accession), ['S26-04182']);

  assert.equal(findNextReadyCase(ROWS, 'S26-04182')?.accession, 'S26-04170');
  assert.equal(findNextReadyCase(ROWS, 'S26-04170'), null);
});

test('detectCapturedDuplicate flags existing Drive accessions and mergeCapturedFieldsIntoCase updates LIS meta without clobbering saved parts', () => {
  const hit = detectCapturedDuplicate({
    capturedAccession: 's26-04182',
    currentAccession: '',
    currentInDrive: false,
    cases: ROWS
  });
  assert.equal(hit?.accession, 'S26-04182');
  assert.equal(hit?.isOnHold, true);

  // Already open Drive case does not trigger duplicate warning
  assert.equal(detectCapturedDuplicate({
    capturedAccession: 'S26-04182',
    currentAccession: 'S26-04182',
    currentInDrive: true,
    cases: ROWS
  }), null);

  const saved = {
    meta: { accession: 'S2604182', specimen: '(A) Lung wedge', clinical: 'RUL nodule', macro: 'Old frozen gross' },
    parts: [{ label: 'A', partStatus: 'hold', holdReasons: ['IHC', 'Levels'], values: { histType: 'Adenocarcinoma' } }]
  };
  const { mergedKeys } = mergeCapturedFieldsIntoCase(saved, {
    specimen: '(A) Lung wedge',
    clinical: 'RUL nodule, FDG-avid',
    macro: 'Updated paraffin gross measuring 4.5 x 3.2 x 2.0 cm.'
  });
  assert.deepEqual(mergedKeys, ['clinical', 'macro']);
  assert.equal(saved.meta.useLisMacro, true);
  assert.equal(saved.parts[0].partStatus, 'hold');
  assert.deepEqual(saved.parts[0].holdReasons, ['IHC', 'Levels']);
  assert.equal(saved.parts[0].values.histType, 'Adenocarcinoma');
});

test('shouldStartFreshCaseOnMissingAccession starts a clean case from a saved case or different committed accession', () => {
  // Unsaved blank draft with no committed accession -> keep drafting in place
  assert.equal(shouldStartFreshCaseOnMissingAccession({ currentAccession: '', targetAccession: 'S26-09999', inDrive: false }), false);
  // Same normalised accession (unsaved) -> keep drafting in place
  assert.equal(shouldStartFreshCaseOnMissingAccession({ currentAccession: 'S26-04501', targetAccession: 's2604501', inDrive: false }), false);
  // Saved Drive case (even if same/empty currentAccession) -> start fresh
  assert.equal(shouldStartFreshCaseOnMissingAccession({ currentAccession: 'S26-04501', targetAccession: 'S26-09999', inDrive: true }), true);
  assert.equal(shouldStartFreshCaseOnMissingAccession({ currentAccession: '', targetAccession: 'S26-09999', inDrive: true }), true);
  // Different committed accession -> start fresh
  assert.equal(shouldStartFreshCaseOnMissingAccession({ currentAccession: 'S26-04501', targetAccession: 'S26-09999', inDrive: false }), true);
});

test('shouldStartFreshCaseOnCapture clears only when a clean saved case is open and a different accession is captured', () => {
  // Clean saved case + different accession (ignoring hyphens/case) -> start fresh
  assert.equal(shouldStartFreshCaseOnCapture({ capturedAccession: 'S26-09999', currentAccession: 'S2604501', inDrive: true, dirty: false }), true);
  // Same normalised accession -> keep current case (no false reset)
  assert.equal(shouldStartFreshCaseOnCapture({ capturedAccession: 's26-04501', currentAccession: 'S2604501', inDrive: true, dirty: false }), false);
  // Dirty saved case -> do not silently discard unsaved work
  assert.equal(shouldStartFreshCaseOnCapture({ capturedAccession: 'S26-09999', currentAccession: 'S2604501', inDrive: true, dirty: true }), false);
  // Unsaved draft -> keep drafting in place
  assert.equal(shouldStartFreshCaseOnCapture({ capturedAccession: 'S26-09999', currentAccession: 'S2604501', inDrive: false, dirty: false }), false);
  // Missing accession in capture -> do not clear
  assert.equal(shouldStartFreshCaseOnCapture({ capturedAccession: '', currentAccession: 'S2604501', inDrive: true, dirty: false }), false);
});

