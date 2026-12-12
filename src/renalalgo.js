/**
 * Pure, zero-DOM Medical Renal & Banff 2022/2024 Allograft Diagnostic Algorithm Engine
 * and Layout-B Slide-over Drawer Adapter (`renal_biopsy`).
 *
 * Single source of truth shared between:
 *   - `generators/renal_biopsy.js` (Oxford T/C validation, Banff discordance checks, canonical score joining)
 *   - `src/algodrawer.js`          (5-gate Native Funnel, 4-gate Banff Allograft Funnel, 5-group Discriminator Matrix, Queue Hold)
 *
 * Strictly panel-safe vs report-safe: textbook rules, cut-offs, citations, and exclusion logic
 * live only on `funnelSteps`, `matrixCards`, and `checks` — never in generated report prose.
 */

import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export { resolveAtlasTarget };

export const BANFF_SCORE_FIELDS = Object.freeze([
  'banff_i',
  'banff_t',
  'banff_v',
  'banff_g',
  'banff_ptc',
  'banff_c4d',
  'banff_cg',
  'banff_ci',
  'banff_ct',
  'banff_cv',
  'banff_ah',
  'banff_ti',
  'banff_iifta',
  'banff_pvl',
]);

export const SRC = Object.freeze({
  oxford: { label: 'Oxford MEST-C (Trimarchi 2017)', url: 'https://pubmed.ncbi.nlm.nih.gov/28341274/' },
  isnRps: { label: 'ISN/RPS 2018 Lupus Nephritis', url: 'https://pubmed.ncbi.nlm.nih.gov/29459092/' },
  rpsDm: { label: 'RPS Diabetic Nephropathy (Tervaert 2010)', url: 'https://pubmed.ncbi.nlm.nih.gov/20167701/' },
  banff: { label: 'Banff 2022 Allograft Classification', url: 'https://pubmed.ncbi.nlm.nih.gov/38176608/' },
  mgrs: { label: 'IKMG MGRS Consensus (Leung 2019)', url: 'https://pubmed.ncbi.nlm.nih.gov/30679385/' },
});

// ---------- small pure value readers ----------

const str = (x) => String(x ?? '').trim();
const arr = (x) => (Array.isArray(x) ? x.filter(Boolean) : (x !== undefined && x !== null && x !== '' ? [x] : []));
const intVal = (x) => {
  const s = str(x);
  if (!s) return null;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
};
const numVal = (x) => {
  const s = str(x);
  if (!s) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
};
const fmtPct = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10));

const IF_INTENSITY_MAP = Object.freeze({
  Negative: 0,
  Trace: 0.5,
  '1+': 1,
  '2+': 2,
  '3+': 3,
});

export function ifGradeNum(val) {
  const s = str(val);
  return Object.prototype.hasOwnProperty.call(IF_INTENSITY_MAP, s) ? IF_INTENSITY_MAP[s] : null;
}

export function isAllograftContext(v = {}) {
  return /transplant|allograft/i.test(str(v.biopsyContext));
}

export function joinBanffScores(v = {}) {
  return BANFF_SCORE_FIELDS.map((fid) => str(v[fid]).replace(/\.+$/, '')).filter(Boolean).join(' ');
}

/**
 * Derive live Oxford MEST-C components (`S`, `T`, `C`) and adequacy from recorded counts & IFTA %.
 */
export function deriveOxfordFromCounts(values = {}) {
  const v = values || {};
  const glomTotal = intVal(v.glomTotal);
  const glomGlobalScl = intVal(v.glomGlobalScl);
  const glomSegScl = intVal(v.glomSegScl);
  const glomCrescents = intVal(v.glomCrescents);
  const iftaPct = numVal(v.iftaPct);

  const oxfordAdequate = glomTotal !== null ? glomTotal >= 8 : null;
  const derivedS = glomSegScl !== null ? (glomSegScl > 0 ? 'S1' : 'S0') : '';
  const derivedT = iftaPct !== null
    ? (iftaPct <= 25 ? 'T0' : (iftaPct <= 50 ? 'T1' : 'T2'))
    : '';

  const crescentPct = (glomTotal !== null && glomTotal > 0 && glomCrescents !== null)
    ? (glomCrescents / glomTotal) * 100
    : null;
  const derivedC = glomCrescents !== null
    ? (glomCrescents === 0
      ? 'C0'
      : (crescentPct !== null ? (crescentPct < 25 ? 'C1' : 'C2') : ''))
    : '';

  const curT = str(v.oxfordT);
  const curC = str(v.oxfordC);
  const mismatchT = Boolean(derivedT && /^T[012]$/.test(curT) && curT !== derivedT);
  const mismatchC = Boolean(derivedC && /^C[012]$/.test(curC) && curC !== derivedC);

  const syncPatch = {};
  if (derivedT) syncPatch.oxfordT = derivedT;
  if (derivedC) syncPatch.oxfordC = derivedC;

  return {
    glomTotal,
    glomGlobalScl,
    glomSegScl,
    glomCrescents,
    iftaPct,
    oxfordAdequate,
    crescentPct,
    derivedS,
    derivedT,
    derivedC,
    mismatchT,
    mismatchC,
    syncPatch,
  };
}

function parseBanffTokenNum(raw, prefix) {
  const s = str(raw);
  if (!s) return null;
  const re = new RegExp(`^${prefix}([0-3])(?:[ab])?$`, 'i');
  const m = s.match(re);
  if (!m) return null;
  return parseInt(m[1], 10);
}

function parseFreeTextBanff(text, tokenPrefix) {
  const s = str(text);
  if (!s) return null;
  const escaped = tokenPrefix.replace('-', '\\-');
  const re = new RegExp(`(?:^|\\s)${escaped}([0-3])([ab])?(?=\\s|,|;|$)`, 'i');
  const m = s.match(re);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (tokenPrefix.toLowerCase() === 'cg' && n === 0) return 0;
  return n;
}

/**
 * Deterministically classify Banff 2022/2024 Allograft adequacy, AMR (Active vs Chronic active),
 * TCMR (Borderline, Acute IA/IB/IIA/IIB/III, Chronic active TCMR), BK polyomavirus, and CNI toxicity.
 */
export function classifyBanffAllograft(values = {}) {
  const v = values || {};
  const glomTotal = intVal(v.glomTotal);
  const arteriesCount = intVal(v.arteriesCount);
  const free = str(v.banffScores);

  const readScore = (fid, prefix) => {
    const direct = parseBanffTokenNum(v[fid], prefix);
    if (direct !== null) return direct;
    return parseFreeTextBanff(free, prefix);
  };

  const i = readScore('banff_i', 'i');
  const t = readScore('banff_t', 't');
  const vScore = readScore('banff_v', 'v');
  const g = readScore('banff_g', 'g');
  const ptc = readScore('banff_ptc', 'ptc');

  let c4d = readScore('banff_c4d', 'C4d');
  if (c4d === null && str(v.ifC4d) && str(v.ifC4d) !== 'Not performed') {
    const m = str(v.ifC4d).match(/C4d([0-3])/i);
    if (m) c4d = parseInt(m[1], 10);
  }

  const cgRaw = str(v.banff_cg) || ((free.match(/(?:^|\s)(cg(?:0|1a|1b|1|2|3))(?=\s|,|;|$)/i) || [])[1] || '');
  const cg = cgRaw
    ? (/^cg0$/i.test(cgRaw) ? 0 : (/^cg1/i.test(cgRaw) ? 1 : parseBanffTokenNum(cgRaw, 'cg')))
    : null;

  const ci = readScore('banff_ci', 'ci');
  const ct = readScore('banff_ct', 'ct');
  const cv = readScore('banff_cv', 'cv');
  const ah = readScore('banff_ah', 'ah');
  const ti = readScore('banff_ti', 'ti');
  const iifta = readScore('banff_iifta', 'i-IFTA');
  const pvl = readScore('banff_pvl', 'pvl');

  const dsaStatus = str(v.dsaStatus) || 'Not known / pending';
  const dsaPositive = dsaStatus === 'DSA positive';

  // Gate 1: Banff Adequacy
  let adequacy = 'Unrecorded';
  if (glomTotal !== null || arteriesCount !== null) {
    if (glomTotal !== null && glomTotal < 7) {
      adequacy = 'Unsatisfactory (< 7 glomeruli)';
    } else if (arteriesCount !== null && arteriesCount === 0) {
      adequacy = 'Unsatisfactory (0 arteries)';
    } else if (glomTotal !== null && glomTotal >= 10 && arteriesCount !== null && arteriesCount >= 2) {
      adequacy = 'Satisfactory (>= 10 glomeruli & >= 2 arteries)';
    } else if (glomTotal !== null && glomTotal >= 7 && (arteriesCount === null || arteriesCount >= 1)) {
      adequacy = 'Minimal / marginal (7-9 glomeruli or 1 artery)';
    } else {
      adequacy = 'Minimal / marginal';
    }
  }

  // Gate 2: Microvascular Inflammation, C4d & Chronic Active AMR
  const hasMviInputs = g !== null || ptc !== null;
  const mviSum = (g ?? 0) + (ptc ?? 0);
  const mviThresholdMet = hasMviInputs && mviSum >= 2;
  const c4dPositiveIf = c4d !== null && c4d >= 2;
  const c4dPositiveIhc = c4d !== null && c4d >= 1;
  const hasTma = str(v.lmPattern) === 'Thrombotic microangiopathy (fibrin thrombi / mesangiolysis)'
    || arr(v.vascularFindings).includes('Intraluminal thrombi / mucoid intimal hyperplasia');

  // Banff 2022 AMR: C4d >= 2 (IF/IHC) or C4d1 (IHC / with MVI or DSA) or MVI (g + ptc >= 2)
  const antibodyInteraction = c4dPositiveIf || (c4d === 1 && (dsaPositive || mviSum >= 1)) || mviThresholdMet;
  const cgPositive = cg !== null && cg > 0;

  let amrCategory = '';
  let amrPrimaryDx = '';
  if (cgPositive && (antibodyInteraction || dsaPositive || mviSum >= 1)) {
    amrCategory = 'Chronic active AMR';
    amrPrimaryDx = 'Allograft: Chronic active antibody-mediated rejection (Banff Category 2)';
  } else if (antibodyInteraction && (mviThresholdMet || c4dPositiveIf || c4dPositiveIhc || hasTma || dsaPositive)) {
    amrCategory = 'Active AMR';
    amrPrimaryDx = 'Allograft: Active antibody-mediated rejection (AMR, Banff Category 2)';
  } else if (cgPositive) {
    amrCategory = 'Chronic AMR / transplant glomerulopathy (cg > 0)';
    amrPrimaryDx = 'Allograft: Chronic active antibody-mediated rejection (Banff Category 2)';
  }

  // Gate 3: Tubulointerstitial & Arterial TCMR (Banff 2022)
  let tcmrGrade = '';
  let tcmrPrimaryDx = '';
  if (vScore === 3) {
    tcmrGrade = 'Acute TCMR Grade III';
    tcmrPrimaryDx = 'Allograft: Acute T-cell-mediated rejection (TCMR, Banff Category 4)';
  } else if (vScore === 2) {
    tcmrGrade = 'Acute TCMR Grade IIB';
    tcmrPrimaryDx = 'Allograft: Acute T-cell-mediated rejection (TCMR, Banff Category 4)';
  } else if (vScore === 1) {
    tcmrGrade = 'Acute TCMR Grade IIA';
    tcmrPrimaryDx = 'Allograft: Acute T-cell-mediated rejection (TCMR, Banff Category 4)';
  } else if ((i ?? 0) >= 2 && t === 3) {
    tcmrGrade = 'Acute TCMR Grade IB';
    tcmrPrimaryDx = 'Allograft: Acute T-cell-mediated rejection (TCMR, Banff Category 4)';
  } else if ((i ?? 0) >= 2 && t === 2) {
    tcmrGrade = 'Acute TCMR Grade IA';
    tcmrPrimaryDx = 'Allograft: Acute T-cell-mediated rejection (TCMR, Banff Category 4)';
  } else if ((vScore === null || vScore === 0) && ((i === 1 && (t ?? 0) >= 1) || ((i ?? 0) >= 2 && t === 1))) {
    tcmrGrade = 'Borderline suspicious for acute TCMR';
    tcmrPrimaryDx = 'Allograft: Borderline changes suspicious for acute TCMR (Banff Category 3)';
  }

  const chronicActiveTcmr = (iifta ?? 0) >= 2 && (t ?? 0) >= 2 && (ti === null || ti >= 2);
  if (!tcmrPrimaryDx && chronicActiveTcmr) {
    tcmrGrade = 'Chronic active TCMR';
    tcmrPrimaryDx = 'Allograft: Chronic active T-cell-mediated rejection (Banff Category 4)';
  }

  // Gate 4: BK Polyomavirus & CNI Toxicity
  const tubs = arr(v.tubularFindings);
  const vascs = arr(v.vascularFindings);
  const sv40Pos = /^Positive/i.test(str(v.sv40Ihc));
  const bkPositive = sv40Pos || (pvl ?? 0) >= 1 || tubs.includes('Basophilic ground-glass intranuclear viral inclusions');
  const cniSuggested = (ah ?? 0) >= 2
    || tubs.includes('Isometric proximal tubular cytoplasmic vacuolation')
    || vascs.includes('Nodular peripheral medial arteriolar hyalinosis');

  const allNegativeRecorded = (
    i === 0
    && t === 0
    && (vScore === 0 || vScore === null)
    && (g === 0 || g === null)
    && (ptc === 0 || ptc === null)
    && (c4d === 0 || c4d === null)
    && (cg === 0 || cg === null)
    && !chronicActiveTcmr
    && !bkPositive
  );

  const mixedRejection = Boolean(amrPrimaryDx && tcmrPrimaryDx && /^Acute TCMR|^Chronic active TCMR/.test(tcmrGrade));

  let derivedPrimaryDx = '';
  let headline = '';
  if (mixedRejection) {
    derivedPrimaryDx = amrPrimaryDx;
    headline = `Mixed ${amrCategory} + ${tcmrGrade}`;
  } else if (amrPrimaryDx) {
    derivedPrimaryDx = amrPrimaryDx;
    headline = amrCategory;
  } else if (tcmrPrimaryDx && /^Acute TCMR/.test(tcmrGrade)) {
    derivedPrimaryDx = tcmrPrimaryDx;
    headline = tcmrGrade;
  } else if (chronicActiveTcmr) {
    derivedPrimaryDx = 'Allograft: Chronic active T-cell-mediated rejection (Banff Category 4)';
    headline = 'Chronic active TCMR';
  } else if (tcmrPrimaryDx) {
    derivedPrimaryDx = tcmrPrimaryDx;
    headline = tcmrGrade;
  } else if (bkPositive) {
    derivedPrimaryDx = 'Allograft: Polyomavirus (BK) nephropathy';
    headline = `BK polyomavirus nephropathy${pvl !== null ? ` (Banff pvl${pvl})` : ''}`;
  } else if (cniSuggested) {
    derivedPrimaryDx = 'Allograft: Calcineurin inhibitor (CNI) nephrotoxicity';
    headline = 'Calcineurin inhibitor (CNI) nephrotoxicity features';
  } else if (allNegativeRecorded) {
    derivedPrimaryDx = 'Allograft: No evidence of rejection (Banff Category 1)';
    headline = 'No evidence of rejection (Banff Category 1)';
  }

  return {
    scores: { i, t, v: vScore, g, ptc, c4d, cg, cgRaw, ci, ct, cv, ah, ti, iifta, pvl },
    joinedScores: joinBanffScores(v) || free,
    adequacy,
    hasMviInputs,
    mviSum,
    mviThresholdMet,
    c4dPositiveIf,
    c4dPositiveIhc,
    cgPositive,
    dsaStatus,
    dsaPositive,
    amrCategory,
    amrPrimaryDx,
    tcmrGrade,
    tcmrPrimaryDx,
    chronicActiveTcmr,
    bkPositive,
    cniSuggested,
    allNegativeRecorded,
    mixedRejection,
    derivedPrimaryDx,
    headline,
  };
}

