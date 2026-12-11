// Duodenal biopsy generator. Pure functions: (part, ctx) -> string.
// Villous architecture, intraepithelial lymphocytes and crypt hyperplasia derive a
// Marsh–Oberhuber type; peptic change, organisms and neoplasia are described alongside.
// Wording is protected by tests/duodenal.test.js — change it only deliberately.

const num = (v) => {
  const n = parseFloat(String(v ?? '').trim());
  return Number.isFinite(n) ? n : null;
};
const stripDot = (s) => String(s ?? '').trim().replace(/\.+$/, '');
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const listJoin = (items) => {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a[0] || '';
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};

export function specimenName(part) {
  const site = (part.values.specimenName || '').trim();
  if (!site) return 'Duodenum, biopsy';
  return /duoden/i.test(site) ? `${site}, biopsy` : `Duodenum, ${site}, biopsy`;
}

/** "DUODENUM, D2, biopsy" — the site in lower case unless it is an abbreviation such as D2. */
export function organPhrase(part, ctx) {
  const noun = ctx?.schema?.specimenNoun || 'biopsy';
  let site = (part.values.specimenName || '').replace(/\s*\bduoden(um|al)\b\s*/i, ' ').replace(/^[\s,]+|[\s,]+$/g, '').trim();
  if (!site) return `DUODENUM, ${noun}`;
  if (!/^D\d/.test(site)) site = site.charAt(0).toLowerCase() + site.slice(1);
  return `DUODENUM, ${site}, ${noun}`;
}

export const isBlunted = (v) => ['Mild blunting', 'Marked blunting', 'Flat (absent villi)'].includes(v.villi);
export const ielIncreased = (v) => v.iel === 'Increased';

const BLUNT_TO_MARSH = { 'Mild blunting': '3a', 'Marked blunting': '3b', 'Flat (absent villi)': '3c' };
const MARSH_RANK = { 0: 0, 1: 1, 2: 2, '3a': 3, '3b': 4, '3c': 5 };

/**
 * Marsh–Oberhuber type, or null when the pattern does not fit the scheme
 * (e.g. villous blunting without intraepithelial lymphocytosis) or is overridden to "Not stated".
 */
export function marsh(v) {
  const o = v.marshOverride;
  if (o && o !== 'Auto') return o === 'Not stated' ? null : o;
  if (!ielIncreased(v)) return isBlunted(v) ? null : '0';
  if (isBlunted(v)) return BLUNT_TO_MARSH[v.villi];
  return v.cryptHyperplasia === 'Present' ? '2' : '1';
}
export const marshRank = (v) => MARSH_RANK[marsh(v)] ?? 0;

export const isPeptic = (v) => v.brunner === 'Brunner gland hyperplasia' || v.foveolar === 'Present';
export const isActive = (v) => ['Neutrophils', 'Erosion', 'Ulceration'].includes(v.activity);
export const isNeoplastic = (v) => Boolean(v.neoplasia && v.neoplasia !== 'None');

// ---------- microscopy ----------

const OTHER_SENTENCE = {
  Lymphangiectasia: 'Dilated lymphatic channels are present within the lamina propria, consistent with lymphangiectasia.',
  'Foamy macrophages in the lamina propria': 'The lamina propria contains aggregates of foamy macrophages; PAS and Ziehl–Neelsen stains are recommended to exclude Whipple disease and mycobacterial infection.',
  'Amyloid deposition': 'Amorphous eosinophilic material is deposited around vessels and within the lamina propria, suspicious for amyloid; Congo red staining is recommended.',
  'Viral cytopathic change': 'Enlarged cells with intranuclear and cytoplasmic inclusions consistent with viral cytopathic change are present; immunohistochemistry for CMV is recommended.',
};

