# Sign-out Assistant — UI/UX Audit & Design Specification (`DESIGN.md`)

> **Scope:** High-density clinical histopathology workstation using **plain CSS custom properties only** (`styles.css`, zero Tailwind/React/GSAP) while preserving every `GEMINI.md` layout invariant (single-row desktop `.topbar` with `New`, `Open`, `Save`, `Save & new`, avatar, and `⋯` always visible; `#case-id` in the Case column header; 3-column desktop + `≤700px` iPhone compact layout).
>
> **Audit Basis:** Static inspection of `index.html` and `styles.css`, live 1440×900 desktop screenshots in light mode (Gastric biopsy, Breast carcinoma resection) and dark mode (Breast carcinoma resection, Settings, Find a template), `ui-ux-pro-max` UX/accessibility guidelines, and exact OKLCH → sRGB WCAG 2.1 contrast calculations.

---

## Live Audit Findings Summary

| Area | Observed Issue (1440×900 Light & Dark) | Impact |
|---|---|---|
| **Contrast (WCAG AA)** | `--color-text-faint` measures **2.53–2.84:1** (light) and **2.91–3.47:1** (dark) yet is used on readable labels (`.field.is-empty > label`, `.field-help`, `.checks-head .muted`, `.statusbar`, `.ci-acc.none`). Light `--color-warn` fails on `surface-2` (**4.37:1**) and warning pills (**4.29:1**). All 4 dark-mode semantic tinted pills fail AA (**3.90–4.41:1**). | Reduced legibility on prolonged sign-out sessions; fails WCAG 2.1 AA (4.5:1). |
| **Token Hygiene** | `--shadow-lg` (`styles.css:139,196`) and `--color-primary-soft` (`:452`) are referenced but undefined in `:root`; 18 hardcoded hexes remain (including bright `#f4f1f6` lightbox/image backgrounds in dark mode). Native light-grey scrollbars appear inside dark `<textarea>` and dialog containers. | Visual seams in dark mode and fragile fallback colors. |
| **Non-Color Indicators** | `.checks li.error` / `.warn` / `.info` distinguish severity by text/bullet color alone. Active dark-mode Part tab (`#f3f5f8`) creates harsh glare. | Fails WCAG 1.4.1 (Use of Color) for colour-vision deficiency. |
| **Header & Action Wrapping** | At 1440px, **Resection** mode (13 system tabs) wraps the right action cluster onto a second row (`99px` vs `57px` in Biopsy). Report header wraps its 3 copy buttons onto 2 rows. Opening `⌘K` while a system dropdown is open leaves the dropdown floating behind the modal backdrop. | Violates single-row desktop header goal in Resection mode; wastes vertical space. |
| **Form & Dialog Ergonomics** | Long unbreakable labels (e.g., `Immunohistochemistry`) touch the adjacent input border (`150px` track without `overflow-wrap`). Multi-line `.chip` buttons center-align wrapped text beside floating left shortcut digits. Borderless actions (`Capture from LIS`, `Presets`) blend into helper prose. `Settings` line 298 uses `<p class="hint">` instead of `<p class="field-note">`, rendering louder than labels. `.ref-lightbox-close` is `40×40px` (<44px floor). | Visual noise, scanning friction on dense cancer synoptics, and minor touch-target gap. |

---

## 1. Refined Light & Dark `:root` Token System (WCAG AA Verified)

Preserves the pathology **clinical instrument palette**: cool paper, slate ink, **haematoxylin** primary (`hue 262`), and **eosin** alert (`hue 14`). All values are verified **in-gamut sRGB** with **normal text ≥ 4.8:1**, **semantic tinted pills ≥ 4.9:1** (both `surface` and `surface-2`, sRGB-composited), and **interactive borders ≥ 3.0:1** (WCAG 1.4.11).

