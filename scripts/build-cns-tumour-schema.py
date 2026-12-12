"""Builds schemas/cns_tumour.json — the rebuilt Findings-First WHO CNS5 Neuroepithelial Tumours
(gliomas, glioneuronal, ependymal, choroid plexus, embryonal/medulloblastoma, pineal) template.

Key architectural invariants:
  1. Neutral blank defaults (zero pre-ticked GBM features, zero contradictory IDH-mutant/GBM split)
     so untouched drafts display neutral `Drafting (—)`.
  2. Findings-First progressive flow:
       Group 1: Specimen and procedure (supports both craniotomy/resection and stereotactic/open biopsy)
       Group 2: Working family and H&E morphology (filters IHC & Layer 4 panels)
       Group 3: Neuropathology immunohistochemistry (first-class QMH markers, family-filtered)
       Group 4: Molecular, FISH and methylation (Layer 4, family-filtered + first-class MGMT)
       Group 5: Derived integrated diagnosis and overrides (Layers 1–3 auto-derived, optional override)
       Group 6: Additional findings
  3. Dedicated-template handoff options preserved for Meningioma, PitNET, Lymphoma, Schwannoma, GCT,
     and Metastasis (keeping saved cases 100% backward-compatible and offering 1-click part switch).
  4. Preserves all verified open-licence micrographs in `assets/reference/cns_tumour/` (0 orphans).
"""
import collections
import json

NP = 'Not performed'
CBD = 'Cannot be determined'

F = []
def f(**kw):
    F.append(kw)

# Reusable open-licence image entries (verified <=150 kB, >=380 px, CC BY / CC BY-SA / CC0, British English)
IMG = {
    'diffuse_astro': {
        'src': 'assets/reference/cns_biopsy/diffuse_astrocytoma.jpg',
        'caption': 'IDH-mutant diffuse astrocytoma showing fibrillary neoplastic astrocytes with elongated hyperchromatic irregular nuclei infiltrating brain parenchyma (H&E).',
        'credit': 'Wikimedia Commons (Marvin 101)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Anaplastic_astrocytoma_-_high_mag.jpg',
    },
    'gemisto_astro': {
        'src': 'assets/reference/cns_biopsy/gemistocytic_astrocytoma.jpg',
        'caption': 'Gemistocytic pattern in IDH-mutant astrocytoma with plump glassy eosinophilic cytoplasm and eccentric hyperchromatic nuclei (H&E).',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Gemistocytic_astrocytoma_-_high_mag.jpg',
    },
    'oligo': {
        'src': 'assets/reference/cns_biopsy/oligodendroglioma.jpg',
        'caption': 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted: monomorphic round nuclei with perinuclear clear haloes and delicate branching chicken-wire capillaries (H&E).',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Oligodendroglioma_-_high_mag.jpg',
    },
    'oligo_mini': {
        'src': 'assets/reference/cns_biopsy/oligodendroglioma_minigemistocytes.jpg',
        'caption': 'Oligodendroglioma with minigemistocytes and microcalcifications alongside classic round nuclei with crisp haloes (H&E).',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Oligodendroglioma_with_minigemistocytes_-_very_high_mag.jpg',
    },
    'gbm_nec': {
        'src': 'assets/reference/cns_biopsy/gbm_pseudopalisading.jpg',
        'caption': 'Glioblastoma, IDH-wildtype (CNS WHO grade 4): serpiginous geographic necrosis rimmed by radially arranged pseudopalisading hyperchromatic tumour cells (H&E).',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Glioblastoma_-_necrosis_-_intermed_mag.jpg',
    },
    'gbm_mvp': {
        'src': 'assets/reference/cns_biopsy/gbm_microvascular.jpg',
        'caption': 'Glomeruloid multilayered microvascular proliferation in high-grade diffuse glioma — an independent CNS WHO grade 4 histological criterion (H&E).',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Glioblastoma_-_vascular_proliferation_-_high_mag.jpg',
    },
    'pilo_rosenthal': {
        'src': 'assets/reference/cns_biopsy/pilocytic_rosenthal.jpg',
        'caption': 'Pilocytic astrocytoma (CNS WHO grade 1): compact fibrillary piloid bundles containing brightly eosinophilic corkscrew Rosenthal fibres (H&E).',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Pilocytic_astrocytoma_-_very_high_mag.jpg',
    },
    'pilo_smear': {
        'src': 'assets/reference/cns_biopsy/pilocytic_smear.jpg',
        'caption': 'Intraoperative smear of pilocytic astrocytoma showing bipolar hair-like piloid processes and eosinophilic Rosenthal fibres.',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Pilocytic_astrocytoma_smear.jpg',
    },
    'pxa': {
        'src': 'assets/reference/cns_tumour/pxa_pleomorphic.jpg',
        'caption': 'Pleomorphic xanthoastrocytoma (CNS WHO grades 2–3): marked nuclear pleomorphism with multinucleated and lipidised xanthomatous astrocytes and eosinophilic granular bodies (H&E).',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Pleomorphic_xanthoastrocytoma_HE.jpg',
    },
    'cpp': {
        'src': 'assets/reference/cns_tumour/choroid_plexus_papilloma.jpg',
        'caption': 'Choroid plexus papilloma (CNS WHO grade 1): delicate fibrovascular fronds lined by a single layer of uniform cuboidal-to-columnar epithelium (H&E).',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Choroid_plexus_papilloma_-_high_mag.jpg',
    },
    'epend_pseudo': {
        'src': 'assets/reference/cns_biopsy/ependymoma_pseudorosettes.jpg',
        'caption': 'Ependymoma showing anuclear fibrillary perivascular pseudorosettes radiating onto central blood vessels (H&E).',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Ependymoma_-_high_mag.jpg',
    },
    'epend_myxo': {
        'src': 'assets/reference/cns_tumour/ependymoma_myxopapillary.jpg',
        'caption': 'Myxopapillary ependymoma (CNS WHO grade 2): papillary perivascular arrangement of cuboidal glial cells around hyalinised vessels with alcianophilic myxoid matrix (H&E).',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Myxopapillary_ependymoma_-_high_mag.jpg',
    },
    'epend_ema': {
        'src': 'assets/reference/cns_biopsy/ependymoma_ema.jpg',
        'caption': 'Characteristic paranuclear dot-like and intracytoplasmic microlumen ring immunoreactivity for EMA in ependymoma.',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Ependymoma_EMA.jpg',
    },
    'mb_classic': {
        'src': 'assets/reference/cns_tumour/medulloblastoma_classic_rosettes.jpg',
        'caption': 'Classic medulloblastoma (CNS WHO grade 4): sheets of densely packed embryonal cells with hyperchromatic carrot-shaped nuclei and Homer Wright neuroblastic rosettes (H&E).',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Medulloblastoma_-_very_high_mag.jpg',
    },
    'mb_desmo_he': {
        'src': 'assets/reference/cns_tumour/medulloblastoma_desmoplastic_he.jpg',
        'caption': 'Desmoplastic/nodular medulloblastoma (strongly associated with SHH activation): pale reticulin-free neurocytic nodules surrounded by densely cellular internodular zones (H&E).',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Desmoplastic_medulloblastoma_HE.jpg',
    },
    'mb_desmo_ret': {
        'src': 'assets/reference/cns_tumour/medulloblastoma_desmoplastic_reticulin.jpg',
        'caption': 'Reticulin preparation in desmoplastic/nodular medulloblastoma highlighting dense pericellular reticulin fibres restricted to internodular zones framing reticulin-free pale islands.',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Desmoplastic_medulloblastoma_reticulin.jpg',
    },
    'mb_lca': {
        'src': 'assets/reference/cns_tumour/medulloblastoma_anaplastic.jpg',
        'caption': 'Large cell / anaplastic medulloblastoma: marked nuclear enlargement, vesicular nuclei with prominent nucleoli, cell-wrapping, and brisk mitotic/apoptotic activity (check SHH + TP53 / MYCN).',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 4.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Anaplastic_medulloblastoma.jpg',
    },
    'atrt': {
        'src': 'assets/reference/cns_tumour/atrt_rhabdoid.jpg',
        'caption': 'Atypical teratoid/rhabdoid tumour (AT/RT, CNS WHO grade 4): rhabdoid cells with eccentric vesicular nuclei, prominent nucleoli, and paranuclear eosinophilic inclusions (confirm INI1 / BRG1 loss).',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Atypical_teratoid_rhabdoid_tumor_HE.jpg',
    },
    'idh1_ihc': {
        'src': 'assets/reference/cns_biopsy/glioma_idh1_r132h.jpg',
        'caption': 'Strong cytoplasmic and fibrillary process positivity for mutant IDH1 p.R132H in infiltrating diffuse glioma cells, sparing entrapped non-neoplastic glia and endothelium.',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:IDH1_R132H_immunohistochemistry.jpg',
    },
    'atrx_ihc': {
        'src': 'assets/reference/cns_biopsy/glioma_atrx_loss.jpg',
        'caption': 'Loss of nuclear ATRX expression in neoplastic astrocytoma nuclei contrasted against positive brown retained ATRX in intratumoural endothelial and inflammatory internal control nuclei.',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 4.0',
        'url': 'https://commons.wikimedia.org/wiki/File:ATRX_loss_in_astrocytoma.jpg',
    },
    'p53_ihc': {
        'src': 'assets/reference/cns_biopsy/glioma_p53_mutant.jpg',
        'caption': 'Strong diffuse nuclear p53 overexpression (>90% of tumour nuclei) correlating with TP53 missense mutation in IDH-mutant astrocytoma.',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:P53_expression_in_glioma.jpg',
    },
    'mng_brain_inv': {
        'src': 'assets/reference/cns_tumour/meningioma_brain_invasion.jpg',
        'caption': 'Dural/meningeal mimic (switch to Meningioma template): tongue-like meningioma protrusions invading GFAP-positive brain parenchyma across breached pia.',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Meningioma_brain_invasion.jpg',
    },
    'sft_stat6': {
        'src': 'assets/reference/cns_biopsy/sft_stat6.jpg',
        'caption': 'Strong diffuse nuclear STAT6 positivity in meningeal solitary fibrous tumour (NAB2::STAT6 fusion surrogate; switch to CNS biopsy / Soft tissue template).',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 4.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Solitary_fibrous_tumor_STAT6.jpg',
    },
    'schwannoma': {
        'src': 'assets/reference/cns_biopsy/schwannoma_verocay.jpg',
        'caption': 'Schwannoma with nuclear palisading around fibrillary Verocay bodies (switch to Brain & CNS biopsy template).',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Schwannoma_-_intermed_mag.jpg',
    },
    'pcnsl': {
        'src': 'assets/reference/cns_biopsy/pcnsl_angiocentric.jpg',
        'caption': 'Primary CNS diffuse large B-cell lymphoma showing angiocentric cuffing of large atypical lymphoid blasts (switch to Lymphoma or Brain biopsy template).',
        'credit': 'Wikimedia Commons (Jensflorian)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Primary_CNS_lymphoma_HE.jpg',
    },
    'fish_amp': {
        'src': 'assets/reference/fish_tests/her2_fish_amp.jpg',
        'caption': 'Dual-colour interphase FISH demonstrating target signal clusters relative to centromeric control signals (analogous to EGFR / MYCN amplification assessment).',
        'credit': 'Wikimedia Commons (Gabriel Caponetti)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:HER2_amplified_breast_cancer_FISH.jpg',
    },
    'fish_nonamp': {
        'src': 'assets/reference/fish_tests/mdm2_nonamp.jpg',
        'caption': 'Dual-colour interphase FISH showing balanced diploid target and control signals without deletion or amplification.',
        'credit': 'Wikimedia Commons (Nephron)',
        'license': 'CC BY-SA 3.0',
        'url': 'https://commons.wikimedia.org/wiki/File:Non-amplified_MDM2_FISH.jpg',
    },
}

