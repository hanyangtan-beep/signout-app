/**
 * Festive / Seasonal Mode — lazy-loaded visual & interactive runtime.
 *
 * Dynamically imported by `src/app.js` only when Festive Mode is active (`subtle` or `full`) or
 * when the user opens the Festive popover. Keeps startup cost at 0 ms and 0 extra requests when
 * Festive Mode is `off` (the default).
 *
 * Visual & interactive layers:
 *   1. Bespoke 28x28 vector SVG brand emblem (replaces the top-left square checkmark cleanly)
 *   2. Ornate Topbar Garland Rail (pine + glowing fairy lights, swaying silk lanterns + Fai Chun,
 *      flowing bauhinia/maple/wisteria boughs, cobweb + spider, constellation arc, river waves)
 *   3. Scenic Bottom Horizon Silhouette (alpine chalets, HK pagoda skyline, gliding dragon boat,
 *      gliding Star Ferry, moonlit Lion Rock, Victorian clocktower, Tai Tong maple ridge)
 *   4. Multi-depth background particle canvas (true branching snowflakes + Santa sleigh, blooming
 *      CNY/NY fireworks, glowing Kongming sky lanterns, 3D-tumbling petals & leaves, butterflies,
 *      Perseid meteors, twilight bats) + subtle interactive cursor sparkle trail
 *   5. Top-layer celebration burst canvas for Save & new / Signed / 100% Readiness / Spectacles
 *   6. Interactive seasonal charm pill in `.statusbar` (e.g. Open Lai See, Shake snowglobe) with
 *      pathology-themed fortunes & signature animations
 *   7. Screen-only bottom-right Report stationery watermark (outside `#report-blocks`, never printed)
 *   8. Visual popover control panel with 3-step Intensity Dial + luminous 12-theme gallery grid
 */

import {
  FESTIVE_THEMES,
  FESTIVE_MODES,
  getFestiveTheme,
  resolveAutoTheme,
  occasionLabel,
  moonPhase,
  nextCharmFortune
} from './festive-data.js';

const DEFAULT_LOGO_INNER =
  '<rect x="3" y="3" width="26" height="26" rx="3" stroke="currentColor" stroke-width="2" />' +
  '<path d="M9 16.5l4 4 10-10" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />';

/** Build a phase-accurate live SVG moon path inside a 32x32 viewBox. */
function moonDiscMarkup(cx, cy, r, date = new Date()) {
  const { phase } = moonPhase(date);
  if (phase > 0.46 && phase < 0.54) {
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--festive-accent, currentColor)" />`;
  }
  if (phase < 0.04 || phase > 0.96) {
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="var(--festive-accent, currentColor)" stroke-width="1.6" stroke-dasharray="2 2" />`;
  }
  const waxing = phase < 0.5;
  const k = Math.cos(phase * 2 * Math.PI);
  const rx = Math.max(0.4, Math.abs(k) * r);
  const outerSweep = waxing ? 1 : 0;
  const gibbous = phase > 0.25 && phase < 0.75;
  const innerSweep = waxing ? (gibbous ? 1 : 0) : (gibbous ? 0 : 1);
  const topY = cy - r;
  const botY = cy + r;
  return (
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="1.2" opacity="0.35" />` +
    `<path d="M ${cx} ${topY} A ${r} ${r} 0 0 ${outerSweep} ${cx} ${botY} A ${rx.toFixed(2)} ${r} 0 0 ${innerSweep} ${cx} ${topY} Z" fill="var(--festive-accent, currentColor)" />`
  );
}

/** 32x32 viewBox inner SVG markup for the top-left `.brand svg.logo` emblem. */
function emblemMarkup(themeId, date = new Date()) {
  switch (themeId) {
    case 'new_year':
      return (
        '<rect x="3.5" y="3.5" width="25" height="25" rx="6" stroke="currentColor" stroke-width="1.7" opacity="0.45" />' +
        '<path d="M16 6.5 L18 14 L25.5 16 L18 18 L16 25.5 L14 18 L6.5 16 L14 14 Z" fill="var(--festive-accent, currentColor)" />' +
        '<circle cx="23" cy="9" r="1.4" fill="currentColor" /><circle cx="9.5" cy="22.5" r="1.1" fill="currentColor" opacity="0.7" />'
      );
    case 'cny':
      return (
        '<polygon points="11,3.5 21,3.5 28.5,11 28.5,21 21,28.5 11,28.5 3.5,21 3.5,11" stroke="currentColor" stroke-width="2" />' +
        '<polygon points="16,8.5 23.5,16 16,23.5 8.5,16" stroke="var(--festive-accent, currentColor)" stroke-width="1.8" fill="none" />' +
        '<rect x="13.5" y="13.5" width="5" height="5" rx="0.8" fill="var(--festive-accent, currentColor)" />'
      );
    case 'spring_blossom':
      return (
        '<g stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">' +
        '<path d="M16 15 C13.5 10.5 13 6 16 5 C19 6 18.5 10.5 16 15 Z" fill="var(--festive-accent, currentColor)" fill-opacity="0.35" />' +
        '<path d="M17 15.6 C21.5 13.5 26 13.5 27 16.5 C25.5 19.2 21.2 18.5 17 15.6 Z" fill="var(--festive-accent, currentColor)" fill-opacity="0.35" />' +
        '<path d="M16.5 16.8 C20.2 20.5 22.8 24.2 20.5 26.5 C17.5 26.2 16.5 21.8 16.5 16.8 Z" fill="var(--festive-accent, currentColor)" fill-opacity="0.35" />' +
        '<path d="M15.5 16.8 C15.5 21.8 14.5 26.2 11.5 26.5 C9.2 24.2 11.8 20.5 15.5 16.8 Z" fill="var(--festive-accent, currentColor)" fill-opacity="0.35" />' +
        '<path d="M15 15.6 C10.8 18.5 6.5 19.2 5 16.5 C6 13.5 10.5 13.5 15 15.6 Z" fill="var(--festive-accent, currentColor)" fill-opacity="0.35" />' +
        '</g><circle cx="16" cy="16" r="2.3" fill="var(--festive-accent, currentColor)" />'
      );
    case 'easter_spring':
      return (
        '<circle cx="16" cy="16" r="12.5" stroke="currentColor" stroke-width="1.7" opacity="0.45" />' +
        '<path d="M16 24.5 V13" stroke="currentColor" stroke-width="2" stroke-linecap="round" />' +
        '<path d="M16 17 C10.5 17 8.5 12.5 10.5 9.5 C14 9.5 16 12.5 16 17 Z" fill="var(--festive-accent, currentColor)" fill-opacity="0.35" stroke="currentColor" stroke-width="1.6" />' +
        '<path d="M16 15 C21 15 23 11 21 8 C17.8 8 16 11 16 15 Z" fill="var(--festive-accent-2, currentColor)" fill-opacity="0.45" stroke="currentColor" stroke-width="1.6" />'
      );
    case 'wisteria':
      return (
        '<path d="M6 8 Q16 4 26 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />' +
        '<path d="M16 6.5 V25" stroke="currentColor" stroke-width="1.4" opacity="0.55" />' +
        '<ellipse cx="12.5" cy="12" rx="3" ry="2.2" fill="var(--festive-accent, currentColor)" fill-opacity="0.7" />' +
        '<ellipse cx="19.5" cy="12" rx="3" ry="2.2" fill="currentColor" fill-opacity="0.65" />' +
        '<ellipse cx="13" cy="17" rx="2.7" ry="2" fill="currentColor" fill-opacity="0.8" />' +
        '<ellipse cx="19" cy="17" rx="2.7" ry="2" fill="var(--festive-accent, currentColor)" fill-opacity="0.8" />' +
        '<ellipse cx="16" cy="22" rx="2.5" ry="2.2" fill="var(--festive-accent, currentColor)" />' +
        '<circle cx="16" cy="26.5" r="1.4" fill="currentColor" />'
      );
    case 'dragon_boat':
      return (
        '<path d="M6 19 C10 11 16 7 24 6 C22 14 16 19 6 19 Z" fill="var(--festive-accent, currentColor)" fill-opacity="0.25" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />' +
        '<path d="M10 17.5 L21 8.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />' +
        '<path d="M4.5 23 Q9.5 20.5 14.5 23 T27.5 23" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />' +
        '<path d="M6.5 27 Q11.5 24.5 16.5 27 T25.5 27" stroke="var(--festive-accent, currentColor)" stroke-width="1.6" stroke-linecap="round" />'
      );
    case 'summer_harbour':
      return (
        '<circle cx="16" cy="13" r="5" fill="var(--festive-accent-2, var(--festive-accent, currentColor))" fill-opacity="0.85" />' +
        '<path d="M16 4.5 V6.2 M9.8 7 L11 8.2 M22.2 7 L21 8.2" stroke="var(--festive-accent, currentColor)" stroke-width="1.6" stroke-linecap="round" />' +
        '<path d="M4 21 Q9 18 14 21 T24 21 T28 21" stroke="currentColor" stroke-width="2" stroke-linecap="round" />' +
        '<path d="M6 25.5 Q11 22.8 16 25.5 T26 25.5" stroke="var(--festive-accent, currentColor)" stroke-width="1.8" stroke-linecap="round" />'
      );
    case 'starry_summer':
      return (
        '<circle cx="8" cy="10" r="1.8" fill="currentColor" />' +
        '<circle cx="16" cy="7" r="2.2" fill="var(--festive-accent, currentColor)" />' +
        '<circle cx="24" cy="12" r="1.8" fill="currentColor" />' +
        '<circle cx="21" cy="22" r="2" fill="var(--festive-accent, currentColor)" />' +
        '<circle cx="10" cy="23" r="1.5" fill="currentColor" />' +
        '<path d="M8 10 L16 7 L24 12 L21 22 L10 23 Z" stroke="currentColor" stroke-width="1.3" opacity="0.55" />' +
        '<path d="M16 12.5 L17 15 L19.5 16 L17 17 L16 19.5 L15 17 L12.5 16 L15 15 Z" fill="var(--festive-accent, currentColor)" />'
      );
    case 'mid_autumn':
      return (
        '<circle cx="16" cy="16" r="12.5" stroke="currentColor" stroke-width="1.5" opacity="0.4" />' +
        moonDiscMarkup(16, 15.5, 7.5, date) +
        '<circle cx="24.5" cy="9" r="1.3" fill="var(--festive-accent, currentColor)" />' +
        '<path d="M8 25 Q12 23 16 25 T24 25" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.7" />'
      );
    case 'halloween':
      return (
        '<polygon points="16,3.5 28.5,16 16,28.5 3.5,16" stroke="currentColor" stroke-width="1.7" opacity="0.55" />' +
        '<path d="M18.5 9.5 A6.8 6.8 0 1 0 22.5 20 A5.4 5.4 0 1 1 18.5 9.5 Z" fill="var(--festive-accent, currentColor)" />' +
        '<circle cx="21" cy="13" r="1.3" fill="currentColor" />'
      );
    case 'autumn_maple':
      return (
        '<path d="M16 5 L18.2 11.2 L24.5 9.5 L20.8 14.8 L26 17.8 L19.6 19.2 L20.6 23.2 L16 20.8 L11.4 23.2 L12.4 19.2 L6 17.8 L11.2 14.8 L7.5 9.5 L13.8 11.2 Z" fill="var(--festive-accent, currentColor)" fill-opacity="0.35" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />' +
        '<path d="M16 11 V26.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />'
      );
    case 'christmas':
      return (
        '<g stroke="currentColor" stroke-width="1.8" stroke-linecap="round">' +
        '<line x1="16" y1="4.5" x2="16" y2="27.5" />' +
        '<line x1="6" y1="10.2" x2="26" y2="21.8" />' +
        '<line x1="26" y1="10.2" x2="6" y2="21.8" />' +
        '<path d="M13.5 7.5 L16 10 L18.5 7.5 M13.5 24.5 L16 22 L18.5 24.5" stroke-width="1.4" />' +
        '</g>' +
        '<polygon points="16,12.2 19.8,16 16,19.8 12.2,16" fill="var(--festive-accent, currentColor)" />'
      );
    default:
      return DEFAULT_LOGO_INNER;
  }
}

