// Pure, zero-DOM WHO CNS5 + cIMPACT-NOW (Updates 1–12) & AOSNP-ADAPTR derivation and
// diagnostic algorithm engine for neuroepithelial / CNS-parenchymal tumours (`cns_tumour`).
//
// Single source of truth shared between:
//   - `generators/cns_tumour.js` (printed Layers 1–4 synoptic, diagnosis line, and Checks)
//   - `src/cnsalgodrawer.js`     (docked Layout-B Slide-over Algorithm Drawer: Funnel, Matrix & Atlas links)
//
// Strictly panel-safe vs report-safe: textbook rules, cut-offs, citations, and exclusion notes
// live only on `funnelSteps`, `discriminatorCards`, and `checks` — never in printed report strings.

export const NP = 'Not performed';
export const CBD = 'Cannot be determined';

export const SIGNOUT_DEFINITIVE = 'Definitive integrated';
export const SIGNOUT_PRELIM = 'Preliminary (molecular studies pending)';

export const CORE_FAMILIES = Object.freeze([
  'Adult-type diffuse gliomas',
  'Paediatric-type diffuse high-grade gliomas',
  'Paediatric-type diffuse low-grade gliomas',
  'Circumscribed astrocytic gliomas',
  'Glioneuronal and neuronal tumours',
  'Ependymal tumours',
  'Choroid plexus tumours',
  'Embryonal tumours and medulloblastomas',
  'Pineal tumours',
]);

export const LEGACY_EMBRYONAL_FAMILIES = Object.freeze([
  'Medulloblastomas, molecularly defined',
  'Medulloblastomas, histologically defined',
  'Other CNS embryonal tumours',
]);

/** Dedicated-template handoff map for non-neuroepithelial CNS families (also preserves legacy saved cases). */
export const HANDOFF_FAMILIES = Object.freeze({
  'Mesenchymal tumours involving the CNS': {
    to: 'meningioma',
    label: 'Meningioma resection',
    altLabel: 'Brain & CNS biopsy (for SFT / mesenchymal)',
    reason: 'Meningiomas have a dedicated WHO CNS5 Meningioma resection template (15 subtypes, brain invasion, 5 atypical criteria, and TERT/CDKN2A/B grading).',
  },
  'Tumours of the sellar region': {
    to: 'pituitary_net',
    label: 'PitNET resection (Endocrine)',
    reason: 'Pituitary neuroendocrine tumours (PitNET) have a dedicated Endocrine synoptic template with transcription-factor lineage, hormone panel, Ki-67, and invasion.',
  },
  'Haematolymphoid tumours involving the CNS': {
    to: 'lymphoma_node',
    label: 'Lymphoma template',
    reason: 'CNS lymphomas and histiocytic neoplasms are best reported on the WHO-HAEM5 Lymphoma or Brain biopsy template with full immunophenotyping and clonality.',
  },
  'Cranial and paraspinal nerve tumours': {
    to: 'cns_biopsy',
    label: 'Brain & CNS biopsy / nerve sheath',
    reason: 'Schwannoma and cranial/paraspinal nerve sheath tumours are covered on the Brain & CNS biopsy or Soft tissue templates.',
  },
  'Germ cell tumours': {
    to: 'extragonadal_gct',
    label: 'Extragonadal germ cell tumour',
    reason: 'Intracranial germ cell tumours have full germ-cell component and marker support on the Extragonadal GCT template.',
  },
  'Metastatic tumour': {
    to: 'cns_biopsy',
    label: 'Brain & CNS biopsy (metastatic)',
    reason: 'Metastatic brain tumours are concisely reported on the Brain & CNS biopsy template with primary-lineage IHC.',
  },
  'Melanocytic tumours': {
    to: 'melanoma',
    label: 'Melanoma / CNS biopsy',
    reason: 'Primary meningeal or metastatic melanocytic tumours can be reported on Melanoma or Brain & CNS biopsy.',
  },
});

/** Per-family entity override field IDs on `schemas/cns_tumour.json` (plus legacy compatibility fields). */
export const FAMILY_ENTITY_FIELD = Object.freeze({
  'Adult-type diffuse gliomas': 'dxAdult',
  'Paediatric-type diffuse high-grade gliomas': 'dxPaedHigh',
  'Paediatric-type diffuse low-grade gliomas': 'dxPaedLow',
  'Circumscribed astrocytic gliomas': 'dxCircumscribed',
  'Glioneuronal and neuronal tumours': 'dxGlioneuronal',
  'Ependymal tumours': 'dxEpendymal',
  'Choroid plexus tumours': 'dxChoroid',
  'Embryonal tumours and medulloblastomas': 'dxEmbryonal',
  'Medulloblastomas, molecularly defined': 'dxMedMol',
  'Medulloblastomas, histologically defined': 'dxMedHist',
  'Other CNS embryonal tumours': 'dxEmbryonalLegacy',
  'Pineal tumours': 'dxPineal',
  'Tumours of the sellar region': 'dxSellar',
  'Mesenchymal tumours involving the CNS': 'dxMesenchymal',
  'Cranial and paraspinal nerve tumours': 'dxNerve',
  'Haematolymphoid tumours involving the CNS': 'dxHaem',
  'Germ cell tumours': 'dxGerm',
  'Metastatic tumour': 'dxMetastatic',
  'Melanocytic tumours': 'dxMelanocytic',
});

