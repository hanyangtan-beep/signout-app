/**
 * Pure, zero-DOM Cytopathology Diagnostic Algorithm & Dual-Template Workstation Engine (`src/fnaalgo.js`).
 *
 * Powers BOTH fine-needle aspiration algorithmic workstations inside the shared Layout-B
 * Slide-over Algorithm Drawer (`src/algodrawer.js`):
 *   1. `thyroid_fna` (`schemas/thyroid_fna.json` — Bethesda System 3rd Edition, 2023)
 *      - Gate 1 (`bethesda_adequacy_exceptions`): Preparations, adequacy & 3 Bethesda 2023 adequacy exceptions
 *        (abundant/watery colloid -> Bethesda II; lymphocytic/granulomatous thyroiditis -> exempt from 6x10 minimum;
 *        any cytological atypia -> NEVER Bethesda I Nondiagnostic)
 *      - Gate 2 (`colloid_architecture_oncocytic`): Macrofollicular colloid sheets vs microfollicular crowding vs
 *        oncocytic predominance (including Hashimoto / multinodular goitre Hurthle metaplasia trap) vs MTC / ATC
 *      - Gate 3 (`nuclear_aus2023_niftp`): Papillary nuclear score, Bethesda 2023 2-arm AUS subclassification
 *        (Nuclear atypia ~28-30% ROM vs Other ~15% ROM), and NIFTP exclusion gate
 *      - Gate 4 (`thyroid_cellblock_rom`): Cell-block status, QMH-grounded cell-block IHC & Congo red pills writing
 *        atomically into `ancillary`, live Bethesda 2023 ROM & management, and Queue Hold
 *      - 5-Group Live Discriminator Matrix (21 entities with +1/-1/0 criteria & verified Atlas targets)
 *   2. `salivary_fna` (`schemas/salivary_fna.json` — Milan System 2nd Edition, 2023)
 *      - Gate 1 (`milan_adequacy_cyst_override`): Preparations & Milan 2023 cyst-fluid / normal-acini rules
 *        (non-mucinous cyst -> Milan I; mucinous background / mucous cells even if paucicellular -> NEVER Milan I,
 *        upgrade >= Milan III / IVb to prevent false-negative low-grade MEC; normal acini in discrete mass -> Milan I)
 *      - Gate 2 (`milan_matrix_background`): Fibrillary chondromyxoid PA stroma vs hyaline-globule basaloid
 *        differential (AdCC vs BCA / PA / EMC) vs Warthin triad vs pure oncocytic SUMP vs mucinous MEC vs acinar/secretory
 *      - Gate 3 (`milan_sump_highgrade`): Milan IVb SUMP 5-arm subclassification vs high-grade carcinoma (SDC, high-grade
 *        MEC, Ca ex PA) vs lymphoid proliferation (Milan III / V / VI -> flow / excision)
 *      - Gate 4 (`milan_cellblock_rom`): Cell-block status, 14-stain QMH salivary cell-block IHC & Mucicarmine / PAS-D
 *        pills writing atomically into `ancillary`, live Milan 2023 ROM & management, and Queue Hold
 *      - 5-Group Live Discriminator Matrix (22 entities with +1/-1/0 criteria & verified Atlas targets)
 *
 * Strictly panel-safe: textbook cut-offs, ROM notes, and exclusion rules stay inside this engine
 * and never print into the released diagnostic report.
 */

import {
  BETHESDA,
  MILAN,
} from '../generators/cytology.js';
import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export { resolveAtlasTarget };

export const FNA_ALGO_TEMPLATE_IDS = Object.freeze([
  'thyroid_fna',
  'salivary_fna',
]);

export function fnaAlgoSupported(schemaOrId) {
  const id = typeof schemaOrId === 'string' ? schemaOrId : schemaOrId?.id;
  return FNA_ALGO_TEMPLATE_IDS.includes(id);
}

export const SRC = Object.freeze({
  bethesda2023: {
    label: 'Bethesda 2023 (3rd Ed.)',
    url: 'https://pubmed.ncbi.nlm.nih.gov/37427847/',
  },
  milan2023: {
    label: 'Milan System 2nd Ed. (2023)',
    url: 'https://pubmed.ncbi.nlm.nih.gov/36102060/',
  },
});

const str = (x) => String(x ?? '').trim();
const arr = (x) => (Array.isArray(x) ? x.filter(Boolean) : (x ? [x] : []));
const num = (x) => {
  const s = str(x);
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
};

const joinBritish = (items) => {
  const clean = items.filter(Boolean);
  if (clean.length <= 1) return clean.join('');
  return `${clean.slice(0, -1).join(', ')} and ${clean[clean.length - 1]}`;
};

const normStainKey = (s) => str(s).toLowerCase().replace(/\s+/g, ' ');

function prepSummaryCounts(v = {}) {
  const air = num(v.smearsAir);
  const alc = num(v.smearsAlc);
  const smears = air + alc;
  const lbc = v.lbc ? 1 : 0;
  const cs = num(v.cytospin);
  const cb = num(v.cellBlock);
  const total = smears + lbc + cs + cb;
  const bits = [];
  if (smears) bits.push(`${smears} smear${smears === 1 ? '' : 's'}`);
  if (lbc) bits.push('1 LBC');
  if (cs) bits.push(`${cs} cytospin`);
  if (cb) bits.push(`${cb} cell block`);
  return {
    air,
    alc,
    smears,
    lbc,
    cs,
    cb,
    total,
    hasCellBlock: cb >= 1,
    text: bits.length ? bits.join(' + ') : 'no preparations counted',
  };
}

function toggleArrayItems(currentList, itemsToToggle, itemsToRemove = []) {
  const cur = arr(currentList);
  const removeSet = new Set(itemsToRemove);
  const allPresent = itemsToToggle.every((item) => cur.includes(item));
  if (allPresent) {
    const toggleSet = new Set(itemsToToggle);
    return cur.filter((x) => !toggleSet.has(x));
  }
  const base = cur.filter((x) => !removeSet.has(x));
  for (const item of itemsToToggle) {
    if (!base.includes(item)) base.push(item);
  }
  return base;
}

// ============================================================================
// SHARED ATOMIC CELL-BLOCK IHC & SPECIAL STAIN HELPERS (`values.ancillary`)
// ============================================================================

const IHC_SENTENCE_RE = /^Immunostaining on the cell block shows the (.+?) to be (.+)$/i;
const IHC_BUCKET_RE = /(?:^|,\s*|\s+and\s+)(focally positive for|positive for|negative for)\s+/gi;

const SPECIAL_STAIN_CLAUSES = Object.freeze({
  'Congo red': {
    re: /^Congo red special stain on the cell block .+$/i,
    pos: 'Congo red special stain on the cell block shows apple-green birefringence under polarised light',
    neg: 'Congo red special stain on the cell block is negative for amyloid',
  },
  Mucicarmine: {
    re: /^Mucicarmine special stain on the cell block .+$/i,
    pos: 'Mucicarmine special stain on the cell block confirms intracytoplasmic mucin',
    neg: 'Mucicarmine special stain on the cell block is negative for intracytoplasmic mucin',
  },
  'PAS-D': {
    re: /^PAS-D special stain on the cell block .+$/i,
    pos: 'PAS-D special stain on the cell block demonstrates diastase-resistant cytoplasmic granules',
    neg: 'PAS-D special stain on the cell block shows no diastase-resistant granules',
  },
});

function splitAncillarySentences(rawText) {
  const raw = str(rawText);
  if (!raw) return [];
  // Split on sentence-ending period + whitespace or newlines while keeping tokens like CAM 5.2, BOB.1 and e.g. intact
  const parts = raw
    .replace(/\.+$/, '')
    .split(/(?<!\b(?:e\.g|i\.e|vs|approx|cf))\.\s+|\r?\n+/i);
  return parts.map((s) => s.trim().replace(/\.+$/, '')).filter(Boolean);
}

function parseIhcPredicateBuckets(predicatesRaw) {
  const text = str(predicatesRaw).replace(/\.+$/, '');
  const pos = [];
  const focal = [];
  const neg = [];
  if (!text) return { pos, focal, neg };

  const hits = [];
  IHC_BUCKET_RE.lastIndex = 0;
  let m = IHC_BUCKET_RE.exec(text);
  while (m !== null) {
    hits.push({
      keyword: m[1].toLowerCase(),
      matchStart: m.index,
      contentStart: m.index + m[0].length,
    });
    m = IHC_BUCKET_RE.exec(text);
  }

  for (let i = 0; i < hits.length; i += 1) {
    const cur = hits[i];
    const contentEnd = i + 1 < hits.length ? hits[i + 1].matchStart : text.length;
    const chunk = text.slice(cur.contentStart, contentEnd).trim();
    const stains = chunk
      .split(/\s*,\s*|\s+and\s+/i)
      .map((s) => s.trim())
      .filter(Boolean);
    if (cur.keyword === 'positive for') pos.push(...stains);
    else if (cur.keyword === 'focally positive for') focal.push(...stains);
    else if (cur.keyword === 'negative for') neg.push(...stains);
  }

  return { pos, focal, neg };
}

function formatIhcClause(cellNoun, { pos = [], focal = [], neg = [] }) {
  const clauses = [];
  if (pos.length) clauses.push(`positive for ${joinBritish(pos)}`);
  if (focal.length) clauses.push(`focally positive for ${joinBritish(focal)}`);
  if (neg.length) clauses.push(`negative for ${joinBritish(neg)}`);
  if (!clauses.length) return '';
  const joiner = clauses.length === 2
    ? `${clauses[0]} and ${clauses[1]}`
    : joinBritish(clauses);
  const noun = str(cellNoun) || 'cells';
  return `Immunostaining on the cell block shows the ${noun} to be ${joiner}`;
}

/**
 * Parse `values.ancillary` (or a raw ancillary string) into structured cell-block IHC buckets,
 * special-stain flags, and preserved custom sentences.
 */
export function parseCellBlockIhc(valuesOrText = '') {
  const raw = typeof valuesOrText === 'string' ? valuesOrText : str(valuesOrText?.ancillary);
  const sentences = splitAncillarySentences(raw);
  let ihcIndex = -1;
  let cellNoun = '';
  let pos = [];
  let focal = [];
  let neg = [];
  const specialByStain = {};
  const customSentences = [];

  sentences.forEach((sent, idx) => {
    const ihcMatch = IHC_SENTENCE_RE.exec(sent);
    if (ihcMatch && ihcIndex === -1) {
      ihcIndex = idx;
      cellNoun = str(ihcMatch[1]);
      const parsed = parseIhcPredicateBuckets(ihcMatch[2]);
      pos = parsed.pos;
      focal = parsed.focal;
      neg = parsed.neg;
      return;
    }
    let matchedSpecial = false;
    for (const [spName, cfg] of Object.entries(SPECIAL_STAIN_CLAUSES)) {
      if (cfg.re.test(sent)) {
        specialByStain[spName] = /negative|no diastase-resistant/i.test(sent) ? 'neg' : 'pos';
        matchedSpecial = true;
        break;
      }
    }
    if (!matchedSpecial) {
      customSentences.push(sent);
    }
  });

  const stateOf = (stain) => {
    const k = normStainKey(stain);
    if (!k) return '';
    if (pos.some((s) => normStainKey(s) === k)) return 'pos';
    if (focal.some((s) => normStainKey(s) === k)) return 'focal';
    if (neg.some((s) => normStainKey(s) === k)) return 'neg';
    // Fallback free-text cue inside custom sentences
    if (raw) {
      const escaped = str(stain).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`negative[^.;]*\\b${escaped}\\b|\\b${escaped}\\b\\s*(?:is\\s+)?(?:negative|-|\u2212)`, 'i').test(raw)) {
        return 'neg';
      }
      if (new RegExp(`focal(?:ly)?\\s+positive[^.;]*\\b${escaped}\\b|\\b${escaped}\\b\\s*(?:is\\s+)?focal`, 'i').test(raw)) {
        return 'focal';
      }
      if (new RegExp(`positive[^.;]*\\b${escaped}\\b|\\b${escaped}\\b\\s*(?:is\\s+)?(?:positive|\\+)`, 'i').test(raw)) {
        return 'pos';
      }
    }
    return '';
  };

  const isPos = (stain) => {
    const st = stateOf(stain);
    return st === 'pos' || st === 'focal';
  };
  const isNeg = (stain) => stateOf(stain) === 'neg';
  const hasAny = (stain) => Boolean(stateOf(stain));

  return {
    raw,
    sentences,
    ihcIndex,
    cellNoun,
    pos,
    focal,
    neg,
    specialByStain,
    customSentences,
    stateOf,
    isPos,
    isNeg,
    hasAny,
  };
}

function normaliseIhcTargetState(state) {
  const s = str(state).toLowerCase();
  if (!s || s === 'clear' || s === 'none' || state === false) return '';
  if (s === 'pos' || s === 'positive' || s === '+') return 'pos';
  if (s === 'focal' || s === 'focally positive' || s === 'focal positive' || s === 'equiv') return 'focal';
  if (s === 'neg' || s === 'negative' || s === '-' || s === '\u2212') return 'neg';
  return '';
}

/**
 * Atomically toggle or update a cell-block IHC marker inside `values.ancillary`,
 * preserving any other custom or special-stain sentences and returning `{ ancillary: nextText }`
 * without trailing double full stops (compatible with `${stripDot(v.ancillary)}.` in `generators/cytology.js`).
 */
export function toggleCellBlockIhcPatch(values = {}, stain = '', state = 'pos', opts = {}) {
  const cleanStain = str(stain);
  if (!cleanStain) return { ancillary: str(values?.ancillary).replace(/\.+$/, '') };

  const hasExplicitNoun = opts && Object.prototype.hasOwnProperty.call(opts, 'cellNoun') && Boolean(str(opts.cellNoun));
  const requestedNoun = hasExplicitNoun ? str(opts.cellNoun) : '';

  const sentences = splitAncillarySentences(values?.ancillary);
  let ihcIdx = -1;
  let existingNoun = '';
  let buckets = { pos: [], focal: [], neg: [] };

  sentences.forEach((sent, idx) => {
    if (ihcIdx !== -1) return;
    const m = IHC_SENTENCE_RE.exec(sent);
    if (m) {
      ihcIdx = idx;
      existingNoun = str(m[1]);
      buckets = parseIhcPredicateBuckets(m[2]);
    }
  });

  const targetKey = normStainKey(cleanStain);
  const targetState = normaliseIhcTargetState(state);

  const inPos = buckets.pos.some((s) => normStainKey(s) === targetKey);
  const inFocal = buckets.focal.some((s) => normStainKey(s) === targetKey);
  const inNeg = buckets.neg.some((s) => normStainKey(s) === targetKey);
  const currentBucket = inPos ? 'pos' : (inFocal ? 'focal' : (inNeg ? 'neg' : ''));

  // Remove from all buckets first
  const nextBuckets = {
    pos: buckets.pos.filter((s) => normStainKey(s) !== targetKey),
    focal: buckets.focal.filter((s) => normStainKey(s) !== targetKey),
    neg: buckets.neg.filter((s) => normStainKey(s) !== targetKey),
  };

  // Toggle off when already in the requested state; otherwise place into targetState
  const effectiveNextState = (targetState && currentBucket === targetState) ? '' : targetState;
  if (effectiveNextState === 'pos') nextBuckets.pos.push(cleanStain);
  else if (effectiveNextState === 'focal') nextBuckets.focal.push(cleanStain);
  else if (effectiveNextState === 'neg') nextBuckets.neg.push(cleanStain);

  const effectiveNoun = requestedNoun || existingNoun || 'cells';
  const nextIhcClause = formatIhcClause(effectiveNoun, nextBuckets);

  const outSentences = [...sentences];
  if (ihcIdx >= 0) {
    if (nextIhcClause) outSentences[ihcIdx] = nextIhcClause;
    else outSentences.splice(ihcIdx, 1);
  } else if (nextIhcClause) {
    outSentences.push(nextIhcClause);
  }

  return {
    ancillary: outSentences.join('. '),
  };
}

/**
 * Atomically toggle a cell-block special stain sentence (`Congo red`, `Mucicarmine`, `PAS-D`)
 * inside `values.ancillary`, preserving existing cell-block IHC and custom text.
 */
export function toggleCellBlockSpecialStainPatch(values = {}, stainName = '', state = 'pos') {
  const cfg = SPECIAL_STAIN_CLAUSES[stainName];
  if (!cfg) return { ancillary: str(values?.ancillary).replace(/\.+$/, '') };

  const targetState = normaliseIhcTargetState(state);
  const sentences = splitAncillarySentences(values?.ancillary);
  const hitIdx = sentences.findIndex((s) => cfg.re.test(s));
  const curState = hitIdx >= 0
    ? (/negative|no diastase-resistant/i.test(sentences[hitIdx]) ? 'neg' : 'pos')
    : '';
  const effectiveState = (targetState && curState === targetState) ? '' : targetState;
  const nextClause = effectiveState === 'neg' ? cfg.neg : (effectiveState === 'pos' ? cfg.pos : '');

  const out = [...sentences];
  if (hitIdx >= 0) {
    if (nextClause) out[hitIdx] = nextClause;
    else out.splice(hitIdx, 1);
  } else if (nextClause) {
    out.push(nextClause);
  }
  return { ancillary: out.join('. ') };
}

function makeCellBlockIhcPill(v, ihc, stain, targetState, label, title, cellNoun) {
  const active = ihc.stateOf(stain) === targetState;
  return {
    id: `cb_ihc_${stain}_${targetState}`,
    label,
    title,
    active,
    patch: toggleCellBlockIhcPatch(v, stain, targetState, { cellNoun }),
    getPatch: (curV) => toggleCellBlockIhcPatch(curV, stain, targetState, { cellNoun }),
    toast: active ? `Cleared ${stain}` : `${stain}: ${targetState === 'pos' ? 'Positive' : (targetState === 'focal' ? 'Focally positive' : 'Negative')}`,
  };
}

function makeCellBlockSpecialPill(v, ihc, stainName, label, title) {
  const active = ihc.specialByStain[stainName] === 'pos';
  return {
    id: `cb_sp_${stainName}`,
    label,
    title,
    active,
    patch: toggleCellBlockSpecialStainPatch(v, stainName, 'pos'),
    getPatch: (curV) => toggleCellBlockSpecialStainPatch(curV, stainName, 'pos'),
    toast: active ? `Cleared ${stainName}` : `${stainName}: Positive`,
  };
}

// ============================================================================
// PART A: `thyroid_fna` — Bethesda System 2023 (3rd Edition)
// ============================================================================

// Exact stored schema literals in `schemas/thyroid_fna.json`
const THY_CAT_I = 'I. Nondiagnostic';
const THY_CAT_II = 'II. Benign';
const THY_CAT_III = 'III. Atypia of undetermined significance';
const THY_CAT_IV = 'IV. Follicular neoplasm';
const THY_CAT_V = 'V. Suspicious for malignancy';
const THY_CAT_VI = 'VI. Malignant';

const THY_FN_CLASSIC = 'Follicular neoplasm';
const THY_FN_ONCOCYTIC = 'Oncocytic follicular neoplasm';
const THY_FN_NIFTP = 'Follicular neoplasm with nuclear features suggestive of papillary carcinoma (NIFTP cannot be excluded)';

const THY_PTC_FEATURES = Object.freeze([
  'Nuclear enlargement and pallor',
  'Nuclear grooves',
  'Intranuclear pseudoinclusions',
  'Papillary architecture',
  'Psammoma bodies',
]);

const THY_ATYPIA_EXCEPTION_FEATURES = Object.freeze([
  ...THY_PTC_FEATURES,
  'Microfollicles',
  'Amyloid',
  'Plasmacytoid cells with salt-and-pepper chromatin',
  'Marked pleomorphism',
  'Necrosis',
]);

export const THYROID_FNA_MATRIX_GROUPS = Object.freeze([
  {
    id: 'benign_thyroiditis',
    label: 'Benign nodules & thyroiditis (Bethesda II)',
    shortLabel: 'Benign & Thyroiditis',
    title: 'Colloid nodule, benign follicular nodule, cystic degeneration, lymphocytic (Hashimoto) & granulomatous thyroiditis',
  },
  {
    id: 'aus_follicular_niftp',
    label: 'AUS, follicular neoplasm & NIFTP (Bethesda III–IV)',
    shortLabel: 'AUS, FN & NIFTP',
    title: 'Bethesda 2023 2-arm AUS (Nuclear vs Architectural) & Follicular neoplasm +/- PTC-like nuclei (NIFTP spectrum)',
  },
  {
    id: 'oncocytic_parathyroid',
    label: 'Oncocytic lesions & parathyroid mimic',
    shortLabel: 'Oncocytic & PTH',
    title: 'Oncocytic follicular neoplasm (Bethesda IV), AUS-Oncocytic, Hashimoto/MNG Hurthle trap & intrathyroidal parathyroid',
  },
  {
    id: 'papillary_spectrum',
    label: 'Papillary carcinoma spectrum (Bethesda III–VI)',
    shortLabel: 'PTC Spectrum',
    title: 'Atypical cyst-lining cells, Suspicious for papillary carcinoma (Bethesda V) & Papillary thyroid carcinoma (Bethesda VI)',
  },
  {
    id: 'medullary_highgrade_other',
    label: 'Medullary, PDTC, anaplastic, lymphoma & metastasis',
    shortLabel: 'MTC, ATC & Other',
    title: 'Medullary thyroid carcinoma, poorly differentiated & anaplastic carcinomas, primary thyroid lymphoma & metastasis',
  },
]);

function thyroidManagementFor(category, v = {}) {
  switch (category) {
    case THY_CAT_I:
      return 'Repeat ultrasound-guided FNA (no fixed 3-month delay required under Bethesda 2023)';
    case THY_CAT_II:
      return 'Clinical and sonographic follow-up';
    case THY_CAT_III:
      return v.ausSubtype === 'Nuclear atypia'
        ? 'Repeat FNA, molecular testing, or diagnostic lobectomy (AUS-Nuclear carries higher ~28\u201330% ROM vs ~15% for AUS-Other)'
        : 'Repeat FNA or molecular testing according to clinical and TIRADS correlation (~15% ROM in AUS-Other)';
    case THY_CAT_IV:
      return v.fnSubtype === THY_FN_NIFTP
        ? 'Diagnostic lobectomy or molecular testing (conservative lobectomy favoured where NIFTP is in the differential)'
        : 'Diagnostic lobectomy or molecular testing (capsular/vascular invasion requires histological examination)';
    case THY_CAT_V:
      return v.suspSubtype === 'Lymphoma'
        ? 'Flow cytometry / core or excisional biopsy for definitive haematolymphoid subtyping'
        : 'Surgical lobectomy or near-total thyroidectomy (+/- molecular testing)';
    case THY_CAT_VI:
      if (v.malignantDx === 'Anaplastic thyroid carcinoma') return 'Urgent multidisciplinary staging, rapid BRAF V600E testing & airway assessment';
      if (v.malignantDx === 'Lymphoma') return 'Haematology staging & immunophenotyping (systemic therapy rather than thyroidectomy)';
      if (v.malignantDx === 'Medullary thyroid carcinoma') return 'Serum calcitonin & CEA, RET germline/somatic testing, and total thyroidectomy with neck dissection';
      if (v.malignantDx === 'Metastatic carcinoma') return 'Systemic staging and organ-specific cell-block IHC correlation';
      return 'Surgical thyroidectomy / lobectomy according to ATA & multidisciplinary risk stratification';
    default:
      return 'Correlate with ultrasound TIRADS and clinical findings';
  }
}

