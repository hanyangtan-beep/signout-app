/**
 * Pure, zero-DOM WHO 5th Edition / AJCC 9th Edition Salivary Gland Neoplasms
 * Diagnostic Algorithm & Dual-Template Workstation Engine (`src/salivaryalgo.js`).
 *
 * Powers BOTH salivary gland templates inside the shared Layout-B Slide-over
 * Algorithm Drawer (`src/algodrawer.js`):
 *   1. `salivary_carcinoma` (`schemas/salivary_carcinoma.json`)
 *      - Gate 1 (`site_arch`): Gland site, tumour size, extraparenchymal/facial nerve extension & pattern
 *      - Gate 2 (`ihc_fusion`): QMH 22-stain IHC panel, p63/p40 coordinate pearl, AB-PAS & WHO 5e fusions
 *      - Gate 3 (`ca_ex_pa_pni`): Pre-existing PA capsular invasion extent (pTis vs <=4-6 mm vs invasive) & PNI
 *      - Gate 4 (`ajcc9_staging`): Histological grade & live AJCC 9th staging (pN1 1-3 ENE- vs pN2 >3 or ENE+)
 *      - 5-Group Live Discriminator Matrix (26 WHO 5e salivary carcinoma entities with +1/-1/0 criteria)
 *   2. `salivary_benign` (`schemas/salivary_benign.json`)
 *      - Live dedicated-template `handoff` -> `salivary_carcinoma` when `lesion === 'Malignant - see comment'`
 *      - Gate 1 (`capsule_nodule`): Gland site, nodule character & capsule integrity (PA recurrence risk)
 *      - Gate 2 (`benign_discriminator`): PA vs Basaloid vs Warthin/Oncocytoma vs Sialadenitis/IgG4-RD/Mucocoele
 *      - Gate 3 (`malignancy_screen`): Invasion, PNI, comedonecrosis & Ca ex PA screen (1-click Upgrade pill)
 *      - 3-Group Live Discriminator Matrix (all 11 benign/inflammatory/malignant-handoff schema entities)
 *
 * Strictly panel-safe: textbook cut-offs, citations, and exclusion rules remain inside this engine
 * and never print into the released diagnostic report.
 */

import { deriveTNM } from './staging/index.js';
import * as S from './staging/salivary.js';
import {
  SAL_MARKERS,
  salResultField,
} from '../generators/salivary_carcinoma.js';
import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export { resolveAtlasTarget };

export const MORPH_ARCH_OPTIONS = Object.freeze([
  'Mucinous, intermediate & squamoid (cystic/solid)',
  'Biphasic cribriform / tubular basaloid',
  'Serous acinar / microcystic / secretory',
  'High-grade apocrine / comedo-cribriform',
  'Clear-cell predominant',
  'Myoepithelial / polymorphous / targetoid',
  'Oncocytic / eosinophilic',
  'Carcinoma arising in pleomorphic adenoma',
]);

export const SALIVARY_CA_MATRIX_GROUPS = Object.freeze([
  {
    id: 'mucinous_squamoid_clear',
    label: 'Mucinous, squamoid & clear-cell',
    shortLabel: 'Mucinous & Clear',
    title: 'Mucoepidermoid carcinoma, hyalinising clear cell carcinoma, mucinous & sebaceous adenocarcinomas',
  },
  {
    id: 'biphasic_cribriform_basaloid',
    label: 'Biphasic, cribriform & basaloid',
    shortLabel: 'Biphasic & Basaloid',
    title: 'Adenoid cystic carcinoma (tubular/cribriform vs solid), epithelial-myoepithelial, basal cell adenocarcinoma & sialoblastoma',
  },
  {
    id: 'acinar_secretory_lowgrade',
    label: 'Acinar, secretory & polymorphous',
    shortLabel: 'Acinar & Secretory',
    title: 'Acinic cell, secretory, polymorphous (conventional & cribriform), microsecretory & intraductal carcinomas',
  },
  {
    id: 'apocrine_caexpa_highgrade',
    label: 'Salivary duct, Ca ex PA & high-grade',
    shortLabel: 'SDC & Ca ex PA',
    title: 'Salivary duct carcinoma, carcinoma ex pleomorphic adenoma (intracapsular / minimally invasive / invasive) & carcinosarcoma',
  },
  {
    id: 'oncocytic_neuro_lympho',
    label: 'Myoepithelial, lymphoepithelial & NEC',
    shortLabel: 'Myoep, LEC & NEC',
    title: 'Myoepithelial carcinoma, sclerosing microcystic adenocarcinoma, lymphoepithelial carcinoma & neuroendocrine carcinoma',
  },
]);

export const SALIVARY_BENIGN_MATRIX_GROUPS = Object.freeze([
  {
    id: 'benign_epithelial_myoep',
    label: 'Pleomorphic, basaloid & myoepithelial',
    shortLabel: 'PA & Basaloid',
    title: 'Pleomorphic adenoma, basal cell adenoma & myoepithelioma',
  },
  {
    id: 'oncocytic_cystic_lymphoid',
    label: 'Oncocytic, Warthin & cystic-lymphoid',
    shortLabel: 'Oncocytic & Cystic',
    title: 'Warthin tumour, oncocytoma, lymphoepithelial cyst & reactive intraparotid lymph node',
  },
  {
    id: 'inflammatory_mucocoele_malignant',
    label: 'Sialadenitis, IgG4-RD, mucocoele & malignancy',
    shortLabel: 'Sialadenitis & Screen',
    title: 'Chronic sialadenitis, Küttner tumour (IgG4-RD screen), mucocoele / ranula & malignant handoff',
  },
]);

export const SRC = Object.freeze({
  qmh: {
    label: 'QMH HN-Salivary gland',
    url: 'https://awiloqmh.github.io/CancerReportingTemplate/HN-Salivary%20gland.html',
  },
  who5: {
    label: 'WHO 5e Salivary Update',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8964321/',
  },
  ajcc9: {
    label: 'CAP / AJCC 9th Salivary',
    url: 'https://www.cap.org/protocols-and-guidelines/cancer-reporting-tools/cancer-protocol-templates',
  },
});

const SAL_MARKER_ORDER = SAL_MARKERS.map(([m]) => m);