function miniIconSvg(themeId, cls = 'festive-card-icon', size = 18) {
  return `<svg class="${cls}" viewBox="0 0 32 32" width="${size}" height="${size}" fill="none" aria-hidden="true">${emblemMarkup(themeId)}</svg>`;
}

/** Ornate bottom-seam SVG Garland Rail rendered inside `#festive-garland` (aria-hidden). */
function garlandMarkup(themeId, mode, date = new Date()) {
  if (mode === 'off') return '';
  if (mode === 'subtle') return '<div class="festive-hairline"></div>';

  switch (themeId) {
    case 'christmas': {
      // Scalloped evergreen pine garland + glossy glowing fairy lights (gold, cranberry, emerald, ice)
      const bulbs = [];
      const pineNeedles = [];
      const count = 24;
      for (let i = 0; i < count; i++) {
        const x = 28 + i * 60;
        const arcPhase = ((i % 4) / 3) * Math.PI;
        const sag = Math.sin(arcPhase) * 7.5 + 3.5;
        const palette = [
          'var(--festive-accent-2, #f2cc68)',
          'var(--festive-accent, #d1424a)',
          'var(--color-primary)',
          '#9be3f5'
        ];
        const colour = palette[i % palette.length];
        const delay = ((i * 0.31) % 2.6).toFixed(2);
        pineNeedles.push(
          `<path d="M${x - 10} ${sag - 1} Q${x} ${sag + 4} ${x + 10} ${sag - 1}" stroke="var(--color-primary)" stroke-width="2.6" stroke-linecap="round" opacity="0.45" />`
        );
        bulbs.push(
          `<g class="fg-bulb" style="--d:${delay}s">` +
          `<circle cx="${x}" cy="${sag + 4.5}" r="8.5" fill="${colour}" opacity="0.22" />` +
          `<circle cx="${x}" cy="${sag + 4.5}" r="4.6" fill="${colour}" opacity="0.38" />` +
          `<ellipse cx="${x}" cy="${sag + 4.5}" rx="2.6" ry="3.4" fill="${colour}" />` +
          `<circle cx="${x - 0.7}" cy="${sag + 3.3}" r="0.95" fill="#ffffff" opacity="0.92" />` +
          `<rect x="${x - 1.4}" y="${sag + 0.5}" width="2.8" height="1.8" rx="0.6" fill="var(--festive-accent-2, #d4af50)" />` +
          '</g>'
        );
      }
      return (
        '<div class="festive-hairline fg-xmas-frost"></div>' +
        '<svg class="fg-svg fg-christmas" viewBox="0 0 1440 28" preserveAspectRatio="xMidYMin slice" fill="none">' +
        '<path d="M0 1 Q120 14 240 1 T480 1 T720 1 T960 1 T1200 1 T1440 1" stroke="var(--color-primary)" stroke-width="2.2" opacity="0.65" />' +
        '<path d="M0 2 Q120 15 240 2 T480 2 T720 2 T960 2 T1200 2 T1440 2" stroke="var(--festive-accent-2, currentColor)" stroke-width="1" opacity="0.7" />' +
        pineNeedles.join('') +
        bulbs.join('') +
        '</svg>'
      );
    }
    case 'cny': {
      // Ornate crimson-gold cloud scroll + swaying glowing silk lanterns + miniature Fai Chun diamond medallions
      const lanternSvg = (cls, char) =>
        `<svg class="fg-corner ${cls} fg-lantern" viewBox="0 0 46 68" width="30" height="44" fill="none">` +
        '<line x1="23" y1="0" x2="23" y2="8" stroke="var(--festive-accent)" stroke-width="1.8" />' +
        '<circle cx="23" cy="24" r="18" fill="var(--festive-accent)" opacity="0.18" />' +
        '<rect x="14" y="8" width="18" height="3.6" rx="1.2" fill="var(--festive-accent)" />' +
        '<ellipse cx="23" cy="24" rx="14" ry="13" fill="var(--color-primary)" stroke="var(--festive-accent)" stroke-width="1.6" />' +
        '<ellipse cx="23" cy="24" rx="7.2" ry="12.8" stroke="var(--festive-accent)" stroke-width="1.1" opacity="0.88" />' +
        `<text x="23" y="28.2" text-anchor="middle" font-size="11" font-weight="700" fill="var(--festive-accent)" font-family="serif">${char}</text>` +
        '<rect x="15.5" y="36.5" width="15" height="3.2" rx="1" fill="var(--festive-accent)" />' +
        '<circle cx="23" cy="43" r="2.2" fill="var(--festive-accent)" />' +
        '<path d="M19.5 45 L17.5 60 M23 45 L23 64 M26.5 45 L28.5 60" stroke="var(--festive-accent)" stroke-width="1.5" stroke-linecap="round" />' +
        '</svg>';
      const goldBeads = [];
      for (let i = 0; i < 16; i++) {
        const x = 68 + i * 86;
        const delay = ((i * 0.35) % 2.4).toFixed(2);
        goldBeads.push(
          `<g class="fg-bulb" style="--d:${delay}s">` +
          `<polygon points="${x},2 ${x + 3.5},6 ${x},10 ${x - 3.5},6" fill="var(--festive-accent)" opacity="0.72" />` +
          '</g>'
        );
      }
      return (
        '<div class="festive-hairline fg-cny-line"></div>' +
        '<svg class="fg-svg fg-ribbon" viewBox="0 0 1440 14" preserveAspectRatio="xMidYMin slice" fill="none">' +
        goldBeads.join('') +
        '</svg>' +
        lanternSvg('fg-corner-l', '福') +
        lanternSvg('fg-corner-r fg-lantern-r', '吉')
      );
    }
    case 'mid_autumn':
      return (
        '<div class="festive-hairline fg-moon-line"></div>' +
        '<svg class="fg-corner fg-corner-l fg-lantern" viewBox="0 0 42 54" width="24" height="32" fill="none">' +
        '<line x1="21" y1="0" x2="21" y2="8" stroke="var(--festive-accent)" stroke-width="1.6" />' +
        '<circle cx="21" cy="21" r="15" fill="var(--festive-accent)" opacity="0.2" />' +
        '<ellipse cx="21" cy="21" rx="10" ry="11" fill="var(--festive-accent)" fill-opacity="0.88" stroke="var(--color-primary)" stroke-width="1.3" />' +
        '<path d="M18 33 L17 44 M21 33 L21 47 M24 33 L25 44" stroke="var(--festive-accent)" stroke-width="1.3" stroke-linecap="round" />' +
        '</svg>' +
        '<svg class="fg-corner fg-corner-r fg-moon-medallion" viewBox="0 0 68 46" width="58" height="40" fill="none">' +
        '<circle cx="40" cy="20" r="18" fill="var(--festive-accent)" opacity="0.16" />' +
        '<circle cx="40" cy="20" r="13" fill="var(--festive-accent)" opacity="0.22" />' +
        moonDiscMarkup(40, 20, 10, date) +
        '<path d="M6 31 Q16 25 26 31 T46 31 T62 29" stroke="var(--festive-accent)" stroke-width="1.5" stroke-linecap="round" opacity="0.75" />' +
        '</svg>'
      );
    case 'dragon_boat':
      return (
        '<svg class="fg-svg fg-waves" viewBox="0 0 1440 18" preserveAspectRatio="xMidYMin slice" fill="none">' +
        '<path d="M0 6 Q40 15 80 6 T160 6 T240 6 T320 6 T400 6 T480 6 T560 6 T640 6 T720 6 T800 6 T880 6 T960 6 T1040 6 T1120 6 T1200 6 T1280 6 T1360 6 T1440 6" stroke="var(--color-primary)" stroke-width="2" opacity="0.65" />' +
        '<path d="M0 11 Q40 3 80 11 T160 11 T240 11 T320 11 T400 11 T480 11 T560 11 T640 11 T720 11 T800 11 T880 11 T960 11 T1040 11 T1120 11 T1200 11 T1280 11 T1360 11 T1440 11" stroke="var(--festive-accent)" stroke-width="1.4" opacity="0.6" />' +
        '</svg>'
      );
    case 'halloween':
      return (
        '<div class="festive-hairline fg-gothic-line"></div>' +
        '<svg class="fg-corner fg-corner-l fg-web" viewBox="0 0 64 76" width="54" height="64" fill="none">' +
        '<path d="M0 0 L58 8 M0 0 L48 26 M0 0 L28 46 M0 0 L8 58" stroke="var(--color-primary)" stroke-width="1.1" opacity="0.5" />' +
        '<path d="M15 2 Q13 13 2 15 M30 4 Q24 24 4 30 M46 6 Q36 36 6 46" stroke="var(--festive-accent)" stroke-width="1" opacity="0.55" />' +
        '<g class="fg-spider">' +
        '<line x1="20" y1="20" x2="20" y2="54" stroke="var(--color-text-muted)" stroke-width="0.9" opacity="0.65" />' +
        '<circle cx="20" cy="57" r="3.4" fill="var(--color-primary)" />' +
        '<circle cx="20" cy="52.6" r="2" fill="var(--festive-accent)" />' +
        '<path d="M17 55 L13 52 M17 57 L12 58 M17 59 L14 63 M23 55 L27 52 M23 57 L28 58 M23 59 L26 63" stroke="var(--color-primary)" stroke-width="1" stroke-linecap="round" />' +
        '</g>' +
        '</svg>' +
        '<svg class="fg-corner fg-corner-r fg-web" viewBox="0 0 64 64" width="54" height="54" fill="none" style="transform:scaleX(-1)">' +
        '<path d="M0 0 L58 8 M0 0 L48 26 M0 0 L28 46 M0 0 L8 58" stroke="var(--color-primary)" stroke-width="1.1" opacity="0.5" />' +
        '<path d="M15 2 Q13 13 2 15 M30 4 Q24 24 4 30 M46 6 Q36 36 6 46" stroke="var(--festive-accent)" stroke-width="1" opacity="0.55" />' +
        '</svg>'
      );
    case 'wisteria': {
      const drape = (cls, flip) =>
        `<svg class="fg-corner ${cls} fg-wisteria" viewBox="0 0 80 56" width="66" height="46" fill="none"${flip ? ' style="transform:scaleX(-1)"' : ''}>` +
        '<path d="M10 0 V30 M26 0 V46 M44 0 V34 M60 0 V22" stroke="var(--color-primary)" stroke-width="1.1" opacity="0.45" />' +
        '<circle cx="10" cy="9" r="3.8" fill="var(--festive-accent)" opacity="0.8" /><circle cx="10" cy="18" r="3" fill="var(--color-primary)" opacity="0.65" /><circle cx="10" cy="26" r="2.2" fill="var(--festive-accent)" opacity="0.65" />' +
        '<circle cx="26" cy="10" r="4.4" fill="var(--color-primary)" opacity="0.68" /><circle cx="26" cy="20" r="3.6" fill="var(--festive-accent)" opacity="0.82" /><circle cx="26" cy="30" r="2.8" fill="var(--color-primary)" opacity="0.6" /><circle cx="26" cy="39" r="2.1" fill="var(--festive-accent)" opacity="0.65" /><circle cx="26" cy="46" r="1.4" fill="var(--color-primary)" opacity="0.55" />' +
        '<circle cx="44" cy="9" r="3.6" fill="var(--festive-accent)" opacity="0.72" /><circle cx="44" cy="19" r="2.9" fill="var(--color-primary)" opacity="0.58" /><circle cx="44" cy="28" r="2.2" fill="var(--festive-accent)" opacity="0.58" />' +
        '<circle cx="60" cy="8" r="2.8" fill="var(--color-primary)" opacity="0.55" /><circle cx="60" cy="16" r="2" fill="var(--festive-accent)" opacity="0.55" />' +
        '</svg>';
      return '<div class="festive-hairline"></div>' + drape('fg-corner-l', false) + drape('fg-corner-r', true);
    }
    case 'spring_blossom': {
      const bough = (cls, flip) =>
        `<svg class="fg-corner ${cls} fg-bough" viewBox="0 0 88 46" width="76" height="40" fill="none"${flip ? ' style="transform:scaleX(-1)"' : ''}>` +
        '<path d="M0 2 Q28 12 58 22 Q72 26 84 20" stroke="var(--color-primary)" stroke-width="2" stroke-linecap="round" opacity="0.65" />' +
        '<path d="M26 11 Q34 24 44 34" stroke="var(--color-primary)" stroke-width="1.4" stroke-linecap="round" opacity="0.55" />' +
        '<circle cx="20" cy="9" r="5" fill="var(--festive-accent)" opacity="0.82" /><circle cx="20" cy="9" r="1.8" fill="var(--color-primary)" />' +
        '<circle cx="44" cy="18" r="6" fill="var(--festive-accent)" opacity="0.88" /><circle cx="44" cy="18" r="2.1" fill="var(--color-primary)" />' +
        '<circle cx="43" cy="34" r="4.4" fill="var(--festive-accent-2, var(--festive-accent))" opacity="0.75" /><circle cx="43" cy="34" r="1.5" fill="#fff" />' +
        '<circle cx="68" cy="23" r="4.8" fill="var(--festive-accent)" opacity="0.78" /><circle cx="68" cy="23" r="1.6" fill="var(--color-primary)" />' +
        '</svg>';
      return '<div class="festive-hairline"></div>' + bough('fg-corner-l', false) + bough('fg-corner-r', true);
    }
    case 'autumn_maple': {
      const spray = (cls, flip) =>
        `<svg class="fg-corner ${cls} fg-bough" viewBox="0 0 82 44" width="70" height="38" fill="none"${flip ? ' style="transform:scaleX(-1)"' : ''}>` +
        '<path d="M0 3 Q26 14 66 20" stroke="var(--color-primary)" stroke-width="1.8" stroke-linecap="round" opacity="0.6" />' +
        '<polygon points="22,6 25,12 31,11 27,16 30,22 22,19 14,22 17,16 13,11 19,12" fill="var(--color-primary)" opacity="0.82" />' +
        '<polygon points="50,12 53,18 59,17 55,22 58,28 50,25 42,28 45,22 41,17 47,18" fill="var(--festive-accent)" opacity="0.88" />' +
        '</svg>';
      return '<div class="festive-hairline"></div>' + spray('fg-corner-l', false) + spray('fg-corner-r', true);
    }
    case 'starry_summer':
    case 'new_year': {
      const stars = [];
      const linePts = [];
      for (let i = 0; i < 16; i++) {
        const x = 40 + i * 90;
        const y = 6 + ((i * 5) % 10);
        linePts.push(`${x},${y}`);
        const r = i % 3 === 0 ? 3.2 : 2;
        const delay = ((i * 0.37) % 2.6).toFixed(2);
        stars.push(
          `<g class="fg-bulb" style="--d:${delay}s">` +
          `<circle cx="${x}" cy="${y}" r="${r * 2.2}" fill="var(--festive-accent)" opacity="0.2" />` +
          `<path d="M${x} ${y - r * 1.9} L${x + r * 0.55} ${y - r * 0.55} L${x + r * 1.9} ${y} L${x + r * 0.55} ${y + r * 0.55} L${x} ${y + r * 1.9} L${x - r * 0.55} ${y + r * 0.55} L${x - r * 1.9} ${y} L${x - r * 0.55} ${y - r * 0.55} Z" fill="var(--festive-accent)" />` +
          '</g>'
        );
      }
      const polyline = themeId === 'starry_summer'
        ? `<polyline points="${linePts.join(' ')}" stroke="var(--color-primary)" stroke-width="0.9" opacity="0.35" stroke-dasharray="3 4" />`
        : '';
      return (
        '<div class="festive-hairline"></div>' +
        '<svg class="fg-svg fg-stars" viewBox="0 0 1440 24" preserveAspectRatio="xMidYMin slice" fill="none">' +
        polyline +
        stars.join('') +
        '</svg>'
      );
    }
    case 'easter_spring':
    case 'summer_harbour':
    default:
      return (
        '<div class="festive-hairline"></div>' +
        '<svg class="fg-svg fg-ribbon" viewBox="0 0 1440 16" preserveAspectRatio="xMidYMin slice" fill="none">' +
        '<path d="M0 4 Q160 13 320 4 T640 4 T960 4 T1280 4 T1440 4" stroke="var(--festive-accent)" stroke-width="1.6" opacity="0.65" />' +
        '<path d="M0 9 Q160 2 320 9 T640 9 T960 9 T1280 9 T1440 9" stroke="var(--color-primary)" stroke-width="1.1" opacity="0.45" />' +
        '</svg>'
      );
  }
}

