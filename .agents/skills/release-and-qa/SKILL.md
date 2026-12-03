---
name: release-and-qa
description: Pre-release verification, roadmap sync, production esbuild bundling, service-worker offline checks, and GitHub Pages deployment checks for signout-app.
---
# Release & QA

Use this skill before shipping changes, updating `docs/roadmap.md`, or debugging a `dist/` build / GitHub Pages release.

## Preserved Contracts (Never Break)

- Never change the GitHub Pages path (`/signout-app/`), Google Drive Sheet/folder names (`Sign-out cases`), `src/gate.js` salt (`signout-gate:v1:`), `localStorage` keys (`signout.*`), or Google Sheet columns `A:K` (keeping `listCases` skipping `H` / `case_json` via `values:batchGet`).
- Keep the desktop top bar single-row (`New`, `Open`, `Save`, `Save & new`, account avatar, `⋯`) and `#case-id` in the Case column header.
- Never commit generated artefacts (`node_modules/`, `dist/`, `analysis/`).

## Step-by-Step Verification

1. **Manifest freshness** (if any schema metadata changed):
   ```bash
   node scripts/build-manifest.mjs
   ```
2. **Lint** (must pass with `0` errors):
   ```bash
   npm run lint
   ```
3. **Full unit & golden-fixture test suite**:
   ```bash
   node --test 'tests/*.test.js'
   ```
   *(Note: On Node 22.23+, `npm test` / `node --test tests/` can fail directory resolution on the trailing slash; use `node --test 'tests/*.test.js'` to execute all tests reliably.)*
4. **Check for accidental fixture drift**:
   ```bash
   git diff --name-only -- tests/fixtures
   ```
   Any modified golden fixture must be intentional and explained in the commit/PR message.
5. **Clean production build**:
   ```bash
   rm -rf dist && npm run build
   ```
   Always clear `dist/` before building (prevents stale hashed assets and macOS Spotlight `EPERM` issues).
6. **Browser & built-site QA** (requires Playwright Chromium):
   ```bash
   npm run qa
   npm run qa:dist
   ```
   Or run the full gate (skipping zip archive when working in Git):
   ```bash
   npm run release -- --skip-archive
   ```
   Check that `dist/` bundles cleanly, CNS chunks lazy-load only when a CNS form opens, and service-worker offline caching works (`sw.js` / `sw-files.json`).
7. **Roadmap sync**:
   - The in-app **Roadmap** panel (`src/panels.js`) is built from `docs/roadmap.md` (`roadmap.json` in `dist/`).
   - Follow `docs/roadmap-template.md` when moving shipped items to **Done** (one line per shipped item, newest first) and updating the header template/test count, then rebuild `dist/`.
8. **GitHub Pages CI**:
   - Pushes to `main` trigger `.github/workflows/pages.yml` (`npm ci` -> `npm run build` -> upload `dist/` -> deploy).
   - Use `gh run list --workflow pages.yml` after merge to verify deployment succeeds.
