// Pre-sign-out Readiness Score (rubric v1, calibrated against 9,337 authorised 2021-2026 reports).
//
// Pure functions: combines deterministic engine Checks, multi-part reconciliation, proofreading
// rule/model items, Gemini Staging Audit findings, and Block-Key reconciliation into a 0-100
// readiness score across 6 weighted clinical buckets with explicit blocking caps and staleness.

import { isAuditEligible, auditChangedSections } from './aiaudit.js';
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

function hasUserInput(caseState, schemas = [], auditResult = null, blockResult = null) {
  if (!caseState) return false;
  const meta = caseState.meta || {};
  if (String(meta.accession || '').trim()) return true;
  if (String(meta.specimen || '').trim()) return true;
  if (String(meta.clinical || '').trim()) return true;
  if (String(meta.imaging || '').trim()) return true;
  if (String(meta.macro || '').trim()) return true;
  if (String(meta.blockKey || '').trim()) return true;
  if (String(caseState.comment || '').trim()) return true;
  if (Object.keys(caseState.edits || {}).length > 0) return true;
  if (caseState.drive?.savedAt || caseState.audit?.at || caseState.proofread?.at || auditResult || blockResult) return true;
  const parts = Array.isArray(caseState.parts) ? caseState.parts : [];
  if (parts.length > 1) return true;
  const byId = Object.fromEntries((schemas || []).filter((s) => s?.id).map((s) => [s.id, s]));
  for (const part of parts) {
    const s = byId[part?.templateId || caseState.schemaId] || schemas?.[0] || null;
    const defaults = Object.fromEntries((s?.fields || []).map((f) => [f.id, f.default]));
    for (const [k, v] of Object.entries(part?.values || {})) {
      if (isEmptyVal(v)) continue;
      const def = defaults[k];
      if (JSON.stringify(v) !== JSON.stringify(def)) return true;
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
  blockDismissed = new Set()
} = {}) {
  const buckets = Object.fromEntries(BUCKETS.map((b) => [b.id, { ...b, score: b.max, deducted: 0, items: [] }]));
  const sections = reportSections(out || {});
  const blocking = [];
  let hasNeedsSync = false;
  let hasStyleIssue = false;
  let missingAccession = false;

  // Untouched new case: show neutral Drafting (—) rather than a false 100.
  if (!hasUserInput(caseState, schemas, auditResult, blockResult)) {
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

  // 0. Baseline sign-out completeness (accession, diagnosis, microscopy)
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
  const rules = ruleChecks(sections);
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
  else if (hasNeedsSync) score = Math.min(score, 74);
  else if (hasStyleIssue || missingAccession) score = Math.min(score, 89);

  // 7. Verification & staleness
  const auditEligible = isAuditEligible(schemas, caseState);
  const hasAudit = !!activeAudit;
  const auditStale = hasAudit && caseState?.audit?.sections ? auditChangedSections(caseState.audit, sections).length > 0 : false;
  const hasProof = !!caseState?.proofread?.at;
  const proofStale = hasProof ? changedSince(caseState.proofread, sections).length > 0 : false;
  const stale = auditStale || proofStale;
  const aiVerified = auditEligible ? (hasAudit && !auditStale) : (hasProof && !proofStale);

  let band;
  if (blocking.length || score < 50) band = 'blocked';
  else if (score < 75 || hasNeedsSync) band = 'reconcile';
  else if (score < 90 || hasStyleIssue || missingAccession) band = 'minor';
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
