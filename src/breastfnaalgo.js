/**
 * Pure, DOM-free IAC Yokohama / WHO Breast Fine Needle Aspiration Cytopathology
 * Diagnostic Algorithm & Slide-over Workstation Engine (`src/breastfnaalgo.js`).
 *
 * Powers `breast_fna` (`schemas/breast_fna.json`) inside the shared Layout-B
 * Slide-over Algorithm Drawer (`src/algodrawer.js`):
 *   - Gate 1 (`yokohama_adequacy_exceptions`): >= 7 epithelial fragments baseline +
 *     3 IAC Yokohama adequacy overrides (resolved cyst with macrophages -> C2;
 *     abscess / fat necrosis / granuloma explaining mass -> C2; any atypia -> NEVER C1)
 *   - Gate 2 (`myoepithelial_cohesion_gate`): Staghorn sheets + bare bipolar oval nuclei +
 *     fibromyxoid stroma (C2 Fibroadenoma) vs hypercellular atypical stroma (C3/C4 Phyllodes),
 *     branching papillary fronds (C3 Papillary neoplasm), and loss of myoepithelial cells +
 *     discohesive intact single epithelial cells (C4/C5 Carcinoma)
 *   - Gate 3 (`yokohama_pitfall_traps`): Abundant mucin + chicken-wire capillaries (C4/C5
 *     Mucinous Ca), single-file chains + intracytoplasmic lumina (C4/C5 Lobular Ca),
 *     benign apocrine metaplasia (C2) vs pleomorphic necrotic Apocrine Ca (C5), lactational
 *     prominent-nucleoli false-positive trap (C2), granulomatous mastitis ZN/GMS/Gram screen,
 *     and 1-click `Apply derived Yokohama tier`
 *   - Gate 4 (`cellblock_biomarkers_rom`): Atomic toggles for `breastFnaIhc`, `erStatus`,
 *     `prStatus`, `her2Ihc`, live IAC Yokohama ROM & triple-assessment correlation, and
 *     QMH-grounded cell-block IHC / special-stain `Queue Hold`
 *   - 5-Group Live Discriminator Matrix (`BREAST_FNA_MATRIX_GROUPS`, 19 entities)
 *
 * Strictly panel-safe: quantitative adequacy thresholds, ROM ranges and exclusion rules stay
 * inside this engine and never print into released microscopy prose.
 */

import { YOKOHAMA } from '../generators/breast_fna.js';
import {
  renderAlgoDrawer,
  resolveAtlasTarget,
} from './algodrawer.js';

export { resolveAtlasTarget };

export const BREAST_FNA_FEATURE_ORDER = Object.freeze([
  'Cohesive monolayered / staghorn ductal sheets',
  'Numerous bare bipolar oval myoepithelial nuclei',
  'Overlying myoepithelial cells on epithelial clusters',
  'Fibromyxoid stromal fragments',
  'Hypercellular stromal fragments with stromal atypia',
  'Apocrine metaplastic sheets',
  'Foamy macrophages and proteinaceous cyst fluid',
  'Lipid-laden macrophages and multinucleated giant cells (fat necrosis)',
  'Acute inflammatory exudate (neutrophils)',
  'Epithelioid granulomas',
  'Fragile vacuolated cytoplasm with lipid-rich background (lactational)',
  'Branching papillary fronds with fibrovascular cores',
  'Abundant extracellular mucin',
  'Delicate branching capillaries traversing mucin',
  'Crowded three-dimensional clusters with loss of myoepithelial cells',
  'Discohesive intact single atypical epithelial cells',
  'Small uniform cells in single-file chains with intracytoplasmic lumina',
  'High-grade nuclear pleomorphism',
  'Necrosis',
  'Mitoses',
]);

export const BREAST_FNA_IHC_ORDER = Object.freeze([
  'p63 / SMMHC / calponin myoepithelial positive',
  'p63 / SMMHC / calponin myoepithelial lost',
  'CK5/6 mosaic pattern (UDH)',
  'CK5/6 clonal negative (atypical / low-grade neoplastic)',
  'E-cadherin lost (lobular phenotype)',
  'GATA3 positive',
]);

export const BREAST_FNA_MATRIX_GROUPS = Object.freeze([
  {
    id: 'fibroepithelial_spectrum',
    label: 'Fibroepithelial spectrum (FA vs phyllodes)',
    shortLabel: 'Fibroepithelial',
    title: 'Fibroadenoma (C2), cellular fibroepithelial lesion (C3) and suspicious for phyllodes tumour (C4)',
  },
  {
    id: 'cyst_inflammatory_lactational',
    label: 'Cystic, inflammatory & lactational mimics',
    shortLabel: 'Cyst & Inflam',
    title: 'Benign cyst contents, apocrine cyst / metaplasia, fat necrosis, granulomatous mastitis and lactational change (C2)',
  },
  {
    id: 'proliferative_papillary_c3',
    label: 'Proliferative, papillary & sclerosing (C3)',
    shortLabel: 'Papillary & C3',
    title: 'Proliferative epithelial lesion with mild atypia, papillary neoplasm and radial scar / complex sclerosing lesion (C3)',
  },
  {
    id: 'mucinous_lobular_special',
    label: 'Mucinous & lobular traps (C3–C5)',
    shortLabel: 'Mucinous & ILC',
    title: 'Mucinous lesion of uncertain nature (C3), mucinous carcinoma (C5), suspicious for lobular carcinoma (C4) and invasive lobular carcinoma (C5)',
  },
  {
    id: 'carcinoma_nst_highgrade',
    label: 'Breast carcinoma NST & high-grade subtypes',
    shortLabel: 'Carcinoma C4/C5',
    title: 'Suspicious for invasive breast carcinoma (C4), breast carcinoma NST (C5), apocrine carcinoma (C5) and metaplastic carcinoma (C5)',
  },
]);

export const SRC = Object.freeze({
  yokohama: {
    label: 'IAC Yokohama System (2019)',
    url: 'https://pubmed.ncbi.nlm.nih.gov/30844799/',
  },
  whoCyto: {
    label: 'WHO Breast Cytopathology',
    url: 'https://tumourclassification.iarc.who.int/',
  },
  qmhMarkers: {
    label: 'QMH Breast Biomarkers',
    url: 'https://awiloqmh.github.io/CancerReportingTemplate/Biomarker-Breast-markers.html',
  },
});

const YOKOHAMA_MANAGEMENT = Object.freeze({
  'C1. Insufficient / inadequate': 'Triple assessment correlation; repeat USG-FNA or perform core needle biopsy if lesion persists',
  'C2. Benign': 'Confirm clinical & imaging concordance (triple assessment); core biopsy if discordant',
  'C3. Atypical': 'Triple assessment correlation and USG-guided core needle biopsy (or surgical excision)',
  'C4. Suspicious of malignancy': 'Mandatory histological core needle biopsy (+ ER/PR/HER2) prior to definitive surgery',
  'C5. Malignant': 'Triple assessment correlation; core biopsy when invasion status or ER/PR/HER2 profiling is needed',
});

