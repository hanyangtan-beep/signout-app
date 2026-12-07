// Batch frozen-section transcript creator. Pure functions, no DOM; shared by the app and tests.
//
// Parses a continuous dictated frozen-section transcript containing multiple accessions and
// sublabels (e.g. "Specimen number 26BX30467, sublabel A." or "Specimen number 26BX30467B."),
// plus an optional bottom summary list of frozen section diagnoses and phone-report details
// (including multi-part differential diagnoses such as "(A) Carcinoma present. (B)-(C) No malignancy."),
// into grouped Case -> Parts[] records with deterministic QC flags, then builds valid signout-app
// caseState objects backed by schemas/frozen_section.json.
// Also exports a schema-vetted Vertex AI transcript parser (`buildFrozenBatchAiPrompt` /
// `parseFrozenBatchAiReply` / `vetFrozenBatchAiReply`) for messy STT dictations.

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
//   a bare accession at the start of a line: "26BX32822. Frozen section diagnosis: ..."
//   or a continuation sublabel line inheriting the active accession: "Specimen C, left upper lid margin."
const CONT_HEAD_SRC = '(?:Specimen|Sublabel|Part)\\s+[A-Z](?:\\s*[,.:-]|\\s+)(?!\\s*(?:number|no\\.?|label)\\b)';
const ENTRY_SPLIT = new RegExp(
  `(?=(?:^|\\n)\\s*(?:(?:Specimen\\s+(?:number|no\\.?)|Case(?:\\s+(?:number|no\\.?))?)\\s+${ACC_SRC}|${ACC_SRC}(?:[A-Z])?(?:\\.|\\s*,\\s*sublabel\\b|\\s*\\([A-Z]\\))|${CONT_HEAD_SRC}))`,
  'i'
);

// Header line inside one entry (handles "26BX33881. Sublabel A, ...", "26BX33881, sublabel A.", "26BX33881B.")
const ENTRY_HEAD = new RegExp(
  `^\\s*(?:(?:Specimen\\s+(?:number|no\\.?)|Case(?:\\s+(?:number|no\\.?))?)\\s+)?(${ACC_SRC})(?:([A-Z])(?=\\b|[\\s.,;:])|\\s*(?:[.,]\\s*)?sublabel\\s+([A-Z])\\b|\\s*\\(([A-Z])\\))?\\s*[.,;:-]?\\s*([\\s\\S]*)$`,
  'i'
);

// Continuation entry without repeated accession (e.g. "Specimen C, left upper lid margin.")
const CONT_HEAD = /^\s*(?:Specimen|Sublabel|Part)\s+([A-Z])\b\s*[.,;:-]?\s*([\s\S]*)$/i;

const EXPLICIT_LABEL = /^Specimen\s+label(?:\s*:\s*|\s+)([^.\n]+)\.?\s*([\s\S]*)$/i;

// Lead-in words that indicate the gross description has already begun (no implicit label before them)
const GROSS_LEAD = /^(?:Received|An?\s+(?:ellipse|piece|wedge|circular|irregular|flat|large|small)|Continued\b|Submitted\b|Consists?\b|(?:One|Two|Three|Four|Five|\d+)\s+(?:pieces?|cores?|representative|frozen))/i;

// Optional explicit frozen section diagnosis block dictated inside an entry (inline or bottom list)
const FS_DX_RE = /(?:^|[\n.]\s*)(?:Frozen\s+section\s+diagnosis|Frozen\s+diagnosis|Intraoperative\s+(?:consultation|diagnosis)|FS\s+(?:diagnosis|dx)|Frozen\s+result)\s*[:-]\s*([\s\S]+?)$/i;

// Phone-report sentence inside a frozen diagnosis block:
//   "The frozen section diagnosis was phone reported to Dr Low at 19:28 on 16/12/2026."
//   "The frozen section result was phone reported at 2000 on 16/12/2026 to Dr Tang."
//   "The frozen section report was phone reported at 1504 on 27/01/2021."
//   "The frozen section was phone reported to Dr Sum at 1237 on 17/05/2023."
const PHONE_RE = /The\s+frozen\s+section\s+(?:(?:diagnosis|result|report)\s+)?was\s+phone\s+reported(?:\s+to\s+((?:Dr\.?\s+)?[A-Za-z][A-Za-z .'-]{0,40}?)(?=\s+(?:at|on)\b|[.,;\n]|$))?(?:\s+at\s+(\d{1,2}:?\d{2}))?(?:\s+on\s+(\d{1,3}[/-]\d{1,2}[/-]\d{2,4}))?(?:\s+to\s+((?:Dr\.?\s+)?[A-Za-z][A-Za-z .'-]{0,40}?)(?=[.,;\n]|$))?\.?/i;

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

/** Clean a specimen label by removing trailing commas, colons, and redundant spaces. */
function tidyLabel(raw) {
  return String(raw || '').replace(/\s+/g, ' ').trim().replace(/[\s,:;]+$/, '');
}

/** Validate a DD/MM/YYYY-style phone-report date; returns true when plausible. */
function isPlausibleDate(d) {
  const m = /^(\d{1,3})[/-](\d{1,2})[/-](\d{2,4})$/.exec(String(d || '').trim());
  if (!m) return false;
  const day = Number(m[1]);
  const month = Number(m[2]);
  return day >= 1 && day <= 31 && month >= 1 && month <= 12;
}

/**
 * Parse a frozen-section diagnosis tail into `{ frozenDiagnosis, fsReportedTo, fsTime, fsDate, finalDiagnosis, dateWarning }`.
 */
