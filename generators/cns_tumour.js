// WHO CNS5 Neuroepithelial Tumours (gliomas, glioneuronal, ependymal, choroid plexus,
// embryonal/medulloblastoma, pineal) synoptic generator — Findings-First rebuild (2026-12).
//
// Powered by the single-source-of-truth derivation engine in `src/cnsalgo.js` so that:
//   - Printed Layers 1–4, the Slide-over Algorithm Drawer (Funnel + Matrix), and Checks never drift.
//   - Both surgical resections (craniotomy / debulking / laminectomy) and stereotactic/open biopsies
//     are supported seamlessly (including optional intraoperative smear prose).
//   - Preliminary (Day 2 rapid IHC done, FISH/PCR/NGS pending) and Definitive integrated sign-out
//     modes are first-class.
//   - Tumour histology prose covers H&E + mitoses + QMH immunohistochemistry + Ki-67 + treatment
//     effect cleanly without repeating every Layer 4 FISH/PCR/methylation bullet a second time.
//   - Saved `case_json` payloads from older versions remain 100% backward-compatible.

import { stripDot, letteredBlockKey, checks } from './_house.js';
import { renderSynoptic, renderDiagnosis } from '../src/synoptic.js';
import {
  NP, CBD, HANDOFF_FAMILIES, FAMILY_ENTITY_FIELD,
  getCompartment, readIhcProfile, hasMvp, hasNecrosis, isP53MutantPattern,
  deriveCnsTumour,
} from '../src/cnsalgo.js';
import { upperEntity, meningiomaName, meningiomaChecks, siteChecks, pathwayChecks, molecularClause as legacyMolecularClause } from './cns_layers.js';
import {
  uc1, lc1, num, arr, list, word,
  ASTRO, OLIGO, GBM, DMG, PILOCYTIC, EPENDYMOMA, PITNET, MENINGIOMA,
  BASE_MORPHOLOGY, FEATURE_PHRASE,
} from './cns_morphology.js';

export const FAMILY_FIELD = FAMILY_ENTITY_FIELD;
export { upperEntity, legacyMolecularClause as molecularClause };

// ---------- derived Layer 1–3 readers (backward-compatible exports) ----------

export function entity(v = {}) {
  const d = deriveCnsTumour(v);
  return d.effectiveEntity || 'Tumour type not specified';
}

export function proposedGrade(v = {}) {
  return deriveCnsTumour(v).proposedGrade;
}

export function grade(v = {}) {
  return deriveCnsTumour(v).effectiveGradeNum;
}

export function gradeText(v = {}) {
  return deriveCnsTumour(v).effectiveGradeText;
}

export function gradeValue(v = {}) {
  return deriveCnsTumour(v).effectiveGradeValue;
}

export function gradeClause(v = {}) {
  return deriveCnsTumour(v).effectiveGradeClause;
}

export function histClassText(v = {}) {
  return deriveCnsTumour(v).histClass;
}

export function integratedDiagnosis(v = {}, explicitEnt = null) {
  const d = deriveCnsTumour(v);
  const rawEnt = explicitEnt || d.effectiveEntity || 'Tumour type not specified';
  let s = rawEnt === 'Meningioma' ? meningiomaName(v) : rawEnt;
  const gNum = d.effectiveGradeNum;
  if (gNum) s += `, CNS WHO grade ${gNum}`;

  const q = String(v.dxQualifier || '').trim();
  if (/^NOS/.test(q)) s += ', NOS';
  else if (/^NEC/.test(q)) s += ', NEC';
  else if (q === CBD) {
    const det = stripDot(v.dxQualifierDetail);
    s += `; cannot be determined${det ? ` (${lc1(det)})` : ''}`;
  } else if (/^Pending/.test(q)) {
    const det = stripDot(v.dxQualifierDetail);
    s += `; pending further studies${det ? ` (${lc1(det)})` : ''}`;
  } else if (d.prelim && v.molStatus !== 'Reported') {
    s += '; pending further studies (molecular studies pending)';
  }
  return s;
}

// ---------- specimen & macroscopic ----------

const isBiopsyProcedure = (v = {}) => /^(stereotactic|open)\s+biopsy$/i.test(String(v.procedure || '').trim());
const siteWord = (v = {}) => (v.site === 'Other' ? (stripDot(v.siteOther) || 'Brain') : (v.site || ''));
const procedureText = (v = {}) => (v.procedure === 'other' ? (stripDot(v.procedureOther) || 'excision') : (v.procedure || 'craniotomy and excision'));

const ORGAN = [
  [/^Spinal cord|^Cauda equina/i, 'SPINAL CORD'],
  [/^Sellar|^Suprasellar/i, 'PITUITARY'],
  [/^Sphenoidal ridge/i, 'DURA'],
];

export function organPhrase(part) {
  const v = part.values || {};
  const site = siteWord(v);
  const organ = (ORGAN.find(([re]) => re.test(site)) || [null, 'BRAIN'])[1];
  const side = String(v.side || '').trim();
  const place = organ === 'SPINAL CORD' || organ === 'PITUITARY'
    ? lc1(site)
    : [side, lc1(site)].filter(Boolean).join(' ');
  return [organ, place, procedureText(v)].filter(Boolean).join(', ');
}

export function specimenName(part) {
  const v = part.values || {};
  const typed = stripDot(v.specimenName);
  if (typed) return typed;
  const side = String(v.side || '').trim();
  const site = lc1(siteWord(v));
  const noun = isBiopsyProcedure(v) ? 'lesion' : 'tumour';
  if (!site) return [`Brain ${noun}`, side, procedureText(v)].filter(Boolean).join(', ');
  return `Brain, ${side ? `${side} ` : ''}${site} ${noun}, ${procedureText(v)}`;
}

export function specimens(parts) {
  return parts.map((p) => `(${p.label}) ${specimenName(p)}`).join('\n');
}

const INTEGRITY_PHRASE = {
  'Single intact mass': 'is an intact tumour mass',
  'Fragmented, received in pieces': 'are fragments of soft tumour tissue',
  'Multiple separately labelled fragments': 'are multiple separately labelled fragments of tumour tissue',
  'Stereotactic / core biopsy fragments': 'are stereotactic / core biopsy fragments of soft tissue',
};

