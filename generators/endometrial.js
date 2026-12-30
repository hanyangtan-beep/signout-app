import { checks } from './_house.js';
// Endometrial biopsy / curettings generator. Pure functions: (part, ctx) -> string.
// House wording taken from the corpus (phase sentences, hyperplasia, endometrioid and
// serous carcinoma, MMR / p53 lines). The products-of-gestation path is protected by
// tests/products_of_gestation.test.js; the endometrial lines have no golden test of their own.
//
// Products of gestation (benign batch 2, 2026-09-24). A tissue mass passed per vaginam or a uterine
// evacuation is a specimen type of this form, reported as the house checklist rather than as
// endometrium. Measured on the released reports (docs/case-mix/benign-resections-2021-2026.md;
// counts only): the checklist below is the microscopy of every checklist-form report, the diagnosis
// reads PRODUCTS OF GESTATION (never "conception"); where "confirmed" follows it (49 times, 52 bare) it
// is always lower case, and a specimen without villi is signed out "DECIDUA only". The RCPath tissue
// pathway for gynaecological pathology (V3, 2023) section 11.5 asks for the presence and appearance of the
// villi; without villi, implantation-site trophoblast or foetal tissue an ectopic pregnancy is to be
// suspected and the result communicated quickly, which the Checks panel prompts rather than the print.
//
// Aspirates (user request, 2026-10-05). Most released endometrial samples are aspirates (the head names
// aspiration or an aspirate far more often than curettings, and Pipelle almost never), so an aspirate is
// the default and the line names it: "ENDOMETRIUM, aspirate". The request line fills the type (aspirate,
// Pipelle or EA; curettings or D&C; biopsy; hysteroscopic; polypectomy). A benign diagnosis is not
// followed by "no evidence of hyperplasia or malignancy": the released lines rarely add it, and the
// microscopy already closes on it. After atypical hyperplasia the invasive-carcinoma clause stays, and a
// gestational part keeps "no evidence of gestational trophoblastic disease".

const NP = 'Not performed';
const has = (v) => v && v !== NP && v !== 'None' && v !== 'Absent';

export const isInadequate = (v) => v.amount === 'Scanty (inadequate for assessment)' || v.amount === 'No endometrium (mucus, blood and cervical tissue only)';
export const noEndometrium = (v) => v.amount === 'No endometrium (mucus, blood and cervical tissue only)';
export const hasCarcinoma = (v) => has(v.carcinoma) && !isInadequate(v);
export const hasHyperplasia = (v) => has(v.hyperplasia) && !isInadequate(v) && !hasCarcinoma(v);
export const isAtypical = (v) => hasHyperplasia(v) && v.hyperplasia === 'Atypical hyperplasia / EIN';
export const hasPolyp = (v) => (v.polyp === 'Present' || v.polyp === 'Fragments suggestive of polyp') && !noEndometrium(v);
export const hasEndometritis = (v) => has(v.endometritis) && !noEndometrium(v);
export const isGestational = (v) => v.phase === 'Gestational (decidua and hypersecretory glands)' && !isInadequate(v);

/** Products-of-gestation specimen types: the part prints the checklist, not the endometrial narrative. */
export const POG_TYPES = ['Tissue mass', 'Tissue mass, per vaginam', 'Uterus, suction evacuation', 'Uterus, evacuation of retained products of gestation'];
export const isPog = (v) => POG_TYPES.includes(v.specimenType);
const IMPLANT = 'Absent; implantation-site trophoblast present';
const MOLES = ['Partial hydatidiform mole', 'Complete hydatidiform mole'];

const NOUN = {
  'Endometrial aspirate': 'aspirate',
  'Endometrial curettings': 'curettings',
  'Endometrial biopsy': 'biopsy',
  'Hysteroscopic biopsy': 'hysteroscopic biopsy',
  'Endometrial polypectomy': 'polypectomy',
  // Retired option (2026-10-05): a saved draft that chose it reads as the aspirate it was.
  'Endometrial biopsy (Pipelle)': 'aspirate'
};
const noun = (v) => NOUN[v.specimenType] || 'aspirate';

// "Tissue mass, per vaginam" -> "TISSUE MASS, per vaginam"; "Uterus, suction evacuation" -> "UTERUS, suction evacuation".
const pogHead = (t) => t.replace(/^[^,]+/, (m) => m.toUpperCase());

export function specimenName(part) {
  if (isPog(part.values)) return part.values.specimenType;
  return `Endometrium, ${noun(part.values)}`;
}
export function organPhrase(part) {
  if (isPog(part.values)) return pogHead(part.values.specimenType);
  return `ENDOMETRIUM, ${noun(part.values)}`;
}

// ---------- products of gestation ----------

const VILLOUS = { Unremarkable: '', 'Hydropic change': ' (with hydropic change)', Sclerotic: ' (sclerotic)' };
const GTD_LINE = {
  'No evidence': 'No evidence of gestational trophoblastic disease',
  'Partial hydatidiform mole': 'Features of partial hydatidiform mole',
  'Complete hydatidiform mole': 'Features of complete hydatidiform mole'
};

