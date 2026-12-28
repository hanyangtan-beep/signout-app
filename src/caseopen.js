// Pure helpers for top-left Accession quick-open (Mode A) and top-right Sign & new guardrails.
// Kept DOM-free so unit tests can exercise every edge case without a browser.

import { normaliseAccession } from './docformat.js';
import { partStatusOf, partTagFor, summarisePartStatuses } from './readiness.js';

/**
 * Filter and sort cached Drive case rows for the Accession combobox dropdown.
 * Exact accession matches come first, then prefix matches, then substring matches,
 * breaking ties by most recently updated.
 */
export function filterAccessionMatches(cases, query, limit = 8) {
  const rows = Array.isArray(cases) ? cases : [];
  const q = normaliseAccession(query);
  const scored = [];
  for (const r of rows) {
    const acc = normaliseAccession(r?.accession);
    if (!acc) continue;
    let rank = 3;
    if (!q) rank = 2;
    else if (acc === q) rank = 0;
    else if (acc.startsWith(q)) rank = 1;
    else if (acc.includes(q)) rank = 2;
    else continue;
    scored.push({ row: r, acc, rank, updated: String(r?.updated || '') });
  }
  scored.sort((a, b) => (a.rank - b.rank) || b.updated.localeCompare(a.updated));
  return scored.slice(0, Math.max(1, limit)).map((x) => x.row);
}

/** Return the saved Drive row matching `query` exactly (normalised), or null. */
export function findExactAccessionRow(cases, query) {
  const q = normaliseAccession(query);
  if (!q || !Array.isArray(cases)) return null;
  return cases.find((r) => normaliseAccession(r?.accession) === q) || null;
}

/**
 * Decide whether switching from the current case to `targetAccession` requires a discard confirmation.
 * Typing another accession into the Accession box on a clean saved case switches seamlessly;
 * only real case content edits (`contentDirty`) trigger a discard prompt.
 */
export function assessAccessionSwitch({ currentAccession = '', targetAccession = '', inDrive = false, contentDirty = false } = {}) {
  const cur = normaliseAccession(currentAccession);
  const target = normaliseAccession(targetAccession);
  if (!target) return { action: 'noop', needsConfirm: false, prompt: '' };
  if (inDrive && cur && cur === target) return { action: 'already-open', needsConfirm: false, prompt: '' };
  if (contentDirty) {
    const label = cur || 'this draft';
    return {
      action: 'confirm-discard',
      needsConfirm: true,
      prompt: `Discard unsaved changes to ${label} and open ${target}?`
    };
  }
  return { action: 'open', needsConfirm: false, prompt: '' };
}

/**
 * Build the On-hold guardrail confirmation message for Sign & new.
 * Returns null when no part is explicitly marked On hold (1-click instant Sign & new).
 */
export function signAndNewHoldPrompt(caseState) {
  const parts = caseState?.parts || [];
  const ps = summarisePartStatuses(parts);
  if (!ps.hold) return null;
  const held = parts
    .map((p, idx) => (partStatusOf(p) === 'hold' ? `(${partTagFor(p, idx)})` : ''))
    .filter(Boolean);
  const acc = normaliseAccession(caseState?.meta?.accession) || 'this case';
  const noun = held.length === 1 ? `Part ${held[0]} is` : `Parts ${held.join(', ')} are`;
  return `${noun} still marked On hold.\n\nMark ${acc} as Signed, save to Drive, and start a new case anyway?`;
}

export const OPEN_WORKLIST_FILTERS = Object.freeze([
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'hold', label: 'On hold' },
  { id: 'ready', label: 'Ready' },
  { id: 'signed', label: 'Signed' }
]);

/** Classify a Drive Sheet list row (`A:G` + `I:K`) into triage worklist flags. */
export function classifyCaseWorklist(row) {
  const status = String(row?.status || '').trim().toLowerCase();
  const band = String(row?.review_band || '').trim().toLowerCase();
  const isSigned = status === 'signed';
  const isOnHold = !isSigned && band === 'hold';
  const isReady = !isSigned && !isOnHold && status === 'ready';
  const isActive = !isSigned;
  return { isSigned, isOnHold, isReady, isActive };
}

/** Count saved Drive cases across triage buckets for Open dialog filter badges. */
export function countWorklistBuckets(cases) {
  const rows = Array.isArray(cases) ? cases : [];
  const counts = { all: rows.length, active: 0, hold: 0, ready: 0, signed: 0 };
  for (const r of rows) {
    const c = classifyCaseWorklist(r);
    if (c.isActive) counts.active += 1;
    if (c.isOnHold) counts.hold += 1;
    if (c.isReady) counts.ready += 1;
    if (c.isSigned) counts.signed += 1;
  }
  return counts;
}