export function macro(part, ctx) {
  if (ctx?.options && ctx.options.macro === false) return '';
  const v = part.values || {};
  const bx = isBiopsyProcedure(v);
  const piece = bx && (!v.integrity || v.integrity === 'Fragmented, received in pieces')
    ? INTEGRITY_PHRASE['Stereotactic / core biopsy fragments']
    : (INTEGRITY_PHRASE[v.integrity] || INTEGRITY_PHRASE['Fragmented, received in pieces']);
  let s = `(${part.label}) Received in formalin ${piece}${siteWord(v) ? ` from the ${lc1(siteWord(v))}` : ''}`;
  const dims = stripDot(v.specimenDims);
  if (dims) s += `, measuring ${dims} mm in aggregate`;
  s += '.';
  const gd = stripDot(v.grossDetails);
  if (gd) s += ` ${uc1(gd)}.`;
  s += bx ? ' All tissue is embedded; see block key.' : ' Representative sections are taken; see block key.';
  return s;
}

const lettered = (part, ctx) => new Set((ctx?.case?.parts || []).map((p) => p.label)).size > 1;
export const blockKey = (part, ctx) => letteredBlockKey(part, ctx, { lettered, strip: stripDot });

// ---------- enriched WHO CNS5 morphology & first-class QMH IHC prose ----------

const PATTERN_MORPHOLOGY = {
  'Diffuse fibrillary astrocytic': BASE_MORPHOLOGY[ASTRO],
  'Gemistocytic astrocytic': 'a diffusely infiltrating astrocytic neoplasm rich in plump gemistocytic astrocytes with abundant glassy eosinophilic cytoplasm and eccentric hyperchromatic nuclei',
  'Oligodendroglial (uniform round nuclei, haloes & branching capillaries)': BASE_MORPHOLOGY[OLIGO],
  'High-grade pleomorphic astrocytic / glioblastoma-like': BASE_MORPHOLOGY[GBM],
  'Giant cell glioblastoma-like': 'a high-grade astrocytic neoplasm containing numerous bizarre multinucleated giant tumour cells set in a cellular fibrillary background',
  'Gliosarcoma (biphasic glial and sarcomatous)': 'a biphasic high-grade neoplasm composed of alternating glial astrocytic areas and fascicular spindle-cell sarcomatous bundles',
  'Biphasic piloid (compact Rosenthal fibres & microcystic EGBs)': BASE_MORPHOLOGY[PILOCYTIC],
  Pilomyxoid: 'a monomorphous piloid glial neoplasm set in a prominent myxoid matrix with angiocentric cell arrangement',
  'Pleomorphic xanthoastrocytic (pleomorphic, lipidised & EGBs)': 'a circumscribed astrocytic neoplasm showing marked cellular pleomorphism, multinucleated and lipidised xanthomatous astrocytes, and eosinophilic granular bodies',
  'Glioneuronal (dysplastic ganglion cells / mucin-rich nodules / neurocytic)': 'a glioneuronal neoplasm composed of a neoplastic glial component admixed with dysplastic neuronal / neurocytic elements',
  'Ependymal (perivascular pseudorosettes & ependymal rosettes)': BASE_MORPHOLOGY[EPENDYMOMA],
  'Myxopapillary ependymal': 'a papillary glial neoplasm in which cuboidal-to-columnar tumour cells surround hyalinised fibrovascular cores with abundant alcianophilic myxoid matrix',
  'Subependymal (nuclear clusters in dense fibrillary matrix)': 'a hypocellular glial neoplasm showing small clusters of isomorphic bland nuclei embedded in a dense microcystic fibrillary matrix',
  'Choroid plexus papillary': 'a papillary epithelial neoplasm composed of delicate fibrovascular fronds lined by cuboidal-to-columnar choroid plexus epithelium',
  'Embryonal — classic sheets / Homer Wright rosettes': 'a densely cellular embryonal neoplasm composed of sheets of small-to-medium cells with hyperchromatic nuclei, scant cytoplasm, and neuroblastic Homer Wright rosettes',
  'Embryonal — desmoplastic / nodular': 'an embryonal medulloblastoma characterised by pale reticulin-free neurocytic islands surrounded by densely cellular, mitotically active internodular zones',
  'Embryonal — extensive nodularity': 'an embryonal medulloblastoma composed predominantly of expanded lobular reticulin-free neurocytic zones with streaming uniform neurocytic cells',
  'Embryonal — large cell / anaplastic': 'a high-grade embryonal medulloblastoma showing sheets of enlarged pleomorphic cells with vesicular nuclei, prominent nucleoli, cell wrapping, and geographic apoptosis',
  'Embryonal — rhabdoid': 'a high-grade CNS embryonal neoplasm containing sheets of rhabdoid cells with eccentric vesicular nuclei, prominent nucleoli, and paranuclear eosinophilic cytoplasmic inclusions',
  'Embryonal — multilayered rosettes': 'a high-grade CNS embryonal neoplasm featuring pseudostratified neuroepithelial multilayered rosettes with central lumina set in a neuropil-like matrix',
  'Pineal parenchymal / papillary': 'a cellular pineal region neoplasm arranged in lobules and sheets around a delicate capillary network',
};