// ---------- 5-Group Live Discriminator Matrix ----------

export const RENAL_MATRIX_GROUPS = Object.freeze([
  {
    id: 'nephritic_ic',
    label: 'IgA, Lupus & Immune-Complex GN',
    shortLabel: 'IgA / Lupus / IC',
    title: 'IgA nephropathy, Lupus nephritis, Post-infectious GN, Immune-complex MPGN & C3 glomerulopathy',
    entities: Object.freeze([
      'IgA nephropathy',
      'Lupus nephritis (ISN/RPS)',
      'Post-infectious / infection-related glomerulonephritis',
      'Immune complex-mediated MPGN / C3 glomerulopathy',
      'C3 glomerulopathy (C3GN / dense deposit disease)',
    ]),
  },
  {
    id: 'nephrotic_podo',
    label: 'Membranous, MCD, FSGS & Diabetic',
    shortLabel: 'MN / Podocyte / DM',
    title: 'Membranous nephropathy, Minimal change disease, FSGS, Diabetic nephropathy & Thin GBM / Alport',
    entities: Object.freeze([
      'Membranous nephropathy (PLA2R-associated / secondary)',
      'Minimal change disease',
      'Focal segmental glomerulosclerosis (FSGS)',
      'Diabetic nephropathy (RPS)',
      'Thin basement membrane lesion / Alport spectrum',
    ]),
  },
  {
    id: 'crescentic_vasc',
    label: 'ANCA, Anti-GBM & TMA',
    shortLabel: 'ANCA / Anti-GBM / TMA',
    title: 'Pauci-immune ANCA crescentic GN, Anti-GBM GN, Thrombotic microangiopathy & Arterionephrosclerosis',
    entities: Object.freeze([
      'Pauci-immune crescentic glomerulonephritis (ANCA-associated)',
      'Anti-GBM glomerulonephritis',
      'Thrombotic microangiopathy (TMA)',
      'Hypertensive arterionephrosclerosis',
    ]),
  },
  {
    id: 'paraprotein_ti',
    label: 'Amyloid, MGRS, Cast, ATN & AIN',
    shortLabel: 'Amyloid / MGRS / TI',
    title: 'Renal amyloidosis, Monoclonal Ig deposition / PGNMID, Light-chain cast nephropathy, ATN & AIN',
    entities: Object.freeze([
      'Renal amyloidosis (AL / AA)',
      'Monoclonal immunoglobulin deposition disease / PGNMID (MGRS)',
      'Light chain cast nephropathy / MGRS',
      'Acute tubular injury / necrosis (ATN)',
      'Acute tubulointerstitial nephritis (AIN)',
    ]),
  },
  {
    id: 'allograft',
    label: 'Banff 2022 Allograft & BK/CNI',
    shortLabel: 'Banff Allograft',
    title: 'Banff 2022 Category 1-4 Allograft Rejection, BK Polyomavirus Nephropathy & CNI Nephrotoxicity',
    entities: Object.freeze([
      'Allograft: No evidence of rejection (Banff Category 1)',
      'Allograft: Active antibody-mediated rejection (AMR, Banff Category 2)',
      'Allograft: Chronic active antibody-mediated rejection (Banff Category 2)',
      'Allograft: Borderline changes suspicious for acute TCMR (Banff Category 3)',
      'Allograft: Acute T-cell-mediated rejection (TCMR, Banff Category 4)',
      'Allograft: Chronic active T-cell-mediated rejection (Banff Category 4)',
      'Allograft: Polyomavirus (BK) nephropathy',
      'Allograft: Calcineurin inhibitor (CNI) nephrotoxicity',
    ]),
  },
]);

function groupForEntity(entity) {
  for (const grp of RENAL_MATRIX_GROUPS) {
    if (grp.entities.includes(entity)) return grp.id;
  }
  return 'nephritic_ic';
}

function readIfSummaryFlags(v = {}) {
  const igg = ifGradeNum(v.ifIgG);
  const iga = ifGradeNum(v.ifIgA);
  const igm = ifGradeNum(v.ifIgM);
  const c3 = ifGradeNum(v.ifC3);
  const c1q = ifGradeNum(v.ifC1q);
  const kappa = ifGradeNum(v.ifKappa);
  const lambda = ifGradeNum(v.ifLambda);
  const anyReactant = [igg, iga, igm, c3, c1q, kappa, lambda].some((x) => x !== null);
  const pat = str(v.ifPattern);

  const posReactants = [igg, iga, igm, c3, c1q].filter((x) => x !== null && x >= 1).length;
  const fullHouse = pat === 'Full-house mesangial and capillary-wall (IgG, IgA, IgM, C3, C1q)'
    || (posReactants >= 4 && (c1q ?? 0) >= 1);
  const igaDominant = pat === 'Mesangial IgA-dominant / co-dominant (granular)'
    || ((iga ?? 0) >= 2 && (iga ?? 0) >= (igg ?? 0) && !fullHouse);
  const linearIgg = pat === 'Linear glomerular basement membrane (IgG)';
  const pauciImmune = pat === 'Negative / pauci-immune'
    || (anyReactant && [igg, iga, igm, c3, c1q].every((x) => x === null || x <= 0.5));
  const c3Dominant = pat === 'C3-dominant (>= 2 intensities above immunoglobulins)'
    || ((c3 ?? 0) >= 2 && [igg, iga, igm].every((x) => (c3 ?? 0) - (x ?? 0) >= 2) && [igg, iga, igm].some((x) => x !== null));
  const capLoop = pat === 'Granular capillary-loop (subepithelial)';
  const igMpgn = pat === 'Granular mesangial and capillary-wall Ig-mediated MPGN';
  const pseudoLinear = pat === 'Linear pseudo-accentuation of GBM and tubular basement membranes';

  const lcDelta = (kappa !== null && lambda !== null) ? Math.abs(kappa - lambda) : 0;
  const lcRestricted = pat === 'Monotypic light-chain restriction (kappa or lambda)' || lcDelta >= 2;
  const kappaRestricted = kappa !== null && lambda !== null && (kappa - lambda) >= 2;
  const lambdaRestricted = kappa !== null && lambda !== null && (lambda - kappa) >= 2;

  return {
    igg,
    iga,
    igm,
    c3,
    c1q,
    kappa,
    lambda,
    anyReactant,
    pat,
    fullHouse,
    igaDominant,
    linearIgg,
    pauciImmune,
    c3Dominant,
    capLoop,
    igMpgn,
    pseudoLinear,
    lcDelta,
    lcRestricted,
    kappaRestricted,
    lambdaRestricted,
  };
}

