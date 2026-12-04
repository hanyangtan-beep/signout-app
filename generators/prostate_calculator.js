// Pure prostate needle-core biopsy calculator. Runs unchanged in the browser and in Node.
// Handles multi-core containers (multisector transperineal and MRI-targeted lesions),
// summing discontinuous tumour foci (excluding intervening benign tissue), computing
// length-weighted aggregate Gleason score / ISUP Grade Group and % pattern 4 (in 5%
// increments), detecting intra-container grade heterogeneity, and rolling up case-level
// systematic vs MRI-targeted totals.

export const CORE_GRADES = [
  'Benign',
  '3+3',
  '3+4',
  '4+3',
  '4+4',
  '3+5',
  '5+3',
  '4+5',
  '5+4',
  '5+5'
];

export const num = (v) => {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

export const round1 = (n) => Math.round(n * 10) / 10;

export const fmtNum = (n) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return '';
  const r = round1(n);
  return Number.isInteger(r) ? String(r) : String(r).replace(/\.0+$/, '');
};

/** ISUP 2014 / WHO 2022 Grade Group for a primary + secondary pattern. */
export function gradeGroup(primary, secondary) {
  const p = parseInt(primary, 10);
  const s = parseInt(secondary, 10);
  if (![3, 4, 5].includes(p) || ![3, 4, 5].includes(s)) return null;
  const score = p + s;
  if (score === 6) return 1;
  if (score === 7) return p === 3 ? 2 : 3;
  if (score === 8) return 4;
  return 5;
}

/** "3+4=7 (Grade Group 2)" */
export function gleasonText(primary, secondary) {
  const gg = gradeGroup(primary, secondary);
  if (gg === null) return '';
  return `${primary}+${secondary}=${parseInt(primary, 10) + parseInt(secondary, 10)} (Grade Group ${gg})`;
}

/**
 * Round a pattern 4 (or 4/5) percentage to 5% increments, using "<5" for >0% and <5%.
 * Returns '' when pct is null/NaN or <= 0.
 */
export function roundPct5(pct) {
  if (pct === null || pct === undefined || !Number.isFinite(pct) || pct <= 0) return '';
  if (pct < 5) return '<5';
  if (pct >= 100) return '100';
  const r = Math.min(95, Math.max(5, Math.round(pct / 5) * 5));
  return String(r);
}

