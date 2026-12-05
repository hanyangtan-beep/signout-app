// Tier 2 Local-Only Teaching Transfer Airlock (`han-teaching-export/v1`,
// docs/specs/han-bridge-v2.md §2.2 & §4.5).
//
// Keeps accession, age, sex, site, concise diagnosis, and user-authored exam pearls for the
// private local PathExam bank on the user's own Mac/LaCie BD, while strictly excluding patient
// names, HKIDs, DOBs, phone numbers, clinical report prose, and CLINICAL & IMAGING NOTES.

import { normaliseAccession, phiWarnings } from './docformat.js';

export const TEACHING_EXPORT_SCHEMA = 'han-teaching-export/v1';

const MAX_FILENAME_LENGTH = 120;

function normaliseSexToken(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'f' || s === 'female' || s === 'woman' || s === 'lady' || s === 'girl') return 'F';
  if (s === 'm' || s === 'male' || s === 'man' || s === 'gentleman' || s === 'boy') return 'M';
  return '';
}

function validAge(raw, minAge = 1) {
  const n = Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n) || n < minAge || n > 120) return '';
  return String(n);
}

/**
 * Extract `{ age, sex }` from common clinical history prefixes (`F42`, `42F`, `42/F`,
 * `42-year-old female`, `M68`, `68 yo male`, etc.). Returns `{ age: '', sex: '' }` if
 * not safely parseable, guarding against TNM tokens (`M0`/`M1`), fibrosis scores (`F4`),
 * and PET tracers (`18F-FDG`).
 */
export function parseStemAgeSex(clinicalText) {
  const text = String(clinicalText ?? '').trim();
  if (!text) return { age: '', sex: '' };

  // 1. Explicit age unit + sex anywhere in the stem ("42-year-old female", "68 yo male", "68yo M").
  const unitFirst = /\b(\d{1,3})\s*(?:-?\s*(?:year|yr)s?[\s-]*old|y\/?o\.?|y\.o\.|yrs?)\s*(?:,?\s*)?(female|male|woman|man|lady|gentleman|girl|boy|f|m)\b/i.exec(text);
  if (unitFirst) {
    const age = validAge(unitFirst[1], 1);
    const sex = normaliseSexToken(unitFirst[2]);
    if (age && sex) return { age, sex };
  }

  // 2. Sex word + explicit age unit ("Female 42yo", "Male, 68 years old").
  const sexWordUnit = /\b(female|male|woman|man)\s*[,/]?\s*(\d{1,3})\s*(?:-?\s*(?:year|yr)s?[\s-]*old|y\/?o\.?|y\.o\.|yrs?)\b/i.exec(text);
  if (sexWordUnit) {
    const age = validAge(sexWordUnit[2], 1);
    const sex = normaliseSexToken(sexWordUnit[1]);
    if (age && sex) return { age, sex };
  }

  // 3. Sex word + comma/slash + age at prefix ("Female, 42", "Male/68").
  const sexWordPrefix = /^(?:(?:clinical\s+history|history|hx|patient)\s*:\s*)?(female|male)\s*[,/]\s*(\d{1,3})(?=\s*(?:[,.;:\s]|$))(?!\s*(?:cm|mm|mg|ml|kg|g|wk|mo|d)\b)/i.exec(text);
  if (sexWordPrefix) {
    const age = validAge(sexWordPrefix[2], 1);
    const sex = normaliseSexToken(sexWordPrefix[1]);
    if (age && sex) return { age, sex };
  }

  // 4. Compact sex-first prefix ("F42", "M68", "F/42", "F 42", "M-68").
  // Require age >= 10 when there is no `/` separator so fibrosis ("F4") and TNM ("M0"/"M1") do not match.
  const sexFirst = /^(?:(?:clinical\s+history|history|hx)\s*:\s*)?([FM])(\s*[/-]\s*|\s*)(\d{1,3})(?=\s*(?:[,.;:/\s]|$))(?!\s*-?\s*fdg\b)(?!\s*(?:cm|mm|mg|ml|kg|g)\b)/i.exec(text);
  if (sexFirst) {
    const hasSlash = sexFirst[2].includes('/');
    const age = validAge(sexFirst[3], hasSlash ? 1 : 10);
    const sex = normaliseSexToken(sexFirst[1]);
    if (age && sex) return { age, sex };
  }

  // 5. Compact age-first prefix ("42F", "54/F", "68 M", "42-F", "42y/F").
  // Require age >= 10 without `/` or `y` so durations like "2M history" (2 months) do not match.
  const ageFirst = /^(?:(?:clinical\s+history|history|hx)\s*:\s*)?(\d{1,3})\s*(y(?:rs?)?)?\s*([/\-\s])?\s*([FM])(?=\s*(?:[,.;:\s]|$))(?!\s*-?\s*fdg\b)(?!\s*[-/]?\d)/i.exec(text);
  if (ageFirst) {
    const hasExplicitMarker = Boolean(ageFirst[2] || (ageFirst[3] && ageFirst[3].includes('/')));
    const age = validAge(ageFirst[1], hasExplicitMarker ? 1 : 10);
    const sex = normaliseSexToken(ageFirst[4]);
    if (age && sex) return { age, sex };
  }

  return { age: '', sex: '' };
}