/** Filter and sort Drive Sheet rows by triage bucket and accession/template query. */
export function filterWorklistCases(cases, { filter = 'all', query = '' } = {}) {
  const rows = Array.isArray(cases) ? cases : [];
  const fAcc = normaliseAccession(query);
  const fText = String(query || '').trim().toLowerCase();
  return rows
    .filter((r) => {
      const c = classifyCaseWorklist(r);
      if (filter === 'active' && !c.isActive) return false;
      if (filter === 'hold' && !c.isOnHold) return false;
      if (filter === 'ready' && !c.isReady) return false;
      if (filter === 'signed' && !c.isSigned) return false;
      if (!fText) return true;
      const acc = normaliseAccession(r?.accession);
      if (fAcc && acc.includes(fAcc)) return true;
      return String(r?.template || '').toLowerCase().includes(fText);
    })
    .sort((a, b) => String(b?.updated || '').localeCompare(String(a?.updated || '')));
}

/** Return the next unsigned Ready (non-hold) saved case excluding the currently open accession. */
export function findNextReadyCase(cases, currentAccession = '') {
  const cur = normaliseAccession(currentAccession);
  const readyRows = filterWorklistCases(cases, { filter: 'ready' });
  return readyRows.find((r) => normaliseAccession(r?.accession) !== cur) || null;
}

/**
 * Detect whether a newly captured LIS accession already exists in Drive
 * (skipping when that exact Drive case is already open on screen).
 */
export function detectCapturedDuplicate({
  capturedAccession = '',
  currentAccession = '',
  currentInDrive = false,
  cases = []
} = {}) {
  const cap = normaliseAccession(capturedAccession);
  if (!cap) return null;
  const cur = normaliseAccession(currentAccession);
  if (currentInDrive && cur && cur === cap) return null;
  const hit = findExactAccessionRow(cases, cap);
  if (!hit) return null;
  const cls = classifyCaseWorklist(hit);
  return {
    row: hit,
    accession: hit.accession || cap,
    status: String(hit.status || 'draft').toLowerCase(),
    parts: hit.parts || '1',
    template: hit.template || '',
    updated: hit.updated || '',
    isOnHold: cls.isOnHold,
    isSigned: cls.isSigned
  };
}

/**
 * Merge newly harvested LIS meta text (`specimen`, `clinical`, `macro`, `blockKey`) into a
 * previously saved Drive case without touching its existing parts, histology answers, or holds.
 */
export function mergeCapturedFieldsIntoCase(savedCaseState, capturedFields = {}) {
  if (!savedCaseState || !capturedFields || typeof capturedFields !== 'object') {
    return { mergedKeys: [] };
  }
  savedCaseState.meta = { ...(savedCaseState.meta || {}) };
  const mergedKeys = [];
  for (const key of ['specimen', 'clinical', 'macro', 'blockKey']) {
    const incoming = String(capturedFields[key] || '').trim();
    if (!incoming) continue;
    const prev = String(savedCaseState.meta[key] || '').trim();
    if (incoming === prev) continue;
    savedCaseState.meta[key] = incoming;
    if (key === 'macro') savedCaseState.meta.useLisMacro = true;
    mergedKeys.push(key);
  }
  return { mergedKeys };
}

/**
 * Decide whether typing a non-existent accession into the Accession box should start a fresh
 * blank case instead of relabelling the current case in place.
 */
export function shouldStartFreshCaseOnMissingAccession({ currentAccession = '', targetAccession = '', inDrive = false } = {}) {
  if (inDrive) return true;
  const cur = normaliseAccession(currentAccession);
  const target = normaliseAccession(targetAccession);
  return Boolean(cur && cur !== target);
}

/**
 * Decide whether Capture from LIS should clear into a fresh blank case before applying the
 * captured fields (when a clean saved Drive case is open and the capture is for another accession).
 */
export function shouldStartFreshCaseOnCapture({ capturedAccession = '', currentAccession = '', inDrive = false, dirty = false } = {}) {
  if (!inDrive || dirty) return false;
  const cap = normaliseAccession(capturedAccession);
  const cur = normaliseAccession(currentAccession);
  return Boolean(cap && cur && cap !== cur);
}