const ADENOMA_LGD_MICRO = {
  'Tubular (default)': 'There is an adenoma composed of tubular glands lined by epithelium with elongated hyperchromatic nuclei, nuclear stratification confined to the basal half and preserved polarity, in keeping with low grade dysplasia. No high grade dysplasia or invasive malignancy is seen.',
  Tubulovillous: 'There is a tubulovillous adenoma composed of mixed tubular and villous fronds lined by intestinal-type dysplastic epithelium with elongated hyperchromatic nuclei, nuclear stratification confined to the basal half and preserved polarity, in keeping with low grade dysplasia. No high grade dysplasia or invasive malignancy is seen.',
  Villous: 'There is a villous adenoma composed of elongated papillary fronds with fibrovascular cores lined by intestinal-type dysplastic epithelium with elongated hyperchromatic nuclei, nuclear stratification confined to the basal half and preserved polarity, in keeping with low grade dysplasia. No high grade dysplasia or invasive malignancy is seen.',
  'Pyloric gland adenoma': 'There is a pyloric gland adenoma composed of closely packed, dilated pyloric-type tubules lined by cuboidal to low columnar cells with pale eosinophilic ground-glass cytoplasm and round to oval mildly atypical nuclei with preserved polarity, in keeping with low grade dysplasia. No high grade dysplasia or invasive malignancy is seen.',
  'Gastric foveolar-type adenoma': 'There is a gastric foveolar-type adenoma composed of elongated tubules and papillary folds lined by tall columnar mucinous cells with apical neutral mucin caps and basally oriented elongated hyperchromatic nuclei with preserved polarity, in keeping with low grade dysplasia. No high grade dysplasia or invasive malignancy is seen.',
  'Brunner gland adenoma / hamartoma': 'There is a polypoid Brunner gland lesion composed of lobules of hyperplastic mucinous Brunner glands admixed with smooth muscle and fibrous stroma, with focal overlying adenomatous epithelium showing elongated hyperchromatic nuclei and preserved polarity, in keeping with low grade dysplasia. No high grade dysplasia or invasive malignancy is seen.',
};

const ADENOMA_HGD_MICRO = {
  'Tubular (default)': 'There is an adenoma showing complex glandular architecture with full-thickness nuclear stratification, marked nuclear pleomorphism and loss of polarity, in keeping with high grade dysplasia. No invasive malignancy is seen in the material examined.',
  Tubulovillous: 'There is a tubulovillous adenoma showing mixed tubular and villous architecture with complex cribriforming, full-thickness nuclear stratification, marked nuclear pleomorphism and loss of polarity, in keeping with high grade dysplasia. No invasive malignancy is seen in the material examined.',
  Villous: 'There is a villous adenoma composed of complex elongated villous fronds with architectural complexity, full-thickness nuclear stratification, marked nuclear pleomorphism and loss of polarity, in keeping with high grade dysplasia. No invasive malignancy is seen in the material examined.',
  'Pyloric gland adenoma': 'There is a pyloric gland adenoma composed of closely packed pyloric-type tubules with ground-glass cytoplasm showing architectural complexity, enlarged pleomorphic nuclei, prominent nucleoli and loss of polarity, in keeping with high grade dysplasia. No invasive malignancy is seen in the material examined.',
  'Gastric foveolar-type adenoma': 'There is a gastric foveolar-type adenoma lined by tall mucinous foveolar-type epithelium showing architectural complexity, mucin depletion, marked nuclear pleomorphism, full-thickness stratification and loss of polarity, in keeping with high grade dysplasia. No invasive malignancy is seen in the material examined.',
  'Brunner gland adenoma / hamartoma': 'There is a polypoid Brunner gland lesion composed of lobules of hyperplastic mucinous Brunner glands admixed with smooth muscle and fibrous stroma, with overlying dysplastic epithelium showing architectural complexity, marked nuclear pleomorphism and loss of polarity, in keeping with high grade dysplasia. No invasive malignancy is seen in the material examined.',
};

const ADENO_CONV_GRADE_MICRO = {
  'Well differentiated': 'Infiltrating well-formed irregular glands lined by atypical columnar cells with elongated hyperchromatic nuclei in a desmoplastic stroma are present, consistent with well differentiated adenocarcinoma.',
  'Moderately differentiated': 'Infiltrating irregular and fused glands lined by markedly atypical cells with nuclear pleomorphism and mitotic figures in a desmoplastic stroma are present, consistent with moderately differentiated adenocarcinoma.',
  'Poorly differentiated': 'Infiltrating irregular nests, cords and poorly formed glands of markedly pleomorphic atypical cells with frequent mitotic figures in a desmoplastic stroma are present, consistent with poorly differentiated adenocarcinoma.',
};

