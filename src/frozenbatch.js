// Batch frozen-section transcript creator. Pure functions, no DOM; shared by the app and tests.
//
// Parses a continuous dictated frozen-section transcript containing multiple accessions and
// sublabels (e.g. "Specimen number 26BX30467, sublabel A." or "Specimen number 26BX30467B."),
// plus an optional bottom summary list of frozen section diagnoses and phone-report details
// (e.g. "26BX32822. Frozen section diagnosis: negative for malignancy. The frozen section
// diagnosis was phone reported to Dr Low at 19:28 on 16/12/2026."), into grouped Case -> Parts[]
// records with deterministic QC flags, then builds valid signout-app caseState objects backed
// by schemas/frozen_section.json.

import { createCase, createPart, normalisePart, applyLinkedDefaults } from './engine.js';
import { normaliseAccession, phiWarnings } from './docformat.js';
import { LETTERS, MAX_PARTS, presetValues, deriveTitle, frozenScenario } from './intake.js';
import { applyMacroToCase } from './macroparse.js';

const WORD_NUM = {
  one: 1, two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10
};

const ACC_SRC = '(?:[0-9]{2}[A-Z]{2}[0-9]{4,6}|[A-Z]{1,3}[0-9]{2}[-/]?[0-9]{4,6})';

// Entry boundary:
//   "Specimen number 26BX30466..."
//   "Specimen no. 26BX30467B..."
//   "Case 26BX30468, sublabel A..."
//   or a bare accession at the start of a line: "26BX32822. Frozen section diagnosis: ..."
const ENTRY_SPLIT = new RegExp(
  `(?=(?:^|\\n)\\s*(?:(?:Specimen\\s+(?:number|no\\.?)|Case(?:\\s+(?:number|no\\.?))?)\\s+${ACC_SRC}|${ACC_SRC}(?:[A-Z])?(?:\\.|\\s*,\\s*sublabel\\b|\\s*\\([A-Z]\\))))`,
  'i'
);

// Header line inside one entry:
//   Specimen number 26BX30466. ...
//   Specimen number 26BX30467B. ...
//   Specimen number 26BX30467, sublabel A. ...
//   26BX32822. Frozen section diagnosis: ...
const ENTRY_HEAD = new RegExp(
  `^\\s*(?:(?:Specimen\\s+(?:number|no\\.?)|Case(?:\\s+(?:number|no\\.?))?)\\s+)?(${ACC_SRC})(?:([A-Z])(?=\\b|[\\s.,;:])|\\s*(?:,\\s*)?sublabel\\s+([A-Z])\\b|\\s*\\(([A-Z])\\))?\\.?\\s*([\\s\\S]*)$`,
  'i'
);

const EXPLICIT_LABEL = /^Specimen\s+label\s*:\s*([^.\n]+)\.?\s*([\s\S]*)$/i;

// Lead-in words that indicate the gross description has already begun (no implicit label before them)
const GROSS_LEAD = /^(?:Received|An?\s+(?:ellipse|piece|wedge|circular|irregular|flat|large|small)|Continued\b|Submitted\b|Consists?\b|(?:One|Two|Three|Four|Five|\d+)\s+(?:pieces?|cores?|representative|frozen))/i;

// Optional explicit frozen section diagnosis block dictated inside an entry (inline or bottom list)
const FS_DX_RE = /(?:^|[\n.]\s*)(?:Frozen\s+section\s+diagnosis|Frozen\s+diagnosis|Intraoperative\s+(?:consultation|diagnosis)|FS\s+(?:diagnosis|dx)|Frozen\s+result)\s*[:-]\s*([\s\S]+?)$/i;

