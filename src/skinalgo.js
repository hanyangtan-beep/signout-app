/**
 * Inflammatory Skin & Direct Immunofluorescence (DIF) Algorithmic Workstation (`skin_inflammatory`).
 *
 * Pure zero-DOM ES module powering the Layout-B Slide-over Diagnostic Algorithm Drawer
 * (`src/algodrawer.js`) and top summary strip for medical skin punch, shave, and
 * incisional biopsies, immunobullous DIF correlation, and cutaneous GVHD grading.
 *
 * Reuses diagnostic, wording, and Lerner/NIH helpers directly from
 * `generators/skin_inflammatory.js` so drawer guidance and released report output never drift.
 *
 * Clinical grounding (surfaced only in the drawer, never in released report prose):
 *   - Biopsy depth, handling, special stains & DIF: RCPath G075 v3 Tissue Pathways for Dermatopathology (Feb 2024)
 *   - Reaction-pattern funnel: Weedon / Ackerman pattern-based dermatopathology
 *   - Cutaneous GVHD: NIH 2014 Consensus Pathology Working Group (Shulman et al., Biol Blood Marrow Transplant 2015) & Lerner grade (I-IV)
 */

import {
  GVHD,
  NSA,
  PATTERN_LEVEL,
  DIF_DEFINES,
  patternOf,
  dxOf,
  qualifierOf,
  patternPhrase,
  cellSuffix,
  lernerOf,
  nihOf,
  mainLine,
} from '../generators/skin_inflammatory.js';
import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export { resolveAtlasTarget };

export const SKIN_TEMPLATE_ID = 'skin_inflammatory';

export const SKIN_PATTERNS = Object.freeze([
  'Spongiotic',
  'Psoriasiform',
  'Interface (vacuolar)',
  'Interface (lichenoid)',
  'Perivascular',
  'Vasculitis',
  'Vesiculobullous',
  'Granulomatous',
  'Panniculitis',
  'Sclerosing',
  'Folliculitis',
  'Neutrophilic dermatosis',
  'Graft-versus-host disease',
  'No significant abnormality',
]);

/** Mirrors `dx.optionsByField.map` on `schemas/skin_inflammatory.json`. */
export const DX_BY_PATTERN = Object.freeze({
  Spongiotic: Object.freeze([
    'Spongiotic dermatitis',
    'Allergic contact dermatitis',
    'Arthropod bite reaction',
    'Spongiotic drug reaction',
    'Pityriasis rosea',
    'Seborrhoeic dermatitis',
    'Stasis dermatitis',
    'Dermatophytosis',
  ]),
  Psoriasiform: Object.freeze([
    'Psoriasiform dermatitis',
    'Psoriasis',
    'Lichen simplex chronicus',
    'Pityriasis rubra pilaris',
    'Dermatophytosis',
  ]),
  'Interface (vacuolar)': Object.freeze([
    'Interface dermatitis',
    'Erythema multiforme',
    'Fixed drug eruption',
    'Drug eruption',
    'Cutaneous lupus erythematosus',
    'Dermatomyositis',
    'Pityriasis lichenoides',
  ]),
  'Interface (lichenoid)': Object.freeze([
    'Lichenoid dermatitis',
    'Lichen planus',
    'Lichenoid drug eruption',
    'Lichenoid keratosis',
    'Lichen planopilaris',
  ]),
  Perivascular: Object.freeze([
    'Perivascular dermatitis',
    'Arthropod bite reaction',
    'Urticaria',
    'Pigmented purpuric dermatosis',
  ]),
  Vasculitis: Object.freeze([
    'Leukocytoclastic vasculitis',
    'Medium-vessel vasculitis',
    'Occlusive vasculopathy',
    'IgA vasculitis',
    'Urticarial vasculitis',
    'Cutaneous polyarteritis nodosa',
    'Livedoid vasculopathy',
    'Calciphylaxis',
  ]),
  Vesiculobullous: Object.freeze([
    'Blistering dermatosis',
    'Bullous pemphigoid',
    'Pemphigus vulgaris',
    'Pemphigus foliaceus',
    'Dermatitis herpetiformis',
    'Linear IgA disease',
    'Epidermolysis bullosa acquisita',
    'Porphyria cutanea tarda',
  ]),
  Granulomatous: Object.freeze([
    'Granulomatous dermatitis',
    'Granuloma annulare',
    'Sarcoidosis',
    'Necrobiosis lipoidica',
  ]),
  Panniculitis: Object.freeze([
    'Panniculitis',
    'Erythema nodosum',
    'Lipodermatosclerosis',
    'Lupus panniculitis',
  ]),
  Sclerosing: Object.freeze([
    'Dermal sclerosis',
    'Morphoea',
    'Lichen sclerosus',
  ]),
  Folliculitis: Object.freeze([
    'Folliculitis',
    'Pityrosporum folliculitis',
    'Demodex folliculitis',
    'Eosinophilic folliculitis',
  ]),
  'Neutrophilic dermatosis': Object.freeze([
    'Neutrophilic dermatosis',
    'Sweet syndrome',
    'Pyoderma gangrenosum',
  ]),
});

const SKIN_DX_SCHEMA_STUB = Object.freeze({
  fields: Object.freeze([
    Object.freeze({
      id: 'dx',
      optionsByField: Object.freeze({ field: 'pattern', map: DX_BY_PATTERN }),
    }),
  ]),
});

export const PATTERN_TO_MATRIX_GROUP = Object.freeze({
  Spongiotic: 'epidermal',
  Psoriasiform: 'epidermal',
  'Interface (vacuolar)': 'interface_gvhd',
  'Interface (lichenoid)': 'interface_gvhd',
  'Graft-versus-host disease': 'interface_gvhd',
  Vesiculobullous: 'vesiculobullous',
  Vasculitis: 'vascular_neutrophilic',
  Perivascular: 'vascular_neutrophilic',
  'Neutrophilic dermatosis': 'vascular_neutrophilic',
  Granulomatous: 'granuloma_sclerosing',
  Sclerosing: 'granuloma_sclerosing',
  Folliculitis: 'granuloma_sclerosing',
  Panniculitis: 'panniculitis',
  'No significant abnormality': 'epidermal',
});

export const SKIN_MATRIX_GROUPS = Object.freeze([
  Object.freeze({
    id: 'epidermal',
    label: 'Spongiotic & Psoriasiform',
    shortLabel: 'Spongiotic / Psoriasiform',
    title: 'Spongiotic & Psoriasiform Dermatoses \u2014 Eczema, Pityriasis Rosea, Stasis, Tinea, Psoriasis, LSC & PRP',
  }),
  Object.freeze({
    id: 'interface_gvhd',
    label: 'Interface & GVHD',
    shortLabel: 'Interface / GVHD',
    title: 'Vacuolar & Lichenoid Interface Dermatoses and Cutaneous GVHD (NIH 2014 / Lerner)',
  }),
  Object.freeze({
    id: 'vesiculobullous',
    label: 'Vesiculobullous & DIF',
    shortLabel: 'Vesiculobullous / DIF',
    title: 'Immunobullous & Mechanobullous Dermatoses \u2014 Split Level \u00d7 Blister Cell \u00d7 DIF',
  }),
  Object.freeze({
    id: 'vascular_neutrophilic',
    label: 'Vasculitis & Neutrophilic',
    shortLabel: 'Vasculitis / Neutrophilic',
    title: 'Vasculitis, Occlusive Vasculopathy, Perivascular & Sterile Neutrophilic Dermatoses',
  }),
  Object.freeze({
    id: 'granuloma_sclerosing',
    label: 'Granulomatous, Sclerosing & Follicular',
    shortLabel: 'Granuloma / Sclerosis / Follicle',
    title: 'Granulomatous, Sclerosing & Infective / Eosinophilic Follicular Dermatoses',
  }),
  Object.freeze({
    id: 'panniculitis',
    label: 'Panniculitis',
    shortLabel: 'Panniculitis',
    title: 'Subcutaneous Panniculitis \u2014 Septal vs Lobular Compartment \u00d7 Vasculitis',
  }),
]);

export const SRC = Object.freeze({
  rcpath: {
    label: 'RCPath G075 v3 Dermatopathology (2024)',
    url: 'https://www.rcpath.org/resourceLibrary/g075-tissue-pathways-for-dermatopathology.html',
  },
  nihGvhd: {
    label: 'NIH 2014 GVHD Pathology Consensus (Shulman 2015)',
    url: 'https://pubmed.ncbi.nlm.nih.gov/25639770/',
  },
});

const GVHD_APOPTOSIS_FEATURES = Object.freeze([
  'Apoptotic keratinocytes in the basal layer',
  'Apoptotic keratinocytes in the lower spinous layer',
  'Apoptotic cells in the follicular epithelium',
  'Apoptotic cells in the acrosyringium',
]);

const ILLUSTRATED_DIF_PATTERNS = new Set([
  'Linear IgG and C3 along the basement membrane zone',
  'Linear IgA along the basement membrane zone',
  'Intercellular IgG and C3 in the epidermis',
  'Granular IgA in the dermal papillae',
  'Perivascular IgA and C3 in superficial dermal vessels',
  'Granular IgG, IgM and C3 along the basement membrane zone',
]);

const SHORT_PATTERN_PILL_LABELS = Object.freeze({
  Spongiotic: 'Spongiotic',
  Psoriasiform: 'Psoriasiform',
  'Interface (vacuolar)': 'Vacuolar interface',
  'Interface (lichenoid)': 'Lichenoid interface',
  Perivascular: 'Perivascular',
  Vasculitis: 'Vasculitis',
  Vesiculobullous: 'Vesiculobullous',
  Granulomatous: 'Granulomatous',
  Panniculitis: 'Panniculitis',
  Sclerosing: 'Sclerosing',
  Folliculitis: 'Folliculitis',
  'Neutrophilic dermatosis': 'Neutrophilic',
  'Graft-versus-host disease': 'GVHD',
  'No significant abnormality': 'Normal / NSA',
});

const arr = (x) => (Array.isArray(x) ? x : []);
const has = (list, item) => Array.isArray(list) && list.includes(item);
const str = (x) => String(x ?? '').trim();

function ensureItems(list, items) {
  const base = arr(list);
  const add = (Array.isArray(items) ? items : [items]).filter(Boolean);
  return [...base, ...add.filter((x) => !base.includes(x))];
}

export function skinAlgoSupported(schemaOrId) {
  const id = typeof schemaOrId === 'string' ? schemaOrId : schemaOrId?.id;
  return id === SKIN_TEMPLATE_ID;
}

/**
 * Build an immutable `{ [fieldId]: nextArray }` toggle patch for multiselect schema fields.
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
 * Build an atomic pattern-switch patch that switches `pattern` and resets `dx` to
 * that pattern's pattern-level default from `DX_BY_PATTERN` so stale cross-pattern
 * diagnoses never linger.
 */
export function buildPatternSwitchPatch(values = {}, nextPattern, extra = {}) {
  const v = values || {};
  const defaultDx = DX_BY_PATTERN[nextPattern]?.[0] || 'Spongiotic dermatitis';
  const patch = {
    pattern: nextPattern,
    dx: defaultDx,
    ...extra,
  };
  if (
    nextPattern === 'Perivascular'
    && ['Band-like', 'Interstitial', 'Diffuse'].includes(v.infiltrate)
    && !Object.prototype.hasOwnProperty.call(extra, 'infiltrate')
  ) {
    patch.infiltrate = 'Superficial perivascular';
  }
  return patch;
}

/**
 * Evaluate biopsy procedure, histological depth, and companion DIF specimen adequacy.
 */
function deriveSamplingAdequacy(v, pattern, dx) {
  const procedure = v.procedure || 'Punch biopsy';
  const depth = v.depth || 'Subcutis';
  const difReceived = v.difReceived || 'None';
  const hasDifSpecimen = difReceived !== 'None';

  const deepVesselSelected = pattern === 'Vasculitis' && (
    ['Medium-vessel vasculitis', 'Cutaneous polyarteritis nodosa', 'Calciphylaxis'].includes(dx)
    || ['Medium-sized vessels at the dermal-subcutaneous junction', 'Small vessels in the subcutis'].includes(v.vessels)
  );

  const missingSubcutisForPanniculitis = pattern === 'Panniculitis' && depth !== 'Subcutis';
  const missingSubcutisForDeepVessels = deepVesselSelected && depth !== 'Subcutis';
  const superficialShaveLimit = (procedure === 'Shave biopsy' || depth === 'Superficial dermis') && (
    ['Panniculitis', 'Vasculitis', 'Sclerosing', 'Granulomatous', 'Folliculitis'].includes(pattern)
    || ['Cutaneous lupus erythematosus', 'Arthropod bite reaction', 'Fixed drug eruption'].includes(dx)
  );

  const warnings = [];
  if (missingSubcutisForPanniculitis) {
    warnings.push(`Sections stop at the ${depth.toLowerCase()} without subcutis \u2014 subcutaneous adipose tissue is required to classify panniculitis.`);
  }
  if (missingSubcutisForDeepVessels) {
    warnings.push(`Sections stop at the ${depth.toLowerCase()} \u2014 subcutis is required to evaluate medium-calibre junctional arteries or subcutaneous calciphylaxis.`);
  }
  if (!missingSubcutisForPanniculitis && !missingSubcutisForDeepVessels && superficialShaveLimit) {
    warnings.push(`${procedure} reaching only ${depth.toLowerCase()} limits evaluation of deep reticular dermal, periadnexal, or subcutaneous architecture.`);
  }

  const difLabel = hasDifSpecimen
    ? `Companion DIF biopsy (${difReceived.toLowerCase()})`
    : ((pattern === 'Vesiculobullous' || dx === 'IgA vasculitis')
      ? 'No companion DIF specimen recorded'
      : 'Single formalin specimen');

  return {
    procedure,
    depth,
    difReceived,
    hasDifSpecimen,
    missingSubcutisForPanniculitis,
    missingSubcutisForDeepVessels,
    superficialShaveLimit,
    hasDepthConflict: missingSubcutisForPanniculitis || missingSubcutisForDeepVessels,
    warnings,
    difLabel,
  };
}

/**
 * Compute pattern- and entity-tailored pending stains using canonical `COMMON_SPECIAL_STAINS`
 * (`src/holdstains.js`) and QMH `HOSPITAL_IHC_INVENTORY` (`src/ihcinventory.js`) display names,
 * plus `extraReasons` for Direct Immunofluorescence when clinically indicated and unrecorded.
 */
export function deriveRecommendedStains(values = {}, schema = null) {
  const v = values || {};
  const effSchema = schema || SKIN_DX_SCHEMA_STUB;
  const pattern = patternOf(v);
  const dx = dxOf(v, effSchema);
  const orgs = arr(v.organisms);
  const otherText = `${v.otherStains || ''} ${v.additionalNotes || ''}`;
  const contextText = `${v.differential || ''} ${otherText}`;

  const pasdDone = Boolean(v.pasd && v.pasd !== 'Not performed') || /\bpas-?d\b/i.test(otherText);
  const mucinDone = Boolean(v.mucin && v.mucin !== 'Not performed') || /\balcian\b/i.test(otherText);
  const gramDone = orgs.includes('Gram') || /\bgram\b/i.test(otherText);
  const znDone = orgs.includes('Ziehl-Neelsen') || /\b(?:zn|ziehl)\b/i.test(otherText);
  const fiteDone = orgs.includes('Fite') || /\b(?:fite|modified\s+zn)\b/i.test(otherText);
  const gmsDone = orgs.includes('Grocott') || /\b(?:grocott|gms)\b/i.test(otherText);
  const vonKossaDone = /\bvon\s*kossa\b/i.test(otherText);
  const perlsDone = /\bperls\b/i.test(otherText);
  const congoDone = /\bcongo\s*red\b/i.test(otherText);

  const special = [];
  const ihc = [];
  const addSp = (name) => { if (!special.includes(name)) special.push(name); };
  const addIhc = (name) => { if (!ihc.includes(name)) ihc.push(name); };

  // 1. PAS-D fungal / basement-membrane screen
  if (
    !pasdDone
    && (
      ['Spongiotic', 'Psoriasiform', 'Folliculitis', 'Neutrophilic dermatosis', NSA].includes(pattern)
      || ['Dermatophytosis', 'Cutaneous lupus erythematosus', 'Porphyria cutanea tarda'].includes(dx)
      || (pattern === 'Granulomatous' && ['Sarcoidal', 'Tuberculoid', 'Suppurative'].includes(v.granulomaType || 'Sarcoidal'))
    )
  ) {
    addSp('PAS-D');
  }

  // 2. Alcian blue dermal mucin screen
  if (
    !mucinDone
    && (
      ['Cutaneous lupus erythematosus', 'Dermatomyositis', 'Granuloma annulare'].includes(dx)
      || has(v.featVacuolar, 'Increased dermal mucin')
      || has(v.featPerivascular, 'Increased dermal mucin')
      || has(v.featGranulomatous, 'Increased central mucin')
      || (pattern === 'Granulomatous' && v.granulomaType === 'Interstitial')
    )
  ) {
    addSp('Alcian blue');
  }

  // 3. Organism battery (Gram, ZN, Modified ZN, GMS)
  if (pattern === 'Granulomatous') {
    const gt = v.granulomaType || 'Sarcoidal';
    if (['Sarcoidal', 'Tuberculoid', 'Suppurative'].includes(gt)) {
      if (!znDone) addSp('ZN');
      if (['Tuberculoid', 'Suppurative'].includes(gt) && !fiteDone) addSp('Modified ZN');
      if (!gmsDone) addSp('GMS');
      if (gt === 'Suppurative' && !gramDone) addSp('Gram');
    }
  } else if (pattern === 'Neutrophilic dermatosis') {
    if (!gramDone) addSp('Gram');
    if (!gmsDone) addSp('GMS');
    if (!znDone) addSp('ZN');
  } else if (pattern === 'Folliculitis') {
    if (dx === 'Folliculitis' && has(v.featFollicular, 'Neutrophils in the follicle') && !gramDone) {
      addSp('Gram');
    }
  } else if (pattern === 'Panniculitis') {
    if (has(v.featPanniculitis, 'Vasculitis') || (v.compartment === 'Lobular' && dx === 'Panniculitis')) {
      if (!znDone) addSp('ZN');
      if (!gmsDone) addSp('GMS');
      if (!pasdDone) addSp('PAS-D');
    }
  }

  // 4. Calcium, haemosiderin & amyloid special stains
  if (
    !vonKossaDone
    && (
      dx === 'Calciphylaxis'
      || has(v.featVasculitis, 'Mural calcification')
      || has(v.featPanniculitis, 'Calcification')
    )
  ) {
    addSp('Von Kossa');
  }
  if (
    !perlsDone
    && (
      dx === 'Pigmented purpuric dermatosis'
      || dx === 'Stasis dermatitis'
      || has(v.featPerivascular, 'Haemosiderin-laden macrophages')
      || has(v.featSpongiotic, 'Haemosiderin-laden macrophages')
    )
  ) {
    addSp('Perls Prussian blue');
  }
  if (!congoDone && (pattern === NSA || /\bamyloid\b/i.test(contextText))) {
    addSp('Congo red');
  }

  // 5. Clinically indicated QMH in-house IHC
  if (
    ((pattern === 'Vesiculobullous' && v.blisterLevel === 'Intraepidermal') || /\b(?:hsv|herpes)\b/i.test(contextText))
    && !/\bhsv\b/i.test(otherText)
  ) {
    addIhc('HSV');
  }
  if (/\bcmv\b/i.test(contextText) && !/\bcmv\b/i.test(otherText)) {
    addIhc('CMV');
  }
  if (dx === 'Lupus panniculitis' && !/\bcd3\b/i.test(otherText)) {
    addIhc('CD3');
    addIhc('CD20');
  }
  if (
    (dx === 'Pityriasis lichenoides' || /\b(?:cd30|lymphomatoid|lyp)\b/i.test(contextText))
    && !/\bcd30\b/i.test(otherText)
  ) {
    addIhc('CD3');
    addIhc('CD30');
  }
  if (/\bigg4\b/i.test(contextText) && !/\bigg4\b/i.test(otherText)) {
    addIhc('IgG4');
    addIhc('IgG');
  }
  if (/\blangerhans\b/i.test(contextText) && !/\bcd1a\b/i.test(otherText)) {
    addIhc('CD1a');
  }

  // 6. Direct immunofluorescence hold reason
  const difStatus = v.dif || 'Not performed';
  const needsDifHold = (
    pattern === 'Vesiculobullous'
    || dx === 'IgA vasculitis'
    || dx === 'Cutaneous lupus erythematosus'
  ) && difStatus === 'Not performed';
  const extraReasons = needsDifHold ? ['Direct immunofluorescence'] : [];

  return {
    pasdDone,
    mucinDone,
    recordedOrganisms: orgs,
    recommendedSpecial: special,
    recommendedIhc: ihc,
    extraReasons,
  };
}

