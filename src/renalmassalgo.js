/**
 * Pure, DOM-free WHO 5th ed. / GUPS 2021 Renal Mass Biopsy Diagnostic Algorithm
 * & Slide-over Workstation Engine (`src/renalmassalgo.js`).
 *
 * Powers `renal_mass_biopsy` (`schemas/renal_mass_biopsy.json`) inside the shared
 * Layout-B Slide-over Algorithm Drawer (`src/algodrawer.js` — 21st algorithmic workstation):
 *   - Gate 1 (`pattern`): Dominant cytomorphologic branch (6 branches)
 *   - Gate 2 (`core_ihc`): First-line QMH renal panel (`PAX8`, `CA-IX` box vs cup, `CK7`, `CD10`, `AMACR`, `CD117`)
 *   - Gate 3 (`discriminators`): Branch-specific discriminators (`GATA3`, `p63`, `HMB45`, `Melan-A`, `Cathepsin K`, `SDHB`, `FH`, `INI1`, `ALK`)
 *   - Gate 4 (`grading_pitfalls`): WHO/ISUP grading eligibility & GUPS core-biopsy pitfalls
 *   - Gate 5 (`working_dx`): Live top-ranked recommendation + 1-click apply + QMH stain Queue Hold bundles
 *   - 5-Group Live Discriminator Matrix (`RENAL_MASS_MATRIX_GROUPS`, 22 entities)
 *
 * Strictly panel-safe: thresholds, grading exclusions, and molecular triggers never leak into report prose.
 */

import {
  DX_CLEAR_CELL,
  DX_PAPILLARY,
  DX_CHROMOPHOBE,
  DX_CCPRCT,
  DX_MTSCC,
  DX_TUBULOCYSTIC,
  DX_ESC,
  DX_ACD,
  DX_COLLECTING_DUCT,
  DX_ONCOCYTIC_FAVOUR_ONCO,
  DX_ONCOCYTIC_FAVOUR_CH,
  DX_ONCOCYTIC_NOS,
  DX_ONCOCYTOMA_DEF,
  DX_TFE3,
  DX_TFEB,
  DX_FH,
  DX_SDH,
  DX_RMC,
  DX_ALK,
  DX_ELOC,
  DX_AML,
  DX_METANEPHRIC,
  DX_UROTHELIAL,
  DX_XGP,
  isUngraded,
  allIhcResults,
} from '../generators/renal_mass_biopsy.js';
import { renderAlgoDrawer, resolveAtlasTarget } from './algodrawer.js';

export { resolveAtlasTarget };

const SRC = Object.freeze({
  who: {
    label: 'WHO 5th ed. Urinary & Male Genital Tumours (2022)',
    url: 'https://tumourclassification.iarc.who.int/',
  },
  gups: {
    label: 'GUPS Renal Neoplasia Consensus (2021)',
    url: 'https://pubmed.ncbi.nlm.nih.gov/33428340/',
  },
  rcpath: {
    label: 'RCPath G099 Renal Dataset (2024)',
    url: 'https://www.rcpath.org/',
  },
});

export const RENAL_MASS_MATRIX_GROUPS = Object.freeze([
  {
    id: 'clear_cell',
    label: 'Clear cell & clear-papillary',
    shortLabel: 'Clear cell',
    title: 'Clear cell RCC, CCPRCT, ELOC-mutated, TFE3-rearranged and epithelioid mimics',
  },
  {
    id: 'papillary_tubular',
    label: 'Papillary, tubular & spindled',
    shortLabel: 'Papillary / MTSCC',
    title: 'Papillary RCC, MTSCC, tubulocystic RCC, ACD-associated RCC and metanephric adenoma',
  },
  {
    id: 'oncocytic',
    label: 'Oncocytic & eosinophilic (GUPS)',
    shortLabel: 'Oncocytic',
    title: 'GUPS low-grade oncocytic neoplasm, chromophobe RCC, oncocytoma, LOT/HOCT, SDH-deficient and ESC-RCC',
  },
  {
    id: 'high_grade_molecular',
    label: 'High-grade infiltrative & molecular',
    shortLabel: 'High-grade / Mol',
    title: 'Collecting duct, FH-deficient, SMARCB1-deficient RMC, ALK-rearranged, TFEB-altered and urothelial carcinoma',
  },
  {
    id: 'benign_mimics',
    label: 'Benign & non-RCC mimics',
    shortLabel: 'Benign / Mimics',
    title: 'Angiomyolipoma (classic / fat-poor / epithelioid), metanephric adenoma and xanthogranulomatous pyelonephritis',
  },
]);