/** Parse a stored pct45 string ("<5", "20", "60") into a representative number for weighting. */
export function parsePctValue(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (/^<\s*5%?$/.test(s)) return 2.5;
  const n = parseFloat(s.replace(/%$/, ''));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

/** Format a stored pct45 value ("<5" -> "<5%", "20" -> "20%"). */
export function formatPct(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (/^<\s*5%?$/.test(s)) return '<5%';
  const n = num(s.replace(/%$/, ''));
  return n !== null ? `${fmtNum(n)}%` : '';
}

/** Parse a grade string like "3+4" into { primary, secondary, gg, score }. */
export function parseGrade(grade) {
  const m = String(grade || '').trim().match(/^([345])\s*\+\s*([345])$/);
  if (!m) return null;
  const primary = parseInt(m[1], 10);
  const secondary = parseInt(m[2], 10);
  return { primary, secondary, gg: gradeGroup(primary, secondary), score: primary + secondary };
}

/**
 * Split a core's (or part's) tumour length into Gleason pattern 3, 4, and 5 lengths (mm).
 * Uses explicit pct4 for GS 7 (3+4 / 4+3) when provided; otherwise uses standard midpoint
 * estimates (25% GP4 for 3+4, 75% GP4 for 4+3) and flags `estimated: true`.
 */
export function patternFractions(primary, secondary, pct45Input = '') {
  const p = parseInt(primary, 10);
  const s = parseInt(secondary, 10);
  if (![3, 4, 5].includes(p) || ![3, 4, 5].includes(s)) return { f3: 0, f4: 0, f5: 0, estimated: false };
  const pct = parsePctValue(pct45Input);
  if (p === s) {
    return { f3: p === 3 ? 1 : 0, f4: p === 4 ? 1 : 0, f5: p === 5 ? 1 : 0, estimated: false };
  }
  if ((p === 3 && s === 4) || (p === 4 && s === 3)) {
    let f4;
    let estimated = false;
    if (pct !== null && pct > 0 && pct < 100) {
      f4 = pct / 100;
    } else {
      f4 = p === 3 ? 0.25 : 0.75;
      estimated = true;
    }
    return { f3: 1 - f4, f4, f5: 0, estimated };
  }
  if ((p === 3 && s === 5) || (p === 5 && s === 3)) {
    const f5 = pct !== null && pct > 0 && pct < 100 ? pct / 100 : (p === 3 ? 0.25 : 0.75);
    return { f3: 1 - f5, f4: 0, f5, estimated: pct === null };
  }
  if ((p === 4 && s === 5) || (p === 5 && s === 4)) {
    const f5 = p === 4 ? 0.25 : 0.75;
    return { f3: 0, f4: 1 - f5, f5, estimated: true };
  }
  return { f3: 0, f4: 0, f5: 0, estimated: true };
}

/**
 * Derive needle-biopsy aggregate Gleason score (primary + secondary) from summed pattern mm.
 * ISUP 2019 / GUPS 2019 needle-biopsy rule:
 *  - Primary = most abundant pattern (tie-break: higher pattern).
 *  - Secondary = highest pattern present if any pattern higher than primary has > 0 mm;
 *    otherwise the second most abundant lower pattern only if it comprises >= 5% of total
 *    tumour (else secondary = primary).
 */
export function aggregateFromPatterns(mm3, mm4, mm5) {
  const total = mm3 + mm4 + mm5;
  if (total <= 0) return null;
  const entries = [
    { pat: 3, mm: mm3 },
    { pat: 4, mm: mm4 },
    { pat: 5, mm: mm5 }
  ].filter((e) => e.mm > 0);
  if (!entries.length) return null;

  // Primary: largest mm, tie-break higher pattern
  const sorted = [...entries].sort((a, b) => (b.mm - a.mm) || (b.pat - a.pat));
  const primary = sorted[0].pat;

  // Higher pattern present -> always secondary on needle biopsy regardless of extent
  const higher = entries.filter((e) => e.pat > primary).sort((a, b) => b.pat - a.pat);
  let secondary = primary;
  if (higher.length) {
    secondary = higher[0].pat;
  } else {
    // Lower pattern present -> only secondary if >= 5% of tumour (ISUP biopsy rule)
    const lower = entries.filter((e) => e.pat < primary && (e.mm / total) >= 0.05)
      .sort((a, b) => (b.mm - a.mm) || (b.pat - a.pat));
    if (lower.length) secondary = lower[0].pat;
  }

  const gg = gradeGroup(primary, secondary);
  const pct4Raw = (mm4 / total) * 100;
  const pct45Raw = ((mm4 + mm5) / total) * 100;
  return {
    primary: String(primary),
    secondary: String(secondary),
    score: primary + secondary,
    gg,
    text: gleasonText(primary, secondary),
    pct4Raw,
    pct4Rounded: roundPct5(pct4Raw),
    pct45Raw,
    pct45Rounded: roundPct5(pct45Raw),
    mm3: round1(mm3),
    mm4: round1(mm4),
    mm5: round1(mm5)
  };
}

/** Derive the stored `pct45` form value from an aggregate pattern breakdown. */
export function derivePct45Field(aggregate) {
  if (!aggregate) return '';
  if (aggregate.score === 7) return aggregate.pct4Rounded;
  if (aggregate.primary === '3' && aggregate.secondary === '3') return '';
  if (aggregate.primary === '5' && aggregate.secondary === '5') return '';
  if (aggregate.mm3 > 0) return aggregate.pct45Rounded;
  return '';
}

/**
 * Parse a linear measurement (mm) that may be either a single number ("4.5")
 * or a sum of discontinuous foci separated by "+", "," or ";" ("1.5 + 2.0", "1.2 + 0.8 + 1.5").
 * Tolerates trailing separators while typing ("1.5 + "). Rejects negative or non-numeric tokens.
 */
export function parseMmExpr(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { total: null, count: 0, parts: [], valid: true, incomplete: false };
  const incomplete = /[+,;]\s*$/.test(s);
  const cleaned = s.replace(/[+,;\s]+$/, '').trim();
  if (!cleaned) return { total: null, count: 0, parts: [], valid: false, incomplete };
  const tokens = cleaned.split(/\s*[+,;]\s*/);
  const parts = [];
  let sum = 0;
  let sawZero = false;
  for (const tok of tokens) {
    if (!tok) return { total: null, count: 0, parts: [], valid: false, incomplete };
    const stripped = tok.replace(/\s*mm$/i, '').trim();
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(stripped)) {
      return { total: null, count: 0, parts: [], valid: false, incomplete };
    }
    const n = parseFloat(stripped);
    if (!Number.isFinite(n) || n < 0) {
      return { total: null, count: 0, parts: [], valid: false, incomplete };
    }
    if (n > 0) {
      parts.push(round1(n));
      sum += n;
    } else {
      sawZero = true;
    }
  }
  if (!parts.length) {
    return { total: sawZero ? 0 : null, count: 0, parts: [], valid: true, incomplete };
  }
  return { total: round1(sum), count: parts.length, parts, valid: true, incomplete };
}

/** Normalise the inline single-core carcinoma calculator state. */
export function normaliseSingleCoreCalc(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    coreMm: String(r.coreMm ?? '').trim(),
    gp3Mm: String(r.gp3Mm ?? '').trim(),
    gp4Mm: String(r.gp4Mm ?? '').trim(),
    gp5Mm: String(r.gp5Mm ?? '').trim(),
    discontinuous: !!r.discontinuous
  };
}

