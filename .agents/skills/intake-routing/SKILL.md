---
name: intake-routing
description: Safely add or tune specimen-line intake parsing, template routing, and field presets in src/intake.js and schema match blocks without causing route regressions across existing templates.
---
# Specimen Intake Routing

Use this skill when adding intake routes for a new template, fixing misrouted LIS specimen lines, or improving preset extraction (`site`, `side`, `procedure`, `detail`).

## Key Files

- `src/intake.js` — pure functions (`parseIntake`, `matchParts`, `presetValues`, `deriveTitle`, `splitTriple`, `tidyPart`). No DOM access.
- `schemas/<id>.json` — `aliases` and `match: { site, procedure, clinical }` metadata compiled into `templates/manifest.json` by `node scripts/build-manifest.mjs`.
- `docs/specs/specimen-intake.md` — authoritative house LIS format and routing rules.
- `tests/intake.test.js` (and template-specific tests like `tests/peritoneal_pod.test.js`) — routing assertions.

## LIS Format Rules

- Parts are lettered `(A)`..`(Z)` only; parenthesised numbers such as `(8a)` are lymph node stations, not part markers.
- Single-part lines carry no `(A)`. Unlettered multi-part exports split on newlines or a comma with no following space (`,(?=\S)`), while `"Site, detail, Procedure"` keeps spaces after commas.
- Leading `Others,` is an LIS null category and stripped by `tidyPart`; duplicated `"Organ, Organ"` collapses to one.

## Workflow

1. **Prefer schema metadata first**: Update `aliases` and `match` in `schemas/<id>.json` and run `node scripts/build-manifest.mjs` before adding bespoke rules in `src/intake.js`.
2. **Add bespoke rules cleanly in `src/intake.js`** when disambiguation depends on:
   - Procedure cues (e.g., biopsy vs excision vs radical resection vs cytology fluid/washing)
   - Clinical history cues (e.g., known carcinoma routing to cancer synoptic rather than benign form)
   - Bare abbreviations (`POD`, `LEEP`, `TURBT`, `TSS`) that need strict word-boundary matching so substrings don't collide.
3. **Add explicit negative guards**: Every new route MUST define what stays OFF the template, such as:
   - Cytology washings/fluids/FNAs staying on cytology templates
   - Frozen sections staying on `frozen_section`
   - Tumour/carcinoma/sarcoma lines staying off benign resection templates
   - Biopsies staying off resection synoptics (and vice versa)
   - Lymph node / margin-only parts staying on their dedicated forms
4. **Verify presets (`presetValues`)**: Check that extracted `side`, `site`, `procedure`, and indication values map to valid canonical option strings in the target schema.
5. **Document & test**:
   - Add positive and negative routing assertions in `tests/intake.test.js` (and/or `tests/<id>.test.js`).
   - Update `docs/specs/specimen-intake.md` if introducing a new routing rule or exception.

## Verification

```bash
node scripts/build-manifest.mjs
npm run lint
node --test tests/intake.test.js tests/aiintake.test.js
node --test 'tests/*.test.js'
```