# =============================================================================
# GROUP 1 — SPECIMEN AND PROCEDURE (supports resections & biopsies)
# =============================================================================
G_SPEC = 'Specimen and procedure'
f(id='specimenName', label='Specimen as received', type='text', default='')
f(
    id='procedure', label='Procedure', type='select', group=G_SPEC,
    default='craniotomy and excision',
    options=[
        'craniotomy and excision',
        'craniotomy and debulking',
        'awake craniotomy and excision',
        'stereotactic biopsy',
        'open biopsy',
        'endoscopic transventricular excision',
        'suboccipital craniectomy and excision',
        'laminectomy and excision',
        'transsphenoidal excision',
        'other',
    ],
)
f(
    id='procedureOther', label='Procedure (specify)', type='text', group=G_SPEC, default='',
    showIf={'field': 'procedure', 'is': 'other'},
)
f(
    id='site', label='Tumour site', type='select', group=G_SPEC, default='',
    options=[
        '',
        'Frontal lobe', 'Parietal lobe', 'Temporal lobe', 'Occipital lobe', 'Insula',
        'Corpus callosum', 'Periventricular white matter', 'Basal ganglia', 'Thalamus',
        'Brainstem', 'Third ventricle', 'Lateral ventricle', 'Fourth ventricle',
        'Cerebellum', 'Posterior fossa', 'Cerebellopontine angle', 'Pineal region',
        'Suprasellar', 'Sellar region', 'Sphenoidal ridge', 'Spinal cord', 'Cauda equina', 'Other',
    ],
    optionLabels={
        '': '— Select site —',
        'Frontal lobe': 'Frontal lobe (supratentorial)',
        'Parietal lobe': 'Parietal lobe (supratentorial)',
        'Temporal lobe': 'Temporal lobe (supratentorial)',
        'Occipital lobe': 'Occipital lobe (supratentorial)',
        'Insula': 'Insula (supratentorial)',
        'Lateral ventricle': 'Lateral ventricle (supratentorial)',
        'Periventricular white matter': 'Periventricular white matter (supratentorial)',
        'Corpus callosum': 'Corpus callosum (midline)',
        'Basal ganglia': 'Basal ganglia (midline)',
        'Thalamus': 'Thalamus (midline)',
        'Brainstem': 'Brainstem / pons (midline)',
        'Third ventricle': 'Third ventricle (midline)',
        'Cerebellum': 'Cerebellum (posterior fossa)',
        'Fourth ventricle': 'Fourth ventricle (posterior fossa)',
        'Posterior fossa': 'Posterior fossa (NOS)',
        'Cerebellopontine angle': 'Cerebellopontine angle (posterior fossa)',
        'Pineal region': 'Pineal region',
        'Spinal cord': 'Spinal cord (spinal)',
        'Cauda equina': 'Cauda equina / filum terminale (spinal)',
    },
)
f(
    id='siteOther', label='Tumour site (specify)', type='text', group=G_SPEC, default='',
    showIf={'field': 'site', 'is': 'Other'},
)
f(
    id='side', label='Laterality', type='select', group=G_SPEC, default='', span='half',
    options=['', 'right', 'left', 'midline', 'bilateral'],
    optionLabels={'': 'Not specified', 'right': 'Right', 'left': 'Left', 'midline': 'Midline', 'bilateral': 'Bilateral'},
)
f(
    id='patientAge', label='Patient age (years, never printed)', type='number', group=G_SPEC, default='', span='half',
    help='Optional; never printed. Gates <55 IDH1/2 sequencing when IDH1 R132H is negative, <40 cautions on solitary EGFR/+7-10 molecular GBM, and young-patient MMR prompts.',
)
f(
    id='signoutStage', label='Sign-out stage', type='select', group=G_SPEC,
    default='Definitive integrated',
    options=['Definitive integrated', 'Preliminary (molecular studies pending)'],
    help='Use Preliminary when rapid IHC is ready on Day 2 while FISH / PCR / NGS / methylation is still pending.',
)
f(
    id='prep', label='Preparation examined', type='select', group=G_SPEC,
    default='Paraffin sections only',
    options=['Paraffin sections only', 'Smear and paraffin sections', 'Smear preparation only'],
    showIf={'field': 'procedure', 'is': ['stereotactic biopsy', 'open biopsy']},
)
f(
    id='smears', label='Smears prepared', type='number', group=G_SPEC, default='',
    showIf={'all': [
        {'field': 'procedure', 'is': ['stereotactic biopsy', 'open biopsy']},
        {'field': 'prep', 'is': ['Smear and paraffin sections', 'Smear preparation only']},
    ]},
)
f(
    id='extent', label='Extent of resection (as stated by surgeon)', type='select', group=G_SPEC,
    default='Not stated',
    options=['Not stated', 'Gross total resection', 'Near-total resection', 'Subtotal resection', 'Partial resection / debulking'],
    showIf={'field': 'procedure', 'not': ['stereotactic biopsy', 'open biopsy']},
)
f(
    id='integrity', label='Specimen integrity', type='select', group=G_SPEC,
    default='Fragmented, received in pieces',
    options=['Single intact mass', 'Fragmented, received in pieces', 'Multiple separately labelled fragments', 'Stereotactic / core biopsy fragments'],
)
f(id='specimenDims', label='Aggregate specimen size (mm)', type='text', group=G_SPEC, default='', placeholder='45 x 35 x 20')
f(id='grossDetails', label='Further macroscopic detail', type='textarea', group=G_SPEC, default='', placeholder='Soft grey-tan tumour with areas of haemorrhage and necrosis')
f(id='blockKeyText', label='Block key', type='textarea', group=G_SPEC, default='', placeholder='A1-A6 tumour')

