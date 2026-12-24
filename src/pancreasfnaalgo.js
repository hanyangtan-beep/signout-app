/**
 * Pure, zero-DOM WHO 2023 Pancreaticobiliary Cytopathology Diagnostic Algorithm &
 * Multimodal Cyst / Solid / Brushing Workstation Engine (`src/pancreasfnaalgo.js`).
 *
 * Powers `pancreas_biliary_fna` (`schemas/pancreas_biliary_fna.json`) inside the shared
 * Layout-B Slide-over Algorithm Drawer (`src/algodrawer.js`):
 *   - Gate 1 (`route_adequacy_contamination`): Sampling route (transgastric vs transduodenal vs ERCP),
 *     GI mucosal contamination filter, solid-mass normal acinar trap, & biliary stent reactive atypia.
 *   - Gate 2 (`cyst_chemistry_or_solid_arch`): Dynamic Cystic arm (CEA >= 192 ng/ml, glucose < 50 mg/dl,
 *     amylase >= 250 U/L, string sign, KRAS/GNAS/VHL/CTNNB1) vs Solid / Brushing arm (drunken honeycomb +
 *     4:1 anisonucleosis + single cells vs plasmacytoid PanNET vs myxoid papillary SPN vs acinar).
 *   - Gate 3 (`pan_low_vs_pan_high_who2023`): WHO 2023 IV. PaN-low vs V. PaN-high (< 12 um high-N:C,
 *     necrosis, TP53/SMAD4/CDKN2A), WHO 2023 placement of Serous cystadenoma in II. Benign and
 *     PanNET / SPN in VII. Malignant, plus 1-click `Apply derived WHO 2023 tier` pill.
 *   - Gate 4 (`cellblock_ki67_hold`): Atomic cell-block IHC toggles (`pbIhc`), live WHO PanNET G1/G2/G3
 *     derivation from `ki67Pct`, and QMH-grounded pending stain & molecular `Queue Hold`.
 *   - 5-Group Live Discriminator Matrix (`PANCREAS_FNA_MATRIX_GROUPS`, 22 entities with +1/-1/0 criteria).
 *
 * Strictly panel-safe: textbook cut-offs, citations, and exclusion rules stay inside this engine
 * and never print into the released diagnostic report.
 */

import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export { resolveAtlasTarget };

export const WHO_CAT = Object.freeze({
  I: 'I. Insufficient / inadequate / non-diagnostic',
  II: 'II. Benign / negative for malignancy',
  III: 'III. Atypical',
  IV: 'IV. Pancreaticobiliary neoplasm, low-risk / low-grade (PaN-low)',
  V: 'V. Pancreaticobiliary neoplasm, high-risk / high-grade (PaN-high)',
  VI: 'VI. Suspicious for malignancy',
  VII: 'VII. Malignant',
});

export const PB_FEATURE_ORDER = Object.freeze([
  'Thick colloid-like extracellular mucin',
  'Thin wispy mucin (possible gastric contaminant)',
  'Mucinophages',
  'Gastric foveolar / duodenal brush-border epithelium (contaminant)',
  'Benign honeycomb ductal sheets',
  'Benign acinar grape-like clusters',
  'Glycogen-rich cuboidal clear cells',
  'Yellow hematoidin pigment and histiocytes',
  'Drunken honeycomb sheets with loss of polarity',
  'Anisonucleosis (4:1 or greater nuclear size variation)',
  'Single intact malignant cells',
  'Small high-N:C atypical epithelial cells (<12 um)',
  'Irregular nuclear membranes',
  'Coarse chromatin or parachromatin clearing',
  'Plasmacytoid cells with salt-and-pepper chromatin',
  'Branching papillary fronds with myxoid fibrovascular stalks',
  'Nuclear grooves',
  'Necrosis',
  'Mitoses',
]);

export const PB_IHC_ORDER = Object.freeze([
  'SMAD4 (DPC4) loss',
  'p53 aberrant (overexpression or null)',
  'INSM1 / synaptophysin / chromogranin A positive',
  'Beta-catenin nuclear positive (with CD10 / LEF1)',
  'Trypsin / BCL10 positive',
  'IgG4-rich plasma cells',
  'CD68 / CD8 littoral-cell positive (accessory spleen)',
]);

export const PANCREAS_FNA_MATRIX_GROUPS = Object.freeze([
  {
    id: 'benign_pancreatitis_spleen',
    label: 'Benign, pancreatitis & accessory spleen',
    shortLabel: 'Benign & Pancreatitis',
    title: 'Normal ductal/acinar parenchyma, acute fat necrosis, chronic & autoimmune pancreatitis, and intrapancreatic accessory spleen',
  },
  {
    id: 'non_mucinous_cysts',
    label: 'Non-mucinous cysts & GI contamination',
    shortLabel: 'Non-mucinous & Contam',
    title: 'Gastrointestinal mucosal contamination (Cat I), pancreatic pseudocyst, serous cystadenoma (WHO Cat II) & lymphoepithelial cyst',
  },
  {
    id: 'mucinous_pan_low_high',
    label: 'Mucinous cysts & PaN-low vs PaN-high',
    shortLabel: 'PaN-low & PaN-high',
    title: 'Low-grade vs high-grade IPMN, MCN & biliary intraductal dysplasia / IPNB (WHO Categories IV & V)',
  },
  {
    id: 'ductal_biliary_carcinoma',
    label: 'PDAC, cholangiocarcinoma & indeterminate',
    shortLabel: 'PDAC & Biliary Ca',
    title: 'WHO Category III atypical / stent-reactive, Category VI suspicious, ductal adenocarcinoma & cholangiocarcinoma',
  },
  {
    id: 'neuroendocrine_spn_acinar',
    label: 'PanNET, PanNEC, SPN & acinar carcinoma',
    shortLabel: 'PanNET, SPN & Acinar',
    title: 'Pancreatic neuroendocrine tumour (G1-G3), PanNEC, solid pseudopapillary neoplasm & acinar cell carcinoma (WHO Category VII)',
  },
]);

export const SRC = Object.freeze({
  whoPb: {
    label: 'WHO 2023 Pancreaticobiliary Cytopathology',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9884733/',
  },
  cystMol: {
    label: 'Pancreatic Cyst Multimodal Triage',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9535403/',
  },
  qmhNet: {
    label: 'QMH Endocrine-Pancreas-NET',
    url: 'https://awiloqmh.github.io/CancerReportingTemplate/Endocrine-Pancreas-NET.html',
  },
});