const str = (x) => String(x ?? '').trim();
const arr = (x) => (Array.isArray(x) ? x.filter(Boolean) : (x ? [x] : []));
const num = (x) => {
  const s = str(x);
  if (!s) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

export function salivaryAlgoSupported(schemaOrId) {
  const id = typeof schemaOrId === 'string' ? schemaOrId : schemaOrId?.id;
  return id === 'salivary_carcinoma' || id === 'salivary_benign';
}

/**
 * Build an atomic form patch updating `salPanel` and corresponding `r_sal_<Key>` fields.
 * `updates` may be `{ Marker: 'Positive' | 'Focal / patchy positive' | 'Weak positive' | 'Negative' | null }`
 * (passing `null`, `false`, or `''` unticks that marker from `salPanel`) or an array of marker names.
 */
export function setSalMarkersPatch(values = {}, updates = {}, extraPatch = {}) {
  const curSet = new Set(arr(values.salPanel).filter((m) => SAL_MARKER_ORDER.includes(m)));
  const patch = { ...extraPatch };

  const entries = Array.isArray(updates)
    ? updates.map((m) => [m, 'Positive'])
    : Object.entries(updates || {});

  for (const [marker, result] of entries) {
    const fid = salResultField(marker);
    if (!fid || !SAL_MARKER_ORDER.includes(marker)) continue;
    if (result === null || result === false || result === '') {
      curSet.delete(marker);
    } else {
      curSet.add(marker);
      patch[fid] = result;
    }
  }

  patch.salPanel = SAL_MARKER_ORDER.filter((m) => curSet.has(m));
  return patch;
}

/** Infer working architectural/cytological pattern from `morphArch` or `histType`. */
export function inferMorphArch(v = {}) {
  const explicit = str(v.morphArch);
  if (MORPH_ARCH_OPTIONS.includes(explicit)) return explicit;
  const t = str(v.histType);
  if (!t) return '';
  if ([
    'Mucoepidermoid carcinoma',
    'Mucinous adenocarcinoma, NOS',
    'Mucinous adenocarcinoma, intraductal papillary mucinous neoplasia subtype',
    'Mucinous adenocarcinoma, colloid / signet-ring subtype',
    'Sebaceous adenocarcinoma',
  ].includes(t)) {
    return 'Mucinous, intermediate & squamoid (cystic/solid)';
  }
  if ([
    'Adenoid cystic carcinoma, tubular / cribriform pattern',
    'Adenoid cystic carcinoma, solid pattern',
    'Epithelial-myoepithelial carcinoma',
    'Basal cell adenocarcinoma',
    'Sialoblastoma',
  ].includes(t)) {
    return 'Biphasic cribriform / tubular basaloid';
  }
  if ([
    'Acinic cell carcinoma',
    'Secretory carcinoma',
    'Microsecretory adenocarcinoma',
    'Sclerosing microcystic adenocarcinoma',
    'Intraductal carcinoma',
  ].includes(t)) {
    return 'Serous acinar / microcystic / secretory';
  }
  if (['Salivary duct carcinoma', 'Carcinosarcoma'].includes(t)) {
    return 'High-grade apocrine / comedo-cribriform';
  }
  if (t === 'Hyalinising clear cell carcinoma') {
    return 'Clear-cell predominant';
  }
  if ([
    'Polymorphous adenocarcinoma, conventional',
    'Polymorphous adenocarcinoma, cribriform subtype',
    'Myoepithelial carcinoma',
  ].includes(t)) {
    return 'Myoepithelial / polymorphous / targetoid';
  }
  if ([
    'Lymphoepithelial carcinoma',
    'Neuroendocrine carcinoma (small cell / large cell)',
  ].includes(t)) {
    return 'Oncocytic / eosinophilic';
  }
  if (/^Carcinoma ex pleomorphic adenoma/i.test(t)) {
    return 'Carcinoma arising in pleomorphic adenoma';
  }
  return '';
}

/** Map `histType` or architectural pattern to one of the 5 `salivary_carcinoma` Matrix group IDs. */
export function matchSalivaryCaGroupId(v = {}, effectiveArch = '', suggestedEntity = '') {
  // Explicit pattern selection takes priority when the user is actively exploring an architectural branch
  const explicitArch = str(v.morphArch);
  const entity = explicitArch ? (suggestedEntity || '') : (suggestedEntity || str(v.histType));

  if ([
    'Mucoepidermoid carcinoma',
    'Hyalinising clear cell carcinoma',
    'Mucinous adenocarcinoma, NOS',
    'Mucinous adenocarcinoma, intraductal papillary mucinous neoplasia subtype',
    'Mucinous adenocarcinoma, colloid / signet-ring subtype',
    'Sebaceous adenocarcinoma',
  ].includes(entity)) {
    return 'mucinous_squamoid_clear';
  }
  if ([
    'Adenoid cystic carcinoma, tubular / cribriform pattern',
    'Adenoid cystic carcinoma, solid pattern',
    'Epithelial-myoepithelial carcinoma',
    'Basal cell adenocarcinoma',
    'Sialoblastoma',
  ].includes(entity)) {
    return 'biphasic_cribriform_basaloid';
  }
  if ([
    'Acinic cell carcinoma',
    'Secretory carcinoma',
    'Polymorphous adenocarcinoma, conventional',
    'Polymorphous adenocarcinoma, cribriform subtype',
    'Microsecretory adenocarcinoma',
    'Intraductal carcinoma',
  ].includes(entity)) {
    return 'acinar_secretory_lowgrade';
  }
  if ([
    'Salivary duct carcinoma',
    'Carcinoma ex pleomorphic adenoma, intracapsular (non-invasive)',
    'Carcinoma ex pleomorphic adenoma, minimally invasive',
    'Carcinoma ex pleomorphic adenoma, invasive',
    'Carcinosarcoma',
  ].includes(entity)) {
    return 'apocrine_caexpa_highgrade';
  }
  if ([
    'Myoepithelial carcinoma',
    'Sclerosing microcystic adenocarcinoma',
    'Lymphoepithelial carcinoma',
    'Neuroendocrine carcinoma (small cell / large cell)',
  ].includes(entity)) {
    return 'oncocytic_neuro_lympho';
  }

  switch (effectiveArch) {
    case 'Mucinous, intermediate & squamoid (cystic/solid)':
    case 'Clear-cell predominant':
      return 'mucinous_squamoid_clear';
    case 'Biphasic cribriform / tubular basaloid':
      return 'biphasic_cribriform_basaloid';
    case 'Serous acinar / microcystic / secretory':
      return 'acinar_secretory_lowgrade';
    case 'High-grade apocrine / comedo-cribriform':
    case 'Carcinoma arising in pleomorphic adenoma':
      return 'apocrine_caexpa_highgrade';
    case 'Myoepithelial / polymorphous / targetoid':
      return str(v.histType) === 'Myoepithelial carcinoma' ? 'oncocytic_neuro_lympho' : 'acinar_secretory_lowgrade';
    case 'Oncocytic / eosinophilic':
      return 'oncocytic_neuro_lympho';
    default:
      return 'mucinous_squamoid_clear';
  }
}

/** Read structured `salPanel` + `r_sal_<Key>` results plus free-text `ihcText` cues. */
export function readSalIhc(v = {}) {
  const panel = arr(v.salPanel);
  const ihcText = str(v.ihcText);
  const byMarker = {};
  for (const [m] of SAL_MARKERS) {
    if (panel.includes(m)) {
      byMarker[m] = v[salResultField(m)] || 'Positive';
    } else {
      byMarker[m] = '';
    }
  }

  const isSelected = (m) => panel.includes(m);
  const res = (m) => byMarker[m] || '';
  const isPos = (m) => ['Positive', 'Focal / patchy positive', 'Weak positive'].includes(res(m));
  const isDiffusePos = (m) => res(m) === 'Positive';
  const isFocalPos = (m) => res(m) === 'Focal / patchy positive' || res(m) === 'Weak positive';
  const isNeg = (m) => res(m) === 'Negative';

  const mentionedInFreeText = (m) => {
    if (!ihcText) return false;
    const escaped = m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(ihcText);
  };

  // Coordinate p63 / p40 status
  const p63PosP40Pos = isPos('p63') && isPos('p40');
  const p63PosP40Neg = isPos('p63') && isNeg('p40');

  return {
    panel,
    byMarker,
    ihcText,
    isSelected,
    res,
    isPos,
    isDiffusePos,
    isFocalPos,
    isNeg,
    p63PosP40Pos,
    p63PosP40Neg,
    mentionedInFreeText,
  };
}

function makeSalMarkerPill(v, marker, targetResult, label, title) {
  const panel = arr(v.salPanel);
  const fid = salResultField(marker);
  const curRes = panel.includes(marker) ? (v[fid] || 'Positive') : '';
  const active = panel.includes(marker) && curRes === targetResult;
  const patch = active
    ? setSalMarkersPatch(v, { [marker]: null })
    : setSalMarkersPatch(v, { [marker]: targetResult });
  return {
    id: `sal_${marker}_${targetResult}`,
    label,
    title,
    active,
    patch,
    getPatch: (curV) => {
      const curP = arr(curV?.salPanel);
      const curR = curP.includes(marker) ? (curV?.[fid] || 'Positive') : '';
      return (curP.includes(marker) && curR === targetResult)
        ? setSalMarkersPatch(curV, { [marker]: null })
        : setSalMarkersPatch(curV, { [marker]: targetResult });
    },
    toast: active ? `Cleared ${marker}` : `${marker}: ${targetResult}`,
  };
}

function makeSalComboPill(v, id, markerMap, label, title) {
  const entries = Object.entries(markerMap);
  const isAllActive = (vals) => {
    const p = arr(vals?.salPanel);
    return entries.every(([m, res]) => p.includes(m) && (vals?.[salResultField(m)] || 'Positive') === res);
  };
  const active = isAllActive(v);
  const clearMap = Object.fromEntries(entries.map(([m]) => [m, null]));
  return {
    id,
    label,
    title,
    active,
    patch: active ? setSalMarkersPatch(v, clearMap) : setSalMarkersPatch(v, markerMap),
    getPatch: (curV) => (isAllActive(curV) ? setSalMarkersPatch(curV, clearMap) : setSalMarkersPatch(curV, markerMap)),
    toast: active ? `Cleared ${label}` : label,
  };
}

function makeFieldPill(v, fieldId, targetValue, clearValue, label, title) {
  const active = str(v[fieldId]) === targetValue;
  const nextVal = active ? clearValue : targetValue;
  return {
    id: `fld_${fieldId}_${targetValue}`,
    label,
    title,
    active,
    patch: { [fieldId]: nextVal },
    getPatch: (curV) => ({ [fieldId]: str(curV?.[fieldId]) === targetValue ? clearValue : targetValue }),
    toast: label,
  };
}

function caAtlasTargetFor(arch, histType) {
  const t = str(histType);
  if (t === 'Mucoepidermoid carcinoma') return { fieldId: 'histType', groupHeading: 'Mucoepidermoid carcinoma (MEC)' };
  if (/^Adenoid cystic carcinoma/i.test(t)) return { fieldId: 'histType', groupHeading: 'Adenoid cystic carcinoma (AdCC)' };
  if (t === 'Acinic cell carcinoma') return { fieldId: 'histType', groupHeading: 'Acinic cell carcinoma' };
  if (t === 'Salivary duct carcinoma') return { fieldId: 'histType', groupHeading: 'Salivary duct carcinoma (SDC)' };
  if (['Secretory carcinoma', 'Polymorphous adenocarcinoma, conventional', 'Polymorphous adenocarcinoma, cribriform subtype', 'Epithelial-myoepithelial carcinoma'].includes(t)) {
    return { fieldId: 'histType', groupHeading: 'Secretory, polymorphous & epithelial-myoepithelial carcinomas' };
  }
  if (/^Carcinoma ex pleomorphic adenoma/i.test(t)) {
    return { fieldId: 'histType', groupHeading: 'Carcinoma ex pleomorphic adenoma (Ca ex PA)' };
  }

  switch (arch) {
    case 'Mucinous, intermediate & squamoid (cystic/solid)':
      return { fieldId: 'histType', groupHeading: 'Mucoepidermoid carcinoma (MEC)' };
    case 'Biphasic cribriform / tubular basaloid':
      return { fieldId: 'histType', groupHeading: 'Adenoid cystic carcinoma (AdCC)' };
    case 'Serous acinar / microcystic / secretory':
      return { fieldId: 'histType', groupHeading: 'Acinic cell carcinoma' };
    case 'High-grade apocrine / comedo-cribriform':
      return { fieldId: 'histType', groupHeading: 'Salivary duct carcinoma (SDC)' };
    case 'Myoepithelial / polymorphous / targetoid':
    case 'Clear-cell predominant':
      return { fieldId: 'histType', groupHeading: 'Secretory, polymorphous & epithelial-myoepithelial carcinomas' };
    case 'Carcinoma arising in pleomorphic adenoma':
      return { fieldId: 'histType', groupHeading: 'Carcinoma ex pleomorphic adenoma (Ca ex PA)' };
    default:
      return { fieldId: 'histType' };
  }
}

function buildCaGate2Config(v, arch, ihc) {
  const mucin = v.mucinStain || 'Not performed';
  const fusion = v.fusionSalivary || 'Not performed';
  let pills = [];
  let rule = '';
  let jumpField = 'salPanel';

  if (arch === 'Serous acinar / microcystic / secretory') {
    pills = [
      makeSalMarkerPill(v, 'DOG1', 'Positive', 'DOG1 +', 'Strong apical/canalicular DOG1 positivity (acinic cell carcinoma)'),
      makeSalMarkerPill(v, 'DOG1', 'Negative', 'DOG1 \u2212', 'DOG1 negative (favours secretory carcinoma over acinic cell carcinoma)'),
      makeSalMarkerPill(v, 'SOX10', 'Positive', 'SOX10 +', 'Nuclear SOX10 positive (acinic cell, secretory & intercalated-duct tumours)'),
      makeSalMarkerPill(v, 'S100', 'Positive', 'S100 +', 'Strong diffuse S100 positivity (secretory carcinoma ETV6::NTRK3)'),
      makeSalMarkerPill(v, 'S100', 'Negative', 'S100 \u2212', 'S100 negative (typical of acinic cell carcinoma)'),
      makeSalMarkerPill(v, 'Pan-TRK', 'Positive', 'Pan-TRK +', 'Pan-TRK nuclear/cytoplasmic positivity (ETV6::NTRK3 secretory carcinoma)'),
      makeSalMarkerPill(v, 'GCDFP-15', 'Positive', 'GCDFP-15 +', 'QMH apocrine/secretory marker GCDFP-15 positive (secretory carcinoma)'),
      makeSalComboPill(v, 'sal_p63pos_p40neg', { p63: 'Positive', p40: 'Negative' }, 'p63+ / p40\u2212', 'Discordant p63+ / p40- profile (microsecretory & polymorphous adenocarcinomas)'),
      makeFieldPill(v, 'fusionSalivary', 'NR4A3 rearrangement / overexpression detected', 'Not performed', 'NR4A3 +', 'Record NR4A3 rearrangement / t(4;9) enhancer hijacking (acinic cell carcinoma)'),
      makeFieldPill(v, 'fusionSalivary', 'ETV6::NTRK3 or ETV6::RET fusion detected', 'Not performed', 'ETV6::NTRK3', 'Record ETV6::NTRK3 or ETV6::RET fusion (secretory carcinoma)'),
      makeFieldPill(v, 'fusionSalivary', 'MEF2C::SS18 fusion detected', 'Not performed', 'MEF2C::SS18', 'Record MEF2C::SS18 fusion (microsecretory adenocarcinoma)'),
      makeFieldPill(v, 'fusionSalivary', 'RET or NTRK fusion (intraductal carcinoma) detected', 'Not performed', 'RET/NTRK (IDC)', 'Record RET or NTRK fusion (intercalated-duct intraductal carcinoma)'),
    ];
    rule = 'Zymogen vs Secretory discriminator: Acinic cell carcinoma shows PAS-D-resistant basophilic zymogen granules, strong apical/membranous DOG1+ & SOX10+ (NR4A3 rearranged) and is S100\u2212/Pan-TRK\u2212; Secretory carcinoma shows bubbly eosinophilic secretions and is strongly S100+, Pan-TRK+ & GCDFP-15+ with DOG1\u2212 (ETV6::NTRK3). Microsecretory adenocarcinoma is S100+/SOX10+/p63+/p40\u2212 (MEF2C::SS18).';
  } else if (arch === 'Biphasic cribriform / tubular basaloid') {
    pills = [
      makeSalMarkerPill(v, 'CD117', 'Positive', 'CD117 + (luminal)', 'Luminal ductal CD117 positivity in biphasic AdCC / EMC'),
      makeSalComboPill(v, 'sal_p63pos_p40pos', { p63: 'Positive', p40: 'Positive' }, 'p63+ / p40+ (abluminal)', 'Concordant abluminal myoepithelial/basaloid p63+ & p40+ (AdCC, EMC, basal cell adenocarcinoma)'),
      makeSalComboPill(v, 'sal_p63pos_p40neg', { p63: 'Positive', p40: 'Negative' }, 'p63+ / p40\u2212 (PAC mimic!)', 'Discordant p63+ / p40- excludes AdCC and points to polymorphous adenocarcinoma (PRKD1-3)!'),
      makeSalMarkerPill(v, 'SOX10', 'Positive', 'SOX10 +', 'SOX10 positive in AdCC, EMC and basaloid intercalated-duct tumours'),
      makeSalMarkerPill(v, 'SMA', 'Positive', 'SMA +', 'Abluminal myoepithelial SMA positivity (AdCC & clear outer mantle of EMC)'),
      makeSalMarkerPill(v, 'Calponin', 'Positive', 'Calponin +', 'Abluminal myoepithelial calponin positivity'),
      makeSalMarkerPill(v, 'Beta-catenin', 'Positive', 'Beta-catenin +', 'Nuclear beta-catenin positivity (basal cell adenocarcinoma / adenoma CTNNB1)'),
      makeFieldPill(v, 'fusionSalivary', 'MYB::NFIB or MYBL1::NFIB fusion detected', 'Not performed', 'MYB::NFIB', 'Record MYB::NFIB or MYBL1::NFIB translocation (adenoid cystic carcinoma)'),
      makeFieldPill(v, 'fusionSalivary', 'HRAS activating mutation detected', 'Not performed', 'HRAS mut', 'Record HRAS hotspot mutation (epithelial-myoepithelial carcinoma)'),
      makeFieldPill(v, 'fusionSalivary', 'CTNNB1 activating mutation detected', 'Not performed', 'CTNNB1 mut', 'Record CTNNB1 mutation (basal cell adenocarcinoma)'),
    ];
    rule = 'Biphasic cribriform / basaloid triage: AdCC pairs inner CD117+/CK7+ ducts with angulated outer p63+/p40+/SOX10+/SMA+ myoepithelial cells (MYB/MYBL1::NFIB; >30% solid component or comedonecrosis switches to solid high-grade pattern). EMC (HRAS) shows a prominent clear glycogen-rich outer myoepithelial cuff. Basal cell adenocarcinoma shows nuclear Beta-catenin+ PLUS destructive parenchymal/perineural invasion. Always test p63 + p40 together: p63+/p40\u2212 unmasks cribriform polymorphous adenocarcinoma!';
  } else if (arch === 'Myoepithelial / polymorphous / targetoid') {
    pills = [
      makeSalComboPill(v, 'sal_p63pos_p40neg', { p63: 'Positive', p40: 'Negative' }, 'p63+ / p40\u2212 (PAC)', 'Characteristic discordant p63+ / p40- coordinate immunoprofile of polymorphous adenocarcinoma'),
      makeSalComboPill(v, 'sal_p63pos_p40pos', { p63: 'Positive', p40: 'Positive' }, 'p63+ / p40+ (AdCC / Myoep)', 'Concordant p63+ / p40+ favours AdCC, myoepithelial carcinoma or MEC over polymorphous adenocarcinoma'),
      makeSalMarkerPill(v, 'S100', 'Positive', 'S100 +', 'Diffuse S100 positivity (polymorphous adenocarcinoma & myoepithelial carcinoma)'),
      makeSalMarkerPill(v, 'SOX10', 'Positive', 'SOX10 +', 'Nuclear SOX10 positivity (myoepithelial carcinoma & polymorphous adenocarcinoma)'),
      makeSalMarkerPill(v, 'Calponin', 'Positive', 'Calponin +', 'Calponin myoepithelial differentiation (myoepithelial carcinoma)'),
      makeSalMarkerPill(v, 'SMA', 'Positive', 'SMA +', 'SMA myoepithelial positivity (typically negative in polymorphous adenocarcinoma)'),
      makeSalMarkerPill(v, 'SMA', 'Negative', 'SMA \u2212', 'SMA negative (supports single-layered polymorphous adenocarcinoma over biphasic AdCC/EMC)'),
      makeFieldPill(v, 'fusionSalivary', 'PRKD1 / PRKD2 / PRKD3 alteration detected', 'Not performed', 'PRKD1\u20133', 'Record PRKD1 p.E710D hotspot mutation or PRKD1/2/3 fusion (polymorphous adenocarcinoma)'),
      makeFieldPill(v, 'fusionSalivary', 'PLAG1 or HMGA2 rearrangement detected', 'Not performed', 'PLAG1 / HMGA2', 'Record PLAG1 or HMGA2 rearrangement (myoepithelial carcinoma ex PA)'),
    ];
    rule = 'p63 / p40 coordinate pearl: Polymorphous adenocarcinoma (minor palate gland predilection, targetoid perineural whorls, optically clear oval nuclei, PRKD1 p.E710D or PRKD1/2/3 rearrangement) is characteristically S100+, p63+ and p40\u2212 (lacking true myoepithelial SMA bilayering). Concordant p63+/p40+ instead favours AdCC, myoepithelial carcinoma (SOX10+/S100+/calponin+/SMA+ multinodular invasive periphery), or MEC.';
  } else if (arch === 'High-grade apocrine / comedo-cribriform') {
    pills = [
      makeSalMarkerPill(v, 'AR', 'Positive', 'AR +', 'Strong diffuse nuclear androgen receptor (AR) positivity (>90% of salivary duct carcinomas)'),
      makeSalMarkerPill(v, 'GATA3', 'Positive', 'GATA3 +', 'Nuclear GATA3 positivity (salivary duct carcinoma)'),
      makeSalMarkerPill(v, 'GCDFP-15', 'Positive', 'GCDFP-15 +', 'Apocrine cytoplasmic GCDFP-15 positivity (salivary duct carcinoma)'),
      makeSalMarkerPill(v, 'HER2', 'Positive', 'HER2 3+ / +', 'Membranous HER2 overexpression (~30-40% of salivary duct carcinomas; actionable target)'),
      makeSalMarkerPill(v, 'HER2', 'Negative', 'HER2 \u2212', 'HER2 negative'),
      makeSalMarkerPill(v, 'p53', 'Positive', 'p53 mutant', 'Aberrant/overexpressed p53 in high-grade salivary duct carcinoma or HGT'),
      makeSalMarkerPill(v, 'Ki-67', 'Positive', 'Ki-67 high', 'Elevated Ki-67 proliferation index'),
      makeSalMarkerPill(v, 'p40', 'Negative', 'p40 \u2212', 'p40 negative in invasive SDC nests (excludes high-grade MEC & squamous cell carcinoma)'),
      makeFieldPill(v, 'fusionSalivary', 'PLAG1 or HMGA2 rearrangement detected', 'Not performed', 'PLAG1 / HMGA2 (ex PA)', 'Confirms origin from pre-existing pleomorphic adenoma (~50% of salivary duct carcinomas)'),
    ];
    rule = 'High-grade apocrine triage: Salivary duct carcinoma mimics mammary comedo-DCIS / invasive apocrine carcinoma and is strongly AR+, GATA3+ and GCDFP-15+ (with HER2 overexpression/amplification in ~30\u201340%) while lacking p63/p40/S100/SOX10. Always sample adjacent hyalinised nodules carefully for pre-existing pleomorphic adenoma (PLAG1/HMGA2).';
  } else if (arch === 'Clear-cell predominant') {
    pills = [
      makeSalComboPill(v, 'sal_p63pos_p40pos', { p63: 'Positive', p40: 'Positive' }, 'p63+ / p40+', 'Diffuse squamoid p63+ / p40+ positivity (hyalinising clear cell carcinoma & clear-cell MEC)'),
      makeSalMarkerPill(v, 'S100', 'Negative', 'S100 \u2212', 'S100 negative (excludes clear-cell myoepithelial carcinoma & melanoma)'),
      makeSalMarkerPill(v, 'SMA', 'Negative', 'SMA \u2212', 'SMA negative (monophasic HCCC lacks outer myoepithelial SMA cuff of EMC)'),
      makeSalMarkerPill(v, 'SMA', 'Positive', 'SMA + (EMC cuff)', 'Outer clear-cell mantle SMA+ confirms biphasic epithelial-myoepithelial carcinoma'),
      makeSalMarkerPill(v, 'Calponin', 'Positive', 'Calponin +', 'Myoepithelial calponin positivity (EMC / clear-cell myoepithelial carcinoma)'),
      makeSalMarkerPill(v, 'SOX10', 'Negative', 'SOX10 \u2212', 'SOX10 negative in HCCC'),
      makeFieldPill(v, 'mucinStain', 'Positive (intracytoplasmic mucocytes)', 'Not performed', 'AB-PAS mucocytes +', 'Intracytoplasmic mucin confirms clear-cell mucoepidermoid carcinoma'),
      makeFieldPill(v, 'mucinStain', 'Negative', 'Not performed', 'AB-PAS mucin \u2212', 'Negative mucin stain (glycogen only; supports HCCC / EMC over clear-cell MEC)'),
      makeFieldPill(v, 'fusionSalivary', 'EWSR1::ATF1 fusion detected', 'Not performed', 'EWSR1::ATF1', 'Record EWSR1::ATF1 fusion (defines hyalinising clear cell carcinoma)'),
      makeFieldPill(v, 'fusionSalivary', 'HRAS activating mutation detected', 'Not performed', 'HRAS mut (EMC)', 'Record HRAS mutation (biphasic epithelial-myoepithelial carcinoma)'),
    ];
    rule = 'Clear-cell salivary differential: Hyalinising clear cell carcinoma (EWSR1::ATF1) is monophasic p63+/p40+/CK5/6+ in a dual hyalinised + fibrocellular stroma and is S100\u2212/SOX10\u2212/SMA\u2212/mucin\u2212; EMC (HRAS) is biphasic (inner CK7+ duct + outer p63+/SMA+/calponin+ clear cuff); Clear-cell MEC shows AB-PAS+ intracytoplasmic mucocytes (CRTC1/3::MAML2); always exclude metastatic clear-cell RCC (PAX8/CA-IX in free text).';
  } else if (arch === 'Oncocytic / eosinophilic') {
    pills = [
      makeSalMarkerPill(v, 'AE1/AE3', 'Positive', 'AE1/AE3 +', 'Pan-cytokeratin AE1/AE3 positive (syncytial sheets in lymphoepithelial carcinoma)'),
      makeSalMarkerPill(v, 'EBER ISH', 'Positive', 'EBER ISH +', 'EBER in situ hybridisation positive (endemic salivary lymphoepithelial carcinoma; exclude NPC metastasis clinically!)'),
      makeSalComboPill(v, 'sal_p63pos_p40pos', { p63: 'Positive', p40: 'Positive' }, 'p63+ / p40+', 'p63+/p40+ positive in lymphoepithelial carcinoma & oncocytic MEC'),
      makeSalMarkerPill(v, 'Synaptophysin', 'Positive', 'Synaptophysin +', 'Synaptophysin positive (salivary high-grade neuroendocrine carcinoma)'),
      makeSalMarkerPill(v, 'Chromogranin A', 'Positive', 'Chromogranin A +', 'Chromogranin A positive (salivary neuroendocrine carcinoma)'),
      makeSalMarkerPill(v, 'Ki-67', 'Positive', 'Ki-67 high', 'Brisk Ki-67 proliferation index (high-grade NEC / LEC)'),
      makeSalMarkerPill(v, 'AR', 'Positive', 'AR + (oncocytic SDC)', 'AR positivity identifies apocrine/oncocytic salivary duct carcinoma'),
      makeFieldPill(v, 'mucinStain', 'Positive (intracytoplasmic mucocytes)', 'Not performed', 'AB-PAS mucocytes +', 'AB-PAS+ mucocytes identify oncocytic mucoepidermoid carcinoma (CRTC1/3::MAML2)'),
      makeFieldPill(v, 'fusionSalivary', 'CRTC1::MAML2 or CRTC3::MAML2 fusion detected', 'Not performed', 'MAML2 + (oncocytic MEC)', 'Confirms oncocytic variant of mucoepidermoid carcinoma over oncocytoma'),
    ];
    rule = 'Oncocytic / lymphoepithelial / NEC triage: Syncytial sheets in lymphoid stroma with AE1/AE3+, p63+/p40+ & EBER ISH+ define salivary Lymphoepithelial carcinoma (correlate with nasopharynx imaging/endoscopy to exclude metastatic NPC!). Oncocytic masses require AB-PAS / p63 / MAML2 to separate oncocytic MEC from benign oncocytoma/Warthin, and AR/GATA3 for oncocytic SDC. Synaptophysin+/Chromogranin A+ defines salivary NEC.';
  } else if (arch === 'Carcinoma arising in pleomorphic adenoma') {
    pills = [
      makeFieldPill(v, 'fusionSalivary', 'PLAG1 or HMGA2 rearrangement detected', 'Not performed', 'PLAG1 / HMGA2 +', 'Confirms pre-existing pleomorphic adenoma lineage (PLAG1 or HMGA2 rearrangement)'),
      makeSalMarkerPill(v, 'AR', 'Positive', 'AR + (SDC component)', 'AR+ high-grade salivary duct carcinoma component (most common malignant subtype in Ca ex PA)'),
      makeSalMarkerPill(v, 'GATA3', 'Positive', 'GATA3 +', 'GATA3+ in salivary duct carcinoma ex PA'),
      makeSalMarkerPill(v, 'HER2', 'Positive', 'HER2 +', 'HER2 overexpression/amplification frequently accompanies SDC ex PA'),
      makeSalMarkerPill(v, 'p53', 'Positive', 'p53 mutant', 'Aberrant p53 marks malignant transformation zone within PA'),
      makeSalMarkerPill(v, 'Ki-67', 'Positive', 'Ki-67 jump', 'Abrupt Ki-67 elevation in malignant component vs low-Ki-67 residual PA'),
      makeSalMarkerPill(v, 'SOX10', 'Positive', 'SOX10 + (myoep)', 'SOX10+/S100+/p63+/calponin+ in myoepithelial carcinoma ex PA'),
      makeSalMarkerPill(v, 'p63', 'Positive', 'p63 + (intracapsular rim)', 'Intact peripheral p63/calponin myoepithelial rim around in-situ/intracapsular ducts'),
    ];
    rule = 'Carcinoma ex PA triage: Confirm residual hyalinised/chondromyxoid PA (or PLAG1/HMGA2 rearrangement) and subtype the carcinomatous component (most often AR+/GATA3+/HER2+/- salivary duct carcinoma, or SOX10+/calponin+ myoepithelial carcinoma). Abrupt Ki-67 jump and aberrant p53 help demarcate intracapsular carcinoma from atypical PA.';
  } else {
    // Mucinous, intermediate & squamoid (cystic/solid) or default
    jumpField = 'salPanel';
    pills = [
      makeSalComboPill(v, 'sal_p63pos_p40pos', { p63: 'Positive', p40: 'Positive' }, 'p63+ / p40+', 'Epidermoid & intermediate cells in MEC are strongly p63+ & p40+ (CK5/6+)'),
      makeFieldPill(v, 'mucinStain', 'Positive (intracytoplasmic mucocytes)', 'Not performed', 'AB-PAS mucocytes +', 'AB-PAS / mucicarmine confirms true intracytoplasmic mucocytes (MEC)'),
      makeFieldPill(v, 'fusionSalivary', 'CRTC1::MAML2 or CRTC3::MAML2 fusion detected', 'Not performed', 'CRTC1/3::MAML2', 'Record CRTC1::MAML2 or CRTC3::MAML2 fusion (mucoepidermoid carcinoma)'),
      makeSalMarkerPill(v, 'CK5/6', 'Positive', 'CK5/6 +', 'Squamoid/intermediate CK5/6 positivity in MEC'),
      makeSalMarkerPill(v, 'CK7', 'Positive', 'CK7 +', 'Ductal/mucocyte CK7 positivity in MEC & mucinous adenocarcinoma'),
      makeSalMarkerPill(v, 'p40', 'Negative', 'p40 \u2212 (mucinous adeno)', 'p63-/p40- separates pure salivary mucinous adenocarcinoma (AKT1 p.E17K) from MEC'),
      makeSalMarkerPill(v, 'S100', 'Negative', 'S100 \u2212', 'S100 negative (excludes secretory carcinoma / myoepithelial mimic)'),
      makeSalMarkerPill(v, 'AR', 'Negative', 'AR \u2212', 'AR negative (excludes high-grade salivary duct carcinoma)'),
      makeFieldPill(v, 'fusionSalivary', 'AKT1 p.E17K mutation detected', 'Not performed', 'AKT1 p.E17K', 'Recurrent AKT1 p.E17K mutation in salivary mucinous adenocarcinoma'),
    ];
    rule = 'Mucinous / squamoid triage: MEC combines p63+/p40+/CK5/6+ intermediate/epidermoid cells with AB-PAS+ intracytoplasmic mucocytes (CRTC1/3::MAML2) — overt keratin pearls are rare (presence of keratin pearls without mucocytes favours metastatic cutaneous SCC; preserved lobular acinar architecture with bland squamous duct metaplasia favours benign necrotising sialometaplasia!). Pure extracellular mucin pools with p63\u2212/p40\u2212 favour Mucinous adenocarcinoma (AKT1 p.E17K).';
  }

  const activeMarkers = ihc.panel.map((m) => {
    const r = ihc.res(m);
    if (r === 'Positive') return `${m}+`;
    if (r === 'Focal / patchy positive') return `${m} focal+`;
    if (r === 'Weak positive') return `${m} weak+`;
    if (r === 'Negative') return `${m}\u2212`;
    return m;
  });
  const ancBits = [];
  if (mucin !== 'Not performed') ancBits.push(`AB-PAS: ${mucin}`);
  if (fusion !== 'Not performed') ancBits.push(fusion);

  const hasDefinitiveFusion = fusion !== 'Not performed' && fusion !== 'Pending';
  const settled = activeMarkers.length > 0 || mucin !== 'Not performed' || Boolean(ihc.ihcText) || hasDefinitiveFusion;

  let summary = '';
  if (activeMarkers.length || ancBits.length) {
    summary = [
      activeMarkers.length ? `QMH IHC: ${activeMarkers.join(', ')}` : '',
      ancBits.length ? ancBits.join(' \u00b7 ') : '',
    ].filter(Boolean).join(' \u2014 ');
  } else if (ihc.ihcText) {
    summary = `Free-text IHC recorded (${ihc.ihcText.slice(0, 90)}${ihc.ihcText.length > 90 ? '\u2026' : ''}).`;
  } else {
    summary = 'No QMH salivary IHC, mucin stain or gene fusion recorded yet — toggle pattern-tailored markers below.';
  }

  if (ihc.p63PosP40Neg) {
    summary += ' [Discordant p63+/p40\u2212 coordinate profile -> favours Polymorphous or Microsecretory adenocarcinoma]';
  } else if (ihc.p63PosP40Pos) {
    summary += ' [Concordant p63+/p40+ coordinate profile -> true squamoid / abluminal myoepithelial]';
  }

  return {
    settled,
    summary,
    rule,
    quickPills: pills,
    jumpField,
  };
}

/** Suggest a WHO 5e salivary carcinoma entity from recorded fusion / coordinate IHC profile. */
export function suggestSalivaryCaFromFindings(v = {}, arch = '', ihcIn = null) {
  const ihc = ihcIn || readSalIhc(v);
  const fusion = v.fusionSalivary || 'Not performed';
  const mucin = v.mucinStain || 'Not performed';
  const invMm = num(v.caExPaInvasionMm);
  const isHighGrade = /High/i.test(v.grade || '');

  if (fusion === 'ETV6::NTRK3 or ETV6::RET fusion detected') return 'Secretory carcinoma';
  if (fusion === 'NR4A3 rearrangement / overexpression detected') return 'Acinic cell carcinoma';
  if (fusion === 'MYB::NFIB or MYBL1::NFIB fusion detected') {
    return isHighGrade
      ? 'Adenoid cystic carcinoma, solid pattern'
      : 'Adenoid cystic carcinoma, tubular / cribriform pattern';
  }
  if (fusion === 'PRKD1 / PRKD2 / PRKD3 alteration detected') return 'Polymorphous adenocarcinoma, conventional';
  if (fusion === 'MEF2C::SS18 fusion detected') return 'Microsecretory adenocarcinoma';
  if (fusion === 'EWSR1::ATF1 fusion detected') return 'Hyalinising clear cell carcinoma';
  if (fusion === 'RET or NTRK fusion (intraductal carcinoma) detected') return 'Intraductal carcinoma';
  if (fusion === 'CTNNB1 activating mutation detected') return 'Basal cell adenocarcinoma';
  if (fusion === 'AKT1 p.E17K mutation detected') return 'Mucinous adenocarcinoma, NOS';
  if (fusion === 'CRTC1::MAML2 or CRTC3::MAML2 fusion detected') return 'Mucoepidermoid carcinoma';
  if (fusion === 'HRAS activating mutation detected') {
    if (ihc.isPos('AR') && !ihc.isPos('SMA') && !ihc.isPos('p63')) return 'Salivary duct carcinoma';
    return 'Epithelial-myoepithelial carcinoma';
  }
  if (fusion === 'PLAG1 or HMGA2 rearrangement detected') {
    if (invMm !== null && invMm === 0) return 'Carcinoma ex pleomorphic adenoma, intracapsular (non-invasive)';
    if (invMm !== null && invMm <= 6) return 'Carcinoma ex pleomorphic adenoma, minimally invasive';
    return 'Carcinoma ex pleomorphic adenoma, invasive';
  }

  // Coordinate IHC inference
  if (ihc.isPos('S100') && (ihc.isPos('Pan-TRK') || ihc.isPos('GCDFP-15')) && ihc.isNeg('DOG1')) {
    return 'Secretory carcinoma';
  }
  if (ihc.isPos('DOG1') && ihc.isPos('SOX10') && !ihc.isPos('Pan-TRK') && !ihc.isPos('AR') && !ihc.isPos('CD117')) {
    return 'Acinic cell carcinoma';
  }
  if (ihc.p63PosP40Neg && ihc.isPos('S100')) {
    return arch === 'Serous acinar / microcystic / secretory'
      ? 'Microsecretory adenocarcinoma'
      : 'Polymorphous adenocarcinoma, conventional';
  }
  if (ihc.isPos('EBER ISH')) return 'Lymphoepithelial carcinoma';
  if (ihc.isPos('Synaptophysin') && ihc.isPos('Chromogranin A')) {
    return 'Neuroendocrine carcinoma (small cell / large cell)';
  }
  if (ihc.isPos('Beta-catenin') && ihc.isPos('p63')) return 'Basal cell adenocarcinoma';
  if (ihc.isPos('CD117') && ihc.p63PosP40Pos && ihc.isPos('SOX10')) {
    return isHighGrade
      ? 'Adenoid cystic carcinoma, solid pattern'
      : 'Adenoid cystic carcinoma, tubular / cribriform pattern';
  }
  if (arch === 'Clear-cell predominant' && ihc.p63PosP40Pos && (ihc.isNeg('SMA') || ihc.isNeg('S100'))) {
    return 'Hyalinising clear cell carcinoma';
  }
  if ((arch === 'Biphasic cribriform / tubular basaloid' || arch === 'Clear-cell predominant') && ihc.isPos('CK7') && (ihc.isPos('SMA') || ihc.isPos('Calponin')) && !ihc.isPos('CD117')) {
    return 'Epithelial-myoepithelial carcinoma';
  }
  if (ihc.isPos('AR') && ihc.isPos('GATA3')) {
    return arch === 'Carcinoma arising in pleomorphic adenoma'
      ? 'Carcinoma ex pleomorphic adenoma, invasive'
      : 'Salivary duct carcinoma';
  }
  if (ihc.p63PosP40Pos && mucin === 'Positive (intracytoplasmic mucocytes)') {
    return 'Mucoepidermoid carcinoma';
  }
  return '';
}

/** Compute unrecorded QMH salivary IHC, AB-PAS special stain, and Fusion NGS / FISH orders for Queue Hold. */
function computeCaRecommendations(v, arch, ihc) {
  const t = str(v.histType);
  const mucin = v.mucinStain || 'Not performed';
  const fusion = v.fusionSalivary || 'Not performed';
  const fusionSettled = fusion !== 'Not performed' && fusion !== 'Pending';
  const notDone = (m) => !ihc.isSelected(m) && !ihc.mentionedInFreeText(m);

  let wantIhc = [];
  const wantSpecial = [];
  const wantMol = [];

  if (arch === 'Serous acinar / microcystic / secretory' || ['Acinic cell carcinoma', 'Secretory carcinoma', 'Microsecretory adenocarcinoma', 'Intraductal carcinoma'].includes(t)) {
    const settledSecretory = (ihc.isPos('DOG1') && ihc.isPos('SOX10') && ihc.isNeg('S100'))
      || (ihc.isPos('S100') && (ihc.isPos('Pan-TRK') || ihc.isPos('GCDFP-15')) && ihc.isNeg('DOG1'));
    if (!settledSecretory) {
      wantIhc = ['DOG1', 'SOX10', 'S100', 'Pan-TRK', 'GCDFP-15', 'p63', 'p40'];
    }
    if (!fusionSettled && (t === 'Secretory carcinoma' || ihc.isPos('Pan-TRK') || (!settledSecretory && !ihc.isPos('DOG1')))) {
      wantMol.push('ETV6 / NTRK3 Salivary Fusion NGS');
    }
  } else if (arch === 'Biphasic cribriform / tubular basaloid' || [
    'Adenoid cystic carcinoma, tubular / cribriform pattern',
    'Adenoid cystic carcinoma, solid pattern',
    'Epithelial-myoepithelial carcinoma',
    'Basal cell adenocarcinoma',
  ].includes(t)) {
    const settledBiphasic = (ihc.isPos('CD117') && ihc.isSelected('p63') && ihc.isSelected('p40'))
      || ihc.isPos('Beta-catenin');
    if (!settledBiphasic) {
      wantIhc = ['CD117', 'p63', 'p40', 'SOX10', 'SMA', 'Calponin', 'CK7', 'Beta-catenin', 'Ki-67'];
    }
    if (!fusionSettled && /^Adenoid cystic/i.test(t) && !ihc.isPos('CD117')) {
      wantMol.push('MYB::NFIB FISH / Salivary Fusion NGS');
    }
  } else if (arch === 'Myoepithelial / polymorphous / targetoid' || /^Polymorphous adenocarcinoma|Myoepithelial carcinoma/i.test(t)) {
    if (!(ihc.isSelected('p63') && ihc.isSelected('p40') && ihc.isSelected('S100'))) {
      wantIhc = ['p63', 'p40', 'S100', 'SOX10', 'SMA', 'Calponin', 'CD117'];
    }
    if (!fusionSettled && !ihc.p63PosP40Neg) {
      wantMol.push('PRKD1-3 / Salivary Fusion NGS');
    }
  } else if (arch === 'High-grade apocrine / comedo-cribriform' || t === 'Salivary duct carcinoma') {
    if (!(ihc.isPos('AR') && ihc.isSelected('HER2'))) {
      wantIhc = ['AR', 'GATA3', 'GCDFP-15', 'HER2', 'CK7', 'p53', 'Ki-67'];
    }
  } else if (arch === 'Clear-cell predominant' || t === 'Hyalinising clear cell carcinoma') {
    if (!(ihc.p63PosP40Pos && ihc.isSelected('S100') && ihc.isSelected('SMA'))) {
      wantIhc = ['p63', 'p40', 'CK5/6', 'S100', 'SOX10', 'SMA', 'Calponin'];
    }
    if (mucin === 'Not performed') wantSpecial.push('Alcian blue / PAS');
    if (!fusionSettled) wantMol.push('EWSR1 FISH / Salivary Fusion NGS');
  } else if (arch === 'Oncocytic / eosinophilic' || ['Lymphoepithelial carcinoma', 'Neuroendocrine carcinoma (small cell / large cell)'].includes(t)) {
    if (t === 'Neuroendocrine carcinoma (small cell / large cell)') {
      if (!(ihc.isPos('Synaptophysin') || ihc.isPos('Chromogranin A'))) {
        wantIhc = ['Synaptophysin', 'Chromogranin A', 'AE1/AE3', 'p53', 'Ki-67'];
      }
    } else if (!(ihc.isPos('AE1/AE3') && ihc.isSelected('EBER ISH'))) {
      wantIhc = ['AE1/AE3', 'p63', 'p40', 'EBER ISH', 'Synaptophysin', 'Chromogranin A', 'Ki-67'];
    }
  } else if (arch === 'Carcinoma arising in pleomorphic adenoma' || /^Carcinoma ex pleomorphic adenoma/i.test(t)) {
    if (!ihc.panel.length && !ihc.ihcText) {
      wantIhc = ['AR', 'GATA3', 'HER2', 'p63', 'SOX10', 'SMA', 'p53', 'Ki-67'];
    }
    if (!fusionSettled && !ihc.panel.length) {
      wantMol.push('PLAG1 / HMGA2 Salivary Fusion NGS');
    }
  } else {
    // Mucinous, intermediate & squamoid (MEC / mucinous adenocarcinoma)
    if (!(ihc.isSelected('p63') && ihc.isSelected('p40'))) {
      wantIhc = ['p63', 'p40', 'CK5/6', 'CK7', 'S100', 'SOX10'];
    }
    if (mucin === 'Not performed') wantSpecial.push('Alcian blue / PAS');
    if (!fusionSettled && mucin === 'Not performed' && !ihc.p63PosP40Pos) {
      wantMol.push('MAML2 FISH / Salivary Fusion NGS');
    }
  }

  return {
    recommendedIhc: [...new Set(wantIhc)].filter(notDone),
    recommendedSpecial: [...new Set(wantSpecial)],
    recommendedMol: [...new Set(wantMol)],
  };
}

/** Build the 5-group Discriminator Matrix cards for `salivary_carcinoma` with live +1/-1/0 criteria. */
export function buildSalivaryCaMatrixCards(groupId, v = {}, ihcIn = null) {
  const ihc = ihcIn || readSalIhc(v);
  const arch = inferMorphArch(v);
  const mucin = v.mucinStain || 'Not performed';
  const fusion = v.fusionSalivary || 'Not performed';
  const invMm = num(v.caExPaInvasionMm);
  const isMinorSite = v.site === 'Other (specify)' || /palate|lip|buccal|minor|tongue|floor/i.test(str(v.siteOther));

  const archState = (...allowed) => (!arch ? 0 : (allowed.includes(arch) ? 1 : 0));
  const markerState = (m, expectPos = true) => {
    if (ihc.isPos(m)) return expectPos ? 1 : -1;
    if (ihc.isNeg(m)) return expectPos ? -1 : 1;
    return 0;
  };
  const fusionState = (...allowed) => {
    if (fusion === 'Not performed' || fusion === 'Pending') return 0;
    if (allowed.includes(fusion)) return 1;
    if (fusion === 'No pathogenic fusion or mutation detected') return -1;
    return -1;
  };
  const p63p40ConcordantState = () => {
    if (ihc.p63PosP40Pos) return 1;
    if (ihc.p63PosP40Neg || (ihc.isNeg('p63') && ihc.isNeg('p40'))) return -1;
    if (ihc.isPos('p63') || ihc.isPos('p40')) return 1;
    return 0;
  };
  const p63PosP40NegState = () => {
    if (ihc.p63PosP40Neg) return 1;
    if (ihc.isPos('p40') || ihc.isNeg('p63')) return -1;
    return 0;
  };

  const ALL = {
    mucinous_squamoid_clear: [
      {
        entity: 'Mucoepidermoid carcinoma',
        gradeLabel: '3-tier graded (Low / Intermediate / High) \u00b7 CRTC1/3::MAML2',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Mucoepidermoid carcinoma (MEC)' },
        criteria: [
          { label: 'Mucinous + intermediate + squamoid nests (no keratin pearls)', state: archState('Mucinous, intermediate & squamoid (cystic/solid)', 'Clear-cell predominant', 'Oncocytic / eosinophilic') },
          { label: 'Concordant p63+ / p40+ & CK5/6+', state: p63p40ConcordantState() },
          {
            label: 'AB-PAS / mucicarmine intracytoplasmic mucocytes +',
            state: mucin === 'Positive (intracytoplasmic mucocytes)' ? 1 : (mucin === 'Negative' ? -1 : 0),
          },
          { label: 'CRTC1::MAML2 or CRTC3::MAML2 fusion', state: fusionState('CRTC1::MAML2 or CRTC3::MAML2 fusion detected') },
        ],
      },
      {
        entity: 'Hyalinising clear cell carcinoma',
        gradeLabel: 'Low-grade behaviour \u00b7 Dual hyalinised/cellular stroma \u00b7 EWSR1::ATF1',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Secretory, polymorphous & epithelial-myoepithelial carcinomas' },
        criteria: [
          { label: 'Monophasic clear cords in dual hyalinised/cellular stroma', state: archState('Clear-cell predominant', 'Mucinous, intermediate & squamoid (cystic/solid)') },
          { label: 'Squamoid p63+ / p40+ positivity', state: p63p40ConcordantState() },
          {
            label: 'S100, SOX10 & SMA negative (excludes EMC / myoep)',
            state: ihc.isPos('SMA') || ihc.isPos('S100') ? -1 : (ihc.isNeg('SMA') || ihc.isNeg('S100') ? 1 : 0),
          },
          { label: 'EWSR1::ATF1 fusion', state: fusionState('EWSR1::ATF1 fusion detected') },
        ],
      },
      {
        entity: 'Mucinous adenocarcinoma, NOS',
        gradeLabel: 'Extracellular mucin pools \u00b7 p63\u2212/p40\u2212 \u00b7 AKT1 p.E17K',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Mucoepidermoid carcinoma (MEC)' },
        criteria: [
          { label: 'Mucin-producing glands in extracellular mucin pools', state: archState('Mucinous, intermediate & squamoid (cystic/solid)') },
          {
            label: 'p63 & p40 negative (lacks epidermoid component of MEC)',
            state: ihc.isPos('p40') || ihc.isPos('p63') ? -1 : (ihc.isNeg('p40') || ihc.isNeg('p63') ? 1 : 0),
          },
          {
            label: 'Luminal/extracellular mucin + & CK7+',
            state: mucin !== 'Not performed' && mucin !== 'Negative' ? 1 : (ihc.isPos('CK7') ? 1 : 0),
          },
          { label: 'AKT1 p.E17K mutation', state: fusionState('AKT1 p.E17K mutation detected') },
        ],
      },
      {
        entity: 'Mucinous adenocarcinoma, intraductal papillary mucinous neoplasia subtype',
        gradeLabel: 'Papillary-cystic mucinous architecture \u00b7 AKT1 p.E17K',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Mucoepidermoid carcinoma (MEC)' },
        criteria: [
          { label: 'Papillary-cystic columnar mucinous architecture', state: archState('Mucinous, intermediate & squamoid (cystic/solid)') },
          {
            label: 'p40 negative / CK7 positive',
            state: ihc.isPos('p40') ? -1 : (ihc.isNeg('p40') || ihc.isPos('CK7') ? 1 : 0),
          },
          { label: 'AKT1 p.E17K mutation', state: fusionState('AKT1 p.E17K mutation detected') },
        ],
      },
      {
        entity: 'Mucinous adenocarcinoma, colloid / signet-ring subtype',
        gradeLabel: 'Colloid mucin pools with floating signet-ring cells \u00b7 AKT1 p.E17K',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Mucoepidermoid carcinoma (MEC)' },
        criteria: [
          { label: 'Expansive mucin pools + signet-ring clusters', state: archState('Mucinous, intermediate & squamoid (cystic/solid)') },
          {
            label: 'p40 negative (excludes signet-ring-like MEC)',
            state: ihc.isPos('p40') ? -1 : (ihc.isNeg('p40') ? 1 : 0),
          },
          { label: 'AKT1 p.E17K mutation', state: fusionState('AKT1 p.E17K mutation detected') },
        ],
      },
      {
        entity: 'Sebaceous adenocarcinoma',
        gradeLabel: 'Multivacuolated lipid-rich sebaceous nests \u00b7 AR+ / p63+',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Foamy lipid-vacuolated sebaceous nests (AB-PAS mucin \u2212)', state: mucin === 'Positive (intracytoplasmic mucocytes)' ? -1 : (mucin === 'Negative' ? 1 : archState('Clear-cell predominant', 'Mucinous, intermediate & squamoid (cystic/solid)')) },
          { label: 'AR &/or p63 positive', state: ihc.isPos('AR') || ihc.isPos('p63') ? 1 : 0 },
          {
            label: 'Lacks MAML2 / EWSR1 translocation',
            state: ['CRTC1::MAML2 or CRTC3::MAML2 fusion detected', 'EWSR1::ATF1 fusion detected'].includes(fusion) ? -1 : 0,
          },
        ],
      },
    ],
    biphasic_cribriform_basaloid: [
      {
        entity: 'Adenoid cystic carcinoma, tubular / cribriform pattern',
        gradeLabel: '<30% solid growth \u00b7 Neurotropic \u00b7 MYB/MYBL1::NFIB',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Adenoid cystic carcinoma (AdCC)' },
        criteria: [
          { label: 'Cribriform ("Swiss-cheese") & tubular biphasic basaloid nests', state: archState('Biphasic cribriform / tubular basaloid') },
          { label: 'Inner CD117+ ducts + outer p63+/p40+/SOX10+/SMA+ cells', state: ihc.p63PosP40Neg ? -1 : (ihc.isPos('CD117') && (ihc.isPos('p63') || ihc.isPos('SOX10')) ? 1 : p63p40ConcordantState()) },
          {
            label: 'Low/intermediate grade (<30% solid architecture)',
            state: v.grade === 'High grade' ? -1 : (v.grade === 'Low grade' || v.grade === 'Intermediate grade' ? 1 : 0),
          },
          { label: 'MYB::NFIB or MYBL1::NFIB fusion', state: fusionState('MYB::NFIB or MYBL1::NFIB fusion detected') },
        ],
      },
      {
        entity: 'Adenoid cystic carcinoma, solid pattern',
        gradeLabel: 'Intrinsically high-grade (>30% solid / comedonecrosis) \u00b7 MYB::NFIB',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Adenoid cystic carcinoma (AdCC)' },
        criteria: [
          { label: 'Confluent basaloid solid sheets (>30%) / comedonecrosis', state: archState('Biphasic cribriform / tubular basaloid') },
          { label: 'CD117+ & p63+/p40+/SOX10+ immunoprofile', state: ihc.p63PosP40Neg ? -1 : (ihc.isPos('CD117') || ihc.isPos('SOX10') ? 1 : 0) },
          {
            label: 'High-grade cytology / brisk Ki-67',
            state: /High/i.test(v.grade || '') ? 1 : (v.grade === 'Low grade' ? -1 : 0),
          },
          { label: 'MYB::NFIB or MYBL1::NFIB fusion', state: fusionState('MYB::NFIB or MYBL1::NFIB fusion detected') },
        ],
      },
      {
        entity: 'Epithelial-myoepithelial carcinoma',
        gradeLabel: 'Biphasic inner ductal + clear outer myoepithelial cuff \u00b7 HRAS',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Secretory, polymorphous & epithelial-myoepithelial carcinomas' },
        criteria: [
          { label: 'Biphasic tubules with prominent clear outer mantle', state: archState('Biphasic cribriform / tubular basaloid', 'Clear-cell predominant') },
          { label: 'Inner CK7+ ducts + outer p63+/p40+/SMA+/Calponin+ cuff', state: (ihc.isPos('SMA') || ihc.isPos('Calponin')) && (ihc.isPos('CK7') || ihc.isPos('p63')) ? 1 : (ihc.isNeg('SMA') && ihc.isNeg('Calponin') ? -1 : 0) },
          { label: 'HRAS or PLAG1/HMGA2 alteration', state: fusionState('HRAS activating mutation detected', 'PLAG1 or HMGA2 rearrangement detected') },
        ],
      },
      {
        entity: 'Basal cell adenocarcinoma',
        gradeLabel: 'Palisading basaloid nests WITH capsular/PNI invasion \u00b7 Nuclear Beta-catenin+',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Infiltrative basaloid jigsaw/trabecular nests with palisading', state: archState('Biphasic cribriform / tubular basaloid') },
          { label: 'Nuclear Beta-catenin +', state: markerState('Beta-catenin', true) },
          { label: 'Abluminal p63+ / p40+', state: p63p40ConcordantState() },
          { label: 'CTNNB1 activating mutation', state: fusionState('CTNNB1 activating mutation detected') },
        ],
      },
      {
        entity: 'Sialoblastoma',
        gradeLabel: 'Congenital / neonatal primitive basaloid organoid lobules',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Primitive basaloid solid nests + focal ductules', state: archState('Biphasic cribriform / tubular basaloid') },
          { label: 'Biphasic CK7+ ductules & p63+/S100+/SMA+ abluminal cells', state: ihc.isPos('p63') && (ihc.isPos('S100') || ihc.isPos('CK7')) ? 1 : 0 },
          {
            label: 'Lacks MYB::NFIB translocation',
            state: fusion === 'MYB::NFIB or MYBL1::NFIB fusion detected' ? -1 : 0,
          },
        ],
      },
    ],
    acinar_secretory_lowgrade: [
      {
        entity: 'Acinic cell carcinoma',
        gradeLabel: 'PAS-D zymogen granules \u00b7 DOG1+ & SOX10+ \u00b7 NR4A3',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Acinic cell carcinoma' },
        criteria: [
          { label: 'Basophilic granular serous acinar / microcystic sheets', state: archState('Serous acinar / microcystic / secretory') },
          { label: 'Strong apical/canalicular DOG1+ & SOX10+', state: ihc.isPos('DOG1') ? 1 : (ihc.isNeg('DOG1') ? -1 : 0) },
          {
            label: 'Pan-TRK & S100 negative (excludes secretory carcinoma)',
            state: ihc.isPos('Pan-TRK') ? -1 : (ihc.isNeg('Pan-TRK') || ihc.isNeg('S100') ? 1 : 0),
          },
          { label: 'NR4A3 rearrangement / overexpression', state: fusionState('NR4A3 rearrangement / overexpression detected') },
        ],
      },
      {
        entity: 'Secretory carcinoma',
        gradeLabel: 'Bubbly colloid secretions \u00b7 S100+/Pan-TRK+/GCDFP-15+/DOG1\u2212 \u00b7 ETV6::NTRK3',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Secretory, polymorphous & epithelial-myoepithelial carcinomas' },
        criteria: [
          { label: 'Microcystic/follicular spaces with bubbly pink secretions', state: archState('Serous acinar / microcystic / secretory') },
          {
            label: 'Diffuse S100+ with Pan-TRK+ &/or GCDFP-15+',
            state: ihc.isPos('S100') && (ihc.isPos('Pan-TRK') || ihc.isPos('GCDFP-15'))
              ? 1
              : (ihc.isNeg('S100') && ihc.isNeg('Pan-TRK') ? -1 : (ihc.isPos('S100') || ihc.isPos('Pan-TRK') ? 1 : 0)),
          },
          { label: 'DOG1 negative', state: markerState('DOG1', false) },
          { label: 'ETV6::NTRK3 or ETV6::RET fusion', state: fusionState('ETV6::NTRK3 or ETV6::RET fusion detected') },
        ],
      },
      {
        entity: 'Polymorphous adenocarcinoma, conventional',
        gradeLabel: 'Targetoid minor-gland whorls \u00b7 Discordant p63+/p40\u2212 & S100+ \u00b7 PRKD1',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Secretory, polymorphous & epithelial-myoepithelial carcinomas' },
        criteria: [
          { label: 'Minor gland / targetoid single-file & tubular diversity', state: isMinorSite || arch === 'Myoepithelial / polymorphous / targetoid' ? 1 : 0 },
          { label: 'Discordant p63+ / p40\u2212 coordinate profile', state: p63PosP40NegState() },
          { label: 'Diffuse S100+ (SMA\u2212)', state: ihc.isPos('SMA') ? -1 : markerState('S100', true) },
          { label: 'PRKD1 (p.E710D) / PRKD2 / PRKD3 alteration', state: fusionState('PRKD1 / PRKD2 / PRKD3 alteration detected') },
        ],
      },
      {
        entity: 'Polymorphous adenocarcinoma, cribriform subtype',
        gradeLabel: 'Glomeruloid/papillary-cribriform clear nuclei \u00b7 p63+/p40\u2212 \u00b7 PRKD1\u20133 fusion',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Secretory, polymorphous & epithelial-myoepithelial carcinomas' },
        criteria: [
          { label: 'Cribriform/papillary lobules with optically clear nuclei', state: archState('Myoepithelial / polymorphous / targetoid', 'Biphasic cribriform / tubular basaloid') },
          { label: 'Discordant p63+ / p40\u2212 (excludes AdCC!)', state: p63PosP40NegState() },
          { label: 'Diffuse S100+', state: markerState('S100', true) },
          { label: 'PRKD1 / PRKD2 / PRKD3 rearrangement', state: fusionState('PRKD1 / PRKD2 / PRKD3 alteration detected') },
        ],
      },
      {
        entity: 'Microsecretory adenocarcinoma',
        gradeLabel: 'Intercalated microcysts + basophilic secretions \u00b7 p63+/p40\u2212 \u00b7 MEF2C::SS18',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Secretory, polymorphous & epithelial-myoepithelial carcinomas' },
        criteria: [
          { label: 'Uniform microcysts with basophilic luminal secretions', state: archState('Serous acinar / microcystic / secretory') },
          { label: 'S100+ & SOX10+ with discordant p63+ / p40\u2212', state: ihc.isPos('p40') ? -1 : ((ihc.isPos('S100') || ihc.isPos('SOX10')) && !ihc.isNeg('p63') ? 1 : 0) },
          { label: 'MEF2C::SS18 fusion', state: fusionState('MEF2C::SS18 fusion detected') },
        ],
      },
      {
        entity: 'Intraductal carcinoma',
        gradeLabel: 'Intact peripheral p63+/SMA+ myoepithelial rim \u00b7 RET / NTRK / HRAS',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Secretory, polymorphous & epithelial-myoepithelial carcinomas' },
        criteria: [
          { label: 'Intraductal papillary/cribriform growth without stromal invasion', state: archState('Serous acinar / microcystic / secretory', 'High-grade apocrine / comedo-cribriform') },
          { label: 'Continuous outer p63+/SMA+/Calponin+ myoepithelial rim', state: ihc.isPos('p63') && (ihc.isPos('SMA') || ihc.isPos('Calponin')) ? 1 : 0 },
          { label: 'S100/SOX10+ (intercalated) or AR+ (apocrine) luminal cells', state: ihc.isPos('S100') || ihc.isPos('SOX10') || ihc.isPos('AR') ? 1 : 0 },
          { label: 'RET / NTRK fusion or HRAS mutation', state: fusionState('RET or NTRK fusion (intraductal carcinoma) detected', 'HRAS activating mutation detected', 'ETV6::NTRK3 or ETV6::RET fusion detected') },
        ],
      },
    ],
    apocrine_caexpa_highgrade: [
      {
        entity: 'Salivary duct carcinoma',
        gradeLabel: 'Intrinsically high-grade \u00b7 Comedo-apocrine \u00b7 AR+ / GATA3+ / HER2 (~35%)',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Salivary duct carcinoma (SDC)' },
        criteria: [
          { label: 'Roman-bridge comedo-cribriform apocrine nests', state: archState('High-grade apocrine / comedo-cribriform', 'Carcinoma arising in pleomorphic adenoma') },
          { label: 'Strong nuclear AR+ & GATA3+ (+/- GCDFP-15+)', state: ihc.isNeg('AR') ? -1 : (ihc.isPos('AR') ? 1 : 0) },
          {
            label: 'High histologic grade (check HER2 status)',
            state: v.grade === 'Low grade' ? -1 : (/High/i.test(v.grade || '') || ihc.isSelected('HER2') ? 1 : 0),
          },
          { label: 'p40 & S100 negative', state: ihc.isPos('p40') || ihc.isPos('S100') ? -1 : (ihc.isNeg('p40') || ihc.isNeg('S100') ? 1 : 0) },
        ],
      },
      {
        entity: 'Carcinoma ex pleomorphic adenoma, intracapsular (non-invasive)',
        gradeLabel: 'AJCC 9th pTis (Stage 0) \u00b7 Confined within intact PA capsule \u00b7 PLAG1/HMGA2',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Carcinoma ex pleomorphic adenoma (Ca ex PA)' },
        criteria: [
          { label: 'Pre-existing hyalinised/chondromyxoid PA identified', state: archState('Carcinoma arising in pleomorphic adenoma') || (arr(v.additionalFindings).includes('Residual pleomorphic adenoma') ? 1 : 0) },
          {
            label: 'Confined strictly within PA capsule (0 mm breach = pTis)',
            state: invMm !== null ? (invMm === 0 ? 1 : -1) : (/intracapsular/i.test(str(v.histType)) ? 1 : 0),
          },
          { label: 'PLAG1 or HMGA2 rearrangement', state: fusionState('PLAG1 or HMGA2 rearrangement detected') },
        ],
      },
      {
        entity: 'Carcinoma ex pleomorphic adenoma, minimally invasive',
        gradeLabel: 'Limited capsular breach (<= 4\u20136 mm beyond PA capsule) \u00b7 PLAG1/HMGA2',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Carcinoma ex pleomorphic adenoma (Ca ex PA)' },
        criteria: [
          { label: 'Pre-existing pleomorphic adenoma component', state: archState('Carcinoma arising in pleomorphic adenoma') || (arr(v.additionalFindings).includes('Residual pleomorphic adenoma') ? 1 : 0) },
          {
            label: 'Invasion > 0 to <= 6 mm beyond PA capsule',
            state: invMm === null ? 0 : (invMm > 0 && invMm <= 6 ? 1 : -1),
          },
          { label: 'PLAG1 or HMGA2 rearrangement', state: fusionState('PLAG1 or HMGA2 rearrangement detected') },
        ],
      },
      {
        entity: 'Carcinoma ex pleomorphic adenoma, invasive',
        gradeLabel: 'Widely infiltrative (> 6 mm beyond PA capsule) \u00b7 Often AR+ SDC component',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Carcinoma ex pleomorphic adenoma (Ca ex PA)' },
        criteria: [
          { label: 'Pre-existing PA + desmoplastic parenchymal infiltration', state: archState('Carcinoma arising in pleomorphic adenoma', 'High-grade apocrine / comedo-cribriform') || (arr(v.additionalFindings).includes('Residual pleomorphic adenoma') ? 1 : 0) },
          {
            label: 'Invasion > 6 mm beyond PA capsule',
            state: invMm === null ? 0 : (invMm > 6 ? 1 : -1),
          },
          { label: 'AR+/GATA3+ (SDC) or SOX10+/p63+ (myoep) component', state: ihc.isPos('AR') || ihc.isPos('SOX10') ? 1 : 0 },
          { label: 'PLAG1 or HMGA2 rearrangement', state: fusionState('PLAG1 or HMGA2 rearrangement detected') },
        ],
      },
      {
        entity: 'Carcinosarcoma',
        gradeLabel: 'Intrinsically high-grade \u00b7 True malignant mixed tumour (often ex PA)',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Carcinoma ex pleomorphic adenoma (Ca ex PA)' },
        criteria: [
          { label: 'Biphasic high-grade carcinoma + malignant mesenchymal sarcoma', state: archState('High-grade apocrine / comedo-cribriform', 'Carcinoma arising in pleomorphic adenoma') },
          {
            label: 'High histologic grade',
            state: v.grade === 'Low grade' ? -1 : (/High/i.test(v.grade || '') ? 1 : 0),
          },
          { label: 'AE1/AE3+ epithelial & heterologous sarcomatous component', state: ihc.isPos('AE1/AE3') || ihc.isPos('p53') ? 1 : 0 },
        ],
      },
    ],
    oncocytic_neuro_lympho: [
      {
        entity: 'Myoepithelial carcinoma',
        gradeLabel: 'Multinodular invasive cellular periphery \u00b7 SOX10+/S100+/p63+/Calponin+',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Secretory, polymorphous & epithelial-myoepithelial carcinomas' },
        criteria: [
          { label: 'Multinodular myxoid/hyalinised cords with cellular periphery', state: archState('Myoepithelial / polymorphous / targetoid', 'Clear-cell predominant') },
          {
            label: 'SOX10+ & S100+ co-expressed with p63+/Calponin+/SMA+',
            state: (ihc.isPos('S100') || ihc.isPos('SOX10')) && (ihc.isPos('p63') || ihc.isPos('Calponin') || ihc.isPos('SMA'))
              ? 1
              : (ihc.isNeg('S100') && ihc.isNeg('SOX10') ? -1 : 0),
          },
          { label: 'PLAG1/HMGA2 or EWSR1 rearrangement', state: fusionState('PLAG1 or HMGA2 rearrangement detected', 'EWSR1::ATF1 fusion detected') },
        ],
      },
      {
        entity: 'Sclerosing microcystic adenocarcinoma',
        gradeLabel: 'Bland biphasic microcysts/tubules in dense sclerotic stroma \u00b7 Mucosa/minor gland',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Attenuated microcysts/tubules in dense sclerotic stroma', state: archState('Serous acinar / microcystic / secretory', 'Biphasic cribriform / tubular basaloid') },
          { label: 'CK7+ luminal & p63+/p40+/SMA+ abluminal cells', state: ihc.isPos('CK7') && ihc.isPos('p63') ? 1 : p63p40ConcordantState() },
          {
            label: 'Lacks PRKD1-3 / MYB / ETV6 translocation',
            state: ['PRKD1 / PRKD2 / PRKD3 alteration detected', 'MYB::NFIB or MYBL1::NFIB fusion detected', 'ETV6::NTRK3 or ETV6::RET fusion detected'].includes(fusion) ? -1 : 0,
          },
        ],
      },
      {
        entity: 'Lymphoepithelial carcinoma',
        gradeLabel: 'Syncytial sheets in lymphoid stroma \u00b7 AE1/AE3+, p63+/p40+ & EBER ISH+',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Syncytial undifferentiated islands in lymphoplasmacytic stroma', state: archState('Oncocytic / eosinophilic') },
          { label: 'AE1/AE3+ & p63+/p40+ epithelial phenotype', state: ihc.isPos('AE1/AE3') || ihc.p63PosP40Pos ? 1 : (ihc.isNeg('AE1/AE3') ? -1 : 0) },
          { label: 'EBER ISH positive (endemic Southern Chinese / HK)', state: markerState('EBER ISH', true) },
        ],
      },
      {
        entity: 'Neuroendocrine carcinoma (small cell / large cell)',
        gradeLabel: 'Intrinsically high-grade \u00b7 Synaptophysin+ / Chromogranin A+ / brisk Ki-67',
        atlasTarget: { fieldId: 'grade', groupHeading: 'High-grade disease & high-grade transformation' },
        criteria: [
          { label: 'Organoid/sheet high-grade neuroendocrine morphology + necrosis', state: archState('Oncocytic / eosinophilic') },
          {
            label: 'Synaptophysin+ &/or Chromogranin A+',
            state: ihc.isPos('Synaptophysin') || ihc.isPos('Chromogranin A')
              ? 1
              : (ihc.isNeg('Synaptophysin') && ihc.isNeg('Chromogranin A') ? -1 : 0),
          },
          {
            label: 'High histologic grade & elevated Ki-67',
            state: v.grade === 'Low grade' ? -1 : (/High/i.test(v.grade || '') || ihc.isPos('Ki-67') ? 1 : 0),
          },
        ],
      },
    ],
  };

  const list = ALL[groupId] || ALL.mucinous_squamoid_clear;
  return list.map((card) => ({
    ...card,
    isSelected: str(v.histType) === card.entity,
    chooseLabel: 'Choose entity',
    choosePatch: { histType: card.entity },
  }));
}

