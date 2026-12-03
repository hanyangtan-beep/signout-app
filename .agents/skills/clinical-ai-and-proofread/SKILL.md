---
name: clinical-ai-and-proofread
description: Workflow and safety invariants for modifying proofreading rules, clinical AI prompts, Vertex AI proxy endpoints, write-back/patch logic, and AI evaluation benchmarks in signout-app.
---
# Clinical AI & Proofreading

Use this skill when editing any clinical AI, proofreading, staging-audit, IHC suggestion, intake AI, or Cloud Run proxy code.

## Key Files

- `src/proofread.js` — deterministic rule checks, `PROTECTED` clinical guard tokens, whole-segment rewrites (`groupEditsAsRewrites`), prompt/reply parsing & vetting (`buildPrompt`, `parseReply`, `vetReply`).
- `src/writeback.js` — routing accepted proofreading edits back into form fields or `caseState.patches` inside `case_json`.
- `src/readiness.js` — Readiness Score (remember: American spelling flags from `proofread.js` deduct **0 pts** because CAP templates and hospital LIS accept American spelling).
- `src/aiaudit.js`, `src/aiblockkey.js`, `src/aidraft.js`, `src/aiextract.js`, `src/aiihc.js`, `src/aifeedback.js` — in-app clinical AI features.
- `src/vertexai.js` & `cloud-run-proxy/server.mjs` — Vertex AI client and Cloud Run proxy.
- `src/docformat.js` — `phiWarnings()` client-side PHI scanner.
- `src/ihcinventory.js` — live QMH 190-stain inventory grounding IHC suggestions.
- `tools/eval-ai.mjs` & `tools/smoke-vertex-hk.mjs` — offline dry-run and live Vertex AI evaluation harnesses.

## Non-Negotiable Safety & Privacy Invariants

1. **Zero PHI egress**:
   - Never log, commit, or transmit patient identifiers (HKID, patient names, phone numbers, DOBs, accession numbers in AI prompts).
   - Always run `phiWarnings()` (`src/docformat.js`) before Vertex AI requests and Drive saves.
   - Preserve server-side `checkPhi` enforcement in `cloud-run-proxy/server.mjs`.
2. **Clinical Notes boundary**: `CLINICAL & IMAGING NOTES` (`caseState.meta.imaging`) may save in `case_json` and the optional Google Doc section only — never include it in `Copy for LIS` or generated report blocks.
3. **Proxy routing**: Keep all in-app clinical AI workflows (proofreading, staging/CPC audit, IHC assistant, intake routing, shorthand extraction/drafting, Han Slide vision) routed through `cloud-run-proxy/` (Vertex AI).
4. **Clinical fact protection**:
   - Proofreading edits must NEVER silently change a number, unit, laterality/side, negation, grade, stage, margin status/distance, biomarker result, or diagnosis.
   - Any suggestion altering protected tokens or facts must be flagged (never auto-accepted via `Accept all`).
5. **Backward compatibility**: Saved `case_json` payloads with older proofreading/patch shapes must load cleanly.

## Verification

1. **Lint & unit tests**:
   ```bash
   npm run lint
   node --test tests/proofread.test.js tests/writeback.test.js tests/vertexai.test.js tests/hanslide.test.js
   node --test 'tests/*.test.js'
   ```
2. **Offline AI eval dry-run** (verifies prompts, fixtures, and `phiWarnings()` with no credentials needed):
   ```bash
   node tools/eval-ai.mjs --dry-run
   ```
3. **Proxy dependencies**: If `cloud-run-proxy/package.json` changed, update `cloud-run-proxy/package-lock.json` and run `npm --prefix cloud-run-proxy ci`.
4. **Live smoke/eval** (only when GCP credentials are explicitly configured in the environment — never hardcode keys):
   ```bash
   node tools/smoke-vertex-hk.mjs
   ```
