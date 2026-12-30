#!/usr/bin/env node
// Committed browser QA. Boots the real app in headless Chromium and walks the
// journeys that unit tests cannot reach: module loading, event wiring, dialogs,
// the specimen paste box, template switching, and the copy buttons.
//
//   npm run qa              run every check
//   npm run qa -- --keep    leave the static server up after the run
//   npm run qa -- --shots   write screenshots to analysis/qa/
//
// Until now this was done by hand in a throwaway REPL session, so nothing about
// it survived the session it ran in and no regression could be caught twice.
// Every check below is an assertion, not a screenshot to eyeball.
//
// Deliberately NOT a fixture check: report wording is covered byte-for-byte by
// tests/fixtures. This file only asserts that the app in a browser reaches the
// same machinery the unit tests drive directly.

import { chromium } from 'playwright';
import { emailDigest, BUILT_IN_ALLOWED } from '../src/gate.js';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const KEEP = process.argv.includes('--keep');
const SHOTS = process.argv.includes('--shots');
const PORT = 8731;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function serve() {
  const server = createServer(async (req, res) => {
    let p = decodeURIComponent((req.url || '/').split('?')[0]);
    if (p === '/') p = '/index.html';
    const file = join(ROOT, normalize(p).replace(/^(\.\.[/\\])+/, ''));
    try {
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404).end('not found');
    }
  });
  return new Promise((resolve) => server.listen(PORT, () => resolve(server)));
}

// ---- tiny assertion harness ------------------------------------------------------
const results = [];
async function check(name, fn) {
  try {
    const note = await fn();
    results.push({ name, ok: true, note: note || '' });
    process.stdout.write(`  ok    ${name}${note ? ' — ' + note : ''}\n`);
  } catch (err) {
    results.push({ name, ok: false, note: String(err.message || err) });
    process.stdout.write(` FAIL   ${name}\n          ${String(err.message || err).split('\n')[0]}\n`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// Secondary actions (Load example, Settings, Roadmap, Suggest a change, Toggle dark mode) live
// behind the overflow menu (⋯) in the header; on narrow viewports (<= 860px) New case, Open and
// Save & new join them as .narrow-only items.
async function caseMenu(page, label) {
  if (await page.locator('#case-menu-list:not([hidden])').count()) await page.keyboard.press('Escape');
  await page.click('#btn-case-menu');
  await page.waitForSelector('#case-menu-list:not([hidden])', { timeout: 5000 });
  const item = typeof label === 'string' && label.startsWith('#')
    ? page.locator(`#case-menu-list ${label}`)
    : page.locator('#case-menu-list .menu-item', { hasText: label }).first();
  await item.waitFor({ state: 'visible', timeout: 5000 });
  await item.click();
  await page.waitForTimeout(500);
}

// On desktop (> 860px) New lives inline in the top bar (#btn-new); on narrower screens it lives
// inside the overflow menu.
async function newCase(p) {
  const btn = p.locator('#btn-new');
  if (await btn.isVisible()) {
    await btn.click();
    await p.waitForTimeout(500);
    return;
  }
  await caseMenu(p, 'New case');
}

// ---------------------------------------------------------------------------------
const server = await serve();
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });

const consoleErrors = [];
page.on('console', (m) => {
  if (m.type() === 'error') consoleErrors.push(m.text());
});
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));

process.stdout.write('\nbrowser QA\n----------\n');

await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });

const shot = async (name) => {
  if (!SHOTS) return;
  await mkdir(join(ROOT, 'analysis', 'qa'), { recursive: true });
  await page.screenshot({ path: join(ROOT, 'analysis', 'qa', `${name}.png`), fullPage: false });
};

await check('app boots with no module or runtime error', async () => {
  await page.waitForSelector('#part-panel', { timeout: 10000 });
  const fatal = consoleErrors.filter((t) => !/favicon|gapi|accounts\.google|net::ERR/i.test(t));
  assert(fatal.length === 0, 'console errors:\n' + fatal.slice(0, 5).join('\n'));
  await shot('01-boot');
  return 'no console errors';
});

await check('template palette opens and lists built templates', async () => {
  await page.click('#btn-palette');
  await page.waitForSelector('#dlg-palette[open]', { timeout: 5000 });
  const n = await page.locator('#palette-list [data-template]').count();
  assert(n >= 40, `palette listed ${n} templates, expected at least 40`);
  await shot('02-palette');
  return `${n} entries`;
});

await check('palette search narrows to a known template', async () => {
  await page.fill('#palette-search', 'gastric');
  await page.waitForTimeout(150);
  const labels = await page.locator('#palette-list [data-template]:visible').allTextContents();
  assert(labels.length > 0, 'search for "gastric" returned nothing');
  assert(
    labels.some((t) => /gastric/i.test(t)),
    'no gastric entry in: ' + labels.slice(0, 5).join(' | ')
  );
  return `${labels.length} matches`;
});

await check('choosing a template loads its fields', async () => {
  await page.locator('#palette-list [data-template="gastric_biopsy"]').first().click();
  await page.waitForTimeout(400);
  const open = await page.locator('#dlg-palette[open]').count();
  assert(open === 0, 'palette stayed open after a choice');
  const tpl = (await page.locator('#status-template').textContent()) || '';
  assert(/gastric/i.test(tpl), `status shows "${tpl.trim()}", expected the gastric template`);
  const fields = await page.locator('#part-panel [data-field]').count();
  assert(fields > 3, `only ${fields} fields rendered`);
  await shot('03-template');
  return `${fields} fields`;
});

await check('example case fills the form and produces a report', async () => {
  await caseMenu(page, 'Example');
  const report = (await page.locator('#report-blocks').innerText()).trim();
  assert(report.length > 120, `report was ${report.length} chars`);
  for (const heading of ['SPECIMENS', 'MICROSCOPIC EXAMINATION', 'DIAGNOSIS']) {
    assert(report.includes(heading), `report is missing the ${heading} block`);
  }
  await shot('04-example');
  return `${report.length} chars`;
});

await check('house wording rules hold in the rendered report', async () => {
  const report = await page.locator('#report-blocks').innerText();
  assert(report.trim().length > 120, 'no report rendered, so the wording checks would be vacuous');
  assert(!/\bno malignancy (is )?identified\b/i.test(report), 'used "no malignancy identified" instead of the house phrase');
  assert(!/\bcolor\b/i.test(report), 'American spelling "color" in the report');
  assert(!/\btumor\b/i.test(report), 'American spelling "tumor" in the report');
  assert(!/\bundefined\b/.test(report), '"undefined" leaked into the report');
  assert(!/\bNaN\b/.test(report), '"NaN" leaked into the report');
  assert(!/\[object Object\]/.test(report), '"[object Object]" leaked into the report');
  return 'spelling and placeholder checks clean';
});

await check('LIS specimen text previews, matches and builds lettered parts', async () => {
  await newCase(page);
  const box = page.locator('#meta-specimen');
  await box.click();
  // typed, not filled — the intake preview listens for input events
  await box.type('(A) Stomach, antrum, biopsy, (B) Stomach, body, biopsy, (C) Oesophagus, biopsy', { delay: 4 });
  await page.waitForSelector('#intake-preview table tr', { timeout: 5000 });

  const rows = await page.locator('#intake-preview table tr').count();
  assert(rows === 3, `intake preview showed ${rows} rows, expected 3`);
  const confident = await page.locator('#intake-preview .tier-confident').count();
  assert(confident === 3, `${confident} of 3 parts matched confidently; a routine three-part GI case should match all three`);

  await page.click('#btn-build-parts');
  await page.waitForTimeout(600);
  const letters = (await page.locator('#part-tabs .tab-label').allTextContents()).join('');
  assert(letters === 'ABC', `part letters were "${letters}", expected ABC`);
  await shot('05-parts');
  return `3 rows, 3 confident, tabs ${letters}`;
});

await check('All rows frozen toggle switches intake rows to frozen_section, restores originals, and builds scenario-prefilled parts', async () => {
  const accept = (d) => d.accept();
  page.on('dialog', accept);
  try {
    await newCase(page);
    const box = page.locator('#meta-specimen');
    await box.fill('(A) Left SLN 1\n(B) Right ovarian mass');
    await page.waitForSelector('#intake-preview table tr', { timeout: 5000 });
    await page.waitForSelector('#btn-intake-all-frozen', { timeout: 5000 });

    const readPicks = () => page.locator('#intake-preview table select').evaluateAll((sels) => sels.map((s) => s.value));
    const toggle = page.locator('#btn-intake-all-frozen');

    const initial = await readPicks();
    assert(initial.length === 2, `expected 2 intake rows, got ${initial.length}`);
    assert(!initial.every((v) => v === 'frozen_section'), `unlabelled FS rows auto-matched all frozen_section unexpectedly: ${initial.join(', ')}`);
    assert((await toggle.getAttribute('aria-pressed')) === 'false', `expected aria-pressed="false" initially, got ${await toggle.getAttribute('aria-pressed')}`);

    // Toggle ON: every row switches to frozen_section
    await toggle.click();
    await page.waitForTimeout(150);
    assert((await toggle.getAttribute('aria-pressed')) === 'true', `expected aria-pressed="true" after toggle ON, got ${await toggle.getAttribute('aria-pressed')}`);
    const frozenOn = await readPicks();
    assert(frozenOn.length === 2 && frozenOn.every((v) => v === 'frozen_section'), `expected all selects to be frozen_section, got ${frozenOn.join(', ')}`);

    // Toggle OFF: original non-frozen auto-matched picks are restored
    await toggle.click();
    await page.waitForTimeout(150);
    assert((await toggle.getAttribute('aria-pressed')) === 'false', `expected aria-pressed="false" after toggle OFF, got ${await toggle.getAttribute('aria-pressed')}`);
    const restored = await readPicks();
    assert(JSON.stringify(restored) === JSON.stringify(initial), `picks not restored: got ${restored.join(', ')}, expected ${initial.join(', ')}`);

    // Toggle back ON and Build parts
    await toggle.click();
    await page.waitForTimeout(150);
    assert((await toggle.getAttribute('aria-pressed')) === 'true', 'expected aria-pressed="true" after re-enabling');
    await page.click('#btn-build-parts');
    await page.waitForTimeout(700);

    const letters = (await page.locator('#part-tabs .tab-label').allTextContents()).join('');
    assert(letters === 'AB', `part letters were "${letters}", expected AB`);

    // Verify Part A opens as frozen_section with Sentinel lymph node scenario
    const tplA = await page.locator('#part-panel select.part-template').first().inputValue();
    assert(tplA === 'frozen_section', `Part A template was "${tplA}", expected frozen_section`);
    const scenA = await page.locator('#part-panel [data-field="scenario"] select').first().inputValue();
    assert(scenA === 'Sentinel lymph node', `Part A scenario was "${scenA}", expected Sentinel lymph node`);

    // Verify Part B opens as frozen_section with Ovarian / adnexal mass scenario
    await page.locator('#part-tabs .tab').nth(1).click();
    await page.waitForTimeout(300);
    const tplB = await page.locator('#part-panel select.part-template').first().inputValue();
    assert(tplB === 'frozen_section', `Part B template was "${tplB}", expected frozen_section`);
    const scenB = await page.locator('#part-panel [data-field="scenario"] select').first().inputValue();
    assert(scenB === 'Ovarian / adnexal mass', `Part B scenario was "${scenB}", expected Ovarian / adnexal mass`);

    // Verify Show list preserves frozen picks and toggle state after building
    await page.locator('#intake-preview .intake-foot.built button', { hasText: 'Show list' }).click();
    await page.waitForTimeout(150);
    assert((await toggle.getAttribute('aria-pressed')) === 'true', 'Show list lost aria-pressed="true" after build');
    const afterShow = await readPicks();
    assert(afterShow.length === 2 && afterShow.every((v) => v === 'frozen_section'), `Show list lost frozen picks: ${afterShow.join(', ')}`);

    return `initial [${initial.join(', ')}] -> frozen_section -> restored -> built A (${scenA}) & B (${scenB})`;
  } finally {
    page.off('dialog', accept);
  }
});

await check('prose microscopy opens with the house phrase', async () => {
  await page.click('#btn-palette');
  await page.waitForSelector('#dlg-palette[open]');
  await page.fill('#palette-search', 'colon');
  await page.waitForTimeout(200);
  await page.locator('#palette-list [data-template="colonic_polyp"]').first().click();
  await page.waitForTimeout(400);
  await caseMenu(page, 'Example');
  const report = await page.locator('#report-blocks').innerText();
  assert(/Sections show/.test(report), 'prose microscopy does not open with "Sections show"');
  return 'colonic_polyp microscopy opens correctly';
});

// The polyp template is already loaded with its example case by the check above.
await check('the picker and the report agree on British spelling', async () => {
  const report = await page.locator('#report-blocks').innerText();
  assert(/CAECUM/.test(report), 'the report does not print CAECUM');
  assert(!/\bCECUM\b/.test(report), 'the report still prints CECUM');
  // The stored value stays "Cecum" so old saved cases still resolve; only the visible text changes.
  const site = page.locator('select').filter({ has: page.locator('option', { hasText: 'Caecum' }) }).first();
  assert((await site.count()) === 1, 'no Site dropdown offers a Caecum label');
  const values = await site.locator('option').evaluateAll((os) => os.map((o) => o.value));
  const labels = await site.locator('option').evaluateAll((os) => os.map((o) => o.textContent));
  assert(values.includes('Cecum'), `stored option value changed: ${values.slice(0, 3).join(', ')}`);
  assert(labels.includes('Caecum'), `label not respelled: ${labels.slice(0, 3).join(', ')}`);
  assert(!labels.includes('Cecum'), 'an American label is still shown');
  return 'picker shows Caecum, stored value stays Cecum';
});

await check('a skin frozen margin does not print the tongue phrase', async () => {
  await page.click('#btn-palette');
  await page.waitForSelector('#dlg-palette[open]');
  await page.fill('#palette-search', 'frozen');
  await page.waitForTimeout(200);
  await page.locator('#palette-list [data-template="frozen_section"]').first().click();
  await page.waitForTimeout(400);
  const pick = async (id, val) => {
    const sel = page.locator(`[data-field="${id}"] select, select[name="${id}"], #f-${id}`).first();
    if (await sel.count()) { await sel.selectOption(val); await page.waitForTimeout(150); }
  };
  await pick('scenario', 'Margin');
  await pick('mgOrgan', 'SKIN');
  await pick('tissueDesc', 'skin');
  await page.waitForTimeout(400);
  const report = await page.locator('#report-blocks').innerText();
  assert(/It shows skin\./.test(report), `skin margin microscopy wrong: ${report.slice(0, 300)}`);
  assert(!/squamous mucosa/i.test(report), 'the tongue phrase is still printed for a skin margin');
  // The macro and the microscopy must describe the same tissue.
  assert(/a piece of skin/.test(report), 'macro no longer says skin');
  return 'skin margin prints skin, macro and microscopy agree';
});

await check('a frozen lymph node part holding three nodes reads plural throughout; one of three positive', async () => {
  // The frozen template is still open from the check above. Phase 47: the node count sits at the top
  // of the Lymph node fields and drives the part (docs/specs/frozen-section-scenarios.md (f)).
  const pick = async (id, val) => {
    const sel = page.locator(`.field[data-field="${id}"] select`).first();
    if (await sel.count()) { await sel.selectOption(val); await page.waitForTimeout(150); }
  };
  await pick('scenario', 'Lymph node');
  await pick('tissueDesc', 'lymph node');
  const order = await page.evaluate(() => [...document.querySelectorAll('#part-panel .field[data-field]:not(.hidden)')].map((n) => n.dataset.field));
  assert(order.indexOf('lnExamined') !== -1 && order.indexOf('lnExamined') < order.indexOf('nodeResult'), `node count not ahead of the frozen result: ${order.join(', ')}`);
  // The CNS smear count and the breast presurgical-therapy chips belong to their own scenarios.
  const stray = await page.evaluate(() => ['cnsSmears', 'slnTreatment'].filter((id) => { const n = document.querySelector(`#part-panel [data-field="${id}"]`); return n && n.offsetParent !== null; }));
  assert(stray.length === 0, `fields from other scenarios are showing: ${stray.join(', ')}`);
  const count = page.locator('.field[data-field="lnExamined"] input').first();
  await count.fill('3');
  await count.press('Tab');
  await page.waitForTimeout(400);
  let report = await page.locator('#report-blocks').innerText();
  assert(/are three lymph nodes/.test(report), `gross not plural: ${report.slice(0, 300)}`);
  assert(/They show three lymph nodes with preserved architecture and reactive follicles\./.test(report), `microscopy not plural: ${report.slice(0, 500)}`);
  assert(/frozen section - NO EVIDENCE OF MALIGNANCY \(0\/3\)/.test(report), `diagnosis count wrong: ${report.slice(-300)}`);
  await page.locator('.chips[data-field="nodeResult"] .chip', { hasText: 'macrometastasis' }).first().click();
  await page.waitForTimeout(400);
  report = await page.locator('#report-blocks').innerText();
  assert(/Metastatic carcinoma present in 1 of 3 lymph nodes \(macrometastasis\)\./.test(report), `intraoperative positive wrong: ${report.slice(0, 500)}`);
  assert(/three lymph nodes, one of which is infiltrated by metastatic carcinoma\./.test(report), `paraffin positive wrong: ${report.slice(0, 600)}`);
  assert(/METASTATIC CARCINOMA \(macrometastasis\) \(1\/3\)/.test(report), `diagnosis positive wrong: ${report.slice(-300)}`);
  await shot('frozen-ln-three');
  return 'count first, gross/microscopy/diagnosis plural, 1 of 3 positive, no stray fields';
});

await check('settings dialog opens and holds the Drive fields', async () => {
  await caseMenu(page, 'Settings');
  await page.waitForSelector('#dlg-settings[open]', { timeout: 5000 });
  for (const id of ['#cfg-clientId', '#cfg-folderId', '#cfg-sheetName', '#cfg-scopeMode']) {
    assert((await page.locator(id).count()) === 1, `missing ${id}`);
  }
  // The published build carries a built-in allow-list (2026-09-30), so the Settings list is fixed.
  const allow = page.locator('#cfg-allowedEmails');
  assert(await allow.isDisabled(), 'the allowed-accounts field is editable despite the built-in list');
  const hint = await allow.getAttribute('placeholder');
  const fixedHint = `Fixed in this build: ${BUILT_IN_ALLOWED.length} Google account${BUILT_IN_ALLOWED.length === 1 ? '' : 's'}`;
  assert(hint === fixedHint, `allow-list hint wrong: ${hint} (expected ${fixedHint})`);
  assert((await allow.inputValue()) === '', 'the built-in list leaked into the Settings field');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  return `four settings fields present; allow-list fixed (${BUILT_IN_ALLOWED.length} accounts)`;
});

await check('theme toggle flips the document theme', async () => {
  const before = await page.evaluate(() => document.documentElement.getAttribute('data-theme') || document.documentElement.className);
  await caseMenu(page, '#theme-toggle');
  const after = await page.evaluate(() => document.documentElement.getAttribute('data-theme') || document.documentElement.className);
  assert(before !== after, `theme did not change (stayed "${before}")`);
  await caseMenu(page, '#theme-toggle');
  return `${before} → ${after}`;
});

await check('copy buttons are wired and yield report text', async () => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('#btn-palette');
  await page.waitForSelector('#dlg-palette[open]');
  await page.locator('#palette-list [data-template="gastric_biopsy"]').first().click();
  await page.waitForTimeout(300);
  await caseMenu(page, 'Example');
  await page.click('#btn-copy-report');
  await page.waitForTimeout(300);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert(text && text.trim().length > 100, `clipboard held ${text ? text.length : 0} chars`);
  assert(!/<[a-z]+[ >]/i.test(text), 'clipboard contains HTML markup; the LIS box takes plain text only');
  return `${text.trim().length} plain-text chars`;
});

// The LIS runs over Citrix and has no controls to read or write, so the clipboard is the entire
// interface (docs/specs/lis-bridge.md). Both halves of that bridge are clipboard round trips, which
// is the kind of wiring unit tests cannot reach: the format is covered in tests/lisbridge.test.js,
// and what follows is that the buttons actually reach it in a real browser.
await check('Copy Micro + Dx emits only MICROSCOPY & DIAGNOSIS (no COMMENT); overflow Copy full LIS emits full payload', async () => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  assert((await page.locator('#btn-copy-lis').innerText()).trim() === 'Copy Micro + Dx', 'expected button label Copy Micro + Dx');
  await page.click('#btn-copy-lis');
  await page.waitForTimeout(300);
  const microDxText = String(await page.evaluate(() => navigator.clipboard.readText()));
  const microDxMarks = [...microDxText.matchAll(/^<<<([A-Z]+)>>>$/gm)].map((m) => m[1]);
  assert(microDxMarks.includes('DIAGNOSIS'), `no DIAGNOSIS marker in Micro+Dx payload: ${microDxMarks.join(', ')}`);
  assert(microDxMarks.every((m) => m === 'MICROSCOPY' || m === 'DIAGNOSIS'), `unexpected marker in Micro+Dx payload: ${microDxMarks.join(', ')}`);
  assert(!microDxMarks.includes('COMMENT'), 'Micro+Dx payload must exclude COMMENT');
  const dx = microDxText.split('<<<DIAGNOSIS>>>')[1] || '';
  assert(dx.trim().length > 10, 'the DIAGNOSIS marker carried no text under it');

  // Full multi-block payload still reachable via ⋯ -> Copy full LIS payload
  await page.click('#btn-case-menu');
  await page.click('#btn-copy-lis-full');
  await page.waitForTimeout(300);
  const fullText = String(await page.evaluate(() => navigator.clipboard.readText()));
  const fullMarks = [...fullText.matchAll(/^<<<([A-Z]+)>>>$/gm)].map((m) => m[1]);
  assert(fullMarks.length >= 3, `full LIS payload carried ${fullMarks.length} markers: ${fullMarks.join(', ')}`);
  assert(new Set(fullMarks).size === fullMarks.length, `a marker repeated: ${fullMarks.join(', ')}`);
  return `Micro+Dx: ${microDxMarks.join(' > ')} | Full: ${fullMarks.join(' > ')}`;
});

// Clearing the boxes directly rather than through New case: the menu item asks to discard unsaved
// changes, and Playwright dismisses dialogs, so the case would survive and the check would read the
// previous one's text.
const clearMeta = (p) => p.evaluate(() => {
  for (const id of ['#meta-specimen', '#meta-clinical', '#meta-macro', '#meta-blockKey']) {
    const el = document.querySelector(id);
    if (!el) continue;
    el.value = '';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
});

await check('Capture from LIS routes a marked payload into the case boxes', async () => {
  await clearMeta(page);
  await page.waitForTimeout(300);
  const payload = '<<<SPECIMEN>>>\nAntrum\n\n<<<HISTORY>>>\nEpigastric pain. Rule out H. pylori.\n\n<<<MACRO>>>\nReceived in formalin are three grey fragments,\nthe largest measuring 3 mm.';
  await page.evaluate((t) => navigator.clipboard.writeText(t), payload);
  await page.click('#btn-lis-capture');
  await page.waitForTimeout(400);
  const got = await page.evaluate(() => ({
    specimen: document.querySelector('#meta-specimen').value,
    clinical: document.querySelector('#meta-clinical').value,
    macro: document.querySelector('#meta-macro').value,
    status: document.querySelector('#lis-status-capture').textContent,
  }));
  assert(got.specimen === 'Antrum', `specimen box held "${got.specimen}"`);
  assert(/H\. pylori/.test(got.clinical), `history box held "${got.clinical}"`);
  assert(/3 mm/.test(got.macro), 'the macro block did not arrive');
  assert(got.macro.split('\n').length === 2, 'the macro block lost its line break');
  assert(/Captured/.test(got.status), `status read "${got.status}"`);
  const strip = await page.locator('#intake-preview').isVisible();
  assert(strip, 'capturing a specimen did not re-run the intake strip');
  return got.status.trim();
});

// The bridge script's hotkeys are scoped to the LIS window and cannot reach this page, so without a
// shortcut here the return leg is the only step of the LIS round trip that needs the mouse.
await check('Cmd/Ctrl+Shift+V captures, and stays out of the way inside a text box', async () => {
  await clearMeta(page);
  await page.waitForTimeout(300);
  const payload = '<<<SPECIMEN>>>\n(A) DC polyp 1 and (B) DC polyp 2\n\n<<<HISTORY>>>\nScreening for colonic polyps';
  await page.evaluate((t) => navigator.clipboard.writeText(t), payload);
  // Focus outside any field: the shortcut fires.
  await page.evaluate(() => document.body.focus());
  await page.keyboard.press('Control+Shift+V');
  await page.waitForTimeout(400);
  const got = await page.evaluate(() => document.querySelector('#meta-specimen').value);
  assert(/DC polyp 1/.test(got), `the shortcut did not capture; specimen box held "${got}"`);

  // Focus inside a real textarea. There Ctrl+Shift+V is paste-without-formatting and belongs to the
  // browser, so the app must not take it: capturing a stray clipboard into the meta boxes instead of
  // pasting where the caret is would be a wrong-field surprise, which is the one thing this bridge
  // exists to avoid. (#meta-details is a <details> disclosure, not a field - the shortcut does fire
  // there, and an earlier version of this check failed because it focused that by mistake.)
  await clearMeta(page);
  await page.waitForTimeout(300);
  await page.evaluate(() => navigator.clipboard.writeText('<<<SPECIMEN>>>\nShould not arrive'));
  // The history box lives inside the collapsed disclosure, and a hidden textarea cannot take focus -
  // the first version of this check pressed the key with focus still on <body> and read the app's
  // correct behaviour as a failure. Open it, then assert focus actually moved before pressing.
  await page.evaluate(() => { document.querySelector('#meta-details').open = true; });
  await page.focus('#meta-clinical');
  const focused = await page.evaluate(() => document.activeElement?.id);
  assert(focused === 'meta-clinical', `focus was on "${focused}", so this proves nothing`);
  await page.keyboard.press('Control+Shift+V');
  await page.waitForTimeout(350);
  const after = await page.evaluate(() => document.querySelector('#meta-specimen').value);
  assert(!/Should not arrive/.test(after), 'the shortcut fired while typing in a field');
  return 'fires outside a field, ignored inside one';
});

await check('an unmarked copy fills the next empty box in order', async () => {
  await clearMeta(page);
  await page.waitForTimeout(300);
  await page.evaluate(() => navigator.clipboard.writeText('Gallbladder'));
  await page.click('#btn-lis-capture');
  await page.waitForTimeout(350);
  const first = await page.evaluate(() => document.querySelector('#meta-specimen').value);
  assert(first === 'Gallbladder', `first capture landed in "${first}"`);
  await page.evaluate(() => navigator.clipboard.writeText('Biliary colic.'));
  await page.click('#btn-lis-capture');
  await page.waitForTimeout(350);
  const second = await page.evaluate(() => ({
    specimen: document.querySelector('#meta-specimen').value,
    clinical: document.querySelector('#meta-clinical').value,
  }));
  assert(second.specimen === 'Gallbladder', 'the second capture overwrote the specimen box');
  assert(second.clinical === 'Biliary colic.', `second capture landed in "${second.clinical}"`);
  return 'specimen then clinical history, no overwrite';
});

// The sign-in gate is off on localhost so every check above can drive the app without a Google
// session. That bypass is the whole risk: if it ever widened, the published app would be open to
// anyone. So load the same files over an address the bypass does NOT cover (hostname '0.0.0.0'
// rather than 'localhost') and assert the gate actually closes there.
await check('the sign-in gate closes on a non-local host', async () => {
  const gated = await new Promise((resolve) => {
    const s = createServer(async (req, res) => {
      let p = decodeURIComponent((req.url || '/').split('?')[0]);
      if (p === '/') p = '/index.html';
      const file = join(ROOT, normalize(p).replace(/^(\.\.[/\\])+/, ''));
      try {
        res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' }).end(await readFile(file));
      } catch { res.writeHead(404).end('not found'); }
    });
    s.listen(PORT + 1, '0.0.0.0', () => resolve(s));
  });
  const visitor = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await visitor.goto(`http://0.0.0.0:${PORT + 1}/index.html`, { waitUntil: 'networkidle' });
    assert(await visitor.locator('#gate').isVisible(), 'gate did not appear on a non-local host');
    assert(!(await visitor.locator('#report-blocks').isVisible().catch(() => false)), 'workspace rendered behind the gate');
    // Nothing patient-shaped should exist in the DOM of a page a stranger can load. The gate runs
    // before any case is built, so this is absence, not CSS hiding.
    const html = await visitor.content();
    assert(!/Sections show/.test(html), 'report prose reached the DOM before sign-in');
    // A signed-in stranger stays out too. 127.0.0.2 is a secure context to Chrome (loopback, so Web
    // Crypto works) but is not one of the gate's local hosts. The token is planted before the page
    // loads and Google's lookups are answered here: Drive names a stranger, then fails outright.
    const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' };
    const seen = [];
    for (const [who, about, want] of [['stranger@example.org', { user: { emailAddress: 'stranger@example.org' } }, 'refused'], ['', null, 'unconfirmed']]) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
      try {
        const stranger = await ctx.newPage();
        await stranger.addInitScript(() => {
          sessionStorage.setItem('signout.token.v1', JSON.stringify({ access_token: 'qa', expires_at: Date.now() + 3600e3, email: null }));
        });
        await stranger.route((url) => url.protocol === 'https:', (route) => {
          const req = route.request();
          if (new URL(req.url()).hostname !== 'www.googleapis.com') return route.fulfill({ status: 404, body: '' });
          if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
          return about && req.url().startsWith('https://www.googleapis.com/drive/v3/about')
            ? route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(about) })
            : route.fulfill({ status: 403, headers: CORS, body: '{}' });
        });
        await stranger.goto(`http://127.0.0.2:${PORT + 1}/index.html`, { waitUntil: 'load' });
        await stranger.waitForFunction(() => !document.querySelector('#gate').hidden, null, { timeout: 10000 });
        const mode = await stranger.evaluate(() => document.documentElement.dataset.gate);
        assert(mode === want, `gate mode ${mode}, expected ${want}`);
        assert(!(await stranger.locator('#report-blocks').isVisible().catch(() => false)), `workspace rendered (${want})`);
        assert(await stranger.locator('#gate-signout').isVisible(), `no way to sign out from the gate (${want})`);
        if (who) {
          const note = await stranger.locator('#gate-note').textContent();
          assert(note === `${who} is not on the allowed list for this app. Sign in with a different Google account.`, `refused note: ${note}`);
        }
        seen.push(want);
      } finally {
        await ctx.close();
      }
    }
    return `gate shown, workspace absent; signed-in stranger ${seen.join(', lookup failed ')}`;
  } finally {
    await visitor.close();
    gated.close();
  }
});

// WHO CNS5 Neuroepithelial Findings-First template & Layout-B Slide-over Algorithm Drawer:
// starts closed (Report visible), opens read-only without mutating form/report, supports Funnel quick-set,
// View plates (N) -> embedded Atlas Plates + <- Back, Matrix Choose entity, and Queue Hold & Prelim.
await check('the WHO CNS5 Algorithm Drawer starts closed, opens read-only over Report, and links Funnel -> Atlas Plates', async () => {
  await newCase(page);
  await page.click('#btn-palette');
  await page.waitForSelector('#dlg-palette[open]', { timeout: 5000 });
  await page.fill('#palette-search', 'glioma');
  await page.waitForTimeout(200);
  await page.locator('#palette-list [data-template="cns_tumour"]').first().click();
  await page.waitForTimeout(400);

  // Neutral blank defaults: drawer starts closed, Live Report visible on right, no pre-ticked GBM features
  assert(await page.locator('#cns-algo-drawer').isHidden(), 'CNS Algorithm Drawer must start closed until Algorithm is clicked');
  const fieldsBefore = await page.locator('#part-panel [data-field]').count();
  const reportBefore = await page.locator('#report-blocks').innerText();
  assert(!/Microvascular proliferation/i.test(reportBefore), 'untouched new cns_tumour draft must not pre-fill GBM microvascular proliferation');

  const algoBtn = page.locator('#btn-part-algorithm');
  assert(await algoBtn.count() === 1, 'missing primary Algorithm button in cns_tumour part header');
  await algoBtn.click();
  await page.waitForSelector('#cns-algo-drawer:not([hidden]) .cns-step-card', { timeout: 5000 });

  // Read-only open/close: writes nothing until user interacts
  assert((await page.locator('#part-panel [data-field]').count()) === fieldsBefore, 'opening Algorithm drawer mutated form field count');
  const drawerText = (await page.locator('#cns-algo-drawer').innerText()).trim();
  assert(!/undefined|NaN/.test(drawerText), 'Algorithm drawer printed undefined or NaN');
  await shot('cns-algo-funnel');

  // Click View plates (N) -> pill inside Funnel step to open embedded Atlas Plates tab, then <- Back to Funnel
  const platePill = page.locator('#cns-algo-drawer .cns-plate-pill').first();
  assert(await platePill.count() === 1, 'expected View plates (N) -> pill on Funnel step');
  await platePill.click();
  await page.waitForSelector('#cns-algo-drawer .cns-embedded-atlas .ref-figure', { timeout: 5000 });
  await shot('cns-algo-embedded-plates');
  await page.locator('#cns-algo-drawer .cns-atlas-back').click();
  await page.waitForSelector('#cns-algo-drawer .cns-step-card', { timeout: 5000 });

  // Close drawer via Report × and verify form & report remained completely untouched
  await page.locator('#btn-cns-algo-close').click();
  await page.waitForSelector('#cns-algo-drawer[hidden]', { state: 'hidden', timeout: 5000 });
  assert((await page.locator('#report-blocks').innerText()) === reportBefore, 'read-only open/close mutated report');
  return 'Layout-B drawer read-only & Funnel <-> Atlas Plates verified';
});

await check('the WHO CNS5 Algorithm Drawer updates live from Funnel quick-set, Matrix Choose entity, and Queue Hold & Prelim', async () => {
  await newCase(page);
  await page.locator('select.part-template').first().selectOption('cns_tumour');
  await page.waitForTimeout(350);
  await page.locator('#btn-part-algorithm').click();
  await page.waitForSelector('#cns-algo-drawer:not([hidden]) .cns-step-card', { timeout: 5000 });

  // Pick Frontal lobe + Adult-type diffuse gliomas + IDH1 R132H Positive directly via Funnel quick controls
  await page.locator('#cns-algo-drawer select[data-quick-field="site"]').selectOption('Frontal lobe');
  await page.waitForTimeout(150);
  await page.locator('#cns-algo-drawer select[data-quick-field="dxFamily"]').selectOption('Adult-type diffuse gliomas');
  await page.waitForTimeout(150);
  await page.locator('#cns-algo-drawer button[data-quick-field="idh1R132H"][data-quick-val="Positive"]').click();
  await page.waitForTimeout(200);

  // Queue Hold & Prelim button puts part on Hold, queues pending ATRX/p53 IHC, and switches to Preliminary mode
  const holdBtn = page.locator('#btn-cns-queue-hold');
  assert(await holdBtn.count() === 1, 'expected Queue Hold & Prelim button while ATRX/p53 are pending');
  await holdBtn.click();
  await page.waitForTimeout(250);
  assert(await page.locator('#part-panel .part-hold-bar').count() === 1, 'Queue Hold & Prelim did not put part on Hold');

  // Switch to Matrix tab, browse Paediatric HGG family, and Choose Diffuse hemispheric glioma, H3 G34-mutant
  await page.locator('#cns-algo-drawer [data-algo-tab="matrix"]').click();
  await page.waitForSelector('#cns-algo-drawer .cns-matrix-card', { timeout: 5000 });
  await page.locator('#cns-algo-drawer [data-matrix-family="Paediatric-type diffuse high-grade gliomas"]').click();
  await page.waitForTimeout(150);
  const dhgCard = page.locator('#cns-algo-drawer .cns-matrix-card[data-entity="Diffuse hemispheric glioma, H3 G34-mutant"]');
  await dhgCard.locator('.cns-choose-entity').click();
  await page.waitForTimeout(250);

  await shot('cns-algo-matrix');
  await page.locator('#btn-cns-algo-close').click();
  await page.waitForSelector('#cns-algo-drawer[hidden]', { state: 'hidden', timeout: 5000 });
  const repAfter = await page.locator('#report-blocks').innerText();
  assert(/H3 G34-mutant/i.test(repAfter), 'choosing entity from Matrix did not update report');
  return 'Funnel quick-set, Queue Hold & Prelim, and Matrix Choose entity verified';
});

await check('the gate stays out of the way on localhost', async () => {
  assert(await page.locator('#part-panel').isVisible(), 'workspace not visible on localhost');
  assert(!(await page.locator('#gate').isVisible()), 'gate appeared on localhost and would block QA');
  return 'bypass intact';
});

// The tab's draft reopens only for the account that left it (security review 2026-09-30). A draft
// tagged with an account is not shown when that account is not the one signed in (here: nobody),
// and a new case starts; an untagged draft restores as before here, where the gate is off (on the
// signed-in site it is cleared too: tests/store_owner.test.js). Each run gets a fresh tab.
await check('a draft left by another account is not reopened', async () => {
  const cached = await page.evaluate(() => sessionStorage.getItem('signout.case.v1'));
  assert(cached, 'no cached draft on the main page to plant');
  const planted = JSON.parse(cached);
  planted.meta = { ...(planted.meta || {}), accession: 'S26-04242' };
  const notes = [];
  for (const [tag, reopen] of [['someone@example.org', false], ['', true]]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
    try {
      const tab = await ctx.newPage();
      await tab.addInitScript(([d, t]) => {
        if (sessionStorage.getItem('qa.planted')) return; // plant once, not again on a reload
        sessionStorage.setItem('qa.planted', '1');
        sessionStorage.setItem('signout.case.v1', d);
        if (t) sessionStorage.setItem('signout.case.owner.v1', t);
      }, [JSON.stringify(planted), tag]);
      await tab.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
      await tab.waitForSelector('#part-panel', { state: 'visible', timeout: 10000 });
      const got = await tab.evaluate(() => ({
        accession: document.querySelector('#meta-accession').value,
        toast: document.querySelector('#toast').textContent,
        tag: sessionStorage.getItem('signout.case.owner.v1')
      }));
      if (reopen) {
        assert(got.accession === 'S26-04242', `untagged draft not restored (accession "${got.accession}")`);
        notes.push('untagged draft restored');
      } else {
        assert(got.accession !== 'S26-04242', 'another account\'s draft was reopened');
        assert(got.toast === 'New case: the draft left on this tab was not saved under this account', `toast: ${got.toast}`);
        assert(got.tag === null, `owner tag survived: ${got.tag}`);
        notes.push('tagged draft cleared, new case');
      }
    } finally {
      await ctx.close();
    }
  }
  return notes.join('; ');
});

// On the signed-in site Sign out is Lock, and the tab's draft follows its account (security review
// 2026-09-30). 127.0.0.2 keeps the gate on; in these browser contexts only, src/gate.js is served
// with a built-in list of two test addresses, so the shipped list is never touched or needed.
await check('sign out on the signed-in site locks, and the draft follows its account', async () => {
  const [A, B] = ['qa.member@example.org', 'qa.other@example.org'];
  const source = await readFile(join(ROOT, 'src', 'gate.js'), 'utf8');
  const start = source.indexOf('export const BUILT_IN_ALLOWED = Object.freeze([');
  const end = source.indexOf(']);', start);
  assert(start >= 0 && end > start, 'BUILT_IN_ALLOWED not found in src/gate.js');
  const digests = await Promise.all([A, B].map((a) => emailDigest(a)));
  const testGate = `${source.slice(0, start)}export const BUILT_IN_ALLOWED = Object.freeze([\n${digests.map((d) => `  '${d}',`).join('\n')}\n${source.slice(end)}`;
  const NEW_CASE = 'New case: the draft left on this tab was not saved under this account';
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' };
  let who = A;
  const open = async (plant) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, serviceWorkers: 'block' });
    const tab = await ctx.newPage();
    await tab.route((url) => url.pathname.endsWith('/src/gate.js'), (route) => route.fulfill({ status: 200, contentType: MIME['.js'], body: testGate }));
    await tab.route((url) => url.protocol === 'https:', (route) => {
      const req = route.request();
      if (new URL(req.url()).hostname !== 'www.googleapis.com') return route.fulfill({ status: 404, body: '' });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      return req.url().startsWith('https://www.googleapis.com/drive/v3/about')
        ? route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ user: { emailAddress: who } }) })
        : route.fulfill({ status: 403, headers: CORS, body: '{}' });
    });
    await tab.addInitScript((draft) => {
      if (sessionStorage.getItem('qa.planted')) return; // once, not again on a reload
      sessionStorage.setItem('qa.planted', '1');
      sessionStorage.setItem('signout.token.v1', JSON.stringify({ access_token: 'qa', expires_at: Date.now() + 3600e3, email: null }));
      if (draft) sessionStorage.setItem('signout.case.v1', draft);
    }, plant || '');
    await tab.goto(`http://127.0.0.2:${PORT}/index.html`, { waitUntil: 'load' });
    return { ctx, tab };
  };
  const settle = async (tab) => {
    await tab.waitForSelector('#part-panel', { state: 'visible', timeout: 15000 });
    await tab.waitForLoadState('networkidle').catch(() => {});
    await tab.waitForTimeout(800);
  };
  const read = (tab) => tab.evaluate(() => ({
    accession: document.querySelector('#meta-accession').value,
    toast: document.querySelector('#toast').textContent,
    gate: document.querySelector('#gate').hidden ? '' : document.documentElement.dataset.gate,
    cached: sessionStorage.getItem('signout.case.v1'),
    tag: sessionStorage.getItem('signout.case.owner.v1'),
    token: sessionStorage.getItem('signout.token.v1')
  }));
  const signOut = async (tab) => {
    await caseMenu(tab, 'Settings');
    await tab.waitForSelector('#btn-signout', { state: 'visible' });
    await Promise.all([tab.waitForEvent('load'), tab.click('#btn-signout')]);
    await tab.waitForFunction(() => !document.querySelector('#gate').hidden, null, { timeout: 10000 });
  };
  const signIn = async (tab, account) => {
    who = account;
    await tab.evaluate(() => sessionStorage.setItem('signout.token.v1', JSON.stringify({ access_token: 'qa', expires_at: Date.now() + 3600e3, email: null })));
    await tab.reload({ waitUntil: 'load' });
    await settle(tab);
  };
  const { ctx, tab } = await open();
  let legacy = '';
  try {
    await settle(tab);
    assert((await read(tab)).gate === '', 'an allowed test account did not reach the workspace');
    await tab.fill('#meta-accession', 'S2604343');
    await tab.press('#meta-accession', 'Tab');
    await signOut(tab);
    let s = await read(tab);
    assert(s.gate === 'signin', `Sign out left gate "${s.gate}"`);
    assert(!(await tab.locator('#report-blocks').isVisible().catch(() => false)), 'the workspace stayed on screen after Sign out');
    assert(s.token === null, 'the token survived Sign out');
    assert(JSON.parse(s.cached || '{}').meta?.accession === 'S2604343' && s.tag === A, 'the draft was not kept for its account');
    await signIn(tab, A);
    s = await read(tab);
    assert(s.accession === 'S2604343', `the same account did not get its draft back ("${s.accession}")`);
    legacy = s.cached;
    await signOut(tab);
    await signIn(tab, B);
    s = await read(tab);
    assert(s.accession !== 'S2604343', 'another account was shown the draft');
    assert(s.toast === NEW_CASE, `toast: ${s.toast}`);
  } finally {
    await ctx.close();
  }
  // A draft with no tag, as the build before tags left it, is not opened for a signed-in account.
  const old = JSON.parse(legacy);
  old.meta = { ...old.meta, accession: 'S2604444' };
  const second = await open(JSON.stringify(old));
  try {
    await settle(second.tab);
    const s = await read(second.tab);
    assert(s.accession !== 'S2604444', 'an untagged draft was opened on the signed-in site');
    assert(s.toast === NEW_CASE, `toast: ${s.toast}`);
  } finally {
    await second.ctx.close();
  }
  return 'locked on Sign out; same account restored; other account and untagged draft cleared';
});

// ---- compact layout (phones) -----------------------------------------------------
// Runs last and at the end of the desktop journey, so a failure here is unambiguous: the desktop
// checks above have already passed at 1440px. docs/specs/iphone-layout.md
await check('the compact layout fits an iPhone and keeps its targets', async () => {
  const notes = [];
  for (const [w, h, label] of [[390, 844, 'iPhone 14'], [430, 932, 'Pro Max']]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(350);
    assert(await page.locator('#mviews').isVisible(), `${label}: the Case / Report tabs did not appear`);
    assert(await page.locator('#actionbar').isVisible(), `${label}: the bottom action bar did not appear`);
    assert(!(await page.locator('#system-row').isVisible()), `${label}: the system row still takes a band`);
    // Nothing scrolls sideways: the commonest phone-layout failure and the hardest to see.
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert(over <= 1, `${label}: the page scrolls ${over}px sideways`);
    // Case tab shows the form and not the report; Report tab the reverse.
    assert(await page.locator('#case').isVisible(), `${label}: the form is hidden on the Case tab`);
    assert(!(await page.locator('#report-blocks').isVisible()), `${label}: the report shows on the Case tab`);
    await page.click('#mview-report');
    await page.waitForTimeout(200);
    assert(await page.locator('#report-blocks').isVisible(), `${label}: the report is hidden on the Report tab`);
    assert(!(await page.locator('#case').isVisible()), `${label}: the form shows on the Report tab`);
    assert(await page.locator('#mview-report[aria-selected="true"]').count() === 1, `${label}: the tab did not mark itself selected`);
    await page.click('#mview-case');
    await page.waitForTimeout(200);
    // Apple's minimum. Measured on what is actually on screen, not on the rule.
    // A checkbox is small by nature; what must reach 44px is the area a thumb can hit, which for a
    // checkbox is its enclosing label.
    const small = await page.evaluate(() => [...document.querySelectorAll('button, .chip, input, select, textarea')]
      .map((el) => (/^(checkbox|radio)$/.test(el.type) && el.closest('label')) || el)
      .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.height < 44; })
      .map((el) => (el.id || el.className || el.tagName) + ' ' + Math.round(el.getBoundingClientRect().height))
      .slice(0, 6));
    assert(small.length === 0, `${label}: targets under 44px — ${small.join(', ')}`);
    // 16px inputs, or iOS Safari zooms on focus and leaves the page zoomed.
    const tiny = await page.evaluate(() => [...document.querySelectorAll('input, select, textarea')]
      .filter((el) => el.offsetParent !== null && parseFloat(window.getComputedStyle(el).fontSize) < 16).length);
    assert(tiny === 0, `${label}: ${tiny} inputs below 16px would zoom iOS`);
    notes.push(`${w}x${h} clean`);
  }
  // The bottom bar copies the diagnosis through the button that already owns the action.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('#m-copy-dx');
  await page.waitForTimeout(350);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert(copied && copied.trim().length > 10, `the bottom bar copied "${String(copied).slice(0, 30)}"`);
  await shot('compact-390');
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.waitForTimeout(300);
  assert(!(await page.locator('#mviews').isVisible()), 'the phone tabs leaked into the desktop layout');
  assert(!(await page.locator('#actionbar').isVisible()), 'the phone action bar leaked into the desktop layout');
  return notes.join(', ') + ', desktop unaffected';
});

// Standalone HER2 ISH: the first biomarker-kind template. It prints no macro and no microscopy, so
// the report is the result block alone — worth checking in the real UI, where an empty block could
// leave a stray heading or a gap behind.
await check('the standalone HER2 ISH report prints the block and no empty headings', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  // Reload rather than "New case": by this point the run has built lettered parts, and the menu item
  // asks to discard unsaved work, which would leave part (B) behind and mask what this check reads.
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.click('#btn-palette');
  await page.waitForSelector('#dlg-palette[open]', { timeout: 5000 });
  await page.fill('#palette-search', 'HER2');
  await page.waitForTimeout(250);
  const hit = page.locator('#palette-list [data-template="breast_biomarkers"]');
  assert(await hit.count(), 'HER2 did not find the standalone ISH template in the palette');
  await hit.first().click();
  await page.waitForTimeout(400);
  const parts = await page.locator('#part-tabs .tab-label').count();
  assert(parts <= 1, `the case carried ${parts} parts into this check; the report would not be the ISH report alone`);

  // Three shapes to drive: a field with <= 6 options renders as chip buttons rather than a <select>
  // (src/app.js), so `site` is chips while `her2Dish` with its 12 options is a real select.
  const setField = async (id, value) => {
    const chip = page.locator(`.chips[data-field="${id}"] .chip`, { hasText: value }).first();
    if (await chip.count()) { await chip.click(); await page.waitForTimeout(120); return; }
    const el = page.locator(`[data-field="${id}"] select, [data-field="${id}"] input, [data-field="${id}"] textarea`).first();
    assert(await el.count(), `no ${id} field on the form`);
    if ((await el.evaluate((n) => n.tagName)) === 'SELECT') await el.selectOption({ label: value });
    else await el.fill(value);
    await page.waitForTimeout(120);
  };
  await setField('site', 'Breast');
  await setField('siteDetail', 'left mastectomy');
  await setField('her2Dish', 'Negative (not amplified, Group 5 result)');
  await setField('dishCells', '20');
  await setField('dishHer2', '1.35');
  await setField('dishCep17', '1.9');
  await setField('dishRatio', '0.71');
  await page.waitForTimeout(400);

  const text = await page.locator('#report-blocks').innerText();
  assert(/HER2 DISH : Negative \(not amplified, Group 5 result\)/.test(text), 'the ISH result did not reach the report');
  assert(/Average number of CEP17 signals \(red\) per cell : 1\.9/.test(text), 'the signal counts did not reach the report');
  assert(/Ventana INFORM HER2 Dual ISH DNA Probe Cocktail Assay/.test(text), 'the method sentence is missing');
  // Since 2026-10-08 the pre-analytic lines and the method sentence print in the Comment block, the
  // result lines in Molecular findings, and the Diagnosis is one line naming the specimen.
  const blockText = async (name) => page.locator('#report-blocks .block').filter({ has: page.locator('.block-head h3', { hasText: new RegExp(`^${name}`) }) }).first().innerText();
  // The headings render in capitals (CSS), which innerText reports.
  const heads = await page.locator('#report-blocks .block .block-head h3').allInnerTexts();
  assert(JSON.stringify(heads.map((h) => h.split('\n')[0].trim().toLowerCase())) === JSON.stringify(['specimens', 'molecular findings', 'diagnosis', 'comment']),
    `the HER2 report blocks read ${JSON.stringify(heads)}`);
  const mol = await blockText('Molecular findings');
  const dx = await blockText('Diagnosis');
  const cmt = await blockText('Comment');
  assert(/HER2\/CEP17 ratio : 0\.71/.test(mol) && !/ischaem|Ventana/i.test(mol), `the Molecular findings block should hold the result alone: ${mol.slice(0, 300)}`);
  assert(/Breast, left mastectomy, for HER-2 DISH test - NEGATIVE for HER2 amplification/.test(dx) && !/HER2\/CEP17/.test(dx), `the Diagnosis block should be the one line: ${dx.slice(0, 300)}`);
  assert(/Cold ischaemic time is uncertain\./.test(cmt) && /Ventana INFORM/.test(cmt), `the Comment block is missing the pre-analytic lines or the method: ${cmt.slice(0, 300)}`);
  assert(!/strogen|rogesterone/i.test(text), 'an ER/PR line leaked into the ISH-only report');
  assert(!/randomized/.test(text), 'American spelling reached the report');
  // No macro and no microscopy: those blocks must be absent, not present and empty.
  for (const [label, re] of [['macroscopic', /MACROSCOPIC/i], ['microscopic', /MICROSCOPIC/i]]) {
    assert(!re.test(text), `the ${label} heading printed on a report that has no such block`);
  }

  // The Checks panel must catch a Group that contradicts the numbers.
  await setField('dishHer2', '6.4');
  await setField('dishRatio', '3.37');
  await page.waitForTimeout(400);
  // The Checks panel is a <details class="checks"> that collapses to a count, so read the list items.
  const checks = (await page.locator('details.checks .issue').allInnerTexts()).join(' | ');
  assert(/Group 1 result, not Group 5/.test(checks), `the group mismatch was not flagged (checks read: ${checks.slice(0, 120)})`);
  await shot('her2-ish-standalone');
  return 'result in Molecular findings, one-line Diagnosis, pre-analytics and method in Comment, no empty headings, group mismatch flagged';
});

// A HER2 DISH request pasted from the LIS (user example, 2026-10-08) opens the HER2 ISH form, not the
// breast core biopsy form it used to, with the block number read off the line.
await check('a pasted HER2 DISH request builds the HER2 ISH part with its paraffin block', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const line = "Breast, left 8 o'clock, 2 cm FN, core biopsy, paraffin block (26BX-012345), for HER-2 DISH test.";
  const box = page.locator('#meta-specimen');
  await box.click();
  await box.fill('');
  await box.type(line, { delay: 2 });
  await page.waitForSelector('#intake-preview table tr', { timeout: 5000 });
  const accept = (d) => d.accept();
  page.on('dialog', accept);
  await page.click('#btn-build-parts');
  await page.waitForTimeout(600);
  page.off('dialog', accept);
  assert(await page.locator('#f-A-blockNo').count(), 'the part did not open on the HER2 ISH form');
  const got = { blockNo: await page.inputValue('#f-A-blockNo'), siteDetail: await page.inputValue('#f-A-siteDetail') };
  assert(got.blockNo === '26BX-012345' && got.siteDetail === "left 8 o'clock, 2 cm FN, core biopsy", `the form was filled with ${JSON.stringify(got)}`);
  await page.selectOption('#f-A-her2Dish', { label: 'Negative (not amplified, Group 5 result)' });
  await page.waitForTimeout(400);
  const blocks = await page.locator('#report-blocks').innerText();
  assert(blocks.includes(line), 'the specimen line did not print back as pasted');
  assert(blocks.includes("Breast, left 8 o'clock, 2 cm FN, core biopsy, paraffin block (26BX-012345), for HER-2 DISH test - NEGATIVE for HER2 amplification"), 'the diagnosis line is not the specimen line and the verdict');
  await shot('her2-ish-pasted-request');
  return 'opened HER2 ISH, block 26BX-012345 and the detail filled, specimen and diagnosis lines as pasted';
});

// The HER2 DISH calculator (2026-10-08): counts typed nucleus by nucleus fill the cells counted, both
// averages, the ratio and the result in place, without taking focus out of the grid; Groups 2-4 wait
// for the IHC score. Unit tests cover the arithmetic; this covers the wiring.
await check('the HER2 DISH calculator fills the numbers and the group as nuclei are counted', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.click('#btn-palette');
  await page.waitForSelector('#dlg-palette[open]', { timeout: 5000 });
  await page.fill('#palette-search', 'HER2');
  await page.waitForTimeout(250);
  await page.locator('#palette-list [data-template="breast_biomarkers"]').first().click();
  await page.waitForTimeout(400);
  const accept = (d) => d.accept();
  page.on('dialog', accept);
  // The reload restores the previous check's case; start the counts from empty.
  if (await page.locator('.dish-calc .dish-actions .btn.danger:not([hidden])').count()) {
    await page.click('.dish-calc .dish-actions .btn.danger');
    await page.waitForTimeout(300);
  }
  for (const id of ['dishHer2', 'dishCep17', 'dishRatio', 'dishCells']) await page.fill(`#f-A-${id}`, '');
  await page.selectOption('#f-A-her2Dish', '');
  await page.waitForTimeout(200);
  const cells = await page.locator('.dish-calc input.dish-in').count();
  assert(cells === 40, `the grid has ${cells} boxes, not 20 nuclei x 2`);

  // Nineteen nuclei by keyboard alone: type, Enter, type, Enter.
  const h = [2, 3, 2, 2, 1, 2, 3, 2, 2, 2, 1, 2, 2, 3, 2, 2, 2, 1, 2, 2];
  const c = [2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 2, 2];
  await page.click('#f-A-dishCounts-h1');
  for (let k = 0; k < 19; k++) {
    await page.keyboard.type(String(h[k]));
    await page.keyboard.press('Enter');
    await page.keyboard.type(String(c[k]));
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(200);
  const focus = await page.evaluate(() => document.activeElement?.id || '');
  assert(focus === 'f-A-dishCounts-h20', `focus is on "${focus}" after nucleus 19, not on nucleus 20's HER2 box`);
  assert(await page.inputValue('#f-A-her2Dish') === '', 'a result was assigned before 20 nuclei were counted');
  const counting = await page.locator('.dish-summary').innerText();
  assert(/19 of 20/.test(counting) && /1 more to count/.test(counting), `the summary while counting read: ${counting}`);
  await page.keyboard.type(String(h[19]));
  await page.keyboard.press('Enter');
  await page.keyboard.type(String(c[19]));
  await page.waitForTimeout(300);
  const filled = {};
  for (const id of ['dishCells', 'dishHer2', 'dishCep17', 'dishRatio', 'her2Dish']) filled[id] = await page.inputValue(`#f-A-${id}`);
  assert(JSON.stringify(filled) === JSON.stringify({ dishCells: '20', dishHer2: '2.00', dishCep17: '1.90', dishRatio: '1.05', her2Dish: 'Negative (not amplified, Group 5 result)' }),
    `the calculator filled ${JSON.stringify(filled)}`);
  assert((await page.evaluate(() => document.activeElement?.id || '')) === 'f-A-dishCounts-c20', 'typing the last count took focus out of the grid');
  const done = await page.locator('.dish-summary').innerText();
  assert(/Group 5/.test(done) && /Negative \(not amplified, Group 5 result\)/.test(done), `the summary after 20 nuclei read: ${done}`);
  const report = await page.locator('#report-blocks').innerText();
  assert(report.includes('Number of tumour cell counted : 20') && report.includes('HER2/CEP17 ratio : 1.05'), 'the counted numbers did not reach the report');
  await page.locator('.dish-calc').scrollIntoViewIfNeeded();
  await shot('her2-dish-calculator');

  // Group 3 (7 HER2, 4 CEP17 a nucleus): no result until the IHC score is chosen, then IHC 2+ gives the
  // positive Group 3 result and the blinded-recount reminder.
  for (let k = 1; k <= 20; k++) {
    await page.fill(`#f-A-dishCounts-h${k}`, '7');
    await page.fill(`#f-A-dishCounts-c${k}`, '4');
  }
  await page.waitForTimeout(250);
  assert(await page.inputValue('#f-A-her2Dish') === '', 'a Group 3 count assigned a result without the IHC score');
  assert(/Group 3/.test(await page.locator('.dish-summary').innerText()), 'the summary did not name Group 3');
  await page.locator('.chips[data-field="dishIhc"] .chip', { hasText: '2+' }).first().click();
  await page.waitForTimeout(300);
  assert(await page.inputValue('#f-A-her2Dish') === 'Positive, Group 3 ISH result (with IHC 2-3+)', `IHC 2+ gave "${await page.inputValue('#f-A-her2Dish')}"`);
  const checks = (await page.locator('details.checks .issue').allInnerTexts()).join(' | ');
  assert(/recount of at least 20 nuclei/.test(checks), `the recount reminder is missing (checks read: ${checks.slice(0, 160)})`);

  // Clear counts empties the grid, the numbers and the result it wrote.
  await page.click('.dish-calc .dish-actions .btn.danger');
  await page.waitForTimeout(300);
  page.off('dialog', accept);
  const after = {};
  for (const id of ['dishCells', 'dishRatio', 'her2Dish']) after[id] = await page.inputValue(`#f-A-${id}`);
  assert(Object.values(after).every((x) => x === ''), `Clear counts left ${JSON.stringify(after)}`);
  assert(await page.inputValue('#f-A-dishCounts-h1') === '', 'Clear counts left the grid filled');
  return 'Group 5 filled at nucleus 20 with focus kept, Group 3 waited for IHC 2+, recount flagged, clear emptied it';
});

// A pasted breast core in the house shorthand: "L11H" is the left side at 11 o'clock. Before 2026-09-24
// the side chip stayed on Right and the site printed as "L11H lesion".
await check('a pasted "L11H" breast core builds a left part at 11 o\'clock', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const box = page.locator('#meta-specimen');
  await box.click();
  // The restored case may carry an earlier check's specimen text (the pasted HER2 request); start empty.
  await box.fill('');
  await box.type('breast, L11H lesion, biopsy', { delay: 4 });
  await page.waitForSelector('#intake-preview table tr', { timeout: 5000 });
  // The reload restores the previous check's case, so the button reads "Replace parts" and asks first.
  const accept = (d) => d.accept();
  page.on('dialog', accept);
  await page.click('#btn-build-parts');
  await page.waitForTimeout(600);
  page.off('dialog', accept);
  const pressed = await page.locator('.chips[data-field="laterality"] .chip[aria-pressed="true"]').allTextContents();
  assert(pressed.length === 1 && /Left/.test(pressed[0]), `side chips pressed: ${JSON.stringify(pressed)}`);
  const site = await page.locator('#f-A-specimenName').inputValue();
  assert(site === "11 o'clock", `the site field read "${site}"`);
  const report = await page.locator('#report-blocks').innerText();
  assert(report.includes("Left breast, 11 o'clock, core biopsy"), `specimen line wrong: ${report.slice(0, 200)}`);
  assert(report.includes("BREAST, left 11 o'clock, core biopsy - "), 'the diagnosis line does not carry the side and the clock');
  await page.locator('#f-A-specimenName').scrollIntoViewIfNeeded();
  await shot('breast-clock-intake');

  // No side in the request: neither chip is pressed, nothing guessed prints, and Checks asks for it.
  await box.fill('');
  await box.type('breast, 11H lesion, biopsy', { delay: 4 });
  await page.waitForSelector('#intake-preview table tr', { timeout: 5000 });
  page.on('dialog', accept);
  await page.click('#btn-build-parts');
  await page.waitForTimeout(600);
  page.off('dialog', accept);
  const none = await page.locator('.chips[data-field="laterality"] .chip[aria-pressed="true"]').count();
  assert(none === 0, `${none} side chip(s) pressed for a request that names no side`);
  const blank = await page.locator('#report-blocks').innerText();
  assert(blank.includes("Breast, 11 o'clock, core biopsy") && blank.includes("BREAST, 11 o'clock, core biopsy - "), `unstated side printed: ${blank.slice(0, 200)}`);
  assert(!/right/i.test(blank.split(/DIAGNOSIS/)[1] || ''), 'a side was guessed into the diagnosis');
  const checks = (await page.locator('details.checks .issue').allTextContents()).join(' | ');
  assert(/Right or Left/.test(checks), `Checks did not ask for the side (read: ${checks.slice(0, 120)})`);
  await shot('breast-clock-no-side');
  return "Left chip, site 11 o'clock, both lines agree; no side named leaves the chips blank and Checks asks";
});

// Pasted brain and lung parts take the site the request names. Before 2026-09-24 "Brain, left temporal
// tumour" printed the form's "right frontal lobe" and "Lung, RLL, wedge resection" printed "right upper
// lobe, lobectomy". A request naming no site leaves the field blank and Checks asks for it.
await check('pasted brain and lung parts print the site the request names, or none', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const box = page.locator('#meta-specimen');
  const accept = (d) => d.accept();
  const build = async (text) => {
    await box.fill('');
    await box.type(text, { delay: 2 });
    await page.waitForSelector('#intake-preview table tr', { timeout: 5000 });
    page.on('dialog', accept);
    await page.click('#btn-build-parts');
    await page.waitForTimeout(700);
    page.off('dialog', accept);
  };
  await build('(A) Brain, left temporal tumour, biopsy\n(B) Brain, biopsy');
  const siteA = await page.locator('#f-A-site').inputValue();
  assert(siteA === 'Temporal lobe', `part A site read "${siteA}"`);
  const sideA = await page.locator('.chips[data-field="side"] .chip[aria-pressed="true"]').allTextContents();
  assert(sideA.length === 1 && /left/i.test(sideA[0]), `part A side chips pressed: ${JSON.stringify(sideA)}`);
  let report = await page.locator('#report-blocks').innerText();
  assert(report.includes('BRAIN, left temporal lobe, stereotactic biopsy'), `part A diagnosis line wrong: ${report.slice(0, 300)}`);
  assert(report.includes('BRAIN, stereotactic biopsy'), 'part B printed a site the request did not name');
  assert(!/frontal/i.test(report), 'the form default "frontal lobe" reached the report');
  await page.locator('#part-tabs .tab').nth(1).click();
  await page.waitForTimeout(300);
  const siteB = await page.locator('#f-B-site').inputValue();
  const shownB = (await page.locator('#f-B-site option:checked').textContent()).trim();
  assert(siteB === '' && shownB === '—', `part B site read "${siteB}" shown "${shownB}"`);
  const checks = (await page.locator('details.checks .issue').allTextContents()).join(' | ');
  assert(/Choose the site/.test(checks), `Checks did not ask for the site (read: ${checks.slice(0, 160)})`);
  await page.locator('#f-B-site').scrollIntoViewIfNeeded();
  await shot('cns-site-intake');

  await build('Lung, RLL, wedge resection');
  const lat = await page.locator('.chips[data-field="laterality"] .chip[aria-pressed="true"]').allTextContents();
  assert(lat.length === 1 && /Right/.test(lat[0]), `lung side chips pressed: ${JSON.stringify(lat)}`);
  const lobes = await page.locator('.chips[data-field="lobes"] .chip[aria-pressed="true"]').allTextContents();
  assert(lobes.length === 1 && /Lower lobe/.test(lobes[0]), `lobe chips pressed: ${JSON.stringify(lobes)}`);
  const proc = await page.locator('#f-A-procedure').inputValue();
  assert(proc === 'Wedge resection', `procedure read "${proc}"`);
  report = await page.locator('#report-blocks').innerText();
  assert(report.includes('LUNG, right lower lobe, wedge resection'), `lung diagnosis line wrong: ${report.slice(0, 300)}`);
  await page.locator('.chips[data-field="lobes"]').scrollIntoViewIfNeeded();
  await shot('lung-lobe-intake');
  return 'brain A temporal lobe + left, B blank site with Checks; lung right lower lobe, wedge resection';
});

// Frozen sentinel and ovary sides come from the request (2026-09-24): "Left SLN 1" used to print
// "LYMPH NODE, SLN 1" with the side dropped. A request with no side leaves the field blank and Checks
// asks. The same run checks the lower-case diagnosis connector on a duodenal adenoma.
await check('a pasted frozen sentinel node prints its side, or none with a Checks prompt; "with" is lower case', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const box = page.locator('#meta-specimen');
  const accept = (d) => d.accept();
  // A frozen request line never says "frozen" (0 of the 1291 parts in the 2021-2026 FS export), so the
  // sentinel rows arrive on Lymph node excision and the pathologist picks Frozen section on each row.
  const build = async (text, pick = {}) => {
    await box.fill('');
    await box.type(text, { delay: 2 });
    await page.waitForSelector('#intake-preview table tr', { timeout: 5000 });
    for (const [label, id] of Object.entries(pick)) {
      await page.locator(`#intake-preview select[aria-label="Template for part ${label}"]`).selectOption(id);
      await page.waitForTimeout(200);
    }
    page.on('dialog', accept);
    await page.click('#btn-build-parts');
    await page.waitForTimeout(800);
    page.off('dialog', accept);
  };
  const setField = async (id, value) => {
    const chip = page.locator(`.chips[data-field="${id}"] .chip`, { hasText: value }).first();
    if (await chip.count()) { await chip.click(); await page.waitForTimeout(150); return; }
    const el = page.locator(`[data-field="${id}"] select`).first();
    assert(await el.count(), `no ${id} field on the form`);
    await el.selectOption({ label: value });
    await page.waitForTimeout(150);
  };
  await build('(A) Left SLN 1\n(B) Sentinel lymph node', { A: 'frozen_section', B: 'frozen_section' });
  let report = await page.locator('#report-blocks').innerText();
  assert(/\(A\) LYMPH NODE, left SLN 1, excision x frozen section/.test(report), `part A line wrong: ${report.slice(0, 300)}`);
  assert(/\(B\) LYMPH NODE, SLN \d+, excision x frozen section/.test(report), `part B line wrong or sided: ${report.slice(0, 400)}`);
  // Side renders as chips: "Not stated", "Right", "Left".
  const pressed = () => page.locator('.chips[data-field="slnSide"] .chip[aria-pressed="true"]').allTextContents();
  const sideA = await pressed();
  assert(sideA.length === 1 && /Left/.test(sideA[0]), `part A side chips pressed: ${JSON.stringify(sideA)}`);
  await page.locator('#part-tabs .tab').nth(1).click();
  await page.waitForTimeout(300);
  const sideB = await pressed();
  assert(!sideB.some((t) => /Right|Left/.test(t)), `part B side chips pressed: ${JSON.stringify(sideB)}`);
  const checks = (await page.locator('details.checks .issue').allInnerTexts()).join(' | ');
  assert(/Choose Right or Left: no side is set for the sentinel node/.test(checks), `Checks did not ask for the side (read: ${checks.slice(0, 200)})`);
  await page.locator('.chips[data-field="slnSide"]').scrollIntoViewIfNeeded();
  await shot('frozen-sln-side');

  await build('Duodenum, D2, biopsy');
  await setField('neoplasia', 'Adenoma, low grade dysplasia');
  await page.waitForTimeout(300);
  report = await page.locator('#report-blocks').innerText();
  assert(report.includes('TUBULAR ADENOMA with LOW GRADE DYSPLASIA'), `duodenal line wrong: ${report.slice(-300)}`);
  assert(!/\bWITH\b/.test(report), 'a capital WITH reached the report');
  await shot('duodenal-with');
  return 'A "left SLN 1", B no side with Checks prompt; duodenal "TUBULAR ADENOMA with LOW GRADE DYSPLASIA"';
});

// Benign batch 1 (2026-09-24): soft tissue, abscess / granulation tissue and bone / joint from a pasted
// request. Each builds the part from the LIS line, sets the fields a pathologist would, and reads the report.
const pasteAndBuild = async (text) => {
  const box = page.locator('#meta-specimen');
  const accept = (d) => d.accept();
  await box.fill('');
  await box.type(text, { delay: 2 });
  await page.waitForSelector('#intake-preview table tr', { timeout: 5000 });
  const routed = await page.locator('#intake-preview select[aria-label="Template for part A"]').inputValue();
  page.on('dialog', accept);
  await page.click('#btn-build-parts');
  await page.waitForTimeout(800);
  page.off('dialog', accept);
  return routed;
};
const pickField = async (id, value) => {
  // A chip reads "<key digit><label>"; match the label exactly so "Amplified" is not "Not amplified".
  const exact = new RegExp(`^\\s*\\d*\\s*${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);
  const chip = page.locator(`.chips[data-field="${id}"] .chip`).filter({ hasText: exact }).first();
  if (await chip.count()) { await chip.click(); await page.waitForTimeout(200); return; }
  const el = page.locator(`[data-field="${id}"] select`).first();
  assert(await el.count(), `no ${id} field on the form`);
  await el.selectOption({ label: value });
  await page.waitForTimeout(200);
};
const reportText = () => page.locator('#report-blocks').innerText();
const checksText = async () => (await page.locator('details.checks .issue').allInnerTexts()).join(' | ');

await check('soft tissue: a pasted excision prints its own site and no guessed lipoma; MDM2 amplification reaches the comment', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const routed = await pasteAndBuild('Soft tissue, right thigh, excision');
  assert(routed === 'soft_tissue_benign', `routed to ${routed}`);
  let report = await reportText();
  assert(report.includes('SOFT TISSUE, right thigh, excision - LIPOMA'), `diagnosis line wrong: ${report.slice(-300)}`);
  assert(!/thigh lipoma/i.test(report), 'the form default "lipoma" reached the site');
  await pickField('diagnosis', 'Atypical lipomatous tumour – see comment');
  await pickField('mdm2', 'Amplified');
  report = await reportText();
  assert(report.includes('SOFT TISSUE, right thigh, excision - ATYPICAL LIPOMATOUS TUMOUR'), `ALT line wrong: ${report.slice(-400)}`);
  assert(report.includes('The atypical lipomatous tumour shows MDM2 amplification.'), 'the MDM2 comment did not print');
  await page.locator('[data-field="mdm2"]').first().scrollIntoViewIfNeeded();
  await shot('soft-tissue-alt');
  return 'right thigh excision, no lipoma guess; ALT with MDM2 amplification and comment';
});

await check('breast margins: "Breast, left superior margin" opens as left superior; typing or switching the form follows the line', async () => {
  // Phase 63 (2026-10-10): the line opened Generic, and the excision form kept its right / superior defaults.
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const routed = await pasteAndBuild('(A) Breast, left superior margin, excision (B) Breast, left inferior margin, excision');
  assert(routed === 'breast_excision', `routed to ${routed}`);
  const box = page.locator('[data-field="specimenName"] input').first();
  assert(await box.inputValue() === 'Breast, left superior margin, excision', `specimen as received reads "${await box.inputValue()}"`);
  let report = await reportText();
  assert(report.includes('(A) LEFT BREAST, superior margin, resection - NO EVIDENCE OF MALIGNANCY'), `part A line wrong: ${report.slice(-400)}`);
  assert(report.includes('(B) LEFT BREAST, inferior margin, resection'), `part B line wrong: ${report.slice(-400)}`);
  assert(!/RIGHT BREAST/.test(report), 'a default right side printed');
  // Typing the specimen as received moves Side and Margin in place; the cursor stays in the box.
  await box.fill('Breast, right medial margin');
  await page.waitForTimeout(300);
  report = await reportText();
  assert(report.includes('(A) RIGHT BREAST, medial margin, resection'), `the typed line did not move the fields: ${report.slice(-400)}`);
  assert(await box.evaluate((n) => n === document.activeElement), 'the specimen box lost focus');
  const marginNow = await page.locator('[data-field="margin"] select').first().inputValue();
  assert(marginNow === 'Medial', `the margin select reads ${marginNow}`);
  await pickField('side', 'Left');
  const flagged = await checksText();
  assert(flagged.includes('The specimen as received says right: choose Right for the side.'), `no side check: ${flagged}`);
  // A bare "Left superior margin" stays Generic; switched to the breast form it keeps its line.
  assert(await pasteAndBuild('Left superior margin') === 'generic', 'a bare margin left Generic');
  await page.locator('select.part-template').first().selectOption('breast_excision');
  await page.waitForTimeout(800);
  report = await reportText();
  assert(report.includes('LEFT BREAST, superior margin, resection - NO EVIDENCE OF MALIGNANCY'), `switched part lost its line: ${report.slice(-400)}`);
  assert(await page.locator('[data-field="specimenName"] input').first().inputValue() === 'Left superior margin', 'the switched part has no specimen as received');
  return 'pasted lines open left superior / inferior; typing moves side and margin with focus kept; a mismatch is checked; Generic to breast keeps the line';
});

await check('brain biopsy: a solitary fibrous tumour shows its own block and grades on the mitotic count and necrosis', async () => {
  // Phase 64 (2026-10-10, user request): the brain biopsy diagnosis list had no solitary fibrous tumour.
  const routed = await pasteAndBuild('Dura, left convexity tumour');
  assert(routed === 'cns_biopsy', `routed to ${routed}`);
  await pickField('finding', 'Solitary fibrous tumour');
  // Hidden fields stay in the DOM with the class "hidden", so read the field wrappers' classes.
  const hidden = async (id) => /\bhidden\b/.test(await page.locator(`.field[data-field="${id}"]`).first().getAttribute('class'));
  assert(!(await hidden('sftMitoses')), 'the solitary fibrous tumour block did not appear');
  assert(await hidden('mgSubtype'), 'the meningioma block stayed on the form');
  let report = await reportText();
  assert(/DURA, left, [^\n]* - SOLITARY FIBROUS TUMOUR\n/.test(report), `ungraded line wrong: ${report.slice(-400)}`);
  const flagged = await checksText();
  assert(flagged.includes('record the mitotic count'), `no mitotic count check: ${flagged}`);
  await page.locator('[data-field="sftMitoses"] input').first().fill('7');
  await page.waitForTimeout(300);
  await pickField('sftIhc', 'STAT6 strong diffuse nuclear');
  await pickField('sftIhc', 'EMA negative');
  report = await reportText();
  assert(report.includes('SOLITARY FIBROUS TUMOUR, CNS WHO grade 2'), `grade 2 line wrong: ${report.slice(-400)}`);
  assert(report.includes('Mitoses number 7 per 10 high-power fields.'), 'the mitotic sentence is missing');
  assert(report.includes('On immunohistochemistry, the tumour cells show strong diffuse nuclear STAT6 expression. They are negative for EMA.'), `stain sentence wrong: ${report.slice(-600)}`);
  await pickField('sftNecrosis', 'Present');
  report = await reportText();
  assert(report.includes('SOLITARY FIBROUS TUMOUR, CNS WHO grade 3') && report.includes('- CNS WHO grade 3'), `grade 3 line wrong: ${report.slice(-400)}`);
  await page.locator('[data-field="sftMitoses"]').first().scrollIntoViewIfNeeded();
  await shot('cns-solitary-fibrous-tumour');
  return 'dural line on the brain form; its own block in place of the meningioma one; ungraded until counted; grade 2 at 7 mitoses, grade 3 with necrosis';
});

await check('abscess / granulation tissue: a pasted pilonidal sinus prints the house line and the hair-shaft sentence', async () => {
  const routed = await pasteAndBuild('Pilonidal sinus');
  assert(routed === 'abscess_granulation', `routed to ${routed}`);
  await pickField('diagnosis', 'Sinus tract');
  await pickField('foreignMaterial', 'Hair shafts');
  const report = await reportText();
  assert(report.includes('SKIN, pilonidal sinus - PILONIDAL SINUS'), `diagnosis line wrong: ${report.slice(-300)}`);
  assert(report.includes('Hair shafts engulfed by foreign-body giant cells are seen in the wall of the sinus tract.'), 'hair-shaft sentence missing');
  assert(report.includes('There is no evidence of dysplasia or malignancy.'), 'closing sentence missing');
  await page.locator('[data-field="foreignMaterial"]').first().scrollIntoViewIfNeeded();
  await shot('abscess-pilonidal');
  return 'pilonidal sinus line, hair shafts, house closing';
});

await check('bone / joint: revision synovium lists synovial diagnoses; a vertebral metastasis asks for its IHC until typed', async () => {
  let routed = await pasteAndBuild('Synovium, left hip, revision THR');
  assert(routed === 'bone_joint', `synovium routed to ${routed}`);
  const opts = await page.locator('[data-field="diagnosis"] select option').allTextContents();
  assert(opts.includes('Wear debris reaction') && !opts.includes('Osteoarthritis'), `synovium diagnosis list: ${opts.join(', ')}`);
  let report = await reportText();
  assert(report.includes('SYNOVIUM, left hip, revision arthroplasty - CHRONIC SYNOVITIS; NO EVIDENCE OF INFECTION'), `synovium line wrong: ${report.slice(-300)}`);
  await page.locator('[data-field="diagnosis"]').first().scrollIntoViewIfNeeded();
  await shot('bone-synovium-revision');

  routed = await pasteAndBuild('Bone, L3 vertebral biopsy');
  assert(routed === 'bone_joint', `vertebral biopsy routed to ${routed}`);
  await pickField('diagnosis', 'Metastatic carcinoma');
  let checks = await checksText();
  assert(/record the immunohistochemistry that supports it/.test(checks), `Checks did not ask for the IHC (read: ${checks.slice(0, 200)})`);
  await page.fill('#f-A-ihcPositive', 'CK7, TTF-1');
  await page.waitForTimeout(400);
  checks = await checksText();
  assert(!/record the immunohistochemistry/.test(checks), 'the IHC prompt stayed after the panel was typed');
  report = await reportText();
  assert(report.includes('BONE, L3 vertebral, biopsy - METASTATIC ADENOCARCINOMA; see comment'), `metastasis line wrong: ${report.slice(-300)}`);
  assert(report.includes('the tumour cells are positive for CK7 and TTF-1'), 'typed IHC did not reach the microscopy');
  await page.locator('#f-A-ihcPositive').scrollIntoViewIfNeeded();
  await shot('bone-vertebral-metastasis');
  return 'synovium list and line; L3 metastasis Checks prompt cleared by CK7, TTF-1';
});

// Benign batch 2 (2026-09-24): products of gestation on the endometrial form, and a standalone tube on the
// benign uterus form, each from a pasted request.
await check('products of gestation: a pasted tissue mass asks for the villi, then prints the house line', async () => {
  const routed = await pasteAndBuild('Tissue mass per vagina');
  assert(routed === 'endometrial_biopsy', `routed to ${routed}`);
  const type = await page.locator('[data-field="specimenType"] select').first().inputValue();
  assert(type === 'Tissue mass, per vaginam', `specimen type read "${type}"`);
  let checks = await checksText();
  assert(/Chorionic villi: record present or absent/.test(checks), `Checks did not ask for the villi (read: ${checks.slice(0, 200)})`);
  await pickField('villi', 'Present');
  let report = await reportText();
  assert(report.includes('TISSUE MASS, per vaginam - PRODUCTS OF GESTATION confirmed'), `diagnosis line wrong: ${report.slice(-300)}`);
  assert(/- Chorionic villi\s+- Present/.test(report) && report.includes('- Decidua: Present'), `checklist microscopy missing: ${report.slice(0, 400)}`);
  assert(!/CONCEPTION|conception/.test(report), 'the report says conception');
  await page.locator('[data-field="villi"]').first().scrollIntoViewIfNeeded();
  await shot('pog-villi-present');
  await pickField('villi', 'Absent');
  report = await reportText();
  assert(report.includes('TISSUE MASS, per vaginam - DECIDUA only'), `no-villi line wrong: ${report.slice(-300)}`);
  checks = await checksText();
  assert(/an ectopic pregnancy should be suspected/.test(checks), `Checks did not warn about an ectopic (read: ${checks.slice(0, 200)})`);
  await shot('pog-no-villi');
  return 'per vaginam type pre-filled; villi prompt; confirmed line; DECIDUA only with the ectopic warning';
});

// Cervical polyps and endometrial aspirates (user request, 2026-10-05).
await check('cervical polyp and endometrial aspirate: pasted lines open their forms with the house lines', async () => {
  const valueOf = async (id) => {
    const sel = page.locator(`[data-field="${id}"] select`);
    if (await sel.count()) return sel.first().inputValue();
    return (await page.locator(`.chips[data-field="${id}"] .chip[aria-pressed="true"]`).allTextContents()).join('|');
  };
  let routed = await pasteAndBuild('Cervical polyp');
  assert(routed === 'cervical_biopsy', `polyp routed to ${routed}`);
  const type = await valueOf('specimenType');
  assert(/Cervical polyp/.test(type), `specimen type read "${type}"`);
  assert(await page.locator('.field[data-field="polypType"]:visible').count() === 1, 'no polyp type field');
  assert(await page.locator('.field[data-field="tissue"]:visible').count() === 0, 'the biopsy tissue picker shows on a polyp');
  let report = await reportText();
  assert(report.includes('CERVIX, polypectomy - ENDOCERVICAL POLYP') && !report.includes('ENDOCERVICAL POLYP;'), `polyp line wrong: ${report.slice(-300)}`);
  assert(report.includes('lined by mucinous columnar epithelium and set in a fibrovascular stroma'), `polyp microscopy wrong: ${report.slice(0, 400)}`);
  await pickField('polypType', 'Decidual polyp');
  report = await reportText();
  assert(report.includes('CERVIX, polypectomy - DECIDUAL POLYP') && report.includes('decidualised cells'), `decidual polyp wrong: ${report.slice(-300)}`);
  await page.locator('[data-field="polypType"]').first().scrollIntoViewIfNeeded();
  await shot('cervical-decidual-polyp');

  routed = await pasteAndBuild('Endometrial aspirate');
  assert(routed === 'endometrial_biopsy', `aspirate routed to ${routed}`);
  const sample = await valueOf('specimenType');
  assert(/Endometrial aspirate/.test(sample), `sample type read "${sample}"`);
  report = await reportText();
  assert(report.includes('ENDOMETRIUM, aspirate - PROLIFERATIVE ENDOMETRIUM') && !report.includes('PROLIFERATIVE ENDOMETRIUM;'), `aspirate line wrong: ${report.slice(-300)}`);
  assert(!/curettings/i.test(report), 'curettings in an aspirate report');
  await shot('endometrial-aspirate');
  return 'polyp pre-filled; ENDOCERVICAL then DECIDUAL POLYP lines; aspirate line with no trailing negative';
});

// Vulval and vaginal biopsies in the cervical form, with galleries (Phase 70, pulled by the user 2026-10-12).
await check('vulval and vaginal biopsies: pasted lines open the cervical form on their own fields; dVIN with p53; the p53 and Paget stain galleries open', async () => {
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) === 1;
  const valueOf = async (id) => {
    const sel = page.locator(`[data-field="${id}"] select`);
    if (await sel.count()) return sel.first().inputValue();
    return (await page.locator(`.chips[data-field="${id}"] .chip[aria-pressed="true"]`).allTextContents()).join('|');
  };
  const gallery = async (id, expected, name) => {
    await page.locator(`.field[data-field="${id}"] .ref-toggle`).first().click();
    await page.waitForSelector(`#ref-drawer[data-active-field="${id}"] .ref-panel img`, { timeout: 5000 });
    const pics = page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel img`);
    const n = await pics.count();
    assert(n === expected, `${id} gallery holds ${n} photos, expected ${expected}`);
    for (let i = 0; i < n; i++) await pics.nth(i).scrollIntoViewIfNeeded();   // the photos load lazily
    await page.waitForFunction((fid) => [...document.querySelectorAll(`#ref-drawer[data-active-field="${fid}"] .ref-panel img`)].every((i) => i.complete && i.naturalWidth > 0), id, { timeout: 8000 });
    await page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel`).first().scrollIntoViewIfNeeded();
    await shot(name);
    await page.locator(`.field[data-field="${id}"] .ref-toggle`).first().click();
  };
  let routed = await pasteAndBuild("Vulva, left 3 o'clock, punch biopsy");
  assert(routed === 'cervical_biopsy', `vulval punch routed to ${routed}`);
  const type = await valueOf('specimenType');
  assert(/Vulval biopsy/.test(type), `specimen type read "${type}"`);
  assert(!(await shows('tissue')) && !(await shows('squamous')) && await shows('vulvaSquamous') && await shows('p53'), 'the vulval fields are not the ones showing');
  await pickField('vulvaSquamous', 'Differentiated VIN (HPV-independent)');
  await pickField('p53', 'Mutant-type: basal overexpression');
  let report = await reportText();
  assert(report.includes("VULVA, left 3 o'clock, punch biopsy - DIFFERENTIATED VULVAL INTRAEPITHELIAL NEOPLASIA (dVIN), HPV-independent"), `dVIN line wrong: ${report.slice(-300)}`);
  assert(report.includes('supporting differentiated VIN'), `p53 sentence missing: ${report.slice(0, 600)}`);
  await gallery('p53', 7, 'vulva-p53-gallery');
  await pickField('vulvaSquamous', 'Negative');
  await pickField('paget', 'Primary, intraepithelial');
  assert(await shows('pagetStains'), 'no Paget stains field');
  await gallery('pagetStains', 5, 'vulva-paget-stains-gallery');
  report = await reportText();
  assert(report.includes('EXTRAMAMMARY PAGET DISEASE, intraepithelial'), `Paget line wrong: ${report.slice(-300)}`);

  routed = await pasteAndBuild('Vaginal vault biopsy');
  assert(routed === 'cervical_biopsy', `vault biopsy routed to ${routed}`);
  assert(/Vaginal biopsy/.test(await valueOf('specimenType')), 'the vaginal type is not pre-filled');
  report = await reportText();
  assert(report.includes('VAGINA, vault, biopsy - NO EVIDENCE OF SQUAMOUS INTRAEPITHELIAL LESION OR MALIGNANCY'), `vault line wrong: ${report.slice(-300)}`);
  await shot('vagina-vault-negative');
  return 'vulval punch pre-filled with its own fields; dVIN line and p53 sentence; p53 gallery 7 photos; Paget stains gallery 5 photos; vault negative line';
});

// Lymph node for lymphoma and GI / oral GVHD biopsies (Phase 71, pulled by the user 2026-10-14).
await check('lymph node for lymphoma: "?lymphoma" opens the lymphoma form on its site; Hans reads CD10, BCL6 and MUM1; a plain node keeps the node form', async () => {
  let routed = await pasteAndBuild('Lymph node, left neck, excision ?lymphoma');
  assert(routed === 'lymphoma_node', `routed to ${routed}`);
  const site = await page.locator('#f-A-site').inputValue();
  assert(site === 'Left neck', `site read "${site}"`);
  for (const marker of ['CD10', 'BCL6', 'MUM1']) await pickField('panel', marker);
  let report = await reportText();
  assert(report.includes('LYMPH NODE, left neck, excision') && report.includes('- DIFFUSE LARGE B-CELL LYMPHOMA, NOS, GCB type'), `GCB line wrong: ${report.slice(-400)}`);
  await pickField('r_CD10', 'Negative');
  report = await reportText();
  assert(report.includes('- DIFFUSE LARGE B-CELL LYMPHOMA, NOS, non-GCB type'), `non-GCB line wrong: ${report.slice(-400)}`);
  assert(report.includes('- Cell of origin (Hans algorithm): Non-GCB type'), 'the Hans line is missing from the stain list');
  assert(report.includes('The cell of origin is assigned by the Hans immunohistochemical algorithm (CD10, BCL6 and MUM1).'), 'the method sentence is missing');
  await page.locator('[data-field="panel"]').first().scrollIntoViewIfNeeded();
  await shot('lymphoma-dlbcl-hans');
  routed = await pasteAndBuild('Lymph node, left neck, excision');
  assert(routed === 'lymph_node', `a node with no lymphoma question routed to ${routed}`);
  return 'left neck pre-filled; GCB then non-GCB on CD10; Hans line and method sentence; plain node stays on the node form';
});

await check('GI and oral GVHD: "?GVHD" opens the GVHD form; crypt dropout reads grade 2; Possible hides the grade; a lip shows the oral and salivary fields', async () => {
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) === 1;
  let routed = await pasteAndBuild('Sigmoid colon, biopsy ?GVHD');
  assert(routed === 'gvhd_biopsy', `colon routed to ${routed}`);
  assert(await shows('apoptosis') && await shows('cryptLoss') && !(await shows('oralFeatures')), 'the gut fields are not the ones showing');
  await pickField('apoptosis', 'At least one per piece');
  await pickField('cryptLoss', 'Individual crypts');
  let report = await reportText();
  assert(report.includes('SIGMOID COLON, biopsy:') && report.includes('- CRYPT APOPTOSIS AND CRYPT DROPOUT, likely GRAFT-VERSUS-HOST DISEASE (grade 2).'), `likely line wrong: ${report.slice(-300)}`);
  assert(report.includes('Apoptotic bodies are seen in the basal crypt epithelium of every piece.'), `apoptosis sentence missing: ${report.slice(0, 400)}`);
  await pickField('nih', 'Possible GVHD');
  assert(!(await shows('grade')), 'the grade still shows with Possible GVHD');
  report = await reportText();
  assert(report.includes('- CRYPT APOPTOSIS AND CRYPT DROPOUT, possible GRAFT-VERSUS-HOST DISEASE (please see description).'), `possible line wrong: ${report.slice(-300)}`);
  const checks = await checksText();
  assert(/name the other explanations in the differential/.test(checks), `Checks did not ask for the differential (read: ${checks.slice(0, 200)})`);
  await page.locator('[data-field="nih"]').first().scrollIntoViewIfNeeded();
  await shot('gvhd-colon-possible');

  routed = await pasteAndBuild('Lower lip, biopsy ?chronic GVHD');
  assert(routed === 'gvhd_biopsy', `lip routed to ${routed}`);
  assert(await shows('oralFeatures') && await shows('salivaryFeatures') && !(await shows('apoptosis')), 'the oral and salivary fields are not the ones showing');
  await pickField('oralFeatures', 'Lichenoid interface inflammation');
  await pickField('salivaryFeatures', 'Periductal lymphocytic inflammation');
  report = await reportText();
  assert(report.includes('LIP, lower, biopsy:') && report.includes('- LICHENOID MUCOSITIS AND LYMPHOCYTIC SIALADENITIS, likely CHRONIC GRAFT-VERSUS-HOST DISEASE.'), `lip line wrong: ${report.slice(-300)}`);
  await page.locator('[data-field="salivaryFeatures"]').first().scrollIntoViewIfNeeded();
  await shot('gvhd-lip-salivary');
  return 'colon grade 2 line; Possible hides the grade and asks for the differential; lip opens on oral and salivary fields with the chronic line';
});

// Colonic polyp descriptions and malignant polyp levels (user request, 2026-10-05).
await check('colonic polyp: serrated and high grade descriptions; Haggitt level on a pasted polypectomy', async () => {
  const visible = (id) => page.locator(`.field[data-field="${id}"]:visible`).count();
  const routed = await pasteAndBuild('Sigmoid colon, polypectomy');
  assert(routed === 'colonic_polyp', `routed to ${routed}`);
  await pickField('type', 'Sessile serrated lesion / adenoma');
  assert(await visible('sslFeatures') === 1, 'no SSL features field');
  let report = await reportText();
  assert(report.includes('architecturally distorted serrated crypts, which show basal dilatation and serration extending into the crypt bases'), `SSL microscopy wrong: ${report.slice(0, 400)}`);
  await pickField('type', 'Traditional serrated adenoma');
  assert(await visible('tsaFeatures') === 1 && await visible('sslFeatures') === 0, 'TSA / SSL feature fields wrong');
  report = await reportText();
  assert(report.includes('villiform architecture, slit-like serrations and ectopic crypt foci, lined by tall columnar cells'), `TSA microscopy wrong: ${report.slice(0, 400)}`);
  await pickField('type', 'Tubular adenoma');
  await pickField('dysplasia', 'High grade dysplasia');
  assert(await visible('hgdFeatures') === 1 && await visible('hgdFocal') === 1, 'no high grade fields');
  await page.check('#f-A-hgdFocal');
  await page.waitForTimeout(200);
  report = await reportText();
  assert(report.includes('TUBULAR ADENOMA with focal HIGH GRADE DYSPLASIA'), `focal diagnosis wrong: ${report.slice(-300)}`);
  assert(report.includes('There is focal high grade dysplasia, showing cribriform and back-to-back glands'), `focal microscopy wrong: ${report.slice(0, 400)}`);
  await page.locator('[data-field="hgdFeatures"]').first().scrollIntoViewIfNeeded();
  await shot('colonic-focal-hgd');
  await page.uncheck('#f-A-hgdFocal');
  await pickField('dysplasia', 'Invasive adenocarcinoma');
  await page.evaluate(() => document.querySelectorAll('details').forEach((d) => { if (d.querySelector('[data-field="haggitt"]')) d.open = true; }));
  assert(await visible('haggitt') === 1 && await visible('kikuchi') === 1, 'levels hidden on a pasted polypectomy (specimen kind not filled?)');
  await pickField('haggitt', 'Level 2 (neck)');
  report = await reportText();
  assert(report.includes('Invasion extends into the submucosa at the neck of the polyp (Haggitt level 2).'), `Haggitt sentence missing: ${report.slice(0, 600)}`);
  assert(report.includes('submucosal invasion (Haggitt level 2)'), `Haggitt not in the diagnosis: ${report.slice(-300)}`);
  await page.locator('[data-field="haggitt"]').first().scrollIntoViewIfNeeded();
  await shot('colonic-haggitt');
  await pickField('caKind', 'Biopsy of mass');
  assert(await visible('haggitt') === 0 && await visible('invasionDepth') === 0, 'levels show on a biopsy of a mass');
  return 'SSL and TSA features printed; focal HGD line; Haggitt level 2 as the depth sentence and in the diagnosis; hidden on a biopsy';
});

await check('fallopian tube: a pasted salpingectomy and a paratubal cyst open the tube fields only', async () => {
  let routed = await pasteAndBuild('Left fallopian tube, salpingectomy');
  assert(routed === 'uterus_benign', `salpingectomy routed to ${routed}`);
  const name = await page.locator('[data-field="specimenName"] select').first().inputValue();
  assert(name === 'Left fallopian tube, salpingectomy', `specimen read "${name}"`);
  for (const id of ['leiomyomaSize', 'weight', 'endometriumThickness', 'ovarySize']) {
    assert(await page.locator(`.field[data-field="${id}"]:visible`).count() === 0, `${id} shows on a tube part`);
  }
  assert(await page.locator('.field[data-field="tubeFindings"]:visible').count() === 1, 'no tube findings field');
  await page.fill('#f-A-tubeSize', '5 x 0.6');
  await page.fill('#f-A-cystSize', '2');
  await pickField('tubeFindings', 'Paratubal cyst');
  await page.waitForTimeout(300);
  let report = await reportText();
  assert(report.includes('Received in formalin is a left fallopian tube measuring 5 cm in length and 0.6 cm in diameter. A thin-walled paratubal cyst measuring 2 cm is attached.'), `macro wrong: ${report.slice(0, 400)}`);
  assert(report.includes('(3) Paratubal cyst.'), 'no paratubal cyst block');
  assert(report.includes('Left FALLOPIAN TUBE, salpingectomy - PARATUBAL CYST'), `diagnosis line wrong: ${report.slice(-300)}`);
  assert(!/leiomyoma|endometri|cervix/i.test(report), 'uterus wording reached a tube report');
  await page.locator('[data-field="tubeFindings"]').first().scrollIntoViewIfNeeded();
  await shot('tube-salpingectomy');

  routed = await pasteAndBuild('FALLOPIAN TUBE, right paratubal cyst, excision');
  assert(routed === 'uterus_benign', `paratubal cyst routed to ${routed}`);
  const sideChip = await page.locator('.chips[data-field="paratubalSide"] .chip[aria-pressed="true"]').allTextContents();
  const sideSel = await page.locator('[data-field="paratubalSide"] select').count() ? await page.locator('[data-field="paratubalSide"] select').first().inputValue() : '';
  assert((sideChip.length === 1 && /Right/.test(sideChip[0])) || sideSel === 'Right', `side read ${JSON.stringify(sideChip)} / "${sideSel}"`);
  report = await reportText();
  assert(report.includes('Right paratubal cyst, excision'), `specimen line wrong: ${report.slice(0, 160)}`);
  assert(report.includes('FALLOPIAN TUBE, right paratubal cyst, excision - PARATUBAL CYST'), `paratubal line wrong: ${report.slice(-300)}`);
  await page.locator('[data-field="paratubalSide"]').first().scrollIntoViewIfNeeded();
  await shot('tube-paratubal-cyst');

  routed = await pasteAndBuild('Left ovary and fallopian tube');
  // Phase 74 (2026-10-23): a tube-and-ovary line opens the benign tube and ovary form, not the uterus form.
  assert(routed === 'adnexa_benign', `a line naming the ovary routed to ${routed}`);
  return 'left salpingectomy with cyst, uterus fields hidden; right paratubal cyst sided; ovary line opens the tube and ovary form';
});

// Phase 74 (2026-10-23): the benign tube and ovary form from a pasted request. The side and a risk-reducing
// indication come from the line, SEE-FIM follows the indication, and the stains show with a p53 signature.
await check('tube and ovary: a pasted RRSO opens its own form, bilateral, risk-reducing and SEE-FIM; a p53 signature prints', async () => {
  const chosen = async (id) => {
    const chips = await page.locator(`.chips[data-field="${id}"] .chip[aria-pressed="true"]`).allTextContents();
    if (chips.length) return chips.map((c) => c.replace(/^\s*\d*\s*/, '').trim()).join(',');
    const sel = page.locator(`[data-field="${id}"] select`).first();
    return (await sel.count()) ? sel.inputValue() : '';
  };
  let routed = await pasteAndBuild('Bilateral tubes and ovaries, RRSO');
  assert(routed === 'adnexa_benign', `RRSO routed to ${routed}`);
  for (const [id, want] of [['side', 'Bilateral'], ['indication', 'Risk-reducing'], ['sampling', 'Entirely submitted (SEE-FIM)']]) {
    const got = await chosen(id);
    assert(got === want, `${id} read "${got}", expected "${want}"`);
  }
  let report = await reportText();
  assert(report.includes('Received in formalin is a risk-reducing bilateral salpingo-oophorectomy specimen.'), `macro wrong: ${report.slice(0, 400)}`);
  assert(report.includes('(SEE-FIM protocol)'), 'SEE-FIM sentence missing');
  assert(report.includes('BILATERAL FALLOPIAN TUBES AND OVARIES, risk-reducing bilateral salpingo-oophorectomy - NO EVIDENCE OF MALIGNANCY OR STIC'), `diagnosis line wrong: ${report.slice(-300)}`);
  assert(await page.locator('.field[data-field="p53Pattern"]:visible').count() === 1, 'p53 field hidden on a risk-reducing specimen');
  await pickField('tubeFindings', 'p53 signature');
  await pickField('p53Pattern', 'Aberrant \u2013 overexpression');
  await page.waitForTimeout(300);
  report = await reportText();
  assert(report.includes('The features are those of a p53 signature.'), `p53 signature sentence missing: ${report.slice(0, 900)}`);
  assert(report.includes('There is no evidence of STIC or invasive malignancy.'), 'p53 signature closer missing');
  assert(report.includes('- p53 SIGNATURE; NO EVIDENCE OF MALIGNANCY'), `p53 signature diagnosis wrong: ${report.slice(-300)}`);
  await page.locator('[data-field="p53Pattern"]').first().scrollIntoViewIfNeeded();
  await shot('adnexa-rrso-p53-signature');
  routed = await pasteAndBuild('Right salpingo-oophorectomy');
  assert(routed === 'adnexa_benign', `salpingo-oophorectomy routed to ${routed}`);
  assert(await chosen('side') === 'Right', 'side not read from a right salpingo-oophorectomy');
  assert(await page.locator('.field[data-field="p53Pattern"]:visible').count() === 0, 'p53 field shows with no lesion and no risk-reducing indication');
  return 'RRSO bilateral, risk-reducing, SEE-FIM; p53 signature sentence, closer and diagnosis; right salpingo-oophorectomy sided with the stains hidden';
});

// Phase 81 (2026-10-27): a hysteroscopic fibroid line opens the morcellated / hysteroscopic form, all embedded
// and with the cautery field; a morcellated fibroid line reads as a morcellated myomectomy with the fragmentation
// comment, and bizarre nuclei bring RCPath's caveat and sampling advice. A plain fibroid line keeps the uterus form.
await check('morcellated fibroid: a hysteroscopic line opens its own form, all embedded; a morcellated myomectomy prints the fragmentation comment and the bizarre nuclei caveat', async () => {
  const chosen = async (id) => {
    const chips = await page.locator(`.chips[data-field="${id}"] .chip[aria-pressed="true"]`).allTextContents();
    if (chips.length) return chips.map((c) => c.replace(/^\s*\d*\s*/, '').trim()).join(',');
    const sel = page.locator(`[data-field="${id}"] select`).first();
    return (await sel.count()) ? sel.inputValue() : '';
  };
  let routed = await pasteAndBuild('Submucosal fibroid, hysteroscopic resection');
  assert(routed === 'uterus_morcellated', `hysteroscopic fibroid routed to ${routed}`);
  for (const [id, want] of [['procedure', 'Hysteroscopic excision'], ['sampling', 'All embedded']]) {
    const got = await chosen(id);
    assert(got === want, `${id} read "${got}", expected "${want}"`);
  }
  let report = await reportText();
  assert(report.includes('Received in formalin are multiple fragments of tan tissue.'), `macro wrong: ${report.slice(0, 400)}`);
  assert(report.includes('UTERUS, submucosal fibroid, hysteroscopic excision - LEIOMYOMA'), `diagnosis line wrong: ${report.slice(-300)}`);
  assert(!report.includes('Fragmentation of the'), 'fragmentation comment printed unasked for a hysteroscopic excision');
  assert(await page.locator('.field[data-field="cautery"]:visible').count() === 1, 'cautery field hidden at hysteroscopy');
  await shot('morcellated-hysteroscopic');
  routed = await pasteAndBuild('Uterus, morcellated fibroid');
  assert(routed === 'uterus_morcellated', `morcellated fibroid routed to ${routed}`);
  assert(await chosen('procedure') === 'Morcellated myomectomy', 'procedure not read as a morcellated myomectomy');
  assert(await page.locator('.field[data-field="cautery"]:visible').count() === 0, 'cautery field shows on a morcellated specimen');
  report = await reportText();
  assert(report.includes('Received in formalin are multiple morcellated fragments of firm whitish tissue.'), `macro wrong: ${report.slice(0, 400)}`);
  assert(report.includes('Fragmentation of the morcellated specimen precludes assessment of the tumour border and the serosa.'), 'fragmentation comment missing');
  await pickField('leiomyomaType', 'With bizarre nuclei');
  await page.waitForTimeout(300);
  report = await reportText();
  assert(report.includes('- LEIOMYOMA with BIZARRE NUCLEI; see comment'), `bizarre nuclei diagnosis wrong: ${report.slice(-400)}`);
  assert(report.includes('can be made with confidence only if the lesion has been completely removed.'), 'bizarre nuclei caveat missing');
  const flagged = await checksText();
  assert(flagged.includes('RCPath advises sampling more of the specimen.'), `sampling advice missing from Checks: ${flagged}`);
  await page.locator('[data-field="leiomyomaType"]').first().scrollIntoViewIfNeeded();
  await shot('morcellated-bizarre-nuclei');
  routed = await pasteAndBuild('Submucosal fibroid');
  assert(routed === 'uterus_benign', `plain submucosal fibroid routed to ${routed}`);
  return 'hysteroscopic line: own form, all embedded, cautery shown, no fragmentation comment; morcellated line: myomectomy, fragmentation comment, bizarre nuclei caveat and RCPath sampling advice; a plain submucosal fibroid keeps the uterus form';
});

// Phase 75 (2026-10-23): a pituitary line opens the PitNET form (Endocrine), not Generic or the Glioma
// form. The synoptic carries the lineage, and the stains sit in the histology paragraph; picking a
// tumour type moves the lineage transcription factors with it. No glioma wording reaches the report.
await check('PitNET: a pasted pituitary adenoma opens the PitNET form with its lineage; the type moves the transcription factors', async () => {
  const chosen = async (id) => {
    const chips = await page.locator(`.chips[data-field="${id}"] .chip[aria-pressed="true"]`).allTextContents();
    if (chips.length) return chips.map((c) => c.replace(/^\s*\d*\s*/, '').trim()).join(',');
    const sel = page.locator(`[data-field="${id}"] select`).first();
    return (await sel.count()) ? sel.inputValue() : '';
  };
  const routed = await pasteAndBuild('Pituitary adenoma, transsphenoidal excision');
  assert(routed === 'pituitary_net', `pituitary adenoma routed to ${routed}`);
  assert(await chosen('procedure') === 'Transsphenoidal resection', 'procedure not read from the line');
  let report = await reportText();
  assert(report.includes('SF1-lineage pituitary neuroendocrine tumour,'), `type line missing: ${report.slice(0, 900)}`);
  assert(report.includes('Reticulin shows loss of the normal acinar architecture.'), 'reticulin sentence missing');
  assert(report.includes('the tumour cells are diffusely positive for synaptophysin and SF1, and negative for TPIT and PIT1.'), `IHC sentence wrong: ${report.slice(0, 1200)}`);
  assert(report.includes('GONADOTROPH PITUITARY NEUROENDOCRINE TUMOUR (PitNET), SF1-lineage'), `diagnosis wrong: ${report.slice(-300)}`);
  assert(!/GFAP|OLIG2|IDH1|pseudopalisad|CNS WHO grade/i.test(report), 'glioma wording in a PitNET report');
  await pickField('tumourType', 'Somatotroph tumour, sparsely granulated');
  await page.waitForTimeout(300);
  report = await reportText();
  assert(report.includes('diffusely positive for synaptophysin and PIT1, and negative for TPIT and SF1.'), `factors did not follow the type: ${report.slice(0, 1200)}`);
  assert(report.includes('Fibrous bodies are present.'), 'fibrous bodies did not follow the type');
  assert(report.includes('SPARSELY GRANULATED SOMATOTROPH PITUITARY NEUROENDOCRINE TUMOUR (PitNET),'), `diagnosis did not follow: ${report.slice(-300)}`);
  assert((await checksText()).includes('Low-molecular-weight keratin is not recorded'), 'keratin check missing for a PIT1-lineage tumour');
  await page.locator('[data-field="tumourType"]').first().scrollIntoViewIfNeeded();
  await shot('pitnet-sg-somatotroph');
  return 'pituitary adenoma line opens the PitNET form, transsphenoidal; SF1 lineage, reticulin and IHC in the paragraph, house diagnosis; the type moves the factors, fibrous bodies, diagnosis and the keratin check';
});

// Benign batch 2 (2026-09-24): the ectopic form from a pasted request, sided and with its procedure read
// from the line; a salpingotomy swaps the tube fields for the fragments. A tube-only line keeps the tube form.
await check('ectopic: a pasted tubal ectopic opens its own form sided, and a salpingotomy shows the fragments only', async () => {
  const chosen = async (id) => {
    const chips = await page.locator(`.chips[data-field="${id}"] .chip[aria-pressed="true"]`).allTextContents();
    if (chips.length) return chips.map((c) => c.replace(/^\s*\d*\s*/, '').trim()).join(',');
    const sel = page.locator(`[data-field="${id}"] select`).first();
    return (await sel.count()) ? sel.inputValue() : '';
  };
  let routed = await pasteAndBuild('Left fallopian tube, ectopic pregnancy, salpingectomy');
  assert(routed === 'fallopian_tube_ectopic', `ectopic line routed to ${routed}`);
  let side = await chosen('side');
  let procedure = await chosen('procedure');
  assert(side === 'Left' && procedure === 'Salpingectomy', `side / procedure read "${side}" / "${procedure}"`);
  assert(await page.locator('.field[data-field="fragmentSize"]:visible').count() === 0, 'fragment size shows on a salpingectomy');
  await page.fill('#f-A-overallSize', '4 x 2 x 2');
  await page.fill('#f-A-tubeLength', '5');
  await page.fill('#f-A-lumenDiameter', '2');
  await pickField('serosa', 'Haemorrhage extends to the serosal surface');
  await pickField('villi', 'Present, degenerate');
  await page.waitForTimeout(300);
  let report = await reportText();
  assert(report.includes('Received in formalin is a distended segment of tubal tissue measuring 4 x 2 x 2 cm. A segment of left fallopian tube is identified measuring 5 cm long, and its lumen is distended, up to 2 cm across.'), `macro wrong: ${report.slice(0, 400)}`);
  assert(report.includes('The area of haemorrhage extends to the serosal surface. No foetal parts are grossly identified. 3 representative blocks.'), `serosa, foetal parts or blocks sentence missing: ${report.slice(0, 700)}`);
  assert(report.includes('(2)&(3) Haemorrhagic tubal tissue with distension.'), 'block key wrong');
  assert(report.includes('The sections show degenerate chorionic villi and haemorrhage within the lumen of the fallopian tube.'), 'microscopy wrong');
  assert(report.includes('Left FALLOPIAN TUBE, salpingectomy - ECTOPIC TUBAL PREGNANCY'), `diagnosis line wrong: ${report.slice(-300)}`);
  assert(!/fetal/i.test(report), 'the report says fetal');
  await page.locator('[data-field="villi"]').first().scrollIntoViewIfNeeded();
  await shot('ectopic-salpingectomy');
  await pickField('villi', 'Not identified');
  report = await reportText();
  assert(report.includes('NO CHORIONIC VILLI OR TROPHOBLAST IDENTIFIED; see comment') && report.includes('serial serum hCG levels is suggested.'), `no-villi line or comment missing: ${report.slice(-400)}`);
  const checks = await checksText();
  assert(/communicate the result to the clinical team promptly/.test(checks), `Checks did not flag the unconfirmed pregnancy (read: ${checks.slice(0, 200)})`);
  await shot('ectopic-no-villi');

  routed = await pasteAndBuild('Right tubal pregnancy, salpingotomy');
  assert(routed === 'fallopian_tube_ectopic', `salpingotomy routed to ${routed}`);
  side = await chosen('side');
  procedure = await chosen('procedure');
  assert(side === 'Right' && procedure === 'Salpingotomy', `salpingotomy side / procedure read "${side}" / "${procedure}"`);
  for (const id of ['overallSize', 'tubeLength', 'serosa', 'epithelium']) {
    assert(await page.locator(`.field[data-field="${id}"]:visible`).count() === 0, `${id} shows on a salpingotomy`);
  }
  assert(await page.locator('.field[data-field="fragmentSize"]:visible').count() === 1, 'no fragment size on a salpingotomy');
  report = await reportText();
  assert(report.includes('Right FALLOPIAN TUBE, salpingotomy - PRODUCTS OF GESTATION, consistent with ECTOPIC TUBAL PREGNANCY'), `salpingotomy line wrong: ${report.slice(-400)}`);
  assert(report.includes('Following salpingotomy, trophoblast may persist in the tube'), 'no persistent-trophoblast comment');
  await page.locator('[data-field="fragmentSize"]').first().scrollIntoViewIfNeeded();
  await shot('ectopic-salpingotomy');

  routed = await pasteAndBuild('Left fallopian tube, salpingectomy');
  assert(routed === 'uterus_benign', `a tube-only line moved to ${routed}`);
  return 'left salpingectomy sided, model wording; no-villi line, comment and Checks; right salpingotomy fragments only; tube-only line keeps the tube form';
});

// Benign batch 3 (2026-09-25): a pasted haemorrhoid, cholesteatoma, hernia sac and nail clipping each open
// their own form with the line read into it, and print the house diagnosis line.
await check('batch 3: pasted haemorrhoid, ear, hernia sac and nail lines open their own forms with the house lines', async () => {
  let routed = await pasteAndBuild('Haemorrhoid');
  assert(routed === 'haemorrhoid', `haemorrhoid routed to ${routed}`);
  await pickField('findings', 'Thrombosis');
  let report = await reportText();
  assert(report.includes('ANUS, haemorrhoid, excision - HAEMORRHOID'), `haemorrhoid line wrong: ${report.slice(-300)}`);
  assert(report.includes('There is no evidence of dysplasia or malignancy.'), 'the haemorrhoid closing sentence is missing');
  assert(!/HAEMORRHOIDS|hemorrhoid/.test(report), 'plural or American haemorrhoid in the report');
  await page.locator('[data-field="findings"]').first().scrollIntoViewIfNeeded();
  await shot('batch3-haemorrhoid');

  routed = await pasteAndBuild('Left ear, cholesteatoma');
  assert(routed === 'ear_cholesteatoma', `ear routed to ${routed}`);
  report = await reportText();
  assert(report.includes('EAR, left cholesteatoma, resection - CHOLESTEATOMA'), `ear line wrong: ${report.slice(-300)}`);
  await shot('batch3-ear');

  routed = await pasteAndBuild('Right inguinal hernia sac');
  assert(routed === 'hernia_sac', `hernia routed to ${routed}`);
  const type = await page.locator('[data-field="herniaType"] select').first().inputValue();
  assert(type === 'Inguinal', `hernia type read "${type}"`);
  report = await reportText();
  assert(report.includes('SOFT TISSUE, right inguinal hernia sac, excision - In keeping with HERNIA SAC'), `hernia line wrong: ${report.slice(-300)}`);
  assert(report.includes('There is no evidence of granulomatous inflammation or malignancy.'), 'the hernia closing sentence is missing');
  await shot('batch3-hernia');

  routed = await pasteAndBuild('Nail clipping, right hallux');
  assert(routed === 'nail_digit', `nail routed to ${routed}`);
  report = await reportText();
  assert(report.includes('NAIL, right hallux, clipping - ONYCHOMYCOSIS'), `nail line wrong: ${report.slice(-300)}`);
  await pickField('diagnosis', 'No fungal organisms');
  report = await reportText();
  assert(report.includes('NAIL, right hallux, clipping - NO FUNGAL ORGANISMS IDENTIFIED'), `negative nail line wrong: ${report.slice(-300)}`);
  await page.locator('[data-field="diagnosis"]').first().scrollIntoViewIfNeeded();
  await shot('batch3-nail');
  return 'thrombosed haemorrhoid, left cholesteatoma, right inguinal sac typed Inguinal, nail clipping positive then negative';
});

// Benign batch 3 (2026-09-25): the testis form shows only the fields of the specimen the line names.
await check('batch 3: foreskin, torsion and vasectomy lines open only their own testis fields', async () => {
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  let routed = await pasteAndBuild('Foreskin, circumcision');
  assert(routed === 'testis_benign', `foreskin routed to ${routed}`);
  assert(await shows('prepuceDx'), 'no prepuce diagnosis field on a circumcision');
  for (const id of ['orchidDx', 'mikuz', 'pattern', 'johnsen', 'cystType', 'crossSection']) assert(!(await shows(id)), `${id} shows on a circumcision`);
  await pickField('prepuceDx', 'Lichen sclerosus');
  let report = await reportText();
  assert(report.includes('FORESKIN, circumcision - Consistent with LICHEN SCLEROSUS (balanitis xerotica obliterans)'), `foreskin line wrong: ${report.slice(-300)}`);
  assert(report.includes('There is no evidence of penile intraepithelial neoplasia or malignancy.'), 'the prepuce closing sentence is missing');
  let checks = await checksText();
  assert(!/side/i.test(checks), `Checks asked a prepuce for a side (read: ${checks.slice(0, 200)})`);
  await page.locator('[data-field="prepuceDx"]').first().scrollIntoViewIfNeeded();
  await shot('batch3-foreskin');

  routed = await pasteAndBuild('Right testis, torsion, orchidectomy');
  assert(routed === 'testis_benign', `torsion routed to ${routed}`);
  assert(await shows('mikuz'), 'no Mikuz grade on a torsion');
  for (const id of ['prepuceDx', 'leydig', 'gcnis', 'spermatogenesis']) assert(!(await shows(id)), `${id} shows on a torsion`);
  report = await reportText();
  assert(report.includes('TESTIS, right, orchidectomy - In keeping with TORSION OF TESTIS, Mikuz grade 3'), `torsion line wrong: ${report.slice(-300)}`);
  assert(!/viable|reversible/.test(report), 'a viability clause reached the report');
  await page.locator('[data-field="mikuz"]').first().scrollIntoViewIfNeeded();
  await shot('batch3-torsion');

  routed = await pasteAndBuild('Bilateral vas deferens, vasectomy');
  assert(routed === 'testis_benign', `vasectomy routed to ${routed}`);
  checks = await checksText();
  assert(/Bilateral vasectomy: submit one block of each vas\./.test(checks), `Checks did not ask for a block per vas (read: ${checks.slice(0, 200)})`);
  await page.fill('#f-A-blocks', '2');
  await page.waitForTimeout(300);
  checks = await checksText();
  assert(!/one block of each vas/.test(checks), 'the block prompt stayed after two blocks');
  report = await reportText();
  assert(report.includes('VAS DEFERENS, bilateral, vasectomy - VAS DEFERENS, full cross-section of both segments'), `vasectomy line wrong: ${report.slice(-300)}`);
  await shot('batch3-vasectomy');
  return 'foreskin fields only with lichen sclerosus; torsion Mikuz 3, no viability clause; bilateral vasectomy block prompt clears at two';
});

// Liver pair (2026-09-30): a pasted random liver biopsy under a deranged LFT history opens the medical
// liver form; the pattern pick shows only its own fields, a field gallery opens its photos, and a line
// naming a mass is left to the other forms.
await check('medical liver: a pasted random biopsy opens Liver (medical); each pattern shows its own fields; the gallery opens', async () => {
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  let routed = await pasteAndBuild('History\nDeranged liver function\n\nSpecimen\n(A) Liver, random, biopsy');
  assert(routed === 'liver_biopsy', `random liver biopsy routed to ${routed}`);
  let report = await reportText();
  assert(report.includes('LIVER, random, biopsy - CHRONIC HEPATITIS with MINIMAL ACTIVITY and NO FIBROSIS'), `hepatitic line wrong: ${report.slice(-300)}`);
  assert(await shows('hepDx') && await shows('interface') && !(await shows('bilDx')) && !(await shows('nasSteatosis')), 'the hepatitic fields are not the ones showing');
  await pickField('pattern', 'Biliary');
  assert(await shows('bilDx') && await shows('bilFeatures') && !(await shows('hepDx')), 'the biliary fields are not the ones showing');
  report = await reportText();
  assert(report.includes('LIVER, random, biopsy - CHRONIC BILIARY DISEASE'), `biliary line wrong: ${report.slice(-300)}`);
  await pickField('pattern', 'Steatotic');
  assert(await shows('nasSteatosis') && await shows('nasBallooning') && !(await shows('bilDx')) && !(await shows('interface')), 'the steatotic fields are not the ones showing');
  await page.locator('.field[data-field="pattern"] .ref-toggle').first().click();
  await page.waitForSelector('#ref-drawer[data-active-field="pattern"] .ref-panel img', { timeout: 5000 });
  const imgs = page.locator('#ref-drawer[data-active-field="pattern"] .ref-panel img');
  const photos = await imgs.count();
  assert(photos === 6, `pattern gallery holds ${photos} photos`);
  for (let i = 0; i < photos; i++) await imgs.nth(i).scrollIntoViewIfNeeded();   // the photos load lazily
  await page.waitForFunction(() => [...document.querySelectorAll('#ref-drawer[data-active-field="pattern"] .ref-panel img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 8000 });
  await page.locator('#ref-drawer[data-active-field="pattern"] .ref-panel').first().scrollIntoViewIfNeeded();
  await shot('liver-pattern-gallery');
  await page.locator('#ref-drawer[data-active-field="pattern"] .ref-panel img').first().click();
  await page.waitForSelector('#ref-lightbox[open]', { timeout: 3000 });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert(await page.locator('#ref-lightbox[open]').count() === 0, 'the lightbox did not close on Escape');
  await page.locator('.field[data-field="pattern"] .ref-toggle').first().click();
  // Phase 62: each section heading has its own gallery on its first field; open two and count the photos.
  const gallery = async (id, expected, name) => {
    await page.locator(`.field[data-field="${id}"] .ref-toggle`).first().click();
    await page.waitForSelector(`#ref-drawer[data-active-field="${id}"] .ref-panel img`, { timeout: 5000 });
    const pics = page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel img`);
    const n = await pics.count();
    assert(n === expected, `${id} gallery holds ${n} photos, expected ${expected}`);
    for (let i = 0; i < n; i++) await pics.nth(i).scrollIntoViewIfNeeded();
    await page.waitForFunction((fid) => [...document.querySelectorAll(`#ref-drawer[data-active-field="${fid}"] .ref-panel img`)].every((i) => i.complete && i.naturalWidth > 0), id, { timeout: 8000 });
    await page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel`).first().scrollIntoViewIfNeeded();
    await shot(name);
    await page.locator(`.field[data-field="${id}"] .ref-toggle`).first().click();
  };
  await pickField('pattern', 'Transplant');
  await gallery('txDx', 6, 'liver-transplant-gallery');
  await pickField('pattern', 'Hepatitic');
  await gallery('portalInfl', 5, 'liver-inflammation-gallery');
  await gallery('hepDx', 7, 'liver-hepatitis-gallery');
  routed = await pasteAndBuild('History\nDeranged liver function\n\nSpecimen\n(A) Liver, segment 6, mass, biopsy');
  assert(routed !== 'liver_biopsy', 'a liver mass line opened the medical liver form');
  return 'routed on the history; hepatitic, biliary and steatotic fields swap; pattern gallery 4 photos and the lightbox; transplant 6, inflammation 5 and hepatitis 7 photos; a mass line stays out';
});

// Hirschsprung pair (2026-09-30): a pasted suction biopsy under a ?Hirschsprung history opens the rectal
// biopsy form with its level filled; the diagnosis line follows the ganglion-cell and calretinin picks, the
// full-thickness pick swaps the submucosa for the myenteric plexus, the calretinin gallery opens, and a plain
// rectal biopsy with no Hirschsprung word is left to the other forms.
await check('Hirschsprung biopsy: a pasted suction biopsy opens the form; the answer follows the picks; the calretinin gallery opens', async () => {
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  let routed = await pasteAndBuild('History\nDelayed passage of meconium, ? Hirschsprung disease\n\nSpecimen\n(A) Rectal suction biopsy, 2 cm from AV');
  assert(routed === 'hirschsprung_biopsy', `suction biopsy routed to ${routed}`);
  let report = await reportText();
  assert(report.includes('RECTUM, 2 cm from AV, suction rectal biopsy:') && report.includes('- GANGLION CELLS PRESENT.'), `present line wrong: ${report.slice(-300)}`);
  assert(await shows('submucosa') && !(await shows('myenteric')) && !(await shows('mastCells')), 'the suction biopsy fields are not the ones showing');
  await pickField('ganglion', 'Not identified');
  await pickField('calretinin', 'No positive nerve fibres');   // the chip shows the option label
  report = await reportText();
  assert(report.includes('- NO GANGLION CELLS IDENTIFIED, consistent with HIRSCHSPRUNG DISEASE.'), `aganglionic line wrong: ${report.slice(-300)}`);
  assert(await shows('mastCells'), 'the mast-cell box did not show with negative calretinin');
  await pickField('procedure', 'Full-thickness biopsy');
  assert(await shows('myenteric') && !(await shows('submucosa')), 'the full-thickness fields are not the ones showing');
  await pickField('procedure', 'Suction biopsy');
  await page.locator('.field[data-field="calretinin"] .ref-toggle').first().click();
  await page.waitForSelector('#ref-drawer[data-active-field="calretinin"] .ref-panel img', { timeout: 5000 });
  const imgs = page.locator('#ref-drawer[data-active-field="calretinin"] .ref-panel img');
  const photos = await imgs.count();
  assert(photos === 3, `calretinin gallery holds ${photos} photos`);
  for (let i = 0; i < photos; i++) await imgs.nth(i).scrollIntoViewIfNeeded();   // the photos load lazily
  await page.waitForFunction(() => [...document.querySelectorAll('#ref-drawer[data-active-field="calretinin"] .ref-panel img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 8000 });
  await page.locator('#ref-drawer[data-active-field="calretinin"] .ref-panel').first().scrollIntoViewIfNeeded();
  await shot('hirschsprung-calretinin-gallery');
  await page.locator('.field[data-field="calretinin"] .ref-toggle').first().click();
  routed = await pasteAndBuild('Rectal biopsy');
  assert(routed !== 'hirschsprung_biopsy', 'a plain rectal biopsy opened the Hirschsprung form');
  return 'routed on the line and history; present and aganglionic lines; mast-cell box; full-thickness fields swap; calretinin gallery 3 photos; a plain rectal biopsy stays out';
});

// Neoplastic liver pair (Phase 51): a pasted segment biopsy under a colon carcinoma history opens Liver (mass)
// with its site filled; the line follows the diagnosis, primary-site and basis picks; an EHE without CAMTA1 or
// TFE3 raises a Check; the hepatocellular pick swaps the fields; the diagnosis gallery opens with its photos.
await check('liver mass biopsy: a pasted lesion biopsy opens Liver (mass); the line follows the picks; the gallery opens', async () => {
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  const routed = await pasteAndBuild('History\nCarcinoma of colon, liver lesions\n\nSpecimen\n(A) Liver, segment 7 mass, biopsy');
  assert(routed === 'liver_lesion_biopsy', `liver mass biopsy routed to ${routed}`);
  let report = await reportText();
  assert(report.includes('LIVER, segment 7 mass, biopsy - METASTATIC ADENOCARCINOMA'), `default line wrong: ${report.slice(-300)}`);
  assert(await shows('primarySite') && !(await shows('hccGrade')), 'the metastasis fields are not the ones showing');
  await pickField('primarySite', 'Colorectal');
  report = await reportText();
  assert(report.includes('METASTATIC ADENOCARCINOMA, in keeping with colorectal primary'), `primary line wrong: ${report.slice(-300)}`);
  await pickField('primaryBasis', 'Consistent with the known');
  report = await reportText();
  assert(report.includes('METASTATIC ADENOCARCINOMA, consistent with the known colorectal primary'), `known-primary line wrong: ${report.slice(-300)}`);
  await pickField('dx', 'Epithelioid haemangioendothelioma');
  report = await reportText();
  assert(report.includes('LIVER, segment 7 mass, biopsy - EPITHELIOID HAEMANGIOENDOTHELIOMA'), `EHE line wrong: ${report.slice(-300)}`);
  assert(/CAMTA1 or TFE3 is not recorded/.test(await checksText()), 'Checks did not ask for CAMTA1 or TFE3');
  await pickField('dx', 'Hepatocellular carcinoma');
  assert(await shows('hccGrade') && await shows('reticulin') && !(await shows('primarySite')), 'the hepatocellular fields are not the ones showing');
  await page.locator('.field[data-field="dx"] .ref-toggle').first().click();
  await page.waitForSelector('#ref-drawer[data-active-field="dx"] .ref-panel img', { timeout: 5000 });
  const imgs = page.locator('#ref-drawer[data-active-field="dx"] .ref-panel img');
  const photos = await imgs.count();
  assert(photos === 6, `diagnosis gallery holds ${photos} photos`);
  for (let i = 0; i < photos; i++) await imgs.nth(i).scrollIntoViewIfNeeded();   // the photos load lazily
  await page.waitForFunction(() => [...document.querySelectorAll('#ref-drawer[data-active-field="dx"] .ref-panel img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 8000 });
  await page.locator('#ref-drawer[data-active-field="dx"] .ref-panel').first().scrollIntoViewIfNeeded();
  await shot('liver-mass-gallery');
  await page.locator('.field[data-field="dx"] .ref-toggle').first().click();
  return 'routed on the history with the site filled; metastatic, known-primary and EHE lines; CAMTA1/TFE3 Check; HCC fields swap; diagnosis gallery 6 photos';
});

// HCC resection (Phase 51): a pasted right hepatectomy under an HCC history opens the synoptic with the received
// name and a major hepatectomy; the missing size is a Check; size and vascular invasion give pT2 once the pTNM
// option is ticked; the subtype gallery opens with its photos.
await check('HCC resection: a pasted right hepatectomy opens the synoptic; size and vessels set pT2; the lymph node option prints the empty sections; the subtype gallery opens', async () => {
  const routed = await pasteAndBuild('History\nHepatitis B cirrhosis, HCC\n\nSpecimen\n(A) Right hepatectomy');
  assert(routed === 'hcc', `right hepatectomy routed to ${routed}`);
  let report = await reportText();
  assert(report.includes('LIVER, right hepatectomy') && report.includes('- Moderately differentiated HEPATOCELLULAR CARCINOMA'), `diagnosis head wrong: ${report.slice(-300)}`);
  assert(report.includes('Received in formalin is a partial hepatectomy specimen'), `macro wrong: ${report.slice(0, 300)}`);
  assert(/Size of the largest tumour is required/.test(await checksText()), 'Checks did not ask for the tumour size');
  await page.locator('.field[data-field="tumourSizeCm"] input').first().fill('4.5');
  await page.waitForTimeout(200);
  await pickField('vascularInvasion', 'Present, small vessel invasion');
  const box = page.locator('#case-options label', { hasText: 'Print the AJCC 8th edition pTNM block' }).locator('input[type="checkbox"]');
  assert(await box.count() === 1, 'no pTNM option on the case');
  await box.check();
  await page.waitForTimeout(300);
  report = await reportText();
  assert(/^- pTNM: pT2$/m.test(report) && report.includes('- Stage pT2 (pTNM, AJCC 8th edition)'), `pT2 not printed: ${report.slice(-500)}`);
  // Phase 67: with no node examined the Lymph nodes and Distant metastasis sections and pN are left out; the
  // footer option prints the two placeholder sections again.
  assert(!report.includes('Regional lymph nodes:') && !report.includes('Distant metastasis:'), `empty node / metastasis sections printed: ${report.slice(-500)}`);
  const nm = page.locator('#case-options label', { hasText: 'Print the lymph node and distant metastasis sections when none are recorded' }).locator('input[type="checkbox"]');
  assert(await nm.count() === 1, 'no lymph node and distant metastasis option on the case');
  await nm.check();
  await page.waitForTimeout(300);
  report = await reportText();
  assert(report.includes('- Regional lymph nodes: None submitted (0 examined)') && report.includes('- Distant metastasis: Not applicable'), `the option did not print the sections: ${report.slice(-500)}`);
  assert(/^- pTNM: pT2$/m.test(report), 'the option brought pNX back');
  await nm.uncheck();
  await page.waitForTimeout(200);
  await box.uncheck();
  await page.waitForTimeout(200);
  await page.locator('.field[data-field="histType"] .ref-toggle').first().click();
  await page.waitForSelector('#ref-drawer[data-active-field="histType"] .ref-panel img', { timeout: 5000 });
  const imgs = page.locator('#ref-drawer[data-active-field="histType"] .ref-panel img');
  const photos = await imgs.count();
  assert(photos === 6, `subtype gallery holds ${photos} photos`);
  for (let i = 0; i < photos; i++) await imgs.nth(i).scrollIntoViewIfNeeded();   // the photos load lazily
  await page.waitForFunction(() => [...document.querySelectorAll('#ref-drawer[data-active-field="histType"] .ref-panel img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 8000 });
  await page.locator('#ref-drawer[data-active-field="histType"] .ref-panel').first().scrollIntoViewIfNeeded();
  await shot('hcc-subtype-gallery');
  await page.locator('.field[data-field="histType"] .ref-toggle').first().click();
  return 'routed on the history with the received name; size Check; pT2 with the pTNM option; subtype gallery 6 photos';
});

// Other pancreatectomies (Phase 52): a pasted distal pancreatectomy and splenectomy under a pancreatic history
// opens the pancreatic synoptic with the operation and the spleen filled and no head site; the margins are the
// operation's own; switching to a Whipple brings the head margins back.
await check('pancreatectomy: a pasted distal pancreatectomy fills the operation and the spleen; the margins follow the operation', async () => {
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  const routed = await pasteAndBuild('History\nCa tail of pancreas\n\nSpecimen\n(A) Pancreas and spleen, distal pancreatectomy and splenectomy');
  assert(routed === 'pancreas_carcinoma', `distal pancreatectomy routed to ${routed}`);
  let report = await reportText();
  assert(report.includes('PANCREAS AND SPLEEN, distal pancreatectomy and splenectomy'), `diagnosis head wrong: ${report.slice(-400)}`);
  assert(report.includes('- Procedure: Distal pancreatectomy with splenectomy'), `procedure row wrong: ${report.slice(0, 600)}`);
  assert(await shows('proxPancMargin') && await shows('spleenWeightG') && !(await shows('neckMargin')) && !(await shows('uncinateMargin')), 'the distal fields are not the ones showing');
  assert(/Tumour site is not recorded/.test(await checksText()), 'Checks did not ask for the tumour site');
  await pickField('tumourSite', 'Tail of pancreas');
  report = await reportText();
  assert(report.includes('- Tumour site: Tail of pancreas'), `site not printed: ${report.slice(0, 600)}`);
  await page.locator('.field[data-field="proxPancMargin"]').first().scrollIntoViewIfNeeded();
  await shot('pancreas-distal-margins');
  await pickField('procedure', 'Pancreaticoduodenectomy (Whipple resection)');
  assert(await shows('neckMargin') && await shows('uncinateMargin') && !(await shows('proxPancMargin')) && !(await shows('spleen')), 'the Whipple fields did not come back');
  return 'routed on the history with the operation and spleen filled; no head site and a Check; distal margins and spleen fields; a Whipple brings the head margins back';
});

// Breast papillary lesions (Phase 50): the category, the lesion and the invasion pick decide the line and the
// B code; invasion without a stromal feature raises a Check; solid papillary carcinoma takes its own invasive
// type by default; the lesion gallery opens with its photos. Phase 61: invasive lobular carcinoma with solid
// papillary pattern is B5b with the grading fields and E-cadherin, and retained E-cadherin raises a Check.
await check('breast papillary lesion: the lesion and invasion decide the line; the lesion gallery opens', async () => {
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  const routed = await pasteAndBuild('breast, L2H lesion, biopsy');
  assert(routed === 'breast_biopsy', `breast core routed to ${routed}`);
  await pickField('category', 'Papillary lesion');
  let report = await reportText();
  assert(report.includes("BREAST, left 2 o'clock, core biopsy - INTRADUCTAL PAPILLOMA (B3)"), `papilloma line wrong: ${report.slice(-300)}`);
  await pickField('papLesion', 'Encapsulated papillary carcinoma');
  report = await reportText();
  assert(report.includes('ENCAPSULATED PAPILLARY CARCINOMA without invasion (B5a)'), `EPC line wrong: ${report.slice(-300)}`);
  assert(!(await shows('tubules')), 'the grading fields show without invasion');
  await pickField('papInvasion', 'Present (B5b)');
  report = await reportText();
  assert(report.includes('ENCAPSULATED PAPILLARY CARCINOMA with INVASIVE CARCINOMA OF NO SPECIAL TYPE, provisional grade 2 (B5b)'), `invasive EPC line wrong: ${report.slice(-300)}`);
  assert(await shows('tubules') && await shows('papInvSeen'), 'the invasive fields did not show');
  assert(/without a stromal feature/.test(await checksText()), 'Checks did not flag invasion without a stromal feature');
  await pickField('papLesion', 'Solid papillary carcinoma');
  report = await reportText();
  assert(report.includes('INVASIVE SOLID PAPILLARY CARCINOMA, provisional grade 2 (B5b)'), `invasive SPC line wrong: ${report.slice(-300)}`);
  await pickField('papLesion', 'Invasive lobular carcinoma with solid papillary pattern');
  report = await reportText();
  assert(report.includes('INVASIVE LOBULAR CARCINOMA with SOLID PAPILLARY PATTERN, provisional grade 2 (B5b)'), `ILC solid papillary line wrong: ${report.slice(-300)}`);
  assert(await shows('papEcad') && await shows('papIlcCords') && await shows('tubules') && !(await shows('papInvasion')), 'the lobular pattern fields are not the ones showing');
  await pickField('papEcad', 'Retained (membranous)');
  assert(/Membranous E-cadherin is retained/.test(await checksText()), 'Checks did not flag retained E-cadherin');
  await pickField('papEcad', 'Lost (no membranous staining)');
  report = await reportText();
  assert(report.includes('The tumour cells show loss of E-cadherin expression.'), `E-cadherin sentence missing: ${report.slice(0, 700)}`);
  await page.locator('.field[data-field="papEcad"]').first().scrollIntoViewIfNeeded();
  await shot('breast-papillary-ilc');
  await page.locator('.field[data-field="papLesion"] .ref-toggle').first().click();
  await page.waitForSelector('#ref-drawer[data-active-field="papLesion"] .ref-panel img', { timeout: 5000 });
  const imgs = page.locator('#ref-drawer[data-active-field="papLesion"] .ref-panel img');
  const photos = await imgs.count();
  assert(photos === 10, `lesion gallery holds ${photos} photos`);
  for (let i = 0; i < photos; i++) await imgs.nth(i).scrollIntoViewIfNeeded();   // the photos load lazily
  await page.waitForFunction(() => [...document.querySelectorAll('#ref-drawer[data-active-field="papLesion"] .ref-panel img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 8000 });
  await page.locator('#ref-drawer[data-active-field="papLesion"] .ref-panel').first().scrollIntoViewIfNeeded();
  await shot('breast-papillary-gallery');
  await page.locator('.field[data-field="papLesion"] .ref-toggle').first().click();
  return 'papilloma B3; EPC B5a; invasion B5b with the stromal-feature Check; SPC takes invasive solid papillary; ILC with solid papillary pattern B5b with the E-cadherin Check; lesion gallery 10 photos';
});

// Cervical cytology descriptions (Phase 55): a pasted LBC opens the cervical form; HSIL prints its cell
// description and follows the chips; the lists swap with the interpretation and the AGC origin; Checks flags
// HSIL with a negative HPV result; the category and organism galleries open with their photos.
await check('cervical cytology: each category prints its cell description; the lists follow the picks; both galleries open', async () => {
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  const routed = await pasteAndBuild('History\nCervical screening\n\nSpecimen\n(A) Cervix, LBC smear');
  assert(routed === 'cervical_cytology', `LBC routed to ${routed}`);
  assert(!(await shows('hsilFeatures')) && !(await shows('extent')), 'description fields show under NILM');
  await pickField('interpretation', 'High grade squamous intraepithelial lesion (HSIL)');
  let report = await reportText();
  assert(report.includes('Scattered small immature squamous cells, present singly and in syncytial aggregates, show a high nuclear-to-cytoplasmic ratio, hyperchromasia, irregular nuclear membranes and coarsely granular chromatin.'), `HSIL description wrong: ${report.slice(0, 600)}`);
  assert(await shows('hsilFeatures') && await shows('extent') && !(await shows('lsilFeatures')), 'the HSIL fields are not the ones showing');
  await pickField('hsilFeatures', 'Coarse chromatin');   // unticks the default
  await pickField('extent', 'Numerous');
  report = await reportText();
  assert(report.includes('Numerous small immature squamous cells, present singly and in syncytial aggregates, show a high nuclear-to-cytoplasmic ratio, hyperchromasia and irregular nuclear membranes.'), `edited HSIL description wrong: ${report.slice(0, 600)}`);
  await pickField('hpv', 'Negative for high-risk HPV');
  assert(/negative high-risk HPV/.test(await checksText()), 'Checks did not flag HSIL with a negative HPV result');
  await pickField('interpretation', 'Atypical glandular cells (AGC)');
  await pickField('glandularOrigin', 'Endometrial');
  report = await reportText();
  assert(report.includes('Atypical endometrial cells are present in small groups.') && report.includes('falls short of adenocarcinoma.'), `endometrial AGC wrong: ${report.slice(0, 700)}`);
  assert(await shows('agcEndometrialFeatures') && !(await shows('agcFeatures')) && !(await shows('extent')), 'the endometrial AGC list is not the one showing');
  const counts = [];
  for (const [id, want, name] of [['interpretation', 27, 'cervical-categories-gallery'], ['features', 14, 'cervical-organisms-gallery']]) {
    await page.locator(`.field[data-field="${id}"] .ref-toggle`).first().click();
    await page.waitForSelector(`#ref-drawer[data-active-field="${id}"] .ref-panel img`, { timeout: 5000 });
    const imgs = page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel img`);
    const photos = await imgs.count();
    assert(photos === want, `${id} gallery holds ${photos} photos`);
    for (let i = 0; i < photos; i++) await imgs.nth(i).scrollIntoViewIfNeeded();   // the photos load lazily
    await page.waitForFunction((f) => [...document.querySelectorAll(`#ref-drawer[data-active-field="${f}"] .ref-panel img`)].every((i) => i.complete && i.naturalWidth > 0), id, { timeout: 10000 });
    await page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel`).first().scrollIntoViewIfNeeded();
    await shot(name);
    await page.locator(`.field[data-field="${id}"] .ref-toggle`).first().click();
    counts.push(photos);
  }
  return `LBC routed; HSIL description follows the chips and extent; negative-HPV Check; endometrial AGC list and wording; galleries ${counts.join(' and ')} photos`;
});

// Case options after a pasted request (2026-09-24): the tickboxes show what the report prints. The case
// starts on the default small biopsy, whose options carry no macroscopy choice, as a fresh session does.
// Gastric biopsy lesions (2026-10-07, Phase 57): a pasted polypectomy opens the gastric form; a polyp leads
// the line; a carcinoma shows its WHO and biomarker fields, which print in the microscopy; the text-only
// criteria panels read "Show criteria".
await check('gastric biopsy: a polypectomy opens the form; polyp, carcinoma type and biomarkers print; criteria panels open', async () => {
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  const routed = await pasteAndBuild('Specimen\n(A) Stomach, body polyp, polypectomy');
  assert(routed === 'gastric_biopsy', `polypectomy routed to ${routed}`);
  assert(!(await shows('caType')) && !(await shows('her2')), 'carcinoma fields show without a carcinoma');
  await pickField('polyp', 'Fundic gland polyp');
  let report = await reportText();
  assert(report.includes('- Polyp: Fundic gland polyp. Cystically dilated oxyntic glands'), `polyp bullet missing: ${report.slice(0, 400)}`);
  assert(/- FUNDIC GLAND POLYP\s*$/m.test(report), `polyp line wrong: ${report.slice(-200)}`);
  await pickField('polyp', 'None');
  await pickField('dysplasia', 'Malignancy present');
  assert(await shows('caType') && await shows('her2') && await shows('claudin'), 'the carcinoma fields did not appear');
  await pickField('caType', 'Poorly cohesive carcinoma, signet-ring cell type');
  assert(!(await shows('caGrade')) && await shows('caLauren'), 'grade or Lauren field wrong for a poorly cohesive carcinoma');
  await pickField('caLauren', 'Diffuse type');
  await pickField('her2', '1+ (negative)');
  await pickField('pdl1', 'Pending');
  await pickField('claudin', 'Pending');
  report = await reportText();
  assert(report.includes('POORLY COHESIVE CARCINOMA, signet-ring cell type, diffuse type (Lauren)'), `carcinoma line wrong: ${report.slice(-300)}`);
  assert(report.includes('- Biomarkers: HER2 (4B5) is negative (score 1+). PD-L1 and claudin 18.2 immunohistochemistry have been requested (results to follow).'), `biomarker bullet wrong: ${report.slice(0, 900)}`);
  const toggle = page.locator('.field[data-field="claudin"] .ref-toggle').first();
  assert((await toggle.innerText()).includes('Show criteria'), 'the claudin panel button does not read Show criteria');
  await toggle.click();
  await page.waitForSelector('#ref-drawer[data-active-field="claudin"] .ref-panel', { timeout: 3000 });
  const panel = await page.locator('#ref-drawer[data-active-field="claudin"] .ref-panel').innerText();
  assert(panel.includes('75%') && (await toggle.innerText()).includes('Hide criteria'), 'the claudin criteria did not open');
  await shot('gastric-claudin-criteria');
  await toggle.click();
  return 'polypectomy routed; polyp bullet and line; carcinoma and biomarker fields appear and print; criteria panel opens';
});

// Peritoneal nodule biopsy (2026-10-07, Phase 58): a pasted omental nodule under a cancer history opens the
// peritoneal form with its site filled; the sampling caveat ticks itself on the negative biopsy; the carcinoma
// fields appear on a carcinoma pick, the primary-site clause prints and the caveat drops.
await check('peritoneal nodule: a pasted omental nodule opens the form; the caveat follows the diagnosis; the carcinoma line prints', async () => {
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  const routed = await pasteAndBuild('History\nCarcinoma of sigmoid colon, ? peritoneal metastases\n\nSpecimen\n(A) Omentum, nodule, biopsy');
  assert(routed === 'peritoneal_nodule', `omental nodule routed to ${routed}`);
  let report = await reportText();
  assert(report.includes('OMENTUM, nodule, biopsy - NO EVIDENCE OF MALIGNANCY'), `negative line wrong: ${report.slice(-400)}`);
  assert(report.includes('No malignancy is identified in the sampled tissue'), 'the sampling caveat did not tick itself');
  assert(!(await shows('carcinomaType')) && !(await shows('primarySite')), 'carcinoma fields show without a carcinoma');
  await pickField('dx', 'Metastatic carcinoma');
  assert(await shows('carcinomaType') && await shows('primarySite') && await shows('p53'), 'the carcinoma fields did not appear');
  await pickField('primarySite', 'Colorectal');
  report = await reportText();
  assert(report.includes('OMENTUM, nodule, biopsy - METASTATIC ADENOCARCINOMA, in keeping with colorectal primary'), `carcinoma line wrong: ${report.slice(-400)}`);
  assert(!report.includes('No malignancy is identified in the sampled tissue'), 'the sampling caveat stayed on a carcinoma');
  await shot('peritoneal-metastatic-carcinoma');
  return 'omental nodule routed under a cancer history; negative line with the caveat; carcinoma fields appear; primary clause prints and the caveat drops';
});

await check('case options: a pasted hysterectomy ticks the macroscopy box it prints, and the box drives it', async () => {
  await page.evaluate(() => localStorage.removeItem('signout.case.v1'));
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const routed = await pasteAndBuild('Uterus and cervix, total hysterectomy');
  assert(routed === 'uterus_benign', `routed to ${routed}`);
  const box = page.locator('#case-options label', { hasText: 'Generate the macroscopic description and block key' }).locator('input[type="checkbox"]');
  assert(await box.count() === 1, 'no macroscopy option on the case');
  const MACRO = 'Received in formalin is a total hysterectomy specimen';
  let report = await reportText();
  assert(report.includes(MACRO), `the macroscopy did not print: ${report.slice(0, 200)}`);
  assert(await box.isChecked(), 'the macroscopy box shows unticked while the macroscopy prints');
  await box.uncheck();
  await page.waitForTimeout(300);
  report = await reportText();
  assert(!report.includes('Received in formalin') && !(await box.isChecked()), 'unticking left the macroscopy in the report');
  await box.check();
  await page.waitForTimeout(300);
  report = await reportText();
  assert(report.includes(MACRO) && await box.isChecked(), 'ticking did not restore the macroscopy');
  await box.scrollIntoViewIfNeeded();
  await shot('options-after-paste');
  return 'macroscopy ticked after Build parts; untick removes it, tick restores it';
});

// Phase 46 (docs/specs/suggestions-and-roadmap.md). From a source checkout the panel parses
// docs/roadmap.md itself; a build ships dist/roadmap.json instead.
await check('roadmap panel opens with Now, Next, Later and Recently done', async () => {
  await caseMenu(page, 'Roadmap');
  await page.waitForSelector('#dlg-roadmap[open] .rm-sec', { timeout: 5000 });
  const heads = await page.$$eval('#dlg-roadmap .rm-sec > h3', (hs) => hs.map((h) => h.firstChild.textContent.trim()));
  assert(heads.join('|') === 'Now|Next|Later|Recently done', `sections were ${heads.join(', ')}`);
  const counts = await page.evaluate(() => ({
    cards: document.querySelectorAll('#dlg-roadmap .rm-card').length,
    done: document.querySelectorAll('#dlg-roadmap .rm-sec:last-child .rm-item').length
  }));
  assert(counts.cards > 0 && counts.done === 10, `cards ${counts.cards}, Done lines ${counts.done}`);
  await shot('roadmap');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  return `${counts.cards} cards, ${counts.done} Done lines`;
});

await check('suggest a change blocks patient details and opens a pre-filled form', async () => {
  // The form is never really opened: window.open is replaced so the URL can be read instead.
  await page.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
  await page.locator('.part-actions button', { hasText: 'Suggest a change' }).first().click();
  await page.waitForSelector('#dlg-suggest[open] #sg-text', { timeout: 5000 });
  const about = await page.$eval('#sg-about', (sel) => sel.value);
  assert(about !== '', 'the part button did not preselect its template');
  await page.fill('#sg-text', 'Wording for A123456(7)');
  await page.click('#sg-open');
  const err = await page.$eval('#sg-error', (e) => (e.hidden ? '' : e.textContent));
  assert(/HKID/.test(err), `no HKID block: "${err}"`);
  assert((await page.evaluate(() => window.__opened.length)) === 0, 'the form opened despite the HKID');
  await page.fill('#sg-text', 'The diagnosis line should read differently.');
  await page.locator('#sg-where .chip', { hasText: 'Diagnosis' }).click();
  await shot('suggest');
  await page.click('#sg-open');
  const opened = await page.evaluate(() => window.__opened);
  assert(opened.length === 1, `window.open called ${opened.length} times`);
  const u = new URL(opened[0]);
  assert(u.hostname === 'docs.google.com' && u.searchParams.get('usp') === 'pp_url', `unexpected URL ${u.origin}${u.pathname}`);
  const answers = [...u.searchParams.entries()].filter(([k]) => k.startsWith('entry.')).map(([, v]) => v);
  assert(answers.some((v) => v.endsWith(`(${about})`)), 'template answer missing');
  assert(answers.includes('Diagnosis'), 'where answer missing');
  assert(!answers.some((v) => v.includes('A123456')), 'the blocked text reached the URL');
  assert((await page.locator('#dlg-suggest[open]').count()) === 0, 'dialog stayed open');
  await caseMenu(page, 'Suggest a change');
  await page.waitForSelector('#dlg-suggest[open]', { timeout: 5000 });
  const fromHeader = await page.$eval('#sg-about', (sel) => sel.value);
  assert(fromHeader === '', `the header button preselected "${fromHeader}" instead of the whole app`);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  return `${about}: ${answers.length} answers pre-filled; HKID blocked`;
});

await check('phone header stays on one row and reaches Roadmap via the overflow menu', async () => {
  const size = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const box = await page.evaluate(() => {
    const vis = (n) => !!n && window.getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().width > 0;
    const acts = document.querySelector('.topbar-actions');
    const shown = [...acts.children].filter(vis);
    return {
      menuBtn: vis(document.querySelector('#btn-case-menu')),
      account: vis(document.querySelector('#btn-google')),
      rows: new Set(shown.map((n) => Math.round(n.getBoundingClientRect().top))).size,
      overflow: acts.scrollWidth > acts.clientWidth + 1 || document.documentElement.scrollWidth > window.innerWidth + 1
    };
  });
  await page.click('#btn-case-menu');
  await page.waitForSelector('#case-menu-list:not([hidden])', { timeout: 5000 });
  const roadmapInMenu = await page.locator('#btn-roadmap').isVisible();
  const menuBox = await page.locator('#case-menu-list').boundingBox();
  await shot('phone-header');
  await page.keyboard.press('Escape');
  await page.setViewportSize(size);
  await page.waitForTimeout(300);
  assert(box.menuBtn && box.account, `menu button ${box.menuBtn}, account ${box.account}`);
  assert(box.rows === 1 && !box.overflow, `header actions on ${box.rows} rows, overflow ${box.overflow}`);
  assert(roadmapInMenu, 'Roadmap not visible in the phone overflow menu');
  assert(menuBox && menuBox.x >= 0 && menuBox.x + menuBox.width <= 390, `overflow menu off screen at 390px: ${JSON.stringify(menuBox)}`);
  return 'one row at 390px; Roadmap in overflow menu';
});

// Save & new (2026-10-10, user request): one button in the bar saves the case to Drive, then starts a
// new case as New does, and only once the save has gone through. Google is faked in this context only:
// the app is served at http://localhost:3000, an origin its sign-in accepts (AUTH_ORIGINS in
// src/app.js), with a planted token, and every Google API call answers from a stub that records it.
await check('top bar: Save & new saves the case to Drive, then starts a new case; a failed save keeps the case', async () => {
  const ACCOUNT = 'qa.member@example.org';
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, OPTIONS' };
  // One body that satisfies every call a save makes: account, folder probe, file search, Sheet values, Doc upload.
  const STUB = { id: 'qa-file', trashed: false, mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true }, files: [{ id: 'qa-file', name: 'qa' }], values: [], user: { emailAddress: ACCOUNT }, email: ACCOUNT };
  const calls = [];
  const dialogs = [];
  const errors = [];
  let failUpload = false;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, serviceWorkers: 'block' });
  const tab = await ctx.newPage();
  try {
    tab.on('pageerror', (e) => errors.push(String(e)));
    tab.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
    await tab.route('http://localhost:3000/**', async (route) => {
      let p = decodeURIComponent(new URL(route.request().url()).pathname);
      if (p === '/') p = '/index.html';
      const file = join(ROOT, normalize(p).replace(/^(\.\.[/\\])+/, ''));
      const body = await readFile(file).catch(() => null);
      await route.fulfill(body ? { status: 200, contentType: MIME[extname(file)] || 'application/octet-stream', body } : { status: 404, body: 'not found' });
    });
    await tab.route((url) => url.protocol === 'https:', (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (!/(^|\.)googleapis\.com$/.test(u.hostname)) return route.fulfill({ status: 404, body: '' });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      calls.push(`${req.method()} ${u.hostname}${u.pathname}`);
      if (failUpload && u.pathname.startsWith('/upload/')) {
        return route.fulfill({ status: 500, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ error: { message: 'QA outage' } }) });
      }
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(STUB) });
    });
    await tab.addInitScript((email) => {
      if (sessionStorage.getItem('qa.planted')) return; // once, not again on a reload
      sessionStorage.setItem('qa.planted', '1');
      sessionStorage.setItem('signout.token.v1', JSON.stringify({ access_token: 'qa', expires_at: Date.now() + 3600e3, email }));
    }, ACCOUNT);
    await tab.goto('http://localhost:3000/index.html', { waitUntil: 'networkidle' });
    await tab.waitForSelector('#part-panel', { state: 'visible', timeout: 15000 });
    const read = () => tab.evaluate(() => ({
      accession: document.querySelector('#meta-accession').value,
      template: document.querySelector('#status-template').textContent,
      focus: document.activeElement?.id || ''
    }));
    const press = async (selector, expected) => {
      await tab.evaluate(() => { document.querySelector('#toast').textContent = ''; });
      await tab.click(selector);
      await tab.waitForFunction((t) => document.querySelector('#toast').textContent === t, expected, { timeout: 10000 })
        .catch(async () => { throw new Error(`toast "${await tab.locator('#toast').textContent()}", expected "${expected}"; dialogs ${JSON.stringify(dialogs)}`); });
      await tab.waitForTimeout(150);
      return read();
    };
    const writes = () => calls.filter((c) => !c.startsWith('GET ')).length;
    const template = (await read()).template;
    assert(await tab.locator('#btn-save-new').isVisible(), 'Save & new is not in the bar at 1440 px');

    // No accession: nothing goes to Drive and the case stays, as with Save.
    let before = calls.length;
    let got = await press('#btn-save-new', 'Enter an accession number first');
    assert(calls.length === before && got.focus === 'meta-accession', `no-accession path: ${calls.length - before} calls, focus ${got.focus}`);

    // Drive refuses the Doc: the toast says so and the case is kept, accession and all.
    await tab.fill('#meta-accession', 'S2604242');
    failUpload = true;
    got = await press('#btn-save-new', 'Google API 500: QA outage');
    assert(got.accession === 'S2604242', `failed save did not keep the case (accession "${got.accession}")`);
    assert(calls.some((c) => c.startsWith('POST www.googleapis.com/upload/')), `no Doc upload was tried: ${calls.join(', ')}`);

    // Drive accepts: Doc and Sheet row written, then a new case of the same template.
    failUpload = false;
    before = calls.length;
    got = await press('#btn-save-new', 'Saved S2604242 to Drive. New case started');
    const saved = calls.slice(before);
    assert(saved.some((c) => c.startsWith('POST www.googleapis.com/upload/')) && saved.some((c) => c.startsWith('POST sheets.googleapis.com/')), `save calls: ${saved.join(', ')}`);
    assert(got.accession === '' && got.template === template, `new case: accession "${got.accession}", template "${got.template}" (was "${template}")`);

    // Saved with Save and unchanged since: not written again, the new case just starts.
    await tab.fill('#meta-accession', 'S2604243');
    await press('#btn-save', 'Saved S2604243 to Drive');
    before = writes();
    got = await press('#btn-save-new', 'S2604243 is already in Drive. New case started');
    assert(writes() === before && got.accession === '', `unchanged case: ${writes() - before} writes, accession "${got.accession}"`);

    // Back from a Google sign-in started by Save & new: the cached case is saved, then a new case.
    await tab.fill('#meta-accession', 'S2604244');
    before = writes();
    await tab.evaluate(() => { sessionStorage.removeItem('signout.token.v1'); });
    // Google returns to the app's directory with the token in the hash; a new path, so the page loads afresh.
    await tab.goto('http://localhost:3000/#access_token=qa2&expires_in=3600&state=savenew:qa', { waitUntil: 'networkidle' });
    await tab.waitForFunction(() => document.querySelector('#toast').textContent === 'Saved S2604244 to Drive. New case started', null, { timeout: 15000 })
      .catch(async () => { throw new Error(`after the sign-in return: toast "${await tab.locator('#toast').textContent()}"`); });
    got = await read();
    assert(writes() > before && got.accession === '', `resumed Save & new: ${writes() - before} writes, accession "${got.accession}"`);

    // Where it would add a row to the bar it moves into the Case menu, which a phone opens on screen.
    const notes = [];
    for (const width of [820, 390]) {
      await tab.setViewportSize({ width, height: 844 });
      await tab.waitForTimeout(250);
      assert(!(await tab.locator('#btn-save-new').isVisible()), `Save & new still in the bar at ${width} px`);
      await tab.click('#btn-case-menu');
      const item = tab.locator('#case-menu-list .menu-item', { hasText: 'Save & new' });
      assert(await item.isVisible(), `no Save & new in the Case menu at ${width} px`);
      const box = await tab.locator('#case-menu-list').boundingBox();
      assert(box && box.x >= 0 && box.x + box.width <= width, `Case menu off screen at ${width} px: ${JSON.stringify(box)}`);
      await tab.evaluate(() => { document.querySelector('#toast').textContent = ''; });
      await item.click();
      await tab.waitForFunction(() => document.querySelector('#toast').textContent === 'Enter an accession number first', null, { timeout: 5000 });
      notes.push(`${width} px in the Case menu`);
    }
    await tab.setViewportSize({ width: 1440, height: 950 });
    await tab.waitForTimeout(250);
    assert(await tab.locator('#btn-new').isVisible() && await tab.locator('#btn-open').isVisible() && await tab.locator('#btn-save-new').isVisible(), 'New, Open and Save & new are not all in the bar at 1440 px');
    await tab.click('#btn-case-menu');
    const listed = await tab.locator('#case-menu-list .menu-item', { hasText: 'Save & new' }).isVisible();
    const newListed = await tab.locator('#case-menu-list .menu-item', { hasText: 'New case' }).isVisible();
    const opened = await tab.locator('#case-menu-list .menu-item', { hasText: 'Settings' }).isVisible();
    await tab.keyboard.press('Escape');
    assert(opened && !listed && !newListed, `Case menu at 1440 px: opened ${opened}, Save & new listed ${listed}, New case listed ${newListed}`);
    assert(errors.length === 0, `page errors: ${errors.join(' | ')}`);
    return `kept on a failed save; saved then new; unchanged not rewritten; resumed after sign-in; ${notes.join(', ')}`;
  } finally {
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  }
});

// Status from the Open list (Phase 80, user request 2026-10-27, docs/specs/open-status.md): each row's
// status menu writes the Sheet row and the Doc's last line without opening the case. Google is faked
// as in the Save & new check, but this fake keeps the Sheet and the Docs, so two cases are saved
// through the app first and the list reads them back. 1680 px wide, where New and Open are in the bar.
await check('Open list: a row\'s status menu writes the Sheet row and the Doc\'s last line without opening the case; a refused write puts it back', async () => {
  const ACCOUNT = 'qa.member@example.org';
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, OPTIONS' };
  const STUB = { id: 'qa-sheet', trashed: false, mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true }, files: [{ id: 'qa-sheet', name: 'qa' }], user: { emailAddress: ACCOUNT }, email: ACCOUNT };
  // The Sheet below its header ([accession, updated, status, template, parts, doc_url, doc_id,
  // case_json, review_score, review_band, review_at]) and the Docs, kept as Drive would: a save's
  // writes land here and the list reads them.
  const rows = [];
  const docs = {};
  const calls = [];
  const errors = [];
  let refuseRow = false;
  const asExported = (text) => '\uFEFF' + text.replace(/\n/g, '\r\n'); // Drive's text/plain export
  const json = (status, data) => ({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const sheetCall = (req, path, u) => {
    const range = path.replace(/^\/v4\/spreadsheets\/[^/]+\/values/, '');
    if (range === ':batchGet') {
      if (u.searchParams.get('majorDimension') === 'ROWS') {
        return json(200, { valueRanges: [{ values: rows.map((r) => r.slice(0, 7)) }, { values: rows.map((r) => r.slice(8, 11)) }] });
      }
      return json(200, { valueRanges: [{ values: [rows.map((r) => r[0])] }, { values: [rows.map((r) => r[6] || '')] }] });
    }
    if (range === ':batchUpdate') {
      if (refuseRow) return json(500, { error: { message: 'QA outage' } });
      for (const { range: cell, values } of JSON.parse(req.postData()).data) {
        const [, col, n] = /^([A-K])(\d+)$/.exec(cell);
        rows[n - 2]['ABCDEFGHIJK'.indexOf(col)] = values[0][0];
      }
      return json(200, {});
    }
    if (range === '/A1:K1:append') {
      rows.push(JSON.parse(req.postData()).values[0]);
      return json(200, { updates: { updatedRange: `Sheet1!A${rows.length + 1}:K${rows.length + 1}` } });
    }
    let m = /^\/A(\d+):K(\d+)$/.exec(range);
    if (m && req.method() === 'PUT') { rows[m[1] - 2] = JSON.parse(req.postData()).values[0]; return json(200, {}); }
    if (m) return json(200, { values: rows[m[1] - 2] ? [rows[m[1] - 2]] : undefined });
    m = /^\/A(\d+)$/.exec(range);
    if (m) return json(200, { values: rows[m[1] - 2] ? [[rows[m[1] - 2][0]]] : undefined });
    if (range === '/A2:G') return json(200, { values: rows.map((r) => r.slice(0, 7)) });
    if (range.startsWith('/A1:K1')) return json(200, {});
    throw new Error(`unexpected Sheet call ${req.method()} ${path}${u.search}`);
  };
  const ctx = await browser.newContext({ viewport: { width: 1680, height: 950 }, serviceWorkers: 'block' });
  const tab = await ctx.newPage();
  try {
    tab.on('pageerror', (e) => errors.push(String(e)));
    tab.on('console', (m) => { if (m.type() === 'error' && !/favicon|net::ERR|status of (404|500)/.test(m.text())) errors.push(m.text()); });
    await tab.route('http://localhost:3000/**', async (route) => {
      let p = decodeURIComponent(new URL(route.request().url()).pathname);
      if (p === '/') p = '/index.html';
      const file = join(ROOT, normalize(p).replace(/^(\.\.[/\\])+/, ''));
      const data = await readFile(file).catch(() => null);
      await route.fulfill(data ? { status: 200, contentType: MIME[extname(file)] || 'application/octet-stream', body: data } : { status: 404, body: 'not found' });
    });
    await tab.route((url) => url.protocol === 'https:', (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (!/(^|\.)googleapis\.com$/.test(u.hostname)) return route.fulfill({ status: 404, body: '' });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const path = decodeURIComponent(u.pathname);
      calls.push(`${req.method()} ${u.hostname}${path}`);
      if (u.hostname === 'sheets.googleapis.com') return route.fulfill(sheetCall(req, path, u));
      let m = /^\/drive\/v3\/files\/([^/]+)\/export$/.exec(path);
      if (m) return route.fulfill(m[1] in docs ? { status: 200, headers: { ...CORS, 'content-type': 'text/plain; charset=utf-8' }, body: asExported(docs[m[1]]) } : json(404, { error: { message: 'File not found' } }));
      if (path === '/upload/drive/v3/files' && req.method() === 'POST') {
        const id = `QA-DOC-${Object.keys(docs).length + 1}`;
        docs[id] = /Content-Type: text\/plain; charset=UTF-8\r\n\r\n([\s\S]*)\r\n--signout\w+--$/.exec(req.postData())[1];
        return route.fulfill(json(200, { id }));
      }
      m = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(path);
      if (m && req.method() === 'PATCH') { docs[m[1]] = req.postData(); return route.fulfill(json(200, { id: m[1] })); }
      return route.fulfill(json(200, STUB));
    });
    await tab.addInitScript((email) => {
      if (sessionStorage.getItem('qa.planted')) return;
      sessionStorage.setItem('qa.planted', '1');
      sessionStorage.setItem('signout.token.v1', JSON.stringify({ access_token: 'qa', expires_at: Date.now() + 3600e3, email }));
    }, ACCOUNT);
    await tab.goto('http://localhost:3000/index.html', { waitUntil: 'networkidle' });
    await tab.waitForSelector('#part-panel', { state: 'visible', timeout: 15000 });
    const waitText = async (selector, test, what) => {
      await tab.waitForFunction(([s, src]) => new RegExp(src).test(document.querySelector(s)?.textContent || ''), [selector, test.source], { timeout: 10000 })
        .catch(async () => { throw new Error(`${what}: ${selector} reads "${await tab.locator(selector).textContent()}"`); });
    };
    // Two cases saved through the app itself, the second as Ready; it stays on screen.
    for (const [acc, status] of [['S2604301', 'draft'], ['S2604302', 'ready']]) {
      if (acc !== 'S2604301') await tab.click('#btn-new');
      await tab.fill('#meta-accession', acc);
      await tab.selectOption('#meta-status', status);
      await tab.evaluate(() => { document.querySelector('#toast').textContent = ''; });
      await tab.click('#btn-save');
      await waitText('#toast', new RegExp(`^Saved ${acc} to Drive$`), `saving ${acc}`);
    }
    assert(rows.length === 2 && rows.map((r) => r[2]).join() === 'draft,ready', `rows after the saves: ${JSON.stringify(rows.map((r) => r.slice(0, 3)))}`);
    const docOf = (acc) => docs[rows.find((r) => r[0] === acc)[6]];
    const before = { rows: rows.map((r) => [...r]), d1: docOf('S2604301'), d2: docOf('S2604302') };

    const openList = async () => {
      await tab.click('#btn-open');
      await tab.waitForSelector('#open-list .case-row', { timeout: 10000 });
    };
    const listed = () => tab.evaluate(() => [...document.querySelectorAll('#open-list .case-row')].map((r) => ({
      acc: r.querySelector('.acc').textContent, status: r.querySelector('.case-status').value, shown: r.querySelector('.case-status').dataset.status, disabled: r.querySelector('.case-status').disabled
    })));
    const menu = (acc) => tab.locator(`#open-list select[aria-label="Status of ${acc}"]`);
    await openList();
    let list = await listed();
    assert(JSON.stringify(list.map((r) => [r.acc, r.status, r.shown])) === JSON.stringify([['S2604302', 'ready', 'ready'], ['S2604301', 'draft', 'draft']]), `list: ${JSON.stringify(list)}`);
    if (SHOTS) {
      await mkdir(join(ROOT, 'analysis', 'qa'), { recursive: true });
      await tab.screenshot({ path: join(ROOT, 'analysis', 'qa', 'open-status-light.png') });
    }

    // A case not on screen: Signed is written to its row and its Doc's last line; it does not open.
    await menu('S2604301').focus();
    let n = calls.length;
    await menu('S2604301').selectOption('signed');
    await waitText('#open-note', /^S2604301 marked Signed$/, 'Signed for S2604301');
    const r1 = rows.find((r) => r[0] === 'S2604301');
    assert(r1[2] === 'signed' && JSON.parse(r1[7]).meta.status === 'signed', `row: status ${r1[2]}, saved case ${JSON.parse(r1[7]).meta.status}`);
    assert(r1[1] === before.rows[0][1], 'the row\'s saved time changed');
    assert(JSON.stringify(rows[1]) === JSON.stringify(before.rows[1]), 'the other row changed');
    assert(docOf('S2604301') === before.d1.replace(/Status: draft · Saved/, 'Status: signed · Saved') && docOf('S2604301') !== before.d1, `Doc: ${JSON.stringify(docOf('S2604301').split('\n').slice(-2))}`);
    const made = calls.slice(n).map((c) => c.replace(/qa-sheet|QA-DOC-\d/g, '…'));
    assert(made.filter((c) => !c.startsWith('GET')).join(' | ') === 'POST sheets.googleapis.com/v4/spreadsheets/…/values:batchUpdate | PATCH www.googleapis.com/upload/drive/v3/files/…', `writes: ${made.join(' | ')}`);
    assert(await tab.locator('#dlg-open[open]').count() === 1, 'the dialog closed: the case opened');
    let screen = await tab.evaluate(() => ({ acc: document.querySelector('#meta-accession').value, status: document.querySelector('#meta-status').value, pill: document.querySelector('.ci-status').textContent }));
    assert(screen.acc === 'S2604302' && screen.status === 'ready' && screen.pill === 'Ready', `the case on screen changed: ${JSON.stringify(screen)}`);
    list = await listed();
    assert(list.map((r) => r.acc).join() === 'S2604302,S2604301' && list[1].shown === 'signed' && !list[1].disabled, `list after: ${JSON.stringify(list)}`);
    const focus = await tab.evaluate(() => document.activeElement?.getAttribute('aria-label'));
    assert(focus === 'Status of S2604301', `focus went to ${focus}`);

    // The case on screen: it shows the new status at once and stays saved.
    await menu('S2604302').selectOption('signed');
    await waitText('#open-note', /^S2604302 marked Signed$/, 'Signed for S2604302');
    screen = await tab.evaluate(() => ({ status: document.querySelector('#meta-status').value, pill: document.querySelector('.ci-status').textContent, saved: document.querySelector('#btn-save').classList.contains('is-saved') }));
    assert(screen.status === 'signed' && screen.pill === 'Signed' && screen.saved, `the case on screen: ${JSON.stringify(screen)}`);

    // A refused write: the menu goes back and the line says why; the Doc is not touched.
    refuseRow = true;
    n = calls.length;
    const d1 = docOf('S2604301');
    await menu('S2604301').selectOption('draft');
    await waitText('#open-note', /^S2604301 not changed: Google API 500: QA outage$/, 'refused write');
    list = await listed();
    assert(list[1].status === 'signed' && list[1].shown === 'signed', `menu after a refused write: ${JSON.stringify(list[1])}`);
    assert(await tab.locator('#open-note.failed').count() === 1, 'the line is not marked as a failure');
    assert(!calls.slice(n).some((c) => c.startsWith('PATCH')) && docOf('S2604301') === d1 && rows.find((r) => r[0] === 'S2604301')[2] === 'signed', 'a refused write changed the Doc or the row');
    refuseRow = false;
    if (SHOTS) {
      await tab.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
      await tab.waitForTimeout(600); // colour transitions
      await tab.screenshot({ path: join(ROOT, 'analysis', 'qa', 'open-status-dark.png') });
      await tab.setViewportSize({ width: 390, height: 844 });
      await tab.waitForTimeout(600);
      await tab.screenshot({ path: join(ROOT, 'analysis', 'qa', 'open-status-phone.png') });
      await tab.setViewportSize({ width: 1680, height: 950 });
      await tab.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    }

    // Clicking the row still opens the case, and it opens as Signed.
    await tab.locator('#open-list .case-row', { hasText: 'S2604301' }).locator('.sub').last().click();
    await waitText('#toast', /^Opened S2604301$/, 'opening S2604301');
    screen = await tab.evaluate(() => ({ acc: document.querySelector('#meta-accession').value, status: document.querySelector('#meta-status').value, pill: document.querySelector('.ci-status').textContent, open: document.querySelector('#dlg-open').open }));
    assert(screen.acc === 'S2604301' && screen.status === 'signed' && screen.pill === 'Signed' && !screen.open, `opened: ${JSON.stringify(screen)}`);
    // Reopening the list starts with an empty line.
    await openList();
    assert((await tab.locator('#open-note').textContent()) === '', 'the line kept the last message');
    await tab.keyboard.press('Escape');
    assert(errors.length === 0, `page errors: ${errors.join(' | ')}`);
    return 'Signed written to the row (status column and saved case, time kept) and the Doc\'s last line, the case not opened; the case on screen follows; a refused write puts the menu back; the row opens as Signed';
  } finally {
    await ctx.close();
  }
});

// Sign-in renewal (Phase 79, docs/specs/speed.md): with under 10 minutes left on the Google sign-in,
// New case renews it there and then rather than in the middle of the next save. The redirect names
// the signed-in account (login_hint), so Google can return without the account chooser, and the
// blank case of the same template is waiting on return. Google is faked as in the check above.
await check('sign-in: New case renews a sign-in near its end, for the same account, back on a blank case of the same template', async () => {
  const ACCOUNT = 'qa.member@example.org';
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, OPTIONS' };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, serviceWorkers: 'block' });
  const tab = await ctx.newPage();
  const errors = [];
  let asked = null;
  try {
    tab.on('pageerror', (e) => errors.push(String(e)));
    tab.on('dialog', (d) => d.accept());
    await tab.route('http://localhost:3000/**', async (route) => {
      let p = decodeURIComponent(new URL(route.request().url()).pathname);
      if (p === '/') p = '/index.html';
      const file = join(ROOT, normalize(p).replace(/^(\.\.[/\\])+/, ''));
      const body = await readFile(file).catch(() => null);
      await route.fulfill(body ? { status: 200, contentType: MIME[extname(file)] || 'application/octet-stream', body } : { status: 404, body: 'not found' });
    });
    await tab.route((url) => url.protocol === 'https:', (route) => {
      const req = route.request();
      if (!/(^|\.)googleapis\.com$/.test(new URL(req.url()).hostname)) return route.fulfill({ status: 404, body: '' });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ user: { emailAddress: ACCOUNT }, email: ACCOUNT }) });
    });
    // Registered last, so it answers first: Google's sign-in sends the browser straight back.
    // Fulfill with a client-side redirect rather than HTTP 302 so Chromium starts a fresh navigation
    // that Playwright's http://localhost:3000/** route handler intercepts (Playwright 1.63 / Chromium
    // follows synthetic 302s directly at the network layer without re-invoking page.route).
    await tab.route('https://accounts.google.com/**', (route) => {
      asked = new URL(route.request().url());
      const state = encodeURIComponent(asked.searchParams.get('state') || '');
      const back = `http://localhost:3000/#access_token=qa-renewed&token_type=Bearer&expires_in=3599&state=${state}`;
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><script>location.replace(${JSON.stringify(back)});</script>` });
    });
    await tab.addInitScript((email) => {
      if (sessionStorage.getItem('qa.planted')) return; // once, not again on the return
      sessionStorage.setItem('qa.planted', '1');
      sessionStorage.setItem('signout.token.v1', JSON.stringify({ access_token: 'qa', expires_at: Date.now() + 5 * 60e3, email }));
    }, ACCOUNT);
    await tab.goto('http://localhost:3000/index.html', { waitUntil: 'networkidle' });
    await tab.waitForSelector('#part-panel', { state: 'visible', timeout: 15000 });
    await tab.locator('select.part-template').first().selectOption('skin_excision');
    await tab.waitForFunction(() => /skin/i.test(document.querySelector('#status-template')?.textContent || ''), null, { timeout: 10000 });
    await tab.fill('#meta-accession', 'S2610251');
    const template = await tab.locator('#status-template').textContent();
    const newCase = async () => {
      await tab.evaluate(() => { document.querySelector('#toast').textContent = ''; });
      await tab.click('#btn-new');
    };
    await newCase();
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent === 'New case'
      && JSON.parse(sessionStorage.getItem('signout.token.v1') || 'null')?.access_token === 'qa-renewed', null, { timeout: 15000 })
      .catch(async () => { throw new Error(`after the renewal: toast "${await tab.locator('#toast').textContent().catch(() => '?')}", Google asked: ${asked}`); });
    assert(asked, 'Google was not asked');
    assert(asked.searchParams.get('login_hint') === ACCOUNT, `login_hint "${asked.searchParams.get('login_hint')}"`);
    assert(/^renew:/.test(asked.searchParams.get('state') || ''), `state "${asked.searchParams.get('state')}"`);
    const got = await tab.evaluate(() => ({ accession: document.querySelector('#meta-accession').value, template: document.querySelector('#status-template').textContent }));
    assert(got.accession === '' && got.template === template, `after the renewal: accession "${got.accession}", template "${got.template}" (was "${template}")`);
    // With time to spare the sign-in is left alone: New case stays on the page.
    asked = null;
    await tab.fill('#meta-accession', 'S2610252');
    await newCase();
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent === 'New case', null, { timeout: 5000 });
    await tab.waitForTimeout(500);
    assert(!asked, `renewed again with 59 minutes left: ${asked}`);
    assert(errors.length === 0, `page errors: ${errors.join(' | ')}`);
    return `login_hint ${ACCOUNT}; back on a blank ${template.split(' · ')[0]}; a fresh sign-in is left alone`;
  } finally {
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  }
});

// Dermatoses (Phase 68): a pasted skin punch under a GVHD history opens the inflammatory skin biopsy form on the
// GVHD pattern (the history reaches the presets); the NIH 2014 category words the line and hides the Lerner grade
// when not Likely; a pattern swap shows that pattern's fields; a ?BCC punch stays out. Phase 69: every field gallery
// (Lerner, NIH, pattern, blister level, granuloma, panniculitis, vessels, DIF) opens with all its photos loaded.
await check('Dermatoses: a skin punch under a GVHD history opens the form on the GVHD pattern; the NIH category words the line; a ?BCC punch stays out', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  let routed = await pasteAndBuild('History\nDay 30 after allogeneic stem cell transplant, maculopapular rash ?GVHD\n\nSpecimen\n(A) Skin, abdomen, punch biopsy');
  assert(routed === 'skin_inflammatory', `GVHD punch routed to ${routed}`);
  let report = await reportText();
  assert(report.includes('SKIN, abdomen, punch biopsy - INTERFACE DERMATITIS, likely ACUTE GRAFT-VERSUS-HOST DISEASE (Lerner grade II)'), `GVHD line wrong: ${report.slice(-300)}`);
  assert(await shows('lerner') && await shows('gvhdFeatures') && !(await shows('dx')), 'the GVHD fields are not the ones showing');
  const gallery = async (id, expected, name) => {
    await page.locator(`.field[data-field="${id}"] .ref-toggle`).first().click();
    await page.waitForSelector(`#ref-drawer[data-active-field="${id}"] .ref-panel img`, { timeout: 5000 });
    const pics = page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel img`);
    const n = await pics.count();
    assert(n === expected, `${id} gallery holds ${n} photos, expected ${expected}`);
    for (let i = 0; i < n; i++) await pics.nth(i).scrollIntoViewIfNeeded();   // the photos load lazily
    await page.waitForFunction((fid) => [...document.querySelectorAll(`#ref-drawer[data-active-field="${fid}"] .ref-panel img`)].every((i) => i.complete && i.naturalWidth > 0), id, { timeout: 8000 });
    await page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel`).first().scrollIntoViewIfNeeded();
    const words = await page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel`).first().innerText();
    if (name) await shot(name);
    await page.locator(`.field[data-field="${id}"] .ref-toggle`).first().click();
    return words;
  };
  const lernerPanel = await gallery('lerner', 4, 'dermatoses-lerner-gallery');
  assert(lernerPanel.includes('skin explant assay'), 'the Lerner panel does not say where its photos come from');
  await pickField('nih', 'Possible GVHD');
  report = await reportText();
  assert(report.includes('INTERFACE DERMATITIS, possible ACUTE GRAFT-VERSUS-HOST DISEASE (please see description)'), `possible line wrong: ${report.slice(-300)}`);
  assert(!(await shows('lerner')), 'the Lerner grade still shows with Possible GVHD');
  const panel = await gallery('nih', 2);
  assert(panel.includes('Possible GVHD') && panel.includes('Minimal criterion'), `NIH panel text: ${panel.slice(0, 200)}`);
  await pickField('pattern', 'Spongiotic');
  report = await reportText();
  assert(report.includes('SKIN, abdomen, punch biopsy - SPONGIOTIC DERMATITIS (please see description)'), `spongiotic line wrong: ${report.slice(-300)}`);
  assert(await shows('featSpongiotic') && !(await shows('nih')), 'the spongiotic fields are not the ones showing');
  await gallery('pattern', 26, 'dermatoses-pattern-gallery');
  for (const [pattern, id, n] of [['Vesiculobullous', 'blisterLevel', 7], ['Granulomatous', 'granulomaType', 10], ['Panniculitis', 'compartment', 3], ['Vasculitis', 'vessels', 5]]) {
    await pickField('pattern', pattern);
    await gallery(id, n);
  }
  await pickField('dif', 'Positive');
  await gallery('difPattern', 7, 'dermatoses-dif-gallery');
  routed = await pasteAndBuild('History\n?BCC\n\nSpecimen\n(A) Skin, nose, punch biopsy');
  assert(routed !== 'skin_inflammatory', 'a ?BCC punch opened the Dermatoses form');
  return 'routed on the history, GVHD pattern preset; likely and possible lines; Lerner hides; spongiotic fields swap; galleries load (Lerner 4, NIH 2, pattern 26, blister 7, granuloma 10, panniculitis 3, vessels 5, DIF 7); a ?BCC punch stays out';
});

// Phase 76 (2026-10-23): sentinel node staging criteria. A pasted sentinel line opens the Lymph node form on
// the Breast criteria: the size category follows the deposit, the extranodal extent prints, the criteria
// panel opens, and isolated tumour cells and the treatment effect reach the diagnosis. The Melanoma criteria
// show the location and print no size category. The frozen sentinel node shows the fuller category labels
// and prints the extranodal extent.
await check('sentinel node: Breast criteria from a pasted line; category, extent, isolated tumour cells and treatment effect print; melanoma location; frozen extent', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const chosen = async (id) => {
    const chips = await page.locator(`.chips[data-field="${id}"] .chip[aria-pressed="true"]`).allTextContents();
    if (chips.length) return chips.map((c) => c.replace(/^\s*\d*\s*/, '').trim()).join(',');
    const sel = page.locator(`[data-field="${id}"] select`).first();
    return (await sel.count()) ? sel.inputValue() : '';
  };
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  const type = async (id, value) => { await page.fill(`#f-A-${id}`, value); await page.waitForTimeout(300); };
  const routed = await pasteAndBuild('Left sentinel lymph node, excision');
  assert(routed === 'lymph_node', `sentinel line routed to ${routed}`);
  assert(await chosen('criteria') === 'Breast carcinoma', `criteria read "${await chosen('criteria')}"`);
  await pickField('result', 'Metastatic carcinoma');
  await type('largestDeposit', '1.2');
  let report = await reportText();
  assert(report.includes('the largest deposit measuring 1.2 mm (micrometastasis).'), `category missing: ${report.slice(0, 900)}`);
  assert(report.includes('METASTATIC CARCINOMA (1/1); largest deposit 1.2 mm (micrometastasis); no extranodal extension'), `diagnosis wrong: ${report.slice(-300)}`);
  await pickField('extranodal', 'Present');
  assert(await shows('eneExtent'), 'the extranodal extent does not show');
  await pickField('eneExtent', 'More than 2 mm');
  report = await reportText();
  assert(report.includes('Extranodal extension is present, extending more than 2 mm beyond the lymph node capsule.') && report.includes('extranodal extension present (more than 2 mm)'), `extent missing: ${report.slice(-500)}`);
  await page.locator('.field[data-field="criteria"] .ref-toggle').first().click();
  await page.waitForSelector('#ref-drawer[data-active-field="criteria"] .ref-panel', { timeout: 5000 });
  const panel = await page.locator('#ref-drawer[data-active-field="criteria"] .ref-panel').first().innerText();
  assert(panel.includes('Macrometastasis: more than 2 mm.') && panel.includes('pN0(i+)') && panel.includes('no isolated tumour cell category'), `criteria panel text: ${panel.slice(0, 300)}`);
  await page.locator('#ref-drawer[data-active-field="criteria"] .ref-panel').first().scrollIntoViewIfNeeded();
  await shot('sentinel-criteria-panel');
  await page.locator('.field[data-field="criteria"] .ref-toggle').first().click();
  await pickField('result', 'Isolated tumour cells');
  await type('largestDeposit', '0.1');
  await pickField('treatmentEffect', 'Metastasis with evidence of response to therapy');
  report = await reportText();
  assert(report.includes('The lymph node contains isolated tumour cells, the largest cluster measuring 0.1 mm. There is evidence of response to presurgical therapy.'), `isolated tumour cells wrong: ${report.slice(0, 900)}`);
  assert(report.includes('ISOLATED TUMOUR CELLS ONLY (1/1); treatment effect present'), `diagnosis wrong: ${report.slice(-300)}`);
  assert((await checksText()).includes('pN0(i+)'), 'the isolated tumour cell check is missing');
  await pickField('criteria', 'Melanoma');
  assert(!(await shows('treatmentEffect')), 'the treatment effect shows with the Melanoma criteria');
  await pickField('result', 'Metastatic malignant melanoma');
  await pickField('extranodal', 'Not identified');
  await type('largestDeposit', '0.4');
  await pickField('location', 'Subcapsular');
  report = await reportText();
  assert(report.includes('involved by metastatic malignant melanoma in the subcapsular sinus, the largest deposit measuring 0.4 mm.'), `melanoma wording: ${report.slice(0, 900)}`);
  assert(report.includes('METASTATIC MALIGNANT MELANOMA (1/1); largest deposit 0.4 mm; subcapsular; no extranodal extension') && !/metastasis\)/.test(report), `melanoma diagnosis: ${report.slice(-300)}`);
  await page.locator('[data-field="location"]').first().scrollIntoViewIfNeeded();
  await shot('sentinel-melanoma');
  // The frozen form: a sentinel row arrives on Lymph node excision and the pathologist picks Frozen section.
  const box = page.locator('#meta-specimen');
  const accept = (d) => d.accept();
  await box.fill('');
  await box.type('Left SLN 1', { delay: 2 });
  await page.waitForSelector('#intake-preview table tr', { timeout: 5000 });
  await page.locator('#intake-preview select[aria-label="Template for part A"]').selectOption('frozen_section');
  await page.waitForTimeout(200);
  page.on('dialog', accept);
  await page.click('#btn-build-parts');
  await page.waitForTimeout(800);
  page.off('dialog', accept);
  const labels = (await page.locator('.chips[data-field="slnResult"] .chip').allTextContents()).map((c) => c.replace(/^\s*\d*\s*/, '').trim());
  assert(labels.includes('Micrometastasis (more than 0.2 mm to 2 mm, or more than 200 cells)'), `frozen result labels: ${JSON.stringify(labels)}`);
  await pickField('slnResult', 'Macrometastasis (more than 2 mm)');
  await type('slnMetMm', '6');
  await pickField('slnEne', 'Present');
  await pickField('slnEneExtent', 'More than 2 mm');
  report = await reportText();
  assert(report.includes('METASTATIC CARCINOMA, macrometastasis 6 mm, with extranodal extension (more than 2 mm) (1/1)'), `frozen diagnosis: ${report.slice(-300)}`);
  await page.locator('.chips[data-field="slnResult"]').first().scrollIntoViewIfNeeded();
  await shot('sentinel-frozen-extent');
  return 'sentinel line opens on Breast; micrometastasis from 1.2 mm; extent more than 2 mm in both sections; criteria panel; isolated tumour cells with treatment effect and the pN0(i+) check; melanoma subcapsular with no category; frozen labels and extent';
});

// Phase 77 (2026-10-23): the vulval carcinoma resection form from a pasted excision with a vulval carcinoma
// history; AJCC 9th edition pTNM printed with the option, the stage group in Checks only; the pattern field
// for squamous cell carcinoma only. A groin sentinel node in the same case opens on the vulval criteria.
await check('vulval carcinoma: a pasted excision with a vulval carcinoma history opens Vulva Ca; depth both ways, pT1b pN0(sn), stage group in Checks; a groin sentinel node on the vulval criteria', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const chosen = async (id) => {
    const chips = await page.locator(`.chips[data-field="${id}"] .chip[aria-pressed="true"]`).allTextContents();
    if (chips.length) return chips.map((c) => c.replace(/^\s*\d*\s*/, '').trim()).join(',');
    const sel = page.locator(`[data-field="${id}"] select`).first();
    return (await sel.count()) ? sel.inputValue() : '';
  };
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  const type = async (id, value) => { await page.fill(`#f-A-${id}`, value); await page.waitForTimeout(300); };
  // The LIS paste carries its own History block, as the specimen box placeholder shows.
  let routed = await pasteAndBuild('History\nVulval squamous cell carcinoma\n\nSpecimen\n(A) Left labium majus, wide local excision');
  assert(routed === 'vulval_carcinoma', `vulval excision routed to ${routed}`);
  assert(await chosen('laterality') === 'Left', `side read "${await chosen('laterality')}"`);
  assert(await chosen('procedure') === 'Wide excision', `procedure read "${await chosen('procedure')}"`);
  await pickField('histType', 'Basal cell carcinoma, NOS');
  assert(!(await shows('pattern')), 'the squamous pattern shows for a basal cell carcinoma');
  await pickField('histType', 'Squamous cell carcinoma, HPV-independent');
  assert(await shows('pattern'), 'the squamous pattern does not show');
  await pickField('pattern', 'Keratinising');
  await type('tumourSizeMm', '24');
  await type('doiMm', '4.5');
  await type('doiConventionalMm', '5');
  await pickField('p16', 'Negative');
  await pickField('p53', 'Abnormal, basal overexpression');
  await type('nodesExamined', '2');
  assert(await shows('nodeSampling'), 'the node sampling does not show once nodes are examined');
  await pickField('nodeSampling', 'Sentinel lymph node biopsy only');
  await pickField('nodeFindings', 'None identified');
  await page.locator('#case-options label', { hasText: 'Print the pTNM block (AJCC 9th edition)' }).locator('input').check();
  await page.waitForTimeout(300);
  let report = await reportText();
  assert(report.includes('The tumour is an HPV-independent squamous cell carcinoma with a keratinising pattern, invading to a depth of 4.5 mm.')
    && report.includes('On immunohistochemistry, p16 is negative and p53 shows an abnormal pattern of basal overexpression.'), `paragraph wrong: ${report.slice(0, 1400)}`);
  assert(report.includes('Depth of invasion: 4.5 mm (conventional method: 5 mm)'), 'depth line wrong');
  assert(report.includes('pTNM: pT1b pN0(sn)') && report.includes('pT1b pN0(sn) (AJCC 9th edition)'), `pTNM missing: ${report.slice(-700)}`);
  assert(report.includes('VULVA, left labium majus, wide excision'), `diagnosis head wrong: ${report.slice(-700)}`);
  assert(report.includes('Depth of invasion is measured by the FIGO 2021 method.'), 'the depth method is not in the comment');
  // The report pane holds the Checks panel too; only the blocks' text prints.
  const printed = (await page.locator('#report-blocks .block pre').allInnerTexts()).join('\n');
  assert(printed.includes('pT1b pN0(sn)') && !/FIGO stage|Stage group|\bIB\b/.test(printed), `a stage group reached the printed report: ${printed.slice(-600)}`);
  assert((await checksText()).includes('Stage group, AJCC 9th edition, matching FIGO 2021 (reference, not reported): IB'), `stage group missing from Checks: ${await checksText()}`);
  await page.locator('[data-field="doiMm"]').first().scrollIntoViewIfNeeded();
  await shot('vulva-synoptic');
  // A groin sentinel node in a vulval carcinoma case: the Lymph node excision form on the vulval criteria.
  routed = await pasteAndBuild('History\nVulval squamous cell carcinoma\n\nSpecimen\n(A) Left groin sentinel lymph node');
  assert(routed === 'lymph_node', `groin sentinel line routed to ${routed}`);
  assert(await chosen('criteria') === 'Vulval carcinoma', `criteria read "${await chosen('criteria')}"`);
  await pickField('result', 'Metastatic carcinoma');
  await type('largestDeposit', '0.2');
  assert((await checksText()).includes('0.2 mm or less is isolated tumour cells, pN0(i+) (AJCC 9th edition)'), `0.2 mm check missing: ${await checksText()}`);
  await type('largestDeposit', '3');
  report = await reportText();
  assert(report.includes('METASTATIC CARCINOMA (1/1); largest deposit 3 mm; no extranodal extension') && !/macrometastasis/.test(report), `groin node diagnosis: ${report.slice(-300)}`);
  assert((await checksText()).includes('This node alone: pN1a (AJCC 9th edition).'), `pN1a note missing: ${await checksText()}`);
  await page.locator('.field[data-field="criteria"] .ref-toggle').first().click();
  await page.waitForSelector('#ref-drawer[data-active-field="criteria"] .ref-panel', { timeout: 5000 });
  const panel = await page.locator('#ref-drawer[data-active-field="criteria"] .ref-panel').first().innerText();
  assert(panel.includes('Vulval carcinoma: the largest deposit'), `criteria panel text: ${panel.slice(0, 400)}`);
  await page.locator('#ref-drawer[data-active-field="criteria"] .ref-panel').first().scrollIntoViewIfNeeded();
  await shot('vulva-groin-sentinel');
  await page.locator('.field[data-field="criteria"] .ref-toggle').first().click();
  return 'excision line with a vulval SCC history opens Vulva Ca, left, wide excision; pattern for SCC only; depth both ways; pT1b pN0(sn) printed with the option; stage group IB in Checks; groin sentinel node on the vulval criteria, 0.2 mm ITC check, 3 mm pN1a note, criteria panel';
});

// Phase 78 (2026-10-23): vulval carcinoma reference galleries. Eight panels of vulval photographs (no stand-ins
// from other sites, by the user's decision); the ExpertPath topics are links only, opening in a new tab with the
// reader's own login. The node panel is criteria only. Opening every panel leaves the printed report unchanged.
await check('vulval carcinoma galleries: eight panels open with their photographs loaded; ExpertPath topics are links only; the printed report is unchanged', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const routed = await pasteAndBuild('History\nVulval squamous cell carcinoma\n\nSpecimen\n(A) Left labium majus, wide local excision');
  assert(routed === 'vulval_carcinoma', `vulval excision routed to ${routed}`);
  await pickField('adjacent', 'HSIL (VIN 3)');
  await pickField('adjacent', 'Paget disease (intraepithelial)');
  await page.fill('#f-A-nodesExamined', '2');
  await page.waitForTimeout(300);
  const printedBefore = (await page.locator('#report-blocks .block pre').allInnerTexts()).join('\n');
  const gallery = async (id, expected, links, name) => {
    const toggle = page.locator(`.field[data-field="${id}"] .ref-toggle`).first();
    assert(await toggle.count(), `no gallery toggle on ${id}`);
    const label = (await toggle.innerText()).trim();
    assert(label.endsWith(expected ? `Compare photos (${expected})` : 'Show criteria'), `${id} toggle reads "${label}"`);
    await toggle.click();
    await page.waitForSelector(`#ref-drawer[data-active-field="${id}"] .ref-panel`, { timeout: 5000 });
    const pics = page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel img`);
    const n = await pics.count();
    assert(n === expected, `${id} gallery holds ${n} photos, expected ${expected}`);
    for (let i = 0; i < n; i++) await pics.nth(i).scrollIntoViewIfNeeded();   // the photos load lazily
    if (n) await page.waitForFunction((fid) => [...document.querySelectorAll(`#ref-drawer[data-active-field="${fid}"] .ref-panel img`)].every((i) => i.complete && i.naturalWidth > 0), id, { timeout: 8000 });
    const anchors = await page.locator(`#ref-drawer[data-active-field="${id}"] .ref-links a`).evaluateAll((as) => as.map((a) => ({ href: a.href, target: a.target, rel: a.rel, text: a.textContent })));
    assert(anchors.length === links, `${id} lists ${anchors.length} ExpertPath links, expected ${links}`);
    for (const a of anchors) assert(a.href.startsWith('https://app.expertpath.com/document/') && a.target === '_blank' && a.rel.includes('noopener') && a.text.startsWith('ExpertPath: '), `${id} link ${JSON.stringify(a)}`);
    const srcs = await pics.evaluateAll((is) => is.map((i) => i.src));
    assert(srcs.every((s) => !/expertpath/i.test(s)), `${id} shows an image from ExpertPath`);
    const words = await page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel`).first().innerText();
    await page.locator(`#ref-drawer[data-active-field="${id}"] .ref-panel`).first().scrollIntoViewIfNeeded();
    if (name) await shot(name);
    await toggle.click();
    return words;
  };
  await gallery('histType', 10, 6, 'vulva-type-gallery');
  const doiPanel = await gallery('doi', 5, 0, 'vulva-doi-gallery');
  assert(doiPanel.includes('dysplastic, tumour-free rete ridge'), `depth panel text: ${doiPanel.slice(0, 300)}`);
  await gallery('growthPattern', 4, 2);
  await gallery('precursorMargin', 6, 3, 'vulva-precursor-gallery');
  await gallery('pagetMargin', 1, 1);
  const nodePanel = await gallery('nodeSampling', 0, 0);
  for (const pn of ['pN0(i+)', 'pN1mi', 'pN1a', 'pN1b', 'pN1c', 'pN2']) assert(nodePanel.includes(pn), `node panel lacks ${pn}`);
  await gallery('p16', 5, 0);
  await gallery('p53', 7, 0);
  const printedAfter = (await page.locator('#report-blocks .block pre').allInnerTexts()).join('\n');
  assert(printedAfter === printedBefore, 'opening the galleries changed the printed report');
  assert(!/\((H&E|p16 immunostain|p53 immunostain|diagram)\)\.|ExpertPath/.test(printedAfter), `gallery text reached the printed report: ${printedAfter.slice(-400)}`);
  return 'adjacent HSIL and Paget ticked, two nodes; galleries load (type 10 with 6 ExpertPath links, depth 5, border 4 with 2, precursor margin 6 with 3, Paget margin 1 with 1, nodes criteria only, p16 5, p53 7); links open in a new tab; printed report unchanged';
});

// Phase 83 (2026-11-04): the ureter and renal pelvis carcinoma resection form from a pasted nephroureterectomy
// with a renal pelvis carcinoma history; the margins follow the procedure and the bladder cuff; AJCC 8th edition
// pTNM printed with the option, the stage group in Checks only. A ureteric washing keeps urine cytology.
await check('upper tract carcinoma: a pasted nephroureterectomy opens Ureter / pelvis Ca; margins follow the bladder cuff; pT3 pN0, stage group in Checks; a ureteric washing keeps urine cytology', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const chosen = async (id) => {
    const chips = await page.locator(`.chips[data-field="${id}"] .chip[aria-pressed="true"]`).allTextContents();
    if (chips.length) return chips.map((c) => c.replace(/^\s*\d*\s*/, '').trim()).join(',');
    const sel = page.locator(`[data-field="${id}"] select`).first();
    return (await sel.count()) ? sel.inputValue() : '';
  };
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  const type = async (id, value) => { await page.fill(`#f-A-${id}`, value); await page.waitForTimeout(300); };
  let routed = await pasteAndBuild('History\nLeft renal pelvis urothelial carcinoma\n\nSpecimen\n(A) Left nephroureterectomy with bladder cuff');
  assert(routed === 'ureter_renal_pelvis_carcinoma', `nephroureterectomy routed to ${routed}`);
  assert(await chosen('laterality') === 'Left', `side read "${await chosen('laterality')}"`);
  assert(await chosen('procedure') === 'Nephroureterectomy, complete', `procedure read "${await chosen('procedure')}"`);
  assert(await chosen('tumourSite') === 'Renal pelvis', `site read "${await chosen('tumourSite')}"`);
  assert(!(await shows('ureterLevel')) && !(await shows('proximalMargin')), 'the ureteric level or the proximal ureteric margin shows for a renal pelvis nephroureterectomy');
  await pickField('bladderCuff', 'Present');
  assert(await shows('bladderCuffMargin') && !(await shows('distalMargin')), 'with a bladder cuff the cuff margin should show instead of the distal ureteric margin');
  await pickField('histType', 'Urothelial carcinoma, invasive (conventional)');
  assert(await shows('subtypes'), 'the subtypes do not show for an invasive urothelial carcinoma');
  await pickField('grade', 'High grade');
  await pickField('extension', 'Invades the renal parenchyma');
  await type('tumourSizeMm', '35');
  await pickField('bladderCuffMargin', 'Uninvolved');
  await pickField('softTissueMargin', 'Uninvolved');
  await type('softTissueMarginMm', '25');
  await type('nodesExamined', '3');
  await type('nodesInvolved', '0');
  await page.locator('#case-options label', { hasText: 'Print the pTNM block (AJCC 8th edition)' }).locator('input').check();
  await page.waitForTimeout(300);
  const report = await reportText();
  assert(report.includes('The tumour is a high-grade urothelial carcinoma invading the renal parenchyma.'), `paragraph wrong: ${report.slice(0, 1400)}`);
  assert(report.includes('pTNM: pT3 pN0') && report.includes('pT3 pN0 (AJCC 8th edition)'), `pTNM missing: ${report.slice(-700)}`);
  assert(report.includes('KIDNEY AND URETER, left, nephroureterectomy'), `diagnosis head wrong: ${report.slice(-700)}`);
  const printed = (await page.locator('#report-blocks .block pre').allInnerTexts()).join('\n');
  assert(printed.includes('pT3 pN0') && !/Stage group|\bIII\b/.test(printed), `a stage group reached the printed report: ${printed.slice(-600)}`);
  assert((await checksText()).includes('Stage group, AJCC 8th edition (reference, not reported): III'), `stage group missing from Checks: ${await checksText()}`);
  await page.locator('[data-field="extension"]').first().scrollIntoViewIfNeeded();
  await shot('upper-tract-synoptic');
  routed = await pasteAndBuild('History\nLeft ureteric tumour\n\nSpecimen\n(A) Left ureteric washing');
  assert(routed === 'urine_cytology', `ureteric washing routed to ${routed}`);
  return 'nephroureterectomy line with a renal pelvis carcinoma history opens Ureter / pelvis Ca, left, complete, renal pelvis; cuff margin instead of the distal margin; pT3 pN0 printed with the option; stage group III in Checks; ureteric washing on urine cytology';
});

// Phase 84 (2026-11-10): the soft tissue sarcoma resection form from a pasted thigh wide excision with a sarcoma
// history; the FNCLCC grade from its three scores, one margin per line under the Surgical margin row, the AJCC 8th
// edition pT printed with the option and the stage group in Checks only. A benign excision with an atypical
// lipomatous tumour ticked offers "Upgrade this part" and opens the sarcoma form with its answers carried over.
await check('soft tissue sarcoma: a pasted thigh wide excision opens Sarcoma; FNCLCC grade 3, pT2, stage group in Checks; a benign ALT excision upgrades in place', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const chosen = async (id) => {
    const chips = await page.locator(`.chips[data-field="${id}"] .chip[aria-pressed="true"]`).allTextContents();
    if (chips.length) return chips.map((c) => c.replace(/^\s*\d*\s*/, '').trim()).join(',');
    const sel = page.locator(`[data-field="${id}"] select`).first();
    return (await sel.count()) ? sel.inputValue() : '';
  };
  const type = async (id, value) => { await page.fill(`#f-A-${id}`, value); await page.waitForTimeout(300); };
  let routed = await pasteAndBuild('History\nRight thigh sarcoma\n\nSpecimen\n(A) Right thigh tumour, wide excision');
  assert(routed === 'soft_tissue_sarcoma', `thigh wide excision routed to ${routed}`);
  assert(await chosen('procedure') === 'Wide resection', `procedure read "${await chosen('procedure')}"`);
  assert(await chosen('siteGroup') === 'Trunk and extremities', `site group read "${await chosen('siteGroup')}"`);
  await pickField('histType', 'Undifferentiated pleomorphic sarcoma');
  await type('tumourSizeMm', '80');
  await type('mitoticCount', '30');
  await pickField('necrosis', 'Less than 50% tumour necrosis');
  await type('marginsText', 'Deep: 3 (block 4)\nProximal: clear by 25 mm (block 5)');
  await page.locator('#case-options label', { hasText: 'Print the pTNM block (AJCC 8th edition)' }).locator('input').check();
  await page.waitForTimeout(300);
  let report = await reportText();
  assert(report.includes('Histologic grade (FNCLCC grading): Grade 3 (score 6 to 8, high grade)'), `grade row wrong: ${report.slice(0, 1600)}`);
  assert(report.includes('Surgical margin: Uninvolved by tumour (closest 3 mm, deep margin)') && report.includes('Deep margin: Clear by 3 mm (block 4)'), `margins wrong: ${report.slice(-1200)}`);
  assert(report.includes('pTNM: pT2'), `pT missing: ${report.slice(-900)}`);
  assert(report.includes('SOFT TISSUE, right thigh tumour, wide excision:') && report.includes('- UNDIFFERENTIATED PLEOMORPHIC SARCOMA,') && report.includes('- FNCLCC Grade 3,'), `diagnosis wrong: ${report.slice(-500)}`);
  const printed = (await page.locator('#report-blocks .block pre').allInnerTexts()).join('\n');
  assert(!/Stage group|\bIIIA\b/.test(printed), `a stage group reached the printed report: ${printed.slice(-600)}`);
  assert((await checksText()).includes('Stage group, AJCC 8th edition (reference, not reported): IIIA'), `stage group missing from Checks: ${await checksText()}`);
  await page.locator('[data-field="histType"]').first().scrollIntoViewIfNeeded();
  await shot('soft-tissue-sarcoma-synoptic');
  // Upgrade from the benign form: the ticked atypical lipomatous tumour, the depth and MDM2 carry over.
  // Cleared first: Build parts keeps the case's clinical history, and its "sarcoma" would route the excision too.
  await clearMeta(page);
  await page.waitForTimeout(300);
  routed = await pasteAndBuild('Soft tissue, right thigh, excision');
  assert(routed === 'soft_tissue_benign', `benign excision routed to ${routed}`);
  assert(!(await page.locator('button', { hasText: 'Upgrade this part' }).count()), 'Upgrade this part shows for a lipoma');
  await pickField('diagnosis', 'Atypical lipomatous tumour – see comment');
  await pickField('location', 'Subcutaneous');
  await pickField('mdm2', 'Amplified');
  const up = page.locator('button', { hasText: 'Upgrade this part' }).first();
  assert(await up.count(), 'Upgrade this part does not show for an atypical lipomatous tumour');
  await up.click();
  await page.waitForTimeout(800);
  const now = await page.locator('select[aria-label="Template for part A"]').first().inputValue();
  assert(now === 'soft_tissue_sarcoma', `the part is on ${now} after the upgrade`);
  assert(await chosen('histType') === 'Atypical lipomatous tumour', `type read "${await chosen('histType')}"`);
  assert(await chosen('depth') === 'Subcutis' && await chosen('mdm2') === 'Amplification detected' && await chosen('siteGroup') === 'Trunk and extremities', `carried over: depth "${await chosen('depth')}", MDM2 "${await chosen('mdm2')}", site group "${await chosen('siteGroup')}"`);
  report = await reportText();
  // No grade (an atypical lipomatous tumour is not graded in the diagnosis) and no margins typed yet: the type closes the line.
  const dx = report.slice(Math.max(0, report.indexOf('SOFT TISSUE, right thigh')), report.indexOf('SOFT TISSUE, right thigh') + 120);
  assert(dx.startsWith('SOFT TISSUE, right thigh tumour, excision:') && dx.includes('- ATYPICAL LIPOMATOUS TUMOUR.'), `upgraded diagnosis wrong: ${dx || report.slice(0, 500)}`);
  assert(report.includes('MDM2 amplification (FISH): Amplification detected'), `MDM2 missing after the upgrade: ${report.slice(-900)}`);
  return 'thigh wide excision under a sarcoma history opens Sarcoma on Wide resection and Trunk and extremities; UPS grade 3 (7), closest margin 3 mm deep, pT2 printed with the option, IIIA in Checks only; benign ALT excision upgrades in place with depth, site group and MDM2 carried over';
});

// Phase 85 (2026-11-11): the cervical carcinoma resection form from a pasted cone biopsy with a cervical
// adenocarcinoma history; the margins follow the procedure, the depth prints in its band with the measurement,
// the AJCC version 9 pT printed with the option and the stage group in Checks only. A LEEP with a squamous cell
// carcinoma ticked offers "Upgrade this part" and opens the carcinoma form with its answers carried over.
await check('cervical carcinoma: a pasted cone biopsy opens Cervix Ca; depth 1.9 mm prints Not more than 3 mm, pT1a1, stage group in Checks; a LEEP with a squamous cell carcinoma upgrades in place', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const chosen = async (id) => {
    const chips = await page.locator(`.chips[data-field="${id}"] .chip[aria-pressed="true"]`).allTextContents();
    if (chips.length) return chips.map((c) => c.replace(/^\s*\d*\s*/, '').trim()).join(',');
    const sel = page.locator(`[data-field="${id}"] select`).first();
    return (await sel.count()) ? sel.inputValue() : '';
  };
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  const type = async (id, value) => { await page.fill(`#f-A-${id}`, value); await page.waitForTimeout(300); };
  let routed = await pasteAndBuild("History\nAdenocarcinoma of cervix on punch biopsy\n\nSpecimen\n(A) Cervix, cone biopsy (stitch at 12 o'clock)");
  assert(routed === 'cervical_carcinoma', `cone biopsy routed to ${routed}`);
  assert(await chosen('procedure') === 'Cone biopsy', `procedure read "${await chosen('procedure')}"`);
  assert(await page.inputValue('#f-A-orientation') === "stitch at 12 o'clock", `orientation read "${await page.inputValue('#f-A-orientation')}"`);
  assert(await shows('ectoMargin') && await shows('endoMargin') && await shows('radialMargin') && !(await shows('vaginalMargin')), 'a cone should offer the ectocervical, endocervical and radial margins and no vaginal cuff margin');
  await pickField('histType', 'Adenocarcinoma, HPV-associated');
  await pickField('adenoSubtype', 'Usual type');
  await pickField('silva', 'Pattern A');
  await type('doiMm', '1.9');
  await type('doiSite', "7 o'clock");
  await type('ectoMarginMm', '4');
  await type('endoMarginMm', '3');
  await type('radialMarginMm', '2');
  await page.locator('#case-options label', { hasText: 'Print the pTNM block (AJCC 9th edition)' }).locator('input').check();
  await page.waitForTimeout(300);
  let report = await reportText();
  assert(report.includes("- Depth of stromal invasion: Not more than 3 mm (deepest 1.9 mm, 7 o'clock)"), `depth row wrong: ${report.slice(0, 1400)}`);
  assert(report.includes('- Surgical margins: Uninvolved by invasive adenocarcinoma') && report.includes('- Radial (circumferential) margin: 2 mm'), `margins wrong: ${report.slice(-1200)}`);
  assert(report.includes('- pTNM: pT1a1') && report.includes('- pT1a1 (AJCC 9th edition).'), `pT missing: ${report.slice(-700)}`);
  assert(report.includes('CERVIX, cone biopsy:') && report.includes('- ADENOCARCINOMA, HPV-associated') && report.includes('- Margins clear'), `diagnosis wrong: ${report.slice(-500)}`);
  const printed = (await page.locator('#report-blocks .block pre').allInnerTexts()).join('\n');
  assert(!/Stage group|FIGO|\bIA1\b/.test(printed), `a stage group reached the printed report: ${printed.slice(-600)}`);
  assert((await checksText()).includes('Stage group, AJCC 9th edition, matching FIGO 2018 (reference, not reported): IA1'), `stage group missing from Checks: ${await checksText()}`);
  await page.locator('[data-field="doiMm"]').first().scrollIntoViewIfNeeded();
  await shot('cervical-carcinoma-synoptic');
  // Upgrade from the LEEP form: the procedure, the type, the depth and the adjacent HSIL carry over.
  // Cleared first: Build parts keeps the case's clinical history, and its carcinoma would route the LEEP too.
  await clearMeta(page);
  await page.waitForTimeout(300);
  routed = await pasteAndBuild('Cervix, LEEP');
  assert(routed === 'cervical_excision', `LEEP routed to ${routed}`);
  assert(!(await page.locator('button', { hasText: 'Upgrade this part' }).count()), 'Upgrade this part shows before a carcinoma is ticked');
  await pickField('squamous', 'Squamous cell carcinoma');
  await type('invasionDepth', '4');
  const up = page.locator('button', { hasText: 'Upgrade this part' }).first();
  assert(await up.count(), 'Upgrade this part does not show for a squamous cell carcinoma');
  await up.click();
  await page.waitForTimeout(800);
  const now = await page.locator('select[aria-label="Template for part A"]').first().inputValue();
  assert(now === 'cervical_carcinoma', `the part is on ${now} after the upgrade`);
  assert(await chosen('procedure') === 'Loop excision (LEEP / LLETZ)' && await chosen('histType') === 'Squamous cell carcinoma, NOS', `carried over: procedure "${await chosen('procedure')}", type "${await chosen('histType')}"`);
  assert(await page.inputValue('#f-A-doiMm') === '4', `depth read "${await page.inputValue('#f-A-doiMm')}"`);
  report = await reportText();
  assert(report.includes('- Depth of stromal invasion: Greater than 3 mm but not more than 5 mm'), `upgraded depth wrong: ${report.slice(0, 1400)}`);
  assert(report.includes('CERVIX, LEEP:') && report.includes('- SQUAMOUS CELL CARCINOMA'), `upgraded diagnosis wrong: ${report.slice(-500)}`);
  assert(report.includes('High-grade squamous intraepithelial lesion'), `adjacent HSIL not carried over: ${report.slice(-900)}`);
  return 'cone biopsy line under a cervical adenocarcinoma history opens Cervix Ca on Cone biopsy with the stitch; cone margins only; HPV-associated adenocarcinoma 1.9 mm prints Not more than 3 mm, pT1a1 with the option, IA1 in Checks only; LEEP with a squamous cell carcinoma upgrades in place with the procedure, type, depth and adjacent HSIL';
});

// Proofreading before sign-out (docs/specs/proofreading.md, Phase 86). A stand-in for Han Slide on
// 127.0.0.1:47321 answers as Han Slide does: the pairing code as a bearer token, CORS for this
// page's origin only, and an answer in PPLX 27B's shape built from the report it is sent. The real
// model runs only on the Mac, so this checks the page's side of the exchange.
await check('proofreading: off asks nothing; Ready asks the stand-in Han Slide; Accept, Dismiss and Accept all; the record after a reload; Copy for LIS asks once', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const CODE = 'QA12-QA34-QA56-QA78';
  const seen = [];
  const standIn = createServer(async (req, res) => {
    const origin = req.headers.origin || '';
    const cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Private-Network': 'true', 'Cache-Control': 'no-store' };
    const json = (code, o) => res.writeHead(code, { ...(origin === `http://localhost:${PORT}` ? cors : {}), 'Content-Type': 'application/json' }).end(JSON.stringify(o));
    if (origin !== `http://localhost:${PORT}`) return json(403, { error: 'origin' });
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
    let body = '';
    for await (const c of req) body += c;
    seen.push({ path: req.url, auth: req.headers.authorization || '', body });
    if (req.headers.authorization !== `Bearer ${CODE}`) return json(401, { error: 'unpaired' });
    if (req.url === '/v1/status') return json(200, { app: 'Han Slide', version: '1.13.0', api: 1, model: 'PPLX 27B', ready: true, why: '', paired: true });
    if (req.url !== '/v1/proofread') return json(404, { error: 'not found' });
    const { prompt } = JSON.parse(body);
    const dx = (prompt.split('[DX]\n')[1] || '').split('\n')[0];
    const edits = [];
    if (prompt.includes('Sections shows')) edits.push({ section: 'MICRO', find: 'Sections shows', replace: 'Sections show', kind: 'grammar', why: 'Plural verb' });
    if (prompt.includes('recieved')) edits.push({ section: 'MICRO', find: 'recieved', replace: 'received', kind: 'spelling', why: 'Spelling' });
    const flags = [{ section: 'DX', quote: dx, why: 'QA flag one' }, { section: 'MICRO', quote: 'There is no evidence of malignancy.', why: 'QA flag two' }];
    return json(200, { text: '```json\n' + JSON.stringify({ edits, flags }) + '\n```', seconds: 1.2, outputTokens: 80, model: 'PPLX 27B', version: '1.13.0' });
  });
  await new Promise((resolve) => standIn.listen(47321, '127.0.0.1', resolve));
  const box = page.locator('#review-drawer details.proof', { has: page.locator('summary h3', { hasText: /^Proofreading/ }) });
  const openReview = async () => {
    if (await page.locator('#review-drawer').isHidden()) {
      await page.click('#btn-open-review');
      await page.waitForSelector('#review-drawer:not([hidden])', { timeout: 5000 });
    }
  };
  const row = (text) => box.locator('.proof-item', { hasText: text }).first();
  const toastText = async () => (await page.locator('#toast').textContent()) || '';
  const settings = async (on, code) => {
    await caseMenu(page, 'Settings');
    await page.waitForSelector('#dlg-settings[open]');
    await page.setChecked('#cfg-proofOn', on);
    if (code !== undefined) await page.fill('#cfg-proofCode', code);
  };
  const saveSettings = async () => { await page.click('#settings-form button[value="save"]'); await page.waitForTimeout(300); };
  const editBlock = async (name, text) => {
    const block = page.locator('#report-blocks .block', { has: page.locator('h3', { hasText: name }) }).first();
    await block.locator('button', { hasText: 'Edit' }).click();
    await block.locator('textarea').fill(text);
    await block.locator('button', { hasText: 'Done' }).click();
    await page.waitForTimeout(300);
  };
  try {
    await page.click('#btn-palette');
    await page.waitForSelector('#dlg-palette[open]');
    await page.locator('#palette-list [data-template="gastric_biopsy"]').first().click();
    await page.waitForTimeout(300);
    await caseMenu(page, 'Example');
    await page.fill('#meta-accession', 'S26-01185');
    // Off (the default): Ready asks nothing and the box is not there.
    await page.selectOption('#meta-status', 'ready');
    await page.waitForTimeout(500);
    assert(seen.length === 0, `with proofreading off the page asked Han Slide ${seen.length} times`);
    assert(!(await box.count()), 'the Proofreading box shows with proofreading off and nothing found');
    await page.selectOption('#meta-status', 'draft');
    // Settings: the code is tidied, Test asks for Han Slide's state with it.
    await settings(true, 'qa12 qa34 qa56 qa78');
    await page.click('#btn-proof-test');
    await page.waitForFunction(() => /Connected to Han Slide 1\.13\.0: PPLX 27B is ready\./.test(document.querySelector('#cfg-proofStatus')?.textContent || ''), null, { timeout: 5000 });
    assert(await page.inputValue('#cfg-proofCode') === CODE, `code read ${await page.inputValue('#cfg-proofCode')}`);
    await saveSettings();
    assert(seen.length === 1 && seen[0].path === '/v1/status' && seen[0].auth === `Bearer ${CODE}`, `Test sent ${JSON.stringify(seen.map((s) => [s.path, s.auth]))}`);
    await openReview();
    assert(/not proofread yet/.test(await box.locator('summary').innerText()), `box summary: ${await box.innerText()}`);
    // A typed microscopy with genuine rule + model findings (and valid Transatlantic "tumor" untouched): Ready asks once.
    await editBlock('Microscopic', 'Sections shows antral mucosa with a tumor-free surface. The the fragments were recieved intact.\nThere is no evidence of malignancy.');
    await page.selectOption('#meta-status', 'ready');
    await row('QA flag two').waitFor({ timeout: 8000 });
    const asks = seen.filter((s) => s.path === '/v1/proofread');
    assert(asks.length === 1, `${asks.length} proofread requests`);
    const sent = JSON.parse(asks[0].body);
    assert(sent.prompt.startsWith('TASK: proofread') && sent.prompt.includes('[MICRO]\nSections shows antral mucosa') && sent.maxTokens === 2000 && /British/.test(sent.system), 'the question is not in the expected shape');
    assert(!sent.prompt.includes('S26-01185'), 'the accession number was sent to Han Slide');
    let text = await box.innerText();
    for (const want of ['typed twice', 'shows', 'recieved', 'QA flag one', 'QA flag two', '1 rewrite', '2 to look at', '3 changes', 'Accept all (3)']) assert(text.includes(want), `box lacks "${want}": ${text}`);
    assert((await box.locator('.proof-item.rewrite').count()) === 1, 'per-section edits were not consolidated into one rewrite preview');
    assert((await box.locator('.proof-item.rewrite .chg').count()) === 3, 'the rule and model edits should yield 3 deduplicated tracked changes');
    // Dismiss one flag, then accept all 3 consolidated microscopy edits in one step.
    await row('QA flag one').locator('button', { hasText: 'Dismiss' }).click();
    await page.waitForTimeout(200);
    await box.locator('.proof-item.rewrite button', { hasText: 'Accept all (3)' }).click();
    await page.waitForTimeout(300);
    const report = await page.locator('#report-blocks .block pre').allInnerTexts().then((t) => t.join('\n'));
    assert(report.includes('Sections show antral mucosa with a tumor-free surface. The fragments were received intact.'), `Accept all (3) left: ${report.slice(0, 400)}`);
    text = await box.innerText();
    assert(!text.includes('QA flag one') && text.includes('QA flag two') && /1 to look at/.test(text), `after Dismiss and Accept all: ${text}`);
    assert(/\(2 accepted, 1 dismissed\); unchanged since\./.test(text), `record line: ${text}`);
    // Copy for LIS asks while a suggestion is open, once for the same ones.
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    let asked = 0;
    const accept = (d) => { asked++; d.accept(); };
    page.on('dialog', accept);
    await page.click('#btn-copy-lis');
    await page.waitForTimeout(300);
    await page.click('#btn-copy-lis');
    await page.waitForTimeout(300);
    page.off('dialog', accept);
    assert(asked === 1, `Copy for LIS asked ${asked} times`);
    const clip = String(await page.evaluate(() => navigator.clipboard.readText()));
    assert(clip.includes('<<<MICROSCOPY>>>') && clip.includes('Sections show antral mucosa'), 'the payload lacks the accepted microscopy');
    // The record is kept with the case: back after a reload, and Proofread again keeps the dismissal.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    await openReview();
    text = await box.innerText();
    assert(/Proofread at \d\d:\d\d by PPLX 27B via Han Slide 1\.13\.0 \(2 accepted, 1 dismissed\); unchanged since\./.test(text) && text.includes('QA flag two'), `after a reload: ${text}`);
    await box.locator('button', { hasText: 'Proofread again' }).click();
    await page.waitForFunction(() => {
      const s = [...document.querySelectorAll('#review-drawer details.proof')].find((d) => /^Proofreading/.test(d.querySelector('summary h3')?.textContent || ''))?.querySelector('summary')?.textContent || '';
      return /nothing open|to look at/.test(s) && !/is reading the report/.test(s);
    }, null, { timeout: 8000 });
    await page.waitForTimeout(300);
    text = await box.innerText();
    assert(seen.filter((s) => s.path === '/v1/proofread').length === 2, 'Proofread again did not ask');
    assert(!text.includes('QA flag one') && text.includes('QA flag two'), `a dismissed flag came back: ${text}`);
    // A change after proofreading is named in Checks and in the Copy for LIS toast.
    await editBlock('Diagnosis', 'STOMACH, antrum, biopsy:\n- MILD CHRONIC GASTRITIS.');
    text = await box.innerText();
    assert(/changed since: Diagnosis\./.test(text), `changed line: ${text}`);
    page.on('dialog', accept);
    await page.click('#btn-copy-lis');
    await page.waitForTimeout(200);
    page.off('dialog', accept);
    assert(/Changed since proofreading: .*Diagnosis/.test(await toastText()), `toast: ${await toastText()}`);
    await shot('proofreading');
    // With nothing open, Copy for LIS copies without asking.
    await row('QA flag two').locator('button', { hasText: 'Dismiss' }).click();
    await page.waitForTimeout(200);
    asked = 0;
    page.on('dialog', accept);
    await page.click('#btn-copy-lis');
    await page.waitForTimeout(300);
    page.off('dialog', accept);
    assert(asked === 0, `Copy for LIS asked ${asked} times with nothing open`);
    // Off again: nothing more is asked.
    await settings(false);
    await saveSettings();
    const before = seen.length;
    await page.selectOption('#meta-status', 'draft');
    await page.selectOption('#meta-status', 'ready');
    await page.waitForTimeout(400);
    assert(seen.length === before, 'the page asked Han Slide with proofreading off');
    await page.selectOption('#meta-status', 'draft');
    return `${seen.length} requests to the stand-in (1 Test, 2 proofreads); rule and model suggestions together, Accept, Dismiss and Accept all; record and dismissal kept over a reload and a second proofread; Copy for LIS asked once, and not with nothing open`;
  } finally {
    await new Promise((resolve) => standIn.close(resolve));
  }
});

// Accepting proofreading into the form (docs/specs/proofreading.md, Phase 87). The stand-in answers the
// skin excision example with a flagged change of a measurement and rewrites of the macroscopic and
// microscopic descriptions, the macroscopic one moving a sentence. A change a field gives goes into
// the form; the rest is kept over the form's wording, follows later form changes, is listed in Checks
// where it no longer fits, and comes out with Revert in the block.
await check('proofreading into the form: a flagged change sets its field; rewrites are kept over the form\'s wording, follow form changes, are listed when they no longer fit, and Revert takes them out', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const CODE = 'QA12-QA34-QA56-QA78';
  const MICRO_OLD = 'Sections show a piece of hair bearing skin with epidermis and dermis. A basaloid tumour is seen arising from the epidermis and infiltrating into the dermis, forming solid nodules with peripheral palisading.';
  const MICRO_NEW = 'Sections show hair bearing skin, in which a basaloid tumour arises from the epidermis and infiltrates the dermis as solid nodules with peripheral palisading.';
  const SUTURE_OLD = "A suture marks 12 o'clock, taken as superior. The lesion is 2 mm from the closest skin edge. The deep surface is inked.";
  const SUTURE_NEW = "The lesion is 2 mm from the closest skin edge. The deep surface is inked, and a suture marks 12 o'clock, taken as superior.";
  const asks = [];
  const standIn = createServer(async (req, res) => {
    const origin = req.headers.origin || '';
    const cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Private-Network': 'true', 'Cache-Control': 'no-store' };
    const json = (code, o) => res.writeHead(code, { ...(origin === `http://localhost:${PORT}` ? cors : {}), 'Content-Type': 'application/json' }).end(JSON.stringify(o));
    if (origin !== `http://localhost:${PORT}`) return json(403, { error: 'origin' });
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
    let body = '';
    for await (const c of req) body += c;
    if (req.headers.authorization !== `Bearer ${CODE}`) return json(401, { error: 'unpaired' });
    if (req.url === '/v1/status') return json(200, { app: 'Han Slide', version: '1.13.0', api: 1, model: 'PPLX 27B', ready: true, why: '', paired: true });
    if (req.url !== '/v1/proofread') return json(404, { error: 'not found' });
    const { prompt } = JSON.parse(body);
    asks.push(prompt);
    const section = (tag) => (prompt.match(new RegExp(`\\[${tag}\\]\\n([\\s\\S]*?)\\n\\n(?:\\[[A-Z]+\\]|Reply with)`)) || [])[1] || '';
    const macro = section('MACRO');
    const micro = section('MICRO');
    const flags = [];
    const rewrites = [];
    if (macro.includes('nodule measuring 0.8 cm')) flags.push({ section: 'MACRO', quote: 'nodule measuring 0.8 cm', replace: 'nodule measuring 0.9 cm', why: 'QA size flag' });
    if (macro.includes('is an ellipse of skin measuring 2.5 x 1.2 x 0.6 cm bearing')) rewrites.push({ section: 'MACRO', text: macro.replace('is an ellipse of skin measuring 2.5 x 1.2 x 0.6 cm bearing', 'is a 2.5 x 1.2 x 0.6 cm ellipse of skin bearing').replace(SUTURE_OLD, SUTURE_NEW), why: 'QA macro rewrite' });
    if (micro.includes(MICRO_OLD)) rewrites.push({ section: 'MICRO', text: micro.replace(MICRO_OLD, MICRO_NEW).replace('- Superior: 1.5 mm', '- Superior: 1.6 mm'), why: 'QA micro rewrite' });
    return json(200, { text: '```json\n' + JSON.stringify({ edits: [], flags, rewrites }) + '\n```', seconds: 2.4, outputTokens: 420, model: 'PPLX 27B', version: '1.13.0' });
  });
  await new Promise((resolve) => standIn.listen(47321, '127.0.0.1', resolve));
  const box = page.locator('#review-drawer details.proof', { has: page.locator('summary h3', { hasText: /^Proofreading/ }) });
  const openReview = async () => {
    if (await page.locator('#review-drawer').isHidden()) {
      await page.click('#btn-open-review');
      await page.waitForSelector('#review-drawer:not([hidden])', { timeout: 5000 });
    }
  };
  const closeReview = async () => {
    if (await page.locator('#review-drawer').isVisible()) {
      await page.click('#review-drawer .rv-back-btn');
      await page.waitForSelector('#review-drawer', { state: 'hidden', timeout: 5000 });
    }
  };
  const row = (text) => box.locator('.proof-item', { hasText: text }).first();
  const block = (name) => page.locator('#report-blocks .block', { has: page.locator('h3', { hasText: name }) }).first();
  const shown = (name) => block(name).locator('pre').innerText();
  const tags = async (name) => ({ proof: await block(name).locator('.tag-proof').count(), edited: await block(name).locator('.tag-edited').count() });
  const toastText = async () => (await page.locator('#toast').textContent()) || '';
  const agree = (d) => d.accept();
  page.on('dialog', agree);
  try {
    await newCase(page);
    await page.click('#btn-palette');
    await page.waitForSelector('#dlg-palette[open]');
    await page.locator('#palette-list [data-template="skin_excision"]').first().click();
    await page.waitForTimeout(300);
    await caseMenu(page, 'Example');
    await page.fill('#meta-accession', 'S26-01185');
    await caseMenu(page, 'Settings');
    await page.waitForSelector('#dlg-settings[open]');
    await page.setChecked('#cfg-proofOn', true);
    await page.fill('#cfg-proofCode', CODE);
    await page.click('#settings-form button[value="save"]');
    await page.waitForTimeout(300);
    await openReview();
    await page.selectOption('#meta-status', 'ready');
    await row('QA micro rewrite').waitFor({ timeout: 8000 });
    assert(asks.length === 1, `${asks.length} proofread requests`);
    let text = await box.innerText();
    for (const want of ['1 flagged', '2 rewrites', 'Flagged change', 'QA size flag', 'changes 0.8 to 0.9', 'Accept change', 'QA macro rewrite', 'Accept all (4)', '6 changes; 1 that changes a fact, left unticked.', 'Accept ticked (5 of 6)']) assert(text.includes(want), `box lacks "${want}": ${text}`);
    // The flagged change goes into the form: the field reads the new size and the block still follows the form.
    await row('QA size flag').locator('button', { hasText: 'Accept change' }).click();
    await page.waitForTimeout(300);
    assert(await page.inputValue('#f-A-lesionSize') === '0.9', `lesion size read "${await page.inputValue('#f-A-lesionSize')}"`);
    let macro = await shown('Macroscopic');
    assert(macro.includes('bearing a nodule measuring 0.9 cm'), `macro after the flagged change: ${macro}`);
    let t = await tags('Macroscopic');
    assert(!t.proof && !t.edited, `the macroscopic block is tagged after a change put into the form: ${JSON.stringify(t)}`);
    text = await box.innerText();
    assert(text.includes('Into the form (Macroscopic description): Lesion size (cm): "0.8" \u2192 "0.9".'), `note: ${text}`);
    assert(/Accepted into the form/.test(await toastText()), `toast: ${await toastText()}`);
    // The open macroscopic rewrite follows that change; accepting it keeps it over the form's wording.
    const macroRow = row('QA macro rewrite');
    assert((await macroRow.innerText()).includes('nodule measuring 0.9 cm'), `the macroscopic rewrite did not follow the form: ${await macroRow.innerText()}`);
    // Ticking one half of the moved sentence only would lose it or print it twice: refused with a message.
    const suture = macroRow.locator('.chg', { has: page.locator('del', { hasText: 'A suture marks' }) });
    await suture.click();
    const warn = macroRow.locator('.proof-warn');
    assert(/Tick both changes that move .*12/.test(await warn.innerText()) && await macroRow.locator('button', { hasText: 'Accept ticked (3 of 4)' }).isDisabled(), `half the move: ${await warn.innerText()}`);
    await suture.click();
    assert(await warn.isHidden(), 'the message stayed with both halves ticked');
    await macroRow.locator('button', { hasText: 'Accept all (4)' }).click();
    await page.waitForTimeout(300);
    macro = await shown('Macroscopic');
    assert(macro.startsWith(`Received in formalin is a 2.5 x 1.2 x 0.6 cm ellipse of skin bearing a nodule measuring 0.9 cm. ${SUTURE_NEW}`), `macro after the rewrite: ${macro}`);
    t = await tags('Macroscopic');
    assert(t.proof === 1 && !t.edited, `macroscopic tags after the rewrite: ${JSON.stringify(t)}`);
    text = await box.innerText();
    assert(text.includes("Macroscopic description: 2 changes no field gives, kept over the form's wording (Revert in the block takes them out).") && !text.includes('Orientation'), `note: ${text}`);
    const orientation = page.locator('.chips[data-field="orientation"] .chip[aria-pressed="true"], [data-field="orientation"] select');
    assert(/Suture at 12 o'clock/.test(await orientation.first().evaluate((e) => (e.tagName === 'SELECT' ? e.options[e.selectedIndex]?.text : e.textContent) || '')), 'the moved sentence changed the orientation in the form');
    // The microscopic rewrite: the change of a fact is marked and starts unticked; the rest is accepted.
    const microRow = row('QA micro rewrite');
    const fact = microRow.locator('.chg.flagged');
    assert(await fact.count() === 1 && await fact.getAttribute('aria-pressed') === 'false', 'the change of a fact is not marked, or starts ticked');
    await fact.click();
    assert(await microRow.locator('button', { hasText: 'Accept all (6)' }).count() === 1, 'ticking the change of a fact did not count it');
    await fact.click();
    await microRow.locator('button', { hasText: 'Accept ticked (5 of 6)' }).click();
    await page.waitForTimeout(300);
    let micro = await shown('Microscopic');
    assert(micro.startsWith(MICRO_NEW) && micro.includes('- Superior: 1.5 mm'), `micro after the rewrite: ${micro.slice(0, 400)}`);
    t = await tags('Microscopic');
    assert(t.proof === 1 && !t.edited, `microscopic tags after the rewrite: ${JSON.stringify(t)}`);
    // Later form changes: close Review Drawer to return to Part form, then verify patches follow form changes & Checks.
    await closeReview();
    await page.fill('#f-A-ellipseSize', '2.6 x 1.2 x 0.6');
    await page.waitForTimeout(300);
    macro = await shown('Macroscopic');
    assert(macro.startsWith(`Received in formalin is a 2.6 x 1.2 x 0.6 cm ellipse of skin bearing a nodule measuring 0.9 cm. ${SUTURE_NEW}`), `macro after a form change: ${macro}`);
    await pickField('diagnosis', 'Superficial BCC');
    await page.waitForTimeout(300);
    let checks = await checksText();
    assert(/Microscopic examination: 4 proofreading changes no longer fit the text the form now gives and are left out/.test(checks), `checks with another diagnosis: ${checks}`);
    await pickField('diagnosis', 'Nodular basal cell carcinoma');
    await page.waitForTimeout(300);
    micro = await shown('Microscopic');
    checks = await checksText();
    assert(micro.startsWith(MICRO_NEW) && !/no longer fit/.test(checks), `back on the first diagnosis: ${micro.slice(0, 200)} | ${checks}`);
    // Kept with the case over a reload, and sent to the LIS as shown.
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    micro = await shown('Microscopic');
    t = await tags('Microscopic');
    assert(micro.startsWith(MICRO_NEW) && t.proof === 1, `after a reload: ${micro.slice(0, 200)} ${JSON.stringify(t)}`);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.click('#btn-copy-lis');
    await page.waitForTimeout(300);
    const microDxClip = String(await page.evaluate(() => navigator.clipboard.readText()));
    assert(microDxClip.includes(MICRO_NEW) && !microDxClip.includes('<<<MACRO>>>'), 'Copy Micro + Dx lacks accepted microscopic rewrite or leaked MACRO');
    await caseMenu(page, 'Copy full LIS payload');
    await page.waitForTimeout(300);
    const clip = String(await page.evaluate(() => navigator.clipboard.readText()));
    assert(clip.includes('is a 2.6 x 1.2 x 0.6 cm ellipse of skin') && clip.includes(MICRO_NEW), 'the full LIS payload lacks the accepted rewrites');
    // Revert in the microscopic block takes its changes out; the form and the macroscopic changes stay.
    await block('Microscopic').locator('button', { hasText: 'Revert' }).click();
    await page.waitForTimeout(300);
    micro = await shown('Microscopic');
    t = await tags('Microscopic');
    assert(micro.startsWith(MICRO_OLD) && !t.proof, `after Revert: ${micro.slice(0, 200)} ${JSON.stringify(t)}`);
    assert((await shown('Macroscopic')).includes('is a 2.6 x 1.2 x 0.6 cm ellipse of skin') && await page.inputValue('#f-A-lesionSize') === '0.9', 'Revert in the microscopy touched the macroscopic changes or the form');
    await shot('proofreading-into-form');
    await caseMenu(page, 'Settings');
    await page.waitForSelector('#dlg-settings[open]');
    await page.setChecked('#cfg-proofOn', false);
    await page.click('#settings-form button[value="save"]');
    await page.waitForTimeout(300);
    await page.selectOption('#meta-status', 'draft');
    return `${asks.length} proofread; flagged size into the field with no tag; open rewrite followed it; half a moved sentence refused, the move kept over the form with the orientation untouched; two rewrites kept over the form's wording with the change of a fact left unticked; a size change followed, a diagnosis change listed 4 that no longer fit and changing back restored them; kept over a reload and in the LIS payload; Revert took the microscopic changes out only`;
  } finally {
    page.off('dialog', agree);
    await new Promise((resolve) => standIn.close(resolve));
  }
});

// Benign resections batch 4: Kidney — non-neoplastic nephrectomy (`kidney_benign`).
await check('kidney benign: simple nephrectomy and cyst deroofing route, render house lines, hide nephrectomy fields on deroofing, and upgrade incidental RCC to Kidney Ca', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  let routed = await pasteAndBuild('Left kidney, simple nephrectomy');
  assert(routed === 'kidney_benign', `simple nephrectomy routed to ${routed}`);
  await page.fill('#f-A-dimensions', '8.5 x 4.5 x 3.2');
  await page.waitForTimeout(300);
  let report = await reportText();
  assert(report.includes('KIDNEY, left, simple nephrectomy - END-STAGE KIDNEY with CHRONIC PYELONEPHRITIS'), `nephrectomy diagnosis wrong: ${report.slice(-400)}`);
  assert(await shows('renalArtery') && await shows('urothelium'), 'renal artery and urothelium should show on simple nephrectomy');

  // Incidental RCC offers Upgrade this part into kidney_carcinoma.
  await pickField('malignancy', 'Incidental renal cell carcinoma — upgrade to Kidney Ca template');
  await page.waitForTimeout(300);
  const up = page.locator('button', { hasText: 'Upgrade this part' }).first();
  assert(await up.count(), 'Upgrade this part should show for incidental RCC');
  await up.click();
  await page.waitForTimeout(700);
  const upgraded = await page.locator('select[aria-label="Template for part A"]').first().inputValue();
  assert(upgraded === 'kidney_carcinoma', `incidental RCC upgraded to ${upgraded}`);

  // Cyst deroofing routes cleanly and hides nephrectomy-only fields.
  await clearMeta(page);
  await page.waitForTimeout(300);
  routed = await pasteAndBuild('Renal cyst, deroofing');
  assert(routed === 'kidney_benign', `cyst deroofing routed to ${routed}`);
  assert(!(await shows('weight')) && !(await shows('renalArtery')) && !(await shows('urothelium')), 'nephrectomy fields should hide on cyst deroofing');
  report = await reportText();
  assert(report.includes('KIDNEY, cyst deroofing - SIMPLE RENAL CYST'), `cyst deroofing diagnosis wrong: ${report.slice(-300)}`);
  return 'simple nephrectomy and cyst deroofing route to kidney_benign; cyst deroofing hides weight/vessels/urothelium; incidental RCC upgrades in place to kidney_carcinoma';
});

// Prostate biopsy: individual-core carcinoma calculator, per-core % & P3/4/5 mode, live auto-%, and biopsy procedure wording.
await check('prostate biopsy: individual-core calculator, per-core % and P3/4/5 table, live auto-%, and biopsy procedure', async () => {
  const agree = (d) => d.accept();
  page.on('dialog', agree);
  try {
    await newCase(page);
    await page.locator('select.part-template').first().selectOption('prostate_biopsy');
    await page.waitForTimeout(450);
    // Benign diagnosis reads "biopsy" (not "needle core biopsy"), and coreEntries offers a "1 core" preset.
    let report = await reportText();
    assert(report.includes('PROSTATE, right base, biopsy - NO EVIDENCE OF MALIGNANCY'), `unexpected benign diagnosis: ${report.slice(-260)}`);
    assert(!report.includes('needle core biopsy'), 'still printed needle core biopsy');
    assert(await page.locator('.field[data-field="coreEntries"] button', { hasText: '1 core' }).count() === 1, 'missing 1 core preset button');
    assert((await page.locator('.field[data-field="singleCoreCalc"]:visible').count()) === 0, 'singleCoreCalc should stay hidden on Benign');

    // Switch Diagnosis to Acinar adenocarcinoma -> inline individual-core calculator reveals.
    await page.selectOption('#f-A-category', 'Adenocarcinoma');
    await page.waitForTimeout(250);
    assert((await page.locator('.field[data-field="singleCoreCalc"]:visible').count()) === 1, 'singleCoreCalc did not appear on Adenocarcinoma');

    // Enter Core mm = 15, GP3 = "1.5 + 2", GP4 = "1" -> 4.5 mm (30%), GS 3+4=7 (GG2), 20% GP4, discontinuous foci summed.
    await page.fill('#f-A-singleCoreCalc-core', '15');
    await page.fill('#f-A-singleCoreCalc-gp3', '1.5 + 2');
    await page.fill('#f-A-singleCoreCalc-gp4', '1');
    await page.waitForTimeout(300);
    const sSummary = await page.locator('.pscalc-summary').innerText();
    assert(sSummary.includes('3+4=7 (Grade Group 2)') && sSummary.includes('30%') && sSummary.includes('20%'), `unexpected single-core summary: ${sSummary}`);
    assert((await page.locator('#f-A-pctTissue').inputValue()) === '30', 'singleCoreCalc did not fill pctTissue=30');
    assert((await page.locator('#f-A-pct45').inputValue()) === '20', 'singleCoreCalc did not fill pct45=20');
    report = await reportText();
    assert(report.includes('PROSTATE, right base, biopsy - ACINAR ADENOCARCINOMA, Gleason score 3+4=7 (Grade Group 2), pattern 4/5 20%, involving 1 of 1 core, total tumour length 4.5 mm, maximum linear extent 4.5 mm, 30% of tissue; discontinuous foci summed'), `unexpected carcinoma report: ${report.slice(-300)}`);

    // Push to Core-by-core table -> Core 1 shows 30% badge with P3/4/5 active; add Core 2 with summed foci "1 + 1.5" of 10 mm -> 25%.
    await page.click('#f-A-singleCoreCalc-push');
    await page.waitForTimeout(300);
    assert((await page.locator('#f-A-coreEntries-pct-0').innerText()).trim() === '30%', 'Core 1 per-core % badge did not show 30%');
    await page.locator('.field[data-field="coreEntries"] button', { hasText: '+ Core' }).click();
    await page.waitForTimeout(250);
    await page.fill('#f-A-coreEntries-len-1', '10');
    await page.fill('#f-A-coreEntries-tum-1', '1 + 1.5');
    await page.waitForTimeout(300);
    assert((await page.locator('#f-A-coreEntries-pct-1').innerText()).trim() === '25%', 'Core 2 per-core % badge did not show 25%');
    assert(await page.locator('#f-A-coreEntries-dc-1').isChecked(), 'summed foci expression did not auto-tick Disc.');
    // Aggregate across Core 1 (4.5 mm of 15) + Core 2 (2.5 mm of 10) = 7 / 25 mm = 28%
    assert((await page.locator('#f-A-pctTissue').inputValue()) === '28', 'aggregate container pctTissue did not update to 28');

    // Direct field auto-% without calculator: 5 mm of 20 mm -> 25%
    await newCase(page);
    await page.locator('select.part-template').first().selectOption('prostate_biopsy');
    await page.waitForTimeout(450);
    await page.selectOption('#f-A-category', 'Adenocarcinoma');
    await page.waitForTimeout(200);
    await page.fill('#f-A-totalCoreMm', '20');
    await page.fill('#f-A-totalTumourMm', '5');
    await page.waitForTimeout(250);
    assert((await page.locator('#f-A-pctTissue').inputValue()) === '25', 'direct totalCoreMm/totalTumourMm edit did not auto-calc pctTissue=25');
    return 'single-core GP3/4/5 calc, + Add to core table, per-core % badges, summed foci, live auto-%, and biopsy procedure verified';
  } finally {
    page.off('dialog', agree);
  }
});

// Wave 0 reference gallery rebuild: dishCounter fields (breast_biomarkers.dishCounts) render their photo toggle
// with count, open the HER2 DISH reference panel, and open the lightbox with Prev/Next, counter, and Zoom toggle.
await check('breast biomarkers HER2 DISH reference gallery renders and lightbox supports Prev/Next, counter and Zoom', async () => {
  const agree = (d) => d.accept();
  page.on('dialog', agree);
  try {
    await page.setViewportSize({ width: 1440, height: 950 });
    await newCase(page);
    await page.locator('select.part-template').first().selectOption('breast_biomarkers');
    await page.waitForTimeout(450);

    const toggle = page.locator('.field[data-field="dishCounts"] .ref-toggle').first();
    assert(await toggle.isVisible(), 'dishCounts reference toggle is not visible on breast_biomarkers');
    const closedLabel = (await toggle.innerText()).trim();
    assert(closedLabel.endsWith('Compare photos (3)'), `dishCounts toggle reads "${closedLabel}"`);

    await toggle.click();
    await page.waitForSelector('#ref-drawer[data-active-field="dishCounts"] .ref-panel img', { timeout: 5000 });
    const openLabel = (await toggle.innerText()).trim();
    assert(openLabel.endsWith('Hide photos (3)'), `dishCounts open toggle reads "${openLabel}"`);

    const pics = page.locator('#ref-drawer[data-active-field="dishCounts"] .ref-panel img');
    assert((await pics.count()) === 3, `dishCounts panel holds ${await pics.count()} photos, expected 3`);
    for (let i = 0; i < 3; i++) await pics.nth(i).scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.querySelectorAll('#ref-drawer[data-active-field="dishCounts"] .ref-panel img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 8000 });

    await pics.first().click();
    await page.waitForSelector('#ref-lightbox[open]', { timeout: 3000 });
    const counter = page.locator('#ref-lightbox .ref-lightbox-counter');
    assert((await counter.innerText()).trim() === '1 / 3', `initial counter reads "${await counter.innerText()}"`);

    await page.click('#ref-lightbox .ref-lightbox-next');
    assert((await counter.innerText()).trim() === '2 / 3', `counter after Next reads "${await counter.innerText()}"`);

    await page.keyboard.press('ArrowLeft');
    assert((await counter.innerText()).trim() === '1 / 3', `counter after ArrowLeft reads "${await counter.innerText()}"`);

    const zoomBtn = page.locator('#ref-lightbox .ref-lightbox-zoom');
    assert((await zoomBtn.innerText()).trim() === 'Zoom in', `initial zoom label reads "${await zoomBtn.innerText()}"`);
    await zoomBtn.click();
    assert((await zoomBtn.innerText()).trim() === 'Zoom out' && (await zoomBtn.getAttribute('aria-pressed')) === 'true', 'zoom toggle did not enter 2x zoomed state');
    assert((await page.locator('#ref-lightbox .ref-lightbox-stage.is-zoomed').count()) === 1, 'lightbox stage missing .is-zoomed');
    await page.click('#ref-lightbox .ref-lightbox-img');
    assert((await zoomBtn.innerText()).trim() === 'Zoom in' && (await zoomBtn.getAttribute('aria-pressed')) === 'false', 'clicking zoomed image did not reset to 1x');

    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    assert((await page.locator('#ref-lightbox[open]').count()) === 0, 'lightbox did not close on Escape');
    await toggle.click();
    return 'dishCounts shows Compare photos (3) -> Hide photos (3), loads 3 HER2 images, lightbox Next (1/3 -> 2/3), ArrowLeft (2/3 -> 1/3), and Zoom in/out verified';
  } finally {
    page.off('dialog', agree);
  }
});

await check('Han Bridge v2: part sync, Apply from Han Slide scores, Slide bookmark jump, advisory completeness & Send Pearl airlock', async () => {
  const CODE = 'ABCD-EFGH-JKLM-NPQR';
  const calls = [];
  const standIn = createServer(async (req, res) => {
    const origin = req.headers.origin || '*';
    const cors = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Private-Network': 'true',
      'Cache-Control': 'no-store',
      Vary: 'Origin'
    };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return; }
    if (req.headers.authorization !== `Bearer ${CODE}`) { res.writeHead(401, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'bad code' })); return; }
    let body = {};
    if (req.method === 'POST') {
      let raw = '';
      for await (const c of req) raw += c;
      try { body = JSON.parse(raw || '{}'); } catch { body = {}; }
    }
    const u = new URL(req.url || '/', 'http://127.0.0.1:47321');
    calls.push({ method: req.method, path: u.pathname, query: u.search, body });
    const ok = (data) => res.writeHead(200, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (u.pathname === '/v1/status') {
      return ok({
        app: 'Han Slide', version: '1.19.0', api: 2, paired: true, model: 'PPLX 27B', ready: true, why: '',
        capabilities: ['proofread', 'clinical_scores', 'clinical_part_sync', 'clinical_completeness', 'teaching_export']
      });
    }
    if (u.pathname === '/v2/clinical/focus') return ok({ ok: true });
    if (u.pathname === '/v2/clinical/jump') return ok({ ok: true });
    if (u.pathname === '/v2/teaching/export') return ok({ ok: true, saved: true });
    if (u.pathname === '/v2/clinical/scores') {
      return ok({
        accession: '26ZZ012345',
        disclaimer: 'Personal review and teaching aid — not validated for primary diagnosis.',
        scores: [{
          id: 'score-mit-1', kind: 'mitoses', part: 'A', block: '2', stain: 'H&E', updatedAt: '2026-12-05T08:14:00Z',
          fields: { preset: 'breast_nottingham_10hpf', count: 11, nottinghamScore: 2 },
          bookmark: { slideID: 'slide-uuid-1', x: 41200, y: 29850, zoom: 40, angle: 0 }
        }]
      });
    }
    if (u.pathname === '/v2/clinical/completeness') {
      return ok({
        accession: '26ZZ012345', slidesTotal: 14, slidesReviewed: 12,
        unreviewedParts: ['B'], missingFromBlockKeyCount: 0, missingRequestedStains: ['PAS-D'], unresolvedFlagAnnotations: 1
      });
    }
    if (u.pathname === '/v1/proofread') return ok({ text: '{"edits":[],"flags":[],"rewrites":[]}', seconds: 0.1, model: 'PPLX 27B', version: '1.19.0' });
    res.writeHead(404, cors).end();
  });
  await new Promise((resolve) => standIn.listen(47321, '127.0.0.1', resolve));
  const agree = (d) => d.accept();
  page.on('dialog', agree);
  try {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await newCase(page);
    await page.locator('select.part-template').first().selectOption('breast_carcinoma');
    await page.waitForTimeout(450);

    // Enable Han Slide Bridge v2 in Settings.
    await page.click('#btn-case-menu');
    await page.click('#btn-settings');
    await page.waitForSelector('#dlg-settings[open]', { timeout: 3000 });
    await page.check('#cfg-proofOn');
    await page.selectOption('#cfg-proofBackend', 'hanslide');
    await page.fill('#cfg-proofCode', CODE);
    await page.check('#cfg-bridgeSync');
    await page.click('#btn-proof-test');
    await page.waitForFunction(() => /Bridge v2/i.test(document.querySelector('#cfg-proofStatus')?.textContent || ''), null, { timeout: 5000 });
    await page.click('#dlg-settings button[value="save"]');
    await page.waitForTimeout(250);

    // Enter accession and trigger Bridge v2 sync -> Apply from Han Slide bar appears.
    await page.fill('#meta-accession', '26ZZ012345');
    await page.locator('#meta-accession').blur();
    await page.waitForSelector('#bridge-scores-bar:not([hidden])', { timeout: 6000 });
    const barText = await page.locator('#bridge-scores-bar').innerText();
    assert(barText.includes('Apply from Han Slide (1)') && barText.includes('Score 2'), `unexpected score bar: ${barText}`);

    // Apply selected score -> updates mitotic & mitoticCount + renders inline Slide jump button.
    await page.click('#btn-bridge-apply');
    await page.waitForTimeout(250);
    assert((await page.locator('#f-A-mitoticCount').inputValue()) === '11', 'mitoticCount was not applied');
    const jumpBtn = page.locator('.field[data-field="mitotic"] .bridge-jump-btn').first();
    assert(await jumpBtn.isVisible(), 'Slide jump button missing on mitotic field');
    await jumpBtn.click();
    await page.waitForTimeout(250);
    assert(calls.some((c) => c.path === '/v2/clinical/focus' && c.body.part === 'A'), 'clinical/focus not called');
    assert(calls.some((c) => c.path === '/v2/clinical/jump' && c.body.slideID === 'slide-uuid-1'), 'clinical/jump not called');

    // Mark Ready -> advisory Han Slide completeness box appears inside Review Drawer Checks tab.
    await page.selectOption('#meta-status', 'ready');
    await page.click('#report-review-bar .rrb-score-btn');
    await page.waitForSelector('#review-drawer .checks.bridge-completeness', { timeout: 6000 });
    const compText = await page.locator('#review-drawer .checks.bridge-completeness').innerText();
    assert(compText.includes('PAS-D') && compText.includes('0 pts'), `completeness box text wrong: ${compText}`);
    await page.click('#review-drawer .rv-back-btn');
    await page.waitForSelector('#review-drawer', { state: 'hidden', timeout: 3000 });

    // Open Send Pearl airlock -> blocks HKID, then sends clean local bundle.
    await page.click('#btn-case-menu');
    await page.click('#btn-send-pearl');
    await page.waitForSelector('#dlg-pearl[open]', { timeout: 3000 });
    await page.fill('#pearl-diagnosis', 'Invasive breast carcinoma, NST');
    await page.fill('#pearl-exam', 'Patient A123456(7) example');
    await page.waitForTimeout(100);
    assert(await page.locator('#btn-pearl-send').isDisabled(), 'Send pearl stayed enabled with HKID');
    await page.fill('#pearl-exam', 'Grade by 22 mm / 0.55 mm eyepiece threshold.');
    await page.waitForTimeout(100);
    assert(!(await page.locator('#btn-pearl-send').isDisabled()), 'Send pearl stayed disabled after clearing PHI');
    await page.click('#btn-pearl-send');
    await page.waitForTimeout(300);
    const exp = calls.find((c) => c.path === '/v2/teaching/export');
    assert(exp && exp.body.schema === 'han-teaching-export/v1' && exp.body.transferChecks?.destination === 'local_pathexam_only', 'teaching/export payload invalid');

    // Turn off Han Slide in Settings so later checks stay clean.
    await page.click('#btn-case-menu');
    await page.click('#btn-settings');
    await page.waitForSelector('#dlg-settings[open]', { timeout: 3000 });
    await page.uncheck('#cfg-proofOn');
    await page.click('#dlg-settings button[value="save"]');
    await page.waitForTimeout(200);
    return 'Bridge v2 focus sync, Apply from Han Slide (mitoses -> Score 2 / 11), Slide bookmark jump, advisory completeness (0 pts), and Send Pearl PHI airlock verified';
  } finally {
    page.off('dialog', agree);
    standIn.close();
  }
});

await check('Exam Practice Mode isolates clinical draft, disables Drive Save, and shows debrief review', async () => {
  const agree = (d) => d.accept();
  page.on('dialog', agree);
  try {
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await newCase(page);
    await page.fill('#meta-accession', '26ZZ099999');
    await page.waitForTimeout(150);

    // Start Exam Practice from overflow menu.
    await page.click('#btn-case-menu');
    await page.click('#btn-exam-practice');
    await page.waitForSelector('#practice-bar:not([hidden])', { timeout: 3000 });
    assert((await page.locator('#meta-accession').inputValue()) === '', 'practice mode did not open a clean sandbox case');
    assert(await page.locator('#btn-save').isDisabled(), 'Save button not disabled in Exam Practice Mode');
    assert(await page.locator('#btn-save-new').isDisabled(), 'Save & new not disabled in Exam Practice Mode');
    assert(await page.locator('#btn-sign-new').isDisabled(), 'Sign & new not disabled in Exam Practice Mode');

    // Finish & review opens debrief modal; Return restores clinical draft untouched.
    await page.click('#btn-practice-finish');
    await page.waitForSelector('#dlg-practice-debrief[open]', { timeout: 3000 });
    const debriefText = await page.locator('#practice-debrief-body').innerText();
    assert(debriefText.includes('Template:') && debriefText.includes('Elapsed:'), `debrief body wrong: ${debriefText}`);
    await page.click('#btn-practice-return');
    await page.waitForTimeout(250);
    assert(await page.locator('#practice-bar').isHidden(), 'practice bar did not hide on exit');
    assert((await page.locator('#meta-accession').inputValue()) === '26ZZ099999', 'clinical accession was not restored on exit');
    assert(!(await page.locator('#btn-save').isDisabled()), 'Save button stayed disabled after exiting Practice Mode');
    return 'sandboxed practice form, disabled Drive Save buttons, debrief modal, and clinical draft restoration verified';
  } finally {
    page.off('dialog', agree);
  }
});

await check('Cytology completion suite: respiratory, joint fluid and CSF intake routing, fields, auto snippets and reference galleries', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  const verifyGallery = async (fieldId, minPhotos) => {
    await page.locator(`.field[data-field="${fieldId}"] .ref-toggle`).first().click();
    await page.waitForSelector(`#ref-drawer[data-active-field="${fieldId}"] .ref-panel img`, { timeout: 5000 });
    const pics = page.locator(`#ref-drawer[data-active-field="${fieldId}"] .ref-panel img`);
    const n = await pics.count();
    assert(n >= minPhotos, `${fieldId} gallery holds ${n} photos, expected >= ${minPhotos}`);
    for (let i = 0; i < n; i++) await pics.nth(i).scrollIntoViewIfNeeded();
    await page.waitForFunction(
      (fid) => [...document.querySelectorAll(`#ref-drawer[data-active-field="${fid}"] .ref-panel img`)].every((im) => im.complete && im.naturalWidth > 0),
      fieldId,
      { timeout: 8000 }
    );
    await page.locator(`.field[data-field="${fieldId}"] .ref-toggle`).first().click();
  };

  // 1. Respiratory cytology: bronchial washing SCC + cell-block IHC in same paragraph + auto NSCC molecular snippet + gallery
  let routed = await pasteAndBuild('Bronchial washing, RUL');
  assert(routed === 'respiratory_cytology', `bronchial washing routed to ${routed}`);
  await pickField('category', 'Malignant');
  await pickField('malignantType', 'Squamous cell carcinoma');
  await pickField('ihcP40', 'Positive');
  await pickField('ihcTtf1', 'Negative');
  let rep = await reportText();
  assert(rep.includes('BRONCHIAL WASHING, RUL - SQUAMOUS CELL CARCINOMA (PSC: Malignant)'), `respiratory dx wrong: ${rep.slice(-350)}`);
  assert(rep.includes('Immunostaining on the cell block shows the tumour cells to be positive for p40 and negative for TTF-1. Features are those of squamous cell carcinoma.'), 'cell-block IHC missing from microscopy paragraph');
  assert(rep.includes('PD-L1 and molecular profiling'), 'NSCC molecular snippet missing');
  await verifyGallery('category', 6);

  // 2. Joint fluid cytology: knee aspirate with CPPD crystals + polarised-light gallery
  routed = await pasteAndBuild('Joint fluid, right knee');
  assert(routed === 'joint_fluid_cytology', `joint fluid routed to ${routed}`);
  await pickField('crystals', 'Calcium pyrophosphate dihydrate (positively birefringent rhomboids)');
  rep = await reportText();
  assert(rep.includes('JOINT FLUID, right knee - CALCIUM PYROPHOSPHATE DIHYDRATE CRYSTALS IDENTIFIED'), `joint dx wrong: ${rep.slice(-300)}`);
  assert(rep.includes('weakly positively birefringent crystals consistent with calcium pyrophosphate dihydrate (CPPD)'), 'CPPD polarised sentence missing');
  await verifyGallery('crystals', 5);

  // 3. CSF cytology: low-volume LP triggers caveat snippet + Checks info + gallery
  routed = await pasteAndBuild('CSF, LP');
  assert(routed === 'csf_cytology', `CSF LP routed to ${routed}`);
  await page.fill('#f-A-volume', '1');
  await page.locator('#f-A-volume').dispatchEvent('input');
  await page.waitForTimeout(150);
  const printedCsf = (await page.locator('#report-blocks .block .block-body').allInnerTexts()).join('\n');
  assert(printedCsf.includes('CEREBROSPINAL FLUID, lumbar puncture - NEGATIVE FOR MALIGNANCY'), `CSF dx wrong: ${printedCsf.slice(-300)}`);
  assert(printedCsf.includes('limited by the small sample volume received'), 'CSF low-volume caveat snippet missing');
  assert(!printedCsf.includes('2 ml'), 'CSF low-volume threshold leaked into report text');
  const chk = await checksText();
  assert(/below the 2 ml adequacy threshold/.test(chk), `CSF Checks threshold missing: ${chk.slice(0, 200)}`);
  await verifyGallery('interpretation', 6);
  return 'respiratory SCC + IHC + gallery, joint fluid CPPD + gallery, CSF low-volume caveat + Checks + gallery verified';
});

await check('Festive Mode: 12 themes, Christmas & CNY layers, single-row top bar, Settings sync, zero report impact', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.waitForTimeout(150);

  // 1. Default state is Off; desktop top bar remains single-row at 1440px and 1360px
  const initState = await page.evaluate(() => ({
    festive: document.documentElement.dataset.festive || '',
    mode: document.documentElement.dataset.festiveMode || '',
    canvas: !!document.getElementById('festive-canvas'),
    wm: !!document.getElementById('festive-watermark'),
    topbarH: Math.round(document.querySelector('header.topbar').getBoundingClientRect().height)
  }));
  assert(!initState.festive && !initState.mode && !initState.canvas && !initState.wm, `unexpected default festive state: ${JSON.stringify(initState)}`);

  for (const width of [1440, 1360]) {
    await page.setViewportSize({ width, height: 950 });
    await page.waitForTimeout(150);
    const bar = await page.evaluate(() => {
      const row = document.querySelector('.topbar-row');
      const ids = ['#btn-new', '#btn-open', '#btn-save', '#btn-save-new', '#btn-sign-new', '#btn-festive', '#btn-google', '#btn-case-menu'];
      const tops = new Set(ids.map((s) => Math.round(document.querySelector(s).getBoundingClientRect().top)));
      return {
        rowH: Math.round(row.getBoundingClientRect().height),
        actionRows: tops.size,
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1
      };
    });
    assert(bar.rowH <= 46 && bar.actionRows === 1 && !bar.overflow, `top bar wrapped at ${width}px: ${JSON.stringify(bar)}`);
  }
  await page.setViewportSize({ width: 1440, height: 950 });

  // Capture baseline report text before turning Festive Mode on
  const baselineReport = (await page.locator('#report-blocks .block .block-body').allInnerTexts()).join('\n');

  // 2. Open Festive popover and activate Christmas (Full)
  await page.click('#btn-festive');
  await page.waitForSelector('#festive-popover:not([hidden])', { timeout: 5000 });
  const cardCount = await page.locator('#festive-popover .festive-card').count();
  assert(cardCount === 12, `expected 12 festive theme cards, got ${cardCount}`);

  await page.click('#festive-popover .festive-card[data-theme-id="christmas"]');
  await page.waitForTimeout(200);
  const xmas = await page.evaluate(() => ({
    festive: document.documentElement.dataset.festive,
    mode: document.documentElement.dataset.festiveMode,
    bulbs: document.querySelectorAll('#festive-garland .fg-bulb').length,
    canvas: !!document.getElementById('festive-canvas'),
    horizon: !!document.getElementById('festive-horizon'),
    charm: document.getElementById('festive-charm')?.textContent || '',
    wmOutsideBlocks: !!document.getElementById('festive-watermark') && !document.getElementById('report-blocks').contains(document.getElementById('festive-watermark')),
    topbarH: Math.round(document.querySelector('header.topbar').getBoundingClientRect().height)
  }));
  assert(xmas.festive === 'christmas' && xmas.mode === 'full', `christmas not active: ${JSON.stringify(xmas)}`);
  assert(xmas.bulbs >= 12 && xmas.canvas && xmas.horizon && /Shake snowglobe/.test(xmas.charm) && xmas.wmOutsideBlocks, `christmas layers missing: ${JSON.stringify(xmas)}`);
  assert(Math.abs(xmas.topbarH - initState.topbarH) <= 2, `garland shifted topbar height from ${initState.topbarH} to ${xmas.topbarH}`);
  await shot('festive-christmas-light');

  // Report text must be 100% identical
  const xmasReport = (await page.locator('#report-blocks .block .block-body').allInnerTexts()).join('\n');
  assert(xmasReport === baselineReport, 'Festive Mode altered report text');

  // 3. Switch to Lunar New Year (cny) + launch spectacle + check fortune toast
  await page.click('#festive-popover .festive-card[data-theme-id="cny"]');
  await page.waitForTimeout(200);
  await page.click('#btn-festive-burst');
  await page.waitForTimeout(220);
  const cny = await page.evaluate(() => ({
    festive: document.documentElement.dataset.festive,
    lanterns: document.querySelectorAll('#festive-garland .fg-lantern').length,
    occasion: document.querySelector('.festive-pop-occasion')?.textContent || '',
    charm: document.getElementById('festive-charm')?.textContent || '',
    toastText: document.getElementById('toast')?.textContent || ''
  }));
  assert(cny.festive === 'cny' && cny.lanterns === 2 && /Year of the/.test(cny.occasion) && /Open Lai See/.test(cny.charm) && cny.toastText.length > 10, `CNY state unexpected: ${JSON.stringify(cny)}`);
  await shot('festive-cny-light');

  // 4. Verify Winter Toboggan (Jan) & Autumn Woods (Nov) watercolour storybook scenes in Light + Dark modes
  await page.click('#festive-popover .festive-card[data-theme-id="new_year"]');
  await page.waitForTimeout(240);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(160);
  await page.click('#festive-charm');
  await page.waitForTimeout(260);
  const winter = await page.evaluate(() => ({
    festive: document.documentElement.dataset.festive,
    storybook: !!document.querySelector('#festive-horizon .fh-storybook'),
    snowmen: document.querySelectorAll('#festive-horizon .fh-snowman').length,
    wash: !!document.querySelector('#festive-garland .fg-winter-wash'),
    charm: document.getElementById('festive-charm')?.textContent || '',
    toastText: document.getElementById('toast')?.textContent || ''
  }));
  assert(winter.festive === 'new_year' && winter.storybook && winter.snowmen >= 2 && winter.wash && /Go sledding/.test(winter.charm) && winter.toastText.length > 10, `Winter Toboggan state unexpected: ${JSON.stringify(winter)}`);
  await shot('festive-winter-toboggan-light');

  await page.click('#btn-festive');
  await page.waitForSelector('#festive-popover:not([hidden])', { timeout: 5000 });
  await page.click('#festive-popover .festive-card[data-theme-id="autumn_maple"]');
  await page.waitForTimeout(240);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(160);
  await page.click('#festive-charm');
  await page.waitForTimeout(260);
  const autumn = await page.evaluate(() => ({
    festive: document.documentElement.dataset.festive,
    storybook: !!document.querySelector('#festive-horizon .fh-storybook'),
    wash: !!document.querySelector('#festive-garland .fg-autumn-wash'),
    charm: document.getElementById('festive-charm')?.textContent || '',
    toastText: document.getElementById('toast')?.textContent || ''
  }));
  assert(autumn.festive === 'autumn_maple' && autumn.storybook && autumn.wash && /Jump in leaves/.test(autumn.charm) && autumn.toastText.length > 10, `Autumn Woods state unexpected: ${JSON.stringify(autumn)}`);
  await shot('festive-autumn-woods-light');

  // Verify report text remains 100% untouched after storybook theme switches & charm triggers
  const storybookReport = (await page.locator('#report-blocks .block .block-body').allInnerTexts()).join('\n');
  assert(storybookReport === baselineReport, 'Storybook festive themes altered report text');

  // Verify Dark mode compatibility with Autumn Woods, Winter Toboggan, CNY, Christmas & Mid-Autumn, then restore Light mode
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(350);
  await page.click('#festive-charm');
  await page.waitForTimeout(240);
  await shot('festive-autumn-woods-dark');

  await page.click('#btn-festive');
  await page.waitForSelector('#festive-popover:not([hidden])', { timeout: 5000 });
  await page.click('#festive-popover .festive-card[data-theme-id="new_year"]');
  await page.waitForTimeout(240);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(160);
  await page.click('#festive-charm');
  await page.waitForTimeout(240);
  await shot('festive-winter-toboggan-dark');

  await page.click('#btn-festive');
  await page.waitForSelector('#festive-popover:not([hidden])', { timeout: 5000 });
  await page.click('#festive-popover .festive-card[data-theme-id="cny"]');
  await page.waitForTimeout(260);
  await shot('festive-cny-dark');
  await page.click('#festive-popover .festive-card[data-theme-id="christmas"]');
  await page.waitForTimeout(260);
  await page.click('#btn-festive-burst');
  await page.waitForTimeout(180);
  await shot('festive-christmas-dark');
  await page.click('#festive-popover .festive-card[data-theme-id="mid_autumn"]');
  await page.waitForTimeout(260);
  await shot('festive-mid-autumn-dark');
  await page.click('#festive-popover .festive-card[data-theme-id="cny"]');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
  await page.waitForTimeout(120);

  // Switch to Subtle -> canvas, horizon & charm unmount, hairline stays
  await page.click('#festive-popover .festive-dial-btn[data-mode="subtle"]');
  await page.waitForTimeout(150);
  const subtleState = await page.evaluate(() => ({
    mode: document.documentElement.dataset.festiveMode,
    canvas: !!document.getElementById('festive-canvas'),
    horizon: !!document.getElementById('festive-horizon'),
    charm: !!document.getElementById('festive-charm'),
    hairline: !!document.querySelector('#festive-garland .festive-hairline')
  }));
  assert(subtleState.mode === 'subtle' && !subtleState.canvas && !subtleState.horizon && !subtleState.charm && subtleState.hairline, `Subtle mode unexpected: ${JSON.stringify(subtleState)}`);

  // Close popover & verify Settings dialog mirrors and can reset to Off cleanly
  await page.keyboard.press('Escape');
  await page.click('#btn-case-menu');
  await page.click('#btn-settings');
  await page.waitForSelector('#dlg-settings[open]', { timeout: 5000 });
  const cfgVals = await page.evaluate(() => ({
    mode: document.getElementById('cfg-festiveMode').value,
    theme: document.getElementById('cfg-festiveTheme').value
  }));
  assert(cfgVals.mode === 'subtle' && cfgVals.theme === 'cny', `Settings out of sync: ${JSON.stringify(cfgVals)}`);
  await page.selectOption('#cfg-festiveMode', 'off');
  await page.selectOption('#cfg-festiveTheme', 'auto');
  await page.click('#dlg-settings button[value="save"]');
  await page.waitForTimeout(150);

  const offState = await page.evaluate(() => ({
    festive: document.documentElement.dataset.festive || '',
    mode: document.documentElement.dataset.festiveMode || '',
    canvas: !!document.getElementById('festive-canvas'),
    horizon: !!document.getElementById('festive-horizon'),
    charm: !!document.getElementById('festive-charm'),
    wm: !!document.getElementById('festive-watermark'),
    garlandHidden: document.getElementById('festive-garland').hidden
  }));
  assert(!offState.festive && !offState.mode && !offState.canvas && !offState.horizon && !offState.charm && !offState.wm && offState.garlandHidden, `Festive Mode failed to turn off cleanly: ${JSON.stringify(offState)}`);
  return '12 themes, Winter Toboggan & Autumn Woods storybook scenes, Christmas, CNY, Mid-Autumn, Subtle/Off, single-row 1440/1360px, Settings sync, 0 report impact';
});

await check('PathExam Reference Bridge, offline QR, Living Guidelines toggle & 4-tab Clinical Observatory', async () => {
  // Seed a synthetic zero-PHI PathExam catalog & Tailscale URL in localStorage so drawers & Observatory exercise full matching
  await page.evaluate(() => {
    localStorage.setItem('signout.pathexam.settings.v1', JSON.stringify({
      baseUrl: 'https://mac.tail-example.ts.net',
      token: ''
    }));
    localStorage.setItem('signout.pathexam.state.v1', JSON.stringify({
      version: 1,
      updatedAt: '2026-12-05T12:00:00Z',
      catalog: {
        schema: 'pathexam-catalog/v1',
        generatedAt: '2026-12-05T12:00:00Z',
        totalSlides: 5,
        totalEntities: 3,
        systems: { Gastrointestinal: 3, Skin: 2 },
        entities: [
          { key: 'gastrointestinal:sessile serrated lesion', label: 'Sessile serrated lesion', system: 'Gastrointestinal', isCytology: false, isMedical: false, count: 3, caseIds: [11, 12, 13], lessonSlugs: ['gi-polyps'] },
          { key: 'skin:epidermoid cyst', label: 'Epidermoid cyst', system: 'Skin', isCytology: false, isMedical: false, count: 2, caseIds: [21, 22], lessonSlugs: [] },
          { key: 'gastrointestinal:tubular adenoma', label: 'Tubular adenoma', system: 'Gastrointestinal', isCytology: false, isMedical: false, count: 1, caseIds: [14], lessonSlugs: [] }
        ],
        wishlist: { schema: 'pathexam-wishlist/v1', updatedAt: '2026-12-05T12:00:00Z', entities: [] },
        signoutFlags: [],
        lessons: [{ slug: 'gi-polyps', title: 'Colonic Polyps', system: 'Gastrointestinal' }]
      },
      overrides: {},
      pendingScanFlags: []
    }));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#part-panel', { state: 'visible', timeout: 10000 });

  // 1. Template WITHOUT open-licence gallery (skin_cyst) gets compact "My slides" drawer toggle
  await newCase(page);
  await page.locator('select.part-template').first().selectOption('skin_cyst');
  await page.waitForTimeout(300);
  const mySlidesBtn = page.locator('#part-panel .ref-toggle.pathexam-only').first();
  assert(await mySlidesBtn.count() === 1, 'skin_cyst missing My slides toggle on primary diagnosis field');
  await mySlidesBtn.click();
  await page.waitForSelector('#ref-drawer .pathexam-strip .pathexam-strip-actions', { timeout: 5000 });
  const stripTxt = await page.locator('#ref-drawer .pathexam-strip').first().innerText();
  assert(/PathExam|slides|Scan gap/i.test(stripTxt), `PathExam strip missing expected text: ${stripTxt}`);

  // 2. Offline SVG QR modal opens cleanly from PathExam strip
  const qrBtn = page.locator('#ref-drawer .pathexam-strip button', { hasText: 'QR for iPad' }).first();
  await qrBtn.waitFor({ state: 'visible', timeout: 5000 });
  await qrBtn.click();
  await page.waitForSelector('#dlg-pathexam-qr[open] .obs-qr-svg svg', { timeout: 5000 });
  const svgPaths = await page.locator('#dlg-pathexam-qr .obs-qr-svg svg path').count();
  assert(svgPaths >= 1, 'offline QR SVG did not render path modules');
  await page.locator('#dlg-pathexam-qr button[value="close"]').click();
  await page.waitForTimeout(150);

  // 3. Endometrial carcinoma shows live Checks-only Living Guidelines card (FIGO 2009 <-> FIGO 2023) without changing printed report
  await newCase(page);
  await page.locator('select.part-template').first().selectOption('endometrial_carcinoma');
  await page.waitForSelector('#report-blocks .checks-guideline-card', { timeout: 5000 });
  const beforeReport = await page.locator('#report-blocks .block-dx pre').innerText();
  const guideToggle = page.locator('#report-blocks .checks-guideline-card button', { hasText: /Show FIGO/ }).first();
  assert(await guideToggle.count() === 1, 'missing Living Guidelines edition toggle button in Checks');
  await guideToggle.click();
  await page.waitForTimeout(150);
  const afterReport = await page.locator('#report-blocks .block-dx pre').innerText();
  assert(beforeReport === afterReport, 'Living Guidelines Checks toggle altered printed Diagnosis text');

  // 4. Open 4-tab Clinical Observatory from overflow menu
  await caseMenu(page, 'Observatory');
  await page.waitForSelector('#dlg-observatory[open] .obs-kpi-grid', { timeout: 5000 });
  const kpiText = await page.locator('#dlg-observatory .obs-kpi-grid').innerText();
  assert(/Template entities/i.test(kpiText) && /Covered/i.test(kpiText), `Observatory Tab 1 KPIs unexpected: ${kpiText}`);
  const barCount = await page.locator('#dlg-observatory .obs-bar-row').count();
  assert(barCount >= 10, `expected >=10 organ bars in Coverage Matrix, got ${barCount}`);

  // Switch across Tabs 2, 3, 4 cleanly
  for (const tabId of ['guidelines', 'qa', 'readiness', 'coverage']) {
    await page.locator(`#dlg-observatory .obs-tab[data-tab="${tabId}"]`).click();
    await page.waitForTimeout(150);
  }
  await page.locator('#dlg-observatory button[value="close"]').click();
  await page.waitForTimeout(150);

  // Clean up test localStorage keys so later checks remain pristine
  await page.evaluate(() => {
    localStorage.removeItem('signout.pathexam.settings.v1');
    localStorage.removeItem('signout.pathexam.state.v1');
  });
  return `My slides drawer, offline SVG QR, FIGO 2009/2023 Checks toggle, and 4-tab Observatory (${barCount} organ bars) verified`;
});

await check('untouched drafts stay Drafting (—) and multi-part per-part readiness tracks Draft / Hold / Ready cleanly', async () => {
  // 1. Untouched blank drafts and empty accessions stay on neutral Drafting (—) rather than 89/100
  await newCase(page);
  await page.locator('select.part-template').first().selectOption('gastric_biopsy');
  await page.waitForTimeout(120);
  let pillTxt = (await page.locator('#case-id .readiness-pill').innerText()).trim();
  assert(pillTxt === '\u2014', `blank gastric_biopsy draft showed "${pillTxt}" instead of —`);

  await page.locator('select.part-template').first().selectOption('duodenal_biopsy');
  await page.waitForTimeout(120);
  pillTxt = (await page.locator('#case-id .readiness-pill').innerText()).trim();
  assert(pillTxt === '\u2014', `blank multi-part duodenal_biopsy draft showed "${pillTxt}" instead of —`);

  await page.fill('#meta-accession', 'S2699001');
  await page.waitForTimeout(120);
  pillTxt = (await page.locator('#case-id .readiness-pill').innerText()).trim();
  assert(pillTxt === '\u2014', `empty accession S2699001 without histology inputs showed "${pillTxt}" instead of —`);

  // 2. Multi-part sign-out readiness workflow across 3 parts (A, B, C)
  await newCase(page);
  await page.locator('select.part-template').first().selectOption('gastric_biopsy');
  await page.fill('#meta-accession', 'S2699002');
  await page.click('#btn-add-part');
  await page.click('#btn-add-part');
  await page.waitForTimeout(120);

  // Switch BACK to Part A to mark it Ready
  await page.locator('#part-tabs .tab').first().click();
  await page.waitForTimeout(80);
  let letters = (await page.locator('#part-tabs .tab-label').allTextContents()).join('');
  assert(letters === 'ABC', `tab-label text polluted: "${letters}"`);
  assert((await page.locator('#part-progress-wrap .part-progress-pill').innerText()).trim() === '0/3 ready', 'expected 0/3 ready on untouched 3-part case');

  // Mark Part A Ready -> tab A gets checkmark, progress reads 1/3 ready
  await page.locator('#part-panel .part-status-btn[data-status="ready"]').click();
  await page.waitForTimeout(100);
  letters = (await page.locator('#part-tabs .tab-label').allTextContents()).join('');
  assert(letters === 'ABC', `tab-label text polluted after marking Ready: "${letters}"`);
  assert(await page.locator('#part-tabs .tab[data-part="A"][data-part-status="ready"] .tab-state.is-ready').count() === 1, 'Part A tab missing Ready checkmark');
  assert((await page.locator('#part-progress-wrap .part-progress-pill').innerText()).trim() === '1/3 ready', 'expected 1/3 ready after marking Part A');

  // Clicking progress pill jumps directly to next pending part (Part B)
  await page.locator('#part-progress-wrap .part-progress-pill').click();
  await page.waitForTimeout(100);
  assert(await page.locator('#part-tabs .tab[data-part="B"][aria-selected="true"]').count() === 1, 'progress pill did not jump to Part B');

  // Put Part B On hold for IHC with private note -> focus stays on input, Readiness caps <= 74, zero report leak
  await page.locator('#part-panel .part-status-btn[data-status="hold"]').click();
  await page.waitForSelector('#part-panel .part-hold-bar', { timeout: 3000 });
  await page.locator('#part-panel .part-hold-chip', { hasText: 'IHC' }).click();
  const noteInput = page.locator('#part-hold-note');
  await noteInput.click();
  await noteInput.type('Synaptophysin, chromogranin', { delay: 4 });
  await page.waitForTimeout(100);

  const activeId = await page.evaluate(() => document.activeElement?.id || '');
  assert(activeId === 'part-hold-note', `typing in #part-hold-note lost focus to "${activeId}"`);
  assert((await page.locator('#part-progress-wrap .part-progress-pill').innerText()).trim() === '1/3 ready \u00b7 1 on hold', 'expected "1/3 ready · 1 on hold"');

  const holdScore = Number((await page.locator('#case-id .readiness-pill').innerText()).trim());
  assert(Number.isFinite(holdScore) && holdScore <= 74, `expected Readiness <= 74 while Part B is On hold, got ${holdScore}`);

  const printedBlocks = (await page.locator('#report-blocks .block pre').allInnerTexts()).join('\n');
  assert(!printedBlocks.includes('Synaptophysin, chromogranin') && !printedBlocks.includes('On hold'), 'private hold note leaked into printed report blocks');

  // Part B IHC arrives -> mark Part B Ready; Part C still Draft -> Readiness capped <= 89
  await page.locator('#part-panel .part-status-btn[data-status="ready"]').click();
  await page.waitForTimeout(100);
  assert((await page.locator('#part-progress-wrap .part-progress-pill').innerText()).trim() === '2/3 ready', 'expected 2/3 ready');
  const draftCapScore = Number((await page.locator('#case-id .readiness-pill').innerText()).trim());
  assert(Number.isFinite(draftCapScore) && draftCapScore <= 89, `expected Readiness <= 89 while Part C is still Draft, got ${draftCapScore}`);

  // Click "All ✓" -> all 3/3 parts Ready -> Readiness reaches 100
  await page.locator('#part-progress-wrap .part-progress-all').click();
  await page.waitForTimeout(120);
  assert((await page.locator('#part-progress-wrap .part-progress-pill').innerText()).trim() === '3/3 ready \u2713', 'expected "3/3 ready ✓"');
  const finalScore = Number((await page.locator('#case-id .readiness-pill').innerText()).trim());
  assert(finalScore === 100, `expected Readiness 100 once all 3 parts are Ready, got ${finalScore}`);

  return 'Drafting (—) on blank/empty accession + 3-part Draft / On hold (IHC note zero-leak, <=74 cap) / Ready (100/100) verified';
});

await check('Private Reference Atlas loads from Drive, hydrates unillustrated template + Lightbox, and clears on Sign out', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const tab = await ctx.newPage();
  const tabErrors = [];
  tab.on('pageerror', (e) => tabErrors.push(e.message));
  tab.on('console', (m) => { if (m.type() === 'error') tabErrors.push(m.text()); });

  // Valid 1x1 PNG bytes served for mocked private Drive plate
  const PNG_BYTES = globalThis.Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );
  const mockAtlas = {
    schema: 'signout-reference-atlas/v1',
    version: 1,
    wave: 'Wave 1 QA',
    updatedAt: '2026-12-09T16:30:00Z',
    templates: {
      gallbladder: {
        fields: {
          serosa: {
            title: 'Gallbladder — private reference atlas',
            intro: 'Private ExpertPath & WHO plates (never printed).',
            columns: 2,
            groups: [
              {
                heading: 'Chronic cholecystitis',
                points: ['Rokitansky-Aschoff sinuses extending into the muscularis.'],
                images: [
                  {
                    driveId: '1QaPrivatePlateId001',
                    caption: 'Chronic cholecystitis with Rokitansky-Aschoff sinuses.',
                    credit: 'ExpertPath · Gallbladder',
                    source: 'ExpertPath'
                  }
                ]
              }
            ]
          }
        }
      }
    }
  };

  await tab.route((u) => /(^|\.)googleapis\.com$/.test(u.hostname), async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
    const url = decodeURIComponent(req.url());
    if (url.includes('/revoke')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    }
    if (url.includes('/drive/v3/about')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { emailAddress: 'qa.atlas@example.org' } }) });
    }
    if (url.includes('/drive/v3/files/FOLD_ATLAS?')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'FOLD_ATLAS', trashed: false, mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true } }) });
    }
    if (url.includes("name='reference-atlas.v1.json'")) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ files: [{ id: 'ATLAS_FILE_1', modifiedTime: '2026-12-09T16:30:00Z' }] }) });
    }
    if (url.includes('/drive/v3/files/ATLAS_FILE_1?alt=media')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mockAtlas) });
    }
    if (url.includes('/drive/v3/files/1QaPrivatePlateId001?alt=media')) {
      return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_BYTES });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ files: [] }) });
  });

  await tab.addInitScript(() => {
    localStorage.setItem('signout.config.v1', JSON.stringify({
      clientId: '123456-qa.apps.googleusercontent.com',
      folderId: 'FOLD_ATLAS',
      sheetName: 'Sign-out cases',
      scopeMode: 'full'
    }));
    sessionStorage.setItem('signout.token.v1', JSON.stringify({
      access_token: 'qa-atlas-token',
      expires_at: Date.now() + 3600_000,
      email: 'qa.atlas@example.org'
    }));
  });

  await tab.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await tab.waitForTimeout(500);

  // Switch to previously unillustrated Gallbladder template via Command Palette
  await tab.click('#btn-palette');
  await tab.waitForSelector('#dlg-palette[open]', { timeout: 3000 });
  await tab.fill('#palette-search', 'gallbladder');
  await tab.waitForTimeout(150);
  await tab.locator('#palette-list [data-template="gallbladder"]').first().click();
  await tab.waitForTimeout(450);

  const toggle = tab.locator('[data-field="serosa"] .ref-toggle');
  await toggle.waitFor({ state: 'visible', timeout: 5000 });
  assert((await toggle.innerText()).includes('Compare photos (1)'), `expected Compare photos (1), got "${await toggle.innerText()}"`);
  await toggle.click();
  await tab.waitForSelector('#ref-drawer[data-active-field="serosa"] .ref-panel .ref-atlas-img', { timeout: 5000 });

  // Wait for Drive media blob hydration
  await tab.waitForFunction(() => {
    const im = document.querySelector('#ref-drawer[data-active-field="serosa"] .ref-panel .ref-atlas-img');
    return im && im.src.startsWith('blob:') && !im.classList.contains('ref-img-loading');
  }, { timeout: 5000 });
  assert((await tab.locator('#ref-drawer[data-active-field="serosa"] .ref-source-pill').innerText()).trim() === 'ExpertPath', 'source pill missing');

  // Open Lightbox and confirm hydrated blob renders cleanly
  await tab.locator('#ref-drawer[data-active-field="serosa"] .ref-panel .ref-atlas-img').click();
  await tab.waitForSelector('#ref-lightbox[open]', { timeout: 3000 });
  await tab.waitForFunction(() => {
    const im = document.querySelector('#ref-lightbox .ref-lightbox-img');
    return im && im.src.startsWith('blob:');
  }, { timeout: 3000 });
  assert((await tab.locator('#ref-lightbox .ref-source-pill').innerText()).trim() === 'ExpertPath', 'lightbox source pill missing');
  await tab.keyboard.press('Escape');
  await tab.waitForTimeout(150);

  // Settings displays connected atlas count, and Sign out clears atlas & Cache API
  await tab.locator('#btn-case-menu').click();
  await tab.locator('#case-menu-list #btn-settings').click();
  await tab.waitForSelector('#dlg-settings[open]', { timeout: 3000 });
  const statusTxt = (await tab.locator('#cfg-refAtlasStatus').innerText()).trim();
  assert(statusTxt.includes('Connected') && statusTxt.includes('1 private plates'), `unexpected settings status: "${statusTxt}"`);
  await tab.locator('#btn-signout').click();
  await tab.waitForTimeout(250);
  const leftover = await tab.evaluate(async () => ({
    ls: localStorage.getItem('signout.refatlas.v1'),
    hasCache: await window.caches.has('signout-ref-atlas-v1')
  }));
  assert(leftover.ls === null && leftover.hasCache === false, `private atlas cache survived sign-out: ${JSON.stringify(leftover)}`);
  assert(await tab.locator('#ref-drawer').isHidden(), 'private drawer remained open after sign-out');
  assert((await tab.locator('[data-field="serosa"] .ref-toggle').count()) === 0, 'private gallery remained visible after sign-out');

  const fatalTab = tabErrors.filter((t) => !/favicon|gapi|accounts\.google|net::ERR/i.test(t));
  assert(fatalTab.length === 0, `console errors in Private Reference Atlas tab: ${fatalTab.join('; ')}`);
  await ctx.close();
  return 'gallbladder synthesised from Drive manifest, hydrated to blob URL + Lightbox + ExpertPath pill, wiped cleanly on Sign out';
});

await check('Slide-over Reference Atlas Drawer: part-header Atlas, multi-field tabs, entity pills, Choose option, Compare 2, caption clamp & Esc', async () => {
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(450);

  // Switch to Liver (medical) which has multiple illustrated fields
  await page.click('#btn-palette');
  await page.waitForSelector('#dlg-palette[open]', { timeout: 3000 });
  await page.fill('#palette-search', 'liver (medical)');
  await page.waitForTimeout(150);
  await page.locator('#palette-list [data-template="liver_biopsy"]').first().click();
  await page.waitForTimeout(400);

  // Part-header Atlas button opens docked right-hand drawer without nesting any inline .ref-panel
  const atlasBtn = page.locator('#btn-part-atlas');
  await atlasBtn.waitFor({ state: 'visible', timeout: 5000 });
  assert((await atlasBtn.innerText()).includes('Atlas ('), `unexpected Atlas button text: "${await atlasBtn.innerText()}"`);
  await atlasBtn.click();
  await page.waitForSelector('#ref-drawer .ref-panel', { timeout: 5000 });
  assert((await page.locator('#part-panel .ref-panel').count()) === 0, 'inline .ref-panel should not mount inside #part-panel');
  assert(await page.locator('#report.is-ref-drawer-open').count() === 1, '#report missing .is-ref-drawer-open');

  // Switch drawer tab to Pattern (which has 4 selectable pattern groups + Choose button)
  const patternTab = page.locator('#ref-drawer .ref-drawer-tab[data-ref-tab="pattern"]');
  await patternTab.waitFor({ state: 'visible', timeout: 5000 });
  await patternTab.click();
  await page.waitForSelector('#ref-drawer[data-active-field="pattern"] .ref-drawer-pill', { timeout: 5000 });

  // Filter via an entity pill, then back to All
  const pills = page.locator('#ref-drawer .ref-drawer-pill');
  const pillCount = await pills.count();
  assert(pillCount >= 4, `expected >=4 entity pills on liver pattern, got ${pillCount}`);
  await pills.nth(2).click();
  await page.waitForTimeout(150);
  assert((await page.locator('#ref-drawer .ref-group').count()) === 1, 'entity pill did not filter to 1 group');
  await pills.first().click();
  await page.waitForTimeout(150);
  assert((await page.locator('#ref-drawer .ref-group').count()) >= 3, 'All pill did not restore groups');

  // Choose button inside drawer updates the form selection and highlights Selected
  const chooseBtn = page.locator('#ref-drawer .ref-choose-btn').first();
  await chooseBtn.waitFor({ state: 'visible', timeout: 4000 });
  const chooseText = (await chooseBtn.innerText()).trim();
  assert(chooseText.startsWith('Choose "'), `expected Choose button wording, got "${chooseText}"`);
  await chooseBtn.click();
  await page.waitForTimeout(200);
  assert((await page.locator('#ref-drawer .ref-selected-pill').count()) >= 1, 'Selected badge missing after Choose click');

  // Compare 2 tray pins 2 plates side-by-side
  await page.locator('#ref-drawer .ref-drawer-cmpbtn').click();
  await page.waitForSelector('#ref-drawer .ref-compare-tray', { timeout: 3000 });
  const cmpButtons = page.locator('#ref-drawer .ref-card-cmp');
  assert((await cmpButtons.count()) >= 2, 'Compare buttons missing on plate cards');
  await cmpButtons.nth(0).click();
  await cmpButtons.nth(1).click();
  await page.waitForTimeout(150);
  const cmpLabel = (await page.locator('#ref-drawer .ref-compare-label').innerText()).trim();
  assert(cmpLabel.includes('(2/2)'), `expected (2/2) in Compare 2 tray, got "${cmpLabel}"`);

  // Caption clamp + More… expansion (if a long caption is present)
  const moreBtns = page.locator('#ref-drawer .ref-more-btn');
  if (await moreBtns.count()) {
    await moreBtns.first().click();
    await page.waitForTimeout(100);
    assert((await moreBtns.first().innerText()).trim() === 'Less', 'More button did not expand caption to Less');
  }

  // Esc closes the drawer and restores the Live Report column
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  assert(await page.locator('#ref-drawer').isHidden(), '#ref-drawer did not close on Escape');
  assert(await page.locator('#report-blocks').isVisible(), '#report-blocks not visible after Escape');

  return `Atlas button, ${pillCount} entity pills, ${chooseText}, Compare 2 (2/2), clamp toggle, and Esc close verified`;
});

await check('Accession quick-open (Mode A) & Sign & new (Ctrl+Shift+S): live dropdown, clean switch, dirty guard, On-hold confirm & rollback', async () => {
  const ACCOUNT = 'qa.signnew@example.org';
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, OPTIONS' };
  const STUB = { id: 'qa-file', trashed: false, mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true }, files: [{ id: 'qa-file', name: 'qa' }], values: [], user: { emailAddress: ACCOUNT }, email: ACCOUNT };
  const rows = [];
  const docs = {};
  const dialogs = [];
  const errors = [];
  let acceptDialog = false;
  let failUpload = false;
  const json = (status, data) => ({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const sheetCall = (req, path, u) => {
    const range = path.replace(/^\/v4\/spreadsheets\/[^/]+\/values/, '');
    if (range === ':batchGet') {
      if (u.searchParams.get('majorDimension') === 'ROWS') {
        return json(200, { valueRanges: [{ values: rows.map((r) => r.slice(0, 7)) }, { values: rows.map((r) => r.slice(8, 11)) }] });
      }
      return json(200, { valueRanges: [{ values: [rows.map((r) => r[0])] }, { values: [rows.map((r) => r[6] || '')] }] });
    }
    if (range === '/A1:K1:append') {
      rows.push(JSON.parse(req.postData()).values[0]);
      return json(200, { updates: { updatedRange: `Sheet1!A${rows.length + 1}:K${rows.length + 1}` } });
    }
    let m = /^\/A(\d+):K(\d+)$/.exec(range);
    if (m && req.method() === 'PUT') { rows[m[1] - 2] = JSON.parse(req.postData()).values[0]; return json(200, {}); }
    if (m) return json(200, { values: rows[m[1] - 2] ? [rows[m[1] - 2]] : undefined });
    m = /^\/A(\d+)$/.exec(range);
    if (m) return json(200, { values: rows[m[1] - 2] ? [[rows[m[1] - 2][0]]] : undefined });
    if (range === '/A2:G') return json(200, { values: rows.map((r) => r.slice(0, 7)) });
    if (range.startsWith('/A1:K1')) return json(200, {});
    return json(200, {});
  };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, serviceWorkers: 'block' });
  const tab = await ctx.newPage();
  try {
    tab.on('pageerror', (e) => errors.push(String(e)));
    tab.on('dialog', (d) => {
      dialogs.push(d.message());
      if (acceptDialog) d.accept();
      else d.dismiss();
    });
    await tab.route('http://localhost:3000/**', async (route) => {
      let p = decodeURIComponent(new URL(route.request().url()).pathname);
      if (p === '/') p = '/index.html';
      const file = join(ROOT, normalize(p).replace(/^(\.\.[/\\])+/, ''));
      const data = await readFile(file).catch(() => null);
      await route.fulfill(data ? { status: 200, contentType: MIME[extname(file)] || 'application/octet-stream', body: data } : { status: 404, body: 'not found' });
    });
    await tab.route((url) => url.protocol === 'https:', (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (!/(^|\.)googleapis\.com$/.test(u.hostname)) return route.fulfill({ status: 404, body: '' });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const path = decodeURIComponent(u.pathname);
      if (u.hostname === 'sheets.googleapis.com') return route.fulfill(sheetCall(req, path, u));
      if (failUpload && path.startsWith('/upload/')) return route.fulfill(json(500, { error: { message: 'QA sign outage' } }));
      if (path === '/upload/drive/v3/files' && req.method() === 'POST') {
        const id = `QA-SIGN-DOC-${Object.keys(docs).length + 1}`;
        docs[id] = req.postData();
        return route.fulfill(json(200, { id }));
      }
      const m = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(path);
      if (m && req.method() === 'PATCH') { docs[m[1]] = req.postData(); return route.fulfill(json(200, { id: m[1] })); }
      return route.fulfill(json(200, STUB));
    });
    await tab.addInitScript((email) => {
      if (sessionStorage.getItem('qa.planted')) return;
      sessionStorage.setItem('qa.planted', '1');
      sessionStorage.setItem('signout.token.v1', JSON.stringify({ access_token: 'qa', expires_at: Date.now() + 3600e3, email }));
    }, ACCOUNT);

    await tab.goto('http://localhost:3000/index.html', { waitUntil: 'networkidle' });
    await tab.waitForSelector('#part-panel', { state: 'visible', timeout: 15000 });

    // 1. Save two cases into our fake Drive: S2604501 (ready) and S2604502 (draft with Part B On hold).
    await tab.fill('#meta-accession', 'S2604501');
    await tab.selectOption('#meta-status', 'ready');
    await tab.click('#btn-save');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Saved S2604501'), null, { timeout: 8000 });

    await tab.click('#btn-new');
    await tab.fill('#meta-accession', 'S2604502');
    await tab.click('#btn-add-part');
    await tab.waitForTimeout(150);
    // Mark Part B as On hold via Alt+H
    await tab.keyboard.press('Alt+KeyH');
    await tab.waitForTimeout(150);
    await tab.click('#btn-save');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Saved S2604502'), null, { timeout: 8000 });

    // 2. Accession quick-open (Mode A): focus opens dropdown, clean saved case switches via Enter with 0 dialogs.
    await tab.focus('#meta-accession');
    await tab.waitForSelector('#acc-dropdown:not([hidden])', { timeout: 5000 });
    const rowCount = await tab.locator('#acc-dropdown .acc-dd-row').count();
    assert(rowCount >= 2, `expected >=2 dropdown rows, got ${rowCount}`);

    await tab.fill('#meta-accession', 'S2604501');
    await tab.waitForSelector('#btn-acc-open:not([hidden])', { timeout: 4000 });
    const dialogsBefore = dialogs.length;
    await tab.press('#meta-accession', 'Enter');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent === 'Opened S2604501', null, { timeout: 8000 });
    assert(dialogs.length === dialogsBefore, `clean switch unexpectedly prompted: ${JSON.stringify(dialogs)}`);
    assert((await tab.locator('#meta-status').inputValue()) === 'ready', 'opened S2604501 did not restore Ready status');

    // 3. Real content edit -> Accession open triggers discard confirm; dismissing restores original accession untouched.
    await tab.fill('#meta-specimen', '(A) Gastric antrum, biopsy (unsaved edit)');
    acceptDialog = false;
    await tab.fill('#meta-accession', 'S2604502');
    await tab.press('#meta-accession', 'Enter');
    await tab.waitForTimeout(200);
    assert(dialogs.some((m) => /Discard unsaved changes to S2604501 and open S2604502/.test(m)), `expected discard prompt, got ${JSON.stringify(dialogs)}`);
    assert((await tab.locator('#meta-accession').inputValue()) === 'S2604501', 'cancelling switch did not restore S2604501');

    // 4. Sign & new failed save reverts status back to Ready (never leaves case falsely Signed).
    failUpload = true;
    await tab.click('#btn-sign-new');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('QA sign outage'), null, { timeout: 8000 });
    assert((await tab.locator('#meta-status').inputValue()) === 'ready', 'failed Sign & new did not revert status back to Ready');
    failUpload = false;

    // 5. Ctrl+Shift+S marks S2604501 Signed in Drive, starts a blank case, and focuses #meta-accession.
    await tab.evaluate(() => { document.querySelector('#toast').textContent = ''; });
    await tab.keyboard.press('Control+Shift+S');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Signed & saved S2604501'), null, { timeout: 8000 });
    const row1 = rows.find((r) => r[0] === 'S2604501');
    assert(row1 && row1[2] === 'signed', `expected S2604501 status=signed in Drive Sheet, got ${JSON.stringify(row1)}`);
    assert((await tab.locator('#meta-accession').inputValue()) === '', 'Sign & new did not clear accession for new case');
    assert((await tab.evaluate(() => document.activeElement?.id || '')) === 'meta-accession', 'Sign & new did not focus #meta-accession');

    // 6. Open S2604502 (with Part B On hold) via Accession dropdown click -> Sign & new prompts On-hold confirm!
    await tab.click('#meta-accession');
    await tab.waitForSelector('#acc-dropdown .acc-dd-row[data-acc="S2604502"]', { timeout: 5000 });
    await tab.locator('#acc-dropdown .acc-dd-row[data-acc="S2604502"]').dispatchEvent('mousedown');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent === 'Opened S2604502', null, { timeout: 8000 });

    acceptDialog = false;
    await tab.click('#btn-sign-new');
    await tab.waitForTimeout(200);
    assert(dialogs.some((m) => /Part \(B\) is still marked On hold/.test(m)), `expected On-hold confirm, got ${JSON.stringify(dialogs)}`);
    assert((await tab.locator('#meta-accession').inputValue()) === 'S2604502', 'cancelled On-hold Sign & new did not keep S2604502');
    assert((await tab.locator('#meta-status').inputValue()) === 'draft', 'cancelled On-hold Sign & new altered status');

    // 7. Narrow viewport moves Sign & new into ⋯ overflow menu.
    await tab.setViewportSize({ width: 820, height: 844 });
    await tab.waitForTimeout(200);
    assert(!(await tab.locator('#btn-sign-new').isVisible()), 'Sign & new still in bar at 820 px');
    await tab.click('#btn-case-menu');
    assert(await tab.locator('#case-menu-list .menu-item', { hasText: 'Sign & new' }).isVisible(), 'Sign & new missing from ⋯ menu at 820 px');
    await tab.keyboard.press('Escape');

    assert(errors.length === 0, `page errors: ${errors.join(' | ')}`);
    return 'live dropdown, clean Enter switch, contentDirty guard, failed-save rollback, Ctrl+Shift+S sign-out, On-hold confirm & narrow menu verified';
  } finally {
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  }
});

await check('Daily sign-out flow: multi-reason On hold + QMH pending stains -> Microscopy, Open triage + Next Ready, LIS duplicate banner & Prior Specimen lookup', async () => {
  const ACCOUNT = 'qa.flow@example.org';
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS' };
  const STUB = { files: [{ id: 'QA-FLOW-FOLDER', name: 'Pathology reports', capabilities: { canAddChildren: true } }], email: ACCOUNT };
  const rows = [];
  const docs = {};
  const errors = [];
  const json = (status, data) => ({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const sheetCall = (req, path, u) => {
    const range = path.replace(/^\/v4\/spreadsheets\/[^/]+\/values/, '');
    if (range === ':batchGet') {
      if (u.searchParams.get('majorDimension') === 'ROWS') {
        return json(200, { valueRanges: [{ values: rows.map((r) => r.slice(0, 7)) }, { values: rows.map((r) => r.slice(8, 11)) }] });
      }
      return json(200, { valueRanges: [{ values: [rows.map((r) => r[0])] }, { values: [rows.map((r) => r[6] || '')] }] });
    }
    if (range === '/A1:K1:append') {
      rows.push(JSON.parse(req.postData()).values[0]);
      return json(200, { updates: { updatedRange: `Sheet1!A${rows.length + 1}:K${rows.length + 1}` } });
    }
    let m = /^\/A(\d+):K(\d+)$/.exec(range);
    if (m && req.method() === 'PUT') { rows[m[1] - 2] = JSON.parse(req.postData()).values[0]; return json(200, {}); }
    if (m) return json(200, { values: rows[m[1] - 2] ? [rows[m[1] - 2]] : undefined });
    m = /^\/A(\d+)$/.exec(range);
    if (m) return json(200, { values: rows[m[1] - 2] ? [[rows[m[1] - 2][0]]] : undefined });
    if (range === '/A2:G') return json(200, { values: rows.map((r) => r.slice(0, 7)) });
    if (range.startsWith('/A1:K1')) return json(200, {});
    return json(200, {});
  };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  const tab = await ctx.newPage();
  try {
    tab.on('pageerror', (e) => errors.push(String(e)));
    await tab.route('http://localhost:3000/**', async (route) => {
      let p = decodeURIComponent(new URL(route.request().url()).pathname);
      if (p === '/') p = '/index.html';
      const file = join(ROOT, normalize(p).replace(/^(\.\.[/\\])+/, ''));
      const data = await readFile(file).catch(() => null);
      await route.fulfill(data ? { status: 200, contentType: MIME[extname(file)] || 'application/octet-stream', body: data } : { status: 404, body: 'not found' });
    });
    await tab.route((url) => url.protocol === 'https:', (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (!/(^|\.)googleapis\.com$/.test(u.hostname)) return route.fulfill({ status: 404, body: '' });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const path = decodeURIComponent(u.pathname);
      if (u.hostname === 'sheets.googleapis.com') return route.fulfill(sheetCall(req, path, u));
      if (path === '/upload/drive/v3/files' && req.method() === 'POST') {
        const id = `QA-FLOW-DOC-${Object.keys(docs).length + 1}`;
        docs[id] = req.postData();
        return route.fulfill(json(200, { id }));
      }
      const m = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(path);
      if (m && req.method() === 'PATCH') { docs[m[1]] = req.postData(); return route.fulfill(json(200, { id: m[1] })); }
      return route.fulfill(json(200, STUB));
    });
    await tab.addInitScript((email) => {
      if (sessionStorage.getItem('qa.planted')) return;
      sessionStorage.setItem('qa.planted', '1');
      sessionStorage.setItem('signout.token.v1', JSON.stringify({ access_token: 'qa', expires_at: Date.now() + 3600e3, email }));
    }, ACCOUNT);

    await tab.goto('http://localhost:3000/index.html', { waitUntil: 'networkidle' });
    await tab.waitForSelector('#part-panel', { state: 'visible', timeout: 15000 });

    // 1. Save a Ready case (S2604601) and a multi-reason On hold case (S2604602: IHC + Levels + QMH pending stains).
    await tab.fill('#meta-accession', 'S2604601');
    await tab.selectOption('#meta-status', 'ready');
    await tab.click('#btn-save');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Saved S2604601'), null, { timeout: 8000 });

    await tab.click('#btn-new');
    await tab.fill('#meta-accession', 'S2604602');
    await tab.locator('#part-panel .part-status-btn[data-status="hold"]').click();
    await tab.waitForSelector('#part-panel .part-hold-bar', { timeout: 4000 });
    await tab.locator('#part-panel .part-hold-chip', { hasText: 'IHC' }).click();
    await tab.locator('#part-panel .part-hold-chip', { hasText: 'Levels' }).click();
    const ihcPressed = await tab.locator('#part-panel .part-hold-chip', { hasText: 'IHC' }).getAttribute('aria-pressed');
    const lvlPressed = await tab.locator('#part-panel .part-hold-chip', { hasText: 'Levels' }).getAttribute('aria-pressed');
    assert(ihcPressed === 'true' && lvlPressed === 'true', `expected both IHC & Levels selected, got IHC=${ihcPressed} Levels=${lvlPressed}`);

    await tab.waitForSelector('#hold-stain-input', { timeout: 5000 });
    await tab.fill('#hold-stain-block', 'A1');
    await tab.fill('#hold-stain-input', 'MIB1, TTF-1, PAS-D');
    await tab.press('#hold-stain-input', 'Enter');
    await tab.waitForSelector('.hold-stain-row', { timeout: 5000 });
    const stainNames = await tab.locator('.hold-stain-name').allInnerTexts();
    assert(stainNames.includes('Ki-67') && stainNames.includes('TTF-1') && stainNames.includes('PAS-D'), `unexpected resolved stains: ${JSON.stringify(stainNames)}`);

    // Copy order string
    await tab.click('#btn-hold-copy-order');
    await tab.waitForTimeout(150);
    const orderClip = String(await tab.evaluate(() => navigator.clipboard.readText()));
    assert(orderClip.includes('Block A1: Ki-67, TTF-1, PAS-D') && orderClip.includes('Levels'), `unexpected order string: "${orderClip}"`);

    // Save the On hold case -> review_band column J should be 'hold'
    await tab.click('#btn-save');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Saved S2604602'), null, { timeout: 8000 });
    const holdSheetRow = rows.find((r) => r[0] === 'S2604602');
    assert(holdSheetRow && holdSheetRow[9] === 'hold', `expected review_band='hold' in column J, got ${JSON.stringify(holdSheetRow)}`);

    // Result stains (+, -, -) -> Insert into Microscopy -> verify prose in Microscopy & Copy Micro + Dx -> Mark Ready
    await tab.locator('.hold-stain-row').nth(0).locator('.hold-stain-res.is-pos').click();
    await tab.locator('.hold-stain-row').nth(1).locator('.hold-stain-res.is-pos').click();
    await tab.locator('.hold-stain-row').nth(2).locator('.hold-stain-res.is-neg').click();
    await tab.click('#btn-hold-insert-micro');
    await tab.waitForTimeout(200);
    const microText = await tab.locator('#report-blocks .block', { hasText: 'MICROSCOPIC' }).innerText();
    assert(microText.includes('Immunohistochemical staining is positive for Ki-67 and TTF-1.') && microText.includes('Special stain for PAS-D is negative.'), `inserted IHC/special prose missing from Microscopy: ${microText}`);
    await tab.click('#btn-hold-mark-ready');
    await tab.waitForTimeout(150);
    assert(await tab.locator('#part-panel .part-status-btn[data-status="ready"]').getAttribute('aria-pressed') === 'true', 'Mark Ready button did not flip part to Ready');

    // 2. Open dialog worklist triage tabs (On hold pill + Ready tab + Next Ready -> S2604601)
    await tab.click('#btn-open');
    await tab.waitForSelector('#dlg-open[open]', { timeout: 5000 });
    await tab.waitForSelector('#open-filters .open-filter-btn[data-filter="hold"]', { timeout: 4000 });
    await tab.locator('#open-filters .open-filter-btn[data-filter="hold"]').click();
    const holdVisibleAccs = await tab.locator('#open-list .case-row .acc').allInnerTexts();
    assert(holdVisibleAccs.includes('S2604602') && !holdVisibleAccs.includes('S2604601'), `On hold filter mismatch: ${JSON.stringify(holdVisibleAccs)}`);
    assert((await tab.locator('#open-list .case-row[data-acc="S2604602"] .readiness-pill').innerText()).trim() === 'On hold', 'expected amber On hold badge in Open list');
    assert(await tab.locator('#btn-open-next-ready').isVisible(), 'Next Ready button not visible');
    await tab.click('#btn-open-next-ready');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent === 'Opened S2604601', null, { timeout: 8000 });

    // 3. Capture from LIS on an accession already saved in Drive -> non-blocking banner -> Open & merge LIS macro/history
    await tab.click('#btn-new');
    await tab.waitForTimeout(150);
    await tab.evaluate(() => navigator.clipboard.writeText('<<<ACCESSION>>>\nS26-04602\n\n<<<HISTORY>>>\nUpdated clinical note from LIS.\n\n<<<MACRO>>>\nReceived in formalin are four tan fragments measuring 0.5 cm.'));
    await tab.click('#btn-lis-capture');
    await tab.waitForSelector('#lis-dup-banner:not([hidden])', { timeout: 5000 });
    await tab.click('#btn-lis-dup-merge');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Opened S2604602 & merged LIS'), null, { timeout: 8000 });
    assert((await tab.locator('#meta-clinical').inputValue()).includes('Updated clinical note from LIS.'), 'merged LIS clinical history missing');
    assert((await tab.locator('#meta-macro').inputValue()).includes('four tan fragments'), 'merged LIS macro missing');
    assert(await tab.locator('#part-panel .part-hold-chip', { hasText: 'Levels' }).getAttribute('aria-pressed') === 'true', 'merged LIS open lost saved multi-reason hold state');

    // 4. Related Prior Specimen Lookup: save a Lung Ca wedge resection (S2604610), then look it up on a completion resection + Clinical notes
    await tab.click('#btn-new');
    await tab.click('#btn-palette');
    await tab.fill('#palette-search', 'Lung Ca');
    await tab.waitForSelector('#palette-list .palette-item', { timeout: 4000 });
    await tab.locator('#palette-list .palette-item', { hasText: 'Lung' }).first().click();
    await tab.waitForSelector('#case-priorAccession', { timeout: 5000 });
    await tab.fill('#meta-accession', 'S2604610');
    await tab.selectOption('#f-A-procedure', 'Wedge resection');
    await tab.fill('#f-A-invasiveSizeMm', '8');
    await tab.fill('#f-A-tumourSizeMm', '8');
    await tab.click('#btn-save');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Saved S2604610'), null, { timeout: 8000 });

    await tab.click('#btn-new');
    await tab.waitForSelector('#case-priorAccession', { timeout: 5000 });
    await tab.fill('#case-priorAccession', 'S2604610');
    await tab.locator('#case-fields .prior-lookup-btn').first().click();
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Filled') && document.querySelector('#toast')?.textContent?.includes('S2604610'), null, { timeout: 8000 });
    assert((await tab.locator('#case-priorProcedure').inputValue()) === 'wedge resection', `expected priorProcedure='wedge resection', got "${await tab.locator('#case-priorProcedure').inputValue()}"`);
    assert((await tab.locator('#case-priorSizeMm').inputValue()) === '8', `expected priorSizeMm='8', got "${await tab.locator('#case-priorSizeMm').inputValue()}"`);

    // Pull prior summary into Clinical & imaging notes (available on every template)
    await tab.locator('#meta-details summary').click();
    await tab.fill('#prior-note-acc', 'S2604610');
    await tab.click('#btn-pull-prior-note');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Clinical & imaging notes'), null, { timeout: 8000 });
    assert((await tab.locator('#meta-imaging').inputValue()).includes('Prior S2604610'), 'prior summary missing from Clinical & imaging notes');

    assert(errors.length === 0, `page errors: ${errors.join(' | ')}`);
    return 'multi-reason IHC+Levels hold, QMH stain order/Microscopy insert, Open On-hold triage + Next Ready, LIS duplicate merge & Prior Specimen lookup verified';
  } finally {
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  }
});

// Lung — non-neoplastic / benign resection (`lung_benign`).
await check('lung benign: sequestration and bullectomy route, render house lines, hide weight on bullectomy, and upgrade incidental carcinoma to Lung Ca', async () => {
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  const shows = async (id) => (await page.locator(`.field[data-field="${id}"]:visible`).count()) > 0;
  let routed = await pasteAndBuild('History\nIntralobar bronchopulmonary sequestration\n\nSpecimen\n(A) Lung, LLL, lobectomy');
  assert(routed === 'lung_benign', `sequestration lobectomy routed to ${routed}`);
  await page.fill('#f-A-dimensions', '12.0 x 8.5 x 4.5');
  await page.waitForTimeout(300);
  let report = await reportText();
  assert(report.includes('LUNG, left lower lobe, lobectomy - INTRALOBAR BRONCHOPULMONARY SEQUESTRATION'), `sequestration diagnosis wrong: ${report.slice(-400)}`);
  assert(await shows('systemicArtery') && await shows('aberrantVesselGross'), 'sequestration fields should show on sequestration lobectomy');

  // Incidental lung carcinoma offers Upgrade this part into lung_carcinoma carrying mm-converted dims and lobe.
  await pickField('malignancy', 'Incidental lung carcinoma — upgrade to Lung Ca template');
  await page.waitForTimeout(300);
  const up = page.locator('button', { hasText: 'Upgrade this part' }).first();
  assert(await up.count(), 'Upgrade this part should show for incidental lung carcinoma');
  await up.click();
  await page.waitForTimeout(700);
  const upgraded = await page.locator('select[aria-label="Template for part A"]').first().inputValue();
  assert(upgraded === 'lung_carcinoma', `incidental lung carcinoma upgraded to ${upgraded}`);
  const upgradedDims = await page.locator('#f-A-specimenDims').inputValue();
  assert(upgradedDims === '120 x 85 x 45', `expected cm->mm dims 120 x 85 x 45, got "${upgradedDims}"`);

  // Bullectomy routes cleanly, hides weight, and renders house pneumothorax line.
  await clearMeta(page);
  await page.waitForTimeout(300);
  routed = await pasteAndBuild('History\nSpontaneous pneumothorax\n\nSpecimen\n(A) Lung, RUL apex, bullectomy');
  assert(routed === 'lung_benign', `bullectomy routed to ${routed}`);
  assert(!(await shows('weight')) && !(await shows('systemicArtery')), 'weight and systemicArtery should hide on bullectomy');
  report = await reportText();
  assert(report.includes('LUNG, right upper lobe, bullectomy - SUBPLEURAL BLEBS AND APICAL SCARRING with REACTIVE EOSINOPHILIC PLEURITIS'), `bullectomy diagnosis wrong: ${report.slice(-400)}`);
  return 'sequestration and bullectomy route to lung_benign; bullectomy hides weight/sequestration fields; incidental lung carcinoma upgrades to lung_carcinoma with mm-converted dimensions';
});

await check('Slide-over Review & Proofread Drawer over Part column: Neon HIGH chat, Full-Report Live Proofread Preview, Apply/Undo & Drive-synced scoped preferences', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const tab = await ctx.newPage();
  const tabErrors = [];
  tab.on('pageerror', (e) => tabErrors.push(e.message));
  tab.on('console', (m) => { if (m.type() === 'error') tabErrors.push(m.text()); });

  const aiCalls = [];
  let driveRulesSaved = null;

  await tab.route((u) => /signout-vertex-proxy.*\.run\.app$/.test(u.hostname), async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
    }
    const body = JSON.parse(req.postData() || '{}');
    aiCalls.push(body);
    const isRemember = /Remember:/i.test(body.prompt || '');
    const replyPayload = isRemember
      ? {
          reply: 'Got it — I have prepared a scoped preference rule for this template.',
          verdict: 'answered',
          items: [],
          rememberRule: { text: 'Always report BCC margins in mm.', scope: 'template:skin_excision' }
        }
      : {
          reply: 'Checked margins, staging, and genuine typos (Transatlantic UK/US accepted).',
          verdict: 'review',
          items: [
            {
              kind: 'typo',
              severity: 'info',
              title: 'Fix typo "recieved"',
              detail: 'Genuine spelling error.',
              factChange: false,
              textPatch: { section: 'MICRO', find: 'recieved intact', replace: 'received intact' }
            },
            {
              kind: 'clinical',
              severity: 'warn',
              title: 'Update lesion size to 0.9 cm',
              detail: 'Clinical measurement adjustment.',
              factChange: true,
              fieldPatch: { partIndex: 0, fieldId: 'lesionSize', value: '0.9' }
            }
          ]
        };
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        text: JSON.stringify(replyPayload),
        model: 'gemini-4-neon',
        thinkingLevel: body.thinkingLevel || 'HIGH',
        finishReason: 'STOP',
        seconds: 1.8
      })
    });
  });

  await tab.route((u) => /(^|\.)googleapis\.com$/.test(u.hostname), async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' } });
    }
    const url = decodeURIComponent(req.url());
    if (url.includes('/drive/v3/about')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: { emailAddress: 'qa.review@example.org' } }) });
    }
    if (url.includes('/drive/v3/files/FOLD_RV?')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'FOLD_RV', trashed: false, mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true } }) });
    }
    if (url.includes("name='ai-rules.json'")) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ files: driveRulesSaved ? [{ id: 'RULES_1' }] : [] }) });
    }
    if (url.includes('uploadType=multipart') && req.method() === 'POST') {
      const raw = req.postData() || '';
      const parts = raw.split('\r\n\r\n');
      driveRulesSaved = JSON.parse(parts[parts.length - 1].split('\r\n--')[0]);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'RULES_1' }) });
    }
    if (url.includes('/files/RULES_1?uploadType=media') && req.method() === 'PATCH') {
      driveRulesSaved = JSON.parse(req.postData() || '{}');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'RULES_1' }) });
    }
    if (url.includes('/files/RULES_1?alt=media')) {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(driveRulesSaved || { version: 2, rules: [] }) });
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ files: [] }) });
  });

  await tab.addInitScript(() => {
    localStorage.setItem('signout.config.v1', JSON.stringify({ clientId: 'test-client.apps.googleusercontent.com', folderId: 'FOLD_RV', sheetName: 'Sign-out cases', scopeMode: 'file' }));
    localStorage.setItem('signout.proofread.v1', JSON.stringify({ on: true, code: '' }));
    localStorage.setItem('signout.vertex.v1', JSON.stringify({ backend: 'vertex', proxyUrl: 'https://signout-vertex-proxy-834072849408.us-central1.run.app' }));
    sessionStorage.setItem('signout.token.v1', JSON.stringify({ access_token: 'qa-review-tok', expires_at: Date.now() + 3600 * 1000, email: 'qa.review@example.org' }));
  });

  try {
    await tab.goto(`http://localhost:${PORT}/index.html`, { waitUntil: 'networkidle' });
    await tab.waitForSelector('#report-review-bar', { timeout: 8000 });
    await tab.click('#btn-palette');
    await tab.waitForSelector('#dlg-palette[open]');
    await tab.fill('#palette-search', 'skin lesion');
    await tab.waitForTimeout(150);
    await tab.locator('#palette-list [data-template="skin_excision"]').first().click();
    await tab.waitForTimeout(300);
    await caseMenu(tab, 'Example');
    await tab.waitForTimeout(250);
    await tab.fill('#f-A-additionalNotes', 'The tumor margin was recieved intact.');
    await tab.waitForTimeout(200);

    // 1. Compact Report Bar is visible; stacked Readiness/Proofreading/Audit boxes are gone from #report-blocks.
    assert(await tab.locator('#report-review-bar').isVisible(), 'Compact Report Bar missing');
    assert(await tab.locator('#report-blocks details.readiness').count() === 0, 'legacy stacked Readiness box should not be in #report-blocks');
    assert(await tab.locator('#report-blocks details.proof summary h3', { hasText: /^(Proofreading|Staging)/ }).count() === 0, 'legacy stacked Proofreading/Audit box should not be in #report-blocks');

    // 2. Clicking Review & Chat slides #review-drawer over #histo while keeping #report visible.
    await tab.click('#btn-open-review');
    await tab.waitForSelector('#review-drawer:not([hidden])', { timeout: 5000 });
    assert(await tab.locator('#histo.is-review-drawer-open').count() === 1, '#histo did not enter review-drawer-open state');
    assert(await tab.locator('#part-panel').isHidden(), '#part-panel should hide behind #review-drawer');
    assert(await tab.locator('#report-blocks .block').first().isVisible(), 'right-hand Report column should remain full-size & visible');

    // 3. Run Neon HIGH review -> safe typo starts ticked & triggers full-report Live Proofread Preview; clinical fieldPatch starts unticked.
    await tab.click('#review-drawer .rv-run-btn');
    await tab.waitForSelector('#review-drawer .rv-item', { timeout: 5000 });
    assert(aiCalls.length === 1 && aiCalls[0].task === 'audit' && aiCalls[0].thinkingLevel === 'HIGH', `unexpected Neon HIGH call: ${JSON.stringify(aiCalls[0])}`);
    assert(/Transatlantic/i.test(aiCalls[0].system || ''), 'Transatlantic rule missing from Review Chat system prompt');

    await tab.waitForSelector('#report-preview-bar', { timeout: 5000 });
    const previewTxt1 = await tab.locator('#report-preview-bar').innerText();
    assert(previewTxt1.includes('1 ticked fix'), `expected 1 ticked fix (safe typo only), got: ${previewTxt1}`);
    assert(await tab.locator('#report-blocks .lp-del', { hasText: 'recieved' }).count() >= 1, 'inline red diff missing in full Report preview');
    assert(await tab.locator('#report-blocks .lp-ins', { hasText: 'received' }).count() >= 1, 'inline green diff missing in full Report preview');

    // 4. Tick the clinical fieldPatch item -> preview shows 2 ticked fixes + 1 clinical change without mutating form yet.
    const clinRow = tab.locator('#review-drawer .rv-item', { hasText: 'Update lesion size to 0.9 cm' });
    await clinRow.locator('input[type="checkbox"]').check();
    await tab.waitForTimeout(200);
    const previewTxt2 = await tab.locator('#report-preview-bar').innerText();
    assert(previewTxt2.includes('2 ticked fixes') && previewTxt2.includes('1 clinical change'), `unexpected preview bar after clinical tick: ${previewTxt2}`);
    assert(await tab.locator('#f-A-lesionSize').inputValue() === '0.8', 'form input mutated before clicking Apply');

    // Switch preview to Clean mode -> verifies untruncated clean preview text.
    await tab.locator('#report-preview-bar .rpb-seg-btn', { hasText: 'Clean' }).click();
    await tab.waitForTimeout(150);
    const macroClean = await tab.locator('#report-blocks .block[data-block-key="macro"] pre').innerText();
    assert(macroClean.includes('0.9 cm'), `Clean preview did not show 0.9 cm: ${macroClean}`);

    // 5. Apply ticked (2) commits directly to form + report, and Undo restores exact prior state.
    await tab.locator('#report-preview-bar .rpb-apply-btn').click();
    await tab.waitForTimeout(300);
    assert(await tab.locator('#f-A-lesionSize').inputValue() === '0.9', 'Apply ticked did not update #f-A-lesionSize to 0.9');
    const microAfter = await tab.locator('#report-blocks .block[data-block-key="microscopy"] pre').innerText();
    assert(/The tumou?r margin was received intact\./.test(microAfter), `Microscopy after Apply unexpected: ${microAfter}`);

    await tab.click('#review-drawer .rv-undo-btn');
    await tab.waitForTimeout(250);
    assert(await tab.locator('#f-A-lesionSize').inputValue() === '0.8', 'Undo did not restore #f-A-lesionSize to 0.8');

    // 6. Ask Neon HIGH to remember a preference -> Save preference -> syncs v2 scoped rule to Drive & shows in Preferences tab.
    await tab.fill('#rv-chat-input', 'Remember: always report BCC margins in mm.');
    await tab.click('#review-drawer .rv-send-btn');
    await tab.waitForSelector('#review-drawer .rv-rule-card', { timeout: 5000 });
    await tab.locator('#review-drawer .rv-rule-card button', { hasText: 'Save preference' }).click();
    await tab.waitForTimeout(400);
    assert(driveRulesSaved && driveRulesSaved.version === 2 && driveRulesSaved.rules.some((r) => /BCC margins/.test(r.text) && r.scope === 'template:skin_excision'), `Drive ai-rules.json v2 payload unexpected: ${JSON.stringify(driveRulesSaved)}`);

    // 7. Check Preferences tab & Readiness tab & Esc close.
    await tab.locator('#review-drawer .rv-tab[data-rv-tab="prefs"]').click();
    await tab.waitForTimeout(150);
    const prefsText = await tab.locator('#review-drawer').innerText();
    assert(prefsText.includes('UK + US accepted') && prefsText.includes('Always report BCC margins in mm.'), `Preferences tab missing rule/Transatlantic badge: ${prefsText}`);

    await tab.locator('#review-drawer .rv-tab[data-rv-tab="checks"]').click();
    await tab.waitForTimeout(150);
    assert(await tab.locator('#review-drawer .readiness-grid').count() === 1, 'Readiness 6-bucket grid missing in Checks tab');

    await tab.keyboard.press('Escape');
    await tab.waitForTimeout(200);
    assert(await tab.locator('#review-drawer').isHidden() && await tab.locator('#part-panel').isVisible(), 'Escape did not close #review-drawer and restore Part form');

    const fatalTabErrors = tabErrors.filter((t) => !/favicon|gapi|accounts\.google|net::ERR/i.test(t));
    assert(fatalTabErrors.length === 0, `Review drawer check console errors: ${fatalTabErrors.join(' | ')}`);
    return 'Compact Report Bar, #review-drawer over #histo, Neon HIGH chat, Transatlantic style, Full-Report Tracked/Clean Live Preview, Apply/Undo, and Drive v2 scoped preference sync verified';
  } finally {
    await ctx.close();
  }
});

await check('Layout-B Slide-over Subspecialty Algorithmic Drawers: Lymphoma (WHO-HAEM5), Soft Tissue Sarcoma (WHO 5e/FNCLCC), Medical Renal & Banff 2022, and Medical Liver', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const tab = await ctx.newPage();
  const tabErrors = [];
  tab.on('pageerror', (e) => tabErrors.push(e.message));
  tab.on('console', (m) => { if (m.type() === 'error') tabErrors.push(m.text()); });

  try {
    await tab.goto(`http://localhost:${PORT}/index.html`);
    await tab.waitForSelector('#report-blocks .block', { timeout: 15000 });

    for (const spec of [
      { id: 'lymphoma_node', badge: 'WHO-HAEM5 / ICC Algorithm', drawerPrefix: 'WHO-HAEM5' },
      { id: 'soft_tissue_sarcoma', badge: 'WHO 5e / FNCLCC Sarcoma', drawerPrefix: 'WHO 5e' },
      { id: 'renal_biopsy', badge: 'Medical Renal / Banff Algorithm', drawerPrefix: 'Medical Renal' },
      { id: 'liver_biopsy', badge: 'Medical Liver Algorithm', drawerPrefix: 'Medical Liver' },
    ]) {
      await tab.locator('select.part-template').first().selectOption(spec.id);
      const algoBtn = tab.locator(`#btn-part-algorithm[title*="${spec.badge}"]`);
      await algoBtn.waitFor({ state: 'visible', timeout: 10000 });
      assert(await tab.locator('#cns-algo-drawer').isHidden(), `${spec.id}: drawer must start closed so Live Report is visible`);
      assert(await tab.locator('.cns-algo-strip').isVisible(), `${spec.id}: top .cns-algo-strip missing`);

      // Open drawer via Algorithm button -> docks over #report while #part-panel stays stationary & visible
      await algoBtn.click();
      await tab.waitForSelector('#cns-algo-drawer:not([hidden]) .cns-step-card', { timeout: 5000 });
      assert(await tab.locator('#report.is-cns-drawer-open').count() === 1, `${spec.id}: #report missing is-cns-drawer-open`);
      assert(await tab.locator('#part-panel').isVisible(), `${spec.id}: middle Histology form must stay visible alongside Layout-B drawer`);
      const badgeTxt = await tab.locator('#cns-algo-drawer .cns-algo-badge').innerText();
      assert(badgeTxt.toLowerCase().includes(spec.drawerPrefix.toLowerCase()), `${spec.id}: unexpected badge "${badgeTxt}"`);

      // Click first Funnel quick-pill if present -> mutates form state cleanly
      const firstPill = tab.locator('#cns-algo-drawer .cns-step-card .cns-quick-pill').first();
      if (await firstPill.count()) {
        await firstPill.click();
        await tab.waitForTimeout(150);
      }

      // Switch to Matrix tab -> Choose entity updates form & marks card active
      await tab.locator('#cns-algo-drawer [data-algo-tab="matrix"]').click();
      await tab.waitForSelector('#cns-algo-drawer .cns-matrix-card', { timeout: 5000 });
      const chooseBtn = tab.locator('#cns-algo-drawer .cns-matrix-card .cns-choose-entity').first();
      await chooseBtn.click();
      await tab.waitForTimeout(150);
      assert(await tab.locator('#cns-algo-drawer .cns-matrix-card.is-selected').count() >= 1, `${spec.id}: Matrix card did not become selected`);

      // Open embedded Atlas Plates via View plates (N) -> and return cleanly
      const platePill = tab.locator('#cns-algo-drawer .cns-plate-pill').first();
      assert(await platePill.count() >= 1, `${spec.id}: expected View plates (N) pill in Matrix`);
      await platePill.click();
      await tab.waitForSelector('#cns-algo-drawer .cns-embedded-atlas .ref-figure', { timeout: 5000 });
      await tab.locator('#cns-algo-drawer .cns-atlas-back').click();
      await tab.waitForSelector('#cns-algo-drawer .cns-matrix-card', { timeout: 5000 });

      // Queue Hold if available -> sets part on hold with pending stains/reasons
      const holdBtn = tab.locator('#btn-cns-queue-hold');
      if (await holdBtn.count()) {
        await holdBtn.click();
        await tab.waitForTimeout(200);
        assert(await tab.locator('.part-hold-bar').isVisible(), `${spec.id}: Queue Hold did not activate .part-hold-bar`);
      }

      // Escape closes drawer and restores Live Report
      await tab.keyboard.press('Escape');
      await tab.waitForSelector('#cns-algo-drawer[hidden]', { state: 'hidden', timeout: 5000 });
      assert(await tab.locator('#report-blocks .block').first().isVisible(), `${spec.id}: Live Report did not return on Escape`);
    }

    const fatalTabErrors = tabErrors.filter((t) => !/favicon|gapi|accounts\.google|net::ERR/i.test(t));
    assert(fatalTabErrors.length === 0, `Subspecialty algorithm drawers console errors: ${fatalTabErrors.join(' | ')}`);
    return 'Lymphoma, Soft Tissue Sarcoma, Medical Renal/Banff, and Medical Liver Layout-B drawers verified (closed-by-default, Funnel quickPills, Matrix Choose entity, embedded Atlas Plates, Queue Hold, Escape close)';
  } finally {
    await ctx.close();
  }
});

await check('Layout-B Slide-over Subspecialty Algorithmic Drawers Wave 2: Dermatopathology & DIF, CUP Coordinate (Liver Mass, Peritoneal IMIG/PSOGI, SLN/Nodal), Bone (WHO 5e/AJCC 8th), and Salivary (WHO 5e/AJCC 9th)', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const tab = await ctx.newPage();
  const tabErrors = [];
  tab.on('pageerror', (e) => tabErrors.push(e.message));
  tab.on('console', (m) => { if (m.type() === 'error') tabErrors.push(m.text()); });

  try {
    await tab.goto(`http://localhost:${PORT}/index.html`);
    await tab.waitForSelector('#report-blocks .block', { timeout: 15000 });

    for (const spec of [
      { id: 'skin_inflammatory', badge: 'Dermatopathology & DIF Algorithm', drawerPrefix: 'Dermatopathology' },
      { id: 'liver_lesion_biopsy', badge: 'Liver Mass / CUP Algorithm', drawerPrefix: 'Liver Mass' },
      { id: 'peritoneal_nodule', badge: 'Peritoneal / IMIG / PSOGI Algorithm', drawerPrefix: 'Peritoneal' },
      { id: 'lymph_node', badge: 'SLN & Nodal CUP Algorithm', drawerPrefix: 'Nodal CUP' },
      { id: 'bone_tumour', badge: 'WHO 5e / AJCC 8th Bone', drawerPrefix: 'WHO 5e' },
      { id: 'salivary_carcinoma', badge: 'WHO 5e / AJCC 9th Salivary Ca', drawerPrefix: 'Salivary Ca' },
      { id: 'salivary_benign', badge: 'WHO 5e Salivary Benign & Triage', drawerPrefix: 'Salivary Benign' },
    ]) {
      await tab.locator('select.part-template').first().selectOption(spec.id);
      const algoBtn = tab.locator(`#btn-part-algorithm[title*="${spec.badge}"]`);
      await algoBtn.waitFor({ state: 'visible', timeout: 10000 });
      assert(await tab.locator('#cns-algo-drawer').isHidden(), `${spec.id}: drawer must start closed so Live Report is visible`);
      assert(await tab.locator('.cns-algo-strip').isVisible(), `${spec.id}: top .cns-algo-strip missing`);

      // Open drawer via Algorithm button -> docks over #report while #part-panel stays stationary & visible
      await algoBtn.click();
      await tab.waitForSelector('#cns-algo-drawer:not([hidden]) .cns-step-card', { timeout: 5000 });
      assert(await tab.locator('#report.is-cns-drawer-open').count() === 1, `${spec.id}: #report missing is-cns-drawer-open`);
      assert(await tab.locator('#part-panel').isVisible(), `${spec.id}: middle Histology form must stay visible alongside Layout-B drawer`);
      const badgeTxt = await tab.locator('#cns-algo-drawer .cns-algo-badge').innerText();
      assert(badgeTxt.toLowerCase().includes(spec.drawerPrefix.toLowerCase()), `${spec.id}: unexpected badge "${badgeTxt}"`);

      // Click first Funnel quick-pill if present -> mutates form state cleanly
      const firstPill = tab.locator('#cns-algo-drawer .cns-step-card .cns-quick-pill').first();
      if (await firstPill.count()) {
        await firstPill.click();
        await tab.waitForTimeout(150);
      }

      // Switch to Matrix tab -> Choose entity updates form & marks card active
      await tab.locator('#cns-algo-drawer [data-algo-tab="matrix"]').click();
      await tab.waitForSelector('#cns-algo-drawer .cns-matrix-card', { timeout: 5000 });
      const chooseBtn = tab.locator('#cns-algo-drawer .cns-matrix-card .cns-choose-entity').first();
      await chooseBtn.click();
      await tab.waitForTimeout(150);
      assert(await tab.locator('#cns-algo-drawer .cns-matrix-card.is-selected').count() >= 1, `${spec.id}: Matrix card did not become selected`);

      // Open embedded Atlas Plates via View plates (N) -> and return cleanly
      const platePill = tab.locator('#cns-algo-drawer .cns-plate-pill').first();
      assert(await platePill.count() >= 1, `${spec.id}: expected View plates (N) pill in Matrix`);
      await platePill.click();
      await tab.waitForSelector('#cns-algo-drawer .cns-embedded-atlas .ref-figure', { timeout: 5000 });
      await tab.locator('#cns-algo-drawer .cns-atlas-back').click();
      await tab.waitForSelector('#cns-algo-drawer .cns-matrix-card', { timeout: 5000 });

      // Queue Hold if available -> sets part on hold with pending stains/reasons
      const holdBtn = tab.locator('#btn-cns-queue-hold');
      if (await holdBtn.count()) {
        await holdBtn.click();
        await tab.waitForTimeout(200);
        assert(await tab.locator('.part-hold-bar').isVisible(), `${spec.id}: Queue Hold did not activate .part-hold-bar`);
      }

      // Escape closes drawer and restores Live Report
      await tab.keyboard.press('Escape');
      await tab.waitForSelector('#cns-algo-drawer[hidden]', { state: 'hidden', timeout: 5000 });
      assert(await tab.locator('#report-blocks .block').first().isVisible(), `${spec.id}: Live Report did not return on Escape`);
    }

    const fatalTabErrors = tabErrors.filter((t) => !/favicon|gapi|accounts\.google|net::ERR/i.test(t));
    assert(fatalTabErrors.length === 0, `Wave-2 subspecialty algorithm drawers console errors: ${fatalTabErrors.join(' | ')}`);
    return 'All 7 Wave-2 Layout-B drawers verified (Dermatopathology/DIF, Liver Mass CUP, Peritoneal IMIG/PSOGI, SLN/Nodal CUP, Bone WHO 5e, Salivary Ca WHO 5e, Salivary Benign/Triage)';
  } finally {
    await ctx.close();
  }
});

await check('Layout-B Slide-over Cytopathology & FNA Algorithmic Drawers Wave 3: Thyroid (Bethesda 2023), Salivary (Milan 2023), Breast (IAC Yokohama), Pancreaticobiliary (WHO 2023), Lymph Node (Sydney), Urine (Paris 2.0), Effusion (TIS/IMIG), and Respiratory (PSC)', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const tab = await ctx.newPage();
  const tabErrors = [];
  tab.on('pageerror', (e) => tabErrors.push(e.message));
  tab.on('console', (m) => { if (m.type() === 'error') tabErrors.push(m.text()); });

  try {
    await tab.goto(`http://localhost:${PORT}/index.html`);
    await tab.waitForSelector('#report-blocks .block', { timeout: 15000 });

    for (const spec of [
      { id: 'thyroid_fna', badge: 'Bethesda 2023 Thyroid FNA', drawerPrefix: 'Bethesda 2023' },
      { id: 'salivary_fna', badge: 'Milan 2nd Ed. Salivary FNA', drawerPrefix: 'Milan' },
      { id: 'breast_fna', badge: 'IAC Yokohama Breast FNA', drawerPrefix: 'Yokohama' },
      { id: 'pancreas_biliary_fna', badge: 'WHO 2023 Pancreaticobiliary FNA', drawerPrefix: 'Pancreaticobiliary' },
      { id: 'lymph_node_fna', badge: 'WHO / Sydney Lymph Node FNA', drawerPrefix: 'Sydney' },
      { id: 'urine_cytology', badge: 'Paris System 2.0 Urine', drawerPrefix: 'Paris System 2.0' },
      { id: 'effusion_cytology', badge: 'TIS Serous Fluid & IMIG/CUP', drawerPrefix: 'TIS Serous Fluid' },
      { id: 'respiratory_cytology', badge: 'WHO / PSC Respiratory Cytology', drawerPrefix: 'Respiratory Cytology' },
    ]) {
      await tab.locator('select.part-template').first().selectOption(spec.id);
      const algoBtn = tab.locator(`#btn-part-algorithm[title*="${spec.badge}"]`);
      await algoBtn.waitFor({ state: 'visible', timeout: 10000 });
      assert(await tab.locator('#cns-algo-drawer').isHidden(), `${spec.id}: drawer must start closed so Live Report is visible`);
      assert(await tab.locator('.cns-algo-strip').isVisible(), `${spec.id}: top .cns-algo-strip missing`);

      // Open drawer via Algorithm button -> docks over #report while #part-panel stays stationary & visible
      await algoBtn.click();
      await tab.waitForSelector('#cns-algo-drawer:not([hidden]) .cns-step-card', { timeout: 5000 });
      assert(await tab.locator('#report.is-cns-drawer-open').count() === 1, `${spec.id}: #report missing is-cns-drawer-open`);
      assert(await tab.locator('#part-panel').isVisible(), `${spec.id}: middle Histology form must stay visible alongside Layout-B drawer`);
      const badgeTxt = await tab.locator('#cns-algo-drawer .cns-algo-badge').innerText();
      assert(badgeTxt.toLowerCase().includes(spec.drawerPrefix.toLowerCase()), `${spec.id}: unexpected badge "${badgeTxt}"`);

      // Click first Funnel quick-pill if present -> mutates form state cleanly
      const firstPill = tab.locator('#cns-algo-drawer .cns-step-card .cns-quick-pill').first();
      if (await firstPill.count()) {
        await firstPill.click();
        await tab.waitForTimeout(150);
      }

      // Switch to Matrix tab -> Choose entity updates form & marks card active
      await tab.locator('#cns-algo-drawer [data-algo-tab="matrix"]').click();
      await tab.waitForSelector('#cns-algo-drawer .cns-matrix-card', { timeout: 5000 });
      const chooseBtn = tab.locator('#cns-algo-drawer .cns-matrix-card .cns-choose-entity').first();
      await chooseBtn.click();
      await tab.waitForTimeout(150);
      assert(await tab.locator('#cns-algo-drawer .cns-matrix-card.is-selected').count() >= 1, `${spec.id}: Matrix card did not become selected`);

      // Open embedded Atlas Plates via View plates (N) -> and return cleanly
      const platePill = tab.locator('#cns-algo-drawer .cns-plate-pill').first();
      assert(await platePill.count() >= 1, `${spec.id}: expected View plates (N) pill in Matrix`);
      await platePill.click();
      await tab.waitForSelector('#cns-algo-drawer .cns-embedded-atlas .ref-figure', { timeout: 5000 });
      await tab.locator('#cns-algo-drawer .cns-atlas-back').click();
      await tab.waitForSelector('#cns-algo-drawer .cns-matrix-card', { timeout: 5000 });

      // Queue Hold if available -> sets part on hold with pending stains/reasons
      const holdBtn = tab.locator('#btn-cns-queue-hold');
      if (await holdBtn.count()) {
        await holdBtn.click();
        await tab.waitForTimeout(200);
        assert(await tab.locator('.part-hold-bar').isVisible(), `${spec.id}: Queue Hold did not activate .part-hold-bar`);
      }

      // Escape closes drawer and restores Live Report (and single-paragraph cytology microscopy stays clean)
      await tab.keyboard.press('Escape');
      await tab.waitForSelector('#cns-algo-drawer[hidden]', { state: 'hidden', timeout: 5000 });
      assert(await tab.locator('#report-blocks .block').first().isVisible(), `${spec.id}: Live Report did not return on Escape`);
    }

    const fatalTabErrors = tabErrors.filter((t) => !/favicon|gapi|accounts\.google|net::ERR/i.test(t));
    assert(fatalTabErrors.length === 0, `Wave-3 cytopathology algorithm drawers console errors: ${fatalTabErrors.join(' | ')}`);
    return 'All 8 Wave-3 FNA & Cytopathology Layout-B drawers verified (Thyroid Bethesda 2023, Salivary Milan 2023, Breast IAC Yokohama, Pancreaticobiliary WHO 2023, Lymph Node Sydney, Urine Paris 2.0, Effusion TIS/IMIG, Respiratory PSC)';
  } finally {
    await ctx.close();
  }
});

await check('renal_mass_biopsy: intake routing, GUPS oncocytic wording & warning, Atlas drawer, and Layout-B Algorithm drawer', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, serviceWorkers: 'block' });
  const tab = await ctx.newPage();
  const tabErrors = [];
  tab.on('pageerror', (e) => tabErrors.push(e.message));
  tab.on('console', (m) => { if (m.type() === 'error') tabErrors.push(m.text()); });

  try {
    await tab.goto(`http://localhost:${PORT}/index.html`);
    await tab.waitForSelector('#report-blocks .block', { timeout: 15000 });

    // 1. Intake routing: "Left kidney, lower pole mass, core biopsy" routes to renal_mass_biopsy
    const specBox = tab.locator('#meta-specimen');
    await specBox.click();
    await specBox.fill('');
    await specBox.type('Left kidney, lower pole mass, core biopsy', { delay: 2 });
    await tab.waitForSelector('#intake-preview table tr', { timeout: 5000 });
    const accept = (d) => d.accept();
    tab.on('dialog', accept);
    await tab.click('#btn-build-parts');
    await tab.waitForTimeout(400);
    tab.off('dialog', accept);
    const routed = await tab.locator('select.part-template').first().inputValue();
    assert(routed === 'renal_mass_biopsy', `expected renal_mass_biopsy route, got ${routed}`);

    // 2. Conservative GUPS oncocytic default vs definitive oncocytoma Checks warning
    const dxSel = tab.locator('#f-A-dx');
    await dxSel.waitFor({ state: 'visible', timeout: 5000 });
    await dxSel.selectOption('Low-grade oncocytic renal neoplasm, favour renal oncocytoma');
    await tab.waitForTimeout(200);
    const repCons = await tab.locator('#report-blocks').innerText();
    assert(/LOW-GRADE ONCOCYTIC RENAL NEOPLASM, FAVOUR RENAL ONCOCYTOMA/i.test(repCons), `missing GUPS conservative wording in report: ${repCons.slice(0, 300)}`);
    await dxSel.selectOption('Renal oncocytoma (definitive)');
    await tab.waitForTimeout(250);
    const repDef = await tab.locator('#report-blocks').innerText();
    assert(/RENAL ONCOCYTOMA/i.test(repDef), 'missing definitive oncocytoma wording in report');

    // 3. Reference Atlas drawer opens cleanly with open-licence plates
    await tab.locator('.field[data-field="dx"] .ref-toggle').first().click();
    await tab.waitForSelector('#ref-drawer[data-active-field="dx"] .ref-panel img', { timeout: 5000 });
    const pics = tab.locator('#ref-drawer[data-active-field="dx"] .ref-panel img');
    await pics.first().scrollIntoViewIfNeeded();
    await tab.waitForFunction(() => [...document.querySelectorAll('#ref-drawer[data-active-field="dx"] .ref-panel img')].some((i) => i.complete && i.naturalWidth > 0), null, { timeout: 8000 });
    await tab.keyboard.press('Escape');
    await tab.waitForSelector('#ref-drawer[hidden]', { state: 'hidden', timeout: 5000 });

    // 4. Layout-B Algorithm Drawer: closed by default, Funnel -> Matrix -> Choose entity -> Queue Hold -> Escape
    const algoBtn = tab.locator('#btn-part-algorithm[title*="WHO 5e / GUPS Renal Mass Biopsy"]');
    await algoBtn.waitFor({ state: 'visible', timeout: 10000 });
    assert(await tab.locator('#cns-algo-drawer').isHidden(), 'renal_mass_biopsy: drawer must start closed');
    await algoBtn.click();
    await tab.waitForSelector('#cns-algo-drawer:not([hidden]) .cns-step-card', { timeout: 5000 });
    assert(await tab.locator('#report.is-cns-drawer-open').count() === 1, 'renal_mass_biopsy: #report missing is-cns-drawer-open');
    await tab.locator('#cns-algo-drawer [data-algo-tab="matrix"]').click();
    await tab.waitForSelector('#cns-algo-drawer .cns-matrix-card', { timeout: 5000 });
    await tab.locator('#cns-algo-drawer .cns-matrix-card .cns-choose-entity').first().click();
    await tab.waitForTimeout(150);
    assert(await tab.locator('#cns-algo-drawer .cns-matrix-card.is-selected').count() >= 1, 'renal_mass_biopsy: Matrix card did not become selected');
    const holdBtn = tab.locator('#btn-cns-queue-hold');
    if (await holdBtn.count()) {
      await holdBtn.click();
      await tab.waitForTimeout(200);
      assert(await tab.locator('.part-hold-bar').isVisible(), 'renal_mass_biopsy: Queue Hold did not activate .part-hold-bar');
    }
    await tab.keyboard.press('Escape');
    await tab.waitForSelector('#cns-algo-drawer[hidden]', { state: 'hidden', timeout: 5000 });
    assert(await tab.locator('#report-blocks .block').first().isVisible(), 'renal_mass_biopsy: Live Report did not return on Escape');

    const fatalTabErrors = tabErrors.filter((t) => !/favicon|gapi|accounts\.google|net::ERR/i.test(t));
    assert(fatalTabErrors.length === 0, `renal_mass_biopsy console errors: ${fatalTabErrors.join(' | ')}`);
    return 'renal_mass_biopsy intake routing, GUPS wording, Atlas drawer, and Layout-B Algorithm drawer verified';
  } finally {
    await ctx.close();
  }
});

await check('manual Micro/Dx edits never leak into a new case across Save & new, Sign & new, LIS capture, missing accession, Replace parts, and template switch', async () => {
  const ACCOUNT = 'qa.editleak@example.org';
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, OPTIONS' };
  const STUB = { id: 'qa-file', trashed: false, mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true }, files: [{ id: 'qa-file', name: 'qa' }], values: [], user: { emailAddress: ACCOUNT }, email: ACCOUNT };
  const rows = [];
  const docs = {};
  const errors = [];
  const json = (status, data) => ({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(data) });
  const sheetCall = (req, path, u) => {
    const range = path.replace(/^\/v4\/spreadsheets\/[^/]+\/values/, '');
    if (range === ':batchGet') {
      if (u.searchParams.get('majorDimension') === 'ROWS') {
        return json(200, { valueRanges: [{ values: rows.map((r) => r.slice(0, 7)) }, { values: rows.map((r) => r.slice(8, 11)) }] });
      }
      return json(200, { valueRanges: [{ values: [rows.map((r) => r[0])] }, { values: [rows.map((r) => r[6] || '')] }] });
    }
    if (range === '/A1:K1:append') {
      rows.push(JSON.parse(req.postData()).values[0]);
      return json(200, { updates: { updatedRange: `Sheet1!A${rows.length + 1}:K${rows.length + 1}` } });
    }
    let m = /^\/A(\d+):K(\d+)$/.exec(range);
    if (m && req.method() === 'PUT') { rows[m[1] - 2] = JSON.parse(req.postData()).values[0]; return json(200, {}); }
    if (m) return json(200, { values: rows[m[1] - 2] ? [rows[m[1] - 2]] : undefined });
    m = /^\/A(\d+)$/.exec(range);
    if (m) return json(200, { values: rows[m[1] - 2] ? [[rows[m[1] - 2][0]]] : undefined });
    if (range === '/A2:G') return json(200, { values: rows.map((r) => r.slice(0, 7)) });
    if (range.startsWith('/A1:K1')) return json(200, {});
    return json(200, {});
  };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  const tab = await ctx.newPage();
  const editBlock = async (key, text, { commit = true } = {}) => {
    const blk = tab.locator(`#report-blocks .block[data-block-key="${key}"]`);
    await blk.locator('button', { hasText: 'Edit' }).click();
    const ta = blk.locator('textarea.block-editor');
    await ta.waitFor({ state: 'visible', timeout: 4000 });
    await ta.fill(text);
    if (commit) {
      await blk.locator('button', { hasText: 'Done' }).click();
      await tab.waitForSelector(`#report-blocks .block[data-block-key="${key}"].edited`, { timeout: 4000 });
    }
  };
  const assertCleanReport = async (label, ...forbidden) => {
    const editedCount = await tab.locator('#report-blocks .block.edited').count();
    assert(editedCount === 0, `${label}: expected 0 .block.edited, got ${editedCount}`);
    const revertHidden = await tab.locator('#btn-revert-edits').isHidden();
    assert(revertHidden, `${label}: expected #btn-revert-edits to be hidden`);
    const text = await tab.locator('#report-blocks').innerText();
    for (const s of forbidden) {
      assert(!text.includes(s), `${label}: stale edit "${s}" leaked into report`);
    }
  };

  try {
    tab.on('pageerror', (e) => errors.push(String(e)));
    tab.on('dialog', (d) => d.accept());
    await tab.route('http://localhost:3000/**', async (route) => {
      let p = decodeURIComponent(new URL(route.request().url()).pathname);
      if (p === '/') p = '/index.html';
      const file = join(ROOT, normalize(p).replace(/^(\.\.[/\\])+/, ''));
      const data = await readFile(file).catch(() => null);
      await route.fulfill(data ? { status: 200, contentType: MIME[extname(file)] || 'application/octet-stream', body: data } : { status: 404, body: 'not found' });
    });
    await tab.route((url) => url.protocol === 'https:', (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (!/(^|\.)googleapis\.com$/.test(u.hostname)) return route.fulfill({ status: 404, body: '' });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      const path = decodeURIComponent(u.pathname);
      if (u.hostname === 'sheets.googleapis.com') return route.fulfill(sheetCall(req, path, u));
      if (path === '/upload/drive/v3/files' && req.method() === 'POST') {
        const id = `QA-EDIT-DOC-${Object.keys(docs).length + 1}`;
        docs[id] = req.postData();
        return route.fulfill(json(200, { id }));
      }
      const m = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(path);
      if (m && req.method() === 'PATCH') { docs[m[1]] = req.postData(); return route.fulfill(json(200, { id: m[1] })); }
      return route.fulfill(json(200, STUB));
    });
    await tab.addInitScript((email) => {
      if (sessionStorage.getItem('qa.planted')) return;
      sessionStorage.setItem('qa.planted', '1');
      sessionStorage.setItem('signout.token.v1', JSON.stringify({ access_token: 'qa', expires_at: Date.now() + 3600e3, email }));
    }, ACCOUNT);

    await tab.goto('http://localhost:3000/index.html', { waitUntil: 'networkidle' });
    await tab.waitForSelector('#report-blocks .block[data-block-key="microscopy"]', { timeout: 15000 });

    // 1. Committed Micro & Dx edits -> Save & new -> saved JSON keeps edits, new case is completely clean.
    await tab.fill('#meta-accession', 'S2609101');
    await editBlock('microscopy', 'CUSTOM MICRO EDIT ONE');
    await editBlock('diagnosis', 'CUSTOM DX EDIT ONE');
    await tab.click('#btn-save-new');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Saved S2609101'), null, { timeout: 8000 });
    const row1 = rows.find((r) => r[0] === 'S2609101');
    const saved1 = JSON.parse(row1[7]);
    assert(saved1.edits?.microscopy === 'CUSTOM MICRO EDIT ONE' && saved1.edits?.diagnosis === 'CUSTOM DX EDIT ONE', 'Save & new did not persist edits in Drive JSON');
    await assertCleanReport('Save & new', 'CUSTOM MICRO EDIT ONE', 'CUSTOM DX EDIT ONE');

    // 2. Open (uncommitted) Micro edit -> Sign & new -> commits & saves open edit, then starts clean new case.
    await tab.fill('#meta-accession', 'S2609102');
    await editBlock('microscopy', 'OPEN MICRO EDIT TWO', { commit: false });
    await tab.click('#btn-sign-new');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Signed & saved S2609102'), null, { timeout: 8000 });
    const row2 = rows.find((r) => r[0] === 'S2609102');
    const saved2 = JSON.parse(row2[7]);
    assert(saved2.edits?.microscopy === 'OPEN MICRO EDIT TWO', `Sign & new did not commit & save open block edit: ${JSON.stringify(saved2.edits)}`);
    await assertCleanReport('Sign & new (open editor)', 'OPEN MICRO EDIT TWO');

    // 3. Saved edited case -> Capture from LIS for a different accession -> clears old edits & starts fresh case.
    await tab.fill('#meta-accession', 'S2609103');
    await editBlock('microscopy', 'SAVED MICRO EDIT THREE');
    await editBlock('diagnosis', 'SAVED DX EDIT THREE');
    await tab.click('#btn-save');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Saved S2609103'), null, { timeout: 8000 });
    await tab.evaluate(() => navigator.clipboard.writeText('<<<ACCESSION>>>\nS26-09104\n\n<<<SPECIMEN>>>\n(A) Colon, sigmoid, biopsy'));
    await tab.click('#btn-lis-capture');
    await tab.waitForFunction(() => document.querySelector('#meta-accession')?.value === 'S2609104', null, { timeout: 8000 });
    await assertCleanReport('Capture from LIS', 'SAVED MICRO EDIT THREE', 'SAVED DX EDIT THREE');

    // 4. Saved edited case -> type a new non-existent accession + Enter -> starts clean case with new accession.
    await tab.fill('#meta-accession', 'S2609105');
    await editBlock('microscopy', 'SAVED MICRO EDIT FIVE');
    await editBlock('diagnosis', 'SAVED DX EDIT FIVE');
    await tab.click('#btn-save');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('Saved S2609105'), null, { timeout: 8000 });
    await tab.fill('#meta-accession', 'S2609199');
    await tab.press('#meta-accession', 'Enter');
    await tab.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('new case started'), null, { timeout: 8000 });
    assert((await tab.locator('#meta-accession').inputValue()) === 'S2609199', 'missing accession lookup did not keep S2609199');
    await assertCleanReport('Missing accession lookup', 'SAVED MICRO EDIT FIVE', 'SAVED DX EDIT FIVE');

    // 5. Edited case -> paste new specimen -> Replace parts -> clears old Micro/Dx edits.
    await editBlock('microscopy', 'PRE-REPLACE MICRO');
    await editBlock('diagnosis', 'PRE-REPLACE DX');
    const specBox = tab.locator('#meta-specimen');
    await specBox.click();
    await specBox.fill('');
    await specBox.type('(A) Stomach, antrum, biopsy', { delay: 2 });
    await tab.waitForSelector('#btn-build-parts', { timeout: 5000 });
    await tab.click('#btn-build-parts');
    await tab.waitForTimeout(300);
    await assertCleanReport('Replace parts', 'PRE-REPLACE MICRO', 'PRE-REPLACE DX');

    // 6. Single-part edited case -> switch template via select.part-template -> clears old Micro/Dx edits.
    await editBlock('microscopy', 'PRE-SWITCH MICRO');
    await editBlock('diagnosis', 'PRE-SWITCH DX');
    await tab.locator('select.part-template').first().selectOption('colonic_polyp');
    await tab.waitForTimeout(300);
    await assertCleanReport('Single-part template switch', 'PRE-SWITCH MICRO', 'PRE-SWITCH DX');

    assert(errors.length === 0, `page errors: ${errors.join(' | ')}`);
    return 'All 6 edit-isolation flows verified (Save & new, open-editor Sign & new, LIS capture, missing accession, Replace parts, template switch)';
  } finally {
    await tab.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  }
});

await check('melanocytic_excision: intake routing, WHO 5e dysplastic/MIS & IHC wording, Atlas drawer, and UPGRADE_TO melanoma', async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 }, serviceWorkers: 'block' });
  const tab = await ctx.newPage();
  const tabErrors = [];
  tab.on('pageerror', (e) => tabErrors.push(e.message));
  tab.on('console', (m) => { if (m.type() === 'error') tabErrors.push(m.text()); });

  try {
    await tab.goto(`http://localhost:${PORT}/index.html`);
    await tab.waitForSelector('#report-blocks .block', { timeout: 15000 });

    // 1. Intake routing: "Right back dysplastic naevus, excision" -> melanocytic_excision
    const specBox = tab.locator('#meta-specimen');
    await specBox.click();
    await specBox.fill('');
    await specBox.type('Right back dysplastic naevus, excision', { delay: 2 });
    await tab.waitForSelector('#intake-preview table tr', { timeout: 5000 });
    const accept = (d) => d.accept();
    tab.on('dialog', accept);
    await tab.click('#btn-build-parts');
    await tab.waitForTimeout(400);
    tab.off('dialog', accept);
    const routed = await tab.locator('select.part-template').first().inputValue();
    assert(routed === 'melanocytic_excision', `expected melanocytic_excision route, got ${routed}`);
    assert((await tab.inputValue('#f-A-specimenName')) === 'right back', `expected specimenName "right back", got "${await tab.inputValue('#f-A-specimenName')}"`);

    // 2. WHO 5e MIS diagnosis + QMH IHC wording
    const dxSel = tab.locator('#f-A-diagnosis');
    await dxSel.waitFor({ state: 'visible', timeout: 5000 });
    await dxSel.selectOption('Melanoma in situ, lentigo maligna type');
    await tab.locator('#f-A-ihcDone').check();
    await tab.waitForTimeout(200);
    const prameChip = tab.locator('.chips[data-field="ihcPrame"] .chip', { hasText: 'Diffuse strong nuclear positivity (4+)' });
    if (await prameChip.count()) await prameChip.first().click();
    else await tab.locator('#f-A-ihcPrame').selectOption('Diffuse strong nuclear positivity (4+)');
    await tab.waitForTimeout(250);
    const repMis = await tab.locator('#report-blocks').innerText();
    assert(/MELANOMA IN SITU, LENTIGO MALIGNA TYPE/i.test(repMis), `missing MIS LM dx: ${repMis.slice(0, 300)}`);
    assert(/PRAME: diffuse strong nuclear positivity/i.test(repMis), `missing PRAME IHC: ${repMis.slice(0, 600)}`);

    // 3. Reference Atlas drawer opens cleanly with open-licence plates
    await tab.locator('.field[data-field="diagnosis"] .ref-toggle').first().click();
    await tab.waitForSelector('#ref-drawer[data-active-field="diagnosis"] .ref-panel img', { timeout: 5000 });
    await tab.waitForFunction(() => [...document.querySelectorAll('#ref-drawer[data-active-field="diagnosis"] .ref-panel img')].some((i) => i.complete && i.naturalWidth > 0), null, { timeout: 8000 });
    await tab.keyboard.press('Escape');
    await tab.waitForSelector('#ref-drawer[hidden]', { state: 'hidden', timeout: 5000 });

    // 4. UPGRADE_TO -> melanoma hand-off
    const up = tab.locator('button', { hasText: 'Upgrade to Melanoma excision synoptic' }).first();
    assert(await up.count(), 'Upgrade to Melanoma excision synoptic button missing for MIS LM');
    await up.click();
    await tab.waitForTimeout(800);
    const upgraded = await tab.locator('select.part-template').first().inputValue();
    assert(upgraded === 'melanoma', `expected melanoma after upgrade, got ${upgraded}`);
    const repMel = await tab.locator('#report-blocks').innerText();
    assert(/MELANOMA IN SITU/i.test(repMel) && /PRAME/i.test(repMel), 'upgraded melanoma report missing histType/ihcText');

    assert(tabErrors.length === 0, `page errors: ${tabErrors.join(' | ')}`);
    return 'melanocytic_excision intake routing, right back site, MIS/PRAME wording, Atlas drawer, and UPGRADE_TO -> melanoma verified';
  } finally {
    await ctx.close();
  }
});

await check('no console error accumulated across the whole run', async () => {
  const fatal = consoleErrors.filter((t) => !/favicon|gapi|accounts\.google|net::ERR/i.test(t));
  assert(fatal.length === 0, `${fatal.length} console errors:\n` + fatal.slice(0, 5).join('\n'));
  return `${consoleErrors.length} ignored (network/Google SDK only)`;
});

// ---------------------------------------------------------------------------------
const failed = results.filter((r) => !r.ok);
process.stdout.write('----------\n');
process.stdout.write(`${results.length - failed.length}/${results.length} checks passed\n`);
if (SHOTS) process.stdout.write('screenshots in analysis/qa/\n');

if (!KEEP) {
  await browser.close();
  server.close();
}
process.stdout.write('\n');
process.exit(failed.length ? 1 : 0);
