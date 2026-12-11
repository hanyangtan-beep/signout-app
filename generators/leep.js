// Cervical excision (LEEP / LLETZ / cone / top-hat) generator with margin reporting.
// Shares the squamous / glandular vocabulary of the cervical biopsy template.
// House wording from the LEEP corpus; protected by tests/leep.test.js.

import { checks } from './_house.js';

const NP = 'Not performed';
const SQ_RANK = { Negative: 0, 'LSIL (CIN I)': 1, 'HSIL (CIN II)': 2, 'HSIL (CIN III)': 3, 'Squamous cell carcinoma': 4 };
const SQ_TEXT = { 1: 'LSIL (CIN I)', 2: 'HSIL (CIN II)', 3: 'HSIL (CIN III)', 4: 'squamous cell carcinoma' };
const GL_RANK = {
  Negative: 0,
  'Adenocarcinoma in situ, HPV-associated': 1,
  'Adenocarcinoma in situ, HPV-independent (gastric type)': 1,
  'Adenocarcinoma, HPV-associated': 2,
  'Adenocarcinoma, HPV-associated (mucinous / intestinal type)': 2,
  'Adenocarcinoma, HPV-independent (gastric type)': 2,
  'Adenocarcinoma, HPV-independent (clear cell type)': 2,
  'Adenocarcinoma, HPV-independent (mesonephric type)': 2,
  'Adenosquamous carcinoma': 2,
  'High-grade neuroendocrine carcinoma': 2,
};

export const isECC = (v) => v.specimenType === 'Endocervical curettings';
export const isInadequateECC = (v) => isECC(v) && v.eccContent === 'Mucus and blood only (inadequate)';
export const squamousRank = (v) => (isInadequateECC(v) ? 0 : SQ_RANK[v.squamous] || 0);
export const glandularRank = (v) => (isInadequateECC(v) ? 0 : GL_RANK[v.glandular] || 0);
export const isHSIL = (v) => squamousRank(v) === 2 || squamousRank(v) === 3;
export const isSCC = (v) => squamousRank(v) === 4;
export const isAIS = (v) => glandularRank(v) === 1;
export const isAdenoCa = (v) => glandularRank(v) === 2;
const isHpvaAdenoCa = (v) => ['Adenocarcinoma, HPV-associated', 'Adenocarcinoma, HPV-associated (mucinous / intestinal type)'].includes(v.glandular);
const isInvolved = (m) => /^Involved/.test(m || '');
const isNA = (m) => /^Not assessable/.test(m || '');

const NOUN = { LEEP: 'LEEP', 'Cone biopsy': 'cone biopsy', 'Top-hat endocervical excision': 'top-hat endocervical excision', 'Endocervical curettings': 'endocervical curettings' };

const SCC_VARIANT_SENTENCE = {
  Basaloid: 'The tumour shows basaloid features with nests of small crowded basaloid cells with scant cytoplasm, peripheral palisading, brisk mitotic activity and central comedonecrosis.',
  Warty: 'The tumour shows warty (condylomatous) features with an undulating papillary surface, prominent koilocytic atypia, multinucleation and dyskeratosis.',
  Verrucous: 'The tumour shows verrucous features with broad pushing bulbous rete ridges of well-differentiated keratinising squamous cells with minimal cytological atypia and surface hyperkeratosis.',
  Papillary: 'The tumour shows a papillary architecture with fibrovascular cores lined by stratified atypical squamous epithelium resembling high grade squamous intraepithelial lesion.',
  'Lymphoepithelioma-like': 'The tumour shows lymphoepithelioma-like features, composed of syncytial sheets of poorly differentiated squamous cells with vesicular nuclei and prominent nucleoli set in a dense lymphoplasmacytic stroma.',
};

const NECROSIS_SENTENCE = {
  Absent: 'No tumour necrosis is identified.',
  Focal: 'Focal tumour necrosis is present.',
  Extensive: 'Extensive tumour necrosis is present.',
};

const SILVA_SENTENCE = {
  'Pattern A (well-demarcated glands, no destructive invasion)': 'The invasion shows a Silva pattern A growth pattern with well-demarcated glands and no destructive stromal invasion.',
  'Pattern B (early/focal destructive stromal invasion)': 'The invasion shows a Silva pattern B growth pattern with early, focal destructive stromal invasion arising from well-demarcated glands.',
  'Pattern C (diffuse destructive stromal invasion)': 'The invasion shows a Silva pattern C growth pattern with diffuse destructive stromal invasion.',
};

