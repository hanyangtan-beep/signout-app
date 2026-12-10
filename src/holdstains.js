// Pure helpers for multi-reason On-hold pending stain orders & return-to-Microscopy result insertion.
// Kept DOM-free and decoupled from static ihcinventory.js imports so QMH's 190-stain list stays lazy-loaded.

import { britishise, toAscii } from './style.js';
import { partHoldReasonsOf, partPendingStainsOf, partTagFor, togglePartHoldReason } from './readiness.js';

export const COMMON_SPECIAL_STAINS = Object.freeze([
  { name: 'PAS', desc: 'Periodic acid-Schiff' },
  { name: 'PAS-D', desc: 'Periodic acid-Schiff with diastase' },
  { name: 'GMS', desc: 'Grocott methenamine silver' },
  { name: 'ZN', desc: 'Ziehl-Neelsen (acid-fast bacilli)' },
  { name: 'Modified ZN', desc: 'Fite / Wade-Fite / modified acid-fast' },
  { name: 'Congo red', desc: 'Amyloid (apple-green birefringence)' },
  { name: 'Masson trichrome', desc: 'Collagen / fibrosis' },
  { name: 'Reticulin', desc: 'Reticulin fibres' },
  { name: 'Perls Prussian blue', desc: 'Haemosiderin / iron' },
  { name: 'Alcian blue', desc: 'Acid mucin' },
  { name: 'Alcian blue / PAS', desc: 'Combined neutral and acid mucin' },
  { name: 'Giemsa', desc: 'Helicobacter / mast cells / organisms' },
  { name: 'Warthin-Starry', desc: 'Spirochaetes / Helicobacter' },
  { name: 'Fontana-Masson', desc: 'Melanin / argentaffin' },
  { name: 'EVG', desc: 'Elastic van Gieson' },
  { name: 'Orcein', desc: 'Elastic fibres / HBsAg / copper-associated protein' },
  { name: 'Mucicarmine', desc: 'Epithelial mucin / Cryptococcus' },
  { name: 'Oil Red O', desc: 'Lipid' },
  { name: 'Gram', desc: 'Bacteria' },
  { name: 'Von Kossa', desc: 'Calcium' },
  { name: 'Luxol fast blue', desc: 'Myelin' }
]);

export const STAIN_RESULT_OPTIONS = Object.freeze([
  { id: 'pending', symbol: '?', label: 'Pending' },
  { id: 'pos', symbol: '+', label: 'Positive' },
  { id: 'neg', symbol: '−', label: 'Negative' },
  { id: 'equiv', symbol: '±', label: 'Focal / equivocal' }
]);

/** Priority order of schema text/textarea fields verified to render into Microscopic examination. */
export const MICROSCOPY_FIELD_PRIORITY = Object.freeze([
  'ihcText',
  'ihc',
  'otherIhc',
  'otherStains',
  'stainsNote',
  'ihcOther',
  'ancillary',
  'additionalNotes',
  'histologyNotes',
  'morphNotes',
  'microDescription',
  'microscopy'
]);

const NON_STAIN_HOLD_REASONS = new Set(['Levels', 'Decal', 'Molecular', 'Consult', 'Recuts']);

