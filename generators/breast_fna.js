// Dedicated generator for Breast FNA (IAC Yokohama System C1-C5 / WHO Breast Cytopathology).
// House cytology style: preparations named and counted in macroscopy and opening microscopy
// sentence, microscopy and cell-block ancillary studies in one single paragraph, no on-site
// evaluation wording, diagnosis line = "(A) BREAST, side, site, procedure - DIAGNOSIS (IAC Yokohama Cx: Category)",
// and quantitative thresholds / ROM ranges kept out of microscopy prose (Checks and COMMENT snippets only).

const lower1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const cleanLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const stripDot = (s) => cleanLine(s).replace(/\.$/, '');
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
const arr = (x) => (Array.isArray(x) ? x.filter(Boolean) : x ? [x] : []);

export const YOKOHAMA = Object.freeze({
  'C1. Insufficient / inadequate': {
    code: 'C1',
    name: 'Insufficient',
    fullName: 'Insufficient / inadequate',
    rom: '2.6-4.8%',
  },
  'C2. Benign': {
    code: 'C2',
    name: 'Benign',
    fullName: 'Benign',
    rom: '1.4-2.3%',
  },
  'C3. Atypical': {
    code: 'C3',
    name: 'Atypical',
    fullName: 'Atypical',
    rom: '13-15.7%',
  },
  'C4. Suspicious of malignancy': {
    code: 'C4',
    name: 'Suspicious of malignancy',
    fullName: 'Suspicious of malignancy',
    rom: '84.6-97.1%',
  },
  'C5. Malignant': {
    code: 'C5',
    name: 'Malignant',
    fullName: 'Malignant',
    rom: '99-100%',
  },
});

// Translate UI inadequacy selections so quantitative textbook cut-offs ("seven epithelial tissue fragments")
// and exclusion clauses never print in released microscopy or diagnosis lines.
const INADEQUACY_PROSE = Object.freeze({
  'Fewer than seven epithelial tissue fragments in a solid mass': 'scant epithelial cellularity',
  'Acellular / proteinaceous fluid without residual cyst resolution': 'acellular proteinaceous fluid only',
  'Adipose tissue and blood only': 'adipose tissue and blood only',
  'Crush, air-drying or obscuring blood artefact': 'crush, air-drying or obscuring blood artefact',
});

const FEATURE_TEXT = Object.freeze({
  'Cohesive monolayered / staghorn ductal sheets': 'cohesive monolayered and branching staghorn sheets of uniform ductal epithelial cells',
  'Numerous bare bipolar oval myoepithelial nuclei': 'numerous bare bipolar oval myoepithelial nuclei in the background',
  'Overlying myoepithelial cells on epithelial clusters': 'overlying myoepithelial cells on the epithelial clusters',
  'Fibromyxoid stromal fragments': 'fibromyxoid stromal fragments',
  'Hypercellular stromal fragments with stromal atypia': 'hypercellular stromal fragments with stromal nuclear atypia',
  'Apocrine metaplastic sheets': 'cohesive sheets of benign apocrine metaplastic cells with abundant granular cytoplasm',
  'Foamy macrophages and proteinaceous cyst fluid': 'foamy macrophages in a background of proteinaceous cyst fluid',
  'Lipid-laden macrophages and multinucleated giant cells (fat necrosis)': 'lipid-laden macrophages and multinucleated giant cells in a degenerate fatty background',
  'Acute inflammatory exudate (neutrophils)': 'an acute inflammatory exudate rich in neutrophils',
  'Epithelioid granulomas': 'aggregates of epithelioid histiocytes forming granulomas',
  'Fragile vacuolated cytoplasm with lipid-rich background (lactational)': 'secretory epithelial cells with fragile vacuolated cytoplasm and prominent nucleoli in a lipid-rich background',
  'Branching papillary fronds with fibrovascular cores': 'branching papillary epithelial fronds with delicate fibrovascular cores',
  'Abundant extracellular mucin': 'abundant extracellular mucin',
  'Delicate branching capillaries traversing mucin': 'delicate branching capillaries traversing pools of mucin',
  'Crowded three-dimensional clusters with loss of myoepithelial cells': 'crowded three-dimensional epithelial clusters with loss of myoepithelial cells',
  'Discohesive intact single atypical epithelial cells': 'discohesive intact single atypical epithelial cells',
  'Small uniform cells in single-file chains with intracytoplasmic lumina': 'small uniform atypical cells arranged singly and in single-file chains with occasional intracytoplasmic lumina',
  'High-grade nuclear pleomorphism': 'marked nuclear pleomorphism',
  'Necrosis': 'necrosis',
  'Mitoses': 'mitotic figures',
});

