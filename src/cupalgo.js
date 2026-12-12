/**
 * Metastatic / Unknown Primary (CUP) Coordinate & Lineage Algorithmic Workstation (`src/cupalgo.js`).
 *
 * Pure zero-DOM British-English ES module powering the Layout-B Slide-over Diagnostic Algorithm
 * Drawer (`src/algodrawer.js`) and top algorithmic summary strip across three templates:
 *   1. `liver_lesion_biopsy` (`Liver biopsy (mass lesion)`)
 *   2. `peritoneal_nodule`   (`Peritoneal nodule biopsy`)
 *   3. `lymph_node`          (`Lymph node excision`)
 *
 * Clinical grounding (never printed in released report prose):
 *   - CUP coordinate & organ transcription-factor panels: RCPath G167 (Cancer of Unknown Primary, 2024) & Bellizzi
 *   - Targeted liver mass biopsy: RCPath G050 section 10 (2022), WHO Digestive 5e & 6e (2026 HCA subtypes & iCCA)
 *   - Peritoneal & serosal biopsy: IMIG 2024 mesothelioma guideline, ICCR mesothelioma 3e, PSOGI 2016 PMP consensus
 *   - Sentinel & regional lymph node biopsy: CAP Breast 4.11 (AJCC 8e), Melanoma AJCC 8e, Vulva CAP 5.1 (AJCC 9e)
 */

import {
  parseIhc,
  stainName,
  HEPATOCELLULAR,
  METASTATIC as LIVER_METASTATIC,
  entityDx as liverEntityDx,
} from '../generators/liver_lesion_biopsy.js';
import {
  NEM,
  RMH,
  LOOSE_BODY,
  ENDOMETRIOSIS,
  ENDOSALPINGIOSIS,
  FAT_NECROSIS,
  FIBROSIS,
  GRANULOMA,
  SPLENOSIS,
  DECIDUOSIS,
  WDPMT,
  ATYPICAL_MESO,
  METASTATIC as PERITONEAL_METASTATIC,
  PSOGI,
  MESOTHELIOMA,
  PSOGI_ACELLULAR,
  PSOGI_LOW,
  PSOGI_HIGH,
  PSOGI_SIGNET,
  BENIGN as PERITONEAL_BENIGN,
  MESOTHELIAL as PERITONEAL_MESOTHELIAL,
  MARKERS as PERITONEAL_MARKERS,
  ihcResults as peritonealIhcResults,
  entityDx as peritonealEntityDx,
} from '../generators/peritoneal_nodule.js';
import {
  depositMm,
  metCategory,
  vulvaCategory,
  treatmentEffect,
  TREATMENT,
  totalNodes,
  involvedNodes,
  positiveNodes,
  countPhrase,
  isMetastatic as isLnMetastatic,
  isNegative as isLnNegative,
  isGranulomatous as isLnGranulomatous,
  isLymphoma as isLnLymphoma,
  isItc as isLnItc,
} from '../generators/lymphnode.js';
import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export { resolveAtlasTarget };

export const CUP_TEMPLATE_IDS = Object.freeze([
  'liver_lesion_biopsy',
  'peritoneal_nodule',
  'lymph_node',
]);

export function cupAlgoSupported(schemaOrId) {
  const id = typeof schemaOrId === 'string' ? schemaOrId : schemaOrId?.id;
  return CUP_TEMPLATE_IDS.includes(id);
}

const num = (v) => {
  const n = parseFloat(String(v ?? '').trim());
  return Number.isFinite(n) ? n : null;
};

const stripDot = (s) => String(s || '').trim().replace(/[.;:\s]+$/, '');
const listJoin = (items) => {
  const a = (items || []).filter(Boolean);
  if (a.length <= 1) return a[0] || '';
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};

function makeQuickPill({ id, label, title, active = false, toast = '', buildPatch, values = {} }) {
  const patch = buildPatch(values);
  return {
    id: id || label,
    label,
    title: title || label,
    active: Boolean(active),
    toast,
    patch,
    getPatch: (curValues) => buildPatch(curValues || values),
  };
}

// ---------- Canonical Stain Resolution & QMH In-House Grounding ----------

/**
 * Exact QMH `displayName`s from `src/ihcinventory.js` (`HOSPITAL_IHC_INVENTORY`).
 * Every stain surfaced in `recommendedIhc` is filtered against this set.
 */
export const QMH_CUP_DISPLAY_STAINS = Object.freeze(new Set([
  'AE1/AE3',
  'MNF116',
  'CAM 5.2',
  'CK7',
  'CK19',
  'CK20',
  'CK5/6',
  '34betaE12',
  'HepPar-1',
  'Arginase-1',
  'Glypican-3',
  'HSP70',
  'Glutamine synthetase',
  'Beta-catenin',
  'AFP',
  'pCEA',
  'mCEA',
  'CD10',
  'CD68',
  'Ber-EP4',
  'Calretinin',
  'HBME-1',
  'Claudin 18',
  'TTF-1',
  'Napsin A',
  'GATA3',
  'ER',
  'PR',
  'GCDFP-15',
  'CDX2',
  'SATB2',
  'PAX8',
  'WT1',
  'p53',
  'p16',
  'NKX3.1',
  'PSA',
  'PSAP',
  'CA-IX',
  'AMACR',
  'SALL4',
  'OCT3/4',
  'PLAP',
  'CD30',
  'SF1',
  'Inhibin',
  'Thyroglobulin',
  'Calcitonin',
  'p40',
  'p63',
  'SOX10',
  'S100',
  'Melan-A',
  'HMB45',
  'PRAME',
  'Synaptophysin',
  'Chromogranin A',
  'SSTR2A',
  'CD56',
  'Ki-67',
  'CD117',
  'DOG1',
  'SDHB',
  'ERG',
  'CD31',
  'CD34',
  'FLI-1',
  'Cathepsin K',
  'SMA',
  'Desmin',
  'STAT6',
  'ALK',
  'INI1',
  'SMARCA4',
  'CD45',
  'CD20',
  'CD3',
  'PAX5',
  'CD79a',
  'MPO',
  'CD43',
  'Lysozyme',
  'IgG4',
  'IgG',
  'HBsAg',
]));

const RAW_KEY = (s) => String(s || '')
  .replace(/^pancytokeratin\s+/i, '')
  .replace(/\u03b2/gi, 'beta')
  .toLowerCase()
  .replace(/[\s_\-–./()*]+/g, '');

const CANONICAL_MARKER_TABLE = Object.freeze({
  ae1ae3: 'AE1/AE3',
  ae: 'AE1/AE3',
  panck: 'AE1/AE3',
  pancytokeratin: 'AE1/AE3',
  mnf116: 'MNF116',
  cam52: 'CAM 5.2',
  ck818: 'CK8/18',
  ck7: 'CK7',
  k7: 'CK7',
  cytokeratin7: 'CK7',
  ck19: 'CK19',
  k19: 'CK19',
  ck20: 'CK20',
  k20: 'CK20',
  cytokeratin20: 'CK20',
  ck56: 'CK5/6',
  '34betae12': '34betaE12',
  k903: '34betaE12',
  heppar1: 'HepPar-1',
  heppar: 'HepPar-1',
  hepa: 'HepPar-1',
  arginase1: 'Arginase-1',
  arginase: 'Arginase-1',
  arg1: 'Arginase-1',
  glypican3: 'Glypican-3',
  glypican: 'Glypican-3',
  gpc3: 'Glypican-3',
  gly3: 'Glypican-3',
  hsp70: 'HSP70',
  glutaminesynthetase: 'Glutamine synthetase',
  gs: 'Glutamine synthetase',
  betacatenin: 'Beta-catenin',
  bcatenin: 'Beta-catenin',
  afp: 'AFP',
  pcea: 'pCEA',
  mcea: 'mCEA',
  cea: 'mCEA',
  cd10: 'CD10',
  cd68: 'CD68',
  berep4: 'Ber-EP4',
  moc31: 'MOC31',
  claudin4: 'Claudin-4',
  cldn4: 'Claudin-4',
  claudin18: 'Claudin 18',
  claudin182: 'Claudin 18',
  calretinin: 'Calretinin',
  calre: 'Calretinin',
  d240: 'D2-40',
  podoplanin: 'D2-40',
  hbme1: 'HBME-1',
  bap1: 'BAP1',
  mtap: 'MTAP',
  ttf1: 'TTF-1',
  ttf: 'TTF-1',
  napsina: 'Napsin A',
  napsin: 'Napsin A',
  gata3: 'GATA3',
  er: 'ER',
  oestrogenreceptor: 'ER',
  estrogenreceptor: 'ER',
  pr: 'PR',
  gcdfp15: 'GCDFP-15',
  gcdfp: 'GCDFP-15',
  brst2: 'GCDFP-15',
  cdx2: 'CDX2',
  satb2: 'SATB2',
  pax8: 'PAX8',
  pax2: 'PAX2',
  wt1: 'WT1',
  p53: 'p53',
  p16: 'p16',
  nkx31: 'NKX3.1',
  psa: 'PSA',
  psap: 'PSAP',
  caix: 'CA-IX',
  ca9: 'CA-IX',
  amacr: 'AMACR',
  p504s: 'AMACR',
  sall4: 'SALL4',
  oct34: 'OCT3/4',
  oct4: 'OCT3/4',
  plap: 'PLAP',
  cd30: 'CD30',
  sf1: 'SF1',
  inhibin: 'Inhibin',
  inh: 'Inhibin',
  thyroglobulin: 'Thyroglobulin',
  tg: 'Thyroglobulin',
  thy: 'Thyroglobulin',
  calcitonin: 'Calcitonin',
  cal: 'Calcitonin',
  p40: 'p40',
  p63: 'p63',
  sox10: 'SOX10',
  s100: 'S100',
  melana: 'Melan-A',
  mart1: 'Melan-A',
  hmb45: 'HMB45',
  prame: 'PRAME',
  synaptophysin: 'Synaptophysin',
  syn: 'Synaptophysin',
  chromogranina: 'Chromogranin A',
  chromogranin: 'Chromogranin A',
  cga: 'Chromogranin A',
  cg: 'Chromogranin A',
  insm1: 'INSM1',
  sstr2a: 'SSTR2A',
  sstr2: 'SSTR2A',
  cd56: 'CD56',
  ki67: 'Ki-67',
  mib1: 'Ki-67',
  cd117: 'CD117',
  ckit: 'CD117',
  kit: 'CD117',
  dog1: 'DOG1',
  sdhb: 'SDHB',
  erg: 'ERG',
  cd31: 'CD31',
  cd34: 'CD34',
  fli1: 'FLI-1',
  camta1: 'CAMTA1',
  tfe3: 'TFE3',
  cathepsink: 'Cathepsin K',
  sma: 'SMA',
  actin: 'SMA',
  desmin: 'Desmin',
  stat6: 'STAT6',
  alk: 'ALK',
  alk1: 'ALK',
  ros1: 'ROS1',
  lfabp: 'LFABP',
  saa: 'SAA',
  crp: 'CRP',
  ass1: 'ASS1',
  ptgds: 'PTGDS',
  s100p: 'S100P',
  muc5ac: 'MUC5AC',
  muc6: 'MUC6',
  ini1: 'INI1',
  smarcb1: 'INI1',
  smarca4: 'SMARCA4',
  cd45: 'CD45',
  lca: 'CD45',
  cd20: 'CD20',
  cd3: 'CD3',
  pax5: 'PAX5',
  cd79a: 'CD79a',
  mpo: 'MPO',
  cd43: 'CD43',
  lysozyme: 'Lysozyme',
  igg4: 'IgG4',
  igg: 'IgG',
  hbsag: 'HBsAg',
});

export function canonMarker(raw) {
  const clean = stripDot(String(raw || '').replace(/\s*\([^()]*\)\s*$/, ''));
  if (!clean) return '';
  const k = RAW_KEY(clean);
  return CANONICAL_MARKER_TABLE[k] || clean;
}

function normalizeMarkerState(val) {
  if (val === true) return 'pos';
  if (val === false) return 'neg';
  if (val === null || val === undefined) return null;
  const s = String(val).trim().toLowerCase();
  if (!s || s === 'not performed' || s === 'not done' || s === 'pending' || s === 'remove' || s === 'clear') {
    return null;
  }
  if (/^aberrant|mutant|overexpression|\bnull\b/.test(s)) return 'aberrant';
  if (/^wild[-\s]?type/.test(s)) return 'wildtype';
  if (/^(?:lost|loss)$/.test(s)) return 'lost';
  if (/^(?:retained|intact)$/.test(s)) return 'retained';
  if (/^(?:focal(?:ly)?|patchy|\+\/-|\u00b1)/.test(s)) return 'focal';
  if (/^(?:weak(?:ly)?|\(\+\))/.test(s)) return 'weak';
  if (/^(?:\+{1,3}|\+ve|pos|positive)$/.test(s)) return 'pos';
  if (/^(?:-|−|–|-ve|neg|negative)$/.test(s)) return 'neg';
  return null;
}

/**
 * Normalise any IHC input (plain object `{ CK7: 'pos', CK20: '-' }`, `Map`, `parseIhc` output,
 * `peritoneal_nodule` `ihcResults` object, or raw comma-separated string) into a canonical map.
 */
export function normalizeIhcMap(ihcInput) {
  const out = {};
  if (!ihcInput) return out;

  if (typeof ihcInput === 'string') {
    const parsed = parseIhc(ihcInput);
    for (const r of parsed.results) {
      const c = canonMarker(r.name);
      if (c) out[c] = r.result;
    }
    return out;
  }

  if (ihcInput instanceof Map) {
    for (const [k, v] of ihcInput.entries()) {
      const c = canonMarker(k);
      const st = normalizeMarkerState(v);
      if (c && st) out[c] = st;
    }
    return out;
  }

  if (Array.isArray(ihcInput)) {
    for (const item of ihcInput) {
      if (item && typeof item === 'object' && item.name) {
        const c = canonMarker(item.name);
        const st = normalizeMarkerState(item.result || item.status || item.state);
        if (c && st) out[c] = st;
      }
    }
    return out;
  }

  if (typeof ihcInput === 'object') {
    if (Array.isArray(ihcInput.results)) {
      for (const r of ihcInput.results) {
        const c = canonMarker(r.name);
        const st = normalizeMarkerState(r.result);
        if (c && st) out[c] = st;
      }
      return out;
    }
    if (Array.isArray(ihcInput.pos) || Array.isArray(ihcInput.neg)) {
      for (const bucket of ['pos', 'focal', 'weak', 'neg', 'retained', 'lost']) {
        for (const name of ihcInput[bucket] || []) {
          const c = canonMarker(name);
          if (c && !Object.prototype.hasOwnProperty.call(out, c)) out[c] = bucket;
        }
      }
      return out;
    }
    for (const [k, v] of Object.entries(ihcInput)) {
      const c = canonMarker(k);
      const st = normalizeMarkerState(v);
      if (c && st) out[c] = st;
    }
  }
  return out;
}

// ---------- Shared CUP Coordinate & Organ Lineage Engine ----------

export const CK7_CK20_QUADRANTS = Object.freeze([
  Object.freeze({
    id: 'CK7+/CK20\u2212',
    label: 'CK7+ / CK20\u2212',
    ck7: 'pos',
    ck20: 'neg',
    typicalPrimaries: Object.freeze([
      'Lung (adenocarcinoma)',
      'Breast',
      'Tubo-ovarian / M\u00fcllerian',
      'Endometrial',
      'Pancreatobiliary / Upper GI',
      'Thyroid',
      'Mesothelioma',
    ]),
    firstLinePanel: Object.freeze(['TTF-1', 'GATA3', 'PAX8', 'WT1', 'ER', 'CDX2']),
  }),
  Object.freeze({
    id: 'CK7\u2212/CK20+',
    label: 'CK7\u2212 / CK20+',
    ck7: 'neg',
    ck20: 'pos',
    typicalPrimaries: Object.freeze([
      'Colorectal / Appendiceal',
    ]),
    firstLinePanel: Object.freeze(['CDX2', 'SATB2']),
  }),
  Object.freeze({
    id: 'CK7+/CK20+',
    label: 'CK7+ / CK20+',
    ck7: 'pos',
    ck20: 'pos',
    typicalPrimaries: Object.freeze([
      'Pancreatobiliary / Upper GI',
      'Urothelial',
      'Tubo-ovarian / M\u00fcllerian',
    ]),
    firstLinePanel: Object.freeze(['CDX2', 'SATB2', 'GATA3', 'p63', 'PAX8']),
  }),
  Object.freeze({
    id: 'CK7\u2212/CK20\u2212',
    label: 'CK7\u2212 / CK20\u2212',
    ck7: 'neg',
    ck20: 'neg',
    typicalPrimaries: Object.freeze([
      'Hepatocellular',
      'Prostatic',
      'Renal cell',
      'Squamous cell',
      'Neuroendocrine (NET / NEC)',
      'Adrenocortical',
      'Germ cell',
      'Melanoma',
      'GIST',
    ]),
    firstLinePanel: Object.freeze(['HepPar-1', 'Arginase-1', 'NKX3.1', 'PAX8', 'p40', 'Synaptophysin', 'SOX10']),
  }),
]);

export const CUP_CANDIDATE_SITES = Object.freeze([
  'Colorectal / Appendiceal',
  'Lung (adenocarcinoma)',
  'Breast',
  'Tubo-ovarian / M\u00fcllerian',
  'Endometrial',
  'Pancreatobiliary / Upper GI',
  'Urothelial',
  'Prostatic',
  'Renal cell',
  'Hepatocellular',
  'Thyroid',
  'Adrenocortical',
  'Germ cell',
  'Squamous cell',
  'Neuroendocrine (NET / NEC)',
  'Melanoma',
  'GIST',
  'Mesothelioma',
]);

/**
 * Derive the `CK7 x CK20` coordinate quadrant, ranked candidate primary sites / lineages,
 * and QMH-grounded second-line confirmatory `recommendedIhc` from any recorded IHC map.
 */
