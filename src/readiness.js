// Pre-sign-out Readiness Score (rubric v1, calibrated against 9,337 authorised 2021-2026 reports).
//
// Pure functions: combines deterministic engine Checks, multi-part reconciliation, proofreading
// rule/model items, Gemini Staging Audit findings, and Block-Key reconciliation into a 0-100
// readiness score across 6 weighted clinical buckets with explicit blocking caps and staleness.

import { isAuditEligible, auditChangedSections } from './aiaudit.js';
import { defaultValues, linkedDefault, normalisePart, applyPreset } from './engine.js';
import { reportSections, ruleChecks, openItems, changedSince, sectionOf } from './proofread.js';

export const READINESS_RUBRIC_VERSION = 'v1';

export const BUCKETS = [
  { id: 'completeness', label: 'Completeness', max: 25 },
  { id: 'reconciliation', label: 'Reconciliation', max: 25 },
  { id: 'staging', label: 'Staging & grading', max: 20 },
  { id: 'dxBody', label: 'Diagnosis <-> body', max: 15 },
  { id: 'ancillary', label: 'Ancillary & IHC', max: 5 },
  { id: 'style', label: 'House style', max: 10 }
];

export const BAND_META = {
  pending: { id: 'pending', label: 'Drafting', shortLabel: '—', tone: 'muted' },
  ready: { id: 'ready', label: 'Ready to sign', shortLabel: 'Ready', tone: 'ready' },
  unverified: { id: 'unverified', label: 'Checks OK · run audit', shortLabel: 'Run audit', tone: 'info' },
  minor: { id: 'minor', label: 'Minor edits', shortLabel: 'Minor edits', tone: 'minor' },
  hold: { id: 'hold', label: 'On hold', shortLabel: 'On hold', tone: 'warn' },
  reconcile: { id: 'reconcile', label: 'Reconcile before signing', shortLabel: 'Reconcile', tone: 'warn' },
  blocked: { id: 'blocked', label: 'Not ready', shortLabel: 'Not ready', tone: 'blocked' }
};

function isBritishSpellingOnly(item) {
  return item?.source === 'rule' && String(item?.why || '') === 'British spelling';
}

function classifyRuleItem(item) {
  const why = String(item?.why || '');
  if (isBritishSpellingOnly(item)) return { bucket: 'style', pts: 0, blocking: false, kind: 'british-spelling' };
  if (item.kind !== 'check') {
    const pts = item.kind === 'rewrite' ? 4 : 2;
    return { bucket: 'style', pts, blocking: false, kind: item.kind };
  }
  if (why.includes('left in')) {
    return { bucket: 'completeness', pts: 25, blocking: true, kind: 'placeholder' };
  }
  if (why.includes('specimen says') || why.includes('The specimen says') || why.includes('missing from Diagnosis') || why.includes('not in Specimen')) {
    return { bucket: 'reconciliation', pts: 25, blocking: true, kind: 'laterality-or-part' };
  }
  if (why.includes('Possible unit mismatch')) {
    return { bucket: 'reconciliation', pts: 5, blocking: false, kind: 'unit-mismatch' };
  }
  if (why.includes('bracket is not closed')) {
    return { bucket: 'style', pts: 2, blocking: false, kind: 'bracket' };
  }
  if (why.includes('Markdown')) {
    return { bucket: 'dxBody', pts: 5, blocking: false, kind: 'markdown' };
  }
  // Model-flagged clinical check or fact-change suggestion
  return { bucket: 'dxBody', pts: 7, blocking: false, kind: 'clinical-check' };
}

function auditBucketFor(category) {
  switch (String(category || '').toLowerCase()) {
    case 'omission': return 'completeness';
    case 'laterality':
    case 'margins':
    case 'cross-part': return 'reconciliation';
    case 'staging':
    case 'grading': return 'staging';
    case 'biomarkers': return 'ancillary';
    case 'cpc':
    case 'history':
    default: return 'dxBody';
  }
}