```css
/* Sign-out — clinical instrument palette (WCAG 2.1 AA verified) */
:root,
[data-theme='light'] {
  /* Typography */
  --font-body: 'Switzer', 'Inter', system-ui, -apple-system, sans-serif;
  --font-mono: 'JetBrains Mono', 'SFMono-Regular', Menlo, monospace;

  --text-xs: clamp(0.75rem, 0.72rem + 0.15vw, 0.8125rem);     /* 12–13px */
  --text-sm: clamp(0.84375rem, 0.81rem + 0.18vw, 0.90625rem); /* 13.5–14.5px */
  --text-base: clamp(0.9375rem, 0.91rem + 0.15vw, 1rem);      /* 15–16px */
  --text-lg: clamp(1.0625rem, 1rem + 0.35vw, 1.25rem);        /* 17–20px */
  --text-xl: clamp(1.25rem, 1.15rem + 0.5vw, 1.5rem);         /* 20–24px */

  /* Spacing (4px / 8px workstation rhythm) & radii */
  --space-1: 0.25rem; --space-2: 0.5rem; --space-3: 0.75rem; --space-4: 1rem;
  --space-5: 1.25rem; --space-6: 1.5rem; --space-8: 2rem; --space-10: 2.5rem; --space-12: 3rem;
  --radius-sm: 4px; --radius-md: 8px; --radius-lg: 12px;

  /* Surfaces */
  --color-bg: oklch(0.975 0.004 240);
  --color-surface: oklch(0.995 0.002 240);
  --color-surface-2: oklch(0.955 0.006 240);
  --color-media-bg: oklch(0.95 0.006 250);

  /* Borders (structural vs interactive >=3.0:1 on surface) */
  --color-border: oklch(0.20 0.02 250 / 0.14);
  --color-border-strong: oklch(0.20 0.02 250 / 0.46);

  /* Text hierarchy (all >=4.8:1 across bg/surface/surface-2) */
  --color-text: oklch(0.22 0.02 250);
  --color-text-muted: oklch(0.45 0.02 250);
  --color-text-faint: oklch(0.52 0.015 250);
  --color-text-inverse: oklch(0.985 0.002 240);

  /* Haematoxylin primary & focus */
  --color-primary: oklch(0.42 0.09 262);
  --color-primary-hover: oklch(0.36 0.09 262);
  --color-primary-highlight: oklch(0.42 0.09 262 / 0.10);
  --color-primary-soft: var(--color-primary-highlight);
  --color-primary-ring: oklch(0.42 0.09 262 / 0.35);

  /* Semantic status (foreground + pill tint pairs, all >=4.9:1) */
  --color-alert: oklch(0.50 0.16 14);
  --color-alert-highlight: oklch(0.50 0.16 14 / 0.10);
  --color-ok: oklch(0.46 0.11 155);
  --color-ok-highlight: oklch(0.46 0.11 155 / 0.12);
  --color-warn: oklch(0.48 0.105 68);
  --color-warn-highlight: oklch(0.68 0.12 72 / 0.18);

  /* Aliases preserved for existing selectors */
  --color-accent: var(--color-primary);
  --color-warning: var(--color-warn);
  --color-success: var(--color-ok);

  /* Elevation & scrim */
  --shadow-sm: 0 1px 2px oklch(0.20 0.02 250 / 0.06), 0 1px 1px oklch(0.20 0.02 250 / 0.04);
  --shadow-md: 0 4px 12px oklch(0.20 0.02 250 / 0.10), 0 1px 3px oklch(0.20 0.02 250 / 0.06);
  --shadow-lg: 0 10px 28px oklch(0.20 0.02 250 / 0.16), 0 2px 6px oklch(0.20 0.02 250 / 0.08);
  --scrim: oklch(0.18 0.02 250 / 0.45);
  color-scheme: light;
}

[data-theme='dark'] {
  /* Surfaces */
  --color-bg: oklch(0.165 0.012 250);
  --color-surface: oklch(0.205 0.012 250);
  --color-surface-2: oklch(0.245 0.012 250);
  --color-media-bg: oklch(0.14 0.01 250);

  /* Borders (structural vs interactive >=3.0:1 on surface) */
  --color-border: oklch(0.95 0.01 250 / 0.12);
  --color-border-strong: oklch(0.95 0.01 250 / 0.36);

  /* Text hierarchy (all >=5.0:1 across bg/surface/surface-2) */
  --color-text: oklch(0.93 0.008 250);
  --color-text-muted: oklch(0.74 0.012 250);
  --color-text-faint: oklch(0.65 0.012 250);
  --color-text-inverse: oklch(0.165 0.012 250);

  /* Haematoxylin primary & focus */
  --color-primary: oklch(0.77 0.085 262);
  --color-primary-hover: oklch(0.83 0.07 262);
  --color-primary-highlight: oklch(0.52 0.09 262 / 0.22);
  --color-primary-soft: var(--color-primary-highlight);
  --color-primary-ring: oklch(0.77 0.085 262 / 0.42);

  /* Semantic status (mid-L tint preserves >=5.8:1 pill legibility) */
  --color-alert: oklch(0.75 0.13 14);
  --color-alert-highlight: oklch(0.52 0.14 14 / 0.22);
  --color-ok: oklch(0.77 0.11 155);
  --color-ok-highlight: oklch(0.52 0.10 155 / 0.22);
  --color-warn: oklch(0.80 0.11 75);
  --color-warn-highlight: oklch(0.54 0.11 75 / 0.22);

  /* Elevation & scrim */
  --shadow-sm: none;
  --shadow-md: 0 4px 14px oklch(0 0 0 / 0.35);
  --shadow-lg: 0 12px 32px oklch(0 0 0 / 0.55);
  --scrim: oklch(0.08 0.01 250 / 0.65);
  color-scheme: dark;
}
```

