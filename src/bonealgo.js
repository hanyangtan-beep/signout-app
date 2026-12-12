/**
 * Pure, zero-DOM WHO 5e / AJCC 8th / Radiology-Matrix-Molecular Algorithmic Workstation Engine
 * for Primary Bone Tumour Resections (`schemas/bone_tumour.json`).
 *
 * Powers the docked Layout-B Slide-over Algorithm Drawer (`src/algodrawer.js`):
 *   - Gate 1: Anatomic Site Group (AJCC 8th Ch 38), Bone Compartment & Cortical Integrity / Marrow Permeation
 *   - Gate 2: Dominant Matrix & Cytomorphology Gate (9 bone matrix entry points + embedded Atlas links)
 *   - Gate 3: QMH Surrogate IHC & Molecular / FISH Gate (28 QMH stains + MDM2 / EWSR1 / IDH1-2 / Fusion quickPills)
 *   - Gate 4: WHO 5e Grade (ACT vs Axial G1 Chondrosarcoma), Neoadjuvant Huvos Response & AJCC 8th Staging
 *   - 5-Group Live Discriminator Matrix (38 WHO 5e bone entities with live +1/-1/0 criteria & all 8 Atlas groups)
 *   - Sticky Footer & `◷ Queue Hold` (queues unrecorded QMH IHC, EWSR1/MDM2 FISH, IDH1/2, Fusion NGS & Decal hold)
 *
 * Strictly panel-safe: textbook cut-offs, citations, and exclusion rules stay inside this engine
 * and never print into the released diagnostic report.
 */

import * as S from './staging/bone.js';
import {
  BONE_MARKERS,
  BONE_LOSS_MARKERS,
  HIGH_GRADE_BY_DEF,
  boneResultField,
  staging,
} from '../generators/bone_tumour.js';
import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export { resolveAtlasTarget };

export const MATRIX_PATTERNS = Object.freeze([
  'Malignant osteoid / bone-forming',
  'Low-grade fibro-osseous / parallel bone trabeculae',
  'Hyaline or myxoid chondroid matrix',
  'Osteoclast-rich giant cell proliferation',
  'Small round blue cell sheets',
  'Physaliphorous / epithelioid cords in myxoid stroma',
  'Basaloid / epithelial nests in osteofibrous stroma',
  'Vascular / epithelioid vasoformative',
  'Pleomorphic / spindle sarcoma without matrix',
]);

export const BONE_MATRIX_GROUPS = Object.freeze([
  {
    id: 'osteogenic',
    label: 'Osteogenic & fibro-osseous tumours',
    shortLabel: 'Osteogenic',
    title: 'WHO 5e conventional, telangiectatic, small cell, surface & MDM2-amplified low-grade osteosarcomas and osteoblastoma',
  },
  {
    id: 'chondrogenic',
    label: 'Chondrogenic tumours',
    shortLabel: 'Chondrogenic',
    title: 'WHO 5e appendicular ACT vs axial G1 chondrosarcoma, periosteal, dedifferentiated, mesenchymal, clear cell & synovial chondromatosis',
  },
  {
    id: 'giant_cell_fibro_histio',
    label: 'Giant-cell, fibrogenic & histiocytic',
    shortLabel: 'Giant-Cell & Fibro',
    title: 'Giant cell tumour of bone (H3.3 G34W), primary/secondary malignant GCTB, LCH, desmoplastic fibroma & SEF',
  },
  {
    id: 'round_cell',
    label: 'Small round cell sarcomas',
    shortLabel: 'Round Cell',
    title: 'Ewing sarcoma (FET::ETS), CIC-rearranged, BCOR-altered & EWSR1::non-ETS round cell sarcomas of bone',
  },
  {
    id: 'notochordal_epithelial_vascular',
    label: 'Notochordal, epithelial, vascular & spindle',
    shortLabel: 'Chordoma, Adamantinoma & Vascular',
    title: 'Chordoma (brachyury / INI1), adamantinoma, vascular bone neoplasms, leiomyosarcoma of bone & UPS',
  },
]);

export const SRC = Object.freeze({
  cap: {
    label: 'CAP Bone 4.2.0.0',
    url: 'https://www.cap.org/protocols-and-guidelines/cancer-reporting-tools/cancer-protocol-templates',
  },
  who5: {
    label: 'WHO 5e Bone Tumours',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7571408/',
  },
  qmh: {
    label: 'QMH MS-Bone',
    url: 'https://awiloqmh.github.io/CancerReportingTemplate/MS-Bone.html',
  },
});

const BONE_MARKER_ORDER = BONE_MARKERS.map(([m]) => m);

const AXIAL_SITE_RE = /\b(?:pelvis|pelvic|ilium|iliac|ischium|pubis|acetabul\w*|spine|spinal|vertebra\w*|sacrum|sacral|coccyx|clivus|skull|cranium|cranial|rib|sternum|sternal|scapula\w*|maxilla\w*|mandible|mandibular)\b/i;
const TUBULAR_LIMB_RE = /\b(?:femur|femoral|tibia|tibial|fibula|fibular|humerus|humeral|radius|radial|ulna|ulnar|metacarpal|metatarsal|phalanx|phalangeal)\b/i;
const TIBIA_FIBULA_RE = /\b(?:tibia|tibial|fibula|fibular)\b/i;

const LOW_GRADE_BY_DEF = new Set([
  'Parosteal osteosarcoma',
  'Low-grade central osteosarcoma',
  'Atypical cartilaginous tumour',
  'Clear cell chondrosarcoma',
]);

const str = (x) => String(x ?? '').trim();
const arr = (x) => (Array.isArray(x) ? x.filter(Boolean) : (x ? [x] : []));
const num = (x) => {
  const s = str(x);
  if (!s) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

export function boneAlgoSupported(schemaOrId) {
  const id = typeof schemaOrId === 'string' ? schemaOrId : schemaOrId?.id;
  return id === 'bone_tumour';
}

/**
 * Build an atomic form patch updating `bonePanel` and corresponding `r_bt_<Key>` fields.
 * `updates` may be `{ Marker: 'Positive' | 'Negative' | 'Loss of nuclear expression' | null }`
 * (passing `null`, `false` or `''` unticks that marker from `bonePanel`) or an array of marker names.
 */
export function setBoneMarkersPatch(values = {}, updates = {}, extraPatch = {}) {
  const curSet = new Set(arr(values.bonePanel).filter((m) => BONE_MARKER_ORDER.includes(m)));
  const patch = { ...extraPatch };

  const entries = Array.isArray(updates)
    ? updates.map((m) => [m, BONE_LOSS_MARKERS.includes(m) ? 'Loss of nuclear expression' : 'Positive'])
    : Object.entries(updates || {});

  for (const [marker, result] of entries) {
    const fid = boneResultField(marker);
    if (!fid || !BONE_MARKER_ORDER.includes(marker)) continue;
    if (result === null || result === false || result === '') {
      curSet.delete(marker);
    } else {
      curSet.add(marker);
      patch[fid] = result;
    }
  }

  patch.bonePanel = BONE_MARKER_ORDER.filter((m) => curSet.has(m));
  return patch;
}

/** Infer working bone matrix & cytomorphological pattern from `matrixPattern` or `histType`. */
export function inferMatrixPattern(v = {}) {
  const explicit = str(v.matrixPattern);
  if (MATRIX_PATTERNS.includes(explicit)) return explicit;
  const t = str(v.histType);
  if (!t) return '';

  if ([
    'Conventional osteosarcoma',
    'Telangiectatic osteosarcoma',
    'Periosteal osteosarcoma',
    'High-grade surface osteosarcoma',
    'Secondary osteosarcoma (specify)',
    'Low-grade central osteosarcoma with high-grade transformation',
    'Parosteal osteosarcoma with high-grade transformation',
  ].includes(t)) {
    return 'Malignant osteoid / bone-forming';
  }
  if (['Osteoblastoma', 'Low-grade central osteosarcoma', 'Parosteal osteosarcoma'].includes(t)) {
    return 'Low-grade fibro-osseous / parallel bone trabeculae';
  }
  if ([
    'Synovial chondromatosis',
    'Atypical cartilaginous tumour',
    'Chondrosarcoma',
    'Chondrosarcoma, secondary (specify)',
    'Dedifferentiated chondrosarcoma',
    'Periosteal chondrosarcoma',
    'Clear cell chondrosarcoma',
  ].includes(t)) {
    return 'Hyaline or myxoid chondroid matrix';
  }
  if ([
    'Giant cell tumour of bone',
    'Primary malignant giant cell tumour of bone',
    'Secondary malignant giant cell tumour of bone',
    'Langerhans cell histiocytosis',
  ].includes(t)) {
    return 'Osteoclast-rich giant cell proliferation';
  }
  if ([
    'Ewing sarcoma',
    'Round cell sarcoma with EWSR1::non-ETS fusions (specify)',
    'CIC-rearranged sarcoma',
    'Sarcoma with BCOR genetic alterations',
    'Small cell osteosarcoma',
    'Mesenchymal chondrosarcoma',
  ].includes(t)) {
    return 'Small round blue cell sheets';
  }
  if (['Conventional chordoma', 'Poorly differentiated chordoma', 'Dedifferentiated chordoma'].includes(t)) {
    return 'Physaliphorous / epithelioid cords in myxoid stroma';
  }
  if ([
    'Adamantinoma of long bones',
    'Osteofibrous dysplasia-like adamantinoma',
    'Dedifferentiated adamantinoma',
  ].includes(t)) {
    return 'Basaloid / epithelial nests in osteofibrous stroma';
  }
  if ([
    'Epithelioid haemangioma',
    'Pseudomyogenic haemangioendothelioma',
    'Epithelioid haemangioendothelioma',
    'Angiosarcoma',
  ].includes(t)) {
    return 'Vascular / epithelioid vasoformative';
  }
  if ([
    'Sclerosing epithelioid fibrosarcoma',
    'Desmoplastic fibroma',
    'Leiomyosarcoma of bone',
    'Rhabdomyosarcoma of bone (specify)',
    'TK-fusion (NTRK, ALK, BRAF) tumour, primary intraosseous (specify)',
    'Undifferentiated pleomorphic sarcoma',
  ].includes(t)) {
    return 'Pleomorphic / spindle sarcoma without matrix';
  }
  return '';
}

/** Map `histType` or working `matrixPattern` to one of the 5 Discriminator Matrix group IDs. */
export function matchBoneMatrixGroupId(v = {}, effectivePattern = '') {
  const t = str(v.histType);
  if ([
    'Osteoblastoma',
    'Low-grade central osteosarcoma',
    'Low-grade central osteosarcoma with high-grade transformation',
    'Parosteal osteosarcoma',
    'Parosteal osteosarcoma with high-grade transformation',
    'Conventional osteosarcoma',
    'Telangiectatic osteosarcoma',
    'Small cell osteosarcoma',
    'Periosteal osteosarcoma',
    'High-grade surface osteosarcoma',
    'Secondary osteosarcoma (specify)',
  ].includes(t)) {
    return 'osteogenic';
  }
  if ([
    'Synovial chondromatosis',
    'Atypical cartilaginous tumour',
    'Chondrosarcoma',
    'Chondrosarcoma, secondary (specify)',
    'Dedifferentiated chondrosarcoma',
    'Periosteal chondrosarcoma',
    'Clear cell chondrosarcoma',
    'Mesenchymal chondrosarcoma',
  ].includes(t)) {
    return 'chondrogenic';
  }
  if ([
    'Giant cell tumour of bone',
    'Primary malignant giant cell tumour of bone',
    'Secondary malignant giant cell tumour of bone',
    'Langerhans cell histiocytosis',
    'Desmoplastic fibroma',
    'Sclerosing epithelioid fibrosarcoma',
  ].includes(t)) {
    return 'giant_cell_fibro_histio';
  }
  if ([
    'Ewing sarcoma',
    'Round cell sarcoma with EWSR1::non-ETS fusions (specify)',
    'CIC-rearranged sarcoma',
    'Sarcoma with BCOR genetic alterations',
  ].includes(t)) {
    return 'round_cell';
  }
  if ([
    'Conventional chordoma',
    'Poorly differentiated chordoma',
    'Dedifferentiated chordoma',
    'Adamantinoma of long bones',
    'Osteofibrous dysplasia-like adamantinoma',
    'Dedifferentiated adamantinoma',
    'Epithelioid haemangioma',
    'Pseudomyogenic haemangioendothelioma',
    'Epithelioid haemangioendothelioma',
    'Angiosarcoma',
    'Leiomyosarcoma of bone',
    'Rhabdomyosarcoma of bone (specify)',
    'TK-fusion (NTRK, ALK, BRAF) tumour, primary intraosseous (specify)',
    'Undifferentiated pleomorphic sarcoma',
  ].includes(t)) {
    return 'notochordal_epithelial_vascular';
  }

  switch (effectivePattern) {
    case 'Malignant osteoid / bone-forming':
    case 'Low-grade fibro-osseous / parallel bone trabeculae':
      return 'osteogenic';
    case 'Hyaline or myxoid chondroid matrix':
      return 'chondrogenic';
    case 'Osteoclast-rich giant cell proliferation':
      return 'giant_cell_fibro_histio';
    case 'Small round blue cell sheets':
      return 'round_cell';
    case 'Physaliphorous / epithelioid cords in myxoid stroma':
    case 'Basaloid / epithelial nests in osteofibrous stroma':
    case 'Vascular / epithelioid vasoformative':
    case 'Pleomorphic / spindle sarcoma without matrix':
      return 'notochordal_epithelial_vascular';
    default:
      return 'osteogenic';
  }
}

/** Read structured `bonePanel` + `r_bt_<Key>` results plus free-text `ihcText` cues. */
export function readBoneIhc(v = {}) {
  const panel = arr(v.bonePanel);
  const ihcText = str(v.ihcText);
  const byMarker = {};

  for (const [m] of BONE_MARKERS) {
    if (panel.includes(m)) {
      const fid = boneResultField(m);
      byMarker[m] = v[fid] || (BONE_LOSS_MARKERS.includes(m) ? 'Loss of nuclear expression' : 'Positive');
    } else {
      byMarker[m] = '';
    }
  }

  const isSelected = (m) => panel.includes(m);
  const res = (m) => byMarker[m] || '';
  const isPos = (m) => ['Positive', 'Focal / patchy positive', 'Weak positive'].includes(res(m));
  const isDiffusePos = (m) => res(m) === 'Positive';
  const isFocalPos = (m) => ['Focal / patchy positive', 'Weak positive'].includes(res(m));
  const isNeg = (m) => res(m) === 'Negative';
  const isLost = (m) => ['Loss of nuclear expression', 'Mosaic / reduced'].includes(res(m));
  const isCompleteLoss = (m) => res(m) === 'Loss of nuclear expression';
  const isRetained = (m) => res(m) === 'Retained (intact nuclear)';

  const mentionedInFreeText = (m) => {
    if (!ihcText) return false;
    const escaped = m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(ihcText);
  };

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
    isLost,
    isCompleteLoss,
    isRetained,
    mentionedInFreeText,
  };
}