const SILVA_SHORT = {
  'Pattern A (well-demarcated glands, no destructive invasion)': 'Pattern A',
  'Pattern B (early/focal destructive stromal invasion)': 'Pattern B',
  'Pattern C (diffuse destructive stromal invasion)': 'Pattern C',
};

const GLANDULAR_INVASIVE_SENTENCE = {
  'Adenocarcinoma, HPV-associated': 'Invasive adenocarcinoma is present, composed of infiltrative irregular glands with a stromal response.',
  'Adenocarcinoma, HPV-associated (mucinous / intestinal type)': 'Invasive HPV-associated adenocarcinoma of mucinous (intestinal) type is present, composed of infiltrative irregular glands lined by stratified columnar cells containing abundant intracytoplasmic mucin and scattered goblet cells, with hyperchromatic nuclei, apical mitoses and apoptotic bodies within a desmoplastic stroma.',
  'Adenocarcinoma, HPV-independent (gastric type)': 'Invasive HPV-independent (gastric type) adenocarcinoma is present, composed of infiltrative irregular glands with a stromal response.',
  'Adenocarcinoma, HPV-independent (clear cell type)': 'Invasive HPV-independent clear cell adenocarcinoma is present, composed of tubulocystic, papillary and solid tumour nests with hyalinised fibrovascular cores lined by polygonal and hobnail cells with abundant clear to eosinophilic cytoplasm, enlarged pleomorphic nuclei and prominent nucleoli.',
  'Adenocarcinoma, HPV-independent (mesonephric type)': 'Invasive HPV-independent mesonephric adenocarcinoma is present, composed of closely packed infiltrating small tubules and ducts containing dense eosinophilic intraluminal secretions and lined by cuboidal to columnar cells with overlapping vesicular nuclei and nuclear grooves.',
  'Adenosquamous carcinoma': 'Invasive adenosquamous carcinoma is present, composed of an admixture of infiltrative malignant mucin-producing glandular and malignant squamous components within a desmoplastic stroma.',
  'High-grade neuroendocrine carcinoma': 'High-grade neuroendocrine carcinoma is present, composed of infiltrating sheets, trabeculae and nests of poorly differentiated tumour cells with high nuclear to cytoplasmic ratio, finely stippled chromatin, nuclear moulding, brisk mitotic activity, abundant apoptotic bodies and necrosis.',
};

export function specimenName(part) {
  const v = part.values;
  if (isECC(v)) return 'Endocervical curettings';
  return `Cervix, ${NOUN[v.specimenType] || 'LEEP'}`;
}
export function organPhrase(part) {
  const v = part.values;
  if (isECC(v)) return 'ENDOCERVIX, curettings';
  return `CERVIX, ${NOUN[v.specimenType] || 'LEEP'}`;
}

const HSIL_MORPH = 'with full thickness loss of maturation, hyperchromatic nuclei, suprabasal mitoses and loss of polarity';
const CIN2_MORPH = 'with loss of maturation and nuclear atypia involving the lower two thirds of the epithelium, with suprabasal mitoses';

function lesionLabel(v) {
  return v.squamous === 'HSIL (CIN II)' ? 'HSIL / CIN II' : v.squamous === 'HSIL (CIN III)' ? 'HSIL / CIN III' : 'LSIL / CIN I';
}

