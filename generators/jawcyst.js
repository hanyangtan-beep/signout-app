import { stripDot, checks } from './_house.js';
// Dental / jaw cyst (enucleation / curettage / apicectomy) generator. Pure functions: (part, ctx) -> string.
// Blocks produced:
//   specimens  "Mandible, left posterior, 36 region, enucleation"
//   macro      "(A) Received in formalin are multiple fragments of cyst wall measuring 1.5 x 1 x 0.3 cm in aggregate,
//               together with a tooth root. All soft tissue embedded in 1 block; the tooth is not processed."
//   blockKey   "(A) (1) Cyst wall, all embedded. Tooth retained, not processed."
//   microscopy "(A) Sections show a cyst lined by non-keratinised stratified squamous epithelium of variable thickness
//               with arcading, supported by a fibrous wall containing a moderate chronic inflammatory infiltrate,
//               cholesterol clefts and foamy macrophages. Rushton bodies are seen within the lining. The findings are
//               those of a radicular cyst. There is no evidence of dysplasia or malignancy."
//   diagnosis  "(A) MANDIBLE, left posterior, enucleation - RADICULAR CYST"
// Roadmap Phase 4b item 18. The odontogenic tumour option gives a short diagnosis line only; the schema snippet
// `jaw_cyst_tumour_template` adds the comment pointing to the QMH head and neck template. OKC and glandular
// odontogenic cyst auto-tick their recurrence snippets. Wording is protected by tests/jawcyst.test.js.

const num = (v) => {
  const n = parseFloat(String(v ?? '').trim());
  return Number.isFinite(n) ? n : null;
};
const fmt = (n) => (Number.isInteger(n) ? String(n) : String(n).replace(/\.0+$/, ''));
const listJoin = (items) => {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a[0] || '';
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};
const lc1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : '');
const dash = (s) => String(s || '').replace(/[\u2013\u2014]/g, '-');

export const TUMOUR = 'Odontogenic tumour - see comment';
export const GRANULOMA = 'Periapical granuloma (no lining)';
export const OKC = 'Odontogenic keratocyst';
export const isTumour = (v) => dash(v.cystType) === TUMOUR;
export const isGranuloma = (v) => v.cystType === GRANULOMA;

/** "1.5x1x0.3" -> "1.5 x 1 x 0.3 cm"; '' when blank. */
export function sizePhrase(raw) {
  let s = String(raw || '').trim().replace(/\s*[xX×]\s*/g, ' x ');
  if (!s) return '';
  if (!/cm|mm/i.test(s)) s += ' cm';
  return s;
}

/** "Mandible" / "Maxilla" as typed in the site select; defaults to Mandible. */
export function siteWord(v) {
  return /maxilla/i.test(String(v.site || '')) ? 'Maxilla' : 'Mandible';
}

/** Region phrase for the diagnosis: "left posterior mandible, 36 region" -> "left posterior" (site word and stray commas removed). */
export function regionPhrase(v) {
  let r = stripDot(v.specimenName);
  r = r.replace(/\b(mandible|mandibular|maxilla|maxillary|jaw)\b/gi, '').replace(/\s{2,}/g, ' ');
  r = r.replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/,(?=\S)/g, ', ');
  return r.replace(/^[\s,]+|[\s,]+$/g, '');
}

/** "36 region" from the tooth field; '' when blank. */
export function toothPhrase(v) {
  const t = stripDot(v.toothNumber);
  if (!t) return '';
  return /region|tooth/i.test(t) ? t : `${t} region`;
}

const PROCEDURE = {
  Enucleation: 'enucleation',
  Curettage: 'curettage',
  Marsupialisation: 'marsupialisation',
  Apicectomy: 'apicectomy',
  'Extraction with cyst': 'extraction with cyst'
};
const procWord = (v) => PROCEDURE[v.procedure] || lc1(v.procedure) || 'enucleation';