### Verified Contrast Matrix (Before → After)

| Pair | Light (Before → After) | Dark (Before → After) | WCAG Target |
|---|---:|---:|---|
| `--color-text` on `surface` | `17.05` → **17.05** | `14.42` → **14.58** | ≥ 4.5:1 (AAA) |
| `--color-text-muted` on `surface-2` | `5.26` → **6.52** | `5.99` → **7.04** | ≥ 4.5:1 |
| `--color-text-faint` on `surface` / `surface-2` | `2.84 / 2.53` (FAIL) → **5.42 / 4.83** | `3.22 / 2.91` (FAIL) → **5.54 / 5.02** | ≥ 4.5:1 |
| `--color-primary` on tinted pill (`surface-2`) | `7.53` → **6.43** | `4.41` (FAIL) → **6.34** | ≥ 4.5:1 |
| `--color-alert` on tinted pill (`surface-2`) | `4.71` → **4.94** | `4.14` (FAIL) → **5.83** | ≥ 4.5:1 |
| `--color-ok` on tinted pill (`surface-2`) | `4.57` → **4.98** | `4.17` (FAIL) → **6.61** | ≥ 4.5:1 |
| `--color-warn` on tinted pill (`surface-2`) | `4.29` (FAIL) → **5.04** | `3.90` (FAIL) → **6.94** | ≥ 4.5:1 |
| `--color-border-strong` on `surface` | `1.86` → **3.04** | `2.04` → **3.05** | ≥ 3.0:1 (1.4.11) |

---

## 2. Typography, Spacing & Non-Color-Only Badge / Chip Rules

### Typography
- **UI Sans (`--font-body`)**: Tightened fluid clamp ceiling (`15–16px` body, `13.5–14.5px` controls, `12–13px` dense metadata) to maximize vertical density on 1440px monitors without hurting legibility.
- **Clinical Monospace (`--font-mono`)**: Mandatory `font-variant-numeric: tabular-nums` on report `<pre>`, `#case-id` accession/readiness numbers, DISH/prostate calculators, and `Readiness` bucket scores.
- **Label Wrapping Guard**: `.field > label, .field > .field-label` must set `min-width: 0; overflow-wrap: break-word; hyphens: auto;` so long pathology terms (`Immunohistochemistry`, `Lymphovascular`) wrap cleanly inside the left label column without colliding with inputs.
- **Settings Notes**: Helper copy under inputs must consistently use `.field-note` (never `.hint`, which lacks styling outside `.statusbar`).
- **iOS Zoom Floor**: Keep `font-size: 16px` on all form controls inside `@media (max-width: 700px)`.