/** Scenic bottom horizon illustration (screen-only, Full mode only, sits cleanly behind cards at z-index 0). */
function horizonMarkup(themeId) {
  switch (themeId) {
    case 'christmas':
      // Snow-capped alpine pine ridge & cosy chalets with glowing golden windows
      return (
        '<svg class="fh-svg" viewBox="0 0 1440 120" preserveAspectRatio="xMidYMax slice" fill="none">' +
        '<path d="M0 120 L0 88 Q180 54 360 82 T720 76 T1080 84 T1440 72 L1440 120 Z" fill="var(--color-primary)" opacity="0.10" />' +
        '<path d="M0 120 L0 98 Q220 74 440 96 T920 92 T1440 88 L1440 120 Z" fill="var(--color-primary)" opacity="0.16" />' +
        // Left pine grove & cosy chalet
        '<g fill="var(--color-primary)" opacity="0.28">' +
        '<polygon points="34,116 50,62 66,116" /><polygon points="56,116 76,50 96,116" /><polygon points="104,116 118,70 132,116" />' +
        '<polygon points="146,116 146,84 172,66 198,84 198,116" />' +
        '</g>' +
        '<rect x="162" y="92" width="8" height="10" rx="1" fill="var(--festive-accent-2, #f2cc68)" opacity="0.88" class="fg-bulb" style="--d:0.2s" />' +
        '<rect x="176" y="92" width="8" height="10" rx="1" fill="var(--festive-accent-2, #f2cc68)" opacity="0.82" class="fg-bulb" style="--d:1.1s" />' +
        // Right pine grove & chalet
        '<g fill="var(--color-primary)" opacity="0.28">' +
        '<polygon points="1248,116 1248,82 1276,64 1304,82 1304,116" />' +
        '<polygon points="1316,116 1334,54 1352,116" /><polygon points="1348,116 1368,46 1388,116" /><polygon points="1384,116 1400,66 1416,116" />' +
        '</g>' +
        '<rect x="1264" y="90" width="9" height="11" rx="1" fill="var(--festive-accent-2, #f2cc68)" opacity="0.86" class="fg-bulb" style="--d:0.7s" />' +
        '<rect x="1280" y="90" width="9" height="11" rx="1" fill="var(--festive-accent-2, #f2cc68)" opacity="0.78" class="fg-bulb" style="--d:1.6s" />' +
        '</svg>'
      );
    case 'cny':
      // Ornate Chinese pavilion rooftops & Lion Rock silhouette bathed in crimson-gold glow
      return (
        '<svg class="fh-svg" viewBox="0 0 1440 120" preserveAspectRatio="xMidYMax slice" fill="none">' +
        '<path d="M0 120 L0 94 Q280 62 560 90 T1120 82 T1440 90 L1440 120 Z" fill="var(--color-primary)" opacity="0.11" />' +
        // Left pagoda pavilion silhouette
        '<g fill="var(--color-primary)" opacity="0.26">' +
        '<path d="M24 84 Q68 78 96 62 Q124 78 168 84 L152 88 L40 88 Z" />' +
        '<path d="M40 66 Q68 62 96 48 Q124 62 152 66 L140 70 L52 70 Z" />' +
        '<rect x="56" y="88" width="80" height="32" />' +
        '</g>' +
        '<circle cx="48" cy="94" r="4" fill="var(--festive-accent)" opacity="0.85" class="fg-bulb" style="--d:0.3s" />' +
        '<circle cx="144" cy="94" r="4" fill="var(--festive-accent)" opacity="0.85" class="fg-bulb" style="--d:1.2s" />' +
        // Right pavilion silhouette
        '<g fill="var(--color-primary)" opacity="0.26">' +
        '<path d="M1262 84 Q1306 78 1334 62 Q1362 78 1406 84 L1390 88 L1278 88 Z" />' +
        '<path d="M1278 66 Q1306 62 1334 48 Q1362 62 1390 66 L1378 70 L1290 70 Z" />' +
        '<rect x="1294" y="88" width="80" height="32" />' +
        '</g>' +
        '<circle cx="1286" cy="94" r="4" fill="var(--festive-accent)" opacity="0.85" class="fg-bulb" style="--d:0.8s" />' +
        '<circle cx="1382" cy="94" r="4" fill="var(--festive-accent)" opacity="0.85" class="fg-bulb" style="--d:1.7s" />' +
        '</svg>'
      );
    case 'dragon_boat':
      // Layered jade waves + miniature animated dragon boat cruising along the horizon
      return (
        '<svg class="fh-svg" viewBox="0 0 1440 110" preserveAspectRatio="xMidYMax slice" fill="none">' +
        '<path d="M0 110 L0 80 Q90 66 180 80 T360 80 T540 80 T720 80 T900 80 T1080 80 T1260 80 T1440 80 L1440 110 Z" fill="var(--color-primary)" opacity="0.14" />' +
        '<g class="fh-cruise">' +
        '<path d="M10 82 Q60 92 118 82 Q132 76 138 64 Q130 66 124 72 L18 76 Q10 72 4 66 Q4 76 10 82 Z" fill="var(--color-primary)" opacity="0.58" />' +
        '<path d="M28 74 L32 62 M44 75 L48 62 M60 76 L64 62 M76 76 L80 62 M92 75 L96 62 M108 74 L112 62" stroke="var(--festive-accent)" stroke-width="2.2" stroke-linecap="round" opacity="0.8" />' +
        '<circle cx="132" cy="68" r="2.2" fill="var(--festive-accent-2, #d44)" />' +
        '</g>' +
        '<path d="M0 110 L0 90 Q90 78 180 90 T360 90 T540 90 T720 90 T900 90 T1080 90 T1260 90 T1440 90 L1440 110 Z" fill="var(--color-primary)" opacity="0.20" />' +
        '</svg>'
      );
    case 'summer_harbour':
      // Victoria Harbour skyline & animated Star Ferry cruising across turquoise water
      return (
        '<svg class="fh-svg" viewBox="0 0 1440 110" preserveAspectRatio="xMidYMax slice" fill="none">' +
        '<g fill="var(--color-primary)" opacity="0.14">' +
        '<rect x="30" y="54" width="24" height="56" /><rect x="60" y="38" width="20" height="72" /><polygon points="90,110 90,32 112,48 112,110" /><rect x="120" y="60" width="28" height="50" />' +
        '<rect x="1280" y="52" width="26" height="58" /><polygon points="1314,110 1326,28 1338,110" /><rect x="1348" y="44" width="24" height="66" /><rect x="1380" y="62" width="30" height="48" />' +
        '</g>' +
        '<g class="fh-cruise fh-cruise-slow">' +
        '<path d="M20 84 L96 84 L90 92 L26 92 Z" fill="var(--color-primary)" opacity="0.52" />' +
        '<rect x="34" y="74" width="48" height="10" rx="2" fill="var(--festive-accent-2, #e07f5c)" opacity="0.65" />' +
        '<rect x="52" y="66" width="12" height="8" rx="1" fill="var(--color-primary)" opacity="0.5" />' +
        '</g>' +
        '<path d="M0 110 L0 88 Q120 80 240 88 T480 88 T720 88 T960 88 T1200 88 T1440 88 L1440 110 Z" fill="var(--festive-accent)" opacity="0.18" />' +
        '</svg>'
      );
    case 'mid_autumn':
      // Moonlit Lion Rock mountain ridge + golden water ripples
      return (
        '<svg class="fh-svg" viewBox="0 0 1440 120" preserveAspectRatio="xMidYMax slice" fill="none">' +
        '<path d="M0 120 L0 88 L110 72 L180 56 L240 60 L290 48 L360 74 Q540 94 720 88 T1120 76 L1240 58 L1340 72 L1440 84 L1440 120 Z" fill="var(--color-primary)" opacity="0.16" />' +
        '<ellipse cx="720" cy="108" rx="180" ry="6" fill="var(--festive-accent)" opacity="0.22" />' +
        '<ellipse cx="720" cy="100" rx="110" ry="3.5" fill="var(--festive-accent)" opacity="0.28" />' +
        '</svg>'
      );
    case 'halloween':
      // Victorian clocktower & crooked pines with warm candlelit amber windows
      return (
        '<svg class="fh-svg" viewBox="0 0 1440 120" preserveAspectRatio="xMidYMax slice" fill="none">' +
        '<path d="M0 120 L0 92 Q260 66 520 92 T1040 88 T1440 86 L1440 120 Z" fill="var(--color-primary)" opacity="0.15" />' +
        '<g fill="var(--color-primary)" opacity="0.26">' +
        '<rect x="44" y="54" width="32" height="66" /><polygon points="38,54 60,22 82,54" />' +
        '<rect x="1352" y="58" width="36" height="62" /><polygon points="1344,58 1370,26 1396,58" />' +
        '</g>' +
        '<circle cx="60" cy="70" r="6" fill="var(--festive-accent)" opacity="0.82" class="fg-bulb" style="--d:0.4s" />' +
        '<rect x="1364" y="74" width="10" height="14" rx="5" fill="var(--festive-accent)" opacity="0.82" class="fg-bulb" style="--d:1.3s" />' +
        '</svg>'
      );
    case 'new_year':
      // Victoria Harbour midnight skyline ready for fireworks
      return (
        '<svg class="fh-svg" viewBox="0 0 1440 110" preserveAspectRatio="xMidYMax slice" fill="none">' +
        '<g fill="var(--color-primary)" opacity="0.18">' +
        '<rect x="24" y="56" width="26" height="54" /><rect x="58" y="34" width="22" height="76" /><polygon points="92,110 104,24 116,110" /><rect x="126" y="48" width="26" height="62" /><rect x="160" y="68" width="32" height="42" />' +
        '<rect x="1248" y="64" width="30" height="46" /><rect x="1286" y="42" width="24" height="68" /><polygon points="1320,110 1334,26 1348,110" /><rect x="1356" y="38" width="24" height="72" /><rect x="1388" y="58" width="28" height="52" />' +
        '</g>' +
        '<line x1="0" y1="108" x2="1440" y2="108" stroke="var(--festive-accent)" stroke-width="2" opacity="0.35" />' +
        '</svg>'
      );
    case 'starry_summer':
      // Observatory dome & tranquil mountain ridge
      return (
        '<svg class="fh-svg" viewBox="0 0 1440 115" preserveAspectRatio="xMidYMax slice" fill="none">' +
        '<path d="M0 115 L0 86 Q240 50 480 86 T960 78 T1440 72 L1440 115 Z" fill="var(--color-primary)" opacity="0.16" />' +
        '<path d="M1284 84 A28 28 0 0 1 1340 84 Z" fill="var(--color-primary)" opacity="0.28" />' +
        '<rect x="1280" y="84" width="64" height="31" fill="var(--color-primary)" opacity="0.24" />' +
        '<line x1="1312" y1="56" x2="1334" y2="38" stroke="var(--festive-accent)" stroke-width="2" stroke-linecap="round" opacity="0.65" />' +
        '</svg>'
      );
    case 'spring_blossom':
    case 'easter_spring':
    case 'wisteria':
    case 'autumn_maple':
    default:
      // Soft rolling misty hills with botanical silhouette
      return (
        '<svg class="fh-svg" viewBox="0 0 1440 110" preserveAspectRatio="xMidYMax slice" fill="none">' +
        '<path d="M0 110 L0 84 Q240 50 480 84 T960 76 T1440 82 L1440 110 Z" fill="var(--color-primary)" opacity="0.11" />' +
        '<path d="M0 110 L0 94 Q320 68 640 94 T1280 86 L1440 90 L1440 110 Z" fill="var(--festive-accent)" opacity="0.14" />' +
        '</svg>'
      );
  }
}