export function deriveCupCoordinate(ihcInput = {}) {
  const m = normalizeIhcMap(ihcInput);
  const stateOf = (name) => m[canonMarker(name)] || null;
  const isPos = (...names) => names.some((n) => ['pos', 'focal', 'weak'].includes(stateOf(n)));
  const isNeg = (...names) => names.some((n) => stateOf(n) === 'neg');
  const isLost = (...names) => names.some((n) => stateOf(n) === 'lost');
  const isAberrant = (name) => stateOf(name) === 'aberrant';
  const isRecorded = (name) => stateOf(name) !== null;

  const ck7 = isPos('CK7') ? 'pos' : (isNeg('CK7') ? 'neg' : null);
  const ck20 = isPos('CK20') ? 'pos' : (isNeg('CK20') ? 'neg' : null);

  let quadrant = 'CK7/CK20 pending';
  if (ck7 === 'pos' && ck20 === 'neg') quadrant = 'CK7+/CK20\u2212';
  else if (ck7 === 'neg' && ck20 === 'pos') quadrant = 'CK7\u2212/CK20+';
  else if (ck7 === 'pos' && ck20 === 'pos') quadrant = 'CK7+/CK20+';
  else if (ck7 === 'neg' && ck20 === 'neg') quadrant = 'CK7\u2212/CK20\u2212';

  const quadrantInfo = CK7_CK20_QUADRANTS.find((q) => q.id === quadrant) || null;

  const evalSite = ({ site, rules, confirmatoryIhc, liverMap, peritonealMap, lymphNodeTumourType }) => {
    let score = 0;
    const supporting = [];
    const conflicting = [];
    for (const r of rules) {
      if (r.when) {
        score += r.pts;
        if (r.pts > 0) supporting.push(r.label);
        else if (r.pts < 0) conflicting.push(r.label);
      }
    }
    return {
      site,
      score,
      supporting,
      conflicting,
      confirmatoryIhc,
      liverMap,
      peritonealMap,
      lymphNodeTumourType,
    };
  };

  const panCkNeg = isNeg('AE1/AE3', 'MNF116', 'CAM 5.2') && !isPos('AE1/AE3', 'MNF116', 'CAM 5.2', 'CK7', 'CK20');
  const panCkPos = isPos('AE1/AE3', 'MNF116', 'CAM 5.2', 'CK7', 'CK20', 'Ber-EP4', 'MOC31', 'Claudin-4');
  const mesoEpiPos = isPos('Ber-EP4', 'MOC31', 'Claudin-4');
  const mesoEpiNegCount = ['Ber-EP4', 'MOC31', 'Claudin-4'].filter((x) => isNeg(x)).length;
  const nePosCount = ['Synaptophysin', 'Chromogranin A', 'INSM1', 'SSTR2A'].filter((x) => isPos(x)).length;

  const candidates = [
    evalSite({
      site: 'Colorectal / Appendiceal',
      confirmatoryIhc: ['CDX2', 'SATB2', 'CK20', 'CK7'],
      liverMap: { dx: 'Metastatic adenocarcinoma', primarySite: 'Colorectal' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Colorectal' },
      lymphNodeTumourType: 'adenocarcinoma, in keeping with a colorectal primary',
      rules: [
        { when: quadrant === 'CK7\u2212/CK20+', pts: 4, label: 'CK7\u2212/CK20+' },
        { when: ck20 === 'pos' && ck7 === null, pts: 2, label: 'CK20+' },
        { when: ck7 === 'pos', pts: -2, label: 'CK7+' },
        { when: isPos('SATB2'), pts: 5, label: 'SATB2+' },
        { when: isPos('CDX2'), pts: 4, label: 'CDX2+' },
        { when: isNeg('CDX2') && isNeg('SATB2'), pts: -4, label: 'CDX2\u2212/SATB2\u2212' },
        { when: isPos('TTF-1', 'PAX8', 'GATA3', 'NKX3.1', 'SOX10'), pts: -5, label: 'Non-GI TF+' },
      ],
    }),
    evalSite({
      site: 'Lung (adenocarcinoma)',
      confirmatoryIhc: ['TTF-1', 'Napsin A', 'PAX8', 'Thyroglobulin'],
      liverMap: { dx: 'Metastatic adenocarcinoma', primarySite: 'Lung' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Lung' },
      lymphNodeTumourType: 'adenocarcinoma, in keeping with a lung primary',
      rules: [
        { when: quadrant === 'CK7+/CK20\u2212', pts: 3, label: 'CK7+/CK20\u2212' },
        { when: ck7 === 'pos' && ck20 === null, pts: 1, label: 'CK7+' },
        { when: isPos('TTF-1'), pts: 5, label: 'TTF-1+' },
        { when: isPos('Napsin A'), pts: 5, label: 'Napsin A+' },
        { when: isNeg('TTF-1') && isNeg('Napsin A'), pts: -4, label: 'TTF-1\u2212/Napsin A\u2212' },
        { when: isPos('Thyroglobulin', 'Calcitonin'), pts: -6, label: 'Thyroid marker+' },
        { when: isPos('PAX8'), pts: -5, label: 'PAX8+ (favours thyroid)' },
        { when: isPos('p40'), pts: -4, label: 'p40+ (favours squamous)' },
        { when: isPos('GATA3', 'CDX2', 'SATB2', 'NKX3.1', 'SOX10'), pts: -4, label: 'Competing lineage TF+' },
      ],
    }),
    evalSite({
      site: 'Breast',
      confirmatoryIhc: ['GATA3', 'ER', 'PR', 'GCDFP-15'],
      liverMap: { dx: 'Metastatic adenocarcinoma', primarySite: 'Breast' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Breast' },
      lymphNodeTumourType: 'carcinoma, in keeping with a breast primary',
      rules: [
        { when: quadrant === 'CK7+/CK20\u2212', pts: 3, label: 'CK7+/CK20\u2212' },
        { when: ck7 === 'pos' && ck20 === null, pts: 1, label: 'CK7+' },
        { when: ck20 === 'pos', pts: -2, label: 'CK20+' },
        { when: isPos('GATA3'), pts: 5, label: 'GATA3+' },
        { when: isPos('GCDFP-15'), pts: 5, label: 'GCDFP-15+' },
        { when: isPos('ER'), pts: 3, label: 'ER+' },
        { when: isPos('PR'), pts: 2, label: 'PR+' },
        { when: isNeg('GATA3') && isNeg('ER') && isNeg('GCDFP-15'), pts: -4, label: 'GATA3\u2212/ER\u2212/GCDFP-15\u2212' },
        { when: isPos('PAX8'), pts: -5, label: 'PAX8+ (favours M\u00fcllerian)' },
        { when: isPos('p40') && isPos('p63') && isNeg('ER'), pts: -4, label: 'p40+/p63+/ER\u2212 (favours urothelial)' },
        { when: isPos('TTF-1', 'CDX2', 'SATB2', 'NKX3.1'), pts: -5, label: 'Competing TF+' },
        { when: isPos('Melan-A', 'HMB45'), pts: -5, label: 'Melanocytic marker+' },
      ],
    }),
    evalSite({
      site: 'Tubo-ovarian / M\u00fcllerian',
      confirmatoryIhc: ['PAX8', 'WT1', 'ER', 'p53'],
      liverMap: { dx: 'Metastatic adenocarcinoma', primarySite: 'Ovarian' },
      peritonealMap: {
        dx: PERITONEAL_METASTATIC,
        carcinomaType: stateOf('p53') === 'wildtype' ? 'Low-grade serous carcinoma' : 'High-grade serous carcinoma',
        primarySite: 'Tubo-ovarian',
      },
      lymphNodeTumourType: 'serous carcinoma, in keeping with a tubo-ovarian (M\u00fcllerian) primary',
      rules: [
        { when: quadrant === 'CK7+/CK20\u2212', pts: 3, label: 'CK7+/CK20\u2212' },
        { when: quadrant === 'CK7+/CK20+', pts: 1, label: 'CK7+/CK20+ (mucinous subset)' },
        { when: isPos('PAX8'), pts: 5, label: 'PAX8+' },
        { when: isPos('WT1'), pts: 5, label: 'WT1+' },
        { when: isAberrant('p53'), pts: 3, label: 'p53 aberrant' },
        { when: isPos('ER'), pts: 2, label: 'ER+' },
        { when: mesoEpiPos, pts: 2, label: 'Ber-EP4/MOC31/Claudin-4+' },
        { when: isNeg('PAX8'), pts: -4, label: 'PAX8\u2212' },
        { when: isNeg('WT1') && isPos('PAX8') && isPos('ER'), pts: -2, label: 'WT1\u2212 (favours endometrial)' },
        { when: (isPos('Calretinin') && isPos('D2-40') && !mesoEpiPos) || isLost('BAP1', 'MTAP'), pts: -6, label: 'Mesothelial profile' },
        { when: isPos('TTF-1', 'Thyroglobulin', 'CA-IX', 'GATA3', 'SATB2', 'NKX3.1'), pts: -4, label: 'Competing TF+' },
      ],
    }),
    evalSite({
      site: 'Endometrial',
      confirmatoryIhc: ['PAX8', 'ER', 'PR', 'WT1', 'p53'],
      liverMap: { dx: 'Metastatic adenocarcinoma', primarySite: 'Endometrial' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Endometrial' },
      lymphNodeTumourType: 'adenocarcinoma, in keeping with an endometrial primary',
      rules: [
        { when: quadrant === 'CK7+/CK20\u2212', pts: 3, label: 'CK7+/CK20\u2212' },
        { when: isPos('PAX8'), pts: 5, label: 'PAX8+' },
        { when: isPos('ER'), pts: 3, label: 'ER+' },
        { when: isPos('PR'), pts: 2, label: 'PR+' },
        { when: isPos('PAX8') && isNeg('WT1'), pts: 4, label: 'WT1\u2212 with PAX8+' },
        { when: isPos('WT1'), pts: -3, label: 'WT1+ (favours tubo-ovarian serous)' },
        { when: isNeg('PAX8'), pts: -4, label: 'PAX8\u2212' },
        { when: isPos('TTF-1', 'Thyroglobulin', 'CA-IX', 'GATA3', 'CDX2', 'SATB2', 'NKX3.1'), pts: -4, label: 'Competing TF+' },
      ],
    }),
    evalSite({
      site: 'Pancreatobiliary / Upper GI',
      confirmatoryIhc: ['CK7', 'CK20', 'CDX2', 'SATB2', 'Claudin 18'],
      liverMap: { dx: 'Metastatic adenocarcinoma', primarySite: 'Pancreatobiliary' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Pancreatobiliary' },
      lymphNodeTumourType: 'adenocarcinoma, in keeping with a pancreatobiliary or upper gastrointestinal primary',
      rules: [
        { when: quadrant === 'CK7+/CK20+', pts: 4, label: 'CK7+/CK20+' },
        { when: quadrant === 'CK7+/CK20\u2212', pts: 3, label: 'CK7+/CK20\u2212' },
        { when: isPos('CK19'), pts: 2, label: 'CK19+' },
        { when: isPos('Claudin 18'), pts: 4, label: 'Claudin 18+' },
        { when: isPos('MUC5AC', 'S100P'), pts: 3, label: 'MUC5AC/S100P+' },
        { when: isPos('CDX2') && ck7 === 'pos' && !isPos('SATB2'), pts: 2, label: 'CK7+/CDX2+ (SATB2\u2212)' },
        { when: ck7 === 'pos' && isNeg('SATB2'), pts: 2, label: 'SATB2\u2212' },
        { when: ck7 === 'pos' && isNeg('TTF-1') && isNeg('GATA3') && isNeg('PAX8'), pts: 3, label: 'TTF-1\u2212/GATA3\u2212/PAX8\u2212' },
        { when: ck7 === 'neg' && isPos('SATB2'), pts: -5, label: 'CK7\u2212/SATB2+ (colorectal)' },
        { when: isPos('TTF-1', 'PAX8', 'NKX3.1', 'HepPar-1', 'Arginase-1', 'SOX10'), pts: -5, label: 'Competing TF+' },
        { when: isPos('GATA3'), pts: -4, label: 'GATA3+ (breast/urothelial)' },
      ],
    }),
    evalSite({
      site: 'Urothelial',
      confirmatoryIhc: ['GATA3', 'p63', 'p40', 'CK7', 'CK20'],
      liverMap: { dx: 'Metastatic carcinoma (specify type)', carcinomaType: 'urothelial carcinoma', primarySite: 'Urothelial' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Other (specify)', carcinomaOther: 'urothelial carcinoma', primarySite: 'Urothelial' },
      lymphNodeTumourType: 'urothelial carcinoma, in keeping with a urothelial primary',
      rules: [
        { when: quadrant === 'CK7+/CK20+', pts: 5, label: 'CK7+/CK20+' },
        { when: quadrant === 'CK7+/CK20\u2212', pts: 2, label: 'CK7+/CK20\u2212' },
        { when: isPos('GATA3'), pts: 5, label: 'GATA3+' },
        { when: isPos('p63', 'p40'), pts: 4, label: 'p63/p40+' },
        { when: isPos('34betaE12', 'CK5/6'), pts: 2, label: 'HMWCK/CK5/6+' },
        { when: isPos('ER', 'PR', 'GCDFP-15'), pts: -5, label: 'ER/PR/GCDFP-15+ (breast)' },
        { when: isNeg('GATA3') && isNeg('p63') && isNeg('p40'), pts: -4, label: 'GATA3\u2212/p63\u2212/p40\u2212' },
        { when: isPos('TTF-1', 'PAX8', 'SATB2', 'NKX3.1'), pts: -5, label: 'Competing TF+' },
      ],
    }),
    evalSite({
      site: 'Prostatic',
      confirmatoryIhc: ['NKX3.1', 'PSA', 'AMACR'],
      liverMap: { dx: 'Metastatic adenocarcinoma', primarySite: 'Prostatic' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Other (specify)', primaryOther: 'prostatic' },
      lymphNodeTumourType: 'adenocarcinoma, in keeping with a prostatic primary',
      rules: [
        { when: quadrant === 'CK7\u2212/CK20\u2212', pts: 3, label: 'CK7\u2212/CK20\u2212' },
        { when: isPos('NKX3.1'), pts: 7, label: 'NKX3.1+' },
        { when: isPos('PSA', 'PSAP'), pts: 6, label: 'PSA/PSAP+' },
        { when: isPos('AMACR'), pts: 2, label: 'AMACR+' },
        { when: isNeg('NKX3.1') && isNeg('PSA'), pts: -5, label: 'NKX3.1\u2212/PSA\u2212' },
        { when: isPos('GATA3', 'p63', 'p40', 'TTF-1', 'PAX8', 'SATB2', 'SOX10'), pts: -5, label: 'Competing TF+' },
      ],
    }),
    evalSite({
      site: 'Renal cell',
      confirmatoryIhc: ['PAX8', 'CA-IX', 'AMACR', 'CD10'],
      liverMap: { dx: 'Metastatic carcinoma (specify type)', carcinomaType: 'renal cell carcinoma', primarySite: 'Renal' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Other (specify)', carcinomaOther: 'renal cell carcinoma', primarySite: 'Renal' },
      lymphNodeTumourType: 'renal cell carcinoma, in keeping with a renal primary',
      rules: [
        { when: quadrant === 'CK7\u2212/CK20\u2212', pts: 3, label: 'CK7\u2212/CK20\u2212' },
        { when: quadrant === 'CK7+/CK20\u2212' && isPos('PAX8') && isPos('AMACR'), pts: 2, label: 'CK7+/AMACR+ (papillary RCC)' },
        { when: isPos('PAX8'), pts: 5, label: 'PAX8+' },
        { when: isPos('CA-IX'), pts: 5, label: 'CA-IX+' },
        { when: isPos('CD10', 'AMACR') && isPos('PAX8'), pts: 2, label: 'CD10/AMACR+' },
        { when: isPos('PAX8') && isNeg('WT1') && isNeg('ER') && isNeg('TTF-1'), pts: 2, label: 'WT1\u2212/ER\u2212/TTF-1\u2212' },
        { when: isNeg('PAX8'), pts: -4, label: 'PAX8\u2212' },
        { when: isPos('WT1') || isPos('ER'), pts: -4, label: 'WT1+/ER+ (M\u00fcllerian)' },
        { when: isPos('TTF-1', 'Thyroglobulin'), pts: -5, label: 'TTF-1/Thyroglobulin+ (thyroid)' },
        { when: isPos('HepPar-1', 'Arginase-1', 'NKX3.1', 'GATA3', 'CDX2', 'SOX10'), pts: -5, label: 'Competing TF+' },
      ],
    }),
    evalSite({
      site: 'Hepatocellular',
      confirmatoryIhc: ['Arginase-1', 'HepPar-1', 'Glypican-3', 'HSP70'],
      liverMap: { dx: 'Hepatocellular carcinoma' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Other (specify)', carcinomaOther: 'hepatocellular carcinoma', primarySite: 'Other (specify)', primaryOther: 'hepatocellular' },
      lymphNodeTumourType: 'hepatocellular carcinoma',
      rules: [
        { when: quadrant === 'CK7\u2212/CK20\u2212', pts: 3, label: 'CK7\u2212/CK20\u2212' },
        { when: isPos('Arginase-1'), pts: 7, label: 'Arginase-1+' },
        { when: isPos('HepPar-1'), pts: 6, label: 'HepPar-1+' },
        { when: isPos('Glypican-3'), pts: 4, label: 'Glypican-3+' },
        { when: isPos('HSP70', 'AFP', 'pCEA'), pts: 2, label: 'HSP70/AFP/pCEA+' },
        { when: isNeg('Arginase-1') && isNeg('HepPar-1') && isNeg('Glypican-3'), pts: -5, label: 'Arginase-1\u2212/HepPar-1\u2212/Glypican-3\u2212' },
        { when: isPos('PAX8', 'Napsin A', 'GATA3', 'SATB2', 'NKX3.1', 'SOX10'), pts: -5, label: 'Competing TF+' },
      ],
    }),
    evalSite({
      site: 'Thyroid',
      confirmatoryIhc: ['Thyroglobulin', 'TTF-1', 'PAX8', 'Calcitonin'],
      liverMap: { dx: 'Metastatic carcinoma (specify type)', carcinomaType: 'thyroid carcinoma', primarySite: 'Thyroid' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Other (specify)', carcinomaOther: 'thyroid carcinoma', primarySite: 'Other (specify)', primaryOther: 'thyroid' },
      lymphNodeTumourType: isPos('Calcitonin')
        ? 'medullary thyroid carcinoma, in keeping with a thyroid primary'
        : 'papillary thyroid carcinoma, in keeping with a thyroid primary',
      rules: [
        { when: quadrant === 'CK7+/CK20\u2212', pts: 2, label: 'CK7+/CK20\u2212' },
        { when: isPos('Thyroglobulin'), pts: 8, label: 'Thyroglobulin+' },
        { when: isPos('Calcitonin'), pts: 8, label: 'Calcitonin+' },
        { when: isPos('TTF-1') && isPos('PAX8'), pts: 8, label: 'TTF-1+/PAX8+ co-expression' },
        { when: isPos('TTF-1') && !isPos('PAX8') && !isPos('Napsin A'), pts: 2, label: 'TTF-1+' },
        { when: isPos('Napsin A') && !isPos('PAX8') && !isPos('Thyroglobulin'), pts: -5, label: 'Napsin A+/PAX8\u2212 (lung)' },
        { when: isPos('WT1', 'ER', 'GATA3', 'CDX2', 'SATB2', 'NKX3.1'), pts: -5, label: 'Competing TF+' },
      ],
    }),
    evalSite({
      site: 'Adrenocortical',
      confirmatoryIhc: ['SF1', 'Inhibin', 'Melan-A', 'Calretinin'],
      liverMap: { dx: 'Metastatic carcinoma (specify type)', carcinomaType: 'adrenocortical carcinoma', primarySite: 'Other (specify)', primaryOther: 'adrenocortical' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Other (specify)', carcinomaOther: 'adrenocortical carcinoma', primarySite: 'Other (specify)', primaryOther: 'adrenocortical' },
      lymphNodeTumourType: 'adrenocortical carcinoma',
      rules: [
        { when: quadrant === 'CK7\u2212/CK20\u2212', pts: 2, label: 'CK7\u2212/CK20\u2212' },
        { when: isPos('SF1'), pts: 8, label: 'SF1+' },
        { when: isPos('Inhibin'), pts: 5, label: 'Inhibin+' },
        { when: isPos('Melan-A') && !isPos('SOX10', 'HMB45'), pts: 3, label: 'Melan-A+ (SOX10\u2212)' },
        { when: isPos('Synaptophysin') && isNeg('Chromogranin A') && isPos('SF1', 'Inhibin'), pts: 2, label: 'Synaptophysin+/Chromogranin A\u2212' },
        { when: isPos('SOX10', 'HMB45'), pts: -6, label: 'SOX10/HMB45+ (melanoma/PEComa)' },
        { when: isPos('Chromogranin A') && !isPos('SF1'), pts: -4, label: 'Chromogranin A+ (NET)' },
        { when: isPos('PAX8', 'TTF-1', 'HepPar-1', 'Arginase-1', 'NKX3.1'), pts: -5, label: 'Competing TF+' },
      ],
    }),
    evalSite({
      site: 'Germ cell',
      confirmatoryIhc: ['SALL4', 'OCT3/4', 'PLAP', 'AFP', 'CD30'],
      liverMap: { dx: 'Other (specify)', dxOther: 'metastatic germ cell tumour' },
      peritonealMap: { dx: 'Other (specify)', dxOther: 'metastatic germ cell tumour' },
      lymphNodeTumourType: 'germ cell tumour',
      rules: [
        { when: quadrant === 'CK7\u2212/CK20\u2212', pts: 2, label: 'CK7\u2212/CK20\u2212' },
        { when: isPos('SALL4'), pts: 6, label: 'SALL4+' },
        { when: isPos('OCT3/4'), pts: 7, label: 'OCT3/4+' },
        { when: isPos('PLAP'), pts: 3, label: 'PLAP+' },
        { when: isPos('AFP', 'Glypican-3', 'CD30') && isPos('SALL4', 'OCT3/4'), pts: 3, label: 'AFP/Glypican-3/CD30+ with GCT TF' },
        { when: isPos('Arginase-1', 'HepPar-1'), pts: -5, label: 'Arginase-1/HepPar-1+ (HCC)' },
        { when: isPos('TTF-1', 'NKX3.1', 'SOX10', 'PAX8'), pts: -4, label: 'Competing TF+' },
      ],
    }),
    evalSite({
      site: 'Squamous cell',
      confirmatoryIhc: ['p40', 'CK5/6', 'p63', 'p16'],
      liverMap: { dx: 'Metastatic carcinoma (specify type)', carcinomaType: 'squamous cell carcinoma' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Squamous cell carcinoma' },
      lymphNodeTumourType: 'squamous cell carcinoma',
      rules: [
        { when: quadrant === 'CK7\u2212/CK20\u2212', pts: 3, label: 'CK7\u2212/CK20\u2212' },
        { when: isPos('p40'), pts: 7, label: 'p40+' },
        { when: isPos('p63'), pts: 4, label: 'p63+' },
        { when: isPos('CK5/6', '34betaE12'), pts: 3, label: 'CK5/6 / 34betaE12+' },
        { when: isPos('p16') && isPos('p40', 'p63'), pts: 2, label: 'p16+ (HPV-associated SCC)' },
        { when: isPos('GATA3') && ck20 === 'pos', pts: -5, label: 'GATA3+/CK20+ (urothelial)' },
        { when: isPos('Calretinin', 'WT1', 'D2-40') && !isPos('p40'), pts: -5, label: 'Mesothelial markers+ (p40\u2212)' },
        { when: isPos('TTF-1', 'Napsin A', 'SOX10', 'NKX3.1'), pts: -5, label: 'Competing TF+' },
      ],
    }),
    evalSite({
      site: 'Neuroendocrine (NET / NEC)',
      confirmatoryIhc: ['Synaptophysin', 'Chromogranin A', 'Ki-67', 'SSTR2A', 'CDX2', 'TTF-1'],
      liverMap: { dx: 'Metastatic neuroendocrine tumour' },
      peritonealMap: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Other (specify)', carcinomaOther: 'neuroendocrine neoplasm' },
      lymphNodeTumourType: 'neuroendocrine tumour',
      rules: [
        { when: quadrant === 'CK7\u2212/CK20\u2212', pts: 2, label: 'CK7\u2212/CK20\u2212' },
        { when: isPos('INSM1'), pts: 6, label: 'INSM1+' },
        { when: isPos('Chromogranin A'), pts: 5, label: 'Chromogranin A+' },
        { when: isPos('Synaptophysin'), pts: 5, label: 'Synaptophysin+' },
        { when: isPos('SSTR2A'), pts: 4, label: 'SSTR2A+' },
        { when: nePosCount >= 2, pts: 3, label: '\u22652 NE markers+' },
        { when: isPos('Calcitonin'), pts: -4, label: 'Calcitonin+ (medullary thyroid)' },
        { when: isPos('SF1', 'Inhibin') && !isPos('Chromogranin A'), pts: -5, label: 'SF1/Inhibin+ (adrenocortical)' },
        { when: isPos('SOX10', 'HMB45'), pts: -5, label: 'Melanocytic marker+' },
      ],
    }),
    evalSite({
      site: 'Melanoma',
      confirmatoryIhc: ['SOX10', 'Melan-A', 'HMB45', 'PRAME', 'S100'],
      liverMap: { dx: 'Metastatic melanoma' },
      peritonealMap: { dx: 'Other (specify)', dxOther: 'metastatic melanoma' },
      lymphNodeTumourType: 'malignant melanoma',
      rules: [
        { when: quadrant === 'CK7\u2212/CK20\u2212', pts: 2, label: 'CK7\u2212/CK20\u2212' },
        { when: panCkNeg, pts: 3, label: 'Pancytokeratin\u2212' },
        { when: isPos('SOX10'), pts: 5, label: 'SOX10+' },
        { when: isPos('S100'), pts: 3, label: 'S100+' },
        { when: isPos('Melan-A'), pts: 4, label: 'Melan-A+' },
        { when: isPos('HMB45'), pts: 4, label: 'HMB45+' },
        { when: isPos('PRAME'), pts: 4, label: 'PRAME+' },
        { when: panCkPos, pts: -6, label: 'Cytokeratin/epithelial+' },
        { when: isPos('SF1', 'Inhibin') && !isPos('SOX10'), pts: -5, label: 'SF1/Inhibin+ (adrenocortical)' },
        { when: isPos('Cathepsin K', 'SMA') && !isPos('SOX10', 'S100'), pts: -4, label: 'Cathepsin K/SMA+ with SOX10\u2212 (PEComa)' },
      ],
    }),
    evalSite({
      site: 'GIST',
      confirmatoryIhc: ['DOG1', 'CD117', 'CD34', 'SDHB'],
      liverMap: { dx: 'Metastatic gastrointestinal stromal tumour' },
      peritonealMap: { dx: 'Other (specify)', dxOther: 'metastatic gastrointestinal stromal tumour' },
      lymphNodeTumourType: 'gastrointestinal stromal tumour',
      rules: [
        { when: quadrant === 'CK7\u2212/CK20\u2212', pts: 1, label: 'CK7\u2212/CK20\u2212' },
        { when: panCkNeg, pts: 2, label: 'Pancytokeratin\u2212' },
        { when: isPos('DOG1'), pts: 7, label: 'DOG1+' },
        { when: isPos('CD117'), pts: 6, label: 'CD117+' },
        { when: isPos('CD34') && isPos('DOG1', 'CD117'), pts: 2, label: 'CD34+' },
        { when: panCkPos, pts: -5, label: 'Cytokeratin+' },
        { when: isPos('SOX10', 'S100', 'Desmin'), pts: -4, label: 'SOX10/S100/Desmin+' },
      ],
    }),
    evalSite({
      site: 'Mesothelioma',
      confirmatoryIhc: ['Calretinin', 'WT1', 'CK5/6', 'HBME-1', 'Ber-EP4'],
      liverMap: { dx: 'Other (specify)', dxOther: 'mesothelioma' },
      peritonealMap: { dx: MESOTHELIOMA },
      lymphNodeTumourType: 'mesothelioma',
      rules: [
        { when: quadrant === 'CK7+/CK20\u2212', pts: 1, label: 'CK7+/CK20\u2212' },
        { when: isPos('Calretinin'), pts: 4, label: 'Calretinin+' },
        { when: isPos('D2-40'), pts: 4, label: 'D2-40+' },
        { when: isPos('WT1'), pts: 3, label: 'WT1+' },
        { when: isPos('CK5/6', 'HBME-1'), pts: 2, label: 'CK5/6 / HBME-1+' },
        { when: isLost('BAP1'), pts: 7, label: 'BAP1 lost' },
        { when: isLost('MTAP'), pts: 6, label: 'MTAP lost' },
        { when: mesoEpiNegCount >= 2, pts: 4, label: '\u22652 epithelial markers\u2212' },
        { when: isPos('Claudin-4'), pts: -7, label: 'Claudin-4+ (carcinoma)' },
        { when: isPos('Ber-EP4', 'MOC31'), pts: -5, label: 'Ber-EP4/MOC31+ (carcinoma)' },
        { when: isPos('PAX8') && isPos('ER'), pts: -5, label: 'PAX8+/ER+ (serous carcinoma)' },
        { when: isPos('TTF-1', 'CDX2', 'SATB2', 'NKX3.1', 'SOX10'), pts: -5, label: 'Competing TF+' },
      ],
    }),
  ];

  const allCandidates = [...candidates].sort((a, b) => (b.score - a.score) || a.site.localeCompare(b.site));
  const rankedCandidates = allCandidates.filter((c) => c.score > 0);
  const topCandidate = rankedCandidates[0] || null;
  const topSite = topCandidate ? topCandidate.site : '';

  // Compute QMH-grounded second-line recommendedIhc
  const rec = [];
  const pushQmh = (name) => {
    if (QMH_CUP_DISPLAY_STAINS.has(name) && !isRecorded(name) && !rec.includes(name)) {
      rec.push(name);
    }
  };

  const nonEpiSettled = topCandidate && ['Melanoma', 'GIST', 'Neuroendocrine (NET / NEC)'].includes(topCandidate.site) && topCandidate.score >= 8;
  if (!nonEpiSettled) {
    if (ck7 === null) pushQmh('CK7');
    if (ck20 === null) pushQmh('CK20');
  }
  if (topCandidate) {
    for (const st of topCandidate.confirmatoryIhc) pushQmh(st);
  }
  if (quadrantInfo) {
    for (const st of quadrantInfo.firstLinePanel) {
      if (rec.length >= 6) break;
      pushQmh(st);
    }
  }
  if (!rec.length && Object.keys(m).length === 0) {
    for (const st of ['AE1/AE3', 'CK7', 'CK20']) pushQmh(st);
  }

  return {
    quadrant,
    quadrantInfo,
    ck7,
    ck20,
    normalizedMap: m,
    rankedCandidates,
    allCandidates,
    topCandidate,
    topSite,
    recommendedIhc: rec.slice(0, 6),
  };
}

// ---------- Unified Atomic IHC Extraction & Toggle Helpers ----------

function serializeParsedIhcEntry(entry) {
  const noteSuffix = entry.note ? ` ${entry.note}` : '';
  switch (entry.result) {
    case 'neg': return `${entry.name}-${noteSuffix}`;
    case 'focal': return `${entry.name} focal +${noteSuffix}`;
    case 'weak': return `${entry.name} weak +${noteSuffix}`;
    case 'lost': return `${entry.name} lost${noteSuffix}`;
    case 'retained': return `${entry.name} retained${noteSuffix}`;
    default: return `${entry.name}+${noteSuffix}`;
  }
}

function toggleFreeTextIhcString(rawText, stain, state = 'pos') {
  const parsed = parseIhc(rawText);
  const targetCanon = canonMarker(stain);
  const printedName = stainName(stain) || stripDot(stain);
  const desired = normalizeMarkerState(state);

  const nextResults = [];
  let matched = false;
  for (const r of parsed.results) {
    if (canonMarker(r.name) === targetCanon) {
      matched = true;
      if (desired !== null && r.result !== desired) {
        nextResults.push({ ...r, result: desired });
      }
    } else {
      nextResults.push(r);
    }
  }
  if (!matched && desired !== null) {
    nextResults.push({ name: printedName, result: desired, note: '' });
  }

  const tokens = nextResults.map(serializeParsedIhcEntry);
  if (parsed.ki67 !== null) tokens.push(`Ki-67 ${parsed.ki67}%`);
  for (const u of parsed.unparsed) tokens.push(u);
  return tokens.join(', ');
}

function setFreeTextIhcPresetString(rawText, markerStatePairs = []) {
  const parsed = parseIhc(rawText);
  const allAlreadyActive = markerStatePairs.length > 0 && markerStatePairs.every(([st, desiredRaw]) => {
    const desired = normalizeMarkerState(desiredRaw);
    const hit = parsed.results.find((r) => canonMarker(r.name) === canonMarker(st));
    return hit && hit.result === desired;
  });

  let nextText = String(rawText || '');
  for (const [st, desiredRaw] of markerStatePairs) {
    nextText = toggleFreeTextIhcString(nextText, st, allAlreadyActive ? null : desiredRaw);
  }
  return nextText;
}

/**
 * Atomic IHC toggle for `liver_lesion_biopsy`: parses `values.ihc` via `parseIhc`,
 * toggles `stain` (`'pos'` vs `'neg'` vs remove), and serialises back into clean
 * comma-separated `ihc` text (`"CK7+, CK20-, CDX2+"`) without losing existing markers or Ki-67.
 */
export function toggleLiverLesionIhcPatch(values = {}, stain, state = 'pos') {
  const v = values || {};
  return {
    ihc: toggleFreeTextIhcString(v.ihc, stain, state),
  };
}

export function extractLiverIhcMap(values = {}) {
  const v = values || {};
  const map = normalizeIhcMap(v.ihc);
  if (v.gs === 'Diffuse strong' || v.gs === 'Map-like') map['Glutamine synthetase'] = 'pos';
  else if (v.gs === 'Negative') map['Glutamine synthetase'] = 'neg';
  if (v.betaCatenin === 'Nuclear staining') map['Beta-catenin'] = 'pos';
  if (v.cd34 === 'Diffuse sinusoidal') map.CD34 = 'pos';
  return map;
}

/**
 * Atomic IHC toggle for `peritoneal_nodule`:
 *   - Markers in `peritoneal_nodule.js` `MARKERS` -> updates `ihcPos` / `ihcNeg` (mutually exclusive)
 *   - `BAP1` / `MTAP` -> updates `bap1` / `mtap` (`'Lost'` / `'Retained'` / `'Not performed'`)
 *   - `p53` -> updates `p53` select
 *   - Non-chip stains (`NKX3.1`, `PSA`, `CA-IX`, `HepPar-1`, `Arginase-1`, `SOX10`, `Synaptophysin`,
 *     `Chromogranin A`, `CD117`, `DOG1`, etc.) -> toggles cleanly in `ihcOther`!
 */
export function togglePeritonealIhcPatch(values = {}, stain, state = 'pos') {
  const v = values || {};
  const targetCanon = canonMarker(stain);

  if (targetCanon === 'BAP1' || targetCanon === 'MTAP') {
    const field = targetCanon === 'BAP1' ? 'bap1' : 'mtap';
    const normSt = normalizeMarkerState(state);
    let desired = 'Not performed';
    if (normSt === 'lost' || normSt === 'neg') desired = 'Lost';
    else if (normSt === 'retained' || normSt === 'pos') desired = 'Retained';
    const cur = v[field] || 'Not performed';
    return { [field]: desired === 'Not performed' || cur === desired ? 'Not performed' : desired };
  }

  if (targetCanon === 'p53') {
    const raw = String(state || '').trim();
    const validOpts = ['Wild-type pattern', 'Aberrant, overexpression', 'Aberrant, null', 'Aberrant, cytoplasmic'];
    let desired = 'Not performed';
    if (validOpts.includes(raw)) desired = raw;
    else if (normalizeMarkerState(state) === 'aberrant' || normalizeMarkerState(state) === 'pos') desired = 'Aberrant, overexpression';
    else if (normalizeMarkerState(state) === 'wildtype' || normalizeMarkerState(state) === 'neg') desired = 'Wild-type pattern';
    const cur = v.p53 || 'Not performed';
    return { p53: desired === 'Not performed' || cur === desired ? 'Not performed' : desired };
  }

  const chipMatch = PERITONEAL_MARKERS.find((m) => canonMarker(m) === targetCanon);
  if (chipMatch) {
    const desired = normalizeMarkerState(state);
    const curPos = Array.isArray(v.ihcPos) ? v.ihcPos.filter(Boolean) : [];
    const curNeg = Array.isArray(v.ihcNeg) ? v.ihcNeg.filter(Boolean) : [];
    let nextPos = curPos.filter((x) => x !== chipMatch);
    let nextNeg = curNeg.filter((x) => x !== chipMatch);

    if (desired === 'pos' || desired === 'focal' || desired === 'weak') {
      if (!curPos.includes(chipMatch)) nextPos = [...nextPos, chipMatch];
    } else if (desired === 'neg') {
      if (!curNeg.includes(chipMatch)) nextNeg = [...nextNeg, chipMatch];
    }
    return { ihcPos: nextPos, ihcNeg: nextNeg };
  }

  return {
    ihcOther: toggleFreeTextIhcString(v.ihcOther, stain, state),
  };
}

function setPeritonealQuadrantPatch(values = {}, ck7State, ck20State) {
  const v = values || {};
  const curPos = Array.isArray(v.ihcPos) ? v.ihcPos : [];
  const curNeg = Array.isArray(v.ihcNeg) ? v.ihcNeg : [];
  const ck7Match = ck7State === 'pos' ? curPos.includes('CK7') : curNeg.includes('CK7');
  const ck20Match = ck20State === 'pos' ? curPos.includes('CK20') : curNeg.includes('CK20');
  if (ck7Match && ck20Match) {
    return {
      ihcPos: curPos.filter((x) => x !== 'CK7' && x !== 'CK20'),
      ihcNeg: curNeg.filter((x) => x !== 'CK7' && x !== 'CK20'),
    };
  }
  let nextPos = curPos.filter((x) => x !== 'CK7' && x !== 'CK20');
  let nextNeg = curNeg.filter((x) => x !== 'CK7' && x !== 'CK20');
  if (ck7State === 'pos') nextPos.push('CK7'); else nextNeg.push('CK7');
  if (ck20State === 'pos') nextPos.push('CK20'); else nextNeg.push('CK20');
  return { ihcPos: nextPos, ihcNeg: nextNeg };
}

export function extractPeritonealIhcMap(values = {}) {
  const v = values || {};
  const res = peritonealIhcResults(v);
  const map = normalizeIhcMap(res);
  if (v.bap1 === 'Lost') map.BAP1 = 'lost';
  else if (v.bap1 === 'Retained') map.BAP1 = 'retained';
  if (v.mtap === 'Lost') map.MTAP = 'lost';
  else if (v.mtap === 'Retained') map.MTAP = 'retained';
  if (/^Aberrant/.test(v.p53 || '')) map.p53 = 'aberrant';
  else if (v.p53 === 'Wild-type pattern') map.p53 = 'wildtype';
  return map;
}

const LN_DIRECT_CHIPS = Object.freeze(['MNF116', 'AE1/AE3', 'CK7', 'TTF-1', 'GATA3']);
const LN_MELANOCYTIC_CHIP = 'S100/SOX10/Melan-A';

function parseLymphNodeIhcSentenceToList(rawText) {
  const text = stripDot(rawText);
  if (!text) return { entries: [], ki67: null };

  const entries = [];
  let ki67 = null;
  const seen = new Set();
  const pushEntry = (rawName, result) => {
    const clean = stripDot(rawName).replace(/^pancytokeratin\s+/i, '');
    if (!clean) return;
    const canon = canonMarker(clean);
    if (!canon || seen.has(canon)) return;
    seen.add(canon);
    entries.push({ name: canon, result });
  };

  // Check Ki-67 anywhere in text
  const kiMatch = /\bki-?67\b[^0-9<]{0,28}(<\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?)\s*%/i.exec(text);
  if (kiMatch) {
    const kRaw = kiMatch[1].replace(/\s+/g, '');
    ki67 = kRaw.startsWith('<') ? parseFloat(kRaw.slice(1)) - 0.5 : parseFloat(kRaw);
  }

  // 1. Parse structured British-English IHC prose clauses
  if (/\b(?:positive|negative|highlighted\s+by|no\s+suspicious\s+cells)\b/i.test(text)) {
    const strippedLead = text
      .replace(/^on\s+immunohistochemistry,\s*/i, '')
      .replace(/^the\s+(?:tumour|lesional|atypical|glandular|melanocytic)\s+cells\s+are\s+/i, '');

    const highlighted = /highlighted\s+by\s+immunostains?\s+for\s+([^.;]+)/i.exec(text);
    if (highlighted) {
      for (const tok of highlighted[1].split(/\s*,\s*|\s+and\s+/)) pushEntry(tok, 'pos');
    }
    const noSusp = /no\s+suspicious\s+cells\s+are\s+identified\s+on\s+immunostains?\s+for\s+([^.;]+)/i.exec(text);
    if (noSusp) {
      for (const tok of noSusp[1].split(/\s*,\s*|\s+and\s+/)) pushEntry(tok, 'neg');
    }

    const clauses = strippedLead.split(
      /(?:,\s*(?:and\s+)?|\s+and\s+|;\s*)(?=(?:focally\s+positive|weakly\s+positive|positive|negative)\s+for\b)/i
    );
    for (const cl of clauses) {
      const m = /^(focally\s+positive|weakly\s+positive|positive|negative)\s+for\s+(.+)$/i.exec(cl.trim());
      if (!m) continue;
      const kindRaw = m[1].toLowerCase();
      const res = kindRaw.startsWith('focal') ? 'focal'
        : kindRaw.startsWith('weak') ? 'weak'
          : kindRaw.startsWith('neg') ? 'neg' : 'pos';
      const tailClean = m[2].replace(/,\s*(?:in\s+keeping\s+with|consistent\s+with|favour\w*|supporting)\b.*$/i, '');
      for (const tok of tailClean.split(/\s*,\s*|\s+and\s+/)) {
        if (tok.trim()) pushEntry(tok, res);
      }
    }
    if (entries.length) return { entries, ki67 };
  }

  // 2. Fallback: shorthand ("CK7+, CK20-, TTF-1+")
  const parsed = parseIhc(text);
  for (const r of parsed.results) pushEntry(r.name, r.result);
  if (ki67 === null && parsed.ki67 !== null) ki67 = parsed.ki67;
  return { entries, ki67 };
}

export function extractLymphNodeIhcMap(values = {}) {
  const v = values || {};
  const chips = Array.isArray(v.ihc) ? v.ihc : [];
  const { entries } = parseLymphNodeIhcSentenceToList(v.ihcResult);
  const map = {};
  for (const e of entries) map[e.name] = e.result;

  for (const ch of chips) {
    if (LN_DIRECT_CHIPS.includes(ch) && !Object.prototype.hasOwnProperty.call(map, ch)) {
      if ((ch === 'MNF116' || ch === 'AE1/AE3') && isLnNegative(v)) {
        map[ch] = 'neg';
      } else {
        map[ch] = 'pos';
      }
    } else if (ch === LN_MELANOCYTIC_CHIP) {
      for (const sub of ['S100', 'SOX10', 'Melan-A']) {
        if (!Object.prototype.hasOwnProperty.call(map, sub)) {
          map[sub] = isLnNegative(v) ? 'neg' : 'pos';
        }
      }
    }
  }
  return map;
}

function buildLymphNodeIhcSentence(entries, values = {}) {
  const v = values || {};
  const by = (r) => entries.filter((x) => x.result === r).map((x) => x.name);
  const bits = [];
  if (by('pos').length) bits.push(`positive for ${listJoin(by('pos'))}`);
  if (by('focal').length) bits.push(`focally positive for ${listJoin(by('focal'))}`);
  if (by('weak').length) bits.push(`weakly positive for ${listJoin(by('weak'))}`);
  if (by('neg').length) bits.push(`negative for ${listJoin(by('neg'))}`);
  if (!bits.length) return '';
  const subject = (isLnNegative(v) || isLnGranulomatous(v)) ? 'the lesional cells' : 'the tumour cells';
  const joined = bits.length > 1
    ? `${bits.slice(0, -1).join(', ')}, and ${bits[bits.length - 1]}`
    : bits[0];
  return `On immunohistochemistry, ${subject} are ${joined}.`;
}

function buildLymphNodeChipsAndSentence(entries, values = {}, combinedMelChip = false) {
  if (!entries.length && !combinedMelChip) {
    return { ihc: ['None'], ihcResult: '' };
  }

  // Pure pancytokeratin SLN screen (only MNF116 and/or AE1/AE3 positive, no other panel markers or negatives):
  // keep `ihcResult: ''` so `generators/lymphnode.js` prints its native pancytokeratin sentence.
  const onlyPanCkPos = !combinedMelChip
    && entries.length > 0
    && entries.every((e) => (e.name === 'MNF116' || e.name === 'AE1/AE3') && e.result === 'pos');
  if (onlyPanCkPos) {
    return {
      ihc: entries.map((e) => e.name),
      ihcResult: '',
    };
  }

  if (combinedMelChip && !entries.length) {
    return {
      ihc: [LN_MELANOCYTIC_CHIP],
      ihcResult: '',
    };
  }

  const chips = [];
  const addChip = (c) => { if (!chips.includes(c)) chips.push(c); };
  let hasNonChipOrNeg = false;

  for (const e of entries) {
    const isPosLike = ['pos', 'focal', 'weak'].includes(e.result);
    if (isPosLike && LN_DIRECT_CHIPS.includes(e.name)) {
      addChip(e.name);
    } else if (isPosLike && ['S100', 'SOX10', 'Melan-A'].includes(e.name)) {
      addChip(LN_MELANOCYTIC_CHIP);
      hasNonChipOrNeg = true;
    } else {
      hasNonChipOrNeg = true;
    }
  }
  if (combinedMelChip) addChip(LN_MELANOCYTIC_CHIP);
  if (hasNonChipOrNeg || !chips.length) addChip('Other');

  return {
    ihc: chips,
    ihcResult: buildLymphNodeIhcSentence(entries, values),
  };
}

/**
 * Atomic IHC toggle for `lymph_node`:
 *   - Updates `values.ihc` multiselect (clearing `'None'` when adding positive chip markers
 *     `MNF116`, `AE1/AE3`, `CK7`, `TTF-1`, `GATA3`, `S100/SOX10/Melan-A`)
 *   - Maintains a clean structured British-English sentence in `values.ihcResult` when multi-marker
 *     +/- panels (`CK7`, `CK20`, `TTF-1`, `GATA3`, `CDX2`, `SATB2`, `PAX8`, `NKX3.1`, `p40`,
 *     `SOX10`, `HMB45`, `PRAME`, `Synaptophysin`, `Chromogranin A`, etc.) are toggled.
 */
export function toggleLymphNodeIhcPatch(values = {}, stain, state = 'pos') {
  const v = values || {};
  const curChips = (Array.isArray(v.ihc) ? v.ihc : []).filter((x) => x && x !== 'None');
  const { entries: parsedEntries } = parseLymphNodeIhcSentenceToList(v.ihcResult);

  // Hydrate entries from existing positive chips if not yet in ihcResult
  const entries = [...parsedEntries];
  const hasEntry = (c) => entries.some((e) => e.name === c);
  for (const ch of curChips) {
    if (LN_DIRECT_CHIPS.includes(ch) && !hasEntry(ch)) {
      entries.push({ name: ch, result: 'pos' });
    }
  }
  let combinedMelChip = curChips.includes(LN_MELANOCYTIC_CHIP)
    && !entries.some((e) => ['S100', 'SOX10', 'Melan-A'].includes(e.name));

  if (stain === LN_MELANOCYTIC_CHIP) {
    const desired = normalizeMarkerState(state);
    combinedMelChip = desired === 'pos' ? !combinedMelChip : false;
    return buildLymphNodeChipsAndSentence(entries, v, combinedMelChip);
  }

  const targetCanon = canonMarker(stain);
  const desired = normalizeMarkerState(state);
  const nextEntries = [];
  let matched = false;
  for (const e of entries) {
    if (e.name === targetCanon) {
      matched = true;
      if (desired !== null && e.result !== desired) {
        nextEntries.push({ name: targetCanon, result: desired });
      }
    } else {
      nextEntries.push(e);
    }
  }
  if (!matched && desired !== null) {
    nextEntries.push({ name: targetCanon, result: desired });
  }
  if (['S100', 'SOX10', 'Melan-A'].includes(targetCanon)) {
    combinedMelChip = false;
  }

  return buildLymphNodeChipsAndSentence(nextEntries, v, combinedMelChip);
}

function setLymphNodeIhcPresetPatch(values = {}, pairs = []) {
  const curMap = extractLymphNodeIhcMap(values);
  const allMatch = pairs.length > 0 && pairs.every(([st, desiredRaw]) => curMap[canonMarker(st)] === normalizeMarkerState(desiredRaw));
  let working = { ...(values || {}) };
  let lastPatch = { ihc: working.ihc || ['None'], ihcResult: working.ihcResult || '' };
  for (const [st, desiredRaw] of pairs) {
    lastPatch = toggleLymphNodeIhcPatch(working, st, allMatch ? null : desiredRaw);
    working = { ...working, ...lastPatch };
  }
  return lastPatch;
}

// ============================================================================
// ADAPTER 1: `liver_lesion_biopsy` (`Liver biopsy (mass lesion)`)
// ============================================================================

export const LIVER_LESION_MATRIX_GROUPS = Object.freeze([
  Object.freeze({
    id: 'hepatocellular',
    label: 'Hepatocellular',
    shortLabel: 'Hepatocellular',
    title: 'Primary hepatocellular neoplasms & nodules \u2014 HCC, FLC, HCA (WHO 6e subtypes), FNH & HGDN',
  }),
  Object.freeze({
    id: 'biliary_met_gi',
    label: 'Biliary & GI Metastases',
    shortLabel: 'Biliary / GI Mets',
    title: 'Intrahepatic cholangiocarcinoma, bile duct mimics & colorectal / pancreatobiliary metastases',
  }),
  Object.freeze({
    id: 'met_extra_gi',
    label: 'Extra-GI Metastases (CUP)',
    shortLabel: 'Extra-GI CUP',
    title: 'Metastatic lung, breast, tubo-ovarian, prostatic, renal, thyroid, urothelial & squamous carcinomas',
  }),
  Object.freeze({
    id: 'neuroendocrine',
    label: 'Neuroendocrine (NET / NEC)',
    shortLabel: 'NET / NEC',
    title: 'Metastatic well-differentiated NET (WHO G1\u2013G3 Ki-67) & poorly differentiated NEC',
  }),
  Object.freeze({
    id: 'vascular_mesenchymal',
    label: 'Vascular, Mesenchymal & Mimics',
    shortLabel: 'Vascular / Mesench',
    title: 'EHE, PEComa, haemangioma, angiosarcoma, GIST, melanoma, SFT & IMT',
  }),
]);

const LIVER_NON_NEOPLASTIC = Object.freeze([
  'Abscess',
  'Hydatid cyst',
  'Inflammatory pseudotumour',
  'Necrotic tissue only',
  'Non-lesional liver only',
]);

const LIVER_VASC_MESENCH = Object.freeze([
  'Haemangioma',
  'Epithelioid haemangioendothelioma',
  'Angiosarcoma',
  'PEComa (epithelioid angiomyolipoma)',
  'Solitary fibrous tumour',
  'Inflammatory myofibroblastic tumour',
  'Undifferentiated embryonal sarcoma',
  'Metastatic melanoma',
  'Metastatic gastrointestinal stromal tumour',
  'Lymphoma (specify type)',
  'Myeloid sarcoma',
]);

function liverMatrixGroupForDx(dx, primarySite = '') {
  if (HEPATOCELLULAR.includes(dx)) return 'hepatocellular';
  if (['Metastatic neuroendocrine tumour', 'Metastatic neuroendocrine carcinoma'].includes(dx)) return 'neuroendocrine';
  if (LIVER_VASC_MESENCH.includes(dx)) return 'vascular_mesenchymal';
  if (['Lung', 'Breast', 'Prostatic', 'Renal', 'Ovarian', 'Endometrial', 'Urothelial', 'Thyroid'].includes(primarySite)) {
    return 'met_extra_gi';
  }
  return 'biliary_met_gi';
}

export function buildLiverLesionMatrixCards(groupId = 'hepatocellular', values = {}) {
  const v = values || {};
  const dx = v.dx || 'Metastatic adenocarcinoma';
  const ihcMap = extractLiverIhcMap(v);
  const cup = deriveCupCoordinate(ihcMap);
  const stOf = (n) => ihcMap[canonMarker(n)] || null;
  const pos = (...ns) => ns.some((n) => ['pos', 'focal', 'weak'].includes(stOf(n)));
  const neg = (...ns) => ns.some((n) => stOf(n) === 'neg' || stOf(n) === 'lost');
  const parsedIhc = parseIhc(v.ihc);
  const ki67 = num(v.ki67) ?? parsedIhc.ki67;
  const hcc3Count = [pos('Glypican-3'), pos('HSP70'), v.gs === 'Diffuse strong'].filter(Boolean).length;

  const cards = [
    // ==================== 1. HEPATOCELLULAR (8 cards) ====================
    {
      id: 'liv_hcc_mod',
      group: 'hepatocellular',
      entity: 'Hepatocellular carcinoma (well / moderately differentiated)',
      gradeLabel: 'RCPath G050 \u00b7 Reticulin loss, CD34 diffuse sinusoidal & \u22652/3 (GPC3, HSP70, diffuse GS)',
      atlasTarget: { fieldId: 'hccGrade', groupHeading: 'Moderately differentiated' },
      isSelected: dx === 'Hepatocellular carcinoma' && v.hccGrade !== 'Poorly differentiated',
      choosePatch: { dx: 'Hepatocellular carcinoma', hccGrade: v.hccGrade === 'Well differentiated' ? 'Well differentiated' : 'Moderately differentiated' },
      criteria: [
        { label: 'HepPar-1+ or Arginase-1+', state: pos('HepPar-1', 'Arginase-1') ? 1 : (neg('HepPar-1') && neg('Arginase-1') ? -1 : 0) },
        { label: 'Reticulin framework lost or \u22652/3 HCC panel (GPC3, HSP70, diffuse GS)', state: v.reticulin === 'Lost' || hcc3Count >= 2 ? 1 : (v.reticulin === 'Retained' && hcc3Count === 0 && v.gs === 'Map-like' ? -1 : 0) },
        { label: 'Diffuse sinusoidal CD34 capillarisation', state: v.cd34 === 'Diffuse sinusoidal' ? 1 : 0 },
      ],
    },
    {
      id: 'liv_hcc_poor',
      group: 'hepatocellular',
      entity: 'Hepatocellular carcinoma (poorly differentiated)',
      gradeLabel: 'WHO G3 \u00b7 Arginase-1 & Glypican-3 outperform HepPar-1; exclude metastasis/PEComa',
      atlasTarget: { fieldId: 'hccGrade', groupHeading: 'Poorly differentiated' },
      isSelected: dx === 'Hepatocellular carcinoma' && v.hccGrade === 'Poorly differentiated',
      choosePatch: { dx: 'Hepatocellular carcinoma', hccGrade: 'Poorly differentiated' },
      criteria: [
        { label: 'Arginase-1+ or Glypican-3+', state: pos('Arginase-1', 'Glypican-3', 'HepPar-1') ? 1 : (neg('Arginase-1') && neg('Glypican-3') && neg('HepPar-1') ? -1 : 0) },
        { label: 'CK20\u2212 / TTF-1\u2212 / PAX8\u2212 / HMB45\u2212', state: pos('CK20', 'PAX8', 'HMB45', 'SOX10') ? -1 : (neg('CK20', 'CK7') ? 1 : 0) },
      ],
    },
    {
      id: 'liv_flc',
      group: 'hepatocellular',
      entity: 'Fibrolamellar carcinoma',
      gradeLabel: 'Non-cirrhotic liver \u00b7 Oncocytic cells, pale bodies, CK7+ & CD68+ (DNAJB1-PRKACA)',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Fibrolamellar carcinoma' },
      isSelected: dx === 'Fibrolamellar carcinoma',
      choosePatch: { dx: 'Fibrolamellar carcinoma' },
      criteria: [
        { label: 'HepPar-1+ / Arginase-1+', state: pos('HepPar-1', 'Arginase-1') ? 1 : 0 },
        { label: 'Co-expression of CK7+ and CD68+', state: pos('CK7') && pos('CD68') ? 1 : (neg('CK7') || neg('CD68') ? -1 : 0) },
        { label: 'Non-cirrhotic background liver', state: Array.isArray(v.bgFindings) && v.bgFindings.includes('Cirrhosis') ? -1 : 0 },
      ],
    },
    {
      id: 'liv_fnh',
      group: 'hepatocellular',
      entity: 'Focal nodular hyperplasia (FNH)',
      gradeLabel: 'Benign \u00b7 Fibrous septa with thick-walled arteries, ductular reaction & map-like GS',
      atlasTarget: { fieldId: 'reticulin', groupHeading: 'Glutamine synthetase' },
      isSelected: dx === 'Focal nodular hyperplasia',
      choosePatch: { dx: 'Focal nodular hyperplasia', gs: 'Map-like', reticulin: 'Retained' },
      criteria: [
        { label: 'Map-like glutamine synthetase', state: v.gs === 'Map-like' ? 1 : (v.gs && v.gs !== 'Map-like' ? -1 : 0) },
        { label: 'Retained reticulin framework', state: v.reticulin === 'Retained' ? 1 : (v.reticulin === 'Lost' ? -1 : 0) },
        { label: 'Glypican-3\u2212 & nuclear beta-catenin\u2212', state: pos('Glypican-3') || v.betaCatenin === 'Nuclear staining' ? -1 : (neg('Glypican-3') ? 1 : 0) },
      ],
    },
    {
      id: 'liv_hca_hnf1a',
      group: 'hepatocellular',
      entity: 'Hepatocellular adenoma \u2014 HNF1A-inactivated',
      gradeLabel: 'WHO 6e \u00b7 Marked steatosis, unpaired arteries & diffuse LFABP loss',
      atlasTarget: { fieldId: 'hcaSubtype', groupHeading: 'HNF1A-inactivated' },
      isSelected: dx === 'Hepatocellular adenoma' && v.hcaSubtype === 'HNF1A-inactivated',
      choosePatch: { dx: 'Hepatocellular adenoma', hcaSubtype: 'HNF1A-inactivated' },
      criteria: [
        { label: 'Loss of LFABP expression', state: neg('LFABP') ? 1 : (pos('LFABP') ? -1 : 0) },
        { label: 'Retained reticulin & no nuclear beta-catenin', state: v.reticulin === 'Lost' || v.betaCatenin === 'Nuclear staining' ? -1 : (v.reticulin === 'Retained' ? 1 : 0) },
      ],
    },
    {
      id: 'liv_hca_infl',
      group: 'hepatocellular',
      entity: 'Hepatocellular adenoma \u2014 Inflammatory',
      gradeLabel: 'WHO 6e \u00b7 Sinusoidal telangiectasia, ductular reaction & diffuse SAA+/CRP+',
      atlasTarget: { fieldId: 'hcaSubtype', groupHeading: 'Inflammatory' },
      isSelected: dx === 'Hepatocellular adenoma' && ['Inflammatory', 'Beta-catenin-activated inflammatory'].includes(v.hcaSubtype),
      choosePatch: { dx: 'Hepatocellular adenoma', hcaSubtype: (v.gs === 'Diffuse strong' || v.betaCatenin === 'Nuclear staining') ? 'Beta-catenin-activated inflammatory' : 'Inflammatory' },
      criteria: [
        { label: 'Diffuse strong SAA+ or CRP+', state: pos('SAA', 'CRP') ? 1 : (neg('SAA') && neg('CRP') ? -1 : 0) },
        { label: 'Retained reticulin framework', state: v.reticulin === 'Lost' ? -1 : (v.reticulin === 'Retained' ? 1 : 0) },
      ],
    },
    {
      id: 'liv_hca_bcat',
      group: 'hepatocellular',
      entity: 'Hepatocellular adenoma \u2014 Beta-catenin-activated (exon 3)',
      gradeLabel: 'WHO 6e high malignancy risk \u00b7 Diffuse homogeneous GS & nuclear beta-catenin',
      atlasTarget: { fieldId: 'hcaSubtype', groupHeading: 'Beta-catenin-activated' },
      isSelected: dx === 'Hepatocellular adenoma' && v.hcaSubtype === 'Beta-catenin-activated, exon 3',
      choosePatch: { dx: 'Hepatocellular adenoma', hcaSubtype: 'Beta-catenin-activated, exon 3', gs: v.gs || 'Diffuse strong' },
      criteria: [
        { label: 'Diffuse strong GS or nuclear beta-catenin', state: v.gs === 'Diffuse strong' || v.betaCatenin === 'Nuclear staining' ? 1 : (v.gs === 'Negative' ? -1 : 0) },
        { label: 'Intact reticulin (no frank HCC transition)', state: v.reticulin === 'Lost' ? -1 : (v.reticulin === 'Retained' ? 1 : 0) },
      ],
    },
    {
      id: 'liv_hgdn',
      group: 'hepatocellular',
      entity: 'High-grade dysplastic nodule',
      gradeLabel: 'Cirrhotic liver \u00b7 Small cell change, retained reticulin & <2/3 HCC panel',
      atlasTarget: { fieldId: 'hccGrade', groupHeading: 'Well differentiated' },
      isSelected: dx === 'High-grade dysplastic nodule',
      choosePatch: { dx: 'High-grade dysplastic nodule' },
      criteria: [
        { label: 'Retained / focally reduced reticulin (not lost)', state: v.reticulin === 'Lost' ? -1 : (v.reticulin === 'Retained' ? 1 : 0) },
        { label: '<2 of Glypican-3, HSP70 and diffuse strong GS', state: hcc3Count >= 2 ? -1 : 1 },
      ],
    },

    // ==================== 2. BILIARY & GI METASTASES (5 cards) ====================
    {
      id: 'liv_icca',
      group: 'biliary_met_gi',
      entity: 'Intrahepatic cholangiocarcinoma (iCCA)',
      gradeLabel: 'CK7+/CK19+ \u00b7 Conserve core tissue for FGFR2 fusion & IDH1 testing (RCPath G050)',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Intrahepatic cholangiocarcinoma' },
      isSelected: dx === 'Intrahepatic cholangiocarcinoma' || dx === 'Adenocarcinoma, intrahepatic or metastatic',
      choosePatch: { dx: 'Intrahepatic cholangiocarcinoma' },
      criteria: [
        { label: 'CK7+ / CK19+ glandular differentiation', state: pos('CK7', 'CK19') ? 1 : (neg('CK7') ? -1 : 0) },
        { label: 'SATB2\u2212 / TTF-1\u2212 / PAX8\u2212 / GATA3\u2212 / NKX3.1\u2212', state: pos('SATB2', 'TTF-1', 'PAX8', 'GATA3', 'NKX3.1') ? -1 : (neg('TTF-1', 'SATB2', 'CK20') ? 1 : 0) },
      ],
    },
    {
      id: 'liv_chcc_cca',
      group: 'biliary_met_gi',
      entity: 'Combined hepatocellular-cholangiocarcinoma',
      gradeLabel: 'ICCR / WHO 5e \u00b7 Intimately admixed hepatocytic & glandular components on H&E',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Intrahepatic cholangiocarcinoma' },
      isSelected: dx === 'Combined hepatocellular-cholangiocarcinoma',
      choosePatch: { dx: 'Combined hepatocellular-cholangiocarcinoma' },
      criteria: [
        { label: 'Hepatocytic component (HepPar-1+ / Arginase-1+)', state: pos('HepPar-1', 'Arginase-1') ? 1 : 0 },
        { label: 'Biliary component (CK7+ / CK19+ / Ber-EP4+)', state: pos('CK7', 'CK19', 'Ber-EP4') ? 1 : 0 },
      ],
    },
    {
      id: 'liv_bdh',
      group: 'biliary_met_gi',
      entity: 'Bile duct hamartoma (von Meyenburg complex)',
      gradeLabel: 'Benign \u00b7 Irregular dilated bile-containing ducts in dense hyalinised stroma',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Bile duct hamartoma' },
      isSelected: dx === 'Bile duct hamartoma' || dx === 'Bile duct adenoma',
      choosePatch: { dx: 'Bile duct hamartoma' },
      criteria: [
        { label: 'Bland CK7+/CK19+ biliary epithelium without atypia', state: pos('CK7', 'CK19') ? 1 : 0 },
        { label: 'Negative site metastasis TFs (CDX2\u2212 / TTF-1\u2212)', state: pos('CDX2', 'SATB2', 'TTF-1') ? -1 : 0 },
      ],
    },
    {
      id: 'liv_met_crc',
      group: 'biliary_met_gi',
      entity: 'Metastatic colorectal adenocarcinoma',
      gradeLabel: 'CK7\u2212 / CK20+ / CDX2+ / SATB2+ \u00b7 Cribriform glands with dirty necrosis',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Metastatic colorectal adenocarcinoma' },
      isSelected: dx === 'Metastatic adenocarcinoma' && v.primarySite === 'Colorectal',
      choosePatch: { dx: 'Metastatic adenocarcinoma', primarySite: 'Colorectal' },
      criteria: [
        { label: 'CK7\u2212 / CK20+ coordinate', state: cup.quadrant === 'CK7\u2212/CK20+' ? 1 : (pos('CK7') && neg('CK20') ? -1 : 0) },
        { label: 'CDX2+ and/or SATB2+', state: pos('CDX2', 'SATB2') ? 1 : (neg('CDX2') && neg('SATB2') ? -1 : 0) },
      ],
    },
    {
      id: 'liv_met_pb',
      group: 'biliary_met_gi',
      entity: 'Metastatic pancreatobiliary / upper GI adenocarcinoma',
      gradeLabel: 'CK7+ / CK20\u00b1 / Claudin 18\u00b1 / SATB2\u2212 \u00b7 Correlate imaging vs iCCA',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Intrahepatic cholangiocarcinoma' },
      isSelected: dx === 'Metastatic adenocarcinoma' && ['Pancreatobiliary', 'Pancreatic', 'Upper gastrointestinal'].includes(v.primarySite),
      choosePatch: { dx: 'Metastatic adenocarcinoma', primarySite: 'Pancreatobiliary' },
      criteria: [
        { label: 'CK7+ (with CK20+ or CK20\u2212)', state: pos('CK7') ? 1 : (neg('CK7') ? -1 : 0) },
        { label: 'SATB2\u2212 / TTF-1\u2212 / PAX8\u2212 / GATA3\u2212', state: pos('SATB2', 'TTF-1', 'PAX8', 'GATA3') ? -1 : (neg('SATB2', 'TTF-1', 'PAX8') ? 1 : 0) },
      ],
    },

    // ==================== 3. EXTRA-GI METASTASES (6 cards) ====================
    {
      id: 'liv_met_lung',
      group: 'met_extra_gi',
      entity: 'Metastatic lung adenocarcinoma',
      gradeLabel: 'CK7+ / CK20\u2212 / TTF-1+ / Napsin A+ (PAX8\u2212)',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Metastatic colorectal adenocarcinoma' },
      isSelected: dx === 'Metastatic adenocarcinoma' && v.primarySite === 'Lung',
      choosePatch: { dx: 'Metastatic adenocarcinoma', primarySite: 'Lung' },
      criteria: [
        { label: 'TTF-1+ and/or Napsin A+', state: pos('TTF-1', 'Napsin A') ? 1 : (neg('TTF-1') && neg('Napsin A') ? -1 : 0) },
        { label: 'PAX8\u2212 / Thyroglobulin\u2212', state: pos('PAX8', 'Thyroglobulin') ? -1 : (pos('CK7') ? 1 : 0) },
      ],
    },
    {
      id: 'liv_met_breast',
      group: 'met_extra_gi',
      entity: 'Metastatic breast carcinoma',
      gradeLabel: 'CK7+ / CK20\u2212 / GATA3+ / ER+ / PR\u00b1 / GCDFP-15\u00b1',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Metastatic colorectal adenocarcinoma' },
      isSelected: dx === 'Metastatic adenocarcinoma' && v.primarySite === 'Breast',
      choosePatch: { dx: 'Metastatic adenocarcinoma', primarySite: 'Breast' },
      criteria: [
        { label: 'GATA3+ / GCDFP-15+ / ER+', state: pos('GATA3', 'GCDFP-15', 'ER') ? 1 : (neg('GATA3') && neg('ER') ? -1 : 0) },
        { label: 'PAX8\u2212 & p40\u2212', state: pos('PAX8', 'p40') ? -1 : (pos('CK7') ? 1 : 0) },
      ],
    },
    {
      id: 'liv_met_mullerian',
      group: 'met_extra_gi',
      entity: 'Metastatic tubo-ovarian / endometrial carcinoma',
      gradeLabel: 'CK7+ / PAX8+ \u00b7 WT1+ (serous) vs WT1\u2212/ER+ (endometrioid)',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Metastatic colorectal adenocarcinoma' },
      isSelected: dx === 'Metastatic adenocarcinoma' && ['Ovarian', 'Endometrial'].includes(v.primarySite),
      choosePatch: { dx: 'Metastatic adenocarcinoma', primarySite: neg('WT1') && pos('ER') ? 'Endometrial' : 'Ovarian' },
      criteria: [
        { label: 'PAX8+ with CK7+', state: pos('PAX8') ? 1 : (neg('PAX8') ? -1 : 0) },
        { label: 'WT1+ or ER+ (TTF-1\u2212 / CA-IX\u2212)', state: pos('TTF-1', 'CA-IX') ? -1 : (pos('WT1', 'ER') ? 1 : 0) },
      ],
    },
    {
      id: 'liv_met_prostate',
      group: 'met_extra_gi',
      entity: 'Metastatic prostatic adenocarcinoma',
      gradeLabel: 'CK7\u2212 / CK20\u2212 / NKX3.1+ / PSA+',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Metastatic colorectal adenocarcinoma' },
      isSelected: dx === 'Metastatic adenocarcinoma' && v.primarySite === 'Prostatic',
      choosePatch: { dx: 'Metastatic adenocarcinoma', primarySite: 'Prostatic' },
      criteria: [
        { label: 'NKX3.1+ and/or PSA+', state: pos('NKX3.1', 'PSA') ? 1 : (neg('NKX3.1') && neg('PSA') ? -1 : 0) },
        { label: 'CK7\u2212 / CK20\u2212 / GATA3\u2212', state: pos('GATA3', 'p63') ? -1 : (cup.quadrant === 'CK7\u2212/CK20\u2212' ? 1 : 0) },
      ],
    },
    {
      id: 'liv_met_rcc',
      group: 'met_extra_gi',
      entity: 'Metastatic renal cell carcinoma',
      gradeLabel: 'PAX8+ / CA-IX+ / CD10+ / AMACR\u00b1 (HepPar-1\u2212 / HMB45\u2212)',
      atlasTarget: { fieldId: 'dx', groupHeading: 'PEComa' },
      isSelected: v.primarySite === 'Renal',
      choosePatch: { dx: 'Metastatic carcinoma (specify type)', carcinomaType: 'renal cell carcinoma', primarySite: 'Renal' },
      criteria: [
        { label: 'PAX8+ & CA-IX+', state: pos('PAX8') && pos('CA-IX') ? 1 : (neg('PAX8') ? -1 : 0) },
        { label: 'WT1\u2212 / TTF-1\u2212 / HepPar-1\u2212', state: pos('WT1', 'TTF-1', 'HepPar-1', 'HMB45') ? -1 : (pos('PAX8') ? 1 : 0) },
      ],
    },
    {
      id: 'liv_met_uro_scc',
      group: 'met_extra_gi',
      entity: 'Metastatic urothelial / squamous cell carcinoma',
      gradeLabel: 'Urothelial: GATA3+/p63+/CK7+/CK20+ \u00b7 Squamous: p40+/CK5/6+/CK7\u2212',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Intrahepatic cholangiocarcinoma' },
      isSelected: dx === 'Metastatic carcinoma (specify type)' && (v.primarySite === 'Urothelial' || /squamous|urothelial/i.test(v.carcinomaType || '')),
      choosePatch: pos('GATA3')
        ? { dx: 'Metastatic carcinoma (specify type)', carcinomaType: 'urothelial carcinoma', primarySite: 'Urothelial' }
        : { dx: 'Metastatic carcinoma (specify type)', carcinomaType: 'squamous cell carcinoma' },
      criteria: [
        { label: 'p40+ / p63+ / CK5/6+', state: pos('p40', 'p63', 'CK5/6') ? 1 : (neg('p40') && neg('p63') ? -1 : 0) },
        { label: 'ER\u2212 / TTF-1\u2212 / PAX8\u2212', state: pos('ER', 'TTF-1', 'PAX8') ? -1 : 0 },
      ],
    },

    // ==================== 4. NEUROENDOCRINE (2 cards) ====================
    {
      id: 'liv_net',
      group: 'neuroendocrine',
      entity: 'Metastatic well-differentiated neuroendocrine tumour (NET)',
      gradeLabel: 'WHO 6e \u00b7 \u22652 NE markers (Synaptophysin, Chromogranin A, INSM1) + Ki-67 G1 <3% / G2 3\u201320% / G3 >20%',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Metastatic colorectal adenocarcinoma' },
      isSelected: dx === 'Metastatic neuroendocrine tumour',
      choosePatch: {
        dx: 'Metastatic neuroendocrine tumour',
        netGrade: ki67 !== null ? (ki67 < 3 ? 'Grade 1' : ki67 <= 20 ? 'Grade 2' : 'Grade 3') : (v.netGrade || 'Grade 2'),
      },
      criteria: [
        { label: '\u22652 NE markers+ (Synaptophysin, Chromogranin A, INSM1)', state: ['Synaptophysin', 'Chromogranin A', 'INSM1'].filter((m) => pos(m)).length >= 2 ? 1 : (neg('Synaptophysin') && neg('Chromogranin A') ? -1 : 0) },
        { label: 'Organoid morphology & Ki-67 index recorded (SSTR2A+)', state: ki67 !== null || pos('SSTR2A') ? 1 : 0 },
      ],
    },
    {
      id: 'liv_nec',
      group: 'neuroendocrine',
      entity: 'Metastatic neuroendocrine carcinoma (Small cell / Large cell NEC)',
      gradeLabel: 'WHO 6e \u00b7 High-grade sheet/moulding cytology, brisk mitoses/necrosis & Ki-67 >20% (typically >55%)',
      atlasTarget: { fieldId: 'hccGrade', groupHeading: 'Poorly differentiated' },
      isSelected: dx === 'Metastatic neuroendocrine carcinoma',
      choosePatch: { dx: 'Metastatic neuroendocrine carcinoma', necType: v.necType || 'Small cell' },
      criteria: [
        { label: 'Synaptophysin+ / Chromogranin A+ / INSM1+', state: pos('Synaptophysin', 'Chromogranin A', 'INSM1') ? 1 : (neg('Synaptophysin') && neg('Chromogranin A') ? -1 : 0) },
        { label: 'Ki-67 >20% (typically >55%)', state: ki67 !== null ? (ki67 > 20 ? 1 : -1) : 0 },
      ],
    },

    // ==================== 5. VASCULAR & MESENCHYMAL (8 cards) ====================
    {
      id: 'liv_ehe',
      group: 'vascular_mesenchymal',
      entity: 'Epithelioid haemangioendothelioma (EHE)',
      gradeLabel: 'Myxohyaline stroma & blister cells \u00b7 ERG+/CD31+/CD34+ with CAMTA1 or TFE3 (may express CK!)',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Epithelioid haemangioendothelioma' },
      isSelected: dx === 'Epithelioid haemangioendothelioma',
      choosePatch: { dx: 'Epithelioid haemangioendothelioma' },
      criteria: [
        { label: 'Endothelial markers+ (ERG, CD31, CD34)', state: pos('ERG', 'CD31', 'CD34') ? 1 : (neg('ERG') && neg('CD31') ? -1 : 0) },
        { label: 'CAMTA1+ or TFE3+', state: pos('CAMTA1', 'TFE3') ? 1 : 0 },
      ],
    },
    {
      id: 'liv_pecoma',
      group: 'vascular_mesenchymal',
      entity: 'PEComa (epithelioid angiomyolipoma)',
      gradeLabel: 'HCC mimic \u00b7 HMB45+, Melan-A+, Cathepsin K+, SMA+; HepPar-1\u2212 & AE1/AE3\u2212',
      atlasTarget: { fieldId: 'dx', groupHeading: 'PEComa' },
      isSelected: dx === 'PEComa (epithelioid angiomyolipoma)',
      choosePatch: { dx: 'PEComa (epithelioid angiomyolipoma)' },
      criteria: [
        { label: 'HMB45+, Melan-A+ or Cathepsin K+', state: pos('HMB45', 'Melan-A', 'Cathepsin K') ? 1 : (neg('HMB45') && neg('Melan-A') ? -1 : 0) },
        { label: 'HepPar-1\u2212 & AE1/AE3\u2212', state: pos('HepPar-1', 'Arginase-1', 'AE1/AE3') ? -1 : (neg('HepPar-1', 'AE1/AE3') ? 1 : 0) },
      ],
    },
    {
      id: 'liv_haemangioma',
      group: 'vascular_mesenchymal',
      entity: 'Cavernous haemangioma',
      gradeLabel: 'Benign \u00b7 Dilated vascular channels lined by bland single endothelial layer',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Epithelioid haemangioendothelioma' },
      isSelected: dx === 'Haemangioma',
      choosePatch: { dx: 'Haemangioma' },
      criteria: [
        { label: 'Bland endothelial lining (ERG/CD31/CD34+)', state: pos('ERG', 'CD31', 'CD34') ? 1 : 0 },
        { label: 'CAMTA1\u2212 & low Ki-67', state: pos('CAMTA1') || (ki67 !== null && ki67 > 10) ? -1 : 0 },
      ],
    },
    {
      id: 'liv_angiosarc',
      group: 'vascular_mesenchymal',
      entity: 'Hepatic angiosarcoma',
      gradeLabel: 'Sinusoidal dissection, marked endothelial pleomorphism & ERG+/CD31+',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Epithelioid haemangioendothelioma' },
      isSelected: dx === 'Angiosarcoma',
      choosePatch: { dx: 'Angiosarcoma' },
      criteria: [
        { label: 'ERG+ / CD31+ malignant endothelial cells', state: pos('ERG', 'CD31') ? 1 : (neg('ERG') && neg('CD31') ? -1 : 0) },
        { label: 'CAMTA1\u2212 (separates from EHE)', state: pos('CAMTA1') ? -1 : 0 },
      ],
    },
    {
      id: 'liv_gist',
      group: 'vascular_mesenchymal',
      entity: 'Metastatic gastrointestinal stromal tumour (GIST)',
      gradeLabel: 'Spindle / epithelioid \u00b7 DOG1+ & CD117+ (assess SDHB if epithelioid gastric)',
      atlasTarget: { fieldId: 'dx', groupHeading: 'PEComa' },
      isSelected: dx === 'Metastatic gastrointestinal stromal tumour',
      choosePatch: { dx: 'Metastatic gastrointestinal stromal tumour' },
      criteria: [
        { label: 'DOG1+ and/or CD117+', state: pos('DOG1', 'CD117') ? 1 : (neg('DOG1') && neg('CD117') ? -1 : 0) },
        { label: 'AE1/AE3\u2212 & SOX10\u2212', state: pos('AE1/AE3', 'SOX10') ? -1 : (neg('AE1/AE3') ? 1 : 0) },
      ],
    },
    {
      id: 'liv_melanoma',
      group: 'vascular_mesenchymal',
      entity: 'Metastatic melanoma',
      gradeLabel: 'Cutaneous or uveal \u00b7 SOX10+, S100+, Melan-A+, HMB45+, PRAME+; AE1/AE3\u2212',
      atlasTarget: { fieldId: 'dx', groupHeading: 'PEComa' },
      isSelected: dx === 'Metastatic melanoma',
      choosePatch: { dx: 'Metastatic melanoma' },
      criteria: [
        { label: 'SOX10+ / S100+ with Melan-A+ or HMB45+', state: pos('SOX10', 'S100') && pos('Melan-A', 'HMB45', 'PRAME') ? 1 : (pos('SOX10', 'S100', 'Melan-A', 'HMB45') ? 1 : (neg('SOX10') && neg('S100') ? -1 : 0)) },
        { label: 'AE1/AE3\u2212 & HepPar-1\u2212', state: pos('AE1/AE3', 'HepPar-1') ? -1 : (neg('AE1/AE3') ? 1 : 0) },
      ],
    },
    {
      id: 'liv_sft',
      group: 'vascular_mesenchymal',
      entity: 'Solitary fibrous tumour (SFT)',
      gradeLabel: 'Patternless spindle cell tumour, staghorn vessels & nuclear STAT6+',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Epithelioid haemangioendothelioma' },
      isSelected: dx === 'Solitary fibrous tumour',
      choosePatch: { dx: 'Solitary fibrous tumour' },
      criteria: [
        { label: 'Nuclear STAT6+ (& CD34+)', state: pos('STAT6') ? 1 : (neg('STAT6') ? -1 : 0) },
        { label: 'DOG1\u2212 & CD117\u2212', state: pos('DOG1', 'CD117') ? -1 : 0 },
      ],
    },
    {
      id: 'liv_imt',
      group: 'vascular_mesenchymal',
      entity: 'Inflammatory myofibroblastic tumour (IMT)',
      gradeLabel: 'Myofibroblastic spindle cells, lymphoplasmacytic infiltrate & ALK+ (or ROS1+)',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Epithelioid haemangioendothelioma' },
      isSelected: dx === 'Inflammatory myofibroblastic tumour',
      choosePatch: { dx: 'Inflammatory myofibroblastic tumour' },
      criteria: [
        { label: 'ALK+ or ROS1+ (& SMA\u00b1)', state: pos('ALK', 'ROS1') ? 1 : 0 },
        { label: 'DOG1\u2212 & STAT6\u2212', state: pos('DOG1', 'STAT6') ? -1 : 0 },
      ],
    },
  ];

  return groupId === 'all' ? cards : cards.filter((c) => c.group === groupId);
}

function deriveLiverSyncCandidate(v, cup, ihcMap, ki67) {
  const stOf = (n) => ihcMap[canonMarker(n)] || null;
  const pos = (...ns) => ns.some((n) => ['pos', 'focal', 'weak'].includes(stOf(n)));
  const neg = (...ns) => ns.some((n) => stOf(n) === 'neg' || stOf(n) === 'lost');

  if (pos('ERG', 'CD31') && pos('CAMTA1', 'TFE3')) {
    return { label: 'Epithelioid haemangioendothelioma', patch: { dx: 'Epithelioid haemangioendothelioma' } };
  }
  if (pos('HMB45', 'Cathepsin K') && !pos('SOX10', 'S100') && (neg('HepPar-1', 'AE1/AE3') || pos('Cathepsin K'))) {
    return { label: 'PEComa', patch: { dx: 'PEComa (epithelioid angiomyolipoma)' } };
  }
  if (pos('STAT6')) {
    return { label: 'Solitary fibrous tumour', patch: { dx: 'Solitary fibrous tumour' } };
  }
  if (pos('ALK', 'ROS1') && !pos('CK7', 'TTF-1', 'CD30')) {
    return { label: 'Inflammatory myofibroblastic tumour', patch: { dx: 'Inflammatory myofibroblastic tumour' } };
  }
  if (pos('DOG1', 'CD117') && !pos('AE1/AE3', 'CK7', 'CK20')) {
    return { label: 'Metastatic GIST', patch: { dx: 'Metastatic gastrointestinal stromal tumour' } };
  }
  if (pos('SOX10', 'S100') && pos('Melan-A', 'HMB45', 'PRAME') && !pos('AE1/AE3', 'CK7')) {
    return { label: 'Metastatic melanoma', patch: { dx: 'Metastatic melanoma' } };
  }
  const neCount = ['Synaptophysin', 'Chromogranin A', 'INSM1'].filter((m) => pos(m)).length;
  if (neCount >= 2) {
    if (ki67 !== null && ki67 > 55) {
      return { label: 'Metastatic NEC', patch: { dx: 'Metastatic neuroendocrine carcinoma' } };
    }
    const netGrade = ki67 !== null ? (ki67 < 3 ? 'Grade 1' : ki67 <= 20 ? 'Grade 2' : 'Grade 3') : (v.netGrade || 'Grade 2');
    return { label: `Metastatic NET (${netGrade})`, patch: { dx: 'Metastatic neuroendocrine tumour', netGrade } };
  }
  if (v.gs === 'Map-like' && v.reticulin !== 'Lost' && !pos('Glypican-3')) {
    return { label: 'Focal nodular hyperplasia', patch: { dx: 'Focal nodular hyperplasia' } };
  }
  if (pos('HepPar-1', 'Arginase-1')) {
    const hcc3 = [pos('Glypican-3'), pos('HSP70'), v.gs === 'Diffuse strong'].filter(Boolean).length;
    if (v.reticulin === 'Lost' || hcc3 >= 2 || v.cd34 === 'Diffuse sinusoidal') {
      return { label: 'Hepatocellular carcinoma', patch: { dx: 'Hepatocellular carcinoma' } };
    }
  }
  if (cup.topCandidate && cup.topCandidate.liverMap && cup.topCandidate.score >= 4) {
    const lm = cup.topCandidate.liverMap;
    return {
      label: `${lm.dx}${lm.primarySite ? ` (${lm.primarySite})` : ''}`,
      patch: lm,
    };
  }
  return null;
}

export function deriveLiverLesion(values = {}) {
  const v = values || {};
  const dx = v.dx || 'Metastatic adenocarcinoma';
  const cores = num(v.cores);
  const coreLength = num(v.coreLength);
  const ihcMap = extractLiverIhcMap(v);
  const cup = deriveCupCoordinate(ihcMap);
  const parsedIhc = parseIhc(v.ihc);
  const ki67 = num(v.ki67) ?? parsedIhc.ki67;
  const stOf = (n) => ihcMap[canonMarker(n)] || null;
  const pos = (...ns) => ns.some((n) => ['pos', 'focal', 'weak'].includes(stOf(n)));
  const neg = (...ns) => ns.some((n) => stOf(n) === 'neg' || stOf(n) === 'lost');

  const isHepBranch = HEPATOCELLULAR.includes(dx) || pos('HepPar-1', 'Arginase-1');
  const isNeBranch = ['Metastatic neuroendocrine tumour', 'Metastatic neuroendocrine carcinoma'].includes(dx)
    || ['Synaptophysin', 'Chromogranin A', 'INSM1'].filter((m) => pos(m)).length >= 2;
  const isMesenchBranch = LIVER_VASC_MESENCH.includes(dx)
    || ((pos('ERG', 'CD31', 'CAMTA1', 'HMB45', 'Cathepsin K', 'DOG1', 'CD117', 'SOX10', 'STAT6')) && !pos('CK7', 'CK20', 'HepPar-1', 'Arginase-1'));
  const isNonNeoplastic = LIVER_NON_NEOPLASTIC.includes(dx);

  // Gate 1: Targeted Core Adequacy & Lineage Gate
  const gate1Settled = cores !== null && coreLength !== null && Boolean(v.dx) && !['Necrotic tissue only', 'Non-lesional liver only'].includes(dx);
  const coreSummaryBits = [];
  if (cores !== null) coreSummaryBits.push(`${cores} core${cores === 1 ? '' : 's'}`);
  if (coreLength !== null) coreSummaryBits.push(`${coreLength} mm`);
  coreSummaryBits.push(`non-lesional liver: ${(v.nonLesional || 'Present').toLowerCase()}`);

  const lineageLabel = isHepBranch ? 'Primary Hepatocellular'
    : isNeBranch ? 'Neuroendocrine (NET / NEC)'
      : isMesenchBranch ? 'Mesenchymal / Vascular / Melanoma / GIST'
        : isNonNeoplastic ? 'Non-neoplastic / Unsampled'
          : 'Cholangiocarcinoma / Metastatic Adenocarcinoma (CUP)';

  const step1 = {
    id: 'lesion_family',
    title: '1. Targeted Core Adequacy & Lineage Gate',
    state: gate1Settled ? 'settled' : 'next',
    summary: `${coreSummaryBits.join(' \u00b7 ')} \u2192 Active branch: ${lineageLabel} (${dx}).`,
    rule: ['Necrotic tissue only', 'Non-lesional liver only'].includes(dx)
      ? 'No viable lesional tissue represented: RCPath G050 requires examining deeper levels before issuing a non-representative report.'
      : 'RCPath G050 section 10.4: record core count, aggregate core length (mm) and whether non-lesional parenchyma is included alongside lineage screening.',
    quickField: 'dx',
    jumpField: 'coreLength',
    quickPills: [
      makeQuickPill({
        id: 'fam_hcc',
        label: 'Hepatocellular (HCC)',
        active: dx === 'Hepatocellular carcinoma',
        values: v,
        buildPatch: () => ({ dx: 'Hepatocellular carcinoma' }),
      }),
      makeQuickPill({
        id: 'fam_met_adeno',
        label: 'Metastatic Adenocarcinoma',
        active: dx === 'Metastatic adenocarcinoma',
        values: v,
        buildPatch: () => ({ dx: 'Metastatic adenocarcinoma' }),
      }),
      makeQuickPill({
        id: 'fam_icca',
        label: 'Cholangiocarcinoma (iCCA)',
        active: dx === 'Intrahepatic cholangiocarcinoma',
        values: v,
        buildPatch: () => ({ dx: 'Intrahepatic cholangiocarcinoma' }),
      }),
      makeQuickPill({
        id: 'fam_net',
        label: 'Metastatic NET',
        active: dx === 'Metastatic neuroendocrine tumour',
        values: v,
        buildPatch: () => ({ dx: 'Metastatic neuroendocrine tumour' }),
      }),
      makeQuickPill({
        id: 'heppar_pos',
        label: 'HepPar-1+',
        active: pos('HepPar-1'),
        values: v,
        buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'HepPar-1', 'pos'),
      }),
      makeQuickPill({
        id: 'arg1_pos',
        label: 'Arginase-1+',
        active: pos('Arginase-1'),
        values: v,
        buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'Arginase-1', 'pos'),
      }),
    ],
  };

  // Gate 2: Hepatocellular Panel Gate OR CK7 x CK20 Quadrant Gate
  const hcc3Count = [pos('Glypican-3'), pos('HSP70'), v.gs === 'Diffuse strong'].filter(Boolean).length;
  let step2;
  if (isHepBranch) {
    let derivedHca = '';
    if (neg('LFABP')) derivedHca = 'HNF1A-inactivated';
    else if (pos('SAA', 'CRP') && (v.gs === 'Diffuse strong' || v.betaCatenin === 'Nuclear staining')) derivedHca = 'Beta-catenin-activated inflammatory';
    else if (pos('SAA', 'CRP')) derivedHca = 'Inflammatory';
    else if (v.gs === 'Diffuse strong' || v.betaCatenin === 'Nuclear staining') derivedHca = 'Beta-catenin-activated, exon 3';
    else if (v.gs === 'Patchy' || v.gs === 'Diffuse heterogeneous (starry sky)') derivedHca = 'Beta-catenin-activated, exon 7/8';
    else if (pos('ASS1', 'PTGDS')) derivedHca = 'Sonic hedgehog';

    let hepSettled = false;
    if (dx === 'Hepatocellular carcinoma') {
      hepSettled = v.reticulin === 'Lost' || hcc3Count >= 2 || (v.hccGrade !== 'Well differentiated' && pos('HepPar-1', 'Arginase-1', 'Glypican-3'));
    } else if (dx === 'Focal nodular hyperplasia') {
      hepSettled = v.gs === 'Map-like';
    } else if (dx === 'Hepatocellular adenoma') {
      hepSettled = Boolean(v.gs) && Boolean(v.hcaSubtype && v.hcaSubtype !== 'Not determined');
    } else if (dx === 'Fibrolamellar carcinoma') {
      hepSettled = pos('CK7') && pos('CD68');
    } else {
      hepSettled = Boolean(v.reticulin || v.gs);
    }

    const hepPills = [
      makeQuickPill({
        id: 'gpc3_pos',
        label: 'Glypican-3+',
        active: pos('Glypican-3'),
        values: v,
        buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'Glypican-3', 'pos'),
      }),
      makeQuickPill({
        id: 'hsp70_pos',
        label: 'HSP70+',
        active: pos('HSP70'),
        values: v,
        buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'HSP70', 'pos'),
      }),
      makeQuickPill({
        id: 'gs_diffuse',
        label: 'GS: Diffuse strong',
        active: v.gs === 'Diffuse strong',
        values: v,
        buildPatch: (cur) => ({ gs: cur.gs === 'Diffuse strong' ? '' : 'Diffuse strong' }),
      }),
      makeQuickPill({
        id: 'retic_lost',
        label: 'Reticulin: Lost',
        active: v.reticulin === 'Lost',
        values: v,
        buildPatch: (cur) => ({ reticulin: cur.reticulin === 'Lost' ? '' : 'Lost' }),
      }),
      makeQuickPill({
        id: 'cd34_diff',
        label: 'CD34: Diffuse sinusoidal',
        active: v.cd34 === 'Diffuse sinusoidal',
        values: v,
        buildPatch: (cur) => ({ cd34: cur.cd34 === 'Diffuse sinusoidal' ? '' : 'Diffuse sinusoidal' }),
      }),
      makeQuickPill({
        id: 'gs_maplike',
        label: 'Map-like GS (FNH)',
        active: v.gs === 'Map-like',
        values: v,
        buildPatch: (cur) => ({
          dx: 'Focal nodular hyperplasia',
          gs: cur.gs === 'Map-like' ? '' : 'Map-like',
          reticulin: cur.reticulin || 'Retained',
        }),
      }),
      makeQuickPill({
        id: 'hca_lfabp',
        label: 'LFABP\u2212 (HNF1A HCA)',
        active: neg('LFABP'),
        values: v,
        buildPatch: (cur) => ({
          ...toggleLiverLesionIhcPatch(cur, 'LFABP', 'neg'),
          ...(cur.dx === 'Hepatocellular adenoma' ? { hcaSubtype: 'HNF1A-inactivated' } : {}),
        }),
      }),
      makeQuickPill({
        id: 'hca_saa',
        label: 'SAA+ (Inflammatory HCA)',
        active: pos('SAA'),
        values: v,
        buildPatch: (cur) => ({
          ...toggleLiverLesionIhcPatch(cur, 'SAA', 'pos'),
          ...(cur.dx === 'Hepatocellular adenoma' ? { hcaSubtype: 'Inflammatory' } : {}),
        }),
      }),
      makeQuickPill({
        id: 'bcat_nuc',
        label: 'Nuclear Beta-catenin (Exon 3)',
        active: v.betaCatenin === 'Nuclear staining',
        values: v,
        buildPatch: (cur) => ({
          betaCatenin: cur.betaCatenin === 'Nuclear staining' ? '' : 'Nuclear staining',
          ...(cur.dx === 'Hepatocellular adenoma' ? { hcaSubtype: 'Beta-catenin-activated, exon 3' } : {}),
        }),
      }),
      makeQuickPill({
        id: 'hca_ass1',
        label: 'ASS1+ (Sonic hedgehog)',
        active: pos('ASS1'),
        values: v,
        buildPatch: (cur) => ({
          ...toggleLiverLesionIhcPatch(cur, 'ASS1', 'pos'),
          ...(cur.dx === 'Hepatocellular adenoma' ? { hcaSubtype: 'Sonic hedgehog' } : {}),
        }),
      }),
    ];

    step2 = {
      id: 'hepatocellular_gate',
      title: '2. RCPath G050 3-Marker HCC, Map-Like FNH & WHO 6e Adenoma Gate',
      state: hepSettled ? 'settled' : 'next',
      summary: `RCPath 3-marker HCC score: ${hcc3Count}/3 (GPC3, HSP70, diffuse strong GS; target \u22652/3) \u00b7 Reticulin: ${v.reticulin || 'not done'} \u00b7 CD34: ${v.cd34 || 'not done'} \u00b7 GS: ${v.gs || 'not done'}${derivedHca ? ` \u00b7 HCA profile: ${derivedHca}` : ''}.`,
      rule: 'Well-differentiated HCC on a core is supported by reticulin loss or \u22652/3 of Glypican-3, HSP70 and diffuse strong GS. Map-like GS confirms FNH. In HCA, exon 3 beta-catenin activation (diffuse strong GS / nuclear beta-catenin) carries malignant transformation risk, whereas exon 7/8 shows faint/patchy GS.',
      atlasTarget: dx === 'Hepatocellular adenoma'
        ? { fieldId: 'hcaSubtype', groupHeading: 'Beta-catenin-activated' }
        : { fieldId: 'reticulin', groupHeading: 'Reticulin and CD34' },
      jumpField: dx === 'Hepatocellular adenoma' ? 'hcaSubtype' : 'reticulin',
      quickPills: hepPills,
    };
  } else {
    const quadSettled = cup.quadrant !== 'CK7/CK20 pending' || isNeBranch || isMesenchBranch || isNonNeoplastic;
    const isIccaLike = ['Intrahepatic cholangiocarcinoma', 'Adenocarcinoma, intrahepatic or metastatic'].includes(dx)
      || ['Pancreatobiliary', 'Pancreatic', 'Upper gastrointestinal'].includes(v.primarySite)
      || (cup.topSite === 'Pancreatobiliary / Upper GI');

    step2 = {
      id: 'ck7_ck20_grid',
      title: '2. CK7 \u00d7 CK20 Coordinate Quadrant & iCCA Conservation Gate',
      state: quadSettled ? 'settled' : 'next',
      summary: `Coordinate: ${cup.quadrant}${cup.topSite ? ` \u2192 Top candidate: ${cup.topSite}` : (cup.quadrantInfo ? ` \u2192 Typical: ${cup.quadrantInfo.typicalPrimaries.slice(0, 3).join(', ')}` : '')}.`,
      rule: isIccaLike
        ? 'RCPath G050 tissue-conservation warning: IHC cannot reliably separate intrahepatic cholangiocarcinoma from metastatic pancreatobiliary or upper GI adenocarcinoma — keep IHC minimal to conserve core tissue for FGFR2 fusion and IDH1 testing.'
        : 'Classify adenocarcinoma metastases via CK7 \u00d7 CK20 quadrant before targeted second-line organ transcription factors (RCPath G167).',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Intrahepatic cholangiocarcinoma' },
      jumpField: 'ihc',
      quickPills: [
        ...CK7_CK20_QUADRANTS.map((q) => makeQuickPill({
          id: `quad_${q.ck7}_${q.ck20}`,
          label: q.label,
          active: cup.quadrant === q.id,
          values: v,
          buildPatch: (cur) => ({
            ihc: setFreeTextIhcPresetString(cur.ihc, [['CK7', q.ck7], ['CK20', q.ck20]]),
          }),
        })),
        makeQuickPill({
          id: 'icca_ambig',
          label: 'iCCA vs Met Adeno (conserve FGFR2/IDH1)',
          active: dx === 'Adenocarcinoma, intrahepatic or metastatic',
          values: v,
          buildPatch: () => ({ dx: 'Adenocarcinoma, intrahepatic or metastatic' }),
        }),
      ],
    };
  }

  // Gate 3: Organ Transcription-Factor, WHO Ki-67 NET/NEC & Mesenchymal Mimic Gate
  const syncCand = deriveLiverSyncCandidate(v, cup, ihcMap, ki67);
  const needsSync = Boolean(
    syncCand
    && Object.entries(syncCand.patch).some(([k, val]) => String(v[k] ?? '') !== String(val))
  );

  const ki67Tier = ki67 === null ? 'Ki-67 not recorded'
    : (ki67 < 3 ? `Ki-67 ${ki67}% (WHO NET G1 <3%)`
      : (ki67 <= 20 ? `Ki-67 ${ki67}% (WHO NET G2 3\u201320%)`
        : `Ki-67 ${ki67}% (WHO G3 >20% \u2014 NET G3 vs NEC)`));

  const gate3Settled = isNonNeoplastic
    || (isHepBranch && Boolean(v.dx))
    || (LIVER_METASTATIC.slice(0, 2).includes(dx) && Boolean(v.primarySite) && !needsSync)
    || (dx === 'Metastatic neuroendocrine tumour' && ki67 !== null && ['Synaptophysin', 'Chromogranin A', 'INSM1'].filter((m) => pos(m)).length >= 2)
    || (dx === 'Metastatic neuroendocrine carcinoma' && pos('Synaptophysin', 'Chromogranin A', 'INSM1'))
    || (dx === 'Epithelioid haemangioendothelioma' && pos('ERG', 'CD31', 'CD34') && pos('CAMTA1', 'TFE3'))
    || (dx === 'PEComa (epithelioid angiomyolipoma)' && pos('HMB45', 'Melan-A', 'Cathepsin K'))
    || (dx === 'Metastatic gastrointestinal stromal tumour' && pos('DOG1', 'CD117'))
    || (dx === 'Metastatic melanoma' && pos('SOX10', 'S100', 'Melan-A', 'HMB45'))
    || (['Intrahepatic cholangiocarcinoma', 'Adenocarcinoma, intrahepatic or metastatic', 'Haemangioma'].includes(dx));

  const gate3Pills = [
    ...(needsSync ? [makeQuickPill({
      id: 'sync_liver_dx',
      label: `\u27f3 Sync primarySite & dx: ${syncCand.label}`,
      title: `Apply derived diagnosis/primary site (${syncCand.label})`,
      active: false,
      toast: `Synced ${syncCand.label}`,
      values: v,
      buildPatch: () => syncCand.patch,
    })] : []),
    makeQuickPill({ id: 'tf_cdx2', label: 'CDX2+', active: pos('CDX2'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'CDX2', 'pos') }),
    makeQuickPill({ id: 'tf_satb2', label: 'SATB2+', active: pos('SATB2'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'SATB2', 'pos') }),
    makeQuickPill({ id: 'tf_ttf1', label: 'TTF-1+', active: pos('TTF-1'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'TTF-1', 'pos') }),
    makeQuickPill({ id: 'tf_napsin', label: 'Napsin A+', active: pos('Napsin A'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'Napsin A', 'pos') }),
    makeQuickPill({ id: 'tf_gata3', label: 'GATA3+', active: pos('GATA3'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'GATA3', 'pos') }),
    makeQuickPill({ id: 'tf_er', label: 'ER+', active: pos('ER'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'ER', 'pos') }),
    makeQuickPill({ id: 'tf_pax8', label: 'PAX8+', active: pos('PAX8'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'PAX8', 'pos') }),
    makeQuickPill({ id: 'tf_wt1', label: 'WT1+', active: pos('WT1'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'WT1', 'pos') }),
    makeQuickPill({ id: 'tf_nkx', label: 'NKX3.1+', active: pos('NKX3.1'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'NKX3.1', 'pos') }),
    makeQuickPill({ id: 'tf_syn', label: 'Synaptophysin+', active: pos('Synaptophysin'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'Synaptophysin', 'pos') }),
    makeQuickPill({ id: 'tf_cga', label: 'Chromogranin A+', active: pos('Chromogranin A'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'Chromogranin A', 'pos') }),
    makeQuickPill({ id: 'tf_erg', label: 'ERG+', active: pos('ERG'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'ERG', 'pos') }),
    makeQuickPill({ id: 'tf_camta1', label: 'CAMTA1+', active: pos('CAMTA1'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'CAMTA1', 'pos') }),
    makeQuickPill({ id: 'tf_hmb45', label: 'HMB45+', active: pos('HMB45'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'HMB45', 'pos') }),
    makeQuickPill({ id: 'tf_cathk', label: 'Cathepsin K+', active: pos('Cathepsin K'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'Cathepsin K', 'pos') }),
    makeQuickPill({ id: 'tf_dog1', label: 'DOG1+', active: pos('DOG1'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'DOG1', 'pos') }),
    makeQuickPill({ id: 'tf_sox10', label: 'SOX10+', active: pos('SOX10'), values: v, buildPatch: (cur) => toggleLiverLesionIhcPatch(cur, 'SOX10', 'pos') }),
  ];

  const step3 = {
    id: 'site_tf_or_ne_mesench',
    title: '3. Organ Transcription-Factor, WHO Ki-67 NET/NEC & Mesenchymal Gate',
    state: gate3Settled ? 'settled' : 'next',
    summary: isNeBranch
      ? `Neuroendocrine gate: ${ki67Tier} \u00b7 Active grade: ${dx === 'Metastatic neuroendocrine carcinoma' ? `${v.necType || 'Small cell'} NEC` : (v.netGrade || 'Grade 2')}.`
      : `Primary site: ${v.primarySite || 'not stated'}${cup.topSite ? ` \u00b7 Derived IHC candidate: ${cup.topSite}` : ''} \u00b7 ${ki67Tier}.`,
    rule: 'WHO 6e neuroendocrine grading requires \u22652 NE markers (Synaptophysin, Chromogranin A, INSM1; CD56 does not count) and Ki-67 (G1 <3%, G2 3\u201320%, G3 >20%). Exclude hepatic mimics EHE (ERG/CD31 + CAMTA1/TFE3; may express CK!) and PEComa (HMB45/Melan-A/Cathepsin K+, HepPar-1\u2212).',
    atlasTarget: dx === 'Epithelioid haemangioendothelioma'
      ? { fieldId: 'dx', groupHeading: 'Epithelioid haemangioendothelioma' }
      : (dx === 'PEComa (epithelioid angiomyolipoma)'
        ? { fieldId: 'dx', groupHeading: 'PEComa' }
        : { fieldId: 'dx', groupHeading: 'Metastatic colorectal adenocarcinoma' }),
    jumpField: isNeBranch ? 'ki67' : 'primarySite',
    quickPills: gate3Pills,
  };

  // Gate 4: Background Non-Lesional Liver Gate
  const bgFindings = Array.isArray(v.bgFindings) ? v.bgFindings : [];
  const bgNeedsStage = bgFindings.includes('Cirrhosis')
    || bgFindings.includes('Fibrosis (specify extent, providing name of the scheme and assessment scale used)');
  const gate4Settled = v.nonLesional === 'Not identified'
    || (bgFindings.length > 0 && (!bgNeedsStage || Boolean(v.bgStageSystem && v.bgStage)));

  const step4 = {
    id: 'background_liver',
    title: '4. Background Non-Lesional Liver Fibrosis & Aetiology Gate',
    state: gate4Settled ? 'settled' : 'next',
    summary: v.nonLesional === 'Not identified'
      ? 'No non-lesional liver parenchyma present on the targeted core.'
      : `Non-lesional liver: ${v.nonLesional || 'Present'} \u00b7 Findings: ${bgFindings.length ? bgFindings.join(', ') : 'not yet recorded'}${v.bgStageSystem && v.bgStage ? ` (${v.bgStageSystem} ${v.bgStage})` : ''}.`,
    rule: 'RCPath G050 requires reporting background chronic liver disease, steatosis and fibrosis/cirrhosis stage whenever non-lesional liver is represented (critical for HCC resection/transplant planning).',
    jumpField: 'nonLesional',
    quickPills: [
      makeQuickPill({
        id: 'bg_unrem',
        label: 'Background: None identified',
        active: v.nonLesional !== 'Not identified' && bgFindings.includes('None identified'),
        values: v,
        buildPatch: () => ({ nonLesional: 'Present', bgFindings: ['None identified'] }),
      }),
      makeQuickPill({
        id: 'bg_chb_cirr',
        label: 'CHB + Cirrhosis (Ishak 6/6)',
        active: bgFindings.includes('Cirrhosis') && v.bgAetiology === 'Hepatitis B' && v.bgStage === '6',
        values: v,
        buildPatch: () => ({
          nonLesional: 'Present',
          bgFindings: ['Cirrhosis', 'Chronic hepatitis (specify aetiology)'],
          bgStageSystem: 'Ishak',
          bgStage: '6',
          bgAetiology: 'Hepatitis B',
        }),
      }),
      makeQuickPill({
        id: 'bg_steatosis',
        label: 'Background: Steatosis',
        active: bgFindings.includes('Steatosis'),
        values: v,
        buildPatch: (cur) => {
          const curBg = (Array.isArray(cur.bgFindings) ? cur.bgFindings : []).filter((x) => x !== 'None identified');
          const next = curBg.includes('Steatosis') ? curBg.filter((x) => x !== 'Steatosis') : [...curBg, 'Steatosis'];
          return { nonLesional: cur.nonLesional === 'Not identified' ? 'Present' : (cur.nonLesional || 'Present'), bgFindings: next };
        },
      }),
      makeQuickPill({
        id: 'bg_absent',
        label: 'No non-lesional liver',
        active: v.nonLesional === 'Not identified',
        values: v,
        buildPatch: () => ({ nonLesional: 'Not identified' }),
      }),
    ],
  };

  // Pending stains & molecular recommendations (strictly QMH displayNames & canonical special stains)
  const recSpecial = [];
  const recIhc = [];
  const recMol = [];
  const extraReasons = [];
  const addSp = (s) => { if (!recSpecial.includes(s)) recSpecial.push(s); };
  const addIhc = (s) => {
    if (QMH_CUP_DISPLAY_STAINS.has(s) && !stOf(s) && !recIhc.includes(s)) recIhc.push(s);
  };

  if (isHepBranch) {
    if (!v.reticulin) addSp('Reticulin');
    if (dx === 'Hepatocellular carcinoma') {
      addIhc('Arginase-1');
      addIhc('HepPar-1');
      addIhc('Glypican-3');
      if (v.hccGrade === 'Well differentiated') {
        addIhc('HSP70');
        if (!v.gs) addIhc('Glutamine synthetase');
      }
      if (!v.cd34) addIhc('CD34');
    } else if (dx === 'Focal nodular hyperplasia' && !v.gs) {
      addIhc('Glutamine synthetase');
    } else if (dx === 'Hepatocellular adenoma') {
      if (!v.gs) addIhc('Glutamine synthetase');
      if (!v.betaCatenin) addIhc('Beta-catenin');
      if (v.gs === 'Patchy' || v.gs === 'Diffuse heterogeneous (starry sky)') {
        recMol.push('CTNNB1 exon 3 / exon 7/8 sequencing');
      }
    } else if (dx === 'Fibrolamellar carcinoma') {
      addIhc('CK7');
      addIhc('CD68');
      recMol.push('DNAJB1-PRKACA fusion testing');
    }
  } else if (['Intrahepatic cholangiocarcinoma', 'Adenocarcinoma, intrahepatic or metastatic'].includes(dx)) {
    addIhc('CK7');
    addIhc('CK20');
    recMol.push('FGFR2 fusion & IDH1 mutation testing');
  } else if (isNeBranch) {
    addIhc('Synaptophysin');
    addIhc('Chromogranin A');
    if (ki67 === null) addIhc('Ki-67');
    addIhc('SSTR2A');
  } else if (dx === 'Epithelioid haemangioendothelioma') {
    addIhc('ERG');
    addIhc('CD31');
    addIhc('CD34');
  } else if (dx === 'PEComa (epithelioid angiomyolipoma)') {
    addIhc('HMB45');
    addIhc('Melan-A');
    addIhc('Cathepsin K');
    addIhc('HepPar-1');
  } else if (dx === 'Metastatic gastrointestinal stromal tumour') {
    addIhc('DOG1');
    addIhc('CD117');
  } else if (dx === 'Metastatic melanoma') {
    addIhc('SOX10');
    addIhc('Melan-A');
    addIhc('HMB45');
    addIhc('PRAME');
  } else if (['Necrotic tissue only', 'Non-lesional liver only'].includes(dx)) {
    extraReasons.push('Levels');
  } else {
    for (const s of cup.recommendedIhc) addIhc(s);
  }
  if (v.nonLesional !== 'Not identified' && bgNeedsStage && !v.bgStageSystem) {
    addSp('Masson trichrome');
  }

  const funnelSteps = [step1, step2, step3, step4];
  const firstUnsettled = funnelSteps.find((s) => s.state !== 'settled');
  const nextTest = firstUnsettled
    ? (recIhc.length ? `${firstUnsettled.title.replace(/^\d+\.\s*/, '')} (${recIhc.slice(0, 3).join(', ')})` : firstUnsettled.title.replace(/^\d+\.\s*/, ''))
    : (recIhc.length ? `Consider confirmatory stains: ${recIhc.slice(0, 3).join(', ')}` : '');

  const activeMatrixGroup = liverMatrixGroupForDx(dx, v.primarySite);
  const discriminatorCards = buildLiverLesionMatrixCards(activeMatrixGroup, v);

  return {
    dx,
    cores,
    coreLength,
    ki67,
    isHepBranch,
    isNeBranch,
    isMesenchBranch,
    hcc3Count,
    cup,
    ihcMap,
    syncCandidate: syncCand,
    needsSync,
    headline: liverEntityDx(v),
    funnelSteps,
    activeMatrixGroup,
    discriminatorCards,
    recommendedSpecial: recSpecial,
    recommendedIhc: recIhc,
    recommendedMol: recMol,
    extraReasons,
    nextTest,
    derivationBasis: cup.quadrant !== 'CK7/CK20 pending'
      ? `${cup.quadrant}${cup.topSite ? ` \u00b7 ${cup.topSite}` : ''}`
      : (isHepBranch ? `RCPath HCC panel ${hcc3Count}/3` : 'RCPath G050 / G167 targeted liver biopsy'),
  };
}

export function buildLiverLesionAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveLiverLesion(v);

  const contextPills = [];
  if (d.cores !== null) contextPills.push(`${d.cores} core${d.cores === 1 ? '' : 's'}${d.coreLength !== null ? ` \u00b7 ${d.coreLength} mm` : ''}`);
  if (d.isHepBranch) contextPills.push(`HCC panel ${d.hcc3Count}/3`);
  else if (d.cup.quadrant !== 'CK7/CK20 pending') contextPills.push(d.cup.quadrant);
  if (d.ki67 !== null) contextPills.push(`Ki-67 ${d.ki67}%`);

  const requestedGroup = drawerState?.matrixGroup || drawerState?.matrixFamily || '';
  const activeMatrixGroup = LIVER_LESION_MATRIX_GROUPS.some((g) => g.id === requestedGroup)
    ? requestedGroup
    : d.activeMatrixGroup;
  const matrixCards = activeMatrixGroup === d.activeMatrixGroup
    ? d.discriminatorCards
    : buildLiverLesionMatrixCards(activeMatrixGroup, v);

  const stripPills = [];
  if (d.cup.quadrant !== 'CK7/CK20 pending' && !d.isHepBranch) {
    stripPills.push({ text: d.cup.quadrant, cls: 'cns-grade-pill' });
  }
  if (d.isHepBranch) {
    stripPills.push({ text: `HCC ${d.hcc3Count}/3`, cls: 'cns-grade-pill' });
  }
  if (['Necrotic tissue only', 'Non-lesional liver only'].includes(d.dx)) {
    stripPills.push({ text: 'Deeper levels advised', cls: 'cns-stage-pill is-prelim' });
  }

  const allPending = [...d.recommendedSpecial, ...d.recommendedIhc, ...d.recommendedMol];

  return {
    rawDerivation: d,
    badge: 'Liver Mass / CUP Algorithm',
    title: LIVER_LESION_MATRIX_GROUPS.find((g) => g.id === activeMatrixGroup)?.title || 'Targeted liver biopsy funnel',
    contextPills,
    stripAriaLabel: 'Targeted liver lesion and CUP algorithmic summary',
    stripTitle: d.headline,
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: LIVER_LESION_MATRIX_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      shortLabel: g.shortLabel,
      title: g.title,
      matched: d.activeMatrixGroup === g.id,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'Derived Targeted Liver Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: d.needsSync,
      overrideBadge: 'Unsynced IHC site',
      clearLabel: 'Sync IHC site',
      clearTitle: d.syncCandidate ? `Sync diagnosis & primary site to ${d.syncCandidate.label}` : 'Sync derived primary site',
      clearPatch: d.syncCandidate ? d.syncCandidate.patch : null,
      modeToggle: {
        label: v.qualifier === 'Suspicious for' ? 'Certainty: Suspicious' : 'Certainty: Definite',
        title: 'Toggle between Definite and Suspicious for diagnostic certainty',
        active: v.qualifier === 'Suspicious for',
        fieldId: 'qualifier',
        nextValue: v.qualifier === 'Suspicious for' ? '' : 'Suspicious for',
      },
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: allPending.length
          ? `Put part on Hold and queue pending studies (${allPending.join(', ')})`
          : 'All recommended stains are already recorded',
        recommendedSpecial: d.recommendedSpecial,
        recommendedIhc: d.recommendedIhc,
        recommendedMol: d.recommendedMol,
        extraReasons: d.extraReasons,
        patchOnHold: {},
      },
    },
  };
}

export function renderLiverLesionAlgoDrawer(container, ctx = {}) {
  const v = ctx.part?.values || {};
  const view = ctx.view || buildLiverLesionAlgoView(v, ctx.drawerState || {});
  const defaultLabelForField = (f, opt) => (f?.optionLabels && Object.prototype.hasOwnProperty.call(f.optionLabels, opt) ? f.optionLabels[opt] : String(opt ?? ''));
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    labelForField: ctx.labelForField || defaultLabelForField,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ((card) => {
      if (card?.choosePatch && ctx.onApplyPatch) ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
    }),
  });
}

// ============================================================================
// ADAPTER 2: `peritoneal_nodule` (`Peritoneal nodule biopsy`)
// ============================================================================

export const PERITONEAL_MATRIX_GROUPS = Object.freeze([
  Object.freeze({
    id: 'mullerian_serous',
    label: 'M\u00fcllerian & Serous',
    shortLabel: 'M\u00fcllerian / Serous',
    title: 'High-grade vs low-grade serous carcinoma, endometrial carcinoma, endosalpingiosis & endometriosis',
  }),
  Object.freeze({
    id: 'gi_mucinous_psogi',
    label: 'GI, Mucinous & PSOGI',
    shortLabel: 'GI / PSOGI',
    title: 'PSOGI 2016 4-tier pseudomyxoma peritonei, colorectal, gastric signet-ring & breast/lung metastases',
  }),
  Object.freeze({
    id: 'mesothelial',
    label: 'Mesothelial (IMIG 2024)',
    shortLabel: 'Mesothelial',
    title: 'Peritoneal mesothelioma (BAP1/MTAP loss), atypical mesothelial proliferation, WDPMT & reactive hyperplasia',
  }),
  Object.freeze({
    id: 'benign_mimics',
    label: 'Benign & Granuloma',
    shortLabel: 'Benign / Granuloma',
    title: 'Necrotising/suture/keratin granulomas, peritoneal loose body, deciduosis, splenosis & fat necrosis',
  }),
]);

const IMIG_MESO_MARKERS = Object.freeze(['calretinin', 'WT1', 'D2-40', 'CK5/6']);
const IMIG_EPI_MARKERS = Object.freeze(['BerEP4', 'MOC31', 'claudin-4']);
const IMIG_CARC_NEG_POOL = Object.freeze(['BerEP4', 'MOC31', 'claudin-4', 'mCEA', 'TTF-1', 'PAX8', 'ER', 'CDX2', 'SATB2', 'GATA3']);

function peritonealMatrixGroupForDx(v) {
  const dx = v.dx || NEM;
  if (PERITONEAL_MESOTHELIAL.includes(dx)) return 'mesothelial';
  if (dx === PSOGI) return 'gi_mucinous_psogi';
  if ([ENDOMETRIOSIS, ENDOSALPINGIOSIS].includes(dx)) return 'mullerian_serous';
  if (dx === PERITONEAL_METASTATIC) {
    if (
      ['High-grade serous carcinoma', 'Low-grade serous carcinoma'].includes(v.carcinomaType)
      || ['Tubo-ovarian', 'M\u00fcllerian', 'Endometrial'].includes(v.primarySite)
    ) {
      return 'mullerian_serous';
    }
    return 'gi_mucinous_psogi';
  }
  return 'benign_mimics';
}

export function buildPeritonealMatrixCards(groupId = 'mullerian_serous', values = {}) {
  const v = values || {};
  const dx = v.dx || NEM;
  const ihcMap = extractPeritonealIhcMap(v);
  const stOf = (n) => ihcMap[canonMarker(n)] || null;
  const pos = (...ns) => ns.some((n) => ['pos', 'focal', 'weak'].includes(stOf(n)));
  const neg = (...ns) => ns.some((n) => stOf(n) === 'neg');
  const mesoPos = IMIG_MESO_MARKERS.filter((m) => pos(m)).length;
  const epiPos = IMIG_EPI_MARKERS.filter((m) => pos(m)).length;
  const carcNeg = IMIG_CARC_NEG_POOL.filter((m) => neg(m)).length;
  const bap1Lost = v.bap1 === 'Lost' || stOf('BAP1') === 'lost';
  const mtapLost = v.mtap === 'Lost' || stOf('MTAP') === 'lost';
  const p53Aberrant = /^Aberrant/.test(v.p53 || '');

  const cards = [
    // ==================== 1. MULLERIAN & SEROUS (5 cards) ====================
    {
      id: 'peri_hgsc',
      group: 'mullerian_serous',
      entity: 'High-grade serous carcinoma (HGSC)',
      gradeLabel: 'PAX8+ / WT1+ / Claudin-4+ / Calretinin\u2212 \u00b7 Aberrant p53 (overexpression, null or cytoplasmic)',
      atlasTarget: { fieldId: 'carcinomaType', groupHeading: 'High-grade serous carcinoma' },
      isSelected: dx === PERITONEAL_METASTATIC && v.carcinomaType === 'High-grade serous carcinoma',
      choosePatch: { dx: PERITONEAL_METASTATIC, carcinomaType: 'High-grade serous carcinoma', primarySite: 'Tubo-ovarian' },
      criteria: [
        { label: 'PAX8+ & WT1+', state: pos('PAX8') && pos('WT1') ? 1 : (neg('PAX8') ? -1 : 0) },
        { label: 'Aberrant (mutation-type) p53', state: p53Aberrant ? 1 : (v.p53 === 'Wild-type pattern' ? -1 : 0) },
        { label: 'Claudin-4/BerEP4+ & Calretinin\u2212', state: epiPos > 0 || neg('calretinin') ? 1 : (pos('calretinin') && pos('D2-40') && epiPos === 0 ? -1 : 0) },
      ],
    },
    {
      id: 'peri_lgsc',
      group: 'mullerian_serous',
      entity: 'Low-grade serous carcinoma (LGSC)',
      gradeLabel: 'Micropapillae, <3x nuclear variation, psammoma bodies \u00b7 PAX8+ / WT1+ / ER+ & wild-type p53',
      atlasTarget: { fieldId: 'carcinomaType', groupHeading: 'Low-grade serous carcinoma' },
      isSelected: dx === PERITONEAL_METASTATIC && v.carcinomaType === 'Low-grade serous carcinoma',
      choosePatch: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Low-grade serous carcinoma', primarySite: 'Tubo-ovarian', p53: 'Wild-type pattern' },
      criteria: [
        { label: 'PAX8+ & WT1+ (& ER+)', state: pos('PAX8') && pos('WT1') ? 1 : (neg('PAX8') ? -1 : 0) },
        { label: 'Wild-type p53 staining pattern', state: v.p53 === 'Wild-type pattern' ? 1 : (p53Aberrant ? -1 : 0) },
      ],
    },
    {
      id: 'peri_endometrial',
      group: 'mullerian_serous',
      entity: 'Metastatic endometrial adenocarcinoma',
      gradeLabel: 'CK7+ / PAX8+ / ER+ / PR+ & WT1\u2212',
      atlasTarget: { fieldId: 'dx', groupHeading: 'High-grade serous carcinoma' },
      isSelected: dx === PERITONEAL_METASTATIC && v.primarySite === 'Endometrial',
      choosePatch: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Endometrial' },
      criteria: [
        { label: 'PAX8+ & ER+', state: pos('PAX8') && pos('ER') ? 1 : (neg('PAX8') ? -1 : 0) },
        { label: 'WT1\u2212 (separates from tubo-ovarian serous)', state: neg('WT1') ? 1 : (pos('WT1') ? -1 : 0) },
      ],
    },
    {
      id: 'peri_endosalp',
      group: 'mullerian_serous',
      entity: 'Endosalpingiosis (benign M\u00fcllerian inclusion)',
      gradeLabel: 'Simple ciliated tubal glands in bland fibrous stroma, zero desmoplasia \u00b7 PAX8+/WT1+, wild-type p53',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Endosalpingiosis / M\u00fcllerian inclusions' },
      isSelected: dx === ENDOSALPINGIOSIS,
      choosePatch: { dx: ENDOSALPINGIOSIS },
      criteria: [
        { label: 'PAX8+ / WT1+ tubal epithelium (Calretinin\u2212)', state: pos('calretinin') ? -1 : (pos('PAX8', 'WT1') ? 1 : 0) },
        { label: 'No aberrant p53 or desmoplastic invasion', state: p53Aberrant ? -1 : 0 },
      ],
    },
    {
      id: 'peri_endometriosis',
      group: 'mullerian_serous',
      entity: 'Peritoneal endometriosis',
      gradeLabel: 'Benign endometrial glands (ER+/PAX8+) cuffed by CD10+ endometrial stroma & haemosiderin',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Endometriosis' },
      isSelected: dx === ENDOMETRIOSIS,
      choosePatch: { dx: ENDOMETRIOSIS, haemosiderin: true },
      criteria: [
        { label: 'ER+ / PAX8+ glands + CD10+ stroma', state: pos('ER', 'PAX8', 'CD10') ? 1 : 0 },
        { label: 'Haemosiderin-laden macrophages, no malignant atypia', state: dx === ENDOMETRIOSIS && v.haemosiderin !== false ? 1 : 0 },
      ],
    },

    // ==================== 2. GI, MUCINOUS & PSOGI (7 cards) ====================
    {
      id: 'peri_psogi_acell',
      group: 'gi_mucinous_psogi',
      entity: 'PSOGI Acellular mucin',
      gradeLabel: 'PSOGI 2016 \u00b7 Dissecting extracellular mucin without epithelium on multiple levels; correlate appendix',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Mucinous carcinoma peritonei / pseudomyxoma' },
      isSelected: dx === PSOGI && v.psogiCategory === PSOGI_ACELLULAR,
      choosePatch: { dx: PSOGI, psogiCategory: PSOGI_ACELLULAR },
      criteria: [
        { label: 'Dissecting mucin pools without identifiable neoplastic cells', state: dx === PSOGI && v.psogiCategory === PSOGI_ACELLULAR ? 1 : 0 },
      ],
    },
    {
      id: 'peri_psogi_low',
      group: 'gi_mucinous_psogi',
      entity: 'PSOGI Low-grade mucinous carcinoma peritonei (DPAM)',
      gradeLabel: 'PSOGI 2016 \u00b7 Scant strips of low-grade mucinous epithelium \u00b7 CK20+ / CDX2+ / SATB2+ (appendiceal)',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Mucinous carcinoma peritonei / pseudomyxoma' },
      isSelected: dx === PSOGI && (v.psogiCategory || PSOGI_LOW) === PSOGI_LOW,
      choosePatch: { dx: PSOGI, psogiCategory: PSOGI_LOW, primarySite: 'Appendiceal' },
      criteria: [
        { label: 'CK20+ / CDX2+ / SATB2+ appendiceal immunophenotype', state: pos('CK20') && pos('CDX2', 'SATB2') ? 1 : (pos('PAX8', 'WT1') ? -1 : 0) },
        { label: 'Low-grade cytology without signet-ring cells', state: dx === PSOGI && (v.psogiCategory || PSOGI_LOW) === PSOGI_LOW ? 1 : 0 },
      ],
    },
    {
      id: 'peri_psogi_high',
      group: 'gi_mucinous_psogi',
      entity: 'PSOGI High-grade mucinous carcinoma peritonei (PMCA)',
      gradeLabel: 'PSOGI 2016 \u00b7 Cribriform/complex mucinous epithelium with high-grade nuclear atypia',
      atlasTarget: { fieldId: 'carcinomaType', groupHeading: 'Mucinous adenocarcinoma / pseudomyxoma peritonei' },
      isSelected: dx === PSOGI && v.psogiCategory === PSOGI_HIGH,
      choosePatch: { dx: PSOGI, psogiCategory: PSOGI_HIGH, primarySite: v.primarySite || 'Appendiceal' },
      criteria: [
        { label: 'CK20+ / CDX2+ / SATB2+ GI mucinous profile', state: pos('CK20', 'CDX2', 'SATB2') ? 1 : 0 },
        { label: 'High-grade cytological atypia without signet-ring cells', state: dx === PSOGI && v.psogiCategory === PSOGI_HIGH ? 1 : 0 },
      ],
    },
    {
      id: 'peri_psogi_signet',
      group: 'gi_mucinous_psogi',
      entity: 'PSOGI High-grade mucinous carcinoma peritonei with signet ring cells',
      gradeLabel: 'PSOGI 2016 \u00b7 Mucin pools containing true signet-ring cells (exclude degenerating macrophages)',
      atlasTarget: { fieldId: 'carcinomaType', groupHeading: 'Poorly cohesive (signet-ring cell) carcinoma' },
      isSelected: dx === PSOGI && v.psogiCategory === PSOGI_SIGNET,
      choosePatch: { dx: PSOGI, psogiCategory: PSOGI_SIGNET, primarySite: v.primarySite || 'Appendiceal' },
      criteria: [
        { label: 'CK20+ / CDX2+ / SATB2+ or AE1/AE3+ signet-ring cells', state: pos('CK20', 'CDX2', 'SATB2', 'AE1/AE3') ? 1 : 0 },
      ],
    },
    {
      id: 'peri_crc',
      group: 'gi_mucinous_psogi',
      entity: 'Metastatic colorectal adenocarcinoma',
      gradeLabel: 'CK7\u2212 / CK20+ / CDX2+ / SATB2+ \u00b7 Tall columnar cribriform glands with dirty necrosis',
      atlasTarget: { fieldId: 'carcinomaType', groupHeading: 'Mucinous adenocarcinoma / pseudomyxoma peritonei' },
      isSelected: dx === PERITONEAL_METASTATIC && v.primarySite === 'Colorectal',
      choosePatch: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Colorectal' },
      criteria: [
        { label: 'CK20+ & CK7\u2212', state: pos('CK20') && neg('CK7') ? 1 : (pos('CK7') && neg('CK20') ? -1 : 0) },
        { label: 'CDX2+ and/or SATB2+', state: pos('CDX2', 'SATB2') ? 1 : (neg('CDX2') && neg('SATB2') ? -1 : 0) },
      ],
    },
    {
      id: 'peri_signet_ugipb',
      group: 'gi_mucinous_psogi',
      entity: 'Metastatic gastric / pancreatobiliary poorly cohesive (signet-ring) carcinoma',
      gradeLabel: 'CK7+ / CDX2\u00b1 / Claudin 18\u00b1 / SATB2\u2212 / GATA3\u2212 / ER\u2212',
      atlasTarget: { fieldId: 'carcinomaType', groupHeading: 'Poorly cohesive (signet-ring cell) carcinoma' },
      isSelected: dx === PERITONEAL_METASTATIC && (v.carcinomaType === 'Poorly cohesive (signet-ring cell) carcinoma' || ['Upper gastrointestinal', 'Pancreatobiliary'].includes(v.primarySite)),
      choosePatch: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Poorly cohesive (signet-ring cell) carcinoma', primarySite: 'Upper gastrointestinal' },
      criteria: [
        { label: 'CK7+ / AE1/AE3+ epithelial cells', state: pos('CK7', 'AE1/AE3') ? 1 : 0 },
        { label: 'GATA3\u2212 / ER\u2212 / PAX8\u2212 / SATB2\u2212', state: pos('GATA3', 'ER', 'PAX8', 'SATB2') ? -1 : (neg('GATA3', 'PAX8') ? 1 : 0) },
      ],
    },
    {
      id: 'peri_breast_lung',
      group: 'gi_mucinous_psogi',
      entity: 'Metastatic breast (lobular / NST) or lung carcinoma',
      gradeLabel: 'Lobular breast: CK7+/GATA3+/ER+ (mimics signet-ring!) \u00b7 Lung: CK7+/TTF-1+',
      atlasTarget: { fieldId: 'carcinomaType', groupHeading: 'Poorly cohesive (signet-ring cell) carcinoma' },
      isSelected: dx === PERITONEAL_METASTATIC && ['Breast', 'Lung'].includes(v.primarySite),
      choosePatch: pos('TTF-1')
        ? { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Lung' }
        : { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Breast' },
      criteria: [
        { label: 'GATA3+/ER+ (breast) or TTF-1+ (lung)', state: pos('GATA3', 'TTF-1') ? 1 : (neg('GATA3') && neg('TTF-1') ? -1 : 0) },
        { label: 'PAX8\u2212 & CDX2\u2212', state: pos('PAX8', 'CDX2') ? -1 : 0 },
      ],
    },

    // ==================== 3. MESOTHELIAL (4 cards) ====================
    {
      id: 'peri_mesothelioma',
      group: 'mesothelial',
      entity: 'Peritoneal mesothelioma (epithelioid / biphasic / sarcomatoid)',
      gradeLabel: 'IMIG 2024 \u00b7 \u22652 mesothelial+ (Calretinin, WT1, D2-40, CK5/6), \u22652 carcinoma\u2212 (Claudin-4, BerEP4, MOC31) + stromal invasion or BAP1/MTAP loss',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Mesothelioma & WDPMT' },
      isSelected: dx === MESOTHELIOMA,
      choosePatch: { dx: MESOTHELIOMA, mesoType: v.mesoType || 'Epithelioid' },
      criteria: [
        { label: '\u22652 mesothelial markers+ (Calretinin, WT1, D2-40, CK5/6)', state: mesoPos >= 2 ? 1 : (mesoPos === 0 && epiPos > 0 ? -1 : 0) },
        { label: '\u22652 carcinoma markers\u2212 & Claudin-4/BerEP4/MOC31\u2212', state: epiPos > 0 ? -1 : (carcNeg >= 2 ? 1 : 0) },
        { label: 'BAP1/MTAP loss or adipose/stromal invasion', state: bap1Lost || mtapLost || (dx === MESOTHELIOMA && v.mesoInvasion !== 'Not seen in this sample') ? 1 : 0 },
      ],
    },
    {
      id: 'peri_atyp_meso',
      group: 'mesothelial',
      entity: 'Atypical mesothelial proliferation',
      gradeLabel: 'Cytological/architectural atypia without demonstrable stromal invasion in biopsy; check BAP1/MTAP & CDKN2A FISH',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Mesothelioma & WDPMT' },
      isSelected: dx === ATYPICAL_MESO,
      choosePatch: { dx: ATYPICAL_MESO },
      criteria: [
        { label: 'Mesothelial lineage (\u22652 mesothelial+, epithelial\u2212)', state: epiPos > 0 ? -1 : (mesoPos >= 2 ? 1 : 0) },
        { label: 'No frank invasion & BAP1/MTAP not lost', state: bap1Lost || mtapLost ? -1 : 0 },
      ],
    },
    {
      id: 'peri_wdpmt',
      group: 'mesothelial',
      entity: 'Well-differentiated papillary mesothelial tumour (WDPMT)',
      gradeLabel: 'Superficial broad fibrovascular papillae, single bland cuboidal layer, zero invasion & retained BAP1/MTAP',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Mesothelioma & WDPMT' },
      isSelected: dx === WDPMT,
      choosePatch: { dx: WDPMT },
      criteria: [
        { label: 'Mesothelial markers+ & epithelial markers\u2212', state: epiPos > 0 ? -1 : (mesoPos >= 1 ? 1 : 0) },
        { label: 'Retained BAP1 & MTAP (no loss)', state: bap1Lost || mtapLost ? -1 : (v.bap1 === 'Retained' || v.mtap === 'Retained' ? 1 : 0) },
      ],
    },
    {
      id: 'peri_rmh',
      group: 'mesothelial',
      entity: 'Reactive mesothelial hyperplasia (RMH)',
      gradeLabel: 'Benign \u00b7 Surface-confined with zonation, no fat invasion & retained nuclear BAP1 / cytoplasmic MTAP',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Reactive mesothelial hyperplasia' },
      isSelected: dx === RMH,
      choosePatch: { dx: RMH },
      criteria: [
        { label: 'Retained BAP1 & MTAP (no loss)', state: bap1Lost || mtapLost ? -1 : (v.bap1 === 'Retained' || v.mtap === 'Retained' ? 1 : 0) },
        { label: 'BerEP4 / MOC31 / Claudin-4 negative', state: epiPos > 0 ? -1 : (carcNeg >= 1 ? 1 : 0) },
      ],
    },

    // ==================== 4. BENIGN MIMICS & GRANULOMA (5 cards) ====================
    {
      id: 'peri_gran_infect',
      group: 'benign_mimics',
      entity: 'Necrotising granulomatous peritonitis (mycobacterial / fungal)',
      gradeLabel: 'Mimics carcinomatosis intraoperatively \u00b7 Perform ZN & Grocott (GMS) special stains',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Reactive mesothelial hyperplasia' },
      isSelected: dx === GRANULOMA && ['Necrotising granulomas', 'Non-necrotising granulomas'].includes(v.granType),
      choosePatch: { dx: GRANULOMA, granType: 'Necrotising granulomas' },
      criteria: [
        { label: 'Epithelioid granulomas with central necrosis', state: dx === GRANULOMA && v.granType === 'Necrotising granulomas' ? 1 : 0 },
        { label: 'ZN & Grocott special stains recorded', state: dx === GRANULOMA && v.specialStains && v.specialStains !== 'Not performed' ? 1 : 0 },
      ],
    },
    {
      id: 'peri_gran_keratin',
      group: 'benign_mimics',
      entity: 'Keratin / foreign-body suture granuloma',
      gradeLabel: 'Anucleate ghost squamous cells (post-endometrioid/squamous tumour) or birefringent suture; exclude viable carcinoma',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Endometriosis' },
      isSelected: dx === GRANULOMA && ['Foreign-body reaction to suture', 'Foreign-body reaction', 'Keratin granulomas'].includes(v.granType || 'Foreign-body reaction to suture'),
      choosePatch: { dx: GRANULOMA, granType: 'Keratin granulomas' },
      criteria: [
        { label: 'Foreign-body giant cells without viable carcinoma', state: dx === GRANULOMA ? 1 : 0 },
      ],
    },
    {
      id: 'peri_loose_body',
      group: 'benign_mimics',
      entity: 'Peritoneal loose body (infarcted appendix epiploica)',
      gradeLabel: 'Laminated acellular hyalinised fibrous shell around central calcified necrotic fat',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Reactive mesothelial hyperplasia' },
      isSelected: dx === LOOSE_BODY,
      choosePatch: { dx: LOOSE_BODY },
      criteria: [
        { label: 'Concentric hyalinised fibrous capsule + central fat necrosis/calcification', state: dx === LOOSE_BODY ? 1 : 0 },
      ],
    },
    {
      id: 'peri_deciduosis',
      group: 'benign_mimics',
      entity: 'Ectopic peritoneal deciduosis',
      gradeLabel: 'Pregnancy / progestogen \u00b7 Large eosinophilic polygonal cells; AE1/AE3\u2212 & Calretinin\u2212 (PR+/CD10+)',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Endometriosis' },
      isSelected: dx === DECIDUOSIS,
      choosePatch: { dx: DECIDUOSIS },
      criteria: [
        { label: 'AE1/AE3\u2212 (separates from mesothelioma & carcinoma!)', state: pos('AE1/AE3') ? -1 : (neg('AE1/AE3') ? 1 : 0) },
        { label: 'PR+ decidualised stromal cells', state: pos('PR') ? 1 : 0 },
      ],
    },
    {
      id: 'peri_fat_splen_nem',
      group: 'benign_mimics',
      entity: 'Fat necrosis / Splenosis / Unremarkable serosa',
      gradeLabel: 'Benign non-neoplastic sampling; add sampling caveat if clinical query was carcinomatosis',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Reactive mesothelial hyperplasia' },
      isSelected: [NEM, FAT_NECROSIS, FIBROSIS, SPLENOSIS].includes(dx),
      choosePatch: { dx: FAT_NECROSIS },
      criteria: [
        { label: 'No atypical epithelial or mesothelial invasion', state: [NEM, FAT_NECROSIS, FIBROSIS, SPLENOSIS].includes(dx) ? 1 : 0 },
      ],
    },
  ];

  return groupId === 'all' ? cards : cards.filter((c) => c.group === groupId);
}

function derivePeritonealSyncCandidate(v, cup, ihcMap) {
  const stOf = (n) => ihcMap[canonMarker(n)] || null;
  const pos = (...ns) => ns.some((n) => ['pos', 'focal', 'weak'].includes(stOf(n)));
  const neg = (...ns) => ns.some((n) => stOf(n) === 'neg');
  const p53Aberrant = /^Aberrant/.test(v.p53 || '');
  const epiPos = IMIG_EPI_MARKERS.filter((m) => pos(m)).length;
  const mesoPos = IMIG_MESO_MARKERS.filter((m) => pos(m)).length;

  if ((v.bap1 === 'Lost' || v.mtap === 'Lost') && epiPos === 0) {
    return { label: 'Mesothelioma (BAP1/MTAP loss)', patch: { dx: MESOTHELIOMA } };
  }
  if (mesoPos >= 2 && epiPos === 0 && IMIG_CARC_NEG_POOL.filter((m) => neg(m)).length >= 2) {
    if (!PERITONEAL_MESOTHELIAL.includes(v.dx)) {
      return { label: 'Mesothelioma / Mesothelial proliferation', patch: { dx: MESOTHELIOMA } };
    }
  }
  if (v.dx === PSOGI && v.psogiCategory !== PSOGI_ACELLULAR && pos('CK20') && pos('CDX2', 'SATB2')) {
    return {
      label: `PSOGI (${v.psogiCategory || PSOGI_LOW}) \u00b7 Appendiceal primary`,
      patch: { dx: PSOGI, primarySite: 'Appendiceal' },
    };
  }
  if (pos('PAX8') && pos('WT1') && (epiPos > 0 || !pos('calretinin', 'D2-40'))) {
    const cType = v.p53 === 'Wild-type pattern' ? 'Low-grade serous carcinoma' : 'High-grade serous carcinoma';
    return {
      label: `${cType} \u00b7 Tubo-ovarian primary`,
      patch: { dx: PERITONEAL_METASTATIC, carcinomaType: cType, primarySite: 'Tubo-ovarian' },
    };
  }
  if (pos('PAX8') && neg('WT1') && pos('ER')) {
    return {
      label: 'Adenocarcinoma \u00b7 Endometrial primary',
      patch: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Endometrial' },
    };
  }
  if (pos('CK20') && pos('CDX2', 'SATB2') && !pos('CK7')) {
    return {
      label: 'Adenocarcinoma \u00b7 Colorectal primary',
      patch: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Colorectal' },
    };
  }
  if (pos('GATA3') && (pos('ER', 'PR') || !pos('p63', 'p40'))) {
    return {
      label: 'Adenocarcinoma \u00b7 Breast primary',
      patch: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Breast' },
    };
  }
  if (pos('TTF-1') && !pos('PAX8')) {
    return {
      label: 'Adenocarcinoma \u00b7 Lung primary',
      patch: { dx: PERITONEAL_METASTATIC, carcinomaType: 'Adenocarcinoma', primarySite: 'Lung' },
    };
  }
  if (cup.topCandidate && cup.topCandidate.peritonealMap && cup.topCandidate.score >= 4) {
    const pm = cup.topCandidate.peritonealMap;
    if (p53Aberrant && pm.primarySite === 'Tubo-ovarian') {
      return {
        label: 'High-grade serous carcinoma \u00b7 Tubo-ovarian primary',
        patch: { dx: PERITONEAL_METASTATIC, carcinomaType: 'High-grade serous carcinoma', primarySite: 'Tubo-ovarian' },
      };
    }
    return {
      label: `${pm.carcinomaType || pm.dx}${pm.primarySite ? ` \u00b7 ${pm.primarySite} primary` : ''}`,
      patch: pm,
    };
  }
  return null;
}

export function derivePeritonealNodule(values = {}) {
  const v = values || {};
  const dx = v.dx || NEM;
  const ihcMap = extractPeritonealIhcMap(v);
  const cup = deriveCupCoordinate(ihcMap);
  const stOf = (n) => ihcMap[canonMarker(n)] || null;
  const pos = (...ns) => ns.some((n) => ['pos', 'focal', 'weak'].includes(stOf(n)));
  const neg = (...ns) => ns.some((n) => stOf(n) === 'neg');

  const mesoPosCount = IMIG_MESO_MARKERS.filter((m) => pos(m)).length;
  const epiPosCount = IMIG_EPI_MARKERS.filter((m) => pos(m)).length;
  const epiNegCount = IMIG_EPI_MARKERS.filter((m) => neg(m)).length;
  const carcNegCount = IMIG_CARC_NEG_POOL.filter((m) => neg(m)).length;

  const isMesoBranch = PERITONEAL_MESOTHELIAL.includes(dx) || (mesoPosCount >= 2 && epiPosCount === 0);
  const isPsogiBranch = dx === PSOGI || (dx === PERITONEAL_METASTATIC && v.carcinomaType === 'Mucinous adenocarcinoma');
  const isBenignSpecific = PERITONEAL_BENIGN.includes(dx) && dx !== NEM && dx !== RMH;

  // Gate 1: IMIG 2024 Mesothelial vs Carcinoma Gate
  const gate1Settled = (mesoPosCount >= 2 && carcNegCount >= 2 && epiPosCount === 0)
    || (epiPosCount >= 1 || pos('PAX8', 'CDX2', 'SATB2', 'GATA3', 'TTF-1'))
    || isBenignSpecific
    || dx === PSOGI;

  const step1 = {
    id: 'meso_vs_epi',
    title: '1. IMIG 2024 Mesothelial vs Epithelial Carcinoma Gate',
    state: gate1Settled ? 'settled' : 'next',
    summary: `Mesothelial positive: ${mesoPosCount}/4 (calretinin, WT1, D2-40, CK5/6; target \u22652) \u00b7 Epithelial negative: ${epiNegCount}/3 (BerEP4, MOC31, claudin-4; IMIG carcinoma negatives: ${carcNegCount}, target \u22652)${epiPosCount ? ` \u00b7 Epithelial positive: ${epiPosCount}/3` : ''}.`,
    rule: 'IMIG 2024 & ICCR require \u22652 positive mesothelial markers and \u22652 negative carcinoma markers before diagnosing mesothelioma. Remember WT1 (and rarely PAX8) can stain both serous carcinoma and peritoneal mesothelioma — Claudin-4 and Calretinin/D2-40 separate them reliably.',
    atlasTarget: { fieldId: 'dx', groupHeading: 'Mesothelioma & WDPMT' },
    jumpField: 'ihcPos',
    quickPills: [
      makeQuickPill({ id: 'p_calret_pos', label: 'calretinin+', active: pos('calretinin'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'calretinin', 'pos') }),
      makeQuickPill({ id: 'p_wt1_pos', label: 'WT1+', active: pos('WT1'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'WT1', 'pos') }),
      makeQuickPill({ id: 'p_d240_pos', label: 'D2-40+', active: pos('D2-40'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'D2-40', 'pos') }),
      makeQuickPill({ id: 'p_ck56_pos', label: 'CK5/6+', active: pos('CK5/6'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'CK5/6', 'pos') }),
      makeQuickPill({ id: 'p_berep4_neg', label: 'BerEP4\u2212', active: neg('BerEP4'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'BerEP4', 'neg') }),
      makeQuickPill({ id: 'p_moc31_neg', label: 'MOC31\u2212', active: neg('MOC31'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'MOC31', 'neg') }),
      makeQuickPill({ id: 'p_cldn4_neg', label: 'claudin-4\u2212', active: neg('claudin-4'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'claudin-4', 'neg') }),
      makeQuickPill({ id: 'p_berep4_pos', label: 'BerEP4+', active: pos('BerEP4'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'BerEP4', 'pos') }),
      makeQuickPill({ id: 'p_cldn4_pos', label: 'claudin-4+', active: pos('claudin-4'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'claudin-4', 'pos') }),
    ],
  };

  // Gate 2: BAP1/MTAP & Invasion Gate OR PSOGI 4-Tier Gate OR CK7xCK20 & Serous Mullerian Gate
  let step2;
  if (isMesoBranch) {
    const bap1Done = v.bap1 && v.bap1 !== 'Not performed';
    const mtapDone = v.mtap && v.mtap !== 'Not performed';
    const hasLoss = v.bap1 === 'Lost' || v.mtap === 'Lost';
    const hasInv = dx === MESOTHELIOMA && (v.mesoInvasion || 'Adipose tissue') !== 'Not seen in this sample';
    const mesoSettled = (dx === MESOTHELIOMA && (bap1Done || mtapDone) && (hasLoss || hasInv))
      || (dx === RMH && !hasLoss && (bap1Done || mtapDone))
      || (dx === WDPMT && !hasLoss)
      || (dx === ATYPICAL_MESO && (bap1Done || mtapDone) && !hasLoss);

    step2 = {
      id: 'bap1_mtap_or_psogi',
      title: '2. BAP1 / MTAP Loss & Subserosal Invasion Gate',
      state: mesoSettled ? 'settled' : 'next',
      summary: `BAP1: ${v.bap1 || 'Not performed'} \u00b7 MTAP: ${v.mtap || 'Not performed'} \u00b7 Invasion: ${dx === MESOTHELIOMA ? (v.mesoInvasion || 'Adipose tissue') : 'surface-confined / not established'} \u00b7 Active entity: ${dx}.`,
      rule: 'Loss of nuclear BAP1 or cytoplasmic MTAP (surrogate for CDKN2A deletion) confirms mesothelial neoplasia over reactive mesothelial hyperplasia even on small superficial biopsies; WDPMT and RMH retain both BAP1 and MTAP.',
      atlasTarget: { fieldId: 'dx', groupHeading: dx === RMH ? 'Reactive mesothelial hyperplasia' : 'Mesothelioma & WDPMT' },
      jumpField: 'bap1',
      quickPills: [
        makeQuickPill({ id: 'bap1_lost', label: 'BAP1: Lost', active: v.bap1 === 'Lost', values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'BAP1', 'lost') }),
        makeQuickPill({ id: 'bap1_ret', label: 'BAP1: Retained', active: v.bap1 === 'Retained', values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'BAP1', 'retained') }),
        makeQuickPill({ id: 'mtap_lost', label: 'MTAP: Lost', active: v.mtap === 'Lost', values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'MTAP', 'lost') }),
        makeQuickPill({ id: 'mtap_ret', label: 'MTAP: Retained', active: v.mtap === 'Retained', values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'MTAP', 'retained') }),
        makeQuickPill({ id: 'dx_meso', label: 'Mesothelioma (invasive)', active: dx === MESOTHELIOMA, values: v, buildPatch: () => ({ dx: MESOTHELIOMA, mesoInvasion: 'Adipose tissue' }) }),
        makeQuickPill({ id: 'dx_atyp_meso', label: 'Atypical mesothelial', active: dx === ATYPICAL_MESO, values: v, buildPatch: () => ({ dx: ATYPICAL_MESO }) }),
        makeQuickPill({ id: 'dx_wdpmt', label: 'WDPMT', active: dx === WDPMT, values: v, buildPatch: () => ({ dx: WDPMT }) }),
        makeQuickPill({ id: 'dx_rmh', label: 'Reactive (RMH)', active: dx === RMH, values: v, buildPatch: () => ({ dx: RMH }) }),
      ],
    };
  } else if (isPsogiBranch) {
    const cat = v.psogiCategory || PSOGI_LOW;
    const psogiSettled = dx === PSOGI && (cat === PSOGI_ACELLULAR || Boolean(v.primarySite));
    step2 = {
      id: 'bap1_mtap_or_psogi',
      title: '2. PSOGI 2016 4-Tier Mucinous Peritoneal Disease Gate',
      state: psogiSettled ? 'settled' : 'next',
      summary: `PSOGI tier: ${dx === PSOGI ? cat : 'Mucinous adenocarcinoma'} \u00b7 Primary: ${v.primarySite || 'not stated'} \u00b7 Appendiceal markers: ${['CK20', 'CDX2', 'SATB2'].filter((m) => pos(m)).join(', ') || 'pending'}.`,
      rule: 'PSOGI 2016 separates Acellular mucin (cut deeper levels & inspect appendix), Low-grade mucinous carcinoma peritonei (scant low-grade strips), High-grade (any high-grade atypia/cribriforming), and High-grade with signet ring cells.',
      atlasTarget: { fieldId: 'dx', groupHeading: 'Mucinous carcinoma peritonei / pseudomyxoma' },
      jumpField: 'psogiCategory',
      quickPills: [
        makeQuickPill({ id: 'psogi_acell', label: 'Acellular mucin', active: dx === PSOGI && cat === PSOGI_ACELLULAR, values: v, buildPatch: () => ({ dx: PSOGI, psogiCategory: PSOGI_ACELLULAR }) }),
        makeQuickPill({ id: 'psogi_low', label: 'PSOGI Low-grade', active: dx === PSOGI && cat === PSOGI_LOW, values: v, buildPatch: () => ({ dx: PSOGI, psogiCategory: PSOGI_LOW }) }),
        makeQuickPill({ id: 'psogi_high', label: 'PSOGI High-grade', active: dx === PSOGI && cat === PSOGI_HIGH, values: v, buildPatch: () => ({ dx: PSOGI, psogiCategory: PSOGI_HIGH }) }),
        makeQuickPill({ id: 'psogi_signet', label: 'PSOGI Signet-ring', active: dx === PSOGI && cat === PSOGI_SIGNET, values: v, buildPatch: () => ({ dx: PSOGI, psogiCategory: PSOGI_SIGNET }) }),
        makeQuickPill({
          id: 'psogi_app_panel',
          label: 'Appendiceal (CK20+/CDX2+/SATB2+)',
          active: v.primarySite === 'Appendiceal' && pos('CK20') && pos('CDX2') && pos('SATB2'),
          values: v,
          buildPatch: (cur) => {
            const pSet = new Set(Array.isArray(cur.ihcPos) ? cur.ihcPos : []);
            const nSet = new Set(Array.isArray(cur.ihcNeg) ? cur.ihcNeg : []);
            for (const m of ['CK20', 'CDX2', 'SATB2']) { pSet.add(m); nSet.delete(m); }
            return { dx: PSOGI, primarySite: 'Appendiceal', ihcPos: [...pSet], ihcNeg: [...nSet] };
          },
        }),
      ],
    };
  } else {
    const serousActive = pos('PAX8') && pos('WT1');
    const p53Done = v.p53 && v.p53 !== 'Not performed';
    const carcSettled = isBenignSpecific
      || (serousActive && p53Done)
      || (cup.quadrant !== 'CK7/CK20 pending' && (!serousActive || p53Done));

    step2 = {
      id: 'bap1_mtap_or_psogi',
      title: '2. CK7 \u00d7 CK20 Quadrant & Serous M\u00fcllerian (p53) Gate',
      state: carcSettled ? 'settled' : 'next',
      summary: `Coordinate: ${cup.quadrant} \u00b7 p53: ${v.p53 || 'Not performed'}${serousActive ? ' \u00b7 PAX8+/WT1+ serous profile active' : ''}.`,
      rule: 'In PAX8+/WT1+ peritoneal deposits, aberrant (overexpression, null or cytoplasmic) p53 with >3x nuclear pleomorphism confirms HGSC; wild-type p53 with uniform micropapillae favours LGSC; single-layered ciliated glands without desmoplasia represent benign endosalpingiosis.',
      atlasTarget: {
        fieldId: 'carcinomaType',
        groupHeading: v.p53 === 'Wild-type pattern' ? 'Low-grade serous carcinoma' : 'High-grade serous carcinoma',
      },
      jumpField: 'p53',
      quickPills: [
        ...CK7_CK20_QUADRANTS.map((q) => makeQuickPill({
          id: `p_quad_${q.ck7}_${q.ck20}`,
          label: q.label,
          active: cup.quadrant === q.id,
          values: v,
          buildPatch: (cur) => setPeritonealQuadrantPatch(cur, q.ck7, q.ck20),
        })),
        makeQuickPill({
          id: 'p_p53_over',
          label: 'p53: Aberrant (HGSC)',
          active: /^Aberrant/.test(v.p53 || ''),
          values: v,
          buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'p53', 'Aberrant, overexpression'),
        }),
        makeQuickPill({
          id: 'p_p53_wt',
          label: 'p53: Wild-type (LGSC)',
          active: v.p53 === 'Wild-type pattern',
          values: v,
          buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'p53', 'Wild-type pattern'),
        }),
        makeQuickPill({
          id: 'p_switch_psogi',
          label: 'Switch to PSOGI Mucinous',
          active: dx === PSOGI,
          values: v,
          buildPatch: () => ({ dx: PSOGI, psogiCategory: PSOGI_LOW }),
        }),
      ],
    };
  }

  // Gate 3: Site Transcription-Factor Gate with 1-click Apply derived primarySite & carcinomaType
  const syncCand = derivePeritonealSyncCandidate(v, cup, ihcMap);
  const needsSync = Boolean(
    syncCand
    && Object.entries(syncCand.patch).some(([k, val]) => String(v[k] ?? '') !== String(val))
  );

  const gate3Settled = isMesoBranch
    || isBenignSpecific
    || (dx === PSOGI && (v.psogiCategory === PSOGI_ACELLULAR || Boolean(v.primarySite)))
    || (dx === PERITONEAL_METASTATIC && Boolean(v.primarySite) && !needsSync);

  const step3 = {
    id: 'cup_primary_tf',
    title: '3. Site Transcription-Factor & Primary Origin Gate',
    state: gate3Settled ? 'settled' : 'next',
    summary: `Primary site: ${v.primarySite || 'not stated'} \u00b7 Carcinoma type: ${dx === PERITONEAL_METASTATIC ? (v.carcinomaType || 'Adenocarcinoma') : dx}${cup.topSite ? ` \u00b7 Derived CUP match: ${cup.topSite}` : ''}.`,
    rule: 'Always test GATA3/ER alongside CDX2/SATB2 and PAX8/WT1 in dyscohesive or signet-ring peritoneal infiltrates: metastatic lobular breast carcinoma closely mimics gastric/appendiceal signet-ring cell carcinoma.',
    atlasTarget: { fieldId: 'carcinomaType', groupHeading: 'Poorly cohesive (signet-ring cell) carcinoma' },
    jumpField: 'primarySite',
    quickPills: [
      ...(needsSync ? [makeQuickPill({
        id: 'apply_peri_sync',
        label: `\u27f3 Apply derived primarySite & carcinomaType: ${syncCand.label}`,
        title: `Apply derived peritoneal diagnosis (${syncCand.label})`,
        active: false,
        toast: `Applied ${syncCand.label}`,
        values: v,
        buildPatch: () => syncCand.patch,
      })] : []),
      makeQuickPill({ id: 'ptf_pax8', label: 'PAX8+', active: pos('PAX8'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'PAX8', 'pos') }),
      makeQuickPill({ id: 'ptf_wt1', label: 'WT1+', active: pos('WT1'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'WT1', 'pos') }),
      makeQuickPill({ id: 'ptf_er', label: 'ER+', active: pos('ER'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'ER', 'pos') }),
      makeQuickPill({ id: 'ptf_p53', label: 'p53: Null', active: v.p53 === 'Aberrant, null', values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'p53', 'Aberrant, null') }),
      makeQuickPill({ id: 'ptf_cdx2', label: 'CDX2+', active: pos('CDX2'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'CDX2', 'pos') }),
      makeQuickPill({ id: 'ptf_satb2', label: 'SATB2+', active: pos('SATB2'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'SATB2', 'pos') }),
      makeQuickPill({ id: 'ptf_gata3', label: 'GATA3+', active: pos('GATA3'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'GATA3', 'pos') }),
      makeQuickPill({ id: 'ptf_ttf1', label: 'TTF-1+', active: pos('TTF-1'), values: v, buildPatch: (cur) => togglePeritonealIhcPatch(cur, 'TTF-1', 'pos') }),
    ],
  };

  // Gate 4: Benign Peritoneal Mimics & Infective Granuloma (ZN + GMS) Gate
  const isInfectiveGran = dx === GRANULOMA && ['Necrotising granulomas', 'Non-necrotising granulomas'].includes(v.granType);
  const gate4Settled = !isInfectiveGran || Boolean(v.specialStains && v.specialStains !== 'Not performed');

  const step4 = {
    id: 'benign_granuloma',
    title: '4. Benign Peritoneal Mimics & Infective Granuloma (ZN + GMS) Gate',
    state: gate4Settled ? 'settled' : 'next',
    summary: dx === GRANULOMA
      ? `Granulomatous inflammation (${v.granType || 'Foreign-body reaction to suture'}) \u00b7 ZN & Grocott: ${v.specialStains || 'Not performed'}.`
      : (PERITONEAL_BENIGN.includes(dx)
        ? `Benign serosal diagnosis active: ${dx}.`
        : 'Malignant / mesothelial pathway active — benign serosal mimics (endometriosis, endosalpingiosis, deciduosis, tuberculous peritonitis) excluded.'),
    rule: 'Tuberculous and fungal peritonitis closely mimic miliary peritoneal carcinomatosis at laparoscopy: record ZN and Grocott (GMS) stains on all necrotising or non-necrotising epithelioid granulomas. Remember deciduosis is keratin-negative!',
    atlasTarget: { fieldId: 'dx', groupHeading: dx === ENDOSALPINGIOSIS ? 'Endosalpingiosis / M\u00fcllerian inclusions' : 'Endometriosis' },
    jumpField: dx === GRANULOMA ? 'specialStains' : 'dx',
    quickPills: [
      makeQuickPill({ id: 'ben_endo', label: 'Endometriosis', active: dx === ENDOMETRIOSIS, values: v, buildPatch: () => ({ dx: ENDOMETRIOSIS }) }),
      makeQuickPill({ id: 'ben_endosalp', label: 'Endosalpingiosis', active: dx === ENDOSALPINGIOSIS, values: v, buildPatch: () => ({ dx: ENDOSALPINGIOSIS }) }),
      makeQuickPill({ id: 'ben_decid', label: 'Deciduosis', active: dx === DECIDUOSIS, values: v, buildPatch: () => ({ dx: DECIDUOSIS }) }),
      makeQuickPill({ id: 'ben_nec_gran', label: 'Necrotising granulomas', active: dx === GRANULOMA && v.granType === 'Necrotising granulomas', values: v, buildPatch: () => ({ dx: GRANULOMA, granType: 'Necrotising granulomas' }) }),
      makeQuickPill({ id: 'ben_zngms_neg', label: 'ZN & GMS: Negative', active: dx === GRANULOMA && v.specialStains === 'Negative', values: v, buildPatch: () => ({ dx: GRANULOMA, granType: v.granType === 'Non-necrotising granulomas' ? 'Non-necrotising granulomas' : 'Necrotising granulomas', specialStains: 'Negative' }) }),
      makeQuickPill({ id: 'ben_zngms_pend', label: 'ZN & GMS: Pending', active: dx === GRANULOMA && v.specialStains === 'Pending', values: v, buildPatch: () => ({ dx: GRANULOMA, granType: v.granType === 'Non-necrotising granulomas' ? 'Non-necrotising granulomas' : 'Necrotising granulomas', specialStains: 'Pending' }) }),
    ],
  };

  // Pending stains & molecular recommendations (strictly QMH displayNames & canonical special stains)
  const recSpecial = [];
  const recIhc = [];
  const recMol = [];
  const extraReasons = [];
  const addSp = (s) => { if (!recSpecial.includes(s)) recSpecial.push(s); };
  const addIhc = (s) => {
    if (QMH_CUP_DISPLAY_STAINS.has(s) && !stOf(s) && !recIhc.includes(s)) recIhc.push(s);
  };

  if (isInfectiveGran && (!v.specialStains || v.specialStains === 'Not performed' || v.specialStains === 'Pending')) {
    addSp('ZN');
    addSp('GMS');
  } else if (isMesoBranch) {
    if (mesoPosCount < 2) {
      addIhc('Calretinin');
      addIhc('WT1');
      addIhc('CK5/6');
      addIhc('HBME-1');
    }
    if (carcNegCount < 2) {
      addIhc('Ber-EP4');
      addIhc('PAX8');
      addIhc('CDX2');
    }
    if (dx === ATYPICAL_MESO && v.bap1 === 'Retained' && v.mtap === 'Retained') {
      recMol.push('CDKN2A (p16) homozygous deletion FISH');
    }
  } else if (dx === PSOGI) {
    if ((v.psogiCategory || PSOGI_LOW) === PSOGI_ACELLULAR) {
      extraReasons.push('Levels');
    } else {
      addIhc('CK20');
      addIhc('CDX2');
      addIhc('SATB2');
      addIhc('CK7');
      addIhc('PAX8');
    }
  } else if (dx === PERITONEAL_METASTATIC) {
    if (['High-grade serous carcinoma', 'Low-grade serous carcinoma'].includes(v.carcinomaType)) {
      addIhc('PAX8');
      addIhc('WT1');
      addIhc('ER');
      if (!v.p53 || v.p53 === 'Not performed') addIhc('p53');
      addIhc('Calretinin');
      addIhc('Ber-EP4');
    } else {
      for (const s of cup.recommendedIhc) addIhc(s);
    }
  } else if (dx === ENDOMETRIOSIS) {
    addIhc('ER');
    addIhc('CD10');
  } else if (dx === ENDOSALPINGIOSIS) {
    addIhc('PAX8');
    addIhc('WT1');
  }

  const funnelSteps = [step1, step2, step3, step4];
  const firstUnsettled = funnelSteps.find((s) => s.state !== 'settled');
  const nextTest = firstUnsettled
    ? (recSpecial.length
      ? `${firstUnsettled.title.replace(/^\d+\.\s*/, '')} (${recSpecial.join(', ')})`
      : (recIhc.length ? `${firstUnsettled.title.replace(/^\d+\.\s*/, '')} (${recIhc.slice(0, 3).join(', ')})` : firstUnsettled.title.replace(/^\d+\.\s*/, '')))
    : (recIhc.length ? `Consider confirmatory stains: ${recIhc.slice(0, 3).join(', ')}` : '');

  const activeMatrixGroup = peritonealMatrixGroupForDx(v);
  const discriminatorCards = buildPeritonealMatrixCards(activeMatrixGroup, v);

  return {
    dx,
    mesoPosCount,
    epiPosCount,
    epiNegCount,
    carcNegCount,
    isMesoBranch,
    isPsogiBranch,
    cup,
    ihcMap,
    syncCandidate: syncCand,
    needsSync,
    headline: peritonealEntityDx(v),
    funnelSteps,
    activeMatrixGroup,
    discriminatorCards,
    recommendedSpecial: recSpecial,
    recommendedIhc: recIhc,
    recommendedMol: recMol,
    extraReasons,
    nextTest,
    derivationBasis: isMesoBranch
      ? `IMIG 2024 (${mesoPosCount} meso+ / ${carcNegCount} carc\u2212)`
      : (dx === PSOGI ? `PSOGI 2016 (${v.psogiCategory || PSOGI_LOW})` : (cup.quadrant !== 'CK7/CK20 pending' ? `${cup.quadrant}${cup.topSite ? ` \u00b7 ${cup.topSite}` : ''}` : 'IMIG 2024 / PSOGI / RCPath G167')),
  };
}