/**
 * Pure derivation of the 4 Funnel Gates, AJCC 9th pTNM & Stage Group,
 * 5-group Discriminator Matrix cards, and Queue Hold recommendations for `salivary_carcinoma`.
 */
export function deriveSalivaryCarcinoma(values = {}) {
  const v = values || {};
  const ihc = readSalIhc(v);
  const effectiveArch = inferMorphArch(v);
  const suggestedEntity = suggestSalivaryCaFromFindings(v, effectiveArch, ihc);
  const explicitEntity = str(v.histType);
  const activeEntity = explicitEntity || suggestedEntity;
  const matchedMatrixGroup = matchSalivaryCaGroupId(v, effectiveArch, suggestedEntity);

  const st = deriveTNM(v, 'salivary');
  const sz = num(v.sizeMm);
  const invMm = num(v.caExPaInvasionMm);
  const isCaExPa = /^Carcinoma ex pleomorphic adenoma/i.test(activeEntity) || effectiveArch === 'Carcinoma arising in pleomorphic adenoma';

  // ---------- Gate 1 (`site_arch`): Gland Site, Tumour Size, Extension & Pattern ----------
  const siteLabel = v.site === 'Other (specify)' ? (str(v.siteOther) || 'Other minor gland') : str(v.site);
  const sizeOrTisDone = sz !== null || /intracapsular/i.test(explicitEntity) || v.noPrimary === true;
  const gate1Settled = Boolean(siteLabel) && sizeOrTisDone && Boolean(str(v.morphArch) || explicitEntity);

  const extShort = v.extension === S.EXT.t4b ? 'pT4b skull base/carotid'
    : (v.extension === S.EXT.t4a ? 'pT4a facial nerve/skin/bone'
      : (v.extension === S.EXT.t3 ? 'pT3 gross soft tissue ext'
        : (v.extension === S.EXT.cannot ? 'Extension indeterminate' : 'Intraperenchymal')));

  const gate1SummaryBits = [
    siteLabel ? `${siteLabel}${v.laterality && v.laterality !== 'Not specified' ? ` (${v.laterality.toLowerCase()})` : ''}` : 'Site pending',
    sz !== null ? `Size ${sz} mm (${st.T})` : (/intracapsular/i.test(explicitEntity) ? 'Intracapsular (pTis)' : 'Size (mm) pending'),
    extShort,
    str(v.morphArch) ? `Pattern: ${v.morphArch}` : (effectiveArch ? `Auto pattern: ${effectiveArch}` : 'Select pattern'),
  ];

  const gate1 = {
    id: 'site_arch',
    title: 'Gate 1 \u00b7 Gland Site, Size, Extension & Architectural Pattern',
    state: gate1Settled ? 'settled' : 'next',
    summary: `${gate1SummaryBits.join(' \u00b7 ')}.`,
    rule: 'AJCC 9th Major Salivary pT: intracapsular Ca ex PA = pTis; <=20 mm = pT1; >20\u201340 mm = pT2; >40 mm or gross extraparenchymal soft tissue extension = pT3; skin, mandible/bone, ear canal or facial/named nerve invasion = pT4a; skull base, pterygoid plates or carotid encasement = pT4b. Minor oral/palate salivary carcinomas are staged by anatomical mucosal site clinically.',
    quickField: 'morphArch',
    jumpField: 'sizeMm',
    quickPills: [
      makeFieldPill(v, 'extension', S.EXT.t3, S.EXT.none, 'Gross soft tissue ext (pT3)', 'Toggle gross extraparenchymal soft tissue extension (upstages to pT3)'),
      makeFieldPill(v, 'extension', S.EXT.t4a, S.EXT.none, 'Facial nerve / skin / bone (pT4a)', 'Toggle invasion of facial/named nerve, skin, mandible or ear canal (upstages directly to pT4a)'),
      makeFieldPill(v, 'site', 'Submandibular gland', 'Parotid gland, superficial lobe', 'Submandibular gland', 'Toggle tumour site to Submandibular gland'),
    ],
    atlasTarget: caAtlasTargetFor(effectiveArch, activeEntity),
    source: SRC.qmh,
  };

  // ---------- Gate 2 (`ihc_fusion`): Pattern-Tailored QMH IHC, Mucin & Gene Fusions ----------
  const g2 = buildCaGate2Config(v, effectiveArch, ihc);
  const gate2 = {
    id: 'ihc_fusion',
    title: 'Gate 2 \u00b7 QMH Lineage IHC, p63/p40 Coordinate & Fusion Gate',
    state: g2.settled ? 'settled' : 'next',
    summary: g2.summary,
    rule: g2.rule,
    quickPills: g2.quickPills,
    jumpField: g2.jumpField,
    atlasTarget: caAtlasTargetFor(effectiveArch, activeEntity),
    source: SRC.who5,
  };

  // ---------- Gate 3 (`ca_ex_pa_pni`): Ca ex PA Capsular Invasion Extent & Neurotropism ----------
  let gate3Settled = false;
  let gate3Summary = '';
  if (isCaExPa) {
    if (/intracapsular/i.test(explicitEntity)) {
      gate3Settled = invMm === null || invMm === 0;
      gate3Summary = invMm !== null && invMm > 0
        ? `\u26a0 Contradiction: Intracapsular Ca ex PA (pTis) selected, but ${invMm} mm capsular breach is recorded!`
        : `Intracapsular (non-invasive) Ca ex PA -> AJCC 9th pTis (Stage 0 when pN0). PNI: ${v.pni || 'Not recorded'}.`;
    } else if (/minimally invasive/i.test(explicitEntity)) {
      gate3Settled = invMm !== null && invMm > 0 && invMm <= 6;
      gate3Summary = invMm === null
        ? 'Minimally invasive Ca ex PA selected — measure and record extent of invasion beyond PA capsule in mm (WHO 5e <= 4\u20136 mm).'
        : (invMm > 6
          ? `\u26a0 Invasion ${invMm} mm beyond PA capsule exceeds WHO 5e minimally invasive threshold (<= 4\u20136 mm) — consider invasive Ca ex PA!`
          : `Minimally invasive Ca ex PA (${invMm} mm beyond PA capsule). PNI: ${v.pni || 'Not identified'}.`);
    } else {
      gate3Settled = invMm !== null;
      gate3Summary = invMm !== null
        ? `Invasive Ca ex PA (${invMm} mm beyond PA capsule). PNI: ${v.pni || 'Not identified'} \u00b7 LVI: ${v.lvi || 'Not identified'}.`
        : `Carcinoma ex PA branch active — measure maximum capsular breach (mm) to classify Intracapsular (pTis) vs Minimally invasive (<= 4\u20136 mm) vs Invasive (> 6 mm).`;
    }
  } else {
    const neurotropic = /^Adenoid cystic|^Polymorphous|Salivary duct/i.test(activeEntity);
    gate3Settled = (v.pni === 'Present' || v.pni === 'Not identified') && (sz !== null || ihc.panel.length > 0);
    gate3Summary = `Perineural invasion: ${v.pni || 'Not yet recorded'} \u00b7 Lymphovascular invasion: ${v.lvi || 'Not yet recorded'}${neurotropic ? ` (${activeEntity} is highly neurotropic — inspect named/facial nerve margins carefully)` : ''}.`;
  }

  const gate3 = {
    id: 'ca_ex_pa_pni',
    title: 'Gate 3 \u00b7 PA Capsular Invasion Extent & Neurotropism (PNI)',
    state: gate3Settled ? 'settled' : 'next',
    summary: gate3Summary,
    rule: 'WHO 5e Ca ex PA: Intracapsular (non-invasive, intact fibrous PA capsule) stages as pTis; measure maximum millimetre breach beyond the PA capsule to separate Minimally invasive (<= 4\u20136 mm, favourable prognosis when low-grade/myoepithelial) from Invasive (> 6 mm). PNI requires tumour within the perineural sheath or >=33% circumferential nerve wrap; facial/named nerve invasion = pT4a.',
    quickField: isCaExPa ? 'caExPaInvasionMm' : 'pni',
    alwaysShowQuickField: isCaExPa,
    jumpField: isCaExPa ? 'caExPaInvasionMm' : 'pni',
    quickPills: [
      makeFieldPill(v, 'pni', 'Present', 'Not identified', 'PNI: Present', 'Toggle perineural invasion Present'),
      makeFieldPill(v, 'lvi', 'Present', 'Not identified', 'LVI: Present', 'Toggle lymphovascular invasion Present'),
      {
        id: 'caexpa_ptis',
        label: 'Ca ex PA: Intracapsular (pTis)',
        title: 'Set histologic type to Intracapsular (non-invasive) Ca ex PA (AJCC 9th pTis)',
        active: explicitEntity === 'Carcinoma ex pleomorphic adenoma, intracapsular (non-invasive)',
        patch: { histType: 'Carcinoma ex pleomorphic adenoma, intracapsular (non-invasive)', caExPaInvasionMm: '' },
        getPatch: () => ({ histType: 'Carcinoma ex pleomorphic adenoma, intracapsular (non-invasive)', caExPaInvasionMm: '' }),
        toast: 'Ca ex PA: Intracapsular (pTis)',
      },
      makeFieldPill(v, 'histType', 'Carcinoma ex pleomorphic adenoma, minimally invasive', 'Mucoepidermoid carcinoma', 'Ca ex PA: Minimally invasive', 'Set histologic type to Minimally invasive Ca ex PA (<= 4-6 mm)'),
      makeFieldPill(v, 'histType', 'Carcinoma ex pleomorphic adenoma, invasive', 'Mucoepidermoid carcinoma', 'Ca ex PA: Invasive', 'Set histologic type to Widely invasive Ca ex PA (> 6 mm)'),
    ],
    atlasTarget: isCaExPa
      ? { fieldId: 'histType', groupHeading: 'Carcinoma ex pleomorphic adenoma (Ca ex PA)' }
      : { fieldId: 'pni', groupHeading: 'Perineural tracking & targetoid neurotropism' },
    source: SRC.who5,
  };

  // ---------- Gate 4 (`ajcc9_staging`): Histologic Grade & Live AJCC 9th Salivary Staging ----------
  const intrinsicHigh = ['Salivary duct carcinoma', 'Adenoid cystic carcinoma, solid pattern', 'Carcinosarcoma', 'Neuroendocrine carcinoma (small cell / large cell)'].includes(explicitEntity);
  const gradeConflict = intrinsicHigh && v.grade === 'Low grade';
  const gradeDone = Boolean(str(v.grade)) && !gradeConflict;
  const tnmDone = st.T !== 'TX';
  const gate4Settled = gradeDone && tnmDone;

  const stageRefText = st.stage
    ? ` \u00b7 AJCC 9th Stage ${st.stage} (Checks ref${st.M === 'M-' ? ', assuming cM0' : ''})`
    : (st.N === 'NX' && st.T !== 'TX' ? ' (record intraparotid/neck nodes examined for pN0\u2013pN2 & Stage group)' : '');

  const gate4Summary = [
    v.grade ? `Grade: ${v.grade}${gradeConflict ? ' (\u26a0 intrinsic high-grade subtype!)' : ''}` : 'Grade pending',
    `${st.tnm}${stageRefText}`,
  ].join(' \u2014 ');

  const gate4 = {
    id: 'ajcc9_staging',
    title: 'Gate 4 \u00b7 Histologic Grade & Live AJCC 9th Salivary Staging',
    state: gate4Settled ? 'settled' : 'next',
    summary: `${gate4Summary}.`,
    rule: 'AJCC 9th Salivary Gland pN simplified rule: pN0 = 0 nodes; pN1 = 1\u20133 regional (intraparotid + neck) nodes WITHOUT extranodal extension (ENE\u2212); pN2 = >3 involved nodes OR ANY node with pathological ENE+ (minor <=2 mm or major >2 mm). Stage group (0, I, II, III, IVA, IVB, IVC) is surfaced in Checks only — never printed in released prose.',
    quickField: 'grade',
    alwaysShowQuickField: gradeConflict || !str(v.grade),
    jumpField: 'nodesExamined',
    quickPills: [
      makeFieldPill(v, 'grade', 'Low grade', 'GX: Cannot be assessed', 'Low grade', 'Set histologic grade to Low grade'),
      makeFieldPill(v, 'grade', 'Intermediate grade', 'Low grade', 'Intermediate grade', 'Set histologic grade to Intermediate grade'),
      makeFieldPill(v, 'grade', 'High grade', 'Low grade', 'High grade', 'Set histologic grade to High grade'),
      makeFieldPill(v, 'grade', 'High-grade transformation present', 'Low grade', 'High-grade transformation', 'Record abrupt high-grade transformation ("dedifferentiation")'),
      makeFieldPill(v, 'ene', 'Present, minor (<= 2 mm)', 'Not identified', 'ENE minor (pN2)', 'Record minor ENE <=2 mm (upstages AJCC 9th pN directly to pN2)'),
      makeFieldPill(v, 'ene', 'Present, major (> 2 mm)', 'Not identified', 'ENE major (pN2)', 'Record major ENE >2 mm (upstages AJCC 9th pN directly to pN2)'),
    ],
    atlasTarget: /High/i.test(v.grade || '') || intrinsicHigh
      ? { fieldId: 'grade', groupHeading: 'High-grade disease & high-grade transformation' }
      : { fieldId: 'grade', groupHeading: 'Low- to intermediate-grade morphology' },
    source: SRC.ajcc9,
  };

  const funnelSteps = [gate1, gate2, gate3, gate4];

  // ---------- Recommendations & Footer Summary ----------
  const { recommendedIhc, recommendedSpecial, recommendedMol } = computeCaRecommendations(v, effectiveArch, ihc);
  const nextBits = [];
  if (recommendedIhc.length) {
    nextBits.push(`QMH IHC: ${recommendedIhc.slice(0, 6).join(', ')}${recommendedIhc.length > 6 ? '\u2026' : ''}`);
  }
  if (recommendedSpecial.length) nextBits.push(`Special: ${recommendedSpecial.join(', ')}`);
  if (recommendedMol.length) nextBits.push(`Molecular: ${recommendedMol.join(', ')}`);
  if (!nextBits.length) {
    if (!sizeOrTisDone) nextBits.push('Record greatest tumour dimension (mm) for AJCC 9th pT');
    else if (isCaExPa && !/intracapsular/i.test(explicitEntity) && invMm === null) nextBits.push('Record capsular breach distance (mm) for Ca ex PA');
    else if (gradeConflict) nextBits.push(`Update grade to High grade for ${explicitEntity}`);
  }
  const nextTest = nextBits.join(' \u00b7 ');

  const mismatchSuggestion = suggestedEntity && explicitEntity && suggestedEntity !== explicitEntity
    ? ` (findings favour ${suggestedEntity})`
    : '';

  const headlineParts = [];
  if (explicitEntity) headlineParts.push(`${explicitEntity}${mismatchSuggestion}`);
  else if (suggestedEntity) headlineParts.push(`Favours ${suggestedEntity}`);
  else if (effectiveArch) headlineParts.push(effectiveArch);

  if (str(v.grade) && v.grade !== 'Not applicable') headlineParts.push(v.grade);
  if (st.T !== 'TX') {
    headlineParts.push(st.stage ? `${st.tnm} (Stage ${st.stage} ref)` : st.tnm);
  }

  const derivationBasis = `WHO 5e lineage, neurotropism & AJCC 9th (${st.tnm}${st.stage ? `, Stage ${st.stage} ref` : ''}) gates recorded`;

  return {
    effectiveArch,
    explicitEntity,
    suggestedEntity,
    effectiveEntity: explicitEntity || suggestedEntity,
    matchedMatrixGroup,
    ihc,
    tnm: st,
    stageGroup: st.stage || null,
    isCaExPa,
    gradeConflict,
    funnelSteps,
    discriminatorCards: buildSalivaryCaMatrixCards(matchedMatrixGroup, v, ihc),
    recommendedIhc,
    recommendedSpecial,
    recommendedMol,
    headline: headlineParts.length ? headlineParts.join(' \u00b7 ') : 'Awaiting salivary pattern, lineage IHC & AJCC 9th gates',
    nextTest,
    derivationBasis,
  };
}

