import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterAccessionMatches,
  findExactAccessionRow,
  assessAccessionSwitch,
  signAndNewHoldPrompt
} from '../src/caseopen.js';

const ROWS = [
  { accession: 'S26-04170', status: 'ready', updated: '2026-12-09T10:00:00Z' },
  { accession: 'S26-04182', status: 'draft', updated: '2026-12-09T11:30:00Z' },
  { accession: 'S26-14182', status: 'signed', updated: '2026-12-09T12:00:00Z' },
  { accession: 'S26-041820', status: 'draft', updated: '2026-12-09T12:10:00Z' }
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
    parts: [{ label: 'A', partStatus: 'ready' }, { label: 'B', partStatus: 'hold', holdReason: 'Awaiting IHC' }]
  });
  assert.match(single, /Part \(B\) is still marked On hold/);
  assert.match(single, /S2604182/);

  const multi = signAndNewHoldPrompt({
    meta: { accession: 'S26-04183' },
    parts: [{ label: 'A', partStatus: 'hold' }, { label: 'C', partStatus: 'hold' }]
  });
  assert.match(multi, /Parts \(A\), \(C\) are still marked On hold/);
});
