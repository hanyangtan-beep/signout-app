// Oesophageal biopsy generator. Pure functions: (part, ctx) -> string.
// Squamous features (reflux pattern, eosinophil count, Candida, squamous neoplasia)
// and columnar features (intestinal metaplasia, Barrett's context, glandular dysplasia)
// are described independently and combined into one diagnosis line per part.
// Wording is protected by tests/oesophageal-detail.test.js — change it only deliberately.

import { checks } from './_house.js';

export const EOE_THRESHOLD = 15;

const blank = (v) => String(v ?? '').trim() === '';
const num = (v) => {
  if (blank(v)) return null;
  const n = parseFloat(String(v).trim());
  return Number.isFinite(n) ? n : null;
};
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(n).replace(/\.0+$/, ''));
const listJoin = (items) => {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a[0] || '';
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};

export function specimenName(part) {
  return part.values.specimenName || `Part ${part.label}`;
}

export const hasSquamous = (v) => v.mucosa !== 'Columnar';
export const hasColumnar = (v) => v.mucosa === 'Squamous and columnar' || v.mucosa === 'Columnar';
export const hasIM = (v) => hasColumnar(v) && v.columnarType === 'With intestinal metaplasia';
export const hasScc = (v) => hasSquamous(v) && ['SCC (invasive)', 'SCC (superficial sampling)'].includes(v.squamousNeoplasia);
export const hasAdeno = (v) => hasColumnar(v) && ['Intramucosal adenocarcinoma', 'Invasive adenocarcinoma'].includes(v.glandularDysplasia);
export const hasOtherMalignancy = (v) => Boolean(v.otherMalignancy) && v.otherMalignancy !== 'None';
export const hasCarcinoma = (v) => hasScc(v) || hasAdeno(v) || hasOtherMalignancy(v);

export function eosCount(v) {
  if (!hasSquamous(v)) return 0;
  const n = num(v.eosPeak);
  return n === null || n < 0 ? 0 : Math.round(n);
}

/** Reflux-pattern injury: any of the classic squamous changes or a sub-threshold eosinophilia. */
export function refluxPattern(v) {
  if (!hasSquamous(v)) return false;
  return v.basalHyperplasia === 'Present' || v.papillae === 'Present' || v.spongiosis === 'Present'
    || (eosCount(v) > 0 && eosCount(v) < EOE_THRESHOLD) || ['Neutrophils', 'Erosion', 'Ulceration'].includes(v.activity);
}

const DYSPLASIA_RANK = { Negative: 0, Indefinite: 1, 'Low grade': 2, 'High grade': 3, 'Intramucosal adenocarcinoma': 4, 'Invasive adenocarcinoma': 5 };
export function glandularGrade(v) {
  return hasColumnar(v) ? (DYSPLASIA_RANK[v.glandularDysplasia] ?? 0) : 0;
}
const SQUAMOUS_RANK = { Absent: 0, 'Low grade dysplasia': 1, 'High grade dysplasia': 2, 'SCC (superficial sampling)': 3, 'SCC (invasive)': 4 };
export function squamousGrade(v) {
  return hasSquamous(v) ? (SQUAMOUS_RANK[v.squamousNeoplasia] ?? 0) : 0;
}

/** "OESOPHAGUS, distal oesophagus, 38 cm, biopsy" or "GASTRO-OESOPHAGEAL JUNCTION, biopsy". */
export function organPhrase(part, ctx) {
  const site = specimenName(part);
  const noun = ctx?.schema?.specimenNoun || 'biopsy';
  if (/junction|\bgoj\b|\bgej\b|z-line|z line/i.test(site)) return `GASTRO-OESOPHAGEAL JUNCTION, ${noun}`;
  // "Distal oesophagus, 38 cm" -> "distal, 38 cm"; the organ is already in the header.
  const trimmed = site.replace(/\s*\b(o)?esophagus\b/i, '').replace(/^[\s,]+|[\s,]+$/g, '').trim();
  if (!trimmed || /^part [A-Z]$/i.test(trimmed)) return `OESOPHAGUS, ${noun}`;
  return `OESOPHAGUS, ${trimmed.charAt(0).toLowerCase()}${trimmed.slice(1)}, ${noun}`;
}

const isBarrett = (v) => hasIM(v) && v.endoscopy === "Barrett's segment";

// ---------- carcinoma morphology ----------