function parseFrozenTail(tail) {
  let work = String(tail || '').trim();
  let fsReportedTo = '';
  let fsTime = '';
  let fsDate = '';
  let finalDiagnosis = '';
  let dateWarning = '';

  const fm = FINAL_DX_RE.exec(work);
  if (fm) {
    finalDiagnosis = fm[1].trim();
    work = `${work.slice(0, fm.index)} ${work.slice(fm.index + fm[0].length)}`.trim();
  }

  const pm = PHONE_RE.exec(work);
  if (pm) {
    fsReportedTo = tidyClinician(pm[1] || pm[4] || '');
    fsTime = (pm[2] || '').trim();
    const rawDate = (pm[3] || '').trim();
    if (rawDate) {
      if (isPlausibleDate(rawDate)) fsDate = rawDate;
      else dateWarning = `Check phone-report date: "${rawDate}"`;
    }
    work = `${work.slice(0, pm.index)} ${work.slice(pm.index + pm[0].length)}`.trim();
  }

  const frozenDiagnosis = work.replace(/\s+/g, ' ').replace(/^[.\s]+/, '').trim();
  return { frozenDiagnosis, fsReportedTo, fsTime, fsDate, finalDiagnosis, dateWarning };
}

/**
 * Expand a part-letter specification such as "(A)-(D), (F)-(G)", "(B)-(O)&(R)", "(P)&(Q)",
 * or "A, B and C" into an ordered, deduplicated array of uppercase letters.
 */
function expandLetterSpec(spec) {
  const letters = [];
  const s = String(spec || '').toUpperCase();
  const re = /\(?([A-Z])\)?\s*(?:(?:-|–|TO)\s*\(?([A-Z])\)?)?/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const a = m[1].charCodeAt(0);
    const b = m[2] ? m[2].charCodeAt(0) : a;
    if (b >= a && b - a < MAX_PARTS) {
      for (let c = a; c <= b; c++) letters.push(String.fromCharCode(c));
    }
  }
  return [...new Set(letters)];
}

/**
 * Split a multi-clause frozen diagnosis string into per-part segments:
 *   "(A) Carcinoma present. (B)-(O)&(R) Negative. (P)&(Q) Adipose tissue, suboptimal."
 *   -> [{ letters: ['A'], cleanDx: 'Carcinoma present.' }, { letters: ['B'..'O','R'], cleanDx: 'Negative.' }, ...]
 *   "specimens A, B and C all negative for malignancy."
 *   -> [{ letters: ['A','B','C'], cleanDx: 'negative for malignancy.' }]
 *   "No malignancy."
 *   -> [{ letters: [], cleanDx: 'No malignancy.' }]
 */
export function splitMultiPartFrozenDx(dx) {
  const s = String(dx || '').trim();
  if (!s) return [];

  // 1. Parenthesised part markers anywhere in the line: "(A) ... (B)-(D), (F) ..."
  const GROUP_SRC = '\\([A-Z]\\)(?:\\s*(?:(?:-|–|to)\\s*\\([A-Z]\\)|(?:,|&|\\band\\b)\\s*\\([A-Z]\\)))*';
  const groupRe = new RegExp(`(?:^|[.\\n;]\\s*)(${GROUP_SRC})\\s*[:,-]?\\s*`, 'gi');
  const hits = [];
  let gm;
  while ((gm = groupRe.exec(s)) !== null) {
    hits.push({
      start: gm.index,
      bodyStart: gm.index + gm[0].length,
      letters: expandLetterSpec(gm[1])
    });
  }
  if (hits.length >= 1) {
    const segs = [];
    for (let i = 0; i < hits.length; i++) {
      const end = i + 1 < hits.length ? hits[i + 1].start : s.length;
      // Preserve period if the previous match consumed it as boundary
      const body = s.slice(hits[i].bodyStart, end).replace(/^[.\s]+/, '').trim();
      if (body && hits[i].letters.length) {
        segs.push({ letters: hits[i].letters, cleanDx: body });
      }
    }
    if (segs.length) return segs;
  }

  // 2. Spoken range: "specimens A-D all negative for malignancy"
  const mr = /^(?:specimens?|parts?)?\s*\(?([A-Z])\)?\s*(?:-|–|to)\s*\(?([A-Z])\)?\s*(?:all\s+)?(?:[:,-]\s*)?([\s\S]+)$/i.exec(s);
  if (mr) {
    const letters = expandLetterSpec(`${mr[1]}-${mr[2]}`);
    if (letters.length) return [{ letters, cleanDx: mr[3].trim() }];
  }

  // 3. Spoken list: "specimens A, B and C all negative for malignancy"
  const ml = /^(?:specimens?|parts?)\s+([A-Z](?:\s*(?:,|and|&)\s*[A-Z])+)\s*(?:all\s+)?(?:[:,-]\s*)?([\s\S]+)$/i.exec(s);
  if (ml) {
    const letters = [...new Set([...ml[1].toUpperCase().matchAll(/\b([A-Z])\b/g)].map((m) => m[1]))];
    if (letters.length) return [{ letters, cleanDx: ml[2].trim() }];
  }

  // 4. Single spoken part: "specimen A: negative for malignancy"
  const m1 = /^(?:specimen|part)\s+([A-Z])\s*[:,-]?\s*([\s\S]+)$/i.exec(s);
  if (m1) {
    return [{ letters: [m1[1].toUpperCase()], cleanDx: m1[2].trim() }];
  }

  return [{ letters: [], cleanDx: s }];
}

/**
 * Split inline bulleted block keys ("- Block 1: ...") out of a dictated gross description
 * so they can populate `meta.blockKey` cleanly while keeping the prose gross in `meta.macro`.
 */
