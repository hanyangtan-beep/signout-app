// The connection to Han Slide on this computer, for proofreading with PPLX 27B
// (docs/specs/proofreading.md) and Han Bridge v2 clinical/teaching endpoints
// (docs/specs/han-bridge-v2.md). Han Slide listens on 127.0.0.1 only, answers only allowed
// origins and only with the pairing code shown in its Settings › Han Bridge (formerly Proofreading).
// Clinical reports and scores go nowhere else.
//
// Off by default and set per browser: a computer where it is off (the PC) never contacts
// 127.0.0.1. Chrome asks once whether the site may reach this computer and the local network
// (https://developer.chrome.com/blog/local-network-access); the user allows it.

import { normaliseAccession } from './docformat.js';

export const PORT = 47321;
export const BASE = `http://127.0.0.1:${PORT}`;
const KEY = 'signout.proofread.v1';
const BRIDGE_SYNC_KEY = 'signout.bridge.v2.sync';
const PENDING_CASE_KEY = 'signout.pending.case.v1';
const STATUS_TIMEOUT_MS = 4000;
const INTERACTIVE_TIMEOUT_MS = 4000;
const TEACHING_EXPORT_TIMEOUT_MS = 15000;
/** Han Slide gives the model up to 5 minutes; the page waits a little longer. */
const PROOFREAD_TIMEOUT_MS = 330000;

/** Extract and normalise a `?case=` (or `?accession=`) accession from a URL search string. */
export function parseCaseParam(search = '') {
  try {
    const q = new URLSearchParams(String(search || ''));
    const raw = q.get('case') ?? q.get('accession') ?? '';
    return normaliseAccession(raw).slice(0, 40);
  } catch {
    return '';
  }
}

/**
 * Stash a `?case=` accession in sessionStorage before the sign-in gate so it survives a
 * Google OAuth redirect back to the bare app URL. Returns the normalised accession, or ''.
 */
export function stashPendingCase(search = '', storage = globalThis.sessionStorage) {
  const acc = parseCaseParam(search);
  if (!acc) return '';
  try { storage?.setItem(PENDING_CASE_KEY, acc); } catch { /* private mode */ }
  return acc;
}

/** Clear any stashed deep-link accession (e.g. when sign-in is refused or cancelled). */
export function clearPendingCase(storage = globalThis.sessionStorage) {
  try { storage?.removeItem(PENDING_CASE_KEY); } catch { /* ignore */ }
}

/**
 * Read and consume the requested accession from the current URL query or sessionStorage.
 * Returns the normalised accession, or '' if none was requested.
 */
export function takePendingCase(search = '', storage = globalThis.sessionStorage) {
  const fromUrl = parseCaseParam(search);
  let fromStorage = '';
  try {
    fromStorage = normaliseAccession(storage?.getItem(PENDING_CASE_KEY) || '').slice(0, 40);
    storage?.removeItem(PENDING_CASE_KEY);
  } catch { /* ignore */ }
  return fromUrl || fromStorage;
}

/** Remove `case` and `accession` query params from a URL while preserving other params and hash. */
export function stripCaseParam(urlString) {
  try {
    const u = new URL(urlString);
    if (!u.searchParams.has('case') && !u.searchParams.has('accession')) return null;
    u.searchParams.delete('case');
    u.searchParams.delete('accession');
    return u.pathname + (u.search ? u.search : '') + u.hash;
  } catch {
    return null;
  }
}

/** A failure, with `kind` for the page and a message saying what to do. */
export class HanSlideError extends Error {
  constructor(kind, message, status = 0) {
    super(message);
    this.name = 'HanSlideError';
    this.kind = kind;
    this.status = status;
  }
}

/** The pairing code as Han Slide shows it: four groups of four, capitals and digits. */
export function normaliseCode(code) {
  return String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 32).replace(/(.{4})(?=.)/g, '$1-');
}

/** This browser's setting: { on, code }. */
export function loadSettings(storage = globalThis.localStorage) {
  try {
    const s = JSON.parse(storage?.getItem(KEY) || '{}');
    return { on: s.on === true, code: typeof s.code === 'string' ? normaliseCode(s.code) : '' };
  } catch {
    return { on: false, code: '' };
  }
}

export function saveSettings({ on, code }, storage = globalThis.localStorage) {
  try { storage?.setItem(KEY, JSON.stringify({ on: !!on, code: normaliseCode(code) })); } catch { /* private mode */ }
}

