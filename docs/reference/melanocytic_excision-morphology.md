# Melanocytic Lesion Excision — Grounding & WHO 5th Edition Morphology

## Scope
`melanocytic_excision` (Skin, `benign resection`, rank 31) covers the full WHO Classification of Skin Tumours (5th edition) spectrum of non-invasive melanocytic lesions excised or biopsied for diagnostic evaluation and margin clearance:
- **Conventional & congenital melanocytic naevi**: junctional, compound, intradermal, congenital-pattern (superficial/deep), halo (Sutton), recurrent/traumatised, combined, and special-site naevi (acral, genital/milk-line, scalp/ear/flexural).
- **Dysplastic / atypical melanocytic naevi**: 2-tier WHO 5th edition grading (low-grade / mild-to-moderate cytological atypia vs. high-grade / severe cytological atypia).
- **Intermediate melanocytomas (pathway-classified)**:
  - Spitz naevus, pigmented spindle cell naevus of Reed, and Spitz melanocytoma (atypical Spitz tumour)
  - WNT-activated deep penetrating / plexiform melanocytoma (DPN)
  - BAP1-inactivated melanocytoma (BIM)
  - Common blue naevus, cellular blue naevus, and atypical cellular blue naevus / melanocytoma
  - Pigmented epithelioid melanocytoma (PEM; `PRKAR1A`-inactivated / `PRKCA`-fused)
  - Melanocytic tumour of uncertain malignant potential (MELTUMP)
- **In situ melanoma**: Melanoma in situ (superficial spreading / pagetoid type), Lentigo maligna (high-CSD in situ), and Acral melanoma in situ.
- **Invasive melanoma hand-off**: Selecting `Invasive melanoma – upgrade to Melanoma excision synoptic` activates one-click `UPGRADE_TO` → `melanoma` (AJCC 8th edition pTNM synoptic).

## Classification & Reporting Guidelines (Checks Panel Only)
Clinical rules, thresholds, and consensus classification frameworks are surfaced **strictly in the Checks panel** (`validate()`) and never printed into released report prose:
- **WHO 5th edition Skin Tumours (2023/2025)** — 9-pathway molecular/CSD framework separating low-CSD (`BRAF V600E`), high-CSD (lentigo maligna), Spitz (`HRAS` / kinase fusions), acral, mucosal, congenital (`NRAS`), blue (`GNAQ`/`GNA11`), and WNT-activated (`CTNNB1`/`APC`) / `BAP1`-inactivated / `PRKAR1A`-inactivated melanocytomas.
- **MPATH-Dx v2.0** (Class 0–IV risk-stratification context): surfaced as advisory `info` in Checks to support consistent margin/re-excision recommendations (e.g., low-grade dysplastic naevus vs. high-grade dysplastic naevus / MIS).
- **Surgical clearance**: Royal College of Pathologists / British Association of Dermatologists / NCCN advisory (`>= 5 mm` typical margin for MIS/LM surfaced in Checks `info`, never in prose).
- **Red-flag Checks**: dermal mitoses `>= 2/mm²`, deep/atypical mitoses, ulceration, diffuse `PRAME` (4+), or clonal `p16` loss on a lesion labelled benign prompt review/exclusion of melanoma.
- **Syndromic / molecular Checks**:
  - `BAP1`-inactivated melanocytoma → consider germline `BAP1` tumour predisposition syndrome correlation if multiple/early-onset/family history.
  - `PEM` → note rare Carney complex association (`PRKAR1A`) and MDT/sentinel node discussion as appropriate.
  - `WNT-activated DPN` → typically `CTNNB1`/`APC` altered; note complete excision advisory.

## Standard QMH IHC Panel Names
Grounded against `src/ihcinventory.js`:
- Pan-melanocytic: `SOX10`, `S100`, `Melan-A` (`MART-1`), `HMB-45`
- Risk / diagnostic adjuncts: `PRAME`, `p16`, `Ki-67`
- Pathway-specific: `BAP1`, `Beta-catenin`, `LEF1`, `BRAF V600E`, `ALK`, `ROS1`, `Pan-TRK`, `PRKAR1A`

## Reference Sources
- WHO Classification of Tumours: Skin Tumours, 5th edition (IARC, 2023/2025).
- MPATH-Dx v2.0 (Barnhill RL, Elder DE, Piepkorn MW, et al. *JAMA Dermatol.* 2023).
- RCPath *Dataset for histopathological reporting of primary cutaneous malignant melanoma* (G038) & *Tissue pathways for dermatopathology* (G075).
- QMH Cancer Reporting Template *Skin-Melanoma* (`docs/reference/Skin-Melanoma.html`).