const BLOCK_BULLET_RE = /^\s*-\s*Blocks?\s+\d+(?:\s*(?:-|–|&|and|,)\s*\d+)*\s*:/i;

export function splitGrossAndBlockKey(gross) {
  const text = String(gross || '').trim();
  if (!text || !text.split('\n').some((l) => BLOCK_BULLET_RE.test(l))) {
    return { grossText: text, blockKeyText: '' };
  }
  const lines = text.split('\n');
  const firstBullet = lines.findIndex((l) => BLOCK_BULLET_RE.test(l));
  if (firstBullet < 0) return { grossText: text, blockKeyText: '' };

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
    if (BLOCK_BULLET_RE.test(trimmed)) {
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
 * Merges bottom diagnosis/phone-report summary entries (including multi-part differential lines)
 * onto matching accessions automatically.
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

  let lastAccession = '';

  for (const chunk of chunks) {
    let accession = '';
    let sublabel = '';
    let rest = '';
    const m = ENTRY_HEAD.exec(chunk);
    if (m) {
      accession = normaliseAccession(m[1]);
      sublabel = (m[2] || m[3] || m[4] || '').toUpperCase();
      rest = (m[5] || '').trim();
      lastAccession = accession;
    } else {
      const mc = CONT_HEAD.exec(chunk);
      if (mc && lastAccession) {
        accession = lastAccession;
        sublabel = mc[1].toUpperCase();
        rest = (mc[2] || '').trim();
      } else {
        unparsed.push(chunk);
        continue;
      }
    }

    // Case A: Diagnosis-only bottom summary line ("26BX32822. Frozen section diagnosis: ...")
    if (/^(?:Frozen\s+section\s+diagnosis|Frozen\s+diagnosis|Intraoperative\s+(?:consultation|diagnosis)|FS\s+(?:diagnosis|dx)|Frozen\s+result)\s*[:-]/i.test(rest)) {
      const tailRaw = rest.replace(/^(?:Frozen\s+section\s+diagnosis|Frozen\s+diagnosis|Intraoperative\s+(?:consultation|diagnosis)|FS\s+(?:diagnosis|dx)|Frozen\s+result)\s*[:-]\s*/i, '');
      const parsedTail = parseFrozenTail(tailRaw);
      const segments = splitMultiPartFrozenDx(parsedTail.frozenDiagnosis);
      summaryUpdates.push({ accession, sublabel, ...parsedTail, segments });
      continue;
    }

    // Case B: Grossing entry (with optional inline frozen diagnosis at the end)
    let specimenLabel = '';
    let gross = rest;
    const ml = EXPLICIT_LABEL.exec(rest);
    if (ml) {
      specimenLabel = tidyLabel(ml[1]);
      gross = ml[2].trim();
    } else if (!GROSS_LEAD.test(rest)) {
      const ms = /^([^.\n]+)\.\s*([\s\S]*)$/.exec(rest);
      if (ms) {
        specimenLabel = tidyLabel(ms[1]);
        gross = ms[2].trim();
      }
    }

    let frozenDiagnosis = '';
    let phoneMeta = { fsReportedTo: '', fsTime: '', fsDate: '', finalDiagnosis: '', dateWarning: '' };
    const mfs = FS_DX_RE.exec(gross);
    if (mfs) {
      const parsedTail = parseFrozenTail(mfs[1]);
      frozenDiagnosis = parsedTail.frozenDiagnosis;
      phoneMeta = parsedTail;
      gross = gross.slice(0, mfs.index).replace(/[\s.]+$/, (s) => (s.includes('.') ? '.' : '')).trim();
    }

    const blocks = extractBlockCount(gross);
    const warnings = partWarnings(gross, blocks);
    if (phoneMeta.dateWarning) warnings.push(phoneMeta.dateWarning);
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
    if (u.dateWarning) group.warnings.push(u.dateWarning);

    const segs = u.segments?.length ? u.segments : (u.frozenDiagnosis ? [{ letters: [], cleanDx: u.frozenDiagnosis }] : []);
    if (segs.some((seg) => seg.cleanDx)) group.hasFrozenDx = true;

    if (group.parts.length === 0) {
      // Diagnosis-only accession (no gross entry above it): create placeholder part(s)
      const allLetters = [...new Set(segs.flatMap((seg) => seg.letters))];
      const partLetters = allLetters.length ? allLetters : [u.sublabel || 'A'];
      for (const lbl of partLetters) {
        const seg = segs.find((s) => s.letters.includes(lbl)) || segs.find((s) => !s.letters.length) || segs[0];
        const entry = {
          accession: u.accession,
          sublabel: partLetters.length > 1 ? lbl : u.sublabel,
          assignedLabel: lbl,
          specimenLabel: '',
          grossDescription: '',
          frozenDiagnosis: seg?.cleanDx || '',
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
      // Merge each segment onto its matching part letters
      for (const seg of segs) {
        const targetLetters = seg.letters.length ? new Set(seg.letters) : (u.sublabel ? new Set([u.sublabel]) : null);
        for (const p of group.parts) {
          if (!targetLetters || targetLetters.has(p.assignedLabel)) {
            if (seg.cleanDx) p.frozenDiagnosis = seg.cleanDx;
            if (u.finalDiagnosis) p.finalDiagnosis = u.finalDiagnosis;
          }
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

/** Extract SLN ordinal number ("SLN one" -> 1, "SLN 3" -> 3, "SLN1" -> 1) when present in a specimen label. */
function slnNumberOf(label) {
  const m = /\bSLN\s*(?:#\s*)?(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.exec(label || '');
  if (!m) return '';
  const tok = m[1].toLowerCase();
  return /^\d+$/.test(tok) ? tok : String(WORD_NUM[tok] || '');
}

/**
 * Apply an explicitly dictated frozen section diagnosis onto a frozen_section part across ALL 11 scenarios.
 * SAFETY RULE: Never leave a scenario's default result (`No malignancy`, `Benign`, `Adenocarcinoma`)
 * active when the dictated frozen diagnosis does not match a structured option — instead switch to
 * `Other` (`freeResult = dx`) so positive/nuanced findings can never be silently flattened to Benign/Negative.
 */
function applyDictatedFrozenDx(part, fsDx, finalDx = '') {
  const dx = String(fsDx || '').trim();
  if (!dx) return { mapped: false, unmappedFallback: false };
  const v = part.values;
  const low = dx.toLowerCase();
  const isNeg = /\b(?:no\s+(?:evidence\s+of\s+)?malignancy|negative\s+for\s+(?:malignancy|metasta|carcinoma|tumou?r)|^negative\.?$|no\s+tumou?r\s+identified|benign)\b/i.test(low);
  const hasPosCue = /\b(?:carcinoma|adenocarcinoma|sarcoma|meningioma|glioma|glioblastoma|schwannoma|pituitary\s+adenoma|lymphoma|melanoma|dcis|in[- ]situ|metastatic|borderline|malignant|dysplasia|atypical|suspicious|pleomorphic\s+adenoma|hurthle|follicular\s+lesion|spindle\s+cell|epidermoid)\b/i.test(low);
  const pureNeg = isNeg && !hasPosCue;
  const isDef = /\bdefer(?:red)?\b/i.test(low);
  let matched = false;

  const sc = v.scenario;

  if (sc === 'Sentinel lymph node' || sc === 'Breast sentinel lymph node') {
    if (isDef) { v.slnResult = 'Deferred'; matched = true; }
    else if (/\bno\s+(?:nodal|lymph\s+node)\s+tissue\b|\bfat\s+only\b/i.test(low)) { v.slnResult = 'No nodal tissue identified'; matched = true; }
    else if (/\bisolated\s+tumou?r\s+cells?\b|\bITC\b/i.test(dx)) { v.slnResult = 'Isolated tumour cells'; matched = true; }
    else if (/\bmicrometasta/i.test(low)) { v.slnResult = 'Micrometastasis'; matched = true; }
    else if (/\bmacrometasta|\bmetastatic\b|\bpositive\b|\bcarcinoma\b/i.test(low) && !pureNeg) { v.slnResult = 'Macrometastasis'; matched = true; }
    else if (pureNeg) { v.slnResult = 'Negative'; matched = true; }
  } else if (sc === 'Lymph node') {
    if (isDef) { v.nodeResult = 'Deferred'; matched = true; }
    else if (/\bmicrometasta/i.test(low)) { v.nodeResult = 'Micrometastasis'; matched = true; }
    else if (/\bmacrometasta|\bmetastatic\b|\bpositive\b|\bcarcinoma\b/i.test(low) && !pureNeg) { v.nodeResult = 'Macrometastasis'; matched = true; }
    else if (pureNeg) { v.nodeResult = 'Negative'; matched = true; }
  } else if (sc === 'Margin') {
    const hasDcis = /\b(?:dcis|ductal\s+carcinoma\s+in[- ]?situ)\b/i.test(low);
    if (hasDcis) {
      const dm = /(\d+(?:\.\d+)?)\s*mm\b/i.exec(low);
      const dist = dm ? parseFloat(dm[1]) : null;
      if (dm) v.marginDistance = dm[1];
      if (/\b(?:new\s+margin|black\s+(?:inked\s+)?margin|margin)\s+(?:is\s+)?(?:clear|free|negative)\b|\bclear\s+of\s+(?:the\s+)?(?:new\s+)?margin\b/i.test(low) || (dist !== null && dist >= 2 && /\bfrom\b/i.test(low))) {
        v.marginResult = 'DCIS present, new margin clear';
      } else if (/\bclose\b|\bwithin\b/i.test(low) || (dist !== null && dist < 2 && /\bfrom\b/i.test(low))) {
        v.marginResult = 'DCIS close to margin';
      } else {
        v.marginResult = 'DCIS present at margin';
      }
      matched = true;
    } else if (isDef || /\batypical\b/i.test(low)) {
      v.marginResult = 'Atypical, deferred';
      matched = true;
    } else if (/\bdysplasia\b/i.test(low) && !/\binvasive\s+(?:carcinoma|malignancy|scc)\b/i.test(low)) {
      v.marginResult = 'Dysplasia only';
      if (/\bsevere\b/i.test(low)) v.dysplasiaGrade = 'Severe';
      else if (/\bhigh[- ]grade\b/i.test(low)) v.dysplasiaGrade = 'High grade';
      else if (/\bmild\b|\blow[- ]grade\b/i.test(low)) v.dysplasiaGrade = 'Mild';
      else v.dysplasiaGrade = 'Moderate';
      matched = true;
    } else if (/\bclose\b|\bwithin\b/i.test(low) && isNeg) {
      v.marginResult = 'Close';
      const dm = /(\d+(?:\.\d+)?)\s*mm\b/i.exec(low);
      if (dm) v.marginDistance = dm[1];
      matched = true;
    } else if (/\b(?:positive|involved|present\s+at|carcinoma\s+present|carcinoma\s+at|basal\s+cell\s+carcinoma|squamous\s+cell\s+carcinoma|adenocarcinoma)\b/i.test(low) && !pureNeg) {
      v.marginResult = 'Positive';
      if (/\bbasal\s+cell\b|\bbcc\b/i.test(low)) v.tumourType = 'basal cell carcinoma';
      else if (/\bsquamous\s+cell\b|\bscc\b/i.test(low)) v.tumourType = 'squamous cell carcinoma';
      else if (/\badenocarcinoma\b/i.test(low)) v.tumourType = 'adenocarcinoma';
      matched = true;
    } else if (pureNeg) {
      v.marginResult = 'Negative';
      matched = true;
    }
  } else if (sc === 'Lung wedge / nodule') {
    if (isDef) { v.lungResult = 'Deferred'; matched = true; }
    else if (pureNeg) { v.lungResult = 'Benign, no tumour identified'; matched = true; }
    else if (/\blepidic\b|\badenocarcinoma\s+in[- ]?situ\b|\bais\b/i.test(low)) { v.lungResult = 'Adenocarcinoma, lepidic-predominant or in situ (extent deferred)'; matched = true; }
    else if (/\bsquamous\s+cell\s+carcinoma\b/i.test(low)) { v.lungResult = 'Squamous cell carcinoma'; matched = true; }
    else if (/\bnon[- ]small\s+cell\b|\bnsclc\b/i.test(low)) { v.lungResult = 'Non-small cell carcinoma, not further classifiable on frozen'; matched = true; }
    else if (/\bsmall\s+cell\s+carcinoma\b/i.test(low)) { v.lungResult = 'Small cell carcinoma'; matched = true; }
    else if (/\bcarcinoid\b/i.test(low)) { v.lungResult = 'Carcinoid tumour'; matched = true; }
    else if (/\bmetastatic\b/i.test(low)) { v.lungResult = 'Metastatic carcinoma'; matched = true; }
    else if (/\bnecrotis\w*\s+granuloma/i.test(low)) { v.lungResult = 'Necrotising granulomatous inflammation'; matched = true; }
    else if (/\bgranuloma/i.test(low)) { v.lungResult = 'Non-necrotising granulomatous inflammation'; matched = true; }
    else if (/\borganis\w*\s+pneumonia\b/i.test(low)) { v.lungResult = 'Organising pneumonia'; matched = true; }
    else if (/\badenocarcinoma\b/i.test(low)) { v.lungResult = 'Adenocarcinoma'; matched = true; }
  } else if (sc === 'Pancreatic / bile duct margin') {
    if (isDef || /\batypical\b/i.test(low)) { v.pdResult = 'Atypical, deferred'; matched = true; }
    else if (/\bdenuded\b/i.test(low)) { v.pdResult = 'Denuded epithelium (cannot assess)'; matched = true; }
    else if (/\bno\s+(?:ductal\s+)?epithelium\b/i.test(low)) { v.pdResult = 'No epithelium identified'; matched = true; }
    else if (/\bhigh[- ]grade\s+dysplasia\b|\bpanin[- ]?3\b|\bbilin[- ]?3\b/i.test(low)) { v.pdResult = 'High-grade dysplasia only'; matched = true; }
    else if (/\blow[- ]grade\s+dysplasia\b/i.test(low)) { v.pdResult = 'Low-grade dysplasia only'; matched = true; }
    else if (/\bclose\b|\bwithin\b/i.test(low) && /\bcarcinoma\b/i.test(low)) { v.pdResult = 'Carcinoma close to margin'; matched = true; }
    else if (/\bcarcinoma\b|\badenocarcinoma\b|\bpositive\b|\binvolved\b/i.test(low) && !pureNeg) { v.pdResult = 'Carcinoma present at margin'; matched = true; }
    else if (pureNeg) { v.pdResult = 'Negative'; matched = true; }
  } else if (sc === 'CNS / pituitary') {
    if (isDef) { v.cnsResult = 'Deferred'; matched = true; }
    else if (/\binadequate\b/i.test(low)) { v.cnsResult = 'Inadequate for diagnosis'; matched = true; }
    else if (/\bmeningioma\b/i.test(low)) { v.cnsResult = 'Meningioma'; matched = true; }
    else if (/\bpituitary\s+adenoma\b/i.test(low)) { v.cnsResult = 'Pituitary adenoma'; matched = true; }
    else if (/\bglioblastoma\b|\bhigh[- ]grade\s+glioma\b|\bgbm\b/i.test(low)) { v.cnsResult = 'High-grade glioma'; matched = true; }
    else if (/\blow[- ]grade\s+glia/i.test(low)) { v.cnsResult = 'Low-grade glial neoplasm'; matched = true; }
    else if (/\bglia\w*\s+neoplasm\b|\bglioma\b/i.test(low)) { v.cnsResult = 'Glial neoplasm, grade deferred'; matched = true; }
    else if (/\bschwannoma\b/i.test(low)) { v.cnsResult = 'Schwannoma'; matched = true; }
    else if (/\bepidermoid\s+cyst\b/i.test(low)) { v.cnsResult = 'Epidermoid cyst'; matched = true; }
    else if (/\binfarct/i.test(low)) { v.cnsResult = 'Infarcted tissue with adjacent brain'; matched = true; }
    else if (/\bmetastatic\b/i.test(low)) { v.cnsResult = 'Metastatic carcinoma'; matched = true; }
    else if (/\blymphoma\b|\blymphoid\b/i.test(low)) { v.cnsResult = 'Lymphoid infiltrate, favour lymphoma'; matched = true; }
    else if (/\bnecrotic\s+tissue\s+only\b/i.test(low)) { v.cnsResult = 'Necrotic tissue only, non-diagnostic'; matched = true; }
    else if (/\breactive\s+gliosis\b/i.test(low)) { v.cnsResult = 'Reactive gliosis, no tumour'; matched = true; }
    else if (pureNeg) { v.cnsResult = 'No malignancy'; matched = true; }
    else { v.cnsResult = 'Other'; v.cnsOther = dx; matched = true; }
  } else if (sc === 'Ovarian / adnexal mass') {
    if (isDef) { v.ovaryResult = 'Deferred'; matched = true; }
    else if (/\bat\s+least\s+borderline\b|invasion\s+cannot\s+be\s+excluded/i.test(low)) { v.ovaryResult = 'Borderline, at least (invasion cannot be excluded)'; matched = true; }
    else if (/\bborderline\b/i.test(low) && !/\bno\s+borderline\b/i.test(low)) { v.ovaryResult = 'Borderline'; matched = true; }
    else if (/\bmetastatic\b/i.test(low)) { v.ovaryResult = 'Malignant, favour metastatic'; matched = true; }
    else if (/\bcarcinoma\b|\badenocarcinoma\b|\bmalignant\b|\bsarcoma\b/i.test(low) && !pureNeg) {
      v.ovaryResult = 'Malignant';
      v.tumourType = dx;
      matched = true;
    } else if (pureNeg || /\bno\s+borderline\s+component\s+or\s+malignancy\b/i.test(low)) {
      v.ovaryResult = 'Benign';
      matched = true;
    }
  } else if (sc === 'Peritoneum / omentum') {
    if (isDef) { v.peritResult = 'Deferred'; matched = true; }
    else if (/\batypical\b/i.test(low)) { v.peritResult = 'Atypical cells present'; matched = true; }
    else if (/\bsuspicious\b/i.test(low)) { v.peritResult = 'Suspicious cells present'; matched = true; }
    else if (/\badenocarcinoma\b/i.test(low) && !pureNeg) { v.peritResult = 'Metastatic adenocarcinoma'; matched = true; }
    else if (/\bcarcinoma\b|\bmetastatic\b|\bmalignant\b/i.test(low) && !pureNeg) { v.peritResult = 'Metastatic carcinoma'; matched = true; }
    else if (pureNeg) { v.peritResult = 'Negative'; matched = true; }
  } else if (sc === 'Parathyroid') {
    if (/\bnormocellular\b/i.test(low)) { v.parathyroidResult = 'Parathyroid, normocellular'; matched = true; }
    else if (/\bhypercellular\b|\bparathyroid\b/i.test(low)) { v.parathyroidResult = 'Parathyroid, hypercellular'; matched = true; }
    else if (/\bthyroid\b/i.test(low)) { v.parathyroidResult = 'Thyroid tissue'; matched = true; }
    else if (/\blymph\s+node\b/i.test(low)) { v.parathyroidResult = 'Lymph node'; matched = true; }
    else if (/\badipose\b|\bfat\b/i.test(low)) { v.parathyroidResult = 'Adipose tissue'; matched = true; }
    else if (/\bthym/i.test(low)) { v.parathyroidResult = 'Thymic tissue'; matched = true; }
  } else if (sc === 'Nodule / mass') {
    if (isDef) { v.noduleResult = 'Deferred'; matched = true; }
    else if (/\binadequate\b/i.test(low)) { v.noduleResult = 'Inadequate for diagnosis'; matched = true; }
    else if (/\batypical\b/i.test(low)) { v.noduleResult = 'Atypical cells present'; matched = true; }
    else if (/\bsuspicious\b/i.test(low)) { v.noduleResult = 'Suspicious cells present'; matched = true; }
    else if (/\bcarcinoma\b|\badenocarcinoma\b|\bsarcoma\b|\bmalignant\b|\bmelanoma\b|\blymphoma\b|\bmetastatic\b/i.test(low) && !pureNeg) {
      v.noduleResult = 'Malignant';
      v.tumourType = dx;
      matched = true;
    } else if (pureNeg) {
      v.noduleResult = 'Benign';
      matched = true;
    }
  } else if (sc === 'Other') {
    v.freeResult = dx;
    matched = true;
  }

  // SAFETY FALLBACK: Never leave a scenario default (e.g. Benign / No malignancy / Adenocarcinoma)
  // active when a dictated frozen diagnosis could not be mapped cleanly to a structured option.
  let unmappedFallback = false;
  if (!matched) {
    v.scenario = 'Other';
    v.freeResult = dx;
    unmappedFallback = true;
  }

  // Optional final diagnosis: if it differs from a simple concordant negative, store it in paraffinDx
  const fin = String(finalDx || '').trim();
  if (fin) {
    const finNeg = /\b(?:no\s+(?:evidence\s+of\s+)?malignancy|negative\s+for\s+(?:malignancy|metasta|carcinoma|tumou?r)|benign)\b/i.test(fin);
    if (pureNeg && finNeg) {
      v.correlation = 'Concordant';
    } else if (isDef) {
      v.correlation = 'Deferred';
      v.paraffinDx = fin;
    } else if (fin.toLowerCase().replace(/\.$/, '') !== dx.toLowerCase().replace(/\.$/, '')) {
      v.paraffinDx = fin;
    }
  }

  return { mapped: matched, unmappedFallback };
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
    const lbl = tidyLabel(p.specimenLabel) || `Part ${p.assignedLabel}`;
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
    const cleanLbl = tidyLabel(p.specimenLabel);
    const part = {
      ...createPart(frozenSchema, idx),
      label: p.assignedLabel || LETTERS[idx] || String(idx + 1),
      templateId: frozenSchema.id,
      lis: cleanLbl
    };
    const intakePart = {
      label: part.label,
      text: cleanLbl,
      raw: cleanLbl,
      site: '',
      detail: '',
      procedure: ''
    };
    const preset = presetValues(frozenSchema, intakePart, { templateId: frozenSchema.id, history: '' });
    if (!preset.scenario && p.scenario) preset.scenario = p.scenario;
    const before = { ...part.values };
    Object.assign(part.values, preset);
    const isHouseHead = /^[A-Z][A-Z /()-]{1,30},\s*\S/.test(cleanLbl);
    if (cleanLbl && (isHouseHead || p.aiFormatted || (!part.values.specimenName && !(part.values.scenario === 'Margin' && part.values.mgOrgan && part.values.mgDescriptor)))) {
      part.values.specimenName = cleanLbl;
    }
    if (part.values.scenario === 'Sentinel lymph node') {
      const n = slnNumberOf(cleanLbl);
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

    if (p.frozenDiagnosis) {
      applyDictatedFrozenDx(part, p.frozenDiagnosis, p.finalDiagnosis || batchCase.finalDiagnosis);
      normalisePart(frozenSchema, part);
    } else {
      if (part.values.scenario === 'Lung wedge / nodule') {
        // Safety default for undictated lung wedges in batch mode: never pre-stamp Adenocarcinoma
        part.values.lungResult = 'Deferred';
      }
      normalisePart(frozenSchema, part);
      part.intakeFill = JSON.parse(JSON.stringify(part.values));
    }
    return part;
  });

  cs.caseTitle = deriveTitle(partsSrc.map((p) => ({ label: p.assignedLabel, text: tidyLabel(p.specimenLabel) || `Part ${p.assignedLabel}`, detail: '' })));
  applyMacroToCase(cs, () => frozenSchema);
  return cs;
}

// ---------- Vertex AI assisted batch transcript parser (Wave 3A) ----------

export const FROZEN_BATCH_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    cases: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          accession: { type: 'STRING' },
          fsReportedTo: { type: 'STRING' },
          fsTime: { type: 'STRING' },
          fsDate: { type: 'STRING' },
          finalDiagnosis: { type: 'STRING' },
          parts: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                sublabel: { type: 'STRING' },
                specimenLabel: { type: 'STRING' },
                grossDescription: { type: 'STRING' },
                frozenDiagnosis: { type: 'STRING' },
                finalDiagnosis: { type: 'STRING' }
              },
              required: ['sublabel', 'specimenLabel', 'grossDescription']
            }
          }
        },
        required: ['accession', 'parts']
      }
    },
    notes: {
      type: 'ARRAY',
      items: { type: 'STRING' }
    }
  },
  required: ['cases']
};