/** The house checklist; the bare "(A)" heading line is dropped in a single-part case. */
export function pogMicroscopy(part) {
  const v = part.values;
  const lines = [`(${part.label})`, '- Chorionic villi'];
  if (v.villi === 'Present') {
    lines.push(`   - Present${VILLOUS[v.villousAppearance] || ''}`);
    lines.push(`   - Villitis ${v.villitis === 'Present' ? 'present' : 'absent'}`);
    lines.push(`   - ${GTD_LINE[v.gtd] || GTD_LINE['No evidence']}`);
  } else if (v.villi === 'Absent' || v.villi === IMPLANT) {
    lines.push('   - Absent');
    if (v.villi === IMPLANT) lines.push('- Implantation-site intermediate trophoblast: Present');
  } else {
    lines.push('   - Not recorded');
  }
  lines.push(`- Decidua: ${v.decidua === 'Absent' ? 'Absent' : 'Present'}`);
  lines.push(`- Hypersecretory endometrium: ${v.hypersecretory === 'Absent' ? 'Absent' : 'Present'}`);
  lines.push(`- Foetal parts: ${v.foetalParts === 'Present' ? 'Present' : 'Absent'}`);
  const notes = (v.additionalNotes || '').trim();
  if (notes) lines.push(notes);
  return lines.join('\n');
}

/** Diagnosis after the head. Foetal parts or implantation-site trophoblast confirm an intrauterine gestation without villi. */
export function pogDiagnosis(v) {
  if (v.villi === 'Present') {
    if (v.gtd === 'Partial hydatidiform mole') return 'Consistent with PARTIAL HYDATIDIFORM MOLE';
    if (v.gtd === 'Complete hydatidiform mole') return 'COMPLETE HYDATIDIFORM MOLE';
    return 'PRODUCTS OF GESTATION confirmed';
  }
  if (v.villi === IMPLANT) return 'IMPLANTATION-SITE TROPHOBLAST WITHOUT CHORIONIC VILLI';
  if (v.villi === 'Absent') {
    if (v.foetalParts === 'Present') return 'PRODUCTS OF GESTATION confirmed';
    if (v.decidua !== 'Absent') return 'DECIDUA only';
    if (v.hypersecretory !== 'Absent') return 'HYPERSECRETORY ENDOMETRIUM only';
    return 'NO PRODUCTS OF GESTATION IDENTIFIED';
  }
  return 'chorionic villi not recorded';
}

/** Checks for products-of-gestation and carcinoma parts (Checks panel only; never printed in report). */
export function validate(part) {
  const v = part.values;
  const { out, err, warn, info } = checks();
  if (isPog(v)) {
    if (!v.villi) err('Chorionic villi: record present or absent.', 'villi');
    else if (v.villi === 'Absent' && v.foetalParts !== 'Present') {
      warn('No chorionic villi, implantation-site trophoblast or foetal parts: an ectopic pregnancy should be suspected. Communicate the result to the clinical team promptly (the no-villi comment is available).', 'villi');
    }
    if (v.villi === 'Present' && MOLES.includes(v.gtd)) warn('Hydatidiform mole: communicate the result to the clinical team urgently if the diagnosis was not expected.', 'gtd');
    return out;
  }
  if (!hasCarcinoma(v)) return out;
  if (v.carcinoma === 'Endometrioid carcinoma') {
    const grade = v.figoGrade || '1';
    if (grade === '1' && v.nuclearAtypia === 'Marked (nuclear grade 3)') {
      warn('Nuclear grade 3 in the majority of an endometrioid carcinoma raises architectural grade 1 to FIGO grade 2; consider p53 immunohistochemistry to exclude serous carcinoma or p53-abnormal molecular class.', 'figoGrade');
    }
    if (grade === '1' && arr(v.carcinomaArchitecture).includes('Solid (non-squamous)')) {
      info('Solid (non-squamous) architecture selected with FIGO grade 1: confirm solid non-squamous growth is 5% or less (exclude squamous morules from the solid percentage).', 'figoGrade');
    }
    if ((grade === '1' || grade === '2') && /^Aberrant/.test(v.p53 || '')) {
      warn('Aberrant p53 in a low-grade endometrioid carcinoma: review morphology to exclude serous carcinoma (glandular variant) and note p53-abnormal molecular profile.', 'p53');
    }
  }
  if (v.carcinoma === 'Serous carcinoma' && v.p53 === 'Wild type') {
    warn('Wild-type p53 is unusual in uterine serous carcinoma: review morphology and consider high-grade endometrioid or clear cell carcinoma.', 'p53');
  }
  if (v.carcinoma === 'Carcinosarcoma' && v.csSarcomatous === 'Heterologous, other or mixed (specify)' && !(v.csSarcomatousDetail || '').trim()) {
    warn('Specify the heterologous sarcomatous component(s).', 'csSarcomatousDetail');
  }
  return out;
}

// ---------- microscopy ----------

const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
const lc1 = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : '');
const stripDot = (s) => String(s || '').trim().replace(/[.;]\s*$/, '');
const listJoin = (items) => {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a[0] || '';
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
};

