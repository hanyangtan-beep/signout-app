"""Builds schemas/_cns_layers.json, the shared CNS diagnosis core.

The QMH Brain > "WHO 2021" form
(https://awiloqmh.github.io/CancerReportingTemplate/CNS-Common_gliomas_and_ependymomas.html,
US CAP "Tumors of the Brain and Spinal Cord" 1.0.0.1, September 2025) carries no specimen,
procedure, macroscopic or margin item. It is the four-layer diagnosis block plus treatment
effect, and it therefore applies to a stereotactic core exactly as it applies to a craniotomy.

This file is the single reading of that page. Both CNS templates splice these field groups in:

  schemas/cns_tumour.json   (scripts/build-cns-tumour-schema.py)  - the whole set
  schemas/cns_biopsy.json   (scripts/build-cns-biopsy-schema.mjs) - behind the glioma /
                                                                    ependymoma finding

Groups:
  layer1     integrated diagnosis - family select and the per-family entity lists
  layer2     histopathological classification (the older histological vocabulary)
  layer3     CNS WHO grade, a free choice; generators/cns_layers.js proposes one
  features   histological features and the mitotic count (house extras; the page has neither)
  ihc        immunohistochemistry (house extra)
  treatment  treatment effect, with the necrotic tumour percentage
  layer4     molecular information, branched into an IDH-mutant and an IDH-wildtype panel
  meningioma meningioma subtype and the CNS WHO grading criteria (not on the QMH glioma page)

Re-run after editing, then re-run both template builders and scripts/build-manifest.mjs.
"""
import json
import collections

CBD = 'Cannot be determined'
NP = 'Not performed'

GROUPS = collections.OrderedDict()
_current = None


def g(name):
    global _current
    _current = name
    GROUPS[name] = []


def f(**kw):
    GROUPS[_current].append(kw)