/** Build a structured-JSON Vertex AI prompt to parse messy multi-case frozen section transcripts and polish specimen labels and gross descriptions into house style. */
export function buildFrozenBatchAiPrompt(raw) {
  const text = String(raw || '').trim();
  if (!text) return { error: 'Paste a dictated frozen section transcript first.' };
  const system = [
    'You are a histopathology transcription normaliser for a Hong Kong hospital sign-out app (British English: tumour, haemorrhagic, cauterised, oesophageal, discolouration, tan-coloured, greyish, labelled).',
    'Split the dictated frozen-section transcript into grouped cases by accession number (e.g. 26BX33881), with one entry per sublabel/part (A, B, C...).',
    '',
    'Rules:',
    '1. Continuation parts without a repeated accession number (e.g. "Specimen B, lateral skin.", "Specimen C, left upper lid margin.", "Sublabel D, ...") belong to the IMMEDIATELY PRECEDING accession number. Group every continuation part under that accession with its exact part letter.',
    '2. Format every `specimenLabel` into concise Hong Kong histopathology house head-line style: `ORGAN, site/detail` (UPPERCASE organ followed by comma and lowercase anatomical site/margin/procedure). Strip dictation prefixes like "Sublabel A,", "Specimen label", or "Specimen C,". Do NOT include "(A)" or ", frozen section" in `specimenLabel` (the app adds part letters and ", frozen section" automatically). Examples:',
    '   - "Sublabel A, left cheek skin" -> "SKIN, left cheek skin"',
    '   - "Specimen label left lower lid margin" -> "EYELID, left lower lid margin"',
    '   - "Specimen D, left lower lid conjunctiva" -> "EYELID, left lower lid conjunctiva"',
    '   - "Specimen C, left orbital septum" -> "ORBITAL SEPTUM, left"',
    '   - "Specimen E, left lower lid OOM" -> "EYELID, left lower lid orbicularis oculi muscle"',
    '   - "Specimen label pancreatic margin" -> "PANCREAS, pancreatic margin"',
    '   - "Specimen label lung left upper lobe apical trisegmentectomy" -> "LUNG, left upper lobe, apical trisegmentectomy"',
    '3. Merge any bottom summary list of frozen section diagnoses and phone-report details onto the matching accession and exact part letters (including mixed per-part diagnoses such as "(A) Carcinoma present. (B)-(C) No malignancy.").',
    '4. Format every `grossDescription` into concise Hong Kong histopathology house style:',
    '   - Open with formal passive receipt phrasing: "Received in a fresh state is [a piece of ... / an ellipse of skin / a strip of tan-coloured tissue / a wedge of lung tissue] measuring [L] x [W] x [D] cm." (or "Received in a fresh state are [two/three/multiple] pieces of ... measuring ... and ..."). Preserve area-plus-thickness ("measuring 2 x 0.4 cm in area and up to 0.3 cm thick") and clock-face measurements when dictated.',
    '   - Standardise dimensions to " x " (e.g. "1.3 x 0.4 x 0.5 cm", no "by" or redundant "cm x").',
    '   - Smooth orientation, inking, node-stripping, clip, and smear sentences into crisp prose (e.g. "A stitch marks the tumour side. The stitch side is inked blue and the non-stitch side is inked black.", "The fatty tissue is stripped off.", "A metallic marker clip is identified within.", "Smears are taken.").',
    '   - When block count/handling IS dictated, close with house-style wording using Arabic numerals: e.g. "Serially sectioned in a bread-loaf fashion and all embedded in 1 frozen block, and subsequently converted to paraffin block." / "Bisected and all embedded in 2 frozen blocks, and subsequently converted to paraffin blocks." / "All embedded in 1 frozen block, and subsequently converted to paraffin block." Only include "and subsequently converted to paraffin block(s)" when paraffin conversion was dictated (keep "kept frozen" or "in 1 block" if dictated that way).',
    '   - When block contents are dictated (e.g. "Block one: one bisected lymph node. Block two: fatty tissue." or "block one, frozen block; block two, paraffin block"), put them at the end of `grossDescription` on separate bullet lines starting with "- Block 1: ...", "- Block 2: ...", or "- Blocks 1-2: ..." so the app can split them into the Block key automatically.',
    '   - Do NOT prepend "(A)" or "(B)" to `grossDescription` (the app adds part letters automatically).',
    '5. Preserve all clinical facts, dimensions, inking, orientation, and block keys faithfully; fix obvious speech-to-text typos ONLY when unambiguous (e.g. "representative plot" -> "representative block", "BRIAN" -> "BRAIN", "Continued fresh" -> "Received in a fresh state") and note any fix in `notes`.',
    '6. NEVER invent a frozen diagnosis, block count, dimension, conversion, or clinician name that was not dictated — leave omitted fields as empty strings "" and omit undictated sentences so QC checks still catch missing items.',
    '7. Never include patient names or HKID numbers.'
  ].join('\n');
  return {
    system,
    prompt: `Parse the following dictated frozen section transcript into grouped cases and parts, formatting each specimenLabel into ORGAN, site house style and each grossDescription into house style:\n\n${text}`
  };
}

