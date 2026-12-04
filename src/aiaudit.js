// Pre-sign-out Cancer Synoptic Staging & Clinical QA Audit via Vertex AI (gemini-4-neon).
//
// Pure functions: builds a clinical audit prompt containing the case's visible form state, raw LIS
// pastes, and generated report, then vets structured findings and reversible form-field or
// text write-back patches so the pathologist can apply fixes straight back into the form.

import { isVisible, optionsFor, applyLinkedDefaults, applyDerived, normalisePart } from './engine.js';
import { britishise } from './style.js';
import { SECTIONS, applyEdit, fingerprint } from './proofread.js';
import { formatReconciliationForAudit } from './reconcile.js';

const MAX_PROMPT_CHARS = 38000;
const MAX_FINDINGS = 8;
const BY_TAG = Object.fromEntries(SECTIONS.map((s) => [s.tag, s]));
const SEVERITY_ORDER = { critical: 0, warn: 1, info: 2 };

/** True when the user has pasted imaging or extra clinical notes for CPC correlation. */
export function hasCpcContext(caseState = null) {
  return String(caseState?.meta?.imaging || '').trim().length > 0;
}

/** True when the case is a cancer/biomarker/complex template OR carries imaging/clinical CPC notes. */
export function isAuditEligible(schemas = [], caseState = null) {
  if (hasCpcContext(caseState)) return true;
  return (schemas || []).some((s) => {
    const kind = String(s?.kind || '').toLowerCase();
    const id = String(s?.id || '').toLowerCase();
    return kind.includes('cancer') || kind.includes('biomarker')
      || /(?:^|[_-])(cns|brain|melanoma|lymphoma|sarcoma)(?:$|[_-])/.test(id);
  });
}

/** Structured JSON schema for Vertex AI /v1/ai (task: "audit"). */
export const AUDIT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    verdict: { type: 'STRING', enum: ['clear', 'review'] },
    summary: { type: 'STRING' },
    findings: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          severity: { type: 'STRING', enum: ['critical', 'warn', 'info'] },
          category: { type: 'STRING', enum: ['staging', 'grading', 'margins', 'laterality', 'cross-part', 'biomarkers', 'history', 'cpc', 'omission'] },
          title: { type: 'STRING' },
          detail: { type: 'STRING' },
          suggestedComment: { type: 'STRING' },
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
          }
        },
        required: ['severity', 'category', 'title', 'detail']
      }
    }
  },
  required: ['verdict', 'summary', 'findings']
};