const str = (x) => String(x ?? '').trim();
const arr = (x) => (Array.isArray(x) ? x.filter(Boolean) : (x ? [x] : []));
const num = (x) => {
  const s = str(x);
  if (!s) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

export function pancreasFnaAlgoSupported(schemaOrId) {
  const id = typeof schemaOrId === 'string' ? schemaOrId : schemaOrId?.id;
  return id === 'pancreas_biliary_fna';
}

export function isCysticLesion(v = {}) {
  return v.lesionType === 'Cystic lesion' || v.specimenType === 'Pancreatic cyst fluid (EUS-FNA)';
}

export function isDuctalBrushing(v = {}) {
  return (
    v.lesionType === 'Ductal stricture / brushing'
    || v.specimenType === 'Bile duct brushing'
    || v.specimenType === 'Pancreatic duct brushing'
  );
}

/** Toggle an option inside a canonical multiselect array (`features` or `pbIhc`), preserving schema order. */
export function togglePbMultiPatch(values = {}, fieldId, option, canonicalOrder = [], extraPatch = {}) {
  const cur = new Set(arr(values?.[fieldId]));
  if (cur.has(option)) cur.delete(option);
  else cur.add(option);
  const ordered = canonicalOrder.length
    ? canonicalOrder.filter((x) => cur.has(x))
    : [...cur];
  return { ...extraPatch, [fieldId]: ordered };
}

function makeMultiTogglePill(v, fieldId, option, order, label, title, extraPatch = {}) {
  const active = arr(v[fieldId]).includes(option);
  return {
    id: `tog_${fieldId}_${label.replace(/[^a-z0-9]+/gi, '_')}`,
    label,
    title,
    active,
    patch: togglePbMultiPatch(v, fieldId, option, order, active ? {} : extraPatch),
    getPatch: (curV) => {
      const curActive = arr(curV?.[fieldId]).includes(option);
      return togglePbMultiPatch(curV, fieldId, option, order, curActive ? {} : extraPatch);
    },
    toast: active ? `Cleared ${label}` : label,
  };
}

function makeFieldPill(v, fieldId, targetValue, clearValue, label, title, extraPatch = {}) {
  const active = str(v[fieldId]) === targetValue;
  return {
    id: `fld_${fieldId}_${label.replace(/[^a-z0-9]+/gi, '_')}`,
    label,
    title,
    active,
    patch: active ? { [fieldId]: clearValue } : { [fieldId]: targetValue, ...extraPatch },
    getPatch: (curV) => (
      str(curV?.[fieldId]) === targetValue
        ? { [fieldId]: clearValue }
        : { [fieldId]: targetValue, ...extraPatch }
    ),
    toast: label,
  };
}

/** Live WHO 5th / WHO 2023 PanNET grade derivation from cell-block `ki67Pct`. */
export function derivePanNetGradeFromKi67(ki67Val) {
  const k = num(ki67Val);
  if (k === null || k < 0) return '';
  if (k < 3) return 'WHO Grade 1 (Ki-67 <3%)';
  if (k <= 20) return 'WHO Grade 2 (Ki-67 3-20%)';
  return 'WHO Grade 3 (Ki-67 >20%)';
}

const ATLAS = Object.freeze({
  catI: {
    fieldId: 'category',
    groupHeading: 'I. Insufficient / inadequate / non-diagnostic — GI contamination and acinar pitfalls',
  },
  catII: {
    fieldId: 'category',
    groupHeading: 'II. Benign / negative for malignancy — normal ducts, pancreatitis and serous cystadenoma',
  },
  catIII: {
    fieldId: 'category',
    groupHeading: 'III. Atypical — indeterminate ductal and stent-reactive atypia',
  },
  catIV: {
    fieldId: 'category',
    groupHeading: 'IV. Pancreaticobiliary neoplasm, low-risk / low-grade (PaN-low)',
  },
  catV: {
    fieldId: 'category',
    groupHeading: 'V. Pancreaticobiliary neoplasm, high-risk / high-grade (PaN-high)',
  },
  catVI: {
    fieldId: 'category',
    groupHeading: 'VI. Suspicious for malignancy — quantitatively limited malignant cytomorphology',
  },
  catVII: {
    fieldId: 'category',
    groupHeading: 'VII. Malignant — PDAC, cholangiocarcinoma, PanNET, SPN and acinar cell carcinoma',
  },
  malPdac: {
    fieldId: 'malignantDx',
    groupHeading: 'Ductal adenocarcinoma and cholangiocarcinoma',
  },
  malNet: {
    fieldId: 'malignantDx',
    groupHeading: 'Pancreatic neuroendocrine tumour (PanNET, WHO G1–G3)',
  },
  malSpn: {
    fieldId: 'malignantDx',
    groupHeading: 'Solid pseudopapillary neoplasm (SPN)',
  },
  malAcinar: {
    fieldId: 'malignantDx',
    groupHeading: 'Acinar cell carcinoma, PanNEC and non-ductal malignancies',
  },
  featMucin: {
    fieldId: 'features',
    groupHeading: 'Neoplastic mucin and IPMN / MCN epithelium vs gastrointestinal contamination',
  },
  featPdac: {
    fieldId: 'features',
    groupHeading: 'Drunken honeycomb sheets and 4:1 anisonucleosis in ductal adenocarcinoma',
  },
  featNetSpn: {
    fieldId: 'features',
    groupHeading: 'Plasmacytoid salt-and-pepper PanNET vs myxoid papillary solid pseudopapillary neoplasm',
  },
});

/** Derive the evidence-backed WHO 2023 category + sub-diagnosis patch from recorded multimodal findings. */
export function suggestWho2023Tier(v = {}) {
  const feats = arr(v.features);
  const has = (f) => feats.includes(f);
  const ihc = arr(v.pbIhc);
  const hasIhc = (x) => ihc.includes(x);
  const mol = str(v.cystMolecular) || 'Not performed';
  const cystic = isCysticLesion(v);
  const brushing = isDuctalBrushing(v);
  const cea = cystic ? num(v.cystCea) : null;
  const glu = cystic ? num(v.cystGlucose) : null;
  const amy = cystic ? num(v.cystAmylase) : null;
  const kiGrade = derivePanNetGradeFromKi67(v.ki67Pct);

  // 1. Inadequate / pure GI contamination / solid-mass acinar trap
  if ((v.adequacy || '').startsWith('Inadequate')) {
    return {
      category: WHO_CAT.I,
      subLabel: v.inadequacyReason || 'Insufficient / non-diagnostic',
      basis: 'Adequacy marked Inadequate',
      patch: { category: WHO_CAT.I },
    };
  }

  // 2. Solid pseudopapillary neoplasm (WHO 2023 Category VII Malignant)
  if (
    hasIhc('Beta-catenin nuclear positive (with CD10 / LEF1)')
    || mol === 'CTNNB1 mutation detected'
    || (has('Branching papillary fronds with myxoid fibrovascular stalks') && has('Nuclear grooves'))
  ) {
    return {
      category: WHO_CAT.VII,
      subLabel: 'Solid pseudopapillary neoplasm',
      basis: 'Myxoid papillary fronds / nuclear grooves / nuclear beta-catenin / CTNNB1 (WHO 2023 Category VII)',
      patch: {
        adequacy: v.adequacy || 'Adequate',
        category: WHO_CAT.VII,
        malignantDx: 'Solid pseudopapillary neoplasm',
      },
    };
  }

  // 3. Pancreatic neuroendocrine tumour or carcinoma (WHO 2023 Category VII Malignant)
  if (
    hasIhc('INSM1 / synaptophysin / chromogranin A positive')
    || mol === 'MEN1, DAXX or ATRX alteration detected'
    || has('Plasmacytoid cells with salt-and-pepper chromatin')
  ) {
    const k = num(v.ki67Pct);
    const isNec = k !== null && k > 55 && has('Necrosis') && (hasIhc('p53 aberrant (overexpression or null)') || mol.includes('TP53'));
    if (isNec) {
      return {
        category: WHO_CAT.VII,
        subLabel: 'Pancreatic neuroendocrine carcinoma (PanNEC)',
        basis: 'High-grade neuroendocrine features with necrosis, Ki-67 >55% and aberrant p53',
        patch: {
          adequacy: v.adequacy || 'Adequate',
          category: WHO_CAT.VII,
          malignantDx: 'Pancreatic neuroendocrine carcinoma (PanNEC)',
        },
      };
    }
    return {
      category: WHO_CAT.VII,
      subLabel: `Pancreatic neuroendocrine tumour (PanNET)${kiGrade ? ` · ${kiGrade.split(' (')[0]}` : ''}`,
      basis: 'Neuroendocrine cytology / INSM1-Syn-CgA / MEN1-DAXX-ATRX (WHO 2023 Category VII)',
      patch: {
        adequacy: v.adequacy || 'Adequate',
        category: WHO_CAT.VII,
        malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)',
        ...(kiGrade ? { pannetGrade: kiGrade } : {}),
      },
    };
  }

  // 4. Acinar cell carcinoma (WHO 2023 Category VII Malignant)
  if (hasIhc('Trypsin / BCL10 positive')) {
    return {
      category: WHO_CAT.VII,
      subLabel: 'Acinar cell carcinoma',
      basis: 'Cell-block trypsin / BCL10 positivity (WHO 2023 Category VII)',
      patch: {
        adequacy: v.adequacy || 'Adequate',
        category: WHO_CAT.VII,
        malignantDx: 'Acinar cell carcinoma',
      },
    };
  }

  // 5. Intrapancreatic accessory spleen & Autoimmune pancreatitis (WHO 2023 Category II Benign)
  if (hasIhc('CD68 / CD8 littoral-cell positive (accessory spleen)')) {
    return {
      category: WHO_CAT.II,
      subLabel: 'Intrapancreatic accessory spleen',
      basis: 'CD68 / CD8 sinusoidal littoral-cell positivity confirms accessory spleen (WHO Category II)',
      patch: {
        adequacy: v.adequacy || 'Adequate',
        category: WHO_CAT.II,
        benignDx: 'Intrapancreatic accessory spleen',
      },
    };
  }
  if (hasIhc('IgG4-rich plasma cells')) {
    return {
      category: WHO_CAT.II,
      subLabel: 'Autoimmune pancreatitis',
      basis: 'IgG4-rich lymphoplasmacytic infiltrate supports autoimmune pancreatitis (WHO Category II)',
      patch: {
        adequacy: v.adequacy || 'Adequate',
        category: WHO_CAT.II,
        benignDx: 'Autoimmune pancreatitis',
      },
    };
  }

  // 6. Ductal adenocarcinoma / Cholangiocarcinoma criteria on solid or brushing (Category VII vs VI)
  const pdacMajor = [
    has('Drunken honeycomb sheets with loss of polarity'),
    has('Anisonucleosis (4:1 or greater nuclear size variation)'),
    has('Single intact malignant cells'),
  ].filter(Boolean).length;
  const pdacMinor = [
    has('Irregular nuclear membranes'),
    has('Coarse chromatin or parachromatin clearing'),
    has('Necrosis'),
    has('Mitoses'),
    hasIhc('SMAD4 (DPC4) loss'),
    hasIhc('p53 aberrant (overexpression or null)'),
  ].filter(Boolean).length;
  const limitedCellularity = v.adequacy === 'Adequate, limited by low cellularity';

  if (!cystic && (pdacMajor >= 2 || (pdacMajor >= 1 && (hasIhc('SMAD4 (DPC4) loss') || hasIhc('p53 aberrant (overexpression or null)'))))) {
    const malTarget = v.specimenType === 'Bile duct brushing' ? 'Cholangiocarcinoma' : 'Ductal adenocarcinoma';
    if (limitedCellularity && pdacMajor < 3 && !hasIhc('SMAD4 (DPC4) loss')) {
      return {
        category: WHO_CAT.VI,
        subLabel: `Suspicious for ${malTarget.toLowerCase()}`,
        basis: 'Malignant ductal features limited quantitatively by low cellularity',
        patch: {
          category: WHO_CAT.VI,
          suspDx: malTarget,
        },
      };
    }
    return {
      category: WHO_CAT.VII,
      subLabel: malTarget,
      basis: 'Drunken honeycomb / >=4:1 anisonucleosis / single malignant cells / SMAD4-p53 profile',
      patch: {
        category: WHO_CAT.VII,
        malignantDx: malTarget,
      },
    };
  }

  // 7. Mucinous cyst or biliary intraductal pathway (WHO Category V PaN-high vs IV PaN-low)
  const mucinousSignal = Boolean(
    has('Thick colloid-like extracellular mucin')
    || (cystic && v.stringSign === 'Positive (viscous / mucinous)')
    || (cea !== null && cea >= 192)
    || (glu !== null && glu < 50)
    || [
      'KRAS mutation detected',
      'GNAS mutation detected',
      'KRAS and GNAS mutations detected',
      'KRAS / GNAS with high-risk TP53, SMAD4, CDKN2A or PIK3CA alteration',
    ].includes(mol)
  );
  const highRiskGate = Boolean(
    has('Small high-N:C atypical epithelial cells (<12 um)')
    || has('Necrosis')
    || mol === 'KRAS / GNAS with high-risk TP53, SMAD4, CDKN2A or PIK3CA alteration'
    || hasIhc('SMAD4 (DPC4) loss')
    || hasIhc('p53 aberrant (overexpression or null)')
  );

  if (cystic && mucinousSignal && pdacMajor >= 2 && has('Single intact malignant cells') && has('Necrosis')) {
    return {
      category: WHO_CAT.VII,
      subLabel: 'Ductal adenocarcinoma (arising in mucinous cyst)',
      basis: 'Overt malignant cytomorphology with single malignant cells and necrosis in mucinous cyst',
      patch: {
        category: WHO_CAT.VII,
        malignantDx: 'Ductal adenocarcinoma',
      },
    };
  }

  if ((cystic || brushing) && (mucinousSignal || brushing) && highRiskGate) {
    const panHighTarget = brushing
      ? 'High-grade biliary dysplasia / intraductal papillary neoplasm (BilIN-3 / IPNB)'
      : (v.panHighDx === 'Mucinous cystic neoplasm (MCN) with high-grade epithelial atypia'
        ? 'Mucinous cystic neoplasm (MCN) with high-grade epithelial atypia'
        : 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst with high-grade epithelial atypia');
    return {
      category: WHO_CAT.V,
      subLabel: panHighTarget,
      basis: 'High-grade <12 um high-N:C cells, necrosis, SMAD4/p53 aberration or late TP53/SMAD4/CDKN2A alteration',
      patch: {
        category: WHO_CAT.V,
        panHighDx: panHighTarget,
      },
    };
  }

  if (cystic && mucinousSignal) {
    const isGnas = mol === 'GNAS mutation detected' || mol === 'KRAS and GNAS mutations detected';
    const panLowTarget = (!isGnas && v.panLowDx === 'Mucinous cystic neoplasm (MCN), low-grade')
      ? 'Mucinous cystic neoplasm (MCN), low-grade'
      : 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst, low-grade';
    return {
      category: WHO_CAT.IV,
      subLabel: panLowTarget,
      basis: 'Thick colloid mucin, CEA >=192 ng/ml, glucose <50 mg/dl, or KRAS/GNAS without high-grade atypia',
      patch: {
        category: WHO_CAT.IV,
        panLowDx: panLowTarget,
      },
    };
  }

  // 8. Non-mucinous benign cysts (Serous cystadenoma & Pseudocyst -> WHO 2023 Category II Benign)
  if (
    mol === 'VHL alteration detected'
    || (cystic && has('Glycogen-rich cuboidal clear cells') && !mucinousSignal)
    || (cystic && cea !== null && cea < 5 && (amy === null || amy < 250) && !has('Yellow hematoidin pigment and histiocytes'))
  ) {
    return {
      category: WHO_CAT.II,
      subLabel: 'Serous cystadenoma',
      basis: 'Glycogen-rich cuboidal clear cells / VHL alteration / watery very-low-CEA fluid (WHO 2023 Category II)',
      patch: {
        category: WHO_CAT.II,
        benignDx: 'Serous cystadenoma',
      },
    };
  }

  if (
    cystic
    && !mucinousSignal
    && (has('Yellow hematoidin pigment and histiocytes') || (amy !== null && amy >= 250 && cea !== null && cea < 192))
  ) {
    return {
      category: WHO_CAT.II,
      subLabel: 'Pancreatic pseudocyst',
      basis: 'Yellow haematoidin pigment & histiocytes / high amylase without mucinous markers (WHO Category II)',
      patch: {
        category: WHO_CAT.II,
        benignDx: 'Pancreatic pseudocyst',
      },
    };
  }

  // 9. Indeterminate / solitary atypical feature -> Category III (Atypical) or VI (Suspicious)
  if (pdacMajor === 1 && pdacMinor >= 2) {
    const suspTarget = v.specimenType === 'Bile duct brushing' ? 'Cholangiocarcinoma' : 'Ductal adenocarcinoma';
    return {
      category: WHO_CAT.VI,
      subLabel: `Suspicious for ${suspTarget.toLowerCase()}`,
      basis: 'Partial malignant ductal cytomorphology falling short of Category VII',
      patch: {
        category: WHO_CAT.VI,
        suspDx: suspTarget,
      },
    };
  }
  if (pdacMajor === 1 || pdacMinor >= 1) {
    return {
      category: WHO_CAT.III,
      subLabel: 'Atypical epithelial cells',
      basis: 'Focal architectural or nuclear atypia insufficient for neoplasia or malignancy',
      patch: {
        category: WHO_CAT.III,
      },
    };
  }

  // 10. Pure GI contamination on cystic/solid without representative target epithelium
  if (
    (has('Gastric foveolar / duodenal brush-border epithelium (contaminant)') || has('Thin wispy mucin (possible gastric contaminant)'))
    && !has('Benign honeycomb ductal sheets')
    && !has('Benign acinar grape-like clusters')
    && !mucinousSignal
  ) {
    return {
      category: WHO_CAT.I,
      subLabel: 'Gastrointestinal mucosal contamination only',
      basis: 'GI contaminant epithelium/mucin only without diagnostic target cells or mucinous chemistry',
      patch: {
        adequacy: 'Inadequate',
        inadequacyReason: 'Gastrointestinal mucosal contamination only (gastric / duodenal epithelium and mucin)',
        category: WHO_CAT.I,
      },
    };
  }

  return {
    category: WHO_CAT.II,
    subLabel: v.benignDx || 'Benign ductal and acinar epithelium',
    basis: 'Bland honeycomb ductal / acinar elements without neoplastic or high-risk criteria',
    patch: {
      category: WHO_CAT.II,
      benignDx: v.benignDx || 'Benign ductal and acinar epithelium',
    },
  };
}

/** Map current form state and derived entity onto the matching Matrix group ID. */
export function matchPancreasFnaGroupId(v = {}, derived = null) {
  const c = str(v.category) || WHO_CAT.II;
  const cystic = isCysticLesion(v);
  const brushing = isDuctalBrushing(v);
  const feats = arr(v.features);
  const ihc = arr(v.pbIhc);
  const mol = str(v.cystMolecular);

  const isNetSpnAcinar = (
    (c === WHO_CAT.VII && [
      'Pancreatic neuroendocrine tumour (PanNET)',
      'Pancreatic neuroendocrine carcinoma (PanNEC)',
      'Solid pseudopapillary neoplasm',
      'Acinar cell carcinoma',
      'Pancreatoblastoma',
    ].includes(v.malignantDx || ''))
    || (c === WHO_CAT.VI && [
      'Pancreatic neuroendocrine tumour',
      'Solid pseudopapillary neoplasm',
      'Acinar cell carcinoma',
    ].includes(v.suspDx || ''))
    || feats.includes('Plasmacytoid cells with salt-and-pepper chromatin')
    || feats.includes('Branching papillary fronds with myxoid fibrovascular stalks')
    || ihc.includes('INSM1 / synaptophysin / chromogranin A positive')
    || ihc.includes('Beta-catenin nuclear positive (with CD10 / LEF1)')
    || ihc.includes('Trypsin / BCL10 positive')
    || mol === 'CTNNB1 mutation detected'
    || mol === 'MEN1, DAXX or ATRX alteration detected'
  );
  if (isNetSpnAcinar) return 'neuroendocrine_spn_acinar';

  if (c === WHO_CAT.IV || c === WHO_CAT.V) return 'mucinous_pan_low_high';
  if (c === WHO_CAT.III || c === WHO_CAT.VI || c === WHO_CAT.VII) return 'ductal_biliary_carcinoma';

  if (c === WHO_CAT.I) {
    return (cystic || /contamination|cyst/i.test(v.inadequacyReason || ''))
      ? 'non_mucinous_cysts'
      : 'benign_pancreatitis_spleen';
  }

  if (cystic || ['Pancreatic pseudocyst', 'Serous cystadenoma', 'Lymphoepithelial cyst'].includes(v.benignDx || '')) {
    if (derived && (derived.category === WHO_CAT.IV || derived.category === WHO_CAT.V)) {
      return 'mucinous_pan_low_high';
    }
    return 'non_mucinous_cysts';
  }

  if (brushing) return 'ductal_biliary_carcinoma';
  return 'benign_pancreatitis_spleen';
}

/**
 * Compute QMH-grounded pending cell-block IHC, special stain (`COMMON_SPECIAL_STAINS`), and
 * molecular NGS recommendations for `Queue Hold`. Every entry in `recommendedIhc` is a canonical
 * QMH `HOSPITAL_IHC_INVENTORY` `displayName`.
 */
function computePbHoldRecommendations(v = {}, derived = null) {
  const c = str(v.category) || WHO_CAT.II;
  const feats = arr(v.features);
  const has = (f) => feats.includes(f);
  const ihc = arr(v.pbIhc);
  const hasIhc = (x) => ihc.includes(x);
  const ancText = str(v.ancillary);
  const mol = str(v.cystMolecular) || 'Not performed';
  const molSettled = mol !== 'Not performed' && mol !== 'Pending';
  const cystic = isCysticLesion(v);
  const hasKi67 = num(v.ki67Pct) !== null;

  const mentionedInAnc = (name) => {
    if (!ancText) return false;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(ancText);
  };

  let wantIhc = [];
  let wantSpecial = [];
  let wantMol = [];

  const netCue = (
    (c === WHO_CAT.VII && v.malignantDx === 'Pancreatic neuroendocrine tumour (PanNET)')
    || (c === WHO_CAT.VI && v.suspDx === 'Pancreatic neuroendocrine tumour')
    || has('Plasmacytoid cells with salt-and-pepper chromatin')
    || hasIhc('INSM1 / synaptophysin / chromogranin A positive')
    || mol === 'MEN1, DAXX or ATRX alteration detected'
  );
  const necCue = c === WHO_CAT.VII && v.malignantDx === 'Pancreatic neuroendocrine carcinoma (PanNEC)';
  const spnCue = (
    (c === WHO_CAT.VII && v.malignantDx === 'Solid pseudopapillary neoplasm')
    || (c === WHO_CAT.VI && v.suspDx === 'Solid pseudopapillary neoplasm')
    || has('Branching papillary fronds with myxoid fibrovascular stalks')
    || hasIhc('Beta-catenin nuclear positive (with CD10 / LEF1)')
    || mol === 'CTNNB1 mutation detected'
  );
  const acinarCue = (
    (c === WHO_CAT.VII && ['Acinar cell carcinoma', 'Pancreatoblastoma'].includes(v.malignantDx || ''))
    || (c === WHO_CAT.VI && v.suspDx === 'Acinar cell carcinoma')
    || hasIhc('Trypsin / BCL10 positive')
  );
  const aipCue = c === WHO_CAT.II && v.benignDx === 'Autoimmune pancreatitis';
  const spleenCue = c === WHO_CAT.II && v.benignDx === 'Intrapancreatic accessory spleen';
  const serousCue = (
    (c === WHO_CAT.II && v.benignDx === 'Serous cystadenoma')
    || has('Glycogen-rich cuboidal clear cells')
    || mol === 'VHL alteration detected'
  );

  if (necCue) {
    if (!hasIhc('INSM1 / synaptophysin / chromogranin A positive')) {
      wantIhc.push('Synaptophysin', 'Chromogranin A', 'CD56');
    }
    if (!hasIhc('p53 aberrant (overexpression or null)')) wantIhc.push('p53', 'RB1');
    if (!hasKi67) wantIhc.push('Ki-67');
  } else if (netCue) {
    if (!hasIhc('INSM1 / synaptophysin / chromogranin A positive')) {
      wantIhc.push('Synaptophysin', 'Chromogranin A');
    }
    if (!hasKi67) wantIhc.push('Ki-67');
    wantIhc.push('SSTR2A', 'ATRX');
    if (spnCue || has('Nuclear grooves')) wantIhc.push('Beta-catenin');
  } else if (spnCue) {
    if (!hasIhc('Beta-catenin nuclear positive (with CD10 / LEF1)')) {
      wantIhc.push('Beta-catenin', 'CD10', 'LEF1', 'PR');
    }
    wantIhc.push('Chromogranin A');
    if (!hasKi67) wantIhc.push('Ki-67');
    if (!mentionedInAnc('PAS-D')) wantSpecial.push('PAS-D');
  } else if (acinarCue) {
    wantIhc.push('AE1/AE3', 'Beta-catenin', 'AFP', 'Synaptophysin', 'Chromogranin A');
    if (!hasKi67) wantIhc.push('Ki-67');
    if (!mentionedInAnc('PAS')) wantSpecial.push('PAS', 'PAS-D');
  } else if (aipCue) {
    if (!hasIhc('IgG4-rich plasma cells')) wantIhc.push('IgG4', 'IgG');
  } else if (spleenCue) {
    if (!hasIhc('CD68 / CD8 littoral-cell positive (accessory spleen)')) wantIhc.push('CD68', 'CD8');
  } else if (serousCue) {
    wantIhc.push('Inhibin', 'AE1/AE3');
    if (!mentionedInAnc('PAS')) wantSpecial.push('PAS', 'PAS-D');
    if (!molSettled && cystic) wantMol.push('Pancreatic Cyst NGS (VHL / KRAS / GNAS)');
  } else if (cystic || c === WHO_CAT.IV || c === WHO_CAT.V) {
    if (!hasIhc('p53 aberrant (overexpression or null)') && (c === WHO_CAT.V || derived?.category === WHO_CAT.V)) {
      wantIhc.push('p53', 'Ki-67');
    }
    if (!mentionedInAnc('Alcian blue') && !mentionedInAnc('Mucicarmine') && !has('Thick colloid-like extracellular mucin')) {
      wantSpecial.push('Alcian blue / PAS');
    }
    if (!molSettled) {
      wantMol.push('Pancreatic Cyst NGS (KRAS / GNAS / TP53 / SMAD4 / CDKN2A / VHL)');
    }
  } else if ([WHO_CAT.III, WHO_CAT.VI, WHO_CAT.VII].includes(c)) {
    if (!hasIhc('p53 aberrant (overexpression or null)')) {
      wantIhc.push('p53', 'CK7', 'CK19', 'mCEA', 'Ki-67');
    }
    if (!molSettled && (c === WHO_CAT.III || c === WHO_CAT.VI)) {
      wantMol.push('Pancreaticobiliary NGS (KRAS / TP53 / SMAD4 / CDKN2A)');
    }
  }

  return {
    recommendedIhc: [...new Set(wantIhc)].filter((m) => !mentionedInAnc(m)),
    recommendedSpecial: [...new Set(wantSpecial)],
    recommendedMol: [...new Set(wantMol)],
  };
}

/** Build the 5-Group Discriminator Matrix (22 entities) with live +1 / -1 / 0 criteria. */
export function buildPancreasBiliaryFnaMatrixCards(groupId, v = {}) {
  const c = str(v.category) || WHO_CAT.II;
  const adeq = str(v.adequacy) || 'Adequate';
  const feats = arr(v.features);
  const has = (f) => feats.includes(f);
  const ihc = arr(v.pbIhc);
  const hasIhc = (x) => ihc.includes(x);
  const mol = str(v.cystMolecular) || 'Not performed';
  const cystic = isCysticLesion(v);
  const brushing = isDuctalBrushing(v);
  const cea = cystic ? num(v.cystCea) : null;
  const glu = cystic ? num(v.cystGlucose) : null;
  const amy = cystic ? num(v.cystAmylase) : null;
  const ki = num(v.ki67Pct);

  const hasMucinous = Boolean(
    has('Thick colloid-like extracellular mucin')
    || (cystic && v.stringSign === 'Positive (viscous / mucinous)')
    || (cea !== null && cea >= 192)
    || (glu !== null && glu < 50)
    || ['KRAS mutation detected', 'GNAS mutation detected', 'KRAS and GNAS mutations detected', 'KRAS / GNAS with high-risk TP53, SMAD4, CDKN2A or PIK3CA alteration'].includes(mol)
  );
  const hasHighRisk = Boolean(
    has('Small high-N:C atypical epithelial cells (<12 um)')
    || has('Necrosis')
    || mol === 'KRAS / GNAS with high-risk TP53, SMAD4, CDKN2A or PIK3CA alteration'
    || hasIhc('SMAD4 (DPC4) loss')
    || hasIhc('p53 aberrant (overexpression or null)')
  );
  const hasPdacAtypia = Boolean(
    has('Drunken honeycomb sheets with loss of polarity')
    || has('Anisonucleosis (4:1 or greater nuclear size variation)')
    || has('Single intact malignant cells')
  );

  const ALL = {
    benign_pancreatitis_spleen: [
      {
        entity: 'Benign ductal and acinar epithelium',
        gradeLabel: 'WHO Category II (Benign) · Equidistant honeycomb sheets & acinar clusters',
        atlasTarget: ATLAS.catII,
        isSelected: c === WHO_CAT.II && (v.benignDx || 'Benign ductal and acinar epithelium') === 'Benign ductal and acinar epithelium',
        choosePatch: {
          adequacy: 'Adequate',
          category: WHO_CAT.II,
          benignDx: 'Benign ductal and acinar epithelium',
        },
        criteria: [
          {
            label: 'Flat monolayered honeycomb ductal sheets & grape-like acini',
            state: has('Benign honeycomb ductal sheets') || has('Benign acinar grape-like clusters') ? 1 : 0,
          },
          {
            label: 'No drunken honeycomb, >=4:1 anisonucleosis or single malignant cells',
            state: hasPdacAtypia ? -1 : (c === WHO_CAT.II ? 1 : 0),
          },
          {
            label: 'Wild-type SMAD4 / p53 & no pathogenic driver mutation',
            state: hasIhc('SMAD4 (DPC4) loss') || hasIhc('p53 aberrant (overexpression or null)') ? -1 : (mol === 'No pathogenic alteration detected' ? 1 : 0),
          },
        ],
      },
      {
        entity: 'Acute pancreatitis / fat necrosis',
        gradeLabel: 'WHO Category II (Benign) · Saponified fat necrosis, calcific debris & neutrophils',
        atlasTarget: ATLAS.catII,
        isSelected: c === WHO_CAT.II && v.benignDx === 'Acute pancreatitis / fat necrosis',
        choosePatch: {
          adequacy: 'Adequate',
          category: WHO_CAT.II,
          benignDx: 'Acute pancreatitis / fat necrosis',
        },
        criteria: [
          {
            label: 'Enzymatic fat necrosis, foamy macrophages & acute inflammation',
            state: c === WHO_CAT.II && v.benignDx === 'Acute pancreatitis / fat necrosis' ? 1 : 0,
          },
          {
            label: 'Reactive regenerative ductal sheets retain streaming polarity',
            state: has('Anisonucleosis (4:1 or greater nuclear size variation)') || has('Single intact malignant cells') ? -1 : (has('Benign honeycomb ductal sheets') ? 1 : 0),
          },
          {
            label: 'No SMAD4 loss or aberrant p53 on cell block',
            state: hasIhc('SMAD4 (DPC4) loss') || hasIhc('p53 aberrant (overexpression or null)') ? -1 : 1,
          },
        ],
      },
      {
        entity: 'Chronic pancreatitis',
        gradeLabel: 'WHO Category II (Benign) · Fibrotic stroma, acinar atrophy & cohesive ductal sheets',
        atlasTarget: ATLAS.catII,
        isSelected: c === WHO_CAT.II && v.benignDx === 'Chronic pancreatitis',
        choosePatch: {
          adequacy: 'Adequate',
          category: WHO_CAT.II,
          benignDx: 'Chronic pancreatitis',
        },
        criteria: [
          {
            label: 'Cohesive ductal sheets with smooth contours & preserved polarity',
            state: has('Drunken honeycomb sheets with loss of polarity') ? -1 : (has('Benign honeycomb ductal sheets') ? 1 : 0),
          },
          {
            label: 'Absence of single intact malignant cells & >=4:1 anisonucleosis',
            state: has('Single intact malignant cells') || has('Anisonucleosis (4:1 or greater nuclear size variation)') ? -1 : 1,
          },
          {
            label: 'Retained SMAD4 & wild-type p53 (excludes well-differentiated PDAC)',
            state: hasIhc('SMAD4 (DPC4) loss') || hasIhc('p53 aberrant (overexpression or null)') ? -1 : 0,
          },
        ],
      },
      {
        entity: 'Autoimmune pancreatitis',
        gradeLabel: 'WHO Category II (Benign) · Storiform lymphoplasmacytic stroma & QMH IgG4/IgG IHC',
        atlasTarget: ATLAS.catII,
        isSelected: c === WHO_CAT.II && v.benignDx === 'Autoimmune pancreatitis',
        choosePatch: {
          adequacy: 'Adequate',
          category: WHO_CAT.II,
          benignDx: 'Autoimmune pancreatitis',
        },
        criteria: [
          {
            label: 'Solid mass mimicking PDAC with spindle stromal fragments & plasma cells',
            state: !cystic && !brushing ? 1 : 0,
          },
          {
            label: 'Cell-block IgG4-rich plasma cells',
            state: hasIhc('IgG4-rich plasma cells') ? 1 : 0,
          },
          {
            label: 'No malignant >=4:1 ductal atypia or SMAD4/p53 aberration',
            state: hasPdacAtypia || hasIhc('SMAD4 (DPC4) loss') || hasIhc('p53 aberrant (overexpression or null)') ? -1 : 1,
          },
        ],
      },
      {
        entity: 'Intrapancreatic accessory spleen',
        gradeLabel: 'WHO Category II (Benign) · Pancreatic tail PanNET mimic · CD68+/CD8+ littoral cells',
        atlasTarget: ATLAS.catII,
        isSelected: c === WHO_CAT.II && v.benignDx === 'Intrapancreatic accessory spleen',
        choosePatch: {
          adequacy: 'Adequate',
          category: WHO_CAT.II,
          benignDx: 'Intrapancreatic accessory spleen',
        },
        criteria: [
          {
            label: 'Well-circumscribed pancreatic tail nodule (polymorphous lymphocytes & platelets)',
            state: /tail/i.test(str(v.specimenName)) ? 1 : (brushing ? -1 : 0),
          },
          {
            label: 'CD68+ / CD8+ splenic sinusoidal endothelial littoral cells on cell block',
            state: hasIhc('CD68 / CD8 littoral-cell positive (accessory spleen)') ? 1 : 0,
          },
          {
            label: 'Negative for neuroendocrine markers (excludes tail PanNET)',
            state: hasIhc('INSM1 / synaptophysin / chromogranin A positive') || has('Plasmacytoid cells with salt-and-pepper chromatin') ? -1 : 1,
          },
        ],
      },
    ],

    non_mucinous_cysts: [
      {
        entity: 'Gastrointestinal mucosal contamination (WHO Cat I)',
        gradeLabel: 'WHO Category I (Non-diagnostic) · Transgastric foveolar / transduodenal brush-border only',
        atlasTarget: ATLAS.catI,
        isSelected: c === WHO_CAT.I && /Gastrointestinal mucosal contamination/i.test(v.inadequacyReason || ''),
        chooseLabel: 'Flag Cat I GI Contam',
        choosePatch: {
          adequacy: 'Inadequate',
          inadequacyReason: 'Gastrointestinal mucosal contamination only (gastric / duodenal epithelium and mucin)',
          category: WHO_CAT.I,
        },
        criteria: [
          {
            label: 'Transgastric or transduodenal EUS trajectory',
            state: ['Transgastric', 'Transduodenal'].includes(v.giRoute || '') ? 1 : (v.giRoute === 'Percutaneous' ? -1 : 0),
          },
          {
            label: 'Gastric foveolar caps / duodenal brush-border sheets or thin wispy mucin',
            state: has('Gastric foveolar / duodenal brush-border epithelium (contaminant)') || has('Thin wispy mucin (possible gastric contaminant)') ? 1 : 0,
          },
          {
            label: 'Lacks thick colloid mucin, CEA >=192, glucose <50 & KRAS/GNAS',
            state: hasMucinous ? -1 : (adeq === 'Inadequate' ? 1 : 0),
          },
        ],
      },
      {
        entity: 'Pancreatic pseudocyst',
        gradeLabel: 'WHO Category II (Benign) · Histiocytes, yellow haematoidin, amylase >=250 & low CEA',
        atlasTarget: ATLAS.catII,
        isSelected: c === WHO_CAT.II && v.benignDx === 'Pancreatic pseudocyst',
        choosePatch: {
          adequacy: 'Adequate',
          lesionType: 'Cystic lesion',
          category: WHO_CAT.II,
          benignDx: 'Pancreatic pseudocyst',
        },
        criteria: [
          {
            label: 'Proteinaceous debris, histiocytes & yellow haematoidin pigment (no epithelium)',
            state: has('Yellow hematoidin pigment and histiocytes') ? 1 : 0,
          },
          {
            label: 'Elevated cyst amylase (>=250 U/L) with non-viscous low-CEA fluid',
            state: amy !== null ? (amy >= 250 ? 1 : -1) : 0,
          },
          {
            label: 'Negative for thick mucin, CEA >=192, glucose <50 & KRAS/GNAS',
            state: hasMucinous ? -1 : (cea !== null && cea < 192 ? 1 : 0),
          },
        ],
      },
      {
        entity: 'Serous cystadenoma',
        gradeLabel: 'WHO Category II (Benign in WHO 2023!) · Clear glycogen cells, CEA <5 & VHL',
        atlasTarget: ATLAS.catII,
        isSelected: c === WHO_CAT.II && v.benignDx === 'Serous cystadenoma',
        choosePatch: {
          adequacy: 'Adequate',
          lesionType: 'Cystic lesion',
          category: WHO_CAT.II,
          benignDx: 'Serous cystadenoma',
        },
        criteria: [
          {
            label: 'Bland glycogen-rich cuboidal clear cells (PAS+, diastase-labile; inhibin+)',
            state: has('Glycogen-rich cuboidal clear cells') ? 1 : 0,
          },
          {
            label: 'Watery string-sign-negative fluid with very low CEA (<5 ng/ml) & glucose >=50',
            state: hasMucinous ? -1 : ((cea !== null && cea < 5) || v.stringSign === 'Negative (watery / non-viscous)' || (glu !== null && glu >= 50) ? 1 : 0),
          },
          {
            label: 'VHL alteration (KRAS & GNAS wild-type)',
            state: mol === 'VHL alteration detected' ? 1 : (/KRAS|GNAS/.test(mol) ? -1 : 0),
          },
        ],
      },
      {
        entity: 'Lymphoepithelial cyst',
        gradeLabel: 'WHO Category II (Benign) · Anucleate squames, keratin debris, lymphocytes & cholesterol',
        atlasTarget: ATLAS.catII,
        isSelected: c === WHO_CAT.II && v.benignDx === 'Lymphoepithelial cyst',
        choosePatch: {
          adequacy: 'Adequate',
          lesionType: 'Cystic lesion',
          category: WHO_CAT.II,
          benignDx: 'Lymphoepithelial cyst',
        },
        criteria: [
          {
            label: 'Cystic peripancreatic/pancreatic lesion (note: cyst CEA may be spuriously elevated!)',
            state: cystic ? 1 : 0,
          },
          {
            label: 'Mature squamous cells, keratinaceous debris & small lymphocytes (no mucin)',
            state: has('Thick colloid-like extracellular mucin') ? -1 : (c === WHO_CAT.II && v.benignDx === 'Lymphoepithelial cyst' ? 1 : 0),
          },
          {
            label: 'Wild-type KRAS / GNAS & no high-grade squamous atypia',
            state: /KRAS|GNAS/.test(mol) || hasHighRisk ? -1 : 1,
          },
        ],
      },
    ],

    mucinous_pan_low_high: [
      {
        entity: 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst, low-grade',
        gradeLabel: 'WHO Category IV (PaN-low) · Thick colloid mucin, CEA >=192 / glucose <50, KRAS/GNAS',
        atlasTarget: ATLAS.catIV,
        isSelected: c === WHO_CAT.IV && (v.panLowDx || '').startsWith('Intraductal papillary mucinous neoplasm'),
        choosePatch: {
          adequacy: 'Adequate',
          lesionType: 'Cystic lesion',
          category: WHO_CAT.IV,
          panLowDx: 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst, low-grade',
        },
        criteria: [
          {
            label: 'Thick colloid-like mucin, positive string sign, CEA >=192 or glucose <50',
            state: has('Thick colloid-like extracellular mucin') || v.stringSign === 'Positive (viscous / mucinous)' || (cea !== null && cea >= 192) || (glu !== null && glu < 50) ? 1 : ((cea !== null && cea < 5 && glu !== null && glu >= 50) ? -1 : 0),
          },
          {
            label: 'GNAS and/or KRAS mutation (GNAS is specific for IPMN over MCN)',
            state: ['KRAS mutation detected', 'GNAS mutation detected', 'KRAS and GNAS mutations detected'].includes(mol) ? 1 : (mol === 'VHL alteration detected' ? -1 : 0),
          },
          {
            label: 'Lacks <12 um high-N:C cells, necrosis & TP53/SMAD4/CDKN2A alteration',
            state: hasHighRisk ? -1 : (hasMucinous ? 1 : 0),
          },
        ],
      },
      {
        entity: 'Mucinous cystic neoplasm (MCN), low-grade',
        gradeLabel: 'WHO Category IV (PaN-low) · Body/tail non-communicating mucinous cyst, KRAS+, GNAS-',
        atlasTarget: ATLAS.catIV,
        isSelected: c === WHO_CAT.IV && v.panLowDx === 'Mucinous cystic neoplasm (MCN), low-grade',
        choosePatch: {
          adequacy: 'Adequate',
          lesionType: 'Cystic lesion',
          category: WHO_CAT.IV,
          panLowDx: 'Mucinous cystic neoplasm (MCN), low-grade',
        },
        criteria: [
          {
            label: 'Body/tail cyst with thick mucin, CEA >=192 or glucose <50 (low amylase)',
            state: hasMucinous ? 1 : 0,
          },
          {
            label: 'KRAS mutated without GNAS mutation (GNAS+ favours IPMN)',
            state: mol === 'KRAS mutation detected' ? 1 : (/GNAS/.test(mol) || mol === 'VHL alteration detected' ? -1 : 0),
          },
          {
            label: 'Bland columnar mucinous cells without <12 um high-N:C atypia or necrosis',
            state: hasHighRisk ? -1 : (hasMucinous ? 1 : 0),
          },
        ],
      },
      {
        entity: 'Low-grade biliary intraductal / brushed dysplasia (BilIN-1/2)',
        gradeLabel: 'WHO Category IV (PaN-low) · Stratified biliary papillary/flat tufts with preserved polarity',
        atlasTarget: ATLAS.catIV,
        isSelected: c === WHO_CAT.IV && v.panLowDx === 'Low-grade biliary intraductal / brushed dysplasia (BilIN-1/2)',
        choosePatch: {
          adequacy: 'Adequate',
          lesionType: 'Ductal stricture / brushing',
          category: WHO_CAT.IV,
          panLowDx: 'Low-grade biliary intraductal / brushed dysplasia (BilIN-1/2)',
        },
        criteria: [
          {
            label: 'Bile duct / pancreatic duct brushing or intraductal papillary lesion',
            state: brushing ? 1 : (cystic ? -1 : 0),
          },
          {
            label: 'Mild-to-moderate nuclear stratification exceeding stent reaction, polarity retained',
            state: c === WHO_CAT.IV && v.panLowDx === 'Low-grade biliary intraductal / brushed dysplasia (BilIN-1/2)' ? 1 : 0,
          },
          {
            label: 'No <12 um high-N:C cells, necrosis, single malignant cells or p53/SMAD4 aberration',
            state: hasHighRisk || has('Single intact malignant cells') ? -1 : 1,
          },
        ],
      },
      {
        entity: 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst with high-grade epithelial atypia',
        gradeLabel: 'WHO Category V (PaN-high) · <12 um high-N:C tight buds, necrosis, TP53/SMAD4/CDKN2A',
        atlasTarget: ATLAS.catV,
        isSelected: c === WHO_CAT.V && (v.panHighDx || '').startsWith('Intraductal papillary mucinous neoplasm'),
        choosePatch: {
          adequacy: 'Adequate',
          lesionType: 'Cystic lesion',
          category: WHO_CAT.V,
          panHighDx: 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst with high-grade epithelial atypia',
        },
        criteria: [
          {
            label: 'Mucinous cyst context (colloid mucin, CEA >=192, glucose <50 or KRAS/GNAS)',
            state: cystic && hasMucinous ? 1 : (mol === 'VHL alteration detected' ? -1 : 0),
          },
          {
            label: 'Small (<12 um) high-N:C rounded atypical cells with irregular membranes & necrosis',
            state: has('Small high-N:C atypical epithelial cells (<12 um)') || has('Necrosis') ? 1 : 0,
          },
          {
            label: 'Late high-risk TP53 / SMAD4 / CDKN2A / PIK3CA alteration or aberrant cell-block p53/SMAD4',
            state: mol === 'KRAS / GNAS with high-risk TP53, SMAD4, CDKN2A or PIK3CA alteration' || hasIhc('SMAD4 (DPC4) loss') || hasIhc('p53 aberrant (overexpression or null)') ? 1 : 0,
          },
        ],
      },
      {
        entity: 'High-grade biliary dysplasia / intraductal papillary neoplasm (BilIN-3 / IPNB)',
        gradeLabel: 'WHO Category V (PaN-high) · Complex high-grade papillary/micropapillary tufts on brushing',
        atlasTarget: ATLAS.catV,
        isSelected: c === WHO_CAT.V && v.panHighDx === 'High-grade biliary dysplasia / intraductal papillary neoplasm (BilIN-3 / IPNB)',
        choosePatch: {
          adequacy: 'Adequate',
          lesionType: 'Ductal stricture / brushing',
          category: WHO_CAT.V,
          panHighDx: 'High-grade biliary dysplasia / intraductal papillary neoplasm (BilIN-3 / IPNB)',
        },
        criteria: [
          {
            label: 'ERCP bile duct or pancreatic duct brushing specimen',
            state: brushing ? 1 : (cystic ? -1 : 0),
          },
          {
            label: 'High-N:C dysplastic clusters with loss of polarity & coarse chromatin',
            state: has('Small high-N:C atypical epithelial cells (<12 um)') || has('Drunken honeycomb sheets with loss of polarity') || has('Coarse chromatin or parachromatin clearing') ? 1 : 0,
          },
          {
            label: 'Lacks abundant single invasive malignant cells in tumour diathesis (else Cat VII)',
            state: has('Single intact malignant cells') && has('Necrosis') && has('Anisonucleosis (4:1 or greater nuclear size variation)') ? -1 : (hasHighRisk ? 1 : 0),
          },
        ],
      },
    ],

    ductal_biliary_carcinoma: [
      {
        entity: 'Atypical pancreatobiliary / stent-reactive epithelium (WHO Cat III)',
        gradeLabel: 'WHO Category III (Atypical) · ROM 30-40% (FNA) / 25-60% (brushing)',
        atlasTarget: ATLAS.catIII,
        isSelected: c === WHO_CAT.III,
        chooseLabel: 'Choose WHO III Atypical',
        choosePatch: {
          adequacy: 'Adequate',
          category: WHO_CAT.III,
        },
        criteria: [
          {
            label: 'Mild-to-moderate architectural crowding or stent/inflammatory reactive overlap',
            state: c === WHO_CAT.III || adeq === 'Adequate, limited by low cellularity' ? 1 : 0,
          },
          {
            label: 'Lacks unequivocal >=4:1 anisonucleosis + single malignant cells + necrosis triad',
            state: has('Drunken honeycomb sheets with loss of polarity') && has('Anisonucleosis (4:1 or greater nuclear size variation)') && has('Single intact malignant cells') ? -1 : 1,
          },
          {
            label: 'No SMAD4 loss or aberrant p53 on cell block',
            state: hasIhc('SMAD4 (DPC4) loss') || hasIhc('p53 aberrant (overexpression or null)') ? -1 : 0,
          },
        ],
      },
      {
        entity: 'Suspicious for ductal adenocarcinoma / cholangiocarcinoma (WHO Cat VI)',
        gradeLabel: 'WHO Category VI (Suspicious) · ROM 80-95% · Scant or well-differentiated malignant cells',
        atlasTarget: ATLAS.catVI,
        isSelected: c === WHO_CAT.VI && ['Ductal adenocarcinoma', 'Cholangiocarcinoma'].includes(v.suspDx || ''),
        chooseLabel: 'Choose WHO VI Suspicious',
        choosePatch: {
          adequacy: adeq.startsWith('Inadequate') ? 'Adequate, limited by low cellularity' : adeq,
          category: WHO_CAT.VI,
          suspDx: v.specimenType === 'Bile duct brushing' ? 'Cholangiocarcinoma' : 'Ductal adenocarcinoma',
        },
        criteria: [
          {
            label: 'Genuine malignant nuclear features (drunken honeycomb or >=4:1 anisonucleosis)',
            state: hasPdacAtypia || has('Irregular nuclear membranes') ? 1 : 0,
          },
          {
            label: 'Quantitatively limited cellularity or obscuring stent/pancreatitis background',
            state: adeq === 'Adequate, limited by low cellularity' || c === WHO_CAT.VI ? 1 : 0,
          },
          {
            label: 'Non-neuroendocrine / non-SPN ductal lineage',
            state: hasIhc('INSM1 / synaptophysin / chromogranin A positive') || hasIhc('Beta-catenin nuclear positive (with CD10 / LEF1)') ? -1 : 1,
          },
        ],
      },
      {
        entity: 'Ductal adenocarcinoma',
        gradeLabel: 'WHO Category VII (Malignant) · Drunken honeycomb + >=4:1 anisonucleosis + SMAD4/p53',
        atlasTarget: ATLAS.malPdac,
        isSelected: c === WHO_CAT.VII && v.malignantDx === 'Ductal adenocarcinoma',
        choosePatch: {
          adequacy: 'Adequate',
          category: WHO_CAT.VII,
          malignantDx: 'Ductal adenocarcinoma',
        },
        criteria: [
          {
            label: 'Drunken honeycomb sheets with loss of polarity & >=4:1 anisonucleosis',
            state: has('Drunken honeycomb sheets with loss of polarity') && has('Anisonucleosis (4:1 or greater nuclear size variation)') ? 1 : (has('Drunken honeycomb sheets with loss of polarity') || has('Anisonucleosis (4:1 or greater nuclear size variation)') ? 1 : 0),
          },
          {
            label: 'Single intact malignant cells, irregular nuclear contours, clearing & necrosis',
            state: has('Single intact malignant cells') || has('Irregular nuclear membranes') || has('Coarse chromatin or parachromatin clearing') ? 1 : 0,
          },
          {
            label: 'Cell-block SMAD4 (DPC4) loss (~55%) / aberrant p53 (~75%) or KRAS mutation',
            state: hasIhc('SMAD4 (DPC4) loss') || hasIhc('p53 aberrant (overexpression or null)') || /KRAS/.test(mol) ? 1 : (hasIhc('INSM1 / synaptophysin / chromogranin A positive') ? -1 : 0),
          },
        ],
      },
      {
        entity: 'Cholangiocarcinoma',
        gradeLabel: 'WHO Category VII (Malignant) · Extrahepatic / perihilar bile duct brushing or mass FNA',
        atlasTarget: ATLAS.malPdac,
        isSelected: c === WHO_CAT.VII && v.malignantDx === 'Cholangiocarcinoma',
        choosePatch: {
          adequacy: 'Adequate',
          lesionType: 'Ductal stricture / brushing',
          category: WHO_CAT.VII,
          malignantDx: 'Cholangiocarcinoma',
        },
        criteria: [
          {
            label: 'Bile duct brushing or biliary stricture mass target',
            state: v.specimenType === 'Bile duct brushing' || /bile|cbd|hilar|hepatic/i.test(str(v.specimenName)) ? 1 : 0,
          },
          {
            label: '3D disorganised clusters, >=4:1 anisonucleosis, irregular membranes & single malignant cells',
            state: hasPdacAtypia ? 1 : 0,
          },
          {
            label: 'Aberrant p53 / SMAD4 loss or high-risk molecular profile exceeding stent reaction',
            state: hasIhc('SMAD4 (DPC4) loss') || hasIhc('p53 aberrant (overexpression or null)') || /TP53|SMAD4|KRAS/.test(mol) ? 1 : 0,
          },
        ],
      },
    ],

    neuroendocrine_spn_acinar: [
      {
        entity: 'Pancreatic neuroendocrine tumour (PanNET)',
        gradeLabel: 'WHO Category VII (Malignant in WHO 2023!) · Salt-and-pepper · Cell-block Ki-67 G1-G3',
        atlasTarget: ATLAS.malNet,
        isSelected: c === WHO_CAT.VII && v.malignantDx === 'Pancreatic neuroendocrine tumour (PanNET)',
        choosePatch: {
          adequacy: 'Adequate',
          category: WHO_CAT.VII,
          malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)',
          ...(derivePanNetGradeFromKi67(v.ki67Pct) ? { pannetGrade: derivePanNetGradeFromKi67(v.ki67Pct) } : {}),
        },
        criteria: [
          {
            label: 'Discohesive plasmacytoid cells with eccentric round nuclei & salt-and-pepper chromatin',
            state: has('Plasmacytoid cells with salt-and-pepper chromatin') ? 1 : 0,
          },
          {
            label: 'INSM1 / synaptophysin / chromogranin A positive (nuclear beta-catenin negative)',
            state: hasIhc('Beta-catenin nuclear positive (with CD10 / LEF1)') ? -1 : (hasIhc('INSM1 / synaptophysin / chromogranin A positive') ? 1 : 0),
          },
          {
            label: 'Well-differentiated organoid morphology +/- MEN1 / DAXX / ATRX alteration',
            state: mol === 'MEN1, DAXX or ATRX alteration detected' || (ki !== null && ki <= 20) ? 1 : (mol === 'CTNNB1 mutation detected' ? -1 : 0),
          },
        ],
      },
      {
        entity: 'Pancreatic neuroendocrine carcinoma (PanNEC)',
        gradeLabel: 'WHO Category VII (Malignant) · Small-cell or large-cell NEC · Moulding, necrosis, Ki-67 >55%',
        atlasTarget: ATLAS.malAcinar,
        isSelected: c === WHO_CAT.VII && v.malignantDx === 'Pancreatic neuroendocrine carcinoma (PanNEC)',
        choosePatch: {
          adequacy: 'Adequate',
          category: WHO_CAT.VII,
          malignantDx: 'Pancreatic neuroendocrine carcinoma (PanNEC)',
        },
        criteria: [
          {
            label: 'High-grade small/large cells with necrosis, brisk mitoses & moulding',
            state: has('Necrosis') || has('Mitoses') ? 1 : 0,
          },
          {
            label: 'Synaptophysin / INSM1 positive with aberrant p53 (and RB1 loss)',
            state: hasIhc('INSM1 / synaptophysin / chromogranin A positive') && hasIhc('p53 aberrant (overexpression or null)') ? 1 : (hasIhc('Beta-catenin nuclear positive (with CD10 / LEF1)') ? -1 : 0),
          },
          {
            label: 'Very high cell-block Ki-67 proliferation index (typically >55%)',
            state: ki !== null ? (ki > 20 ? 1 : -1) : 0,
          },
        ],
      },
      {
        entity: 'Solid pseudopapillary neoplasm',
        gradeLabel: 'WHO Category VII (Malignant in WHO 2023!) · Myxoid papillary stalks, grooves & nuclear beta-catenin',
        atlasTarget: ATLAS.malSpn,
        isSelected: c === WHO_CAT.VII && v.malignantDx === 'Solid pseudopapillary neoplasm',
        choosePatch: {
          adequacy: 'Adequate',
          category: WHO_CAT.VII,
          malignantDx: 'Solid pseudopapillary neoplasm',
        },
        criteria: [
          {
            label: 'Branching papillary fronds with delicate myxoid/hyalinised fibrovascular stalks',
            state: has('Branching papillary fronds with myxoid fibrovascular stalks') ? 1 : 0,
          },
          {
            label: 'Monomorphic ovoid/cercariform cells with longitudinal nuclear grooves',
            state: has('Nuclear grooves') ? 1 : 0,
          },
          {
            label: 'Nuclear beta-catenin + (with CD10 / LEF1 / PR; chromogranin A-; CTNNB1 mutated)',
            state: hasIhc('Beta-catenin nuclear positive (with CD10 / LEF1)') || mol === 'CTNNB1 mutation detected' ? 1 : (/KRAS|GNAS|VHL/.test(mol) ? -1 : 0),
          },
        ],
      },
      {
        entity: 'Acinar cell carcinoma',
        gradeLabel: 'WHO Category VII (Malignant) · Zymogen acinar clusters, prominent central nucleoli, Trypsin/BCL10+',
        atlasTarget: ATLAS.malAcinar,
        isSelected: c === WHO_CAT.VII && v.malignantDx === 'Acinar cell carcinoma',
        choosePatch: {
          adequacy: 'Adequate',
          category: WHO_CAT.VII,
          malignantDx: 'Acinar cell carcinoma',
        },
        criteria: [
          {
            label: 'Hypercellular loose acinar clusters & bare nuclei (lacking normal ductal sheets)',
            state: has('Benign acinar grape-like clusters') && !has('Benign honeycomb ductal sheets') ? 1 : 0,
          },
          {
            label: 'Trypsin / BCL10 positive (PAS-D-resistant zymogen granules)',
            state: hasIhc('Trypsin / BCL10 positive') ? 1 : (hasIhc('INSM1 / synaptophysin / chromogranin A positive') && !hasIhc('Trypsin / BCL10 positive') ? -1 : 0),
          },
          {
            label: 'Lacks colloid mucin or GNAS/VHL cyst drivers',
            state: has('Thick colloid-like extracellular mucin') || /GNAS|VHL/.test(mol) ? -1 : 1,
          },
        ],
      },
    ],
  };

  const list = ALL[groupId] || ALL.benign_pancreatitis_spleen;
  return list.map((card) => ({
    ...card,
    chooseLabel: card.chooseLabel || 'Choose entity',
  }));
}