function buildAllMatrixCards(v = {}, ifFlags, ox, banff, effectiveEntity) {
  const lm = str(v.lmPattern);
  const tubs = arr(v.tubularFindings);
  const vascs = arr(v.vascularFindings);
  const deps = arr(v.emDeposits);
  const fpe = str(v.emFootProcess);
  const gbm = str(v.emGbm);
  const congoPos = /^Positive/i.test(str(v.congoRed));
  const congoNeg = str(v.congoRed) === 'Negative';
  const pla2rPos = /^Positive/i.test(str(v.pla2r));
  const crescents = intVal(v.glomCrescents);
  const necrosis = intVal(v.glomNecrosis);
  const segScl = intVal(v.glomSegScl);
  const hasImmuneDeps = deps.some((d) => /electron-dense|hump|ribbon/i.test(d) && !/^No electron-dense/i.test(d));
  const noImmuneDeps = deps.includes('No electron-dense immune-type deposits');

  const card = (groupId, entity, gradeLabel, criteria, atlasTarget, extraPatch = {}) => ({
    groupId,
    entity,
    gradeLabel,
    criteria,
    atlasTarget,
    isSelected: effectiveEntity === entity,
    choosePatch: {
      primaryDx: entity,
      ...extraPatch,
    },
  });

  const tri = (condPos, condNeg) => (condPos ? 1 : (condNeg ? -1 : 0));

  return [
    // Group 1: nephritic_ic
    card('nephritic_ic', 'IgA nephropathy', 'Oxford MEST-C', [
      { label: 'Mesangial IgA-dominant IF', state: tri(ifFlags.igaDominant, ifFlags.pauciImmune || ifFlags.linearIgg || ifFlags.fullHouse) },
      { label: 'Mesangial proliferative LM', state: tri(lm === 'Mesangial proliferative' || tubs.includes('Erythrocyte casts'), lm === 'Amorphous Congo-red positive amyloid deposits') },
      { label: 'Mesangial EM deposits', state: tri(deps.includes('Mesangial / paramesangial electron-dense deposits'), noImmuneDeps) },
    ], { fieldId: 'primaryDx', groupHeading: 'IgA nephropathy (Oxford MEST-C)' }),

    card('nephritic_ic', 'Lupus nephritis (ISN/RPS)', 'ISN/RPS Class I-VI · NIH AI/CI', [
      { label: 'Full-house IF (IgG/IgA/IgM/C3/C1q)', state: tri(ifFlags.fullHouse, ifFlags.pauciImmune || ifFlags.linearIgg) },
      { label: 'Endocapillary / wire-loop / crescentic LM', state: tri(lm === 'Endocapillary proliferative / exudative' || lm === 'Membranoproliferative (lobular with GBM double contours)' || lm === 'Crescentic / necrotising glomerulonephritis', false) },
      { label: 'Subendothelial deposits + TRI on EM', state: tri(deps.includes('Endothelial tubuloreticular inclusions') || deps.includes('Subendothelial electron-dense deposits'), noImmuneDeps) },
    ], { fieldId: 'primaryDx', groupHeading: 'Lupus nephritis (ISN/RPS 2018)' }),

    card('nephritic_ic', 'Post-infectious / infection-related glomerulonephritis', 'Endocapillary + subepithelial humps', [
      { label: 'Exudative endocapillary proliferation', state: tri(lm === 'Endocapillary proliferative / exudative', lm === 'Normocellular / minimal change') },
      { label: 'C3 / granular IgG IF', state: tri(ifFlags.c3Dominant || ifFlags.capLoop || (ifFlags.c3 ?? 0) >= 2, ifFlags.pauciImmune || ifFlags.linearIgg) },
      { label: 'Large subepithelial humps on EM', state: tri(deps.includes('Large subepithelial hump-like deposits'), noImmuneDeps) },
    ], { fieldId: 'primaryDx', groupHeading: 'IgA nephropathy (Oxford MEST-C)' }),

    card('nephritic_ic', 'Immune complex-mediated MPGN / C3 glomerulopathy', 'Lobular + GBM double contours', [
      { label: 'MPGN double-contour LM', state: tri(lm === 'Membranoproliferative (lobular with GBM double contours)' || gbm === 'Double contours with mesangial / cellular interposition', lm === 'Normocellular / minimal change') },
      { label: 'Granular Ig + C3 capillary-wall IF', state: tri(ifFlags.igMpgn || ((ifFlags.igg ?? 0) >= 2 && (ifFlags.c3 ?? 0) >= 2 && !ifFlags.fullHouse), ifFlags.pauciImmune || ifFlags.c3Dominant) },
      { label: 'Subendothelial EM deposits', state: tri(deps.includes('Subendothelial electron-dense deposits'), noImmuneDeps) },
    ], { fieldId: 'primaryDx', groupHeading: 'Lupus nephritis (ISN/RPS 2018)' }),

    card('nephritic_ic', 'C3 glomerulopathy (C3GN / dense deposit disease)', 'C3-dominant (>= 2 grades > Ig)', [
      { label: 'C3-dominant IF (>= 2 above Ig)', state: tri(ifFlags.c3Dominant, ifFlags.pauciImmune || ifFlags.linearIgg || ifFlags.igaDominant || ifFlags.fullHouse) },
      { label: 'Mesangial / MPGN LM', state: tri(lm === 'Membranoproliferative (lobular with GBM double contours)' || lm === 'Mesangial proliferative', false) },
      { label: 'Ribbon DDD or C3GN deposits on EM', state: tri(deps.includes('Intramembranous ribbon-like dense transformation') || deps.includes('Mesangial / paramesangial electron-dense deposits'), noImmuneDeps) },
    ], { fieldId: 'primaryDx', groupHeading: 'IgA nephropathy (Oxford MEST-C)' }),

    // Group 2: nephrotic_podo
    card('nephrotic_podo', 'Membranous nephropathy (PLA2R-associated / secondary)', 'PLA2R / Antigen-typed', [
      { label: 'Granular capillary-loop IgG IF', state: tri(ifFlags.capLoop || ((ifFlags.igg ?? 0) >= 2 && !ifFlags.fullHouse && !ifFlags.linearIgg), ifFlags.pauciImmune || ifFlags.linearIgg || ifFlags.igaDominant) },
      { label: 'Capillary-wall thickening / spikes', state: tri(lm === 'Membranous (diffuse capillary-wall thickening / spikes)' || gbm === 'Subepithelial spikes and intramembranous incorporation', false) },
      { label: 'Subepithelial EM deposits / PLA2R+', state: tri(deps.includes('Subepithelial discrete electron-dense deposits') || pla2rPos, noImmuneDeps) },
    ], { fieldId: 'primaryDx', groupHeading: 'Membranous nephropathy' }),

    card('nephrotic_podo', 'Minimal change disease', 'Diffuse podocyte FPE · LM normal', [
      { label: 'Normocellular glomeruli, no segmental sclerosis', state: tri(lm === 'Normocellular / minimal change' && (segScl === null || segScl === 0), (segScl ?? 0) > 0 || (crescents ?? 0) > 0 || ( lm && lm !== 'Normocellular / minimal change')) },
      { label: 'Negative / pauci-immune IF', state: tri(ifFlags.pauciImmune, ifFlags.igaDominant || ifFlags.fullHouse || ifFlags.capLoop || ifFlags.linearIgg) },
      { label: 'Diffuse foot process effacement, no deposits', state: tri(fpe === 'Extensive / diffuse effacement' && !hasImmuneDeps, fpe === 'Preserved' || hasImmuneDeps) },
    ], { fieldId: 'primaryDx', groupHeading: 'FSGS & diabetic nephropathy' }),

    card('nephrotic_podo', 'Focal segmental glomerulosclerosis (FSGS)', 'Columbia classification', [
      { label: 'Segmental sclerosis / tuft collapse', state: tri(lm === 'Focal segmental glomerulosclerosis / collapse' || (segScl ?? 0) > 0, false) },
      { label: 'Negative / non-specific trapping on IF', state: tri(ifFlags.pauciImmune, ifFlags.igaDominant || ifFlags.fullHouse || ifFlags.capLoop || ifFlags.linearIgg) },
      { label: 'Foot process effacement without immune deposits', state: tri((fpe === 'Extensive / diffuse effacement' || fpe === 'Focal / segmental effacement') && !hasImmuneDeps, hasImmuneDeps) },
    ], { fieldId: 'primaryDx', groupHeading: 'FSGS & diabetic nephropathy' }),

    card('nephrotic_podo', 'Diabetic nephropathy (RPS)', 'RPS Class I-IV', [
      { label: 'Kimmelstiel-Wilson nodules / mesangial expansion', state: tri(lm === 'Nodular glomerulosclerosis (Kimmelstiel-Wilson)' || gbm === 'Diffusely thickened lamina densa', congoPos) },
      { label: 'Afferent & efferent arteriolar hyalinosis', state: tri(vascs.includes('Arteriolar hyalinosis (afferent / efferent)'), false) },
      { label: 'Linear pseudo-accentuation on IF', state: tri(ifFlags.pseudoLinear || ifFlags.pauciImmune, ifFlags.fullHouse || ifFlags.igaDominant || ifFlags.lcRestricted) },
    ], { fieldId: 'primaryDx', groupHeading: 'FSGS & diabetic nephropathy' }),

    card('nephrotic_podo', 'Thin basement membrane lesion / Alport spectrum', 'COL4 lamina densa EM', [
      { label: 'Normocellular LM +/- foam cells / RBC casts', state: tri(lm === 'Normocellular / minimal change' || tubs.includes('Foam cells in interstitium') || tubs.includes('Erythrocyte casts'), lm === 'Crescentic / necrotising glomerulonephritis') },
      { label: 'Negative immunofluorescence', state: tri(ifFlags.pauciImmune, hasImmuneDeps || ifFlags.igaDominant || ifFlags.fullHouse) },
      { label: 'Thinned or basket-weave lamina densa on EM', state: tri(gbm === 'Uniformly attenuated / thinned lamina densa' || gbm === 'Irregular splitting and basket-weave lamination of lamina densa', gbm === 'Diffusely thickened lamina densa' || hasImmuneDeps) },
    ], { fieldId: 'primaryDx', groupHeading: 'FSGS & diabetic nephropathy' }),

    // Group 3: crescentic_vasc
    card('crescentic_vasc', 'Pauci-immune crescentic glomerulonephritis (ANCA-associated)', 'Urgent RPGN · Pauci-immune', [
      { label: 'Crescents and/or fibrinoid tuft necrosis', state: tri(lm === 'Crescentic / necrotising glomerulonephritis' || (crescents ?? 0) > 0 || (necrosis ?? 0) > 0, crescents === 0 && necrosis === 0 && Boolean(lm && lm !== 'Crescentic / necrotising glomerulonephritis')) },
      { label: 'Pauci-immune / negative IF', state: tri(ifFlags.pauciImmune, ifFlags.linearIgg || ifFlags.fullHouse || ifFlags.igaDominant || ifFlags.capLoop) },
      { label: 'Absence of immune-type EM deposits', state: tri(noImmuneDeps, hasImmuneDeps) },
    ], { fieldId: 'primaryDx', groupHeading: 'IgA nephropathy (Oxford MEST-C)' }),

    card('crescentic_vasc', 'Anti-GBM glomerulonephritis', 'Urgent RPGN · Linear IgG', [
      { label: 'Linear GBM IgG on IF', state: tri(ifFlags.linearIgg, Boolean(ifFlags.pat && !ifFlags.linearIgg)) },
      { label: 'Necrotising and crescentic GN', state: tri(lm === 'Crescentic / necrotising glomerulonephritis' || (crescents ?? 0) > 0 || (necrosis ?? 0) > 0, false) },
      { label: 'No discrete immune-complex deposits on EM', state: tri(noImmuneDeps, hasImmuneDeps) },
    ], { fieldId: 'lupusClass', groupHeading: 'Crescents & chronicity' }),

    card('crescentic_vasc', 'Thrombotic microangiopathy (TMA)', 'Microthrombi / mesangiolysis', [
      { label: 'Capillary fibrin thrombi / mesangiolysis', state: tri(lm === 'Thrombotic microangiopathy (fibrin thrombi / mesangiolysis)' || vascs.includes('Intraluminal thrombi / mucoid intimal hyperplasia'), false) },
      { label: 'Subendothelial electron-lucent widening on EM', state: tri(gbm === 'Subendothelial widening by electron-lucent fluffy material', hasImmuneDeps) },
      { label: 'Negative immune-complex IF', state: tri(ifFlags.pauciImmune, ifFlags.fullHouse || ifFlags.igaDominant || ifFlags.linearIgg) },
    ], { fieldId: 'primaryDx', groupHeading: 'Thrombotic microangiopathy (TMA)' }),

    card('crescentic_vasc', 'Hypertensive arterionephrosclerosis', 'Arteriosclerosis & ischaemic obsolescence', [
      { label: 'Fibrointimal arterial thickening / hyalinosis', state: tri(vascs.includes('Fibrointimal thickening (arteriosclerosis)') || vascs.includes('Arteriolar hyalinosis (afferent / efferent)'), vascs.includes('Unremarkable arteries and arterioles')) },
      { label: 'Global glomerulosclerosis & cortical IFTA', state: tri((ox.glomGlobalScl ?? 0) > 0 || (ox.iftaPct ?? 0) >= 10, false) },
      { label: 'Negative immune deposits on IF / EM', state: tri(ifFlags.pauciImmune || noImmuneDeps, hasImmuneDeps || ifFlags.fullHouse || ifFlags.igaDominant) },
    ], { fieldId: 'primaryDx', groupHeading: 'FSGS & diabetic nephropathy' }),

    // Group 4: paraprotein_ti
    card('paraprotein_ti', 'Renal amyloidosis (AL / AA)', 'Congo red + · 8-12 nm fibrils', [
      { label: 'Congo red apple-green birefringence', state: tri(congoPos || lm === 'Amorphous Congo-red positive amyloid deposits', congoNeg) },
      { label: 'Non-branching 8-12 nm fibrils on EM', state: tri(deps.includes('Randomly oriented non-branching 8-12 nm amyloid fibrils'), noImmuneDeps) },
      { label: 'Kappa or lambda restriction (AL) or AA', state: tri(ifFlags.lcRestricted || str(v.amyloidSubtyping) === 'AA amyloidosis', false) },
    ], { fieldId: 'primaryDx', groupHeading: 'Renal amyloidosis (AL / AA)' }),

    card('paraprotein_ti', 'Monoclonal immunoglobulin deposition disease / PGNMID (MGRS)', 'Monotypic Ig · Congo red negative', [
      { label: 'Monotypic kappa or lambda restriction on IF', state: tri(ifFlags.lcRestricted, ifFlags.pauciImmune) },
      { label: 'Congo red negative (non-amyloid)', state: tri(congoNeg, congoPos) },
      { label: 'Powdery LRI/TBM or organised / MPGN deposits', state: tri(deps.includes('Punctate powdery deposits along lamina rara interna / TBM') || deps.includes('Organised microtubular / fingerprint / crystalline deposits') || lm === 'Nodular glomerulosclerosis (Kimmelstiel-Wilson)' || lm === 'Membranoproliferative (lobular with GBM double contours)', noImmuneDeps) },
    ], { fieldId: 'primaryDx', groupHeading: 'Renal amyloidosis (AL / AA)' }),

    card('paraprotein_ti', 'Light chain cast nephropathy / MGRS', 'Fractured casts · LC-restricted', [
      { label: 'Fractured polychromatophilic casts + giant cells', state: tri(tubs.includes('Fractured polychromatophilic casts with cellular reaction'), false) },
      { label: 'Kappa or lambda cast/tubular restriction', state: tri(ifFlags.lcRestricted, ifFlags.pauciImmune) },
      { label: 'Tubulointerstitial / cast-predominant LM', state: tri(lm === 'Tubulointerstitial / cast-predominant injury' || tubs.includes('Acute tubular epithelial injury / simplification'), false) },
    ], { fieldId: 'primaryDx', groupHeading: 'Renal amyloidosis (AL / AA)' }),

    card('paraprotein_ti', 'Acute tubular injury / necrosis (ATN)', 'Tubular epithelial simplification', [
      { label: 'Tubular epithelial flattening / simplification', state: tri(tubs.includes('Acute tubular epithelial injury / simplification'), false) },
      { label: 'Spared normocellular glomeruli', state: tri(lm === 'Tubulointerstitial / cast-predominant injury' || lm === 'Normocellular / minimal change', (crescents ?? 0) > 0 || hasImmuneDeps) },
      { label: 'Negative glomerular IF', state: tri(ifFlags.pauciImmune, ifFlags.fullHouse || ifFlags.igaDominant || ifFlags.linearIgg) },
    ], null),

    card('paraprotein_ti', 'Acute tubulointerstitial nephritis (AIN)', 'Interstitial oedema, eosinophils & tubulitis', [
      { label: 'Interstitial oedema & eosinophil-rich infiltrate', state: tri(tubs.includes('Interstitial oedema and eosinophil-rich infiltrate'), false) },
      { label: 'Lymphocytic tubulitis (native cortex)', state: tri(tubs.includes('Lymphocytic tubulitis'), isAllograftContext(v)) },
      { label: 'Unremarkable glomeruli & negative IF', state: tri(ifFlags.pauciImmune || lm === 'Tubulointerstitial / cast-predominant injury', hasImmuneDeps || ifFlags.fullHouse) },
    ], null),

    // Group 5: allograft
    card('allograft', 'Allograft: No evidence of rejection (Banff Category 1)', 'Banff Category 1', [
      { label: 'No tubulitis or arteritis (i0 t0 v0)', state: tri(banff.scores.i === 0 && banff.scores.t === 0 && (banff.scores.v === 0 || banff.scores.v === null), Boolean(banff.tcmrPrimaryDx)) },
      { label: 'No MVI or C4d (g0 ptc0 C4d0)', state: tri((banff.scores.g ?? 0) === 0 && (banff.scores.ptc ?? 0) === 0 && (banff.scores.c4d ?? 0) === 0 && banff.scores.i !== null, Boolean(banff.amrPrimaryDx)) },
      { label: 'SV40 / pvl0 negative', state: tri(!banff.bkPositive && (banff.scores.pvl === 0 || str(v.sv40Ihc) === 'Negative'), banff.bkPositive) },
    ], { fieldId: 'banffScores', groupHeading: 'Acute T-cell-mediated rejection (i, t, v)' }, { biopsyContext: 'Transplant allograft kidney biopsy (Banff)' }),

    card('allograft', 'Allograft: Active antibody-mediated rejection (AMR, Banff Category 2)', 'Banff Category 2 · cg0', [
      { label: 'Microvascular inflammation (g + ptc >= 2)', state: tri(banff.mviThresholdMet, banff.hasMviInputs && banff.mviSum === 0 && !banff.c4dPositiveIhc) },
      { label: 'PTC C4d+ or DSA positive', state: tri(banff.c4dPositiveIf || banff.c4dPositiveIhc || banff.dsaPositive, banff.scores.c4d === 0 && str(v.dsaStatus) === 'DSA negative') },
      { label: 'No chronic GBM double contours (cg0)', state: tri(banff.scores.cg === 0, banff.cgPositive) },
    ], { fieldId: 'banffScores', groupHeading: 'Antibody-mediated rejection (g, ptc, C4d, cg)' }, { biopsyContext: 'Transplant allograft kidney biopsy (Banff)' }),

    card('allograft', 'Allograft: Chronic active antibody-mediated rejection (Banff Category 2)', 'Banff Category 2 · cg1a-3', [
      { label: 'Transplant glomerulopathy (cg > 0)', state: tri(banff.cgPositive, banff.scores.cg === 0) },
      { label: 'Active MVI (g + ptc >= 2) or C4d+', state: tri(banff.mviThresholdMet || banff.c4dPositiveIf || banff.c4dPositiveIhc, banff.hasMviInputs && banff.mviSum === 0 && banff.scores.c4d === 0) },
      { label: 'DSA / antibody interaction', state: tri(banff.dsaPositive || banff.c4dPositiveIf || banff.mviThresholdMet, false) },
    ], { fieldId: 'banffScores', groupHeading: 'Antibody-mediated rejection (g, ptc, C4d, cg)' }, { biopsyContext: 'Transplant allograft kidney biopsy (Banff)' }),

    card('allograft', 'Allograft: Borderline changes suspicious for acute TCMR (Banff Category 3)', 'Banff Category 3', [
      { label: 'Sub-threshold i1 + t1-3 or i2-3 + t1', state: tri(banff.tcmrGrade === 'Borderline suspicious for acute TCMR', /^Acute TCMR/.test(banff.tcmrGrade) || (banff.scores.i === 0 && banff.scores.t === 0)) },
      { label: 'No intimal arteritis (v0)', state: tri(banff.scores.v === 0, (banff.scores.v ?? 0) >= 1) },
    ], { fieldId: 'banffScores', groupHeading: 'Acute T-cell-mediated rejection (i, t, v)' }, { biopsyContext: 'Transplant allograft kidney biopsy (Banff)' }),

    card('allograft', 'Allograft: Acute T-cell-mediated rejection (TCMR, Banff Category 4)', 'Banff Category 4 · Grade IA-III', [
      { label: 'i2-3 with t2 (IA) or t3 (IB)', state: tri((banff.scores.i ?? 0) >= 2 && (banff.scores.t ?? 0) >= 2, banff.scores.i === 0 && banff.scores.t === 0 && banff.scores.v === 0) },
      { label: 'Intimal / transmural arteritis v1-3 (IIA-III)', state: tri((banff.scores.v ?? 0) >= 1 || vascs.includes('Intimal arteritis / endarteritis'), false) },
    ], { fieldId: 'banffScores', groupHeading: 'Acute T-cell-mediated rejection (i, t, v)' }, { biopsyContext: 'Transplant allograft kidney biopsy (Banff)' }),

    card('allograft', 'Allograft: Chronic active T-cell-mediated rejection (Banff Category 4)', 'Banff Category 4 · i-IFTA >= 2', [
      { label: 'i-IFTA >= 2 (with ti >= 2)', state: tri((banff.scores.iifta ?? 0) >= 2, banff.scores.iifta === 0) },
      { label: 'Tubulitis t >= 2', state: tri((banff.scores.t ?? 0) >= 2, banff.scores.t === 0) },
    ], { fieldId: 'banffScores', groupHeading: 'Acute T-cell-mediated rejection (i, t, v)' }, { biopsyContext: 'Transplant allograft kidney biopsy (Banff)' }),

    card('allograft', 'Allograft: Polyomavirus (BK) nephropathy', 'SV40 + · Banff pvl 1-3', [
      { label: 'Nuclear SV40 IHC positive', state: tri(/^Positive/i.test(str(v.sv40Ihc)), str(v.sv40Ihc) === 'Negative' && banff.scores.pvl === 0) },
      { label: 'Banff pvl 1-3 / intranuclear inclusions', state: tri((banff.scores.pvl ?? 0) >= 1 || tubs.includes('Basophilic ground-glass intranuclear viral inclusions'), banff.scores.pvl === 0 && str(v.sv40Ihc) === 'Negative') },
    ], { fieldId: 'banffScores', groupHeading: 'BK polyomavirus nephropathy (pvl / SV40)' }, { biopsyContext: 'Transplant allograft kidney biopsy (Banff)' }),

    card('allograft', 'Allograft: Calcineurin inhibitor (CNI) nephrotoxicity', 'Isometric vacuolation · nodular ah', [
      { label: 'Isometric proximal tubular vacuolation', state: tri(tubs.includes('Isometric proximal tubular cytoplasmic vacuolation'), false) },
      { label: 'Nodular peripheral medial arteriolar hyalinosis (ah2-3)', state: tri((banff.scores.ah ?? 0) >= 2 || vascs.includes('Nodular peripheral medial arteriolar hyalinosis'), banff.scores.ah === 0) },
    ], { fieldId: 'primaryDx', groupHeading: 'Renal allograft rejection (Banff 2022) & BK polyomavirus' }, { biopsyContext: 'Transplant allograft kidney biopsy (Banff)' }),
  ];
}

