// Private Google Drive Reference Atlas loader, pure schema merger, and Cache API image hydrator.
// Keeps copyrighted personal textbook plates (ExpertPath, ClinicalKey, WHO Blue Books) strictly inside
// the signed-in user's private Google Drive — zero textbook bytes ever ship in the public repo —
// while falling back silently to the built-in open-licence galleries for other accounts or offline sessions.

import { phiWarnings } from './docformat.js';

export const REF_ATLAS_SCHEMA = 'signout-reference-atlas/v1';
export const REF_ATLAS_FILE = 'reference-atlas.v1.json';
export const REF_ATLAS_KEY = 'signout.refatlas.v1';
export const REF_ATLAS_CACHE = 'signout-ref-atlas-v1';

// Neutral lightweight placeholder shown during first-time Drive image fetch (avoids layout shift).
export const PLACEHOLDER_SVG = 'data:image/svg+xml;charset=utf-8,'
  + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 280"><rect width="400" height="280" fill="#eef1f4"/><text x="200" y="144" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" fill="#6b7280">Loading private plate…</text></svg>');

const MAX_CONCURRENT = 6;
const objectUrlCache = new Map(); // `${account}|${driveId}` -> blob: URL
const pendingFetches = new Map(); // `${account}|${driveId}` -> Promise<string>
const queue = [];
let activeFetches = 0;

function normaliseAccount(account) {
  return String(account ?? '').trim().toLowerCase();
}

export function normHeading(heading) {
  return String(heading ?? '')
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Clean textbook caption markup (ExpertPath inline arrow icons, WHO <<fileId>> cross-refs,
 * stray HTML tags) into crisp plain prose safe for textContent rendering.
 */
export function cleanAtlasCaption(raw) {
  let text = String(raw ?? '');
  if (!text) return '';
  // ExpertPath arrow icons: <img src='/img/arrows/WS.png' alt='white solid arrow'/> -> (white solid arrow)
  text = text.replace(/<img\b[^>]*\balt=['"]([^'"]+)['"][^>]*>/gi, (_, alt) => ` (${alt.trim()})`);
  text = text.replace(/<img\b[^>]*>/gi, '');
  // WHO inline <<12345>> cross-reference tokens
  text = text.replace(/<<\s*[A-Za-z0-9_.-]+\s*>>/g, '');
  // Strip any remaining HTML tags
  text = text.replace(/<[^>]+>/g, ' ');
  // Decode common HTML entities
  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&times;/gi, '\u00d7')
    .replace(/&ndash;/gi, '\u2013')
    .replace(/&mdash;/gi, '\u2014');
  // Tidy spacing around punctuation and parentheses
  text = text
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim();
  return text;
}

function normaliseImageEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const driveId = String(raw.driveId ?? '').trim();
  if (!driveId || !/^[A-Za-z0-9_-]{8,}$/.test(driveId)) return null;
  const caption = cleanAtlasCaption(raw.caption || '');
  const credit = String(raw.credit ?? '').trim();
  const source = String(raw.source ?? '').trim();
  const entry = {
    driveId,
    caption,
    credit: credit || source || 'Private reference atlas',
    source: source || ''
  };
  if (Number.isFinite(Number(raw.width)) && Number(raw.width) > 0) entry.width = Math.round(Number(raw.width));
  if (Number.isFinite(Number(raw.height)) && Number(raw.height) > 0) entry.height = Math.round(Number(raw.height));
  if (typeof raw.book === 'string' && raw.book.trim()) entry.book = raw.book.trim();
  if (typeof raw.topic === 'string' && raw.topic.trim()) entry.topic = raw.topic.trim();
  return entry;
}

/**
 * Validate and normalise a raw `reference-atlas.v1.json` payload.
 * Returns null if malformed or if any PHI-like strings appear in captions.
 */
