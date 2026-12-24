// Renal mass biopsy (neoplastic) generator. Pure functions: (part, ctx) -> string.
// Grounded in WHO Classification of Urinary and Male Genital Tumours, 5th edition (2022),
// GUPS 2021 renal mass biopsy recommendations (conservative core-biopsy phrasing for
// low-grade oncocytic / eosinophilic neoplasms), RCPath G099 (V3, Sept 2024), and CAP Kidney 4.3.0.0.
//
// Macroscopy follows liver_lesion_biopsy (uses pasted LIS macro; microscopy + diagnosis + comment only).
// Clinical rules, cut-offs, grading exclusions and pitfalls live in validate() (Checks) only — never in report prose.

import { checks } from './_house.js';

const num = (v) => {
  const n = parseFloat(String(v ?? '').trim());
  return Number.isFinite(n) ? n : null;
};
const stripDot = (s) => String(s || '').trim().replace(/[.;:\s]+$/, '');
const lc1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : '');
const uc1 = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const listJoin = (items) => {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a.join('');
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

// ---------- entity taxonomy ----------

export const DX_CLEAR_CELL = 'Clear cell renal cell carcinoma';
export const DX_PAPILLARY = 'Papillary renal cell carcinoma';
export const DX_CHROMOPHOBE = 'Chromophobe renal cell carcinoma';
export const DX_CCPRCT = 'Clear cell papillary renal cell tumour';
export const DX_MTSCC = 'Mucinous tubular and spindle cell carcinoma';
export const DX_TUBULOCYSTIC = 'Tubulocystic renal cell carcinoma';
export const DX_ESC = 'Eosinophilic solid and cystic renal cell carcinoma';
export const DX_ACD = 'Acquired cystic disease-associated renal cell carcinoma';
export const DX_COLLECTING_DUCT = 'Collecting duct carcinoma';
export const DX_RCC_NOS = 'Renal cell carcinoma, NOS / unclassified';

export const DX_ONCOCYTIC_FAVOUR_ONCO = 'Low-grade oncocytic renal neoplasm, favour renal oncocytoma';
export const DX_ONCOCYTIC_FAVOUR_CH = 'Low-grade oncocytic renal neoplasm, favour chromophobe RCC';
export const DX_ONCOCYTIC_NOS = 'Oncocytic renal neoplasm of low malignant potential, not further classified';
export const DX_ONCOCYTOMA_DEF = 'Renal oncocytoma (definitive)';

export const DX_TFE3 = 'TFE3-rearranged renal cell carcinoma';
export const DX_TFEB = 'TFEB-altered renal cell carcinoma';
export const DX_FH = 'FH-deficient renal cell carcinoma';
export const DX_SDH = 'SDH-deficient renal cell carcinoma';
export const DX_RMC = 'SMARCB1-deficient renal medullary carcinoma';
export const DX_ALK = 'ALK-rearranged renal cell carcinoma';
export const DX_ELOC = 'ELOC-mutated renal cell carcinoma';

export const DX_AML = 'Angiomyolipoma';
export const DX_METANEPHRIC = 'Metanephric adenoma';
export const DX_MEST = 'Mixed epithelial and stromal tumour (MEST)';
export const DX_UROTHELIAL = 'Invasive urothelial carcinoma involving renal parenchyma';
export const DX_METASTASIS = 'Metastatic carcinoma / malignancy';
export const DX_LYMPHOMA = 'Lymphoma / haematolymphoid infiltrate';
export const DX_XGP = 'Xanthogranulomatous pyelonephritis';
export const DX_NON_LESIONAL = 'Non-lesional renal parenchyma only';
export const DX_NECROTIC = 'Necrotic / fibrous tissue only';
export const DX_OTHER = 'Other (specify)';

export const ONCOCYTIC_GUPS = [DX_ONCOCYTIC_FAVOUR_ONCO, DX_ONCOCYTIC_FAVOUR_CH, DX_ONCOCYTIC_NOS];
export const ONCOCYTIC_ALL = [...ONCOCYTIC_GUPS, DX_ONCOCYTOMA_DEF];

export const UNGRADED_ENTITIES = [
  DX_CHROMOPHOBE,
  DX_CCPRCT,
  ...ONCOCYTIC_ALL,
  DX_SDH,
  DX_AML,
  DX_METANEPHRIC,
  DX_MEST,
  DX_UROTHELIAL,
  DX_METASTASIS,
  DX_LYMPHOMA,
  DX_XGP,
  DX_NON_LESIONAL,
  DX_NECROTIC
];

export const GRADED_RCC = [
  DX_CLEAR_CELL,
  DX_PAPILLARY,
  DX_MTSCC,
  DX_TUBULOCYSTIC,
  DX_ESC,
  DX_ACD,
  DX_COLLECTING_DUCT,
  DX_RCC_NOS,
  DX_TFE3,
  DX_TFEB,
  DX_FH,
  DX_RMC,
  DX_ALK,
  DX_ELOC
];

export const RCC_ENTITIES = [
  ...GRADED_RCC,
  DX_CHROMOPHOBE,
  DX_CCPRCT,
  DX_SDH
];

export const NON_NEOPLASTIC = [DX_XGP, DX_NON_LESIONAL, DX_NECROTIC];

export const BENIGN_NO_QUALIFIER = [...ONCOCYTIC_GUPS, DX_NON_LESIONAL, DX_NECROTIC];

export const dxOf = (v) => v?.dx || DX_CLEAR_CELL;
export const isUngraded = (v) => UNGRADED_ENTITIES.includes(dxOf(v));
export const isRcc = (v) => RCC_ENTITIES.includes(dxOf(v));
export const isOncocytic = (v) => ONCOCYTIC_ALL.includes(dxOf(v));
export const isNonDiagnostic = (v) => [DX_NON_LESIONAL, DX_NECROTIC].includes(dxOf(v)) || String(v?.adequacy || '').startsWith('Non-diagnostic');
const qualifierOf = (v) => {
  const dx = dxOf(v);
  if (BENIGN_NO_QUALIFIER.includes(dx) || dx === DX_OTHER) return '';
  const q = v?.qualifier || 'Definitive';
  if (q === 'Favour' || q === 'Suspicious for') return q;
  return '';
};

// ---------- specimen & organ heads ----------

const cleanSite = (v) => {
  let s = String(v?.specimenName || '').trim();
  s = s.replace(/\s*\b(?:left|right)\s+(?:kidney|renal)\b\s*/gi, ' ')
    .replace(/\s*\b(?:kidney|renal)\b\s*/gi, ' ')
    .replace(/\s*\b(?:needle\s+)?(?:core\s+)?biops(?:y|ies)\b\s*/gi, ' ')
    .replace(/^[\s,;:-]+|[\s,;:-]+$/g, '')
    .trim();
  return s;
};

const sideText = (v) => {
  if (v?.side === 'Left') return 'left';
  if (v?.side === 'Right') return 'right';
  return '';
};

const procNoun = (v) => {
  const t = String(v?.biopsyType || 'Needle core biopsy').toLowerCase();
  if (t.includes('ct-guided')) return 'CT-guided core biopsy';
  if (t.includes('ultrasound-guided') || t.includes('us-guided')) return 'ultrasound-guided core biopsy';
  return 'needle core biopsy';
};

export function specimenName(part) {
  const v = part?.values || {};
  const sd = sideText(v);
  const st = cleanSite(v);
  const head = [sd, 'kidney'].filter(Boolean).join(' ');
  const mid = st ? `, ${st}` : '';
  return `${uc1(head)}${mid}, ${procNoun(v)}`;
}

export function organPhrase(part) {
  const v = part?.values || {};
  const sd = sideText(v);
  const st = cleanSite(v);
  const detail = [sd, st].filter(Boolean).join(' ');
  return `KIDNEY${detail ? `, ${detail}` : ''}, ${procNoun(v)}`;
}

function specimenSentence(v) {
  const n = num(v?.cores);
  const cores = n === 1 ? 'a core of renal tissue' : n && n <= 10 ? `${WORDS[n]} cores of renal tissue` : n ? `${n} cores of renal tissue` : 'needle core(s) of renal tissue';
  const len = num(v?.coreLength);
  const lenTxt = len ? ` measuring ${len} mm in ${n === 1 ? 'length' : 'aggregate length'}` : '';
  if (v?.adequacy === 'Limited lesional tissue') {
    return `Sections show ${cores}${lenTxt}, with limited representation of the lesion.`;
  }
  if (v?.adequacy === 'Non-diagnostic — non-lesional renal parenchyma only') {
    return `Sections show ${cores}${lenTxt}, consisting of non-lesional renal parenchyma only.`;
  }
  if (v?.adequacy === 'Non-diagnostic — necrotic / fibrous / blood only') {
    return `Sections show ${cores}${lenTxt}, consisting of necrotic tissue, fibrous tissue and blood only, with no viable lesional epithelium or diagnostic neoplasm identified.`;
  }
  return `Sections show ${cores}${lenTxt}.`;
}

// ---------- immunohistochemistry parser (QMH standard display names) ----------

const STAIN = {
  pax8: 'PAX8', pax2: 'PAX2',
  caix: 'CA-IX', ca9: 'CA-IX', carbonicanhydraseix: 'CA-IX', carbonicanhydrase9: 'CA-IX',
  cd10: 'CD10',
  ck7: 'CK7', k7: 'CK7', cytokeratin7: 'CK7',
  ck20: 'CK20', k20: 'CK20', cytokeratin20: 'CK20',
  amacr: 'AMACR', p504s: 'AMACR', racemase: 'AMACR',
  cd117: 'CD117', ckit: 'CD117', kit: 'CD117',
  gata3: 'GATA3',
  p63: 'p63', p40: 'p40',
  '34betae12': '34betaE12', k903: '34betaE12', hmwck: '34betaE12',
  hmb45: 'HMB45', melana: 'Melan-A', mart1: 'Melan-A',
  sma: 'SMA', actin: 'SMA', smoothmuscleactin: 'SMA',
  cathepsink: 'Cathepsin K', catk: 'Cathepsin K',
  sdhb: 'SDHB', fh: 'FH', fumaratehydratase: 'FH', '2sc': '2SC',
  ini1: 'INI1', smarcb1: 'INI1', baf47: 'INI1',
  smarca4: 'SMARCA4', brg1: 'SMARCA4',
  alk: 'ALK', alk1: 'ALK',
  wt1: 'WT1', cd57: 'CD57', sf1: 'SF1', inhibin: 'Inhibin', inh: 'Inhibin',
  vimentin: 'Vimentin', vim: 'Vimentin',
  ae1ae3: 'AE1/AE3', ae13: 'AE1/AE3', panck: 'AE1/AE3', pancytokeratin: 'AE1/AE3',
  ema: 'EMA', cam52: 'CAM5.2', ck56: 'CK5/6',
  ki67: 'Ki-67', mib1: 'Ki-67',
  synaptophysin: 'Synaptophysin', syn: 'Synaptophysin',
  chromogranin: 'Chromogranin A', chromogranina: 'Chromogranin A', cg: 'Chromogranin A', cga: 'Chromogranin A',
  insm1: 'INSM1',
  cd20: 'CD20', cd3: 'CD3', cd34: 'CD34', cd31: 'CD31', erg: 'ERG', cd68: 'CD68', cd45: 'CD45',
  tfe3: 'TFE3', tfeb: 'TFEB', s100: 'S100', sox10: 'SOX10', desmin: 'Desmin',
  ttf1: 'TTF-1', napsina: 'napsin A', cdx2: 'CDX2', satb2: 'SATB2', er: 'ER', pr: 'PR', nkx31: 'NKX3.1', psa: 'PSA', p53: 'p53'
};

const normStain = (s) => String(s || '').toLowerCase().replace(/β/g, 'beta').replace(/[\s\-–./()]/g, '');
export const stainName = (s) => STAIN[normStain(s)] || stripDot(s);
const knownStain = (s) => normStain(s) in STAIN;

const MARK = /^(.+?)\s*(\+{1,3}|\(\+\)|\+\/-|-ve|\+ve|-|−|–|\b(?:focal(?:ly)?|patchy)(?:\s*(?:\+|positive))?|\bweak(?:ly)?(?:\s*(?:\+|positive))?|\bpositive\b|\bpos\b|\bnegative\b|\bneg\b|\bretained\b|\bintact\b|\blost\b|\bloss\b|\bdeficient\b)(?:\s*(\([^()]*\)))?$/i;
function resultOf(m) {
  const t = String(m || '').toLowerCase();
  if (/^(focal|patchy)/.test(t) || t === '+/-') return 'focal';
  if (/^weak/.test(t) || t === '(+)') return 'weak';
  if (/^(retained|intact)$/.test(t)) return 'retained';
  if (/^(lost|loss|deficient)$/.test(t)) return 'lost';
  if (/^(-|−|–|-ve|neg|negative)$/.test(t)) return 'neg';
  return 'pos';
}
const GROUP = /^(positive|pos|negative|neg|focal(?:ly)?\s+positive|weak(?:ly)?\s+positive|retained|lost)\s*(?:for\b|:)?\s*(.+)$/i;
const KI67 = /^ki-?67\D{0,12}?(\d+(?:\.\d+)?)\s*%?$/i;

export function parseIhc(text) {
  const results = [];
  const unparsed = [];
  let ki67 = null;
  const src = String(text || '').trim().replace(/\.\s*$/, '');
  if (!src) return { results, unparsed, ki67 };
  for (const seg of src.split(/\s*;\s*/).filter(Boolean)) {
    const g = GROUP.exec(seg);
    if (g && !MARK.test(seg.split(/\s*,\s*/)[0])) {
      for (const name of g[2].split(/\s*,\s*|\s+and\s+/).filter(Boolean)) {
        results.push({ name: stainName(name), result: resultOf(g[1].split(/\s+/)[0]), note: '' });
      }
      continue;
    }
    let pending = [];
    for (const tok of seg.split(/\s*,\s*|\s+and\s+/).map((t) => t.trim()).filter(Boolean)) {
      const k = KI67.exec(tok);
      if (k) { ki67 = parseFloat(k[1]); continue; }
      const m = MARK.exec(tok);
      if (m) {
        const result = resultOf(m[2]);
        for (const p of pending) results.push({ name: stainName(p), result, note: '' });
        pending = [];
        results.push({ name: stainName(m[1]), result, note: m[3] || '' });
      } else if (knownStain(tok)) pending.push(tok);
      else unparsed.push(tok);
    }
    unparsed.push(...pending);
  }
  const seen = new Set();
  return { results: results.filter((r) => (seen.has(r.name) ? false : seen.add(r.name))), unparsed, ki67 };
}

function structuredStains(v) {
  const out = [];
  const push = (name, val, map) => {
    if (!val || val === 'Not done') return;
    if (map && map[val]) out.push({ name, result: map[val][0], note: map[val][1] || '' });
  };
  const stdPos = {
    'Positive (diffuse)': ['pos', 'diffuse'],
    'Positive (membranous)': ['pos', 'membranous'],
    Positive: ['pos', ''],
    'Positive (focal)': ['focal', ''],
    'Positive (focal / scattered)': ['focal', 'scattered'],
    Focal: ['focal', ''],
    'Focal / patchy': ['focal', 'patchy'],
    Negative: ['neg', '']
  };
  const caixMap = {
    'Diffuse membranous (box-like)': ['pos', 'diffuse box-like membranous'],
    'Cup-shaped (luminal-sparing)': ['pos', 'cup-shaped, luminal-sparing'],
    'Focal / patchy': ['focal', 'patchy'],
    Negative: ['neg', '']
  };
  const intMap = {
    'Retained (intact)': ['retained', ''],
    'Lost (deficient)': ['lost', '']
  };
  push('PAX8', v?.pax8, stdPos);
  push('CA-IX', v?.caix, caixMap);
  push('CK7', v?.ck7, stdPos);
  push('CD10', v?.cd10, stdPos);
  push('AMACR', v?.amacr, stdPos);
  push('CD117', v?.cd117, stdPos);
  push('GATA3', v?.gata3, stdPos);
  push('p63', v?.p63, stdPos);
  push('HMB45', v?.hmb45, stdPos);
  push('Melan-A', v?.melanA, stdPos);
  push('Cathepsin K', v?.cathepsinK, stdPos);
  push('SDHB', v?.sdhb, intMap);
  push('FH', v?.fh, intMap);
  push('INI1', v?.ini1, intMap);
  push('ALK', v?.alk, stdPos);
  return out;
}

export function allIhcResults(v) {
  const base = structuredStains(v);
  const parsed = parseIhc(v?.ihc);
  const seen = new Set(base.map((x) => x.name));
  for (const r of parsed.results) {
    if (!seen.has(r.name)) { base.push(r); seen.add(r.name); }
  }
  return { results: base, unparsed: parsed.unparsed, ki67: parsed.ki67 };
}

export function resultFor(v, name) {
  const hit = allIhcResults(v).results.find((x) => x.name === name);
  return hit ? hit.result : null;
}

const isPos = (v, ...names) => names.some((n) => ['pos', 'focal', 'weak'].includes(resultFor(v, n)));
const isNeg = (v, ...names) => names.some((n) => resultFor(v, n) === 'neg');
const isLost = (v, ...names) => names.some((n) => resultFor(v, n) === 'lost');

function ihcSentence(v) {
  const { results, unparsed, ki67 } = allIhcResults(v);
  const pos = [];
  const focal = [];
  const weak = [];
  const neg = [];
  const retained = [];
  const lost = [];
  for (const r of results) {
    const label = r.note ? `${r.name} (${r.note})` : r.name;
    if (r.result === 'pos') pos.push(label);
    else if (r.result === 'focal') focal.push(label);
    else if (r.result === 'weak') weak.push(label);
    else if (r.result === 'neg') neg.push(label);
    else if (r.result === 'retained') retained.push(label);
    else if (r.result === 'lost') lost.push(label);
  }
  const react = [];
  if (pos.length) react.push(`positive for ${listJoin(pos)}`);
  if (focal.length) react.push(`focally positive for ${listJoin(focal)}`);
  if (weak.length) react.push(`weakly positive for ${listJoin(weak)}`);
  if (neg.length) react.push(`negative for ${listJoin(neg)}`);
  const intact = [];
  if (retained.length) intact.push(`retained expression of ${listJoin(retained)}`);
  if (lost.length) intact.push(`loss of ${listJoin(lost)}`);
  const parts = [];
  if (react.length || intact.length) {
    let sentence = 'On immunohistochemistry, the lesional cells';
    if (react.length && intact.length) {
      sentence += ` are ${listJoin(react)}, and show ${listJoin(intact)}`;
    } else if (react.length) {
      sentence += ` are ${listJoin(react)}`;
    } else {
      sentence += ` show ${listJoin(intact)}`;
    }
    if (ki67 !== null) sentence += `, with a Ki-67 labelling index of approximately ${ki67}%`;
    parts.push(`${sentence}.`);
  } else if (ki67 !== null) {
    parts.push(`On immunohistochemistry, the Ki-67 labelling index is approximately ${ki67}%.`);
  }
  if (unparsed.length) parts.push(`${unparsed.map(stripDot).filter(Boolean).join('; ')}.`);
  return parts.join(' ');
}

// ---------- microscopy prose ----------

const ARCH_PROSE = {
  'Nested / alveolar': 'nested / alveolar',
  'Papillary / tubulopapillary': 'papillary / tubulopapillary',
  'Solid / sheets': 'solid',
  'Tubular / microcystic': 'tubular / microcystic',
  Cystic: 'cystic',
  'Trabecular / acinar': 'trabecular / acinar',
  'Spindled / fascicular': 'spindled',
  'Desmoplastic infiltrative': 'infiltrative (desmoplastic)'
};

const CYTO_PROSE = {
  Clear: 'abundant clear cytoplasm',
  'Eosinophilic / oncocytic': 'abundant eosinophilic granular cytoplasm',
  'Mixed clear and eosinophilic': 'mixed clear and eosinophilic cytoplasm',
  'Basophilic / scant': 'scant basophilic cytoplasm',
  'Vacuolated / flocculent': 'vacuolated flocculent eosinophilic cytoplasm',
  'Pale with plant-like cell borders': 'pale polygonal cytoplasm with prominent plant-like cell borders'
};

const ENTITY_MICRO = {
  [DX_CLEAR_CELL]: (v) => `The tumour is composed of nests and alveoli of polygonal epithelial cells with clear cytoplasm, separated by a delicate branching capillary network.${v?.grade && v.grade.startsWith('WHO/ISUP') ? ` The nuclei correspond to ${v.grade}.` : ''}`,
  [DX_PAPILLARY]: (v) => `The tumour shows papillary and tubulopapillary architecture lined by cuboidal to columnar epithelial cells over fibrovascular cores.${v?.grade && v.grade.startsWith('WHO/ISUP') ? ` The nuclei correspond to ${v.grade}.` : ''}`,
  [DX_CHROMOPHOBE]: (v) => v?.chromophobeVariant === 'Eosinophilic'
    ? 'The tumour shows sheets and nests of polygonal cells with abundant eosinophilic cytoplasm, perinuclear haloes and irregular wrinkled (raisinoid) nuclei with occasional binucleation.'
    : 'The tumour shows sheets and nests of large polygonal cells with pale reticulated cytoplasm, prominent plant-like cell membranes, perinuclear haloes and irregular wrinkled (raisinoid) nuclei with frequent binucleation.',
  [DX_CCPRCT]: () => 'The tumour comprises tubules, nests and small papillae lined by low-grade cells with clear cytoplasm and small round nuclei aligned away from the basement membrane (reverse nuclear polarity).',
  [DX_MTSCC]: () => 'The tumour shows elongated branching tubules, cords and bland spindled cells set within a pale basophilic mucinous stroma.',
  [DX_TUBULOCYSTIC]: () => 'The tumour comprises variably sized tightly packed tubules and small cysts lined by a single layer of cuboidal to hobnail cells with eosinophilic cytoplasm and prominent nucleoli.',
  [DX_ESC]: () => 'The tumour shows solid nests and microcysts of polygonal cells with voluminous eosinophilic cytoplasm containing coarse basophilic stippling and round-to-oval nuclei with prominent nucleoli.',
  [DX_ACD]: () => 'The tumour shows cribriform and microcystic architecture with eosinophilic cells and abundant intracytoplasmic and intraluminal calcium oxalate crystals.',
  [DX_COLLECTING_DUCT]: () => 'The tumour consists of high-grade infiltrative tubules and irregular cords eliciting a prominent desmoplastic stromal reaction.',
  [DX_RCC_NOS]: () => 'The tumour shows a renal epithelial neoplasm that does not readily fit a specific defined subtype on the submitted core biopsy.',
  [DX_ONCOCYTIC_FAVOUR_ONCO]: () => 'The lesion shows nests and acini of uniform polygonal cells with abundant granular eosinophilic cytoplasm and round regular nuclei with central small nucleoli, set in loose oedematous to hyalinised stroma. No significant nuclear pleomorphism, necrosis or conspicuous mitotic activity is identified.',
  [DX_ONCOCYTIC_FAVOUR_CH]: () => 'The lesion shows sheets and nests of eosinophilic polygonal cells with perinuclear clearing and mildly irregular wrinkled nuclei. No necrosis or sarcomatoid change is seen.',
  [DX_ONCOCYTIC_NOS]: () => 'The lesion shows a low-grade oncocytic / eosinophilic renal epithelial neoplasm with overlapping morphological features on the limited core biopsy. No necrosis or high-grade cytological atypia is identified.',
  [DX_ONCOCYTOMA_DEF]: () => 'The lesion shows nested and acinar aggregates of uniform polygonal cells with abundant granular eosinophilic cytoplasm and regular round nuclei with inconspicuous nucleoli, set in oedematous to hyalinised stroma.',
  [DX_TFE3]: () => 'The tumour shows papillary and nested architecture composed of voluminous clear to eosinophilic epithelioid cells with prominent nucleoli and scattered psammoma bodies.',
  [DX_TFEB]: () => 'The tumour shows nests of epithelioid cells with clear to eosinophilic cytoplasm, accompanied by smaller cells clustered around hyaline basement membrane-like material.',
  [DX_FH]: () => 'The tumour shows mixed papillary, tubulocystic and solid architecture with high-grade nuclei displaying prominent cherry-red viral-inclusion-like nucleoli surrounded by perinuclear haloes.',
  [DX_SDH]: () => 'The tumour comprises solid sheets and nests of uniform eosinophilic cells with flocculent vacuolated cytoplasm containing pale eosinophilic intracytoplasmic inclusions and bland round nuclei.',
  [DX_RMC]: () => 'The tumour shows an infiltrative high-grade reticular, cribriform and solid proliferation of markedly atypical cells in a desmoplastic stroma with prominent neutrophilic inflammation.',
  [DX_ALK]: () => 'The tumour shows solid, papillary and mucinous architecture with eosinophilic to vacuolated cells and eccentric nuclei.',
  [DX_ELOC]: () => 'The tumour shows nests of clear cells divided into lobules by prominent fibromuscular stromal bands.',
  [DX_AML]: (v) => {
    if (v?.amlVariant === 'Fat-poor') return 'The lesion consists predominantly of fascicles and sheets of bland spindled to epithelioid smooth muscle cells around thick-walled dysplastic blood vessels, with minimal or absent mature adipose tissue.';
    if (v?.amlVariant === 'Epithelioid') return 'The lesion is composed predominantly of sheets and nests of atypical polygonal epithelioid cells with abundant granular eosinophilic to clear cytoplasm and enlarged nuclei with prominent nucleoli.';
    return 'The lesion comprises a triphasic proliferation of mature adipose tissue, sheets and fascicles of bland spindled smooth muscle cells radiating around thick-walled dysplastic blood vessels.';
  },
  [DX_METANEPHRIC]: () => 'The lesion consists of tightly packed small uniform tubules and abortive glomeruloid structures lined by bland embryonal-appearing cells with scant basophilic cytoplasm, inconspicuous nucleoli and psammoma bodies.',
  [DX_MEST]: () => 'The lesion shows a biphasic proliferation of benign epithelial glands and small cysts embedded in a cellular spindled ovarian-type stroma.',
  [DX_UROTHELIAL]: () => 'The core shows infiltrative nests, cords and sheets of high-grade pleomorphic urothelial cells invading the renal parenchyma within a desmoplastic stroma.',
  [DX_METASTASIS]: (v) => `The core is infiltrated by a malignant neoplasm${v?.primarySite && v.primarySite !== 'Not specified' ? ` with features ${v.primaryBasis === 'Consistent with' ? 'consistent with' : v.primaryBasis === 'Favour' ? 'favouring' : 'in keeping with'} a ${lc1(v.primarySite)} primary` : ' showing morphological and immunohistochemical features of a metastatic neoplasm'}.`,
  [DX_LYMPHOMA]: () => 'The renal core is infiltrated by a dense atypical lymphoid proliferation effacing the normal renal architecture.',
  [DX_XGP]: () => 'Sections show sheets of lipid-laden foamy macrophages, lymphocytes, plasma cells and neutrophils replacing the renal parenchyma, with no evidence of epithelial malignancy.',
  [DX_NON_LESIONAL]: () => 'No definite neoplastic or mass-forming lesion is represented in the submitted levels.',
  [DX_NECROTIC]: () => 'No viable neoplastic epithelium is identified for definitive classification.',
  [DX_OTHER]: () => 'Sections show a renal mass lesion as detailed below.'
};

function morphologyDetailSentence(v) {
  const dx = dxOf(v);
  if ([DX_NON_LESIONAL, DX_NECROTIC, DX_XGP].includes(dx)) return '';
  const arch = arr(v?.architecture).map((a) => ARCH_PROSE[a] || lc1(a));
  const cyto = CYTO_PROSE[v?.cytoplasm] || '';
  const bits = [];
  if (arch.length) bits.push(`${listJoin(arch)} architecture`);
  if (cyto) bits.push(cyto);
  if (!bits.length) return '';
  return `The lesion displays ${bits.join(' and ')}.`;
}

function highRiskSentence(v) {
  if (NON_NEOPLASTIC.includes(dxOf(v))) return '';
  const out = [];
  if (v?.sarcomatoid === 'Present') out.push('Sarcomatoid differentiation is present.');
  if (v?.rhabdoid === 'Present') out.push('Rhabdoid differentiation is present.');
  if (v?.necrosis === 'Present') out.push('Tumour necrosis is identified.');
  if (v?.lvi === 'Present') out.push('Lymphovascular invasion is present.');
  if (v?.perinephricFat === 'Involved') out.push('Involvement of perinephric adipose tissue is noted.');
  else if (v?.perinephricFat === 'Not involved') out.push('Sampled perinephric adipose tissue is free of tumour.');
  return out.join(' ');
}

function backgroundSentence(v) {
  const bg = v?.backgroundKidney;
  if (!bg || bg === 'Not sampled') return '';
  if (bg === 'Unremarkable renal parenchyma') return 'The sampled non-lesional renal parenchyma is unremarkable.';
  return `The sampled non-lesional renal parenchyma shows ${lc1(bg)}.`;
}

export function microscopy(part) {
  const v = part?.values || {};
  const dx = dxOf(v);
  const sentences = [specimenSentence(v)];

  const baseFn = ENTITY_MICRO[dx];
  if (baseFn) sentences.push(baseFn(v));
  const detail = morphologyDetailSentence(v);
  // Avoid repeating generic morphology if user hasn't picked anything contradictory
  if (detail && ![DX_ONCOCYTOMA_DEF, DX_ONCOCYTIC_FAVOUR_ONCO].includes(dx)) sentences.push(detail);
  else if (detail && arr(v?.architecture).length) sentences.push(detail);

  const hr = highRiskSentence(v);
  if (hr) sentences.push(hr);

  const ihc = ihcSentence(v);
  if (ihc) sentences.push(ihc);

  const mol = stripDot(v?.molecular);
  if (mol) sentences.push(`Molecular / ancillary findings: ${mol}.`);

  const bg = backgroundSentence(v);
  if (bg) sentences.push(bg);

  const notes = stripDot(v?.additionalNotes);
  if (notes) sentences.push(`${uc1(notes)}.`);

  return `(${part.label}) ${sentences.filter(Boolean).join(' ')}`;
}

// ---------- diagnosis line ----------

function entityDxHead(v) {
  const dx = dxOf(v);
  if (dx === DX_OTHER) return (stripDot(v?.dxOther) || 'RENAL MASS LESION (SPECIFY)').toUpperCase();
  if (dx === DX_ONCOCYTOMA_DEF) return 'RENAL ONCOCYTOMA';
  if (dx === DX_ONCOCYTIC_FAVOUR_ONCO) return 'LOW-GRADE ONCOCYTIC RENAL NEOPLASM, FAVOUR RENAL ONCOCYTOMA';
  if (dx === DX_ONCOCYTIC_FAVOUR_CH) return 'LOW-GRADE ONCOCYTIC RENAL NEOPLASM, FAVOUR CHROMOPHOBE RENAL CELL CARCINOMA';
  if (dx === DX_ONCOCYTIC_NOS) return 'ONCOCYTIC RENAL NEOPLASM OF LOW MALIGNANT POTENTIAL, NOT FURTHER CLASSIFIED';
  if (dx === DX_CHROMOPHOBE) {
    return v?.chromophobeVariant === 'Eosinophilic'
      ? 'CHROMOPHOBE RENAL CELL CARCINOMA, eosinophilic variant'
      : 'CHROMOPHOBE RENAL CELL CARCINOMA';
  }
  if (dx === DX_AML) {
    if (v?.amlVariant === 'Fat-poor') return 'ANGIOMYOLIPOMA, fat-poor variant';
    if (v?.amlVariant === 'Epithelioid') return 'EPITHELIOID ANGIOMYOLIPOMA';
    return 'ANGIOMYOLIPOMA';
  }
  if (dx === DX_METASTASIS) {
    const site = v?.primarySite && v.primarySite !== 'Not specified' ? lc1(v.primarySite) : '';
    const basis = v?.primaryBasis === 'Consistent with' ? 'consistent with' : v?.primaryBasis === 'Favour' ? 'favour' : 'in keeping with';
    return site ? `METASTATIC MALIGNANCY, ${basis} ${site} primary` : 'METASTATIC MALIGNANCY (see microscopic description)';
  }
  if (dx === DX_NON_LESIONAL) return 'NON-LESIONAL RENAL PARENCHYMA ONLY (NON-DIAGNOSTIC FOR MASS LESION)';
  if (dx === DX_NECROTIC) return 'NECROTIC / FIBROUS TISSUE ONLY (NON-DIAGNOSTIC)';
  if (dx === DX_LYMPHOMA) return 'ATYPICAL LYMPHOID INFILTRATE; lymphoma work-up to follow';
  return dx.toUpperCase();
}

export function diagnosis(part) {
  const v = part?.values || {};
  const dx = dxOf(v);
  const q = qualifierOf(v);
  let head = entityDxHead(v);
  if (q === 'Favour') head = `FAVOUR ${head}`;
  else if (q === 'Suspicious for') head = `Suspicious for ${head}`;

  const extras = [];
  if (!isUngraded(v) && v?.grade && v.grade.startsWith('WHO/ISUP')) {
    extras.push(v.grade);
  } else if (!isUngraded(v) && v?.grade === 'Cannot be assessed (limited core)') {
    extras.push('grade cannot be assessed on this limited core');
  }
  if (v?.sarcomatoid === 'Present') extras.push('with sarcomatoid differentiation');
  if (v?.rhabdoid === 'Present') extras.push('with rhabdoid differentiation');
  if (v?.necrosis === 'Present') extras.push('with tumour necrosis');

  const seeComment = [...ONCOCYTIC_ALL, DX_FH, DX_SDH, DX_RMC, DX_NON_LESIONAL, DX_NECROTIC, DX_LYMPHOMA].includes(dx);
  const tail = extras.length ? `, ${extras.join(', ')}` : '';
  const suffix = seeComment && !/see comment|work-up/i.test(head) ? '; see comment' : '';
  return `(${part.label}) ${organPhrase(part)} - ${head}${tail}${suffix}`;
}

// ---------- flags for auto-suggested snippets ----------

export function flags(parts) {
  const out = [];
  const list = (parts || []).map((p) => p?.values || {});
  if (list.some((v) => isOncocytic(v))) out.push('oncocyticCaveat');
  if (list.some((v) => [DX_FH, DX_SDH, DX_ONCOCYTIC_NOS].includes(dxOf(v)) || isLost(v, 'FH', 'SDHB'))) out.push('hereditaryCounsel');
  if (list.some((v) => dxOf(v) === DX_RMC || isLost(v, 'INI1'))) out.push('rmcSickle');
  if (list.some((v) => isNonDiagnostic(v))) out.push('nonDiagnostic');
  if (list.some((v) => dxOf(v) === DX_LYMPHOMA)) out.push('lymphomaWorkup');
  return out;
}

// ---------- Checks (never printed in report prose) ----------

export function validate(part) {
  const v = part?.values || {};
  const dx = dxOf(v);
  const { out, warn, at } = checks();
  const info = (m, f) => at('info', m, f);

  if (isUngraded(v) && v?.grade && v.grade.startsWith('WHO/ISUP')) {
    warn(`${dx} is NOT assigned a WHO/ISUP nucleolar grade; set Grade to "Not applicable".`, 'grade');
  }
  if ((v?.sarcomatoid === 'Present' || v?.rhabdoid === 'Present') && v?.grade !== 'WHO/ISUP grade 4' && !isUngraded(v)) {
    warn('Sarcomatoid or rhabdoid differentiation automatically confers WHO/ISUP grade 4.', 'grade');
  }
  if (v?.caix === 'Cup-shaped (luminal-sparing)' && dx === DX_CLEAR_CELL) {
    warn('Cup-shaped (luminal-sparing) CA-IX suggests clear cell papillary renal cell tumour (CCPRCT) rather than clear cell RCC — check diffuse CK7, GATA3 and 34betaE12.', 'caix');
  }
  if (isNeg(v, 'PAX8') && isPos(v, 'GATA3', 'p63') && isRcc(v)) {
    warn('PAX8 negative with GATA3/p63 positivity favours invasive urothelial carcinoma involving the renal parenchyma rather than primary RCC.', 'pax8');
  }
  if (isNeg(v, 'PAX8') && isPos(v, 'HMB45', 'Melan-A') && isRcc(v)) {
    warn('PAX8 negative with HMB45/Melan-A positivity suggests angiomyolipoma (fat-poor or epithelioid variant) rather than RCC.', 'pax8');
  }
  if (isNeg(v, 'PAX8') && isPos(v, 'SF1', 'Inhibin') && isRcc(v)) {
    warn('PAX8 negative with SF1/Inhibin positivity raises the possibility of an adrenal cortical neoplasm mimic.', 'pax8');
  }
  if (isLost(v, 'SDHB') && dx !== DX_SDH) {
    warn('SDHB expression is lost — consider SDH-deficient RCC and germline genetic evaluation.', 'sdhb');
  }
  if (isLost(v, 'FH') && dx !== DX_FH) {
    warn('FH expression is lost — consider FH-deficient RCC (2SC IHC and HLRCC hereditary correlation).', 'fh');
  }
  if (isLost(v, 'INI1') && dx !== DX_RMC) {
    warn('INI1 (SMARCB1) expression is lost — consider SMARCB1-deficient renal medullary carcinoma and correlate with sickle cell trait / haemoglobinopathy status.', 'ini1');
  }
  if (dx === DX_ONCOCYTOMA_DEF) {
    warn('GUPS 2021 recommends conservative phrasing ("Low-grade oncocytic renal neoplasm, favour renal oncocytoma") on needle core biopsies because sampling cannot exclude chromophobe RCC or hybrid oncocytic/chromophobe tumour elsewhere in the mass.', 'dx');
  }
  if (dx === DX_AML && v?.amlVariant === 'Epithelioid') {
    info('Epithelioid angiomyolipoma carries malignant potential; consider noting atypia, mitoses and necrosis on resection.', 'amlVariant');
  }
  if (dx === DX_XGP) {
    info('Confirm AE1/AE3 negative, PAX8 negative and CD68 positive to exclude a clear cell RCC mimic on needle core biopsy.', 'dx');
  }
  if (isNonDiagnostic(v)) {
    info('Non-diagnostic core biopsy: request deeper H&E levels and correlate with radiological targeting.', 'adequacy');
  }
  if (parseIhc(v?.ihc).unparsed.length) {
    info(`Unparsed stain text kept verbatim: ${parseIhc(v.ihc).unparsed.join('; ')}.`, 'ihc');
  }
  return out;
}

// ---------- UPGRADE_TO hand-off -> kidney_carcinoma ----------

const HIST_TYPE_MAP = {
  [DX_CLEAR_CELL]: 'Clear cell renal cell carcinoma',
  [DX_PAPILLARY]: 'Papillary renal cell carcinoma',
  [DX_CHROMOPHOBE]: 'Chromophobe renal cell carcinoma',
  [DX_CCPRCT]: 'Clear cell papillary renal cell tumour',
  [DX_MTSCC]: 'Mucinous tubular and spindle cell carcinoma',
  [DX_TUBULOCYSTIC]: 'Tubulocystic renal cell carcinoma',
  [DX_ESC]: 'Eosinophilic solid and cystic renal cell carcinoma',
  [DX_ACD]: 'Acquired cystic disease-associated renal cell carcinoma',
  [DX_COLLECTING_DUCT]: 'Collecting duct carcinoma',
  [DX_RCC_NOS]: 'Renal cell carcinoma, NOS',
  [DX_TFE3]: 'TFE3-rearranged renal cell carcinoma',
  [DX_TFEB]: 'TFEB-altered renal cell carcinoma',
  [DX_FH]: 'FH-deficient renal cell carcinoma',
  [DX_SDH]: 'SDH-deficient renal cell carcinoma',
  [DX_ALK]: 'ALK-rearranged renal cell carcinoma',
  [DX_ELOC]: 'ELOC-mutated renal cell carcinoma',
  [DX_RMC]: 'SMARCB1-deficient renal medullary carcinoma'
};

export const UPGRADE_TO = {
  to: 'kidney_carcinoma',
  label: 'Upgrade to Kidney Ca resection synoptic',
  when: (v) => isRcc(v),
  map: (v) => {
    const out = {};
    if (v?.side === 'Left' || v?.side === 'Right') out.laterality = v.side;
    if (HIST_TYPE_MAP[dxOf(v)]) out.histType = HIST_TYPE_MAP[dxOf(v)];
    if (v?.grade === 'WHO/ISUP grade 1') out.grade = 'G1: Nucleoli absent or inconspicuous and basophilic at 400x magnification';
    else if (v?.grade === 'WHO/ISUP grade 2') out.grade = 'G2: Nucleoli conspicuous and eosinophilic at 400x magnification, visible but not prominent at 100x magnification';
    else if (v?.grade === 'WHO/ISUP grade 3') out.grade = 'G3: Nucleoli conspicuous and eosinophilic at 100x magnification';
    else if (v?.grade === 'WHO/ISUP grade 4') out.grade = 'G4: Extreme nuclear pleomorphism, multinucleate giant cells, and/or rhabdoid and/or sarcomatoid differentiation';
    if (v?.sarcomatoid === 'Present') out.sarcomatoid = 'Present';
    if (v?.rhabdoid === 'Present') out.rhabdoid = 'Present';
    if (v?.necrosis === 'Present') out.necrosis = 'Present';
    return out;
  }
};

export default { specimenName, organPhrase, microscopy, diagnosis, flags, validate, UPGRADE_TO };
