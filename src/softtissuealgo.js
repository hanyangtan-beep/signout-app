/**
 * Pure, zero-DOM WHO 5e / FNCLCC / Translocation Diagnostic Algorithm & Workstation Engine
 * for Soft Tissue Sarcoma Resections (`schemas/soft_tissue_sarcoma.json`).
 *
 * Powers the docked Layout-B Slide-over Algorithm Drawer (`src/algodrawer.js`):
 *   - Gate 1: Site Group, Depth & Size Context (AJCC 8th pT + CAP Note D ALT vs WDLPS naming)
 *   - Gate 2: Dominant Cytomorphological Pattern (8 morphologic entry points + embedded Atlas links)
 *   - Gate 3: QMH Lineage Surrogate IHC & Translocation Gate (atomic QMH stain/FISH/fusion quickPills)
 *   - Gate 4: Live FNCLCC Grading / Modified Demicco SFT Risk (0–7) & AJCC 8th Staging Gate
 *   - 5-Group Live Discriminator Matrix (>=24 WHO 5e soft-tissue entities with +1/-1/0 criteria)
 *   - Sticky Footer & `◷ Queue Hold` (queues unrecorded QMH IHC & MDM2/DDIT3 FISH / Fusion NGS)
 *
 * Strictly panel-safe: textbook cut-offs, citations, and exclusion rules stay inside this engine
 * and never print into the released diagnostic report.
 */

import * as S from './staging/softtissue.js';
import {
  ALT,
  WDLPS,
  DDLPS,
  MLPS,
  PLPS,
  UPS,
  LMS,
  MFS,
  SYNOVIAL,
  NOT_STAGED,
  ST_MARKERS,
  ST_LOSS_MARKERS,
  stResultField,
  demiccoRisk,
  staging,
} from '../generators/soft_tissue_sarcoma.js';
import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export { resolveAtlasTarget };

export const MORPH_PATTERNS = Object.freeze([
  'Adipocytic / lipomatous',
  'Spindle cell — fascicular / herringbone',
  'Spindle cell — storiform / haemangiopericytic',
  'Myxoid',
  'Epithelioid / rhabdoid',
  'Small round blue cell',
  'Pleomorphic',
  'Vascular / vasoformative',
]);

export const SOFTTISSUE_MATRIX_GROUPS = Object.freeze([
  {
    id: 'adipocytic',
    label: 'Adipocytic tumours',
    shortLabel: 'Adipocytic',
    title: 'WHO 5e adipocytic tumours (ALT, WDLPS, DDLPS, myxoid LPS & pleomorphic LPS)',
  },
  {
    id: 'spindle_fibro',
    label: 'Fibroblastic, myofibroblastic & SFT',
    shortLabel: 'Fibroblastic & SFT',
    title: 'Solitary fibrous tumour, LGFMS, SEF, DFSP, desmoid, IMT & myxofibrosarcoma',
  },
  {
    id: 'muscle_nerve_synovial',
    label: 'Muscle, nerve sheath & synovial',
    shortLabel: 'Muscle, Nerve & Synovial',
    title: 'Leiomyosarcoma, synovial sarcoma, MPNST & spindle cell rhabdomyosarcoma',
  },
  {
    id: 'epithelioid_vascular',
    label: 'Epithelioid & vascular sarcomas',
    shortLabel: 'Epithelioid & Vascular',
    title: 'Angiosarcoma, EHE, Kaposi sarcoma, epithelioid sarcoma, ASPS & clear cell sarcoma',
  },
  {
    id: 'round_pleomorphic',
    label: 'Round cell & pleomorphic sarcomas',
    shortLabel: 'Round Cell & Pleomorphic',
    title: 'Alveolar/embryonal RMS, Ewing sarcoma, DSRCT, CIC, BCOR, rhabdoid & UPS',
  },
]);

export const SRC = Object.freeze({
  cap: {
    label: 'CAP Soft Tissue 4.2.0.0',
    url: 'https://www.cap.org/wp-content/uploads/protocols/Soft.Tissue_4.2.0.0.REL_CAPCP.docx?download=true',
  },
  who5: {
    label: 'WHO 5e Sarcoma Update',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9216237/',
  },
  who6: {
    label: 'WHO 6e (2026) Preview',
    url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13742349/',
  },
  qmh: {
    label: 'QMH MS-Soft tissue sarcoma',
    url: 'https://awiloqmh.github.io/CancerReportingTemplate/MS-Soft%20tissue%20sarcoma.html',
  },
});

const ST_MARKER_ORDER = ST_MARKERS.map(([m]) => m);
const WD_SITE_RE = /\b(?:retroperiton\w*|groin|inguinal|mediastin\w*|paratesticular|spermatic cord)\b/i;
const EHE_RE = /^Epithelioid haemangioendothelioma/;
const RMS_HN = ['Embryonal rhabdomyosarcoma', 'Alveolar rhabdomyosarcoma'];

const str = (x) => String(x ?? '').trim();
const arr = (x) => (Array.isArray(x) ? x.filter(Boolean) : (x ? [x] : []));
const num = (x) => {
  const s = str(x);
  if (!s) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

export function softTissueAlgoSupported(schemaOrId) {
  const id = typeof schemaOrId === 'string' ? schemaOrId : schemaOrId?.id;
  return id === 'soft_tissue_sarcoma';
}

/**
 * Build an atomic form patch updating `stPanel` and corresponding `r_st_<Key>` fields.
 * `updates` may be `{ Marker: 'Positive' | 'Negative' | 'Loss of nuclear expression' | null }`
 * (passing `null`, `false` or `''` unticks that marker from `stPanel`) or an array of marker names.
 */
export function setStMarkersPatch(values = {}, updates = {}, extraPatch = {}) {
  const curSet = new Set(arr(values.stPanel).filter((m) => ST_MARKER_ORDER.includes(m)));
  const patch = { ...extraPatch };

  const entries = Array.isArray(updates)
    ? updates.map((m) => [m, ST_LOSS_MARKERS.includes(m) ? 'Loss of nuclear expression' : 'Positive'])
    : Object.entries(updates || {});

  for (const [marker, result] of entries) {
    const fid = stResultField(marker);
    if (!fid || !ST_MARKER_ORDER.includes(marker)) continue;
    if (result === null || result === false || result === '') {
      curSet.delete(marker);
    } else {
      curSet.add(marker);
      patch[fid] = result;
    }
  }

  patch.stPanel = ST_MARKER_ORDER.filter((m) => curSet.has(m));
  return patch;
}

/** Infer working cytomorphological pattern from `morphPattern` or legacy `histType`. */
export function inferMorphPattern(v = {}) {
  const explicit = str(v.morphPattern);
  if (MORPH_PATTERNS.includes(explicit)) return explicit;
  const t = str(v.histType);
  if (!t) return '';
  if ([ALT, WDLPS, DDLPS, 'Atypical spindle cell / pleomorphic lipomatous tumour'].includes(t)) {
    return 'Adipocytic / lipomatous';
  }
  if ([MLPS, MFS, 'Low-grade fibromyxoid sarcoma', 'Extraskeletal myxoid chondrosarcoma', 'Ossifying fibromyxoid tumour', 'Myxoinflammatory fibroblastic sarcoma'].includes(t)) {
    return 'Myxoid';
  }
  if (['Solitary fibrous tumour', 'Dermatofibrosarcoma protuberans', 'Fibrosarcomatous dermatofibrosarcoma protuberans', 'Giant cell fibroblastoma', 'Superficial CD34-positive fibroblastic tumour'].includes(t)) {
    return 'Spindle cell — storiform / haemangiopericytic';
  }
  if ([LMS, SYNOVIAL, 'Malignant peripheral nerve sheath tumour, NOS', 'Malignant Triton tumour', 'Desmoid-type fibromatosis', 'Inflammatory myofibroblastic tumour', 'Adult fibrosarcoma', 'Spindle cell / sclerosing rhabdomyosarcoma, NOS', 'Spindle cell / sclerosing rhabdomyosarcoma with MYOD1 mutation', 'NTRK 1/2/3 fusion tumour', 'ALK fusion tumour, NOS'].includes(t)) {
    return 'Spindle cell — fascicular / herringbone';
  }
  if (['Angiosarcoma, NOS', 'Radiation-associated angiosarcoma', 'Lymphoedema-associated angiosarcoma', 'Epithelioid angiosarcoma', 'Epithelioid haemangioendothelioma, NOS', 'Epithelioid haemangioendothelioma with WWTR1::CAMTA1 fusion', 'Epithelioid haemangioendothelioma with YAP1::TFE3 fusion', 'Kaposi sarcoma', 'Kaposiform haemangioendothelioma', 'Pseudomyogenic haemangioendothelioma'].includes(t)) {
    return 'Vascular / vasoformative';
  }
  if (['Epithelioid sarcoma, distal (classic) type', 'Epithelioid sarcoma, proximal (large cell) type', 'Alveolar soft part sarcoma', 'Clear cell sarcoma of soft tissue', 'Sclerosing epithelioid fibrosarcoma', 'Extrarenal rhabdoid tumour', 'Epithelioid malignant peripheral nerve sheath tumour', 'PEComa, NOS', 'PEComa, TSC2 mutated', 'PEComa, TFE3 rearranged'].includes(t)) {
    return 'Epithelioid / rhabdoid';
  }
  if (['Extraskeletal Ewing sarcoma', 'Desmoplastic small round cell tumour', 'Alveolar rhabdomyosarcoma', 'Embryonal rhabdomyosarcoma', 'CIC-rearranged sarcoma', 'Sarcoma with BCOR genetic alterations', 'Round cell sarcoma with EWSR1::non-ETS fusions', 'Mesenchymal chondrosarcoma'].includes(t)) {
    return 'Small round blue cell';
  }
  if ([UPS, PLPS, 'Epithelioid pleomorphic liposarcoma', 'Myxoid pleomorphic liposarcoma', 'Pleomorphic rhabdomyosarcoma', 'Undifferentiated sarcoma, NOS', 'Extraskeletal osteosarcoma', 'Intimal sarcoma'].includes(t)) {
    return 'Pleomorphic';
  }
  return '';
}

/** Map pattern or entity to one of the 5 Discriminator Matrix group IDs. */
export function matchMatrixGroupId(v = {}, effectivePattern = '') {
  const t = str(v.histType);
  if ([ALT, WDLPS, DDLPS, MLPS, PLPS, 'Atypical spindle cell / pleomorphic lipomatous tumour', 'Epithelioid pleomorphic liposarcoma', 'Myxoid pleomorphic liposarcoma'].includes(t)) {
    return 'adipocytic';
  }
  if (['Solitary fibrous tumour', 'Low-grade fibromyxoid sarcoma', 'Sclerosing epithelioid fibrosarcoma', 'Dermatofibrosarcoma protuberans', 'Fibrosarcomatous dermatofibrosarcoma protuberans', 'Desmoid-type fibromatosis', 'Inflammatory myofibroblastic tumour', MFS, 'Adult fibrosarcoma', 'NTRK 1/2/3 fusion tumour'].includes(t)) {
    return 'spindle_fibro';
  }
  if ([LMS, SYNOVIAL, 'Malignant peripheral nerve sheath tumour, NOS', 'Malignant Triton tumour', 'Spindle cell / sclerosing rhabdomyosarcoma, NOS', 'Spindle cell / sclerosing rhabdomyosarcoma with MYOD1 mutation'].includes(t)) {
    return 'muscle_nerve_synovial';
  }
  if (['Angiosarcoma, NOS', 'Epithelioid angiosarcoma', 'Radiation-associated angiosarcoma', 'Lymphoedema-associated angiosarcoma', 'Epithelioid haemangioendothelioma, NOS', 'Epithelioid haemangioendothelioma with WWTR1::CAMTA1 fusion', 'Epithelioid haemangioendothelioma with YAP1::TFE3 fusion', 'Kaposi sarcoma', 'Epithelioid sarcoma, distal (classic) type', 'Epithelioid sarcoma, proximal (large cell) type', 'Alveolar soft part sarcoma', 'Clear cell sarcoma of soft tissue', 'PEComa, NOS', 'PEComa, TFE3 rearranged'].includes(t)) {
    return 'epithelioid_vascular';
  }
  if (['Alveolar rhabdomyosarcoma', 'Embryonal rhabdomyosarcoma', 'Pleomorphic rhabdomyosarcoma', 'Extraskeletal Ewing sarcoma', 'Desmoplastic small round cell tumour', 'CIC-rearranged sarcoma', 'Sarcoma with BCOR genetic alterations', 'Extrarenal rhabdoid tumour', UPS, 'Undifferentiated sarcoma, NOS'].includes(t)) {
    return 'round_pleomorphic';
  }

  switch (effectivePattern) {
    case 'Adipocytic / lipomatous':
      return 'adipocytic';
    case 'Spindle cell — storiform / haemangiopericytic':
    case 'Myxoid':
      return 'spindle_fibro';
    case 'Spindle cell — fascicular / herringbone':
      return 'muscle_nerve_synovial';
    case 'Epithelioid / rhabdoid':
    case 'Vascular / vasoformative':
      return 'epithelioid_vascular';
    case 'Small round blue cell':
    case 'Pleomorphic':
      return 'round_pleomorphic';
    default:
      return 'adipocytic';
  }
}

/** Read structured `stPanel` + `r_st_<Key>` results plus external/referral `ihcText` cues. */
export function readStIhc(v = {}) {
  const panel = arr(v.stPanel);
  const ihcText = str(v.ihcText);
  const byMarker = {};
  for (const [m] of ST_MARKERS) {
    if (panel.includes(m)) {
      const fid = stResultField(m);
      byMarker[m] = v[fid] || (ST_LOSS_MARKERS.includes(m) ? 'Loss of nuclear expression' : 'Positive');
    } else {
      byMarker[m] = '';
    }
  }

  const isSelected = (m) => panel.includes(m);
  const res = (m) => byMarker[m] || '';
  const isPos = (m) => ['Positive', 'Focal / patchy positive'].includes(res(m));
  const isDiffusePos = (m) => res(m) === 'Positive';
  const isFocalPos = (m) => res(m) === 'Focal / patchy positive';
  const isNeg = (m) => res(m) === 'Negative';
  const isLost = (m) => ['Loss of nuclear expression', 'Mosaic / partial loss'].includes(res(m));
  const isCompleteLoss = (m) => res(m) === 'Loss of nuclear expression';
  const isRetained = (m) => res(m) === 'Retained nuclear expression';

  // External / referral slides sometimes report MDM2 / CDK4 IHC in free-text `ihcText`.
  const mdm2IhcPos = /\bpositive[^.]*\bMDM2\b|\bMDM2\s*(?:and\s*CDK4\s*)?(?:is|are)?\s*positive/i.test(ihcText)
    && !/\bnegative[^.]*\bMDM2\b/i.test(ihcText);
  const mdm2IhcNeg = /\bnegative[^.]*\bMDM2\b|\bMDM2\s*(?:is|are)?\s*negative/i.test(ihcText);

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
    mdm2IhcPos,
    mdm2IhcNeg,
    mentionedInFreeText,
  };
}