/**
 * Build live Discriminator Matrix cards for one of the 6 `SKIN_MATRIX_GROUPS`
 * (`epidermal`, `interface_gvhd`, `vesiculobullous`, `vascular_neutrophilic`,
 * `granuloma_sclerosing`, `panniculitis`), or across all groups when `groupId === 'all'`.
 */
export function buildSkinMatrixCards(groupId = 'epidermal', values = {}, schema = null) {
  const v = values || {};
  const effSchema = schema || SKIN_DX_SCHEMA_STUB;
  const pat = patternOf(v);
  const dx = dxOf(v, effSchema);
  const gvhdHasApoptosis = GVHD_APOPTOSIS_FEATURES.some((x) => has(v.gvhdFeatures, x));

  const allCards = [
    // ==================== 1. EPIDERMAL: SPONGIOTIC & PSORIASIFORM (7 cards) ====================
    {
      id: 'epi_acd',
      group: 'epidermal',
      entity: 'Allergic contact dermatitis',
      gradeLabel: 'Spongiotic pattern \u00b7 Lower-epidermal vesicles & eosinophilic spongiosis',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Spongiotic' },
      isSelected: pat === 'Spongiotic' && dx === 'Allergic contact dermatitis',
      choosePatch: buildPatternSwitchPatch(v, 'Spongiotic', {
        dx: 'Allergic contact dermatitis',
      }),
      criteria: [
        {
          label: 'Spongiosis or intraepidermal spongiotic vesicles',
          state: pat === 'Spongiotic' && (has(v.featSpongiotic, 'Spongiotic vesicles') || ['Moderate', 'Marked'].includes(v.spongiosis || 'Moderate'))
            ? 1
            : 0,
        },
        {
          label: 'Eosinophilic spongiosis or dermal eosinophils',
          state: has(v.featSpongiotic, 'Eosinophilic spongiosis') || has(v.cells, 'Eosinophils') ? 1 : 0,
        },
        {
          label: 'PAS-D negative for dermatophyte hyphae',
          state: v.pasd === 'Negative' ? 1 : (v.pasd === 'Positive' ? -1 : 0),
        },
      ],
    },
    {
      id: 'epi_pr',
      group: 'epidermal',
      entity: 'Pityriasis rosea',
      gradeLabel: 'Spongiotic pattern \u00b7 Angled mounds of parakeratosis & extravasated erythrocytes',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Spongiotic' },
      isSelected: pat === 'Spongiotic' && dx === 'Pityriasis rosea',
      choosePatch: buildPatternSwitchPatch(v, 'Spongiotic', {
        dx: 'Pityriasis rosea',
      }),
      criteria: [
        {
          label: 'Discrete mounds of parakeratosis',
          state: has(v.featSpongiotic, 'Mounds of parakeratosis') ? 1 : 0,
        },
        {
          label: 'Papillary dermal oedema & extravasated red cells',
          state: has(v.featSpongiotic, 'Extravasated red cells') || has(v.featSpongiotic, 'Papillary dermal oedema') ? 1 : 0,
        },
        {
          label: 'No plasma cells (syphilis clue) or fungal hyphae',
          state: has(v.cells, 'Plasma cells') || v.pasd === 'Positive'
            ? -1
            : (v.pasd === 'Negative' ? 1 : 0),
        },
      ],
    },
    {
      id: 'epi_stasis',
      group: 'epidermal',
      entity: 'Stasis dermatitis',
      gradeLabel: 'Spongiotic pattern \u00b7 Thick-walled papillary vessels, haemosiderin & fibrosis',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Spongiotic' },
      isSelected: pat === 'Spongiotic' && dx === 'Stasis dermatitis',
      choosePatch: buildPatternSwitchPatch(v, 'Spongiotic', {
        dx: 'Stasis dermatitis',
      }),
      criteria: [
        {
          label: 'Proliferation of small thick-walled papillary vessels',
          state: has(v.featSpongiotic, 'Proliferation of small thick-walled vessels') ? 1 : 0,
        },
        {
          label: 'Haemosiderin-laden macrophages & extravasated red cells',
          state: has(v.featSpongiotic, 'Haemosiderin-laden macrophages') || has(v.featSpongiotic, 'Extravasated red cells') ? 1 : 0,
        },
        {
          label: 'Dermal fibrosis',
          state: has(v.featSpongiotic, 'Dermal fibrosis') ? 1 : 0,
        },
      ],
    },
    {
      id: 'epi_tinea',
      group: 'epidermal',
      entity: 'Dermatophytosis',
      gradeLabel: 'Spongiotic / Psoriasiform mimic \u00b7 Stratum corneum fungal hyphae on PAS-D',
      atlasTarget: { fieldId: 'pattern', groupHeading: pat === 'Psoriasiform' ? 'Psoriasiform' : 'Spongiotic' },
      isSelected: (pat === 'Spongiotic' || pat === 'Psoriasiform') && dx === 'Dermatophytosis',
      choosePatch: buildPatternSwitchPatch(v, pat === 'Psoriasiform' ? 'Psoriasiform' : 'Spongiotic', {
        dx: 'Dermatophytosis',
        pasd: 'Positive',
      }),
      criteria: [
        {
          label: 'PAS-D positive fungal hyphae in stratum corneum',
          state: v.pasd === 'Positive' && pat !== 'Folliculitis' ? 1 : (v.pasd === 'Negative' ? -1 : 0),
        },
        {
          label: 'Spongiotic or psoriasiform epidermal hyperplasia',
          state: pat === 'Spongiotic' || pat === 'Psoriasiform' ? 1 : 0,
        },
        {
          label: 'Parakeratosis or intracorneal neutrophils ("sandwich" clue)',
          state: has(v.featSpongiotic, 'Parakeratosis')
            || has(v.featPsoriasiform, 'Neutrophils in the parakeratotic scale')
            || has(v.cells, 'Neutrophils')
            ? 1
            : 0,
        },
      ],
    },
    {
      id: 'epi_psoriasis',
      group: 'epidermal',
      entity: 'Psoriasis',
      gradeLabel: 'Regular psoriasiform hyperplasia \u00b7 Munro/Kogoj neutrophils, hypogranulosis & suprapapillary thinning',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Psoriasiform' },
      isSelected: pat === 'Psoriasiform' && dx === 'Psoriasis',
      choosePatch: buildPatternSwitchPatch(v, 'Psoriasiform', {
        dx: 'Psoriasis',
        acanthosis: 'Regular',
      }),
      criteria: [
        {
          label: 'Regular acanthosis with suprapapillary thinning',
          state: pat === 'Psoriasiform' && (v.acanthosis || 'Regular') === 'Regular' && has(v.featPsoriasiform, 'Suprapapillary thinning')
            ? 1
            : (pat === 'Psoriasiform' && v.acanthosis === 'Irregular' ? -1 : 0),
        },
        {
          label: 'Confluent parakeratosis with neutrophils & loss of granular layer',
          state: has(v.featPsoriasiform, 'Confluent parakeratosis')
            || has(v.featPsoriasiform, 'Neutrophils in the parakeratotic scale')
            || has(v.featPsoriasiform, 'Loss of the granular layer')
            ? 1
            : (has(v.featPsoriasiform, 'Hypergranulosis') && !has(v.featPsoriasiform, 'Loss of the granular layer') ? -1 : 0),
        },
        {
          label: 'Dilated tortuous papillary capillaries without dermal eosinophils',
          state: has(v.cells, 'Eosinophils')
            ? -1
            : (has(v.featPsoriasiform, 'Dilated tortuous papillary capillaries') ? 1 : 0),
        },
        {
          label: 'PAS-D negative for tinea',
          state: v.pasd === 'Negative' ? 1 : (v.pasd === 'Positive' ? -1 : 0),
        },
      ],
    },
    {
      id: 'epi_lsc',
      group: 'epidermal',
      entity: 'Lichen simplex chronicus',
      gradeLabel: 'Irregular psoriasiform hyperplasia \u00b7 Compact orthokeratosis, hypergranulosis & vertical papillary collagen',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Psoriasiform' },
      isSelected: pat === 'Psoriasiform' && dx === 'Lichen simplex chronicus',
      choosePatch: buildPatternSwitchPatch(v, 'Psoriasiform', {
        dx: 'Lichen simplex chronicus',
        acanthosis: 'Irregular',
      }),
      criteria: [
        {
          label: 'Irregular psoriasiform hyperplasia',
          state: pat === 'Psoriasiform' && v.acanthosis === 'Irregular'
            ? 1
            : (pat === 'Psoriasiform' && v.acanthosis === 'Regular' && has(v.featPsoriasiform, 'Suprapapillary thinning') ? -1 : 0),
        },
        {
          label: 'Compact orthokeratosis & hypergranulosis',
          state: has(v.featPsoriasiform, 'Compact orthokeratosis') || has(v.featPsoriasiform, 'Hypergranulosis')
            ? 1
            : (has(v.featPsoriasiform, 'Loss of the granular layer') ? -1 : 0),
        },
        {
          label: 'Vertically orientated papillary dermal collagen',
          state: has(v.featPsoriasiform, 'Vertically orientated papillary dermal collagen') ? 1 : 0,
        },
      ],
    },
    {
      id: 'epi_prp',
      group: 'epidermal',
      entity: 'Pityriasis rubra pilaris',
      gradeLabel: 'Psoriasiform pattern \u00b7 Checkerboard alternating ortho- and parakeratosis',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Psoriasiform' },
      isSelected: pat === 'Psoriasiform' && dx === 'Pityriasis rubra pilaris',
      choosePatch: buildPatternSwitchPatch(v, 'Psoriasiform', {
        dx: 'Pityriasis rubra pilaris',
      }),
      criteria: [
        {
          label: 'Alternating orthokeratosis and parakeratosis (checkerboard)',
          state: has(v.featPsoriasiform, 'Alternating orthokeratosis and parakeratosis') ? 1 : 0,
        },
        {
          label: 'Preserved or thickened granular layer',
          state: has(v.featPsoriasiform, 'Hypergranulosis')
            ? 1
            : (has(v.featPsoriasiform, 'Loss of the granular layer') ? -1 : 0),
        },
        {
          label: 'No intracorneal Munro or Kogoj pustules',
          state: has(v.featPsoriasiform, 'Neutrophils in the parakeratotic scale') || has(v.featPsoriasiform, 'Spongiform pustules')
            ? -1
            : (pat === 'Psoriasiform' ? 1 : 0),
        },
      ],
    },

    // ==================== 2. INTERFACE & GVHD (8 cards) ====================
    {
      id: 'int_em',
      group: 'interface_gvhd',
      entity: 'Erythema multiforme',
      gradeLabel: 'Vacuolar interface \u00b7 Pan-epidermal keratinocyte apoptosis / confluent necrosis',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Interface (vacuolar)' },
      isSelected: pat === 'Interface (vacuolar)' && dx === 'Erythema multiforme',
      choosePatch: buildPatternSwitchPatch(v, 'Interface (vacuolar)', {
        dx: 'Erythema multiforme',
      }),
      criteria: [
        {
          label: 'Apoptotic keratinocytes at all levels or confluent epidermal necrosis',
          state: has(v.featVacuolar, 'Apoptotic keratinocytes at all levels') || has(v.featVacuolar, 'Confluent epidermal necrosis')
            ? 1
            : 0,
        },
        {
          label: 'Basal vacuolar change & lymphocytic exocytosis',
          state: pat === 'Interface (vacuolar)' && (has(v.featVacuolar, 'Basal vacuolar change') || has(v.featVacuolar, 'Exocytosis of lymphocytes'))
            ? 1
            : 0,
        },
        {
          label: 'Absence of follicular plugging, thickened BMZ or mucin',
          state: has(v.featVacuolar, 'Follicular plugging')
            || has(v.featVacuolar, 'Thickened basement membrane')
            || has(v.featVacuolar, 'Increased dermal mucin')
            ? -1
            : (pat === 'Interface (vacuolar)' ? 1 : 0),
        },
      ],
    },
    {
      id: 'int_lupus',
      group: 'interface_gvhd',
      entity: 'Cutaneous lupus erythematosus',
      gradeLabel: 'Vacuolar interface \u00b7 Follicular plugging, thickened BMZ, mucin & superficial/deep periadnexal lymphocytes',
      atlasTarget: { fieldId: 'difPattern', groupHeading: 'Granular IgG, IgM and C3 along the basement membrane zone' },
      isSelected: pat === 'Interface (vacuolar)' && dx === 'Cutaneous lupus erythematosus',
      choosePatch: buildPatternSwitchPatch(v, 'Interface (vacuolar)', {
        dx: 'Cutaneous lupus erythematosus',
        infiltrate: 'Superficial and deep perivascular and periadnexal',
      }),
      criteria: [
        {
          label: 'Superficial & deep perivascular / periadnexal lymphocytic infiltrate',
          state: ['Superficial and deep perivascular', 'Superficial and deep perivascular and periadnexal'].includes(v.infiltrate)
            && !has(v.cells, 'Eosinophils')
            ? 1
            : (has(v.cells, 'Eosinophils') ? -1 : 0),
        },
        {
          label: 'Follicular plugging, epidermal atrophy or thickened BMZ',
          state: has(v.featVacuolar, 'Follicular plugging')
            || has(v.featVacuolar, 'Thickened basement membrane')
            || has(v.featVacuolar, 'Epidermal atrophy')
            ? 1
            : 0,
        },
        {
          label: 'Increased dermal mucin or granular lupus-band DIF',
          state: has(v.featVacuolar, 'Increased dermal mucin')
            || v.mucin === 'Increased dermal mucin'
            || (v.dif === 'Positive' && v.difPattern === 'Granular IgG, IgM and C3 along the basement membrane zone')
            ? 1
            : (v.mucin === 'No increase in dermal mucin' ? -1 : 0),
        },
      ],
    },
    {
      id: 'int_dm',
      group: 'interface_gvhd',
      entity: 'Dermatomyositis',
      gradeLabel: 'Cell-poor vacuolar interface \u00b7 Epidermal atrophy & abundant interstitial mucin',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Interface (vacuolar)' },
      isSelected: pat === 'Interface (vacuolar)' && dx === 'Dermatomyositis',
      choosePatch: buildPatternSwitchPatch(v, 'Interface (vacuolar)', {
        dx: 'Dermatomyositis',
        infiltrate: 'Superficial perivascular',
        density: 'Sparse',
      }),
      criteria: [
        {
          label: 'Sparse / mild superficial vacuolar interface dermatitis',
          state: pat === 'Interface (vacuolar)' && ['Sparse', 'Mild'].includes(v.density || 'Mild')
            ? 1
            : (v.density === 'Dense' ? -1 : 0),
        },
        {
          label: 'Epidermal atrophy or thickened basement membrane',
          state: has(v.featVacuolar, 'Epidermal atrophy') || has(v.featVacuolar, 'Thickened basement membrane') ? 1 : 0,
        },
        {
          label: 'Increased dermal mucin (H&E or Alcian blue)',
          state: has(v.featVacuolar, 'Increased dermal mucin') || v.mucin === 'Increased dermal mucin'
            ? 1
            : (v.mucin === 'No increase in dermal mucin' ? -1 : 0),
        },
      ],
    },
    {
      id: 'int_fde',
      group: 'interface_gvhd',
      entity: 'Fixed drug eruption',
      gradeLabel: 'Vacuolar interface \u00b7 Apoptotic keratinocytes, dermal eosinophils & coarse melanophages',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Interface (vacuolar)' },
      isSelected: pat === 'Interface (vacuolar)' && dx === 'Fixed drug eruption',
      choosePatch: buildPatternSwitchPatch(v, 'Interface (vacuolar)', {
        dx: 'Fixed drug eruption',
        infiltrate: 'Superficial and deep perivascular',
      }),
      criteria: [
        {
          label: 'Vacuolar interface injury with apoptotic keratinocytes',
          state: pat === 'Interface (vacuolar)' && (
            has(v.featVacuolar, 'Apoptotic keratinocytes')
            || has(v.featVacuolar, 'Apoptotic keratinocytes at all levels')
            || has(v.featVacuolar, 'Confluent epidermal necrosis')
          )
            ? 1
            : 0,
        },
        {
          label: 'Prominent pigment incontinence',
          state: has(v.featVacuolar, 'Pigment incontinence') ? 1 : 0,
        },
        {
          label: 'Dermal eosinophils',
          state: has(v.cells, 'Eosinophils') ? 1 : 0,
        },
      ],
    },
    {
      id: 'int_lp',
      group: 'interface_gvhd',
      entity: 'Lichen planus',
      gradeLabel: 'Lichenoid interface \u00b7 Band-like lymphocytes, wedge hypergranulosis, saw-tooth rete & Civatte bodies',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Interface (lichenoid)' },
      isSelected: pat === 'Interface (lichenoid)' && dx === 'Lichen planus',
      choosePatch: buildPatternSwitchPatch(v, 'Interface (lichenoid)', {
        dx: 'Lichen planus',
        infiltrate: 'Band-like',
        density: 'Dense',
      }),
      criteria: [
        {
          label: 'Band-like lymphocytic infiltrate with Civatte bodies',
          state: pat === 'Interface (lichenoid)' && (v.infiltrate === 'Band-like' || has(v.featLichenoid, 'Civatte bodies'))
            ? 1
            : 0,
        },
        {
          label: 'Compact orthokeratosis, wedge hypergranulosis & saw-tooth rete',
          state: has(v.featLichenoid, 'Wedge-shaped hypergranulosis')
            || has(v.featLichenoid, 'Saw-tooth rete ridges')
            || has(v.featLichenoid, 'Compact orthokeratosis')
            ? 1
            : 0,
        },
        {
          label: 'Absence of focal parakeratosis & dermal eosinophils',
          state: has(v.featLichenoid, 'Focal parakeratosis') || has(v.cells, 'Eosinophils')
            ? -1
            : (pat === 'Interface (lichenoid)' ? 1 : 0),
        },
      ],
    },
    {
      id: 'int_lde',
      group: 'interface_gvhd',
      entity: 'Lichenoid drug eruption',
      gradeLabel: 'Lichenoid interface \u00b7 Focal parakeratosis, eosinophils & deeper perivascular extension',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Interface (lichenoid)' },
      isSelected: pat === 'Interface (lichenoid)' && dx === 'Lichenoid drug eruption',
      choosePatch: buildPatternSwitchPatch(v, 'Interface (lichenoid)', {
        dx: 'Lichenoid drug eruption',
        infiltrate: 'Band-like',
      }),
      criteria: [
        {
          label: 'Lichenoid junctional infiltrate with Civatte bodies',
          state: pat === 'Interface (lichenoid)' && (
            v.infiltrate === 'Band-like'
            || has(v.featLichenoid, 'Civatte bodies')
            || has(v.featLichenoid, 'Basal vacuolar change')
          )
            ? 1
            : 0,
        },
        {
          label: 'Focal parakeratosis',
          state: has(v.featLichenoid, 'Focal parakeratosis') ? 1 : 0,
        },
        {
          label: 'Dermal eosinophils or deep perivascular extension',
          state: has(v.cells, 'Eosinophils')
            || ['Superficial and deep perivascular', 'Superficial and deep perivascular and periadnexal'].includes(v.infiltrate)
            ? 1
            : 0,
        },
      ],
    },
    {
      id: 'int_agvhd',
      group: 'interface_gvhd',
      entity: 'Acute graft-versus-host disease',
      gradeLabel: 'NIH 2014 (Likely / Possible / Not GVHD) \u00b7 Lerner grade I\u2013IV epidermal & adnexal apoptosis',
      atlasTarget: { fieldId: 'lerner', groupHeading: 'II' },
      isSelected: pat === GVHD && ['Acute', 'Acute and chronic'].includes(v.gvhdPhase || 'Acute') && nihOf(v) !== 'Not GVHD',
      choosePatch: buildPatternSwitchPatch(v, GVHD, {
        nih: 'Likely GVHD',
        gvhdPhase: 'Acute',
        lerner: 'Auto',
      }),
      criteria: [
        {
          label: 'Basal/spinous, follicular or acrosyringeal apoptosis (NIH minimal criterion)',
          state: gvhdHasApoptosis ? 1 : (pat === GVHD && nihOf(v) === 'Likely GVHD' ? -1 : 0),
        },
        {
          label: 'Basal vacuolar change or lymphocyte satellitosis',
          state: has(v.gvhdFeatures, 'Basal vacuolar change') || has(v.gvhdFeatures, 'Lymphocyte satellitosis') ? 1 : 0,
        },
        {
          label: 'Sparse lymphocytic infiltrate in transplant setting',
          state: pat === GVHD && ['Sparse', 'Mild'].includes(v.density || 'Sparse') ? 1 : 0,
        },
      ],
    },
    {
      id: 'int_cgvhd',
      group: 'interface_gvhd',
      entity: 'Chronic graft-versus-host disease',
      gradeLabel: 'NIH 2014 \u00b7 Lichen planus-like, morphoea-like or lichen sclerosus-like chronic patterns',
      atlasTarget: { fieldId: 'nih', groupHeading: 'Categories' },
      isSelected: pat === GVHD
        && ['Chronic, lichen planus-like', 'Chronic, morphoea-like', 'Chronic, lichen sclerosus-like'].includes(v.gvhdPhase)
        && nihOf(v) !== 'Not GVHD',
      choosePatch: buildPatternSwitchPatch(v, GVHD, {
        nih: 'Likely GVHD',
        gvhdPhase: 'Chronic, lichen planus-like',
      }),
      criteria: [
        {
          label: 'LP-like epidermal change or dermal sclerosis / papillary homogenisation',
          state: has(v.gvhdFeatures, 'Lichen planus-like changes')
            || has(v.gvhdFeatures, 'Sclerosis of the reticular dermis')
            || has(v.gvhdFeatures, 'Homogenised papillary dermis')
            ? 1
            : 0,
        },
        {
          label: 'Perieccrine inflammation or junctional apoptosis',
          state: has(v.gvhdFeatures, 'Perieccrine inflammation') || gvhdHasApoptosis ? 1 : 0,
        },
        {
          label: 'Chronic GVHD phase selected (not Lerner-graded)',
          state: pat === GVHD && String(v.gvhdPhase || '').startsWith('Chronic') ? 1 : 0,
        },
      ],
    },

    // ==================== 3. VESICULOBULLOUS & DIF (7 cards) ====================
    {
      id: 'vb_bp',
      group: 'vesiculobullous',
      entity: 'Bullous pemphigoid',
      gradeLabel: 'Subepidermal eosinophil-rich blister \u00b7 DIF: Linear IgG & C3 along BMZ (n-serrated)',
      atlasTarget: { fieldId: 'blisterLevel', groupHeading: 'Subepidermal' },
      isSelected: pat === 'Vesiculobullous' && dx === 'Bullous pemphigoid',
      choosePatch: buildPatternSwitchPatch(v, 'Vesiculobullous', {
        dx: 'Bullous pemphigoid',
        blisterLevel: 'Subepidermal',
        blisterContent: 'Eosinophils',
      }),
      criteria: [
        {
          label: 'Subepidermal split level',
          state: pat === 'Vesiculobullous' && (v.blisterLevel || 'Subepidermal') === 'Subepidermal'
            ? 1
            : (pat === 'Vesiculobullous' && v.blisterLevel && v.blisterLevel !== 'Subepidermal' ? -1 : 0),
        },
        {
          label: 'Eosinophils in blister cavity or adjacent eosinophilic spongiosis',
          state: (pat === 'Vesiculobullous' && ['Eosinophils', 'Eosinophils and neutrophils'].includes(v.blisterContent || 'Eosinophils'))
            || has(v.featBullous, 'Eosinophilic spongiosis')
            ? 1
            : (pat === 'Vesiculobullous' && v.blisterContent === 'Few inflammatory cells' ? -1 : 0),
        },
        {
          label: 'Confirmatory DIF: Linear IgG and C3 along BMZ',
          state: v.dif === 'Positive' && v.difPattern === DIF_DEFINES['Bullous pemphigoid']
            ? 1
            : (v.dif === 'Negative' || (v.dif === 'Positive' && v.difPattern && v.difPattern !== DIF_DEFINES['Bullous pemphigoid']) ? -1 : 0),
        },
      ],
    },
    {
      id: 'vb_pv',
      group: 'vesiculobullous',
      entity: 'Pemphigus vulgaris',
      gradeLabel: 'Suprabasal acantholytic blister + tombstoning \u00b7 DIF: Intercellular IgG & C3',
      atlasTarget: { fieldId: 'blisterLevel', groupHeading: 'Suprabasal' },
      isSelected: pat === 'Vesiculobullous' && dx === 'Pemphigus vulgaris',
      choosePatch: buildPatternSwitchPatch(v, 'Vesiculobullous', {
        dx: 'Pemphigus vulgaris',
        blisterLevel: 'Suprabasal',
        blisterContent: 'Few inflammatory cells',
      }),
      criteria: [
        {
          label: 'Suprabasal intraepidermal split',
          state: pat === 'Vesiculobullous' && v.blisterLevel === 'Suprabasal'
            ? 1
            : (pat === 'Vesiculobullous' && ['Subepidermal', 'Subcorneal'].includes(v.blisterLevel) ? -1 : 0),
        },
        {
          label: 'Acantholysis & basal keratinocyte tombstoning',
          state: has(v.featBullous, 'Acantholysis') || has(v.featBullous, 'Tombstoning of basal keratinocytes') ? 1 : 0,
        },
        {
          label: 'Confirmatory DIF: Intercellular IgG and C3 in epidermis',
          state: v.dif === 'Positive' && v.difPattern === DIF_DEFINES['Pemphigus vulgaris']
            ? 1
            : (v.dif === 'Negative' || (v.dif === 'Positive' && v.difPattern && v.difPattern !== DIF_DEFINES['Pemphigus vulgaris']) ? -1 : 0),
        },
      ],
    },
    {
      id: 'vb_pf',
      group: 'vesiculobullous',
      entity: 'Pemphigus foliaceus',
      gradeLabel: 'Subcorneal / granular acantholytic split \u00b7 DIF: Intercellular IgG & C3',
      atlasTarget: { fieldId: 'blisterLevel', groupHeading: 'Subcorneal' },
      isSelected: pat === 'Vesiculobullous' && dx === 'Pemphigus foliaceus',
      choosePatch: buildPatternSwitchPatch(v, 'Vesiculobullous', {
        dx: 'Pemphigus foliaceus',
        blisterLevel: 'Subcorneal',
        blisterContent: 'Few inflammatory cells',
      }),
      criteria: [
        {
          label: 'Subcorneal split level',
          state: pat === 'Vesiculobullous' && v.blisterLevel === 'Subcorneal'
            ? 1
            : (pat === 'Vesiculobullous' && ['Subepidermal', 'Suprabasal'].includes(v.blisterLevel) ? -1 : 0),
        },
        {
          label: 'Superficial acantholysis without basal tombstoning',
          state: has(v.featBullous, 'Tombstoning of basal keratinocytes')
            ? -1
            : (has(v.featBullous, 'Acantholysis') ? 1 : 0),
        },
        {
          label: 'Confirmatory DIF: Intercellular IgG and C3 in epidermis',
          state: v.dif === 'Positive' && v.difPattern === DIF_DEFINES['Pemphigus foliaceus']
            ? 1
            : (v.dif === 'Negative' || (v.dif === 'Positive' && v.difPattern && v.difPattern !== DIF_DEFINES['Pemphigus foliaceus']) ? -1 : 0),
        },
      ],
    },
    {
      id: 'vb_dh',
      group: 'vesiculobullous',
      entity: 'Dermatitis herpetiformis',
      gradeLabel: 'Subepidermal neutrophilic blister + papillary microabscesses \u00b7 DIF: Granular papillary IgA',
      atlasTarget: { fieldId: 'difPattern', groupHeading: 'Granular IgA in the dermal papillae' },
      isSelected: pat === 'Vesiculobullous' && dx === 'Dermatitis herpetiformis',
      choosePatch: buildPatternSwitchPatch(v, 'Vesiculobullous', {
        dx: 'Dermatitis herpetiformis',
        blisterLevel: 'Subepidermal',
        blisterContent: 'Neutrophils',
      }),
      criteria: [
        {
          label: 'Subepidermal blister containing neutrophils',
          state: pat === 'Vesiculobullous'
            && (v.blisterLevel || 'Subepidermal') === 'Subepidermal'
            && ['Neutrophils', 'Eosinophils and neutrophils'].includes(v.blisterContent)
            ? 1
            : (pat === 'Vesiculobullous' && v.blisterLevel && v.blisterLevel !== 'Subepidermal' ? -1 : 0),
        },
        {
          label: 'Neutrophil microabscesses in dermal papillae',
          state: has(v.featBullous, 'Neutrophil microabscesses in the dermal papillae') ? 1 : 0,
        },
        {
          label: 'Confirmatory DIF: Granular IgA in dermal papillae',
          state: v.dif === 'Positive' && v.difPattern === DIF_DEFINES['Dermatitis herpetiformis']
            ? 1
            : (v.dif === 'Negative' || (v.dif === 'Positive' && v.difPattern && v.difPattern !== DIF_DEFINES['Dermatitis herpetiformis']) ? -1 : 0),
        },
      ],
    },
    {
      id: 'vb_lad',
      group: 'vesiculobullous',
      entity: 'Linear IgA disease',
      gradeLabel: 'Subepidermal neutrophil-rich blister \u00b7 DIF: Linear IgA along BMZ',
      atlasTarget: { fieldId: 'difPattern', groupHeading: 'Linear IgA along the basement membrane zone' },
      isSelected: pat === 'Vesiculobullous' && dx === 'Linear IgA disease',
      choosePatch: buildPatternSwitchPatch(v, 'Vesiculobullous', {
        dx: 'Linear IgA disease',
        blisterLevel: 'Subepidermal',
        blisterContent: 'Neutrophils',
      }),
      criteria: [
        {
          label: 'Subepidermal split level',
          state: pat === 'Vesiculobullous' && (v.blisterLevel || 'Subepidermal') === 'Subepidermal'
            ? 1
            : (pat === 'Vesiculobullous' && v.blisterLevel && v.blisterLevel !== 'Subepidermal' ? -1 : 0),
        },
        {
          label: 'Neutrophils aligned along blister floor / cavity',
          state: pat === 'Vesiculobullous' && ['Neutrophils', 'Eosinophils and neutrophils'].includes(v.blisterContent) ? 1 : 0,
        },
        {
          label: 'Confirmatory DIF: Linear IgA along BMZ',
          state: v.dif === 'Positive' && v.difPattern === DIF_DEFINES['Linear IgA disease']
            ? 1
            : (v.dif === 'Negative' || (v.dif === 'Positive' && v.difPattern && v.difPattern !== DIF_DEFINES['Linear IgA disease']) ? -1 : 0),
        },
      ],
    },
    {
      id: 'vb_eba',
      group: 'vesiculobullous',
      entity: 'Epidermolysis bullosa acquisita',
      gradeLabel: 'Cell-poor subepidermal blister \u00b7 DIF: Linear IgG & C3 along BMZ (u-serrated / dermal floor)',
      atlasTarget: { fieldId: 'difPattern', groupHeading: 'Linear IgG and C3 along the basement membrane zone' },
      isSelected: pat === 'Vesiculobullous' && dx === 'Epidermolysis bullosa acquisita',
      choosePatch: buildPatternSwitchPatch(v, 'Vesiculobullous', {
        dx: 'Epidermolysis bullosa acquisita',
        blisterLevel: 'Subepidermal',
        blisterContent: 'Few inflammatory cells',
      }),
      criteria: [
        {
          label: 'Subepidermal split level',
          state: pat === 'Vesiculobullous' && (v.blisterLevel || 'Subepidermal') === 'Subepidermal'
            ? 1
            : (pat === 'Vesiculobullous' && v.blisterLevel && v.blisterLevel !== 'Subepidermal' ? -1 : 0),
        },
        {
          label: 'Cell-poor non-acantholytic blister cavity',
          state: has(v.featBullous, 'Acantholysis')
            ? -1
            : (pat === 'Vesiculobullous' && v.blisterContent === 'Few inflammatory cells' ? 1 : 0),
        },
        {
          label: 'Confirmatory DIF: Linear IgG and C3 along BMZ',
          state: v.dif === 'Positive' && v.difPattern === DIF_DEFINES['Epidermolysis bullosa acquisita']
            ? 1
            : (v.dif === 'Negative' || (v.dif === 'Positive' && v.difPattern && v.difPattern !== DIF_DEFINES['Epidermolysis bullosa acquisita']) ? -1 : 0),
        },
      ],
    },
    {
      id: 'vb_pct',
      group: 'vesiculobullous',
      entity: 'Porphyria cutanea tarda',
      gradeLabel: 'Cell-poor subepidermal blister \u00b7 Festooning of rigid dermal papillae',
      atlasTarget: { fieldId: 'blisterLevel', groupHeading: 'Subepidermal' },
      isSelected: pat === 'Vesiculobullous' && dx === 'Porphyria cutanea tarda',
      choosePatch: buildPatternSwitchPatch(v, 'Vesiculobullous', {
        dx: 'Porphyria cutanea tarda',
        blisterLevel: 'Subepidermal',
        blisterContent: 'Few inflammatory cells',
      }),
      criteria: [
        {
          label: 'Cell-poor subepidermal blister',
          state: pat === 'Vesiculobullous' && (v.blisterLevel || 'Subepidermal') === 'Subepidermal' && v.blisterContent === 'Few inflammatory cells'
            ? 1
            : (pat === 'Vesiculobullous' && ['Eosinophils', 'Neutrophils'].includes(v.blisterContent) ? -1 : 0),
        },
        {
          label: 'Festooning of dermal papillae into blister floor',
          state: has(v.featBullous, 'Festooning of the dermal papillae') ? 1 : 0,
        },
        {
          label: 'No acantholysis or intercellular pemphigus IgG',
          state: has(v.featBullous, 'Acantholysis') || (v.dif === 'Positive' && v.difPattern === 'Intercellular IgG and C3 in the epidermis')
            ? -1
            : (v.dif === 'Negative' ? 1 : 0),
        },
      ],
    },

    // ==================== 4. VASCULITIS, PERIVASCULAR & NEUTROPHILIC (9 cards) ====================
    {
      id: 'vasc_lcv',
      group: 'vascular_neutrophilic',
      entity: 'Leukocytoclastic vasculitis',
      gradeLabel: 'Small-vessel vasculitis \u00b7 Fibrinoid mural necrosis, intramural neutrophils & nuclear dust',
      atlasTarget: { fieldId: 'vessels', groupHeading: 'Superficial dermal small vessels' },
      isSelected: pat === 'Vasculitis' && dx === 'Leukocytoclastic vasculitis',
      choosePatch: buildPatternSwitchPatch(v, 'Vasculitis', {
        dx: 'Leukocytoclastic vasculitis',
        vessels: 'Superficial dermal small vessels',
      }),
      criteria: [
        {
          label: 'Superficial (or superficial & deep) dermal small vessels',
          state: pat === 'Vasculitis' && ['Superficial dermal small vessels', 'Superficial and deep dermal small vessels'].includes(v.vessels || 'Superficial dermal small vessels')
            ? 1
            : (pat === 'Vasculitis' && v.vessels === 'Medium-sized vessels at the dermal-subcutaneous junction' ? -1 : 0),
        },
        {
          label: 'Fibrinoid vessel-wall necrosis & intramural neutrophils',
          state: has(v.featVasculitis, 'Fibrinoid necrosis of vessel walls') && has(v.featVasculitis, 'Neutrophils in vessel walls')
            ? 1
            : 0,
        },
        {
          label: 'Leukocytoclasia & extravasated erythrocytes',
          state: has(v.featVasculitis, 'Leukocytoclasia') || has(v.featVasculitis, 'Extravasated red cells') ? 1 : 0,
        },
      ],
    },
    {
      id: 'vasc_iga',
      group: 'vascular_neutrophilic',
      entity: 'IgA vasculitis',
      gradeLabel: 'Small-vessel LCV \u00b7 DIF (<24\u201348 h lesion): Perivascular IgA & C3 in superficial vessels',
      atlasTarget: { fieldId: 'difPattern', groupHeading: 'Perivascular IgA and C3 in superficial dermal vessels' },
      isSelected: pat === 'Vasculitis' && dx === 'IgA vasculitis',
      choosePatch: buildPatternSwitchPatch(v, 'Vasculitis', {
        dx: 'IgA vasculitis',
        vessels: 'Superficial dermal small vessels',
      }),
      criteria: [
        {
          label: 'Small-vessel leukocytoclastic vasculitis on H&E',
          state: pat === 'Vasculitis' && (has(v.featVasculitis, 'Fibrinoid necrosis of vessel walls') || has(v.featVasculitis, 'Leukocytoclasia'))
            ? 1
            : 0,
        },
        {
          label: 'Superficial dermal post-capillary venular involvement',
          state: pat === 'Vasculitis' && ['Superficial dermal small vessels', 'Superficial and deep dermal small vessels'].includes(v.vessels || 'Superficial dermal small vessels')
            ? 1
            : (pat === 'Vasculitis' && v.vessels === 'Medium-sized vessels at the dermal-subcutaneous junction' ? -1 : 0),
        },
        {
          label: 'Confirmatory DIF: Perivascular IgA and C3 in superficial vessels',
          state: v.dif === 'Positive' && v.difPattern === DIF_DEFINES['IgA vasculitis']
            ? 1
            : (v.dif === 'Negative' || (v.dif === 'Positive' && v.difPattern && v.difPattern !== DIF_DEFINES['IgA vasculitis']) ? -1 : 0),
        },
      ],
    },
    {
      id: 'vasc_cpan',
      group: 'vascular_neutrophilic',
      entity: 'Cutaneous polyarteritis nodosa',
      gradeLabel: 'Medium-vessel vasculitis \u00b7 Muscular arteries at dermal\u2013subcutaneous junction',
      atlasTarget: { fieldId: 'vessels', groupHeading: 'Medium-sized vessels at the dermal-subcutaneous junction' },
      isSelected: pat === 'Vasculitis' && dx === 'Cutaneous polyarteritis nodosa',
      choosePatch: buildPatternSwitchPatch(v, 'Vasculitis', {
        dx: 'Cutaneous polyarteritis nodosa',
        vessels: 'Medium-sized vessels at the dermal-subcutaneous junction',
      }),
      criteria: [
        {
          label: 'Medium-sized arteries at dermal\u2013subcutaneous junction',
          state: pat === 'Vasculitis' && v.vessels === 'Medium-sized vessels at the dermal-subcutaneous junction'
            ? 1
            : (pat === 'Vasculitis' && v.vessels === 'Superficial dermal small vessels' ? -1 : 0),
        },
        {
          label: 'Fibrinoid mural necrosis & neutrophils',
          state: has(v.featVasculitis, 'Fibrinoid necrosis of vessel walls') || has(v.featVasculitis, 'Neutrophils in vessel walls')
            ? 1
            : 0,
        },
        {
          label: 'Deep biopsy reaching subcutis',
          state: (v.depth || 'Subcutis') === 'Subcutis' ? 1 : -1,
        },
      ],
    },
    {
      id: 'vasc_livedoid',
      group: 'vascular_neutrophilic',
      entity: 'Livedoid vasculopathy',
      gradeLabel: 'Occlusive vasculopathy \u00b7 Intraluminal fibrin thrombi & hyalinised dermal vessel walls',
      atlasTarget: { fieldId: 'vessels', groupHeading: 'Superficial dermal small vessels' },
      isSelected: pat === 'Vasculitis' && dx === 'Livedoid vasculopathy',
      choosePatch: buildPatternSwitchPatch(v, 'Vasculitis', {
        dx: 'Livedoid vasculopathy',
        vessels: 'Superficial dermal small vessels',
      }),
      criteria: [
        {
          label: 'Intraluminal thrombi in dermal vessels',
          state: has(v.featVasculitis, 'Intraluminal thrombi') ? 1 : 0,
        },
        {
          label: 'Hyalinised vessel walls or ischaemic ulceration',
          state: has(v.featVasculitis, 'Hyalinised vessel walls') || has(v.featVasculitis, 'Ulceration') ? 1 : 0,
        },
        {
          label: 'Absence of mural calcification or primary leukocytoclastic wall destruction',
          state: has(v.featVasculitis, 'Mural calcification')
            || (has(v.featVasculitis, 'Neutrophils in vessel walls') && !has(v.featVasculitis, 'Intraluminal thrombi'))
            ? -1
            : (has(v.featVasculitis, 'Intraluminal thrombi') ? 1 : 0),
        },
      ],
    },
    {
      id: 'vasc_calciphylaxis',
      group: 'vascular_neutrophilic',
      entity: 'Calciphylaxis',
      gradeLabel: 'Occlusive vasculopathy \u00b7 Subcutaneous small-vessel mural calcification (Von Kossa+) & thrombi',
      atlasTarget: { fieldId: 'vessels', groupHeading: 'Small vessels in the subcutis' },
      isSelected: pat === 'Vasculitis' && dx === 'Calciphylaxis',
      choosePatch: buildPatternSwitchPatch(v, 'Vasculitis', {
        dx: 'Calciphylaxis',
        vessels: 'Small vessels in the subcutis',
      }),
      criteria: [
        {
          label: 'Small vessels in the subcutis involved',
          state: pat === 'Vasculitis' && v.vessels === 'Small vessels in the subcutis' ? 1 : 0,
        },
        {
          label: 'Mural calcification',
          state: has(v.featVasculitis, 'Mural calcification') ? 1 : 0,
        },
        {
          label: 'Intraluminal thrombi & biopsy reaching subcutis',
          state: (v.depth || 'Subcutis') !== 'Subcutis'
            ? -1
            : (has(v.featVasculitis, 'Intraluminal thrombi') ? 1 : 0),
        },
      ],
    },
    {
      id: 'vasc_urticaria',
      group: 'vascular_neutrophilic',
      entity: 'Urticaria',
      gradeLabel: 'Perivascular & interstitial \u00b7 Dermal oedema with eosinophils & neutrophils without vasculitis',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Perivascular' },
      isSelected: pat === 'Perivascular' && dx === 'Urticaria',
      choosePatch: buildPatternSwitchPatch(v, 'Perivascular', {
        dx: 'Urticaria',
        infiltrate: 'Superficial perivascular and interstitial',
      }),
      criteria: [
        {
          label: 'Papillary dermal oedema with unremarkable epidermis',
          state: pat === 'Perivascular' && has(v.featPerivascular, 'Papillary dermal oedema') ? 1 : 0,
        },
        {
          label: 'Interstitial eosinophils and/or neutrophils',
          state: has(v.featPerivascular, 'Interstitial eosinophils')
            || has(v.featPerivascular, 'Interstitial neutrophils')
            || has(v.cells, 'Eosinophils')
            ? 1
            : 0,
        },
        {
          label: 'No fibrinoid vessel-wall necrosis',
          state: pat === 'Vasculitis' && has(v.featVasculitis, 'Fibrinoid necrosis of vessel walls')
            ? -1
            : (pat === 'Perivascular' ? 1 : 0),
        },
      ],
    },
    {
      id: 'vasc_ppd',
      group: 'vascular_neutrophilic',
      entity: 'Pigmented purpuric dermatosis',
      gradeLabel: 'Superficial perivascular capillaritis \u00b7 Erythrocyte extravasation & haemosiderin without LCV',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Perivascular' },
      isSelected: pat === 'Perivascular' && dx === 'Pigmented purpuric dermatosis',
      choosePatch: buildPatternSwitchPatch(v, 'Perivascular', {
        dx: 'Pigmented purpuric dermatosis',
        infiltrate: 'Superficial perivascular',
      }),
      criteria: [
        {
          label: 'Superficial perivascular lymphocytic infiltrate',
          state: pat === 'Perivascular' && (v.infiltrate || 'Superficial perivascular') === 'Superficial perivascular' ? 1 : 0,
        },
        {
          label: 'Extravasated red cells & haemosiderin-laden macrophages',
          state: has(v.featPerivascular, 'Extravasated red cells') || has(v.featPerivascular, 'Haemosiderin-laden macrophages') ? 1 : 0,
        },
        {
          label: 'Absence of fibrinoid leukocytoclastic vasculitis',
          state: pat === 'Vasculitis' ? -1 : (pat === 'Perivascular' ? 1 : 0),
        },
      ],
    },
    {
      id: 'neut_sweet',
      group: 'vascular_neutrophilic',
      entity: 'Sweet syndrome',
      gradeLabel: 'Sterile neutrophilic dermatosis \u00b7 Marked papillary dermal oedema & dense diffuse neutrophils',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Neutrophilic dermatosis' },
      isSelected: pat === 'Neutrophilic dermatosis' && dx === 'Sweet syndrome',
      choosePatch: buildPatternSwitchPatch(v, 'Neutrophilic dermatosis', {
        dx: 'Sweet syndrome',
        infiltrate: 'Diffuse',
        density: 'Dense',
      }),
      criteria: [
        {
          label: 'Dense diffuse dermal neutrophils without primary vasculitis',
          state: pat === 'Vasculitis'
            ? -1
            : (pat === 'Neutrophilic dermatosis' && (has(v.cells, 'Neutrophils') || v.infiltrate === 'Diffuse') ? 1 : 0),
        },
        {
          label: 'Marked papillary dermal oedema & leukocytoclasia',
          state: has(v.featNeutrophilic, 'Marked papillary dermal oedema') || has(v.featNeutrophilic, 'Leukocytoclasia') ? 1 : 0,
        },
        {
          label: 'Non-ulcerated epidermis',
          state: has(v.featNeutrophilic, 'Ulceration') ? -1 : (pat === 'Neutrophilic dermatosis' ? 1 : 0),
        },
      ],
    },
    {
      id: 'neut_pg',
      group: 'vascular_neutrophilic',
      entity: 'Pyoderma gangrenosum',
      gradeLabel: 'Sterile neutrophilic dermatosis \u00b7 Epidermal ulceration & deep dermal neutrophilic abscess',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Neutrophilic dermatosis' },
      isSelected: pat === 'Neutrophilic dermatosis' && dx === 'Pyoderma gangrenosum',
      choosePatch: buildPatternSwitchPatch(v, 'Neutrophilic dermatosis', {
        dx: 'Pyoderma gangrenosum',
        infiltrate: 'Diffuse',
        density: 'Dense',
      }),
      criteria: [
        {
          label: 'Epidermal ulceration',
          state: has(v.featNeutrophilic, 'Ulceration') ? 1 : 0,
        },
        {
          label: 'Dermal neutrophilic abscess formation',
          state: has(v.featNeutrophilic, 'Dermal abscess formation') ? 1 : 0,
        },
        {
          label: 'Negative special stains for organisms',
          state: v.pasd === 'Positive'
            ? -1
            : (arr(v.organisms).length > 0 ? 1 : 0),
        },
      ],
    },

    // ==================== 5. GRANULOMATOUS, SCLEROSING & FOLLICULAR (7 cards) ====================
    {
      id: 'gran_sarcoid',
      group: 'granuloma_sclerosing',
      entity: 'Sarcoidosis',
      gradeLabel: 'Sarcoidal granulomas \u00b7 Discrete ("naked") non-necrotising epithelioid granulomas (exclusion diagnosis)',
      atlasTarget: { fieldId: 'granulomaType', groupHeading: 'Sarcoidal' },
      isSelected: pat === 'Granulomatous' && dx === 'Sarcoidosis',
      choosePatch: buildPatternSwitchPatch(v, 'Granulomatous', {
        dx: 'Sarcoidosis',
        granulomaType: 'Sarcoidal',
      }),
      criteria: [
        {
          label: 'Discrete non-necrotising sarcoidal epithelioid granulomas',
          state: pat === 'Granulomatous' && (v.granulomaType || 'Sarcoidal') === 'Sarcoidal'
            ? 1
            : (pat === 'Granulomatous' && ['Palisading', 'Suppurative', 'Foreign body'].includes(v.granulomaType) ? -1 : 0),
        },
        {
          label: 'No caseous necrosis or polarisable foreign material',
          state: has(v.featGranulomatous, 'Central caseous necrosis') || has(v.featGranulomatous, 'Polarisable foreign material')
            ? -1
            : (pat === 'Granulomatous' ? 1 : 0),
        },
        {
          label: 'Negative mycobacterial & fungal stains',
          state: v.pasd === 'Positive'
            ? -1
            : (arr(v.organisms).some((o) => ['Ziehl-Neelsen', 'Grocott', 'Fite'].includes(o)) ? 1 : 0),
        },
      ],
    },
    {
      id: 'gran_ga',
      group: 'granuloma_sclerosing',
      entity: 'Granuloma annulare',
      gradeLabel: 'Palisading / interstitial granulomas \u00b7 Altered collagen with increased central mucin (Alcian blue+)',
      atlasTarget: { fieldId: 'granulomaType', groupHeading: 'Palisading' },
      isSelected: pat === 'Granulomatous' && dx === 'Granuloma annulare',
      choosePatch: buildPatternSwitchPatch(v, 'Granulomatous', {
        dx: 'Granuloma annulare',
        granulomaType: 'Palisading',
      }),
      criteria: [
        {
          label: 'Palisading or interstitial dermal histiocytes',
          state: pat === 'Granulomatous' && ['Palisading', 'Interstitial'].includes(v.granulomaType)
            ? 1
            : (pat === 'Granulomatous' && ['Suppurative', 'Foreign body', 'Tuberculoid'].includes(v.granulomaType) ? -1 : 0),
        },
        {
          label: 'Increased central / dermal mucin',
          state: has(v.featGranulomatous, 'Increased central mucin') || v.mucin === 'Increased dermal mucin'
            ? 1
            : (v.mucin === 'No increase in dermal mucin' ? -1 : 0),
        },
        {
          label: 'Absence of pandermal horizontal tiers with plasma cells',
          state: has(v.featGranulomatous, 'Layered granulomatous inflammation') && has(v.featGranulomatous, 'Plasma cells')
            ? -1
            : (pat === 'Granulomatous' ? 1 : 0),
        },
      ],
    },
    {
      id: 'gran_nl',
      group: 'granuloma_sclerosing',
      entity: 'Necrobiosis lipoidica',
      gradeLabel: 'Palisading granulomas \u00b7 Horizontal pandermal tiers ("cake-layering"), plasma cells & dermal sclerosis',
      atlasTarget: { fieldId: 'granulomaType', groupHeading: 'Palisading' },
      isSelected: pat === 'Granulomatous' && dx === 'Necrobiosis lipoidica',
      choosePatch: buildPatternSwitchPatch(v, 'Granulomatous', {
        dx: 'Necrobiosis lipoidica',
        granulomaType: 'Palisading',
      }),
      criteria: [
        {
          label: 'Palisading granulomatous inflammation',
          state: pat === 'Granulomatous' && v.granulomaType === 'Palisading'
            ? 1
            : (pat === 'Granulomatous' && v.granulomaType && v.granulomaType !== 'Palisading' ? -1 : 0),
        },
        {
          label: 'Horizontal layered tiers & dermal sclerosis',
          state: has(v.featGranulomatous, 'Layered granulomatous inflammation') || has(v.featGranulomatous, 'Dermal sclerosis')
            ? 1
            : 0,
        },
        {
          label: 'Plasma cells without mucin-filled centres',
          state: has(v.featGranulomatous, 'Increased central mucin')
            ? -1
            : (has(v.featGranulomatous, 'Plasma cells') || has(v.cells, 'Plasma cells') ? 1 : 0),
        },
      ],
    },
    {
      id: 'scl_morphoea',
      group: 'granuloma_sclerosing',
      entity: 'Morphoea',
      gradeLabel: 'Dermal sclerosis \u00b7 Squared-off punch, thickened hyalinised collagen & loss of periadnexal fat',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Sclerosing' },
      isSelected: pat === 'Sclerosing' && dx === 'Morphoea',
      choosePatch: buildPatternSwitchPatch(v, 'Sclerosing', {
        dx: 'Morphoea',
        infiltrate: 'Superficial and deep perivascular',
      }),
      criteria: [
        {
          label: 'Thickened hyalinised collagen bundles & squared-off biopsy edges',
          state: pat === 'Sclerosing' && (has(v.featSclerosing, 'Thickened hyalinised collagen bundles') || has(v.featSclerosing, 'Squared-off biopsy edges'))
            ? 1
            : 0,
        },
        {
          label: 'Loss of periadnexal fat & atrophic trapped adnexa',
          state: has(v.featSclerosing, 'Loss of periadnexal fat') || has(v.featSclerosing, 'Atrophic adnexal structures') ? 1 : 0,
        },
        {
          label: 'Not limited to papillary dermal homogenisation',
          state: has(v.featSclerosing, 'Homogenised papillary dermis')
            && has(v.featSclerosing, 'Band-like infiltrate beneath the sclerotic zone')
            && !has(v.featSclerosing, 'Loss of periadnexal fat')
            ? -1
            : (pat === 'Sclerosing' ? 1 : 0),
        },
      ],
    },
    {
      id: 'scl_ls',
      group: 'granuloma_sclerosing',
      entity: 'Lichen sclerosus',
      gradeLabel: 'Papillary sclerosis \u00b7 Homogenised papillary dermis, epidermal atrophy & sub-sclerotic lymphocytic band',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Sclerosing' },
      isSelected: pat === 'Sclerosing' && dx === 'Lichen sclerosus',
      choosePatch: buildPatternSwitchPatch(v, 'Sclerosing', {
        dx: 'Lichen sclerosus',
        infiltrate: 'Band-like',
      }),
      criteria: [
        {
          label: 'Pale homogenised papillary dermis',
          state: has(v.featSclerosing, 'Homogenised papillary dermis') ? 1 : 0,
        },
        {
          label: 'Band-like lymphocytic infiltrate beneath sclerotic zone',
          state: has(v.featSclerosing, 'Band-like infiltrate beneath the sclerotic zone') || (pat === 'Sclerosing' && v.infiltrate === 'Band-like')
            ? 1
            : 0,
        },
        {
          label: 'Epidermal atrophy, basal vacuolar change or follicular plugging',
          state: has(v.featSclerosing, 'Epidermal atrophy')
            || has(v.featSclerosing, 'Basal vacuolar change')
            || has(v.featSclerosing, 'Follicular plugging')
            ? 1
            : 0,
        },
      ],
    },
    {
      id: 'fol_pityrosporum',
      group: 'granuloma_sclerosing',
      entity: 'Pityrosporum folliculitis',
      gradeLabel: 'Folliculitis \u00b7 Intraluminal budding Malassezia yeasts confirmed on PAS-D',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Folliculitis' },
      isSelected: pat === 'Folliculitis' && dx === 'Pityrosporum folliculitis',
      choosePatch: buildPatternSwitchPatch(v, 'Folliculitis', {
        dx: 'Pityrosporum folliculitis',
        pasd: 'Positive',
      }),
      criteria: [
        {
          label: 'Yeasts within the hair follicle',
          state: has(v.featFollicular, 'Yeasts in the follicle')
            ? 1
            : (pat === 'Folliculitis' && dx === 'Pityrosporum folliculitis' ? -1 : 0),
        },
        {
          label: 'PAS-D positive follicular yeasts',
          state: v.pasd === 'Positive' ? 1 : (v.pasd === 'Negative' ? -1 : 0),
        },
        {
          label: 'Suppurative or ruptured follicular inflammation',
          state: pat === 'Folliculitis' && (has(v.featFollicular, 'Neutrophils in the follicle') || has(v.featFollicular, 'Ruptured follicle'))
            ? 1
            : 0,
        },
      ],
    },
    {
      id: 'fol_demodex',
      group: 'granuloma_sclerosing',
      entity: 'Demodex folliculitis',
      gradeLabel: 'Folliculitis \u00b7 Intraluminal Demodex mites with perifollicular infiltrate',
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Folliculitis' },
      isSelected: pat === 'Folliculitis' && dx === 'Demodex folliculitis',
      choosePatch: buildPatternSwitchPatch(v, 'Folliculitis', {
        dx: 'Demodex folliculitis',
      }),
      criteria: [
        {
          label: 'Demodex mites in follicular lumen',
          state: has(v.featFollicular, 'Demodex mites')
            ? 1
            : (pat === 'Folliculitis' && dx === 'Demodex folliculitis' ? -1 : 0),
        },
        {
          label: 'Follicular & perifollicular inflammation',
          state: pat === 'Folliculitis' ? 1 : 0,
        },
        {
          label: 'No PAS-D positive fungal yeasts',
          state: v.pasd === 'Positive' || has(v.featFollicular, 'Yeasts in the follicle')
            ? -1
            : (pat === 'Folliculitis' ? 1 : 0),
        },
      ],
    },

    // ==================== 6. PANNICULITIS (3 cards) ====================
    {
      id: 'pan_en',
      group: 'panniculitis',
      entity: 'Erythema nodosum',
      gradeLabel: 'Septal panniculitis without vasculitis \u00b7 Septal fibrosis & Miescher radial granulomas',
      atlasTarget: { fieldId: 'compartment', groupHeading: 'Septal' },
      isSelected: pat === 'Panniculitis' && dx === 'Erythema nodosum',
      choosePatch: buildPatternSwitchPatch(v, 'Panniculitis', {
        dx: 'Erythema nodosum',
        compartment: 'Septal',
      }),
      criteria: [
        {
          label: 'Septal subcutaneous compartment',
          state: pat === 'Panniculitis' && (v.compartment || 'Septal') === 'Septal'
            ? 1
            : (pat === 'Panniculitis' && v.compartment === 'Lobular' ? -1 : 0),
        },
        {
          label: 'Miescher radial granulomas & septal thickening/fibrosis',
          state: has(v.featPanniculitis, 'Miescher radial granulomas') || has(v.featPanniculitis, 'Septal thickening and fibrosis')
            ? 1
            : 0,
        },
        {
          label: 'No vasculitis & biopsy reaches subcutis',
          state: has(v.featPanniculitis, 'Vasculitis') || (v.depth && v.depth !== 'Subcutis')
            ? -1
            : (pat === 'Panniculitis' && (v.depth || 'Subcutis') === 'Subcutis' ? 1 : 0),
        },
      ],
    },
    {
      id: 'pan_lupus',
      group: 'panniculitis',
      entity: 'Lupus panniculitis',
      gradeLabel: 'Lobular panniculitis without vasculitis \u00b7 Hyaline fat necrosis & lymphoid follicles',
      atlasTarget: { fieldId: 'compartment', groupHeading: 'Lobular' },
      isSelected: pat === 'Panniculitis' && dx === 'Lupus panniculitis',
      choosePatch: buildPatternSwitchPatch(v, 'Panniculitis', {
        dx: 'Lupus panniculitis',
        compartment: 'Lobular',
      }),
      criteria: [
        {
          label: 'Lobular subcutaneous compartment',
          state: pat === 'Panniculitis' && v.compartment === 'Lobular'
            ? 1
            : (pat === 'Panniculitis' && v.compartment === 'Septal' ? -1 : 0),
        },
        {
          label: 'Hyaline fat necrosis & lymphoid follicles',
          state: has(v.featPanniculitis, 'Hyaline fat necrosis') || has(v.featPanniculitis, 'Lymphoid follicles') ? 1 : 0,
        },
        {
          label: 'Plasma cells / lymphoid follicles without primary vasculitis',
          state: has(v.featPanniculitis, 'Vasculitis')
            ? -1
            : (has(v.cells, 'Plasma cells') || has(v.featPanniculitis, 'Lymphoid follicles') ? 1 : 0),
        },
      ],
    },
    {
      id: 'pan_lds',
      group: 'panniculitis',
      entity: 'Lipodermatosclerosis',
      gradeLabel: 'Septal & lobular venous-stasis panniculitis \u00b7 Septal sclerosis & lipomembranous fat necrosis',
      atlasTarget: { fieldId: 'compartment', groupHeading: 'Septal' },
      isSelected: pat === 'Panniculitis' && dx === 'Lipodermatosclerosis',
      choosePatch: buildPatternSwitchPatch(v, 'Panniculitis', {
        dx: 'Lipodermatosclerosis',
        compartment: 'Septal and lobular',
      }),
      criteria: [
        {
          label: 'Mixed septal and lobular (or fibrosing septal) compartment',
          state: pat === 'Panniculitis' && ['Septal and lobular', 'Septal'].includes(v.compartment || 'Septal') ? 1 : 0,
        },
        {
          label: 'Lipomembranous (membranocystic) fat necrosis',
          state: has(v.featPanniculitis, 'Lipomembranous change') ? 1 : 0,
        },
        {
          label: 'Septal thickening & fibrosis without primary vasculitis',
          state: has(v.featPanniculitis, 'Vasculitis')
            ? -1
            : (has(v.featPanniculitis, 'Septal thickening and fibrosis') ? 1 : 0),
        },
      ],
    },
  ];

  if (groupId === 'all') return allCards;
  return allCards.filter((c) => c.group === groupId);
}