# ---------------- layer 1: integrated diagnosis ----------------
g('layer1')
G1 = 'Layer 1 - Integrated diagnosis'
FAMILIES = [
    ('Adult-type diffuse gliomas', 'dxAdult', [
        'Astrocytoma, IDH-mutant',
        'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted',
        'Glioblastoma, IDH-wildtype']),
    ('Paediatric-type diffuse low-grade gliomas', 'dxPaedLow', [
        'Diffuse astrocytoma, MYB- or MYBL1-altered',
        'Angiocentric glioma',
        'Polymorphous low-grade neuroepithelial tumour of the young',
        'Diffuse low-grade glioma, MAPK pathway-altered']),
    ('Paediatric-type diffuse high-grade gliomas', 'dxPaedHigh', [
        'Diffuse midline glioma, H3 K27-altered',
        'Diffuse hemispheric glioma, H3 G34-mutant',
        'Diffuse paediatric-type high-grade glioma, H3-wildtype and IDH-wildtype',
        'Infant-type hemispheric glioma']),
    ('Circumscribed astrocytic gliomas', 'dxCircumscribed', [
        'Pilocytic astrocytoma',
        'High-grade astrocytoma with piloid features',
        'Pleomorphic xanthoastrocytoma',
        'Subependymal giant cell astrocytoma',
        'Chordoid glioma',
        'Astroblastoma, MN1-altered']),
    ('Glioneuronal and neuronal tumours', 'dxGlioneuronal', [
        'Ganglioglioma',
        'Gangliocytoma',
        'Desmoplastic infantile ganglioglioma / desmoplastic infantile astrocytoma',
        'Dysembryoplastic neuroepithelial tumour',
        'Diffuse glioneuronal tumour with oligodendroglioma-like features and nuclear clusters',
        'Papillary glioneuronal tumour',
        'Rosette-forming glioneuronal tumour',
        'Myxoid glioneuronal tumour',
        'Diffuse leptomeningeal glioneuronal tumour',
        'Multinodular and vacuolating neuronal tumour',
        'Dysplastic cerebellar gangliocytoma (Lhermitte-Duclos disease)',
        'Central neurocytoma',
        'Extraventricular neurocytoma',
        'Cerebellar liponeurocytoma']),
    ('Ependymal tumours', 'dxEpendymal', [
        'Supratentorial ependymoma',
        'Supratentorial ependymoma, ZFTA fusion-positive',
        'Supratentorial ependymoma, YAP1 fusion-positive',
        'Posterior fossa ependymoma',
        'Posterior fossa ependymoma, group PFA',
        'Posterior fossa ependymoma, group PFB',
        'Spinal ependymoma',
        'Spinal ependymoma, MYCN-amplified',
        'Myxopapillary ependymoma',
        'Subependymoma']),
    ('Choroid plexus tumours', 'dxChoroid', [
        'Choroid plexus papilloma',
        'Atypical choroid plexus papilloma',
        'Choroid plexus carcinoma']),
    ('Medulloblastomas, molecularly defined', 'dxMedMol', [
        'Medulloblastoma, WNT-activated',
        'Medulloblastoma, SHH-activated and TP53-wildtype',
        'Medulloblastoma, SHH-activated and TP53-mutant',
        'Medulloblastoma, non-WNT/non-SHH']),
    ('Medulloblastomas, histologically defined', 'dxMedHist', [
        'Medulloblastoma, classic',
        'Medulloblastoma, desmoplastic/nodular',
        'Medulloblastoma with extensive nodularity',
        'Medulloblastoma, large cell / anaplastic']),
    ('Other CNS embryonal tumours', 'dxEmbryonal', [
        'Atypical teratoid/rhabdoid tumour',
        'Cribriform neuroepithelial tumour',
        'Embryonal tumour with multilayered rosettes',
        'CNS neuroblastoma, FOXR2-activated',
        'CNS tumour with BCOR internal tandem duplication',
        'CNS embryonal tumour']),
    ('Pineal tumours', 'dxPineal', [
        'Pineocytoma',
        'Pineal parenchymal tumour of intermediate differentiation',
        'Pineoblastoma',
        'Papillary tumour of the pineal region',
        'Desmoplastic myxoid tumour of the pineal region, SMARCB1-mutant']),
    ('Cranial and paraspinal nerve tumours', 'dxNerve', [
        'Schwannoma',
        'Neurofibroma',
        'Perineurioma',
        'Hybrid nerve sheath tumour',
        'Malignant melanotic nerve sheath tumour',
        'Malignant peripheral nerve sheath tumour',
        'Paraganglioma of the cauda equina']),
    ('Mesenchymal tumours involving the CNS', 'dxMesenchymal', [
        'Solitary fibrous tumour',
        'Meningioma',
        'Haemangioblastoma',
        'Haemangioma / vascular malformation',
        'Chordoma',
        'Chondrosarcoma',
        'Osteosarcoma',
        'Ewing sarcoma',
        'Intracranial mesenchymal tumour, FET-CREB fusion-positive',
        'CIC-rearranged sarcoma',
        'Primary intracranial sarcoma, DICER1-mutant',
        'Other mesenchymal tumour']),
    ('Melanocytic tumours', 'dxMelanocytic', [
        'Meningeal melanocytosis',
        'Meningeal melanocytoma',
        'Meningeal melanoma',
        'Meningeal melanomatosis']),
    ('Haematolymphoid tumours involving the CNS', 'dxHaem', [
        'Primary diffuse large B-cell lymphoma of the CNS',
        'Immunodeficiency-associated CNS lymphoma',
        'Lymphomatoid granulomatosis',
        'Intravascular large B-cell lymphoma',
        'MALT lymphoma of the dura',
        'Other low-grade B-cell lymphoma of the CNS',
        'Anaplastic large cell lymphoma',
        'T-cell and NK/T-cell lymphoma',
        'Erdheim-Chester disease',
        'Rosai-Dorfman disease',
        'Juvenile xanthogranuloma',
        'Langerhans cell histiocytosis',
        'Histiocytic sarcoma']),
    ('Germ cell tumours', 'dxGerm', [
        'Germinoma',
        'Embryonal carcinoma',
        'Yolk sac tumour',
        'Choriocarcinoma',
        'Teratoma, mature',
        'Teratoma, immature',
        'Teratoma with somatic-type malignancy',
        'Mixed germ cell tumour']),
    ('Tumours of the sellar region', 'dxSellar', [
        'Adamantinomatous craniopharyngioma',
        'Papillary craniopharyngioma',
        'Pituicytoma',
        'Granular cell tumour of the sellar region',
        'Spindle cell oncocytoma',
        'Pituitary neuroendocrine tumour (PitNET)',
        'Pituitary blastoma']),
    ('Metastatic tumour', 'dxMetastatic', [
        'Metastatic carcinoma',
        'Metastatic melanoma',
        'Metastatic sarcoma',
        'Metastatic tumour, type as specified']),
]
f(id='dxFamily', label='Tumour family', type='select', group=G1, default='Adult-type diffuse gliomas',
  options=[name for name, _, _ in FAMILIES] + ['Other / not listed'])
