// Read-only Related Prior Specimen lookup & summary extraction (from existing Sign-out cases Sheet).
// Pure, DOM-free helpers: zero new Sheet columns, PHI-checked before writing into any field or note.

import { normaliseAccession, phiWarnings } from './docformat.js';
import { britishise, toAscii } from './style.js';

function tidy(s) {
  return britishise(toAscii(String(s || ''))).replace(/\s+/g, ' ').trim();
}

function formatDateDMY(isoOrDate) {
  const s = String(isoOrDate || '').trim();
  if (!s) return '';
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(s)) return s;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}

function firstDiagnosisLine(out) {
  const dx = String(out?.diagnosis || '').trim();
  if (!dx) return '';
  const lines = dx.split('\n').map((l) => l.trim()).filter(Boolean);
  // Prefer the first bullet line ("- INVASIVE ADENOCARCINOMA...") if present; else first non-heading line.
  const bullet = lines.find((l) => /^[-*]\s+/.test(l));
  const raw = bullet ? bullet.replace(/^[-*]\s+/, '') : (lines.find((l) => !/:$/.test(l)) || lines[0] || '');
  return tidy(raw).replace(/[.,;]+$/, '');
}

function extractTnmCategories(out) {
  const hay = `${out?.diagnosis || ''}\n${out?.microscopy || ''}\n${out?.comment || ''}`;
  const pTM = /\b((?:y|r)?pT(?:is(?:\([^)]+\))?|[0-4][a-d]?|X))\b/.exec(hay);
  const pNM = /\b((?:y|r)?pN(?:[0-3][a-c]?|X)(?:\(sn\)|\(i\+\)|\(mol\+\))?)\b/.exec(hay);
  return {
    pT: pTM ? pTM[1] : '',
    pN: pNM ? pNM[1] : ''
  };
}

function extractSizeMm(partValues) {
  if (!partValues || typeof partValues !== 'object') return '';
  for (const key of ['invasiveSizeMm', 'tumourSizeMm', 'sizeMm', 'tumorSizeMm', 'largestFocusMm']) {
    const v = String(partValues[key] ?? '').trim();
    if (v && /^\d+(?:\.\d+)?$/.test(v)) return v;
  }
  for (const key of ['tumourSizeCm', 'sizeCm', 'lesionSize']) {
    const v = String(partValues[key] ?? '').trim();
    if (v && /^\d+(?:\.\d+)?$/.test(v)) {
      const mm = Math.round(parseFloat(v) * 10 * 10) / 10;
      return String(mm);
    }
  }
  return '';
}

function extractSlnSummary(parts = []) {
  let examined = 0;
  let positive = 0;
  let largestMm = '';
  let category = '';
  let found = false;

  for (const p of parts) {
    const v = p?.values || {};
    const tot = Number(v.nodesTotal ?? v.nodesExamined ?? v.nodesReceived ?? v.nodeCount ?? 0);
    const pos = Number(v.positiveNodes ?? v.nodesPositive ?? v.nodesInvolved ?? 0);
    if (tot > 0 || pos > 0) {
      found = true;
      examined += Number.isFinite(tot) ? tot : 0;
      positive += Number.isFinite(pos) ? pos : 0;
    }
    const dep = String(v.largestDeposit ?? v.nodeDepositMm ?? v.largestMetMm ?? '').trim();
    if (dep && !largestMm) largestMm = dep;
    const cat = String(v.metCategory ?? '').trim();
    if (cat && !category) category = cat.toLowerCase();
  }
  if (!found || examined <= 0) return '';
  if (positive <= 0) return `0/${examined}`;
  const bits = [`${positive}/${examined}`];
  if (category) bits.push(category);
  if (largestMm) bits.push(/mm$/i.test(largestMm) ? largestMm : `${largestMm} mm`);
  return tidy(bits.join(', '));
}

function shortReceptor(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (/^positive/i.test(s)) return 'positive';
  if (/^negative/i.test(s)) return 'negative';
  if (/^low positive/i.test(s)) return 'low positive';
  if (/^equivocal/i.test(s)) return 'equivocal';
  return tidy(s.split(',')[0]);
}

function extractBiomarkerSummary(parts = [], out = null) {
  const bits = [];
  for (const p of parts) {
    const v = p?.values || {};
    const er = shortReceptor(v.er);
    const pr = shortReceptor(v.pr);
    const her2 = shortReceptor(v.her2Ihc || v.her2 || v.her2Score);
    const her2Score = String(v.her2Score || '').trim();
    const dish = tidy(v.her2Dish || v.dishHer2 || '');
    const ki67 = String(v.ki67 || '').trim();
    if (er) bits.push(`ER ${er}`);
    if (pr) bits.push(`PR ${pr}`);
    if (her2) {
      const scoreTag = her2Score && !her2.includes(her2Score) ? ` (${her2Score})` : '';
      bits.push(`HER2 ${her2}${scoreTag}`);
    } else if (her2Score) {
      bits.push(`HER2 ${her2Score}`);
    }
    if (dish && !/not performed|pending/i.test(dish)) bits.push(`HER2 ISH ${dish.toLowerCase()}`);
    if (ki67) bits.push(`Ki-67 ${/%/.test(ki67) ? ki67 : `${ki67}%`}`);
    if (bits.length) break;
  }
  if (!bits.length && out?.molecular) {
    const molLine = String(out.molecular).split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 2).join('; ');
    if (molLine) bits.push(tidy(molLine));
  }
  return tidy(bits.join(', '));
}

/**
 * Extract a concise, PHI-checked clinical summary from a saved Drive `caseState` and its generated report.
 */