// Helper to inspect normalised stain state from structured dropdowns OR shorthand `ihc` field
function ihcState(v) {
  const { results } = allIhcResults(v);
  const byName = new Map(results.map((r) => [r.name, r]));
  const isPos = (n) => {
    const r = byName.get(n);
    return !!r && ['pos', 'focal', 'weak'].includes(r.result);
  };
  const isDiffusePos = (n) => {
    const r = byName.get(n);
    return !!r && r.result === 'pos';
  };
  const isNeg = (n) => byName.get(n)?.result === 'neg';
  const isLost = (n) => byName.get(n)?.result === 'lost';
  const isRetained = (n) => byName.get(n)?.result === 'retained';
  const done = (n) => byName.has(n);
  const caixBox = v?.caix === 'Diffuse membranous (box-like)';
  const caixCup = v?.caix === 'Cup-shaped (luminal-sparing)';
  const caixNeg = v?.caix === 'Negative';
  const ck7Diff = v?.ck7 === 'Positive (diffuse)';
  const ck7Neg = v?.ck7 === 'Negative';
  const ck7Focal = v?.ck7 === 'Positive (focal / scattered)';
  return {
    byName, isPos, isDiffusePos, isNeg, isLost, isRetained, done,
    caixBox, caixCup, caixNeg, ck7Diff, ck7Neg, ck7Focal,
  };
}

// Match helper returning 1 (matches), -1 (conflicts), 0 (pending/not done)
const tri = (condPos, condNeg) => (condPos ? 1 : (condNeg ? -1 : 0));