/**
 * Build Gate 2 (`pattern_discriminator`) dynamically for the active `pattern`.
 */
function buildGate2Step(v, pattern, dx, sampling, gvhdInfo) {
  if (pattern === 'Spongiotic') {
    const tier = v.spongiosis || 'Moderate';
    const feats = arr(v.featSpongiotic);
    const hasEos = has(feats, 'Eosinophilic spongiosis') || has(v.cells, 'Eosinophils');
    const settled = Boolean(v.pattern) && (feats.length > 0 || !PATTERN_LEVEL.has(dx));

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 Spongiosis Tier & Epidermal / Dermal Clues',
      state: settled ? 'settled' : 'next',
      summary: `${tier} spongiosis${feats.length ? ` (${feats.join(', ').toLowerCase()})` : ' \u2014 select discriminating epidermal/dermal features'}${hasEos ? ' \u00b7 eosinophils present' : ''} \u2192 ${dx}.`,
      rule: 'Eosinophilic spongiosis raises allergic contact dermatitis, arthropod bite, drug eruption, or pre-bullous pemphigoid (consider DIF if urticarial/persistent); discrete mounds of parakeratosis with extravasated red cells favour pityriasis rosea; thick-walled papillary capillaries with haemosiderin and dermal fibrosis characterise stasis dermatitis.',
      quickField: 'spongiosis',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Spongiotic' },
      jumpField: 'featSpongiotic',
      quickPills: [
        makeQuickPill({
          id: 'spong-eos',
          label: '+ Eosinophilic spongiosis',
          title: 'Toggle eosinophilic spongiosis and dermal eosinophils (BP prodrome / allergic contact / arthropod / drug)',
          active: has(feats, 'Eosinophilic spongiosis'),
          values: v,
          buildPatch: (cur) => {
            const on = has(cur.featSpongiotic, 'Eosinophilic spongiosis');
            return {
              ...toggleArrayItemPatch(cur, 'featSpongiotic', 'Eosinophilic spongiosis'),
              ...(on ? {} : { cells: ensureItems(cur.cells?.length ? cur.cells : ['Lymphocytes'], 'Eosinophils') }),
            };
          },
        }),
        makeQuickPill({
          id: 'spong-pr',
          label: '+ Mounds of parakeratosis & RBCs',
          title: 'Toggle mounds of parakeratosis and extravasated red cells (pityriasis rosea clue)',
          active: has(feats, 'Mounds of parakeratosis') && has(feats, 'Extravasated red cells'),
          values: v,
          buildPatch: (cur) => toggleArrayItemPatch(cur, 'featSpongiotic', ['Mounds of parakeratosis', 'Extravasated red cells']),
        }),
        makeQuickPill({
          id: 'spong-vesicles',
          label: '+ Spongiotic vesicles',
          title: 'Toggle intraepidermal spongiotic vesicles',
          active: has(feats, 'Spongiotic vesicles'),
          values: v,
          buildPatch: (cur) => toggleArrayItemPatch(cur, 'featSpongiotic', 'Spongiotic vesicles'),
        }),
        makeQuickPill({
          id: 'spong-stasis',
          label: '+ Thick-walled papillary vessels & haemosiderin',
          title: 'Toggle thick-walled papillary dermal vessels and haemosiderin-laden macrophages (stasis dermatitis clue)',
          active: has(feats, 'Proliferation of small thick-walled vessels') && has(feats, 'Haemosiderin-laden macrophages'),
          values: v,
          buildPatch: (cur) => toggleArrayItemPatch(cur, 'featSpongiotic', [
            'Proliferation of small thick-walled vessels',
            'Haemosiderin-laden macrophages',
          ]),
        }),
      ],
    };
  }

  if (pattern === 'Psoriasiform') {
    const acanth = v.acanthosis || 'Regular';
    const feats = arr(v.featPsoriasiform);
    const eosConflict = dx === 'Psoriasis' && has(v.cells, 'Eosinophils');
    const settled = !eosConflict && (feats.length > 0 || !PATTERN_LEVEL.has(dx));
    const psorClassic = [
      'Confluent parakeratosis',
      'Neutrophils in the parakeratotic scale',
      'Loss of the granular layer',
      'Suprapapillary thinning',
      'Dilated tortuous papillary capillaries',
    ];
    const lscClassic = [
      'Compact orthokeratosis',
      'Hypergranulosis',
      'Vertically orientated papillary dermal collagen',
    ];

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 Regular vs Irregular Psoriasiform Hyperplasia',
      state: settled ? 'settled' : 'next',
      summary: `${acanth} psoriasiform hyperplasia${feats.length ? ` (${feats.join(', ').toLowerCase()})` : ''} \u2192 ${dx}.${eosConflict ? ' Note: dermal eosinophils argue against uncomplicated psoriasis.' : ''}`,
      rule: 'Regular clubbed rete ridges with confluent parakeratosis, intracorneal neutrophils, hypogranulosis, suprapapillary thinning, and tortuous papillary capillaries favour psoriasis; irregular hyperplasia with compact orthokeratosis, hypergranulosis, and vertically orientated papillary collagen characterises lichen simplex chronicus; checkerboard alternating ortho- and parakeratosis characterises pityriasis rubra pilaris.',
      quickField: 'acanthosis',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Psoriasiform' },
      jumpField: 'featPsoriasiform',
      quickPills: [
        makeQuickPill({
          id: 'psor-profile',
          label: 'Psoriasis profile',
          title: 'Apply regular acanthosis, confluent parakeratosis, neutrophils in scale, loss of granular layer, suprapapillary thinning, and dilated tortuous capillaries',
          active: dx === 'Psoriasis' && acanth === 'Regular' && psorClassic.every((f) => has(feats, f)),
          values: v,
          buildPatch: (cur) => ({
            acanthosis: 'Regular',
            dx: 'Psoriasis',
            featPsoriasiform: ensureItems(cur.featPsoriasiform, psorClassic),
          }),
        }),
        makeQuickPill({
          id: 'lsc-profile',
          label: 'LSC profile',
          title: 'Apply irregular acanthosis, compact orthokeratosis, hypergranulosis, and vertically orientated papillary dermal collagen',
          active: dx === 'Lichen simplex chronicus' && acanth === 'Irregular' && lscClassic.every((f) => has(feats, f)),
          values: v,
          buildPatch: (cur) => ({
            acanthosis: 'Irregular',
            dx: 'Lichen simplex chronicus',
            featPsoriasiform: ensureItems(cur.featPsoriasiform, lscClassic),
          }),
        }),
        makeQuickPill({
          id: 'prp-checkerboard',
          label: 'PRP checkerboard',
          title: 'Apply alternating orthokeratosis and parakeratosis with hypergranulosis for pityriasis rubra pilaris',
          active: dx === 'Pityriasis rubra pilaris' && has(feats, 'Alternating orthokeratosis and parakeratosis'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Pityriasis rubra pilaris',
            featPsoriasiform: ensureItems(cur.featPsoriasiform, ['Alternating orthokeratosis and parakeratosis', 'Hypergranulosis']),
          }),
        }),
      ],
    };
  }

  if (pattern === 'Interface (vacuolar)') {
    const feats = arr(v.featVacuolar);
    const hasNonDefaultFeat = feats.some((f) => f !== 'Basal vacuolar change');
    const settled = hasNonDefaultFeat || !PATTERN_LEVEL.has(dx);

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 Keratinocyte Apoptosis Level, Dermal Mucin & BMZ Gate',
      state: settled ? 'settled' : 'next',
      summary: `Vacuolar interface (${feats.length ? feats.join(', ').toLowerCase() : 'basal vacuolar change'}) \u2192 ${dx}.`,
      rule: 'Pan-epidermal apoptotic keratinocytes or confluent epidermal necrosis under basket-weave orthokeratosis points to erythema multiforme / SJS\u2013TEN; follicular plugging, thickened basement membrane, dermal mucin, and superficial-and-deep periadnexal lymphocytes favour cutaneous lupus (cell-poor + mucin in dermatomyositis); eosinophils and coarse melanophages favour fixed or morbilliform drug eruption.',
      quickField: 'dx',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Interface (vacuolar)' },
      jumpField: 'featVacuolar',
      quickPills: [
        makeQuickPill({
          id: 'vac-em',
          label: 'EM / SJS-TEN',
          title: 'Record apoptotic keratinocytes at all levels and confluent epidermal necrosis',
          active: has(feats, 'Apoptotic keratinocytes at all levels') || has(feats, 'Confluent epidermal necrosis'),
          values: v,
          buildPatch: (cur) => ({
            dx: PATTERN_LEVEL.has(cur.dx) || !cur.dx ? 'Erythema multiforme' : cur.dx,
            featVacuolar: ensureItems(cur.featVacuolar, [
              'Basal vacuolar change',
              'Apoptotic keratinocytes at all levels',
              'Confluent epidermal necrosis',
            ]),
          }),
        }),
        makeQuickPill({
          id: 'vac-lupus',
          label: 'Lupus / Dermatomyositis',
          title: 'Record follicular plugging, thickened basement membrane, increased dermal mucin, and superficial & deep periadnexal infiltrate',
          active: has(feats, 'Follicular plugging') && has(feats, 'Thickened basement membrane') && has(feats, 'Increased dermal mucin'),
          values: v,
          buildPatch: (cur) => ({
            dx: ['Cutaneous lupus erythematosus', 'Dermatomyositis'].includes(cur.dx) ? cur.dx : 'Cutaneous lupus erythematosus',
            infiltrate: 'Superficial and deep perivascular and periadnexal',
            featVacuolar: ensureItems(cur.featVacuolar, [
              'Basal vacuolar change',
              'Follicular plugging',
              'Thickened basement membrane',
              'Increased dermal mucin',
            ]),
          }),
        }),
        makeQuickPill({
          id: 'vac-drug',
          label: 'Drug / Fixed drug',
          title: 'Record apoptotic keratinocytes, pigment incontinence, and dermal eosinophils',
          active: has(feats, 'Pigment incontinence') && has(v.cells, 'Eosinophils'),
          values: v,
          buildPatch: (cur) => ({
            dx: ['Fixed drug eruption', 'Drug eruption'].includes(cur.dx) ? cur.dx : 'Fixed drug eruption',
            infiltrate: 'Superficial and deep perivascular',
            cells: ensureItems(cur.cells?.length ? cur.cells : ['Lymphocytes'], 'Eosinophils'),
            featVacuolar: ensureItems(cur.featVacuolar, [
              'Basal vacuolar change',
              'Apoptotic keratinocytes',
              'Pigment incontinence',
            ]),
          }),
        }),
      ],
    };
  }

  if (pattern === 'Interface (lichenoid)') {
    const feats = arr(v.featLichenoid);
    const lpConflict = dx === 'Lichen planus' && (has(feats, 'Focal parakeratosis') || has(v.cells, 'Eosinophils'));
    const settled = !lpConflict && (feats.length > 0 || !PATTERN_LEVEL.has(dx));
    const lpClassic = [
      'Compact orthokeratosis',
      'Wedge-shaped hypergranulosis',
      'Saw-tooth rete ridges',
      'Civatte bodies',
      'Pigment incontinence',
    ];

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 Band-Like Lichenoid Interface Discriminator',
      state: settled ? 'settled' : 'next',
      summary: `Lichenoid interface (${v.infiltrate || 'Band-like'}${feats.length ? ` \u00b7 ${feats.join(', ').toLowerCase()}` : ''}) \u2192 ${dx}.${lpConflict ? ' Conflict: parakeratosis or eosinophils favour lichenoid drug eruption or lichenoid keratosis over classic lichen planus.' : ''}`,
      rule: 'Classic lichen planus shows a band-like lymphocytic infiltrate, compact orthokeratosis, wedge-shaped hypergranulosis, saw-tooth rete ridges, and Civatte bodies without parakeratosis or eosinophils; focal parakeratosis and eosinophils favour a lichenoid drug eruption; prominent solar elastosis in a solitary lesion favours lichenoid keratosis; perifollicular infundibular/isthmic band-like inflammation characterises lichen planopilaris.',
      quickField: 'dx',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Interface (lichenoid)' },
      jumpField: 'featLichenoid',
      quickPills: [
        makeQuickPill({
          id: 'lich-lp',
          label: 'Lichen planus',
          title: 'Apply band-like infiltrate, compact orthokeratosis, wedge-shaped hypergranulosis, saw-tooth rete ridges, and Civatte bodies without eosinophils/parakeratosis',
          active: dx === 'Lichen planus' && !lpConflict && lpClassic.slice(0, 4).every((f) => has(feats, f)),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Lichen planus',
            infiltrate: 'Band-like',
            density: 'Dense',
            cells: (arr(cur.cells).filter((c) => c !== 'Eosinophils').length
              ? arr(cur.cells).filter((c) => c !== 'Eosinophils')
              : ['Lymphocytes']),
            featLichenoid: ensureItems(
              arr(cur.featLichenoid).filter((f) => f !== 'Focal parakeratosis'),
              lpClassic
            ),
          }),
        }),
        makeQuickPill({
          id: 'lich-drug',
          label: '+ Focal parakeratosis + Eosinophils',
          title: 'Apply lichenoid drug eruption clues (focal parakeratosis + eosinophils + Civatte bodies)',
          active: dx === 'Lichenoid drug eruption' && has(feats, 'Focal parakeratosis') && has(v.cells, 'Eosinophils'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Lichenoid drug eruption',
            infiltrate: 'Band-like',
            cells: ensureItems(cur.cells?.length ? cur.cells : ['Lymphocytes'], 'Eosinophils'),
            featLichenoid: ensureItems(cur.featLichenoid, ['Focal parakeratosis', 'Civatte bodies']),
          }),
        }),
        makeQuickPill({
          id: 'lich-lk',
          label: '+ Solar elastosis',
          title: 'Apply solar elastosis and focal parakeratosis for lichenoid keratosis',
          active: dx === 'Lichenoid keratosis' && has(feats, 'Solar elastosis'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Lichenoid keratosis',
            infiltrate: 'Band-like',
            featLichenoid: ensureItems(cur.featLichenoid, ['Solar elastosis', 'Focal parakeratosis', 'Civatte bodies']),
          }),
        }),
        makeQuickPill({
          id: 'lich-lpp',
          label: 'Lichen planopilaris',
          title: 'Select lichen planopilaris (follicular cicatricial lichenoid interface)',
          active: dx === 'Lichen planopilaris',
          values: v,
          buildPatch: (cur) => ({
            dx: 'Lichen planopilaris',
            infiltrate: 'Band-like',
            featLichenoid: ensureItems(cur.featLichenoid, ['Basal vacuolar change', 'Civatte bodies']),
          }),
        }),
      ],
    };
  }

  if (pattern === 'Perivascular') {
    const feats = arr(v.featPerivascular);
    const dist = v.infiltrate || 'Superficial perivascular';
    const distConflict = ['Band-like', 'Interstitial', 'Diffuse'].includes(dist);
    const settled = !distConflict && (feats.length > 0 || !PATTERN_LEVEL.has(dx));

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 Perivascular Depth & Interstitial Cell Clues',
      state: settled ? 'settled' : 'next',
      summary: `${dist}${feats.length ? ` (${feats.join(', ').toLowerCase()})` : ''} \u2192 ${dx}.${distConflict ? ' Conflict: band-like, interstitial, or diffuse distribution belongs to another reaction pattern.' : ''}`,
      rule: 'Superficial-and-deep wedge-shaped perivascular lymphocytes with interstitial eosinophils favour an arthropod bite reaction; papillary dermal oedema with sparse interstitial eosinophils and neutrophils without fibrinoid vasculitis favours urticaria; extravasated erythrocytes and haemosiderin-laden macrophages around superficial capillaries without leukocytoclastic vasculitis characterise pigmented purpuric dermatosis.',
      quickField: 'infiltrate',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Perivascular' },
      jumpField: 'featPerivascular',
      quickPills: [
        makeQuickPill({
          id: 'pv-arthropod',
          label: 'Arthropod bite',
          title: 'Apply superficial & deep perivascular infiltrate with interstitial eosinophils',
          active: dx === 'Arthropod bite reaction' && dist === 'Superficial and deep perivascular',
          values: v,
          buildPatch: (cur) => ({
            dx: 'Arthropod bite reaction',
            infiltrate: 'Superficial and deep perivascular',
            cells: ensureItems(cur.cells?.length ? cur.cells : ['Lymphocytes'], 'Eosinophils'),
            featPerivascular: ensureItems(cur.featPerivascular, ['Interstitial eosinophils']),
          }),
        }),
        makeQuickPill({
          id: 'pv-urticaria',
          label: 'Urticaria',
          title: 'Apply papillary dermal oedema with interstitial eosinophils and neutrophils without vasculitis',
          active: dx === 'Urticaria' && has(feats, 'Papillary dermal oedema'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Urticaria',
            infiltrate: 'Superficial perivascular and interstitial',
            cells: ensureItems(cur.cells?.length ? cur.cells : ['Lymphocytes'], ['Eosinophils', 'Neutrophils']),
            featPerivascular: ensureItems(cur.featPerivascular, [
              'Papillary dermal oedema',
              'Interstitial eosinophils',
              'Interstitial neutrophils',
            ]),
          }),
        }),
        makeQuickPill({
          id: 'pv-ppd',
          label: 'Pigmented purpuric dermatosis',
          title: 'Apply superficial perivascular infiltrate with extravasated red cells and haemosiderin-laden macrophages',
          active: dx === 'Pigmented purpuric dermatosis' && has(feats, 'Haemosiderin-laden macrophages'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Pigmented purpuric dermatosis',
            infiltrate: 'Superficial perivascular',
            featPerivascular: ensureItems(cur.featPerivascular, [
              'Extravasated red cells',
              'Haemosiderin-laden macrophages',
            ]),
          }),
        }),
      ],
    };
  }

  if (pattern === 'Vasculitis') {
    const calibre = v.vessels || 'Superficial dermal small vessels';
    const feats = arr(v.featVasculitis);
    const mediumDx = ['Medium-vessel vasculitis', 'Cutaneous polyarteritis nodosa'].includes(dx);
    const calibreMismatch = (mediumDx && calibre !== 'Medium-sized vessels at the dermal-subcutaneous junction')
      || (dx === 'Calciphylaxis' && calibre !== 'Small vessels in the subcutis' && !has(feats, 'Mural calcification'));
    const settled = !sampling.missingSubcutisForDeepVessels && !calibreMismatch && feats.length > 0;

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 Vessel Calibre & Wall Injury vs Thrombotic Vasculopathy',
      state: settled ? 'settled' : 'next',
      summary: `${calibre}${feats.length ? ` (${feats.join(', ').toLowerCase()})` : ' \u2014 record mural necrosis, leukocytoclasia or thrombi'} \u2192 ${dx}.${calibreMismatch ? ' Sync vessel calibre/features with the selected vascular entity.' : ''}`,
      rule: 'Small-vessel leukocytoclastic vasculitis requires fibrinoid mural necrosis, intramural neutrophils, and leukocytoclasia (early <24\u201348 h DIF identifies IgA vasculitis); muscular arteries at the dermal\u2013subcutaneous junction indicate medium-vessel vasculitis / cutaneous polyarteritis nodosa; intraluminal fibrin thrombi with hyalinised dermal vessel walls characterise livedoid / occlusive vasculopathy; subcutaneous small-vessel mural calcification (Von Kossa+) with thrombi characterises calciphylaxis.',
      quickField: 'vessels',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'vessels', groupHeading: calibre },
      jumpField: 'featVasculitis',
      quickPills: [
        makeQuickPill({
          id: 'vasc-lcv',
          label: 'Small-vessel LCV',
          title: 'Apply superficial dermal small-vessel fibrinoid necrosis, intramural neutrophils, leukocytoclasia, and extravasated red cells',
          active: dx === 'Leukocytoclastic vasculitis' && has(feats, 'Fibrinoid necrosis of vessel walls') && has(feats, 'Leukocytoclasia'),
          values: v,
          buildPatch: () => ({
            dx: 'Leukocytoclastic vasculitis',
            vessels: 'Superficial dermal small vessels',
            featVasculitis: [
              'Fibrinoid necrosis of vessel walls',
              'Neutrophils in vessel walls',
              'Leukocytoclasia',
              'Extravasated red cells',
            ],
          }),
        }),
        makeQuickPill({
          id: 'vasc-cpan',
          label: 'Medium-vessel cPAN',
          title: 'Apply medium-sized vessels at the dermal-subcutaneous junction with fibrinoid necrosis and neutrophils',
          active: dx === 'Cutaneous polyarteritis nodosa' && calibre === 'Medium-sized vessels at the dermal-subcutaneous junction',
          values: v,
          buildPatch: () => ({
            dx: 'Cutaneous polyarteritis nodosa',
            vessels: 'Medium-sized vessels at the dermal-subcutaneous junction',
            featVasculitis: [
              'Fibrinoid necrosis of vessel walls',
              'Neutrophils in vessel walls',
              'Intraluminal thrombi',
            ],
          }),
        }),
        makeQuickPill({
          id: 'vasc-livedoid',
          label: 'Livedoid / Occlusive vasculopathy',
          title: 'Apply intraluminal thrombi and hyalinised vessel walls for livedoid vasculopathy',
          active: ['Livedoid vasculopathy', 'Occlusive vasculopathy'].includes(dx) && has(feats, 'Intraluminal thrombi') && has(feats, 'Hyalinised vessel walls'),
          values: v,
          buildPatch: () => ({
            dx: 'Livedoid vasculopathy',
            vessels: 'Superficial dermal small vessels',
            featVasculitis: [
              'Intraluminal thrombi',
              'Hyalinised vessel walls',
              'Extravasated red cells',
            ],
          }),
        }),
        makeQuickPill({
          id: 'vasc-calciphylaxis',
          label: 'Calciphylaxis',
          title: 'Apply subcutaneous small-vessel mural calcification and intraluminal thrombi',
          active: dx === 'Calciphylaxis' && has(feats, 'Mural calcification'),
          values: v,
          buildPatch: () => ({
            dx: 'Calciphylaxis',
            vessels: 'Small vessels in the subcutis',
            featVasculitis: [
              'Mural calcification',
              'Intraluminal thrombi',
            ],
          }),
        }),
      ],
    };
  }

  if (pattern === 'Vesiculobullous') {
    const level = v.blisterLevel || 'Subepidermal';
    const content = v.blisterContent || 'Eosinophils';
    const feats = arr(v.featBullous);
    const levelConflict = (dx === 'Pemphigus vulgaris' && level !== 'Suprabasal')
      || (dx === 'Pemphigus foliaceus' && level !== 'Subcorneal')
      || (['Bullous pemphigoid', 'Dermatitis herpetiformis', 'Linear IgA disease', 'Epidermolysis bullosa acquisita', 'Porphyria cutanea tarda'].includes(dx) && level !== 'Subepidermal');
    const settled = !levelConflict && (Boolean(v.blisterLevel) || feats.length > 0 || !PATTERN_LEVEL.has(dx));

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 Split-Level \u00d7 Blister Cell Gate',
      state: settled ? 'settled' : 'next',
      summary: `${level} split containing ${content.toLowerCase()}${feats.length ? ` (${feats.join(', ').toLowerCase()})` : ''} \u2192 ${dx}.${levelConflict ? ` Conflict: "${dx}" does not match a ${level.toLowerCase()} split.` : ''}`,
      rule: 'Subcorneal acantholysis favours pemphigus foliaceus (vs subcorneal pustular dermatosis / impetigo with neutrophils); suprabasal acantholysis with basal tombstoning favours pemphigus vulgaris; subepidermal + eosinophils favours bullous pemphigoid; subepidermal + papillary neutrophil microabscesses favours dermatitis herpetiformis (vs linear IgA disease); cell-poor subepidermal split favours epidermolysis bullosa acquisita or porphyria cutanea tarda (papillary festooning).',
      quickField: 'blisterLevel',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'blisterLevel', groupHeading: level },
      jumpField: 'blisterContent',
      quickPills: [
        makeQuickPill({
          id: 'vb-pf',
          label: 'Subcorneal + Acantholysis (PF)',
          title: 'Set subcorneal acantholytic split for pemphigus foliaceus',
          active: dx === 'Pemphigus foliaceus' && level === 'Subcorneal' && has(feats, 'Acantholysis'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Pemphigus foliaceus',
            blisterLevel: 'Subcorneal',
            blisterContent: 'Few inflammatory cells',
            featBullous: ensureItems(
              arr(cur.featBullous).filter((f) => f !== 'Tombstoning of basal keratinocytes'),
              'Acantholysis'
            ),
          }),
        }),
        makeQuickPill({
          id: 'vb-pv',
          label: 'Suprabasal + Tombstoning (PV)',
          title: 'Set suprabasal split with acantholysis and tombstoning of basal keratinocytes for pemphigus vulgaris',
          active: dx === 'Pemphigus vulgaris' && level === 'Suprabasal' && has(feats, 'Tombstoning of basal keratinocytes'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Pemphigus vulgaris',
            blisterLevel: 'Suprabasal',
            blisterContent: 'Few inflammatory cells',
            featBullous: ensureItems(cur.featBullous, ['Acantholysis', 'Tombstoning of basal keratinocytes']),
          }),
        }),
        makeQuickPill({
          id: 'vb-bp',
          label: 'Subepidermal + Eosinophils (BP)',
          title: 'Set subepidermal eosinophil-rich blister with adjacent eosinophilic spongiosis for bullous pemphigoid',
          active: dx === 'Bullous pemphigoid' && level === 'Subepidermal' && content === 'Eosinophils',
          values: v,
          buildPatch: (cur) => ({
            dx: 'Bullous pemphigoid',
            blisterLevel: 'Subepidermal',
            blisterContent: 'Eosinophils',
            cells: ensureItems(cur.cells?.length ? cur.cells : ['Lymphocytes'], 'Eosinophils'),
            featBullous: ensureItems(cur.featBullous, ['Eosinophilic spongiosis']),
          }),
        }),
        makeQuickPill({
          id: 'vb-dh',
          label: 'Subepidermal + Papillary Neutrophils (DH)',
          title: 'Set subepidermal neutrophilic blister with neutrophil microabscesses in the dermal papillae for dermatitis herpetiformis',
          active: dx === 'Dermatitis herpetiformis' && has(feats, 'Neutrophil microabscesses in the dermal papillae'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Dermatitis herpetiformis',
            blisterLevel: 'Subepidermal',
            blisterContent: 'Neutrophils',
            featBullous: ensureItems(cur.featBullous, ['Neutrophil microabscesses in the dermal papillae']),
          }),
        }),
        makeQuickPill({
          id: 'vb-lad',
          label: 'Subepidermal + Neutrophils (Linear IgA)',
          title: 'Set subepidermal neutrophilic blister for linear IgA disease',
          active: dx === 'Linear IgA disease' && level === 'Subepidermal' && content === 'Neutrophils',
          values: v,
          buildPatch: () => ({
            dx: 'Linear IgA disease',
            blisterLevel: 'Subepidermal',
            blisterContent: 'Neutrophils',
          }),
        }),
        makeQuickPill({
          id: 'vb-pct',
          label: 'Cell-poor + Festooning (PCT / EBA)',
          title: 'Set cell-poor subepidermal blister with festooning of dermal papillae for porphyria cutanea tarda',
          active: ['Porphyria cutanea tarda', 'Epidermolysis bullosa acquisita'].includes(dx) && content === 'Few inflammatory cells',
          values: v,
          buildPatch: (cur) => ({
            dx: 'Porphyria cutanea tarda',
            blisterLevel: 'Subepidermal',
            blisterContent: 'Few inflammatory cells',
            featBullous: ensureItems(cur.featBullous, ['Festooning of the dermal papillae']),
          }),
        }),
      ],
    };
  }

  if (pattern === 'Granulomatous') {
    const gType = v.granulomaType || 'Sarcoidal';
    const feats = arr(v.featGranulomatous);
    const typeConflict = (['Granuloma annulare', 'Necrobiosis lipoidica'].includes(dx) && !['Palisading', 'Interstitial'].includes(gType))
      || (dx === 'Sarcoidosis' && gType !== 'Sarcoidal');
    const settled = !typeConflict && (Boolean(v.granulomaType) || feats.length > 0 || !PATTERN_LEVEL.has(dx));

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 6-Subtype Granuloma Architecture Gate',
      state: settled ? 'settled' : 'next',
      summary: `${gType} granulomatous dermatitis${feats.length ? ` (${feats.join(', ').toLowerCase()})` : ''} \u2192 ${dx}.${typeConflict ? ` Conflict: "${dx}" does not match ${gType.toLowerCase()} granulomas.` : ''}`,
      rule: 'Discrete non-necrotising ("naked") sarcoidal granulomas favour sarcoidosis once infection and birefringent foreign material are excluded; palisading granulomas with increased central mucin characterise granuloma annulare, whereas horizontal pandermal tiers with plasma cells and dermal sclerosis characterise necrobiosis lipoidica; tuberculoid and suppurative granulomas mandate mycobacterial (ZN, Modified ZN) and fungal (PAS-D, GMS) screening.',
      quickField: 'granulomaType',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'granulomaType', groupHeading: gType },
      jumpField: 'featGranulomatous',
      quickPills: [
        makeQuickPill({
          id: 'gran-sarcoid',
          label: 'Sarcoidosis',
          title: 'Set discrete sarcoidal non-necrotising epithelioid granulomas',
          active: dx === 'Sarcoidosis' && gType === 'Sarcoidal',
          values: v,
          buildPatch: () => ({
            dx: 'Sarcoidosis',
            granulomaType: 'Sarcoidal',
          }),
        }),
        makeQuickPill({
          id: 'gran-ga',
          label: 'Granuloma annulare (+ Increased central mucin)',
          title: 'Set palisading granulomas with increased central mucin for granuloma annulare',
          active: dx === 'Granuloma annulare' && gType === 'Palisading' && has(feats, 'Increased central mucin'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Granuloma annulare',
            granulomaType: 'Palisading',
            featGranulomatous: ensureItems(cur.featGranulomatous, ['Increased central mucin']),
          }),
        }),
        makeQuickPill({
          id: 'gran-nl',
          label: 'Necrobiosis lipoidica (+ Layered + Plasma cells + Sclerosis)',
          title: 'Set palisading granulomas with layered granulomatous inflammation, plasma cells, and dermal sclerosis',
          active: dx === 'Necrobiosis lipoidica' && has(feats, 'Layered granulomatous inflammation'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Necrobiosis lipoidica',
            granulomaType: 'Palisading',
            featGranulomatous: ensureItems(cur.featGranulomatous, [
              'Layered granulomatous inflammation',
              'Plasma cells',
              'Dermal sclerosis',
            ]),
          }),
        }),
        makeQuickPill({
          id: 'gran-fb',
          label: '+ Polarisable foreign material',
          title: 'Set foreign-body granulomatous reaction with multinucleated giant cells and polarisable foreign material',
          active: gType === 'Foreign body' && has(feats, 'Polarisable foreign material'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Granulomatous dermatitis',
            granulomaType: 'Foreign body',
            featGranulomatous: ensureItems(cur.featGranulomatous, [
              'Multinucleated giant cells',
              'Polarisable foreign material',
            ]),
          }),
        }),
      ],
    };
  }

  if (pattern === 'Panniculitis') {
    const comp = v.compartment || 'Septal';
    const feats = arr(v.featPanniculitis);
    const hasVasc = has(feats, 'Vasculitis');
    const enConflict = dx === 'Erythema nodosum' && (comp === 'Lobular' || hasVasc);
    const settled = !sampling.missingSubcutisForPanniculitis && !enConflict && (feats.length > 0 || !PATTERN_LEVEL.has(dx));

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 Septal vs Lobular Compartment \u00d7 Vasculitis Gate',
      state: settled ? 'settled' : 'next',
      summary: `${comp} panniculitis${hasVasc ? ' with vasculitis' : ' without vasculitis'}${feats.length ? ` (${feats.join(', ').toLowerCase()})` : ''} \u2192 ${dx}.${enConflict ? ' Conflict: erythema nodosum is a septal panniculitis without vasculitis.' : ''}`,
      rule: 'Septal panniculitis without vasculitis showing septal fibrosis and Miescher radial granulomas characterises erythema nodosum; lobular panniculitis without vasculitis showing hyaline fat necrosis and lymphoid follicles characterises lupus panniculitis (exclude subcutaneous panniculitis-like T-cell lymphoma); septal sclerosis with lipomembranous fat necrosis characterises lipodermatosclerosis; lobular panniculitis with vasculitis indicates erythema induratum (nodular vasculitis).',
      quickField: 'compartment',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'compartment', groupHeading: comp === 'Septal and lobular' ? 'Septal' : comp },
      jumpField: 'featPanniculitis',
      quickPills: [
        makeQuickPill({
          id: 'pan-en',
          label: 'Erythema nodosum (+ Septal + Miescher)',
          title: 'Set septal panniculitis with septal thickening/fibrosis and Miescher radial granulomas',
          active: dx === 'Erythema nodosum' && comp === 'Septal' && has(feats, 'Miescher radial granulomas') && !hasVasc,
          values: v,
          buildPatch: (cur) => ({
            dx: 'Erythema nodosum',
            compartment: 'Septal',
            featPanniculitis: ensureItems(
              arr(cur.featPanniculitis).filter((f) => f !== 'Vasculitis'),
              ['Septal thickening and fibrosis', 'Miescher radial granulomas']
            ),
          }),
        }),
        makeQuickPill({
          id: 'pan-lupus',
          label: 'Lupus panniculitis (+ Hyaline + Follicles)',
          title: 'Set lobular panniculitis with hyaline fat necrosis and lymphoid follicles',
          active: dx === 'Lupus panniculitis' && comp === 'Lobular' && has(feats, 'Hyaline fat necrosis'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Lupus panniculitis',
            compartment: 'Lobular',
            featPanniculitis: ensureItems(
              arr(cur.featPanniculitis).filter((f) => f !== 'Vasculitis'),
              ['Hyaline fat necrosis', 'Lymphoid follicles']
            ),
          }),
        }),
        makeQuickPill({
          id: 'pan-lds',
          label: 'Lipodermatosclerosis (+ Lipomembranous)',
          title: 'Set mixed septal and lobular panniculitis with septal fibrosis and lipomembranous change',
          active: dx === 'Lipodermatosclerosis' && has(feats, 'Lipomembranous change'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Lipodermatosclerosis',
            compartment: 'Septal and lobular',
            featPanniculitis: ensureItems(cur.featPanniculitis, [
              'Septal thickening and fibrosis',
              'Lipomembranous change',
            ]),
          }),
        }),
        makeQuickPill({
          id: 'pan-vasc',
          label: '+ Vasculitis',
          title: 'Toggle subcutaneous vasculitis (vasculitic panniculitis / erythema induratum)',
          active: hasVasc,
          values: v,
          buildPatch: (cur) => {
            const turningOff = has(cur.featPanniculitis, 'Vasculitis');
            return {
              ...toggleArrayItemPatch(cur, 'featPanniculitis', 'Vasculitis'),
              ...(!turningOff && cur.dx === 'Erythema nodosum' ? { dx: 'Panniculitis', compartment: 'Lobular' } : {}),
            };
          },
        }),
      ],
    };
  }

  if (pattern === 'Sclerosing') {
    const feats = arr(v.featSclerosing);
    const settled = !PATTERN_LEVEL.has(dx) || feats.length > 1;
    const morphoeaFeats = [
      'Thickened hyalinised collagen bundles',
      'Loss of periadnexal fat',
      'Squared-off biopsy edges',
    ];
    const lsFeats = [
      'Homogenised papillary dermis',
      'Band-like infiltrate beneath the sclerotic zone',
      'Epidermal atrophy',
    ];

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 Pandermal Reticular Sclerosis vs Papillary Homogenisation',
      state: settled ? 'settled' : 'next',
      summary: `Sclerosing pattern (${feats.length ? feats.join(', ').toLowerCase() : 'thickened hyalinised collagen bundles'}) \u2192 ${dx}.`,
      rule: 'Morphoea produces a squared-off punch outline with thickened hyalinised reticular collagen bundles, trapped atrophic eccrine glands, loss of periadnexal fat cushions, and deep lymphoplasmacytic cuffs; lichen sclerosus shows epidermal atrophy, follicular plugging, a pale homogenised papillary dermis, and an underlying band-like lymphocytic infiltrate.',
      quickField: 'dx',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Sclerosing' },
      jumpField: 'featSclerosing',
      quickPills: [
        makeQuickPill({
          id: 'scl-morphoea',
          label: 'Morphoea',
          title: 'Apply thickened hyalinised collagen bundles, loss of periadnexal fat, and squared-off biopsy edges',
          active: dx === 'Morphoea' && morphoeaFeats.every((f) => has(feats, f)),
          values: v,
          buildPatch: () => ({
            dx: 'Morphoea',
            infiltrate: 'Superficial and deep perivascular',
            cells: ['Lymphocytes', 'Plasma cells'],
            featSclerosing: morphoeaFeats,
          }),
        }),
        makeQuickPill({
          id: 'scl-ls',
          label: 'Lichen sclerosus',
          title: 'Apply homogenised papillary dermis, band-like infiltrate beneath sclerotic zone, and epidermal atrophy',
          active: dx === 'Lichen sclerosus' && lsFeats.every((f) => has(feats, f)),
          values: v,
          buildPatch: () => ({
            dx: 'Lichen sclerosus',
            infiltrate: 'Band-like',
            cells: ['Lymphocytes'],
            featSclerosing: lsFeats,
          }),
        }),
      ],
    };
  }

  if (pattern === 'Folliculitis') {
    const feats = arr(v.featFollicular);
    const missingYeasts = dx === 'Pityrosporum folliculitis' && !has(feats, 'Yeasts in the follicle');
    const missingMites = dx === 'Demodex folliculitis' && !has(feats, 'Demodex mites');
    const settled = !missingYeasts && !missingMites && (feats.length > 0 || !PATTERN_LEVEL.has(dx));

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 Suppurative, Fungal, Demodex & Eosinophilic Folliculitis Gate',
      state: settled ? 'settled' : 'next',
      summary: `Folliculitis (${feats.length ? feats.join(', ').toLowerCase() : 'no follicular features ticked'}) \u2192 ${dx}.${missingYeasts ? ' Record yeasts in the follicle (+ PAS-D) for Pityrosporum folliculitis.' : ''}${missingMites ? ' Record Demodex mites in the follicle for Demodex folliculitis.' : ''}`,
      rule: 'Acute suppurative folliculitis fills the follicle with neutrophils and provokes a foreign-body giant-cell reaction when ruptured; abundant intraluminal budding yeasts (PAS-D positive) characterise Pityrosporum (Malassezia) folliculitis; intraluminal Demodex mites with perifollicular inflammation support Demodex folliculitis; infundibular eosinophilic exocytosis characterises eosinophilic folliculitis.',
      quickField: 'dx',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Folliculitis' },
      jumpField: 'featFollicular',
      quickPills: [
        makeQuickPill({
          id: 'fol-supp',
          label: '+ Neutrophils & Ruptured follicle',
          title: 'Set acute suppurative folliculitis with follicular rupture',
          active: dx === 'Folliculitis' && has(feats, 'Neutrophils in the follicle') && has(feats, 'Ruptured follicle'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Folliculitis',
            featFollicular: ensureItems(cur.featFollicular, ['Neutrophils in the follicle', 'Ruptured follicle']),
          }),
        }),
        makeQuickPill({
          id: 'fol-pityrosporum',
          label: 'Pityrosporum folliculitis (+ Yeasts + PASD+)',
          title: 'Set Pityrosporum folliculitis with yeasts in the follicle and positive PAS-D',
          active: dx === 'Pityrosporum folliculitis' && has(feats, 'Yeasts in the follicle') && v.pasd === 'Positive',
          values: v,
          buildPatch: (cur) => ({
            dx: 'Pityrosporum folliculitis',
            pasd: 'Positive',
            featFollicular: ensureItems(cur.featFollicular, ['Yeasts in the follicle']),
          }),
        }),
        makeQuickPill({
          id: 'fol-demodex',
          label: 'Demodex folliculitis (+ Demodex mites)',
          title: 'Set Demodex folliculitis with Demodex mites in the follicular lumen',
          active: dx === 'Demodex folliculitis' && has(feats, 'Demodex mites'),
          values: v,
          buildPatch: (cur) => ({
            dx: 'Demodex folliculitis',
            featFollicular: ensureItems(cur.featFollicular, ['Demodex mites']),
          }),
        }),
        makeQuickPill({
          id: 'fol-eos',
          label: 'Eosinophilic folliculitis',
          title: 'Set eosinophilic folliculitis with eosinophils in the follicular epithelium',
          active: dx === 'Eosinophilic folliculitis' && has(feats, 'Eosinophils in the follicular epithelium'),
          values: v,
          buildPatch: () => ({
            dx: 'Eosinophilic folliculitis',
            cells: ['Eosinophils', 'Lymphocytes'],
            featFollicular: ['Eosinophils in the follicular epithelium'],
          }),
        }),
      ],
    };
  }

  if (pattern === 'Neutrophilic dermatosis') {
    const feats = arr(v.featNeutrophilic);
    const settled = feats.length > 0 || !PATTERN_LEVEL.has(dx);

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 Sterile Non-Vasculitic Dermal Neutrophilia Gate',
      state: settled ? 'settled' : 'next',
      summary: `Neutrophilic dermatosis (${feats.length ? feats.join(', ').toLowerCase() : 'select papillary oedema vs ulcerating abscess'}) \u2192 ${dx}.`,
      rule: 'Sweet syndrome combines marked papillary dermal oedema with a dense diffuse mature neutrophilic infiltrate and leukocytoclasia without primary fibrinoid vasculitis; pyoderma gangrenosum shows epidermal ulceration and deep dermal neutrophilic abscess formation. Exclude infection (Gram, PAS-D, GMS, ZN) and histiocytoid/myeloid blasts before releasing.',
      quickField: 'dx',
      alwaysShowQuickField: true,
      atlasTarget: { fieldId: 'pattern', groupHeading: 'Neutrophilic dermatosis' },
      jumpField: 'featNeutrophilic',
      quickPills: [
        makeQuickPill({
          id: 'neut-sweet',
          label: 'Sweet syndrome (+ Marked papillary oedema + Leukocytoclasia)',
          title: 'Set Sweet syndrome with dense diffuse neutrophils, marked papillary dermal oedema, and leukocytoclasia',
          active: dx === 'Sweet syndrome' && has(feats, 'Marked papillary dermal oedema') && has(feats, 'Leukocytoclasia'),
          values: v,
          buildPatch: () => ({
            dx: 'Sweet syndrome',
            infiltrate: 'Diffuse',
            density: 'Dense',
            cells: ['Neutrophils'],
            featNeutrophilic: ['Marked papillary dermal oedema', 'Leukocytoclasia'],
          }),
        }),
        makeQuickPill({
          id: 'neut-pg',
          label: 'Pyoderma gangrenosum (+ Ulceration + Dermal abscess)',
          title: 'Set pyoderma gangrenosum with ulceration and dermal abscess formation',
          active: dx === 'Pyoderma gangrenosum' && has(feats, 'Ulceration') && has(feats, 'Dermal abscess formation'),
          values: v,
          buildPatch: () => ({
            dx: 'Pyoderma gangrenosum',
            infiltrate: 'Diffuse',
            density: 'Dense',
            cells: ['Neutrophils'],
            featNeutrophilic: ['Ulceration', 'Dermal abscess formation'],
          }),
        }),
      ],
    };
  }

  if (pattern === GVHD) {
    const {
      nihCategory,
      phase,
      isAcute,
      autoLerner,
      effectiveLerner,
      hasApoptosis,
      missingMinimalApoptosis,
      missingPossibleDdx,
      lernerConflict,
    } = gvhdInfo;
    const feats = arr(v.gvhdFeatures);
    const settled = !missingMinimalApoptosis
      && !missingPossibleDdx
      && !lernerConflict
      && (nihCategory === 'Not GVHD' || feats.length > 0);

    const lernerAtlasGroup = ['I', 'II', 'III', 'IV'].includes(effectiveLerner || autoLerner)
      ? (effectiveLerner || autoLerner)
      : 'II';
    const atlasTarget = isAcute
      ? { fieldId: 'lerner', groupHeading: lernerAtlasGroup }
      : { fieldId: 'nih', groupHeading: 'Categories' };

    const gvhdPills = [];
    if (lernerConflict) {
      gvhdPills.push(
        makeQuickPill({
          id: 'gvhd-sync-lerner',
          label: `Sync Lerner \u2192 Auto (grade ${autoLerner})`,
          title: `Reset manual Lerner grade "${v.lerner}" to Auto (features derive grade ${autoLerner})`,
          active: false,
          values: v,
          buildPatch: () => ({ lerner: 'Auto' }),
        })
      );
    }
    gvhdPills.push(
      makeQuickPill({
        id: 'gvhd-acute-ii',
        label: 'Acute \u00b7 Basal apoptosis + Satellitosis',
        title: 'Set Acute Likely GVHD with basal vacuolar change, basal keratinocyte apoptosis, and lymphocyte satellitosis (Lerner II)',
        active: isAcute && nihCategory === 'Likely GVHD' && hasApoptosis && has(feats, 'Lymphocyte satellitosis'),
        values: v,
        buildPatch: (cur) => ({
          nih: 'Likely GVHD',
          gvhdPhase: 'Acute',
          lerner: 'Auto',
          gvhdFeatures: ensureItems(cur.gvhdFeatures, [
            'Basal vacuolar change',
            'Apoptotic keratinocytes in the basal layer',
            'Lymphocyte satellitosis',
          ]),
        }),
      }),
      makeQuickPill({
        id: 'gvhd-adnexal',
        label: '+ Follicular / Acrosyringeal apoptosis',
        title: 'Toggle apoptotic cells in follicular epithelium and acrosyringium',
        active: has(feats, 'Apoptotic cells in the follicular epithelium') && has(feats, 'Apoptotic cells in the acrosyringium'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'gvhdFeatures', [
          'Apoptotic cells in the follicular epithelium',
          'Apoptotic cells in the acrosyringium',
        ]),
      }),
      makeQuickPill({
        id: 'gvhd-clefts',
        label: '+ Subepidermal clefts (Lerner III)',
        title: 'Toggle subepidermal clefts (derives Lerner grade III)',
        active: has(feats, 'Subepidermal clefts'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'gvhdFeatures', 'Subepidermal clefts'),
      }),
      makeQuickPill({
        id: 'gvhd-separation',
        label: '+ Epidermal separation (Lerner IV)',
        title: 'Toggle complete separation of the epidermis (derives Lerner grade IV)',
        active: has(feats, 'Separation of the epidermis'),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'gvhdFeatures', 'Separation of the epidermis'),
      }),
      makeQuickPill({
        id: 'gvhd-chronic-lp',
        label: 'Chronic \u00b7 Lichen planus-like',
        title: 'Switch to Chronic, lichen planus-like GVHD',
        active: phase === 'Chronic, lichen planus-like',
        values: v,
        buildPatch: (cur) => ({
          nih: 'Likely GVHD',
          gvhdPhase: 'Chronic, lichen planus-like',
          infiltrate: 'Band-like',
          gvhdFeatures: ensureItems(cur.gvhdFeatures, [
            'Lichen planus-like changes',
            'Apoptotic keratinocytes in the basal layer',
            'Perieccrine inflammation',
          ]),
        }),
      }),
      makeQuickPill({
        id: 'gvhd-chronic-morphoea',
        label: 'Chronic \u00b7 Morphoea-like',
        title: 'Switch to Chronic, morphoea-like sclerotic GVHD',
        active: phase === 'Chronic, morphoea-like',
        values: v,
        buildPatch: () => ({
          nih: 'Likely GVHD',
          gvhdPhase: 'Chronic, morphoea-like',
          gvhdFeatures: ['Sclerosis of the reticular dermis'],
        }),
      })
    );

    const statusNotes = [];
    if (missingMinimalApoptosis) {
      statusNotes.push('Warning: Likely acute GVHD requires keratinocyte apoptosis in epidermis, follicle, or acrosyringium.');
    }
    if (missingPossibleDdx) {
      statusNotes.push('Possible GVHD: record competing causes (e.g. drug eruption, conditioning toxicity) in Differential diagnosis.');
    }
    if (lernerConflict) {
      statusNotes.push(`Manual Lerner grade ${v.lerner} conflicts with ticked features (auto grade ${autoLerner}).`);
    }

    return {
      id: 'pattern_discriminator',
      title: 'Gate 2 \u00b7 NIH 2014 Category & Auto-Lerner Grade (0\u2013IV) Gate',
      state: settled ? 'settled' : 'next',
      summary: `${nihCategory} \u00b7 ${phase}${isAcute && nihCategory === 'Likely GVHD' ? ` \u00b7 Lerner grade ${effectiveLerner || autoLerner} (auto: ${autoLerner})` : ''}.${statusNotes.length ? ` ${statusNotes.join(' ')}` : ''}`,
      rule: 'NIH 2014 Pathology Working Group minimal criterion is apoptosis in the basal/lower spinous epidermis, follicular infundibulum/outer root sheath, or acrosyringium (dermal eosinophils do not exclude GVHD). Acute GVHD only is Lerner-graded (I vacuolar; II apoptosis; III subepidermal clefts; IV epidermal separation) and printed only with Likely GVHD.',
      quickField: 'nih',
      alwaysShowQuickField: true,
      atlasTarget,
      jumpField: missingPossibleDdx ? 'differential' : 'gvhdFeatures',
      source: SRC.nihGvhd,
      quickPills: gvhdPills,
    };
  }

  // No significant abnormality — Hidden-dermatosis checklist
  return {
    id: 'pattern_discriminator',
    title: 'Gate 2 \u00b7 Invisible Dermatosis Exclusion Checklist',
    state: Boolean(v.pattern === NSA) ? 'settled' : 'next',
    summary: 'No significant histological abnormality on routine H&E \u2014 verify subtle "invisible" dermatoses before releasing.',
    rule: 'Before calling a rash or pruritus biopsy normal, exclude stratum corneum dermatophytes (PAS-D), dermal mucinosis / tumid lupus (Alcian blue), papillary dermal macular amyloid (Congo red), urticaria pigmentosa / mastocytosis (Giemsa / CD117), urticaria, subtle squared-off morphoea, and non-bullous pemphigoid (DIF).',
    atlasTarget: { fieldId: 'pattern', groupHeading: 'Spongiotic' },
    jumpField: 'additionalNotes',
    quickPills: [
      makeQuickPill({
        id: 'nsa-dif-neg',
        label: 'DIF: Negative',
        title: 'Record negative direct immunofluorescence panel',
        active: v.dif === 'Negative',
        values: v,
        buildPatch: () => ({ dif: 'Negative' }),
      }),
      makeQuickPill({
        id: 'nsa-to-spongiotic',
        label: 'Switch \u2192 Spongiotic',
        title: 'Switch to Spongiotic pattern (subtle eczema / dermatophytosis)',
        active: false,
        values: v,
        buildPatch: (cur) => buildPatternSwitchPatch(cur, 'Spongiotic'),
      }),
      makeQuickPill({
        id: 'nsa-to-urticaria',
        label: 'Switch \u2192 Urticaria',
        title: 'Switch to Perivascular / Urticaria',
        active: false,
        values: v,
        buildPatch: (cur) => buildPatternSwitchPatch(cur, 'Perivascular', { dx: 'Urticaria' }),
      }),
      makeQuickPill({
        id: 'nsa-to-morphoea',
        label: 'Switch \u2192 Morphoea',
        title: 'Switch to Sclerosing / Morphoea',
        active: false,
        values: v,
        buildPatch: (cur) => buildPatternSwitchPatch(cur, 'Sclerosing', { dx: 'Morphoea' }),
      }),
    ],
  };
}