/** Whisper-faint screen-only stationery SVG watermark in bottom-right corner of `.report`. */
function watermarkMarkup(themeId, date = new Date()) {
  return `<svg class="festive-wm-svg" viewBox="0 0 32 32" width="168" height="168" fill="none" aria-hidden="true">${emblemMarkup(themeId, date)}</svg>`;
}

// ---------- Multi-Depth Particle, Fireworks, Sky-Lantern & Celebration Burst Canvas Engine ----------

const PARTICLE_PALETTES = {
  new_year: { light: ['#354a8a', '#d4a33b', '#6e86c7', '#e8c468'], dark: ['#f0d17d', '#9db8f2', '#ffffff', '#ffd98a'] },
  cny: { light: ['#b82920', '#d99b26', '#ebba49', '#d44533'], dark: ['#f5c754', '#f05f4d', '#ffe599', '#ff9e66'] },
  spring_blossom: { light: ['#d66b93', '#9c3e70', '#f0a3c0', '#e882a7'], dark: ['#f5a6c4', '#d682b5', '#ffd9e8', '#eb8fb5'] },
  easter_spring: { light: ['#3f8560', '#69adc2', '#d9b54c', '#88c99f'], dark: ['#88d4aa', '#92d6e8', '#f5dc82', '#b8ebd0'] },
  wisteria: { light: ['#6e4ba8', '#a682de', '#c7aceb', '#8d6bc4'], dark: ['#c9a8fa', '#a88ce3', '#e7dbff', '#b594f0'] },
  dragon_boat: { light: ['#1f7875', '#d4a238', '#4aa898', '#cc4933'], dark: ['#72d6cc', '#edc664', '#a8ebe2', '#eb7a65'] },
  summer_harbour: { light: ['#247ca6', '#e37b56', '#56b8d4', '#f0b65e'], dark: ['#82d4f2', '#f7a181', '#baf0ff', '#f7d288'] },
  starry_summer: { light: ['#3f54ab', '#d4a73d', '#7b92de', '#f0cf73'], dark: ['#f5d87d', '#a8bdfc', '#ffffff', '#c7d4ff'] },
  mid_autumn: { light: ['#d99626', '#3a5096', '#f0be52', '#e88738'], dark: ['#fad06c', '#ffe299', '#9eb6f5', '#f5ab5b'] },
  halloween: { light: ['#d66f1f', '#723c8a', '#e89d46', '#9e5cb5'], dark: ['#f7a14a', '#c890de', '#ffcb80', '#e07a38'] },
  autumn_maple: { light: ['#a63c24', '#d6982b', '#c45b2d', '#e0a93f'], dark: ['#ed8758', '#f5c458', '#f7ad80', '#ffda82'] },
  christmas: { light: ['#246e56', '#c2353e', '#d4a63f', '#5ca0bf'], dark: ['#edf7fa', '#f5cf6e', '#ed6b73', '#92dbb8'] }
};

class FestiveCanvasEngine {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.burstCanvas = null;
    this.burstCtx = null;
    this.themeId = 'christmas';
    this.ambientEnabled = false;
    this.ambient = [];
    this.bursts = [];
    this.rings = [];
    this.rockets = [];
    this.trails = [];
    this.skyLanterns = [];
    this.flyer = null; // Santa sleigh / swooping twilight bat / shooting meteor
    this.nextAutoShowAt = 0;
    this.lastTrailAt = 0;
    this.rafId = 0;
    this.lastFrame = 0;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.pointer = { x: -9999, y: -9999, active: false };
    this.mql = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    this.reducedMotion = !!this.mql?.matches;