function deriveNativeDiagnosis(v = {}, ifFlags, ox) {
  const lm = str(v.lmPattern);
  const tubs = arr(v.tubularFindings);
  const vascs = arr(v.vascularFindings);
  const deps = arr(v.emDeposits);
  const fpe = str(v.emFootProcess);
  const gbm = str(v.emGbm);
  const congoPos = /^Positive/i.test(str(v.congoRed));
  const crescents = intVal(v.glomCrescents) ?? 0;
  const necrosis = intVal(v.glomNecrosis) ?? 0;
  const segScl = intVal(v.glomSegScl) ?? 0;

  if (congoPos || lm === 'Amorphous Congo-red positive amyloid deposits' || deps.includes('Randomly oriented non-branching 8-12 nm amyloid fibrils')) {
    return { dx: 'Renal amyloidosis (AL / AA)', basis: 'Congo red birefringence / 8-12 nm amyloid fibrils' };
  }
  if (ifFlags.linearIgg) {
    return { dx: 'Anti-GBM glomerulonephritis', basis: 'Linear GBM IgG immunofluorescence' };
  }
  if (ifFlags.fullHouse) {
    return { dx: 'Lupus nephritis (ISN/RPS)', basis: 'Full-house granular IgG/IgA/IgM/C3/C1q immunofluorescence' };
  }
  if (ifFlags.igaDominant) {
    return { dx: 'IgA nephropathy', basis: 'Dominant/co-dominant mesangial IgA immunofluorescence' };
  }
  if (ifFlags.c3Dominant) {
    if (deps.includes('Large subepithelial hump-like deposits') && lm === 'Endocapillary proliferative / exudative') {
      return { dx: 'Post-infectious / infection-related glomerulonephritis', basis: 'Exudative endocapillary GN with C3 dominance and subepithelial humps' };
    }
    return { dx: 'C3 glomerulopathy (C3GN / dense deposit disease)', basis: 'C3-dominant immunofluorescence (>= 2 grades above immunoglobulins)' };
  }
  if (ifFlags.capLoop) {
    if (deps.includes('Large subepithelial hump-like deposits') && lm === 'Endocapillary proliferative / exudative') {
      return { dx: 'Post-infectious / infection-related glomerulonephritis', basis: 'Exudative endocapillary GN with subepithelial hump-like deposits' };
    }
    return { dx: 'Membranous nephropathy (PLA2R-associated / secondary)', basis: 'Granular capillary-loop immunofluorescence' };
  }
  if (ifFlags.lcRestricted) {
    if (tubs.includes('Fractured polychromatophilic casts with cellular reaction')) {
      return { dx: 'Light chain cast nephropathy / MGRS', basis: 'Fractured polychromatophilic casts with monotypic light-chain restriction' };
    }
    return { dx: 'Monoclonal immunoglobulin deposition disease / PGNMID (MGRS)', basis: 'Monotypic light-chain restriction without amyloid birefringence' };
  }
  if (ifFlags.igMpgn) {
    return { dx: 'Immune complex-mediated MPGN / C3 glomerulopathy', basis: 'Granular mesangial and capillary-wall Ig-mediated MPGN pattern' };
  }
  if (lm === 'Thrombotic microangiopathy (fibrin thrombi / mesangiolysis)'
    || gbm === 'Subendothelial widening by electron-lucent fluffy material'
    || vascs.includes('Intraluminal thrombi / mucoid intimal hyperplasia')) {
    return { dx: 'Thrombotic microangiopathy (TMA)', basis: 'Glomerular/arteriolar microthrombi, mesangiolysis or subendothelial electron-lucent widening' };
  }
  if (ifFlags.pseudoLinear || lm === 'Nodular glomerulosclerosis (Kimmelstiel-Wilson)') {
    return { dx: 'Diabetic nephropathy (RPS)', basis: 'Kimmelstiel-Wilson nodular glomerulosclerosis / linear GBM-TBM pseudo-accentuation' };
  }
  if (lm === 'Crescentic / necrotising glomerulonephritis' || (ifFlags.pauciImmune && (crescents > 0 || necrosis > 0))) {
    return { dx: 'Pauci-immune crescentic glomerulonephritis (ANCA-associated)', basis: 'Necrotising/crescentic glomerulonephritis with pauci-immune IF' };
  }
  if (gbm === 'Uniformly attenuated / thinned lamina densa' || gbm === 'Irregular splitting and basket-weave lamination of lamina densa') {
    return { dx: 'Thin basement membrane lesion / Alport spectrum', basis: 'Ultrastructural lamina densa attenuation / basket-weave lamination' };
  }
  if (lm === 'Membranous (diffuse capillary-wall thickening / spikes)' || gbm === 'Subepithelial spikes and intramembranous incorporation') {
    return { dx: 'Membranous nephropathy (PLA2R-associated / secondary)', basis: 'Capillary-wall thickening with subepithelial spikes' };
  }
  if (lm === 'Focal segmental glomerulosclerosis / collapse' || (ifFlags.pauciImmune && segScl > 0)) {
    return { dx: 'Focal segmental glomerulosclerosis (FSGS)', basis: 'Segmental glomerulosclerosis / collapse without immune deposits' };
  }
  if (lm === 'Normocellular / minimal change' && fpe === 'Extensive / diffuse effacement' && !deps.some((d) => /electron-dense/i.test(d) && !/^No /i.test(d))) {
    return { dx: 'Minimal change disease', basis: 'Normocellular glomeruli with negative IF and diffuse podocyte foot process effacement' };
  }
  if (tubs.includes('Fractured polychromatophilic casts with cellular reaction')) {
    return { dx: 'Light chain cast nephropathy / MGRS', basis: 'Fractured polychromatophilic tubular casts with cellular reaction' };
  }
  if (tubs.includes('Interstitial oedema and eosinophil-rich infiltrate')) {
    return { dx: 'Acute tubulointerstitial nephritis (AIN)', basis: 'Interstitial oedema with eosinophil-rich tubulointerstitial infiltrate' };
  }
  if (lm === 'Tubulointerstitial / cast-predominant injury' && tubs.includes('Acute tubular epithelial injury / simplification')) {
    return { dx: 'Acute tubular injury / necrosis (ATN)', basis: 'Acute tubular epithelial simplification with spared glomeruli' };
  }
  if (!lm && vascs.includes('Fibrointimal thickening (arteriosclerosis)') && (ox.glomGlobalScl ?? 0) > 0) {
    return { dx: 'Hypertensive arterionephrosclerosis', basis: 'Arteriosclerosis with global ischaemic glomerulosclerosis' };
  }

  return { dx: '', basis: '' };
}

