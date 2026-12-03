# Design System Master File — Sign-out Assistant (`signout-app`)

> **LOGIC:** When designing, reviewing, or modifying UI in `signout-app`, read this file first.
> Page-specific overrides (if added later) live in `design-system/signout-app/pages/<page>.md` and override Master for that view only.
> **DO NOT** overwrite this file with generic `--design-system --force` output without explicit user approval.

---

## 1. Product Identity & Hard Constraints

- **Product:** Sign-out Assistant — clinical histopathology diagnostic reporting workstation (140+ templates, desktop workstation + iPhone companion view, offline-capable PWA).
- **Stack:** Plain HTML (`index.html`), vanilla ES2022 modules (`src/`), and plain CSS (`styles.css`), bundled with `esbuild` (`tools/build.js`).
- **Hard Stack Rules:**
  - **No Tailwind CSS**, **no React/Vue/Svelte/shadcn**, **no GSAP** or external runtime UI frameworks.
  - **Offline-first:** Never require external font CDNs or runtime icon CDNs to render cleanly; all typography and inline SVGs must degrade gracefully offline.
  - **Preserved Layout Invariants:**
    - Desktop `.topbar` stays **single-row** with `New`, `Open`, `Save`, `Save & new`, account avatar, and `⋯` always visible on desktop.
    - Case identity & readiness pill (`#case-id`) stays in the **Case** column header.
    - `CLINICAL & IMAGING NOTES` stays visually isolated in the Case column and never leaks into generated report blocks or `Copy for LIS`.

---

## 2. Design Dials (`ui-ux-pro-max` Calibration)

| Dial | Setting | Rationale |
|------|---------|-----------|
| **Variance** | `2/10` (Minimal / Swiss Clinical) | Predictable, scannable grid; zero decorative asymmetry or marketing chrome. |
| **Motion** | `2/10` (Subtle CSS only) | 120–160ms CSS transitions for hover/shadow/focus; zero parallax or JS choreography; strict `@media (prefers-reduced-motion: reduce)` kill-switch. |
| **Density** | `8/10` (Dense Clinical Workstation) | High information density on desktop (comfortable/compact toggle via `localStorage` `signout.density`); forgiving ≥44px touch targets on iPhone (`≤700px`). |

---

## 3. Clinical Instrument Palette (`oklch`)

Do **not** replace this palette with generic "Healthcare" soft blues or neumorphism. `signout-app` uses a pathology-grounded **clinical instrument palette**: cool paper, slate ink, **haematoxylin** primary accent (`hue 262`), and **eosin** alert (`hue 10`).

### Light Theme (`:root`, `[data-theme='light']`)

| Token | Value | Role |
|-------|-------|------|
| `--color-bg` | `oklch(0.975 0.004 240)` | Page canvas (cool paper) |
| `--color-surface` | `oklch(0.995 0.002 240)` | Cards, topbar, report pane |
| `--color-surface-2` | `oklch(0.955 0.006 240)` | Segmented controls, recessed inputs/tracks |
| `--color-border` | `oklch(0.2 0.02 250 / 0.12)` | Subtle structural dividers |
| `--color-border-strong` | `oklch(0.2 0.02 250 / 0.28)` | Interactive control borders & active states |
| `--color-text` | `oklch(0.22 0.02 250)` | Primary body ink (slate) |
| `--color-text-muted` | `oklch(0.5 0.02 250)` | Secondary labels & metadata |
| `--color-text-faint` | `oklch(0.68 0.015 250)` | Purely decorative/placeholder hints only (do not use for required/informative labels) |
| `--color-text-inverse` | `oklch(0.985 0.002 240)` | Text on primary/alert fills |
| `--color-primary` | `oklch(0.42 0.09 262)` | Haematoxylin accent, focus rings, active controls |
| `--color-primary-hover` | `oklch(0.36 0.09 262)` | Primary hover fill |
| `--color-primary-highlight` | `oklch(0.42 0.09 262 / 0.1)` | Selected chip/row wash |
| `--color-primary-ring` | `oklch(0.42 0.09 262 / 0.35)` | Focus halo |
| `--color-alert` | `oklch(0.55 0.16 10)` | Eosin error / critical clinical check |
| `--color-ok` / `--color-success` | `oklch(0.52 0.11 155)` | Confident / ready / pass state |
| `--color-warn` / `--color-warning` | `oklch(0.55 0.12 70)` | Caution / review-needed state |

### Dark Theme (`[data-theme='dark']`)

| Token | Value | Role |
|-------|-------|------|
| `--color-bg` | `oklch(0.17 0.012 250)` | Dark canvas |
| `--color-surface` | `oklch(0.21 0.012 250)` | Elevated card / topbar / report pane |
| `--color-surface-2` | `oklch(0.25 0.012 250)` | Segmented tracks & secondary wells |
| `--color-border` | `oklch(0.95 0.01 250 / 0.1)` | Dividers |
| `--color-border-strong` | `oklch(0.95 0.01 250 / 0.24)` | Control outlines |
| `--color-text` | `oklch(0.93 0.008 250)` | Primary text |
| `--color-text-muted` | `oklch(0.7 0.012 250)` | Secondary text |
| `--color-text-faint` | `oklch(0.52 0.012 250)` | Decorative hints only |
| `--color-primary` | `oklch(0.76 0.08 262)` | Light haematoxylin accent |
| `--color-alert` | `oklch(0.74 0.13 10)` | Dark-mode eosin alert |
| `--color-ok` | `oklch(0.76 0.11 155)` | Dark-mode ok state |
| `--color-warn` | `oklch(0.78 0.11 75)` | Dark-mode warning state |

