---
name: new-pathology-template
description: End-to-end workflow for adding a new histopathology biopsy, benign resection, cancer synoptic, frozen section, or cytology template to signout-app with QMH house-style invariants, manifest registration, intake routing, unit tests, and golden fixtures.
---
# New Pathology Template

Use this skill whenever adding a new reporting template to `signout-app` (or replacing a placeholder in `templates/planned.json`).

## 1. Grounding & Spec First

- Review existing specs in `docs/specs/` and reference notes in `docs/reference/` (including `docs/reference/qmh/` if a QMH Cancer Reporting Template applies).
- Create or update a grounding document in `docs/reference/<id>-morphology.md` (or `docs/reference/<id>-sources.md`) citing CAP, ICCR, RCPath, WHO 5th edition, and QMH conventions.
- Keep all textbook rules, cut-offs, citations, and exclusion logic out of generated report prose — surface them in **Checks** (`issues`) only.

## 2. Scaffold & Register

- Scaffold boilerplate with `scripts/new-template.mjs`:
  ```bash
  node scripts/new-template.mjs <id> --system "<System>" --kind "<kind>" \
    --name "<Full name>" --label "<Menu label>" --organ "<ORGAN>" \
    [--short "<Short name>"] [--rank <N>] [--aliases "a,b"] [--qmh path/to/qmh.html]
  ```
  - Valid `--system` values (`scripts/build-manifest.mjs`): `GI`, `Hepatobiliary`, `GU`, `Renal`, `Gynae`, `Breast`, `Thoracic`, `Head and neck`, `Skin`, `Cardiovascular`, `Lymphoid`, `Soft tissue`, `Endocrine`, `CNS`, `Frozen`, `Biomarkers`, `Cytology`, `General`.
  - Valid `--kind` values: `biopsy`, `benign resection`, `cancer resection`, `frozen`, `cytology`, `biomarker`, `generic`.
  - If `--qmh` produced `schemas/<id>.qmh-draft.json`, curate it into `schemas/<id>.json` and delete the `.qmh-draft.json` file before finishing.
- If replacing a planned placeholder, remove its entry from `templates/planned.json`.
- Regenerate `templates/manifest.json`:
  ```bash
  node scripts/build-manifest.mjs
  ```

## 3. Schema & Generator Invariants

- **British English**: Generated prose and UI labels use British English (`tumour`, `-ise`, `oesophagus`) via `src/style.js`; keep existing stored option values canonical for backward compatibility.
- **Backward compatibility**: Supply safe defaults in `generators/<id>.js` for every field so blank/partial or older saved `case_json` payloads always generate cleanly without throwing.
- **Multi-part provenance**: Always use bracketed letters — `(B)`, `(C)`, `(B–D)` — never `"Part B"` or `"Parts B–D"`. Drop `(A)` on single-part cases unless another part or `otherParts` is present.
- **Diagnosis connectors**: Keep `with` and qualifier connectors lowercase per `houseConnectors` (never `WITH`).
- **IHC stain names**: Display standard pathology names grounded in `src/ihcinventory.js` (e.g., `AE1/AE3`, `PAX8`, `SMA`, `Ki-67`, `TTF-1`, `34betaE12`) — never raw LIS codes.
- **Frozen sections**: Specimen heads use `ORGAN, site/detail`; gross prose uses passive receipt phrasing (`Received in a fresh state is/are ...`), `x` dimensions, Arabic block numerals, and `- Block 1: ...` lines.
- **Upgrade hand-offs**: For benign templates that may uncover incidental malignancy, wire `UPGRADE_TO` (or linked synoptic hand-off) to the paired cancer resection template.
- **Staging**: If the template is a cancer resection, wire `deriveTNM` from `src/staging/index.js` (see the `staging-module` skill) and keep stage groups in **Checks** only.

## 4. Specimen Intake & Reference Gallery

- Add `match` / `aliases` in `schemas/<id>.json` and any specialised routing/preset rules in `src/intake.js` (see the `intake-routing` skill).
- If adding an illustrated morphology/IHC reference panel, attach `reference` to the relevant field in `schemas/<id>.json` using local assets under `assets/reference/` (see the `reference-gallery` skill).

## 5. Tests & Golden Fixtures

- Write comprehensive unit tests in `tests/<id>.test.js` covering:
  - Blank/default generation and backward-compatible empty values
  - Major diagnostic branches, specimen head/diagnosis wording, microscopy, margins, IHC, and `UPGRADE_TO`
  - **Checks** assertions (positive warnings/info and confirming clinical cut-offs never leak into `report`)
  - Intake routing positive cases and negative guards (tumour/biopsy/cytology lines that must NOT route here)
  - Reference gallery image existence and attribution (if present)
  - Byte-for-byte golden fixtures under `tests/fixtures/<id>/*.json` (supporting `--update` only for deliberate wording changes)

## 6. Verification

```bash
npm run lint
node --test "tests/<id>.test.js"
node --test "tests/manifest.test.js" "tests/intake.test.js"
node --test 'tests/*.test.js'
rm -rf dist && npm run build
```

- Confirm `0` ESLint errors, all tests passing, and clean `dist/` build.
- Update `docs/roadmap.md` if shipping a roadmap card (see `release-and-qa`).
