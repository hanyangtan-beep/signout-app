# Pancreaticobiliary EUS-FNA & bile duct brushing — WHO 2023 cytopathology, multimodal cyst triage and reference gallery

Grounding record for `schemas/pancreas_biliary_fna.json` (served by `generators/pancreas_biliary_fna.js` and `src/pancreasfnaalgo.js`). Nothing in this document prints in a released report: released reports carry only the specimen preparation line, single-paragraph microscopic observations (including measured cyst-fluid chemistry, molecular results and cell-block immunohistochemistry when recorded), the single-line WHO diagnostic heading and concise optional clinical comment snippets. Quantitative biochemical thresholds, molecular progression algorithms and differential diagnostic rules sit strictly in the **Checks** panel, field help text, reference galleries and the Layout-B Algorithmic Workstation (`src/pancreasfnaalgo.js`).

---

## 1. WHO Reporting System for Pancreaticobiliary Cytopathology (1st Ed., 2022/2023)

The 1st edition WHO Reporting System for Pancreaticobiliary Cytopathology (IARC/WHO 2022/2023; Pitman MB, Centeno BA et al., [PMC9884733](https://pmc.ncbi.nlm.nih.gov/articles/PMC9884733/)) replaces the 2014 Papanicolaou Society of Cytopathology (PSC) six-tier scheme with an international **seven-tier** system (`Categories I–VII`) aligned with the 5th edition WHO Classification of Digestive System Tumours:

| WHO 2023 Category | Diagnosis tag (`WHO Pancreaticobiliary: ...`) | Estimated ROM (FNA / Brushing) | Key WHO 2023 shifts vs 2014 PSC |
| --- | --- | --- | --- |
| **I. Insufficient / inadequate / non-diagnostic** | `Non-diagnostic` | 5–25% | Acellular cyst fluid **with** thick colloid mucin, `CEA >= 192 ng/ml`, `glucose < 50 mg/dl` or `KRAS`/`GNAS` mutation is **not** Category I — classify as `IV. PaN-low`. |
| **II. Benign / negative for malignancy** | `Benign` | <5% | **Serous cystadenoma** is moved out of "Neoplastic: Other" directly into **Category II (Benign)** alongside pseudocyst, pancreatitis, lymphoepithelial cyst and accessory spleen. |
| **III. Atypical** | `Atypical` | 30–40% (FNA) / 25–60% (brushing) | Indeterminate cytoplasmic, nuclear or architectural atypia exceeding reactive/stent changes but falling short of `PaN-low`, `PaN-high` or `Suspicious`. |
| **IV. Pancreaticobiliary neoplasm, low-risk / low-grade (`PaN-low`)** | `PaN-low` | 5–20% | Dedicated tier for **low-grade** mucinous cystic/intraductal neoplasms (IPMN, MCN) and low-grade biliary intraductal dysplasia (`BilIN-1/2`). |
| **V. Pancreaticobiliary neoplasm, high-risk / high-grade (`PaN-high`)** | `PaN-high` | 60–95% | Dedicated tier for **high-grade** non-invasive epithelial atypia in IPMN, MCN and biliary `BilIN-3` / `IPNB` (`< 12 µm` high-N:C cells, necrosis, `TP53`/`SMAD4`/`CDKN2A`). |
| **VI. Suspicious for malignancy** | `Suspicious for malignancy` | 80–95% | Quantitatively or qualitatively limited malignant cytomorphology; prompts multidisciplinary review or repeat sampling prior to systemic therapy. |
| **VII. Malignant** | `Malignant` | 97–100% | **All Pancreatic neuroendocrine tumours (PanNET G1–G3)** and **Solid pseudopapillary neoplasms (SPN)** are reclassified into **Category VII (Malignant)** alongside PDAC, cholangiocarcinoma, PanNEC, acinar cell carcinoma and pancreatoblastoma. |

---

## 2. Sampling routes, adequacy pitfalls and gastrointestinal tract contamination

Adequacy is assessed strictly on final laboratory preparations correlated with clinical and EUS/ERCP target morphology:

1. **Transgastric EUS route (pancreatic body and tail):**
   - Traverses gastric oxyntic/antral mucosa, picking up cohesive monolayered honeycomb sheets of **gastric foveolar epithelium** (uniform oval nuclei with distinct pale apical neutral-mucin caps) and **thin, wispy gastric mucin**.
   - *Pitfall:* Gastric foveolar sheets and gastric mucin closely mimic low-grade gastric-type IPMN (`Category IV PaN-low`). Never diagnose `PaN-low` on transgastric EUS without thick colloid-like mucin containing mucinophages, `CEA >= 192 ng/ml`, intracystic `glucose < 50 mg/dl`, or a pathogenic `KRAS` / `GNAS` mutation.
2. **Transduodenal EUS route (pancreatic head and uncinate process):**
   - Traverses duodenal villous mucosa, introducing large flat honeycomb sheets of **absorptive enterocytes** bordered by a crisp luminal **striated brush border** and peppered with round, optically clear **"punched-out" goblet cells**.
3. **Solid-mass normal acinar parenchyma trap:**
   - When targeting a discrete solid pancreatic mass on EUS, an aspirate composed solely of benign grape-like acinar clusters and normal ducts without inflammatory/fibrotic pancreatitis or neoplastic cells represents unrepresentative adjacent parenchyma and belongs in **WHO Category I (`Non-diagnostic`)** rather than Category II.
4. **ERCP intraductal bile duct and pancreatic duct brushings:**
   - Indwelling plastic/metal biliary stents, ascending cholangitis, hepatolithiasis and primary sclerosing cholangitis induce marked reactive nuclear enlargement (up to 2–3× normal), prominent nucleoli and mitotic figures.
   - *Benign reactive clues:* cohesive flat streaming sheets ("school-of-fish" polarity), smooth round-to-oval nuclear contours, fine chromatin, intraepithelial neutrophils crawling through epithelial groups, and **absence** of single intact atypical cells or `>= 4:1` nuclear size variation within one sheet.

---

## 3. Multimodal pancreatic cyst triage (Checks-only thresholds)

> **House-style boundary:** Numeric biochemical thresholds (`>= 192 ng/ml`, `< 5 ng/ml`, `< 50 mg/dl`, `>= 250 U/L`) and morphometric cut-offs (`< 12 µm`, `>= 4:1`) never appear in printed report text; the generator reports only the patient's measured values and observed cytomorphology.

- **Mucinous cysts (`IPMN` and `MCN` — WHO Categories IV `PaN-low` & V `PaN-high`):**
  - *Physical & cytological:* positive viscous string sign; thick, dense "colloid-like" extracellular mucin (often trapping degenerating foamy mucinophages).
  - *Biochemistry:* cyst-fluid **`CEA >= 192 ng/ml`** (~80–85% specificity for mucinous lineage) and/or intracystic **`glucose < 50 mg/dl`** (~90%+ sensitivity, higher than CEA alone) ([PMC9535403](https://pmc.ncbi.nlm.nih.gov/articles/PMC9535403/)).
  - *Molecular drivers:* **`GNAS`** hotspot mutation (codon 201) is >95% specific for **IPMN** (virtually absent in MCN, serous cystadenoma and pseudocyst); **`KRAS`** occurs in both IPMN (~60–80%) and MCN (~50–75%); *RNF43* loss-of-function occurs in subsets of both.
  - **`PaN-low` (IV) vs `PaN-high` (V) discriminator:** `PaN-high` is defined cytologically by single cells or tight three-dimensional budding clusters of **small (`< 12 µm`, smaller than a benign duodenal enterocyte) rounded cells with a high nuclear-to-cytoplasmic ratio**, irregular notched nuclear membranes, hyperchromasia or pale parachromatin clearing, and **background necrosis**, and molecularly by late progression alterations in **`TP53`, `SMAD4`, `CDKN2A` or `PIK3CA`/`PTEN`**.
- **Serous cystadenoma (`WHO Category II Benign`):**
  - Watery, string-sign-negative fluid with **very low CEA (`< 5 ng/ml`)**, intracystic **`glucose >= 50 mg/dl`**, low amylase (`< 250 U/L`), **`VHL`** mutation/3p25 loss (wild-type `KRAS`/`GNAS`), and sparse sheets of **bland cuboidal clear cells** rich in **PAS-positive, diastase-labile glycogen** (alpha-inhibin positive on cell block).
- **Pancreatic pseudocyst (`WHO Category II Benign`):**
  - Completely lacks a true epithelial cyst lining; smears show granular proteinaceous debris, foamy and pigment-laden macrophages, acute/chronic inflammatory cells and **golden-yellow rhomboid/refractile haematoidin pigment**, paired with **elevated amylase (`>= 250 U/L`, often thousands)**, low CEA and wild-type NGS.
- **Lymphoepithelial cyst (`WHO Category II Benign`):**
  - Anucleate squames, mature nucleated squamous cells, keratinaceous debris, cholesterol crystals and small mature lymphocytes. *Biochemical trap:* keratinous cyst fluid can produce **spuriously elevated cyst-fluid CEA (`> 192 ng/ml`)** despite being completely benign (`KRAS`/`GNAS` negative)!

---

## 4. Solid pancreaticobiliary neoplasms and QMH cell-block immunohistochemistry

1. **Ductal adenocarcinoma (PDAC) & extrahepatic/perihilar cholangiocarcinoma (`Category VII`):**
   - *Major triad:* disorganised **"drunken honeycomb"** sheets with uneven nuclear spacing and loss of polarity, **`>= 4:1` anisonucleosis** within a single epithelial sheet, and **single intact malignant cells**; supported by irregular angulated/notched nuclear contours, coarse chromatin or parachromatin clearing, mucinous cytoplasmic vacuolation and tumour necrosis.
   - *Cell-block IHC:* loss of nuclear/cytoplasmic **SMAD4 (DPC4)** (~55% of PDAC) and aberrant **p53** (strong diffuse nuclear overexpression or complete null pattern with positive internal control, ~75%). QMH in-house panel: `p53`, `CK7`, `CK19`, `mCEA`, `Ki-67`.
2. **Pancreatic neuroendocrine tumour (`PanNET`, `Category VII` across G1–G3) vs `PanNEC`:**
   - *PanNET:* cellular aspirates of discohesive single cells, loose rosettes and capillary-associated clusters of uniform **plasmacytoid cells** with eccentric round-to-oval nuclei and coarsely stippled **"salt-and-pepper" chromatin**. Confirm on cell block with QMH **`Synaptophysin`**, **`Chromogranin A`**, **`Ki-67`** (`>= 500` cells in hot spots: **G1 `< 3%`**, **G2 `3–20%`**, **G3 `> 20%`**), **`SSTR2A`** and **`ATRX`** (`MEN1`/`DAXX`/`ATRX` somatic drivers).
   - *PanNEC:* small-cell or large-cell poorly differentiated neuroendocrine carcinoma showing nuclear moulding, crush artefact, geographic necrosis, brisk mitoses, `Ki-67` typically `> 55%`, aberrant **`p53`** and **`RB1`** loss with retained `ATRX`.
3. **Solid pseudopapillary neoplasm (`SPN`, `Category VII`):**
   - Young female pancreatic body/tail solid-cystic mass yielding **branching papillary fronds with delicate metachromatic myxoid/hyalinised fibrovascular stalks**, monomorphic ovoid or tailed ("cercariform") cells, **longitudinal nuclear grooves** ("coffee-bean" nuclei) and **PAS-D-positive** intracytoplasmic/extracellular hyaline globules.
   - *Crucial IHC trap:* SPN is frequently weakly/patchily positive for synaptophysin and CD56, mimicking PanNET! Always run QMH **`Beta-catenin`** (aberrant diffuse nuclear + cytoplasmic staining from `CTNNB1` exon 3 mutation), **`LEF1`**, **`CD10`**, **`PR`** and **`Chromogranin A`** (consistently negative in SPN).
4. **Acinar cell carcinoma (`Category VII`):**
   - Hypercellular aspirates of loose acinar/grape-like clusters and numerous stripped bare nuclei with fragile granular **PAS-D-resistant** zymogen cytoplasm and uniform nuclei containing a **single prominent central nucleolus** (lacking normal ductal honeycomb sheets); positive for trypsin and BCL10 (`AE1/AE3`, `PAS`, `PAS-D`, `AFP` and `Beta-catenin` in-house at QMH; subset of pancreatoblastomas show squamoid nests with nuclear beta-catenin).
5. **Autoimmune pancreatitis & intrapancreatic accessory spleen (`Category II` mimics of solid neoplasia):**
   - *Autoimmune pancreatitis:* storiform fibroinflammatory stromal fragments with increased QMH **`IgG4`**-positive plasma cells (correlate with **`IgG`** ratio and serum IgG4).
   - *Intrapancreatic accessory spleen:* hypervascular well-circumscribed pancreatic tail mass radiologically mimicking PanNET; cytology shows a polymorphous lymphoid background mixed with tangled platelet aggregates and sinusoidal endothelial **littoral cells** co-expressing QMH **`CD68`** and **`CD8`**.

---

## 5. Gallery image attribution

Ten open-licence (`CC0`, `CC BY 2.0`, `CC BY-SA 3.0`) single-frame photomicrographs stored locally as optimised JPEGs (`<= 140 KB`, verified with Pillow and JPEG magic bytes) under `assets/reference/pancreas_biliary_fna/` with zero orphans, paired with verified local correlates from `pancreas_carcinoma/`, `pancreas_net/`, `bile_duct_carcinoma/`, `gallbladder_carcinoma/` and `duodenal_biopsy/`.

| File (`assets/reference/pancreas_biliary_fna/`) | Galleries | Subject / diagnostic role | Credit | Licence | Source |
| --- | --- | --- | --- | --- | --- |
| `fna_adeno_vs_normal_200x.jpg` | `category`, `features` | Pancreatic FNA (Pap, x200): flat benign honeycomb ductal sheet (right) vs disorganised PDAC cluster with >=4:1 anisonucleosis (left) | Ed Uthman, MD, Wikimedia Commons | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Pancreas_FNA;_adenocarcinoma_vs._normal_ductal_epithelium_(200x).jpg |
| `fna_adeno_vs_normal_400x.jpg` | `category`, `features` | Pancreatic FNA (Pap, x400): high-power nuclear comparison of PDAC 4:1 atypia (left) vs uniform honeycomb ductal cells (right) | Ed Uthman, MD, Wikimedia Commons | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Pancreas_FNA;_adenocarcinoma_vs._normal_ductal_epithelium_(400x)_(322383635).jpg |
| `fna_pdac_drunken_honeycomb.jpg` | `category`, `malignantDx`, `features` | Well-differentiated PDAC FNA ('drunken honeycomb' sheet, Diff-Quik): loss of equidistant polarity, nuclear overlap and macronucleoli | Ed Uthman, MD, Wikimedia Commons | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Adenocarcinoma_of_Pancreas,_FNA_(5558060087).jpg |
| `fna_pdac_crowded_cluster.jpg` | `category` | Pancreatic FNA (Diff-Quik): crowded three-dimensional dyscohesive ductal epithelial cluster | Ed Uthman, MD, Wikimedia Commons | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Adenocarcinoma_of_Pancreas,_FNA_(5558642382).jpg |
| `fna_pdac_anisonucleosis.jpg` | `category`, `malignantDx` | PDAC FNA (Diff-Quik): striking >=4:1 nuclear size variation and irregular nuclear contours within one sheet | Ed Uthman, MD, Wikimedia Commons | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Adenocarcinoma_of_Pancreas,_FNA_(5558642608).jpg |
| `fna_pdac_necrosis.jpg` | `category`, `features` | PDAC FNA (Diff-Quik): malignant ductal clusters in a granular necrotic tumour diathesis | Ed Uthman, MD, Wikimedia Commons | CC BY 2.0 | https://commons.wikimedia.org/wiki/File:Adenocarcinoma_of_Pancreas,_FNA_(5558642298).jpg |
| `fna_pannet_pap.jpg` | `category`, `malignantDx`, `features` | PanNET cytology (Pap stain, WHO Category VII): uniform round-to-oval nuclei with stippled 'salt-and-pepper' chromatin | Mikael Häggström, MD, Wikimedia Commons | CC0 | https://commons.wikimedia.org/wiki/File:Cytology_of_pancreatic_well-differentiated_neuroendocrine_tumor_with_salt-and-pepper_chromatin,_Pap_stain.jpg |
| `serous_cystadenoma_he.jpg` | `category` | Pancreatic serous cystadenoma (WHO Category II Benign): microcysts lined by bland glycogen-rich cuboidal clear cells (H&E) | KGH, Wikimedia Commons | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:Pancreatic_serous_cystadenoma_(1).jpg |
| `serous_cystadenoma_high.jpg` | `category` | Pancreatic serous cystadenoma (high power): uniform small round central nuclei and clear glycogenated cytoplasm (H&E) | Nephron, Wikimedia Commons | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:Pancreatic_serous_cystadenoma_-_very_high_mag.jpg |
| `fat_necrosis_pancreatitis.jpg` | `category` | Acute pancreatitis with enzymatic fat necrosis: saponified ghost adipocytes and acute inflammatory rim (H&E) | Patho, Wikimedia Commons | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:Tryptic_fat_tissue_necrosis_in_severe_pancreatitis,_HE_1.JPG |