export const AUDIT_SYSTEM_PROMPT = [
  'You are a consultant surgical pathologist performing a pre-sign-out staging, multi-part reconciliation, and clinical–pathological correlation (CPC) QA audit on a surgical pathology report (British English).',
  '',
  'Check ONLY high-value clinical and diagnostic accuracy:',
  '1. Staging & grading arithmetic (cancer/synoptic cases): AJCC 8th/9th pT/pN/ypT/ypN vs stated tumour size, depth of invasion, anatomical extent, and positive/total lymph node counts; Nottingham, Gleason/ISUP, WHO CNS5, FIGO, and FNCLCC score/grade consistency.',
  '2. Cross-part & complex debulking reconciliation: reconcile free-text generic or secondary-organ parts (e.g. extrinsic serosal colon or appendiceal involvement in a peritoneal/gynae debulking, or multi-primary cases matched by laterality/site) into the primary synoptic using bracketed part letters like (B) or (D) — never "Part B". Do NOT duplicate items already marked [synced] in [MULTI-PART RECONCILIATION (DETERMINISTIC)].',
  '3. Raw LIS paste vs form/report contradictions: laterality, tumour size, margin distance, or specimen type in [SPECIMEN PASTE] or [MACRO PASTE] disagreeing with [FORM STATE] or [REPORT].',
  '4. Margin, LVI, PNI, and extranodal extension concordance across [MACRO], [MICRO], and [DX].',
  '5. Clinical history & radiological correlation (category "cpc" or "history"): whenever [HISTORY] or [IMAGING / CLINICAL CONTEXT] is provided, check for:',
  '   a. Radiology–pathology discordance (e.g. BI-RADS 4/5, LI-RADS 4/5, suspicious mass/nodule/stricture, or elevated tumour markers vs benign/non-representative biopsy — flag as critical or warn and advise correlation/repeat sampling).',
  '   b. Imaging vs pathology laterality, anatomical site, or lesion size contradiction.',
  '   c. Prior therapy / history triggers (neoadjuvant chemo/radiotherapy without ypT/ypN or treatment effect, known primary malignancy elsewhere raising metastasis vs primary, immunosuppression/transplant stains, hereditary syndromes like Lynch/BRCA).',
  '   d. Specific clinical questions (e.g. "rule out vasculitis / amyloid / IgG4 / H. pylori") left unaddressed in the draft.',
  '6. Mandatory biomarker/synoptic completeness: e.g. invasive breast carcinoma lacking ER/PR/HER2 mention/pending note, colorectal carcinoma lacking MMR/MSI, or involved/close margin missing distance.',
  '7. Revision & manual-edit coherence: when a [REPORT] section is tagged (manually edited), check for stale contradictions between [FORM STATE] and the edited prose (e.g. edited [DX] reflects newer IHC/diagnosis while [FORM STATE] or [MICRO] still holds an older value). Emit fieldPatch to bring the form up to date, or textPatch when an edited report line is stale.',
  '',
  'Working backwards into the form:',
  '- When a discrepancy has a clear fix in [FORM STATE], include "fieldPatch" with the exact 0-based "partIndex", exact "fieldId", and exact allowed option string in "value" (or array of allowed options in "values" for multiselect, plain number string for number, "true"/"false" for checkbox).',
  '- When a fix belongs in a free-text report section (e.g. a hand-edited block or [COMMENT]) rather than a single picklist field, include "textPatch" with exact "section", verbatim one-line "find", and "replace".',
  '- When a CPC or clinical/radiological discordance warrants a brief correlation note in [COMMENT], include "suggestedComment" (1–2 concise British-English sentences suitable for a hospital pathology report).',
  '- Omit patches when human judgement is required (e.g. two sections disagree and neither is clearly authoritative).',
  '',
  'Strict anti-noise rules:',
  '- NEVER comment on grammar, punctuation, telegraphic phrasing, or wording style.',
  '- Do NOT re-flag items listed under [PREVIOUSLY REVIEWED & DISMISSED BY CONSULTANT] unless the underlying clinical facts have changed.',
  '- If no genuine clinical, staging, grading, margin, biomarker, or cross-part issue exists, reply {"verdict":"clear","summary":"No staging or clinical discrepancies found.","findings":[]}.',
  '- Reply with one JSON object matching the schema only.'
].join('\n');

function formatVal(v) {
  if (Array.isArray(v)) return v.length ? `[${v.join(', ')}]` : '[]';
  if (v === true) return 'true';
  if (v === false) return 'false';
  return String(v ?? '').trim() || '(blank)';
}

function describeFormField(f, values) {
  const parts = [`- ${f.id}`, f.label || f.id, `type:${f.type}`, `current:${formatVal(values[f.id])}`];
  if (f.suffix) parts.push(`unit:${f.suffix}`);
  if (f.type === 'select' || f.type === 'multiselect') {
    const opts = optionsFor(f, values);
    if (opts.length && opts.length <= 24) parts.push(`options:${opts.join(' ; ')}`);
  }
  return parts.join(' | ');
}

