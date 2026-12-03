# Sign-out Assistant (`signout-app`) — Project Rules

## Overview
**Sign-out Assistant** is a schema-driven histopathology diagnostic reporting web app (139 templates) written in plain ES modules (no frontend framework), bundled with `esbuild`, and backed by Google Drive (Google Docs + Google Sheets) for case persistence. Live site: `https://hanyangtan-beep.github.io/signout-app/`.

## Repository Layout
- `schemas/` — Template JSON schemas, field definitions, and template manifest.
- `generators/` — Pure report generators, AJCC/FIGO/WHO staging modules, calculators, and morphology libraries.
- `src/` — Browser app (`app.js`, `engine.js`, `docformat.js`, `drive.js`, `readiness.js`, `aiaudit.js`, `proofread.js`, `reconcile.js`, `ihcinventory.js`, `vertexai.js`, `gate.js`, `style.js`).
- `tests/` — `node:test` unit and golden-fixture test suite.
- `cloud-run-proxy/` — Standalone Node/Cloud Run proxy (`server.mjs`) routing in-app clinical AI tasks to Vertex AI Gemini models (has its own `package.json`).
- `docs/` — Architecture/feature specs (`docs/specs/`), QMH reference pages (`docs/reference/qmh/`), and `docs/roadmap.md`.
- `tools/` & `scripts/` — Build (`tools/build.js`), fixture capture, QA, and template scaffolding (`scripts/new-template.mjs`).

## Commands & Verification
Run these checks before considering any code change complete:
- Lint: `npm run lint` (must pass with 0 errors)
- Tests: `npm test` (requires `npm install` in both repo root and `cloud-run-proxy/`)
- Production build: `rm -rf dist && npm run build` (always clear `dist/` first on macOS to avoid Spotlight `EPERM` errors)
- New template scaffold: `npm run new-template`

## Pathology & House-Style Invariants
- **British English & spelling**: Generated prose and UI use British English (`tumour`, `-ise`) via `src/style.js`; keep stored schema option values in their existing canonical form. In Readiness Score (`src/readiness.js`), American spelling flags from `proofread.js` deduct **0 pts** because CAP templates and hospital LIS accept American spelling.
- **Released-report register**: Never print textbook rules, staging cut-offs, citations, or exclusion logic in generated report text—surface those in the **Checks** panel only.
- **Multi-part provenance**: Always use bracketed letters—`(B)`, `(C)`, `(B–D)`—never `"Part B"` or `"Parts B–D"`. Single-part cases drop `(A)` unless a second part or `otherParts` is present.
- **Diagnosis connectors**: Keep `with` and qualifier phrases lowercase per `houseConnectors` (never capital `WITH`).
- **Frozen sections**: Specimen heads use `ORGAN, site/detail` (e.g., `SKIN, left cheek skin`); gross descriptions use passive receipt phrasing (`Received in a fresh state is/are ...`), `x` dimensions, Arabic block numerals, and `- Block 1: ...` lines.
- **IHC stain names**: Display standard pathology names (e.g., `Ki-67`, `AE1/AE3`, `SMA`, `TTF-1`, `34betaE12`) grounded against the live QMH 190-stain inventory in `src/ihcinventory.js`—never show raw cryptic LIS codes as primary names.
- **Prostate biopsy**: Report container aggregate Gleason + total/max tumour length (mm) + % tissue by default; sum discontinuous foci (no end-to-end measurement); round `% GP4` to 5% increments (including `<5%`); separate MRI-targeted vs. Systematic lines in `SUMMARY:`.

## PHI, Privacy & Clinical AI Boundaries
- Never commit, log, or send patient identifiers (HKID, patient names, phone numbers, DOBs) to any external service.
- Always run `phiWarnings()` (`src/docformat.js`) before Drive saves and before Vertex AI requests; `cloud-run-proxy/server.mjs` also enforces `checkPhi`.
- `CLINICAL & IMAGING NOTES` (`caseState.meta.imaging`) saves only in `case_json` and the optional Google Doc section—never include it in `Copy for LIS` or generated report blocks.
- Keep all in-app clinical AI workflows (staging/CPC audit, proofreading, IHC suggestions, intake routing, Han Slide vision) routed through `cloud-run-proxy/` (Vertex AI).

## Preserved Identifiers & Storage Contracts
- **Branding vs. identifiers**: Visible UI and PWA branding is **Sign-out Assistant**, but **never change** the GitHub Pages path (`/signout-app/`), Google Drive Sheet/folder names (`Sign-out cases`), `gate.js` salt (`signout-gate:v1:`), or `localStorage` keys (`signout.*`).
- **Google Sheet columns (`A:K`)**: `accession, updated, status, template, parts, doc_url, doc_id, case_json, review_score, review_band, review_at`. Keep `listCases` fetching `A2:G` + `I2:K` via `values:batchGet` so `case_json` (`H`) is skipped in the Open list.
- **Backward compatibility**: Saved `case_json` payloads from older versions must always load and generate cleanly; supply safe defaults in generators for any new fields.

## UI & Git Preferences
- Keep the top bar single-row with `New`, `Open`, `Save`, `Save & new`, account avatar, and `⋯` always visible on desktop, and keep the case identity/readiness pill (`#case-id`) in the Case column header.
- Prefer simple storage using the existing Google Drive case Doc and Sheet `case_json` over adding extra Drive files or Sheet columns.
- **Git discipline**: Do not `git commit` or `git push` unless explicitly instructed.