export function normaliseRefAtlas(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.schema !== REF_ATLAS_SCHEMA) return null;
  if (!raw.templates || typeof raw.templates !== 'object' || Array.isArray(raw.templates)) return null;

  const templates = {};
  let templateCount = 0;
  let fieldCount = 0;
  let groupCount = 0;
  let plateCount = 0;
  const sourceCounts = {};
  const textForPhiCheck = [];

  for (const [tplId, tplObj] of Object.entries(raw.templates)) {
    if (!tplId || !tplObj || typeof tplObj !== 'object') continue;
    const rawFields = tplObj.fields && typeof tplObj.fields === 'object' ? tplObj.fields : null;
    if (!rawFields) continue;
    const cleanFields = {};
    for (const [fieldId, fieldObj] of Object.entries(rawFields)) {
      if (!fieldId || !fieldObj || typeof fieldObj !== 'object') continue;
      const rawGroups = Array.isArray(fieldObj.groups) ? fieldObj.groups : [];
      const cleanGroups = [];
      for (const g of rawGroups) {
        if (!g || typeof g !== 'object') continue;
        const heading = String(g.heading ?? '').trim();
        if (!heading) continue;
        const images = (Array.isArray(g.images) ? g.images : []).map(normaliseImageEntry).filter(Boolean);
        if (!images.length) continue;
        const points = Array.isArray(g.points)
          ? g.points.map((p) => cleanAtlasCaption(p)).filter(Boolean)
          : [];
        cleanGroups.push({ heading, points, images });
        groupCount += 1;
        plateCount += images.length;
        for (const im of images) {
          if (im.source) sourceCounts[im.source] = (sourceCounts[im.source] || 0) + 1;
          if (im.caption) textForPhiCheck.push(im.caption);
        }
      }
      if (!cleanGroups.length) continue;
      cleanFields[fieldId] = {
        title: String(fieldObj.title ?? '').trim(),
        intro: String(fieldObj.intro ?? '').trim(),
        columns: Number.isFinite(Number(fieldObj.columns)) ? Math.max(1, Math.min(4, Math.round(Number(fieldObj.columns)))) : 2,
        noteTop: String(fieldObj.noteTop ?? '').trim(),
        note: String(fieldObj.note ?? '').trim(),
        groups: cleanGroups
      };
      fieldCount += 1;
    }
    if (Object.keys(cleanFields).length > 0) {
      templates[tplId] = { fields: cleanFields };
      templateCount += 1;
    }
  }

  if (templateCount === 0 || plateCount === 0) return null;

  // Reject any atlas that somehow carries patient identifiers in captions.
  const phi = phiWarnings({ referenceAtlas: textForPhiCheck.join('\n') });
  if (phi.length > 0) return null;

  return {
    schema: REF_ATLAS_SCHEMA,
    version: Number(raw.version) || 1,
    updatedAt: String(raw.updatedAt ?? '').trim(),
    wave: String(raw.wave ?? '').trim(),
    templates,
    stats: { templateCount, fieldCount, groupCount, plateCount, sourceCounts }
  };
}

export function loadCachedRefAtlas(account, storage = globalThis.localStorage) {
  const acct = normaliseAccount(account);
  if (!acct || !storage) return null;
  try {
    const raw = storage.getItem(REF_ATLAS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || normaliseAccount(parsed.account) !== acct) return null;
    const atlas = normaliseRefAtlas(parsed.atlas);
    if (!atlas) return null;
    return {
      account: acct,
      fileId: String(parsed.fileId || ''),
      modifiedTime: String(parsed.modifiedTime || ''),
      atlas
    };
  } catch {
    return null;
  }
}

export function saveCachedRefAtlas(account, { fileId = '', modifiedTime = '', atlas } = {}, storage = globalThis.localStorage) {
  const acct = normaliseAccount(account);
  if (!acct || !atlas || !storage) return false;
  try {
    storage.setItem(REF_ATLAS_KEY, JSON.stringify({
      account: acct,
      fileId: String(fileId || ''),
      modifiedTime: String(modifiedTime || ''),
      atlas
    }));
    return true;
  } catch {
    return false;
  }
}