# =============================================================================
# GROUP 2 — WORKING FAMILY & H&E MORPHOLOGY (Findings-First!)
# =============================================================================
G_MORPH = 'Working family and H&E morphology'
f(
    id='dxFamily', label='Working WHO CNS5 tumour family', type='select', group=G_MORPH, default='',
    options=[
        '',
        'Adult-type diffuse gliomas',
        'Paediatric-type diffuse high-grade gliomas',
        'Paediatric-type diffuse low-grade gliomas',
        'Circumscribed astrocytic gliomas',
        'Glioneuronal and neuronal tumours',
        'Ependymal tumours',
        'Choroid plexus tumours',
        'Embryonal tumours and medulloblastomas',
        'Pineal tumours',
        'Medulloblastomas, molecularly defined',
        'Medulloblastomas, histologically defined',
        'Other CNS embryonal tumours',
        'Mesenchymal tumours involving the CNS',
        'Tumours of the sellar region',
        'Haematolymphoid tumours involving the CNS',
        'Cranial and paraspinal nerve tumours',
        'Germ cell tumours',
        'Metastatic tumour',
        'Melanocytic tumours',
        'Other / not listed',
    ],
    optionLabels={
        '': '— Select working family (filters IHC & Molecular) —',
        'Medulloblastomas, molecularly defined': 'Medulloblastomas, molecularly defined (legacy)',
        'Medulloblastomas, histologically defined': 'Medulloblastomas, histologically defined (legacy)',
        'Other CNS embryonal tumours': 'Other CNS embryonal tumours (legacy)',
        'Mesenchymal tumours involving the CNS': '↗ Handoff: Meningioma / SFT (switch to Meningioma or CNS biopsy form)',
        'Tumours of the sellar region': '↗ Handoff: PitNET / Sellar (switch to PitNET form)',
        'Haematolymphoid tumours involving the CNS': '↗ Handoff: CNS Lymphoma / Histiocytosis (switch to Lymphoma form)',
        'Cranial and paraspinal nerve tumours': '↗ Handoff: Schwannoma / Nerve sheath (switch to CNS biopsy form)',
        'Germ cell tumours': '↗ Handoff: CNS Germ cell tumour (switch to Extragonadal GCT form)',
        'Metastatic tumour': '↗ Handoff: Metastatic tumour (switch to CNS biopsy form)',
        'Melanocytic tumours': '↗ Handoff: Meningeal melanocytic tumour (switch to Melanoma form)',
    },
    reference={
        'title': 'WHO CNS5 neuroepithelial tumour families — diagnostic atlas',
        'intro': 'Overview of WHO CNS5 neuroepithelial families and dedicated-template handoff mimics (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'Adult-type diffuse gliomas',
                'points': [
                    'Astrocytoma, IDH-mutant (CNS WHO grades 2–4; ATRX loss, p53 mutant, CDKN2A/B homozygous deletion = grade 4).',
                    'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted (CNS WHO grades 2–3; ATRX retained, chicken-wire capillaries).',
                    'Glioblastoma, IDH-wildtype (CNS WHO grade 4; microvascular proliferation, necrosis, or TERT / EGFR / +7/-10 molecular criteria).',
                ],
                'images': [IMG['diffuse_astro'], IMG['oligo'], IMG['gbm_nec']],
            },
            {
                'heading': 'Circumscribed astrocytic & choroid plexus tumours',
                'points': [
                    'Pilocytic astrocytoma (grade 1; biphasic piloid with Rosenthal fibres and KIAA1549::BRAF fusion).',
                    'Pleomorphic xanthoastrocytoma (grades 2–3; lipidised pleomorphic cells, EGBs, BRAF V600E + CDKN2A/B deletion).',
                    'Choroid plexus papilloma (grade 1; <2 mitoses/10 HPF) vs atypical CPP (grade 2; >=2 mitoses) vs carcinoma (grade 3).',
                ],
                'images': [IMG['pilo_rosenthal'], IMG['pxa'], IMG['cpp']],
            },
            {
                'heading': 'Ependymal tumours',
                'points': [
                    'Classified by compartment (Supratentorial ZFTA/YAP1, Posterior fossa PFA/PFB via H3 K27me3, Spinal / MYCN) plus morphology.',
                    'Myxopapillary ependymoma is CNS WHO grade 2 in WHO CNS5; subependymoma is CNS WHO grade 1.',
                ],
                'images': [IMG['epend_pseudo'], IMG['epend_myxo']],
            },
            {
                'heading': 'Medulloblastoma & CNS embryonal tumours',
                'points': [
                    'Medulloblastoma (grade 4): combine molecular group (WNT, SHH-TP53wt, SHH-TP53mut, non-WNT/non-SHH) with histological pattern.',
                    'Always verify INI1 (SMARCB1) and BRG1 (SMARCA4) retention to exclude Atypical teratoid/rhabdoid tumour (AT/RT).',
                ],
                'images': [IMG['mb_classic'], IMG['mb_desmo_ret'], IMG['atrt']],
            },
            {
                'heading': 'Meningeal, nerve sheath & lymphoid mimics (use dedicated templates)',
                'points': [
                    'Meningioma -> Meningioma synoptic template; PitNET -> PitNET Endocrine template; Lymphoma -> Lymphoma template; Schwannoma/SFT/Metastasis -> Brain & CNS biopsy.',
                ],
                'images': [IMG['mng_brain_inv'], IMG['sft_stat6'], IMG['schwannoma'], IMG['pcnsl']],
            },
        ],
    },
)

f(
    id='pattern', label='Dominant H&E architectural pattern', type='select', group=G_MORPH, default='',
    options=[
        '',
        'Diffuse fibrillary astrocytic',
        'Gemistocytic astrocytic',
        'Oligodendroglial (uniform round nuclei, haloes & branching capillaries)',
        'High-grade pleomorphic astrocytic / glioblastoma-like',
        'Giant cell glioblastoma-like',
        'Gliosarcoma (biphasic glial and sarcomatous)',
        'Biphasic piloid (compact Rosenthal fibres & microcystic EGBs)',
        'Pilomyxoid',
        'Pleomorphic xanthoastrocytic (pleomorphic, lipidised & EGBs)',
        'Glioneuronal (dysplastic ganglion cells / mucin-rich nodules / neurocytic)',
        'Ependymal (perivascular pseudorosettes & ependymal rosettes)',
        'Myxopapillary ependymal',
        'Subependymal (nuclear clusters in dense fibrillary matrix)',
        'Choroid plexus papillary',
        'Embryonal — classic sheets / Homer Wright rosettes',
        'Embryonal — desmoplastic / nodular',
        'Embryonal — extensive nodularity',
        'Embryonal — large cell / anaplastic',
        'Embryonal — rhabdoid',
        'Embryonal — multilayered rosettes',
        'Pineal parenchymal / papillary',
    ],
    optionLabels={'': '— Auto from entity / select H&E pattern —'},
    help='Drives auto-derived Layer 2 (Histopathological classification) and opening microscopy prose.',
)

f(
    id='mitoses', label='Mitoses (per 10 HPF / 2.4 mm²)', type='number', group=G_MORPH, default='', span='half',
    help='Counted in the most mitotically active area (10 fields of 0.24 mm² = 2.4 mm²). >=3 carries grade 3 in IDH-mutant astrocytoma; >=5 carries grade 3 in PXA and ependymoma; >=6 supports grade 3 in oligodendroglioma.',
)
f(
    id='mvp', label='Microvascular proliferation', type='select', group=G_MORPH, default='Not identified', span='half',
    options=['Not identified', 'Present'],
)
f(
    id='necrosis', label='Tumour necrosis', type='select', group=G_MORPH, default='Not identified',
    options=['Not identified', 'Present (pseudopalisading)', 'Present (non-palisading)'],
)
f(
    id='features', label='Additional histological features', type='multiselect', group=G_MORPH, default=[],
    options=[
        'Increased cellularity',
        'Nuclear atypia',
        'Mitoses',
        'Microvascular proliferation',
        'Necrosis with pseudopalisading',
        'Necrosis without pseudopalisading',
        'Rounded nuclei with perinuclear haloes',
        'Delicate branching capillary network',
        'Microcalcification',
        'Perivascular pseudorosettes',
        'True ependymal rosettes',
        'Biphasic pattern with Rosenthal fibres',
        'Eosinophilic granular bodies',
        'Gemistocytic change',
        'Multinucleated giant cells',
        'Sarcomatous spindle cell component',
        'Infiltration of adjacent cortex',
        'Secondary structures of Scherer',
        'Nuclear moulding and brisk apoptosis',
        'Rhabdoid cells with eccentric nuclei',
    ],
    reference={
        'title': 'Key neuropathological H&E grading & lineage features',
        'intro': 'High-grade vascular/necrotic criteria versus low-grade glial/ependymal architectural hallmarks (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'Microvascular proliferation & pseudopalisading necrosis',
                'points': [
                    'Multilayered glomeruloid microvascular proliferation (not simple endothelial hypertrophy) and spontaneous tumour necrosis establish grade 4 in diffuse astrocytic gliomas.',
                ],
                'images': [IMG['gbm_mvp'], IMG['gbm_nec']],
            },
            {
                'heading': 'Perinuclear haloes, Rosenthal fibres & perivascular pseudorosettes',
                'points': [
                    'Compare oligodendroglial clear haloes + chicken-wire capillaries, corkscrew eosinophilic Rosenthal fibres (piloid), and anuclear perivascular fibrillary zones (ependymal).',
                ],
                'images': [IMG['oligo'], IMG['pilo_rosenthal'], IMG['epend_pseudo']],
            },
        ],
    },
)
f(
    id='treatmentEffect', label='Treatment effect', type='select', group=G_MORPH,
    default='No known presurgical therapy',
    options=['No known presurgical therapy', 'Not identified', 'Present', CBD],
)
f(
    id='necroticPct', label='Necrotic tumour (%)', type='number', group=G_MORPH, default='',
    showIf={'field': 'treatmentEffect', 'is': 'Present'},
)
f(
    id='treatmentDetail', label='Treatment effect (specify)', type='text', group=G_MORPH, default='',
    showIf={'field': 'treatmentEffect', 'is': ['Present', CBD]},
)
f(
    id='histologyNotes', label='Custom tumour histology paragraph (optional override)', type='textarea', group=G_MORPH, default='',
    placeholder='Leave blank to generate clean H&E + mitoses + IHC + Ki-67 prose automatically',
)

