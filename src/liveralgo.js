/**
 * Medical, Donor & Allograft Liver Biopsy Algorithmic Workstation (`liver_biopsy`).
 *
 * Pure zero-DOM ES module powering the Layout-B Slide-over Diagnostic Algorithm Drawer
 * (`src/algodrawer.js`) and top summary strip for medical, time-zero donor, and
 * post-transplant allograft liver biopsies.
 *
 * Reuses all semi-quantitative scoring calculators from `src/staging/liver.js` and
 * diagnostic helpers from `generators/liver_biopsy.js` so drawer guidance, live scores,
 * and generated reports never drift.
 *
 * Clinical grounding (never printed in released report prose):
 *   - Biopsy adequacy & patterns: RCPath G064 Tissue Pathways (2020) & BSG/RCR/RCPath (Gut 2020)
 *   - Autoimmune hepatitis: IAIHG 2022 consensus histology criteria (Lohse et al. 2022) & 2008 simplified
 *   - Chronic hepatitis grading/staging: Ishak modified HAI (/14 for AIH; /18 otherwise), METAVIR, Batts-Ludwig
 *   - Primary biliary cholangitis & ductopenia: Nakanuma 2010 staging (stage 1–4) & >=50% bile-duct loss
 *   - Steatotic liver disease: NASH CRN / Kleiner 2005 NAS (0–8) & Bedossa 2012/2014 SAF & FLIP algorithm
 *   - Liver allograft biopsy: Banff 2016 global assessment & Rejection Activity Index (RAI 0–9)
 *   - Donor time-zero biopsy: Banff 2022 3-step fat assessment, Sabry 2025 IRI grading, UCLA / Clin Transplant Res 2025
 *   - Siderosis: Scheuer grade (Searle modification, grades 1–4) & zonal/cellular distribution
 */

import {
  scoreOf,
  ishakHai,
  metavirActivity,
  METAVIR_ACTIVITY_WORDS,
  BATTS_GRADE_WORDS,
  nas,
  steatosisGrade,
  flip,
  rai,
  nakanumaStage,
  NAKANUMA_STAGE_WORDS,
  STAGE_SYSTEMS,
  stageOf,
  stageIssues,
  adequacyOf,
  FEW_PORTAL_TRACTS,
} from './staging/liver.js';
import {
  aih2022,
  adequacyTier,
  patternOf,
  isAih,
  isPbc,
  isDonor,
  metavirActivityOf,
  nakanumaOf,
  safOf,
  activityOf,
  mainLine,
} from '../generators/liver_biopsy.js';
import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export { resolveAtlasTarget };

export const LIVER_TEMPLATE_ID = 'liver_biopsy';

export const LIVER_PATTERNS = Object.freeze([
  'Hepatitic',
  'Biliary',
  'Steatotic',
  'Transplant',
  'Donor (time zero)',
  'Other',
  'No significant abnormality',
]);

/** Mirrors `stageSystem.defaultByField` on `schemas/liver_biopsy.json`. */
export const PATTERN_DEFAULT_STAGE_SYSTEM = Object.freeze({
  Hepatitic: 'Ishak',
  Biliary: '',
  Steatotic: 'NASH CRN',
  Transplant: '',
  'Donor (time zero)': 'Ishak',
  Other: '',
  'No significant abnormality': '',
});

export const PATTERN_TO_MATRIX_GROUP = Object.freeze({
  Hepatitic: 'hepatitic',
  Biliary: 'biliary',
  Steatotic: 'steatotic',
  Transplant: 'transplant',
  'Donor (time zero)': 'donor',
  Other: 'other',
  'No significant abnormality': 'other',
});

export const LIVER_MATRIX_GROUPS = Object.freeze([
  Object.freeze({
    id: 'hepatitic',
    label: 'Hepatitic',
    shortLabel: 'Hepatitic',
    title: 'Hepatitic pattern \u2014 AIH, Chronic HBV/HCV, DILI & Acute Hepatitis',
    pattern: 'Hepatitic',
  }),
  Object.freeze({
    id: 'biliary',
    label: 'Biliary',
    shortLabel: 'Biliary',
    title: 'Biliary pattern \u2014 PBC, PSC, Large-Duct Obstruction & Cholestatic DILI',
    pattern: 'Biliary',
  }),
  Object.freeze({
    id: 'steatotic',
    label: 'Steatotic',
    shortLabel: 'Steatotic',
    title: 'Steatotic pattern \u2014 MASH, MASLD, Alcohol-Related & Drug Steatosis',
    pattern: 'Steatotic',
  }),
  Object.freeze({
    id: 'transplant',
    label: 'Transplant',
    shortLabel: 'Transplant',
    title: 'Transplant allograft \u2014 Banff TCMR, Central Perivenulitis, Chronic Rejection & Preservation Injury',
    pattern: 'Transplant',
  }),
  Object.freeze({
    id: 'donor',
    label: 'Donor Time-Zero',
    shortLabel: 'Donor Time-Zero',
    title: 'Donor liver (time zero) \u2014 Banff 3-Step Steatosis, Post-Reperfusion IRI & Necrosis Risk',
    pattern: 'Donor (time zero)',
  }),
  Object.freeze({
    id: 'other',
    label: 'Outflow, Iron & Granuloma',
    shortLabel: 'Outflow / Iron / Granuloma',
    title: 'Other medical liver \u2014 Granulomas, Siderosis, Venous Outflow Obstruction & Reactive Hepatitis',
    pattern: 'Other',
  }),
]);

const RANK = Object.freeze({ Absent: 0, Minimal: 0, Mild: 1, Moderate: 2, Marked: 3 });
const rank = (x) => RANK[x] ?? 0;

const num = (v) => {
  const n = parseFloat(String(v ?? '').trim());
  return Number.isFinite(n) ? n : null;
};

const has = (list, item) => Array.isArray(list) && list.includes(item);

export function liverAlgoSupported(schemaOrId) {
  const id = typeof schemaOrId === 'string' ? schemaOrId : schemaOrId?.id;
  return id === LIVER_TEMPLATE_ID;
}

/**
 * Build an immutable `{ [fieldId]: nextArray }` toggle patch for multiselect schema fields
 * (`hepFeatures`, `bilFeatures`, `steatFeatures`, `txFeatures`, `dnOther`, `outflowFeatures`, `stains`).
 *
 * Accepts either:
 *   - `toggleArrayItemPatch(values, fieldId, itemOrItems)`
 *   - `toggleArrayItemPatch(fieldId, itemOrItems, currentArrayOrValues)`
 */
export function toggleArrayItemPatch(valuesOrFieldId, fieldIdOrItem, itemOrCurrent) {
  let fieldId = '';
  let target = null;
  let current = [];

  if (typeof valuesOrFieldId === 'string') {
    fieldId = valuesOrFieldId;
    target = fieldIdOrItem;
    if (Array.isArray(itemOrCurrent)) {
      current = itemOrCurrent;
    } else if (itemOrCurrent && typeof itemOrCurrent === 'object') {
      current = Array.isArray(itemOrCurrent[fieldId]) ? itemOrCurrent[fieldId] : [];
    }
  } else {
    const v = valuesOrFieldId || {};
    fieldId = String(fieldIdOrItem || '');
    target = itemOrCurrent;
    current = Array.isArray(v[fieldId]) ? v[fieldId] : [];
  }

  const items = (Array.isArray(target) ? target : [target]).filter(
    (x) => typeof x === 'string' && x.length > 0
  );
  const allPresent = items.length > 0 && items.every((x) => current.includes(x));
  const next = allPresent
    ? current.filter((x) => !items.includes(x))
    : [...current, ...items.filter((x) => !current.includes(x))];

  return { [fieldId]: next };
}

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

/**
 * Build a pattern-switch patch that automatically updates `stageSystem` to the new pattern's
 * linked default (and clears `stage` if incompatible with the target staging system).
 */
export function buildPatternSwitchPatch(values = {}, nextPattern, extra = {}) {
  const v = values || {};
  const targetStageSystem = Object.prototype.hasOwnProperty.call(extra, 'stageSystem')
    ? extra.stageSystem
    : (PATTERN_DEFAULT_STAGE_SYSTEM[nextPattern] ?? '');
  const patch = {
    pattern: nextPattern,
    stageSystem: targetStageSystem,
    ...extra,
  };
  const curStage = String(Object.prototype.hasOwnProperty.call(extra, 'stage') ? extra.stage : (v.stage ?? '')).trim();
  if (curStage && !Object.prototype.hasOwnProperty.call(extra, 'stage')) {
    const allowed = targetStageSystem ? STAGE_SYSTEMS[targetStageSystem]?.stages : null;
    if (!allowed || !allowed.includes(curStage)) {
      patch.stage = '';
    }
  }
  return patch;
}

function deriveAdequacyInfo(v) {
  const donor = isDonor(v);
  const coreLengthMm = num(v.coreLength);
  const portalTracts = num(v.portalTracts);
  const cores = num(v.cores);
  const fragmented = Boolean(v.fragmented);
  const lengthTier = adequacyOf(v.coreLength);
  const effectiveTier = adequacyTier(v);
  const explicitAdequacy = v.adequacy && v.adequacy !== 'Auto' ? v.adequacy : '';
  const hasMismatch = Boolean(explicitAdequacy && lengthTier && explicitAdequacy !== lengthTier && !donor);

  if (donor) {
    const sample = v.dnSample || 'Wedge';
    const donorAdequate = portalTracts === null ? null : portalTracts >= 6;
    const rcpathBsgTier = portalTracts === null ? null : (donorAdequate ? 'Good' : 'Compromised');
    let summary = '';
    if (portalTracts === null) {
      summary = `Donor ${sample.toLowerCase()} biopsy${coreLengthMm !== null ? ` (${coreLengthMm} mm)` : ''}: portal-tract count not yet recorded (\u22656 portal tracts is the standard donor threshold).`;
    } else if (donorAdequate) {
      summary = `Donor ${sample.toLowerCase()} biopsy${coreLengthMm !== null ? ` (${coreLengthMm} mm)` : ''} with ${portalTracts} portal tracts \u2014 meets \u22656 PT donor standard${fragmented ? ' (fragmented)' : ''}.`;
    } else {
      summary = `Donor ${sample.toLowerCase()} biopsy with ${portalTracts} portal tract${portalTracts === 1 ? '' : 's'} \u2014 below the \u22656 PT common donor threshold; interpret steatosis and fibrosis with caution.`;
    }
    return {
      isDonor: true,
      coreLengthMm,
      portalTracts,
      cores,
      fragmented,
      lengthTier: null,
      effectiveTier: rcpathBsgTier,
      rcpathBsgTier,
      fewPortalTracts: portalTracts !== null && portalTracts < 6,
      donorAdequate,
      hasMismatch: false,
      settled: portalTracts !== null,
      summary,
    };
  }

  const fewPortalTracts = portalTracts !== null && portalTracts <= FEW_PORTAL_TRACTS;
  let rcpathBsgTier = null;
  if (coreLengthMm !== null && coreLengthMm < 10) {
    rcpathBsgTier = 'Inadequate';
  } else if (coreLengthMm !== null && coreLengthMm > 20 && portalTracts !== null && portalTracts >= 11) {
    rcpathBsgTier = 'Good';
  } else if (
    (coreLengthMm !== null && coreLengthMm >= 10 && coreLengthMm <= 20)
    || (portalTracts !== null && portalTracts <= FEW_PORTAL_TRACTS)
  ) {
    rcpathBsgTier = 'Compromised';
  } else if (coreLengthMm !== null && coreLengthMm > 20) {
    rcpathBsgTier = 'Good';
  }

  const displayTier = explicitAdequacy || rcpathBsgTier || effectiveTier;
  const pieces = [];
  if (cores !== null) pieces.push(`${cores} ${fragmented ? 'fragmented ' : ''}core${cores === 1 ? '' : 's'}`);
  else if (fragmented) pieces.push('fragmented cores');
  if (coreLengthMm !== null) pieces.push(`${coreLengthMm} mm`);
  if (portalTracts !== null) pieces.push(`${portalTracts} PT`);

  let summary = '';
  if (!pieces.length) {
    summary = 'Record aggregate core length (mm) and complete portal-tract count (RCPath G064: Good >20 mm & \u226511 PT; Compromised 10\u201320 mm or \u226410 PT; Inadequate <10 mm).';
  } else {
    const tierDesc = displayTier === 'Good'
      ? 'Good (>20 mm & \u226511 PT)'
      : displayTier === 'Compromised'
        ? 'Compromised (10\u201320 mm or \u226410 PT \u2014 may underestimate grade/stage)'
        : displayTier === 'Inadequate'
          ? 'Inadequate (<10 mm \u2014 too small for full assessment)'
          : 'Awaiting complete length/PT metrics';
    summary = `${pieces.join(' \u00b7 ')} \u2192 ${tierDesc}.${hasMismatch ? ` Note: explicit "${explicitAdequacy}" overrides ${coreLengthMm} mm (${lengthTier}).` : ''}`;
  }

  return {
    isDonor: false,
    coreLengthMm,
    portalTracts,
    cores,
    fragmented,
    lengthTier,
    effectiveTier,
    rcpathBsgTier,
    fewPortalTracts,
    donorAdequate: null,
    hasMismatch,
    settled: coreLengthMm !== null && portalTracts !== null,
    summary,
  };
}

/**
 * Compute pattern-tailored pending stains using canonical `src/holdstains.js` (`COMMON_SPECIAL_STAINS`)
 * and QMH `src/ihcinventory.js` (`HOSPITAL_IHC_INVENTORY`) display names.
 */
export function deriveRecommendedStains(values = {}) {
  const v = values || {};
  const pattern = patternOf(v);
  const recorded = Array.isArray(v.stains) ? v.stains : [];
  const notes = String(v.additionalNotes || '');

  const hasRetic = has(recorded, 'Reticulin');
  const hasTrichrome = has(recorded, 'Masson trichrome');
  const hasDpas = has(recorded, 'D-PAS');
  const hasPerls = has(recorded, 'Perls');
  const hasOrcein = has(recorded, 'Orcein');
  const hasCk7 = has(recorded, 'CK7');
  const hasCk19 = has(recorded, 'CK19');
  const hasHbsag = has(recorded, 'HBsAg');

  const special = [];
  const ihc = [];
  const addSp = (name) => { if (!special.includes(name)) special.push(name); };
  const addIhc = (name) => { if (!ihc.includes(name)) ihc.push(name); };

  if (pattern === 'Hepatitic') {
    if (!hasRetic) addSp('Reticulin');
    if (!hasTrichrome) addSp('Masson trichrome');
    if (!hasDpas) addSp('PAS-D');
    if (!hasPerls) addSp('Perls Prussian blue');
    if (!hasOrcein && (v.hepDx === 'Chronic hepatitis B' || v.hepDx === 'Chronic hepatitis' || !v.hepDx)) {
      addSp('Orcein');
    }
    if (
      !hasHbsag
      && (
        v.hepDx === 'Chronic hepatitis B'
        || has(v.hepFeatures, 'Ground-glass hepatocytes')
        || !v.hepDx
        || v.hepDx === 'Chronic hepatitis'
      )
    ) {
      addIhc('HBsAg');
    }
    if (!hasCk7 && (has(v.hepFeatures, 'Bile duct injury') || has(v.hepFeatures, 'Canalicular cholestasis'))) {
      addIhc('CK7');
    }
  } else if (pattern === 'Biliary') {
    if (!hasRetic) addSp('Reticulin');
    if (!hasTrichrome) addSp('Masson trichrome');
    if (!hasOrcein) addSp('Orcein');
    if (!hasDpas) addSp('PAS-D');
    if (!hasPerls) addSp('Perls Prussian blue');
    if (!hasCk7) addIhc('CK7');
    if (
      !hasCk19
      && (
        has(v.bilFeatures, 'Bile duct loss')
        || (num(v.ductlessTracts) ?? 0) > 0
        || v.bilDx === 'Primary biliary cholangitis'
        || v.bilDx === 'Primary sclerosing cholangitis'
      )
    ) {
      addIhc('CK19');
    }
  } else if (pattern === 'Steatotic') {
    if (!hasTrichrome) addSp('Masson trichrome');
    if (!hasRetic) addSp('Reticulin');
    if (!hasPerls) addSp('Perls Prussian blue');
    if (!hasDpas) addSp('PAS-D');
  } else if (pattern === 'Transplant') {
    if (!hasTrichrome) addSp('Masson trichrome');
    if (!hasRetic) addSp('Reticulin');
    if (!hasDpas && has(v.txFeatures, 'Recurrent primary disease')) addSp('PAS-D');
    if (!/\bc4d\b/i.test(notes)) addIhc('C4d');
    if (!hasCk7 && (has(v.txFeatures, 'Bile duct loss') || has(v.txFeatures, 'Features of biliary obstruction'))) {
      addIhc('CK7');
    }
    if (!hasCk19 && has(v.txFeatures, 'Bile duct loss')) {
      addIhc('CK19');
    }
    if (has(v.txFeatures, 'Viral inclusions') && !/\bcmv\b/i.test(notes)) {
      addIhc('CMV');
    }
  } else if (pattern === 'Donor (time zero)') {
    if (!hasTrichrome) addSp('Masson trichrome');
    if (!hasRetic && ((v.fibrosis && v.fibrosis !== 'No fibrosis') || (v.stage && String(v.stage) !== '0'))) {
      addSp('Reticulin');
    }
    if (!hasDpas && has(v.dnOther, 'Alpha-1 antitrypsin globules')) {
      addSp('PAS');
      addSp('PAS-D');
    }
    if (!hasPerls && (v.dnTiming === 'Living-donor work-up' || v.dnDonor === 'Living')) {
      addSp('Perls Prussian blue');
    }
  } else if (pattern === 'Other') {
    const dx = v.otherDx || 'Granulomatous hepatitis';
    if (!hasRetic) addSp('Reticulin');
    if (!hasTrichrome) addSp('Masson trichrome');
    if (dx === 'Iron overload') {
      if (!hasPerls) addSp('Perls Prussian blue');
    } else if (dx === 'Granulomatous hepatitis') {
      if (!hasDpas) {
        addSp('PAS');
        addSp('PAS-D');
      }
      if (!hasPerls) addSp('Perls Prussian blue');
    } else {
      if (!hasPerls) addSp('Perls Prussian blue');
      if (!hasDpas) addSp('PAS-D');
    }
  } else {
    // No significant abnormality
    if (!hasRetic) addSp('Reticulin');
    if (!hasTrichrome) addSp('Masson trichrome');
    if (!hasPerls) addSp('Perls Prussian blue');
    if (!hasDpas) addSp('PAS-D');
  }

  return {
    recorded,
    hasConnectiveStain: hasRetic || hasTrichrome,
    recommendedSpecial: special,
    recommendedIhc: ihc,
  };
}