export function clearCachedRefAtlas(storage = globalThis.localStorage) {
  try { storage?.removeItem(REF_ATLAS_KEY); } catch { /* ignore */ }
}

/**
 * Pure: resolve the effective `reference` panel spec for a schema field, overlaying private
 * Google Drive atlas plates when connected and falling back silently to `field.reference`.
 */
export function resolveFieldReference(templateId, field, atlas) {
  const base = field?.reference || null;
  const ov = atlas?.templates?.[templateId]?.fields?.[field?.id] || null;
  if (!ov || !Array.isArray(ov.groups) || ov.groups.length === 0) return base;

  // Case 1: previously unillustrated field — synthesise full reference spec from private atlas.
  if (!base) {
    const groups = ov.groups.map((g) => ({
      heading: g.heading,
      points: g.points || [],
      images: g.images.map((im) => ({ ...im, fallbackSrc: '', privateAtlas: true }))
    }));
    return {
      title: ov.title || `${field.label || field.id} — reference atlas`,
      intro: ov.intro || 'Private reference plates from your pathology library (never printed).',
      columns: ov.columns || 2,
      ...(ov.noteTop ? { noteTop: ov.noteTop } : {}),
      ...(ov.note ? { note: ov.note } : {}),
      groups,
      privateAtlas: true
    };
  }

  // Case 2: existing field.reference — replace/enrich matching groups by normalised heading,
  // preserving schema criteria points, outbound links, and open-licence fallbackSrc.
  const byNorm = new Map();
  for (const g of ov.groups) byNorm.set(normHeading(g.heading), g);
  const used = new Set();

  const mergedGroups = (base.groups || []).map((g) => {
    const key = normHeading(g.heading);
    const hit = byNorm.get(key);
    if (!hit || !hit.images?.length) return g;
    used.add(key);
    const oldImgs = Array.isArray(g.images) ? g.images : [];
    const nextImages = hit.images.map((im, idx) => ({
      ...im,
      fallbackSrc: oldImgs[idx]?.src || oldImgs[0]?.src || '',
      privateAtlas: true
    }));
    return {
      ...g,
      points: g.points?.length ? g.points : (hit.points || []),
      images: nextImages
    };
  });

  // Append any brand-new atlas groups not present in the base schema.
  for (const g of ov.groups) {
    const key = normHeading(g.heading);
    if (used.has(key) || !g.images?.length) continue;
    mergedGroups.push({
      heading: g.heading,
      points: g.points || [],
      images: g.images.map((im) => ({ ...im, fallbackSrc: '', privateAtlas: true }))
    });
  }

  return {
    ...base,
    groups: mergedGroups,
    privateAtlas: true
  };
}

export function hasPrivateDriveImage(im) {
  return Boolean(im && typeof im.driveId === 'string' && im.driveId.trim());
}

function cacheRequestUrl(account, driveId) {
  return `https://ref-atlas.local/drive/${encodeURIComponent(normaliseAccount(account) || 'local')}/${encodeURIComponent(driveId)}`;
}

function runWithConcurrency(fn) {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeFetches += 1;
      Promise.resolve().then(fn).then(resolve, reject).finally(() => {
        activeFetches -= 1;
        const next = queue.shift();
        if (next) next();
      });
    };
    if (activeFetches < MAX_CONCURRENT) start();
    else queue.push(start);
  });
}

/**
 * Resolve a private Drive image entry to a local `blob:` URL (checked in order:
 * in-memory pool -> browser Cache API -> Google Drive media fetch), falling back silently
 * to `im.fallbackSrc` if offline or inaccessible.
 */