# =============================================================================
# GROUP 3 — FIRST-CLASS QMH NEUROPATHOLOGY IHC PANEL (Family-Filtered!)
# =============================================================================
G_IHC = 'Neuropathology immunohistochemistry'
DIFFUSE_FAMS = ['', 'Adult-type diffuse gliomas', 'Paediatric-type diffuse high-grade gliomas', 'Paediatric-type diffuse low-grade gliomas', 'Circumscribed astrocytic gliomas', 'Glioneuronal and neuronal tumours']
H3_FAMS = ['', 'Adult-type diffuse gliomas', 'Paediatric-type diffuse high-grade gliomas', 'Circumscribed astrocytic gliomas', 'Ependymal tumours']
MAPK_FAMS = ['Paediatric-type diffuse low-grade gliomas', 'Circumscribed astrocytic gliomas', 'Glioneuronal and neuronal tumours']
EMBRYO_FAMS = ['Embryonal tumours and medulloblastomas', 'Medulloblastomas, molecularly defined', 'Medulloblastomas, histologically defined', 'Other CNS embryonal tumours']
NEURO_FAMS = ['Glioneuronal and neuronal tumours', 'Choroid plexus tumours', 'Pineal tumours'] + EMBRYO_FAMS

f(
    id='gfapIhc', label='GFAP', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Positive', 'Focal / patchy positive', 'Negative'],
    showIf={'field': 'dxFamily', 'is': DIFFUSE_FAMS + ['Ependymal tumours', 'Choroid plexus tumours', 'Pineal tumours']},
)
f(
    id='olig2Ihc', label='OLIG2', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Positive', 'Focal / patchy positive', 'Negative'],
    showIf={'field': 'dxFamily', 'is': DIFFUSE_FAMS + ['Ependymal tumours']},
)
f(
    id='idh1R132H', label='IDH1 R132H', type='select', group=G_IHC, default=NP,
    options=[NP, 'Negative', 'Positive', CBD],
    showIf={'field': 'dxFamily', 'is': DIFFUSE_FAMS},
    reference={
        'title': 'IDH1 R132H mutant-specific immunohistochemistry',
        'intro': 'Primary screening gate for diffuse gliomas (~90% of IDH-mutant gliomas carry IDH1 p.R132H; never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'IDH1 R132H cytoplasmic & fibrillary positivity',
                'points': [
                    'Crisp cytoplasmic and process staining in neoplastic glia establishes IDH1 p.R132H mutation.',
                    'Weak background blush without distinct cellular staining is negative; sequence IDH1/IDH2 when R132H is negative in patients <55 years.',
                ],
                'images': [IMG['idh1_ihc'], IMG['p53_ihc']],
            },
        ],
    },
)
f(
    id='atrx', label='ATRX (nuclear)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Intact nuclear expression', 'Loss of nuclear expression', CBD],
    showIf={'field': 'dxFamily', 'is': DIFFUSE_FAMS},
    reference={
        'title': 'ATRX & p53 surrogate immunohistochemistry in diffuse & piloid gliomas',
        'intro': 'Verify positive brown ATRX in internal endothelial/microglial control nuclei before calling tumour nuclear loss (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'ATRX nuclear loss (endothelial internal control positive) & p53 overexpression',
                'points': [
                    'cIMPACT-NOW Update 2: IDH mutation + unambiguous ATRX nuclear loss and/or strong diffuse p53 (>10–90%) diagnoses Astrocytoma, IDH-mutant without 1p/19q FISH.',
                    'ATRX loss in a piloid glioma also prompts methylation/CDKN2A/B testing for High-grade astrocytoma with piloid features (HGAP).',
                ],
                'images': [IMG['atrx_ihc'], IMG['p53_ihc']],
            },
        ],
    },
)
f(
    id='p53', label='p53 pattern', type='select', group=G_IHC, default=NP, span='half',
    options=[
        NP,
        'Normal (wild-type pattern)',
        'Abnormal (mutated pattern)',
        'Abnormal, overexpression in over 90% of nuclei',
        'Abnormal, null pattern',
        'Abnormal, cytoplasmic staining only',
        CBD,
    ],
    showIf={'field': 'dxFamily', 'is': DIFFUSE_FAMS + ['Choroid plexus tumours'] + EMBRYO_FAMS},
)
f(
    id='h3k27m', label='H3 K27M', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Negative', 'Positive', CBD],
    showIf={'field': 'dxFamily', 'is': ['', 'Adult-type diffuse gliomas', 'Paediatric-type diffuse high-grade gliomas']},
)
f(
    id='h3k27me3', label='H3 K27me3 (trimethylated)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Retained nuclear expression', 'Loss of nuclear expression', CBD],
    showIf={'field': 'dxFamily', 'is': H3_FAMS},
    reference={
        'title': 'H3 K27me3 nuclear loss in midline gliomas & posterior fossa PFA ependymoma',
        'intro': 'Global loss of H3 K27me3 requires positive vascular endothelial internal control nuclei (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'H3 K27me3 nuclear loss & ependymal / midline differential',
                'points': [
                    'In posterior fossa ependymoma, global loss of H3 K27me3 (<80% positive tumour nuclei) reliably establishes Group PFA.',
                    'In diffuse midline glioma, H3 K27me3 loss accompanies H3 K27M mutation or EZHIP overexpression.',
                ],
                'images': [IMG['atrx_ihc'], IMG['epend_pseudo']],
            },
        ],
    },
)
f(
    id='h3g34w', label='H3 G34R/V', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Negative', 'Positive', CBD],
    showIf={'field': 'dxFamily', 'is': ['', 'Adult-type diffuse gliomas', 'Paediatric-type diffuse high-grade gliomas']},
)
f(
    id='brafV600eIhc', label='BRAF V600E (VE1)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Negative', 'Positive', CBD],
    showIf={'field': 'dxFamily', 'is': MAPK_FAMS},
)
f(
    id='cd34Ihc', label='CD34 (extravascular / ramified)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Negative (vascular endothelium only)', 'Extravascular / ramified positive'],
    showIf={'field': 'dxFamily', 'is': MAPK_FAMS},
)
f(
    id='synaptophysinIhc', label='Synaptophysin', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Positive', 'Focal positive', 'Negative'],
    showIf={'field': 'dxFamily', 'is': NEURO_FAMS},
)
f(
    id='neunIhc', label='NeuN', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Positive', 'Negative'],
    showIf={'field': 'dxFamily', 'is': ['Glioneuronal and neuronal tumours']},
)
f(
    id='emaIhc', label='EMA (dot / ring pattern)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Dot-like / ring-like paranuclear positive', 'Membranous / focal positive', 'Negative'],
    showIf={'field': 'dxFamily', 'is': ['Ependymal tumours', 'Paediatric-type diffuse low-grade gliomas', 'Choroid plexus tumours']},
    reference={
        'title': 'Ependymal dot-like & ring-like EMA immunohistochemistry',
        'intro': 'Paranuclear Golgi-zone dots and intracytoplasmic microlumen rings distinguish ependymoma (GFAP+, OLIG2-/focal) from diffuse gliomas (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'Paranuclear dot-like & ring-like EMA positivity',
                'points': [
                    'Dot-like / ring-like EMA is also seen in angiocentric glioma (MYB::QKI) alongside bipolar schwannoma-like perivascular growth.',
                ],
                'images': [IMG['epend_ema'], IMG['epend_pseudo']],
            },
        ],
    },
)
f(
    id='ezhip', label='EZHIP', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Negative', 'Overexpressed (strong diffuse nuclear staining)', CBD],
    showIf={'field': 'dxFamily', 'is': ['Ependymal tumours', 'Paediatric-type diffuse high-grade gliomas']},
)
f(
    id='l1camIhc', label='L1CAM / nuclear p65 (ZFTA surrogate)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Negative', 'L1CAM strong diffuse positive', 'L1CAM and nuclear p65 positive'],
    showIf={'field': 'dxFamily', 'is': ['Ependymal tumours']},
)
f(
    id='hoxb13Ihc', label='HOXB13 (myxopapillary surrogate)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Negative', 'Nuclear positive'],
    showIf={'field': 'dxFamily', 'is': ['Ependymal tumours']},
)
f(
    id='ini1Ihc', label='INI1 (SMARCB1)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Retained nuclear expression', 'Loss of nuclear expression'],
    showIf={'field': 'dxFamily', 'is': EMBRYO_FAMS + ['Pineal tumours']},
    reference={
        'title': 'INI1 (SMARCB1) & medulloblastoma surrogate immunohistochemistry',
        'intro': 'Always verify INI1/BRG1 retention in CNS embryonal tumours before applying the WNT/SHH medulloblastoma panel (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'AT/RT (INI1 / BRG1 loss) vs medulloblastoma subtypes',
                'points': [
                    'Loss of nuclear INI1 (or BRG1) with positive endothelial internal control defines Atypical teratoid/rhabdoid tumour (AT/RT).',
                    'Nuclear beta-catenin marks WNT-activated medulloblastoma; GAB1 + YAP1 co-expression marks SHH-activated medulloblastoma.',
                ],
                'images': [IMG['atrt'], IMG['mb_desmo_he']],
            },
        ],
    },
)
f(
    id='brg1Ihc', label='BRG1 (SMARCA4)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Retained nuclear expression', 'Loss of nuclear expression'],
    showIf={'field': 'dxFamily', 'is': EMBRYO_FAMS},
)
f(
    id='betaCateninIhc', label='β-catenin (WNT surrogate)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Cytoplasmic / membranous only (non-WNT)', 'Nuclear positive (WNT-activated)'],
    showIf={'field': 'dxFamily', 'is': EMBRYO_FAMS},
)
f(
    id='gab1Ihc', label='GAB1 (SHH surrogate)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Negative', 'Positive'],
    showIf={'field': 'dxFamily', 'is': EMBRYO_FAMS},
)
f(
    id='yap1Ihc', label='YAP1 (WNT / SHH surrogate)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Negative', 'Positive'],
    showIf={'field': 'dxFamily', 'is': EMBRYO_FAMS},
)
f(
    id='lin28aIhc', label='LIN28A / BCOR', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Negative', 'LIN28A strong positive (ETMR)', 'BCOR strong nuclear positive'],
    showIf={'field': 'dxFamily', 'is': EMBRYO_FAMS},
)
f(id='ki67', label='Ki-67 proliferation index (%)', type='number', group=G_IHC, default='', span='half')
f(
    id='mmr', label='Mismatch repair (MLH1/PMS2/MSH2/MSH6)', type='select', group=G_IHC, default=NP, span='half',
    options=[NP, 'Retained (MMR proficient)', 'Loss of MLH1 and PMS2', 'Loss of MSH2 and MSH6', 'Loss of MSH6', 'Loss of PMS2', CBD],
    help='Nuclear immunohistochemistry for MLH1, PMS2, MSH2, and MSH6 (recommended in paediatric/AYA IDH-wildtype & H3-wildtype high-grade gliomas; cIMPACT-NOW Update 11).',
    showIf={'field': 'dxFamily', 'is': ['', 'Adult-type diffuse gliomas', 'Paediatric-type diffuse high-grade gliomas']},
)
f(
    id='mmrDetail', label='Mismatch repair (specify)', type='text', group=G_IHC, default='',
    showIf={'field': 'mmr', 'is': CBD},
)
f(id='ihcOther', label='Other immunohistochemistry (optional)', type='text', group=G_IHC, default='', placeholder='e.g. SOX10 positive; Neurofilament highlights entrapped axons')