// Phone-report sentence inside a frozen diagnosis block:
//   "The frozen section diagnosis was phone reported to Dr Low at 19:28 on 16/12/2026."
//   "The frozen section result was phone reported at 2000 on 16/12/2026 to Dr Tang."
const PHONE_RE = /The\s+frozen\s+section\s+(?:diagnosis|result)\s+was\s+phone\s+reported(?:\s+to\s+((?:Dr\.?\s+)?[A-Za-z][A-Za-z .'-]{0,40}?)(?=\s+(?:at|on)\b|[.,;\n]|$))?(?:\s+at\s+(\d{1,2}:?\d{2}))?(?:\s+on\s+(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}))?(?:\s+to\s+((?:Dr\.?\s+)?[A-Za-z][A-Za-z .'-]{0,40}?)(?=[.,;\n]|$))?\.?/i;

// Optional final diagnosis sentence inside a bottom summary entry
const FINAL_DX_RE = /\bFinal\s+diagnosis\s*[:-]\s*([^.\n]+)\.?/i;

/** Standardise spoken dimension connectors ("1.3 by 0.4 by 0.2 cm" -> "1.3 x 0.4 x 0.2 cm"). */
export function standardiseDimensions(text) {
  let out = String(text || '');
  for (let i = 0; i < 3; i++) {
    out = out.replace(/(\d+(?:\.\d+)?)\s+by\s+(\d+(?:\.\d+)?)/gi, '$1 x $2');
  }
  return out.replace(/(\d+(?:\.\d+)?)\s*[×X]\s*(\d+(?:\.\d+)?)/g, '$1 x $2');
}

/** Capitalise a dictated clinician name ("Dr tang" -> "Dr Tang"). */
function tidyClinician(raw) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim().replace(/[.,;:]+$/, '');
  if (!s) return '';
  return s.replace(/\b([a-z])([a-z]*)/g, (_, a, b) => `${a.toUpperCase()}${b}`);
}

/**
 * Parse a frozen-section diagnosis tail into `{ frozenDiagnosis, fsReportedTo, fsTime, fsDate, finalDiagnosis }`.
 */
function parseFrozenTail(tail) {
  let work = String(tail || '').trim();
  let fsReportedTo = '';
  let fsTime = '';
  let fsDate = '';
  let finalDiagnosis = '';

  const fm = FINAL_DX_RE.exec(work);
  if (fm) {
    finalDiagnosis = fm[1].trim();
    work = `${work.slice(0, fm.index)} ${work.slice(fm.index + fm[0].length)}`.trim();
  }

  const pm = PHONE_RE.exec(work);
  if (pm) {
    fsReportedTo = tidyClinician(pm[1] || pm[4] || '');
    fsTime = (pm[2] || '').trim();
    fsDate = (pm[3] || '').trim();
    work = `${work.slice(0, pm.index)} ${work.slice(pm.index + pm[0].length)}`.trim();
  }

  const frozenDiagnosis = work.replace(/\s+/g, ' ').replace(/^[.\s]+/, '').trim();
  return { frozenDiagnosis, fsReportedTo, fsTime, fsDate, finalDiagnosis };
}

/**
 * Read target part letters referenced in a multi-part frozen diagnosis line:
 *   "specimens A, B and C all negative for malignancy" -> { letters: ['A','B','C'], cleanDx: 'negative for malignancy' }
 *   "(A)-(D) No malignancy" -> { letters: ['A','B','C','D'], cleanDx: 'No malignancy' }
 */