function squamousSentences(v) {
  const s = [];
  const pos = (v.positions || '').trim();
  const at = pos ? ` at ${pos}` : '';
  if (isSCC(v)) {
    const d = v.invasionDepth ? `${v.invasionDepth} mm` : 'not measurable';
    const h = v.horizontalExtent ? `${v.horizontalExtent} mm` : 'not measurable';
    const hpv = ['HPV-associated', 'HPV-independent'].includes(v.hpvStatus) ? v.hpvStatus : '';
    const grade = v.sccGrade && v.sccGrade !== 'Not specified' ? v.sccGrade.toLowerCase() : '';
    const variant = v.sccVariant && v.sccVariant !== 'Usual' ? v.sccVariant : '';
    const prefix = [hpv, grade, (v.sccType || 'non-keratinising').toLowerCase()].filter(Boolean).join(' ');
    s.push(`Invasive ${prefix} squamous cell carcinoma is present${at}, composed of irregular nests and cords of atypical squamous cells infiltrating the stroma with a desmoplastic response. The depth of invasion is ${d} and the horizontal extent is ${h}.`);
    if (SCC_VARIANT_SENTENCE[variant]) s.push(SCC_VARIANT_SENTENCE[variant]);
    s.push(`Lymphovascular invasion is ${v.lvi === 'Present' ? 'present' : 'not identified'}.`);
    if (v.pni === 'Present') s.push('Perineural invasion is present.');
    else if (v.pni === 'Not identified') s.push('No perineural invasion is identified.');
    if (NECROSIS_SENTENCE[v.tumourNecrosis]) s.push(NECROSIS_SENTENCE[v.tumourNecrosis]);
    s.push('Adjacent high grade squamous intraepithelial lesion (HSIL / CIN III) is present.');
  } else if (isHSIL(v)) {
    const scope = isECC(v) ? 'Detached fragments of squamous epithelium show' : 'The transformation zone shows';
    s.push(`${scope} high grade squamous intraepithelial lesion (${lesionLabel(v)})${isECC(v) ? '' : ` involving the transformation zone${at}`}, ${v.squamous === 'HSIL (CIN II)' ? CIN2_MORPH : HSIL_MORPH}.`);
    if (!isECC(v)) s.push(v.glandInvolvement === 'Involved' ? 'The lesion extends into the endocervical glands.' : 'The endocervical glands are not involved.');
    if (v.lsilBackground === 'Present') s.push('The adjacent squamous epithelium shows koilocytic atypia (LSIL / CIN I).');
    s.push('No stromal invasion is identified.');
  } else if (squamousRank(v) === 1) {
    s.push(`The squamous epithelium shows low grade squamous intraepithelial lesion (LSIL / CIN I)${at}, with koilocytic atypia and mild basal nuclear atypia confined to the lower third of the epithelium. There is no evidence of high grade dysplasia or invasion.`);
  } else if (!isECC(v)) {
    s.push(`The ectocervical squamous epithelium shows normal maturation${v.koilocytosis === 'Present' ? ' with focal koilocytosis' : ''}.`);
  } else if (v.koilocytosis === 'Present') {
    s.push('Detached squamous fragments show koilocytosis.');
  }
  if (v.p16 && v.p16 !== NP && squamousRank(v) > 0) {
    s.push(v.p16 === 'Block positive' ? `Immunostain confirms block positivity for p16 within the ${isSCC(v) ? 'tumour and adjacent HSIL' : 'lesion'}.`
      : v.p16 === 'Negative' ? 'p16 immunostain is negative within the lesion.' : 'p16 immunostain shows patchy, non-block staining within the lesion.');
  }
  return s;
}

function glandularSentences(v) {
  const g = v.glandular;
  if (!g || g === 'Negative') return isECC(v) ? ['The endocervical epithelium shows no evidence of glandular dysplasia.'] : ['There is no evidence of glandular dysplasia.'];
  const s = [];
  if (isAIS(v)) {
    const gastric = /gastric/.test(g);
    s.push(`The endocervical glands show adenocarcinoma in situ${gastric ? ', HPV-independent (gastric type),' : ''} with nuclear enlargement, hyperchromasia, apical mitoses and apoptotic bodies${gastric ? ' and abundant pale mucinous cytoplasm' : ''}. No stromal invasion is identified.`);
  } else {
    s.push(GLANDULAR_INVASIVE_SENTENCE[g] || `Invasive ${/gastric/.test(g) ? 'HPV-independent (gastric type) ' : ''}adenocarcinoma is present, composed of infiltrative irregular glands with a stromal response.`);
    if (!isECC(v) && isHpvaAdenoCa(v) && SILVA_SENTENCE[v.silvaPattern]) s.push(SILVA_SENTENCE[v.silvaPattern]);
    if (!isSCC(v)) {
      if (v.invasionDepth && v.horizontalExtent) s.push(`The depth of invasion is ${v.invasionDepth} mm and the horizontal extent is ${v.horizontalExtent} mm.`);
      else if (v.invasionDepth) s.push(`The depth of invasion is ${v.invasionDepth} mm.`);
      else if (v.horizontalExtent) s.push(`The horizontal extent is ${v.horizontalExtent} mm.`);
      s.push(`Lymphovascular invasion is ${v.lvi === 'Present' ? 'present' : 'not identified'}.`);
      if (v.pni === 'Present') s.push('Perineural invasion is present.');
      else if (v.pni === 'Not identified') s.push('No perineural invasion is identified.');
      if (NECROSIS_SENTENCE[v.tumourNecrosis]) s.push(NECROSIS_SENTENCE[v.tumourNecrosis]);
    }
  }
  if (v.p16 && v.p16 !== NP && squamousRank(v) === 0) {
    const target = isAdenoCa(v) ? 'tumour' : 'glandular lesion';
    s.push(v.p16 === 'Block positive' ? `Immunostain confirms strong diffuse block positivity for p16 within the ${target}.`
      : v.p16 === 'Negative' ? `p16 immunostain is negative within the ${target}.` : `p16 immunostain shows patchy, non-block staining within the ${target}.`);
  }
  return s;
}