const str = (x) => String(x ?? '').trim();
const arr = (x) => (Array.isArray(x) ? x.filter(Boolean) : (x ? [x] : []));
const num = (x) => {
  const s = str(x);
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

export function breastFnaAlgoSupported(schemaOrId) {
  const id = typeof schemaOrId === 'string' ? schemaOrId : schemaOrId?.id;
  return id === 'breast_fna';
}

/**
 * Build an atomic patch toggling one or more `features` entries in canonical schema order.
 */
export function toggleBreastFeaturePatch(values = {}, toggleItems = [], extraPatch = {}) {
  const items = Array.isArray(toggleItems) ? toggleItems : [toggleItems];
  const cur = new Set(arr(values.features).filter((f) => BREAST_FNA_FEATURE_ORDER.includes(f)));
  const allOn = items.length > 0 && items.every((f) => cur.has(f));
  for (const f of items) {
    if (!BREAST_FNA_FEATURE_ORDER.includes(f)) continue;
    if (allOn) cur.delete(f);
    else cur.add(f);
  }
  return {
    ...extraPatch,
    features: BREAST_FNA_FEATURE_ORDER.filter((f) => cur.has(f)),
  };
}

/**
 * Build an atomic patch toggling a `breastFnaIhc` option while clearing mutually exclusive counterparts.
 */
export function toggleBreastIhcPatch(values = {}, targetOpt, clearOpts = [], extraPatch = {}) {
  const cur = new Set(arr(values.breastFnaIhc).filter((x) => BREAST_FNA_IHC_ORDER.includes(x)));
  const wasActive = cur.has(targetOpt);
  if (wasActive) {
    cur.delete(targetOpt);
  } else {
    for (const cl of clearOpts) cur.delete(cl);
    if (BREAST_FNA_IHC_ORDER.includes(targetOpt)) cur.add(targetOpt);
  }
  return {
    ...extraPatch,
    breastFnaIhc: BREAST_FNA_IHC_ORDER.filter((x) => cur.has(x)),
  };
}

function makeFeaturePill(v, id, items, label, title) {
  const list = Array.isArray(items) ? items : [items];
  const curFeats = arr(v.features);
  const active = list.every((x) => curFeats.includes(x));
  return {
    id,
    label,
    title,
    active,
    patch: toggleBreastFeaturePatch(v, list),
    getPatch: (curV) => toggleBreastFeaturePatch(curV || {}, list),
    toast: active ? `Cleared ${label}` : label,
  };
}

function makeIhcPill(v, id, targetOpt, clearOpts, label, title) {
  const active = arr(v.breastFnaIhc).includes(targetOpt);
  return {
    id,
    label,
    title,
    active,
    patch: toggleBreastIhcPatch(v, targetOpt, clearOpts),
    getPatch: (curV) => toggleBreastIhcPatch(curV || {}, targetOpt, clearOpts),
    toast: active ? `Cleared ${label}` : label,
  };
}

function makeSelectPill(v, fieldId, targetValue, clearValue, label, title) {
  const active = str(v[fieldId]) === targetValue;
  return {
    id: `bfna_${fieldId}_${targetValue}`,
    label,
    title,
    active,
    patch: { [fieldId]: active ? clearValue : targetValue },
    getPatch: (curV) => ({ [fieldId]: str(curV?.[fieldId]) === targetValue ? clearValue : targetValue }),
    toast: active ? `Reset ${fieldId}` : label,
  };
}

function deriveYokohamaRecommendation(v = {}) {
  const feats = arr(v.features);
  const has = (f) => feats.includes(f);
  const ihc = arr(v.breastFnaIhc);
  const hasIhc = (x) => ihc.includes(x);
  const pres = str(v.clinicalPresentation) || 'Solid mass / nodule';
  const adeq = str(v.adequacy) || 'Adequate';

  const hasStaghorn = has('Cohesive monolayered / staghorn ductal sheets');
  const hasBipolar = has('Numerous bare bipolar oval myoepithelial nuclei');
  const hasBlandStroma = has('Fibromyxoid stromal fragments');
  const hasAtypicalStroma = has('Hypercellular stromal fragments with stromal atypia');
  const hasPapillary = has('Branching papillary fronds with fibrovascular cores');
  const hasMucin = has('Abundant extracellular mucin');
  const hasChickenWire = has('Delicate branching capillaries traversing mucin');
  const hasCrowdedLostMyo = has('Crowded three-dimensional clusters with loss of myoepithelial cells');
  const hasIntactSingle = has('Discohesive intact single atypical epithelial cells');
  const hasSingleFileIcl = has('Small uniform cells in single-file chains with intracytoplasmic lumina');
  const hasPleomorphism = has('High-grade nuclear pleomorphism');
  const hasNecrosis = has('Necrosis');
  const hasMitoses = has('Mitoses');
  const hasApocrine = has('Apocrine metaplastic sheets');
  const hasFoamyCyst = has('Foamy macrophages and proteinaceous cyst fluid');
  const hasFatNecrosis = has('Lipid-laden macrophages and multinucleated giant cells (fat necrosis)');
  const hasAcuteInflam = has('Acute inflammatory exudate (neutrophils)');
  const hasGranuloma = has('Epithelioid granulomas');
  const hasLactational = has('Fragile vacuolated cytoplasm with lipid-rich background (lactational)');

  const myoPos = hasIhc('p63 / SMMHC / calponin myoepithelial positive');
  const myoLost = hasIhc('p63 / SMMHC / calponin myoepithelial lost');
  const ck56Mosaic = hasIhc('CK5/6 mosaic pattern (UDH)');
  const ck56Neg = hasIhc('CK5/6 clonal negative (atypical / low-grade neoplastic)');
  const ecadLost = hasIhc('E-cadherin lost (lobular phenotype)');

  const lowCell = adeq === 'Adequate, limited by low cellularity';

  // 1. Mucinous spectrum
  if (hasMucin && hasChickenWire) {
    if (lowCell && !hasIntactSingle) {
      return {
        category: 'C4. Suspicious of malignancy',
        subField: 'suspDx',
        subDx: 'Mucinous carcinoma',
        adequacy: adeq,
        group: 'mucinous_lobular_special',
        rationale: 'Extracellular mucin with chicken-wire capillaries in a low-cellularity sample -> C4 Suspicious for mucinous carcinoma',
      };
    }
    return {
      category: 'C5. Malignant',
      subField: 'malignantDx',
      subDx: 'Mucinous carcinoma',
      adequacy: 'Adequate',
      group: 'mucinous_lobular_special',
      rationale: 'Abundant extracellular mucin traversed by delicate branching capillaries -> C5 Mucinous carcinoma',
    };
  }

  // 2. Lobular spectrum
  if (hasSingleFileIcl || ecadLost) {
    if (lowCell || (!hasIntactSingle && !ecadLost)) {
      return {
        category: 'C4. Suspicious of malignancy',
        subField: 'suspDx',
        subDx: 'Lobular carcinoma',
        adequacy: lowCell ? adeq : 'Adequate',
        group: 'mucinous_lobular_special',
        rationale: 'Small uniform cells in single-file chains / intracytoplasmic lumina (limited cellularity) -> C4 Suspicious for lobular carcinoma',
      };
    }
    return {
      category: 'C5. Malignant',
      subField: 'malignantDx',
      subDx: 'Invasive lobular carcinoma',
      adequacy: 'Adequate',
      group: 'mucinous_lobular_special',
      rationale: 'Single-file discohesive uniform cells with intracytoplasmic lumina / E-cadherin loss -> C5 Invasive lobular carcinoma',
    };
  }

  // 3. Apocrine carcinoma vs benign apocrine metaplasia
  if (hasApocrine && hasPleomorphism && (hasIntactSingle || hasNecrosis || hasMitoses)) {
    return {
      category: 'C5. Malignant',
      subField: 'malignantDx',
      subDx: 'Apocrine carcinoma',
      adequacy: 'Adequate',
      group: 'carcinoma_nst_highgrade',
      rationale: 'Pleomorphic discohesive apocrine cells with necrosis / mitoses -> C5 Apocrine carcinoma',
    };
  }

  // 4. Frank NST / high-grade carcinoma vs C4 suspicious
  if ((hasCrowdedLostMyo && hasIntactSingle) || (hasIntactSingle && hasPleomorphism) || (hasCrowdedLostMyo && hasPleomorphism && !myoPos)) {
    if (lowCell) {
      return {
        category: 'C4. Suspicious of malignancy',
        subField: 'suspDx',
        subDx: 'Invasive breast carcinoma',
        adequacy: adeq,
        group: 'carcinoma_nst_highgrade',
        rationale: 'Malignant cytomorphology limited by low cellularity -> C4 Suspicious for invasive breast carcinoma',
      };
    }
    if (hasPapillary) {
      return {
        category: 'C5. Malignant',
        subField: 'malignantDx',
        subDx: 'Papillary carcinoma',
        adequacy: 'Adequate',
        group: 'mucinous_lobular_special',
        rationale: 'Papillary fronds with loss of myoepithelial cells and discohesive intact malignant cells -> C5 Papillary carcinoma',
      };
    }
    return {
      category: 'C5. Malignant',
      subField: 'malignantDx',
      subDx: 'Breast carcinoma, no special type',
      adequacy: 'Adequate',
      group: 'carcinoma_nst_highgrade',
      rationale: 'Crowded 3D clusters lacking myoepithelial cells + discohesive intact single malignant cells -> C5 Breast carcinoma NST',
    };
  }

  if (hasIntactSingle || (hasCrowdedLostMyo && (myoLost || ck56Neg)) || hasPleomorphism) {
    return {
      category: 'C4. Suspicious of malignancy',
      subField: 'suspDx',
      subDx: hasPapillary ? 'Papillary carcinoma' : 'Invasive breast carcinoma',
      adequacy: adeq === 'Inadequate' ? 'Adequate, limited by low cellularity' : adeq,
      group: hasPapillary ? 'proliferative_papillary_c3' : 'carcinoma_nst_highgrade',
      rationale: 'Incomplete or scant malignant features (any atypia overrides C1) -> C4 Suspicious of malignancy',
    };
  }

  // 5. C3 Atypical lesions (papillary, cellular fibroepithelial, mucinous NOS, mild proliferative atypia)
  if (hasAtypicalStroma) {
    const highPhyllodes = hasMitoses;
    return {
      category: highPhyllodes ? 'C4. Suspicious of malignancy' : 'C3. Atypical',
      subField: highPhyllodes ? 'suspDx' : 'atypicalDx',
      subDx: highPhyllodes ? 'Phyllodes tumour' : 'Cellular fibroepithelial lesion (phyllodes tumour cannot be excluded)',
      adequacy: 'Adequate',
      group: 'fibroepithelial_spectrum',
      rationale: highPhyllodes
        ? 'Hypercellular atypical stromal fragments with mitoses -> C4 Suspicious for phyllodes tumour'
        : 'Hypercellular stromal fragments with stromal atypia -> C3 Cellular fibroepithelial lesion',
    };
  }

  if (hasPapillary) {
    return {
      category: 'C3. Atypical',
      subField: 'atypicalDx',
      subDx: 'Papillary neoplasm',
      adequacy: 'Adequate',
      group: 'proliferative_papillary_c3',
      rationale: 'Branching papillary fronds with fibrovascular cores -> C3 Papillary neoplasm (core biopsy advised)',
    };
  }

  if (hasMucin && !hasChickenWire) {
    return {
      category: 'C3. Atypical',
      subField: 'atypicalDx',
      subDx: 'Mucinous lesion of uncertain nature',
      adequacy: 'Adequate',
      group: 'mucinous_lobular_special',
      rationale: 'Extracellular mucin without chicken-wire vessels or single malignant cells -> C3 Mucinous lesion of uncertain nature',
    };
  }

  if ((hasCrowdedLostMyo && !ck56Mosaic) || ck56Neg) {
    return {
      category: 'C3. Atypical',
      subField: 'atypicalDx',
      subDx: 'Proliferative epithelial lesion with mild atypia',
      adequacy: 'Adequate',
      group: 'proliferative_papillary_c3',
      rationale: 'Crowded epithelial clusters / clonal CK5/6 loss without single malignant cells -> C3 Proliferative epithelial lesion with mild atypia',
    };
  }

  // 6. C2 Benign entities & IAC Yokohama adequacy overrides
  if (hasGranuloma) {
    return {
      category: 'C2. Benign',
      subField: 'benignDx',
      subDx: 'Granulomatous mastitis',
      adequacy: 'Adequate',
      group: 'cyst_inflammatory_lactational',
      rationale: 'Epithelioid granulomas explaining the clinical lesion (Yokohama C2 exception; check ZN/GMS/Gram)',
    };
  }
  if (hasFatNecrosis) {
    return {
      category: 'C2. Benign',
      subField: 'benignDx',
      subDx: 'Fat necrosis',
      adequacy: 'Adequate',
      group: 'cyst_inflammatory_lactational',
      rationale: 'Lipid-laden macrophages and giant cells explaining the lump (Yokohama C2 exception)',
    };
  }
  if (hasAcuteInflam) {
    const subareolar = pres === 'Inflammatory / subareolar mass' && hasFoamyCyst;
    return {
      category: 'C2. Benign',
      subField: 'benignDx',
      subDx: subareolar ? 'Subareolar abscess / duct ectasia' : 'Acute mastitis / breast abscess',
      adequacy: 'Adequate',
      group: 'cyst_inflammatory_lactational',
      rationale: 'Suppurative neutrophilic exudate explaining inflammatory mass (Yokohama C2 exception)',
    };
  }
  if (hasLactational) {
    return {
      category: 'C2. Benign',
      subField: 'benignDx',
      subDx: 'Lactational / pregnancy change',
      adequacy: 'Adequate',
      group: 'cyst_inflammatory_lactational',
      rationale: 'Secretory vacuolated epithelium in lipid-rich background (lactational C2 false-positive trap)',
    };
  }
  if (pres === 'Cystic lesion (resolved post-aspiration)' && (hasFoamyCyst || hasApocrine)) {
    return {
      category: 'C2. Benign',
      subField: 'benignDx',
      subDx: hasApocrine ? 'Apocrine cyst / metaplasia' : 'Benign cyst contents',
      adequacy: 'Adequate',
      group: 'cyst_inflammatory_lactational',
      rationale: 'Resolved cyst with foamy macrophages / benign apocrine sheets -> Yokohama C2 adequacy exception',
    };
  }
  if (hasApocrine && hasFoamyCyst && !hasStaghorn) {
    return {
      category: 'C2. Benign',
      subField: 'benignDx',
      subDx: 'Fibrocystic change',
      adequacy: 'Adequate',
      group: 'cyst_inflammatory_lactational',
      rationale: 'Benign apocrine metaplastic sheets with foamy cyst macrophages -> C2 Fibrocystic change',
    };
  }
  if (hasStaghorn && (hasBipolar || hasBlandStroma)) {
    return {
      category: 'C2. Benign',
      subField: 'benignDx',
      subDx: 'Fibroadenoma',
      adequacy: 'Adequate',
      group: 'fibroepithelial_spectrum',
      rationale: 'Classic triad of cohesive staghorn sheets, bare bipolar oval nuclei and fibromyxoid stroma -> C2 Fibroadenoma',
    };
  }

  // 7. C1 Insufficient / inadequate when marked Inadequate without override features
  if (adeq === 'Inadequate') {
    return {
      category: 'C1. Insufficient / inadequate',
      subField: null,
      subDx: 'Insufficient / inadequate',
      adequacy: 'Inadequate',
      group: 'fibroepithelial_spectrum',
      rationale: 'Paucicellular solid-mass or unresolved cyst aspirate without atypia -> C1 Insufficient / inadequate',
    };
  }

  return {
    category: 'C2. Benign',
    subField: 'benignDx',
    subDx: str(v.benignDx) || 'Benign breast tissue',
    adequacy: adeq,
    group: 'fibroepithelial_spectrum',
    rationale: 'Benign cohesive breast aspirate without cytological atypia -> C2 Benign',
  };
}

function matchMatrixGroupForValues(v = {}, derivedGroup = 'fibroepithelial_spectrum') {
  const c = str(v.category);
  if (c.startsWith('C2.')) {
    const b = str(v.benignDx);
    if (b === 'Fibroadenoma') return 'fibroepithelial_spectrum';
    if ([
      'Fibrocystic change',
      'Benign cyst contents',
      'Apocrine cyst / metaplasia',
      'Acute mastitis / breast abscess',
      'Subareolar abscess / duct ectasia',
      'Fat necrosis',
      'Lactational / pregnancy change',
      'Granulomatous mastitis',
      'Intramammary reactive lymph node',
    ].includes(b)) {
      return 'cyst_inflammatory_lactational';
    }
  }
  if (c.startsWith('C3.')) {
    const a = str(v.atypicalDx);
    if (a === 'Cellular fibroepithelial lesion (phyllodes tumour cannot be excluded)') return 'fibroepithelial_spectrum';
    if (a === 'Mucinous lesion of uncertain nature') return 'mucinous_lobular_special';
    return 'proliferative_papillary_c3';
  }
  if (c.startsWith('C4.')) {
    const s = str(v.suspDx);
    if (s === 'Phyllodes tumour') return 'fibroepithelial_spectrum';
    if (s === 'Lobular carcinoma' || s === 'Mucinous carcinoma') return 'mucinous_lobular_special';
    if (s === 'Papillary carcinoma') return 'proliferative_papillary_c3';
    return 'carcinoma_nst_highgrade';
  }
  if (c.startsWith('C5.')) {
    const m = str(v.malignantDx);
    if (m === 'Invasive lobular carcinoma' || m === 'Mucinous carcinoma') return 'mucinous_lobular_special';
    return 'carcinoma_nst_highgrade';
  }
  return derivedGroup || 'fibroepithelial_spectrum';
}

function currentActiveEntityLabel(v = {}) {
  const c = str(v.category);
  if (c.startsWith('C1.')) return 'Insufficient / inadequate (C1)';
  if (c.startsWith('C2.')) return str(v.benignDx) || 'Fibroadenoma';
  if (c.startsWith('C3.')) return str(v.atypicalDx) || 'Proliferative epithelial lesion with mild atypia';
  if (c.startsWith('C4.')) return `Suspicious for ${(str(v.suspDx) || 'Invasive breast carcinoma').toLowerCase()}`;
  if (c.startsWith('C5.')) {
    if (v.malignantDx === 'Other malignancy') return str(v.otherMalignancy) || 'Other malignancy';
    return str(v.malignantDx) || 'Breast carcinoma, no special type';
  }
  return 'Awaiting IAC Yokohama category';
}

/**
 * Build live Discriminator Matrix cards (`>= 3` `+1/-1/0` criteria, `atlasTarget`, `choosePatch`)
 * for the requested `groupId` (19 total cards across the 5 groups).
 */
export function buildBreastFnaMatrixCards(groupId, values = {}) {
  const v = values || {};
  const feats = arr(v.features);
  const has = (f) => feats.includes(f);
  const ihc = arr(v.breastFnaIhc);
  const hasIhc = (x) => ihc.includes(x);
  const c = str(v.category);
  const pres = str(v.clinicalPresentation);

  const hasStaghorn = has('Cohesive monolayered / staghorn ductal sheets');
  const hasBipolar = has('Numerous bare bipolar oval myoepithelial nuclei');
  const hasMyoOver = has('Overlying myoepithelial cells on epithelial clusters');
  const hasBlandStroma = has('Fibromyxoid stromal fragments');
  const hasAtypStroma = has('Hypercellular stromal fragments with stromal atypia');
  const hasApocrine = has('Apocrine metaplastic sheets');
  const hasFoamy = has('Foamy macrophages and proteinaceous cyst fluid');
  const hasFatNec = has('Lipid-laden macrophages and multinucleated giant cells (fat necrosis)');
  const hasNeut = has('Acute inflammatory exudate (neutrophils)');
  const hasGran = has('Epithelioid granulomas');
  const hasLact = has('Fragile vacuolated cytoplasm with lipid-rich background (lactational)');
  const hasPap = has('Branching papillary fronds with fibrovascular cores');
  const hasMucin = has('Abundant extracellular mucin');
  const hasVessels = has('Delicate branching capillaries traversing mucin');
  const hasCrowded = has('Crowded three-dimensional clusters with loss of myoepithelial cells');
  const hasSingle = has('Discohesive intact single atypical epithelial cells');
  const hasLobular = has('Small uniform cells in single-file chains with intracytoplasmic lumina');
  const hasPleo = has('High-grade nuclear pleomorphism');
  const hasNec = has('Necrosis');
  const hasMit = has('Mitoses');

  const myoPos = hasIhc('p63 / SMMHC / calponin myoepithelial positive');
  const myoLost = hasIhc('p63 / SMMHC / calponin myoepithelial lost');
  const ck56Mosaic = hasIhc('CK5/6 mosaic pattern (UDH)');
  const ck56Neg = hasIhc('CK5/6 clonal negative (atypical / low-grade neoplastic)');
  const ecadLost = hasIhc('E-cadherin lost (lobular phenotype)');

  const tri = (pos, neg) => (neg ? -1 : (pos ? 1 : 0));

  const ALL_CARDS = {
    fibroepithelial_spectrum: [
      {
        entity: 'Fibroadenoma',
        gradeLabel: 'IAC Yokohama C2 \u00b7 Benign (ROM 1.4\u20132.3%)',
        isSelected: c === 'C2. Benign' && str(v.benignDx) === 'Fibroadenoma',
        atlasTarget: { fieldId: 'benignDx', groupHeading: 'Fibroadenoma' },
        choosePatch: { adequacy: 'Adequate', category: 'C2. Benign', benignDx: 'Fibroadenoma' },
        criteria: [
          { label: 'Cohesive monolayered / staghorn sheets', state: tri(hasStaghorn, hasCrowded && !hasStaghorn) },
          { label: 'Numerous bare bipolar oval nuclei', state: tri(hasBipolar || hasMyoOver || myoPos, myoLost) },
          { label: 'Bland fibromyxoid stroma (no stromal atypia)', state: tri(hasBlandStroma && !hasAtypStroma, hasAtypStroma) },
          { label: 'No discohesive intact single malignant cells', state: tri((hasStaghorn || hasBipolar) && !hasSingle && !hasPleo, hasSingle || hasPleo) },
        ],
      },
      {
        entity: 'Cellular fibroepithelial lesion (phyllodes tumour cannot be excluded)',
        gradeLabel: 'IAC Yokohama C3 \u00b7 Atypical (ROM 13\u201315.7%)',
        isSelected: c === 'C3. Atypical' && str(v.atypicalDx) === 'Cellular fibroepithelial lesion (phyllodes tumour cannot be excluded)',
        atlasTarget: { fieldId: 'category', groupHeading: 'C3. Atypical' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C3. Atypical',
          atypicalDx: 'Cellular fibroepithelial lesion (phyllodes tumour cannot be excluded)',
        },
        criteria: [
          { label: 'Hypercellular stromal fragments with stromal atypia', state: tri(hasAtypStroma, hasBlandStroma && !hasAtypStroma) },
          { label: 'Folded / staghorn benign epithelial sheets', state: tri(hasStaghorn || hasBipolar, false) },
          { label: 'No overt malignant epithelial dyscohesion / necrosis', state: tri(hasAtypStroma && !hasNec && !hasSingle, hasSingle && hasPleo) },
        ],
      },
      {
        entity: 'Suspicious for phyllodes tumour',
        gradeLabel: 'IAC Yokohama C4 \u00b7 Suspicious (ROM 84.6\u201397.1%)',
        isSelected: c === 'C4. Suspicious of malignancy' && str(v.suspDx) === 'Phyllodes tumour',
        atlasTarget: { fieldId: 'features', groupHeading: 'Staghorn sheets, bare bipolar nuclei & fibromyxoid stroma' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C4. Suspicious of malignancy',
          suspDx: 'Phyllodes tumour',
        },
        criteria: [
          { label: 'Hypercellular stromal fragments with marked atypia', state: tri(hasAtypStroma, !hasAtypStroma && hasBlandStroma) },
          { label: 'Stromal mitotic figures / pleomorphism', state: tri(hasMit || hasPleo, false) },
          { label: 'Solid / rapid mass requiring core biopsy or excision', state: tri(pres === 'Solid mass / nodule' && hasAtypStroma, pres === 'Cystic lesion (resolved post-aspiration)') },
        ],
      },
    ],

    cyst_inflammatory_lactational: [
      {
        entity: 'Benign cyst contents',
        gradeLabel: 'IAC Yokohama C2 \u00b7 Benign (Yokohama cyst exception)',
        isSelected: c === 'C2. Benign' && str(v.benignDx) === 'Benign cyst contents',
        atlasTarget: { fieldId: 'benignDx', groupHeading: 'Fibrocystic change & apocrine cyst / metaplasia' },
        choosePatch: {
          adequacy: 'Adequate',
          clinicalPresentation: 'Cystic lesion (resolved post-aspiration)',
          category: 'C2. Benign',
          benignDx: 'Benign cyst contents',
        },
        criteria: [
          { label: 'Cystic lesion completely resolved post-aspiration', state: tri(pres === 'Cystic lesion (resolved post-aspiration)', pres === 'Residual mass / complex cyst') },
          { label: 'Foamy macrophages in proteinaceous cyst fluid', state: tri(hasFoamy, false) },
          { label: 'Absence of atypical / single malignant epithelial cells', state: tri(hasFoamy && !hasSingle && !hasPleo && !hasPap, hasSingle || hasPleo || hasVessels) },
        ],
      },
      {
        entity: 'Apocrine cyst / metaplasia',
        gradeLabel: 'IAC Yokohama C2 \u00b7 Benign (ROM 1.4\u20132.3%)',
        isSelected: c === 'C2. Benign' && (str(v.benignDx) === 'Apocrine cyst / metaplasia' || str(v.benignDx) === 'Fibrocystic change'),
        atlasTarget: { fieldId: 'benignDx', groupHeading: 'Fibrocystic change & apocrine cyst / metaplasia' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C2. Benign',
          benignDx: 'Apocrine cyst / metaplasia',
        },
        criteria: [
          { label: 'Cohesive apocrine metaplastic sheets (granular cytoplasm)', state: tri(hasApocrine, false) },
          { label: 'Foamy macrophages / cystic background', state: tri(hasFoamy || hasBipolar, false) },
          { label: 'No >3x nuclear pleomorphism, necrosis or single malignant cells', state: tri(hasApocrine && !hasPleo && !hasNec && !hasSingle, hasPleo || hasNec || hasSingle) },
        ],
      },
      {
        entity: 'Fat necrosis',
        gradeLabel: 'IAC Yokohama C2 \u00b7 Benign (Yokohama inflammatory exception)',
        isSelected: c === 'C2. Benign' && str(v.benignDx) === 'Fat necrosis',
        atlasTarget: { fieldId: 'benignDx', groupHeading: 'Fat necrosis, subareolar duct ectasia & granulomatous mastitis' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C2. Benign',
          benignDx: 'Fat necrosis',
        },
        criteria: [
          { label: 'Lipid-laden foamy macrophages & multinucleated giant cells', state: tri(hasFatNec, false) },
          { label: 'Explains palpable / post-traumatic or post-surgical lump', state: tri(hasFatNec && (pres === 'Solid mass / nodule' || pres === 'Inflammatory / subareolar mass'), false) },
          { label: 'No intact single malignant epithelial cells', state: tri(hasFatNec && !hasSingle && !hasCrowded, hasSingle || hasCrowded) },
        ],
      },
      {
        entity: 'Granulomatous mastitis',
        gradeLabel: 'IAC Yokohama C2 \u00b7 Benign (screen ZN / GMS / Gram)',
        isSelected: c === 'C2. Benign' && str(v.benignDx) === 'Granulomatous mastitis',
        atlasTarget: { fieldId: 'benignDx', groupHeading: 'Fat necrosis, subareolar duct ectasia & granulomatous mastitis' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C2. Benign',
          benignDx: 'Granulomatous mastitis',
        },
        criteria: [
          { label: 'Epithelioid histiocyte granulomas', state: tri(hasGran, false) },
          { label: 'Neutrophilic / inflammatory background', state: tri(hasNeut || pres === 'Inflammatory / subareolar mass', false) },
          { label: 'No malignant epithelial clusters or single atypical cells', state: tri(hasGran && !hasSingle && !hasCrowded, hasSingle || hasCrowded) },
        ],
      },
      {
        entity: 'Lactational / pregnancy change',
        gradeLabel: 'IAC Yokohama C2 \u00b7 Benign (classic false-positive trap)',
        isSelected: c === 'C2. Benign' && str(v.benignDx) === 'Lactational / pregnancy change',
        atlasTarget: { fieldId: 'category', groupHeading: 'C2. Benign' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C2. Benign',
          benignDx: 'Lactational / pregnancy change',
        },
        criteria: [
          { label: 'Fragile vacuolated cytoplasm in frothy lipid-rich background', state: tri(hasLact, false) },
          { label: 'Round uniform secretory nuclei (despite single macronucleoli)', state: tri(hasLact && !hasPleo, hasPleo) },
          { label: 'No rigid 3D malignant clusters or loss of cell-block myoepithelium', state: tri(hasLact && !hasCrowded && !myoLost, hasCrowded || myoLost) },
        ],
      },
    ],

    proliferative_papillary_c3: [
      {
        entity: 'Proliferative epithelial lesion with mild atypia',
        gradeLabel: 'IAC Yokohama C3 \u00b7 Atypical (ROM 13\u201315.7%)',
        isSelected: c === 'C3. Atypical' && str(v.atypicalDx) === 'Proliferative epithelial lesion with mild atypia',
        atlasTarget: { fieldId: 'category', groupHeading: 'C3. Atypical' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C3. Atypical',
          atypicalDx: 'Proliferative epithelial lesion with mild atypia',
        },
        criteria: [
          { label: 'Cohesive / mildly crowded ductal sheets', state: tri(hasStaghorn || hasCrowded, false) },
          { label: 'Diminished myoepithelial nuclei or clonal CK5/6 loss', state: tri(ck56Neg || (!hasBipolar && hasCrowded), ck56Mosaic && hasBipolar) },
          { label: 'No discohesive intact single malignant cells or high-grade pleomorphism', state: tri(!hasSingle && !hasPleo && (hasStaghorn || hasCrowded || ck56Neg), hasSingle || hasPleo) },
        ],
      },
      {
        entity: 'Papillary neoplasm',
        gradeLabel: 'IAC Yokohama C3 \u00b7 Atypical (core biopsy required)',
        isSelected: c === 'C3. Atypical' && str(v.atypicalDx) === 'Papillary neoplasm',
        atlasTarget: { fieldId: 'features', groupHeading: 'Branching papillary fronds with fibrovascular cores' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C3. Atypical',
          atypicalDx: 'Papillary neoplasm',
        },
        criteria: [
          { label: 'Branching 3D papillary fronds with fibrovascular cores', state: tri(hasPap, false) },
          { label: 'Subareolar nodule / nipple discharge or cystic component', state: tri(pres === 'Nipple discharge' || pres === 'Residual mass / complex cyst' || hasFoamy || myoPos, false) },
          { label: 'Lacks high-grade pleomorphism and necrosis', state: tri(hasPap && !hasPleo && !hasNec, hasPleo || hasNec) },
        ],
      },
      {
        entity: 'Radial scar / complex sclerosing lesion cannot be excluded',
        gradeLabel: 'IAC Yokohama C3 \u00b7 Atypical (ROM 13\u201315.7%)',
        isSelected: c === 'C3. Atypical' && str(v.atypicalDx) === 'Radial scar / complex sclerosing lesion cannot be excluded',
        atlasTarget: { fieldId: 'category', groupHeading: 'C3. Atypical' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C3. Atypical',
          atypicalDx: 'Radial scar / complex sclerosing lesion cannot be excluded',
        },
        criteria: [
          { label: 'Cohesive tubular / ductal sheets with variable crowding', state: tri(hasStaghorn || hasMyoOver, false) },
          { label: 'Retained cell-block myoepithelial markers (p63 / Calponin / SMA)', state: tri(myoPos || hasBipolar, myoLost) },
          { label: 'No high-grade nuclear pleomorphism or necrosis', state: tri((hasStaghorn || myoPos) && !hasPleo && !hasNec, hasPleo || hasNec) },
        ],
      },
    ],

    mucinous_lobular_special: [
      {
        entity: 'Mucinous lesion of uncertain nature',
        gradeLabel: 'IAC Yokohama C3 \u00b7 Atypical (mucocoele-like vs hypocellular mucinous Ca)',
        isSelected: c === 'C3. Atypical' && str(v.atypicalDx) === 'Mucinous lesion of uncertain nature',
        atlasTarget: { fieldId: 'features', groupHeading: 'Extracellular mucin & delicate branching (chicken-wire) vessels' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C3. Atypical',
          atypicalDx: 'Mucinous lesion of uncertain nature',
        },
        criteria: [
          { label: 'Abundant extracellular mucin', state: tri(hasMucin, false) },
          { label: 'Absence of chicken-wire branching capillaries', state: tri(hasMucin && !hasVessels, hasVessels) },
          { label: 'Scant / bland epithelium without intact single malignant cells', state: tri(hasMucin && !hasSingle && !hasPleo, hasSingle || hasPleo) },
        ],
      },
      {
        entity: 'Mucinous carcinoma',
        gradeLabel: 'IAC Yokohama C5 \u00b7 Malignant (ROM 99\u2013100%)',
        isSelected: c === 'C5. Malignant' && str(v.malignantDx) === 'Mucinous carcinoma',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Mucinous & papillary carcinomas' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C5. Malignant',
          malignantDx: 'Mucinous carcinoma',
        },
        criteria: [
          { label: 'Abundant pools of extracellular mucin', state: tri(hasMucin, false) },
          { label: 'Delicate branching ("chicken-wire") capillaries traversing mucin', state: tri(hasVessels, false) },
          { label: '3D epithelial balls / single intact cells lacking bare bipolar nuclei', state: tri((hasCrowded || hasSingle || hasVessels) && !hasBipolar, hasBipolar && hasStaghorn && !hasVessels) },
        ],
      },
      {
        entity: 'Suspicious for lobular carcinoma',
        gradeLabel: 'IAC Yokohama C4 \u00b7 Suspicious (ROM 84.6\u201397.1%)',
        isSelected: c === 'C4. Suspicious of malignancy' && str(v.suspDx) === 'Lobular carcinoma',
        atlasTarget: { fieldId: 'category', groupHeading: 'C4. Suspicious of malignancy' },
        choosePatch: {
          adequacy: 'Adequate, limited by low cellularity',
          category: 'C4. Suspicious of malignancy',
          suspDx: 'Lobular carcinoma',
        },
        criteria: [
          { label: 'Small uniform cells in single-file chains / intracytoplasmic lumina', state: tri(hasLobular, false) },
          { label: 'Paucicellular / low-cellularity sample limiting C5', state: tri(str(v.adequacy) === 'Adequate, limited by low cellularity' || (!hasCrowded && hasLobular), false) },
          { label: 'Absence of staghorn sheets and bare bipolar nuclei', state: tri(hasLobular && !hasStaghorn && !hasBipolar, hasStaghorn && hasBipolar) },
        ],
      },
      {
        entity: 'Invasive lobular carcinoma',
        gradeLabel: 'IAC Yokohama C5 \u00b7 Malignant (ROM 99\u2013100%)',
        isSelected: c === 'C5. Malignant' && str(v.malignantDx) === 'Invasive lobular carcinoma',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Invasive lobular carcinoma' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C5. Malignant',
          malignantDx: 'Invasive lobular carcinoma',
        },
        criteria: [
          { label: 'Small uniform cells in single-file chains with intracytoplasmic lumina', state: tri(hasLobular, false) },
          { label: 'Discohesive intact single atypical epithelial cells', state: tri(hasSingle || hasLobular, hasStaghorn && hasBipolar && !hasLobular) },
          { label: 'Cell-block E-cadherin loss (lobular phenotype)', state: tri(ecadLost, myoPos) },
        ],
      },
    ],

    carcinoma_nst_highgrade: [
      {
        entity: 'Suspicious for invasive breast carcinoma',
        gradeLabel: 'IAC Yokohama C4 \u00b7 Suspicious (mandatory core biopsy)',
        isSelected: c === 'C4. Suspicious of malignancy' && str(v.suspDx) === 'Invasive breast carcinoma',
        atlasTarget: { fieldId: 'category', groupHeading: 'C4. Suspicious of malignancy' },
        choosePatch: {
          adequacy: str(v.adequacy) === 'Inadequate' ? 'Adequate, limited by low cellularity' : (str(v.adequacy) || 'Adequate, limited by low cellularity'),
          category: 'C4. Suspicious of malignancy',
          suspDx: 'Invasive breast carcinoma',
        },
        criteria: [
          { label: 'Crowded 3D clusters lacking myoepithelial cells or intact single atypical cells', state: tri(hasCrowded || hasSingle, hasStaghorn && hasBipolar && !hasSingle) },
          { label: 'Low cellularity or incomplete criteria falling short of C5', state: tri(str(v.adequacy) === 'Adequate, limited by low cellularity' || (hasSingle !== hasCrowded), false) },
          { label: 'Cell-block myoepithelial loss or GATA3 positivity', state: tri(myoLost || hasIhc('GATA3 positive'), myoPos) },
        ],
      },
      {
        entity: 'Breast carcinoma, no special type',
        gradeLabel: 'IAC Yokohama C5 \u00b7 Malignant (ROM 99\u2013100%)',
        isSelected: c === 'C5. Malignant' && str(v.malignantDx) === 'Breast carcinoma, no special type',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Breast carcinoma, no special type (NST)' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C5. Malignant',
          malignantDx: 'Breast carcinoma, no special type',
        },
        criteria: [
          { label: 'Crowded 3D clusters with loss of myoepithelial cells', state: tri(hasCrowded || myoLost, myoPos || (hasStaghorn && hasBipolar && !hasSingle)) },
          { label: 'Discohesive intact single malignant epithelial cells', state: tri(hasSingle, hasBipolar && !hasSingle) },
          { label: 'Nuclear pleomorphism, mitoses or necrosis', state: tri(hasPleo || hasMit || hasNec, hasLact && !hasSingle && !hasCrowded) },
        ],
      },
      {
        entity: 'Apocrine carcinoma',
        gradeLabel: 'IAC Yokohama C5 \u00b7 Malignant (ROM 99\u2013100%)',
        isSelected: c === 'C5. Malignant' && str(v.malignantDx) === 'Apocrine carcinoma',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Apocrine, medullary-like & metaplastic carcinomas' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C5. Malignant',
          malignantDx: 'Apocrine carcinoma',
        },
        criteria: [
          { label: 'Granular apocrine epithelial cells', state: tri(hasApocrine, false) },
          { label: 'Marked (>3x) nuclear pleomorphism & discohesive single cells', state: tri(hasPleo && hasSingle, hasApocrine && !hasPleo && !hasSingle && hasFoamy) },
          { label: 'Tumour necrosis or brisk mitotic figures', state: tri(hasNec || hasMit, myoPos) },
        ],
      },
      {
        entity: 'Metaplastic carcinoma',
        gradeLabel: 'IAC Yokohama C5 \u00b7 Malignant (check AE1/AE3, p63, SOX10)',
        isSelected: c === 'C5. Malignant' && str(v.malignantDx) === 'Metaplastic carcinoma',
        atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Apocrine, medullary-like & metaplastic carcinomas' },
        choosePatch: {
          adequacy: 'Adequate',
          category: 'C5. Malignant',
          malignantDx: 'Metaplastic carcinoma',
        },
        criteria: [
          { label: 'High-grade nuclear pleomorphism & malignant spindle/squamoid cells', state: tri(hasPleo && (hasAtypStroma || hasSingle), hasStaghorn && hasBipolar && !hasPleo) },
          { label: 'Necrosis and mitotic figures', state: tri(hasNec || hasMit, false) },
          { label: 'Triple-negative receptor profile (ER\u2212 / PR\u2212 / HER2\u2212)', state: tri(v.erStatus === 'Negative' && v.prStatus === 'Negative', v.erStatus === 'Positive') },
        ],
      },
    ],
  };

  return ALL_CARDS[groupId] || ALL_CARDS.fibroepithelial_spectrum;
}