function siteContextInfo(v = {}) {
  const siteGroup = str(v.siteGroup);
  const site = str(v.site);
  const specimen = str(v.specimenName);
  const where = `${site} ${specimen}`.trim();
  const locs = arr(v.locationExtent);
  const cortexStatus = str(v.cortexStatus);
  const radiologyPattern = str(v.radiologyPattern);
  const age = num(v.patientAge);
  const mm = num(v.tumourSizeMm);

  const isEpiphyseal = locs.includes('Epiphysis or apophysis');
  const isMetaphyseal = locs.includes('Metaphysis');
  const isDiaphyseal = locs.includes('Diaphysis');
  const isSurface = locs.includes('Surface')
    || cortexStatus === 'Surface lesion without medullary invasion'
    || radiologyPattern === 'Surface / juxtacortical mass';
  const isMedullary = locs.includes('Medullary cavity');
  const hasPermeationOrBreach = [
    'Endosteal scalloping / cortical thinning',
    'Cortical breach without soft tissue mass',
    'Cortical destruction with soft tissue extension',
  ].includes(cortexStatus) || locs.includes('Tumour extension into soft tissue');

  const isAxial = siteGroup === S.SITE.pelvis
    || siteGroup === S.SITE.spine
    || AXIAL_SITE_RE.test(where);
  const isAppendicularTubular = !isAxial && (
    TUBULAR_LIMB_RE.test(where)
    || siteGroup === S.SITE.appendicular
  );
  const isTibiaOrFibula = TIBIA_FIBULA_RE.test(where);

  return {
    siteGroup,
    site,
    where,
    locs,
    cortexStatus,
    radiologyPattern,
    age,
    mm,
    isEpiphyseal,
    isMetaphyseal,
    isDiaphyseal,
    isSurface,
    isMedullary,
    hasPermeationOrBreach,
    isAxial,
    isAppendicularTubular,
    isTibiaOrFibula,
  };
}