function stripPartPrefix(line) {
  return String(line ?? '').replace(/^\([A-Z]\)\s*/, '').trim();
}

function collapseWhitespace(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

function findPartBlock(text, label) {
  const raw = String(text ?? '').trim();
  if (!raw) return '';

  const blocks = [];
  let current = null;
  for (const line of raw.split(/\r?\n/)) {
    if (/^SUMMARY\s*:/i.test(line.trim())) break;
    const m = /^\(([A-Z])\)(?:\s+|$)/.exec(line);
    if (m) {
      if (current) blocks.push(current);
      current = { label: m[1], lines: [line] };
    } else if (current) {
      current.lines.push(line);
    } else {
      if (!blocks.length) blocks.push({ label: '', lines: [] });
      blocks[0].lines.push(line);
    }
  }
  if (current) blocks.push(current);

  if (label) {
    const exact = blocks.find((b) => b.label === label);
    if (exact) return exact.lines.join('\n').trim();
  }
  return (blocks[0]?.lines || []).join('\n').trim();
}

function extractSpecimenForPart(specimensText, label) {
  const raw = String(specimensText ?? '').trim();
  if (!raw) return '';
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (label) {
    const re = new RegExp(`^\\(${label}\\)\\s*`);
    const found = lines.find((l) => re.test(l));
    if (found) return found.replace(re, '').trim();
  }
  return stripPartPrefix(lines[0] || '');
}

function cleanDiagnosisClause(text) {
  return collapseWhitespace(text)
    .replace(/[;,]\s*see synoptic report\b.*$/i, '')
    .replace(/[.]+$/, '')
    .trim();
}

/**
 * Extract concise `site` and `diagnosis` for one part from generated `out.diagnosis` /
 * `out.specimens` headers only. Never reads microscopic prose, macroscopic prose, comments,
 * block keys, or `meta.imaging`.
 */
export function extractSiteAndDiagnosis(part, out) {
  const label = String(part?.label ?? '').trim();
  const block = findPartBlock(out?.diagnosis, label);
  const specimenFallback =
    extractSpecimenForPart(out?.specimens, label) ||
    String(part?.values?.specimenName || part?.values?.site || '').trim();

  if (!block) {
    return { site: collapseWhitespace(specimenFallback), diagnosis: '' };
  }

  const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const firstLine = stripPartPrefix(lines[0] || '');

  // Multi-line synoptic diagnosis: line 0 is specimen/site header, subsequent `- ` line(s) hold primary diagnosis.
  if (lines.length > 1 && lines.slice(1).some((l) => l.startsWith('- '))) {
    const bulletLines = [];
    let started = false;
    for (let i = 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.startsWith('- ')) {
        if (started) break;
        started = true;
        bulletLines.push(line.slice(2).trim());
      } else if (started) {
        bulletLines.push(line);
      }
    }
    return {
      site: collapseWhitespace(firstLine || specimenFallback).replace(/[:;.-]+$/, '').trim(),
      diagnosis: cleanDiagnosisClause(bulletLines.join(' '))
    };
  }

  // Single-line diagnosis: `ORGAN, site, procedure - DIAGNOSIS`.
  const sep = /\s+[-–—]\s+/.exec(firstLine);
  if (sep) {
    const header = firstLine.slice(0, sep.index).trim();
    const dx = firstLine.slice(sep.index + sep[0].length).trim();
    return {
      site: collapseWhitespace(header || specimenFallback),
      diagnosis: cleanDiagnosisClause(dx)
    };
  }

  // Fallback: single line with colon header (`SITE: DIAGNOSIS`) or bare diagnosis line.
  const colonIdx = firstLine.indexOf(': ');
  if (colonIdx > 0) {
    const header = firstLine.slice(0, colonIdx).trim();
    const dx = firstLine.slice(colonIdx + 2).trim();
    return {
      site: collapseWhitespace(header || specimenFallback),
      diagnosis: cleanDiagnosisClause(dx)
    };
  }

  return {
    site: collapseWhitespace(specimenFallback),
    diagnosis: cleanDiagnosisClause(firstLine)
  };
}

function stripControlChars(str) {
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    out += (code < 32 || code === 127) ? ' ' : str[i];
  }
  return out;
}