function parsePartTargets(dx) {
  const s = String(dx || '').trim();
  if (!s) return { letters: [], cleanDx: '' };

  // Range: "(A)-(D) ..." or "specimens A-D ..."
  const mr = /^(?:specimens?|parts?)?\s*\(?([A-Z])\)?\s*(?:-|to)\s*\(?([A-Z])\)?\s*(?:all\s+)?(?:[:,-]\s*)?([\s\S]+)$/i.exec(s);
  if (mr) {
    const a = mr[1].toUpperCase().charCodeAt(0);
    const b = mr[2].toUpperCase().charCodeAt(0);
    if (b >= a && b - a < MAX_PARTS) {
      const letters = [];
      for (let c = a; c <= b; c++) letters.push(String.fromCharCode(c));
      return { letters, cleanDx: mr[3].trim() };
    }
  }

  // List: "specimens A, B and C all negative for malignancy"
  const ml = /^(?:specimens?|parts?)\s+([A-Z](?:\s*(?:,|and|&)\s*[A-Z])+)\s*(?:all\s+)?(?:[:,-]\s*)?([\s\S]+)$/i.exec(s);
  if (ml) {
    const letters = [...ml[1].toUpperCase().matchAll(/\b([A-Z])\b/g)].map((m) => m[1]);
    return { letters: [...new Set(letters)], cleanDx: ml[2].trim() };
  }

  // Single part: "specimen A: negative for malignancy" or "(A) negative for malignancy"
  const m1 = /^(?:(?:specimen|part)\s+([A-Z])|\(([A-Z])\))\s*[:,-]?\s*([\s\S]+)$/i.exec(s);
  if (m1) {
    return { letters: [(m1[1] || m1[2]).toUpperCase()], cleanDx: m1[3].trim() };
  }

  return { letters: [], cleanDx: s };
}

/**
 * Split inline bulleted block keys ("- Block 1: ...") out of a dictated gross description
 * so they can populate `meta.blockKey` cleanly while keeping the prose gross in `meta.macro`.
 */
export function splitGrossAndBlockKey(gross) {
  const text = String(gross || '').trim();
  if (!text || !/^\s*-\s*Block\s+\d+\s*:/im.test(text)) {
    return { grossText: text, blockKeyText: '' };
  }
  const lines = text.split('\n');
  const firstBullet = lines.findIndex((l) => /^\s*-\s*Block\s+\d+\s*:/i.test(l));
  if (firstBullet < 0) return { grossText: text, blockKeyText: '' };

  // Keep the sentence before the bullets in grossText (stripping trailing colon if it only introduced the list)
  const before = lines.slice(0, firstBullet).join('\n').trim();
  const blockLines = [];
  const trailingProse = [];
  let inBlocks = true;

  for (let i = firstBullet; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      if (inBlocks) blockLines.push('');
      continue;
    }
    if (/^-\s*Block\s+\d+\s*:/i.test(trimmed)) {
      inBlocks = true;
      blockLines.push(trimmed.replace(/^-\s*/, ''));
    } else if (/^(?:The\s+rest|Remaining|Additional|Paraffin)\b.*:\s*$/i.test(trimmed)) {
      inBlocks = true;
      blockLines.push(trimmed);
    } else {
      inBlocks = false;
      trailingProse.push(trimmed);
    }
  }

  const grossParts = [before, ...trailingProse].filter(Boolean);
  const blockKeyText = blockLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { grossText: grossParts.join('\n\n').trim(), blockKeyText };
}

/** Extract numeric block count from gross text (returns null when none dictated). */
function extractBlockCount(gross) {
  const m = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:representative\s+)?(?:frozen\s+)?(?:blocks?|plots?)\b/i.exec(gross);
  if (!m) return null;
  const tok = m[1].toLowerCase();
  return /^\d+$/.test(tok) ? Number(tok) : (WORD_NUM[tok] ?? null);
}

/** True when the gross text states any specimen dimension (L x W or clock-face / single axis). */
function hasDimensions(gross) {
  return /\b\d+(?:\.\d+)?\s*(?:by|x|×)\s*\d+/i.test(gross)
    || /\bmeasur(?:es|ing)\s+(?:approximately\s+)?\d+(?:\.\d+)?\s*(?:cm|mm)\b/i.test(gross)
    || /\bspanning\s+\d+(?:\.\d+)?\s*(?:cm|mm)\b/i.test(gross);
}