### Spacing & Workstation Rhythm
- **4px / 8px Grid**: Maintain `--space-1` (4px) through `--space-8` (32px). `Comfortable` is default (`40px` controls); `Compact` (`data-density="compact"`) reduces control height to `32–34px` without shrinking typography.
- **Desktop Header Invariant (`≥1280px`)**: Single-row `.topbar` (`56–58px`), keeping `New`, `Open`, `Save`, `Save & new`, account avatar, and `⋯` always visible on one row in **both** Biopsy and Resection modes; `#case-id` remains in `.col-head.case-head`.
- **Touch & Focus Clearance**: Every interactive control at `≤700px` — including `.ref-lightbox-close` — must be `≥44×44px`. Apply `scroll-margin-top: calc(var(--topbar-h, 64px) + var(--space-4))` to `.field` and focusable targets so `Alt+Up/Down` and Checks jump links never hide focus under sticky chrome.
- **Motion**: Limit transitions to `100–160ms ease` for color/border/shadow only (never layout-shifting transforms), honoring `@media (prefers-reduced-motion: reduce)`.

### Non-Color-Only Badges, Chips & Clinical Status Rules
Per `ui-ux-pro-max` (`Color Only`, `Compact Label Overflow`, `Focusable Error Summary`):
1. **Severity Prefixes in `CHECKS` (`.checks li`)**: Never rely on red/amber/grey text alone. Render a compact inline badge/prefix before each check item:
   - `.error` → `FIX` (eosin tint + 1px eosin border)
   - `.warn` → `REVIEW` (amber tint + 1px amber border)
   - `.info` → `REF` (neutral surface-2 + 1px border)
2. **Pills (`#case-id`, `.ci-status`, `.readiness-pill`, `.audit-badge`, `.ihc-badge`, `.fb-badge`)**:
   - Always pair semantic tint + explicit text label (e.g., `Draft`, `Ready`, `Signed`, `49 · Blocked`, `In-house`, `Send-out`) + subtle `1px solid color-mix(in oklch, currentColor 24%, transparent)` hairline so pills remain crisp in dark mode and high-contrast displays.
   - Enforce `white-space: nowrap` on short status pills and `min-width: 0; overflow: hidden; text-overflow: ellipsis` only on unpredictable accession strings.
3. **Option Chips (`.chip`)**:
   - Use `text-align: left; align-items: flex-start; padding-block: var(--space-2);` so multi-line pathology options align cleanly on the left with their shortcut numeral (`.key`) pinned cleanly to the first line.
   - Selected state always combines **3 cues**: `border-color: var(--color-primary)`, tinted `--color-primary-highlight` fill, and `font-weight: 600` (plus `✓` prefix on `.chips.multi`).
4. **Active Part Tab (`.tab[aria-selected='true']`)**:
   - Keep strong contrast without dark-mode white glare: use `--color-primary` fill with `--color-text-inverse` (or dark-tinted haematoxylin surface + `2px` `--color-primary` border), and pair `.tab-dot` with a non-color `title`/screen-reader count so part warnings aren't color-only.
5. **Save State (`.save-btn`)**:
   - Keep explicit text state (`Save` / `Unsaved` or `• Save` / `Saved`) alongside `.save-dot` so dirty/saved state never depends on dot color alone.

---

## 3. Prioritized Plan: 5 Concrete, Low-Risk UI Improvements

Each pass is isolated, independently verifiable (`npm run lint`, `node --test 'tests/*.test.js'`, `rm -rf dist && npm run build`, `npm run qa`), and touches zero clinical generator logic.