function sanitiseFileName(raw, maxLen = MAX_FILENAME_LENGTH) {
  const cleaned = stripControlChars(String(raw ?? ''))
    .replace(/[/\\:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .trim();
  if (cleaned.length <= maxLen) return cleaned.replace(/[. ]+$/, '');
  return cleaned.slice(0, maxLen).replace(/[. ]+$/, '');
}

function normaliseDdxList(rawDdx) {
  if (Array.isArray(rawDdx)) {
    return rawDdx.map((item) => String(item ?? '').trim()).filter(Boolean);
  }
  if (typeof rawDdx === 'string') {
    return rawDdx.split(/[\n,;]+/).map((item) => item.trim()).filter(Boolean);
  }
  return [];
}

/**
 * Build a Tier 2 `han-teaching-export/v1` JSON payload for local PathExam transfer.
 * Strictly excludes clinical report prose and `meta.imaging`.
 */
export function buildTeachingExportBundle({
  caseState,
  out,
  partIndex = 0,
  wishlistEntityID = '',
  age = '',
  sex = '',
  site = '',
  diagnosis = '',
  pearl = {},
  includeLabelImageLocally = false,
  includeMacroImageLocally = false,
  now = new Date()
} = {}) {
  const dateObj = now instanceof Date ? now : new Date(now);
  const createdAt = Number.isNaN(dateObj.getTime()) ? new Date().toISOString() : dateObj.toISOString();

  const accession = normaliseAccession(caseState?.meta?.accession);
  const parsed = parseStemAgeSex(caseState?.meta?.clinical || '');

  const finalAge = String(age ?? '').trim() || parsed.age;
  const rawSex = String(sex ?? '').trim();
  const finalSex = (normaliseSexToken(rawSex) || rawSex) || parsed.sex;

  const parts = Array.isArray(caseState?.parts) ? caseState.parts : [];
  const safeIndex = Number.isInteger(partIndex) && partIndex >= 0 && partIndex < parts.length ? partIndex : 0;
  const part = parts[safeIndex] || null;
  const extracted = extractSiteAndDiagnosis(part, out);

  const finalSite = String(site ?? '').trim() || extracted.site;
  const finalDiagnosis = String(diagnosis ?? '').trim() || extracted.diagnosis;

  const sexAge = `${finalSex}${finalAge}`;
  const suggestedFileName = sanitiseFileName(
    [accession, sexAge, finalSite, finalDiagnosis].filter(Boolean).join(' '),
    MAX_FILENAME_LENGTH
  );

  const safePearl = pearl && typeof pearl === 'object' ? pearl : {};

  return {
    schema: TEACHING_EXPORT_SCHEMA,
    createdAt,
    wishlistEntityID: String(wishlistEntityID ?? '').trim(),
    accession,
    age: finalAge,
    sex: finalSex,
    site: finalSite,
    diagnosis: finalDiagnosis,
    suggestedFileName,
    crops: [],
    annotations: [],
    structuredNoteDraft: {
      histology: String(safePearl.histology ?? '').trim(),
      ihcMolecular: String(safePearl.ihcMolecular ?? '').trim(),
      ddx: normaliseDdxList(safePearl.ddx),
      examPearl: String(safePearl.examPearl ?? '').trim()
    },
    transferChecks: {
      destination: 'local_pathexam_only',
      patientNameExcluded: true,
      hkidAndDobExcluded: true,
      clinicalReportProseExcluded: true,
      includeLabelImageLocally: Boolean(includeLabelImageLocally),
      includeMacroImageLocally: Boolean(includeMacroImageLocally)
    }
  };
}

/**
 * Validate a `han-teaching-export/v1` bundle before sending across Han Bridge.
 * Runs `phiWarnings()` across every text field to block patient names, HKIDs, DOBs,
 * and phone numbers while permitting Tier 2 `accession`, `age`, `sex`, and `site`.
 */
export function validateTeachingExportBundle(bundle) {
  const errors = [];
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
    return { ok: false, errors: ['Teaching export bundle is missing or malformed.'] };
  }

  if (bundle.schema !== TEACHING_EXPORT_SCHEMA) {
    errors.push(`Bundle schema must be ${TEACHING_EXPORT_SCHEMA}.`);
  }

  const checks = bundle.transferChecks || {};
  if (checks.destination !== 'local_pathexam_only') {
    errors.push('Transfer destination must be local_pathexam_only.');
  }
  if (checks.clinicalReportProseExcluded !== true) {
    errors.push('Clinical report prose must be excluded from teaching exports.');
  }
  if (checks.patientNameExcluded !== true) {
    errors.push('Patient names must be excluded from teaching exports.');
  }
  if (checks.hkidAndDobExcluded !== true) {
    errors.push('HKID and date of birth must be excluded from teaching exports.');
  }

  if (!String(bundle.diagnosis ?? '').trim()) {
    errors.push('Diagnosis must not be empty.');
  }

  const draft = bundle.structuredNoteDraft || {};
  const ddxText = Array.isArray(draft.ddx) ? draft.ddx.join('; ') : String(draft.ddx ?? '');

  const warnings = phiWarnings({
    site: String(bundle.site ?? ''),
    diagnosis: String(bundle.diagnosis ?? ''),
    suggestedFileName: String(bundle.suggestedFileName ?? ''),
    age: String(bundle.age ?? ''),
    sex: String(bundle.sex ?? ''),
    wishlistEntityID: String(bundle.wishlistEntityID ?? ''),
    'structuredNoteDraft.histology': String(draft.histology ?? ''),
    'structuredNoteDraft.ihcMolecular': String(draft.ihcMolecular ?? ''),
    'structuredNoteDraft.ddx': ddxText,
    'structuredNoteDraft.examPearl': String(draft.examPearl ?? '')
  });

  errors.push(...warnings);
  return { ok: errors.length === 0, errors };
}