/**
 * Calculate Gleason score, Grade Group, % GP4/5 (5% increments), total tumour mm,
 * % of core involved, and discontinuous foci for one individual core from its
 * core length (mm) and Gleason pattern 3 / 4 / 5 linear extents (mm, supporting sums).
 */
export function tallySingleCore(raw, fallbackCoreMm = null) {
  const r = normaliseSingleCoreCalc(raw);
  const active = r.coreMm !== '' || r.gp3Mm !== '' || r.gp4Mm !== '' || r.gp5Mm !== '' || r.discontinuous;
  if (!active) {
    return {
      active: false,
      raw: r,
      coreLen: fallbackCoreMm !== null && fallbackCoreMm > 0 ? round1(fallbackCoreMm) : null,
      usedFallbackCoreMm: fallbackCoreMm !== null && fallbackCoreMm > 0,
      mm3: 0,
      mm4: 0,
      mm5: 0,
      hasTumour: false,
      totalTumourMm: null,
      pctCore: null,
      exceedsCore: false,
      aggregate: null,
      pct45Field: '',
      discontinuous: false,
      autoDiscontinuous: false,
      fociCount: 0,
      patternParts: [],
      invalidFields: []
    };
  }

  const cExpr = parseMmExpr(r.coreMm);
  const p3 = parseMmExpr(r.gp3Mm);
  const p4 = parseMmExpr(r.gp4Mm);
  const p5 = parseMmExpr(r.gp5Mm);

  const invalidFields = [];
  if (!cExpr.valid) invalidFields.push('Core mm');
  if (!p3.valid) invalidFields.push('GP3 mm');
  if (!p4.valid) invalidFields.push('GP4 mm');
  if (!p5.valid) invalidFields.push('GP5 mm');

  let coreLen = null;
  let usedFallbackCoreMm = false;
  if (cExpr.valid && cExpr.total !== null && cExpr.total > 0) {
    coreLen = cExpr.total;
  } else if (r.coreMm === '' && fallbackCoreMm !== null && Number.isFinite(fallbackCoreMm) && fallbackCoreMm > 0) {
    coreLen = round1(fallbackCoreMm);
    usedFallbackCoreMm = true;
  }

  const mm3 = p3.valid && p3.total !== null ? p3.total : 0;
  const mm4 = p4.valid && p4.total !== null ? p4.total : 0;
  const mm5 = p5.valid && p5.total !== null ? p5.total : 0;
  const totalSum = mm3 + mm4 + mm5;
  const hasTumour = totalSum > 0;
  const totalTumourMm = hasTumour ? round1(totalSum) : null;
  const aggregate = hasTumour ? aggregateFromPatterns(mm3, mm4, mm5) : null;
  const pct45Field = derivePct45Field(aggregate);
  const fociCount = p3.count + p4.count + p5.count;
  const autoDiscontinuous = p3.count >= 2 || p4.count >= 2 || p5.count >= 2;
  const discontinuous = !!r.discontinuous || autoDiscontinuous;
  const pctCore = coreLen !== null && coreLen > 0 && totalTumourMm !== null && totalTumourMm > 0
    ? Math.min(100, Math.max(1, Math.round((totalTumourMm / coreLen) * 100)))
    : null;
  const exceedsCore = coreLen !== null && coreLen > 0 && totalTumourMm !== null && totalTumourMm > coreLen;

  const patternParts = [];
  if (hasTumour) {
    for (const [pat, mm] of [[3, mm3], [4, mm4], [5, mm5]]) {
      if (mm > 0) patternParts.push({ pat, mm: round1(mm), pct: Math.round((mm / totalSum) * 100) });
    }
  }

  return {
    active: true,
    raw: r,
    coreLen,
    usedFallbackCoreMm,
    mm3: round1(mm3),
    mm4: round1(mm4),
    mm5: round1(mm5),
    hasTumour,
    totalTumourMm,
    pctCore,
    exceedsCore,
    aggregate,
    pct45Field,
    discontinuous,
    autoDiscontinuous,
    fociCount,
    patternParts,
    invalidFields
  };
}

/** Convert an active single-core calculator state into a core-by-core table row. */
export function singleCoreToRow(raw, fallbackCoreMm = null) {
  const sc = tallySingleCore(raw, fallbackCoreMm);
  return normaliseCoreRow({
    lengthMm: sc.raw.coreMm || (sc.coreLen !== null ? fmtNum(sc.coreLen) : ''),
    tumourMm: sc.totalTumourMm !== null ? fmtNum(sc.totalTumourMm) : '',
    grade: sc.aggregate ? `${sc.aggregate.primary}+${sc.aggregate.secondary}` : 'Benign',
    pct4: sc.aggregate && sc.aggregate.score === 7 ? sc.aggregate.pct4Rounded : '',
    gp3Mm: sc.raw.gp3Mm,
    gp4Mm: sc.raw.gp4Mm,
    gp5Mm: sc.raw.gp5Mm,
    discontinuous: sc.discontinuous
  });
}

