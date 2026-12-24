/**
 * 4-Template Shared Nodal & Exfoliative Cytopathology Algorithmic Workstation (`src/cytoalgo.js`).
 *
 * Pure zero-DOM British-English ES module powering the Layout-B Slide-over Diagnostic Algorithm
 * Drawer (`src/algodrawer.js`) and top algorithmic summary strip across four cytology templates:
 *   1. `lymph_node_fna`       — WHO / IAC-IARC Sydney System (L1-L5), EBUS-TBNA / EUS-FNA & CUP Engine
 *   2. `urine_cytology`       — The Paris System 2.0 4-Criterion HGUC Calculator, LGUN & Decoy Traps
 *   3. `effusion_cytology`    — The International System (TIS), IMIG 2024 BAP1/MTAP/Claudin-4 & CUP Engine
 *   4. `respiratory_cytology` — WHO / Papanicolaou Society (PSC), Sputum Macrophage Gate & IASLC Triage
 *
 * Strictly zero DOM globals, zero patient identifiers, and zero hidden report mutations —
 * every quick-pill and Matrix card writes transparently to real schema fields, and textbook rules,
 * ROM tables, and diagnostic caveats stay inside the drawer without leaking into released prose.
 */

import {
  SYDNEY,
  PARIS,
  TIS,
  PSC_RESPIRATORY,
} from '../generators/cytology.js';
import {
  deriveCupCoordinate,
  CK7_CK20_QUADRANTS,
  canonMarker,
  normalizeIhcMap,
} from './cupalgo.js';
import {
  resolveAtlasTarget,
  renderAlgoDrawer,
} from './algodrawer.js';

export { resolveAtlasTarget, CK7_CK20_QUADRANTS };

export const CYTO_ALGO_TEMPLATE_IDS = Object.freeze([
  'lymph_node_fna',
  'urine_cytology',
  'effusion_cytology',
  'respiratory_cytology',
]);

export function cytoAlgoSupported(schemaOrId) {
  const id = typeof schemaOrId === 'string' ? schemaOrId : schemaOrId?.id;
  return CYTO_ALGO_TEMPLATE_IDS.includes(id);
}

// ---------- Shared Pure Helpers & QMH In-House Stain Grounding ----------

const str = (x) => String(x ?? '').trim();
const arr = (x) => (Array.isArray(x) ? x.filter(Boolean) : (x ? [x] : []));
const stripDot = (s) => String(s || '').trim().replace(/[.;:\s]+$/, '');
const num = (v) => {
  const raw = String(v ?? '').trim().replace(/\s*m[lL]\b.*$/, '');
  if (!raw) return null;
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : null;
};

const listJoin = (items) => {
  const a = (items || []).filter(Boolean);
  if (a.length <= 1) return a[0] || '';
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};

function toggleInOrderedList(currentList, item, canonicalOrder = null) {
  const cur = arr(currentList);
  const next = cur.includes(item)
    ? cur.filter((x) => x !== item)
    : [...cur, item];
  if (Array.isArray(canonicalOrder) && canonicalOrder.length > 0) {
    return next.sort((a, b) => {
      const ia = canonicalOrder.indexOf(a);
      const ib = canonicalOrder.indexOf(b);
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }
  return next;
}

function ensureInOrderedList(currentList, addItems = [], removeItems = [], canonicalOrder = null) {
  const removeSet = new Set(removeItems);
  const next = arr(currentList).filter((x) => !removeSet.has(x));
  for (const item of addItems) {
    if (item && !next.includes(item)) next.push(item);
  }
  if (Array.isArray(canonicalOrder) && canonicalOrder.length > 0) {
    return next.sort((a, b) => {
      const ia = canonicalOrder.indexOf(a);
      const ib = canonicalOrder.indexOf(b);
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }
  return next;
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
 * Exact QMH `displayName`s verified against `src/ihcinventory.js` (`HOSPITAL_IHC_INVENTORY`).
 * Every antibody or ISH probe queued into `recommendedIhc` is strictly filtered through this set.
 * (Send-out / non-inventory assays such as `BAP1`, `MTAP`, `Claudin-4`, `MOC-31`, `INSM1` can be
 * recorded on form fields or `ancillary` when available, and queued via `recommendedMol` if needed,
 * never emitted as invalid QMH `recommendedIhc` codes.)
 */
export const QMH_CYTO_DISPLAY_STAINS = Object.freeze(new Set([
  'AE1/AE3',
  'MNF116',
  'CAM 5.2',
  'CK7',
  'CK19',
  'CK20',
  'CK5/6',
  '34betaE12',
  'Ber-EP4',
  'Calretinin',
  'WT1',
  'HBME-1',
  'mCEA',
  'pCEA',
  'EMA',
  'TTF-1',
  'Napsin A',
  'p40',
  'p63',
  'p16',
  'p53',
  'ALK',
  'PD-L1',
  'GATA3',
  'ER',
  'PR',
  'HER2',
  'GCDFP-15',
  'CDX2',
  'SATB2',
  'Claudin 18',
  'PAX8',
  'CA-IX',
  'CD10',
  'AMACR',
  'NKX3.1',
  'PSA',
  'PSAP',
  'Thyroglobulin',
  'Calcitonin',
  'BRAF V600E',
  'HepPar-1',
  'Arginase-1',
  'Glypican-3',
  'Synaptophysin',
  'Chromogranin A',
  'CD56',
  'SSTR2A',
  'Ki-67',
  'SOX10',
  'S100',
  'Melan-A',
  'HMB45',
  'PRAME',
  'CD45',
  'CD20',
  'CD19',
  'CD79a',
  'PAX5',
  'CD3',
  'CD5',
  'CD23',
  'BCL2',
  'BCL6',
  'MUM1',
  'Cyclin D1',
  'SOX11',
  'c-MYC',
  'CD30',
  'CD15',
  'CD138',
  'TdT',
  'EBER ISH',
  'Kappa ISH',
  'Lambda ISH',
  'HHV8',
  'CMV',
  'HSV',
  'SV40',
  'Pneumocystis',
  'SALL4',
  'OCT3/4',
  'PLAP',
  'DOG1',
  'CD117',
  'Desmin',
  'SMA',
  'SMARCA4',
  'INI1',
]));

export const CANONICAL_CYTO_SPECIAL_STAINS = Object.freeze(new Set([
  'PAS',
  'PAS-D',
  'GMS',
  'ZN',
  'Modified ZN',
  'Mucicarmine',
  'Perls Prussian blue',
  'Giemsa',
  'Gram',
  'Alcian blue',
  'Alcian blue / PAS',
  'Congo red',
  'Fontana-Masson',
]));

const CYTO_EXTRA_ALIASES = Object.freeze({
  eber: 'EBER ISH',
  eberish: 'EBER ISH',
  ebvish: 'EBER ISH',
  cd15: 'CD15',
  leum1: 'CD15',
  cd5: 'CD5',
  cd23: 'CD23',
  cd19: 'CD19',
  cd138: 'CD138',
  bcl2: 'BCL2',
  bcl6: 'BCL6',
  mum1: 'MUM1',
  cyclind1: 'Cyclin D1',
  bcl1: 'Cyclin D1',
  sox11: 'SOX11',
  cmyc: 'c-MYC',
  tdt: 'TdT',
  sv40: 'SV40',
  cmv: 'CMV',
  hsv: 'HSV',
  hhv8: 'HHV8',
  pdl1: 'PD-L1',
  alkd5f3: 'ALK',
  moc31: 'MOC31',
});

function rawStainKey(s) {
  return String(s || '')
    .replace(/\u03b2/gi, 'beta')
    .toLowerCase()
    .replace(/[\s_\-–./()*]+/g, '');
}

export function canonCytoMarker(raw) {
  const clean = stripDot(String(raw || '').replace(/\s*\([^()]*\)\s*$/, ''));
  if (!clean) return '';
  const k = rawStainKey(clean);
  if (Object.prototype.hasOwnProperty.call(CYTO_EXTRA_ALIASES, k)) {
    return CYTO_EXTRA_ALIASES[k];
  }
  return canonMarker(clean);
}

function printedCytoMarker(raw) {
  const c = canonCytoMarker(raw);
  if (c === 'MOC31') return 'MOC-31';
  return c || stripDot(raw);
}

function normaliseCytoIhcState(val) {
  if (val === true) return 'pos';
  if (val === false) return 'neg';
  if (val === null || val === undefined) return null;
  const s = String(val).trim().toLowerCase();
  if (!s || s === 'not performed' || s === 'not done' || s === 'pending' || s === 'clear' || s === 'remove') {
    return null;
  }
  if (/^(?:lost|loss)$/.test(s)) return 'lost';
  if (/^(?:focal(?:ly)?|focal\s+positive|\+\/-|\u00b1)/.test(s)) return 'focal';
  if (/^(?:weak(?:ly)?)/.test(s)) return 'weak';
  if (/^(?:\+{1,3}|\+ve|pos|positive)$/.test(s)) return 'pos';
  if (/^(?:-|−|–|-ve|neg|negative)$/.test(s)) return 'neg';
  return null;
}

const IHC_SENTENCE_RE = /^(?:immunostaining|immunocytochemistry|immunohistochemistry)\b/i;

function splitAncillarySentences(rawText) {
  const trimmed = String(rawText || '').trim().replace(/\.+$/, '');
  if (!trimmed) return [];
  return trimmed
    .split(/\.\s+(?=[A-Z])|;\s+(?=(?:Immunostaining|Immunocytochemistry|Immunohistochemistry|Flow\s+cytometry|ZN|GMS|Special\s+stain|In\s+situ)\b)/)
    .map((s) => s.trim().replace(/\.+$/, ''))
    .filter(Boolean);
}

function parseIhcClauseEntries(sentence) {
  const entries = [];
  const seen = new Set();
  const push = (rawName, result) => {
    const cleaned = stripDot(
      String(rawName || '')
        .replace(/,\s*(?:while|supporting|confirming|consistent\s+with|in\s+keeping\s+with|favouring)\b.*$/i, '')
        .replace(/\s+expression$/i, '')
    );
    if (!cleaned) return;
    const canon = canonCytoMarker(cleaned);
    if (!canon || seen.has(canon)) return;
    seen.add(canon);
    entries.push({ name: canon, label: printedCytoMarker(cleaned), result });
  };

  const clean = String(sentence || '')
    .trim()
    .replace(/\.+$/, '')
    .replace(/,\s*(?:while|supporting|confirming|consistent\s+with|in\s+keeping\s+with|favouring)\b.*$/i, '');

  const body = clean
    .replace(/^(?:immunostaining|immunocytochemistry|immunohistochemistry)\s+(?:on\s+the\s+cell\s+block\s+)?shows\s+/i, '')
    .replace(/^(?:the\s+)?(?:tumour\s+cells|malignant\s+cells|atypical\s+cells|lesional\s+cells|neoplastic\s+cells|lymphoid\s+cells|cells)\s+to\s+be\s+/i, '');

  const chunks = body.split(
    /(?:,\s*(?:and\s+)?|\s+and\s+|;\s*)(?=(?:focally\s+positive|weakly\s+positive|positive|negative)\s+for\b|(?:with\s+)?loss\s+of\b)/i
  );

  for (const ch of chunks) {
    const t = ch.trim();
    const lossMatch = /^(?:with\s+)?loss\s+of\s+(.+?)(?:\s+expression(?:\s+in\s+the\s+[a-z\s]+)?)?$/i.exec(t);
    if (lossMatch) {
      for (const tok of lossMatch[1].split(/\s*,\s*|\s+and\s+/)) push(tok, 'lost');
      continue;
    }
    const m = /^(focally\s+positive|weakly\s+positive|positive|negative)\s+for\s+(.+)$/i.exec(t);
    if (!m) continue;
    const kind = m[1].toLowerCase();
    const res = kind.startsWith('focal') ? 'focal'
      : kind.startsWith('weak') ? 'weak'
        : kind.startsWith('neg') ? 'neg' : 'pos';
    for (const tok of m[2].split(/\s*,\s*|\s+and\s+/)) push(tok, res);
  }

  if (!entries.length) {
    const fallbackMap = normalizeIhcMap(clean);
    for (const [k, v] of Object.entries(fallbackMap)) {
      const canon = canonCytoMarker(k);
      if (canon && !seen.has(canon)) {
        seen.add(canon);
        entries.push({ name: canon, label: printedCytoMarker(canon), result: v });
      }
    }
  }

  return entries;
}

function buildCytoAncillaryIhcSentence(entries, cellNoun = 'tumour cells') {
  if (!Array.isArray(entries) || !entries.length) return '';
  const noun = stripDot(cellNoun) || 'tumour cells';
  const by = (r) => entries.filter((e) => e.result === r).map((e) => e.label || printedCytoMarker(e.name));
  const pos = by('pos');
  const focal = by('focal');
  const weak = by('weak');
  const neg = by('neg');
  const lost = by('lost');

  const bits = [];
  if (pos.length) bits.push(`positive for ${listJoin(pos)}`);
  if (focal.length) bits.push(`focally positive for ${listJoin(focal)}`);
  if (weak.length) bits.push(`weakly positive for ${listJoin(weak)}`);
  if (neg.length) bits.push(`negative for ${listJoin(neg)}`);

  if (bits.length && lost.length) {
    return `Immunostaining on the cell block shows the ${noun} to be ${listJoin(bits)}, with loss of ${listJoin(lost)} expression`;
  }
  if (bits.length) {
    return `Immunostaining on the cell block shows the ${noun} to be ${listJoin(bits)}`;
  }
  if (lost.length) {
    return `Immunostaining on the cell block shows loss of ${listJoin(lost)} expression in the ${noun}`;
  }
  return '';
}

/**
 * Extract a canonical `{ [marker]: 'pos' | 'focal' | 'weak' | 'neg' | 'lost' }` map
 * from `values.ancillary` free-text cell-block prose or shorthand tokens.
 */
export function extractCytoAncillaryIhcMap(rawAncillary) {
  const sentences = splitAncillarySentences(rawAncillary);
  const out = {};
  for (const s of sentences) {
    const entries = parseIhcClauseEntries(s);
    for (const e of entries) {
      out[e.name] = e.result;
    }
  }
  return out;
}

/**
 * Round-trip atomic cell-block IHC toggle in `values.ancillary`.
 * Preserves any non-IHC sentences (e.g. flow cytometry or ZN/GMS special stains) and omits
 * trailing periods so `generators/cytology.js` (`${stripDot(v.ancillary)}.`) never emits `..`.
 */
export function toggleCytoAncillaryIhcPatch(values = {}, stain, state = 'pos', { cellNoun = 'tumour cells' } = {}) {
  const v = values || {};
  const targetCanon = canonCytoMarker(stain);
  if (!targetCanon) return { ancillary: String(v.ancillary || '').trim().replace(/\.+$/, '') };

  const desired = normaliseCytoIhcState(state);
  const sentences = splitAncillarySentences(v.ancillary);
  let ihcIdx = sentences.findIndex((s) => IHC_SENTENCE_RE.test(s));
  if (ihcIdx === -1 && sentences.length === 1) {
    const probe = parseIhcClauseEntries(sentences[0]);
    if (probe.length > 0 && !/\b(?:GMS|ZN|Ziehl|flow\s+cytometry|culture)\b/i.test(sentences[0])) {
      ihcIdx = 0;
    }
  }

  const existingEntries = ihcIdx >= 0 ? parseIhcClauseEntries(sentences[ihcIdx]) : [];
  const nextEntries = [];
  let matched = false;
  for (const e of existingEntries) {
    if (e.name === targetCanon) {
      matched = true;
      if (desired !== null && e.result !== desired) {
        nextEntries.push({ name: targetCanon, label: printedCytoMarker(stain), result: desired });
      }
    } else {
      nextEntries.push(e);
    }
  }
  if (!matched && desired !== null) {
    nextEntries.push({ name: targetCanon, label: printedCytoMarker(stain), result: desired });
  }

  const builtIhc = buildCytoAncillaryIhcSentence(nextEntries, cellNoun);
  const nextSentences = [];
  if (ihcIdx >= 0) {
    for (let i = 0; i < sentences.length; i += 1) {
      if (i === ihcIdx) {
        if (builtIhc) nextSentences.push(builtIhc);
      } else {
        nextSentences.push(sentences[i]);
      }
    }
  } else {
    nextSentences.push(...sentences);
    if (builtIhc) nextSentences.push(builtIhc);
  }

  return {
    ancillary: nextSentences.join('. ').replace(/\.+$/, ''),
  };
}

// ============================================================================
// ADAPTER 1 — `lymph_node_fna` (WHO / IAC-IARC Sydney System L1-L5 & CUP)
// ============================================================================

const LN_FNA_FEATURES_ORDER = Object.freeze([
  'Polymorphous lymphoid population',
  'Lymphoglandular bodies',
  'Tingible-body macrophages',
  'Epithelioid granulomas',
  'Multinucleated giant cells',
  'Necrosis',
  'Suppurative inflammation',
  'Anthracotic macrophages',
  'Bronchial epithelial cells and cartilage',
  'Monotonous small lymphoid population',
  'Monotonous medium to large lymphoid population',
  'Cohesive epithelial clusters',
  'Keratinisation',
  'Papillary architecture',
  'Nuclear grooves',
  'Intranuclear pseudoinclusions',
  'Marked pleomorphism',
  'Mitoses',
]);

export const LYMPH_NODE_FNA_MATRIX_GROUPS = Object.freeze([
  Object.freeze({
    id: 'reactive_infectious',
    label: 'Reactive, EBUS Adequacy & Granulomatous',
    shortLabel: 'Reactive & Infectious',
    title: 'Sydney L1 EBUS bronchial-wall trap, L2 reactive hyperplasia, anthracosis & granulomatous lymphadenitis',
  }),
  Object.freeze({
    id: 'lymphoma_hodgkin',
    label: 'Lymphoproliferative & Classic Hodgkin',
    shortLabel: 'Lymphoma & Hodgkin',
    title: 'Sydney L3 atypical lymphoid, L4/L5 small- & large-cell non-Hodgkin lymphomas, and classic Hodgkin lymphoma',
  }),
  Object.freeze({
    id: 'metastatic_thoracic_hn',
    label: 'Metastatic Thoracic, Head/Neck & Thyroid',
    shortLabel: 'Thoracic & Head/Neck',
    title: 'Metastatic pulmonary adenocarcinoma, SCC, SCLC, EBER+ nasopharyngeal carcinoma & papillary thyroid carcinoma',
  }),
  Object.freeze({
    id: 'metastatic_extrathoracic',
    label: 'Metastatic Extrathoracic & Melanoma',
    shortLabel: 'Extrathoracic & Melanoma',
    title: 'Metastatic breast, gastrointestinal/pancreatobiliary adenocarcinoma & malignant melanoma',
  }),
]);

function isEbusCartilageOnly(feats, lnFeats) {
  if (!feats.includes('Bronchial epithelial cells and cartilage')) return false;
  const nodalOrLesional = [
    'Polymorphous lymphoid population',
    'Tingible-body macrophages',
    'Anthracotic macrophages',
    'Epithelioid granulomas',
    'Monotonous small lymphoid population',
    'Monotonous medium to large lymphoid population',
    'Cohesive epithelial clusters',
    'Keratinisation',
    'Papillary architecture',
    'Marked pleomorphism',
  ];
  if (nodalOrLesional.some((f) => feats.includes(f))) return false;
  if (lnFeats.length > 0) return false;
  return true;
}

function deriveLnFnaCupSync(ihcMap, cup, values = {}) {
  const st = (m) => ihcMap[canonCytoMarker(m)] || null;
  const isPos = (...ms) => ms.some((m) => ['pos', 'focal', 'weak'].includes(st(m)));
  const isNeg = (...ms) => ms.some((m) => st(m) === 'neg');

  if (Object.keys(ihcMap).length === 0) return null;

  // 1. EBV-associated metastatic nasopharyngeal carcinoma (EBER ISH+ epithelial)
  if (isPos('EBER ISH') && (isPos('p40', 'p63', 'AE1/AE3', 'CK5/6', 'MNF116') || !isPos('CD20', 'CD30', 'CD3'))) {
    return {
      label: 'Metastatic nasopharyngeal carcinoma (EBER ISH+)',
      patch: {
        category: 'L5. Malignant',
        malignantDx: 'Metastatic nasopharyngeal carcinoma',
        favourPrimary: 'Consistent with nasopharyngeal primary',
      },
    };
  }

  // 2. Classic Hodgkin lymphoma (CD30+ with CD15+ or dim PAX5+/CD20-)
  if (isPos('CD30') && (isPos('CD15') || (isPos('PAX5') && isNeg('CD20'))) && !isPos('AE1/AE3', 'CK7', 'p40')) {
    return {
      label: 'Classic Hodgkin lymphoma (CD30+/CD15+/PAX5+)',
      patch: {
        category: 'L5. Malignant',
        malignantDx: 'Hodgkin lymphoma, favour',
        favourPrimary: 'Not stated',
      },
    };
  }

  // 3. Non-Hodgkin lymphoma (CD20+ or CD3+ lymphoid lineage without epithelial markers)
  if (isPos('CD20', 'CD3', 'CD19', 'CD79a', 'Cyclin D1', 'SOX11') && !isPos('AE1/AE3', 'CK7', 'CK20', 'p40', 'TTF-1')) {
    return {
      label: 'Non-Hodgkin lymphoma (cell-block immunophenotype)',
      patch: {
        category: 'L5. Malignant',
        malignantDx: 'Lymphoma, favour',
        favourPrimary: 'Not stated',
      },
    };
  }

  // 4. Neuroendocrine / small cell carcinoma (INSM1 / Synaptophysin / Chromogranin A)
  if ((isPos('INSM1', 'Synaptophysin', 'Chromogranin A') && !isPos('Thyroglobulin', 'Calcitonin'))
    || cup.topSite === 'Neuroendocrine (NET / NEC)') {
    const lungFav = isPos('TTF-1') || values.procedure === 'EBUS-TBNA';
    return {
      label: `Metastatic small cell neuroendocrine carcinoma${lungFav ? ' (lung primary)' : ''}`,
      patch: {
        category: 'L5. Malignant',
        malignantDx: 'Metastatic small cell neuroendocrine carcinoma',
        favourPrimary: lungFav ? 'Consistent with lung primary' : 'Not stated',
      },
    };
  }

  // 5. CUP Coordinate top-ranked primary site mapping into canonical lymph_node_fna options
  switch (cup.topSite) {
    case 'Thyroid':
      return {
        label: 'Metastatic papillary thyroid carcinoma (TTF-1+/PAX8+/Thyroglobulin+)',
        patch: {
          category: 'L5. Malignant',
          malignantDx: isPos('Calcitonin') ? 'Metastatic carcinoma, type undetermined' : 'Metastatic papillary thyroid carcinoma',
          favourPrimary: 'Consistent with thyroid primary',
        },
      };
    case 'Lung (adenocarcinoma)':
      return {
        label: 'Metastatic adenocarcinoma, consistent with lung primary',
        patch: {
          category: 'L5. Malignant',
          malignantDx: 'Metastatic adenocarcinoma',
          favourPrimary: 'Consistent with lung primary',
        },
      };
    case 'Squamous cell': {
      const site = str(values.specimenName);
      const isHnSite = /cervical|level\s*[i1-6v]|neck|submandibular|jugular|submental/i.test(site) && values.procedure !== 'EBUS-TBNA';
      const fav = isHnSite
        ? 'Consistent with head and neck primary'
        : (values.procedure === 'EBUS-TBNA' ? 'Consistent with lung primary' : 'Not stated');
      return {
        label: `Metastatic squamous cell carcinoma${fav !== 'Not stated' ? ` (${fav.toLowerCase()})` : ''}`,
        patch: {
          category: 'L5. Malignant',
          malignantDx: 'Metastatic squamous cell carcinoma',
          favourPrimary: fav,
        },
      };
    }
    case 'Breast':
      return {
        label: 'Metastatic adenocarcinoma, consistent with breast primary',
        patch: {
          category: 'L5. Malignant',
          malignantDx: 'Metastatic adenocarcinoma',
          favourPrimary: 'Consistent with breast primary',
        },
      };
    case 'Colorectal / Appendiceal':
    case 'Pancreatobiliary / Upper GI':
      return {
        label: 'Metastatic adenocarcinoma, consistent with gastrointestinal primary',
        patch: {
          category: 'L5. Malignant',
          malignantDx: 'Metastatic adenocarcinoma',
          favourPrimary: 'Consistent with gastrointestinal primary',
        },
      };
    case 'Melanoma':
      return {
        label: 'Metastatic malignant melanoma (SOX10+/Melan-A+/HMB45+)',
        patch: {
          category: 'L5. Malignant',
          malignantDx: 'Metastatic melanoma',
          favourPrimary: 'Not stated',
        },
      };
    case 'Tubo-ovarian / M\u00fcllerian':
    case 'Endometrial':
    case 'Prostatic':
      return {
        label: `Metastatic adenocarcinoma (${cup.topSite})`,
        patch: {
          category: 'L5. Malignant',
          malignantDx: 'Metastatic adenocarcinoma',
          favourPrimary: 'Not stated',
        },
      };
    case 'Urothelial':
    case 'Renal cell':
    case 'Hepatocellular':
      return {
        label: `Metastatic carcinoma (${cup.topSite})`,
        patch: {
          category: 'L5. Malignant',
          malignantDx: 'Metastatic carcinoma, type undetermined',
          favourPrimary: 'Not stated',
        },
      };
    default:
      return null;
  }
}

export function buildLymphNodeFnaMatrixCards(groupId = 'all', values = {}) {
  const v = values || {};
  const feats = arr(v.features);
  const lnFeats = arr(v.lnFnaFeatures);
  const ihcMap = extractCytoAncillaryIhcMap(v.ancillary);
  const st = (m) => ihcMap[canonCytoMarker(m)] || null;
  const pos = (...ms) => ms.some((m) => ['pos', 'focal', 'weak'].includes(st(m)));
  const neg = (...ms) => ms.some((m) => st(m) === 'neg');
  const has = (f) => feats.includes(f);
  const cat = str(v.category || 'L2. Benign');

  const cards = [
    {
      id: 'lnf_ebus_inadequate',
      group: 'reactive_infectious',
      entity: 'Unrepresentative bronchial wall / cartilage only (EBUS-TBNA)',
      gradeLabel: 'Sydney L1 · Inadequate',
      isSelected: cat.startsWith('L1.') && v.inadequacyReason === 'Bronchial epithelial cells and cartilage only',
      atlasTarget: { fieldId: 'category', groupHeading: 'L2. Reactive lymphoid hyperplasia' },
      chooseLabel: 'Set L1 bronchial contaminant',
      choosePatch: {
        adequacy: 'Inadequate',
        inadequacyReason: 'Bronchial epithelial cells and cartilage only',
        category: 'L1. Inadequate / non-diagnostic',
        features: ['Bronchial epithelial cells and cartilage'],
      },
      criteria: [
        { label: 'Bronchial epithelium & cartilage', state: has('Bronchial epithelial cells and cartilage') ? 1 : 0 },
        { label: 'No lymphoid / anthracotic macrophages', state: (!has('Polymorphous lymphoid population') && !has('Anthracotic macrophages')) ? 1 : -1 },
        { label: 'No malignant clusters', state: !has('Cohesive epithelial clusters') ? 1 : -1 },
      ],
    },
    {
      id: 'lnf_reactive_hyperplasia',
      group: 'reactive_infectious',
      entity: 'Reactive lymphoid hyperplasia',
      gradeLabel: 'Sydney L2 · Benign',
      isSelected: cat.startsWith('L2.') && (v.benignDx || 'Reactive lymphoid population') === 'Reactive lymphoid population',
      atlasTarget: { fieldId: 'benignDx', groupHeading: 'Reactive lymphoid population' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L2. Benign',
        benignDx: 'Reactive lymphoid population',
        features: ['Polymorphous lymphoid population', 'Lymphoglandular bodies', 'Tingible-body macrophages'],
        lnFnaFeatures: ['Polymorphous lymphoid population with tingible body macrophages'],
      },
      criteria: [
        { label: 'Polymorphous lymphoid maturation', state: has('Polymorphous lymphoid population') ? 1 : (has('Monotonous small lymphoid population') || has('Monotonous medium to large lymphoid population') ? -1 : 0) },
        { label: 'Tingible-body macrophages', state: has('Tingible-body macrophages') ? 1 : 0 },
        { label: 'No foreign epithelial clusters', state: has('Cohesive epithelial clusters') ? -1 : 1 },
      ],
    },
    {
      id: 'lnf_anthracotic_reactive',
      group: 'reactive_infectious',
      entity: 'Mediastinal / hilar anthracotic reactive node',
      gradeLabel: 'Sydney L2 · Benign (EBUS)',
      isSelected: cat.startsWith('L2.') && v.benignDx === 'Anthracosis with reactive lymphoid population',
      atlasTarget: { fieldId: 'category', groupHeading: 'L2. Reactive lymphoid hyperplasia' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L2. Benign',
        benignDx: 'Anthracosis with reactive lymphoid population',
        features: ['Polymorphous lymphoid population', 'Anthracotic macrophages', 'Lymphoglandular bodies'],
      },
      criteria: [
        { label: 'Anthracotic pigment-laden macrophages', state: has('Anthracotic macrophages') ? 1 : 0 },
        { label: 'Polymorphous nodal lymphocytes', state: has('Polymorphous lymphoid population') ? 1 : 0 },
        { label: 'No malignant clusters', state: has('Cohesive epithelial clusters') ? -1 : 1 },
      ],
    },
    {
      id: 'lnf_nonnec_granuloma',
      group: 'reactive_infectious',
      entity: 'Non-necrotising granulomatous lymphadenitis (sarcoid-like)',
      gradeLabel: 'Sydney L2 · Benign (ZN/GMS)',
      isSelected: cat.startsWith('L2.') && v.benignDx === 'Granulomatous inflammation, non-necrotising',
      atlasTarget: { fieldId: 'benignDx', groupHeading: 'Granulomatous inflammation' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L2. Benign',
        benignDx: 'Granulomatous inflammation, non-necrotising',
        features: ['Polymorphous lymphoid population', 'Epithelioid granulomas', 'Multinucleated giant cells'],
        lnFnaFeatures: [],
      },
      criteria: [
        { label: 'Epithelioid histiocyte syncytia', state: has('Epithelioid granulomas') ? 1 : 0 },
        { label: 'Clean / non-necrotic background', state: has('Necrosis') ? -1 : 1 },
        { label: 'Exclude SCC / Hodgkin granuloma mimic', state: (has('Keratinisation') || pos('CD30', 'p40')) ? -1 : 0 },
      ],
    },
    {
      id: 'lnf_nec_granuloma',
      group: 'reactive_infectious',
      entity: 'Necrotising granulomatous lymphadenitis (mycobacterial / fungal)',
      gradeLabel: 'Sydney L2 · Benign (ZN/GMS & culture)',
      isSelected: cat.startsWith('L2.') && v.benignDx === 'Granulomatous inflammation, necrotising',
      atlasTarget: { fieldId: 'category', groupHeading: 'L2. Granulomatous lymphadenitis' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L2. Benign',
        benignDx: 'Granulomatous inflammation, necrotising',
        features: ['Epithelioid granulomas', 'Multinucleated giant cells', 'Necrosis'],
        lnFnaFeatures: ['Epithelioid granulomas with necrosis'],
      },
      criteria: [
        { label: 'Epithelioid granulomas', state: has('Epithelioid granulomas') ? 1 : 0 },
        { label: 'Caseous-type necrosis', state: (has('Necrosis') || lnFeats.includes('Epithelioid granulomas with necrosis')) ? 1 : 0 },
        { label: 'ZN / GMS & TB culture workup', state: /\b(?:ZN|Ziehl|GMS)\b/i.test(v.ancillary || '') ? 1 : 0 },
      ],
    },
    {
      id: 'lnf_suppurative',
      group: 'reactive_infectious',
      entity: 'Suppurative / acute necrotising lymphadenitis',
      gradeLabel: 'Sydney L2 · Benign',
      isSelected: cat.startsWith('L2.') && (v.benignDx === 'Suppurative inflammation' || v.benignDx === 'Necrotising lymphadenitis'),
      atlasTarget: { fieldId: 'benignDx', groupHeading: 'Reactive lymphoid population' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L2. Benign',
        benignDx: 'Suppurative inflammation',
        features: ['Suppurative inflammation', 'Necrosis'],
      },
      criteria: [
        { label: 'Neutrophilic suppurative exudate', state: has('Suppurative inflammation') ? 1 : 0 },
        { label: 'Exclude necrotic keratinising SCC', state: (has('Keratinisation') || pos('p40')) ? -1 : 0 },
      ],
    },
    {
      id: 'lnf_l3_aus_lymphoid',
      group: 'lymphoma_hodgkin',
      entity: 'Atypical lymphoid proliferation of undetermined significance',
      gradeLabel: 'Sydney L3 · AUS',
      isSelected: cat.startsWith('L3.'),
      atlasTarget: { fieldId: 'features', groupHeading: 'Polymorphous vs monotonous lymphoid populations' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L3. Atypical cells of undetermined significance',
        features: ['Monotonous small lymphoid population', 'Lymphoglandular bodies'],
        lnFnaFeatures: ['Monomorphic small-to-intermediate lymphoid cells'],
      },
      criteria: [
        { label: 'Sub-diagnostic lymphoid monotony', state: (has('Monotonous small lymphoid population') || lnFeats.includes('Monomorphic small-to-intermediate lymphoid cells')) ? 1 : 0 },
        { label: 'No epithelial clusters', state: has('Cohesive epithelial clusters') ? -1 : 1 },
      ],
    },
    {
      id: 'lnf_small_bcell_nhl',
      group: 'lymphoma_hodgkin',
      entity: 'Suspicious for small- / intermediate-cell non-Hodgkin lymphoma',
      gradeLabel: 'Sydney L4 · Suspicious (Flow + Excision)',
      isSelected: cat.startsWith('L4.') && v.suspDx === 'Lymphoma',
      atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Non-Hodgkin lymphoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L4. Suspicious for malignancy',
        suspDx: 'Lymphoma',
        features: ['Monotonous small lymphoid population', 'Lymphoglandular bodies'],
        lnFnaFeatures: ['Monomorphic small-to-intermediate lymphoid cells'],
      },
      criteria: [
        { label: 'Monotonous small/intermediate lymphoid cells', state: has('Monotonous small lymphoid population') ? 1 : 0 },
        { label: 'Lymphoglandular bodies', state: has('Lymphoglandular bodies') ? 1 : 0 },
        { label: 'Flow cytometry / CD20/CD3 lineage', state: (pos('CD20', 'CD3') || /flow\s+cytometry/i.test(v.ancillary || '')) ? 1 : 0 },
      ],
    },
    {
      id: 'lnf_large_bcell_nhl',
      group: 'lymphoma_hodgkin',
      entity: 'High-grade non-Hodgkin lymphoma (DLBCL / Burkitt)',
      gradeLabel: 'Sydney L5 · Malignant (Excise to classify)',
      isSelected: cat.startsWith('L5.') && v.malignantDx === 'Lymphoma, favour',
      atlasTarget: { fieldId: 'category', groupHeading: 'L5. Non-Hodgkin lymphoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L5. Malignant',
        malignantDx: 'Lymphoma, favour',
        favourPrimary: 'Not stated',
        features: ['Monotonous medium to large lymphoid population', 'Lymphoglandular bodies', 'Mitoses'],
        lnFnaFeatures: ['Large atypical lymphoid cells / Reed-Sternberg-like cells'],
      },
      criteria: [
        { label: 'Monotonous medium/large lymphoid blasts', state: has('Monotonous medium to large lymphoid population') ? 1 : 0 },
        { label: 'CD20+ or CD3+ lymphoid immunophenotype', state: pos('CD20', 'CD3', 'PAX5') ? 1 : (pos('AE1/AE3', 'CK7', 'p40') ? -1 : 0) },
        { label: 'Abundant lymphoglandular bodies', state: has('Lymphoglandular bodies') ? 1 : 0 },
      ],
    },
    {
      id: 'lnf_classic_hodgkin',
      group: 'lymphoma_hodgkin',
      entity: 'Classic Hodgkin lymphoma (Reed-Sternberg & Hodgkin cells)',
      gradeLabel: 'Sydney L5 · Malignant (CD30+/CD15+/PAX5+)',
      isSelected: cat.startsWith('L5.') && v.malignantDx === 'Hodgkin lymphoma, favour',
      atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Classic Hodgkin lymphoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L5. Malignant',
        malignantDx: 'Hodgkin lymphoma, favour',
        favourPrimary: 'Not stated',
        features: ['Polymorphous lymphoid population'],
        lnFnaFeatures: ['Large atypical lymphoid cells / Reed-Sternberg-like cells'],
      },
      criteria: [
        { label: 'Reed-Sternberg / Hodgkin macronucleolar cells', state: lnFeats.includes('Large atypical lymphoid cells / Reed-Sternberg-like cells') ? 1 : 0 },
        { label: 'Polymorphous reactive background', state: has('Polymorphous lymphoid population') ? 1 : 0 },
        { label: 'CD30+ / CD15+ / dim PAX5+ (CD20−)', state: pos('CD30') ? 1 : (pos('AE1/AE3', 'p40') ? -1 : 0) },
      ],
    },
    {
      id: 'lnf_met_lung_adeno',
      group: 'metastatic_thoracic_hn',
      entity: 'Metastatic pulmonary adenocarcinoma',
      gradeLabel: 'Sydney L5 · Malignant (TTF-1+/Napsin A+)',
      isSelected: cat.startsWith('L5.') && v.malignantDx === 'Metastatic adenocarcinoma' && v.favourPrimary === 'Consistent with lung primary',
      atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Metastatic adenocarcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L5. Malignant',
        malignantDx: 'Metastatic adenocarcinoma',
        favourPrimary: 'Consistent with lung primary',
        features: ['Polymorphous lymphoid population', 'Cohesive epithelial clusters'],
        lnFnaFeatures: ['Cohesive malignant epithelial clusters'],
      },
      criteria: [
        { label: 'Cohesive 3D acinar epithelial clusters', state: has('Cohesive epithelial clusters') ? 1 : 0 },
        { label: 'TTF-1+ / Napsin A+ (PAX8− / Thyroglobulin−)', state: (pos('TTF-1', 'Napsin A') && !pos('PAX8', 'Thyroglobulin')) ? 1 : (neg('TTF-1') && neg('Napsin A') ? -1 : 0) },
        { label: 'p40 negative', state: neg('p40') ? 1 : (pos('p40') ? -1 : 0) },
      ],
    },
    {
      id: 'lnf_met_scc',
      group: 'metastatic_thoracic_hn',
      entity: 'Metastatic squamous cell carcinoma (lung or head & neck)',
      gradeLabel: 'Sydney L5 · Malignant (p40+/CK5/6+)',
      isSelected: cat.startsWith('L5.') && v.malignantDx === 'Metastatic squamous cell carcinoma',
      atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Metastatic squamous cell carcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L5. Malignant',
        malignantDx: 'Metastatic squamous cell carcinoma',
        favourPrimary: v.procedure === 'EBUS-TBNA' ? 'Consistent with lung primary' : 'Consistent with head and neck primary',
        features: ['Cohesive epithelial clusters', 'Keratinisation', 'Necrosis'],
        lnFnaFeatures: ['Cohesive malignant epithelial clusters'],
      },
      criteria: [
        { label: 'Keratinisation / cohesive squamous sheets', state: (has('Keratinisation') || has('Cohesive epithelial clusters')) ? 1 : 0 },
        { label: 'p40+ / CK5/6+', state: pos('p40', 'CK5/6') ? 1 : (neg('p40') ? -1 : 0) },
        { label: 'TTF-1− / EBER− (unless NPC)', state: pos('EBER ISH') ? -1 : (neg('TTF-1') ? 1 : 0) },
      ],
    },
    {
      id: 'lnf_met_sclc',
      group: 'metastatic_thoracic_hn',
      entity: 'Metastatic small cell neuroendocrine carcinoma',
      gradeLabel: 'Sydney L5 · Malignant (Syn+/INSM1+)',
      isSelected: cat.startsWith('L5.') && v.malignantDx === 'Metastatic small cell neuroendocrine carcinoma',
      atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Metastatic small cell neuroendocrine carcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L5. Malignant',
        malignantDx: 'Metastatic small cell neuroendocrine carcinoma',
        favourPrimary: 'Consistent with lung primary',
        features: ['Necrosis', 'Mitoses'],
      },
      criteria: [
        { label: 'Nuclear moulding & crush without LGBs', state: (!has('Lymphoglandular bodies') && (has('Necrosis') || has('Mitoses'))) ? 1 : 0 },
        { label: 'Synaptophysin+ / Chromogranin A+ / INSM1+', state: pos('Synaptophysin', 'Chromogranin A', 'INSM1') ? 1 : 0 },
        { label: 'CD45 / CD20 negative', state: pos('CD20', 'CD45') ? -1 : 0 },
      ],
    },
    {
      id: 'lnf_met_npc',
      group: 'metastatic_thoracic_hn',
      entity: 'Metastatic non-keratinising nasopharyngeal carcinoma',
      gradeLabel: 'Sydney L5 · Malignant (p40+/EBER ISH+)',
      isSelected: cat.startsWith('L5.') && v.malignantDx === 'Metastatic nasopharyngeal carcinoma',
      atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Metastatic squamous cell carcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L5. Malignant',
        malignantDx: 'Metastatic nasopharyngeal carcinoma',
        favourPrimary: 'Consistent with nasopharyngeal primary',
        features: ['Polymorphous lymphoid population', 'Cohesive epithelial clusters'],
        lnFnaFeatures: ['Cohesive malignant epithelial clusters'],
      },
      criteria: [
        { label: 'Syncytial vesicular cells in lymphoid background', state: (has('Cohesive epithelial clusters') && has('Polymorphous lymphoid population')) ? 1 : 0 },
        { label: 'EBER ISH diffusely positive', state: pos('EBER ISH') ? 1 : (neg('EBER ISH') ? -1 : 0) },
        { label: 'Pancytokeratin / p40 positive (CD30−)', state: pos('AE1/AE3', 'MNF116', 'p40') ? 1 : (pos('CD30') ? -1 : 0) },
      ],
    },
    {
      id: 'lnf_met_ptc',
      group: 'metastatic_thoracic_hn',
      entity: 'Metastatic papillary thyroid carcinoma',
      gradeLabel: 'Sydney L5 · Malignant (TTF-1+/PAX8+/Tg+)',
      isSelected: cat.startsWith('L5.') && v.malignantDx === 'Metastatic papillary thyroid carcinoma',
      atlasTarget: { fieldId: 'malignantDx', groupHeading: 'Metastatic adenocarcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L5. Malignant',
        malignantDx: 'Metastatic papillary thyroid carcinoma',
        favourPrimary: 'Consistent with thyroid primary',
        features: ['Cohesive epithelial clusters', 'Papillary architecture', 'Nuclear grooves', 'Intranuclear pseudoinclusions'],
      },
      criteria: [
        { label: 'Papillary fronds, grooves & pseudoinclusions', state: (has('Papillary architecture') || has('Nuclear grooves') || has('Intranuclear pseudoinclusions')) ? 1 : 0 },
        { label: 'Thyroglobulin+ or TTF-1+/PAX8+ co-expression', state: (pos('Thyroglobulin') || (pos('TTF-1') && pos('PAX8'))) ? 1 : (neg('TTF-1') && neg('PAX8') ? -1 : 0) },
      ],
    },
    {
      id: 'lnf_met_breast',
      group: 'metastatic_extrathoracic',
      entity: 'Metastatic breast carcinoma',
      gradeLabel: 'Sydney L5 · Malignant (CK7+/GATA3+/ER+)',
      isSelected: cat.startsWith('L5.') && v.malignantDx === 'Metastatic adenocarcinoma' && v.favourPrimary === 'Consistent with breast primary',
      atlasTarget: { fieldId: 'category', groupHeading: 'L5. Metastatic adenocarcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L5. Malignant',
        malignantDx: 'Metastatic adenocarcinoma',
        favourPrimary: 'Consistent with breast primary',
        features: ['Cohesive epithelial clusters'],
        lnFnaFeatures: ['Cohesive malignant epithelial clusters'],
      },
      criteria: [
        { label: 'Cohesive epithelial clusters', state: has('Cohesive epithelial clusters') ? 1 : 0 },
        { label: 'GATA3+ / ER+ / GCDFP-15+', state: pos('GATA3', 'ER', 'GCDFP-15') ? 1 : (neg('GATA3') && neg('ER') ? -1 : 0) },
        { label: 'TTF-1 / PAX8 / CDX2 negative', state: pos('TTF-1', 'PAX8', 'CDX2') ? -1 : 0 },
      ],
    },
    {
      id: 'lnf_met_gi',
      group: 'metastatic_extrathoracic',
      entity: 'Metastatic gastrointestinal / pancreatobiliary adenocarcinoma',
      gradeLabel: 'Sydney L5 · Malignant (CDX2+/CK20+ or Claudin 18+)',
      isSelected: cat.startsWith('L5.') && v.malignantDx === 'Metastatic adenocarcinoma' && v.favourPrimary === 'Consistent with gastrointestinal primary',
      atlasTarget: { fieldId: 'category', groupHeading: 'L5. Metastatic adenocarcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L5. Malignant',
        malignantDx: 'Metastatic adenocarcinoma',
        favourPrimary: 'Consistent with gastrointestinal primary',
        features: ['Cohesive epithelial clusters', 'Necrosis'],
        lnFnaFeatures: ['Cohesive malignant epithelial clusters'],
      },
      criteria: [
        { label: 'Glandular clusters +/- dirty necrosis', state: has('Cohesive epithelial clusters') ? 1 : 0 },
        { label: 'CDX2+ / SATB2+ / CK20+ / Claudin 18+', state: pos('CDX2', 'SATB2', 'CK20', 'Claudin 18') ? 1 : (pos('TTF-1', 'GATA3', 'PAX8') ? -1 : 0) },
      ],
    },
    {
      id: 'lnf_met_melanoma',
      group: 'metastatic_extrathoracic',
      entity: 'Metastatic malignant melanoma',
      gradeLabel: 'Sydney L5 · Malignant (SOX10+/Melan-A+/HMB45+)',
      isSelected: cat.startsWith('L5.') && v.malignantDx === 'Metastatic melanoma',
      atlasTarget: { fieldId: 'features', groupHeading: 'Cohesive epithelial clusters and keratinisation' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'L5. Malignant',
        malignantDx: 'Metastatic melanoma',
        favourPrimary: 'Not stated',
        features: ['Marked pleomorphism', 'Mitoses'],
      },
      criteria: [
        { label: 'Pleomorphic eccentric binucleated cells', state: has('Marked pleomorphism') ? 1 : 0 },
        { label: 'SOX10+ / S100+ / Melan-A+ / HMB45+', state: pos('SOX10', 'S100', 'Melan-A', 'HMB45', 'PRAME') ? 1 : 0 },
        { label: 'Pancytokeratin negative', state: pos('AE1/AE3', 'CK7', 'CK20') ? -1 : 0 },
      ],
    },
  ];

  if (!groupId || groupId === 'all') return cards;
  return cards.filter((c) => c.group === groupId);
}