const ENTITY_MORPHOLOGY = {
  ...BASE_MORPHOLOGY,
  'Diffuse hemispheric glioma, H3 G34-mutant': 'a cellular, diffusely infiltrating hemispheric high-grade glioma with brisk mitotic activity and astrocytic-to-embryonal cytomorphology',
  'Diffuse paediatric-type high-grade glioma, H3-wildtype and IDH-wildtype': 'a diffusely infiltrating, mitotically active high-grade glial neoplasm',
  'Infant-type hemispheric glioma': 'a cellular hemispheric astrocytic neoplasm arranged in sheets and fascicles',
  'Diffuse astrocytoma, MYB- or MYBL1-altered': 'a monomorphic, low-cellularity diffusely infiltrating glial neoplasm composed of bland isomorphic glial cells in a fine fibrillary matrix',
  'Angiocentric glioma': 'a monomorphic bipolar glial neoplasm showing striking perivascular sleeves and subpial palisading',
  'Polymorphous low-grade neuroepithelial tumour of the young': 'a low-grade neuroepithelial neoplasm with oligodendroglioma-like cellular components and coarse calcifications',
  'Diffuse low-grade glioma, MAPK pathway-altered': 'a diffusely infiltrating low-grade glial neoplasm with mild nuclear atypia and low proliferative activity',
  'High-grade astrocytoma with piloid features': 'an astrocytic neoplasm with piloid cytology alongside increased mitotic activity and high-grade architectural features',
  'Pleomorphic xanthoastrocytoma': PATTERN_MORPHOLOGY['Pleomorphic xanthoastrocytic (pleomorphic, lipidised & EGBs)'],
  'Subependymal giant cell astrocytoma': 'a circumscribed astrocytic neoplasm composed of large plump ganglion-like astrocytes with abundant eosinophilic cytoplasm arranged in sweeping fascicles',
  'Chordoid glioma': 'a circumscribed glial neoplasm composed of cords and clusters of epithelioid GFAP-positive cells within a mucin-rich stroma',
  'Astroblastoma, MN1-altered': 'a circumscribed glial neoplasm characterised by astroblastic perivascular pseudorosettes with broad stout processes radiating to hyalinised vessels',
  Ganglioglioma: 'a well-differentiated biphasic glioneuronal neoplasm composed of dysplastic binucleated ganglion cells admixed with a neoplastic piloid/fibrillary glial component',
  'Dysembryoplastic neuroepithelial tumour': 'a multinodular intracortical glioneuronal neoplasm showing columns of oligodendrocyte-like cells and floating neurons within mucin-rich microcystic pools',
  'Central neurocytoma': 'a monotonous neurocytic neoplasm composed of uniform round cells with finely stippled chromatin and fibrillary neuropil islands',
  'Extraventricular neurocytoma': 'a monotonous neurocytic neoplasm composed of uniform round cells with finely stippled chromatin and fibrillary neuropil rosettes',
  'Myxopapillary ependymoma': PATTERN_MORPHOLOGY['Myxopapillary ependymal'],
  Subependymoma: PATTERN_MORPHOLOGY['Subependymal (nuclear clusters in dense fibrillary matrix)'],
  'Choroid plexus papilloma': PATTERN_MORPHOLOGY['Choroid plexus papillary'],
  'Atypical choroid plexus papilloma': 'a papillary choroid plexus neoplasm showing focal architectural complexity and increased mitotic activity',
  'Choroid plexus carcinoma': 'a high-grade choroid plexus epithelial neoplasm showing solid sheeting, nuclear pleomorphism, brisk mitotic activity, and necrosis',
  'Medulloblastoma, WNT-activated': PATTERN_MORPHOLOGY['Embryonal — classic sheets / Homer Wright rosettes'],
  'Medulloblastoma, SHH-activated and TP53-wildtype': PATTERN_MORPHOLOGY['Embryonal — desmoplastic / nodular'],
  'Medulloblastoma, SHH-activated and TP53-mutant': PATTERN_MORPHOLOGY['Embryonal — large cell / anaplastic'],
  'Medulloblastoma, non-WNT/non-SHH': PATTERN_MORPHOLOGY['Embryonal — classic sheets / Homer Wright rosettes'],
  'Medulloblastoma, classic': PATTERN_MORPHOLOGY['Embryonal — classic sheets / Homer Wright rosettes'],
  'Medulloblastoma, desmoplastic/nodular': PATTERN_MORPHOLOGY['Embryonal — desmoplastic / nodular'],
  'Medulloblastoma with extensive nodularity': PATTERN_MORPHOLOGY['Embryonal — extensive nodularity'],
  'Medulloblastoma, large cell / anaplastic': PATTERN_MORPHOLOGY['Embryonal — large cell / anaplastic'],
  'Atypical teratoid/rhabdoid tumour': PATTERN_MORPHOLOGY['Embryonal — rhabdoid'],
  'Embryonal tumour with multilayered rosettes': PATTERN_MORPHOLOGY['Embryonal — multilayered rosettes'],
  'Pineocytoma': 'a well-differentiated pineal parenchymal neoplasm forming large fibrillary pineocytomatous rosettes',
  'Pineoblastoma': 'a densely cellular embryonal pineal neoplasm composed of sheets of primitive cells with high nuclear-to-cytoplasmic ratios and brisk mitoses',
  [MENINGIOMA]: BASE_MORPHOLOGY[MENINGIOMA],
  [PITNET]: BASE_MORPHOLOGY[PITNET],
};

export function morphologyClause(v = {}) {
  const pat = String(v.pattern || '').trim();
  if (pat && PATTERN_MORPHOLOGY[pat]) return PATTERN_MORPHOLOGY[pat];
  const e = entity(v);
  if (ENTITY_MORPHOLOGY[e]) return ENTITY_MORPHOLOGY[e];
  if (/ependymoma/i.test(e)) return BASE_MORPHOLOGY[EPENDYMOMA];
  if (/glioma|astrocytoma/i.test(e)) return BASE_MORPHOLOGY[ASTRO];
  if (e === 'Tumour type not specified') return 'a neuroepithelial neoplasm';
  return `a tumour with the morphological features of ${lc1(e)}`;
}

const EXTRA_FEATURE_PHRASE = {
  ...FEATURE_PHRASE,
  'Nuclear moulding and brisk apoptosis': 'nuclear moulding and brisk apoptotic activity',
  'Rhabdoid cells with eccentric nuclei': 'rhabdoid cells with eccentric nuclei and eosinophilic cytoplasmic inclusions',
};

function buildFeatureSentence(v = {}) {
  const raw = arr(v.features);
  const items = [];
  const pushUnique = (phrase) => { if (phrase && !items.includes(phrase)) items.push(phrase); };

  for (const f of raw) {
    if (f === 'Microvascular proliferation' && v.mvp === 'Present') continue;
    if ((f === 'Necrosis with pseudopalisading' || f === 'Necrosis without pseudopalisading') && v.necrosis && v.necrosis !== 'Not identified') continue;
    pushUnique(EXTRA_FEATURE_PHRASE[f] || lc1(f));
  }
  if (v.mvp === 'Present' || raw.includes('Microvascular proliferation')) {
    pushUnique('microvascular proliferation');
  }
  if (v.necrosis === 'Present (pseudopalisading)' || raw.includes('Necrosis with pseudopalisading')) {
    pushUnique('necrosis rimmed by pseudopalisading tumour cells');
  } else if (v.necrosis === 'Present (non-palisading)' || raw.includes('Necrosis without pseudopalisading')) {
    pushUnique('tumour necrosis');
  }
  return items.length ? `The tumour shows ${list(items)}.` : '';
}

function buildSmearSentence(v = {}) {
  if (!isBiopsyProcedure(v)) return '';
  const prep = String(v.prep || '');
  if (prep !== 'Smear and paraffin sections' && prep !== 'Smear preparation only') return '';
  const n = Math.max(1, Math.round(num(v.smears) ?? 2));
  return `${uc1(word(n))} intraoperative smear preparation${n === 1 ? ' is' : 's are'} examined and show a cellular neuroepithelial lesion in a fibrillary background.`;
}