function makeMarkerPill(v, marker, targetResult, label, title) {
  const panel = arr(v.stPanel);
  const fid = stResultField(marker);
  const curRes = panel.includes(marker)
    ? (v[fid] || (ST_LOSS_MARKERS.includes(marker) ? 'Loss of nuclear expression' : 'Positive'))
    : '';
  const active = panel.includes(marker) && curRes === targetResult;
  const patch = active
    ? setStMarkersPatch(v, { [marker]: null })
    : setStMarkersPatch(v, { [marker]: targetResult });
  return {
    id: `st_${marker}_${targetResult}`,
    label,
    title,
    active,
    patch,
    getPatch: (curV) => {
      const curP = arr(curV?.stPanel);
      const curR = curP.includes(marker)
        ? (curV?.[fid] || (ST_LOSS_MARKERS.includes(marker) ? 'Loss of nuclear expression' : 'Positive'))
        : '';
      return (curP.includes(marker) && curR === targetResult)
        ? setStMarkersPatch(curV, { [marker]: null })
        : setStMarkersPatch(curV, { [marker]: targetResult });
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
    toast: `${label}`,
  };
}

function makeDepthPill(v, depthOpt, label, title) {
  const cur = arr(v.depth);
  const active = cur.includes(depthOpt);
  const toggle = (list) => (list.includes(depthOpt) ? list.filter((x) => x !== depthOpt) : [...list, depthOpt]);
  return {
    id: `depth_${depthOpt}`,
    label,
    title,
    active,
    patch: { depth: toggle(cur) },
    getPatch: (curV) => ({ depth: toggle(arr(curV?.depth)) }),
    toast: active ? `Unticked ${depthOpt}` : `Depth: ${depthOpt}`,
  };
}

function siteContextInfo(v = {}) {
  const siteGroup = str(v.siteGroup);
  const site = str(v.site);
  const specimen = str(v.specimenName);
  const label = str(v.clinicalLabel);
  const where = `${site} ${label} ${specimen}`.trim();
  const depth = arr(v.depth);
  const isRP = siteGroup === S.SITE.RP;
  const isWdSite = isRP || WD_SITE_RE.test(where);
  const isSuperficialOnly = depth.length > 0 && depth.every((d) => d === 'Dermis' || d === 'Subcutis');
  const isDeepMuscle = depth.some((d) => /^Skeletal muscle|^Deep fascia|^Bone/.test(d));
  const mm = S.sizeMm(v);
  return {
    siteGroup,
    site,
    where,
    depth,
    isRP,
    isWdSite,
    isSuperficialOnly,
    isDeepMuscle,
    mm,
  };
}

function isStagingExempt(v = {}) {
  const t = str(v.histType);
  if (!t) return { exempt: false, reason: '' };
  if (NOT_STAGED.includes(t)) {
    return { exempt: true, reason: `CAP Note F: AJCC TNM staging not clinically relevant for ${t.toLowerCase()}` };
  }
  if (v.siteGroup === S.SITE.HN && RMS_HN.includes(t)) {
    return { exempt: true, reason: `CAP Note F: AJCC staging not clinically relevant for head and neck ${t.toLowerCase()}` };
  }
  if (v.siteGroup === S.SITE.RP && t === LMS) {
    return { exempt: true, reason: 'CAP Note F: AJCC staging not clinically relevant for retroperitoneal leiomyosarcoma' };
  }
  if (EHE_RE.test(t) && [S.SITE.ABD, S.SITE.THX].includes(v.siteGroup) && v.focality === 'Multifocal') {
    return { exempt: true, reason: 'CAP Note F: AJCC staging not clinically relevant for multifocal visceral EHE' };
  }
  return { exempt: false, reason: '' };
}

function patternAtlasTarget(pattern, histType) {
  const t = str(histType);
  if (t === DDLPS) return { fieldId: 'histType', groupHeading: 'Dedifferentiated liposarcoma (DDLPS)' };
  if (t === MLPS) return { fieldId: 'histType', groupHeading: 'Myxoid liposarcoma (FUS / EWSR1::DDIT3)' };
  if (t === PLPS) return { fieldId: 'histType', groupHeading: 'Pleomorphic liposarcoma' };
  if (t === ALT || t === WDLPS) return { fieldId: 'histType', groupHeading: 'ALT / Well-differentiated liposarcoma (MDM2 amplified)' };
  if (t === LMS) return { fieldId: 'histType', groupHeading: 'Leiomyosarcoma' };
  if (t === SYNOVIAL) return { fieldId: 'histType', groupHeading: 'Synovial sarcoma (monophasic & biphasic; SS18::SSX)' };
  if (/Malignant peripheral nerve sheath|Malignant Triton|angiosarcoma/i.test(t)) {
    return { fieldId: 'histType', groupHeading: 'Malignant peripheral nerve sheath tumour (MPNST) & angiosarcoma' };
  }
  if (t === UPS || t === MFS) {
    return { fieldId: 'histType', groupHeading: 'Undifferentiated pleomorphic sarcoma (UPS) & myxofibrosarcoma' };
  }

  switch (pattern) {
    case 'Adipocytic / lipomatous':
      return { fieldId: 'histType', groupHeading: 'ALT / Well-differentiated liposarcoma (MDM2 amplified)' };
    case 'Spindle cell — fascicular / herringbone':
      return { fieldId: 'histType', groupHeading: 'Leiomyosarcoma' };
    case 'Spindle cell — storiform / haemangiopericytic':
      return { fieldId: 'histType', groupHeading: 'Synovial sarcoma (monophasic & biphasic; SS18::SSX)' };
    case 'Myxoid':
      return { fieldId: 'histType', groupHeading: 'Myxoid liposarcoma (FUS / EWSR1::DDIT3)' };
    case 'Pleomorphic':
      return { fieldId: 'histType', groupHeading: 'Undifferentiated pleomorphic sarcoma (UPS) & myxofibrosarcoma' };
    case 'Vascular / vasoformative':
      return { fieldId: 'histType', groupHeading: 'Malignant peripheral nerve sheath tumour (MPNST) & angiosarcoma' };
    default:
      return { fieldId: 'histType' };
  }
}

function buildGate3Config(v, pattern, ihc, ctx) {
  const mdm2 = v.mdm2 || 'Not performed';
  const ddit3 = v.ddit3 || 'Not performed';
  const fusion = v.fusionStudy || 'Not performed';
  const gistMimic = ihc.isPos('CD117') || ihc.isPos('DOG1');
  const gistAlert = (ihc.isPos('CD117') && ihc.isPos('DOG1'))
    ? ' ⚠ GIST mimic alert: CD117 & DOG1 co-expression — exclude gastrointestinal stromal tumour (dedicated GIST protocol)!'
    : (gistMimic ? ' ⚠ GIST mimic alert: CD117 or DOG1 positive — exclude GIST!' : '');

  let pills = [];
  let rule = '';
  let jumpField = 'stPanel';

  if (pattern === 'Adipocytic / lipomatous') {
    jumpField = 'mdm2';
    pills = [
      makeFieldPill(v, 'mdm2', 'Amplification detected', 'Not performed', 'MDM2 FISH +', 'Toggle 12q15 MDM2 FISH amplification (ALT / WDLPS / DDLPS)'),
      makeFieldPill(v, 'mdm2', 'No amplification detected', 'Not performed', 'MDM2 FISH \u2212', 'Toggle MDM2 FISH non-amplified (excludes ALT / WDLPS / DDLPS)'),
      makeMarkerPill(v, 'DDIT3', 'Positive', 'DDIT3 +', 'Nuclear DDIT3 IHC surrogate for FUS/EWSR1::DDIT3 myxoid liposarcoma'),
      makeFieldPill(v, 'ddit3', 'FUS::DDIT3 fusion detected', 'Not performed', 'DDIT3 FISH +', 'Toggle FUS::DDIT3 rearrangement (myxoid liposarcoma)'),
      makeMarkerPill(v, 'CD34', 'Positive', 'CD34 +', 'CD34 positive (spindle cell lipoma / ALT stromal differential)'),
      makeMarkerPill(v, 'S100', 'Positive', 'S100 +', 'S100 highlights multivacuolated/signet-ring lipoblasts'),
      makeMarkerPill(v, 'SMA', 'Positive', 'SMA +', 'Heterologous or smooth-muscle differentiation in DDLPS'),
      makeMarkerPill(v, 'Desmin', 'Positive', 'Desmin +', 'Myogenic differentiation check'),
    ];
    rule = 'QMH tests MDM2 amplification by FISH (external referral MDM2/CDK4 IHC in free text should be confirmed by FISH when equivocal). Myxoid LPS: DDIT3 + & >5% hypercellular round-cell areas defines high grade (FNCLCC diff score 3). WHO 6e (2026): >=5 mitoses/10 HPF in a non-lipogenic MDM2-amplified component defines DDLPS ("low-grade dedifferentiation" retired).';
  } else if (pattern === 'Spindle cell — storiform / haemangiopericytic') {
    pills = [
      makeMarkerPill(v, 'STAT6', 'Positive', 'STAT6 +', 'Diffuse nuclear STAT6 (NAB2::STAT6 solitary fibrous tumour)'),
      makeMarkerPill(v, 'CD34', 'Positive', 'CD34 +', 'Diffuse CD34 (DFSP COL1A1::PDGFB & SFT; often attenuated in FS-DFSP)'),
      makeMarkerPill(v, 'MUC4', 'Positive', 'MUC4 +', 'Strong diffuse cytoplasmic MUC4 (LGFMS FUS::CREB3L2 & SEF)'),
      makeMarkerPill(v, 'SS18-SSX', 'Positive', 'SS18-SSX +', 'Fusion-specific SS18-SSX IHC (synovial sarcoma)'),
      makeMarkerPill(v, 'Beta-catenin', 'Positive', 'Beta-catenin +', 'Nuclear beta-catenin (desmoid-type fibromatosis CTNNB1)'),
      makeMarkerPill(v, 'ALK', 'Positive', 'ALK +', 'ALK expression (inflammatory myofibroblastic tumour)'),
      makeMarkerPill(v, 'Pan-TRK', 'Positive', 'Pan-TRK +', 'Pan-TRK screening for NTRK1/2/3-rearranged spindle cell tumour'),
      makeMarkerPill(v, 'SOX10', 'Negative', 'SOX10 \u2212', 'SOX10 negative (excludes neural/melanocytic mimic)'),
      makeFieldPill(v, 'fusionStudy', 'NAB2::STAT6 fusion detected', 'Not performed', 'NAB2::STAT6', 'Record NAB2::STAT6 fusion (solitary fibrous tumour)'),
      makeFieldPill(v, 'fusionStudy', 'COL1A1::PDGFB fusion detected', 'Not performed', 'COL1A1::PDGFB', 'Record COL1A1::PDGFB fusion (DFSP)'),
    ];
    rule = 'Storiform / HPC-like spindle triage: STAT6+ & CD34+ -> Solitary fibrous tumour (NAB2::STAT6); CD34+ & STAT6\u2212 honeycomb subcutis -> DFSP (COL1A1::PDGFB); MUC4+ -> LGFMS (FUS::CREB3L2); SS18-SSX+ -> Synovial sarcoma.';
  } else if (pattern === 'Spindle cell — fascicular / herringbone') {
    pills = [
      makeMarkerPill(v, 'SMA', 'Positive', 'SMA +', 'Smooth muscle actin positive (leiomyosarcoma / myofibroblastic)'),
      makeMarkerPill(v, 'Desmin', 'Positive', 'Desmin +', 'Desmin positive (leiomyosarcoma / rhabdomyosarcoma)'),
      makeMarkerPill(v, 'Caldesmon', 'Positive', 'Caldesmon +', 'h-Caldesmon positive (specific smooth muscle differentiation)'),
      makeMarkerPill(v, 'SS18-SSX', 'Positive', 'SS18-SSX +', 'SS18-SSX fusion-specific antibody (synovial sarcoma)'),
      makeMarkerPill(v, 'H3K27me3', 'Loss of nuclear expression', 'H3K27me3 loss', 'Complete nuclear loss of H3K27me3 (PRC2 inactivation in MPNST)'),
      makeMarkerPill(v, 'SOX10', 'Focal / patchy positive', 'SOX10 focal', 'Patchy/focal SOX10 (MPNST; diffuse strong favours schwannoma/melanoma)'),
      makeMarkerPill(v, 'STAT6', 'Positive', 'STAT6 +', 'Nuclear STAT6 (cellular SFT)'),
      makeMarkerPill(v, 'MUC4', 'Positive', 'MUC4 +', 'Diffuse cytoplasmic MUC4 (LGFMS FUS::CREB3L2)'),
      makeMarkerPill(v, 'Beta-catenin', 'Positive', 'Beta-catenin +', 'Nuclear beta-catenin (desmoid fibromatosis)'),
      makeMarkerPill(v, 'ALK', 'Positive', 'ALK +', 'ALK positive (inflammatory myofibroblastic tumour)'),
      makeMarkerPill(v, 'MyoD1', 'Positive', 'MyoD1 +', 'Diffuse nuclear MyoD1 (spindle/sclerosing RMS, MYOD1 p.L122R)'),
      makeMarkerPill(v, 'CD117', 'Positive', 'CD117 +', 'CD117 (KIT) — check to exclude GIST mimic!'),
      makeMarkerPill(v, 'DOG1', 'Positive', 'DOG1 +', 'DOG1 (ANO1) — check to exclude GIST mimic!'),
    ];
    rule = 'Fascicular / herringbone spindle triage: SMA+/Desmin+/Caldesmon+ -> LMS; SS18-SSX+ (+/- patchy EMA/AE1/AE3) -> Synovial sarcoma; H3K27me3 complete loss + patchy/absent SOX10/S100 -> MPNST (diffuse SOX10/S100 with retained H3K27me3 favours cellular schwannoma); CD117+/DOG1+ -> exclude GIST!';
  } else if (pattern === 'Myxoid') {
    pills = [
      makeMarkerPill(v, 'DDIT3', 'Positive', 'DDIT3 +', 'Nuclear DDIT3 IHC (myxoid liposarcoma)'),
      makeFieldPill(v, 'ddit3', 'FUS::DDIT3 fusion detected', 'Not performed', 'DDIT3 FISH +', 'FUS/EWSR1::DDIT3 rearrangement (myxoid liposarcoma)'),
      makeMarkerPill(v, 'MUC4', 'Positive', 'MUC4 +', 'Diffuse MUC4 expression (low-grade fibromyxoid sarcoma FUS::CREB3L2)'),
      makeFieldPill(v, 'mdm2', 'Amplification detected', 'Not performed', 'MDM2 FISH +', 'MDM2 FISH amplification (myxoid DDLPS mimic!)'),
      makeFieldPill(v, 'mdm2', 'No amplification detected', 'Not performed', 'MDM2 FISH \u2212', 'MDM2 non-amplified (supports true myxofibrosarcoma over DDLPS)'),
      makeMarkerPill(v, 'H3K27me3', 'Loss of nuclear expression', 'H3K27me3 loss', 'H3K27me3 loss (myxoid MPNST)'),
      makeMarkerPill(v, 'SOX10', 'Positive', 'SOX10 +', 'SOX10 positive (nerve sheath / myoepithelial)'),
      makeFieldPill(v, 'fusionStudy', 'NR4A3 rearrangement detected', 'Not performed', 'NR4A3 +', 'NR4A3 rearrangement (extraskeletal myxoid chondrosarcoma)'),
    ];
    rule = 'Myxoid sarcoma triage: plexiform capillaries + DDIT3+/FISH+ -> Myxoid liposarcoma (record >5% round-cell high-grade component); alternating collagenous/myxoid + MUC4+ -> LGFMS (FUS::CREB3L2); curvilinear vessels + pleomorphism + MDM2\u2212 -> Myxofibrosarcoma (always exclude MDM2+ myxoid DDLPS in deep/RP sites); cords + NR4A3 -> EMC.';
  } else if (pattern === 'Epithelioid / rhabdoid') {
    pills = [
      makeMarkerPill(v, 'INI1', 'Loss of nuclear expression', 'INI1 loss', 'Complete nuclear INI1 (SMARCB1) loss (epithelioid sarcoma / rhabdoid tumour)'),
      makeMarkerPill(v, 'SMARCA4', 'Loss of nuclear expression', 'SMARCA4 loss', 'Nuclear SMARCA4 (BRG1) loss (SMARCA4-deficient sarcoma / rhabdoid)'),
      makeMarkerPill(v, 'AE1/AE3', 'Positive', 'AE1/AE3 +', 'Pan-cytokeratin AE1/AE3 positive (epithelioid sarcoma; aberrant in epithelioid angiosarcoma/EHE)'),
      makeMarkerPill(v, 'CD34', 'Positive', 'CD34 +', 'CD34 positive (~50–60% of epithelioid sarcomas; helps exclude carcinoma)'),
      makeMarkerPill(v, 'ERG', 'Positive', 'ERG +', 'Nuclear ERG endothelial marker (epithelioid angiosarcoma / EHE)'),
      makeMarkerPill(v, 'CD31', 'Positive', 'CD31 +', 'Membranous CD31 endothelial marker (confirm alongside ERG)'),
      makeMarkerPill(v, 'Cathepsin K', 'Positive', 'Cathepsin K +', 'Cathepsin K diffuse positivity (alveolar soft part sarcoma ASPSCR1::TFE3 & PEComa)'),
      makeMarkerPill(v, 'SOX10', 'Positive', 'SOX10 +', 'SOX10 positive (clear cell sarcoma EWSR1::ATF1, epithelioid MPNST, melanoma)'),
      makeMarkerPill(v, 'S100', 'Positive', 'S100 +', 'S100 positive (clear cell sarcoma / epithelioid MPNST)'),
      makeMarkerPill(v, 'MUC4', 'Positive', 'MUC4 +', 'MUC4 positive (sclerosing epithelioid fibrosarcoma EWSR1::CREB3L1)'),
      makeMarkerPill(v, 'CD117', 'Positive', 'CD117 +', 'CD117 — exclude epithelioid GIST!'),
      makeMarkerPill(v, 'DOG1', 'Positive', 'DOG1 +', 'DOG1 — exclude epithelioid GIST!'),
    ];
    rule = 'Epithelioid / rhabdoid triage: INI1 loss + AE1/AE3+/EMA+ (+/- CD34+) -> Epithelioid sarcoma (distal vs proximal) or Extrarenal rhabdoid tumour; ERG+/CD31+ -> Epithelioid angiosarcoma or EHE (WWTR1::CAMTA1 / YAP1::TFE3); Cathepsin K+ -> ASPS (ASPSCR1::TFE3) / PEComa; SOX10+/S100+ -> Clear cell sarcoma (confirm EWSR1::ATF1 vs melanoma); MUC4+ -> SEF.';
  } else if (pattern === 'Vascular / vasoformative') {
    pills = [
      makeMarkerPill(v, 'ERG', 'Positive', 'ERG +', 'Nuclear ERG positivity (endothelial lineage)'),
      makeMarkerPill(v, 'CD31', 'Positive', 'CD31 +', 'Membranous CD31 positivity (endothelial lineage)'),
      makeMarkerPill(v, 'HHV8', 'Positive', 'HHV8 +', 'Nuclear HHV8 (LANA-1) positivity (defines Kaposi sarcoma)'),
      makeMarkerPill(v, 'CD34', 'Positive', 'CD34 +', 'CD34 endothelial / spindle expression'),
      makeMarkerPill(v, 'AE1/AE3', 'Positive', 'AE1/AE3 +', 'Aberrant cytokeratin expression (pitfall in epithelioid angiosarcoma & EHE)'),
      makeFieldPill(v, 'fusionStudy', 'WWTR1::CAMTA1 fusion detected', 'Not performed', 'WWTR1::CAMTA1', 'Classic EHE fusion (myxohyaline cords/blister cells)'),
      makeFieldPill(v, 'fusionStudy', 'YAP1::TFE3 fusion detected', 'Not performed', 'YAP1::TFE3', 'Vasoformative eosinophilic EHE fusion'),
      makeMarkerPill(v, 'INI1', 'Loss of nuclear expression', 'INI1 loss', 'INI1 loss (epithelioid sarcoma / pseudomyogenic HE differential)'),
    ];
    rule = 'Vascular triage: ERG+ & CD31+ confirm endothelial lineage -> Angiosarcoma (multilayered anastomosing channels, clinically high-grade, CAP Not graded) vs EHE (myxohyaline cords with WWTR1::CAMTA1 or vasoformative YAP1::TFE3); slit-like spindle channels + HHV8+ -> Kaposi sarcoma.';
  } else if (pattern === 'Small round blue cell') {
    pills = [
      makeMarkerPill(v, 'MyoD1', 'Positive', 'MyoD1 +', 'Nuclear MyoD1 skeletal muscle transcription factor (RMS; strong diffuse in MYOD1 L122R)'),
      makeMarkerPill(v, 'Myogenin', 'Positive', 'Myogenin +', 'Diffuse (>50%) nuclear myogenin favours Alveolar RMS (PAX3/7::FOXO1)'),
      makeMarkerPill(v, 'Myogenin', 'Focal / patchy positive', 'Myogenin patchy', 'Patchy/focal myogenin favours Embryonal RMS over Alveolar RMS'),
      makeMarkerPill(v, 'Desmin', 'Positive', 'Desmin +', 'Desmin positive (RMS & paranuclear dot-like in DSRCT)'),
      makeMarkerPill(v, 'CD99', 'Positive', 'CD99 +', 'Crisp diffuse membranous CD99 (Extraskeletal Ewing sarcoma EWSR1::FLI1/ERG)'),
      makeMarkerPill(v, 'WT1', 'Positive', 'WT1 +', 'Nuclear WT1 positivity (DSRCT EWSR1::WT1 & CIC::DUX4 sarcoma)'),
      makeMarkerPill(v, 'AE1/AE3', 'Positive', 'AE1/AE3 +', 'Polyphenotypic cytokeratin co-expression with desmin/WT1 in DSRCT'),
      makeMarkerPill(v, 'BCOR', 'Positive', 'BCOR +', 'Strong nuclear BCOR (BCOR-altered & CIC::DUX4 round cell sarcomas)'),
      makeMarkerPill(v, 'SS18-SSX', 'Positive', 'SS18-SSX +', 'Poorly differentiated round-cell synovial sarcoma'),
      makeMarkerPill(v, 'INI1', 'Loss of nuclear expression', 'INI1 loss', 'Extrarenal rhabdoid tumour'),
    ];
    rule = 'Round-cell triage: Desmin+/MyoD1+ with diffuse (>50%) Myogenin -> Alveolar RMS (confirm PAX3/7::FOXO1) vs patchy Myogenin -> Embryonal RMS; crisp membranous CD99+ -> Ewing (EWSR1::FLI1/ERG); AE1/AE3+ + Desmin+ + WT1+ -> DSRCT (EWSR1::WT1); CD99 patchy + WT1+/BCOR+ -> CIC::DUX4 or BCOR sarcoma.';
  } else {
    // Pleomorphic or unset pattern: lineage-exclusion & DDLPS exclusion screen
    pills = [
      makeFieldPill(v, 'mdm2', 'Amplification detected', 'Not performed', 'MDM2 FISH +', 'MDM2 amplified -> Dedifferentiated liposarcoma (excludes UPS!)'),
      makeFieldPill(v, 'mdm2', 'No amplification detected', 'Not performed', 'MDM2 FISH \u2212', 'MDM2 non-amplified (required to exclude DDLPS in RP/deep pleomorphic sarcoma)'),
      makeMarkerPill(v, 'SMA', 'Positive', 'SMA +', 'Smooth muscle actin (pleomorphic LMS / myofibroblastic)'),
      makeMarkerPill(v, 'Desmin', 'Positive', 'Desmin +', 'Desmin (pleomorphic LMS / pleomorphic RMS)'),
      makeMarkerPill(v, 'Caldesmon', 'Positive', 'Caldesmon +', 'h-Caldesmon (pleomorphic LMS)'),
      makeMarkerPill(v, 'Myogenin', 'Positive', 'Myogenin +', 'Myogenin (pleomorphic RMS or DDLPS heterologous rhabdomyoblastic)'),
      makeMarkerPill(v, 'MyoD1', 'Positive', 'MyoD1 +', 'MyoD1 (pleomorphic RMS)'),
      makeMarkerPill(v, 'STAT6', 'Positive', 'STAT6 +', 'Nuclear STAT6 (malignant / dedifferentiated SFT)'),
      makeMarkerPill(v, 'SS18-SSX', 'Positive', 'SS18-SSX +', 'SS18-SSX (poorly differentiated synovial sarcoma)'),
      makeMarkerPill(v, 'SOX10', 'Negative', 'SOX10 \u2212', 'Excludes melanoma / MPNST'),
      makeMarkerPill(v, 'AE1/AE3', 'Negative', 'AE1/AE3 \u2212', 'Excludes sarcomatoid carcinoma'),
      makeMarkerPill(v, 'ERG', 'Negative', 'ERG \u2212', 'Excludes pleomorphic/epithelioid angiosarcoma'),
    ];
    rule = 'Pleomorphic / UPS exclusion rule: UPS is strictly a diagnosis of exclusion — always rule out DDLPS (MDM2 FISH, mandatory in retroperitoneal/deep sites), pleomorphic LMS (SMA/Desmin/Caldesmon), pleomorphic RMS (Myogenin/MyoD1), pleomorphic LPS (S100+ multivacuolated lipoblasts, MDM2\u2212), sarcomatoid carcinoma (AE1/AE3/EMA) and melanoma (SOX10/S100).';
  }

  const activeMarkers = ihc.panel.map((m) => {
    const r = ihc.res(m);
    if (r === 'Positive') return `${m}+`;
    if (r === 'Focal / patchy positive') return `${m} focal+`;
    if (r === 'Negative') return `${m}\u2212`;
    if (r === 'Loss of nuclear expression') return `${m} lost`;
    if (r === 'Mosaic / partial loss') return `${m} mosaic loss`;
    if (r === 'Retained nuclear expression') return `${m} retained`;
    return m;
  });
  const molBits = [];
  if (mdm2 !== 'Not performed') molBits.push(`MDM2 FISH: ${mdm2}`);
  else if (ihc.mdm2IhcPos) molBits.push('External MDM2 IHC+ (confirm by QMH MDM2 FISH)');
  if (ddit3 !== 'Not performed') molBits.push(`DDIT3 FISH: ${ddit3}`);
  if (fusion !== 'Not performed') molBits.push(fusion);

  const hasDefinitiveMol = (mdm2 !== 'Not performed' && mdm2 !== 'Pending')
    || (ddit3 !== 'Not performed' && ddit3 !== 'Pending')
    || (fusion !== 'Not performed' && fusion !== 'Pending');
  const settled = activeMarkers.length > 0 || Boolean(ihc.ihcText) || hasDefinitiveMol;

  let summary = '';
  if (activeMarkers.length || molBits.length) {
    summary = [
      activeMarkers.length ? `QMH IHC: ${activeMarkers.join(', ')}` : '',
      molBits.length ? molBits.join(' \u00b7 ') : '',
    ].filter(Boolean).join(' \u2014 ');
  } else if (ihc.ihcText) {
    summary = `Free-text IHC recorded (${ihc.ihcText.slice(0, 90)}${ihc.ihcText.length > 90 ? '\u2026' : ''}).`;
  } else {
    summary = ctx.isRP
      ? 'No QMH lineage IHC or FISH recorded yet — always include MDM2 FISH (to exclude DDLPS) and CD117/DOG1 (to exclude GIST) on retroperitoneal masses.'
      : 'No QMH lineage surrogate IHC or translocation study recorded yet — toggle pattern-specific stains or FISH below.';
  }
  summary += gistAlert;

  return {
    settled,
    summary,
    rule,
    quickPills: pills,
    jumpField,
  };
}

/** Suggest a working entity from surrogate IHC / FISH when `histType` is not yet selected. */
function suggestEntityFromFindings(v, pattern, ihc, ctx) {
  const mdm2 = v.mdm2 || 'Not performed';
  const ddit3 = v.ddit3 || 'Not performed';
  const fusion = v.fusionStudy || 'Not performed';
  const mit = S.mitoticCount(v);

  if (fusion === 'NAB2::STAT6 fusion detected' || (ihc.isDiffusePos('STAT6') && pattern !== 'Adipocytic / lipomatous')) {
    return 'Solitary fibrous tumour';
  }
  if (fusion === 'SS18::SSX rearrangement detected' || ihc.isPos('SS18-SSX')) return SYNOVIAL;
  if (fusion === 'COL1A1::PDGFB fusion detected') return 'Dermatofibrosarcoma protuberans';
  if (fusion === 'FUS::CREB3L2 / CREB3L1 rearrangement detected') return 'Low-grade fibromyxoid sarcoma';
  if (fusion === 'EWSR1::CREB3L1 rearrangement detected') return 'Sclerosing epithelioid fibrosarcoma';
  if (fusion === 'WWTR1::CAMTA1 fusion detected') return 'Epithelioid haemangioendothelioma with WWTR1::CAMTA1 fusion';
  if (fusion === 'YAP1::TFE3 fusion detected') return 'Epithelioid haemangioendothelioma with YAP1::TFE3 fusion';
  if (fusion === 'ASPSCR1::TFE3 fusion detected') return 'Alveolar soft part sarcoma';
  if (fusion === 'EWSR1::ATF1 / CREB1 rearrangement detected') return 'Clear cell sarcoma of soft tissue';
  if (fusion === 'NR4A3 rearrangement detected') return 'Extraskeletal myxoid chondrosarcoma';
  if (fusion === 'PAX3::FOXO1 / PAX7::FOXO1 fusion detected') return 'Alveolar rhabdomyosarcoma';
  if (fusion === 'MYOD1 p.L122R mutation detected') return 'Spindle cell / sclerosing rhabdomyosarcoma with MYOD1 mutation';
  if (fusion === 'EWSR1::FLI1 / ERG rearrangement detected') return 'Extraskeletal Ewing sarcoma';
  if (fusion === 'EWSR1::WT1 fusion detected') return 'Desmoplastic small round cell tumour';
  if (fusion === 'CIC::DUX4 rearrangement detected') return 'CIC-rearranged sarcoma';
  if (fusion === 'BCOR rearrangement / internal tandem duplication detected') return 'Sarcoma with BCOR genetic alterations';
  if (fusion === 'ALK rearrangement detected') return 'Inflammatory myofibroblastic tumour';
  if (fusion === 'NTRK1/2/3 fusion detected') return 'NTRK 1/2/3 fusion tumour';
  if (fusion === 'CTNNB1 mutation detected') return 'Desmoid-type fibromatosis';

  if (ddit3 !== 'Not performed' && ddit3 !== 'Pending' && ddit3 !== 'No DDIT3 or FUS rearrangement detected') return MLPS;
  if (ihc.isPos('DDIT3') && (pattern === 'Myxoid' || pattern === 'Adipocytic / lipomatous')) return MLPS;

  if (mdm2 === 'Amplification detected') {
    if (pattern === 'Pleomorphic' || pattern === 'Spindle cell — fascicular / herringbone' || (mit !== null && mit >= 5) || v.wdComponent === 'Present') {
      return DDLPS;
    }
    return ctx.isWdSite ? WDLPS : ALT;
  }

  if (ihc.isDiffusePos('MUC4')) {
    return pattern === 'Epithelioid / rhabdoid' ? 'Sclerosing epithelioid fibrosarcoma' : 'Low-grade fibromyxoid sarcoma';
  }
  if (ihc.isPos('HHV8')) return 'Kaposi sarcoma';
  if (ihc.isCompleteLoss('INI1')) {
    return pattern === 'Small round blue cell' ? 'Extrarenal rhabdoid tumour' : 'Epithelioid sarcoma, distal (classic) type';
  }
  if (ihc.isCompleteLoss('H3K27me3') && pattern.startsWith('Spindle cell')) {
    return 'Malignant peripheral nerve sheath tumour, NOS';
  }
  if (ihc.isPos('SMA') && (ihc.isPos('Desmin') || ihc.isPos('Caldesmon')) && !ihc.isPos('Myogenin') && !ihc.isPos('MyoD1')) {
    return LMS;
  }
  if (ihc.isPos('Myogenin') || ihc.isPos('MyoD1')) {
    if (pattern === 'Spindle cell — fascicular / herringbone') return 'Spindle cell / sclerosing rhabdomyosarcoma, NOS';
    if (ihc.isDiffusePos('Myogenin')) return 'Alveolar rhabdomyosarcoma';
    return 'Embryonal rhabdomyosarcoma';
  }
  if (ihc.isPos('ERG') && ihc.isPos('CD31')) return 'Angiosarcoma, NOS';
  if (ihc.isPos('CD99') && pattern === 'Small round blue cell' && !ihc.isPos('WT1') && !ihc.isPos('BCOR')) {
    return 'Extraskeletal Ewing sarcoma';
  }
  return '';
}

/** Compute unrecorded QMH soft-tissue IHC & FISH / NGS recommendations for Queue Hold. */
function computeRecommendations(v, pattern, ihc, ctx) {
  const t = str(v.histType);
  const mdm2 = v.mdm2 || 'Not performed';
  const ddit3 = v.ddit3 || 'Not performed';
  const fusion = v.fusionStudy || 'Not performed';

  const notDone = (m) => !ihc.isSelected(m) && !ihc.mentionedInFreeText(m);
  let wantIhc = [];
  const wantMol = [];

  const mdm2Settled = mdm2 === 'Amplification detected' || mdm2 === 'No amplification detected';
  const ddit3Settled = ddit3 !== 'Not performed' && ddit3 !== 'Pending';
  const fusionSettled = fusion !== 'Not performed' && fusion !== 'Pending';

  if (pattern === 'Adipocytic / lipomatous' || [ALT, WDLPS, DDLPS].includes(t)) {
    if (mdm2 === 'Not performed' && t !== PLPS) wantMol.push('MDM2 FISH');
    if (t === DDLPS && !ihc.panel.length && !ihc.ihcText) wantIhc = ['SMA', 'Desmin', 'CD34', 'S100'];
    else if (!t && !mdm2Settled) wantIhc = ['CD34', 'S100'];
  } else if (t === MLPS) {
    if (!ddit3Settled) wantMol.push('DDIT3 FISH');
    if (!ddit3Settled && notDone('DDIT3')) wantIhc = ['DDIT3', 'S100'];
  } else if (pattern === 'Myxoid') {
    if (!ihc.isPos('DDIT3') && !ihc.isPos('MUC4')) {
      wantIhc = ['DDIT3', 'MUC4', 'S100', 'SOX10', 'CD34', 'EMA'];
    }
    if (ddit3 === 'Not performed' && (ihc.isPos('DDIT3') || !t)) wantMol.push('DDIT3 FISH');
    if ((ctx.isRP || ctx.isDeepMuscle || t === MFS) && mdm2 === 'Not performed') wantMol.push('MDM2 FISH');
    if (!fusionSettled && !ddit3Settled && ihc.isNeg('MUC4') && ihc.isNeg('DDIT3')) wantMol.push('Fusion NGS');
  } else if (pattern === 'Spindle cell — storiform / haemangiopericytic') {
    if (!ihc.isDiffusePos('STAT6') && !ihc.isDiffusePos('MUC4') && !ihc.isPos('SS18-SSX')) {
      wantIhc = ['STAT6', 'CD34', 'MUC4', 'SS18-SSX', 'SOX10', 'SMA'];
    }
    if (!fusionSettled && ((t === 'Dermatofibrosarcoma protuberans' || t === 'Fibrosarcomatous dermatofibrosarcoma protuberans') || (!ihc.isDiffusePos('STAT6') && !t))) {
      wantMol.push('Fusion NGS');
    }
  } else if (pattern === 'Spindle cell — fascicular / herringbone') {
    const settledLineage = ihc.isPos('SS18-SSX')
      || (ihc.isPos('SMA') && (ihc.isPos('Desmin') || ihc.isPos('Caldesmon')))
      || ihc.isCompleteLoss('H3K27me3')
      || ihc.isDiffusePos('STAT6')
      || ihc.isDiffusePos('MUC4');
    if (!settledLineage) {
      wantIhc = ['SMA', 'Desmin', 'Caldesmon', 'SS18-SSX', 'S100', 'SOX10', 'H3K27me3', 'STAT6', 'CD34'];
      if (ctx.isRP || [S.SITE.ABD, S.SITE.THX].includes(v.siteGroup)) wantIhc.push('CD117', 'DOG1');
    }
    if (ctx.isRP && mdm2 === 'Not performed') wantMol.push('MDM2 FISH');
    if (!fusionSettled && (t === SYNOVIAL || (!settledLineage && !t))) wantMol.push('Fusion NGS');
  } else if (pattern === 'Epithelioid / rhabdoid') {
    const settledLineage = ihc.isCompleteLoss('INI1')
      || ihc.isCompleteLoss('SMARCA4')
      || (ihc.isPos('ERG') && ihc.isPos('CD31'))
      || ihc.isDiffusePos('MUC4');
    if (!settledLineage) {
      wantIhc = ['INI1', 'SMARCA4', 'AE1/AE3', 'EMA', 'CD34', 'ERG', 'CD31', 'SOX10', 'S100', 'Cathepsin K', 'MUC4'];
      if (ctx.isRP || [S.SITE.ABD, S.SITE.THX].includes(v.siteGroup)) wantIhc.push('CD117', 'DOG1');
    }
    if (!fusionSettled && (EHE_RE.test(t) || ['Alveolar soft part sarcoma', 'Clear cell sarcoma of soft tissue', 'Sclerosing epithelioid fibrosarcoma'].includes(t) || (!ihc.isCompleteLoss('INI1') && !t))) {
      wantMol.push('Fusion NGS');
    }
  } else if (pattern === 'Vascular / vasoformative') {
    if (!(ihc.isPos('ERG') && ihc.isPos('CD31')) && !ihc.isPos('HHV8')) {
      wantIhc = ['ERG', 'CD31', 'CD34', 'HHV8', 'AE1/AE3'];
    }
    if (!fusionSettled && (EHE_RE.test(t) || (!t && ihc.isPos('ERG')))) {
      wantMol.push('Fusion NGS');
    }
  } else if (pattern === 'Small round blue cell') {
    const settledLineage = ihc.isPos('Myogenin') || ihc.isPos('MyoD1') || ihc.isCompleteLoss('INI1');
    if (!settledLineage) {
      wantIhc = ['CD99', 'MyoD1', 'Myogenin', 'Desmin', 'WT1', 'BCOR', 'SS18-SSX', 'INI1', 'AE1/AE3'];
    }
    if (!fusionSettled && !ihc.isCompleteLoss('INI1')) {
      wantMol.push('Fusion NGS');
    }
  } else {
    // Pleomorphic or blank pattern
    if (!ihc.panel.length && !ihc.ihcText) {
      wantIhc = ['SMA', 'Desmin', 'Caldesmon', 'Myogenin', 'MyoD1', 'SOX10', 'S100', 'CD34', 'ERG', 'AE1/AE3'];
    }
    if (mdm2 === 'Not performed') wantMol.push('MDM2 FISH');
  }

  const recommendedIhc = [...new Set(wantIhc)].filter(notDone);
  const recommendedMol = [...new Set(wantMol)];
  return { recommendedIhc, recommendedMol };
}

/** Build the 5-group Discriminator Matrix cards for `groupId` with live +1/-1/0 criteria. */
export function buildSoftTissueMatrixCards(groupId, v = {}, ihcIn = null, ctxIn = null) {
  const ihc = ihcIn || readStIhc(v);
  const ctx = ctxIn || siteContextInfo(v);
  const pattern = inferMorphPattern(v);
  const mdm2 = v.mdm2 || 'Not performed';
  const ddit3 = v.ddit3 || 'Not performed';
  const fusion = v.fusionStudy || 'Not performed';
  const mit = S.mitoticCount(v);
  const hpf = (v.mitoticUnit || S.MITOTIC_UNITS[0]) === S.MITOTIC_UNITS[0];

  const mdm2State = (expectAmp) => {
    if (mdm2 === 'Amplification detected') return expectAmp ? 1 : -1;
    if (mdm2 === 'No amplification detected') return expectAmp ? -1 : 1;
    if (ihc.mdm2IhcPos) return expectAmp ? 1 : -1;
    if (ihc.mdm2IhcNeg) return expectAmp ? -1 : 1;
    return 0;
  };
  const ddit3State = (expectPos) => {
    const pos = ['DDIT3 rearrangement detected', 'FUS rearrangement detected', 'FUS::DDIT3 fusion detected', 'EWSR1::DDIT3 fusion detected'].includes(ddit3) || ihc.isPos('DDIT3');
    const neg = ddit3 === 'No DDIT3 or FUS rearrangement detected' || (ddit3 === 'Not performed' && ihc.isNeg('DDIT3'));
    if (pos) return expectPos ? 1 : -1;
    if (neg) return expectPos ? -1 : 1;
    return 0;
  };
  const markerState = (m, allowFocal = true) => {
    if (allowFocal ? ihc.isPos(m) : ihc.isDiffusePos(m)) return 1;
    if (ihc.isNeg(m)) return -1;
    return 0;
  };
  const lossState = (m) => {
    if (ihc.isLost(m)) return 1;
    if (ihc.isRetained(m)) return -1;
    return 0;
  };
  const fusionState = (...allowed) => {
    if (fusion === 'Not performed' || fusion === 'Pending') return 0;
    if (allowed.includes(fusion)) return 1;
    if (fusion === 'No diagnostic gene fusion detected') return -1;
    return -1;
  };
  const patState = (...pats) => (!pattern ? 0 : (pats.includes(pattern) ? 1 : 0));

  const ALL = {
    adipocytic: [
      {
        entity: ALT,
        gradeLabel: 'CAP Not staged \u00b7 Superficial / limb well-differentiated adipocytic',
        atlasTarget: { fieldId: 'histType', groupHeading: 'ALT / Well-differentiated liposarcoma (MDM2 amplified)' },
        criteria: [
          {
            label: 'Superficial limb/trunk site (not RP/groin)',
            state: ctx.isWdSite ? -1 : (ctx.isSuperficialOnly || ctx.siteGroup === S.SITE.TE ? 1 : 0),
          },
          { label: 'Adipocytic cytomorphology', state: patState('Adipocytic / lipomatous') },
          { label: 'MDM2 amplified (FISH)', state: mdm2State(true) },
          {
            label: 'Non-dedifferentiated (<5 mitoses/10 HPF)',
            state: mit === null || !hpf ? 0 : (mit < 5 ? 1 : -1),
          },
        ],
      },
      {
        entity: WDLPS,
        gradeLabel: 'FNCLCC Diff 1 \u00b7 Retroperitoneum / groin / mediastinum / deep',
        atlasTarget: { fieldId: 'histType', groupHeading: 'ALT / Well-differentiated liposarcoma (MDM2 amplified)' },
        criteria: [
          {
            label: 'Retroperitoneum, groin, mediastinum or deep muscle',
            state: ctx.isWdSite || ctx.isDeepMuscle ? 1 : (ctx.isSuperficialOnly ? -1 : 0),
          },
          { label: 'Adipocytic cytomorphology', state: patState('Adipocytic / lipomatous') },
          { label: 'MDM2 amplified (FISH)', state: mdm2State(true) },
          {
            label: 'No high-grade non-lipogenic overgrowth',
            state: mit === null || !hpf ? 0 : (mit < 5 ? 1 : -1),
          },
        ],
      },
      {
        entity: DDLPS,
        gradeLabel: 'FNCLCC Diff 3 \u00b7 MDM2 amplified non-lipogenic progression',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Dedifferentiated liposarcoma (DDLPS)' },
        criteria: [
          { label: 'MDM2 amplified (FISH)', state: mdm2State(true) },
          {
            label: 'Non-lipogenic spindle/pleomorphic component or RP mass',
            state: ['Pleomorphic', 'Spindle cell — fascicular / herringbone', 'Myxoid', 'Adipocytic / lipomatous'].includes(pattern) || ctx.isRP ? 1 : 0,
          },
          {
            label: 'Adjacent WD component or >=5 mitoses/10 HPF',
            state: v.wdComponent === 'Present' || (mit !== null && hpf && mit >= 5) ? 1 : 0,
          },
          { label: 'DDIT3 rearrangement negative', state: ddit3State(false) },
        ],
      },
      {
        entity: MLPS,
        gradeLabel: 'FNCLCC Diff 2 (<=5% round cell) / Diff 3 (>5%) \u00b7 FUS/EWSR1::DDIT3',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Myxoid liposarcoma (FUS / EWSR1::DDIT3)' },
        criteria: [
          { label: 'Myxoid / plexiform capillary pattern', state: patState('Myxoid', 'Adipocytic / lipomatous') },
          { label: 'DDIT3 / FUS FISH or DDIT3 IHC +', state: ddit3State(true) },
          { label: 'MDM2 non-amplified', state: mdm2State(false) },
          {
            label: 'Round-cell % assessed (>5% = high grade)',
            state: num(v.hypercellularPct) !== null ? 1 : 0,
          },
        ],
      },
      {
        entity: PLPS,
        gradeLabel: 'FNCLCC Diff 3 \u00b7 Pleomorphic lipoblasts, MDM2 & DDIT3 negative',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Pleomorphic liposarcoma' },
        criteria: [
          { label: 'Pleomorphic / adipocytic pattern', state: patState('Pleomorphic', 'Adipocytic / lipomatous') },
          { label: 'MDM2 non-amplified', state: mdm2State(false) },
          { label: 'DDIT3 negative', state: ddit3State(false) },
          { label: 'S100+ lipoblasts / lineage markers negative', state: ihc.isPos('S100') ? 1 : 0 },
        ],
      },
    ],
    spindle_fibro: [
      {
        entity: 'Solitary fibrous tumour',
        gradeLabel: 'Modified Demicco risk (0\u20137) \u00b7 CAP Not graded / Not staged',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Patternless / staghorn vessel architecture', state: patState('Spindle cell — storiform / haemangiopericytic', 'Spindle cell — fascicular / herringbone') },
          { label: 'Nuclear STAT6 +', state: markerState('STAT6', true) },
          { label: 'CD34 +', state: markerState('CD34', true) },
          { label: 'NAB2::STAT6 fusion', state: fusionState('NAB2::STAT6 fusion detected') },
        ],
      },
      {
        entity: 'Low-grade fibromyxoid sarcoma',
        gradeLabel: 'CAP Not graded \u00b7 MUC4+ \u00b7 FUS::CREB3L2 / CREB3L1',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Alternating collagenous & myxoid spindle pattern', state: patState('Myxoid', 'Spindle cell — storiform / haemangiopericytic', 'Spindle cell — fascicular / herringbone') },
          { label: 'Strong diffuse MUC4 +', state: markerState('MUC4', true) },
          { label: 'FUS/EWSR1::CREB3L2/1 rearrangement', state: fusionState('FUS::CREB3L2 / CREB3L1 rearrangement detected', 'EWSR1::CREB3L1 rearrangement detected') },
          { label: 'STAT6 & DDIT3 negative', state: ihc.isPos('STAT6') || ihc.isPos('DDIT3') ? -1 : (ihc.isNeg('STAT6') || ihc.isNeg('DDIT3') ? 1 : 0) },
        ],
      },
      {
        entity: 'Sclerosing epithelioid fibrosarcoma',
        gradeLabel: 'CAP Not graded \u00b7 MUC4+ \u00b7 EWSR1::CREB3L1',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Epithelioid cords in dense hyalinised stroma', state: patState('Epithelioid / rhabdoid', 'Spindle cell — storiform / haemangiopericytic') },
          { label: 'MUC4 +', state: markerState('MUC4', true) },
          { label: 'EWSR1::CREB3L1 / FUS::CREB3L2 fusion', state: fusionState('EWSR1::CREB3L1 rearrangement detected', 'FUS::CREB3L2 / CREB3L1 rearrangement detected') },
        ],
      },
      {
        entity: 'Dermatofibrosarcoma protuberans',
        gradeLabel: 'Intermediate (locally aggressive) \u00b7 CD34+ \u00b7 COL1A1::PDGFB',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Dermal / subcutaneous honeycomb infiltration', state: ctx.isRP ? -1 : (ctx.depth.some((d) => d === 'Dermis' || d === 'Subcutis') ? 1 : 0) },
          { label: 'Storiform uniform spindle pattern', state: patState('Spindle cell — storiform / haemangiopericytic') },
          { label: 'Diffuse CD34 +', state: markerState('CD34', true) },
          {
            label: 'COL1A1::PDGFB fusion / STAT6 \u2212',
            state: fusion === 'COL1A1::PDGFB fusion detected' ? 1 : (ihc.isPos('STAT6') ? -1 : (ihc.isNeg('STAT6') ? 1 : 0)),
          },
        ],
      },
      {
        entity: 'Desmoid-type fibromatosis',
        gradeLabel: 'Intermediate (locally aggressive) \u00b7 Nuclear Beta-catenin / CTNNB1',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Long sweeping myofibroblastic fascicles', state: patState('Spindle cell — fascicular / herringbone') },
          { label: 'Nuclear Beta-catenin +', state: markerState('Beta-catenin', true) },
          { label: 'CTNNB1 mutation', state: fusionState('CTNNB1 mutation detected') },
          { label: 'CD34 & STAT6 negative', state: ihc.isPos('STAT6') ? -1 : (ihc.isNeg('CD34') || ihc.isNeg('STAT6') ? 1 : 0) },
        ],
      },
      {
        entity: 'Inflammatory myofibroblastic tumour',
        gradeLabel: 'Intermediate (rarely metastasising) \u00b7 ALK / ROS1 rearrangement',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Myofibroblastic spindle cells + lymphoplasmacytic stroma', state: patState('Spindle cell — fascicular / herringbone', 'Spindle cell — storiform / haemangiopericytic') },
          { label: 'ALK + (~50\u201360%)', state: ihc.isPos('ALK') ? 1 : 0 },
          { label: 'SMA +', state: ihc.isPos('SMA') ? 1 : 0 },
          { label: 'ALK rearrangement', state: fusionState('ALK rearrangement detected') },
        ],
      },
      {
        entity: MFS,
        gradeLabel: 'FNCLCC Diff 2 \u00b7 Multinodular myxoid curvilinear vessels',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Undifferentiated pleomorphic sarcoma (UPS) & myxofibrosarcoma' },
        criteria: [
          { label: 'Myxoid / pleomorphic curvilinear pattern', state: patState('Myxoid', 'Pleomorphic') },
          { label: 'MDM2 non-amplified (excludes myxoid DDLPS)', state: mdm2State(false) },
          { label: 'MUC4 & DDIT3 negative', state: ihc.isPos('MUC4') || ihc.isPos('DDIT3') ? -1 : (ihc.isNeg('MUC4') && ddit3State(false) === 1 ? 1 : (ihc.isNeg('MUC4') ? 1 : 0)) },
        ],
      },
    ],
    muscle_nerve_synovial: [
      {
        entity: LMS,
        gradeLabel: 'FNCLCC Diff 2 (conventional) / Diff 3 (pleomorphic)',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Leiomyosarcoma' },
        criteria: [
          { label: 'Intersecting eosinophilic spindle fascicles', state: patState('Spindle cell — fascicular / herringbone', 'Pleomorphic') },
          {
            label: 'SMA + with Desmin + and/or Caldesmon +',
            state: (ihc.isPos('SMA') && (ihc.isPos('Desmin') || ihc.isPos('Caldesmon'))) || (ihc.isPos('Desmin') && ihc.isPos('Caldesmon'))
              ? 1
              : (ihc.isNeg('SMA') && ihc.isNeg('Desmin') && ihc.isNeg('Caldesmon') ? -1 : 0),
          },
          {
            label: 'CD117 & DOG1 negative (excludes GIST)',
            state: ihc.isPos('CD117') && ihc.isPos('DOG1') ? -1 : (ihc.isNeg('CD117') || ihc.isNeg('DOG1') ? 1 : 0),
          },
          { label: 'Myogenin / MyoD1 negative', state: ihc.isPos('Myogenin') || ihc.isPos('MyoD1') ? -1 : (ihc.isNeg('Myogenin') ? 1 : 0) },
        ],
      },
      {
        entity: SYNOVIAL,
        gradeLabel: 'FNCLCC Diff 3 \u00b7 SS18-SSX+ / SS18::SSX rearrangement',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Synovial sarcoma (monophasic & biphasic; SS18::SSX)' },
        criteria: [
          { label: 'Monomorphic spindle fascicles or biphasic glands', state: patState('Spindle cell — fascicular / herringbone', 'Spindle cell — storiform / haemangiopericytic', 'Small round blue cell') },
          { label: 'SS18-SSX fusion-specific IHC +', state: markerState('SS18-SSX', true) },
          { label: 'Patchy/glandular EMA or AE1/AE3 +', state: ihc.isPos('EMA') || ihc.isPos('AE1/AE3') ? 1 : 0 },
          { label: 'SS18::SSX rearrangement', state: fusionState('SS18::SSX rearrangement detected') },
        ],
      },
      {
        entity: 'Malignant peripheral nerve sheath tumour, NOS',
        gradeLabel: 'FNCLCC Diff 2 / 3 \u00b7 Marbled herringbone + H3K27me3 loss',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Malignant peripheral nerve sheath tumour (MPNST) & angiosarcoma' },
        criteria: [
          { label: 'Alternating cellular/hypocellular herringbone fascicles', state: patState('Spindle cell — fascicular / herringbone', 'Myxoid') },
          { label: 'Complete loss of nuclear H3K27me3', state: ihc.isCompleteLoss('H3K27me3') ? 1 : 0 },
          {
            label: 'Patchy/focal or negative SOX10 & S100',
            state: ihc.isDiffusePos('SOX10') && ihc.isDiffusePos('S100') && ihc.isRetained('H3K27me3')
              ? -1
              : (ihc.isFocalPos('SOX10') || ihc.isFocalPos('S100') || ihc.isNeg('SOX10') ? 1 : 0),
          },
          { label: 'SS18-SSX negative', state: ihc.isPos('SS18-SSX') ? -1 : (ihc.isNeg('SS18-SSX') ? 1 : 0) },
        ],
      },
      {
        entity: 'Spindle cell / sclerosing rhabdomyosarcoma, NOS',
        gradeLabel: 'FNCLCC Diff 3 \u00b7 Strong MyoD1+ (+/- MYOD1 p.L122R)',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Spindle fascicles / pseudovascular sclerosing stroma', state: patState('Spindle cell — fascicular / herringbone') },
          { label: 'Strong nuclear MyoD1 +', state: markerState('MyoD1', true) },
          { label: 'Desmin &/or Myogenin +', state: ihc.isPos('Desmin') || ihc.isPos('Myogenin') ? 1 : (ihc.isNeg('Desmin') && ihc.isNeg('Myogenin') ? -1 : 0) },
          { label: 'MYOD1 p.L122R mutation', state: fusionState('MYOD1 p.L122R mutation detected') },
        ],
      },
    ],
    epithelioid_vascular: [
      {
        entity: 'Angiosarcoma, NOS',
        gradeLabel: 'CAP Not graded (clinically high-grade) \u00b7 ERG & CD31+',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Malignant peripheral nerve sheath tumour (MPNST) & angiosarcoma' },
        criteria: [
          { label: 'Anastomosing vasoformative channels / epithelioid sheets', state: patState('Vascular / vasoformative', 'Epithelioid / rhabdoid') },
          {
            label: 'ERG & CD31 endothelial positivity',
            state: ihc.isPos('ERG') || ihc.isPos('CD31') ? 1 : (ihc.isNeg('ERG') && ihc.isNeg('CD31') ? -1 : 0),
          },
          { label: 'HHV8 negative (excludes Kaposi)', state: ihc.isPos('HHV8') ? -1 : (ihc.isNeg('HHV8') ? 1 : 0) },
          {
            label: 'Lacks WWTR1::CAMTA1 / YAP1::TFE3 EHE fusion',
            state: ['WWTR1::CAMTA1 fusion detected', 'YAP1::TFE3 fusion detected'].includes(fusion) ? -1 : 0,
          },
        ],
      },
      {
        entity: 'Epithelioid haemangioendothelioma, NOS',
        gradeLabel: 'Myxohyaline cords / blister cells \u00b7 WWTR1::CAMTA1 or YAP1::TFE3',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Malignant peripheral nerve sheath tumour (MPNST) & angiosarcoma' },
        criteria: [
          { label: 'Epithelioid cords in myxohyaline stroma', state: patState('Epithelioid / rhabdoid', 'Vascular / vasoformative') },
          {
            label: 'ERG & CD31 +',
            state: ihc.isPos('ERG') || ihc.isPos('CD31') ? 1 : (ihc.isNeg('ERG') && ihc.isNeg('CD31') ? -1 : 0),
          },
          { label: 'WWTR1::CAMTA1 or YAP1::TFE3 fusion', state: fusionState('WWTR1::CAMTA1 fusion detected', 'YAP1::TFE3 fusion detected') },
        ],
      },
      {
        entity: 'Kaposi sarcoma',
        gradeLabel: 'CAP Not staged \u00b7 Slit-like spindle vessels + HHV8 (LANA-1)+',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Vascular slit-like spindle channels & plasma cells', state: patState('Vascular / vasoformative', 'Spindle cell — fascicular / herringbone') },
          { label: 'Nuclear HHV8 +', state: markerState('HHV8', true) },
          { label: 'CD31 / CD34 / ERG +', state: ihc.isPos('CD31') || ihc.isPos('CD34') || ihc.isPos('ERG') ? 1 : 0 },
        ],
      },
      {
        entity: 'Epithelioid sarcoma, distal (classic) type',
        gradeLabel: 'CAP Not graded \u00b7 Complete INI1 (SMARCB1) nuclear loss',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Epithelioid / pseudogranulomatous necrobiotic nodules', state: patState('Epithelioid / rhabdoid') },
          { label: 'Loss of nuclear INI1 expression', state: lossState('INI1') },
          { label: 'AE1/AE3 &/or EMA +', state: ihc.isPos('AE1/AE3') || ihc.isPos('EMA') ? 1 : 0 },
          { label: 'CD34 + (~50\u201360%, distinguishes from carcinoma)', state: ihc.isPos('CD34') ? 1 : 0 },
        ],
      },
      {
        entity: 'Alveolar soft part sarcoma',
        gradeLabel: 'CAP Not graded \u00b7 Pseudoalveolar nests \u00b7 ASPSCR1::TFE3',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Organoid / pseudoalveolar eosinophilic nests', state: patState('Epithelioid / rhabdoid') },
          { label: 'Diffuse Cathepsin K +', state: markerState('Cathepsin K', true) },
          { label: 'ASPSCR1::TFE3 fusion', state: fusionState('ASPSCR1::TFE3 fusion detected') },
          { label: 'SOX10, S100 & AE1/AE3 negative', state: ihc.isPos('SOX10') || ihc.isPos('AE1/AE3') ? -1 : (ihc.isNeg('SOX10') || ihc.isNeg('AE1/AE3') ? 1 : 0) },
        ],
      },
      {
        entity: 'Clear cell sarcoma of soft tissue',
        gradeLabel: 'CAP Not graded \u00b7 SOX10/S100+ \u00b7 EWSR1::ATF1 / CREB1',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Nested epithelioid/fusiform cells + wreath giant cells', state: patState('Epithelioid / rhabdoid') },
          {
            label: 'SOX10 & S100 +',
            state: ihc.isPos('SOX10') || ihc.isPos('S100') ? 1 : (ihc.isNeg('SOX10') && ihc.isNeg('S100') ? -1 : 0),
          },
          { label: 'EWSR1::ATF1 / CREB1 rearrangement (excludes melanoma)', state: fusionState('EWSR1::ATF1 / CREB1 rearrangement detected') },
        ],
      },
    ],
    round_pleomorphic: [
      {
        entity: 'Alveolar rhabdomyosarcoma',
        gradeLabel: 'High grade by definition \u00b7 Diffuse Myogenin+ \u00b7 PAX3/7::FOXO1',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Small round blue cell / pseudoalveolar nests', state: patState('Small round blue cell') },
          {
            label: 'Diffuse strong Myogenin (>50%) & MyoD1 +',
            state: ihc.isDiffusePos('Myogenin') ? 1 : (ihc.isNeg('Myogenin') && ihc.isNeg('MyoD1') ? -1 : 0),
          },
          { label: 'Desmin +', state: markerState('Desmin', true) },
          { label: 'PAX3::FOXO1 / PAX7::FOXO1 fusion', state: fusionState('PAX3::FOXO1 / PAX7::FOXO1 fusion detected') },
        ],
      },
      {
        entity: 'Embryonal rhabdomyosarcoma',
        gradeLabel: 'FNCLCC Diff 3 \u00b7 Patchy Myogenin+ \u00b7 FOXO1 fusion negative',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Alternating cellular/myxoid round-to-strap cells', state: patState('Small round blue cell', 'Myxoid') },
          {
            label: 'Desmin + with patchy/focal Myogenin & MyoD1',
            state: ihc.isFocalPos('Myogenin') || (ihc.isPos('Desmin') && ihc.isPos('MyoD1'))
              ? 1
              : (ihc.isNeg('Desmin') && ihc.isNeg('Myogenin') && ihc.isNeg('MyoD1') ? -1 : 0),
          },
          {
            label: 'Lacks PAX3/7::FOXO1 fusion',
            state: fusion === 'PAX3::FOXO1 / PAX7::FOXO1 fusion detected' ? -1 : (fusion === 'No diagnostic gene fusion detected' ? 1 : 0),
          },
        ],
      },
      {
        entity: 'Extraskeletal Ewing sarcoma',
        gradeLabel: 'FNCLCC Diff 3 \u00b7 Crisp membranous CD99+ \u00b7 EWSR1::FLI1 / ERG',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Uniform small round blue cell sheets', state: patState('Small round blue cell') },
          { label: 'Crisp diffuse membranous CD99 +', state: markerState('CD99', false) },
          { label: 'EWSR1::FLI1 / ERG rearrangement', state: fusionState('EWSR1::FLI1 / ERG rearrangement detected') },
          {
            label: 'Myogenin, MyoD1 & WT1 negative',
            state: ihc.isPos('Myogenin') || ihc.isPos('MyoD1') ? -1 : (ihc.isNeg('Myogenin') || ihc.isNeg('WT1') ? 1 : 0),
          },
        ],
      },
      {
        entity: 'Desmoplastic small round cell tumour',
        gradeLabel: 'High grade by definition \u00b7 CAP Not staged \u00b7 EWSR1::WT1',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Round-cell nests in desmoplastic stroma', state: patState('Small round blue cell') || (ctx.isRP || [S.SITE.ABD, S.SITE.THX].includes(v.siteGroup) ? 1 : 0) },
          {
            label: 'Polyphenotypic AE1/AE3+, dot-like Desmin+ & WT1+',
            state: [ihc.isPos('AE1/AE3'), ihc.isPos('Desmin'), ihc.isPos('WT1')].filter(Boolean).length >= 2
              ? 1
              : (ihc.isNeg('Desmin') && ihc.isNeg('WT1') ? -1 : 0),
          },
          { label: 'EWSR1::WT1 fusion', state: fusionState('EWSR1::WT1 fusion detected') },
        ],
      },
      {
        entity: 'CIC-rearranged sarcoma',
        gradeLabel: 'Round cell with focal pleomorphism/nucleoli \u00b7 CIC::DUX4',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Round cell pattern (patchy CD99)', state: patState('Small round blue cell') },
          { label: 'Nuclear WT1 + (+/- BCOR)', state: markerState('WT1', true) },
          { label: 'CIC::DUX4 rearrangement', state: fusionState('CIC::DUX4 rearrangement detected') },
        ],
      },
      {
        entity: 'Sarcoma with BCOR genetic alterations',
        gradeLabel: 'Round / spindle myxoid sarcoma \u00b7 BCOR rearrangement / ITD',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Small round / uniform spindle pattern', state: patState('Small round blue cell', 'Spindle cell — fascicular / herringbone') },
          { label: 'Strong diffuse nuclear BCOR +', state: markerState('BCOR', true) },
          { label: 'BCOR rearrangement / ITD', state: fusionState('BCOR rearrangement / internal tandem duplication detected') },
        ],
      },
      {
        entity: 'Extrarenal rhabdoid tumour',
        gradeLabel: 'FNCLCC Diff 3 \u00b7 Rhabdoid inclusions + INI1 / SMARCA4 loss',
        atlasTarget: { fieldId: 'histType' },
        criteria: [
          { label: 'Rhabdoid / discohesive polygonal cells', state: patState('Epithelioid / rhabdoid', 'Small round blue cell') },
          {
            label: 'Loss of nuclear INI1 (or SMARCA4)',
            state: ihc.isLost('INI1') || ihc.isLost('SMARCA4') ? 1 : (ihc.isRetained('INI1') ? -1 : 0),
          },
          { label: 'AE1/AE3 / EMA polyphenotypic positivity', state: ihc.isPos('AE1/AE3') || ihc.isPos('EMA') ? 1 : 0 },
        ],
      },
      {
        entity: UPS,
        gradeLabel: 'FNCLCC Diff 3 \u00b7 Diagnosis of exclusion (MDM2 & lineage IHC negative)',
        atlasTarget: { fieldId: 'histType', groupHeading: 'Undifferentiated pleomorphic sarcoma (UPS) & myxofibrosarcoma' },
        criteria: [
          { label: 'High-grade pleomorphic pattern', state: patState('Pleomorphic') },
          { label: 'MDM2 amplification excluded', state: mdm2State(false) },
          {
            label: 'Specific lineage surrogates negative',
            state: ['STAT6', 'MUC4', 'SS18-SSX', 'Myogenin', 'MyoD1', 'HHV8', 'ERG', 'Caldesmon'].some((m) => ihc.isDiffusePos(m))
              ? -1
              : (['Desmin', 'S100', 'SOX10', 'AE1/AE3', 'ERG', 'Caldesmon', 'STAT6', 'SS18-SSX'].filter((m) => ihc.isNeg(m)).length >= 2 || ihc.mdm2IhcNeg ? 1 : 0),
          },
          {
            label: 'No defining translocation',
            state: fusion === 'No diagnostic gene fusion detected'
              ? 1
              : (fusion !== 'Not performed' && fusion !== 'Pending' ? -1 : 0),
          },
        ],
      },
    ],
  };

  const list = ALL[groupId] || ALL.adipocytic;
  return list.map((card) => ({
    ...card,
    isSelected: str(v.histType) === card.entity,
    chooseLabel: 'Choose entity',
    choosePatch: { histType: card.entity },
  }));
}