function sccMicroscopy(v) {
  const g = v.squamousNeoplasia;
  const variant = v.sccVariant || 'Conventional';
  if (g === 'SCC (invasive)') {
    if (variant === 'Basaloid') {
      return 'Invasive lobules and solid nests of basaloid malignant cells with scant cytoplasm, hyperchromatic nuclei, peripheral palisading and central comedo-type necrosis infiltrate the stroma, with focal squamous differentiation and microcystic spaces containing basophilic basement membrane-like material.';
    }
    if (variant === 'Verrucous') {
      return 'Broad, blunt bulbous rete projections of well-differentiated squamous epithelium with prominent surface hyperkeratosis, parakeratosis and minimal cytological atypia push into the underlying stroma with a uniformly pushing border.';
    }
    if (variant === 'Spindle cell / sarcomatoid') {
      return 'A biphasic invasive proliferation of malignant pleomorphic spindle cells arranged in fascicles and sheets merges with a conventional squamous cell carcinoma component, in keeping with spindle cell (sarcomatoid) squamous cell carcinoma.';
    }
    const dfx = v.squamousDiff;
    if (dfx === 'Well differentiated') return 'Invasive nests and cords of malignant squamous epithelium with prominent keratinisation, keratin pearls and conspicuous intercellular bridges infiltrate the lamina propria.';
    if (dfx === 'Moderately differentiated') return 'Invasive nests of malignant squamous epithelium with focal keratinisation and identifiable intercellular bridges infiltrate the lamina propria.';
    if (dfx === 'Poorly differentiated') return 'Sheets of malignant squamoid cells without keratin pearls or overt intercellular bridges infiltrate the lamina propria; squamous differentiation is confirmed by focal individual cell keratinisation.';
    return 'Nests of malignant squamous cells with keratinisation and intercellular bridges infiltrate the lamina propria, in keeping with invasive squamous cell carcinoma.';
  }
  if (g === 'SCC (superficial sampling)') {
    if (variant === 'Basaloid') {
      return 'Lobules and solid nests of basaloid malignant cells with hyperchromatic nuclei, peripheral palisading and central comedo-type necrosis are present; the biopsy is superficial and stromal invasion cannot be assessed.';
    }
    if (variant === 'Verrucous') {
      return 'Broad, bulbous projections of well-differentiated squamous epithelium with marked surface hyperkeratosis, parakeratosis and minimal cytological atypia are present; the biopsy is superficial and the invasive base cannot be assessed.';
    }
    if (variant === 'Spindle cell / sarcomatoid') {
      return 'Malignant pleomorphic spindle cells arranged in fascicles and sheets are present alongside atypical squamous epithelium; the biopsy is superficial and stromal invasion cannot be assessed.';
    }
    return 'Malignant squamous cells are present; the biopsy is superficial and stromal invasion cannot be assessed.';
  }
  return '';
}

function adenoMicroscopy(v) {
  const d = v.glandularDysplasia;
  const subtype = v.adenoSubtype || 'Tubular / conventional';
  const intramucosal = d === 'Intramucosal adenocarcinoma';
  if (subtype === 'Papillary') {
    return intramucosal
      ? 'Neoplastic papillary fronds with fibrovascular cores lined by atypical columnar epithelium infiltrate the lamina propria, in keeping with intramucosal papillary adenocarcinoma.'
      : 'Infiltrating papillary fronds with fibrovascular cores lined by atypical columnar epithelium are present within desmoplastic stroma, in keeping with invasive papillary adenocarcinoma.';
  }
  if (subtype === 'Mucinous') {
    return intramucosal
      ? 'Abundant extracellular mucin pools containing floating strips, glands and clusters of atypical columnar epithelium infiltrate the lamina propria, in keeping with intramucosal mucinous adenocarcinoma.'
      : 'Abundant extracellular mucin pools containing floating strips, glands and clusters of atypical columnar epithelium infiltrate the stroma, in keeping with invasive mucinous adenocarcinoma.';
  }
  if (subtype === 'Poorly cohesive / signet-ring cell') {
    return intramucosal
      ? 'Discohesive poorly cohesive tumour cells, including signet-ring cells with intracytoplasmic mucin displacing the nucleus to the periphery, infiltrate the lamina propria singly and in small clusters without gland formation, in keeping with intramucosal poorly cohesive adenocarcinoma.'
      : 'Discohesive poorly cohesive tumour cells, including signet-ring cells with intracytoplasmic mucin displacing the nucleus to the periphery, infiltrate the stroma singly and in small clusters without gland formation, in keeping with invasive poorly cohesive adenocarcinoma.';
  }
  const dfx = v.adenocaDiff;
  if (intramucosal) {
    const desc = dfx === 'Well differentiated' ? 'composed of well-formed neoplastic glands lined by atypical columnar epithelium'
      : dfx === 'Moderately differentiated' ? 'composed of moderately developed glands with focal cribriform architecture'
      : dfx === 'Poorly differentiated' ? 'forming poorly developed glands and solid sheets of atypical epithelium' : '';
    return `Neoplastic glands infiltrate the lamina propria${desc ? `, ${desc}` : ''}, in keeping with intramucosal adenocarcinoma.`;
  }
  const desc = dfx === 'Well differentiated' ? 'composed of well-formed infiltrating glands within desmoplastic stroma'
    : dfx === 'Moderately differentiated' ? 'composed of moderately developed glands with focal cribriform architecture within desmoplastic stroma'
    : dfx === 'Poorly differentiated' ? 'forming poorly developed glands and solid sheets within desmoplastic stroma' : '';
  return `Infiltrating malignant glands are present${desc ? `, ${desc}` : ''}, in keeping with invasive adenocarcinoma.`;
}