const CELL_BLOCK_IHC_TEXT = Object.freeze({
  'p63 / SMMHC / calponin myoepithelial positive': 'retained myoepithelial staining on p63 / SMMHC / calponin',
  'p63 / SMMHC / calponin myoepithelial lost': 'absence of myoepithelial staining on p63 / SMMHC / calponin',
  'CK5/6 mosaic pattern (UDH)': 'a heterogeneous mosaic staining pattern for CK5/6',
  'CK5/6 clonal negative (atypical / low-grade neoplastic)': 'loss of CK5/6 expression in the proliferative epithelial cells',
  'E-cadherin lost (lobular phenotype)': 'loss of membranous E-cadherin expression',
  'GATA3 positive': 'GATA3 positivity',
});

const HER2_PROSE = Object.freeze({
  '0 (negative)': 'HER2-negative (score 0)',
  '1+ (negative)': 'HER2-negative (score 1+)',
  '2+ (equivocal, DISH requested)': 'HER2-equivocal (score 2+; dual ISH requested)',
  '3+ (positive)': 'HER2-positive (score 3+)',
});

const PRIMARY_BREAST_CA_SUBTYPES = new Set([
  'Breast carcinoma, no special type',
  'Invasive lobular carcinoma',
  'Mucinous carcinoma',
  'Papillary carcinoma',
  'Apocrine carcinoma',
  'High-grade carcinoma with medullary-like features',
  'Metaplastic carcinoma',
]);

function sideText(v) {
  const s = stripDot(v?.side);
  if (!s || /^not (stated|specified)$/i.test(s)) return '';
  return lower1(s);
}

function siteText(v) {
  let s = stripDot(v?.specimenName);
  if (!s) return '';
  const sd = sideText(v);
  if (sd) s = s.replace(new RegExp(`^${sd}\\b[,\\s]*`, 'i'), '').trim();
  if (/^[A-Z][a-z]/.test(s)) s = lower1(s);
  return s;
}

function procedureText(v) {
  const p = stripDot(v?.procedure) || 'Ultrasound-guided fine needle aspiration';
  return lower1(p);
}

// "Breast, left, 2 o'clock nodule, ultrasound-guided fine needle aspiration"
export function specimenName(part) {
  const v = part?.values || {};
  return ['Breast', sideText(v), siteText(v), procedureText(v)].filter(Boolean).join(', ');
}

function prepCounts(v) {
  const air = num(v?.smearsAir) || 0;
  const alc = num(v?.smearsAlc) || 0;
  const lbc = v?.lbc ? 1 : 0;
  const cs = num(v?.cytospin) || 0;
  const cb = num(v?.cellBlock) || 0;
  return { air, alc, smears: air + alc, lbc, cs, cb };
}

function prepSubjectAndVerb(v) {
  const c = prepCounts(v);
  const parts = [];
  if (c.smears) parts.push(`${c.smears === 1 ? 'smear' : 'smears'} (${c.smears} ${plural(c.smears, 'slide')})`);
  if (c.lbc) parts.push('liquid-based preparation (1 slide)');
  if (c.cs) parts.push(`cytospin (${c.cs} ${plural(c.cs, 'slide')})`);
  if (c.cb) parts.push(`cell block (${c.cb} ${plural(c.cb, 'slide')})`);
  if (!parts.length) return { subject: 'The preparations', are: 'are', shows: 'show' };
  const isSingular = parts.length === 1 && !(c.smears > 1);
  return {
    subject: `The ${joinList(parts)}`,
    are: isSingular ? 'is' : 'are',
    shows: isSingular ? 'shows' : 'show',
  };
}