/** Build the audit prompt from case state, visible form fields, and generated report sections. */
export function buildAuditPrompt({ caseState, parts = [], schemaFor, sections = [], reconciliation = null, edited = null, dismissedNotes = [] } = {}) {
  if (!sections.length) return { error: 'Nothing in the report to audit yet.' };
  const lines = [
    'TASK: audit',
    'Audit this surgical pathology case for staging, grading, margin, biomarker, cross-part, and clinical-history accuracy.',
    ''
  ];

  const clinical = String(caseState?.meta?.clinical || '').trim();
  const imaging = String(caseState?.meta?.imaging || '').trim();
  const specimenPaste = String(caseState?.meta?.specimen || '').trim();
  const macroPaste = String(caseState?.meta?.macro || '').trim();
  const reconSummary = formatReconciliationForAudit(reconciliation);
  const dismissedClean = (Array.isArray(dismissedNotes) ? dismissedNotes : []).map((s) => String(s || '').trim()).filter(Boolean).slice(-20);
  if (clinical) lines.push('[HISTORY]', clinical, '');
  if (imaging) lines.push('[IMAGING / CLINICAL CONTEXT]', imaging, '');
  if (specimenPaste) lines.push('[SPECIMEN PASTE]', specimenPaste, '');
  if (macroPaste) lines.push('[MACRO PASTE]', macroPaste, '');
  if (reconSummary) lines.push('[MULTI-PART RECONCILIATION (DETERMINISTIC)]', reconSummary, '');
  if (dismissedClean.length) lines.push('[PREVIOUSLY REVIEWED & DISMISSED BY CONSULTANT]', ...dismissedClean.map((d) => `- ${d}`), '');

  lines.push('[FORM STATE]');
  parts.forEach((part, i) => {
    const s = schemaFor(part);
    const vis = (s?.fields || []).filter((f) => f.type !== 'dishCounter' && f.type !== 'prostateCoreCalc' && f.type !== 'prostateSingleCoreCalc' && isVisible(f, part.values || {}));
    lines.push(`### partIndex ${i} — Part (${part.label})${part.linked ? ' [linked synoptic]' : ''}: ${s?.name || ''}`);
    for (const f of vis) lines.push(describeFormField(f, part.values || {}));
    lines.push('');
  });

  lines.push('[REPORT]');
  for (const s of sections) {
    const tag = edited?.[s.key] ? `${s.tag} (manually edited)` : s.tag;
    lines.push(`[${tag}]`, s.text, '');
  }
  lines.push('Reply with the JSON object only.');

  const prompt = lines.join('\n');
  if (prompt.length > MAX_PROMPT_CHARS) {
    return { error: `This case is too long for a single staging audit (${prompt.length} characters).` };
  }
  return { system: AUDIT_SYSTEM_PROMPT, prompt };
}