/** Clean British-English released-report IHC clause covering all first-class QMH markers + legacy `ihc`. */
export function ihcClause(v = {}) {
  const p = readIhcProfile(v);
  const pos = [];
  const neg = [];
  const special = [];

  const addSimple = (val, marker) => {
    if (!val || val === NP || val === CBD) return;
    if (val === 'Positive' || val === 'Nuclear positive') pos.push(marker);
    else if (/Focal/i.test(val)) special.push(`focal positivity for ${marker}`);
    else if (/^Negative/i.test(val)) neg.push(marker);
  };

  addSimple(p.gfap, 'GFAP');
  addSimple(p.olig2, 'OLIG2');
  addSimple(p.idh1R132H, 'IDH1 R132H');
  addSimple(p.h3k27m, 'H3 K27M');
  addSimple(p.h3g34, 'H3 G34R/V');
  addSimple(p.brafV600e, 'BRAF V600E');
  addSimple(p.synaptophysin, 'synaptophysin');
  addSimple(p.neun, 'NeuN');
  addSimple(p.gab1, 'GAB1');
  addSimple(p.yap1Ihc, 'YAP1');
  addSimple(p.hoxb13, 'HOXB13');

  if (p.atrx === 'Loss of nuclear expression') special.push('loss of nuclear ATRX expression');
  else if (p.atrx === 'Intact nuclear expression') special.push('retained nuclear ATRX expression');

  if (p.p53 === 'Normal (wild-type pattern)') special.push('wild-type p53 expression');
  else if (p.p53 === 'Abnormal, overexpression in over 90% of nuclei') special.push('strong diffuse nuclear p53 overexpression (>90% of nuclei)');
  else if (p.p53 === 'Abnormal, null pattern') special.push('complete absence (null pattern) of p53 staining');
  else if (isP53MutantPattern(p.p53)) special.push('abnormal mutant-pattern p53 expression');

  if (p.h3k27me3 === 'Loss of nuclear expression') special.push('loss of nuclear H3 K27me3 expression');
  else if (p.h3k27me3 === 'Retained nuclear expression') special.push('retained nuclear H3 K27me3 expression');

  if (p.cd34.includes('Extravascular')) special.push('extravascular ramified CD34 positivity');
  else if (p.cd34.startsWith('Negative')) neg.push('extravascular CD34');

  if (p.ema.startsWith('Dot-like')) special.push('paranuclear dot-like and ring-like EMA positivity');
  else if (p.ema.startsWith('Membranous')) special.push('focal membranous EMA staining');
  else if (p.ema === 'Negative') neg.push('EMA');

  if (p.ezhip.startsWith('Overexpressed')) special.push('strong diffuse nuclear EZHIP overexpression');
  else if (p.ezhip === 'Negative') neg.push('EZHIP');

  if (p.l1cam === 'L1CAM and nuclear p65 positive') special.push('strong diffuse L1CAM and nuclear p65 co-expression');
  else if (p.l1cam === 'L1CAM strong diffuse positive') special.push('strong diffuse L1CAM positivity');
  else if (p.l1cam === 'Negative') neg.push('L1CAM');

  if (p.ini1 === 'Loss of nuclear expression') special.push('loss of nuclear INI1 (SMARCB1) expression');
  else if (p.ini1 === 'Retained nuclear expression') special.push('retained nuclear INI1 expression');

  if (p.brg1 === 'Loss of nuclear expression') special.push('loss of nuclear BRG1 (SMARCA4) expression');
  else if (p.brg1 === 'Retained nuclear expression') special.push('retained nuclear BRG1 expression');

  if (p.betaCatenin === 'Nuclear positive (WNT-activated)') special.push('nuclear beta-catenin accumulation');
  else if (p.betaCatenin.includes('non-WNT')) special.push('cytoplasmic/membranous-only beta-catenin expression');

  if (p.lin28a.includes('LIN28A')) special.push('strong LIN28A positivity');
  else if (p.lin28a.includes('BCOR')) special.push('strong nuclear BCOR positivity');

  if (p.mmr === 'Retained (MMR proficient)') special.push('retained nuclear expression of MLH1, PMS2, MSH2 and MSH6');
  else if (/^Loss of /i.test(p.mmr)) special.push(`loss of nuclear expression of ${p.mmr.replace(/^Loss of /i, '')}`);
  else if (p.mmr === CBD && stripDot(v.mmrDetail)) special.push(lc1(stripDot(v.mmrDetail)));

  // Preserve any extra legacy `ihc` chips not mapped above (e.g. SOX10, S100, neurofilament)
  for (const chip of p.legacyIhc) {
    if (/^(GFAP|OLIG2|Synaptophysin|NeuN|CD34|EMA|INI1)\b/i.test(chip)) continue;
    const mPos = /^(.+) positive$/i.exec(chip);
    const mNeg = /^(.+) negative$/i.exec(chip);
    if (mPos) pos.push(mPos[1]);
    else if (mNeg) neg.push(mNeg[1]);
    else special.push(lc1(chip));
  }

  const other = stripDot(v.ihcOther);
  if (other && !/H3\s*K27.*loss/i.test(other) && !/H3\s*K27M\s*positive/i.test(other)) {
    special.push(lc1(other));
  }

  const clauses = [];
  if (pos.length) clauses.push(`the tumour cells are positive for ${list(pos)}`);
  if (neg.length) clauses.push(`${pos.length ? 'negative' : 'the tumour cells are negative'} for ${list(neg)}`);
  if (special.length) {
    clauses.push(`${clauses.length ? 'with ' : 'there is '}${list(special)}`);
  }
  if (!clauses.length) return '';
  return `On immunohistochemistry, ${clauses.join(', ')}.`;
}

function mitoticSentence(v = {}) {
  const n = num(v.mitoses);
  if (n === null) return '';
  return `Mitoses number ${n} per 10 high-power fields.`;
}

function ki67Sentence(v = {}) {
  const n = num(v.ki67);
  if (n === null) return '';
  return `The Ki-67 proliferation index is approximately ${n}%.`;
}

function treatmentSentence(v = {}) {
  const te = v.treatmentEffect || '';
  if (!te || te === 'No known presurgical therapy') return '';
  if (te === 'Not identified') return 'No treatment-related change is identified.';
  if (te === CBD) {
    const det = stripDot(v.treatmentDetail);
    return `Treatment effect cannot be determined${det ? ` (${lc1(det)})` : ''}.`;
  }
  const pct = num(v.necroticPct);
  const det = stripDot(v.treatmentDetail);
  const bits = ['There is treatment-related change'];
  if (pct !== null) bits.push(`with approximately ${pct}% necrotic tumour`);
  if (det) bits.push(`(${lc1(det)})`);
  return `${bits.join(' ')}.`;
}

function treatmentSynopticValue(v = {}) {
  const te = v.treatmentEffect || 'No known presurgical therapy';
  if (te === 'Present') {
    const pct = num(v.necroticPct);
    const det = stripDot(v.treatmentDetail);
    const extra = [pct !== null ? `approximately ${pct}% necrotic tumour` : '', det].filter(Boolean).join('; ');
    return extra ? `Present (${extra})` : 'Present';
  }
  if (te === CBD && stripDot(v.treatmentDetail)) return `Cannot be determined (${stripDot(v.treatmentDetail)})`;
  return te;
}

