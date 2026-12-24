// Dedicated pure cytology generator for Pancreaticobiliary EUS-FNA & Bile Duct Brushing
// (`schemas/pancreas_biliary_fna.json`), grounded in the WHO Reporting System for
// Pancreaticobiliary Cytopathology (1st edition, 2022/2023, Categories I-VII).
//
// House style invariants:
// - Preparations counted in macro and opening microscopy sentence.
// - Single-paragraph microscopy joining preparations, adequacy, cytomorphology, cyst-fluid
//   chemistry / molecular findings (when recorded, without printing textbook cut-offs),
//   cell-block IHC / Ki-67, ancillary free text, and closing category interpretation.
// - Diagnosis line: "(A) ORGAN, site, procedure - DIAGNOSIS (WHO Pancreaticobiliary: <Category>)".
// - ROM and management advice strictly in schema snippets (COMMENT block); clinical cut-offs
//   and reclassification guardrails strictly in Checks (validate).

const lower1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const collapseWs = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const stripDot = (s) => collapseWs(s).replace(/\.$/, '');
const num = (x) => {
  const s = String(x ?? '').trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const plural = (n, one, many) => (n === 1 ? one : many || `${one}s`);
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const words = (n) => (n >= 0 && n <= 10 ? WORDS[n] : String(n));
const joinList = (items) => {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a.join('');
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);

const ARTICLE_NOUNS = /(nodule|cyst|adenoma|cystadenoma|tumour|neoplasm|spleen|pseudocyst|lesion|malignancy|process)$/i;
const withArticle = (s) => {
  const t = stripDot(s);
  if (!t) return t;
  const lead = t.split(/[,;(]/)[0].trim();
  if (!ARTICLE_NOUNS.test(lead) || /^(a|an|the)\s/i.test(t)) return lower1(t);
  return `${/^[aeiou]/i.test(t) ? 'an' : 'a'} ${lower1(t)}`;
};

export const WHO_PB = Object.freeze({
  'I. Insufficient / inadequate / non-diagnostic': {
    roman: 'I',
    tag: 'Non-diagnostic',
    name: 'Insufficient / inadequate / non-diagnostic',
    rom: '5-25%',
  },
  'II. Benign / negative for malignancy': {
    roman: 'II',
    tag: 'Benign',
    name: 'Benign / negative for malignancy',
    rom: '<5%',
  },
  'III. Atypical': {
    roman: 'III',
    tag: 'Atypical',
    name: 'Atypical',
    rom: '30-40%',
  },
  'IV. Pancreaticobiliary neoplasm, low-risk / low-grade (PaN-low)': {
    roman: 'IV',
    tag: 'PaN-low',
    name: 'Pancreaticobiliary neoplasm, low-risk / low-grade',
    rom: '5-20%',
  },
  'V. Pancreaticobiliary neoplasm, high-risk / high-grade (PaN-high)': {
    roman: 'V',
    tag: 'PaN-high',
    name: 'Pancreaticobiliary neoplasm, high-risk / high-grade',
    rom: '60-95%',
  },
  'VI. Suspicious for malignancy': {
    roman: 'VI',
    tag: 'Suspicious for malignancy',
    name: 'Suspicious for malignancy',
    rom: '80-95%',
  },
  'VII. Malignant': {
    roman: 'VII',
    tag: 'Malignant',
    name: 'Malignant',
    rom: '97-100%',
  },
});

const DEFAULT_CATEGORY = 'II. Benign / negative for malignancy';

function isCystic(v = {}) {
  return v.lesionType === 'Cystic lesion' || v.specimenType === 'Pancreatic cyst fluid (EUS-FNA)';
}

function isBrushing(v = {}) {
  return v.specimenType === 'Bile duct brushing' || v.specimenType === 'Pancreatic duct brushing';
}

function organLead(v = {}) {
  const t = v.specimenType || 'Pancreas EUS-FNA';
  if (t === 'Bile duct brushing') return 'Bile duct';
  if (t === 'Pancreatic duct brushing') return 'Pancreatic duct';
  return 'Pancreas';
}

function siteText(v = {}) {
  const t = v.specimenType || 'Pancreas EUS-FNA';
  const s = stripDot(v.specimenName);
  if (t === 'Pancreatic cyst fluid (EUS-FNA)') {
    if (!s) return 'cyst fluid';
    if (/\bcyst\b/i.test(s)) return s;
    return `${s}, cyst fluid`;
  }
  return s;
}

function procedureText(v = {}) {
  const t = v.specimenType || 'Pancreas EUS-FNA';
  if (t === 'Bile duct brushing' || t === 'Pancreatic duct brushing') return 'brushing';
  if (t === 'Pancreas FNA') return 'fine needle aspiration';
  return 'EUS-FNA';
}

// "Pancreas, head mass, EUS-FNA" / "Bile duct, common bile duct, brushing"
export function specimenName(part) {
  const v = part?.values || {};
  return [organLead(v), siteText(v), procedureText(v)].filter(Boolean).join(', ');
}

function prepCounts(v = {}) {
  const air = num(v.smearsAir) || 0;
  const alc = num(v.smearsAlc) || 0;
  const lbc = v.lbc ? 1 : 0;
  const cs = num(v.cytospin) || 0;
  const cb = num(v.cellBlock) || 0;
  return { air, alc, smears: air + alc, lbc, cs, cb };
}

function prepSubject(v = {}) {
  const c = prepCounts(v);
  const parts = [];
  if (c.smears) parts.push(`smears (${c.smears} ${plural(c.smears, 'slide')})`);
  if (c.lbc) parts.push('liquid-based preparation (1 slide)');
  if (c.cs) parts.push(`cytospin (${c.cs} ${plural(c.cs, 'slide')})`);
  if (c.cb) parts.push(`cell block (${c.cb} ${plural(c.cb, 'slide')})`);
  if (!parts.length) return 'The preparations';
  return `The ${joinList(parts)}`;
}

function prepVerb(v = {}) {
  const c = prepCounts(v);
  const groups = (c.smears ? 1 : 0) + (c.lbc ? 1 : 0) + (c.cs ? 1 : 0) + (c.cb ? 1 : 0);
  if (groups === 1 && c.smears === 0) return { are: 'is', shows: 'shows' };
  return { are: 'are', shows: 'show' };
}

function cleanRinseAppearance(rinse) {
  const r = stripDot(rinse);
  if (!r || r === 'None') return '';
  if (r === 'Brown (cyst fluid)') return 'brown';
  return lower1(r);
}

export function macro(part, ctx) {
  if (ctx?.options && ctx.options.macro === false) return '';
  const v = part?.values || {};
  const c = prepCounts(v);
  const vol = stripDot(v.fluidVolume);
  const isCystFluidSpec = v.specimenType === 'Pancreatic cyst fluid (EUS-FNA)' || (isCystic(v) && Boolean(vol));

  if (isCystFluidSpec) {
    const app = cleanRinseAppearance(v.rinse);
    const fluidNoun = app ? `${app} cyst fluid` : 'cyst fluid';
    const recv = vol
      ? `Received is ${/\bml\b/i.test(vol) ? vol : `${vol} ml`} of ${fluidNoun}`
      : `Received is a sample of ${fluidNoun}`;
    const proc = [];
    if (c.smears) proc.push(`direct smears (${c.smears} ${plural(c.smears, 'slide')})`);
    if (c.lbc) proc.push('one liquid-based slide');
    if (c.cs) proc.push(`cytospin (${c.cs} ${plural(c.cs, 'slide')})`);
    if (c.cb) proc.push(`cell block (${c.cb} ${plural(c.cb, 'block')})`);
    return `(${part.label}) ${recv}${proc.length ? `, processed as ${joinList(proc)}` : ''}.`;
  }

  const processed = [];
  if (c.lbc) processed.push('one liquid-based slide');
  if (c.cs) processed.push(`cytospin (${c.cs} ${plural(c.cs, 'slide')})`);
  if (c.cb) processed.push(`cell block (${c.cb} ${plural(c.cb, 'block')})`);
  const processedText = processed.length ? `, processed as ${joinList(processed)}` : '';

  const received = [];
  if (c.air) received.push(`${words(c.air)} air-dried`);
  if (c.alc) received.push(`${words(c.alc)} alcohol-fixed`);
  const rinseNoun = isBrushing(v) ? 'brush rinse' : 'needle rinse';
  const rinse = stripDot(v.rinse);

  let text;
  if (received.length) {
    text = `Received are ${joinList(received)} ${plural(c.smears, 'smear')}`;
    if (rinse && rinse !== 'None') {
      text += ` and a ${rinseNoun} (${lower1(rinse)})${processedText}`;
    } else if (processedText) {
      text += processedText;
    }
  } else {
    text = `Received is a ${rinseNoun}${rinse && rinse !== 'None' ? ` (${lower1(rinse)})` : ''}${processedText}`;
  }
  return `(${part.label}) ${text}.`;
}

function isNonDiagnostic(v = {}) {
  const c = v.category || DEFAULT_CATEGORY;
  return c.startsWith('I.');
}

function adequacyClause(v = {}, verbAre = 'are') {
  const a = v.adequacy || 'Adequate';
  if (a.startsWith('Inadequate')) {
    const r = lower1(stripDot(v.inadequacyReason));
    return r ? `${verbAre} inadequate for evaluation (${r})` : `${verbAre} inadequate for evaluation`;
  }
  if (a === 'Adequate, limited by low cellularity') {
    return `${verbAre} adequate for evaluation, although limited by low cellularity`;
  }
  if (a === 'Adequate, limited by gastrointestinal contamination') {
    return `${verbAre} adequate for evaluation, although limited by gastrointestinal tract contamination`;
  }
  return `${verbAre} adequate for evaluation`;
}

// Released-report prose for each feature: never prints textbook numeric thresholds ("4:1", "<12 um").
const FEATURE_TEXT = Object.freeze({
  'Thick colloid-like extracellular mucin': 'thick, colloid-like extracellular mucin',
  'Thin wispy mucin (possible gastric contaminant)': 'thin, wispy extracellular mucin',
  Mucinophages: 'mucinophages',
  'Gastric foveolar / duodenal brush-border epithelium (contaminant)': 'benign gastric foveolar and duodenal brush-border epithelium (procedural contaminant)',
  'Benign honeycomb ductal sheets': 'benign ductal epithelial cells in flat honeycomb sheets',
  'Benign acinar grape-like clusters': 'benign acinar cells in cohesive grape-like clusters',
  'Glycogen-rich cuboidal clear cells': 'bland glycogen-rich cuboidal clear cells',
  'Yellow hematoidin pigment and histiocytes': 'histiocytes and yellow haematoidin-like pigment in a proteinaceous background',
  'Drunken honeycomb sheets with loss of polarity': 'crowded drunken honeycomb epithelial sheets with loss of nuclear polarity',
  'Anisonucleosis (4:1 or greater nuclear size variation)': 'marked anisonucleosis',
  'Single intact malignant cells': 'single intact malignant cells',
  'Small high-N:C atypical epithelial cells (<12 um)': 'tight clusters and single small atypical epithelial cells with a high nuclear-to-cytoplasmic ratio',
  'Irregular nuclear membranes': 'irregular nuclear membranes',
  'Coarse chromatin or parachromatin clearing': 'coarse chromatin with parachromatin clearing',
  'Plasmacytoid cells with salt-and-pepper chromatin': 'monotonous plasmacytoid cells with finely stippled salt-and-pepper chromatin',
  'Branching papillary fronds with myxoid fibrovascular stalks': 'branching papillary fronds with delicate myxoid fibrovascular stalks',
  'Nuclear grooves': 'longitudinal nuclear grooves',
  Necrosis: 'background necrosis',
  Mitoses: 'mitotic figures',
});

const NUCLEAR_FEATS = new Set([
  'Anisonucleosis (4:1 or greater nuclear size variation)',
  'Irregular nuclear membranes',
  'Coarse chromatin or parachromatin clearing',
  'Nuclear grooves',
  'Mitoses',
]);

function featureClause(v = {}) {
  const all = arr(v.features);
  const plain = all
    .filter((f) => !NUCLEAR_FEATS.has(f))
    .map((f) => FEATURE_TEXT[f] || lower1(stripDot(f)))
    .filter(Boolean);
  const nuclear = all
    .filter((f) => NUCLEAR_FEATS.has(f))
    .map((f) => FEATURE_TEXT[f] || lower1(stripDot(f)))
    .filter(Boolean);
  if (nuclear.length) {
    const cellNoun = (v.category || '').startsWith('VII.') ? 'neoplastic cells' : 'atypical cells';
    plain.push(`${cellNoun} showing ${joinList(nuclear)}`);
  }
  return joinList(plain);
}

// Cyst-fluid chemistry & molecular sentences: report measured patient values without textbook cut-offs.
function cystChemistrySentence(v = {}) {
  if (!isCystic(v)) return '';
  const bits = [];
  if (v.stringSign === 'Positive (viscous / mucinous)') {
    bits.push('a positive string sign (viscous fluid)');
  } else if (v.stringSign === 'Negative (watery / non-viscous)') {
    bits.push('a negative string sign (watery, non-viscous fluid)');
  }
  const cea = num(v.cystCea);
  const glu = num(v.cystGlucose);
  const amy = num(v.cystAmylase);
  if (cea !== null) bits.push(`CEA ${cea} ng/ml`);
  if (glu !== null) bits.push(`glucose ${glu} mg/dl`);
  if (amy !== null) bits.push(`amylase ${amy} U/L`);
  return bits.length ? `Cyst-fluid analysis shows ${joinList(bits)}.` : '';
}

const MOLECULAR_PROSE = Object.freeze({
  Pending: 'Molecular profiling is pending.',
  'KRAS mutation detected': 'Molecular profiling detects a pathogenic KRAS mutation.',
  'GNAS mutation detected': 'Molecular profiling detects a pathogenic GNAS mutation.',
  'KRAS and GNAS mutations detected': 'Molecular profiling detects pathogenic KRAS and GNAS mutations.',
  'KRAS / GNAS with high-risk TP53, SMAD4, CDKN2A or PIK3CA alteration': 'Molecular profiling detects KRAS / GNAS mutation accompanied by a pathogenic TP53, SMAD4, CDKN2A or PIK3CA alteration.',
  'VHL alteration detected': 'Molecular profiling detects a VHL alteration.',
  'CTNNB1 mutation detected': 'Molecular profiling detects a CTNNB1 mutation.',
  'MEN1, DAXX or ATRX alteration detected': 'Molecular profiling detects a MEN1, DAXX or ATRX alteration.',
  'No pathogenic alteration detected': 'Molecular profiling detects no pathogenic alteration.',
});

function molecularSentence(v = {}) {
  const m = stripDot(v.cystMolecular);
  if (!m || m === 'Not performed') return '';
  return MOLECULAR_PROSE[m] || '';
}

const PB_IHC_PROSE = Object.freeze({
  'SMAD4 (DPC4) loss': 'loss of SMAD4 (DPC4) expression',
  'p53 aberrant (overexpression or null)': 'aberrant p53 expression',
  'INSM1 / synaptophysin / chromogranin A positive': 'positivity for INSM1, synaptophysin and chromogranin A',
  'Beta-catenin nuclear positive (with CD10 / LEF1)': 'nuclear positivity for beta-catenin (with CD10 and LEF1)',
  'Trypsin / BCL10 positive': 'positivity for trypsin and BCL10',
  'IgG4-rich plasma cells': 'increased IgG4-positive plasma cells',
  'CD68 / CD8 littoral-cell positive (accessory spleen)': 'CD68- and CD8-positive splenic sinusoidal littoral cells',
});

function cellBlockIhcSentence(v = {}) {
  if (isNonDiagnostic(v)) return '';
  const selected = arr(v.pbIhc);
  const clauses = Object.keys(PB_IHC_PROSE)
    .filter((k) => selected.includes(k))
    .map((k) => PB_IHC_PROSE[k]);
  const ki = num(v.ki67Pct);
  if (clauses.length && ki !== null) {
    return `Immunostaining on the cell block demonstrates ${joinList(clauses)}, with a Ki-67 proliferation index of ${ki}%.`;
  }
  if (clauses.length) {
    return `Immunostaining on the cell block demonstrates ${joinList(clauses)}.`;
  }
  if (ki !== null) {
    return `Immunostaining on the cell block shows a Ki-67 proliferation index of ${ki}%.`;
  }
  return '';
}

function cleanPannetGrade(raw) {
  const g = stripDot(raw);
  if (!g || g === 'Not graded on cytology') return '';
  const m = /^(WHO Grade [123])\b/i.exec(g);
  return m ? m[1] : '';
}

function interpretationSentence(v = {}) {
  const c = v.category || DEFAULT_CATEGORY;
  if (c.startsWith('I.')) return '';

  if (c.startsWith('II.')) {
    const b = v.benignDx || 'Benign ductal and acinar epithelium';
    if (b === 'Benign ductal and acinar epithelium') return 'There is no evidence of malignancy.';
    if (b === 'Acute pancreatitis / fat necrosis') return 'Features are consistent with acute pancreatitis with fat necrosis; there is no evidence of malignancy.';
    if (b === 'Chronic pancreatitis') return 'Features are consistent with chronic pancreatitis; there is no evidence of malignancy.';
    if (b === 'Autoimmune pancreatitis') return 'Features are suggestive of autoimmune pancreatitis; clinical, serological and radiological correlation is advised, and there is no evidence of malignancy.';
    if (b === 'Pancreatic pseudocyst') return 'Features are consistent with a pancreatic pseudocyst; there is no evidence of malignancy.';
    if (b === 'Serous cystadenoma') return 'Features are consistent with a serous cystadenoma; there is no evidence of malignancy.';
    if (b === 'Lymphoepithelial cyst') return 'Features are consistent with a benign lymphoepithelial cyst; there is no evidence of malignancy.';
    if (b === 'Intrapancreatic accessory spleen') return 'Features are consistent with an intrapancreatic accessory spleen; there is no evidence of malignancy.';
    return `Features are consistent with ${withArticle(b)}; there is no evidence of malignancy.`;
  }

  if (c.startsWith('III.')) {
    return 'The atypical epithelial cells are insufficient in quantity or degree for a more definitive neoplastic or malignant interpretation.';
  }

  if (c.startsWith('IV.')) {
    const low = v.panLowDx || 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst, low-grade';
    if (/^Intraductal papillary mucinous neoplasm/i.test(low)) {
      return 'Features are consistent with a low-grade mucinous neoplastic cyst (intraductal papillary mucinous neoplasm / mucinous cyst with low-grade epithelial atypia).';
    }
    if (/^Mucinous cystic neoplasm/i.test(low)) {
      return 'Features are consistent with a low-grade mucinous cystic neoplasm.';
    }
    if (/biliary/i.test(low)) {
      return 'Features are consistent with low-grade biliary intraductal / epithelial dysplasia.';
    }
    return `Features are consistent with ${withArticle(low)}.`;
  }

  if (c.startsWith('V.')) {
    const high = v.panHighDx || 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst with high-grade epithelial atypia';
    if (/^Intraductal papillary mucinous neoplasm/i.test(high)) {
      return 'Features are those of a neoplastic mucinous cyst with high-grade epithelial atypia; an associated invasive carcinoma cannot be excluded on cytology.';
    }
    if (/^Mucinous cystic neoplasm/i.test(high)) {
      return 'Features are those of a mucinous cystic neoplasm with high-grade epithelial atypia; an associated invasive carcinoma cannot be excluded on cytology.';
    }
    if (/biliary/i.test(high)) {
      return 'Features are those of high-grade biliary epithelial dysplasia / intraductal papillary neoplasm; an associated invasive cholangiocarcinoma cannot be excluded on cytology.';
    }
    return `Features are those of ${withArticle(high)}.`;
  }

  if (c.startsWith('VI.')) {
    const s = v.suspDx || 'Ductal adenocarcinoma';
    if (s === 'Malignancy, type undetermined') {
      return 'Features are suspicious for malignancy, but fall short of a definitive diagnosis.';
    }
    if (s === 'Pancreatic neuroendocrine tumour') {
      const gr = cleanPannetGrade(v.pannetGrade);
      return `Features are suspicious for a pancreatic neuroendocrine tumour${gr ? ` (${gr})` : ''}, but fall short of a definitive diagnosis.`;
    }
    return `Features are suspicious for ${withArticle(s)}, but fall short of a definitive diagnosis.`;
  }

  if (c.startsWith('VII.')) {
    const m = v.malignantDx || 'Ductal adenocarcinoma';
    if (m === 'Pancreatic neuroendocrine tumour (PanNET)') {
      const gr = cleanPannetGrade(v.pannetGrade);
      return `Features are those of a well-differentiated pancreatic neuroendocrine tumour${gr ? ` (${gr})` : ''}.`;
    }
    if (m === 'Pancreatic neuroendocrine carcinoma (PanNEC)') {
      return 'Features are those of a poorly differentiated pancreatic neuroendocrine carcinoma.';
    }
    if (m === 'Solid pseudopapillary neoplasm') {
      return 'Features are those of a solid pseudopapillary neoplasm.';
    }
    if (m === 'Metastatic carcinoma') {
      const det = stripDot(v.otherMalignancy);
      return `Features are those of metastatic carcinoma${det ? ` (${det})` : ''}.`;
    }
    if (m === 'Other malignancy') {
      const det = stripDot(v.otherMalignancy);
      return `Features are those of ${det ? withArticle(det) : 'a malignant neoplasm'}.`;
    }
    return `Features are those of ${withArticle(m)}.`;
  }

  return '';
}

export function microscopy(part) {
  const v = part?.values || {};
  const subject = prepSubject(v);
  const verb = prepVerb(v);
  const adeq = adequacyClause(v, verb.are);
  const feats = featureClause(v);
  const nd = isNonDiagnostic(v);

  const sentences = [];
  if (nd) {
    sentences.push(`${subject} ${adeq}${feats ? `, showing only ${feats}` : ''}.`);
  } else {
    const hasConcession = adeq.includes(', although ');
    let first = `${subject} ${adeq}`;
    if (feats) first += `${hasConcession ? ',' : ''} and ${verb.shows} ${feats}`;
    sentences.push(`${first}.`);
  }

  const chem = cystChemistrySentence(v);
  if (chem) sentences.push(chem);
  const mol = molecularSentence(v);
  if (mol) sentences.push(mol);

  const extra = stripDot(v.additionalFindings);
  if (extra) sentences.push(`${extra}.`);

  const ihc = cellBlockIhcSentence(v);
  if (ihc) sentences.push(ihc);

  const anc = stripDot(v.ancillary);
  if (anc) sentences.push(`${anc}.`);

  if (!nd) {
    const interp = interpretationSentence(v);
    if (interp) sentences.push(interp);
  }

  return `(${part.label}) ${collapseWs(sentences.join(' '))}`;
}

function categoryTag(v = {}) {
  const c = v.category || DEFAULT_CATEGORY;
  const entry = WHO_PB[c];
  return entry ? `WHO Pancreaticobiliary: ${entry.tag}` : '';
}

function diagnosisText(v = {}) {
  const c = v.category || DEFAULT_CATEGORY;
  const tag = categoryTag(v);
  const up = (s) => stripDot(s).toUpperCase();
  const withTag = (t) => (tag ? `${stripDot(t)} (${tag})` : stripDot(t));
  const ndReason = lower1(stripDot(v.inadequacyReason));

  if (c.startsWith('I.')) {
    return withTag(`NON-DIAGNOSTIC${ndReason ? `, ${ndReason}` : ''}`);
  }
  if (c.startsWith('II.')) {
    return withTag(up(v.benignDx || 'Benign ductal and acinar epithelium'));
  }
  if (c.startsWith('III.')) {
    return withTag('ATYPICAL EPITHELIAL CELLS');
  }
  if (c.startsWith('IV.')) {
    return withTag(up(v.panLowDx || 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst, low-grade'));
  }
  if (c.startsWith('V.')) {
    return withTag(up(v.panHighDx || 'Intraductal papillary mucinous neoplasm (IPMN) / mucinous cyst with high-grade epithelial atypia'));
  }
  if (c.startsWith('VI.')) {
    const s = v.suspDx || 'Ductal adenocarcinoma';
    const target = s === 'Malignancy, type undetermined' ? 'MALIGNANCY' : up(s);
    return withTag(`SUSPICIOUS FOR ${target}`);
  }
  if (c.startsWith('VII.')) {
    const m = v.malignantDx || 'Ductal adenocarcinoma';
    if (m === 'Pancreatic neuroendocrine tumour (PanNET)') {
      const gr = cleanPannetGrade(v.pannetGrade);
      return withTag(`PANCREATIC NEUROENDOCRINE TUMOUR${gr ? `, ${gr.toUpperCase()}` : ''}`);
    }
    if (m === 'Pancreatic neuroendocrine carcinoma (PanNEC)') {
      return withTag('PANCREATIC NEUROENDOCRINE CARCINOMA');
    }
    if (m === 'Metastatic carcinoma') {
      const det = stripDot(v.otherMalignancy);
      return withTag(`METASTATIC CARCINOMA${det ? `, ${lower1(det)}` : ''}`);
    }
    if (m === 'Other malignancy') {
      return withTag(up(stripDot(v.otherMalignancy) || 'Malignant neoplasm'));
    }
    return withTag(up(m));
  }
  return 'SEE MICROSCOPY';
}

export function diagnosis(part) {
  const v = part?.values || {};
  const lead = organLead(v);
  const rest = [siteText(v), procedureText(v)].filter(Boolean).join(', ');
  return `(${part.label}) ${lead.toUpperCase()}${rest ? `, ${rest}` : ''} - ${diagnosisText(v)}`;
}

export function flags() {
  return [];
}

export function validate(part) {
  const v = part?.values || {};
  const out = [];
  const err = (message) => out.push({ level: 'error', message });
  const warn = (message) => out.push({ level: 'warn', message });
  const info = (message) => out.push({ level: 'info', message });

  const hasExplicitCat = v.category !== undefined && String(v.category).trim() !== '';
  const c = hasExplicitCat ? String(v.category) : (v.category === '' ? '' : DEFAULT_CATEGORY);
  const a = v.adequacy || 'Adequate';
  const nd = c.startsWith('I.');
  const inadequate = a.startsWith('Inadequate');

  if (!c) err('Select a WHO 2023 pancreaticobiliary diagnostic category.');
  if (inadequate && c && !nd) {
    err('Adequacy is marked Inadequate, but the WHO category is not I. Insufficient / inadequate / non-diagnostic.');
  }
  if (nd && !inadequate) {
    warn('WHO Category I (Non-diagnostic) is selected while adequacy is marked Adequate; confirm adequacy and category.');
  }
  if (nd && !stripDot(v.inadequacyReason)) {
    warn('State the reason for inadequacy.');
  }

  const prep = prepCounts(v);
  if (!prep.smears && !prep.lbc && !prep.cs && !prep.cb) {
    warn('No preparations counted; the microscopy will read "The preparations".');
  }

  const feats = arr(v.features);
  const has = (f) => feats.includes(f);
  const ihc = arr(v.pbIhc);
  const hasIhc = (x) => ihc.includes(x);
  const mol = stripDot(v.cystMolecular);
  const cea = isCystic(v) ? num(v.cystCea) : null;
  const glu = isCystic(v) ? num(v.cystGlucose) : null;
  const ki = num(v.ki67Pct);

  const hasMucinousSupport = Boolean(
    has('Thick colloid-like extracellular mucin')
    || (isCystic(v) && v.stringSign === 'Positive (viscous / mucinous)')
    || (cea !== null && cea >= 192)
    || (glu !== null && glu < 50)
    || [
      'KRAS mutation detected',
      'GNAS mutation detected',
      'KRAS and GNAS mutations detected',
      'KRAS / GNAS with high-risk TP53, SMAD4, CDKN2A or PIK3CA alteration',
    ].includes(mol)
  );

  // 1. Transgastric / transduodenal GI contaminant on PaN-low without neoplastic mucinous support
  const hasGiContam = Boolean(
    has('Gastric foveolar / duodenal brush-border epithelium (contaminant)')
    || has('Thin wispy mucin (possible gastric contaminant)')
    || a === 'Adequate, limited by gastrointestinal contamination'
  );
  const isGiRoute = ['Transgastric', 'Transduodenal', 'Not stated', ''].includes(v.giRoute || '');
  if (c.startsWith('IV.') && hasGiContam && isGiRoute && !hasMucinousSupport) {
    warn('Transgastric / transduodenal gastrointestinal contamination is recorded under WHO Category IV (PaN-low) without thick colloid-like mucin, cyst-fluid CEA >= 192 ng/ml, intracystic glucose < 50 mg/dl, or KRAS / GNAS mutation; exclude benign GI mucin / epithelial contamination before diagnosing a mucinous neoplasm.');
  }

  // 2. High-grade criteria recorded under Category IV (PaN-low) -> upgrade to PaN-high / VI / VII
  const hasHighRiskCriteria = Boolean(
    has('Small high-N:C atypical epithelial cells (<12 um)')
    || has('Necrosis')
    || mol === 'KRAS / GNAS with high-risk TP53, SMAD4, CDKN2A or PIK3CA alteration'
    || hasIhc('SMAD4 (DPC4) loss')
    || hasIhc('p53 aberrant (overexpression or null)')
  );
  if (c.startsWith('IV.') && hasHighRiskCriteria) {
    warn('High-risk features (small <12 um high-N:C atypical epithelial cells, necrosis, SMAD4 loss / aberrant p53, or high-risk TP53 / SMAD4 / CDKN2A / PIK3CA alteration) are recorded under WHO Category IV (PaN-low); consider upgrading to Category V (PaN-high), VI (Suspicious) or VII (Malignant).');
  }

  // 3. Serous cystadenoma or Pancreatic pseudocyst placed outside WHO Category II (Benign)
  if (!c.startsWith('II.') && !nd) {
    if (v.benignDx === 'Serous cystadenoma' || mol === 'VHL alteration detected' || (has('Glycogen-rich cuboidal clear cells') && !hasMucinousSupport)) {
      warn('Serous cystadenoma features (glycogen-rich cuboidal clear cells / VHL alteration) are recorded outside WHO Category II; the WHO 2023 system classifies serous cystadenoma under Category II (Benign / negative for malignancy), not PaN-low.');
    }
    if (v.benignDx === 'Pancreatic pseudocyst' || (has('Yellow hematoidin pigment and histiocytes') && !hasMucinousSupport && (c.startsWith('IV.') || c.startsWith('V.')))) {
      warn('Pancreatic pseudocyst features (yellow haematoidin pigment and histiocytes without mucinous support) are recorded outside WHO Category II; pseudocysts belong under Category II (Benign / negative for malignancy).');
    }
  }

  // 4. PanNET or Solid pseudopapillary neoplasm placed outside Categories VI-VII (WHO 2023 reclassification)
  const hasNetOrSpnCues = Boolean(
    has('Plasmacytoid cells with salt-and-pepper chromatin')
    || hasIhc('INSM1 / synaptophysin / chromogranin A positive')
    || mol === 'MEN1, DAXX or ATRX alteration detected'
    || has('Branching papillary fronds with myxoid fibrovascular stalks')
    || hasIhc('Beta-catenin nuclear positive (with CD10 / LEF1)')
    || mol === 'CTNNB1 mutation detected'
  );
  if (!c.startsWith('VI.') && !c.startsWith('VII.') && !nd && hasNetOrSpnCues) {
    warn('Neuroendocrine (PanNET) or solid pseudopapillary neoplasm (SPN) cytomorphology, immunoprofile or driver mutation is recorded outside Categories VI-VII; the WHO 2023 Pancreaticobiliary system classifies all PanNETs (including Grade 1) and solid pseudopapillary neoplasms under Category VII (Malignant) (or VI if scant).');
  }

  // 5. Cell-block Ki-67 vs PanNET WHO grade mismatch
  const isPanNet = (c.startsWith('VII.') && v.malignantDx === 'Pancreatic neuroendocrine tumour (PanNET)')
    || (c.startsWith('VI.') && v.suspDx === 'Pancreatic neuroendocrine tumour');
  if (isPanNet && ki !== null) {
    if (v.pannetGrade === 'WHO Grade 1 (Ki-67 <3%)' && ki >= 3) {
      warn(`Cell-block Ki-67 of ${ki}% exceeds the WHO Grade 1 threshold (<3%); review PanNET grade (3-20% = WHO Grade 2; >20% = WHO Grade 3).`);
    } else if (v.pannetGrade === 'WHO Grade 2 (Ki-67 3-20%)' && (ki < 3 || ki > 20)) {
      warn(`Cell-block Ki-67 of ${ki}% lies outside the WHO Grade 2 range (3-20%); review PanNET grade (<3% = WHO Grade 1; >20% = WHO Grade 3).`);
    } else if (v.pannetGrade === 'WHO Grade 3 (Ki-67 >20%)' && ki <= 20) {
      warn(`Cell-block Ki-67 of ${ki}% does not exceed 20% required for WHO Grade 3 PanNET; review PanNET grade.`);
    }
  }

  // 6. Malignant cytomorphology or aberrant p53 / SMAD4 loss recorded on WHO Category II (Benign)
  if (c.startsWith('II.') && (
    has('Drunken honeycomb sheets with loss of polarity')
    || has('Anisonucleosis (4:1 or greater nuclear size variation)')
    || has('Single intact malignant cells')
    || has('Small high-N:C atypical epithelial cells (<12 um)')
    || hasIhc('SMAD4 (DPC4) loss')
    || hasIhc('p53 aberrant (overexpression or null)')
  )) {
    warn('Malignant cytomorphological features or SMAD4 loss / aberrant p53 are recorded while the category is II. Benign / negative for malignancy.');
  }

  // 7. Non-mucinous Category II cyst selected when CEA >= 192, glucose < 50, or KRAS/GNAS mutation is present
  if (c.startsWith('II.') && ['Serous cystadenoma', 'Pancreatic pseudocyst', 'Lymphoepithelial cyst'].includes(v.benignDx || '') && hasMucinousSupport) {
    warn('Mucinous cyst markers (thick colloid-like mucin, positive string sign, CEA >= 192 ng/ml, glucose < 50 mg/dl, or KRAS / GNAS mutation) conflict with a non-mucinous benign cyst diagnosis (WHO Category II); review for IPMN / MCN (Category IV PaN-low).');
  }

  // 8. Pure acinar parenchyma trap on a discrete solid pancreatic mass
  if (
    v.lesionType === 'Solid mass'
    && c.startsWith('II.')
    && (v.benignDx || 'Benign ductal and acinar epithelium') === 'Benign ductal and acinar epithelium'
    && has('Benign acinar grape-like clusters')
    && !has('Benign honeycomb ductal sheets')
  ) {
    info('Acinar parenchyma alone aspirated from a discrete solid pancreatic mass may represent unrepresentative adjacent parenchyma (WHO Category I) unless imaging correlates with focal pancreatitis.');
  }

  return out;
}

export default {
  WHO_PB,
  specimenName,
  macro,
  microscopy,
  diagnosis,
  validate,
  flags,
};