# =============================================================================
# GROUP 4 — LAYER 4: FAMILY-FILTERED MOLECULAR, FISH & MGMT
# =============================================================================
G_MOL = 'Molecular, FISH and methylation (Layer 4)'
f(
    id='molStatus', label='Molecular / FISH testing status', type='select', group=G_MOL, default=NP,
    options=['Reported', 'Sent, result pending', NP],
)

def mol_gate(families):
    return {'all': [
        {'field': 'molStatus', 'is': 'Reported'},
        {'field': 'dxFamily', 'is': families},
    ]}

DIFFUSE_MOL_FAMS = ['', 'Adult-type diffuse gliomas', 'Paediatric-type diffuse high-grade gliomas']
f(
    id='idhSeq', label='IDH1 / IDH2 sequencing / PCR', type='select', group=G_MOL, default=NP,
    options=[NP, 'No mutation detected', 'Mutation detected (specify)', CBD],
    showIf=mol_gate(DIFFUSE_MOL_FAMS + ['Paediatric-type diffuse low-grade gliomas']),
)
f(
    id='idhSeqDetail', label='IDH mutation (specify)', type='text', group=G_MOL, default='', placeholder='IDH1 p.R132C / IDH2 p.R172K',
    showIf={'all': [{'field': 'molStatus', 'is': 'Reported'}, {'field': 'idhSeq', 'is': 'Mutation detected (specify)'}]},
)
f(
    id='codel', label='1p/19q co-deletion (FISH)', type='select', group=G_MOL, default=NP,
    options=[NP, 'No deletion detected', '1p/19q codeletion detected', '1p deletion only', '19q deletion only', 'Polysomy (specify)', 'Other (specify)', CBD],
    showIf=mol_gate(['', 'Adult-type diffuse gliomas', 'Glioneuronal and neuronal tumours']),
    reference={
        'title': '1p/19q co-deletion & copy-number interphase FISH',
        'intro': 'Whole-arm 1p and 19q codeletion with IDH1/2 mutation defines Oligodendroglioma (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'Interphase FISH signal interpretation (1p/19q & amplification)',
                'points': [
                    'Beware partial/segmental 1p or 19q deletions in IDH-wildtype glioblastoma — only combined whole-arm 1p/19q codeletion in an IDH-mutant glioma defines oligodendroglioma.',
                ],
                'images': [IMG['fish_nonamp'], IMG['oligo']],
            },
        ],
    },
)
f(
    id='codelDetail', label='1p/19q (specify)', type='text', group=G_MOL, default='',
    showIf={'all': [{'field': 'molStatus', 'is': 'Reported'}, {'field': 'codel', 'is': ['Polysomy (specify)', 'Other (specify)']}]},
)
f(
    id='cdkn2a', label='CDKN2A / CDKN2B (9p21 FISH or CNV)', type='select', group=G_MOL, default=NP,
    options=[NP, 'No homozygous deletion detected', 'Homozygous deletion detected', 'Hemizygous loss detected', CBD],
    showIf=mol_gate(DIFFUSE_MOL_FAMS + ['Circumscribed astrocytic gliomas', 'Ependymal tumours']),
    reference={
        'title': 'CDKN2A/B (9p21) homozygous deletion & EGFR amplification FISH',
        'intro': 'Homozygous (not hemizygous) CDKN2A/B deletion upgrades IDH-mutant astrocytoma to CNS WHO grade 4 (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'Homozygous 9p21 deletion vs gene amplification FISH',
                'points': [
                    'Homozygous CDKN2A/B deletion shows loss of both 9p21 signals (0R) with retained CEP9 centromeric signals (2G); hemizygous loss (1R/2G) does not trigger grade 4.',
                ],
                'images': [IMG['fish_amp'], IMG['fish_nonamp']],
            },
        ],
    },
)
f(
    id='tert', label='TERT promoter mutation (PCR / Seq)', type='select', group=G_MOL, default=NP,
    options=[NP, 'No mutation detected', 'Mutation detected (specify)', CBD],
    showIf=mol_gate(['', 'Adult-type diffuse gliomas', 'Choroid plexus tumours']),
)
f(
    id='tertDetail', label='TERT promoter mutation (specify)', type='text', group=G_MOL, default='', placeholder='C228T / C250T',
    showIf={'all': [{'field': 'molStatus', 'is': 'Reported'}, {'field': 'tert', 'is': 'Mutation detected (specify)'}]},
)
f(
    id='egfr', label='EGFR amplification', type='select', group=G_MOL, default=NP, span='half',
    options=[NP, 'Not amplified', 'Amplified', CBD],
    showIf=mol_gate(DIFFUSE_MOL_FAMS),
)
f(
    id='chr710', label='Chromosome +7 / −10 (FISH / CNV)', type='select', group=G_MOL, default=NP, span='half',
    options=[NP, 'No change detected', 'Combined gain of chromosome 7 and loss of chromosome 10', 'Gain of chromosome 7 only', 'Loss of chromosome 10 only', CBD],
    showIf=mol_gate(['', 'Adult-type diffuse gliomas']),
)
f(
    id='mgmt', label='MGMT promoter methylation', type='select', group=G_MOL, default=NP,
    options=[NP, 'Requested, result pending', 'Methylated', 'Unmethylated', 'Low-level / borderline methylation', CBD],
    showIf=mol_gate(DIFFUSE_MOL_FAMS),
)
f(
    id='h3seq', label='Histone H3 sequencing (H3-3A / H3C2)', type='select', group=G_MOL, default=NP,
    options=[NP, 'No mutation detected', 'H3 K27M detected', 'H3 G34R/V detected', 'Other mutation (specify)', CBD],
    showIf=mol_gate(DIFFUSE_MOL_FAMS),
)
f(
    id='h3seqDetail', label='H3 mutation (specify)', type='text', group=G_MOL, default='',
    showIf={'all': [{'field': 'molStatus', 'is': 'Reported'}, {'field': 'h3seq', 'is': 'Other mutation (specify)'}]},
)
f(
    id='pdgfra', label='PDGFRA amplification', type='select', group=G_MOL, default=NP, span='half',
    options=[NP, 'Not amplified', 'Amplified', CBD],
    showIf=mol_gate(DIFFUSE_MOL_FAMS),
)
f(
    id='molHigher', label='Other higher-grade alterations (IDH-mutant astrocytoma)', type='multiselect', group=G_MOL, default=[],
    options=[
        'CDK4 amplification', 'CDK6 amplification', 'CCND2 amplification', 'EGFR amplification',
        'MYCN amplification', 'RB1 homozygous deletion', 'RB1 pathogenic mutation',
        'CDKN2A pathogenic mutation', 'PIK3CA pathogenic mutation', 'PIK3R1 pathogenic mutation',
        'G-CIMP-low methylation signature', 'A_IDH_HG methylation signature',
    ],
    showIf=mol_gate(['Adult-type diffuse gliomas']),
)
f(
    id='braf', label='BRAF V600 mutation (PCR / Seq)', type='select', group=G_MOL, default=NP, span='half',
    options=[NP, 'Not detected', 'Detected', CBD],
    showIf=mol_gate(MAPK_FAMS + ['Adult-type diffuse gliomas']),
)
f(
    id='brafFusion', label='BRAF fusion', type='select', group=G_MOL, default=NP, span='half',
    options=[NP, 'No fusion detected', 'KIAA1549::BRAF fusion detected', 'Other BRAF fusion (specify)', CBD],
    showIf=mol_gate(MAPK_FAMS),
)
f(
    id='brafFusionDetail', label='BRAF fusion (specify)', type='text', group=G_MOL, default='',
    showIf={'all': [{'field': 'molStatus', 'is': 'Reported'}, {'field': 'brafFusion', 'is': 'Other BRAF fusion (specify)'}]},
)
f(
    id='mapkOther', label='Other MAPK / MYB / FGFR1 / MN1 alteration', type='text', group=G_MOL, default='',
    placeholder='e.g. MYB::QKI fusion, FGFR1 TKD duplication, NTRK2 fusion, MN1 rearrangement',
    showIf=mol_gate(MAPK_FAMS),
)
f(
    id='zfta', label='ZFTA fusion', type='select', group=G_MOL, default=NP, span='half',
    options=[NP, 'No fusion detected', 'ZFTA::RELA fusion detected', 'ZFTA fusion detected, other partner (specify)', CBD],
    showIf=mol_gate(['Ependymal tumours']),
)
f(
    id='zftaDetail', label='ZFTA fusion partner (specify)', type='text', group=G_MOL, default='', placeholder='ZFTA::MAML2',
    showIf={'all': [{'field': 'molStatus', 'is': 'Reported'}, {'field': 'zfta', 'is': 'ZFTA fusion detected, other partner (specify)'}]},
)
f(
    id='yap1', label='YAP1 fusion', type='select', group=G_MOL, default=NP, span='half',
    options=[NP, 'No fusion detected', 'YAP1::MAMLD1 fusion detected', 'YAP1 fusion detected, other partner (specify)', CBD],
    showIf=mol_gate(['Ependymal tumours']),
)
f(
    id='yap1Detail', label='YAP1 fusion partner (specify)', type='text', group=G_MOL, default='', placeholder='YAP1::FAM118B',
    showIf={'all': [{'field': 'molStatus', 'is': 'Reported'}, {'field': 'yap1', 'is': 'YAP1 fusion detected, other partner (specify)'}]},
)
f(
    id='mycn', label='MYCN amplification', type='select', group=G_MOL, default=NP, span='half',
    options=[NP, 'Not amplified', 'Amplified', CBD],
    showIf=mol_gate(['Ependymal tumours', 'Paediatric-type diffuse high-grade gliomas', 'Pineal tumours'] + EMBRYO_FAMS),
)
f(
    id='epCnv', label='Copy number (ependymal)', type='multiselect', group=G_MOL, default=[],
    options=['Gain of 1q', 'Loss of 6q', 'Loss of chromosome 6', 'Loss of 22q', 'Homozygous deletion of CDKN2A/B', 'Stable genome', 'Chromosomal instability and aneuploidy'],
    showIf=mol_gate(['Ependymal tumours']),
)
f(
    id='embryonalMol', label='Defining molecular alteration (Embryonal / Medulloblastoma / Pineal)', type='select', group=G_MOL, default=NP,
    options=[
        NP,
        'CTNNB1 exon 3 mutation (WNT)',
        'Monosomy 6 (WNT)',
        'PTCH1 / SMO / SUFU alteration (SHH)',
        'TP53 mutation detected',
        'TP53 wild-type',
        'SMARCB1 (INI1) inactivation',
        'SMARCA4 (BRG1) inactivation',
        'C19MC amplification / TTYH1::C19MC (ETMR)',
        'DICER1 mutation',
        'FOXR2 activation',
        'BCOR internal tandem duplication',
        'RB1 / DICER1 / DROSHA alteration (pineoblastoma)',
        'KBTBD4 insertion (PPTID)',
    ],
    showIf=mol_gate(EMBRYO_FAMS + ['Pineal tumours']),
)
f(
    id='molOthers', label='Other molecular / NGS studies', type='text', group=G_MOL, default='',
    placeholder='e.g. RNA fusion panel negative; PIK3CA mutation',
    showIf={'field': 'molStatus', 'is': 'Reported'},
)
f(
    id='methylation', label='DNA methylation profiling', type='select', group=G_MOL, default=NP,
    options=[NP, 'Sent, result pending', 'Reported'],
)
f(
    id='methClassifier', label='Classifier and version', type='text', group=G_MOL, default='',
    placeholder='DKFZ / Heidelberg brain tumour classifier v12.8',
    showIf={'field': 'methylation', 'is': 'Reported'},
)
f(
    id='methFamily', label='Methylation class family', type='text', group=G_MOL, default='',
    showIf={'field': 'methylation', 'is': 'Reported'},
)
f(
    id='methClass', label='Methylation class', type='text', group=G_MOL, default='',
    placeholder='e.g. Posterior fossa group A (PFA) ependymoma',
    showIf={'field': 'methylation', 'is': 'Reported'},
)
f(
    id='methScore', label='Calibrated score (0–1)', type='number', group=G_MOL, default='', span='half',
    showIf={'field': 'methylation', 'is': 'Reported'},
)
f(
    id='methThreshold', label='Laboratory threshold', type='number', group=G_MOL, default='', span='half',
    showIf={'field': 'methylation', 'is': 'Reported'},
)
f(
    id='methQc', label='Methylation quality control', type='select', group=G_MOL, default='',
    options=['', 'Passed', 'Passed with reservations (specify)', 'Failed (specify)'],
    showIf={'field': 'methylation', 'is': 'Reported'},
)
f(
    id='methQcDetail', label='Quality control (specify)', type='text', group=G_MOL, default='',
    showIf={'all': [{'field': 'methylation', 'is': 'Reported'}, {'field': 'methQc', 'is': ['Passed with reservations (specify)', 'Failed (specify)']}]},
)