const ADDITIONAL_SENTENCE = {
  'Adjacent brain parenchyma with reactive gliosis': 'The adjacent brain parenchyma shows reactive gliosis.',
  'Infiltration of the overlying cortex': 'Tumour infiltrates the overlying cortex.',
  'Leptomeningeal involvement by tumour': 'Tumour extends into the leptomeninges.',
  'Dura involved by tumour': 'Tumour involves the attached dura.',
  'Bone involved by tumour': 'Tumour involves the attached bone.',
  'Previous surgical site changes': 'There are changes of a previous surgical site.',
  'Radiation-induced vascular change': 'The vessels show hyalinisation and fibrinoid change consistent with previous radiotherapy.',
};

/** Tightened Tumour histology paragraph: H&E + mitoses + adjacent + IHC + Ki-67 + treatment effect (zero duplicate Layer 4 dump). */
export function histologyPara(v = {}) {
  const typed = stripDot(v.histologyNotes);
  if (typed) return `${typed}.`;

  const s = [];
  const smear = buildSmearSentence(v);
  if (smear) s.push(smear);
  if (v.prep !== 'Smear preparation only') {
    s.push(`Sections show ${morphologyClause(v)}.`);
    const feat = buildFeatureSentence(v);
    if (feat) s.push(feat);
    const mit = mitoticSentence(v);
    if (mit) s.push(mit);
    const extras = arr(v.additionalFindings)
      .filter((x) => x !== 'Other (specify)')
      .map((x) => ADDITIONAL_SENTENCE[x])
      .filter(Boolean);
    s.push(...extras);
    const ihc = ihcClause(v);
    if (ihc) s.push(ihc);
    const ki = ki67Sentence(v);
    if (ki) s.push(ki);
    const te = treatmentSentence(v);
    if (te) s.push(te);
  }
  const notes = stripDot(v.additionalNotes);
  if (notes) s.push(`${uc1(notes)}.`);
  return s.join(' ');
}

// ---------- Layer 4: Structured Molecular, FISH & Methylation items ----------

const EP_SURROGATE_PROSE = {
  'L1CAM positive (strong diffuse)': 'L1CAM shows strong diffuse staining',
  'p65 nuclear expression': 'p65 shows nuclear expression',
  'HOXB13 nuclear positive': 'HOXB13 shows nuclear positivity',
  'MYCN nuclear overexpression': 'MYCN shows nuclear overexpression',
};