const OTHER_MALIGNANCY_MICRO = {
  'Small cell neuroendocrine carcinoma': 'Sheets and nests of small malignant cells with scant cytoplasm, finely granular chromatin, inconspicuous nucleoli and marked nuclear moulding infiltrate the stroma, with crush artefact, brisk mitotic activity and apoptotic debris, in keeping with small cell neuroendocrine carcinoma.',
  'Large cell neuroendocrine carcinoma': 'Organoid nests and trabeculae of medium-to-large malignant cells with coarse chromatin, prominent nucleoli and moderately abundant cytoplasm infiltrate the stroma, with brisk mitotic activity, in keeping with large cell neuroendocrine carcinoma.',
  'Adenosquamous carcinoma': 'Invasive nests of malignant squamous epithelium with keratinisation and intercellular bridges coexist with malignant glandular structures lined by atypical columnar epithelium, in keeping with adenosquamous carcinoma.'
};

const NECROSIS_MICRO = {
  Absent: 'Tumour necrosis is not identified.',
  Focal: 'Focal tumour necrosis is present.',
  Extensive: 'Extensive tumour necrosis is present.'
};

const LVI_MICRO = {
  'Not identified': 'Lymphovascular invasion is not identified.',
  Present: 'Lymphovascular invasion is present.'
};

// ---------- biomarkers (QMH OGJ / oesophageal panel, matching generators/gastric_lesions.js) ----------

const HER2_IHC = {
  'Score 0': 'HER2 (4B5) is negative (score 0).',
  'Score 1+': 'HER2 (4B5) is negative (score 1+).',
  'Score 2+': 'HER2 (4B5) is equivocal (score 2+).',
  'Score 3+': 'HER2 (4B5) is positive (score 3+).',
  'Cannot be determined': 'HER2 (4B5) cannot be assessed.'
};
const ISH_SHOWN = ['Score 2+', 'Cannot be determined'];

function ishText(v) {
  const s = v.her2Ish || 'Not performed';
  if (s === 'Pending') return 'HER2 dual ISH has been requested (result to follow).';
  if (s === 'Amplified') return 'HER2 dual ISH shows amplification.';
  if (s === 'Not amplified') return 'HER2 dual ISH shows no amplification.';
  if (s === 'Cannot be determined') return 'HER2 dual ISH cannot be assessed.';
  return '';
}

export function her2Text(v) {
  const s = v.her2 || 'Not performed';
  const ihc = HER2_IHC[s] || '';
  return [ihc, ihc && ISH_SHOWN.includes(s) ? ishText(v) : ''].filter(Boolean).join(' ');
}