function marginSentences(v) {
  if (isECC(v)) return [];
  const s = [];
  const clear = [];
  const ecto = v.ectoMargin || 'Clear';
  const endo = v.endoMargin || 'Clear';
  const deep = v.deepMargin || 'Clear';
  const pos = (p) => ((p || '').trim() ? ` at ${p.trim()}` : '');
  const lesion = (m) => m.replace(/^Involved by /, '');
  if (isInvolved(ecto)) s.push(`The ectocervical margin is ${(v.ectoPositions || '').trim() ? 'focally ' : ''}involved by ${lesion(ecto)}${pos(v.ectoPositions)}.`);
  else if (isNA(ecto)) s.push('The ectocervical margin cannot be assessed.');
  else clear.push('ectocervical');
  if (isInvolved(endo)) s.push(`The endocervical margin is involved by ${lesion(endo)}${pos(v.endoPositions)}.`);
  else if (isNA(endo)) s.push('The endocervical margin cannot be assessed.');
  else clear.push('endocervical');
  if (deep === 'Involved') s.push('The deep stromal margin is involved.');
  else if (isNA(deep)) s.push('The deep stromal margin cannot be assessed.');
  else clear.push('deep stromal');
  const anyLesion = squamousRank(v) > 0 || glandularRank(v) > 0;
  if (clear.length && anyLesion) {
    const what = isSCC(v) || isAdenoCa(v) ? 'tumour and CIN' : glandularRank(v) > 0 && squamousRank(v) === 0 ? 'AIS' : glandularRank(v) > 0 ? 'CIN and AIS' : 'CIN';
    const list = clear.length === 3 ? 'ectocervical, endocervical and deep stromal margins are' : clear.length === 2 ? `${clear[0]} and ${clear[1]} margins are` : `${clear[0]} margin is`;
    s.push(`The ${list} clear of ${what}.`);
    if (v.clearance) s.push(`The closest clearance is ${v.clearance} mm to the ${(v.clearanceMargin || 'endocervical').toLowerCase()} margin.`);
  }
  if (v.artefact && v.artefact !== 'None significant') {
    s.push(`${v.artefact === 'Cautery artefact' ? 'Cautery artefact limits' : v.artefact === 'Denudation of the epithelium' ? 'Denudation of the epithelium limits' : 'Denudation of the epithelium and cautery artefact limit'} assessment of the margins.`);
  }
  return s;
}

const BENIGN = {
  'Chronic cervicitis': 'Chronic cervicitis is present.',
  'Nabothian cysts': 'Nabothian cysts are present.',
  'Immature squamous metaplasia': 'Immature squamous metaplasia is present.',
  'Endocervical polyp': 'An endocervical polyp is present.',
  'Tuboendometrioid metaplasia': 'Tuboendometrioid metaplasia is present.',
  Endometriosis: 'Foci of endometriosis are present in the stroma.'
};

export function microscopy(part) {
  const v = part.values;
  const s = [];
  if (isECC(v)) {
    if (isInadequateECC(v)) return 'Sections show mucus and blood only. No epithelium is present for assessment.';
    s.push(v.eccContent === 'Endocervical mucosa with detached squamous fragments'
      ? 'Sections show fragments of endocervical mucosa with mucus and detached fragments of squamous epithelium.'
      : 'Sections show fragments of endocervical mucosa and mucus.');
  } else {
    const blocks = v.blocks ? `, radially sectioned and all embedded in ${v.blocks} blocks` : '';
    const orient = (v.orientation || '').trim() ? ` (${v.orientation.trim()})` : '';
    s.push(`Serial sections show ${v.specimenType === 'Top-hat endocervical excision' ? 'a piece of endocervical tissue' : 'a piece of cervical tissue including the transformation zone'}${orient}${blocks}.`);
  }
  s.push(...squamousSentences(v));
  s.push(...glandularSentences(v));
  s.push(...marginSentences(v));
  if (BENIGN[v.benign]) s.push(BENIGN[v.benign]);
  if ((v.additionalNotes || '').trim()) s.push(v.additionalNotes.trim());
  if (squamousRank(v) === 0 && glandularRank(v) === 0) s.push('There is no evidence of squamous intraepithelial lesion or malignancy.');
  return s.join(' ');
}

// ---------- diagnosis ----------