export function molecularBits(v = {}) {
  const out = [];
  const push = (label, value, prose = '') => {
    if (value && value !== NP) out.push({ label, value, prose });
  };
  const d = deriveCnsTumour(v);
  const p = d.ihc;
  const fam = d.family || '';
  const isDiffuse = !fam || fam === 'Adult-type diffuse gliomas' || fam === 'Paediatric-type diffuse high-grade gliomas' || fam === 'Paediatric-type diffuse low-grade gliomas';
  const isEpendymal = fam === 'Ependymal tumours' || /ependymoma/i.test(d.effectiveEntity);
  const isCircumscribed = fam === 'Circumscribed astrocytic gliomas' || fam === 'Glioneuronal and neuronal tumours';
  const isEmbryonal = fam === 'Embryonal tumours and medulloblastomas';
  const idhMut = v.idhBranch === 'IDH-mutant'
    || (!v.idhBranch && (p.idh1R132H === 'Positive' || v.idhSeq === 'Mutation detected (specify)' || /IDH-mutant/i.test(d.effectiveEntity)));

  if (v.molStatus === 'Reported') {
    if (isDiffuse) {
      if (p.idh1R132H && p.idh1R132H !== NP) {
        push('IDH1 R132H (immunohistochemistry)', p.idh1R132H, `IDH1 R132H is ${lc1(p.idh1R132H)}`);
      }
      if (v.idhSeq && v.idhSeq !== NP) {
        const det = stripDot(v.idhSeqDetail);
        const val = v.idhSeq === 'Mutation detected (specify)' ? `Mutation detected${det ? ` (${det})` : ''}` : v.idhSeq;
        push('IDH1 / IDH2 sequencing', val, det ? `an IDH mutation is detected (${det})` : lc1(val));
      }
      if (idhMut) {
        if (p.atrx && p.atrx !== NP) push('ATRX (immunohistochemistry)', p.atrx, lc1(p.atrx));
        if (p.p53 && p.p53 !== NP) push('TP53 (p53 immunohistochemistry)', p.p53, lc1(p.p53));
        if (v.codel && v.codel !== NP) {
          const det = stripDot(v.codelDetail);
          const val = /\(specify\)/.test(v.codel) && det ? `${v.codel.replace(/\s*\(specify\)/, '')} (${det})` : v.codel;
          push('1p/19q (FISH)', val, lc1(val));
        }
        if (v.cdkn2a && v.cdkn2a !== NP) push('CDKN2A / CDKN2B', v.cdkn2a, lc1(v.cdkn2a));
        if (v.pdgfra && v.pdgfra !== NP) push('PDGFRA amplification', v.pdgfra, lc1(v.pdgfra));
        if (arr(v.molHigher).length) push('Other higher-grade alterations', arr(v.molHigher).join('; '), list(arr(v.molHigher)));
      } else {
        if (v.codel && v.codel !== NP) {
          const det = stripDot(v.codelDetail);
          const val = /\(specify\)/.test(v.codel) && det ? `${v.codel.replace(/\s*\(specify\)/, '')} (${det})` : v.codel;
          push('1p/19q (FISH)', val, lc1(val));
        }
        if (v.cdkn2a && v.cdkn2a !== NP) push('CDKN2A / CDKN2B', v.cdkn2a, lc1(v.cdkn2a));
        if (v.egfr && v.egfr !== NP) push('EGFR amplification', v.egfr, v.egfr === 'Amplified' ? 'EGFR is amplified' : lc1(v.egfr));
        if (v.chr710 && v.chr710 !== NP) push('Chromosome 7 / 10 (FISH)', v.chr710, lc1(v.chr710));
      }
      if (v.tert && v.tert !== NP) {
        const det = stripDot(v.tertDetail);
        const val = v.tert === 'Mutation detected (specify)' ? `Mutation detected${det ? ` (${det})` : ''}` : v.tert;
        push('TERT promoter', val, det ? `a TERT promoter mutation is detected (${det})` : lc1(val));
      }
      if (v.mgmt && v.mgmt !== NP) push('MGMT promoter methylation', v.mgmt, lc1(v.mgmt));
      if (v.h3seq && v.h3seq !== NP) {
        const det = stripDot(v.h3seqDetail);
        const val = v.h3seq === 'Other mutation (specify)' && det ? det : v.h3seq;
        push('Histone H3 sequencing', val, lc1(val));
      }
    }

    if ((isDiffuse && !idhMut) || isEpendymal) {
      if (p.h3k27me3 && p.h3k27me3 !== NP) {
        push('Histone H3 trimethylated K27 (H3 K27me3)', p.h3k27me3, `H3 K27 trimethylation shows ${lc1(p.h3k27me3)}`);
      }
      if (p.ezhip && p.ezhip !== NP) {
        push('EZHIP (immunohistochemistry)', p.ezhip, lc1(p.ezhip));
      }
    }

    if (isDiffuse || isCircumscribed) {
      if (isCircumscribed && v.cdkn2a && v.cdkn2a !== NP) push('CDKN2A / CDKN2B', v.cdkn2a, lc1(v.cdkn2a));
      if (v.braf && v.braf !== NP) push('BRAF V600 mutation', v.braf, lc1(v.braf));
      if (v.brafFusion && v.brafFusion !== NP) {
        const det = stripDot(v.brafFusionDetail);
        const val = v.brafFusion === 'Other BRAF fusion (specify)' && det ? `${det} fusion detected` : v.brafFusion;
        push('BRAF fusion', val, lc1(val));
      }
      if (stripDot(v.mapkOther)) push('MAPK / fusion alteration', stripDot(v.mapkOther), stripDot(v.mapkOther));
    }

    if (isEpendymal) {
      if (v.zfta && v.zfta !== NP) {
        const det = stripDot(v.zftaDetail);
        const val = v.zfta === 'ZFTA fusion detected, other partner (specify)'
          ? `ZFTA fusion detected${det ? ` (${det})` : ''}`
          : v.zfta;
        const prose = v.zfta === 'ZFTA::RELA fusion detected'
          ? 'a ZFTA::RELA fusion is detected'
          : (det ? `a ZFTA fusion is detected (${det})` : lc1(val));
        push('ZFTA fusion', val, prose);
      }
      if (v.yap1 && v.yap1 !== NP) {
        const det = stripDot(v.yap1Detail);
        const val = v.yap1 === 'YAP1 fusion detected, other partner (specify)'
          ? `YAP1 fusion detected${det ? ` (${det})` : ''}`
          : v.yap1;
        const prose = v.yap1 === 'YAP1::MAMLD1 fusion detected'
          ? 'a YAP1::MAMLD1 fusion is detected'
          : (det ? `a YAP1 fusion is detected (${det})` : lc1(val));
        push('YAP1 fusion', val, prose);
      }
      if (v.mycn && v.mycn !== NP) push('MYCN amplification', v.mycn, v.mycn === 'Amplified' ? 'MYCN is amplified' : lc1(v.mycn));
      const epSurrogates = [...arr(v.epIhc)];
      if (!epSurrogates.length) {
        if (p.l1cam === 'L1CAM and nuclear p65 positive') epSurrogates.push('L1CAM positive (strong diffuse)', 'p65 nuclear expression');
        else if (p.l1cam === 'L1CAM strong diffuse positive') epSurrogates.push('L1CAM positive (strong diffuse)');
        if (p.hoxb13 === 'Positive') epSurrogates.push('HOXB13 nuclear positive');
      }
      if (epSurrogates.length) {
        push(
          'Ependymal surrogate immunohistochemistry',
          epSurrogates.join('; '),
          list(epSurrogates.map((s) => EP_SURROGATE_PROSE[s] || lc1(s)))
        );
      }
      if (arr(v.epCnv).length) {
        push('Copy number (ependymal)', arr(v.epCnv).join('; '), arr(v.epCnv).map((c) => `there is ${lc1(c)}`).join(', '));
      }
    }

    if (isEmbryonal) {
      if (v.mycn && v.mycn !== NP) push('MYCN amplification', v.mycn, v.mycn === 'Amplified' ? 'MYCN is amplified' : lc1(v.mycn));
      if (v.embryonalMol && v.embryonalMol !== NP) push('Defining molecular alteration', v.embryonalMol, lc1(v.embryonalMol));
    }

    if (stripDot(v.molOthers)) push('Other molecular studies', stripDot(v.molOthers), stripDot(v.molOthers));
  }

  if (v.methylation === 'Reported') {
    const cls = stripDot(v.methClass) || stripDot(v.methFamily) || 'Reported';
    const sc = num(v.methScore);
    const ver = stripDot(v.methClassifier);
    const qc = stripDot(v.methQc);
    const qcDet = stripDot(v.methQcDetail);
    const qualBits = [
      sc !== null ? `calibrated score ${sc}` : '',
      ver ? ver : '',
      qc ? `QC: ${qc}${qcDet ? ` (${qcDet})` : ''}` : '',
    ].filter(Boolean);
    push('DNA methylation profiling', qualBits.length ? `${cls} (${qualBits.join('; ')})` : cls, cls);
  } else if (v.methylation === 'Sent, result pending') {
    push('DNA methylation profiling', 'Requested, result pending');
  }

  // Fallback for IHC-surrogate-settled embryonal / circumscribed / paediatric entities when molStatus is Reported
  if (!out.length && v.molStatus === 'Reported') {
    if (p.h3k27m !== NP) push('H3 K27M (immunohistochemistry)', p.h3k27m);
    if (p.h3g34 !== NP) push('H3 G34R/V (immunohistochemistry)', p.h3g34);
    if (p.ini1 !== NP) push('INI1 / SMARCB1 (immunohistochemistry)', p.ini1);
    if (p.betaCatenin !== NP) push('β-catenin (WNT surrogate)', p.betaCatenin);
    if (p.gab1 !== NP) push('GAB1 (SHH surrogate)', p.gab1);
  }

  return out;
}

// ---------- synoptic & diagnosis blocks ----------

