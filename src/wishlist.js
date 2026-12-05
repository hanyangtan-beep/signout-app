// Wish-List Radar (Han Bridge v2, docs/specs/han-bridge-v2.md §5):
// Pure ES module loading and matching PathExam's read-only wishlist pack against
// the active sign-out case. Zero patient data ever leaves the browser.

export const WISHLIST_SCHEMA = 'pathexam-wishlist/v1';
export const DEFAULT_WISHLIST_URL = 'assets/shared/wishlist.v1.json';

const VALID_PRIORITIES = new Set(['high', 'medium', 'normal', 'low']);
const PRIORITY_RANK = { high: 0, medium: 1, normal: 2, low: 3 };

function emptyWishlist(updatedAt = '') {
  return { schema: WISHLIST_SCHEMA, updatedAt, entities: [] };
}

function uniqueStrings(list, caseInsensitive = false) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const s = raw.trim();
    if (!s) continue;
    const key = caseInsensitive ? s.toLowerCase() : s;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

function normalisePriority(raw) {
  const p = String(raw ?? '').trim().toLowerCase();
  return VALID_PRIORITIES.has(p) ? p : 'normal';
}

function normaliseExam(raw) {
  if (Array.isArray(raw)) return uniqueStrings(raw).join(' / ');
  return String(raw ?? '').trim();
}

function normaliseEntity(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const id = String(raw.id ?? '').trim();
  const name = String(raw.name ?? '').trim();
  if (!id || !name) return null;
  const rawKeywords = [
    ...(Array.isArray(raw.keywords) ? raw.keywords : []),
    ...(Array.isArray(raw.synonyms) ? raw.synonyms : [])
  ];
  return {
    id,
    name,
    organ: String(raw.organ ?? '').trim(),
    priority: normalisePriority(raw.priority),
    templates: uniqueStrings(raw.templates),
    keywords: uniqueStrings(rawKeywords, true),
    exam: normaliseExam(raw.exam)
  };
}

/**
 * Validate and normalise a raw wishlist JSON payload (`pathexam-wishlist/v1`).
 * Gracefully returns `{ schema, updatedAt: '', entities: [] }` on malformed/null input.
 */
export function normaliseWishlist(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyWishlist();
  if (raw.schema !== WISHLIST_SCHEMA) return emptyWishlist();
  const updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt.trim() : '';
  if (!Array.isArray(raw.entities)) return emptyWishlist(updatedAt);
  const entities = [];
  for (const item of raw.entities) {
    const norm = normaliseEntity(item);
    if (norm) entities.push(norm);
  }
  return { schema: WISHLIST_SCHEMA, updatedAt, entities };
}

/**
 * Fetch and normalise the shared wishlist JSON pack. Never throws: network failures,
 * 404s, and malformed payloads all fall back cleanly to an empty entity list.
 */
export async function loadWishlist({ url = DEFAULT_WISHLIST_URL, fetchImpl = globalThis.fetch } = {}) {
  if (!url || typeof fetchImpl !== 'function') return emptyWishlist();
  try {
    const res = await fetchImpl(url);
    if (!res || !res.ok) return emptyWishlist();
    const raw = await res.json();
    return normaliseWishlist(raw);
  } catch {
    return emptyWishlist();
  }
}

/** Normalise case and common UK/US pathology spelling variants for matching only. */
function normaliseTerm(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/\btumour/g, 'tumor')
    .replace(/\boesophag/g, 'esophag')
    .replace(/\bphaeo/g, 'pheo')
    .replace(/\bhaem/g, 'hem')
    .replace(/\bleukaem/g, 'leukem')
    .replace(/\bseborrhoe/g, 'seborrhe');
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Case-insensitive, boundary-aware phrase hit (spaces and hyphens treated equivalently). */
function hasPhraseMatch(haystack, keyword) {
  const h = normaliseTerm(haystack);
  const k = normaliseTerm(keyword).trim();
  if (!h || !k) return false;
  const pattern = escapeRegex(k).replace(/[\s-]+/g, '[\\s-]+');
  const re = new RegExp(`(?<![a-z0-9])${pattern}(?![a-z0-9])`, 'i');
  return re.test(h);
}

/** Multi-word keyword specific enough to match directly in `out.diagnosis` without a template hit. */
function isMultiWordKeyword(keyword) {
  const words = String(keyword ?? '').trim().split(/[\s/-]+/).filter((w) => w.length >= 2);
  return words.length >= 2;
}

/** Collect all selected string values recursively from a part's `values` map. */
function collectValueStrings(value, acc = []) {
  if (typeof value === 'string') {
    const s = value.trim();
    if (s) acc.push(s);
  } else if (Array.isArray(value)) {
    for (const item of value) collectValueStrings(item, acc);
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectValueStrings(v, acc);
  }
  return acc;
}