# =============================================================================
# GROUP 5 — AUTO-DERIVED INTEGRATED SUMMARY & OVERRIDES (LAYERS 1–3)
# =============================================================================
G_DERIVED = 'Derived integrated diagnosis and overrides (Layers 1–3)'

f(
    id='dxAdult', label='Entity override (blank = auto-derive from findings)', type='select', group=G_DERIVED, default='',
    showIf={'field': 'dxFamily', 'is': 'Adult-type diffuse gliomas'},
    options=[
        '',
        'Astrocytoma, IDH-mutant',
        'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted',
        'Glioblastoma, IDH-wildtype',
        'Other entity in this family (specify)',
    ],
    optionLabels={'': 'Auto-derive from recorded findings'},
    reference={
        'title': 'Adult-type diffuse gliomas (WHO CNS5)',
        'intro': 'Morphological comparison across the three adult-type diffuse glioma entities (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'Astrocytoma, IDH-mutant (grades 2–4)',
                'points': ['Fibrillary or gemistocytic infiltrating astrocytes; IDH1/2 mutant, ATRX loss, p53 mutant, 1p/19q intact; CDKN2A/B homodel = grade 4.'],
                'images': [IMG['diffuse_astro'], IMG['gemisto_astro']],
            },
            {
                'heading': 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted (grades 2–3)',
                'points': ['Monomorphic round nuclei with clear haloes, branching chicken-wire capillaries, calcifications/minigemistocytes; IDH1/2 mutant + 1p/19q codeleted, ATRX retained.'],
                'images': [IMG['oligo'], IMG['oligo_mini']],
            },
            {
                'heading': 'Glioblastoma, IDH-wildtype (CNS WHO grade 4)',
                'points': ['IDH-wildtype & H3-wildtype diffuse astrocytic glioma with MVP, pseudopalisading necrosis, TERT promoter mutation, EGFR amplification, or +7/-10.'],
                'images': [IMG['gbm_nec'], IMG['gbm_mvp']],
            },
        ],
    },
)
f(
    id='dxPaedHigh', label='Entity override (blank = auto-derive from findings)', type='select', group=G_DERIVED, default='',
    showIf={'field': 'dxFamily', 'is': 'Paediatric-type diffuse high-grade gliomas'},
    options=[
        '',
        'Diffuse midline glioma, H3 K27-altered',
        'Diffuse hemispheric glioma, H3 G34-mutant',
        'Diffuse paediatric-type high-grade glioma, H3-wildtype and IDH-wildtype',
        'Infant-type hemispheric glioma',
        'Other entity in this family (specify)',
    ],
    optionLabels={'': 'Auto-derive from recorded findings'},
)
f(
    id='dxPaedLow', label='Entity override (blank = auto-derive from findings)', type='select', group=G_DERIVED, default='',
    showIf={'field': 'dxFamily', 'is': 'Paediatric-type diffuse low-grade gliomas'},
    options=[
        '',
        'Diffuse astrocytoma, MYB- or MYBL1-altered',
        'Angiocentric glioma',
        'Polymorphous low-grade neuroepithelial tumour of the young',
        'Diffuse low-grade glioma, MAPK pathway-altered',
        'Other entity in this family (specify)',
    ],
    optionLabels={'': 'Auto-derive from recorded findings'},
)
f(
    id='dxCircumscribed', label='Entity override (blank = auto-derive from findings)', type='select', group=G_DERIVED, default='',
    showIf={'field': 'dxFamily', 'is': 'Circumscribed astrocytic gliomas'},
    options=[
        '',
        'Pilocytic astrocytoma',
        'High-grade astrocytoma with piloid features',
        'Pleomorphic xanthoastrocytoma',
        'Subependymal giant cell astrocytoma',
        'Chordoid glioma',
        'Astroblastoma, MN1-altered',
        'Other entity in this family (specify)',
    ],
    optionLabels={'': 'Auto-derive from recorded findings'},
    reference={
        'title': 'Circumscribed astrocytic gliomas (WHO CNS5)',
        'intro': 'Piloid Rosenthal-fibre morphology versus pleomorphic lipidised PXA (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'Pilocytic astrocytoma (CNS WHO grade 1)',
                'points': ['Biphasic compact piloid areas with Rosenthal fibres and loose microcystic areas with EGBs; KIAA1549::BRAF fusion typical.'],
                'images': [IMG['pilo_rosenthal'], IMG['pilo_smear']],
            },
            {
                'heading': 'Pleomorphic xanthoastrocytoma (CNS WHO grades 2–3)',
                'points': ['Marked cellular pleomorphism, lipidised xanthomatous astrocytes, EGBs, pericellular reticulin, BRAF V600E + CDKN2A/B deletion (>=5 mitoses = grade 3).'],
                'images': [IMG['pxa']],
            },
        ],
    },
)
f(
    id='dxGlioneuronal', label='Entity override (blank = auto-derive from findings)', type='select', group=G_DERIVED, default='',
    showIf={'field': 'dxFamily', 'is': 'Glioneuronal and neuronal tumours'},
    options=[
        '',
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
        'Cerebellar liponeurocytoma',
        'Other entity in this family (specify)',
    ],
    optionLabels={'': 'Auto-derive from recorded findings'},
)
f(
    id='dxEpendymal', label='Entity override (blank = auto-derive from findings)', type='select', group=G_DERIVED, default='',
    showIf={'field': 'dxFamily', 'is': 'Ependymal tumours'},
    options=[
        '',
        'Supratentorial ependymoma',
        'Supratentorial ependymoma, ZFTA fusion-positive',
        'Supratentorial ependymoma, YAP1 fusion-positive',
        'Posterior fossa ependymoma',
        'Posterior fossa ependymoma, group PFA',
        'Posterior fossa ependymoma, group PFB',
        'Spinal ependymoma',
        'Spinal ependymoma, MYCN-amplified',
        'Myxopapillary ependymoma',
        'Subependymoma',
        'Other entity in this family (specify)',
    ],
    optionLabels={'': 'Auto-derive from recorded findings'},
    reference={
        'title': 'Ependymal tumours (WHO CNS5)',
        'intro': 'Perivascular pseudorosettes & dot-like EMA versus myxopapillary filum/cauda morphology (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'Classic ependymoma (supratentorial, posterior fossa, spinal)',
                'points': ['Anuclear perivascular fibrillary pseudorosettes, true ependymal canals/rosettes, and paranuclear dot/ring EMA immunoreactivity.'],
                'images': [IMG['epend_pseudo'], IMG['epend_ema']],
            },
            {
                'heading': 'Myxopapillary ependymoma (CNS WHO grade 2)',
                'points': ['Papillary perivascular myxoid cores around hyalinised vessels in the conus/cauda/filum (HOXB13 positive; CNS WHO grade 2).'],
                'images': [IMG['epend_myxo']],
            },
        ],
    },
)
f(
    id='dxChoroid', label='Entity override (blank = auto-derive from findings)', type='select', group=G_DERIVED, default='',
    showIf={'field': 'dxFamily', 'is': 'Choroid plexus tumours'},
    options=[
        '',
        'Choroid plexus papilloma',
        'Atypical choroid plexus papilloma',
        'Choroid plexus carcinoma',
        'Other entity in this family (specify)',
    ],
    optionLabels={'': 'Auto-derive from recorded findings'},
)
f(
    id='dxEmbryonal', label='Entity override (blank = auto-derive from findings)', type='select', group=G_DERIVED, default='',
    showIf={'field': 'dxFamily', 'is': EMBRYO_FAMS},
    options=[
        '',
        'Medulloblastoma, WNT-activated',
        'Medulloblastoma, SHH-activated and TP53-wildtype',
        'Medulloblastoma, SHH-activated and TP53-mutant',
        'Medulloblastoma, non-WNT/non-SHH',
        'Medulloblastoma, classic',
        'Medulloblastoma, desmoplastic/nodular',
        'Medulloblastoma with extensive nodularity',
        'Medulloblastoma, large cell / anaplastic',
        'Atypical teratoid/rhabdoid tumour',
        'Cribriform neuroepithelial tumour',
        'Embryonal tumour with multilayered rosettes',
        'CNS neuroblastoma, FOXR2-activated',
        'CNS tumour with BCOR internal tandem duplication',
        'CNS embryonal tumour',
        'Other entity in this family (specify)',
    ],
    optionLabels={'': 'Auto-derive from recorded findings'},
    reference={
        'title': 'Medulloblastoma & CNS embryonal tumours (WHO CNS5)',
        'intro': 'Histological patterns of medulloblastoma and rhabdoid INI1/BRG1-deficient differential (never printed).',
        'columns': 2,
        'groups': [
            {
                'heading': 'Medulloblastoma, classic',
                'points': ['Syncytial sheets of small round blue cells with Homer Wright neuroblastic rosettes; common in WNT and non-WNT/non-SHH groups.'],
                'images': [IMG['mb_classic']],
            },
            {
                'heading': 'Medulloblastoma, desmoplastic/nodular',
                'points': ['Reticulin-free pale neurocytic islands framed by reticulin-rich proliferative internodular zones; strongly enriched for SHH activation.'],
                'images': [IMG['mb_desmo_he'], IMG['mb_desmo_ret']],
            },
            {
                'heading': 'Medulloblastoma, large cell / anaplastic',
                'points': ['Marked nuclear enlargement, prominent nucleoli, cell wrapping, and geographic apoptosis/mitoses; screen urgently for TP53 mutation and MYCN amplification.'],
                'images': [IMG['mb_lca']],
            },
            {
                'heading': 'Atypical teratoid/rhabdoid tumour (AT/RT)',
                'points': ['Eccentric vesicular nuclei with prominent nucleoli and eosinophilic cytoplasmic inclusions; defined by SMARCB1 (INI1) or SMARCA4 (BRG1) loss.'],
                'images': [IMG['atrt']],
            },
        ],
    },
)
f(
    id='dxPineal', label='Entity override (blank = auto-derive from findings)', type='select', group=G_DERIVED, default='',
    showIf={'field': 'dxFamily', 'is': 'Pineal tumours'},
    options=[
        '',
        'Pineocytoma',
        'Pineal parenchymal tumour of intermediate differentiation',
        'Pineoblastoma',
        'Papillary tumour of the pineal region',
        'Desmoplastic myxoid tumour of the pineal region, SMARCB1-mutant',
        'Other entity in this family (specify)',
    ],
    optionLabels={'': 'Auto-derive from recorded findings'},
)
# Preserved legacy / handoff entity pickers so existing saved cases & PitNET handoff checks work seamlessly
f(
    id='dxSellar', label='Sellar entity (handoff)', type='select', group=G_DERIVED,
    default='',
    showIf={'field': 'dxFamily', 'is': 'Tumours of the sellar region'},
    options=[
        '',
        'Adamantinomatous craniopharyngioma',
        'Papillary craniopharyngioma',
        'Pituicytoma',
        'Granular cell tumour of the sellar region',
        'Spindle cell oncocytoma',
        'Pituitary neuroendocrine tumour (PitNET)',
        'Pituitary blastoma',
        'Other entity in this family (specify)',
    ],
    optionLabels={
        '': 'Select entity',
        'Pituitary neuroendocrine tumour (PitNET)': 'Pituitary neuroendocrine tumour (PitNET): use the PitNET form',
    },
)
f(
    id='dxMesenchymal', label='Mesenchymal entity (handoff)', type='select', group=G_DERIVED,
    default='',
    showIf={'field': 'dxFamily', 'is': 'Mesenchymal tumours involving the CNS'},
    options=['', 'Meningioma', 'Solitary fibrous tumour', 'Haemangioblastoma', 'Chordoma', 'Chondrosarcoma', 'Other mesenchymal tumour', 'Other entity in this family (specify)'],
    optionLabels={'': 'Select entity'},
)
f(id='dxOther', label='Integrated diagnosis (free-text override)', type='text', group=G_DERIVED, default='')
f(
    id='dxQualifier', label='Diagnostic qualifier (NOS / NEC)', type='select', group=G_DERIVED, default='', span='half',
    options=['', 'NOS (not otherwise specified)', 'NEC (not elsewhere classified)', CBD, 'Pending further studies'],
)
f(
    id='dxQualifierDetail', label='Qualifier (specify)', type='text', group=G_DERIVED, default='',
    showIf={'field': 'dxQualifier', 'is': [CBD, 'Pending further studies']},
)
f(
    id='histClass', label='Layer 2 — Histopathological classification', type='select', group=G_DERIVED,
    default='From the findings', span='half',
    options=[
        'From the findings',
        'Diffuse astrocytoma',
        'Gemistocytic astrocytoma',
        'Anaplastic astrocytoma',
        'Glioblastoma',
        'Giant cell glioblastoma',
        'Gliosarcoma',
        'Epithelioid glioblastoma',
        'Oligodendroglioma',
        'Anaplastic oligodendroglioma',
        'Pilocytic astrocytoma',
        'Pilomyxoid astrocytoma',
        'Pleomorphic xanthoastrocytoma',
        'Anaplastic pleomorphic xanthoastrocytoma',
        'Ependymoma',
        'Papillary ependymoma',
        'Clear cell ependymoma',
        'Tanycytic ependymoma',
        'Myxopapillary ependymoma',
        'Subependymoma',
        'Medulloblastoma, classic',
        'Medulloblastoma, desmoplastic/nodular',
        'Medulloblastoma with extensive nodularity',
        'Medulloblastoma, large cell / anaplastic',
        'Not applicable',
        'Other (specify)',
    ],
)
f(
    id='histClassOther', label='Histopathological classification (specify)', type='text', group=G_DERIVED, default='',
    showIf={'field': 'histClass', 'is': 'Other (specify)'},
)
f(
    id='grade', label='Layer 3 — CNS WHO grade', type='select', group=G_DERIVED,
    default='From the findings',
    options=[
        'From the findings',
        'CNS WHO grade 1',
        'CNS WHO grade 2',
        'CNS WHO grade 3',
        'CNS WHO grade 4',
        'Pending',
        'Not applicable',
        CBD,
        'Other (specify)',
    ],
)
f(
    id='gradeOther', label='CNS WHO grade (specify)', type='text', group=G_DERIVED, default='',
    showIf={'field': 'grade', 'is': ['Other (specify)', CBD]},
)