function auditDeduction(severity, category) {
  const sev = String(severity || 'warn').toLowerCase();
  if (sev === 'critical') return 25;
  if (sev === 'info') return category === 'biomarkers' ? 1 : 2;
  switch (String(category || '').toLowerCase()) {
    case 'staging':
    case 'grading': return 12;
    case 'laterality':
    case 'margins':
    case 'cross-part':
    case 'cpc': return 10;
    case 'omission':
    case 'history': return 8;
    case 'biomarkers': return 5;
    default: return 8;
  }
}

function blockCheckBucketFor(category) {
  switch (String(category || '').toLowerCase()) {
    case 'blocks':
    case 'omission': return 'completeness';
    default: return 'reconciliation';
  }
}

function isEmptyVal(v) {
  if (v === null || v === undefined || v === '' || v === false) return true;
  if (Array.isArray(v)) return v.length === 0;
  return false;
}

export const PART_STATUSES = ['draft', 'hold', 'ready'];
export const HOLD_REASONS = ['IHC', 'Levels', 'Decal', 'Special stains', 'Molecular', 'Consult', 'Recuts'];

const PART_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function partStatusOf(part) {
  const s = String(part?.partStatus || '').trim().toLowerCase();
  return s === 'ready' || s === 'hold' ? s : 'draft';
}

export function partTagFor(part, idx = 0) {
  const base = String(part?.label || PART_LETTERS[idx] || idx + 1).trim();
  return part?.linked ? `${base} syn` : base;
}

const VALID_STAIN_STATUSES = new Set(['pending', 'pos', 'neg', 'equiv']);