export const RENAL_MASS_ENTITIES = Object.freeze([
  // --- Clear cell ---
  {
    entity: DX_CLEAR_CELL,
    group: 'clear_cell',
    gradeLabel: 'WHO/ISUP G1–4 · VHL / 3p−',
    patch: { dx: DX_CLEAR_CELL, pattern: 'Clear cell / clear-to-papillary', cytoplasm: 'Clear' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Clear cell renal cell carcinoma' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'CA-IX box-like+', state: tri(s.caixBox, s.caixCup || s.caixNeg) },
      { label: 'CD10+', state: tri(s.isPos('CD10'), s.isNeg('CD10')) },
      { label: 'CK7− / focal', state: tri(s.ck7Neg || s.ck7Focal, s.ck7Diff) },
    ],
  },
  {
    entity: DX_CCPRCT,
    group: 'clear_cell',
    gradeLabel: 'Indolent WHO 2022 · UNGRADED',
    patch: { dx: DX_CCPRCT, pattern: 'Clear cell / clear-to-papillary', cytoplasm: 'Clear', grade: 'Not applicable' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Clear cell papillary renal cell tumour' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'CA-IX cup-shaped+', state: tri(s.caixCup, s.caixBox || s.caixNeg) },
      { label: 'CK7 diffuse+', state: tri(s.ck7Diff, s.ck7Neg) },
      { label: 'CD10−', state: tri(s.isNeg('CD10'), s.isDiffusePos('CD10')) },
      { label: 'GATA3+', state: tri(s.isPos('GATA3'), s.isNeg('GATA3')) },
    ],
  },
  {
    entity: DX_ELOC,
    group: 'clear_cell',
    gradeLabel: 'WHO/ISUP graded · ELOC (TCEB1) mut',
    patch: { dx: DX_ELOC, pattern: 'Clear cell / clear-to-papillary', cytoplasm: 'Clear' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Clear cell renal cell carcinoma' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'CA-IX diffuse+', state: tri(s.caixBox, s.caixNeg) },
      { label: 'CK7 diffuse+', state: tri(s.ck7Diff, s.ck7Neg) },
      { label: 'CD10+', state: tri(s.isPos('CD10'), s.isNeg('CD10')) },
    ],
  },
  {
    entity: DX_TFE3,
    group: 'clear_cell',
    gradeLabel: 'WHO/ISUP graded · Xp11.2 TFE3 FISH',
    patch: { dx: DX_TFE3, pattern: 'Clear cell / clear-to-papillary', cytoplasm: 'Mixed clear and eosinophilic' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Molecularly defined & high-grade RCC' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'Cathepsin K+', state: tri(s.isPos('Cathepsin K'), s.isNeg('Cathepsin K')) },
      { label: 'CA-IX− / focal', state: tri(s.caixNeg || v?.caix === 'Focal / patchy', s.caixBox) },
      { label: 'CK7−', state: tri(s.ck7Neg, s.ck7Diff) },
    ],
  },

  // --- Papillary / tubular / spindled ---
  {
    entity: DX_PAPILLARY,
    group: 'papillary_tubular',
    gradeLabel: 'WHO/ISUP G1–4 · +7 / +17 / −Y',
    patch: { dx: DX_PAPILLARY, pattern: 'Papillary / tubulopapillary', architecture: ['Papillary / tubulopapillary'] },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Papillary renal cell carcinoma' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'CK7 diffuse+', state: tri(s.ck7Diff, s.ck7Neg) },
      { label: 'AMACR+', state: tri(s.isPos('AMACR'), s.isNeg('AMACR')) },
      { label: 'CD10+', state: tri(s.isPos('CD10'), s.isNeg('CD10')) },
      { label: 'CA-IX− / focal', state: tri(s.caixNeg || v?.caix === 'Focal / patchy', s.caixBox) },
    ],
  },
  {
    entity: DX_MTSCC,
    group: 'papillary_tubular',
    gradeLabel: 'WHO/ISUP graded · Bland tubules + mucin',
    patch: { dx: DX_MTSCC, pattern: 'Papillary / tubulopapillary', architecture: ['Tubular / microcystic', 'Spindled / fascicular'] },
    atlasTarget: { fieldId: 'dx', groupHeading: 'MTSCC, AML & benign renal mimics' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'CK7 diffuse+', state: tri(s.ck7Diff, s.ck7Neg) },
      { label: 'AMACR+', state: tri(s.isPos('AMACR'), s.isNeg('AMACR')) },
      { label: 'CD10− / focal', state: tri(s.isNeg('CD10'), s.isDiffusePos('CD10')) },
    ],
  },
  {
    entity: DX_TUBULOCYSTIC,
    group: 'papillary_tubular',
    gradeLabel: 'WHO/ISUP graded (usually G3 nucleoli)',
    patch: { dx: DX_TUBULOCYSTIC, pattern: 'Papillary / tubulopapillary', architecture: ['Tubular / microcystic', 'Cystic'] },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Papillary renal cell carcinoma' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'AMACR+', state: tri(s.isPos('AMACR'), s.isNeg('AMACR')) },
      { label: 'CD10+', state: tri(s.isPos('CD10'), s.isNeg('CD10')) },
      { label: 'FH retained', state: tri(s.isRetained('FH'), s.isLost('FH')) },
    ],
  },
  {
    entity: DX_ACD,
    group: 'papillary_tubular',
    gradeLabel: 'WHO/ISUP graded · Oxalate crystals',
    patch: { dx: DX_ACD, pattern: 'Papillary / tubulopapillary', architecture: ['Tubular / microcystic', 'Cystic'] },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Papillary renal cell carcinoma' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'AMACR+', state: tri(s.isPos('AMACR'), s.isNeg('AMACR')) },
      { label: 'CD10+', state: tri(s.isPos('CD10'), s.isNeg('CD10')) },
      { label: 'CK7− / focal', state: tri(s.ck7Neg || s.ck7Focal, s.ck7Diff) },
    ],
  },

  // --- Oncocytic & eosinophilic (GUPS core-biopsy spectrum) ---
  {
    entity: DX_ONCOCYTIC_FAVOUR_ONCO,
    group: 'oncocytic',
    gradeLabel: 'GUPS 2021 core wording · UNGRADED',
    chooseLabel: 'Choose (GUPS favour)',
    patch: { dx: DX_ONCOCYTIC_FAVOUR_ONCO, pattern: 'Oncocytic / eosinophilic', cytoplasm: 'Eosinophilic / oncocytic', grade: 'Not applicable' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Chromophobe RCC vs renal oncocytoma' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'CD117+', state: tri(s.isPos('CD117'), s.isNeg('CD117')) },
      { label: 'CK7− / rare focal', state: tri(s.ck7Neg || s.ck7Focal, s.ck7Diff) },
      { label: 'SDHB retained', state: tri(s.isRetained('SDHB'), s.isLost('SDHB')) },
      { label: 'Cathepsin K−', state: tri(s.isNeg('Cathepsin K'), s.isPos('Cathepsin K')) },
    ],
  },
  {
    entity: DX_ONCOCYTIC_FAVOUR_CH,
    group: 'oncocytic',
    gradeLabel: 'GUPS 2021 core wording · UNGRADED',
    chooseLabel: 'Choose (GUPS favour)',
    patch: { dx: DX_ONCOCYTIC_FAVOUR_CH, pattern: 'Oncocytic / eosinophilic', cytoplasm: 'Eosinophilic / oncocytic', grade: 'Not applicable' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Chromophobe RCC vs renal oncocytoma' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'CD117+', state: tri(s.isPos('CD117'), s.isNeg('CD117')) },
      { label: 'CK7 diffuse+', state: tri(s.ck7Diff, s.ck7Neg) },
      { label: 'CA-IX−', state: tri(s.caixNeg, s.caixBox) },
    ],
  },
  {
    entity: DX_CHROMOPHOBE,
    group: 'oncocytic',
    gradeLabel: 'Definitive · UNGRADED (plant-like borders)',
    patch: { dx: DX_CHROMOPHOBE, pattern: 'Oncocytic / eosinophilic', grade: 'Not applicable' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Chromophobe RCC vs renal oncocytoma' },
    criteria: (v, s) => [
      { label: 'CD117+', state: tri(s.isPos('CD117'), s.isNeg('CD117')) },
      { label: 'CK7 diffuse+', state: tri(s.ck7Diff, s.ck7Neg) },
      { label: 'CD10− / focal', state: tri(s.isNeg('CD10'), s.isDiffusePos('CD10')) },
      { label: 'SDHB retained', state: tri(s.isRetained('SDHB'), s.isLost('SDHB')) },
    ],
  },
  {
    entity: DX_ONCOCYTIC_NOS,
    group: 'oncocytic',
    gradeLabel: 'GUPS NOS (HOCT / LOT / EVT) · UNGRADED',
    chooseLabel: 'Choose (GUPS NOS)',
    patch: { dx: DX_ONCOCYTIC_NOS, pattern: 'Oncocytic / eosinophilic', cytoplasm: 'Eosinophilic / oncocytic', grade: 'Not applicable' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Chromophobe RCC vs renal oncocytoma' },
    criteria: (v, s) => [
      { label: 'LOT: CD117− & CK7+', state: tri(s.isNeg('CD117') && s.ck7Diff, false) },
      { label: 'GATA3+ (in LOT)', state: tri(s.isPos('GATA3'), false) },
      { label: 'EVT: Cat K+ / CD117+', state: tri(s.isPos('Cathepsin K') && s.isPos('CD117'), false) },
      { label: 'SDHB retained', state: tri(s.isRetained('SDHB'), s.isLost('SDHB')) },
    ],
  },
  {
    entity: DX_ONCOCYTOMA_DEF,
    group: 'oncocytic',
    gradeLabel: 'Definitive (see GUPS caveat!) · UNGRADED',
    patch: { dx: DX_ONCOCYTOMA_DEF, pattern: 'Oncocytic / eosinophilic', cytoplasm: 'Eosinophilic / oncocytic', grade: 'Not applicable' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Chromophobe RCC vs renal oncocytoma' },
    criteria: (v, s) => [
      { label: 'CD117+', state: tri(s.isPos('CD117'), s.isNeg('CD117')) },
      { label: 'CK7− / scattered', state: tri(s.ck7Neg || s.ck7Focal, s.ck7Diff) },
      { label: 'SDHB retained', state: tri(s.isRetained('SDHB'), s.isLost('SDHB')) },
    ],
  },
  {
    entity: DX_SDH,
    group: 'oncocytic',
    gradeLabel: 'WHO 5e · SDHB LOST · UNGRADED',
    patch: { dx: DX_SDH, pattern: 'Oncocytic / eosinophilic', cytoplasm: 'Vacuolated / flocculent', grade: 'Not applicable', sdhb: 'Lost (deficient)' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Molecularly defined & high-grade RCC' },
    criteria: (v, s) => [
      { label: 'SDHB LOST', state: tri(s.isLost('SDHB'), s.isRetained('SDHB')) },
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'CD117−', state: tri(s.isNeg('CD117'), s.isDiffusePos('CD117')) },
      { label: 'CK7−', state: tri(s.ck7Neg, s.ck7Diff) },
    ],
  },
  {
    entity: DX_ESC,
    group: 'oncocytic',
    gradeLabel: 'WHO 5e · TSC1/2 · CK20+ / Cat K+',
    patch: { dx: DX_ESC, pattern: 'Oncocytic / eosinophilic', cytoplasm: 'Eosinophilic / oncocytic', cathepsinK: 'Positive' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Molecularly defined & high-grade RCC' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'CK20+', state: tri(s.isPos('CK20'), s.isNeg('CK20')) },
      { label: 'Cathepsin K+', state: tri(s.isPos('Cathepsin K'), s.isNeg('Cathepsin K')) },
      { label: 'CD117−', state: tri(s.isNeg('CD117'), s.isDiffusePos('CD117')) },
    ],
  },

  // --- High-grade infiltrative & molecularly defined ---
  {
    entity: DX_FH,
    group: 'high_grade_molecular',
    gradeLabel: 'High-grade · FH LOST · HLRCC risk',
    patch: { dx: DX_FH, pattern: 'High-grade infiltrative / medullary / sarcomatoid', fh: 'Lost (deficient)' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Molecularly defined & high-grade RCC' },
    criteria: (v, s) => [
      { label: 'FH LOST', state: tri(s.isLost('FH'), s.isRetained('FH')) },
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'CK7− / focal', state: tri(s.ck7Neg || s.ck7Focal, s.ck7Diff) },
      { label: 'INI1 retained', state: tri(s.isRetained('INI1'), s.isLost('INI1')) },
    ],
  },
  {
    entity: DX_RMC,
    group: 'high_grade_molecular',
    gradeLabel: 'Aggressive · INI1 LOST · Sickle trait',
    patch: { dx: DX_RMC, pattern: 'High-grade infiltrative / medullary / sarcomatoid', ini1: 'Lost (deficient)', architecture: ['Desmoplastic infiltrative'] },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Molecularly defined & high-grade RCC' },
    criteria: (v, s) => [
      { label: 'INI1 (SMARCB1) LOST', state: tri(s.isLost('INI1'), s.isRetained('INI1')) },
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'FH retained', state: tri(s.isRetained('FH'), s.isLost('FH')) },
    ],
  },
  {
    entity: DX_COLLECTING_DUCT,
    group: 'high_grade_molecular',
    gradeLabel: 'High-grade · Diagnosis of exclusion',
    patch: { dx: DX_COLLECTING_DUCT, pattern: 'High-grade infiltrative / medullary / sarcomatoid', architecture: ['Desmoplastic infiltrative'] },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Molecularly defined & high-grade RCC' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'FH retained', state: tri(s.isRetained('FH'), s.isLost('FH')) },
      { label: 'INI1 retained', state: tri(s.isRetained('INI1'), s.isLost('INI1')) },
      { label: 'p63− / GATA3−', state: tri(s.isNeg('p63') && s.isNeg('GATA3'), s.isPos('p63') && s.isPos('GATA3')) },
    ],
  },
  {
    entity: DX_UROTHELIAL,
    group: 'high_grade_molecular',
    gradeLabel: 'Non-RCC · GATA3+ / p63+ / PAX8−',
    patch: { dx: DX_UROTHELIAL, pattern: 'High-grade infiltrative / medullary / sarcomatoid', grade: 'Not applicable', architecture: ['Desmoplastic infiltrative'] },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Invasive urothelial carcinoma involving kidney' },
    criteria: (v, s) => [
      { label: 'PAX8−', state: tri(s.isNeg('PAX8'), s.isDiffusePos('PAX8')) },
      { label: 'GATA3+', state: tri(s.isPos('GATA3'), s.isNeg('GATA3')) },
      { label: 'p63+', state: tri(s.isPos('p63'), s.isNeg('p63')) },
      { label: 'CK7+', state: tri(s.isPos('CK7'), s.isNeg('CK7')) },
    ],
  },
  {
    entity: DX_ALK,
    group: 'high_grade_molecular',
    gradeLabel: 'WHO 5e · ALK rearrangement',
    patch: { dx: DX_ALK, pattern: 'High-grade infiltrative / medullary / sarcomatoid', alk: 'Positive' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Molecularly defined & high-grade RCC' },
    criteria: (v, s) => [
      { label: 'ALK+', state: tri(s.isPos('ALK'), s.isNeg('ALK')) },
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'INI1 retained', state: tri(s.isRetained('INI1'), s.isLost('INI1')) },
    ],
  },
  {
    entity: DX_TFEB,
    group: 'high_grade_molecular',
    gradeLabel: 'WHO 5e · t(6;11) / 6p21 amp',
    patch: { dx: DX_TFEB, pattern: 'High-grade infiltrative / medullary / sarcomatoid' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Molecularly defined & high-grade RCC' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'Cathepsin K+', state: tri(s.isPos('Cathepsin K'), s.isNeg('Cathepsin K')) },
      { label: 'Melan-A / HMB45+', state: tri(s.isPos('Melan-A') || s.isPos('HMB45'), false) },
      { label: 'CK7−', state: tri(s.ck7Neg, s.ck7Diff) },
    ],
  },

  // --- Benign & non-RCC mimics ---
  {
    entity: DX_AML,
    group: 'benign_mimics',
    gradeLabel: 'Benign (epithelioid variant!) · UNGRADED',
    patch: { dx: DX_AML, pattern: 'Spindled / biphasic / myoid / embryonal', grade: 'Not applicable' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'MTSCC, AML & benign renal mimics' },
    criteria: (v, s) => [
      { label: 'PAX8−', state: tri(s.isNeg('PAX8'), s.isDiffusePos('PAX8')) },
      { label: 'HMB45+', state: tri(s.isPos('HMB45'), s.isNeg('HMB45')) },
      { label: 'Melan-A+', state: tri(s.isPos('Melan-A'), s.isNeg('Melan-A')) },
      { label: 'Cathepsin K+', state: tri(s.isPos('Cathepsin K'), s.isNeg('Cathepsin K')) },
    ],
  },
  {
    entity: DX_METANEPHRIC,
    group: 'benign_mimics',
    gradeLabel: 'Benign embryonal · WT1+ / CD57+ · UNGRADED',
    patch: { dx: DX_METANEPHRIC, pattern: 'Spindled / biphasic / myoid / embryonal', grade: 'Not applicable' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'MTSCC, AML & benign renal mimics' },
    criteria: (v, s) => [
      { label: 'PAX8+', state: tri(s.isPos('PAX8'), s.isNeg('PAX8')) },
      { label: 'CK7− / focal', state: tri(s.ck7Neg || s.ck7Focal, s.ck7Diff) },
      { label: 'AMACR−', state: tri(s.isNeg('AMACR'), s.isPos('AMACR')) },
      { label: 'WT1+ / CD57+', state: tri(s.isPos('WT1') || s.isPos('CD57'), false) },
    ],
  },
  {
    entity: DX_XGP,
    group: 'benign_mimics',
    gradeLabel: 'Inflammatory ccRCC mimic · CD68+',
    patch: { dx: DX_XGP, pattern: 'Inflammatory / foamy histiocytic mimic', grade: 'Not applicable' },
    atlasTarget: { fieldId: 'dx', groupHeading: 'Xanthogranulomatous pyelonephritis (XGP)' },
    criteria: (v, s) => [
      { label: 'PAX8−', state: tri(s.isNeg('PAX8'), s.isDiffusePos('PAX8')) },
      { label: 'AE1/AE3−', state: tri(s.isNeg('AE1/AE3'), s.isPos('AE1/AE3')) },
      { label: 'CD68+', state: tri(s.isPos('CD68'), s.isNeg('CD68')) },
    ],
  },
]);