function lymphNodeFnaMatrixGroupForValues(v = {}) {
  const cat = str(v.category || 'L2. Benign');
  const feats = arr(v.features);
  if (cat.startsWith('L1.') || cat.startsWith('L2.')) return 'reactive_infectious';
  if (cat.startsWith('L3.')) return 'lymphoma_hodgkin';
  if (cat.startsWith('L4.')) {
    if (v.suspDx === 'Lymphoma') return 'lymphoma_hodgkin';
    if (v.suspDx === 'Metastatic melanoma') return 'metastatic_extrathoracic';
    return 'metastatic_thoracic_hn';
  }
  if (v.malignantDx === 'Lymphoma, favour' || v.malignantDx === 'Hodgkin lymphoma, favour') {
    return 'lymphoma_hodgkin';
  }
  if (v.malignantDx === 'Metastatic melanoma'
    || ['Consistent with breast primary', 'Consistent with gastrointestinal primary'].includes(v.favourPrimary)) {
    return 'metastatic_extrathoracic';
  }
  if (feats.includes('Monotonous small lymphoid population') || feats.includes('Monotonous medium to large lymphoid population')) {
    return 'lymphoma_hodgkin';
  }
  return 'metastatic_thoracic_hn';
}

export function deriveLymphNodeFna(values = {}) {
  const v = values || {};
  const proc = str(v.procedure || 'Fine needle aspiration');
  const cat = str(v.category || 'L2. Benign');
  const adeq = str(v.adequacy || 'Adequate');
  const feats = arr(v.features);
  const lnFeats = arr(v.lnFnaFeatures);
  const has = (f) => feats.includes(f);

  const air = num(v.smearsAir) || 0;
  const alc = num(v.smearsAlc) || 0;
  const lbc = v.lbc ? 1 : 0;
  const cs = num(v.cytospin) || 0;
  const cb = num(v.cellBlock) || 0;
  const totalPreps = air + alc + lbc + cs + cb;

  const ebusCartilageOnlyTrap = isEbusCartilageOnly(feats, lnFeats);
  const adequacyMismatch = (adeq === 'Inadequate' && !cat.startsWith('L1.'))
    || (cat.startsWith('L1.') && adeq !== 'Inadequate');
  const unhandledCartilageTrap = ebusCartilageOnlyTrap
    && !(adeq === 'Inadequate' && cat.startsWith('L1.') && v.inadequacyReason === 'Bronchial epithelial cells and cartilage only');

  const ihcMap = extractCytoAncillaryIhcMap(v.ancillary);
  const cup = deriveCupCoordinate(ihcMap);
  const st = (m) => ihcMap[canonCytoMarker(m)] || null;
  const isPos = (...ms) => ms.some((m) => ['pos', 'focal', 'weak'].includes(st(m)));
  const isNeg = (...ms) => ms.some((m) => st(m) === 'neg');

  const cellNoun = cat.startsWith('L5.') ? 'tumour cells' : 'atypical cells';

  // Gate 1: Procedure, Preparation & EBUS-TBNA Nodal Adequacy Gate
  const gate1Settled = totalPreps > 0 && !adequacyMismatch && !unhandledCartilageTrap;
  const step1 = {
    id: 'sydney_ebus_adequacy',
    title: '1. Procedure, Preparation & EBUS-TBNA Nodal Adequacy Gate',
    state: gate1Settled ? 'settled' : 'next',
    summary: unhandledCartilageTrap
      ? `${proc}: bronchial epithelial cells and cartilage only without nodal lymphocytes or anthracotic macrophages — unrepresentative bronchial-wall contaminant!`
      : `${proc} · ${totalPreps} preparation slide/block(s) (${cb} cell block) · Adequacy: ${adeq}.`,
    rule: 'In mediastinal/hilar EBUS-TBNA, ciliated bronchial epithelium and cartilage alone represent airway-wall contaminant (Sydney L1); nodal representation requires lymphocytes, anthracotic macrophages, granulomas, or tumour.',
    quickField: 'adequacy',
    jumpField: 'procedure',
    atlasTarget: { fieldId: 'category', groupHeading: 'L2. Reactive lymphoid hyperplasia' },
    quickPills: [
      makeQuickPill({
        id: 'fix_ebus_cartilage_l1',
        label: 'Mark L1 Inadequate (bronchial epithelium & cartilage only)',
        active: adeq === 'Inadequate' && cat.startsWith('L1.') && v.inadequacyReason === 'Bronchial epithelial cells and cartilage only',
        values: v,
        toast: 'Marked Sydney L1 inadequate (bronchial epithelial cells and cartilage only)',
        buildPatch: () => ({
          adequacy: 'Inadequate',
          inadequacyReason: 'Bronchial epithelial cells and cartilage only',
          category: 'L1. Inadequate / non-diagnostic',
          features: ['Bronchial epithelial cells and cartilage'],
        }),
      }),
      makeQuickPill({
        id: 'ebus_nodal_represented',
        label: 'EBUS nodal lymphocytes + anthracotic macrophages',
        active: proc === 'EBUS-TBNA' && has('Polymorphous lymphoid population') && has('Anthracotic macrophages'),
        values: v,
        buildPatch: (cur) => ({
          procedure: 'EBUS-TBNA',
          adequacy: 'Adequate',
          features: ensureInOrderedList(cur.features, ['Polymorphous lymphoid population', 'Anthracotic macrophages'], [], LN_FNA_FEATURES_ORDER),
        }),
      }),
      makeQuickPill({
        id: 'ensure_cell_block_1',
        label: 'Cell block (1)',
        active: cb >= 1,
        values: v,
        buildPatch: () => ({ cellBlock: cb >= 1 ? 0 : 1 }),
      }),
    ],
  };

  // Gate 2: Lymphoid Maturation, Granuloma & Foreign Cluster Triage Gate
  const hasGranuloma = has('Epithelioid granulomas')
    || lnFeats.includes('Epithelioid granulomas with necrosis')
    || /^Granulomatous/i.test(v.benignDx || '');
  const hasSmallMono = has('Monotonous small lymphoid population')
    || lnFeats.includes('Monomorphic small-to-intermediate lymphoid cells');
  const hasLargeMonoOrRs = has('Monotonous medium to large lymphoid population')
    || lnFeats.includes('Large atypical lymphoid cells / Reed-Sternberg-like cells');
  const hasEpithelialMets = has('Cohesive epithelial clusters')
    || has('Keratinisation')
    || has('Papillary architecture')
    || lnFeats.includes('Cohesive malignant epithelial clusters');
  const isLymphoidSuspected = hasSmallMono
    || hasLargeMonoOrRs
    || v.suspDx === 'Lymphoma'
    || v.malignantDx === 'Lymphoma, favour'
    || v.malignantDx === 'Hodgkin lymphoma, favour';

  const benignMalignantFeatureConflict = cat.startsWith('L2.')
    && (hasEpithelialMets || hasLargeMonoOrRs);
  const granulomaDxUnsynced = cat.startsWith('L2.')
    && has('Epithelioid granulomas')
    && !/^Granulomatous/i.test(v.benignDx || '');
  const znGmsRecorded = /\b(?:ZN|Ziehl|acid-fast|GMS|Grocott|fungal)\b/i.test(v.ancillary || '');

  const gate2Settled = !benignMalignantFeatureConflict
    && !granulomaDxUnsynced
    && (cat.startsWith('L1.') || feats.length > 0 || lnFeats.length > 0);

  let gate2Summary = 'Polymorphous lymphoid maturation with tingible-body macrophages and lymphoglandular bodies supports benign reactive hyperplasia (L2).';
  if (benignMalignantFeatureConflict) {
    gate2Summary = 'Discordance: foreign epithelial clusters, keratinisation, or monotonous large lymphoid blasts are ticked under Sydney L2 Benign!';
  } else if (hasGranuloma) {
    gate2Summary = `Epithelioid granulomas ${has('Necrosis') ? 'with necrosis ' : ''}identified — exclude mycobacterial/fungal infection (ZN, GMS & culture) and granulomatous reaction to SCC/Hodgkin lymphoma.`;
  } else if (hasLargeMonoOrRs) {
    gate2Summary = 'Large atypical lymphoid blasts / Reed-Sternberg-like cells — separate DLBCL (CD20+), Classic Hodgkin (CD30+/CD15+/PAX5+), ALCL (CD30+/ALK+) & syncytial NPC (p40+/EBER ISH+).';
  } else if (hasSmallMono) {
    gate2Summary = 'Monotonous small-to-intermediate lymphoid population — triage needle rinse for flow cytometry and advise excisional biopsy for WHO classification.';
  } else if (hasEpithelialMets) {
    gate2Summary = 'Cohesive foreign epithelial clusters identified sharply distinct from background nodal lymphocytes — proceed to Gate 3 CUP subtyping.';
  }

  const gate2Atlas = hasGranuloma
    ? { fieldId: 'benignDx', groupHeading: 'Granulomatous inflammation' }
    : hasLargeMonoOrRs
      ? { fieldId: 'malignantDx', groupHeading: 'Classic Hodgkin lymphoma' }
      : hasSmallMono
        ? { fieldId: 'malignantDx', groupHeading: 'Non-Hodgkin lymphoma' }
        : hasEpithelialMets
          ? { fieldId: 'malignantDx', groupHeading: 'Metastatic adenocarcinoma' }
          : { fieldId: 'benignDx', groupHeading: 'Reactive lymphoid population' };

  const step2 = {
    id: 'lymphoid_granuloma_triage',
    title: '2. Lymphoid Maturation, Granuloma & Foreign Cluster Triage Gate',
    state: gate2Settled ? 'settled' : 'next',
    summary: gate2Summary,
    rule: 'Tingible-body macrophages occur in both reactive germinal centres and starry-sky Burkitt lymphoma — always evaluate background lymphoid maturation diversity.',
    jumpField: 'features',
    atlasTarget: gate2Atlas,
    quickPills: [
      makeQuickPill({
        id: 'lnf_triage_reactive',
        label: 'L2 Reactive lymphoid',
        active: cat.startsWith('L2.') && (v.benignDx || 'Reactive lymphoid population') === 'Reactive lymphoid population' && !hasGranuloma,
        values: v,
        buildPatch: () => ({
          adequacy: 'Adequate',
          category: 'L2. Benign',
          benignDx: 'Reactive lymphoid population',
          features: ['Polymorphous lymphoid population', 'Lymphoglandular bodies', 'Tingible-body macrophages'],
        }),
      }),
      makeQuickPill({
        id: 'lnf_triage_gran_nonnec',
        label: 'L2 Non-necrotising granuloma',
        active: cat.startsWith('L2.') && v.benignDx === 'Granulomatous inflammation, non-necrotising',
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Adequate',
          category: 'L2. Benign',
          benignDx: 'Granulomatous inflammation, non-necrotising',
          features: ensureInOrderedList(cur.features, ['Epithelioid granulomas'], ['Necrosis'], LN_FNA_FEATURES_ORDER),
        }),
      }),
      makeQuickPill({
        id: 'lnf_triage_gran_nec',
        label: 'L2 Necrotising granuloma',
        active: cat.startsWith('L2.') && v.benignDx === 'Granulomatous inflammation, necrotising',
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Adequate',
          category: 'L2. Benign',
          benignDx: 'Granulomatous inflammation, necrotising',
          features: ensureInOrderedList(cur.features, ['Epithelioid granulomas', 'Necrosis'], [], LN_FNA_FEATURES_ORDER),
          lnFnaFeatures: ['Epithelioid granulomas with necrosis'],
        }),
      }),
      makeQuickPill({
        id: 'lnf_triage_small_lymph',
        label: 'Monotonous small lymphoid (L4)',
        active: cat.startsWith('L4.') && v.suspDx === 'Lymphoma' && hasSmallMono,
        values: v,
        buildPatch: () => ({
          adequacy: 'Adequate',
          category: 'L4. Suspicious for malignancy',
          suspDx: 'Lymphoma',
          features: ['Monotonous small lymphoid population', 'Lymphoglandular bodies'],
          lnFnaFeatures: ['Monomorphic small-to-intermediate lymphoid cells'],
        }),
      }),
      makeQuickPill({
        id: 'lnf_triage_large_lymph',
        label: 'Large lymphoid / RS-like (L5)',
        active: cat.startsWith('L5.') && ['Lymphoma, favour', 'Hodgkin lymphoma, favour'].includes(v.malignantDx),
        values: v,
        buildPatch: () => ({
          adequacy: 'Adequate',
          category: 'L5. Malignant',
          malignantDx: 'Lymphoma, favour',
          features: ['Monotonous medium to large lymphoid population', 'Lymphoglandular bodies'],
          lnFnaFeatures: ['Large atypical lymphoid cells / Reed-Sternberg-like cells'],
        }),
      }),
      makeQuickPill({
        id: 'lnf_triage_epithelial',
        label: 'Foreign epithelial clusters (L5)',
        active: cat.startsWith('L5.') && has('Cohesive epithelial clusters'),
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Adequate',
          category: 'L5. Malignant',
          malignantDx: cur.malignantDx || 'Metastatic adenocarcinoma',
          features: ensureInOrderedList(cur.features, ['Cohesive epithelial clusters'], [], LN_FNA_FEATURES_ORDER),
          lnFnaFeatures: ['Cohesive malignant epithelial clusters'],
        }),
      }),
    ],
  };

  // Gate 3: Cell-Block Immunocytochemistry & CUP Coordinate Gate
  const syncCandidate = deriveLnFnaCupSync(ihcMap, cup, v);
  const canSyncPrimary = Boolean(
    syncCandidate
    && (
      cat !== syncCandidate.patch.category
      || v.malignantDx !== syncCandidate.patch.malignantDx
      || (syncCandidate.patch.favourPrimary !== 'Not stated' && v.favourPrimary !== syncCandidate.patch.favourPrimary)
    )
  );

  const needsCellBlockIhc = (cat.startsWith('L4.') || cat.startsWith('L5.') || hasEpithelialMets || isLymphoidSuspected)
    && Object.keys(ihcMap).length === 0
    && !/flow\s+cytometry/i.test(v.ancillary || '');

  const gate3Settled = !needsCellBlockIhc && !canSyncPrimary;
  const gate3Summary = Object.keys(ihcMap).length > 0
    ? `Cell-block panel (${Object.keys(ihcMap).length} stain${Object.keys(ihcMap).length === 1 ? '' : 's'}) · ${cup.quadrant}${syncCandidate ? ` → ${syncCandidate.label}` : ''}.`
    : (cat.startsWith('L1.') || cat.startsWith('L2.')
      ? 'No malignant cell-block panel required for benign/non-diagnostic aspirate (toggle ZN/GMS below if granulomatous).'
      : 'Cell-block immunocytochemistry pending — toggle QMH markers below to compute live CUP coordinate & lineage.');

  const lnIhcMarkers = [
    ['ttf1_pos', 'TTF-1+', 'TTF-1', 'pos'],
    ['ttf1_neg', 'TTF-1\u2212', 'TTF-1', 'neg'],
    ['napsin_pos', 'Napsin A+', 'Napsin A', 'pos'],
    ['p40_pos', 'p40+', 'p40', 'pos'],
    ['p40_neg', 'p40\u2212', 'p40', 'neg'],
    ['ck7_pos', 'CK7+', 'CK7', 'pos'],
    ['ck7_neg', 'CK7\u2212', 'CK7', 'neg'],
    ['ck20_pos', 'CK20+', 'CK20', 'pos'],
    ['ck20_neg', 'CK20\u2212', 'CK20', 'neg'],
    ['cdx2_pos', 'CDX2+', 'CDX2', 'pos'],
    ['gata3_pos', 'GATA3+', 'GATA3', 'pos'],
    ['pax8_pos', 'PAX8+', 'PAX8', 'pos'],
    ['er_pos', 'ER+', 'ER', 'pos'],
    ['tg_pos', 'Thyroglobulin+', 'Thyroglobulin', 'pos'],
    ['eber_pos', 'EBER ISH+', 'EBER ISH', 'pos'],
    ['syn_pos', 'Synaptophysin+', 'Synaptophysin', 'pos'],
    ['insm1_pos', 'INSM1+', 'INSM1', 'pos'],
    ['sox10_pos', 'SOX10+', 'SOX10', 'pos'],
    ['cd20_pos', 'CD20+', 'CD20', 'pos'],
    ['cd3_pos', 'CD3+', 'CD3', 'pos'],
    ['cd30_pos', 'CD30+', 'CD30', 'pos'],
    ['cd15_pos', 'CD15+', 'CD15', 'pos'],
    ['pax5_pos', 'PAX5+', 'PAX5', 'pos'],
  ];

  const gate3Pills = lnIhcMarkers.map(([id, label, stain, desired]) => makeQuickPill({
    id: `lnf_ihc_${id}`,
    label,
    title: `Toggle ${stain} (${desired === 'pos' ? 'positive' : 'negative'}) in cell-block ancillary studies`,
    active: desired === 'pos' ? isPos(stain) : isNeg(stain),
    values: v,
    buildPatch: (cur) => toggleCytoAncillaryIhcPatch(cur, stain, desired, {
      cellNoun: str(cur.category).startsWith('L5.') ? 'tumour cells' : cellNoun,
    }),
  }));

  if (hasGranuloma) {
    gate3Pills.push(makeQuickPill({
      id: 'lnf_zngms_neg',
      label: 'ZN & GMS negative',
      active: /ZN and GMS stains are negative/i.test(v.ancillary || ''),
      values: v,
      buildPatch: (cur) => {
        const curAnc = str(cur.ancillary);
        if (/ZN and GMS stains are negative/i.test(curAnc)) {
          return {
            ancillary: curAnc
              .replace(/\s*\.?\s*ZN and GMS stains are negative\.?/i, '')
              .replace(/^\.\s*/, '')
              .replace(/\.+$/, ''),
          };
        }
        const clean = curAnc.replace(/\.+$/, '');
        return {
          ancillary: clean ? `${clean}. ZN and GMS stains are negative` : 'ZN and GMS stains are negative',
        };
      },
    }));
  }

  if (syncCandidate) {
    gate3Pills.unshift(makeQuickPill({
      id: 'sync_ln_fna_cup',
      label: 'Sync malignantDx & favourPrimary',
      title: `Apply ${syncCandidate.label} to category, malignantDx and favourPrimary`,
      active: !canSyncPrimary,
      toast: `Synced ${syncCandidate.label}`,
      values: v,
      buildPatch: () => syncCandidate.patch,
    }));
  }

  const step3 = {
    id: 'sydney_cup_cellblock',
    title: '3. Cell-Block Immunocytochemistry & CUP Coordinate Gate',
    state: gate3Settled ? 'settled' : 'next',
    summary: gate3Summary,
    rule: 'TTF-1 + PAX8 co-expression separates thyroid carcinoma from pulmonary adenocarcinoma (TTF-1+/Napsin A+/PAX8−); in cervical lymphadenopathy, p40+/EBER ISH+ confirms metastatic NPC.',
    jumpField: 'ancillary',
    atlasTarget: { fieldId: 'category', groupHeading: 'L5. Metastatic adenocarcinoma' },
    quickPills: gate3Pills,
  };

  // Gate 4: WHO / Sydney System Category (L1-L5) & Hold Triage Gate
  const recSpecial = [];
  const recIhc = [];
  const recMol = [];
  const addSp = (s) => {
    if (CANONICAL_CYTO_SPECIAL_STAINS.has(s) && !recSpecial.includes(s)) recSpecial.push(s);
  };
  const addIhc = (s) => {
    if (QMH_CYTO_DISPLAY_STAINS.has(s) && !st(s) && !recIhc.includes(s)) recIhc.push(s);
  };

  if (hasGranuloma && !znGmsRecorded) {
    addSp('ZN');
    addSp('GMS');
    if (has('Necrosis') || v.benignDx === 'Granulomatous inflammation, necrotising') {
      recMol.push('Mycobacterial culture / TB-PCR correlation');
    }
  }
  if (isLymphoidSuspected) {
    if (v.malignantDx === 'Hodgkin lymphoma, favour' || (lnFeats.includes('Large atypical lymphoid cells / Reed-Sternberg-like cells') && has('Polymorphous lymphoid population'))) {
      for (const s of ['CD30', 'CD15', 'PAX5', 'CD20', 'CD3', 'EBER ISH']) addIhc(s);
    } else if (hasSmallMono) {
      for (const s of ['CD20', 'CD3', 'CD5', 'CD23', 'Cyclin D1', 'CD10']) addIhc(s);
    } else {
      for (const s of ['CD20', 'CD3', 'PAX5', 'Ki-67', 'CD10', 'BCL6']) addIhc(s);
    }
    if (!/flow\s+cytometry/i.test(v.ancillary || '')) {
      recMol.push('Flow cytometry immunophenotyping & excisional biopsy triage');
    }
  } else if ((cat.startsWith('L4.') || cat.startsWith('L5.') || hasEpithelialMets) && !syncCandidate) {
    if (proc === 'EBUS-TBNA') {
      for (const s of ['TTF-1', 'p40', 'CK7', 'CK20']) addIhc(s);
    }
    if (/cervical|level|neck/i.test(v.specimenName || '')) {
      for (const s of ['p40', 'p16', 'EBER ISH']) addIhc(s);
    }
    for (const s of cup.recommendedIhc) {
      if (recIhc.length >= 6) break;
      addIhc(s);
    }
  }

  const sydneyEntry = SYDNEY[cat] || { code: 'L2', name: 'Benign' };
  const gate4Settled = Boolean(SYDNEY[cat])
    && !adequacyMismatch
    && !(cat.startsWith('L5.') && !str(v.malignantDx))
    && !(hasGranuloma && !znGmsRecorded);

  const step4 = {
    id: 'sydney_tier_hold',
    title: '4. WHO / Sydney System Category (L1\u2013L5) & Ancillary Triage Gate',
    state: gate4Settled ? 'settled' : 'next',
    summary: cat.startsWith('L2.')
      ? `Sydney ${sydneyEntry.code} (${sydneyEntry.name}: ${v.benignDx || 'Reactive lymphoid population'}) — negative-staging caveat auto-enabled when staging for malignancy.`
      : `Sydney ${sydneyEntry.code} (${sydneyEntry.name})${cat.startsWith('L5.') ? ` · ${v.malignantDx || 'Malignancy'}${v.favourPrimary && v.favourPrimary !== 'Not stated' ? ` (${v.favourPrimary})` : ''}` : ''}.`,
    rule: 'A negative (Sydney L2) nodal aspirate does not exclude focal metastatic deposit or partial nodal involvement; L3/L4 and primary lymphoma diagnoses warrant excisional biopsy.',
    quickField: 'category',
    alwaysShowQuickField: true,
    jumpField: 'category',
  };

  const funnelSteps = [step1, step2, step3, step4];
  const firstUnsettled = funnelSteps.find((s) => s.state !== 'settled');
  const pendingSummary = [...recSpecial, ...recIhc.slice(0, 4)];
  const nextTest = firstUnsettled
    ? (pendingSummary.length
      ? `${firstUnsettled.title.replace(/^\d+\.\s*/, '')} (${pendingSummary.join(', ')})`
      : firstUnsettled.title.replace(/^\d+\.\s*/, ''))
    : (pendingSummary.length ? `Consider ancillary studies: ${pendingSummary.join(', ')}` : '');

  let headline = `SYDNEY ${sydneyEntry.code}: ${sydneyEntry.name.toUpperCase()}`;
  if (cat.startsWith('L1.')) {
    headline = `SYDNEY L1: INADEQUATE${v.inadequacyReason ? ` \u00b7 ${v.inadequacyReason}` : ''}`;
  } else if (cat.startsWith('L2.')) {
    headline = `SYDNEY L2: ${(v.benignDx || 'Reactive lymphoid population').toUpperCase()}`;
  } else if (cat.startsWith('L4.')) {
    headline = `SYDNEY L4: SUSPICIOUS FOR ${(v.suspDx || 'MALIGNANCY').toUpperCase()}`;
  } else if (cat.startsWith('L5.')) {
    const fav = v.favourPrimary && v.favourPrimary !== 'Not stated' ? ` \u00b7 ${v.favourPrimary}` : '';
    headline = `SYDNEY L5: ${(v.malignantDx || 'MALIGNANT').toUpperCase()}${fav}`;
  }

  const activeMatrixGroup = lymphNodeFnaMatrixGroupForValues(v);
  const discriminatorCards = buildLymphNodeFnaMatrixCards(activeMatrixGroup, v);

  return {
    procedure: proc,
    totalPreps,
    cellBlockCount: cb,
    category: cat,
    sydneyCode: sydneyEntry.code,
    ebusCartilageOnlyTrap,
    unhandledCartilageTrap,
    hasGranuloma,
    isLymphoidSuspected,
    ihcMap,
    cup,
    syncCandidate,
    canSyncPrimary,
    headline,
    funnelSteps,
    activeMatrixGroup,
    discriminatorCards,
    recommendedSpecial: recSpecial,
    recommendedIhc: recIhc,
    recommendedMol: recMol,
    extraReasons: [],
    nextTest,
    derivationBasis: `${proc} \u00b7 Sydney ${sydneyEntry.code}${cup.quadrant !== 'CK7/CK20 pending' ? ` \u00b7 ${cup.quadrant}` : ''}`,
  };
}