/**
 * Build live Discriminator Matrix cards for a given group (`hepatitic`, `biliary`, `steatotic`,
 * `transplant`, `donor`, `other`), or across all groups when `groupId === 'all'`.
 */
export function buildLiverMatrixCards(groupId = 'hepatitic', values = {}) {
  const v = values || {};
  const pat = patternOf(v);
  const recordedStains = Array.isArray(v.stains) ? v.stains : [];
  const aihDerived = aih2022(v);
  const effSteatGrade = scoreOf(v.nasSteatosis) ?? steatosisGrade(v.steatosisPct);
  const raiRes = rai({ portal: v.raiPortal, bileDuct: v.raiBileDuct, venous: v.raiVenous });
  const ldf = num(v.dnLdfPct);
  const sdf = num(v.dnSdfPct);
  const nec = num(v.dnNecrosisPct);
  const pt = num(v.portalTracts);
  const stEntry = stageOf(v.stageSystem, v.stage);

  const allCards = [
    // ==================== 1. HEPATITIC (5 cards) ====================
    {
      id: 'hep_aih',
      group: 'hepatitic',
      entity: 'Autoimmune hepatitis',
      gradeLabel: 'IAIHG 2022 \u00b7 Modified HAI /14 (without item D) & Ishak 0\u20136',
      atlasTarget: { fieldId: 'hepDx', groupHeading: 'Autoimmune hepatitis' },
      isSelected: pat === 'Hepatitic' && v.hepDx === 'Autoimmune hepatitis',
      choosePatch: buildPatternSwitchPatch(v, 'Hepatitic', {
        hepDx: 'Autoimmune hepatitis',
        aihSystem: 'IAIHG 2022',
        aihCategory: aihDerived === 'Possible AIH' ? 'Possible AIH' : 'Likely AIH',
        stageSystem: 'Ishak',
      }),
      criteria: [
        {
          label: 'Lymphoplasmacytic / plasma cell-rich infiltrate',
          state: ['Lymphoplasmacytic', 'Plasma cell-rich'].includes(v.infiltrate) || has(v.hepFeatures, 'Plasma cell clusters')
            ? 1
            : (['Mixed, with neutrophils', 'Mixed, with eosinophils'].includes(v.infiltrate) ? -1 : 0),
        },
        {
          label: 'More than mild interface or lobular hepatitis',
          state: rank(v.interface) > 1 || rank(v.lobular) > 1
            ? 1
            : (Boolean(v.pattern) && (!v.interface || v.interface === 'Absent') && (!v.lobular || v.lobular === 'Absent') ? -1 : 0),
        },
        {
          label: 'Rosettes or emperipolesis',
          state: has(v.hepFeatures, 'Hepatocyte rosettes') || has(v.hepFeatures, 'Emperipolesis') ? 1 : 0,
        },
        {
          label: 'No competing viral or biliary disease',
          state: v.otherDisease || (v.stHbsag && v.stHbsag !== 'Negative') || has(v.hepFeatures, 'Ground-glass hepatocytes')
            ? -1
            : (['Lymphoplasmacytic', 'Plasma cell-rich'].includes(v.infiltrate) ? 1 : 0),
        },
      ],
    },
    {
      id: 'hep_hbv',
      group: 'hepatitic',
      entity: 'Chronic hepatitis B',
      gradeLabel: 'Ground-glass hepatocytes / HBsAg+ \u00b7 Ishak /18 or METAVIR',
      atlasTarget: { fieldId: 'stHbsag', groupHeading: 'Ground-glass hepatocytes' },
      isSelected: pat === 'Hepatitic' && v.hepDx === 'Chronic hepatitis B',
      choosePatch: buildPatternSwitchPatch(v, 'Hepatitic', {
        hepDx: 'Chronic hepatitis B',
        stageSystem: ['METAVIR', 'Batts-Ludwig'].includes(v.stageSystem) ? v.stageSystem : 'Ishak',
      }),
      criteria: [
        {
          label: 'Ground-glass hepatocytes',
          state: has(v.hepFeatures, 'Ground-glass hepatocytes') ? 1 : 0,
        },
        {
          label: 'HBsAg or Orcein viral antigen positivity',
          state: (v.stHbsag && v.stHbsag !== 'Negative') || v.stOrcein === 'HBsAg in hepatocytes'
            ? 1
            : (has(recordedStains, 'HBsAg') && (!v.stHbsag || v.stHbsag === 'Negative') && !has(v.hepFeatures, 'Ground-glass hepatocytes') ? -1 : 0),
        },
        {
          label: 'HBcAg nuclear/cytoplasmic expression',
          state: has(recordedStains, 'HBcAg') && v.stHbcag && v.stHbcag !== 'Negative' ? 1 : 0,
        },
        {
          label: 'Mononuclear portal \u00b1 interface hepatitis',
          state: pat === 'Hepatitic' && ['Lymphocytic', 'Lymphoplasmacytic'].includes(v.infiltrate || 'Lymphocytic') ? 1 : 0,
        },
      ],
    },
    {
      id: 'hep_hcv',
      group: 'hepatitic',
      entity: 'Chronic hepatitis C',
      gradeLabel: 'Portal lymphoid aggregates, mild steatosis & duct injury \u00b7 METAVIR / Ishak',
      atlasTarget: { fieldId: 'hepDx', groupHeading: 'Chronic hepatitis B and C' },
      isSelected: pat === 'Hepatitic' && v.hepDx === 'Chronic hepatitis C',
      choosePatch: buildPatternSwitchPatch(v, 'Hepatitic', {
        hepDx: 'Chronic hepatitis C',
        stageSystem: ['METAVIR', 'Batts-Ludwig'].includes(v.stageSystem) ? v.stageSystem : 'Ishak',
      }),
      criteria: [
        {
          label: 'Portal lymphoid aggregates / follicles',
          state: has(v.hepFeatures, 'Portal lymphoid aggregates') ? 1 : 0,
        },
        {
          label: 'Macrovesicular steatosis or mild bile duct injury',
          state: has(v.hepFeatures, 'Steatosis') || has(v.hepFeatures, 'Bile duct injury') ? 1 : 0,
        },
        {
          label: 'HBsAg negative / no ground-glass cells',
          state: (v.stHbsag && v.stHbsag !== 'Negative') || has(v.hepFeatures, 'Ground-glass hepatocytes')
            ? -1
            : (has(recordedStains, 'HBsAg') && (!v.stHbsag || v.stHbsag === 'Negative') ? 1 : 0),
        },
      ],
    },
    {
      id: 'hep_dili',
      group: 'hepatitic',
      entity: 'Hepatitic drug-induced liver injury (DILI)',
      gradeLabel: 'Eosinophils, centrilobular/zonal necrosis or cholestatic overlap',
      atlasTarget: { fieldId: 'hepDx', groupHeading: 'Drug-induced liver injury' },
      isSelected: pat === 'Hepatitic' && v.hepDx === 'Drug-induced liver injury',
      choosePatch: buildPatternSwitchPatch(v, 'Hepatitic', {
        hepDx: 'Drug-induced liver injury',
        diliPattern: v.diliPattern || 'Acute hepatitis',
        stageSystem: 'Ishak',
      }),
      criteria: [
        {
          label: 'Prominent eosinophils',
          state: v.infiltrate === 'Mixed, with eosinophils' || has(v.hepFeatures, 'Eosinophils') ? 1 : 0,
        },
        {
          label: 'Centrilobular, zonal or submassive necrosis',
          state: has(v.hepFeatures, 'Centrilobular necrosis')
            || has(v.hepFeatures, 'Confluent necrosis')
            || ['Zonal necrosis', 'Submassive necrosis'].includes(v.diliPattern)
            ? 1
            : 0,
        },
        {
          label: 'Canalicular cholestasis or acidophil bodies',
          state: has(v.hepFeatures, 'Canalicular cholestasis') || has(v.hepFeatures, 'Acidophil bodies') ? 1 : 0,
        },
      ],
    },
    {
      id: 'hep_acute',
      group: 'hepatitic',
      entity: 'Acute hepatitis',
      gradeLabel: 'Lobular disarray, acidophil bodies & confluent/bridging necrosis',
      atlasTarget: { fieldId: 'hepDx', groupHeading: 'Acute hepatitis' },
      isSelected: pat === 'Hepatitic' && v.hepDx === 'Acute hepatitis',
      choosePatch: buildPatternSwitchPatch(v, 'Hepatitic', {
        hepDx: 'Acute hepatitis',
        gradeSystem: 'Not graded',
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Moderate\u2013marked lobular hepatitis',
          state: rank(v.lobular) >= 2 ? 1 : (pat === 'Hepatitic' && v.lobular === 'Absent' && v.hepDx === 'Acute hepatitis' ? -1 : 0),
        },
        {
          label: 'Acidophil bodies or confluent/bridging necrosis',
          state: has(v.hepFeatures, 'Acidophil bodies')
            || has(v.hepFeatures, 'Confluent necrosis')
            || has(v.hepFeatures, 'Bridging necrosis')
            ? 1
            : 0,
        },
        {
          label: 'Absence of established cirrhosis',
          state: stEntry?.cirrhotic || v.fibrosis === 'Cirrhosis'
            ? -1
            : (v.fibrosis === 'No fibrosis' && (!v.stage || String(v.stage) === '0') ? 1 : 0),
        },
      ],
    },

    // ==================== 2. BILIARY (4 cards) ====================
    {
      id: 'bil_pbc',
      group: 'biliary',
      entity: 'Primary biliary cholangitis (PBC)',
      gradeLabel: 'CNSDC / florid duct lesion \u00b7 Nakanuma stage 1\u20134',
      atlasTarget: { fieldId: 'bilDx', groupHeading: 'Primary biliary cholangitis' },
      isSelected: pat === 'Biliary' && v.bilDx === 'Primary biliary cholangitis',
      choosePatch: buildPatternSwitchPatch(v, 'Biliary', {
        bilDx: 'Primary biliary cholangitis',
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Florid duct lesion or granulomatous cholangitis',
          state: has(v.bilFeatures, 'Florid duct lesion') || has(v.bilFeatures, 'Granulomatous cholangitis')
            ? 1
            : (has(v.bilFeatures, 'Fibro-obliterative duct lesion') ? -1 : 0),
        },
        {
          label: 'Lymphocytic cholangitis / lymphoplasmacytic infiltrate',
          state: has(v.bilFeatures, 'Lymphocytic cholangitis') || ['Lymphoplasmacytic', 'Plasma cell-rich'].includes(v.infiltrate)
            ? 1
            : 0,
        },
        {
          label: 'Duct loss, periportal CK7 metaplasia or Orcein+ granules',
          state: has(v.bilFeatures, 'Bile duct loss')
            || (scoreOf(v.nkOrcein) ?? 0) > 0
            || v.stOrcein === 'Copper-associated protein in periportal hepatocytes'
            || ['Periportal hepatocyte expression', 'Ductular reaction and periportal hepatocyte expression'].includes(v.stCk7)
            ? 1
            : 0,
        },
      ],
    },
    {
      id: 'bil_psc',
      group: 'biliary',
      entity: 'Primary sclerosing cholangitis (PSC)',
      gradeLabel: 'Periductal concentric ("onion-skin") fibrosis & fibro-obliterative scars',
      atlasTarget: { fieldId: 'bilDx', groupHeading: 'Primary sclerosing cholangitis' },
      isSelected: pat === 'Biliary' && v.bilDx === 'Primary sclerosing cholangitis',
      choosePatch: buildPatternSwitchPatch(v, 'Biliary', {
        bilDx: 'Primary sclerosing cholangitis',
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Periductal concentric fibrosis',
          state: has(v.bilFeatures, 'Periductal concentric fibrosis') ? 1 : 0,
        },
        {
          label: 'Fibro-obliterative duct lesion or ductopenia',
          state: has(v.bilFeatures, 'Fibro-obliterative duct lesion') || has(v.bilFeatures, 'Bile duct loss')
            ? 1
            : (has(v.bilFeatures, 'Florid duct lesion') && !has(v.bilFeatures, 'Periductal concentric fibrosis') ? -1 : 0),
        },
        {
          label: 'Periportal cholate stasis / copper-associated protein',
          state: has(v.bilFeatures, 'Periportal cholate stasis') || v.stOrcein === 'Copper-associated protein in periportal hepatocytes'
            ? 1
            : 0,
        },
      ],
    },
    {
      id: 'bil_ldo',
      group: 'biliary',
      entity: 'Large-duct obstruction',
      gradeLabel: 'Portal oedema, marginal ductular reaction, neutrophils & bile infarcts',
      atlasTarget: { fieldId: 'bilDx', groupHeading: 'Large-duct obstruction' },
      isSelected: pat === 'Biliary' && v.bilDx === 'Large-duct obstruction',
      choosePatch: buildPatternSwitchPatch(v, 'Biliary', {
        bilDx: 'Large-duct obstruction',
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Portal oedema & ductular reaction',
          state: has(v.bilFeatures, 'Portal oedema') || has(v.bilFeatures, 'Ductular reaction') ? 1 : 0,
        },
        {
          label: 'Neutrophilic cholangitis',
          state: has(v.bilFeatures, 'Neutrophilic cholangitis') || v.infiltrate === 'Mixed, with neutrophils'
            ? 1
            : (has(v.bilFeatures, 'Florid duct lesion') ? -1 : 0),
        },
        {
          label: 'Canalicular cholestasis or bile infarcts',
          state: has(v.bilFeatures, 'Bile infarcts') || has(v.bilFeatures, 'Canalicular cholestasis') ? 1 : 0,
        },
      ],
    },
    {
      id: 'bil_dili',
      group: 'biliary',
      entity: 'Cholestatic drug-induced liver injury (DILI)',
      gradeLabel: 'Bland zone 3 canalicular cholestasis vs cholestatic hepatitis',
      atlasTarget: { fieldId: 'diliCholPattern', groupHeading: 'Bland cholestasis' },
      isSelected: pat === 'Biliary' && v.bilDx === 'Drug-induced liver injury',
      choosePatch: buildPatternSwitchPatch(v, 'Biliary', {
        bilDx: 'Drug-induced liver injury',
        diliCholPattern: v.diliCholPattern || 'Cholestatic hepatitis',
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Canalicular or hepatocellular cholestasis',
          state: has(v.bilFeatures, 'Canalicular cholestasis') || has(v.bilFeatures, 'Hepatocellular cholestasis') ? 1 : 0,
        },
        {
          label: 'Bland portal tracts or eosinophil infiltrate',
          state: v.infiltrate === 'Mixed, with eosinophils' || v.diliCholPattern === 'Acute (bland) cholestasis' || v.portalInfl === 'Minimal'
            ? 1
            : 0,
        },
        {
          label: 'No florid or fibro-obliterative cholangiopathy',
          state: has(v.bilFeatures, 'Florid duct lesion') || has(v.bilFeatures, 'Fibro-obliterative duct lesion')
            ? -1
            : (pat === 'Biliary' ? 1 : 0),
        },
      ],
    },

    // ==================== 3. STEATOTIC (3 cards) ====================
    {
      id: 'steat_sh',
      group: 'steatotic',
      entity: 'Steatohepatitis (MASH / MetALD / ASH)',
      gradeLabel: 'FLIP triad (Steatosis \u22651, Ballooning \u22651, Lobular \u22651) \u00b7 NAS /8 & NASH CRN',
      atlasTarget: { fieldId: 'steatDx', groupHeading: 'Ballooning and Mallory-Denk bodies' },
      isSelected: pat === 'Steatotic' && (v.steatDx || 'Steatohepatitis') === 'Steatohepatitis',
      choosePatch: buildPatternSwitchPatch(v, 'Steatotic', {
        steatDx: 'Steatohepatitis',
        stageSystem: 'NASH CRN',
      }),
      criteria: [
        {
          label: 'Macrovesicular steatosis \u22655% (grade 1\u20133)',
          state: effSteatGrade !== null && effSteatGrade >= 1 ? 1 : (effSteatGrade === 0 ? -1 : 0),
        },
        {
          label: 'Hepatocyte ballooning \u22651',
          state: (scoreOf(v.nasBallooning) ?? -1) >= 1 ? 1 : (scoreOf(v.nasBallooning) === 0 ? -1 : 0),
        },
        {
          label: 'Lobular inflammation \u22651',
          state: (scoreOf(v.nasLobular) ?? -1) >= 1 ? 1 : (scoreOf(v.nasLobular) === 0 ? -1 : 0),
        },
        {
          label: 'Mallory-Denk bodies or zone 3 perisinusoidal fibrosis',
          state: has(v.steatFeatures, 'Mallory-Denk bodies')
            || ['1a', '1b', '2'].includes(String(v.stage || ''))
            || v.fibrosis === 'Zone 3 perisinusoidal fibrosis'
            ? 1
            : 0,
        },
      ],
    },
    {
      id: 'steat_simple',
      group: 'steatotic',
      entity: 'Steatosis without steatohepatitis (MASLD)',
      gradeLabel: 'FLIP steatosis (steatosis \u22651 without complete ballooning + lobular triad)',
      atlasTarget: { fieldId: 'steatDx', groupHeading: 'Steatosis grade' },
      isSelected: pat === 'Steatotic' && v.steatDx === 'Steatosis without steatohepatitis' && v.steatContext !== 'Drug-induced',
      choosePatch: buildPatternSwitchPatch(v, 'Steatotic', {
        steatDx: 'Steatosis without steatohepatitis',
        stageSystem: 'NASH CRN',
      }),
      criteria: [
        {
          label: 'Macrovesicular steatosis \u22655% (grade 1\u20133)',
          state: effSteatGrade !== null && effSteatGrade >= 1 ? 1 : (effSteatGrade === 0 ? -1 : 0),
        },
        {
          label: 'Ballooning 0 or lobular inflammation 0',
          state: scoreOf(v.nasBallooning) === 0 || scoreOf(v.nasLobular) === 0
            ? 1
            : ((scoreOf(v.nasBallooning) ?? 0) >= 1 && (scoreOf(v.nasLobular) ?? 0) >= 1 ? -1 : 0),
        },
        {
          label: 'Absence of Mallory-Denk bodies',
          state: has(v.steatFeatures, 'Mallory-Denk bodies') ? -1 : (pat === 'Steatotic' ? 1 : 0),
        },
      ],
    },
    {
      id: 'steat_dili',
      group: 'steatotic',
      entity: 'Drug-induced steatotic liver injury',
      gradeLabel: 'Microvesicular fat / megamitochondria in drug context',
      atlasTarget: { fieldId: 'steatDx', groupHeading: 'Droplet type' },
      isSelected: pat === 'Steatotic' && v.steatContext === 'Drug-induced',
      choosePatch: buildPatternSwitchPatch(v, 'Steatotic', {
        steatContext: 'Drug-induced',
        stageSystem: 'NASH CRN',
      }),
      criteria: [
        {
          label: 'Microvesicular steatosis or megamitochondria',
          state: has(v.steatFeatures, 'Microvesicular steatosis') || has(v.steatFeatures, 'Megamitochondria') ? 1 : 0,
        },
        {
          label: 'Drug-induced clinical context',
          state: v.steatContext === 'Drug-induced'
            ? 1
            : (['Metabolic dysfunction-associated', 'Alcohol-related'].includes(v.steatContext) ? -1 : 0),
        },
        {
          label: 'Steatotic pattern active',
          state: pat === 'Steatotic' ? 1 : 0,
        },
      ],
    },

    // ==================== 4. TRANSPLANT (4 cards) ====================
    {
      id: 'tx_tcmr',
      group: 'transplant',
      entity: 'Acute T-cell-mediated rejection (TCMR)',
      gradeLabel: 'Banff 2016 portal triad (mixed infiltrate + cholangitis + endotheliitis) \u00b7 RAI /9',
      atlasTarget: { fieldId: 'txDx', groupHeading: 'T-cell-mediated rejection' },
      isSelected: pat === 'Transplant' && [
        'Mild acute T-cell-mediated rejection',
        'Moderate acute T-cell-mediated rejection',
        'Severe acute T-cell-mediated rejection',
      ].includes(v.txDx),
      choosePatch: buildPatternSwitchPatch(v, 'Transplant', {
        txDx: (raiRes.total ?? 0) >= 6
          ? 'Moderate acute T-cell-mediated rejection'
          : 'Mild acute T-cell-mediated rejection',
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Mixed portal infiltrate with blasts/eosinophils (RAI P \u22651)',
          state: (scoreOf(v.raiPortal) ?? -1) >= 1 ? 1 : (scoreOf(v.raiPortal) === 0 ? -1 : 0),
        },
        {
          label: 'Bile duct cuffing / degenerative cholangitis (RAI BD \u22651)',
          state: (scoreOf(v.raiBileDuct) ?? -1) >= 1
            ? 1
            : (scoreOf(v.raiBileDuct) === 0 && scoreOf(v.raiVenous) === 0 ? -1 : 0),
        },
        {
          label: 'Subendothelial venous inflammation (RAI V \u22651)',
          state: (scoreOf(v.raiVenous) ?? -1) >= 1 ? 1 : 0,
        },
      ],
    },
    {
      id: 'tx_cpv',
      group: 'transplant',
      entity: 'Central perivenulitis / plasma cell-rich rejection',
      gradeLabel: 'Banff zone 3 perivenular dropout & subendothelial venulitis \u00b1 C4d screen',
      atlasTarget: { fieldId: 'txDx', groupHeading: 'Central perivenulitis' },
      isSelected: pat === 'Transplant'
        && (has(v.txFeatures, 'Central perivenulitis') || has(v.txFeatures, 'Plasma cell-rich infiltrate'))
        && v.txDx !== 'No rejection',
      choosePatch: buildPatternSwitchPatch(v, 'Transplant', {
        txDx: v.txDx && v.txDx !== 'No rejection' ? v.txDx : 'Moderate acute T-cell-mediated rejection',
        txFeatures: [...new Set([...(Array.isArray(v.txFeatures) ? v.txFeatures : []), 'Central perivenulitis'])],
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Central perivenulitis present',
          state: has(v.txFeatures, 'Central perivenulitis') ? 1 : 0,
        },
        {
          label: 'Plasma cell-rich infiltrate or RAI V \u22652',
          state: has(v.txFeatures, 'Plasma cell-rich infiltrate') || (scoreOf(v.raiVenous) ?? 0) >= 2 ? 1 : 0,
        },
        {
          label: 'Active rejection global assessment',
          state: pat === 'Transplant' && v.txDx && v.txDx !== 'No rejection' ? 1 : 0,
        },
      ],
    },
    {
      id: 'tx_chronic',
      group: 'transplant',
      entity: 'Chronic (ductopenic) allograft rejection',
      gradeLabel: 'Banff bile duct loss (\u226550% tracts) / senescent ducts with sparse infiltrate',
      atlasTarget: { fieldId: 'txDx', groupHeading: 'Chronic rejection' },
      isSelected: pat === 'Transplant' && has(v.txFeatures, 'Bile duct loss'),
      choosePatch: buildPatternSwitchPatch(v, 'Transplant', {
        txFeatures: [...new Set([...(Array.isArray(v.txFeatures) ? v.txFeatures : []), 'Bile duct loss'])],
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Allograft bile duct loss / CK19 ductopenia',
          state: has(v.txFeatures, 'Bile duct loss') || v.stCk19 === 'Bile duct loss' ? 1 : 0,
        },
        {
          label: 'Sparse or mild portal inflammation (RAI P \u22641)',
          state: scoreOf(v.raiPortal) !== null && scoreOf(v.raiPortal) <= 1
            ? 1
            : ((scoreOf(v.raiPortal) ?? 0) === 3 ? -1 : 0),
        },
        {
          label: 'Fibrosis or chronic cholestatic progression',
          state: v.fibrosis && v.fibrosis !== 'No fibrosis' ? 1 : 0,
        },
      ],
    },
    {
      id: 'tx_pri',
      group: 'transplant',
      entity: 'Allograft preservation-reperfusion injury',
      gradeLabel: 'Early post-transplant zone 3 cholestasis/ballooning without endotheliitis',
      atlasTarget: { fieldId: 'txDx', groupHeading: 'Preservation-reperfusion injury' },
      isSelected: pat === 'Transplant' && v.txDx === 'No rejection' && has(v.txFeatures, 'Preservation injury'),
      choosePatch: buildPatternSwitchPatch(v, 'Transplant', {
        txDx: 'No rejection',
        raiPortal: '0',
        raiBileDuct: '0',
        raiVenous: '0',
        txFeatures: [...new Set([...(Array.isArray(v.txFeatures) ? v.txFeatures : []), 'Preservation injury'])],
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Preservation injury features present',
          state: has(v.txFeatures, 'Preservation injury') ? 1 : 0,
        },
        {
          label: 'No venous endotheliitis (RAI V = 0)',
          state: scoreOf(v.raiVenous) === 0 ? 1 : ((scoreOf(v.raiVenous) ?? 0) >= 1 ? -1 : 0),
        },
        {
          label: 'No destructive cholangitis (RAI BD = 0)',
          state: scoreOf(v.raiBileDuct) === 0 ? 1 : ((scoreOf(v.raiBileDuct) ?? 0) >= 2 ? -1 : 0),
        },
      ],
    },

    // ==================== 5. DONOR TIME-ZERO (3 cards) ====================
    {
      id: 'dn_standard',
      group: 'donor',
      entity: 'Low-risk time-zero donor graft (LDF <30%)',
      gradeLabel: 'Banff 2022 LDF <30%, necrosis <10%, Ishak stage 0\u20131 & \u22656 PT',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Donor (time zero)' },
      isSelected: pat === 'Donor (time zero)'
        && (ldf === null || ldf < 30)
        && (nec === null || nec < 10)
        && !['Moderate', 'Severe'].includes(v.dnIri),
      choosePatch: buildPatternSwitchPatch(v, 'Donor (time zero)', {
        stageSystem: 'Ishak',
      }),
      criteria: [
        {
          label: 'Large-droplet fat <30% (Banff 3-step)',
          state: ldf !== null && ldf < 30 ? 1 : (ldf !== null && ldf >= 30 ? -1 : 0),
        },
        {
          label: 'Necrosis <10% & no neoplasm',
          state: nec !== null && nec < 10 && !has(v.dnOther, 'Neoplasm')
            ? 1
            : ((nec !== null && nec >= 10) || has(v.dnOther, 'Neoplasm') ? -1 : 0),
        },
        {
          label: 'No significant fibrosis (Ishak 0\u20131)',
          state: (v.stageSystem === 'Ishak' && ['0', '1'].includes(String(v.stage || '')))
            || (!v.stage && v.fibrosis === 'No fibrosis' && pat === 'Donor (time zero)')
            ? 1
            : (v.stageSystem === 'Ishak' && Number(v.stage) >= 2 ? -1 : 0),
        },
      ],
    },
    {
      id: 'dn_steatotic',
      group: 'donor',
      entity: 'Macrosteatotic marginal / high-risk donor graft (LDF \u226530%)',
      gradeLabel: 'UCLA \u226530% survival risk \u00b7 >33% complication risk \u00b7 >60% reperfusion risk',
      atlasTarget: { fieldId: 'dnMicro', groupHeading: 'Droplet type' },
      isSelected: pat === 'Donor (time zero)' && ldf !== null && ldf >= 30,
      choosePatch: buildPatternSwitchPatch(v, 'Donor (time zero)', {
        dnLdfPct: ldf !== null && ldf >= 30 ? String(v.dnLdfPct) : '35',
        stageSystem: 'Ishak',
      }),
      criteria: [
        {
          label: 'Large-droplet steatosis \u226530%',
          state: ldf !== null && ldf >= 30 ? 1 : (ldf !== null && ldf < 30 ? -1 : 0),
        },
        {
          label: 'Separate small-droplet / microvesicular assessment',
          state: sdf !== null || v.dnMicro === 'Present' ? 1 : 0,
        },
        {
          label: 'At least 6 portal tracts sampled',
          state: pt !== null && pt >= 6 ? 1 : (pt !== null && pt < 6 ? -1 : 0),
        },
      ],
    },
    {
      id: 'dn_iri',
      group: 'donor',
      entity: 'Moderate\u2013severe post-reperfusion IRI / ischaemic necrosis',
      gradeLabel: 'Sabry 2025 neutrophil clusters / zonal hepatocyte loss or \u226510% necrosis',
      atlasTarget: { fieldId: 'dnIri', groupHeading: 'Preservation-reperfusion injury' },
      isSelected: pat === 'Donor (time zero)' && (['Moderate', 'Severe'].includes(v.dnIri) || (nec !== null && nec >= 10)),
      choosePatch: buildPatternSwitchPatch(v, 'Donor (time zero)', {
        dnTiming: 'Post-reperfusion',
        dnIri: ['Moderate', 'Severe'].includes(v.dnIri) ? v.dnIri : 'Moderate',
        stageSystem: 'Ishak',
      }),
      criteria: [
        {
          label: 'Moderate or severe post-reperfusion IRI (Sabry 2025)',
          state: ['Moderate', 'Severe'].includes(v.dnIri)
            ? 1
            : (['None', 'Minimal'].includes(v.dnIri) && (nec === null || nec < 10) ? -1 : 0),
        },
        {
          label: 'Parenchymal necrosis \u226510% (zone 3 / subcapsular)',
          state: nec !== null && nec >= 10 ? 1 : 0,
        },
        {
          label: 'Post-reperfusion or deceased-donor setting',
          state: pat === 'Donor (time zero)'
            && ((v.dnTiming || 'Post-reperfusion') === 'Post-reperfusion' || ['DBD', 'DCD'].includes(v.dnDonor))
            ? 1
            : 0,
        },
      ],
    },

    // ==================== 6. OTHER (4 cards) ====================
    {
      id: 'other_granuloma',
      group: 'other',
      entity: 'Granulomatous hepatitis',
      gradeLabel: 'Non-necrotising, necrotising, fibrin-ring or lipogranulomas',
      atlasTarget: { fieldId: 'otherDx', groupHeading: 'Granulomas' },
      isSelected: pat === 'Other' && (v.otherDx || 'Granulomatous hepatitis') === 'Granulomatous hepatitis',
      choosePatch: buildPatternSwitchPatch(v, 'Other', {
        otherDx: 'Granulomatous hepatitis',
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Granulomatous pattern selected',
          state: pat === 'Other' && (v.otherDx || 'Granulomatous hepatitis') === 'Granulomatous hepatitis' ? 1 : 0,
        },
        {
          label: 'Granuloma subtype & portal/lobular site recorded',
          state: pat === 'Other'
            && (v.otherDx || 'Granulomatous hepatitis') === 'Granulomatous hepatitis'
            && Boolean(v.granulomaType || 'Non-necrotising epithelioid')
            && Boolean(v.granulomaSite || 'Portal and lobular')
            ? 1
            : 0,
        },
        {
          label: 'No florid CNSDC primary PBC duct lesion',
          state: pat === 'Biliary' && has(v.bilFeatures, 'Florid duct lesion') ? -1 : (pat === 'Other' ? 1 : 0),
        },
      ],
    },
    {
      id: 'other_iron',
      group: 'other',
      entity: 'Iron overload (hepatocellular / mesenchymal siderosis)',
      gradeLabel: 'Scheuer grade (Searle modification 1\u20134) & zone 1\u21923 vs Kupffer distribution',
      atlasTarget: { fieldId: 'ironSite', groupHeading: 'Scheuer grade (Searle modification)' },
      isSelected: pat === 'Other' && v.otherDx === 'Iron overload',
      choosePatch: buildPatternSwitchPatch(v, 'Other', {
        otherDx: 'Iron overload',
        ironSite: v.ironSite && v.ironSite !== 'None' ? v.ironSite : 'Hepatocellular',
        stains: [...new Set([...recordedStains, 'Perls'])],
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Stainable iron present (hepatocellular, Kupffer or mixed)',
          state: v.ironSite && v.ironSite !== 'None'
            ? 1
            : (has(recordedStains, 'Perls') && (!v.ironSite || v.ironSite === 'None') ? -1 : 0),
        },
        {
          label: 'Periportal-to-centrilobular gradient or Scheuer grade \u22652/4',
          state: v.ironGradient === 'Periportal-to-centrilobular gradient'
            || (['Hepatocellular', 'Mixed'].includes(v.ironSite) && Number(v.ironGrade || '1') >= 2)
            ? 1
            : 0,
        },
        {
          label: 'Perls Prussian blue stain recorded',
          state: has(recordedStains, 'Perls') ? 1 : 0,
        },
      ],
    },
    {
      id: 'other_outflow',
      group: 'other',
      entity: 'Venous outflow obstruction',
      gradeLabel: 'Zone 3 sinusoidal dilatation, congestion, atrophy, haemorrhage & perivenular fibrosis',
      atlasTarget: { fieldId: 'otherDx', groupHeading: 'Venous outflow obstruction' },
      isSelected: pat === 'Other' && v.otherDx === 'Venous outflow obstruction',
      choosePatch: buildPatternSwitchPatch(v, 'Other', {
        otherDx: 'Venous outflow obstruction',
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'Zone 3 sinusoidal dilatation & congestion',
          state: pat === 'Other'
            && v.otherDx === 'Venous outflow obstruction'
            && (has(v.outflowFeatures, 'Zone 3 sinusoidal dilatation') || has(v.outflowFeatures, 'Sinusoidal congestion'))
            ? 1
            : 0,
        },
        {
          label: 'Zone 3 hepatocyte atrophy/loss or perivenular haemorrhage',
          state: pat === 'Other'
            && v.otherDx === 'Venous outflow obstruction'
            && (
              has(v.outflowFeatures, 'Zone 3 hepatocyte atrophy')
              || has(v.outflowFeatures, 'Zone 3 hepatocyte loss')
              || has(v.outflowFeatures, 'Perivenular haemorrhage')
            )
            ? 1
            : 0,
        },
        {
          label: 'Perivenular fibrosis or hepatic venule obliteration',
          state: pat === 'Other'
            && v.otherDx === 'Venous outflow obstruction'
            && (has(v.outflowFeatures, 'Perivenular fibrosis') || has(v.outflowFeatures, 'Hepatic venule obliteration'))
            ? 1
            : 0,
        },
      ],
    },
    {
      id: 'other_reactive',
      group: 'other',
      entity: 'Non-specific reactive hepatitis',
      gradeLabel: 'Mild portal/lobular chronic infiltrate without interface hepatitis or specific injury',
      atlasTarget: { fieldId: 'portalInfl', groupHeading: 'Portal inflammation' },
      isSelected: (pat === 'Other' && v.otherDx === 'Non-specific reactive hepatitis') || pat === 'No significant abnormality',
      choosePatch: buildPatternSwitchPatch(v, 'Other', {
        otherDx: 'Non-specific reactive hepatitis',
        stageSystem: '',
      }),
      criteria: [
        {
          label: 'No interface hepatitis',
          state: !v.interface || v.interface === 'Absent' ? 1 : (rank(v.interface) >= 1 ? -1 : 0),
        },
        {
          label: 'Minimal\u2013mild portal and lobular infiltrate only',
          state: rank(v.portalInfl || 'Mild') <= 1 && rank(v.lobular) <= 1
            ? 1
            : (rank(v.portalInfl) >= 2 || rank(v.lobular) >= 2 ? -1 : 0),
        },
        {
          label: 'No bridging fibrosis or cirrhosis',
          state: v.fibrosis === 'No fibrosis' && (!v.stage || String(v.stage) === '0')
            ? 1
            : (['Bridging fibrosis', 'Bridging fibrosis with nodules', 'Cirrhosis'].includes(v.fibrosis) || Number(v.stage || 0) >= 2 ? -1 : 0),
        },
      ],
    },
  ];

  if (groupId === 'all') return allCards;
  return allCards.filter((c) => c.group === groupId);
}