/**
 * Pure derivation of the 4 Funnel Gates, 5-Group Discriminator Matrix (22 entities),
 * live WHO 2023 tier & PanNET Ki-67 grade derivation, and QMH-grounded Queue Hold recommendations.
 */
export function derivePancreasBiliaryFna(values = {}) {
  const v = values || {};
  const specType = str(v.specimenType) || 'Pancreas EUS-FNA';
  const lesionType = str(v.lesionType) || (isCysticLesion(v) ? 'Cystic lesion' : (isDuctalBrushing(v) ? 'Ductal stricture / brushing' : 'Solid mass'));
  const giRoute = str(v.giRoute) || 'Transduodenal';
  const adeq = str(v.adequacy) || 'Adequate';
  const cat = str(v.category) || WHO_CAT.II;
  const feats = arr(v.features);
  const has = (f) => feats.includes(f);
  const ihc = arr(v.pbIhc);
  const hasIhc = (x) => ihc.includes(x);
  const mol = str(v.cystMolecular) || 'Not performed';
  const cystic = isCysticLesion(v);
  const brushing = isDuctalBrushing(v);
  const cea = cystic ? num(v.cystCea) : null;
  const glu = cystic ? num(v.cystGlucose) : null;
  const amy = cystic ? num(v.cystAmylase) : null;
  const ki = num(v.ki67Pct);

  const derived = suggestWho2023Tier(v);
  const matchedMatrixGroup = matchPancreasFnaGroupId(v, derived);
  const derivedKiGrade = derivePanNetGradeFromKi67(v.ki67Pct);

  // ---------- Gate 1 (`route_adequacy_contamination`) ----------
  const hasGiContam = has('Gastric foveolar / duodenal brush-border epithelium (contaminant)')
    || has('Thin wispy mucin (possible gastric contaminant)')
    || adeq === 'Adequate, limited by gastrointestinal contamination';
  const acinarTrap = lesionType === 'Solid mass'
    && cat === WHO_CAT.II
    && (v.benignDx || 'Benign ductal and acinar epithelium') === 'Benign ductal and acinar epithelium'
    && has('Benign acinar grape-like clusters')
    && !has('Benign honeycomb ductal sheets');

  const gate1Settled = Boolean(str(v.adequacy)) && (adeq !== 'Inadequate' || Boolean(str(v.inadequacyReason))) && !acinarTrap;
  let routeCaveat = '';
  if (giRoute === 'Transgastric') {
    routeCaveat = 'Transgastric route: screen out regular foveolar mucin-cap sheets & thin wispy gastric mucin.';
  } else if (giRoute === 'Transduodenal') {
    routeCaveat = 'Transduodenal route: screen out striated brush-border enterocytes & punched-out goblet cells.';
  } else if (giRoute === 'ERCP intraductal' || brushing) {
    routeCaveat = 'ERCP brushing route: weigh prior biliary stenting / cholangitis / stones before calling dysplasia.';
  } else {
    routeCaveat = 'Percutaneous route: bypasses GI mucosa (extracellular mucin is true lesional mucin).';
  }
  if (acinarTrap) {
    routeCaveat += ' [Solid-mass acinar trap: pure acinar clusters without lesion representation belong in WHO Category I!]';
  }

  const gate1 = {
    id: 'route_adequacy_contamination',
    title: 'Gate 1 · Sampling Route, Adequacy & GI Contamination Filter',
    state: gate1Settled ? 'settled' : 'next',
    summary: `${specType}${str(v.specimenName) ? ` (${v.specimenName})` : ''} · ${lesionType} · Route: ${giRoute} · Adequacy: ${adeq}${hasGiContam ? ' [GI contaminant flagged]' : ''}. ${routeCaveat}`,
    rule: 'WHO 2023 adequacy rules: (1) Transgastric (body/tail) & transduodenal (head/uncinate) GI mucosa/mucin alone without thick colloid mucin, CEA >=192, glucose <50 or KRAS/GNAS = Category I; (2) Normal acinar parenchyma alone when targeting a discrete solid mass = Category I; (3) Acellular cyst fluid WITH thick colloid mucin, CEA >=192, glucose <50 or KRAS/GNAS is Adequate for Category IV (PaN-low)!',
    quickField: 'adequacy',
    jumpField: 'giRoute',
    quickPills: [
      makeFieldPill(v, 'giRoute', 'Transgastric', 'Not stated', 'Transgastric (body/tail)', 'Set EUS needle route to Transgastric (gastric foveolar contaminant watch)'),
      makeFieldPill(v, 'giRoute', 'Transduodenal', 'Not stated', 'Transduodenal (head/uncinate)', 'Set EUS needle route to Transduodenal (duodenal brush-border/goblet contaminant watch)'),
      {
        id: 'g1_cyst_mode',
        label: 'Cyst fluid EUS-FNA',
        title: 'Switch specimen to Pancreatic cyst fluid (EUS-FNA) and activate Cyst-Fluid Multimodal Chemistry arm',
        active: cystic,
        patch: cystic
          ? { specimenType: 'Pancreas EUS-FNA', lesionType: 'Solid mass', giRoute: 'Transduodenal' }
          : { specimenType: 'Pancreatic cyst fluid (EUS-FNA)', lesionType: 'Cystic lesion', giRoute: 'Transgastric' },
        getPatch: (curV) => (isCysticLesion(curV)
          ? { specimenType: 'Pancreas EUS-FNA', lesionType: 'Solid mass', giRoute: 'Transduodenal' }
          : { specimenType: 'Pancreatic cyst fluid (EUS-FNA)', lesionType: 'Cystic lesion', giRoute: 'Transgastric' }),
        toast: cystic ? 'Switched to Solid Pancreas EUS-FNA' : 'Switched to Pancreatic cyst fluid (EUS-FNA)',
      },
      {
        id: 'g1_ercp_brush',
        label: 'ERCP bile duct brushing',
        title: 'Switch specimen to Bile duct brushing (ERCP intraductal)',
        active: v.specimenType === 'Bile duct brushing',
        patch: {
          specimenType: 'Bile duct brushing',
          lesionType: 'Ductal stricture / brushing',
          giRoute: 'ERCP intraductal',
          ...(v.specimenName === 'head mass' || v.specimenName === 'tail cyst' ? { specimenName: 'common bile duct' } : {}),
        },
        getPatch: (curV) => ({
          specimenType: 'Bile duct brushing',
          lesionType: 'Ductal stricture / brushing',
          giRoute: 'ERCP intraductal',
          ...(curV?.specimenName === 'head mass' || curV?.specimenName === 'tail cyst' ? { specimenName: 'common bile duct' } : {}),
        }),
        toast: 'Bile duct brushing (ERCP)',
      },
      {
        id: 'g1_cat1_gi_contam',
        label: 'GI contaminant only (Cat I)',
        title: 'Mark specimen Inadequate due to pure gastrointestinal mucosal contamination (WHO Category I)',
        active: adeq === 'Inadequate' && v.inadequacyReason === 'Gastrointestinal mucosal contamination only (gastric / duodenal epithelium and mucin)',
        patch: {
          adequacy: 'Inadequate',
          inadequacyReason: 'Gastrointestinal mucosal contamination only (gastric / duodenal epithelium and mucin)',
          category: WHO_CAT.I,
        },
        getPatch: () => ({
          adequacy: 'Inadequate',
          inadequacyReason: 'Gastrointestinal mucosal contamination only (gastric / duodenal epithelium and mucin)',
          category: WHO_CAT.I,
        }),
        toast: 'WHO Category I: GI mucosal contamination only',
      },
      {
        id: 'g1_cat1_acinar_trap',
        label: 'Acinar-only solid trap (Cat I)',
        title: 'Mark solid-mass aspirate Inadequate when only normal acinar parenchyma was sampled (WHO Category I)',
        active: adeq === 'Inadequate' && v.inadequacyReason === 'Benign pancreatic acinar parenchyma only, unrepresentative of solid mass',
        patch: {
          adequacy: 'Inadequate',
          inadequacyReason: 'Benign pancreatic acinar parenchyma only, unrepresentative of solid mass',
          category: WHO_CAT.I,
        },
        getPatch: () => ({
          adequacy: 'Inadequate',
          inadequacyReason: 'Benign pancreatic acinar parenchyma only, unrepresentative of solid mass',
          category: WHO_CAT.I,
        }),
        toast: 'WHO Category I: Benign acinar parenchyma only on solid mass',
      },
    ],
    atlasTarget: ATLAS.catI,
    source: SRC.whoPb,
  };

  // ---------- Gate 2 (`cyst_chemistry_or_solid_arch`) ----------
  let gate2;
  if (cystic) {
    const chemSummaryBits = [];
    if (v.stringSign && v.stringSign !== 'Not assessed') chemSummaryBits.push(`String sign: ${v.stringSign}`);
    if (cea !== null) chemSummaryBits.push(`CEA ${cea} ng/ml (${cea >= 192 ? '>=192 mucinous' : (cea < 5 ? '<5 serous/pseudocyst' : 'indeterminate 5-191')})`);
    if (glu !== null) chemSummaryBits.push(`Glucose ${glu} mg/dl (${glu < 50 ? '<50 mucinous' : '>=50 non-mucinous'})`);
    if (amy !== null) chemSummaryBits.push(`Amylase ${amy} U/L (${amy < 250 ? '<250 excludes pseudocyst' : '>=250 duct-connected / pseudocyst'})`);
    if (mol !== 'Not performed') chemSummaryBits.push(`NGS: ${mol}`);

    const gate2Settled = Boolean(
      cea !== null
      || glu !== null
      || (v.stringSign && v.stringSign !== 'Not assessed')
      || (mol !== 'Not performed' && mol !== 'Pending')
      || has('Thick colloid-like extracellular mucin')
      || has('Glycogen-rich cuboidal clear cells')
      || has('Yellow hematoidin pigment and histiocytes')
    );

    gate2 = {
      id: 'cyst_chemistry_or_solid_arch',
      title: 'Gate 2 · Cyst-Fluid Multimodal Chemistry & Molecular Triage',
      state: gate2Settled ? 'settled' : 'next',
      summary: chemSummaryBits.length
        ? chemSummaryBits.join(' · ')
        : 'Cystic arm active — record thick colloid mucin, string sign, cyst CEA (ng/ml), intracystic glucose (mg/dl), amylase (U/L), or NGS drivers below.',
      rule: 'Multimodal cyst rules (Checks-only cut-offs): CEA >=192 ng/ml (~84% specific) OR intracystic glucose <50 mg/dl (~90%+ sensitive) OR thick colloid mucin with mucinophages OR KRAS/GNAS mutation = Mucinous cyst (IPMN if GNAS+; MCN if body/tail female GNAS-). CEA <5 ng/ml + glucose >=50 + VHL / glycogen cuboidal clear cells = Serous cystadenoma (WHO Cat II). Amylase <250 U/L excludes pseudocyst.',
      quickField: 'cystMolecular',
      jumpField: 'cystCea',
      quickPills: [
        makeFieldPill(v, 'stringSign', 'Positive (viscous / mucinous)', 'Not assessed', 'String sign +', 'Record positive viscous string sign'),
        makeMultiTogglePill(v, 'features', 'Thick colloid-like extracellular mucin', PB_FEATURE_ORDER, 'Thick colloid mucin +', 'Toggle thick colloid-like neoplastic extracellular mucin'),
        makeMultiTogglePill(v, 'features', 'Mucinophages', PB_FEATURE_ORDER, 'Mucinophages +', 'Toggle degenerating mucinophages within mucin'),
        makeFieldPill(v, 'cystMolecular', 'KRAS and GNAS mutations detected', 'Not performed', 'KRAS + GNAS (IPMN)', 'Record dual KRAS and GNAS mutations (diagnostic of IPMN)'),
        makeFieldPill(v, 'cystMolecular', 'VHL alteration detected', 'Not performed', 'VHL + (Serous)', 'Record VHL alteration (diagnostic of serous cystadenoma)'),
        makeMultiTogglePill(v, 'features', 'Glycogen-rich cuboidal clear cells', PB_FEATURE_ORDER, 'Glycogen clear cells +', 'Toggle bland glycogen-rich cuboidal clear cells (serous cystadenoma)'),
        makeMultiTogglePill(v, 'features', 'Yellow hematoidin pigment and histiocytes', PB_FEATURE_ORDER, 'Haematoidin / pseudocyst +', 'Toggle yellow haematoidin pigment and histiocytes (pseudocyst)'),
      ],
      atlasTarget: ATLAS.featMucin,
      source: SRC.cystMol,
    };
  } else {
    const solidFeats = feats.filter((f) => ![
      'Thin wispy mucin (possible gastric contaminant)',
      'Gastric foveolar / duodenal brush-border epithelium (contaminant)',
    ].includes(f));
    const gate2Settled = solidFeats.length > 0;
    const solidAtlas = has('Plasmacytoid cells with salt-and-pepper chromatin') || has('Branching papillary fronds with myxoid fibrovascular stalks')
      ? ATLAS.featNetSpn
      : ATLAS.featPdac;

    gate2 = {
      id: 'cyst_chemistry_or_solid_arch',
      title: `Gate 2 · ${brushing ? 'Ductal Brushing' : 'Solid Mass'} Cytomorphological Architecture`,
      state: gate2Settled ? 'settled' : 'next',
      summary: solidFeats.length
        ? `Recorded cytomorphology (${solidFeats.length}): ${solidFeats.join(', ')}.`
        : 'Record architectural and nuclear discriminators below (PDAC 4:1 drunken honeycomb vs plasmacytoid PanNET vs myxoid papillary SPN).',
      rule: 'Solid / brushing discriminators: PDAC & cholangiocarcinoma require loss of honeycomb polarity ("drunken honeycomb"), >=4:1 anisonucleosis within the same sheet, irregular angulated nuclear contours, parachromatin clearing and single intact malignant cells. PanNET shows discohesive plasmacytoid cells with salt-and-pepper chromatin; SPN shows myxoid/hyalinised branching stalks + nuclear grooves; Acinar cell Ca shows zymogen acini + prominent single nucleoli without normal ducts.',
      jumpField: 'features',
      quickPills: [
        makeMultiTogglePill(v, 'features', 'Drunken honeycomb sheets with loss of polarity', PB_FEATURE_ORDER, 'Drunken honeycomb +', 'Toggle drunken honeycomb sheets with loss of nuclear polarity (PDAC / cholangiocarcinoma)'),
        makeMultiTogglePill(v, 'features', 'Anisonucleosis (4:1 or greater nuclear size variation)', PB_FEATURE_ORDER, '>=4:1 anisonucleosis +', 'Toggle >=4:1 nuclear size variation within the same epithelial sheet'),
        makeMultiTogglePill(v, 'features', 'Single intact malignant cells', PB_FEATURE_ORDER, 'Single malignant cells +', 'Toggle single intact malignant cells (key feature over reactive pancreatitis/stent atypia)'),
        makeMultiTogglePill(v, 'features', 'Irregular nuclear membranes', PB_FEATURE_ORDER, 'Irregular nuclear membranes +', 'Toggle irregular angulated/notched nuclear membranes'),
        makeMultiTogglePill(v, 'features', 'Plasmacytoid cells with salt-and-pepper chromatin', PB_FEATURE_ORDER, 'Plasmacytoid salt-and-pepper +', 'Toggle plasmacytoid neuroendocrine cells with salt-and-pepper chromatin (PanNET)'),
        makeMultiTogglePill(v, 'features', 'Branching papillary fronds with myxoid fibrovascular stalks', PB_FEATURE_ORDER, 'Myxoid papillary fronds +', 'Toggle branching papillary fronds with myxoid fibrovascular stalks (SPN)'),
        makeMultiTogglePill(v, 'features', 'Nuclear grooves', PB_FEATURE_ORDER, 'Nuclear grooves +', 'Toggle longitudinal coffee-bean nuclear grooves (SPN)'),
      ],
      atlasTarget: solidAtlas,
      source: SRC.whoPb,
    };
  }

  // ---------- Gate 3 (`pan_low_vs_pan_high_who2023`) ----------
  const tierAligned = Boolean(str(v.category)) && cat === derived.category;
  const gate3Atlas = cat.startsWith('IV.')
    ? ATLAS.catIV
    : (cat.startsWith('V.')
      ? ATLAS.catV
      : (cat.startsWith('VI.')
        ? ATLAS.catVI
        : (cat.startsWith('VII.') ? ATLAS.catVII : (cat.startsWith('III.') ? ATLAS.catIII : ATLAS.catII))));

  const gate3 = {
    id: 'pan_low_vs_pan_high_who2023',
    title: 'Gate 3 · WHO 2023 Tier Derivation (PaN-low vs PaN-high & Reclassifications)',
    state: tierAligned ? 'settled' : 'next',
    summary: `Form category: ${cat} · Engine-derived WHO 2023 tier: ${derived.category} (${derived.subLabel}) — ${derived.basis}.`,
    rule: 'WHO 2023 key rules: (1) PaN-low (IV) vs PaN-high (V) turns on small (<12 um, <1 duodenal enterocyte) high-N:C tight atypical epithelial buds, background necrosis, or late TP53/SMAD4/CDKN2A/PIK3CA alteration; (2) Serous cystadenoma sits in Category II (Benign), never PaN-low; (3) ALL PanNETs (including Grade 1!) and Solid pseudopapillary neoplasms sit in Category VII (Malignant), never Category IV!',
    quickField: 'category',
    jumpField: 'category',
    quickPills: [
      {
        id: 'apply_derived_who2023',
        label: `Apply derived WHO 2023 tier (${derived.category.split('.')[0]})`,
        title: `Set WHO 2023 category and sub-diagnosis to "${derived.category} — ${derived.subLabel}"`,
        active: tierAligned,
        patch: derived.patch,
        getPatch: (curV) => suggestWho2023Tier(curV).patch,
        toast: `Applied ${derived.category}`,
      },
      makeMultiTogglePill(
        v,
        'features',
        'Small high-N:C atypical epithelial cells (<12 um)',
        PB_FEATURE_ORDER,
        '<12 um high-N:C cells + (PaN-high)',
        'Toggle small (<12 um) high-N:C rounded atypical epithelial cells (upgrades mucinous cyst to WHO V PaN-high)'
      ),
      makeMultiTogglePill(
        v,
        'features',
        'Necrosis',
        PB_FEATURE_ORDER,
        'Necrosis +',
        'Toggle background tumour necrosis (high-grade / malignant criterion)'
      ),
      makeFieldPill(
        v,
        'cystMolecular',
        'KRAS / GNAS with high-risk TP53, SMAD4, CDKN2A or PIK3CA alteration',
        'Not performed',
        'High-risk TP53/SMAD4/CDKN2A +',
        'Record late high-risk molecular progression (upgrades mucinous cyst to WHO V PaN-high / malignancy)'
      ),
    ],
    atlasTarget: gate3Atlas,
    source: SRC.whoPb,
  };

  // ---------- Gate 4 (`cellblock_ki67_hold`) ----------
  const isPanNetActive = (cat === WHO_CAT.VII && v.malignantDx === 'Pancreatic neuroendocrine tumour (PanNET)')
    || (cat === WHO_CAT.VI && v.suspDx === 'Pancreatic neuroendocrine tumour')
    || has('Plasmacytoid cells with salt-and-pepper chromatin')
    || hasIhc('INSM1 / synaptophysin / chromogranin A positive');
  const kiMismatch = isPanNetActive && derivedKiGrade && v.pannetGrade && v.pannetGrade !== 'Not graded on cytology' && v.pannetGrade !== derivedKiGrade;
  const recs = computePbHoldRecommendations(v, derived);

  const gate4Settled = !kiMismatch && (
    ihc.length > 0
    || ki !== null
    || Boolean(str(v.ancillary))
    || cat === WHO_CAT.I
    || (cat === WHO_CAT.II && !['Autoimmune pancreatitis', 'Intrapancreatic accessory spleen'].includes(v.benignDx || ''))
    || (cat === WHO_CAT.IV && recs.recommendedIhc.length === 0)
  );

  const gate4Bits = [];
  if (ihc.length) gate4Bits.push(`Cell-block IHC: ${ihc.join(', ')}`);
  if (ki !== null) gate4Bits.push(`Ki-67: ${ki}%${derivedKiGrade ? ` (-> ${derivedKiGrade.split(' (')[0]})` : ''}`);
  if (kiMismatch) gate4Bits.push(`[Grade mismatch: form has ${v.pannetGrade} vs derived ${derivedKiGrade}]`);
  if (!gate4Bits.length) gate4Bits.push('No cell-block IHC or Ki-67 recorded yet — toggle lineage markers below or click Queue Hold to order QMH stains.');

  const gate4Pills = [
    makeMultiTogglePill(v, 'pbIhc', 'SMAD4 (DPC4) loss', PB_IHC_ORDER, 'SMAD4 loss', 'Toggle loss of SMAD4 (DPC4) expression on cell block (PDAC / high-grade biliary carcinoma)'),
    makeMultiTogglePill(v, 'pbIhc', 'p53 aberrant (overexpression or null)', PB_IHC_ORDER, 'p53 aberrant', 'Toggle aberrant p53 (overexpression or complete null) on cell block'),
    makeMultiTogglePill(
      v,
      'pbIhc',
      'INSM1 / synaptophysin / chromogranin A positive',
      PB_IHC_ORDER,
      'INSM1 / Syn / CgA + (NET)',
      'Toggle neuroendocrine cell-block positivity (INSM1 / synaptophysin / chromogranin A)',
      { category: WHO_CAT.VII, malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)' }
    ),
    makeMultiTogglePill(
      v,
      'pbIhc',
      'Beta-catenin nuclear positive (with CD10 / LEF1)',
      PB_IHC_ORDER,
      'Beta-catenin nuclear + (SPN)',
      'Toggle aberrant nuclear beta-catenin (with CD10 / LEF1) confirming solid pseudopapillary neoplasm',
      { category: WHO_CAT.VII, malignantDx: 'Solid pseudopapillary neoplasm' }
    ),
    makeMultiTogglePill(
      v,
      'pbIhc',
      'Trypsin / BCL10 positive',
      PB_IHC_ORDER,
      'Trypsin / BCL10 + (Acinar)',
      'Toggle acinar cell-block positivity (trypsin / BCL10)',
      { category: WHO_CAT.VII, malignantDx: 'Acinar cell carcinoma' }
    ),
    makeMultiTogglePill(
      v,
      'pbIhc',
      'IgG4-rich plasma cells',
      PB_IHC_ORDER,
      'IgG4-rich + (AIP)',
      'Toggle IgG4-rich plasma cells on cell block (autoimmune pancreatitis)',
      { category: WHO_CAT.II, benignDx: 'Autoimmune pancreatitis' }
    ),
    makeMultiTogglePill(
      v,
      'pbIhc',
      'CD68 / CD8 littoral-cell positive (accessory spleen)',
      PB_IHC_ORDER,
      'CD68 / CD8 + (Spleen)',
      'Toggle CD68 / CD8 splenic littoral-cell positivity (intrapancreatic accessory spleen)',
      { category: WHO_CAT.II, benignDx: 'Intrapancreatic accessory spleen' }
    ),
  ];

  if (derivedKiGrade) {
    gate4Pills.push({
      id: 'sync_pannet_grade',
      label: `Sync ${derivedKiGrade.split(' (')[0]}`,
      title: `Set PanNET WHO grade on form to "${derivedKiGrade}" from Ki-67 ${ki}%`,
      active: v.pannetGrade === derivedKiGrade && cat === WHO_CAT.VII && v.malignantDx === 'Pancreatic neuroendocrine tumour (PanNET)',
      patch: {
        category: WHO_CAT.VII,
        malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)',
        pannetGrade: derivedKiGrade,
      },
      getPatch: (curV) => {
        const g = derivePanNetGradeFromKi67(curV?.ki67Pct);
        return g ? {
          category: WHO_CAT.VII,
          malignantDx: 'Pancreatic neuroendocrine tumour (PanNET)',
          pannetGrade: g,
        } : {};
      },
      toast: `PanNET grade: ${derivedKiGrade}`,
    });
  }

  const gate4 = {
    id: 'cellblock_ki67_hold',
    title: 'Gate 4 · Cell-Block IHC, PanNET Ki-67 Grading & Queue Hold',
    state: gate4Settled ? 'settled' : 'next',
    summary: gate4Bits.join(' · '),
    rule: 'Cell-block triage: PDAC/cholangiocarcinoma = p53 aberrant (~75%) & SMAD4 loss (~55%) with CK7+/CK19+/mCEA+; PanNET = Synaptophysin+, Chromogranin A+, INSM1+, SSTR2A+, ATRX & hot-spot Ki-67 (>=500 cells: G1 <3%, G2 3-20%, G3 >20%); SPN = nuclear Beta-catenin+, LEF1+, CD10+, PR+ & Chromogranin A- (remember SPN can be weakly synaptophysin+!); AIP = IgG4 & IgG; Accessory spleen = CD68 & CD8.',
    quickField: 'ki67Pct',
    alwaysShowQuickField: true,
    jumpField: 'pbIhc',
    quickPills: gate4Pills,
    atlasTarget: isPanNetActive ? ATLAS.malNet : (hasIhc('Beta-catenin nuclear positive (with CD10 / LEF1)') ? ATLAS.malSpn : ATLAS.malPdac),
    source: SRC.qmhNet,
  };

  const nextBits = [];
  if (!tierAligned) {
    nextBits.push(`Review WHO 2023 tier (${derived.category.split('.')[0]} suggested)`);
  }
  if (kiMismatch) {
    nextBits.push(`Sync PanNET grade (${derivedKiGrade.split(' (')[0]})`);
  }
  if (recs.recommendedIhc.length) nextBits.push(`QMH IHC: ${recs.recommendedIhc.join(', ')}`);
  if (recs.recommendedSpecial.length) nextBits.push(`Special: ${recs.recommendedSpecial.join(', ')}`);
  if (recs.recommendedMol.length) nextBits.push(`Molecular: ${recs.recommendedMol.join(', ')}`);
  const nextTest = nextBits.join(' · ');

  const headline = `${derived.category.split(' (')[0]} — ${derived.subLabel}`;
  const derivationBasis = derived.basis;

  return {
    specimenType: specType,
    lesionType,
    giRoute,
    isCystic: cystic,
    isBrushing: brushing,
    category: cat,
    derivedCategory: derived.category,
    derivedSubLabel: derived.subLabel,
    derivedPatch: derived.patch,
    derivedKiGrade,
    tierAligned,
    matchedMatrixGroup,
    funnelSteps: [gate1, gate2, gate3, gate4],
    discriminatorCards: buildPancreasBiliaryFnaMatrixCards(matchedMatrixGroup, v),
    recommendedIhc: recs.recommendedIhc,
    recommendedSpecial: recs.recommendedSpecial,
    recommendedMol: recs.recommendedMol,
    extraReasons: [],
    headline,
    nextTest,
    derivationBasis,
  };
}