export function buildLymphNodeFnaAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveLymphNodeFna(v);

  const contextPills = [`Sydney ${d.sydneyCode}`, d.procedure];
  if (d.cup.quadrant !== 'CK7/CK20 pending') contextPills.push(d.cup.quadrant);

  const requestedGroup = drawerState?.matrixGroup || drawerState?.matrixFamily || '';
  const activeMatrixGroup = LYMPH_NODE_FNA_MATRIX_GROUPS.some((g) => g.id === requestedGroup)
    ? requestedGroup
    : d.activeMatrixGroup;
  const matrixCards = activeMatrixGroup === d.activeMatrixGroup
    ? d.discriminatorCards
    : buildLymphNodeFnaMatrixCards(activeMatrixGroup, v);

  const stripPills = [{ text: `Sydney ${d.sydneyCode}`, cls: 'cns-grade-pill' }];
  if (d.cup.quadrant !== 'CK7/CK20 pending') stripPills.push({ text: d.cup.quadrant, cls: 'cns-grade-pill' });

  const allPending = [...d.recommendedSpecial, ...d.recommendedIhc, ...d.recommendedMol];

  return {
    rawDerivation: d,
    badge: 'WHO / Sydney Lymph Node FNA',
    title: LYMPH_NODE_FNA_MATRIX_GROUPS.find((g) => g.id === activeMatrixGroup)?.title || 'Sydney System lymph node FNA funnel',
    contextPills,
    stripAriaLabel: 'WHO Sydney System lymph node FNA and EBUS-TBNA algorithmic summary',
    stripTitle: d.headline,
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: LYMPH_NODE_FNA_MATRIX_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      shortLabel: g.shortLabel,
      title: g.title,
      matched: d.activeMatrixGroup === g.id,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'Derived WHO / Sydney Nodal Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: d.canSyncPrimary,
      overrideBadge: 'Unsynced cell-block CUP',
      clearLabel: 'Sync malignantDx & favourPrimary',
      clearTitle: d.syncCandidate ? `Apply ${d.syncCandidate.label}` : 'Sync cell-block CUP lineage',
      clearPatch: d.syncCandidate ? d.syncCandidate.patch : null,
      modeToggle: null,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: allPending.length
          ? `Put part on Hold and queue nodal studies (${allPending.join(', ')})`
          : 'All recommended nodal FNA ancillary studies are already recorded',
        recommendedSpecial: d.recommendedSpecial,
        recommendedIhc: d.recommendedIhc,
        recommendedMol: d.recommendedMol,
        extraReasons: d.extraReasons,
        patchOnHold: {},
      },
    },
  };
}

