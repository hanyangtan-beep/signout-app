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