function deriveDiseaseScoringSuggestions(v = {}, workingDx, ox) {
  const tot = ox.glomTotal;
  const gs = ox.glomGlobalScl;
  const ss = ox.glomSegScl ?? 0;
  const cr = ox.glomCrescents ?? 0;
  const nec = intVal(v.glomNecrosis) ?? 0;
  const lm = str(v.lmPattern);

  let suggestedLupusClass = '';
  let lupusNote = '';
  if (workingDx === 'Lupus nephritis (ISN/RPS)') {
    if (tot !== null && tot > 0 && gs !== null && (gs / tot) >= 0.9) {
      suggestedLupusClass = 'Class VI (advanced sclerosing)';
      lupusNote = `${gs}/${tot} (${Math.round((gs / tot) * 100)}%) globally sclerosed (>= 90% -> ISN/RPS Class VI).`;
    } else if (lm === 'Membranous (diffuse capillary-wall thickening / spikes)' || str(v.ifPattern) === 'Granular capillary-loop (subepithelial)') {
      suggestedLupusClass = 'Class V (membranous)';
      lupusNote = 'Subepithelial membranous pattern suggests ISN/RPS Class V (combine as Class III + V or IV + V if endocapillary lesions coexist).';
    } else if (tot !== null && tot > 0 && (cr > 0 || nec > 0 || ss > 0 || lm === 'Endocapillary proliferative / exudative' || lm === 'Crescentic / necrotising glomerulonephritis')) {
      const involved = Math.min(tot, Math.max(cr + nec, cr + ss));
      const pct = (involved / tot) * 100;
      if (pct >= 50 || lm === 'Endocapillary proliferative / exudative') {
        suggestedLupusClass = pct >= 50 ? 'Class IV (diffuse)' : 'Class III (focal)';
        lupusNote = pct >= 50
          ? `Involved glomeruli >= 50% (${fmtPct(pct)}%) -> ISN/RPS Class IV (diffuse); record NIH Activity (/24) & Chronicity (/12).`
          : 'Focal (< 50% glomeruli) vs diffuse (>= 50% glomeruli) separates Class III from Class IV; record NIH Activity (/24) & Chronicity (/12).';
      } else {
        suggestedLupusClass = 'Class III (focal)';
        lupusNote = `Recorded segmental/crescentic lesions involve ${involved}/${tot} (${fmtPct(pct)}%, < 50%) -> focal Class III unless diffuse endocapillary proliferation involves >= 50%.`;
      }
    } else if (lm === 'Mesangial proliferative') {
      suggestedLupusClass = 'Class II (mesangial proliferative)';
      lupusNote = 'Pure mesangial hypercellularity without endocapillary or subendothelial lesions fits ISN/RPS Class II.';
    }
  }

  let suggestedRpsClass = '';
  let rpsNote = '';
  if (workingDx === 'Diabetic nephropathy (RPS)') {
    if (tot !== null && tot > 0 && gs !== null && (gs / tot) > 0.5) {
      suggestedRpsClass = 'RPS Class IV (advanced diabetic glomerulosclerosis, > 50% global sclerosis)';
      rpsNote = `${gs}/${tot} (${Math.round((gs / tot) * 100)}%) globally sclerosed (> 50% -> RPS Class IV).`;
    } else if (lm === 'Nodular glomerulosclerosis (Kimmelstiel-Wilson)') {
      suggestedRpsClass = 'RPS Class III (nodular glomerulosclerosis / Kimmelstiel-Wilson)';
      rpsNote = 'At least one Kimmelstiel-Wilson nodular lesion with <= 50% global sclerosis -> RPS Class III.';
    } else if (lm === 'Mesangial proliferative') {
      suggestedRpsClass = 'RPS Class IIa (mild mesangial expansion)';
      rpsNote = 'Diffuse mesangial expansion without Kimmelstiel-Wilson nodules -> RPS Class IIa (mild, <= 25%) or Class IIb (severe, > 25%).';
    } else if (str(v.emGbm) === 'Diffusely thickened lamina densa') {
      suggestedRpsClass = 'RPS Class I (isolated GBM thickening on EM)';
      rpsNote = 'Isolated ultrastructural GBM thickening (> 395 nm F / > 430 nm M) without LM mesangial expansion -> RPS Class I.';
    }
  }

  return {
    suggestedLupusClass,
    lupusNote,
    suggestedRpsClass,
    rpsNote,
  };
}

/**
 * Main pure derivation engine for both Native Kidney and Transplant Allograft (Banff 2022/2024) biopsies.
 */