export function extractPriorSummary(priorCaseState, out = null, { templateLabel = '' } = {}) {
  const cs = priorCaseState || {};
  const rawAcc = String(cs.meta?.accession || '').trim();
  const accession = rawAcc || '';
  const normAcc = normaliseAccession(rawAcc);
  const date = formatDateDMY(cs.meta?.date || cs.drive?.savedAt || '');
  const parts = Array.isArray(cs.parts) ? cs.parts : [];
  const primary = parts[0]?.values || {};

  const procedure = tidy(
    primary.procedureOther || primary.procedure || primary.specimenType || primary.scenario || ''
  );
  const histType = tidy(
    primary.histTypeOther || primary.histType || primary.invOther || primary.invType || primary.insituType || firstDiagnosisLine(out)
  );
  const sizeMm = extractSizeMm(primary);
  const { pT, pN } = extractTnmCategories(out);
  const slnSummary = extractSlnSummary(parts);
  const biomarkerSummary = extractBiomarkerSummary(parts, out);

  const dxLine = firstDiagnosisLine(out);
  const headBits = [
    `Prior ${accession || normAcc}`,
    date ? `(${date})` : '',
    templateLabel ? `— ${tidy(templateLabel)}` : ''
  ].filter(Boolean).join(' ');

  const detailBits = [];
  if (procedure) detailBits.push(procedure);
  if (dxLine) detailBits.push(dxLine);
  else if (histType) detailBits.push(histType);
  if (sizeMm && !detailBits.some((b) => b.includes(`${sizeMm} mm`))) detailBits.push(`${sizeMm} mm`);
  const tnm = [pT, pN].filter(Boolean).join(' ');
  if (tnm && !detailBits.some((b) => b.includes(tnm))) detailBits.push(tnm);
  if (biomarkerSummary && !detailBits.some((b) => b.includes(biomarkerSummary))) detailBits.push(biomarkerSummary);

  const oneLineNote = tidy(detailBits.length ? `${headBits}: ${detailBits.join('; ')}.` : `${headBits}.`);

  const phi = phiWarnings({
    'Prior procedure': procedure,
    'Prior type': histType,
    'Prior SLN summary': slnSummary,
    'Prior biomarker summary': biomarkerSummary,
    'Prior note': oneLineNote
  });

  return {
    accession: accession || normAcc,
    normAccession: normAcc,
    date,
    templateLabel: tidy(templateLabel),
    procedure,
    histType,
    sizeMm,
    pT,
    pN,
    slnSummary,
    biomarkerSummary,
    oneLineNote,
    phiWarnings: phi
  };
}

/**
 * Map extracted prior summary fields onto a schema's `caseFields`
 * (`priorAccession`, `priorDate`, `priorProcedure`, `priorType`, `priorSizeMm`, `priorPT`, `priorPN`,
 * `priorSlnAccession`, `priorSlnSummary`).
 */
export function mapPriorToCaseFields(summary, schemaCaseFields = [], { sourceFieldId = 'priorAccession' } = {}) {
  const ids = new Set((schemaCaseFields || []).map((f) => f.id));
  const labelOf = new Map((schemaCaseFields || []).map((f) => [f.id, f.label || f.id]));
  const patch = {};
  const filledLabels = [];

  const put = (id, value) => {
    if (!ids.has(id) || !String(value || '').trim()) return;
    patch[id] = String(value).trim();
    filledLabels.push(labelOf.get(id) || id);
  };

  if (sourceFieldId === 'priorSlnAccession') {
    put('priorSlnAccession', summary.accession);
    put('priorSlnSummary', summary.slnSummary || summary.histType);
  } else {
    put('priorAccession', summary.accession);
    put('priorDate', summary.date);
    put('priorProcedure', summary.procedure ? summary.procedure.toLowerCase() : '');
    put('priorType', summary.histType);
    put('priorSizeMm', summary.sizeMm);
    put('priorPT', summary.pT);
    put('priorPN', summary.pN);
  }

  return { patch, filledLabels };
}

/** Map extracted prior summary onto a part's biomarker fields (`priorBiomarkerAccession`, `priorBiomarkerSummary`). */
export function mapPriorToPartFields(summary, partSchemaFields = []) {
  const ids = new Set((partSchemaFields || []).map((f) => f.id));
  const patch = {};
  const filledLabels = [];
  if (ids.has('priorBiomarkerAccession') && summary.accession) {
    patch.priorBiomarkerAccession = summary.accession;
    filledLabels.push('Prior biomarker accession');
  }
  if (ids.has('priorBiomarkerSummary') && (summary.biomarkerSummary || summary.histType)) {
    patch.priorBiomarkerSummary = summary.biomarkerSummary || summary.histType;
    filledLabels.push('Prior biomarker summary');
  }
  return { patch, filledLabels };
}

/** Append a prior-specimen summary line into `caseState.meta.imaging` (idempotent by accession). */
export function appendPriorNoteToImaging(caseState, summary) {
  if (!caseState || !summary?.oneLineNote) return { changed: false, reason: 'No summary available' };
  caseState.meta = { ...(caseState.meta || {}) };
  const prev = String(caseState.meta.imaging || '');
  const normAcc = summary.normAccession || normaliseAccession(summary.accession);
  if (normAcc && normaliseAccession(prev).includes(normAcc)) {
    return { changed: false, reason: `${summary.accession} is already noted in Clinical & imaging notes` };
  }
  const sep = prev.trim() ? '\n' : '';
  caseState.meta.imaging = `${prev.trimEnd()}${sep}${summary.oneLineNote}`;
  return { changed: true, line: summary.oneLineNote };
}