const MMR_MICRO = {
  'Retained (MLH1, PMS2, MSH2, MSH6)': 'Immunohistochemistry shows retained nuclear expression of MLH1, PMS2, MSH2 and MSH6 in the tumour cells (mismatch repair proficient).',
  'Loss of MLH1 and PMS2': 'Immunohistochemistry shows loss of nuclear expression of MLH1 and PMS2 in the tumour cells, with retained MSH2 and MSH6 (mismatch repair deficient).',
  'Loss of MSH2 and MSH6': 'Immunohistochemistry shows loss of nuclear expression of MSH2 and MSH6 in the tumour cells, with retained MLH1 and PMS2 (mismatch repair deficient).',
  'Isolated loss of PMS2': 'Immunohistochemistry shows isolated loss of nuclear expression of PMS2 in the tumour cells, with retained MLH1, MSH2 and MSH6 (mismatch repair deficient).',
  'Isolated loss of MSH6': 'Immunohistochemistry shows isolated loss of nuclear expression of MSH6 in the tumour cells, with retained MLH1, PMS2 and MSH2 (mismatch repair deficient).'
};

export function pdl1Text(v) {
  const s = v.pdl1 || 'Not performed';
  const clone = v.pdl1Clone || '22C3';
  if (s === 'Cannot be determined') return `PD-L1 (${clone}) cannot be assessed.`;
  const cps = num(v.pdl1Cps);
  if (s !== 'Performed' || cps === null) return '';
  return `PD-L1 (${clone}) combined positive score is ${fmt(cps)}.`;
}

export function claudinText(v) {
  if (!hasAdeno(v)) return '';
  const s = v.claudin || 'Not performed';
  if (s === 'Cannot be determined') return 'Claudin 18.2 (43-14A) cannot be assessed.';
  if (s !== 'Positive' && s !== 'Negative') return '';
  return `Claudin 18.2 (43-14A) is ${s.toLowerCase()}.`;
}

const PENDING_IHC = [['her2', 'HER2'], ['mmr', 'mismatch repair'], ['pdl1', 'PD-L1'], ['claudin', 'claudin 18.2']];

export function pendingText(v) {
  const ihc = PENDING_IHC
    .filter(([f]) => (f === 'claudin' ? hasAdeno(v) : true) && v[f] === 'Pending')
    .map(([, name]) => name);
  if (!ihc.length) return '';
  const many = ihc.length > 1;
  const what = listJoin(ihc);
  return `${what.charAt(0).toUpperCase()}${what.slice(1)} immunohistochemistry ${many ? 'have' : 'has'} been requested (result${many ? 's' : ''} to follow).`;
}

export function biomarkerText(v) {
  if (!hasCarcinoma(v)) return '';
  return [her2Text(v), MMR_MICRO[v.mmr] || '', pdl1Text(v), claudinText(v), pendingText(v)].filter(Boolean).join(' ');
}

// ---------- microscopy ----------

