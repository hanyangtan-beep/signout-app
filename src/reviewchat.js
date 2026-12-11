// Interactive Review & Proofread Chat engine (pure logic, zero DOM).
//
// Designed for Gemini 4 Neon (HIGH thinking) with optional Fast tier:
//   - Transatlantic pathology style: accepts BOTH British and American spelling
//     and never rewrites preset CAP-derived template headings or phrasing.
//   - Anti-truncation by construction: uses atomic fieldPatch / textPatch /
//     commentPatch items rather than whole-section regurgitation, and rejects
//     unexpected >50% span drops.
//   - Clinical fact guard: numbers, units, laterality, negations, margins,
//     grades, stages, and biomarkers are flagged and never auto-applied.
//   - Full-report Live Proofread Preview: clones caseState, applies ticked items
//     through the real template generator + writeBack, and returns per-block
//     word diffs across the entire untruncated report.

import { generateCase, isVisible, optionsFor, templateIdOf } from './engine.js';
import { britishise } from './style.js';
import { SECTIONS, applyEdit, occurrences, safeEdit, factChange, fingerprint } from './proofread.js';
import { applyAuditFieldPatch } from './aiaudit.js';
import { writeBack, blockText } from './writeback.js';
import { diffWords } from './textdiff.js';
import { formatReconciliationForAudit, spliceEditedBlocks } from './reconcile.js';
import { normaliseRuleScope } from './aifeedback.js';
import { phiWarnings } from './docformat.js';

export const MAX_CHAT_PROMPT_CHARS = 42000;
export const MAX_CHAT_ITEMS = 16;
export const MAX_TEXT_PATCH_FIND = 1500;
export const MAX_TEXT_PATCH_REPLACE = 2000;
export const PREVIEW_BLOCKS = ['specimens', 'macro', 'blockKey', 'intraop', 'microscopy', 'molecular', 'diagnosis', 'comment'];

const BY_TAG = Object.fromEntries(SECTIONS.map((s) => [s.tag, s]));
const BY_KEY = Object.fromEntries(SECTIONS.map((s) => [s.key, s]));
const SEVERITY_ORDER = { critical: 0, warn: 1, info: 2 };
const KEEP_CASE_KEYS = new Set(['proofread', 'edits', 'drive', 'audit', 'readiness']);

const clone = (o) => JSON.parse(JSON.stringify(o));
const printed = (out, key) => String(out?.[key] ?? '').replace(/\s+$/, '');

/** Structured JSON schema for Vertex AI Review & Proofread Chat. */
export const REVIEW_CHAT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING' },
    verdict: { type: 'STRING', enum: ['clear', 'review', 'answered'] },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          kind: { type: 'STRING', enum: ['clinical', 'check', 'typo', 'style', 'note'] },
          severity: { type: 'STRING', enum: ['critical', 'warn', 'info'] },
          title: { type: 'STRING' },
          detail: { type: 'STRING' },
          factChange: { type: 'BOOLEAN' },
          fieldPatch: {
            type: 'OBJECT',
            properties: {
              partIndex: { type: 'INTEGER' },
              fieldId: { type: 'STRING' },
              value: { type: 'STRING' },
              values: { type: 'ARRAY', items: { type: 'STRING' } }
            },
            required: ['partIndex', 'fieldId']
          },
          textPatch: {
            type: 'OBJECT',
            properties: {
              section: { type: 'STRING', enum: ['SPECIMEN', 'MACRO', 'INTRAOP', 'MICRO', 'MOLECULAR', 'DX', 'COMMENT'] },
              find: { type: 'STRING' },
              replace: { type: 'STRING' }
            },
            required: ['section', 'find', 'replace']
          },
          commentPatch: {
            type: 'OBJECT',
            properties: {
              mode: { type: 'STRING', enum: ['append', 'replace'] },
              text: { type: 'STRING' }
            },
            required: ['mode', 'text']
          }
        },
        required: ['kind', 'severity', 'title', 'detail']
      }
    },
    rememberRule: {
      type: 'OBJECT',
      properties: {
        text: { type: 'STRING' },
        scope: { type: 'STRING' }
      },
      required: ['text', 'scope']
    }
  },
  required: ['reply', 'verdict', 'items']
};

/**
 * Consultant-grade system prompt for Review & Proofread Chat (Gemini 4 Neon HIGH).
 * Transatlantic spelling accepted; preset CAP templates preserved; atomic non-truncating patches.
 */