/**
 * Derive the complete 3-Gate Weedon / Ackerman / NIH 2014 GVHD / DIF algorithmic state
 * for `skin_inflammatory`.
 */
export function deriveSkinInflammatory(values = {}, schema = null) {
  const v = values || {};
  const effSchema = schema || SKIN_DX_SCHEMA_STUB;
  const rawPattern = str(v.pattern);
  const pattern = patternOf(v);
  const dx = dxOf(v, effSchema);
  const sampling = deriveSamplingAdequacy(v, pattern, dx);
  const stainInfo = deriveRecommendedStains(v, effSchema);

  // GVHD state
  const nihCategory = nihOf(v);
  const gvhdPhase = v.gvhdPhase || 'Acute';
  const isAcuteGvhd = ['Acute', 'Acute and chronic'].includes(gvhdPhase);
  const autoLerner = lernerOf({ ...v, lerner: 'Auto' });
  const effectiveLerner = isAcuteGvhd ? lernerOf(v) : '';
  const hasGvhdApoptosis = GVHD_APOPTOSIS_FEATURES.some((x) => has(v.gvhdFeatures, x));
  const missingMinimalApoptosis = pattern === GVHD && isAcuteGvhd && nihCategory === 'Likely GVHD' && !hasGvhdApoptosis;
  const missingPossibleDdx = pattern === GVHD && nihCategory === 'Possible GVHD' && !str(v.differential);
  const lernerConflict = Boolean(
    pattern === GVHD
    && isAcuteGvhd
    && nihCategory === 'Likely GVHD'
    && v.lerner
    && !['Auto', 'Not graded'].includes(v.lerner)
    && v.lerner !== autoLerner
  );

  const gvhdInfo = {
    nihCategory,
    phase: gvhdPhase,
    isAcute: isAcuteGvhd,
    autoLerner,
    effectiveLerner,
    hasApoptosis: hasGvhdApoptosis,
    missingMinimalApoptosis,
    missingPossibleDdx,
    lernerConflict,
  };

  // DIF confirmation & mismatch state
  const difStatus = v.dif || 'Not performed';
  const difDeposit = v.difPattern || 'Linear IgG and C3 along the basement membrane zone';
  const expectedDif = (pattern !== GVHD && pattern !== NSA && DIF_DEFINES[dx]) ? DIF_DEFINES[dx] : null;
  const isDifConfirmed = Boolean(
    expectedDif
    && difStatus === 'Positive'
    && v.difPattern === expectedDif
  );
  const isDifConfirmedViaDefault = Boolean(
    expectedDif
    && difStatus === 'Positive'
    && (!v.difPattern && expectedDif === 'Linear IgG and C3 along the basement membrane zone')
  );
  const difConfirmed = isDifConfirmed || isDifConfirmedViaDefault;
  const difMismatch = Boolean(
    expectedDif
    && difStatus === 'Positive'
    && v.difPattern
    && v.difPattern !== 'Other'
    && v.difPattern !== expectedDif
  );
  const difOtherBlank = difStatus === 'Positive' && v.difPattern === 'Other' && !str(v.difOther);
  const pasdConflict = pattern !== GVHD && pattern !== NSA && dx === 'Dermatophytosis' && v.pasd !== 'Positive';

  // ---------- Gate 1: Sampling, Depth, DIF Receipt & Reaction Pattern ----------
  const gate1Settled = Boolean(rawPattern) && !sampling.hasDepthConflict;
  const gate1Pills = SKIN_PATTERNS.map((pat) => makeQuickPill({
    id: `pat-${pat}`,
    label: SHORT_PATTERN_PILL_LABELS[pat] || pat,
    title: `Switch reaction pattern to "${pat}" and reset diagnosis to its pattern-level default`,
    active: pattern === pat && Boolean(rawPattern),
    values: v,
    buildPatch: (cur) => buildPatternSwitchPatch(cur, pat),
  }));

  const gate1SummaryBits = [
    `${sampling.procedure} reaching ${sampling.depth.toLowerCase()}`,
    sampling.difLabel,
    `Dominant pattern: ${pattern}`,
  ];
  if (sampling.warnings.length) {
    gate1SummaryBits.push(sampling.warnings.join(' '));
  }

  const gate1Step = {
    id: 'sampling_pattern',
    title: 'Gate 1 \u00b7 Biopsy Depth, DIF Receipt & Dominant Reaction Pattern',
    state: gate1Settled ? 'settled' : 'next',
    summary: `${gate1SummaryBits.join(' \u00b7 ')}.`,
    rule: 'RCPath G075 v3: panniculitis and medium/subcutaneous vasculitis require deep punch or incisional biopsies including subcutis; immunobullous DIF requires perilesional fresh/Michel\u2019s skin (within 5\u201310 mm), whereas vasculitis DIF requires a fresh lesion (<24\u201348 h).',
    quickField: 'pattern',
    alwaysShowQuickField: true,
    quickPills: gate1Pills,
    atlasTarget: { fieldId: 'pattern', groupHeading: pattern },
    jumpField: sampling.hasDepthConflict ? 'depth' : 'pattern',
    source: SRC.rcpath,
  };

  // ---------- Gate 2: Dynamic Pattern Discriminator ----------
  const gate2Step = buildGate2Step(v, pattern, dx, sampling, gvhdInfo);

  // ---------- Gate 3: Special Stains & Direct Immunofluorescence (DIF) Confirmation Gate ----------
  let difAtlasHeading = 'Linear IgG and C3 along the basement membrane zone';
  if (difStatus === 'Positive' && ILLUSTRATED_DIF_PATTERNS.has(difDeposit)) {
    difAtlasHeading = difDeposit;
  } else if (expectedDif && ILLUSTRATED_DIF_PATTERNS.has(expectedDif)) {
    difAtlasHeading = expectedDif;
  } else if (dx === 'Cutaneous lupus erythematosus' || dx === 'Lupus panniculitis') {
    difAtlasHeading = 'Granular IgG, IgM and C3 along the basement membrane zone';
  }

  const pasdMandatoryUnrecorded = ['Spongiotic', 'Psoriasiform', 'Folliculitis'].includes(pattern)
    && (v.pasd || 'Not performed') === 'Not performed';
  const mucinIndicatedUnrecorded = ['Cutaneous lupus erythematosus', 'Dermatomyositis', 'Granuloma annulare'].includes(dx)
    && (v.mucin || 'Not performed') === 'Not performed';
  const organismsIndicatedUnrecorded = (
    (pattern === 'Granulomatous' && ['Sarcoidal', 'Tuberculoid', 'Suppurative'].includes(v.granulomaType || 'Sarcoidal') && arr(v.organisms).length === 0)
    || (pattern === 'Neutrophilic dermatosis' && arr(v.organisms).length === 0 && (v.pasd || 'Not performed') === 'Not performed')
  );
  const difIndicatedUnrecorded = (pattern === 'Vesiculobullous' || Boolean(expectedDif))
    && difStatus === 'Not performed';

  const gate3Settled = !difMismatch
    && !difOtherBlank
    && !pasdConflict
    && !pasdMandatoryUnrecorded
    && !mucinIndicatedUnrecorded
    && !organismsIndicatedUnrecorded
    && !difIndicatedUnrecorded;

  const stainReadouts = [];
  if (pattern !== NSA) {
    stainReadouts.push(`PAS-D: ${v.pasd || 'Not performed'}`);
    if ((v.mucin && v.mucin !== 'Not performed') || mucinIndicatedUnrecorded) {
      stainReadouts.push(`Alcian blue: ${v.mucin || 'Not performed'}`);
    }
    if (arr(v.organisms).length) {
      stainReadouts.push(`Organism stains negative: ${arr(v.organisms).join(', ')}`);
    }
  }
  if (difStatus === 'Positive') {
    stainReadouts.push(`DIF: Positive (${v.difPattern || 'Linear IgG and C3 along the basement membrane zone'})`);
  } else {
    stainReadouts.push(`DIF: ${difStatus}`);
  }

  let difUpgradeNote = '';
  if (difMismatch) {
    difUpgradeNote = ` Conflict: ${dx} expects "${expectedDif}" rather than "${v.difPattern}".`;
  } else if (difOtherBlank) {
    difUpgradeNote = ' Describe the custom immunofluorescence deposit in "Describe the deposits".';
  } else if (pasdConflict) {
    difUpgradeNote = ' Conflict: Dermatophytosis requires a positive PAS-D stain.';
  } else if (expectedDif) {
    difUpgradeNote = difConfirmed
      ? ` Confirmatory DIF recorded \u2014 printed diagnosis upgrades automatically to standalone "${dx.toUpperCase().replace('IGA', 'IgA')}".`
      : ` Recording confirmatory DIF ("${expectedDif}") upgrades the printed diagnosis from "..., in keeping with ${dx}" to standalone definitive wording.`;
  }

  const gate3Pills = [
    makeQuickPill({
      id: 'dif-linear-igg-c3',
      label: 'DIF: Linear IgG+C3 BMZ [BP/EBA]',
      title: 'Record positive DIF: Linear IgG and C3 along the basement membrane zone (confirms Bullous pemphigoid / EBA)',
      active: difStatus === 'Positive' && difDeposit === 'Linear IgG and C3 along the basement membrane zone',
      values: v,
      buildPatch: () => ({
        dif: 'Positive',
        difPattern: 'Linear IgG and C3 along the basement membrane zone',
      }),
    }),
    makeQuickPill({
      id: 'dif-intercellular-igg-c3',
      label: 'DIF: Intercellular IgG+C3 [Pemphigus]',
      title: 'Record positive DIF: Intercellular IgG and C3 in the epidermis (confirms Pemphigus vulgaris / foliaceus)',
      active: difStatus === 'Positive' && difDeposit === 'Intercellular IgG and C3 in the epidermis',
      values: v,
      buildPatch: () => ({
        dif: 'Positive',
        difPattern: 'Intercellular IgG and C3 in the epidermis',
      }),
    }),
    makeQuickPill({
      id: 'dif-granular-iga-dh',
      label: 'DIF: Granular papillary IgA [DH]',
      title: 'Record positive DIF: Granular IgA in the dermal papillae (confirms Dermatitis herpetiformis)',
      active: difStatus === 'Positive' && difDeposit === 'Granular IgA in the dermal papillae',
      values: v,
      buildPatch: () => ({
        dif: 'Positive',
        difPattern: 'Granular IgA in the dermal papillae',
      }),
    }),
    makeQuickPill({
      id: 'dif-linear-iga',
      label: 'DIF: Linear IgA BMZ',
      title: 'Record positive DIF: Linear IgA along the basement membrane zone (confirms Linear IgA disease)',
      active: difStatus === 'Positive' && difDeposit === 'Linear IgA along the basement membrane zone',
      values: v,
      buildPatch: () => ({
        dif: 'Positive',
        difPattern: 'Linear IgA along the basement membrane zone',
      }),
    }),
    makeQuickPill({
      id: 'dif-vascular-iga',
      label: 'DIF: Vascular IgA+C3',
      title: 'Record positive DIF: Perivascular IgA and C3 in superficial dermal vessels (confirms IgA vasculitis)',
      active: difStatus === 'Positive' && difDeposit === 'Perivascular IgA and C3 in superficial dermal vessels',
      values: v,
      buildPatch: () => ({
        dif: 'Positive',
        difPattern: 'Perivascular IgA and C3 in superficial dermal vessels',
      }),
    }),
    makeQuickPill({
      id: 'dif-lupus-band',
      label: 'DIF: Lupus band',
      title: 'Record positive DIF: Granular IgG, IgM and C3 along the basement membrane zone (lupus band)',
      active: difStatus === 'Positive' && difDeposit === 'Granular IgG, IgM and C3 along the basement membrane zone',
      values: v,
      buildPatch: () => ({
        dif: 'Positive',
        difPattern: 'Granular IgG, IgM and C3 along the basement membrane zone',
      }),
    }),
    makeQuickPill({
      id: 'dif-negative',
      label: 'DIF: Negative',
      title: 'Record negative direct immunofluorescence panel (IgA, IgG, IgM, C3, C1q and fibrinogen all negative)',
      active: difStatus === 'Negative',
      values: v,
      buildPatch: () => ({ dif: 'Negative' }),
    }),
    makeQuickPill({
      id: 'pasd-negative',
      label: 'PASD: Negative',
      title: 'Record negative PAS-D fungal screen',
      active: v.pasd === 'Negative',
      values: v,
      buildPatch: () => ({ pasd: 'Negative' }),
    }),
  ];

  if (['Interface (vacuolar)', 'Granulomatous', 'Perivascular'].includes(pattern)) {
    gate3Pills.push(
      makeQuickPill({
        id: 'alcian-increased',
        label: 'Alcian blue: Increased mucin',
        title: 'Record increased dermal mucin on Alcian blue stain',
        active: v.mucin === 'Increased dermal mucin',
        values: v,
        buildPatch: () => ({ mucin: 'Increased dermal mucin' }),
      })
    );
  }
  if (['Granulomatous', 'Neutrophilic dermatosis', 'Folliculitis', 'Panniculitis'].includes(pattern)) {
    const orgBattery = ['Gram', 'Ziehl-Neelsen', 'Fite', 'Grocott'];
    gate3Pills.push(
      makeQuickPill({
        id: 'organisms-neg-battery',
        label: 'Organisms neg: Gram/ZN/Fite/Grocott',
        title: 'Toggle negative Gram, Ziehl-Neelsen, Fite, and Grocott organism stains',
        active: orgBattery.every((o) => has(v.organisms, o)),
        values: v,
        buildPatch: (cur) => toggleArrayItemPatch(cur, 'organisms', orgBattery),
      })
    );
  }

  const gate3QuickField = (pattern === 'Vesiculobullous' || Boolean(expectedDif) || difStatus === 'Positive' || pattern === NSA)
    ? 'dif'
    : 'pasd';

  const gate3Step = {
    id: 'ancillary_dif_stains',
    title: 'Gate 3 \u00b7 Special Stains & Direct Immunofluorescence (DIF) Confirmation Gate',
    state: gate3Settled ? 'settled' : 'next',
    summary: `${stainReadouts.join(' \u00b7 ')}.${difUpgradeNote}`,
    rule: 'PAS-D is mandatory across spongiotic, psoriasiform, and follicular biopsies to exclude tinea/Malassezia; Alcian blue highlights dermal mucin in lupus, dermatomyositis, and granuloma annulare; Gram, ZN, Modified ZN (Fite), and Grocott exclude organisms in granulomatous and neutrophilic dermatoses. Confirmatory DIF (n-serrated BP vs u-serrated EBA, intercellular pemphigus, papillary granular IgA in DH, linear IgA, vascular IgA) upgrades qualified "in keeping with" diagnoses to standalone entities.',
    quickField: gate3QuickField,
    alwaysShowQuickField: true,
    quickPills: gate3Pills,
    atlasTarget: { fieldId: 'difPattern', groupHeading: difAtlasHeading },
    jumpField: difMismatch ? 'difPattern' : (difOtherBlank ? 'difOther' : gate3QuickField),
    source: SRC.rcpath,
  };

  const funnelSteps = [gate1Step, gate2Step, gate3Step];

  // ---------- Headline, Basis, Next Gate & Manual Override Detection ----------
  const diagnosisLine = mainLine(v, effSchema);
  const qualifier = (pattern !== GVHD && pattern !== NSA && !PATTERN_LEVEL.has(dx))
    ? qualifierOf(v, dx)
    : '';
  const basePhrase = (pattern !== GVHD && pattern !== NSA)
    ? `${patternPhrase(v, dx)}${cellSuffix(v)}`
    : '';

  const scoreBadges = [];
  let headlineCore = '';
  let basis = '';

  if (pattern === NSA) {
    headlineCore = 'No significant histological abnormality';
    basis = 'RCPath G075 v3 \u00b7 Invisible dermatosis exclusion screen';
  } else if (pattern === GVHD) {
    headlineCore = nihCategory === 'Not GVHD'
      ? 'No evidence of graft-versus-host disease'
      : `${gvhdPhase} GVHD (${nihCategory})`;
    if (isAcuteGvhd && nihCategory === 'Likely GVHD' && effectiveLerner && effectiveLerner !== '0') {
      scoreBadges.push(`Lerner grade ${effectiveLerner}`);
    }
    basis = 'NIH 2014 GVHD Pathology Working Group \u00b7 Lerner Grading';
  } else if (PATTERN_LEVEL.has(dx)) {
    headlineCore = dx;
    if (cellSuffix(v)) scoreBadges.push('with eosinophils/cells');
    basis = `RCPath G075 v3 \u00b7 ${pattern} reaction pattern`;
  } else {
    headlineCore = qualifier ? `${dx} (${qualifier})` : dx;
    if (difConfirmed) scoreBadges.push('DIF confirmed');
    else if (expectedDif && difStatus === 'Not performed') scoreBadges.push('DIF pending');
    basis = expectedDif
      ? 'RCPath G075 v3 \u00b7 Integrated H&E + Direct Immunofluorescence'
      : `RCPath G075 v3 \u00b7 ${pattern} clinicopathological correlation`;
  }

  const headline = [headlineCore, ...scoreBadges].filter(Boolean).join(' \u00b7 ');

  let nextTest = '';
  const firstUnsettled = funnelSteps.find((s) => s.state !== 'settled');
  if (firstUnsettled) {
    if (firstUnsettled.id === 'sampling_pattern') {
      nextTest = sampling.hasDepthConflict
        ? 'Verify biopsy depth (subcutis required for panniculitis / deep vessels)'
        : 'Confirm dominant reaction pattern';
    } else if (firstUnsettled.id === 'pattern_discriminator') {
      if (pattern === GVHD) {
        if (missingMinimalApoptosis) nextTest = 'Confirm epidermal/adnexal apoptosis for Likely acute GVHD';
        else if (missingPossibleDdx) nextTest = 'Record competing explanations in Differential diagnosis';
        else if (lernerConflict) nextTest = `Sync Lerner grade with features (auto grade ${autoLerner})`;
        else nextTest = 'Record cutaneous GVHD features & phase';
      } else {
        nextTest = `Record discriminating ${pattern.toLowerCase()} morphological features`;
      }
    } else if (firstUnsettled.id === 'ancillary_dif_stains') {
      if (difMismatch) nextTest = `Resolve discordant DIF pattern (expected: ${expectedDif})`;
      else if (difOtherBlank) nextTest = 'Describe positive DIF deposits';
      else if (pasdConflict) nextTest = 'Confirm positive PAS-D stain for Dermatophytosis';
      else if (difIndicatedUnrecorded) nextTest = 'Record Direct Immunofluorescence (DIF) result';
      else if (pasdMandatoryUnrecorded) nextTest = 'Perform / record PAS-D fungal screen';
      else if (mucinIndicatedUnrecorded) nextTest = 'Perform / record Alcian blue mucin stain';
      else if (organismsIndicatedUnrecorded) nextTest = 'Perform / record organism special stains (ZN, GMS, Gram)';
      else nextTest = 'Complete special stains & DIF correlation';
    }
  } else if (stainInfo.recommendedSpecial.length || stainInfo.recommendedIhc.length || stainInfo.extraReasons.length) {
    const pendingItems = [
      ...stainInfo.extraReasons,
      ...stainInfo.recommendedSpecial,
      ...stainInfo.recommendedIhc,
    ];
    nextTest = `Optional pending studies: ${pendingItems.slice(0, 4).join(', ')}`;
  }

  // Manual override detection (`certainty !== 'Auto'` or manual `lerner` mismatch)
  const clearPatch = {};
  const overrideReasons = [];
  if (v.certainty && v.certainty !== 'Auto') {
    clearPatch.certainty = 'Auto';
    overrideReasons.push(`Wording: ${v.certainty}`);
  }
  if (
    pattern === GVHD
    && v.lerner
    && v.lerner !== 'Auto'
    && v.lerner !== 'Not graded'
    && v.lerner !== autoLerner
  ) {
    clearPatch.lerner = 'Auto';
    overrideReasons.push(`Lerner ${v.lerner} vs auto ${autoLerner}`);
  }
  const hasOverride = Object.keys(clearPatch).length > 0;

  const matchedGroup = PATTERN_TO_MATRIX_GROUP[pattern] || 'epidermal';
  const discriminatorCards = buildSkinMatrixCards(matchedGroup, v, effSchema);

  return {
    pattern,
    rawPattern,
    dx,
    qualifier,
    basePhrase,
    diagnosisLine,
    branchTitle: SKIN_MATRIX_GROUPS.find((g) => g.id === matchedGroup)?.title || pattern,
    sampling,
    gvhd: gvhdInfo,
    dif: {
      status: difStatus,
      deposit: difStatus === 'Positive' ? difDeposit : '',
      expectedDif,
      isConfirmed: difConfirmed,
      hasMismatch: difMismatch,
      otherBlank: difOtherBlank,
    },
    stains: stainInfo,
    headline,
    scoreBadges,
    nextTest,
    derivationBasis: basis,
    hasOverride,
    overrideBadge: overrideReasons.join(' \u00b7 ') || 'Manual override',
    clearPatch,
    funnelSteps,
    matchedGroup,
    discriminatorCards,
    recommendedSpecial: stainInfo.recommendedSpecial,
    recommendedIhc: stainInfo.recommendedIhc,
    recommendedMol: [],
    extraReasons: stainInfo.extraReasons,
  };
}