export function renderLymphNodeFnaAlgoDrawer(container, ctx = {}) {
  const v = ctx.part?.values || {};
  const view = ctx.view || buildLymphNodeFnaAlgoView(v, ctx.drawerState || {});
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
// ADAPTER 2 — `urine_cytology` (The Paris System 2.0 4-Criterion Calculator)
// ============================================================================

const URINE_FEATURES_ORDER = Object.freeze([
  'Benign urothelial cells',
  'Umbrella cells',
  'Squamous cells',
  'Degenerated cells',
  'Inflammatory cells',
  'Red blood cells',
  'Polyomavirus (decoy) cells',
  'Urothelial tissue fragments',
  'Fibrovascular cores',
  'Crystals',
  'N:C ratio 0.7 or more',
  'Hyperchromasia',
  'Irregular nuclear membranes',
  'Coarse chromatin',
  'Necrotic background',
  'Mitoses',
]);

const URINE_PARIS_FEATURES_ORDER = Object.freeze([
  'Markedly increased N:C ratio',
  'Nuclear hyperchromasia',
  'Irregular nuclear membranes',
  'Coarse clumped chromatin',
  'Marked nuclear pleomorphism / mitoses',
  'Necrotic background',
]);

const PARIS_SYNC_PAIRS = Object.freeze({
  nc07: { feature: 'N:C ratio 0.7 or more', paris: 'Markedly increased N:C ratio', label: 'N:C \u2265 0.7' },
  hyperchromasia: { feature: 'Hyperchromasia', paris: 'Nuclear hyperchromasia', label: 'Hyperchromasia' },
  irregularMembranes: { feature: 'Irregular nuclear membranes', paris: 'Irregular nuclear membranes', label: 'Irregular membranes' },
  coarseChromatin: { feature: 'Coarse chromatin', paris: 'Coarse clumped chromatin', label: 'Coarse chromatin' },
  necrosis: { feature: 'Necrotic background', paris: 'Necrotic background', label: 'Necrotic background' },
  mitoses: { feature: 'Mitoses', paris: 'Marked nuclear pleomorphism / mitoses', label: 'Pleomorphism / mitoses' },
});

const HIGH_GRADE_URINE_FEATURES = Object.freeze([
  'N:C ratio 0.7 or more',
  'Hyperchromasia',
  'Irregular nuclear membranes',
  'Coarse chromatin',
  'Necrotic background',
  'Mitoses',
]);

/**
 * Atomic toggle keeping `urine_cytology` `features` and `parisFeatures` 100% synchronised.
 */
export function toggleUrineParisCriterionPatch(values = {}, criterionKey) {
  const pair = PARIS_SYNC_PAIRS[criterionKey];
  if (!pair) return {};
  const feats = arr(values.features);
  const pFeats = arr(values.parisFeatures);
  const isActive = feats.includes(pair.feature) || pFeats.includes(pair.paris);

  const nextFeats = isActive
    ? feats.filter((x) => x !== pair.feature)
    : ensureInOrderedList(feats, [pair.feature], [], URINE_FEATURES_ORDER);
  const nextParis = isActive
    ? pFeats.filter((x) => x !== pair.paris)
    : ensureInOrderedList(pFeats, [pair.paris], [], URINE_PARIS_FEATURES_ORDER);

  return {
    features: nextFeats,
    parisFeatures: nextParis,
  };
}

export const URINE_MATRIX_GROUPS = Object.freeze([
  Object.freeze({
    id: 'benign_reactive_mimics',
    label: 'Benign, Instrumentation, Calculi & Decoy Mimics',
    shortLabel: 'Benign & Mimics',
    title: 'Paris 2.0 adequacy (<25 ml voided), benign/instrumented fragments, calculi, ileal conduit & BK decoy cells',
  }),
  Object.freeze({
    id: 'lgun_auc',
    label: 'Low-Grade Urothelial Neoplasia (LGUN) & AUC',
    shortLabel: 'LGUN & AUC',
    title: 'True papillary fibrovascular-core LGUN (under NHGUC) vs sub-threshold Atypical Urothelial Cells (AUC)',
  }),
  Object.freeze({
    id: 'shguc_hguc',
    label: 'Suspicious (SHGUC) & High-Grade (HGUC)',
    shortLabel: 'SHGUC & HGUC',
    title: 'Paris 2.0 4-criterion high-grade urothelial carcinoma: SHGUC (5-10 cells) vs HGUC (>=10 cells)',
  }),
  Object.freeze({
    id: 'non_urothelial_secondary',
    label: 'Non-Urothelial & Secondary Malignancies',
    shortLabel: 'Non-Urothelial & Secondary',
    title: 'Primary squamous, adenocarcinoma, small cell neuroendocrine carcinoma & secondary/direct-extension carcinoma',
  }),
]);

export function buildUrineMatrixCards(groupId = 'all', values = {}) {
  const v = values || {};
  const feats = arr(v.features);
  const pFeats = arr(v.parisFeatures);
  const has = (f) => feats.includes(f);
  const hasP = (f) => pFeats.includes(f);
  const cat = str(v.category || 'Negative for high grade urothelial carcinoma');
  const volMl = num(v.volume);
  const ihcMap = extractCytoAncillaryIhcMap(v.ancillary);
  const pos = (...ms) => ms.some((m) => ['pos', 'focal', 'weak'].includes(ihcMap[canonCytoMarker(m)]));

  const cards = [
    {
      id: 'ur_unsatisfactory_low_vol',
      group: 'benign_reactive_mimics',
      entity: 'Unsatisfactory / acellular voided urine (<25 ml)',
      gradeLabel: 'Paris 2.0 · ND / Unsatisfactory',
      isSelected: cat === 'Non-diagnostic / unsatisfactory',
      atlasTarget: { fieldId: 'category', groupHeading: 'NHGUC — benign urothelial, umbrella and reactive cells' },
      choosePatch: {
        adequacy: 'Unsatisfactory',
        inadequacyReason: 'Volume less than 25 ml',
        category: 'Non-diagnostic / unsatisfactory',
        lgun: false,
        parisFeatures: [],
      },
      criteria: [
        { label: 'Voided volume <25 ml / acellular', state: (v.adequacy === 'Unsatisfactory' || (v.specimenType === 'Voided urine' && volMl !== null && volMl < 25)) ? 1 : 0 },
        { label: 'Zero urothelial atypia', state: (has('N:C ratio 0.7 or more') || has('Hyperchromasia')) ? -1 : 1 },
      ],
    },
    {
      id: 'ur_nhguc_benign',
      group: 'benign_reactive_mimics',
      entity: 'Benign voided urothelium & umbrella cells',
      gradeLabel: 'Paris 2.0 · NHGUC',
      isSelected: cat === 'Negative for high grade urothelial carcinoma' && !v.lgun && !has('Polyomavirus (decoy) cells') && !has('Urothelial tissue fragments') && v.specimenType !== 'Ileal conduit urine',
      atlasTarget: { fieldId: 'category', groupHeading: 'NHGUC — benign urothelial, umbrella and reactive cells' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'Negative for high grade urothelial carcinoma',
        lgun: false,
        features: ['Benign urothelial cells', 'Umbrella cells', 'Squamous cells'],
        parisFeatures: [],
      },
      criteria: [
        { label: 'Low N:C ratio (<0.5) & smooth contours', state: has('N:C ratio 0.7 or more') ? -1 : 1 },
        { label: 'Benign urothelial / umbrella cells', state: (has('Benign urothelial cells') || has('Umbrella cells')) ? 1 : 0 },
      ],
    },
    {
      id: 'ur_nhguc_instrumented',
      group: 'benign_reactive_mimics',
      entity: 'Instrumented / washing benign urothelial tissue fragments',
      gradeLabel: 'Paris 2.0 · NHGUC (No LGUN)',
      isSelected: cat === 'Negative for high grade urothelial carcinoma' && !v.lgun && has('Urothelial tissue fragments') && !has('Crystals'),
      atlasTarget: { fieldId: 'features', groupHeading: 'Benign urothelial, umbrella and reactive cells' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'Negative for high grade urothelial carcinoma',
        lgun: false,
        features: ['Benign urothelial cells', 'Umbrella cells', 'Urothelial tissue fragments'],
        parisFeatures: [],
      },
      criteria: [
        { label: 'Smooth-collared urothelial clusters', state: has('Urothelial tissue fragments') ? 1 : 0 },
        { label: 'No fibrovascular cores', state: has('Fibrovascular cores') ? -1 : 1 },
        { label: 'Catheterised / washing context', state: v.specimenType && v.specimenType !== 'Voided urine' ? 1 : 0 },
      ],
    },
    {
      id: 'ur_nhguc_calculi',
      group: 'benign_reactive_mimics',
      entity: 'Urolithiasis / crystal-associated reactive urothelial clusters',
      gradeLabel: 'Paris 2.0 · NHGUC (Calculi trap)',
      isSelected: cat === 'Negative for high grade urothelial carcinoma' && !v.lgun && has('Crystals'),
      atlasTarget: { fieldId: 'features', groupHeading: 'Benign urothelial, umbrella and reactive cells' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'Negative for high grade urothelial carcinoma',
        lgun: false,
        features: ['Benign urothelial cells', 'Urothelial tissue fragments', 'Crystals', 'Red blood cells', 'Inflammatory cells'],
        parisFeatures: [],
      },
      criteria: [
        { label: 'Crystals & haematuria/inflammation', state: has('Crystals') ? 1 : 0 },
        { label: 'No true fibrovascular cores', state: has('Fibrovascular cores') ? -1 : 1 },
        { label: 'No N:C >=0.7 coarse-chromatin cells', state: (has('N:C ratio 0.7 or more') && has('Coarse chromatin')) ? -1 : 1 },
      ],
    },
    {
      id: 'ur_polyoma_decoy',
      group: 'benign_reactive_mimics',
      entity: 'Polyomavirus (BK virus) decoy cells (HGUC mimic)',
      gradeLabel: 'Paris 2.0 · NHGUC (Viral CPE)',
      isSelected: cat === 'Negative for high grade urothelial carcinoma' && has('Polyomavirus (decoy) cells'),
      atlasTarget: { fieldId: 'category', groupHeading: 'Polyomavirus (BK virus) decoy cells — key mimic of HGUC' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'Negative for high grade urothelial carcinoma',
        lgun: false,
        features: ['Benign urothelial cells', 'Polyomavirus (decoy) cells'],
        parisFeatures: [],
      },
      criteria: [
        { label: 'Glassy ground-glass viral inclusion & comet tail', state: has('Polyomavirus (decoy) cells') ? 1 : 0 },
        { label: 'Smooth rounded nuclear rim (not irregular)', state: has('Irregular nuclear membranes') ? -1 : 1 },
        { label: 'SV40+ if cell block stained', state: pos('SV40') ? 1 : 0 },
      ],
    },
    {
      id: 'ur_ileal_conduit',
      group: 'benign_reactive_mimics',
      entity: 'Benign ileal conduit urine (degenerated enteric epithelium)',
      gradeLabel: 'Paris 2.0 · NHGUC (Conduit)',
      isSelected: cat === 'Negative for high grade urothelial carcinoma' && v.specimenType === 'Ileal conduit urine',
      atlasTarget: { fieldId: 'category', groupHeading: 'NHGUC — benign urothelial, umbrella and reactive cells' },
      choosePatch: {
        specimenType: 'Ileal conduit urine',
        adequacy: 'Satisfactory',
        category: 'Negative for high grade urothelial carcinoma',
        lgun: false,
        features: ['Degenerated cells', 'Inflammatory cells'],
        parisFeatures: [],
      },
      criteria: [
        { label: 'Ileal conduit diversion specimen', state: v.specimenType === 'Ileal conduit urine' ? 1 : 0 },
        { label: 'Degenerated intestinal cells & mucus', state: has('Degenerated cells') ? 1 : 0 },
        { label: 'No preserved N:C >=0.7 urothelial cells', state: has('N:C ratio 0.7 or more') ? -1 : 1 },
      ],
    },
    {
      id: 'ur_lgun_cores',
      group: 'lgun_auc',
      entity: 'Low-grade urothelial neoplasia (papillary fibrovascular cores)',
      gradeLabel: 'Paris 2.0 · NHGUC + LGUN note',
      isSelected: cat === 'Negative for high grade urothelial carcinoma' && Boolean(v.lgun),
      atlasTarget: { fieldId: 'category', groupHeading: 'LGUN — low-grade urothelial neoplasia (reported under NHGUC in TPS 2.0)' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'Negative for high grade urothelial carcinoma',
        lgun: true,
        features: ['Benign urothelial cells', 'Urothelial tissue fragments', 'Fibrovascular cores'],
        parisFeatures: [],
      },
      criteria: [
        { label: '3D papillary clusters with fibrovascular cores', state: has('Fibrovascular cores') ? 1 : (v.lgun ? -1 : 0) },
        { label: 'Uniform bland nuclei (no HGUC atypia)', state: (has('N:C ratio 0.7 or more') && has('Hyperchromasia')) ? -1 : 1 },
      ],
    },
    {
      id: 'ur_auc',
      group: 'lgun_auc',
      entity: 'Atypical urothelial cells (AUC)',
      gradeLabel: 'Paris 2.0 · AUC',
      isSelected: cat === 'Atypical urothelial cells',
      atlasTarget: { fieldId: 'category', groupHeading: 'AUC — atypical urothelial cells' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'Atypical urothelial cells',
        lgun: false,
        features: ['Benign urothelial cells', 'Hyperchromasia'],
        parisFeatures: ['Nuclear hyperchromasia'],
      },
      criteria: [
        { label: 'Non-superficial N:C >0.5 + 1 minor criterion', state: (has('Hyperchromasia') || has('Irregular nuclear membranes') || has('Coarse chromatin') || has('N:C ratio 0.7 or more')) ? 1 : 0 },
        { label: 'Below full SHGUC/HGUC threshold', state: (has('N:C ratio 0.7 or more') && has('Hyperchromasia') && (has('Irregular nuclear membranes') || has('Coarse chromatin'))) ? -1 : 1 },
      ],
    },
    {
      id: 'ur_shguc',
      group: 'shguc_hguc',
      entity: 'Suspicious for high-grade urothelial carcinoma (5\u201310 cells)',
      gradeLabel: 'Paris 2.0 · SHGUC',
      isSelected: cat === 'Suspicious for high grade urothelial carcinoma',
      atlasTarget: { fieldId: 'category', groupHeading: 'SHGUC — suspicious for high-grade urothelial carcinoma' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'Suspicious for high grade urothelial carcinoma',
        lgun: false,
        features: ['N:C ratio 0.7 or more', 'Hyperchromasia', 'Irregular nuclear membranes'],
        parisFeatures: ['Markedly increased N:C ratio', 'Nuclear hyperchromasia', 'Irregular nuclear membranes'],
      },
      criteria: [
        { label: 'N:C \u2265 0.7 + hyperchromasia', state: ((has('N:C ratio 0.7 or more') || hasP('Markedly increased N:C ratio')) && (has('Hyperchromasia') || hasP('Nuclear hyperchromasia'))) ? 1 : 0 },
        { label: 'Irregular membranes and/or coarse chromatin', state: (has('Irregular nuclear membranes') || has('Coarse chromatin')) ? 1 : 0 },
        { label: 'Limited abnormal cell count (<10 cells)', state: cat === 'Suspicious for high grade urothelial carcinoma' ? 1 : 0 },
      ],
    },
    {
      id: 'ur_hguc',
      group: 'shguc_hguc',
      entity: 'High-grade urothelial carcinoma (\u226510 abnormal cells)',
      gradeLabel: 'Paris 2.0 · HGUC',
      isSelected: cat === 'High grade urothelial carcinoma',
      atlasTarget: { fieldId: 'category', groupHeading: 'HGUC — high-grade urothelial carcinoma' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'High grade urothelial carcinoma',
        lgun: false,
        features: ['N:C ratio 0.7 or more', 'Hyperchromasia', 'Irregular nuclear membranes', 'Coarse chromatin', 'Necrotic background'],
        parisFeatures: ['Markedly increased N:C ratio', 'Nuclear hyperchromasia', 'Irregular nuclear membranes', 'Coarse clumped chromatin', 'Necrotic background'],
      },
      criteria: [
        { label: 'N:C \u2265 0.7', state: (has('N:C ratio 0.7 or more') || hasP('Markedly increased N:C ratio')) ? 1 : 0 },
        { label: 'Moderate-to-severe hyperchromasia', state: (has('Hyperchromasia') || hasP('Nuclear hyperchromasia')) ? 1 : 0 },
        { label: 'Irregular membranes / coarse chromatin', state: (has('Irregular nuclear membranes') || has('Coarse chromatin')) ? 1 : 0 },
        { label: 'Necrotic diathesis / >=10 malignant cells', state: (has('Necrotic background') || cat === 'High grade urothelial carcinoma') ? 1 : 0 },
      ],
    },
    {
      id: 'ur_scc',
      group: 'non_urothelial_secondary',
      entity: 'Squamous cell carcinoma of the urinary tract',
      gradeLabel: 'Paris 2.0 · Other malignancy (p40+)',
      isSelected: cat === 'Other malignancy' && v.otherMalignancy === 'Squamous cell carcinoma',
      atlasTarget: { fieldId: 'features', groupHeading: 'High-grade nuclear criteria (N:C ≥ 0.7, hyperchromasia, irregular contours)' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'Other malignancy',
        otherMalignancy: 'Squamous cell carcinoma',
        lgun: false,
        features: ['Squamous cells', 'Hyperchromasia', 'Irregular nuclear membranes', 'Necrotic background'],
      },
      criteria: [
        { label: 'Keratinising malignant caudate/tadpole squames', state: has('Squamous cells') && has('Hyperchromasia') ? 1 : 0 },
        { label: 'p40+ / CK5/6+ (GATA3\u2212 / CK20\u2212)', state: pos('p40', 'CK5/6') ? 1 : 0 },
      ],
    },
    {
      id: 'ur_adeno',
      group: 'non_urothelial_secondary',
      entity: 'Primary bladder / urachal or enteric-conduit adenocarcinoma',
      gradeLabel: 'Paris 2.0 · Other malignancy',
      isSelected: cat === 'Other malignancy' && v.otherMalignancy === 'Adenocarcinoma',
      atlasTarget: { fieldId: 'features', groupHeading: 'High-grade nuclear criteria (N:C ≥ 0.7, hyperchromasia, irregular contours)' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'Other malignancy',
        otherMalignancy: 'Adenocarcinoma',
        lgun: false,
        features: ['Hyperchromasia', 'Irregular nuclear membranes', 'Necrotic background'],
      },
      criteria: [
        { label: 'Glandular / mucinous / signet-ring clusters', state: cat === 'Other malignancy' && v.otherMalignancy === 'Adenocarcinoma' ? 1 : 0 },
        { label: 'CDX2+ / CK20+ (exclude colorectal invasion)', state: pos('CDX2', 'CK20') ? 1 : 0 },
      ],
    },
    {
      id: 'ur_small_cell',
      group: 'non_urothelial_secondary',
      entity: 'Small cell neuroendocrine carcinoma of bladder',
      gradeLabel: 'Paris 2.0 · Other malignancy (Syn+/INSM1+)',
      isSelected: cat === 'Other malignancy' && v.otherMalignancy === 'Small cell neuroendocrine carcinoma',
      atlasTarget: { fieldId: 'category', groupHeading: 'HGUC — high-grade urothelial carcinoma' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'Other malignancy',
        otherMalignancy: 'Small cell neuroendocrine carcinoma',
        lgun: false,
        features: ['N:C ratio 0.7 or more', 'Hyperchromasia', 'Necrotic background', 'Mitoses'],
      },
      criteria: [
        { label: 'Moulded small hyperchromatic nuclei & necrosis', state: (has('N:C ratio 0.7 or more') && has('Necrotic background')) ? 1 : 0 },
        { label: 'Synaptophysin+ / Chromogranin A+ / INSM1+', state: pos('Synaptophysin', 'Chromogranin A', 'INSM1') ? 1 : 0 },
      ],
    },
    {
      id: 'ur_metastatic_ca',
      group: 'non_urothelial_secondary',
      entity: 'Secondary / direct-extension carcinoma (prostate, renal, Mullerian, GI)',
      gradeLabel: 'Paris 2.0 · Other malignancy (CUP IHC)',
      isSelected: cat === 'Other malignancy' && (v.otherMalignancy === 'Metastatic carcinoma' || v.otherMalignancy === 'Lymphoma'),
      atlasTarget: { fieldId: 'category', groupHeading: 'HGUC — high-grade urothelial carcinoma' },
      choosePatch: {
        adequacy: 'Satisfactory',
        category: 'Other malignancy',
        otherMalignancy: 'Metastatic carcinoma',
        lgun: false,
        features: ['Hyperchromasia', 'Irregular nuclear membranes'],
      },
      criteria: [
        { label: 'Non-urothelial cytology (macronucleoli / acini)', state: cat === 'Other malignancy' && v.otherMalignancy === 'Metastatic carcinoma' ? 1 : 0 },
        { label: 'NKX3.1/PSA+ or PAX8+ or CDX2+ (GATA3\u2212)', state: pos('NKX3.1', 'PSA', 'PAX8', 'CDX2') ? 1 : 0 },
      ],
    },
  ];

  if (!groupId || groupId === 'all') return cards;
  return cards.filter((c) => c.group === groupId);
}

function urineMatrixGroupForValues(v = {}) {
  const cat = str(v.category || 'Negative for high grade urothelial carcinoma');
  if (cat === 'Other malignancy') return 'non_urothelial_secondary';
  if (cat === 'Suspicious for high grade urothelial carcinoma' || cat === 'High grade urothelial carcinoma') {
    return 'shguc_hguc';
  }
  if (cat === 'Atypical urothelial cells' || v.lgun || arr(v.features).includes('Fibrovascular cores')) {
    return 'lgun_auc';
  }
  return 'benign_reactive_mimics';
}

export function deriveUrineCytology(values = {}) {
  const v = values || {};
  const specType = str(v.specimenType || 'Voided urine');
  const adeq = str(v.adequacy || 'Satisfactory');
  const cat = str(v.category || 'Negative for high grade urothelial carcinoma');
  const feats = arr(v.features);
  const pFeats = arr(v.parisFeatures);
  const has = (f) => feats.includes(f);
  const hasP = (f) => pFeats.includes(f);
  const volMl = num(v.volume);
  const cb = num(v.cellBlock) || 0;

  // Live Paris System 2.0 4-Criterion Nuclear Calculator
  const hasHighNc = has('N:C ratio 0.7 or more') || hasP('Markedly increased N:C ratio');
  const hasHyperchromasia = has('Hyperchromasia') || hasP('Nuclear hyperchromasia');
  const hasIrregularMembranes = has('Irregular nuclear membranes') || hasP('Irregular nuclear membranes');
  const hasCoarseChromatin = has('Coarse chromatin') || hasP('Coarse clumped chromatin');
  const hasNecrosis = has('Necrotic background') || hasP('Necrotic background');
  const hasMitoses = has('Mitoses') || hasP('Marked nuclear pleomorphism / mitoses');

  const parisCriteriaCount = [
    hasHighNc,
    hasHyperchromasia,
    hasIrregularMembranes,
    hasCoarseChromatin,
  ].filter(Boolean).length;

  const hasDecoyCells = has('Polyomavirus (decoy) cells');
  const decoyMimicOnly = hasDecoyCells && !hasIrregularMembranes && !hasCoarseChromatin && !hasNecrosis;

  const qualifiesHighGrade = hasHighNc && hasHyperchromasia && (hasIrregularMembranes || hasCoarseChromatin);
  let derivedParisCategory = 'Negative for high grade urothelial carcinoma';
  if (cat === 'Other malignancy') {
    derivedParisCategory = 'Other malignancy';
  } else if (qualifiesHighGrade) {
    if (cat === 'Suspicious for high grade urothelial carcinoma' || cat === 'High grade urothelial carcinoma') {
      derivedParisCategory = cat;
    } else {
      derivedParisCategory = hasNecrosis
        ? 'High grade urothelial carcinoma'
        : 'Suspicious for high grade urothelial carcinoma';
    }
  } else if ((parisCriteriaCount >= 1 || hasMitoses) && !decoyMimicOnly) {
    derivedParisCategory = 'Atypical urothelial cells';
  } else if (adeq === 'Unsatisfactory') {
    derivedParisCategory = 'Non-diagnostic / unsatisfactory';
  }

  const hasAnyAtypia = qualifiesHighGrade
    || parisCriteriaCount > 0
    || Boolean(v.lgun)
    || has('Fibrovascular cores')
    || ['Atypical urothelial cells', 'Suspicious for high grade urothelial carcinoma', 'High grade urothelial carcinoma', 'Other malignancy'].includes(cat);

  // Gate 1: Specimen Modality, Volume & Paris 2.0 Adequacy Override Gate
  const isVoided = specType === 'Voided urine';
  const unsatisfactoryWithAtypiaTrap = adeq === 'Unsatisfactory' && hasAnyAtypia;
  const adequacyCategoryMismatch = (adeq === 'Unsatisfactory' && cat !== 'Non-diagnostic / unsatisfactory')
    || (cat === 'Non-diagnostic / unsatisfactory' && adeq !== 'Unsatisfactory');
  const lowVolumeVoidedSuboptimal = isVoided && volMl !== null && volMl < 25 && !hasAnyAtypia && adeq === 'Satisfactory';

  const gate1Settled = volMl !== null && !unsatisfactoryWithAtypiaTrap && !adequacyCategoryMismatch && !lowVolumeVoidedSuboptimal;
  let gate1Summary = `${specType} · ${volMl !== null ? `${volMl} ml` : 'volume unstated'} · Adequacy: ${adeq}.`;
  if (unsatisfactoryWithAtypiaTrap) {
    gate1Summary = 'Paris 2.0 Adequacy Override Trap: atypical, suspicious, or malignant cells are present — specimen MUST be marked Satisfactory regardless of low volume or scant benign cellularity!';
  } else if (lowVolumeVoidedSuboptimal) {
    gate1Summary = `Voided urine volume is ${volMl} ml (<25 ml optimal Paris 2.0 threshold) without atypia — confirm cellularity or qualify as limited / unsatisfactory.`;
  }

  const step1 = {
    id: 'paris_adequacy_volume',
    title: '1. Specimen Type, Volume (<25 ml) & Paris 2.0 Adequacy Gate',
    state: gate1Settled ? 'settled' : 'next',
    summary: gate1Summary,
    rule: 'In The Paris System 2.0, voided urine >=25-30 ml (ThinPrep/LBC) is optimal for ruling out HGUC, whereas ANY atypical, suspicious, or malignant cells automatically make the specimen Satisfactory.',
    quickField: 'adequacy',
    jumpField: 'specimenType',
    atlasTarget: { fieldId: 'category', groupHeading: 'NHGUC — benign urothelial, umbrella and reactive cells' },
    quickPills: [
      makeQuickPill({
        id: 'ur_override_satisfactory',
        label: 'Satisfactory (override low volume)',
        active: adeq === 'Satisfactory',
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Satisfactory',
          category: cur.category === 'Non-diagnostic / unsatisfactory'
            ? (qualifiesHighGrade ? derivedParisCategory : 'Negative for high grade urothelial carcinoma')
            : cur.category,
        }),
      }),
      makeQuickPill({
        id: 'ur_limited_cellularity',
        label: 'Satisfactory, limited by low cellularity',
        active: adeq === 'Satisfactory, limited by low cellularity',
        values: v,
        buildPatch: () => ({ adequacy: 'Satisfactory, limited by low cellularity' }),
      }),
      makeQuickPill({
        id: 'ur_unsat_vol25',
        label: 'Unsatisfactory (<25 ml, no atypia)',
        active: adeq === 'Unsatisfactory' && v.inadequacyReason === 'Volume less than 25 ml',
        values: v,
        buildPatch: () => ({
          adequacy: 'Unsatisfactory',
          inadequacyReason: 'Volume less than 25 ml',
          category: 'Non-diagnostic / unsatisfactory',
          lgun: false,
        }),
      }),
    ],
  };

  // Gate 2: Live Paris System 2.0 4-Criterion Nuclear Calculator Gate
  const parisCategoryAligned = cat === 'Other malignancy'
    || (qualifiesHighGrade && ['Suspicious for high grade urothelial carcinoma', 'High grade urothelial carcinoma'].includes(cat))
    || (!qualifiesHighGrade && parisCriteriaCount >= 1 && !decoyMimicOnly && cat === 'Atypical urothelial cells')
    || (parisCriteriaCount === 0 && ['Negative for high grade urothelial carcinoma', 'Non-diagnostic / unsatisfactory'].includes(cat))
    || (decoyMimicOnly && cat === 'Negative for high grade urothelial carcinoma');

  let gate2Summary = `Paris 2.0 score: ${parisCriteriaCount}/4 nuclear criteria (`
    + `${hasHighNc ? 'N:C \u22650.7' : 'N:C <0.7'}, `
    + `${hasHyperchromasia ? 'hyperchromasia+' : 'no hyperchromasia'}, `
    + `${hasIrregularMembranes ? 'irregular membranes+' : 'smooth membranes'}, `
    + `${hasCoarseChromatin ? 'coarse chromatin+' : 'fine chromatin'})`;
  if (qualifiesHighGrade) {
    gate2Summary += ` \u2192 Qualifies morphologically for SHGUC (5\u201310 cells) or HGUC (\u226510 cells${hasNecrosis ? ', necrotic diathesis present' : ''}).`;
  } else if (parisCriteriaCount >= 1 && !decoyMimicOnly) {
    gate2Summary += ' \u2192 Sub-threshold nuclear atypia qualifies for Atypical urothelial cells (AUC).';
  } else {
    gate2Summary += ' \u2192 Negative for high-grade urothelial carcinoma (NHGUC).';
  }

  const step2 = {
    id: 'paris_4_criteria_calculator',
    title: '2. Paris System 2.0 4-Criterion HGUC Calculator Gate',
    state: parisCategoryAligned ? 'settled' : 'next',
    summary: gate2Summary,
    rule: 'SHGUC/HGUC requires non-superficial, non-degenerated cells with N:C >=0.7 + moderate/severe hyperchromasia + >=1 of (irregular nuclear membranes, coarse clumped chromatin); cell quantity separates SHGUC (5-10) from HGUC (>=10).',
    jumpField: 'features',
    atlasTarget: {
      fieldId: 'features',
      groupHeading: 'High-grade nuclear criteria (N:C ≥ 0.7, hyperchromasia, irregular contours)',
    },
    quickPills: [
      ...Object.entries(PARIS_SYNC_PAIRS).map(([key, pair]) => makeQuickPill({
        id: `paris_crit_${key}`,
        label: pair.label,
        title: `Toggle "${pair.feature}" & synchronise Paris cytomorphology`,
        active: has(pair.feature) || hasP(pair.paris),
        values: v,
        buildPatch: (cur) => toggleUrineParisCriterionPatch(cur, key),
      })),
      makeQuickPill({
        id: 'apply_paris_nhguc',
        label: 'Apply NHGUC',
        active: cat === 'Negative for high grade urothelial carcinoma' && parisCriteriaCount === 0,
        toast: 'Applied Paris 2.0 NHGUC',
        values: v,
        buildPatch: (cur) => ({
          adequacy: cur.adequacy === 'Unsatisfactory' ? 'Satisfactory' : (cur.adequacy || 'Satisfactory'),
          category: 'Negative for high grade urothelial carcinoma',
          features: ensureInOrderedList(cur.features, ['Benign urothelial cells'], HIGH_GRADE_URINE_FEATURES, URINE_FEATURES_ORDER),
          parisFeatures: [],
        }),
      }),
      makeQuickPill({
        id: 'apply_paris_auc',
        label: 'Apply AUC',
        active: cat === 'Atypical urothelial cells',
        toast: 'Applied Paris 2.0 Atypical urothelial cells (AUC)',
        values: v,
        buildPatch: (cur) => {
          const baseFeats = arr(cur.features).filter((f) => !HIGH_GRADE_URINE_FEATURES.includes(f));
          return {
            adequacy: 'Satisfactory',
            category: 'Atypical urothelial cells',
            lgun: false,
            features: ensureInOrderedList(baseFeats, ['Hyperchromasia'], [], URINE_FEATURES_ORDER),
            parisFeatures: ['Nuclear hyperchromasia'],
          };
        },
      }),
      makeQuickPill({
        id: 'apply_paris_shguc',
        label: 'Apply Paris 2.0 SHGUC',
        active: cat === 'Suspicious for high grade urothelial carcinoma' && qualifiesHighGrade,
        toast: 'Applied Paris 2.0 SHGUC (5-10 abnormal cells)',
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Satisfactory',
          category: 'Suspicious for high grade urothelial carcinoma',
          lgun: false,
          features: ensureInOrderedList(
            cur.features,
            ['N:C ratio 0.7 or more', 'Hyperchromasia', 'Irregular nuclear membranes'],
            [],
            URINE_FEATURES_ORDER
          ),
          parisFeatures: ensureInOrderedList(
            cur.parisFeatures,
            ['Markedly increased N:C ratio', 'Nuclear hyperchromasia', 'Irregular nuclear membranes'],
            [],
            URINE_PARIS_FEATURES_ORDER
          ),
        }),
      }),
      makeQuickPill({
        id: 'apply_paris_hguc',
        label: 'Apply Paris 2.0 HGUC',
        active: cat === 'High grade urothelial carcinoma' && qualifiesHighGrade,
        toast: 'Applied Paris 2.0 HGUC (>=10 abnormal cells)',
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Satisfactory',
          category: 'High grade urothelial carcinoma',
          lgun: false,
          features: ensureInOrderedList(
            cur.features,
            ['N:C ratio 0.7 or more', 'Hyperchromasia', 'Irregular nuclear membranes', 'Coarse chromatin'],
            [],
            URINE_FEATURES_ORDER
          ),
          parisFeatures: ensureInOrderedList(
            cur.parisFeatures,
            ['Markedly increased N:C ratio', 'Nuclear hyperchromasia', 'Irregular nuclear membranes', 'Coarse clumped chromatin'],
            [],
            URINE_PARIS_FEATURES_ORDER
          ),
        }),
      }),
    ],
  };

  // Gate 3: LGUN Fibrovascular-Core Rule, BK Decoy & Instrumentation/Conduit Traps Gate
  const hasTissueFragments = has('Urothelial tissue fragments');
  const hasFibrovascularCores = has('Fibrovascular cores');
  const hasCrystals = has('Crystals');
  const isIlealConduit = specType === 'Ileal conduit urine';
  const isInstrumented = !isVoided && !isIlealConduit;

  const lgunWithoutCoresTrap = Boolean(v.lgun) && (!hasFibrovascularCores || cat !== 'Negative for high grade urothelial carcinoma');
  const coresWithoutLgunFlag = hasFibrovascularCores && !qualifiesHighGrade && cat === 'Negative for high grade urothelial carcinoma' && !v.lgun;
  const decoyOvercalledTrap = decoyMimicOnly && ['Atypical urothelial cells', 'Suspicious for high grade urothelial carcinoma', 'High grade urothelial carcinoma'].includes(cat);

  const gate3Settled = !lgunWithoutCoresTrap && !coresWithoutLgunFlag && !decoyOvercalledTrap;
  let gate3Summary = 'No LGUN fibrovascular-core contradiction or polyomavirus decoy overcall detected.';
  if (lgunWithoutCoresTrap) {
    gate3Summary = 'LGUN Trap: low-grade urothelial neoplasia requires genuine 3D papillary clusters with Fibrovascular cores reported under NHGUC — benign tissue fragments in washings/catheterised urine or urolithiasis are NHGUC (lgun: false)!';
  } else if (coresWithoutLgunFlag) {
    gate3Summary = 'Fibrovascular cores are ticked under NHGUC without the LGUN checkbox enabled — enable LGUN note if genuine papillary cores are present.';
  } else if (decoyOvercalledTrap) {
    gate3Summary = 'Polyomavirus (BK) Decoy Trap: glassy intranuclear inclusions with smooth nuclear outlines mimic HGUC — report under NHGUC unless genuine irregular-membrane high-grade cells coexist!';
  } else if (isIlealConduit) {
    gate3Summary = 'Ileal conduit specimen: abundant degenerated intestinal epithelial cells, mucus and bacteria are expected background — avoid overcalling degenerated enteric cells as AUC.';
  } else if (hasTissueFragments && (isInstrumented || hasCrystals)) {
    gate3Summary = `${isInstrumented ? specType : 'Urolithiasis (crystals)'}: cohesive urothelial tissue fragments without fibrovascular cores represent benign mechanical/reactive exfoliation (NHGUC).`;
  }

  const step3 = {
    id: 'lgun_decoy_instrumentation_traps',
    title: '3. LGUN Fibrovascular-Core, BK Decoy & Conduit/Instrumentation Gate',
    state: gate3Settled ? 'settled' : 'next',
    summary: gate3Summary,
    rule: 'In TPS 2.0, LGUN is folded under NHGUC and diagnosed ONLY when true fibrovascular cores are seen; BK polyomavirus decoy cells retain smooth rounded nuclear contours despite dark glassy inclusions.',
    jumpField: 'lgun',
    atlasTarget: hasDecoyCells
      ? { fieldId: 'category', groupHeading: 'Polyomavirus (BK virus) decoy cells — key mimic of HGUC' }
      : { fieldId: 'category', groupHeading: 'LGUN — low-grade urothelial neoplasia (reported under NHGUC in TPS 2.0)' },
    quickPills: [
      makeQuickPill({
        id: 'ur_lgun_true_cores',
        label: 'NHGUC + LGUN (fibrovascular cores)',
        active: cat === 'Negative for high grade urothelial carcinoma' && Boolean(v.lgun) && hasFibrovascularCores,
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Satisfactory',
          category: 'Negative for high grade urothelial carcinoma',
          lgun: true,
          features: ensureInOrderedList(cur.features, ['Urothelial tissue fragments', 'Fibrovascular cores'], HIGH_GRADE_URINE_FEATURES, URINE_FEATURES_ORDER),
          parisFeatures: [],
        }),
      }),
      makeQuickPill({
        id: 'ur_benign_fragments_no_lgun',
        label: 'Benign instrumented/calculi fragments (lgun: false)',
        active: cat === 'Negative for high grade urothelial carcinoma' && !v.lgun && hasTissueFragments && !hasFibrovascularCores,
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Satisfactory',
          category: 'Negative for high grade urothelial carcinoma',
          lgun: false,
          features: ensureInOrderedList(cur.features, ['Benign urothelial cells', 'Urothelial tissue fragments'], ['Fibrovascular cores', ...HIGH_GRADE_URINE_FEATURES], URINE_FEATURES_ORDER),
          parisFeatures: [],
        }),
      }),
      makeQuickPill({
        id: 'ur_polyoma_decoy_nhguc',
        label: 'Polyomavirus decoy cells (NHGUC)',
        active: cat === 'Negative for high grade urothelial carcinoma' && !v.lgun && hasDecoyCells,
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Satisfactory',
          category: 'Negative for high grade urothelial carcinoma',
          lgun: false,
          features: ensureInOrderedList(cur.features, ['Benign urothelial cells', 'Polyomavirus (decoy) cells'], HIGH_GRADE_URINE_FEATURES, URINE_FEATURES_ORDER),
          parisFeatures: [],
        }),
      }),
    ],
  };

  // Gate 4: Non-Urothelial / Secondary Malignancy & Cell-Block IHC Gate
  const ihcMap = extractCytoAncillaryIhcMap(v.ancillary);
  const cup = deriveCupCoordinate(ihcMap);
  const st = (m) => ihcMap[canonCytoMarker(m)] || null;
  const isPos = (...ms) => ms.some((m) => ['pos', 'focal', 'weak'].includes(st(m)));
  const isNeg = (...ms) => ms.some((m) => st(m) === 'neg');

  const urineIhcMarkers = [
    ['gata3_pos', 'GATA3+', 'GATA3', 'pos'],
    ['gata3_neg', 'GATA3\u2212', 'GATA3', 'neg'],
    ['p40_pos', 'p40+', 'p40', 'pos'],
    ['ck7_pos', 'CK7+', 'CK7', 'pos'],
    ['ck20_pos', 'CK20+', 'CK20', 'pos'],
    ['cdx2_pos', 'CDX2+', 'CDX2', 'pos'],
    ['pax8_pos', 'PAX8+', 'PAX8', 'pos'],
    ['syn_pos', 'Synaptophysin+', 'Synaptophysin', 'pos'],
    ['insm1_pos', 'INSM1+', 'INSM1', 'pos'],
    ['nkx31_pos', 'NKX3.1+', 'NKX3.1', 'pos'],
    ['psa_pos', 'PSA+', 'PSA', 'pos'],
    ['sv40_pos', 'SV40+', 'SV40', 'pos'],
  ];

  const recIhc = [];
  const addIhc = (s) => {
    if (QMH_CYTO_DISPLAY_STAINS.has(s) && !st(s) && !recIhc.includes(s)) recIhc.push(s);
  };

  if (cat === 'Other malignancy') {
    const om = str(v.otherMalignancy || 'Squamous cell carcinoma');
    if (om === 'Squamous cell carcinoma') {
      for (const s of ['p40', 'CK5/6', 'GATA3']) addIhc(s);
    } else if (om === 'Small cell neuroendocrine carcinoma') {
      for (const s of ['Synaptophysin', 'Chromogranin A', 'CD56', 'Ki-67', 'GATA3']) addIhc(s);
    } else if (om === 'Lymphoma') {
      for (const s of ['CD20', 'CD3', 'CD45', 'Ki-67']) addIhc(s);
    } else {
      for (const s of ['GATA3', 'CK7', 'CK20', 'CDX2', 'PAX8', 'NKX3.1', 'PSA']) {
        if (recIhc.length >= 6) break;
        addIhc(s);
      }
    }
  } else if (hasDecoyCells && cb > 0 && !st('SV40')) {
    addIhc('SV40');
  } else if ((cat === 'High grade urothelial carcinoma' || cat === 'Suspicious for high grade urothelial carcinoma') && cb > 0 && Object.keys(ihcMap).length === 0) {
    for (const s of ['GATA3', 'p40', 'CK7', 'CK20']) addIhc(s);
  }

  const parisEntry = PARIS[cat] || { abbr: 'NHGUC', name: cat };
  const gate4Settled = Boolean(PARIS[cat]) && !adequacyCategoryMismatch && !(cat === 'Other malignancy' && !str(v.otherMalignancy));

  const step4 = {
    id: 'urine_other_malignancy_cellblock',
    title: '4. Paris 2.0 Tier, Non-Urothelial Malignancy & Cell-Block IHC Gate',
    state: gate4Settled ? 'settled' : 'next',
    summary: cat === 'Other malignancy'
      ? `Paris 2.0 Other malignancy: ${v.otherMalignancy || 'Squamous cell carcinoma'}${Object.keys(ihcMap).length ? ` · Cell-block IHC (${Object.keys(ihcMap).length} markers)` : ''}.`
      : `Paris System 2.0: ${parisEntry.abbr} (${parisEntry.name})${v.lgun ? ' + LGUN papillary-core note' : ''}.`,
    rule: 'GATA3 + p40/p63 + CK7/CK20 co-expression supports urothelial lineage on cell block; NKX3.1/PSA (prostatic), PAX8 (renal/Mullerian), CDX2/SATB2 (colorectal) and Synaptophysin/INSM1 (small cell NEC) separate secondary/divergent tumours.',
    quickField: 'category',
    alwaysShowQuickField: true,
    jumpField: 'category',
    quickPills: urineIhcMarkers.map(([id, label, stain, desired]) => makeQuickPill({
      id: `ur_ihc_${id}`,
      label,
      active: desired === 'pos' ? isPos(stain) : isNeg(stain),
      values: v,
      buildPatch: (cur) => toggleCytoAncillaryIhcPatch(cur, stain, desired, {
        cellNoun: ['High grade urothelial carcinoma', 'Other malignancy'].includes(cur.category) ? 'tumour cells' : 'atypical cells',
      }),
    })),
  };

  const funnelSteps = [step1, step2, step3, step4];
  const firstUnsettled = funnelSteps.find((s) => s.state !== 'settled');
  const nextTest = firstUnsettled
    ? (recIhc.length
      ? `${firstUnsettled.title.replace(/^\d+\.\s*/, '')} (${recIhc.slice(0, 4).join(', ')})`
      : firstUnsettled.title.replace(/^\d+\.\s*/, ''))
    : (recIhc.length ? `Optional cell-block IHC: ${recIhc.slice(0, 4).join(', ')}` : '');

  let headline = `PARIS 2.0: ${parisEntry.abbr} (${parisEntry.name.toUpperCase()})`;
  if (cat === 'Negative for high grade urothelial carcinoma' && v.lgun) {
    headline = 'PARIS 2.0: NHGUC \u00b7 LGUN CANNOT BE EXCLUDED';
  } else if (cat === 'Other malignancy') {
    headline = `PARIS 2.0 OTHER: ${(v.otherMalignancy || 'MALIGNANCY').toUpperCase()}`;
  }

  const activeMatrixGroup = urineMatrixGroupForValues(v);
  const discriminatorCards = buildUrineMatrixCards(activeMatrixGroup, v);
  const canSyncParisCategory = !parisCategoryAligned && cat !== 'Other malignancy';

  return {
    specimenType: specType,
    volumeMl: volMl,
    category: cat,
    parisAbbr: parisEntry.abbr,
    parisCriteriaCount,
    hasHighNc,
    hasHyperchromasia,
    hasIrregularMembranes,
    hasCoarseChromatin,
    hasNecrosis,
    qualifiesHighGrade,
    derivedParisCategory,
    unsatisfactoryWithAtypiaTrap,
    lowVolumeVoidedSuboptimal,
    lgunWithoutCoresTrap,
    decoyMimicOnly,
    decoyOvercalledTrap,
    ihcMap,
    cup,
    canSyncParisCategory,
    headline,
    funnelSteps,
    activeMatrixGroup,
    discriminatorCards,
    recommendedSpecial: [],
    recommendedIhc: recIhc,
    recommendedMol: [],
    extraReasons: [],
    nextTest,
    derivationBasis: `${specType}${volMl !== null ? ` (${volMl} ml)` : ''} \u00b7 ${parisCriteriaCount}/4 Paris nuclear criteria`,
  };
}