export function microscopy(part) {
  const v = part.values;
  const sq = hasSquamous(v);
  const col = hasColumnar(v);
  const sentences = [];

  const piecePrefix = v.pieceCount === 'Single piece' ? 'a piece of ' : v.pieceCount === 'Multiple pieces' ? 'pieces of ' : '';
  const columnarDesc = hasIM(v) ? 'showing intestinal metaplasia with goblet cells' : 'of cardiac type without goblet cells';
  if (v.mucosa === 'Squamous and columnar') sentences.push(`Sections show ${piecePrefix}squamous and columnar mucosa.`);
  else if (v.mucosa === 'Columnar') sentences.push(`Sections show ${piecePrefix}columnar mucosa ${columnarDesc}.`);
  else sentences.push(`Sections show ${piecePrefix}squamous mucosa.`);

  if (sq) {
    const changes = [];
    if (v.basalHyperplasia === 'Present') changes.push('basal cell hyperplasia');
    if (v.papillae === 'Present') changes.push('papillary elongation');
    if (v.spongiosis === 'Present') changes.push('intercellular oedema');
    const eos = eosCount(v);
    let eosText = '';
    if (eos >= EOE_THRESHOLD) {
      eosText = `up to ${fmt(eos)} intraepithelial eosinophils per high power field`;
      if (v.eosFeatures === 'Present') eosText += ', including eosinophil microabscesses and surface layering';
    } else if (eos > 0) {
      eosText = `scattered intraepithelial eosinophils (up to ${fmt(eos)} per high power field)`;
    }
    if (changes.length && eosText) sentences.push(`The squamous epithelium shows ${listJoin(changes)}, with ${eosText}.`);
    else if (changes.length) sentences.push(`The squamous epithelium shows ${listJoin(changes)}.`);
    else if (eosText) sentences.push(`The squamous epithelium shows ${eosText}.`);
    else sentences.push('The squamous epithelium is of normal thickness and maturation with no significant intraepithelial eosinophilia.');
    if (v.fibrosis === 'Present') sentences.push('The lamina propria shows fibrosis.');
    if (v.lymphocytes === 'Increased') sentences.push('Intraepithelial lymphocytes are increased.');
  }

  const activity = v.activity === 'Neutrophils' ? 'Neutrophils are present within the epithelium.'
    : v.activity === 'Erosion' ? 'There is surface erosion with neutrophils and granulation tissue.'
    : v.activity === 'Ulceration' ? 'There is ulceration with fibrinopurulent debris and granulation tissue.' : '';
  if (sq && activity) sentences.push(activity);

  if (v.candida === 'Present') sentences.push('Fungal hyphae and spores consistent with Candida are present within the superficial squamous debris.');

  if (sq) {
    const g = v.squamousNeoplasia;
    if (g === 'Low grade dysplasia') sentences.push('There is low grade squamous dysplasia, with cytological atypia confined to the lower half of the epithelium.');
    else if (g === 'High grade dysplasia') sentences.push('There is high grade squamous dysplasia, with full-thickness cytological atypia and loss of maturation.');
    else if (g === 'SCC (invasive)' || g === 'SCC (superficial sampling)') sentences.push(sccMicroscopy(v));
  }

  if (col) {
    if (hasIM(v)) {
      if (sq) sentences.push('The columnar mucosa shows intestinal metaplasia with goblet cells.');
      if (v.endoscopy === 'GOJ / Z-line') sentences.push('Intestinal metaplasia at the gastro-oesophageal junction does not in itself establish Barrett\'s oesophagus.');
      else if (v.endoscopy === 'Not stated') sentences.push('Correlation with the endoscopic extent of columnar mucosa is required to establish Barrett\'s oesophagus.');
    } else if (sq) {
      sentences.push('The columnar mucosa is of cardiac type without goblet cells.');
    }
    if (!sq && activity) sentences.push(activity);
    const d = v.glandularDysplasia;
    if (d === 'Indefinite') sentences.push('There is nuclear enlargement and stratification in the setting of active inflammation, indefinite for dysplasia.');
    else if (d === 'Low grade') sentences.push('There is low grade dysplasia, with nuclear stratification and hyperchromasia extending to the surface epithelium.');
    else if (d === 'High grade') sentences.push('There is high grade dysplasia, with marked nuclear pleomorphism, loss of polarity and architectural complexity.');
    else if (d === 'Intramucosal adenocarcinoma' || d === 'Invasive adenocarcinoma') sentences.push(adenoMicroscopy(v));
    if (v.hpylori === 'Present') sentences.push('Helicobacter-like organisms are identified.');
  }

  if (hasOtherMalignancy(v) && OTHER_MALIGNANCY_MICRO[v.otherMalignancy]) {
    sentences.push(OTHER_MALIGNANCY_MICRO[v.otherMalignancy]);
  }

  if (hasCarcinoma(v)) {
    if (NECROSIS_MICRO[v.tumourNecrosis]) sentences.push(NECROSIS_MICRO[v.tumourNecrosis]);
    if (LVI_MICRO[v.lviBiopsy]) sentences.push(LVI_MICRO[v.lviBiopsy]);
    const bio = biomarkerText(v);
    if (bio) sentences.push(bio);
  }

  if (squamousGrade(v) === 0 && glandularGrade(v) === 0 && !hasOtherMalignancy(v)) {
    sentences.push('There is no evidence of dysplasia or malignancy.');
  }

  const notes = (v.additionalNotes || '').trim();
  if (notes) sentences.push(notes);
  return `(${part.label}) ${sentences.join(' ')}`;
}

// ---------- diagnosis ----------

const SCC_VARIANT_DX = {
  Basaloid: 'BASALOID SQUAMOUS CELL CARCINOMA',
  Verrucous: 'VERRUCOUS SQUAMOUS CELL CARCINOMA',
  'Spindle cell / sarcomatoid': 'SPINDLE CELL (SARCOMATOID) SQUAMOUS CELL CARCINOMA'
};