const AMOUNT = {
  Moderate: 'Sections show a moderate amount of fragmented endometrium.',
  Abundant: 'Sections show abundant fragmented endometrium.',
  'Scanty (limited assessment)': 'Sections show scanty fragments of endometrium; assessment is limited.',
  'Scanty (inadequate for assessment)': 'Sections show only scanty, poorly preserved strips of endometrial epithelium, which are inadequate for assessment.',
  'No endometrium (mucus, blood and cervical tissue only)': 'Sections show mucus, blood and fragments of endocervical tissue. No endometrium is present.'
};

const PHASE = {
  Proliferative: 'The glands are tubular and lined by pseudostratified columnar epithelium with mitoses, set in a cellular stroma, in keeping with proliferative endometrium. The gland to stromal ratio is within normal limits.',
  'Weakly proliferative': 'The endometrium is weakly proliferative, composed of tubular glands with only occasional mitoses. The gland to stromal ratio is within normal limits.',
  'Disordered proliferative': 'The endometrial glands show disordered proliferation, composed of tubular glands with cystic dilatation, lined by columnar epithelium with occasional mitosis. The gland to stromal ratio is not significantly increased.',
  Secretory: 'The glands are tortuous with secretory vacuoles and luminal secretions, and the stroma is oedematous, in keeping with secretory endometrium.',
  // Dated secretory phases (user 2026-09-25): interval, early, mid- and late secretory.
  Interval: 'The glands are mildly coiled and lined by pseudostratified columnar epithelium with occasional mitoses and scattered subnuclear vacuoles, in keeping with interval endometrium. The gland to stromal ratio is within normal limits.',
  'Early secretory': 'The glands are coiled, and the lining epithelium shows uniform subnuclear vacuoles with rare mitoses, in keeping with early secretory endometrium.',
  'Mid-secretory': 'The glands are tortuous with luminal secretions, and the stroma is oedematous, in keeping with mid-secretory endometrium.',
  'Late secretory': 'The glands are tortuous with luminal secretions, and the stroma shows predecidual change around the spiral arterioles, in keeping with late secretory endometrium.',
  'Menstrual / disintegrating': 'The endometrium shows stromal breakdown with collapsed glands, fibrin and neutrophils, in keeping with menstrual / disintegrating endometrium.',
  'Inactive (atrophic)': 'The endometrium is inactive, composed of small tubular glands lined by cuboidal epithelium without mitoses.',
  'Progestogen effect': 'The glands are small and inactive and the stroma is compact and shows areas of decidualisation, consistent with progestogen effect.',
  'Gestational (decidua and hypersecretory glands)': 'Decidua and hypersecretory endometrium are present.',
  'Not assessable (replaced by lesion)': 'The background endometrium is not assessable.'
};

// Background sentence under a carcinoma: "is interval" does not read, so that one is phrased.
const PHASE_BG = { Interval: 'in the interval phase' };

const META = {
  'Tubal (ciliated) metaplasia': 'Focal tubal metaplasia is present.',
  'Squamous metaplasia / morules': 'Squamous morules are present.',
  'Mucinous metaplasia': 'Focal mucinous metaplasia is present.',
  'Eosinophilic and papillary syncytial change': 'Eosinophilic and papillary syncytial change is present.',
  'Stromal breakdown': 'Focal stromal breakdown is present.'
};

const POC = {
  'Chorionic villi present': 'Chorionic villi are present, confirming an intrauterine gestation.',
  'Decidua and hypersecretory endometrium without villi': 'No chorionic villi or trophoblast are identified in the sections examined.',
  'Implantation-site trophoblast without villi': 'Implantation-site intermediate trophoblast is present, confirming an intrauterine gestation, although no chorionic villi are identified.'
};

const MITOTIC_PHRASE = {
  'Low / infrequent': 'infrequent mitoses',
  'Moderate / scattered': 'scattered mitoses',
  'Brisk with atypical forms': 'brisk mitotic activity with atypical forms'
};
const mitoticPhrase = (v, fallback) => MITOTIC_PHRASE[v.mitoticActivity] || fallback;

const ARCH_WORD = {
  Glandular: 'glandular',
  Villoglandular: 'villoglandular',
  Cribriform: 'cribriform',
  Papillary: 'papillary',
  'Solid (non-squamous)': 'solid',
  Microcystic: 'microcystic'
};

const NUCLEAR_PHRASE = {
  'Mild (nuclear grade 1)': 'mildly atypical, oval to elongated nuclei with inconspicuous nucleoli',
  'Moderate (nuclear grade 2)': 'moderately atypical, enlarged vesicular nuclei with visible nucleoli',
  'Marked (nuclear grade 3)': 'markedly pleomorphic, hyperchromatic nuclei with prominent nucleoli (nuclear grade 3)'
};

const DIFF_PHRASE = {
  'Squamous differentiation': 'squamous differentiation with morules and keratinising nests',
  'Mucinous differentiation': 'mucinous differentiation with intracytoplasmic mucin',
  'Secretory change': 'secretory change with subnuclear and supranuclear vacuoles',
  'Ciliated cells': 'ciliated cells lining part of the neoplastic glands',
  'Corded and hyalinised (CHEC) pattern': 'a corded and hyalinised pattern with cords of epithelioid cells in a hyalinised stroma',
  'Spindle cell (sarcomatoid) areas': 'low-grade spindle cell (sarcomatoid) areas merging with the glandular component',
  'Sex cord-like elements': 'sex cord-like elements'
};