for name, fid, ents in FAMILIES:
    f(id=fid, label='Entity', type='select', group=G1, default=ents[0],
      showIf={'field': 'dxFamily', 'is': name},
      options=ents + ['Other entity in this family (specify)'])
f(id='dxOther', label='Integrated diagnosis (specify)', type='text', group=G1, default='',
  help='Used when the entity is not on the family list, or when the family is "Other / not listed".')
f(id='dxQualifier', label='Diagnostic qualifier', type='select', group=G1, default='', options=[
    '', 'NOS (not otherwise specified)', 'NEC (not elsewhere classified)', CBD, 'Pending further studies'])
f(id='dxQualifierDetail', label='Qualifier (specify)', type='text', group=G1, default='',
  showIf={'field': 'dxQualifier', 'is': [CBD, 'Pending further studies']})
f(id='patientAge', label='Patient age (years)', type='number', group=G1, default='', span='half',
  help='Optional; never printed. Several diagnostic rules turn on age - a solitary EGFR '
       'amplification or +7/-10 under 40, the over-55 shortcuts, mismatch-repair testing in the '
       'young - and the pathway prompts stay silent without it.')

# ---------------- layer 2: histopathological classification ----------------
g('layer2')
G2 = 'Layer 2 - Histopathological classification'
f(id='histClass', label='Histopathological classification', type='select', group=G2, default='Glioblastoma', options=[
    '', 'Diffuse astrocytoma', 'Gemistocytic astrocytoma', 'Anaplastic astrocytoma', 'Glioblastoma',
    'Giant cell glioblastoma', 'Gliosarcoma', 'Epithelioid glioblastoma', 'Oligodendroglioma',
    'Anaplastic oligodendroglioma', 'Oligoastrocytoma', 'Anaplastic oligoastrocytoma',
    'Pilocytic astrocytoma', 'Pilomyxoid astrocytoma', 'Pleomorphic xanthoastrocytoma',
    'Anaplastic pleomorphic xanthoastrocytoma', 'Ependymoma', 'Papillary ependymoma', 'Clear cell ependymoma',
    'Tanycytic ependymoma', 'Anaplastic ependymoma', 'Not applicable', 'Other (specify)'])
f(id='histClassOther', label='Histopathological classification (specify)', type='text', group=G2, default='',
  showIf={'field': 'histClass', 'is': 'Other (specify)'})

# ---------------- layer 3: CNS WHO grade ----------------
g('layer3')
G3 = 'Layer 3 - CNS WHO grade'
f(id='grade', label='CNS WHO grade', type='select', group=G3, default='From the findings', options=[
    'From the findings', 'CNS WHO grade 1', 'CNS WHO grade 2', 'CNS WHO grade 3', 'CNS WHO grade 4',
    'Pending', 'Not applicable', CBD, 'Other (specify)'])
f(id='gradeOther', label='CNS WHO grade (specify)', type='text', group=G3, default='',
  showIf={'field': 'grade', 'is': ['Other (specify)', CBD]})

# ---------------- microscopic findings (house extras, both templates) ----------------
GM = 'Microscopic findings'
g('features')
f(id='features', label='Histological features', type='multiselect', group=GM, default=[
    'Increased cellularity', 'Nuclear atypia', 'Mitoses', 'Microvascular proliferation', 'Necrosis with pseudopalisading'], options=[
    'Increased cellularity', 'Nuclear atypia', 'Mitoses', 'Microvascular proliferation',
    'Necrosis with pseudopalisading', 'Necrosis without pseudopalisading',
    'Rounded nuclei with perinuclear haloes', 'Delicate branching capillary network', 'Microcalcification',
    'Perivascular pseudorosettes', 'True ependymal rosettes', 'Biphasic pattern with Rosenthal fibres',
    'Eosinophilic granular bodies', 'Gemistocytic change', 'Multinucleated giant cells',
    'Sarcomatous spindle cell component', 'Infiltration of adjacent cortex', 'Secondary structures of Scherer'])
f(id='mitoses', label='Mitoses (per 10 high-power fields)', type='number', group=GM, default='',
  help='Counted in the most mitotically active area. Ten fields of 0.24 mm2 are 2.4 mm2, the area '
       'the glioma grading threshold is stated over; the meningioma threshold is stated over ten '
       'fields of 0.16 mm2. Both are read here as counts per ten high-power fields.')

