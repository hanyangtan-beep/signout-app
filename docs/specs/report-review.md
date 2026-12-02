# Report Readiness Score (rubric v1)

In-app diagnostic Readiness Score (`src/readiness.js`) replacing the earlier Perplexity external-review concept. Runs live on every `renderReport()` pass from deterministic checks plus any Gemini AI review results already run (`aiaudit`, `proofread`, `aiblockkey`), and persists summary columns to the Drive Sheet so readiness badges appear in the **Open…** dialog.

## Calibration

Rubric `v1` was calibrated empirically against 9,337 authorised historical reports in `/Users/hanyangtan/Downloads/210101-260914-BX-anonymised.xlsx`:

- **American spelling (`why === 'British spelling'`) deducts 0 pts** — CAP templates and the hospital LIS accept American spelling (`15.68%` of authorised reports contained US spellings).
- **`cm` vs `mm` unit differences** between macroscopy and microscopy/synoptic are a **non-blocking −5** deduction in *Reconciliation* (normalised scale changes are common in signed reports).
- **Unclosed brackets** are a **non-blocking −2** deduction in *House style*.
- **Unsynced `reconcile.js` items (`needs-sync`)** deduct **−12** in *Reconciliation* and cap the band at **Reconcile before signing (≤ 74)**.
- **Real proofreading edits (−2) and rewrites (−4)** cap the band at **Minor edits (≤ 89)**.

## 6 Weighted Buckets (100 pts total)

1. **Completeness (25)** — deterministic placeholders (`___`, `XX`, `TBC`, `??`, `[ ]`, `<...>`) and engine errors/warnings on completeness.
2. **Reconciliation (25)** — specimen-vs.-diagnosis laterality or part-letter mismatches, `reconcile.js` `needs-sync` items, `aiblockkey` findings, and `cm` vs `mm` mismatches.
3. **Staging & grading (20)** — staging/grading engine errors and `aiaudit` findings (`staging`, `margin`, `biomarker`, `grade`).
4. **Diagnosis ↔ body (15)** — missing/extra part letters, `aiaudit` findings (`diagnosis`, `history`, `concordance`), and diagnosis proofreading/engine issues.
5. **Ancillary & IHC (5)** — IHC/biomarker/ancillary engine errors, warnings, or `aiaudit` `ancillary` findings.
6. **House style (10)** — real proofreading typos/grammar/edits/rewrites (excluding `British spelling`), unclosed brackets, and style warnings.

## Blocking Findings (cap total score at 49 → `Not ready`)

- Engine `Checks` (`out.issues`) with `level === 'error'`
- `aiaudit` or `aiblockkey` findings with `severity === 'critical'` (excluding dismissed)
- Unresolved placeholders (`___`, `XX`, `TBC`, `??`, `[ ]`, `<...>`)
- Specimen-vs.-Diagnosis laterality conflict or missing/extra part letter in Diagnosis

## Bands & AI Verification

- **`Ready to sign` (`ready`, ≥ 90, no blocking)** — simple biopsies and benign resections can reach `ready` on deterministic checks alone; `auditEligible` cancer/synoptic cases require a fresh `aiaudit` (`!stale`).
- **`Checks OK · run audit` (`unverified`, ≥ 90 deterministic)** — `auditEligible` case whose deterministic checks are clean but `aiaudit` has not been run yet or is stale after post-audit edits.
- **`Minor edits` (`minor`, 75–89)** — non-blocking wording, grammar, or minor review items.
- **`Reconcile before signing` (`reconcile`, 50–74)** — unsynced `reconcile.js` items or larger reconciliation/completeness deductions.
- **`Not ready` (`blocked`, ≤ 49)** — any blocking finding.

## Sheet & UI Integration

- **`case_json` (`H`)**: stores `caseState.readiness` via `makeReadinessRecord(readiness)`.
- **Trailing Sheet columns (`I:K`)**: `review_score`, `review_band`, `review_at` written by `toSheetRow` and fetched by `listCases` via `values:batchGet` (`A2:G` + `I2:K`, skipping `case_json`) so the **Open…** dialog displays readiness badges (`96`, `48`, etc.) without downloading full case JSONs.
- **In-app UI**: top-bar `.readiness-pill` in `renderCaseId()`, collapsible 6-bucket **Readiness** card at the top of the report column, and a confirmation prompt on **Copy for LIS** when `band === 'blocked'`.