export function macro(part, ctx) {
  if (ctx?.options && ctx.options.macro === false) return '';
  const v = part?.values || {};
  const c = prepCounts(v);
  const processed = [];
  if (c.lbc) processed.push('one liquid-based slide');
  if (c.cs) processed.push(`cytospin (${c.cs} ${plural(c.cs, 'slide')})`);
  if (c.cb) processed.push(`cell block (${c.cb} ${plural(c.cb, 'block')})`);
  const processedText = processed.length ? `, processed as ${joinList(processed)}` : '';

  const received = [];
  if (c.air) received.push(`${words(c.air)} air-dried`);
  if (c.alc) received.push(`${words(c.alc)} alcohol-fixed`);
  const rinse = stripDot(v.rinse);
  const hasRinse = Boolean(rinse && rinse !== 'None');

  let text;
  if (received.length) {
    const verb = c.smears === 1 && !hasRinse ? 'is' : 'are';
    text = `Received ${verb} ${joinList(received)} ${plural(c.smears, 'smear')}`;
    if (hasRinse) text += ` and a needle rinse (${lower1(rinse)})`;
    text += processedText;
  } else {
    text = `Received is a needle rinse${hasRinse ? ` (${lower1(rinse)})` : ''}${processedText}`;
  }
  return `(${part.label}) ${text}.`;
}

function isNonDiagnostic(v) {
  return String(v?.category || '').startsWith('C1.');
}

function inadequacyReasonProse(v) {
  const raw = stripDot(v?.inadequacyReason);
  if (!raw) return '';
  if (Object.prototype.hasOwnProperty.call(INADEQUACY_PROSE, raw)) return INADEQUACY_PROSE[raw];
  return lower1(raw);
}

function adequacyClause(v, verbAre) {
  const a = stripDot(v?.adequacy);
  if (a.startsWith('Inadequate')) {
    const r = inadequacyReasonProse(v);
    return r ? `${verbAre} inadequate for evaluation (${r})` : `${verbAre} inadequate for evaluation`;
  }
  if (a === 'Adequate, limited by low cellularity') {
    return `${verbAre} adequate for evaluation, although limited by low cellularity,`;
  }
  return `${verbAre} adequate for evaluation`;
}

function featureClause(v) {
  const selected = arr(v?.features);
  const phrases = selected
    .map((f) => FEATURE_TEXT[f] || lower1(stripDot(f)))
    .filter(Boolean);
  return joinList(phrases);
}

function cellBlockSentences(v) {
  if (isNonDiagnostic(v)) return [];
  const out = [];
  const ihcSelected = arr(v?.breastFnaIhc);
  const ihcClauses = Object.keys(CELL_BLOCK_IHC_TEXT)
    .filter((k) => ihcSelected.includes(k))
    .map((k) => CELL_BLOCK_IHC_TEXT[k]);
  if (ihcClauses.length) {
    out.push(`Immunostaining on the cell block demonstrates ${joinList(ihcClauses)}.`);
  }

  const c = String(v?.category || '');
  const cellNoun = c.startsWith('C5.')
    ? 'tumour cells'
    : c.startsWith('C4.')
      ? 'atypical cells'
      : 'epithelial cells';

  const receptorBits = [];
  const pendingBits = [];

  if (v?.erStatus === 'Positive') receptorBits.push('ER-positive');
  else if (v?.erStatus === 'Negative') receptorBits.push('ER-negative');
  else if (v?.erStatus === 'Pending') pendingBits.push('ER');

  if (v?.prStatus === 'Positive') receptorBits.push('PR-positive');
  else if (v?.prStatus === 'Negative') receptorBits.push('PR-negative');
  else if (v?.prStatus === 'Pending') pendingBits.push('PR');

  if (HER2_PROSE[v?.her2Ihc]) receptorBits.push(HER2_PROSE[v.her2Ihc]);
  else if (v?.her2Ihc === 'Pending') pendingBits.push('HER2');

  const ki = num(v?.ki67Pct);
  const hasKi = ki !== null && ki >= 0;

  if (receptorBits.length && hasKi) {
    out.push(`Cell-block biomarker immunostaining shows the ${cellNoun} to be ${joinList(receptorBits)}, with a Ki-67 proliferation index of ${ki}%.`);
  } else if (receptorBits.length) {
    out.push(`Cell-block biomarker immunostaining shows the ${cellNoun} to be ${joinList(receptorBits)}.`);
  } else if (hasKi) {
    out.push(`Cell-block immunostaining shows a Ki-67 proliferation index of ${ki}% in the ${cellNoun}.`);
  }

  if (pendingBits.length) {
    out.push(`Cell-block immunostaining for ${joinList(pendingBits)} is pending.`);
  }
  return out;
}

