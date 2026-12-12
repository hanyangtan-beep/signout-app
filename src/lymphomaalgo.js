/**
 * Pure, zero-DOM WHO-HAEM5 / ICC Nodal Lymphoma & Reactive Lymphadenopathy
 * Diagnostic Algorithm Engine & Layout-B Slide-over Drawer Adapter (`lymphoma_node`).
 *
 * Reuses entity lists, marker definitions, Hans cell-of-origin logic, MYC/BCL2
 * dual-expressor cut-offs, and follicular centroblast grading directly from
 * `generators/lymphoma_node.js` so the algorithmic workstation and printed
 * synoptic report never drift.
 *
 * Strictly panel-safe vs report-safe: textbook cut-offs, WHO-HAEM5 vs ICC notes,
 * citations, and exclusion rules live only inside the Funnel and Discriminator
 * Matrix — never in released report text.
 */

import {
  DX_GROUPS,
  DX_OPTIONS,
  NON_NEOPLASTIC,
  B_CELL,
  DLBCL,
  DOUBLE_HIT,
  FL,
  CHL,
  NLPHL,
  NTFHL,
  DUAL_DX,
  MIXED,
  MARKERS,
  MARKER_NAMES,
  resultField,
  hansOf,
  cellOfOrigin,
  dualExpressor,
  gradeForCount,
} from '../generators/lymphoma_node.js';
import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export {
  DX_GROUPS,
  DX_OPTIONS,
  MARKERS,
  MARKER_NAMES,
  resolveAtlasTarget,
};

export const TFH_MARKERS = Object.freeze(['PD1', 'ICOS', 'CXCL13', 'CD10', 'BCL6']);