export function specimenName(part) {
  const v = part.values;
  return [siteWord(v), regionPhrase(v), toothPhrase(v), procWord(v)].filter(Boolean).join(', ');
}

// ---------- macroscopic description ----------

const CONTENTS = {
  'Clear / straw fluid': 'clear straw-coloured fluid',
  'Cheesy keratin': 'cheesy keratinous material',
  Purulent: 'purulent material'
};

const TOOTH = {
  Root: 'a tooth root',
  Apex: 'a root apex',
  Crown: 'a tooth crown',
  'Whole tooth': 'a tooth'
};
const toothNoun = (v) => TOOTH[v.toothPart] || 'a tooth';

export function macro(part, ctx) {
  if (ctx?.options?.macro === false) return '';
  const v = part.values;
  const s = [];
  const n = num(v.fragments);
  const size = sizePhrase(v.aggregateSize);
  const tooth = v.toothIncluded ? `, together with ${toothNoun(v)}` : '';
  if (n === 1) {
    s.push(`Received in formalin is a single fragment of cyst wall${size ? ` measuring ${size}` : ''}${tooth}.`);
  } else {
    const count = n !== null ? fmt(n) : (stripDot(v.fragments) || 'multiple').toLowerCase();
    s.push(`Received in formalin are ${count} fragments of cyst wall${size ? ` measuring ${size} in aggregate` : ''}${tooth}.`);
  }
  const wall = sizePhrase(v.wallThickness);
  if (wall) s.push(`The cyst wall measures up to ${wall} in thickness.`);
  const contents = (Array.isArray(v.contents) ? v.contents : []).map((c) => CONTENTS[c]).filter(Boolean);
  if (contents.length) s.push(`The cyst contains ${listJoin(contents)}.`);
  const blocks = Math.max(1, Math.round(num(v.blocks) ?? 1));
  const plural = blocks === 1 ? '' : 's';
  if (v.toothIncluded) s.push(`All soft tissue embedded in ${blocks} block${plural}; the tooth is not processed.`);
  else s.push(`All embedded in ${blocks} block${plural}.`);
  return `(${part.label}) ${s.join(' ')}`;
}

export function blockKey(part, ctx) {
  if (ctx?.options?.macro === false) return '';
  const v = part.values;
  const blocks = Math.max(1, Math.round(num(v.blocks) ?? 1));
  const range = blocks === 1 ? '(1)' : `(1-${blocks})`;
  const tooth = v.toothIncluded ? ' Tooth retained, not processed.' : '';
  return `(${part.label}) ${range} Cyst wall, all embedded.${tooth}`;
}

// ---------- microscopy ----------

const OKC_DAUGHTER = 'Daughter (satellite) cysts in wall';
const OKC_BUDDING = 'Basal epithelial budding';
const OKC_INFLAM_LOSS = 'Focal inflammation with loss of characteristic lining';

const okcFlags = (v) => {
  const feat = Array.isArray(v.okcFeatures) ? v.okcFeatures : [];
  return {
    satellite: Boolean(v.satelliteCysts || feat.includes(OKC_DAUGHTER)),
    budding: Boolean(v.buddingBasal || feat.includes(OKC_BUDDING)),
    inflamLoss: feat.includes(OKC_INFLAM_LOSS)
  };
};

