import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  FESTIVE_STORAGE_KEY,
  FESTIVE_MODES,
  FESTIVE_THEMES,
  FESTIVE_THEME_MAP,
  LUNAR_FESTIVALS,
  zodiacForYear,
  resolveAutoTheme,
  getFestiveTheme,
  moonPhase,
  occasionLabel,
  nextCharmFortune,
  normaliseFestivePrefs,
  loadFestivePrefs,
  saveFestivePrefs,
  formatFestiveToast
} from '../src/festive-data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
}

test('festive-data: exports 12 distinct seasonal themes with British English and valid metadata', () => {
  assert.equal(FESTIVE_STORAGE_KEY, 'signout.festive');
  assert.deepEqual([...FESTIVE_MODES], ['off', 'subtle', 'full']);
  assert.equal(FESTIVE_THEMES.length, 12);

  const ids = new Set();
  const emojiRe = /\p{Extended_Pictographic}/u;
  const americanRe = /\b(color|center|polarized|tumor|favor)\b/i;

  for (const t of FESTIVE_THEMES) {
    assert.ok(!ids.has(t.id), `duplicate theme id: ${t.id}`);
    ids.add(t.id);
    assert.equal(FESTIVE_THEME_MAP[t.id], t);
    assert.ok(t.name && t.shortName && t.windowLabel && t.tagline && t.previewGrad);
    assert.equal(t.swatches.length, 4);
    for (const hex of t.swatches) {
      assert.match(hex, /^#[0-9a-f]{6}$/i, `invalid swatch ${hex} on ${t.id}`);
    }
    assert.ok(!emojiRe.test(t.name + t.shortName + t.tagline), `emoji found in ${t.id}`);
    assert.ok(!americanRe.test(t.tagline), `American spelling in ${t.id} tagline: ${t.tagline}`);
    assert.ok(t.charm?.label && Array.isArray(t.charm?.fortunes) && t.charm.fortunes.length >= 3, `missing charm fortunes for ${t.id}`);
    for (const f of t.charm.fortunes) {
      assert.ok(!emojiRe.test(f), `emoji found in ${t.id}.charm: ${f}`);
      assert.ok(!americanRe.test(f), `American spelling in ${t.id}.charm: ${f}`);
    }
    assert.equal(nextCharmFortune(t.id, 0), t.charm.fortunes[0]);
    for (const kind of ['copyLis', 'save', 'saveNew', 'signed']) {
      assert.ok(Array.isArray(t.toasts[kind]) && t.toasts[kind].length > 0, `missing ${kind} toasts for ${t.id}`);
      for (const line of t.toasts[kind]) {
        assert.ok(!emojiRe.test(line), `emoji found in ${t.id}.${kind}: ${line}`);
        assert.ok(!americanRe.test(line), `American spelling in ${t.id}.${kind}: ${line}`);
      }
    }
  }
});

test('festive-data: resolves Hong Kong Lunar Festival windows accurately across 2025-2035', () => {
  for (let year = 2025; year <= 2035; year++) {
    const f = LUNAR_FESTIVALS[year];
    assert.ok(f, `missing lunar table for ${year}`);

    // CNY window: -5d through +14d (Lantern Festival)
    const [cy, cm, cd] = f.cny.split('-').map(Number);
    assert.equal(resolveAutoTheme(new Date(cy, cm - 1, cd)), 'cny', `${year} CNY day 1`);
    assert.equal(resolveAutoTheme(new Date(cy, cm - 1, cd - 5)), 'cny', `${year} CNY -5d`);
    assert.equal(resolveAutoTheme(new Date(cy, cm - 1, cd + 14)), 'cny', `${year} Lantern Festival`);
    assert.equal(resolveAutoTheme(new Date(cy, cm - 1, cd - 6)), 'new_year', `${year} CNY -6d stays New Year`);
    assert.equal(resolveAutoTheme(new Date(cy, cm - 1, cd + 15)), 'spring_blossom', `${year} day after Lantern Festival flows to Spring Blossom`);

    // Dragon Boat window: -7d through +7d
    const [dy, dm, dd] = f.dragonBoat.split('-').map(Number);
    assert.equal(resolveAutoTheme(new Date(dy, dm - 1, dd)), 'dragon_boat', `${year} Dragon Boat`);
    assert.equal(resolveAutoTheme(new Date(dy, dm - 1, dd - 7)), 'dragon_boat', `${year} Dragon Boat -7d`);
    assert.equal(resolveAutoTheme(new Date(dy, dm - 1, dd + 7)), 'dragon_boat', `${year} Dragon Boat +7d`);

    // Mid-Autumn window: -10d through +4d (including October Mid-Autumn years like 2025 & 2028)
    const [my, mm, md] = f.midAutumn.split('-').map(Number);
    assert.equal(resolveAutoTheme(new Date(my, mm - 1, md)), 'mid_autumn', `${year} Mid-Autumn`);
    assert.equal(resolveAutoTheme(new Date(my, mm - 1, md - 10)), 'mid_autumn', `${year} Mid-Autumn -10d`);
    assert.equal(resolveAutoTheme(new Date(my, mm - 1, md + 4)), 'mid_autumn', `${year} Mid-Autumn +4d`);
  }

  // Specific 2025 October Mid-Autumn transition into Halloween
  assert.equal(resolveAutoTheme(new Date(2025, 9, 10)), 'mid_autumn');
  assert.equal(resolveAutoTheme(new Date(2025, 9, 11)), 'halloween');

  // All 12 themes appear naturally over the course of 2026
  const seen2026 = new Set();
  for (let m = 0; m < 12; m++) {
    for (let d = 1; d <= 28; d++) {
      seen2026.add(resolveAutoTheme(new Date(2026, m, d)));
    }
  }
  assert.equal(seen2026.size, 12, `expected all 12 themes in 2026, got ${[...seen2026].join(', ')}`);
});

test('festive-data: zodiac animal, moon phase and occasion labels work cleanly', () => {
  assert.equal(zodiacForYear(2025), 'Snake');
  assert.equal(zodiacForYear(2026), 'Horse');
  assert.equal(zodiacForYear(2027), 'Goat');
  assert.equal(zodiacForYear(2028), 'Monkey');
  assert.equal(zodiacForYear(2032), 'Rat');

  // Mid-Autumn 2026 (2026-09-25) is near Full Moon
  const mp = moonPhase(new Date(Date.UTC(2026, 8, 25, 14, 0)));
  assert.ok(mp.phase >= 0 && mp.phase <= 1);
  assert.ok(mp.illumination > 0.94, `expected near-full moon on Mid-Autumn 2026, got ${mp.illumination}`);
  assert.equal(mp.label, 'Full moon');

  assert.match(occasionLabel('cny', new Date(2026, 1, 17)), /Year of the Horse/);
  assert.match(occasionLabel('mid_autumn', new Date(Date.UTC(2026, 8, 25, 14, 0))), /Full moon.*Mid-Autumn/);
  assert.match(occasionLabel('christmas', new Date(2026, 11, 20)), /Dec · Christmas Wonderland/);
  assert.equal(getFestiveTheme('auto', new Date(2026, 11, 20)).id, 'christmas');
});

test('festive-data: preference persistence defaults to off and recovers cleanly from malformed storage', () => {
  const storage = makeMemoryStorage();
  assert.deepEqual(loadFestivePrefs(storage), { mode: 'off', theme: 'auto', toasts: true });

  saveFestivePrefs({ mode: 'full', theme: 'cny', toasts: false }, storage);
  assert.deepEqual(loadFestivePrefs(storage), { mode: 'full', theme: 'cny', toasts: false });

  // Malformed JSON and invalid values fall back cleanly
  storage.setItem(FESTIVE_STORAGE_KEY, '{not-json');
  assert.deepEqual(loadFestivePrefs(storage), { mode: 'off', theme: 'auto', toasts: true });

  assert.deepEqual(normaliseFestivePrefs({ mode: 'disco', theme: 'unknown', toasts: 'yes' }), {
    mode: 'off',
    theme: 'auto',
    toasts: true
  });
});

test('festive-data: formatFestiveToast leaves clinical messages untouched when off or disabled', () => {
  const base = 'Saved S2604242 to Drive. New case started';
  assert.equal(formatFestiveToast('saveNew', base, { mode: 'off', theme: 'christmas', toasts: true }), base);
  assert.equal(formatFestiveToast('saveNew', base, { mode: 'full', theme: 'christmas', toasts: false }), base);

  const enriched = formatFestiveToast('copyLis', '3 blocks on the clipboard: Diagnosis', { mode: 'full', theme: 'christmas', toasts: true }, { seed: 0 });
  assert.ok(enriched.startsWith('3 blocks on the clipboard: Diagnosis · '), `unexpected enriched toast: ${enriched}`);
  assert.ok(enriched.includes('Polarised snowflakes'));
});

test('festive UI contracts: all 12 Light + Dark OKLCH themes exist in styles.css and controls exist in index.html', () => {
  const css = readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
  const html = readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  for (const t of FESTIVE_THEMES) {
    assert.ok(css.includes(`[data-festive='${t.id}']`), `missing Light CSS block for ${t.id}`);
    assert.ok(css.includes(`[data-theme='dark'][data-festive='${t.id}']`), `missing Dark CSS block for ${t.id}`);
    assert.ok(html.includes(`value="${t.id}"`), `missing Settings theme option for ${t.id}`);
  }
  assert.ok(css.includes('@media print'), 'missing @media print exclusion for Festive chrome');
  assert.ok(css.includes('#festive-watermark'), 'missing watermark print/style rules');
  for (const id of ['btn-festive', 'btn-festive-menu', 'festive-garland', 'festive-popover', 'cfg-festiveMode', 'cfg-festiveTheme', 'cfg-festiveToasts']) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id} in index.html`);
  }

  // Winter Toboggan (Jan) & Autumn Woods (Nov) Watterson-inspired storybook contracts
  const winter = FESTIVE_THEME_MAP.new_year;
  assert.equal(winter.name, 'Winter Toboggan');
  assert.equal(winter.shortName, 'Winter Toboggan');
  assert.equal(winter.particleStyle, 'watercolour_snow');
  assert.equal(winter.burstStyle, 'toboggan');
  assert.equal(winter.charm.label, 'Go sledding');
  assert.ok(html.includes('Jan — Winter Toboggan'), 'missing Winter Toboggan label in Settings');

  const autumn = FESTIVE_THEME_MAP.autumn_maple;
  assert.equal(autumn.name, 'Autumn Woods');
  assert.equal(autumn.shortName, 'Autumn Woods');
  assert.equal(autumn.particleStyle, 'maple');
  assert.equal(autumn.burstStyle, 'leafpile');
  assert.equal(autumn.charm.label, 'Jump in leaves');
  assert.ok(html.includes('Nov — Autumn Woods'), 'missing Autumn Woods label in Settings');

  const runtime = readFileSync(path.join(ROOT, 'src', 'festive.js'), 'utf8');
  for (const token of ['fh-storybook', 'fh-snowman', 'fg-winter-wash', 'fg-autumn-wash', 'watercolour_snow']) {
    assert.ok(runtime.includes(token), `missing ${token} in src/festive.js`);
  }
  assert.ok(css.includes('.fh-storybook'), 'missing .fh-storybook rule in styles.css');
  assert.ok(css.includes('.fg-winter-wash') && css.includes('.fg-autumn-wash'), 'missing storybook hairline wash rules in styles.css');
});