/**
 * Pure derivation of the 4 Funnel Gates, FNCLCC / Demicco SFT risk, AJCC 8th pTNM,
 * Discriminator Matrix cards, and Queue Hold recommendations for `soft_tissue_sarcoma`.
 */
export function deriveSoftTissue(values = {}) {
  const v = values || {};
  const ctx = siteContextInfo(v);
  const ihc = readStIhc(v);
  const effectivePattern = inferMorphPattern(v);
  const suggestedEntity = str(v.histType) ? '' : suggestEntityFromFindings(v, effectivePattern, ihc, ctx);
  const activeEntity = str(v.histType) || suggestedEntity;
  const matchedMatrixGroup = matchMatrixGroupId(v, effectivePattern);

  // ---------- Gate 1: Site Group, Depth & Size Context ----------
  const st = staging({ values: v });
  const exemptInfo = isStagingExempt(v);
  const extentDone = [S.SITE.HN, S.SITE.ORBIT].includes(ctx.siteGroup)
    ? Boolean(ctx.siteGroup === S.SITE.HN ? v.hnInvasion : v.orbitExtent)
    : ([S.SITE.ABD, S.SITE.THX].includes(ctx.siteGroup) ? Boolean(v.visceralExtent) : true);
  const sizeOrVisceralDone = [S.SITE.ABD, S.SITE.THX].includes(ctx.siteGroup)
    ? Boolean(v.visceralExtent)
    : ctx.mm !== null;
  const gate1Settled = Boolean(ctx.siteGroup) && sizeOrVisceralDone && extentDone;

  const altVsWdlpsHint = ctx.isWdSite
    ? 'CAP Note D: retroperitoneal/groin/mediastinal/paratesticular site -> name MDM2-amplified well-differentiated adipocytic tumours Well-differentiated liposarcoma (WDLPS), not ALT.'
    : (ctx.isSuperficialOnly
      ? 'CAP Note D: superficial dermal/subcutaneous limb or trunk site -> name MDM2-amplified well-differentiated adipocytic tumours Atypical lipomatous tumour (ALT; CAP Not staged).'
      : 'CAP Note D: superficial limb/trunk MDM2-amplified tumours -> ALT; retroperitoneum, groin, mediastinum or paratesticular -> WDLPS.');

  const gate1SummaryBits = [
    ctx.siteGroup ? `${ctx.siteGroup}${ctx.site ? ` (${ctx.site})` : ''}` : 'Site group not yet selected',
    ctx.mm !== null ? `Size ${ctx.mm} mm (${st.T})` : 'Size pending',
    ctx.depth.length ? `Depth: ${ctx.depth.join(', ')}` : 'Depth not ticked',
  ];

  const gate1 = {
    id: 'context',
    title: 'Gate 1 \u00b7 Site Group, Depth & Size Context',
    state: gate1Settled ? 'settled' : 'next',
    summary: `${gate1SummaryBits.join(' \u00b7 ')}. ${altVsWdlpsHint}`,
    rule: 'CAP Note D & AJCC 8th: Trunk/extremities & retroperitoneum pT cut-offs 50 / 100 / 150 mm (head & neck 20 / 40 mm + T4a/b invasion; visceral by extent; orbit 20 mm + invasion). Name MDM2-amplified well-differentiated adipocytic tumours ALT in superficial limb/trunk sites and WDLPS in retroperitoneum, groin, mediastinum or paratesticular sites.',
    quickField: 'siteGroup',
    jumpField: 'siteGroup',
    quickPills: [
      makeDepthPill(v, 'Subcutis', 'Subcutis (superficial)', 'Toggle Subcutis depth (favours ALT over WDLPS in extremities/trunk)'),
      makeDepthPill(v, 'Skeletal muscle, intramuscular', 'Intramuscular (deep)', 'Toggle Skeletal muscle, intramuscular depth'),
      makeFieldPill(v, 'siteGroup', S.SITE.RP, '', 'Retroperitoneum', 'Set AJCC site group to Retroperitoneum'),
    ],
    source: SRC.cap,
  };

  // ---------- Gate 2: Dominant Cytomorphological Pattern ----------
  const gate2Settled = Boolean(str(v.morphPattern) || str(v.histType));
  const gate2 = {
    id: 'pattern',
    title: 'Gate 2 \u00b7 Dominant Cytomorphological Pattern',
    state: gate2Settled ? 'settled' : 'next',
    summary: str(v.morphPattern)
      ? `Working pattern: ${v.morphPattern}${v.histType ? ` \u00b7 Active type: ${v.histType}` : (suggestedEntity ? ` \u00b7 Favours: ${suggestedEntity}` : '')}.`
      : (v.histType
        ? `Inferred from ${v.histType}: ${effectivePattern || 'Unclassified sarcoma pattern'}.`
        : 'Select the dominant H&E cytomorphological pattern to tailor QMH surrogate IHC, translocation pills, and Discriminator Matrix ranking.'),
    rule: 'WHO 5e morphological entry points: Adipocytic, Spindle (fascicular/herringbone vs storiform/HPC-like), Myxoid, Epithelioid/rhabdoid, Small round blue cell, Vascular/vasoformative, or Pleomorphic (exclusion screen).',
    quickField: 'morphPattern',
    jumpField: 'morphPattern',
    atlasTarget: patternAtlasTarget(effectivePattern, v.histType),
    source: SRC.who5,
  };

  // ---------- Gate 3: QMH Lineage Surrogate IHC & Translocation Gate ----------
  const g3 = buildGate3Config(v, effectivePattern, ihc, ctx);
  const gate3 = {
    id: 'lineage',
    title: 'Gate 3 \u00b7 QMH Lineage Surrogate IHC & Translocation Gate',
    state: g3.settled ? 'settled' : 'next',
    summary: g3.summary,
    rule: g3.rule,
    quickPills: g3.quickPills,
    jumpField: g3.jumpField,
    atlasTarget: patternAtlasTarget(effectivePattern, v.histType),
    source: effectivePattern === 'Adipocytic / lipomatous' ? SRC.who6 : SRC.who5,
  };

  // ---------- Gate 4: Live FNCLCC Grading / SFT Demicco Risk & AJCC 8th Staging ----------
  const isSftMode = activeEntity === 'Solitary fibrous tumour';
  const fn = S.fnclcc(v);
  const demicco = demiccoRisk(v);
  const stageGrp = S.stageGroup(st.T, st.N, st.M, v);

  let gate4 = null;
  let gradeBadge = '';

  if (isSftMode) {
    const sftSettled = demicco.complete;
    gradeBadge = demicco.complete ? `Demicco ${demicco.risk} (${demicco.score}/7)` : 'Demicco risk pending';
    const missNames = demicco.missing.map(([l]) => l);
    const sftQuickField = demicco.missing.some(([, fid]) => fid === 'patientAge')
      ? 'patientAge'
      : 'necrosis';

    gate4 = {
      id: 'grading_staging',
      title: 'Gate 4 \u00b7 Modified Demicco SFT Risk (0\u20137) & CAP Staging Exemption',
      state: sftSettled ? 'settled' : 'next',
      summary: demicco.complete
        ? `Modified Demicco 4-variable metastasis risk: ${demicco.score}/7 (${demicco.risk} risk — age ${demicco.components.age}, size ${demicco.components.size}, mitoses ${demicco.components.mitotic}, necrosis ${demicco.components.necrosis}). CAP Note G: FNCLCC Not graded; CAP Note F: AJCC TNM staging not clinically relevant.`
        : `Modified Demicco SFT risk incomplete — record ${missNames.join(', ')} (CAP Note G: FNCLCC Not graded; CAP Note F: NOT_STAGED).`,
      rule: 'Modified Demicco SFT score (0\u20137): Age (<55=0, >=55=1) + Size (<5 cm=0, 5\u2013<10=1, 10\u2013<15=2, >=15=3) + Mitoses/10 HPF (0=0, 1\u20133=1, >=4=2) + Necrosis (<10%=0, >=10%=1) -> Low 0\u20133, Intermediate 4\u20135, High 6\u20137.',
      quickField: sftQuickField,
      alwaysShowQuickField: true,
      jumpField: demicco.missing[0]?.[1] || 'patientAge',
      quickPills: [
        {
          id: 'sft_nec_0',
          label: 'Necrosis 0% (score 0)',
          title: 'Record no tumour necrosis (Demicco necrosis score 0)',
          active: v.necrosis === 'No tumour necrosis' || str(v.necrosisPct) === '0',
          patch: { necrosis: 'No tumour necrosis', necrosisPct: '0' },
          getPatch: () => ({ necrosis: 'No tumour necrosis', necrosisPct: '0' }),
          toast: 'Necrosis: 0%',
        },
        {
          id: 'sft_nec_lt10',
          label: 'Necrosis <10% (score 0)',
          title: 'Record <10% tumour necrosis (Demicco necrosis score 0)',
          active: num(v.necrosisPct) !== null && num(v.necrosisPct) > 0 && num(v.necrosisPct) < 10,
          patch: { necrosis: 'Less than 50% tumour necrosis', necrosisPct: '5' },
          getPatch: () => ({ necrosis: 'Less than 50% tumour necrosis', necrosisPct: '5' }),
          toast: 'Necrosis: 5% (<10%)',
        },
        {
          id: 'sft_nec_ge10',
          label: 'Necrosis >=10% (score 1)',
          title: 'Record >=10% tumour necrosis (Demicco necrosis score 1)',
          active: (num(v.necrosisPct) !== null && num(v.necrosisPct) >= 10) || v.necrosis === '50% or more tumour necrosis',
          patch: { necrosis: 'Less than 50% tumour necrosis', necrosisPct: '15' },
          getPatch: () => ({ necrosis: 'Less than 50% tumour necrosis', necrosisPct: '15' }),
          toast: 'Necrosis: 15% (>=10%)',
        },
      ],
      atlasTarget: { fieldId: 'necrosis', groupHeading: 'Spontaneous coagulative tumour necrosis (score 1 <50% vs score 2 >=50%)' },
      source: SRC.cap,
    };
  } else {
    let gradeSummary = '';
    if (fn.mode === 'GX') {
      gradeSummary = 'FNCLCC: Cannot be assessed (GX)';
      gradeBadge = 'GX';
    } else if (fn.mode === 'high by definition') {
      gradeSummary = 'FNCLCC: High grade by definition (CAP Note G; stage group reads G2/G3)';
      gradeBadge = 'High grade (def)';
    } else if (fn.mode === 'not graded') {
      gradeSummary = 'FNCLCC: Not graded (CAP Note G)';
      gradeBadge = 'Not graded';
    } else if (fn.grade) {
      gradeSummary = `FNCLCC Grade ${fn.grade} (total ${fn.total}/8: diff ${fn.diff.score} + mitoses ${fn.mitotic.score} + necrosis ${fn.necrosis.score})`;
      gradeBadge = `FNCLCC G${fn.grade}`;
    } else {
      gradeSummary = `FNCLCC incomplete (missing ${fn.missing.map(([l]) => l).join(', ')})`;
    }

    const tnmSummary = exemptInfo.exempt
      ? `${st.tnm} (${exemptInfo.reason})`
      : `${st.tnm}${stageGrp ? ` \u00b7 AJCC 8th Stage ${stageGrp} (Checks ref${st.N === 'NX' ? ', N0 assumed when no node resected' : ''})` : ''}`;

    const gradeDone = fn.mode !== 'fnclcc' || fn.grade !== null;
    const tnmDone = st.T !== 'TX' || exemptInfo.exempt;
    const necMissing = fn.mode === 'fnclcc' && fn.missing.some(([, fid]) => fid === 'necrosis');

    gate4 = {
      id: 'grading_staging',
      title: 'Gate 4 \u00b7 Live FNCLCC Grading & AJCC 8th Staging',
      state: (gradeDone && tnmDone) ? 'settled' : 'next',
      summary: `${gradeSummary} \u2014 ${tnmSummary}.`,
      rule: 'QMH / CAP FNCLCC: Diff (1\u20133) + Mitoses (10 HPF 22 mm: <14=1, 14\u201328=2, >28=3; per mm\u00b2: 0\u20135=1, 6\u201311=2, >11=3) + Necrosis (none=0, <50%=1, >=50%=2) -> Sum 2\u20133 Grade 1, 4\u20135 Grade 2, 6\u20138 Grade 3. Stage group (IA\u2013IV) is surfaced in Checks only (never printed).',
      quickField: 'necrosis',
      alwaysShowQuickField: !gradeDone,
      jumpField: fn.missing[0]?.[1] || 'mitoticCount',
      quickPills: [
        {
          id: 'mit_s1',
          label: 'Mitoses <14 (score 1)',
          title: 'Set mitotic count to 5 per 10 HPF (QMH FNCLCC score 1)',
          active: fn.mitotic?.score === 1,
          patch: { mitoticCount: '5', mitoticUnit: S.MITOTIC_UNITS[0] },
          getPatch: () => ({ mitoticCount: '5', mitoticUnit: S.MITOTIC_UNITS[0] }),
          toast: 'Mitotic score 1',
        },
        {
          id: 'mit_s2',
          label: 'Mitoses 14\u201328 (score 2)',
          title: 'Set mitotic count to 18 per 10 HPF (QMH FNCLCC score 2)',
          active: fn.mitotic?.score === 2,
          patch: { mitoticCount: '18', mitoticUnit: S.MITOTIC_UNITS[0] },
          getPatch: () => ({ mitoticCount: '18', mitoticUnit: S.MITOTIC_UNITS[0] }),
          toast: 'Mitotic score 2',
        },
        {
          id: 'mit_s3',
          label: 'Mitoses >28 (score 3)',
          title: 'Set mitotic count to 32 per 10 HPF (QMH FNCLCC score 3)',
          active: fn.mitotic?.score === 3,
          patch: { mitoticCount: '32', mitoticUnit: S.MITOTIC_UNITS[0] },
          getPatch: () => ({ mitoticCount: '32', mitoticUnit: S.MITOTIC_UNITS[0] }),
          toast: 'Mitotic score 3',
        },
      ],
      atlasTarget: necMissing
        ? { fieldId: 'necrosis', groupHeading: 'Spontaneous coagulative tumour necrosis (score 1 <50% vs score 2 >=50%)' }
        : { fieldId: 'gradeMode', groupHeading: 'Tumour differentiation score (1, 2 or 3)' },
      source: SRC.qmh,
    };
  }

  const funnelSteps = [gate1, gate2, gate3, gate4];

  // ---------- Recommendations & Footer Summary ----------
  const { recommendedIhc, recommendedMol } = computeRecommendations(v, effectivePattern, ihc, ctx);
  const nextBits = [];
  if (recommendedIhc.length) nextBits.push(`QMH IHC: ${recommendedIhc.slice(0, 6).join(', ')}${recommendedIhc.length > 6 ? '\u2026' : ''}`);
  if (recommendedMol.length) nextBits.push(`Molecular: ${recommendedMol.join(', ')}`);
  if (!nextBits.length) {
    if (!str(v.histType)) nextBits.push('Choose WHO 5e histologic type in Matrix or form');
    else if (isSftMode && !demicco.complete) nextBits.push(`Record ${demicco.missing.map(([l]) => l).join(', ')} for Demicco SFT risk`);
    else if (!isSftMode && fn.mode === 'fnclcc' && !fn.grade) nextBits.push(`Record ${fn.missing.map(([l]) => l).join(', ')} for FNCLCC grade`);
  }
  const nextTest = nextBits.join(' \u00b7 ');

  const headlineParts = [];
  if (str(v.histType)) headlineParts.push(str(v.histType));
  else if (suggestedEntity) headlineParts.push(`Favours ${suggestedEntity}`);
  else if (effectivePattern) headlineParts.push(effectivePattern);

  if (gradeBadge) headlineParts.push(gradeBadge);
  if (st.T !== 'TX' && !exemptInfo.exempt) {
    headlineParts.push(stageGrp ? `${st.tnm} (Stage ${stageGrp} ref)` : st.tnm);
  } else if (exemptInfo.exempt && str(v.histType)) {
    headlineParts.push('CAP Not staged');
  }

  const derivationBasis = isSftMode && demicco.complete
    ? `Demicco ${demicco.score}/7 (${demicco.risk} risk) \u00b7 CAP Not staged`
    : `All WHO 5e lineage, FNCLCC & AJCC 8th (${st.tnm}) gates settled`;

  return {
    effectivePattern,
    explicitEntity: str(v.histType),
    suggestedEntity,
    effectiveEntity: str(v.histType) || suggestedEntity,
    matchedMatrixGroup,
    ihc,
    siteContext: ctx,
    fnclcc: fn,
    demicco,
    tnm: st,
    stageGroup: stageGrp,
    stagingExempt: exemptInfo.exempt,
    stagingExemptReason: exemptInfo.reason,
    gradeBadge,
    funnelSteps,
    discriminatorCards: buildSoftTissueMatrixCards(matchedMatrixGroup, v, ihc, ctx),
    recommendedIhc,
    recommendedSpecial: [],
    recommendedMol,
    headline: headlineParts.length ? headlineParts.join(' \u00b7 ') : 'Awaiting pattern, lineage IHC & grading gates',
    nextTest,
    derivationBasis,
  };
}