/** Lining phrase per cyst type, completing "Sections show a cyst lined by …". */
const LINING = {
  'Radicular (periapical) cyst': 'non-keratinised stratified squamous epithelium of variable thickness with arcading',
  'Residual cyst': 'non-keratinised stratified squamous epithelium of variable thickness with arcading',
  'Dentigerous cyst': 'thin, regular non-keratinised epithelium two to four cells thick resembling reduced enamel epithelium',
  [OKC]: 'parakeratinised stratified squamous epithelium of uniform thickness, five to eight cells thick, with a corrugated surface and a palisaded, hyperchromatic basal layer',
  'Orthokeratinised odontogenic cyst': 'orthokeratinised stratified squamous epithelium with a prominent granular cell layer and a flat, non-palisaded basal layer',
  'Lateral periodontal cyst': 'thin non-keratinised epithelium one to three cells thick with focal plaque-like thickenings of clear cells',
  'Botryoid odontogenic cyst': 'thin non-keratinised epithelium one to three cells thick with focal plaque-like thickenings, arranged as multiple cystic spaces',
  'Glandular odontogenic cyst': 'non-keratinised epithelium of variable thickness with a superficial layer of eosinophilic cuboidal to columnar cells, intraepithelial microcysts, mucous cells and epithelial whorls',
  'Calcifying odontogenic cyst': 'odontogenic epithelium with a palisaded basal layer of ameloblast-like cells, stellate reticulum-like suprabasal cells, ghost cell keratinisation and dystrophic calcification',
  'Nasopalatine duct cyst': 'a combination of stratified squamous and ciliated respiratory-type epithelium'
};

const FINDINGS = {
  'Radicular (periapical) cyst': 'a radicular cyst',
  'Residual cyst': 'a residual (radicular) cyst',
  'Dentigerous cyst': 'a dentigerous cyst',
  [OKC]: 'an odontogenic keratocyst',
  'Orthokeratinised odontogenic cyst': 'an orthokeratinised odontogenic cyst',
  'Lateral periodontal cyst': 'a lateral periodontal cyst',
  'Botryoid odontogenic cyst': 'a botryoid odontogenic cyst',
  'Glandular odontogenic cyst': 'a glandular odontogenic cyst',
  'Calcifying odontogenic cyst': 'a calcifying odontogenic cyst',
  'Nasopalatine duct cyst': 'a nasopalatine duct cyst'
};

const INFLAMMATION = {
  Mild: 'a mild chronic inflammatory infiltrate',
  Moderate: 'a moderate chronic inflammatory infiltrate',
  Severe: 'a dense mixed inflammatory infiltrate'
};

const TUMOUR_MICRO = {
  'Unicystic ameloblastoma': 'Sections show a cyst lined by odontogenic epithelium with a palisaded columnar basal layer showing reverse nuclear polarity and subnuclear vacuolation, and an overlying loosely arranged stellate reticulum-like layer. The features are those of a unicystic ameloblastoma; see comment.',
  'Conventional ameloblastoma': 'Sections show islands and strands of odontogenic epithelium with peripheral palisaded columnar cells showing reverse nuclear polarity and central stellate reticulum-like areas, set in a fibrous stroma. The features are those of a conventional ameloblastoma; see comment.',
  Odontoma: 'Sections show a haphazard admixture of dentine, enamel matrix, cementum and pulpal tissue with odontogenic epithelium. The features are those of an odontoma; see comment.',
  'Adenomatoid odontogenic tumour': 'Sections show an encapsulated proliferation of whorled spindle epithelial cells forming duct-like and rosette-like structures with eosinophilic amorphous droplets. The features are those of an adenomatoid odontogenic tumour; see comment.',
  Other: 'Sections show an odontogenic tumour; see comment.'
};

const UNICYSTIC_SUBTYPE = {
  Luminal: {
    label: 'luminal type',
    detail: 'The ameloblastomatous epithelium is confined to the luminal surface of the cyst without intraluminal proliferation or wall invasion.'
  },
  Intraluminal: {
    label: 'intraluminal type',
    detail: 'Ameloblastomatous epithelium projects into the cyst lumen in an intraluminal growth pattern, without invasion of the fibrous wall.'
  },
  'Mural (wall invasion)': {
    label: 'mural type',
    detail: 'Infiltrating islands and strands of ameloblastomatous epithelium invade the fibrous cyst wall (mural invasion).'
  }
};

const AMELO_PATTERN = {
  Follicular: 'follicular',
  Plexiform: 'plexiform',
  Acanthomatous: 'acanthomatous',
  'Granular cell': 'granular cell',
  Basaloid: 'basaloid',
  Desmoplastic: 'desmoplastic'
};
const ameloPatterns = (v) => (Array.isArray(v.ameloPattern) ? v.ameloPattern : []).map((p) => AMELO_PATTERN[p]).filter(Boolean);
const article = (w) => (/^[aeiou]/i.test(w) ? 'an' : 'a');