g('ihc')
f(id='ihc', label='Immunohistochemistry', type='multiselect', group=GM, default=['GFAP positive', 'OLIG2 positive'], options=[
    'GFAP positive', 'GFAP negative', 'OLIG2 positive', 'OLIG2 negative', 'SOX10 positive',
    'Synaptophysin positive', 'Synaptophysin negative', 'NeuN positive', 'EMA positive with dot-like staining',
    'S100 positive', 'CD34 positive', 'INI1 retained', 'INI1 lost', 'Neurofilament highlights entrapped axons',
    'CD20 positive', 'CD3 positive', 'Pan-cytokeratin positive', 'TTF-1 positive', 'Melan-A positive'])
f(id='ihcOther', label='Further immunohistochemistry', type='text', group=GM, default='',
  placeholder='H3 K27M positive; L1CAM positive')
# The four proteins are read as two pairs, so the loss patterns are the pairs and the isolated
# secondary partners. Same option set as the endometrial templates, which is the house convention.
# cIMPACT-NOW update 11 asks for MSH2, MSH6, MLH1 and PMS2 where replication-repair deficiency is
# suspected, and considers it under 18 with an H3-wildtype high-grade glioma including an IDH-mutant
# astrocytoma, and at 18 to 40 where an H3- and IDH-wildtype high-grade glioma falls short of the
# glioblastoma criteria. https://onlinelibrary.wiley.com/doi/10.1111/bpa.70035
f(id='mmr', label='Mismatch repair proteins', type='select', group=GM, default='Not performed', options=[
    'Not performed', 'Retained (MMR proficient)', 'Loss of MLH1 and PMS2', 'Loss of MSH2 and MSH6',
    'Loss of MSH6', 'Loss of PMS2', CBD],
  help='MSH2, MSH6, MLH1 and PMS2. Considered under 18 with an H3-wildtype high-grade glioma, and '
       'at 18 to 40 where an H3- and IDH-wildtype high-grade glioma does not meet the glioblastoma '
       'criteria.')
f(id='mmrDetail', label='Mismatch repair (specify)', type='text', group=GM, default='',
  placeholder='subclonal loss of MSH6',
  showIf={'field': 'mmr', 'is': CBD})

g('treatment')
f(id='treatmentEffect', label='Treatment effect', type='select', group=GM, default='No known presurgical therapy', options=[
    'No known presurgical therapy', 'Not identified', 'Present', CBD])
f(id='necroticPct', label='Necrotic tumour (%)', type='number', group=GM, default='',
  showIf={'field': 'treatmentEffect', 'is': 'Present'})
f(id='treatmentDetail', label='Treatment effect (specify)', type='text', group=GM, default='',
  showIf={'field': 'treatmentEffect', 'is': ['Present', CBD]})

# ---------------- layer 4: molecular information ----------------
g('layer4')
G4 = 'Layer 4 - Molecular information'
f(id='molStatus', label='Molecular studies', type='select', group=G4, default='Reported', options=[
    'Reported', 'Sent, result pending', 'Not performed'])
f(id='idhBranch', label='IDH status', type='select', group=G4, default='IDH-wildtype', options=[
    'IDH-mutant', 'IDH-wildtype', 'Not applicable'], showIf={'field': 'molStatus', 'is': 'Reported'})
POSNEG = [NP, 'Negative', 'Positive', CBD]
f(id='idh1R132H', label='IDH1 R132H (immunohistochemistry)', type='select', group=G4, default='Negative',
  options=POSNEG, showIf={'field': 'molStatus', 'is': 'Reported'})
f(id='idhSeq', label='IDH1 / IDH2 sequencing', type='select', group=G4, default=NP,
  options=[NP, 'No mutation detected', 'Mutation detected (specify)', CBD], showIf={'field': 'molStatus', 'is': 'Reported'})
f(id='idhSeqDetail', label='IDH mutation (specify)', type='text', group=G4, default='',
  placeholder='IDH1 p.R132C', showIf={'field': 'idhSeq', 'is': 'Mutation detected (specify)'})
# IDH-mutant branch
MUT = {'all': [{'field': 'molStatus', 'is': 'Reported'}, {'field': 'idhBranch', 'is': 'IDH-mutant'}]}
f(id='atrx', label='ATRX (immunohistochemistry)', type='select', group=G4, default=NP,
  options=[NP, 'Intact nuclear expression', 'Loss of nuclear expression', CBD], showIf=MUT)