export async function fetchPrivatePlateUrl(
  config,
  im,
  { fetchBlob, account = '', cachesImpl = globalThis.caches, urlApi = globalThis.URL } = {}
) {
  if (!hasPrivateDriveImage(im)) return im?.src || '';
  const driveId = im.driveId.trim();
  const acct = normaliseAccount(account || config?.account || 'local');
  const memKey = `${acct}|${driveId}`;

  if (objectUrlCache.has(memKey)) return objectUrlCache.get(memKey);
  if (pendingFetches.has(memKey)) return pendingFetches.get(memKey);

  const reqUrl = cacheRequestUrl(acct, driveId);
  const task = (async () => {
    try {
      // 1. Browser Cache API hit (instant local disk load on repeat views).
      if (cachesImpl?.open) {
        try {
          const cache = await cachesImpl.open(REF_ATLAS_CACHE);
          const hit = await cache.match(reqUrl);
          if (hit && hit.ok) {
            const blob = await hit.blob();
            if (blob && blob.size > 0 && urlApi?.createObjectURL) {
              const objUrl = urlApi.createObjectURL(blob);
              objectUrlCache.set(memKey, objUrl);
              return objUrl;
            }
          }
        } catch { /* sandboxed or blocked Cache API — fall through to network */ }
      }

      // 2. Private Google Drive media fetch (concurrency-limited).
      if (typeof fetchBlob !== 'function') return im.fallbackSrc || '';
      const blob = await runWithConcurrency(() => fetchBlob(config, driveId));
      if (!blob || blob.size === 0 || !urlApi?.createObjectURL) return im.fallbackSrc || '';

      // Store in Cache API for future instant views.
      if (cachesImpl?.open && typeof globalThis.Response === 'function') {
        try {
          const cache = await cachesImpl.open(REF_ATLAS_CACHE);
          const type = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg';
          await cache.put(reqUrl, new globalThis.Response(blob, {
            status: 200,
            headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=31536000' }
          }));
        } catch { /* quota or sandbox — still display in memory */ }
      }

      const objUrl = urlApi.createObjectURL(blob);
      objectUrlCache.set(memKey, objUrl);
      return objUrl;
    } catch {
      return im.fallbackSrc || '';
    } finally {
      pendingFetches.delete(memKey);
    }
  })();

  pendingFetches.set(memKey, task);
  return task;
}

/** Instant synchronous lookup if a private Drive plate is already hydrated in memory. */
export function cachedPrivatePlateUrl(account, driveId) {
  if (!driveId) return '';
  return objectUrlCache.get(`${normaliseAccount(account) || 'local'}|${String(driveId).trim()}`) || '';
}

/** Clear all in-memory blob URLs and the private Cache API store (called on Sign out or user clear). */
export async function clearPrivatePlateCache({ cachesImpl = globalThis.caches, urlApi = globalThis.URL } = {}) {
  for (const blobUrl of objectUrlCache.values()) {
    try { urlApi?.revokeObjectURL?.(blobUrl); } catch { /* ignore */ }
  }
  objectUrlCache.clear();
  pendingFetches.clear();
  try {
    if (cachesImpl?.delete) await cachesImpl.delete(REF_ATLAS_CACHE);
  } catch { /* ignore */ }
}

/** Format concise human-readable status line for the Settings dialog. */
export function formatRefAtlasStatus({ atlas = null, scopeDenied = false, signedIn = false, scopeMode = 'file', busy = false } = {}) {
  if (busy) return 'Checking Google Drive for private Reference Atlas…';
  if (atlas?.stats) {
    const { templateCount, plateCount, sourceCounts = {} } = atlas.stats;
    const sources = Object.keys(sourceCounts).join(' · ');
    const wave = atlas.wave ? ` (${atlas.wave})` : '';
    return `Connected${wave}: ${templateCount} templates · ${plateCount} private plates${sources ? ` (${sources})` : ''}.`;
  }
  if (!signedIn) return 'Sign in with Google to load your private Reference Atlas (open-licence fallback active).';
  if (scopeDenied || scopeMode !== 'full') {
    return 'Not connected — switch Drive scope to "drive" (full access) above and sign in again to load your private Reference Atlas from Google Drive.';
  }
  return 'No private Reference Atlas (reference-atlas.v1.json) found in your Pathology reports folder — using built-in open-licence galleries.';
}