export const REVIEW_CHAT_SYSTEM_PROMPT = [
  'You are a consultant surgical pathologist acting as an interactive pre-sign-out review, clinical QA, and proofreading assistant inside a histopathology reporting app.',
  '',
  'Transatlantic Pathology Style & CAP Template Preservation (CRITICAL):',
  '- BOTH British English (tumour, haemorrhage, oedema, oesophagus, caecum, ischaemia, histological, -ise/-isation) AND American English (tumor, hemorrhage, edema, esophagus, cecum, ischemia, histologic, -ize/-ization) are completely acceptable.',
  '- NEVER alter preset CAP-derived synoptic template headings, labels, or standard phrasing solely to enforce British vs American spelling.',
  '- NEVER nitpick clean telegraphic pathology prose, valid punctuation style, or house layout (uppercase diagnoses, "- Label: value" lines, "(A)"/"(B)" bracketed part letters).',
  '- Multi-part provenance always uses bracketed letters like (B) or (B-D), never "Part B". Plain text for the LIS (no Markdown, straight quotes, "x" between dimensions, "-" for dashes).',
  '',
  'What to check on a full pre-sign-out review:',
  '1. Clinical & diagnostic safety (kind: "clinical", severity: "critical" or "warn"):',
  '   - Laterality, anatomical site, specimen count, or part-letter mismatches across [SPECIMEN], [MACRO], [MICRO], and [DX].',
  '   - Staging & grading arithmetic: AJCC 8th/9th pT/pN/ypT/ypN vs tumour size/depth/extent and positive/total lymph node counts; Nottingham, Gleason/ISUP, WHO CNS5, FIGO, FNCLCC consistency.',
  '   - Margin status/distance, LVI, PNI, and extranodal extension concordance across [MACRO], [MICRO], and [DX].',
  '   - Biomarker, IHC, and molecular concordance across [MICRO], [MOLECULAR], [DX], and [COMMENT].',
  '   - Clinical & radiological correlation (CPC): if [HISTORY] or [IMAGING / CLINICAL CONTEXT] raises discordance (e.g. suspicious mass/BI-RADS 4-5/LI-RADS 4-5 vs benign biopsy, prior neoadjuvant therapy without yp stage, or an unanswered clinical question), flag it and optionally offer a concise commentPatch.',
  '   - Raw LIS paste vs form/report contradictions, or stale contradictions in (manually edited) blocks.',
  '2. Genuine typos, duplicated words, LIS plain-text issues & broken grammar (kind: "typo" or "style", severity: "warn" or "info"):',
  '   - Flag ONLY genuine misspellings (e.g. "recieved", "carcinmoa"), repeated words ("the the"), non-ASCII LIS symbols ("×", smart quotes), unclosed brackets, leftover placeholders, diagnosis connector casing ("with" lowercase between capitalised terms), or unclear/garbled prose.',
  '',
  'Interactive chat requests:',
  '- When the consultant asks a clinical question (e.g. "Why is this pT2a?" or "Does this meet FIGO 2023 stage IC?"), answer concisely in "reply" with empty "items" unless a fix is also warranted.',
  '- When the consultant asks to change a value or edit the report (e.g. "Change bronchial margin to 4 mm", "Tighten the microscopy paragraph", "Add a CPC comment"), emit the exact vetted patch(es) in "items" so the consultant sees a live preview before clicking Apply.',
  '- When the consultant asks you to remember a lasting preference (e.g. "Remember: ...", "Always ...", "Stop flagging ..."), emit "rememberRule" with a concise one-line "text" and narrowest appropriate "scope" ("global", "system:<SystemName>", or "template:<templateId>").',
  '',
  'Patch rules (NEVER truncate report text):',
  '- Emit ONE item per distinct issue or edit so the consultant can tick/untick each change individually.',
  '- Prefer "fieldPatch" whenever a change corresponds to a visible field in [FORM STATE]: specify exact 0-based "partIndex", exact "fieldId", and exact allowed option string in "value" (or array in "values" for multiselect, plain number string for number, "true"/"false" for checkbox).',
  '- Use "textPatch" for targeted prose edits or hand-edited blocks: copy "find" VERBATIM from [REPORT] (unique in that section, never dropping unrelated sentences or headings) and put the exact replacement in "replace".',
  '- Use "commentPatch" (mode: "append" or "replace") for additions or revisions to [COMMENT].',
  '- Set "factChange": true whenever a patch changes any number, unit, laterality, negation, grade, stage, margin, biomarker, or clinical fact.',
  '- Never invent minor edits just to have output. If clean, return verdict "clear", a brief reassuring "reply", and empty "items".',
  '- Reply with one JSON object matching the schema only.'
].join('\n');

