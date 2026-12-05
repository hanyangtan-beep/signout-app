/**
 * Festive / Seasonal Mode — pure calendar, theme catalogue and preference helpers.
 *
 * Kept DOM-free so unit tests run directly in Node and `src/app.js` can resolve the active theme
 * synchronously on boot (zero FOUC) while lazy-loading the visual runtime (`src/festive.js`) only
 * when Festive Mode is active or opened.
 *
 * Storage contract: single `signout.festive` key in `localStorage` (preserved `signout.*` namespace).
 * Clinical contract: purely presentational UI state — never modifies generated report prose,
 * `Copy for LIS` payloads, Google Docs exports, `case_json`, or print output.
 */

export const FESTIVE_STORAGE_KEY = 'signout.festive';
export const FESTIVE_MODES = /** @type {const} */ (['off', 'subtle', 'full']);

/**
 * Hong Kong Observatory lunar festival dates (2025–2035), YYYY-MM-DD in local Hong Kong calendar.
 * - `cny`: Lunar 1/1 (Lunar New Year Day 1; window runs -5d through +14d Lantern Festival)
 * - `dragonBoat`: Lunar 5/5 (Tuen Ng / Dragon Boat Festival; window runs -7d through +7d)
 * - `midAutumn`: Lunar 8/15 (Mid-Autumn Festival; window runs -10d through +4d)
 */
export const LUNAR_FESTIVALS = {
  2025: { cny: '2025-01-29', dragonBoat: '2025-05-31', midAutumn: '2025-10-06' },
  2026: { cny: '2026-02-17', dragonBoat: '2026-06-19', midAutumn: '2026-09-25' },
  2027: { cny: '2027-02-06', dragonBoat: '2027-06-09', midAutumn: '2027-09-15' },
  2028: { cny: '2028-01-26', dragonBoat: '2028-05-28', midAutumn: '2028-10-03' },
  2029: { cny: '2029-02-13', dragonBoat: '2029-06-16', midAutumn: '2029-09-22' },
  2030: { cny: '2030-02-03', dragonBoat: '2030-06-05', midAutumn: '2030-09-12' },
  2031: { cny: '2031-01-23', dragonBoat: '2031-06-24', midAutumn: '2031-10-01' },
  2032: { cny: '2032-02-11', dragonBoat: '2032-06-12', midAutumn: '2032-09-19' },
  2033: { cny: '2033-01-31', dragonBoat: '2033-06-01', midAutumn: '2033-09-08' },
  2034: { cny: '2034-02-19', dragonBoat: '2034-06-20', midAutumn: '2034-09-27' },
  2035: { cny: '2035-02-08', dragonBoat: '2035-06-10', midAutumn: '2035-09-16' }
};

const ZODIAC_ANIMALS = [
  'Monkey', 'Rooster', 'Dog', 'Pig', 'Rat', 'Ox',
  'Tiger', 'Rabbit', 'Dragon', 'Snake', 'Horse', 'Goat'
];

/** Chinese zodiac animal for a Gregorian Lunar New Year (e.g. 2026 -> Horse). */
export function zodiacForYear(year) {
  const y = Number(year);
  if (!Number.isFinite(y)) return 'Horse';
  return ZODIAC_ANIMALS[((Math.trunc(y) % 12) + 12) % 12];
}

/**
 * All 12 monthly / seasonal themes in calendar order.
 * Swatches are sRGB hex previews for the swatch picker cards (live UI uses OKLCH tokens in styles.css).
 */