const ADENO_SUBTYPE_MORPH = {
  'Pancreatobiliary / ampullary type': [
    'Infiltrating small angulated tubular glands and single cells lined by cuboidal to low columnar atypical cells with rounded vesicular nuclei and eosinophilic cytoplasm in a dense desmoplastic stroma are present',
    'adenocarcinoma of pancreatobiliary / ampullary type',
  ],
  'Mucinous adenocarcinoma': [
    'Abundant pools of extracellular mucin containing floating strips, clusters and irregular glands of markedly atypical columnar and signet-ring-like cells infiltrating the stroma are present',
    'mucinous adenocarcinoma',
  ],
  'Poorly cohesive / signet-ring cell carcinoma': [
    'Singly dispersed poorly cohesive malignant cells and signet-ring cells with intracytoplasmic mucin vacuoles compressing crescentic hyperchromatic nuclei infiltrate the lamina propria and desmoplastic stroma',
    'poorly cohesive / signet-ring cell carcinoma',
    true,
  ],
  'Medullary carcinoma': [
    'Sheets and syncytial nests of poorly differentiated polygonal malignant cells with vesicular nuclei, prominent nucleoli and a prominent intratumoural and peritumoural lymphocytic infiltrate are present',
    'medullary carcinoma',
    true,
  ],
};

const NECROSIS_MICRO = {
  Absent: 'No tumour necrosis is identified.',
  Focal: 'Focal tumour necrosis is present.',
  Extensive: 'Extensive tumour necrosis is present.',
};

const LVI_MICRO = {
  'Not identified': 'No lymphovascular invasion is identified in the biopsy material.',
  Present: 'Lymphovascular invasion is present.',
};

const MMR_MICRO = {
  'Retained (MLH1, PMS2, MSH2, MSH6)': 'Immunohistochemistry shows retained nuclear expression of MLH1, PMS2, MSH2 and MSH6 in the tumour cells (mismatch repair proficient).',
  'Loss of MLH1 and PMS2': 'Immunohistochemistry shows loss of nuclear expression of MLH1 and PMS2 in the tumour cells, with retained MSH2 and MSH6 (mismatch repair deficient).',
  'Loss of MSH2 and MSH6': 'Immunohistochemistry shows loss of nuclear expression of MSH2 and MSH6 in the tumour cells, with retained MLH1 and PMS2 (mismatch repair deficient).',
  'Isolated loss of PMS2': 'Immunohistochemistry shows isolated loss of nuclear expression of PMS2 in the tumour cells, with retained MLH1, MSH2 and MSH6 (mismatch repair deficient).',
  'Isolated loss of MSH6': 'Immunohistochemistry shows isolated loss of nuclear expression of MSH6 in the tumour cells, with retained MLH1, PMS2 and MSH2 (mismatch repair deficient).',
};

const NET_GRADE_TEXT = {
  'Grade 1 (G1)': 'grade 1',
  'Grade 2 (G2)': 'grade 2',
  'Grade 3 (G3)': 'grade 3',
};

const NET_MARKER_NAME = {
  'Synaptophysin positive': 'synaptophysin',
  'Chromogranin A positive': 'chromogranin A',
  'INSM1 positive': 'INSM1',
  'Gastrin positive': 'gastrin',
  'Somatostatin positive': 'somatostatin',
};

function adenoMicroscopy(v) {
  const out = [];
  const grade = v.adenoGrade && v.adenoGrade !== 'Not specified' ? v.adenoGrade : '';
  const subtype = v.adenoSubtype || 'Conventional / intestinal type';
  if (subtype === 'Conventional / intestinal type') {
    out.push(ADENO_CONV_GRADE_MICRO[grade] || 'Infiltrating irregular glands lined by markedly atypical cells with a desmoplastic stromal response are present, consistent with adenocarcinoma.');
  } else if (ADENO_SUBTYPE_MORPH[subtype]) {
    const [lead, entity, parenGrade] = ADENO_SUBTYPE_MORPH[subtype];
    const qualified = !grade ? entity : parenGrade ? `${entity} (${grade.toLowerCase()})` : `${grade.toLowerCase()} ${entity}`;
    out.push(`${lead}, consistent with ${qualified}.`);
  } else {
    out.push('Infiltrating irregular glands lined by markedly atypical cells with a desmoplastic stromal response are present, consistent with adenocarcinoma.');
  }
  if (NECROSIS_MICRO[v.tumourNecrosis]) out.push(NECROSIS_MICRO[v.tumourNecrosis]);
  if (LVI_MICRO[v.lviBiopsy]) out.push(LVI_MICRO[v.lviBiopsy]);
  if (MMR_MICRO[v.mmr]) out.push(MMR_MICRO[v.mmr]);
  return out;
}