export function buildUrineAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveUrineCytology(v);

  const contextPills = [`Paris: ${d.parisAbbr}`, `${d.parisCriteriaCount}/4 HG criteria`];
  if (d.volumeMl !== null) contextPills.push(`${d.volumeMl} ml`);

  const requestedGroup = drawerState?.matrixGroup || drawerState?.matrixFamily || '';
  const activeMatrixGroup = URINE_MATRIX_GROUPS.some((g) => g.id === requestedGroup)
    ? requestedGroup
    : d.activeMatrixGroup;
  const matrixCards = activeMatrixGroup === d.activeMatrixGroup
    ? d.discriminatorCards
    : buildUrineMatrixCards(activeMatrixGroup, v);

  const stripPills = [
    { text: `Paris ${d.parisAbbr}`, cls: 'cns-grade-pill' },
    { text: `${d.parisCriteriaCount}/4 criteria`, cls: 'cns-grade-pill' },
  ];

  return {
    rawDerivation: d,
    badge: 'Paris System 2.0 Urine',
    title: URINE_MATRIX_GROUPS.find((g) => g.id === activeMatrixGroup)?.title || 'The Paris System 2.0 urinary cytology funnel',
    contextPills,
    stripAriaLabel: 'The Paris System 2.0 urinary cytology algorithmic summary',
    stripTitle: d.headline,
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: URINE_MATRIX_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      shortLabel: g.shortLabel,
      title: g.title,
      matched: d.activeMatrixGroup === g.id,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'Derived Paris System 2.0 Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: d.canSyncParisCategory,
      overrideBadge: 'Paris score mismatch',
      clearLabel: `Apply ${PARIS[d.derivedParisCategory]?.abbr || 'derived tier'}`,
      clearTitle: `Sync category to "${d.derivedParisCategory}"`,
      clearPatch: d.canSyncParisCategory
        ? {
          adequacy: d.derivedParisCategory === 'Non-diagnostic / unsatisfactory' ? 'Unsatisfactory' : 'Satisfactory',
          category: d.derivedParisCategory,
          ...(d.derivedParisCategory !== 'Negative for high grade urothelial carcinoma' ? { lgun: false } : {}),
        }
        : null,
      modeToggle: null,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: d.recommendedIhc.length
          ? `Put part on Hold and queue urine cell-block stains (${d.recommendedIhc.join(', ')})`
          : 'All recommended urine cytology stains are already recorded',
        recommendedSpecial: [],
        recommendedIhc: d.recommendedIhc,
        recommendedMol: [],
        extraReasons: [],
        patchOnHold: {},
      },
    },
  };
}

export function renderUrineAlgoDrawer(container, ctx = {}) {
  const v = ctx.part?.values || {};
  const view = ctx.view || buildUrineAlgoView(v, ctx.drawerState || {});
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
// ADAPTER 3 — `effusion_cytology` (TIS Serous Fluid, IMIG 2024 & CUP Engine)
// ============================================================================

const EFFUSION_FEATURES_ORDER = Object.freeze([
  'Reactive mesothelial cells',
  'Lymphocyte-predominant',
  'Neutrophils',
  'Macrophages',
  'Eosinophils',
  'Blood',
  'Three-dimensional clusters',
  'Papillary clusters',
  'Foreign cell population',
  'Signet-ring cells',
  'Vacuolated cytoplasm',
  'Mucin',
  'Prominent nucleoli',
  'Psammoma bodies',
  'Necrosis',
  'Mitoses',
]);

const EFFUSION_CELL_BLOCK_IHC_ORDER = Object.freeze([
  'Claudin-4 positive',
  'Ber-EP4 / MOC-31 positive',
  'Calretinin / WT1 positive',
  'BAP1 loss',
  'MTAP loss',
  'TTF-1 positive',
  'PAX8 positive',
  'GATA3 positive',
  'CDX2 positive',
  'ER positive',
]);

export function toggleEffusionCellBlockIhcPatch(values = {}, option) {
  if (!EFFUSION_CELL_BLOCK_IHC_ORDER.includes(option)) return {};
  return {
    cellBlockIhc: toggleInOrderedList(values.cellBlockIhc, option, EFFUSION_CELL_BLOCK_IHC_ORDER),
  };
}

function extractEffusionIhcMap(values = {}) {
  const v = values || {};
  const map = extractCytoAncillaryIhcMap(v.ancillary);
  const chips = arr(v.cellBlockIhc);
  if (chips.includes('Claudin-4 positive')) map['Claudin-4'] = 'pos';
  if (chips.includes('Ber-EP4 / MOC-31 positive')) {
    map['Ber-EP4'] = 'pos';
    map.MOC31 = 'pos';
  }
  if (chips.includes('Calretinin / WT1 positive')) {
    map.Calretinin = 'pos';
    map.WT1 = 'pos';
  }
  if (chips.includes('BAP1 loss')) map.BAP1 = 'lost';
  if (chips.includes('MTAP loss')) map.MTAP = 'lost';
  if (chips.includes('TTF-1 positive')) map['TTF-1'] = 'pos';
  if (chips.includes('PAX8 positive')) map.PAX8 = 'pos';
  if (chips.includes('GATA3 positive')) map.GATA3 = 'pos';
  if (chips.includes('CDX2 positive')) map.CDX2 = 'pos';
  if (chips.includes('ER positive')) map.ER = 'pos';
  return map;
}

function deriveEffusionCupSync(ihcMap, cup, values = {}) {
  const chips = arr(values.cellBlockIhc);
  const feats = arr(values.features);
  const st = (m) => ihcMap[canonCytoMarker(m)] || null;
  const isPos = (...ms) => ms.some((m) => ['pos', 'focal', 'weak'].includes(st(m)));
  const isLost = (...ms) => ms.some((m) => st(m) === 'lost');

  if (Object.keys(ihcMap).length === 0) return null;

  // 1. IMIG 2024 Malignant mesothelioma: BAP1 and/or MTAP loss without Claudin-4 positivity
  if ((isLost('BAP1', 'MTAP') || cup.topSite === 'Mesothelioma') && !isPos('Claudin-4')) {
    if (isLost('BAP1', 'MTAP')) {
      return {
        label: 'Malignant mesothelioma (IMIG BAP1/MTAP loss confirmed)',
        patch: {
          category: 'Malignant',
          malignantType: 'Mesothelioma',
          favourPrimary: 'Not stated',
          malignantMorphology: 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)',
        },
      };
    }
    return {
      label: 'Suspicious for mesothelioma (mesothelial lineage; await BAP1/MTAP loss or biopsy)',
      patch: {
        category: 'Suspicious for malignancy',
        malignantType: 'Mesothelioma',
        malignantMorphology: 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)',
      },
    };
  }

  // 2. Lymphoma / Neuroendocrine / Melanoma in serous fluid
  if (isPos('CD20', 'CD3', 'CD19', 'PAX5', 'HHV8') && !isPos('Claudin-4', 'Ber-EP4', 'CK7', 'CK20')) {
    return {
      label: 'Lymphoma involving serous fluid',
      patch: {
        category: 'Malignant',
        malignantType: 'Lymphoma',
        favourPrimary: 'Not stated',
        malignantMorphology: 'Lymphoma (monomorphic discohesive lymphoid cells)',
      },
    };
  }
  if (isPos('INSM1', 'Synaptophysin', 'Chromogranin A') || cup.topSite === 'Neuroendocrine (NET / NEC)') {
    return {
      label: 'Metastatic small cell neuroendocrine carcinoma',
      patch: {
        category: 'Malignant',
        malignantType: 'Metastatic small cell neuroendocrine carcinoma',
        favourPrimary: isPos('TTF-1') ? 'Consistent with lung primary' : 'Not stated',
        malignantMorphology: 'Small cell carcinoma (nuclear moulding, finely granular chromatin)',
      },
    };
  }
  if (cup.topSite === 'Melanoma') {
    return {
      label: 'Metastatic malignant melanoma',
      patch: {
        category: 'Malignant',
        malignantType: 'Metastatic melanoma',
        favourPrimary: 'Not stated',
        malignantMorphology: 'Melanoma (eccentric nuclei, prominent macronucleoli, melanin pigment)',
      },
    };
  }

  // 3. Organ-specific metastatic adenocarcinomas / carcinomas
  const adenoMorph = 'Adenocarcinoma (three-dimensional clusters / mucin vacuoles)';
  if (isPos('PAX8') && !isPos('TTF-1')) {
    return {
      label: 'Metastatic tubo-ovarian / Mullerian serous carcinoma (PAX8+)',
      patch: {
        category: 'Malignant',
        malignantType: 'Metastatic adenocarcinoma',
        favourPrimary: 'Consistent with ovarian / tubal serous carcinoma',
        malignantMorphology: adenoMorph,
      },
    };
  }

  switch (cup.topSite) {
    case 'Lung (adenocarcinoma)':
      return {
        label: 'Metastatic adenocarcinoma, consistent with lung primary',
        patch: {
          category: 'Malignant',
          malignantType: 'Metastatic adenocarcinoma',
          favourPrimary: 'Consistent with lung primary',
          malignantMorphology: adenoMorph,
        },
      };
    case 'Breast':
      return {
        label: 'Metastatic adenocarcinoma, consistent with breast primary',
        patch: {
          category: 'Malignant',
          malignantType: 'Metastatic adenocarcinoma',
          favourPrimary: 'Consistent with breast primary',
          malignantMorphology: adenoMorph,
        },
      };
    case 'Tubo-ovarian / M\u00fcllerian':
    case 'Endometrial':
      return {
        label: 'Metastatic serous / Mullerian carcinoma',
        patch: {
          category: 'Malignant',
          malignantType: 'Metastatic adenocarcinoma',
          favourPrimary: 'Consistent with ovarian / tubal serous carcinoma',
          malignantMorphology: adenoMorph,
        },
      };
    case 'Colorectal / Appendiceal':
      return {
        label: 'Metastatic adenocarcinoma, consistent with colorectal primary',
        patch: {
          category: 'Malignant',
          malignantType: 'Metastatic adenocarcinoma',
          favourPrimary: feats.includes('Signet-ring cells') && !isPos('SATB2') && isPos('CK7')
            ? 'Consistent with gastric primary'
            : 'Consistent with colorectal primary',
          malignantMorphology: adenoMorph,
        },
      };
    case 'Pancreatobiliary / Upper GI':
      return {
        label: feats.includes('Signet-ring cells')
          ? 'Metastatic adenocarcinoma, consistent with gastric primary'
          : 'Metastatic adenocarcinoma, consistent with pancreaticobiliary primary',
        patch: {
          category: 'Malignant',
          malignantType: 'Metastatic adenocarcinoma',
          favourPrimary: feats.includes('Signet-ring cells')
            ? 'Consistent with gastric primary'
            : 'Consistent with pancreaticobiliary primary',
          malignantMorphology: adenoMorph,
        },
      };
    case 'Squamous cell':
      return {
        label: 'Metastatic squamous cell carcinoma',
        patch: {
          category: 'Malignant',
          malignantType: 'Metastatic squamous cell carcinoma',
          favourPrimary: 'Not stated',
        },
      };
    default:
      break;
  }

  if (chips.includes('Claudin-4 positive') || chips.includes('Ber-EP4 / MOC-31 positive')) {
    return {
      label: 'Metastatic adenocarcinoma (Claudin-4 / Ber-EP4+; add organ TFs)',
      patch: {
        category: 'Malignant',
        malignantType: 'Metastatic adenocarcinoma',
        favourPrimary: 'Primary site undetermined',
        malignantMorphology: adenoMorph,
      },
    };
  }

  return null;
}

export const EFFUSION_MATRIX_GROUPS = Object.freeze([
  Object.freeze({
    id: 'reactive_benign_washing',
    label: 'Reactive Serous Effusions & Pelvic Washings',
    shortLabel: 'Reactive & Washings',
    title: 'TIS ND/NFM reactive mesothelial windows, lymphocytic exudates & benign peritoneal/pelvic washing traps',
  }),
  Object.freeze({
    id: 'mesothelial_spectrum',
    label: 'Mesothelial Spectrum & IMIG 2024 Mesothelioma',
    shortLabel: 'Mesothelial & IMIG',
    title: 'TIS AUS/SFM atypical mesothelial morulae vs BAP1/MTAP-deficient malignant mesothelioma',
  }),
  Object.freeze({
    id: 'metastatic_adenocarcinoma',
    label: 'Metastatic Adenocarcinoma (Claudin-4+ & CUP)',
    shortLabel: 'Metastatic Adenocarcinoma',
    title: 'Second-population lung, breast cannonball, tubo-ovarian serous (psammoma) & gastric/GI effusions',
  }),
  Object.freeze({
    id: 'neuroendocrine_lymphoma_melanoma',
    label: 'Small Cell NEC, Lymphoma & Melanoma',
    shortLabel: 'NEC, Lymphoma & Melanoma',
    title: 'Nuclear-moulding small cell carcinoma, discohesive effusion lymphoma & metastatic melanoma',
  }),
]);

export function buildEffusionMatrixCards(groupId = 'all', values = {}) {
  const v = values || {};
  const feats = arr(v.features);
  const chips = arr(v.cellBlockIhc);
  const ihcMap = extractEffusionIhcMap(v);
  const has = (f) => feats.includes(f);
  const hasChip = (c) => chips.includes(c);
  const st = (m) => ihcMap[canonCytoMarker(m)] || null;
  const pos = (...ms) => ms.some((m) => ['pos', 'focal', 'weak'].includes(st(m)));
  const lost = (...ms) => ms.some((m) => st(m) === 'lost');
  const cat = str(v.category || 'Negative for malignancy');

  const cards = [
    {
      id: 'eff_nondiagnostic',
      group: 'reactive_benign_washing',
      entity: 'Non-diagnostic acellular / blood-only effusion',
      gradeLabel: 'TIS ND · ROM ~17%',
      isSelected: cat === 'Non-diagnostic',
      atlasTarget: { fieldId: 'category', groupHeading: 'Negative for malignancy — benign and reactive mesothelial cells' },
      choosePatch: {
        adequacy: 'Inadequate',
        inadequacyReason: 'Virtually acellular specimen',
        category: 'Non-diagnostic',
      },
      criteria: [
        { label: 'Virtually acellular / degenerate / blood only', state: v.adequacy === 'Inadequate' ? 1 : 0 },
        { label: 'No foreign malignant clusters', state: has('Foreign cell population') ? -1 : 1 },
      ],
    },
    {
      id: 'eff_reactive_meso',
      group: 'reactive_benign_washing',
      entity: 'Benign reactive mesothelial hyperplasia',
      gradeLabel: 'TIS NFM · ROM ~21%',
      isSelected: cat === 'Negative for malignancy' && !has('Lymphocyte-predominant') && !/washing/i.test(v.specimenType || ''),
      atlasTarget: { fieldId: 'features', groupHeading: 'Reactive mesothelial cells (windows and two-tone cytoplasm)' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Negative for malignancy',
        features: ['Reactive mesothelial cells', 'Macrophages'],
      },
      criteria: [
        { label: 'Intercellular windows & two-tone cytoplasm', state: has('Reactive mesothelial cells') ? 1 : 0 },
        { label: 'Single continuum (no foreign 2nd population)', state: (has('Foreign cell population') || has('Signet-ring cells')) ? -1 : 1 },
        { label: 'BAP1/MTAP intact (no loss)', state: lost('BAP1', 'MTAP') ? -1 : 0 },
      ],
    },
    {
      id: 'eff_lymphocytic_exudate',
      group: 'reactive_benign_washing',
      entity: 'Lymphocyte-predominant benign effusion (tuberculous / viral / chylous)',
      gradeLabel: 'TIS NFM · ROM ~21%',
      isSelected: cat === 'Negative for malignancy' && has('Lymphocyte-predominant'),
      atlasTarget: { fieldId: 'category', groupHeading: 'Negative for malignancy — benign and reactive mesothelial cells' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Negative for malignancy',
        features: ['Reactive mesothelial cells', 'Lymphocyte-predominant'],
      },
      criteria: [
        { label: 'Small mature T-lymphocyte predominance', state: has('Lymphocyte-predominant') ? 1 : 0 },
        { label: 'Not monotonous blastoid lymphoma', state: v.malignantMorphology === 'Lymphoma (monomorphic discohesive lymphoid cells)' ? -1 : 1 },
      ],
    },
    {
      id: 'eff_benign_pelvic_washing',
      group: 'reactive_benign_washing',
      entity: 'Benign peritoneal / pelvic washing (monolayer mesothelium & endosalpingiosis)',
      gradeLabel: 'TIS NFM · Washing trap',
      isSelected: cat === 'Negative for malignancy' && /washing/i.test(v.specimenType || ''),
      atlasTarget: { fieldId: 'category', groupHeading: 'Negative for malignancy — benign and reactive mesothelial cells' },
      choosePatch: {
        specimenType: 'Pelvic washing',
        adequacy: 'Adequate',
        category: 'Negative for malignancy',
        features: ['Reactive mesothelial cells'],
      },
      criteria: [
        { label: 'Peritoneal / pelvic washing modality', state: /washing/i.test(v.specimenType || '') ? 1 : 0 },
        { label: 'Flat paved sheets / ciliated Mullerian tubules', state: has('Reactive mesothelial cells') ? 1 : 0 },
        { label: 'No high-grade pleomorphism / signet rings', state: has('Signet-ring cells') ? -1 : 1 },
      ],
    },
    {
      id: 'eff_aus_mesothelial',
      group: 'mesothelial_spectrum',
      entity: 'Atypical mesothelial proliferation of undetermined significance',
      gradeLabel: 'TIS AUS · ROM ~66%',
      isSelected: cat === 'Atypia of undetermined significance',
      atlasTarget: { fieldId: 'category', groupHeading: 'Malignant — mesothelioma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Atypia of undetermined significance',
        malignantMorphology: 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)',
        features: ['Reactive mesothelial cells', 'Three-dimensional clusters', 'Prominent nucleoli'],
      },
      criteria: [
        { label: 'Quantitative/qualitative atypia short of SFM', state: cat === 'Atypia of undetermined significance' ? 1 : 0 },
        { label: 'BAP1/MTAP loss not demonstrated', state: lost('BAP1', 'MTAP') ? -1 : 1 },
      ],
    },
    {
      id: 'eff_sfm_mesothelioma',
      group: 'mesothelial_spectrum',
      entity: 'Suspicious for malignant mesothelioma (giant morulae; BAP1/MTAP pending/retained)',
      gradeLabel: 'TIS SFM · ROM ~82%',
      isSelected: cat === 'Suspicious for malignancy' && v.malignantType === 'Mesothelioma',
      atlasTarget: { fieldId: 'malignantType', groupHeading: 'Mesothelioma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Suspicious for malignancy',
        malignantType: 'Mesothelioma',
        malignantMorphology: 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)',
        features: ['Reactive mesothelial cells', 'Three-dimensional clusters', 'Prominent nucleoli'],
        cellBlockIhc: ['Calretinin / WT1 positive'],
      },
      criteria: [
        { label: 'Large scalloped morulae with mesothelial windows', state: v.malignantMorphology === 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)' ? 1 : 0 },
        { label: 'Calretinin / WT1 positive', state: (hasChip('Calretinin / WT1 positive') || pos('Calretinin', 'WT1')) ? 1 : 0 },
        { label: 'Claudin-4 negative', state: (hasChip('Claudin-4 positive') || pos('Claudin-4')) ? -1 : 1 },
      ],
    },
    {
      id: 'eff_mal_mesothelioma',
      group: 'mesothelial_spectrum',
      entity: 'Malignant mesothelioma (IMIG 2024 BAP1 and/or MTAP loss on cell block)',
      gradeLabel: 'TIS MAL · ROM ~99%',
      isSelected: cat === 'Malignant' && v.malignantType === 'Mesothelioma',
      atlasTarget: { fieldId: 'malignantType', groupHeading: 'Mesothelioma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Mesothelioma',
        favourPrimary: 'Not stated',
        malignantMorphology: 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)',
        features: ['Reactive mesothelial cells', 'Three-dimensional clusters', 'Prominent nucleoli'],
        cellBlockIhc: ['Calretinin / WT1 positive', 'BAP1 loss'],
      },
      criteria: [
        { label: 'Scalloped berry-like mesothelial morulae', state: v.malignantMorphology === 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)' ? 1 : 0 },
        { label: 'Homozygous BAP1 loss and/or MTAP loss', state: lost('BAP1', 'MTAP') ? 1 : 0 },
        { label: 'Claudin-4 / Ber-EP4 negative', state: (hasChip('Claudin-4 positive') || hasChip('Ber-EP4 / MOC-31 positive') || pos('Claudin-4', 'Ber-EP4')) ? -1 : 1 },
      ],
    },
    {
      id: 'eff_adeno_lung',
      group: 'metastatic_adenocarcinoma',
      entity: 'Metastatic pulmonary adenocarcinoma',
      gradeLabel: 'TIS MAL · ROM ~99% (Claudin-4+/TTF-1+)',
      isSelected: cat === 'Malignant' && v.malignantType === 'Metastatic adenocarcinoma' && v.favourPrimary === 'Consistent with lung primary',
      atlasTarget: { fieldId: 'malignantType', groupHeading: 'Metastatic adenocarcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Metastatic adenocarcinoma',
        favourPrimary: 'Consistent with lung primary',
        malignantMorphology: 'Adenocarcinoma (three-dimensional clusters / mucin vacuoles)',
        features: ['Reactive mesothelial cells', 'Foreign cell population', 'Three-dimensional clusters', 'Vacuolated cytoplasm', 'Prominent nucleoli'],
        cellBlockIhc: ['Claudin-4 positive', 'TTF-1 positive'],
      },
      criteria: [
        { label: 'Foreign 2nd population with mucin vacuoles', state: has('Foreign cell population') ? 1 : 0 },
        { label: 'Claudin-4 / Ber-EP4 positive', state: (hasChip('Claudin-4 positive') || hasChip('Ber-EP4 / MOC-31 positive') || pos('Claudin-4', 'Ber-EP4')) ? 1 : 0 },
        { label: 'TTF-1 positive (PAX8\u2212)', state: (hasChip('TTF-1 positive') || pos('TTF-1')) ? 1 : (pos('PAX8', 'GATA3', 'CDX2') ? -1 : 0) },
      ],
    },
    {
      id: 'eff_adeno_breast',
      group: 'metastatic_adenocarcinoma',
      entity: 'Metastatic breast carcinoma (cannonball proliferation spheres)',
      gradeLabel: 'TIS MAL · ROM ~99% (GATA3+/ER+)',
      isSelected: cat === 'Malignant' && v.malignantType === 'Metastatic adenocarcinoma' && v.favourPrimary === 'Consistent with breast primary',
      atlasTarget: { fieldId: 'category', groupHeading: 'Malignant — metastatic adenocarcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Metastatic adenocarcinoma',
        favourPrimary: 'Consistent with breast primary',
        malignantMorphology: 'Adenocarcinoma (three-dimensional clusters / mucin vacuoles)',
        features: ['Reactive mesothelial cells', 'Foreign cell population', 'Three-dimensional clusters'],
        cellBlockIhc: ['Claudin-4 positive', 'GATA3 positive', 'ER positive'],
      },
      criteria: [
        { label: 'Smooth community-border cannonball spheres / chains', state: has('Three-dimensional clusters') ? 1 : 0 },
        { label: 'GATA3+ / ER+ / Claudin-4+', state: (hasChip('GATA3 positive') || pos('GATA3')) ? 1 : (pos('TTF-1', 'CDX2') ? -1 : 0) },
      ],
    },
    {
      id: 'eff_adeno_hgsc',
      group: 'metastatic_adenocarcinoma',
      entity: 'Metastatic tubo-ovarian high-grade serous carcinoma',
      gradeLabel: 'TIS MAL · ROM ~99% (PAX8+/WT1+/ER+)',
      isSelected: cat === 'Malignant' && v.malignantType === 'Metastatic adenocarcinoma' && v.favourPrimary === 'Consistent with ovarian / tubal serous carcinoma',
      atlasTarget: { fieldId: 'features', groupHeading: 'Mesothelial morulae vs psammoma bodies' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Metastatic adenocarcinoma',
        favourPrimary: 'Consistent with ovarian / tubal serous carcinoma',
        malignantMorphology: 'Adenocarcinoma (three-dimensional clusters / mucin vacuoles)',
        features: ['Reactive mesothelial cells', 'Foreign cell population', 'Papillary clusters', 'Psammoma bodies', 'Prominent nucleoli'],
        cellBlockIhc: ['Claudin-4 positive', 'PAX8 positive', 'ER positive'],
      },
      criteria: [
        { label: 'Papillary clusters & psammoma bodies', state: (has('Papillary clusters') || has('Psammoma bodies')) ? 1 : 0 },
        { label: 'PAX8+ & Claudin-4/Ber-EP4+ (note WT1+ shared with mesothelium!)', state: (hasChip('PAX8 positive') || pos('PAX8')) ? 1 : 0 },
      ],
    },
    {
      id: 'eff_adeno_gi',
      group: 'metastatic_adenocarcinoma',
      entity: 'Metastatic gastric / pancreatobiliary / colorectal adenocarcinoma',
      gradeLabel: 'TIS MAL · ROM ~99% (CDX2+ / signet-ring)',
      isSelected: cat === 'Malignant' && v.malignantType === 'Metastatic adenocarcinoma' && ['Consistent with gastric primary', 'Consistent with colorectal primary', 'Consistent with pancreaticobiliary primary'].includes(v.favourPrimary),
      atlasTarget: { fieldId: 'features', groupHeading: 'Foreign cell population, three-dimensional clusters and mucin vacuoles' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Metastatic adenocarcinoma',
        favourPrimary: 'Consistent with gastric primary',
        malignantMorphology: 'Adenocarcinoma (three-dimensional clusters / mucin vacuoles)',
        features: ['Reactive mesothelial cells', 'Foreign cell population', 'Signet-ring cells', 'Vacuolated cytoplasm', 'Mucin'],
        cellBlockIhc: ['Claudin-4 positive', 'CDX2 positive'],
      },
      criteria: [
        { label: 'Signet-ring cells / intracytoplasmic mucin vacuoles', state: (has('Signet-ring cells') || has('Mucin')) ? 1 : 0 },
        { label: 'CDX2+ / Claudin-4+ / Claudin 18+', state: (hasChip('CDX2 positive') || pos('CDX2', 'Claudin 18')) ? 1 : 0 },
      ],
    },
    {
      id: 'eff_small_cell',
      group: 'neuroendocrine_lymphoma_melanoma',
      entity: 'Metastatic small cell neuroendocrine carcinoma',
      gradeLabel: 'TIS MAL · ROM ~99% (Moulding, Syn+/INSM1+)',
      isSelected: (cat === 'Malignant' || cat === 'Suspicious for malignancy') && v.malignantType === 'Metastatic small cell neuroendocrine carcinoma',
      atlasTarget: { fieldId: 'malignantType', groupHeading: 'Metastatic small cell neuroendocrine carcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Metastatic small cell neuroendocrine carcinoma',
        favourPrimary: 'Consistent with lung primary',
        malignantMorphology: 'Small cell carcinoma (nuclear moulding, finely granular chromatin)',
        features: ['Foreign cell population', 'Necrosis', 'Mitoses'],
        cellBlockIhc: ['TTF-1 positive'],
      },
      criteria: [
        { label: 'Indian-file chains & dramatic nuclear moulding', state: v.malignantMorphology === 'Small cell carcinoma (nuclear moulding, finely granular chromatin)' ? 1 : 0 },
        { label: 'Synaptophysin+ / Chromogranin A+ / INSM1+', state: pos('Synaptophysin', 'Chromogranin A', 'INSM1') ? 1 : 0 },
      ],
    },
    {
      id: 'eff_lymphoma',
      group: 'neuroendocrine_lymphoma_melanoma',
      entity: 'Lymphomatous effusion (DLBCL / Burkitt / T-ALL / PEL)',
      gradeLabel: 'TIS MAL · ROM ~99% (Discohesive blasts)',
      isSelected: (cat === 'Malignant' || cat === 'Suspicious for malignancy') && v.malignantType === 'Lymphoma',
      atlasTarget: { fieldId: 'malignantType', groupHeading: 'Lymphoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Lymphoma',
        favourPrimary: 'Not stated',
        malignantMorphology: 'Lymphoma (monomorphic discohesive lymphoid cells)',
        features: ['Mitoses'],
        cellBlockIhc: [],
      },
      criteria: [
        { label: '100% discohesive monotonous lymphoid blasts + LGBs', state: v.malignantMorphology === 'Lymphoma (monomorphic discohesive lymphoid cells)' ? 1 : (has('Three-dimensional clusters') ? -1 : 0) },
        { label: 'CD20+ / CD3+ / HHV8+ (Claudin-4\u2212)', state: pos('CD20', 'CD3', 'HHV8') ? 1 : (hasChip('Claudin-4 positive') ? -1 : 0) },
      ],
    },
    {
      id: 'eff_melanoma',
      group: 'neuroendocrine_lymphoma_melanoma',
      entity: 'Metastatic malignant melanoma',
      gradeLabel: 'TIS MAL · ROM ~99% (SOX10+/Melan-A+)',
      isSelected: (cat === 'Malignant' || cat === 'Suspicious for malignancy') && v.malignantType === 'Metastatic melanoma',
      atlasTarget: { fieldId: 'category', groupHeading: 'Malignant — lymphoma and small cell carcinoma in serous fluid' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Metastatic melanoma',
        favourPrimary: 'Not stated',
        malignantMorphology: 'Melanoma (eccentric nuclei, prominent macronucleoli, melanin pigment)',
        features: ['Foreign cell population', 'Prominent nucleoli'],
        cellBlockIhc: [],
      },
      criteria: [
        { label: 'Dispersed eccentric binucleated cells + melanin', state: v.malignantMorphology === 'Melanoma (eccentric nuclei, prominent macronucleoli, melanin pigment)' ? 1 : 0 },
        { label: 'SOX10+ / Melan-A+ / HMB45+ (Claudin-4\u2212)', state: pos('SOX10', 'Melan-A', 'HMB45') ? 1 : (hasChip('Claudin-4 positive') ? -1 : 0) },
      ],
    },
  ];

  if (!groupId || groupId === 'all') return cards;
  return cards.filter((c) => c.group === groupId);
}