/**
 * Build the normalised `view` model consumed by `src/algodrawer.js` (`renderAlgoDrawer`)
 * for `salivary_carcinoma`.
 */
export function buildSalivaryCarcinomaAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveSalivaryCarcinoma(v);

  const contextPills = [];
  if (v.site) {
    const shortSite = /parotid/i.test(v.site) ? 'Parotid'
      : (/submandibular/i.test(v.site) ? 'Submandibular'
        : (/sublingual/i.test(v.site) ? 'Sublingual' : (str(v.siteOther) || 'Minor gland')));
    contextPills.push(shortSite);
  }
  if (num(v.sizeMm) !== null) contextPills.push(`${num(v.sizeMm)} mm`);
  if (d.tnm?.T && d.tnm.T !== 'TX') contextPills.push(d.tnm.tnm);
  if (d.stageGroup) contextPills.push(`Stage ${d.stageGroup} (ref)`);

  const groupIds = SALIVARY_CA_MATRIX_GROUPS.map((g) => g.id);
  const requestedGroup = drawerState.matrixGroup || drawerState.matrixFamily || '';
  const activeMatrixGroup = groupIds.includes(requestedGroup) ? requestedGroup : d.matchedMatrixGroup;

  const matrixCards = activeMatrixGroup === d.matchedMatrixGroup
    ? d.discriminatorCards
    : buildSalivaryCaMatrixCards(activeMatrixGroup, v, d.ihc);

  const hasOverride = Boolean(str(v.tnmOverride));

  const patchOnHold = {};
  if (d.recommendedMol.length && (!v.fusionSalivary || v.fusionSalivary === 'Not performed')) {
    patchOnHold.fusionSalivary = 'Pending';
  }

  const stripPills = [];
  if (v.grade && v.grade !== 'Not applicable') {
    stripPills.push({ text: v.grade, cls: 'cns-grade-pill' });
  }
  if (d.tnm?.T && d.tnm.T !== 'TX') {
    stripPills.push({ text: d.tnm.tnm, cls: 'cns-comp-pill' });
  }

  return {
    rawDerivation: d,
    badge: 'WHO 5e / AJCC 9th Salivary Ca',
    title: d.explicitEntity || d.effectiveArch || 'Salivary carcinoma diagnostic funnel',
    contextPills,
    stripAriaLabel: 'WHO 5e salivary gland carcinoma algorithmic summary',
    stripTitle: d.explicitEntity || d.suggestedEntity || d.effectiveArch || 'Salivary gland carcinoma',
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: SALIVARY_CA_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.title,
      matched: grp.id === d.matchedMatrixGroup,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'WHO 5e / AJCC 9th Salivary Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride,
      overrideBadge: 'pTNM override',
      clearLabel: 'Auto-derive',
      clearTitle: 'Clear manual pTNM override back to AJCC 9th derived stage',
      clearPatch: {
        tnmOverride: '',
        tnmOverrideReason: '',
      },
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: `Put part on Hold and queue recommended QMH IHC (${d.recommendedIhc.join(', ') || 'none'}), special stains (${d.recommendedSpecial.join(', ') || 'none'}) & fusion studies (${d.recommendedMol.join(', ') || 'none'})`,
        recommendedIhc: d.recommendedIhc,
        recommendedSpecial: d.recommendedSpecial,
        recommendedMol: d.recommendedMol,
        patchOnHold,
      },
    },
  };
}