export function buildPeritonealAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = derivePeritonealNodule(v);

  const contextPills = [];
  if (d.mesoPosCount > 0 || d.isMesoBranch) contextPills.push(`Meso ${d.mesoPosCount}/4`);
  if (d.epiNegCount > 0 || d.isMesoBranch) contextPills.push(`Epi\u2212 ${d.epiNegCount}/3`);
  if (!d.isMesoBranch && d.cup.quadrant !== 'CK7/CK20 pending') contextPills.push(d.cup.quadrant);
  if (v.bap1 === 'Lost' || v.mtap === 'Lost') contextPills.push(`${[v.bap1 === 'Lost' ? 'BAP1' : '', v.mtap === 'Lost' ? 'MTAP' : ''].filter(Boolean).join('/')} lost`);

  const requestedGroup = drawerState?.matrixGroup || drawerState?.matrixFamily || '';
  const activeMatrixGroup = PERITONEAL_MATRIX_GROUPS.some((g) => g.id === requestedGroup)
    ? requestedGroup
    : d.activeMatrixGroup;
  const matrixCards = activeMatrixGroup === d.activeMatrixGroup
    ? d.discriminatorCards
    : buildPeritonealMatrixCards(activeMatrixGroup, v);

  const stripPills = [];
  if (d.isMesoBranch) {
    stripPills.push({ text: `IMIG ${d.mesoPosCount}+ / ${d.carcNegCount}\u2212`, cls: 'cns-grade-pill' });
  } else if (d.cup.quadrant !== 'CK7/CK20 pending') {
    stripPills.push({ text: d.cup.quadrant, cls: 'cns-grade-pill' });
  }
  if (v.stainsPending || (v.dx === GRANULOMA && v.specialStains === 'Pending')) {
    stripPills.push({ text: 'Stains pending', cls: 'cns-stage-pill is-prelim' });
  }

  const allPending = [...d.recommendedSpecial, ...d.recommendedIhc, ...d.recommendedMol];
  const patchOnHold = {
    stainsPending: true,
    ...(v.dx === GRANULOMA && ['Necrotising granulomas', 'Non-necrotising granulomas'].includes(v.granType) && (!v.specialStains || v.specialStains === 'Not performed')
      ? { specialStains: 'Pending' }
      : {}),
  };

  return {
    rawDerivation: d,
    badge: 'Peritoneal / IMIG / PSOGI Algorithm',
    title: PERITONEAL_MATRIX_GROUPS.find((g) => g.id === activeMatrixGroup)?.title || 'Peritoneal nodule diagnostic funnel',
    contextPills,
    stripAriaLabel: 'Peritoneal nodule IMIG, PSOGI and CUP algorithmic summary',
    stripTitle: d.headline,
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: PERITONEAL_MATRIX_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      shortLabel: g.shortLabel,
      title: g.title,
      matched: d.activeMatrixGroup === g.id,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'Derived Peritoneal Biopsy Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: d.needsSync,
      overrideBadge: 'Unsynced IHC origin',
      clearLabel: 'Apply derived origin',
      clearTitle: d.syncCandidate ? `Apply ${d.syncCandidate.label}` : 'Apply derived primary site and carcinoma type',
      clearPatch: d.syncCandidate ? d.syncCandidate.patch : null,
      modeToggle: {
        label: v.stainsPending ? 'Stains: Pending' : 'Stains: Final',
        title: 'Toggle Further stains pending supplementary-report comment',
        active: Boolean(v.stainsPending),
        fieldId: 'stainsPending',
        nextValue: !v.stainsPending,
      },
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: allPending.length
          ? `Put part on Hold, tick Further stains pending, and queue studies (${allPending.join(', ')})`
          : 'All recommended peritoneal stains are already recorded',
        recommendedSpecial: d.recommendedSpecial,
        recommendedIhc: d.recommendedIhc,
        recommendedMol: d.recommendedMol,
        extraReasons: d.extraReasons,
        patchOnHold,
      },
    },
  };
}