/** Per-browser Bridge v2 clinical sync toggle (defaults to true when unset). */
export function loadBridgeSync(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(BRIDGE_SYNC_KEY);
    if (raw === null || raw === undefined || raw === '') return true;
    const parsed = JSON.parse(raw);
    if (typeof parsed === 'boolean') return parsed;
    if (parsed && typeof parsed === 'object' && typeof parsed.sync === 'boolean') return parsed.sync;
    return true;
  } catch {
    return true;
  }
}

export function saveBridgeSync(enabled, storage = globalThis.localStorage) {
  const value = enabled && typeof enabled === 'object' && 'sync' in enabled ? !!enabled.sync : !!enabled;
  try { storage?.setItem(BRIDGE_SYNC_KEY, JSON.stringify(value)); } catch { /* private mode */ }
}

/** True when Han Slide reports Han Bridge Protocol v2 or newer. */
export function isBridgeV2(statusObj) {
  return Number(statusObj?.api) >= 2;
}

/** True when Han Slide advertises a specific Bridge capability string. */
export function hasCapability(statusObj, cap) {
  return Array.isArray(statusObj?.capabilities) && statusObj.capabilities.includes(cap);
}

const OFFLINE = 'Han Slide did not answer on this computer. Open Han Slide on this Mac and turn on Settings › Han Bridge (or Proofreading) there; if Chrome asks whether this site may reach devices on this computer, allow it.';

/** The message for an HTTP error from Han Slide. */
function failure(status, body, path = '') {
  const why = typeof body?.why === 'string' && body.why ? body.why : '';
  const error = typeof body?.error === 'string' && body.error ? body.error : '';
  const detail = error || why;
  const isProofread = path === '/v1/proofread';
  switch (status) {
    case 401: return new HanSlideError('code', 'Han Slide did not accept the pairing code. Copy it again from Han Slide’s Settings › Han Bridge into Settings here.', status);
    case 403: return new HanSlideError('origin', 'Han Slide answers only https://hanyangtan-beep.github.io.', status);
    case 404: return new HanSlideError('unsupported', 'Han Slide does not support this Bridge v2 feature yet; update Han Slide.', status);
    case 409: return new HanSlideError('model', isProofread
      ? `PPLX 27B is not ready in Han Slide${why ? `: ${why}` : ''}.`
      : `Han Slide is not ready for this request${detail ? `: ${detail}` : ''}.`, status);
    case 413: return new HanSlideError('size', isProofread
      ? 'The report is too long for Han Slide to proofread.'
      : 'The request is too large for Han Slide.', status);
    case 429: return new HanSlideError('busy', isProofread
      ? 'Han Slide is answering another question; try again in a minute.'
      : 'Han Slide is busy with another request; try again in a moment.', status);
    case 504: return new HanSlideError('timeout', isProofread
      ? 'PPLX 27B did not answer within 5 minutes; try again with Proofread.'
      : 'Han Slide timed out before finishing the request.', status);
    default: return new HanSlideError('failed', isProofread
      ? `Han Slide could not proofread${detail ? `: ${detail}` : ''} (${status}).`
      : `Han Slide request failed${detail ? `: ${detail}` : ''} (${status}).`, status);
  }
}

/** One request to Han Slide, with a time limit; JSON in and out. */
async function call(path, { code, method = 'GET', body, timeout, fetchImpl = globalThis.fetch, signal } = {}) {
  const token = normaliseCode(code);
  if (!token) throw new HanSlideError('code', 'Paste the pairing code from Han Slide’s Settings › Han Bridge into Settings here first.');
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);
  const onAbort = () => controller.abort();
  signal?.addEventListener?.('abort', onAbort);
  let res;
  try {
    res = await fetchImpl(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal
    });
  } catch {
    if (timedOut) {
      const msg = path === '/v1/proofread'
        ? 'PPLX 27B did not answer in time; try again with Proofread.'
        : `Han Slide did not answer within ${Math.max(1, Math.round(timeout / 1000))} seconds. Is it open on this Mac?`;
      throw new HanSlideError('timeout', msg);
    }
    if (signal?.aborted) throw new HanSlideError('cancelled', path === '/v1/proofread' ? 'Proofreading was stopped.' : 'Request to Han Slide was cancelled.');
    throw new HanSlideError('offline', OFFLINE);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', onAbort);
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) throw failure(res.status, data, path);
  if (!data || typeof data !== 'object') throw new HanSlideError('failed', 'Han Slide gave an answer this page could not read.');
  return data;
}

/** Han Slide's state: { app, version, api, model, ready, why, capabilities?, ai? }. */
export function status(options = {}) {
  return call('/v1/status', { ...options, timeout: options.timeout ?? STATUS_TIMEOUT_MS });
}