/** Deterministic pre-creation QC warnings for one dictated gross part. */
function partWarnings(gross, blocks) {
  const warnings = [];
  if (!gross) return warnings;
  if (/\brepresentative\s+plot\b/i.test(gross)) warnings.push('STT typo: "representative plot" -> "block"?');
  if (/^Continued\b/i.test(gross)) warnings.push('STT typo: opens with "Continued" -> "Received"?');
  if (/\bcores?\s+of\s+tissue\b[\s\S]{0,60}?\b\d+(?:\.\d+)?\s*(?:x|by)\s*1\s*(?:x|by)\s*1\s*cm\b/i.test(gross)) {
    warnings.push('Check units: core biopsy "1 x 1 cm" -> mm?');
  }
  if (blocks === null) warnings.push('No block count dictated');
  if (!hasDimensions(gross)) warnings.push('No specimen dimensions dictated');
  const bLines = [...gross.matchAll(/^\s*-\s*Block\s+\d+\s*:\s*(.+)$/gim)].map((m) => m[1].trim().toLowerCase());
  if (bLines.length > 1 && new Set(bLines).size !== bLines.length) {
    warnings.push('Duplicate block label in block key');
  }
  return warnings;
}

/**
 * Parse a multi-case dictated frozen-section transcript into grouped cases and parts.
 * Merges bottom diagnosis/phone-report summary entries onto matching accessions automatically.
 * Returns `{ entries, cases, unparsed, warnings }`.
 */