function makeMarkerPill(v, marker, targetResult, label, title) {
  const panel = arr(v.bonePanel);
  const fid = boneResultField(marker);
  const curRes = panel.includes(marker)
    ? (v[fid] || (BONE_LOSS_MARKERS.includes(marker) ? 'Loss of nuclear expression' : 'Positive'))
    : '';
  const active = panel.includes(marker) && curRes === targetResult;
  const patch = active
    ? setBoneMarkersPatch(v, { [marker]: null })
    : setBoneMarkersPatch(v, { [marker]: targetResult });
  return {
    id: `bt_${marker}_${targetResult}`,
    label,
    title,
    active,
    patch,
    getPatch: (curV) => {
      const curP = arr(curV?.bonePanel);
      const curR = curP.includes(marker)
        ? (curV?.[fid] || (BONE_LOSS_MARKERS.includes(marker) ? 'Loss of nuclear expression' : 'Positive'))
        : '';
      return (curP.includes(marker) && curR === targetResult)
        ? setBoneMarkersPatch(curV, { [marker]: null })
        : setBoneMarkersPatch(curV, { [marker]: targetResult });
    },
    toast: active ? `Cleared ${marker}` : `${marker}: ${targetResult}`,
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

function makeLocationPill(v, locOpt, label, title) {
  const cur = arr(v.locationExtent);
  const active = cur.includes(locOpt);
  const toggle = (list) => {
    const clean = list.filter((x) => x !== 'Cannot be determined');
    return clean.includes(locOpt) ? clean.filter((x) => x !== locOpt) : [...clean, locOpt];
  };
  return {
    id: `loc_${locOpt}`,
    label,
    title,
    active,
    patch: { locationExtent: toggle(cur) },
    getPatch: (curV) => ({ locationExtent: toggle(arr(curV?.locationExtent)) }),
    toast: active ? `Unticked ${label}` : `Compartment: ${label}`,
  };
}

function patternAtlasTarget(pattern, histType) {
  const t = str(histType);
  if ([
    'Conventional osteosarcoma',
    'Telangiectatic osteosarcoma',
    'Small cell osteosarcoma',
    'Periosteal osteosarcoma',
    'High-grade surface osteosarcoma',
    'Secondary osteosarcoma (specify)',
  ].includes(t)) {
    return { fieldId: 'histType', groupHeading: 'High-grade osteosarcomas (conventional, telangiectatic, small cell)' };
  }
  if ([
    'Parosteal osteosarcoma',
    'Parosteal osteosarcoma with high-grade transformation',
    'Low-grade central osteosarcoma',
    'Low-grade central osteosarcoma with high-grade transformation',
    'Osteoblastoma',
  ].includes(t)) {
    return { fieldId: 'histType', groupHeading: 'Low-grade osteosarcomas (parosteal, low-grade central) and osteoblastoma' };
  }
  if ([
    'Synovial chondromatosis',
    'Atypical cartilaginous tumour',
    'Chondrosarcoma',
    'Chondrosarcoma, secondary (specify)',
    'Dedifferentiated chondrosarcoma',
    'Periosteal chondrosarcoma',
    'Clear cell chondrosarcoma',
    'Mesenchymal chondrosarcoma',
  ].includes(t)) {
    return { fieldId: 'histType', groupHeading: 'Chondrosarcoma (conventional, dedifferentiated, mesenchymal, clear cell)' };
  }
  if ([
    'Ewing sarcoma',
    'Round cell sarcoma with EWSR1::non-ETS fusions (specify)',
    'CIC-rearranged sarcoma',
    'Sarcoma with BCOR genetic alterations',
  ].includes(t)) {
    return { fieldId: 'histType', groupHeading: 'Undifferentiated small round cell sarcomas (Ewing, CIC, BCOR, EWSR1::non-ETS)' };
  }
  if (['Conventional chordoma', 'Poorly differentiated chordoma', 'Dedifferentiated chordoma'].includes(t)) {
    return { fieldId: 'histType', groupHeading: 'Notochordal tumours (conventional, poorly differentiated and dedifferentiated chordoma)' };
  }
  if ([
    'Giant cell tumour of bone',
    'Primary malignant giant cell tumour of bone',
    'Secondary malignant giant cell tumour of bone',
    'Langerhans cell histiocytosis',
  ].includes(t)) {
    return { fieldId: 'histType', groupHeading: 'Giant cell tumour of bone (GCTB) and malignant GCTB' };
  }
  if ([
    'Adamantinoma of long bones',
    'Osteofibrous dysplasia-like adamantinoma',
    'Dedifferentiated adamantinoma',
  ].includes(t)) {
    return { fieldId: 'histType', groupHeading: 'Adamantinoma of long bones' };
  }
  if (t) {
    return { fieldId: 'histType', groupHeading: 'Vascular and other primary bone sarcomas' };
  }

  switch (pattern) {
    case 'Malignant osteoid / bone-forming':
      return { fieldId: 'histType', groupHeading: 'High-grade osteosarcomas (conventional, telangiectatic, small cell)' };
    case 'Low-grade fibro-osseous / parallel bone trabeculae':
      return { fieldId: 'histType', groupHeading: 'Low-grade osteosarcomas (parosteal, low-grade central) and osteoblastoma' };
    case 'Hyaline or myxoid chondroid matrix':
      return { fieldId: 'histType', groupHeading: 'Chondrosarcoma (conventional, dedifferentiated, mesenchymal, clear cell)' };
    case 'Small round blue cell sheets':
      return { fieldId: 'histType', groupHeading: 'Undifferentiated small round cell sarcomas (Ewing, CIC, BCOR, EWSR1::non-ETS)' };
    case 'Physaliphorous / epithelioid cords in myxoid stroma':
      return { fieldId: 'histType', groupHeading: 'Notochordal tumours (conventional, poorly differentiated and dedifferentiated chordoma)' };
    case 'Osteoclast-rich giant cell proliferation':
      return { fieldId: 'histType', groupHeading: 'Giant cell tumour of bone (GCTB) and malignant GCTB' };
    case 'Basaloid / epithelial nests in osteofibrous stroma':
      return { fieldId: 'histType', groupHeading: 'Adamantinoma of long bones' };
    case 'Vascular / epithelioid vasoformative':
    case 'Pleomorphic / spindle sarcoma without matrix':
      return { fieldId: 'histType', groupHeading: 'Vascular and other primary bone sarcomas' };
    default:
      return { fieldId: 'histType' };
  }
}

function gate1AtlasTarget(v, ctx, effectivePattern) {
  if (ctx.isSurface) {
    return { fieldId: 'cortexStatus', groupHeading: 'Surface lesions without medullary invasion' };
  }
  if (
    effectivePattern === 'Hyaline or myxoid chondroid matrix'
    || effectivePattern === 'Low-grade fibro-osseous / parallel bone trabeculae'
    || ['Rings-and-arcs chondroid matrix', 'Ground-glass / fibro-osseous'].includes(ctx.radiologyPattern)
    || ['Intact cortex', 'Endosteal scalloping / cortical thinning'].includes(ctx.cortexStatus)
  ) {
    return { fieldId: 'cortexStatus', groupHeading: 'Marrow permeation and entrapment of host lamellar bone' };
  }
  return { fieldId: 'cortexStatus', groupHeading: 'Endosteal scalloping vs cortical destruction and soft tissue extension' };
}

function buildGate3Config(v, pattern, ihc) {
  const mdm2 = v.mdm2 || 'Not performed';
  const ewsr1 = v.ewsr1 || 'Not performed';
  const idh = v.idh || 'Not performed';
  const fusion = v.fusionBone || 'Not performed';

  let pills = [];
  let rule = '';
  let jumpField = 'bonePanel';

  if (pattern === 'Malignant osteoid / bone-forming' || pattern === 'Low-grade fibro-osseous / parallel bone trabeculae') {
    jumpField = pattern === 'Low-grade fibro-osseous / parallel bone trabeculae' ? 'mdm2' : 'bonePanel';
    pills = [
      makeMarkerPill(v, 'SATB2', 'Positive', 'SATB2 +', 'Nuclear SATB2 osteoblastic matrix lineage marker'),
      makeFieldPill(v, 'mdm2', 'Amplification detected', 'Not performed', 'MDM2 Amplified', '12q15 MDM2 FISH amplification (parosteal & low-grade central osteosarcoma)'),
      makeFieldPill(v, 'mdm2', 'No amplification detected', 'Not performed', 'MDM2 \u2212', 'MDM2 non-amplified (favours fibrous dysplasia GNAS, osteoblastoma FOS/FOSB or conventional OS)'),
      makeFieldPill(v, 'fusionBone', 'GNAS activating mutation detected', 'Not performed', 'GNAS mutant', 'GNAS activating mutation (fibrous dysplasia mimic of low-grade central OS)'),
      makeFieldPill(v, 'fusionBone', 'FOS or FOSB rearrangement detected', 'Not performed', 'FOS / FOSB +', 'FOS or FOSB rearrangement (osteoblastoma / osteoid osteoma)'),
      makeMarkerPill(v, 'H3.3 G34W', 'Negative', 'H3.3 G34W \u2212', 'Excludes giant cell tumour of bone in giant-cell-rich osteosarcoma'),
      makeMarkerPill(v, 'IDH1 R132H', 'Negative', 'IDH1 R132H \u2212', 'Helps separate chondroblastic osteosarcoma from IDH-mutant chondrosarcoma'),
      makeFieldPill(v, 'ewsr1', 'No EWSR1 rearrangement detected', 'Not performed', 'EWSR1 \u2212', 'Excludes Ewing sarcoma in small cell osteosarcoma'),
    ];
    rule = 'Osteogenic / fibro-osseous triage: SATB2 confirms osteoblastic matrix lineage (note: positive in benign and malignant bone-forming lesions). 12q15 MDM2 FISH amplification separates parosteal and low-grade central osteosarcoma from fibrous dysplasia (GNAS mutation) and osteoblastoma (FOS/FOSB rearrangement).';
  } else if (pattern === 'Hyaline or myxoid chondroid matrix') {
    jumpField = 'idh';
    pills = [
      makeMarkerPill(v, 'S100', 'Positive', 'S100 +', 'S100 positivity in chondrogenic lineage'),
      makeMarkerPill(v, 'IDH1 R132H', 'Positive', 'IDH1 R132H +', 'IDH1 R132H IHC positive (~15–20% of central chondrosarcomas; R132C/G require sequencing)'),
      makeFieldPill(v, 'idh', 'IDH1 mutation detected', 'Not performed', 'IDH1 mutant', 'IDH1 mutation (R132C/G/H/L — ~50% of central, periosteal & dedifferentiated chondrosarcomas; absent in chondroblastic OS)'),
      makeFieldPill(v, 'idh', 'IDH2 mutation detected', 'Not performed', 'IDH2 mutant', 'IDH2 R172S/G/W mutation (central / dedifferentiated chondrosarcoma)'),
      makeFieldPill(v, 'fusionBone', 'HEY1::NCOA2 fusion detected', 'Not performed', 'HEY1::NCOA2', 'HEY1::NCOA2 fusion (defines mesenchymal chondrosarcoma)'),
      makeMarkerPill(v, 'CD99', 'Positive', 'CD99 +', 'Membranous CD99 in small round cell component of mesenchymal chondrosarcoma'),
      makeMarkerPill(v, 'Brachyury', 'Negative', 'Brachyury \u2212', 'Brachyury negative (separates skull-base/axial chondrosarcoma from chordoma)'),
    ];
    rule = 'Chondrogenic triage: Central, periosteal and dedifferentiated chondrosarcomas carry IDH1/IDH2 hotspot mutations in ~50–60% (predominantly IDH1 R132C/R132G missed by R132H antibody — confirm by sequencing to exclude chondroblastic osteosarcoma). Biphasic round-cell + hyaline cartilage with HEY1::NCOA2 defines mesenchymal chondrosarcoma.';
  } else if (pattern === 'Osteoclast-rich giant cell proliferation') {
    pills = [
      makeMarkerPill(v, 'H3.3 G34W', 'Positive', 'H3.3 G34W +', 'Nuclear H3.3 G34W in mononuclear stromal cells (~92% of GCTB & retained in malignant GCTB)'),
      makeMarkerPill(v, 'H3.3 G34W', 'Negative', 'H3.3 G34W \u2212', 'H3.3 G34W negative — exclude USP6 aneurysmal bone cyst, chondroblastoma, brown tumour & giant-cell-rich OS'),
      makeFieldPill(v, 'fusionBone', 'H3-3A (H3F3A) p.G34W / G34 mutation detected', 'Not performed', 'H3-3A G34 mutant', 'H3-3A (H3F3A) G34W/L/V/R mutation (covers rare G34W-IHC-negative GCTB variants)'),
      makeFieldPill(v, 'fusionBone', 'USP6 rearrangement detected', 'Not performed', 'USP6 rearranged', 'USP6 rearrangement (confirms primary aneurysmal bone cyst mimic, excludes GCTB)'),
      makeMarkerPill(v, 'CD1a', 'Positive', 'CD1a +', 'Membranous CD1a positivity (Langerhans cell histiocytosis)'),
      makeMarkerPill(v, 'BRAF V600E', 'Positive', 'BRAF V600E +', 'BRAF V600E (VE1) positive (~50% of Langerhans cell histiocytosis)'),
      makeMarkerPill(v, 'SATB2', 'Positive', 'SATB2 +', 'Osteoblastic stromal expression'),
      makeMarkerPill(v, 'p53', 'Positive', 'p53 +', 'Strong p53 overexpression (often acquired in malignant transformation of GCTB)'),
    ];
    rule = 'Giant-cell-rich triage: Mononuclear stromal H3.3 G34W (~92%; remaining ~5% carry H3-3A G34L/V/R) confirms giant cell tumour of bone and persists in primary/secondary malignant GCTB. When H3.3 G34W is negative, exclude primary aneurysmal bone cyst (USP6 rearrangement), epiphyseal chondroblastoma (S100+, H3K36M), hyperparathyroid brown tumour and giant-cell-rich osteosarcoma. CD1a+/S100+ (+/- BRAF V600E) confirms LCH.';
  } else if (pattern === 'Small round blue cell sheets') {
    jumpField = 'ewsr1';
    pills = [
      makeMarkerPill(v, 'CD99', 'Positive', 'CD99 +', 'Crisp diffuse membranous CD99 (classic Ewing sarcoma)'),
      makeMarkerPill(v, 'CD99', 'Focal / patchy positive', 'CD99 patchy', 'Patchy/focal CD99 (favours CIC::DUX4 or BCOR-altered sarcoma over Ewing sarcoma)'),
      makeMarkerPill(v, 'FLI-1', 'Positive', 'FLI-1 +', 'Nuclear FLI-1 positivity (Ewing sarcoma EWSR1::FLI1)'),
      makeFieldPill(v, 'ewsr1', 'EWSR1::FLI1 fusion detected', 'Not performed', 'EWSR1::FLI1', 'Canonical FET::ETS EWSR1::FLI1 fusion (Ewing sarcoma)'),
      makeFieldPill(v, 'ewsr1', 'No EWSR1 rearrangement detected', 'Not performed', 'EWSR1 \u2212', 'No EWSR1 rearrangement (check CIC, BCOR, HEY1::NCOA2 or small cell OS)'),
      makeMarkerPill(v, 'BCOR', 'Positive', 'BCOR +', 'Strong diffuse nuclear BCOR (BCOR::CCNB3 / BCOR-altered sarcoma)'),
      makeFieldPill(v, 'fusionBone', 'BCOR::CCNB3 or BCOR alteration detected', 'Not performed', 'BCOR::CCNB3', 'BCOR::CCNB3 or BCOR genetic alteration'),
      makeFieldPill(v, 'fusionBone', 'CIC::DUX4 rearrangement detected', 'Not performed', 'CIC::DUX4', 'CIC::DUX4 rearrangement (CIC-rearranged sarcoma)'),
      makeFieldPill(v, 'fusionBone', 'EWSR1::NFATC2 or FUS::NFATC2 fusion detected', 'Not performed', 'EWSR1::NFATC2', 'EWSR1/FUS::NFATC2 non-ETS round cell sarcoma'),
      makeFieldPill(v, 'fusionBone', 'HEY1::NCOA2 fusion detected', 'Not performed', 'HEY1::NCOA2', 'HEY1::NCOA2 fusion (mesenchymal chondrosarcoma)'),
      makeMarkerPill(v, 'SATB2', 'Positive', 'SATB2 +', 'SATB2 positive (small cell osteosarcoma / BCOR sarcoma)'),
    ];
    rule = 'WHO 5e small round cell bone triage: Crisp diffuse membranous CD99 + nuclear FLI-1 + FET::ETS fusion (EWSR1::FLI1 / ERG) -> Ewing sarcoma. Patchy CD99 + prominent nucleoli/necrosis + CIC::DUX4 -> CIC-rearranged sarcoma; strong nuclear BCOR + BCOR::CCNB3 -> BCOR-altered sarcoma; EWSR1/FUS::NFATC2 -> EWSR1::non-ETS sarcoma; HEY1::NCOA2 -> mesenchymal chondrosarcoma; EWSR1\u2212 with lace-like osteoid -> small cell osteosarcoma.';
  } else if (pattern === 'Physaliphorous / epithelioid cords in myxoid stroma') {
    pills = [
      makeMarkerPill(v, 'Brachyury', 'Positive', 'Brachyury +', 'Nuclear brachyury (TBXT) — defining notochordal lineage marker for chordoma'),
      makeMarkerPill(v, 'AE1/AE3', 'Positive', 'AE1/AE3 +', 'Pan-cytokeratin AE1/AE3 positive (chordoma)'),
      makeMarkerPill(v, 'S100', 'Positive', 'S100 +', 'S100 positive (chordoma & chondrosarcoma)'),
      makeMarkerPill(v, 'INI1', 'Retained (intact nuclear)', 'INI1 Retained', 'Intact nuclear INI1 (SMARCB1) in conventional chordoma'),
      makeMarkerPill(v, 'INI1', 'Loss of nuclear expression', 'INI1 Loss', 'Complete nuclear INI1 (SMARCB1) loss — defines poorly differentiated chordoma'),
      makeMarkerPill(v, 'MNF116', 'Positive', 'MNF116 +', 'Pan-cytokeratin MNF116 positive'),
    ];
    rule = 'Notochordal triage: Nuclear brachyury (TBXT) + pan-cytokeratin (AE1/AE3) + S100 separates axial chordoma from chondrosarcoma (brachyury\u2212) and metastatic carcinoma. Always check INI1 (SMARCB1): retained in conventional chordoma vs complete loss in poorly differentiated chordoma.';
  } else if (pattern === 'Basaloid / epithelial nests in osteofibrous stroma') {
    pills = [
      makeMarkerPill(v, 'AE1/AE3', 'Positive', 'AE1/AE3 +', 'Pan-cytokeratin AE1/AE3 highlights epithelial islands/strands in adamantinoma'),
      makeMarkerPill(v, 'MNF116', 'Positive', 'MNF116 +', 'Pan-cytokeratin MNF116 highlights basaloid/tubular epithelial nests'),
      makeMarkerPill(v, 'ERG', 'Negative', 'ERG \u2212', 'ERG negative (excludes vascular pseudo-tubular mimic)'),
      makeMarkerPill(v, 'MUC4', 'Positive', 'MUC4 +', 'MUC4 positive (sclerosing epithelioid fibrosarcoma differential)'),
      makeMarkerPill(v, 'Brachyury', 'Negative', 'Brachyury \u2212', 'Excludes chordoma'),
    ];
    rule = 'Tibial/fibular diaphyseal fibro-epithelial triage: Pan-cytokeratin (AE1/AE3, MNF116) highlights conspicuous epithelial nests/tubules in classic adamantinoma of long bones vs sparse scattered CK+ strands in osteofibrous dysplasia-like adamantinoma. High-grade sarcomatous overgrowth defines dedifferentiated adamantinoma.';
  } else if (pattern === 'Vascular / epithelioid vasoformative') {
    pills = [
      makeMarkerPill(v, 'ERG', 'Positive', 'ERG +', 'Nuclear ERG endothelial lineage marker'),
      makeMarkerPill(v, 'CD31', 'Positive', 'CD31 +', 'Membranous CD31 endothelial marker (confirm alongside ERG)'),
      makeMarkerPill(v, 'AE1/AE3', 'Positive', 'AE1/AE3 +', 'Diffuse AE1/AE3 in pseudomyogenic HE; aberrant CK in EHE & epithelioid angiosarcoma'),
      makeFieldPill(v, 'fusionBone', 'WWTR1::CAMTA1 fusion detected', 'Not performed', 'WWTR1::CAMTA1', 'Canonical EHE fusion (~90% of epithelioid haemangioendotheliomas)'),
      makeFieldPill(v, 'fusionBone', 'YAP1::TFE3 fusion detected', 'Not performed', 'YAP1::TFE3', 'Vasoformative eosinophilic EHE fusion (~10%)'),
      makeFieldPill(v, 'fusionBone', 'SERPINE1::FOSB fusion detected', 'Not performed', 'SERPINE1::FOSB', 'SERPINE1::FOSB / ACTB::FOSB fusion (pseudomyogenic haemangioendothelioma)'),
      makeFieldPill(v, 'fusionBone', 'FOS or FOSB rearrangement detected', 'Not performed', 'FOS / FOSB +', 'FOS or FOSB rearrangement (epithelioid haemangioma of bone)'),
      makeMarkerPill(v, 'INI1', 'Retained (intact nuclear)', 'INI1 Retained', 'Intact nuclear INI1 (preserved in pseudomyogenic HE vs lost in epithelioid sarcoma)'),
    ];
    rule = 'Primary bone vascular triage: ERG+/CD31+ confirm endothelial lineage -> Epithelioid haemangioma (lobular vessels + eosinophils, FOS/FOSB, CAP Not staged) vs Pseudomyogenic HE (multifocal bone, bright eosinophilic rhabdomyoblast-like cells, AE1/AE3+ & ERG+, CD31/CD34 often\u2212, INI1 intact, SERPINE1::FOSB) vs EHE (myxohyaline blister cells, WWTR1::CAMTA1 / YAP1::TFE3) vs Angiosarcoma (high-grade atypia/mitoses).';
  } else {
    // Pleomorphic / spindle sarcoma without matrix or unset pattern
    pills = [
      makeMarkerPill(v, 'MUC4', 'Positive', 'MUC4 +', 'Strong diffuse MUC4 (sclerosing epithelioid fibrosarcoma of bone)'),
      makeMarkerPill(v, 'Brachyury', 'Positive', 'Brachyury +', 'Nuclear brachyury (chordoma / dedifferentiated chordoma)'),
      makeMarkerPill(v, 'INI1', 'Retained (intact nuclear)', 'INI1 Retained', 'Retained nuclear INI1'),
      makeMarkerPill(v, 'INI1', 'Loss of nuclear expression', 'INI1 Loss', 'Nuclear INI1 loss (poorly differentiated chordoma / rhabdoid)'),
      makeMarkerPill(v, 'AE1/AE3', 'Positive', 'AE1/AE3 +', 'Pan-cytokeratin AE1/AE3 (adamantinoma, chordoma, pseudomyogenic HE or metastatic carcinoma!)'),
      makeMarkerPill(v, 'ERG', 'Positive', 'ERG +', 'Nuclear ERG (EHE / pseudomyogenic HE / angiosarcoma)'),
      makeFieldPill(v, 'fusionBone', 'WWTR1::CAMTA1 fusion detected', 'Not performed', 'WWTR1::CAMTA1', 'Epithelioid haemangioendothelioma fusion'),
      makeFieldPill(v, 'fusionBone', 'SERPINE1::FOSB fusion detected', 'Not performed', 'SERPINE1::FOSB', 'Pseudomyogenic haemangioendothelioma fusion'),
      makeMarkerPill(v, 'CD1a', 'Positive', 'CD1a +', 'CD1a positive (Langerhans cell histiocytosis)'),
      makeMarkerPill(v, 'BRAF V600E', 'Positive', 'BRAF V600E +', 'BRAF V600E positive (LCH / kinase-altered bone neoplasm)'),
      makeMarkerPill(v, 'SMA', 'Positive', 'SMA +', 'Smooth muscle actin (primary leiomyosarcoma of bone)'),
      makeMarkerPill(v, 'Desmin', 'Positive', 'Desmin +', 'Desmin (leiomyosarcoma / rhabdomyosarcoma of bone)'),
      makeMarkerPill(v, 'Beta-catenin', 'Positive', 'Beta-catenin +', 'Nuclear beta-catenin (desmoplastic fibroma CTNNB1)'),
      makeMarkerPill(v, 'Pan-TRK', 'Positive', 'Pan-TRK +', 'Pan-TRK screen for NTRK-rearranged primary intraosseous spindle tumour'),
    ];
    rule = 'Matrix-poor spindle / pleomorphic bone exclusion rule: Primary UPS and leiomyosarcoma of bone are strict diagnoses of exclusion — thoroughly sample and test to rule out dedifferentiated chondrosarcoma (IDH1/IDH2), malignant GCTB (H3.3 G34W), fibroblastic osteosarcoma (SATB2 / slab osteoid), dedifferentiated chordoma (brachyury), SEF (MUC4), TK-fusion spindle tumour (Pan-TRK / NGS) and metastatic sarcomatoid carcinoma (AE1/AE3, MNF116).';
  }

  const activeMarkers = ihc.panel.map((m) => {
    const r = ihc.res(m);
    if (r === 'Positive') return `${m}+`;
    if (r === 'Focal / patchy positive') return `${m} focal+`;
    if (r === 'Weak positive') return `${m} weak+`;
    if (r === 'Negative') return `${m}\u2212`;
    if (r === 'Loss of nuclear expression') return `${m} lost`;
    if (r === 'Mosaic / reduced') return `${m} mosaic/reduced`;
    if (r === 'Retained (intact nuclear)') return `${m} retained`;
    return m;
  });

  const molBits = [];
  if (ewsr1 !== 'Not performed') molBits.push(`EWSR1: ${ewsr1}`);
  if (mdm2 !== 'Not performed') molBits.push(`MDM2 FISH: ${mdm2}`);
  if (idh !== 'Not performed') molBits.push(`IDH1/2: ${idh}`);
  if (fusion !== 'Not performed') molBits.push(fusion);

  const hasDefinitiveMol = (ewsr1 !== 'Not performed' && ewsr1 !== 'Pending')
    || (mdm2 !== 'Not performed' && mdm2 !== 'Pending')
    || (idh !== 'Not performed' && idh !== 'Pending')
    || (fusion !== 'Not performed' && fusion !== 'Pending');
  const settled = activeMarkers.length > 0 || Boolean(ihc.ihcText) || hasDefinitiveMol;

  const acidDecalNote = v.decalcification === 'Nitric acid'
    ? ' \u26a0 Nitric acid decalcification degrades nucleic acids — select undecalcified soft-tissue extension or EDTA-decalcified block for FISH / NGS.'
    : '';

  let summary = '';
  if (activeMarkers.length || molBits.length) {
    summary = [
      activeMarkers.length ? `QMH IHC: ${activeMarkers.join(', ')}` : '',
      molBits.length ? molBits.join(' \u00b7 ') : '',
    ].filter(Boolean).join(' \u2014 ');
  } else if (ihc.ihcText) {
    summary = `Free-text IHC recorded (${ihc.ihcText.slice(0, 90)}${ihc.ihcText.length > 90 ? '\u2026' : ''}).`;
  } else {
    summary = 'No QMH surrogate IHC or molecular/FISH study recorded yet — toggle matrix-tailored antibodies or molecular studies below.';
  }
  summary += acidDecalNote;

  return {
    settled,
    summary,
    rule,
    quickPills: pills,
    jumpField,
  };
}

/** Suggest a working WHO 5e bone entity when `histType` is not yet selected. */
function suggestEntityFromFindings(v, pattern, ihc, ctx) {
  const ewsr1 = v.ewsr1 || 'Not performed';
  const mdm2 = v.mdm2 || 'Not performed';
  const idh = v.idh || 'Not performed';
  const fusion = v.fusionBone || 'Not performed';
  const g = S.gradeCode(v);

  if (fusion === 'H3-3A (H3F3A) p.G34W / G34 mutation detected' || ihc.isPos('H3.3 G34W')) {
    return g === 'G3' ? 'Primary malignant giant cell tumour of bone' : 'Giant cell tumour of bone';
  }
  if (fusion === 'HEY1::NCOA2 fusion detected') return 'Mesenchymal chondrosarcoma';
  if (fusion === 'CIC::DUX4 rearrangement detected') return 'CIC-rearranged sarcoma';
  if (fusion === 'BCOR::CCNB3 or BCOR alteration detected' || (ihc.isDiffusePos('BCOR') && pattern === 'Small round blue cell sheets')) {
    return 'Sarcoma with BCOR genetic alterations';
  }
  if (fusion === 'EWSR1::NFATC2 or FUS::NFATC2 fusion detected') {
    return 'Round cell sarcoma with EWSR1::non-ETS fusions (specify)';
  }
  if (['EWSR1 rearrangement detected', 'EWSR1::FLI1 fusion detected', 'EWSR1::ERG fusion detected'].includes(ewsr1)) {
    return 'Ewing sarcoma';
  }
  if (ihc.isDiffusePos('CD99') && ihc.isPos('FLI-1') && pattern === 'Small round blue cell sheets' && !ihc.isPos('BCOR')) {
    return 'Ewing sarcoma';
  }
  if (fusion === 'WWTR1::CAMTA1 fusion detected' || fusion === 'YAP1::TFE3 fusion detected') {
    return 'Epithelioid haemangioendothelioma';
  }
  if (fusion === 'SERPINE1::FOSB fusion detected') {
    return 'Pseudomyogenic haemangioendothelioma';
  }
  if (fusion === 'FOS or FOSB rearrangement detected') {
    return pattern === 'Vascular / epithelioid vasoformative' ? 'Epithelioid haemangioma' : 'Osteoblastoma';
  }
  if (fusion === 'CTNNB1 mutation detected' || (ihc.isPos('Beta-catenin') && pattern === 'Pleomorphic / spindle sarcoma without matrix')) {
    return 'Desmoplastic fibroma';
  }
  if (ihc.isPos('CD1a') || (fusion === 'BRAF p.V600E mutation detected' && pattern === 'Osteoclast-rich giant cell proliferation')) {
    return 'Langerhans cell histiocytosis';
  }
  if (fusion === 'NTRK / ALK / BRAF kinase fusion detected' || (ihc.isPos('Pan-TRK') && pattern === 'Pleomorphic / spindle sarcoma without matrix')) {
    return 'TK-fusion (NTRK, ALK, BRAF) tumour, primary intraosseous (specify)';
  }
  if (mdm2 === 'Amplification detected') {
    if (g === 'G3') {
      return ctx.isSurface
        ? 'Parosteal osteosarcoma with high-grade transformation'
        : 'Low-grade central osteosarcoma with high-grade transformation';
    }
    return ctx.isSurface ? 'Parosteal osteosarcoma' : 'Low-grade central osteosarcoma';
  }
  if (['IDH1 mutation detected', 'IDH2 mutation detected'].includes(idh) || ihc.isPos('IDH1 R132H')) {
    if (ctx.isSurface) return 'Periosteal chondrosarcoma';
    if (g === 'G1' && ctx.isAppendicularTubular) return 'Atypical cartilaginous tumour';
    return 'Chondrosarcoma';
  }
  if (ihc.isPos('Brachyury')) {
    return ihc.isLost('INI1') ? 'Poorly differentiated chordoma' : 'Conventional chordoma';
  }
  if (ihc.isDiffusePos('MUC4')) return 'Sclerosing epithelioid fibrosarcoma';
  if ((ihc.isPos('AE1/AE3') || ihc.isPos('MNF116')) && pattern === 'Basaloid / epithelial nests in osteofibrous stroma') {
    return 'Adamantinoma of long bones';
  }
  if ((ihc.isPos('ERG') || ihc.isPos('CD31')) && pattern === 'Vascular / epithelioid vasoformative') {
    return 'Angiosarcoma';
  }
  if (ihc.isPos('SMA') && ihc.isPos('Desmin') && pattern === 'Pleomorphic / spindle sarcoma without matrix') {
    return 'Leiomyosarcoma of bone';
  }
  if (ihc.isPos('SATB2') && pattern === 'Malignant osteoid / bone-forming') {
    return 'Conventional osteosarcoma';
  }
  return '';
}

/** Compute unrecorded QMH bone IHC, FISH / molecular studies, and Decal hold status for Queue Hold. */
function computeRecommendations(v, pattern, ihc, ctx) {
  const t = str(v.histType);
  const ewsr1 = v.ewsr1 || 'Not performed';
  const mdm2 = v.mdm2 || 'Not performed';
  const idh = v.idh || 'Not performed';
  const fusion = v.fusionBone || 'Not performed';

  const notDone = (m) => !ihc.isSelected(m) && !ihc.mentionedInFreeText(m);
  let wantIhc = [];
  const wantMol = [];

  const ewsr1Settled = ewsr1 !== 'Not performed' && ewsr1 !== 'Pending';
  const mdm2Settled = mdm2 === 'Amplification detected' || mdm2 === 'No amplification detected';
  const idhSettled = idh !== 'Not performed' && idh !== 'Pending';
  const fusionSettled = fusion !== 'Not performed' && fusion !== 'Pending';

  if (
    pattern === 'Low-grade fibro-osseous / parallel bone trabeculae'
    || ['Parosteal osteosarcoma', 'Parosteal osteosarcoma with high-grade transformation', 'Low-grade central osteosarcoma', 'Low-grade central osteosarcoma with high-grade transformation', 'Osteoblastoma'].includes(t)
  ) {
    if (!ihc.isPos('SATB2')) wantIhc = ['SATB2'];
    if (mdm2 === 'Not performed' && t !== 'Osteoblastoma') wantMol.push('MDM2 FISH');
    if (!fusionSettled && (t === 'Osteoblastoma' || mdm2 === 'No amplification detected')) wantMol.push('Fusion NGS');
  } else if (pattern === 'Malignant osteoid / bone-forming') {
    if (!t && !ihc.panel.length && !ihc.ihcText) {
      wantIhc = ['SATB2', 'H3.3 G34W', 'IDH1 R132H', 'S100'];
    }
    if (t === 'Small cell osteosarcoma' && !ewsr1Settled) wantMol.push('EWSR1 FISH');
  } else if (pattern === 'Hyaline or myxoid chondroid matrix') {
    if (t === 'Mesenchymal chondrosarcoma') {
      if (!ihc.isPos('S100') || !ihc.isPos('CD99')) wantIhc = ['S100', 'CD99'];
      if (!fusionSettled) wantMol.push('Fusion NGS');
    } else {
      if (!ihc.isPos('S100') && !ihc.isPos('IDH1 R132H') && !idhSettled) {
        wantIhc = ctx.isAxial ? ['S100', 'IDH1 R132H', 'Brachyury', 'AE1/AE3'] : ['S100', 'IDH1 R132H', 'SATB2'];
      }
      if (idh === 'Not performed' && !ihc.isPos('IDH1 R132H') && !['Synovial chondromatosis', 'Clear cell chondrosarcoma'].includes(t)) {
        wantMol.push('IDH1/IDH2 sequencing');
      }
    }
  } else if (pattern === 'Osteoclast-rich giant cell proliferation') {
    if (t === 'Langerhans cell histiocytosis') {
      if (!ihc.isPos('CD1a')) wantIhc = ['CD1a', 'S100', 'BRAF V600E'];
      else if (notDone('BRAF V600E') && !fusionSettled) wantIhc = ['BRAF V600E'];
    } else {
      if (!ihc.isPos('H3.3 G34W') && fusion !== 'H3-3A (H3F3A) p.G34W / G34 mutation detected') {
        wantIhc = ['H3.3 G34W', 'SATB2', 'S100', 'CD1a'];
      }
      if (ihc.isNeg('H3.3 G34W') && !fusionSettled) {
        wantMol.push('Fusion NGS');
      }
    }
  } else if (pattern === 'Small round blue cell sheets') {
    if (t === 'Small cell osteosarcoma') {
      if (!ihc.isPos('SATB2')) wantIhc = ['SATB2', 'CD99'];
      if (!ewsr1Settled) wantMol.push('EWSR1 FISH');
    } else if (t === 'Mesenchymal chondrosarcoma') {
      if (!ihc.isPos('S100')) wantIhc = ['S100', 'CD99'];
      if (!fusionSettled) wantMol.push('Fusion NGS');
    } else {
      if (!ihc.isPos('CD99') && !ihc.isPos('BCOR')) {
        wantIhc = ['CD99', 'FLI-1', 'BCOR', 'SATB2', 'S100', 'INI1', 'AE1/AE3'];
      }
      if (ewsr1 === 'Not performed' && !['CIC-rearranged sarcoma', 'Sarcoma with BCOR genetic alterations'].includes(t)) {
        wantMol.push('EWSR1 FISH');
      }
      if (
        !fusionSettled
        && (
          ['CIC-rearranged sarcoma', 'Sarcoma with BCOR genetic alterations', 'Round cell sarcoma with EWSR1::non-ETS fusions (specify)'].includes(t)
          || ewsr1 === 'No EWSR1 rearrangement detected'
          || ihc.isPos('BCOR')
          || ihc.isFocalPos('CD99')
        )
      ) {
        wantMol.push('Fusion NGS');
      }
    }
  } else if (pattern === 'Physaliphorous / epithelioid cords in myxoid stroma') {
    if (!ihc.isPos('Brachyury') || !ihc.isSelected('INI1')) {
      wantIhc = ['Brachyury', 'AE1/AE3', 'S100', 'INI1'];
    }
  } else if (pattern === 'Basaloid / epithelial nests in osteofibrous stroma') {
    if (!ihc.isPos('AE1/AE3') && !ihc.isPos('MNF116')) {
      wantIhc = ['AE1/AE3', 'MNF116', 'ERG', 'SATB2'];
    }
  } else if (pattern === 'Vascular / epithelioid vasoformative') {
    if (!ihc.isPos('ERG') && !ihc.isPos('CD31')) {
      wantIhc = ['ERG', 'CD31', 'AE1/AE3', 'INI1'];
    }
    if (!fusionSettled && t !== 'Angiosarcoma') {
      wantMol.push('Fusion NGS');
    }
  } else if (t === 'Sclerosing epithelioid fibrosarcoma') {
    if (!ihc.isPos('MUC4')) wantIhc = ['MUC4', 'SATB2', 'AE1/AE3', 'S100'];
    if (!fusionSettled) wantMol.push('Fusion NGS');
  } else if (t === 'Desmoplastic fibroma') {
    if (!ihc.isPos('Beta-catenin')) wantIhc = ['Beta-catenin', 'SMA', 'CD34'];
    if (!fusionSettled) wantMol.push('Fusion NGS');
  } else if (t === 'Leiomyosarcoma of bone') {
    if (!ihc.isPos('SMA') && !ihc.isPos('Desmin')) wantIhc = ['SMA', 'Desmin', 'AE1/AE3', 'S100', 'SATB2'];
  } else if (t === 'TK-fusion (NTRK, ALK, BRAF) tumour, primary intraosseous (specify)') {
    if (!ihc.isPos('Pan-TRK')) wantIhc = ['Pan-TRK', 'CD34', 'S100', 'SMA'];
    if (!fusionSettled) wantMol.push('Fusion NGS');
  } else {
    // UPS of bone or blank working draft
    if (!ihc.panel.length && !ihc.ihcText) {
      wantIhc = ['SATB2', 'H3.3 G34W', 'Brachyury', 'CD99', 'IDH1 R132H', 'S100', 'ERG', 'AE1/AE3', 'MUC4'];
    }
    if (!t && !mdm2Settled && mdm2 === 'Not performed') wantMol.push('MDM2 FISH');
    if (t === 'Undifferentiated pleomorphic sarcoma' && idh === 'Not performed') wantMol.push('IDH1/IDH2 sequencing');
  }

  const recommendedIhc = [...new Set(wantIhc)].filter(notDone);
  const recommendedMol = [...new Set(wantMol)];
  const needsDecal = Boolean(
    (v.decalcification || 'Formic acid') !== 'None'
    && (!num(v.blocks) || !t || (v.treatmentEffect === 'Present' && num(v.viablePct) === null))
  );
  const extraReasons = needsDecal ? ['Decal'] : [];

  return { recommendedIhc, recommendedMol, extraReasons };
}

/** Build the 5-group Discriminator Matrix cards for `groupId` with live +1/-1/0 criteria. */
export function buildBoneMatrixCards(groupId, v = {}, ihcIn = null, ctxIn = null) {
  const ihc = ihcIn || readBoneIhc(v);
  const ctx = ctxIn || siteContextInfo(v);
  const pattern = inferMatrixPattern(v);
  const ewsr1 = v.ewsr1 || 'Not performed';
  const mdm2 = v.mdm2 || 'Not performed';
  const idh = v.idh || 'Not performed';
  const fusion = v.fusionBone || 'Not performed';
  const g = S.gradeCode(v);

  const patState = (...pats) => (!pattern ? 0 : (pats.includes(pattern) ? 1 : 0));
  const markerState = (m, allowFocal = true) => {
    if (allowFocal ? ihc.isPos(m) : ihc.isDiffusePos(m)) return 1;
    if (ihc.isNeg(m)) return -1;
    return 0;
  };
  const lossState = (m, expectLoss = true) => {
    if (ihc.isLost(m)) return expectLoss ? 1 : -1;
    if (ihc.isRetained(m)) return expectLoss ? -1 : 1;
    return 0;
  };
  const mdm2State = (expectAmp) => {
    if (mdm2 === 'Amplification detected') return expectAmp ? 1 : -1;
    if (mdm2 === 'No amplification detected') return expectAmp ? -1 : 1;
    return 0;
  };
  const ewsr1State = (expectPos) => {
    const pos = ['EWSR1 rearrangement detected', 'EWSR1::FLI1 fusion detected', 'EWSR1::ERG fusion detected'].includes(ewsr1);
    const neg = ewsr1 === 'No EWSR1 rearrangement detected';
    if (pos) return expectPos ? 1 : -1;
    if (neg) return expectPos ? -1 : 1;
    return 0;
  };
  const idhState = (expectPos) => {
    const pos = ['IDH1 mutation detected', 'IDH2 mutation detected'].includes(idh) || ihc.isPos('IDH1 R132H');
    const neg = idh === 'No IDH1 or IDH2 mutation detected';
    if (pos) return expectPos ? 1 : -1;
    if (neg) return expectPos ? -1 : 1;
    return 0;
  };
  const fusionState = (...allowed) => {
    if (fusion === 'Not performed' || fusion === 'Pending') return 0;
    if (allowed.includes(fusion)) return 1;
    if (fusion === 'No pathogenic fusion or mutation detected') return -1;
    return -1;
  };

  const ALL = {
    osteogenic: [
      {
        entity: 'Conventional osteosarcoma',
        gradeLabel: 'G3 high grade by definition \u00b7 Metaphyseal medullary \u00b7 Direct malignant osteoid',
        atlasTarget: { fieldId: 'histType', groupHeading: 'High-grade osteosarcomas (conventional, telangiectatic, small cell)' },
        criteria: [
          { label: 'Metaphyseal / medullary destructive mass', state: ctx.isSurface && !ctx.isMedullary ? -1 : (ctx.isMetaphyseal || ctx.isMedullary ? 1 : 0) },
          { label: 'Malignant osteoid / bone-forming matrix', state: patState('Malignant osteoid / bone-forming') },
          { label: 'SATB2 + / H3.3 G34W \u2212 / IDH1-2 wild-type', state: ihc.isPos('H3.3 G34W') || idhState(true) === 1 ? -1 : (ihc.isPos('SATB2') || ihc.isNeg('H3.3 G34W') ? 1 : 0) },
          { label: 'High-grade atypia (G3)', state: g === 'G1' ? -1 : (g === 'G3' ? 1 : 0) },
        ],
      },
      {
        entity: 'Telangiectatic osteosarcoma',
        gradeLabel: 'G3 high grade \u00b7 Expansile fluid-fluid levels \u00b7 High-grade septa + fine osteoid',
        atlasTarget: { fieldId: 'histType', groupHeading: 'High-grade osteosarcomas (conventional, telangiectatic, small cell)' },
        criteria: [
          { label: 'Expansile lytic / fluid-fluid levels or cystic cut surface', state: ctx.radiologyPattern === 'Expansile / fluid-fluid levels' || arr(v.cutSurface).some((c) => c === 'Cystic' || c === 'Haemorrhagic') ? 1 : 0 },
          { label: 'Malignant osteoid in aneurysmal septa', state: patState('Malignant osteoid / bone-forming') },
          { label: 'USP6 rearrangement & H3.3 G34W negative (excludes ABC / GCTB)', state: fusion === 'USP6 rearrangement detected' || ihc.isPos('H3.3 G34W') ? -1 : (ihc.isNeg('H3.3 G34W') || fusion === 'No pathogenic fusion or mutation detected' ? 1 : 0) },
        ],
      },
      {
        entity: 'Small cell osteosarcoma',
        gradeLabel: 'G3 high grade \u00b7 Small round cells + focal lace-like osteoid \u00b7 EWSR1 negative',
        atlasTarget: { fieldId: 'histType', groupHeading: 'High-grade osteosarcomas (conventional, telangiectatic, small cell)' },
        criteria: [
          { label: 'Small round cell + malignant osteoid pattern', state: patState('Small round blue cell sheets', 'Malignant osteoid / bone-forming') },
          { label: 'SATB2 +', state: markerState('SATB2', true) },
          { label: 'EWSR1 rearrangement negative (excludes Ewing sarcoma)', state: ewsr1State(false) },
        ],
      },
      {
        entity: 'Periosteal osteosarcoma',
        gradeLabel: 'G2 intermediate grade \u00b7 Diaphyseal surface chondroblastic OS',
        atlasTarget: { fieldId: 'histType', groupHeading: 'High-grade osteosarcomas (conventional, telangiectatic, small cell)' },
        criteria: [
          { label: 'Juxtacortical / diaphyseal surface mass without medullary invasion', state: ctx.isSurface || ctx.isDiaphyseal ? 1 : 0 },
          { label: 'Chondroblastic & radiating neoplastic osteoid matrix', state: patState('Malignant osteoid / bone-forming', 'Hyaline or myxoid chondroid matrix') },
          { label: 'Intermediate grade (G2) & MDM2 non-amplified', state: mdm2 === 'Amplification detected' ? -1 : (g === 'G2' || mdm2 === 'No amplification detected' ? 1 : 0) },
        ],
      },
      {
        entity: 'High-grade surface osteosarcoma',
        gradeLabel: 'G3 high grade \u00b7 Cortical surface conventional-grade OS',
        atlasTarget: { fieldId: 'histType', groupHeading: 'High-grade osteosarcomas (conventional, telangiectatic, small cell)' },
        criteria: [
          { label: 'Surface / juxtacortical mass', state: ctx.isSurface ? 1 : 0 },
          { label: 'High-grade malignant osteoid matrix (G3)', state: g === 'G1' ? -1 : (patState('Malignant osteoid / bone-forming') || (g === 'G3' ? 1 : 0)) },
          { label: 'MDM2 non-amplified (excludes dedifferentiated parosteal OS)', state: mdm2State(false) },
        ],
      },
      {
        entity: 'Parosteal osteosarcoma',
        gradeLabel: 'G1 low grade \u00b7 Cortical surface streamer trabeculae \u00b7 12q15 MDM2 amplified',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Low-grade osteosarcomas (parosteal, low-grade central) and osteoblastoma' },
        criteria: [
          { label: 'Surface / juxtacortical location (classic posterior distal femur)', state: ctx.isSurface ? 1 : (ctx.isMedullary && !ctx.locs.includes('Surface') ? -1 : 0) },
          { label: 'Parallel woven/lamellar bone in bland spindle stroma', state: patState('Low-grade fibro-osseous / parallel bone trabeculae') },
          { label: 'MDM2 FISH amplification detected', state: mdm2State(true) },
          { label: 'Low grade (G1, no high-grade sarcomatous overgrowth)', state: g === 'G2' || g === 'G3' ? -1 : (g === 'G1' ? 1 : 0) },
        ],
      },
      {
        entity: 'Parosteal osteosarcoma with high-grade transformation',
        gradeLabel: 'G3 dedifferentiated \u00b7 Surface G1 parosteal + high-grade sarcoma \u00b7 MDM2+',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Low-grade osteosarcomas (parosteal, low-grade central) and osteoblastoma' },
        criteria: [
          { label: 'Surface / juxtacortical mass', state: ctx.isSurface ? 1 : 0 },
          { label: 'Biphasic low-grade fibro-osseous & high-grade osteoid/spindle sarcoma', state: patState('Malignant osteoid / bone-forming', 'Low-grade fibro-osseous / parallel bone trabeculae') },
          { label: 'MDM2 FISH amplification detected', state: mdm2State(true) },
          { label: 'High grade (G3)', state: g === 'G1' ? -1 : (g === 'G3' ? 1 : 0) },
        ],
      },
      {
        entity: 'Low-grade central osteosarcoma',
        gradeLabel: 'G1 low grade \u00b7 Medullary lamellar bone permeation \u00b7 MDM2+ / GNAS\u2212',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Low-grade osteosarcomas (parosteal, low-grade central) and osteoblastoma' },
        criteria: [
          { label: 'Intramedullary lesion permeating native lamellar bone', state: ctx.isMedullary || ctx.hasPermeationOrBreach ? 1 : (ctx.cortexStatus === 'Surface lesion without medullary invasion' ? -1 : 0) },
          { label: 'Low-grade fibro-osseous / anastomosing woven bone', state: patState('Low-grade fibro-osseous / parallel bone trabeculae') },
          { label: 'MDM2 FISH amplified (separates from GNAS fibrous dysplasia)', state: fusion === 'GNAS activating mutation detected' ? -1 : mdm2State(true) },
          { label: 'Low grade (G1)', state: g === 'G2' || g === 'G3' ? -1 : (g === 'G1' ? 1 : 0) },
        ],
      },
      {
        entity: 'Osteoblastoma',
        gradeLabel: 'CAP Not staged \u00b7 Plump osteoblast rimming without host permeation \u00b7 FOS / FOSB',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Low-grade osteosarcomas (parosteal, low-grade central) and osteoblastoma' },
        criteria: [
          { label: 'Circumscribed lytic/osteoblastic nidus (>20 mm, often posterior spine)', state: ctx.siteGroup === S.SITE.spine || ctx.cortexStatus === 'Intact cortex' ? 1 : 0 },
          { label: 'Woven bone rimmed by plump osteoblasts', state: patState('Low-grade fibro-osseous / parallel bone trabeculae', 'Malignant osteoid / bone-forming') },
          { label: 'FOS or FOSB rearrangement / SATB2+', state: fusion === 'FOS or FOSB rearrangement detected' ? 1 : (ihc.isPos('SATB2') ? 1 : 0) },
          { label: 'MDM2 non-amplified', state: mdm2State(false) },
        ],
      },
    ],

    chondrogenic: [
      {
        entity: 'Atypical cartilaginous tumour',
        gradeLabel: 'G1 low grade \u00b7 WHO 5e appendicular tubular bone \u00b7 Host lamellar bone entrapment',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Chondrosarcoma (conventional, dedifferentiated, mesenchymal, clear cell)' },
        criteria: [
          { label: 'Appendicular tubular bone site (WHO 5e: axial G1 = Chondrosarcoma)', state: ctx.isAxial ? -1 : (ctx.isAppendicularTubular ? 1 : 0) },
          { label: 'Hyaline chondroid matrix + marrow permeation', state: patState('Hyaline or myxoid chondroid matrix') },
          { label: 'Grade 1 cytology (no mitoses or high-grade atypia)', state: g === 'G2' || g === 'G3' ? -1 : (g === 'G1' ? 1 : 0) },
          { label: 'S100+ / IDH1 or IDH2 mutation (~50%)', state: ihc.isPos('S100') || idhState(true) === 1 ? 1 : 0 },
        ],
      },
      {
        entity: 'Chondrosarcoma',
        gradeLabel: 'Axial G1 or Any-site G2\u2013G3 \u00b7 Host bone entrapment \u00b7 IDH1/IDH2 (~50\u201360%)',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Chondrosarcoma (conventional, dedifferentiated, mesenchymal, clear cell)' },
        criteria: [
          { label: 'Hyaline / myxoid chondroid matrix permeating host bone', state: patState('Hyaline or myxoid chondroid matrix') || (ctx.radiologyPattern === 'Rings-and-arcs chondroid matrix' ? 1 : 0) },
          { label: 'Axial site (if G1) or Grade 2\u20133 cytological atypia', state: g === 'G1' && ctx.isAppendicularTubular && !ctx.isAxial ? -1 : (ctx.isAxial || g === 'G2' || g === 'G3' ? 1 : 0) },
          { label: 'S100+ & IDH1 / IDH2 mutant (~50\u201360%)', state: ihc.isPos('S100') || idhState(true) === 1 ? 1 : (ihc.isNeg('S100') ? -1 : 0) },
          { label: 'Brachyury negative (excludes axial chordoma)', state: ihc.isPos('Brachyury') ? -1 : (ihc.isNeg('Brachyury') ? 1 : 0) },
        ],
      },
      {
        entity: 'Periosteal chondrosarcoma',
        gradeLabel: 'Juxtacortical hyaline cartilage on outer cortex \u00b7 IDH1/IDH2',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Chondrosarcoma (conventional, dedifferentiated, mesenchymal, clear cell)' },
        criteria: [
          { label: 'Cortical surface / juxtacortical mass (>30\u201350 mm)', state: ctx.isSurface ? 1 : (ctx.isMedullary && !ctx.locs.includes('Surface') ? -1 : 0) },
          { label: 'Hyaline chondroid lobules eroding external cortex', state: patState('Hyaline or myxoid chondroid matrix') },
          { label: 'S100+ / IDH1 or IDH2 mutation', state: ihc.isPos('S100') || idhState(true) === 1 ? 1 : 0 },
        ],
      },
      {
        entity: 'Dedifferentiated chondrosarcoma',
        gradeLabel: 'G3 high grade \u00b7 Abrupt bimorphic cartilage + high-grade non-chondroid sarcoma',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Chondrosarcoma (conventional, dedifferentiated, mesenchymal, clear cell)' },
        criteria: [
          { label: 'Bimorphic chondroid & pleomorphic/osteogenic sarcoma', state: patState('Hyaline or myxoid chondroid matrix', 'Pleomorphic / spindle sarcoma without matrix', 'Malignant osteoid / bone-forming') },
          { label: 'Shared IDH1 / IDH2 hotspot mutation (~60\u201380%)', state: idhState(true) },
          { label: 'High grade by definition (G3)', state: g === 'G1' ? -1 : (g === 'G3' ? 1 : 0) },
        ],
      },
      {
        entity: 'Mesenchymal chondrosarcoma',
        gradeLabel: 'G3 high grade \u00b7 Small round cells + hyaline cartilage + staghorn vessels \u00b7 HEY1::NCOA2',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Chondrosarcoma (conventional, dedifferentiated, mesenchymal, clear cell)' },
        criteria: [
          { label: 'Biphasic small round cell & hyaline cartilage islands', state: patState('Small round blue cell sheets', 'Hyaline or myxoid chondroid matrix') },
          { label: 'CD99+ (round cells) & S100+ (cartilage)', state: ihc.isPos('CD99') || ihc.isPos('S100') ? 1 : 0 },
          { label: 'HEY1::NCOA2 fusion (EWSR1 negative)', state: fusion === 'HEY1::NCOA2 fusion detected' ? 1 : (ewsr1State(true) === 1 ? -1 : 0) },
        ],
      },
      {
        entity: 'Clear cell chondrosarcoma',
        gradeLabel: 'G1 low grade \u00b7 Epiphyseal clear-cell chondrocytes + woven bone trabeculae',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Chondrosarcoma (conventional, dedifferentiated, mesenchymal, clear cell)' },
        criteria: [
          { label: 'Epiphyseal / femoral or humeral head compartment', state: ctx.isEpiphyseal ? 1 : 0 },
          { label: 'Chondroid / clear-cell lobules with woven bone', state: patState('Hyaline or myxoid chondroid matrix') },
          { label: 'S100+ & H3.3 G34W negative (separates from epiphyseal GCTB)', state: ihc.isPos('H3.3 G34W') ? -1 : (ihc.isPos('S100') || ihc.isNeg('H3.3 G34W') ? 1 : 0) },
        ],
      },
      {
        entity: 'Synovial chondromatosis',
        gradeLabel: 'CAP Not staged \u00b7 Intra-articular clustered synovial cartilage nodules (FN1::ACVR2A)',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Chondrosarcoma (conventional, dedifferentiated, mesenchymal, clear cell)' },
        criteria: [
          { label: 'Joint / synovial involvement without native bone permeation', state: ctx.locs.includes('Tumour involves joint') || ctx.cortexStatus === 'Intact cortex' ? 1 : 0 },
          { label: 'Clustered hyaline chondroid lobules', state: patState('Hyaline or myxoid chondroid matrix') },
          { label: 'Lacks IDH1 / IDH2 mutation', state: idhState(false) },
        ],
      },
    ],

    giant_cell_fibro_histio: [
      {
        entity: 'Giant cell tumour of bone',
        gradeLabel: 'CAP Not staged \u00b7 Epiphyseal-metaphyseal \u00b7 Mononuclear stromal H3.3 G34W+',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Giant cell tumour of bone (GCTB) and malignant GCTB' },
        criteria: [
          { label: 'Epiphyseal / metaphyseal skeletally mature bone', state: ctx.isEpiphyseal || ctx.isMetaphyseal ? 1 : 0 },
          { label: 'Evenly spaced osteoclast-like giant cells', state: patState('Osteoclast-rich giant cell proliferation') },
          {
            label: 'Nuclear H3.3 G34W IHC+ or H3-3A G34 mutation',
            state: ihc.isPos('H3.3 G34W') || fusion === 'H3-3A (H3F3A) p.G34W / G34 mutation detected'
              ? 1
              : (ihc.isNeg('H3.3 G34W') ? -1 : 0),
          },
          { label: 'USP6 rearrangement absent (excludes primary ABC)', state: fusion === 'USP6 rearrangement detected' ? -1 : 0 },
        ],
      },
      {
        entity: 'Primary malignant giant cell tumour of bone',
        gradeLabel: 'G3 high grade \u00b7 Synchronous high-grade sarcoma juxtaposed with H3.3 G34W+ GCTB',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Giant cell tumour of bone (GCTB) and malignant GCTB' },
        criteria: [
          { label: 'Juxtaposed osteoclast-rich GCTB & high-grade sarcoma', state: patState('Osteoclast-rich giant cell proliferation', 'Pleomorphic / spindle sarcoma without matrix', 'Malignant osteoid / bone-forming') },
          {
            label: 'H3.3 G34W+ or H3-3A G34 mutation (+/- p53 overexpression)',
            state: ihc.isPos('H3.3 G34W') || fusion === 'H3-3A (H3F3A) p.G34W / G34 mutation detected' ? 1 : (ihc.isNeg('H3.3 G34W') ? -1 : 0),
          },
          { label: 'High grade (G3)', state: g === 'G1' ? -1 : (g === 'G3' || ihc.isPos('p53') ? 1 : 0) },
        ],
      },
      {
        entity: 'Secondary malignant giant cell tumour of bone',
        gradeLabel: 'G3 high grade \u00b7 High-grade sarcoma at treated/recurrent GCTB site (H3-3A G34+)',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Giant cell tumour of bone (GCTB) and malignant GCTB' },
        criteria: [
          { label: 'Recurrent / post-treatment GCTB site', state: v.recurrent === true || arr(v.preresection).some((p) => p !== 'No known preresection therapy') ? 1 : 0 },
          { label: 'High-grade pleomorphic/osteogenic sarcoma', state: patState('Osteoclast-rich giant cell proliferation', 'Pleomorphic / spindle sarcoma without matrix', 'Malignant osteoid / bone-forming') },
          { label: 'H3.3 G34W+ or H3-3A G34 mutation', state: ihc.isPos('H3.3 G34W') || fusion === 'H3-3A (H3F3A) p.G34W / G34 mutation detected' ? 1 : 0 },
        ],
      },
      {
        entity: 'Langerhans cell histiocytosis',
        gradeLabel: 'CAP Not staged \u00b7 Grooved nuclei + eosinophils \u00b7 CD1a+ / S100+ / BRAF V600E (~50%)',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Giant cell tumour of bone (GCTB) and malignant GCTB' },
        criteria: [
          { label: 'Punched-out lytic lesion (skull, spine, pelvis, femur, rib)', state: ctx.radiologyPattern === 'Lytic / geographic' || (ctx.age !== null && ctx.age < 30) ? 1 : 0 },
          { label: 'Grooved histiocytes + eosinophils & giant cells', state: patState('Osteoclast-rich giant cell proliferation') },
          { label: 'CD1a+ & S100+', state: ihc.isPos('CD1a') ? 1 : (ihc.isNeg('CD1a') ? -1 : 0) },
          { label: 'BRAF V600E IHC / mutation (~50%)', state: ihc.isPos('BRAF V600E') || fusion === 'BRAF p.V600E mutation detected' ? 1 : 0 },
        ],
      },
      {
        entity: 'Desmoplastic fibroma',
        gradeLabel: 'CAP Not staged \u00b7 Locally aggressive collagenous spindle fascicles \u00b7 Beta-catenin / CTNNB1',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Vascular and other primary bone sarcomas' },
        criteria: [
          { label: 'Bland sweeping myofibroblastic fascicles without osteoid', state: patState('Pleomorphic / spindle sarcoma without matrix', 'Low-grade fibro-osseous / parallel bone trabeculae') },
          { label: 'Nuclear Beta-catenin+ / CTNNB1 mutation', state: ihc.isPos('Beta-catenin') || fusion === 'CTNNB1 mutation detected' ? 1 : 0 },
          { label: 'MDM2 non-amplified (excludes low-grade central OS)', state: mdm2State(false) },
        ],
      },
      {
        entity: 'Sclerosing epithelioid fibrosarcoma',
        gradeLabel: 'High-grade behaviour \u00b7 Epithelioid cords in osteoid-like sclerotic collagen \u00b7 MUC4+',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Vascular and other primary bone sarcomas' },
        criteria: [
          { label: 'Epithelioid cords in dense hyalinised/osteoid-mimicking stroma', state: patState('Pleomorphic / spindle sarcoma without matrix', 'Malignant osteoid / bone-forming') },
          { label: 'Strong diffuse cytoplasmic MUC4+', state: markerState('MUC4', true) },
          { label: 'SATB2 patchy/negative (distinguishes collagen from true osteoid)', state: ihc.isNeg('SATB2') ? 1 : 0 },
        ],
      },
    ],

    round_cell: [
      {
        entity: 'Ewing sarcoma',
        gradeLabel: 'G3 high grade \u00b7 Diaphyseal/metaphyseal/pelvic \u00b7 Crisp membranous CD99+ \u00b7 FET::ETS',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Undifferentiated small round cell sarcomas (Ewing, CIC, BCOR, EWSR1::non-ETS)' },
        criteria: [
          { label: 'Uniform small round blue cell sheets', state: patState('Small round blue cell sheets') },
          { label: 'Crisp diffuse membranous CD99+ & nuclear FLI-1/ERG+', state: ihc.isDiffusePos('CD99') ? 1 : (ihc.isNeg('CD99') ? -1 : 0) },
          { label: 'EWSR1::FLI1 / ERG rearrangement', state: ewsr1State(true) },
          {
            label: 'Lacks CIC, BCOR or HEY1::NCOA2 fusion',
            state: ['CIC::DUX4 rearrangement detected', 'BCOR::CCNB3 or BCOR alteration detected', 'HEY1::NCOA2 fusion detected'].includes(fusion) ? -1 : 0,
          },
        ],
      },
      {
        entity: 'CIC-rearranged sarcoma',
        gradeLabel: 'G3 high grade \u00b7 Round/ovoid cells with nucleoli & necrosis \u00b7 Patchy CD99 \u00b7 CIC::DUX4',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Undifferentiated small round cell sarcomas (Ewing, CIC, BCOR, EWSR1::non-ETS)' },
        criteria: [
          { label: 'Small round cell sheets with focal pleomorphism', state: patState('Small round blue cell sheets') },
          { label: 'Patchy/focal CD99 (+/- BCOR)', state: ihc.isFocalPos('CD99') ? 1 : 0 },
          { label: 'CIC::DUX4 rearrangement (EWSR1 negative)', state: fusionState('CIC::DUX4 rearrangement detected') || (ewsr1State(false) === 1 ? 1 : 0) },
        ],
      },
      {
        entity: 'Sarcoma with BCOR genetic alterations',
        gradeLabel: 'G3 high grade \u00b7 Round & short spindle cells in myxoid matrix \u00b7 BCOR::CCNB3',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Undifferentiated small round cell sarcomas (Ewing, CIC, BCOR, EWSR1::non-ETS)' },
        criteria: [
          { label: 'Round / uniform spindle bone sarcoma', state: patState('Small round blue cell sheets', 'Pleomorphic / spindle sarcoma without matrix') },
          { label: 'Strong diffuse nuclear BCOR+ (+/- SATB2)', state: markerState('BCOR', true) },
          { label: 'BCOR::CCNB3 or BCOR alteration (EWSR1 negative)', state: fusion === 'BCOR::CCNB3 or BCOR alteration detected' ? 1 : (ewsr1State(true) === 1 ? -1 : 0) },
        ],
      },
      {
        entity: 'Round cell sarcoma with EWSR1::non-ETS fusions (specify)',
        gradeLabel: 'Metaphyseal/diaphyseal bone cyst-like or solid mass \u00b7 EWSR1/FUS::NFATC2',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Undifferentiated small round cell sarcomas (Ewing, CIC, BCOR, EWSR1::non-ETS)' },
        criteria: [
          { label: 'Cords/nests of round-to-epithelioid cells in myxohyaline stroma', state: patState('Small round blue cell sheets', 'Physaliphorous / epithelioid cords in myxoid stroma') },
          { label: 'CD99+ (~50%)', state: ihc.isPos('CD99') ? 1 : 0 },
          { label: 'EWSR1::NFATC2 or FUS::NFATC2 fusion', state: fusionState('EWSR1::NFATC2 or FUS::NFATC2 fusion detected') },
        ],
      },
    ],

    notochordal_epithelial_vascular: [
      {
        entity: 'Conventional chordoma',
        gradeLabel: 'Midline axial skeleton (sacrum/clivus/spine) \u00b7 Brachyury+ / CK+ / S100+ / INI1 intact',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Notochordal tumours (conventional, poorly differentiated and dedifferentiated chordoma)' },
        criteria: [
          { label: 'Axial midline site (spine, sacrum, skull base)', state: ctx.siteGroup === S.SITE.spine || /\b(?:sacr\w*|cliv\w*|spine|vertebra\w*|coccyx|skull)\b/i.test(ctx.where) ? 1 : 0 },
          { label: 'Physaliphorous cords in basophilic myxoid stroma', state: patState('Physaliphorous / epithelioid cords in myxoid stroma') },
          { label: 'Nuclear Brachyury+ & AE1/AE3+ (+/- S100+)', state: ihc.isNeg('Brachyury') ? -1 : (ihc.isPos('Brachyury') && (ihc.isPos('AE1/AE3') || ihc.isPos('MNF116')) ? 1 : (ihc.isPos('Brachyury') ? 1 : 0)) },
          { label: 'Retained nuclear INI1 (SMARCB1)', state: lossState('INI1', false) },
        ],
      },
      {
        entity: 'Poorly differentiated chordoma',
        gradeLabel: 'G3 high grade \u00b7 Paediatric/young adult clivus/cervical \u00b7 Brachyury+ & INI1 loss',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Notochordal tumours (conventional, poorly differentiated and dedifferentiated chordoma)' },
        criteria: [
          { label: 'Epithelioid / rhabdoid sheets lacking abundant myxoid matrix', state: patState('Physaliphorous / epithelioid cords in myxoid stroma', 'Small round blue cell sheets') },
          { label: 'Nuclear Brachyury+ & AE1/AE3+', state: markerState('Brachyury', true) },
          { label: 'Complete loss of nuclear INI1 (SMARCB1)', state: lossState('INI1', true) },
        ],
      },
      {
        entity: 'Dedifferentiated chordoma',
        gradeLabel: 'G3 high grade \u00b7 Conventional brachyury+ chordoma + high-grade spindle sarcoma',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Notochordal tumours (conventional, poorly differentiated and dedifferentiated chordoma)' },
        criteria: [
          { label: 'Axial midline site (sacrum / clivus / spine)', state: ctx.siteGroup === S.SITE.spine || ctx.isAxial ? 1 : 0 },
          { label: 'Biphasic physaliphorous chordoma & high-grade pleomorphic sarcoma', state: patState('Physaliphorous / epithelioid cords in myxoid stroma', 'Pleomorphic / spindle sarcoma without matrix') },
          { label: 'Brachyury+ in conventional component (often lost in dedifferentiated component)', state: ihc.isPos('Brachyury') ? 1 : 0 },
        ],
      },
      {
        entity: 'Adamantinoma of long bones',
        gradeLabel: 'Tibial/fibular diaphyseal cortex \u00b7 Conspicuous CK+ epithelial islands in osteofibrous stroma',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Adamantinoma of long bones' },
        criteria: [
          { label: 'Tibial or fibular diaphyseal / cortical site', state: ctx.isTibiaOrFibula || ctx.isDiaphyseal ? 1 : (ctx.isAxial ? -1 : 0) },
          { label: 'Basaloid/tubular/squamoid nests in osteofibrous stroma', state: patState('Basaloid / epithelial nests in osteofibrous stroma') },
          {
            label: 'AE1/AE3 & MNF116 pan-cytokeratin +',
            state: ihc.isPos('AE1/AE3') || ihc.isPos('MNF116')
              ? 1
              : (ihc.isNeg('AE1/AE3') && ihc.isNeg('MNF116') ? -1 : 0),
          },
          { label: 'ERG negative (excludes vascular mimic)', state: ihc.isPos('ERG') ? -1 : (ihc.isNeg('ERG') ? 1 : 0) },
        ],
      },
      {
        entity: 'Osteofibrous dysplasia-like adamantinoma',
        gradeLabel: 'Anterior tibial cortex \u00b7 Predominant storiform fibro-osseous tissue + sparse CK+ strands',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Adamantinoma of long bones' },
        criteria: [
          { label: 'Tibial/fibular cortical site (often young patients)', state: ctx.isTibiaOrFibula || ctx.isDiaphyseal ? 1 : (ctx.isAxial ? -1 : 0) },
          { label: 'Fibro-osseous predominant with subtle epithelial strands', state: patState('Basaloid / epithelial nests in osteofibrous stroma', 'Low-grade fibro-osseous / parallel bone trabeculae') },
          { label: 'Pan-cytokeratin (AE1/AE3 / MNF116) highlights scattered epithelial cells', state: ihc.isPos('AE1/AE3') || ihc.isPos('MNF116') ? 1 : (ihc.isNeg('AE1/AE3') ? -1 : 0) },
        ],
      },
      {
        entity: 'Dedifferentiated adamantinoma',
        gradeLabel: 'G3 high grade \u00b7 Classic CK+ adamantinoma progressing to high-grade sarcoma',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Adamantinoma of long bones' },
        criteria: [
          { label: 'Tibial/fibular diaphyseal site', state: ctx.isTibiaOrFibula || ctx.isDiaphyseal ? 1 : 0 },
          { label: 'Epithelial adamantinoma + high-grade sarcomatous component', state: patState('Basaloid / epithelial nests in osteofibrous stroma', 'Pleomorphic / spindle sarcoma without matrix') },
          { label: 'AE1/AE3 or MNF116+ & high grade (G3)', state: g === 'G1' ? -1 : (ihc.isPos('AE1/AE3') || ihc.isPos('MNF116') || g === 'G3' ? 1 : 0) },
        ],
      },
      {
        entity: 'Epithelioid haemangioma',
        gradeLabel: 'CAP Not staged \u00b7 Lobular well-formed vessels + eosinophils \u00b7 ERG+ \u00b7 FOS / FOSB',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Vascular and other primary bone sarcomas' },
        criteria: [
          { label: 'Lobular vasoformative architecture with tombstone endothelia', state: patState('Vascular / epithelioid vasoformative') },
          { label: 'ERG & CD31 endothelial positivity', state: ihc.isPos('ERG') || ihc.isPos('CD31') ? 1 : (ihc.isNeg('ERG') && ihc.isNeg('CD31') ? -1 : 0) },
          { label: 'FOS or FOSB rearrangement (lacks CAMTA1/TFE3)', state: ['WWTR1::CAMTA1 fusion detected', 'YAP1::TFE3 fusion detected'].includes(fusion) ? -1 : (fusion === 'FOS or FOSB rearrangement detected' ? 1 : 0) },
        ],
      },
      {
        entity: 'Pseudomyogenic haemangioendothelioma',
        gradeLabel: 'Multifocal bone/soft tissue in young adults \u00b7 AE1/AE3+ & ERG+ \u00b7 SERPINE1::FOSB',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Vascular and other primary bone sarcomas' },
        criteria: [
          { label: 'Plump rhabdomyoblast-like spindle/epithelioid sheets + neutrophils', state: patState('Vascular / epithelioid vasoformative', 'Pleomorphic / spindle sarcoma without matrix') },
          { label: 'Strong AE1/AE3+ & nuclear ERG+ (CD34 typically negative)', state: ihc.isPos('AE1/AE3') && ihc.isPos('ERG') ? 1 : (ihc.isNeg('ERG') && ihc.isNeg('AE1/AE3') ? -1 : 0) },
          { label: 'INI1 retained & SERPINE1::FOSB fusion', state: ihc.isLost('INI1') ? -1 : (fusion === 'SERPINE1::FOSB fusion detected' || ihc.isRetained('INI1') ? 1 : 0) },
        ],
      },
      {
        entity: 'Epithelioid haemangioendothelioma',
        gradeLabel: 'Myxohyaline cords & blister cells \u00b7 ERG+/CD31+ \u00b7 WWTR1::CAMTA1 or YAP1::TFE3',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Vascular and other primary bone sarcomas' },
        criteria: [
          { label: 'Epithelioid cords in chondromyxoid/hyaline matrix (mimics chondrosarcoma)', state: patState('Vascular / epithelioid vasoformative', 'Hyaline or myxoid chondroid matrix') },
          { label: 'ERG & CD31 endothelial positivity', state: ihc.isPos('ERG') || ihc.isPos('CD31') ? 1 : (ihc.isNeg('ERG') && ihc.isNeg('CD31') ? -1 : 0) },
          { label: 'WWTR1::CAMTA1 or YAP1::TFE3 fusion', state: fusionState('WWTR1::CAMTA1 fusion detected', 'YAP1::TFE3 fusion detected') },
        ],
      },
      {
        entity: 'Angiosarcoma',
        gradeLabel: 'G3 clinically high-grade \u00b7 Anastomosing channels / epithelioid sheets \u00b7 ERG+/CD31+',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Vascular and other primary bone sarcomas' },
        criteria: [
          { label: 'High-grade vasoformative or solid epithelioid endothelial sheets', state: patState('Vascular / epithelioid vasoformative') },
          { label: 'ERG & CD31 positive', state: ihc.isPos('ERG') || ihc.isPos('CD31') ? 1 : (ihc.isNeg('ERG') && ihc.isNeg('CD31') ? -1 : 0) },
          { label: 'Lacks CAMTA1/TFE3/FOSB fusions & high grade (G3)', state: ['WWTR1::CAMTA1 fusion detected', 'YAP1::TFE3 fusion detected', 'SERPINE1::FOSB fusion detected'].includes(fusion) || g === 'G1' ? -1 : (g === 'G3' ? 1 : 0) },
        ],
      },
      {
        entity: 'Leiomyosarcoma of bone',
        gradeLabel: 'Intersecting smooth-muscle fascicles \u00b7 SMA+ & Desmin+ \u00b7 Exclude uterine/visceral metastasis',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Vascular and other primary bone sarcomas' },
        criteria: [
          { label: 'Spindle fascicles without neoplastic osteoid or cartilage', state: patState('Pleomorphic / spindle sarcoma without matrix') },
          { label: 'SMA+ & Desmin+ myogenic co-expression', state: ihc.isPos('SMA') && ihc.isPos('Desmin') ? 1 : (ihc.isNeg('SMA') && ihc.isNeg('Desmin') ? -1 : 0) },
          { label: 'H3.3 G34W, IDH1/2 & Brachyury negative', state: ihc.isPos('H3.3 G34W') || ihc.isPos('Brachyury') || idhState(true) === 1 ? -1 : 0 },
        ],
      },
      {
        entity: 'Undifferentiated pleomorphic sarcoma',
        gradeLabel: 'G3 high grade \u00b7 Strict diagnosis of exclusion (osteoid, IDH1/2, H3.3 G34W & CK excluded)',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Vascular and other primary bone sarcomas' },
        criteria: [
          { label: 'Pleomorphic sarcoma lacking neoplastic osteoid or chondroid matrix', state: patState('Pleomorphic / spindle sarcoma without matrix') },
          {
            label: 'H3.3 G34W, Brachyury, ERG, MUC4 & Desmin negative',
            state: ['H3.3 G34W', 'Brachyury', 'ERG', 'MUC4', 'Desmin', 'CD1a'].some((m) => ihc.isDiffusePos(m))
              ? -1
              : (['H3.3 G34W', 'Brachyury', 'ERG', 'MUC4', 'Desmin', 'AE1/AE3', 'S100'].filter((m) => ihc.isNeg(m)).length >= 2 ? 1 : 0),
          },
          { label: 'IDH1/IDH2 wild-type (excludes dedifferentiated chondrosarcoma)', state: idhState(false) },
          {
            label: 'No defining translocation',
            state: fusion === 'No pathogenic fusion or mutation detected'
              ? 1
              : (fusion !== 'Not performed' && fusion !== 'Pending' ? -1 : 0),
          },
        ],
      },
    ],
  };

  const list = ALL[groupId] || ALL.osteogenic;
  return list.map((card) => ({
    ...card,
    isSelected: str(v.histType) === card.entity,
    chooseLabel: 'Choose entity',
    choosePatch: { histType: card.entity },
  }));
}

/**
 * Pure derivation of the 4 Funnel Gates, WHO 5e / AJCC 8th grading & staging,
 * Huvos neoadjuvant response, 5-Group Discriminator Matrix cards, and Queue Hold
 * recommendations for `bone_tumour`.
 */
export function deriveBoneTumour(values = {}) {
  const v = values || {};
  const ctx = siteContextInfo(v);
  const ihc = readBoneIhc(v);
  const effectivePattern = inferMatrixPattern(v);
  const suggestedEntity = str(v.histType) ? '' : suggestEntityFromFindings(v, effectivePattern, ihc, ctx);
  const activeEntity = str(v.histType) || suggestedEntity;
  const matchedMatrixGroup = matchBoneMatrixGroupId(v, effectivePattern);

  const st = staging({ values: v });
  const notStaged = S.isNotStaged(v) || S.NOT_STAGED_TYPES.has(activeEntity);
  const stageGrp = S.stageGroup(st.T, st.N, st.M, v);

  // ---------- Gate 1: Anatomic Site Group, Bone Compartment & Cortical Integrity ----------
  let extentOrSizeDone = false;
  if (ctx.siteGroup === S.SITE.spine) {
    extentOrSizeDone = Boolean(str(v.spineExtent) || v.noPrimary || notStaged);
  } else if (ctx.siteGroup === S.SITE.pelvis) {
    extentOrSizeDone = Boolean(str(v.pelvisExtent) || v.noPrimary || notStaged);
  } else if (ctx.siteGroup === S.SITE.appendicular) {
    extentOrSizeDone = Boolean(ctx.mm !== null || v.discontinuous || v.noPrimary || str(v.sizeReason) || notStaged);
  }
  const gate1Settled = Boolean(ctx.siteGroup && ctx.siteGroup !== S.SITE.notSpecified) && extentOrSizeDone;

  let compartmentHint = '';
  if (ctx.isEpiphyseal) {
    compartmentHint = 'Epiphyseal compartment favours giant cell tumour of bone (skeletally mature), clear cell chondrosarcoma or chondroblastoma.';
  } else if (ctx.isSurface) {
    compartmentHint = 'Juxtacortical/surface location favours parosteal osteosarcoma (MDM2+), periosteal osteosarcoma, high-grade surface OS or periosteal chondrosarcoma.';
  } else if (ctx.isDiaphyseal) {
    compartmentHint = ctx.isTibiaOrFibula
      ? 'Tibial/fibular diaphyseal location: always consider adamantinoma / OFD-like adamantinoma (pan-CK+) alongside Ewing sarcoma.'
      : 'Diaphyseal compartment classically favours Ewing / round cell sarcoma, adamantinoma (tibia/fibula) or lymphoma/myeloma.';
  } else if (ctx.isMetaphyseal) {
    compartmentHint = 'Metaphyseal compartment is the classic epicentre for conventional osteosarcoma and central chondrosarcoma.';
  } else {
    compartmentHint = 'Tick the radiographic bone compartment (Epiphysis, Metaphysis, Diaphysis or Surface) to sharpen clinicoradiologic triage.';
  }

  const gate1Bits = [
    ctx.siteGroup ? `${ctx.siteGroup}${ctx.site ? ` (${ctx.site})` : ''}` : 'AJCC site group not selected',
    ctx.age !== null ? `Age ${ctx.age} y` : '',
    ctx.radiologyPattern ? `Imaging: ${ctx.radiologyPattern}` : '',
    ctx.locs.length ? `Compartment: ${ctx.locs.join(', ')}` : 'Compartment not ticked',
    ctx.mm !== null ? `Size ${ctx.mm} mm${v.discontinuous ? ' + skip lesion (pT3)' : ''} (${st.T})` : (st.T !== 'TX' ? st.T : 'Size/extent pending'),
    ctx.cortexStatus ? ctx.cortexStatus : '',
  ].filter(Boolean);

  const gate1 = {
    id: 'anatomic_radiologic',
    title: 'Gate 1 \u00b7 Anatomic Site, Bone Compartment & Cortical Integrity',
    state: gate1Settled ? 'settled' : 'next',
    summary: `${gate1Bits.join(' \u00b7 ')}. ${compartmentHint}`,
    rule: 'AJCC 8th Ch 38 uses 3 site tables: Appendicular/trunk/skull (pT1 <=80 mm, pT2 >80 mm, pT3 skip metastases in primary bone; Stage IA\u2013IVB), Pelvis (4 pelvic segments +/- extraosseous extension & 80 mm a/b), and Spine (5 vertebral segments / pT4a spinal canal / pT4b great vessels). Host lamellar bone entrapment separates ACT/chondrosarcoma from enchondroma and low-grade central OS from fibrous dysplasia.',
    quickField: 'siteGroup',
    jumpField: 'siteGroup',
    quickPills: [
      makeLocationPill(v, 'Epiphysis or apophysis', 'Epiphysis', 'Toggle Epiphysis or apophysis (giant cell tumour of bone / clear cell chondrosarcoma)'),
      makeLocationPill(v, 'Metaphysis', 'Metaphysis', 'Toggle Metaphysis (conventional osteosarcoma / central chondrosarcoma)'),
      makeLocationPill(v, 'Diaphysis', 'Diaphysis', 'Toggle Diaphysis (Ewing sarcoma / tibial adamantinoma)'),
      makeLocationPill(v, 'Surface', 'Surface', 'Toggle Surface / juxtacortical (parosteal / periosteal osteosarcoma or chondrosarcoma)'),
    ],
    atlasTarget: gate1AtlasTarget(v, ctx, effectivePattern),
    source: SRC.cap,
  };

  // ---------- Gate 2: Dominant Matrix & Cytomorphology Gate ----------
  const gate2Settled = Boolean(str(v.matrixPattern) || str(v.histType));
  let radMatrixHint = '';
  if (!gate2Settled && ctx.radiologyPattern) {
    if (ctx.radiologyPattern === 'Rings-and-arcs chondroid matrix') radMatrixHint = ' Imaging rings-and-arcs favours hyaline/myxoid chondroid matrix.';
    else if (ctx.radiologyPattern === 'Mineralised osteoid / cloud-like matrix') radMatrixHint = ' Cloud-like mineralisation favours malignant osteoid / bone-forming neoplasm.';
    else if (ctx.radiologyPattern === 'Ground-glass / fibro-osseous') radMatrixHint = ' Ground-glass matrix: compare low-grade central osteosarcoma (MDM2+) vs fibrous dysplasia (GNAS).';
    else if (ctx.radiologyPattern === 'Expansile / fluid-fluid levels') radMatrixHint = ' Fluid-fluid levels: distinguish primary ABC (USP6), GCTB (H3.3 G34W+) and telangiectatic osteosarcoma.';
  }

  const gate2 = {
    id: 'matrix_pattern',
    title: 'Gate 2 \u00b7 Dominant Matrix & Cytomorphology Gate',
    state: gate2Settled ? 'settled' : 'next',
    summary: str(v.matrixPattern)
      ? `Working matrix pattern: ${v.matrixPattern}${v.histType ? ` \u00b7 Active type: ${v.histType}` : (suggestedEntity ? ` \u00b7 Favours: ${suggestedEntity}` : '')}.`
      : (v.histType
        ? `Inferred from ${v.histType}: ${effectivePattern || 'Unclassified bone pattern'}.`
        : `Select the dominant H&E matrix and cytomorphological pattern to tailor QMH surrogate IHC, FISH/molecular pills and Matrix cards.${radMatrixHint}`),
    rule: 'WHO 5e bone morphological entry points: Malignant lacy osteoid vs Low-grade parallel fibro-osseous trabeculae vs Hyaline/myxoid cartilage vs Osteoclast-rich giant cell proliferation vs Small round blue cells vs Physaliphorous myxoid cords vs Epithelial nests in osteofibrous stroma vs Vasoformative vs Matrix-free spindle/pleomorphic sarcoma.',
    quickField: 'matrixPattern',
    jumpField: 'matrixPattern',
    atlasTarget: patternAtlasTarget(effectivePattern, v.histType),
    source: SRC.who5,
  };

  // ---------- Gate 3: QMH Surrogate IHC & Molecular / FISH Gate ----------
  const g3 = buildGate3Config(v, effectivePattern, ihc);
  const gate3 = {
    id: 'ihc_molecular',
    title: 'Gate 3 \u00b7 QMH Surrogate IHC & Molecular / FISH Gate',
    state: g3.settled ? 'settled' : 'next',
    summary: g3.summary,
    rule: g3.rule,
    quickPills: g3.quickPills,
    jumpField: g3.jumpField,
    atlasTarget: patternAtlasTarget(effectivePattern, v.histType),
    source: SRC.who5,
  };

  // ---------- Gate 4: WHO 5e Grade, Neoadjuvant Huvos Response & AJCC 8th Staging ----------
  const gCode = S.gradeCode(v);
  const pre = arr(v.preresection);
  const hadTherapy = pre.some((x) => [
    'Chemotherapy performed',
    'Radiation therapy performed',
    'Therapy performed, type not specified',
  ].includes(x));
  const viableNum = num(v.viablePct);
  const necrosisPctTreated = (v.treatmentEffect === 'Present' && viableNum !== null)
    ? Math.max(0, 100 - viableNum)
    : null;

  // WHO 5e Appendicular ACT vs Axial Grade 1 Chondrosarcoma terminology check:
  let actTerminologyAlert = '';
  let actTerminologyPill = null;
  if (activeEntity === 'Atypical cartilaginous tumour' && ctx.isAxial) {
    actTerminologyAlert = ' \u26a0 WHO 5e terminology check: Atypical cartilaginous tumour (ACT) applies ONLY to appendicular tubular bones; in axial sites (pelvis, spine, ribs, sternum, scapula, skull), designate Grade 1 tumours as Chondrosarcoma (G1)!';
    actTerminologyPill = {
      id: 'who5_axial_cs_g1',
      label: 'Switch to Axial Chondrosarcoma (G1)',
      title: 'WHO 5e designates axial Grade 1 hyaline cartilaginous tumours as Chondrosarcoma, grade 1',
      active: false,
      patch: { histType: 'Chondrosarcoma', histGrade: 'G1: Well differentiated, low grade' },
      getPatch: () => ({ histType: 'Chondrosarcoma', histGrade: 'G1: Well differentiated, low grade' }),
      toast: 'Set axial Grade 1 Chondrosarcoma',
    };
  } else if (activeEntity === 'Chondrosarcoma' && gCode === 'G1' && ctx.isAppendicularTubular && !ctx.isAxial) {
    actTerminologyAlert = ' WHO 5e terminology note: Grade 1 central hyaline cartilage tumours of appendicular tubular bones are termed Atypical cartilaginous tumour (ACT) in WHO 5e.';
    actTerminologyPill = {
      id: 'who5_appendicular_act',
      label: 'Use WHO 5e Appendicular ACT',
      title: 'WHO 5e designates appendicular Grade 1 central hyaline cartilage tumours as Atypical cartilaginous tumour',
      active: false,
      patch: { histType: 'Atypical cartilaginous tumour', histGrade: 'G1: Well differentiated, low grade' },
      getPatch: () => ({ histType: 'Atypical cartilaginous tumour', histGrade: 'G1: Well differentiated, low grade' }),
      toast: 'Set Atypical cartilaginous tumour (G1)',
    };
  }

  let gradeSummary = '';
  let gradeBadge = '';
  if (notStaged) {
    gradeSummary = `${activeEntity || 'Selected neoplasm'}: CAP Bone 4.2.0.0 non-staged locally aggressive / benign entity (AJCC pTNM not applicable)`;
    gradeBadge = 'CAP Not staged';
  } else if (gCode) {
    const defTag = HIGH_GRADE_BY_DEF.has(activeEntity)
      ? ' (high grade by definition)'
      : (LOW_GRADE_BY_DEF.has(activeEntity) ? ' (low grade by definition)' : '');
    gradeSummary = `Grade ${gCode}${defTag}`;
    gradeBadge = gCode;
  } else if (v.histGrade === 'Not applicable') {
    gradeSummary = 'Grade: Not applicable';
    gradeBadge = 'Grade N/A';
  } else if (HIGH_GRADE_BY_DEF.has(activeEntity)) {
    gradeSummary = `${activeEntity} is high grade by definition (select G3)`;
    gradeBadge = 'High grade (def)';
  } else if (LOW_GRADE_BY_DEF.has(activeEntity)) {
    gradeSummary = `${activeEntity} is low grade by definition (select G1)`;
    gradeBadge = 'Low grade (def)';
  } else {
    gradeSummary = 'Histologic grade pending (G1 low vs G2/G3 high grade)';
  }

  let responseSummary = '';
  if (v.treatmentEffect === 'Present') {
    if (necrosisPctTreated !== null) {
      const huvosBand = necrosisPctTreated >= 90 ? 'good response (>=90% necrosis / <=10% viable)' : 'poor response (<90% necrosis / >10% viable)';
      responseSummary = `Neoadjuvant response: ${necrosisPctTreated}% necrosis / ${viableNum}% viable (${huvosBand})`;
    } else {
      responseSummary = 'Treatment effect present (record % viable tumour across mapped slab)';
    }
  } else if (hadTherapy) {
    responseSummary = 'Preresection therapy recorded (confirm treatment effect & % viable tumour)';
  }

  let tnmSummary = '';
  if (notStaged) {
    tnmSummary = 'AJCC pTNM omitted';
  } else if (ctx.siteGroup === S.SITE.pelvis || ctx.siteGroup === S.SITE.spine) {
    tnmSummary = `${st.tnm} (no AJCC 8th prognostic stage group defined for ${ctx.siteGroup.toLowerCase()})`;
  } else {
    tnmSummary = `${st.tnm}${stageGrp ? ` \u00b7 AJCC 8th Stage ${stageGrp} (Checks ref)` : ''}`;
  }

  const gradeDone = notStaged || Boolean(str(v.histGrade));
  const tnmDone = notStaged || st.T !== 'TX';
  const treatmentDone = v.treatmentEffect !== 'Present' || viableNum !== null;
  const gate4Settled = gradeDone && tnmDone && treatmentDone;

  const goodRespActive = v.treatmentEffect === 'Present' && viableNum !== null && viableNum <= 10;
  const poorRespActive = v.treatmentEffect === 'Present' && viableNum !== null && viableNum > 10;

  const gate4Pills = [
    ...(actTerminologyPill ? [actTerminologyPill] : []),
    {
      id: 'huvos_good_resp',
      label: 'Good response (<=10% viable / >=90% necrosis)',
      title: 'Record post-chemotherapy treatment effect with 5% viable tumour (95% necrosis; Huvos good response)',
      active: goodRespActive,
      patch: goodRespActive
        ? { treatmentEffect: 'No known presurgical therapy', viablePct: '', preresection: ['No known preresection therapy'] }
        : { preresection: ['Chemotherapy performed'], treatmentEffect: 'Present', viablePct: '5' },
      getPatch: (curV) => {
        const vp = num(curV?.viablePct);
        return (curV?.treatmentEffect === 'Present' && vp !== null && vp <= 10)
          ? { treatmentEffect: 'No known presurgical therapy', viablePct: '', preresection: ['No known preresection therapy'] }
          : { preresection: ['Chemotherapy performed'], treatmentEffect: 'Present', viablePct: '5' };
      },
      toast: goodRespActive ? 'Cleared treatment response' : 'Good response: 5% viable (95% necrosis)',
    },
    {
      id: 'huvos_poor_resp',
      label: 'Poor response (>10% viable / <90% necrosis)',
      title: 'Record post-chemotherapy treatment effect with 40% viable tumour (60% necrosis; Huvos poor response)',
      active: poorRespActive,
      patch: poorRespActive
        ? { treatmentEffect: 'No known presurgical therapy', viablePct: '', preresection: ['No known preresection therapy'] }
        : { preresection: ['Chemotherapy performed'], treatmentEffect: 'Present', viablePct: '40' },
      getPatch: (curV) => {
        const vp = num(curV?.viablePct);
        return (curV?.treatmentEffect === 'Present' && vp !== null && vp > 10)
          ? { treatmentEffect: 'No known presurgical therapy', viablePct: '', preresection: ['No known preresection therapy'] }
          : { preresection: ['Chemotherapy performed'], treatmentEffect: 'Present', viablePct: '40' };
      },
      toast: poorRespActive ? 'Cleared treatment response' : 'Poor response: 40% viable (60% necrosis)',
    },
  ];

  const showTreatmentAtlas = hadTherapy || v.treatmentEffect === 'Present' || /osteosarcoma|Ewing/i.test(activeEntity);
  const gate4Atlas = showTreatmentAtlas
    ? {
      fieldId: 'treatmentEffect',
      groupHeading: poorRespActive
        ? 'Poor histological response (< 90% necrosis / > 10% viable tumour)'
        : 'Good histological response (>= 90% necrosis / <= 10% viable tumour)',
    }
    : {
      fieldId: 'histGrade',
      groupHeading: gCode === 'G1'
        ? 'G1: Well differentiated, low grade'
        : (gCode === 'G2' ? 'G2: Moderately differentiated, high grade (for AJCC staging)' : 'G3: Poorly differentiated, high grade'),
    };

  const gate4 = {
    id: 'grade_treatment_staging',
    title: 'Gate 4 \u00b7 WHO 5e Grade, Neoadjuvant Response & AJCC 8th Staging',
    state: gate4Settled ? 'settled' : 'next',
    summary: `${[gradeSummary, responseSummary, tnmSummary].filter(Boolean).join(' \u2014 ')}.${actTerminologyAlert}`,
    rule: 'AJCC 8th groups G1 as low grade (Stage IA/IB) and G2\u2013G3 as high grade (Stage IIA/IIB/III; IVA = M1a lung; IVB = any N1 or M1b non-lung; appendicular/trunk/skull only — Checks ref, never printed). WHO 5e names Grade 1 central hyaline cartilage tumours ACT in appendicular tubular bones and Grade 1 chondrosarcoma in axial bones. Post-neoadjuvant osteosarcoma >=90% necrosis (<=10% viable; Huvos III\u2013IV) defines good response.',
    quickField: 'histGrade',
    alwaysShowQuickField: !gradeDone,
    jumpField: (v.treatmentEffect === 'Present' && viableNum === null) ? 'viablePct' : 'histGrade',
    quickPills: gate4Pills,
    atlasTarget: gate4Atlas,
    source: SRC.qmh,
  };

  const funnelSteps = [gate1, gate2, gate3, gate4];

  // ---------- Recommendations & Footer Summary ----------
  const { recommendedIhc, recommendedMol, extraReasons } = computeRecommendations(v, effectivePattern, ihc, ctx);
  const nextBits = [];
  if (recommendedIhc.length) nextBits.push(`QMH IHC: ${recommendedIhc.slice(0, 6).join(', ')}${recommendedIhc.length > 6 ? '\u2026' : ''}`);
  if (recommendedMol.length) nextBits.push(`Molecular: ${recommendedMol.join(', ')}`);
  if (extraReasons.includes('Decal') && (recommendedIhc.length || recommendedMol.length || !str(v.histType))) {
    nextBits.push('Slab decalcification');
  }
  if (!nextBits.length) {
    if (!str(v.histType)) nextBits.push('Choose WHO 5e histologic type in Matrix or form');
    else if (!gradeDone) nextBits.push('Record WHO 5e / AJCC 8th histologic grade');
    else if (!tnmDone) nextBits.push('Record tumour size / vertebral or pelvic extent for AJCC 8th pT');
    else if (!treatmentDone) nextBits.push('Record mapped % viable tumour');
  }
  const nextTest = nextBits.join(' \u00b7 ');

  const headlineParts = [];
  if (str(v.histType)) headlineParts.push(str(v.histType));
  else if (suggestedEntity) headlineParts.push(`Favours ${suggestedEntity}`);
  else if (effectivePattern) headlineParts.push(effectivePattern);

  if (gradeBadge) headlineParts.push(gradeBadge);
  if (necrosisPctTreated !== null) headlineParts.push(`${necrosisPctTreated}% necrosis`);
  if (!notStaged && st.T !== 'TX') {
    headlineParts.push(stageGrp ? `${st.tnm} (Stage ${stageGrp} ref)` : st.tnm);
  }

  const derivationBasis = notStaged
    ? `WHO 5e lineage settled \u00b7 CAP Bone 4.2.0.0 Not staged`
    : `All WHO 5e matrix, surrogate IHC/molecular & AJCC 8th (${st.tnm}) gates settled`;

  return {
    effectivePattern,
    explicitEntity: str(v.histType),
    suggestedEntity,
    effectiveEntity: activeEntity,
    matchedMatrixGroup,
    ihc,
    siteContext: ctx,
    tnm: st,
    stageGroup: stageGrp,
    stagingExempt: notStaged,
    gradeBadge,
    necrosisPctTreated,
    actTerminologyAlert: actTerminologyAlert.trim(),
    funnelSteps,
    discriminatorCards: buildBoneMatrixCards(matchedMatrixGroup, v, ihc, ctx),
    recommendedIhc,
    recommendedSpecial: [],
    recommendedMol,
    extraReasons,
    headline: headlineParts.length ? headlineParts.join(' \u00b7 ') : 'Awaiting compartment, matrix pattern & lineage gates',
    nextTest,
    derivationBasis,
  };
}

/**
 * Build the normalised `view` model consumed by `src/algodrawer.js` (`renderAlgoDrawer`).
 */
export function buildBoneAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveBoneTumour(v);

  const contextPills = [];
  if (d.siteContext.siteGroup && d.siteContext.siteGroup !== S.SITE.notSpecified) {
    const shortSite = d.siteContext.siteGroup === S.SITE.appendicular ? 'Appendicular / Trunk / Skull' : d.siteContext.siteGroup;
    contextPills.push(shortSite);
  }
  if (d.siteContext.mm !== null) contextPills.push(`${d.siteContext.mm} mm`);
  if (d.gradeBadge) contextPills.push(d.gradeBadge);
  if (d.tnm?.T && d.tnm.T !== 'TX' && !d.stagingExempt) contextPills.push(d.tnm.tnm);

  const groupIds = BONE_MATRIX_GROUPS.map((g) => g.id);
  const requestedGroup = drawerState.matrixGroup || drawerState.matrixFamily || '';
  const activeMatrixGroup = groupIds.includes(requestedGroup) ? requestedGroup : d.matchedMatrixGroup;

  const matrixCards = activeMatrixGroup === d.matchedMatrixGroup
    ? d.discriminatorCards
    : buildBoneMatrixCards(activeMatrixGroup, v, d.ihc, d.siteContext);

  const hasOverride = Boolean(str(v.tnmOverride));

  const patchOnHold = {};
  if (d.recommendedMol.includes('EWSR1 FISH') && (!v.ewsr1 || v.ewsr1 === 'Not performed')) {
    patchOnHold.ewsr1 = 'Pending';
  }
  if (d.recommendedMol.includes('MDM2 FISH') && (!v.mdm2 || v.mdm2 === 'Not performed')) {
    patchOnHold.mdm2 = 'Pending';
  }
  if (d.recommendedMol.includes('IDH1/IDH2 sequencing') && (!v.idh || v.idh === 'Not performed')) {
    patchOnHold.idh = 'Pending';
  }
  if (d.recommendedMol.includes('Fusion NGS') && (!v.fusionBone || v.fusionBone === 'Not performed')) {
    patchOnHold.fusionBone = 'Pending';
  }

  const stripPills = [];
  if (d.gradeBadge) stripPills.push({ text: d.gradeBadge, cls: 'cns-grade-pill' });
  if (d.tnm?.T && d.tnm.T !== 'TX' && !d.stagingExempt) {
    stripPills.push({ text: d.tnm.tnm, cls: 'cns-comp-pill' });
  }

  return {
    rawDerivation: d,
    badge: 'WHO 5e / AJCC 8th Bone',
    title: d.explicitEntity || d.effectivePattern || 'Primary bone tumour diagnostic funnel',
    contextPills,
    stripAriaLabel: 'WHO 5e primary bone tumour algorithmic summary',
    stripTitle: d.explicitEntity || d.suggestedEntity || d.effectivePattern || 'Bone tumour (select matrix pattern)',
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: BONE_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.title,
      matched: grp.id === d.matchedMatrixGroup,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'WHO 5e / AJCC 8th Bone Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride,
      overrideBadge: 'pTNM override',
      clearLabel: 'Auto-derive',
      clearTitle: 'Clear manual pTNM override',
      clearPatch: {
        tnmOverride: '',
        tnmOverrideReason: '',
      },
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: `Put part on Hold and queue recommended QMH IHC (${d.recommendedIhc.join(', ') || 'none'}) & molecular studies (${d.recommendedMol.join(', ') || 'none'})`,
        recommendedIhc: d.recommendedIhc,
        recommendedSpecial: [],
        recommendedMol: d.recommendedMol,
        extraReasons: d.extraReasons,
        patchOnHold,
      },
    },
  };
}

/**
 * Render the Layout-B Slide-over Algorithm Drawer for `bone_tumour`.
 */
export function renderBoneAlgoDrawer(container, ctx = {}) {
  const view = ctx.view || buildBoneAlgoView(ctx.part?.values || {}, ctx.drawerState || {});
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