/**
 * Build the normalised `view` model consumed by `src/algodrawer.js` (`renderAlgoDrawer`).
 */
export function buildSoftTissueAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveSoftTissue(v);

  const contextPills = [];
  if (d.siteContext.siteGroup && d.siteContext.siteGroup !== S.SITE.NS) contextPills.push(d.siteContext.siteGroup);
  if (d.siteContext.mm !== null) contextPills.push(`${d.siteContext.mm} mm`);
  if (d.gradeBadge) contextPills.push(d.gradeBadge);
  if (d.tnm?.T && d.tnm.T !== 'TX' && !d.stagingExempt) contextPills.push(d.tnm.tnm);

  const groupIds = SOFTTISSUE_MATRIX_GROUPS.map((g) => g.id);
  const requestedGroup = drawerState.matrixGroup || drawerState.matrixFamily || '';
  const activeMatrixGroup = groupIds.includes(requestedGroup) ? requestedGroup : d.matchedMatrixGroup;

  const matrixCards = activeMatrixGroup === d.matchedMatrixGroup
    ? d.discriminatorCards
    : buildSoftTissueMatrixCards(activeMatrixGroup, v, d.ihc, d.siteContext);

  const hasOverride = Boolean(str(v.tnmOverride) || str(v.gradeMode));

  const patchOnHold = {};
  if (d.recommendedMol.includes('MDM2 FISH') && (!v.mdm2 || v.mdm2 === 'Not performed')) {
    patchOnHold.mdm2 = 'Pending';
  }
  if (d.recommendedMol.includes('DDIT3 FISH') && (!v.ddit3 || v.ddit3 === 'Not performed')) {
    patchOnHold.ddit3 = 'Pending';
  }
  if (d.recommendedMol.some((m) => /Fusion NGS/i.test(m)) && (!v.fusionStudy || v.fusionStudy === 'Not performed')) {
    patchOnHold.fusionStudy = 'Pending';
  }

  const stripPills = [];
  if (d.gradeBadge) stripPills.push({ text: d.gradeBadge, cls: 'cns-grade-pill' });
  if (d.tnm?.T && d.tnm.T !== 'TX' && !d.stagingExempt) {
    stripPills.push({ text: d.tnm.tnm, cls: 'cns-comp-pill' });
  }

  return {
    rawDerivation: d,
    badge: 'WHO 5e / FNCLCC Sarcoma',
    title: d.explicitEntity || d.effectivePattern || 'Soft tissue sarcoma diagnostic funnel',
    contextPills,
    stripAriaLabel: 'WHO 5e soft tissue sarcoma algorithmic summary',
    stripTitle: d.explicitEntity || d.suggestedEntity || d.effectivePattern || 'Soft tissue sarcoma (select working pattern)',
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: SOFTTISSUE_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.title,
      matched: grp.id === d.matchedMatrixGroup,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: d.explicitEntity === 'Solitary fibrous tumour'
        ? 'WHO 5e / Modified Demicco Risk'
        : 'WHO 5e / FNCLCC / AJCC 8th Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride,
      overrideBadge: str(v.tnmOverride) ? 'pTNM override' : 'Grade mode override',
      clearLabel: 'Auto-derive',
      clearTitle: 'Clear manual grade mode and pTNM overrides',
      clearPatch: {
        gradeMode: '',
        diffScore: '',
        diffScoreOther: '',
        tnmOverride: '',
        tnmOverrideReason: '',
      },
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: `Put part on Hold and queue recommended QMH IHC (${d.recommendedIhc.join(', ') || 'none'}) & molecular studies (${d.recommendedMol.join(', ') || 'none'})`,
        recommendedIhc: d.recommendedIhc,
        recommendedSpecial: [],
        recommendedMol: d.recommendedMol,
        patchOnHold,
      },
    },
  };
}

/**
 * Render the Layout-B Slide-over Algorithm Drawer for `soft_tissue_sarcoma`.
 */
export function renderSoftTissueAlgoDrawer(container, ctx = {}) {
  const view = ctx.view || buildSoftTissueAlgoView(ctx.part?.values || {}, ctx.drawerState || {});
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