export function renderPeritonealAlgoDrawer(container, ctx = {}) {
  const v = ctx.part?.values || {};
  const view = ctx.view || buildPeritonealAlgoView(v, ctx.drawerState || {});
  const defaultLabelForField = (f, opt) => (f?.optionLabels && Object.prototype.hasOwnProperty.call(f.optionLabels, opt) ? f.optionLabels[opt] : String(opt ?? ''));
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    labelForField: ctx.labelForField || defaultLabelForField,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ((card) => {
      if (card?.choosePatch && ctx.onApplyPatch) ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
    }),
  });
}

// ============================================================================
// ADAPTER 3: `lymph_node` (`Lymph node excision`)
// ============================================================================

export const LYMPH_NODE_MATRIX_GROUPS = Object.freeze([
  Object.freeze({
    id: 'sln_staging',
    label: 'SLN & Deposit Staging',
    shortLabel: 'SLN Staging',
    title: 'Breast (CAP 4.11 / AJCC 8e), Vulval (AJCC 9e) & Extranodal Extension / Post-NACT ypN thresholds',
  }),
  Object.freeze({
    id: 'cup_carcinoma',
    label: 'CUP Nodal Metastasis',
    shortLabel: 'CUP Carcinoma',
    title: 'Nodal metastatic carcinoma primary origin \u2014 Breast, Lung, Colorectal, Thyroid, M\u00fcllerian, Prostatic & Squamous',
  }),
  Object.freeze({
    id: 'melanoma_vs_naevus',
    label: 'Melanoma & Benign Mimics',
    shortLabel: 'Melanoma / Mimics',
    title: 'Metastatic melanoma (any-cell-positive rule) vs Benign Capsular Nodal Naevus & Pelvic Endosalpingiosis',
  }),
  Object.freeze({
    id: 'reactive_granuloma',
    label: 'Reactive & Granuloma',
    shortLabel: 'Reactive / Granuloma',
    title: 'Reactive follicular hyperplasia, non-necrotising sarcoid/draining granulomas & necrotising TB/fungal lymphadenitis',
  }),
]);

