---
name: staging-module
description: Create or update AJCC, FIGO, or WHO pathological staging modules in src/staging/ following signout-app's deriveTNM protocol contract, override handling, and Checks-only stage-group rules.
---
# Staging Module

Use this skill when adding a new staging calculator or updating staging rules in `src/staging/`.

## Architecture & Contract

Every protocol lives in `src/staging/<protocol>.js` and is registered in `PROTOCOLS` inside `src/staging/index.js`.

Each protocol module exports:
- `id`: protocol identifier string (matching key in `PROTOCOLS`)
- `edition`: edition string (e.g., `'AJCC 8th edition'`, `'AJCC 9th edition'`), or `(values) => string` when the system depends on site/subtype
- `T(values)` -> `{ cat, note? }`
- `N(values)` -> `{ cat, note?, none? }`
- `M(values)` -> `{ cat, note? }`
- `descriptors(values)` -> subset of `['m', 'r', 'y']`
- `stageGroup(T, N, M, values)` -> `string | null`

### Category & Printing Invariants

- Return **bare** categories from `T()`, `N()`, `M()` (e.g., `'T3'`, `'N1b'`, `'M1a'`, `'Tis'`, `'TX'`, `'N0'`, `'M-'`) — `deriveTNM` in `src/staging/index.js` applies the `p` / `yp` / `rp` prefixes and `(sn)` / `(i+)` / `(m)` modifiers as configured.
- **No regional nodes examined**: When no regional lymph node is examined, return `none: true` from `N(values)`. The category remains `NX` internally for stage-group logic, while `pN` is omitted from the printed `pTNM` string (per CAP / Phase 67 rule).
- **Stage group in Checks only**: Never print stage groups (e.g., `Stage IIIB`, `FIGO IIIC1p`), textbook staging cut-offs, or edition differences in the released report text — surface them in **Checks** (`issues`) only.
- **Manual overrides**: Ensure `values.tnmOverride` parses cleanly through the shared override reader in `src/staging/index.js` (extend the override parser only if a protocol introduces a new valid subcategory like `pTa` or `pT1a1`).

## Workflow

1. **Ground rules**: Verify exact cut-offs and notes against the target CAP protocol, AJCC 8th/9th edition, FIGO, or WHO 5th edition; document sources in `docs/reference/`.
2. **Implement `src/staging/<protocol>.js`**: Keep functions pure and deterministic with safe defaults for missing/blank fields.
3. **Register in `src/staging/index.js`**: Import and add the module to `PROTOCOLS`.
4. **Wire into generator**: Call `deriveTNM(values, '<protocol>')` in `generators/<template>.js`, printing `pTNM` + edition in the synoptic/diagnosis as specified and pushing `stageGroup` + rule `note`s to `issues` (Checks).
5. **Write exhaustive boundary tests** in `tests/staging_<protocol>.test.js`:
   - Every pT boundary (exact cut-off `<=` vs `>`), extension/invasion tier, and site-specific branch
   - Every pN tier, sentinel `(sn)`, ITC `(i+)`, micrometastasis, ENE, and `none: true` (no nodes examined)
   - pM1 subcategories and omitted `M-` when distant metastasis is not applicable
   - `m`, `r`, `y` descriptors and manual `tnmOverride`
   - `stageGroup` combinations and unstageable histological types

## Verification

```bash
npm run lint
node --test "tests/staging_<protocol>.test.js" tests/staging.test.js
node --test 'tests/*.test.js'
```