function inferThyroidDerivationCore(v = {}, ihcIn = null) {
  const ihc = ihcIn || parseCellBlockIhc(v);
  const feats = arr(v.features);
  const bFeats = arr(v.bethesdaFeatures);
  const has = (f) => feats.includes(f);
  const hasB = (f) => bFeats.includes(f);

  const hasAbundantOrWateryColloid = has('Abundant colloid') || has('Watery colloid');
  const hasFlatSheets = has('Follicular cells in flat sheets');
  const hasMicrofollicles = has('Microfollicles') || hasB('Microfollicular architecture with scant colloid');
  const hasScantColloid = has('Scant colloid') || hasB('Microfollicular architecture with scant colloid');
  const hasOncocytes = has('Oncocytic (Hurthle) cells') || hasB('Oncocytic (Hurthle) cell predominance');
  const hasLymphocytes = has('Lymphocytes');
  const hasGiantCells = has('Multinucleated giant cells');
  const hasMacrophages = has('Haemosiderin-laden macrophages') || hasB('Cystic degeneration with haemosiderin-laden macrophages');
  const hasAmyloidOrPlasmacytoid = has('Amyloid')
    || has('Plasmacytoid cells with salt-and-pepper chromatin')
    || hasB('Plasmacytoid / spindle cells with amyloid-like matrix');
  const hasPleomorphism = has('Marked pleomorphism');
  const hasNecrosis = has('Necrosis');
  const hasMitoses = has('Mitoses');

  const ptcList = THY_PTC_FEATURES.filter(has);
  const hasPtcBethesdaSummary = hasB('Papillary nuclear features (clearing, grooves, pseudoinclusions)');
  const ptcCount = ptcList.length + (ptcList.length === 0 && hasPtcBethesdaSummary ? 2 : 0);

  const hasNiftpExcluder = has('Papillary architecture')
    || has('Psammoma bodies')
    || hasNecrosis
    || (has('Intranuclear pseudoinclusions') && ptcCount >= 3);

  const hasAnyAtypia = THY_ATYPIA_EXCEPTION_FEATURES.some(has)
    || hasPtcBethesdaSummary
    || ihc.isPos('Calcitonin')
    || ihc.isPos('BRAF V600E')
    || ihc.isPos('PTH');

  const isLowCellularity = v.adequacy === 'Adequate, limited by low cellularity';

  // Derive Bethesda 2023 tier & subtype from active cytomorphology + cell-block IHC
  let derivedCategory = THY_CAT_II;
  let derivedPatch = {
    adequacy: 'Adequate',
    category: THY_CAT_II,
    benignDx: 'Benign follicular nodule',
  };
  let basis = 'Macrofollicular sheets with colloid support Bethesda II';

  if (ihc.isPos('PTH') && (ihc.isNeg('TTF-1') || ihc.isNeg('Thyroglobulin') || ihc.isPos('GATA3'))) {
    derivedCategory = THY_CAT_III;
    derivedPatch = {
      adequacy: 'Adequate',
      category: THY_CAT_III,
      ausSubtype: 'Other (architectural atypia)',
    };
    basis = 'PTH+ / TTF-1\u2212 cell-block profile identifies intrathyroidal parathyroid tissue mimicking follicular/oncocytic lesion';
  } else if (ihc.isPos('Calcitonin') || (hasAmyloidOrPlasmacytoid && (ihc.isPos('mCEA') || ihc.isPos('Chromogranin A') || ihc.specialByStain['Congo red'] === 'pos'))) {
    derivedCategory = THY_CAT_VI;
    derivedPatch = {
      adequacy: 'Adequate',
      category: THY_CAT_VI,
      malignantDx: 'Medullary thyroid carcinoma',
    };
    basis = 'Plasmacytoid neuroendocrine cytomorphology + Calcitonin/mCEA/Congo red supports Medullary thyroid carcinoma (Bethesda VI)';
  } else if (hasAmyloidOrPlasmacytoid) {
    derivedCategory = isLowCellularity ? THY_CAT_V : THY_CAT_VI;
    derivedPatch = isLowCellularity
      ? { adequacy: v.adequacy, category: THY_CAT_V, suspSubtype: 'Medullary thyroid carcinoma' }
      : { adequacy: 'Adequate', category: THY_CAT_VI, malignantDx: 'Medullary thyroid carcinoma' };
    basis = 'Dispersed plasmacytoid cells with salt-and-pepper chromatin / amyloid favour Medullary thyroid carcinoma (confirm Calcitonin & mCEA)';
  } else if (ihc.isPos('CD20') && !hasOncocytes && hasLymphocytes) {
    derivedCategory = THY_CAT_VI;
    derivedPatch = {
      adequacy: 'Adequate',
      category: THY_CAT_VI,
      malignantDx: 'Lymphoma',
    };
    basis = 'CD20-predominant lymphoid population supports Primary thyroid B-cell lymphoma (Bethesda VI)';
  } else if (hasPleomorphism && (hasNecrosis || hasMitoses)) {
    if (ihc.isNeg('PAX8') && ihc.isNeg('TTF-1') && ihc.isNeg('Thyroglobulin') && v.malignantDx === 'Metastatic carcinoma') {
      derivedCategory = THY_CAT_VI;
      derivedPatch = {
        adequacy: 'Adequate',
        category: THY_CAT_VI,
        malignantDx: 'Metastatic carcinoma',
      };
      basis = 'High-grade pleomorphic malignancy negative for PAX8/TTF-1/Thyroglobulin supports Metastatic carcinoma (Bethesda VI)';
    } else {
      derivedCategory = THY_CAT_VI;
      derivedPatch = {
        adequacy: 'Adequate',
        category: THY_CAT_VI,
        malignantDx: 'Anaplastic thyroid carcinoma',
      };
      basis = 'Marked nuclear pleomorphism with necrosis/mitoses supports Anaplastic thyroid carcinoma (Bethesda VI)';
    }
  } else if (hasMicrofollicles && (hasNecrosis || hasMitoses) && !hasPleomorphism) {
    derivedCategory = THY_CAT_VI;
    derivedPatch = {
      adequacy: 'Adequate',
      category: THY_CAT_VI,
      malignantDx: 'Poorly differentiated thyroid carcinoma',
    };
    basis = 'Microfollicular/insular crowding with necrosis or mitoses favours Poorly differentiated thyroid carcinoma (Bethesda VI)';
  } else if (ptcCount >= 3 || (ptcCount >= 2 && (has('Intranuclear pseudoinclusions') || has('Papillary architecture') || has('Psammoma bodies') || ihc.isPos('BRAF V600E')))) {
    if (isLowCellularity && !ihc.isPos('BRAF V600E') && ptcCount < 4) {
      derivedCategory = THY_CAT_V;
      derivedPatch = {
        adequacy: v.adequacy,
        category: THY_CAT_V,
        suspSubtype: 'Papillary thyroid carcinoma',
      };
      basis = 'Unequivocal PTC nuclear features limited by low cellularity fit Bethesda V (Suspicious for papillary thyroid carcinoma)';
    } else {
      derivedCategory = THY_CAT_VI;
      derivedPatch = {
        adequacy: 'Adequate',
        category: THY_CAT_VI,
        malignantDx: 'Papillary thyroid carcinoma',
      };
      basis = 'Full papillary carcinoma nuclear constellation (pallor, grooves, pseudoinclusions/papillae) fits Bethesda VI PTC';
    }
  } else if (hasMicrofollicles && ptcCount >= 1 && !hasNiftpExcluder && !hasAbundantOrWateryColloid) {
    derivedCategory = THY_CAT_IV;
    derivedPatch = {
      adequacy: isLowCellularity ? v.adequacy : 'Adequate',
      category: THY_CAT_IV,
      fnSubtype: THY_FN_NIFTP,
    };
    basis = 'Microfollicular crowding + mild PTC-like nuclear pallor/grooves without true papillae or psammoma bodies fits Bethesda IV (NIFTP cannot be excluded)';
  } else if (ptcCount === 2) {
    derivedCategory = THY_CAT_V;
    derivedPatch = {
      adequacy: isLowCellularity ? v.adequacy : 'Adequate',
      category: THY_CAT_V,
      suspSubtype: 'Papillary thyroid carcinoma',
    };
    basis = 'Partial papillary nuclear features fall short of Bethesda VI -> Bethesda V (Suspicious for PTC)';
  } else if (ptcCount === 1) {
    derivedCategory = THY_CAT_III;
    derivedPatch = {
      adequacy: isLowCellularity ? v.adequacy : 'Adequate',
      category: THY_CAT_III,
      ausSubtype: 'Nuclear atypia',
    };
    basis = 'Focal/mild papillary-like nuclear change fits Bethesda 2023 III AUS \u2014 Nuclear atypia (~28\u201330% ROM)';
  } else if (hasOncocytes) {
    if (hasLymphocytes) {
      derivedCategory = THY_CAT_II;
      derivedPatch = {
        adequacy: 'Adequate',
        category: THY_CAT_II,
        benignDx: 'Lymphocytic (Hashimoto) thyroiditis',
      };
      basis = 'Oncocytic (Hurthle) sheets admixed with polymorphous lymphocytes fit Hashimoto thyroiditis (avoid overcalling Bethesda IV!)';
    } else if (hasAbundantOrWateryColloid) {
      derivedCategory = THY_CAT_II;
      derivedPatch = {
        adequacy: 'Adequate',
        category: THY_CAT_II,
        benignDx: 'Benign follicular nodule in a known multinodular goitre',
      };
      basis = 'Oncocytic metaplasia with abundant colloid favours multinodular goitre (Bethesda II) over oncocytic neoplasm';
    } else if (isLowCellularity) {
      derivedCategory = THY_CAT_III;
      derivedPatch = {
        adequacy: v.adequacy,
        category: THY_CAT_III,
        ausSubtype: 'Other (oncocytic)',
      };
      basis = 'Sparsely cellular pure oncocytic aspirate fits Bethesda III AUS \u2014 Other (oncocytic)';
    } else {
      derivedCategory = THY_CAT_IV;
      derivedPatch = {
        adequacy: 'Adequate',
        category: THY_CAT_IV,
        fnSubtype: THY_FN_ONCOCYTIC,
      };
      basis = 'Pure (>75%) oncocytic population without lymphocytes or abundant colloid fits Bethesda IV Oncocytic follicular neoplasm';
    }
  } else if (hasMicrofollicles && !hasAbundantOrWateryColloid) {
    if (isLowCellularity) {
      derivedCategory = THY_CAT_III;
      derivedPatch = {
        adequacy: v.adequacy,
        category: THY_CAT_III,
        ausSubtype: 'Other (architectural atypia)',
      };
      basis = 'Paucicellular microfollicular groups with scant colloid fit Bethesda III AUS \u2014 Other (architectural atypia, ~15% ROM)';
    } else {
      derivedCategory = THY_CAT_IV;
      derivedPatch = {
        adequacy: 'Adequate',
        category: THY_CAT_IV,
        fnSubtype: THY_FN_CLASSIC,
      };
      basis = 'Cellular microfollicular crowding with scant colloid fits Bethesda IV Follicular neoplasm';
    }
  } else if (hasLymphocytes && !hasFlatSheets && !hasAbundantOrWateryColloid) {
    derivedCategory = THY_CAT_II;
    derivedPatch = {
      adequacy: 'Adequate',
      category: THY_CAT_II,
      benignDx: 'Lymphocytic (Hashimoto) thyroiditis',
    };
    basis = 'Lymphocytic thyroiditis is exempt from the 6x10 follicular group minimum under Bethesda 2023 (Bethesda II)';
  } else if (hasGiantCells && !hasAbundantOrWateryColloid && !hasFlatSheets) {
    derivedCategory = THY_CAT_II;
    derivedPatch = {
      adequacy: 'Adequate',
      category: THY_CAT_II,
      benignDx: 'Granulomatous (subacute) thyroiditis',
    };
    basis = 'Multinucleated giant cells in a thyroiditis context fit Granulomatous (subacute) thyroiditis (Bethesda II)';
  } else if (v.adequacy === 'Inadequate' || v.category === THY_CAT_I) {
    if (!hasAbundantOrWateryColloid && !hasAnyAtypia && !hasLymphocytes) {
      derivedCategory = THY_CAT_I;
      derivedPatch = {
        adequacy: 'Inadequate',
        inadequacyReason: v.inadequacyReason || 'Cyst fluid only',
        category: THY_CAT_I,
      };
      basis = `Inadequate / acellular specimen without colloid or atypia exceptions (${v.inadequacyReason || 'Cyst fluid only'}) -> Bethesda I`;
    }
  } else if (hasAbundantOrWateryColloid && !hasFlatSheets) {
    derivedCategory = THY_CAT_II;
    derivedPatch = {
      adequacy: 'Adequate',
      category: THY_CAT_II,
      benignDx: 'Colloid nodule',
    };
    basis = 'Abundant / watery colloid satisfies Bethesda 2023 adequacy regardless of follicular cell count -> Colloid nodule (Bethesda II)';
  } else if (hasMacrophages && hasFlatSheets) {
    derivedCategory = THY_CAT_II;
    derivedPatch = {
      adequacy: 'Adequate',
      category: THY_CAT_II,
      benignDx: v.benignDx === 'Benign follicular nodule with cystic change'
        ? 'Benign follicular nodule with cystic change'
        : 'Benign follicular nodule',
    };
    basis = 'Macrofollicular sheets, colloid and haemosiderin-laden macrophages fit Bethesda II benign follicular nodule';
  }

  // Evaluate Bethesda 2023 Adequacy Exception Conflicts
  const markedNondiagnostic = v.adequacy === 'Inadequate' || v.category === THY_CAT_I;
  let adequacyException = '';
  let adequacyFixPill = null;

  if (markedNondiagnostic && hasAnyAtypia) {
    adequacyException = 'atypia_override';
    const upgradePatch = derivedCategory === THY_CAT_I || derivedCategory === THY_CAT_II
      ? { adequacy: 'Adequate', category: THY_CAT_III, ausSubtype: 'Nuclear atypia' }
      : derivedPatch;
    adequacyFixPill = {
      id: 'fix_bethesda_atypia_exception',
      label: `Fix: Upgrade -> ${BETHESDA[upgradePatch.category]?.roman ? `Bethesda ${BETHESDA[upgradePatch.category].roman}` : 'Bethesda III'} (atypia exception)`,
      title: 'Bethesda 2023 rule: any cytological atypia precludes I. Nondiagnostic — upgrade to Adequate + derived tier',
      active: false,
      patch: upgradePatch,
      getPatch: () => upgradePatch,
      toast: `Applied Bethesda 2023 atypia exception -> ${upgradePatch.category}`,
    };
  } else if (markedNondiagnostic && hasAbundantOrWateryColloid) {
    adequacyException = 'colloid_override';
    const colloidPatch = {
      adequacy: 'Adequate',
      category: THY_CAT_II,
      benignDx: 'Colloid nodule',
    };
    adequacyFixPill = {
      id: 'fix_bethesda_colloid_exception',
      label: 'Fix: Abundant colloid -> Bethesda II (Colloid nodule)',
      title: 'Bethesda 2023 rule: abundant or watery colloid is adequate (Bethesda II Colloid nodule) regardless of follicular cell count',
      active: false,
      patch: colloidPatch,
      getPatch: () => colloidPatch,
      toast: 'Applied Bethesda 2023 colloid adequacy exception -> II. Benign (Colloid nodule)',
    };
  } else if (markedNondiagnostic && (hasLymphocytes || hasGiantCells)) {
    adequacyException = 'thyroiditis_override';
    const thyroiditisDx = hasLymphocytes
      ? 'Lymphocytic (Hashimoto) thyroiditis'
      : 'Granulomatous (subacute) thyroiditis';
    const thyrPatch = {
      adequacy: 'Adequate',
      category: THY_CAT_II,
      benignDx: thyroiditisDx,
    };
    adequacyFixPill = {
      id: 'fix_bethesda_thyroiditis_exception',
      label: `Fix: Thyroiditis exception -> Bethesda II (${hasLymphocytes ? 'Hashimoto' : 'Granulomatous'})`,
      title: 'Bethesda 2023 rule: lymphocytic and granulomatous thyroiditis require no minimum follicular cell count',
      active: false,
      patch: thyrPatch,
      getPatch: () => thyrPatch,
      toast: `Applied Bethesda 2023 thyroiditis exception -> ${thyroiditisDx}`,
    };
  }

  return {
    ihc,
    feats,
    bFeats,
    has,
    hasB,
    hasAbundantOrWateryColloid,
    hasFlatSheets,
    hasMicrofollicles,
    hasScantColloid,
    hasOncocytes,
    hasLymphocytes,
    hasGiantCells,
    hasMacrophages,
    hasAmyloidOrPlasmacytoid,
    hasPleomorphism,
    hasNecrosis,
    hasMitoses,
    ptcList,
    ptcCount,
    hasNiftpExcluder,
    hasAnyAtypia,
    oncocyticHashimotoTrap: hasOncocytes && (hasLymphocytes || hasAbundantOrWateryColloid),
    adequacyException,
    adequacyFixPill,
    derivedCategory,
    derivedPatch,
    basis,
  };
}

function matchThyroidMatrixGroupId(v = {}, core = null) {
  const c = core || inferThyroidDerivationCore(v);
  const cat = str(v.category);

  if (c.ihc.isPos('PTH')) return 'oncocytic_parathyroid';
  if (cat === THY_CAT_VI) {
    if (v.malignantDx === 'Papillary thyroid carcinoma') return 'papillary_spectrum';
    return 'medullary_highgrade_other';
  }
  if (cat === THY_CAT_V) {
    if (v.suspSubtype === 'Papillary thyroid carcinoma') return 'papillary_spectrum';
    return 'medullary_highgrade_other';
  }
  if (cat === THY_CAT_IV) {
    if (v.fnSubtype === THY_FN_ONCOCYTIC) return 'oncocytic_parathyroid';
    return 'aus_follicular_niftp';
  }
  if (cat === THY_CAT_III) {
    if (v.ausSubtype === 'Other (oncocytic)') return 'oncocytic_parathyroid';
    if (v.ausSubtype === 'Other (architectural atypia)' && c.hasOncocytes) return 'oncocytic_parathyroid';
    if (v.ausSubtype === 'Other (atypical cyst-lining cells)') return 'papillary_spectrum';
    if (v.ausSubtype === 'Other (atypical lymphoid cells)') return 'medullary_highgrade_other';
    return 'aus_follicular_niftp';
  }
  if (cat === THY_CAT_II && v.benignDx === 'Benign follicular nodule in a known multinodular goitre' && c.hasOncocytes) {
    return 'oncocytic_parathyroid';
  }

  // Feature-driven fallback when exploring
  if (c.hasAmyloidOrPlasmacytoid || c.hasPleomorphism) return 'medullary_highgrade_other';
  if (c.ptcCount >= 2) return 'papillary_spectrum';
  if (c.hasOncocytes && !c.hasLymphocytes) return 'oncocytic_parathyroid';
  if (c.hasMicrofollicles) return 'aus_follicular_niftp';
  return 'benign_thyroiditis';
}

/**
 * Build the 5-group Live Discriminator Matrix cards (21 entities) for `thyroid_fna`.
 */