/** Context-aware quick prompt chips for the Review Chat composer. */
export function buildQuickPrompts({ schemas = [], caseState = null } = {}) {
  const isCancer = (schemas || []).some((s) => {
    const k = String(s?.kind || '').toLowerCase();
    return k.includes('cancer') || k.includes('biomarker');
  });
  const hasImaging = String(caseState?.meta?.imaging || '').trim().length > 0;
  const multiPart = (caseState?.parts?.length || 0) > 1;
  const chips = [];
  if (isCancer) chips.push({ label: 'Check staging & margins', prompt: 'Verify AJCC/FIGO/WHO staging arithmetic, lymph node totals, and margin concordance across all sections.' });
  else chips.push({ label: 'Check concordance', prompt: 'Check laterality, site, specimen-to-diagnosis concordance, and any genuine typos.' });
  if (hasImaging) chips.push({ label: 'Draft CPC comment', prompt: 'Review the imaging/clinical notes against the pathology and draft a concise clinical-pathological correlation comment if helpful.' });
  if (multiPart) chips.push({ label: 'Check cross-part sync', prompt: 'Check all parts (A), (B), etc. for cross-part consistency, missing parts in Diagnosis, or un-synced findings.' });
  chips.push({ label: 'Tighten prose', prompt: 'Tighten any wordy or repetitive microscopy prose while keeping every clinical fact, measurement, and CAP template line intact.' });
  chips.push({ label: 'Explain staging', prompt: 'Briefly explain the current stage/grade logic and flag any borderline criteria.' });
  return chips.slice(0, 4);
}

/** Run client-side PHI guard across case context + user chat message before calling Vertex AI. */
export function checkChatPhi({ caseState = null, userMessage = '' } = {}) {
  return phiWarnings({
    'Clinical history': caseState?.meta?.clinical,
    'Imaging & clinical notes': caseState?.meta?.imaging,
    'Chat message': userMessage
  });
}

function formatFieldVal(v) {
  if (Array.isArray(v)) return v.length ? `[${v.join(', ')}]` : '[]';
  if (v === true) return 'true';
  if (v === false) return 'false';
  return String(v ?? '').trim() || '(blank)';
}

function describeFormField(f, values) {
  const parts = [`- ${f.id}`, f.label || f.id, `type:${f.type}`, `current:${formatFieldVal(values[f.id])}`];
  if (f.suffix) parts.push(`unit:${f.suffix}`);
  if (f.type === 'select' || f.type === 'multiselect' || f.type === 'grade') {
    const opts = optionsFor(f, values);
    if (opts.length && opts.length <= 28) parts.push(`options:${opts.join(' ; ')}`);
  }
  return parts.join(' | ');
}

/**
 * Build the structured prompt for opening Review or interactive follow-up chat.
 * Includes visible form state, full untruncated report blocks, case context,
 * active scoped rules metadata, and recent conversation turns.
 */