export const SRC = Object.freeze({
  haem5: { label: 'WHO-HAEM5 (2022)', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9214472/' },
  icc: { label: 'ICC Lymphoid (2022)', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9479027/' },
  hans: { label: 'Hans COO (Blood 2004)', url: 'https://pubmed.ncbi.nlm.nih.gov/14504078/' },
  bnli: { label: 'BNLI cHL Grade', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4063617/' },
});

/**
 * Exact illustrated reference targets on `schemas/lymphoma_node.json`.
 */
export const ATLAS_TARGETS = Object.freeze({
  dxReactive: { fieldId: 'dx', groupHeading: 'Reactive follicular hyperplasia & benign lymphadenopathies' },
  dxDlbcl: { fieldId: 'dx', groupHeading: 'Diffuse large B-cell lymphoma, NOS (DLBCL)' },
  dxFl: { fieldId: 'dx', groupHeading: 'Follicular lymphoma (FL)' },
  dxMcl: { fieldId: 'dx', groupHeading: 'Mantle cell lymphoma (MCL)' },
  dxCll: { fieldId: 'dx', groupHeading: 'Chronic lymphocytic leukaemia / small lymphocytic lymphoma (CLL/SLL)' },
  dxBurkitt: { fieldId: 'dx', groupHeading: 'Burkitt lymphoma' },
  dxHodgkin: { fieldId: 'dx', groupHeading: 'Classic Hodgkin lymphoma (cHL) vs NLPHL' },
  dxTcell: { fieldId: 'dx', groupHeading: 'Nodal T-cell lymphomas: AITL & ALCL' },
  flReactive: { fieldId: 'flGrade', groupHeading: 'Reactive follicular hyperplasia (BCL2-negative GCs, polarised Ki-67)' },
  flClassic: { fieldId: 'flGrade', groupHeading: 'Follicular lymphoma Grades 1–2 (classic FL)' },
  flGrade3a: { fieldId: 'flGrade', groupHeading: 'Follicular lymphoma Grade 3A (> 15 centroblasts/HPF with centrocytes)' },
  chlNs: { fieldId: 'chlSubtype', groupHeading: 'Nodular sclerosis cHL (collagen bands & lacunar cells)' },
  chlMc: { fieldId: 'chlSubtype', groupHeading: 'Mixed cellularity cHL (diffuse background, classic RS cells)' },
  chlNlphl: { fieldId: 'chlSubtype', groupHeading: 'Nodular lymphocyte predominant Hodgkin lymphoma (NLPHL)' },
  panelBcl2: { fieldId: 'panel', groupHeading: 'BCL2: reactive germinal centre (negative) vs follicular lymphoma (positive)' },
  panelCyclinD1: { fieldId: 'panel', groupHeading: 'Cyclin D1 in mantle cell lymphoma' },
  panelCd30: { fieldId: 'panel', groupHeading: 'CD30 & CD15 in classic Hodgkin lymphoma and ALCL' },
  panelTfh: { fieldId: 'panel', groupHeading: 'TFH & FDC markers in AITL (PD-1 & CD21)' },
  panelKi67: { fieldId: 'panel', groupHeading: 'Ki-67 proliferation pattern (reactive polarisation vs lymphoma)' },
  cooHans: { fieldId: 'coo', groupHeading: 'Hans algorithm (CD10, BCL6, MUM1 — >= 30% cut-off)' },
  cooBurkitt: { fieldId: 'coo', groupHeading: 'High-grade B-cell / Burkitt differential' },
});

/**
 * 5-group live WHO-HAEM5 Discriminator Matrix families.
 */
export const LYMPHOMA_MATRIX_GROUPS = Object.freeze([
  {
    id: 'large_b',
    label: 'Large & High-Grade B-cell Lymphomas',
    shortLabel: 'Large / High-Grade B',
  },
  {
    id: 'small_b',
    label: 'Small & Follicular B-cell Lymphomas',
    shortLabel: 'Small & Follicular B',
  },
  {
    id: 'hodgkin',
    label: 'Hodgkin Lymphomas & Rich-Background Mimics',
    shortLabel: 'Hodgkin',
  },
  {
    id: 'tnk',
    label: 'Mature & Precursor T- and NK-cell Lymphomas',
    shortLabel: 'T & NK-cell',
  },
  {
    id: 'reactive',
    label: 'Reactive & Tumour-Like Lymphadenopathies',
    shortLabel: 'Reactive & Mimics',
  },
]);

const BRANCH_LABELS = Object.freeze({
  large_b: 'Large & High-Grade B-cell Work-up',
  small_b: 'Small & Follicular B-cell Work-up',
  hodgkin: 'Hodgkin / Reed-Sternberg / LP Work-up',
  tnk: 'T- and NK-cell Lymphoma Work-up',
  reactive: 'Reactive & Tumour-Like Lymphadenopathy Work-up',
});

const SMALL_B_DX = Object.freeze([
  FL,
  'Follicular large B-cell lymphoma',
  'Mantle cell lymphoma',
  'Chronic lymphocytic leukaemia/small lymphocytic lymphoma',
  'Nodal marginal zone lymphoma',
  'Extranodal marginal zone lymphoma of MALT',
  'Lymphoplasmacytic lymphoma',
]);

const SPECIFIC_LARGE_B_DX = Object.freeze([
  'EBV-positive diffuse large B-cell lymphoma',
  DOUBLE_HIT,
  'High-grade B-cell lymphoma, NOS',
  'High-grade B-cell lymphoma with 11q aberrations',
  'Burkitt lymphoma',
  'Plasmablastic lymphoma',
  'B-lymphoblastic leukaemia/lymphoma',
]);

const TNK_DX = Object.freeze(DX_GROUPS.find((g) => g.label === 'T and NK')?.options || []);

// ---------- Pure value & IHC helpers ----------

const str = (x) => String(x ?? '').trim();
const arr = (x) => (Array.isArray(x) ? x : []);
const num = (x) => {
  const s = str(x);
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const int = (x) => {
  const s = str(x);
  if (!s) return null;
  const n = parseInt(s, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * Read a marker's effective result on `v`, returning `''` when absent from `v.panel`.
 */
export function markerResult(v = {}, marker) {
  if (!Array.isArray(v?.panel) || !v.panel.includes(marker)) return '';
  return v[resultField(marker)] || 'Positive';
}

const hasMarker = (v, m) => Array.isArray(v?.panel) && v.panel.includes(m);
const isPos = (v, m) => markerResult(v, m) === 'Positive';
const isWeak = (v, m) => markerResult(v, m) === 'Weak';
const isAnyPos = (v, m) => {
  const r = markerResult(v, m);
  return r === 'Positive' || r === 'Positive (subset)';
};
const isPosOrWeak = (v, m) => {
  const r = markerResult(v, m);
  return r === 'Positive' || r === 'Positive (subset)' || r === 'Weak';
};
const isNeg = (v, m) => markerResult(v, m) === 'Negative';
const isRecorded = (v, m) => {
  const r = markerResult(v, m);
  return Boolean(r) && r !== 'Not assessable';
};

/**
 * Build an atomic patch updating `panel` (in canonical `MARKER_NAMES` order) and `r_<Key>` fields.
 * Accepts either a `{ [marker]: resultOrNull }` map or an array of `[marker, resultOrNull]` pairs.
 * Passing `null`, `undefined`, `false`, or `''` removes the marker from `panel` and restores
 * its `r_<Key>` select to the schema default (`'Positive'`).
 */
export function setMarkersPatch(values = {}, markerMap = {}) {
  const entries = Array.isArray(markerMap)
    ? markerMap
    : Object.entries(markerMap || {});
  const curPanel = Array.isArray(values?.panel) ? values.panel : [];
  const nextSet = new Set(curPanel.filter((m) => MARKER_NAMES.includes(m)));
  const rFields = {};

  for (const pair of entries) {
    if (!Array.isArray(pair) || pair.length < 2) continue;
    const [marker, nextVal] = pair;
    if (!MARKER_NAMES.includes(marker)) continue;
    const rf = resultField(marker);
    if (nextVal === null || nextVal === undefined || nextVal === false || nextVal === '') {
      nextSet.delete(marker);
      rFields[rf] = 'Positive';
    } else {
      nextSet.add(marker);
      rFields[rf] = String(nextVal);
    }
  }

  return {
    panel: MARKER_NAMES.filter((m) => nextSet.has(m)),
    ...rFields,
  };
}

/**
 * Create an atomic toggleable `quickPill` descriptor for `renderAlgoDrawer`.
 * Clicking an active pill removes the marker from `panel`; clicking an inactive
 * pill adds the marker to `panel` and sets `r_<Key>` to `resultVal`.
 */
export function markerPill(v = {}, marker, resultVal, label, opts = {}) {
  const active = markerResult(v, marker) === resultVal;
  const computePatch = (curV) => {
    const curActive = markerResult(curV, marker) === resultVal;
    const base = setMarkersPatch(curV, { [marker]: curActive ? null : resultVal });
    return opts.extraPatch && !curActive ? { ...base, ...opts.extraPatch } : base;
  };
  return {
    id: opts.id || `${marker}:${resultVal}`,
    label,
    title: opts.title || (active
      ? `Clear ${marker} (${resultVal}) from the immunohistochemistry panel`
      : `Record ${marker} as ${resultVal} in the immunohistochemistry panel`),
    active,
    patch: computePatch(v),
    getPatch: computePatch,
    toast: active ? `Cleared ${marker}` : `Recorded ${marker}: ${resultVal}`,
  };
}

/**
 * Filter a list of standard QMH stain names (`src/ihcinventory.js`) down to those
 * not yet recorded on `values`.
 */
function missingQmhStains(v, qmhStains) {
  const out = [];
  for (const stain of qmhStains) {
    if (out.includes(stain)) continue;
    if (stain === 'Ki-67') {
      if (num(v.ki67) === null) out.push(stain);
      continue;
    }
    if (stain === 'EBER ISH') {
      if (!v.eber || v.eber === 'Not performed') out.push(stain);
      continue;
    }
    if (stain === 'c-MYC') {
      if (!hasMarker(v, 'MYC')) out.push(stain);
      continue;
    }
    if (stain === 'BOB.1') {
      if (!hasMarker(v, 'BOB1')) out.push(stain);
      continue;
    }
    if (stain === 'TIA-1') {
      if (!hasMarker(v, 'TIA1')) out.push(stain);
      continue;
    }
    if (stain === 'AE1/AE3') {
      if (!hasMarker(v, 'Cytokeratin (AE1/AE3)')) out.push(stain);
      continue;
    }
    if (!hasMarker(v, stain)) out.push(stain);
  }
  return out;
}

// ---------- Branch detection & algorithmic derivation ----------

function countTfh(v) {
  const pos = TFH_MARKERS.filter((m) => isAnyPos(v, m));
  const neg = TFH_MARKERS.filter((m) => isNeg(v, m));
  const recorded = TFH_MARKERS.filter((m) => isRecorded(v, m));
  return { pos, neg, recorded, count: pos.length };
}

function hasPanB(v) {
  return isPosOrWeak(v, 'CD20')
    || isPos(v, 'PAX5')
    || isAnyPos(v, 'CD79a')
    || (isWeak(v, 'PAX5') && !isAnyPos(v, 'CD30'));
}

function hasBSpecificMarker(v) {
  return hasPanB(v)
    || isAnyPos(v, 'Cyclin D1')
    || isAnyPos(v, 'SOX11')
    || isAnyPos(v, 'LEF1')
    || (isAnyPos(v, 'CD23') && isAnyPos(v, 'CD5'));
}

function hasPanBAllNeg(v) {
  const checked = ['CD20', 'PAX5', 'CD79a'].filter((m) => isRecorded(v, m));
  return checked.length > 0 && checked.every((m) => isNeg(v, m));
}

function hasPanT(v) {
  return isAnyPos(v, 'CD3')
    || isAnyPos(v, 'CD2')
    || isAnyPos(v, 'CD7')
    || (isAnyPos(v, 'CD5') && !hasBSpecificMarker(v) && isNeg(v, 'CD20'));
}

/**
 * Determine which of the 5 diagnostic working branches is active from morphology,
 * immunophenotype, and explicit `dx`.
 */
export function detectLymphomaBranch(v = {}) {
  const dx = str(v.dx);
  const tfh = countTfh(v);
  const cyt = arr(v.cytology);
  const feat = arr(v.features);

  // 1. Explicit non-default WHO-HAEM5 entity selection steers directly to its working branch.
  if (NON_NEOPLASTIC.includes(dx)) return 'reactive';
  if (dx === CHL || dx === NLPHL || dx === 'T-cell/histiocyte-rich large B-cell lymphoma') return 'hodgkin';
  if (TNK_DX.includes(dx)) return 'tnk';
  if (SMALL_B_DX.includes(dx)) return 'small_b';
  if (SPECIFIC_LARGE_B_DX.includes(dx)) return 'large_b';

  // 2. When `dx` is blank, unclassified, or still sitting on the initial schema default (`DLBCL`),
  //    allow positive morphological or immunophenotypic signals from other branches to steer the funnel
  //    unless DLBCL-specific studies are already recorded on a diffuse large B-cell case.
  const lockedDefaultDlbcl = dx === DLBCL && (
    v.fishMYC === 'Rearranged'
    || v.fishBCL2 === 'Rearranged'
    || num(v.mycPct) !== null
    || (str(v.coo) && v.coo !== 'Auto (Hans)')
    || (hasPanB(v) && v.pattern === 'Diffuse' && (v.cellSize === 'Large' || v.cellSize === 'Medium to large')
      && !isAnyPos(v, 'Cyclin D1') && !isAnyPos(v, 'SOX11') && !isAnyPos(v, 'TdT'))
  );
  if (lockedDefaultDlbcl) return 'large_b';

  // Hodgkin / HRS / LP signal
  const hrsCytology = cyt.some((c) => [
    'Hodgkin and Reed-Sternberg cells',
    'Lacunar cells',
    'Mummified cells',
    'LP (popcorn) cells',
  ].includes(c));
  const hodgkinIhc = isAnyPos(v, 'CD30') && (
    isAnyPos(v, 'CD15')
    || isWeak(v, 'PAX5')
    || (isNeg(v, 'CD45') && !isAnyPos(v, 'ALK') && !hasPanT(v))
  );
  const nlphlIhc = (v.cellSize === MIXED || hrsCytology)
    && isAnyPos(v, 'CD20')
    && (isAnyPos(v, 'OCT2') || isAnyPos(v, 'BOB1'))
    && !isAnyPos(v, 'CD30');
  if (v.cellSize === MIXED || v.pattern === 'Nodular with fibrous bands' || hrsCytology || hodgkinIhc || nlphlIhc) {
    return 'hodgkin';
  }

  // T / NK-cell signal
  const tnkSignal = (
    (hasPanT(v) || isAnyPos(v, 'ALK') || isAnyPos(v, 'CD56') || tfh.count >= 2)
    && !hasPanB(v)
  ) || (cyt.includes('Hallmark cells') && !hasPanB(v));
  if (tnkSignal) return 'tnk';

  // Reactive / tumour-like mimic signal
  const kikuchiIhc = isAnyPos(v, 'CD68') && (isAnyPos(v, 'MPO') || isAnyPos(v, 'CD123'));
  const reactiveArch = v.architecture === 'Preserved'
    && !isAnyPos(v, 'Cyclin D1')
    && !isAnyPos(v, 'SOX11')
    && !isAnyPos(v, 'CD30')
    && !isAnyPos(v, 'TdT')
    && !(isAnyPos(v, 'CD10') && isAnyPos(v, 'BCL2'))
    && !(isAnyPos(v, 'CD5') && (isAnyPos(v, 'CD23') || isAnyPos(v, 'LEF1')));
  if (kikuchiIhc || reactiveArch) return 'reactive';

  // Small / Follicular B-cell signal
  const smallBSignal = v.pattern === 'Follicular / nodular'
    || v.cellSize === 'Small'
    || v.cellSize === 'Small to medium'
    || isAnyPos(v, 'Cyclin D1')
    || isAnyPos(v, 'SOX11')
    || (isAnyPos(v, 'CD5') && (isAnyPos(v, 'CD23') || isAnyPos(v, 'LEF1')))
    || cyt.includes('Centrocytes and centroblasts')
    || feat.includes('Back-to-back follicles');
  if (smallBSignal) return 'small_b';

  return 'large_b';
}

/**
 * Derive a pure findings-based WHO-HAEM5 entity + basis string from morphology, IHC, ISH, and FISH.
 */
function deriveEntityFromFindings(v, branch) {
  const cyt = arr(v.cytology);
  const bg = arr(v.background);
  const feat = arr(v.features);
  const ki = num(v.ki67);
  const cb = int(v.cbCount);
  const tfh = countTfh(v);
  const mycR = v.fishMYC === 'Rearranged';
  const bcl2R = v.fishBCL2 === 'Rearranged';
  const bcl6R = v.fishBCL6 === 'Rearranged';

  // 1. Precursor lymphoblastic gate (TdT+)
  if (isAnyPos(v, 'TdT')) {
    if (hasPanT(v) && !hasPanB(v)) {
      return {
        entity: 'T-lymphoblastic leukaemia/lymphoma',
        basis: 'Derived from TdT positivity with T-cell lineage marker expression',
      };
    }
    if (hasPanB(v) || isWeak(v, 'PAX5') || isAnyPos(v, 'CD34')) {
      return {
        entity: 'B-lymphoblastic leukaemia/lymphoma',
        basis: 'Derived from TdT positivity with B-cell precursor immunophenotype',
      };
    }
  }

  // 2. Molecular Double-Hit overrides any mature B-cell morphology in WHO-HAEM5
  if (mycR && bcl2R && (hasPanB(v) || B_CELL.includes(v.dx) || branch === 'large_b' || branch === 'small_b')) {
    return {
      entity: DOUBLE_HIT,
      basis: 'Derived from concurrent MYC and BCL2 rearrangements by FISH (WHO-HAEM5)',
    };
  }

  // 3. Hodgkin / HRS / LP differential
  if (branch === 'hodgkin') {
    if (isAnyPos(v, 'CD30') && (
      isAnyPos(v, 'CD15')
      || isWeak(v, 'PAX5')
      || (isNeg(v, 'CD45') && !isAnyPos(v, 'ALK') && !hasPanT(v) && !isPos(v, 'CD20'))
    )) {
      return {
        entity: CHL,
        basis: 'Derived from CD30+ Hodgkin/Reed-Sternberg immunophenotype (CD15+ / weak PAX5 / CD45−)',
      };
    }
    if (isAnyPos(v, 'CD20') && !isAnyPos(v, 'CD30') && !isAnyPos(v, 'CD15')) {
      if ((isNeg(v, 'CD21') || v.pattern === 'Diffuse') && v.cellSize === MIXED && !cyt.includes('LP (popcorn) cells')) {
        return {
          entity: 'T-cell/histiocyte-rich large B-cell lymphoma',
          basis: 'Derived from scattered CD20+ large B cells in a diffuse background lacking CD21+ FDC meshworks',
        };
      }
      if (isAnyPos(v, 'OCT2') || isAnyPos(v, 'BOB1') || isAnyPos(v, 'CD21') || cyt.includes('LP (popcorn) cells')) {
        return {
          entity: NLPHL,
          basis: 'Derived from CD20+ / OCT2+ / BOB1+ / CD30− LP-cell immunophenotype in a nodular background',
        };
      }
    }
  }

  // 4. T / NK-cell differential
  if (branch === 'tnk') {
    if (isAnyPos(v, 'CD30') && isAnyPos(v, 'ALK')) {
      return {
        entity: 'ALK-positive anaplastic large cell lymphoma',
        basis: 'Derived from uniform CD30 and ALK co-expression',
      };
    }
    if (isAnyPos(v, 'CD30') && isNeg(v, 'ALK') && (
      hasPanT(v) || isAnyPos(v, 'EMA') || isAnyPos(v, 'TIA1') || isAnyPos(v, 'Granzyme B')
      || cyt.includes('Hallmark cells') || (isNeg(v, 'PAX5') && isNeg(v, 'CD15'))
    )) {
      return {
        entity: 'ALK-negative anaplastic large cell lymphoma',
        basis: 'Derived from CD30+ / ALK− large hallmark-cell T-lineage profile (PAX5−)',
      };
    }
    if (tfh.count >= 2 && (hasPanT(v) || !hasPanB(v))) {
      if (v.pattern === 'Follicular / nodular' && !feat.includes('Proliferated high endothelial venules')) {
        return {
          entity: 'Nodal TFH-cell lymphoma, follicular-type',
          basis: `Derived from follicular T-cell growth expressing ${tfh.count} TFH markers (${tfh.pos.join(', ')})`,
        };
      }
      if (isNeg(v, 'CD21') && !feat.includes('Proliferated high endothelial venules') && v.dx === 'Nodal TFH-cell lymphoma, NOS') {
        return {
          entity: 'Nodal TFH-cell lymphoma, NOS',
          basis: `Derived from nodal T-cell infiltrate expressing ${tfh.count} TFH markers (${tfh.pos.join(', ')}) without FDC/HEV expansion`,
        };
      }
      return {
        entity: 'Nodal TFH-cell lymphoma, angioimmunoblastic-type',
        basis: `Derived from WHO-HAEM5 TFH phenotype (${tfh.count} positive markers: ${tfh.pos.join(', ')})`,
      };
    }
    if (v.eber === 'Positive in the atypical cells' && (
      hasPanT(v) || isAnyPos(v, 'CD56') || isAnyPos(v, 'TIA1') || isAnyPos(v, 'Granzyme B')
    )) {
      if (v.dx === 'Extranodal NK/T-cell lymphoma' || (isAnyPos(v, 'CD56') && /nasal|nose|nasopharyn|palate|sinus|skin/i.test(str(v.site)))) {
        return {
          entity: 'Extranodal NK/T-cell lymphoma',
          basis: 'Derived from EBER+ cytotoxic NK/T immunophenotype (CD56+)',
        };
      }
      return {
        entity: 'EBV-positive nodal T- and NK-cell lymphoma',
        basis: 'Derived from EBER+ nodal cytotoxic T/NK immunophenotype',
      };
    }
    if (hasPanT(v) && !hasPanB(v)) {
      return {
        entity: 'Peripheral T-cell lymphoma, NOS',
        basis: 'Derived from mature T-cell immunophenotype after excluding TFH, ALCL and precursor T-ALL/LBL',
      };
    }
  }

  // 5. Small & Follicular B-cell differential
  if (branch === 'small_b') {
    if (isAnyPos(v, 'Cyclin D1') || isAnyPos(v, 'SOX11') || /CCND[123]|t\(11;14\)/i.test(str(v.fishOther))) {
      return {
        entity: 'Mantle cell lymphoma',
        basis: isAnyPos(v, 'Cyclin D1')
          ? 'Derived from Cyclin D1-positive mature B-cell phenotype'
          : 'Derived from SOX11 / CCND-rearranged Cyclin D1-negative mantle cell phenotype',
      };
    }
    if (isAnyPos(v, 'CD5') && (isAnyPos(v, 'CD23') || isAnyPos(v, 'LEF1')) && !isAnyPos(v, 'Cyclin D1')) {
      return {
        entity: 'Chronic lymphocytic leukaemia/small lymphocytic lymphoma',
        basis: 'Derived from CD5+ / CD23+ / LEF1+ / Cyclin D1− small B-cell immunophenotype',
      };
    }
    if (isAnyPos(v, 'CD10') || isAnyPos(v, 'BCL6')) {
      const solidCentroblasts = (cb !== null && cb > 15 && v.cellSize === 'Large' && !cyt.includes('Centrocytes and centroblasts'))
        || v.dx === 'Follicular large B-cell lymphoma';
      if (solidCentroblasts && (v.pattern === 'Follicular / nodular' || v.pattern === 'Follicular and diffuse' || v.dx === 'Follicular large B-cell lymphoma')) {
        return {
          entity: 'Follicular large B-cell lymphoma',
          basis: 'Derived from follicular sheets of centroblasts (>15/HPF) lacking centrocytes (WHO-HAEM5 FLBL)',
        };
      }
      if (isAnyPos(v, 'BCL2') || bcl2R || feat.includes('Back-to-back follicles') || (v.dx === FL && !isNeg(v, 'BCL2'))) {
        return {
          entity: FL,
          basis: 'Derived from germinal-centre B-cell phenotype (CD10/BCL6+) with intrafollicular BCL2 co-expression',
        };
      }
      if (isNeg(v, 'BCL2') && v.architecture === 'Preserved') {
        return {
          entity: 'Reactive lymphoid hyperplasia',
          basis: 'Derived from preserved architecture with BCL2-negative germinal centres',
        };
      }
    }
    if (hasPanB(v) && isNeg(v, 'CD5') && isNeg(v, 'CD10') && !isAnyPos(v, 'Cyclin D1')) {
      if ((cyt.includes('Plasmacytoid differentiation') && isAnyPos(v, 'CD138')) || /MYD88\s*L265P/i.test(str(v.fishOther))) {
        return {
          entity: 'Lymphoplasmacytic lymphoma',
          basis: 'Derived from CD5− / CD10− small B-cell proliferation with plasmacytoid differentiation',
        };
      }
      return {
        entity: v.dx === 'Extranodal marginal zone lymphoma of MALT'
          ? 'Extranodal marginal zone lymphoma of MALT'
          : 'Nodal marginal zone lymphoma',
        basis: 'Derived from CD5− / CD10− / Cyclin D1− mature small B-cell exclusion phenotype',
      };
    }
  }

  // 6. Large / High-Grade B-cell differential
  if (branch === 'large_b') {
    if (/11q/i.test(str(v.fishOther)) && v.fishMYC !== 'Rearranged' && hasPanB(v)) {
      return {
        entity: 'High-grade B-cell lymphoma with 11q aberrations',
        basis: 'Derived from Burkitt-like germinal-centre B-cell proliferation with 11q aberration lacking MYC rearrangement',
      };
    }
    if (ki !== null && ki >= 95 && (isAnyPos(v, 'CD10') || isAnyPos(v, 'BCL6')) && (isNeg(v, 'BCL2') || isWeak(v, 'BCL2')) && !bcl2R) {
      return {
        entity: 'Burkitt lymphoma',
        basis: 'Derived from CD10+/BCL6+/BCL2− germinal-centre phenotype with Ki-67 ≥95%',
      };
    }
    if (isAnyPos(v, 'CD138') && (isNeg(v, 'CD20') || isWeak(v, 'CD20')) && !isPos(v, 'PAX5')) {
      return {
        entity: 'Plasmablastic lymphoma',
        basis: 'Derived from CD138+ / CD20− plasmablastic immunophenotype',
      };
    }
    if (hasPanB(v) && v.eber === 'Positive in the atypical cells') {
      return {
        entity: 'EBV-positive diffuse large B-cell lymphoma',
        basis: 'Derived from pan-B large-cell lymphoma with EBER positivity in the neoplastic cells',
      };
    }
    if (hasPanB(v) && cyt.includes('Blastoid chromatin') && !isAnyPos(v, 'TdT') && !isAnyPos(v, 'Cyclin D1')) {
      return {
        entity: 'High-grade B-cell lymphoma, NOS',
        basis: 'Derived from blastoid mature B-cell morphology lacking TdT, Cyclin D1, and MYC/BCL2 double-hit',
      };
    }
    if (hasPanB(v)) {
      const coo = hansOf(v);
      return {
        entity: DLBCL,
        basis: mycR && bcl6R && !bcl2R
          ? 'MYC + BCL6 rearrangement without BCL2 is excluded from DLBCL/HGBL-MYC/BCL2 in WHO-HAEM5 and classified as DLBCL, NOS / HGBL, NOS'
          : (coo
            ? `Derived from diffuse pan-B large-cell phenotype (Hans ${coo})`
            : 'Derived from pan-B large-cell immunophenotype (complete Hans CD10/BCL6/MUM1 & FISH)'),
      };
    }
  }

  // 7. Reactive & Tumour-Like Mimics differential
  if (branch === 'reactive') {
    if ((isAnyPos(v, 'CD68') && isAnyPos(v, 'MPO'))
      || (isAnyPos(v, 'CD68') && isAnyPos(v, 'CD123') && feat.includes('Karyorrhectic debris') && !bg.includes('Neutrophils'))) {
      return {
        entity: 'Kikuchi-Fujimoto disease',
        basis: 'Derived from CD68+ / MPO+ histiocytic necrotising lymphadenitis lacking neutrophils',
      };
    }
    if (bg.includes('Epithelioid histiocytes') && !isAnyPos(v, 'CD30')) {
      return {
        entity: 'Granulomatous lymphadenitis',
        basis: 'Derived from epithelioid granulomatous reaction in preserved/reactive node',
      };
    }
    if (/onion[\s-]*skin|lollipop|hyaline[\s-]*vascular|Castleman/i.test(str(v.morphNotes))) {
      return {
        entity: 'Castleman disease',
        basis: 'Derived from Castleman architectural features (regressed follicles / onion-skin mantles)',
      };
    }
    if (v.architecture === 'Preserved' && (isNeg(v, 'BCL2') || bg.includes('Tingible body macrophages'))) {
      return {
        entity: 'Reactive lymphoid hyperplasia',
        basis: 'Derived from preserved nodal architecture with reactive germinal-centre features',
      };
    }
  }

  return { entity: '', basis: '' };
}

// ---------- Multi-Gate WHO-HAEM5 / ICC Funnel Builder ----------

function buildFunnelSteps(v, ctx) {
  const {
    branch,
    derivedEntity,
    hansCoo,
    isDualExp,
    rawDualExp,
    tfh,
  } = ctx;

  const steps = [];
  const ki = num(v.ki67);
  const cb = int(v.cbCount);
  const mycPct = num(v.mycPct);
  const bcl2Pct = num(v.bcl2Pct);

  // ---------- GATE 1: Architecture, Growth Pattern & Cell Size ----------
  const isNonNeoDx = NON_NEOPLASTIC.includes(v.dx);
  const gate1Settled = isNonNeoDx
    ? Boolean(str(v.architecture))
    : Boolean(str(v.architecture) && str(v.pattern) && str(v.cellSize));

  const gate1Atlas = branch === 'reactive'
    ? ATLAS_TARGETS.dxReactive
    : (branch === 'small_b'
      ? ATLAS_TARGETS.dxFl
      : (branch === 'hodgkin'
        ? ATLAS_TARGETS.dxHodgkin
        : (branch === 'tnk' ? ATLAS_TARGETS.dxTcell : ATLAS_TARGETS.dxDlbcl)));

  const gate1Summary = gate1Settled
    ? (isNonNeoDx
      ? `Nodal architecture: ${v.architecture}. Non-neoplastic / reactive architectural work-up active.`
      : `Architecture: ${v.architecture} · Growth pattern: ${v.pattern} · Cell size: ${v.cellSize}.`)
    : 'Record nodal architecture (effaced vs preserved), low-power growth pattern, and predominant lymphoid cell size.';

  steps.push({
    id: 'arch_pattern',
    title: '1 · Architecture, Growth Pattern & Cell Size Gate',
    state: gate1Settled ? 'settled' : 'next',
    summary: gate1Summary,
    rule: 'Low-power pattern (follicular vs diffuse vs interfollicular/sinusoidal vs fibrous bands) plus nuclear size (relative to histiocyte nuclei or 2× small lymphocytes) sets the primary WHO-HAEM5 morphological differential.',
    quickField: isNonNeoDx ? 'architecture' : 'pattern',
    jumpField: 'architecture',
    atlasTarget: gate1Atlas,
    source: SRC.haem5,
    quickPills: [
      {
        id: 'pat:follicular_small',
        label: 'Follicular / nodular + Small-medium',
        title: 'Set Effaced architecture, Follicular / nodular growth pattern, and Small to medium cell size',
        active: v.pattern === 'Follicular / nodular' && (v.cellSize === 'Small to medium' || v.cellSize === 'Small'),
        patch: { architecture: 'Effaced', pattern: 'Follicular / nodular', cellSize: 'Small to medium' },
        toast: 'Set Follicular / nodular small-to-medium pattern',
      },
      {
        id: 'pat:diffuse_small',
        label: 'Diffuse + Small',
        title: 'Set Effaced architecture, Diffuse growth pattern, and Small cell size',
        active: v.architecture !== 'Preserved' && v.pattern === 'Diffuse' && v.cellSize === 'Small',
        patch: { architecture: 'Effaced', pattern: 'Diffuse', cellSize: 'Small' },
        toast: 'Set Diffuse small-cell pattern',
      },
      {
        id: 'pat:diffuse_large',
        label: 'Diffuse + Large',
        title: 'Set Effaced architecture, Diffuse growth pattern, and Large cell size',
        active: v.architecture !== 'Preserved' && v.pattern === 'Diffuse' && v.cellSize === 'Large',
        patch: { architecture: 'Effaced', pattern: 'Diffuse', cellSize: 'Large' },
        toast: 'Set Diffuse large-cell pattern',
      },
      {
        id: 'pat:nodular_hrs',
        label: 'Nodular bands + Scattered large RS/LP cells',
        title: 'Set Nodular with fibrous bands pattern and Scattered large cells in a mixed background',
        active: v.cellSize === MIXED,
        patch: { architecture: 'Effaced', pattern: 'Nodular with fibrous bands', cellSize: MIXED },
        toast: 'Set Nodular bands with scattered large RS/LP cells',
      },
      {
        id: 'pat:preserved_paracortical',
        label: 'Preserved / Paracortical',
        title: 'Set Preserved nodal architecture and Paracortical pattern',
        active: v.architecture === 'Preserved',
        patch: { architecture: 'Preserved', pattern: 'Paracortical' },
        toast: 'Set Preserved / Paracortical architecture',
      },
    ],
  });

  // ---------- GATE 2: Pan-Lineage Immunophenotype Gate ----------
  const bRecorded = ['CD20', 'PAX5', 'CD79a'].filter((m) => isRecorded(v, m));
  const tRecorded = ['CD3', 'CD2', 'CD5', 'CD7'].filter((m) => isRecorded(v, m));
  const hRecorded = ['CD30', 'CD15', 'CD45'].filter((m) => isRecorded(v, m));
  const pRecorded = ['TdT', 'CD34'].filter((m) => isRecorded(v, m));
  const histRecorded = ['CD68', 'MPO', 'CD123'].filter((m) => isRecorded(v, m));

  const anyLineageRecorded = (
    bRecorded.length + tRecorded.length + hRecorded.length + pRecorded.length + histRecorded.length
  ) > 0;
  const gate2Settled = anyLineageRecorded || (branch === 'reactive' && (v.dx === 'Reactive lymphoid hyperplasia' || v.dx === 'Granulomatous lymphadenitis') && v.architecture === 'Preserved' && isNeg(v, 'BCL2'));

  const lineageBits = [];
  if (bRecorded.length) lineageBits.push(`B-lineage: ${bRecorded.map((m) => `${m} ${markerResult(v, m)}`).join(', ')}`);
  if (tRecorded.length) lineageBits.push(`T-lineage: ${tRecorded.map((m) => `${m} ${markerResult(v, m)}`).join(', ')}`);
  if (hRecorded.length) lineageBits.push(`Hodgkin/CD30: ${hRecorded.map((m) => `${m} ${markerResult(v, m)}`).join(', ')}`);
  if (pRecorded.length) lineageBits.push(`Precursor: ${pRecorded.map((m) => `${m} ${markerResult(v, m)}`).join(', ')}`);
  if (histRecorded.length) lineageBits.push(`Histiocytic: ${histRecorded.map((m) => `${m} ${markerResult(v, m)}`).join(', ')}`);

  steps.push({
    id: 'pan_lineage',
    title: '2 · Pan-Lineage Immunophenotype Gate',
    state: gate2Settled ? 'settled' : 'next',
    summary: lineageBits.length
      ? `${lineageBits.join(' · ')}.`
      : 'No pan-lineage immunohistochemistry recorded yet — establish B-cell (CD20, PAX5), T-cell (CD3), Hodgkin/ALCL (CD30, CD15), or lymphoblastic (TdT) lineage.',
    rule: 'Strong uniform PAX5/CD20 confirms B lineage; dim/weak nuclear PAX5 with CD30+/CD15+/CD45− characterises classic Hodgkin HRS cells; TdT+ separates precursor B/T-lymphoblastic leukaemia/lymphoma from mature blastoid mimics.',
    jumpField: 'panel',
    atlasTarget: isAnyPos(v, 'CD30') ? ATLAS_TARGETS.panelCd30 : ATLAS_TARGETS.dxDlbcl,
    source: SRC.haem5,
    quickPills: [
      markerPill(v, 'CD20', 'Positive', 'CD20 +'),
      markerPill(v, 'CD20', 'Negative', 'CD20 \u2212'),
      markerPill(v, 'PAX5', 'Positive', 'PAX5 +'),
      markerPill(v, 'PAX5', 'Weak', 'PAX5 weak'),
      markerPill(v, 'CD3', 'Positive', 'CD3 +'),
      markerPill(v, 'CD3', 'Negative', 'CD3 \u2212'),
      markerPill(v, 'CD30', 'Positive', 'CD30 +'),
      markerPill(v, 'CD15', 'Positive', 'CD15 +'),
      markerPill(v, 'TdT', 'Positive', 'TdT +'),
    ],
  });

  // ---------- GATE 3+: Dynamic Sub-Branch Gates ----------
  if (branch === 'small_b') {
    const flProfile = (isAnyPos(v, 'CD10') || isAnyPos(v, 'BCL6')) && (isAnyPos(v, 'BCL2') || v.fishBCL2 === 'Rearranged');
    const mclProfile = isAnyPos(v, 'Cyclin D1') || isAnyPos(v, 'SOX11');
    const cllProfile = isAnyPos(v, 'CD5') && (isAnyPos(v, 'CD23') || isAnyPos(v, 'LEF1')) && !mclProfile;
    const mzlProfile = isNeg(v, 'CD5') && isNeg(v, 'CD10') && isNeg(v, 'Cyclin D1');
    const subSettled = Boolean(flProfile || mclProfile || cllProfile || mzlProfile);

    let subSummary = 'Record germinal-centre markers (CD10, BCL6, BCL2) and CD5-positive small B-cell discriminators (CD5, Cyclin D1, SOX11, CD23, LEF1).';
    if (mclProfile) {
      subSummary = `Mantle cell profile established (${isAnyPos(v, 'Cyclin D1') ? 'Cyclin D1+' : 'Cyclin D1− / SOX11+'}${isAnyPos(v, 'CD5') ? ', CD5+' : ''}); inspect for blastoid/pleomorphic cytology and Ki-67.`;
    } else if (cllProfile) {
      subSummary = 'CLL/SLL profile established (CD5+ with CD23+/LEF1+ and Cyclin D1 negative); check proliferation centres and exclude large-cell Richter transformation.';
    } else if (flProfile) {
      subSummary = 'Follicular lymphoma profile established (germinal-centre CD10/BCL6+ with aberrant intrafollicular BCL2 co-expression).';
    } else if (mzlProfile) {
      subSummary = 'CD5− / CD10− / Cyclin D1− small B-cell exclusion profile established (supports nodal/extranodal marginal zone lymphoma or lymphoplasmacytic lymphoma).';
    } else if ((isAnyPos(v, 'CD10') || isAnyPos(v, 'BCL6')) && isNeg(v, 'BCL2')) {
      subSummary = 'CD10/BCL6+ with BCL2 negative: contrast polarised reactive germinal centres against BCL2-negative follicular lymphoma (check Ki-67 polarity, BCL2 FISH, or IG clonality).';
    }

    const subAtlas = mclProfile || v.dx === 'Mantle cell lymphoma'
      ? ATLAS_TARGETS.panelCyclinD1
      : (cllProfile || v.dx === 'Chronic lymphocytic leukaemia/small lymphocytic lymphoma'
        ? ATLAS_TARGETS.dxCll
        : ATLAS_TARGETS.panelBcl2);

    steps.push({
      id: 'small_b_subtyping',
      title: '3 · Small & Follicular B-cell Subtyping Gate',
      state: subSettled ? 'settled' : 'next',
      summary: subSummary,
      rule: 'CD10+ BCL2+ -> Follicular lymphoma (vs BCL2− reactive germinal centres); CD5+ Cyclin D1+/SOX11+ -> Mantle cell lymphoma (SOX11 captures CCND2/CCND3-rearranged Cyclin D1− MCL); CD5+ CD23+ LEF1+ -> CLL/SLL; CD5− CD10− -> Marginal zone / Lymphoplasmacytic.',
      jumpField: 'panel',
      atlasTarget: subAtlas,
      source: SRC.haem5,
      quickPills: [
        markerPill(v, 'CD10', 'Positive', 'CD10 +'),
        markerPill(v, 'CD10', 'Negative', 'CD10 \u2212'),
        markerPill(v, 'BCL6', 'Positive', 'BCL6 +'),
        markerPill(v, 'BCL2', 'Positive', 'BCL2 +'),
        markerPill(v, 'BCL2', 'Negative', 'BCL2 \u2212'),
        markerPill(v, 'CD5', 'Positive', 'CD5 +'),
        markerPill(v, 'CD5', 'Negative', 'CD5 \u2212'),
        markerPill(v, 'Cyclin D1', 'Positive', 'Cyclin D1 +'),
        markerPill(v, 'Cyclin D1', 'Negative', 'Cyclin D1 \u2212'),
        markerPill(v, 'SOX11', 'Positive', 'SOX11 +'),
        markerPill(v, 'CD23', 'Positive', 'CD23 +'),
        markerPill(v, 'LEF1', 'Positive', 'LEF1 +'),
      ],
    });

    const showFlGate = v.dx === FL
      || v.dx === 'Follicular large B-cell lymphoma'
      || derivedEntity === FL
      || derivedEntity === 'Follicular large B-cell lymphoma'
      || v.pattern === 'Follicular / nodular'
      || v.pattern === 'Follicular and diffuse'
      || (!mclProfile && !cllProfile && !mzlProfile);

    if (showFlGate) {
      const expectedGrade = cb !== null ? gradeForCount(cb) : '';
      const curGrade = str(v.flGrade);
      const gradeConflict = Boolean(
        v.dx === FL
        && expectedGrade
        && curGrade
        && curGrade !== 'Not graded'
        && !(curGrade === expectedGrade || (curGrade === 'Grade 1-2' && expectedGrade !== 'Grade 3A'))
      );
      const flSettled = v.dx === 'Follicular large B-cell lymphoma'
        || (!gradeConflict && ((v.dx === FL && curGrade && curGrade !== 'Not graded') || (cb !== null && (!curGrade || curGrade === 'Not graded' || !gradeConflict))));

      let flSummary = 'Enter centroblasts per 40× HPF (0.159 mm²) or choose classic FL grade (optional in WHO-HAEM5; retained by ICC 2022).';
      if (v.dx === 'Follicular large B-cell lymphoma') {
        flSummary = 'Follicular large B-cell lymphoma selected (solid follicular sheets of >15 centroblasts/HPF lacking centrocytes; former Grade 3B).';
      } else if (cb !== null) {
        flSummary = `Centroblast count: ${cb}/HPF -> ${expectedGrade}${curGrade && curGrade !== 'Not graded' ? ` (form grade: ${curGrade})` : ''}.${gradeConflict ? ' Form grade differs from centroblast count.' : ''}`;
      } else if (v.dx === FL && curGrade && curGrade !== 'Not graded') {
        flSummary = `Follicular lymphoma ${curGrade.toLowerCase()} selected (centroblast count/HPF not entered).`;
      }

      const flPills = [];
      if (expectedGrade && (v.dx !== FL || curGrade !== expectedGrade)) {
        flPills.push({
          id: `sync-fl:${expectedGrade}`,
          label: `Sync flGrade \u2192 ${expectedGrade}`,
          title: `Set diagnosis to Follicular lymphoma and grade to ${expectedGrade} from ${cb}/HPF`,
          active: false,
          patch: { dx: FL, flGrade: expectedGrade },
          toast: `Synced Follicular lymphoma ${expectedGrade}`,
        });
      }
      flPills.push(
        {
          id: 'fl:g1-2',
          label: 'FL Grade 1-2',
          title: 'Set Follicular lymphoma, Grade 1-2 (0–15 centroblasts/HPF)',
          active: v.dx === FL && (curGrade === 'Grade 1-2' || curGrade === 'Grade 1' || curGrade === 'Grade 2'),
          patch: { dx: FL, flGrade: 'Grade 1-2' },
          toast: 'Set Follicular lymphoma, Grade 1-2',
        },
        {
          id: 'fl:g3a',
          label: 'FL Grade 3A',
          title: 'Set Follicular lymphoma, Grade 3A (>15 centroblasts/HPF with centrocytes present)',
          active: v.dx === FL && curGrade === 'Grade 3A',
          patch: { dx: FL, flGrade: 'Grade 3A' },
          toast: 'Set Follicular lymphoma, Grade 3A',
        },
        {
          id: 'fl:flbl',
          label: 'Follicular large B-cell (3B)',
          title: 'Set WHO-HAEM5 Follicular large B-cell lymphoma (>15 centroblasts/HPF lacking centrocytes)',
          active: v.dx === 'Follicular large B-cell lymphoma',
          patch: { dx: 'Follicular large B-cell lymphoma' },
          toast: 'Set Follicular large B-cell lymphoma',
        }
      );

      steps.push({
        id: 'fl_grading',
        title: '4 · Follicular Centroblast Grading Gate',
        state: flSettled ? 'settled' : 'next',
        summary: flSummary,
        rule: '0–5 centroblasts/HPF = Grade 1; 6–15/HPF = Grade 2; >15/HPF with centrocytes = Grade 3A (classic FL in WHO-HAEM5); >15/HPF without centrocytes = Follicular large B-cell lymphoma (former Grade 3B). Diffuse Grade 3 areas require co-reporting DLBCL.',
        quickField: 'cbCount',
        alwaysShowQuickField: true,
        jumpField: 'flGrade',
        atlasTarget: (expectedGrade === 'Grade 3A' || curGrade === 'Grade 3A' || v.dx === 'Follicular large B-cell lymphoma')
          ? ATLAS_TARGETS.flGrade3a
          : ATLAS_TARGETS.flClassic,
        source: SRC.icc,
        quickPills: flPills,
      });
    }
  } else if (branch === 'large_b') {
    // 3. Hans Cell-of-Origin Gate
    const cooPrinted = cellOfOrigin(v);
    const manualCooConflict = Boolean(
      (v.coo === 'GCB type' || v.coo === 'Non-GCB type')
      && hansCoo
      && v.coo.toLowerCase() !== hansCoo.toLowerCase()
    );
    const hansSettled = Boolean(hansCoo) || (Boolean(str(v.coo)) && v.coo !== 'Auto (Hans)');

    let hansSummary = 'Record CD10, BCL6, and MUM1 (≥30% tumour-cell nuclear/membranous cut-off) to assign Hans cell of origin.';
    if (hansCoo && manualCooConflict) {
      hansSummary = `Hans read-out is ${hansCoo}, whereas manual Cell of origin is set to ${v.coo} (conflict flagged in Checks).`;
    } else if (hansCoo) {
      hansSummary = `Hans algorithm read-out: ${hansCoo} (${['CD10', 'BCL6', 'MUM1'].filter((m) => isRecorded(v, m)).map((m) => `${m} ${markerResult(v, m)}`).join(', ')}).`;
    } else if (cooPrinted) {
      hansSummary = `Manual cell of origin selected: ${cooPrinted} (Hans markers incomplete).`;
    }

    steps.push({
      id: 'hans_coo',
      title: '3 · Hans Cell-of-Origin Gate (CD10 · BCL6 · MUM1)',
      state: hansSettled && !manualCooConflict ? 'settled' : 'next',
      summary: hansSummary,
      rule: 'Hans algorithm (≥30% cut-off): CD10+ -> GCB type; CD10− / BCL6− -> non-GCB type; CD10− / BCL6+ / MUM1− -> GCB type; CD10− / BCL6+ / MUM1+ -> non-GCB type.',
      jumpField: 'coo',
      atlasTarget: ATLAS_TARGETS.cooHans,
      source: SRC.hans,
      quickPills: [
        markerPill(v, 'CD10', 'Positive', 'CD10 +'),
        markerPill(v, 'CD10', 'Negative', 'CD10 \u2212'),
        markerPill(v, 'BCL6', 'Positive', 'BCL6 +'),
        markerPill(v, 'BCL6', 'Negative', 'BCL6 \u2212'),
        markerPill(v, 'MUM1', 'Positive', 'MUM1 +'),
        markerPill(v, 'MUM1', 'Negative', 'MUM1 \u2212'),
      ],
    });

    // 4. MYC / BCL2 Dual-Expressor, Ki-67 Burkitt & EBER Gate
    const burkittProfile = ki !== null && ki >= 95
      && (isAnyPos(v, 'CD10') || isAnyPos(v, 'BCL6'))
      && (isNeg(v, 'BCL2') || isWeak(v, 'BCL2'))
      && v.fishBCL2 !== 'Rearranged';
    const ebvDlbclConflict = v.eber === 'Positive in the atypical cells'
      && v.dx !== 'EBV-positive diffuse large B-cell lymphoma'
      && v.dx !== 'Plasmablastic lymphoma'
      && !(v.fishMYC === 'Rearranged' && v.fishBCL2 === 'Rearranged');

    const expBits = [];
    if (isDualExp || rawDualExp) {
      expBits.push(`Dual expressor positive (MYC ${mycPct}% ≥40%, BCL2 ${bcl2Pct}% ≥50%)`);
    } else if (mycPct !== null || bcl2Pct !== null) {
      expBits.push(`Percentages: ${[mycPct !== null ? `MYC ${mycPct}%` : '', bcl2Pct !== null ? `BCL2 ${bcl2Pct}%` : ''].filter(Boolean).join(', ')}`);
    }
    if (ki !== null) expBits.push(`Ki-67 ~${ki}%${burkittProfile ? ' (Burkitt screen positive: CD10/BCL6+, BCL2−/weak, Ki-67 ≥95%)' : ''}`);
    if (v.eber && v.eber !== 'Not performed') expBits.push(`EBER: ${v.eber}`);

    const gate4Settled = ki !== null
      && Boolean(v.eber && v.eber !== 'Not performed')
      && (isRecorded(v, 'MYC') || isRecorded(v, 'BCL2'))
      && !ebvDlbclConflict;

    const gate4Pills = [
      markerPill(v, 'MYC', 'Positive', 'MYC +'),
      markerPill(v, 'BCL2', 'Positive', 'BCL2 +'),
      markerPill(v, 'BCL2', 'Negative', 'BCL2 \u2212'),
      {
        id: 'ki67:burkitt',
        label: 'Ki-67 \u226595% (98%)',
        title: 'Record near-100% Ki-67 proliferation index (98%)',
        active: ki !== null && ki >= 95,
        patch: { ki67: ki !== null && ki >= 95 ? '' : '98' },
        toast: ki !== null && ki >= 95 ? 'Cleared Ki-67' : 'Recorded Ki-67: 98%',
      },
      {
        id: 'eber:pos',
        label: 'EBER + (tumour)',
        title: 'Record EBER ISH as Positive in the atypical cells',
        active: v.eber === 'Positive in the atypical cells',
        patch: { eber: v.eber === 'Positive in the atypical cells' ? 'Not performed' : 'Positive in the atypical cells' },
        toast: 'Updated EBER ISH',
      },
      {
        id: 'eber:neg',
        label: 'EBER \u2212',
        title: 'Record EBER ISH as Negative',
        active: v.eber === 'Negative',
        patch: { eber: v.eber === 'Negative' ? 'Not performed' : 'Negative' },
        toast: 'Updated EBER ISH',
      },
    ];

    if (ebvDlbclConflict) {
      gate4Pills.push({
        id: 'reclass:ebv_dlbcl',
        label: 'Switch dx \u2192 EBV-positive DLBCL',
        title: 'Reclassify diagnosis to WHO-HAEM5 EBV-positive diffuse large B-cell lymphoma',
        active: false,
        patch: { dx: 'EBV-positive diffuse large B-cell lymphoma' },
        toast: 'Reclassified to EBV-positive diffuse large B-cell lymphoma',
      });
    }
    if (burkittProfile && v.dx !== 'Burkitt lymphoma') {
      gate4Pills.push({
        id: 'reclass:burkitt',
        label: 'Switch dx \u2192 Burkitt lymphoma',
        title: 'Set diagnosis to Burkitt lymphoma (confirm isolated MYC rearrangement by FISH)',
        active: false,
        patch: { dx: 'Burkitt lymphoma' },
        toast: 'Set diagnosis to Burkitt lymphoma',
      });
    }

    steps.push({
      id: 'myc_bcl2_ebv',
      title: '4 · MYC / BCL2 Dual-Expressor, Ki-67 Burkitt & EBER Gate',
      state: gate4Settled ? 'settled' : 'next',
      summary: ebvDlbclConflict
        ? `${expBits.join(' · ')}. EBER positivity in neoplastic large B cells triggers WHO-HAEM5 reclassification to EBV-positive diffuse large B-cell lymphoma.`
        : (expBits.length
          ? `${expBits.join(' · ')}.`
          : 'Record MYC (%) and BCL2 (%) co-expression, Ki-67 proliferative index, and EBER in situ hybridisation.'),
      rule: 'MYC ≥40% + BCL2 ≥50% defines immunohistochemical dual expression (prognostic comment snippet, not a standalone WHO-HAEM5 entity). Ki-67 ≥95% with CD10+/BCL6+/BCL2− points to Burkitt lymphoma; EBER+ tumour cells define EBV-positive DLBCL.',
      quickField: 'ki67',
      jumpField: 'eber',
      atlasTarget: ATLAS_TARGETS.cooBurkitt,
      source: SRC.haem5,
      quickPills: gate4Pills,
    });

    // 5. MYC / BCL2 / BCL6 Double-Hit FISH Gate
    const mycR = v.fishMYC === 'Rearranged';
    const bcl2R = v.fishBCL2 === 'Rearranged';
    const bcl6R = v.fishBCL6 === 'Rearranged';
    const doubleHitDetected = mycR && bcl2R;
    const mycBcl6Only = mycR && bcl6R && v.fishBCL2 !== 'Rearranged';
    const needsDoubleHitSwitch = doubleHitDetected && v.dx !== DOUBLE_HIT;
    const wrongDoubleHitDx = v.dx === DOUBLE_HIT && !doubleHitDetected;

    const fishDone = Boolean(v.fishMYC && v.fishMYC !== 'Not performed' && v.fishMYC !== 'Pending')
      && (!mycR || Boolean(v.fishBCL2 && v.fishBCL2 !== 'Not performed' && v.fishBCL2 !== 'Pending'));
    const fishSettled = fishDone && !needsDoubleHitSwitch && !wrongDoubleHitDx;

    let fishSummary = 'Order/record MYC break-apart FISH (plus BCL2 and BCL6 FISH) to exclude high-grade double-hit rearrangement.';
    if (doubleHitDetected) {
      fishSummary = needsDoubleHitSwitch
        ? 'Concurrent MYC and BCL2 rearrangements detected — WHO-HAEM5 mandates reclassification to DLBCL/HGBL with MYC and BCL2 rearrangements.'
        : 'Concurrent MYC and BCL2 rearrangements confirmed — classified as DLBCL/HGBL with MYC and BCL2 rearrangements.';
    } else if (mycBcl6Only) {
      fishSummary = 'MYC and BCL6 rearranged without BCL2 rearrangement: WHO-HAEM5 excludes MYC/BCL6 from DLBCL/HGBL-MYC/BCL2 and classifies as DLBCL, NOS or HGBL, NOS by cytomorphology.';
    } else if ([v.fishMYC, v.fishBCL2, v.fishBCL6].includes('Pending')) {
      fishSummary = `FISH studies in progress (${[['MYC', v.fishMYC], ['BCL2', v.fishBCL2], ['BCL6', v.fishBCL6]].filter(([, r]) => r && r !== 'Not performed').map(([g, r]) => `${g}: ${r}`).join(', ')}).`;
    } else if (fishDone) {
      fishSummary = `FISH recorded (${[['MYC', v.fishMYC], ['BCL2', v.fishBCL2], ['BCL6', v.fishBCL6]].filter(([, r]) => r && r !== 'Not performed').map(([g, r]) => `${g}: ${r}`).join(', ')}) — no MYC/BCL2 double-hit.`;
    }

    const fishPills = [
      {
        id: 'fish:myc_pos',
        label: 'MYC FISH: Rearranged',
        title: 'Toggle MYC break-apart FISH Rearranged',
        active: v.fishMYC === 'Rearranged',
        patch: { fishMYC: v.fishMYC === 'Rearranged' ? 'Not performed' : 'Rearranged' },
        toast: 'Updated FISH: MYC',
      },
      {
        id: 'fish:myc_neg',
        label: 'MYC FISH: Not rearranged',
        title: 'Toggle MYC break-apart FISH Not rearranged',
        active: v.fishMYC === 'Not rearranged',
        patch: { fishMYC: v.fishMYC === 'Not rearranged' ? 'Not performed' : 'Not rearranged' },
        toast: 'Updated FISH: MYC',
      },
      {
        id: 'fish:bcl2_pos',
        label: 'BCL2 FISH: Rearranged',
        title: 'Toggle BCL2 FISH Rearranged',
        active: v.fishBCL2 === 'Rearranged',
        patch: { fishBCL2: v.fishBCL2 === 'Rearranged' ? 'Not performed' : 'Rearranged' },
        toast: 'Updated FISH: BCL2',
      },
      {
        id: 'fish:bcl2_neg',
        label: 'BCL2 FISH: Not rearranged',
        title: 'Toggle BCL2 FISH Not rearranged',
        active: v.fishBCL2 === 'Not rearranged',
        patch: { fishBCL2: v.fishBCL2 === 'Not rearranged' ? 'Not performed' : 'Not rearranged' },
        toast: 'Updated FISH: BCL2',
      },
      {
        id: 'fish:bcl6_pos',
        label: 'BCL6 FISH: Rearranged',
        title: 'Toggle BCL6 FISH Rearranged',
        active: v.fishBCL6 === 'Rearranged',
        patch: { fishBCL6: v.fishBCL6 === 'Rearranged' ? 'Not performed' : 'Rearranged' },
        toast: 'Updated FISH: BCL6',
      },
      {
        id: 'fish:pending',
        label: 'FISH Pending',
        title: 'Mark MYC, BCL2 and BCL6 FISH as Pending',
        active: [v.fishMYC, v.fishBCL2, v.fishBCL6].includes('Pending'),
        patch: { fishMYC: 'Pending', fishBCL2: 'Pending', fishBCL6: 'Pending' },
        toast: 'Marked MYC/BCL2/BCL6 FISH Pending',
      },
    ];

    if (needsDoubleHitSwitch) {
      fishPills.push({
        id: 'reclass:double_hit',
        label: 'Switch dx \u2192 DLBCL/HGBL-MYC/BCL2',
        title: 'Reclassify diagnosis to WHO-HAEM5 DLBCL/HGBL with MYC and BCL2 rearrangements',
        active: false,
        patch: { dx: DOUBLE_HIT },
        toast: 'Reclassified to DLBCL/HGBL with MYC and BCL2 rearrangements',
      });
    }
    if (mycBcl6Only && v.dx === DOUBLE_HIT) {
      fishPills.push({
        id: 'reclass:myc_bcl6_dlbcl',
        label: 'Switch dx \u2192 DLBCL, NOS',
        title: 'WHO-HAEM5 excludes MYC+BCL6 without BCL2 from DLBCL/HGBL-MYC/BCL2; classify as DLBCL, NOS or HGBL, NOS',
        active: false,
        patch: { dx: DLBCL },
        toast: 'Switched diagnosis to Diffuse large B-cell lymphoma, NOS',
      });
    }

    steps.push({
      id: 'double_hit_fish',
      title: '5 · MYC / BCL2 / BCL6 Double-Hit FISH Gate',
      state: fishSettled ? 'settled' : 'next',
      summary: fishSummary,
      rule: 'WHO-HAEM5 defines the genetic double-hit entity strictly by concurrent MYC + BCL2 rearrangements (DLBCL/HGBL-MYC/BCL2); MYC + BCL6 without BCL2 is excluded in WHO-HAEM5 and classified as DLBCL, NOS or HGBL, NOS (ICC retains provisional HBGBL-DH-BCL6).',
      jumpField: 'fishMYC',
      atlasTarget: ATLAS_TARGETS.dxDlbcl,
      source: SRC.haem5,
      quickPills: fishPills,
    });
  } else if (branch === 'hodgkin') {
    // 3. cHL vs NLPHL vs THRLBCL Gate
    const chlMatch = isAnyPos(v, 'CD30') && (isAnyPos(v, 'CD15') || isWeak(v, 'PAX5') || isNeg(v, 'CD45'));
    const nlphlMatch = isAnyPos(v, 'CD20') && !isAnyPos(v, 'CD30') && (isAnyPos(v, 'OCT2') || isAnyPos(v, 'BOB1')) && !isNeg(v, 'CD21');
    const thrlbclMatch = isAnyPos(v, 'CD20') && !isAnyPos(v, 'CD30') && (isNeg(v, 'CD21') || v.pattern === 'Diffuse');
    const hodgkinSettled = Boolean(chlMatch || nlphlMatch || thrlbclMatch);

    let hodgkinSummary = 'Compare HRS markers (CD30, CD15, weak PAX5, CD45−, MUM1+) against preserved B-programme markers (strong CD20, OCT2, BOB1, BCL6) and CD21 FDC meshworks.';
    if (chlMatch) {
      hodgkinSummary = 'Classic Hodgkin HRS immunophenotype confirmed (CD30+ with CD15+ / weak nuclear PAX5 / CD45−).';
    } else if (thrlbclMatch) {
      hodgkinSummary = 'T-cell/histiocyte-rich large B-cell lymphoma profile (scattered CD20+ large B cells in diffuse background without CD21+ FDC meshworks).';
    } else if (nlphlMatch) {
      hodgkinSummary = 'NLPHL LP-cell immunophenotype confirmed (strong CD20+ with intact OCT2/BOB1 transcription programme and CD30−).';
    }

    const hodgkinPills = [
      markerPill(v, 'CD30', 'Positive', 'CD30 +'),
      markerPill(v, 'CD30', 'Negative', 'CD30 \u2212'),
      markerPill(v, 'CD15', 'Positive', 'CD15 +'),
      markerPill(v, 'PAX5', 'Weak', 'PAX5 weak'),
      markerPill(v, 'CD20', 'Positive', 'CD20 +'),
      markerPill(v, 'CD20', 'Negative', 'CD20 \u2212'),
      markerPill(v, 'CD45', 'Negative', 'CD45 \u2212'),
      markerPill(v, 'OCT2', 'Positive', 'OCT2 +'),
      markerPill(v, 'BOB1', 'Positive', 'BOB1 +'),
      markerPill(v, 'CD21', 'Positive', 'CD21 + (FDC)'),
      markerPill(v, 'CD21', 'Negative', 'CD21 \u2212'),
    ];
    if (chlMatch && v.dx !== CHL) {
      hodgkinPills.push({
        id: 'sync:chl',
        label: 'Switch dx \u2192 Classic Hodgkin',
        title: 'Set diagnosis to Classic Hodgkin lymphoma',
        active: false,
        patch: { dx: CHL },
        toast: 'Set Classic Hodgkin lymphoma',
      });
    }
    if (nlphlMatch && v.dx !== NLPHL) {
      hodgkinPills.push({
        id: 'sync:nlphl',
        label: 'Switch dx \u2192 NLPHL',
        title: 'Set diagnosis to Nodular lymphocyte predominant Hodgkin lymphoma',
        active: false,
        patch: { dx: NLPHL },
        toast: 'Set Nodular lymphocyte predominant Hodgkin lymphoma',
      });
    }
    if (thrlbclMatch && v.dx !== 'T-cell/histiocyte-rich large B-cell lymphoma') {
      hodgkinPills.push({
        id: 'sync:thrlbcl',
        label: 'Switch dx \u2192 THRLBCL',
        title: 'Set diagnosis to T-cell/histiocyte-rich large B-cell lymphoma',
        active: false,
        patch: { dx: 'T-cell/histiocyte-rich large B-cell lymphoma' },
        toast: 'Set T-cell/histiocyte-rich large B-cell lymphoma',
      });
    }

    steps.push({
      id: 'hodgkin_diff',
      title: '3 · cHL vs NLPHL vs THRLBCL Immunophenotype Gate',
      state: hodgkinSettled ? 'settled' : 'next',
      summary: hodgkinSummary,
      rule: 'cHL: CD30+, CD15+ (~75–80%), weak PAX5+, CD20−, CD45−, OCT2− or BOB1−. NLPHL (ICC: NLPBL): strong CD20+, PAX5+, OCT2+, BOB1+, BCL6+, CD30−/CD15− within CD21+ B-cell nodules with PD1+ T rosettes. THRLBCL: diffuse scattered CD20+ large B cells lacking CD21+ FDC meshworks.',
      jumpField: 'panel',
      atlasTarget: ATLAS_TARGETS.dxHodgkin,
      source: SRC.haem5,
      quickPills: hodgkinPills,
    });

    // 4. cHL Subtype & BNLI Grading Gate
    const subSettled = v.dx === NLPHL
      || v.dx === 'T-cell/histiocyte-rich large B-cell lymphoma'
      || (v.dx === CHL && Boolean(str(v.chlSubtype)) && v.chlSubtype !== 'Not subtyped');

    const chlAtlas = (v.dx === NLPHL || derivedEntity === NLPHL)
      ? ATLAS_TARGETS.chlNlphl
      : (v.chlSubtype === 'Mixed cellularity' ? ATLAS_TARGETS.chlMc : ATLAS_TARGETS.chlNs);

    let chlSubSummary = 'Select Classic Hodgkin morphological subtype (Nodular sclerosis, Mixed cellularity, Lymphocyte-rich, or Lymphocyte-depleted) and optional BNLI grade for nodular sclerosis.';
    if (v.dx === NLPHL || derivedEntity === NLPHL) {
      chlSubSummary = 'NLPHL active — classic Hodgkin morphological subtyping and BNLI grading do not apply.';
    } else if (v.dx === 'T-cell/histiocyte-rich large B-cell lymphoma') {
      chlSubSummary = 'THRLBCL active — diffuse T-cell and histiocyte-rich background confirmed.';
    } else if (v.chlSubtype && v.chlSubtype !== 'Not subtyped') {
      chlSubSummary = `cHL subtype: ${v.chlSubtype}${v.chlSubtype === 'Nodular sclerosis' && v.bnli && v.bnli !== 'Not graded' ? `, ${v.bnli} (BNLI)` : ''}${v.eber && v.eber !== 'Not performed' ? ` · EBER: ${v.eber}` : ''}.`;
    }

    steps.push({
      id: 'chl_subtype_bnli',
      title: '4 · cHL Subtype & BNLI Grading Gate',
      state: subSettled ? 'settled' : 'next',
      summary: chlSubSummary,
      rule: 'Nodular sclerosis shows collagen bands and lacunar HRS cells (BNLI Grade 2 if >25% pleomorphic/anaplastic or >80% fibrotic nodules); Mixed cellularity lacks broad collagen bands and is frequently EBER-positive.',
      quickField: 'chlSubtype',
      alwaysShowQuickField: true,
      jumpField: 'chlSubtype',
      atlasTarget: chlAtlas,
      source: SRC.bnli,
      quickPills: [
        {
          id: 'chl:ns_g1',
          label: 'NS · BNLI Grade 1',
          title: 'Set Classic Hodgkin lymphoma, Nodular sclerosis, BNLI Grade 1',
          active: v.dx === CHL && v.chlSubtype === 'Nodular sclerosis' && v.bnli === 'Grade 1',
          patch: { dx: CHL, chlSubtype: 'Nodular sclerosis', bnli: 'Grade 1' },
          toast: 'Set Nodular sclerosis cHL, BNLI Grade 1',
        },
        {
          id: 'chl:ns_g2',
          label: 'NS · BNLI Grade 2',
          title: 'Set Classic Hodgkin lymphoma, Nodular sclerosis, BNLI Grade 2',
          active: v.dx === CHL && v.chlSubtype === 'Nodular sclerosis' && v.bnli === 'Grade 2',
          patch: { dx: CHL, chlSubtype: 'Nodular sclerosis', bnli: 'Grade 2' },
          toast: 'Set Nodular sclerosis cHL, BNLI Grade 2',
        },
        {
          id: 'chl:eber_pos',
          label: 'EBER + (HRS)',
          title: 'Record EBER ISH as Positive in the HRS cells',
          active: v.eber === 'Positive in the atypical cells',
          patch: { eber: v.eber === 'Positive in the atypical cells' ? 'Not performed' : 'Positive in the atypical cells' },
          toast: 'Updated EBER ISH',
        },
      ],
    });
  } else if (branch === 'tnk') {
    // 3. WHO-HAEM5 TFH Phenotype Counter Gate
    const alclConfirmed = isAnyPos(v, 'CD30') && (isAnyPos(v, 'ALK') || isNeg(v, 'ALK'));
    const tfhSettled = tfh.count >= 2 || tfh.neg.length >= 2 || alclConfirmed || isAnyPos(v, 'TdT');

    let tfhSummary = `TFH marker count: ${tfh.count}/5 positive${tfh.pos.length ? ` (${tfh.pos.join(', ')})` : ''} — test PD1, ICOS, CXCL13, CD10, and BCL6 alongside CD21 FDC meshworks.`;
    if (tfh.count >= 2) {
      tfhSummary = `WHO-HAEM5 TFH phenotype met: ${tfh.count}/5 positive TFH markers (${tfh.pos.join(', ')})${isAnyPos(v, 'CD21') ? ' with expanded CD21+ FDC meshworks' : ''} -> supports Nodal TFH-cell lymphoma.`;
    } else if (tfh.neg.length >= 2) {
      tfhSummary = `Non-TFH profile (${tfh.count}/5 positive; ${tfh.neg.join(', ')} negative) — proceed to CD30/ALK, cytotoxic, and EBV T/NK subtyping.`;
    }

    const tfhPills = [
      markerPill(v, 'PD1', 'Positive', 'PD1 +'),
      markerPill(v, 'ICOS', 'Positive', 'ICOS +'),
      markerPill(v, 'CXCL13', 'Positive', 'CXCL13 +'),
      markerPill(v, 'CD10', 'Positive', 'CD10 +'),
      markerPill(v, 'BCL6', 'Positive', 'BCL6 +'),
      markerPill(v, 'CD21', 'Positive', 'CD21 + (FDC)'),
      markerPill(v, 'CD21', 'Negative', 'CD21 \u2212'),
    ];
    if (tfh.count >= 2 && !NTFHL.includes(v.dx)) {
      tfhPills.push({
        id: 'sync:ntfhl_aitl',
        label: 'Switch dx \u2192 nTFHL (AITL)',
        title: 'Set diagnosis to Nodal TFH-cell lymphoma, angioimmunoblastic-type',
        active: false,
        patch: { dx: 'Nodal TFH-cell lymphoma, angioimmunoblastic-type' },
        toast: 'Set Nodal TFH-cell lymphoma, angioimmunoblastic-type',
      });
    }

    steps.push({
      id: 'tfh_counter',
      title: '3 · WHO-HAEM5 TFH Phenotype Counter Gate',
      state: tfhSettled ? 'settled' : 'next',
      summary: tfhSummary,
      rule: 'Expression of ≥2 T-follicular helper markers among PD1, ICOS, CXCL13, CD10, and BCL6 on neoplastic CD4+ T cells establishes the WHO-HAEM5 Nodal TFH-cell lymphoma family (angioimmunoblastic-type with arborising HEVs & CD21+ FDCs, follicular-type, or NOS).',
      jumpField: 'panel',
      atlasTarget: ATLAS_TARGETS.panelTfh,
      source: SRC.haem5,
      quickPills: tfhPills,
    });

    // 4. CD30 / ALK & Cytotoxic / EBV T-NK Gate
    const cytotoxicPos = ['CD56', 'TIA1', 'Granzyme B'].filter((m) => isAnyPos(v, m));
    const ebvTnk = v.eber === 'Positive in the atypical cells' && (hasPanT(v) || cytotoxicPos.length > 0);
    const tnkGateSettled = Boolean(
      alclConfirmed
      || ebvTnk
      || isAnyPos(v, 'TdT')
      || tfh.count >= 2
      || (hasPanT(v) && isNeg(v, 'CD30') && v.eber && v.eber !== 'Not performed')
    );

    let tnkSubSummary = 'Evaluate uniform CD30 & ALK (ALCL), cytotoxic granules & CD56 + EBER ISH (EBV+ nodal/extranodal T/NK), and TdT (T-lymphoblastic) before assigning PTCL, NOS.';
    if (isAnyPos(v, 'CD30') && isAnyPos(v, 'ALK')) {
      tnkSubSummary = 'Uniform CD30+ and ALK+ confirmed -> ALK-positive anaplastic large cell lymphoma.';
    } else if (isAnyPos(v, 'CD30') && isNeg(v, 'ALK')) {
      tnkSubSummary = 'CD30+ and ALK− recorded -> ALK-negative anaplastic large cell lymphoma (confirm PAX5− to exclude cHL).';
    } else if (ebvTnk) {
      tnkSubSummary = `EBER+ cytotoxic T/NK profile (${cytotoxicPos.join(', ') || 'T-lineage'}) -> supports EBV-positive nodal T- and NK-cell lymphoma vs extranodal NK/T-cell lymphoma.`;
    } else if (isAnyPos(v, 'TdT')) {
      tnkSubSummary = 'TdT+ T-lineage precursor phenotype -> T-lymphoblastic leukaemia/lymphoma.';
    } else if (tfh.count >= 2) {
      tnkSubSummary = 'Nodal TFH-cell lymphoma established at Gate 3 (variable background EBER+ B-immunoblasts are common in AITL).';
    } else if (tnkGateSettled) {
      tnkSubSummary = 'ALCL, TFH, precursor T-ALL/LBL, and EBV+ T/NK entities excluded -> supports Peripheral T-cell lymphoma, NOS.';
    }

    steps.push({
      id: 'tnk_alcl_cytotoxic',
      title: '4 · CD30 / ALK & Cytotoxic / EBV T-NK Gate',
      state: tnkGateSettled ? 'settled' : 'next',
      summary: tnkSubSummary,
      rule: 'Uniform strong CD30+ hallmark cells separate ALK+ ALCL vs ALK− ALCL; CD56 / TIA1 / Granzyme B with diffuse tumour EBER+ defines EBV-positive nodal T/NK or extranodal NK/T-cell lymphoma; TdT+ defines T-ALL/LBL; PTCL, NOS remains an exclusion diagnosis.',
      jumpField: 'panel',
      atlasTarget: ATLAS_TARGETS.dxTcell,
      source: SRC.haem5,
      quickPills: [
        markerPill(v, 'CD30', 'Positive', 'CD30 +'),
        markerPill(v, 'ALK', 'Positive', 'ALK +'),
        markerPill(v, 'ALK', 'Negative', 'ALK \u2212'),
        markerPill(v, 'CD56', 'Positive', 'CD56 +'),
        markerPill(v, 'TIA1', 'Positive', 'TIA1 +'),
        markerPill(v, 'Granzyme B', 'Positive', 'Granzyme B +'),
        markerPill(v, 'TdT', 'Positive', 'TdT +'),
        {
          id: 'tnk:eber_pos',
          label: 'EBER + (tumour)',
          title: 'Record EBER ISH as Positive in the atypical cells',
          active: v.eber === 'Positive in the atypical cells',
          patch: { eber: v.eber === 'Positive in the atypical cells' ? 'Not performed' : 'Positive in the atypical cells' },
          toast: 'Updated EBER ISH',
        },
      ],
    });
  } else {
    // 3. Reactive & Tumour-Like Mimics Gate
    const kikuchiMatch = isAnyPos(v, 'CD68') && isAnyPos(v, 'MPO');
    const reactiveMatch = v.dx === 'Reactive lymphoid hyperplasia' && (isNeg(v, 'BCL2') || v.architecture === 'Preserved');
    const granMatch = v.dx === 'Granulomatous lymphadenitis';
    const castlemanMatch = v.dx === 'Castleman disease';
    const reacSettled = Boolean(kikuchiMatch || reactiveMatch || granMatch || castlemanMatch);

    let reacSummary = 'Distinguish reactive follicular/paracortical hyperplasia from Kikuchi-Fujimoto histiocytic necrotising lymphadenitis, Castleman disease, and granulomatous lymphadenitis.';
    if (kikuchiMatch || v.dx === 'Kikuchi-Fujimoto disease') {
      reacSummary = 'Kikuchi-Fujimoto profile: paracortical karyorrhectic necrosis without neutrophils, crescentic CD68+/MPO+ histiocytes, and CD123+ plasmacytoid dendritic cells.';
    } else if (granMatch) {
      reacSummary = `Granulomatous lymphadenitis (${v.granulomaType || 'Non-necrotising'}) — correlate with ZN and GMS special stains for mycobacteria and fungi.`;
    } else if (castlemanMatch) {
      reacSummary = 'Castleman disease selected — evaluate regressed hyalinised germinal centres, onion-skin mantle zones, CD21+ FDC prominence, and HHV8 in multicentric disease.';
    } else if (reactiveMatch) {
      reacSummary = `Reactive lymphoid hyperplasia (${arr(v.reactivePattern).join(', ') || 'preserved architecture'})${isNeg(v, 'BCL2') ? ' with BCL2-negative germinal centres' : ''}.`;
    }

    steps.push({
      id: 'reactive_mimics',
      title: '3 · Reactive Hyperplasia vs Kikuchi, Castleman & Granulomatous Gate',
      state: reacSettled ? 'settled' : 'next',
      summary: reacSummary,
      rule: 'Reactive follicles are BCL2− with polarised dark-zone Ki-67 and tingible-body macrophages. Kikuchi-Fujimoto disease (new to WHO-HAEM5 tumour-like lesions) shows CD68+/MPO+ crescentic histiocytes, CD123+ pDCs, and abundant T-immunoblasts without neutrophils — do not overcall as PTCL or DLBCL.',
      jumpField: 'dx',
      atlasTarget: v.dx === 'Reactive lymphoid hyperplasia' ? ATLAS_TARGETS.flReactive : ATLAS_TARGETS.dxReactive,
      source: SRC.haem5,
      quickPills: [
        markerPill(v, 'BCL2', 'Negative', 'BCL2 \u2212 (reactive GC)'),
        markerPill(v, 'CD68', 'Positive', 'CD68 +'),
        markerPill(v, 'MPO', 'Positive', 'MPO +'),
        markerPill(v, 'CD123', 'Positive', 'CD123 +'),
        markerPill(v, 'CD21', 'Positive', 'CD21 +'),
        {
          id: 'reac:kikuchi',
          label: 'Kikuchi-Fujimoto',
          title: 'Set diagnosis to Kikuchi-Fujimoto disease',
          active: v.dx === 'Kikuchi-Fujimoto disease',
          patch: { dx: 'Kikuchi-Fujimoto disease' },
          toast: 'Set Kikuchi-Fujimoto disease',
        },
        {
          id: 'reac:hyperplasia',
          label: 'Reactive follicular',
          title: 'Set diagnosis to Reactive lymphoid hyperplasia with Preserved architecture',
          active: v.dx === 'Reactive lymphoid hyperplasia',
          patch: { dx: 'Reactive lymphoid hyperplasia', architecture: 'Preserved', reactivePattern: ['Follicular hyperplasia'] },
          toast: 'Set Reactive lymphoid hyperplasia',
        },
      ],
    });
  }

  return steps;
}

// ---------- 5-Group Live Discriminator Matrix Builder ----------

function crit(label, posCond, negCond = false) {
  return {
    label,
    state: posCond ? 1 : (negCond ? -1 : 0),
  };
}

export function buildLymphomaMatrixCards(groupId, v = {}) {
  const cyt = arr(v.cytology);
  const bg = arr(v.background);
  const feat = arr(v.features);
  const ki = num(v.ki67);
  const cb = int(v.cbCount);
  const tfh = countTfh(v);
  const panB = hasPanB(v);
  const panBNeg = hasPanBAllNeg(v);
  const panT = hasPanT(v);
  const mycR = v.fishMYC === 'Rearranged';
  const bcl2R = v.fishBCL2 === 'Rearranged';
  const hans = hansOf(v);

  if (groupId === 'large_b') {
    return [
      {
        entity: DLBCL,
        gradeLabel: 'WHO-HAEM5 Mature Large B-cell',
        atlasTarget: ATLAS_TARGETS.dxDlbcl,
        criteria: [
          crit('Diffuse large cells', v.cellSize === 'Large' || v.cellSize === 'Medium to large', v.cellSize === 'Small'),
          crit('Pan-B+ (CD20/PAX5)', panB, panBNeg),
          crit('Hans COO (CD10/BCL6/MUM1)', Boolean(hans), false),
          crit('Tumour EBER−', v.eber === 'Negative' || v.eber === 'Scattered positive background cells', v.eber === 'Positive in the atypical cells'),
          crit('Not MYC+BCL2 double-hit', v.fishMYC === 'Not rearranged' || v.fishBCL2 === 'Not rearranged', mycR && bcl2R),
        ],
      },
      {
        entity: DOUBLE_HIT,
        gradeLabel: 'WHO-HAEM5 Double-Hit B-cell',
        atlasTarget: ATLAS_TARGETS.cooHans,
        criteria: [
          crit('Pan-B+ (CD20/PAX5)', panB, panBNeg),
          crit('GCB phenotype (CD10/BCL6+)', isAnyPos(v, 'CD10') || isAnyPos(v, 'BCL6'), isNeg(v, 'CD10') && isNeg(v, 'BCL6')),
          crit('FISH MYC rearranged', mycR, v.fishMYC === 'Not rearranged'),
          crit('FISH BCL2 rearranged', bcl2R, v.fishBCL2 === 'Not rearranged'),
        ],
      },
      {
        entity: 'EBV-positive diffuse large B-cell lymphoma',
        gradeLabel: 'WHO-HAEM5 EBV+ Large B-cell',
        atlasTarget: ATLAS_TARGETS.dxDlbcl,
        criteria: [
          crit('Pan-B+ (CD20/PAX5)', panB, panBNeg),
          crit('EBER+ in tumour cells', v.eber === 'Positive in the atypical cells', v.eber === 'Negative' || v.eber === 'Scattered positive background cells'),
          crit('Often CD30+ / MUM1+', isAnyPos(v, 'CD30') || isAnyPos(v, 'MUM1'), false),
          crit('Not MYC+BCL2 double-hit', v.fishMYC === 'Not rearranged' || v.fishBCL2 === 'Not rearranged', mycR && bcl2R),
        ],
      },
      {
        entity: 'Burkitt lymphoma',
        gradeLabel: 'WHO-HAEM5 High-Grade Germinal-Centre B',
        atlasTarget: ATLAS_TARGETS.dxBurkitt,
        criteria: [
          crit('Medium monotonous / starry-sky', v.cellSize === 'Medium' || feat.includes('Starry-sky pattern'), v.cellSize === 'Small'),
          crit('CD10+ & BCL6+', isAnyPos(v, 'CD10') && isAnyPos(v, 'BCL6'), isNeg(v, 'CD10') && isNeg(v, 'BCL6')),
          crit('BCL2 negative / weak', isNeg(v, 'BCL2') || isWeak(v, 'BCL2'), isPos(v, 'BCL2')),
          crit('Ki-67 ≥95%', ki !== null && ki >= 95, ki !== null && ki < 95),
          crit('Isolated MYC rearrangement', mycR && !bcl2R, v.fishMYC === 'Not rearranged' || bcl2R),
        ],
      },
      {
        entity: 'High-grade B-cell lymphoma, NOS',
        gradeLabel: 'WHO-HAEM5 Blastoid / Intermediate HGBL',
        atlasTarget: ATLAS_TARGETS.cooBurkitt,
        criteria: [
          crit('Pan-B+ (CD20/PAX5)', panB, panBNeg),
          crit('Blastoid / medium-large cells', cyt.includes('Blastoid chromatin') || v.cellSize === 'Medium' || v.cellSize === 'Medium to large', v.cellSize === 'Small'),
          crit('TdT− & Cyclin D1−', isNeg(v, 'TdT') && isNeg(v, 'Cyclin D1'), isAnyPos(v, 'TdT') || isAnyPos(v, 'Cyclin D1')),
          crit('Not MYC+BCL2 double-hit', v.fishMYC === 'Not rearranged' || v.fishBCL2 === 'Not rearranged', mycR && bcl2R),
        ],
      },
      {
        entity: 'Plasmablastic lymphoma',
        gradeLabel: 'WHO-HAEM5 Plasmablastic B-cell',
        atlasTarget: ATLAS_TARGETS.dxDlbcl,
        criteria: [
          crit('CD138+ / MUM1+', isAnyPos(v, 'CD138') || isAnyPos(v, 'MUM1'), isNeg(v, 'CD138') && isNeg(v, 'MUM1')),
          crit('CD20 & PAX5 negative/weak', (isNeg(v, 'CD20') || isWeak(v, 'CD20')) && !isPos(v, 'PAX5'), isPos(v, 'CD20') && isPos(v, 'PAX5')),
          crit('Often EBER+ & high Ki-67', v.eber === 'Positive in the atypical cells' || (ki !== null && ki >= 70), false),
        ],
      },
      {
        entity: 'B-lymphoblastic leukaemia/lymphoma',
        gradeLabel: 'WHO-HAEM5 Precursor B-lymphoid',
        atlasTarget: ATLAS_TARGETS.cooBurkitt,
        criteria: [
          crit('Blastoid chromatin', cyt.includes('Blastoid chromatin'), false),
          crit('TdT+ and/or CD34+', isAnyPos(v, 'TdT') || isAnyPos(v, 'CD34'), isNeg(v, 'TdT') && isNeg(v, 'CD34')),
          crit('PAX5 / CD79a+', isPosOrWeak(v, 'PAX5') || isAnyPos(v, 'CD79a'), isNeg(v, 'PAX5') && isNeg(v, 'CD79a')),
          crit('CD3 negative', isNeg(v, 'CD3'), isAnyPos(v, 'CD3')),
        ],
      },
    ];
  }

  if (groupId === 'small_b') {
    return [
      {
        entity: FL,
        gradeLabel: 'WHO-HAEM5 Classic FL (Grades 1–3A)',
        atlasTarget: ATLAS_TARGETS.dxFl,
        criteria: [
          crit('Follicular / nodular growth', v.pattern === 'Follicular / nodular' || v.pattern === 'Follicular and diffuse', false),
          crit('Pan-B+ (CD20/PAX5)', panB, panBNeg),
          crit('CD10+ / BCL6+', isAnyPos(v, 'CD10') || isAnyPos(v, 'BCL6'), isNeg(v, 'CD10') && isNeg(v, 'BCL6')),
          crit('Intrafollicular BCL2+', isAnyPos(v, 'BCL2') || bcl2R, isNeg(v, 'BCL2') && !bcl2R),
          crit('Cyclin D1 negative', isNeg(v, 'Cyclin D1'), isAnyPos(v, 'Cyclin D1')),
        ],
      },
      {
        entity: 'Follicular large B-cell lymphoma',
        gradeLabel: 'WHO-HAEM5 FLBL (Former FL Grade 3B)',
        atlasTarget: ATLAS_TARGETS.flGrade3a,
        criteria: [
          crit('Follicular growth', v.pattern === 'Follicular / nodular' || v.pattern === 'Follicular and diffuse', v.pattern === 'Diffuse'),
          crit('>15 centroblasts/HPF, no centrocytes', (cb !== null && cb > 15 && !cyt.includes('Centrocytes and centroblasts')) || v.cellSize === 'Large', cb !== null && cb <= 15),
          crit('Pan-B+ & BCL6+/CD10+/-', panB && (isAnyPos(v, 'BCL6') || isAnyPos(v, 'CD10')), panBNeg),
          crit('Cyclin D1 negative', isNeg(v, 'Cyclin D1'), isAnyPos(v, 'Cyclin D1')),
        ],
      },
      {
        entity: 'Mantle cell lymphoma',
        gradeLabel: 'WHO-HAEM5 Mature Small/Medium B-cell',
        atlasTarget: ATLAS_TARGETS.dxMcl,
        criteria: [
          crit('Pan-B+ & CD5+', panB && isAnyPos(v, 'CD5'), panBNeg),
          crit('Cyclin D1+ (nuclear)', isAnyPos(v, 'Cyclin D1'), isNeg(v, 'Cyclin D1') && !isAnyPos(v, 'SOX11')),
          crit('SOX11+', isAnyPos(v, 'SOX11'), isNeg(v, 'SOX11') && isNeg(v, 'Cyclin D1')),
          crit('CD23 / CD10 negative', isNeg(v, 'CD23') || isNeg(v, 'CD10'), isPos(v, 'CD23') && isPos(v, 'LEF1') && isNeg(v, 'Cyclin D1')),
        ],
      },
      {
        entity: 'Chronic lymphocytic leukaemia/small lymphocytic lymphoma',
        gradeLabel: 'WHO-HAEM5 Mature Small B-cell',
        atlasTarget: ATLAS_TARGETS.dxCll,
        criteria: [
          crit('Small round / clumped chromatin', v.cellSize === 'Small' || cyt.includes('Round nuclei with clumped chromatin'), v.cellSize === 'Large'),
          crit('CD20+ & CD5+', (isPosOrWeak(v, 'CD20') || isAnyPos(v, 'PAX5')) && isAnyPos(v, 'CD5'), isNeg(v, 'CD5')),
          crit('CD23+ & LEF1+', isAnyPos(v, 'CD23') || isAnyPos(v, 'LEF1'), isNeg(v, 'CD23') && isNeg(v, 'LEF1')),
          crit('Cyclin D1 & SOX11−', isNeg(v, 'Cyclin D1') || isNeg(v, 'SOX11'), isAnyPos(v, 'Cyclin D1') || isAnyPos(v, 'SOX11')),
        ],
      },
      {
        entity: 'Nodal marginal zone lymphoma',
        gradeLabel: 'WHO-HAEM5 Marginal Zone B-cell',
        atlasTarget: ATLAS_TARGETS.panelBcl2,
        criteria: [
          crit('Pan-B+ small/monocytoid cells', panB, panBNeg),
          crit('CD5 negative', isNeg(v, 'CD5'), isAnyPos(v, 'CD5')),
          crit('CD10 & BCL6 negative', isNeg(v, 'CD10') && !isAnyPos(v, 'BCL6'), isAnyPos(v, 'CD10')),
          crit('Cyclin D1 negative', isNeg(v, 'Cyclin D1'), isAnyPos(v, 'Cyclin D1')),
        ],
      },
      {
        entity: 'Lymphoplasmacytic lymphoma',
        gradeLabel: 'WHO-HAEM5 Small B / Plasmacytoid',
        atlasTarget: ATLAS_TARGETS.panelBcl2,
        criteria: [
          crit('Plasmacytoid / CD138+ subset', cyt.includes('Plasmacytoid differentiation') || isAnyPos(v, 'CD138'), false),
          crit('Pan-B+ (CD20/PAX5)', panB, panBNeg),
          crit('CD5 & CD10 negative', isNeg(v, 'CD5') && isNeg(v, 'CD10'), isAnyPos(v, 'CD5') || isAnyPos(v, 'CD10')),
          crit('Cyclin D1 negative', isNeg(v, 'Cyclin D1'), isAnyPos(v, 'Cyclin D1')),
        ],
      },
    ];
  }

  if (groupId === 'hodgkin') {
    return [
      {
        entity: CHL,
        gradeLabel: 'WHO-HAEM5 Classic Hodgkin (NS / MC / LR / LD)',
        atlasTarget: ATLAS_TARGETS.dxHodgkin,
        criteria: [
          crit('Scattered HRS / lacunar cells', v.cellSize === MIXED || cyt.some((c) => ['Hodgkin and Reed-Sternberg cells', 'Lacunar cells', 'Mummified cells'].includes(c)), false),
          crit('CD30+ (membranous/Golgi)', isAnyPos(v, 'CD30'), isNeg(v, 'CD30')),
          crit('CD15+ (~75–80%)', isAnyPos(v, 'CD15'), false),
          crit('PAX5 weak & CD20−', isWeak(v, 'PAX5') || (isPos(v, 'PAX5') && isNeg(v, 'CD20')), isNeg(v, 'PAX5') && panT),
          crit('CD45 negative', isNeg(v, 'CD45'), isPos(v, 'CD45')),
        ],
      },
      {
        entity: NLPHL,
        gradeLabel: 'WHO-HAEM5 NLPHL (ICC: NLPBL)',
        atlasTarget: ATLAS_TARGETS.chlNlphl,
        criteria: [
          crit('Nodular growth & LP popcorn cells', cyt.includes('LP (popcorn) cells') || v.pattern === 'Follicular / nodular', v.pattern === 'Diffuse'),
          crit('Strong CD20+ & PAX5+', isPos(v, 'CD20'), isNeg(v, 'CD20')),
          crit('OCT2+ & BOB1+ intact', isAnyPos(v, 'OCT2') && isAnyPos(v, 'BOB1'), isNeg(v, 'OCT2') && isNeg(v, 'BOB1')),
          crit('CD30 & CD15 negative', isNeg(v, 'CD30') && !isAnyPos(v, 'CD15'), isPos(v, 'CD30') || isPos(v, 'CD15')),
          crit('CD21+ FDC nodules / BCL6+', isAnyPos(v, 'CD21') || isAnyPos(v, 'BCL6'), isNeg(v, 'CD21')),
        ],
      },
      {
        entity: 'T-cell/histiocyte-rich large B-cell lymphoma',
        gradeLabel: 'WHO-HAEM5 Large B-cell Hodgkin/NLPHL Mimic',
        atlasTarget: ATLAS_TARGETS.dxHodgkin,
        criteria: [
          crit('Diffuse scattered large cells', v.cellSize === MIXED && v.pattern === 'Diffuse', v.pattern === 'Follicular / nodular'),
          crit('Strong CD20+ / OCT2+', isPos(v, 'CD20'), isNeg(v, 'CD20')),
          crit('CD30 & CD15 negative', isNeg(v, 'CD30') && !isAnyPos(v, 'CD15'), isPos(v, 'CD30') && isPos(v, 'CD15')),
          crit('Absent CD21+ FDC meshworks', isNeg(v, 'CD21'), isPos(v, 'CD21')),
        ],
      },
    ];
  }

  if (groupId === 'tnk') {
    return [
      {
        entity: 'Nodal TFH-cell lymphoma, angioimmunoblastic-type',
        gradeLabel: 'WHO-HAEM5 Nodal TFH Family (AITL)',
        atlasTarget: ATLAS_TARGETS.panelTfh,
        criteria: [
          crit('T-lineage (CD3+ / CD4+)', isAnyPos(v, 'CD3') || isAnyPos(v, 'CD4'), isNeg(v, 'CD3') && panB),
          crit('≥2 TFH markers+', tfh.count >= 2, tfh.neg.length >= 4),
          crit('Expanded CD21+ FDC meshworks', isAnyPos(v, 'CD21'), isNeg(v, 'CD21')),
          crit('Arborising HEVs / clear cells', feat.includes('Proliferated high endothelial venules') || cyt.includes('Clear cytoplasm'), false),
        ],
      },
      {
        entity: 'Nodal TFH-cell lymphoma, follicular-type',
        gradeLabel: 'WHO-HAEM5 Nodal TFH Family (Follicular)',
        atlasTarget: ATLAS_TARGETS.panelTfh,
        criteria: [
          crit('Follicular / nodular pattern', v.pattern === 'Follicular / nodular', v.pattern === 'Diffuse'),
          crit('T-lineage & CD20−', panT && !panB, panB && isNeg(v, 'CD3')),
          crit('≥2 TFH markers+', tfh.count >= 2, tfh.neg.length >= 4),
        ],
      },
      {
        entity: 'ALK-positive anaplastic large cell lymphoma',
        gradeLabel: 'WHO-HAEM5 Mature T-cell (ALK+)',
        atlasTarget: ATLAS_TARGETS.dxTcell,
        criteria: [
          crit('Large hallmark / sinusoidal cells', cyt.includes('Hallmark cells') || v.pattern === 'Sinusoidal' || v.cellSize === 'Large', false),
          crit('Uniform strong CD30+', isPos(v, 'CD30'), isNeg(v, 'CD30')),
          crit('ALK positive', isAnyPos(v, 'ALK'), isNeg(v, 'ALK')),
          crit('PAX5 negative', isNeg(v, 'PAX5'), isPosOrWeak(v, 'PAX5')),
        ],
      },
      {
        entity: 'ALK-negative anaplastic large cell lymphoma',
        gradeLabel: 'WHO-HAEM5 Mature T-cell (ALK−)',
        atlasTarget: ATLAS_TARGETS.panelCd30,
        criteria: [
          crit('Large hallmark / cohesive sheets', cyt.includes('Hallmark cells') || v.pattern === 'Sinusoidal' || v.cellSize === 'Large', false),
          crit('Uniform strong CD30+', isPos(v, 'CD30'), isNeg(v, 'CD30')),
          crit('ALK negative', isNeg(v, 'ALK'), isAnyPos(v, 'ALK')),
          crit('PAX5 & tumour EBER−', isNeg(v, 'PAX5') && v.eber !== 'Positive in the atypical cells', isPosOrWeak(v, 'PAX5') || v.eber === 'Positive in the atypical cells'),
        ],
      },
      {
        entity: 'Peripheral T-cell lymphoma, NOS',
        gradeLabel: 'WHO-HAEM5 Mature T-cell Exclusion Diagnosis',
        atlasTarget: ATLAS_TARGETS.dxTcell,
        criteria: [
          crit('Pan-T+ (CD3/CD2) & CD20−', panT && !panB, isNeg(v, 'CD3') && panB),
          crit('<2 TFH markers (non-TFH)', tfh.count < 2 && tfh.recorded.length >= 2, tfh.count >= 2),
          crit('Not ALK+ ALCL', !isAnyPos(v, 'ALK') && (isNeg(v, 'CD30') || isNeg(v, 'ALK')), isPos(v, 'CD30') && isAnyPos(v, 'ALK')),
          crit('TdT & tumour EBER−', isNeg(v, 'TdT') && v.eber !== 'Positive in the atypical cells', isAnyPos(v, 'TdT') || v.eber === 'Positive in the atypical cells'),
        ],
      },
      {
        entity: 'EBV-positive nodal T- and NK-cell lymphoma',
        gradeLabel: 'WHO-HAEM5 EBV+ Nodal Cytotoxic T/NK',
        atlasTarget: ATLAS_TARGETS.dxTcell,
        criteria: [
          crit('T/NK phenotype (CD3/CD2/CD56)', panT || isAnyPos(v, 'CD56'), panB && isNeg(v, 'CD3')),
          crit('Cytotoxic+ (TIA1/Granzyme B)', isAnyPos(v, 'TIA1') || isAnyPos(v, 'Granzyme B'), isNeg(v, 'TIA1') && isNeg(v, 'Granzyme B')),
          crit('EBER+ in tumour cells', v.eber === 'Positive in the atypical cells', v.eber === 'Negative'),
        ],
      },
      {
        entity: 'T-lymphoblastic leukaemia/lymphoma',
        gradeLabel: 'WHO-HAEM5 Precursor T-lymphoid',
        atlasTarget: ATLAS_TARGETS.dxTcell,
        criteria: [
          crit('Blastoid chromatin', cyt.includes('Blastoid chromatin'), false),
          crit('TdT+ and/or CD34+', isAnyPos(v, 'TdT') || isAnyPos(v, 'CD34'), isNeg(v, 'TdT')),
          crit('T-lineage (CD3/CD7/CD2)', isAnyPos(v, 'CD3') || isAnyPos(v, 'CD7') || isAnyPos(v, 'CD2'), isNeg(v, 'CD3') && panB),
        ],
      },
    ];
  }

  // 'reactive'
  return [
    {
      entity: 'Reactive lymphoid hyperplasia',
      gradeLabel: 'Benign Follicular / Paracortical Hyperplasia',
      atlasTarget: ATLAS_TARGETS.flReactive,
      criteria: [
        crit('Preserved architecture', v.architecture === 'Preserved', v.architecture === 'Effaced'),
        crit('BCL2− reactive germinal centres', isNeg(v, 'BCL2'), isPos(v, 'BCL2') && v.pattern === 'Follicular / nodular'),
        crit('Tingible-body macrophages', bg.includes('Tingible body macrophages'), feat.includes('Absent tingible body macrophages')),
        crit('Polyclonal (if tested)', v.clonIG === 'Polyclonal' || v.clonTR === 'Polyclonal', v.clonIG === 'Clonal' || v.clonTR === 'Clonal'),
      ],
    },
    {
      entity: 'Kikuchi-Fujimoto disease',
      gradeLabel: 'WHO-HAEM5 Tumour-Like Histiocytic Necrotising',
      atlasTarget: ATLAS_TARGETS.dxReactive,
      criteria: [
        crit('Karyorrhectic necrosis, no neutrophils', (feat.includes('Karyorrhectic debris') || feat.includes('Necrosis')) && !bg.includes('Neutrophils'), bg.includes('Neutrophils')),
        crit('CD68+ & MPO+ histiocytes', isAnyPos(v, 'CD68') && isAnyPos(v, 'MPO'), isNeg(v, 'CD68')),
        crit('CD123+ plasmacytoid DCs', isAnyPos(v, 'CD123'), false),
      ],
    },
    {
      entity: 'Castleman disease',
      gradeLabel: 'WHO-HAEM5 Tumour-Like Lymphoproliferation',
      atlasTarget: ATLAS_TARGETS.dxReactive,
      criteria: [
        crit('Preserved / regressed follicles', v.architecture === 'Preserved' || v.architecture === 'Partially effaced', false),
        crit('CD21+ prominent FDC meshworks', isAnyPos(v, 'CD21'), false),
        crit('Cyclin D1 negative', isNeg(v, 'Cyclin D1'), isAnyPos(v, 'Cyclin D1')),
      ],
    },
    {
      entity: 'Granulomatous lymphadenitis',
      gradeLabel: 'Benign Epithelioid Granulomatous Reaction',
      atlasTarget: ATLAS_TARGETS.dxReactive,
      criteria: [
        crit('Epithelioid histiocytes', bg.includes('Epithelioid histiocytes') || v.dx === 'Granulomatous lymphadenitis', false),
        crit('Preserved / reactive background', v.architecture === 'Preserved' || v.architecture === 'Partially effaced', false),
        crit('No CD30+/CD15+ HRS cells', isNeg(v, 'CD30'), isPos(v, 'CD30') && isPos(v, 'CD15')),
      ],
    },
  ];
}

// ---------- Pending QMH IHC / Molecular Work-up Planner ----------

function planWorkup(v, branch, derivedEntity, hansCoo) {
  let neededIhc = [];
  const recommendedSpecial = [];
  const recommendedMol = [];
  const mycPct = num(v.mycPct);
  const bcl2Pct = num(v.bcl2Pct);
  const rawDual = mycPct !== null && bcl2Pct !== null && mycPct >= 40 && bcl2Pct >= 50;

  if (branch === 'large_b') {
    if (!hasPanB(v)) neededIhc.push('CD20', 'CD3');
    if (isNeg(v, 'CD20') && !isRecorded(v, 'PAX5')) neededIhc.push('PAX5', 'CD79a');
    if (derivedEntity === 'B-lymphoblastic leukaemia/lymphoma' || isAnyPos(v, 'TdT')) {
      neededIhc.push('PAX5', 'CD79a', 'TdT', 'CD34', 'CD3', 'Ki-67');
    } else if (derivedEntity === 'Burkitt lymphoma') {
      neededIhc.push('CD20', 'CD10', 'BCL6', 'BCL2', 'Ki-67', 'TdT');
      if (!v.fishMYC || v.fishMYC === 'Not performed') recommendedMol.push('MYC break-apart FISH');
    } else if (derivedEntity === 'Plasmablastic lymphoma') {
      neededIhc.push('CD138', 'MUM1', 'CD20', 'PAX5', 'Kappa', 'Lambda', 'EBER ISH', 'Ki-67');
    } else {
      if (!hansCoo && (!v.coo || v.coo === 'Auto (Hans)')) neededIhc.push('CD10', 'BCL6', 'MUM1');
      neededIhc.push('BCL2', 'c-MYC', 'Ki-67', 'EBER ISH');
      if (arr(v.cytology).includes('Blastoid chromatin')) neededIhc.push('TdT', 'Cyclin D1');
      if (!v.fishMYC || v.fishMYC === 'Not performed') {
        recommendedMol.push('MYC break-apart FISH');
      }
      if ((v.fishMYC === 'Rearranged' || v.dx === DOUBLE_HIT || dualExpressor(v) || rawDual)
        && (!v.fishBCL2 || v.fishBCL2 === 'Not performed')) {
        recommendedMol.push('BCL2 & BCL6 FISH');
      }
    }
  } else if (branch === 'small_b') {
    if (v.dx === 'Mantle cell lymphoma' || derivedEntity === 'Mantle cell lymphoma') {
      neededIhc.push('CD20', 'CD5', 'Cyclin D1', 'Ki-67');
      if (isNeg(v, 'Cyclin D1')) {
        neededIhc.push('SOX11');
        if (!str(v.fishOther)) recommendedMol.push('CCND1 / CCND2 / CCND3 FISH');
      }
    } else if (v.dx === 'Chronic lymphocytic leukaemia/small lymphocytic lymphoma'
      || derivedEntity === 'Chronic lymphocytic leukaemia/small lymphocytic lymphoma') {
      neededIhc.push('CD20', 'CD5', 'CD23', 'LEF1', 'Cyclin D1', 'Ki-67');
    } else if (v.dx === FL || v.dx === 'Follicular large B-cell lymphoma'
      || derivedEntity === FL || derivedEntity === 'Follicular large B-cell lymphoma'
      || v.pattern === 'Follicular / nodular') {
      neededIhc.push('CD20', 'CD3', 'CD10', 'BCL6', 'BCL2', 'CD21', 'Ki-67');
      if (isNeg(v, 'BCL2') && v.dx === FL && (!v.fishBCL2 || v.fishBCL2 === 'Not performed')) {
        recommendedMol.push('BCL2 break-apart FISH');
      }
    } else {
      neededIhc.push('CD20', 'CD3', 'CD5', 'CD10', 'BCL2', 'Cyclin D1', 'CD23', 'LEF1', 'Ki-67');
      if (arr(v.cytology).includes('Plasmacytoid differentiation')) {
        neededIhc.push('CD138', 'Kappa', 'Lambda');
      }
    }
  } else if (branch === 'hodgkin') {
    if (v.dx === NLPHL || derivedEntity === NLPHL) {
      neededIhc.push('CD20', 'CD3', 'PAX5', 'OCT2', 'BOB.1', 'BCL6', 'CD30', 'CD15', 'CD21');
    } else if (v.dx === 'T-cell/histiocyte-rich large B-cell lymphoma'
      || derivedEntity === 'T-cell/histiocyte-rich large B-cell lymphoma') {
      neededIhc.push('CD20', 'CD3', 'PAX5', 'OCT2', 'BOB.1', 'CD30', 'CD15', 'CD21');
    } else {
      neededIhc.push('CD30', 'CD15', 'PAX5', 'CD20', 'CD3', 'CD45', 'MUM1', 'EBER ISH');
      if (isAnyPos(v, 'CD20')) neededIhc.push('OCT2', 'BOB.1', 'CD21');
      if (isNeg(v, 'PAX5')) neededIhc.push('ALK');
    }
  } else if (branch === 'tnk') {
    const tfh = countTfh(v);
    if (v.dx?.includes('anaplastic large cell') || (isAnyPos(v, 'CD30') && (isAnyPos(v, 'ALK') || isNeg(v, 'ALK')))) {
      neededIhc.push('CD3', 'CD2', 'CD30', 'ALK', 'EMA', 'TIA-1', 'PAX5', 'Ki-67');
    } else if (v.dx === 'T-lymphoblastic leukaemia/lymphoma' || isAnyPos(v, 'TdT')) {
      neededIhc.push('CD3', 'CD7', 'TdT', 'CD34', 'PAX5', 'Ki-67');
    } else if (v.dx?.includes('NK/T') || v.dx?.includes('NK-cell') || isAnyPos(v, 'CD56')) {
      neededIhc.push('CD3', 'CD2', 'CD56', 'TIA-1', 'EBER ISH', 'Ki-67');
    } else {
      neededIhc.push('CD3', 'CD4', 'CD8', 'CD20', 'ICOS', 'CXCL13', 'CD10', 'BCL6', 'CD21', 'CD30', 'EBER ISH', 'Ki-67');
      if (tfh.count < 2 && (!v.clonTR || v.clonTR === 'Not performed')) {
        recommendedMol.push('TR gene rearrangement clonality');
      }
    }
  } else {
    // reactive
    if (v.dx === 'Kikuchi-Fujimoto disease' || derivedEntity === 'Kikuchi-Fujimoto disease' || arr(v.features).includes('Karyorrhectic debris')) {
      neededIhc.push('CD68', 'MPO', 'CD3', 'CD20', 'Ki-67');
    } else if (v.dx === 'Granulomatous lymphadenitis' || derivedEntity === 'Granulomatous lymphadenitis') {
      recommendedSpecial.push('ZN', 'GMS');
    } else if (v.dx === 'Castleman disease' || derivedEntity === 'Castleman disease') {
      neededIhc.push('CD20', 'CD3', 'CD21', 'HHV8', 'CD138', 'Kappa', 'Lambda');
    } else if (v.dx !== 'Reactive lymphoid hyperplasia' || v.architecture !== 'Preserved') {
      neededIhc.push('CD20', 'CD3', 'BCL2', 'Ki-67');
    }
  }

  const recommendedIhc = missingQmhStains(v, neededIhc);
  return { recommendedIhc, recommendedSpecial, recommendedMol };
}

// ---------- Primary Derivation Entry Point ----------

/**
 * Pure WHO-HAEM5 / ICC algorithmic derivation for `lymphoma_node`.
 */
export function deriveLymphoma(values = {}) {
  const v = values || {};
  const branch = detectLymphomaBranch(v);
  const branchLabel = BRANCH_LABELS[branch] || BRANCH_LABELS.large_b;
  const tfh = countTfh(v);
  const hansCoo = hansOf(v);
  const effectiveCoo = cellOfOrigin(v);
  const mycPct = num(v.mycPct);
  const bcl2Pct = num(v.bcl2Pct);
  const rawDualExp = hasMarker(v, 'MYC') && hasMarker(v, 'BCL2')
    && mycPct !== null && bcl2Pct !== null && mycPct >= 40 && bcl2Pct >= 50;
  const isDualExp = dualExpressor(v) || (DUAL_DX.includes(v.dx || DLBCL) && rawDualExp && !v.dx);
  const cb = int(v.cbCount);
  const derivedFlGrade = cb !== null ? gradeForCount(cb) : '';

  const { entity: derivedEntity, basis: derivationBasis } = deriveEntityFromFindings(v, branch);
  const explicitDx = str(v.dx);
  const effectiveEntity = derivedEntity || explicitDx || '';

  // Detect WHO-HAEM5 mandatory reclassification triggers against the currently selected `v.dx`
  let reclassification = null;
  if (v.fishMYC === 'Rearranged' && v.fishBCL2 === 'Rearranged' && explicitDx && B_CELL.includes(explicitDx) && explicitDx !== DOUBLE_HIT) {
    reclassification = {
      targetDx: DOUBLE_HIT,
      reason: 'Concurrent MYC and BCL2 rearrangements trigger WHO-HAEM5 reclassification to DLBCL/HGBL with MYC and BCL2 rearrangements.',
    };
  } else if (explicitDx === DOUBLE_HIT && v.fishMYC === 'Rearranged' && v.fishBCL6 === 'Rearranged' && v.fishBCL2 !== 'Rearranged') {
    reclassification = {
      targetDx: DLBCL,
      reason: 'WHO-HAEM5 excludes MYC + BCL6 without BCL2 from DLBCL/HGBL-MYC/BCL2 — classify as DLBCL, NOS or HGBL, NOS.',
    };
  } else if (explicitDx === DLBCL && v.eber === 'Positive in the atypical cells' && !(v.fishMYC === 'Rearranged' && v.fishBCL2 === 'Rearranged')) {
    reclassification = {
      targetDx: 'EBV-positive diffuse large B-cell lymphoma',
      reason: 'EBER positivity in the neoplastic large B cells triggers WHO-HAEM5 reclassification to EBV-positive diffuse large B-cell lymphoma.',
    };
  }

  const manualCooConflict = Boolean(
    explicitDx === DLBCL
    && (v.coo === 'GCB type' || v.coo === 'Non-GCB type')
    && hansCoo
    && v.coo.toLowerCase() !== hansCoo.toLowerCase()
  );

  const funnelSteps = buildFunnelSteps(v, {
    branch,
    derivedEntity,
    hansCoo,
    isDualExp,
    rawDualExp,
    tfh,
  });

  const { recommendedIhc, recommendedSpecial, recommendedMol } = planWorkup(v, branch, derivedEntity, hansCoo);
  const studiesPending = [v.fishMYC, v.fishBCL2, v.fishBCL6, v.clonIG, v.clonTR, v.flow].includes('Pending');

  // Next actionable recommendation line
  let nextTest = '';
  if (reclassification) {
    nextTest = `Reclassify diagnosis -> ${reclassification.targetDx}`;
  } else if (recommendedIhc.length > 0) {
    nextTest = `${recommendedIhc.slice(0, 6).join(', ')}${recommendedIhc.length > 6 ? ` (+${recommendedIhc.length - 6} more)` : ''}`;
  } else if (recommendedMol.length > 0) {
    nextTest = recommendedMol.join('; ');
  } else if (recommendedSpecial.length > 0) {
    nextTest = `Special stains: ${recommendedSpecial.join(', ')}`;
  } else if (branch === 'small_b' && (explicitDx === FL || derivedEntity === FL) && (!v.flGrade || v.flGrade === 'Not graded') && cb === null) {
    nextTest = 'Count centroblasts/HPF or select FL grade';
  } else if (branch === 'hodgkin' && (explicitDx === CHL || derivedEntity === CHL) && (!v.chlSubtype || v.chlSubtype === 'Not subtyped')) {
    nextTest = 'Select Classic Hodgkin morphological subtype';
  }

  // Concise qualifier pill & headline
  let qualifierBadge = '';
  const shownDx = explicitDx || derivedEntity;
  if (shownDx === DLBCL && (effectiveCoo || hansCoo)) {
    qualifierBadge = effectiveCoo || hansCoo;
  } else if (shownDx === FL) {
    const fg = (v.flGrade && v.flGrade !== 'Not graded') ? v.flGrade : derivedFlGrade;
    if (fg) qualifierBadge = fg;
  } else if (shownDx === CHL && v.chlSubtype && v.chlSubtype !== 'Not subtyped') {
    qualifierBadge = v.chlSubtype === 'Nodular sclerosis' && v.bnli && v.bnli !== 'Not graded'
      ? `${v.chlSubtype} · ${v.bnli} (BNLI)`
      : v.chlSubtype;
  } else if (branch === 'tnk' && tfh.count > 0) {
    qualifierBadge = `TFH ${tfh.count}/5`;
  }

  const headline = shownDx
    ? `${shownDx}${qualifierBadge && !qualifierBadge.startsWith('TFH') ? `, ${qualifierBadge}` : ''}`
    : '';

  const patchOnHold = {};
  if (branch === 'large_b' && recommendedMol.some((m) => /MYC/i.test(m)) && (!v.fishMYC || v.fishMYC === 'Not performed')) {
    patchOnHold.fishMYC = 'Pending';
  }
  if (branch === 'large_b' && recommendedMol.some((m) => /BCL2/i.test(m))) {
    if (!v.fishBCL2 || v.fishBCL2 === 'Not performed') patchOnHold.fishBCL2 = 'Pending';
    if (!v.fishBCL6 || v.fishBCL6 === 'Not performed') patchOnHold.fishBCL6 = 'Pending';
  }

  return {
    branch,
    branchLabel,
    explicitDx,
    derivedEntity,
    effectiveEntity,
    headline,
    qualifierBadge,
    hansCoo,
    effectiveCoo,
    isDualExpressor: isDualExp,
    rawDualExpressor: rawDualExp,
    tfhCount: tfh.count,
    tfhPositiveMarkers: tfh.pos,
    derivedFlGrade,
    reclassification,
    hasOverride: Boolean(reclassification || manualCooConflict),
    manualCooConflict,
    studiesPending,
    derivationBasis,
    nextTest,
    recommendedIhc,
    recommendedSpecial,
    recommendedMol,
    patchOnHold,
    funnelSteps,
    discriminatorCards: buildLymphomaMatrixCards(branch, v),
  };
}

// ---------- Normalised View Model & Drawer Renderer ----------

/**
 * Build the normalised `view` object consumed by `renderAlgoDrawer` (`src/algodrawer.js`).
 */
export function buildLymphomaAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveLymphoma(v);

  const validGroups = LYMPHOMA_MATRIX_GROUPS.map((g) => g.id);
  const requestedGroup = str(drawerState?.matrixGroup || drawerState?.matrixFamily);
  const activeMatrixGroup = validGroups.includes(requestedGroup) ? requestedGroup : d.branch;

  const rawCards = activeMatrixGroup === d.branch
    ? d.discriminatorCards
    : buildLymphomaMatrixCards(activeMatrixGroup, v);

  const selectedEntity = d.explicitDx || d.derivedEntity;
  const matrixCards = rawCards.map((card) => ({
    ...card,
    isSelected: selectedEntity === card.entity,
    chooseLabel: 'Choose entity',
    choosePatch: { dx: card.entity },
  }));

  const contextPills = [];
  if (str(v.procedure)) contextPills.push(str(v.procedure));
  if (v.received === 'Slides for review') contextPills.push('Slide review');
  if (d.hansCoo && d.branch === 'large_b') contextPills.push(`Hans: ${d.hansCoo}`);
  if (d.isDualExpressor || d.rawDualExpressor) contextPills.push('Dual expressor');
  if (d.branch === 'tnk' && d.tfhCount > 0) contextPills.push(`TFH ${d.tfhCount}/5`);

  const stripPills = [];
  if (d.qualifierBadge) {
    stripPills.push({ text: d.qualifierBadge, cls: 'cns-grade-pill' });
  }
  if (d.isDualExpressor) {
    stripPills.push({ text: 'Dual expressor', cls: 'cns-grade-pill' });
  }
  if (d.studiesPending) {
    stripPills.push({ text: 'Studies pending', cls: 'cns-stage-pill is-prelim' });
  }
  if (d.reclassification) {
    stripPills.push({ text: 'WHO-HAEM5 reclassify', cls: 'cns-stage-pill is-prelim' });
  }

  const clearPatch = d.reclassification
    ? { dx: d.reclassification.targetDx }
    : { coo: 'Auto (Hans)' };

  return {
    rawDerivation: d,
    badge: 'WHO-HAEM5 / ICC Algorithm',
    title: d.branchLabel,
    contextPills,
    stripAriaLabel: 'WHO-HAEM5 / ICC lymphoma algorithmic summary',
    stripTitle: d.headline || d.effectiveEntity || d.branchLabel,
    stripPills,
    stripNext: d.reclassification
      ? d.reclassification.reason
      : (d.nextTest ? `Next gate: ${d.nextTest}` : (d.derivationBasis || 'All essential WHO-HAEM5 gates recorded')),
    funnelSteps: d.funnelSteps,
    matrixGroups: LYMPHOMA_MATRIX_GROUPS.map((grp) => ({
      id: grp.id,
      label: grp.label,
      shortLabel: grp.shortLabel,
      title: grp.label,
      matched: d.branch === grp.id,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: d.reclassification
        ? 'WHO-HAEM5 Reclassification Triggered'
        : (d.studiesPending ? 'Working Assessment (Studies Pending)' : 'Derived WHO-HAEM5 Assessment'),
      headline: d.headline || 'Awaiting morphology & immunophenotype',
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis || 'All essential WHO-HAEM5 gates recorded',
      hasOverride: d.hasOverride,
      overrideBadge: d.reclassification ? 'WHO-HAEM5 conflict' : 'Manual COO override',
      clearLabel: d.reclassification ? 'Apply WHO-HAEM5 dx' : 'Auto (Hans)',
      clearTitle: d.reclassification
        ? d.reclassification.reason
        : 'Reset Cell of origin back to Auto (Hans)',
      clearPatch,
      holdAction: {
        label: '\u25f7 Queue Hold & Stains',
        title: [
          d.recommendedIhc.length ? `Queue QMH IHC/ISH (${d.recommendedIhc.join(', ')})` : '',
          d.recommendedSpecial.length ? `Special stains (${d.recommendedSpecial.join(', ')})` : '',
          d.recommendedMol.length ? `Molecular/FISH (${d.recommendedMol.join('; ')})` : '',
        ].filter(Boolean).join(' \u00b7 ') || 'Queue pending lymphoma studies',
        recommendedIhc: d.recommendedIhc,
        recommendedSpecial: d.recommendedSpecial,
        recommendedMol: d.recommendedMol,
        patchOnHold: d.patchOnHold,
      },
    },
  };
}

/**
 * Thin Layout-B wrapper around `renderAlgoDrawer` for `lymphoma_node`.
 */
export function renderLymphomaAlgoDrawer(container, ctx = {}) {
  const view = ctx.view || buildLymphomaAlgoView(ctx.part?.values || {}, ctx.drawerState || {});
  return renderAlgoDrawer(container, {
    ...ctx,
    view,
    onSelectMatrixGroup: ctx.onSelectMatrixGroup || ctx.onSelectMatrixFamily || (() => {}),
    onChooseMatrixCard: ctx.onChooseMatrixCard || ctx.onChooseMatrixEntity || ((card) => {
      if (card?.choosePatch && ctx.onApplyPatch) ctx.onApplyPatch(card.choosePatch, `Chose "${card.entity}"`);
      else if (card?.entity && ctx.onSetField) ctx.onSetField('dx', card.entity);
    }),
    onClearOverrides: ctx.onClearOverrides || ((patch) => {
      if (patch && ctx.onApplyPatch) ctx.onApplyPatch(patch, 'Applied WHO-HAEM5 auto-derived setting');
    }),
  });
}