/**
 * Render the Layout-B Slide-over Algorithm Drawer for `salivary_carcinoma`.
 */
export function renderSalivaryCarcinomaAlgoDrawer(container, ctx = {}) {
  const view = ctx.view || buildSalivaryCarcinomaAlgoView(ctx.part?.values || {}, ctx.drawerState || {});
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ctx.onChooseMatrixEntity || ((card) => {
      if (card?.choosePatch && ctx.onApplyPatch) ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
      else if (card?.entity && ctx.onSetField) ctx.onSetField('histType', card.entity);
    }),
    onQueueHold: (hold, rawD) => {
      if (ctx.onQueueHold) ctx.onQueueHold(hold, rawD);
      else if (ctx.onQueueHoldAndPrelim) ctx.onQueueHoldAndPrelim(rawD);
    },
  });
}

// ============================================================================
// PART B: `salivary_benign` 3-Gate Funnel, 3-Group Matrix (11 entities) & Handoff
// ============================================================================

const BENIGN_MALIGNANT = 'Malignant - see comment';
const BENIGN_PA = 'Pleomorphic adenoma';
const BENIGN_KUTTNER = 'Küttner tumour (chronic sclerosing sialadenitis)';
const PA_ATYPIA_OPT = 'Focal cytological atypia (no definite malignancy)';