    this._onResize = () => this.resize();
    this._onVis = () => {
      if (document.hidden) this.stopLoop();
      else if (this.shouldRun()) this.startLoop();
    };
    this._onPointer = (e) => {
      this.pointer.x = e.clientX;
      this.pointer.y = e.clientY;
      this.pointer.active = true;
      if (this.ambientEnabled && !this.reducedMotion) {
        const now = Date.now();
        if (now - this.lastTrailAt > 48 && this.trails.length < 28) {
          this.lastTrailAt = now;
          const cols = this.palette();
          this.trails.push({
            x: e.clientX + (Math.random() - 0.5) * 6,
            y: e.clientY + (Math.random() - 0.5) * 6,
            vx: (Math.random() - 0.5) * 0.7,
            vy: -0.35 - Math.random() * 0.55,
            size: 2.2 + Math.random() * 2.4,
            life: 0,
            ttl: 460 + Math.random() * 220,
            color: cols[Math.floor(Math.random() * cols.length)]
          });
        }
      }
    };
    this._onPointerLeave = () => { this.pointer.active = false; };
    this._onMotionChange = (e) => {
      this.reducedMotion = !!e.matches;
      if (this.reducedMotion) {
        this.resetEntities();
        this.clearCanvas();
        this.stopLoop();
      } else if (this.ambientEnabled) {
        this.seedAmbient();
        this.startLoop();
      }
    };
    this._tick = (ts) => this.tick(ts);
  }

  resetEntities() {
    this.ambient = [];
    this.bursts = [];
    this.rings = [];
    this.rockets = [];
    this.trails = [];
    this.skyLanterns = [];
    this.flyer = null;
  }

  mount() {
    if (this.canvas) return;
    const c = document.createElement('canvas');
    c.id = 'festive-canvas';
    c.className = 'festive-canvas';
    c.setAttribute('aria-hidden', 'true');
    document.body.appendChild(c);
    this.canvas = c;
    this.ctx = c.getContext('2d');

    const b = document.createElement('canvas');
    b.id = 'festive-burst-canvas';
    b.className = 'festive-burst-canvas';
    b.setAttribute('aria-hidden', 'true');
    document.body.appendChild(b);
    this.burstCanvas = b;
    this.burstCtx = b.getContext('2d');

    this.resize();
    window.addEventListener('resize', this._onResize, { passive: true });
    document.addEventListener('visibilitychange', this._onVis);
    window.addEventListener('mousemove', this._onPointer, { passive: true });
    window.addEventListener('mouseleave', this._onPointerLeave, { passive: true });
    this.mql?.addEventListener?.('change', this._onMotionChange);
  }

  unmount() {
    this.stopLoop();
    this.resetEntities();
    if (this.canvas) {
      window.removeEventListener('resize', this._onResize);
      document.removeEventListener('visibilitychange', this._onVis);
      window.removeEventListener('mousemove', this._onPointer);
      window.removeEventListener('mouseleave', this._onPointerLeave);
      this.mql?.removeEventListener?.('change', this._onMotionChange);
      this.canvas.remove();
      this.canvas = null;
      this.ctx = null;
    }
    if (this.burstCanvas) {
      this.burstCanvas.remove();
      this.burstCanvas = null;
      this.burstCtx = null;
    }
  }

  resize() {
    if (!this.canvas || !this.ctx) return;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.floor(this.width * this.dpr));
    const ph = Math.max(1, Math.floor(this.height * this.dpr));
    this.canvas.width = pw;
    this.canvas.height = ph;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.burstCanvas && this.burstCtx) {
      this.burstCanvas.width = pw;
      this.burstCanvas.height = ph;
      this.burstCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }
  }

  isDark() {
    return document.documentElement.dataset.theme === 'dark';
  }

  palette() {
    const p = PARTICLE_PALETTES[this.themeId] || PARTICLE_PALETTES.christmas;
    return this.isDark() ? p.dark : p.light;
  }

  configure(themeId, ambientEnabled) {
    const themeChanged = this.themeId !== themeId;
    this.themeId = themeId;
    this.ambientEnabled = ambientEnabled;
    if (!ambientEnabled) {
      this.unmount();
      return;
    }
    this.mount();
    if (!this.reducedMotion) {
      if (themeChanged || !this.ambient.length) {
        this.resetEntities();
        this.clearCanvas();
        this.nextAutoShowAt = Date.now() + 2600;
        this.seedAmbient();
      }
      this.startLoop();
    }
  }

  refreshColours() {
    if (!this.ambient.length) return;
    const cols = this.palette();
    for (let i = 0; i < this.ambient.length; i++) {
      this.ambient[i].color = cols[i % cols.length];
    }
  }

  shouldRun() {
    if (document.hidden || this.reducedMotion) return false;
    return this.ambientEnabled || this.bursts.length > 0 || this.rings.length > 0 || this.rockets.length > 0 || this.skyLanterns.length > 0 || !!this.flyer || this.trails.length > 0;
  }

  startLoop() {
    if (this.rafId || !this.shouldRun()) return;
    this.lastFrame = 0;
    this.rafId = window.requestAnimationFrame(this._tick);
  }

  stopLoop() {
    if (this.rafId) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  clearCanvas() {
    if (this.ctx) this.ctx.clearRect(0, 0, this.width, this.height);
    if (this.burstCtx) this.burstCtx.clearRect(0, 0, this.width, this.height);
  }

  /** Bias particles strongly into outer margins, column gaps and lower/upper open sky so they frame cards lushly. */
  pickScenicX() {
    const w = this.width || 1280;
    const r = Math.random();
    if (r < 0.36) return Math.random() * Math.max(56, w * 0.14);
    if (r < 0.72) return w - Math.random() * Math.max(56, w * 0.14);
    return Math.random() * w;
  }

  spawnAmbientParticle(randomY = false) {
    const cols = this.palette();
    const theme = getFestiveTheme(this.themeId);
    const style = theme.particleStyle;
    const h = this.height || 800;
    const rising = style === 'lanterns' || style === 'botanical' || style === 'bokeh' || style === 'embers';
    const starLike = style === 'stars' || style === 'sparkles';
    const x = this.pickScenicX();
    const y = randomY
      ? Math.random() * h
      : (starLike ? Math.random() * h : (rising ? h + 22 : -22));
    const depth = 0.65 + Math.random() * 0.75; // parallax scale
    const sizeBase = style === 'lanterns' ? (Math.random() < 0.3 ? 11 : 4.2)
      : style === 'maple' ? 8 + Math.random() * 5.5
      : style === 'petals' || style === 'bamboo' ? 6 + Math.random() * 4.5
      : style === 'snow' ? 5 + Math.random() * 6
      : style === 'bokeh' ? 8 + Math.random() * 11
      : style === 'botanical' ? (Math.random() < 0.35 ? 7.5 : 3.5)
      : 3.5 + Math.random() * 4.2;

    return {
      style,
      isLantern: style === 'lanterns' && sizeBase > 7,
      isButterfly: style === 'botanical' && sizeBase > 5.5,
      x,
      y,
      depth,
      vx: (Math.random() - 0.5) * 0.45,
      vy: starLike ? (Math.random() - 0.5) * 0.1 : (rising ? -(0.28 + Math.random() * 0.55) * depth : (0.35 + Math.random() * 0.68) * depth),
      size: sizeBase * depth,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.032,
      flip: Math.random() * Math.PI * 2,
      vflip: 0.035 + Math.random() * 0.04,
      phase: Math.random() * Math.PI * 2,
      alpha: starLike ? 0.38 + Math.random() * 0.5 : 0.36 + Math.random() * 0.42,
      color: cols[Math.floor(Math.random() * cols.length)]
    };
  }

  seedAmbient() {
    const count = this.width < 900 ? 22 : 42;
    this.ambient = [];
    for (let i = 0; i < count; i++) {
      this.ambient.push(this.spawnAmbientParticle(true));
    }
    if (this.themeId === 'mid_autumn') {
      this.skyLanterns = [];
      for (let i = 0; i < 4; i++) {
        this.spawnSkyLantern(this.pickScenicX(), this.height * (0.35 + Math.random() * 0.65));
      }
    }
  }

  /** Launch a glowing Kongming sky lantern drifting softly upward with warm amber halo. */
  spawnSkyLantern(x, y) {
    this.skyLanterns.push({
      x: x ?? this.pickScenicX(),
      y: y ?? (this.height + 24),
      vy: -(0.45 + Math.random() * 0.38),
      phase: Math.random() * Math.PI * 2,
      scale: 0.8 + Math.random() * 0.45,
      alpha: 0.88
    });
  }

  /** Launch a real rising firework rocket that bursts into a blooming chrysanthemum of sparks! */
  spawnFirework(targetX, targetY, topLayer = false) {
    const w = this.width || 1280;
    const h = this.height || 800;
    const cols = this.palette();
    const tx = targetX ?? (Math.random() < 0.5 ? 60 + Math.random() * Math.min(200, w * 0.16) : w - 60 - Math.random() * Math.min(200, w * 0.16));
    const ty = targetY ?? (90 + Math.random() * Math.min(220, h * 0.28));
    this.rockets.push({
      x: tx + (Math.random() - 0.5) * 40,
      y: h - 10,
      tx,
      ty,
      vx: (tx - (tx + (Math.random() - 0.5) * 40)) * 0.03,
      vy: -(11 + Math.random() * 3.5),
      color: cols[Math.floor(Math.random() * cols.length)],
      topLayer
    });
  }

  detonateFirework(x, y, color, topLayer) {
    const cols = this.palette();
    this.rings.push({
      x, y, r: 4, maxR: 62, life: 0, ttl: 540, color, topLayer
    });
    const spokes = 34;
    for (let i = 0; i < spokes; i++) {
      const angle = (Math.PI * 2 * i) / spokes + (Math.random() - 0.5) * 0.15;
      const speed = 2.0 + Math.random() * 4.4;
      this.bursts.push({
        style: 'sparkles',
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 2.6 + Math.random() * 3.2,
        rot: Math.random() * Math.PI * 2,
        vrot: 0.1,
        life: 0,
        ttl: 950 + Math.random() * 520,
        color: i % 3 === 0 ? cols[(cols.indexOf(color) + 1) % cols.length] : color,
        topLayer
      });
    }
  }

  /** Spawn a charming thematic sky flyer: Santa sleigh (Christmas), Perseid meteor (Aug), twilight bat (Oct). */
  spawnFlyer(kind) {
    const w = this.width || 1280;
    const fromRight = Math.random() < 0.5;
    if (kind === 'sleigh') {
      this.flyer = {
        kind: 'sleigh',
        x: fromRight ? w + 90 : -90,
        y: 84 + Math.random() * 64,
        vx: fromRight ? -2.9 : 2.9,
        phase: 0,
        dir: fromRight ? -1 : 1
      };
    } else if (kind === 'bat') {
      this.flyer = {
        kind: 'bat',
        x: fromRight ? w + 40 : -40,
        y: 80 + Math.random() * 90,
        vx: fromRight ? -4.2 : 4.2,
        phase: 0,
        dir: fromRight ? -1 : 1
      };
    } else if (kind === 'meteor') {
      this.flyer = {
        kind: 'meteor',
        x: fromRight ? w - 40 : 40,
        y: 66 + Math.random() * 90,
        vx: fromRight ? -9.5 : 9.5,
        vy: 3.1,
        life: 0,
        ttl: 520
      };
    }
  }

  /** Trigger a crisp celebration burst anchored at `anchorEl` + double-stage thematic spectacle. */
  burst(anchorEl, kind = 'save') {
    if (this.reducedMotion) return;
    this.mount();
    const rect = anchorEl?.getBoundingClientRect?.();
    const cx = rect && rect.width > 0 ? rect.left + rect.width / 2 : this.width * 0.5;
    const cy = rect && rect.height > 0 ? rect.top + rect.height / 2 : Math.min(140, this.height * 0.25);
    const cols = this.palette();
    const theme = getFestiveTheme(this.themeId);
    const count = kind === 'readiness' ? 32 : 44;

    this.rings.push({
      x: cx, y: cy, r: 8,
      maxR: kind === 'readiness' ? 68 : 92,
      life: 0, ttl: 720, color: cols[0], topLayer: true
    });
    this.rings.push({
      x: cx, y: cy, r: 4,
      maxR: kind === 'readiness' ? 44 : 60,
      life: 0, ttl: 540, color: cols[1] || cols[0], topLayer: true
    });

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.32;
      const speed = 2.2 + Math.random() * 5.6;
      this.bursts.push({
        style: theme.particleStyle,
        x: cx, y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.8,
        size: 3.4 + Math.random() * 5,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 0.2,
        flip: Math.random() * Math.PI * 2,
        vflip: 0.14,
        life: 0,
        ttl: 920 + Math.random() * 540,
        color: cols[i % cols.length],
        topLayer: true
      });
    }

    // Stage 2: thematic spectacle flourish!
    if (kind === 'spectacle' || kind === 'saveNew' || kind === 'signed') {
      this.launchSpectacle(cx, cy);
    }
    this.startLoop();
  }

  /** Launch the active theme's signature visual spectacle! */
  launchSpectacle(cx, cy) {
    if (this.reducedMotion) return;
    this.mount();
    const w = this.width || 1280;
    const h = this.height || 800;
    if (this.themeId === 'cny' || this.themeId === 'new_year') {
      this.spawnFirework(w * 0.14, h * 0.22, true);
      this.spawnFirework(w * 0.86, h * 0.20, true);
      setTimeout(() => { if (this.canvas) this.spawnFirework(w * 0.5, h * 0.18, true); }, 260);
    } else if (this.themeId === 'christmas') {
      this.spawnFlyer('sleigh');
      // Extra gentle snowglobe flurry along top band
      const cols = this.palette();
      for (let i = 0; i < 22; i++) {
        this.bursts.push({
          style: 'snow',
          x: Math.random() * w,
          y: 56 + Math.random() * 60,
          vx: (Math.random() - 0.5) * 1.8,
          vy: 0.8 + Math.random() * 2.2,
          size: 5 + Math.random() * 5.5,
          rot: Math.random() * Math.PI * 2,
          vrot: 0.05,
          life: 0,
          ttl: 1400 + Math.random() * 600,
          color: cols[i % cols.length],
          topLayer: true
        });
      }
    } else if (this.themeId === 'mid_autumn') {
      this.spawnSkyLantern(cx ? cx - 28 : w * 0.15, cy ?? h - 20);
      this.spawnSkyLantern(cx ?? w * 0.5, (cy ?? h - 20) + 18);
      this.spawnSkyLantern(cx ? cx + 32 : w * 0.85, (cy ?? h - 20) + 8);
    } else if (this.themeId === 'starry_summer') {
      this.spawnFlyer('meteor');
      setTimeout(() => { if (this.canvas) this.spawnFlyer('meteor'); }, 420);
    } else if (this.themeId === 'halloween') {
      this.spawnFlyer('bat');
    } else {
      // Petal / leaf / wave gust across top corners
      const cols = this.palette();
      const style = getFestiveTheme(this.themeId).particleStyle;
      for (let i = 0; i < 24; i++) {
        const left = i % 2 === 0;
        this.bursts.push({
          style,
          x: left ? 20 : w - 20,
          y: 70 + Math.random() * 140,
          vx: (left ? 1 : -1) * (2.2 + Math.random() * 3.8),
          vy: -0.8 + Math.random() * 2.2,
          size: 5 + Math.random() * 5,
          rot: Math.random() * Math.PI * 2,
          vrot: 0.12,
          flip: Math.random() * Math.PI,
          vflip: 0.15,
          life: 0,
          ttl: 1200 + Math.random() * 500,
          color: cols[i % cols.length],
          topLayer: true
        });
      }
    }
    this.startLoop();
  }

  tick(ts) {
    this.rafId = 0;
    if (!this.shouldRun()) return;
    if (this.lastFrame && ts - this.lastFrame < 32) {
      this.rafId = window.requestAnimationFrame(this._tick);
      return;
    }
    const dt = this.lastFrame ? Math.min(50, ts - this.lastFrame) : 33;
    const step = dt / 16.67;
    this.lastFrame = ts;

    const ctx = this.ctx;
    const bctx = this.burstCtx || ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);
    if (this.burstCtx) this.burstCtx.clearRect(0, 0, this.width, this.height);

    // 1. Ambient parallax particles (background canvas behind clinical cards)
    if (this.ambientEnabled) {
      for (let i = 0; i < this.ambient.length; i++) {
        const p = this.ambient[i];
        p.phase += 0.028 * step;
        p.flip += p.vflip * step;
        const sway = Math.sin(p.phase) * (p.isButterfly ? 1.15 : 0.38) * p.depth;
        if (this.pointer.active) {
          const dx = p.x - this.pointer.x;
          const dy = p.y - this.pointer.y;
          const d2 = dx * dx + dy * dy;
          if (d2 > 1 && d2 < 14000) {
            const d = Math.sqrt(d2);
            const f = (1 - d / 118) * 0.72;
            p.vx += (dx / d) * f * step;
            p.vy += (dy / d) * f * 0.45 * step;
          }
        }
        p.vx *= 0.96;
        p.x += (p.vx + sway) * step;
        p.y += p.vy * step;
        p.rot += p.vrot * step;

        if (p.y < -32 || p.y > this.height + 32 || p.x < -42 || p.x > this.width + 42) {
          this.ambient[i] = this.spawnAmbientParticle(false);
          continue;
        }
        const twinkle = (p.style === 'stars' || p.style === 'sparkles' || p.style === 'embers')
          ? 0.42 + 0.58 * Math.abs(Math.sin(p.phase * 1.5))
          : 1;
        this.drawShape(ctx, p, p.alpha * twinkle);
      }

      // Periodic autonomous scenic delights in Full mode
      const now = Date.now();
      if (now >= this.nextAutoShowAt) {
        if (this.themeId === 'cny' || this.themeId === 'new_year') {
          this.spawnFirework(null, null, false);
          this.nextAutoShowAt = now + 5200 + Math.random() * 4500;
        } else if (this.themeId === 'christmas' && !this.flyer) {
          this.spawnFlyer('sleigh');
          this.nextAutoShowAt = now + 18000 + Math.random() * 10000;
        } else if (this.themeId === 'starry_summer' && !this.flyer) {
          this.spawnFlyer('meteor');
          this.nextAutoShowAt = now + 5500 + Math.random() * 4500;
        } else if (this.themeId === 'halloween' && !this.flyer) {
          this.spawnFlyer('bat');
          this.nextAutoShowAt = now + 11000 + Math.random() * 7000;
        } else if (this.themeId === 'mid_autumn' && this.skyLanterns.length < 6) {
          this.spawnSkyLantern();
          this.nextAutoShowAt = now + 4500 + Math.random() * 3500;
        } else {
          this.nextAutoShowAt = now + 9000;
        }
      }
    }

    // 2. Floating Kongming sky lanterns (Mid-Autumn)
    for (let i = this.skyLanterns.length - 1; i >= 0; i--) {
      const l = this.skyLanterns[i];
      l.phase += 0.025 * step;
      l.y += l.vy * step;
      l.x += Math.sin(l.phase) * 0.35 * step;
      if (l.y < -48) { this.skyLanterns.splice(i, 1); continue; }
      this.drawSkyLantern(ctx, l);
    }

    // 3. Rising firework rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      const targetCtx = r.topLayer ? bctx : ctx;
      r.x += r.vx * step;
      r.y += r.vy * step;
      r.vy *= 0.985;
      targetCtx.save();
      targetCtx.strokeStyle = r.color;
      targetCtx.globalAlpha = 0.85;
      targetCtx.lineWidth = 2.2;
      targetCtx.lineCap = 'round';
      targetCtx.beginPath();
      targetCtx.moveTo(r.x, r.y);
      targetCtx.lineTo(r.x - r.vx * 3, r.y - r.vy * 2.4);
      targetCtx.stroke();
      targetCtx.restore();
      if (r.y <= r.ty || r.vy > -1.5) {
        this.detonateFirework(r.x, r.y, r.color, r.topLayer);
        this.rockets.splice(i, 1);
      }
    }

    // 4. Special sky flyer (Santa sleigh / shooting meteor / twilight bat)
    if (this.flyer) {
      const f = this.flyer;
      f.phase = (f.phase || 0) + 0.14 * step;
      f.x += f.vx * step;
      if (f.kind === 'meteor') {
        f.life += dt;
        f.y += f.vy * step;
        const a = Math.max(0, 1 - f.life / f.ttl) * 0.9;
        bctx.save();
        const grad = bctx.createLinearGradient(f.x, f.y, f.x - f.vx * 8, f.y - f.vy * 8);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.3, this.palette()[0]);
        grad.addColorStop(1, 'transparent');
        bctx.globalAlpha = a;
        bctx.strokeStyle = grad;
        bctx.lineWidth = 2.4;
        bctx.lineCap = 'round';
        bctx.beginPath();
        bctx.moveTo(f.x, f.y);
        bctx.lineTo(f.x - f.vx * 8, f.y - f.vy * 8);
        bctx.stroke();
        bctx.restore();
        if (f.life >= f.ttl) this.flyer = null;
      } else {
        const yBob = Math.sin(f.phase * 0.5) * 6;
        this.drawFlyer(bctx, f, f.y + yBob);
        if (f.x < -140 || f.x > this.width + 140) this.flyer = null;
      }
    }

    // 5. Subtle cursor sparkle trail (background canvas so it never disturbs text reading)
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const tr = this.trails[i];
      tr.life += dt;
      if (tr.life >= tr.ttl) { this.trails.splice(i, 1); continue; }
      tr.x += tr.vx * step;
      tr.y += tr.vy * step;
      const a = (1 - tr.life / tr.ttl) * 0.55;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = tr.color;
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, tr.size * (1 - tr.life / tr.ttl * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 6. Celebration halo rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.ttl) { this.rings.splice(i, 1); continue; }
      const t = r.life / r.ttl;
      const ease = 1 - Math.pow(1 - t, 3);
      const targetCtx = r.topLayer ? bctx : ctx;
      targetCtx.save();
      targetCtx.globalAlpha = (1 - t) * 0.55;
      targetCtx.strokeStyle = r.color;
      targetCtx.lineWidth = 2.4 * (1 - t) + 0.6;
      targetCtx.beginPath();
      targetCtx.arc(r.x, r.y, r.r + (r.maxR - r.r) * ease, 0, Math.PI * 2);
      targetCtx.stroke();
      targetCtx.restore();
    }

    // 7. Celebration burst & firework particles
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life += dt;
      if (b.life >= b.ttl) { this.bursts.splice(i, 1); continue; }
      b.vy += 0.095 * step;
      b.vx *= 0.965;
      b.vy *= 0.975;
      b.x += b.vx * step;
      b.y += b.vy * step;
      b.rot += b.vrot * step;
      if (b.vflip) b.flip = (b.flip || 0) + b.vflip * step;
      const alpha = Math.max(0, 1 - b.life / b.ttl) * 0.92;
      this.drawShape(b.topLayer ? bctx : ctx, b, alpha);
    }

    if (this.shouldRun()) {
      this.rafId = window.requestAnimationFrame(this._tick);
    } else if (!this.ambientEnabled) {
      this.clearCanvas();
    }
  }

  drawSkyLantern(ctx, l) {
    const s = 13 * l.scale;
    ctx.save();
    ctx.translate(l.x, l.y);
    const flicker = 0.85 + 0.15 * Math.sin(l.phase * 3.1);
    const glow = ctx.createRadialGradient(0, s * 0.2, 2, 0, 0, s * 2.2);
    glow.addColorStop(0, `rgba(255, 206, 102, ${0.42 * flicker})`);
    glow.addColorStop(1, 'rgba(255, 180, 60, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, s * 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = l.alpha;
    ctx.fillStyle = this.isDark() ? '#f7b955' : '#e08b2c';
    ctx.beginPath();
    ctx.moveTo(-s * 0.65, -s * 0.7);
    ctx.quadraticCurveTo(0, -s * 1.05, s * 0.65, -s * 0.7);
    ctx.lineTo(s * 0.44, s * 0.72);
    ctx.lineTo(-s * 0.44, s * 0.72);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fff5cc';
    ctx.beginPath();
    ctx.arc(0, s * 0.56, s * 0.24 * flicker, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawFlyer(ctx, f, y) {
    ctx.save();
    ctx.translate(f.x, y);
    ctx.scale(f.dir, 1);
    const col = this.palette()[0];
    ctx.fillStyle = col;
    ctx.strokeStyle = col;
    if (f.kind === 'sleigh') {
      ctx.globalAlpha = 0.68;
      // Glowing gold stardust trail
      ctx.fillStyle = this.palette()[1] || col;
      for (let i = 0; i < 4; i++) {
        ctx.globalAlpha = 0.45 - i * 0.09;
        ctx.beginPath();
        ctx.arc(-28 - i * 10, Math.sin(f.phase + i) * 3, 2.2 - i * 0.35, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 0.72;
      ctx.fillStyle = col;
      // Miniature sleigh silhouette
      ctx.beginPath();
      ctx.moveTo(-18, 4);
      ctx.quadraticCurveTo(-4, 6, 4, 2);
      ctx.lineTo(2, -4);
      ctx.lineTo(-14, -4);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-20, 7);
      ctx.quadraticCurveTo(-6, 9, 8, 5);
      ctx.stroke();
      // Reins + two bounding reindeer silhouettes
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(4, -1);
      ctx.lineTo(34, -2);
      ctx.stroke();
      for (const rx of [18, 34]) {
        const leap = Math.sin(f.phase * 1.4 + rx) * 2.5;
        ctx.beginPath();
        ctx.ellipse(rx, leap, 5.5, 2.4, -0.15, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(rx + 5, leap - 3, 2, 0, Math.PI * 2);
        ctx.fill();
      }
      // Rudolph glow nose
      ctx.fillStyle = '#e04248';
      ctx.beginPath();
      ctx.arc(41.5, Math.sin(f.phase * 1.4 + 34) * 2.5 - 3, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (f.kind === 'bat') {
      ctx.globalAlpha = 0.6;
      const flap = Math.sin(f.phase * 2.2) * 5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(-8, -8 + flap, -15, -2 + flap);
      ctx.quadraticCurveTo(-8, 2, -3, 3);
      ctx.lineTo(0, 5);
      ctx.lineTo(3, 3);
      ctx.quadraticCurveTo(8, 2, 15, -2 + flap);
      ctx.quadraticCurveTo(8, -8 + flap, 0, 0);
      ctx.fill();
    }
    ctx.restore();
  }

  drawShape(ctx, p, alpha) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    if (p.flip !== undefined && (p.style === 'petals' || p.style === 'maple' || p.style === 'wisteria')) {
      ctx.scale(1, 0.38 + 0.62 * Math.abs(Math.cos(p.flip)));
    }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color;
    ctx.strokeStyle = p.color;
    const s = p.size;

    switch (p.style) {
      case 'snow':
        // True 6-arm dendrite crystal snowflake with delicate V-branches
        ctx.lineWidth = Math.max(0.9, s * 0.14);
        ctx.lineCap = 'round';
        for (let k = 0; k < 6; k++) {
          ctx.rotate(Math.PI / 3);
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(s, 0);
          ctx.moveTo(s * 0.62, 0);
          ctx.lineTo(s * 0.84, -s * 0.24);
          ctx.moveTo(s * 0.62, 0);
          ctx.lineTo(s * 0.84, s * 0.24);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.18, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'lanterns':
        if (p.isLantern) {
          ctx.rotate(-p.rot * 0.85);
          ctx.globalAlpha = alpha * 0.28;
          ctx.beginPath();
          ctx.arc(0, 0, s * 1.15, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.ellipse(0, 0, s * 0.56, s * 0.68, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          ctx.moveTo(0, s * 0.68);
          ctx.lineTo(0, s * 1.25);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(0, -s);
          ctx.lineTo(s * 0.72, 0);
          ctx.lineTo(0, s);
          ctx.lineTo(-s * 0.72, 0);
          ctx.closePath();
          ctx.fill();
        }
        break;
      case 'petals':
      case 'wisteria':
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.bezierCurveTo(s * 0.95, -s * 0.4, s * 0.72, s * 0.85, 0, s);
        ctx.bezierCurveTo(-s * 0.72, s * 0.85, -s * 0.95, -s * 0.4, 0, -s);
        ctx.fill();
        break;
      case 'bamboo':
        ctx.beginPath();
        ctx.ellipse(0, 0, s * 1.25, s * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();
        break;
      case 'bokeh':
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.85, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.28;
        ctx.fill();
        break;
      case 'stars':
      case 'sparkles':
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          ctx.lineTo(Math.cos(a) * s, Math.sin(a) * s);
          ctx.lineTo(Math.cos(a + Math.PI / 4) * s * 0.3, Math.sin(a + Math.PI / 4) * s * 0.3);
        }
        ctx.closePath();
        ctx.fill();
        break;
      case 'osmanthus':
        for (let k = 0; k < 4; k++) {
          ctx.rotate(Math.PI / 2);
          ctx.beginPath();
          ctx.ellipse(s * 0.48, 0, s * 0.46, s * 0.28, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      case 'maple':
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.34, -s * 0.3);
        ctx.lineTo(s * 0.96, -s * 0.25);
        ctx.lineTo(s * 0.48, s * 0.22);
        ctx.lineTo(s * 0.65, s * 0.88);
        ctx.lineTo(0, s * 0.56);
        ctx.lineTo(-s * 0.65, s * 0.88);
        ctx.lineTo(-s * 0.48, s * 0.22);
        ctx.lineTo(-s * 0.96, -s * 0.25);
        ctx.lineTo(-s * 0.34, -s * 0.3);
        ctx.closePath();
        ctx.fill();
        break;
      case 'botanical':
        if (p.isButterfly) {
          const wing = 0.35 + 0.65 * Math.abs(Math.sin(p.phase * 4.2));
          ctx.rotate(-p.rot * 0.7);
          ctx.beginPath();
          ctx.ellipse(-s * 0.5 * wing, -s * 0.2, s * 0.6 * wing, s * 0.45, -0.4, 0, Math.PI * 2);
          ctx.ellipse(s * 0.5 * wing, -s * 0.2, s * 0.6 * wing, s * 0.45, 0.4, 0, Math.PI * 2);
          ctx.ellipse(-s * 0.36 * wing, s * 0.32, s * 0.4 * wing, s * 0.32, 0.3, 0, Math.PI * 2);
          ctx.ellipse(s * 0.36 * wing, s * 0.32, s * 0.4 * wing, s * 0.32, -0.3, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, s * 0.58, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      case 'embers':
      default:
        ctx.globalAlpha = alpha * 0.32;
        ctx.beginPath();
        ctx.arc(0, 0, s * 1.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.55, 0, Math.PI * 2);
        ctx.fill();
        break;
    }
    ctx.restore();
  }
}

// ---------- Singleton Runtime Controller ----------

const engine = new FestiveCanvasEngine();
let popoverOpen = false;
let currentState = { mode: 'off', theme: 'auto', toasts: true };
let onChangeCallback = null;
let docClickBound = false;
let charmCount = 0;
let toastTimer = 0;

function getElements() {
  return {
    logo: document.querySelector('.brand svg.logo'),
    garland: document.getElementById('festive-garland'),
    report: document.getElementById('report'),
    statusbar: document.querySelector('footer.statusbar'),
    statusSave: document.getElementById('status-save'),
    popover: document.getElementById('festive-popover'),
    topBtn: document.getElementById('btn-festive'),
    menuBtn: document.getElementById('btn-festive-menu'),
    toast: document.getElementById('toast')
  };
}

function showCharmToast(message) {
  const { toast } = getElements();
  if (!toast || !message) return;
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
}

function syncWatermark(themeId, mode, date) {
  const { report } = getElements();
  if (!report) return;
  let wm = document.getElementById('festive-watermark');
  if (mode === 'off') {
    wm?.remove();
    return;
  }
  if (!wm) {
    wm = document.createElement('div');
    wm.id = 'festive-watermark';
    wm.className = 'festive-watermark';
    wm.setAttribute('aria-hidden', 'true');
    report.appendChild(wm);
  }
  wm.innerHTML = watermarkMarkup(themeId, date);
}

function syncHorizon(themeId, mode) {
  let hz = document.getElementById('festive-horizon');
  if (mode !== 'full') {
    hz?.remove();
    return;
  }
  if (!hz) {
    hz = document.createElement('div');
    hz.id = 'festive-horizon';
    hz.className = 'festive-horizon';
    hz.setAttribute('aria-hidden', 'true');
    document.body.appendChild(hz);
  }
  hz.innerHTML = horizonMarkup(themeId);
}

function syncCharm(theme, mode) {
  const { statusbar, statusSave } = getElements();
  let btn = document.getElementById('festive-charm');
  if (mode !== 'full' || !statusbar) {
    btn?.remove();
    return;
  }
  if (!btn) {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'festive-charm';
    btn.className = 'festive-charm';
    btn.addEventListener('click', () => {
      charmCount += 1;
      const active = getFestiveTheme(currentState.theme);
      engine.burst(btn, 'spectacle');
      showCharmToast(nextCharmFortune(active.id, charmCount - 1));
    });
    if (statusSave && statusSave.parentNode === statusbar) statusbar.insertBefore(btn, statusSave);
    else statusbar.appendChild(btn);
  }
  const label = theme.charm?.label || 'Play spectacle';
  btn.title = `${label} — click for a festive animation & pathology fortune`;
  btn.innerHTML = `${miniIconSvg(theme.id, 'festive-charm-icon', 15)}<span>${label}</span>`;
}

/** Apply all visual Festive Mode layers to the live DOM. */
export function applyFestiveVisuals(prefs, { date = new Date() } = {}) {
  currentState = { ...prefs };
  const resolved = getFestiveTheme(prefs.theme, date);
  const root = document.documentElement;
  const { logo, garland, topBtn, menuBtn } = getElements();

  if (prefs.mode === 'off') {
    delete root.dataset.festive;
    delete root.dataset.festiveMode;
    if (logo) logo.innerHTML = DEFAULT_LOGO_INNER;
    if (garland) { garland.innerHTML = ''; garland.hidden = true; }
    syncWatermark(resolved.id, 'off', date);
    syncHorizon(resolved.id, 'off');
    syncCharm(resolved, 'off');
    engine.configure(resolved.id, false);
  } else {
    root.dataset.festive = resolved.id;
    root.dataset.festiveMode = prefs.mode;
    if (logo) logo.innerHTML = emblemMarkup(resolved.id, date);
    if (garland) {
      garland.innerHTML = garlandMarkup(resolved.id, prefs.mode, date);
      garland.hidden = false;
    }
    syncWatermark(resolved.id, prefs.mode, date);
    syncHorizon(resolved.id, prefs.mode);
    syncCharm(resolved, prefs.mode);
    engine.configure(resolved.id, prefs.mode === 'full');
  }

  if (topBtn) {
    topBtn.classList.toggle('is-active', prefs.mode !== 'off');
    topBtn.setAttribute('aria-pressed', String(prefs.mode !== 'off'));
    topBtn.title = prefs.mode === 'off'
      ? 'Festive mode (Off) — seasonal themes'
      : `Festive mode: ${resolved.name} (${prefs.mode === 'subtle' ? 'Subtle' : 'Full'})`;
  }
  if (menuBtn) {
    menuBtn.textContent = prefs.mode === 'off'
      ? 'Festive mode…'
      : `Festive: ${resolved.shortName}…`;
  }
  if (popoverOpen) renderPopover(date);
}

/** Called when Light/Dark theme toggles so canvas particle colours refresh immediately. */
export function notifyColorSchemeChange() {
  engine.refreshColours();
}

/** Fire a celebration burst if Festive Mode is `full` (ignored cleanly when `off` or `subtle`). */
export function triggerCelebration(anchorEl, kind = 'save') {
  if (currentState.mode !== 'full') return;
  engine.burst(anchorEl, kind);
}

// ---------- Visual Popover ----------

function closePopover() {
  const { popover, topBtn } = getElements();
  popoverOpen = false;
  if (popover) popover.hidden = true;
  if (topBtn) topBtn.setAttribute('aria-expanded', 'false');
}

function bindGlobalDismiss() {
  if (docClickBound) return;
  docClickBound = true;
  const { popover } = getElements();
  popover?.addEventListener('click', (e) => e.stopPropagation());
  document.addEventListener('click', (e) => {
    if (!popoverOpen) return;
    const pop = document.getElementById('festive-popover');
    const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
    if ((pop && path.includes(pop)) || e.target?.closest?.('#festive-popover, #btn-festive, #btn-festive-menu')) return;
    closePopover();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && popoverOpen) closePopover();
  });
}

function emitUpdate(patch) {
  const next = { ...currentState, ...patch };
  currentState = next;
  if (onChangeCallback) onChangeCallback(next);
  else applyFestiveVisuals(next);
}

function renderPopover(date = new Date()) {
  const { popover } = getElements();
  if (!popover) return;
  const autoId = resolveAutoTheme(date);
  const autoTheme = getFestiveTheme(autoId, date);
  const activeTheme = getFestiveTheme(currentState.theme, date);
  const isAuto = currentState.theme === 'auto';

  popover.innerHTML = '';

  // Header
  const head = document.createElement('div');
  head.className = 'festive-pop-head';
  const titleWrap = document.createElement('div');
  titleWrap.className = 'festive-pop-titles';
  const title = document.createElement('h3');
  title.className = 'festive-pop-title';
  title.textContent = 'Festive mode';
  const badge = document.createElement('p');
  badge.className = 'festive-pop-occasion';
  badge.textContent = currentState.mode === 'off'
    ? `Off · Next up: ${occasionLabel(autoId, date)}`
    : occasionLabel(activeTheme.id, date);
  titleWrap.append(title, badge);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn ghost small';
  closeBtn.textContent = 'Close';
  closeBtn.addEventListener('click', closePopover);
  head.append(titleWrap, closeBtn);

  // Intensity dial (Off / Subtle / Full)
  const dialGroup = document.createElement('div');
  dialGroup.className = 'festive-dial';
  dialGroup.setAttribute('role', 'group');
  dialGroup.setAttribute('aria-label', 'Festive intensity');
  const modeMeta = {
    off: { label: 'Off', desc: 'Standard clinical look' },
    subtle: { label: 'Subtle', desc: 'Seasonal palette & emblem only' },
    full: { label: 'Full', desc: 'Garlands, horizons, fireworks, particles & charm' }
  };
  for (const m of FESTIVE_MODES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'festive-dial-btn';
    btn.dataset.mode = m;
    btn.setAttribute('aria-pressed', String(currentState.mode === m));
    btn.title = modeMeta[m].desc;
    btn.textContent = modeMeta[m].label;
    btn.addEventListener('click', () => emitUpdate({ mode: m }));
    dialGroup.appendChild(btn);
  }

  // Auto calendar toggle row
  const autoRow = document.createElement('div');
  autoRow.className = 'festive-auto-row';
  const autoBtn = document.createElement('button');
  autoBtn.type = 'button';
  autoBtn.className = `festive-auto-btn${isAuto ? ' is-selected' : ''}`;
  autoBtn.setAttribute('aria-pressed', String(isAuto));
  autoBtn.innerHTML = `<span class="festive-auto-label">Auto calendar</span><span class="festive-auto-sub">Today: ${autoTheme.name}</span>`;
  autoBtn.addEventListener('click', () => {
    emitUpdate({ theme: 'auto', mode: currentState.mode === 'off' ? 'full' : currentState.mode });
  });
  autoRow.appendChild(autoBtn);

  // 12-theme luminous visual swatch grid
  const grid = document.createElement('div');
  grid.className = 'festive-grid';
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Seasonal themes');
  for (const t of FESTIVE_THEMES) {
    const selected = !isAuto && currentState.theme === t.id;
    const isTodayAuto = isAuto && autoId === t.id;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `festive-card${selected ? ' is-selected' : ''}${isTodayAuto ? ' is-auto-active' : ''}`;
    card.dataset.themeId = t.id;
    card.setAttribute('aria-pressed', String(selected || isTodayAuto));
    card.title = `${t.name} (${t.windowLabel}) — ${t.tagline}`;
    card.innerHTML =
      `<span class="festive-card-banner" style="background:${t.previewGrad}"></span>` +
      `<span class="festive-card-body">` +
      `<span class="festive-card-top">` +
      `<span class="festive-swatch" style="background:linear-gradient(135deg, ${t.swatches[0]} 55%, ${t.swatches[1]} 55%)"></span>` +
      miniIconSvg(t.id) +
      `</span>` +
      `<span class="festive-card-name">${t.shortName}</span>` +
      `<span class="festive-card-win">${t.windowLabel}</span>` +
      `</span>`;
    card.addEventListener('click', () => {
      emitUpdate({ theme: t.id, mode: currentState.mode === 'off' ? 'full' : currentState.mode });
    });
    grid.appendChild(card);
  }

  // Footer: Playful toasts toggle + Launch spectacle
  const foot = document.createElement('div');
  foot.className = 'festive-pop-foot';
  const toastLabel = document.createElement('label');
  toastLabel.className = 'check festive-toast-check';
  toastLabel.title = 'Adds subtle pathology-themed seasonal quips to Copy/Save notifications only — never modifies report text';
  const toastInput = document.createElement('input');
  toastInput.type = 'checkbox';
  toastInput.id = 'festive-toasts-toggle';
  toastInput.checked = !!currentState.toasts;
  toastInput.addEventListener('change', () => emitUpdate({ toasts: toastInput.checked }));
  toastLabel.append(toastInput, document.createTextNode(' Playful seasonal toasts'));

  const burstBtn = document.createElement('button');
  burstBtn.type = 'button';
  burstBtn.className = 'btn primary small festive-burst-btn';
  burstBtn.id = 'btn-festive-burst';
  burstBtn.textContent = activeTheme.charm?.label || 'Launch spectacle';
  burstBtn.disabled = currentState.mode !== 'full';
  burstBtn.title = currentState.mode === 'full'
    ? 'Trigger this theme’s signature festive spectacle'
    : 'Switch to Full mode to launch spectacles';
  burstBtn.addEventListener('click', () => {
    charmCount += 1;
    triggerCelebration(burstBtn, 'spectacle');
    showCharmToast(nextCharmFortune(activeTheme.id, charmCount - 1));
  });

  foot.append(toastLabel, burstBtn);

  const note = document.createElement('p');
  note.className = 'festive-pop-note';
  note.textContent = 'Visual entertainment only — never alters report text, LIS copy, Google Docs or printing.';

  popover.append(head, dialGroup, autoRow, grid, foot, note);
}

/** Open or toggle the anchored Festive Mode popover. */
export function toggleFestivePopover(prefs, onChange, { forceOpen = false } = {}) {
  onChangeCallback = onChange;
  currentState = { ...prefs };
  bindGlobalDismiss();
  const { popover, topBtn } = getElements();
  if (!popover) return;
  if (popoverOpen && !forceOpen) {
    closePopover();
    return;
  }
  popoverOpen = true;
  renderPopover();
  popover.hidden = false;
  if (topBtn) topBtn.setAttribute('aria-expanded', 'true');
  popover.querySelector('.festive-dial-btn[aria-pressed="true"]')?.focus?.();
}

export { closePopover as closeFestivePopover };