function netMicroscopy(v) {
  const grade = NET_GRADE_TEXT[v.netGrade] || '';
  const ki67 = stripDot(v.netKi67);
  const mitoses = stripDot(v.netMitoses);
  const ihc = arr(v.netIhc).filter(Boolean);
  if (!grade && !ki67 && !mitoses && !ihc.length) {
    return ['Within the lamina propria and submucosa there are nests and trabeculae of uniform cells with granular cytoplasm and stippled chromatin, consistent with a well differentiated neuroendocrine tumour; synaptophysin, chromogranin and Ki-67 are recommended for confirmation and grading.'];
  }
  const out = [];
  out.push(`Within the lamina propria and submucosa there are nests and trabeculae of uniform cells with granular cytoplasm and stippled chromatin, consistent with a well differentiated neuroendocrine tumour${grade ? `, ${grade}` : ''}.`);
  if (mitoses) out.push(`The mitotic count is ${mitoses}.`);
  if (ihc.length) {
    const markers = ihc.map((m) => NET_MARKER_NAME[m] || m.replace(/\s+positive$/i, ''));
    out.push(`On immunohistochemistry, the tumour cells are positive for ${listJoin(markers)}.`);
  }
  if (ki67) {
    const formatted = /^\d+(?:\.\d+)?$/.test(ki67) ? `${ki67}%` : ki67;
    out.push(`The Ki-67 proliferation index is ${formatted}.`);
  } else if (ihc.length && !grade) {
    out.push('Ki-67 proliferation index is recommended for grading.');
  }
  return out;
}

function neoplasiaMicroscopy(v) {
  if (!isNeoplastic(v)) return [];
  const out = [];
  if (v.neoplasia === 'Adenoma, low grade dysplasia') {
    const type = v.adenomaType || 'Tubular (default)';
    out.push(ADENOMA_LGD_MICRO[type] || ADENOMA_LGD_MICRO['Tubular (default)']);
  } else if (v.neoplasia === 'Adenoma, high grade dysplasia') {
    const type = v.adenomaType || 'Tubular (default)';
    out.push(ADENOMA_HGD_MICRO[type] || ADENOMA_HGD_MICRO['Tubular (default)']);
  } else if (v.neoplasia === 'Adenocarcinoma') {
    out.push(...adenoMicroscopy(v));
  } else if (v.neoplasia === 'Neuroendocrine tumour') {
    out.push(...netMicroscopy(v));
  } else if (v.neoplasia === 'Neuroendocrine carcinoma (poorly differentiated)') {
    out.push('Sheets and solid nests of poorly differentiated malignant cells with high nuclear-to-cytoplasmic ratio, hyperchromatic nuclei, nuclear moulding, brisk mitotic activity and tumour necrosis are present, consistent with poorly differentiated neuroendocrine carcinoma.');
  } else if (v.neoplasia === 'Brunner gland hamartoma / adenoma') {
    out.push('There is a polypoid proliferation of lobules of bland mucinous Brunner glands separated by fibromuscular septa, with focal cystic dilatation and unremarkable overlying duodenal mucosa, consistent with a Brunner gland hamartoma / adenoma. No dysplasia or malignancy is seen.');
  } else if (v.neoplasia === 'Atypical lymphoid infiltrate') {
    out.push('The lamina propria is expanded by a dense monotonous lymphoid infiltrate that effaces the crypts; immunohistochemistry is recommended to characterise the infiltrate and exclude lymphoma.');
  }
  const extraIhc = stripDot(v.ihcOther);
  if (extraIhc) {
    out.push(/^(immunohistochemistry|on immunohistochemistry|ihc)\b/i.test(extraIhc) ? `${extraIhc}.` : `Immunohistochemistry: ${extraIhc}.`);
  }
  return out;
}