export function microscopy(part) {
  const v = part.values;
  const s = [];

  if (isTumour(v)) {
    if (v.tumourSubtype === 'Unicystic ameloblastoma' && UNICYSTIC_SUBTYPE[v.unicysticType]) {
      const uni = UNICYSTIC_SUBTYPE[v.unicysticType];
      s.push(`Sections show a cyst lined by odontogenic epithelium with a palisaded columnar basal layer showing reverse nuclear polarity and subnuclear vacuolation, and an overlying loosely arranged stellate reticulum-like layer. ${uni.detail} The features are those of a unicystic ameloblastoma (${uni.label}); see comment.`);
    } else if (v.tumourSubtype === 'Conventional ameloblastoma' && ameloPatterns(v).length) {
      const pats = ameloPatterns(v);
      const patSentence = pats.length === 1
        ? `The tumour shows ${article(pats[0])} ${pats[0]} growth pattern.`
        : `The tumour shows ${listJoin(pats)} growth patterns.`;
      s.push(`Sections show islands and strands of odontogenic epithelium with peripheral palisaded columnar cells showing reverse nuclear polarity and central stellate reticulum-like areas, set in a fibrous stroma. ${patSentence} The features are those of a conventional ameloblastoma; see comment.`);
    } else {
      s.push(TUMOUR_MICRO[v.tumourSubtype] || TUMOUR_MICRO.Other);
    }
  } else if (isGranuloma(v)) {
    const extras = listJoin([v.cholesterolClefts ? 'cholesterol clefts' : '', v.foamyMacrophages ? 'foamy macrophages' : '']);
    s.push(`Sections show inflamed granulation tissue and fibrous tissue containing a dense mixed chronic inflammatory infiltrate rich in plasma cells and lymphocytes${extras ? `, with ${extras}` : ''}.`);
    s.push('No epithelial lining is identified.');
    s.push('The findings are those of a periapical granuloma.');
  } else {
    const lining = LINING[v.cystType] || LINING['Radicular (periapical) cyst'];
    const wallItems = listJoin([INFLAMMATION[v.inflammation] || '', v.cholesterolClefts ? 'cholesterol clefts' : '', v.foamyMacrophages ? 'foamy macrophages' : '']);
    s.push(`Sections show a cyst lined by ${lining}, supported by a fibrous wall${wallItems ? ` containing ${wallItems}` : ''}.`);
    if (v.cystType === 'Nasopalatine duct cyst') s.push('Neurovascular bundles are present within the wall.');
    if (v.rushtonBodies) s.push('Rushton bodies are seen within the lining.');
    if (v.cystType === OKC) {
      const okc = okcFlags(v);
      if (okc.satellite) s.push('Satellite (daughter) cysts are present within the wall.');
      if (okc.budding) s.push('Budding of the basal layer into the wall is seen.');
      if (okc.inflamLoss) s.push('Focal inflammation is associated with loss of the characteristic parakeratinised lining.');
    }
    s.push(`The findings are those of ${FINDINGS[v.cystType] || 'a radicular cyst'}.`);
  }

  if (!isTumour(v)) s.push(isGranuloma(v) ? 'There is no evidence of malignancy.' : 'There is no evidence of dysplasia or malignancy.');

  const notes = (v.additionalNotes || '').trim();
  if (notes) s.push(notes);
  return `(${part.label}) ${s.join(' ')}`;
}

// ---------- diagnosis ----------

