// Google OAuth 2.0 implicit (redirect) flow for a browser-only app. No secrets: the OAuth client
// is a public web client restricted by origin and redirect URI.
//
// Why redirect rather than the Google Identity Services pop-up: the pplx.app host sends
// Cross-Origin-Opener-Policy: same-origin, which cuts the link between the page and any pop-up it
// opens, so GIS reports "Popup window closed" every time. A full-page round trip to Google works
// regardless of that header. The case being edited is cached in sessionStorage before we leave and
// restored when Google sends us back; the interrupted action (save / open) is resumed automatically.

import { scopesFor } from './config.js';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const TOKEN_KEY = 'signout.token.v1';     // sessionStorage: { access_token, expires_at, email }
const PENDING_KEY = 'signout.pending.v1'; // sessionStorage: action name to resume after redirect

let token = readToken();
let activeAction = 'signin';
// The address named to Google on the next round trip (login_hint), so a renewal or a re-auth goes
// straight back to the same account instead of through the account chooser. Kept when a token is
// dropped on a 401, forgotten on Sign out.
let hint = token?.email || '';
// A sign-in with less than this left is renewed at the next natural break (New case, Save & new)
// rather than in the middle of the save after it (docs/specs/speed.md, Phase 79).
const RENEW_WITHIN = 10 * 60 * 1000;

function readToken() {
  try { return JSON.parse(sessionStorage.getItem(TOKEN_KEY)) || null; } catch { return null; }
}
function writeToken(t) {
  token = t;
  if (t?.email) hint = t.email;
  try { t ? sessionStorage.setItem(TOKEN_KEY, JSON.stringify(t)) : sessionStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ }
}

export function isSignedIn() {
  return !!token && token.expires_at > Date.now() + 30_000;
}

export function currentUser() { return token?.email || null; }

/** Name the user-visible action in progress so a mid-flight re-auth can resume it. */
export function setActiveAction(name) { activeAction = name || 'signin'; }

/** Where Google sends the browser back: this page, without query or hash. */
export function redirectUri(loc = window.location) {
  // Always the directory the app lives in, with a trailing slash and no file name, query or hash,
  // so it matches the single registered redirect URI whether the page was opened as
  // "/", "/index.html" or "/?something".
  const dir = loc.pathname.replace(/[^/]*$/, '') || '/';
  return `${loc.origin}${dir}`;
}

/** Pure: build the authorisation URL. Exported for tests. */
export function buildAuthUrl(config, { redirect, action = 'signin', now = Date.now(), loginHint = '' } = {}) {
  const p = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirect,
    response_type: 'token',
    scope: scopesFor(config),
    include_granted_scopes: 'true',
    state: `${action}:${now.toString(36)}`
  });
  // developers.google.com/identity/protocols/oauth2/javascript-implicit-flow: login_hint selects
  // the matching signed-in Google session, so the account chooser is skipped.
  if (loginHint) p.set('login_hint', loginHint);
  return `${AUTH_URL}?${p}`;
}