export function microscopy(part, ctx) {
  const v = part.values;
  const s = [];
  const n = num(v.pieces);
  s.push(`Sections show ${n && n > 1 ? `${n} pieces` : 'a piece'} of duodenal mucosa.`);

  // Architecture and IELs
  if (!isBlunted(v)) {
    s.push(v.cryptHyperplasia === 'Present' ? 'The villous architecture is preserved but the crypts are hyperplastic.' : 'The villous and crypt architecture are intact.');
  } else {
    const villi = v.villi === 'Flat (absent villi)' ? 'The mucosa is flat with absent villi' : v.villi === 'Marked blunting' ? 'The villi are markedly blunted' : 'The villi are mildly blunted';
    s.push(`${villi}${v.cryptHyperplasia === 'Present' ? ', with crypt hyperplasia and a reduced villous to crypt ratio' : ''}.`);
  }
  if (ielIncreased(v)) {
    const c = num(v.ielCount);
    s.push(`Intraepithelial lymphocytes are increased${c ? ` (approximately ${Math.round(c)} per 100 enterocytes)` : ''}, including at the villous tips.`);
  } else {
    s.push('Intraepithelial lymphocytes are not increased.');
  }

  // Lamina propria and activity
  const eos = v.eosinophils === 'Increased';
  if (v.lpInflammation === 'Increased chronic inflammation') s.push(`The lamina propria shows an increased chronic inflammatory infiltrate of plasma cells and lymphocytes${eos ? ' with increased eosinophils' : ''}.`);
  else s.push(eos ? 'The lamina propria contains increased numbers of eosinophils.' : 'The lamina propria contains moderate numbers of plasma cells, lymphocytes and eosinophils.');
  if (v.activity === 'Neutrophils') s.push('Neutrophils are present within the surface epithelium and crypts.');
  else if (v.activity === 'Erosion') s.push('There is surface erosion with reactive epithelial change and neutrophilic inflammation.');
  else if (v.activity === 'Ulceration') s.push('There is ulceration with granulation tissue and fibrinopurulent exudate.');

  // Peptic change
  if (v.brunner === 'Brunner gland hyperplasia' && v.foveolar === 'Present') s.push('Brunner gland hyperplasia and gastric foveolar metaplasia of the surface epithelium are present.');
  else if (v.brunner === 'Brunner gland hyperplasia') s.push('Brunner gland hyperplasia is present.');
  else if (v.foveolar === 'Present') s.push('Gastric foveolar metaplasia of the surface epithelium is present.');
  else s.push('Metaplastic changes are absent.');

  // Organisms and other
  if (v.giardia === 'Present') s.push('Pear-shaped trophozoites consistent with Giardia are present within the surface mucus.');
  if (v.hpylori === 'Present') s.push('Helicobacter-like organisms are seen on the surface of the metaplastic foveolar epithelium.');
  if (v.granuloma === 'Present') s.push('A non-necrotising epithelioid granuloma is present within the lamina propria.');
  if (OTHER_SENTENCE[v.other]) s.push(OTHER_SENTENCE[v.other]);
  s.push(...neoplasiaMicroscopy(v));

  // Negatives
  const negatives = [];
  if (!isActive(v)) negatives.push('cryptitis', 'crypt abscess');
  if (v.granuloma !== 'Present') negatives.push('granuloma');
  if (v.other !== 'Viral cytopathic change') negatives.push('viral cytopathic change');
  if (v.giardia !== 'Present') negatives.push('parasite');
  if (negatives.length) s.push(`No ${listJoin(negatives).replace(' and ', ' or ')} is present.`);
  const tail = [];
  if (v.activity !== 'Ulceration') tail.push('ulceration');
  if (!isNeoplastic(v)) tail.push('dysplasia', 'malignancy');
  if (tail.length) s.push(`There is no evidence of ${listJoin(tail).replace(' and ', ' or ')}.`);

  // Interpretation
  if (ctx?.options?.coeliacComment !== false && !isNeoplastic(v)) {
    const m = marsh(v);
    if (m && m.startsWith('3')) s.push('The combination of villous atrophy, crypt hyperplasia and intraepithelial lymphocytosis is consistent with coeliac disease in the appropriate serological context; other causes of this pattern (medication, infection, autoimmune enteropathy, common variable immunodeficiency) cannot be entirely excluded histologically.');
    else if (m === '1' || m === '2') s.push('Increased intraepithelial lymphocytes with preserved villous architecture is a non-specific finding; the differential includes coeliac disease (including treated or early disease), Helicobacter gastritis, medication effect and infection. Correlation with coeliac serology is recommended.');
    else if (isBlunted(v) && !ielIncreased(v)) s.push('Villous blunting without intraepithelial lymphocytosis is non-specific and may reflect peptic injury, medication effect or tangential sectioning; the findings are not typical of coeliac disease.');
  }

  const notes = (v.additionalNotes || '').trim();
  if (notes) s.push(notes);
  return `(${part.label}) ${s.join(' ')}`;
}

// ---------- diagnosis ----------