function inferMatrixGroup(v, s) {
  const p = v?.pattern || '';
  if (p === 'Clear cell / clear-to-papillary') return 'clear_cell';
  if (p === 'Papillary / tubulopapillary') return 'papillary_tubular';
  if (p === 'Oncocytic / eosinophilic') return 'oncocytic';
  if (p === 'High-grade infiltrative / medullary / sarcomatoid') return 'high_grade_molecular';
  if (p === 'Spindled / biphasic / myoid / embryonal' || p === 'Inflammatory / foamy histiocytic mimic') return 'benign_mimics';
  if (s.isNeg('PAX8') && (s.isPos('HMB45') || s.isPos('Melan-A'))) return 'benign_mimics';
  if (s.isNeg('PAX8') && (s.isPos('GATA3') || s.isPos('p63'))) return 'high_grade_molecular';
  if (s.isLost('SDHB')) return 'oncocytic';
  if (s.isLost('FH') || s.isLost('INI1')) return 'high_grade_molecular';
  if (s.isPos('CD117')) return 'oncocytic';
  if (s.caixCup) return 'clear_cell';
  if (s.isPos('AMACR') && s.ck7Diff) return 'papillary_tubular';
  const byDx = v?.dx ? RENAL_MASS_ENTITIES.find((e) => e.entity === v.dx) : null;
  if (byDx) return byDx.group;
  return 'clear_cell';
}