function lymphNodeMatrixGroupForValues(v) {
  const res = v.result || 'Negative - reactive';
  if (res === 'Metastatic malignant melanoma' || v.criteria === 'Melanoma') return 'melanoma_vs_naevus';
  if (res === 'Granulomatous inflammation') return 'reactive_granuloma';
  if (v.criteria === 'Breast' || v.criteria === 'Vulva' || res === 'Isolated tumour cells') return 'sln_staging';
  if (res === 'Metastatic carcinoma' || res === 'Other metastatic tumour') return 'cup_carcinoma';
  return 'reactive_granuloma';
}

export function buildLymphNodeMatrixCards(groupId = 'sln_staging', values = {}) {
  const v = values || {};
  const res = v.result || 'Negative - reactive';
  const mm = depositMm(v);
  const breastCat = metCategory(v);
  const vulvaCat = vulvaCategory(v);
  const tx = treatmentEffect(v);
  const ihcMap = extractLymphNodeIhcMap(v);
  const cup = deriveCupCoordinate(ihcMap);
  const stOf = (n) => ihcMap[canonMarker(n)] || null;
  const pos = (...ns) => ns.some((n) => ['pos', 'focal', 'weak'].includes(stOf(n)));
  const neg = (...ns) => ns.some((n) => stOf(n) === 'neg');

  const cards = [
    // ==================== 1. SLN STAGING (6 cards) ====================
    {
      id: 'ln_breast_macro',
      group: 'sln_staging',
      entity: 'Breast macrometastasis (> 2 mm)',
      gradeLabel: 'CAP Breast 4.11 / AJCC 8e \u00b7 Largest contiguous cluster > 2.0 mm (including extranodal component)',
      atlasTarget: { fieldId: 'criteria', groupHeading: 'Breast: the largest deposit' },
      isSelected: v.criteria === 'Breast' && res === 'Metastatic carcinoma' && breastCat === 'Macrometastasis',
      choosePatch: { criteria: 'Breast', result: 'Metastatic carcinoma', metCategory: 'Macrometastasis' },
      criteria: [
        { label: 'Breast staging criteria active', state: v.criteria === 'Breast' ? 1 : (v.criteria === 'Melanoma' ? -1 : 0) },
        { label: 'Largest contiguous deposit > 2.0 mm', state: mm !== null ? (mm > 2 ? 1 : -1) : (v.metCategory === 'Macrometastasis' ? 1 : 0) },
      ],
    },
    {
      id: 'ln_breast_micro',
      group: 'sln_staging',
      entity: 'Breast micrometastasis (> 0.2 to 2.0 mm or > 200 cells, pN1mi)',
      gradeLabel: 'CAP Breast 4.11 / AJCC 8e \u00b7 > 0.2\u20132.0 mm or > 200 cells in a single node cross-section',
      atlasTarget: { fieldId: 'criteria', groupHeading: 'Breast: the largest deposit' },
      isSelected: v.criteria === 'Breast' && res === 'Metastatic carcinoma' && breastCat === 'Micrometastasis',
      choosePatch: { criteria: 'Breast', result: 'Metastatic carcinoma', metCategory: 'Micrometastasis' },
      criteria: [
        { label: 'Breast staging criteria active', state: v.criteria === 'Breast' ? 1 : (v.criteria === 'Melanoma' ? -1 : 0) },
        { label: 'Deposit > 0.2 mm to 2.0 mm (or > 200 cells)', state: mm !== null ? (mm > 0.2 && mm <= 2 ? 1 : (mm > 2 ? -1 : 0)) : (v.metCategory === 'Micrometastasis' ? 1 : 0) },
      ],
    },
    {
      id: 'ln_itc',
      group: 'sln_staging',
      entity: 'Isolated tumour cells (\u2264 0.2 mm and \u2264 200 cells, pN0(i+))',
      gradeLabel: 'Breast / Vulval SLN \u00b7 Counted as examined (0 positive nodes), not as a metastasis (invalid in Melanoma!)',
      atlasTarget: { fieldId: 'criteria', groupHeading: 'Breast: the largest deposit' },
      isSelected: res === 'Isolated tumour cells',
      choosePatch: { criteria: v.criteria === 'Vulva' ? 'Vulva' : 'Breast', result: 'Isolated tumour cells' },
      criteria: [
        { label: 'Cluster \u2264 0.2 mm and \u2264 200 cells (AE1/AE3 or MNF116+)', state: mm !== null ? (mm <= 0.2 ? 1 : -1) : (pos('MNF116', 'AE1/AE3') ? 1 : 0) },
        { label: 'Not Melanoma criteria (melanoma has no ITC category)', state: v.criteria === 'Melanoma' ? -1 : (['Breast', 'Vulva'].includes(v.criteria) ? 1 : 0) },
      ],
    },
    {
      id: 'ln_breast_nact',
      group: 'sln_staging',
      entity: 'Post-presurgical therapy nodal response / fibrous scar (ypN)',
      gradeLabel: 'CAP Breast 4.11 \u00b7 Measure only largest contiguous viable focus (exclude intervening fibrosis)',
      atlasTarget: { fieldId: 'criteria', groupHeading: 'Breast: after presurgical therapy' },
      isSelected: v.criteria === 'Breast' && tx !== TREATMENT.none,
      choosePatch: {
        criteria: 'Breast',
        result: isLnMetastatic(v) ? 'Metastatic carcinoma' : 'Negative - reactive',
        treatmentEffect: isLnMetastatic(v) ? TREATMENT.response : TREATMENT.scarring,
      },
      criteria: [
        { label: 'Breast presurgical therapy recorded', state: tx !== TREATMENT.none ? 1 : 0 },
        { label: 'Concordant nodal result & therapy response', state: ((tx === TREATMENT.scarring || tx === TREATMENT.noScarring) && !isLnNegative(v)) || ((tx === TREATMENT.response || tx === TREATMENT.noResponse) && isLnNegative(v)) ? -1 : (tx !== TREATMENT.none ? 1 : 0) },
      ],
    },
    {
      id: 'ln_vulva_ajcc9',
      group: 'sln_staging',
      entity: 'Vulval SCC regional node metastasis (AJCC 9e: pN1mi / pN1a / pN1b / pN1c)',
      gradeLabel: 'CAP Vulva 5.1 \u00b7 >0.2\u20132 mm pN1mi \u00b7 >2\u20135 mm pN1a \u00b7 >5 mm pN1b \u00b7 ENE pN1c (inguinofemoral only)',
      atlasTarget: { fieldId: 'criteria', groupHeading: 'Vulval carcinoma: the largest deposit' },
      isSelected: v.criteria === 'Vulva' && res === 'Metastatic carcinoma',
      choosePatch: { criteria: 'Vulva', result: 'Metastatic carcinoma' },
      criteria: [
        { label: 'Vulval criteria active', state: v.criteria === 'Vulva' ? 1 : 0 },
        { label: `Deposit > 0.2 mm${vulvaCat ? ` (${vulvaCat})` : ''}`, state: mm !== null ? (mm > 0.2 ? 1 : -1) : 0 },
      ],
    },
    {
      id: 'ln_ene',
      group: 'sln_staging',
      entity: 'Nodal metastasis with extranodal extension (\u2264 2 mm vs > 2 mm)',
      gradeLabel: 'Capsular breach into perinodal fat \u00b7 Record perpendicular extent (\u2264 2 mm vs > 2 mm)',
      atlasTarget: { fieldId: 'criteria', groupHeading: 'Extranodal extension' },
      isSelected: isLnMetastatic(v) && v.extranodal === 'Present',
      choosePatch: { result: isLnMetastatic(v) ? res : 'Metastatic carcinoma', extranodal: 'Present' },
      criteria: [
        { label: 'Extranodal extension present', state: v.extranodal === 'Present' ? 1 : (v.extranodal === 'Absent' ? -1 : 0) },
        { label: 'Extent beyond capsule (\u2264 2 mm vs > 2 mm) recorded', state: v.extranodal === 'Present' && Boolean(v.eneExtent) ? 1 : 0 },
      ],
    },

    // ==================== 2. CUP NODAL CARCINOMA (7 cards) ====================
    {
      id: 'ln_cup_breast',
      group: 'cup_carcinoma',
      entity: 'Metastatic breast carcinoma (CK7+ / GATA3+ / ER+)',
      gradeLabel: 'Axillary / supraclavicular CUP \u00b7 CK7+/CK20\u2212, GATA3+, ER/PR\u00b1, GCDFP-15\u00b1 (PAX8\u2212)',
      atlasTarget: { fieldId: 'criteria', groupHeading: 'Breast: the largest deposit' },
      isSelected: res === 'Metastatic carcinoma' && (v.criteria === 'Breast' || /breast/i.test(v.tumourType || '')),
      choosePatch: { result: 'Metastatic carcinoma', tumourType: 'carcinoma, in keeping with a breast primary' },
      criteria: [
        { label: 'GATA3+ and/or ER+', state: pos('GATA3', 'ER', 'GCDFP-15') ? 1 : (neg('GATA3') && neg('ER') ? -1 : 0) },
        { label: 'PAX8\u2212 & TTF-1\u2212', state: pos('PAX8', 'TTF-1') ? -1 : (pos('CK7') ? 1 : 0) },
      ],
    },
    {
      id: 'ln_cup_lung',
      group: 'cup_carcinoma',
      entity: 'Metastatic lung adenocarcinoma (CK7+ / TTF-1+ / Napsin A+)',
      gradeLabel: 'Cervical / mediastinal CUP \u00b7 TTF-1+ & Napsin A+; confirm PAX8\u2212/Thyroglobulin\u2212 in neck nodes',
      atlasTarget: { fieldId: 'result', groupHeading: 'Metastatic carcinoma across sites (GI, thyroid, squamous)' },
      isSelected: res === 'Metastatic carcinoma' && /lung|pulmonary/i.test(v.tumourType || ''),
      choosePatch: { result: 'Metastatic carcinoma', tumourType: 'adenocarcinoma, in keeping with a lung primary' },
      criteria: [
        { label: 'TTF-1+ & Napsin A+', state: pos('TTF-1', 'Napsin A') ? 1 : (neg('TTF-1') ? -1 : 0) },
        { label: 'PAX8\u2212 & Thyroglobulin\u2212', state: pos('PAX8', 'Thyroglobulin') ? -1 : (pos('CK7') ? 1 : 0) },
      ],
    },
    {
      id: 'ln_cup_crc',
      group: 'cup_carcinoma',
      entity: 'Metastatic colorectal adenocarcinoma (CK20+ / CDX2+ / SATB2+)',
      gradeLabel: 'Mesenteric / Virchow left supraclavicular node \u00b7 CK7\u2212 / CK20+ / CDX2+ / SATB2+',
      atlasTarget: { fieldId: 'result', groupHeading: 'Metastatic carcinoma across sites (GI, thyroid, squamous)' },
      isSelected: res === 'Metastatic carcinoma' && /colorectal|colon/i.test(v.tumourType || ''),
      choosePatch: { result: 'Metastatic carcinoma', tumourType: 'adenocarcinoma, in keeping with a colorectal primary' },
      criteria: [
        { label: 'CK20+ & CK7\u2212', state: cup.quadrant === 'CK7\u2212/CK20+' ? 1 : (pos('CK7') && neg('CK20') ? -1 : 0) },
        { label: 'CDX2+ / SATB2+', state: pos('CDX2', 'SATB2') ? 1 : (neg('CDX2') && neg('SATB2') ? -1 : 0) },
      ],
    },
    {
      id: 'ln_cup_thyroid',
      group: 'cup_carcinoma',
      entity: 'Metastatic papillary / medullary thyroid carcinoma',
      gradeLabel: 'Cervical node \u00b7 PTC: TTF-1+ / PAX8+ / Thyroglobulin+ \u00b7 Medullary: Calcitonin+ / TTF-1+ / Synaptophysin+',
      atlasTarget: { fieldId: 'result', groupHeading: 'Metastatic carcinoma across sites (GI, thyroid, squamous)' },
      isSelected: res === 'Metastatic carcinoma' && /thyroid/i.test(v.tumourType || ''),
      choosePatch: {
        result: 'Metastatic carcinoma',
        tumourType: pos('Calcitonin')
          ? 'medullary thyroid carcinoma, in keeping with a thyroid primary'
          : 'papillary thyroid carcinoma, in keeping with a thyroid primary',
      },
      criteria: [
        { label: 'Thyroglobulin+, Calcitonin+ or TTF-1+/PAX8+ co-expression', state: pos('Thyroglobulin', 'Calcitonin') || (pos('TTF-1') && pos('PAX8')) ? 1 : (neg('TTF-1') && neg('PAX8') ? -1 : 0) },
        { label: 'Napsin A\u2212', state: pos('Napsin A') && !pos('PAX8', 'Thyroglobulin') ? -1 : 0 },
      ],
    },
    {
      id: 'ln_cup_mullerian',
      group: 'cup_carcinoma',
      entity: 'Metastatic tubo-ovarian / endometrial carcinoma (PAX8+)',
      gradeLabel: 'Pelvic / para-aortic / inguinal node \u00b7 PAX8+ / WT1+ (serous; exclude bland endosalpingiosis!)',
      atlasTarget: { fieldId: 'result', groupHeading: 'Benign nodal mimics (capsular naevus & endosalpingiosis)' },
      isSelected: res === 'Metastatic carcinoma' && /ovarian|m\u00fcllerian|endometrial|serous/i.test(v.tumourType || ''),
      choosePatch: { result: 'Metastatic carcinoma', tumourType: neg('WT1') ? 'adenocarcinoma, in keeping with an endometrial primary' : 'serous carcinoma, in keeping with a tubo-ovarian (M\u00fcllerian) primary' },
      criteria: [
        { label: 'PAX8+ (& WT1+ or ER+)', state: pos('PAX8') ? 1 : (neg('PAX8') ? -1 : 0) },
        { label: 'TTF-1\u2212 & CA-IX\u2212', state: pos('TTF-1', 'CA-IX') ? -1 : 0 },
      ],
    },
    {
      id: 'ln_cup_prostate',
      group: 'cup_carcinoma',
      entity: 'Metastatic prostatic adenocarcinoma (NKX3.1+ / PSA+)',
      gradeLabel: 'Pelvic / para-aortic / left supraclavicular node \u00b7 CK7\u2212 / CK20\u2212 / NKX3.1+ / PSA+',
      atlasTarget: { fieldId: 'result', groupHeading: 'Metastatic carcinoma across sites (GI, thyroid, squamous)' },
      isSelected: res === 'Metastatic carcinoma' && /prostat/i.test(v.tumourType || ''),
      choosePatch: { result: 'Metastatic carcinoma', tumourType: 'adenocarcinoma, in keeping with a prostatic primary' },
      criteria: [
        { label: 'NKX3.1+ and/or PSA+', state: pos('NKX3.1', 'PSA') ? 1 : (neg('NKX3.1') && neg('PSA') ? -1 : 0) },
        { label: 'CK7\u2212 / CK20\u2212', state: cup.quadrant === 'CK7\u2212/CK20\u2212' ? 1 : 0 },
      ],
    },
    {
      id: 'ln_cup_scc',
      group: 'cup_carcinoma',
      entity: 'Metastatic squamous cell carcinoma (p40+ / CK5/6+ / p16\u00b1)',
      gradeLabel: 'Cervical (test p16 / EBER ISH!) or inguinofemoral node \u00b7 p40+ / p63+ / CK5/6+',
      atlasTarget: { fieldId: 'result', groupHeading: 'Metastatic carcinoma across sites (GI, thyroid, squamous)' },
      isSelected: res === 'Metastatic carcinoma' && /squamous/i.test(v.tumourType || ''),
      choosePatch: { result: 'Metastatic carcinoma', tumourType: 'squamous cell carcinoma' },
      criteria: [
        { label: 'p40+ / p63+ / CK5/6+', state: pos('p40', 'p63', 'CK5/6') ? 1 : (neg('p40') ? -1 : 0) },
        { label: 'TTF-1\u2212 & GATA3\u2212', state: pos('TTF-1') ? -1 : 0 },
      ],
    },

    // ==================== 3. MELANOMA VS BENIGN MIMICS (3 cards) ====================
    {
      id: 'ln_melanoma',
      group: 'melanoma_vs_naevus',
      entity: 'Metastatic malignant melanoma (any tumour cells positive)',
      gradeLabel: 'AJCC 8e \u00b7 Subcapsular sinus / parenchyma; SOX10+ / Melan-A+ / HMB45+ / PRAME+ (no ITC category!)',
      atlasTarget: { fieldId: 'criteria', groupHeading: 'Melanoma' },
      isSelected: res === 'Metastatic malignant melanoma',
      choosePatch: { criteria: 'Melanoma', result: 'Metastatic malignant melanoma' },
      criteria: [
        { label: 'SOX10+ / Melan-A+ with HMB45+ or PRAME+', state: pos('HMB45', 'PRAME') ? 1 : (neg('HMB45') && neg('PRAME') && isLnNegative(v) ? -1 : (pos('SOX10', 'Melan-A', 'S100') ? 1 : 0)) },
        { label: 'Subcapsular sinus or intraparenchymal atypia', state: Boolean(v.location) || res === 'Metastatic malignant melanoma' ? 1 : 0 },
      ],
    },
    {
      id: 'ln_nodal_naevus',
      group: 'melanoma_vs_naevus',
      entity: 'Benign capsular / trabecular nodal naevus (SLN mimic)',
      gradeLabel: 'Strictly fibrous capsule/trabeculae, bland nuclei, zero mitoses \u00b7 SOX10+ / Melan-A+, HMB45\u2212, PRAME\u2212, Ki-67 < 2%',
      atlasTarget: { fieldId: 'result', groupHeading: 'Benign nodal mimics (capsular naevus & endosalpingiosis)' },
      isSelected: isLnNegative(v) && pos('SOX10', 'Melan-A', 'S100') && (neg('HMB45') || neg('PRAME')),
      choosePatch: { result: 'Negative - reactive' },
      criteria: [
        { label: 'SOX10+ / S100+ / Melan-A+ restricted to fibrous capsule', state: pos('SOX10', 'S100', 'Melan-A') ? 1 : 0 },
        { label: 'HMB45\u2212 & PRAME\u2212 (Ki-67 < 2%)', state: neg('HMB45') || neg('PRAME') ? 1 : (pos('HMB45', 'PRAME') ? -1 : 0) },
      ],
    },
    {
      id: 'ln_endosalpingiosis',
      group: 'melanoma_vs_naevus',
      entity: 'Benign pelvic nodal endosalpingiosis (adenocarcinoma mimic)',
      gradeLabel: 'Pelvic / para-aortic node \u00b7 Bland single-layered ciliated PAX8+/WT1+ tubal glands without desmoplasia',
      atlasTarget: { fieldId: 'result', groupHeading: 'Benign nodal mimics (capsular naevus & endosalpingiosis)' },
      isSelected: isLnNegative(v) && pos('PAX8', 'WT1'),
      choosePatch: { result: 'Negative - reactive' },
      criteria: [
        { label: 'Bland ciliated tubal epithelium (PAX8+ / WT1+)', state: pos('PAX8', 'WT1') ? 1 : 0 },
        { label: 'Negative nodal result (0/y) — no stromal desmoplasia or atypia', state: isLnNegative(v) ? 1 : (isLnMetastatic(v) ? -1 : 0) },
      ],
    },

    // ==================== 4. REACTIVE & GRANULOMA (3 cards) ====================
    {
      id: 'ln_reactive',
      group: 'reactive_granuloma',
      entity: 'Reactive lymphoid hyperplasia (0/y)',
      gradeLabel: 'Polarised germinal centres with tingible-body macrophages; optional MNF116 / AE1/AE3 negative SLN screen',
      atlasTarget: { fieldId: 'result', groupHeading: 'Reactive hyperplasia & granulomatous lymphadenitis' },
      isSelected: isLnNegative(v) && !pos('SOX10', 'PAX8'),
      choosePatch: { result: 'Negative - reactive' },
      criteria: [
        { label: 'Preserved architecture & negative for metastasis', state: isLnNegative(v) ? 1 : -1 },
      ],
    },
    {
      id: 'ln_gran_nonnec',
      group: 'reactive_granuloma',
      entity: 'Non-necrotising epithelioid granulomatous lymphadenitis',
      gradeLabel: 'Sarcoidosis or tumour-draining sarcoid-like reaction \u00b7 Perform ZN/GMS & screen for occult carcinoma',
      atlasTarget: { fieldId: 'result', groupHeading: 'Reactive hyperplasia & granulomatous lymphadenitis' },
      isSelected: res === 'Granulomatous inflammation' && (v.granulomaType || 'Non-necrotising') === 'Non-necrotising',
      choosePatch: { result: 'Granulomatous inflammation', granulomaType: 'Non-necrotising' },
      criteria: [
        { label: 'Tight non-necrotising epithelioid granulomas', state: res === 'Granulomatous inflammation' && (v.granulomaType || 'Non-necrotising') === 'Non-necrotising' ? 1 : 0 },
      ],
    },
    {
      id: 'ln_gran_nec',
      group: 'reactive_granuloma',
      entity: 'Necrotising (caseating) granulomatous lymphadenitis',
      gradeLabel: 'Mycobacterial (TB) or fungal infection \u00b7 Mandatory ZN & Grocott (GMS) special stains',
      atlasTarget: { fieldId: 'result', groupHeading: 'Reactive hyperplasia & granulomatous lymphadenitis' },
      isSelected: res === 'Granulomatous inflammation' && v.granulomaType === 'Necrotising',
      choosePatch: { result: 'Granulomatous inflammation', granulomaType: 'Necrotising' },
      criteria: [
        { label: 'Caseating / central necrosis in epithelioid granulomas', state: res === 'Granulomatous inflammation' && v.granulomaType === 'Necrotising' ? 1 : 0 },
        { label: 'ZN and GMS special stains recorded', state: res === 'Granulomatous inflammation' && v.specialStains && v.specialStains !== 'Not performed' ? 1 : 0 },
      ],
    },
  ];

  return groupId === 'all' ? cards : cards.filter((c) => c.group === groupId);
}

