// Pure mapper from Han Slide Bridge v2 calibrated quantitative scores and slide
// completeness payloads (docs/specs/han-bridge-v2.md) into schema-validated Sign-out
// Assistant field updates, evidence bookmarks, and advisory Checks.
// Zero DOM, zero network, zero side effects.

import { ishGroup, dishResult } from '../generators/dish_calculator.js';

export const SUPPORTED_SCORE_KINDS = [
  'mitoses',
  'er',
  'pr',
  'her2_ihc',
  'ki67',
  'her2_dual_ish',
  'pdl1',
  'lymph_nodes'
];

const DEFAULT_DISCLAIMER = 'Review calibrated Han Slide measurements against microscopy before applying.';
const NOTTINGHAM_10HPF_AREA_MM2 = 2.38; // 0.55 mm field diameter (22 mm eyepiece, 40x objective)

const str = (v) => String(v ?? '').trim();

function normalisePartLabel(label) {
  return str(label).replace(/^\((.+)\)$/, '$1').trim().toUpperCase();
}

function parseNum(raw) {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = str(raw).replace(/\s*mm$/i, '').trim();
  if (!cleaned || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parsePct(raw) {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const cleaned = str(raw).replace(/\s*%$/, '').trim();
  if (!cleaned || !/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parseIntRange(raw, min, max) {
  const n = parseNum(raw);
  if (n === null || !Number.isInteger(n)) return null;
  return n >= min && n <= max ? n : null;
}

function fmtNumber(n, maxDecimals = 2) {
  if (!Number.isFinite(n)) return '';
  if (Number.isInteger(n)) return String(n);
  return String(Number(n.toFixed(maxDecimals)));
}

function fmtInt(n) {
  if (!Number.isFinite(n)) return '';
  return String(Math.max(0, Math.round(n)));
}

function fmtFixed2(n) {
  if (!Number.isFinite(n)) return '';
  return Number(n).toFixed(2);
}

function fieldIndex(schema) {
  const map = new Map();
  for (const f of Array.isArray(schema?.fields) ? schema.fields : []) {
    if (f && typeof f.id === 'string' && f.id) map.set(f.id, f);
  }
  return map;
}

function pushValidated(out, seen, fields, fieldId, rawValue) {
  if (!fieldId || seen.has(fieldId)) return false;
  const def = fields.get(fieldId);
  if (!def || rawValue === undefined || rawValue === null) return false;

  let value;
  if (def.type === 'select') {
    if (typeof rawValue !== 'string' || !rawValue) return false;
    if (!Array.isArray(def.options) || !def.options.includes(rawValue)) return false;
    value = rawValue;
  } else if (def.type === 'checkbox') {
    if (typeof rawValue !== 'boolean') return false;
    value = rawValue;
  } else if (def.type === 'number') {
    if (typeof rawValue === 'number') {
      if (!Number.isFinite(rawValue)) return false;
      value = fmtNumber(rawValue, 2);
    } else if (typeof rawValue === 'string') {
      const trimmed = rawValue.trim();
      if (!trimmed || !/^-?\d+(?:\.\d+)?$/.test(trimmed)) return false;
      value = trimmed;
    } else {
      return false;
    }
  } else if (def.type === 'text' || def.type === 'textarea') {
    const trimmed = str(rawValue);
    if (!trimmed) return false;
    value = trimmed;
  } else {
    return false;
  }

  seen.add(fieldId);
  const display = typeof value === 'boolean' ? (value ? 'Yes' : 'No') : value;
  out.push({ fieldId, value, summary: `${def.label || fieldId}: ${display}` });
  return true;
}

function exactOption(def, candidate) {
  if (!def || !Array.isArray(def.options) || typeof candidate !== 'string' || !candidate) return '';
  return def.options.includes(candidate) ? candidate : '';
}

function findOption(def, predicate) {
  if (!def || !Array.isArray(def.options)) return '';
  return def.options.find((opt) => opt && predicate(opt)) || '';
}

function normaliseSimpleIhc(raw) {
  const s = str(raw).toUpperCase();
  if (!s) return '';
  if (s === '0' || s === '0+' || s === 'SCORE 0') return '0';
  if (s === '1' || s === '1+' || s === 'SCORE 1+') return '1+';
  if (s === '2' || s === '2+' || s === 'SCORE 2+') return '2+';
  if (s === '3' || s === '3+' || s === 'SCORE 3+') return '3+';
  return '';
}

function normaliseBookmark(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const slideID = str(raw.slideID);
  if (!slideID) return null;
  const x = parseNum(raw.x);
  const y = parseNum(raw.y);
  const zoom = parseNum(raw.zoom);
  const angle = parseNum(raw.angle);
  return {
    slideID,
    x: x ?? 0,
    y: y ?? 0,
    zoom: zoom ?? 1,
    angle: angle ?? 0
  };
}

// ---------- Per-kind mappers ----------

function mapMitoses(score, fields) {
  const f = score.fields || {};
  const out = [];
  const seen = new Set();

  const rawCount = parseNum(f.count ?? f.mitoticCount ?? f.mitoses);
  const areaMm2 = parseNum(f.areaMm2 ?? f.countedAreaMm2);
  const unitRaw = str(f.unit ?? f.mitoticUnit).toLowerCase();
  const statusRaw = str(f.status ?? f.mitoticStatus).toLowerCase();
  const isCannot = /cannot|indetermin/.test(statusRaw);
  const isNone = /^none/.test(statusRaw);

  const unitIs10Hpf = /10\s*hpf|10_hpf/.test(unitRaw);
  const unitIs2Mm2 = /2\s*mm|2_mm/.test(unitRaw);
  const unitIs5Mm2 = /5\s*mm|5_mm/.test(unitRaw);
  const unitIsPerMm2 = !unitIs2Mm2 && !unitIs5Mm2 && /mm2|mm²|per_mm/.test(unitRaw);

  const explicitPer10 = parseNum(f.per10Hpf ?? f.per10HPF ?? f.countPer10Hpf ?? f.mitosesPer10Hpf);
  const explicitPerMm2 = parseNum(f.perMm2 ?? f.ratePerMm2 ?? f.mitosesPerMm2 ?? f.mitoticRate);
  const explicitPer2 = parseNum(f.per2Mm2 ?? f.countPer2Mm2 ?? f.mitosesPer2Mm2);
  const explicitPer5 = parseNum(f.per5Mm2 ?? f.countPer5Mm2 ?? f.mitosesPer5Mm2);

  let per10Hpf = explicitPer10;
  if (per10Hpf === null && unitIs10Hpf && rawCount !== null) per10Hpf = rawCount;
  if (per10Hpf === null && rawCount !== null && areaMm2 !== null && areaMm2 > 0) {
    per10Hpf = Math.abs(areaMm2 - NOTTINGHAM_10HPF_AREA_MM2) < 0.08
      ? rawCount
      : Math.round((rawCount / areaMm2) * NOTTINGHAM_10HPF_AREA_MM2);
  }
  if (per10Hpf === null && explicitPerMm2 !== null) {
    per10Hpf = Math.round(explicitPerMm2 * NOTTINGHAM_10HPF_AREA_MM2);
  }

  let perMm2 = explicitPerMm2;
  if (perMm2 === null && rawCount !== null && areaMm2 !== null && areaMm2 > 0) perMm2 = rawCount / areaMm2;
  if (perMm2 === null && unitIsPerMm2 && rawCount !== null) perMm2 = rawCount;
  if (perMm2 === null && explicitPer2 !== null) perMm2 = explicitPer2 / 2;
  if (perMm2 === null && explicitPer5 !== null) perMm2 = explicitPer5 / 5;
  if (perMm2 === null && per10Hpf !== null) perMm2 = per10Hpf / NOTTINGHAM_10HPF_AREA_MM2;

  let per2Mm2 = explicitPer2;
  if (per2Mm2 === null && unitIs2Mm2 && rawCount !== null) per2Mm2 = rawCount;
  if (per2Mm2 === null && rawCount !== null && areaMm2 !== null && areaMm2 > 0) {
    per2Mm2 = Math.abs(areaMm2 - 2) < 0.05 ? rawCount : (rawCount * 2) / areaMm2;
  }
  if (per2Mm2 === null && perMm2 !== null) per2Mm2 = perMm2 * 2;

  let per5Mm2 = explicitPer5;
  if (per5Mm2 === null && unitIs5Mm2 && rawCount !== null) per5Mm2 = rawCount;
  if (per5Mm2 === null && rawCount !== null && areaMm2 !== null && areaMm2 > 0) {
    per5Mm2 = Math.abs(areaMm2 - 5) < 0.05 ? rawCount : (rawCount * 5) / areaMm2;
  }
  if (per5Mm2 === null && perMm2 !== null) per5Mm2 = perMm2 * 5;

  const fallback10Hpf = per10Hpf ?? (!unitIsPerMm2 && !unitIs2Mm2 && !unitIs5Mm2 ? rawCount : null);

  let nottinghamScore = null;
  const rawScoreStr = str(f.nottinghamScore ?? f.mitoticScore ?? f.score);
  const scoreMatch = rawScoreStr.match(/^(?:score\s*)?([123])$/i);
  if (scoreMatch) {
    nottinghamScore = Number(scoreMatch[1]);
  } else if (fallback10Hpf !== null) {
    nottinghamScore = fallback10Hpf <= 8 ? 1 : fallback10Hpf <= 17 ? 2 : 3;
  } else if (perMm2 !== null) {
    nottinghamScore = perMm2 <= (8 / NOTTINGHAM_10HPF_AREA_MM2) ? 1 : perMm2 <= (17 / NOTTINGHAM_10HPF_AREA_MM2) ? 2 : 3;
  }

  const preferPerMm2 = unitIsPerMm2 || (explicitPerMm2 !== null && explicitPer10 === null && !unitIs10Hpf && rawCount === null);

  // 1. breast_carcinoma: mitotic ('Score 1'|'Score 2'|'Score 3') + mitoticCount (per 10 hpf)
  if (fields.get('mitotic')?.type === 'select') {
    if (isCannot) {
      pushValidated(out, seen, fields, 'mitotic', 'Score cannot be determined');
    } else {
      if (nottinghamScore !== null) pushValidated(out, seen, fields, 'mitotic', `Score ${nottinghamScore}`);
      if (fallback10Hpf !== null) pushValidated(out, seen, fields, 'mitoticCount', fmtNumber(fallback10Hpf, 1));
    }
    return out;
  }

  // 2. breast_biopsy: mitoses ('1'|'2'|'3')
  if (fields.get('mitoses')?.type === 'select') {
    if (!isCannot && nottinghamScore !== null) {
      pushValidated(out, seen, fields, 'mitoses', String(nottinghamScore));
    }
    return out;
  }

  // 3. phyllodes: mitoticMode + mitoticCount
  if (fields.has('mitoticMode')) {
    if (isCannot) {
      pushValidated(out, seen, fields, 'mitoticMode', 'Cannot be determined');
    } else if (isNone) {
      pushValidated(out, seen, fields, 'mitoticMode', 'None identified');
    } else if (preferPerMm2 && perMm2 !== null) {
      pushValidated(out, seen, fields, 'mitoticMode', 'Mitoses per square millimeter (mm2)');
      pushValidated(out, seen, fields, 'mitoticCount', fmtNumber(perMm2, 1));
    } else if (fallback10Hpf !== null) {
      pushValidated(out, seen, fields, 'mitoticMode', 'Mitoses per 10 high power fields');
      pushValidated(out, seen, fields, 'mitoticCount', fmtNumber(fallback10Hpf, 1));
    }
    return out;
  }

  // 4. soft_tissue_sarcoma: mitoticUnit + mitoticCount
  if (fields.has('mitoticUnit')) {
    if (preferPerMm2 && perMm2 !== null) {
      pushValidated(out, seen, fields, 'mitoticUnit', 'per mm²');
      pushValidated(out, seen, fields, 'mitoticCount', fmtNumber(perMm2, 1));
    } else if (fallback10Hpf !== null) {
      pushValidated(out, seen, fields, 'mitoticUnit', 'per 10 HPF (22 mm eyepiece, 40x objective)');
      pushValidated(out, seen, fields, 'mitoticCount', fmtNumber(fallback10Hpf, 1));
    }
    return out;
  }

  // 5. melanoma: mitoticRate (per mm2)
  if (fields.has('mitoticRate')) {
    const val = perMm2 ?? (!unitIs10Hpf && !unitIs2Mm2 && !unitIs5Mm2 ? rawCount : null);
    if (val !== null) pushValidated(out, seen, fields, 'mitoticRate', fmtNumber(val, 1));
    return out;
  }

  // 6. gist_resection: mitoticStatus ('Counted') + mitoticCount (per 5 mm2)
  if (fields.has('mitoticStatus')) {
    if (isCannot) {
      pushValidated(out, seen, fields, 'mitoticStatus', 'Cannot be determined');
    } else {
      const val = per5Mm2 ?? (!unitIs10Hpf && !unitIs2Mm2 && !unitIsPerMm2 ? rawCount : null);
      if (val !== null) {
        pushValidated(out, seen, fields, 'mitoticStatus', 'Counted');
        pushValidated(out, seen, fields, 'mitoticCount', fmtNumber(val, 1));
      }
    }
    return out;
  }

  // 7. pancreas_net: mitoticCount (per 2 mm2)
  if (fields.has('mitoticCount')) {
    const val = per2Mm2 ?? (!unitIs10Hpf && !unitIs5Mm2 ? rawCount : null);
    if (val !== null) pushValidated(out, seen, fields, 'mitoticCount', fmtNumber(val, 1));
    return out;
  }

  // 8. lung_carcinoma: mitoses (number, per 2 mm2)
  if (fields.get('mitoses')?.type === 'number') {
    const val = per2Mm2 ?? (!unitIs10Hpf && !unitIs5Mm2 ? rawCount : null);
    if (val !== null) pushValidated(out, seen, fields, 'mitoses', fmtNumber(val, 1));
    return out;
  }

  return out;
}

const INTENSITY_BY_SCORE = ['Negative (0)', 'Weak staining (1)', 'Moderate staining (2)', 'Strong staining (3)'];
const NUCLEI_BY_SCORE = ['None (0)', '< 1% (1)', '1-10% (2)', '11-33% (3)', '34-65% (4)', '66-100% (5)'];

function resolveIntensityOption(def, raw) {
  const s = str(raw);
  if (!s) return '';
  const exact = exactOption(def, s);
  if (exact) return exact;
  const n = parseIntRange(raw, 0, 3);
  if (n !== null) return INTENSITY_BY_SCORE[n];
  if (/^neg|^none/i.test(s)) return 'Negative (0)';
  if (/^weak/i.test(s)) return 'Weak staining (1)';
  if (/^mod/i.test(s)) return 'Moderate staining (2)';
  if (/^strong/i.test(s)) return 'Strong staining (3)';
  return '';
}

function resolveNucleiOption(def, rawNuclei, propScore, pct) {
  const s = str(rawNuclei);
  if (s) {
    const exact = exactOption(def, s);
    if (exact) return exact;
  }
  if (propScore !== null) return NUCLEI_BY_SCORE[propScore];
  if (pct === null) return '';
  if (pct <= 0) return 'None (0)';
  if (pct < 1) return '< 1% (1)';
  if (pct <= 10) return '1-10% (2)';
  if (pct <= 33) return '11-33% (3)';
  if (pct <= 65) return '34-65% (4)';
  return '66-100% (5)';
}

function mapHormoneReceptor(kind, score, fields) {
  const f = score.fields || {};
  const out = [];
  const seen = new Set();

  const pct = parsePct(f.positivePct ?? f.percentPositive ?? f.pct ?? f.nucleiPct ?? f[`${kind}Pct`]);
  const propScore = parseIntRange(f.proportionScore ?? f.allredProportion, 0, 5);
  const intensityRaw = f.intensity ?? f.intensityScore ?? f.allredIntensity ?? f[`${kind}Intensity`];
  const intensityNum = parseIntRange(intensityRaw, 0, 3);
  const explicitAllred = parseIntRange(f.allredTotal ?? f.allredScore ?? f.allred, 0, 8);
  const derivedAllred = explicitAllred ?? (propScore !== null && intensityNum !== null ? (propScore === 0 || intensityNum === 0 ? 0 : propScore + intensityNum) : null);
  const statusRaw = str(f.status ?? f.result ?? f.interpretation ?? f[kind] ?? f[`${kind}Status`]);
  const internalControl = str(f.internalControl ?? f.internalControls).toLowerCase();

  // Breast templates: breast_carcinoma, breast_dcis, breast_biopsy
  if (fields.has(kind)) {
    const statusDef = fields.get(kind);
    let statusVal = exactOption(statusDef, statusRaw);
    if (!statusVal) {
      if (/cannot|indetermin/i.test(statusRaw)) {
        statusVal = 'Cannot be determined';
      } else if (/low[\s_-]*pos/i.test(statusRaw) || (kind === 'er' && !/neg/i.test(statusRaw) && pct !== null && pct >= 1 && pct <= 10)) {
        statusVal = kind === 'er' ? 'Low Positive (1-10% positive nuclei)' : 'Positive (Allred score >2)';
      } else if (/neg/i.test(statusRaw) || (!/pos/i.test(statusRaw) && ((pct !== null && pct < 1) || (pct === null && derivedAllred !== null && derivedAllred <= 2)))) {
        if (/present|intact|expected/.test(internalControl)) {
          statusVal = 'Negative, Internal control cells present and stain as expected';
        } else if (/absent|missing|none/.test(internalControl)) {
          statusVal = 'Negative, Internal control cells absent';
        } else {
          statusVal = 'Negative';
        }
      } else if (/pos/i.test(statusRaw) || (pct !== null && pct >= 1) || (derivedAllred !== null && derivedAllred > 2)) {
        statusVal = pct !== null && pct > 10 ? 'Positive (>10% positive nuclei)' : 'Positive (Allred score >2)';
      }
    }

    const intensityVal = resolveIntensityOption(fields.get(`${kind}Intensity`), intensityRaw);
    const nucleiVal = resolveNucleiOption(fields.get(`${kind}Nuclei`), f.nuclei ?? f[`${kind}Nuclei`], propScore, pct);

    const staged = [];
    if (statusVal) staged.push([kind, statusVal]);
    if (intensityVal) staged.push([`${kind}Intensity`, intensityVal]);
    if (nucleiVal) staged.push([`${kind}Nuclei`, nucleiVal]);

    if (staged.length) {
      if (fields.has('biomarkers')) pushValidated(out, seen, fields, 'biomarkers', 'Performed');
      for (const [id, val] of staged) pushValidated(out, seen, fields, id, val);
    }
    return out;
  }

  // Gynaecological biomarkers: erStatus / erPct, prStatus / prPct
  const statusFieldId = `${kind}Status`;
  const pctFieldId = `${kind}Pct`;
  if (fields.has(statusFieldId)) {
    const statusDef = fields.get(statusFieldId);
    let statusVal = exactOption(statusDef, statusRaw);
    if (!statusVal && !/cannot|indetermin/i.test(statusRaw)) {
      if (/neg/i.test(statusRaw) || (!/pos/i.test(statusRaw) && ((pct !== null && pct < 1) || (pct === null && derivedAllred !== null && derivedAllred <= 2)))) {
        statusVal = 'Negative';
      } else if (/pos/i.test(statusRaw) || (pct !== null && pct >= 1) || (derivedAllred !== null && derivedAllred > 2)) {
        statusVal = 'Positive';
      }
    }
    if (statusVal) pushValidated(out, seen, fields, statusFieldId, statusVal);
    if (pct !== null) pushValidated(out, seen, fields, pctFieldId, fmtNumber(pct, 1));
  }

  return out;
}

function resolveHer2ScoreBucket(scoreRaw, catRaw, patternRaw, stainedPct) {
  const s = str(scoreRaw);
  const c = str(catRaw);
  const p = str(patternRaw).toLowerCase();

  if (/cannot|indetermin/i.test(s) || /cannot|indetermin/i.test(c)) return 'cannot';
  if (/^0\+$|0[\s_-]*ultra|with membrane staining/i.test(s)) return '0+';
  if (/^(?:score\s*)?1\+?(?:\s*\(|$)/i.test(s) || /\(Score 1\+\)/i.test(s)) return '1+';
  if (/^(?:score\s*)?2\+?(?:\s*\(|$|[\s_-])/i.test(s) || /\(Score 2\+\)/i.test(s)) return '2+';
  if (/^(?:score\s*)?3\+?(?:\s*\(|$)/i.test(s) || /\(Score 3\+\)/i.test(s)) return '3+';
  if (/^(?:score\s*)?0(?:\s*\(|$|[\s_-]*absent)/i.test(s) || /^no membrane staining/i.test(s)) {
    if (/ultra[\s_-]*low/i.test(c) || /ultra|faint.*le10|le10.*faint|incomplete.*<=?10/.test(p)) return '0+';
    if (stainedPct !== null && stainedPct > 0 && stainedPct <= 10 && /incomplete|faint|ultra/i.test(`${p} ${c}`)) return '0+';
    return '0';
  }

  if (/ultra[\s_-]*low/i.test(c) || /ultra|faint.*le10|le10.*faint/.test(p)) return '0+';
  if (/her2[\s_-]*low/i.test(c)) return '1+';
  if (/equiv/i.test(c)) return '2+';
  if (/pos/i.test(c)) return '3+';
  if (/neg/i.test(c)) return '0';
  return '';
}

function mapHer2Ihc(score, fields) {
  const f = score.fields || {};
  const out = [];
  const seen = new Set();

  const scoreRaw = str(f.score ?? f.ihcScore ?? f.her2Score);
  const catRaw = str(f.category ?? f.status ?? f.interpretation ?? f.her2Ihc);
  const patternRaw = str(f.pattern ?? f.stainingPattern).toLowerCase();
  const stainedPct = parsePct(f.stainedPct ?? f.positivePct ?? f.pct ?? f.her2Pct);
  const bucket = resolveHer2ScoreBucket(scoreRaw, catRaw, patternRaw, stainedPct);

  // Breast templates (have both her2Ihc and her2Score)
  if (fields.has('her2Score')) {
    const ihcDef = fields.get('her2Ihc');
    const scoreDef = fields.get('her2Score');

    let ihcVal = exactOption(ihcDef, catRaw);
    if (!ihcVal) {
      if (bucket === 'cannot') {
        ihcVal = 'Cannot be determined';
      } else if (/ultra[\s_-]*low/i.test(catRaw) || bucket === '0+') {
        ihcVal = 'HER2-ultra-low (faint/barely perceptible and incomplete staining in <10% of tumor cells without amplification on FISH)';
      } else if (/her2[\s_-]*low|\blow\b/i.test(catRaw)) {
        ihcVal = 'HER2-low (IHC 1+ or IHC 2+ & DISH-)';
      } else if (bucket === '3+' || /pos/i.test(catRaw)) {
        ihcVal = 'Positive for over-expression';
      } else if (bucket === '2+' || /equiv/i.test(catRaw)) {
        ihcVal = 'Equivocal for over-expression';
      } else if (bucket === '1+') {
        ihcVal = /neg/i.test(catRaw) ? 'Negative for over-expression' : 'HER2-low (IHC 1+ or IHC 2+ & DISH-)';
      } else if (bucket === '0' || /neg/i.test(catRaw)) {
        ihcVal = 'Negative for over-expression';
      }
    }

    let scoreVal = exactOption(scoreDef, scoreRaw);
    if (!scoreVal) {
      if (bucket === '0') {
        scoreVal = 'No membrane staining detected (0 / absent membrane staining)';
      } else if (bucket === '0+') {
        scoreVal = 'Membrane staining that is incomplete and is faint / barely perceptible and in less than or equal to 10% of tumor cells (0+ / with membrane staining)';
      } else if (bucket === '1+') {
        scoreVal = 'Incomplete membrane staining that is faint / barely perceptible and in greater than 10% of tumor cells (Score 1+)';
      } else if (bucket === '2+') {
        const hint = `${patternRaw} ${scoreRaw.toLowerCase()}`;
        if (/hetero|intense.*<=?10|le10/.test(hint)) {
          scoreVal = 'Less than or equal to 10% of the cancer has circumferential staining that is complete and intense (3+) (heterogeneous, but very limited in extent; consider results of additional samples) (Score 2+)';
        } else if (/cytoplasm/.test(hint)) {
          scoreVal = 'Abundant cytoplasmic staining present, obscuring evaluation of membrane stain intensity (Score 2+)';
        } else {
          scoreVal = 'Weak to moderate complete membrane staining observed in greater than 10% of tumor cells (Score 2+)';
        }
      } else if (bucket === '3+') {
        scoreVal = 'Circumferential membrane staining that is complete, intense, and in greater than 10% of tumor cells (Score 3+)';
      }
    }

    const heteroText = str(f.clusteredHeterogeneity ?? f.heterogeneity ?? f.her2Hetero);
    const staged = [];
    if (ihcVal) staged.push(['her2Ihc', ihcVal]);
    if (scoreVal) staged.push(['her2Score', scoreVal]);
    if (heteroText) staged.push(['her2Hetero', heteroText]);

    if (staged.length) {
      if (fields.has('biomarkers')) pushValidated(out, seen, fields, 'biomarkers', 'Performed');
      for (const [id, val] of staged) pushValidated(out, seen, fields, id, val);
    }
    return out;
  }

  // Non-breast HER2 IHC templates: stomach_biomarkers, colon_her2, gyn_biomarkers
  if (fields.has('her2Ihc')) {
    const ihcDef = fields.get('her2Ihc');
    let ihcVal = exactOption(ihcDef, catRaw) || exactOption(ihcDef, scoreRaw);
    if (!ihcVal) {
      if (bucket === 'cannot') ihcVal = exactOption(ihcDef, 'Cannot be determined');
      else if (bucket === '0' || bucket === '0+') ihcVal = findOption(ihcDef, (o) => /^Score 0(?:\s|\(|$)/.test(o));
      else if (bucket === '1+') ihcVal = findOption(ihcDef, (o) => /^Score 1\+(?:\s|\(|$)/.test(o));
      else if (bucket === '2+') ihcVal = findOption(ihcDef, (o) => /^Score 2\+(?:\s|\(|$)/.test(o));
      else if (bucket === '3+') ihcVal = findOption(ihcDef, (o) => /^Score 3\+(?:\s|\(|$)/.test(o));
    }
    if (ihcVal) pushValidated(out, seen, fields, 'her2Ihc', ihcVal);
    if (stainedPct !== null && fields.has('her2Pct')) {
      pushValidated(out, seen, fields, 'her2Pct', fmtNumber(stainedPct, 1));
    }
  }

  return out;
}

function mapHer2DualIsh(score, fields) {
  const f = score.fields || {};
  const out = [];
  const seen = new Set();

  const cells = parseNum(f.cells ?? f.cellsCounted ?? f.dishCells ?? f.nucleiCount);
  const her2Mean = parseNum(f.her2Mean ?? f.her2PerCell ?? f.avgHer2 ?? f.dishHer2);
  const cep17Mean = parseNum(f.cep17Mean ?? f.cep17PerCell ?? f.avgCep17 ?? f.dishCep17);
  const explicitRatio = parseNum(f.ratio ?? f.her2Cep17Ratio ?? f.dishRatio ?? f.her2Ratio);
  const ratio = explicitRatio ?? (her2Mean !== null && cep17Mean !== null && cep17Mean > 0
    ? Number((her2Mean / cep17Mean).toFixed(2))
    : null);
  const pctAmp = parsePct(f.pctAmplified ?? f.amplifiedPct ?? f.dishPctAmp);
  const aneusomy = typeof f.aneusomy === 'boolean' ? f.aneusomy : (typeof f.dishAneusomy === 'boolean' ? f.dishAneusomy : undefined);
  const heteroSignals = typeof f.heterogeneousSignals === 'boolean'
    ? f.heterogeneousSignals
    : (typeof f.heteroSignals === 'boolean' ? f.heteroSignals : (typeof f.dishHeteroSignals === 'boolean' ? f.dishHeteroSignals : undefined));
  const concurrentIhc = normaliseSimpleIhc(f.concurrentIhc ?? f.ihcScore ?? f.dishIhc);
  const group = parseIntRange(f.group ?? f.ishGroup, 1, 5) ?? (ratio !== null && her2Mean !== null ? ishGroup(ratio, her2Mean) : null);
  const statusRaw = str(f.her2Dish ?? f.her2Ish ?? f.result ?? f.status);

  // Breast DISH templates: breast_carcinoma, breast_biomarkers, breast_dcis, breast_biopsy
  if (fields.has('her2Dish')) {
    const dishDef = fields.get('her2Dish');
    let dishVal = exactOption(dishDef, statusRaw);
    if (!dishVal) {
      if (/cannot|indetermin/i.test(statusRaw)) {
        dishVal = 'Cannot be determined';
      } else {
        const grouped = group !== null ? dishResult(group, concurrentIhc) : '';
        if (grouped) {
          dishVal = grouped;
        } else if (/not[\s_-]*amp|neg/i.test(statusRaw)) {
          dishVal = 'Negative (HER2 gene is not amplified)';
        } else if (/amp|pos/i.test(statusRaw)) {
          dishVal = 'Positive (HER2 gene is amplified)';
        }
      }
    }

    const staged = [];
    if (concurrentIhc && fields.has('dishIhc')) staged.push(['dishIhc', concurrentIhc]);
    if (dishVal) staged.push(['her2Dish', dishVal]);
    if (cells !== null) staged.push(['dishCells', fmtInt(cells)]);
    if (her2Mean !== null) staged.push(['dishHer2', fmtFixed2(her2Mean)]);
    if (cep17Mean !== null) staged.push(['dishCep17', fmtFixed2(cep17Mean)]);
    if (ratio !== null) staged.push(['dishRatio', fmtFixed2(ratio)]);
    if (pctAmp !== null) staged.push(['dishPctAmp', fmtNumber(pctAmp, 1)]);
    if (typeof aneusomy === 'boolean') staged.push(['dishAneusomy', aneusomy]);
    if (typeof heteroSignals === 'boolean') staged.push(['dishHeteroSignals', heteroSignals]);

    if (staged.length) {
      if (fields.has('biomarkers')) pushValidated(out, seen, fields, 'biomarkers', 'Performed');
      for (const [id, val] of staged) pushValidated(out, seen, fields, id, val);
    }
    return out;
  }

  // GI / non-breast ISH templates: stomach_biomarkers, colon_her2
  if (fields.has('her2Ish')) {
    const ishDef = fields.get('her2Ish');
    let ishVal = exactOption(ishDef, statusRaw);
    if (!ishVal) {
      if (/cannot|indetermin/i.test(statusRaw)) {
        ishVal = exactOption(ishDef, 'Cannot be determined');
      } else if (/not[\s_-]*amp|neg/i.test(statusRaw)) {
        ishVal = findOption(ishDef, (o) => /^Not amplified\b/i.test(o));
      } else if (/amp|pos/i.test(statusRaw)) {
        ishVal = findOption(ishDef, (o) => /^Amplified\b/i.test(o));
      } else if (ratio !== null) {
        ishVal = ratio >= 2.0
          ? findOption(ishDef, (o) => /^Amplified\b/i.test(o))
          : findOption(ishDef, (o) => /^Not amplified\b/i.test(o));
      }
    }
    if (ishVal) pushValidated(out, seen, fields, 'her2Ish', ishVal);
    if (ratio !== null && fields.has('her2Ratio')) {
      pushValidated(out, seen, fields, 'her2Ratio', fmtFixed2(ratio));
    }
  }

  return out;
}

function mapKi67(score, fields) {
  const f = score.fields || {};
  const out = [];
  const seen = new Set();

  const pct = parsePct(f.pct ?? f.indexPct ?? f.ki67Pct ?? f.ki67 ?? f.percentPositive ?? f.value);
  if (pct === null) return out;
  const formatted = fmtNumber(pct, 1);

  if (fields.has('ki67')) {
    if (fields.has('biomarkers')) pushValidated(out, seen, fields, 'biomarkers', 'Performed');
    pushValidated(out, seen, fields, 'ki67', formatted);
  } else if (fields.has('ki67Pct')) {
    pushValidated(out, seen, fields, 'ki67Pct', formatted);
  }

  return out;
}

function resolvePdl1Clone(def, rawClone) {
  const s = str(rawClone);
  if (!def || !s) return '';
  const exact = exactOption(def, s);
  if (exact) return exact;
  if (/22C3/i.test(s)) return findOption(def, (o) => /^22C3\b/i.test(o));
  if (/SP263/i.test(s)) return findOption(def, (o) => /^SP263\b/i.test(o));
  if (/SP142/i.test(s)) return findOption(def, (o) => /^SP142\b/i.test(o));
  if (/28-?8/i.test(s)) return findOption(def, (o) => /^28-8\b/i.test(o));
  if (/LDT|laboratory[\s_-]*developed/i.test(s)) return findOption(def, (o) => /^Laboratory-developed/i.test(o));
  return '';
}

function mapPdl1(score, fields) {
  const f = score.fields || {};
  const out = [];
  const seen = new Set();

  const cloneRaw = str(f.clone ?? f.pdl1Clone ?? f.assay ?? score.stain);
  const tps = parsePct(f.tps ?? f.tpsScore ?? f.tpsPct);
  const cps = parseNum(f.cps ?? f.cpsScore ?? f.pdl1Cps);
  const ic = parsePct(f.ic ?? f.icScore ?? f.icPct);
  const interpRaw = str(f.interpretation ?? f.status ?? f.result);

  if (fields.has('pdl1Clone')) {
    const cloneVal = resolvePdl1Clone(fields.get('pdl1Clone'), cloneRaw);
    if (cloneVal) pushValidated(out, seen, fields, 'pdl1Clone', cloneVal);
  }

  // Standalone PD-L1 IHC template
  if (fields.has('tpsScore') || fields.has('cpsScore') || fields.has('interpretation')) {
    if (tps !== null) {
      pushValidated(out, seen, fields, 'tpsScore', fmtNumber(tps, 1));
    } else if (typeof f.tpsScore === 'string' && f.tpsScore.trim()) {
      pushValidated(out, seen, fields, 'tpsScore', f.tpsScore.trim().replace(/\s*%$/, ''));
    }
    if (cps !== null) pushValidated(out, seen, fields, 'cpsScore', fmtNumber(cps, 1));
    if (ic !== null) pushValidated(out, seen, fields, 'icScore', fmtNumber(ic, 1));

    const interpDef = fields.get('interpretation');
    if (interpDef) {
      let interpVal = exactOption(interpDef, interpRaw);
      if (!interpVal) {
        if (/cannot|indeterm|inadeq/i.test(interpRaw)) {
          interpVal = 'Cannot be determined';
        } else if (/high/i.test(interpRaw)) {
          interpVal = 'High PD-L1 expression (TPS >= 50%)';
        } else if (/low/i.test(interpRaw)) {
          interpVal = 'Low / positive PD-L1 expression (TPS 1\u201349%)';
        } else if (/no[\s_-]*pd-?l1|neg/i.test(interpRaw)) {
          interpVal = 'No PD-L1 expression (TPS < 1% / CPS < 1)';
        } else if (tps !== null) {
          interpVal = tps < 1
            ? 'No PD-L1 expression (TPS < 1% / CPS < 1)'
            : tps < 50
              ? 'Low / positive PD-L1 expression (TPS 1\u201349%)'
              : 'High PD-L1 expression (TPS >= 50%)';
        } else if (cps !== null) {
          interpVal = cps < 1
            ? 'No PD-L1 expression (TPS < 1% / CPS < 1)'
            : cps >= 10
              ? 'Positive (CPS >= 10)'
              : 'Positive (CPS >= 1)';
        }
      }
      if (interpVal) pushValidated(out, seen, fields, 'interpretation', interpVal);
    }
    return out;
  }

  // Gastric / GEJ biomarkers: pdl1Clone + pdl1Cps
  if (fields.has('pdl1Cps') && cps !== null) {
    pushValidated(out, seen, fields, 'pdl1Cps', fmtNumber(cps, 1));
  }

  return out;
}

function resolveEneStatus(raw, absentLabel) {
  if (raw === true) return 'Present';
  if (raw === false) return absentLabel;
  const s = str(raw).toLowerCase();
  if (!s) return '';
  if (/^(present|yes|true)$/.test(s)) return 'Present';
  if (/^(absent|not[\s_-]*identified|no|none|false)$/.test(s)) return absentLabel;
  if (/cannot|indetermin/.test(s)) return 'Cannot be determined';
  return '';
}

function mapLymphNodes(score, fields) {
  const f = score.fields || {};
  const out = [];
  const seen = new Set();

  const examined = parseNum(f.examined ?? f.nodesExamined ?? f.totalNodes ?? f.nodesTotal ?? f.total);
  const macro = parseNum(f.macro ?? f.nodesMacro ?? f.macrometastases ?? f.macroCount);
  const micro = parseNum(f.micro ?? f.nodesMicro ?? f.micrometastases ?? f.microCount);
  const itc = parseNum(f.itc ?? f.nodesItc ?? f.itcCount);
  const positiveExplicit = parseNum(f.positive ?? f.positiveNodes ?? f.nodesPositive ?? f.involved ?? f.nodesInvolved);
  const positive = positiveExplicit ?? (macro !== null || micro !== null ? (macro ?? 0) + (micro ?? 0) : null);
  const largestDepositMm = parseNum(f.largestDepositMm ?? f.depositMm ?? f.largestDeposit);
  const largestNodeMm = parseNum(f.largestNodeMm ?? f.largestInvolvedNodeMm);
  const eneRaw = f.ene ?? f.extranodal ?? f.extranodalExtension;
  const eneExtentRaw = str(f.eneExtent ?? f.extranodalExtent);
  const eneExtentMm = parseNum(f.eneExtentMm ?? f.eneMm);

  // 1. Standalone lymph_node template
  if (fields.has('nodesTotal')) {
    if (examined !== null) pushValidated(out, seen, fields, 'nodesTotal', fmtInt(examined));
    if (positive !== null) pushValidated(out, seen, fields, 'positiveNodes', fmtInt(positive));
    if (largestDepositMm !== null) pushValidated(out, seen, fields, 'largestDeposit', fmtNumber(largestDepositMm, 1));

    const extDef = fields.get('extranodal');
    const extentDef = fields.get('eneExtent');
    let eneVal = exactOption(extDef, str(eneRaw)) || resolveEneStatus(eneRaw, 'Absent');
    let extentVal = exactOption(extentDef, eneExtentRaw);
    if (!extentVal && eneExtentMm !== null) {
      extentVal = eneExtentMm <= 2 ? '2 mm or less' : 'More than 2 mm';
    } else if (!extentVal && eneExtentRaw) {
      if (/<=?\s*2|2\s*mm\s*or\s*less|focal/i.test(eneExtentRaw)) extentVal = '2 mm or less';
      else if (/>|more than\s*2|greater than\s*2|extensive/i.test(eneExtentRaw)) extentVal = 'More than 2 mm';
    }
    if (extentVal && !eneVal) eneVal = 'Present';
    if (eneVal) pushValidated(out, seen, fields, 'extranodal', eneVal);
    if (extentVal && eneVal === 'Present') pushValidated(out, seen, fields, 'eneExtent', extentVal);
    return out;
  }

  // 2. Breast resection templates: breast_carcinoma, breast_dcis
  if (fields.has('nodesMacro')) {
    if (examined !== null) pushValidated(out, seen, fields, 'nodesExamined', fmtInt(examined));
    if (macro !== null) pushValidated(out, seen, fields, 'nodesMacro', fmtInt(macro));
    if (micro !== null) pushValidated(out, seen, fields, 'nodesMicro', fmtInt(micro));
    if (itc !== null) pushValidated(out, seen, fields, 'nodesItc', fmtInt(itc));
    if (largestDepositMm !== null && fields.has('depositMm')) {
      pushValidated(out, seen, fields, 'depositMm', fmtNumber(largestDepositMm, 1));
    }
    if (largestNodeMm !== null) pushValidated(out, seen, fields, 'largestNodeMm', fmtNumber(largestNodeMm, 1));

    const eneDef = fields.get('ene');
    let eneVal = exactOption(eneDef, str(eneRaw)) || resolveEneStatus(eneRaw, 'Not identified');
    const extentText = eneExtentRaw || (eneExtentMm !== null ? `${fmtNumber(eneExtentMm, 1)} mm` : '');
    if (extentText && !eneVal) eneVal = 'Present';
    if (eneVal) pushValidated(out, seen, fields, 'ene', eneVal);
    if (extentText && eneVal === 'Present') pushValidated(out, seen, fields, 'eneExtent', extentText);
    return out;
  }

  // 3. Generic solid-tumour nodal fields fallback (sarcoma, melanoma, GIST, PanNET, phyllodes)
  if (examined !== null && fields.has('nodesExamined')) pushValidated(out, seen, fields, 'nodesExamined', fmtInt(examined));
  if (positive !== null) {
    if (fields.has('nodesInvolved')) pushValidated(out, seen, fields, 'nodesInvolved', fmtInt(positive));
    else if (fields.has('nodesPositive')) pushValidated(out, seen, fields, 'nodesPositive', fmtInt(positive));
  }
  if (largestDepositMm !== null) {
    if (fields.has('largestDepositMm')) pushValidated(out, seen, fields, 'largestDepositMm', fmtNumber(largestDepositMm, 1));
    else if (fields.has('depositMm')) pushValidated(out, seen, fields, 'depositMm', fmtNumber(largestDepositMm, 1));
  }
  if (largestNodeMm !== null && fields.has('largestNodeMm')) {
    pushValidated(out, seen, fields, 'largestNodeMm', fmtNumber(largestNodeMm, 1));
  }
  if (fields.has('ene')) {
    const eneVal = exactOption(fields.get('ene'), str(eneRaw)) || resolveEneStatus(eneRaw, 'Not identified');
    if (eneVal) pushValidated(out, seen, fields, 'ene', eneVal);
  }

  return out;
}

// ---------- Public API ----------

/**
 * Filter Han Slide score items for a specific part label (case-insensitive).
 * Includes scores with empty/unassigned `part` when the case/payload is single-part
 * or as a fallback when no part-specific scores match `partLabel`.
 */
export function scoresForPart(scoresPayload, partLabel, { singlePart } = {}) {
  const scores = Array.isArray(scoresPayload?.scores) ? scoresPayload.scores : [];
  if (!scores.length) return [];
  const target = normalisePartLabel(partLabel);
  if (!target) return scores.filter((s) => s && typeof s === 'object');

  const exact = [];
  const unassigned = [];
  const assignedParts = new Set();

  for (const score of scores) {
    if (!score || typeof score !== 'object') continue;
    const p = normalisePartLabel(score.part);
    if (p) {
      assignedParts.add(p);
      if (p === target) exact.push(score);
    } else {
      unassigned.push(score);
    }
  }

  if (!exact.length) return unassigned;
  if (singlePart === true || (singlePart === undefined && assignedParts.size <= 1)) {
    return [...exact, ...unassigned];
  }
  return exact;
}

/**
 * Map a single Han Slide score item to an array of `{ fieldId, value, summary }`
 * updates strictly validated against `schema.fields`.
 */
export function mapScoreToFields(score, schema) {
  if (!score || typeof score !== 'object' || !schema || !Array.isArray(schema.fields)) return [];
  if (!SUPPORTED_SCORE_KINDS.includes(score.kind)) return [];
  const fields = fieldIndex(schema);
  if (!fields.size) return [];

  switch (score.kind) {
    case 'mitoses': return mapMitoses(score, fields);
    case 'er': return mapHormoneReceptor('er', score, fields);
    case 'pr': return mapHormoneReceptor('pr', score, fields);
    case 'her2_ihc': return mapHer2Ihc(score, fields);
    case 'her2_dual_ish': return mapHer2DualIsh(score, fields);
    case 'ki67': return mapKi67(score, fields);
    case 'pdl1': return mapPdl1(score, fields);
    case 'lymph_nodes': return mapLymphNodes(score, fields);
    default: return [];
  }
}

/**
 * Build a non-destructive update plan for one part from a `/v2/clinical/scores` payload.
 * Only includes score items with at least 1 valid mapped field on `schema`.
 */
export function planScoreUpdates(part, schema, scoresPayload) {
  const accession = str(scoresPayload?.accession);
  const disclaimer = typeof scoresPayload?.disclaimer === 'string' && scoresPayload.disclaimer.trim()
    ? scoresPayload.disclaimer.trim()
    : (scoresPayload && 'disclaimer' in scoresPayload ? '' : DEFAULT_DISCLAIMER);

  const fields = fieldIndex(schema);
  const matching = scoresForPart(scoresPayload, part?.label ?? '');
  const items = [];
  const changedFieldIds = new Set();

  for (const score of matching) {
    const mapped = mapScoreToFields(score, schema);
    if (!mapped.length) continue;

    const changes = mapped.map(({ fieldId, value }) => {
      const def = fields.get(fieldId);
      const label = def?.label || fieldId;
      const currentValue = part?.values?.[fieldId] !== undefined
        ? part.values[fieldId]
        : (def?.type === 'checkbox' ? false : '');
      const changed = String(currentValue ?? '') !== String(value ?? '');
      if (changed) changedFieldIds.add(fieldId);
      return {
        fieldId,
        label,
        currentValue,
        proposedValue: value,
        changed
      };
    });

    const scoreId = str(score.id ?? score.scoreId) || `${score.kind}:${str(score.block || score.part || items.length + 1)}`;
    items.push({
      scoreId,
      kind: score.kind,
      part: str(score.part),
      block: str(score.block),
      stain: str(score.stain),
      updatedAt: str(score.updatedAt),
      bookmark: normaliseBookmark(score.bookmark),
      changes
    });
  }

  return {
    accession,
    disclaimer,
    items,
    changedCount: changedFieldIds.size
  };
}

/**
 * Non-destructively compute the field patch map and evidence bookmark map for
 * selected items in a score update plan. Never mutates `part` or `plan`.
 */
export function applyScorePlan(part, plan, selectedScoreIds = null) {
  const appliedFields = {};
  const bookmarks = {};
  const items = Array.isArray(plan?.items) ? plan.items : [];
  const selected = selectedScoreIds === null || selectedScoreIds === undefined
    ? null
    : new Set(Array.isArray(selectedScoreIds) ? selectedScoreIds : [...selectedScoreIds]);

  const accession = str(plan?.accession);
  const currentValues = part?.values || {};

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    if (selected && !selected.has(item.scoreId)) continue;

    for (const change of Array.isArray(item.changes) ? item.changes : []) {
      const current = currentValues[change.fieldId];
      if (String(current ?? '') !== String(change.proposedValue ?? '')) {
        appliedFields[change.fieldId] = change.proposedValue;
      }
      if (item.bookmark) {
        bookmarks[change.fieldId] = {
          ...item.bookmark,
          accession,
          scoreId: item.scoreId,
          kind: item.kind,
          stain: item.stain
        };
      }
    }
  }

  return { appliedFields, bookmarks };
}

/**
 * Convert a `/v2/clinical/completeness` response into advisory Checks items
 * (British English, zero PHI, 0 pt Readiness impact).
 */
export function formatCompletenessChecks(completeness) {
  if (!completeness || typeof completeness !== 'object') return [];
  const checks = [];

  const slidesTotal = parseNum(completeness.slidesTotal);
  const slidesReviewed = parseNum(completeness.slidesReviewed);
  const progress = slidesTotal !== null && slidesTotal > 0 && slidesReviewed !== null
    ? ` (${Math.round(slidesReviewed)}/${Math.round(slidesTotal)} reviewed)`
    : '';

  const unreviewedParts = Array.isArray(completeness.unreviewedParts)
    ? completeness.unreviewedParts
      .map((p) => normalisePartLabel(p))
      .filter((p) => /^[A-Z0-9]{1,4}$/.test(p))
    : [];

  if (unreviewedParts.length === 1) {
    checks.push({
      level: 'warn',
      code: 'bridge_unreviewed_slides',
      text: `Han Slide: part ${unreviewedParts[0]} has unreviewed slides${progress}.`
    });
  } else if (unreviewedParts.length > 1) {
    checks.push({
      level: 'warn',
      code: 'bridge_unreviewed_slides',
      text: `Han Slide: parts ${unreviewedParts.join(', ')} have unreviewed slides${progress}.`
    });
  } else if (slidesTotal !== null && slidesTotal > 0 && slidesReviewed !== null && slidesReviewed < slidesTotal) {
    const remaining = Math.round(slidesTotal - slidesReviewed);
    checks.push({
      level: 'warn',
      code: 'bridge_unreviewed_slides',
      text: `Han Slide: ${remaining} ${remaining === 1 ? 'slide has' : 'slides have'} not been reviewed${progress}.`
    });
  }

  const missingBlockKey = parseNum(completeness.missingFromBlockKeyCount);
  if (missingBlockKey !== null && missingBlockKey > 0) {
    const n = Math.round(missingBlockKey);
    checks.push({
      level: 'warn',
      code: 'bridge_missing_block_key',
      text: `Han Slide: ${n} ${n === 1 ? 'slide is' : 'slides are'} not listed in the block key.`
    });
  }

  const missingStains = Array.isArray(completeness.missingRequestedStains)
    ? completeness.missingRequestedStains.map((s) => str(s)).filter(Boolean)
    : [];
  if (missingStains.length > 0) {
    checks.push({
      level: 'warn',
      code: 'bridge_missing_stains',
      text: `Han Slide: requested stains not yet linked: ${missingStains.join(', ')}.`
    });
  }

  const unresolvedFlags = parseNum(completeness.unresolvedFlagAnnotations);
  if (unresolvedFlags !== null && unresolvedFlags > 0) {
    const n = Math.round(unresolvedFlags);
    checks.push({
      level: 'info',
      code: 'bridge_unresolved_flags',
      text: `Han Slide: ${n} unresolved flag ${n === 1 ? 'annotation remains' : 'annotations remain'} on the slides.`
    });
  }

  return checks;
}