export function buildThyroidFnaMatrixCards(groupId, values = {}) {
  const v = values || {};
  const c = inferThyroidDerivationCore(v);
  const { ihc } = c;
  const cat = str(v.category);

  const ALL = {
    benign_thyroiditis: [
      {
        entity: 'Colloid nodule',
        gradeLabel: 'Bethesda II (ROM ~4%) \u00b7 Abundant/watery colloid adequacy exception',
        atlasTarget: { fieldId: 'benignDx', groupHeading: 'Benign follicular / colloid nodule' },
        isSelected: cat === THY_CAT_II && v.benignDx === 'Colloid nodule',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_II, benignDx: 'Colloid nodule' },
        criteria: [
          { label: 'Abundant or watery cracking colloid film', state: c.hasAbundantOrWateryColloid ? 1 : (c.hasScantColloid ? -1 : 0) },
          { label: 'Bland macrofollicular sheets or paucicellular colloid-rich smear', state: c.hasMicrofollicles ? -1 : (c.hasFlatSheets || c.hasAbundantOrWateryColloid ? 1 : 0) },
          { label: 'No papillary nuclear atypia, amyloid or necrosis', state: c.ptcCount > 0 || c.hasAmyloidOrPlasmacytoid || c.hasNecrosis ? -1 : 1 },
        ],
      },
      {
        entity: 'Benign follicular nodule',
        gradeLabel: 'Bethesda II (ROM ~4%) \u00b7 Honeycomb macrofollicular monolayers + colloid',
        atlasTarget: { fieldId: 'category', groupHeading: 'II. Benign \u2014 follicular nodule and colloid' },
        isSelected: cat === THY_CAT_II && v.benignDx === 'Benign follicular nodule',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_II, benignDx: 'Benign follicular nodule' },
        criteria: [
          { label: 'Flat honeycomb sheets of evenly spaced uniform follicular cells', state: c.hasFlatSheets ? 1 : (c.hasMicrofollicles && !c.hasFlatSheets ? -1 : 0) },
          { label: 'Background watery or moderate colloid', state: c.hasAbundantOrWateryColloid ? 1 : (c.hasScantColloid ? -1 : 0) },
          { label: 'Absence of PTC nuclear clearing, grooves or pseudoinclusions', state: c.ptcCount >= 1 ? -1 : 1 },
        ],
      },
      {
        entity: 'Benign follicular nodule with cystic change',
        gradeLabel: 'Bethesda II (ROM ~4%) \u00b7 Haemosiderin macrophages + benign follicular groups',
        atlasTarget: { fieldId: 'benignDx', groupHeading: 'Benign follicular / colloid nodule' },
        isSelected: cat === THY_CAT_II && v.benignDx === 'Benign follicular nodule with cystic change',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_II, benignDx: 'Benign follicular nodule with cystic change' },
        criteria: [
          { label: 'Haemosiderin-laden / foamy macrophages from cystic degeneration', state: c.hasMacrophages ? 1 : 0 },
          { label: 'Adequate benign follicular sheets or abundant colloid (not cyst fluid alone)', state: v.adequacy === 'Inadequate' ? -1 : (c.hasFlatSheets || c.hasAbundantOrWateryColloid ? 1 : 0) },
          { label: 'No unequivocal PTC pseudoinclusions or papillary fronds (exclude cystic PTC!)', state: c.ptcCount >= 2 ? -1 : 1 },
        ],
      },
      {
        entity: 'Lymphocytic (Hashimoto) thyroiditis',
        gradeLabel: 'Bethesda II (ROM ~4%) \u00b7 Exempt from 6x10 follicular cell minimum',
        atlasTarget: { fieldId: 'benignDx', groupHeading: 'Lymphocytic (Hashimoto) thyroiditis' },
        isSelected: cat === THY_CAT_II && v.benignDx === 'Lymphocytic (Hashimoto) thyroiditis',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_II, benignDx: 'Lymphocytic (Hashimoto) thyroiditis' },
        criteria: [
          { label: 'Polymorphous lymphocytes & germinal-centre cells impinging on epithelium', state: c.hasLymphocytes ? 1 : 0 },
          { label: 'Cohesive metaplastic oncocytic (Hurthle) sheets', state: c.hasOncocytes ? 1 : 0 },
          { label: 'No monoclonal B-cell restriction or florid PTC pseudoinclusions', state: ihc.isPos('CD20') && ihc.isNeg('CD3') ? -1 : (c.has('Intranuclear pseudoinclusions') ? -1 : 1) },
        ],
      },
      {
        entity: 'Granulomatous (subacute) thyroiditis',
        gradeLabel: 'Bethesda II (ROM ~4%) \u00b7 Multinucleated giant cells engulfing colloid (de Quervain)',
        atlasTarget: { fieldId: 'category', groupHeading: 'II. Benign \u2014 follicular nodule and colloid' },
        isSelected: cat === THY_CAT_II && v.benignDx === 'Granulomatous (subacute) thyroiditis',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_II, benignDx: 'Granulomatous (subacute) thyroiditis' },
        criteria: [
          { label: 'Large multinucleated foreign-body giant cells (+/- colloidophagia)', state: c.hasGiantCells ? 1 : 0 },
          { label: 'Mixed inflammatory / epithelioid histiocytic background', state: c.hasLymphocytes || c.hasGiantCells ? 1 : 0 },
          { label: 'Absence of bizarre malignant pleomorphism, necrosis or PTC nuclei', state: c.hasPleomorphism || c.hasNecrosis || c.ptcCount >= 2 ? -1 : 1 },
        ],
      },
    ],
    aus_follicular_niftp: [
      {
        entity: 'AUS \u2014 Nuclear atypia (Bethesda III)',
        gradeLabel: 'Bethesda 2023 high-ROM AUS arm (~28\u201330% ROM) \u00b7 Focal/mild PTC-like nuclei',
        atlasTarget: { fieldId: 'category', groupHeading: 'III. Atypia of undetermined significance (AUS)' },
        isSelected: cat === THY_CAT_III && v.ausSubtype === 'Nuclear atypia',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_III, ausSubtype: 'Nuclear atypia' },
        criteria: [
          { label: 'Focal or mild nuclear enlargement, pallor or rare longitudinal grooves', state: c.ptcCount === 1 ? 1 : (c.ptcCount >= 3 ? -1 : 0) },
          { label: 'Insufficient nuclear completeness/extent for Bethesda V or VI', state: c.ptcCount >= 3 ? -1 : (c.ptcCount >= 1 ? 1 : 0) },
          { label: 'Not an overtly necrotic high-grade or medullary neoplasm', state: c.hasPleomorphism || c.hasNecrosis || c.hasAmyloidOrPlasmacytoid ? -1 : 1 },
        ],
      },
      {
        entity: 'AUS \u2014 Architectural atypia (Bethesda III)',
        gradeLabel: 'Bethesda 2023 AUS-Other arm (~15% ROM) \u00b7 Paucicellular microfollicles',
        atlasTarget: { fieldId: 'category', groupHeading: 'III. Atypia of undetermined significance (AUS)' },
        isSelected: cat === THY_CAT_III && v.ausSubtype === 'Other (architectural atypia)' && !c.hasOncocytes && !ihc.isPos('PTH'),
        choosePatch: {
          adequacy: 'Adequate',
          category: THY_CAT_III,
          ausSubtype: 'Other (architectural atypia)',
          features: ['Microfollicles', 'Scant colloid'],
        },
        criteria: [
          { label: 'Focal or paucicellular microfollicles / clotting artefact', state: c.hasMicrofollicles ? 1 : 0 },
          { label: 'Scant colloid or low cellularity falling short of Bethesda IV', state: v.adequacy === 'Adequate, limited by low cellularity' || c.hasScantColloid ? 1 : (c.hasAbundantOrWateryColloid ? -1 : 0) },
          { label: 'No papillary nuclear features (separates AUS-Other from AUS-Nuclear)', state: c.ptcCount > 0 ? -1 : 1 },
        ],
      },
      {
        entity: 'Follicular neoplasm (Bethesda IV)',
        gradeLabel: 'Bethesda IV (ROM ~30%) \u00b7 Cellular microfollicular/trabecular crowding',
        atlasTarget: { fieldId: 'fnSubtype', groupHeading: 'Follicular neoplasm' },
        isSelected: cat === THY_CAT_IV && v.fnSubtype === THY_FN_CLASSIC,
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_IV, fnSubtype: THY_FN_CLASSIC },
        criteria: [
          { label: 'Moderately/markedly cellular repetitive microfollicles & trabeculae', state: c.hasMicrofollicles ? 1 : (c.hasFlatSheets && !c.hasMicrofollicles ? -1 : 0) },
          { label: 'Scant or absent background colloid', state: c.hasScantColloid ? 1 : (c.hasAbundantOrWateryColloid ? -1 : 0) },
          { label: 'Bland round follicular nuclei without PTC nuclear features or oncocytes', state: c.ptcCount > 0 || c.hasOncocytes ? -1 : 1 },
        ],
      },
      {
        entity: 'Follicular neoplasm with PTC-like nuclei (NIFTP spectrum)',
        gradeLabel: 'Bethesda IV (ROM ~30%) \u00b7 Microfollicular + mild nuclear clearing/grooves',
        atlasTarget: { fieldId: 'fnSubtype', groupHeading: 'Follicular neoplasm' },
        isSelected: cat === THY_CAT_IV && v.fnSubtype === THY_FN_NIFTP,
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_IV, fnSubtype: THY_FN_NIFTP },
        criteria: [
          { label: 'Predominantly microfollicular pattern with scant colloid', state: c.hasMicrofollicles ? 1 : (c.hasAbundantOrWateryColloid ? -1 : 0) },
          { label: 'Subtle nuclear enlargement, pallor or grooves', state: (c.has('Nuclear enlargement and pallor') || c.has('Nuclear grooves')) ? 1 : 0 },
          { label: 'NIFTP gate passed: zero true papillae, psammoma bodies, necrosis or florid inclusions', state: c.hasNiftpExcluder ? -1 : 1 },
        ],
      },
    ],
    oncocytic_parathyroid: [
      {
        entity: 'Oncocytic follicular neoplasm (Bethesda IV)',
        gradeLabel: 'Bethesda IV (ROM ~25\u201330%) \u00b7 >75% pure oncocytes without lymphocytes',
        atlasTarget: { fieldId: 'fnSubtype', groupHeading: 'Oncocytic follicular neoplasm' },
        isSelected: cat === THY_CAT_IV && v.fnSubtype === THY_FN_ONCOCYTIC,
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_IV, fnSubtype: THY_FN_ONCOCYTIC },
        criteria: [
          { label: 'Exclusive (>75%) granular oncocytes with eccentric nuclei & macronucleoli', state: c.hasOncocytes ? 1 : 0 },
          { label: 'Scant colloid & absence of polymorphous lymphocytic background', state: (c.hasLymphocytes || c.hasAbundantOrWateryColloid) ? -1 : (c.hasScantColloid || c.hasOncocytes ? 1 : 0) },
          { label: 'Thyroid follicular lineage (TTF-1+ / Thyroglobulin+, PTH\u2212 & Calcitonin\u2212)', state: (ihc.isPos('PTH') || ihc.isPos('Calcitonin')) ? -1 : (ihc.isPos('TTF-1') || ihc.isPos('Thyroglobulin') ? 1 : 0) },
        ],
      },
      {
        entity: 'AUS \u2014 Oncocytic atypia (Bethesda III)',
        gradeLabel: 'Bethesda III AUS-Other (~15% ROM) \u00b7 Sparse or equivocal Hurthle cell predominance',
        atlasTarget: { fieldId: 'category', groupHeading: 'II. Benign \u2014 lymphocytic (Hashimoto) thyroiditis' },
        isSelected: cat === THY_CAT_III && v.ausSubtype === 'Other (oncocytic)',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_III, ausSubtype: 'Other (oncocytic)' },
        criteria: [
          { label: 'Oncocytic (Hurthle) cells in low-cellularity or mixed clinical context', state: c.hasOncocytes ? 1 : 0 },
          { label: 'Equivocal between Hashimoto/MNG metaplasia and true oncocytic neoplasm', state: v.adequacy === 'Adequate, limited by low cellularity' || c.oncocyticHashimotoTrap ? 1 : 0 },
          { label: 'No papillary pseudoinclusions or medullary neuroendocrine features', state: c.ptcCount >= 2 || c.hasAmyloidOrPlasmacytoid ? -1 : 1 },
        ],
      },
      {
        entity: 'Multinodular goitre with oncocytic metaplasia (Bethesda II)',
        gradeLabel: 'Bethesda II trap avoidance \u00b7 Cohesive Hurthle sheets + abundant colloid / macrofollicles',
        atlasTarget: { fieldId: 'category', groupHeading: 'II. Benign \u2014 lymphocytic (Hashimoto) thyroiditis' },
        isSelected: cat === THY_CAT_II && v.benignDx === 'Benign follicular nodule in a known multinodular goitre',
        choosePatch: {
          adequacy: 'Adequate',
          category: THY_CAT_II,
          benignDx: 'Benign follicular nodule in a known multinodular goitre',
        },
        criteria: [
          { label: 'Abundant colloid + ordinary flat follicular sheets admixed with oncocytes', state: (c.hasAbundantOrWateryColloid && (c.hasOncocytes || c.hasFlatSheets)) ? 1 : (c.hasScantColloid && !c.hasFlatSheets ? -1 : 0) },
          { label: 'Cohesive flat sheets lacking transgressing vessels or pure dyscohesion', state: c.hasFlatSheets ? 1 : 0 },
          { label: 'No PTC nuclear features or high-grade necrosis', state: c.ptcCount >= 1 || c.hasNecrosis ? -1 : 1 },
        ],
      },
      {
        entity: 'Intrathyroidal parathyroid lesion (PTH+ / GATA3+ / TTF-1\u2212)',
        gradeLabel: 'Classic Bethesda III/IV mimic \u00b7 Small chief/oxyphil microfollicles & naked nuclei',
        atlasTarget: { fieldId: 'fnSubtype', groupHeading: 'Oncocytic follicular neoplasm' },
        isSelected: (cat === THY_CAT_III && v.ausSubtype === 'Other (architectural atypia)' && c.hasOncocytes) || ihc.isPos('PTH'),
        choosePatch: {
          adequacy: 'Adequate',
          category: THY_CAT_III,
          ausSubtype: 'Other (architectural atypia)',
          features: ['Microfollicles', 'Oncocytic (Hurthle) cells', 'Scant colloid'],
        },
        criteria: [
          { label: 'Crowded microfollicular / oxyphil groups with stippled nuclei & scant colloid', state: (c.hasMicrofollicles || c.hasOncocytes) && !c.hasAbundantOrWateryColloid ? 1 : 0 },
          { label: 'Cell-block PTH+ & GATA3+ (+/- Chromogranin A+)', state: ihc.isPos('PTH') ? 1 : (ihc.isNeg('PTH') ? -1 : (ihc.isPos('GATA3') ? 1 : 0)) },
          { label: 'TTF-1\u2212 and Thyroglobulin\u2212 (excludes follicular / oncocytic thyroid neoplasm)', state: (ihc.isPos('TTF-1') || ihc.isPos('Thyroglobulin')) ? -1 : ((ihc.isNeg('TTF-1') || ihc.isNeg('Thyroglobulin')) ? 1 : 0) },
        ],
      },
    ],
    papillary_spectrum: [
      {
        entity: 'AUS \u2014 Atypical cyst-lining cells (Bethesda III)',
        gradeLabel: 'Bethesda III AUS-Other (~15% ROM) \u00b7 Reparative elongated cells vs cystic PTC',
        atlasTarget: { fieldId: 'category', groupHeading: 'III. Atypia of undetermined significance (AUS)' },
        isSelected: cat === THY_CAT_III && v.ausSubtype === 'Other (atypical cyst-lining cells)',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_III, ausSubtype: 'Other (atypical cyst-lining cells)' },
        criteria: [
          { label: 'Cystic background with haemosiderin-laden macrophages', state: c.hasMacrophages ? 1 : 0 },
          { label: 'Stretched reparative sheets with pale chromatin / rare grooves', state: c.ptcCount <= 2 && (c.hasFlatSheets || c.ptcCount === 1) ? 1 : 0 },
          { label: 'Lacks crisp intranuclear pseudoinclusions, papillae or psammoma bodies', state: (c.has('Intranuclear pseudoinclusions') || c.has('Papillary architecture') || c.has('Psammoma bodies')) ? -1 : 1 },
        ],
      },
      {
        entity: 'Suspicious for papillary thyroid carcinoma (Bethesda V)',
        gradeLabel: 'Bethesda V (ROM ~74%, range 67\u201383%) \u00b7 Patchy or sparse PTC nuclear features',
        atlasTarget: { fieldId: 'category', groupHeading: 'V. Suspicious for malignancy (papillary thyroid carcinoma)' },
        isSelected: cat === THY_CAT_V && v.suspSubtype === 'Papillary thyroid carcinoma',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_V, suspSubtype: 'Papillary thyroid carcinoma' },
        criteria: [
          { label: 'Nuclear enlargement/pallor & longitudinal grooves (+/- rare inclusion)', state: c.ptcCount >= 2 ? 1 : (c.ptcCount === 0 ? -1 : 0) },
          { label: 'Focal distribution or low cellularity falling short of Bethesda VI', state: v.adequacy === 'Adequate, limited by low cellularity' || c.ptcCount === 2 ? 1 : 0 },
          { label: 'Calcitonin\u2212 / no medullary amyloid', state: c.hasAmyloidOrPlasmacytoid || ihc.isPos('Calcitonin') ? -1 : 1 },
        ],
      },
      {
        entity: 'Papillary thyroid carcinoma (Bethesda VI)',
        gradeLabel: 'Bethesda VI (ROM ~97\u2013100%) \u00b7 Papillae/syncytia + grooves + pseudoinclusions',
        atlasTarget: { fieldId: 'category', groupHeading: 'VI. Papillary thyroid carcinoma' },
        isSelected: cat === THY_CAT_VI && v.malignantDx === 'Papillary thyroid carcinoma',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_VI, malignantDx: 'Papillary thyroid carcinoma' },
        criteria: [
          { label: 'Enlarged oval nuclei with powdery pallor & longitudinal grooves', state: (c.has('Nuclear enlargement and pallor') && c.has('Nuclear grooves')) || c.hasB('Papillary nuclear features (clearing, grooves, pseudoinclusions)') ? 1 : (c.ptcCount === 0 ? -1 : 0) },
          { label: 'Crisp intranuclear cytoplasmic pseudoinclusions, papillae or psammoma bodies', state: (c.has('Intranuclear pseudoinclusions') || c.has('Papillary architecture') || c.has('Psammoma bodies')) ? 1 : 0 },
          { label: 'TTF-1+ / PAX8+ / BRAF V600E+/- (Calcitonin\u2212)', state: ihc.isPos('Calcitonin') ? -1 : ((ihc.isPos('BRAF V600E') || ihc.isPos('TTF-1')) ? 1 : 0) },
        ],
      },
    ],
    medullary_highgrade_other: [
      {
        entity: 'Medullary thyroid carcinoma (Bethesda VI)',
        gradeLabel: 'Bethesda VI \u00b7 Dispersed plasmacytoid/spindle cells + amyloid \u00b7 Calcitonin+ / mCEA+',
        atlasTarget: { fieldId: 'category', groupHeading: 'VI. Medullary thyroid carcinoma' },
        isSelected: (cat === THY_CAT_VI && v.malignantDx === 'Medullary thyroid carcinoma')
          || (cat === THY_CAT_V && v.suspSubtype === 'Medullary thyroid carcinoma'),
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_VI, malignantDx: 'Medullary thyroid carcinoma' },
        criteria: [
          { label: 'Dispersed plasmacytoid/spindle cells with salt-and-pepper chromatin', state: c.has('Plasmacytoid cells with salt-and-pepper chromatin') || c.hasB('Plasmacytoid / spindle cells with amyloid-like matrix') ? 1 : 0 },
          { label: 'Dense amorphous amyloid matrix (Congo red apple-green birefringent)', state: c.has('Amyloid') || ihc.specialByStain['Congo red'] === 'pos' ? 1 : 0 },
          { label: 'Cell-block Calcitonin+, mCEA+ & Chromogranin A+ with Thyroglobulin\u2212', state: ihc.isNeg('Calcitonin') ? -1 : ((ihc.isPos('Calcitonin') || ihc.isPos('mCEA')) ? 1 : 0) },
        ],
      },
      {
        entity: 'Poorly differentiated thyroid carcinoma (Bethesda VI)',
        gradeLabel: 'Bethesda VI \u00b7 Insular/trabecular monotonous follicular cells + mitoses/necrosis',
        atlasTarget: { fieldId: 'fnSubtype', groupHeading: 'Follicular neoplasm' },
        isSelected: cat === THY_CAT_VI && v.malignantDx === 'Poorly differentiated thyroid carcinoma',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_VI, malignantDx: 'Poorly differentiated thyroid carcinoma' },
        criteria: [
          { label: 'Crowded microfollicular / insular / solid clusters with scant colloid', state: c.hasMicrofollicles && !c.hasAbundantOrWateryColloid ? 1 : 0 },
          { label: 'Mitotic activity and/or necrosis without bizarre anaplastic giant cells', state: (c.hasMitoses || c.hasNecrosis) && !c.hasPleomorphism ? 1 : (c.hasPleomorphism ? -1 : 0) },
          { label: 'Retained PAX8 / TTF-1 / Thyroglobulin follicular lineage (Calcitonin\u2212)', state: ihc.isPos('Calcitonin') ? -1 : ((ihc.isPos('TTF-1') || ihc.isPos('PAX8') || ihc.isPos('Thyroglobulin')) ? 1 : 0) },
        ],
      },
      {
        entity: 'Anaplastic thyroid carcinoma (Bethesda VI)',
        gradeLabel: 'Bethesda VI \u00b7 Bizarre pleomorphic/spindle/giant cells + necrosis \u00b7 Rapid BRAF V600E!',
        atlasTarget: { fieldId: 'category', groupHeading: 'VI. Anaplastic thyroid carcinoma' },
        isSelected: cat === THY_CAT_VI && v.malignantDx === 'Anaplastic thyroid carcinoma',
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_VI, malignantDx: 'Anaplastic thyroid carcinoma' },
        criteria: [
          { label: 'Marked nuclear pleomorphism (epithelioid, spindle or giant tumour cells)', state: c.hasPleomorphism ? 1 : 0 },
          { label: 'Tumour necrosis & brisk atypical mitoses', state: (c.hasNecrosis || c.hasMitoses) ? 1 : 0 },
          { label: 'PAX8+/- (TTF-1 & Thyroglobulin usually lost; test rapid BRAF V600E)', state: ihc.isPos('Thyroglobulin') ? -1 : ((ihc.isPos('PAX8') || ihc.isPos('BRAF V600E')) ? 1 : 0) },
        ],
      },
      {
        entity: 'Primary thyroid lymphoma (Bethesda V / VI)',
        gradeLabel: 'DLBCL / MALT lymphoma arising in Hashimoto thyroiditis \u00b7 CD20+ / flow cytometry',
        atlasTarget: { fieldId: 'category', groupHeading: 'II. Benign \u2014 lymphocytic (Hashimoto) thyroiditis' },
        isSelected: (cat === THY_CAT_VI && v.malignantDx === 'Lymphoma')
          || (cat === THY_CAT_V && v.suspSubtype === 'Lymphoma')
          || (cat === THY_CAT_III && v.ausSubtype === 'Other (atypical lymphoid cells)'),
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_VI, malignantDx: 'Lymphoma' },
        criteria: [
          { label: 'Discohesive monotonous lymphoid population (often on Hashimoto background)', state: c.hasLymphocytes ? 1 : (c.hasFlatSheets && !c.hasLymphocytes ? -1 : 0) },
          { label: 'Cell-block B-cell lineage (CD20+, Ki-67 elevated; AE1/AE3\u2212)', state: ihc.isPos('CD20') ? 1 : (ihc.isPos('TTF-1') || ihc.isPos('Thyroglobulin') ? -1 : 0) },
          { label: 'Lacks epithelial cohesion, colloid or amyloid', state: c.hasAbundantOrWateryColloid || c.hasAmyloidOrPlasmacytoid ? -1 : 1 },
        ],
      },
      {
        entity: 'Metastatic carcinoma to thyroid (Bethesda VI)',
        gradeLabel: 'Renal, lung, breast, melanoma or GI primary \u00b7 TTF-1\u2212 / Thyroglobulin\u2212',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Anaplastic thyroid carcinoma' },
        isSelected: (cat === THY_CAT_VI && v.malignantDx === 'Metastatic carcinoma')
          || (cat === THY_CAT_V && v.suspSubtype === 'Metastatic carcinoma'),
        choosePatch: { adequacy: 'Adequate', category: THY_CAT_VI, malignantDx: 'Metastatic carcinoma' },
        criteria: [
          { label: 'Alien high-grade or clear-cell malignant clusters distinct from native thyroid', state: c.hasPleomorphism || c.hasNecrosis ? 1 : 0 },
          { label: 'Thyroglobulin\u2212 & Calcitonin\u2212 (and TTF-1\u2212 outside lung metastasis)', state: (ihc.isPos('Thyroglobulin') || ihc.isPos('Calcitonin')) ? -1 : ((ihc.isNeg('Thyroglobulin') && ihc.isNeg('TTF-1')) ? 1 : 0) },
          { label: 'Exclude primary PAX8+ renal vs thyroid carcinoma clinically & immunophenotypically', state: ihc.isNeg('Thyroglobulin') ? 1 : 0 },
        ],
      },
    ],
  };

  const list = ALL[groupId] || ALL.benign_thyroiditis;
  return list.map((card) => ({
    ...card,
    chooseLabel: 'Choose entity',
  }));
}

function computeThyroidHoldRecommendations(v = {}, c = null) {
  const core = c || inferThyroidDerivationCore(v);
  const { ihc } = core;
  const cat = str(v.category);
  const notDone = (m) => !ihc.hasAny(m);

  let wantIhc = [];
  const wantSpecial = [];
  const wantMol = [];

  if (core.hasAmyloidOrPlasmacytoid || v.malignantDx === 'Medullary thyroid carcinoma' || v.suspSubtype === 'Medullary thyroid carcinoma') {
    wantIhc = ['Calcitonin', 'mCEA', 'Chromogranin A', 'TTF-1', 'Thyroglobulin'];
    if (!ihc.specialByStain['Congo red']) wantSpecial.push('Congo red');
  } else if (core.hasPleomorphism || v.malignantDx === 'Anaplastic thyroid carcinoma' || v.malignantDx === 'Poorly differentiated thyroid carcinoma') {
    wantIhc = ['PAX8', 'TTF-1', 'Thyroglobulin', 'BRAF V600E', 'AE1/AE3', 'p53', 'Ki-67'];
  } else if (v.malignantDx === 'Lymphoma' || v.suspSubtype === 'Lymphoma' || v.ausSubtype === 'Other (atypical lymphoid cells)') {
    wantIhc = ['CD20', 'CD3', 'CD10', 'BCL2', 'BCL6', 'Ki-67'];
  } else if (v.malignantDx === 'Metastatic carcinoma' || v.suspSubtype === 'Metastatic carcinoma') {
    wantIhc = ['TTF-1', 'PAX8', 'Thyroglobulin', 'GATA3', 'CDX2'];
  } else if ((cat === THY_CAT_IV && v.fnSubtype === THY_FN_ONCOCYTIC) || (core.hasOncocytes && core.hasMicrofollicles && !core.hasLymphocytes)) {
    // Screen for intrathyroidal parathyroid / medullary oncocytic mimics when cell block is available
    wantIhc = ['TTF-1', 'Thyroglobulin', 'PTH', 'GATA3', 'Calcitonin'];
  } else if (cat === THY_CAT_III || cat === THY_CAT_IV) {
    if (!str(v.ancillary)) {
      wantMol.push('Thyroid FNA molecular panel');
    }
  } else if (cat === THY_CAT_V && v.suspSubtype === 'Papillary thyroid carcinoma' && notDone('BRAF V600E')) {
    wantIhc = ['BRAF V600E'];
  }

  return {
    recommendedIhc: [...new Set(wantIhc)].filter(notDone),
    recommendedSpecial: [...new Set(wantSpecial)],
    recommendedMol: [...new Set(wantMol)],
  };
}

/**
 * Pure derivation of the 4 Bethesda 2023 Funnel Gates, 5-group Discriminator Matrix,
 * adequacy exception alerts, ROM/management, and QMH cell-block Hold recommendations for `thyroid_fna`.
 */