### Pass 1 — WCAG AA Token System, Missing Variables & Dark-Mode Polish *(Lowest risk · `styles.css` only)*
- Replace `:root` and `[data-theme='dark']` palettes with the verified WCAG AA tokens in Section 1.
- Define `--color-ok-highlight`, `--color-primary-soft`, `--color-media-bg`, `--shadow-md`, `--shadow-lg`, and `--scrim`; replace all 18 hardcoded hex fallbacks (including `#f4f1f6` lightbox/image backgrounds and `#b45309`/`#b7791f` warnings) with semantic tokens.
- Add `scrollbar-color: var(--color-border-strong) transparent;` on `textarea`, `.dialog-body`, and `.palette-list` so dark-mode scrollbars match dark surfaces.
- Soften dark-mode `.tab[aria-selected='true']` from stark `#f3f5f8` white to a cohesive haematoxylin active state.

### Pass 2 — Non-Color-Only `CHECKS`, Badges & Settings Copy Fix *(`styles.css` + `index.html` line 298 + small `src/app.js`)*
- Add CSS `::before` (or semantic `<span class="check-tag">`) prefixes (`FIX`, `REVIEW`, `REF`) to `.checks li.error|warn|info` and hairline borders to status/readiness pills so severity is clear under colour-vision deficiency.
- Fix `index.html:298` (`<p class="hint">` → `<p class="field-note">`) so the `Reports folder id` help text stops rendering louder than field labels.
- Update `#theme-toggle` menu text dynamically (`Dark mode` ↔ `Light mode`) so the menu reflects the current theme.

### Pass 3 — Single-Row Resection Top Bar & Report Header at 1440px *(`styles.css` + 3-line `src/app.js`)*
- Tighten `.templates.systems > button, .sys > button` horizontal padding (`0 5.5px` / `font-size: 12.5px` below `1520px`) and `.topbar-row` column gap so **Resection** mode (13 tabs) stays strictly single-row at `1440px` without hiding any required action (`New`, `Open`, `Save`, `Save & new`, avatar, `⋯`).
- Tighten `.report-actions .btn` padding (`padding: var(--space-1) var(--space-3); min-height: 34px; font-size: 13px`) so `Copy diagnosis`, `Copy full report`, and `Copy for LIS` sit cleanly on one row beside `Report` at `1440px`.
- Close any open `.sys.open` dropdown when `#btn-palette` (`⌘K`) opens so menus never float behind the palette backdrop.

### Pass 4 — Dense Synoptic Form Readability, Chip Alignment & Secondary Action Affordance *(`styles.css` only)*
- Add `min-width: 0; overflow-wrap: break-word; hyphens: auto;` to `.field > label, .field > .field-label` to eliminate the `Immunohistochemistry` label/input border collision.
- Left-align multi-line `.chip` labels (`text-align: left; align-items: flex-start; padding: 7px var(--space-3)`) with pinned first-line `.key` badges (`line-height: 1.4; margin-top: 1px`).
- Give secondary utility controls (`#btn-lis-capture`, `.field.presets .btn`, `.block-head .btn`) a subtle hairline border (`1px solid var(--color-border)`) and surface fill so they read immediately as buttons rather than helper text.
- Increase `#meta-specimen` default height slightly (`rows="4"` or `min-height: 82px`) so its placeholder fits without triggering an empty-state vertical scrollbar.

### Pass 5 — Touch Target Parity, Focus Clearance & Long-Dialog Ergonomics *(`styles.css` only)*
- Increase `.ref-lightbox-close` from `40×40px` to `44×44px` to meet the iPhone touch-target floor everywhere.
- Make `.dialog-head` and `.dialog-actions` sticky inside scrolling dialogs (`#dlg-settings`, `#dlg-frozen-batch`) with crisp border separation so `Close` and `Save settings` remain visible without mid-row clipping.
- Add `scroll-margin-top: calc(var(--topbar-h, 64px) + var(--space-4))` to `.field` and `.field-group` so keyboard navigation (`Alt+Up/Down`) and `CHECKS` jump links never tuck focused inputs under the sticky top bar.