/** Split `out.diagnosis` into per-part text map (keyed by part letter) plus optional SUMMARY text. */
function splitDiagnosisByPart(diagnosisText) {
  const full = String(diagnosisText ?? '').trim();
  const byPart = new Map();
  const summaryLines = [];
  if (!full) return { full, byPart, summary: '' };

  let currentPart = '';
  let inSummary = false;
  for (const line of full.split(/\r?\n/)) {
    if (/^SUMMARY\s*:/i.test(line.trim())) {
      inSummary = true;
      currentPart = '';
      summaryLines.push(line);
      continue;
    }
    if (inSummary) {
      summaryLines.push(line);
      continue;
    }
    const m = /^\(([A-Z])\)(?:\s+|$)/.exec(line);
    if (m) {
      currentPart = m[1];
      if (!byPart.has(currentPart)) byPart.set(currentPart, []);
      byPart.get(currentPart).push(line);
    } else if (currentPart) {
      byPart.get(currentPart).push(line);
    }
  }
  const map = new Map();
  for (const [label, lines] of byPart.entries()) map.set(label, lines.join('\n'));
  return { full, byPart: map, summary: summaryLines.join('\n') };
}

/** Extract clean diagnosis clauses (after `SPECIMEN - ` or `- ` bullets) for exact single-word matching. */
function diagnosisClauses(diagnosisText) {
  const clauses = [];
  for (const rawLine of String(diagnosisText ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^SUMMARY\s*:/i.test(line)) continue;
    const stripped = line.replace(/^\([A-Z]\)\s*/, '').replace(/^-\s+/, '').trim();
    const sepMatch = /\s+[-–—]\s+/.exec(stripped);
    const body = sepMatch ? stripped.slice(sepMatch.index + sepMatch[0].length) : stripped;
    for (const segment of body.split(/[;]/)) {
      const cleaned = segment.trim().replace(/[.]+$/, '').trim();
      if (cleaned) clauses.push(normaliseTerm(cleaned));
    }
  }
  return clauses;
}

function isExactDiagnosisHit(diagFull, clauses, keyword, entity) {
  const kwNorm = normaliseTerm(keyword).trim();
  if (!kwNorm) return false;
  if (isMultiWordKeyword(keyword)) return hasPhraseMatch(diagFull, keyword);
  if (clauses.includes(kwNorm)) return true;
  if (entity.templates.length === 0 && kwNorm.length >= 3 && hasPhraseMatch(diagFull, keyword)) return true;
  if (kwNorm.length >= 6 && kwNorm === normaliseTerm(entity.name).trim() && hasPhraseMatch(diagFull, keyword)) {
    return true;
  }
  return false;
}

function findMatchedPartForDiagnosisHit(diagInfo, parts, keyword) {
  if (diagInfo.byPart.size > 0) {
    for (const [label, text] of diagInfo.byPart.entries()) {
      if (hasPhraseMatch(text, keyword)) return label;
    }
  }
  if (parts.length === 1) return parts[0].label;
  return '';
}

/**
 * Match active parts (`part.templateId`, selected `part.values` strings, and generated `out.diagnosis`)
 * against the normalised wishlist. Deduplicates by `entity.id` and sorts by priority (`high` > `medium`
 * > `normal` > `low`).
 */
export function matchWishlist(caseState, out, wishlist) {
  const list = normaliseWishlist(wishlist);
  if (list.entities.length === 0) return [];

  const diagInfo = splitDiagnosisByPart(out?.diagnosis);
  const clauses = diagnosisClauses(diagInfo.full);
  const rawParts = Array.isArray(caseState?.parts) ? caseState.parts : [];

  const parts = rawParts.map((p) => {
    const label = String(p?.label ?? '').trim();
    const templateId = String(p?.templateId || caseState?.schemaId || '').trim();
    const valuesText = collectValueStrings(p?.values).join('\n');
    let diagText = diagInfo.full;
    if (diagInfo.byPart.size > 0 && label && diagInfo.byPart.has(label)) {
      diagText = [diagInfo.byPart.get(label), diagInfo.summary].filter(Boolean).join('\n');
    }
    return { label, templateId, valuesText, diagText };
  });

  const matchedById = new Map();

  for (const entity of list.entities) {
    let matchedPart = null;

    // 1. Template-scoped match on active parts.
    if (entity.templates.length > 0 && parts.length > 0) {
      for (const p of parts) {
        if (!p.templateId || !entity.templates.includes(p.templateId)) continue;
        if (entity.keywords.length === 0) {
          matchedPart = p.label;
          break;
        }
        const hit = entity.keywords.some(
          (kw) => hasPhraseMatch(p.valuesText, kw) || hasPhraseMatch(p.diagText, kw)
        );
        if (hit) {
          matchedPart = p.label;
          break;
        }
      }
    }

    // 2. Direct multi-word or exact keyword hit in `out.diagnosis`.
    if (matchedPart === null && diagInfo.full && entity.keywords.length > 0) {
      for (const kw of entity.keywords) {
        if (isExactDiagnosisHit(diagInfo.full, clauses, kw, entity)) {
          matchedPart = findMatchedPartForDiagnosisHit(diagInfo, parts, kw);
          break;
        }
      }
    }

    if (matchedPart === null) continue;

    const candidate = {
      id: entity.id,
      name: entity.name,
      organ: entity.organ,
      priority: entity.priority,
      exam: entity.exam,
      matchedPart
    };

    const existing = matchedById.get(entity.id);
    if (!existing || PRIORITY_RANK[candidate.priority] < PRIORITY_RANK[existing.priority]) {
      matchedById.set(entity.id, candidate);
    }
  }

  return Array.from(matchedById.values()).sort(
    (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
  );
}