function recommendedHoldBundle(v, s, activeGroup) {
  if (activeGroup === 'oncocytic') {
    const ihc = ['CD117', 'CK7', 'CA-IX', 'GATA3', 'SDHB', 'FH', 'Cathepsin K', 'CK20']
      .filter((st) => !s.done(st));
    return {
      label: '\u25f7 Queue Oncocytic Panel',
      title: 'Hold part and queue QMH oncocytic / eosinophilic renal panel',
      recommendedIhc: ihc,
      recommendedSpecial: [],
      recommendedMol: s.isLost('SDHB') ? ['SDHB germline genetics'] : [],
      extraReasons: ihc.length ? ['Oncocytic renal IHC panel'] : [],
    };
  }
  if (activeGroup === 'high_grade_molecular') {
    const ihc = ['PAX8', 'GATA3', 'p63', '34betaE12', 'INI1', 'FH', 'ALK']
      .filter((st) => !s.done(st));
    return {
      label: '\u25f7 Queue High-Grade Panel',
      title: 'Hold part and queue QMH high-grade infiltrative / urothelial / molecular RCC panel',
      recommendedIhc: ihc,
      recommendedSpecial: [],
      recommendedMol: s.isLost('FH') ? ['2SC / FH germline correlation'] : s.isLost('INI1') ? ['Sickle cell trait correlation'] : [],
      extraReasons: ihc.length ? ['High-grade renal / urothelial panel'] : [],
    };
  }
  if (activeGroup === 'benign_mimics') {
    const ihc = ['PAX8', 'AE1/AE3', 'HMB45', 'Melan-A', 'SMA', 'Cathepsin K', 'CD68']
      .filter((st) => !s.done(st));
    return {
      label: '\u25f7 Queue AML / Mimic Panel',
      title: 'Hold part and queue QMH fat-poor AML / XGP mimic panel',
      recommendedIhc: ihc,
      recommendedSpecial: [],
      recommendedMol: [],
      extraReasons: ihc.length ? ['AML / mimic work-up panel'] : [],
    };
  }
  const ihc = ['PAX8', 'CA-IX', 'CK7', 'CD10', 'AMACR']
    .filter((st) => !s.done(st));
  return {
    label: '\u25f7 Queue Clear/Papillary Panel',
    title: 'Hold part and queue QMH first-line renal cell carcinoma panel',
    recommendedIhc: ihc,
    recommendedSpecial: [],
    recommendedMol: [],
    extraReasons: ihc.length ? ['First-line renal tumour IHC panel'] : [],
  };
}