function squamousClause(v) {
  if (isSCC(v)) {
    const type = (v.sccType || 'non-keratinising').toLowerCase();
    const grade = v.sccGrade && v.sccGrade !== 'Not specified' ? v.sccGrade.toLowerCase() : '';
    const variant = v.sccVariant && v.sccVariant !== 'Usual' && v.sccVariant.toLowerCase() !== type ? v.sccVariant.toLowerCase() : '';
    const hpv = ['HPV-associated', 'HPV-independent'].includes(v.hpvStatus) ? v.hpvStatus : '';
    const head = [
      'INVASIVE SQUAMOUS CELL CARCINOMA',
      grade,
      `${type} type`,
      variant ? `${variant} variant` : '',
      hpv,
    ].filter(Boolean).join(', ');
    const bits = [head];
    if (v.invasionDepth) bits.push(`depth of invasion ${v.invasionDepth} mm`);
    if (v.horizontalExtent) bits.push(`horizontal extent ${v.horizontalExtent} mm`);
    bits.push(v.lvi === 'Present' ? 'lymphovascular invasion present' : 'no lymphovascular invasion');
    if (v.pni === 'Present') bits.push('perineural invasion present');
    return bits.join('; ');
  }
  if (isHSIL(v)) return `HIGH GRADE SQUAMOUS INTRAEPITHELIAL LESION (${lesionLabel(v)})${!isECC(v) && v.glandInvolvement === 'Involved' ? ' with endocervical gland involvement' : ''}`;
  if (squamousRank(v) === 1) return 'LOW GRADE SQUAMOUS INTRAEPITHELIAL LESION (LSIL / CIN I)';
  return '';
}

function glandularClause(v) {
  if (isAIS(v)) return `ADENOCARCINOMA IN SITU, ${/gastric/.test(v.glandular) ? 'HPV-independent (gastric type)' : 'HPV-associated'}`;
  if (!isAdenoCa(v)) return '';
  const silva = !isECC(v) && isHpvaAdenoCa(v) && SILVA_SHORT[v.silvaPattern] ? `, Silva ${SILVA_SHORT[v.silvaPattern].toLowerCase()}` : '';
  const headMap = {
    'Adenocarcinoma, HPV-associated': `INVASIVE ADENOCARCINOMA, HPV-associated${silva}`,
    'Adenocarcinoma, HPV-associated (mucinous / intestinal type)': `INVASIVE ADENOCARCINOMA, HPV-associated, mucinous (intestinal) type${silva}`,
    'Adenocarcinoma, HPV-independent (gastric type)': 'INVASIVE ADENOCARCINOMA, HPV-independent (gastric type)',
    'Adenocarcinoma, HPV-independent (clear cell type)': 'INVASIVE ADENOCARCINOMA, HPV-independent (clear cell type)',
    'Adenocarcinoma, HPV-independent (mesonephric type)': 'INVASIVE ADENOCARCINOMA, HPV-independent (mesonephric type)',
    'Adenosquamous carcinoma': 'ADENOSQUAMOUS CARCINOMA',
    'High-grade neuroendocrine carcinoma': 'HIGH-GRADE NEUROENDOCRINE CARCINOMA',
  };
  const bits = [headMap[v.glandular] || 'INVASIVE ADENOCARCINOMA, HPV-associated'];
  if (!isSCC(v)) {
    if (v.invasionDepth) bits.push(`depth of invasion ${v.invasionDepth} mm`);
    if (v.horizontalExtent) bits.push(`horizontal extent ${v.horizontalExtent} mm`);
    if (v.lvi === 'Present') bits.push('lymphovascular invasion present');
    if (v.pni === 'Present') bits.push('perineural invasion present');
  }
  return bits.join('; ');
}

export function marginClause(v) {
  if (isECC(v)) return '';
  const ecto = v.ectoMargin || 'Clear';
  const endo = v.endoMargin || 'Clear';
  const deep = v.deepMargin || 'Clear';
  const involved = [];
  const na = [];
  const clear = [];
  const pos = (p) => ((p || '').trim() ? ` at ${p.trim()}` : '');
  if (isInvolved(ecto)) involved.push(`ectocervical margin involved${pos(v.ectoPositions)}`); else if (isNA(ecto)) na.push('ectocervical'); else clear.push('ectocervical');
  if (isInvolved(endo)) involved.push(`endocervical margin involved${pos(v.endoPositions)}`); else if (isNA(endo)) na.push('endocervical'); else clear.push('endocervical');
  if (deep === 'Involved') involved.push('deep stromal margin involved'); else if (isNA(deep)) na.push('deep stromal'); else clear.push('deep stromal');
  const bits = [...involved];
  if (clear.length === 3) bits.push('resection margins clear');
  else if (clear.length) bits.push(`${clear.join(' and ')} margin${clear.length > 1 ? 's' : ''} clear`);
  if (na.length) bits.push(`${na.join(' and ')} margin${na.length > 1 ? 's' : ''} not assessable`);
  return bits.join('; ');
}