/**
 * Derive the complete live algorithmic assessment, quantitative scores, funnel steps,
 * discriminator cards, and pending stain recommendations for `liver_biopsy`.
 */
export function deriveLiverBiopsy(values = {}) {
  const v = values || {};
  const pattern = patternOf(v);
  const rawPattern = String(v.pattern || '');
  const adequacy = deriveAdequacyInfo(v);
  const stainInfo = deriveRecommendedStains(v);
  const recordedStains = stainInfo.recorded;

  // ---------- Quantitative score derivations ----------
  const aihDerived = aih2022(v);
  const aihActive = isAih(v);
  const aihSystem = v.aihSystem || 'IAIHG 2022';
  const aihMismatch = Boolean(
    aihActive
    && aihSystem === 'IAIHG 2022'
    && aihDerived
    && v.aihCategory
    && v.aihCategory !== aihDerived
  );

  const gradeSystem = pattern === 'Hepatitic' ? (v.gradeSystem || 'Not graded') : 'Not graded';
  const hai = ishakHai(
    { A: v.ishakA, B: v.ishakB, C: v.ishakC, D: v.ishakD },
    { withoutD: aihActive }
  );
  const metavirAuto = metavirActivity(v.metavirPn, v.metavirLn);
  const metavirEffective = metavirActivityOf(v);
  const metavirMismatch = Boolean(
    gradeSystem === 'METAVIR'
    && v.metavirA
    && v.metavirA !== 'Auto'
    && metavirAuto
    && v.metavirA !== metavirAuto
  );
  const battsNum = scoreOf(v.battsGrade);

  const ductless = num(v.ductlessTracts);
  const pt = adequacy.portalTracts;
  const invalidDuctCount = Boolean(
    pattern === 'Biliary'
    && ductless !== null
    && pt !== null
    && ductless > pt
  );
  const ductopeniaRatio = (ductless !== null && pt !== null && pt > 0 && ductless <= pt)
    ? ductless / pt
    : null;
  const ductopeniaPct = ductopeniaRatio !== null ? Math.round(ductopeniaRatio * 100) : null;
  const isDuctopenic = ductopeniaRatio !== null && ductopeniaRatio >= 0.5;

  const pbcActive = isPbc(v);
  const nkCalc = nakanumaStage({ fibrosis: v.nkFibrosis, ductLoss: v.nkDuctLoss, orcein: v.nkOrcein });
  const nkEffective = nakanumaOf(v);
  const nkMismatch = Boolean(
    pbcActive
    && v.nkStage
    && v.nkStage !== 'Auto'
    && nkCalc
    && Number(v.nkStage) !== nkCalc.stage
  );

  const steatPct = num(v.steatosisPct);
  const pctGrade = steatosisGrade(v.steatosisPct);
  const recSteatGrade = scoreOf(v.nasSteatosis);
  const effSteatGrade = recSteatGrade ?? pctGrade;
  const steatGradeMismatch = Boolean(
    pattern === 'Steatotic'
    && pctGrade !== null
    && recSteatGrade !== null
    && pctGrade !== recSteatGrade
  );
  const nasRes = nas({ steatosis: v.nasSteatosis, lobular: v.nasLobular, ballooning: v.nasBallooning });
  const safRes = safOf(v);
  const flipRes = flip({
    steatosis: v.nasSteatosis !== undefined && v.nasSteatosis !== ''
      ? v.nasSteatosis
      : (pctGrade !== null ? String(pctGrade) : ''),
    ballooning: v.nasBallooning,
    lobular: v.nasLobular,
  });
  const expectedSteatDx = flipRes === 'steatohepatitis'
    ? 'Steatohepatitis'
    : (flipRes === 'steatosis' ? 'Steatosis without steatohepatitis' : null);
  const curSteatDx = v.steatDx || 'Steatohepatitis';
  const flipMismatch = Boolean(
    pattern === 'Steatotic'
    && (
      (expectedSteatDx && curSteatDx !== expectedSteatDx)
      || flipRes === 'none'
    )
  );

  const raiRes = rai({ portal: v.raiPortal, bileDuct: v.raiBileDuct, venous: v.raiVenous });

  const donorActive = isDonor(v);
  const dnTiming = v.dnTiming || 'Post-reperfusion';
  const dnDonor = v.dnDonor || 'Not stated';
  const dnSample = v.dnSample || 'Wedge';
  const isPostReperfusion = donorActive && dnTiming === 'Post-reperfusion';
  const isLivingDonor = dnDonor === 'Living' || dnTiming === 'Living-donor work-up';
  const ldfPct = num(v.dnLdfPct);
  const sdfPct = num(v.dnSdfPct);
  const microvesicular = v.dnMicro === 'Present';
  const necrosisPct = num(v.dnNecrosisPct);
  const ldfRiskTiers = [];
  if (ldfPct !== null && ldfPct >= 30) ldfRiskTiers.push('\u226530% UCLA short-term graft survival risk');
  if (ldfPct !== null && ldfPct > 33) ldfRiskTiers.push('>33% post-transplant complication risk');
  if (ldfPct !== null && ldfPct > 60) ldfRiskTiers.push('>60% reperfusion syndrome risk');

  const stageSystem = pbcActive ? '' : String(v.stageSystem ?? '');
  const stageVal = String(v.stage ?? '').trim();
  const stageEntry = pbcActive ? null : stageOf(stageSystem, stageVal);
  const stIssues = pbcActive ? [] : stageIssues(stageSystem, stageVal);
  const ishStageWarning = Boolean(donorActive && stageEntry && stageSystem === 'Ishak' && Number(stageVal) >= 2);
  const hasNeoplasm = donorActive && has(v.dnOther, 'Neoplasm');

  // ---------- Funnel Steps ----------
  const funnelSteps = [];

  // Gate 1A: Biopsy Adequacy
  const adeqPills = [];
  if (donorActive) {
    adeqPills.push(
      makeQuickPill({
        id: 'dn-sample-wedge',
        label: 'Sample: Wedge',
        active: dnSample === 'Wedge',
        values: v,
        buildPatch: () => ({ dnSample: 'Wedge' }),
      }),
      makeQuickPill({
        id: 'dn-sample-core',
        label: 'Sample: Needle core',
        active: dnSample === 'Needle core',
        values: v,
        buildPatch: () => ({ dnSample: 'Needle core' }),
      }),
      makeQuickPill({
        id: 'adeq-fragmented',
        label: 'Fragmented',
        active: adequacy.fragmented,
        values: v,
        buildPatch: (cur) => ({ fragmented: !cur.fragmented }),
      })
    );
  } else {
    if (adequacy.rcpathBsgTier === 'Compromised' || (v.adequacy && v.adequacy !== 'Auto')) {
      adeqPills.push(
        makeQuickPill({
          id: 'adeq-state-compromised',
          label: 'State Compromised limitation',
          title: 'Explicitly set Adequacy to Compromised so the size limitation sentence prints in Microscopy',
          active: v.adequacy === 'Compromised',
          values: v,
          buildPatch: (cur) => ({ adequacy: cur.adequacy === 'Compromised' ? 'Auto' : 'Compromised' }),
        })
      );
    }
    if (v.adequacy && v.adequacy !== 'Auto') {
      adeqPills.push(
        makeQuickPill({
          id: 'adeq-auto',
          label: 'Adequacy: Auto',
          active: false,
          values: v,
          buildPatch: () => ({ adequacy: 'Auto' }),
        })
      );
    }
    adeqPills.push(
      makeQuickPill({
        id: 'adeq-fragmented',
        label: 'Fragmented',
        active: adequacy.fragmented,
        values: v,
        buildPatch: (cur) => ({ fragmented: !cur.fragmented }),
      })
    );
  }

  funnelSteps.push({
    id: 'adequacy',
    title: donorActive
      ? 'Gate 1A \u00b7 Donor Biopsy Adequacy (\u22656 Portal Tracts)'
      : 'Gate 1A \u00b7 Biopsy Adequacy (RCPath G064 / BSG 2020)',
    state: adequacy.settled ? 'settled' : 'next',
    summary: adequacy.summary,
    rule: donorActive
      ? 'At least 6 complete portal tracts is the standard baseline for time-zero or living-donor work-up liver biopsies.'
      : 'RCPath G064 & BSG 2020: Good >20 mm with \u226511 portal tracts; Compromised 10\u201320 mm or \u226410 portal tracts; Inadequate <10 mm.',
    quickField: donorActive
      ? 'portalTracts'
      : (adequacy.coreLengthMm === null ? 'coreLength' : (adequacy.portalTracts === null ? 'portalTracts' : 'adequacy')),
    quickPills: adeqPills,
    atlasTarget: {
      fieldId: 'adequacy',
      groupHeading: donorActive || adequacy.fewPortalTracts ? 'Why size matters' : 'RCPath tiers (total core length)',
    },
    jumpField: donorActive ? 'portalTracts' : 'coreLength',
  });

  // Gate 1B: Dominant Pattern of Injury
  const patternShortLabels = {
    Hepatitic: 'Hepatitic',
    Biliary: 'Biliary',
    Steatotic: 'Steatotic',
    Transplant: 'Transplant',
    'Donor (time zero)': 'Donor (time zero)',
    Other: 'Other',
    'No significant abnormality': 'No abnormality',
  };
  const patternPills = LIVER_PATTERNS.map((patOpt) => makeQuickPill({
    id: `pat-${patOpt}`,
    label: patternShortLabels[patOpt] || patOpt,
    title: `Switch dominant pattern to "${patOpt}"${PATTERN_DEFAULT_STAGE_SYSTEM[patOpt] ? ` (linked staging: ${PATTERN_DEFAULT_STAGE_SYSTEM[patOpt]})` : ''}`,
    active: pattern === patOpt && Boolean(rawPattern),
    toast: `Pattern: ${patOpt}`,
    values: v,
    buildPatch: (cur) => buildPatternSwitchPatch(cur, patOpt),
  }));

  funnelSteps.push({
    id: 'pattern',
    title: 'Gate 1B \u00b7 Dominant Pattern of Injury',
    state: rawPattern ? 'settled' : 'next',
    summary: rawPattern
      ? `Active working pattern: ${pattern}${stageSystem ? ` (staging system: ${stageSystem})` : ''}.`
      : `Confirm dominant pattern of injury (currently defaulting to ${pattern}).`,
    rule: 'Identify the primary histological injury pattern first; linked scoring systems and differential matrices adapt automatically.',
    quickField: 'pattern',
    alwaysShowQuickField: true,
    quickPills: patternPills,
    atlasTarget: {
      fieldId: 'pattern',
      groupHeading: pattern === 'No significant abnormality' ? 'Hepatitic' : pattern,
    },
    jumpField: 'pattern',
  });

  // Gate 2: Pattern-Specific Diagnostic & Quantitative Scoring Gates
  if (pattern === 'Hepatitic') {
    const hepDx = v.hepDx || 'Chronic hepatitis';
    const hepPills = [
      makeQuickPill({
        id: 'hep-plasma-rich',
        label: 'Plasma cell-rich',
        title: 'Toggle plasma cell-rich portal infiltrate',
        active: v.infiltrate === 'Plasma cell-rich',
        values: v,
        buildPatch: (cur) => ({
          infiltrate: cur.infiltrate === 'Plasma cell-rich' ? 'Lymphocytic' : 'Plasma cell-rich',
        }),
      }),
      makeQuickPill({
        id: 'hep-iface-mod',
        label: 'Interface: Moderate',
        title: 'Set interface hepatitis to Moderate',
        active: v.interface === 'Moderate',
        values: v,
        buildPatch: (cur) => ({
          interface: cur.interface === 'Moderate' ? 'Mild' : 'Moderate',
        }),
      }),
      makeQuickPill({
        id: 'hep-rosettes-emp',
        label: '+ Rosettes & emperipolesis',
        title: 'Toggle hepatocyte rosettes and emperipolesis',
        active: has(v.hepFeatures, 'Hepatocyte rosettes') && has(v.hepFeatures, 'Emperipolesis'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'hepFeatures', ['Hepatocyte rosettes', 'Emperipolesis']),
      }),
      makeQuickPill({
        id: 'hep-ground-glass',
        label: '+ Ground-glass hepatocytes',
        title: 'Toggle ground-glass hepatocytes (chronic HBV)',
        active: has(v.hepFeatures, 'Ground-glass hepatocytes'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'hepFeatures', 'Ground-glass hepatocytes'),
      }),
      makeQuickPill({
        id: 'hep-eosinophils',
        label: '+ Eosinophils',
        title: 'Toggle eosinophils (favours DILI over AIH)',
        active: has(v.hepFeatures, 'Eosinophils'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'hepFeatures', 'Eosinophils'),
      }),
    ];

    if (aihDerived === 'Likely AIH' || (aihDerived && aihDerived !== v.aihCategory)) {
      const targetCat = aihDerived;
      hepPills.push(
        makeQuickPill({
          id: 'apply-iaihg-2022',
          label: `Apply IAIHG 2022: ${targetCat}`,
          title: `Set diagnosis to Autoimmune hepatitis and sync IAIHG 2022 histology category to "${targetCat}"`,
          active: aihActive && aihSystem === 'IAIHG 2022' && v.aihCategory === targetCat,
          toast: `Applied IAIHG 2022: ${targetCat}`,
          values: v,
          buildPatch: () => ({
            hepDx: 'Autoimmune hepatitis',
            aihSystem: 'IAIHG 2022',
            aihCategory: targetCat,
          }),
        })
      );
    }

    let hepAtlas = { fieldId: 'portalInfl', groupHeading: 'Interface hepatitis' };
    if (hepDx === 'Autoimmune hepatitis' || aihDerived === 'Likely AIH') {
      hepAtlas = { fieldId: 'hepDx', groupHeading: 'Autoimmune hepatitis' };
    } else if (hepDx === 'Chronic hepatitis B') {
      hepAtlas = has(v.hepFeatures, 'Ground-glass hepatocytes') || (v.stHbsag && v.stHbsag !== 'Negative')
        ? { fieldId: 'stHbsag', groupHeading: 'Ground-glass hepatocytes' }
        : { fieldId: 'hepDx', groupHeading: 'Chronic hepatitis B and C' };
    } else if (hepDx === 'Chronic hepatitis C') {
      hepAtlas = { fieldId: 'hepDx', groupHeading: 'Chronic hepatitis B and C' };
    } else if (hepDx === 'Drug-induced liver injury') {
      hepAtlas = { fieldId: 'hepDx', groupHeading: 'Drug-induced liver injury' };
    } else if (hepDx === 'Acute hepatitis') {
      hepAtlas = { fieldId: 'hepDx', groupHeading: 'Acute hepatitis' };
    }

    const aihNote = aihDerived
      ? `IAIHG 2022 derived category: ${aihDerived}${aihActive && v.aihCategory ? ` (recorded: ${v.aihCategory})` : ''}.`
      : 'IAIHG 2022 criteria: not currently meeting Likely/Possible AIH thresholds.';
    const etiologySettled = hepDx !== 'Chronic hepatitis' && !aihMismatch && !(aihActive && ['Unlikely AIH', 'Atypical'].includes(v.aihCategory));

    funnelSteps.push({
      id: 'hep_etiology',
      title: 'Gate 2A \u00b7 Inflammation & IAIHG 2022 AIH / Viral / DILI Gate',
      state: etiologySettled ? 'settled' : 'next',
      summary: `${v.portalInfl || 'Mild'} ${(v.infiltrate || 'Lymphocytic').toLowerCase()} portal infiltrate, interface: ${(v.interface || 'Absent').toLowerCase()}, lobular: ${(v.lobular || 'Absent').toLowerCase()} \u2192 ${hepDx}. ${aihNote}`,
      rule: 'RCPath G064 advises against an unqualified "chronic hepatitis": separate AIH (IAIHG 2022 portal/lobular criteria), chronic HBV/HCV, DILI, and acute hepatitis.',
      quickField: 'hepDx',
      alwaysShowQuickField: true,
      quickPills: hepPills,
      atlasTarget: hepAtlas,
      jumpField: 'hepDx',
    });

    // Gate 2B: Hepatitis Activity Grading
    const isAcuteUnscored = hepDx === 'Acute hepatitis'
      || (hepDx === 'Drug-induced liver injury' && (v.diliPattern || 'Acute hepatitis') !== 'Chronic hepatitis');
    let gradeSettled = false;
    let gradeSummary = '';
    const gradePills = [];

    if (gradeSystem === 'Ishak modified HAI') {
      gradeSettled = hai.complete;
      if (hai.complete) {
        gradeSummary = `Ishak modified HAI = ${hai.total}/${hai.max}${aihActive ? ' (items A+B+C; item D excluded for AIH per IAIHG 2022)' : ' (items A+B+C+D)'}.`;
      } else if (hai.outOfRange.length) {
        gradeSummary = `Ishak modified HAI out of range: ${hai.outOfRange.join(', ')}.`;
      } else {
        gradeSummary = `Ishak modified HAI (${aihActive ? '/14 without D' : '/18'}): awaiting ${hai.missing.join(', ')}.`;
      }
      gradePills.push(
        makeQuickPill({
          id: 'hai-b0',
          label: 'Confluent necrosis B=0',
          active: String(v.ishakB ?? '') === '0',
          values: v,
          buildPatch: () => ({ ishakB: '0' }),
        }),
        makeQuickPill({
          id: 'hai-mild-preset',
          label: aihActive ? 'Mild HAI (1+0+1 = 2/14)' : 'Mild HAI (1+0+1+1 = 3/18)',
          active: String(v.ishakA) === '1' && String(v.ishakB) === '0' && String(v.ishakC) === '1' && (aihActive || String(v.ishakD) === '1'),
          values: v,
          buildPatch: () => (aihActive
            ? { ishakA: '1', ishakB: '0', ishakC: '1' }
            : { ishakA: '1', ishakB: '0', ishakC: '1', ishakD: '1' }),
        }),
        makeQuickPill({
          id: 'hai-mod-preset',
          label: aihActive ? 'Moderate HAI (3+0+2 = 5/14)' : 'Moderate HAI (2+0+2+2 = 6/18)',
          active: aihActive
            ? (String(v.ishakA) === '3' && String(v.ishakB) === '0' && String(v.ishakC) === '2')
            : (String(v.ishakA) === '2' && String(v.ishakB) === '0' && String(v.ishakC) === '2' && String(v.ishakD) === '2'),
          values: v,
          buildPatch: () => (aihActive
            ? { ishakA: '3', ishakB: '0', ishakC: '2' }
            : { ishakA: '2', ishakB: '0', ishakC: '2', ishakD: '2' }),
        })
      );
    } else if (gradeSystem === 'METAVIR') {
      gradeSettled = Boolean(metavirEffective) && !metavirMismatch;
      gradeSummary = metavirEffective
        ? `METAVIR activity ${metavirEffective} (${METAVIR_ACTIVITY_WORDS[metavirEffective]}) from PN ${v.metavirPn ?? '\u2013'} + LN ${v.metavirLn ?? '\u2013'}${metavirMismatch ? ` \u2014 manual override ${v.metavirA} conflicts with derived ${metavirAuto}` : ''}.`
        : 'METAVIR activity (A0\u2013A3): score piecemeal necrosis (0\u20133) and lobular necrosis (0\u20132).';
      gradePills.push(
        makeQuickPill({
          id: 'mv-a1',
          label: 'PN1 + LN0 \u2192 A1',
          active: String(v.metavirPn) === '1' && String(v.metavirLn) === '0',
          values: v,
          buildPatch: () => ({ metavirPn: '1', metavirLn: '0', metavirA: 'Auto' }),
        }),
        makeQuickPill({
          id: 'mv-a2',
          label: 'PN2 + LN1 \u2192 A2',
          active: String(v.metavirPn) === '2' && String(v.metavirLn) === '1',
          values: v,
          buildPatch: () => ({ metavirPn: '2', metavirLn: '1', metavirA: 'Auto' }),
        }),
        makeQuickPill({
          id: 'mv-a3',
          label: 'PN3 + LN2 \u2192 A3',
          active: String(v.metavirPn) === '3' && String(v.metavirLn) === '2',
          values: v,
          buildPatch: () => ({ metavirPn: '3', metavirLn: '2', metavirA: 'Auto' }),
        })
      );
      if (metavirMismatch) {
        gradePills.push(
          makeQuickPill({
            id: 'mv-sync-auto',
            label: `Sync METAVIR Auto (${metavirAuto})`,
            active: false,
            values: v,
            buildPatch: () => ({ metavirA: 'Auto' }),
          })
        );
      }
    } else if (gradeSystem === 'Batts-Ludwig') {
      gradeSettled = battsNum !== null && battsNum >= 0 && battsNum <= 4;
      gradeSummary = gradeSettled
        ? `Batts-Ludwig grade ${battsNum}/4 (${BATTS_GRADE_WORDS[battsNum]}).`
        : 'Batts-Ludwig grade (0\u20134): select overall necroinflammatory activity tier.';
      for (const g of ['1', '2', '3', '4']) {
        gradePills.push(
          makeQuickPill({
            id: `batts-${g}`,
            label: `Grade ${g}/4 (${BATTS_GRADE_WORDS[g].replace(' activity', '')})`,
            active: String(v.battsGrade) === g,
            values: v,
            buildPatch: () => ({ battsGrade: g }),
          })
        );
      }
    } else {
      gradeSettled = isAcuteUnscored;
      gradeSummary = isAcuteUnscored
        ? 'Acute / zonal necroinflammatory pattern (chronic hepatitis semi-quantitative scoring not applicable).'
        : `Descriptive activity: ${activityOf(v).toLowerCase()} (select Ishak modified HAI, METAVIR, or Batts-Ludwig for numerical grading).`;
      if (!isAcuteUnscored) {
        gradePills.push(
          makeQuickPill({
            id: 'use-ishak-hai',
            label: aihActive ? 'Score Ishak HAI (/14)' : 'Score Ishak HAI (/18)',
            active: false,
            values: v,
            buildPatch: () => ({ gradeSystem: 'Ishak modified HAI', stageSystem: 'Ishak' }),
          }),
          makeQuickPill({
            id: 'use-metavir',
            label: 'Score METAVIR (A0\u2013A3)',
            active: false,
            values: v,
            buildPatch: () => ({ gradeSystem: 'METAVIR', stageSystem: 'METAVIR' }),
          })
        );
      }
    }

    funnelSteps.push({
      id: 'hep_grading',
      title: 'Gate 2B \u00b7 Hepatitis Activity Grading (Ishak HAI / METAVIR / Batts-Ludwig)',
      state: gradeSettled ? 'settled' : 'next',
      summary: gradeSummary,
      rule: 'IAIHG 2022 grades AIH on modified HAI items A+B+C (/14, omitting item D); viral chronic hepatitis sums A+B+C+D (/18) or uses METAVIR (PN \u00d7 LN \u2192 A0\u2013A3).',
      quickField: 'gradeSystem',
      alwaysShowQuickField: true,
      quickPills: gradePills,
      atlasTarget: {
        fieldId: 'ishakA',
        groupHeading: (scoreOf(v.ishakB) ?? 0) > 0 ? 'B - confluent necrosis (0-6)' : 'A - interface hepatitis (0-4)',
      },
      jumpField: gradeSystem === 'METAVIR' ? 'metavirPn' : (gradeSystem === 'Batts-Ludwig' ? 'battsGrade' : 'ishakA'),
    });
  } else if (pattern === 'Biliary') {
    const bilDx = v.bilDx || 'Chronic biliary disease';
    const bilFeatures = Array.isArray(v.bilFeatures) ? v.bilFeatures : [];

    let ductSummary = '';
    if (invalidDuctCount) {
      ductSummary = ` Duct count error: ${ductless} ductless tracts exceeds ${pt} total portal tracts.`;
    } else if (ductopeniaPct !== null) {
      ductSummary = ` Ductopenia ratio: ${ductless}/${pt} (${ductopeniaPct}%)${isDuctopenic ? ' \u2014 \u226550% defines bile-duct-loss ductopenia' : ' (<50% ductopenia threshold)'}${pt < 10 ? ' (caution: <10 PT)' : ''}.`;
    } else if (has(bilFeatures, 'Bile duct loss')) {
      ductSummary = ' Bile duct loss ticked \u2014 record ductless portal tracts and total portal tracts to calculate ductopenia %.';
    }

    const bilPills = [
      makeQuickPill({
        id: 'bil-florid',
        label: '+ Florid duct lesion',
        active: has(bilFeatures, 'Florid duct lesion'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'bilFeatures', 'Florid duct lesion'),
      }),
      makeQuickPill({
        id: 'bil-onion',
        label: '+ Periductal concentric fibrosis',
        active: has(bilFeatures, 'Periductal concentric fibrosis'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'bilFeatures', 'Periductal concentric fibrosis'),
      }),
      makeQuickPill({
        id: 'bil-oedema-dr',
        label: '+ Portal oedema & ductular reaction',
        active: has(bilFeatures, 'Portal oedema') && has(bilFeatures, 'Ductular reaction'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'bilFeatures', ['Portal oedema', 'Ductular reaction']),
      }),
      makeQuickPill({
        id: 'bil-neut-chol',
        label: '+ Neutrophilic cholangitis',
        active: has(bilFeatures, 'Neutrophilic cholangitis'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'bilFeatures', 'Neutrophilic cholangitis'),
      }),
      makeQuickPill({
        id: 'bil-cholestasis',
        label: '+ Canalicular cholestasis',
        active: has(bilFeatures, 'Canalicular cholestasis'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'bilFeatures', 'Canalicular cholestasis'),
      }),
      makeQuickPill({
        id: 'bil-duct-loss',
        label: '+ Bile duct loss',
        active: has(bilFeatures, 'Bile duct loss'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'bilFeatures', 'Bile duct loss'),
      }),
    ];

    let bilAtlas = { fieldId: 'bilDx', groupHeading: 'Cholestasis' };
    if (bilDx === 'Primary biliary cholangitis') bilAtlas = { fieldId: 'bilDx', groupHeading: 'Primary biliary cholangitis' };
    else if (bilDx === 'Primary sclerosing cholangitis') bilAtlas = { fieldId: 'bilDx', groupHeading: 'Primary sclerosing cholangitis' };
    else if (bilDx === 'Large-duct obstruction') bilAtlas = { fieldId: 'bilDx', groupHeading: 'Large-duct obstruction' };
    else if (bilDx === 'Drug-induced liver injury') {
      bilAtlas = {
        fieldId: 'diliCholPattern',
        groupHeading: v.diliCholPattern === 'Acute (bland) cholestasis' ? 'Bland cholestasis' : 'Features favouring drug over AIH',
      };
    }

    const bilSettled = bilDx !== 'Chronic biliary disease'
      && !invalidDuctCount
      && (bilFeatures.length > 0 || bilDx === 'Drug-induced liver injury');

    funnelSteps.push({
      id: 'bil_pattern',
      title: 'Gate 2A \u00b7 Cholangiopathy, Cholestasis & Ductopenia Ratio Gate',
      state: bilSettled ? 'settled' : 'next',
      summary: `Working biliary diagnosis: ${bilDx}${bilDx === 'Drug-induced liver injury' ? ` (${v.diliCholPattern || 'Cholestatic hepatitis'})` : ''}${bilFeatures.length ? ` \u00b7 ${bilFeatures.join(', ')}` : ''}.${ductSummary}`,
      rule: 'Separate PBC (florid CNSDC / granulomatous cholangitis), PSC (periductal concentric fibrosis / fibro-obliterative scars), large-duct obstruction (portal oedema, ductular reaction, neutrophils, bile infarcts), and cholestatic DILI. Absence of interlobular ducts in \u226550% of portal tracts defines ductopenia.',
      quickField: 'bilDx',
      alwaysShowQuickField: true,
      quickPills: bilPills,
      atlasTarget: bilAtlas,
      jumpField: has(bilFeatures, 'Bile duct loss') ? 'ductlessTracts' : 'bilDx',
    });

    if (pbcActive) {
      const ca = scoreOf(v.nkCA);
      const ha = scoreOf(v.nkHA);
      const actText = [ca !== null ? `CA${ca}` : '', ha !== null ? `HA${ha}` : ''].filter(Boolean).join(', ');
      const nkSettled = Boolean(nkEffective) && !nkMismatch;
      let nkSummary = '';
      if (nkCalc) {
        nkSummary = `Nakanuma ${nkCalc.items}-item sum ${nkCalc.sum}/${nkCalc.max} \u2192 Stage ${nkCalc.stage} (${NAKANUMA_STAGE_WORDS[nkCalc.stage]})${actText ? ` \u00b7 Activity ${actText}` : ''}${nkMismatch ? ` \u2014 manual stage ${v.nkStage} conflicts with derived stage ${nkCalc.stage}` : ''}.`;
      } else if (nkEffective) {
        nkSummary = `Manual Nakanuma stage ${nkEffective} (${NAKANUMA_STAGE_WORDS[nkEffective]}) \u2014 score fibrosis (0\u20133) and bile duct loss (0\u20133) items to verify.`;
      } else {
        nkSummary = 'Score Nakanuma fibrosis (0\u20133), bile duct loss (0\u20133), and optional orcein-positive granules (0\u20133) to derive PBC Stage 1\u20134.';
      }

      const nkPills = [
        makeQuickPill({
          id: 'nk-s1',
          label: 'Stage 1 (0+0)',
          active: String(v.nkFibrosis) === '0' && String(v.nkDuctLoss) === '0',
          values: v,
          buildPatch: () => ({ nkFibrosis: '0', nkDuctLoss: '0', nkStage: 'Auto' }),
        }),
        makeQuickPill({
          id: 'nk-s2',
          label: 'Early PBC (F1 + DL1)',
          active: String(v.nkFibrosis) === '1' && String(v.nkDuctLoss) === '1',
          values: v,
          buildPatch: () => ({ nkFibrosis: '1', nkDuctLoss: '1', nkStage: 'Auto' }),
        }),
        makeQuickPill({
          id: 'nk-s3',
          label: 'Moderate PBC (F2 + DL2)',
          active: String(v.nkFibrosis) === '2' && String(v.nkDuctLoss) === '2',
          values: v,
          buildPatch: () => ({ nkFibrosis: '2', nkDuctLoss: '2', nkStage: 'Auto' }),
        }),
      ];
      if (nkMismatch) {
        nkPills.push(
          makeQuickPill({
            id: 'nk-sync-auto',
            label: `Sync Nakanuma Auto (Stage ${nkCalc.stage})`,
            active: false,
            values: v,
            buildPatch: () => ({ nkStage: 'Auto' }),
          })
        );
      }

      funnelSteps.push({
        id: 'bil_nakanuma',
        title: 'Gate 2B \u00b7 Nakanuma PBC Staging (Stage 1\u20134)',
        state: nkSettled ? 'settled' : 'next',
        summary: nkSummary,
        rule: 'Nakanuma 2010: 3-item sum (/9 with Orcein) 0 \u2192 Stage 1, 1\u20133 \u2192 Stage 2, 4\u20136 \u2192 Stage 3, 7\u20139 \u2192 Stage 4; 2-item sum (/6 without Orcein) 0 \u2192 Stage 1, 1\u20132 \u2192 Stage 2, 3\u20134 \u2192 Stage 3, 5\u20136 \u2192 Stage 4.',
        quickField: scoreOf(v.nkFibrosis) === null ? 'nkFibrosis' : (scoreOf(v.nkDuctLoss) === null ? 'nkDuctLoss' : 'nkStage'),
        quickPills: nkPills,
        atlasTarget: {
          fieldId: 'nkFibrosis',
          groupHeading: nkCalc ? 'Stage' : 'Items (0-3 each)',
        },
        jumpField: 'nkFibrosis',
      });
    }
  } else if (pattern === 'Steatotic') {
    const flipPills = [];
    if (pctGrade !== null) {
      flipPills.push(
        makeQuickPill({
          id: 'sync-nas-steatosis',
          label: `Sync NAS steatosis grade (${pctGrade})`,
          title: `Set NAS steatosis grade to ${pctGrade} from ${steatPct}% parenchymal steatosis`,
          active: recSteatGrade === pctGrade,
          toast: `Synced NAS steatosis grade ${pctGrade}`,
          values: v,
          buildPatch: () => ({ nasSteatosis: String(pctGrade) }),
        })
      );
    }
    if (expectedSteatDx) {
      flipPills.push(
        makeQuickPill({
          id: 'sync-flip-dx',
          label: `Sync FLIP diagnosis: ${expectedSteatDx === 'Steatohepatitis' ? 'Steatohepatitis' : 'Steatosis'}`,
          title: `Align diagnosis with FLIP algorithm (${expectedSteatDx})`,
          active: curSteatDx === expectedSteatDx,
          toast: `Synced FLIP diagnosis: ${expectedSteatDx}`,
          values: v,
          buildPatch: () => ({ steatDx: expectedSteatDx }),
        })
      );
    }
    flipPills.push(
      makeQuickPill({
        id: 'steat-mdb',
        label: '+ Mallory-Denk bodies',
        active: has(v.steatFeatures, 'Mallory-Denk bodies'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'steatFeatures', 'Mallory-Denk bodies'),
      }),
      makeQuickPill({
        id: 'steat-masld',
        label: 'Context: Metabolic (MASLD/MASH)',
        active: v.steatContext === 'Metabolic dysfunction-associated',
        values: v,
        buildPatch: (cur) => ({
          steatContext: cur.steatContext === 'Metabolic dysfunction-associated'
            ? 'Not stated'
            : 'Metabolic dysfunction-associated',
        }),
      })
    );

    const flipSettled = effSteatGrade !== null
      && effSteatGrade >= 1
      && !steatGradeMismatch
      && Boolean(expectedSteatDx)
      && curSteatDx === expectedSteatDx;

    const pctStr = steatPct !== null ? `${steatPct}% parenchyma (grade ${pctGrade ?? '?'})` : 'steatosis % not entered';
    const flipStr = flipRes
      ? `FLIP \u2192 ${flipRes}${flipMismatch ? ` (conflicts with recorded "${curSteatDx}")` : ''}`
      : 'FLIP awaiting steatosis, ballooning & lobular scores';

    funnelSteps.push({
      id: 'steat_flip',
      title: 'Gate 2A \u00b7 Steatosis % & FLIP Steatosis vs Steatohepatitis Gate',
      state: flipSettled ? 'settled' : 'next',
      summary: `${pctStr}${recSteatGrade !== null ? ` \u00b7 NAS steatosis grade ${recSteatGrade}` : ''} \u00b7 ${flipStr}.`,
      rule: 'NASH CRN steatosis tiers: <5% \u2192 0, 5\u201333% \u2192 1, 34\u201366% \u2192 2, >66% \u2192 3. FLIP classifies steatohepatitis when steatosis, ballooning, and lobular inflammation are each \u22651.',
      quickField: 'steatDx',
      alwaysShowQuickField: true,
      quickPills: flipPills,
      atlasTarget: {
        fieldId: 'steatDx',
        groupHeading: curSteatDx === 'Steatohepatitis' ? 'Ballooning and Mallory-Denk bodies' : 'Steatosis grade',
      },
      jumpField: steatPct === null ? 'steatosisPct' : 'steatDx',
    });

    const nasPills = [
      makeQuickPill({
        id: 'nas-bal-0',
        label: 'Ballooning 0',
        active: String(v.nasBallooning) === '0',
        values: v,
        buildPatch: () => ({ nasBallooning: '0' }),
      }),
      makeQuickPill({
        id: 'nas-bal-1',
        label: 'Ballooning 1 (few)',
        active: String(v.nasBallooning) === '1',
        values: v,
        buildPatch: () => ({ nasBallooning: '1' }),
      }),
      makeQuickPill({
        id: 'nas-bal-2',
        label: 'Ballooning 2 (many)',
        active: String(v.nasBallooning) === '2',
        values: v,
        buildPatch: () => ({ nasBallooning: '2' }),
      }),
      makeQuickPill({
        id: 'nas-lob-1',
        label: 'Lobular 1 (<2 foci)',
        active: String(v.nasLobular) === '1',
        values: v,
        buildPatch: () => ({ nasLobular: '1' }),
      }),
      makeQuickPill({
        id: 'nas-lob-2',
        label: 'Lobular 2 (2\u20134 foci)',
        active: String(v.nasLobular) === '2',
        values: v,
        buildPatch: () => ({ nasLobular: '2' }),
      }),
      makeQuickPill({
        id: 'toggle-saf',
        label: v.safReport ? 'SAF score: On' : 'Add SAF score',
        active: Boolean(v.safReport),
        values: v,
        buildPatch: (cur) => ({
          safReport: !cur.safReport,
          ...(cur.stageSystem ? {} : { stageSystem: 'NASH CRN' }),
        }),
      }),
    ];

    const nasSettled = nasRes.complete && (!v.safReport || safRes.complete);
    const nasText = nasRes.complete
      ? `NAS = ${nasRes.total}/8 (S${recSteatGrade} + L${scoreOf(v.nasLobular)} + B${scoreOf(v.nasBallooning)})`
      : `NAS (/8): awaiting ${nasRes.missing.join(', ')}`;
    const safText = safRes.complete
      ? `${safRes.label} (${safRes.activityWord})`
      : (v.safReport ? 'SAF incomplete (requires steatosis, ballooning, SAF lobular 0\u20132 & NASH CRN stage)' : 'SAF optional');

    funnelSteps.push({
      id: 'steat_nas',
      title: 'Gate 2B \u00b7 NASH CRN Activity Score (NAS 0\u20138) & SAF Score Gate',
      state: nasSettled ? 'settled' : 'next',
      summary: `${nasText} \u00b7 ${safText}.`,
      rule: 'Kleiner 2005 NAS sums steatosis (0\u20133) + lobular inflammation (0\u20133) + ballooning (0\u20132) = 0\u20138 (fibrosis is staged separately). Bedossa 2012 SAF reports S (0\u20133), A = ballooning + SAF lobular (0\u20134), and F (0\u20134, pooling 1a\u20131c as F1).',
      quickField: recSteatGrade === null ? 'nasSteatosis' : (scoreOf(v.nasBallooning) === null ? 'nasBallooning' : 'nasLobular'),
      quickPills: nasPills,
      atlasTarget: {
        fieldId: 'nasSteatosis',
        groupHeading: v.safReport ? 'SAF and FLIP' : 'NAS components',
      },
      jumpField: 'nasSteatosis',
    });
  } else if (pattern === 'Transplant') {
    const txDx = v.txDx || 'No rejection';
    const txFeatures = Array.isArray(v.txFeatures) ? v.txFeatures : [];
    const txPills = [
      makeQuickPill({
        id: 'rai-000',
        label: 'RAI 0/9 (0+0+0)',
        active: String(v.raiPortal) === '0' && String(v.raiBileDuct) === '0' && String(v.raiVenous) === '0',
        values: v,
        buildPatch: () => ({ raiPortal: '0', raiBileDuct: '0', raiVenous: '0' }),
      }),
      makeQuickPill({
        id: 'rai-111',
        label: 'RAI 3/9 (1+1+1)',
        active: String(v.raiPortal) === '1' && String(v.raiBileDuct) === '1' && String(v.raiVenous) === '1',
        values: v,
        buildPatch: () => ({ raiPortal: '1', raiBileDuct: '1', raiVenous: '1' }),
      }),
      makeQuickPill({
        id: 'rai-222',
        label: 'RAI 6/9 (2+2+2)',
        active: String(v.raiPortal) === '2' && String(v.raiBileDuct) === '2' && String(v.raiVenous) === '2',
        values: v,
        buildPatch: () => ({ raiPortal: '2', raiBileDuct: '2', raiVenous: '2' }),
      }),
      makeQuickPill({
        id: 'tx-cpv',
        label: '+ Central perivenulitis',
        active: has(txFeatures, 'Central perivenulitis'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'txFeatures', 'Central perivenulitis'),
      }),
      makeQuickPill({
        id: 'tx-plasma',
        label: '+ Plasma cell-rich infiltrate',
        active: has(txFeatures, 'Plasma cell-rich infiltrate'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'txFeatures', 'Plasma cell-rich infiltrate'),
      }),
      makeQuickPill({
        id: 'tx-duct-loss',
        label: '+ Bile duct loss',
        active: has(txFeatures, 'Bile duct loss'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'txFeatures', 'Bile duct loss'),
      }),
      makeQuickPill({
        id: 'tx-pri',
        label: '+ Preservation injury',
        active: has(txFeatures, 'Preservation injury'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'txFeatures', 'Preservation injury'),
      }),
    ];

    let txAtlas = { fieldId: 'txDx', groupHeading: 'T-cell-mediated rejection' };
    if (has(txFeatures, 'Central perivenulitis')) txAtlas = { fieldId: 'txDx', groupHeading: 'Central perivenulitis' };
    else if (has(txFeatures, 'Bile duct loss')) txAtlas = { fieldId: 'txDx', groupHeading: 'Chronic rejection' };
    else if (has(txFeatures, 'Preservation injury')) txAtlas = { fieldId: 'txDx', groupHeading: 'Preservation-reperfusion injury' };
    else if (!raiRes.complete) txAtlas = { fieldId: 'raiPortal', groupHeading: 'Venous endothelial inflammation' };

    const raiSummary = raiRes.complete
      ? `RAI = ${raiRes.total}/9 (portal ${scoreOf(v.raiPortal)} + bile duct ${scoreOf(v.raiBileDuct)} + venous ${scoreOf(v.raiVenous)})`
      : `RAI (/9): awaiting ${raiRes.missing.join(', ')}`;

    funnelSteps.push({
      id: 'tx_rai',
      title: 'Gate 2 \u00b7 Banff Allograft Assessment & Rejection Activity Index (RAI 0\u20139)',
      state: raiRes.complete ? 'settled' : 'next',
      summary: `Banff global assessment: ${txDx} \u00b7 ${raiSummary}${txFeatures.length ? ` \u00b7 Also: ${txFeatures.join(', ')}` : ''}.`,
      rule: 'Banff 2016 scores portal inflammation (0\u20133), bile duct inflammation/damage (0\u20133), and venous endothelial inflammation (0\u20133) = RAI 0\u20139; global TCMR severity is recorded independently and C4d screens for AMR.',
      quickField: 'txDx',
      alwaysShowQuickField: true,
      quickPills: txPills,
      atlasTarget: txAtlas,
      jumpField: raiRes.complete ? 'txDx' : 'raiPortal',
    });
  } else if (pattern === 'Donor (time zero)') {
    const dnFatPills = [
      makeQuickPill({
        id: 'dn-fat-zero',
        label: 'LDF 0% / SDF 0%',
        active: ldfPct === 0 && sdfPct === 0,
        values: v,
        buildPatch: () => ({ dnLdfPct: '0', dnSdfPct: '0' }),
      }),
      makeQuickPill({
        id: 'dn-ldf-5',
        label: 'LDF 5%',
        active: ldfPct === 5,
        values: v,
        buildPatch: () => ({ dnLdfPct: '5' }),
      }),
      makeQuickPill({
        id: 'dn-ldf-15',
        label: 'LDF 15%',
        active: ldfPct === 15,
        values: v,
        buildPatch: () => ({ dnLdfPct: '15' }),
      }),
      makeQuickPill({
        id: 'dn-ldf-35',
        label: 'LDF 35% (\u226530% risk)',
        active: ldfPct === 35,
        values: v,
        buildPatch: () => ({ dnLdfPct: '35' }),
      }),
      makeQuickPill({
        id: 'dn-micro-toggle',
        label: 'True microvesicular: Present',
        active: microvesicular,
        values: v,
        buildPatch: (cur) => ({ dnMicro: cur.dnMicro === 'Present' ? 'Not seen' : 'Present' }),
      }),
    ];

    const fatSettled = ldfPct !== null && ldfPct >= 0 && ldfPct <= 100;
    const fatSummary = ldfPct === null
      ? `Banff 3-step large-droplet fat (%) not yet entered${sdfPct !== null ? ` (SDF ${sdfPct}% entered \u2014 give LDF separately)` : ''}.`
      : `LDF ${ldfPct}%${sdfPct !== null ? ` \u00b7 SDF ${sdfPct}% (never summed)` : ''}${microvesicular ? ' \u00b7 True microvesicular steatosis PRESENT' : ''}${ldfRiskTiers.length ? ` \u2014 Risk flags: ${ldfRiskTiers.join('; ')}` : ' \u2014 Low macrosteatosis tier (<30%)'}.`;

    funnelSteps.push({
      id: 'donor_fat',
      title: 'Gate 2A \u00b7 Banff 3-Step Donor Steatosis & Graft-Risk Gate',
      state: fatSettled ? 'settled' : 'next',
      summary: fatSummary,
      rule: 'Banff 2022 3-step method reports large-droplet fat (LDF %) and small-droplet fat (SDF %) separately and reserves true microvesicular steatosis for diffuse foamy hepatocytes. Graft-risk Checks: LDF \u226530% (UCLA), >33% (Clin Transplant Res 2025), >60% reperfusion syndrome (Banff 2022).',
      quickField: ldfPct === null ? 'dnLdfPct' : 'dnMicro',
      alwaysShowQuickField: true,
      quickPills: dnFatPills,
      atlasTarget: { fieldId: 'dnMicro', groupHeading: 'Droplet type' },
      jumpField: 'dnLdfPct',
    });

    const dnIriPills = [
      makeQuickPill({
        id: 'dn-nec-0',
        label: 'Necrosis 0%',
        active: necrosisPct === 0,
        values: v,
        buildPatch: () => ({ dnNecrosisPct: '0' }),
      }),
      makeQuickPill({
        id: 'dn-iri-min',
        label: 'IRI: Minimal',
        active: isPostReperfusion && v.dnIri === 'Minimal',
        values: v,
        buildPatch: () => ({ dnTiming: 'Post-reperfusion', dnIri: 'Minimal' }),
      }),
      makeQuickPill({
        id: 'dn-iri-mild',
        label: 'IRI: Mild',
        active: isPostReperfusion && v.dnIri === 'Mild',
        values: v,
        buildPatch: () => ({ dnTiming: 'Post-reperfusion', dnIri: 'Mild' }),
      }),
      makeQuickPill({
        id: 'dn-iri-mod',
        label: 'IRI: Moderate',
        active: isPostReperfusion && v.dnIri === 'Moderate',
        values: v,
        buildPatch: () => ({ dnTiming: 'Post-reperfusion', dnIri: 'Moderate' }),
      }),
      makeQuickPill({
        id: 'dn-back-table',
        label: 'Pre-implant (back table)',
        active: dnTiming === 'Pre-implantation (back table)',
        values: v,
        buildPatch: () => ({ dnTiming: 'Pre-implantation (back table)' }),
      }),
    ];

    const iriSettled = (!isPostReperfusion || Boolean(v.dnIri))
      && (isLivingDonor || (necrosisPct !== null && necrosisPct >= 0 && necrosisPct <= 100))
      && !hasNeoplasm;

    const iriBits = [`Timing: ${dnTiming}`];
    if (isPostReperfusion) iriBits.push(v.dnIri ? `IRI: ${v.dnIri} (Sabry 2025)` : 'IRI grade required');
    if (necrosisPct !== null) {
      iriBits.push(`Necrosis: ${necrosisPct}%${necrosisPct >= 10 ? ' (\u226510% deceased-donor suitability warning)' : ''}`);
    } else if (!isLivingDonor) {
      iriBits.push('Necrosis % required in deceased donors');
    }
    if (hasNeoplasm) iriBits.push('NEOPLASM ticked \u2014 malignancy makes graft unsuitable');

    funnelSteps.push({
      id: 'donor_iri',
      title: 'Gate 2B \u00b7 Post-Reperfusion IRI (Sabry 2025) & Ischaemic Necrosis Gate',
      state: iriSettled ? 'settled' : 'next',
      summary: `${iriBits.join(' \u00b7 ')}.`,
      rule: 'Sabry 2025 grades post-reperfusion IRI from None to Severe (clusters of >5 neutrophils = Moderate; zonal loss = Severe). Address ischaemic necrosis to the nearest 10% in every deceased donor (\u226510% warns).',
      quickField: isPostReperfusion ? 'dnIri' : 'dnTiming',
      alwaysShowQuickField: true,
      quickPills: dnIriPills,
      atlasTarget: { fieldId: 'dnIri', groupHeading: 'Preservation-reperfusion injury' },
      jumpField: isPostReperfusion && !v.dnIri ? 'dnIri' : 'dnNecrosisPct',
    });
  } else if (pattern === 'Other') {
    const otherDx = v.otherDx || 'Granulomatous hepatitis';
    const otherPills = [];
    let otherAtlas = { fieldId: 'otherDx', groupHeading: 'Granulomas' };
    let otherSummary = '';
    let otherSettled = true;

    if (otherDx === 'Granulomatous hepatitis') {
      const gType = v.granulomaType || 'Non-necrotising epithelioid';
      const gSite = v.granulomaSite || 'Portal and lobular';
      otherSummary = `Granulomatous hepatitis: ${gType.toLowerCase()} granulomas (${gSite.toLowerCase()}).`;
      otherAtlas = { fieldId: 'otherDx', groupHeading: 'Granulomas' };
      for (const gt of ['Non-necrotising epithelioid', 'Necrotising epithelioid', 'Fibrin-ring', 'Lipogranulomas']) {
        otherPills.push(
          makeQuickPill({
            id: `gran-${gt}`,
            label: gt,
            active: gType === gt,
            values: v,
            buildPatch: () => ({ granulomaType: gt }),
          })
        );
      }
    } else if (otherDx === 'Iron overload') {
      const iSite = v.ironSite || 'None';
      const iGrade = v.ironGrade || '1';
      const iGrad = v.ironGradient || 'Not stated';
      otherSettled = iSite !== 'None';
      otherSummary = otherSettled
        ? `Iron overload: ${iSite.toLowerCase()}${['Hepatocellular', 'Mixed'].includes(iSite) ? `, Scheuer/Searle grade ${iGrade}/4` : ''}${iGrad !== 'Not stated' ? ` (${iGrad.toLowerCase()})` : ''}.`
        : 'Iron overload selected \u2014 record cellular site (hepatocellular vs Kupffer/mesenchymal), Scheuer grade (1\u20134), and Perls stain.';
      otherAtlas = {
        fieldId: 'ironSite',
        groupHeading: iSite === 'Kupffer cells and macrophages' ? 'Distribution' : 'Scheuer grade (Searle modification)',
      };
      otherPills.push(
        makeQuickPill({
          id: 'iron-hc-z1',
          label: 'Hepatocellular (Zone 1\u21923)',
          active: iSite === 'Hepatocellular' && iGrad === 'Periportal-to-centrilobular gradient',
          values: v,
          buildPatch: (cur) => ({
            ironSite: 'Hepatocellular',
            ironGradient: 'Periportal-to-centrilobular gradient',
            stains: [...new Set([...(Array.isArray(cur.stains) ? cur.stains : []), 'Perls'])],
          }),
        }),
        makeQuickPill({
          id: 'iron-kupffer',
          label: 'Kupffer / mesenchymal',
          active: iSite === 'Kupffer cells and macrophages',
          values: v,
          buildPatch: (cur) => ({
            ironSite: 'Kupffer cells and macrophages',
            stains: [...new Set([...(Array.isArray(cur.stains) ? cur.stains : []), 'Perls'])],
          }),
        }),
        makeQuickPill({
          id: 'iron-mixed',
          label: 'Mixed siderosis',
          active: iSite === 'Mixed',
          values: v,
          buildPatch: (cur) => ({
            ironSite: 'Mixed',
            stains: [...new Set([...(Array.isArray(cur.stains) ? cur.stains : []), 'Perls'])],
          }),
        })
      );
      for (const g of ['2', '3', '4']) {
        otherPills.push(
          makeQuickPill({
            id: `iron-g${g}`,
            label: `Grade ${g}/4`,
            active: String(iGrade) === g && ['Hepatocellular', 'Mixed'].includes(iSite),
            values: v,
            buildPatch: () => ({ ironGrade: g }),
          })
        );
      }
    } else if (otherDx === 'Venous outflow obstruction') {
      const ofList = Array.isArray(v.outflowFeatures) ? v.outflowFeatures : [];
      otherSettled = ofList.length > 0;
      otherSummary = ofList.length
        ? `Venous outflow obstruction: ${ofList.join(', ')}.`
        : 'Venous outflow obstruction: select zone 3 sinusoidal dilatation, congestion, atrophy, haemorrhage, or perivenular fibrosis.';
      otherAtlas = { fieldId: 'otherDx', groupHeading: 'Venous outflow obstruction' };
      for (const feat of ['Zone 3 sinusoidal dilatation', 'Zone 3 hepatocyte atrophy', 'Perivenular haemorrhage', 'Perivenular fibrosis']) {
        otherPills.push(
          makeQuickPill({
            id: `of-${feat}`,
            label: `+ ${feat}`,
            active: has(ofList, feat),
            values: v,
            buildPatch: (cur) => toggleArrayItemPatch(cur, 'outflowFeatures', feat),
          })
        );
      }
    } else {
      otherSummary = 'Non-specific reactive hepatitis: mild portal and lobular chronic inflammation without interface hepatitis or specific hepatocyte injury.';
      otherAtlas = { fieldId: 'portalInfl', groupHeading: 'Portal inflammation' };
    }

    funnelSteps.push({
      id: 'other_dx',
      title: 'Gate 2 \u00b7 Granuloma, Siderosis, Venous Outflow & Reactive Pattern Gate',
      state: otherSettled ? 'settled' : 'next',
      summary: otherSummary,
      rule: 'Distinguish granulomatous hepatitis (non-necrotising, necrotising, fibrin-ring, lipogranulomas), zone 3 venous outflow obstruction, Scheuer/Searle grade 1\u20134 siderosis, and non-specific reactive change.',
      quickField: 'otherDx',
      alwaysShowQuickField: true,
      quickPills: otherPills,
      atlasTarget: otherAtlas,
      jumpField: otherDx === 'Iron overload' ? 'ironSite' : 'otherDx',
    });
  } else {
    // No significant abnormality
    const hasFibConflict = Boolean(
      (stageEntry && stageVal !== '0')
      || (!stageEntry && v.fibrosis && v.fibrosis !== 'No fibrosis')
    );
    funnelSteps.push({
      id: 'normal_arch',
      title: 'Gate 2 \u00b7 Preserved Lobular Architecture & Exclusion Check',
      state: hasFibConflict ? 'next' : 'settled',
      summary: hasFibConflict
        ? 'Conflict: fibrosis is recorded alongside "No significant abnormality" \u2014 select the pattern that explains the fibrosis or reset fibrosis to 0 / No fibrosis.'
        : 'Preserved lobular architecture; portal tracts and hepatocytes show no significant histological abnormality.',
      rule: 'Confirm negative routine connective-tissue, iron (Perls), and diastase-PAS stains before signing out a medical liver core as normal.',
      atlasTarget: { fieldId: 'adequacy', groupHeading: 'Why size matters' },
      jumpField: 'pattern',
    });
  }

  // Gate 3: Fibrosis Stage & Routine Medical-Liver Special / IHC Stains
  const ALL_SCHEMA_STAINS = [
    'Reticulin',
    'Masson trichrome',
    'D-PAS',
    'Perls',
    'Orcein',
    'Rhodanine',
    'CK7',
    'CK19',
    'HBsAg',
    'HBcAg',
  ];

  const gate3Pills = [];
  if (!pbcActive) {
    gate3Pills.push(
      makeQuickPill({
        id: 'stage-zero',
        label: stageSystem ? `${stageSystem} stage 0` : 'No fibrosis',
        title: 'Record absence of fibrosis (stage 0 / No fibrosis)',
        active: stageSystem ? stageVal === '0' : (v.fibrosis || 'No fibrosis') === 'No fibrosis' && Boolean(rawPattern),
        values: v,
        buildPatch: (cur) => (cur.stageSystem
          ? { stage: '0', fibrosis: 'No fibrosis' }
          : { stage: '', fibrosis: 'No fibrosis' }),
      })
    );
  }
  for (const stName of ALL_SCHEMA_STAINS) {
    gate3Pills.push(
      makeQuickPill({
        id: `stain-${stName}`,
        label: stName,
        title: `Toggle ${stName} in recorded Stains`,
        active: has(recordedStains, stName),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'stains', stName),
      })
    );
  }

  let fibReadout = '';
  let fibSettled = false;
  if (pbcActive) {
    const nkf = scoreOf(v.nkFibrosis);
    fibSettled = nkf !== null && stainInfo.hasConnectiveStain;
    fibReadout = nkf !== null
      ? `PBC staged via Nakanuma fibrosis ${nkf}/3`
      : 'PBC fibrosis awaits Nakanuma fibrosis score (0\u20133)';
  } else if (stIssues.length) {
    fibSettled = false;
    fibReadout = stIssues.map((i) => i.message).join(' ');
  } else if (stageSystem) {
    fibSettled = Boolean(stageEntry) && (donorActive || stainInfo.hasConnectiveStain);
    fibReadout = stageEntry
      ? `${stageEntry.label} (${stageEntry.words})${ishStageWarning ? ' \u2014 Ishak \u22652 reduces donor graft suitability' : ''}`
      : `${stageSystem} stage not yet selected`;
  } else {
    const descFib = v.fibrosis || 'No fibrosis';
    fibSettled = stainInfo.hasConnectiveStain || pattern === 'No significant abnormality';
    fibReadout = `Descriptive fibrosis: ${descFib.toLowerCase()}`;
  }

  const stainsReadout = recordedStains.length
    ? `Recorded stains: ${recordedStains.join(', ')}`
    : 'No special/IHC stains recorded yet';

  let gate3Atlas = { fieldId: 'stage', groupHeading: 'Ishak (0-6)' };
  if (stageSystem === 'METAVIR' || stageSystem === 'Batts-Ludwig') {
    gate3Atlas = { fieldId: 'stage', groupHeading: 'METAVIR (F0-F4) and Batts-Ludwig (0-4)' };
  } else if (stageSystem === 'NASH CRN') {
    gate3Atlas = { fieldId: 'stage', groupHeading: 'NASH CRN (0-4)' };
  } else if (!stageEntry && !stainInfo.hasConnectiveStain) {
    gate3Atlas = { fieldId: 'stage', groupHeading: 'Stains for fibrosis' };
  }

  funnelSteps.push({
    id: 'fibrosis_stains',
    title: 'Gate 3 \u00b7 Fibrosis Stage & Special / IHC Stains Gate',
    state: fibSettled ? 'settled' : 'next',
    summary: `${fibReadout} \u00b7 ${stainsReadout}.`,
    rule: 'Stage chronic hepatitis by Ishak (0\u20136), METAVIR (F0\u2013F4), or Batts-Ludwig (0\u20134), and steatotic disease by NASH CRN (0, 1a\u20131c, 2\u20134). RCPath G064 core medical panel: Reticulin, Masson trichrome, Perls, D-PAS, and Orcein.',
    quickField: pbcActive ? 'nkFibrosis' : (stageSystem ? 'stage' : 'fibrosis'),
    alwaysShowQuickField: true,
    quickPills: gate3Pills,
    atlasTarget: gate3Atlas,
    jumpField: stageSystem ? 'stage' : 'stains',
  });

  // ---------- Headline, Basis, Next Gate & Override Detection ----------
  const scoreBadges = [];
  let headlineCore = '';
  let basis = '';

  if (pattern === 'Hepatitic') {
    const dx = v.hepDx || 'Chronic hepatitis';
    headlineCore = aihActive && v.aihCategory ? `${dx} (${v.aihCategory})` : dx;
    if (gradeSystem === 'Ishak modified HAI' && hai.complete) scoreBadges.push(`Modified HAI ${hai.total}/${hai.max}`);
    else if (gradeSystem === 'METAVIR' && metavirEffective) scoreBadges.push(`METAVIR ${metavirEffective}`);
    else if (gradeSystem === 'Batts-Ludwig' && battsNum !== null) scoreBadges.push(`Batts-Ludwig ${battsNum}/4`);
    if (stageEntry) scoreBadges.push(stageEntry.label);
    basis = `RCPath G064${aihActive ? ' \u00b7 IAIHG 2022' : ''}${gradeSystem !== 'Not graded' ? ` \u00b7 ${gradeSystem}` : ''}${stageSystem ? ` \u00b7 ${stageSystem}` : ''}`;
  } else if (pattern === 'Biliary') {
    headlineCore = v.bilDx || 'Chronic biliary disease';
    if (pbcActive && nkEffective) scoreBadges.push(`Nakanuma stage ${nkEffective}`);
    if (ductopeniaPct !== null && has(v.bilFeatures, 'Bile duct loss')) {
      scoreBadges.push(`Duct loss ${ductopeniaPct}%`);
    }
    if (stageEntry) scoreBadges.push(stageEntry.label);
    basis = pbcActive ? 'RCPath G064 \u00b7 Nakanuma 2010 PBC staging' : 'RCPath G064 \u00b7 Biliary & ductopenia work-up';
  } else if (pattern === 'Steatotic') {
    headlineCore = curSteatDx;
    if (nasRes.complete) scoreBadges.push(`NAS ${nasRes.total}/8`);
    if (stageEntry) scoreBadges.push(stageEntry.label);
    if (v.safReport && safRes.complete) scoreBadges.push(safRes.label);
    basis = 'Kleiner 2005 NASH CRN \u00b7 Bedossa 2012/2014 SAF & FLIP';
  } else if (pattern === 'Transplant') {
    headlineCore = v.txDx || 'No rejection';
    if (raiRes.complete) scoreBadges.push(`RAI ${raiRes.total}/9`);
    if (stageEntry) scoreBadges.push(stageEntry.label);
    basis = 'Banff 2016 Liver Allograft Working Group \u00b7 RAI (0\u20139)';
  } else if (pattern === 'Donor (time zero)') {
    headlineCore = `Donor liver (${dnTiming})`;
    if (ldfPct !== null) scoreBadges.push(`LDF ${ldfPct}%`);
    if (sdfPct !== null && sdfPct > 0) scoreBadges.push(`SDF ${sdfPct}%`);
    if (isPostReperfusion && v.dnIri) scoreBadges.push(`${v.dnIri} IRI`);
    if (necrosisPct !== null && necrosisPct > 0) scoreBadges.push(`Necrosis ${necrosisPct}%`);
    if (stageEntry) scoreBadges.push(stageEntry.label);
    basis = 'Banff 2022 3-Step Donor Fat \u00b7 Sabry 2025 IRI \u00b7 Clin Transplant Res 2025';
  } else if (pattern === 'Other') {
    const odx = v.otherDx || 'Granulomatous hepatitis';
    headlineCore = odx === 'Iron overload' && ['Hepatocellular', 'Mixed'].includes(v.ironSite)
      ? `${odx} (Scheuer grade ${v.ironGrade || '1'}/4)`
      : odx;
    if (stageEntry) scoreBadges.push(stageEntry.label);
    basis = odx === 'Iron overload'
      ? 'RCPath G064 \u00b7 Scheuer/Searle Siderosis Grading'
      : 'RCPath G064 Medical Liver Pathway';
  } else {
    headlineCore = 'No significant histological abnormality';
    basis = 'RCPath G064 Medical Liver Pathway';
  }

  const headline = [headlineCore, ...scoreBadges].filter(Boolean).join(' \u00b7 ');

  // Next actionable test / gate
  let nextTest = '';
  const firstUnsettled = funnelSteps.find((s) => s.state !== 'settled');
  if (firstUnsettled) {
    if (firstUnsettled.id === 'adequacy') {
      nextTest = donorActive
        ? 'Count portal tracts (\u22656 PT standard)'
        : 'Record aggregate core length (mm) & portal-tract count';
    } else if (firstUnsettled.id === 'pattern') {
      nextTest = 'Confirm dominant pattern of injury';
    } else if (firstUnsettled.id === 'hep_etiology') {
      nextTest = aihMismatch
        ? `Sync IAIHG 2022 category (${aihDerived})`
        : 'Specify hepatitis aetiology (AIH, HBV, HCV, DILI, acute)';
    } else if (firstUnsettled.id === 'hep_grading') {
      nextTest = gradeSystem === 'Not graded'
        ? 'Select chronic hepatitis grading system (Ishak HAI / METAVIR / Batts-Ludwig)'
        : `Complete ${gradeSystem} component scores`;
    } else if (firstUnsettled.id === 'bil_pattern') {
      nextTest = invalidDuctCount
        ? 'Correct ductless portal-tract count (\u2264 total portal tracts)'
        : 'Specify biliary aetiology & cholangiopathy features';
    } else if (firstUnsettled.id === 'bil_nakanuma') {
      nextTest = 'Score Nakanuma fibrosis (0\u20133) & bile duct loss (0\u20133)';
    } else if (firstUnsettled.id === 'steat_flip') {
      nextTest = steatGradeMismatch
        ? `Sync NAS steatosis grade (${pctGrade}) with ${steatPct}%`
        : (flipMismatch && expectedSteatDx ? `Sync FLIP diagnosis (${expectedSteatDx})` : 'Record steatosis % & NAS/FLIP components');
    } else if (firstUnsettled.id === 'steat_nas') {
      nextTest = !nasRes.complete ? `Complete NAS components (${nasRes.missing.join(', ')})` : 'Complete SAF lobular & NASH CRN stage';
    } else if (firstUnsettled.id === 'tx_rai') {
      nextTest = `Complete Banff RAI components (${raiRes.missing.join(', ')})`;
    } else if (firstUnsettled.id === 'donor_fat') {
      nextTest = 'Record large-droplet fat (%) by Banff 3-step method';
    } else if (firstUnsettled.id === 'donor_iri') {
      nextTest = hasNeoplasm
        ? 'Document neoplasm type in comment (graft unsuitable)'
        : (isPostReperfusion && !v.dnIri ? 'Grade post-reperfusion IRI (Sabry 2025)' : 'Record parenchymal necrosis (%)');
    } else if (firstUnsettled.id === 'other_dx') {
      nextTest = (v.otherDx === 'Iron overload') ? 'Record iron cellular distribution & Perls stain' : 'Record diagnostic morphological features';
    } else if (firstUnsettled.id === 'fibrosis_stains') {
      nextTest = stageSystem && !stageEntry
        ? `Select ${stageSystem} fibrosis stage`
        : `Record connective-tissue & routine stains (${[...stainInfo.recommendedSpecial, ...stainInfo.recommendedIhc].slice(0, 3).join(', ')})`;
    } else {
      nextTest = firstUnsettled.title;
    }
  } else if (stainInfo.recommendedSpecial.length || stainInfo.recommendedIhc.length) {
    const pendingList = [...stainInfo.recommendedIhc, ...stainInfo.recommendedSpecial];
    nextTest = `Consider pending stains: ${pendingList.slice(0, 4).join(', ')}`;
  }

  // Manual override / unsynced auto-score detection
  const clearPatch = {};
  let hasOverride = false;
  if (v.adequacy && v.adequacy !== 'Auto') {
    hasOverride = true;
    clearPatch.adequacy = 'Auto';
  }
  if (v.metavirA && v.metavirA !== 'Auto') {
    hasOverride = true;
    clearPatch.metavirA = 'Auto';
  }
  if (v.nkStage && v.nkStage !== 'Auto') {
    hasOverride = true;
    clearPatch.nkStage = 'Auto';
  }
  if (aihMismatch && aihDerived) {
    hasOverride = true;
    clearPatch.aihCategory = aihDerived;
  }
  if (steatGradeMismatch && pctGrade !== null) {
    hasOverride = true;
    clearPatch.nasSteatosis = String(pctGrade);
  }
  if (flipMismatch && expectedSteatDx) {
    hasOverride = true;
    clearPatch.steatDx = expectedSteatDx;
  }

  const activeGroupId = PATTERN_TO_MATRIX_GROUP[pattern] || 'hepatitic';
  const discriminatorCards = buildLiverMatrixCards(activeGroupId, v);

  return {
    pattern,
    rawPattern,
    branchTitle: LIVER_MATRIX_GROUPS.find((g) => g.id === activeGroupId)?.title || pattern,
    adequacy,
    aih: {
      isAih: aihActive,
      system: aihSystem,
      derived2022: aihDerived,
      recordedCategory: v.aihCategory || '',
      hasMismatch: aihMismatch,
      canSync2022: Boolean(aihDerived && (!aihActive || v.aihCategory !== aihDerived)),
    },
    grading: {
      system: gradeSystem,
      hai,
      metavirAuto,
      metavirEffective,
      metavirMismatch,
      battsGrade: battsNum,
      activityWords: pattern === 'Hepatitic' ? activityOf(v) : '',
    },
    biliary: {
      dx: v.bilDx || 'Chronic biliary disease',
      ductlessTracts: ductless,
      portalTracts: pt,
      ductopeniaRatio,
      ductopeniaPct,
      isDuctopenic,
      invalidDuctCount,
      nakanuma: nkCalc,
      nakanumaEffective: nkEffective,
      nakanumaMismatch: nkMismatch,
    },
    steatosis: {
      pct: steatPct,
      pctGrade,
      recordedGrade: recSteatGrade,
      effectiveGrade: effSteatGrade,
      gradeMismatch: steatGradeMismatch,
      nas: nasRes,
      saf: safRes,
      flip: flipRes,
      expectedSteatDx,
      flipMismatch,
    },
    transplant: {
      dx: v.txDx || 'No rejection',
      rai: raiRes,
      features: Array.isArray(v.txFeatures) ? v.txFeatures : [],
    },
    donor: {
      isDonor: donorActive,
      timing: dnTiming,
      donorType: dnDonor,
      sample: dnSample,
      isPostReperfusion,
      isLivingDonor,
      ldfPct,
      sdfPct,
      microvesicular,
      ldfRiskTiers,
      iriGrade: v.dnIri || '',
      necrosisPct,
      necrosisWarning: necrosisPct !== null && necrosisPct >= 10,
      ishStageWarning,
      hasNeoplasm,
    },
    other: {
      dx: v.otherDx || 'Granulomatous hepatitis',
      granulomaType: v.granulomaType || 'Non-necrotising epithelioid',
      granulomaSite: v.granulomaSite || 'Portal and lobular',
      outflowFeatures: Array.isArray(v.outflowFeatures) ? v.outflowFeatures : [],
      ironSite: v.ironSite || 'None',
      ironGrade: v.ironGrade || '1',
      ironGradient: v.ironGradient || 'Not stated',
    },
    fibrosis: {
      stageSystem,
      stage: stageVal,
      stageEntry,
      stageIssues: stIssues,
      descriptiveFibrosis: v.fibrosis || 'No fibrosis',
    },
    stains: stainInfo,
    headline,
    scoreBadges,
    diagnosisLine: mainLine(v),
    nextTest,
    derivationBasis: basis,
    hasOverride,
    clearPatch,
    funnelSteps,
    discriminatorCards,
    recommendedSpecial: stainInfo.recommendedSpecial,
    recommendedIhc: stainInfo.recommendedIhc,
    recommendedMol: [],
  };
}