function pitfallSummary(v, s) {
  const hits = [];
  if (s.caixCup && v?.dx === DX_CLEAR_CELL) hits.push('CA-IX is cup-shaped — favour CCPRCT over clear cell RCC.');
  if (s.isNeg('PAX8') && (s.isPos('GATA3') || s.isPos('p63'))) hits.push('PAX8− with GATA3/p63+ strongly favours infiltrating urothelial carcinoma.');
  if (s.isNeg('PAX8') && (s.isPos('HMB45') || s.isPos('Melan-A'))) hits.push('PAX8− with HMB45/Melan-A+ favours angiomyolipoma (fat-poor or epithelioid).');
  if (s.isLost('SDHB')) hits.push('SDHB loss — evaluate for SDH-deficient RCC & germline SDH testing.');
  if (s.isLost('FH')) hits.push('FH loss — evaluate for FH-deficient RCC & HLRCC genetics.');
  if (s.isLost('INI1')) hits.push('INI1 loss — evaluate for SMARCB1-deficient RMC & sickle cell trait.');
  if (v?.dx === DX_ONCOCYTOMA_DEF) hits.push('Definitive oncocytoma on core biopsy: GUPS 2021 prefers conservative "favour" wording + caveat.');
  if ((v?.sarcomatoid === 'Present' || v?.rhabdoid === 'Present') && v?.grade !== 'WHO/ISUP grade 4' && !isUngraded(v)) {
    hits.push('Sarcomatoid / rhabdoid change mandates WHO/ISUP grade 4.');
  }
  return hits;
}