export const SRC = Object.freeze({
  cns5: { label: 'WHO CNS5 (2021)', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8328013/' },
  essential: { label: 'WHO CNS5 essential criteria', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10227121/' },
  funnel: { label: 'AOSNP-ADAPTR funnel', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12861567/' },
  epAdaptr: { label: 'AOSNP-ADAPTR ependymal', url: 'https://onlinelibrary.wiley.com/doi/full/10.1111/bpa.70114' },
  capAmp: { label: 'CAP-AANP-AMP-SNO biomarkers', url: 'https://pubmed.ncbi.nlm.nih.gov/34351401/' },
  u2: { label: 'cIMPACT-NOW Update 2', url: 'https://pubmed.ncbi.nlm.nih.gov/29497819/' },
  u3: { label: 'cIMPACT-NOW Update 3', url: 'https://pubmed.ncbi.nlm.nih.gov/30446909/' },
  u8: { label: 'cIMPACT-NOW Update 8', url: 'https://pubmed.ncbi.nlm.nih.gov/39212325/' },
  u9: { label: 'cIMPACT-NOW Update 9', url: 'https://academic.oup.com/noa/article/7/1/vdae228/7942502' },
  u11: { label: 'cIMPACT-NOW Update 11', url: 'https://onlinelibrary.wiley.com/doi/10.1111/bpa.70035' },
  iccr: { label: 'ICCR CNS integrated diagnosis v2.1', url: 'https://www.iccr-cancer.org/wp-content/uploads/2026/03/ICCR-CNS-Integrated-diagnosis-2nd-ed-v2.1-bookmark-1.pdf' },
});

/** Entities to which WHO CNS5 / ICCR assigns no numerical CNS WHO grade ("Not applicable"). */
export const UNGRADED_ENTITIES = new Set([
  'Infant-type hemispheric glioma',
  'Diffuse low-grade glioma, MAPK pathway-altered',
  'Cribriform neuroepithelial tumour',
  'CNS tumour with BCOR internal tandem duplication',
  'CNS embryonal tumour',
  'Diffuse leptomeningeal glioneuronal tumour',
  'Diffuse glioneuronal tumour with oligodendroglioma-like features and nuclear clusters',
]);

/** Entities whose numerical CNS WHO grade is fixed by WHO CNS5 tumour definition. */
export const FIXED_ENTITY_GRADE = Object.freeze({
  'Glioblastoma, IDH-wildtype': 4,
  'Diffuse midline glioma, H3 K27-altered': 4,
  'Diffuse hemispheric glioma, H3 G34-mutant': 4,
  'Diffuse paediatric-type high-grade glioma, H3-wildtype and IDH-wildtype': 4,
  'Diffuse astrocytoma, MYB- or MYBL1-altered': 1,
  'Angiocentric glioma': 1,
  'Polymorphous low-grade neuroepithelial tumour of the young': 1,
  'Pilocytic astrocytoma': 1,
  'High-grade astrocytoma with piloid features': 3,
  'Subependymal giant cell astrocytoma': 1,
  'Chordoid glioma': 2,
  'Ganglioglioma': 1,
  'Gangliocytoma': 1,
  'Desmoplastic infantile ganglioglioma / desmoplastic infantile astrocytoma': 1,
  'Dysembryoplastic neuroepithelial tumour': 1,
  'Papillary glioneuronal tumour': 1,
  'Rosette-forming glioneuronal tumour': 1,
  'Myxoid glioneuronal tumour': 1,
  'Multinodular and vacuolating neuronal tumour': 1,
  'Dysplastic cerebellar gangliocytoma (Lhermitte-Duclos disease)': 1,
  'Central neurocytoma': 2,
  'Extraventricular neurocytoma': 2,
  'Cerebellar liponeurocytoma': 2,
  'Myxopapillary ependymoma': 2,
  'Subependymoma': 1,
  'Choroid plexus papilloma': 1,
  'Atypical choroid plexus papilloma': 2,
  'Choroid plexus carcinoma': 3,
  'Medulloblastoma, WNT-activated': 4,
  'Medulloblastoma, SHH-activated and TP53-wildtype': 4,
  'Medulloblastoma, SHH-activated and TP53-mutant': 4,
  'Medulloblastoma, non-WNT/non-SHH': 4,
  'Medulloblastoma, classic': 4,
  'Medulloblastoma, desmoplastic/nodular': 4,
  'Medulloblastoma with extensive nodularity': 4,
  'Medulloblastoma, large cell / anaplastic': 4,
  'Medulloblastoma, histologically defined': 4,
  'Atypical teratoid/rhabdoid tumour': 4,
  'Embryonal tumour with multilayered rosettes': 4,
  'CNS neuroblastoma, FOXR2-activated': 4,
  'Pineocytoma': 1,
  'Pineoblastoma': 4,
  'Schwannoma': 1,
  'Neurofibroma': 1,
  'Perineurioma': 1,
  'Haemangioblastoma': 1,
  'Adamantinomatous craniopharyngioma': 1,
  'Papillary craniopharyngioma': 1,
  'Pituicytoma': 1,
  'Granular cell tumour of the sellar region': 1,
  'Spindle cell oncocytoma': 1,
});

// ---------- small pure value readers ----------

const str = (x) => String(x ?? '').trim();
const arr = (x) => (Array.isArray(x) ? x.filter(Boolean) : (x !== undefined && x !== null && x !== '' ? [x] : []));
const num = (x) => {
  if (x === undefined || x === null || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
const isDone = (x) => {
  const s = str(x);
  return !!s && s !== NP && s !== CBD;
};

export function canonicalFamily(rawFamily) {
  const f = str(rawFamily);
  if (LEGACY_EMBRYONAL_FAMILIES.includes(f)) return 'Embryonal tumours and medulloblastomas';
  return f;
}

export function getCompartment(siteRaw) {
  const s = str(siteRaw);
  if (!s) return 'Unspecified';
  if (/^(Thalamus|Brainstem|Basal ganglia|Third ventricle|Corpus callosum)/i.test(s)) return 'Midline';
  if (/^(Cerebellum|Fourth ventricle|Posterior fossa|Cerebellopontine angle)/i.test(s)) return 'Posterior fossa';
  if (/^(Spinal cord|Cauda equina)/i.test(s)) return 'Spinal';
  if (/^Pineal/i.test(s)) return 'Pineal';
  if (/^(Sellar|Suprasellar)/i.test(s)) return 'Sellar';
  if (/^(Sphenoidal ridge|Convexity dura|Falx|Sphenoid wing)/i.test(s)) return 'Dural';
  return 'Supratentorial';
}

/** Normalise both new first-class IHC fields and legacy `ihc` / `epIhc` multiselects. */
export function readIhcProfile(v = {}) {
  const legacyIhc = arr(v.ihc);
  const legacyEp = arr(v.epIhc);
  const other = str(v.ihcOther);

  const gfap = isDone(v.gfapIhc)
    ? v.gfapIhc
    : (legacyIhc.includes('GFAP positive') ? 'Positive' : (legacyIhc.includes('GFAP negative') ? 'Negative' : NP));
  const olig2 = isDone(v.olig2Ihc)
    ? v.olig2Ihc
    : (legacyIhc.includes('OLIG2 positive') ? 'Positive' : (legacyIhc.includes('OLIG2 negative') ? 'Negative' : NP));
  const idh1R132H = str(v.idh1R132H) || NP;
  const atrx = str(v.atrx) || NP;
  const p53 = str(v.p53) || NP;
  const h3k27m = isDone(v.h3k27m)
    ? v.h3k27m
    : (/H3\s*K27M\s*positive/i.test(other) ? 'Positive' : NP);
  const h3k27me3 = isDone(v.h3k27me3)
    ? v.h3k27me3
    : (/H3\s*K27.*loss/i.test(other) ? 'Loss of nuclear expression' : NP);
  const h3g34 = str(v.h3g34w) || NP;
  const brafV600e = isDone(v.brafV600eIhc)
    ? v.brafV600eIhc
    : (v.braf === 'Detected' ? 'Positive' : NP);
  const cd34 = isDone(v.cd34Ihc)
    ? v.cd34Ihc
    : (legacyIhc.includes('CD34 positive') ? 'Extravascular / ramified positive' : NP);
  const synaptophysin = isDone(v.synaptophysinIhc)
    ? v.synaptophysinIhc
    : (legacyIhc.includes('Synaptophysin positive') ? 'Positive' : (legacyIhc.includes('Synaptophysin negative') ? 'Negative' : NP));
  const neun = isDone(v.neunIhc)
    ? v.neunIhc
    : (legacyIhc.includes('NeuN positive') ? 'Positive' : NP);
  const ema = isDone(v.emaIhc)
    ? v.emaIhc
    : (legacyIhc.includes('EMA positive with dot-like staining') ? 'Dot-like / ring-like paranuclear positive' : NP);
  const ezhip = str(v.ezhip) || NP;
  const l1cam = isDone(v.l1camIhc)
    ? v.l1camIhc
    : (legacyEp.includes('L1CAM positive (strong diffuse)') && legacyEp.includes('p65 nuclear expression')
      ? 'L1CAM and nuclear p65 positive'
      : (legacyEp.includes('L1CAM positive (strong diffuse)') ? 'L1CAM strong diffuse positive'
        : (legacyEp.includes('L1CAM negative') ? 'Negative' : NP)));
  const hoxb13 = isDone(v.hoxb13Ihc)
    ? v.hoxb13Ihc
    : (legacyEp.includes('HOXB13 positive') ? 'Nuclear positive' : (legacyEp.includes('HOXB13 negative') ? 'Negative' : NP));
  const ini1 = isDone(v.ini1Ihc)
    ? v.ini1Ihc
    : (legacyIhc.includes('INI1 lost') ? 'Loss of nuclear expression' : (legacyIhc.includes('INI1 retained') ? 'Retained nuclear expression' : NP));
  const brg1 = str(v.brg1Ihc) || NP;
  const betaCatenin = str(v.betaCateninIhc) || NP;
  const gab1 = str(v.gab1Ihc) || NP;
  const yap1Ihc = str(v.yap1Ihc) || NP;
  const lin28a = str(v.lin28aIhc) || NP;

  return {
    gfap, olig2, idh1R132H, atrx, p53,
    h3k27m, h3k27me3, h3g34,
    brafV600e, cd34, synaptophysin, neun,
    ema, ezhip, l1cam, hoxb13,
    ini1, brg1, betaCatenin, gab1, yap1Ihc, lin28a,
    mmr: str(v.mmr) || NP,
    ki67: num(v.ki67),
    other,
    legacyIhc,
  };
}

export function hasMvp(v = {}) {
  return v.mvp === 'Present' || arr(v.features).includes('Microvascular proliferation');
}

export function hasNecrosis(v = {}) {
  if (v.necrosis && v.necrosis !== 'Not identified' && v.necrosis !== 'Absent') return true;
  const f = arr(v.features);
  return f.includes('Necrosis with pseudopalisading') || f.includes('Necrosis without pseudopalisading');
}

export function isP53MutantPattern(p53Val) {
  const s = str(p53Val);
  return /^Abnormal/i.test(s) || /overexpression|null|cytoplasmic/i.test(s);
}

export function isPreliminaryMode(v = {}) {
  return v.signoutStage === SIGNOUT_PRELIM || v.molStatus === 'Sent, result pending' || v.grade === 'Pending' || /^Pending/.test(str(v.dxQualifier));
}

/** Read any explicit or legacy entity selection made in Group 5 / Layer 1. */
export function explicitChosenEntity(v = {}) {
  const typed = str(v.dxOther).replace(/\.+$/, '');
  const rawFam = str(v.dxFamily);
  if (rawFam === 'Other / not listed') return typed;

  // Check canonical family field first, then legacy embryonal fields; if rawFam is blank, scan all entity fields
  const canonFam = canonicalFamily(rawFam);
  const candidateFields = [];
  if (rawFam) {
    if (FAMILY_ENTITY_FIELD[rawFam]) candidateFields.push(FAMILY_ENTITY_FIELD[rawFam]);
    if (FAMILY_ENTITY_FIELD[canonFam] && !candidateFields.includes(FAMILY_ENTITY_FIELD[canonFam])) {
      candidateFields.push(FAMILY_ENTITY_FIELD[canonFam]);
    }
    if (canonFam === 'Embryonal tumours and medulloblastomas') {
      candidateFields.push('dxEmbryonal', 'dxMedMol', 'dxMedHist', 'dxEmbryonalLegacy');
    }
  } else {
    for (const fam of CORE_FAMILIES) {
      const fid = FAMILY_ENTITY_FIELD[fam];
      if (fid && !candidateFields.includes(fid)) candidateFields.push(fid);
    }
    candidateFields.push('dxMedMol', 'dxMedHist', 'dxEmbryonalLegacy');
  }

  for (const fid of candidateFields) {
    const val = str(v[fid]);
    if (!val || /^Auto-derive/i.test(val)) continue;
    if (/^Other entity/i.test(val)) return typed;
    return val;
  }
  return typed;
}

/** Derive Layer 2 Histopathological classification from H&E pattern, grading features, and entity. */
export function deriveHistClass(v = {}, effectiveEntity = '') {
  const explicit = str(v.histClass);
  if (explicit && explicit !== 'From the findings') {
    if (explicit === 'Other (specify)') return str(v.histClassOther).replace(/\.+$/, '') || 'Other';
    return explicit;
  }

  const pat = str(v.pattern);
  const mvpOrNec = hasMvp(v) || hasNecrosis(v);
  const mit = num(v.mitoses);

  if (pat) {
    if (/^Gemistocytic/i.test(pat)) return 'Gemistocytic astrocytoma';
    if (/^Giant cell glioblastoma/i.test(pat)) return 'Giant cell glioblastoma';
    if (/^Gliosarcoma/i.test(pat)) return 'Gliosarcoma';
    if (/^High-grade pleomorphic/i.test(pat)) return 'Glioblastoma';
    if (/^Diffuse fibrillary astrocytic/i.test(pat)) {
      if (mvpOrNec) return 'Glioblastoma';
      if (mit !== null && mit >= 3) return 'Anaplastic astrocytoma';
      return 'Diffuse astrocytoma';
    }
    if (/^Oligodendroglial/i.test(pat)) {
      return (mvpOrNec || (mit !== null && mit >= 6)) ? 'Anaplastic oligodendroglioma' : 'Oligodendroglioma';
    }
    if (/^Biphasic piloid/i.test(pat)) return 'Pilocytic astrocytoma';
    if (/^Pilomyxoid/i.test(pat)) return 'Pilomyxoid astrocytoma';
    if (/^Pleomorphic xanthoastrocytic/i.test(pat)) {
      return (mit !== null && mit >= 5) ? 'Anaplastic pleomorphic xanthoastrocytoma' : 'Pleomorphic xanthoastrocytoma';
    }
    if (/^Glioneuronal/i.test(pat)) return effectiveEntity || 'Glioneuronal tumour';
    if (/^Myxopapillary/i.test(pat)) return 'Myxopapillary ependymoma';
    if (/^Subependymal/i.test(pat)) return 'Subependymoma';
    if (/^Ependymal/i.test(pat)) return 'Ependymoma';
    if (/^Choroid plexus/i.test(pat)) return effectiveEntity || 'Choroid plexus papilloma';
    if (/desmoplastic/i.test(pat)) return 'Medulloblastoma, desmoplastic/nodular';
    if (/extensive nodularity/i.test(pat)) return 'Medulloblastoma with extensive nodularity';
    if (/large cell/i.test(pat)) return 'Medulloblastoma, large cell / anaplastic';
    if (/classic/i.test(pat)) return 'Medulloblastoma, classic';
    if (/rhabdoid/i.test(pat)) return 'Atypical teratoid/rhabdoid tumour';
    if (/multilayered rosettes/i.test(pat)) return 'Embryonal tumour with multilayered rosettes';
    if (/^Pineal/i.test(pat)) return effectiveEntity || 'Pineal parenchymal tumour';
  }

  // Fallback inference from effectiveEntity
  const e = str(effectiveEntity);
  if (!e) return '';
  if (e === 'Glioblastoma, IDH-wildtype') return 'Glioblastoma';
  if (e === 'Astrocytoma, IDH-mutant') {
    if (mvpOrNec) return 'Glioblastoma';
    if (mit !== null && mit >= 3) return 'Anaplastic astrocytoma';
    return 'Diffuse astrocytoma';
  }
  if (/^Oligodendroglioma/i.test(e)) {
    return (mvpOrNec || (mit !== null && mit >= 6)) ? 'Anaplastic oligodendroglioma' : 'Oligodendroglioma';
  }
  if (/ependymoma/i.test(e)) {
    if (/Myxopapillary/i.test(e)) return 'Myxopapillary ependymoma';
    if (/Subependymoma/i.test(e)) return 'Subependymoma';
    return 'Ependymoma';
  }
  if (/Pilocytic astrocytoma/i.test(e)) return 'Pilocytic astrocytoma';
  if (/Pleomorphic xanthoastrocytoma/i.test(e)) {
    return (mit !== null && mit >= 5) ? 'Anaplastic pleomorphic xanthoastrocytoma' : 'Pleomorphic xanthoastrocytoma';
  }
  if (/Diffuse midline glioma|Diffuse hemispheric glioma|Diffuse paediatric-type/i.test(e)) return 'High-grade diffuse glioma';
  return e;
}

/** Propose numerical CNS WHO grade (1–4) from entity + recorded histological & molecular findings. */
export function proposeGradeForEntity(v = {}, entityName = '') {
  const e = str(entityName);
  if (!e) return null;
  if (UNGRADED_ENTITIES.has(e)) return null;
  if (FIXED_ENTITY_GRADE[e]) return FIXED_ENTITY_GRADE[e];

  const mvp = hasMvp(v);
  const nec = hasNecrosis(v);
  const mit = num(v.mitoses);
  const homodel = v.cdkn2a === 'Homozygous deletion detected';

  if (e === 'Astrocytoma, IDH-mutant') {
    if (mvp || nec || homodel || v.pdgfra === 'Amplified') return 4;
    if ((mit !== null && mit >= 3) || arr(v.molHigher).length > 0) return 3;
    return 2;
  }
  if (e === 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted') {
    if (mvp || nec || (mit !== null && mit >= 6)) return 3;
    return 2;
  }
  if (e === 'Pleomorphic xanthoastrocytoma') {
    return (mit !== null && mit >= 5) ? 3 : 2;
  }
  if (e === 'Spinal ependymoma, MYCN-amplified') {
    return (mvp || (mit !== null && mit >= 5)) ? 3 : 3;
  }
  if (/ependymoma/i.test(e)) {
    return (mvp || (mit !== null && mit >= 5)) ? 3 : 2;
  }
  if (e === 'Pineal parenchymal tumour of intermediate differentiation' || e === 'Papillary tumour of the pineal region') {
    return (nec || (mit !== null && mit >= 5)) ? 3 : 2;
  }
  if (e === 'Meningioma') {
    const mgMit = num(v.mgMitoses);
    const mgSoft = arr(v.mgAtypical);
    const mgMol = arr(v.mgMolecular);
    const sub = str(v.mgSubtype);
    if ((mgMit !== null && mgMit >= 20) || v.mgAnaplasia === 'Present' || sub === 'Anaplastic'
      || mgMol.includes('TERT promoter mutation detected') || mgMol.includes('CDKN2A/B homozygous deletion detected')) return 3;
    if ((mgMit !== null && mgMit >= 4) || v.mgBrain === 'Present' || mgSoft.length >= 3
      || ['Chordoid', 'Clear cell', 'Atypical'].includes(sub)) return 2;
    return 1;
  }
  return null;
}

// ---------- Core Findings-First Derivation + Layout B Funnel & Discriminator Matrix ----------

export function deriveCnsTumour(v = {}) {
  const rawFamily = str(v.dxFamily);
  const family = canonicalFamily(rawFamily);
  const compartment = getCompartment(v.site);
  const age = num(v.patientAge);
  const mit = num(v.mitoses);
  const mvp = hasMvp(v);
  const nec = hasNecrosis(v);
  const mvpOrNec = mvp || nec;
  const prelim = isPreliminaryMode(v);
  const ihc = readIhcProfile(v);
  const explicitEntity = explicitChosenEntity(v);
  const handoff = HANDOFF_FAMILIES[rawFamily] || null;

  const funnelSteps = [];
  const recommendedIhc = [];
  const recommendedMol = [];
  let nextTest = '';
  let derivedEntity = '';
  let derivationBasis = '';

  const pushIhc = (...names) => {
    for (const n of names) if (n && !recommendedIhc.includes(n)) recommendedIhc.push(n);
  };
  const pushMol = (...names) => {
    for (const n of names) if (n && !recommendedMol.includes(n)) recommendedMol.push(n);
  };

  // Step 1: Compartment & Age Context
  const siteDone = !!str(v.site);
  funnelSteps.push({
    id: 'context',
    title: '1. Anatomical Compartment & Patient Age',
    state: siteDone ? 'settled' : 'next',
    summary: siteDone
      ? `${compartment} (${[str(v.side), str(v.site)].filter(Boolean).join(' ')})${age !== null ? ` · ${age} yrs` : ' · Age not entered'}`
      : 'Select tumour site (and optional patient age)',
    rule: 'Compartment gates midline H3 K27 testing and ependymal molecular classification (supratentorial vs posterior fossa vs spinal). Patient age gates <55 IDH1/2 sequencing and <40 molecular GBM rules.',
    source: SRC.funnel,
    quickField: 'site',
    atlasTarget: null,
  });

  if (handoff) {
    const legacyEntity = explicitEntity || (rawFamily === 'Mesenchymal tumours involving the CNS' ? 'Meningioma' : '');
    const propG = proposeGradeForEntity(v, legacyEntity);
    return finishDerivation(v, {
      rawFamily,
      family,
      compartment,
      handoff,
      ihc,
      derivedEntity: legacyEntity,
      explicitEntity,
      derivationBasis: `Dedicated template available (${handoff.label})`,
      proposedGrade: propG,
      funnelSteps,
      discriminatorCards: [],
      nextTest: `Switch part to ${handoff.label}`,
      recommendedIhc: [],
      recommendedMol: [],
    });
  }

  // Detect whether any biomarker/entity clue exists even before dxFamily is picked
  const idhMutSignal = ihc.idh1R132H === 'Positive'
    || (v.idhSeq === 'Mutation detected (specify)')
    || (v.molStatus === 'Reported' && v.idhBranch === 'IDH-mutant' && ihc.idh1R132H !== 'Negative');
  const h3k27Signal = ihc.h3k27m === 'Positive' || v.h3seq === 'H3 K27M detected';
  const h3g34Signal = ihc.h3g34 === 'Positive' || v.h3seq === 'H3 G34R/V detected';

  const activeFamily = family || (
    h3k27Signal || h3g34Signal ? 'Paediatric-type diffuse high-grade gliomas'
      : (idhMutSignal ? 'Adult-type diffuse gliomas' : '')
  );

  if (!activeFamily && !explicitEntity) {
    funnelSteps.push({
      id: 'family',
      title: '2. Working WHO CNS5 Tumour Family & H&E Pattern',
      state: 'next',
      summary: 'Select working neuroepithelial family on H&E',
      rule: 'Choosing a working family progressive-filters the QMH IHC and Layer 4 molecular panels so unrelated markers remain hidden.',
      source: SRC.cns5,
      quickField: 'dxFamily',
      atlasTarget: { fieldId: 'dxFamily', groupHeading: '' },
    });
    return finishDerivation(v, {
      rawFamily,
      family: '',
      compartment,
      handoff: null,
      ihc,
      derivedEntity: '',
      explicitEntity: '',
      derivationBasis: 'Awaiting H&E / IHC findings',
      proposedGrade: null,
      funnelSteps,
      discriminatorCards: buildDiscriminatorCards('', v, ihc, compartment),
      nextTest: 'Select working WHO CNS5 family & H&E pattern',
      recommendedIhc: [],
      recommendedMol: [],
    });
  }

  // ---------- BRANCH A: ADULT & PAEDIATRIC DIFFUSE GLIOMAS ----------
  if (activeFamily === 'Adult-type diffuse gliomas' || activeFamily === 'Paediatric-type diffuse high-grade gliomas') {
    const idhSeqWt = v.idhSeq === 'No mutation detected';
    const idhR132hNeg = ihc.idh1R132H === 'Negative';
    const idhNeedsSeq = idhR132hNeg && !idhSeqWt && !idhMutSignal && (age === null || age < 55) && !h3k27Signal && !h3g34Signal;

    // 1. Histone H3-altered check (midline or hemispheric G34)
    if (h3k27Signal || (compartment === 'Midline' && ihc.h3k27me3 === 'Loss of nuclear expression' && !idhMutSignal && (ihc.ezhip === 'Overexpressed (strong diffuse nuclear staining)' || activeFamily === 'Paediatric-type diffuse high-grade gliomas'))) {
      derivedEntity = 'Diffuse midline glioma, H3 K27-altered';
      derivationBasis = 'Midline diffuse glioma + H3 K27M / H3 K27me3 loss';
      funnelSteps.push({
        id: 'h3_gate',
        title: '2. Midline Histone H3 K27 Gate',
        state: 'settled',
        summary: 'Diffuse midline glioma, H3 K27-altered (CNS WHO grade 4)',
        rule: 'Diffuse midline glioma with loss of nuclear H3 K27me3 plus H3 p.K28M (K27M), EZHIP overexpression, or EGFR alteration defines DMG, H3 K27-altered (grade 4 regardless of mitotic/necrotic count).',
        source: SRC.essential,
        quickField: 'h3k27m',
        atlasTarget: { fieldId: 'h3k27me3', groupHeading: '' },
      });
    } else if (h3g34Signal) {
      derivedEntity = 'Diffuse hemispheric glioma, H3 G34-mutant';
      derivationBasis = 'Hemispheric diffuse glioma + H3 G34R/V positive (OLIG2 typically negative)';
      funnelSteps.push({
        id: 'h3_gate',
        title: '2. Hemispheric Histone H3 G34 Gate',
        state: 'settled',
        summary: 'Diffuse hemispheric glioma, H3 G34-mutant (CNS WHO grade 4)',
        rule: 'H3.3 p.G35R/V (G34R/V) in a cerebral hemispheric IDH-wildtype glioma defines DHG, H3 G34-mutant (often OLIG2-negative with ATRX loss and p53 overexpression).',
        source: SRC.essential,
        quickField: 'h3g34w',
        atlasTarget: { fieldId: 'dxFamily', groupHeading: 'Adult-type diffuse gliomas' },
      });
    } else if (idhMutSignal) {
      // 2. IDH-mutant diffuse glioma branch
      funnelSteps.push({
        id: 'idh_gate',
        title: '2. IDH Lineage Gate',
        state: 'settled',
        summary: `IDH-mutant (${ihc.idh1R132H === 'Positive' ? 'IDH1 R132H IHC positive' : (str(v.idhSeqDetail) || 'IDH1/2 mutation detected')})`,
        rule: 'IDH1 or IDH2 mutation places the tumour on the IDH-mutant diffuse glioma pathway (Astrocytoma vs Oligodendroglioma).',
        source: SRC.capAmp,
        quickField: 'idh1R132H',
        atlasTarget: { fieldId: 'idh1R132H', groupHeading: '' },
      });

      const codelPos = v.codel === '1p/19q codeletion detected';
      const codelNeg = v.codel === 'No deletion detected' || v.codel === '1p deletion only' || v.codel === '19q deletion only';
      const atrxLost = ihc.atrx === 'Loss of nuclear expression';
      const p53Mut = isP53MutantPattern(ihc.p53);
      const astroBySurrogate = atrxLost || (p53Mut && !codelPos && v.codel !== NP ? true : atrxLost);

      if (codelPos) {
        derivedEntity = 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted';
        derivationBasis = 'IDH-mutant + whole-arm 1p/19q codeletion';
        funnelSteps.push({
          id: 'codel_gate',
          title: '3. 1p/19q & ATRX / p53 Lineage Gate',
          state: 'settled',
          summary: '1p/19q codeletion detected → Oligodendroglioma (grades 2–3)',
          rule: 'Combined whole-arm 1p and 19q deletion with IDH1/2 mutation defines Oligodendroglioma.',
          source: SRC.cns5,
          quickField: 'codel',
          atlasTarget: { fieldId: 'codel', groupHeading: '' },
        });
        funnelSteps.push({
          id: 'oligo_grade',
          title: '4. Oligodendroglioma Grading Gate (Grades 2–3)',
          state: 'settled',
          summary: (mvpOrNec || (mit !== null && mit >= 6))
            ? 'CNS WHO grade 3 (MVP, necrosis, or brisk mitoses)'
            : 'CNS WHO grade 2 (no MVP or necrosis; low mitotic activity)',
          rule: 'Microvascular proliferation, necrosis, or elevated mitotic activity (≥6 per 10 HPF) supports CNS WHO grade 3.',
          source: SRC.cns5,
          quickField: 'mitoses',
          atlasTarget: { fieldId: 'dxAdult', groupHeading: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted (grades 2–3)' },
        });
      } else if (astroBySurrogate || codelNeg) {
        derivedEntity = 'Astrocytoma, IDH-mutant';
        funnelSteps.push({
          id: 'codel_gate',
          title: '3. ATRX / p53 / 1p19q Lineage Gate (cIMPACT-NOW Update 2)',
          state: 'settled',
          summary: atrxLost
            ? 'Loss of nuclear ATRX → Astrocytoma settled without 1p/19q FISH'
            : '1p/19q non-codeleted → Astrocytoma, IDH-mutant',
          rule: 'cIMPACT-NOW Update 2 & WHO CNS5: An IDH-mutant diffuse glioma with loss of nuclear ATRX (internal endothelial control positive) and/or diffuse p53 overexpression can be diagnosed as Astrocytoma, IDH-mutant without 1p/19q testing.',
          source: SRC.u2,
          quickField: 'atrx',
          atlasTarget: { fieldId: 'atrx', groupHeading: '' },
        });

        const homodel = v.cdkn2a === 'Homozygous deletion detected';
        const cdkn2aDone = isDone(v.cdkn2a);
        if (mvpOrNec || homodel || v.pdgfra === 'Amplified') {
          derivationBasis = homodel && !mvpOrNec
            ? 'IDH-mutant astrocytoma + CDKN2A/B homozygous deletion (molecular Grade 4)'
            : 'IDH-mutant astrocytoma + Grade 4 histological/molecular criteria';
          funnelSteps.push({
            id: 'astro_grade',
            title: '4. Astrocytoma Grading Gate (Grades 2–4)',
            state: 'settled',
            summary: `CNS WHO grade 4 (${homodel ? 'CDKN2A/B homozygous deletion' : (v.pdgfra === 'Amplified' ? 'PDGFRA amplification' : 'MVP / necrosis')})`,
            rule: 'Microvascular proliferation, necrosis, OR homozygous CDKN2A/B deletion establishes CNS WHO grade 4 in IDH-mutant astrocytoma.',
            source: SRC.u9,
            quickField: 'cdkn2a',
            atlasTarget: { fieldId: 'cdkn2a', groupHeading: '' },
          });
        } else if (!cdkn2aDone) {
          nextTest = 'CDKN2A/B (9p21) homozygous deletion FISH (to exclude molecular Grade 4)';
          pushMol('CDKN2A/B FISH');
          derivationBasis = 'IDH-mutant astrocytoma (CDKN2A/B FISH recommended before finalising Grade 2/3)';
          funnelSteps.push({
            id: 'astro_grade',
            title: '4. Astrocytoma Grading Gate (CDKN2A/B FISH)',
            state: 'next',
            summary: `Histologically Grade ${(mit !== null && mit >= 3) ? 3 : 2} — CDKN2A/B copy-number not yet recorded`,
            rule: 'Without MVP or necrosis, homozygous CDKN2A/B deletion must be excluded before finalising CNS WHO grade 2 or 3.',
            source: SRC.cns5,
            quickField: 'cdkn2a',
            atlasTarget: { fieldId: 'cdkn2a', groupHeading: '' },
          });
        } else {
          const g = ((mit !== null && mit >= 3) || arr(v.molHigher).length > 0) ? 3 : 2;
          derivationBasis = `IDH-mutant astrocytoma · CDKN2A/B intact · Grade ${g}`;
          funnelSteps.push({
            id: 'astro_grade',
            title: '4. Astrocytoma Grading Gate (Grades 2–4)',
            state: 'settled',
            summary: `CNS WHO grade ${g} (CDKN2A/B intact, no MVP or necrosis)`,
            rule: '≥3 mitoses per 2.4 mm² (10 HPF) distinguishes Grade 3 from Grade 2 when MVP, necrosis, and CDKN2A/B homozygous deletion are absent.',
            source: SRC.u9,
            quickField: 'mitoses',
            atlasTarget: { fieldId: 'dxAdult', groupHeading: 'Astrocytoma, IDH-mutant (grades 2–4)' },
          });
        }
      } else {
        // IDH-mutant, ATRX retained or not done, 1p/19q not yet done
        derivedEntity = prelim ? 'Diffuse glioma, IDH-mutant' : 'Astrocytoma, IDH-mutant';
        if (ihc.atrx === NP) {
          nextTest = 'ATRX & p53 IHC (+ 1p/19q FISH if ATRX retained)';
          pushIhc('ATRX', 'p53');
        } else {
          nextTest = '1p/19q co-deletion FISH & CDKN2A/B FISH (ATRX is retained)';
          pushMol('1p/19q FISH', 'CDKN2A/B FISH');
        }
        derivationBasis = 'IDH-mutant with retained/pending ATRX — awaiting 1p/19q FISH';
        funnelSteps.push({
          id: 'codel_gate',
          title: '3. ATRX / 1p19q Lineage Gate',
          state: 'next',
          summary: ihc.atrx === NP ? 'Record ATRX & p53 IHC first' : 'ATRX retained — 1p/19q FISH required to separate Oligodendroglioma vs Astrocytoma',
          rule: 'Intact nuclear ATRX in an IDH-mutant diffuse glioma requires 1p/19q testing to establish or exclude Oligodendroglioma.',
          source: SRC.capAmp,
          quickField: ihc.atrx === NP ? 'atrx' : 'codel',
          atlasTarget: { fieldId: ihc.atrx === NP ? 'atrx' : 'codel', groupHeading: '' },
        });
      }
    } else if (ihc.idh1R132H === NP && v.idhSeq === NP && activeFamily === 'Adult-type diffuse gliomas') {
      // Nothing tested yet on Adult diffuse glioma
      nextTest = 'IDH1 R132H, ATRX, p53 & Ki-67 IHC panel';
      pushIhc('IDH1 R132H', 'ATRX', 'p53', 'Ki-67');
      if (compartment === 'Midline') pushIhc('H3 K27M', 'H3 K27me3');
      derivedEntity = prelim ? 'Diffuse glioma' : '';
      derivationBasis = 'Awaiting first-line IDH1 R132H / ATRX / p53 IHC';
      funnelSteps.push({
        id: 'idh_gate',
        title: '2. Rapid Glial Surrogate IHC Gate (IDH1 R132H / ATRX / p53)',
        state: 'next',
        summary: 'IDH1 R132H IHC not yet recorded',
        rule: 'IDH1 R132H is the primary branch gate for adult diffuse gliomas; add H3 K27M & H3 K27me3 for any midline tumour.',
        source: SRC.capAmp,
        quickField: 'idh1R132H',
        atlasTarget: { fieldId: 'idh1R132H', groupHeading: '' },
      });
    } else {
      // 3. IDH1 R132H Negative -> IDH-wildtype branch
      funnelSteps.push({
        id: 'idh_gate',
        title: '2. IDH-Wildtype & Age-55 Sequencing Gate',
        state: idhNeedsSeq ? 'next' : 'settled',
        summary: idhNeedsSeq
          ? `IDH1 R132H negative${age !== null ? ` at age ${age} (<55)` : ''} — IDH1/IDH2 sequencing recommended`
          : `IDH-wildtype established (${idhSeqWt ? 'IDH1/2 wild-type on sequencing' : 'IDH1 R132H negative ≥55 yrs'})`,
        rule: 'CAP-AMP / WHO CNS5: In patients <55 yrs (or without glioblastoma histology), negative IDH1 R132H IHC requires IDH1 codon 132 & IDH2 codon 172 sequencing to exclude non-canonical IDH mutations.',
        source: SRC.capAmp,
        quickField: idhNeedsSeq ? 'idhSeq' : 'idh1R132H',
        atlasTarget: { fieldId: 'idh1R132H', groupHeading: '' },
      });
      if (idhNeedsSeq) {
        nextTest = 'IDH1/IDH2 sequencing / PCR (patient <55 yrs with R132H−)';
        pushMol('IDH1/2 PCR');
      }
      if (compartment === 'Midline' && ihc.h3k27m === NP && ihc.h3k27me3 === NP) {
        pushIhc('H3 K27M', 'H3 K27me3');
        if (!nextTest) nextTest = 'H3 K27M & H3 K27me3 IHC (midline diffuse IDH-wildtype glioma)';
      }

      const tertMut = v.tert === 'Mutation detected (specify)';
      const egfrAmp = v.egfr === 'Amplified';
      const chr710Pos = v.chr710 === 'Combined gain of chromosome 7 and loss of chromosome 10';
      const hasMolGbm = tertMut || egfrAmp || chr710Pos;

      if (activeFamily === 'Paediatric-type diffuse high-grade gliomas' && !hasMolGbm && (age !== null && age < 25)) {
        derivedEntity = age <= 1 ? 'Infant-type hemispheric glioma' : 'Diffuse paediatric-type high-grade glioma, H3-wildtype and IDH-wildtype';
        derivationBasis = 'Paediatric/young H3-wildtype & IDH-wildtype high-grade glioma';
        if (v.methylation !== 'Reported') {
          if (!nextTest) nextTest = 'DNA methylation profiling / RTK fusion NGS (PDGFRA / MYCN / EGFR / ALK / NTRK / ROS1)';
          pushMol('RTK fusion NGS / Methylation');
        }
        funnelSteps.push({
          id: 'paed_hgg_gate',
          title: '3. Paediatric H3-Wildtype / IDH-Wildtype Gate (cIMPACT-NOW Update 11)',
          state: v.methylation === 'Reported' ? 'settled' : 'next',
          summary: derivedEntity,
          rule: 'Confirm H3/IDH wild-type status, check MMR in young patients, and consider RTK fusion panel (infant-type) or DNA methylation profiling.',
          source: SRC.u11,
          quickField: 'methylation',
          atlasTarget: { fieldId: 'dxFamily', groupHeading: 'Adult-type diffuse gliomas' },
        });
      } else if (mvpOrNec || hasMolGbm) {
        derivedEntity = 'Glioblastoma, IDH-wildtype';
        const molTags = [
          tertMut ? 'TERT promoter mut' : '',
          egfrAmp ? 'EGFR amp' : '',
          chr710Pos ? '+7/−10' : '',
        ].filter(Boolean);
        derivationBasis = mvpOrNec
          ? `Histological GBM (MVP / necrosis)${molTags.length ? ` + ${molTags.join(', ')}` : ''}`
          : `Molecular GBM (${molTags.join(' + ')}, WHO CNS5 / cIMPACT-NOW 3)`;
        funnelSteps.push({
          id: 'gbm_gate',
          title: '3. Glioblastoma Histological & Molecular Gate (TERT / EGFR / +7−10)',
          state: 'settled',
          summary: mvpOrNec
            ? 'MVP / necrosis present → Glioblastoma, IDH-wildtype (CNS WHO grade 4)'
            : `Molecular GBM criteria met (${molTags.join(', ')}) → CNS WHO grade 4`,
          rule: 'In an IDH-wildtype diffuse astrocytic glioma in adults, microvascular proliferation, necrosis, TERT promoter mutation, EGFR amplification, OR combined +7/−10 establishes Glioblastoma (grade 4).',
          source: SRC.u3,
          quickField: mvpOrNec ? 'mvp' : 'tert',
          atlasTarget: { fieldId: 'features', groupHeading: 'Microvascular proliferation & pseudopalisading necrosis' },
        });
        if (!isDone(v.mgmt) && v.mgmt !== 'Requested, result pending') {
          if (!nextTest) nextTest = 'MGMT promoter methylation PCR (predictive for temozolomide)';
          pushMol('MGMT methylation PCR');
        }
      } else {
        derivedEntity = prelim ? 'Diffuse astrocytic glioma, IDH-wildtype' : 'Glioblastoma, IDH-wildtype';
        derivationBasis = 'IDH-wildtype diffuse astrocytic glioma without MVP/necrosis — molecular GBM panel required';
        if (!nextTest) nextTest = 'TERT promoter PCR, EGFR amplification & Chr +7/−10 FISH';
        pushMol('TERT promoter PCR', 'EGFR / +7-10 FISH', 'MGMT methylation PCR');
        funnelSteps.push({
          id: 'gbm_gate',
          title: '3. Molecular Glioblastoma Gate (No MVP or Necrosis on H&E)',
          state: 'next',
          summary: 'No MVP/necrosis — test TERT promoter, EGFR amplification & +7/−10',
          rule: 'Histologically lower-grade IDH-wildtype diffuse astrocytic gliomas require TERT promoter, EGFR, and +7/−10 testing to establish or exclude molecular Glioblastoma.',
          source: SRC.u3,
          quickField: 'tert',
          atlasTarget: { fieldId: 'dxAdult', groupHeading: 'Glioblastoma, IDH-wildtype (CNS WHO grade 4)' },
        });
      }
    }
  }

  // ---------- BRANCH B: PAEDIATRIC LGG / CIRCUMSCRIBED ASTROCYTIC / GLIONEURONAL ----------
  else if (
    activeFamily === 'Circumscribed astrocytic gliomas'
    || activeFamily === 'Paediatric-type diffuse low-grade gliomas'
    || activeFamily === 'Glioneuronal and neuronal tumours'
  ) {
    const brafFus = /fusion detected/i.test(str(v.brafFusion)) && !/^No\b/i.test(str(v.brafFusion));
    const brafV600 = ihc.brafV600e === 'Positive' || v.braf === 'Detected';
    const homodel = v.cdkn2a === 'Homozygous deletion detected';
    const atrxLost = ihc.atrx === 'Loss of nuclear expression';
    const pat = str(v.pattern);

    if (activeFamily === 'Circumscribed astrocytic gliomas') {
      if ((atrxLost && homodel) || /HGAP|piloid features/i.test(str(v.methClass))) {
        derivedEntity = 'High-grade astrocytoma with piloid features';
        derivationBasis = 'Piloid astrocytic tumour + ATRX loss / CDKN2A/B homodel / HGAP methylation';
      } else if (/Pleomorphic xanthoastrocytic/i.test(pat) || (brafV600 && homodel)) {
        derivedEntity = 'Pleomorphic xanthoastrocytoma';
        derivationBasis = 'PXA morphology + BRAF V600E / CDKN2A/B deletion';
      } else if (/MN1/i.test(str(v.mapkOther))) {
        derivedEntity = 'Astroblastoma, MN1-altered';
        derivationBasis = 'MN1 rearrangement';
      } else {
        derivedEntity = 'Pilocytic astrocytoma';
        derivationBasis = brafFus ? 'Piloid morphology + KIAA1549::BRAF fusion' : 'Circumscribed piloid morphology';
      }
      funnelSteps.push({
        id: 'circ_gate',
        title: '2. Circumscribed MAPK, ATRX & CDKN2A/B Gate',
        state: (brafFus || brafV600 || isDone(v.cdkn2a)) ? 'settled' : 'next',
        summary: derivedEntity,
        rule: 'KIAA1549::BRAF supports Pilocytic astrocytoma (grade 1); BRAF V600E + CDKN2A/B deletion supports PXA (grade 2, or grade 3 if ≥5 mitoses/10 HPF); ATRX loss + CDKN2A/B deletion prompts methylation for HGAP (grade 3).',
        source: SRC.essential,
        quickField: 'brafV600eIhc',
        atlasTarget: { fieldId: 'dxCircumscribed', groupHeading: '' },
      });
    } else if (activeFamily === 'Paediatric-type diffuse low-grade gliomas') {
      if (/MYB/i.test(str(v.mapkOther))) {
        derivedEntity = 'Diffuse astrocytoma, MYB- or MYBL1-altered';
        derivationBasis = 'MYB / MYBL1 alteration';
      } else if (ihc.cd34.includes('Extravascular') && (brafV600 || /FGFR/i.test(str(v.mapkOther)))) {
        derivedEntity = 'Polymorphous low-grade neuroepithelial tumour of the young';
        derivationBasis = 'Diffuse strong extravascular CD34 + MAPK alteration (PLNTY)';
      } else {
        derivedEntity = 'Diffuse low-grade glioma, MAPK pathway-altered';
        derivationBasis = 'IDH/H3-wildtype diffuse LGG — MAPK/MYB fusion panel recommended';
        if (!brafV600 && !brafFus && !str(v.mapkOther)) {
          nextTest = 'BRAF V600E IHC + RNA fusion panel (BRAF / FGFR1 / MYB / MYBL1)';
          pushIhc('BRAF V600E', 'CD34');
          pushMol('MAPK / MYB fusion panel');
        }
      }
      funnelSteps.push({
        id: 'plgg_gate',
        title: '2. Paediatric Diffuse LGG (CD34 & MYB / FGFR1 / BRAF Gate)',
        state: nextTest ? 'next' : 'settled',
        summary: derivedEntity,
        rule: 'Confirm IDH1/2 and H3 wild-type status; extravascular CD34 + BRAF/FGFR2-3 points to PLNTY; angiocentric EMA-dot/MYB::QKI points to Angiocentric glioma.',
        source: SRC.cns5,
        quickField: 'cd34Ihc',
        atlasTarget: { fieldId: 'dxFamily', groupHeading: 'Circumscribed astrocytic & choroid plexus tumours' },
      });
    } else {
      // Glioneuronal and neuronal
      if (compartment === 'Supratentorial' && str(v.site) === 'Lateral ventricle' && ihc.synaptophysin === 'Positive') {
        derivedEntity = 'Central neurocytoma';
        derivationBasis = 'Intraventricular neurocytic tumour + Synaptophysin+';
      } else if (brafV600 || ihc.cd34.includes('Extravascular')) {
        derivedEntity = 'Ganglioglioma';
        derivationBasis = 'Glioneuronal neoplasm + BRAF V600E / extravascular CD34+';
      } else {
        derivedEntity = 'Ganglioglioma';
        derivationBasis = 'Glioneuronal family — use Matrix tab to compare all 14 WHO CNS5 entities';
      }
      funnelSteps.push({
        id: 'gn_gate',
        title: '2. Glioneuronal Synaptophysin / NeuN / CD34 / BRAF Gate',
        state: 'settled',
        summary: `${derivedEntity} (compare all glioneuronal entities in Matrix tab)`,
        rule: 'Pair neuronal markers (Synaptophysin, NeuN), extravascular CD34, OLIG2, and BRAF V600E / FGFR1 alterations.',
        source: SRC.cns5,
        quickField: 'synaptophysinIhc',
        atlasTarget: { fieldId: 'dxFamily', groupHeading: 'Circumscribed astrocytic & choroid plexus tumours' },
      });
    }
  }

  // ---------- BRANCH C: EPENDYMAL TUMOURS (Compartment-Driven) ----------
  else if (activeFamily === 'Ependymal tumours') {
    const pat = str(v.pattern);
    funnelSteps.push({
      id: 'ep_lineage',
      title: '2. Ependymal Lineage & Compartment Gate',
      state: 'settled',
      summary: `${compartment} · GFAP / dot-like EMA ependymal profile`,
      rule: 'WHO CNS5 classifies ependymomas by compartment (Supratentorial, Posterior Fossa, Spinal) + molecular group; "anaplastic ependymoma" is retired.',
      source: SRC.epAdaptr,
      quickField: 'emaIhc',
      atlasTarget: { fieldId: 'emaIhc', groupHeading: '' },
    });

    if (/^Subependymal/i.test(pat)) {
      derivedEntity = 'Subependymoma';
      derivationBasis = 'Subependymoma morphology (CNS WHO grade 1)';
    } else if (/^Myxopapillary/i.test(pat) || str(v.site) === 'Cauda equina' || ihc.hoxb13 === 'Nuclear positive') {
      derivedEntity = 'Myxopapillary ependymoma';
      derivationBasis = 'Myxopapillary morphology / cauda equina (CNS WHO grade 2 in WHO CNS5)';
    } else if (compartment === 'Posterior fossa') {
      const k27Lost = ihc.h3k27me3 === 'Loss of nuclear expression';
      const k27Ret = ihc.h3k27me3 === 'Retained nuclear expression';
      const ezhipPos = ihc.ezhip === 'Overexpressed (strong diffuse nuclear staining)';
      if (k27Lost || ezhipPos || /PFA|posterior fossa group A/i.test(str(v.methClass) + ' ' + str(v.molOthers))) {
        derivedEntity = 'Posterior fossa ependymoma, group PFA';
        derivationBasis = 'Posterior fossa + global nuclear H3 K27me3 loss / EZHIP+';
        funnelSteps.push({
          id: 'ep_pf_gate',
          title: '3. Posterior Fossa H3 K27me3 / EZHIP Gate (PFA vs PFB)',
          state: 'settled',
          summary: 'H3 K27me3 nuclear loss → Posterior fossa ependymoma, group PFA',
          rule: 'Global loss of nuclear H3 K27me3 (<80% positive tumour nuclei with positive endothelial control) establishes PFA ependymoma by IHC.',
          source: SRC.epAdaptr,
          quickField: 'h3k27me3',
          atlasTarget: { fieldId: 'h3k27me3', groupHeading: '' },
        });
      } else if (k27Ret) {
        const pfbMeth = /PFB|posterior fossa group B/i.test(str(v.methClass) + ' ' + str(v.molOthers));
        derivedEntity = pfbMeth ? 'Posterior fossa ependymoma, group PFB' : 'Posterior fossa ependymoma';
        derivationBasis = pfbMeth ? 'H3 K27me3 retained + methylation PFB' : 'H3 K27me3 retained (confirm PFB by methylation or qualify as NOS)';
        if (!pfbMeth) {
          nextTest = 'DNA methylation profiling (to confirm PFB vs NOS when H3 K27me3 is retained)';
          pushMol('DNA methylation profiling');
        }
        funnelSteps.push({
          id: 'ep_pf_gate',
          title: '3. Posterior Fossa H3 K27me3 Gate (Retained)',
          state: pfbMeth ? 'settled' : 'next',
          summary: pfbMeth ? 'Group PFB confirmed by methylation' : 'H3 K27me3 retained — methylation needed for PFB (otherwise NOS)',
          rule: 'AOSNP-ADAPTR: Retained H3 K27me3 alone does not definitively establish PFB without methylation profiling.',
          source: SRC.epAdaptr,
          quickField: 'h3k27me3',
          atlasTarget: { fieldId: 'dxEpendymal', groupHeading: '' },
        });
      } else {
        derivedEntity = 'Posterior fossa ependymoma';
        nextTest = 'H3 K27me3 & EMA IHC (first-line PFA discriminator)';
        pushIhc('H3 K27me3', 'EMA');
        derivationBasis = 'Posterior fossa ependymoma — awaiting H3 K27me3 IHC';
        funnelSteps.push({
          id: 'ep_pf_gate',
          title: '3. Posterior Fossa H3 K27me3 Gate',
          state: 'next',
          summary: 'H3 K27me3 IHC not yet recorded',
          rule: 'Perform H3 K27me3 IHC on every posterior fossa ependymoma.',
          source: SRC.epAdaptr,
          quickField: 'h3k27me3',
          atlasTarget: { fieldId: 'h3k27me3', groupHeading: '' },
        });
      }
    } else if (compartment === 'Spinal') {
      if (v.mycn === 'Amplified') {
        derivedEntity = 'Spinal ependymoma, MYCN-amplified';
        derivationBasis = 'Spinal ependymoma + MYCN amplification';
      } else {
        derivedEntity = 'Spinal ependymoma';
        derivationBasis = 'Spinal ependymoma';
        if ((mvpOrNec || (mit !== null && mit >= 5)) && v.mycn === NP) {
          nextTest = 'MYCN amplification FISH (high-grade spinal ependymoma)';
          pushMol('MYCN FISH');
        }
      }
      funnelSteps.push({
        id: 'ep_sp_gate',
        title: '3. Spinal Ependymoma MYCN & HOXB13 Gate',
        state: nextTest ? 'next' : 'settled',
        summary: derivedEntity,
        rule: 'MYCN-amplified spinal ependymomas carry aggressive behaviour; HOXB13 separates myxopapillary from conventional spinal ependymoma.',
        source: SRC.epAdaptr,
        quickField: 'mycn',
        atlasTarget: { fieldId: 'dxEpendymal', groupHeading: '' },
      });
    } else {
      // Supratentorial (or unspecified) ependymoma
      const zftaPos = /fusion detected/i.test(str(v.zfta)) && !/^No\b/i.test(str(v.zfta));
      const yap1Pos = /fusion detected/i.test(str(v.yap1)) && !/^No\b/i.test(str(v.yap1));
      if (zftaPos) {
        derivedEntity = 'Supratentorial ependymoma, ZFTA fusion-positive';
        derivationBasis = 'Supratentorial + ZFTA fusion confirmed';
      } else if (yap1Pos) {
        derivedEntity = 'Supratentorial ependymoma, YAP1 fusion-positive';
        derivationBasis = 'Supratentorial + YAP1 fusion confirmed';
      } else {
        derivedEntity = 'Supratentorial ependymoma';
        derivationBasis = ihc.l1cam.includes('positive')
          ? 'L1CAM/p65 surrogate positive — confirm ZFTA fusion by FISH/RNA'
          : 'Supratentorial ependymoma — ZFTA / YAP1 fusion testing recommended';
        nextTest = 'ZFTA & YAP1 fusion testing (FISH / RT-PCR / RNA fusion)';
        pushMol('ZFTA / YAP1 fusion');
      }
      funnelSteps.push({
        id: 'ep_st_gate',
        title: '3. Supratentorial ZFTA / YAP1 Fusion Gate',
        state: (zftaPos || yap1Pos) ? 'settled' : 'next',
        summary: derivedEntity,
        rule: 'ZFTA (commonly ZFTA::RELA; L1CAM+/nuclear p65+ surrogate) and YAP1 fusions define the two molecular supratentorial ependymoma types.',
        source: SRC.epAdaptr,
        quickField: 'zfta',
        atlasTarget: { fieldId: 'dxEpendymal', groupHeading: '' },
      });
    }
  }

  // ---------- BRANCH D: EMBRYONAL TUMOURS & MEDULLOBLASTOMAS ----------
  else if (activeFamily === 'Embryonal tumours and medulloblastomas') {
    const embMol = str(v.embryonalMol);
    if (ihc.ini1 === 'Loss of nuclear expression' || ihc.brg1 === 'Loss of nuclear expression' || /SMARCB1|SMARCA4/i.test(embMol)) {
      derivedEntity = 'Atypical teratoid/rhabdoid tumour';
      derivationBasis = ihc.brg1 === 'Loss of nuclear expression' ? 'SMARCA4 (BRG1) nuclear loss' : 'INI1 (SMARCB1) nuclear loss';
    } else if (/C19MC|ETMR/i.test(embMol) || ihc.lin28a.includes('LIN28A')) {
      derivedEntity = 'Embryonal tumour with multilayered rosettes';
      derivationBasis = 'Multilayered rosettes / LIN28A+ / C19MC-altered';
    } else if (/FOXR2/i.test(embMol)) {
      derivedEntity = 'CNS neuroblastoma, FOXR2-activated';
      derivationBasis = 'FOXR2 activation';
    } else if (/BCOR/i.test(embMol) || ihc.lin28a.includes('BCOR')) {
      derivedEntity = 'CNS tumour with BCOR internal tandem duplication';
      derivationBasis = 'BCOR internal tandem duplication';
    } else if (ihc.betaCatenin === 'Nuclear positive (WNT-activated)' || /WNT|CTNNB1|Monosomy 6/i.test(embMol)) {
      derivedEntity = 'Medulloblastoma, WNT-activated';
      derivationBasis = 'Nuclear β-catenin / CTNNB1 / Monosomy 6 (WNT-activated)';
    } else if (ihc.gab1 === 'Positive' || /SHH|PTCH1|SMO|SUFU/i.test(embMol)) {
      const tp53Mut = isP53MutantPattern(ihc.p53) || embMol === 'TP53 mutation detected';
      derivedEntity = tp53Mut
        ? 'Medulloblastoma, SHH-activated and TP53-mutant'
        : 'Medulloblastoma, SHH-activated and TP53-wildtype';
      derivationBasis = `GAB1+ / YAP1+ (SHH) · ${tp53Mut ? 'TP53-mutant' : 'TP53-wildtype'}`;
    } else if (ihc.gab1 === 'Negative' && ihc.yap1Ihc === 'Negative' && ihc.betaCatenin.includes('non-WNT')) {
      derivedEntity = 'Medulloblastoma, non-WNT/non-SHH';
      derivationBasis = 'Cytoplasmic β-catenin, GAB1−, YAP1− (Group 3 / Group 4)';
    } else {
      const pat = str(v.pattern);
      if (/desmoplastic/i.test(pat)) derivedEntity = 'Medulloblastoma, desmoplastic/nodular';
      else if (/extensive nodularity/i.test(pat)) derivedEntity = 'Medulloblastoma with extensive nodularity';
      else if (/large cell/i.test(pat)) derivedEntity = 'Medulloblastoma, large cell / anaplastic';
      else derivedEntity = 'Medulloblastoma, classic';
      derivationBasis = 'Histologically defined medulloblastoma — run 4-stain molecular surrogate IHC';
      nextTest = 'INI1, β-catenin, GAB1, YAP1 & p53 IHC panel';
      pushIhc('INI1', 'beta-catenin', 'GAB1', 'YAP1', 'p53');
    }

    funnelSteps.push({
      id: 'emb_gate',
      title: '2. Embryonal INI1/BRG1 & Medulloblastoma WNT / SHH / TP53 Gate',
      state: nextTest ? 'next' : 'settled',
      summary: derivedEntity,
      rule: 'Exclude AT/RT with INI1 (and BRG1); stratify medulloblastoma with nuclear β-catenin (WNT), GAB1 + YAP1 (SHH), and p53 / TP53 sequencing.',
      source: SRC.essential,
      quickField: ihc.ini1 === NP ? 'ini1Ihc' : 'gab1Ihc',
      atlasTarget: { fieldId: 'dxEmbryonal', groupHeading: '' },
    });
  }

  // ---------- BRANCH E: CHOROID PLEXUS & PINEAL ----------
  else if (activeFamily === 'Choroid plexus tumours') {
    if (nec || (mit !== null && mit >= 5)) {
      derivedEntity = 'Choroid plexus carcinoma';
      derivationBasis = '≥5 mitoses / 10 HPF and/or necrosis & architectural sheeting';
    } else if (mit !== null && mit >= 2) {
      derivedEntity = 'Atypical choroid plexus papilloma';
      derivationBasis = '≥2 mitoses / 10 HPF (WHO CNS5 grade 2 threshold)';
    } else {
      derivedEntity = 'Choroid plexus papilloma';
      derivationBasis = 'Bland papillary architecture (<2 mitoses / 10 HPF)';
    }
    funnelSteps.push({
      id: 'cp_gate',
      title: '2. Choroid Plexus Mitotic & Architectural Gate (Grades 1–3)',
      state: mit !== null ? 'settled' : 'next',
      summary: derivedEntity,
      rule: '<2 mitoses per 10 HPF = Papilloma (grade 1); ≥2 mitoses = Atypical CPP (grade 2); frank invasion/sheeting/necrosis + ≥5 mitoses = Carcinoma (grade 3, check TP53).',
      source: SRC.cns5,
      quickField: 'mitoses',
      atlasTarget: { fieldId: 'dxFamily', groupHeading: 'Circumscribed astrocytic & choroid plexus tumours' },
    });
  } else if (activeFamily === 'Pineal tumours') {
    if (ihc.ini1 === 'Loss of nuclear expression') {
      derivedEntity = 'Desmoplastic myxoid tumour of the pineal region, SMARCB1-mutant';
      derivationBasis = 'Pineal + INI1 (SMARCB1) loss';
    } else if (nec || (mit !== null && mit >= 10)) {
      derivedEntity = 'Pineoblastoma';
      derivationBasis = 'Embryonal sheet-like pineal neoplasm with brisk mitoses / necrosis';
    } else if (mit !== null && mit >= 2) {
      derivedEntity = 'Pineal parenchymal tumour of intermediate differentiation';
      derivationBasis = 'Intermediate differentiation (grades 2–3)';
    } else {
      derivedEntity = 'Pineocytoma';
      derivationBasis = 'Pineocytomatous rosettes & low proliferation (grade 1)';
    }
    funnelSteps.push({
      id: 'pineal_gate',
      title: '2. Pineal Parenchymal / Papillary / SMARCB1 Gate',
      state: 'settled',
      summary: derivedEntity,
      rule: 'Synaptophysin+ pineocytomatous rosettes (grade 1) vs PPTID (KBTBD4, grades 2–3) vs Pineoblastoma (grade 4) vs CK18+ PTPR vs INI1-lost DMT.',
      source: SRC.cns5,
      quickField: 'synaptophysinIhc',
      atlasTarget: null,
    });
  }

  const effectiveEntity = explicitEntity || derivedEntity;
  const proposedGrade = proposeGradeForEntity(v, effectiveEntity);

  return finishDerivation(v, {
    rawFamily,
    family: activeFamily,
    compartment,
    handoff: null,
    ihc,
    derivedEntity,
    explicitEntity,
    derivationBasis: explicitEntity && explicitEntity !== derivedEntity ? 'Manual entity selection' : derivationBasis,
    proposedGrade,
    funnelSteps,
    discriminatorCards: buildDiscriminatorCards(activeFamily, v, ihc, compartment),
    nextTest,
    recommendedIhc,
    recommendedMol,
  });
}

function finishDerivation(v, core) {
  const effectiveEntity = core.explicitEntity || core.derivedEntity || '';
  const histClass = deriveHistClass(v, effectiveEntity);
  const prelim = isPreliminaryMode(v);

  // Resolve Layer 3 CNS WHO grade
  let effectiveGradeNum = null;
  let effectiveGradeText = '';
  let effectiveGradeValue = '';
  let effectiveGradeClause = '';

  const rawGrade = str(v.grade);
  const m = /^CNS WHO grade ([1-4])$/.exec(rawGrade);
  if (m) {
    effectiveGradeNum = Number(m[1]);
    effectiveGradeText = rawGrade;
    effectiveGradeValue = m[1];
    effectiveGradeClause = rawGrade;
  } else if (rawGrade === 'Pending') {
    effectiveGradeText = 'Pending';
    effectiveGradeValue = 'Pending';
    effectiveGradeClause = 'grade pending';
  } else if (rawGrade === 'Not applicable') {
    effectiveGradeText = 'Not applicable';
    effectiveGradeValue = 'Not applicable';
    effectiveGradeClause = '';
  } else if (rawGrade === CBD) {
    const det = str(v.gradeOther).replace(/\.+$/, '');
    effectiveGradeText = det ? `Cannot be determined (${det})` : CBD;
    effectiveGradeValue = effectiveGradeText;
    effectiveGradeClause = 'grade cannot be determined';
  } else if (rawGrade === 'Other (specify)') {
    const det = str(v.gradeOther).replace(/\.+$/, '');
    effectiveGradeText = det || 'Other';
    effectiveGradeValue = effectiveGradeText;
    effectiveGradeClause = det;
  } else {
    // Auto-derive from findings ("From the findings" or empty)
    if (prelim && core.recommendedMol.length > 0 && !FIXED_ENTITY_GRADE[effectiveEntity]) {
      effectiveGradeText = 'Pending';
      effectiveGradeValue = 'Pending';
      effectiveGradeClause = 'grade pending';
    } else if (core.proposedGrade !== null && core.proposedGrade !== undefined) {
      effectiveGradeNum = core.proposedGrade;
      effectiveGradeText = `CNS WHO grade ${core.proposedGrade}`;
      effectiveGradeValue = String(core.proposedGrade);
      effectiveGradeClause = effectiveGradeText;
    } else if (effectiveEntity && UNGRADED_ENTITIES.has(effectiveEntity)) {
      effectiveGradeText = 'Not applicable';
      effectiveGradeValue = 'Not applicable';
      effectiveGradeClause = '';
    }
  }

  return {
    ...core,
    effectiveEntity,
    histClass,
    prelim,
    effectiveGradeNum,
    effectiveGradeText,
    effectiveGradeValue,
    effectiveGradeClause,
  };
}

// ---------- Interactive Discriminator Matrix (Layout B) ----------

function crit(label, state) {
  // state: 1 = match ('✓'), -1 = conflict ('✕'), 0 = open ('○')
  return { label, state };
}

export function buildDiscriminatorCards(family, v = {}, ihc = readIhcProfile(v), compartment = getCompartment(v.site)) {
  const mvpOrNec = hasMvp(v) || hasNecrosis(v);
  const idhMut = ihc.idh1R132H === 'Positive' || v.idhSeq === 'Mutation detected (specify)' || (v.molStatus === 'Reported' && v.idhBranch === 'IDH-mutant' && ihc.idh1R132H !== 'Negative');
  const idhNeg = ihc.idh1R132H === 'Negative';
  const atrxLost = ihc.atrx === 'Loss of nuclear expression';
  const atrxRet = ihc.atrx === 'Intact nuclear expression';
  const codelPos = v.codel === '1p/19q codeletion detected';
  const codelNeg = v.codel === 'No deletion detected';
  const homodel = v.cdkn2a === 'Homozygous deletion detected';

  if (family === 'Ependymal tumours') {
    return [
      {
        entity: 'Posterior fossa ependymoma, group PFA',
        fieldId: 'dxEpendymal',
        gradeLabel: 'CNS WHO grades 2–3',
        atlasTarget: { fieldId: 'h3k27me3', groupHeading: '' },
        criteria: [
          crit('Posterior fossa site', compartment === 'Posterior fossa' ? 1 : (compartment !== 'Unspecified' ? -1 : 0)),
          crit('H3 K27me3 nuclear loss', ihc.h3k27me3 === 'Loss of nuclear expression' ? 1 : (ihc.h3k27me3 === 'Retained nuclear expression' ? -1 : 0)),
          crit('EZHIP overexpressed', ihc.ezhip.startsWith('Overexpressed') ? 1 : 0),
        ],
      },
      {
        entity: 'Posterior fossa ependymoma, group PFB',
        fieldId: 'dxEpendymal',
        gradeLabel: 'CNS WHO grades 2–3',
        atlasTarget: { fieldId: 'dxEpendymal', groupHeading: 'Classic ependymoma (supratentorial, posterior fossa, spinal)' },
        criteria: [
          crit('Posterior fossa site', compartment === 'Posterior fossa' ? 1 : (compartment !== 'Unspecified' ? -1 : 0)),
          crit('H3 K27me3 retained', ihc.h3k27me3 === 'Retained nuclear expression' ? 1 : (ihc.h3k27me3 === 'Loss of nuclear expression' ? -1 : 0)),
          crit('Methylation PFB confirmed', /PFB|group B/i.test(str(v.methClass) + ' ' + str(v.molOthers)) ? 1 : 0),
        ],
      },
      {
        entity: 'Supratentorial ependymoma, ZFTA fusion-positive',
        fieldId: 'dxEpendymal',
        gradeLabel: 'CNS WHO grades 2–3',
        atlasTarget: { fieldId: 'dxEpendymal', groupHeading: 'Classic ependymoma (supratentorial, posterior fossa, spinal)' },
        criteria: [
          crit('Supratentorial site', compartment === 'Supratentorial' ? 1 : (compartment !== 'Unspecified' ? -1 : 0)),
          crit('ZFTA fusion', (/fusion detected/i.test(str(v.zfta)) && !/^No\b/i.test(str(v.zfta))) ? 1 : 0),
          crit('L1CAM / p65 surrogate+', ihc.l1cam.includes('positive') ? 1 : 0),
        ],
      },
      {
        entity: 'Supratentorial ependymoma, YAP1 fusion-positive',
        fieldId: 'dxEpendymal',
        gradeLabel: 'CNS WHO grades 2–3',
        atlasTarget: { fieldId: 'dxEpendymal', groupHeading: 'Classic ependymoma (supratentorial, posterior fossa, spinal)' },
        criteria: [
          crit('Supratentorial site', compartment === 'Supratentorial' ? 1 : (compartment !== 'Unspecified' ? -1 : 0)),
          crit('YAP1 fusion', (/fusion detected/i.test(str(v.yap1)) && !/^No\b/i.test(str(v.yap1))) ? 1 : 0),
          crit('L1CAM negative', ihc.l1cam === 'Negative' ? 1 : 0),
        ],
      },
      {
        entity: 'Spinal ependymoma, MYCN-amplified',
        fieldId: 'dxEpendymal',
        gradeLabel: 'CNS WHO grade 3 (aggressive)',
        atlasTarget: { fieldId: 'dxEpendymal', groupHeading: 'Classic ependymoma (supratentorial, posterior fossa, spinal)' },
        criteria: [
          crit('Spinal site', compartment === 'Spinal' ? 1 : (compartment !== 'Unspecified' ? -1 : 0)),
          crit('MYCN amplification', v.mycn === 'Amplified' ? 1 : (v.mycn === 'Not amplified' ? -1 : 0)),
        ],
      },
      {
        entity: 'Myxopapillary ependymoma',
        fieldId: 'dxEpendymal',
        gradeLabel: 'CNS WHO grade 2',
        atlasTarget: { fieldId: 'dxEpendymal', groupHeading: 'Myxopapillary ependymoma (CNS WHO grade 2)' },
        criteria: [
          crit('Conus / cauda / filum', (str(v.site) === 'Cauda equina' || compartment === 'Spinal') ? 1 : 0),
          crit('Myxopapillary pattern / HOXB13+', (/Myxopapillary/i.test(str(v.pattern)) || ihc.hoxb13 === 'Nuclear positive') ? 1 : 0),
        ],
      },
      {
        entity: 'Subependymoma',
        fieldId: 'dxEpendymal',
        gradeLabel: 'CNS WHO grade 1',
        atlasTarget: null,
        criteria: [
          crit('Clustered nuclei in dense fibrillary matrix', /Subependymal/i.test(str(v.pattern)) ? 1 : 0),
          crit('Minimal mitoses', (num(v.mitoses) !== null && num(v.mitoses) <= 1) ? 1 : 0),
        ],
      },
    ];
  }

  if (family === 'Embryonal tumours and medulloblastomas') {
    return [
      {
        entity: 'Medulloblastoma, WNT-activated',
        fieldId: 'dxEmbryonal',
        gradeLabel: 'CNS WHO grade 4',
        atlasTarget: { fieldId: 'dxEmbryonal', groupHeading: 'Medulloblastoma, classic' },
        criteria: [
          crit('INI1 retained', ihc.ini1 === 'Retained nuclear expression' ? 1 : (ihc.ini1 === 'Loss of nuclear expression' ? -1 : 0)),
          crit('Nuclear β-catenin+', ihc.betaCatenin === 'Nuclear positive (WNT-activated)' ? 1 : (ihc.betaCatenin.includes('non-WNT') ? -1 : 0)),
          crit('YAP1+ / GAB1−', (ihc.yap1Ihc === 'Positive' && ihc.gab1 === 'Negative') ? 1 : (ihc.gab1 === 'Positive' ? -1 : 0)),
        ],
      },
      {
        entity: 'Medulloblastoma, SHH-activated and TP53-wildtype',
        fieldId: 'dxEmbryonal',
        gradeLabel: 'CNS WHO grade 4',
        atlasTarget: { fieldId: 'dxEmbryonal', groupHeading: 'Medulloblastoma, desmoplastic/nodular' },
        criteria: [
          crit('GAB1+ & YAP1+', (ihc.gab1 === 'Positive' && ihc.yap1Ihc === 'Positive') ? 1 : (ihc.gab1 === 'Negative' ? -1 : 0)),
          crit('p53 wild-type', ihc.p53 === 'Normal (wild-type pattern)' ? 1 : (isP53MutantPattern(ihc.p53) ? -1 : 0)),
          crit('Often desmoplastic / nodular', /desmoplastic/i.test(str(v.pattern)) ? 1 : 0),
        ],
      },
      {
        entity: 'Medulloblastoma, SHH-activated and TP53-mutant',
        fieldId: 'dxEmbryonal',
        gradeLabel: 'CNS WHO grade 4 (very high risk)',
        atlasTarget: { fieldId: 'dxEmbryonal', groupHeading: 'Medulloblastoma, large cell / anaplastic' },
        criteria: [
          crit('GAB1+ & YAP1+', (ihc.gab1 === 'Positive' && ihc.yap1Ihc === 'Positive') ? 1 : (ihc.gab1 === 'Negative' ? -1 : 0)),
          crit('p53 mutant pattern', isP53MutantPattern(ihc.p53) ? 1 : (ihc.p53 === 'Normal (wild-type pattern)' ? -1 : 0)),
          crit('Often LC/A + MYCN amp', (/large cell/i.test(str(v.pattern)) || v.mycn === 'Amplified') ? 1 : 0),
        ],
      },
      {
        entity: 'Medulloblastoma, non-WNT/non-SHH',
        fieldId: 'dxEmbryonal',
        gradeLabel: 'CNS WHO grade 4 (Group 3/4)',
        atlasTarget: { fieldId: 'dxEmbryonal', groupHeading: 'Medulloblastoma, classic' },
        criteria: [
          crit('Cytoplasmic β-catenin', ihc.betaCatenin.includes('non-WNT') ? 1 : (ihc.betaCatenin.includes('Nuclear') ? -1 : 0)),
          crit('GAB1− & YAP1−', (ihc.gab1 === 'Negative' && ihc.yap1Ihc === 'Negative') ? 1 : (ihc.gab1 === 'Positive' ? -1 : 0)),
        ],
      },
      {
        entity: 'Atypical teratoid/rhabdoid tumour',
        fieldId: 'dxEmbryonal',
        gradeLabel: 'CNS WHO grade 4',
        atlasTarget: { fieldId: 'dxEmbryonal', groupHeading: 'Atypical teratoid/rhabdoid tumour (AT/RT)' },
        criteria: [
          crit('INI1 or BRG1 nuclear loss', (ihc.ini1 === 'Loss of nuclear expression' || ihc.brg1 === 'Loss of nuclear expression') ? 1 : (ihc.ini1 === 'Retained nuclear expression' ? -1 : 0)),
          crit('Rhabdoid cytology', /rhabdoid/i.test(str(v.pattern)) ? 1 : 0),
        ],
      },
      {
        entity: 'Embryonal tumour with multilayered rosettes',
        fieldId: 'dxEmbryonal',
        gradeLabel: 'CNS WHO grade 4',
        atlasTarget: null,
        criteria: [
          crit('Multilayered rosettes / LIN28A+', (/multilayered/i.test(str(v.pattern)) || ihc.lin28a.includes('LIN28A')) ? 1 : 0),
          crit('C19MC alteration / DICER1', /C19MC|DICER1/i.test(str(v.embryonalMol)) ? 1 : 0),
        ],
      },
    ];
  }

  if (family === 'Circumscribed astrocytic gliomas' || family === 'Paediatric-type diffuse low-grade gliomas') {
    const brafFus = /fusion detected/i.test(str(v.brafFusion)) && !/^No\b/i.test(str(v.brafFusion));
    const brafV600 = ihc.brafV600e === 'Positive' || v.braf === 'Detected';
    return [
      {
        entity: 'Pilocytic astrocytoma',
        fieldId: 'dxCircumscribed',
        gradeLabel: 'CNS WHO grade 1',
        atlasTarget: { fieldId: 'dxCircumscribed', groupHeading: 'Pilocytic astrocytoma (CNS WHO grade 1)' },
        criteria: [
          crit('Biphasic piloid + Rosenthal fibres', (/piloid/i.test(str(v.pattern)) || arr(v.features).some((f) => /Rosenthal/i.test(f))) ? 1 : 0),
          crit('KIAA1549::BRAF fusion', brafFus ? 1 : 0),
          crit('ATRX retained', atrxRet ? 1 : (atrxLost ? -1 : 0)),
        ],
      },
      {
        entity: 'Pleomorphic xanthoastrocytoma',
        fieldId: 'dxCircumscribed',
        gradeLabel: 'CNS WHO grades 2–3 (≥5 mitoses = G3)',
        atlasTarget: { fieldId: 'dxCircumscribed', groupHeading: 'Pleomorphic xanthoastrocytoma (CNS WHO grades 2–3)' },
        criteria: [
          crit('Pleomorphic / lipidised + EGBs', /xanthoastrocytic/i.test(str(v.pattern)) ? 1 : 0),
          crit('BRAF V600E+', brafV600 ? 1 : 0),
          crit('CDKN2A/B homozygous deletion', homodel ? 1 : 0),
        ],
      },
      {
        entity: 'High-grade astrocytoma with piloid features',
        fieldId: 'dxCircumscribed',
        gradeLabel: 'CNS WHO grade 3',
        atlasTarget: { fieldId: 'atrx', groupHeading: '' },
        criteria: [
          crit('ATRX nuclear loss', atrxLost ? 1 : (atrxRet ? -1 : 0)),
          crit('CDKN2A/B homozygous deletion', homodel ? 1 : 0),
          crit('Methylation class HGAP', /HGAP|piloid/i.test(str(v.methClass)) ? 1 : 0),
        ],
      },
      {
        entity: 'Polymorphous low-grade neuroepithelial tumour of the young',
        fieldId: 'dxPaedLow',
        gradeLabel: 'CNS WHO grade 1',
        atlasTarget: null,
        criteria: [
          crit('Diffuse extravascular CD34+', ihc.cd34.includes('Extravascular') ? 1 : 0),
          crit('Oligodendroglioma-like + calcifications', arr(v.features).includes('Microcalcification') ? 1 : 0),
          crit('BRAF V600E or FGFR2/3 fusion', (brafV600 || /FGFR/i.test(str(v.mapkOther))) ? 1 : 0),
        ],
      },
    ];
  }

  // Default: Adult & Paediatric Diffuse Gliomas Matrix
  return [
    {
      entity: 'Astrocytoma, IDH-mutant',
      fieldId: 'dxAdult',
      gradeLabel: 'CNS WHO grades 2–4',
      atlasTarget: { fieldId: 'dxAdult', groupHeading: 'Astrocytoma, IDH-mutant (grades 2–4)' },
      criteria: [
        crit('IDH1/2 mutant', idhMut ? 1 : (idhNeg && v.idhSeq === 'No mutation detected' ? -1 : 0)),
        crit('ATRX nuclear loss / p53 mut', (atrxLost || isP53MutantPattern(ihc.p53)) ? 1 : 0),
        crit('1p/19q intact', codelNeg ? 1 : (codelPos ? -1 : 0)),
        crit('CDKN2A/B homodel or MVP/nec → G4', (homodel || mvpOrNec) ? 1 : 0),
      ],
    },
    {
      entity: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted',
      fieldId: 'dxAdult',
      gradeLabel: 'CNS WHO grades 2–3',
      atlasTarget: { fieldId: 'dxAdult', groupHeading: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted (grades 2–3)' },
      criteria: [
        crit('IDH1/2 mutant', idhMut ? 1 : (idhNeg && v.idhSeq === 'No mutation detected' ? -1 : 0)),
        crit('1p/19q whole-arm codeletion', codelPos ? 1 : (codelNeg ? -1 : 0)),
        crit('ATRX retained', atrxRet ? 1 : (atrxLost ? -1 : 0)),
      ],
    },
    {
      entity: 'Glioblastoma, IDH-wildtype',
      fieldId: 'dxAdult',
      gradeLabel: 'CNS WHO grade 4',
      atlasTarget: { fieldId: 'dxAdult', groupHeading: 'Glioblastoma, IDH-wildtype (CNS WHO grade 4)' },
      criteria: [
        crit('IDH-wildtype', idhNeg ? 1 : (idhMut ? -1 : 0)),
        crit('H3-wildtype', (ihc.h3k27m !== 'Positive' && ihc.h3g34 !== 'Positive') ? 1 : -1),
        crit('MVP/necrosis OR TERT / EGFR / +7−10', (mvpOrNec || v.tert === 'Mutation detected (specify)' || v.egfr === 'Amplified' || v.chr710 === 'Combined gain of chromosome 7 and loss of chromosome 10') ? 1 : 0),
      ],
    },
    {
      entity: 'Diffuse midline glioma, H3 K27-altered',
      fieldId: 'dxPaedHigh',
      gradeLabel: 'CNS WHO grade 4',
      atlasTarget: { fieldId: 'h3k27me3', groupHeading: '' },
      criteria: [
        crit('Midline site', compartment === 'Midline' ? 1 : (compartment !== 'Unspecified' ? -1 : 0)),
        crit('H3 K27me3 loss + H3 K27M / EZHIP', (ihc.h3k27m === 'Positive' || ihc.h3k27me3 === 'Loss of nuclear expression') ? 1 : (ihc.h3k27me3 === 'Retained nuclear expression' ? -1 : 0)),
      ],
    },
    {
      entity: 'Diffuse hemispheric glioma, H3 G34-mutant',
      fieldId: 'dxPaedHigh',
      gradeLabel: 'CNS WHO grade 4',
      atlasTarget: null,
      criteria: [
        crit('Cerebral hemispheric site', compartment === 'Supratentorial' ? 1 : (compartment !== 'Unspecified' ? -1 : 0)),
        crit('H3 G34R/V positive (OLIG2 often −)', (ihc.h3g34 === 'Positive' || v.h3seq === 'H3 G34R/V detected') ? 1 : 0),
      ],
    },
  ];
}

export function cnsAlgoSupported(schema) {
  return schema?.id === 'cns_tumour';
}