function endometrioidProse(v) {
  const grade = v.figoGrade || '1';
  const arch = arr(v.carcinomaArchitecture).map((a) => ARCH_WORD[a]).filter(Boolean);
  const out = [];
  if (arch.length) {
    if (grade === '3') {
      out.push(`The fragments are involved by a malignant epithelial neoplasm with a predominantly ${listJoin(arch)} architecture (more than 50% solid non-squamous growth).`);
    } else if (grade === '2') {
      out.push(`The fragments are involved by a malignant epithelial neoplasm with a predominantly ${listJoin(arch)} architecture of confluent glands admixed with solid non-squamous nests (6-50% of the tumour).`);
    } else {
      out.push(`The fragments are involved by a malignant epithelial neoplasm with a predominantly ${listJoin(arch)} architecture of confluent, back-to-back glands and minimal intervening stroma (solid non-squamous growth 5% or less).`);
    }
  } else if (grade === '3') {
    out.push('The fragments are involved by a malignant epithelial neoplasm composed predominantly of solid non-squamous sheets (more than 50% of the tumour) with focal residual confluent glandular structures.');
  } else if (grade === '2') {
    out.push('The fragments are involved by a malignant epithelial neoplasm composed of confluent, back-to-back and cribriform glands admixed with solid non-squamous nests (6-50% of the tumour).');
  } else {
    out.push('The fragments are involved by a malignant epithelial neoplasm composed of confluent, back-to-back and branching cribriform glands with minimal intervening stroma and no significant solid non-squamous growth (5% or less).');
  }

  const defaultNuc = grade === '3'
    ? 'moderate to marked nuclear pleomorphism, vesicular to hyperchromatic nuclei with prominent nucleoli'
    : grade === '2'
      ? 'moderately atypical, enlarged vesicular nuclei with visible nucleoli'
      : 'oval to elongated, mildly to moderately atypical nuclei, smooth luminal borders';
  const nuc = NUCLEAR_PHRASE[v.nuclearAtypia] || defaultNuc;
  const defaultMito = grade === '3' ? 'brisk mitotic activity' : grade === '2' ? 'frequent mitoses' : 'scattered mitoses';
  const mito = mitoticPhrase(v, defaultMito);

  if (grade === '3') {
    out.push(`The tumour cells display ${nuc} and ${mito}, consistent with endometrioid carcinoma, FIGO grade 3.`);
  } else if (grade === '2') {
    out.push(`The tumour cells are stratified columnar to polygonal, displaying ${nuc} and ${mito}, consistent with endometrioid carcinoma, FIGO grade 2.`);
  } else {
    out.push(`The neoplastic glands are lined by stratified columnar cells displaying ${nuc} and ${mito}, consistent with endometrioid carcinoma, FIGO grade 1.`);
  }

  const diff = arr(v.endometrioidDiff).map((d) => DIFF_PHRASE[d]).filter(Boolean);
  if (diff.length) out.push(`There is ${listJoin(diff)}.`);
  return out.join(' ');
}

function serousProse(v) {
  const feats = arr(v.serousFeatures);
  const archMap = {
    'Complex papillary': 'complex papillary',
    'Glandular / slit-like': 'glandular with slit-like spaces',
    'Solid sheets': 'solid'
  };
  const archBits = feats.map((f) => archMap[f]).filter(Boolean);
  const mito = mitoticPhrase(v, 'brisk mitotic activity with atypical forms');
  const out = [
    archBits.length
      ? `The fragments are involved by a high-grade carcinoma showing predominantly ${listJoin(archBits)} architecture with epithelial budding and cellular tufting.`
      : 'The fragments are involved by a high-grade carcinoma showing complex papillary and glandular architecture with slit-like spaces, epithelial budding and cellular tufting.',
    `The tumour cells display marked nuclear pleomorphism, hyperchromasia, prominent macronucleoli, hobnailing and ${mito}, consistent with serous carcinoma.`
  ];
  if (feats.includes('Marked cellular budding / exfoliation')) out.push('Prominent cellular budding and exfoliation are seen.');
  if (feats.includes('Psammoma bodies')) out.push('Psammoma bodies are present.');
  if (feats.includes('Associated SEIC')) out.push('Adjacent surface and glandular epithelium shows serous endometrial intraepithelial carcinoma (SEIC).');
  return out.join(' ');
}

function seicProse(v) {
  const mito = mitoticPhrase(v, 'frequent mitoses');
  const out = [
    `The surface epithelium and superficial endometrial glands are abruptly replaced by markedly pleomorphic cells with enlarged hyperchromatic nuclei, prominent macronucleoli, hobnailing, epithelial tufting and ${mito}, without definite stromal invasion in the fragments examined. The features are consistent with serous endometrial intraepithelial carcinoma (SEIC).`
  ];
  if (v.seicSetting === 'Arising in an endometrial polyp') out.push('The lesion arises within fragments of an endometrial polyp.');
  else if (v.seicSetting === 'Arising in atrophic endometrium') out.push('The lesion arises in a background of inactive, atrophic endometrium.');
  return out.join(' ');
}