export const FESTIVE_THEMES = [
  {
    id: 'new_year',
    month: 1,
    name: 'Winter Toboggan',
    shortName: 'Winter Toboggan',
    windowLabel: 'Jan',
    tagline: 'Watercolour snowy hills, mischievous snowmen, red toboggan and cobalt winter skies',
    swatches: ['#2b5499', '#d1382e', '#f8f5ef', '#1b2238'],
    previewGrad: 'linear-gradient(125deg, #244a8c 0%, #5b89cc 48%, #e8893a 76%, #cf342b 100%)',
    particleStyle: 'watercolour_snow',
    burstStyle: 'toboggan',
    charm: {
      label: 'Go sledding',
      fortunes: [
        'It’s a magical world, old buddy — let’s go reporting.',
        'There’s treasure everywhere… mostly hiding on level 3.',
        'Clear margins build character — though a straightforward benign polyp is nice too.',
        'Days are just packed — let’s zip right down this winter tray.'
      ]
    },
    toasts: {
      copyLis: ['It’s a magical world, old buddy — copied cleanly.', 'Down the snow hill and straight into the LIS.'],
      save: ['Clear margins build character — saved cleanly.', 'Another snowy case tucked safely into Drive.'],
      saveNew: ['Days are just packed — onward to the next slide.', 'Back up the hill — next case ready.'],
      signed: ['Signed cleanly — let’s go exploring the next tray.']
    }
  },
  {
    id: 'cny',
    month: 2,
    name: 'Lunar New Year',
    shortName: 'Lunar New Year',
    windowLabel: 'Lunar 1/1–15',
    tagline: 'Imperial cinnabar, glowing silk lanterns, Fai Chun and harbour fireworks',
    swatches: ['#a62c24', '#d9a441', '#fbf5eb', '#2a1816'],
    previewGrad: 'linear-gradient(125deg, #8f1d18 0%, #c9382b 58%, #ebb84b 100%)',
    particleStyle: 'lanterns',
    burstStyle: 'laisee',
    charm: {
      label: 'Open Lai See',
      fortunes: [
        'Lai See blessing: every resection margin clear by >5 mm.',
        'Kung Hei Fat Choy — may your IHC controls stain crisp on the first run.',
        'Auspicious bench fortune: zero surprise frozen sections at 4:55 pm.',
        'Gold-ribbon wish: clean sections, well-fixed blocks and harmonious sign-out.'
      ]
    },
    toasts: {
      copyLis: ['Kung Hei Fat Choy — clear margins ahead.', 'Auspicious report — ready for the LIS.'],
      save: ['Auspicious sign-out — smooth turnaround ahead.', 'Prosperous tray — saved cleanly.'],
      saveNew: ['Kung Hei Fat Choy — next auspicious case ready.', 'Gold-trimmed sign-out — onward to the next case.'],
      signed: ['Auspicious sign-out — may every margin be clear.']
    }
  },
  {
    id: 'spring_blossom',
    month: 3,
    name: 'Bauhinia & Sakura',
    shortName: 'Spring Blossom',
    windowLabel: 'Late Feb – Mar',
    tagline: 'H&E eosin blossoms, flowering corner boughs and 3D fluttering petals',
    swatches: ['#8c3766', '#e089a9', '#fbf4f7', '#291b25'],
    previewGrad: 'linear-gradient(125deg, #7a2c57 0%, #c76291 58%, #f4b7cf 100%)',
    particleStyle: 'petals',
    burstStyle: 'blossom',
    charm: {
      label: 'Shake blossoms',
      fortunes: [
        'Spring petal gust: balanced eosin pink and crisp haematoxylin nuclei.',
        'Bauhinia in full bloom — may every polyp have a clean stalk margin.',
        'Gentle March breeze across the bench — smooth sailing through the tray.'
      ]
    },
    toasts: {
      copyLis: ['H&E-tinted spring — rosy eosin, crisp nuclei.', 'In full bloom — copied cleanly.'],
      save: ['Spring blossoms and clear sections.', 'Nicely pressed and saved.'],
      saveNew: ['Fresh petals, next slide ready.', 'Spring pace — on to the next case.'],
      signed: ['Signed in full spring bloom.']
    }
  },
  {
    id: 'easter_spring',
    month: 4,
    name: 'Spring Botanical',
    shortName: 'Botanical',
    windowLabel: 'Apr',
    tagline: 'Herbarium meadow border, sage fern and fluttering spring butterflies',
    swatches: ['#2e6a4e', '#76b5c5', '#f5faf6', '#1b2722'],
    previewGrad: 'linear-gradient(125deg, #255941 0%, #489477 56%, #9cd4db 100%)',
    particleStyle: 'botanical',
    burstStyle: 'meadow',
    charm: {
      label: 'Flutter meadow',
      fortunes: [
        'Botanical fortune: crisp PAS-positive basement membranes and calm mucosa.',
        'Spring butterflies across the meadow — zero fixation artefacts today.',
        'Fresh herbarium note: everything neatly oriented and cut on plane.'
      ]
    },
    toasts: {
      copyLis: ['Spring fresh — well-fixed and neatly sectioned.', 'Clean as a fresh-cut H&E ribbon.'],
      save: ['Catalogued cleanly in the herbarium.', 'Spring tidy — saved to Drive.'],
      saveNew: ['Fresh shoot — next case ready.', 'Meadow breeze — onward to the next case.'],
      signed: ['Cleanly signed this spring.']
    }
  },
  {
    id: 'wisteria',
    month: 5,
    name: 'Wisteria Bloom',
    shortName: 'Wisteria',
    windowLabel: 'May',
    tagline: 'Haematoxylin violet drapes, cascading lilac trellises and spring dew',
    swatches: ['#5b3e8c', '#b794e6', '#f7f5fc', '#211b30'],
    previewGrad: 'linear-gradient(125deg, #4b3078 0%, #7f5dc2 58%, #cfb8f5 100%)',
    particleStyle: 'wisteria',
    burstStyle: 'wisteria',
    charm: {
      label: 'Cascade petals',
      fortunes: [
        'Haematoxylin serenity: calm chromatin, inconspicuous nucleoli, zero mitoses.',
        'May wisteria breeze — an unruffled afternoon at the microscope.',
        'Violet ink flows smoothly — every checklist item in place.'
      ]
    },
    toasts: {
      copyLis: ['Haematoxylin-violet serenity — cleanly copied.', 'Smooth as a wisteria cascade.'],
      save: ['Calm May bench — saved cleanly.', 'Violet ink dry — archived safely.'],
      saveNew: ['Graceful flow — next slide ready.', 'Unruffled rhythm — onward to the next case.'],
      signed: ['Signed with haematoxylin poise.']
    }
  },
  {
    id: 'dragon_boat',
    month: 6,
    name: 'Dragon Boat',
    shortName: 'Dragon Boat',
    windowLabel: 'Lunar 5/5 · Jun',
    tagline: 'Celadon jade waves, animated gliding dragon boat and bamboo leaves',
    swatches: ['#1d6968', '#cfa244', '#f3f9f8', '#172628'],
    previewGrad: 'linear-gradient(125deg, #155252 0%, #2a8784 58%, #e3ba59 100%)',
    particleStyle: 'bamboo',
    burstStyle: 'wave',
    charm: {
      label: 'Beat drum',
      fortunes: [
        'Tuen Ng drumbeat: full speed ahead through the afternoon sign-out stack.',
        'Crisp as sticky-rice bamboo leaves — clean cuts and clear lymph nodes.',
        'Harbour sprint: strong strokes and zero pending special stains.'
      ]
    },
    toasts: {
      copyLis: ['Steady drumbeat — ready for the LIS.', 'Crisp as bamboo leaves at Tuen Ng.'],
      save: ['On pace through the sign-out tray.', 'Strong stroke — saved cleanly.'],
      saveNew: ['Next stroke — new case ready.', 'Full speed ahead through the bench.'],
      signed: ['Signed in steady Tuen Ng rhythm.']
    }
  },
  {
    id: 'summer_harbour',
    month: 7,
    name: 'Summer Harbour',
    shortName: 'Harbour',
    windowLabel: 'Jul',
    tagline: 'Victoria Harbour cerulean, gliding Star Ferry and sunlit sea-glass',
    swatches: ['#1d6285', '#de7a59', '#f4f9fc', '#172530'],
    previewGrad: 'linear-gradient(125deg, #164e6e 0%, #2b83ad 58%, #ed9977 100%)',
    particleStyle: 'bokeh',
    burstStyle: 'harbour',
    charm: {
      label: 'Harbour breeze',
      fortunes: [
        'Star Ferry crossing: clear skies over Victoria Harbour and clear slides on stage.',
        'Sunlit sea-glass calm — smooth turnaround from macro to sign-out.',
        'Summer harbour gust: zero folds, zero chatter, crystal-clear coverslips.'
      ]
    },
    toasts: {
      copyLis: ['Clear skies over Victoria Harbour — copied cleanly.', 'Smooth sailing into the LIS.'],
      save: ['Harbour breeze — neatly moored in Drive.', 'Summer clarity — saved cleanly.'],
      saveNew: ['Charting the next slide.', 'Clear horizon — next case ready.'],
      signed: ['Signed with clear summer skies.']
    }
  },
  {
    id: 'starry_summer',
    month: 8,
    name: 'Starry Observatory',
    shortName: 'Observatory',
    windowLabel: 'Aug · Qixi',
    tagline: 'Perseid meteor showers, glowing constellation rail and midnight cobalt',
    swatches: ['#364891', '#e0bc60', '#f5f6fb', '#171c2e'],
    previewGrad: 'linear-gradient(125deg, #212e66 0%, #4459ab 60%, #f0cf73 100%)',
    particleStyle: 'stars',
    burstStyle: 'meteor',
    charm: {
      label: 'Make a wish',
      fortunes: [
        'Perseid wish granted: textbook morphology on the very first low-power view.',
        'Starry-sky clarity — the astronomical kind, no Burkitt lymphoma required.',
        'Clear August observatory skies — every molecular study returns conclusive.'
      ]
    },
    toasts: {
      copyLis: ['Starry-sky clarity — no starry-sky macrophages required.', 'Written in the stars — ready for the LIS.'],
      save: ['Logged under clear August skies.', 'Stellar turnaround — saved cleanly.'],
      saveNew: ['Next constellation on the stage.', 'Eyes on the next slide.'],
      signed: ['Signed under Perseid skies.']
    }
  },
  {
    id: 'mid_autumn',
    month: 9,
    name: 'Mid-Autumn Moon',
    shortName: 'Mid-Autumn',
    windowLabel: 'Lunar 8/15 · Sep',
    tagline: 'Live harvest moon phase, floating Kongming sky lanterns and osmanthus',
    swatches: ['#334785', '#d99b38', '#fbf8f1', '#1a2033'],
    previewGrad: 'linear-gradient(125deg, #243366 0%, #4c5d99 54%, #f0b84f 100%)',
    particleStyle: 'osmanthus',
    burstStyle: 'moonhalo',
    charm: {
      label: 'Release lantern',
      fortunes: [
        'Sky lantern rising: complete staging, clear nodes and sweet lotus mooncakes.',
        'Full harvest moon illumination — may every subtle lesion shine at 4x.',
        'Sweet osmanthus blessing: calm call nights and spotless margins.'
      ]
    },
    toasts: {
      copyLis: ['Full moon, complete staging — Happy Mid-Autumn.', 'Sweet osmanthus and crisp margins.'],
      save: ['Moonlit clarity — saved to Drive.', 'Complete as the harvest moon.'],
      saveNew: ['Lantern lit for the next case.', 'Smooth Mid-Autumn pace — next case ready.'],
      signed: ['Signed beneath the harvest moon.']
    }
  },
  {
    id: 'halloween',
    month: 10,
    name: 'Autumn Gothic',
    shortName: 'Autumn Gothic',
    windowLabel: 'Oct',
    tagline: 'Candlelit Victorian skyline, cobweb filigree, spider and amber embers',
    swatches: ['#69387a', '#d97b29', '#faf6f0', '#231a29'],
    previewGrad: 'linear-gradient(125deg, #4b235c 0%, #80418f 55%, #eb8c34 100%)',
    particleStyle: 'embers',
    burstStyle: 'candlelight',
    charm: {
      label: 'Light candle',
      fortunes: [
        'No ghosts in the margins — not a single spooky floater on the slide.',
        'Candlelit curiosity: even an owl-eye Reed-Sternberg cell cannot hide tonight.',
        'Victorian cabinet calm: zero mysterious spindle-cell mimics after 5 pm.'
      ]
    },
    toasts: {
      copyLis: ['No spooky artefacts — clean cut and no ghosts in the margins.', 'Not even an owl-eye nucleus could hide here.'],
      save: ['Safely filed in the specimen cabinet.', 'Candlelit bench — saved cleanly.'],
      saveNew: ['Next curiosity on the microscope stage.', 'No tricks, just crisp histology — next case ready.'],
      signed: ['Signed — zero ghosts left in the margins.']
    }
  },
  {
    id: 'autumn_maple',
    month: 11,
    name: 'Autumn Woods',
    shortName: 'Autumn Woods',
    windowLabel: 'Nov',
    tagline: 'Blazing watercolour woods, crooked maple treehouse, red wagon and log bridge',
    swatches: ['#9e381e', '#e3962b', '#fbf5ea', '#271c15'],
    previewGrad: 'linear-gradient(125deg, #8c2618 0%, #cf5023 42%, #e89228 74%, #f2c84b 100%)',
    particleStyle: 'maple',
    burstStyle: 'leafpile',
    charm: {
      label: 'Jump in leaves',
      fortunes: [
        'Scientific progress goes ‘boink’ — immunohistochemistry confirms the diagnosis.',
        'Crossing the log bridge one crisp section at a time.',
        'A quiet autumn wood, a red wagon and every staging parameter ticked.',
        'Treehouse view: blazing scarlet maples outside, spotless margins on stage.'
      ]
    },
    toasts: {
      copyLis: ['Scientific progress goes ‘boink’ — copied cleanly for the LIS.', 'Over the log bridge and straight into the LIS.'],
      save: ['A quiet autumn wood and a cleanly saved case.', 'Red wagon loaded — archived safely to Drive.'],
      saveNew: ['Leaping into the next pile of slides.', 'Down the woodland trail — next case ready.'],
      signed: ['Signed cleanly beneath the autumn canopy.']
    }
  },
  {
    id: 'christmas',
    month: 12,
    name: 'Christmas Wonderland',
    shortName: 'Christmas',
    windowLabel: 'Dec',
    tagline: 'Evergreen pine garland, glowing fairy lights, alpine chalets and snowfall',
    swatches: ['#205e4a', '#b3343c', '#f5faf7', '#172622'],
    previewGrad: 'linear-gradient(125deg, #164a3a 0%, #2a785f 52%, #c93e46 80%, #ebca6e 100%)',
    particleStyle: 'snow',
    burstStyle: 'snowflurry',
    charm: {
      label: 'Shake snowglobe',
      fortunes: [
        'Snowglobe flurry: polarised Maltese-cross snowflakes and spotless margins.',
        'Festive bench wish: every holiday tray signed out well before dusk.',
        'Warm brass fairy lights, cosy chalets and zero unexpected level-3 recuts.'
      ]
    },
    toasts: {
      copyLis: ['Polarised snowflakes and clear margins — season’s greetings.', 'Tidings of clear margins and crisp sections.'],
      save: ['All wrapped up and saved to Drive.', 'Warm winter sign-out — neatly filed.'],
      saveNew: ['Wrapped up — next festive case ready.', 'Smooth holiday pace — onward to the next slide.'],
      signed: ['Signed and wrapped for the holidays.']
    }
  }
];