function buildRecommendedWorkup(v = {}) {
  const c = str(v.category);
  const feats = arr(v.features);
  const has = (f) => feats.includes(f);
  const ihc = arr(v.breastFnaIhc);
  const hasIhc = (x) => ihc.includes(x);
  const cb = num(v.cellBlock) ?? 1;

  const recommendedIhc = [];
  const recommendedSpecial = [];
  const extraReasons = [];

  const addIhc = (...names) => {
    for (const n of names) if (!recommendedIhc.includes(n)) recommendedIhc.push(n);
  };
  const addSpecial = (...names) => {
    for (const n of names) if (!recommendedSpecial.includes(n)) recommendedSpecial.push(n);
  };

  const hasGranuloma = (c === 'C2. Benign' && v.benignDx === 'Granulomatous mastitis') || has('Epithelioid granulomas');
  if (hasGranuloma && !/\b(?:ZN|Ziehl|acid-fast|GMS|Grocott|Gram|Corynebacter)/i.test(v.ancillary || '')) {
    addSpecial('ZN', 'GMS', 'Gram');
  }

  if (cb > 0) {
    if (c === 'C3. Atypical') {
      const a = str(v.atypicalDx);
      if (a === 'Papillary neoplasm' && !hasIhc('p63 / SMMHC / calponin myoepithelial positive') && !hasIhc('p63 / SMMHC / calponin myoepithelial lost')) {
        addIhc('p63', 'Calponin', 'CK5/6', 'ER');
      } else if (
        (a === 'Proliferative epithelial lesion with mild atypia' || a === 'Radial scar / complex sclerosing lesion cannot be excluded')
        && !ihc.length
      ) {
        addIhc('p63', 'Calponin', 'SMA', 'CK5/6', 'ER');
      } else if (a === 'Mucinous lesion of uncertain nature') {
        addSpecial('Alcian blue / PAS');
        if (!hasIhc('GATA3 positive')) addIhc('GATA3', 'ER');
      }
    } else if (c === 'C4. Suspicious of malignancy') {
      const s = str(v.suspDx);
      if (s === 'Lobular carcinoma' && !hasIhc('E-cadherin lost (lobular phenotype)')) {
        addIhc('E-cadherin', 'p120', 'GATA3', 'ER');
      } else if (s === 'Papillary carcinoma' && !ihc.length) {
        addIhc('p63', 'Calponin', 'CK5/6', 'ER');
      } else if (!ihc.length && (!v.erStatus || v.erStatus === 'Not performed')) {
        addIhc('p63', 'Calponin', 'GATA3', 'ER', 'PR', 'HER2', 'Ki-67');
      }
    } else if (c === 'C5. Malignant') {
      const m = str(v.malignantDx) || 'Breast carcinoma, no special type';
      const receptorsUnrecorded = (!v.erStatus || v.erStatus === 'Not performed')
        && (!v.prStatus || v.prStatus === 'Not performed')
        && (!v.her2Ihc || v.her2Ihc === 'Not performed');

      if (m === 'Lymphoma') {
        if (!str(v.ancillary)) addIhc('CD20', 'CD3', 'Ki-67', 'AE1/AE3');
      } else if (m === 'Metastatic carcinoma') {
        if (!hasIhc('GATA3 positive') && !str(v.ancillary)) addIhc('GATA3', 'SOX10', 'ER', 'TTF-1', 'PAX8');
      } else {
        if (m === 'Invasive lobular carcinoma' && !hasIhc('E-cadherin lost (lobular phenotype)')) {
          addIhc('E-cadherin', 'p120');
        }
        if (m === 'Apocrine carcinoma' && !str(v.ancillary)) {
          addIhc('AR', 'GCDFP-15');
        }
        if ((m === 'Metaplastic carcinoma' || m === 'High-grade carcinoma with medullary-like features') && !str(v.ancillary)) {
          addIhc('AE1/AE3', 'p63', 'SOX10');
        }
        if (m === 'Papillary carcinoma' && !hasIhc('p63 / SMMHC / calponin myoepithelial lost')) {
          addIhc('p63', 'Calponin');
        }
        if (receptorsUnrecorded) {
          addIhc('ER', 'PR', 'HER2', 'Ki-67', 'GATA3');
        }
      }
      if (v.her2Ihc === '2+ (equivocal, DISH requested)') {
        extraReasons.push('Molecular');
      }
    }
  }

  return { recommendedIhc, recommendedSpecial, extraReasons };
}