export function deriveRenalBiopsy(values = {}) {
  const v = values || {};
  const allograft = isAllograftContext(v);
  const ox = deriveOxfordFromCounts(v);
  const ifFlags = readIfSummaryFlags(v);
  const banff = classifyBanffAllograft(v);

  const nativeDer = deriveNativeDiagnosis(v, ifFlags, ox);
  const selectedDx = str(v.primaryDx);
  const derivedDx = allograft ? (banff.derivedPrimaryDx || nativeDer.dx) : nativeDer.dx;
  const effectiveEntity = derivedDx || selectedDx || 'IgA nephropathy';
  const derivationBasis = allograft
    ? (banff.headline ? `Banff 2022: ${banff.headline}` : (nativeDer.basis || ''))
    : nativeDer.basis;

  const scoring = deriveDiseaseScoringSuggestions(v, effectiveEntity, ox);

  // Pending QMH Special Stains, IHC & Electron Microscopy recommendations
  const recommendedSpecial = [];
  const recommendedIhc = [];
  const extraReasons = [];

  const hasLmRecorded = Boolean(str(v.lmPattern))
    || arr(v.tubularFindings).length > 0
    || arr(v.vascularFindings).length > 0
    || Boolean(str(v.lmSummary));
  const hasIfRecorded = Boolean(ifFlags.pat) || ifFlags.anyReactant || Boolean(str(v.ifSummary));
  const hasEmRecorded = str(v.emStatus) === 'Reported' || str(v.emStatus) === 'Not performed' || Boolean(str(v.emSummary));

  if (!hasLmRecorded) {
    recommendedSpecial.push('PAS', 'Masson trichrome', 'GMS');
  }
  const suspectAmyloidOrParaprotein = ifFlags.lcRestricted
    || str(v.lmPattern) === 'Amorphous Congo-red positive amyloid deposits'
    || str(v.lmPattern) === 'Nodular glomerulosclerosis (Kimmelstiel-Wilson)'
    || /amyloid|MGRS|Monoclonal immunoglobulin/i.test(effectiveEntity);
  if (suspectAmyloidOrParaprotein && (!v.congoRed || v.congoRed === 'Not performed')) {
    recommendedSpecial.push('Congo red');
  }

  if (allograft) {
    if ((!v.ifC4d || v.ifC4d === 'Not performed') && !str(v.banff_c4d)) {
      recommendedIhc.push('C4d');
    }
    if ((!v.sv40Ihc || v.sv40Ihc === 'Not performed') && !str(v.banff_pvl)) {
      recommendedIhc.push('SV40');
    }
    if (!hasIfRecorded && (str(v.lmPattern) || /glomerul|IgA|Membranous|Lupus|FSGS/i.test(effectiveEntity))) {
      recommendedIhc.push('IgG', 'IgA', 'IgM', 'Kappa', 'Lambda');
    }
  } else {
    if (!hasIfRecorded) {
      recommendedIhc.push('IgG', 'IgA', 'IgM', 'Kappa', 'Lambda');
    }
    if (/Membranous nephropathy/i.test(effectiveEntity) && (!v.pla2r || v.pla2r === 'Not performed')) {
      recommendedIhc.push('IgG4');
    }
    if (arr(v.tubularFindings).includes('Basophilic ground-glass intranuclear viral inclusions') && (!v.sv40Ihc || v.sv40Ihc === 'Not performed')) {
      recommendedIhc.push('SV40');
    }
  }

  if (!hasEmRecorded) {
    extraReasons.push('Electron microscopy');
  }

  // Build Funnel Steps
  const funnelSteps = [];

  if (allograft) {
    // ---------- Transplant Allograft (Banff 2022/2024) 4-Gate Funnel ----------
    const adeqSettled = ox.glomTotal !== null && intVal(v.arteriesCount) !== null;
    funnelSteps.push({
      id: 'banff_adequacy',
      title: 'Gate 1 · Banff Sampling Adequacy',
      state: adeqSettled ? 'settled' : 'next',
      summary: adeqSettled
        ? `${ox.glomTotal} glomeruli, ${intVal(v.arteriesCount)} arteries -> ${banff.adequacy}${ox.iftaPct !== null ? `; IFTA ${fmtPct(ox.iftaPct)}%` : ''}.`
        : 'Record total glomeruli and sampled arteries to establish Banff adequacy.',
      rule: 'Banff adequacy: >= 10 glomeruli and >= 2 arteries (satisfactory); 7-9 glomeruli and >= 1 artery (minimal); < 7 glomeruli or 0 arteries (unsatisfactory).',
      quickField: 'glomTotal',
      jumpField: 'arteriesCount',
      source: SRC.banff,
    });

    const amrSettled = banff.scores.g !== null && banff.scores.ptc !== null && banff.scores.c4d !== null;
    const mviText = banff.hasMviInputs ? `MVI (g + ptc) = ${banff.mviSum}${banff.mviThresholdMet ? ' (>= 2 threshold met)' : ''}` : 'MVI unrecorded';
    const c4dText = banff.scores.c4d !== null
      ? `C4d${banff.scores.c4d}${banff.c4dPositiveIf ? ' (IF/IHC positive)' : (banff.c4dPositiveIhc ? ' (IHC >= C4d1 positive; minimal if IF)' : ' (negative)')}`
      : 'C4d unrecorded';
    const cgText = banff.scores.cgRaw ? `${banff.scores.cgRaw}${banff.cgPositive ? ' (chronic GBM double contours)' : ''}` : 'cg unrecorded';

    funnelSteps.push({
      id: 'banff_amr',
      title: 'Gate 2 · Microvascular Inflammation, C4d & Chronic Active AMR',
      state: amrSettled ? 'settled' : 'next',
      summary: `${mviText}; ${c4dText}; ${cgText}; DSA: ${banff.dsaStatus}.${banff.amrCategory ? ` -> ${banff.amrCategory}.` : ''}`,
      rule: 'Active AMR: MVI (g + ptc >= 2), C4d positivity (IF >= C4d2 or IHC >= C4d1), and DSA/molecular evidence; cg > 0 upgrades to Chronic active AMR.',
      quickPills: [
        {
          id: 'amr-neg',
          label: 'g0 ptc0 C4d0 cg0',
          active: banff.scores.g === 0 && banff.scores.ptc === 0 && banff.scores.c4d === 0 && banff.scores.cg === 0,
          patch: { banff_g: 'g0', banff_ptc: 'ptc0', banff_c4d: 'C4d0', banff_cg: 'cg0' },
          toast: 'Recorded negative AMR microvascular scores',
        },
        {
          id: 'amr-mvi',
          label: 'MVI g2 + ptc2',
          active: banff.scores.g === 2 && banff.scores.ptc === 2,
          patch: { banff_g: 'g2', banff_ptc: 'ptc2' },
          toast: 'Set g2 + ptc2 (MVI = 4)',
        },
        {
          id: 'amr-c4d3',
          label: 'C4d3 +',
          active: banff.scores.c4d === 3,
          patch: { banff_c4d: 'C4d3', ifC4d: 'Diffuse > 50% PTC (C4d3)' },
          toast: 'Set diffuse C4d3 positivity',
        },
        {
          id: 'amr-cg2',
          label: 'cg2 (TG)',
          active: banff.scores.cg === 2,
          patch: { banff_cg: 'cg2' },
          toast: 'Set cg2 transplant glomerulopathy',
        },
        {
          id: 'amr-dsa-pos',
          label: 'DSA +',
          active: banff.dsaPositive,
          patch: { dsaStatus: 'DSA positive' },
          toast: 'Marked DSA positive',
        },
      ],
      quickField: 'banff_c4d',
      jumpField: 'banff_g',
      atlasTarget: { fieldId: 'banffScores', groupHeading: 'Antibody-mediated rejection (g, ptc, C4d, cg)' },
      source: SRC.banff,
    });

    const tcmrSettled = banff.scores.i !== null && banff.scores.t !== null && banff.scores.v !== null;
    const tcmrPills = [
      {
        id: 'tcmr-zero',
        label: 'i0 t0 v0',
        active: banff.scores.i === 0 && banff.scores.t === 0 && banff.scores.v === 0,
        patch: { banff_i: 'i0', banff_t: 't0', banff_v: 'v0' },
        toast: 'Set i0 t0 v0',
      },
      {
        id: 'tcmr-borderline',
        label: 'Borderline (i1 t1 v0)',
        active: banff.scores.i === 1 && banff.scores.t === 1 && (banff.scores.v ?? 0) === 0,
        patch: { banff_i: 'i1', banff_t: 't1', banff_v: 'v0' },
        toast: 'Set Borderline i1 t1 v0',
      },
      {
        id: 'tcmr-ia',
        label: 'Grade IA (i2 t2 v0)',
        active: banff.scores.i === 2 && banff.scores.t === 2 && (banff.scores.v ?? 0) === 0,
        patch: { banff_i: 'i2', banff_t: 't2', banff_v: 'v0' },
        toast: 'Set Acute TCMR Grade IA (i2 t2 v0)',
      },
      {
        id: 'tcmr-ib',
        label: 'Grade IB (i2 t3 v0)',
        active: banff.scores.i === 2 && banff.scores.t === 3 && (banff.scores.v ?? 0) === 0,
        patch: { banff_i: 'i2', banff_t: 't3', banff_v: 'v0' },
        toast: 'Set Acute TCMR Grade IB (i2 t3 v0)',
      },
      {
        id: 'tcmr-iia',
        label: 'Grade IIA (v1)',
        active: banff.scores.v === 1,
        patch: { banff_v: 'v1' },
        toast: 'Set v1 (Acute TCMR Grade IIA)',
      },
      {
        id: 'tcmr-iib',
        label: 'Grade IIB (v2)',
        active: banff.scores.v === 2,
        patch: { banff_v: 'v2' },
        toast: 'Set v2 (Acute TCMR Grade IIB)',
      },
      {
        id: 'tcmr-iii',
        label: 'Grade III (v3)',
        active: banff.scores.v === 3,
        patch: { banff_v: 'v3' },
        toast: 'Set v3 (Acute TCMR Grade III)',
      },
      {
        id: 'tcmr-ca',
        label: 'Chronic active (i-IFTA2 t2)',
        active: (banff.scores.iifta ?? 0) >= 2 && (banff.scores.t ?? 0) >= 2,
        patch: { banff_iifta: 'i-IFTA2', banff_ti: 'ti2', banff_t: 't2' },
        toast: 'Set Chronic active TCMR (i-IFTA2 ti2 t2)',
      },
    ];
    if (banff.derivedPrimaryDx) {
      tcmrPills.push({
        id: 'apply-banff-dx',
        label: 'Apply derived Banff Dx',
        active: selectedDx === banff.derivedPrimaryDx,
        patch: { primaryDx: banff.derivedPrimaryDx },
        toast: `Applied "${banff.derivedPrimaryDx}"`,
      });
    }

    funnelSteps.push({
      id: 'banff_tcmr',
      title: 'Gate 3 · Tubulointerstitial & Arterial TCMR Gate',
      state: tcmrSettled ? 'settled' : 'next',
      summary: banff.tcmrGrade
        ? `Derived TCMR status: ${banff.tcmrGrade}${banff.mixedRejection ? ` (coexisting ${banff.amrCategory})` : ''}.`
        : 'Score interstitial inflammation (i), tubulitis (t), intimal arteritis (v), and i-IFTA.',
      rule: 'Banff 2022 TCMR: v3 -> Grade III; v2 -> Grade IIB; v1 -> Grade IIA; i2-3 + t3 -> Grade IB; i2-3 + t2 -> Grade IA; i1 + t1-3 or i2-3 + t1 (v0) -> Borderline; i-IFTA >= 2 + t >= 2 -> Chronic active TCMR.',
      quickPills: tcmrPills,
      quickField: 'banff_t',
      jumpField: 'banff_i',
      atlasTarget: { fieldId: 'banffScores', groupHeading: 'Acute T-cell-mediated rejection (i, t, v)' },
      source: SRC.banff,
    });

    const bkCniSettled = (Boolean(v.sv40Ihc) && v.sv40Ihc !== 'Not performed')
      || banff.scores.pvl !== null
      || banff.scores.ah !== null;
    funnelSteps.push({
      id: 'banff_bk_cni',
      title: 'Gate 4 · BK Polyomavirus, CNI Toxicity & Recurrent Glomerular Disease',
      state: bkCniSettled ? 'settled' : 'next',
      summary: banff.bkPositive
        ? `BK polyomavirus positive (${str(v.sv40Ihc) || 'viral inclusions'}${banff.scores.pvl !== null ? `, pvl${banff.scores.pvl}` : ''}).`
        : (banff.cniSuggested
          ? 'CNI nephrotoxicity features recorded (nodular arteriolar hyalinosis / isometric tubular vacuolation).'
          : 'Check SV40 IHC / Banff pvl for BKPyVN, ah / isometric vacuolation for CNI toxicity, and IF/EM for recurrent GN.'),
      rule: 'BKPyVN: nuclear SV40+ scored pvl1 (<= 1%), pvl2 (1-10%), pvl3 (> 10% tubules/ducts). CNI toxicity: isometric proximal vacuolation + peripheral nodular medial ah.',
      quickPills: [
        {
          id: 'bk-neg',
          label: 'SV40 - / pvl0',
          active: str(v.sv40Ihc) === 'Negative' && banff.scores.pvl === 0,
          patch: { sv40Ihc: 'Negative', banff_pvl: 'pvl0' },
          toast: 'Recorded SV40 negative / pvl0',
        },
        {
          id: 'bk-pos',
          label: 'SV40 + / pvl2 (BK)',
          active: /^Positive/i.test(str(v.sv40Ihc)),
          patch: {
            sv40Ihc: 'Positive (nuclear staining in tubular epithelium)',
            banff_pvl: banff.scores.pvl ? str(v.banff_pvl) : 'pvl2',
            primaryDx: 'Allograft: Polyomavirus (BK) nephropathy',
          },
          toast: 'Recorded SV40+ BK polyomavirus nephropathy',
        },
        {
          id: 'cni-pos',
          label: 'CNI ah2 + vacuolation',
          active: (banff.scores.ah ?? 0) >= 2,
          patch: {
            banff_ah: 'ah2',
            primaryDx: 'Allograft: Calcineurin inhibitor (CNI) nephrotoxicity',
          },
          toast: 'Recorded ah2 CNI nephrotoxicity features',
        },
      ],
      quickField: 'sv40Ihc',
      jumpField: 'banff_pvl',
      atlasTarget: { fieldId: 'banffScores', groupHeading: 'BK polyomavirus nephropathy (pvl / SV40)' },
      source: SRC.banff,
    });
  } else {
    // ---------- Native Kidney 5-Gate Funnel ----------
    const adeqSettled = ox.glomTotal !== null;
    const adeqParts = [];
    if (ox.glomTotal !== null) {
      adeqParts.push(`${ox.glomTotal} glomeruli${ox.glomTotal < 8 ? ' (< 8 Oxford MEST-C minimum)' : (ox.glomTotal < 10 ? ' (< 10 native optimal threshold)' : ' (adequate)')}`);
    }
    if (ox.glomGlobalScl !== null && ox.glomTotal) {
      adeqParts.push(`${ox.glomGlobalScl} globally sclerosed (${Math.round((ox.glomGlobalScl / ox.glomTotal) * 100)}%)`);
    }
    if (ox.crescentPct !== null) {
      adeqParts.push(`crescents ${ox.glomCrescents}/${ox.glomTotal} (${fmtPct(ox.crescentPct)}% -> ${ox.derivedC}${ox.crescentPct >= 50 ? ', diffuse crescentic GN >= 50%' : ''})`);
    }
    if (ox.iftaPct !== null) {
      adeqParts.push(`IFTA ${fmtPct(ox.iftaPct)}% (${ox.derivedT})`);
    }

    funnelSteps.push({
      id: 'native_adequacy',
      title: 'Gate 1 · Sampling Adequacy & Chronicity',
      state: adeqSettled ? 'settled' : 'next',
      summary: adeqParts.length
        ? `${adeqParts.join('; ')}.`
        : 'Record total glomeruli, globally/segmentally sclerosed glomeruli, crescents, and cortical IFTA %.',
      rule: 'Native biopsy optimal >= 10 glomeruli (Oxford MEST-C requires >= 8). Crescents: C0 (0), C1 (< 25%), C2 (>= 25%), crescentic GN (>= 50%). IFTA: T0 (<= 25%), T1 (26-50%), T2 (> 50%).',
      quickPills: [
        { id: 'ifta-5', label: 'IFTA 5% (T0)', active: ox.iftaPct === 5, patch: { iftaPct: '5' }, toast: 'Set IFTA 5% (T0)' },
        { id: 'ifta-15', label: 'IFTA 15% (T0)', active: ox.iftaPct === 15, patch: { iftaPct: '15' }, toast: 'Set IFTA 15% (T0)' },
        { id: 'ifta-35', label: 'IFTA 35% (T1)', active: ox.iftaPct === 35, patch: { iftaPct: '35' }, toast: 'Set IFTA 35% (T1)' },
        { id: 'ifta-60', label: 'IFTA 60% (T2)', active: ox.iftaPct === 60, patch: { iftaPct: '60' }, toast: 'Set IFTA 60% (T2)' },
      ],
      quickField: 'glomTotal',
      jumpField: 'glomTotal',
      source: SRC.oxford,
    });

    const ifAtlas = ifFlags.fullHouse
      ? { fieldId: 'primaryDx', groupHeading: 'Lupus nephritis (ISN/RPS 2018)' }
      : (ifFlags.capLoop
        ? { fieldId: 'primaryDx', groupHeading: 'Membranous nephropathy' }
        : (ifFlags.lcRestricted
          ? { fieldId: 'primaryDx', groupHeading: 'Renal amyloidosis (AL / AA)' }
          : { fieldId: 'mestcScore', groupHeading: 'Direct immunofluorescence (IgA)' }));

    funnelSteps.push({
      id: 'native_if',
      title: 'Gate 2 · Direct Immunofluorescence Pattern Gate',
      state: hasIfRecorded ? 'settled' : 'next',
      summary: hasIfRecorded
        ? `${ifFlags.pat || 'IF intensities recorded'}${nativeDer.dx ? ` -> favours ${nativeDer.dx}` : ''}.`
        : 'Select dominant IF pattern or tap a 1-click reactant signature to branch the diagnostic funnel.',
      rule: 'Granular mesangial IgA -> IgAN; subepithelial capillary-loop IgG -> MN; full-house -> Lupus; linear IgG -> Anti-GBM; pauci-immune -> ANCA vs MCD/FSGS/DM/TMA; C3 >= 2 grades above Ig -> C3G vs Post-infectious; monotypic kappa/lambda -> AL/MIDD/PGNMID/Cast.',
      quickPills: [
        {
          id: 'if-iga',
          label: 'IgA 3+ mesangial',
          active: ifFlags.igaDominant && str(v.ifIgA) === '3+',
          patch: {
            ifPattern: 'Mesangial IgA-dominant / co-dominant (granular)',
            ifIgA: '3+',
            ifC3: '2+',
            ifIgG: 'Negative',
            ifIgM: 'Negative',
            ifC1q: 'Negative',
          },
          toast: 'Applied mesangial IgA 3+ / C3 2+ IF signature',
        },
        {
          id: 'if-mn',
          label: 'IgG 3+ capillary-loop',
          active: ifFlags.capLoop && str(v.ifIgG) === '3+',
          patch: {
            ifPattern: 'Granular capillary-loop (subepithelial)',
            ifIgG: '3+',
            ifC3: '2+',
            ifIgA: 'Negative',
            ifIgM: 'Negative',
            ifC1q: 'Negative',
          },
          toast: 'Applied granular capillary-loop IgG 3+ IF signature',
        },
        {
          id: 'if-fullhouse',
          label: 'Full-house +',
          active: ifFlags.fullHouse,
          patch: {
            ifPattern: 'Full-house mesangial and capillary-wall (IgG, IgA, IgM, C3, C1q)',
            ifIgG: '3+',
            ifIgA: '2+',
            ifIgM: '2+',
            ifC3: '3+',
            ifC1q: '2+',
          },
          toast: 'Applied full-house Lupus IF signature',
        },
        {
          id: 'if-linear',
          label: 'Linear IgG 3+',
          active: ifFlags.linearIgg,
          patch: {
            ifPattern: 'Linear glomerular basement membrane (IgG)',
            ifIgG: '3+',
          },
          toast: 'Applied linear GBM IgG 3+ IF signature',
        },
        {
          id: 'if-pauci',
          label: 'Pauci-immune / Neg',
          active: ifFlags.pat === 'Negative / pauci-immune',
          patch: {
            ifPattern: 'Negative / pauci-immune',
            ifIgG: 'Negative',
            ifIgA: 'Negative',
            ifIgM: 'Negative',
            ifC3: 'Negative',
            ifC1q: 'Negative',
          },
          toast: 'Applied negative / pauci-immune IF signature',
        },
        {
          id: 'if-c3',
          label: 'C3-dominant 3+',
          active: ifFlags.c3Dominant,
          patch: {
            ifPattern: 'C3-dominant (>= 2 intensities above immunoglobulins)',
            ifC3: '3+',
            ifIgG: 'Negative',
            ifIgA: 'Negative',
            ifIgM: 'Negative',
            ifC1q: 'Negative',
          },
          toast: 'Applied C3-dominant 3+ IF signature',
        },
        {
          id: 'if-kappa',
          label: 'Kappa-restricted',
          active: ifFlags.kappaRestricted,
          patch: {
            ifPattern: 'Monotypic light-chain restriction (kappa or lambda)',
            ifKappa: '3+',
            ifLambda: 'Negative',
          },
          toast: 'Applied monotypic kappa 3+ restriction',
        },
        {
          id: 'if-lambda',
          label: 'Lambda-restricted',
          active: ifFlags.lambdaRestricted,
          patch: {
            ifPattern: 'Monotypic light-chain restriction (kappa or lambda)',
            ifLambda: '3+',
            ifKappa: 'Negative',
          },
          toast: 'Applied monotypic lambda 3+ restriction',
        },
      ],
      quickField: 'ifPattern',
      jumpField: 'ifPattern',
      atlasTarget: ifAtlas,
      source: SRC.mgrs,
    });

    const lmAtlas = /amyloid/i.test(effectiveEntity)
      ? { fieldId: 'primaryDx', groupHeading: 'Renal amyloidosis (AL / AA)' }
      : (/Thrombotic microangiopathy/i.test(effectiveEntity)
        ? { fieldId: 'primaryDx', groupHeading: 'Thrombotic microangiopathy (TMA)' }
        : (/Lupus/i.test(effectiveEntity)
          ? { fieldId: 'lupusClass', groupHeading: 'Class III & Class IV active lesions' }
          : (/Membranous/i.test(effectiveEntity)
            ? { fieldId: 'primaryDx', groupHeading: 'Membranous nephropathy' }
            : (/FSGS|Diabetic/i.test(effectiveEntity)
              ? { fieldId: 'primaryDx', groupHeading: 'FSGS & diabetic nephropathy' }
              : { fieldId: 'mestcScore', groupHeading: 'Light microscopy (M, E, S, T, C)' }))));

    funnelSteps.push({
      id: 'native_lm',
      title: 'Gate 3 · Light Microscopy & Special Stain Gate',
      state: hasLmRecorded ? 'settled' : 'next',
      summary: hasLmRecorded
        ? `${str(v.lmPattern) || 'Compartment LM findings recorded'}${v.congoRed && v.congoRed !== 'Not performed' ? `; Congo red: ${v.congoRed}` : ''}${v.pla2r && v.pla2r !== 'Not performed' ? `; PLA2R: ${v.pla2r}` : ''}.`
        : 'Record dominant glomerular pattern (PAS, silver, trichrome), tubulointerstitial/vascular compartments, and Congo red / PLA2R.',
      rule: 'Silver double contours -> MPGN/C3G/chronic TMA; silver spikes -> MN; Kimmelstiel-Wilson nodules -> RPS Class III DM; Congo red apple-green birefringence -> amyloidosis.',
      quickPills: [
        {
          id: 'congo-pos',
          label: 'Congo red +',
          active: /^Positive/i.test(str(v.congoRed)),
          patch: { congoRed: 'Positive (apple-green birefringence under polarised light)' },
          toast: 'Marked Congo red positive',
        },
        {
          id: 'congo-neg',
          label: 'Congo red -',
          active: str(v.congoRed) === 'Negative',
          patch: { congoRed: 'Negative' },
          toast: 'Marked Congo red negative',
        },
        {
          id: 'pla2r-pos',
          label: 'PLA2R +',
          active: /^Positive/i.test(str(v.pla2r)),
          patch: { pla2r: 'Positive (supports primary membranous nephropathy)' },
          toast: 'Marked PLA2R positive',
        },
        {
          id: 'pla2r-neg',
          label: 'PLA2R -',
          active: str(v.pla2r) === 'Negative',
          patch: { pla2r: 'Negative' },
          toast: 'Marked PLA2R negative',
        },
      ],
      quickField: 'lmPattern',
      jumpField: 'lmPattern',
      atlasTarget: lmAtlas,
    });

    const emSettled = (str(v.emStatus) === 'Reported' && (Boolean(str(v.emFootProcess)) || Boolean(str(v.emGbm)) || arr(v.emDeposits).length > 0))
      || str(v.emStatus) === 'Not performed'
      || Boolean(str(v.emSummary));

    funnelSteps.push({
      id: 'native_em',
      title: 'Gate 4 · Electron Microscopy Ultrastructure Gate',
      state: emSettled ? 'settled' : 'next',
      summary: emSettled
        ? `${str(v.emFootProcess) ? `Foot processes: ${v.emFootProcess}. ` : ''}${str(v.emGbm) ? `GBM: ${v.emGbm}. ` : ''}${arr(v.emDeposits).length ? arr(v.emDeposits).join(', ') : (str(v.emStatus) === 'Not performed' ? 'EM not performed.' : 'EM summary recorded.')}`
        : (str(v.emStatus) === 'Pending'
          ? 'Electron microscopy is marked Pending (supplementary report).'
          : 'Record podocyte foot processes, GBM lamina densa architecture, and deposit location/substructure (or mark Pending).'),
      rule: 'Subepithelial spikes -> MN; diffuse FPE without deposits -> MCD/FSGS; mesangial deposits -> IgAN; subendothelial + TRI -> Lupus; ribbon lamina densa -> DDD; subepithelial humps -> Post-infectious; 8-12 nm fibrils -> Amyloid.',
      quickPills: [
        {
          id: 'em-fpe',
          label: 'Diffuse FPE, no deposits',
          active: str(v.emFootProcess) === 'Extensive / diffuse effacement' && arr(v.emDeposits).includes('No electron-dense immune-type deposits'),
          patch: {
            emStatus: 'Reported',
            emFootProcess: 'Extensive / diffuse effacement',
            emDeposits: ['No electron-dense immune-type deposits'],
          },
          toast: 'Recorded diffuse FPE without immune deposits',
        },
        {
          id: 'em-mesangial',
          label: 'Mesangial deposits',
          active: arr(v.emDeposits).includes('Mesangial / paramesangial electron-dense deposits'),
          patch: {
            emStatus: 'Reported',
            emDeposits: ['Mesangial / paramesangial electron-dense deposits'],
          },
          toast: 'Recorded mesangial electron-dense deposits',
        },
        {
          id: 'em-spikes',
          label: 'Subepithelial spikes',
          active: str(v.emGbm) === 'Subepithelial spikes and intramembranous incorporation',
          patch: {
            emStatus: 'Reported',
            emGbm: 'Subepithelial spikes and intramembranous incorporation',
            emFootProcess: 'Extensive / diffuse effacement',
            emDeposits: ['Subepithelial discrete electron-dense deposits'],
          },
          toast: 'Recorded subepithelial spikes & deposits',
        },
        {
          id: 'em-lupus',
          label: 'Subendothelial + TRI',
          active: arr(v.emDeposits).includes('Endothelial tubuloreticular inclusions'),
          patch: {
            emStatus: 'Reported',
            emDeposits: ['Subendothelial electron-dense deposits', 'Endothelial tubuloreticular inclusions'],
          },
          toast: 'Recorded subendothelial deposits + endothelial TRIs',
        },
        {
          id: 'em-humps',
          label: 'Subepithelial humps',
          active: arr(v.emDeposits).includes('Large subepithelial hump-like deposits'),
          patch: {
            emStatus: 'Reported',
            emDeposits: ['Large subepithelial hump-like deposits'],
          },
          toast: 'Recorded subepithelial hump-like deposits',
        },
        {
          id: 'em-ddd',
          label: 'Ribbon DDD',
          active: arr(v.emDeposits).includes('Intramembranous ribbon-like dense transformation'),
          patch: {
            emStatus: 'Reported',
            emDeposits: ['Intramembranous ribbon-like dense transformation'],
          },
          toast: 'Recorded intramembranous ribbon-like dense transformation',
        },
        {
          id: 'em-amyloid',
          label: '8-12 nm fibrils',
          active: arr(v.emDeposits).includes('Randomly oriented non-branching 8-12 nm amyloid fibrils'),
          patch: {
            emStatus: 'Reported',
            emDeposits: ['Randomly oriented non-branching 8-12 nm amyloid fibrils'],
          },
          toast: 'Recorded 8-12 nm amyloid fibrils',
        },
        {
          id: 'em-pending',
          label: 'Mark EM Pending',
          active: str(v.emStatus) === 'Pending',
          patch: { emStatus: 'Pending' },
          toast: 'Marked electron microscopy Pending',
        },
      ],
      quickField: 'emStatus',
      jumpField: 'emStatus',
    });

    // Gate 5: Disease-Specific Classification & Auto-Score Gate
    const clsPills = [];
    if (derivedDx && selectedDx !== derivedDx) {
      clsPills.push({
        id: 'apply-derived-dx',
        label: `Apply Dx: ${derivedDx}`,
        active: false,
        patch: { primaryDx: derivedDx },
        toast: `Set Primary diagnosis to "${derivedDx}"`,
      });
    }

    let clsSettled = false;
    let clsSummary = '';
    let clsRule = '';
    let clsQuickField = 'primaryDx';
    let clsJumpField = 'primaryDx';
    let clsAtlas = { fieldId: 'primaryDx', groupHeading: 'IgA nephropathy (Oxford MEST-C)' };
    let clsSource = SRC.oxford;

    if (effectiveEntity === 'IgA nephropathy') {
      const mParts = [v.oxfordM, v.oxfordE, v.oxfordS, v.oxfordT, v.oxfordC].filter((x) => x && x !== 'Not scored');
      const hasFullMestc = mParts.length === 5 || Boolean(str(v.mestcScore));
      clsSettled = hasFullMestc && !ox.mismatchT && !ox.mismatchC && selectedDx === 'IgA nephropathy';
      const derivedPieces = [
        ox.derivedS ? `S -> ${ox.derivedS}` : '',
        ox.derivedT ? `T -> ${ox.derivedT} (IFTA ${fmtPct(ox.iftaPct)}%)` : '',
        ox.derivedC ? `C -> ${ox.derivedC} (${ox.glomCrescents}${ox.glomTotal ? `/${ox.glomTotal}` : ''} crescents)` : '',
      ].filter(Boolean);
      clsSummary = `${mParts.length ? `Recorded MEST-C: ${mParts.join(' ')}. ` : (str(v.mestcScore) ? `Override MEST-C: ${v.mestcScore}. ` : 'Oxford MEST-C incomplete. ')}${derivedPieces.length ? `Derived from counts: ${derivedPieces.join(', ')}.` : ''}${ox.mismatchT || ox.mismatchC ? ' Mismatch detected against counts!' : ''}`;
      clsRule = 'Oxford MEST-C (>= 8 glomeruli): M1 (> 50% glom >= 4 mesangial cells), E1 (endocapillary), S1 (segmental sclerosis/adhesion), T0 <= 25% / T1 26-50% / T2 > 50% IFTA, C0 0% / C1 < 25% / C2 >= 25% crescents.';
      clsQuickField = 'oxfordM';
      clsJumpField = 'oxfordM';
      clsAtlas = { fieldId: 'mestcScore', groupHeading: 'Light microscopy (M, E, S, T, C)' };
      if (ox.derivedT || ox.derivedC) {
        clsPills.push({
          id: 'sync-oxford-tc',
          label: 'Sync Oxford T & C',
          active: Boolean((!ox.derivedT || v.oxfordT === ox.derivedT) && (!ox.derivedC || v.oxfordC === ox.derivedC) && selectedDx === 'IgA nephropathy'),
          patch: {
            primaryDx: 'IgA nephropathy',
            ...ox.syncPatch,
          },
          toast: `Synced Oxford ${[ox.derivedT, ox.derivedC].filter(Boolean).join(' & ')}`,
        });
      }
    } else if (effectiveEntity === 'Lupus nephritis (ISN/RPS)') {
      const lc = str(v.lupusClass);
      const needsNih = /Class\s+(?:III|IV)\b/i.test(lc);
      const hasNih = Boolean(str(v.nihActivity)) && Boolean(str(v.nihChronicity));
      clsSettled = selectedDx === 'Lupus nephritis (ISN/RPS)' && Boolean(lc && lc !== 'Not specified') && (!needsNih || hasNih);
      clsSummary = `${lc && lc !== 'Not specified' ? `Recorded ${lc}` : 'ISN/RPS class not yet selected'}${str(v.nihActivity) || str(v.nihChronicity) ? ` (NIH AI ${v.nihActivity || '?'}, CI ${v.nihChronicity || '?'})` : ''}. ${scoring.lupusNote || 'Assign ISN/RPS Class I-VI and modified NIH indices.'}`;
      clsRule = 'ISN/RPS 2018: Class III (< 50% glom), Class IV (>= 50% glom), Class V (subepithelial membranous), Class VI (>= 90% global sclerosis); score modified NIH Activity (/24) & Chronicity (/12) for Class III/IV.';
      clsQuickField = 'lupusClass';
      clsJumpField = 'lupusClass';
      clsAtlas = { fieldId: 'lupusClass', groupHeading: 'Class III & Class IV active lesions' };
      clsSource = SRC.isnRps;
      if (scoring.suggestedLupusClass) {
        clsPills.push({
          id: 'apply-lupus-class',
          label: `Apply ${scoring.suggestedLupusClass}`,
          active: v.lupusClass === scoring.suggestedLupusClass && selectedDx === 'Lupus nephritis (ISN/RPS)',
          patch: {
            primaryDx: 'Lupus nephritis (ISN/RPS)',
            lupusClass: scoring.suggestedLupusClass,
          },
          toast: `Set ${scoring.suggestedLupusClass}`,
        });
      }
    } else if (effectiveEntity === 'Diabetic nephropathy (RPS)') {
      const rps = str(v.rpsDiabeticClass);
      clsSettled = selectedDx === 'Diabetic nephropathy (RPS)' && Boolean(rps && rps !== 'Not specified');
      clsSummary = `${rps && rps !== 'Not specified' ? `Recorded ${rps}. ` : 'RPS Diabetic class not yet selected. '}${scoring.rpsNote || 'Assign RPS Class I-IV.'}`;
      clsRule = 'RPS Diabetic Nephropathy: Class I (GBM thickening on EM), Class IIa/IIb (mild/severe mesangial expansion), Class III (Kimmelstiel-Wilson nodule, <= 50% global sclerosis), Class IV (> 50% global glomerulosclerosis).';
      clsQuickField = 'rpsDiabeticClass';
      clsJumpField = 'rpsDiabeticClass';
      clsAtlas = { fieldId: 'primaryDx', groupHeading: 'FSGS & diabetic nephropathy' };
      clsSource = SRC.rpsDm;
      if (scoring.suggestedRpsClass) {
        clsPills.push({
          id: 'apply-rps-class',
          label: `Apply ${scoring.suggestedRpsClass.split(' (')[0]}`,
          active: v.rpsDiabeticClass === scoring.suggestedRpsClass && selectedDx === 'Diabetic nephropathy (RPS)',
          patch: {
            primaryDx: 'Diabetic nephropathy (RPS)',
            rpsDiabeticClass: scoring.suggestedRpsClass,
          },
          toast: `Set ${scoring.suggestedRpsClass.split(' (')[0]}`,
        });
      }
    } else if (effectiveEntity === 'Membranous nephropathy (PLA2R-associated / secondary)') {
      clsSettled = selectedDx === effectiveEntity && Boolean(v.pla2r && v.pla2r !== 'Not performed');
      clsSummary = `PLA2R: ${v.pla2r || 'Not performed'}; extended antigen: ${v.mnAntigen || 'Not performed'}.`;
      clsRule = 'Primary PLA2R-associated MN (~70-80%) shows capillary-loop PLA2R and IgG4 dominance; consider THSD7A, NELL1 (malignancy/supplement-associated) or EXT1/EXT2 (autoimmune) when PLA2R is negative.';
      clsQuickField = 'pla2r';
      clsJumpField = 'pla2r';
      clsAtlas = { fieldId: 'primaryDx', groupHeading: 'Membranous nephropathy' };
    } else if (effectiveEntity === 'Focal segmental glomerulosclerosis (FSGS)') {
      clsSettled = selectedDx === effectiveEntity && Boolean(v.columbiaVariant && v.columbiaVariant !== 'Not specified');
      clsSummary = `Columbia variant: ${v.columbiaVariant || 'Not specified'}.`;
      clsRule = 'Columbia hierarchy: Collapsing (any tuft collapse + podocyte hyperplasia) > Tip > Cellular > Perihilar > NOS.';
      clsQuickField = 'columbiaVariant';
      clsJumpField = 'columbiaVariant';
      clsAtlas = { fieldId: 'primaryDx', groupHeading: 'FSGS & diabetic nephropathy' };
    } else if (effectiveEntity === 'Renal amyloidosis (AL / AA)') {
      clsSettled = selectedDx === effectiveEntity && Boolean(v.amyloidSubtyping && v.amyloidSubtyping !== 'Not performed');
      clsSummary = `Amyloid subtyping: ${v.amyloidSubtyping || 'Not performed'}${ifFlags.lambdaRestricted ? ' (lambda-restricted IF favours AL lambda)' : (ifFlags.kappaRestricted ? ' (kappa-restricted IF favours AL kappa)' : '')}.`;
      clsRule = 'Confirm amyloid subtype via kappa/lambda IF, AA IHC, and laser microdissection-mass spectrometry (LMD-MS) where IF/IHC is equivocal.';
      clsQuickField = 'amyloidSubtyping';
      clsJumpField = 'amyloidSubtyping';
      clsAtlas = { fieldId: 'primaryDx', groupHeading: 'Renal amyloidosis (AL / AA)' };
      if (ifFlags.lambdaRestricted || ifFlags.kappaRestricted) {
        const sub = ifFlags.lambdaRestricted ? 'AL (lambda light chain)' : 'AL (kappa light chain)';
        clsPills.push({
          id: 'apply-al-subtype',
          label: `Apply ${sub}`,
          active: v.amyloidSubtyping === sub && selectedDx === effectiveEntity,
          patch: { primaryDx: effectiveEntity, amyloidSubtyping: sub },
          toast: `Set ${sub}`,
        });
      }
    } else {
      clsSettled = Boolean(derivedDx && selectedDx === derivedDx);
      clsSummary = derivedDx
        ? `Derived entity "${derivedDx}"${selectedDx === derivedDx ? ' matches Primary diagnosis on form.' : ` differs from current form selection ("${selectedDx || 'none'}").`}`
        : `Current Primary diagnosis: ${selectedDx || 'not set'}.`;
      clsRule = 'Ensure Primary diagnosis aligns with integrated LM, IF and EM compartments; communicate RPGN (ANCA / Anti-GBM) urgently.';
    }

    funnelSteps.push({
      id: 'native_classification',
      title: 'Gate 5 · Disease-Specific Classification & Auto-Score Gate',
      state: clsSettled ? 'settled' : 'next',
      summary: clsSummary,
      rule: clsRule,
      quickPills: clsPills,
      quickField: clsQuickField,
      jumpField: clsJumpField,
      atlasTarget: clsAtlas,
      source: clsSource,
    });
  }

  // Next recommended test string
  const nextParts = [];
  if (recommendedSpecial.length) nextParts.push(`Special stains (${recommendedSpecial.join(', ')})`);
  if (recommendedIhc.length) nextParts.push(`IF/IHC (${recommendedIhc.join(', ')})`);
  if (extraReasons.length) nextParts.push(extraReasons.join(', '));
  if (!nextParts.length) {
    const firstOpen = funnelSteps.find((s) => s.state !== 'settled');
    if (firstOpen) nextParts.push(firstOpen.title.replace(/^Gate\s+\d+\s+·\s+/, ''));
  }
  const nextTest = nextParts.join(' · ');

  const allMatrixCards = buildAllMatrixCards(v, ifFlags, ox, banff, selectedDx || effectiveEntity);
  const matchedGroup = allograft ? 'allograft' : groupForEntity(effectiveEntity);

  return {
    isAllograft: allograft,
    selectedDx,
    derivedDx,
    effectiveEntity,
    derivationBasis,
    oxford: ox,
    ifFlags,
    banff,
    scoring,
    funnelSteps,
    matchedGroup,
    allMatrixCards,
    recommendedSpecial,
    recommendedIhc,
    recommendedMol: [],
    extraReasons,
    nextTest,
  };
}