export function parseFrozenBatch(raw) {
  const text = String(raw || '').replace(/\r\n?/g, '\n').trim();
  if (!text) return { entries: [], cases: [], unparsed: [], warnings: [] };

  const chunks = text.split(ENTRY_SPLIT).map((c) => c.trim()).filter(Boolean);
  const entries = [];
  const summaryUpdates = [];
  const unparsed = [];
  const byAccession = new Map();

  const ensureGroup = (accession) => {
    if (!byAccession.has(accession)) {
      byAccession.set(accession, {
        accession,
        parts: [],
        warnings: [],
        hasFrozenDx: false,
        fsReportedTo: '',
        fsTime: '',
        fsDate: '',
        finalDiagnosis: ''
      });
    }
    return byAccession.get(accession);
  };

  for (const chunk of chunks) {
    const m = ENTRY_HEAD.exec(chunk);
    if (!m) {
      unparsed.push(chunk);
      continue;
    }
    const accession = normaliseAccession(m[1]);
    const sublabel = (m[2] || m[3] || m[4] || '').toUpperCase();
    const rest = (m[5] || '').trim();

    // Case A: Diagnosis-only bottom summary line ("26BX32822. Frozen section diagnosis: ...")
    if (/^(?:Frozen\s+section\s+diagnosis|Frozen\s+diagnosis|Intraoperative\s+(?:consultation|diagnosis)|FS\s+(?:diagnosis|dx)|Frozen\s+result)\s*[:-]/i.test(rest)) {
      const tailRaw = rest.replace(/^(?:Frozen\s+section\s+diagnosis|Frozen\s+diagnosis|Intraoperative\s+(?:consultation|diagnosis)|FS\s+(?:diagnosis|dx)|Frozen\s+result)\s*[:-]\s*/i, '');
      const parsedTail = parseFrozenTail(tailRaw);
      const targets = parsePartTargets(parsedTail.frozenDiagnosis);
      summaryUpdates.push({ accession, sublabel, ...parsedTail, ...targets });
      continue;
    }

    // Case B: Grossing entry (with optional inline frozen diagnosis at the end)
    let specimenLabel = '';
    let gross = rest;
    const ml = EXPLICIT_LABEL.exec(rest);
    if (ml) {
      specimenLabel = ml[1].trim();
      gross = ml[2].trim();
    } else if (!GROSS_LEAD.test(rest)) {
      const ms = /^([^.\n]+)\.\s*([\s\S]*)$/.exec(rest);
      if (ms) {
        specimenLabel = ms[1].trim();
        gross = ms[2].trim();
      }
    }

    let frozenDiagnosis = '';
    let phoneMeta = { fsReportedTo: '', fsTime: '', fsDate: '', finalDiagnosis: '' };
    const mfs = FS_DX_RE.exec(gross);
    if (mfs) {
      const parsedTail = parseFrozenTail(mfs[1]);
      frozenDiagnosis = parsedTail.frozenDiagnosis;
      phoneMeta = parsedTail;
      gross = gross.slice(0, mfs.index).replace(/[\s.]+$/, (s) => (s.includes('.') ? '.' : '')).trim();
    }

    const blocks = extractBlockCount(gross);
    const warnings = partWarnings(gross, blocks);
    const phi = phiWarnings({ [accession]: `${specimenLabel}\n${gross}\n${frozenDiagnosis}` });
    warnings.push(...phi);

    const scenario = frozenScenario(`${specimenLabel} ${gross}`) || (/\bmargin\b/i.test(`${specimenLabel} ${gross}`) ? 'Margin' : '');

    const entry = {
      accession,
      sublabel,
      specimenLabel,
      grossDescription: gross,
      frozenDiagnosis,
      finalDiagnosis: phoneMeta.finalDiagnosis,
      blocks,
      scenario,
      warnings
    };
    entries.push(entry);

    const group = ensureGroup(accession);
    group.parts.push(entry);
    if (frozenDiagnosis) group.hasFrozenDx = true;
    if (phoneMeta.fsReportedTo) group.fsReportedTo = phoneMeta.fsReportedTo;
    if (phoneMeta.fsTime) group.fsTime = phoneMeta.fsTime;
    if (phoneMeta.fsDate) group.fsDate = phoneMeta.fsDate;
    if (phoneMeta.finalDiagnosis) group.finalDiagnosis = phoneMeta.finalDiagnosis;
  }

  // Assign labels to grossed parts first so bottom summary updates can match them by letter
  for (const group of byAccession.values()) {
    const multi = group.parts.length > 1;
    group.parts.forEach((p, idx) => {
      p.assignedLabel = p.sublabel || (multi ? (LETTERS[idx] || String(idx + 1)) : 'A');
    });
  }

  // Merge bottom-list frozen diagnosis + phone-report summaries onto existing cases (or create diagnosis-only cases)
  for (const u of summaryUpdates) {
    const group = ensureGroup(u.accession);
    if (u.fsReportedTo) group.fsReportedTo = u.fsReportedTo;
    if (u.fsTime) group.fsTime = u.fsTime;
    if (u.fsDate) group.fsDate = u.fsDate;
    if (u.finalDiagnosis) group.finalDiagnosis = u.finalDiagnosis;

    const dxText = u.cleanDx || u.frozenDiagnosis;
    if (dxText) group.hasFrozenDx = true;

    if (group.parts.length === 0) {
      // Diagnosis-only accession (no gross entry above it): create placeholder part(s)
      const partLetters = u.letters.length ? u.letters : [u.sublabel || 'A'];
      for (const lbl of partLetters) {
        const entry = {
          accession: u.accession,
          sublabel: partLetters.length > 1 ? lbl : u.sublabel,
          assignedLabel: lbl,
          specimenLabel: '',
          grossDescription: '',
          frozenDiagnosis: dxText,
          finalDiagnosis: u.finalDiagnosis,
          blocks: null,
          scenario: '',
          warnings: []
        };
        entries.push(entry);
        group.parts.push(entry);
      }
      group.warnings.push('No gross description dictated (diagnosis-only entry)');
    } else {
      // Merge onto existing grossed parts
      const targetLetters = u.letters.length ? new Set(u.letters) : (u.sublabel ? new Set([u.sublabel]) : null);
      for (const p of group.parts) {
        if (!targetLetters || targetLetters.has(p.assignedLabel)) {
          if (dxText) p.frozenDiagnosis = dxText;
          if (u.finalDiagnosis) p.finalDiagnosis = u.finalDiagnosis;
        }
      }
    }
  }

  const cases = [];
  const globalWarnings = [];

  for (const group of byAccession.values()) {
    const multi = group.parts.length > 1;
    const missingSub = multi && group.parts.some((p) => !p.sublabel);
    const seenSubs = new Set();
    let dupSub = false;

    group.parts.forEach((p, idx) => {
      if (p.sublabel) {
        if (seenSubs.has(p.sublabel)) dupSub = true;
        seenSubs.add(p.sublabel);
      }
      if (!p.assignedLabel) p.assignedLabel = p.sublabel || (multi ? (LETTERS[idx] || String(idx + 1)) : 'A');
    });

    if (missingSub) {
      group.warnings.push('Duplicate accession without sublabel — auto-assigned sequential parts (verify sublabels)');
    }
    if (dupSub) {
      group.warnings.push('Duplicate sublabel within the same accession');
    }
    if (group.parts.length > MAX_PARTS) {
      group.warnings.push(`${group.parts.length} parts found; signout-app holds at most ${MAX_PARTS}`);
    }
    for (const p of group.parts) {
      for (const w of p.warnings) {
        group.warnings.push(multi ? `(${p.assignedLabel}) ${w}` : w);
      }
    }
    group.warnings = [...new Set(group.warnings)];
    cases.push(group);
  }

  if (unparsed.length) {
    globalWarnings.push(`${unparsed.length} unparsed block${unparsed.length === 1 ? '' : 's'} did not start with an accession number`);
  }

  return { entries, cases, unparsed, warnings: globalWarnings };
}