/**
 * Build the normalised `view` object consumed by `renderAlgoDrawer` (`src/algodrawer.js`)
 * and the top `.cns-algo-strip` banner.
 */
export function buildLiverAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveLiverBiopsy(v);

  const contextPills = [];
  if (d.donor.isDonor) {
    if (d.adequacy.portalTracts !== null) {
      contextPills.push(`${d.adequacy.portalTracts} PT${d.adequacy.donorAdequate ? '' : ' (<6)'}`);
    }
    contextPills.push(d.donor.sample);
  } else {
    const adeqBits = [];
    if (d.adequacy.coreLengthMm !== null) adeqBits.push(`${d.adequacy.coreLengthMm} mm`);
    if (d.adequacy.portalTracts !== null) adeqBits.push(`${d.adequacy.portalTracts} PT`);
    if (d.adequacy.rcpathBsgTier) adeqBits.push(d.adequacy.rcpathBsgTier);
    if (adeqBits.length) contextPills.push(adeqBits.join(' \u00b7 '));
  }
  for (const badge of d.scoreBadges.slice(0, 2)) {
    contextPills.push(badge);
  }

  const requestedGroup = drawerState?.matrixGroup || drawerState?.matrixFamily || '';
  const defaultGroup = PATTERN_TO_MATRIX_GROUP[d.pattern] || 'hepatitic';
  const activeMatrixGroup = LIVER_MATRIX_GROUPS.some((g) => g.id === requestedGroup)
    ? requestedGroup
    : defaultGroup;

  const matrixCards = activeMatrixGroup === defaultGroup
    ? d.discriminatorCards
    : buildLiverMatrixCards(activeMatrixGroup, v);

  const stripPills = d.scoreBadges.map((text) => ({ text, cls: 'cns-grade-pill' }));
  if (d.adequacy.rcpathBsgTier === 'Inadequate' || (d.donor.isDonor && d.adequacy.donorAdequate === false)) {
    stripPills.push({ text: d.donor.isDonor ? '<6 PT' : 'Inadequate (<10 mm)', cls: 'cns-stage-pill is-prelim' });
  }

  const allPendingStains = [...d.recommendedSpecial, ...d.recommendedIhc];

  return {
    rawDerivation: d,
    badge: 'Medical Liver Algorithm',
    title: d.branchTitle,
    contextPills,
    stripAriaLabel: 'Medical, donor and allograft liver biopsy algorithmic summary',
    stripTitle: d.headline,
    stripPills,
    stripNext: d.nextTest
      ? `Next gate: ${d.nextTest}`
      : (d.derivationBasis || 'All essential liver biopsy gates recorded'),
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: LIVER_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.title,
      matched: defaultGroup === grp.id,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: d.donor.isDonor
        ? 'Derived Time-Zero Graft Assessment'
        : (d.pattern === 'Transplant' ? 'Derived Banff Allograft Assessment' : 'Derived Medical Liver Assessment'),
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: d.hasOverride,
      overrideBadge: 'Override / unsynced score',
      clearLabel: 'Auto-derive',
      clearTitle: 'Reset manual adequacy/score overrides and sync derived IAIHG/NAS/FLIP values',
      clearPatch: d.clearPatch,
      modeToggle: null,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: allPendingStains.length
          ? `Put part on Hold and queue unrecorded liver stains (${allPendingStains.join(', ')})`
          : 'All recommended special and IHC stains are already recorded',
        recommendedSpecial: d.recommendedSpecial,
        recommendedIhc: d.recommendedIhc,
        recommendedMol: [],
        extraReasons: [],
        patchOnHold: {},
      },
    },
  };
}