export function synoptic(part, ctx) {
  const v = part.values || {};
  const d = deriveCnsTumour(v);
  const bx = isBiopsyProcedure(v);
  const item = (label, value) => (value !== '' && value !== null && value !== undefined ? { label, value } : null);

  const bits = molecularBits(v);
  let molItems;
  if (v.molStatus === 'Sent, result pending' || (d.prelim && !bits.length)) {
    molItems = [{ label: 'Molecular studies', value: 'Requested, result pending' }];
  } else if (!bits.length) {
    molItems = [{ label: 'Molecular studies', value: 'Not performed' }];
  } else {
    molItems = bits.map((b) => ({ label: b.label, value: b.value }));
  }

  const sections = [
    {
      heading: 'Specimen',
      items: [
        item('Procedure', uc1(procedureText(v))),
        bx && v.prep && v.prep !== 'Paraffin sections only' ? item('Preparation examined', v.prep) : null,
        item('Tumour site', uc1([String(v.side || '').trim(), lc1(siteWord(v))].filter(Boolean).join(' ')) || 'Not specified'),
        !bx && v.extent && v.extent !== 'Not stated' ? item('Extent of resection as stated by the surgeon', v.extent) : null,
        item('Specimen integrity', v.integrity || null),
      ],
    },
    {
      heading: 'Microscopic findings',
      items: [
        { label: 'Tumour histology', para: histologyPara(v) },
        item('Treatment effect', treatmentSynopticValue(v)),
      ],
    },
    {
      heading: 'Integrated diagnosis',
      items: [
        item('Integrated diagnosis', integratedDiagnosis(v, d.effectiveEntity || 'Tumour type not specified')),
        item('Histopathological classification', d.histClass || 'Not specified'),
        item('CNS WHO grade', d.effectiveGradeValue || 'Not assigned'),
      ],
    },
    { heading: 'Molecular information', items: molItems },
    {
      heading: 'Additional findings',
      items: (() => {
        const f = arr(v.additionalFindings)
          .map((s) => (s === 'Other (specify)' ? stripDot(v.additionalDetail) : s))
          .filter(Boolean);
        return f.length ? f.map((t) => ({ text: t })) : [{ text: 'None identified' }];
      })(),
    },
  ];

  const heading = lettered(part, ctx) ? `(${part.label}) ${uc1(specimenName(part))}` : '';
  return renderSynoptic(sections, heading);
}

export function diagnosis(part) {
  const v = part.values || {};
  const d = deriveCnsTumour(v);
  const head = `(${part.label}) ${organPhrase(part)}`;
  const rawEnt = d.effectiveEntity || 'Neuroepithelial tumour';
  const named = rawEnt === 'Meningioma' ? meningiomaName(v) : rawEnt;
  const qual = /^NOS/.test(v.dxQualifier || '') ? ', NOS' : (/^NEC/.test(v.dxQualifier || '') ? ', NEC' : '');
  const gClause = d.effectiveGradeNum ? `, CNS WHO grade ${d.effectiveGradeNum}` : '';
  const first = [`${upperEntity(named)}${qual}${gClause}`];
  if (v.treatmentEffect === 'Present') first.push('treatment effect present');
  if (d.prelim || v.molStatus === 'Sent, result pending') first.push('molecular studies pending');
  return renderDiagnosis(head, [`${first.join('; ')}; see synoptic report`]);
}

// ---------- flags (for auto-comment snippets) ----------

export function flags(parts) {
  const out = [];
  for (const p of parts) {
    const v = p.values || {};
    const d = deriveCnsTumour(v);
    if (d.prelim || v.molStatus === 'Sent, result pending' || v.grade === 'Pending') out.push('molecularPending');
    if (v.mgmt === 'Requested, result pending') out.push('mgmtPending');
    if (d.effectiveGradeNum === 4 || (d.effectiveGradeNum === 3 && /glioma|astrocytoma|oligodendroglioma/i.test(d.effectiveEntity))) {
      out.push('highGradeGlioma');
    }
  }
  return [...new Set(out)];
}

// ---------- dedicated-template handoff (`UPGRADE_TO`) ----------

export const UPGRADE_TO = {
  to: (v = {}) => HANDOFF_FAMILIES[v.dxFamily]?.to || 'cns_biopsy',
  when: (v = {}) => Boolean(HANDOFF_FAMILIES[v.dxFamily]),
  map: (v = {}) => {
    const target = HANDOFF_FAMILIES[v.dxFamily]?.to || 'cns_biopsy';
    const sideCap = v.side ? uc1(v.side) : 'Not specified';
    if (target === 'meningioma') {
      return {
        specimenName: v.specimenName || '',
        laterality: ['Right', 'Left', 'Midline'].includes(sideCap) ? sideCap : 'Not specified',
        blockKeyText: v.blockKeyText || '',
      };
    }
    if (target === 'pituitary_net') {
      return {
        specimenName: v.specimenName || '',
        ki67: v.ki67 || '',
        mitoses: v.mitoses || '',
      };
    }
    return {
      specimenName: v.specimenName || '',
      site: v.site || 'Frontal lobe',
      side: v.side || '',
    };
  },
};

// ---------- comprehensive WHO CNS5 + cIMPACT-NOW + AOSNP-ADAPTR Checks ----------