export function buildReviewChatPrompt({
  caseState,
  parts = [],
  schemaFor,
  sections = [],
  reconciliation = null,
  edited = null,
  messages = [],
  userMessage = '',
  dismissedNotes = [],
  isOpeningReview = false
} = {}) {
  if (!sections.length) return { error: 'Nothing in the report to review yet.' };

  const systems = [...new Set(parts.map((p) => schemaFor(p)?.system).filter(Boolean))];
  const templateIds = [...new Set(parts.map((p) => schemaFor(p)?.id).filter(Boolean))];
  const lines = [
    isOpeningReview ? 'TASK: review_chat (opening full pre-sign-out review)' : 'TASK: review_chat (interactive follow-up)',
    `Case scope hints for rememberRule: systems=[${systems.join(', ') || 'General'}], templates=[${templateIds.join(', ') || 'generic'}]`,
    ''
  ];

  const clinical = String(caseState?.meta?.clinical || '').trim();
  const imaging = String(caseState?.meta?.imaging || '').trim();
  const specimenPaste = String(caseState?.meta?.specimen || '').trim();
  const macroPaste = String(caseState?.meta?.macro || '').trim();
  const reconSummary = formatReconciliationForAudit(reconciliation);
  const dismissedClean = (Array.isArray(dismissedNotes) ? dismissedNotes : [])
    .map((s) => String(s || '').trim()).filter(Boolean).slice(-20);

  if (clinical) lines.push('[HISTORY]', clinical, '');
  if (imaging) lines.push('[IMAGING / CLINICAL CONTEXT]', imaging, '');
  if (specimenPaste) lines.push('[SPECIMEN PASTE]', specimenPaste, '');
  if (macroPaste) lines.push('[MACRO PASTE]', macroPaste, '');
  if (reconSummary) lines.push('[MULTI-PART RECONCILIATION (DETERMINISTIC)]', reconSummary, '');
  if (dismissedClean.length) lines.push('[PREVIOUSLY REVIEWED & DISMISSED BY CONSULTANT]', ...dismissedClean.map((d) => `- ${d}`), '');

  lines.push('[FORM STATE]');
  parts.forEach((part, i) => {
    const s = schemaFor(part);
    const vis = (s?.fields || []).filter((f) => (
      f.type !== 'dishCounter'
      && f.type !== 'prostateCoreCalc'
      && f.type !== 'prostateSingleCoreCalc'
      && isVisible(f, part.values || {})
    ));
    lines.push(`### partIndex ${i} — Part (${part.label})${part.linked ? ' [linked synoptic]' : ''}: ${s?.name || ''} [${s?.id || ''}]`);
    for (const f of vis) lines.push(describeFormField(f, part.values || {}));
    lines.push('');
  });

  lines.push('[REPORT]');
  for (const s of sections) {
    const tag = edited?.[s.key] ? `${s.tag} (manually edited)` : s.tag;
    lines.push(`[${tag}]`, s.text, '');
  }

  const recent = (Array.isArray(messages) ? messages : [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && String(m.text || '').trim())
    .slice(-8);
  if (recent.length) {
    lines.push('[CONVERSATION SO FAR]');
    for (const m of recent) {
      const prefix = m.role === 'user' ? 'Consultant' : 'Assistant';
      lines.push(`${prefix}: ${String(m.text).replace(/\s+/g, ' ').trim().slice(0, 500)}`);
    }
    lines.push('');
  }

  const reqText = String(userMessage || '').trim();
  if (reqText) {
    lines.push('[CONSULTANT REQUEST]', reqText, '');
  } else {
    lines.push('[CONSULTANT REQUEST]', 'Perform a complete pre-sign-out clinical QA, staging/margin concordance, and genuine typo review. Respect Transatlantic UK/US spelling and preserve preset CAP templates. Emit one atomic item per issue.', '');
  }

  lines.push('Reply with the JSON object only.');
  const prompt = lines.join('\n');
  if (prompt.length > MAX_CHAT_PROMPT_CHARS) {
    return { error: `This case is too long for a single review request (${prompt.length} characters; limit ${MAX_CHAT_PROMPT_CHARS}).` };
  }
  return { system: REVIEW_CHAT_SYSTEM_PROMPT, prompt };
}

/** Parse JSON Review Chat reply cleanly (strips think blocks, markdown fences, trailing commas). */
export function parseReviewChatReply(text, finishReason = '') {
  const raw = String(text ?? '')
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/```(?:json)?/g, '')
    .replace(/,\s*([}\]])/g, '$1');
  const truncated = String(finishReason || '').toUpperCase() === 'MAX_TOKENS';
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const obj = JSON.parse(raw.slice(start, end + 1));
      if (obj && typeof obj === 'object' && (typeof obj.reply === 'string' || Array.isArray(obj.items))) {
        return {
          reply: String(obj.reply || '').trim(),
          verdict: ['clear', 'review', 'answered'].includes(obj.verdict) ? obj.verdict : 'review',
          items: Array.isArray(obj.items) ? obj.items : [],
          rememberRule: obj.rememberRule && typeof obj.rememberRule === 'object' ? obj.rememberRule : null,
          readable: true,
          truncated
        };
      }
    } catch { /* fall through */ }
  }
  return { reply: '', verdict: 'review', items: [], rememberRule: null, readable: false, truncated };
}

function matchFieldOption(field, raw, opts) {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (opts.includes(s)) return s;
  const low = s.toLowerCase();
  const brit = britishise(low);
  for (const o of opts) {
    const ol = String(o).toLowerCase();
    if (ol === low || britishise(ol) === brit) return o;
    const lbl = field.optionLabels?.[o];
    if (lbl && (lbl.toLowerCase() === low || britishise(lbl.toLowerCase()) === brit)) return o;
  }
  return null;
}

function vetChatFieldPatch(fp, parts, schemaFor) {
  if (!fp || typeof fp !== 'object') return null;
  const idx = Number.isInteger(fp.partIndex) ? fp.partIndex : -1;
  if (idx < 0 || idx >= parts.length) return null;
  const part = parts[idx];
  const schema = schemaFor(part);
  const fieldId = typeof fp.fieldId === 'string' ? fp.fieldId.trim() : '';
  const field = (schema?.fields || []).find((f) => f.id === fieldId);
  if (!field || field.type === 'dishCounter' || field.type === 'prostateCoreCalc' || field.type === 'prostateSingleCoreCalc') return null;

  const values = part.values || {};
  let next;
  if (field.type === 'select' || field.type === 'grade') {
    const opts = optionsFor(field, values);
    const matched = matchFieldOption(field, fp.value, opts);
    if (matched === null) return null;
    next = matched;
  } else if (field.type === 'multiselect') {
    const opts = optionsFor(field, values);
    const rawList = Array.isArray(fp.values) ? fp.values : (fp.value ? [fp.value] : []);
    const picked = [...new Set(rawList.map((v) => matchFieldOption(field, v, opts)).filter((v) => v !== null))];
    if (!picked.length) return null;
    next = picked.sort((a, b) => opts.indexOf(a) - opts.indexOf(b));
  } else if (field.type === 'checkbox') {
    const s = String(fp.value ?? '').trim().toLowerCase();
    if (s !== 'true' && s !== 'false') return null;
    next = s === 'true';
  } else if (field.type === 'number') {
    const m = /-?\d+(?:\.\d+)?/.exec(String(fp.value ?? '').trim());
    if (!m) return null;
    next = m[0];
  } else {
    const s = String(fp.value ?? '').trim();
    if (!s) return null;
    next = s;
  }

  const before = values[fieldId];
  if (JSON.stringify(before ?? '') === JSON.stringify(next ?? '')) return null;
  return {
    partIndex: idx,
    partLabel: part.label,
    fieldId,
    fieldLabel: field.label || fieldId,
    before: Array.isArray(before) ? [...before] : before,
    after: next
  };
}

function vetChatTextPatch(tp, sections, { allowShorten = false } = {}) {
  if (!tp || typeof tp !== 'object') return { patch: null, reason: '' };
  const sec = BY_TAG[String(tp.section || '').toUpperCase().replace(/[^A-Z]/g, '')]
    || BY_KEY[String(tp.section || '').toLowerCase()];
  if (!sec) return { patch: null, reason: 'section' };
  const block = sections.find((s) => s.key === sec.key);
  const find = typeof tp.find === 'string' ? tp.find : '';
  const replace = typeof tp.replace === 'string' ? tp.replace : '';
  if (!block || !find.trim() || find === replace) return { patch: null, reason: 'empty' };
  if (find.length > MAX_TEXT_PATCH_FIND || replace.length > MAX_TEXT_PATCH_REPLACE) return { patch: null, reason: 'size' };

  // Require exact unique occurrence in the target section (prevents ambiguous or hallucinated edits).
  if (occurrences(block.text, find) !== 1) return { patch: null, reason: 'notUnique' };

  // Anti-truncation guard: refuse unexplained deletion of >50% of a substantial span or >45% of the whole section.
  const nextLen = block.text.length - find.length + replace.length;
  if (!allowShorten) {
    if (find.length > 120 && replace.length < find.length * 0.5) return { patch: null, reason: 'truncated' };
    if (block.text.length > 160 && nextLen < block.text.length * 0.55) return { patch: null, reason: 'truncated' };
  }
  if (block.text.length > 80 && nextLen < block.text.length * 0.25) return { patch: null, reason: 'truncated' };

  return {
    patch: { section: sec.key, sectionLabel: sec.label, find, replace },
    reason: ''
  };
}

function vetChatCommentPatch(cp) {
  if (!cp || typeof cp !== 'object') return null;
  const text = String(cp.text ?? '').trim().slice(0, 1200);
  if (!text) return null;
  const mode = cp.mode === 'replace' ? 'replace' : 'append';
  return { mode, text };
}

function vetRememberRule(rr) {
  if (!rr || typeof rr !== 'object') return null;
  const text = String(rr.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 280);
  if (!text) return null;
  const scope = normaliseRuleScope(rr.scope);
  return { text, scope };
}

/**
 * Vet the model's Review Chat reply against real visible form fields, report text,
 * anti-truncation limits, and clinical fact protection.
 */
export function vetReviewChatReply(parsed, {
  parts = [],
  schemaFor,
  sections = [],
  terms = null,
  isFollowUp = false,
  allowShorten = false
} = {}) {
  const seen = new Set();
  const items = [];
  const dropped = { truncated: 0, invalidPatch: 0, duplicate: 0 };

  for (const raw of parsed?.items || []) {
    const title = String(raw?.title || '').trim().slice(0, 140);
    const detail = String(raw?.detail || '').trim().slice(0, 480);
    if (!title && !detail) continue;

    const kind = ['clinical', 'check', 'typo', 'style', 'note'].includes(raw?.kind) ? raw.kind : 'check';
    const severity = ['critical', 'warn', 'info'].includes(raw?.severity) ? raw.severity : (kind === 'clinical' ? 'warn' : 'info');

    const fieldPatch = vetChatFieldPatch(raw.fieldPatch, parts, schemaFor);
    let textPatch = null;
    if (!fieldPatch && raw.textPatch) {
      const tpRes = vetChatTextPatch(raw.textPatch, sections, { allowShorten });
      if (tpRes.patch) textPatch = tpRes.patch;
      else if (tpRes.reason === 'truncated') dropped.truncated++;
      else dropped.invalidPatch++;
    }
    const commentPatch = !fieldPatch && !textPatch ? vetChatCommentPatch(raw.commentPatch) : null;

    // Determine whether this item alters any clinical fact.
    let factSummary = '';
    let isFactChange = Boolean(raw?.factChange) || kind === 'clinical' || severity === 'critical';
    if (fieldPatch) {
      isFactChange = true;
      factSummary = `sets ${fieldPatch.fieldLabel}`;
    } else if (textPatch) {
      factSummary = factChange(textPatch.find, textPatch.replace, terms);
      const guard = safeEdit(textPatch.find, textPatch.replace);
      if (factSummary || !guard.safe) isFactChange = true;
    } else if (commentPatch) {
      isFactChange = true;
      factSummary = commentPatch.mode === 'replace' ? 'replaces Comment' : 'adds to Comment';
    }

    const actionable = Boolean(fieldPatch || textPatch || commentPatch);
    // Opening review: NEVER auto-tick clinical fact changes (only mechanical safe typos/style).
    // Follow-up explicit user instruction: tick actionable patch for instant live preview
    // (still NEVER mutates caseState until user clicks Apply / Apply ticked!).
    const defaultTicked = actionable && (!isFactChange || isFollowUp);

    const targetSection = textPatch?.section || (commentPatch ? 'comment' : (fieldPatch ? 'microscopy' : ''));
    const id = `rc_${fingerprint(`${kind}|${title}|${fieldPatch?.fieldId || textPatch?.find || commentPatch?.text || detail}`)}`;
    if (seen.has(id)) { dropped.duplicate++; continue; }
    seen.add(id);

    items.push({
      id,
      source: 'chat',
      kind,
      severity,
      title: title || (fieldPatch ? `Update ${fieldPatch.fieldLabel}` : textPatch ? `Edit ${textPatch.sectionLabel}` : 'Review note'),
      detail: detail || title,
      factChange: isFactChange,
      factSummary,
      actionable,
      defaultTicked,
      targetSection,
      fieldPatch,
      textPatch,
      commentPatch
    });
  }

  items.sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 1) - (SEVERITY_ORDER[b.severity] ?? 1));
  const capped = items.slice(0, MAX_CHAT_ITEMS);
  const rememberRule = vetRememberRule(parsed?.rememberRule);
  const reply = parsed?.reply || (
    capped.length
      ? `Found ${capped.length} item${capped.length === 1 ? '' : 's'} to review.`
      : 'No clinical discrepancies or genuine typos found.'
  );

  return {
    reply,
    verdict: parsed?.verdict || (capped.length ? 'review' : 'clear'),
    items: capped,
    rememberRule,
    dropped,
    truncated: Boolean(parsed?.truncated || dropped.truncated > 0)
  };
}

/** Convert deterministic ruleChecks() items into unified Review items for live preview & 1-click Apply. */
export function ruleItemsToReviewItems(ruleItems = []) {
  return (ruleItems || []).map((r) => {
    const sec = BY_KEY[r.section];
    const sectionLabel = sec?.label || r.section;
    const isCheck = r.kind === 'check';
    const hasEdit = !isCheck && typeof r.find === 'string' && typeof r.replace === 'string';
    const textPatch = hasEdit
      ? { section: r.section, sectionLabel, find: r.find, replace: r.replace, all: Boolean(r.all) }
      : null;
    return {
      id: `rule_${r.key}`,
      ruleKey: r.key,
      source: 'rule',
      kind: isCheck ? 'check' : (r.kind === 'typing' || r.kind === 'spelling' ? 'typo' : 'style'),
      severity: isCheck ? 'warn' : 'info',
      title: r.why || (isCheck ? 'Check report text' : 'Rule check'),
      detail: isCheck ? (r.quote || '') : `"${r.find}" → "${r.replace}"${r.all ? ' (all occurrences)' : ''}`,
      factChange: isCheck,
      factSummary: '',
      actionable: Boolean(textPatch),
      defaultTicked: Boolean(textPatch),
      targetSection: r.section,
      fieldPatch: null,
      textPatch,
      commentPatch: null,
      rawRule: r
    };
  });
}

function appendCommentClean(existing, addition) {
  const cur = String(existing || '').trim();
  const add = String(addition || '').trim();
  if (!add) return cur;
  if (!cur) return add;
  if (cur.toLowerCase().includes(add.toLowerCase())) return cur;
  return `${cur}\n\n${add}`;
}

/** Apply a single unified Review item onto a mutable caseState (used by both Live Preview and real Apply). */
function applySingleItemMut(templates, cs, item) {
  if (item.fieldPatch) {
    const fp = item.fieldPatch;
    const part = cs.parts?.[fp.partIndex];
    if (!part) return { ok: false, kind: 'field' };
    const t = templates[templateIdOf(cs, part)];
    if (!t) return { ok: false, kind: 'field' };
    const beforeGen = generateCase(templates, cs).generated;
    applyAuditFieldPatch(t.schema, t.generator, part, fp);
    const afterGen = generateCase(templates, cs).generated;
    const splice = spliceEditedBlocks(cs.edits, beforeGen, afterGen);
    if (splice.updated.length) cs.edits = splice.edits;
    return { ok: true, kind: 'field', partIndex: fp.partIndex, label: `(${fp.partLabel}) ${fp.fieldLabel}` };
  }

  if (item.textPatch) {
    const tp = item.textPatch;
    const out = generateCase(templates, cs);
    const before = printed(out, tp.section);
    const next = applyEdit(before, tp);
    if (next === null || next === before) return { ok: false, kind: 'text' };
    if (out.edited?.[tp.section]) {
      cs.edits = cs.edits || {};
      if (next.trim() === blockText(out, tp.section).trim()) delete cs.edits[tp.section];
      else cs.edits[tp.section] = next;
      return { ok: true, kind: 'text', section: tp.section, label: tp.sectionLabel || tp.section };
    }
    const r = writeBack(templates, cs, tp.section, next);
    if (r) {
      for (const k of Object.keys(r.caseState)) {
        if (!KEEP_CASE_KEYS.has(k) && JSON.stringify(r.caseState[k]) !== JSON.stringify(cs[k])) {
          cs[k] = r.caseState[k];
        }
      }
      return { ok: true, kind: 'text', section: tp.section, label: tp.sectionLabel || tp.section, intoForm: r.changes.length > 0 };
    }
    cs.edits = cs.edits || {};
    cs.edits[tp.section] = next;
    return { ok: true, kind: 'text', section: tp.section, label: tp.sectionLabel || tp.section, editedFallback: true };
  }

  if (item.commentPatch) {
    const cp = item.commentPatch;
    const before = String(cs.comment || '');
    const next = cp.mode === 'replace' ? cp.text : appendCommentClean(before, cp.text);
    if (next === before) return { ok: false, kind: 'comment' };
    cs.comment = next;
    return { ok: true, kind: 'comment', label: 'Comment' };
  }

  return { ok: false, kind: 'none' };
}

/**
 * Non-destructively compute the full-report Live Proofread Preview for all currently ticked items.
 * Never mutates the live `caseState`. Returns `previewOut`, per-block `diffWords` hunks,
 * and `changedKeys` across every block in the report.
 */
export function computeLivePreview({ caseState, templates, tickedItems = [], baseOut = null } = {}) {
  const base = baseOut || generateCase(templates, caseState);
  const actionable = (tickedItems || []).filter((it) => it && (it.fieldPatch || it.textPatch || it.commentPatch));
  if (!actionable.length) {
    return { previewOut: base, diffByBlock: {}, changedKeys: [], appliedCount: 0, factCount: 0, skippedIds: [] };
  }

  const draft = clone(caseState);
  let appliedCount = 0;
  let factCount = 0;
  const skippedIds = [];

  for (const item of actionable) {
    const res = applySingleItemMut(templates, draft, item);
    if (res.ok) {
      appliedCount++;
      if (item.factChange) factCount++;
    } else {
      skippedIds.push(item.id);
    }
  }

  const previewOut = generateCase(templates, draft);
  const diffByBlock = {};
  const changedKeys = [];

  for (const key of PREVIEW_BLOCKS) {
    const a = printed(base, key);
    const b = printed(previewOut, key);
    if (a !== b) {
      changedKeys.push(key);
      diffByBlock[key] = {
        before: a,
        after: b,
        hunks: diffWords(a, b, { join: 1 })
      };
    }
  }

  return { previewOut, diffByBlock, changedKeys, appliedCount, factCount, skippedIds };
}

/** Capture a reversible snapshot of the editable clinical portions of `caseState`. */
export function captureReviewSnapshot(caseState) {
  return clone({
    parts: caseState.parts,
    meta: caseState.meta,
    options: caseState.options,
    snippets: caseState.snippets,
    comment: caseState.comment,
    patches: caseState.patches,
    edits: caseState.edits
  });
}

/** Restore a snapshot captured by `captureReviewSnapshot` onto `caseState` (mutates `caseState`). */
export function restoreReviewSnapshot(caseState, snapshot) {
  if (!caseState || !snapshot) return false;
  const snap = clone(snapshot);
  for (const k of ['parts', 'meta', 'options', 'snippets', 'comment', 'patches', 'edits']) {
    if (snap[k] === undefined) delete caseState[k];
    else caseState[k] = snap[k];
  }
  return true;
}

/**
 * Commit selected Review items straight back into `caseState` (field patches into Part form
 * values + derived staging, text patches via writeBack, comment patches into `caseState.comment`).
 * Returns a reversible `snapshot` for 1-click Undo.
 */
export function applyReviewItems({ caseState, templates, items = [] } = {}) {
  const actionable = (items || []).filter((it) => it && (it.fieldPatch || it.textPatch || it.commentPatch));
  if (!actionable.length) return { appliedIds: [], snapshot: null, fieldChanges: [], textChanges: [], commentChanged: false, summary: '' };

  const snapshot = captureReviewSnapshot(caseState);
  const appliedIds = [];
  const fieldChanges = [];
  const textChanges = [];
  let commentChanged = false;
  let lastPartIndex = null;

  for (const item of actionable) {
    const res = applySingleItemMut(templates, caseState, item);
    if (!res.ok) continue;
    appliedIds.push(item.id);
    if (res.kind === 'field') {
      fieldChanges.push(res.label);
      if (Number.isInteger(res.partIndex)) lastPartIndex = res.partIndex;
    } else if (res.kind === 'text') {
      textChanges.push(res.label);
    } else if (res.kind === 'comment') {
      commentChanged = true;
    }
  }

  if (!appliedIds.length) {
    return { appliedIds: [], snapshot: null, fieldChanges: [], textChanges: [], commentChanged: false, summary: '' };
  }

  const bits = [];
  if (fieldChanges.length) bits.push(`updated form (${fieldChanges.join(', ')})`);
  if (textChanges.length) bits.push(`updated ${[...new Set(textChanges)].join(', ')}`);
  if (commentChanged) bits.push('updated Comment');

  return {
    appliedIds,
    snapshot,
    fieldChanges,
    textChanges,
    commentChanged,
    lastPartIndex,
    summary: `Applied ${appliedIds.length} change${appliedIds.length === 1 ? '' : 's'}: ${bits.join('; ')}.`
  };
}