/** Plain view model for the inline single-core carcinoma calculator in `src/app.js`. */
export function singleCoreCalcView(values) {
  const fallbackCoreMm = num(values?.totalCoreMm);
  const sc = tallySingleCore(values?.singleCoreCalc, fallbackCoreMm);
  const coresTot = num(values?.coresTotal);
  const coresPos = num(values?.coresPositive);
  const multiPositive = coresPos !== null && coresPos > 1;
  const multiCoreContainer = coresTot !== null && coresTot > 1;

  if (!sc.active || (!sc.hasTumour && !sc.invalidFields.length)) {
    return {
      state: 'empty',
      tumourText: '–',
      pctCoreText: '–',
      gradeText: '–',
      pct4Text: '–',
      breakdownText: '',
      warningText: '',
      containerNote: '',
      multiPosNote: '',
      discontinuous: sc.discontinuous,
      canPushRow: false
    };
  }

  if (sc.invalidFields.length) {
    return {
      state: 'error',
      tumourText: '–',
      pctCoreText: '–',
      gradeText: '–',
      pct4Text: '–',
      breakdownText: '',
      warningText: `Check numeric format in ${sc.invalidFields.join(', ')} (use numbers or sums such as 1.5 + 2).`,
      containerNote: '',
      multiPosNote: '',
      discontinuous: sc.discontinuous,
      canPushRow: false
    };
  }

  const tumourText = sc.totalTumourMm !== null && sc.coreLen !== null
    ? `${fmtNum(sc.totalTumourMm)} / ${fmtNum(sc.coreLen)} mm`
    : sc.totalTumourMm !== null ? `${fmtNum(sc.totalTumourMm)} mm` : '–';
  const pctCoreText = sc.pctCore !== null
    ? (sc.exceedsCore ? `>100%` : `${sc.pctCore}%`)
    : '–';
  const gradeText = sc.aggregate ? sc.aggregate.text : '–';
  const pct4Text = sc.aggregate && sc.aggregate.score === 7 && sc.aggregate.pct4Rounded
    ? `${sc.aggregate.pct4Rounded}%`
    : sc.aggregate && sc.aggregate.mm3 > 0 && sc.aggregate.pct45Rounded
      ? `${sc.aggregate.pct45Rounded}%`
      : '–';
  const breakdownText = sc.patternParts.map((p) => `GP${p.pat} ${fmtNum(p.mm)} mm (${p.pct}%)`).join(' · ');
  const warningText = sc.exceedsCore
    ? `Tumour length (${fmtNum(sc.totalTumourMm)} mm) exceeds core length (${fmtNum(sc.coreLen)} mm).`
    : '';
  let containerNote = '';
  if (multiCoreContainer && !multiPositive && fallbackCoreMm !== null && fallbackCoreMm > 0 && sc.coreLen !== null && round1(fallbackCoreMm) !== round1(sc.coreLen) && sc.totalTumourMm !== null) {
    const cPct = Math.min(100, Math.max(1, Math.round((sc.totalTumourMm / fallbackCoreMm) * 100)));
    containerNote = `Container total: ${fmtNum(sc.totalTumourMm)} / ${fmtNum(fallbackCoreMm)} mm (${cPct}%).`;
  }
  const multiPosNote = multiPositive
    ? 'Multiple positive cores in this container — click "+ Add to core table" to aggregate across cores.'
    : '';

  return {
    state: sc.exceedsCore ? 'warn' : 'positive',
    tumourText,
    pctCoreText,
    gradeText,
    pct4Text,
    breakdownText,
    warningText,
    containerNote,
    multiPosNote,
    discontinuous: sc.discontinuous,
    canPushRow: sc.hasTumour
  };
}

/** Normalise one raw core row into a clean object. */
export function normaliseCoreRow(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    lengthMm: String(r.lengthMm ?? '').trim(),
    tumourMm: String(r.tumourMm ?? '').trim(),
    grade: CORE_GRADES.includes(r.grade) ? r.grade : 'Benign',
    pct4: String(r.pct4 ?? '').trim(),
    gp3Mm: String(r.gp3Mm ?? '').trim(),
    gp4Mm: String(r.gp4Mm ?? '').trim(),
    gp5Mm: String(r.gp5Mm ?? '').trim(),
    discontinuous: !!r.discontinuous
  };
}

/** True when a row has any user-entered content (non-empty length, tumour, pattern mm, or non-Benign grade). */
export function isCoreRowActive(row) {
  const r = normaliseCoreRow(row);
  return r.lengthMm !== '' || r.tumourMm !== '' || r.grade !== 'Benign' || r.pct4 !== ''
    || r.gp3Mm !== '' || r.gp4Mm !== '' || r.gp5Mm !== '' || r.discontinuous;
}

/**
 * Tally all per-core rows for one specimen container.
 * Supports both quick per-core entry (including summed foci like "1.5 + 2")
 * and per-core pattern-length entry (gp3Mm / gp4Mm / gp5Mm).
 * Discontinuous foci are summed (excluding intervening benign tissue).
 */