function effusionMatrixGroupForValues(v = {}) {
  const cat = str(v.category || 'Negative for malignancy');
  if (cat === 'Non-diagnostic' || cat === 'Negative for malignancy') return 'reactive_benign_washing';
  if (cat === 'Atypia of undetermined significance'
    || v.malignantType === 'Mesothelioma'
    || v.malignantMorphology === 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)') {
    return 'mesothelial_spectrum';
  }
  if (['Metastatic small cell neuroendocrine carcinoma', 'Lymphoma', 'Metastatic melanoma'].includes(v.malignantType)
    || ['Small cell carcinoma (nuclear moulding, finely granular chromatin)', 'Lymphoma (monomorphic discohesive lymphoid cells)', 'Melanoma (eccentric nuclei, prominent macronucleoli, melanin pigment)'].includes(v.malignantMorphology)) {
    return 'neuroendocrine_lymphoma_melanoma';
  }
  return 'metastatic_adenocarcinoma';
}

export function deriveEffusionCytology(values = {}) {
  const v = values || {};
  const specType = str(v.specimenType || 'Pleural fluid');
  const adeq = str(v.adequacy || 'Adequate');
  const cat = str(v.category || 'Negative for malignancy');
  const feats = arr(v.features);
  const chips = arr(v.cellBlockIhc);
  const has = (f) => feats.includes(f);
  const hasChip = (c) => chips.includes(c);
  const volMl = num(v.volume);
  const cb = num(v.cellBlock) || 0;
  const isWashing = /washing/i.test(specType);

  const hasMalignantOrAtypicalCells = ['Atypia of undetermined significance', 'Suspicious for malignancy', 'Malignant'].includes(cat)
    || has('Foreign cell population')
    || has('Signet-ring cells');

  // Gate 1: Serous Cavity, Optimal Volume (>=50 ml) & TIS Adequacy Gate
  const inadequateWithMalignancyTrap = adeq === 'Inadequate' && hasMalignantOrAtypicalCells;
  const adequacyCategoryMismatch = (adeq === 'Inadequate' && cat !== 'Non-diagnostic')
    || (cat === 'Non-diagnostic' && adeq !== 'Inadequate');
  const lowVolumeBenignEffusion = !isWashing && volMl !== null && volMl < 50 && cat === 'Negative for malignancy';

  const gate1Settled = volMl !== null && !inadequateWithMalignancyTrap && !adequacyCategoryMismatch;
  let gate1Summary = `${specType} · ${volMl !== null ? `${volMl} ml` : 'volume unstated'} · ${cb} cell block(s) · Adequacy: ${adeq}.`;
  if (inadequateWithMalignancyTrap) {
    gate1Summary = 'TIS Adequacy Override: any atypical, suspicious, or malignant cells automatically make a serous fluid specimen Adequate regardless of low volume!';
  } else if (lowVolumeBenignEffusion) {
    gate1Summary = `${specType} (${volMl} ml, <50 ml TIS optimal benchmark): negative sensitivity is mildly reduced below 50\u201375 ml — consider low-cellularity qualifier if hypocellular.`;
  }

  const step1 = {
    id: 'tis_volume_adequacy',
    title: '1. Serous Cavity, Volume (\u226550 ml) & TIS Adequacy Gate',
    state: gate1Settled ? 'settled' : 'next',
    summary: gate1Summary,
    rule: 'TIS recommends >=50-75 ml of fresh/heparinised serous effusion for optimal sensitivity and cell-block yield (no volume minimum for surgical washings); any malignant cells = Adequate.',
    quickField: 'adequacy',
    jumpField: 'specimenType',
    atlasTarget: { fieldId: 'category', groupHeading: 'Negative for malignancy — benign and reactive mesothelial cells' },
    quickPills: [
      makeQuickPill({
        id: 'eff_adeq_ok',
        label: 'Adequate',
        active: adeq === 'Adequate',
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Adequate',
          category: cur.category === 'Non-diagnostic' ? 'Negative for malignancy' : cur.category,
        }),
      }),
      makeQuickPill({
        id: 'eff_adeq_limited',
        label: 'Adequate, limited by low cellularity',
        active: adeq === 'Adequate, limited by low cellularity',
        values: v,
        buildPatch: () => ({ adequacy: 'Adequate, limited by low cellularity' }),
      }),
      makeQuickPill({
        id: 'eff_ensure_cb',
        label: 'Cell block (1)',
        active: cb >= 1,
        values: v,
        buildPatch: () => ({ cellBlock: cb >= 1 ? 0 : 1 }),
      }),
    ],
  };

  // Gate 2: Second Population vs Mesothelial Morulae & Pelvic-Washing Trap Gate
  const ihcMap = extractEffusionIhcMap(v);
  const cup = deriveCupCoordinate(ihcMap);
  const st = (m) => ihcMap[canonCytoMarker(m)] || null;
  const isLost = (...ms) => ms.some((m) => st(m) === 'lost');

  const foreignOnNegativeConflict = cat === 'Negative for malignancy'
    && (has('Foreign cell population') || has('Signet-ring cells'));
  const mesoMorphSelected = v.malignantMorphology === 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)';
  const mesoDefinitiveWithoutLoss = cat === 'Malignant'
    && v.malignantType === 'Mesothelioma'
    && !isLost('BAP1', 'MTAP');
  const washingEndosalpingiosisAlert = isWashing && (has('Papillary clusters') || has('Psammoma bodies'));

  const gate2Settled = !foreignOnNegativeConflict && !mesoDefinitiveWithoutLoss;
  let gate2Summary = 'Single mesothelial continuum with slit-like intercellular windows and two-tone cytoplasm supports reactive mesothelium (NFM).';
  if (foreignOnNegativeConflict) {
    gate2Summary = 'Morphology/category conflict: a foreign second population or signet-ring cells are ticked while category is Negative for malignancy!';
  } else if (mesoDefinitiveWithoutLoss) {
    gate2Summary = 'IMIG 2024 Mesothelioma Rule: definitive Malignant Mesothelioma on effusion cytology requires ancillary confirmation (BAP1 loss, MTAP loss, or CDKN2A FISH) + clinical/radiological correlation — otherwise classify as SFM or AUS!';
  } else if (washingEndosalpingiosisAlert) {
    gate2Summary = `${specType} with papillary clusters / psammoma bodies: exclude benign Mullerian endosalpingiosis (cilia, bland nuclei, wild-type p53) and mesothelial sheets before calling serous carcinoma.`;
  } else if (has('Foreign cell population') || v.malignantType === 'Metastatic adenocarcinoma') {
    gate2Summary = 'Distinct second foreign population of smooth community-border 3D clusters / mucin-vacuolated cells — confirm carcinoma vs mesothelium in Gate 3.';
  } else if (mesoMorphSelected || v.malignantType === 'Mesothelioma') {
    gate2Summary = 'Scalloped berry-like mesothelial morulae (>12 cells) with retained windows — confirm BAP1/MTAP loss and exclude Claudin-4+ adenocarcinoma.';
  }

  const step2 = {
    id: 'tis_second_pop_meso_washing',
    title: '2. Foreign 2nd Population vs Mesothelial Morulae & Washing Traps Gate',
    state: gate2Settled ? 'settled' : 'next',
    summary: gate2Summary,
    rule: 'Adenocarcinoma forms a discrete second population with smooth outer community borders; mesothelioma forms scalloped morulae continuous with background mesothelial cells; pelvic washings commonly shed benign Mullerian endosalpingiosis & psammoma bodies.',
    jumpField: 'features',
    atlasTarget: mesoMorphSelected
      ? { fieldId: 'category', groupHeading: 'Malignant — mesothelioma' }
      : (has('Foreign cell population')
        ? { fieldId: 'features', groupHeading: 'Foreign cell population, three-dimensional clusters and mucin vacuoles' }
        : { fieldId: 'features', groupHeading: 'Reactive mesothelial cells (windows and two-tone cytoplasm)' }),
    quickPills: [
      makeQuickPill({
        id: 'eff_morph_reactive',
        label: 'Reactive mesothelial continuum (NFM)',
        active: cat === 'Negative for malignancy' && has('Reactive mesothelial cells') && !has('Foreign cell population'),
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Adequate',
          category: 'Negative for malignancy',
          features: ensureInOrderedList(cur.features, ['Reactive mesothelial cells'], ['Foreign cell population', 'Signet-ring cells'], EFFUSION_FEATURES_ORDER),
        }),
      }),
      makeQuickPill({
        id: 'eff_morph_adeno',
        label: 'Foreign 3D clusters (Adenocarcinoma)',
        active: has('Foreign cell population') && v.malignantMorphology === 'Adenocarcinoma (three-dimensional clusters / mucin vacuoles)',
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Adequate',
          category: ['Suspicious for malignancy', 'Malignant'].includes(cur.category) ? cur.category : 'Malignant',
          malignantType: 'Metastatic adenocarcinoma',
          malignantMorphology: 'Adenocarcinoma (three-dimensional clusters / mucin vacuoles)',
          features: ensureInOrderedList(cur.features, ['Reactive mesothelial cells', 'Foreign cell population', 'Three-dimensional clusters'], [], EFFUSION_FEATURES_ORDER),
        }),
      }),
      makeQuickPill({
        id: 'eff_morph_meso_sfm',
        label: 'Scalloped morulae (SFM Mesothelioma)',
        active: cat === 'Suspicious for malignancy' && v.malignantType === 'Mesothelioma',
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Adequate',
          category: 'Suspicious for malignancy',
          malignantType: 'Mesothelioma',
          malignantMorphology: 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)',
          features: ensureInOrderedList(cur.features, ['Reactive mesothelial cells', 'Three-dimensional clusters', 'Prominent nucleoli'], ['Foreign cell population'], EFFUSION_FEATURES_ORDER),
        }),
      }),
      makeQuickPill({
        id: 'eff_morph_sclc',
        label: 'Small cell moulding',
        active: v.malignantMorphology === 'Small cell carcinoma (nuclear moulding, finely granular chromatin)',
        values: v,
        buildPatch: () => ({
          adequacy: 'Adequate',
          category: 'Malignant',
          malignantType: 'Metastatic small cell neuroendocrine carcinoma',
          malignantMorphology: 'Small cell carcinoma (nuclear moulding, finely granular chromatin)',
        }),
      }),
      makeQuickPill({
        id: 'eff_morph_lymphoma',
        label: 'Discohesive lymphoid blasts',
        active: v.malignantMorphology === 'Lymphoma (monomorphic discohesive lymphoid cells)',
        values: v,
        buildPatch: () => ({
          adequacy: 'Adequate',
          category: 'Malignant',
          malignantType: 'Lymphoma',
          malignantMorphology: 'Lymphoma (monomorphic discohesive lymphoid cells)',
        }),
      }),
    ],
  };

  // Gate 3: IMIG 2024 Dual-Lineage Cell-Block IHC & CUP Coordinate Gate
  const claudin4MesoConflict = (hasChip('Claudin-4 positive') || st('Claudin-4') === 'pos')
    && (v.malignantType === 'Mesothelioma' || mesoMorphSelected);

  const syncCandidate = deriveEffusionCupSync(ihcMap, cup, v);
  const canSyncPrimary = Boolean(
    syncCandidate
    && (
      cat !== syncCandidate.patch.category
      || v.malignantType !== syncCandidate.patch.malignantType
      || (syncCandidate.patch.favourPrimary && syncCandidate.patch.favourPrimary !== 'Primary site undetermined' && v.favourPrimary !== syncCandidate.patch.favourPrimary)
    )
  );

  const needsCellBlockIhc = ['Atypia of undetermined significance', 'Suspicious for malignancy', 'Malignant'].includes(cat)
    && Object.keys(ihcMap).length === 0;

  const gate3Settled = !claudin4MesoConflict && !needsCellBlockIhc && !canSyncPrimary;
  let gate3Summary = Object.keys(ihcMap).length > 0
    ? `Cell-block IHC (${Object.keys(ihcMap).length} markers)${cup.quadrant !== 'CK7/CK20 pending' ? ` · ${cup.quadrant}` : ''}${syncCandidate ? ` \u2192 ${syncCandidate.label}` : ''}.`
    : (['Non-diagnostic', 'Negative for malignancy'].includes(cat)
      ? 'No cell-block panel required for benign/non-diagnostic effusion.'
      : 'Cell-block immunocytochemistry pending — toggle IMIG dual-lineage & organ-TF chips below.');
  if (claudin4MesoConflict) {
    gate3Summary = 'IMIG 2024 Discordance: Claudin-4 positivity has >99% specificity for carcinoma over mesothelioma — review Mesothelioma classification!';
  }

  const chipPills = EFFUSION_CELL_BLOCK_IHC_ORDER.map((opt) => makeQuickPill({
    id: `eff_chip_${rawStainKey(opt)}`,
    label: opt.replace(/\s+positive$/i, '+'),
    title: `Toggle "${opt}" in cellBlockIhc`,
    active: hasChip(opt),
    values: v,
    buildPatch: (cur) => toggleEffusionCellBlockIhcPatch(cur, opt),
  }));

  if (syncCandidate) {
    chipPills.unshift(makeQuickPill({
      id: 'sync_effusion_cup',
      label: 'Sync malignantType & favourPrimary',
      title: `Apply ${syncCandidate.label}`,
      active: !canSyncPrimary && !claudin4MesoConflict,
      toast: `Synced ${syncCandidate.label}`,
      values: v,
      buildPatch: () => syncCandidate.patch,
    }));
  }

  const step3 = {
    id: 'tis_imig_cup_cellblock',
    title: '3. IMIG 2024 Cell-Block Panel (Claudin-4 / BAP1 / MTAP) & CUP Gate',
    state: gate3Settled ? 'settled' : 'next',
    summary: gate3Summary,
    rule: 'IMIG 2024 recommends 2 carcinoma markers (Claudin-4, Ber-EP4/MOC-31) + 2 mesothelial markers (Calretinin, WT1/D2-40/HEG1); note WT1 is shared by tubo-ovarian serous carcinoma (use PAX8 + Claudin-4/Ber-EP4 to separate!).',
    jumpField: 'cellBlockIhc',
    atlasTarget: { fieldId: 'category', groupHeading: 'Malignant — metastatic adenocarcinoma' },
    quickPills: chipPills,
  };

  // Gate 4: TIS Category, Live ROM & QMH Queue Hold Gate
  const recIhc = [];
  const recMol = [];
  const addIhc = (s) => {
    if (QMH_CYTO_DISPLAY_STAINS.has(s) && !st(s) && !recIhc.includes(s)) recIhc.push(s);
  };

  if (['Atypia of undetermined significance', 'Suspicious for malignancy', 'Malignant'].includes(cat)) {
    if (v.malignantType === 'Lymphoma' || v.malignantMorphology === 'Lymphoma (monomorphic discohesive lymphoid cells)') {
      for (const s of ['CD20', 'CD3', 'CD45', 'Ki-67', 'HHV8']) addIhc(s);
      recMol.push('Flow cytometry immunophenotyping');
    } else if (v.malignantType === 'Metastatic small cell neuroendocrine carcinoma'
      || v.malignantMorphology === 'Small cell carcinoma (nuclear moulding, finely granular chromatin)') {
      for (const s of ['Synaptophysin', 'Chromogranin A', 'CD56', 'TTF-1', 'Ki-67']) addIhc(s);
    } else if (v.malignantType === 'Metastatic melanoma') {
      for (const s of ['SOX10', 'Melan-A', 'HMB45', 'S100']) addIhc(s);
    } else if (v.malignantType === 'Mesothelioma' || mesoMorphSelected || cat === 'Atypia of undetermined significance') {
      for (const s of ['Ber-EP4', 'Calretinin', 'WT1', 'HBME-1']) addIhc(s);
      if (!isLost('BAP1', 'MTAP')) {
        recMol.push('BAP1 / MTAP IHC send-out or CDKN2A (p16) homozygous deletion FISH');
      }
    } else if (!syncCandidate || v.favourPrimary === 'Not stated' || v.favourPrimary === 'Primary site undetermined') {
      for (const s of ['Ber-EP4', 'Calretinin', 'WT1']) addIhc(s);
      if (/peritoneal|ascitic|pelvic/i.test(specType)) {
        for (const s of ['PAX8', 'CDX2', 'ER']) addIhc(s);
      } else {
        for (const s of ['TTF-1', 'GATA3', 'PAX8']) addIhc(s);
      }
    }
  }

  const tisEntry = TIS[cat] || { abbr: 'NFM', name: cat, rom: '21%' };
  const gate4Settled = Boolean(TIS[cat])
    && !adequacyCategoryMismatch
    && !claudin4MesoConflict
    && !(cat === 'Malignant' && !str(v.malignantType));

  const step4 = {
    id: 'tis_rom_hold',
    title: '4. International System (TIS) Category, Live ROM & Hold Gate',
    state: gate4Settled ? 'settled' : 'next',
    summary: `TIS ${tisEntry.abbr} (${tisEntry.name}) · Published Risk of Malignancy (ROM): ~${tisEntry.rom}.`,
    rule: 'TIS ROM benchmarks: ND 17%, NFM 21%, AUS 66%, SFM 82%, MAL 99%. Tissue biopsy remains advised to confirm pleural/peritoneal invasion in mesothelioma.',
    quickField: 'category',
    alwaysShowQuickField: true,
    jumpField: 'category',
  };

  const funnelSteps = [step1, step2, step3, step4];
  const firstUnsettled = funnelSteps.find((s) => s.state !== 'settled');
  const nextTest = firstUnsettled
    ? (recIhc.length
      ? `${firstUnsettled.title.replace(/^\d+\.\s*/, '')} (${recIhc.slice(0, 4).join(', ')})`
      : firstUnsettled.title.replace(/^\d+\.\s*/, ''))
    : (recIhc.length ? `Consider QMH cell-block IHC: ${recIhc.slice(0, 4).join(', ')}` : '');

  let headline = `TIS ${tisEntry.abbr}: ${tisEntry.name.toUpperCase()} (ROM ~${tisEntry.rom})`;
  if (cat === 'Suspicious for malignancy') {
    headline = `TIS SFM: SUSPICIOUS FOR ${(v.malignantType || 'MALIGNANCY').toUpperCase()} (ROM ~${tisEntry.rom})`;
  } else if (cat === 'Malignant') {
    const fav = v.favourPrimary && v.favourPrimary !== 'Not stated' ? ` \u00b7 ${v.favourPrimary}` : '';
    headline = `TIS MAL: ${(v.malignantType || 'MALIGNANT').toUpperCase()}${fav} (ROM ~${tisEntry.rom})`;
  }

  const activeMatrixGroup = effusionMatrixGroupForValues(v);
  const discriminatorCards = buildEffusionMatrixCards(activeMatrixGroup, v);

  return {
    specimenType: specType,
    volumeMl: volMl,
    isWashing,
    category: cat,
    tisAbbr: tisEntry.abbr,
    tisRom: tisEntry.rom,
    inadequateWithMalignancyTrap,
    lowVolumeBenignEffusion,
    foreignOnNegativeConflict,
    mesoDefinitiveWithoutLoss,
    washingEndosalpingiosisAlert,
    claudin4MesoConflict,
    ihcMap,
    cup,
    syncCandidate,
    canSyncPrimary,
    headline,
    funnelSteps,
    activeMatrixGroup,
    discriminatorCards,
    recommendedSpecial: [],
    recommendedIhc: recIhc,
    recommendedMol: recMol,
    extraReasons: [],
    nextTest,
    derivationBasis: `${specType} \u00b7 TIS ${tisEntry.abbr} (ROM ~${tisEntry.rom})`,
  };
}

export function buildEffusionAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveEffusionCytology(v);

  const contextPills = [`TIS ${d.tisAbbr}`, `ROM ~${d.tisRom}`];
  if (d.cup.quadrant !== 'CK7/CK20 pending') contextPills.push(d.cup.quadrant);

  const requestedGroup = drawerState?.matrixGroup || drawerState?.matrixFamily || '';
  const activeMatrixGroup = EFFUSION_MATRIX_GROUPS.some((g) => g.id === requestedGroup)
    ? requestedGroup
    : d.activeMatrixGroup;
  const matrixCards = activeMatrixGroup === d.activeMatrixGroup
    ? d.discriminatorCards
    : buildEffusionMatrixCards(activeMatrixGroup, v);

  const stripPills = [
    { text: `TIS ${d.tisAbbr} (${d.tisRom})`, cls: 'cns-grade-pill' },
  ];
  if (d.claudin4MesoConflict) stripPills.push({ text: 'Claudin-4 / Meso conflict', cls: 'cns-grade-pill' });

  const allPending = [...d.recommendedIhc, ...d.recommendedMol];

  return {
    rawDerivation: d,
    badge: 'TIS Serous Fluid & IMIG/CUP',
    title: EFFUSION_MATRIX_GROUPS.find((g) => g.id === activeMatrixGroup)?.title || 'International System (TIS) serous fluid funnel',
    contextPills,
    stripAriaLabel: 'International System serous fluid and IMIG mesothelioma/CUP algorithmic summary',
    stripTitle: d.headline,
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: EFFUSION_MATRIX_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      shortLabel: g.shortLabel,
      title: g.title,
      matched: d.activeMatrixGroup === g.id,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'Derived TIS Serous Fluid & IMIG Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: d.canSyncPrimary || d.claudin4MesoConflict,
      overrideBadge: d.claudin4MesoConflict ? 'IMIG IHC conflict' : 'Unsynced cell-block CUP',
      clearLabel: 'Sync malignantType & favourPrimary',
      clearTitle: d.syncCandidate ? `Apply ${d.syncCandidate.label}` : 'Resolve cell-block classification',
      clearPatch: d.syncCandidate ? d.syncCandidate.patch : null,
      modeToggle: null,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: allPending.length
          ? `Put part on Hold and queue effusion cell-block studies (${allPending.join(', ')})`
          : 'All recommended effusion cell-block studies are already recorded',
        recommendedSpecial: [],
        recommendedIhc: d.recommendedIhc,
        recommendedMol: d.recommendedMol,
        extraReasons: [],
        patchOnHold: {},
      },
    },
  };
}

