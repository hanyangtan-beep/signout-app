# Renal Biopsy (Mass / Neoplastic) — Grounding & House Style

Reference notes for `renal_mass_biopsy` (`schemas/renal_mass_biopsy.json`, `generators/renal_mass_biopsy.js`, `src/renalmassalgo.js`).

> **Panel-only rule**: Thresholds, classification cut-offs, exclusions, and guideline citations below belong in **Checks** (`validate(part)`) and the **Algorithm Drawer** (`src/renalmassalgo.js`) — never inside generated report prose or `Copy for LIS`.

## Primary Sources
- **WHO Classification of Urinary and Male Genital Tumours, 5th edition (2022)** — entity taxonomy, molecularly defined RCCs, `Clear cell papillary renal cell tumour` (reclassified from "carcinoma" to indolent tumour), and ungraded subtypes.
- **GUPS (Genitourinary Pathology Society) Renal Neoplasia Consensus (2021)** — core-needle biopsy reporting recommendations for low-grade oncocytic / eosinophilic renal neoplasms (`Low-grade oncocytic renal neoplasm, favour renal oncocytoma` vs `favour chromophobe RCC` vs `Oncocytic renal neoplasm of low malignant potential, not further classified`).
- **RCPath G099 (Dataset for histopathological reporting of renal neoplasia, V3, September 2024)** — diagnostic items, WHO/ISUP grading, sarcomatoid/rhabdoid/necrosis reporting, and non-neoplastic background kidney assessment.
- **CAP Kidney Protocol 4.3.0.0 (September 2023)** — aligned terminology and immunohistochemical/molecular markers.

## GUPS 2021 Core-Biopsy Oncocytic Terminology
Because a needle core samples only a fraction of a heterogeneous renal mass (hybrid oncocytic/chromophobe tumour, eosinophilic chromophobe RCC, and oncocytoma share overlapping areas):
- Default report wording on core biopsy is conservative:
  - `LOW-GRADE ONCOCYTIC RENAL NEOPLASM, FAVOUR RENAL ONCOCYTOMA; see comment`
  - `LOW-GRADE ONCOCYTIC RENAL NEOPLASM, FAVOUR CHROMOPHOBE RENAL CELL CARCINOMA; see comment`
  - `ONCOCYTIC RENAL NEOPLASM OF LOW MALIGNANT POTENTIAL, NOT FURTHER CLASSIFIED; see comment` (covers hybrid oncocytic/chromophobe tumour [HOCT], low-grade oncocytic tumour [LOT], and eosinophilic vacuolated tumour [EVT] on limited material)
- Definitive `RENAL ONCOCYTOMA` remains selectable in the entity list and triggers a **Checks** reminder (and auto-ticks the sampling caveat comment) documenting that core biopsy cannot exclude chromophobe RCC or hybrid tumour elsewhere in the lesion.

## WHO/ISUP Nucleolar Grading on Core Biopsies
- Applies to **clear cell RCC**, **papillary RCC**, **collecting duct carcinoma**, **FH-deficient RCC**, **TFE3-rearranged RCC**, **ELOC-mutated RCC**, and **high-grade RCC, NOS**.
- **Grade 1**: absent or inconspicuous basophilic nucleoli at 400x.
- **Grade 2**: inconspicuous/absent at 100x; visible and eosinophilic at 400x.
- **Grade 3**: conspicuous and eosinophilic at 100x.
- **Grade 4**: extreme nuclear pleomorphism, multinucleated giant cells, **sarcomatoid** or **rhabdoid** differentiation.
- **NOT graded by WHO/ISUP**: chromophobe RCC, clear cell papillary renal cell tumour (CCPRCT), renal oncocytoma / low-grade oncocytic neoplasms, SDH-deficient RCC, angiomyolipoma, metanephric adenoma, MEST, and non-neoplastic lesions.

## Key QMH Live-Inventory IHC Markers (`src/ihcinventory.js`)
Always display standard pathology names (never raw LIS codes):
- **Core renal lineage & first-line panel**: `PAX8`, `CA-IX` (diffuse box-like vs cup-shaped / luminal-sparing), `CK7`, `CD10`, `AMACR` (`p504s`), `CD117` (`c-kit`).
- **Oncocytic / eosinophilic discriminators**: `CD117`, `CK7`, `GATA3`, `CK20`, `Cathepsin K`, `SDHB`, `FH`, `CA-IX`.
- **High-grade infiltrative / medullary / urothelial discriminators**: `PAX8`, `GATA3`, `p63`, `34betaE12`, `INI1` (`SMARCB1`), `SMARCA4`, `FH`, `ALK`, `EMA`, `AE1/AE3`.
- **Mesenchymal / AML / embryonal / adrenal mimics**: `HMB45`, `Melan-A`, `SMA`, `Cathepsin K`, `WT1`, `CD57`, `SF1`, `Inhibin`, `Vimentin`, `CD34`, `CD31`, `ERG`.
- **Neuroendocrine / haematolymphoid / macrophage**: `Synaptophysin`, `Chromogranin A`, `Ki-67`, `CD20`, `CD3`.
- **Key send-out / molecular tests**: `TFE3` break-apart FISH, `TFEB` FISH/amplification, `2SC` IHC, `BRAF V600E`, `VHL`, `TSC1/2` / `MTOR`, `ELOC`, germline genetics referral (`FH` / HLRCC, `SDHB`, `FLCN` / Birt-Hogg-Dubé, `VHL`, `TSC`).

## Pitfalls & Checks Rules
1. **CA-IX cup-shaped (luminal-sparing)** in a "Clear cell RCC" → prompt **Clear cell papillary renal cell tumour** (check `CK7+` diffuse, `GATA3+`, `34betaE12+`, `CD10-`).
2. **PAX8-negative + GATA3/p63-positive** in a selected RCC → prompt **Invasive urothelial carcinoma involving renal parenchyma**.
3. **PAX8-negative + HMB45/Melan-A-positive** → prompt **Angiomyolipoma** (fat-poor or epithelioid).
4. **PAX8-negative + SF1/Inhibin/Melan-A-positive** → prompt **adrenal cortical neoplasm** mimic.
5. **FH loss / SDHB loss / INI1 loss** → prompt matching molecularly defined entity, hereditary syndrome counselling (`FH`/`SDHB`), or haemoglobinopathy / sickle cell trait correlation (`SMARCB1`-deficient RMC).
6. **Sarcomatoid or rhabdoid differentiation present** with grade ≠ Grade 4 → warn immediately.
7. **Xanthogranulomatous pyelonephritis (XGP)** → confirm `AE1/AE3-`, `PAX8-`, `CD68+` to exclude clear cell RCC mimic on needle core.
8. **Metastatic involvement**: correlate with clinical primary and organ-specific panel (`TTF-1`, `CDX2`, `SATB2`, `ER`, `NKX3.1`).