export function tallyContainer(rawRows) {
  const list = Array.isArray(rawRows) ? rawRows.map(normaliseCoreRow) : [];
  const rowViews = list.map((r) => {
    const cExpr = parseMmExpr(r.lengthMm);
    const coreLen = cExpr.valid && cExpr.total !== null && cExpr.total > 0 ? cExpr.total : null;
    const hasPatternMm = r.gp3Mm !== '' || r.gp4Mm !== '' || r.gp5Mm !== '';
    if (hasPatternMm) {
      const sc = tallySingleCore({
        coreMm: r.lengthMm,
        gp3Mm: r.gp3Mm,
        gp4Mm: r.gp4Mm,
        gp5Mm: r.gp5Mm,
        discontinuous: r.discontinuous
      });
      const parsed = sc.aggregate
        ? { primary: parseInt(sc.aggregate.primary, 10), secondary: parseInt(sc.aggregate.secondary, 10), gg: sc.aggregate.gg, score: sc.aggregate.score }
        : null;
      return {
        active: isCoreRowActive(r),
        coreLen: sc.coreLen,
        tumLen: sc.totalTumourMm,
        pctCore: sc.pctCore,
        exceedsCore: sc.exceedsCore,
        hasPatternMm: true,
        mm3: sc.mm3,
        mm4: sc.mm4,
        mm5: sc.mm5,
        parsed,
        grade: parsed ? `${parsed.primary}+${parsed.secondary}` : 'Benign',
        pct4: sc.aggregate && sc.aggregate.score === 7 ? sc.aggregate.pct4Rounded : '',
        discontinuous: sc.discontinuous,
        invalid: sc.invalidFields.length > 0
      };
    }
    const tExpr = parseMmExpr(r.tumourMm);
    const tumLen = tExpr.valid && tExpr.total !== null && tExpr.total > 0 ? tExpr.total : null;
    const parsed = parseGrade(r.grade);
    const discontinuous = !!r.discontinuous || (tExpr.valid && tExpr.count >= 2);
    const pctCore = coreLen !== null && coreLen > 0 && tumLen !== null && tumLen > 0
      ? Math.min(100, Math.max(1, Math.round((tumLen / coreLen) * 100)))
      : null;
    const exceedsCore = coreLen !== null && coreLen > 0 && tumLen !== null && tumLen > coreLen;
    return {
      active: isCoreRowActive(r),
      coreLen,
      tumLen,
      pctCore,
      exceedsCore,
      hasPatternMm: false,
      mm3: 0,
      mm4: 0,
      mm5: 0,
      parsed,
      grade: r.grade,
      pct4: r.pct4,
      discontinuous,
      invalid: !cExpr.valid || !tExpr.valid
    };
  });

  const activeRows = rowViews.filter((rv) => rv.active);
  if (!activeRows.length) {
    return {
      active: false,
      coresTotal: 0,
      coresPositive: 0,
      totalCoreMm: null,
      totalTumourMm: null,
      maxTumourMm: null,
      pctTissue: null,
      aggregate: null,
      highestCore: null,
      heterogeneous: false,
      hasDiscontinuous: false,
      estimatedPct4: false,
      perCoreLines: [],
      rowViews
    };
  }

  let totalCoreMm = 0;
  let hasAnyCoreLen = false;
  let totalTumourMm = 0;
  let hasAnyTumourLen = false;
  let maxTumourMm = null;
  let coresPositive = 0;
  let mm3 = 0;
  let mm4 = 0;
  let mm5 = 0;
  let estimatedPct4 = false;
  let hasDiscontinuous = false;
  let highestCore = null;
  const distinctGrades = new Set();
  const perCoreLines = [];

  activeRows.forEach((rv, idx) => {
    const { coreLen, tumLen, parsed } = rv;
    const isPos = !!parsed || (tumLen !== null && tumLen > 0);

    if (coreLen !== null && coreLen > 0) {
      totalCoreMm += coreLen;
      hasAnyCoreLen = true;
    }
    if (isPos) {
      coresPositive++;
      if (rv.discontinuous) hasDiscontinuous = true;
      if (tumLen !== null && tumLen > 0) {
        totalTumourMm += tumLen;
        hasAnyTumourLen = true;
        if (maxTumourMm === null || tumLen > maxTumourMm) maxTumourMm = tumLen;
      }
      if (parsed) {
        distinctGrades.add(`${parsed.primary}+${parsed.secondary}`);
        if (rv.hasPatternMm && (rv.mm3 + rv.mm4 + rv.mm5) > 0) {
          mm3 += rv.mm3;
          mm4 += rv.mm4;
          mm5 += rv.mm5;
        } else {
          const weight = (tumLen !== null && tumLen > 0) ? tumLen : 1;
          const frac = patternFractions(parsed.primary, parsed.secondary, rv.pct4);
          if (frac.estimated && parsed.score === 7) estimatedPct4 = true;
          mm3 += weight * frac.f3;
          mm4 += weight * frac.f4;
          mm5 += weight * frac.f5;
        }
        if (!highestCore || parsed.gg > highestCore.gg || (parsed.gg === highestCore.gg && parsed.score > highestCore.score)) {
          highestCore = { ...parsed, coreIndex: idx + 1, text: gleasonText(parsed.primary, parsed.secondary) };
        }
      }
      // Build concise per-core description for optional breakdown
      const bits = [];
      if (parsed) {
        const gLabel = `${parsed.primary}+${parsed.secondary}=${parsed.score} (GG${parsed.gg}${parsed.score === 7 && rv.pct4 ? `, ${formatPct(rv.pct4)} pattern 4` : ''})`;
        bits.push(gLabel);
      } else {
        bits.push('adenocarcinoma');
      }
      if (tumLen !== null && tumLen > 0 && coreLen !== null && coreLen > 0) {
        const corePct = rv.pctCore ?? Math.min(100, Math.max(1, Math.round((tumLen / coreLen) * 100)));
        bits.push(`${fmtNum(tumLen)} mm of ${fmtNum(coreLen)} mm (${corePct}%)`);
      } else if (tumLen !== null && tumLen > 0) {
        bits.push(`${fmtNum(tumLen)} mm`);
      }
      if (rv.discontinuous) bits.push('discontinuous foci summed');
      perCoreLines.push(`Core ${idx + 1}: ${bits.join(', ')}`);
    } else if (coreLen !== null && coreLen > 0) {
      perCoreLines.push(`Core ${idx + 1}: benign (${fmtNum(coreLen)} mm)`);
    }
  });

  const aggregate = coresPositive > 0 ? aggregateFromPatterns(mm3, mm4, mm5) : null;
  const pctTissue = hasAnyCoreLen && totalCoreMm > 0 && hasAnyTumourLen
    ? Math.min(100, totalTumourMm > 0 ? Math.max(1, Math.round((totalTumourMm / totalCoreMm) * 100)) : 0)
    : null;
  const heterogeneous = coresPositive > 1 && (distinctGrades.size > 1 || (!!aggregate && !!highestCore && highestCore.gg !== aggregate.gg));

  return {
    active: true,
    coresTotal: activeRows.length,
    coresPositive,
    totalCoreMm: hasAnyCoreLen ? round1(totalCoreMm) : null,
    totalTumourMm: hasAnyTumourLen ? round1(totalTumourMm) : null,
    maxTumourMm: maxTumourMm !== null ? round1(maxTumourMm) : null,
    pctTissue,
    aggregate,
    highestCore,
    heterogeneous,
    hasDiscontinuous,
    estimatedPct4,
    perCoreLines,
    rowViews
  };
}