function matchSalivaryBenignGroupId(v = {}) {
  const lesion = str(v.lesion);
  if (['Pleomorphic adenoma', 'Basal cell adenoma', 'Myoepithelioma'].includes(lesion)) {
    return 'benign_epithelial_myoep';
  }
  if (['Warthin tumour', 'Oncocytoma', 'Lymphoepithelial cyst', 'Intraparotid lymph node, reactive'].includes(lesion)) {
    return 'oncocytic_cystic_lymphoid';
  }
  if (['Chronic sialadenitis', BENIGN_KUTTNER, 'Mucocoele / ranula', BENIGN_MALIGNANT].includes(lesion)) {
    return 'inflammatory_mucocoele_malignant';
  }
  if (v.noduleDescription === 'Cystic with brown fluid') return 'oncocytic_cystic_lymphoid';
  if (v.noduleDescription === 'No discrete nodule' || v.igg4 || v.stone || v.sialolithiasis) {
    return 'inflammatory_mucocoele_malignant';
  }
  return 'benign_epithelial_myoep';
}

function benignAtlasTargetFor(lesion) {
  switch (str(lesion)) {
    case 'Warthin tumour':
    case 'Lymphoepithelial cyst':
      return { fieldId: 'lesion', groupHeading: 'Warthin tumour (papillary cystadenoma lymphomatosum)' };
    case 'Basal cell adenoma':
    case 'Myoepithelioma':
      return { fieldId: 'lesion', groupHeading: 'Basal cell adenoma' };
    case 'Oncocytoma':
      return { fieldId: 'lesion', groupHeading: 'Oncocytoma' };
    case 'Chronic sialadenitis':
    case BENIGN_KUTTNER:
    case 'Intraparotid lymph node, reactive':
      return { fieldId: 'lesion', groupHeading: 'Chronic sialadenitis & sialolithiasis' };
    case 'Mucocoele / ranula':
      return { fieldId: 'lesion', groupHeading: 'Mucocoele / mucous retention cyst' };
    default:
      return { fieldId: 'lesion', groupHeading: 'Pleomorphic adenoma' };
  }
}