/** Parse JSON audit reply; returns { verdict, summary, findings[], readable }. */
export function parseAuditReply(text) {
  const raw = String(text ?? '')
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/```(?:json)?/g, '')
    .replace(/,\s*([}\]])/g, '$1');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const obj = JSON.parse(raw.slice(start, end + 1));
      if (obj && Array.isArray(obj.findings)) {
        return {
          verdict: obj.verdict === 'clear' ? 'clear' : 'review',
          summary: String(obj.summary || '').trim(),
          findings: obj.findings,
          readable: true
        };
      }
    } catch { /* fall through */ }
  }
  return { verdict: 'review', summary: '', findings: [], readable: false };
}

function matchOption(field, raw, opts) {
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

function vetFieldPatch(fp, parts, schemaFor) {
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
  if (field.type === 'select') {
    const opts = optionsFor(field, values);
    const matched = matchOption(field, fp.value, opts);
    if (matched === null) return null;
    next = matched;
  } else if (field.type === 'multiselect') {
    const opts = optionsFor(field, values);
    const rawList = Array.isArray(fp.values) ? fp.values : (fp.value ? [fp.value] : []);
    const picked = [...new Set(rawList.map((v) => matchOption(field, v, opts)).filter((v) => v !== null))];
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
    let s = String(fp.value ?? '').trim();
    if (!s) return null;
    if (schema?.style?.british) s = britishise(s);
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

function vetTextPatch(tp, sections) {
  if (!tp || typeof tp !== 'object') return null;
  const sec = BY_TAG[String(tp.section || '').toUpperCase().replace(/[^A-Z]/g, '')];
  if (!sec) return null;
  const block = sections.find((s) => s.key === sec.key);
  const find = typeof tp.find === 'string' ? tp.find : '';
  const replace = typeof tp.replace === 'string' ? tp.replace : '';
  if (!block || !find.trim() || find === replace || /[\r\n]/.test(find) || /[\r\n]/.test(replace)) return null;
  if (applyEdit(block.text, { find, replace }) === null) return null;
  return { section: sec.key, sectionLabel: sec.label, find, replace };
}

/** Validate and sort audit findings, keeping only verified form or text patches. */
export function vetAuditFindings(parsed, parts, schemaFor, sections) {
  const seen = new Set();
  const findings = [];
  for (const f of parsed?.findings || []) {
    const title = String(f?.title || '').trim().slice(0, 120);
    const detail = String(f?.detail || '').trim().slice(0, 320);
    if (!title || !detail) continue;
    const severity = ['critical', 'warn', 'info'].includes(f?.severity) ? f.severity : 'warn';
    const category = String(f?.category || 'staging').toLowerCase();
    const fieldPatch = vetFieldPatch(f.fieldPatch, parts, schemaFor);
    const textPatch = fieldPatch ? null : vetTextPatch(f.textPatch, sections);
    const rawComment = String(f?.suggestedComment || '').trim().slice(0, 600);
    const suggestedComment = rawComment ? britishise(rawComment) : '';
    const key = fingerprint(`${severity}|${category}|${title}|${fieldPatch?.fieldId || textPatch?.find || ''}`);
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({ key, severity, category, title, detail, fieldPatch, textPatch, ...(suggestedComment ? { suggestedComment } : {}) });
  }
  findings.sort((a, b) => (SEVERITY_ORDER[a.severity] ?? 1) - (SEVERITY_ORDER[b.severity] ?? 1));
  const capped = findings.slice(0, MAX_FINDINGS);
  return {
    verdict: capped.length ? 'review' : 'clear',
    summary: parsed?.summary || (capped.length ? `${capped.length} clinical item${capped.length === 1 ? '' : 's'} to review.` : 'No staging or clinical discrepancies found.'),
    findings: capped
  };
}

/** Apply a vetted `fieldPatch` directly into `part.values` and return a reversible undo snapshot. */
export function applyAuditFieldPatch(schema, generator, part, patch) {
  const snapshot = {
    kind: 'field',
    partLabel: part.label,
    fieldLabel: patch.fieldLabel,
    previous: Object.entries(part.values).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v])
  };
  const before = part.values[patch.fieldId];
  part.values[patch.fieldId] = patch.after;
  applyLinkedDefaults(schema, part, patch.fieldId, before, { [patch.fieldId]: true });
  applyDerived(generator, part, patch.fieldId);
  normalisePart(schema, part);
  return snapshot;
}

/** Build a compact JSON-serializable audit record persisted on `caseState.audit`. */
export function makeAuditRecord(result, sections = [], dismissed = [], dismissedNotes = []) {
  return {
    at: new Date().toISOString(),
    verdict: result?.verdict || 'clear',
    summary: result?.summary || '',
    model: result?.model || 'gemini-4-neon',
    seconds: result?.seconds || 0,
    findings: Array.isArray(result?.findings) ? result.findings : [],
    dismissed: [...new Set((dismissed || []).filter(Boolean))],
    dismissedNotes: [...new Set((dismissedNotes || []).filter(Boolean))].slice(-20),
    sections: Object.fromEntries((sections || []).map((s) => [s.key, fingerprint(s.text)]))
  };
}

/** Return section labels whose printed text has changed since `record` was captured. */
export function auditChangedSections(record, sections = []) {
  if (!record?.sections) return [];
  const changed = [];
  for (const s of sections || []) {
    const prev = record.sections[s.key];
    if (prev !== undefined && prev !== fingerprint(s.text)) changed.push(s.label || s.key);
  }
  return changed;
}