function clearCellProse(v) {
  const feats = arr(v.clearCellFeatures);
  const archMap = {
    Tubulocystic: 'tubulocystic',
    'Papillary with hyalinised cores': 'papillary',
    Solid: 'solid'
  };
  const archBits = feats.map((f) => archMap[f]).filter(Boolean);
  const hasHyalinisedCores = feats.includes('Papillary with hyalinised cores');
  const mito = mitoticPhrase(v, 'modest mitotic activity');
  const hobnail = feats.includes('Hobnail cells') ? 'prominent hobnail nuclei' : 'hobnail nuclei';
  const out = [
    archBits.length
      ? `The fragments are involved by a high-grade carcinoma showing ${archBits.length > 1 ? 'an admixture of ' : ''}${listJoin(archBits)} growth ${archBits.length > 1 ? 'patterns' : 'pattern'}${hasHyalinisedCores ? ', with hyalinised papillary cores' : ''}.`
      : 'The fragments are involved by a high-grade carcinoma showing an admixture of tubulocystic, papillary and solid growth patterns, with hyalinised papillary cores.',
    `The tumour cells have abundant clear to eosinophilic cytoplasm, distinct cell borders, ${hobnail} with moderate to marked nuclear atypia, prominent nucleoli and ${mito}, consistent with clear cell carcinoma.`
  ];
  if (feats.includes('Eosinophilic hyaline globules')) out.push('Intracytoplasmic eosinophilic hyaline globules are present.');
  if (feats.includes('Targetoid mucin')) out.push('Focal targetoid intracytoplasmic mucin is noted.');
  return out.join(' ');
}

const CS_HETERO = {
  rhabdomyosarcoma: 'rhabdomyoblastic differentiation (rhabdomyosarcoma)',
  chondrosarcoma: 'malignant cartilage (chondrosarcoma)',
  osteosarcoma: 'malignant osteoid (osteosarcoma)',
  liposarcoma: 'lipoblastic differentiation (liposarcoma)'
};

function carcinosarcomaProse(v) {
  const carc = arr(v.csCarcinomatous).map(lc1);
  const carcText = carc.length ? `a high-grade carcinomatous component with ${listJoin(carc)} features` : 'a high-grade carcinomatous component';
  const sarc = v.csSarcomatous || 'Homologous (high-grade spindle cell / pleomorphic sarcoma)';
  let sarcText;
  if (/^Homologous/.test(sarc)) {
    sarcText = 'a homologous high-grade sarcomatous component of pleomorphic spindle cells';
  } else if (/other or mixed/.test(sarc)) {
    const detail = stripDot(v.csSarcomatousDetail);
    sarcText = `a heterologous sarcomatous component${detail ? ` with ${lc1(detail)}` : ''}`;
  } else {
    const heteroKey = sarc.replace(/^Heterologous, /, '');
    sarcText = `a heterologous sarcomatous component showing ${CS_HETERO[heteroKey] || heteroKey}`;
  }
  const mito = mitoticPhrase(v, 'brisk mitotic activity with atypical forms');
  return `The fragments are involved by a biphasic high-grade malignant neoplasm composed of ${carcText} intimately admixed with ${sarcText}; there is an abrupt transition between the two components and ${mito}, consistent with carcinosarcoma.`;
}

function undifferentiatedProse(v) {
  const isDediff = /^Dedifferentiated/.test(v.udSubtype || '');
  const lgGrade = /grade 2/i.test(v.udSubtype || '') ? 'FIGO grade 2' : 'FIGO grade 1';
  const mito = mitoticPhrase(v, 'brisk mitotic activity with atypical forms');
  const explicitNecrosis = v.tumourNecrosis && v.tumourNecrosis !== 'Not stated';
  const activityBits = [mito, 'frequent apoptotic bodies'];
  if (!explicitNecrosis) activityBits.push('areas of geographic necrosis');
  const activityClause = listJoin(activityBits);
  if (isDediff) {
    return `The fragments are involved by a biphasic malignant neoplasm in which a well-demarcated ${lgGrade} endometrioid carcinoma component is sharply juxtaposed with sheets of monotonous, discohesive small to intermediate-sized round to ovoid undifferentiated cells with vesicular nuclei, prominent nucleoli, scant cytoplasm and focal rhabdoid morphology. The undifferentiated component lacks glandular differentiation and shows ${activityClause}, consistent with dedifferentiated carcinoma.`;
  }
  return `The fragments are involved by sheets of monotonous, discohesive small to intermediate-sized round to ovoid cells with vesicular nuclei, prominent nucleoli, scant cytoplasm and focal rhabdoid morphology, lacking glandular, squamous or neuroendocrine differentiation. The tumour shows ${activityClause}, and no low-grade endometrioid component is identified, consistent with undifferentiated carcinoma.`;
}