/**
 * Build the normalised `view` model consumed by `src/algodrawer.js` (`renderAlgoDrawer`)
 * for `pancreas_biliary_fna`.
 */
export function buildPancreasBiliaryFnaAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = derivePancreasBiliaryFna(v);

  const contextPills = [d.lesionType];
  if (d.giRoute && d.giRoute !== 'Not stated') contextPills.push(d.giRoute);
  if (d.isCystic && num(v.cystCea) !== null) contextPills.push(`CEA ${num(v.cystCea)}`);
  if (d.isCystic && num(v.cystGlucose) !== null) contextPills.push(`Glu ${num(v.cystGlucose)}`);
  if (num(v.ki67Pct) !== null) contextPills.push(`Ki-67 ${num(v.ki67Pct)}%`);

  const groupIds = PANCREAS_FNA_MATRIX_GROUPS.map((g) => g.id);
  const requestedGroup = drawerState.matrixGroup || drawerState.matrixFamily || '';
  const activeMatrixGroup = groupIds.includes(requestedGroup) ? requestedGroup : d.matchedMatrixGroup;

  const matrixCards = activeMatrixGroup === d.matchedMatrixGroup
    ? d.discriminatorCards
    : buildPancreasBiliaryFnaMatrixCards(activeMatrixGroup, v);

  const hasOverride = Boolean(str(v.category)) && !d.tierAligned;
  const patchOnHold = (d.recommendedMol.length && (!v.cystMolecular || v.cystMolecular === 'Not performed'))
    ? { cystMolecular: 'Pending' }
    : {};

  return {
    rawDerivation: d,
    badge: 'WHO 2023 Pancreaticobiliary FNA',
    title: `${d.specimenType}${str(v.specimenName) ? ` · ${v.specimenName}` : ''}`,
    contextPills,
    stripAriaLabel: 'WHO 2023 Pancreaticobiliary FNA and brushing algorithmic summary',
    stripTitle: d.headline,
    stripPills: [
      {
        text: d.category.split('.')[0] ? `WHO ${d.category.split('.')[0]}` : 'WHO 2023',
        cls: d.tierAligned ? 'cns-comp-pill' : 'cns-stage-pill is-prelim',
      },
    ],
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: PANCREAS_FNA_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.title,
      matched: grp.id === d.matchedMatrixGroup,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'WHO 2023 Derived Pancreaticobiliary Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride,
      overrideBadge: 'Form differs from derived tier',
      clearLabel: 'Apply derived WHO tier',
      clearTitle: `Sync form category to "${d.derivedCategory}"`,
      clearPatch: d.derivedPatch,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: `Put part on Hold and queue pending QMH cell-block / molecular work-up (${[...d.recommendedIhc, ...d.recommendedSpecial, ...d.recommendedMol].join(', ') || 'cell block'})`,
        recommendedIhc: d.recommendedIhc,
        recommendedSpecial: d.recommendedSpecial,
        recommendedMol: d.recommendedMol,
        extraReasons: d.extraReasons,
        patchOnHold,
      },
    },
  };
}

/**
 * Render the Layout-B Slide-over Algorithm Drawer for `pancreas_biliary_fna`.
 */
export function renderPancreasBiliaryFnaAlgoDrawer(container, ctx = {}) {
  const view = ctx.view || buildPancreasBiliaryFnaAlgoView(ctx.part?.values || {}, ctx.drawerState || {});
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ctx.onChooseMatrixEntity || ((card) => {
      if (card?.choosePatch && ctx.onApplyPatch) ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
    }),
    onClearOverrides: ctx.onClearOverrides || ((patch) => {
      if (patch && ctx.onApplyPatch) ctx.onApplyPatch(patch, 'Applied derived WHO 2023 tier');
    }),
    onQueueHold: (hold, rawD) => {
      if (ctx.onQueueHold) ctx.onQueueHold(hold, rawD);
      else if (ctx.onQueueHoldAndPrelim) ctx.onQueueHoldAndPrelim(rawD);
    },
  });
}