/**
 * Engine `derive(values, changedId)` hook for `prostate_biopsy`.
 * Runs after edits to:
 *  - `coreEntries` (core-by-core container calculator)
 *  - `singleCoreCalc` (inline individual-core carcinoma calculator)
 *  - `totalCoreMm`, `totalTumourMm`, `extentMm` (live % core tissue auto-calculation)
 * Manual edits to `pctTissue` or other container fields remain untouched.
 */
export function deriveProstate(values, changedId) {
  if (changedId === 'coreEntries') {
    const t = tallyContainer(values.coreEntries);
    if (!t.active) return {};
    const patch = {
      coresTotal: String(t.coresTotal)
    };
    if (t.totalCoreMm !== null) patch.totalCoreMm = fmtNum(t.totalCoreMm);

    if (t.coresPositive > 0) {
      patch.category = 'Adenocarcinoma';
      patch.coresPositive = String(t.coresPositive);
      if (t.totalTumourMm !== null) patch.totalTumourMm = fmtNum(t.totalTumourMm);
      if (t.maxTumourMm !== null) patch.extentMm = fmtNum(t.maxTumourMm);
      if (t.pctTissue !== null) patch.pctTissue = String(t.pctTissue);
      if (t.aggregate) {
        patch.primary = t.aggregate.primary;
        patch.secondary = t.aggregate.secondary;
        patch.pct45 = derivePct45Field(t.aggregate);
      }
      patch.discontinuousFoci = t.hasDiscontinuous ? 'Present (foci summed)' : 'Absent';
    } else {
      if (values.category === 'Adenocarcinoma') patch.category = 'Benign';
      patch.coresPositive = '0';
      patch.totalTumourMm = '';
      patch.extentMm = '';
      patch.pctTissue = '';
      patch.discontinuousFoci = 'Absent';
    }
    return patch;
  }

  if (changedId === 'singleCoreCalc') {
    const fallbackCoreMm = num(values.totalCoreMm);
    const sc = tallySingleCore(values.singleCoreCalc, fallbackCoreMm);
    if (!sc.active || sc.invalidFields.length) return {};
    const coresTot = num(values.coresTotal);
    const coresPos = num(values.coresPositive);
    const isSingleCoreContainer = coresTot === null || coresTot <= 1;
    const isSinglePosCore = coresPos === null || coresPos <= 1;
    const patch = {};

    if (sc.raw.coreMm !== '' && sc.coreLen !== null && isSingleCoreContainer) {
      patch.totalCoreMm = fmtNum(sc.coreLen);
    }
    if (sc.hasTumour && isSinglePosCore) {
      patch.category = 'Adenocarcinoma';
      patch.coresPositive = '1';
      patch.totalTumourMm = fmtNum(sc.totalTumourMm);
      patch.extentMm = fmtNum(sc.totalTumourMm);
      const denom = isSingleCoreContainer ? sc.coreLen : (fallbackCoreMm ?? sc.coreLen);
      if (denom !== null && denom > 0) {
        patch.pctTissue = String(Math.min(100, Math.max(1, Math.round((sc.totalTumourMm / denom) * 100))));
      }
      if (sc.aggregate) {
        patch.primary = sc.aggregate.primary;
        patch.secondary = sc.aggregate.secondary;
        patch.pct45 = sc.pct45Field;
      }
      patch.discontinuousFoci = sc.discontinuous ? 'Present (foci summed)' : 'Absent';
    }
    return patch;
  }

  if (changedId === 'totalCoreMm' || changedId === 'totalTumourMm' || changedId === 'extentMm') {
    if (values.category !== 'Adenocarcinoma') return {};
    const cLen = num(values.totalCoreMm);
    if (cLen === null || cLen <= 0) return {};
    const coresPos = num(values.coresPositive);
    const singlePos = coresPos === null || coresPos <= 1;
    const totTum = num(values.totalTumourMm);
    const ext = num(values.extentMm);
    let tLen = null;
    if (changedId === 'extentMm' && totTum === null) {
      if (singlePos && ext !== null && ext > 0) tLen = ext;
    } else if (totTum !== null && totTum > 0) {
      tLen = totTum;
    } else if (singlePos && ext !== null && ext > 0) {
      tLen = ext;
    }
    if (tLen === null) return {};
    return {
      pctTissue: String(Math.min(100, Math.max(1, Math.round((tLen / cLen) * 100))))
    };
  }

  return {};
}