export function renderEffusionAlgoDrawer(container, ctx = {}) {
  const v = ctx.part?.values || {};
  const view = ctx.view || buildEffusionAlgoView(v, ctx.drawerState || {});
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
// ADAPTER 4 — `respiratory_cytology` (WHO / PSC & IASLC Tissue-Sparing Triage)
// ============================================================================

const RESP_FEATURES_ORDER = Object.freeze([
  'Alveolar macrophages',
  'Benign bronchial epithelium',
  'Ciliocytophthoria',
  'Goblet-cell hyperplasia',
  'Squamous metaplasia',
  'Reactive / reparative atypia',
  'Curschmann spirals',
  'Charcot-Leyden crystals',
  'Creola bodies',
  'Ferruginous bodies',
  'Haemosiderin-laden macrophages',
  'Eosinophils',
  'Acute inflammation',
  'Granuloma',
  'Fungal elements',
  'Pneumocystis',
  'Viral cytopathic effect',
  'Three-dimensional glandular clusters',
  'Keratinised atypical squamous cells',
  'Small cells with nuclear moulding',
  'Marked pleomorphism',
  'Prominent nucleoli',
  'Necrosis',
]);

const RESP_INFECTIOUS_ORDER = Object.freeze([
  'Pneumocystis jirovecii (GMS positive)',
  'Septate branching fungal hyphae (Aspergillus-like)',
  'Viral cytopathic inclusions (CMV / HSV)',
  'Acid-fast bacilli (ZN positive)',
]);

const RESP_CELL_BLOCK_IHC_ORDER = Object.freeze([
  'TTF-1 positive',
  'Napsin A positive',
  'p40 positive',
  'CK5/6 positive',
  'Synaptophysin / chromogranin / INSM1 positive',
  'Ki-67 proliferation index high',
  'ALK (D5F3) positive',
  'PD-L1 / molecular testing requested',
]);

const RESP_IHC_FIELDS = Object.freeze([
  'ihcTtf1',
  'ihcP40',
  'ihcNapsin',
  'ihcSyn',
  'ihcCg',
  'ihcInsm1',
  'ihcCk7',
  'ihcCk20',
]);

export function toggleRespiratoryIhcPatch(values = {}, fieldId, desired = 'Positive') {
  if (!RESP_IHC_FIELDS.includes(fieldId)) return {};
  const valid = ['Not performed', 'Positive', 'Focal positive', 'Negative'];
  const target = valid.includes(desired) ? desired : 'Not performed';
  const cur = str(values[fieldId] || 'Not performed');
  return {
    [fieldId]: cur === target ? 'Not performed' : target,
  };
}

export function toggleRespiratoryPanelOptionPatch(values = {}, option) {
  if (!RESP_CELL_BLOCK_IHC_ORDER.includes(option)) return {};
  return {
    respCellBlockIhc: toggleInOrderedList(values.respCellBlockIhc, option, RESP_CELL_BLOCK_IHC_ORDER),
  };
}

function deriveRespiratoryIhcSync(values = {}) {
  const v = values || {};
  const feats = arr(v.features);
  const panel = arr(v.respCellBlockIhc);
  const pos = (fid) => ['Positive', 'Focal positive'].includes(v[fid]);
  const strongPos = (fid) => v[fid] === 'Positive';
  const neg = (fid) => v[fid] === 'Negative';

  const ttf1Pos = pos('ihcTtf1') || panel.includes('TTF-1 positive');
  const napsinPos = pos('ihcNapsin') || panel.includes('Napsin A positive');
  const p40Pos = strongPos('ihcP40') || panel.includes('p40 positive');
  const nePos = pos('ihcInsm1') || pos('ihcSyn') || pos('ihcCg') || panel.includes('Synaptophysin / chromogranin / INSM1 positive');
  const hasHighGradeNeFeatures = feats.includes('Small cells with nuclear moulding')
    || feats.includes('Necrosis')
    || panel.includes('Ki-67 proliferation index high')
    || v.malignantType === 'Small cell carcinoma';

  if (nePos) {
    if (hasHighGradeNeFeatures) {
      return {
        label: 'Small cell neuroendocrine carcinoma (PSC VI Malignant)',
        patch: {
          adequacy: 'Adequate',
          category: 'Malignant',
          malignantType: 'Small cell carcinoma',
        },
      };
    }
    return {
      label: 'Pulmonary carcinoid / neuroendocrine tumour (PSC IV Neoplasm)',
      patch: {
        adequacy: 'Adequate',
        category: 'Neoplasm',
        neoplasmType: 'Carcinoid / neuroendocrine tumour',
      },
    };
  }

  if ((ttf1Pos || napsinPos) && !p40Pos) {
    const overtGlandular = feats.includes('Three-dimensional glandular clusters');
    return {
      label: overtGlandular
        ? 'Pulmonary adenocarcinoma (TTF-1+/p40\u2212)'
        : 'Non-small cell carcinoma, favour adenocarcinoma (IASLC TTF-1+/p40\u2212)',
      patch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: overtGlandular ? 'Adenocarcinoma' : 'Non-small cell carcinoma, favour adenocarcinoma',
      },
    };
  }

  if (p40Pos && !ttf1Pos && !napsinPos) {
    const overtKeratinising = feats.includes('Keratinised atypical squamous cells');
    return {
      label: overtKeratinising
        ? 'Pulmonary squamous cell carcinoma (keratinising, p40+/TTF-1\u2212)'
        : 'Non-small cell carcinoma, favour squamous cell carcinoma (IASLC p40+/TTF-1\u2212)',
      patch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: overtKeratinising
          ? 'Squamous cell carcinoma'
          : 'Non-small cell carcinoma, favour squamous cell carcinoma',
      },
    };
  }

  if (pos('ihcCk20') && neg('ihcCk7') && neg('ihcTtf1')) {
    return {
      label: 'Metastatic carcinoma, consistent with colorectal primary (CK7\u2212/CK20+/TTF-1\u2212)',
      patch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Metastatic carcinoma',
        favourPrimary: 'Consistent with colorectal primary',
      },
    };
  }

  return null;
}

export const RESPIRATORY_MATRIX_GROUPS = Object.freeze([
  Object.freeze({
    id: 'benign_reactive_asthma',
    label: 'Sputum Adequacy, Asthma & Reactive Mimics',
    shortLabel: 'Benign & Reactive',
    title: 'PSC I oral-saliva sputum inadequacy vs PSC II alveolar macrophages, Creola bodies, ciliocytophthoria & siderophages',
  }),
  Object.freeze({
    id: 'infectious_granulomatous',
    label: 'Opportunistic Infections & Granulomas',
    shortLabel: 'Infectious & Granuloma',
    title: 'Pneumocystis jirovecii (GMS+), Aspergillus septate hyphae, CMV/HSV viral cytopathic effect & ZN/GMS granulomas',
  }),
  Object.freeze({
    id: 'pulmonary_nscc',
    label: 'Pulmonary NSCC & IASLC Tissue-Sparing Subtyping',
    shortLabel: 'Pulmonary NSCC',
    title: 'Adenocarcinoma, squamous cell carcinoma & IASLC TTF-1/p40 cell-block NSCC subtyping with molecular conservation',
  }),
  Object.freeze({
    id: 'neuroendocrine_metastatic',
    label: 'Neuroendocrine (Carcinoid vs SCLC) & Metastatic',
    shortLabel: 'Neuroendocrine & Mets',
    title: 'PSC IV carcinoid tumour vs PSC VI small cell neuroendocrine carcinoma & extrapulmonary metastases',
  }),
]);

export function buildRespiratoryMatrixCards(groupId = 'all', values = {}) {
  const v = values || {};
  const feats = arr(v.features);
  const respInf = arr(v.respInfectious);
  const panel = arr(v.respCellBlockIhc);
  const has = (f) => feats.includes(f);
  const pos = (fid) => ['Positive', 'Focal positive'].includes(v[fid]);
  const neg = (fid) => v[fid] === 'Negative';
  const cat = str(v.category || 'Negative for malignancy');

  const cards = [
    {
      id: 'resp_nd_saliva',
      group: 'benign_reactive_asthma',
      entity: 'Non-diagnostic sputum (oral squamous cells only, no alveolar macrophages)',
      gradeLabel: 'PSC I · Non-diagnostic (ROM 40\u201343%)',
      isSelected: cat === 'Non-diagnostic' && /^Squamous cells only/i.test(v.inadequacyReason || ''),
      atlasTarget: { fieldId: 'category', groupHeading: 'Negative for malignancy — benign respiratory epithelium and adequacy' },
      chooseLabel: 'Mark ND (oral saliva)',
      choosePatch: {
        adequacy: 'Inadequate',
        inadequacyReason: 'Squamous cells only, no alveolar macrophages: not representative of the lower respiratory tract',
        category: 'Non-diagnostic',
        features: [],
      },
      criteria: [
        { label: 'Sputum specimen without alveolar macrophages', state: (!has('Alveolar macrophages') && !has('Haemosiderin-laden macrophages')) ? 1 : -1 },
        { label: 'Zero atypical/malignant cells or pathogens', state: (has('Three-dimensional glandular clusters') || has('Keratinised atypical squamous cells') || respInf.length > 0) ? -1 : 1 },
      ],
    },
    {
      id: 'resp_nfm_benign',
      group: 'benign_reactive_asthma',
      entity: 'Adequate benign lower-respiratory specimen',
      gradeLabel: 'PSC II · Negative (ROM 20\u201338%)',
      isSelected: cat === 'Negative for malignancy' && !has('Creola bodies') && !has('Ferruginous bodies') && !has('Pneumocystis') && !has('Fungal elements') && !has('Granuloma') && !has('Viral cytopathic effect') && respInf.length === 0,
      atlasTarget: { fieldId: 'category', groupHeading: 'Negative for malignancy — benign respiratory epithelium and adequacy' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Negative for malignancy',
        features: ['Alveolar macrophages', 'Benign bronchial epithelium'],
        respInfectious: [],
      },
      criteria: [
        { label: 'Pulmonary alveolar macrophages present', state: (has('Alveolar macrophages') || has('Haemosiderin-laden macrophages')) ? 1 : 0 },
        { label: 'Ciliated columnar cells with terminal bars', state: has('Benign bronchial epithelium') ? 1 : 0 },
      ],
    },
    {
      id: 'resp_asthma_creola',
      group: 'benign_reactive_asthma',
      entity: 'Asthma / chronic bronchitis (Creola bodies, Curschmann spirals & Charcot-Leyden crystals)',
      gradeLabel: 'PSC II · Negative (Adenocarcinoma mimic)',
      isSelected: cat === 'Negative for malignancy' && (has('Creola bodies') || has('Curschmann spirals') || has('Charcot-Leyden crystals')),
      atlasTarget: { fieldId: 'category', groupHeading: 'Atypical and reactive mimics — bronchial atypia and Creola bodies' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Negative for malignancy',
        features: ['Alveolar macrophages', 'Benign bronchial epithelium', 'Creola bodies', 'Curschmann spirals', 'Charcot-Leyden crystals', 'Eosinophils'],
      },
      criteria: [
        { label: '3D Creola clusters with peripheral cilia & terminal bars', state: has('Creola bodies') ? 1 : 0 },
        { label: 'Curschmann mucin spirals / Charcot-Leyden crystals', state: (has('Curschmann spirals') || has('Charcot-Leyden crystals')) ? 1 : 0 },
      ],
    },
    {
      id: 'resp_ferruginous_siderophages',
      group: 'benign_reactive_asthma',
      entity: 'Alveolar haemorrhage / mineral-fibre exposure (siderophages & ferruginous bodies)',
      gradeLabel: 'PSC II · Negative (Perls iron)',
      isSelected: cat === 'Negative for malignancy' && (has('Ferruginous bodies') || has('Haemosiderin-laden macrophages')),
      atlasTarget: { fieldId: 'features', groupHeading: 'Benign structures and pigment — Charcot-Leyden crystals, ferruginous bodies, siderophages and Curschmann spirals' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Negative for malignancy',
        features: ['Alveolar macrophages', 'Haemosiderin-laden macrophages', 'Ferruginous bodies'],
      },
      criteria: [
        { label: 'Haemosiderin-laden alveolar macrophages', state: has('Haemosiderin-laden macrophages') ? 1 : 0 },
        { label: 'Beaded dumbbell-tipped ferruginous bodies', state: has('Ferruginous bodies') ? 1 : 0 },
      ],
    },
    {
      id: 'resp_atypical_reparative',
      group: 'benign_reactive_asthma',
      entity: 'Reactive / reparative bronchial atypia & ciliocytophthoria',
      gradeLabel: 'PSC III · Atypical (ROM 44\u201354%)',
      isSelected: cat === 'Atypical',
      atlasTarget: { fieldId: 'features', groupHeading: 'Benign respiratory elements and reactive mimics' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Atypical',
        features: ['Alveolar macrophages', 'Benign bronchial epithelium', 'Reactive / reparative atypia', 'Ciliocytophthoria'],
      },
      criteria: [
        { label: 'Cohesive streaming sheets / pinched-off ciliary tufts', state: (has('Reactive / reparative atypia') || has('Ciliocytophthoria')) ? 1 : 0 },
        { label: 'Falls short of Suspicious / Malignant', state: (has('Three-dimensional glandular clusters') || has('Keratinised atypical squamous cells') || has('Small cells with nuclear moulding')) ? -1 : 1 },
      ],
    },
    {
      id: 'resp_pneumocystis',
      group: 'infectious_granulomatous',
      entity: 'Pneumocystis jirovecii pneumonia (frothy alveolar casts, GMS+)',
      gradeLabel: 'PSC II · Opportunistic infection',
      isSelected: has('Pneumocystis') || respInf.includes('Pneumocystis jirovecii (GMS positive)'),
      atlasTarget: { fieldId: 'features', groupHeading: 'Infectious organisms — Pneumocystis jirovecii, Aspergillus and viral cytopathic effect' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Negative for malignancy',
        features: ['Alveolar macrophages', 'Benign bronchial epithelium', 'Pneumocystis'],
        respInfectious: ['Pneumocystis jirovecii (GMS positive)'],
      },
      criteria: [
        { label: 'Frothy honeycomb eosinophilic alveolar casts', state: has('Pneumocystis') ? 1 : 0 },
        { label: 'GMS cup/helmet cysts with intracystic dots', state: (respInf.includes('Pneumocystis jirovecii (GMS positive)') || /GMS/i.test(v.ancillary || '')) ? 1 : 0 },
      ],
    },
    {
      id: 'resp_aspergillus',
      group: 'infectious_granulomatous',
      entity: 'Pulmonary fungal elements (45\u00b0 dichotomous septate Aspergillus-like hyphae)',
      gradeLabel: 'PSC II · Fungal infection (GMS / PAS-D)',
      isSelected: has('Fungal elements') || respInf.includes('Septate branching fungal hyphae (Aspergillus-like)'),
      atlasTarget: { fieldId: 'features', groupHeading: 'Infectious organisms — Pneumocystis jirovecii, Aspergillus and viral cytopathic effect' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Negative for malignancy',
        features: ['Alveolar macrophages', 'Acute inflammation', 'Fungal elements'],
        respInfectious: ['Septate branching fungal hyphae (Aspergillus-like)'],
      },
      criteria: [
        { label: 'Uniform 3-6 um septate acute-branching hyphae', state: (has('Fungal elements') || respInf.includes('Septate branching fungal hyphae (Aspergillus-like)')) ? 1 : 0 },
      ],
    },
    {
      id: 'resp_viral_cpe',
      group: 'infectious_granulomatous',
      entity: 'Viral pneumonitis — CMV ("owl\'s-eye") or HSV multinucleated moulding inclusions',
      gradeLabel: 'PSC II · Viral cytopathic effect',
      isSelected: has('Viral cytopathic effect') || respInf.includes('Viral cytopathic inclusions (CMV / HSV)'),
      atlasTarget: { fieldId: 'category', groupHeading: 'Specific benign lesions — granulomatous inflammation and infections' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Negative for malignancy',
        features: ['Alveolar macrophages', 'Viral cytopathic effect'],
        respInfectious: ['Viral cytopathic inclusions (CMV / HSV)'],
      },
      criteria: [
        { label: 'Cytomegaly / intranuclear viral inclusions', state: (has('Viral cytopathic effect') || respInf.includes('Viral cytopathic inclusions (CMV / HSV)')) ? 1 : 0 },
      ],
    },
    {
      id: 'resp_granuloma',
      group: 'infectious_granulomatous',
      entity: 'Epithelioid granulomatous inflammation (mycobacterial / fungal vs sarcoidosis)',
      gradeLabel: 'PSC II · Granulomatous (ZN + GMS)',
      isSelected: has('Granuloma') || respInf.includes('Acid-fast bacilli (ZN positive)'),
      atlasTarget: { fieldId: 'features', groupHeading: 'Granulomatous inflammation' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Negative for malignancy',
        features: ['Alveolar macrophages', 'Granuloma'],
      },
      criteria: [
        { label: 'Syncytial footprint-shaped epithelioid histiocytes', state: has('Granuloma') ? 1 : 0 },
        { label: 'ZN & GMS stains evaluated', state: (respInf.includes('Acid-fast bacilli (ZN positive)') || /\b(?:ZN|GMS)\b/i.test(v.ancillary || '') || v.stainsPending) ? 1 : 0 },
      ],
    },
    {
      id: 'resp_adeno',
      group: 'pulmonary_nscc',
      entity: 'Pulmonary adenocarcinoma (3D acinar/papillary clusters & mucin vacuoles)',
      gradeLabel: 'PSC VI · Malignant (ROM 87\u201398%)',
      isSelected: cat === 'Malignant' && v.malignantType === 'Adenocarcinoma',
      atlasTarget: { fieldId: 'malignantType', groupHeading: 'Adenocarcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Adenocarcinoma',
        features: ['Alveolar macrophages', 'Three-dimensional glandular clusters', 'Prominent nucleoli'],
        ihcTtf1: 'Positive',
        ihcP40: 'Negative',
      },
      criteria: [
        { label: '3D glandular clusters, eccentric nuclei & macronucleoli', state: has('Three-dimensional glandular clusters') ? 1 : 0 },
        { label: 'TTF-1+ / Napsin A+ (p40\u2212)', state: ((pos('ihcTtf1') || pos('ihcNapsin') || panel.includes('TTF-1 positive')) && !pos('ihcP40')) ? 1 : (pos('ihcP40') && neg('ihcTtf1') ? -1 : 0) },
      ],
    },
    {
      id: 'resp_nscc_fav_adeno',
      group: 'pulmonary_nscc',
      entity: 'Non-small cell carcinoma, favour adenocarcinoma (IASLC 2-stain cell-block subtyping)',
      gradeLabel: 'PSC VI · Malignant (Conserve block for NGS/PD-L1)',
      isSelected: cat === 'Malignant' && v.malignantType === 'Non-small cell carcinoma, favour adenocarcinoma',
      atlasTarget: { fieldId: 'malignantType', groupHeading: 'Adenocarcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Non-small cell carcinoma, favour adenocarcinoma',
        features: ['Marked pleomorphism', 'Prominent nucleoli'],
        ihcTtf1: 'Positive',
        ihcP40: 'Negative',
        respCellBlockIhc: ['TTF-1 positive', 'PD-L1 / molecular testing requested'],
      },
      criteria: [
        { label: 'Solid / non-glandular NSCC cytomorphology', state: (!has('Three-dimensional glandular clusters') && !has('Keratinised atypical squamous cells')) ? 1 : 0 },
        { label: 'TTF-1+ (or Napsin A+) with p40\u2212', state: (pos('ihcTtf1') && neg('ihcP40')) ? 1 : (pos('ihcP40') && neg('ihcTtf1') ? -1 : 0) },
      ],
    },
    {
      id: 'resp_scc',
      group: 'pulmonary_nscc',
      entity: 'Pulmonary squamous cell carcinoma',
      gradeLabel: 'PSC VI · Malignant (Keratinising or p40+)',
      isSelected: cat === 'Malignant' && (v.malignantType === 'Squamous cell carcinoma' || v.malignantType === 'Non-small cell carcinoma, favour squamous cell carcinoma'),
      atlasTarget: { fieldId: 'malignantType', groupHeading: 'Squamous cell carcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Squamous cell carcinoma',
        features: ['Keratinised atypical squamous cells', 'Marked pleomorphism', 'Necrosis'],
        ihcP40: 'Positive',
        ihcTtf1: 'Negative',
      },
      criteria: [
        { label: 'Orangeophilic tadpole/caudate cells & India-ink nuclei', state: has('Keratinised atypical squamous cells') ? 1 : 0 },
        { label: 'Diffuse strong p40+ (TTF-1\u2212)', state: (v.ihcP40 === 'Positive' || panel.includes('p40 positive')) ? 1 : (pos('ihcTtf1') && neg('ihcP40') ? -1 : 0) },
      ],
    },
    {
      id: 'resp_nscc_nos',
      group: 'pulmonary_nscc',
      entity: 'Non-small cell carcinoma, NOS (double-negative / scant cell block)',
      gradeLabel: 'PSC VI · Malignant (IASLC NSCC-NOS)',
      isSelected: cat === 'Malignant' && v.malignantType === 'Non-small cell carcinoma, NOS',
      atlasTarget: { fieldId: 'category', groupHeading: 'Suspicious for malignancy / Malignant — pulmonary carcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Non-small cell carcinoma, NOS',
        features: ['Marked pleomorphism', 'Necrosis'],
      },
      criteria: [
        { label: 'Non-small cell carcinoma lacking keratin/mucin', state: (!has('Small cells with nuclear moulding')) ? 1 : -1 },
        { label: 'TTF-1\u2212 / p40\u2212 or no cell block (check SMARCA4/metastasis)', state: (neg('ihcTtf1') && neg('ihcP40')) ? 1 : 0 },
      ],
    },
    {
      id: 'resp_carcinoid',
      group: 'neuroendocrine_metastatic',
      entity: 'Pulmonary carcinoid / neuroendocrine tumour',
      gradeLabel: 'PSC IV · Neoplasm (Defer typical/atypical grade to histology)',
      isSelected: cat === 'Neoplasm' && v.neoplasmType === 'Carcinoid / neuroendocrine tumour',
      atlasTarget: { fieldId: 'malignantType', groupHeading: 'Carcinoid tumour (pulmonary neuroendocrine tumour)' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Neoplasm',
        neoplasmType: 'Carcinoid / neuroendocrine tumour',
        features: ['Alveolar macrophages', 'Benign bronchial epithelium'],
        ihcSyn: 'Positive',
        ihcCg: 'Positive',
        ihcInsm1: 'Positive',
      },
      criteria: [
        { label: 'Uniform plasmacytoid/rosette cells, stippled chromatin', state: (!has('Small cells with nuclear moulding') && !has('Necrosis')) ? 1 : -1 },
        { label: 'Synaptophysin+ / Chromogranin A+ / INSM1+ (low Ki-67)', state: (pos('ihcSyn') || pos('ihcCg') || pos('ihcInsm1')) ? 1 : (panel.includes('Ki-67 proliferation index high') ? -1 : 0) },
      ],
    },
    {
      id: 'resp_sclc',
      group: 'neuroendocrine_metastatic',
      entity: 'Small cell neuroendocrine carcinoma (SCLC)',
      gradeLabel: 'PSC VI · Malignant (ROM 87\u201398%)',
      isSelected: (cat === 'Malignant' || cat === 'Suspicious for malignancy') && v.malignantType === 'Small cell carcinoma',
      atlasTarget: { fieldId: 'malignantType', groupHeading: 'Small cell neuroendocrine carcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Small cell carcinoma',
        features: ['Small cells with nuclear moulding', 'Necrosis'],
        ihcInsm1: 'Positive',
        ihcSyn: 'Positive',
        ihcTtf1: 'Positive',
        respCellBlockIhc: ['Synaptophysin / chromogranin / INSM1 positive', 'Ki-67 proliferation index high'],
      },
      criteria: [
        { label: 'Marked nuclear moulding, scant cytoplasm & crush/necrosis', state: has('Small cells with nuclear moulding') ? 1 : 0 },
        { label: 'INSM1+ / Synaptophysin+ & high Ki-67 (>70%)', state: (pos('ihcInsm1') || pos('ihcSyn') || panel.includes('Synaptophysin / chromogranin / INSM1 positive')) ? 1 : 0 },
      ],
    },
    {
      id: 'resp_metastatic_ca',
      group: 'neuroendocrine_metastatic',
      entity: 'Metastatic extrapulmonary carcinoma (colorectal, breast, renal, head & neck)',
      gradeLabel: 'PSC VI · Malignant (TTF-1\u2212 / CK7 / CK20)',
      isSelected: (cat === 'Malignant' || cat === 'Suspicious for malignancy') && v.malignantType === 'Metastatic carcinoma',
      atlasTarget: { fieldId: 'category', groupHeading: 'Suspicious for malignancy / Malignant — pulmonary carcinoma' },
      choosePatch: {
        adequacy: 'Adequate',
        category: 'Malignant',
        malignantType: 'Metastatic carcinoma',
        favourPrimary: 'Consistent with colorectal primary',
        features: ['Three-dimensional glandular clusters', 'Necrosis'],
        ihcTtf1: 'Negative',
        ihcCk7: 'Negative',
        ihcCk20: 'Positive',
      },
      criteria: [
        { label: 'TTF-1\u2212 / Napsin A\u2212', state: neg('ihcTtf1') ? 1 : (pos('ihcTtf1') ? -1 : 0) },
        { label: 'CK20+ (colorectal) or GATA3+/PAX8+ on cell block', state: pos('ihcCk20') ? 1 : 0 },
      ],
    },
  ];

  if (!groupId || groupId === 'all') return cards;
  return cards.filter((c) => c.group === groupId);
}

function respiratoryMatrixGroupForValues(v = {}) {
  const cat = str(v.category || 'Negative for malignancy');
  const feats = arr(v.features);
  const respInf = arr(v.respInfectious);
  if (respInf.length > 0 || ['Pneumocystis', 'Fungal elements', 'Granuloma', 'Viral cytopathic effect'].some((f) => feats.includes(f))) {
    return 'infectious_granulomatous';
  }
  if (cat === 'Neoplasm'
    || (['Suspicious for malignancy', 'Malignant'].includes(cat) && ['Small cell carcinoma', 'Metastatic carcinoma'].includes(v.malignantType))
    || feats.includes('Small cells with nuclear moulding')) {
    return 'neuroendocrine_metastatic';
  }
  if (['Suspicious for malignancy', 'Malignant'].includes(cat)) {
    return 'pulmonary_nscc';
  }
  return 'benign_reactive_asthma';
}