function squamousClause(v) {
  if (!hasSquamous(v)) return '';
  const g = v.squamousNeoplasia;
  const sccHead = SCC_VARIANT_DX[v.sccVariant] || 'SQUAMOUS CELL CARCINOMA';
  if (g === 'SCC (invasive)') return `INVASIVE ${sccHead}`;
  if (g === 'SCC (superficial sampling)') return `${sccHead}; invasion cannot be assessed in this superficial biopsy`;
  if (g === 'High grade dysplasia') return 'HIGH GRADE SQUAMOUS DYSPLASIA';
  if (g === 'Low grade dysplasia') return 'LOW GRADE SQUAMOUS DYSPLASIA';

  const eos = eosCount(v);
  const activity = v.activity === 'Erosion' ? ', with erosion' : v.activity === 'Ulceration' ? ', with ulceration' : '';
  if (eos >= EOE_THRESHOLD) {
    return `MARKED INTRAEPITHELIAL EOSINOPHILIA (peak ${fmt(eos)} eosinophils/hpf)${activity}, consistent with eosinophilic oesophagitis in the appropriate clinical context`;
  }
  if (refluxPattern(v)) return `REFLUX OESOPHAGITIS${activity}`;
  if (v.lymphocytes === 'Increased') return 'LYMPHOCYTIC OESOPHAGITIS PATTERN';
  if (v.candida === 'Present') return 'CANDIDA OESOPHAGITIS';
  return hasColumnar(v) || hasOtherMalignancy(v) ? '' : 'SQUAMOUS MUCOSA WITH NO SIGNIFICANT HISTOLOGICAL ABNORMALITY';
}

const ADENO_SUBTYPE_DX = {
  Papillary: 'PAPILLARY ADENOCARCINOMA',
  Mucinous: 'MUCINOUS ADENOCARCINOMA',
  'Poorly cohesive / signet-ring cell': 'POORLY COHESIVE (SIGNET-RING CELL) ADENOCARCINOMA'
};

function columnarClause(v) {
  if (!hasColumnar(v)) return '';
  const im = hasIM(v);
  const base = im
    ? (isBarrett(v) ? "BARRETT'S OESOPHAGUS (COLUMNAR MUCOSA WITH INTESTINAL METAPLASIA)" : 'COLUMNAR MUCOSA WITH INTESTINAL METAPLASIA')
    : 'COLUMNAR (CARDIAC-TYPE) MUCOSA WITHOUT INTESTINAL METAPLASIA';
  const d = v.glandularDysplasia;
  const adenoHead = ADENO_SUBTYPE_DX[v.adenoSubtype] || 'ADENOCARCINOMA';
  const bg = im ? (isBarrett(v) ? " arising in Barrett's oesophagus" : ' with background intestinal metaplasia') : '';
  if (d === 'Invasive adenocarcinoma') return `INVASIVE ${adenoHead}${bg}`;
  if (d === 'Intramucosal adenocarcinoma') return `INTRAMUCOSAL ${adenoHead}${bg}`;
  if (d === 'High grade') return `${base} WITH HIGH GRADE DYSPLASIA`;
  if (d === 'Low grade') return `${base} WITH LOW GRADE DYSPLASIA`;
  if (d === 'Indefinite') return `${base}, INDEFINITE FOR DYSPLASIA`;
  return base;
}

export function diagnosis(part, ctx) {
  const v = part.values;
  const otherClause = hasOtherMalignancy(v) ? v.otherMalignancy.toUpperCase() : '';
  const clauses = [otherClause, squamousClause(v), columnarClause(v)].filter(Boolean);
  const extras = [];
  if (hasCarcinoma(v) && v.lviBiopsy === 'Present') extras.push('lymphovascular invasion present');
  // Candida alongside another primary finding.
  if (v.candida === 'Present' && !clauses.includes('CANDIDA OESOPHAGITIS')) extras.push('Candida hyphae present');
  if (hasColumnar(v) && v.hpylori === 'Present') extras.push('Helicobacter-like organisms present');
  const neoplastic = squamousGrade(v) > 0 || glandularGrade(v) > 0 || hasOtherMalignancy(v);
  // Columnar (Barrett's or cardiac-type) lines keep their dysplasia status; squamous findings stand alone.
  if (!neoplastic && hasColumnar(v)) extras.push('no evidence of dysplasia or malignancy');
  return `(${part.label}) ${organPhrase(part, ctx)} - ${[...clauses, ...extras].join('; ')}`;
}

// ---------- case summary ----------