const ADENOMA_LGD_DX = {
  'Tubular (default)': 'TUBULAR ADENOMA with LOW GRADE DYSPLASIA',
  Tubulovillous: 'TUBULOVILLOUS ADENOMA with LOW GRADE DYSPLASIA',
  Villous: 'VILLOUS ADENOMA with LOW GRADE DYSPLASIA',
  'Pyloric gland adenoma': 'PYLORIC GLAND ADENOMA with LOW GRADE DYSPLASIA',
  'Gastric foveolar-type adenoma': 'GASTRIC FOVEOLAR-TYPE ADENOMA with LOW GRADE DYSPLASIA',
  'Brunner gland adenoma / hamartoma': 'BRUNNER GLAND ADENOMA / HAMARTOMA with LOW GRADE DYSPLASIA',
};

const ADENOMA_HGD_DX = {
  'Tubular (default)': 'ADENOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined',
  Tubulovillous: 'TUBULOVILLOUS ADENOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined',
  Villous: 'VILLOUS ADENOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined',
  'Pyloric gland adenoma': 'PYLORIC GLAND ADENOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined',
  'Gastric foveolar-type adenoma': 'GASTRIC FOVEOLAR-TYPE ADENOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined',
  'Brunner gland adenoma / hamartoma': 'BRUNNER GLAND ADENOMA / HAMARTOMA with HIGH GRADE DYSPLASIA; no invasive malignancy in the material examined',
};

const MMR_DX = {
  'Retained (MLH1, PMS2, MSH2, MSH6)': 'mismatch repair proficient (retained MLH1, PMS2, MSH2 and MSH6)',
  'Loss of MLH1 and PMS2': 'mismatch repair deficient (loss of MLH1 and PMS2)',
  'Loss of MSH2 and MSH6': 'mismatch repair deficient (loss of MSH2 and MSH6)',
  'Isolated loss of PMS2': 'mismatch repair deficient (isolated loss of PMS2)',
  'Isolated loss of MSH6': 'mismatch repair deficient (isolated loss of MSH6)',
};

const NET_GRADE_DX = {
  'Grade 1 (G1)': 'GRADE 1',
  'Grade 2 (G2)': 'GRADE 2',
  'Grade 3 (G3)': 'GRADE 3',
};

function adenoDiagnosis(v) {
  const gradeUpper = v.adenoGrade && v.adenoGrade !== 'Not specified' ? v.adenoGrade.toUpperCase() : '';
  const subtype = v.adenoSubtype || 'Conventional / intestinal type';
  let head;
  if (subtype === 'Pancreatobiliary / ampullary type') {
    head = `${gradeUpper ? `${gradeUpper} ` : ''}ADENOCARCINOMA, PANCREATOBILIARY / AMPULLARY TYPE`;
  } else if (subtype === 'Mucinous adenocarcinoma') {
    head = `${gradeUpper ? `${gradeUpper} ` : ''}MUCINOUS ADENOCARCINOMA`;
  } else if (subtype === 'Poorly cohesive / signet-ring cell carcinoma') {
    head = `POORLY COHESIVE / SIGNET-RING CELL CARCINOMA${gradeUpper ? `, ${gradeUpper}` : ''}`;
  } else if (subtype === 'Medullary carcinoma') {
    head = `MEDULLARY CARCINOMA${gradeUpper ? `, ${gradeUpper}` : ''}`;
  } else {
    head = `${gradeUpper ? `${gradeUpper} ` : ''}ADENOCARCINOMA`;
  }
  const extras = [];
  if (v.lviBiopsy === 'Present') extras.push('lymphovascular invasion present');
  if (MMR_DX[v.mmr]) extras.push(MMR_DX[v.mmr]);
  return [head, ...extras].join('; ');
}

function netDiagnosis(v) {
  const gradeDx = NET_GRADE_DX[v.netGrade] || '';
  const hasDetail = Boolean(gradeDx || stripDot(v.netKi67) || stripDot(v.netMitoses) || arr(v.netIhc).length);
  if (!hasDetail) return 'WELL DIFFERENTIATED NEUROENDOCRINE TUMOUR; see comment';
  return gradeDx ? `WELL DIFFERENTIATED NEUROENDOCRINE TUMOUR, ${gradeDx}` : 'WELL DIFFERENTIATED NEUROENDOCRINE TUMOUR';
}