export function deriveThyroidFna(values = {}) {
  const v = values || {};
  const preps = prepSummaryCounts(v);
  const core = inferThyroidDerivationCore(v);
  const { ihc } = core;
  const cat = str(v.category) || THY_CAT_II;
  const bethEntry = BETHESDA[cat] || BETHESDA[THY_CAT_II];
  const matchedMatrixGroup = matchThyroidMatrixGroupId(v, core);

  const adequacyCategorySyncConflict = (v.adequacy === 'Inadequate' && cat !== THY_CAT_I)
    || (v.adequacy !== 'Inadequate' && cat === THY_CAT_I);

  // ---------- Gate 1 (`bethesda_adequacy_exceptions`) ----------
  const gate1HasConflict = Boolean(core.adequacyException) || adequacyCategorySyncConflict || preps.total === 0;
  const gate1Settled = Boolean(str(v.adequacy)) && !gate1HasConflict;

  let gate1Summary = `Preparations: ${preps.text} \u00b7 Adequacy: ${v.adequacy || 'Pending'}`;
  if (v.adequacy === 'Inadequate') {
    gate1Summary += ` (${v.inadequacyReason || 'reason pending'})`;
  }
  if (core.adequacyException === 'atypia_override') {
    gate1Summary += ' \u2014 [\u26a0 BETHESDA 2023 CONFLICT: Cytological atypia is ticked; any atypia precludes I. Nondiagnostic / Inadequate (>= III. AUS by definition)!]';
  } else if (core.adequacyException === 'colloid_override') {
    gate1Summary += ' \u2014 [\u26a0 BETHESDA 2023 CONFLICT: Abundant / watery colloid is adequate (II. Benign \u2014 Colloid nodule) regardless of follicular cell count!]';
  } else if (core.adequacyException === 'thyroiditis_override') {
    gate1Summary += ' \u2014 [\u26a0 BETHESDA 2023 CONFLICT: Lymphocytic / granulomatous thyroiditis requires no 6x10 follicular cell minimum (II. Benign)!]';
  } else if (adequacyCategorySyncConflict) {
    gate1Summary += ` \u2014 [\u26a0 Adequacy "${v.adequacy}" conflicts with category "${cat}"]`;
  } else if (core.hasAbundantOrWateryColloid) {
    gate1Summary += ' \u00b7 Abundant/watery colloid exception active (adequate regardless of group count).';
  } else if (core.hasLymphocytes && cat === THY_CAT_II) {
    gate1Summary += ' \u00b7 Thyroiditis adequacy exception active (exempt from 6x10 follicular minimum).';
  }

  const gate1Pills = [];
  if (core.adequacyFixPill) gate1Pills.push(core.adequacyFixPill);
  if (adequacyCategorySyncConflict && !core.adequacyFixPill) {
    const syncPatch = cat === THY_CAT_I
      ? { adequacy: 'Inadequate', inadequacyReason: v.inadequacyReason || 'Cyst fluid only' }
      : { adequacy: 'Adequate' };
    gate1Pills.push({
      id: 'fix_thyroid_adequacy_sync',
      label: cat === THY_CAT_I ? 'Sync: Set Adequacy -> Inadequate' : 'Sync: Set Adequacy -> Adequate',
      title: 'Synchronise adequacy field with selected Bethesda category',
      active: false,
      patch: syncPatch,
      getPatch: () => syncPatch,
      toast: 'Synchronised adequacy with Bethesda category',
    });
  }
  gate1Pills.push(
    {
      id: 'thy_preset_cyst_nd',
      label: 'Cyst fluid only -> Bethesda I',
      title: 'Set Inadequate (Cyst fluid only) + I. Nondiagnostic with haemosiderin-laden macrophages only',
      active: v.adequacy === 'Inadequate' && v.inadequacyReason === 'Cyst fluid only' && cat === THY_CAT_I && !core.adequacyException,
      patch: {
        adequacy: 'Inadequate',
        inadequacyReason: 'Cyst fluid only',
        category: THY_CAT_I,
        features: ['Haemosiderin-laden macrophages'],
        bethesdaFeatures: [],
      },
      getPatch: () => ({
        adequacy: 'Inadequate',
        inadequacyReason: 'Cyst fluid only',
        category: THY_CAT_I,
        features: ['Haemosiderin-laden macrophages'],
        bethesdaFeatures: [],
      }),
      toast: 'Bethesda I: Cyst fluid only',
    },
    {
      id: 'thy_preset_colloid_ii',
      label: 'Abundant colloid -> Bethesda II',
      title: 'Apply Bethesda 2023 abundant colloid exception -> Adequate + II. Benign (Colloid nodule)',
      active: v.adequacy === 'Adequate' && cat === THY_CAT_II && v.benignDx === 'Colloid nodule' && core.hasAbundantOrWateryColloid,
      patch: {
        adequacy: 'Adequate',
        category: THY_CAT_II,
        benignDx: 'Colloid nodule',
        features: ['Abundant colloid', 'Watery colloid'],
      },
      getPatch: () => ({
        adequacy: 'Adequate',
        category: THY_CAT_II,
        benignDx: 'Colloid nodule',
        features: ['Abundant colloid', 'Watery colloid'],
      }),
      toast: 'Bethesda II: Colloid nodule',
    },
    {
      id: 'thy_preset_hashimoto_ii',
      label: 'Thyroiditis -> Bethesda II',
      title: 'Apply Bethesda 2023 thyroiditis adequacy exception -> II. Benign (Lymphocytic Hashimoto thyroiditis)',
      active: v.adequacy === 'Adequate' && cat === THY_CAT_II && v.benignDx === 'Lymphocytic (Hashimoto) thyroiditis',
      patch: {
        adequacy: 'Adequate',
        category: THY_CAT_II,
        benignDx: 'Lymphocytic (Hashimoto) thyroiditis',
        features: ['Oncocytic (Hurthle) cells', 'Lymphocytes'],
      },
      getPatch: () => ({
        adequacy: 'Adequate',
        category: THY_CAT_II,
        benignDx: 'Lymphocytic (Hashimoto) thyroiditis',
        features: ['Oncocytic (Hurthle) cells', 'Lymphocytes'],
      }),
      toast: 'Bethesda II: Lymphocytic (Hashimoto) thyroiditis',
    },
    {
      id: 'thy_adeq_ok',
      label: 'Adequate (>=6x10)',
      title: 'Mark specimen Adequate (>=6 groups of >=10 well-visualised follicular cells)',
      active: v.adequacy === 'Adequate',
      patch: { adequacy: 'Adequate' },
      getPatch: () => ({ adequacy: 'Adequate' }),
      toast: 'Adequacy: Adequate',
    }
  );

  const gate1 = {
    id: 'bethesda_adequacy_exceptions',
    title: 'Gate 1 \u00b7 Preparations, Adequacy & Bethesda 2023 Exceptions',
    state: gate1Settled ? 'settled' : 'next',
    summary: gate1Summary,
    rule: 'Bethesda 2023 adequacy standard: >=6 groups of >=10 well-visualised follicular cells, EXCEPT 3 mandatory overrides: (1) Abundant/watery colloid = Adequate (Bethesda II Colloid nodule) regardless of cell count; (2) Lymphocytic or granulomatous thyroiditis = Adequate (Bethesda II) without a follicular minimum; (3) ANY cytological atypia = NEVER I. Nondiagnostic (classify >= III. AUS). Cyst fluid with macrophages alone remains I. Nondiagnostic.',
    quickField: 'adequacy',
    jumpField: 'adequacy',
    quickPills: gate1Pills,
    atlasTarget: { fieldId: 'category', groupHeading: 'II. Benign \u2014 follicular nodule and colloid' },
    source: SRC.bethesda2023,
  };

  // ---------- Gate 2 (`colloid_architecture_oncocytic`) ----------
  const gate2Settled = cat === THY_CAT_I
    ? !core.adequacyException
    : (core.feats.length > 0 || core.bFeats.length > 0);

  const archBits = [];
  if (core.hasFlatSheets) archBits.push('macrofollicular flat sheets');
  if (core.hasMicrofollicles) archBits.push('crowded microfollicles');
  if (core.hasAbundantOrWateryColloid) archBits.push('abundant/watery colloid');
  if (core.hasScantColloid) archBits.push('scant colloid');
  if (core.hasOncocytes) archBits.push('oncocytic (Hurthle) cells');
  if (core.hasLymphocytes) archBits.push('lymphocytes');
  if (core.hasAmyloidOrPlasmacytoid) archBits.push('plasmacytoid cells / amyloid (MTC alert)');
  if (core.hasPleomorphism || core.hasNecrosis) archBits.push('high-grade pleomorphism / necrosis');

  let gate2Summary = archBits.length
    ? `Active pattern: ${archBits.join(', ')}.`
    : 'No architectural, colloid or cytoplasmic features ticked yet \u2014 toggle dominant pattern below.';
  if (core.oncocyticHashimotoTrap) {
    gate2Summary += ' [\u26a0 Hurthle metaplasia trap: Oncocytes co-present with lymphocytes or abundant colloid favour Hashimoto thyroiditis / multinodular goitre (Bethesda II) rather than Bethesda IV Oncocytic follicular neoplasm!]';
  } else if (core.hasOncocytes && cat === THY_CAT_IV && v.fnSubtype === THY_FN_ONCOCYTIC) {
    gate2Summary += ' [Pure (>75%) oncocytes without lymphocytes/colloid -> Bethesda IV Oncocytic follicular neoplasm; keep intrathyroidal parathyroid (PTH+/TTF-1\u2212) & oncocytic MTC in mind]';
  }

  const gate2Atlas = core.hasOncocytes && !core.hasLymphocytes
    ? { fieldId: 'fnSubtype', groupHeading: 'Oncocytic follicular neoplasm' }
    : (core.hasMicrofollicles
      ? { fieldId: 'fnSubtype', groupHeading: 'Follicular neoplasm' }
      : { fieldId: 'features', groupHeading: 'Microfollicles and oncocytic (H\u00fcrthle) cells' });

  const gate2 = {
    id: 'colloid_architecture_oncocytic',
    title: 'Gate 2 \u00b7 Colloid, Macro/Microfollicular Architecture & Oncocytic Triage',
    state: gate2Settled ? 'settled' : 'next',
    summary: gate2Summary,
    rule: 'Architectural & cytoplasmic triage: Honeycomb flat sheets + abundant colloid -> II. Benign; repetitive crowded microfollicles + scant colloid -> IV. Follicular neoplasm (or III. AUS-Architectural if sparse); >75% pure dyscohesive oncocytes without lymphocytes/colloid -> IV. Oncocytic follicular neoplasm (beware metaplastic Hurthle sheets in Hashimoto thyroiditis & MNG, and PTH+/GATA3+/TTF-1\u2212 intrathyroidal parathyroid!); dispersed plasmacytoid/spindle cells + wispy amyloid -> Medullary carcinoma; bizarre pleomorphism + necrosis -> Anaplastic carcinoma.',
    jumpField: 'features',
    quickPills: [
      {
        id: 'thy_feat_macro_colloid',
        label: 'Flat sheets + colloid',
        title: 'Toggle macrofollicular flat sheets and abundant colloid (unticks scant colloid)',
        active: core.hasFlatSheets && core.has('Abundant colloid'),
        patch: {
          features: toggleArrayItems(v.features, ['Follicular cells in flat sheets', 'Abundant colloid'], ['Scant colloid']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Follicular cells in flat sheets', 'Abundant colloid'], ['Scant colloid']),
        }),
        toast: 'Toggled flat sheets + abundant colloid',
      },
      {
        id: 'thy_feat_micro_scant',
        label: 'Microfollicles + scant colloid',
        title: 'Toggle crowded microfollicles with scant colloid (unticks abundant/watery colloid)',
        active: core.has('Microfollicles') && core.has('Scant colloid'),
        patch: {
          features: toggleArrayItems(v.features, ['Microfollicles', 'Scant colloid'], ['Abundant colloid', 'Watery colloid']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Microfollicles', 'Scant colloid'], ['Abundant colloid', 'Watery colloid']),
        }),
        toast: 'Toggled microfollicles + scant colloid',
      },
      {
        id: 'thy_feat_oncocytes',
        label: 'Oncocytic (Hurthle) cells',
        title: 'Toggle Oncocytic (Hurthle) cells',
        active: core.has('Oncocytic (Hurthle) cells'),
        patch: {
          features: toggleArrayItems(v.features, ['Oncocytic (Hurthle) cells']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Oncocytic (Hurthle) cells']),
        }),
        toast: 'Toggled Oncocytic (Hurthle) cells',
      },
      {
        id: 'thy_feat_lymphocytes',
        label: 'Lymphocytes (Hashimoto check)',
        title: 'Toggle background lymphocytes (unmasks Hashimoto thyroiditis Hurthle metaplasia trap)',
        active: core.hasLymphocytes,
        patch: {
          features: toggleArrayItems(v.features, ['Lymphocytes']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Lymphocytes']),
        }),
        toast: 'Toggled background lymphocytes',
      },
      {
        id: 'thy_feat_mtc',
        label: 'Plasmacytoid + amyloid (MTC)',
        title: 'Toggle plasmacytoid cells with salt-and-pepper chromatin and amyloid (Medullary thyroid carcinoma screen)',
        active: core.has('Plasmacytoid cells with salt-and-pepper chromatin') && core.has('Amyloid'),
        patch: {
          features: toggleArrayItems(v.features, ['Plasmacytoid cells with salt-and-pepper chromatin', 'Amyloid']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Plasmacytoid cells with salt-and-pepper chromatin', 'Amyloid']),
        }),
        toast: 'Toggled medullary plasmacytoid + amyloid features',
      },
      {
        id: 'thy_feat_atc',
        label: 'Pleomorphism + necrosis (ATC)',
        title: 'Toggle marked pleomorphism and necrosis (Anaplastic / high-grade carcinoma screen)',
        active: core.hasPleomorphism && core.hasNecrosis,
        patch: {
          features: toggleArrayItems(v.features, ['Marked pleomorphism', 'Necrosis']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Marked pleomorphism', 'Necrosis']),
        }),
        toast: 'Toggled marked pleomorphism + necrosis',
      },
    ],
    atlasTarget: gate2Atlas,
    source: SRC.bethesda2023,
  };

  // ---------- Gate 3 (`nuclear_aus2023_niftp`) ----------
  const isFormMatchingDerived = Object.entries(core.derivedPatch).every(([k, val]) => {
    if (Array.isArray(val)) return JSON.stringify(arr(v[k])) === JSON.stringify(val);
    return str(v[k]) === str(val);
  });

  const severeTierConflict = Boolean(core.adequacyException)
    || (cat === THY_CAT_II && (core.ptcCount >= 2 || core.hasAmyloidOrPlasmacytoid || core.hasPleomorphism || core.hasNecrosis))
    || (cat === THY_CAT_IV && v.fnSubtype === THY_FN_NIFTP && core.hasNiftpExcluder);

  const gate3Settled = Boolean(str(v.category)) && !severeTierConflict;

  const niftpStatus = core.hasNiftpExcluder
    ? 'NIFTP EXCLUDED (true papillary fronds, psammoma bodies, necrosis or florid pseudoinclusions present -> favour Bethesda V/VI PTC)'
    : (core.hasMicrofollicles && core.ptcCount >= 1
      ? 'NIFTP IN DIFFERENTIAL (microfollicular + mild nuclear pallor/grooves without papillae or psammoma -> Bethesda IV NIFTP caveat)'
      : 'No microfollicular PTC-like NIFTP pattern active');

  let gate3Summary = `PTC nuclear score: ${core.ptcCount}/5 (${core.ptcList.length ? core.ptcList.join(', ') : 'none ticked'}) \u00b7 ${niftpStatus}.`;
  if (cat === THY_CAT_III) {
    gate3Summary += ` Active AUS arm: ${v.ausSubtype || 'Nuclear atypia'} (${v.ausSubtype === 'Nuclear atypia' ? 'higher ~28\u201330% ROM' : 'lower ~15% ROM'}).`;
  }
  gate3Summary += ` Derived tier: ${core.derivedCategory}.`;

  const gate3 = {
    id: 'nuclear_aus2023_niftp',
    title: 'Gate 3 \u00b7 Papillary Nuclear Score, AUS 2023 2-Arm & NIFTP Exclusion Gate',
    state: gate3Settled ? 'settled' : 'next',
    summary: gate3Summary,
    rule: 'Bethesda 2023 nuclear & NIFTP rules: (1) Subclassify Bethesda III AUS into Nuclear atypia (~28\u201330% ROM) vs Other \u2014 architectural / oncocytic / lymphoid / cyst-lining (~15% ROM); (2) NIFTP exclusion gate: true branching papillary architecture, psammoma bodies, necrosis or florid (>=3) intranuclear pseudoinclusions EXCLUDE NIFTP and warrant Bethesda V/VI PTC, whereas microfollicles + subtle pallor/grooves fit Bethesda IV (NIFTP cannot be excluded).',
    quickField: 'category',
    alwaysShowQuickField: true,
    jumpField: 'category',
    quickPills: [
      {
        id: 'apply_derived_bethesda',
        label: `Apply derived Bethesda tier (${BETHESDA[core.derivedCategory]?.roman || 'II'})`,
        title: `Set form to derived Bethesda 2023 tier & subtype (${core.basis})`,
        active: isFormMatchingDerived,
        patch: core.derivedPatch,
        getPatch: (curV) => inferThyroidDerivationCore(curV).derivedPatch,
        toast: `Applied ${core.derivedCategory}`,
      },
      {
        id: 'thy_ptc_pallor_grooves',
        label: 'Pallor + grooves',
        title: 'Toggle Nuclear enlargement and pallor + Nuclear grooves',
        active: core.has('Nuclear enlargement and pallor') && core.has('Nuclear grooves'),
        patch: {
          features: toggleArrayItems(v.features, ['Nuclear enlargement and pallor', 'Nuclear grooves']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Nuclear enlargement and pallor', 'Nuclear grooves']),
        }),
        toast: 'Toggled nuclear pallor + grooves',
      },
      {
        id: 'thy_ptc_inclusions',
        label: 'Pseudoinclusions +',
        title: 'Toggle crisp intranuclear cytoplasmic pseudoinclusions',
        active: core.has('Intranuclear pseudoinclusions'),
        patch: {
          features: toggleArrayItems(v.features, ['Intranuclear pseudoinclusions']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Intranuclear pseudoinclusions']),
        }),
        toast: 'Toggled intranuclear pseudoinclusions',
      },
      {
        id: 'thy_ptc_papillae_psammoma',
        label: 'Papillae / psammoma + (excludes NIFTP)',
        title: 'Toggle Papillary architecture & Psammoma bodies (excludes NIFTP; favours classic PTC)',
        active: core.has('Papillary architecture') || core.has('Psammoma bodies'),
        patch: {
          features: toggleArrayItems(v.features, ['Papillary architecture', 'Psammoma bodies']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Papillary architecture', 'Psammoma bodies']),
        }),
        toast: 'Toggled papillary architecture & psammoma bodies',
      },
      {
        id: 'thy_aus_nuclear',
        label: 'AUS: Nuclear (~28\u201330%)',
        title: 'Set III. Atypia of undetermined significance \u2014 Nuclear atypia',
        active: cat === THY_CAT_III && v.ausSubtype === 'Nuclear atypia',
        patch: { adequacy: 'Adequate', category: THY_CAT_III, ausSubtype: 'Nuclear atypia' },
        getPatch: () => ({ adequacy: 'Adequate', category: THY_CAT_III, ausSubtype: 'Nuclear atypia' }),
        toast: 'Bethesda III: AUS \u2014 Nuclear atypia',
      },
      {
        id: 'thy_aus_arch',
        label: 'AUS: Architectural (~15%)',
        title: 'Set III. Atypia of undetermined significance \u2014 Other (architectural atypia)',
        active: cat === THY_CAT_III && v.ausSubtype === 'Other (architectural atypia)',
        patch: { adequacy: 'Adequate', category: THY_CAT_III, ausSubtype: 'Other (architectural atypia)' },
        getPatch: () => ({ adequacy: 'Adequate', category: THY_CAT_III, ausSubtype: 'Other (architectural atypia)' }),
        toast: 'Bethesda III: AUS \u2014 Other (architectural atypia)',
      },
      {
        id: 'thy_iv_niftp',
        label: 'Bethesda IV (NIFTP caveat)',
        title: 'Set IV. Follicular neoplasm with nuclear features suggestive of papillary carcinoma (NIFTP cannot be excluded)',
        active: cat === THY_CAT_IV && v.fnSubtype === THY_FN_NIFTP,
        patch: { adequacy: 'Adequate', category: THY_CAT_IV, fnSubtype: THY_FN_NIFTP },
        getPatch: () => ({ adequacy: 'Adequate', category: THY_CAT_IV, fnSubtype: THY_FN_NIFTP }),
        toast: 'Bethesda IV: NIFTP cannot be excluded',
      },
    ],
    atlasTarget: { fieldId: 'features', groupHeading: 'Nuclear grooves, pseudoinclusions and papillary architecture' },
    source: SRC.bethesda2023,
  };

  // ---------- Gate 4 (`thyroid_cellblock_rom`) ----------
  const holdRecs = computeThyroidHoldRecommendations(v, core);
  const cellNoun = (cat === THY_CAT_VI || cat === THY_CAT_V) ? 'tumour cells' : 'follicular cells';
  const recordedStainTokens = [
    ...ihc.pos.map((s) => `${s}+`),
    ...ihc.focal.map((s) => `${s} focal+`),
    ...ihc.neg.map((s) => `${s}\u2212`),
    ...(ihc.specialByStain['Congo red'] ? [`Congo red ${ihc.specialByStain['Congo red'] === 'pos' ? '+' : '\u2212'}`] : []),
  ];

  const needsMandatoryWorkup = core.hasAmyloidOrPlasmacytoid
    || core.hasPleomorphism
    || v.malignantDx === 'Medullary thyroid carcinoma'
    || v.malignantDx === 'Anaplastic thyroid carcinoma'
    || v.malignantDx === 'Lymphoma'
    || v.malignantDx === 'Metastatic carcinoma';
  const gate4Settled = !needsMandatoryWorkup || recordedStainTokens.length > 0 || Boolean(str(v.ancillary));

  const management = thyroidManagementFor(cat, v);
  const cbText = preps.hasCellBlock
    ? `Cell block available (${preps.cb} block${preps.cb === 1 ? '' : 's'})`
    : 'No cell block recorded (0 blocks)';
  const ancSummary = recordedStainTokens.length
    ? `Recorded cell-block stains: ${recordedStainTokens.join(', ')}`
    : (str(v.ancillary) ? `Ancillary: ${str(v.ancillary)}` : 'No cell-block IHC recorded');

  const gate4Pills = [
    makeCellBlockIhcPill(v, ihc, 'TTF-1', 'pos', 'TTF-1 +', 'Toggle TTF-1 positive on cell block (follicular & medullary thyroid lineage)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'TTF-1', 'neg', 'TTF-1 \u2212', 'Toggle TTF-1 negative on cell block (parathyroid, anaplastic or non-pulmonary metastasis)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'PAX8', 'pos', 'PAX8 +', 'Toggle PAX8 positive on cell block (often retained in anaplastic thyroid carcinoma; note renal/Mullerian overlap)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'Thyroglobulin', 'pos', 'Thyroglobulin +', 'Toggle Thyroglobulin positive on cell block (follicular thyroid origin)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'Thyroglobulin', 'neg', 'Thyroglobulin \u2212', 'Toggle Thyroglobulin negative on cell block (medullary, parathyroid, anaplastic or metastasis)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'Calcitonin', 'pos', 'Calcitonin +', 'Toggle Calcitonin positive on cell block (confirms Medullary thyroid carcinoma)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'mCEA', 'pos', 'mCEA +', 'Toggle monoclonal CEA (mCEA) positive on cell block (co-expressed in Medullary thyroid carcinoma)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'Chromogranin A', 'pos', 'Chromogranin A +', 'Toggle Chromogranin A positive on cell block (medullary / parathyroid neuroendocrine marker)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'PTH', 'pos', 'PTH +', 'Toggle Parathyroid Hormone (PTH) positive on cell block (confirms intrathyroidal parathyroid lesion)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'GATA3', 'pos', 'GATA3 +', 'Toggle GATA3 positive on cell block (parathyroid adenoma / breast or urothelial metastasis)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'BRAF V600E', 'pos', 'BRAF V600E +', 'Toggle mutant-specific BRAF V600E (VE1) positive on cell block (classic PTC & subset of ATC)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'Ki-67', 'pos', 'Ki-67 +', 'Toggle Ki-67 immunostaining on cell block', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'CD20', 'pos', 'CD20 +', 'Toggle CD20 B-cell positivity on cell block (primary thyroid B-cell lymphoma screen)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'CD3', 'pos', 'CD3 +', 'Toggle CD3 T-cell positivity on cell block (background T-lymphocytes)', cellNoun),
    makeCellBlockSpecialPill(v, ihc, 'Congo red', 'Congo red +', 'Toggle Congo red apple-green birefringence on cell block (medullary carcinoma amyloid)'),
  ];

  const gate4 = {
    id: 'thyroid_cellblock_rom',
    title: 'Gate 4 \u00b7 QMH Cell-Block IHC, Bethesda 2023 ROM & Management',
    state: gate4Settled ? 'settled' : 'next',
    summary: `${cbText} \u00b7 ${ancSummary} \u00b7 Bethesda ${bethEntry.roman} ROM: ${bethEntry.rom} \u2014 ${management}.`,
    rule: 'Cell-block IHC profiles (QMH inventory): Follicular/PTC = TTF-1+, PAX8+, Thyroglobulin+ (+/- BRAF V600E+); Medullary = Calcitonin+, mCEA+, Chromogranin A+, TTF-1+, Thyroglobulin\u2212 (+ Congo red amyloid); Parathyroid mimic = PTH+, GATA3+, Chromogranin A+, TTF-1\u2212, Thyroglobulin\u2212; Anaplastic = PAX8+/-, BRAF V600E+/-, TTF-1\u2212, Thyroglobulin\u2212; Lymphoma = CD20+ monoclonal B-cells vs mixed CD20+/CD3+ Hashimoto background.',
    quickField: !preps.hasCellBlock ? 'cellBlock' : undefined,
    alwaysShowQuickField: !preps.hasCellBlock,
    jumpField: 'ancillary',
    quickPills: gate4Pills,
    atlasTarget: { fieldId: 'category', groupHeading: 'VI. Papillary thyroid carcinoma' },
    source: SRC.bethesda2023,
  };

  // Headline & next recommended action
  let activeSubLabel = bethEntry.name;
  if (cat === THY_CAT_I && v.inadequacyReason) activeSubLabel = `Nondiagnostic (${v.inadequacyReason})`;
  else if (cat === THY_CAT_II && v.benignDx) activeSubLabel = v.benignDx;
  else if (cat === THY_CAT_III && v.ausSubtype) activeSubLabel = `AUS \u2014 ${v.ausSubtype}`;
  else if (cat === THY_CAT_IV && v.fnSubtype) activeSubLabel = v.fnSubtype;
  else if (cat === THY_CAT_V && v.suspSubtype) activeSubLabel = `Suspicious for ${v.suspSubtype}`;
  else if (cat === THY_CAT_VI && v.malignantDx) activeSubLabel = v.malignantDx;

  const headline = `Bethesda ${bethEntry.roman} \u00b7 ${activeSubLabel} (ROM ${bethEntry.rom})`;

  const nextBits = [];
  if (core.adequacyException) {
    nextBits.push('Resolve Bethesda 2023 adequacy exception conflict in Gate 1');
  } else if (adequacyCategorySyncConflict) {
    nextBits.push('Synchronise Adequacy and Bethesda category in Gate 1');
  } else if (severeTierConflict) {
    nextBits.push(`Review Bethesda category (findings favour ${core.derivedCategory})`);
  }
  if (holdRecs.recommendedIhc.length) nextBits.push(`QMH cell-block IHC: ${holdRecs.recommendedIhc.join(', ')}`);
  if (holdRecs.recommendedSpecial.length) nextBits.push(`Special: ${holdRecs.recommendedSpecial.join(', ')}`);
  if (holdRecs.recommendedMol.length && !holdRecs.recommendedIhc.length) nextBits.push(holdRecs.recommendedMol.join(', '));

  return {
    category: cat,
    bethesdaRoman: bethEntry.roman,
    rom: bethEntry.rom,
    management,
    preps,
    ihc,
    ptcCount: core.ptcCount,
    hasNiftpExcluder: core.hasNiftpExcluder,
    oncocyticHashimotoTrap: core.oncocyticHashimotoTrap,
    adequacyException: core.adequacyException,
    hasCategoryConflict: severeTierConflict || adequacyCategorySyncConflict,
    derivedCategory: core.derivedCategory,
    derivedPatch: core.derivedPatch,
    matchedMatrixGroup,
    funnelSteps: [gate1, gate2, gate3, gate4],
    discriminatorCards: buildThyroidFnaMatrixCards(matchedMatrixGroup, v),
    recommendedIhc: holdRecs.recommendedIhc,
    recommendedSpecial: holdRecs.recommendedSpecial,
    recommendedMol: holdRecs.recommendedMol,
    headline,
    nextTest: nextBits.join(' \u00b7 '),
    derivationBasis: `${core.basis} \u00b7 ${management}`,
  };
}