/** Return canonical array of selected hold reasons for a part (backward-compatible with legacy `part.holdReason`). */
export function partHoldReasonsOf(part) {
  const raw = Array.isArray(part?.holdReasons)
    ? part.holdReasons
    : (String(part?.holdReason || '').trim() ? [part.holdReason] : []);
  const seen = new Set();
  const known = [];
  const custom = [];
  for (const r of raw) {
    const clean = String(r || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const canon = HOLD_REASONS.find((h) => h.toLowerCase() === key);
    if (canon) known.push(canon);
    else custom.push(clean);
  }
  known.sort((a, b) => HOLD_REASONS.indexOf(a) - HOLD_REASONS.indexOf(b));
  return [...known, ...custom];
}

/** Toggle a single hold reason on `part` (mutates `part.holdReasons` and keeps legacy `part.holdReason` synced). */
export function togglePartHoldReason(part, reason) {
  if (!part) return [];
  const clean = String(reason || '').trim();
  if (!clean) return partHoldReasonsOf(part);
  const current = partHoldReasonsOf(part);
  const idx = current.findIndex((r) => r.toLowerCase() === clean.toLowerCase());
  const next = idx >= 0 ? current.filter((_, j) => j !== idx) : [...current, clean];
  const ordered = partHoldReasonsOf({ holdReasons: next });
  if (ordered.length) {
    part.holdReasons = ordered;
    part.holdReason = ordered[0];
  } else {
    delete part.holdReasons;
    delete part.holdReason;
  }
  return ordered;
}

/** Normalised array of pending/ordered stains stored on a part (private workflow metadata, never auto-printed). */
export function partPendingStainsOf(part) {
  if (!Array.isArray(part?.pendingStains)) return [];
  return part.pendingStains
    .map((s) => {
      if (!s || typeof s !== 'object') return null;
      const name = String(s.name || '').trim();
      if (!name) return null;
      const st = String(s.status || 'pending').trim().toLowerCase();
      return {
        name,
        category: s.category === 'Special' || s.category === 'ISH' ? s.category : 'IHC',
        block: String(s.block || '').trim(),
        status: VALID_STAIN_STATUSES.has(st) ? st : 'pending',
        note: String(s.note || '').trim(),
        inserted: !!s.inserted
      };
    })
    .filter(Boolean);
}

export function formatPartHoldDetail(part) {
  const reasons = partHoldReasonsOf(part);
  const reasonsText = reasons.join(' + ');
  const stains = partPendingStainsOf(part);
  const note = String(part?.holdNote || '').trim();
  let stainText = '';
  if (stains.length) {
    const resulted = stains.filter((s) => s.status !== 'pending').length;
    if (resulted > 0) {
      stainText = `${resulted}/${stains.length} stain${stains.length === 1 ? '' : 's'} back`;
    } else if (stains.length <= 3) {
      stainText = stains.map((s) => s.name).join(', ');
    } else {
      stainText = `${stains.slice(0, 3).map((s) => s.name).join(', ')} +${stains.length - 3}`;
    }
  }
  const detail = [stainText, note].filter(Boolean).join(' · ');
  if (reasonsText && detail) return `On hold (${reasonsText}: ${detail})`;
  if (reasonsText) return `On hold (${reasonsText})`;
  if (detail) return `On hold (${detail})`;
  return 'On hold';
}

export function summarisePartStatuses(parts = []) {
  const list = Array.isArray(parts) ? parts : [];
  let ready = 0;
  let hold = 0;
  let draft = 0;
  let pendingStains = 0;
  let resultedStains = 0;
  let hasExplicitStatus = false;
  for (const p of list) {
    const st = partStatusOf(p);
    if (st === 'ready') { ready += 1; hasExplicitStatus = true; }
    else if (st === 'hold') { hold += 1; hasExplicitStatus = true; }
    else draft += 1;
    const stains = partPendingStainsOf(p);
    for (const s of stains) {
      if (s.status === 'pending') pendingStains += 1;
      else resultedStains += 1;
    }
    if (partHoldReasonsOf(p).length > 0 || stains.length > 0 || String(p?.holdNote || '').trim()) {
      hasExplicitStatus = true;
    }
  }
  const total = list.length;
  const allReady = total > 0 && ready === total;
  let summaryText = '';
  if (total > 1) {
    summaryText = hold > 0 ? `${ready}/${total} ready · ${hold} on hold` : `${ready}/${total} ready`;
  } else if (total === 1 && hold > 0) {
    summaryText = formatPartHoldDetail(list[0]);
  }
  return { total, ready, hold, draft, pendingStains, resultedStains, allReady, hasExplicitStatus, summaryText };
}

/** Next part index after `fromIndex` whose status is not 'ready' (cycles around), or -1 when all parts are ready. */
export function nextPendingPartIndex(parts = [], fromIndex = -1) {
  const list = Array.isArray(parts) ? parts : [];
  const n = list.length;
  if (!n) return -1;
  for (let step = 1; step <= n; step += 1) {
    const idx = ((fromIndex + step) % n + n) % n;
    if (partStatusOf(list[idx]) !== 'ready') return idx;
  }
  return -1;
}

function hasUserInput(caseState, schemas = [], auditResult = null, blockResult = null, userEdited = false) {
  if (!caseState) return false;
  const meta = caseState.meta || {};
  const status = String(meta.status || 'draft').trim().toLowerCase();
  if (status === 'ready' || status === 'signed') return true;
  if (userEdited) return true;
  if (String(caseState.comment || '').trim()) return true;
  if (Object.keys(caseState.edits || {}).length > 0) return true;
  if (Object.values(caseState.patches || {}).some((p) => Array.isArray(p) && p.length > 0)) return true;
  if (caseState.audit?.at || caseState.proofread?.at || auditResult || blockResult) return true;

  const parts = Array.isArray(caseState.parts) ? caseState.parts : [];
  if (summarisePartStatuses(parts).hasExplicitStatus) return true;

  const hasSchemaFields = (schemas || []).some((s) => Array.isArray(s?.fields));
  if (!hasSchemaFields) {
    // Fallback for synthetic unit-test fixtures that pass stub schemas without field definitions.
    if (String(meta.accession || '').trim()) return true;
    if (String(meta.specimen || '').trim()) return true;
    if (String(meta.clinical || '').trim()) return true;
    if (String(meta.imaging || '').trim()) return true;
    if (String(meta.macro || '').trim()) return true;
    if (String(meta.blockKey || '').trim()) return true;
    if (caseState.drive?.savedAt) return true;
    return parts.some((p) => Object.values(p?.values || {}).some((v) => !isEmptyVal(v)));
  }

  const byId = Object.fromEntries((schemas || []).filter((s) => s?.id).map((s) => [s.id, s]));
  const primarySchema = byId[caseState.schemaId] || schemas?.[0] || null;

  // Site-mapping presets (e.g. Sydney five-site gastric mapping) before histological findings are entered remain Drafting.
  if (primarySchema && Array.isArray(primarySchema.presets) && parts.length > 0) {
    for (const pr of primarySchema.presets) {
      if (!Array.isArray(pr?.parts) || pr.parts.length !== parts.length) continue;
      const presetCase = applyPreset(primarySchema, pr);
      const matchesPreset = parts.every((p, idx) => {
        const tid = p?.templateId || caseState.schemaId;
        if (tid !== primarySchema.id) return false;
        const exp = normalisePart(primarySchema, { label: p?.label || 'A', values: { ...presetCase.parts[idx].values } }).values;
        return Object.entries(p?.values || {}).every(([k, v]) => isEmptyVal(v) || JSON.stringify(v) === JSON.stringify(exp[k]));
      });
      if (matchesPreset) return false;
    }
  }

  const ownCounts = {};
  for (const part of parts) {
    const tid = part?.templateId || caseState.schemaId;
    const s = byId[tid] || primarySchema;
    const ownIdx = ownCounts[tid] || 0;
    ownCounts[tid] = ownIdx + 1;
    const baseDefaults = Array.isArray(s?.fields)
      ? normalisePart(s, { label: part?.label || 'A', values: defaultValues(s, ownIdx) }).values
      : {};
    const fieldsById = Object.fromEntries((s?.fields || []).map((f) => [f.id, f]));
    const macroFill = part?.macroFill || {};
    const intakeFill = part?.intakeFill || {};
    const lisMatchFields = part?.lis
      ? new Set([].concat(s?.match?.fill || []).map((r) => r?.field).filter(Boolean).concat(['side', 'laterality', 'specimenName']))
      : null;

    for (const [k, v] of Object.entries(part?.values || {})) {
      if (isEmptyVal(v)) continue;
      const f = fieldsById[k];
      const expectedDef = f?.defaultByField
        ? linkedDefault(f, part?.values?.[f.defaultByField.field])
        : baseDefaults[k];
      if (JSON.stringify(v) === JSON.stringify(expectedDef)) continue;
      if (k in macroFill && JSON.stringify(v) === JSON.stringify(macroFill[k])) continue;
      if (k in intakeFill && JSON.stringify(v) === JSON.stringify(intakeFill[k])) continue;
      if (lisMatchFields?.has(k) && Object.keys(intakeFill).length === 0) continue;
      return true;
    }
  }
  return false;
}

/**
 * Compute the calibrated 0-100 Readiness Score from current deterministic + AI outputs.
 */
export function computeReadiness({
  caseState,
  out,
  schemas = [],
  auditResult = null,
  auditDismissed = new Set(),
  blockResult = null,
  blockDismissed = new Set(),
  userEdited = false,
  sections: passedSections = null,
  ruleItems: passedRuleItems = null
} = {}) {
  const buckets = Object.fromEntries(BUCKETS.map((b) => [b.id, { ...b, score: b.max, deducted: 0, items: [] }]));
  const sections = passedSections || reportSections(out || {});
  const blocking = [];
  const parts = Array.isArray(caseState?.parts) ? caseState.parts : [];
  const partProgress = summarisePartStatuses(parts);
  let hasNeedsSync = false;
  let hasStyleIssue = false;
  let missingAccession = false;
  let hasPartsOnHold = false;
  let hasDraftParts = false;

  // Untouched draft / empty accession without diagnostic inputs: show neutral Drafting (—) rather than 89 or 100.
  if (!hasUserInput(caseState, schemas, auditResult, blockResult, userEdited)) {
    const meta = BAND_META.pending;
    return {
      rubricVersion: READINESS_RUBRIC_VERSION,
      score: null,
      rawScore: null,
      band: meta.id,
      label: meta.label,
      shortLabel: meta.shortLabel,
      tone: meta.tone,
      blockingCount: 0,
      blocking: [],
      auditEligible: isAuditEligible(schemas, caseState),
      aiVerified: false,
      stale: false,
      partProgress,
      buckets: BUCKETS.map((b) => ({ ...b, score: 0, deducted: 0, items: [] }))
    };
  }

  const deduct = (bucketId, pts, entry) => {
    const b = buckets[bucketId];
    if (!b) return;
    if (pts > 0) {
      b.deducted += pts;
      b.score = Math.max(0, b.max - b.deducted);
    }
    if (entry) b.items.push(entry);
    if (entry?.blocking) blocking.push(entry);
  };

  // 0. Baseline sign-out completeness (accession, diagnosis, microscopy, and per-part sign-off status)
  if (!String(out?.diagnosis || '').trim()) {
    deduct('completeness', 25, {
      source: 'baseline',
      level: 'error',
      blocking: true,
      pts: 25,
      label: 'Diagnosis is empty'
    });
  }
  if (!String(caseState?.meta?.accession || '').trim()) {
    missingAccession = true;
    deduct('completeness', 5, {
      source: 'baseline',
      level: 'warn',
      blocking: false,
      pts: 5,
      label: 'Accession number is missing'
    });
  }
  const biomarkerOnly = (schemas || []).length > 0 && (schemas || []).every((s) => s?.kind === 'biomarker');
  if (!biomarkerOnly && !String(out?.microscopy || '').trim()) {
    deduct('completeness', 10, {
      source: 'baseline',
      level: 'warn',
      blocking: false,
      pts: 10,
      label: 'Microscopic examination is empty'
    });
  }

  // 0b. Per-part sign-out progress (On hold parts on any case; unready Draft parts on multi-part cases)
  const caseStatus = String(caseState?.meta?.status || 'draft').trim().toLowerCase();
  const legacySignedUntracked = caseStatus === 'signed' && !partProgress.hasExplicitStatus;
  let draftPtsAllocated = 0;
  parts.forEach((p, idx) => {
    const st = partStatusOf(p);
    const tag = partTagFor(p, idx);
    if (st === 'hold') {
      hasPartsOnHold = true;
      deduct('completeness', 8, {
        source: 'part-status',
        level: 'warn',
        blocking: false,
        pts: 8,
        partIndex: idx,
        label: `(${tag}) ${formatPartHoldDetail(p)}`
      });
    } else if (st === 'draft' && parts.length > 1 && !legacySignedUntracked) {
      hasDraftParts = true;
      const pts = draftPtsAllocated < 15 ? 5 : 0;
      draftPtsAllocated += pts;
      deduct('completeness', pts, {
        source: 'part-status',
        level: 'warn',
        blocking: false,
        pts,
        partIndex: idx,
        label: `(${tag}) Still in draft — mark Ready when complete`
      });
    }
  });

  // 1. Engine Checks (out.issues)
  for (const iss of out?.issues || []) {
    if (iss.level === 'info') continue;
    const isErr = iss.level === 'error';
    const partTag = iss.part ? `(${iss.part}) ` : '';
    deduct('completeness', isErr ? 25 : 5, {
      source: 'checks',
      level: iss.level,
      blocking: isErr,
      pts: isErr ? 25 : 5,
      label: `${partTag}${iss.message}`,
      field: iss.field || ''
    });
  }

  // 2. Multi-part reconciliation (reconcile.js)
  for (const it of out?.reconciliation?.items || []) {
    if (it.status !== 'needs-sync') continue;
    hasNeedsSync = true;
    deduct('reconciliation', 12, {
      source: 'reconcile',
      level: 'warn',
      blocking: false,
      pts: 12,
      label: `Part ${it.primaryLabel}: ${it.summary}`
    });
  }

  // 3. Proofreading rules + open AI proofreading items (American spelling = 0 pts)
  const rules = Array.isArray(passedRuleItems) ? passedRuleItems : ruleChecks(sections);
  const proofOpen = openItems(caseState?.proofread || null, rules, sections);
  for (const item of proofOpen) {
    const info = classifyRuleItem(item);
    if (info.kind === 'british-spelling') continue;
    if (info.bucket === 'style' && info.pts > 0) hasStyleIssue = true;
    const secLabel = sectionOf(item.section)?.label || item.section;
    const msg = item.why || (item.find ? `${item.find} -> ${item.replace}` : item.quote) || 'Proofreading item';
    deduct(info.bucket, info.pts, {
      source: item.source === 'model' ? 'proofread' : 'rule',
      level: info.blocking ? 'error' : 'warn',
      blocking: info.blocking,
      pts: info.pts,
      label: `${secLabel}: ${msg}`
    });
  }

  // 4. Gemini Staging Audit findings
  const activeAudit = auditResult || (caseState?.audit?.at ? caseState.audit : null);
  const auditDismissedSet = auditDismissed instanceof Set
    ? auditDismissed
    : new Set(Array.isArray(auditDismissed) ? auditDismissed : (activeAudit?.dismissed || []));
  for (const f of activeAudit?.findings || []) {
    if (auditDismissedSet.has(f.key)) continue;
    const bucketId = auditBucketFor(f.category);
    const isCrit = f.severity === 'critical';
    const pts = auditDeduction(f.severity, f.category);
    deduct(bucketId, pts, {
      source: 'audit',
      level: f.severity || 'warn',
      blocking: isCrit,
      pts,
      label: f.title
    });
  }

  // 5. Block-key reconciliation findings
  const blockDismissedSet = blockDismissed instanceof Set
    ? blockDismissed
    : new Set(Array.isArray(blockDismissed) ? blockDismissed : []);
  for (const c of blockResult?.checks || []) {
    if (blockDismissedSet.has(c.key)) continue;
    const bucketId = blockCheckBucketFor(c.category);
    const isCrit = c.severity === 'critical';
    const pts = isCrit ? 25 : c.severity === 'info' ? 2 : (bucketId === 'completeness' ? 6 : 8);
    deduct(bucketId, pts, {
      source: 'block-key',
      level: c.severity || 'warn',
      blocking: isCrit,
      pts,
      label: c.title
    });
  }

  // 6. Sum buckets and apply calibrated caps
  const rawScore = BUCKETS.reduce((sum, b) => sum + buckets[b.id].score, 0);
  let score = rawScore;
  if (blocking.length) score = Math.min(score, 49);
  else if (hasNeedsSync || hasPartsOnHold) score = Math.min(score, 74);
  else if (hasStyleIssue || missingAccession || hasDraftParts) score = Math.min(score, 89);

  // 7. Verification & staleness
  const auditEligible = isAuditEligible(schemas, caseState);
  const hasAudit = !!activeAudit;
  const auditStale = hasAudit && caseState?.audit?.sections ? auditChangedSections(caseState.audit, sections).length > 0 : false;
  const hasProof = !!caseState?.proofread?.at;
  const proofStale = hasProof ? changedSince(caseState.proofread, sections).length > 0 : false;
  const stale = auditStale || proofStale;
  const aiVerified = auditEligible ? (hasAudit && !auditStale) : (hasProof && !proofStale);

  let band;
  if (hasPartsOnHold) band = 'hold';
  else if (blocking.length || score < 50) band = 'blocked';
  else if (score < 75 || hasNeedsSync) band = 'reconcile';
  else if (score < 90 || hasStyleIssue || missingAccession || hasDraftParts) band = 'minor';
  else if (auditEligible && (!hasAudit || auditStale)) band = 'unverified';
  else band = 'ready';

  const meta = BAND_META[band] || BAND_META.minor;
  return {
    rubricVersion: READINESS_RUBRIC_VERSION,
    score,
    rawScore,
    band,
    label: meta.label,
    shortLabel: meta.shortLabel,
    tone: meta.tone,
    blockingCount: blocking.length,
    blocking,
    auditEligible,
    aiVerified,
    stale,
    partProgress,
    buckets: BUCKETS.map((b) => buckets[b.id])
  };
}

/** Compact JSON-serializable summary persisted on caseState.readiness and Sheet columns I-K. */
export function makeReadinessRecord(r, at = new Date().toISOString()) {
  if (!r || r.score === null || r.score === undefined || r.band === 'pending') return null;
  return {
    score: r.score,
    band: r.band,
    label: r.label,
    verified: !!r.aiVerified,
    stale: !!r.stale,
    rubricVersion: r.rubricVersion || READINESS_RUBRIC_VERSION,
    at
  };
}