function neoplasiaDiagnosis(v) {
  if (!isNeoplastic(v)) return '';
  if (v.neoplasia === 'Adenoma, low grade dysplasia') {
    const type = v.adenomaType || 'Tubular (default)';
    return ADENOMA_LGD_DX[type] || ADENOMA_LGD_DX['Tubular (default)'];
  }
  if (v.neoplasia === 'Adenoma, high grade dysplasia') {
    const type = v.adenomaType || 'Tubular (default)';
    return ADENOMA_HGD_DX[type] || ADENOMA_HGD_DX['Tubular (default)'];
  }
  if (v.neoplasia === 'Adenocarcinoma') return adenoDiagnosis(v);
  if (v.neoplasia === 'Neuroendocrine tumour') return netDiagnosis(v);
  if (v.neoplasia === 'Neuroendocrine carcinoma (poorly differentiated)') return 'POORLY DIFFERENTIATED NEUROENDOCRINE CARCINOMA';
  if (v.neoplasia === 'Brunner gland hamartoma / adenoma') return 'BRUNNER GLAND HAMARTOMA / ADENOMA';
  if (v.neoplasia === 'Atypical lymphoid infiltrate') return 'ATYPICAL LYMPHOID INFILTRATE; immunohistochemistry to follow';
  return '';
}

export function coeliacClause(v) {
  const m = marsh(v);
  if (!m || m === '0') return '';
  if (m.startsWith('3')) return `VILLOUS ATROPHY WITH INTRAEPITHELIAL LYMPHOCYTOSIS${v.cryptHyperplasia === 'Present' ? ' AND CRYPT HYPERPLASIA' : ''} (MARSH ${m}), consistent with coeliac disease in the appropriate serological context`;
  if (m === '2') return 'INCREASED INTRAEPITHELIAL LYMPHOCYTES WITH CRYPT HYPERPLASIA AND PRESERVED VILLOUS ARCHITECTURE (MARSH 2); see comment';
  return 'INCREASED INTRAEPITHELIAL LYMPHOCYTES WITH PRESERVED VILLOUS ARCHITECTURE (MARSH 1); see comment';
}

export function diagnosis(part, ctx) {
  const v = part.values;
  const clauses = [];
  const neoDx = neoplasiaDiagnosis(v);
  if (neoDx) clauses.push(neoDx);
  const coeliac = coeliacClause(v);
  if (coeliac) clauses.push(coeliac);
  if (isBlunted(v) && !ielIncreased(v) && !coeliac) clauses.push('VILLOUS BLUNTING WITHOUT INTRAEPITHELIAL LYMPHOCYTOSIS; see comment');

  const activity = v.activity === 'Erosion' ? ' WITH EROSION' : v.activity === 'Ulceration' ? ' WITH ULCERATION' : '';
  if (isPeptic(v)) clauses.push(`${isActive(v) ? 'ACTIVE ' : ''}PEPTIC DUODENITIS${activity}`);
  else if (isActive(v)) clauses.push(`ACTIVE DUODENITIS${activity}`);
  else if (v.lpInflammation === 'Increased chronic inflammation' && !coeliac) clauses.push('CHRONIC DUODENITIS');
  if (v.eosinophils === 'Increased' && !isPeptic(v) && !isActive(v)) clauses.push('INCREASED LAMINA PROPRIA EOSINOPHILS');
  if (v.giardia === 'Present') clauses.push('GIARDIASIS');
  if (v.granuloma === 'Present') clauses.push('GRANULOMATOUS INFLAMMATION');
  if (v.other === 'Lymphangiectasia') clauses.push('LYMPHANGIECTASIA');
  if (v.other === 'Foamy macrophages in the lamina propria') clauses.push('FOAMY MACROPHAGE INFILTRATE; special stains to follow');
  if (v.other === 'Amyloid deposition') clauses.push('DEPOSITS SUSPICIOUS FOR AMYLOID; Congo red to follow');
  if (v.other === 'Viral cytopathic change') clauses.push('VIRAL CYTOPATHIC CHANGE; CMV immunohistochemistry to follow');

  const extras = [];
  if (v.hpylori === 'Present') extras.push('Helicobacter-like organisms present');
  if (!clauses.length) clauses.push('DUODENAL MUCOSA WITH NO SIGNIFICANT HISTOLOGICAL ABNORMALITY');
  return `(${part.label}) ${organPhrase(part, ctx)} - ${[...clauses, ...extras].join('; ')}`;
}

// ---------- case summary ----------

const partList = (parts) => (parts.length === 1 ? `part ${parts[0].label}` : `parts ${listJoin(parts.map((p) => p.label))}`);

function summaryNeoLabel(v) {
  if (v.neoplasia === 'Brunner gland hamartoma / adenoma') return 'Brunner gland hamartoma / adenoma';
  if (v.neoplasia === 'Neuroendocrine carcinoma (poorly differentiated)') return 'poorly differentiated neuroendocrine carcinoma';
  return String(v.neoplasia || '').toLowerCase();
}