function normKey(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function tidy(s) {
  return britishise(toAscii(String(s || ''))).replace(/\s+/g, ' ').trim();
}

function joinBritish(items) {
  if (!items.length) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * Search QMH in-house Immuno/ISH inventory + common special stains.
 * Always displays standard pathology names (never raw cryptic LIS codes).
 */
export function searchOrderableStains(query, inventory = [], limit = 8) {
  const qRaw = String(query || '').trim();
  const qNorm = normKey(qRaw);
  const qLower = qRaw.toLowerCase();

  const pool = [];
  const seen = new Set();

  for (const item of Array.isArray(inventory) ? inventory : []) {
    if (!item || item.isControl) continue;
    const name = String(item.displayName || item.code || '').trim();
    if (!name) continue;
    const dedup = normKey(name);
    if (seen.has(dedup)) continue;
    seen.add(dedup);
    pool.push({
      name,
      category: item.reqType === 'ISH' ? 'ISH' : 'IHC',
      inHouse: true,
      code: String(item.code || ''),
      desc: String(item.desc || '')
    });
  }

  for (const sp of COMMON_SPECIAL_STAINS) {
    const dedup = normKey(sp.name);
    if (seen.has(dedup)) continue;
    seen.add(dedup);
    pool.push({
      name: sp.name,
      category: 'Special',
      inHouse: true,
      code: '',
      desc: sp.desc
    });
  }

  if (!qNorm) return pool.slice(0, Math.max(1, limit));

  const scored = [];
  for (const entry of pool) {
    const nName = normKey(entry.name);
    const nCode = normKey(entry.code);
    const descLower = entry.desc.toLowerCase();
    let rank = 99;
    if (nName === qNorm || (nCode && nCode === qNorm)) rank = 0;
    else if (nName.startsWith(qNorm) || (nCode && nCode.startsWith(qNorm))) rank = 1;
    else if (nName.includes(qNorm) || (nCode && nCode.includes(qNorm))) rank = 2;
    else if (descLower.includes(qLower)) rank = 3;
    else continue;
    scored.push({ entry, rank });
  }

  scored.sort((a, b) => (a.rank - b.rank) || a.entry.name.localeCompare(b.entry.name));
  return scored.slice(0, Math.max(1, limit)).map((x) => x.entry);
}

/**
 * Parse comma- or semicolon-separated stain entry (e.g. "TTF-1, p40, PAS-D"),
 * normalising recognised stains to standard QMH display names and categories.
 */
export function parseStainInputList(raw, inventory = [], findHospitalStainFn = null) {
  const tokens = String(raw || '')
    .split(/[,;\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const out = [];
  const seen = new Set();

  for (const tok of tokens) {
    const k = normKey(tok);
    if (!k) continue;
    let resolved = null;
    const sp = COMMON_SPECIAL_STAINS.find((s) => normKey(s.name) === k);
    if (sp) {
      resolved = { name: sp.name, category: 'Special' };
    } else if (typeof findHospitalStainFn === 'function') {
      const hit = findHospitalStainFn(tok);
      if (hit && !hit.isControl) {
        resolved = { name: hit.displayName || hit.code, category: hit.reqType === 'ISH' ? 'ISH' : 'IHC' };
      }
    }
    if (!resolved && Array.isArray(inventory) && inventory.length) {
      const hit = inventory.find((item) => !item?.isControl && (normKey(item.displayName) === k || normKey(item.code) === k));
      if (hit) resolved = { name: hit.displayName || hit.code, category: hit.reqType === 'ISH' ? 'ISH' : 'IHC' };
    }
    if (!resolved) {
      resolved = { name: toAscii(tok).trim(), category: 'IHC' };
    }
    const dedup = normKey(resolved.name);
    if (seen.has(dedup)) continue;
    seen.add(dedup);
    out.push(resolved);
  }
  return out;
}

/**
 * Add one or more stains onto `part.pendingStains` (deduplicated by name + block)
 * and ensure the corresponding hold reason (`IHC` or `Special stains`) is active.
 */
export function addPendingStainsToPart(part, rawInput, { block = '', inventory = [], findHospitalStainFn = null } = {}) {
  if (!part) return [];
  const parsed = parseStainInputList(rawInput, inventory, findHospitalStainFn);
  if (!parsed.length) return [];
  const cleanBlock = toAscii(String(block || '')).trim();
  const existing = partPendingStainsOf(part);
  const next = [...existing];
  const added = [];

  for (const item of parsed) {
    const dup = next.some((s) => normKey(s.name) === normKey(item.name) && normKey(s.block) === normKey(cleanBlock));
    if (dup) continue;
    const entry = {
      name: item.name,
      category: item.category,
      block: cleanBlock,
      status: 'pending',
      note: '',
      inserted: false
    };
    next.push(entry);
    added.push(entry);
  }

  if (added.length) {
    part.pendingStains = next;
    const reasons = partHoldReasonsOf(part);
    if (added.some((s) => s.category === 'IHC' || s.category === 'ISH') && !reasons.includes('IHC')) {
      togglePartHoldReason(part, 'IHC');
    }
    if (added.some((s) => s.category === 'Special') && !reasons.includes('Special stains')) {
      togglePartHoldReason(part, 'Special stains');
    }
  }
  return added;
}

/**
 * Build a concise, PHI-free lab order string for clipboard copy
 * (e.g. "Block A1: TTF-1, p40; Levels — deeper x3").
 */
export function buildStainOrderText(part, partIndex = 0, { multiPart = false } = {}) {
  if (!part) return '';
  const stains = partPendingStainsOf(part);
  const reasons = partHoldReasonsOf(part);
  const note = toAscii(String(part.holdNote || '')).trim();
  const clauses = [];

  if (stains.length) {
    const byBlock = new Map();
    for (const s of stains) {
      const key = s.block || '';
      if (!byBlock.has(key)) byBlock.set(key, []);
      byBlock.get(key).push(s.name);
    }
    for (const [blk, names] of byBlock.entries()) {
      if (blk) {
        const prefix = /^block\s+/i.test(blk) ? blk : `Block ${blk}`;
        clauses.push(`${prefix}: ${names.join(', ')}`);
      } else {
        clauses.push(names.join(', '));
      }
    }
  }

  const extraReasons = reasons.filter((r) => NON_STAIN_HOLD_REASONS.has(r) || (!stains.length && (r === 'IHC' || r === 'Special stains')));
  if (extraReasons.length) clauses.push(extraReasons.join(', '));
  if (note) clauses.push(note);

  const body = clauses.join('; ');
  if (!body) return '';
  const tag = partTagFor(part, partIndex);
  return multiPart && !/^Block\s+/i.test(body) ? `(${tag}) ${body}` : body;
}

function formatStainToken(s) {
  const note = tidy(s.note);
  return note ? `${s.name} (${note})` : s.name;
}

function buildGroupSentence(group, { singularPrefix, pluralPrefix, mixedPrefix }) {
  const pos = group.filter((s) => s.status === 'pos').map(formatStainToken);
  const equiv = group.filter((s) => s.status === 'equiv').map(formatStainToken);
  const neg = group.filter((s) => s.status === 'neg').map(formatStainToken);
  const clauses = [];
  if (pos.length) clauses.push(`positive for ${joinBritish(pos)}`);
  if (equiv.length) clauses.push(`focal/equivocal for ${joinBritish(equiv)}`);
  if (neg.length) clauses.push(`negative for ${joinBritish(neg)}`);
  if (!clauses.length) return '';

  if (clauses.length === 1 && neg.length && !pos.length && !equiv.length && singularPrefix && pluralPrefix) {
    return group.length === 1
      ? `${singularPrefix} for ${joinBritish(neg)} is negative.`
      : `${pluralPrefix} for ${joinBritish(neg)} are negative.`;
  }
  return `${mixedPrefix} is ${joinBritish(clauses)}.`;
}

/**
 * Format resulted stains (`pos` / `neg` / `equiv`) into British-English house-style Microscopy prose.
 * Ignores still-pending stains.
 */
export function formatStainResultsSentence(stainsInput = []) {
  const stains = Array.isArray(stainsInput) ? stainsInput : [];
  const resulted = stains.filter((s) => s && s.name && s.status && s.status !== 'pending');
  const pendingCount = stains.filter((s) => s && s.name && (!s.status || s.status === 'pending')).length;

  const ihc = resulted.filter((s) => s.category !== 'Special' && s.category !== 'ISH');
  const ish = resulted.filter((s) => s.category === 'ISH');
  const special = resulted.filter((s) => s.category === 'Special');

  const sentences = [];
  if (ihc.length) {
    sentences.push(buildGroupSentence(ihc, { mixedPrefix: 'Immunohistochemical staining' }));
  }
  if (ish.length) {
    const cleanIsh = ish.map((s) => ({ ...s, name: s.name.replace(/\s+ISH$/i, '') }));
    sentences.push(buildGroupSentence(cleanIsh, { mixedPrefix: 'In situ hybridisation' }));
  }
  if (special.length) {
    sentences.push(buildGroupSentence(special, {
      singularPrefix: 'Special stain',
      pluralPrefix: 'Special stains',
      mixedPrefix: 'Special staining'
    }));
  }

  return {
    sentence: britishise(toAscii(sentences.filter(Boolean).join(' '))).trim(),
    resultedCount: resulted.length,
    pendingCount,
    ihcCount: ihc.length + ish.length,
    specialCount: special.length
  };
}

/**
 * Insert a formatted IHC/special-stain sentence into Microscopic examination:
 * prefers the highest-priority visible schema field that genuinely renders into `out.microscopy`,
 * falling back to appending cleanly onto `caseState.edits.microscopy` (so it always lands in
 * Microscopic examination and flows into Copy Micro + Dx).
 */
export function insertStainsIntoMicroscopy({
  caseState,
  partIndex = 0,
  schema,
  generateFn,
  fieldVisibleFn = () => true,
  sentence = ''
} = {}) {
  const clean = britishise(toAscii(String(sentence || ''))).trim();
  if (!clean || !caseState) return { ok: false, reason: 'Nothing to insert.' };
  const part = caseState.parts?.[partIndex];
  if (!part) return { ok: false, reason: 'Part not found.' };

  const currentOut = typeof generateFn === 'function' ? generateFn(caseState) : null;
  const currentMicro = String(caseState.edits?.microscopy ?? currentOut?.microscopy ?? '');
  if (currentMicro.includes(clean)) {
    return { ok: false, reason: 'This stain summary is already in Microscopic examination.' };
  }

  // If the user has a manual Microscopy block edit active, append straight onto the edit so it renders immediately.
  if (caseState.edits && typeof caseState.edits.microscopy === 'string') {
    const prevEdit = caseState.edits.microscopy;
    const prefix = caseState.parts.length > 1 ? `(${partTagFor(part, partIndex)}) ` : '';
    const line = `${prefix}${clean}`;
    const sep = prevEdit.trim() ? '\n\n' : '';
    caseState.edits.microscopy = `${prevEdit.trimEnd()}${sep}${line}`;
    return { ok: true, mode: 'edit', prevEdit, hadEdit: true, insertedText: line };
  }

  // Otherwise try visible Microscopy-rendering schema fields in priority order, verifying live output.
  if (schema && Array.isArray(schema.fields) && typeof generateFn === 'function') {
    const byId = new Map(schema.fields.map((f) => [f.id, f]));
    for (const fid of MICROSCOPY_FIELD_PRIORITY) {
      const field = byId.get(fid);
      if (!field || (field.type !== 'text' && field.type !== 'textarea')) continue;
      if (!fieldVisibleFn(field, part, caseState)) continue;
      const prevValue = part.values?.[fid];
      const existingText = String(prevValue || '').trim();
      const sep = existingText ? (field.type === 'textarea' ? '\n' : ' ') : '';
      part.values = { ...(part.values || {}), [fid]: `${existingText}${sep}${clean}` };
      const nextOut = generateFn(caseState);
      if (String(nextOut?.microscopy || '').includes(clean)) {
        return {
          ok: true,
          mode: 'field',
          fieldId: fid,
          fieldLabel: field.label || fid,
          prevValue,
          insertedText: clean
        };
      }
      // Roll back if this field does not render into Microscopic examination in the current state.
      if (prevValue === undefined) delete part.values[fid];
      else part.values[fid] = prevValue;
    }
  }

  // Guaranteed fallback: append cleanly to Microscopic examination edit block.
  const baseMicro = String(currentOut?.microscopy || '').trimEnd();
  const prefix = caseState.parts.length > 1 ? `(${partTagFor(part, partIndex)}) ` : '';
  const line = `${prefix}${clean}`;
  caseState.edits = { ...(caseState.edits || {}) };
  caseState.edits.microscopy = baseMicro ? `${baseMicro}\n\n${line}` : line;
  return { ok: true, mode: 'edit', prevEdit: undefined, hadEdit: false, insertedText: line };
}