/** Ask PPLX 27B: { text, seconds, outputTokens, model, version }. */
export async function proofread({ system, prompt, maxTokens, ...options } = {}) {
  const data = await call('/v1/proofread', { ...options, method: 'POST', body: { system, prompt, maxTokens }, timeout: options.timeout ?? PROOFREAD_TIMEOUT_MS });
  if (typeof data.text !== 'string') throw new HanSlideError('failed', 'Han Slide answered without the model’s text.');
  return data;
}

/** Active case/part context currently open in Han Slide (Bridge v2). */
export function clinicalContext(options = {}) {
  return call('/v2/clinical/context', { ...options, method: 'GET', timeout: options.timeout ?? INTERACTIVE_TIMEOUT_MS });
}

/** Highlight a part's slides in Han Slide without stealing focus unless activate is true (Bridge v2). */
export function clinicalFocus({ accession, part, block = '', activate = false } = {}, options = {}) {
  const body = {
    accession: String(accession ?? '').trim(),
    part: String(part ?? '').trim(),
    block: String(block ?? '').trim(),
    activate: !!activate
  };
  return call('/v2/clinical/focus', { ...options, method: 'POST', body, timeout: options.timeout ?? INTERACTIVE_TIMEOUT_MS });
}

/** Fetch saved calibrated quantitative scores for an accession from Han Slide (Bridge v2). */
export function clinicalScores(accession, options = {}) {
  const acc = String(accession ?? '').trim();
  if (!acc) return Promise.reject(new HanSlideError('invalid', 'An accession is required to fetch Han Slide scores.'));
  return call(`/v2/clinical/scores?accession=${encodeURIComponent(acc)}`, { ...options, method: 'GET', timeout: options.timeout ?? INTERACTIVE_TIMEOUT_MS });
}

/** Fetch non-identifying pre-sign-out slide completeness counts for an accession (Bridge v2). */
export function clinicalCompleteness(accession, options = {}) {
  const acc = String(accession ?? '').trim();
  if (!acc) return Promise.reject(new HanSlideError('invalid', 'An accession is required to check Han Slide completeness.'));
  return call(`/v2/clinical/completeness?accession=${encodeURIComponent(acc)}`, { ...options, method: 'GET', timeout: options.timeout ?? INTERACTIVE_TIMEOUT_MS });
}

/** Navigate Han Slide to a saved slide evidence bookmark (Bridge v2). */
export function clinicalJump({ accession, slideID, x, y, zoom, angle = 0 } = {}, options = {}) {
  const body = {
    accession: String(accession ?? '').trim(),
    slideID: String(slideID ?? '').trim(),
    x,
    y,
    zoom,
    angle
  };
  return call('/v2/clinical/jump', { ...options, method: 'POST', body, timeout: options.timeout ?? INTERACTIVE_TIMEOUT_MS });
}

/** Export a confirmed local teaching pearl bundle to Han Slide's local PathExam airlock (Bridge v2). */
export function teachingExport(bundle, options = {}) {
  if (!bundle || typeof bundle !== 'object') return Promise.reject(new HanSlideError('invalid', 'A teaching export bundle is required.'));
  return call('/v2/teaching/export', { ...options, method: 'POST', body: bundle, timeout: options.timeout ?? TEACHING_EXPORT_TIMEOUT_MS });
}

const CAPABILITY_LABELS = {
  proofread: 'proofreading',
  clinical_scores: 'scores',
  clinical_part_sync: 'part sync',
  clinical_completeness: 'completeness',
  blind_viewer: 'blind viewer',
  exam_grader: 'exam grader',
  teaching_export: 'teaching export'
};

/** A line for Settings from a status answer. */
export function describeStatus(s) {
  const name = `${s?.app || 'Han Slide'} ${s?.version || ''}`.trim();
  const model = s?.model || 'PPLX 27B';
  const v2 = isBridgeV2(s) && Array.isArray(s?.capabilities);
  const caps = v2 ? s.capabilities.map((c) => CAPABILITY_LABELS[c] || String(c).replace(/_/g, ' ')).filter(Boolean) : [];
  const v2Tag = v2 ? ` (Bridge v2${caps.length ? `: ${caps.join(', ')}` : ''})` : '';
  if (s?.ready) return `Connected to ${name}: ${model} is ready${v2Tag}.`;
  return `Connected to ${name}${v2Tag}, but ${model} is not ready${s?.why ? `: ${s.why}` : ''}.`;
}