/** Build the 3-group Discriminator Matrix cards (all 11 `salivary_benign` schema options). */
export function buildSalivaryBenignMatrixCards(groupId, v = {}) {
  const gland = str(v.gland);
  const nod = str(v.noduleDescription);
  const lesion = str(v.lesion);
  const paFeats = arr(v.paFeatures);
  const isMinor = /^Minor salivary gland/i.test(gland);
  const isParotid = gland === 'Parotid';
  const isSubmand = gland === 'Submandibular gland';
  const hasCapsularBreach = v.microCapsule === 'Breached' || v.grossCapsule === 'Breached';
  const isMal = lesion === BENIGN_MALIGNANT;

  const ALL = {
    benign_epithelial_myoep: [
      {
        entity: 'Pleomorphic adenoma',
        gradeLabel: 'Benign triphasic (PLAG1/HMGA2) \u00b7 Track capsule breach & satellites',
        atlasTarget: { fieldId: 'lesion', groupHeading: 'Pleomorphic adenoma' },
        criteria: [
          {
            label: 'Glistening circumscribed nodule',
            state: nod === 'No discrete nodule' ? -1 : (nod === 'Well-circumscribed, glistening' ? 1 : 0),
          },
          {
            label: 'Triphasic ducts + myoepithelial cords + chondromyxoid/hyalinised stroma',
            state: lesion === BENIGN_PA || v.stroma === 'Chondromyxoid' || v.stroma === 'Hyalinised' ? 1 : 0,
          },
          {
            label: 'No destructive invasion, PNI or comedonecrosis',
            state: isMal ? -1 : (lesion === BENIGN_PA && !paFeats.includes(PA_ATYPIA_OPT) ? 1 : 0),
          },
        ],
      },
      {
        entity: 'Basal cell adenoma',
        gradeLabel: 'Encapsulated monomorphic basaloid \u00b7 Palisading + basement membrane (CTNNB1)',
        atlasTarget: { fieldId: 'lesion', groupHeading: 'Basal cell adenoma' },
        criteria: [
          {
            label: 'Sharply encapsulated solid/trabecular/tubular/membranous nodule',
            state: nod === 'No discrete nodule' ? -1 : (!hasCapsularBreach && nod ? 1 : 0),
          },
          {
            label: 'Peripheral nuclear palisading; lacks chondromyxoid PA stroma',
            state: lesion === 'Basal cell adenoma' ? 1 : (paFeats.includes('Chondromyxoid stroma predominant') ? -1 : 0),
          },
          {
            label: 'Zero capsular/parenchymal invasion or PNI (excludes BCAC & AdCC)',
            state: isMal || v.malPni === 'Present' ? -1 : (!hasCapsularBreach ? 1 : 0),
          },
        ],
      },
      {
        entity: 'Myoepithelioma',
        gradeLabel: 'Encapsulated pure myoepithelial (spindle / plasmacytoid / clear; <5% ducts)',
        atlasTarget: { fieldId: 'lesion', groupHeading: 'Basal cell adenoma' },
        criteria: [
          {
            label: 'Well-circumscribed firm tan parotid or palate nodule',
            state: nod === 'No discrete nodule' ? -1 : (nod === 'Firm, tan' || isMinor || isParotid ? 1 : 0),
          },
          {
            label: 'Spindle/plasmacytoid sheets lacking ducts & chondromyxoid matrix',
            state: lesion === 'Myoepithelioma' ? 1 : (paFeats.includes('Chondromyxoid stroma predominant') ? -1 : 0),
          },
          {
            label: 'Bland nuclei, inconspicuous mitoses & intact periphery (excludes myoep Ca)',
            state: isMal ? -1 : (!hasCapsularBreach ? 1 : 0),
          },
        ],
      },
    ],
    oncocytic_cystic_lymphoid: [
      {
        entity: 'Warthin tumour',
        gradeLabel: 'Bilayered oncocytic papillary cystadenoma lymphomatosum \u00b7 Parotid tail',
        atlasTarget: { fieldId: 'lesion', groupHeading: 'Warthin tumour (papillary cystadenoma lymphomatosum)' },
        criteria: [
          {
            label: 'Parotid site (often cystic with brown fluid)',
            state: isMinor ? -1 : (nod === 'Cystic with brown fluid' || isParotid ? 1 : 0),
          },
          {
            label: 'Double layer of tall luminal + basal oncocytes over lymphoid germinal centres',
            state: lesion === 'Warthin tumour' ? 1 : 0,
          },
          {
            label: 'Lacks infiltrative mucocytes/intermediate nests (excludes Warthin-like MEC)',
            state: isMal ? -1 : (lesion === 'Warthin tumour' ? 1 : 0),
          },
        ],
      },
      {
        entity: 'Oncocytoma',
        gradeLabel: 'Encapsulated solid/trabecular polyhedral mitochondria-rich oncocytes',
        atlasTarget: { fieldId: 'lesion', groupHeading: 'Oncocytoma' },
        criteria: [
          {
            label: 'Circumscribed firm tan parotid/submandibular nodule',
            state: nod === 'No discrete nodule' || nod === 'Cystic with brown fluid' ? -1 : (nod === 'Firm, tan' || isParotid ? 1 : 0),
          },
          {
            label: 'Solid sheets of bright eosinophilic granular oncocytes (no lymphoid stroma)',
            state: lesion === 'Oncocytoma' ? 1 : 0,
          },
          {
            label: 'Thin fibrous capsule, no mucocytes or invasion (excludes oncocytic MEC / hyperplasia)',
            state: isMal ? -1 : (!hasCapsularBreach ? 1 : 0),
          },
        ],
      },
      {
        entity: 'Lymphoepithelial cyst',
        gradeLabel: 'Squamous/cuboidal-lined benign cyst in reactive lymphoid stroma',
        atlasTarget: { fieldId: 'lesion', groupHeading: 'Warthin tumour (papillary cystadenoma lymphomatosum)' },
        criteria: [
          {
            label: 'Parotid cystic lesion',
            state: isParotid || nod === 'Cystic with brown fluid' ? 1 : (nod === 'No discrete nodule' ? -1 : 0),
          },
          {
            label: 'Bland squamous/cuboidal lining + lymphoid follicles (no oncocytic bilayer)',
            state: lesion === 'Lymphoepithelial cyst' ? 1 : 0,
          },
          {
            label: 'No syncytial atypia or mucocytes (excludes LEC / cystic MEC)',
            state: isMal ? -1 : 1,
          },
        ],
      },
      {
        entity: 'Intraparotid lymph node, reactive',
        gradeLabel: 'Preserved nodal architecture, follicular hyperplasia & open sinuses',
        atlasTarget: { fieldId: 'lesion', groupHeading: 'Chronic sialadenitis & sialolithiasis' },
        criteria: [
          {
            label: 'Parotid specimen',
            state: isParotid ? 1 : (isMinor ? -1 : 0),
          },
          {
            label: 'Preserved lymph node capsule, reactive follicles & open subcapsular sinuses',
            state: lesion === 'Intraparotid lymph node, reactive' ? 1 : 0,
          },
          {
            label: 'No metastatic epithelial nests in sinuses',
            state: isMal || (v.lymphNodes && num(v.nodePositive) > 0) ? -1 : 1,
          },
        ],
      },
    ],
    inflammatory_mucocoele_malignant: [
      {
        entity: 'Chronic sialadenitis',
        gradeLabel: 'Preserved lobular architecture \u00b7 Acinar atrophy, periductal fibrosis +/- calculus',
        atlasTarget: { fieldId: 'lesion', groupHeading: 'Chronic sialadenitis & sialolithiasis' },
        criteria: [
          {
            label: 'No discrete neoplasm / fibrotic or atrophic gland +/- duct calculus',
            state: nod === 'No discrete nodule' || v.stone || v.sialolithiasis || v.grossBackground !== 'Unremarkable' ? 1 : 0,
          },
          {
            label: 'Lobular acinar atrophy & periductal lymphoplasmacytic inflammation',
            state: lesion === 'Chronic sialadenitis' ? 1 : 0,
          },
          {
            label: 'No infiltrative carcinoma',
            state: isMal ? -1 : 1,
          },
        ],
      },
      {
        entity: BENIGN_KUTTNER,
        gradeLabel: 'Submandibular firm mass \u00b7 Screen storiform fibrosis & phlebitis for IgG4-RD',
        atlasTarget: { fieldId: 'lesion', groupHeading: 'Chronic sialadenitis & sialolithiasis' },
        criteria: [
          {
            label: 'Submandibular predilection & firm fibrotic parenchyma',
            state: isSubmand || v.grossBackground === 'Firm, fibrotic' ? 1 : 0,
          },
          {
            label: 'Heavy lymphoplasmacytic follicles + dense interlobular sclerosis',
            state: lesion === BENIGN_KUTTNER ? 1 : 0,
          },
          {
            label: 'IgG4-RD triad assessed (storiform fibrosis + obliterative phlebitis -> IgG4/IgG IHC)',
            state: v.igg4 ? 1 : 0,
          },
        ],
      },
      {
        entity: 'Mucocoele / ranula',
        gradeLabel: 'Minor lip/oral gland \u00b7 Extravasated mucin pseudocyst + foamy muciphages',
        atlasTarget: { fieldId: 'lesion', groupHeading: 'Mucocoele / mucous retention cyst' },
        criteria: [
          {
            label: 'Minor salivary gland (lip / palate / oral floor)',
            state: isMinor ? 1 : 0,
          },
          {
            label: 'Granulation-walled mucin pool + CD68+ foamy muciphages (no epithelial nests)',
            state: lesion === 'Mucocoele / ranula' ? 1 : 0,
          },
          {
            label: 'Low-grade cystic MEC & signet-ring mucinous Ca excluded',
            state: isMal ? -1 : (lesion === 'Mucocoele / ranula' ? 1 : 0),
          },
        ],
      },
      {
        entity: BENIGN_MALIGNANT,
        gradeLabel: 'Triggers Upgrade to Salivary Ca synoptic (WHO 5e + AJCC 9th staging)',
        atlasTarget: { fieldId: 'lesion', groupHeading: 'Pleomorphic adenoma' },
        criteria: [
          {
            label: 'Destructive parenchymal invasion, PNI, LVI or comedonecrosis',
            state: isMal || v.malPni === 'Present' || v.malLvi === 'Present' ? 1 : 0,
          },
          {
            label: 'WHO 5e malignant subtype identified (MEC, AdCC, Acinic, Secretory, SDC, Ca ex PA)',
            state: isMal && v.salivaryMalSubtype && v.salivaryMalSubtype !== 'Not specified' ? 1 : 0,
          },
          {
            label: 'Ready for 1-click Upgrade to Salivary Ca synoptic',
            state: isMal ? 1 : 0,
          },
        ],
      },
    ],
  };

  const list = ALL[groupId] || ALL.benign_epithelial_myoep;
  return list.map((card) => ({
    ...card,
    isSelected: lesion === card.entity,
    chooseLabel: card.entity === BENIGN_MALIGNANT ? 'Flag Malignant \u2192' : 'Choose entity',
    choosePatch: { lesion: card.entity },
  }));
}

/**
 * Pure derivation of the 3 Funnel Gates, 3-group Discriminator Matrix (11 entities),
 * live `handoff` to `salivary_carcinoma`, and Queue Hold recommendations for `salivary_benign`.
 */