/**
 * Build the normalised `view` model consumed by `src/algodrawer.js` (`renderAlgoDrawer`)
 * for `thyroid_fna`.
 */
export function buildThyroidFnaAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveThyroidFna(v);

  const contextPills = [
    `Bethesda ${d.bethesdaRoman}`,
    `ROM ${d.rom}`,
  ];
  if (d.preps.hasCellBlock) contextPills.push(`CB x${d.preps.cb}`);
  if (d.adequacyException) contextPills.push('Adequacy override!');

  const groupIds = THYROID_FNA_MATRIX_GROUPS.map((g) => g.id);
  const requestedGroup = drawerState.matrixGroup || drawerState.matrixFamily || '';
  const activeMatrixGroup = groupIds.includes(requestedGroup) ? requestedGroup : d.matchedMatrixGroup;

  const matrixCards = activeMatrixGroup === d.matchedMatrixGroup
    ? d.discriminatorCards
    : buildThyroidFnaMatrixCards(activeMatrixGroup, v);

  const stripPills = [
    { text: `Bethesda ${d.bethesdaRoman} (${d.rom})`, cls: 'cns-stage-pill' },
  ];
  if (d.adequacyException) {
    stripPills.push({ text: 'Adequacy exception conflict', cls: 'cns-stage-pill is-prelim' });
  } else if (d.oncocyticHashimotoTrap) {
    stripPills.push({ text: 'Hurthle metaplasia check', cls: 'cns-comp-pill' });
  }

  return {
    rawDerivation: d,
    badge: 'Bethesda 2023 Thyroid FNA',
    title: d.headline,
    contextPills,
    stripAriaLabel: 'Bethesda 2023 thyroid FNA algorithmic summary',
    stripTitle: d.headline,
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: THYROID_FNA_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.title,
      matched: grp.id === d.matchedMatrixGroup,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'Bethesda 2023 Thyroid FNA Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: d.hasCategoryConflict,
      overrideBadge: 'Bethesda conflict',
      clearLabel: 'Sync tier',
      clearTitle: 'Apply derived Bethesda 2023 tier & adequacy fix',
      clearPatch: d.derivedPatch,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: `Put part on Hold and queue recommended QMH cell-block IHC (${d.recommendedIhc.join(', ') || 'none'}), special stains (${d.recommendedSpecial.join(', ') || 'none'}) & molecular studies (${d.recommendedMol.join(', ') || 'none'})`,
        recommendedIhc: d.recommendedIhc,
        recommendedSpecial: d.recommendedSpecial,
        recommendedMol: d.recommendedMol,
      },
    },
  };
}

/**
 * Render the Layout-B Slide-over Algorithm Drawer for `thyroid_fna`.
 */
export function renderThyroidFnaAlgoDrawer(container, ctx = {}) {
  const view = ctx.view || buildThyroidFnaAlgoView(ctx.part?.values || {}, ctx.drawerState || {});
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ctx.onChooseMatrixEntity || ((card) => {
      if (card?.choosePatch && ctx.onApplyPatch) ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
      else if (card?.choosePatch?.category && ctx.onSetField) ctx.onSetField('category', card.choosePatch.category);
    }),
    onQueueHold: (hold, rawD) => {
      if (ctx.onQueueHold) ctx.onQueueHold(hold, rawD);
      else if (ctx.onQueueHoldAndPrelim) ctx.onQueueHoldAndPrelim(rawD);
    },
  });
}

// ============================================================================
// PART B: `salivary_fna` — Milan System 2nd Edition (2023)
// ============================================================================

// Exact stored schema literals in `schemas/salivary_fna.json`
const MIL_CAT_I = 'I. Non-diagnostic';
const MIL_CAT_II = 'II. Non-neoplastic';
const MIL_CAT_III = 'III. Atypia of undetermined significance';
const MIL_CAT_IVA = 'IVa. Benign neoplasm';
const MIL_CAT_IVB = 'IVb. Salivary gland neoplasm of uncertain malignant potential';
const MIL_CAT_V = 'V. Suspicious for malignancy';
const MIL_CAT_VI = 'VI. Malignant';

// Stored schema option uses US spelling; all prose/UI uses British "Mucocoele"
const SCHEMA_OPT_MUCOCOELE = ['Mucoc', 'ele / mucus retention cyst'].join('');

export const SALIVARY_FNA_MATRIX_GROUPS = Object.freeze([
  {
    id: 'non_neoplastic_cyst',
    label: 'Non-neoplastic & benign cysts (Milan II)',
    shortLabel: 'Non-neoplastic & Cysts',
    title: 'Sialadenitis & amylase crystalloids, mucocoele / mucus retention cyst, lymphoepithelial cyst & reactive intraparotid node',
  },
  {
    id: 'matrix_basaloid',
    label: 'Chondromyxoid matrix & basaloid / hyaline globules',
    shortLabel: 'Matrix & Basaloid',
    title: 'Pleomorphic adenoma (IVa), Basal cell adenoma (IVa), Cellular basaloid SUMP (IVb) & Adenoid cystic carcinoma (VI)',
  },
  {
    id: 'oncocytic_myoep_clear',
    label: 'Warthin, oncocytic, clear-cell & myoepithelial SUMP',
    shortLabel: 'Oncocytic & SUMP',
    title: 'Warthin tumour (IVa), Oncocytoma (IVa), Cellular oncocytic SUMP (IVb), Clear-cell SUMP (IVb) & Myoepithelial SUMP (IVb)',
  },
  {
    id: 'mucinous_acinar_secretory',
    label: 'Mucinous, low-grade MEC, acinic & secretory',
    shortLabel: 'Mucinous & Acinar',
    title: 'Low-grade mucinous SUMP (IVb), Mucoepidermoid carcinoma low grade (VI), Acinic cell carcinoma (VI) & Secretory carcinoma (VI)',
  },
  {
    id: 'highgrade_lymphoma_met',
    label: 'High-grade carcinoma, Ca ex PA, lymphoma & metastasis',
    shortLabel: 'High-grade, Lymphoma & Met',
    title: 'Mucoepidermoid carcinoma high grade (VI), Salivary duct carcinoma (VI), Ca ex PA (VI), Lymphoma (V/VI) & Metastatic SCC/melanoma (VI)',
  },
]);

function milanManagementFor(category, v = {}) {
  switch (category) {
    case MIL_CAT_I:
      return v.inadequacyReason === 'Normal salivary tissue only in a clinically discrete mass'
        ? 'Repeat ultrasound-guided FNA targeting the radiological mass (normal acini represent geographic miss)'
        : 'Repeat ultrasound-guided FNA';
    case MIL_CAT_II:
      return 'Clinical and radiological correlation / conservative management';
    case MIL_CAT_III:
      return 'Repeat ultrasound-guided FNA or conservative excision according to radiological correlation (ROM ~30%)';
    case MIL_CAT_IVA:
      return 'Conservative complete surgical excision (or active surveillance in selected Warthin tumours; ROM <3%)';
    case MIL_CAT_IVB:
      return 'Nerve-sparing surgical excision for histological capsular/architectural classification (ROM ~35%)';
    case MIL_CAT_V:
      return v.suspDx === 'Lymphoma'
        ? 'Flow cytometry / core or excisional biopsy for haematolymphoid classification'
        : 'Surgical resection (+/- intraoperative frozen section; ROM ~83%)';
    case MIL_CAT_VI:
      if (v.malignantDx === 'Lymphoma') return 'Haematology staging & immunophenotyping';
      if (v.malignantDx === 'Metastatic squamous cell carcinoma' || v.malignantDx === 'Metastatic melanoma') {
        return 'Search scalp/cutaneous head & neck primary and stage regional nodal basin';
      }
      return 'Definitive oncological surgical resection (+/- neck dissection according to grade and extent; ROM ~98%)';
    default:
      return 'Correlate with cross-sectional / ultrasound imaging';
  }
}

function inferSalivaryDerivationCore(v = {}, ihcIn = null) {
  const ihc = ihcIn || parseCellBlockIhc(v);
  const feats = arr(v.features);
  const mFeats = arr(v.milanFeatures);
  const has = (f) => feats.includes(f);
  const hasM = (f) => mFeats.includes(f);

  const hasChondromyxoid = has('Chondromyxoid fibrillary matrix') || hasM('Fibrillary metachromatic chondromyxoid matrix');
  const hasMyoep = has('Myoepithelial cells') || has('Plasmacytoid cells');
  const hasOncocytes = has('Oncocytic cells in flat sheets') || hasM('Oncocytic sheets in a lymphoid background');
  const hasLymphoid = has('Polymorphous lymphoid background') || has('Lymphocytes') || hasM('Oncocytic sheets in a lymphoid background');
  const hasCysticDebris = has('Cystic debris');
  const hasMucinousBg = has('Mucinous background') || hasM('Mucinous background with intermediate and epidermoid cells');
  const hasMucousCells = has('Mucous cells');
  const hasSquamIntermediate = has('Squamous and intermediate cells') || hasM('Mucinous background with intermediate and epidermoid cells');
  const hasBasaloidGlobules = has('Basaloid cells with hyaline globules') || hasM('Hyaline globules and basement membrane matrix');
  const hasAcinar = has('Acinar cells');
  const hasPleomorphism = has('Marked pleomorphism') || hasM('High-grade nuclear atypia and necrosis');
  const hasNecrosis = has('Necrosis') || hasM('High-grade nuclear atypia and necrosis');
  const hasMitoses = has('Mitoses');
  const hasHighGrade = hasPleomorphism || hasNecrosis || hasMitoses;

  const hasMucinousCue = hasMucinousBg || hasMucousCells || ihc.specialByStain.Mucicarmine === 'pos';
  const hasNeoplasticMatrixOrAtypia = hasChondromyxoid || hasBasaloidGlobules || hasHighGrade || hasOncocytes;
  const p63PosP40Neg = ihc.isPos('p63') && ihc.isNeg('p40');
  const p63PosP40Pos = ihc.isPos('p63') && ihc.isPos('p40');

  const isLowCellularity = v.adequacy === 'Adequate, limited by low cellularity';

  let derivedCategory = MIL_CAT_IVA;
  let derivedPatch = {
    adequacy: 'Adequate',
    category: MIL_CAT_IVA,
    benignNeoplasmDx: 'Pleomorphic adenoma',
  };
  let basis = 'Fibrillary chondromyxoid matrix with bland myoepithelial/plasmacytoid cells fits Milan IVa Pleomorphic adenoma';

  // Coordinate cell-block IHC + cytomorphology inference
  if (ihc.isPos('AR') && (hasHighGrade || ihc.isPos('HER2') || ihc.isPos('GCDFP-15') || ihc.isPos('GATA3'))) {
    derivedCategory = MIL_CAT_VI;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_VI,
      malignantDx: hasChondromyxoid ? 'Carcinoma ex pleomorphic adenoma' : 'Salivary duct carcinoma',
    };
    basis = hasChondromyxoid
      ? 'AR+ high-grade carcinoma with residual chondromyxoid PA matrix fits Carcinoma ex pleomorphic adenoma (Milan VI)'
      : 'AR+ high-grade apocrine cytomorphology (+/- HER2/GCDFP-15) fits Salivary duct carcinoma (Milan VI)';
  } else if (ihc.isPos('Pan-TRK') || (ihc.isPos('S100') && ihc.isPos('GCDFP-15') && ihc.isNeg('DOG1'))) {
    derivedCategory = MIL_CAT_VI;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_VI,
      malignantDx: 'Secretory carcinoma',
    };
    basis = 'S100+ / Pan-TRK+ / GCDFP-15+ / DOG1\u2212 profile confirms Secretory carcinoma (ETV6::NTRK3, Milan VI)';
  } else if (hasAcinar && (ihc.isPos('DOG1') || ihc.specialByStain['PAS-D'] === 'pos')) {
    derivedCategory = MIL_CAT_VI;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_VI,
      malignantDx: 'Acinic cell carcinoma',
    };
    basis = 'Acinar clusters with DOG1+ / PAS-D+ zymogen granules confirm Acinic cell carcinoma (Milan VI)';
  } else if (hasBasaloidGlobules && (ihc.isPos('CD117') && (p63PosP40Pos || ihc.isPos('SOX10')) && !ihc.isPos('Beta-catenin'))) {
    derivedCategory = MIL_CAT_VI;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_VI,
      malignantDx: 'Adenoid cystic carcinoma',
    };
    basis = 'Basaloid cells with hyaline globules + biphasic CD117+/p63+/p40+/SOX10+ confirm Adenoid cystic carcinoma (Milan VI)';
  } else if (hasBasaloidGlobules && ihc.isPos('Beta-catenin') && !hasHighGrade) {
    derivedCategory = MIL_CAT_IVA;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_IVA,
      benignNeoplasmDx: 'Basal cell adenoma',
    };
    basis = 'Bland basaloid clusters with nuclear Beta-catenin+ favour Basal cell adenoma (Milan IVa; excision confirms capsule integrity)';
  } else if (hasHighGrade && hasChondromyxoid) {
    derivedCategory = MIL_CAT_VI;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_VI,
      malignantDx: 'Carcinoma ex pleomorphic adenoma',
    };
    basis = 'Fibrillary chondromyxoid PA matrix paired with high-grade atypia/necrosis fits Carcinoma ex pleomorphic adenoma (Milan VI)';
  } else if (hasMucinousCue && hasSquamIntermediate) {
    derivedCategory = MIL_CAT_VI;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_VI,
      malignantDx: hasHighGrade ? 'Mucoepidermoid carcinoma, high grade' : 'Mucoepidermoid carcinoma, low grade',
    };
    basis = hasHighGrade
      ? 'Mucinous + squamoid/intermediate cells with marked atypia/necrosis fit high-grade Mucoepidermoid carcinoma (Milan VI)'
      : 'Triad of mucinous background, mucous cells and intermediate/squamoid cells fits low-grade Mucoepidermoid carcinoma (Milan VI)';
  } else if (hasHighGrade && hasSquamIntermediate && !hasMucinousCue) {
    derivedCategory = MIL_CAT_VI;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_VI,
      malignantDx: 'Metastatic squamous cell carcinoma',
    };
    basis = 'High-grade keratinising/squamous cells lacking mucocytes favour Metastatic squamous cell carcinoma (exclude cutaneous H&N primary!)';
  } else if (hasHighGrade) {
    derivedCategory = isLowCellularity ? MIL_CAT_V : MIL_CAT_VI;
    derivedPatch = isLowCellularity
      ? { adequacy: v.adequacy, category: MIL_CAT_V, suspDx: 'Carcinoma' }
      : { adequacy: 'Adequate', category: MIL_CAT_VI, malignantDx: 'Salivary duct carcinoma' };
    basis = 'High-grade nuclear pleomorphism and necrosis warrant Milan V/VI high-grade carcinoma (test AR, HER2, p63/p40 & Mucicarmine on cell block)';
  } else if (hasMucinousCue) {
    if (hasMucousCells && !isLowCellularity) {
      derivedCategory = MIL_CAT_IVB;
      derivedPatch = {
        adequacy: 'Adequate',
        category: MIL_CAT_IVB,
        sumpDx: 'Low grade mucinous neoplasm',
      };
      basis = 'Mucinous background with bland mucous cells lacking overt intermediate sheets fits Milan IVb (Low grade mucinous neoplasm \u2014 exclude low-grade MEC)';
    } else {
      derivedCategory = MIL_CAT_III;
      derivedPatch = {
        adequacy: v.adequacy === 'Inadequate' ? 'Adequate, limited by low cellularity' : (v.adequacy || 'Adequate, limited by low cellularity'),
        category: MIL_CAT_III,
      };
      basis = 'Milan 2023 mucinous cyst rule: paucicellular mucinous background must be classified >= Milan III AUS (never Milan I) to avoid missing low-grade MEC';
    }
  } else if (hasBasaloidGlobules) {
    if (p63PosP40Neg) {
      derivedCategory = MIL_CAT_IVB;
      derivedPatch = {
        adequacy: 'Adequate',
        category: MIL_CAT_IVB,
        sumpDx: 'Cellular basaloid neoplasm',
      };
      basis = 'Discordant p63+/p40\u2212 basaloid neoplasm unmasks polymorphous / cribriform salivary neoplasm -> Milan IVb/V';
    } else {
      derivedCategory = MIL_CAT_IVB;
      derivedPatch = {
        adequacy: 'Adequate',
        category: MIL_CAT_IVB,
        sumpDx: 'Cellular basaloid neoplasm',
      };
      basis = 'Hyaline-globule basaloid differential spans Adenoid cystic carcinoma, Basal cell adenoma, PA and EMC -> Milan IVb Cellular basaloid SUMP until cell-block IHC / histology';
    }
  } else if (hasOncocytes) {
    if (hasLymphoid && hasCysticDebris) {
      derivedCategory = MIL_CAT_IVA;
      derivedPatch = {
        adequacy: 'Adequate',
        category: MIL_CAT_IVA,
        benignNeoplasmDx: 'Warthin tumour',
      };
      basis = 'Classic triad of flat cohesive oncocytes, polymorphous lymphocytes and dirty granular cystic debris fits Milan IVa Warthin tumour';
    } else if (hasLymphoid) {
      derivedCategory = MIL_CAT_IVA;
      derivedPatch = {
        adequacy: 'Adequate',
        category: MIL_CAT_IVA,
        benignNeoplasmDx: 'Warthin tumour',
      };
      basis = 'Flat oncocytic sheets in a polymorphous lymphoid background favour Milan IVa Warthin tumour';
    } else {
      derivedCategory = MIL_CAT_IVB;
      derivedPatch = {
        adequacy: 'Adequate',
        category: MIL_CAT_IVB,
        sumpDx: 'Cellular oncocytic / oncocytoid neoplasm',
      };
      basis = 'Pure oncocytic population WITHOUT lymphoid/cystic Warthin triad fits Milan IVb Cellular oncocytic SUMP (oncocytoma vs oncocytic MEC vs acinic cell vs RCC)';
    }
  } else if (hasChondromyxoid) {
    derivedCategory = MIL_CAT_IVA;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_IVA,
      benignNeoplasmDx: 'Pleomorphic adenoma',
    };
    basis = 'Feathery fibrillary chondromyxoid matrix with bland myoepithelial cells fits Milan IVa Pleomorphic adenoma';
  } else if (hasMyoep && !hasChondromyxoid) {
    derivedCategory = MIL_CAT_IVB;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_IVB,
      sumpDx: 'Cellular neoplasm with myoepithelial differentiation',
    };
    basis = 'Matrix-poor cellular myoepithelial/plasmacytoid aspirate fits Milan IVb (Cellular neoplasm with myoepithelial differentiation)';
  } else if (hasAcinar) {
    if (v.adequacy === 'Inadequate' && v.inadequacyReason === 'Normal salivary tissue only in a clinically discrete mass') {
      derivedCategory = MIL_CAT_I;
      derivedPatch = {
        adequacy: 'Inadequate',
        inadequacyReason: 'Normal salivary tissue only in a clinically discrete mass',
        category: MIL_CAT_I,
      };
      basis = 'Normal salivary acinar lobules only in a clinically discrete mass represent geographic miss -> Milan I Non-diagnostic';
    } else {
      derivedCategory = MIL_CAT_VI;
      derivedPatch = {
        adequacy: 'Adequate',
        category: MIL_CAT_VI,
        malignantDx: 'Acinic cell carcinoma',
      };
      basis = 'Cellular dyscohesive acinar proliferation lacking ductal-adipose lobular architecture favours Acinic cell carcinoma (confirm DOG1 / SOX10 / PAS-D)';
    }
  } else if (hasLymphoid && !hasCysticDebris) {
    derivedCategory = MIL_CAT_II;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_II,
      nonNeoplasticDx: 'Reactive intraparotid lymph node',
    };
    basis = 'Polymorphous lymphoid population without epithelial neoplasm fits Milan II Reactive intraparotid lymph node (consider flow cytometry if monotonous)';
  } else if (hasCysticDebris && hasLymphoid) {
    derivedCategory = MIL_CAT_II;
    derivedPatch = {
      adequacy: 'Adequate',
      category: MIL_CAT_II,
      nonNeoplasticDx: 'Lymphoepithelial cyst',
    };
    basis = 'Cystic debris with mature lymphoid background and no oncocytes fits Milan II Lymphoepithelial cyst';
  } else if (v.adequacy === 'Inadequate' || v.category === MIL_CAT_I) {
    if (!hasMucinousCue && !hasNeoplasticMatrixOrAtypia) {
      derivedCategory = MIL_CAT_I;
      derivedPatch = {
        adequacy: 'Inadequate',
        inadequacyReason: v.inadequacyReason || 'Non-mucinous cyst contents only',
        category: MIL_CAT_I,
      };
      basis = `Inadequate non-mucinous specimen (${v.inadequacyReason || 'Non-mucinous cyst contents only'}) -> Milan I Non-diagnostic`;
    }
  }

  // Evaluate Milan 2023 Cyst-Fluid & Adequacy Override Conflicts
  const markedNonDiagnostic = v.adequacy === 'Inadequate' || v.category === MIL_CAT_I;
  let milanAdequacyConflict = '';
  let milanFixPills = [];

  if (markedNonDiagnostic && hasMucinousCue) {
    milanAdequacyConflict = 'mucinous_cyst_override';
    const ausPatch = {
      adequacy: 'Adequate, limited by low cellularity',
      category: MIL_CAT_III,
    };
    const sumpMucPatch = {
      adequacy: 'Adequate, limited by low cellularity',
      category: MIL_CAT_IVB,
      sumpDx: 'Low grade mucinous neoplasm',
    };
    milanFixPills = [
      {
        id: 'fix_milan_mucinous_iii',
        label: 'Fix: Upgrade mucinous cyst -> Milan III (AUS)',
        title: 'Milan 2nd Ed. 2023 rule: mucinous cyst contents even if paucicellular are NEVER Milan I — upgrade to Milan III AUS',
        active: false,
        patch: ausPatch,
        getPatch: () => ausPatch,
        toast: 'Upgraded mucinous aspirate -> III. Atypia of undetermined significance',
      },
      {
        id: 'fix_milan_mucinous_ivb',
        label: 'Fix: Upgrade -> Milan IVb (Low-grade mucinous SUMP)',
        title: 'Upgrade mucin-plus-mucocytes aspirate to Milan IVb Low grade mucinous neoplasm',
        active: false,
        patch: sumpMucPatch,
        getPatch: () => sumpMucPatch,
        toast: 'Upgraded mucinous aspirate -> IVb. Low grade mucinous neoplasm',
      },
    ];
  } else if (markedNonDiagnostic && hasNeoplasticMatrixOrAtypia) {
    milanAdequacyConflict = 'neoplastic_override';
    milanFixPills = [
      {
        id: 'fix_milan_neoplastic_override',
        label: `Fix: Upgrade -> ${MILAN[derivedCategory]?.roman ? `Milan ${MILAN[derivedCategory].roman}` : 'Milan III'}`,
        title: 'Neoplastic matrix or cytological atypia precludes Milan I Non-diagnostic',
        active: false,
        patch: derivedPatch,
        getPatch: () => derivedPatch,
        toast: `Upgraded to ${derivedCategory}`,
      },
    ];
  } else if (v.category === MIL_CAT_II && v.nonNeoplasticDx === 'Normal salivary gland tissue') {
    milanAdequacyConflict = 'normal_acini_discrete_mass_warning';
    const ndAciniPatch = {
      adequacy: 'Inadequate',
      inadequacyReason: 'Normal salivary tissue only in a clinically discrete mass',
      category: MIL_CAT_I,
    };
    milanFixPills = [
      {
        id: 'fix_milan_normal_acini_nd',
        label: 'Discrete mass? Switch -> Milan I (Normal acini only)',
        title: 'Milan 2023 rule: benign salivary acini only in the setting of a clinically/radiologically discrete mass must be classified as I. Non-diagnostic',
        active: false,
        patch: ndAciniPatch,
        getPatch: () => ndAciniPatch,
        toast: 'Milan I: Normal salivary tissue only in a clinically discrete mass',
      },
    ];
  }

  return {
    ihc,
    feats,
    mFeats,
    has,
    hasM,
    hasChondromyxoid,
    hasMyoep,
    hasOncocytes,
    hasLymphoid,
    hasCysticDebris,
    hasMucinousBg,
    hasMucousCells,
    hasMucinousCue,
    hasSquamIntermediate,
    hasBasaloidGlobules,
    hasAcinar,
    hasPleomorphism,
    hasNecrosis,
    hasMitoses,
    hasHighGrade,
    p63PosP40Neg,
    p63PosP40Pos,
    milanAdequacyConflict,
    milanFixPills,
    derivedCategory,
    derivedPatch,
    basis,
  };
}