export function deriveLymphNode(values = {}) {
  const v = values || {};
  const res = v.result || 'Negative - reactive';
  const criteria = v.criteria || '';
  const mm = depositMm(v);
  const breastCat = metCategory(v);
  const vulvaCat = vulvaCategory(v);
  const tx = treatmentEffect(v);
  const total = totalNodes(v);
  const involved = involvedNodes(v);
  const posNodes = positiveNodes(v);
  const counts = countPhrase(v);
  const ihcMap = extractLymphNodeIhcMap(v);
  const cup = deriveCupCoordinate(ihcMap);
  const stOf = (n) => ihcMap[canonMarker(n)] || null;
  const pos = (...ns) => ns.some((n) => ['pos', 'focal', 'weak'].includes(stOf(n)));
  const neg = (...ns) => ns.some((n) => stOf(n) === 'neg');

  const handoff = isLnLymphoma(v)
    ? {
      to: 'lymphoma_node',
      label: 'Lymphoma (WHO-HAEM5)',
      heading: 'Lymphoma work-up (WHO-HAEM5 / ICC)',
      reason: 'Effaced nodal architecture with an atypical lymphoid infiltrate should be classified on the dedicated Lymph node for lymphoma (WHO-HAEM5) template (structured B/T/Hodgkin IHC panel, Hans cell-of-origin, MYC/BCL2 FISH and clonality).',
    }
    : null;

  // Gate 1: Specimen / Sentinel Procedure, Staging Criteria & Nodal Result
  const criteriaDiscordant = (criteria === 'Breast' && res === 'Metastatic malignant melanoma')
    || (criteria === 'Vulva' && res === 'Metastatic malignant melanoma')
    || (criteria === 'Melanoma' && (res === 'Metastatic carcinoma' || res === 'Isolated tumour cells'));
  const gate1Settled = Boolean(res) && !isLnLymphoma(v) && !criteriaDiscordant;

  const step1 = {
    id: 'node_result_criteria',
    title: '1. Specimen / Sentinel Procedure, Staging Criteria & Nodal Result',
    state: gate1Settled ? 'settled' : 'next',
    summary: `Procedure: ${v.procedure || 'Excision'} \u00b7 Staging criteria: ${criteria || 'Not applied'} \u00b7 Result: ${res} ${counts}.`,
    rule: 'Select Breast (CAP 4.11 / AJCC 8e), Melanoma (AJCC 8e — any tumour cells positive, no ITC category!) or Vulva (CAP 5.1 / AJCC 9e) when regional staging applies; leave Not applied for non-staged diagnostic or CUP node biopsies.',
    quickField: 'result',
    jumpField: 'criteria',
    atlasTarget: { fieldId: 'criteria', groupHeading: criteria === 'Melanoma' ? 'Melanoma' : (criteria === 'Vulva' ? 'Vulval carcinoma: the largest deposit' : 'Breast: the largest deposit') },
    quickPills: [
      makeQuickPill({ id: 'crit_none', label: 'Criteria: None', active: criteria === '', values: v, buildPatch: () => ({ criteria: '' }) }),
      makeQuickPill({ id: 'crit_breast', label: 'Breast (CAP 4.11)', active: criteria === 'Breast', values: v, buildPatch: () => ({ criteria: 'Breast' }) }),
      makeQuickPill({ id: 'crit_mel', label: 'Melanoma (AJCC 8e)', active: criteria === 'Melanoma', values: v, buildPatch: () => ({ criteria: 'Melanoma' }) }),
      makeQuickPill({ id: 'crit_vulva', label: 'Vulva (AJCC 9e)', active: criteria === 'Vulva', values: v, buildPatch: () => ({ criteria: 'Vulva' }) }),
      makeQuickPill({ id: 'proc_sln', label: 'Sentinel LN biopsy', active: v.procedure === 'Sentinel lymph node biopsy', values: v, buildPatch: (cur) => ({ procedure: 'Sentinel lymph node biopsy', criteria: cur.criteria || 'Breast' }) }),
    ],
  };

  // Gate 2: Deposit Size, Staging Thresholds, ENE & Post-NACT Response Gate
  const txDiscordant = criteria === 'Breast' && (
    ((tx === TREATMENT.scarring || tx === TREATMENT.noScarring) && (isLnMetastatic(v) || isLnItc(v)))
    || ((tx === TREATMENT.response || tx === TREATMENT.noResponse) && isLnNegative(v))
  );
  const eneNeedsExtent = isLnMetastatic(v) && v.extranodal === 'Present' && !v.eneExtent && criteria === 'Breast';
  let gate2Settled = !txDiscordant && !eneNeedsExtent;
  if (isLnMetastatic(v)) {
    if (criteria === 'Breast') {
      gate2Settled = gate2Settled
        && Boolean(breastCat)
        && !(mm !== null && mm <= 0.2 && !v.metCategory)
        && !(v.metCategory === 'Macrometastasis' && mm !== null && mm <= 2)
        && !(v.metCategory === 'Micrometastasis' && mm !== null && mm > 2);
    } else if (criteria === 'Melanoma') {
      gate2Settled = gate2Settled && res === 'Metastatic malignant melanoma' && mm !== null && Boolean(v.location);
    } else if (criteria === 'Vulva') {
      gate2Settled = gate2Settled && mm !== null && mm > 0.2;
    } else {
      gate2Settled = gate2Settled && mm !== null;
    }
  } else if (isLnItc(v)) {
    gate2Settled = gate2Settled && criteria !== 'Melanoma' && (mm === null || mm <= 0.2);
  }

  let depSummary = `Nodes: ${counts}`;
  if (isLnMetastatic(v) || isLnItc(v)) {
    depSummary += ` \u00b7 Largest deposit: ${mm !== null ? `${mm} mm` : 'not recorded'}`;
    if (breastCat) depSummary += ` (${breastCat})`;
    if (vulvaCat) depSummary += ` (node tier: ${vulvaCat})`;
    if (isLnItc(v) && (criteria === 'Breast' || criteria === 'Vulva')) depSummary += ' (pN0(i+))';
    if (criteria === 'Melanoma' && v.location) depSummary += ` \u00b7 Site: ${v.location}`;
    if (isLnMetastatic(v)) depSummary += ` \u00b7 ENE: ${v.extranodal || 'Absent'}${v.extranodal === 'Present' && v.eneExtent ? ` (${v.eneExtent})` : ''}`;
  } else {
    depSummary += ' \u00b7 Negative / non-metastatic node';
  }
  if (criteria === 'Breast' && tx !== TREATMENT.none) depSummary += ` \u00b7 NACT: ${tx}`;

  const step2 = {
    id: 'deposit_staging_ene',
    title: '2. Deposit Size, Staging Thresholds, ENE & Post-NACT Gate',
    state: gate2Settled ? 'settled' : 'next',
    summary: depSummary,
    rule: criteria === 'Vulva'
      ? 'Vulva AJCC 9e (inguinofemoral nodes): \u22640.2 mm ITC pN0(i+); >0.2\u20132.0 mm micrometastasis pN1mi; >2.0\u20135.0 mm pN1a; >5.0 mm pN1b; any extranodal extension pN1c.'
      : criteria === 'Melanoma'
        ? 'Melanoma AJCC 8e: ANY metastatic tumour cells make the node positive (no ITC category); measure largest contiguous deposit to 0.1 mm and record Subcapsular vs Intraparenchymal site.'
        : 'Breast CAP 4.11 / AJCC 8e: \u22640.2 mm & \u2264200 cells = ITC pN0(i+); >0.2\u20132.0 mm (or >200 cells in one cross-section) = Micrometastasis pN1mi; >2.0 mm = Macrometastasis. Record ENE (\u22642 mm vs >2 mm) and post-NACT ypN viable contiguous focus.',
    atlasTarget: v.extranodal === 'Present'
      ? { fieldId: 'criteria', groupHeading: 'Extranodal extension' }
      : (tx !== TREATMENT.none
        ? { fieldId: 'criteria', groupHeading: 'Breast: after presurgical therapy' }
        : { fieldId: 'criteria', groupHeading: criteria === 'Melanoma' ? 'Melanoma' : (criteria === 'Vulva' ? 'Vulval carcinoma: the largest deposit' : 'Breast: the largest deposit') }),
    jumpField: (isLnMetastatic(v) || isLnItc(v)) ? 'largestDeposit' : 'treatmentEffect',
    quickPills: [
      makeQuickPill({ id: 'dep_itc', label: '\u22640.2 mm ITC (pN0(i+))', active: isLnItc(v), values: v, buildPatch: (cur) => ({ result: 'Isolated tumour cells', largestDeposit: cur.largestDeposit && (depositMm(cur) ?? 1) <= 0.2 ? cur.largestDeposit : '0.2' }) }),
      makeQuickPill({ id: 'dep_micro', label: '>0.2\u20132 mm Micromet', active: res === 'Metastatic carcinoma' && breastCat === 'Micrometastasis', values: v, buildPatch: (cur) => ({ criteria: cur.criteria || 'Breast', result: 'Metastatic carcinoma', metCategory: 'Micrometastasis', largestDeposit: (depositMm(cur) ?? 0) > 0.2 && (depositMm(cur) ?? 99) <= 2 ? cur.largestDeposit : '1.2' }) }),
      makeQuickPill({ id: 'dep_macro', label: '>2 mm Macromet', active: res === 'Metastatic carcinoma' && breastCat === 'Macrometastasis', values: v, buildPatch: (cur) => ({ criteria: cur.criteria || 'Breast', result: 'Metastatic carcinoma', metCategory: 'Macrometastasis', largestDeposit: (depositMm(cur) ?? 0) > 2 ? cur.largestDeposit : '5' }) }),
      makeQuickPill({ id: 'ene_le2', label: 'ENE \u22642 mm', active: v.extranodal === 'Present' && v.eneExtent === '2 mm or less', values: v, buildPatch: (cur) => ({ result: isLnMetastatic(cur) ? cur.result : 'Metastatic carcinoma', extranodal: 'Present', eneExtent: '2 mm or less' }) }),
      makeQuickPill({ id: 'ene_gt2', label: 'ENE >2 mm', active: v.extranodal === 'Present' && v.eneExtent === 'More than 2 mm', values: v, buildPatch: (cur) => ({ result: isLnMetastatic(cur) ? cur.result : 'Metastatic carcinoma', extranodal: 'Present', eneExtent: 'More than 2 mm' }) }),
      makeQuickPill({ id: 'mel_subcap', label: 'Melanoma: Subcapsular', active: v.location === 'Subcapsular', values: v, buildPatch: () => ({ criteria: 'Melanoma', result: 'Metastatic malignant melanoma', location: 'Subcapsular' }) }),
      makeQuickPill({ id: 'nact_resp', label: 'Post-NACT: Met + response', active: tx === TREATMENT.response, values: v, buildPatch: () => ({ criteria: 'Breast', result: 'Metastatic carcinoma', treatmentEffect: TREATMENT.response }) }),
      makeQuickPill({ id: 'nact_scar', label: 'Post-NACT: Scar, no met', active: tx === TREATMENT.scarring, values: v, buildPatch: () => ({ criteria: 'Breast', result: 'Negative - reactive', treatmentEffect: TREATMENT.scarring }) }),
    ],
  };

  // Gate 3: Nodal Metastasis CUP CK7 x CK20, Mimics (Nodal Naevus / Endosalpingiosis) & ZN+GMS Gate
  const derivedTumourType = (cup.topCandidate && cup.topCandidate.score >= 4 && cup.topCandidate.lymphNodeTumourType)
    ? cup.topCandidate.lymphNodeTumourType
    : '';
  const canSyncTumourType = Boolean(
    derivedTumourType
    && (res === 'Metastatic carcinoma' || res === 'Other metastatic tumour')
    && stripDot(v.tumourType).toLowerCase() !== derivedTumourType.toLowerCase()
  );

  const isSLN = v.procedure === 'Sentinel lymph node biopsy' || /\b(?:sln\d*|sentinel)\b/i.test(v.specimenName || '');
  const hasAnyIhc = (Array.isArray(v.ihc) ? v.ihc : []).some((x) => x && x !== 'None') || Boolean(stripDot(v.ihcResult));
  const necGranMissingStains = isLnGranulomatous(v) && v.granulomaType === 'Necrotising' && (!v.specialStains || v.specialStains === 'Not performed');

  let gate3Settled = !necGranMissingStains && !canSyncTumourType;
  if (res === 'Metastatic carcinoma' && !criteria && !stripDot(v.tumourType)) {
    gate3Settled = false;
  }

  const step3 = {
    id: 'cup_nodal_ihc',
    title: '3. Nodal Metastasis CUP CK7 \u00d7 CK20, Mimics & Special Stains Gate',
    state: gate3Settled ? 'settled' : 'next',
    summary: isLnGranulomatous(v)
      ? `Granulomatous lymphadenitis (${v.granulomaType || 'Non-necrotising'}) \u00b7 Special stains: ${v.specialStains || 'Not performed'}.`
      : `Coordinate: ${cup.quadrant}${cup.topSite ? ` \u2192 Derived origin: ${cup.topSite}` : ''} \u00b7 Tumour type: ${stripDot(v.tumourType) || (criteria || 'not specified')}.`,
    rule: 'Screen negative SLNs with pancytokeratin (MNF116 / AE1/AE3). Beware benign nodal mimics: Capsular Nodal Naevus (strictly capsular/trabecular, SOX10+/Melan-A+, HMB45\u2212, PRAME\u2212, Ki-67 <2%) vs Metastatic Melanoma (HMB45+/PRAME+), and Pelvic Endosalpingiosis (single bland ciliated PAX8+/WT1+ layer, zero desmoplasia) vs Serous Carcinoma. Perform ZN + GMS on necrotising granulomas.',
    atlasTarget: {
      fieldId: 'result',
      groupHeading: isLnGranulomatous(v)
        ? 'Reactive hyperplasia & granulomatous lymphadenitis'
        : (pos('SOX10', 'HMB45', 'PRAME') || (isLnNegative(v) && pos('PAX8'))
          ? 'Benign nodal mimics (capsular naevus & endosalpingiosis)'
          : 'Metastatic carcinoma across sites (GI, thyroid, squamous)'),
    },
    jumpField: isLnGranulomatous(v) ? 'specialStains' : 'ihc',
    quickPills: [
      ...(canSyncTumourType ? [makeQuickPill({
        id: 'sync_ln_tumour_type',
        label: `\u27f3 Sync tumourType: ${derivedTumourType}`,
        title: `Set tumourType to "${derivedTumourType}"`,
        active: false,
        toast: `Synced tumourType (${cup.topSite})`,
        values: v,
        buildPatch: () => ({ tumourType: derivedTumourType }),
      })] : []),
      makeQuickPill({ id: 'ln_mnf116', label: 'MNF116 screen', active: (Array.isArray(v.ihc) && v.ihc.includes('MNF116')), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'MNF116', 'pos') }),
      makeQuickPill({ id: 'ln_ae1ae3', label: 'AE1/AE3 screen', active: (Array.isArray(v.ihc) && v.ihc.includes('AE1/AE3')), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'AE1/AE3', 'pos') }),
      makeQuickPill({ id: 'ln_ck7_pos', label: 'CK7+', active: pos('CK7'), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'CK7', 'pos') }),
      makeQuickPill({ id: 'ln_ck7_neg', label: 'CK7\u2212', active: neg('CK7'), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'CK7', 'neg') }),
      makeQuickPill({ id: 'ln_ck20_pos', label: 'CK20+', active: pos('CK20'), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'CK20', 'pos') }),
      makeQuickPill({ id: 'ln_ck20_neg', label: 'CK20\u2212', active: neg('CK20'), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'CK20', 'neg') }),
      makeQuickPill({ id: 'ln_ttf1', label: 'TTF-1+', active: pos('TTF-1'), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'TTF-1', 'pos') }),
      makeQuickPill({ id: 'ln_gata3', label: 'GATA3+', active: pos('GATA3'), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'GATA3', 'pos') }),
      makeQuickPill({ id: 'ln_cdx2', label: 'CDX2+', active: pos('CDX2'), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'CDX2', 'pos') }),
      makeQuickPill({ id: 'ln_pax8', label: 'PAX8+', active: pos('PAX8'), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'PAX8', 'pos') }),
      makeQuickPill({ id: 'ln_nkx31', label: 'NKX3.1+', active: pos('NKX3.1'), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'NKX3.1', 'pos') }),
      makeQuickPill({ id: 'ln_p40', label: 'p40+', active: pos('p40'), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'p40', 'pos') }),
      makeQuickPill({ id: 'ln_tg', label: 'Thyroglobulin+', active: pos('Thyroglobulin'), values: v, buildPatch: (cur) => toggleLymphNodeIhcPatch(cur, 'Thyroglobulin', 'pos') }),
      makeQuickPill({
        id: 'ln_naevus_panel',
        label: 'Capsular Naevus (SOX10+/HMB45\u2212/PRAME\u2212)',
        active: pos('SOX10') && neg('HMB45') && neg('PRAME'),
        values: v,
        buildPatch: (cur) => setLymphNodeIhcPresetPatch(cur, [['SOX10', 'pos'], ['HMB45', 'neg'], ['PRAME', 'neg']]),
      }),
      makeQuickPill({
        id: 'ln_mel_panel',
        label: 'Melanoma (SOX10+/HMB45+/PRAME+)',
        active: pos('SOX10') && pos('HMB45') && pos('PRAME'),
        values: v,
        buildPatch: (cur) => ({
          result: 'Metastatic malignant melanoma',
          ...setLymphNodeIhcPresetPatch({ ...cur, result: 'Metastatic malignant melanoma' }, [['SOX10', 'pos'], ['HMB45', 'pos'], ['PRAME', 'pos']]),
        }),
      }),
      makeQuickPill({
        id: 'ln_zngms_neg',
        label: 'ZN & GMS negative',
        active: v.specialStains === 'ZN and GMS negative',
        values: v,
        buildPatch: () => ({ result: 'Granulomatous inflammation', specialStains: 'ZN and GMS negative' }),
      }),
    ],
  };

  // Gate 4: Node Count Reconciliation & Multi-Part Staging Readiness Gate
  const gate4Settled = total >= 1 && !necGranMissingStains && !txDiscordant;
  const step4 = {
    id: 'node_count_reconcile',
    title: '4. Node Count (x/y) & Multi-Part Staging Reconciliation Gate',
    state: gate4Settled ? 'settled' : 'next',
    summary: `Examined: ${total} node${total === 1 ? '' : 's'} \u00b7 Involved: ${involved} \u00b7 Staging positive count: ${posNodes} \u2192 Diagnosis ratio ${counts}.`,
    rule: 'Isolated tumour cells count toward nodes holding tumour in the part line (1/y) but contribute 0 positive nodes (pN0(i+)) to multi-part cancer synoptic reconciliation.',
    jumpField: 'nodesReceived',
    quickPills: [
      makeQuickPill({
        id: 'cnt_1_1',
        label: '1/1 involved',
        active: total === 1 && involved === 1,
        values: v,
        buildPatch: (cur) => ({
          nodesReceived: '1',
          nodesTotal: '',
          positiveNodes: '1',
          result: (isLnMetastatic(cur) || isLnItc(cur)) ? cur.result : 'Metastatic carcinoma',
        }),
      }),
      makeQuickPill({
        id: 'cnt_0_1',
        label: '0/1 negative',
        active: total === 1 && isLnNegative(v),
        values: v,
        buildPatch: () => ({ nodesReceived: '1', nodesTotal: '', result: 'Negative - reactive' }),
      }),
    ],
  };

  // Pending stains recommendations (strictly QMH displayNames & canonical special stains)
  const recSpecial = [];
  const recIhc = [];
  const addSp = (s) => { if (!recSpecial.includes(s)) recSpecial.push(s); };
  const addIhc = (s) => {
    if (QMH_CUP_DISPLAY_STAINS.has(s) && !stOf(s) && !recIhc.includes(s)) recIhc.push(s);
  };

  if (!handoff) {
    if (isLnGranulomatous(v) && (!v.specialStains || v.specialStains === 'Not performed')) {
      addSp('ZN');
      addSp('GMS');
    } else if (isSLN && isLnNegative(v) && !hasAnyIhc) {
      if (criteria === 'Melanoma') {
        addIhc('SOX10');
        addIhc('Melan-A');
        addIhc('HMB45');
      } else {
        addIhc('MNF116');
        addIhc('AE1/AE3');
      }
    } else if (res === 'Metastatic malignant melanoma') {
      addIhc('SOX10');
      addIhc('Melan-A');
      addIhc('HMB45');
      addIhc('PRAME');
    } else if (res === 'Metastatic carcinoma' && (!criteria || !stripDot(v.tumourType))) {
      for (const s of cup.recommendedIhc) addIhc(s);
    }
  }

  const funnelSteps = [step1, step2, step3, step4];
  const firstUnsettled = funnelSteps.find((s) => s.state !== 'settled');
  const nextTest = handoff
    ? handoff.reason
    : (firstUnsettled
      ? (recSpecial.length
        ? `${firstUnsettled.title.replace(/^\d+\.\s*/, '')} (${recSpecial.join(', ')})`
        : (recIhc.length ? `${firstUnsettled.title.replace(/^\d+\.\s*/, '')} (${recIhc.slice(0, 3).join(', ')})` : firstUnsettled.title.replace(/^\d+\.\s*/, '')))
      : (recIhc.length ? `Consider stains: ${recIhc.slice(0, 3).join(', ')}` : ''));

  let headline = `${res.toUpperCase()} ${counts}`;
  if (isLnNegative(v)) {
    headline = tx === TREATMENT.scarring && total > 0
      ? `NO RESIDUAL METASTATIC CARCINOMA ${counts} (treatment scar)`
      : `NO EVIDENCE OF MALIGNANCY ${counts}`;
  } else if (isLnItc(v)) {
    headline = `ISOLATED TUMOUR CELLS ONLY ${counts}`;
  } else if (isLnGranulomatous(v)) {
    headline = `GRANULOMATOUS INFLAMMATION${v.granulomaType === 'Necrotising' ? ', necrotising' : ''} ${counts}`;
  } else if (isLnMetastatic(v)) {
    const cat = breastCat || vulvaCat;
    headline = `${res.toUpperCase()} ${counts}${cat ? ` \u00b7 ${cat}` : ''}${stripDot(v.tumourType) ? ` \u00b7 ${stripDot(v.tumourType)}` : ''}`;
  } else if (handoff) {
    headline = 'LYMPHOMA WORK-UP \u2014 switch to WHO-HAEM5 template';
  }

  const activeMatrixGroup = lymphNodeMatrixGroupForValues(v);
  const discriminatorCards = buildLymphNodeMatrixCards(activeMatrixGroup, v);

  return {
    result: res,
    criteria,
    depositMm: mm,
    metCategory: breastCat,
    vulvaCategory: vulvaCat,
    treatmentEffect: tx,
    totalNodes: total,
    involvedNodes: involved,
    positiveNodes: posNodes,
    countPhrase: counts,
    handoff,
    cup,
    ihcMap,
    derivedTumourType,
    canSyncTumourType,
    headline,
    funnelSteps,
    activeMatrixGroup,
    discriminatorCards,
    recommendedSpecial: recSpecial,
    recommendedIhc: recIhc,
    recommendedMol: [],
    extraReasons: [],
    nextTest,
    derivationBasis: criteria
      ? `${criteria} staging criteria \u00b7 ${counts}`
      : (cup.quadrant !== 'CK7/CK20 pending' ? `${cup.quadrant}${cup.topSite ? ` \u00b7 ${cup.topSite}` : ''}` : `Nodal evaluation ${counts}`),
  };
}