export function diagnosis(part) {
  const v = part.values;
  if (isInadequateECC(v)) return `(${part.label}) ${organPhrase(part)} - MUCUS AND BLOOD ONLY; NO EPITHELIUM FOR ASSESSMENT (INADEQUATE)`;
  const clauses = [squamousClause(v), glandularClause(v)].filter(Boolean);
  const lesion = clauses.length > 0;
  if (!lesion) {
    clauses.push('NO EVIDENCE OF SQUAMOUS INTRAEPITHELIAL LESION OR MALIGNANCY');
    if (v.benign && v.benign !== 'None') clauses.push(v.benign.replace(' / ', ' AND ').toUpperCase());
    return `(${part.label}) ${organPhrase(part)} - ${clauses.join('; ')}`;
  }
  if (isHSIL(v) || isSCC(v)) {
    if (v.lsilBackground === 'Present') clauses.push('background LSIL (CIN I)');
  }
  if (!isSCC(v) && !isAdenoCa(v)) clauses.push('no stromal invasion identified');
  const m = marginClause(v);
  if (m) clauses.push(m);
  if (v.benign && v.benign !== 'None' && v.benign !== 'Chronic cervicitis') clauses.push(v.benign.toLowerCase());
  return `(${part.label}) ${organPhrase(part)} - ${clauses.join('; ')}`;
}

// ---------- summary (multi-part) ----------