/**
 * Pure diagnostic derivation for `breast_fna` across all 4 IAC Yokohama gates and 19 Matrix cards.
 */
export function deriveBreastFna(values = {}) {
  const v = values || {};
  const c = str(v.category) || 'C2. Benign';
  const adeq = str(v.adequacy) || 'Adequate';
  const pres = str(v.clinicalPresentation) || 'Solid mass / nodule';
  const feats = arr(v.features);
  const has = (f) => feats.includes(f);
  const ihc = arr(v.breastFnaIhc);
  const hasIhc = (x) => ihc.includes(x);

  const rec = deriveYokohamaRecommendation(v);
  const yokEntry = YOKOHAMA[c] || YOKOHAMA['C2. Benign'];
  const management = YOKOHAMA_MANAGEMENT[c] || YOKOHAMA_MANAGEMENT['C2. Benign'];
  const matchedMatrixGroup = matchMatrixGroupForValues(v, rec.group);

  // ---------- Gate 1: IAC Yokohama Adequacy & Three Exceptions ----------
  const hasAnyAtypia = [
    'Discohesive intact single atypical epithelial cells',
    'High-grade nuclear pleomorphism',
    'Crowded three-dimensional clusters with loss of myoepithelial cells',
    'Small uniform cells in single-file chains with intracytoplasmic lumina',
    'Delicate branching capillaries traversing mucin',
  ].some(has);

  const c1CystViolation = c.startsWith('C1.')
    && pres === 'Cystic lesion (resolved post-aspiration)'
    && (has('Foamy macrophages and proteinaceous cyst fluid') || has('Apocrine metaplastic sheets'));
  const c1InflamViolation = c.startsWith('C1.')
    && pres === 'Inflammatory / subareolar mass'
    && (
      has('Acute inflammatory exudate (neutrophils)')
      || has('Lipid-laden macrophages and multinucleated giant cells (fat necrosis)')
      || has('Epithelioid granulomas')
    );
  const c1AtypiaViolation = c.startsWith('C1.') && hasAnyAtypia;
  const adeqMismatch = (adeq === 'Inadequate' && !c.startsWith('C1.')) || (c.startsWith('C1.') && adeq !== 'Inadequate');

  const gate1Settled = Boolean(adeq)
    && !adeqMismatch
    && !c1CystViolation
    && !c1InflamViolation
    && !c1AtypiaViolation;

  let gate1Summary = `${pres} \u00b7 Adequacy: ${adeq}`;
  if (c1AtypiaViolation) {
    gate1Summary += ' \u2014 Yokohama override: cytological atypia is ticked, so C1 is prohibited (reclassify as C3, C4 or C5).';
  } else if (c1CystViolation) {
    gate1Summary += ' \u2014 Yokohama override: resolved cyst with macrophages/apocrine cells qualifies as C2 Benign.';
  } else if (c1InflamViolation) {
    gate1Summary += ' \u2014 Yokohama override: inflammatory / fat-necrosis findings explaining the mass qualify as C2 Benign.';
  } else if (adeqMismatch) {
    gate1Summary += ` \u2014 Adequacy (${adeq}) conflicts with ${yokEntry.code}; align adequacy and category.`;
  } else if (c.startsWith('C1.')) {
    gate1Summary += ` (${str(v.inadequacyReason) || 'paucicellular aspirate'}) \u2014 C1 settled.`;
  }

  const gate1 = {
    id: 'yokohama_adequacy_exceptions',
    title: 'Gate 1 \u00b7 IAC Yokohama Adequacy & Three Exceptions',
    state: gate1Settled ? 'settled' : 'next',
    summary: gate1Summary,
    rule: 'Baseline adequacy for a solid breast mass is >= 7 well-preserved epithelial tissue fragments (>= 20 cells each), EXCEPT three mandatory IAC Yokohama overrides: (1) resolved cyst with foamy macrophages / apocrine sheets -> C2 Benign; (2) mastitis / abscess, fat necrosis or granuloma explaining the lesion -> C2 Benign; (3) ANY cytological atypia -> NEVER C1 (assign C3, C4 or C5).',
    quickField: 'adequacy',
    alwaysShowQuickField: true,
    jumpField: 'adequacy',
    quickPills: [
      {
        id: 'bfna_g1_solid_adeq',
        label: 'Solid mass (>=7 fragments \u2192 Adequate)',
        title: 'Mark solid mass aspirate as Adequate',
        active: pres === 'Solid mass / nodule' && adeq === 'Adequate' && !c.startsWith('C1.'),
        patch: {
          clinicalPresentation: 'Solid mass / nodule',
          adequacy: 'Adequate',
          ...(c.startsWith('C1.') ? { category: 'C2. Benign' } : {}),
        },
        getPatch: (curV) => ({
          clinicalPresentation: 'Solid mass / nodule',
          adequacy: 'Adequate',
          ...(str(curV?.category).startsWith('C1.') ? { category: 'C2. Benign' } : {}),
        }),
        toast: 'Solid mass: Adequate',
      },
      {
        id: 'bfna_g1_resolved_cyst_c2',
        label: 'Resolved cyst + macrophages \u2192 C2',
        title: 'Apply Yokohama Exception 1: simple cyst resolved post-aspiration with foamy macrophages -> C2 Benign',
        active: pres === 'Cystic lesion (resolved post-aspiration)' && c === 'C2. Benign' && has('Foamy macrophages and proteinaceous cyst fluid'),
        patch: toggleBreastFeaturePatch(v, ['Foamy macrophages and proteinaceous cyst fluid'], {
          clinicalPresentation: 'Cystic lesion (resolved post-aspiration)',
          adequacy: 'Adequate',
          category: 'C2. Benign',
          benignDx: 'Benign cyst contents',
        }),
        getPatch: (curV) => ({
          clinicalPresentation: 'Cystic lesion (resolved post-aspiration)',
          adequacy: 'Adequate',
          category: 'C2. Benign',
          benignDx: 'Benign cyst contents',
          features: BREAST_FNA_FEATURE_ORDER.filter((f) => f === 'Foamy macrophages and proteinaceous cyst fluid' || arr(curV?.features).includes(f)),
        }),
        toast: 'Resolved cyst -> C2 Benign',
      },
      {
        id: 'bfna_g1_abscess_c2',
        label: 'Abscess / inflammatory mass \u2192 C2',
        title: 'Apply Yokohama Exception 2: acute suppurative mastitis / breast abscess explaining mass -> C2 Benign',
        active: pres === 'Inflammatory / subareolar mass' && c === 'C2. Benign' && has('Acute inflammatory exudate (neutrophils)'),
        patch: {
          clinicalPresentation: 'Inflammatory / subareolar mass',
          adequacy: 'Adequate',
          category: 'C2. Benign',
          benignDx: 'Acute mastitis / breast abscess',
          features: BREAST_FNA_FEATURE_ORDER.filter((f) => f === 'Acute inflammatory exudate (neutrophils)' || feats.includes(f)),
        },
        getPatch: (curV) => ({
          clinicalPresentation: 'Inflammatory / subareolar mass',
          adequacy: 'Adequate',
          category: 'C2. Benign',
          benignDx: 'Acute mastitis / breast abscess',
          features: BREAST_FNA_FEATURE_ORDER.filter((f) => f === 'Acute inflammatory exudate (neutrophils)' || arr(curV?.features).includes(f)),
        }),
        toast: 'Inflammatory mass -> C2 Benign',
      },
      {
        id: 'bfna_g1_c1_paucicellular',
        label: 'Solid mass <7 fragments \u2192 C1',
        title: 'Mark paucicellular solid-mass aspirate without atypia as C1 Insufficient / inadequate',
        active: c === 'C1. Insufficient / inadequate' && adeq === 'Inadequate',
        patch: {
          clinicalPresentation: 'Solid mass / nodule',
          adequacy: 'Inadequate',
          inadequacyReason: 'Fewer than seven epithelial tissue fragments in a solid mass',
          category: 'C1. Insufficient / inadequate',
          features: [],
        },
        getPatch: () => ({
          clinicalPresentation: 'Solid mass / nodule',
          adequacy: 'Inadequate',
          inadequacyReason: 'Fewer than seven epithelial tissue fragments in a solid mass',
          category: 'C1. Insufficient / inadequate',
          features: [],
        }),
        toast: 'C1 Insufficient / inadequate',
      },
    ],
    atlasTarget: { fieldId: 'category', groupHeading: 'C1. Insufficient / inadequate' },
    source: SRC.yokohama,
  };

  // ---------- Gate 2: Myoepithelial Bipolar Nuclei, Cohesion & Stroma ----------
  const c2MalignantConflict = c.startsWith('C2.') && (
    has('Discohesive intact single atypical epithelial cells')
    || has('Crowded three-dimensional clusters with loss of myoepithelial cells')
    || has('Hypercellular stromal fragments with stromal atypia')
    || has('Branching papillary fronds with fibrovascular cores')
    || hasIhc('p63 / SMMHC / calponin myoepithelial lost')
  );
  const c5FaFalsePositive = c.startsWith('C5.')
    && has('Cohesive monolayered / staghorn ductal sheets')
    && has('Numerous bare bipolar oval myoepithelial nuclei')
    && !has('Discohesive intact single atypical epithelial cells')
    && !has('High-grade nuclear pleomorphism');

  const gate2Settled = (c.startsWith('C1.') && gate1Settled)
    || (feats.length > 0 && !c2MalignantConflict && !c5FaFalsePositive);

  const gate2AtlasHeading = has('Branching papillary fronds with fibrovascular cores')
    ? 'Branching papillary fronds with fibrovascular cores'
    : (has('Discohesive intact single atypical epithelial cells') || has('Crowded three-dimensional clusters with loss of myoepithelial cells'))
      ? 'Discohesive intact single malignant cells & loss of myoepithelial cells'
      : 'Staghorn sheets, bare bipolar nuclei & fibromyxoid stroma';

  const gate2Summary = c5FaFalsePositive
    ? 'False-positive alert: staghorn cohesive sheets + numerous bare bipolar nuclei without single intact malignant cells strongly favour C2 Fibroadenoma.'
    : c2MalignantConflict
      ? 'Category conflict: atypical stroma, papillary fronds or loss of cohesion/myoepithelium recorded under C2 Benign — review for C3/C4/C5.'
      : feats.length
        ? `Recorded features (${feats.length}): ${feats.slice(0, 3).join('; ')}${feats.length > 3 ? ` (+${feats.length - 3} more)` : ''}.`
        : 'Tick epithelial cohesion, bare bipolar myoepithelial nuclei and stromal pattern below.';

  const gate2 = {
    id: 'myoepithelial_cohesion_gate',
    title: 'Gate 2 \u00b7 Myoepithelial Bipolar Nuclei, Cohesion & Stroma',
    state: gate2Settled ? 'settled' : 'next',
    summary: gate2Summary,
    rule: 'Myoepithelial & cohesion discriminator: Staghorn monolayered sheets + numerous bare bipolar oval nuclei + fibromyxoid stroma = C2 Fibroadenoma (vs hypercellular atypical stroma = C3/C4 Cellular fibroepithelial / Phyllodes). Branching papillary fronds with fibrovascular cores = C3 Papillary neoplasm. Crowded 3D clusters with loss of myoepithelial cells + discohesive INTACT single epithelial cells (cytoplasm retained) = C4/C5 Carcinoma.',
    jumpField: 'features',
    quickPills: [
      makeFeaturePill(v, 'bfna_f_staghorn', 'Cohesive monolayered / staghorn ductal sheets', 'Staghorn sheets', 'Toggle cohesive monolayered / staghorn ductal sheets'),
      makeFeaturePill(v, 'bfna_f_bipolar', 'Numerous bare bipolar oval myoepithelial nuclei', 'Bare bipolar nuclei', 'Toggle numerous bare bipolar oval myoepithelial nuclei'),
      makeFeaturePill(v, 'bfna_f_stroma_bland', 'Fibromyxoid stromal fragments', 'Fibromyxoid stroma', 'Toggle hypocellular fibromyxoid stromal fragments (fibroadenoma)'),
      makeFeaturePill(v, 'bfna_f_stroma_atyp', 'Hypercellular stromal fragments with stromal atypia', 'Hypercellular atypical stroma', 'Toggle hypercellular stromal fragments with stromal atypia (phyllodes screen)'),
      makeFeaturePill(v, 'bfna_f_papillary', 'Branching papillary fronds with fibrovascular cores', 'Papillary fronds', 'Toggle branching papillary fronds with fibrovascular cores (C3 papillary)'),
      makeFeaturePill(v, 'bfna_f_crowded', 'Crowded three-dimensional clusters with loss of myoepithelial cells', '3D clusters (myoep lost)', 'Toggle crowded three-dimensional clusters with loss of myoepithelial cells'),
      makeFeaturePill(v, 'bfna_f_intact_single', 'Discohesive intact single atypical epithelial cells', 'Intact single atypical cells', 'Toggle discohesive intact single atypical epithelial cells (carcinoma hallmark)'),
    ],
    atlasTarget: { fieldId: 'features', groupHeading: gate2AtlasHeading },
    source: SRC.yokohama,
  };

  // ---------- Gate 3: IAC Yokohama Pitfall Traps & Derived Tier ----------
  const curSubDx = c.startsWith('C2.')
    ? str(v.benignDx)
    : c.startsWith('C3.')
      ? str(v.atypicalDx)
      : c.startsWith('C4.')
        ? str(v.suspDx)
        : c.startsWith('C5.')
          ? str(v.malignantDx)
          : 'Insufficient / inadequate';

  const tierMatchesDerived = c === rec.category && (!rec.subField || curSubDx === rec.subDx);
  const c2PitfallConflict = c.startsWith('C2.') && (
    has('Delicate branching capillaries traversing mucin')
    || has('Small uniform cells in single-file chains with intracytoplasmic lumina')
    || has('High-grade nuclear pleomorphism')
  );
  const c5LactationalConflict = c.startsWith('C5.')
    && has('Fragile vacuolated cytoplasm with lipid-rich background (lactational)')
    && !has('Discohesive intact single atypical epithelial cells')
    && !has('Crowded three-dimensional clusters with loss of myoepithelial cells');

  const gate3Settled = Boolean(c) && !c2PitfallConflict && !c5LactationalConflict && !c5FaFalsePositive && !adeqMismatch;

  const derivedPatch = {
    adequacy: rec.adequacy,
    category: rec.category,
    ...(rec.subField ? { [rec.subField]: rec.subDx } : {}),
  };

  const gate3Pills = [
    makeFeaturePill(
      v,
      'bfna_f_mucin_vessels',
      ['Abundant extracellular mucin', 'Delicate branching capillaries traversing mucin'],
      'Mucin + chicken-wire vessels',
      'Toggle abundant extracellular mucin + delicate branching capillaries (mucinous carcinoma trap)'
    ),
    makeFeaturePill(
      v,
      'bfna_f_lobular',
      'Small uniform cells in single-file chains with intracytoplasmic lumina',
      'Single-file + lumina (Lobular)',
      'Toggle small uniform cells in single-file chains with intracytoplasmic lumina (classic ILC trap)'
    ),
    makeFeaturePill(
      v,
      'bfna_f_apocrine',
      'Apocrine metaplastic sheets',
      'Apocrine sheets',
      'Toggle cohesive apocrine metaplastic sheets'
    ),
    makeFeaturePill(
      v,
      'bfna_f_lactational',
      'Fragile vacuolated cytoplasm with lipid-rich background (lactational)',
      'Lactational lipid background',
      'Toggle secretory vacuolated cytoplasm in frothy lipid background (lactational false-positive trap)'
    ),
    makeFeaturePill(
      v,
      'bfna_f_granuloma',
      'Epithelioid granulomas',
      'Granulomas (ZN/GMS/Gram)',
      'Toggle epithelioid granulomas (queues ZN, GMS and Gram special stains)'
    ),
    {
      id: 'bfna_apply_derived_tier',
      label: tierMatchesDerived
        ? `\u2713 Derived tier active (${YOKOHAMA[rec.category]?.code || 'C2'})`
        : `Apply derived Yokohama tier (${YOKOHAMA[rec.category]?.code || 'C2'}: ${rec.subDx})`,
      title: rec.rationale,
      active: tierMatchesDerived,
      patch: derivedPatch,
      getPatch: (curV) => {
        const nextRec = deriveYokohamaRecommendation(curV || {});
        return {
          adequacy: nextRec.adequacy,
          category: nextRec.category,
          ...(nextRec.subField ? { [nextRec.subField]: nextRec.subDx } : {}),
        };
      },
      toast: `Applied ${YOKOHAMA[rec.category]?.code || 'C2'}: ${rec.subDx}`,
    },
  ];

  const gate3Summary = c2PitfallConflict
    ? `False-negative trap alert: chicken-wire vessels in mucin, single-file lobular chains or high-grade pleomorphism ticked under C2 — derived tier is ${YOKOHAMA[rec.category]?.code}: ${rec.subDx}.`
    : c5LactationalConflict
      ? 'False-positive trap alert: lactational secretory epithelium can show prominent single nucleoli without malignancy — verify true dyscohesion before C5.'
      : `Selected: ${yokEntry.code} (${currentActiveEntityLabel(v)}) \u00b7 Derived: ${YOKOHAMA[rec.category]?.code || 'C2'} (${rec.subDx}) \u2014 ${rec.rationale}.`;

  const gate3AtlasHeading = c.startsWith('C1.')
    ? 'C1. Insufficient / inadequate'
    : c.startsWith('C2.')
      ? 'C2. Benign'
      : c.startsWith('C3.')
        ? 'C3. Atypical'
        : c.startsWith('C4.')
          ? 'C4. Suspicious of malignancy'
          : 'C5. Malignant';

  const gate3 = {
    id: 'yokohama_pitfall_traps',
    title: 'Gate 3 \u00b7 IAC Yokohama False-Positive & False-Negative Traps',
    state: gate3Settled ? 'settled' : 'next',
    summary: gate3Summary,
    rule: 'Five high-risk traps: (1) Abundant mucin + delicate branching ("chicken-wire") capillaries = C4/C5 Mucinous carcinoma; (2) Small uniform cells in single-file chains / targetoid intracytoplasmic lumina = C4/C5 Lobular carcinoma; (3) Uniform apocrine sheets = C2 vs >3x pleomorphic necrotic apocrine cells = C5 Apocrine carcinoma; (4) Lactational prominent nucleoli in lipid-rich background = C2 false-positive trap; (5) Granulomatous mastitis = screen cell block with ZN, GMS & Gram (Corynebacterium).',
    quickField: 'category',
    alwaysShowQuickField: true,
    jumpField: 'category',
    quickPills: gate3Pills,
    atlasTarget: { fieldId: 'category', groupHeading: gate3AtlasHeading },
    source: SRC.whoCyto,
  };

  // ---------- Gate 4: Cell-Block Myoepithelial / Receptor IHC & Yokohama ROM ----------
  const workup = buildRecommendedWorkup(v);
  const cbCount = num(v.cellBlock) ?? 1;
  const hasReceptorRecorded = ['erStatus', 'prStatus', 'her2Ihc'].some((k) => v[k] && v[k] !== 'Not performed')
    || num(v.ki67Pct) !== null;

  const gate4Settled = c.startsWith('C1.')
    || (c.startsWith('C2.') && workup.recommendedSpecial.length === 0)
    || cbCount === 0
    || ihc.length > 0
    || hasReceptorRecorded
    || Boolean(str(v.ancillary));

  const bioSummaryBits = [`${yokEntry.code} ROM ${yokEntry.rom}`, management];
  if (ihc.length) bioSummaryBits.push(`IHC: ${ihc.join(', ')}`);
  const recSummary = [
    v.erStatus && v.erStatus !== 'Not performed' ? `ER ${v.erStatus}` : '',
    v.prStatus && v.prStatus !== 'Not performed' ? `PR ${v.prStatus}` : '',
    v.her2Ihc && v.her2Ihc !== 'Not performed' ? `HER2 ${v.her2Ihc}` : '',
    num(v.ki67Pct) !== null ? `Ki-67 ${num(v.ki67Pct)}%` : '',
  ].filter(Boolean);
  if (recSummary.length) bioSummaryBits.push(recSummary.join(' / '));

  const gate4 = {
    id: 'cellblock_biomarkers_rom',
    title: 'Gate 4 \u00b7 Cell-Block Myoepithelial / Receptor IHC & Yokohama ROM',
    state: gate4Settled ? 'settled' : 'next',
    summary: bioSummaryBits.join(' \u00b7 '),
    rule: 'QMH cell-block panel & triple assessment: p63, Calponin and SMA evaluate myoepithelial retention; CK5/6 separates mosaic UDH from clonal negative ADH/low-grade DCIS; E-cadherin and p120 confirm lobular lineage; GATA3, SOX10, ER, PR, HER2 and Ki-67 support mammary lineage and receptor profiling when core needle biopsy is unavailable.',
    jumpField: 'breastFnaIhc',
    quickPills: [
      makeIhcPill(
        v,
        'bfna_ihc_myo_pos',
        'p63 / SMMHC / calponin myoepithelial positive',
        ['p63 / SMMHC / calponin myoepithelial lost'],
        'p63 / Myoep +',
        'Toggle retained myoepithelial staining on cell block (p63 / SMMHC / calponin)'
      ),
      makeIhcPill(
        v,
        'bfna_ihc_myo_lost',
        'p63 / SMMHC / calponin myoepithelial lost',
        ['p63 / SMMHC / calponin myoepithelial positive'],
        'p63 / Myoep lost',
        'Toggle loss of myoepithelial staining on cell block'
      ),
      makeIhcPill(
        v,
        'bfna_ihc_ck56_mosaic',
        'CK5/6 mosaic pattern (UDH)',
        ['CK5/6 clonal negative (atypical / low-grade neoplastic)'],
        'CK5/6 mosaic (UDH)',
        'Toggle heterogeneous mosaic CK5/6 pattern supporting benign UDH'
      ),
      makeIhcPill(
        v,
        'bfna_ihc_ck56_neg',
        'CK5/6 clonal negative (atypical / low-grade neoplastic)',
        ['CK5/6 mosaic pattern (UDH)'],
        'CK5/6 clonal \u2212',
        'Toggle clonal loss of CK5/6 in proliferative epithelial cells'
      ),
      makeIhcPill(
        v,
        'bfna_ihc_ecad_lost',
        'E-cadherin lost (lobular phenotype)',
        [],
        'E-cadherin lost',
        'Toggle loss of membranous E-cadherin expression (lobular phenotype)'
      ),
      makeIhcPill(
        v,
        'bfna_ihc_gata3',
        'GATA3 positive',
        [],
        'GATA3 +',
        'Toggle GATA3 nuclear positivity on cell block'
      ),
      makeSelectPill(v, 'erStatus', 'Positive', 'Not performed', 'ER +', 'Set cell-block ER to Positive'),
      makeSelectPill(v, 'erStatus', 'Negative', 'Not performed', 'ER \u2212', 'Set cell-block ER to Negative'),
      makeSelectPill(v, 'prStatus', 'Positive', 'Not performed', 'PR +', 'Set cell-block PR to Positive'),
      makeSelectPill(v, 'prStatus', 'Negative', 'Not performed', 'PR \u2212', 'Set cell-block PR to Negative'),
      makeSelectPill(v, 'her2Ihc', '1+ (negative)', 'Not performed', 'HER2 1+ (\u2212)', 'Set cell-block HER2 IHC to 1+ (negative)'),
      makeSelectPill(v, 'her2Ihc', '2+ (equivocal, DISH requested)', 'Not performed', 'HER2 2+ (DISH)', 'Set cell-block HER2 IHC to 2+ (equivocal, DISH requested)'),
      makeSelectPill(v, 'her2Ihc', '3+ (positive)', 'Not performed', 'HER2 3+ (+)', 'Set cell-block HER2 IHC to 3+ (positive)'),
    ],
    atlasTarget: { fieldId: 'category', groupHeading: 'Cell-block myoepithelial & receptor immunohistochemistry' },
    source: SRC.qmhMarkers,
  };

  const nextBits = [];
  if (!gate1Settled) nextBits.push('Resolve IAC Yokohama adequacy / C1 exception conflict');
  if (workup.recommendedIhc.length) nextBits.push(`QMH cell-block IHC: ${workup.recommendedIhc.join(', ')}`);
  if (workup.recommendedSpecial.length) nextBits.push(`Special stains: ${workup.recommendedSpecial.join(', ')}`);
  if (v.her2Ihc === '2+ (equivocal, DISH requested)') nextBits.push('Reflex HER2 dual ISH requested');
  if (!nextBits.length && (c.startsWith('C3.') || c.startsWith('C4.'))) {
    nextBits.push('Recommend USG-guided core needle biopsy & triple-assessment correlation');
  }
  const nextTest = nextBits.join(' \u00b7 ');

  const headline = `${yokEntry.code} ${yokEntry.name} \u00b7 ${currentActiveEntityLabel(v)} (ROM ${yokEntry.rom})`;
  const derivationBasis = tierMatchesDerived
    ? `${rec.rationale} \u00b7 ${management}`
    : `Working tier ${yokEntry.code} differs from cytomorphology-derived ${YOKOHAMA[rec.category]?.code}: ${rec.subDx}`;

  return {
    category: c,
    yokohamaCode: yokEntry.code,
    rom: yokEntry.rom,
    management,
    derivedRecommendation: rec,
    tierMatchesDerived,
    matchedMatrixGroup,
    funnelSteps: [gate1, gate2, gate3, gate4],
    discriminatorCards: buildBreastFnaMatrixCards(matchedMatrixGroup, v),
    recommendedIhc: workup.recommendedIhc,
    recommendedSpecial: workup.recommendedSpecial,
    recommendedMol: [],
    extraReasons: workup.extraReasons,
    headline,
    nextTest,
    derivationBasis,
  };
}