export function buildLymphNodeAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveLymphNode(v);

  const contextPills = [d.countPhrase];
  if (d.criteria) contextPills.push(d.criteria);
  if (d.metCategory) contextPills.push(d.metCategory);
  else if (d.vulvaCategory) contextPills.push(d.vulvaCategory);
  if (d.cup.quadrant !== 'CK7/CK20 pending') contextPills.push(d.cup.quadrant);

  const requestedGroup = drawerState?.matrixGroup || drawerState?.matrixFamily || '';
  const activeMatrixGroup = LYMPH_NODE_MATRIX_GROUPS.some((g) => g.id === requestedGroup)
    ? requestedGroup
    : d.activeMatrixGroup;
  const matrixCards = activeMatrixGroup === d.activeMatrixGroup
    ? d.discriminatorCards
    : buildLymphNodeMatrixCards(activeMatrixGroup, v);

  const stripPills = [];
  if (d.metCategory) stripPills.push({ text: d.metCategory, cls: 'cns-grade-pill' });
  else if (d.vulvaCategory) stripPills.push({ text: d.vulvaCategory, cls: 'cns-grade-pill' });
  if (d.cup.quadrant !== 'CK7/CK20 pending') stripPills.push({ text: d.cup.quadrant, cls: 'cns-grade-pill' });

  const allPending = [...d.recommendedSpecial, ...d.recommendedIhc];

  return {
    rawDerivation: d,
    badge: 'SLN & Nodal CUP Algorithm',
    title: d.handoff
      ? d.handoff.heading
      : (LYMPH_NODE_MATRIX_GROUPS.find((g) => g.id === activeMatrixGroup)?.title || 'Lymph node diagnostic funnel'),
    contextPills,
    stripAriaLabel: 'Sentinel lymph node staging and CUP algorithmic summary',
    stripTitle: d.handoff ? `${d.handoff.label} \u2014 dedicated template recommended` : d.headline,
    stripPills,
    stripNext: d.handoff ? d.handoff.reason : (d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis),
    handoff: d.handoff,
    funnelSteps: d.funnelSteps,
    matrixGroups: LYMPH_NODE_MATRIX_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      shortLabel: g.shortLabel,
      title: g.title,
      matched: d.activeMatrixGroup === g.id,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: d.criteria ? `Derived ${d.criteria} Nodal Assessment` : 'Derived Nodal & CUP Assessment',
      headline: d.headline,
      nextTest: d.handoff ? '' : d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: d.canSyncTumourType,
      overrideBadge: 'Unsynced CUP origin',
      clearLabel: 'Sync tumourType',
      clearTitle: d.derivedTumourType ? `Set tumourType to "${d.derivedTumourType}"` : 'Sync derived tumour type',
      clearPatch: d.derivedTumourType ? { tumourType: d.derivedTumourType } : null,
      modeToggle: null,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: allPending.length
          ? `Put part on Hold and queue nodal studies (${allPending.join(', ')})`
          : 'All recommended nodal stains are already recorded',
        recommendedSpecial: d.recommendedSpecial,
        recommendedIhc: d.recommendedIhc,
        recommendedMol: [],
        extraReasons: [],
        patchOnHold: {},
      },
    },
  };
}

export function renderLymphNodeAlgoDrawer(container, ctx = {}) {
  const v = ctx.part?.values || {};
  const view = ctx.view || buildLymphNodeAlgoView(v, ctx.drawerState || {});
  const defaultLabelForField = (f, opt) => (f?.optionLabels && Object.prototype.hasOwnProperty.call(f.optionLabels, opt) ? f.optionLabels[opt] : String(opt ?? ''));
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    labelForField: ctx.labelForField || defaultLabelForField,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ((card) => {
      if (card?.choosePatch && ctx.onApplyPatch) ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
    }),
  });
}