/** One SUMMARY line for multi-site series; omitted for single parts or when the option is off. */
export function summary(parts, ctx) {
  if (parts.length < 2 || ctx.options.summary === false) return '';
  const bits = [];
  const neo = parts.filter((p) => isNeoplastic(p.values));
  if (neo.length) bits.push(`${listJoin([...new Set(neo.map((p) => summaryNeoLabel(p.values)))])} in ${partList(neo)}`);
  const top = Math.max(...parts.map((p) => marshRank(p.values)));
  if (top > 0) {
    const topParts = parts.filter((p) => marshRank(p.values) === top);
    bits.push(`highest Marsh–Oberhuber type ${marsh(topParts[0].values)} (${partList(topParts)})`);
  }
  const peptic = parts.filter((p) => isPeptic(p.values) || isActive(p.values));
  if (peptic.length) bits.push(`${peptic.some((p) => isPeptic(p.values)) ? 'peptic duodenitis' : 'active duodenitis'} in ${partList(peptic)}`);
  const giardia = parts.filter((p) => p.values.giardia === 'Present');
  if (giardia.length) bits.push(`Giardia in ${partList(giardia)}`);
  if (!bits.length) return 'SUMMARY: No significant histological abnormality at any level sampled.';
  const text = bits.join('; ');
  return `SUMMARY: ${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

// ---------- clinical checks (Checks panel only) ----------

function parseKi67(raw) {
  const t = String(raw ?? '').trim();
  if (!t) return null;
  const gt = /^>\s*/.test(t);
  const lt = /^<\s*/.test(t);
  const nums = [...t.matchAll(/\d+(?:\.\d+)?/g)].map((m) => parseFloat(m[0])).filter(Number.isFinite);
  if (!nums.length) return null;
  return { value: Math.max(...nums), gt, lt };
}

export function validate(part) {
  const v = part.values || {};
  const issues = [];
  const info = (message, field) => issues.push({ level: 'info', message, ...(field ? { field } : {}) });
  const warn = (message, field) => issues.push({ level: 'warn', message, ...(field ? { field } : {}) });

  if (v.neoplasia === 'Adenocarcinoma' && (!v.mmr || v.mmr === 'Not performed')) {
    info('Adenocarcinoma: consider mismatch repair (MMR) immunohistochemistry (MLH1, PMS2, MSH2, MSH6) for Lynch syndrome screening and prognostic/therapeutic assessment.', 'mmr');
  }

  if (v.neoplasia === 'Neuroendocrine tumour') {
    const graded = Boolean(v.netGrade && v.netGrade !== 'Not graded (pending Ki-67)');
    const ki67Text = String(v.netKi67 || '').trim();
    if (graded && !ki67Text) {
      info('Neuroendocrine tumour WHO grade selected without a Ki-67 proliferation index: record the Ki-67 percentage to support the grade.', 'netKi67');
    }
    const k = parseKi67(ki67Text);
    if (k && graded) {
      const over20 = (k.gt && k.value >= 20) || (!k.lt && k.value > 20);
      const between3And20 = !over20 && ((k.gt && k.value >= 3) || (!k.lt && k.value >= 3));
      if (over20 && ['Grade 1 (G1)', 'Grade 2 (G2)'].includes(v.netGrade)) {
        warn('WHO grade vs Ki-67 discordance: a Ki-67 proliferation index > 20% corresponds to WHO Grade 3 (G3) rather than Grade 1 or Grade 2; also consider excluding poorly differentiated neuroendocrine carcinoma.', 'netGrade');
      } else if (between3And20 && v.netGrade === 'Grade 1 (G1)') {
        warn('WHO grade vs Ki-67 discordance: a Ki-67 proliferation index of 3–20% corresponds to WHO Grade 2 (G2) rather than Grade 1 (G1).', 'netGrade');
      }
    }
  }

  if (isBlunted(v) && !ielIncreased(v)) {
    info('Villous blunting without intraepithelial lymphocytosis: consider non-coeliac causes including peptic injury, medication effect (NSAIDs, olmesartan), infection and tangential sectioning.', 'villi');
  }

  if (v.neoplasia === 'Adenoma, high grade dysplasia') {
    info('High grade dysplasia on biopsy: correlate endoscopically and with completeness of excision to exclude a deeper invasive component.', 'neoplasia');
  }

  return issues;
}

export default { specimenName, microscopy, diagnosis, summary, validate };