const MAIN = {
  'Radicular (periapical) cyst': 'RADICULAR CYST',
  'Residual cyst': 'RESIDUAL CYST',
  'Dentigerous cyst': 'DENTIGEROUS CYST',
  [OKC]: 'ODONTOGENIC KERATOCYST',
  'Orthokeratinised odontogenic cyst': 'ORTHOKERATINISED ODONTOGENIC CYST',
  'Lateral periodontal cyst': 'LATERAL PERIODONTAL CYST',
  'Botryoid odontogenic cyst': 'BOTRYOID ODONTOGENIC CYST',
  'Glandular odontogenic cyst': 'GLANDULAR ODONTOGENIC CYST',
  'Calcifying odontogenic cyst': 'CALCIFYING ODONTOGENIC CYST',
  'Nasopalatine duct cyst': 'NASOPALATINE DUCT CYST',
  [GRANULOMA]: 'PERIAPICAL GRANULOMA'
};

const TUMOUR_DX = {
  'Unicystic ameloblastoma': 'UNICYSTIC AMELOBLASTOMA',
  'Conventional ameloblastoma': 'AMELOBLASTOMA, CONVENTIONAL',
  Odontoma: 'ODONTOMA',
  'Adenomatoid odontogenic tumour': 'ADENOMATOID ODONTOGENIC TUMOUR',
  Other: 'ODONTOGENIC TUMOUR'
};

export function diagnosis(part) {
  const v = part.values;
  const clauses = [];
  if (isTumour(v)) {
    if (v.tumourSubtype === 'Unicystic ameloblastoma' && UNICYSTIC_SUBTYPE[v.unicysticType]) {
      clauses.push(`${TUMOUR_DX['Unicystic ameloblastoma']}, ${UNICYSTIC_SUBTYPE[v.unicysticType].label}`);
    } else if (v.tumourSubtype === 'Conventional ameloblastoma' && ameloPatterns(v).length) {
      const pats = ameloPatterns(v);
      clauses.push(`${TUMOUR_DX['Conventional ameloblastoma']}, ${listJoin(pats)} ${pats.length === 1 ? 'pattern' : 'patterns'}`);
    } else {
      clauses.push(TUMOUR_DX[v.tumourSubtype] || TUMOUR_DX.Other);
    }
    clauses.push('see comment');
  } else if (isGranuloma(v)) {
    clauses.push(MAIN[GRANULOMA]);
    clauses.push('no epithelial lining identified');
  } else {
    clauses.push(MAIN[v.cystType] || 'RADICULAR CYST');
    if (v.cystType === OKC && okcFlags(v).satellite) clauses.push('satellite cysts present');
    if (v.inflammation === 'Severe') clauses.push('heavily inflamed');
  }
  const head = [siteWord(v).toUpperCase(), regionPhrase(v), procWord(v)].filter(Boolean).join(', ');
  return `(${part.label}) ${head} - ${clauses.join('; ')}`;
}

// ---------- checks ----------

export function validate(part) {
  const v = part.values || {};
  const { out, at, warn } = checks();
  const info = (m, f) => at('info', m, f);

  if (v.cystType === OKC) {
    const okc = okcFlags(v);
    if (okc.satellite || okc.budding) {
      info(
        'Daughter (satellite) cysts or basal epithelial budding in an odontogenic keratocyst indicate an elevated local recurrence risk; correlate for Gorlin-Goltz (naevoid BCC) syndrome if multiple OKCs are present or in a young patient.',
        'okcFeatures'
      );
    }
  }

  if (isTumour(v) && v.tumourSubtype === 'Unicystic ameloblastoma' && v.unicysticType === 'Mural (wall invasion)') {
    warn(
      'Mural wall invasion in unicystic ameloblastoma behaves clinically like conventional ameloblastoma with a higher risk of local recurrence after enucleation alone; correlate with radiological extent and excision status.',
      'unicysticType'
    );
  }

  if (isTumour(v) && v.tumourSubtype === 'Conventional ameloblastoma') {
    info(
      'Conventional ameloblastoma carries a high local recurrence rate with curettage alone; correlate with radiological extent and excision margin status.',
      'tumourSubtype'
    );
  }

  return out;
}

export default { specimenName, macro, blockKey, microscopy, diagnosis, validate };
