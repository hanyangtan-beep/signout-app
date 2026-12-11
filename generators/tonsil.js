// Tonsils / adenoids generator. Pure functions: (part, ctx) -> string.
// Benign resection template (Phase 4b, roadmap item 19). Blocks:
//   macro      "(A) Received in formalin are two tonsils labelled left and right. The left tonsil measures 2.5 x 2 x 1.5 cm and weighs 4 g; ... Representative sections in 2 blocks."
//   blockKey   "(A) (1) Left tonsil. (2) Right tonsil."
//   microscopy "(A) Sections of the tonsils show reactive lymphoid follicles with germinal centres. The surface is covered by benign squamous epithelium. ..."
//   diagnosis  "(A) TONSILS, bilateral, tonsillectomy - REACTIVE FOLLICULAR LYMPHOID HYPERPLASIA WITH CHRONIC TONSILLITIS; actinomyces colonies present"
// Squamous cell carcinoma gives a short capitalised line only; the synoptic report belongs to
// the QMH head and neck cancer template (the schema's auto snippet says so in the COMMENT block).
// The asymmetric-tonsil flag (atypical lymphoid infiltrate) auto-ticks the lymphoma / p16 / EBER comment.
// Wording is protected by tests/tonsil.test.js — change it only deliberately.

import { checks } from './_house.js';

const num = (v) => {
  const n = parseFloat(String(v ?? '').trim());
  return Number.isFinite(n) ? n : null;
};
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(n).replace(/\.0+$/, ''));

export const BILATERAL = 'Bilateral tonsils, tonsillectomy';
export const LEFT = 'Left tonsil, tonsillectomy';
export const RIGHT = 'Right tonsil, tonsillectomy';
export const ADENOIDS = 'Adenoids, adenoidectomy';
export const BIOPSY = 'Tonsil, biopsy';

export const NEGATIVE = 'No evidence of dysplasia or malignancy';
export const SCC = 'Squamous cell carcinoma - see comment (QMH head and neck template)';
export const ATYPICAL = 'Present - see comment';

export const hasNeoplasm = (v) => !!v.neoplasia && v.neoplasia !== NEGATIVE;
const isAtypical = (v) => v.atypicalInfiltrate === ATYPICAL;

/** Specimen type from the select; unknown / blank values fall back to bilateral tonsils. */
export function specimenType(v) {
  const s = String(v.specimenName || '').trim();
  if ([LEFT, RIGHT, ADENOIDS, BIOPSY].includes(s)) return s;
  return BILATERAL;
}

/** Free-text size: "2.5x2x1.5" -> "2.5 x 2 x 1.5 cm"; "12 mm" unchanged. */
function sizeText(raw) {
  let s = String(raw || '').trim().replace(/\s*[xX×]\s*/g, ' x ');
  if (!s) return '';
  if (!/cm|mm/i.test(s)) s += ' cm';
  return s;
}