export function buildRenalMassAlgoView(values = {}, drawerState = {}) {
  const v = (values && typeof values === 'object' && values.values && typeof values.values === 'object' && !('dx' in values))
    ? values.values
    : (values || {});
  const s = ihcState(v);
  const inferred = inferMatrixGroup(v, s);
  const validGroupIds = RENAL_MASS_MATRIX_GROUPS.map((g) => g.id);
  const requestedGroup = drawerState?.matrixGroup || drawerState?.matrixFamily || drawerState?.selectedMatrixGroup || '';
  const activeGroup = validGroupIds.includes(requestedGroup) ? requestedGroup : inferred;

  const matrixGroups = RENAL_MASS_MATRIX_GROUPS.map((g) => ({
    ...g,
    matched: g.id === inferred,
  }));

  const matrixCards = RENAL_MASS_ENTITIES
    .filter((ent) => ent.group === activeGroup)
    .map((ent) => {
      const crit = ent.criteria(v, s);
      const pos = crit.filter((c) => c.state > 0).length;
      const neg = crit.filter((c) => c.state < 0).length;
      return {
        entity: ent.entity,
        gradeLabel: ent.gradeLabel,
        chooseLabel: ent.chooseLabel || 'Choose entity',
        isSelected: v?.dx === ent.entity,
        fieldId: 'dx',
        choosePatch: ent.patch,
        criteria: crit,
        atlasTarget: ent.atlasTarget,
        score: pos * 2 - neg * 3,
      };
    })
    .sort((a, b) => (b.isSelected - a.isSelected) || (b.score - a.score));

  const rankedAll = RENAL_MASS_ENTITIES
    .map((ent) => {
      const crit = ent.criteria(v, s);
      const pos = crit.filter((c) => c.state > 0).length;
      const neg = crit.filter((c) => c.state < 0).length;
      return { ent, pos, neg, score: pos * 2 - neg * 3 };
    })
    .sort((a, b) => b.score - a.score);

  const top = rankedAll[0];
  const coreDone = ['PAX8', 'CA-IX', 'CK7', 'CD10', 'AMACR', 'CD117'].filter((n) => s.done(n)).length;
  const discDone = ['GATA3', 'p63', 'HMB45', 'Melan-A', 'Cathepsin K', 'SDHB', 'FH', 'INI1', 'ALK'].filter((n) => s.done(n)).length;
  const pitfalls = pitfallSummary(v, s);
  const holdAction = recommendedHoldBundle(v, s, activeGroup);

  const funnelSteps = [
    {
      id: 'gate_pattern',
      title: '1. Dominant Cytomorphologic Pattern',
      state: v?.pattern && v.pattern !== 'Not selected' ? 'settled' : 'next',
      summary: v?.pattern && v.pattern !== 'Not selected'
        ? `Branch selected: ${v.pattern}`
        : 'Pick the predominant pattern on H&E to narrow the differential and tail IHC panels.',
      quickField: 'pattern',
      alwaysShowQuickField: true,
      source: SRC.who,
    },
    {
      id: 'gate_core_ihc',
      title: '2. First-Line Renal Panel (QMH)',
      state: coreDone >= 3 ? 'settled' : 'next',
      summary: coreDone
        ? `${coreDone}/6 first-line markers recorded (PAX8, CA-IX, CK7, CD10, AMACR, CD117).`
        : 'Record core renal lineage and box-like vs cup-shaped CA-IX staining.',
      quickPills: [
        { id: 'pax8_pos', label: 'PAX8+', active: v?.pax8 === 'Positive (diffuse)', patch: { pax8: 'Positive (diffuse)' } },
        { id: 'pax8_neg', label: 'PAX8−', active: v?.pax8 === 'Negative', patch: { pax8: 'Negative' } },
        { id: 'caix_box', label: 'CA-IX box+', active: s.caixBox, patch: { caix: 'Diffuse membranous (box-like)' } },
        { id: 'caix_cup', label: 'CA-IX cup+', active: s.caixCup, patch: { caix: 'Cup-shaped (luminal-sparing)' } },
        { id: 'ck7_diff', label: 'CK7 diff+', active: s.ck7Diff, patch: { ck7: 'Positive (diffuse)' } },
        { id: 'ck7_neg', label: 'CK7−', active: s.ck7Neg, patch: { ck7: 'Negative' } },
        { id: 'cd10_pos', label: 'CD10+', active: v?.cd10 === 'Positive', patch: { cd10: 'Positive' } },
        { id: 'amacr_pos', label: 'AMACR+', active: v?.amacr === 'Positive', patch: { amacr: 'Positive' } },
        { id: 'cd117_pos', label: 'CD117+', active: v?.cd117 === 'Positive (membranous)', patch: { cd117: 'Positive (membranous)' } },
        { id: 'cd117_neg', label: 'CD117−', active: v?.cd117 === 'Negative', patch: { cd117: 'Negative' } },
      ],
      atlasTarget: { fieldId: 'caix', groupHeading: 'CA-IX diffuse membranous (box-like)' },
    },
    {
      id: 'gate_discriminators',
      title: '3. Branch-Specific Discriminators',
      state: discDone >= 1 ? 'settled' : 'next',
      summary: discDone
        ? `${discDone} discriminator stain(s) recorded.`
        : 'Add targeted markers for urothelial, AML, oncocytic, or molecularly defined RCCs.',
      quickPills: [
        { id: 'gata3_pos', label: 'GATA3+', active: v?.gata3 === 'Positive', patch: { gata3: 'Positive' } },
        { id: 'p63_pos', label: 'p63+', active: v?.p63 === 'Positive', patch: { p63: 'Positive' } },
        { id: 'hmb45_pos', label: 'HMB45+', active: v?.hmb45 === 'Positive', patch: { hmb45: 'Positive' } },
        { id: 'melana_pos', label: 'Melan-A+', active: v?.melanA === 'Positive', patch: { melanA: 'Positive' } },
        { id: 'catk_pos', label: 'Cat K+', active: v?.cathepsinK === 'Positive', patch: { cathepsinK: 'Positive' } },
        { id: 'sdhb_lost', label: 'SDHB lost', active: v?.sdhb === 'Lost (deficient)', patch: { sdhb: 'Lost (deficient)' } },
        { id: 'fh_lost', label: 'FH lost', active: v?.fh === 'Lost (deficient)', patch: { fh: 'Lost (deficient)' } },
        { id: 'ini1_lost', label: 'INI1 lost', active: v?.ini1 === 'Lost (deficient)', patch: { ini1: 'Lost (deficient)' } },
        { id: 'alk_pos', label: 'ALK+', active: v?.alk === 'Positive', patch: { alk: 'Positive' } },
      ],
      source: SRC.gups,
    },
    {
      id: 'gate_pitfalls',
      title: '4. Core-Biopsy Pitfalls & Grading Rules',
      state: pitfalls.length === 0 ? 'settled' : 'next',
      summary: pitfalls.length
        ? pitfalls.join(' ')
        : isUngraded(v)
          ? `${v?.dx || 'Selected entity'} is NOT assigned a WHO/ISUP nucleolar grade.`
          : 'No active IHC/entity or grading conflicts detected.',
      rule: 'GUPS 2021: prefer "Low-grade oncocytic renal neoplasm, favour renal oncocytoma" over definitive oncocytoma on needle cores.',
      quickField: isUngraded(v) ? null : 'grade',
      source: SRC.rcpath,
    },
    {
      id: 'gate_working_dx',
      title: '5. Working Diagnosis & One-Click Apply',
      state: v?.dx && coreDone >= 1 ? 'settled' : 'next',
      summary: top && top.pos > 0
        ? `Top IHC fit: ${top.ent.entity} (${top.pos} matching marker${top.pos === 1 ? '' : 's'}).`
        : `Current entity on form: ${v?.dx || DX_CLEAR_CELL}.`,
      quickPills: [
        ...(top && top.pos > 0 ? [{
          id: 'apply_top',
          label: `Apply: ${top.ent.entity.length > 34 ? `${top.ent.entity.slice(0, 32)}\u2026` : top.ent.entity}`,
          active: v?.dx === top.ent.entity,
          patch: top.ent.patch,
          toast: `Applied ${top.ent.entity}`,
        }] : []),
        {
          id: 'apply_gups_onco',
          label: 'GUPS: Favour oncocytoma',
          active: v?.dx === DX_ONCOCYTIC_FAVOUR_ONCO,
          patch: { dx: DX_ONCOCYTIC_FAVOUR_ONCO, pattern: 'Oncocytic / eosinophilic', grade: 'Not applicable' },
          toast: 'Set GUPS conservative oncocytic wording',
        },
        {
          id: 'apply_ccprct',
          label: 'CCPRCT (ungraded)',
          active: v?.dx === DX_CCPRCT,
          patch: { dx: DX_CCPRCT, pattern: 'Clear cell / clear-to-papillary', grade: 'Not applicable' },
          toast: 'Applied Clear cell papillary renal cell tumour',
        },
      ],
      atlasTarget: top?.ent?.atlasTarget || { fieldId: 'dx', groupHeading: 'Clear cell renal cell carcinoma' },
    },
  ];

  const contextPills = [];
  if (v?.side && v.side !== 'Not specified') contextPills.push(v.side);
  if (s.isLost('SDHB')) contextPills.push('SDHB lost');
  if (s.isLost('FH')) contextPills.push('FH lost');
  if (s.isLost('INI1')) contextPills.push('INI1 lost');
  if (s.caixCup) contextPills.push('CA-IX cup');

  return {
    badge: 'WHO 5e / GUPS Renal Mass Biopsy',
    title: 'Renal Mass Biopsy Diagnostic Funnel',
    contextPills,
    funnelSteps,
    matrixGroups,
    activeMatrixGroup: activeGroup,
    matrixCards,
    footer: {
      eyebrow: 'Working Assessment (Core Biopsy)',
      headline: top && top.pos > 0 ? top.ent.entity : (v?.dx || DX_CLEAR_CELL),
      nextTest: holdAction.recommendedIhc.length
        ? holdAction.recommendedIhc.slice(0, 4).join(', ')
        : '',
      derivationBasis: pitfalls[0] || (top && top.pos > 0 ? `${top.pos} IHC match(es) · GUPS/WHO 5e` : 'Pick pattern or IHC pills to rank'),
      holdAction,
    },
  };
}

export function renderRenalMassAlgoDrawer(container, ctx) {
  return renderAlgoDrawer(container, ctx);
}

// Re-export entity constants for tests
export { DX_CLEAR_CELL, DX_CCPRCT, DX_ONCOCYTIC_FAVOUR_ONCO, DX_UROTHELIAL, DX_AML, DX_SDH, DX_FH, DX_RMC, DX_XGP };