# =============================================================================
# GROUP 6 — ADDITIONAL FINDINGS
# =============================================================================
G_ADD = 'Additional findings'
f(
    id='additionalFindings', label='Additional findings', type='multiselect', group=G_ADD, default=[],
    options=[
        'Adjacent brain parenchyma with reactive gliosis',
        'Infiltration of the overlying cortex',
        'Leptomeningeal involvement by tumour',
        'Dura involved by tumour',
        'Bone involved by tumour',
        'Previous surgical site changes',
        'Radiation-induced vascular change',
        'Other (specify)',
    ],
)
f(
    id='additionalDetail', label='Additional findings (specify)', type='text', group=G_ADD, default='',
    showIf={'field': 'additionalFindings', 'is': 'Other (specify)'},
)
f(id='additionalNotes', label='Additional notes', type='textarea', group=G_ADD, default='')

# =============================================================================
# SCHEMA ROOT
# =============================================================================
schema = collections.OrderedDict()
schema['id'] = 'cns_tumour'
schema['version'] = '2026.12'
schema['name'] = 'Gliomas and neuroepithelial tumours (WHO CNS5)'
schema['shortName'] = 'Brain · WHO CNS5 synoptic'
schema['label'] = 'Glioma'
schema['organ'] = 'BRAIN'
schema['system'] = 'CNS'
schema['kind'] = 'cancer resection'
schema['layout'] = {'macroGroups': ['Specimen and procedure'], 'macroFields': ['specimenName'], 'pack': True}
schema['rank'] = 61
schema['aliases'] = [
    'glioma resection', 'glioma biopsy', 'glioblastoma', 'GBM', 'astrocytoma', 'oligodendroglioma',
    'ependymoma', 'craniotomy', 'debulking', 'IDH', 'CNS WHO', 'integrated diagnosis',
    'medulloblastoma', 'diffuse midline glioma', 'pilocytic astrocytoma', 'AT/RT',
]
schema['match'] = {
    'site': [
        'brain', 'cerebral', 'cerebellum', 'frontal lobe', 'parietal lobe', 'temporal lobe',
        'occipital lobe', 'thalamus', 'brainstem', 'fourth ventricle', 'lateral ventricle',
        'pineal', 'spinal cord', 'cauda equina',
    ],
    'procedure': ['craniotomy', 'excision', 'resection', 'debulking', 'craniectomy', 'laminectomy'],
    'clinical': ['glioma', 'glioblastoma', 'astrocytoma', 'oligodendroglioma', 'ependymoma', 'medulloblastoma', 'brain tumour resection'],
    'sideFromText': True,
    'fill': [
        {'field': 'specimenName', 'from': 'triple'},
        {'field': 'procedure', 'from': 'options'},
        {'field': 'site', 'from': 'options', 'noGuess': True},
    ],
}
schema['macroExtract'] = {
    'specimenDims': {'concept': 'specimenDims', 'unit': 'mm', 'label': True},
    'blockKeyText': {'concept': 'blockKey'},
}
schema['specimenNoun'] = 'resection'
schema['maxParts'] = 6
schema['defaultParts'] = 1
schema['generator'] = 'cns_tumour'
schema['style'] = {'british': True}
schema['source'] = {
    'template': 'QMH Cancer Reporting Template - CNS (Common gliomas and ependymomas)',
    'url': 'https://awiloqmh.github.io/CancerReportingTemplate/CNS-Common_gliomas_and_ependymomas.html',
    'name': 'WHO Classification of Tumours of the Central Nervous System, 5th edition (2021); cIMPACT-NOW Updates 1–12; CAP Tumors of the Brain and Spinal Cord 1.0.0.1',
    'staging': 'None. CNS tumours are not staged by AJCC; the CNS WHO grade carries the prognostic weight and prints in Layer 3.',
    'grading': 'CNS WHO grade, auto-derived from the recorded morphological and molecular findings (overridable in Layer 3).',
}
schema['caseFields'] = [
    {'id': 'imaging', 'label': 'Imaging / clinical', 'placeholder': 'Right frontal ring-enhancing mass', 'help': 'Optional; not printed.'},
]
schema['options'] = [
    {'$use': 'includeHeader', 'label': 'Section headers (SPECIMEN / MICROSCOPIC EXAMINATION AND SYNOPTIC REPORT / DIAGNOSIS)'},
    {'id': 'macro', 'label': 'Generate the macroscopic description and block key', 'type': 'checkbox', 'default': True},
]
schema['partDefaults'] = []
schema['fields'] = F
schema['snippets'] = [
    {
        'id': 'cns_tumour_pending',
        'label': 'Integrated diagnosis to follow',
        'auto': {'flag': 'molecularPending'},
        'text': 'Molecular studies have been requested; the integrated diagnosis and CNS WHO grade will be issued in a supplementary report.',
    },
    {
        'id': 'cns_tumour_mgmt',
        'label': 'MGMT testing',
        'auto': {'flag': 'mgmtPending'},
        'text': 'MGMT promoter methylation testing has been requested; the result will be issued in a supplementary report.',
    },
    {
        'id': 'cns_tumour_mdt',
        'label': 'Neuro-oncology meeting',
        'auto': {'flag': 'highGradeGlioma'},
        'text': 'The case has been referred to the neuro-oncology multidisciplinary meeting.',
    },
]