/**
 * Render the Layout-B Slide-over Diagnostic Algorithm Drawer for `liver_biopsy`.
 */
export function renderLiverAlgoDrawer(container, ctx = {}) {
  const v = ctx.part?.values || {};
  const view = ctx.view || buildLiverAlgoView(v, ctx.drawerState || {});

  const defaultOptionsForField = (f) => {
    if (f?.optionsByField?.field && f.optionsByField.map) {
      const depVal = String(v[f.optionsByField.field] ?? '');
      if (Array.isArray(f.optionsByField.map[depVal])) {
        return f.optionsByField.map[depVal];
      }
    }
    return f?.options || [];
  };

  const defaultLabelForField = (f, opt) => {
    if (f?.optionLabels && Object.prototype.hasOwnProperty.call(f.optionLabels, opt)) {
      return f.optionLabels[opt];
    }
    return String(opt ?? '');
  };

  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    optionsForField: ctx.optionsForField || defaultOptionsForField,
    labelForField: ctx.labelForField || defaultLabelForField,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ctx.onChooseMatrixEntity || ((card) => {
      if (card?.choosePatch && ctx.onApplyPatch) {
        ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
      }
    }),
    onQueueHold: (hold, rawD) => {
      if (ctx.onQueueHold) ctx.onQueueHold(hold, rawD);
      else if (ctx.onQueueHoldAndPrelim) ctx.onQueueHoldAndPrelim(rawD);
    },
  });
}