f(id='p53', label='p53 (immunohistochemistry)', type='select', group=G4, default=NP, options=[
    NP, 'Normal (wild-type pattern)', 'Abnormal (mutated pattern)', 'Abnormal, overexpression in over 90% of nuclei',
    'Abnormal, null pattern', 'Abnormal, cytoplasmic staining only', CBD], showIf=MUT)
f(id='codel', label='1p/19q (FISH)', type='select', group=G4, default=NP, options=[
    NP, 'No deletion detected', '1p/19q codeletion detected', '1p deletion only', '19q deletion only',
    'Polysomy (specify)', 'Other (specify)', CBD], showIf=MUT)
f(id='codelDetail', label='1p/19q (specify)', type='text', group=G4, default='',
  showIf={'field': 'codel', 'is': ['Polysomy (specify)', 'Other (specify)']})
# CDKN2A/B is the IDH-mutant grading criterion, but it is also read with a MAPK alteration in
# pleomorphic xanthoastrocytoma and in high-grade astrocytoma with piloid features, so it is shown
# wherever molecular results are recorded.
f(id='cdkn2a', label='CDKN2A / CDKN2B (FISH or copy number)', type='select', group=G4, default=NP,
  options=[NP, 'No homozygous deletion detected', 'Homozygous deletion detected', 'Hemizygous loss detected', CBD],
  showIf={'field': 'molStatus', 'is': 'Reported'})
f(id='pdgfra', label='PDGFRA amplification', type='select', group=G4, default=NP,
  options=[NP, 'Not amplified', 'Amplified', CBD], showIf=MUT)
f(id='molHigher', label='Other higher-grade alterations', type='multiselect', group=G4, default=[], options=[
    'CDK4 amplification', 'CDK6 amplification', 'CCND2 amplification', 'EGFR amplification',
    'MYCN amplification', 'RB1 homozygous deletion', 'RB1 pathogenic mutation',
    'CDKN2A pathogenic mutation', 'PIK3CA pathogenic mutation', 'PIK3R1 pathogenic mutation',
    'G-CIMP-low methylation signature', 'A_IDH_HG methylation signature'], showIf=MUT,
  help='Alterations that mark an IDH-mutant astrocytoma out as higher risk at the grade 2 / 3 '
       'interface. Any one of them carries the proposal to grade 3 where microvascular '
       'proliferation, necrosis, CDKN2A/B homozygous deletion and PDGFRA amplification are absent.')
# IDH-wildtype branch
WT = {'all': [{'field': 'molStatus', 'is': 'Reported'}, {'field': 'idhBranch', 'is': 'IDH-wildtype'}]}
# H3 K27me3 is not a branch B question. Loss of nuclear expression is the essential criterion for a
# posterior fossa group A ependymoma (cIMPACT-NOW update 11), and it is read in a spinal tumour to
# exclude a drop metastasis from PFA, neither of which sets idhBranch. Shown whenever molecular or
# surrogate immunohistochemical results are recorded.
f(id='h3k27me3', label='H3 trimethylated K27 (immunohistochemistry)', type='select', group=G4, default=NP,
  options=[NP, 'Retained nuclear expression', 'Loss of nuclear expression', CBD],
  showIf={'field': 'molStatus', 'is': 'Reported'})
f(id='h3g34w', label='H3 G34W (immunohistochemistry)', type='select', group=G4, default=NP, options=POSNEG, showIf=WT)
f(id='h3seq', label='H3 mutation (sequencing)', type='select', group=G4, default=NP, options=[
    NP, 'No mutation detected', 'H3 K27M detected', 'H3 G34R/V detected', 'Other mutation (specify)', CBD], showIf=WT)
f(id='h3seqDetail', label='H3 mutation (specify)', type='text', group=G4, default='',
  showIf={'field': 'h3seq', 'is': 'Other mutation (specify)'})
# The MAPK block. A BRAF alteration is not a branch B question: it is the diagnostic test for the
# circumscribed astrocytic gliomas - a MAPK pathway alteration is an essential criterion for
# pilocytic astrocytoma and for pleomorphic xanthoastrocytoma - and it is also what an IDH-wildtype
# tumour whose molecular signature does not reach glioblastoma is tested for next. So it is shown
# whenever molecular results are recorded, not only on the wildtype branch.
f(id='braf', label='BRAF V600E', type='select', group=G4, default=NP,
  options=[NP, 'Not detected', 'Detected', CBD], showIf={'field': 'molStatus', 'is': 'Reported'})