const partList = (parts) => {
  const l = parts.map((p) => `(${p.label})`);
  return l.length === 1 ? l[0] : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`;
};

export function summary(parts, ctx) {
  if (parts.length < 2 || ctx.options.summary === false) return '';
  const bits = [];
  const sqTop = Math.max(...parts.map((p) => squamousRank(p.values)));
  if (sqTop > 0) bits.push(`highest grade squamous lesion ${SQ_TEXT[sqTop]} in ${partList(parts.filter((p) => squamousRank(p.values) === sqTop))}`);
  const glTop = Math.max(...parts.map((p) => glandularRank(p.values)));
  if (glTop > 0) {
    const glParts = parts.filter((p) => glandularRank(p.values) === glTop);
    const glLabel = glTop === 1 ? 'adenocarcinoma in situ'
      : glParts.every((p) => p.values.glandular === 'Adenosquamous carcinoma') ? 'adenosquamous carcinoma'
        : glParts.every((p) => p.values.glandular === 'High-grade neuroendocrine carcinoma') ? 'high-grade neuroendocrine carcinoma'
          : 'invasive adenocarcinoma';
    bits.push(`${glLabel} in ${partList(glParts)}`);
  }
  const excisions = parts.filter((p) => !isECC(p.values));
  for (const p of excisions) {
    const m = marginClause(p.values);
    if (m && (squamousRank(p.values) > 0 || glandularRank(p.values) > 0)) bits.push(`${m} in (${p.label})`);
  }
  const ecc = parts.filter((p) => isECC(p.values));
  if (ecc.length) {
    bits.push(ecc.map((p) => `endocervical curettings (${p.label}) ${isInadequateECC(p.values) ? 'inadequate' : squamousRank(p.values) === 0 && glandularRank(p.values) === 0 ? 'negative' : 'involved'}`).join('; '));
  }
  if (!bits.length) bits.push('no evidence of squamous intraepithelial lesion or malignancy in any part');
  return `SUMMARY: ${bits.join('; ')}.`;
}

// ---------- checks ----------

/** Clinical Checks for LEEP / cone excisions: depth of invasion, p16/HPV concordance, NEC IHC, and involved margins. */
export function validate(part) {
  const v = part.values;
  const { out, warn, at } = checks();
  const info = (message, field) => at('info', message, field);
  if (isInadequateECC(v)) return out;

  const invasive = isSCC(v) || isAdenoCa(v);
  if (!isECC(v) && invasive && String(v.invasionDepth ?? '').trim() === '') {
    warn('Invasive carcinoma without depth of invasion recorded: record depth of invasion (mm) for FIGO IA1/IA2/IB staging.', 'invasionDepth');
  }

  if (isSCC(v)) {
    if (v.hpvStatus === 'HPV-associated' && ['Negative', 'Patchy / focal'].includes(v.p16)) {
      warn('HPV-associated squamous cell carcinoma is chosen, but p16 is not block positive.', 'hpvStatus');
    }
    if (v.hpvStatus === 'HPV-independent' && v.p16 === 'Block positive') {
      warn('HPV-independent squamous cell carcinoma is chosen, but p16 is block positive.', 'hpvStatus');
    }
  }

  if (glandularRank(v) > 0) {
    if (/HPV-associated/.test(v.glandular) && ['Negative', 'Patchy / focal'].includes(v.p16)) {
      warn('HPV-associated glandular lesion is chosen, but p16 is not block positive.', 'p16');
    }
    if (/HPV-independent/.test(v.glandular) && v.p16 === 'Block positive') {
      warn('HPV-independent glandular lesion is chosen, but p16 is block positive.', 'p16');
    }
    if (v.glandular === 'High-grade neuroendocrine carcinoma') {
      info('High-grade neuroendocrine carcinoma: confirm neuroendocrine differentiation with synaptophysin, chromogranin, INSM1 and Ki-67.', 'glandular');
    }
  }

  if (!isECC(v)) {
    const ectoInv = isInvolved(v.ectoMargin);
    const endoInv = isInvolved(v.endoMargin);
    const deepInv = v.deepMargin === 'Involved';
    const involvedMargins = [ectoInv && 'ectocervical', endoInv && 'endocervical', deepInv && 'deep stromal'].filter(Boolean);
    if (involvedMargins.length) {
      if (invasive) {
        warn(`Invasive carcinoma with ${involvedMargins.join(' and ')} margin involvement: consider re-excision or staging resection in multidisciplinary correlation.`, deepInv ? 'deepMargin' : endoInv ? 'endoMargin' : 'ectoMargin');
      } else if (isHSIL(v) || isAIS(v)) {
        info(`Margin involvement noted (${involvedMargins.join(', ')}): document margin status and follow-up or re-excision per clinical guidelines.`, endoInv ? 'endoMargin' : ectoInv ? 'ectoMargin' : 'deepMargin');
      }
    }
  }

  return out;
}

// ---------- upgrade to the cervical carcinoma synoptic (Phase 85) ----------

const stripDot = (s) => String(s || '').trim().replace(/[.;\s]+$/, '');
const UP_PROCEDURE = { LEEP: 'Loop excision (LEEP / LLETZ)', 'Cone biopsy': 'Cone biopsy', 'Top-hat endocervical excision': 'Other (specify)' };
const UP_HSIL = 'High-grade squamous intraepithelial lesion (CIN 2 or 3)';
const UP_AIS = 'Endocervical adenocarcinoma in situ';
const UP_CANNOT = 'Cannot be assessed';
const UP_GLANDULAR_MAP = {
  'Adenocarcinoma, HPV-associated': 'Adenocarcinoma, HPV-associated',
  'Adenocarcinoma, HPV-associated (mucinous / intestinal type)': 'Adenocarcinoma, HPV-associated',
  'Adenocarcinoma, HPV-independent (gastric type)': 'Adenocarcinoma, HPV-independent, gastric type',
  'Adenocarcinoma, HPV-independent (clear cell type)': 'Adenocarcinoma, HPV-independent, clear cell type',
  'Adenocarcinoma, HPV-independent (mesonephric type)': 'Adenocarcinoma, HPV-independent, mesonephric type',
  'Adenosquamous carcinoma': 'Adenosquamous carcinoma',
  'High-grade neuroendocrine carcinoma': 'Neuroendocrine carcinoma, NOS',
};

/** One margin of the excision on the carcinoma form: the invasive status, the precursor and the site. */
function upMargin(out, m, value, positions) {
  if (isNA(value)) {
    out[`${m}Margin`] = UP_CANNOT;
    out[`${m}MarginSite`] = /cautery/.test(value) && /denuded/.test(value) ? 'denuded / cautery artefact' : /denuded/.test(value) ? 'denuded' : 'cautery artefact';
  } else if (value === 'Involved by invasive carcinoma') {
    out[`${m}Margin`] = 'Involved by invasive carcinoma';
    if (stripDot(positions)) out[`${m}MarginSite`] = stripDot(positions);
  } else if (value === 'Involved by HSIL') {
    out[`${m}Precursor`] = 'Involved by HSIL (CIN 2-3)';
    if (stripDot(positions)) out[`${m}PrecursorSite`] = stripDot(positions);
  } else if (value === 'Involved by AIS') {
    out[`${m}Precursor`] = 'Involved by AIS';
    if (stripDot(positions)) out[`${m}PrecursorSite`] = stripDot(positions);
  }
}

/**
 * "Upgrade this part": a LEEP, cone or top-hat excision with an invasive squamous cell carcinoma or adenocarcinoma
 * ticked hands off to the cervical carcinoma synoptic (`cervical_carcinoma`). The procedure, orientation, blocks,
 * type, depth, horizontal extent, lymphovascular invasion, p16, margins and positions carry over; the staging
 * items start at the synoptic's defaults. Endocervical curettings are not offered the upgrade.
 */
export const UPGRADE_TO = {
  to: 'cervical_carcinoma',
  label: 'Upgrade this part',
  when: (v) => !isECC(v) && (isSCC(v) || isAdenoCa(v)),
  map: (v) => {
    const out = { procedure: UP_PROCEDURE[v.specimenType] || 'Loop excision (LEEP / LLETZ)' };
    if (v.specimenType === 'Top-hat endocervical excision') out.procedure = 'Other (specify)';
    if (out.procedure === 'Other (specify)') out.procedureOther = 'Top-hat endocervical excision';
    if (stripDot(v.orientation)) out.orientation = stripDot(v.orientation);
    if (v.blocks !== undefined && v.blocks !== '') out.blocks = v.blocks;
    if (stripDot(v.positions)) { out.tumourSite = ['Other (specify)']; out.tumourSiteOther = stripDot(v.positions); }
    // Both an invasive squamous and an invasive glandular carcinoma ticked: the type is left for the pathologist.
    if (isSCC(v) && !isAdenoCa(v)) {
      if (v.hpvStatus === 'HPV-associated') out.histType = 'Squamous cell carcinoma, HPV-associated';
      else if (v.hpvStatus === 'HPV-independent') out.histType = 'Squamous cell carcinoma, HPV-independent';
      else out.histType = v.p16 === 'Block positive' ? 'Squamous cell carcinoma, HPV-associated' : 'Squamous cell carcinoma, NOS';
      if (v.sccType) out.sccPattern = v.sccType;
    } else if (isAdenoCa(v) && !isSCC(v)) {
      out.histType = UP_GLANDULAR_MAP[v.glandular] || 'Adenocarcinoma, HPV-associated';
      if (isHpvaAdenoCa(v) && SILVA_SHORT[v.silvaPattern]) out.silva = SILVA_SHORT[v.silvaPattern];
    }
    if (v.invasionDepth !== undefined && v.invasionDepth !== '') out.doiMm = v.invasionDepth;
    if (v.horizontalExtent !== undefined && v.horizontalExtent !== '') { out.horizontal = 'Specify (mm)'; out.horizontalMm = v.horizontalExtent; }
    if (v.lvi) out.lvi = v.lvi;
    if (v.p16 === 'Block positive') out.p16 = 'Positive';
    else if (v.p16 === 'Negative') out.p16 = 'Negative';
    // The LEEP report states adjacent HSIL beside a squamous cell carcinoma; HSIL or AIS at a margin is adjacent too.
    const adjacent = [];
    if (isSCC(v) || v.ectoMargin === 'Involved by HSIL' || v.endoMargin === 'Involved by HSIL') adjacent.push(UP_HSIL);
    if (v.endoMargin === 'Involved by AIS') adjacent.push(UP_AIS);
    if (v.lsilBackground === 'Present' || v.ectoMargin === 'Involved by LSIL' || v.endoMargin === 'Involved by LSIL') adjacent.unshift('Low-grade squamous intraepithelial lesion (CIN 1)');
    if (v.benign === 'Chronic cervicitis') adjacent.push('Inflammation');
    if (adjacent.length) out.adjacent = adjacent;
    if (v.benign && !['None', 'Chronic cervicitis'].includes(v.benign)) out.additionalFindings = v.benign;
    upMargin(out, 'ecto', v.ectoMargin, v.ectoPositions);
    upMargin(out, 'endo', v.endoMargin, v.endoPositions);
    if (v.deepMargin === 'Involved') out.radialMargin = 'Involved by invasive carcinoma';
    else if (isNA(v.deepMargin)) { out.radialMargin = UP_CANNOT; out.radialMarginSite = 'cautery artefact'; }
    const closest = { Endocervical: 'endo', Ectocervical: 'ecto', 'Deep stromal': 'radial' }[v.clearanceMargin];
    if (closest && v.clearance !== undefined && v.clearance !== '' && !out[`${closest}Margin`]) out[`${closest}MarginMm`] = v.clearance;
    if (stripDot(v.additionalNotes)) out.additionalNotes = stripDot(v.additionalNotes);
    return out;
  }
};

export default { specimenName, microscopy, diagnosis, summary, validate, UPGRADE_TO };