function mesonephricProse(v) {
  const mito = mitoticPhrase(v, 'scattered mitoses');
  return `The fragments are involved by a malignant epithelial neoplasm showing an admixture of tubular, glandular, papillary and ductal growth patterns, with dense eosinophilic intraluminal secretions. The tumour cells are cuboidal to columnar with vesicular chromatin, nuclear grooves, overlapping nuclei resembling those of papillary thyroid carcinoma and ${mito}, without squamous or mucinous differentiation, consistent with mesonephric-like adenocarcinoma.`;
}

const CARC = {
  'Endometrioid carcinoma': endometrioidProse,
  'Serous carcinoma': serousProse,
  'Serous endometrial intraepithelial carcinoma (SEIC)': seicProse,
  'Clear cell carcinoma': clearCellProse,
  Carcinosarcoma: carcinosarcomaProse,
  'Undifferentiated / dedifferentiated carcinoma': undifferentiatedProse,
  'Mesonephric-like adenocarcinoma': mesonephricProse,
  'Mixed carcinoma (specify in notes)': () => 'The fragments are involved by a mixed endometrial carcinoma showing two distinct malignant epithelial components (see additional notes for histotypes and approximate proportions).',
  'Other malignancy (specify in notes)': () => 'The fragments are involved by a malignant neoplasm (see additional notes).'
};

const NECROSIS = {
  Absent: 'No tumour necrosis is identified.',
  Focal: 'Focal tumour necrosis is present.',
  'Extensive / geographic': 'Extensive geographic tumour necrosis is present.'
};

const MI = {
  'Not identified in the fragments': 'No myometrial invasion is identified in the fragments examined.',
  'Present in fragments of myometrium': 'Tumour infiltrates the fragments of myometrium present.'
};

const LVI = {
  'Not identified': 'Lymphovascular invasion is not identified in the fragments examined.',
  Present: 'Lymphovascular invasion is present.',
  Suspicious: 'Focal lymphovascular invasion is suspected.'
};

function ihcSentence(v) {
  const bits = [];
  if (v.p53 && v.p53 !== NP) bits.push(v.p53 === 'Wild type' ? 'p53 shows a wild type pattern' : `p53 shows an aberrant ${v.p53.replace(/^Aberrant \((.*)\)$/, '$1')} pattern`);
  if (v.mmr && v.mmr !== NP) bits.push(v.mmr === 'Retained (MMR proficient)' ? 'mismatch repair proteins (MLH1, PMS2, MSH2 and MSH6) are retained' : `there is ${v.mmr.toLowerCase()} with retention of the remaining mismatch repair proteins`);
  const hr = [];
  if (v.er && v.er !== NP) hr.push(`${v.er === 'Positive' ? 'positive' : v.er === 'Patchy positive' ? 'patchy positive' : 'negative'} for ER`);
  if (v.pr && v.pr !== NP) hr.push(`${v.pr === 'Positive' ? 'positive' : v.pr === 'Patchy positive' ? 'patchy positive' : 'negative'} for PR`);
  if (hr.length) bits.push(`the tumour cells are ${hr.length === 2 && hr[0].split(' for ')[0] === hr[1].split(' for ')[0] ? `${hr[0].split(' for ')[0]} for ER and PR` : hr.join(' and ')}`);
  if ((v.ihcOther || '').trim()) bits.push(v.ihcOther.trim().replace(/[.;]\s*$/, ''));
  if (!bits.length) return '';
  return `On immunohistochemistry, ${bits.join(', ')}.`;
}