f(id='brafFusion', label='BRAF fusion', type='select', group=G4, default=NP, options=[
    NP, 'No fusion detected', 'KIAA1549::BRAF fusion detected', 'Other BRAF fusion (specify)', CBD],
  showIf={'field': 'molStatus', 'is': 'Reported'},
  help='KIAA1549::BRAF is the commonest MAPK pathway alteration in pilocytic astrocytoma. It is '
       'also seen in pilomyxoid astrocytoma, ganglioglioma and diffuse leptomeningeal glioneuronal '
       'tumour, so it is read with the morphology rather than on its own.')
f(id='brafFusionDetail', label='BRAF fusion (specify)', type='text', group=G4, default='',
  showIf={'field': 'brafFusion', 'is': 'Other BRAF fusion (specify)'})
f(id='mapkOther', label='Other MAPK pathway alteration', type='text', group=G4, default='',
  showIf={'field': 'molStatus', 'is': 'Reported'},
  help='NF1, FGFR1, NTRK1/2/3, RAF1 and the rest, where they have been tested.')
f(id='chr710', label='Chromosome 7 / 10 (FISH)', type='select', group=G4, default=NP, options=[
    NP, 'No change detected', 'Combined gain of chromosome 7 and loss of chromosome 10', 'Gain of chromosome 7 only',
    'Loss of chromosome 10 only', CBD], showIf=WT)
f(id='egfr', label='EGFR amplification', type='select', group=G4, default=NP,
  options=[NP, 'Not amplified', 'Amplified', CBD], showIf=WT)
f(id='ezhip', label='EZHIP (immunohistochemistry)', type='select', group=G4, default=NP,
  options=[NP, 'Negative', 'Overexpressed (strong diffuse nuclear staining)', CBD],
  showIf={'field': 'molStatus', 'is': 'Reported'},
  help='Supports a posterior fossa group A ependymoma where H3 K27me3 staining is ambiguous and '
       'methylation profiling is unavailable.')
# The ependymal molecular block. Compartment comes first in this family: a supratentorial tumour is
# tested for ZFTA and YAP1 fusions, a posterior fossa tumour for K27me3 / EZHIP / methylation, a
# spinal tumour for MYCN. Surrogate immunostains stand in for the fusion test where it is
# unavailable (AOSNP-ADAPTR resource levels, https://onlinelibrary.wiley.com/doi/full/10.1111/bpa.70114).
f(id='zfta', label='ZFTA fusion', type='select', group=G4, default=NP, options=[
    NP, 'No fusion detected', 'ZFTA::RELA fusion detected',
    'ZFTA fusion detected, other partner (specify)', CBD],
  showIf={'field': 'molStatus', 'is': 'Reported'},
  help='A ZFTA fusion with supratentorial localisation is the essential criterion for '
       'supratentorial ependymoma, ZFTA fusion-positive. RELA is the commonest partner; MAML2, '
       'MAML3, NCOA1, NCOA2, MN1 and CTNNA2 are also reported. Rare posterior fossa cases carry a '
       'ZFTA fusion and are designated NEC.')
f(id='zftaDetail', label='ZFTA fusion partner (specify)', type='text', group=G4, default='', placeholder='ZFTA::MAML2',
  showIf={'field': 'zfta', 'is': 'ZFTA fusion detected, other partner (specify)'})
f(id='yap1', label='YAP1 fusion', type='select', group=G4, default=NP, options=[
    NP, 'No fusion detected', 'YAP1::MAMLD1 fusion detected',
    'YAP1 fusion detected, other partner (specify)', CBD],
  showIf={'field': 'molStatus', 'is': 'Reported'},
  help='A YAP1 fusion with supratentorial localisation is the essential criterion for '
       'supratentorial ependymoma, YAP1 fusion-positive. YAP1::MAMLD1 is typical, YAP1::FAM118B '
       'less so.')
f(id='yap1Detail', label='YAP1 fusion partner (specify)', type='text', group=G4, default='', placeholder='YAP1::FAM118B',
  showIf={'field': 'yap1', 'is': 'YAP1 fusion detected, other partner (specify)'})
f(id='mycn', label='MYCN amplification', type='select', group=G4, default=NP,
  options=[NP, 'Not amplified', 'Amplified', CBD], showIf={'field': 'molStatus', 'is': 'Reported'},
  help='Amplification with spinal localisation is the essential criterion for spinal ependymoma, '
       'MYCN-amplified. Worth ordering where a spinal ependymoma is high grade or the radiology is '
       'aggressive, because high-grade histology is not always present. Diffuse midline glioma, H3 '
       'K27-altered can also be MYCN-amplified.')