/** Extract SLN ordinal number ("SLN one" -> 1, "SLN 3" -> 3) when present in a specimen label. */
function slnNumberOf(label) {
  const m = /\bSLN\s*(?:#\s*)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.exec(label || '');
  if (!m) return '';
  const tok = m[1].toLowerCase();
  return /^\d+$/.test(tok) ? tok : String(WORD_NUM[tok] || '');
}

/**
 * Apply an explicitly dictated frozen section diagnosis onto a frozen_section part.
 * Never invents a diagnosis when `fsDx` is blank.
 */
function applyDictatedFrozenDx(part, fsDx, finalDx = '') {
  const dx = String(fsDx || '').trim();
  if (!dx) return;
  const v = part.values;
  const low = dx.toLowerCase();
  const isNeg = /\b(?:no\s+(?:evidence\s+of\s+)?malignancy|negative\s+for\s+(?:malignancy|metasta|carcinoma|tumou?r)|benign)\b/i.test(low);
  const isDef = /\bdefer(?:red)?\b/i.test(low);

  if (v.scenario === 'Sentinel lymph node' || v.scenario === 'Breast sentinel lymph node') {
    if (isDef) v.slnResult = 'Deferred';
    else if (/\bno\s+(?:nodal|lymph\s+node)\s+tissue\b/i.test(low)) v.slnResult = 'No nodal tissue identified';
    else if (/\bisolated\s+tumou?r\s+cells?\b|\bITC\b/i.test(dx)) v.slnResult = 'Isolated tumour cells';
    else if (/\bmicrometasta/i.test(low)) v.slnResult = 'Micrometastasis';
    else if (/\bmacrometasta|\bmetastatic\b|\bpositive\b|\bcarcinoma\b/i.test(low) && !isNeg) v.slnResult = 'Macrometastasis';
    else if (isNeg) v.slnResult = 'Negative';
    else v.additionalNotes = v.additionalNotes ? `${v.additionalNotes}\nFrozen section diagnosis: ${dx}` : `Frozen section diagnosis: ${dx}`;
  } else if (v.scenario === 'Lymph node') {
    if (isDef) v.nodeResult = 'Deferred';
    else if (/\bmicrometasta/i.test(low)) v.nodeResult = 'Micrometastasis';
    else if (/\bmacrometasta|\bmetastatic\b|\bpositive\b|\bcarcinoma\b/i.test(low) && !isNeg) v.nodeResult = 'Macrometastasis';
    else if (isNeg) v.nodeResult = 'Negative';
    else v.additionalNotes = v.additionalNotes ? `${v.additionalNotes}\nFrozen section diagnosis: ${dx}` : `Frozen section diagnosis: ${dx}`;
  } else if (v.scenario === 'Margin') {
    const hasDcis = /\b(?:dcis|ductal\s+carcinoma\s+in\s+situ)\b/i.test(low);
    if (hasDcis) {
      if (/\b(?:new\s+margin|black\s+(?:inked\s+)?margin|margin)\s+(?:is\s+)?(?:clear|free|negative)\b|\bclear\s+of\s+(?:the\s+)?(?:new\s+)?margin\b/i.test(low)) {
        v.marginResult = 'DCIS present, new margin clear';
      } else if (/\bclose\b|\bwithin\b/i.test(low)) {
        v.marginResult = 'DCIS close to margin';
      } else {
        v.marginResult = 'DCIS present at margin';
      }
      const dm = /(\d+(?:\.\d+)?)\s*mm\b/i.exec(low);
      if (dm) v.marginDistance = dm[1];
    } else if (isDef) v.marginResult = 'Atypical, deferred';
    else if (/\bdysplasia\b/i.test(low) && /\bno\s+invasive\b/i.test(low)) v.marginResult = 'Dysplasia only';
    else if (/\bclose\b|\bwithin\b/i.test(low) && isNeg) v.marginResult = 'Close';
    else if (/\b(?:positive|involved|present\s+at|carcinoma\s+at)\b/i.test(low) && !isNeg) v.marginResult = 'Positive';
    else if (isNeg) v.marginResult = 'Negative';
    else v.additionalNotes = v.additionalNotes ? `${v.additionalNotes}\nFrozen section diagnosis: ${dx}` : `Frozen section diagnosis: ${dx}`;
  } else if (v.scenario === 'Other') {
    v.freeResult = dx;
  } else if (isDef) {
    if (v.scenario === 'Lung wedge / nodule') v.lungResult = 'Deferred';
    else if (v.scenario === 'Ovarian / adnexal mass') v.ovaryResult = 'Deferred';
    else if (v.scenario === 'CNS / pituitary') v.cnsResult = 'Deferred';
    else if (v.scenario === 'Pancreatic / bile duct margin') v.pdResult = 'Atypical, deferred';
    else if (v.scenario === 'Nodule / mass') v.noduleResult = 'Deferred';
  } else {
    v.additionalNotes = v.additionalNotes ? `${v.additionalNotes}\nFrozen section diagnosis: ${dx}` : `Frozen section diagnosis: ${dx}`;
  }

  // Optional final diagnosis: if it differs from a simple concordant negative, store it in paraffinDx
  const fin = String(finalDx || '').trim();
  if (fin) {
    const finNeg = /\b(?:no\s+(?:evidence\s+of\s+)?malignancy|negative\s+for\s+(?:malignancy|metasta|carcinoma|tumou?r)|benign)\b/i.test(fin);
    if (isNeg && finNeg) {
      v.correlation = 'Concordant';
    } else if (isDef) {
      v.correlation = 'Deferred';
      v.paraffinDx = fin;
    } else if (fin.toLowerCase().replace(/\.$/, '') !== dx.toLowerCase().replace(/\.$/, '')) {
      v.paraffinDx = fin;
    }
  }
}

/**
 * Build a complete signout-app `caseState` for one grouped batch case.
 * Pre-fills frozen_section scenario, specimen name, structured macro fields (via macroparse),
 * verbatim dictated gross in `meta.macro`, auto-split bulleted block keys in `meta.blockKey`,
 * optional dictated frozen diagnosis, and phone-report metadata (`fsReportedTo`, `fsTime`, `fsDate`).
 */
export function buildFrozenBatchCase(batchCase, frozenSchema, {
  standardiseDims = true,
  useVerbatimMacro = true,
  fsPathologists = '',
  fsDate = ''
} = {}) {
  const partsSrc = (batchCase.parts || []).slice(0, MAX_PARTS);
  const cs = createCase(frozenSchema, Math.max(1, partsSrc.length));
  const multi = partsSrc.length > 1;

  const specimenLines = partsSrc.map((p) => {
    const lbl = p.specimenLabel || `Part ${p.assignedLabel}`;
    return multi ? `(${p.assignedLabel}) ${lbl}` : lbl;
  });

  const grossBlocks = [];
  const blockKeyBlocks = [];

  for (const p of partsSrc) {
    if (!p.grossDescription) continue;
    const rawGross = standardiseDims ? standardiseDimensions(p.grossDescription) : p.grossDescription;
    const { grossText, blockKeyText } = splitGrossAndBlockKey(rawGross);
    if (grossText) grossBlocks.push(multi ? `(${p.assignedLabel}) ${grossText}` : grossText);
    if (blockKeyText) blockKeyBlocks.push(multi ? `(${p.assignedLabel})\n${blockKeyText}` : blockKeyText);
  }

  cs.meta = {
    accession: normaliseAccession(batchCase.accession),
    status: 'draft',
    specimen: specimenLines.join('\n'),
    clinical: '',
    macro: grossBlocks.join('\n\n'),
    blockKey: blockKeyBlocks.join('\n\n'),
    useLisMacro: !!useVerbatimMacro && grossBlocks.length > 0,
    useLisBlockKey: blockKeyBlocks.length > 0
  };
  cs.drive = null;
  if (fsPathologists) cs.fsPathologists = fsPathologists;
  if (batchCase.fsReportedTo) cs.fsReportedTo = batchCase.fsReportedTo;
  if (batchCase.fsTime) cs.fsTime = batchCase.fsTime;
  if (batchCase.fsDate || fsDate) cs.fsDate = batchCase.fsDate || fsDate;

  cs.parts = partsSrc.map((p, idx) => {
    const part = {
      ...createPart(frozenSchema, idx),
      label: p.assignedLabel || LETTERS[idx] || String(idx + 1),
      templateId: frozenSchema.id,
      lis: p.specimenLabel || ''
    };
    const intakePart = {
      label: part.label,
      text: p.specimenLabel || '',
      raw: p.specimenLabel || '',
      site: '',
      detail: '',
      procedure: ''
    };
    const preset = presetValues(frozenSchema, intakePart, { templateId: frozenSchema.id, history: '' });
    if (!preset.scenario && p.scenario) preset.scenario = p.scenario;
    const before = { ...part.values };
    Object.assign(part.values, preset);
    if (p.specimenLabel && !part.values.specimenName && !(part.values.scenario === 'Margin' && part.values.mgOrgan && part.values.mgDescriptor)) {
      part.values.specimenName = p.specimenLabel;
    }
    if (part.values.scenario === 'Sentinel lymph node') {
      const n = slnNumberOf(p.specimenLabel);
      if (n) {
        part.values.slnNumber = n;
        part.values.slnLabel = `SLN ${n}`;
      }
    }
    if (['Sentinel lymph node', 'Breast sentinel lymph node', 'Lymph node'].includes(part.values.scenario)
      && /metallic\s+(?:marker|clip)|marker\s+clip|\bclip\s+(?:is\s+)?identified\b/i.test(p.grossDescription || '')) {
      part.values.slnClip = true;
    }
    for (const k of Object.keys(preset)) applyLinkedDefaults(frozenSchema, part, k, before[k], preset);
    if (p.frozenDiagnosis) applyDictatedFrozenDx(part, p.frozenDiagnosis, p.finalDiagnosis || batchCase.finalDiagnosis);
    normalisePart(frozenSchema, part);
    return part;
  });

  cs.caseTitle = deriveTitle(partsSrc.map((p) => ({ label: p.assignedLabel, text: p.specimenLabel || `Part ${p.assignedLabel}`, detail: '' })));
  applyMacroToCase(cs, () => frozenSchema);
  return cs;
}