/** Plain view model for the inline calculator summary bar in `src/app.js`. */
export function prostateCalcView(values) {
  const t = tallyContainer(values?.coreEntries);
  if (!t.active) {
    return {
      state: 'empty',
      coresTotal: 0,
      coresText: '–',
      lengthText: '–',
      extentText: '–',
      pctText: '–',
      gradeText: '–',
      pct4Text: '–',
      heterogeneous: false,
      heteroNote: '',
      rowViews: t.rowViews
    };
  }
  const coresText = `${t.coresPositive} / ${t.coresTotal}`;
  const lengthText = t.totalTumourMm !== null && t.totalCoreMm !== null
    ? `${fmtNum(t.totalTumourMm)} / ${fmtNum(t.totalCoreMm)} mm`
    : t.totalTumourMm !== null ? `${fmtNum(t.totalTumourMm)} mm tumour`
      : t.totalCoreMm !== null ? `${fmtNum(t.totalCoreMm)} mm total` : '–';
  const extentText = t.maxTumourMm !== null ? `${fmtNum(t.maxTumourMm)} mm` : '–';
  const pctText = t.pctTissue !== null ? `${t.pctTissue}%` : '–';
  const gradeText = t.aggregate ? t.aggregate.text : (t.coresPositive === 0 ? 'Benign' : '–');
  const pct4Text = t.aggregate && t.aggregate.score === 7 && t.aggregate.pct4Rounded
    ? `${t.aggregate.pct4Rounded}%${t.estimatedPct4 ? ' (est.)' : ''}`
    : t.aggregate && t.aggregate.mm3 > 0 && t.aggregate.pct45Rounded
      ? `${t.aggregate.pct45Rounded}%`
      : '–';
  let heteroNote = '';
  if (t.heterogeneous && t.aggregate && t.highestCore) {
    heteroNote = t.highestCore.gg !== t.aggregate.gg
      ? `Heterogeneous cores: container aggregate is ${t.aggregate.text}, while Core ${t.highestCore.coreIndex} has ${t.highestCore.text}.`
      : `Multiple Gleason patterns across cores (container aggregate ${t.aggregate.text}).`;
  }
  return {
    state: t.coresPositive > 0 ? 'positive' : 'benign',
    coresTotal: t.coresTotal,
    coresText,
    lengthText,
    extentText,
    pctText,
    gradeText,
    pct4Text,
    heterogeneous: t.heterogeneous,
    heteroNote,
    rowViews: t.rowViews
  };
}

/** Helper: is IDC-P present (supports both CAP values and legacy "Present"). */
export function isIdcpPresent(val) {
  return typeof val === 'string' && val.startsWith('Present');
}