f(id='epIhc', label='Ependymal surrogate immunohistochemistry', type='multiselect', group=G4, default=[], options=[
    'L1CAM positive (strong diffuse)', 'L1CAM negative', 'p65 nuclear expression', 'p65 negative',
    'MYCN positive', 'MYCN negative', 'HOXB13 positive', 'HOXB13 negative'],
  showIf={'field': 'molStatus', 'is': 'Reported'},
  help='Surrogates for the compartment-specific molecular test where that test is unavailable. '
       'L1CAM with nuclear p65 supports a ZFTA fusion supratentorially; both negative points to '
       'YAP1 or to NEC. HOXB13 separates myxopapillary ependymoma from spinal ependymoma.')
f(id='epCnv', label='Copy number (ependymal)', type='multiselect', group=G4, default=[], options=[
    'Gain of 1q', 'Loss of 6q', 'Loss of chromosome 6', 'Loss of 22q',
    'Homozygous deletion of CDKN2A/B', 'Stable genome', 'Chromosomal instability and aneuploidy'],
  showIf={'field': 'molStatus', 'is': 'Reported'},
  help='Additional molecular information rather than type-defining. 1q gain and 6q loss carry a '
       'worse outcome in PFA; 22q loss supports spinal ependymoma; a stable genome fits PFA and '
       'aneuploidy fits PFB.')
# both branches
f(id='tert', label='TERT promoter', type='select', group=G4, default=NP,
  options=[NP, 'No mutation detected', 'Mutation detected (specify)', CBD], showIf={'field': 'molStatus', 'is': 'Reported'})
f(id='tertDetail', label='TERT promoter mutation (specify)', type='text', group=G4, default='', placeholder='C228T',
  showIf={'field': 'tert', 'is': 'Mutation detected (specify)'})
f(id='molOthers', label='Other molecular studies', type='text', group=G4, default='',
  placeholder='MGMT promoter methylated', showIf={'field': 'molStatus', 'is': 'Reported'})
GMETH = 'Layer 4 - DNA methylation profiling'
f(id='methylation', label='DNA methylation profiling', type='select', group=GMETH, default=NP,
  options=[NP, 'Sent, result pending', 'Reported'])
METH = {'field': 'methylation', 'is': 'Reported'}
f(id='methClassifier', label='Classifier and version', type='text', group=GMETH, default='',
  placeholder='DKFZ / Heidelberg brain tumour classifier v12.8', showIf=METH)
f(id='methFamily', label='Methylation class family', type='text', group=GMETH, default='',
  placeholder='glioblastoma, IDH-wildtype', showIf=METH)
f(id='methClass', label='Methylation class', type='text', group=GMETH, default='',
  placeholder='glioblastoma, IDH-wildtype, subclass RTK II', showIf=METH)
f(id='methScore', label='Calibrated score', type='number', group=GMETH, default='', span='half',
  showIf=METH, help='0 to 1. A score below the laboratory threshold may still contribute where the '
                    'other findings support the class; it cannot carry the class on its own.')
f(id='methThreshold', label='Laboratory threshold', type='number', group=GMETH, default='', span='half',
  showIf=METH)
f(id='methQc', label='Quality control', type='select', group=GMETH, default='', options=[
    '', 'Passed', 'Passed with reservations (specify)', 'Failed (specify)'], showIf=METH)
f(id='methQcDetail', label='Quality control (specify)', type='text', group=GMETH, default='',
  showIf={'field': 'methQc', 'is': ['Passed with reservations (specify)', 'Failed (specify)']})

# ---------------- meningioma ----------------
# A separate group, not part of the QMH glioma page. Meningioma grading is subtype-independent in
# WHO CNS5 - "the criteria defining atypical or anaplastic (ie, grade 2 and 3) meningioma should be
# applied regardless of the underlying subtype"
# (https://pmc.ncbi.nlm.nih.gov/articles/PMC8328013/) - so one block of criteria serves every
# subtype, on a stereotactic core and on a craniotomy alike. Each template applies its own
# visibility gate: the biopsy on its `finding` select, the resection on family plus entity.
g('meningioma')
GM = 'Meningioma'
f(id='mgSubtype', label='Subtype', type='select', group=GM, default='Meningothelial', options=[
    'Meningothelial', 'Fibrous', 'Transitional', 'Psammomatous', 'Angiomatous', 'Microcystic',
    'Secretory', 'Lymphoplasmacyte-rich', 'Metaplastic', 'Chordoid', 'Clear cell', 'Papillary',
    'Rhabdoid', 'Atypical', 'Anaplastic'],
  help='Chordoid and clear cell carry CNS WHO grade 2. Papillary and rhabdoid no longer grade on '
       'the morphology alone; they take the grade the criteria give.')