/**
 * Build the normalised `view` model consumed by `renderAlgoDrawer` (`src/algodrawer.js`)
 * and the top `.cns-algo-strip` banner.
 */
export function buildSkinAlgoView(values = {}, drawerState = {}, schema = null) {
  const v = values || {};
  const d = deriveSkinInflammatory(v, schema);

  const contextPills = [d.sampling.procedure];
  if (d.sampling.depth !== 'Subcutis') {
    contextPills.push(d.sampling.depth);
  }
  if (d.sampling.hasDifSpecimen) {
    contextPills.push('DIF specimen');
  }
  for (const badge of d.scoreBadges.slice(0, 2)) {
    contextPills.push(badge);
  }

  const requestedGroup = drawerState?.matrixGroup || drawerState?.matrixFamily || '';
  const activeMatrixGroup = SKIN_MATRIX_GROUPS.some((g) => g.id === requestedGroup)
    ? requestedGroup
    : d.matchedGroup;

  const matrixCards = activeMatrixGroup === d.matchedGroup
    ? d.discriminatorCards
    : buildSkinMatrixCards(activeMatrixGroup, v, schema);

  const stripPills = [];
  if (d.pattern === GVHD && d.gvhd.isAcute && d.gvhd.nihCategory === 'Likely GVHD' && d.gvhd.effectiveLerner && d.gvhd.effectiveLerner !== '0') {
    stripPills.push({ text: `Lerner ${d.gvhd.effectiveLerner}`, cls: 'cns-grade-pill' });
  } else if (d.dif.isConfirmed) {
    stripPills.push({ text: 'DIF confirmed', cls: 'cns-grade-pill' });
  }
  if (d.sampling.hasDepthConflict) {
    stripPills.push({ text: 'No subcutis', cls: 'cns-stage-pill is-prelim' });
  } else if (d.extraReasons.includes('Direct immunofluorescence')) {
    stripPills.push({ text: 'DIF pending', cls: 'cns-stage-pill is-prelim' });
  }

  const holdParts = [];
  if (d.recommendedSpecial.length) holdParts.push(`special stains (${d.recommendedSpecial.join(', ')})`);
  if (d.recommendedIhc.length) holdParts.push(`IHC (${d.recommendedIhc.join(', ')})`);
  if (d.extraReasons.length) holdParts.push(d.extraReasons.join(', '));

  return {
    rawDerivation: d,
    badge: 'Dermatopathology & DIF Algorithm',
    title: d.branchTitle,
    contextPills,
    stripAriaLabel: 'Inflammatory skin biopsy and direct immunofluorescence algorithmic summary',
    stripTitle: d.headline,
    stripPills,
    stripNext: d.nextTest
      ? `Next gate: ${d.nextTest}`
      : (d.derivationBasis || 'All essential dermatopathology & DIF gates recorded'),
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: SKIN_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.title,
      matched: d.matchedGroup === grp.id,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: d.pattern === GVHD
        ? 'Derived NIH 2014 GVHD Assessment'
        : (d.dif.isConfirmed ? 'DIF-Confirmed Integrated Diagnosis' : 'Derived Dermatopathology Assessment'),
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: d.hasOverride,
      overrideBadge: d.overrideBadge,
      clearLabel: 'Auto-derive',
      clearTitle: 'Reset manual wording or Lerner grade override back to Auto',
      clearPatch: d.clearPatch,
      modeToggle: null,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: holdParts.length
          ? `Put part on Hold and queue ${holdParts.join(' + ')}`
          : 'All recommended special stains, IHC, and DIF studies are recorded',
        recommendedSpecial: d.recommendedSpecial,
        recommendedIhc: d.recommendedIhc,
        recommendedMol: [],
        extraReasons: d.extraReasons,
        patchOnHold: {},
      },
    },
  };
}

/**
 * Render the Layout-B Slide-over Diagnostic Algorithm Drawer for `skin_inflammatory`.
 */
export function renderSkinAlgoDrawer(container, ctx = {}) {
  const v = ctx.part?.values || {};
  const view = ctx.view || buildSkinAlgoView(v, ctx.drawerState || {}, ctx.schema);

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
    onClearOverrides: (clearPatch) => {
      if (ctx.onClearOverrides) ctx.onClearOverrides(clearPatch);
      else if (clearPatch && ctx.onApplyPatch) ctx.onApplyPatch(clearPatch, 'Reset to auto-derived findings');
    },
    onQueueHold: (hold, rawD) => {
      if (ctx.onQueueHold) ctx.onQueueHold(hold, rawD);
      else if (ctx.onQueueHoldAndPrelim) ctx.onQueueHoldAndPrelim(rawD);
    },
  });
}