/** Parse the JSON string returned by Vertex AI for batch frozen section parsing. */
export function parseFrozenBatchAiReply(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  if (!raw) return { readable: false, cases: [], notes: [] };
  try {
    const obj = JSON.parse(raw);
    if (!obj || !Array.isArray(obj.cases)) return { readable: false, cases: [], notes: [] };
    return { readable: true, cases: obj.cases, notes: Array.isArray(obj.notes) ? obj.notes : [] };
  } catch {
    return { readable: false, cases: [], notes: [] };
  }
}

/**
 * Vet and normalise an AI-parsed batch reply into the exact `{ entries, cases, unparsed, warnings }`
 * structure used by the Batch Frozen UI and `buildFrozenBatchCase`, applying deterministic QC checks.
 */
export function vetFrozenBatchAiReply(parsed) {
  const entries = [];
  const cases = [];
  const globalWarnings = (parsed?.notes || []).map((n) => String(n || '').trim()).filter(Boolean);

  for (const rawCase of parsed?.cases || []) {
    const accession = normaliseAccession(rawCase?.accession || '');
    if (!accession) continue;
    const rawParts = Array.isArray(rawCase.parts) && rawCase.parts.length ? rawCase.parts.slice(0, MAX_PARTS) : [];
    if (!rawParts.length) continue;

    const multi = rawParts.length > 1;
    const caseWarnings = [];
    const rawDate = String(rawCase.fsDate || '').trim();
    const fsDate = rawDate && isPlausibleDate(rawDate) ? rawDate : '';
    if (rawDate && !fsDate) caseWarnings.push(`Check phone-report date: "${rawDate}"`);

    const parts = rawParts.map((rp, idx) => {
      const sub = String(rp?.sublabel || '').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 1);
      const assignedLabel = sub || (multi ? (LETTERS[idx] || String(idx + 1)) : 'A');
      const specimenLabel = tidyLabel(rp?.specimenLabel || '');
      const grossDescription = String(rp?.grossDescription || '').trim().replace(/^\([A-Z]\)\s*/, '');
      const frozenDiagnosis = String(rp?.frozenDiagnosis || '').trim();
      const finalDiagnosis = String(rp?.finalDiagnosis || rawCase.finalDiagnosis || '').trim();
      const blocks = extractBlockCount(grossDescription);
      const warnings = partWarnings(grossDescription, blocks);
      warnings.push(...phiWarnings({ [accession]: `${specimenLabel}\n${grossDescription}\n${frozenDiagnosis}` }));
      const scenario = frozenScenario(`${specimenLabel} ${grossDescription}`) || (/\bmargin\b/i.test(`${specimenLabel} ${grossDescription}`) ? 'Margin' : '');

      const entry = {
        accession,
        sublabel: sub,
        assignedLabel,
        specimenLabel,
        grossDescription,
        frozenDiagnosis,
        finalDiagnosis,
        blocks,
        scenario,
        warnings,
        aiFormatted: true
      };
      entries.push(entry);
      return entry;
    });

    if (parts.every((p) => !p.grossDescription)) {
      caseWarnings.push('No gross description dictated (diagnosis-only entry)');
    }
    for (const p of parts) {
      for (const w of p.warnings) caseWarnings.push(multi ? `(${p.assignedLabel}) ${w}` : w);
    }

    cases.push({
      accession,
      parts,
      warnings: [...new Set(caseWarnings)],
      hasFrozenDx: parts.some((p) => !!p.frozenDiagnosis),
      fsReportedTo: tidyClinician(rawCase.fsReportedTo || ''),
      fsTime: String(rawCase.fsTime || '').trim(),
      fsDate,
      finalDiagnosis: String(rawCase.finalDiagnosis || '').trim()
    });
  }

  return { entries, cases, unparsed: [], warnings: globalWarnings };
}
