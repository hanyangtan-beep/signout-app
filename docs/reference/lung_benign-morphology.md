# Lung — Non-Neoplastic & Benign Resection (`lung_benign`) — Morphology & Grounding Notes

## Scope
Covers surgical resections of non-neoplastic lung parenchyma and benign pulmonary lesions (lobectomy, wedge resection, segmentectomy, bullectomy/blebectomy, sequestrectomy, cyst excision, pneumonectomy) distinct from:
- **`lung_carcinoma`**: primary lung cancer & neuroendocrine tumour synoptics (AJCC 9th / CAP / IASLC) — linked via `UPGRADE_TO` when incidental carcinoma or carcinoid is discovered.
- **`lung_explant`**: native diseased whole-lung explants for transplantation (UIP/IPF, LAM, PLCH, CF) and failed lung allograft re-transplants.
- **`lung_biopsy`**: transbronchial, endobronchial, CT-guided core, and cryobiopsies.
- **`frozen_section`**: intraoperative consultations.
- **`respiratory_cytology` / `fluid_cytology`**: sputum, BAL, washings, brushings, pleural fluid.

## Primary Sources & Classifications
1. **WHO Classification of Tumours: Thoracic Tumours (5th edition, 2021)** — pulmonary hamartoma, sclerosing pneumocytoma, solitary fibrous tumour, inflammatory myofibroblastic tumour, chondroma, granular cell tumour, mucinous adenocarcinoma arising in CPAM type 1, and pleuropulmonary blastoma differential in CPAM type 4.
2. **Stocker Classification of Congenital Pulmonary Airway Malformations (CPAM Types 0–4)** and **Bronchopulmonary Sequestration (Intralobar vs. Extralobar & Hybrid lesions)** (Stocker JT, *Mod Pathol* 2002; Langston C, *Semin Pediatr Surg* 2003).
3. **RCPath Tissue Pathways for Non-Neoplastic Thoracic Pathology** & QMH surgical pathology house reporting register (British English, passive receipt gross wording, `"Sections show..."` microscopy openings, lowercase diagnosis connectors, QMH 190-stain standard names).

## Key Diagnostic Criteria & Pitfalls (Checks-Only — Never Printed in Report Prose)

### 1. Bronchopulmonary Sequestration & Congenital Malformations
- **Bronchopulmonary sequestration (pulmonary sequestrum)**: non-functioning mass of lung parenchyma lacking normal communication with the tracheobronchial tree and supplied by an aberrant systemic artery (typically from the descending thoracic or abdominal aorta).
  - **Intralobar sequestration (~75%)**: shares the visceral pleura of the surrounding lobe (classically posterior basal segment of lower lobe, L > R); usually presents in older children/adults with recurrent infection, mucin-filled ectatic airways, foamy macrophages, chronic inflammation, fibrosis, and thickened elastic systemic arteries with atherosclerotic/hypertensive change.
  - **Extralobar sequestration (~25%)**: invested by its own separate visceral pleura; venous drainage typically systemic; often associated with CPAM type 2-like histology (**hybrid lesion**).
- **CPAM (CCAM)**:
  - **Type 1** (60–70%): large cysts (>2 cm) lined by pseudostratified ciliated columnar epithelium; may contain focal mucinous cell clusters — extensive mucinous proliferation requires thorough sampling to exclude *KRAS*-mutated invasive mucinous adenocarcinoma.
  - **Type 2** (15–20%): multiple smaller cysts (<2 cm) lined by cuboidal-to-columnar bronchiolar-type epithelium; frequently seen in hybrid lesions with extralobar sequestration.
  - **Type 3** (5–10%): solid/microcystic (<0.5 cm) bronchiolar-type structures.
  - **Type 4** (~10%): peripheral thin-walled cysts lined by flattened type I/II pneumocytes — critical differential is **cystic (type I) pleuropulmonary blastoma (PPB)**; sample cyst walls extensively for subepithelial cambium layer / primitive rhabdomyoblastic stroma and correlate with *DICER1*.
- **Bronchogenic cyst**: unilocular cyst lined by pseudostratified ciliated columnar respiratory epithelium with hyaline cartilage, smooth muscle, and seromucinous glands in the wall.

### 2. Emphysema, Bullous Disease & Pneumothorax
- Subpleural blebs/bullae with visceral pleural fibrosis, reactive mesothelial hyperplasia, and **eosinophilic pleuritis** (classic reactive change secondary to pneumothorax — not eosinophilic granulomatosis/LCH).
- In reproductive-age women with right-sided catamenial pneumothorax, check for pleural endometriosis (endometrial glands and/or stroma confirmed with `ER`, `CD10`, `PAX8`).

### 3. Bronchiectasis, Suppurative & Infectious Disease
- **Bronchiectasis**: irreversible bronchial dilatation with chronic mural inflammation, ulceration, cartilage destruction, peribronchial fibrosis, and luminal mucopurulent exudate.
- **Aspergilloma (fungal ball / mycetoma)**: tangled mass of septate, acute-angle (45°) branching fungal hyphae within a pre-existing cavity; confirm absence of tissue/angioinvasion in the cavity wall.
- **Necrotising granulomatous inflammation**: perform `ZN` and `GMS`/`PAS` special stains and correlate with mycobacterial/fungal culture and PCR.

### 4. Benign Lung Tumours & Tumour-Like Lesions
- **Pulmonary hamartoma**: well-circumscribed lobulated nodule composed of mature hyaline cartilage, fibromyxoid tissue, adipose tissue, and clefts lined by entrapped benign respiratory epithelium.
- **Sclerosing pneumocytoma**: benign neoplasm with dual cell population (surface cuboidal cells: `TTF-1+`, `EMA+`, `AE1/AE3+`; round stromal cells: `TTF-1+`, `EMA+`, `AE1/AE3−`) showing variable papillary, solid, sclerotic, and haemorrhagic patterns; avoid misdiagnosing adenocarcinoma or carcinoid.
- **Solitary fibrous tumour (SFT)**: bland spindle cells in patternless architecture with staghorn vessels; confirm diffuse nuclear `STAT6` and `CD34` positivity; note Demicco risk assessment criteria in Checks when relevant.
- **Inflammatory myofibroblastic tumour (IMT)**: intermediate-grade neoplasm; assess `ALK` (or `ROS1`/`NTRK`) and excision margin.

### 5. Vascular & Ischaemic Lesions
- **Pulmonary AVM**: tortuous, dilated thin- and thick-walled abnormal vascular channels without intervening capillary bed.
- **Pulmonary infarction**: wedge-shaped haemorrhagic coagulative necrosis with ghosts of alveolar septa, fibrinous pleuritis, and often an occlusive thromboembolus.