const ARTICLE_NOUNS = /(fibroadenoma|nodule|cyst|adenoma|tumour|neoplasm|lipoma|node|lesion|lymphoma)$/i;
function withArticle(s) {
  const t = stripDot(s);
  if (!t) return '';
  const lead = t.split(/[,;(]/)[0].trim();
  if (!ARTICLE_NOUNS.test(lead) || /^(a|an|the)\s/i.test(t)) return lower1(t);
  return `${/^[aeiou]/i.test(t) ? 'an' : 'a'} ${lower1(t)}`;
}

function malignantLabel(v) {
  if (v?.malignantDx === 'Other malignancy') return stripDot(v?.otherMalignancy) || 'malignancy';
  return stripDot(v?.malignantDx) || 'breast carcinoma, no special type';
}

function interpretationSentence(v) {
  const c = String(v?.category || '');
  if (c.startsWith('C2.')) {
    const dx = stripDot(v?.benignDx) || 'Fibroadenoma';
    if (dx === 'Fibroadenoma') return 'Features are those of a fibroadenoma.';
    if (dx === 'Fat necrosis') return 'Features are those of fat necrosis; there is no evidence of malignancy.';
    if (dx === 'Intramammary reactive lymph node') return 'Features are those of an intramammary reactive lymph node; there is no evidence of malignancy.';
    if (dx === 'Benign breast tissue') return 'Features are those of benign breast tissue; there is no evidence of malignancy.';
    return `Features are in keeping with ${lower1(dx)}; there is no evidence of malignancy.`;
  }
  if (c.startsWith('C3.')) {
    const dx = stripDot(v?.atypicalDx) || 'Proliferative epithelial lesion with mild atypia';
    if (dx === 'Cellular fibroepithelial lesion (phyllodes tumour cannot be excluded)') {
      return 'Features are those of a cellular fibroepithelial lesion in which a phyllodes tumour cannot be excluded; definitive classification requires histological examination.';
    }
    if (dx === 'Papillary neoplasm') {
      return 'Features are those of a papillary neoplasm; definitive classification requires histological examination.';
    }
    if (dx === 'Mucinous lesion of uncertain nature') {
      return 'Features are those of a mucinous lesion of uncertain nature; definitive classification requires histological examination.';
    }
    if (dx === 'Radial scar / complex sclerosing lesion cannot be excluded') {
      return 'The findings are atypical, and a radial scar / complex sclerosing lesion cannot be excluded; definitive assessment requires histological examination.';
    }
    return 'Features are those of a proliferative epithelial lesion with mild atypia, insufficient in degree or extent for a more definitive diagnosis.';
  }
  if (c.startsWith('C4.')) {
    const dx = stripDot(v?.suspDx) || 'Invasive breast carcinoma';
    if (dx === 'Malignancy, type undetermined') {
      return 'Features are suspicious for malignancy, but fall short of a definitive diagnosis.';
    }
    return `Features are suspicious for ${withArticle(dx)}, but fall short of a definitive diagnosis.`;
  }
  if (c.startsWith('C5.')) {
    const dx = malignantLabel(v);
    if (dx === 'Breast carcinoma, no special type') {
      return 'Features are those of breast carcinoma of no special type.';
    }
    return `Features are those of ${withArticle(dx)}.`;
  }
  return '';
}

export function microscopy(part) {
  const v = part?.values || {};
  const { subject, are, shows } = prepSubjectAndVerb(v);
  const adequacy = adequacyClause(v, are);
  const feats = featureClause(v);
  const nd = isNonDiagnostic(v);

  const sentences = [];
  if (nd) {
    sentences.push(`${subject} ${adequacy}${feats ? `, showing only ${feats}` : ''}.`);
  } else {
    let first = `${subject} ${adequacy}`;
    if (feats) first += ` and ${shows} ${feats}`;
    sentences.push(`${first.replace(/,$/, '')}.`);
  }

  const extra = stripDot(v.additionalFindings);
  if (extra) sentences.push(`${extra}.`);

  sentences.push(...cellBlockSentences(v));

  const anc = stripDot(v.ancillary);
  if (anc) sentences.push(`${anc}.`);

  if (!nd) {
    const interp = interpretationSentence(v);
    if (interp) sentences.push(interp);
  }

  return `(${part.label}) ${sentences.join(' ')}`;
}

function categoryTag(v) {
  const entry = YOKOHAMA[v?.category || ''];
  return entry ? `IAC Yokohama ${entry.code}: ${entry.name}` : '';
}

function diagnosisText(v) {
  const c = String(v?.category || '');
  const tag = categoryTag(v);
  const withTag = (t) => (tag ? `${stripDot(t).toUpperCase()} (${tag})` : stripDot(t).toUpperCase());

  if (c.startsWith('C1.')) {
    const r = inadequacyReasonProse(v);
    return withTag(`INSUFFICIENT${r ? `, ${r}` : ''}`);
  }
  if (c.startsWith('C2.')) {
    return withTag(v?.benignDx || 'Fibroadenoma');
  }
  if (c.startsWith('C3.')) {
    const dx = stripDot(v?.atypicalDx) || 'Proliferative epithelial lesion with mild atypia';
    if (dx === 'Cellular fibroepithelial lesion (phyllodes tumour cannot be excluded)') {
      return tag
        ? `CELLULAR FIBROEPITHELIAL LESION (phyllodes tumour cannot be excluded) (${tag})`
        : 'CELLULAR FIBROEPITHELIAL LESION (phyllodes tumour cannot be excluded)';
    }
    return withTag(dx);
  }
  if (c.startsWith('C4.')) {
    return withTag(`SUSPICIOUS FOR ${stripDot(v?.suspDx || 'Invasive breast carcinoma').toUpperCase()}`);
  }
  if (c.startsWith('C5.')) {
    return withTag(malignantLabel(v));
  }
  return 'SEE MICROSCOPY';
}

export function diagnosis(part) {
  const v = part?.values || {};
  const rest = [sideText(v), siteText(v), procedureText(v)].filter(Boolean).join(', ');
  return `(${part.label}) BREAST${rest ? `, ${rest}` : ''} - ${diagnosisText(v)}`;
}

export function validate(part) {
  const v = part?.values || {};
  const out = [];
  const err = (message) => out.push({ level: 'error', message });
  const warn = (message) => out.push({ level: 'warn', message });
  const info = (message) => out.push({ level: 'info', message });

  const c = String(v.category || '');
  const a = String(v.adequacy || '');
  const nd = isNonDiagnostic(v);
  const inadequate = a.startsWith('Inadequate');

  if (!c) err('Select an IAC Yokohama diagnostic category.');
  if (inadequate && c && !nd) {
    err('Adequacy is marked inadequate, but the IAC Yokohama category is not C1 (Insufficient / inadequate).');
  }
  if (nd && a && !inadequate) {
    warn('IAC Yokohama C1 (Insufficient / inadequate) is selected, but adequacy is marked adequate. Confirm adequacy or category.');
  }
  if (nd && !stripDot(v.inadequacyReason)) {
    warn('State the reason for inadequacy for an IAC Yokohama C1 specimen.');
  }

  const counts = prepCounts(v);
  if (!counts.smears && !counts.lbc && !counts.cs && !counts.cb) {
    warn('No preparations counted; the microscopy will read "The preparations".');
  }

  const feats = arr(v.features);
  const has = (f) => feats.includes(f);
  const ihc = arr(v.breastFnaIhc);
  const hasIhc = (x) => ihc.includes(x);

  const atypiaOrMaligFeats = [
    'Discohesive intact single atypical epithelial cells',
    'High-grade nuclear pleomorphism',
    'Crowded three-dimensional clusters with loss of myoepithelial cells',
    'Small uniform cells in single-file chains with intracytoplasmic lumina',
    'Delicate branching capillaries traversing mucin',
  ].some(has);

  // IAC Yokohama C1 adequacy exception guardrails
  if (nd && atypiaOrMaligFeats) {
    warn('IAC Yokohama adequacy exception: any cytological atypia precludes C1 (Insufficient / inadequate); reclassify as C3, C4 or C5 regardless of epithelial fragment count.');
  }
  if (
    nd
    && v.clinicalPresentation === 'Cystic lesion (resolved post-aspiration)'
    && (has('Foamy macrophages and proteinaceous cyst fluid') || has('Apocrine metaplastic sheets'))
  ) {
    warn('IAC Yokohama adequacy exception: a cystic lesion that completely resolves post-aspiration and contains foamy macrophages or benign apocrine sheets is adequate for C2 (Benign), even without seven epithelial fragments.');
  }
  if (
    nd
    && v.clinicalPresentation === 'Inflammatory / subareolar mass'
    && (
      has('Acute inflammatory exudate (neutrophils)')
      || has('Lipid-laden macrophages and multinucleated giant cells (fat necrosis)')
      || has('Epithelioid granulomas')
    )
  ) {
    warn('IAC Yokohama adequacy exception: inflammatory or fat-necrosis findings that explain the clinical lesion should be categorised as C2 (Benign) rather than C1.');
  }

  // IAC Yokohama C2 false-negative / pitfall guardrails
  if (c.startsWith('C2.')) {
    if (
      has('Discohesive intact single atypical epithelial cells')
      || has('Crowded three-dimensional clusters with loss of myoepithelial cells')
      || has('Small uniform cells in single-file chains with intracytoplasmic lumina')
      || has('High-grade nuclear pleomorphism')
      || has('Delicate branching capillaries traversing mucin')
      || hasIhc('p63 / SMMHC / calponin myoepithelial lost')
    ) {
      warn('Atypical or malignant findings (discohesive intact atypical cells, loss of myoepithelial cells, chicken-wire capillaries in mucin or nuclear pleomorphism) are recorded under C2 (Benign); review for C3, C4 or C5.');
    }
    if (has('Hypercellular stromal fragments with stromal atypia')) {
      warn('Hypercellular stromal fragments with stromal atypia are ticked under C2 (Benign); consider C3 or C4 to exclude phyllodes tumour.');
    }
    if (has('Branching papillary fronds with fibrovascular cores')) {
      warn('Branching papillary fronds with fibrovascular cores are ticked under C2 (Benign); papillary lesions on breast FNA generally warrant C3 (Papillary neoplasm) and histological core biopsy.');
    }
  }

  // IAC Yokohama C5 false-positive guardrails (fibroadenoma & lactational traps + IHC discordance)
  if (c.startsWith('C5.')) {
    if (
      has('Numerous bare bipolar oval myoepithelial nuclei')
      && has('Cohesive monolayered / staghorn ductal sheets')
      && !has('Discohesive intact single atypical epithelial cells')
      && !has('High-grade nuclear pleomorphism')
    ) {
      warn('False-positive guard: cohesive staghorn sheets with numerous bare bipolar myoepithelial nuclei and no discohesive intact single malignant cells favour a benign fibroepithelial lesion (fibroadenoma); confirm before issuing C5 (Malignant).');
    }
    if (
      has('Fragile vacuolated cytoplasm with lipid-rich background (lactational)')
      && !has('Discohesive intact single atypical epithelial cells')
      && !has('Crowded three-dimensional clusters with loss of myoepithelial cells')
    ) {
      warn('Lactational false-positive guard: secretory/lactational epithelium commonly displays enlarged nuclei with prominent single nucleoli in a lipid-rich background; confirm true malignant dyscohesion and triple assessment before issuing C5.');
    }
    if (
      PRIMARY_BREAST_CA_SUBTYPES.has(v.malignantDx || 'Breast carcinoma, no special type')
      && hasIhc('p63 / SMMHC / calponin myoepithelial positive')
    ) {
      warn('Retained cell-block myoepithelial staining (p63 / SMMHC / calponin positive) is discordant with invasive carcinoma on C5; consider in situ carcinoma, papillary neoplasm or benign sclerosing mimic and correlate with core biopsy.');
    }
    if (v.malignantDx === 'Other malignancy' && !stripDot(v.otherMalignancy)) {
      warn('Specify the malignant diagnosis under Other malignancy.');
    }
  }

  // Contradictory cell-block IHC toggles
  if (
    hasIhc('p63 / SMMHC / calponin myoepithelial positive')
    && hasIhc('p63 / SMMHC / calponin myoepithelial lost')
  ) {
    warn('Both retained and lost p63 / SMMHC / calponin myoepithelial immunostaining are ticked simultaneously; review cell-block results.');
  }
  if (
    hasIhc('CK5/6 mosaic pattern (UDH)')
    && hasIhc('CK5/6 clonal negative (atypical / low-grade neoplastic)')
  ) {
    warn('Both mosaic and clonal-negative CK5/6 patterns are ticked simultaneously; review cell-block results.');
  }

  // Lobular vs E-cadherin / ductal hint
  if (
    ((c.startsWith('C5.') && v.malignantDx === 'Invasive lobular carcinoma')
      || (c.startsWith('C4.') && v.suspDx === 'Lobular carcinoma'))
    && counts.cb > 0
    && !hasIhc('E-cadherin lost (lobular phenotype)')
    && !/e-?cadherin|p120/i.test(v.ancillary || '')
  ) {
    info('Lobular carcinoma suspected or diagnosed with cell block available: consider E-cadherin (and p120) immunostaining on the cell block.');
  }

  // Granulomatous mastitis special-stain work-up (ZN, GMS, Gram for Corynebacterium)
  const hasGranuloma = (c.startsWith('C2.') && v.benignDx === 'Granulomatous mastitis') || has('Epithelioid granulomas');
  if (hasGranuloma && !/\b(?:ZN|Ziehl|acid-fast|GMS|Grocott|Gram|Corynebacter)/i.test(v.ancillary || '')) {
    info('Granulomatous mastitis / epithelioid granulomas identified: check ZN, GMS and Gram stains on the cell block (including screening lipid spaces for Corynebacterium kroppenstedtii in cystic neutrophilic granulomatous mastitis) and correlate with microbiology.');
  }

  // Cell-block ER/PR/HER2 reminder on C5 primary breast carcinoma
  if (
    c.startsWith('C5.')
    && PRIMARY_BREAST_CA_SUBTYPES.has(v.malignantDx || 'Breast carcinoma, no special type')
    && counts.cb > 0
    && (!v.erStatus || v.erStatus === 'Not performed')
    && (!v.prStatus || v.prStatus === 'Not performed')
    && (!v.her2Ihc || v.her2Ihc === 'Not performed')
  ) {
    info('Cell block is available on a C5 breast carcinoma aspirate: consider ER, PR, HER2 and Ki-67 immunostaining if core needle biopsy tissue is not concurrently available.');
  }

  return out;
}

export function flags(parts) {
  const out = new Set();
  for (const p of parts || []) {
    const v = p?.values || {};
    if (
      (String(v.category || '').startsWith('C2.') && v.benignDx === 'Granulomatous mastitis')
      || arr(v.features).includes('Epithelioid granulomas')
    ) {
      out.add('granulomatous_mastitis');
    }
    if (v.her2Ihc === '2+ (equivocal, DISH requested)') {
      out.add('her2_equivocal_dish');
    }
  }
  return [...out];
}

export default {
  YOKOHAMA,
  specimenName,
  macro,
  microscopy,
  diagnosis,
  validate,
  flags,
};