# Complete realistic glioblastoma example (for preview & fixture baseline)
vals = {fl['id']: (fl.get('default') if fl.get('default') is not None else '') for fl in F}
vals.update({
    'specimenName': 'Brain, right frontal tumour',
    'site': 'Frontal lobe',
    'side': 'right',
    'patientAge': '62',
    'procedure': 'craniotomy and excision',
    'specimenDims': '45 x 35 x 20',
    'grossDetails': 'The cut surface is soft and grey-tan with areas of haemorrhage and yellow necrosis',
    'blockKeyText': 'A1-A6 tumour',
    'dxFamily': 'Adult-type diffuse gliomas',
    'pattern': 'High-grade pleomorphic astrocytic / glioblastoma-like',
    'mitoses': '9',
    'mvp': 'Present',
    'necrosis': 'Present (pseudopalisading)',
    'features': ['Increased cellularity', 'Nuclear atypia'],
    'gfapIhc': 'Positive',
    'olig2Ihc': 'Positive',
    'idh1R132H': 'Negative',
    'atrx': 'Intact nuclear expression',
    'h3k27me3': 'Retained nuclear expression',
    'ki67': '25',
    'molStatus': 'Reported',
    'tert': 'Mutation detected (specify)',
    'tertDetail': 'C228T',
    'chr710': 'Combined gain of chromosome 7 and loss of chromosome 10',
    'egfr': 'Amplified',
    'mgmt': 'Requested, result pending',
})
schema['example'] = {
    'caseTitle': '',
    'options': {'includeHeader': False, 'macro': True},
    'parts': [{'label': 'A', 'values': vals}],
}

with open('schemas/cns_tumour.json', 'w', encoding='utf-8') as fh:
    json.dump(schema, fh, indent=1, ensure_ascii=False)
    fh.write('\n')

print('Rebuilt schemas/cns_tumour.json with', len(F), 'fields')