### Token Hygiene Rules
- Always reference semantic CSS variables from `:root` / `[data-theme='dark']` — avoid ad-hoc hex colors or undefined token fallbacks.
- Known cleanup backlog in `styles.css`: define `--shadow-lg` and `--color-primary-soft` formally in `:root` / `[data-theme='dark']`, replace hardcoded `#f4f1f6` image/lightbox backdrops with theme-aware tokens, and bump `.ref-lightbox-close` from `40px` to `44px` for iPhone touch parity.

---

## 4. Typography & Spacing

- **UI Sans:** `--font-body: 'Switzer', 'Inter', system-ui, sans-serif`
- **Report Monospace:** `--font-mono: 'JetBrains Mono', 'SFMono-Regular', Menlo, monospace`
  - Report blocks use `line-height: 1.6` and `font-variant-numeric: tabular-nums` so measurements, node ratios (`1/14`), and aligned biomarker colons scan cleanly.
- **Fluid Scale:** `--text-xs` through `--text-xl` via `clamp(...)`; compact mobile inputs/selects/textareas **must stay ≥16px** to prevent iOS Safari focus zoom.
- **4px / 8px Spacing Rhythm:** `--space-1` (`0.25rem`) through `--space-12` (`3rem`); radii `--radius-sm` (`4px`), `--radius-md` (`8px`), `--radius-lg` (`12px`).

---

## 5. Responsive Layout & Breakpoints

- **`≥2000px` (Ultrawide):** 3-column `.workspace` (`0.8fr / 1.35fr / 1fr`, max width `min(2400px, 100%)` / `2400px`).
- **`≥1500px` (Packed Resections):** Opted-in schemas with `layout.pack: true` use `.field-grid` (`repeat(auto-fit, minmax(320px, 1fr))`) and `.section-rail` pills; `spanFull` in `src/formlayout.js` controls full-width fields.
- **`≥1400px` (Desktop 3-Column):** `case | histo | report` (`0.85fr / 1.2fr / 0.95fr`), equal-height `.col-head` (`42px`), sticky report offset via dynamic `--topbar-h`.
- **`<1400px` (Narrow Desktop):** 2-column (`case` above `histo` on left, sticky `report` on right).
- **`<960px` (Tablet / Split View):** Single stacked column.
- **`≤700px` (iPhone Compact — `docs/specs/iphone-layout.md`):**
  - Header collapses system/kind rows into full-width **Templates** palette trigger.
  - Sticky two-tab switch (`body[data-mview="case"|"report"]`, 44px height).
  - Fixed bottom safe-area bar (`env(safe-area-inset-bottom)`): `Copy diagnosis`, `Copy full report`, `Save` — click forwarding to copy handlers **must remain synchronous** to preserve iOS clipboard user gestures.
  - All visible touch targets **≥44px**; zero horizontal scroll.

---

## 6. Interaction, Keyboard & Accessibility Rules

- **Keyboard Navigation:** Preserve `:focus-visible` (`2px solid var(--color-primary)`, `outline-offset: 2px`), `Alt+Down` / `Alt+Up` (next/prev unfilled visible field), `Alt+Left` / `Alt+Right` (switch parts), and Escape-to-close on dialogs/palettes/lightboxes.
- **Error & Clinical Checks Summary:** Sticky **Checks** `<details>` at the top of the report column acts as a linked summary (`li.issue.jump` focuses the target field on click). Never rely on color alone — pair icons/text badges with semantic colors.
- **No Obscured Focus:** Account for `--topbar-h` and mobile fixed bottom bar (`scroll-margin-top` / bottom workspace padding) so focused fields are never hidden behind sticky bars.
- **Icons:** Use crisp inline SVGs (consistent stroke weight) with `aria-hidden="true"` when decorative beside visible text, and explicit `aria-label` on icon-only buttons. Never use raw emojis as UI icons.

---

## 7. How to Use `ui-ux-pro-max` in This Repo

Use `.agents/skills/ui-ux-pro-max/scripts/search.py` for **targeted UX, accessibility, interaction, and contrast queries** — never to regenerate a generic marketing palette or Tailwind/React stack:

```bash
# Focused UX / accessibility queries (preferred)
python3 .agents/skills/ui-ux-pro-max/scripts/search.py "keyboard focus modal" --domain ux
python3 .agents/skills/ui-ux-pro-max/scripts/search.py "inline validation error summary" --domain ux
python3 .agents/skills/ui-ux-pro-max/scripts/search.py "decorative icon aria hidden" --domain icons
python3 .agents/skills/ui-ux-pro-max/scripts/search.py "touch target safe area" --domain web
```

---

## 8. Pre-Delivery UI Checklist

Before shipping any UI/CSS change to `signout-app`:
- [ ] Light **and** dark themes checked independently (normal text contrast ≥4.5:1; borders and focus states visible in both).
- [ ] Semantic CSS tokens used (`styles.css`); no stray hardcoded colors that break dark mode.
- [ ] Desktop topbar remains single-row with all required buttons visible; `#case-id` remains in Case header.
- [ ] Keyboard traversal (`Tab`, `Shift+Tab`, `Escape`, `Alt+Arrows`) works without focus traps or obscured focus behind sticky bars.
- [ ] `@media (prefers-reduced-motion: reduce)` respected.
- [ ] iPhone compact viewports (`390x844`, `430x932`) have ≥44px touch targets, ≥16px inputs, safe-area clearance, and zero horizontal overflow.
- [ ] Verified with `npm run lint`, `node --test 'tests/*.test.js'`, `rm -rf dist && npm run build`, and browser QA (`npm run qa` / `npm run qa:dist`).