/** Roll up systematic, MRI-targeted, and overall metrics across all parts of a case. */
export function summariseProstateCase(parts) {
  const coreCount = (p) => {
    const n = num(p.values.coresTotal);
    return n === null || n < 1 ? 1 : Math.round(n);
  };
  const posCount = (p) => {
    const total = coreCount(p);
    const n = num(p.values.coresPositive);
    if (n === null) return Math.min(1, total);
    return Math.max(0, Math.min(Math.round(n), total));
  };

  const summariseGroup = (groupParts) => {
    let totalCores = 0;
    let positiveCores = 0;
    let totalCoreMm = 0;
    let hasCoreMm = false;
    let totalTumourMm = 0;
    let hasTumourMm = false;
    let maxTumourMm = null;
    let mm3 = 0;
    let mm4 = 0;
    let mm5 = 0;
    let highest = null;
    const positiveLabels = [];

    for (const p of groupParts) {
      const s = p.values;
      totalCores += coreCount(p);
      const t = tallyContainer(s.coreEntries);
      const sc = tallySingleCore(s.singleCoreCalc, num(s.totalCoreMm));
      const cLen = num(s.totalCoreMm) ?? t.totalCoreMm ?? (sc.active ? sc.coreLen : null);
      if (cLen !== null && cLen > 0) {
        totalCoreMm += cLen;
        hasCoreMm = true;
      }
      if (s.category !== 'Adenocarcinoma') continue;
      positiveLabels.push(p.label);
      positiveCores += posCount(p);

      const tLen = num(s.totalTumourMm) ?? t.totalTumourMm ?? num(s.extentMm);
      const mLen = num(s.extentMm) ?? t.maxTumourMm;
      if (tLen !== null && tLen > 0) {
        totalTumourMm += tLen;
        hasTumourMm = true;
      }
      if (mLen !== null && mLen > 0 && (maxTumourMm === null || mLen > maxTumourMm)) {
        maxTumourMm = mLen;
      }

      // Highest grade: consider both container grade and individual calculator cores
      const gg = gradeGroup(s.primary, s.secondary);
      const score = parseInt(s.primary, 10) + parseInt(s.secondary, 10);
      if (gg !== null && (!highest || gg > highest.gg || (gg === highest.gg && score > highest.score))) {
        highest = { primary: String(s.primary), secondary: String(s.secondary), gg, score, text: gleasonText(s.primary, s.secondary) };
      }
      if (t.highestCore && (!highest || t.highestCore.gg > highest.gg || (t.highestCore.gg === highest.gg && t.highestCore.score > highest.score))) {
        highest = { primary: String(t.highestCore.primary), secondary: String(t.highestCore.secondary), gg: t.highestCore.gg, score: t.highestCore.score, text: t.highestCore.text };
      }

      // Global length-weighted pattern mm
      if (t.active && t.aggregate) {
        mm3 += t.aggregate.mm3;
        mm4 += t.aggregate.mm4;
        mm5 += t.aggregate.mm5;
      } else if (sc.hasTumour && sc.aggregate && posCount(p) <= 1 && sc.aggregate.primary === String(s.primary) && sc.aggregate.secondary === String(s.secondary)) {
        mm3 += sc.mm3;
        mm4 += sc.mm4;
        mm5 += sc.mm5;
      } else {
        const w = (tLen !== null && tLen > 0) ? tLen : 1;
        const frac = patternFractions(s.primary, s.secondary, s.pct45);
        mm3 += w * frac.f3;
        mm4 += w * frac.f4;
        mm5 += w * frac.f5;
      }
    }

    const global = positiveLabels.length ? aggregateFromPatterns(mm3, mm4, mm5) : null;
    const overallPct = hasCoreMm && totalCoreMm > 0 && hasTumourMm
      ? Math.min(100, totalTumourMm > 0 ? Math.max(1, Math.round((totalTumourMm / totalCoreMm) * 100)) : 0)
      : null;

    return {
      parts: groupParts,
      totalCores,
      positiveCores,
      positiveLabels,
      totalCoreMm: hasCoreMm ? round1(totalCoreMm) : null,
      totalTumourMm: hasTumourMm ? round1(totalTumourMm) : null,
      maxTumourMm: maxTumourMm !== null ? round1(maxTumourMm) : null,
      overallPct,
      highest,
      global
    };
  };

  const adequate = parts.filter((p) => p.values.category !== 'Inadequate');
  const inadequate = parts.filter((p) => p.values.category === 'Inadequate').map((p) => p.label);
  const targetedParts = adequate.filter((p) => p.values.samplingType === 'MRI-targeted');
  const systematicParts = adequate.filter((p) => p.values.samplingType !== 'MRI-targeted');

  return {
    adequate,
    inadequate,
    overall: summariseGroup(adequate),
    systematic: summariseGroup(systematicParts),
    targeted: summariseGroup(targetedParts),
    hasTargeted: targetedParts.length > 0,
    hasSystematic: systematicParts.length > 0,
    hasExtendedMetrics: adequate.some((p) => {
      const s = p.values;
      return s.samplingType === 'MRI-targeted'
        || num(s.totalCoreMm) !== null
        || num(s.totalTumourMm) !== null
        || tallyContainer(s.coreEntries).active;
    })
  };
}