export const FESTIVE_THEME_MAP = Object.fromEntries(FESTIVE_THEMES.map((t) => [t.id, t]));

/** Convert YYYY-MM-DD into a UTC day index for timezone-safe integer day arithmetic. */
function dayIndexFromYmd(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

/** Convert a Date into its local calendar UTC day index. */
function dayIndexFromDate(date) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

/**
 * Resolve which of the 12 themes is active on `date` according to the Hong Kong Lunar +
 * International annual calendar.
 */
export function resolveAutoTheme(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const todayIdx = dayIndexFromDate(d);
  const lunar = LUNAR_FESTIVALS[year];

  if (lunar) {
    const cnyDiff = todayIdx - dayIndexFromYmd(lunar.cny);
    if (cnyDiff >= -5 && cnyDiff <= 14) return 'cny';

    const dbDiff = todayIdx - dayIndexFromYmd(lunar.dragonBoat);
    if (dbDiff >= -7 && dbDiff <= 7) return 'dragon_boat';

    const maDiff = todayIdx - dayIndexFromYmd(lunar.midAutumn);
    if (maDiff >= -10 && maDiff <= 4) return 'mid_autumn';

    // February: stay in New Year Frost before CNY, flow into Bauhinia & Sakura after CNY.
    if (month === 2) return cnyDiff < 0 ? 'new_year' : 'spring_blossom';
  } else if (month === 2) {
    return day <= 18 ? 'cny' : 'spring_blossom';
  }

  switch (month) {
    case 1: return 'new_year';
    case 3: return 'spring_blossom';
    case 4: return 'easter_spring';
    case 5: return 'wisteria';
    case 6: return 'dragon_boat';
    case 7: return 'summer_harbour';
    case 8: return 'starry_summer';
    case 9: return 'mid_autumn';
    case 10: return 'halloween';
    case 11: return 'autumn_maple';
    case 12: return 'christmas';
    default: return 'new_year';
  }
}

/** Look up a theme entry by id, falling back to `resolveAutoTheme(date)`. */
export function getFestiveTheme(id, date = new Date()) {
  if (id && id !== 'auto' && FESTIVE_THEME_MAP[id]) return FESTIVE_THEME_MAP[id];
  return FESTIVE_THEME_MAP[resolveAutoTheme(date)] || FESTIVE_THEMES[0];
}

/**
 * Compute approximate lunar synodic phase (0 = new moon, 0.5 = full moon) and illumination fraction
 * for `date`. Used by the Mid-Autumn live moon emblem and header badge.
 */
export function moonPhase(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const synodicMonth = 29.53058867;
  const knownNewMoonMs = Date.UTC(2000, 0, 6, 18, 14, 0);
  const days = (d.getTime() - knownNewMoonMs) / 86400000;
  const phase = (((days % synodicMonth) + synodicMonth) % synodicMonth) / synodicMonth;
  const illumination = 0.5 * (1 - Math.cos(2 * Math.PI * phase));
  let label = 'Full moon';
  if (phase < 0.03 || phase > 0.97) label = 'New moon';
  else if (phase < 0.22) label = 'Waxing crescent';
  else if (phase < 0.28) label = 'First quarter';
  else if (phase < 0.46) label = 'Waxing gibbous';
  else if (phase <= 0.54) label = 'Full moon';
  else if (phase < 0.72) label = 'Waning gibbous';
  else if (phase < 0.78) label = 'Last quarter';
  else label = 'Waning crescent';
  return { phase, illumination, label };
}

/** Human-readable seasonal badge line (e.g. "Year of the Horse · Lunar New Year"). */
export function occasionLabel(themeId, date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const theme = getFestiveTheme(themeId, d);
  if (theme.id === 'cny') {
    return `Year of the ${zodiacForYear(d.getFullYear())} · ${theme.name}`;
  }
  if (theme.id === 'mid_autumn') {
    const mp = moonPhase(d);
    const pct = Math.round(mp.illumination * 100);
    return `${mp.label} (${pct}%) · ${theme.name}`;
  }
  return `${theme.windowLabel} · ${theme.name}`;
}

/** Pick a pathology-themed seasonal fortune for the interactive statusbar charm. */
export function nextCharmFortune(themeId, seed = 0, date = new Date()) {
  const theme = getFestiveTheme(themeId, date);
  const pool = theme.charm?.fortunes || [];
  if (!pool.length) return theme.tagline;
  return pool[Math.abs(Math.trunc(seed)) % pool.length];
}

export const DEFAULT_FESTIVE_PREFS = Object.freeze({
  mode: 'off',
  theme: 'auto',
  toasts: true
});

/** Sanitise raw preferences into a valid shape. */
export function normaliseFestivePrefs(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const mode = FESTIVE_MODES.includes(obj.mode) ? obj.mode : 'off';
  const theme = obj.theme === 'auto' || FESTIVE_THEME_MAP[obj.theme] ? obj.theme : 'auto';
  const toasts = typeof obj.toasts === 'boolean' ? obj.toasts : true;
  return { mode, theme, toasts };
}

/** Load persisted Festive Mode preferences from `storage` (defaults to `mode: 'off'`). */
export function loadFestivePrefs(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return { ...DEFAULT_FESTIVE_PREFS };
  try {
    const raw = storage.getItem(FESTIVE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FESTIVE_PREFS };
    return normaliseFestivePrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_FESTIVE_PREFS };
  }
}

/** Persist Festive Mode preferences to `storage` under `signout.festive`. */
export function saveFestivePrefs(prefs, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const clean = normaliseFestivePrefs(prefs);
  if (storage) {
    try { storage.setItem(FESTIVE_STORAGE_KEY, JSON.stringify(clean)); } catch { /* ignore */ }
  }
  return clean;
}

/**
 * Optionally enrich a UI toast with a short seasonal pathology quip.
 * Strictly returns `baseMessage` verbatim whenever Festive Mode is `off` or `toasts` is disabled,
 * and always preserves the clinical status text in front so nothing functional is obscured.
 */
export function formatFestiveToast(kind, baseMessage, prefs, { date = new Date(), seed = 0 } = {}) {
  const p = normaliseFestivePrefs(prefs);
  if (p.mode === 'off' || !p.toasts) return baseMessage;
  const theme = getFestiveTheme(p.theme, date);
  const pool = theme.toasts?.[kind];
  if (!Array.isArray(pool) || !pool.length) return baseMessage;
  const idx = Math.abs(Math.trunc(seed)) % pool.length;
  return `${baseMessage} · ${pool[idx]}`;
}