f(id='mgMitoses', label='Mitoses (per 1.6 mm\u00b2, 10 high-power fields)', type='number', group=GM, default='',
  help='4 to 19 is grade 2, 20 or more is grade 3. The full 1.6 mm\u00b2 must be examined; a count '
       'extrapolated from a smaller area cannot carry the grade.')
# The five "soft" criteria, worded as the sources word them. `generators/cns_biopsy.js` maps each
# to its printed phrase, so the option strings can read as criteria without changing the report.
f(id='mgAtypical', label='Atypical features', type='multiselect', group=GM, default=[], options=[
    'High cellularity', 'Small cell change', 'Prominent nucleoli', 'Sheet-like growth',
    'Spontaneous necrosis'],
  help='Three or more of the five carry CNS WHO grade 2. Necrosis counts only when spontaneous; '
       'necrosis after embolisation or radiation does not.')
f(id='mgAnaplasia', label='Frank anaplasia', type='select', group=GM, default='Not identified', options=[
    'Not identified', 'Present', CBD],
  help='Overtly malignant cytology resembling carcinoma, high-grade sarcoma or melanoma. An '
       'independent CNS WHO grade 3 criterion.')
f(id='mgBrain', label='Brain invasion', type='select', group=GM, default='No adjacent brain in the specimen',
  options=['Not identified', 'Present', 'No adjacent brain in the specimen'],
  help='Tumour through the leptomeninges into the subjacent parenchyma. Extension along '
       'Virchow-Robin spaces does not qualify; the pia is intact.')
f(id='mgBone', label='Bone or dural involvement', type='select', group=GM, default='Not applicable', options=[
    'Not applicable', 'Dura involved', 'Bone involved'])
f(id='mgIhc', label='Immunohistochemistry', type='multiselect', group=GM, default=[], options=[
    'EMA positive', 'SSTR2A positive', 'Progesterone receptor positive', 'EMA negative',
    'SSTR2A negative', 'STAT6 negative', 'H3 K27me3 retained', 'H3 K27me3 loss of nuclear expression',
    'BAP1 retained', 'BAP1 loss of nuclear expression', 'SMARCE1 retained',
    'SMARCE1 loss of nuclear expression'])
f(id='mgMolecular', label='Molecular result', type='multiselect', group=GM, default=[], options=[
    'TERT promoter mutation detected', 'CDKN2A/B homozygous deletion detected',
    'CDKN2A/B hemizygous deletion detected', '1p deletion detected', '22q deletion detected',
    'NF2 pathogenic variant detected', 'SMARCE1 alteration detected', 'BAP1 alteration detected',
    'PBRM1 alteration detected', 'TERT promoter wild-type', 'No CDKN2A/B homozygous deletion',
    'No 1p deletion', 'No 22q deletion', 'NF2 wild-type'])

fragment = collections.OrderedDict()
fragment['note'] = ('Shared CNS diagnosis core: the four layers of the QMH Brain > "WHO 2021" form plus '
                    'treatment effect and the two house extras (histological features with the mitotic '
                    'count, and immunohistochemistry). Spliced into schemas/cns_tumour.json and '
                    'schemas/cns_biopsy.json. Edit scripts/build-cns-layers.py, never this file.')
fragment['source'] = {
    'template': 'QMH Cancer Reporting Template - CNS (Common gliomas and ependymomas)',
    'url': 'https://awiloqmh.github.io/CancerReportingTemplate/CNS-Common_gliomas_and_ependymomas.html',
    'name': 'WHO Classification of Tumours of the Central Nervous System, 5th edition (2021); CAP Tumors of the Brain and Spinal Cord 1.0.0.1'
}
fragment['groups'] = GROUPS

with open('schemas/_cns_layers.json', 'w') as fh:
    json.dump(fragment, fh, indent=1, ensure_ascii=False)
    fh.write('\n')
print('groups', {k: len(v) for k, v in GROUPS.items()}, 'total', sum(len(v) for v in GROUPS.values()))