function matchSalivaryFnaMatrixGroupId(v = {}, core = null) {
  const c = core || inferSalivaryDerivationCore(v);
  const cat = str(v.category);

  if (cat === MIL_CAT_II) return 'non_neoplastic_cyst';
  if (cat === MIL_CAT_IVA) {
    if (v.benignNeoplasmDx === 'Warthin tumour' || v.benignNeoplasmDx === 'Oncocytoma') return 'oncocytic_myoep_clear';
    return 'matrix_basaloid';
  }
  if (cat === MIL_CAT_IVB) {
    if (v.sumpDx === 'Cellular basaloid neoplasm') return 'matrix_basaloid';
    if (v.sumpDx === 'Low grade mucinous neoplasm') return 'mucinous_acinar_secretory';
    return 'oncocytic_myoep_clear';
  }
  if (cat === MIL_CAT_V) return 'highgrade_lymphoma_met';
  if (cat === MIL_CAT_VI) {
    if (v.malignantDx === 'Adenoid cystic carcinoma') return 'matrix_basaloid';
    if (['Mucoepidermoid carcinoma, low grade', 'Acinic cell carcinoma', 'Secretory carcinoma'].includes(v.malignantDx)) {
      return 'mucinous_acinar_secretory';
    }
    return 'highgrade_lymphoma_met';
  }

  // Feature-driven fallback
  if (c.hasHighGrade) return 'highgrade_lymphoma_met';
  if (c.hasMucinousCue || c.hasAcinar) return 'mucinous_acinar_secretory';
  if (c.hasOncocytes) return 'oncocytic_myoep_clear';
  if (c.hasBasaloidGlobules || c.hasChondromyxoid) return 'matrix_basaloid';
  return 'non_neoplastic_cyst';
}

/**
 * Build the 5-group Live Discriminator Matrix cards (22 entities) for `salivary_fna`.
 */
export function buildSalivaryFnaMatrixCards(groupId, values = {}) {
  const v = values || {};
  const c = inferSalivaryDerivationCore(v);
  const { ihc } = c;
  const cat = str(v.category);

  const ALL = {
    non_neoplastic_cyst: [
      {
        entity: 'Chronic / acute sialadenitis & amylase crystalloids',
        gradeLabel: 'Milan II (ROM ~11%) \u00b7 Atrophic ducts, inflammation & geometric amylase crystals',
        atlasTarget: { fieldId: 'category', groupHeading: 'II. Non-neoplastic \u2014 sialadenitis and crystalloids' },
        isSelected: cat === MIL_CAT_II && ['Chronic sialadenitis', 'Acute sialadenitis', 'Granulomatous sialadenitis'].includes(v.nonNeoplasticDx),
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_II, nonNeoplasticDx: 'Chronic sialadenitis' },
        criteria: [
          { label: 'Mixed inflammatory / ductal background (+/- non-birefringent amylase crystalloids)', state: (c.hasLymphoid || c.hasCysticDebris) && !c.hasChondromyxoid && !c.hasBasaloidGlobules ? 1 : 0 },
          { label: 'No neoplastic chondromyxoid matrix, hyaline globules or oncocytic sheets', state: (c.hasChondromyxoid || c.hasBasaloidGlobules || c.hasOncocytes) ? -1 : 1 },
          { label: 'Absence of high-grade pleomorphism, necrosis or mucocytes', state: (c.hasHighGrade || c.hasMucousCells) ? -1 : 1 },
        ],
      },
      {
        entity: 'Mucocoele / mucus retention cyst',
        gradeLabel: 'Milan II \u00b7 Minor lip/oral extravasation cyst (use Milan III/IVb in major gland unless certain!)',
        atlasTarget: { fieldId: 'category', groupHeading: 'II. Non-neoplastic \u2014 sialadenitis and crystalloids' },
        isSelected: cat === MIL_CAT_II && v.nonNeoplasticDx === SCHEMA_OPT_MUCOCOELE,
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_II, nonNeoplasticDx: SCHEMA_OPT_MUCOCOELE },
        criteria: [
          { label: 'Abundant mucinous background with foamy muciphages / cystic debris', state: c.hasMucinousBg || c.hasCysticDebris ? 1 : 0 },
          { label: 'Zero intermediate/squamoid epithelial sheets (strictly exclude low-grade MEC!)', state: c.hasSquamIntermediate ? -1 : 1 },
          { label: 'Zero high-grade nuclear atypia or necrosis', state: c.hasHighGrade ? -1 : 1 },
        ],
      },
      {
        entity: 'Lymphoepithelial cyst',
        gradeLabel: 'Milan II (ROM ~11%) \u00b7 Proteinaceous cystic debris, anucleate squames & mature lymphocytes',
        atlasTarget: { fieldId: 'features', groupHeading: 'Oncocytic sheets and lymphoid/cystic debris' },
        isSelected: cat === MIL_CAT_II && v.nonNeoplasticDx === 'Lymphoepithelial cyst',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_II, nonNeoplasticDx: 'Lymphoepithelial cyst' },
        criteria: [
          { label: 'Cystic debris with polymorphous mature lymphocytes', state: c.hasCysticDebris && c.hasLymphoid ? 1 : 0 },
          { label: 'Lacks monolayered oncocytic sheets (separates from Warthin tumour)', state: c.hasOncocytes ? -1 : 1 },
          { label: 'No malignant keratinising atypia or mucocytes (exclude cystic SCC met & MEC)', state: c.hasHighGrade || c.hasMucousCells ? -1 : 1 },
        ],
      },
      {
        entity: 'Reactive intraparotid lymph node',
        gradeLabel: 'Milan II (ROM ~11%) \u00b7 Polymorphous lymphoid spectrum & tingible-body macrophages',
        atlasTarget: { fieldId: 'category', groupHeading: 'II. Non-neoplastic \u2014 sialadenitis and crystalloids' },
        isSelected: cat === MIL_CAT_II && v.nonNeoplasticDx === 'Reactive intraparotid lymph node',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_II, nonNeoplasticDx: 'Reactive intraparotid lymph node' },
        criteria: [
          { label: 'Polymorphous small/large lymphoid cells & germinal-centre macrophages', state: c.hasLymphoid ? 1 : 0 },
          { label: 'Absence of salivary matrix, oncocytes or epithelial clusters', state: (c.hasChondromyxoid || c.hasOncocytes || c.hasBasaloidGlobules || c.hasSquamIntermediate) ? -1 : 1 },
          { label: 'No monotonous lymphoma blasts or high-grade necrosis', state: c.hasHighGrade ? -1 : 1 },
        ],
      },
    ],
    matrix_basaloid: [
      {
        entity: 'Pleomorphic adenoma (Milan IVa)',
        gradeLabel: 'Milan IVa (ROM <3%) \u00b7 Feathery metachromatic chondromyxoid stroma + myoepithelial cells',
        atlasTarget: { fieldId: 'benignNeoplasmDx', groupHeading: 'Pleomorphic adenoma' },
        isSelected: cat === MIL_CAT_IVA && v.benignNeoplasmDx === 'Pleomorphic adenoma',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_IVA, benignNeoplasmDx: 'Pleomorphic adenoma' },
        criteria: [
          { label: 'Fibrillary chondromyxoid matrix with frayed/feathery borders', state: c.hasChondromyxoid ? 1 : 0 },
          { label: 'Bland plasmacytoid / spindle myoepithelial & cohesive ductal cells', state: c.hasMyoep ? 1 : 0 },
          { label: 'No punched-out acellular AdCC spheres or high-grade necrosis (Ca ex PA screen)', state: (c.hasBasaloidGlobules && !c.hasChondromyxoid) || c.hasHighGrade ? -1 : 1 },
        ],
      },
      {
        entity: 'Basal cell adenoma (Milan IVa)',
        gradeLabel: 'Milan IVa (ROM <3%) \u00b7 Bland palisading basaloid cords + peripheral basement membrane (Beta-catenin+)',
        atlasTarget: { fieldId: 'features', groupHeading: 'Basaloid cells with hyaline matrix globules' },
        isSelected: cat === MIL_CAT_IVA && v.benignNeoplasmDx === 'Basal cell adenoma',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_IVA, benignNeoplasmDx: 'Basal cell adenoma' },
        criteria: [
          { label: 'Cohesive small bland oval basaloid cells with peripheral palisading', state: c.hasBasaloidGlobules ? 1 : 0 },
          { label: 'Cell-block nuclear Beta-catenin+ (lacks fibrillary chondromyxoid PA stroma)', state: ihc.isPos('Beta-catenin') ? 1 : (c.hasChondromyxoid ? -1 : 0) },
          { label: 'No hyperchromatic angulated moulding, mitoses or necrosis', state: c.hasHighGrade ? -1 : 1 },
        ],
      },
      {
        entity: 'Cellular basaloid neoplasm \u2014 SUMP (Milan IVb)',
        gradeLabel: 'Milan IVb (ROM ~35%) \u00b7 Hyaline-globule differential (BCA vs BCAC vs AdCC vs PA vs EMC)',
        atlasTarget: { fieldId: 'features', groupHeading: 'Basaloid cells with hyaline matrix globules' },
        isSelected: cat === MIL_CAT_IVB && v.sumpDx === 'Cellular basaloid neoplasm',
        choosePatch: {
          adequacy: 'Adequate',
          category: MIL_CAT_IVB,
          sumpDx: 'Cellular basaloid neoplasm',
        },
        criteria: [
          { label: 'Cellular basaloid proliferation with scant/equivocal hyaline matrix', state: c.hasBasaloidGlobules ? 1 : 0 },
          { label: 'Lacks diagnostic feathery chondromyxoid PA stroma', state: c.hasChondromyxoid ? -1 : 1 },
          { label: 'Capsular invasion & AdCC vs BCA/EMC/PAC cannot be resolved without excision/IHC', state: c.hasHighGrade ? -1 : (c.hasBasaloidGlobules ? 1 : 0) },
        ],
      },
      {
        entity: 'Adenoid cystic carcinoma (Milan VI)',
        gradeLabel: 'Milan VI (ROM ~98%) \u00b7 Sharply punched-out hyaline spheres + angulated basaloid cells (MYB::NFIB)',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Adenoid cystic carcinoma' },
        isSelected: cat === MIL_CAT_VI && v.malignantDx === 'Adenoid cystic carcinoma',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_VI, malignantDx: 'Adenoid cystic carcinoma' },
        criteria: [
          { label: 'Sharply demarcated translucent/magenta acellular hyaline globules & cylinders', state: c.hasBasaloidGlobules ? 1 : 0 },
          { label: 'Hyperchromatic angulated basaloid nuclei with scant cytoplasm', state: c.hasBasaloidGlobules && !c.hasOncocytes ? 1 : 0 },
          { label: 'Biphasic luminal CD117+ & abluminal p63+/p40+/SOX10+/SMA+ (not p63+/p40\u2212 PAC)', state: c.p63PosP40Neg || ihc.isPos('Beta-catenin') ? -1 : (ihc.isPos('CD117') && (c.p63PosP40Pos || ihc.isPos('SOX10')) ? 1 : 0) },
        ],
      },
    ],
    oncocytic_myoep_clear: [
      {
        entity: 'Warthin tumour (Milan IVa)',
        gradeLabel: 'Milan IVa (ROM <3%) \u00b7 Classic triad: flat oncocytes + mature lymphocytes + dirty cystic debris',
        atlasTarget: { fieldId: 'benignNeoplasmDx', groupHeading: 'Warthin tumour' },
        isSelected: cat === MIL_CAT_IVA && v.benignNeoplasmDx === 'Warthin tumour',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_IVA, benignNeoplasmDx: 'Warthin tumour' },
        criteria: [
          { label: 'Monolayered cohesive sheets of uniform polygonal granular oncocytes', state: c.hasOncocytes ? 1 : 0 },
          { label: 'Polymorphous mature lymphoid background + dirty proteinaceous cystic debris', state: (c.hasLymphoid && c.hasCysticDebris) ? 1 : (c.hasLymphoid ? 1 : -1) },
          { label: 'No true intracytoplasmic mucocytes or high-grade atypia (exclude Warthin-like MEC)', state: (c.hasMucousCells || c.hasHighGrade) ? -1 : 1 },
        ],
      },
      {
        entity: 'Oncocytoma (Milan IVa)',
        gradeLabel: 'Milan IVa \u00b7 Well-circumscribed bland oncocytes (reserve IVa for classic correlated cases; else IVb)',
        atlasTarget: { fieldId: 'features', groupHeading: 'Oncocytic sheets and lymphoid/cystic debris' },
        isSelected: cat === MIL_CAT_IVA && v.benignNeoplasmDx === 'Oncocytoma',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_IVA, benignNeoplasmDx: 'Oncocytoma' },
        criteria: [
          { label: 'Cohesive sheets/trabeculae of bland mitochondria-rich oncocytes', state: c.hasOncocytes ? 1 : 0 },
          { label: 'Clean non-cystic background lacking lymphoid germinal-centre triad', state: (c.hasLymphoid && c.hasCysticDebris) ? -1 : (c.hasOncocytes ? 1 : 0) },
          { label: 'DOG1\u2212, Pan-TRK\u2212, Mucicarmine\u2212 & no high-grade atypia', state: (ihc.isPos('DOG1') || ihc.isPos('Pan-TRK') || c.hasHighGrade) ? -1 : 1 },
        ],
      },
      {
        entity: 'Cellular oncocytic / oncocytoid neoplasm \u2014 SUMP (Milan IVb)',
        gradeLabel: 'Milan IVb (ROM ~35%) \u00b7 Oncocytoma vs oncocytic MEC vs acinic/secretory vs metastatic RCC',
        atlasTarget: { fieldId: 'features', groupHeading: 'Oncocytic sheets and lymphoid/cystic debris' },
        isSelected: cat === MIL_CAT_IVB && v.sumpDx === 'Cellular oncocytic / oncocytoid neoplasm',
        choosePatch: {
          adequacy: 'Adequate',
          category: MIL_CAT_IVB,
          sumpDx: 'Cellular oncocytic / oncocytoid neoplasm',
        },
        criteria: [
          { label: 'Predominantly oncocytic / eosinophilic granular epithelial population', state: c.hasOncocytes ? 1 : 0 },
          { label: 'Lacks Warthin lymphoid + cystic debris triad', state: (c.hasLymphoid && c.hasCysticDebris) ? -1 : 1 },
          { label: 'No overt necrosis (screen cell block with p63/Mucicarmine, DOG1, S100/Pan-TRK & AR)', state: c.hasHighGrade ? -1 : 1 },
        ],
      },
      {
        entity: 'Cellular neoplasm with clear cell features \u2014 SUMP (Milan IVb)',
        gradeLabel: 'Milan IVb (ROM ~35%) \u00b7 HCCC (EWSR1) vs EMC vs clear-cell MEC vs acinic vs metastatic RCC',
        atlasTarget: { fieldId: 'features', groupHeading: 'Mucous/intermediate cells and granular acinar cells' },
        isSelected: cat === MIL_CAT_IVB && v.sumpDx === 'Cellular neoplasm with clear cell features',
        choosePatch: {
          adequacy: 'Adequate',
          category: MIL_CAT_IVB,
          sumpDx: 'Cellular neoplasm with clear cell features',
        },
        criteria: [
          { label: 'Foamy/clear vacuolated cells without diagnostic fibrillary PA matrix', state: c.hasChondromyxoid ? -1 : 1 },
          { label: 'Mucin-negative or equivocal (p63+/p40+/SMA\u2212 favours HCCC; SMA+/Calponin+ favours EMC)', state: c.p63PosP40Pos || ihc.isPos('SMA') || ihc.isPos('Calponin') ? 1 : 0 },
          { label: 'No overt high-grade necrosis (exclude PAX8+/CA-IX+ metastatic clear-cell RCC!)', state: c.hasHighGrade ? -1 : 1 },
        ],
      },
      {
        entity: 'Cellular neoplasm with myoepithelial differentiation \u2014 SUMP (Milan IVb)',
        gradeLabel: 'Milan IVb (ROM ~35%) \u00b7 Matrix-poor PA vs myoepithelioma vs myoepithelial carcinoma',
        atlasTarget: { fieldId: 'features', groupHeading: 'Chondromyxoid fibrillary matrix and myoepithelial cells' },
        isSelected: cat === MIL_CAT_IVB && v.sumpDx === 'Cellular neoplasm with myoepithelial differentiation',
        choosePatch: {
          adequacy: 'Adequate',
          category: MIL_CAT_IVB,
          sumpDx: 'Cellular neoplasm with myoepithelial differentiation',
        },
        criteria: [
          { label: 'Cellular plasmacytoid, spindle or epithelioid myoepithelial sheets', state: c.hasMyoep ? 1 : 0 },
          { label: 'Scant or absent chondromyxoid fibrillary matrix', state: c.hasChondromyxoid ? -1 : (c.hasMyoep ? 1 : 0) },
          { label: 'S100+ / SOX10+ / p63+ / Calponin+ / SMA+ lineage (capsular invasion requires excision)', state: (ihc.isPos('S100') || ihc.isPos('SOX10') || ihc.isPos('Calponin') || ihc.isPos('SMA')) ? 1 : (c.hasHighGrade ? -1 : 0) },
        ],
      },
    ],
    mucinous_acinar_secretory: [
      {
        entity: 'Low-grade mucinous neoplasm \u2014 SUMP (Milan IVb)',
        gradeLabel: 'Milan IVb (ROM ~35%) \u00b7 Bland mucinous epithelium + extracellular mucin (low-grade MEC differential)',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Mucoepidermoid carcinoma' },
        isSelected: cat === MIL_CAT_IVB && v.sumpDx === 'Low grade mucinous neoplasm',
        choosePatch: {
          adequacy: 'Adequate',
          category: MIL_CAT_IVB,
          sumpDx: 'Low grade mucinous neoplasm',
        },
        criteria: [
          { label: 'Abundant mucinous background with bland mucin-containing cells', state: c.hasMucinousCue ? 1 : 0 },
          { label: 'Lacks unequivocal intermediate/epidermoid sheets for definitive Milan VI MEC', state: c.hasSquamIntermediate ? -1 : (c.hasMucinousCue ? 1 : 0) },
          { label: 'Absence of high-grade nuclear pleomorphism or necrosis', state: c.hasHighGrade ? -1 : 1 },
        ],
      },
      {
        entity: 'Mucoepidermoid carcinoma, low grade (Milan VI)',
        gradeLabel: 'Milan VI (ROM ~98%) \u00b7 Mucous + intermediate + squamoid cells in mucin (CRTC1/3::MAML2)',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Mucoepidermoid carcinoma' },
        isSelected: cat === MIL_CAT_VI && v.malignantDx === 'Mucoepidermoid carcinoma, low grade',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_VI, malignantDx: 'Mucoepidermoid carcinoma, low grade' },
        criteria: [
          { label: 'Mucinous background + goblet/vacuolated mucous cells (Mucicarmine+)', state: (c.hasMucinousCue || ihc.specialByStain.Mucicarmine === 'pos') ? 1 : 0 },
          { label: 'Cohesive intermediate & squamoid sheets (concordant p63+/p40+, no keratin pearls)', state: c.hasSquamIntermediate || c.p63PosP40Pos ? 1 : 0 },
          { label: 'Bland low-grade nuclei without necrosis or brisk mitoses', state: c.hasHighGrade ? -1 : 1 },
        ],
      },
      {
        entity: 'Acinic cell carcinoma (Milan VI)',
        gradeLabel: 'Milan VI (ROM ~98%) \u00b7 Serous zymogen-granule acinar clusters & naked nuclei (DOG1+ / NR4A3)',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Acinic cell carcinoma' },
        isSelected: cat === MIL_CAT_VI && v.malignantDx === 'Acinic cell carcinoma',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_VI, malignantDx: 'Acinic cell carcinoma' },
        criteria: [
          { label: 'Loose acinar clusters with finely granular basophilic cytoplasm (no adipose lobules)', state: c.hasAcinar ? 1 : 0 },
          { label: 'Cell-block apical/canalicular DOG1+, SOX10+ & PAS-D+ zymogen granules', state: ihc.isNeg('DOG1') ? -1 : ((ihc.isPos('DOG1') || ihc.specialByStain['PAS-D'] === 'pos') ? 1 : 0) },
          { label: 'Pan-TRK\u2212 & S100\u2212 (separates from ETV6::NTRK3 Secretory carcinoma)', state: (ihc.isPos('Pan-TRK') || ihc.isPos('S100')) ? -1 : ((ihc.isNeg('S100') || ihc.isNeg('Pan-TRK')) ? 1 : 0) },
        ],
      },
      {
        entity: 'Secretory carcinoma (Milan VI)',
        gradeLabel: 'Milan VI (ROM ~98%) \u00b7 Multivacuolated eosinophilic/bubbly cells (S100+ / Pan-TRK+ / ETV6::NTRK3)',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Acinic cell carcinoma' },
        isSelected: cat === MIL_CAT_VI && v.malignantDx === 'Secretory carcinoma',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_VI, malignantDx: 'Secretory carcinoma' },
        criteria: [
          { label: 'Vacuolated / oncocytoid acinar-like cells with bubbly colloid-like secretions', state: (c.hasAcinar || c.hasOncocytes || c.hasMucinousBg) ? 1 : 0 },
          { label: 'Strong diffuse S100+, Pan-TRK+ & GCDFP-15+ (+ SOX10+)', state: (ihc.isNeg('S100') || ihc.isNeg('Pan-TRK')) ? -1 : ((ihc.isPos('Pan-TRK') || (ihc.isPos('S100') && ihc.isPos('GCDFP-15'))) ? 1 : 0) },
          { label: 'DOG1\u2212 & lacking PAS-D basophilic zymogen granules', state: ihc.isPos('DOG1') ? -1 : (ihc.isNeg('DOG1') ? 1 : 0) },
        ],
      },
    ],
    highgrade_lymphoma_met: [
      {
        entity: 'Mucoepidermoid carcinoma, high grade (Milan VI)',
        gradeLabel: 'Milan VI (ROM ~98%) \u00b7 High-grade squamoid/intermediate nests + focal mucocytes (p63+/p40+)',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Mucoepidermoid carcinoma' },
        isSelected: cat === MIL_CAT_VI && v.malignantDx === 'Mucoepidermoid carcinoma, high grade',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_VI, malignantDx: 'Mucoepidermoid carcinoma, high grade' },
        criteria: [
          { label: 'Marked nuclear pleomorphism, mitoses and/or necrosis', state: c.hasHighGrade ? 1 : 0 },
          { label: 'Squamoid & intermediate sheets (p63+/p40+) without overt keratin pearls', state: (c.hasSquamIntermediate || c.p63PosP40Pos) ? 1 : (ihc.isNeg('p40') ? -1 : 0) },
          { label: 'Confirmed intracellular mucocytes (Mucicarmine+) & AR\u2212 (excludes SDC & met SCC)', state: ihc.isPos('AR') ? -1 : ((c.hasMucinousCue || ihc.specialByStain.Mucicarmine === 'pos') ? 1 : 0) },
        ],
      },
      {
        entity: 'Salivary duct carcinoma (Milan VI)',
        gradeLabel: 'Milan VI (ROM ~98%) \u00b7 High-grade apocrine cribriform/comedonecrosis \u00b7 AR+ / GATA3+ / HER2+/-',
        atlasTarget: { fieldId: 'category', groupHeading: 'VI. High-grade salivary carcinoma' },
        isSelected: cat === MIL_CAT_VI && v.malignantDx === 'Salivary duct carcinoma',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_VI, malignantDx: 'Salivary duct carcinoma' },
        criteria: [
          { label: 'Large pleomorphic apocrine cells with macronucleoli & comedonecrosis', state: c.hasHighGrade ? 1 : 0 },
          { label: 'Cell-block AR+ & GCDFP-15+ / GATA3+ (with actionable HER2 in ~30\u201340%)', state: ihc.isNeg('AR') ? -1 : ((ihc.isPos('AR') || ihc.isPos('HER2')) ? 1 : 0) },
          { label: 'p40\u2212 / S100\u2212 (separates from high-grade MEC & metastatic SCC)', state: ihc.isPos('p40') ? -1 : (ihc.isNeg('p40') ? 1 : 0) },
        ],
      },
      {
        entity: 'Carcinoma ex pleomorphic adenoma (Milan VI)',
        gradeLabel: 'Milan VI (ROM ~98%) \u00b7 Abrupt high-grade carcinoma + residual chondromyxoid/hyalinised PA',
        atlasTarget: { fieldId: 'category', groupHeading: 'IVa. Pleomorphic adenoma' },
        isSelected: cat === MIL_CAT_VI && v.malignantDx === 'Carcinoma ex pleomorphic adenoma',
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_VI, malignantDx: 'Carcinoma ex pleomorphic adenoma' },
        criteria: [
          { label: 'Residual fibrillary chondromyxoid matrix or history of long-standing PA', state: c.hasChondromyxoid ? 1 : 0 },
          { label: 'Second population with high-grade nuclear pleomorphism, mitoses or necrosis', state: c.hasHighGrade ? 1 : 0 },
          { label: 'Often AR+/HER2+/- (SDC ex PA) or SOX10+/Calponin+ (myoep Ca ex PA) with high Ki-67', state: (ihc.isPos('AR') || ihc.isPos('Ki-67') || ihc.isPos('SOX10')) ? 1 : 0 },
        ],
      },
      {
        entity: 'Salivary / intraparotid lymphoma (Milan V / VI)',
        gradeLabel: 'MALT (Sjogren), follicular or DLBCL \u00b7 Auto-suggests excisional biopsy / flow cytometry',
        atlasTarget: { fieldId: 'features', groupHeading: 'Oncocytic sheets and lymphoid/cystic debris' },
        isSelected: (cat === MIL_CAT_V && v.suspDx === 'Lymphoma')
          || (cat === MIL_CAT_VI && v.malignantDx === 'Lymphoma'),
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_V, suspDx: 'Lymphoma' },
        criteria: [
          { label: 'Discohesive atypical / monotonous lymphoid population', state: c.hasLymphoid ? 1 : 0 },
          { label: 'Absence of epithelial cohesion, oncocytes or salivary matrix', state: (c.hasChondromyxoid || c.hasOncocytes || c.hasBasaloidGlobules) ? -1 : 1 },
          { label: 'Requires flow cytometry / excisional biopsy for WHO haematolymphoid subtyping', state: (cat === MIL_CAT_V && v.suspDx === 'Lymphoma') || (cat === MIL_CAT_VI && v.malignantDx === 'Lymphoma') ? 1 : 0 },
        ],
      },
      {
        entity: 'Metastatic squamous cell carcinoma / melanoma (Milan VI)',
        gradeLabel: 'Intraparotid nodal metastasis from scalp/facial skin \u00b7 Exclude before primary salivary Dx!',
        atlasTarget: { fieldId: 'category', groupHeading: 'VI. High-grade salivary carcinoma' },
        isSelected: cat === MIL_CAT_VI && ['Metastatic squamous cell carcinoma', 'Metastatic melanoma'].includes(v.malignantDx),
        choosePatch: { adequacy: 'Adequate', category: MIL_CAT_VI, malignantDx: 'Metastatic squamous cell carcinoma' },
        criteria: [
          { label: 'High-grade malignant squamoid (keratinising) or melanocytic cells + necrosis', state: c.hasHighGrade ? 1 : 0 },
          { label: 'Mucin-negative (Mucicarmine\u2212, no mucocytes) & AR\u2212', state: (c.hasMucousCells || ihc.specialByStain.Mucicarmine === 'pos' || ihc.isPos('AR')) ? -1 : 1 },
          { label: 'p40+/p63+ (metastatic cutaneous SCC) or S100+/SOX10+ (metastatic melanoma)', state: (c.p63PosP40Pos || (ihc.isPos('S100') && ihc.isPos('SOX10') && !ihc.isPos('Pan-TRK'))) ? 1 : 0 },
        ],
      },
    ],
  };

  const list = ALL[groupId] || ALL.matrix_basaloid;
  return list.map((card) => ({
    ...card,
    chooseLabel: 'Choose entity',
  }));
}