/** "right tonsil" from the biopsy site field (lower-cased, trailing punctuation dropped). */
function biopsySite(v) {
  const s = String(v.biopsySite || '').trim().replace(/[.,;\s]+$/, '');
  if (!s) return '';
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/** "Bilateral tonsils, tonsillectomy" / "Tonsil, right tonsil, biopsy". */
export function specimenName(part) {
  const v = part.values;
  const type = specimenType(v);
  if (type === BIOPSY) {
    const site = biopsySite(v);
    return site ? `Tonsil, ${site}, biopsy` : 'Tonsil, biopsy';
  }
  return type;
}

/** "TONSILS, bilateral, tonsillectomy" / "LEFT TONSIL, tonsillectomy" / "ADENOIDS, adenoidectomy" / "TONSIL, right tonsil, biopsy". */
export function organPhrase(part) {
  const v = part.values;
  switch (specimenType(v)) {
    case LEFT: return 'LEFT TONSIL, tonsillectomy';
    case RIGHT: return 'RIGHT TONSIL, tonsillectomy';
    case ADENOIDS: return 'ADENOIDS, adenoidectomy';
    case BIOPSY: {
      const site = biopsySite(v);
      return site ? `TONSIL, ${site}, biopsy` : 'TONSIL, biopsy';
    }
    default: return 'TONSILS, bilateral, tonsillectomy';
  }
}

// ---------- macroscopic description ----------

/** "measures 2.5 x 2 x 1.5 cm and weighs 4 g" (either clause may be absent; '' when both blank). */
function measureWeigh(sizeRaw, weightRaw, verbs = ['measures', 'weighs']) {
  const size = sizeText(sizeRaw);
  const w = num(weightRaw);
  const bits = [];
  if (size) bits.push(`${verbs[0]} ${size}`);
  if (w !== null) bits.push(`${verbs[1]} ${fmt(w)} g`);
  return bits.join(' and ');
}

function surfaceSentence(v, plural) {
  const surf = plural ? 'The surfaces are' : 'The surface is';
  const cut = plural ? 'the cut surfaces are' : 'the cut surface is';
  const cutWord = {
    Unremarkable: 'unremarkable',
    Fibrotic: 'fibrotic',
    Nodular: 'nodular',
    Haemorrhagic: 'haemorrhagic'
  }[v.cutSurface];
  let surfWord;
  switch (v.surface) {
    case 'Unremarkable': surfWord = 'unremarkable'; break;
    case 'Ulcerated': surfWord = 'ulcerated'; break;
    case 'Asymmetric - larger side': surfWord = plural ? `asymmetric, the ${String(v.largerSide || 'left').toLowerCase()} being the larger` : 'cryptic'; break;
    case 'Cryptic with debris': surfWord = 'cryptic'; break;
    default: surfWord = '';
  }
  const out = [];
  if (surfWord && cutWord) out.push(`${surf} ${surfWord} and ${cut} ${cutWord}.`);
  else if (surfWord) out.push(`${surf} ${surfWord}.`);
  else if (cutWord) out.push(`${cut.charAt(0).toUpperCase()}${cut.slice(1)} ${cutWord}.`);
  if (v.cutSurface === 'Mass - describe') {
    const desc = String(v.cutSurfaceMass || '').trim().replace(/\.$/, '');
    out.push(desc ? `On sectioning there is a mass: ${desc}.` : 'On sectioning there is a mass.');
  }
  return out;
}

function blockCount(v, fallback = 2) {
  return Math.max(1, Math.round(num(v.blocks) ?? fallback));
}
const blockNoun = (n) => (n === 1 ? 'block' : 'blocks');

export function macro(part, ctx) {
  if (ctx?.options?.macro === false) return '';
  const v = part.values;
  const type = specimenType(v);
  const s = [];
  const blocks = blockCount(v);

  if (type === BILATERAL) {
    s.push('Received in formalin are two tonsils labelled left and right.');
    const left = measureWeigh(v.leftSize, v.leftWeight);
    const right = measureWeigh(v.rightSize, v.rightWeight);
    if (left && right) s.push(`The left tonsil ${left}; the right tonsil ${right}.`);
    else if (left) s.push(`The left tonsil ${left}.`);
    else if (right) s.push(`The right tonsil ${right}.`);
    s.push(...surfaceSentence(v, true));
    s.push(`Representative sections in ${blocks} ${blockNoun(blocks)}.`);
  } else if (type === LEFT || type === RIGHT) {
    const side = type === LEFT ? 'left' : 'right';
    const m = measureWeigh(type === LEFT ? v.leftSize : v.rightSize, type === LEFT ? v.leftWeight : v.rightWeight, ['measuring', 'weighing']);
    s.push(`Received in formalin is a ${side} tonsil${m ? ` ${m}` : ''}.`);
    s.push(...surfaceSentence(v, false));
    s.push(`Representative sections in ${blocks} ${blockNoun(blocks)}.`);
  } else if (type === ADENOIDS) {
    const size = sizeText(v.aggregateSize);
    const w = num(v.aggregateWeight);
    const bits = [];
    if (size) bits.push(`measuring ${size} in aggregate`);
    if (w !== null) bits.push(`weighing ${fmt(w)} g`);
    s.push(`Received in formalin are multiple fragments of adenoid tissue${bits.length ? ` ${bits.join(' and ')}` : ''}.`);
    if (v.surface === 'Ulcerated') s.push('The surface is focally ulcerated.');
    if (v.cutSurface === 'Mass - describe') s.push(...surfaceSentence({ ...v, surface: '', cutSurface: 'Mass - describe' }, true));
    s.push(`All embedded in ${blocks} ${blockNoun(blocks)}.`);
  } else {
    const size = sizeText(v.aggregateSize);
    s.push(`Received in formalin is a piece of tissue${size ? ` measuring ${size}` : ''}.`);
    s.push(`All embedded in ${blocks} ${blockNoun(blocks)}.`);
  }
  return `(${part.label}) ${s.join(' ')}`;
}

/** "(1)" or "(1-2)" for a block range. */
const range = (from, to) => (from === to ? `(${from})` : `(${from}-${to})`);

export function blockKey(part, ctx) {
  if (ctx?.options?.macro === false) return '';
  const v = part.values;
  const type = specimenType(v);
  const blocks = blockCount(v);
  let key;
  if (type === BILATERAL) {
    const leftN = Math.max(1, Math.ceil(blocks / 2));
    const rightN = Math.max(1, blocks - leftN);
    key = `${range(1, leftN)} Left tonsil. ${range(leftN + 1, leftN + rightN)} Right tonsil.`;
  } else if (type === LEFT) key = `${range(1, blocks)} Left tonsil.`;
  else if (type === RIGHT) key = `${range(1, blocks)} Right tonsil.`;
  else if (type === ADENOIDS) key = `${range(1, blocks)} Adenoids, all embedded.`;
  else key = `${range(1, blocks)} Tonsil biopsy, all embedded.`;
  return `(${part.label}) ${key}`;
}

// ---------- microscopy ----------

const ticked = (a) => (Array.isArray(a) ? a : []);

const HPV_ASSOC = 'HPV-associated (non-keratinising)';
const HPV_INDEP = 'HPV-independent (keratinising)';
const P16_NOT_DONE = 'Not performed';
const P16_BLOCK = 'Block positive';
const P16_NEG = 'Negative';
const P16_PATCHY = 'Patchy / non-block';

function subject(type) {
  if (type === BILATERAL) return 'Sections of the tonsils';
  if (type === ADENOIDS) return 'Sections of the adenoids';
  return 'Sections of the tonsil';
}

function atypicalLymphoidSentences(v) {
  const workup = ticked(v.lymphoidWorkup);
  const expanded = workup.includes('Expanded monotonous lymphoid population');
  const effaced = workup.includes('Effacement of follicular architecture');
  const ihcReq = workup.includes('Lymphoid IHC panel requested (CD20, CD3, BCL2, Ki-67, EBER)');
  const out = [];
  if (expanded && effaced) {
    out.push('In addition, there is an atypical lymphoid infiltrate characterised by an expanded monotonous lymphoid population with effacement of the follicular architecture (see comment).');
  } else if (expanded) {
    out.push('In addition, there is an atypical lymphoid infiltrate characterised by an expanded monotonous lymphoid population (see comment).');
  } else if (effaced) {
    out.push('In addition, there is an atypical lymphoid infiltrate with effacement of the follicular architecture (see comment).');
  } else {
    out.push('In addition, there is an atypical lymphoid infiltrate (see comment).');
  }
  if (ihcReq) {
    out.push('A lymphoid immunohistochemistry panel (CD20, CD3, BCL2, Ki-67 and EBER in situ hybridisation) has been requested; a supplementary report will follow.');
  }
  return out;
}

function sccSentences(v) {
  const out = [];
  if (v.sccHpvStatus === HPV_ASSOC) {
    out.push('In addition, there is an invasive non-keratinising squamous cell carcinoma (HPV-associated morphology), arranged in lobules and sheets of atypical basaloid squamous cells with high nuclear-to-cytoplasmic ratios, minimal keratinisation and brisk mitotic activity (see comment).');
  } else if (v.sccHpvStatus === HPV_INDEP) {
    out.push('In addition, there is an invasive keratinising squamous cell carcinoma (HPV-independent morphology), composed of infiltrating nests and cords of atypical squamous cells with abundant eosinophilic cytoplasm, keratin pearls and stromal desmoplasia (see comment).');
  } else {
    out.push('In addition, there is an invasive squamous cell carcinoma (see comment).');
  }

  const feats = ticked(v.sccFeatures);
  const basaloid = feats.includes('Basaloid morphology');
  const comedo = feats.includes('Comedo-type necrosis');
  if (basaloid && comedo) out.push('Basaloid morphology and comedo-type necrosis are present.');
  else if (basaloid) out.push('Basaloid morphology is noted.');
  else if (comedo) out.push('Comedo-type necrosis is present.');

  const lvi = feats.includes('Lymphovascular invasion');
  const pni = feats.includes('Perineural invasion');
  if (lvi && pni) out.push('Lymphovascular and perineural invasion are identified.');
  else if (lvi) out.push('Lymphovascular invasion is identified.');
  else if (pni) out.push('Perineural invasion is identified.');

  if (v.p16 === P16_BLOCK) {
    out.push('Immunohistochemistry for p16 shows strong, diffuse nuclear and cytoplasmic (block-type) positivity.');
  } else if (v.p16 === P16_NEG) {
    out.push('Immunohistochemistry for p16 is negative.');
  } else if (v.p16 === P16_PATCHY) {
    out.push('Immunohistochemistry for p16 shows patchy, non-block staining.');
  }
  return out;
}

export function microscopy(part) {
  const v = part.values;
  const type = specimenType(v);
  const s = [];
  if (v.lymphoidHyperplasia === 'Unremarkable lymphoid tissue') s.push(`${subject(type)} show unremarkable lymphoid tissue.`);
  else s.push(`${subject(type)} show reactive lymphoid follicles with germinal centres.`);

  if (v.epithelium === 'Benign respiratory (adenoids)') s.push('The surface is covered by benign respiratory epithelium.');
  else if (v.epithelium === 'Ulcerated') s.push('The surface epithelium is ulcerated with granulation tissue.');
  else if (v.epithelium) s.push('The surface is covered by benign squamous epithelium.');

  if (v.cryptitis === 'Present') s.push('The crypts contain keratinous debris and neutrophils, in keeping with cryptitis.');
  if (v.actinomyces === 'Present') s.push('A few colonies of actinomyces are noted on the surface.');
  if (v.fibrosis === 'Present') s.push(type === ADENOIDS ? 'There is stromal fibrosis.' : 'There is stromal fibrosis, in keeping with chronic tonsillitis.');
  if (isAtypical(v)) s.push(...atypicalLymphoidSentences(v));
  if (hasNeoplasm(v)) s.push(...sccSentences(v));
  else if (!isAtypical(v)) s.push('There is no evidence of dysplasia or malignancy.');
  const notes = String(v.additionalNotes || '').trim();
  if (notes) s.push(notes);
  return `(${part.label}) ${s.join(' ')}`;
}

// ---------- diagnosis ----------

function sccDiagnosisClause(v) {
  const quals = [];
  if (v.sccHpvStatus === HPV_ASSOC) quals.push('HPV-associated (non-keratinising)');
  else if (v.sccHpvStatus === HPV_INDEP) quals.push('HPV-independent (keratinising)');
  if (v.p16 === P16_BLOCK) quals.push('p16 block positive');
  else if (v.p16 === P16_NEG) quals.push('p16 negative');
  else if (v.p16 === P16_PATCHY) quals.push('p16 patchy / non-block');
  return quals.length ? `SQUAMOUS CELL CARCINOMA, ${quals.join(', ')}` : 'SQUAMOUS CELL CARCINOMA';
}

/** Main entity in capitals. */
function mainClause(v, type) {
  const chronic = v.cryptitis === 'Present' || v.fibrosis === 'Present';
  const reactive = v.lymphoidHyperplasia !== 'Unremarkable lymphoid tissue';
  if (type === BIOPSY) return reactive ? 'REACTIVE LYMPHOID HYPERPLASIA' : '';
  if (type === ADENOIDS) return reactive ? 'REACTIVE LYMPHOID HYPERPLASIA' : 'UNREMARKABLE LYMPHOID TISSUE';
  if (reactive) return chronic ? 'REACTIVE FOLLICULAR LYMPHOID HYPERPLASIA WITH CHRONIC TONSILLITIS' : 'REACTIVE FOLLICULAR LYMPHOID HYPERPLASIA';
  return chronic ? 'CHRONIC TONSILLITIS' : 'UNREMARKABLE LYMPHOID TISSUE';
}

export function diagnosis(part) {
  const v = part.values;
  const type = specimenType(v);
  const clauses = [];
  if (hasNeoplasm(v)) {
    clauses.push(sccDiagnosisClause(v));
    const main = mainClause(v, type);
    if (main) clauses.push(main.toLowerCase());
    if (v.actinomyces === 'Present') clauses.push('actinomyces colonies present');
    clauses.push('see comment');
  } else if (isAtypical(v)) {
    const main = mainClause(v, type);
    if (main) clauses.push(main);
    clauses.push('ATYPICAL LYMPHOID INFILTRATE - SEE COMMENT');
    if (v.actinomyces === 'Present') clauses.push('actinomyces colonies present');
  } else if (type === BIOPSY) {
    // House form: "TONSIL, right tonsil, biopsy - NO EVIDENCE OF MALIGNANCY" (hyperplasia stays in the microscopy).
    clauses.push('NO EVIDENCE OF MALIGNANCY');
    if (v.actinomyces === 'Present') clauses.push('actinomyces colonies present');
    if (v.epithelium === 'Ulcerated') clauses.push('surface ulceration');
  } else {
    clauses.push(mainClause(v, type));
    if (v.actinomyces === 'Present') clauses.push('actinomyces colonies present');
    if (v.epithelium === 'Ulcerated') clauses.push('surface ulceration');
  }
  return `(${part.label}) ${organPhrase(part)} - ${clauses.filter(Boolean).join('; ')}`;
}

// ---------- validation (Checks panel only; never printed in report prose) ----------

export function validate(part) {
  const v = part?.values || {};
  const { out, at, warn } = checks();
  const info = (m, f) => at('info', m, f);

  if (hasNeoplasm(v)) {
    const p16Val = v.p16 || P16_NOT_DONE;
    if (p16Val === P16_NOT_DONE) {
      info(
        'Oropharyngeal squamous cell carcinoma without p16 recorded: p16 immunohistochemistry is recommended as a surrogate marker for HPV-associated oropharyngeal SCC.',
        'p16'
      );
    }
    const discordant = (v.sccHpvStatus === HPV_ASSOC && p16Val === P16_NEG)
      || (v.sccHpvStatus === HPV_INDEP && p16Val === P16_BLOCK);
    if (discordant) {
      warn(
        'HPV morphology and p16 immunohistochemistry are discordant: review p16 staining (block-type >=70% nuclear and cytoplasmic threshold) and consider high-risk HPV ISH/PCR correlation.',
        'p16'
      );
    }
    info(
      'Oropharyngeal carcinoma identified: use the full Hypopharynx / Oropharynx Carcinoma synoptic template (hypopharynx_oropharynx_carcinoma) if resection staging is needed.',
      'neoplasia'
    );
  }
  if (isAtypical(v)) {
    info(
      'Atypical lymphoid infiltrate / lymphoma suspicion: correlate with a lymphoid immunohistochemistry panel (CD20, CD3, BCL2, Ki-67, EBER ISH) and clonality studies.',
      'atypicalInfiltrate'
    );
  }
  return out;
}

export default { specimenName, macro, blockKey, microscopy, diagnosis, validate };
