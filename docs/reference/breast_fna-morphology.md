# Breast fine needle aspiration cytopathology (IAC Yokohama / WHO) — morphology, adequacy and reference gallery

Grounding record for `schemas/breast_fna.json`, `generators/breast_fna.js` and the Layout-B diagnostic workstation `src/breastfnaalgo.js`. Nothing in this document prints in a released report: released reports carry only the specimen preparation line, observed cytomorphological and cell-block ancillary findings, concise diagnostic interpretation and triple-assessment correlation comment. Quantitative adequacy thresholds, risk-of-malignancy (ROM) ranges and exclusion pearls remain strictly inside the **Checks** panel, algorithm workstation and visual reference galleries.

---

## 1. Classification framework and published risk of malignancy

The template implements the five-tier **International Academy of Cytology (IAC) Yokohama System for Reporting Breast Fine Needle Aspiration Biopsy Cytopathology** ([Field et al., *Acta Cytologica* 2019](https://pubmed.ncbi.nlm.nih.gov/30844799/); Field et al., *The International Academy of Cytology Yokohama System for Reporting Breast Fine Needle Aspiration Biopsy Cytopathology*, Springer 2020) harmonised with the **WHO Reporting System for Breast Cytopathology** (WHO/IARC 2024):

| Category | Diagnostic heading | Published ROM range | Standard triple-assessment & management correlation |
| --- | --- | --- | --- |
| **C1** | Insufficient / inadequate | `2.6–4.8%` | Correlate with clinical and imaging findings; repeat ultrasound-guided aspiration or perform ultrasound-guided core needle biopsy if a lesion persists. |
| **C2** | Benign | `1.4–2.3%` | Triple-assessment concordance permits routine follow-up or conservative management; discordant clinical or sonographic suspicion mandates core needle biopsy. |
| **C3** | Atypical | `13–15.7%` | Multidisciplinary triple-assessment correlation with ultrasound-guided core needle biopsy (or surgical excision where appropriate). |
| **C4** | Suspicious of malignancy | `84.6–97.1%` | Mandatory histological confirmation by core needle biopsy (with ER, PR and HER2 biomarker profiling) prior to definitive surgery or neoadjuvant therapy. |
| **C5** | Malignant | `99–100%` | Essential correlation with triple assessment; perform core needle biopsy whenever confirmation of stromal invasion or ER, PR and HER2 profiling is required before definitive treatment. |

---

## 2. Adequacy threshold and the three IAC Yokohama exceptions

> **House-style boundary:** Adequacy is assessed on the final laboratory preparations. Never print the quantitative `>= 7` epithelial tissue fragment rule in released microscopy or diagnosis prose — translate solid-mass paucicellularity to concise clinical wording (`scant epithelial cellularity`) and keep numeric thresholds in **Checks** and the algorithm drawer.

- **Baseline solid-mass threshold:** For a clinically or sonographically discrete solid breast nodule, an adequate benign sample generally contains at least **seven well-preserved epithelial tissue fragments** (each comprising approximately 20 or more ductal cells) so that true parenchymal sampling is distinguished from perilesional fibroadipose tissue.
- **Exception 1 — Resolved simple / apocrine cyst (`C2`):** A cystic lesion that collapses completely following aspiration and yields proteinaceous cyst fluid containing foamy macrophages and/or benign apocrine metaplastic sheets is adequate and categorised as **C2 (Benign)** despite lacking seven ductal fragments. Conversely, acellular fluid from a residual mass or complex cyst remains **C1**.
- **Exception 2 — Specific inflammatory / non-epithelial mass lesion (`C2`):** Aspirates of acute suppurative mastitis / breast abscess (sheeted neutrophils), fat necrosis (lipid-laden foamy histiocytes, multinucleated giant cells and degenerate adipocytes) or granulomatous mastitis (epithelioid histiocyte aggregates) that account for the clinical/sonographic abnormality are categorised as **C2 (Benign)** without requiring seven benign ductal fragments.
- **Exception 3 — Any cytological atypia precludes `C1`:** Any specimen showing nuclear or architectural atypia, suspicious single intact cells or frank malignant clusters must **never** be placed in C1; categorise as **C3**, **C4** or **C5** according to the quality and quantity of abnormal cells.

---

## 3. Core cytomorphological discriminators and classic FNA pitfalls

### 3.1 Myoepithelial bipolar nuclei, epithelial cohesion and stromal fragments
- **Fibroadenoma (`C2`) vs cellular fibroepithelial lesion / phyllodes tumour (`C3`/`C4`):**
  - *Fibroadenoma* displays the classic triad of large cohesive monolayered and branching ("staghorn" / antler-like) sheets of uniform ductal cells with overlying dark oval myoepithelial nuclei, **numerous bare bipolar oval nuclei** scattered in the background and hypocellular metachromatic **fibromyxoid stromal fragments**.
  - *Cellular fibroepithelial lesions / phyllodes tumours* demonstrate large folded epithelial clefts accompanied by **hypercellular stromal fragments** showing plump spindle cells, stromal nuclear atypia and dispersed atypical plump stromal cells; low-grade phyllodes tumour overlaps with cellular fibroadenoma on FNA and warrants **C3** (or **C4** when stromal overgrowth and atypia are marked) for core biopsy / excision.
- **Papillary lesions (`C3` vs `C4`/`C5`):**
  - Three-dimensional **branching papillary fronds with delicate fibrovascular cores**, palisaded columnar epithelial cells and background haemosiderin-laden macrophages cannot reliably separate benign intraductal papilloma from papilloma with ADH/DCIS, encapsulated papillary carcinoma or solid papillary carcinoma on cytology alone; assign **C3 (Papillary neoplasm)** when bland/myoepithelial-bearing, or **C4/C5** when overt clonal high-grade or tall-columnar malignant monotony with single intact cells is present.
- **Discohesive intact single atypical cells vs bare bipolar nuclei (`C4`/`C5` vs `C2`):**
  - Benign bare myoepithelial nuclei are **stripped of cytoplasm**, small, smooth and oval/bipolar. In contrast, carcinoma sheds **discohesive intact single epithelial cells** retaining well-defined cytoplasm around eccentric enlarged irregular nuclei alongside crowded three-dimensional clusters lacking myoepithelial cells.

### 3.2 High-risk false-negative and false-positive pitfalls
1. **Mucinous carcinoma false-negative trap:** Abundant pools of pale cyanophilic/metachromatic **extracellular mucin** traversed by **delicate branching ("chicken-wire") capillaries** and floating bland three-dimensional epithelial balls are diagnostic of **mucinous carcinoma (`C4`/`C5`)** even when nuclear atypia is low-grade. Paucicellular mucin without chicken-wire vessels or single intact cells should be reported cautiously as **C3 (Mucinous lesion of uncertain nature)** rather than C2 so mucocoele-like lesion with ADH/DCIS or hypocellular mucinous carcinoma is excluded histologically.
2. **Classic invasive lobular carcinoma false-negative trap:** Paucicellular aspirates of **small uniform cells** only slightly larger than lymphocytes, arranged singly and in short **single-file ("Indian-file") chains** with eccentric nuclei and targetoid **intracytoplasmic mucin lumina**, frequently mimic benign lymphocytes or histiocytes; classify as **C4** or **C5** and confirm loss of membranous **E-cadherin** (with cytoplasmic **p120**) on cell block or core needle biopsy.
3. **Lactational / pregnancy false-positive trap:** Secretory epithelium during pregnancy or lactation shows cellular acinar groups and dispersed naked nuclei with **prominent single central macronucleoli** and fragile finely **vacuolated cytoplasm in a frothy lipid-rich background**. Recognising clinical history, preserved acinar polarity and stripped benign nuclei prevents a false-positive C5 call.
4. **Apocrine metaplasia (`C2`) vs apocrine carcinoma (`C5`):** Benign apocrine sheets in fibrocystic change have abundant granular cytoplasm, sharp cell borders and uniform round nuclei with single central nucleoli. **Apocrine carcinoma** exhibits discohesive single apocrine cells, marked nuclear pleomorphism (often >3–4x variability), coarse chromatin, multiple macronucleoli, mitotic activity and necrotic debris.
5. **Granulomatous mastitis infectious work-up (`C2`):** Epithelioid granulomas and suppurative granulomatous inflammation require cell-block **ZN**, **GMS** and **Gram** stains (specifically inspecting clear lipid spaces rimmed by neutrophils for Gram-positive coryneform bacilli of *Corynebacterium kroppenstedtii* in cystic neutrophilic granulomatous mastitis) plus microbiological culture correlation.

---

## 4. Cell-block immunocytochemistry and QMH inventory alignment

All antibodies recommended by the workstation (`src/breastfnaalgo.js`) map directly to standard display names in `src/ihcinventory.js` and `src/holdstains.js`:
- **Myoepithelial retention / loss:** `p63`, `Calponin`, `SMA` (note: FNA cytology and cell-block fragments cannot definitively exclude invasion when DCIS fragments are aspirated; confirm invasion on core needle biopsy before mastectomy or systemic therapy).
- **Ductal hyperplasia vs clonal low-grade proliferation:** `CK5/6` (heterogeneous mosaic positivity in benign UDH vs clonal negativity in ADH / low-grade DCIS / solid papillary neoplasm) paired with strong diffuse `ER`.
- **Lobular lineage:** `E-cadherin` (complete membranous loss) and `p120` (diffuse cytoplasmic redistribution).
- **Mammary lineage & biomarkers on cell block:** `GATA3`, `SOX10` (triple-negative / basal-like / metaplastic), `AR` and `GCDFP-15` (apocrine), `ER`, `PR`, `HER2` (clone 4B5; `2+` equivocal reflexed to dual ISH) and `Ki-67`.

---

## 5. Reference gallery attribution

Four newly curated open-licence single-frame breast FNA Pap-stain photomicrographs are stored in `assets/reference/breast_fna/` (`<= 94 KB`, JPEG, zero orphans) and paired with verified histological and immunohistochemical correlates from `assets/reference/breast_biopsy_core/`, `assets/reference/breast_excision/`, `assets/reference/breast_dcis/`, `assets/reference/breast_carcinoma/`, `assets/reference/breast_biomarkers/`, `assets/reference/gyn_biomarkers/` and `assets/reference/lymph_node_fna/`.

| Local asset | Galleries | Diagnostic subject | Credit | Licence | Source |
| --- | --- | --- | --- | --- | --- |
| `assets/reference/breast_fna/fibroadenoma_fna_pap.jpg` | `category`, `benignDx`, `features` | Fibroadenoma breast FNA (Pap stain): cohesive flat/staghorn ductal sheet, intermingled oval myoepithelial nuclei and spindle stromal fragments | Nephron, Wikimedia Commons | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:Fibroadenoma_1_-_cytology.jpg |
| `assets/reference/breast_fna/fibrocystic_apocrine_fna_pap.jpg` | `category`, `benignDx`, `features` | Fibrocystic change breast FNA (Pap stain): cohesive sheet of benign apocrine metaplastic cells with abundant granular cytoplasm | Nephron, Wikimedia Commons | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:Fibrocystic_changes_of_breast_-_cytology_1.jpg |
| `assets/reference/breast_fna/papillary_neoplasm_fna_pap.jpg` | `category`, `malignantDx`, `features` | Papillary neoplasm breast FNA (Pap stain): branching three-dimensional papillary epithelial fronds with fibrovascular cores (IAC Yokohama C3) | Nephron, Wikimedia Commons | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:Breast_papillary_neoplasm_1.jpg |
| `assets/reference/breast_fna/ductal_carcinoma_fna_pap.jpg` | `category`, `malignantDx`, `features` | Breast carcinoma NST FNA (Pap stain): crowded three-dimensional malignant clusters lacking myoepithelial cells with discohesive intact single tumour cells (IAC Yokohama C5) | Nephron, Wikimedia Commons | CC BY-SA 3.0 | https://commons.wikimedia.org/wiki/File:Ductal_carcinoma_2_-_cytology.jpg |