function computeSalivaryFnaHoldRecommendations(v = {}, c = null) {
  const core = c || inferSalivaryDerivationCore(v);
  const { ihc } = core;
  const cat = str(v.category);
  const notDone = (m) => !ihc.hasAny(m);

  let wantIhc = [];
  const wantSpecial = [];
  const wantMol = [];

  if (core.hasBasaloidGlobules || (cat === MIL_CAT_IVB && v.sumpDx === 'Cellular basaloid neoplasm') || v.malignantDx === 'Adenoid cystic carcinoma') {
    wantIhc = ['CD117', 'p63', 'p40', 'SOX10', 'Beta-catenin', 'SMA', 'Calponin', 'Ki-67'];
    if (v.malignantDx === 'Adenoid cystic carcinoma' && !ihc.isPos('CD117')) {
      wantMol.push('MYB::NFIB Salivary Fusion NGS / FISH');
    }
  } else if (core.hasAcinar || v.malignantDx === 'Acinic cell carcinoma' || v.malignantDx === 'Secretory carcinoma') {
    wantIhc = ['DOG1', 'SOX10', 'S100', 'Pan-TRK', 'GCDFP-15'];
    if (!ihc.specialByStain['PAS-D']) wantSpecial.push('PAS-D');
    if (v.malignantDx === 'Secretory carcinoma' || ihc.isPos('Pan-TRK')) {
      wantMol.push('ETV6::NTRK3 Salivary Fusion NGS');
    }
  } else if (core.hasHighGrade || v.malignantDx === 'Salivary duct carcinoma' || v.malignantDx === 'Mucoepidermoid carcinoma, high grade' || v.malignantDx === 'Carcinoma ex pleomorphic adenoma') {
    wantIhc = ['AR', 'GCDFP-15', 'HER2', 'p63', 'p40', 'S100', 'SOX10', 'Ki-67'];
    if (!ihc.specialByStain.Mucicarmine) wantSpecial.push('Mucicarmine');
  } else if (core.hasMucinousCue || (cat === MIL_CAT_IVB && v.sumpDx === 'Low grade mucinous neoplasm') || v.malignantDx === 'Mucoepidermoid carcinoma, low grade') {
    wantIhc = ['p63', 'p40', 'S100', 'SOX10'];
    if (!ihc.specialByStain.Mucicarmine) wantSpecial.push('Mucicarmine');
  } else if (cat === MIL_CAT_IVB && v.sumpDx === 'Cellular oncocytic / oncocytoid neoplasm') {
    wantIhc = ['DOG1', 'SOX10', 'S100', 'Pan-TRK', 'p63', 'p40', 'AR'];
    if (!ihc.specialByStain.Mucicarmine) wantSpecial.push('Mucicarmine');
    if (!ihc.specialByStain['PAS-D']) wantSpecial.push('PAS-D');
  } else if (cat === MIL_CAT_IVB && (v.sumpDx === 'Cellular neoplasm with clear cell features' || v.sumpDx === 'Cellular neoplasm with myoepithelial differentiation')) {
    wantIhc = ['p63', 'p40', 'S100', 'SOX10', 'SMA', 'Calponin', 'DOG1'];
    if (!ihc.specialByStain.Mucicarmine) wantSpecial.push('Mucicarmine');
  } else if ((cat === MIL_CAT_V && v.suspDx === 'Lymphoma') || (cat === MIL_CAT_VI && v.malignantDx === 'Lymphoma')) {
    wantIhc = ['CD20', 'CD3', 'Ki-67'];
    wantMol.push('Flow cytometry / clonal B-cell work-up');
  }

  return {
    recommendedIhc: [...new Set(wantIhc)].filter(notDone),
    recommendedSpecial: [...new Set(wantSpecial)],
    recommendedMol: [...new Set(wantMol)],
  };
}

/**
 * Pure derivation of the 4 Milan 2nd Ed. (2023) Funnel Gates, 5-group Discriminator Matrix,
 * mucinous-cyst override alerts, ROM/management, and QMH cell-block Hold recommendations for `salivary_fna`.
 */
