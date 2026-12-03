---
name: reference-gallery
description: Curate and attach illustrated pathology reference galleries and external ExpertPath/literature links to template schemas with attribution and test verification.
---
# Reference Gallery

Use this skill when adding or updating illustrated morphology/IHC reference panels on a template (never printed in reports).

## Sourcing & Storage Rules

- **Local storage**: Store image files under `assets/reference/<folder>/<filename>.jpg` (or `.png` / `.webp`) so they work offline and load reliably without hotlink breakage.
- **Image sources**: Open-licence sources (Wikimedia Commons `CC BY` / `CC BY-SA` / `CC0`, open-access PMC articles), institutional/user-supplied photomicrographs, or locally saved textbook/reference images provided or approved by the user are all supported; always record source/credit metadata and remove any patient identifiers (PHI) from slide labels or captions before committing.
- **Outbound links**: Optional `links` entries (e.g., ExpertPath topics or PMC papers) can accompany local images or groups when further reading is helpful.
- **Reuse before duplicating**: Check `assets/reference/` first to reuse existing verified images where appropriate (e.g., shared organ/stain galleries).
- **Never printed**: Reference panels are strictly in-form visual aids and must never emit text into generated reports or `Copy for LIS`.

## Schema Structure

Attach a `reference` object to the relevant field in `schemas/<id>.json`:

```json
"reference": {
  "title": "<Gallery title>",
  "intro": "Gross and histological references for ... (never printed).",
  "columns": 2,
  "groups": [
    {
      "heading": "<Entity or pattern heading>",
      "points": [
        "Key diagnostic bullet in British English"
      ],
      "images": [
        {
          "src": "assets/reference/<folder>/<image>.jpg",
          "caption": "<Concise histological/gross caption>",
          "credit": "<Author / source>",
          "license": "CC BY-SA 4.0",
          "url": "https://commons.wikimedia.org/wiki/File:..."
        }
      ],
      "links": [
        {
          "label": "ExpertPath: <Topic name>",
          "url": "https://app.expertpath.com/document/..."
        }
      ]
    }
  ]
}
```

Note: The JSON property key is spelled `"license"` (to match the renderer and existing tests), while visible prose/captions use British English.

## Required Test Coverage

Add a test in `tests/<id>.test.js` asserting that:
- Every `im.src` exists on disk relative to repo root (`fs.existsSync(path.join(repoRoot, im.src))`)
- Every image has non-empty `caption` and `credit` (plus `license` and an `https://` `url` when sourced from the web)
- Any `links` entries have non-empty `label` and `https://` `url`

## Verification

```bash
npm run lint
node --test "tests/<id>.test.js"
rm -rf dist && npm run build
```

Confirm images are copied cleanly into `dist/assets/reference/` (and remain lazy-fetched rather than bloating initial service-worker install cache).