export function microscopy(part) {
  const v = part.values;
  if (isPog(v)) return pogMicroscopy(part);
  const singleDefault = v.pieceCount === 'Single piece' && (v.amount || 'Moderate') === 'Moderate';
  const singlePolyp = singleDefault && v.polyp === 'Present' && !hasCarcinoma(v);
  const opening = singlePolyp
    ? 'Sections show a polypoid piece of endometrium.'
    : singleDefault
      ? 'Sections show a piece of endometrium.'
      : (AMOUNT[v.amount] || AMOUNT.Moderate);
  const s = [opening];
  // One paragraph per part, opened by its letter as on the other biopsy forms (83 of 89 released
  // multi-part endometrial and cervical cases letter each part); the single-part rule drops "(A) ".
  const para = () => `(${part.label}) ${s.join(' ')}`;
  if (noEndometrium(v)) {
    if (v.endocervix === 'Fragments of endocervical polyp also present') s.push('Fragments of an endocervical polyp are present.');
    return para();
  }
  if (v.amount === 'Scanty (inadequate for assessment)') {
    if (v.endocervix === 'Unremarkable endocervical tissue also present') s.push('Fragments of unremarkable endocervical tissue are also present.');
    return para();
  }

  if (hasCarcinoma(v)) {
    const isSeic = v.carcinoma === 'Serous endometrial intraepithelial carcinoma (SEIC)';
    const carcFn = CARC[v.carcinoma] || CARC['Other malignancy (specify in notes)'];
    s.push(carcFn(v));
    if (!isSeic && NECROSIS[v.tumourNecrosis]) s.push(NECROSIS[v.tumourNecrosis]);
    if (MI[v.mi]) s.push(MI[v.mi]);
    if (!isSeic && LVI[v.lviBiopsy]) s.push(LVI[v.lviBiopsy]);
    const ihc = ihcSentence(v);
    if (ihc) s.push(ihc);
    const seicCoversAtrophic = isSeic && v.seicSetting === 'Arising in atrophic endometrium' && v.phase === 'Inactive (atrophic)';
    const seicCoversPolyp = isSeic && v.seicSetting === 'Arising in an endometrial polyp';
    if (!seicCoversAtrophic && v.phase && v.phase !== 'Not assessable (replaced by lesion)' && PHASE[v.phase]) s.push(`The background endometrium is ${PHASE_BG[v.phase] || v.phase.toLowerCase().replace(/ \(.*\)$/, '')}.`);
    if (!seicCoversPolyp && hasPolyp(v)) s.push('Fragments of endometrial polyp are also present.');
  } else {
    if (PHASE[v.phase]) s.push(PHASE[v.phase]);
    if (isGestational(v) && POC[v.poc]) s.push(POC[v.poc]);
    if (hasPolyp(v)) s.push(v.polyp === 'Present'
      ? (singlePolyp ? 'It shows fibrotic stroma and thick-walled vessels, in keeping with an endometrial polyp.' : 'Fragments of endometrial polyp with fibrotic stroma and thick-walled vessels are present.')
      : 'Several clusters of thick-walled vessels are present in several pieces of endometrium, compatible with an endometrial polyp.');
    if (META[v.metaplasia]) s.push(META[v.metaplasia]);
    if (hasHyperplasia(v)) {
      const ext = v.hyperplasiaExtent === 'Diffuse' ? 'Diffusely, there is' : 'Focally, there is';
      s.push(isAtypical(v)
        ? `${ext} crowding of irregularly shaped glands lined by atypical epithelium with enlarged, rounded nuclei, prominent nucleoli and frequent mitoses, consistent with atypical hyperplasia / endometrioid intraepithelial neoplasia.`
        : `${ext} crowding of irregular and branched glands with an increased gland to stromal ratio. These glands display pale or eosinophilic cytoplasm and round to oval nuclei without significant nuclear atypia, consistent with endometrial hyperplasia without atypia.`);
    }
    if (hasEndometritis(v)) {
      if (v.endometritis === 'Acute endometritis') s.push('The stroma contains neutrophils with microabscesses, in keeping with acute endometritis.');
      else s.push(`The stroma contains plasma cells${v.cd138 === 'Confirms plasma cells' ? ', confirmed on CD138 immunostaining' : ''}, in keeping with chronic endometritis.`);
    }
  }
  if (v.endocervix === 'Unremarkable endocervical tissue also present') s.push('Fragments of unremarkable endocervical tissue are also present.');
  if (v.endocervix === 'Fragments of endocervical polyp also present') s.push('Fragments of an endocervical polyp are also present.');
  if ((v.additionalNotes || '').trim()) s.push(v.additionalNotes.trim());

  // Closing line.
  if (hasCarcinoma(v)) {
    // none — the tumour sentence carries the diagnosis
  } else if (isAtypical(v)) {
    s.push('There is no evidence of invasive carcinoma in the fragments examined.');
  } else if (hasHyperplasia(v)) {
    s.push('There is no evidence of atypical hyperplasia or malignancy.');
  } else {
    const parts = [];
    if (!hasEndometritis(v)) parts.push('chronic endometritis');
    parts.push('hyperplasia', 'malignancy');
    s.push(`There is no evidence of ${parts.length === 3 ? `${parts[0]}, ${parts[1]} or ${parts[2]}` : `${parts[0]} or ${parts[1]}`}.`);
  }
  return para();
}

// ---------- diagnosis ----------

const DX_CARC = {
  'Endometrioid carcinoma': (v) => `ENDOMETRIOID CARCINOMA, FIGO grade ${v.figoGrade || '1'}`,
  'Serous carcinoma': () => 'SEROUS CARCINOMA',
  'Serous endometrial intraepithelial carcinoma (SEIC)': () => 'SEROUS ENDOMETRIAL INTRAEPITHELIAL CARCINOMA (SEIC); no frankly invasive component identified',
  'Clear cell carcinoma': () => 'CLEAR CELL CARCINOMA',
  Carcinosarcoma: () => 'CARCINOSARCOMA',
  'Undifferentiated / dedifferentiated carcinoma': (v) => (/^Dedifferentiated/.test(v.udSubtype || '') ? 'DEDIFFERENTIATED CARCINOMA' : 'UNDIFFERENTIATED CARCINOMA'),
  'Mesonephric-like adenocarcinoma': () => 'MESONEPHRIC-LIKE ADENOCARCINOMA',
  'Mixed carcinoma (specify in notes)': () => 'MIXED CARCINOMA, see microscopic description',
  'Other malignancy (specify in notes)': () => 'MALIGNANT NEOPLASM, see microscopic description'
};