/** Pure: parse the fragment Google appends on return. Exported for tests. */
export function parseAuthHash(hash, now = Date.now()) {
  const h = (hash || '').replace(/^#/, '');
  if (!h) return null;
  const q = new URLSearchParams(h);
  if (!q.has('access_token') && !q.has('error')) return null;
  const action = (q.get('state') || '').split(':')[0] || 'signin';
  if (q.get('error')) return { error: q.get('error'), action };
  const ttl = Number(q.get('expires_in') || 3600);
  return {
    action,
    token: { access_token: q.get('access_token'), expires_at: now + (ttl - 60) * 1000, email: null }
  };
}

/**
 * Call once at boot. If Google just redirected back here, store the token, clean the URL and
 * return `{ action }` (or `{ error, action }`) so the caller can resume what the user was doing.
 */
export function consumeRedirect() {
  const parsed = parseAuthHash(window.location.hash);
  if (!parsed) return null;
  if (parsed.token) writeToken(parsed.token);
  try { sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
  try { history.replaceState(null, '', redirectUri()); } catch { /* ignore */ }
  return parsed;
}

function redirectToGoogle(config, action) {
  try { sessionStorage.setItem(PENDING_KEY, action); } catch { /* ignore */ }
  document.dispatchEvent(new CustomEvent('signout:redirect'));
  window.location.assign(buildAuthUrl(config, { redirect: redirectUri(), action, loginHint: hint }));
  return new Promise(() => {}); // never resolves; the page is leaving
}

/**
 * Obtain an access token. Non-interactive calls only succeed from the cached token; interactive
 * calls leave for Google and come back to this page.
 */
export async function getToken(config, { interactive = true, action } = {}) {
  if (isSignedIn()) return token.access_token;
  if (!config.clientId) throw new Error('No Google client id set. Open Settings and paste the OAuth client id.');
  if (!interactive) throw new Error('Not signed in');
  return redirectToGoogle(config, action || activeAction);
}

/** Pure: is token `t` close enough to its end to renew at a break? False without one. Exported for tests. */
export function renewalDueFor(t, now = Date.now()) {
  return !!t && t.expires_at - now < RENEW_WITHIN;
}

/** Is this tab's sign-in close enough to its end to renew at this break? */
export function renewalDue(now = Date.now()) {
  return renewalDueFor(token, now);
}

/** Renew the sign-in now, by the same round trip as signing in. The page is leaving. */
export function renewSignIn(config) {
  return redirectToGoogle(config, 'renew');
}

/**
 * Find the signed-in address. The token carries the Drive and Sheets scopes only, so userinfo may
 * return no address; Drive's about.get names the account under drive.file
 * (developers.google.com/workspace/drive/api/reference/rest/v3/about/get), so it is asked first
 * and userinfo is the fallback. The built-in allow-list in src/gate.js depends on this address.
 */
export async function fetchUserInfo(accessToken) {
  const headers = { Authorization: `Bearer ${accessToken}` };
  let unauthorized = false;
  const read = async (url, pick) => {
    const r = await fetch(url, { headers }).catch(() => null);
    if (r?.status === 401) { unauthorized = true; return null; }
    if (!r?.ok) return null;
    return pick(await r.json().catch(() => ({}))) || null;
  };
  const attempt = async () => (
    await read('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', (j) => j?.user?.emailAddress)
    || await read('https://www.googleapis.com/oauth2/v3/userinfo', (j) => j?.email)
  );
  let email = await attempt();
  if (!email && !unauthorized) {
    await new Promise((r) => setTimeout(r, 350));
    email = await attempt();
  }
  if (token && email) writeToken({ ...token, email });
  return currentUser();
}

export function signOut() {
  if (token?.access_token) {
    fetch(`${REVOKE_URL}?token=${encodeURIComponent(token.access_token)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    }).catch(() => {});
  }
  writeToken(null);
  hint = '';
}

/** Authenticated fetch against googleapis; on 401 the token is dropped and the user is sent to re-auth. */
export async function gfetch(config, url, init = {}) {
  let accessToken = await getToken(config, { interactive: true });
  const run = async (t) => fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${t}` } });
  let res = await run(accessToken);
  if (res.status === 401) {
    writeToken(null);
    accessToken = await getToken(config, { interactive: true });
    res = await run(accessToken);
  }
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json()).error?.message || ''; } catch { /* ignore */ }
    const err = new Error(`Google API ${res.status}${detail ? `: ${detail}` : ''}`);
    err.status = res.status;
    throw err;
  }
  return res;
}

/**
 * Non-interactive authenticated fetch for background Drive syncs (AI rules, PathExam catalog).
 * Never navigates the window away to Google OAuth when a token expires or is revoked mid-session;
 * drops a revoked 401 token cleanly so the account indicator reflects signed-out state.
 */
export async function gfetchQuiet(config, url, init = {}) {
  const accessToken = await getToken(config, { interactive: false });
  const res = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${accessToken}` } });
  if (res.status === 401) {
    writeToken(null);
    const err = new Error('Not signed in');
    err.status = 401;
    throw err;
  }
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.json()).error?.message || ''; } catch { /* ignore */ }
    const err = new Error(`Google API ${res.status}${detail ? `: ${detail}` : ''}`);
    err.status = res.status;
    throw err;
  }
  return res;
}