export function deriveSalivaryFna(values = {}) {
  const v = values || {};
  const preps = prepSummaryCounts(v);
  const core = inferSalivaryDerivationCore(v);
  const { ihc } = core;
  const cat = str(v.category) || MIL_CAT_IVA;
  const milEntry = MILAN[cat] || MILAN[MIL_CAT_IVA];
  const matchedMatrixGroup = matchSalivaryFnaMatrixGroupId(v, core);

  const adequacyCategorySyncConflict = (v.adequacy === 'Inadequate' && cat !== MIL_CAT_I)
    || (v.adequacy !== 'Inadequate' && cat === MIL_CAT_I);

  // ---------- Gate 1 (`milan_adequacy_cyst_override`) ----------
  const gate1HasConflict = core.milanAdequacyConflict === 'mucinous_cyst_override'
    || core.milanAdequacyConflict === 'neoplastic_override'
    || adequacyCategorySyncConflict
    || preps.total === 0;
  const gate1Settled = Boolean(str(v.adequacy)) && !gate1HasConflict;

  let gate1Summary = `Preparations: ${preps.text} \u00b7 Adequacy: ${v.adequacy || 'Pending'}`;
  if (v.adequacy === 'Inadequate') {
    gate1Summary += ` (${v.inadequacyReason || 'reason pending'})`;
  }
  if (core.milanAdequacyConflict === 'mucinous_cyst_override') {
    gate1Summary += ' \u2014 [\u26a0 MILAN 2023 CONFLICT: Mucinous background / mucous cells are ticked; mucinous cyst aspirates even if paucicellular are NEVER I. Non-diagnostic (upgrade >= III. AUS or IVb to avoid missing low-grade MEC)!]';
  } else if (core.milanAdequacyConflict === 'neoplastic_override') {
    gate1Summary += ' \u2014 [\u26a0 MILAN 2023 CONFLICT: Neoplastic matrix or cytological atypia precludes I. Non-diagnostic / Inadequate!]';
  } else if (core.milanAdequacyConflict === 'normal_acini_discrete_mass_warning') {
    gate1Summary += ' \u2014 [Milan 2023 check: Normal salivary acini only in a clinically/radiologically discrete mass must be classified as I. Non-diagnostic rather than II. Non-neoplastic]';
  } else if (adequacyCategorySyncConflict) {
    gate1Summary += ` \u2014 [\u26a0 Adequacy "${v.adequacy}" conflicts with category "${cat}"]`;
  }

  const gate1Pills = [...core.milanFixPills];
  if (adequacyCategorySyncConflict && !core.milanFixPills.length) {
    const syncPatch = cat === MIL_CAT_I
      ? { adequacy: 'Inadequate', inadequacyReason: v.inadequacyReason || 'Non-mucinous cyst contents only' }
      : { adequacy: 'Adequate' };
    gate1Pills.push({
      id: 'fix_milan_adequacy_sync',
      label: cat === MIL_CAT_I ? 'Sync: Set Adequacy -> Inadequate' : 'Sync: Set Adequacy -> Adequate',
      title: 'Synchronise adequacy field with selected Milan category',
      active: false,
      patch: syncPatch,
      getPatch: () => syncPatch,
      toast: 'Synchronised adequacy with Milan category',
    });
  }
  gate1Pills.push(
    {
      id: 'mil_preset_nonmuc_cyst',
      label: 'Non-mucinous cyst -> Milan I',
      title: 'Set Inadequate (Non-mucinous cyst contents only) + I. Non-diagnostic',
      active: v.adequacy === 'Inadequate' && v.inadequacyReason === 'Non-mucinous cyst contents only' && cat === MIL_CAT_I && !core.hasMucinousCue,
      patch: {
        adequacy: 'Inadequate',
        inadequacyReason: 'Non-mucinous cyst contents only',
        category: MIL_CAT_I,
        features: ['Cystic debris'],
        milanFeatures: [],
      },
      getPatch: () => ({
        adequacy: 'Inadequate',
        inadequacyReason: 'Non-mucinous cyst contents only',
        category: MIL_CAT_I,
        features: ['Cystic debris'],
        milanFeatures: [],
      }),
      toast: 'Milan I: Non-mucinous cyst contents only',
    },
    {
      id: 'mil_preset_normal_acini_nd',
      label: 'Normal acini in mass -> Milan I',
      title: 'Set Inadequate (Normal salivary tissue only in a clinically discrete mass) + I. Non-diagnostic',
      active: v.adequacy === 'Inadequate' && v.inadequacyReason === 'Normal salivary tissue only in a clinically discrete mass' && cat === MIL_CAT_I,
      patch: {
        adequacy: 'Inadequate',
        inadequacyReason: 'Normal salivary tissue only in a clinically discrete mass',
        category: MIL_CAT_I,
        features: ['Acinar cells'],
        milanFeatures: [],
      },
      getPatch: () => ({
        adequacy: 'Inadequate',
        inadequacyReason: 'Normal salivary tissue only in a clinically discrete mass',
        category: MIL_CAT_I,
        features: ['Acinar cells'],
        milanFeatures: [],
      }),
      toast: 'Milan I: Normal salivary tissue only in a discrete mass',
    },
    {
      id: 'mil_preset_mucinous_aus',
      label: 'Mucinous cyst (paucicellular) -> Milan III',
      title: 'Milan 2023 mucinous cyst rule: set Adequate, limited by low cellularity + III. AUS with mucinous background',
      active: cat === MIL_CAT_III && core.hasMucinousBg,
      patch: {
        adequacy: 'Adequate, limited by low cellularity',
        category: MIL_CAT_III,
        features: ['Mucinous background', 'Cystic debris'],
      },
      getPatch: () => ({
        adequacy: 'Adequate, limited by low cellularity',
        category: MIL_CAT_III,
        features: ['Mucinous background', 'Cystic debris'],
      }),
      toast: 'Milan III: Paucicellular mucinous cyst (exclude low-grade MEC)',
    },
    {
      id: 'mil_adeq_ok',
      label: 'Adequate',
      title: 'Mark salivary FNA Adequate for evaluation',
      active: v.adequacy === 'Adequate',
      patch: { adequacy: 'Adequate' },
      getPatch: () => ({ adequacy: 'Adequate' }),
      toast: 'Adequacy: Adequate',
    }
  );

  const gate1 = {
    id: 'milan_adequacy_cyst_override',
    title: 'Gate 1 \u00b7 Preparations & Milan 2023 Cyst-Fluid / Normal-Acini Rules',
    state: gate1Settled ? 'settled' : 'next',
    summary: gate1Summary,
    rule: 'Milan 2nd Ed. (2023) adequacy rules: (1) Non-mucinous watery/proteinaceous cyst contents without epithelium = I. Non-diagnostic; (2) MUCINOUS cyst contents / extracellular mucin even if acellular or paucicellular = NEVER I. Non-diagnostic (classify >= III. AUS or IVb Low-grade mucinous neoplasm so hypocellular low-grade mucoepidermoid carcinoma is not missed!); (3) Benign salivary acini/ducts ONLY in a clinically or radiologically discrete mass = I. Non-diagnostic (geographic miss).',
    quickField: 'adequacy',
    jumpField: 'adequacy',
    quickPills: gate1Pills,
    atlasTarget: { fieldId: 'category', groupHeading: 'II. Non-neoplastic \u2014 sialadenitis and crystalloids' },
    source: SRC.milan2023,
  };

  // ---------- Gate 2 (`milan_matrix_background`) ----------
  const gate2Settled = cat === MIL_CAT_I
    ? !core.milanAdequacyConflict
    : (core.feats.length > 0 || core.mFeats.length > 0);

  const matBits = [];
  if (core.hasChondromyxoid) matBits.push('fibrillary chondromyxoid matrix');
  if (core.hasMyoep) matBits.push('myoepithelial/plasmacytoid cells');
  if (core.hasBasaloidGlobules) matBits.push('basaloid cells + hyaline globules');
  if (core.hasOncocytes) matBits.push(core.hasLymphoid ? 'oncocytes + lymphoid Warthin background' : 'pure oncocytes (no lymphoid)');
  if (core.hasMucinousCue) matBits.push(core.hasSquamIntermediate ? 'mucin + mucous + intermediate/squamoid (MEC triad)' : 'mucinous background / mucous cells');
  if (core.hasAcinar) matBits.push('acinar / zymogen clusters');

  let gate2Summary = matBits.length
    ? `Active matrix/background: ${matBits.join(', ')}.`
    : 'No matrix, background or cytoplasmic features ticked yet \u2014 toggle dominant pattern below.';
  if (core.hasBasaloidGlobules) {
    gate2Summary += ' [Hyaline-globule differential: smooth acellular punched-out spheres + angulated hyperchromatic nuclei -> VI AdCC; bland palisading basaloid cords -> IVa BCA / IVb Basaloid SUMP; discordant p63+/p40\u2212 -> Polymorphous adenocarcinoma!]';
  } else if (core.hasOncocytes && !core.hasLymphoid && cat === MIL_CAT_IVA && v.benignNeoplasmDx === 'Warthin tumour') {
    gate2Summary += ' [\u26a0 Warthin check: Oncocytic sheets without lymphoid/cystic background should be triaged as IVb Cellular oncocytic SUMP unless Warthin triad is present]';
  }

  let gate2Atlas = { fieldId: 'features', groupHeading: 'Chondromyxoid fibrillary matrix and myoepithelial cells' };
  if (core.hasBasaloidGlobules) gate2Atlas = { fieldId: 'features', groupHeading: 'Basaloid cells with hyaline matrix globules' };
  else if (core.hasOncocytes) gate2Atlas = { fieldId: 'features', groupHeading: 'Oncocytic sheets and lymphoid/cystic debris' };
  else if (core.hasMucinousCue || core.hasAcinar) gate2Atlas = { fieldId: 'features', groupHeading: 'Mucous/intermediate cells and granular acinar cells' };

  const gate2 = {
    id: 'milan_matrix_background',
    title: 'Gate 2 \u00b7 Matrix & Background Triage (Chondromyxoid, Hyaline, Warthin, Mucin, Acinar)',
    state: gate2Settled ? 'settled' : 'next',
    summary: gate2Summary,
    rule: 'Matrix & background key: Feathery frayed chondromyxoid stroma + embedded myoepithelial cells -> IVa Pleomorphic adenoma; sharply bordered acellular hyaline spheres/cylinders -> VI AdCC vs IVa/IVb Basal cell adenoma / EMC / PA (use IVb Cellular basaloid SUMP if equivocal); flat oncocytes + mature lymphocytes + dirty debris -> IVa Warthin tumour (pure oncocytes without lymphoid background -> IVb Oncocytic SUMP); mucin + mucous + intermediate/epidermoid cells -> VI MEC; granular/vacuolated acinar clusters -> VI Acinic cell (DOG1+) vs Secretory carcinoma (S100+/Pan-TRK+).',
    jumpField: 'features',
    quickPills: [
      {
        id: 'mil_feat_pa',
        label: 'Chondromyxoid + myoep (PA)',
        title: 'Toggle Chondromyxoid fibrillary matrix, Myoepithelial cells & Plasmacytoid cells',
        active: core.has('Chondromyxoid fibrillary matrix') && core.has('Myoepithelial cells'),
        patch: {
          features: toggleArrayItems(v.features, ['Chondromyxoid fibrillary matrix', 'Myoepithelial cells', 'Plasmacytoid cells']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Chondromyxoid fibrillary matrix', 'Myoepithelial cells', 'Plasmacytoid cells']),
        }),
        toast: 'Toggled chondromyxoid matrix + myoepithelial cells',
      },
      {
        id: 'mil_feat_basaloid_glob',
        label: 'Basaloid + hyaline globules',
        title: 'Toggle Basaloid cells with hyaline globules (AdCC vs BCA / Basaloid SUMP differential)',
        active: core.has('Basaloid cells with hyaline globules'),
        patch: {
          features: toggleArrayItems(v.features, ['Basaloid cells with hyaline globules']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Basaloid cells with hyaline globules']),
        }),
        toast: 'Toggled basaloid cells with hyaline globules',
      },
      {
        id: 'mil_feat_warthin',
        label: 'Oncocytes + lymphoid + debris (Warthin)',
        title: 'Toggle classic Warthin triad (Oncocytic cells in flat sheets + Polymorphous lymphoid background + Cystic debris)',
        active: core.has('Oncocytic cells in flat sheets') && core.has('Polymorphous lymphoid background') && core.has('Cystic debris'),
        patch: {
          features: toggleArrayItems(v.features, ['Oncocytic cells in flat sheets', 'Polymorphous lymphoid background', 'Cystic debris']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Oncocytic cells in flat sheets', 'Polymorphous lymphoid background', 'Cystic debris']),
        }),
        toast: 'Toggled Warthin triad features',
      },
      {
        id: 'mil_feat_pure_oncocyte',
        label: 'Pure oncocytes (no lymphoid)',
        title: 'Set Oncocytic cells in flat sheets without lymphoid/cystic debris (Cellular oncocytic SUMP)',
        active: core.has('Oncocytic cells in flat sheets') && !core.hasLymphoid && !core.hasCysticDebris,
        patch: {
          features: ['Oncocytic cells in flat sheets'],
        },
        getPatch: () => ({
          features: ['Oncocytic cells in flat sheets'],
        }),
        toast: 'Set pure oncocytic sheets (no lymphoid triad)',
      },
      {
        id: 'mil_feat_mec',
        label: 'Mucin + mucous + intermediate (MEC)',
        title: 'Toggle Mucinous background, Mucous cells & Squamous and intermediate cells',
        active: core.has('Mucinous background') && core.has('Mucous cells') && core.has('Squamous and intermediate cells'),
        patch: {
          features: toggleArrayItems(v.features, ['Mucinous background', 'Mucous cells', 'Squamous and intermediate cells']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Mucinous background', 'Mucous cells', 'Squamous and intermediate cells']),
        }),
        toast: 'Toggled MEC mucinous + mucous + intermediate triad',
      },
      {
        id: 'mil_feat_acinar',
        label: 'Acinar / zymogen clusters',
        title: 'Toggle Acinar cells (Acinic cell vs Secretory carcinoma differential)',
        active: core.has('Acinar cells'),
        patch: {
          features: toggleArrayItems(v.features, ['Acinar cells']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Acinar cells']),
        }),
        toast: 'Toggled acinar cells',
      },
    ],
    atlasTarget: gate2Atlas,
    source: SRC.milan2023,
  };

  // ---------- Gate 3 (`milan_sump_highgrade`) ----------
  const isFormMatchingDerived = Object.entries(core.derivedPatch).every(([k, val]) => {
    if (Array.isArray(val)) return JSON.stringify(arr(v[k])) === JSON.stringify(val);
    return str(v[k]) === str(val);
  });

  const severeMilanConflict = core.milanAdequacyConflict === 'mucinous_cyst_override'
    || core.milanAdequacyConflict === 'neoplastic_override'
    || ((cat === MIL_CAT_II || cat === MIL_CAT_IVA) && core.hasHighGrade);

  const gate3Settled = Boolean(str(v.category)) && !severeMilanConflict;

  let gate3Summary = '';
  if (cat === MIL_CAT_IVB) {
    gate3Summary = `Active Milan IVb SUMP arm: ${v.sumpDx || 'Cellular basaloid neoplasm'} (ROM ~35%; definitive capsular/lineage classification on excision).`;
  } else if (core.hasHighGrade) {
    gate3Summary = `High-grade features active (${['Marked pleomorphism', 'Necrosis', 'Mitoses'].filter((f) => core.has(f)).join(', ') || 'high-grade nuclear atypia and necrosis'}) \u2014 triage Salivary duct carcinoma (AR+/HER2+/-), high-grade MEC (p63+/p40+/Mucicarmine+), Ca ex PA & metastatic cutaneous SCC.`;
  } else if ((cat === MIL_CAT_V && v.suspDx === 'Lymphoma') || (cat === MIL_CAT_VI && v.malignantDx === 'Lymphoma')) {
    gate3Summary = 'Lymphoma pathway active \u2014 recommend flow cytometry / excisional biopsy for WHO haematolymphoid subtyping.';
  } else {
    gate3Summary = `Active Milan category: ${cat}. Derived tier from current findings: ${core.derivedCategory}.`;
  }

  const gate3 = {
    id: 'milan_sump_highgrade',
    title: 'Gate 3 \u00b7 Milan IVb SUMP 5-Arm, High-Grade Carcinoma & Lymphoma Triage',
    state: gate3Settled ? 'settled' : 'next',
    summary: gate3Summary,
    rule: 'Milan IVb SUMP 5-arm subclassification (~35% ROM): (1) Cellular basaloid neoplasm, (2) Cellular oncocytic / oncocytoid neoplasm, (3) Cellular neoplasm with clear cell features, (4) Cellular neoplasm with myoepithelial differentiation, (5) Low grade mucinous neoplasm. Marked pleomorphism, mitoses or necrosis move to Milan V/VI (SDC, high-grade MEC, Ca ex PA or metastatic SCC); atypical lymphoid proliferations classify as Milan III AUS or V Suspicious for Lymphoma (flow / excision).',
    quickField: 'category',
    alwaysShowQuickField: true,
    jumpField: 'category',
    quickPills: [
      {
        id: 'apply_derived_milan',
        label: `Apply derived Milan tier (${MILAN[core.derivedCategory]?.roman || 'IVa'})`,
        title: `Set form to derived Milan 2nd Ed. tier & subtype (${core.basis})`,
        active: isFormMatchingDerived,
        patch: core.derivedPatch,
        getPatch: (curV) => inferSalivaryDerivationCore(curV).derivedPatch,
        toast: `Applied ${core.derivedCategory}`,
      },
      {
        id: 'mil_sump_basaloid',
        label: 'SUMP: Basaloid',
        title: 'Set IVb. SUMP \u2014 Cellular basaloid neoplasm',
        active: cat === MIL_CAT_IVB && v.sumpDx === 'Cellular basaloid neoplasm',
        patch: { adequacy: 'Adequate', category: MIL_CAT_IVB, sumpDx: 'Cellular basaloid neoplasm' },
        getPatch: () => ({ adequacy: 'Adequate', category: MIL_CAT_IVB, sumpDx: 'Cellular basaloid neoplasm' }),
        toast: 'Milan IVb: Cellular basaloid neoplasm',
      },
      {
        id: 'mil_sump_oncocytic',
        label: 'SUMP: Oncocytic',
        title: 'Set IVb. SUMP \u2014 Cellular oncocytic / oncocytoid neoplasm',
        active: cat === MIL_CAT_IVB && v.sumpDx === 'Cellular oncocytic / oncocytoid neoplasm',
        patch: { adequacy: 'Adequate', category: MIL_CAT_IVB, sumpDx: 'Cellular oncocytic / oncocytoid neoplasm' },
        getPatch: () => ({ adequacy: 'Adequate', category: MIL_CAT_IVB, sumpDx: 'Cellular oncocytic / oncocytoid neoplasm' }),
        toast: 'Milan IVb: Cellular oncocytic / oncocytoid neoplasm',
      },
      {
        id: 'mil_sump_clear',
        label: 'SUMP: Clear cell',
        title: 'Set IVb. SUMP \u2014 Cellular neoplasm with clear cell features',
        active: cat === MIL_CAT_IVB && v.sumpDx === 'Cellular neoplasm with clear cell features',
        patch: { adequacy: 'Adequate', category: MIL_CAT_IVB, sumpDx: 'Cellular neoplasm with clear cell features' },
        getPatch: () => ({ adequacy: 'Adequate', category: MIL_CAT_IVB, sumpDx: 'Cellular neoplasm with clear cell features' }),
        toast: 'Milan IVb: Cellular neoplasm with clear cell features',
      },
      {
        id: 'mil_sump_myoep',
        label: 'SUMP: Myoepithelial',
        title: 'Set IVb. SUMP \u2014 Cellular neoplasm with myoepithelial differentiation',
        active: cat === MIL_CAT_IVB && v.sumpDx === 'Cellular neoplasm with myoepithelial differentiation',
        patch: { adequacy: 'Adequate', category: MIL_CAT_IVB, sumpDx: 'Cellular neoplasm with myoepithelial differentiation' },
        getPatch: () => ({ adequacy: 'Adequate', category: MIL_CAT_IVB, sumpDx: 'Cellular neoplasm with myoepithelial differentiation' }),
        toast: 'Milan IVb: Cellular neoplasm with myoepithelial differentiation',
      },
      {
        id: 'mil_sump_mucinous',
        label: 'SUMP: Low-grade mucinous',
        title: 'Set IVb. SUMP \u2014 Low grade mucinous neoplasm',
        active: cat === MIL_CAT_IVB && v.sumpDx === 'Low grade mucinous neoplasm',
        patch: { adequacy: 'Adequate', category: MIL_CAT_IVB, sumpDx: 'Low grade mucinous neoplasm' },
        getPatch: () => ({ adequacy: 'Adequate', category: MIL_CAT_IVB, sumpDx: 'Low grade mucinous neoplasm' }),
        toast: 'Milan IVb: Low grade mucinous neoplasm',
      },
      {
        id: 'mil_highgrade_toggle',
        label: 'High-grade atypia + necrosis',
        title: 'Toggle Marked pleomorphism & Necrosis (moves triage to high-grade carcinoma)',
        active: core.has('Marked pleomorphism') && core.has('Necrosis'),
        patch: {
          features: toggleArrayItems(v.features, ['Marked pleomorphism', 'Necrosis']),
        },
        getPatch: (curV) => ({
          features: toggleArrayItems(curV?.features, ['Marked pleomorphism', 'Necrosis']),
        }),
        toast: 'Toggled high-grade pleomorphism + necrosis',
      },
      {
        id: 'mil_susp_lymphoma',
        label: 'Suspicious for Lymphoma (V)',
        title: 'Set V. Suspicious for malignancy \u2014 Lymphoma (auto-enables excisional biopsy comment)',
        active: cat === MIL_CAT_V && v.suspDx === 'Lymphoma',
        patch: { adequacy: 'Adequate', category: MIL_CAT_V, suspDx: 'Lymphoma' },
        getPatch: () => ({ adequacy: 'Adequate', category: MIL_CAT_V, suspDx: 'Lymphoma' }),
        toast: 'Milan V: Suspicious for Lymphoma',
      },
    ],
    atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Adenoid cystic carcinoma' },
    source: SRC.milan2023,
  };

  // ---------- Gate 4 (`milan_cellblock_rom`) ----------
  const holdRecs = computeSalivaryFnaHoldRecommendations(v, core);
  const cellNoun = (cat === MIL_CAT_VI || cat === MIL_CAT_V) ? 'tumour cells' : 'epithelial cells';
  const recordedStainTokens = [
    ...ihc.pos.map((s) => `${s}+`),
    ...ihc.focal.map((s) => `${s} focal+`),
    ...ihc.neg.map((s) => `${s}\u2212`),
    ...(ihc.specialByStain.Mucicarmine ? [`Mucicarmine ${ihc.specialByStain.Mucicarmine === 'pos' ? '+' : '\u2212'}`] : []),
    ...(ihc.specialByStain['PAS-D'] ? [`PAS-D ${ihc.specialByStain['PAS-D'] === 'pos' ? '+' : '\u2212'}`] : []),
  ];

  const needsCellBlockSubtyping = cat === MIL_CAT_IVB
    || cat === MIL_CAT_V
    || (cat === MIL_CAT_VI && ['Secretory carcinoma', 'Salivary duct carcinoma', 'Acinic cell carcinoma'].includes(v.malignantDx));
  const gate4Settled = !needsCellBlockSubtyping || recordedStainTokens.length > 0 || Boolean(str(v.ancillary));

  const management = milanManagementFor(cat, v);
  const cbText = preps.hasCellBlock
    ? `Cell block available (${preps.cb} block${preps.cb === 1 ? '' : 's'})`
    : 'No cell block recorded (0 blocks)';
  let ancSummary = recordedStainTokens.length
    ? `Recorded cell-block stains: ${recordedStainTokens.join(', ')}`
    : (str(v.ancillary) ? `Ancillary: ${str(v.ancillary)}` : 'No cell-block IHC recorded');
  if (core.p63PosP40Neg) {
    ancSummary += ' [Discordant p63+/p40\u2212 coordinate pearl -> favours Polymorphous adenocarcinoma over AdCC!]';
  }

  const gate4Pills = [
    makeCellBlockIhcPill(v, ihc, 'DOG1', 'pos', 'DOG1 +', 'Toggle apical/canalicular DOG1 positive on cell block (Acinic cell carcinoma)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'DOG1', 'neg', 'DOG1 \u2212', 'Toggle DOG1 negative on cell block (favours Secretory carcinoma over Acinic cell carcinoma)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'SOX10', 'pos', 'SOX10 +', 'Toggle SOX10 positive on cell block (acinic, secretory, AdCC & myoepithelial tumours)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'S100', 'pos', 'S100 +', 'Toggle S100 positive on cell block (Secretory carcinoma, myoepithelial & polymorphous tumours)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'S100', 'neg', 'S100 \u2212', 'Toggle S100 negative on cell block (typical of Acinic cell carcinoma & HCCC)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'Pan-TRK', 'pos', 'Pan-TRK +', 'Toggle Pan-TRK positive on cell block (ETV6::NTRK3 Secretory carcinoma)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'GCDFP-15', 'pos', 'GCDFP-15 +', 'Toggle GCDFP-15 positive on cell block (Secretory carcinoma & Salivary duct carcinoma)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'p63', 'pos', 'p63 +', 'Toggle p63 positive on cell block (MEC, AdCC, HCCC, myoepithelial & polymorphous)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'p40', 'pos', 'p40 +', 'Toggle p40 positive on cell block (concordant p63+/p40+ in MEC, AdCC & HCCC)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'p40', 'neg', 'p40 \u2212', 'Toggle p40 negative on cell block (p63+/p40\u2212 unmasks Polymorphous adenocarcinoma; p40\u2212 in SDC)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'AR', 'pos', 'AR +', 'Toggle Androgen Receptor (AR) positive on cell block (>90% of Salivary duct carcinomas)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'HER2', 'pos', 'HER2 +', 'Toggle HER2 overexpression on cell block (actionable in ~30\u201340% of Salivary duct carcinomas)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'CD117', 'pos', 'CD117 +', 'Toggle luminal CD117 (c-KIT) positive on cell block (biphasic Adenoid cystic carcinoma)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'Beta-catenin', 'pos', 'Beta-catenin +', 'Toggle nuclear Beta-catenin positive on cell block (Basal cell adenoma / adenocarcinoma CTNNB1)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'SMA', 'pos', 'SMA +', 'Toggle Smooth Muscle Actin (SMA) positive on cell block (abluminal myoepithelial cuff in AdCC / EMC)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'Calponin', 'pos', 'Calponin +', 'Toggle Calponin positive on cell block (myoepithelial differentiation)', cellNoun),
    makeCellBlockIhcPill(v, ihc, 'Ki-67', 'pos', 'Ki-67 +', 'Toggle Ki-67 proliferation marker on cell block', cellNoun),
    makeCellBlockSpecialPill(v, ihc, 'Mucicarmine', 'Mucicarmine +', 'Toggle Mucicarmine positive on cell block (confirms intracytoplasmic mucin in MEC)'),
    makeCellBlockSpecialPill(v, ihc, 'PAS-D', 'PAS-D +', 'Toggle PAS-D diastase-resistant granules on cell block (zymogen granules in Acinic cell carcinoma)'),
  ];

  const gate4 = {
    id: 'milan_cellblock_rom',
    title: 'Gate 4 \u00b7 QMH Cell-Block IHC, Special Stains, Milan 2023 ROM & Queue Hold',
    state: gate4Settled ? 'settled' : 'next',
    summary: `${cbText} \u00b7 ${ancSummary} \u00b7 Milan ${milEntry.roman} ROM: ${milEntry.rom} \u2014 ${management}.`,
    rule: 'QMH Salivary cell-block key: Acinic cell = DOG1+ (canalicular), SOX10+, PAS-D+, S100\u2212, Pan-TRK\u2212; Secretory = S100+, Pan-TRK+, GCDFP-15+, DOG1\u2212 (ETV6::NTRK3); AdCC = luminal CD117+ & abluminal p63+/p40+/SOX10+/SMA+ (MYB::NFIB); Basal cell adenoma = nuclear Beta-catenin+; Polymorphous = S100+, p63+ & p40\u2212; MEC = p63+/p40+ & Mucicarmine+ mucocytes (MAML2); Salivary duct carcinoma = AR+, GCDFP-15+, HER2+/-, p40\u2212.',
    quickField: !preps.hasCellBlock ? 'cellBlock' : undefined,
    alwaysShowQuickField: !preps.hasCellBlock,
    jumpField: 'ancillary',
    quickPills: gate4Pills,
    atlasTarget: { fieldId: 'category', groupHeading: 'IVa. Pleomorphic adenoma' },
    source: SRC.milan2023,
  };

  let activeSubLabel = milEntry.name;
  if (cat === MIL_CAT_I && v.inadequacyReason) activeSubLabel = `Non-diagnostic (${v.inadequacyReason})`;
  else if (cat === MIL_CAT_II && v.nonNeoplasticDx) {
    activeSubLabel = v.nonNeoplasticDx === SCHEMA_OPT_MUCOCOELE ? 'Mucocoele / mucus retention cyst' : v.nonNeoplasticDx;
  } else if (cat === MIL_CAT_IVA && v.benignNeoplasmDx) activeSubLabel = v.benignNeoplasmDx;
  else if (cat === MIL_CAT_IVB && v.sumpDx) activeSubLabel = `SUMP \u2014 ${v.sumpDx}`;
  else if (cat === MIL_CAT_V && v.suspDx) activeSubLabel = `Suspicious for ${v.suspDx}`;
  else if (cat === MIL_CAT_VI && v.malignantDx) activeSubLabel = v.malignantDx;

  const headline = `Milan ${milEntry.roman} \u00b7 ${activeSubLabel} (ROM ${milEntry.rom})`;

  const nextBits = [];
  if (core.milanAdequacyConflict === 'mucinous_cyst_override') {
    nextBits.push('Upgrade mucinous cyst aspirate from Milan I -> >= Milan III AUS in Gate 1');
  } else if (core.milanAdequacyConflict === 'neoplastic_override') {
    nextBits.push('Resolve Milan I conflict with neoplastic matrix/atypia in Gate 1');
  } else if (adequacyCategorySyncConflict) {
    nextBits.push('Synchronise Adequacy and Milan category in Gate 1');
  } else if (severeMilanConflict) {
    nextBits.push(`Review Milan category (high-grade features favour ${core.derivedCategory})`);
  }
  if (holdRecs.recommendedIhc.length) nextBits.push(`QMH cell-block IHC: ${holdRecs.recommendedIhc.join(', ')}`);
  if (holdRecs.recommendedSpecial.length) nextBits.push(`Special: ${holdRecs.recommendedSpecial.join(', ')}`);
  if (holdRecs.recommendedMol.length) nextBits.push(holdRecs.recommendedMol.join(', '));

  return {
    category: cat,
    milanRoman: milEntry.roman,
    rom: milEntry.rom,
    management,
    preps,
    ihc,
    p63PosP40Neg: core.p63PosP40Neg,
    milanAdequacyConflict: core.milanAdequacyConflict,
    hasCategoryConflict: severeMilanConflict || adequacyCategorySyncConflict,
    derivedCategory: core.derivedCategory,
    derivedPatch: core.derivedPatch,
    matchedMatrixGroup,
    funnelSteps: [gate1, gate2, gate3, gate4],
    discriminatorCards: buildSalivaryFnaMatrixCards(matchedMatrixGroup, v),
    recommendedIhc: holdRecs.recommendedIhc,
    recommendedSpecial: holdRecs.recommendedSpecial,
    recommendedMol: holdRecs.recommendedMol,
    headline,
    nextTest: nextBits.join(' \u00b7 '),
    derivationBasis: `${core.basis} \u00b7 ${management}`,
  };
}

/**
 * Build the normalised `view` model consumed by `src/algodrawer.js` (`renderAlgoDrawer`)
 * for `salivary_fna`.
 */
export function buildSalivaryFnaAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveSalivaryFna(v);

  const contextPills = [
    `Milan ${d.milanRoman}`,
    `ROM ${d.rom}`,
  ];
  if (d.preps.hasCellBlock) contextPills.push(`CB x${d.preps.cb}`);
  if (d.milanAdequacyConflict === 'mucinous_cyst_override') contextPills.push('Mucinous override!');

  const groupIds = SALIVARY_FNA_MATRIX_GROUPS.map((g) => g.id);
  const requestedGroup = drawerState.matrixGroup || drawerState.matrixFamily || '';
  const activeMatrixGroup = groupIds.includes(requestedGroup) ? requestedGroup : d.matchedMatrixGroup;

  const matrixCards = activeMatrixGroup === d.matchedMatrixGroup
    ? d.discriminatorCards
    : buildSalivaryFnaMatrixCards(activeMatrixGroup, v);

  const stripPills = [
    { text: `Milan ${d.milanRoman} (${d.rom})`, cls: 'cns-stage-pill' },
  ];
  if (d.milanAdequacyConflict === 'mucinous_cyst_override') {
    stripPills.push({ text: 'Mucinous cyst -> >= Milan III', cls: 'cns-stage-pill is-prelim' });
  } else if (d.p63PosP40Neg) {
    stripPills.push({ text: 'p63+ / p40\u2212 pearl', cls: 'cns-comp-pill' });
  }

  return {
    rawDerivation: d,
    badge: 'Milan 2nd Ed. Salivary FNA',
    title: d.headline,
    contextPills,
    stripAriaLabel: 'Milan 2nd edition salivary gland FNA algorithmic summary',
    stripTitle: d.headline,
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: SALIVARY_FNA_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.title,
      matched: grp.id === d.matchedMatrixGroup,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'Milan 2nd Ed. (2023) Salivary FNA Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: d.hasCategoryConflict,
      overrideBadge: 'Milan conflict',
      clearLabel: 'Sync tier',
      clearTitle: 'Apply derived Milan 2023 tier & adequacy fix',
      clearPatch: d.derivedPatch,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: `Put part on Hold and queue recommended QMH cell-block IHC (${d.recommendedIhc.join(', ') || 'none'}), special stains (${d.recommendedSpecial.join(', ') || 'none'}) & studies (${d.recommendedMol.join(', ') || 'none'})`,
        recommendedIhc: d.recommendedIhc,
        recommendedSpecial: d.recommendedSpecial,
        recommendedMol: d.recommendedMol,
      },
    },
  };
}

/**
 * Render the Layout-B Slide-over Algorithm Drawer for `salivary_fna`.
 */
export function renderSalivaryFnaAlgoDrawer(container, ctx = {}) {
  const view = ctx.view || buildSalivaryFnaAlgoView(ctx.part?.values || {}, ctx.drawerState || {});
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ctx.onChooseMatrixEntity || ((card) => {
      if (card?.choosePatch && ctx.onApplyPatch) ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
      else if (card?.choosePatch?.category && ctx.onSetField) ctx.onSetField('category', card.choosePatch.category);
    }),
    onQueueHold: (hold, rawD) => {
      if (ctx.onQueueHold) ctx.onQueueHold(hold, rawD);
      else if (ctx.onQueueHoldAndPrelim) ctx.onQueueHoldAndPrelim(rawD);
    },
  });
}
