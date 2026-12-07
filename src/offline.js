// The page's side of the offline copy (docs/specs/speed.md, Phase 79): registers sw.js on the built
// site, asks it to store the rest of the app in the background, checks for a release every hour
// and hands over to one at a natural break (New case, Save & new). A source checkout, the tests and
// `npm run qa` never register it: only a build stamps the release id this reads.

import { buildId } from './registry.js';

let registration = null;
let stale = false; // another tab handed over to a newer release; this one reloads at its next break

const idle = (fn) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 5000 }) : setTimeout(fn, 1500));

/**
 * The browser's service workers, or null. In a sandboxed frame (a deploy preview) merely reading
 * navigator.serviceWorker throws, so every read goes through here and the app starts without the copy.
 */
function workers() {
  try { return navigator.serviceWorker || null; } catch { return null; }
}

/** Does the offline copy already answer this tab? */
export function offlineRunning() {
  return !!workers()?.controller;
}

/** Turned off in this browser with ?nosw (back on with ?sw; the start-up script in index.html sets it). */
function turnedOff() {
  try { return window.localStorage.getItem('signout.nosw') === '1'; } catch { return false; }
}

/** Is the offline copy wanted here? A built site on a secure origin, a browser with service workers, not turned off. */
export function offlineSupported(loc = window.location) {
  return !!buildId() && !!workers() && window.isSecureContext && !turnedOff() && !new URLSearchParams(loc.search).has('nosw');
}

/** Turned off: clear away anything a worker in another tab stored since. */
async function clearAway() {
  try {
    await Promise.all((await workers().getRegistrations()).map((r) => r.unregister()));
    if (window.caches) await window.caches.delete('signout-files');
  } catch { /* nothing to clear */ }
}

/** Register the worker and warm the cache once it is in charge. Never throws; the app works without it. */
export async function startOffline() {
  if (buildId() && workers() && turnedOff()) return clearAway();
  if (!offlineSupported()) return;
  const sw = workers();
  const hadController = !!sw.controller;
  try {
    registration = await sw.register('sw.js', { updateViaCache: 'none' });
  } catch {
    // Offline, the check for a newer sw.js fails but the copy already here still runs the tab;
    // a sandboxed preview frame or private browsing has none and carries on from the network.
    registration = await sw.getRegistration().catch(() => null) || null;
    if (!registration) return;
  }
  sw.addEventListener('controllerchange', () => { if (hadController) stale = true; });
  const warm = () => idle(() => sw.controller?.postMessage({ type: 'warm' }));
  if (sw.controller) warm();
  else sw.addEventListener('controllerchange', warm, { once: true });
  setInterval(() => { registration?.update().catch(() => {}); }, 60 * 60 * 1000);
}

/** A newer release is ready for this tab: the next break should load it. */
export function releaseReady() {
  return stale || !!registration?.waiting;
}

/**
 * Put the waiting release in charge (of every tab of the app; the others reload at their own next
 * break). Resolves once it is, or after 3 seconds; the caller then reloads or leaves for Google.
 */
export async function handOver() {
  const waiting = registration?.waiting;
  if (!waiting) return;
  await new Promise((resolve) => {
    const done = setTimeout(resolve, 3000);
    workers().addEventListener('controllerchange', () => { clearTimeout(done); resolve(); }, { once: true });
    waiting.postMessage({ type: 'activate' });
  });
}

const RECOVER_KEY = 'signout.sw.recover.v1';
const RECOVER_COOLDOWN_MS = 60 * 1000;
let recovering = null;

/** Pure loop-guard check (exported for unit tests): allow at most one automatic reload per build id per minute. */
export function canAttemptReleaseRecovery(currentBuild, rawRecord, now = Date.now()) {
  if (!currentBuild) return false;
  try {
    const prev = rawRecord ? (typeof rawRecord === 'string' ? JSON.parse(rawRecord) : rawRecord) : null;
    if (prev && prev.build === currentBuild && Number.isFinite(prev.at) && now - prev.at < RECOVER_COOLDOWN_MS) {
      return false;
    }
  } catch { /* ignore malformed session entry */ }
  return true;
}

function waitForInstalled(reg, timeoutMs = 4000) {
  if (reg?.waiting) return Promise.resolve(true);
  const installing = reg?.installing;
  if (!installing) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(!!reg.waiting), timeoutMs);
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' || reg.waiting) {
        clearTimeout(timer);
        resolve(true);
      } else if (installing.state === 'redundant') {
        clearTimeout(timer);
        resolve(false);
      }
    });
  });
}

/**
 * When a versioned schema, generator, or lazy chunk fails to load on a built site (e.g. a new
 * GitHub Pages deploy deleted old esbuild chunks before background warm-up stored them), check
 * whether a newer release is waiting or live on the origin, preserve the draft, hand over, and
 * reload once. Returns false when offline, in a source checkout, or already attempted for this build.
 */
export function recoverFromStaleRelease({ beforeReload } = {}) {
  const current = buildId();
  if (!current) return Promise.resolve(false);
  if (typeof navigator !== 'undefined' && navigator.onLine === false && !releaseReady()) return Promise.resolve(false);
  if (recovering) return recovering;

  recovering = (async () => {
    let raw = null;
    try { raw = window.sessionStorage.getItem(RECOVER_KEY); } catch { /* ignore */ }
    if (!canAttemptReleaseRecovery(current, raw)) return false;

    const sw = workers();
    if (sw && !turnedOff()) {
      const reg = registration || await sw.getRegistration().catch(() => null);
      if (reg) registration = reg;
      if (!releaseReady() && reg) {
        await reg.update().catch(() => {});
        await waitForInstalled(reg);
      }
      if (releaseReady()) {
        try { window.sessionStorage.setItem(RECOVER_KEY, JSON.stringify({ build: current, at: Date.now() })); } catch { /* ignore */ }
        try { beforeReload?.(); } catch { /* ignore */ }
        await handOver();
        window.location.reload();
        return new Promise(() => {});
      }
    }

    // Fallback when no Service Worker controls this tab (?nosw or first open before SW claimed):
    // probe index.html with no-store to see if the host already moved to a newer build id.
    try {
      const res = await fetch(new URL('index.html', document.baseURI), { cache: 'no-store' });
      if (res.ok) {
        const html = await res.text();
        const remoteBuild = /\bdata-build="([^"]+)"/.exec(html)?.[1] || '';
        if (remoteBuild && remoteBuild !== current) {
          try { window.sessionStorage.setItem(RECOVER_KEY, JSON.stringify({ build: current, at: Date.now() })); } catch { /* ignore */ }
          try { beforeReload?.(); } catch { /* ignore */ }
          window.location.reload();
          return new Promise(() => {});
        }
      }
    } catch { /* offline or unreachable */ }

    return false;
  })().finally(() => { recovering = null; });

  return recovering;
}