/**
 * Build the normalised `view` model consumed by `src/algodrawer.js` (`renderAlgoDrawer`).
 */
export function buildBreastFnaAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveBreastFna(v);

  const contextPills = [`${d.yokohamaCode} (ROM ${d.rom})`];
  if (v.side && v.side !== 'Not stated') contextPills.push(`${v.side} breast`);
  if (num(v.cellBlock) > 0) contextPills.push(`Cell block (${num(v.cellBlock)})`);

  const groupIds = BREAST_FNA_MATRIX_GROUPS.map((g) => g.id);
  const requestedGroup = drawerState.matrixGroup || drawerState.matrixFamily || '';
  const activeMatrixGroup = groupIds.includes(requestedGroup) ? requestedGroup : d.matchedMatrixGroup;

  const matrixCards = activeMatrixGroup === d.matchedMatrixGroup
    ? d.discriminatorCards
    : buildBreastFnaMatrixCards(activeMatrixGroup, v);

  const stripPills = [
    {
      text: `${d.yokohamaCode} \u00b7 ROM ${d.rom}`,
      cls: d.yokohamaCode === 'C5' || d.yokohamaCode === 'C4' ? 'cns-stage-pill is-prelim' : 'cns-comp-pill',
    },
  ];
  if (v.erStatus === 'Positive' || v.erStatus === 'Negative') {
    stripPills.push({
      text: `ER ${v.erStatus === 'Positive' ? '+' : '\u2212'}`,
      cls: 'cns-grade-pill',
    });
  }
  if (v.her2Ihc && v.her2Ihc !== 'Not performed') {
    stripPills.push({
      text: `HER2 ${v.her2Ihc.split(' ')[0]}`,
      cls: 'cns-comp-pill',
    });
  }

  const allHoldStains = [...d.recommendedIhc, ...d.recommendedSpecial];
  const derivedPatch = {
    adequacy: d.derivedRecommendation.adequacy,
    category: d.derivedRecommendation.category,
    ...(d.derivedRecommendation.subField ? { [d.derivedRecommendation.subField]: d.derivedRecommendation.subDx } : {}),
  };

  return {
    rawDerivation: d,
    badge: 'IAC Yokohama Breast FNA',
    title: `${d.yokohamaCode}: ${currentActiveEntityLabel(v)}`,
    contextPills,
    stripAriaLabel: 'IAC Yokohama breast FNA algorithmic summary',
    stripTitle: d.headline,
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    funnelSteps: d.funnelSteps,
    matrixGroups: BREAST_FNA_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.title,
      matched: grp.id === d.matchedMatrixGroup,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'IAC Yokohama / WHO Breast Cytopathology Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: !d.tierMatchesDerived,
      overrideBadge: `Derived: ${YOKOHAMA[d.derivedRecommendation.category]?.code || 'C2'}`,
      clearLabel: 'Apply derived tier',
      clearTitle: `Align form category with cytomorphology-derived ${YOKOHAMA[d.derivedRecommendation.category]?.code}: ${d.derivedRecommendation.subDx}`,
      clearPatch: derivedPatch,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: `Put part on Hold and queue recommended QMH cell-block stains (${allHoldStains.join(', ') || 'work-up'})`,
        recommendedIhc: d.recommendedIhc,
        recommendedSpecial: d.recommendedSpecial,
        recommendedMol: d.recommendedMol,
        extraReasons: d.extraReasons,
      },
    },
  };
}

/**
 * Render the Layout-B Slide-over Algorithm Drawer for `breast_fna`.
 */
export function renderBreastFnaAlgoDrawer(container, ctx = {}) {
  const view = ctx.view || buildBreastFnaAlgoView(ctx.part?.values || {}, ctx.drawerState || {});
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ctx.onChooseMatrixEntity || ((card) => {
      if (card?.choosePatch && ctx.onApplyPatch) ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
    }),
    onClearOverrides: ctx.onClearOverrides || ((clearPatch) => {
      if (clearPatch && ctx.onApplyPatch) ctx.onApplyPatch(clearPatch, 'Applied derived IAC Yokohama tier');
    }),
    onQueueHold: (hold, rawD) => {
      if (ctx.onQueueHold) ctx.onQueueHold(hold, rawD);
      else if (ctx.onQueueHoldAndPrelim) ctx.onQueueHoldAndPrelim(rawD);
    },
  });
}