export function deriveRespiratoryCytology(values = {}) {
  const v = values || {};
  const specType = str(v.specimenType || 'Sputum (spontaneous)');
  const adeq = str(v.adequacy || 'Adequate');
  const cat = str(v.category || 'Negative for malignancy');
  const feats = arr(v.features);
  const respInf = arr(v.respInfectious);
  const panel = arr(v.respCellBlockIhc);
  const has = (f) => feats.includes(f);
  const cb = num(v.cellBlock) || 0;
  const isSputum = /^Sputum/i.test(specType);

  const hasAlveolarMacrophages = has('Alveolar macrophages') || has('Haemosiderin-laden macrophages');
  const hasMalignantFeatures = ['Three-dimensional glandular clusters', 'Keratinised atypical squamous cells', 'Small cells with nuclear moulding', 'Marked pleomorphism'].some(has);
  const hasInfectiousFeatures = ['Pneumocystis', 'Fungal elements', 'Granuloma', 'Viral cytopathic effect'].some(has) || respInf.length > 0;
  const hasAbnormalOrOrganism = ['Atypical', 'Neoplasm', 'Suspicious for malignancy', 'Malignant'].includes(cat)
    || hasMalignantFeatures
    || hasInfectiousFeatures;

  // Gate 1: Sputum Alveolar-Macrophage Adequacy & Reactive Bronchial Mimics Gate
  const sputumMissingMacrophagesTrap = isSputum
    && !hasAlveolarMacrophages
    && !hasAbnormalOrOrganism
    && !(adeq === 'Inadequate' && cat === 'Non-diagnostic');
  const macrophageNdContradiction = adeq === 'Inadequate'
    && /^Squamous cells only/i.test(v.inadequacyReason || '')
    && hasAlveolarMacrophages;
  const adequacyCategoryMismatch = (adeq === 'Inadequate' && cat !== 'Non-diagnostic')
    || (cat === 'Non-diagnostic' && adeq !== 'Inadequate');
  const malignantFeaturesOnNegative = cat === 'Negative for malignancy' && hasMalignantFeatures;

  const gate1Settled = !sputumMissingMacrophagesTrap && !macrophageNdContradiction && !adequacyCategoryMismatch && !malignantFeaturesOnNegative;
  let gate1Summary = `${specType}${v.specimenName ? ` (${v.specimenName})` : ''} · Adequacy: ${adeq}${hasAlveolarMacrophages ? ' · Alveolar macrophages confirmed' : ''}.`;
  if (sputumMissingMacrophagesTrap) {
    gate1Summary = 'Sputum Adequacy Trap: no pulmonary alveolar macrophages (or siderophages) and no atypia/pathogens — sample represents oral saliva and is Non-diagnostic for the lower respiratory tract!';
  } else if (macrophageNdContradiction) {
    gate1Summary = 'Contradiction: inadequacy reason states "no alveolar macrophages", yet alveolar or haemosiderin-laden macrophages are ticked!';
  } else if (malignantFeaturesOnNegative) {
    gate1Summary = 'Morphology/category conflict: malignant cytomorphological features are ticked while PSC category is Negative for malignancy!';
  } else if (has('Creola bodies') || has('Ciliocytophthoria')) {
    gate1Summary = 'Reactive bronchial mimic present (Creola bodies / ciliocytophthoria): verify peripheral terminal bars, cilia and smooth nuclear membranes before considering adenocarcinoma.';
  }

  const step1 = {
    id: 'resp_sputum_adequacy_traps',
    title: '1. Sputum Alveolar-Macrophage Adequacy & Reactive Mimics Gate',
    state: gate1Settled ? 'settled' : 'next',
    summary: gate1Summary,
    rule: 'Spontaneous/induced sputum requires pulmonary alveolar macrophages to confirm lower-respiratory sampling (any malignant cells or specific pathogens override low macrophage counts); inspect Creola bodies for peripheral cilia.',
    quickField: 'adequacy',
    jumpField: 'specimenType',
    atlasTarget: has('Creola bodies')
      ? { fieldId: 'category', groupHeading: 'Atypical and reactive mimics — bronchial atypia and Creola bodies' }
      : { fieldId: 'category', groupHeading: 'Negative for malignancy — benign respiratory epithelium and adequacy' },
    quickPills: [
      makeQuickPill({
        id: 'mark_sputum_nd',
        label: 'Mark Non-diagnostic (squamous cells only, no alveolar macrophages)',
        active: adeq === 'Inadequate' && cat === 'Non-diagnostic' && /^Squamous cells only/i.test(v.inadequacyReason || ''),
        toast: 'Marked PSC I Non-diagnostic (oral squamous cells only, no alveolar macrophages)',
        values: v,
        buildPatch: () => ({
          adequacy: 'Inadequate',
          inadequacyReason: 'Squamous cells only, no alveolar macrophages: not representative of the lower respiratory tract',
          category: 'Non-diagnostic',
          features: [],
        }),
      }),
      makeQuickPill({
        id: 'resp_confirm_macrophages',
        label: 'Alveolar macrophages + benign bronchial',
        active: adeq === 'Adequate' && has('Alveolar macrophages') && has('Benign bronchial epithelium'),
        values: v,
        buildPatch: (cur) => ({
          adequacy: 'Adequate',
          category: cur.category === 'Non-diagnostic' ? 'Negative for malignancy' : cur.category,
          features: ensureInOrderedList(cur.features, ['Alveolar macrophages', 'Benign bronchial epithelium'], [], RESP_FEATURES_ORDER),
        }),
      }),
      makeQuickPill({
        id: 'resp_toggle_creola',
        label: 'Creola bodies (asthma mimic)',
        active: has('Creola bodies'),
        values: v,
        buildPatch: (cur) => ({
          features: toggleInOrderedList(cur.features, 'Creola bodies', RESP_FEATURES_ORDER),
        }),
      }),
      makeQuickPill({
        id: 'resp_toggle_ciliocytophthoria',
        label: 'Ciliocytophthoria',
        active: has('Ciliocytophthoria'),
        values: v,
        buildPatch: (cur) => ({
          features: toggleInOrderedList(cur.features, 'Ciliocytophthoria', RESP_FEATURES_ORDER),
        }),
      }),
      makeQuickPill({
        id: 'resp_toggle_reparative',
        label: 'Reactive / reparative atypia',
        active: has('Reactive / reparative atypia'),
        values: v,
        buildPatch: (cur) => ({
          features: toggleInOrderedList(cur.features, 'Reactive / reparative atypia', RESP_FEATURES_ORDER),
        }),
      }),
    ],
  };

  // Gate 2: Opportunistic Infections (PJP, Aspergillus, CMV/HSV) & Granuloma Gate
  const pjpMissingGms = has('Pneumocystis')
    && !respInf.includes('Pneumocystis jirovecii (GMS positive)')
    && !/GMS|silver|Giemsa|Pneumocystis/i.test(v.ancillary || '')
    && !v.stainsPending;
  const granulomaMissingZnGms = has('Granuloma')
    && !respInf.includes('Acid-fast bacilli (ZN positive)')
    && !/\b(?:ZN|Ziehl|GMS|Grocott)\b/i.test(v.ancillary || '')
    && !v.stainsPending;

  const gate2Settled = !pjpMissingGms && !granulomaMissingZnGms;
  let gate2Summary = 'No opportunistic respiratory pathogens or granulomas recorded.';
  if (pjpMissingGms) {
    gate2Summary = 'Pneumocystis frothy alveolar casts ticked without GMS confirmation or stainsPending — confirm cup/helmet cysts on GMS!';
  } else if (granulomaMissingZnGms) {
    gate2Summary = 'Epithelioid granulomas identified — queue ZN (acid-fast bacilli) and GMS (fungi) stains and correlate with mycobacterial culture!';
  } else if (hasInfectiousFeatures) {
    const activeOrgs = [
      ...respInf,
      ...(has('Granuloma') ? ['Epithelioid granulomas'] : []),
    ];
    gate2Summary = `Opportunistic / granulomatous findings: ${activeOrgs.join(', ') || 'recorded'} — prompt clinical & microbiology correlation advised.`;
  }

  const step2 = {
    id: 'resp_opportunistic_granuloma',
    title: '2. Opportunistic Infections (PJP / Fungal / Viral) & Granuloma Gate',
    state: gate2Settled ? 'settled' : 'next',
    summary: gate2Summary,
    rule: 'GMS highlights 5-7 um non-budding cup/helmet Pneumocystis cysts with intracystic dots and 45-degree septate Aspergillus hyphae; granulomas always require ZN + GMS.',
    jumpField: 'respInfectious',
    atlasTarget: has('Granuloma')
      ? { fieldId: 'features', groupHeading: 'Granulomatous inflammation' }
      : { fieldId: 'features', groupHeading: 'Infectious organisms — Pneumocystis jirovecii, Aspergillus and viral cytopathic effect' },
    quickPills: [
      makeQuickPill({
        id: 'confirm_pjp_gms',
        label: 'Pneumocystis jirovecii (GMS+)',
        active: has('Pneumocystis') && respInf.includes('Pneumocystis jirovecii (GMS positive)'),
        values: v,
        buildPatch: (cur) => {
          const on = arr(cur.features).includes('Pneumocystis') && arr(cur.respInfectious).includes('Pneumocystis jirovecii (GMS positive)');
          return {
            adequacy: 'Adequate',
            category: cur.category === 'Non-diagnostic' ? 'Negative for malignancy' : cur.category,
            features: on
              ? arr(cur.features).filter((x) => x !== 'Pneumocystis')
              : ensureInOrderedList(cur.features, ['Alveolar macrophages', 'Pneumocystis'], [], RESP_FEATURES_ORDER),
            respInfectious: on
              ? arr(cur.respInfectious).filter((x) => x !== 'Pneumocystis jirovecii (GMS positive)')
              : ensureInOrderedList(cur.respInfectious, ['Pneumocystis jirovecii (GMS positive)'], [], RESP_INFECTIOUS_ORDER),
          };
        },
      }),
      makeQuickPill({
        id: 'confirm_aspergillus',
        label: 'Septate hyphae (Aspergillus-like)',
        active: has('Fungal elements') && respInf.includes('Septate branching fungal hyphae (Aspergillus-like)'),
        values: v,
        buildPatch: (cur) => {
          const on = arr(cur.features).includes('Fungal elements') && arr(cur.respInfectious).includes('Septate branching fungal hyphae (Aspergillus-like)');
          return {
            adequacy: 'Adequate',
            category: cur.category === 'Non-diagnostic' ? 'Negative for malignancy' : cur.category,
            features: on
              ? arr(cur.features).filter((x) => x !== 'Fungal elements')
              : ensureInOrderedList(cur.features, ['Fungal elements'], [], RESP_FEATURES_ORDER),
            respInfectious: on
              ? arr(cur.respInfectious).filter((x) => x !== 'Septate branching fungal hyphae (Aspergillus-like)')
              : ensureInOrderedList(cur.respInfectious, ['Septate branching fungal hyphae (Aspergillus-like)'], [], RESP_INFECTIOUS_ORDER),
          };
        },
      }),
      makeQuickPill({
        id: 'confirm_viral_cpe',
        label: 'Viral CPE (CMV / HSV)',
        active: has('Viral cytopathic effect') && respInf.includes('Viral cytopathic inclusions (CMV / HSV)'),
        values: v,
        buildPatch: (cur) => {
          const on = arr(cur.features).includes('Viral cytopathic effect') && arr(cur.respInfectious).includes('Viral cytopathic inclusions (CMV / HSV)');
          return {
            adequacy: 'Adequate',
            category: cur.category === 'Non-diagnostic' ? 'Negative for malignancy' : cur.category,
            features: on
              ? arr(cur.features).filter((x) => x !== 'Viral cytopathic effect')
              : ensureInOrderedList(cur.features, ['Viral cytopathic effect'], [], RESP_FEATURES_ORDER),
            respInfectious: on
              ? arr(cur.respInfectious).filter((x) => x !== 'Viral cytopathic inclusions (CMV / HSV)')
              : ensureInOrderedList(cur.respInfectious, ['Viral cytopathic inclusions (CMV / HSV)'], [], RESP_INFECTIOUS_ORDER),
          };
        },
      }),
      makeQuickPill({
        id: 'toggle_resp_granuloma',
        label: 'Epithelioid granuloma',
        active: has('Granuloma'),
        values: v,
        buildPatch: (cur) => ({
          features: toggleInOrderedList(cur.features, 'Granuloma', RESP_FEATURES_ORDER),
        }),
      }),
      makeQuickPill({
        id: 'confirm_afb_zn',
        label: 'Acid-fast bacilli (ZN+)',
        active: respInf.includes('Acid-fast bacilli (ZN positive)'),
        values: v,
        buildPatch: (cur) => ({
          respInfectious: toggleInOrderedList(cur.respInfectious, 'Acid-fast bacilli (ZN positive)', RESP_INFECTIOUS_ORDER),
        }),
      }),
    ],
  };

  // Gate 3: IASLC Tissue-Sparing NSCC & Neuroendocrine Cell-Block Gate
  const performedIhcCount = RESP_IHC_FIELDS.filter((fid) => v[fid] && v[fid] !== 'Not performed').length;
  const syncCandidate = deriveRespiratoryIhcSync(v);

  const ihcDxDiscordance = (cat === 'Malignant' || cat === 'Suspicious for malignancy') && (
    (['Squamous cell carcinoma', 'Non-small cell carcinoma, favour squamous cell carcinoma'].includes(v.malignantType)
      && v.ihcTtf1 === 'Positive' && v.ihcP40 === 'Negative')
    || (['Adenocarcinoma', 'Non-small cell carcinoma, favour adenocarcinoma'].includes(v.malignantType)
      && v.ihcP40 === 'Positive' && v.ihcTtf1 === 'Negative')
  );

  const canSyncIhc = Boolean(
    syncCandidate
    && (
      cat !== syncCandidate.patch.category
      || (syncCandidate.patch.malignantType && v.malignantType !== syncCandidate.patch.malignantType
        && !(syncCandidate.patch.malignantType === 'Non-small cell carcinoma, favour adenocarcinoma' && v.malignantType === 'Adenocarcinoma')
        && !(syncCandidate.patch.malignantType === 'Non-small cell carcinoma, favour squamous cell carcinoma' && v.malignantType === 'Squamous cell carcinoma'))
      || (syncCandidate.patch.neoplasmType && v.neoplasmType !== syncCandidate.patch.neoplasmType)
    )
  );

  const broadPanelWarning = performedIhcCount >= 5
    && !has('Small cells with nuclear moulding')
    && v.malignantType !== 'Metastatic carcinoma';

  const nsccNeedsCellBlockTyping = cat === 'Malignant'
    && v.malignantType === 'Non-small cell carcinoma, NOS'
    && cb > 0
    && performedIhcCount === 0;

  const gate3Settled = !ihcDxDiscordance && !canSyncIhc && !nsccNeedsCellBlockTyping;
  let gate3Summary = performedIhcCount > 0 || panel.length > 0
    ? `Cell-block IHC (${performedIhcCount} marker${performedIhcCount === 1 ? '' : 's'} recorded)${syncCandidate ? ` \u2192 ${syncCandidate.label}` : ''}${broadPanelWarning ? ' · IASLC tissue-conservation alert: >=5 stains used' : ''}.`
    : (['Non-diagnostic', 'Negative for malignancy'].includes(cat)
      ? 'No neoplastic cell-block IHC required for benign/non-diagnostic respiratory specimen.'
      : 'IASLC 2-stain cell-block triage: perform TTF-1 and p40 first to conserve tissue for predictive molecular & PD-L1 assays.');
  if (ihcDxDiscordance) {
    gate3Summary = 'IHC/Diagnosis Discordance: TTF-1 and p40 profile conflicts with the selected malignantType — sync classification below!';
  }

  const respIhcPills = [
    ['ihcTtf1', 'TTF-1+', 'Positive'],
    ['ihcTtf1', 'TTF-1\u2212', 'Negative'],
    ['ihcP40', 'p40+', 'Positive'],
    ['ihcP40', 'p40\u2212', 'Negative'],
    ['ihcNapsin', 'Napsin A+', 'Positive'],
    ['ihcNapsin', 'Napsin A\u2212', 'Negative'],
    ['ihcInsm1', 'INSM1+', 'Positive'],
    ['ihcInsm1', 'INSM1\u2212', 'Negative'],
    ['ihcSyn', 'Synaptophysin+', 'Positive'],
    ['ihcSyn', 'Synaptophysin\u2212', 'Negative'],
    ['ihcCg', 'Chromogranin A+', 'Positive'],
    ['ihcCk7', 'CK7+', 'Positive'],
    ['ihcCk7', 'CK7\u2212', 'Negative'],
    ['ihcCk20', 'CK20+', 'Positive'],
    ['ihcCk20', 'CK20\u2212', 'Negative'],
  ].map(([fid, label, desired]) => makeQuickPill({
    id: `resp_${fid}_${desired === 'Positive' ? 'pos' : 'neg'}`,
    label,
    title: `Toggle ${fid} to "${desired}" (or back to "Not performed")`,
    active: v[fid] === desired,
    values: v,
    buildPatch: (cur) => toggleRespiratoryIhcPatch(cur, fid, desired),
  }));

  if (syncCandidate) {
    respIhcPills.unshift(makeQuickPill({
      id: 'sync_resp_ihc',
      label: 'Sync PSC category & malignantType',
      title: `Apply ${syncCandidate.label}`,
      active: !canSyncIhc && !ihcDxDiscordance,
      toast: `Synced ${syncCandidate.label}`,
      values: v,
      buildPatch: () => syncCandidate.patch,
    }));
  }

  const step3 = {
    id: 'resp_iaslc_cellblock_ihc',
    title: '3. IASLC Tissue-Sparing NSCC & Neuroendocrine Cell-Block Gate',
    state: gate3Settled ? 'settled' : 'next',
    summary: gate3Summary,
    rule: 'IASLC / WHO tissue-sparing principle: limit initial NSCC workup to 2 stains (TTF-1 + p40) to preserve cell-block ribbons for EGFR/ALK/ROS1/KRAS/BRAF/MET/RET/NTRK & PD-L1; add INSM1/Synaptophysin only for neuroendocrine morphology.',
    jumpField: 'ihcTtf1',
    atlasTarget: { fieldId: 'malignantType', groupHeading: 'Adenocarcinoma' },
    quickPills: respIhcPills,
  };

  // Gate 4: PSC Category, Live ROM, Reflex Biomarkers & Queue Hold Gate
  const recSpecial = [];
  const recIhc = [];
  const recMol = [];
  const addSp = (s) => {
    if (CANONICAL_CYTO_SPECIAL_STAINS.has(s) && !recSpecial.includes(s)) recSpecial.push(s);
  };
  const addIhc = (s) => {
    if (QMH_CYTO_DISPLAY_STAINS.has(s) && !recIhc.includes(s)) recIhc.push(s);
  };

  if (pjpMissingGms) addSp('GMS');
  if (has('Fungal elements') && !respInf.includes('Septate branching fungal hyphae (Aspergillus-like)') && !/GMS|PAS/i.test(v.ancillary || '')) {
    addSp('GMS');
    addSp('PAS-D');
  }
  if (granulomaMissingZnGms) {
    addSp('ZN');
    addSp('GMS');
  }
  if (has('Viral cytopathic effect') && !respInf.includes('Viral cytopathic inclusions (CMV / HSV)')) {
    addIhc('CMV');
    addIhc('HSV');
  }
  if ((has('Small cells with nuclear moulding') || v.malignantType === 'Small cell carcinoma' || (cat === 'Neoplasm' && v.neoplasmType === 'Carcinoid / neuroendocrine tumour'))
    && (!v.ihcSyn || v.ihcSyn === 'Not performed') && (!v.ihcCg || v.ihcCg === 'Not performed') && (!v.ihcInsm1 || v.ihcInsm1 === 'Not performed')) {
    addIhc('Synaptophysin');
    addIhc('Chromogranin A');
    addIhc('CD56');
    addIhc('Ki-67');
  } else if (['Suspicious for malignancy', 'Malignant'].includes(cat)
    && ['Adenocarcinoma', 'Squamous cell carcinoma', 'Non-small cell carcinoma, favour adenocarcinoma', 'Non-small cell carcinoma, favour squamous cell carcinoma', 'Non-small cell carcinoma, NOS'].includes(v.malignantType)) {
    if (!v.ihcTtf1 || v.ihcTtf1 === 'Not performed') addIhc('TTF-1');
    if (!v.ihcP40 || v.ihcP40 === 'Not performed') addIhc('p40');
    if (cat === 'Malignant' && !panel.includes('PD-L1 / molecular testing requested')
      && ['Adenocarcinoma', 'Non-small cell carcinoma, favour adenocarcinoma', 'Non-small cell carcinoma, NOS'].includes(v.malignantType)) {
      recMol.push('Reflex lung NSCC biomarker panel (EGFR, ALK, ROS1, BRAF, KRAS, MET, RET, NTRK) & PD-L1');
    }
  }

  const pscEntry = PSC_RESPIRATORY[cat] || { roman: 'II', name: cat, rom: '20-38%' };
  const pscRomLabel = pscEntry.rom ? `ROM ${pscEntry.rom}` : 'histological subclassification advised';
  const gate4Settled = Boolean(PSC_RESPIRATORY[cat])
    && !adequacyCategoryMismatch
    && !ihcDxDiscordance
    && !(['Suspicious for malignancy', 'Malignant'].includes(cat) && !str(v.malignantType));

  const pdl1Requested = panel.includes('PD-L1 / molecular testing requested');
  const step4 = {
    id: 'resp_psc_rom_molecular',
    title: '4. PSC / WHO Category, Live ROM & Cell-Block Molecular Gate',
    state: gate4Settled ? 'settled' : 'next',
    summary: `PSC ${pscEntry.roman} (${pscEntry.name}) · ${pscRomLabel}${pdl1Requested ? ' · PD-L1 & molecular requested' : ''}.`,
    rule: 'PSC ROM benchmarks: I Non-diagnostic 40-43%, II Negative 20-38%, III Atypical 44-54%, IV Neoplasm (carcinoid/hamartoma/salivary-type), V Suspicious 82-88%, VI Malignant 87-98%.',
    quickField: 'category',
    alwaysShowQuickField: true,
    jumpField: 'category',
    quickPills: [
      makeQuickPill({
        id: 'toggle_resp_pdl1_mol',
        label: 'Request PD-L1 & molecular on cell block',
        active: pdl1Requested,
        toast: pdl1Requested ? 'Cleared PD-L1 & molecular request' : 'Requested PD-L1 & molecular testing on cell block',
        values: v,
        buildPatch: (cur) => toggleRespiratoryPanelOptionPatch(cur, 'PD-L1 / molecular testing requested'),
      }),
      makeQuickPill({
        id: 'toggle_resp_stains_pending',
        label: 'Stains pending',
        active: Boolean(v.stainsPending),
        values: v,
        buildPatch: (cur) => ({ stainsPending: !cur.stainsPending }),
      }),
    ],
  };

  const funnelSteps = [step1, step2, step3, step4];
  const firstUnsettled = funnelSteps.find((s) => s.state !== 'settled');
  const pendingSummary = [...recSpecial, ...recIhc.slice(0, 4)];
  const nextTest = firstUnsettled
    ? (pendingSummary.length
      ? `${firstUnsettled.title.replace(/^\d+\.\s*/, '')} (${pendingSummary.join(', ')})`
      : firstUnsettled.title.replace(/^\d+\.\s*/, ''))
    : (pendingSummary.length ? `Consider ancillary studies: ${pendingSummary.join(', ')}` : '');

  let headline = `PSC ${pscEntry.roman}: ${pscEntry.name.toUpperCase()}${pscEntry.rom ? ` (ROM ${pscEntry.rom})` : ''}`;
  if (cat === 'Non-diagnostic' && /^Squamous cells only/i.test(v.inadequacyReason || '')) {
    headline = 'PSC I: NON-DIAGNOSTIC \u00b7 ORAL SQUAMOUS ONLY (NO ALVEOLAR MACROPHAGES)';
  } else if (cat === 'Neoplasm') {
    headline = `PSC IV NEOPLASM: ${(v.neoplasmType || 'NEOPLASM').toUpperCase()}`;
  } else if (cat === 'Suspicious for malignancy') {
    headline = `PSC V: SUSPICIOUS FOR ${(v.malignantType || 'MALIGNANCY').toUpperCase()} (ROM ${pscEntry.rom})`;
  } else if (cat === 'Malignant') {
    headline = `PSC VI MALIGNANT: ${(v.malignantType || 'MALIGNANCY').toUpperCase()} (ROM ${pscEntry.rom})`;
  }

  const activeMatrixGroup = respiratoryMatrixGroupForValues(v);
  const discriminatorCards = buildRespiratoryMatrixCards(activeMatrixGroup, v);

  return {
    specimenType: specType,
    isSputum,
    cellBlockCount: cb,
    category: cat,
    pscRoman: pscEntry.roman,
    pscRom: pscEntry.rom || '',
    hasAlveolarMacrophages,
    sputumMissingMacrophagesTrap,
    macrophageNdContradiction,
    pjpMissingGms,
    granulomaMissingZnGms,
    performedIhcCount,
    broadPanelWarning,
    ihcDxDiscordance,
    syncCandidate,
    canSyncIhc,
    pdl1Requested,
    headline,
    funnelSteps,
    activeMatrixGroup,
    discriminatorCards,
    recommendedSpecial: recSpecial,
    recommendedIhc: recIhc,
    recommendedMol: recMol,
    extraReasons: [],
    nextTest,
    derivationBasis: `${specType} \u00b7 PSC ${pscEntry.roman}${pscEntry.rom ? ` (${pscEntry.rom})` : ''}`,
  };
}

export function buildRespiratoryAlgoView(values = {}, drawerState = {}) {
  const v = values || {};
  const d = deriveRespiratoryCytology(v);

  const contextPills = [`PSC ${d.pscRoman}`, d.specimenType];
  if (d.pscRom) contextPills.push(`ROM ${d.pscRom}`);

  const requestedGroup = drawerState?.matrixGroup || drawerState?.matrixFamily || '';
  const activeMatrixGroup = RESPIRATORY_MATRIX_GROUPS.some((g) => g.id === requestedGroup)
    ? requestedGroup
    : d.activeMatrixGroup;
  const matrixCards = activeMatrixGroup === d.activeMatrixGroup
    ? d.discriminatorCards
    : buildRespiratoryMatrixCards(activeMatrixGroup, v);

  const stripPills = [{ text: `PSC ${d.pscRoman}${d.pscRom ? ` (${d.pscRom})` : ''}`, cls: 'cns-grade-pill' }];
  if (d.sputumMissingMacrophagesTrap) stripPills.push({ text: 'No alveolar macrophages', cls: 'cns-grade-pill' });
  if (d.pdl1Requested) stripPills.push({ text: 'PD-L1 & NGS requested', cls: 'cns-grade-pill' });

  const allPending = [...d.recommendedSpecial, ...d.recommendedIhc, ...d.recommendedMol];
  const hasStainHold = d.recommendedSpecial.length > 0 || d.recommendedIhc.length > 0;

  return {
    rawDerivation: d,
    badge: 'WHO / PSC Respiratory Cytology',
    title: RESPIRATORY_MATRIX_GROUPS.find((g) => g.id === activeMatrixGroup)?.title || 'PSC / WHO respiratory cytology funnel',
    contextPills,
    stripAriaLabel: 'WHO Papanicolaou Society respiratory cytology and IASLC cell-block algorithmic summary',
    stripTitle: d.headline,
    stripPills,
    stripNext: d.nextTest ? `Next gate: ${d.nextTest}` : d.derivationBasis,
    handoff: null,
    funnelSteps: d.funnelSteps,
    matrixGroups: RESPIRATORY_MATRIX_GROUPS.map((g) => ({
      id: g.id,
      label: g.label,
      shortLabel: g.shortLabel,
      title: g.title,
      matched: d.activeMatrixGroup === g.id,
    })),
    activeMatrixGroup,
    matrixCards,
    footer: {
      eyebrow: 'Derived WHO / PSC Respiratory Assessment',
      headline: d.headline,
      nextTest: d.nextTest,
      derivationBasis: d.derivationBasis,
      hasOverride: d.canSyncIhc || d.ihcDxDiscordance,
      overrideBadge: d.ihcDxDiscordance ? 'IHC / Dx conflict' : 'Unsynced IASLC IHC',
      clearLabel: 'Sync PSC category & malignantType',
      clearTitle: d.syncCandidate ? `Apply ${d.syncCandidate.label}` : 'Sync cell-block classification',
      clearPatch: d.syncCandidate ? d.syncCandidate.patch : null,
      modeToggle: null,
      holdAction: {
        label: '\u25f7 Queue Hold',
        title: allPending.length
          ? `Put part on Hold and queue respiratory studies (${allPending.join(', ')})`
          : 'All recommended respiratory stains and biomarker studies are already recorded',
        recommendedSpecial: d.recommendedSpecial,
        recommendedIhc: d.recommendedIhc,
        recommendedMol: d.recommendedMol,
        extraReasons: [],
        patchOnHold: hasStainHold ? { stainsPending: true } : {},
      },
    },
  };
}

export function renderRespiratoryAlgoDrawer(container, ctx = {}) {
  const v = ctx.part?.values || {};
  const view = ctx.view || buildRespiratoryAlgoView(v, ctx.drawerState || {});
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

// ---------- Unified 4-Template Dispatch Helpers ----------

export function deriveCytoAlgo(templateId, values = {}) {
  switch (templateId) {
    case 'lymph_node_fna': return deriveLymphNodeFna(values);
    case 'urine_cytology': return deriveUrineCytology(values);
    case 'effusion_cytology': return deriveEffusionCytology(values);
    case 'respiratory_cytology': return deriveRespiratoryCytology(values);
    default: return null;
  }
}

export function buildCytoAlgoView(templateId, values = {}, drawerState = {}) {
  switch (templateId) {
    case 'lymph_node_fna': return buildLymphNodeFnaAlgoView(values, drawerState);
    case 'urine_cytology': return buildUrineAlgoView(values, drawerState);
    case 'effusion_cytology': return buildEffusionAlgoView(values, drawerState);
    case 'respiratory_cytology': return buildRespiratoryAlgoView(values, drawerState);
    default: return null;
  }
}

export function renderCytoAlgoDrawer(templateId, container, ctx = {}) {
  switch (templateId) {
    case 'lymph_node_fna': return renderLymphNodeFnaAlgoDrawer(container, ctx);
    case 'urine_cytology': return renderUrineAlgoDrawer(container, ctx);
    case 'effusion_cytology': return renderEffusionAlgoDrawer(container, ctx);
    case 'respiratory_cytology': return renderRespiratoryAlgoDrawer(container, ctx);
    default: return null;
  }
}