export function validate(part) {
  const v = part.values || {};
  const raw = checks();
  const seen = new Set();
  const pushUnique = (fn) => (message, field) => {
    const key = `${message}::${field || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    fn(message, field);
  };
  const err = pushUnique(raw.err);
  const warn = pushUnique(raw.warn);
  const at = (level, message, field) => {
    const key = `${message}::${field || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    raw.at(level, message, field);
  };

  const d = deriveCnsTumour(v);
  const e = d.effectiveEntity;
  const g = d.effectiveGradeNum;
  const prop = d.proposedGrade;
  const ihc = d.ihc;
  const age = num(v.patientAge);
  const comp = getCompartment(v.site);

  siteChecks(v, warn);

  // Dedicated-template handoff checks
  if (e === PITNET) {
    warn("A PitNET is reported on the PitNET form (Endocrine), with the lineage, the hormone panel, Ki-67 and invasion; change this part's form.", 'dxSellar');
  } else if (d.handoff) {
    warn(`${d.handoff.reason} Use "Upgrade this part" to switch to ${d.handoff.label}.`, 'dxFamily');
  }

  if (!e) {
    err('Integrated diagnosis is not yet settled; select a working WHO CNS5 family and enter morphological / IHC findings (or choose an entity override).', 'dxFamily');
    return raw.out;
  }

  if (!d.effectiveGradeText) {
    err('CNS WHO grade is required; this entity does not carry a settled grade, so choose one in Layer 3.', 'grade');
  }
  if (g && prop && g !== prop) {
    warn(`CNS WHO grade ${g} is recorded but the entity and the recorded findings support grade ${prop}.`, 'grade');
  }

  // Synthesise legacy epIhc array from first-class l1camIhc / hoxb13Ihc so compartment checks see both
  const synthEpIhc = [...arr(v.epIhc)];
  if (ihc.l1cam.includes('positive') && !synthEpIhc.some((x) => /L1CAM/i.test(x))) synthEpIhc.push('L1CAM positive (strong diffuse)');
  if (ihc.hoxb13 === 'Positive' && !synthEpIhc.some((x) => /HOXB13/i.test(x))) synthEpIhc.push('HOXB13 nuclear positive');
  pathwayChecks({ ...v, epIhc: synthEpIhc, h3k27me3: ihc.h3k27me3, ezhip: ihc.ezhip }, warn, at, e);

  // Biomarker / Entity Consistency & cIMPACT-NOW Pitfall Checks
  if ((e === GBM || v.idhBranch === 'IDH-wildtype') && (ihc.idh1R132H === 'Positive' || v.idhSeq === 'Mutation detected (specify)')) {
    warn('IDH1 R132H / IDH sequencing is positive; this is not compatible with glioblastoma, IDH-wildtype.', 'idh1R132H');
  }
  if (e === GBM) {
    if (ihc.idh1R132H === 'Negative' && v.idhSeq === NP && (age === null || age < 55)) {
      warn('IDH1 R132H is negative in a patient under 55 (or without age recorded): sequence IDH1 codon 132 and IDH2 codon 172 before finalising glioblastoma, IDH-wildtype.', 'idhSeq');
    }
    const hasMolGbm = v.tert === 'Mutation detected (specify)' || v.egfr === 'Amplified' || v.chr710 === 'Combined gain of chromosome 7 and loss of chromosome 10';
    if (!hasMvp(v) && !hasNecrosis(v) && !hasMolGbm && !d.prelim) {
      warn('Glioblastoma, IDH-wildtype requires microvascular proliferation, necrosis, TERT promoter mutation, EGFR amplification, or combined +7/−10.', 'tert');
    }
    if (comp === 'Midline' && ihc.h3k27m === NP && ihc.h3k27me3 === NP && v.h3seq === NP) {
      warn('Midline diffuse IDH-wildtype glioma: assess H3 K27M and H3 K27me3 at any age to exclude Diffuse midline glioma, H3 K27-altered.', 'h3k27me3');
    }
  }

  if (e === ASTRO) {
    if (v.codel === '1p/19q codeletion detected') {
      warn('1p/19q codeletion is recorded with Astrocytoma, IDH-mutant — whole-arm 1p/19q codeletion defines Oligodendroglioma.', 'codel');
    }
    if (ihc.atrx === 'Intact nuclear expression' && v.codel === NP && !d.prelim) {
      warn('Nuclear ATRX is retained in an IDH-mutant glioma: perform 1p/19q FISH to exclude Oligodendroglioma.', 'codel');
    }
    if (!hasMvp(v) && !hasNecrosis(v) && v.cdkn2a === NP && !d.prelim) {
      at('info', 'CDKN2A/B copy-number status is not recorded; homozygous CDKN2A/B deletion upgrades IDH-mutant astrocytoma to CNS WHO grade 4 even without necrosis or MVP.', 'cdkn2a');
    }
  }

  if (e === OLIGO) {
    if (v.codel !== '1p/19q codeletion detected' && !d.prelim) {
      warn('Oligodendroglioma requires an IDH mutation and whole-arm codeletion of 1p and 19q; 1p/19q codeletion is not recorded.', 'codel');
    }
    if (ihc.atrx === 'Loss of nuclear expression') {
      warn('Loss of nuclear ATRX is discordant with Oligodendroglioma — re-verify whole-arm 1p/19q codeletion versus partial loss in IDH-mutant astrocytoma.', 'atrx');
    }
  }

  if (e === DMG && ihc.h3k27me3 === 'Retained nuclear expression') {
    warn('Diffuse midline glioma, H3 K27-altered is recorded but nuclear H3 K27me3 expression is retained.', 'h3k27me3');
  }

  if (e === 'Supratentorial ependymoma, ZFTA fusion-positive' && !/fusion detected/i.test(String(v.zfta || '')) && v.methylation !== 'Reported') {
    warn('Supratentorial ependymoma, ZFTA fusion-positive requires ZFTA fusion or methylation confirmation (L1CAM/p65 IHC is a surrogate only).', 'zfta');
  }
  if (e === 'Atypical teratoid/rhabdoid tumour' && ihc.ini1 === 'Retained nuclear expression' && ihc.brg1 !== 'Loss of nuclear expression') {
    warn('AT/RT is recorded with retained INI1 — verify SMARCA4 (BRG1) loss before diagnosing AT/RT.', 'brg1Ihc');
  }
  if (e === 'Medulloblastoma, SHH-activated and TP53-mutant') {
    at('info', 'SHH-activated, TP53-mutant medulloblastoma carries high incidence of germline TP53 mutation (Li-Fraumeni syndrome) — recommend genetic counselling correlation.', 'p53');
  }

  if (v.molStatus === NP && !d.prelim && /IDH-mutant|IDH-wildtype|codeleted|H3 |MYB|MYCN|ZFTA|YAP1|WNT|SHH|BCOR|FOXR2/i.test(e)) {
    const settledByIhc = (e === ASTRO && ihc.idh1R132H === 'Positive' && ihc.atrx === 'Loss of nuclear expression')
      || (e === GBM && ihc.idh1R132H === 'Negative' && (hasMvp(v) || hasNecrosis(v)) && (age === null || age >= 55))
      || (e === DMG && (ihc.h3k27m === 'Positive' || ihc.h3k27me3 === 'Loss of nuclear expression'))
      || (e === 'Diffuse hemispheric glioma, H3 G34-mutant' && ihc.h3g34 === 'Positive')
      || (/WNT|SHH/.test(e) && (ihc.betaCatenin.includes('Nuclear') || ihc.gab1 === 'Positive'));
    if (!settledByIhc) {
      warn('The integrated diagnosis names a molecularly defined WHO CNS5 entity, but molecular / FISH studies are marked Not performed.', 'molStatus');
    }
  }

  if (num(v.ki67) !== null && num(v.ki67) > 100) err('The Ki-67 index cannot exceed 100%.', 'ki67');
  if (num(v.ki67) !== null && (e === ASTRO || e === OLIGO)) {
    at('info', 'Ki-67 proliferation index is recorded; mitotic count per 10 HPF (2.4 mm²), rather than Ki-67, is the WHO CNS5 histological grading criterion.', 'ki67');
  }
  if (/^Gross total resection/.test(v.extent || '') && /^Fragmented|^Multiple/.test(v.integrity || '')) {
    at('info', 'Gross total resection is stated operatively, whereas the specimen was received fragmented.', 'extent');
  }

  if (e === 'Meningioma') meningiomaChecks(v, warn, (m, f) => at('info', m, f));
  return raw.out;
}

export default { specimenName, specimens, macro, blockKey, synoptic, diagnosis, flags, validate, UPGRADE_TO };