export function deriveSalivaryBenign(values = {}) {
  const v = values || {};
  const lesion = str(v.lesion);
  const gland = str(v.gland);
  const nod = str(v.noduleDescription);
  const paFeats = arr(v.paFeatures);
  const isMal = lesion === BENIGN_MALIGNANT;
  const isPa = lesion === BENIGN_PA;
  const isInflam = lesion === 'Chronic sialadenitis' || lesion === BENIGN_KUTTNER;
  const matchedMatrixGroup = matchSalivaryBenignGroupId(v);

  const paRecurrenceRisk = isPa && Boolean(
    v.satellites
    || v.microCapsule === 'Breached'
    || v.grossCapsule === 'Breached'
    || v.grossCapsule === 'Satellite nodule'
    || v.margin === 'Capsule breached at margin'
    || v.margin === 'Tumour reaches inked margin'
  );

  const handoff = isMal
    ? {
      to: 'salivary_carcinoma',
      label: 'Salivary gland carcinoma synoptic',
      heading: v.salivaryMalSubtype && v.salivaryMalSubtype !== 'Not specified'
        ? v.salivaryMalSubtype
        : (str(v.whoType) || 'Malignant salivary gland neoplasm'),
      reason: 'Malignant salivary gland neoplasm flagged: switch this part to the Salivary gland carcinoma synoptic template (salivary_carcinoma) to carry over gland site, procedure, tumour size (cm -> mm), margins, nodes and WHO 5th edition subtype for full grading and AJCC 9th pTNM staging.',
    }
    : null;

  // ---------- Gate 1 (`capsule_nodule`): Gland, Nodule Character & Capsule Integrity ----------
  const gate1Settled = Boolean(gland) && (nod === 'No discrete nodule' || (Boolean(str(v.noduleSize)) && Boolean(str(v.grossCapsule))));
  const capSummary = nod === 'No discrete nodule'
    ? 'No discrete nodule (diffuse glandular process)'
    : `Nodule: ${nod || 'unspecified'}${str(v.noduleSize) ? ` (${v.noduleSize} cm)` : ' (size pending)'} \u00b7 Gross capsule: ${v.grossCapsule || 'Intact'}${isPa ? ` \u00b7 Micro capsule: ${v.microCapsule || 'Intact'}${v.satellites ? ' + satellites' : ''}` : ''}`;

  const gate1 = {
    id: 'capsule_nodule',
    title: 'Gate 1 \u00b7 Gland Site, Nodule Character & Capsule Integrity',
    state: gate1Settled ? 'settled' : 'next',
    summary: `${gland || 'Gland pending'}${v.laterality && v.laterality !== 'Not stated' ? ` (${v.laterality.toLowerCase()})` : ''} \u2014 ${capSummary}.${paRecurrenceRisk ? ' [\u26a0 PA recurrence risk active -> auto-ticks re-excision comment]' : ''}`,
    rule: 'Pleomorphic adenoma capsule rule: pseudopodia, capsular breach, satellite nodules or tumour at inked margin increase local recurrence risk (auto-triggers house recurrence advice snippet). Minor lip lesions favour mucocoele/canalicular adenoma; minor palate masses carry a ~50% rate of malignancy (screen carefully for MEC, AdCC & polymorphous adenocarcinoma!).',
    quickField: 'gland',
    jumpField: isPa ? 'microCapsule' : 'noduleSize',
    quickPills: [
      {
        id: 'ben_cap_intact',
        label: 'Capsule intact',
        title: 'Record intact gross and microscopic capsule without satellite nodules',
        active: v.grossCapsule === 'Intact' && v.microCapsule === 'Intact' && !v.satellites,
        patch: { grossCapsule: 'Intact', microCapsule: 'Intact', satellites: false },
        getPatch: () => ({ grossCapsule: 'Intact', microCapsule: 'Intact', satellites: false }),
        toast: 'Capsule: Intact',
      },
      makeFieldPill(v, 'microCapsule', 'Breached', 'Intact', 'Micro capsule breached', 'Record microscopic capsular breach in pleomorphic adenoma (flags recurrence risk)'),
      {
        id: 'ben_satellites',
        label: 'Satellite nodules +',
        title: 'Toggle adjacent satellite nodules in pleomorphic adenoma',
        active: Boolean(v.satellites),
        patch: { satellites: !v.satellites },
        getPatch: (curV) => ({ satellites: !curV?.satellites }),
        toast: v.satellites ? 'Cleared satellite nodules' : 'Satellite nodules: Present',
      },
      makeFieldPill(v, 'noduleDescription', 'Cystic with brown fluid', 'Well-circumscribed, glistening', 'Cystic brown fluid (Warthin)', 'Set gross nodule appearance to Cystic with brown fluid'),
      makeFieldPill(v, 'noduleDescription', 'No discrete nodule', 'Well-circumscribed, glistening', 'No discrete nodule', 'Set gross appearance to No discrete nodule (sialadenitis / sialolithiasis)'),
    ],
    atlasTarget: benignAtlasTargetFor(lesion),
    source: SRC.who5,
  };

  // ---------- Gate 2 (`benign_discriminator`): Benign Neoplasm vs Inflammatory / IgG4-RD ----------
  const gate2Settled = Boolean(lesion) && !isMal;
  let gate2Summary = '';
  if (isMal) {
    gate2Summary = `Malignant pathway active (${v.salivaryMalSubtype && v.salivaryMalSubtype !== 'Not specified' ? v.salivaryMalSubtype : (str(v.whoType) || 'subtype pending')}) — use Upgrade to Salivary Ca above.`;
  } else if (isInflam) {
    gate2Summary = `${lesion}${v.sialolithiasis ? ' + sialolithiasis' : ''}${v.igg4 ? ' + IgG4-related pattern (recommends QMH IgG4 & IgG IHC + serum IgG4)' : ''}.`;
  } else if (lesion) {
    gate2Summary = `Active benign entity: ${lesion}${isPa ? ` (${v.stroma || 'Chondromyxoid'} stroma)` : ''} \u00b7 Margin: ${v.margin || 'Completely excised'}.`;
  } else {
    gate2Summary = 'Select benign salivary tumour, cyst, or sialadenitis pattern.';
  }

  const gate2 = {
    id: 'benign_discriminator',
    title: 'Gate 2 \u00b7 Benign Tumour vs Inflammatory / IgG4-RD Discriminator',
    state: gate2Settled ? 'settled' : 'next',
    summary: gate2Summary,
    rule: 'Key discriminators: PA = triphasic ducts + myoepithelial cells + chondromyxoid/hyalinised matrix; Basal cell adenoma = encapsulated palisading basaloid trabeculae without chondromyxoid matrix or invasion; Warthin = bilayered tall+cuboidal oncocytes + lymphoid germinal centres (distinguish infarcted/squamous metaplasia from MEC); Oncocytoma = solid mitochondria-rich sheets without lymphoid stroma; Küttner = sclerosing submandibular mass (tick IgG4-RD when storiform fibrosis & obliterative phlebitis are present); Mucocoele = unlined mucin + foamy CD68+ muciphages (exclude goblet-lined cystic MEC!).',
    quickField: 'lesion',
    jumpField: 'lesion',
    quickPills: [
      makeFieldPill(v, 'lesion', 'Pleomorphic adenoma', 'Pleomorphic adenoma', 'Pleomorphic adenoma', 'Select Pleomorphic adenoma'),
      {
        id: 'ben_warthin',
        label: 'Warthin tumour',
        title: 'Select Warthin tumour (papillary cystadenoma lymphomatosum)',
        active: lesion === 'Warthin tumour',
        patch: { lesion: 'Warthin tumour', noduleDescription: 'Cystic with brown fluid' },
        getPatch: () => ({ lesion: 'Warthin tumour', noduleDescription: 'Cystic with brown fluid' }),
        toast: 'Warthin tumour',
      },
      makeFieldPill(v, 'lesion', 'Basal cell adenoma', 'Pleomorphic adenoma', 'Basal cell adenoma', 'Select Basal cell adenoma'),
      makeFieldPill(v, 'lesion', 'Oncocytoma', 'Pleomorphic adenoma', 'Oncocytoma', 'Select Oncocytoma'),
      {
        id: 'ben_kuttner_igg4',
        label: 'Küttner + IgG4-RD',
        title: 'Select Küttner tumour with IgG4-related pattern (storiform fibrosis & obliterative phlebitis -> queues IgG4 + IgG IHC)',
        active: lesion === BENIGN_KUTTNER && Boolean(v.igg4),
        patch: { gland: 'Submandibular gland', lesion: BENIGN_KUTTNER, igg4: !(lesion === BENIGN_KUTTNER && v.igg4) },
        getPatch: (curV) => ({
          gland: 'Submandibular gland',
          lesion: BENIGN_KUTTNER,
          igg4: !(str(curV?.lesion) === BENIGN_KUTTNER && curV?.igg4),
        }),
        toast: 'Küttner tumour + IgG4-RD screen',
      },
      makeFieldPill(v, 'lesion', 'Mucocoele / ranula', 'Pleomorphic adenoma', 'Mucocoele', 'Select Mucocoele / ranula'),
    ],
    atlasTarget: benignAtlasTargetFor(lesion),
    source: SRC.who5,
  };

  // ---------- Gate 3 (`malignancy_screen`): Invasion, PNI, Comedonecrosis & Ca ex PA Screen ----------
  const hasFocalAtypia = isPa && paFeats.includes(PA_ATYPIA_OPT);
  const gate3Settled = Boolean(lesion) && (isMal
    ? (Boolean(v.salivaryMalSubtype && v.salivaryMalSubtype !== 'Not specified') || Boolean(str(v.whoType)))
    : !hasFocalAtypia);

  const gate3Summary = isMal
    ? `Malignancy flagged (${v.salivaryMalSubtype && v.salivaryMalSubtype !== 'Not specified' ? v.salivaryMalSubtype : (str(v.whoType) || 'select WHO 5e subtype below')}) \u00b7 PNI: ${v.malPni || 'Not stated'} \u00b7 LVI: ${v.malLvi || 'Not stated'} — click Switch this part to Salivary gland carcinoma synoptic above!`
    : (hasFocalAtypia
      ? 'Pleomorphic adenoma with focal cytological atypia recorded — submit entire capsule/hyalinised zone and consider AR / p53 / Ki-67 IHC to exclude intracapsular or minimally invasive Ca ex PA.'
      : 'No destructive capsular invasion, PNI, comedonecrosis or malignant mucocyte lining identified. Use a 1-click pill below if malignancy is found to trigger Upgrade to Salivary Ca \u2192.');

  const togglePaAtypia = (list) => (list.includes(PA_ATYPIA_OPT) ? list.filter((x) => x !== PA_ATYPIA_OPT) : [...list, PA_ATYPIA_OPT]);

  const gate3 = {
    id: 'malignancy_screen',
    title: 'Gate 3 \u00b7 Invasion, PNI, Comedonecrosis & Ca ex PA Screen',
    state: gate3Settled ? 'settled' : 'next',
    summary: gate3Summary,
    rule: 'Malignancy exclusion screen: (1) Hyalinised/recurrent PA -> check for abrupt pleomorphism, comedonecrosis, brisk mitoses or >6 mm capsular breach (Ca ex PA); (2) Encapsulated basaloid tumour -> submit entire capsule to exclude destructive invasion/PNI (BCAC / AdCC); (3) Cystic mucinous lesion -> exclude goblet-rich low-grade MEC before signing out mucocoele/Warthin.',
    quickField: isMal ? 'salivaryMalSubtype' : undefined,
    alwaysShowQuickField: isMal,
    jumpField: isMal ? 'salivaryMalSubtype' : 'lesion',
    quickPills: [
      {
        id: 'ben_pa_atypia',
        label: 'PA focal atypia (exclude Ca ex PA)',
        title: 'Toggle focal cytological atypia in pleomorphic adenoma (queues levels & AR/p53/Ki-67 screen)',
        active: hasFocalAtypia,
        patch: { lesion: BENIGN_PA, paFeatures: togglePaAtypia(paFeats) },
        getPatch: (curV) => ({ lesion: BENIGN_PA, paFeatures: togglePaAtypia(arr(curV?.paFeatures)) }),
        toast: hasFocalAtypia ? 'Cleared focal atypia' : 'Flagged PA focal atypia',
      },
      {
        id: 'ben_flag_mal',
        label: 'Flag Malignant (Upgrade \u2192)',
        title: 'Set lesion to Malignant - see comment to activate 1-click Upgrade to Salivary Ca synoptic',
        active: isMal && (!v.salivaryMalSubtype || v.salivaryMalSubtype === 'Not specified'),
        patch: { lesion: isMal ? BENIGN_PA : BENIGN_MALIGNANT },
        getPatch: (curV) => ({ lesion: str(curV?.lesion) === BENIGN_MALIGNANT ? BENIGN_PA : BENIGN_MALIGNANT }),
        toast: isMal ? 'Reverted to Pleomorphic adenoma' : 'Flagged Malignant — Upgrade to Salivary Ca ready',
      },
      {
        id: 'ben_flag_caexpa',
        label: 'Flag Ca ex PA (Upgrade \u2192)',
        title: 'Flag Carcinoma ex pleomorphic adenoma and activate Upgrade to Salivary Ca synoptic',
        active: isMal && v.salivaryMalSubtype === 'Carcinoma ex pleomorphic adenoma',
        patch: { lesion: BENIGN_MALIGNANT, salivaryMalSubtype: 'Carcinoma ex pleomorphic adenoma' },
        getPatch: () => ({ lesion: BENIGN_MALIGNANT, salivaryMalSubtype: 'Carcinoma ex pleomorphic adenoma' }),
        toast: 'Flagged Carcinoma ex PA — click Upgrade to Salivary Ca',
      },
      {
        id: 'ben_flag_mec',
        label: 'Flag MEC (Upgrade \u2192)',
        title: 'Flag Mucoepidermoid carcinoma and activate Upgrade to Salivary Ca synoptic',
        active: isMal && v.salivaryMalSubtype === 'Mucoepidermoid carcinoma',
        patch: { lesion: BENIGN_MALIGNANT, salivaryMalSubtype: 'Mucoepidermoid carcinoma' },
        getPatch: () => ({ lesion: BENIGN_MALIGNANT, salivaryMalSubtype: 'Mucoepidermoid carcinoma' }),
        toast: 'Flagged Mucoepidermoid carcinoma — click Upgrade to Salivary Ca',
      },
      {
        id: 'ben_flag_adcc',
        label: 'Flag AdCC (Upgrade \u2192)',
        title: 'Flag Adenoid cystic carcinoma and activate Upgrade to Salivary Ca synoptic',
        active: isMal && v.salivaryMalSubtype === 'Adenoid cystic carcinoma',
        patch: { lesion: BENIGN_MALIGNANT, salivaryMalSubtype: 'Adenoid cystic carcinoma' },
        getPatch: () => ({ lesion: BENIGN_MALIGNANT, salivaryMalSubtype: 'Adenoid cystic carcinoma' }),
        toast: 'Flagged Adenoid cystic carcinoma — click Upgrade to Salivary Ca',
      },
    ],
    atlasTarget: benignAtlasTargetFor(lesion),
    source: SRC.qmh,
  };

  // ---------- QMH Hold Recommendations for Benign / Borderline Work-up ----------
  let recommendedIhc = [];
  let recommendedSpecial = [];
  let extraReasons = [];

  if (!isMal) {
    if (isInflam && v.igg4) {
      recommendedIhc = ['IgG4', 'IgG'];
    } else if (hasFocalAtypia) {
      recommendedIhc = ['AR', 'p53', 'Ki-67', 'p63', 'SOX10'];
      extraReasons = ['Levels'];
    } else if ((lesion === 'Basal cell adenoma' || lesion === 'Myoepithelioma') && (v.microCapsule === 'Breached' || v.grossCapsule === 'Breached')) {
      recommendedIhc = ['Beta-catenin', 'CD117', 'p63', 'p40', 'SOX10', 'Ki-67'];
      extraReasons = ['Levels'];
    } else if (lesion === 'Mucocoele / ranula' && gland === 'Minor salivary gland, palate') {
      recommendedSpecial = ['Alcian blue / PAS'];
      recommendedIhc = ['CD68', 'AE1/AE3', 'p63', 'p40'];
    }
  }

  const nextBits = [];
  if (handoff) {
    nextBits.push('Switch part to Salivary gland carcinoma synoptic (Upgrade to Salivary Ca \u2192)');
  } else {
    if (recommendedIhc.length) nextBits.push(`QMH IHC: ${recommendedIhc.join(', ')}`);
    if (recommendedSpecial.length) nextBits.push(`Special: ${recommendedSpecial.join(', ')}`);
    if (extraReasons.length) nextBits.push(`Work-up: ${extraReasons.join(', ')}`);
    if (!nextBits.length && nod !== 'No discrete nodule' && !str(v.noduleSize)) {
      nextBits.push('Record nodule size (cm) in Macroscopy');
    }
  }
  const nextTest = nextBits.join(' \u00b7 ');

  const headline = isMal
    ? `${handoff.heading} \u00b7 Upgrade to Salivary Ca synoptic`
    : [
      lesion || 'Pleomorphic adenoma',
      paRecurrenceRisk ? 'Recurrence risk (breach/satellites)' : '',
      isInflam && v.igg4 ? 'IgG4-RD work-up' : '',
    ].filter(Boolean).join(' \u00b7 ');

  const derivationBasis = paRecurrenceRisk
    ? 'PA capsule/margin risk flagged (re-excision snippet auto-enabled)'
    : 'Benign salivary diagnostic & malignancy-exclusion gates settled';

  return {
    lesion,
    gland,
    isMalignant: isMal,
    paRecurrenceRisk,
    handoff,
    matchedMatrixGroup,
    funnelSteps: [gate1, gate2, gate3],
    discriminatorCards: buildSalivaryBenignMatrixCards(matchedMatrixGroup, v),
    recommendedIhc,
    recommendedSpecial,
    recommendedMol: [],
    extraReasons,
    headline,
    nextTest,
    derivationBasis,
  };
}

/**
 * Build the normalised `view` model consumed by `src/algodrawer.js` (`renderAlgoDrawer`)
 * for `salivary_benign`.
 */
export function buildSalivaryBenignAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveSalivaryBenign(v);

  const contextPills = [];
  if (d.gland) {
    contextPills.push(/^Minor salivary gland/i.test(d.gland) ? d.gland.replace(/^Minor salivary gland,\s*/i, 'Minor: ') : d.gland);
  }
  if (str(v.noduleSize) && v.noduleDescription !== 'No discrete nodule') {
    contextPills.push(`${v.noduleSize} cm`);
  }
  if (d.paRecurrenceRisk) contextPills.push('Recurrence risk');
  if (d.isMalignant) contextPills.push('Upgrade ready');

  const groupIds = SALIVARY_BENIGN_MATRIX_GROUPS.map((g) => g.id);
  const requestedGroup = drawerState.matrixGroup || drawerState.matrixFamily || '';
  const activeMatrixGroup = groupIds.includes(requestedGroup) ? requestedGroup : d.matchedMatrixGroup;

  const matrixCards = activeMatrixGroup === d.matchedMatrixGroup
    ? d.discriminatorCards
    : buildSalivaryBenignMatrixCards(activeMatrixGroup, v);

  const stripPills = [];
  if (d.isMalignant) {
    stripPills.push({ text: 'Upgrade to Salivary Ca \u2192', cls: 'cns-stage-pill is-prelim' });
  } else if (d.paRecurrenceRisk) {
    stripPills.push({ text: 'Capsule / margin risk', cls: 'cns-grade-pill' });
  } else if (v.igg4 && (d.lesion === 'Chronic sialadenitis' || d.lesion === BENIGN_KUTTNER)) {
    stripPills.push({ text: 'IgG4-RD screen', cls: 'cns-comp-pill' });
  }

  return {
    rawDerivation: d,
    badge: 'WHO 5e Salivary Benign & Triage',
    title: d.handoff
      ? `${d.handoff.heading} \u2014 synoptic upgrade recommended`
      : (d.lesion || 'Salivary gland diagnostic funnel'),
    contextPills,
    stripAriaLabel: 'Salivary gland benign and malignancy-triage algorithmic summary',
    stripTitle: d.handoff
      ? `${d.handoff.heading} \u2014 switch to Salivary gland carcinoma synoptic`
      : (d.lesion || 'Salivary gland resection'),
    stripPills,
    stripNext: d.handoff ? d.handoff.reason : (d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis),
    handoff: d.handoff,
    funnelSteps: d.funnelSteps,
    matrixGroups: SALIVARY_BENIGN_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.title,
      matched: grp.id === d.matchedMatrixGroup,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: d.handoff ? 'Dedicated Carcinoma Synoptic Handoff' : 'WHO 5e Salivary Benign & Exclusion Screen',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: false,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: `Put part on Hold and queue recommended QMH stains (${[...d.recommendedIhc, ...d.recommendedSpecial].join(', ') || 'levels'})`,
        recommendedIhc: d.recommendedIhc,
        recommendedSpecial: d.recommendedSpecial,
        recommendedMol: d.recommendedMol,
        extraReasons: d.extraReasons,
      },
    },
  };
}

/**
 * Render the Layout-B Slide-over Algorithm Drawer for `salivary_benign`.
 */
export function renderSalivaryBenignAlgoDrawer(container, ctx = {}) {
  const view = ctx.view || buildSalivaryBenignAlgoView(ctx.part?.values || {}, ctx.drawerState || {});
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ctx.onChooseMatrixEntity || ((card) => {
      if (card?.choosePatch && ctx.onApplyPatch) ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
      else if (card?.entity && ctx.onSetField) ctx.onSetField('lesion', card.entity);
    }),
    onQueueHold: (hold, rawD) => {
      if (ctx.onQueueHold) ctx.onQueueHold(hold, rawD);
      else if (ctx.onQueueHoldAndPrelim) ctx.onQueueHoldAndPrelim(rawD);
    },
  });
}