const GLANDULAR_TEXT = { 1: 'indefinite for dysplasia', 2: 'low grade dysplasia', 3: 'high grade dysplasia', 4: 'intramucosal adenocarcinoma', 5: 'invasive adenocarcinoma' };
const SQUAMOUS_TEXT = { 1: 'low grade squamous dysplasia', 2: 'high grade squamous dysplasia', 3: 'squamous cell carcinoma', 4: 'invasive squamous cell carcinoma' };
const partList = (parts) => (parts.length === 1 ? `part ${parts[0].label}` : `parts ${listJoin(parts.map((p) => p.label))}`);

/** One SUMMARY line for multi-level series; omitted for single parts or when the option is off. */
export function summary(parts, ctx) {
  if (parts.length < 2 || ctx.options.summary === false) return '';
  const bits = [];

  const otherTypes = [...new Set(parts.filter((p) => hasOtherMalignancy(p.values)).map((p) => p.values.otherMalignancy))];
  for (const t of otherTypes) {
    bits.push(`${t.toLowerCase()} in ${partList(parts.filter((p) => p.values.otherMalignancy === t))}`);
  }

  const sqTop = Math.max(...parts.map((p) => squamousGrade(p.values)));
  if (sqTop > 0) bits.push(`${SQUAMOUS_TEXT[sqTop]} in ${partList(parts.filter((p) => squamousGrade(p.values) === sqTop))}`);

  const imParts = parts.filter((p) => hasIM(p.values));
  if (imParts.length) {
    bits.push(`intestinal metaplasia in ${partList(imParts)}`);
    const glTop = Math.max(...parts.map((p) => glandularGrade(p.values)));
    if (glTop > 0) bits.push(`highest grade ${GLANDULAR_TEXT[glTop]} (${partList(parts.filter((p) => glandularGrade(p.values) === glTop))})`);
    else bits.push('no dysplasia');
  } else {
    const glTop = Math.max(...parts.map((p) => glandularGrade(p.values)));
    if (glTop > 0) bits.push(`${GLANDULAR_TEXT[glTop]} in ${partList(parts.filter((p) => glandularGrade(p.values) === glTop))}`);
  }

  const counts = parts.map((p) => eosCount(p.values));
  const peak = Math.max(...counts);
  if (peak >= EOE_THRESHOLD) {
    const above = counts.filter((c) => c >= EOE_THRESHOLD).length;
    const levels = parts.filter((p) => hasSquamous(p.values)).length;
    const peakParts = parts.filter((p) => eosCount(p.values) === peak);
    bits.push(`peak eosinophil count ${fmt(peak)}/hpf (${partList(peakParts)}); ${EOE_THRESHOLD} or more eosinophils/hpf in ${above} of ${levels} levels sampled, consistent with eosinophilic oesophagitis in the appropriate clinical context`);
  }

  if (!bits.length) return '';
  const text = bits.join('; ');
  return `SUMMARY: ${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

// ---------- clinical checks (Checks panel only, never printed in report prose) ----------

export function validate(part) {
  const v = part.values || {};
  const { out, at, warn } = checks();
  const info = (m, f) => at('info', m, f);

  if (hasColumnar(v) && v.glandularDysplasia === 'High grade') {
    info('Columnar high-grade dysplasia: confirm with a second pathologist and correlate with endoscopic findings.', 'glandularDysplasia');
  }

  if (hasCarcinoma(v)) {
    if (v.her2 === 'Score 2+' && (!v.her2Ish || v.her2Ish === 'Not performed')) {
      warn('HER2 score 2+ is equivocal: perform and record HER2 dual ISH (or mark Pending).', 'her2Ish');
    }
    if (v.pdl1 === 'Performed') {
      const cps = num(v.pdl1Cps);
      if (blank(v.pdl1Cps)) {
        warn('PD-L1 is marked Performed: enter the combined positive score (CPS).', 'pdl1Cps');
      } else if (cps === null || cps < 0 || cps > 100) {
        warn('PD-L1 combined positive score (CPS) should be between 0 and 100.', 'pdl1Cps');
      }
    }
    const isInvasiveAdeno = hasColumnar(v) && v.glandularDysplasia === 'Invasive adenocarcinoma';
    const recorded = (val) => !blank(val) && val !== 'Not performed';
    if (isInvasiveAdeno && ![v.her2, v.mmr, v.pdl1].some(recorded)) {
      info('Invasive oesophageal/OGJ adenocarcinoma: consider HER2, MMR, PD-L1 and claudin 18.2 biomarker panel if advanced or unresectable.', 'her2');
    }
  }

  return out;
}

export default { specimenName, microscopy, diagnosis, summary, validate };