/**
 * Build the normalised `view` model consumed by `src/algodrawer.js` (`renderAlgoDrawer`).
 */
export function buildRenalAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveRenalBiopsy(v);

  const contextPills = [d.isAllograft ? 'Banff Allograft' : 'Native Kidney'];
  if (d.oxford.glomTotal !== null) contextPills.push(`${d.oxford.glomTotal} glom`);
  if (d.oxford.iftaPct !== null) contextPills.push(`IFTA ${fmtPct(d.oxford.iftaPct)}%`);

  const validGroupIds = RENAL_MATRIX_GROUPS.map((g) => g.id);
  const requestedGroup = drawerState.matrixGroup || drawerState.matrixFamily || '';
  const activeMatrixGroup = validGroupIds.includes(requestedGroup) ? requestedGroup : d.matchedGroup;

  const matrixCards = d.allMatrixCards.filter((c) => c.groupId === activeMatrixGroup);

  const hasDiscordantOverride = Boolean(d.derivedDx && d.selectedDx && d.selectedDx !== d.derivedDx);

  const stripPills = [];
  if (d.isAllograft && d.banff.tcmrGrade) {
    stripPills.push({ text: d.banff.tcmrGrade, cls: 'cns-grade-pill' });
  } else if (!d.isAllograft && d.effectiveEntity === 'IgA nephropathy' && (d.oxford.derivedT || d.oxford.derivedC)) {
    stripPills.push({ text: [d.oxford.derivedT, d.oxford.derivedC].filter(Boolean).join(' '), cls: 'cns-grade-pill' });
  }
  if (str(v.emStatus) === 'Pending') {
    stripPills.push({ text: 'EM Pending', cls: 'cns-stage-pill is-prelim' });
  }

  const headline = d.isAllograft && d.banff.headline
    ? `${d.effectiveEntity} (${d.banff.headline})`
    : d.effectiveEntity;

  return {
    rawDerivation: d,
    badge: d.isAllograft ? 'Banff 2022 Algorithm' : 'Medical Renal Algorithm',
    title: d.isAllograft
      ? 'Transplant Allograft Diagnostic Funnel (Banff 2022/2024)'
      : 'Native Medical Renal Diagnostic Funnel (LM · IF · EM)',
    contextPills,
    stripAriaLabel: 'Medical renal & Banff algorithmic diagnosis summary',
    stripTitle: headline,
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : (d.derivationBasis || 'All essential medical renal gates recorded'),
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: RENAL_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.title,
      matched: d.matchedGroup === grp.id,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: d.isAllograft ? 'Derived Banff 2022 Assessment' : 'Derived Integrated Renal Assessment',
      headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis || 'All essential LM, IF and EM gates recorded',
      hasOverride: hasDiscordantOverride,
      overrideBadge: 'Form differs',
      clearLabel: 'Sync Dx',
      clearTitle: `Sync Primary diagnosis on form to derived "${d.derivedDx}"`,
      clearPatch: d.derivedDx ? { primaryDx: d.derivedDx } : null,
      modeToggle: {
        label: str(v.emStatus) === 'Pending' ? 'EM: Pending' : 'EM: Reported',
        title: 'Toggle Electron microscopy status between Pending (supplementary report) and Reported',
        active: str(v.emStatus) === 'Pending',
        fieldId: 'emStatus',
        nextValue: str(v.emStatus) === 'Pending' ? 'Reported' : 'Pending',
      },
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: `Put biopsy on Hold and queue pending special stains (${d.recommendedSpecial.join(', ') || 'none'}), IF/IHC (${d.recommendedIhc.join(', ') || 'none'})${d.extraReasons.length ? `, and ${d.extraReasons.join(', ')}` : ''}`,
        recommendedIhc: d.recommendedIhc,
        recommendedSpecial: d.recommendedSpecial,
        recommendedMol: [],
        extraReasons: d.extraReasons,
        patchOnHold: (!v.emStatus && d.extraReasons.includes('Electron microscopy'))
          ? { emStatus: 'Pending' }
          : {},
      },
    },
  };
}

/**
 * Render the Layout-B Slide-over Algorithm Drawer for `renal_biopsy`.
 */
export function renderRenalAlgoDrawer(container, ctx) {
  const view = ctx.view || buildRenalAlgoView(ctx.part?.values || {}, ctx.drawerState || {});
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: (card, groupId) => {
      if (ctx.onChooseMatrixCard) ctx.onChooseMatrixCard(card, groupId);
      else if (ctx.onChooseMatrixEntity) ctx.onChooseMatrixEntity(card, groupId);
      else if (ctx.onApplyPatch && card?.choosePatch) ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
      else if (ctx.onSetField && card?.entity) ctx.onSetField('primaryDx', card.entity);
    },
    onClearOverrides: (clearPatch) => {
      if (ctx.onClearOverrides) ctx.onClearOverrides(clearPatch);
      else if (clearPatch && ctx.onApplyPatch) ctx.onApplyPatch(clearPatch, 'Synced Primary diagnosis');
    },
    onQueueHold: (hold, rawD) => {
      if (ctx.onQueueHold) ctx.onQueueHold(hold, rawD);
    },
  });
}