const PHASE_DX = {
  Proliferative: 'PROLIFERATIVE ENDOMETRIUM',
  'Weakly proliferative': 'WEAKLY PROLIFERATIVE ENDOMETRIUM',
  'Disordered proliferative': 'DISORDERED PROLIFERATIVE ENDOMETRIUM',
  Secretory: 'SECRETORY ENDOMETRIUM',
  // House wording from the released diagnoses: INTERVAL ENDOMETRIUM (never "interval phase"),
  // and MID-SECRETORY hyphenated, as in most of the released lines that name it.
  Interval: 'INTERVAL ENDOMETRIUM',
  'Early secretory': 'EARLY SECRETORY ENDOMETRIUM',
  'Mid-secretory': 'MID-SECRETORY ENDOMETRIUM',
  'Late secretory': 'LATE SECRETORY ENDOMETRIUM',
  'Menstrual / disintegrating': 'MENSTRUAL / DISINTEGRATING ENDOMETRIUM',
  'Inactive (atrophic)': 'INACTIVE (ATROPHIC) ENDOMETRIUM',
  'Progestogen effect': 'ENDOMETRIUM WITH PROGESTOGEN EFFECT',
  'Gestational (decidua and hypersecretory glands)': 'DECIDUA AND HYPERSECRETORY ENDOMETRIUM',
  'Not assessable (replaced by lesion)': ''
};

export function diagnosisText(part) {
  const v = part.values;
  if (isPog(v)) return pogDiagnosis(v);
  if (noEndometrium(v)) return 'NO ENDOMETRIUM PRESENT; MUCUS, BLOOD AND ENDOCERVICAL TISSUE ONLY (INADEQUATE FOR ASSESSMENT)';
  if (v.amount === 'Scanty (inadequate for assessment)') return 'SCANTY ENDOMETRIUM, INADEQUATE FOR ASSESSMENT';
  if (hasCarcinoma(v)) {
    const dxFn = DX_CARC[v.carcinoma] || DX_CARC['Other malignancy (specify in notes)'];
    let d = dxFn(v);
    if (v.mi === 'Present in fragments of myometrium') d += '; myometrial invasion present in the fragments';
    if (v.carcinoma !== 'Serous endometrial intraepithelial carcinoma (SEIC)' && v.lviBiopsy === 'Present') d += '; lymphovascular invasion present';
    return d;
  }
  const items = [];
  if (hasHyperplasia(v)) items.push(isAtypical(v) ? 'ATYPICAL HYPERPLASIA / ENDOMETRIOID INTRAEPITHELIAL NEOPLASIA' : 'ENDOMETRIAL HYPERPLASIA WITHOUT ATYPIA');
  if (hasPolyp(v)) items.push(v.polyp === 'Present' ? 'ENDOMETRIAL POLYP' : 'FRAGMENTS SUGGESTIVE OF ENDOMETRIAL POLYP');
  if (hasEndometritis(v)) items.push(v.endometritis === 'Acute endometritis' ? 'ACUTE ENDOMETRITIS' : 'CHRONIC ENDOMETRITIS');
  if (isGestational(v)) {
    // House wording (2026-09-24): "gestation", never "conception", with "confirmed" in lower case.
    if (v.poc === 'Chorionic villi present') items.push('PRODUCTS OF GESTATION confirmed');
    else if (v.poc === 'Implantation-site trophoblast without villi') items.push('IMPLANTATION-SITE TROPHOBLAST WITHOUT CHORIONIC VILLI');
    else if (v.poc === 'Decidua and hypersecretory endometrium without villi') items.push('DECIDUA AND HYPERSECRETORY ENDOMETRIUM; NO CHORIONIC VILLI IDENTIFIED');
    else items.push(PHASE_DX[v.phase]);
  }
  if (!items.length) {
    const p = PHASE_DX[v.phase] || 'BENIGN ENDOMETRIUM';
    return v.amount === 'Scanty (limited assessment)' ? `${p} (scanty sample)` : p;
  }
  let d = items.join('; ');
  const background = PHASE_DX[v.phase];
  if (background && !isGestational(v) && !hasHyperplasia(v)) d += `; background ${background.toLowerCase()}`;
  if (isAtypical(v)) d += '; no evidence of invasive carcinoma in the fragments examined';
  else if (isGestational(v)) d += '; no evidence of gestational trophoblastic disease';
  return d;
}

export function diagnosis(part, ctx) {
  const v = part.values;
  const lines = [`(${part.label}) ${organPhrase(part)} - ${diagnosisText(part)}`];
  if (!isPog(v) && hasCarcinoma(v) && ctx?.options?.mmrLine !== false) {
    if (v.mmr && v.mmr !== NP) {
      lines.push(v.mmr === 'Retained (MMR proficient)'
        ? '- Mismatch repair proteins: no loss of nuclear expression of MLH1, PMS2, MSH2 or MSH6 (MMR proficient); low probability of microsatellite instability-high (MSI-H).'
        : `- Mismatch repair proteins: ${v.mmr.toLowerCase()} (MMR deficient).`);
    }
    if (v.p53 && v.p53 !== NP) lines.push(`- p53 status: ${v.p53 === 'Wild type' ? 'Normal (wild type)' : `Abnormal (${v.p53.replace(/^Aberrant \((.*)\)$/, '$1')})`}.`);
  }
  return lines.join('\n');
}

export default { specimenName, microscopy, diagnosis, validate };
