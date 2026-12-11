// PHI-free AI feedback telemetry log and live personal AI preference rules.
//
// 1. Implicit telemetry log (localStorage rolling buffer, max 500 events): records workflow runs,
//    accepts, applies, dismissals, undos, and explicit quality flags — strictly metadata only
//    (never accession numbers, patient details, or raw clinical prose).
// 2. Live AI preferences ("never-do-this" / house rules): personal one-line rules appended to
//    every Vertex AI system prompt so all AI workflows adapt immediately without a code deploy.

const RULES_KEY = 'signout.ai.rules.v1';
const LOG_KEY = 'signout.ai.log.v1';
const SPELLING_KEY = 'signout.ai.enforceBritish.v1';
const MAX_RULES = 100;
const MAX_RULE_LEN = 280;
const MAX_LOG_EVENTS = 500;

export const FLAG_REASONS = [
  { id: 'hallucinated', label: 'Hallucinated' },
  { id: 'wrong-option', label: 'Wrong option' },
  { id: 'noisy', label: 'Noisy nitpick' },
  { id: 'missed', label: 'Missed finding' }
];

const VALID_REASONS = new Set(FLAG_REASONS.map((r) => r.id));

/** Deterministic compact rule id from scope + text. */
function makeRuleId(scope, text) {
  let h = 0x811c9dc5;
  const s = `${String(scope || 'global').toLowerCase()}\u0001${String(text || '').toLowerCase()}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `r_${h.toString(16).padStart(8, '0')}`;
}

/** Normalise a rule scope string: 'global' | 'system:<Name>' | 'template:<id>'. */
export function normaliseRuleScope(scope) {
  const s = String(scope ?? '').trim();
  if (!s || s.toLowerCase() === 'global') return 'global';
  if (/^system:/i.test(s)) {
    const val = s.slice(7).replace(/\s+/g, ' ').trim().slice(0, 64);
    return val ? `system:${val}` : 'global';
  }
  if (/^template:/i.test(s)) {
    const val = s.slice(9).replace(/[^A-Za-z0-9_-]/g, '').trim().slice(0, 64);
    return val ? `template:${val}` : 'global';
  }
  return 'global';
}

/** Human-readable badge text for a rule scope. */
export function formatRuleScope(scope, manifest = []) {
  const norm = normaliseRuleScope(scope);
  if (norm === 'global') return 'Global';
  if (norm.startsWith('system:')) return norm.slice(7);
  if (norm.startsWith('template:')) {
    const id = norm.slice(9);
    const hit = (manifest || []).find((m) => m.id === id);
    return hit?.name || id;
  }
  return 'Global';
}

function cleanRuleText(raw) {
  return String(raw ?? '')
    .replace(/^\s*[-*\u2022]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_RULE_LEN);
}

/** Normalise a mix of legacy plain strings and v2 structured rule objects into scoped rules. */
export function normaliseScopedRules(input) {
  const rawList = Array.isArray(input)
    ? input
    : String(input ?? '').split(/\r?\n/).filter((l) => l.trim());
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    let text = '';
    let scope = 'global';
    let enabled = true;
    let id = '';
    let createdAt = '';
    if (typeof item === 'string') {
      text = cleanRuleText(item);
    } else if (item && typeof item === 'object') {
      text = cleanRuleText(item.text);
      scope = normaliseRuleScope(item.scope);
      enabled = item.enabled !== false;
      id = typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 32) : '';
      createdAt = typeof item.createdAt === 'string' ? item.createdAt.slice(0, 40) : '';
    }
    if (!text) continue;
    const dedup = `${scope.toLowerCase()}\u0001${text.toLowerCase()}`;
    if (seen.has(dedup)) continue;
    seen.add(dedup);
    out.push({
      id: id || makeRuleId(scope, text),
      text,
      scope,
      enabled,
      ...(createdAt ? { createdAt } : {})
    });
    if (out.length >= MAX_RULES) break;
  }
  return out;
}

/** Parse newline-separated personal AI rules (or scoped rule objects) into active deduplicated strings. */
export function parseAiRules(input) {
  const rawList = Array.isArray(input) ? input : String(input ?? '').split(/\r?\n/);
  const seen = new Set();
  const out = [];
  for (const line of rawList) {
    if (line && typeof line === 'object') {
      if (line.enabled === false) continue;
    }
    const clean = cleanRuleText(typeof line === 'object' && line !== null ? line.text : line);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_RULES) break;
  }
  return out;
}

export function formatAiRules(rules = []) {
  return parseAiRules(rules).join('\n');
}

/** Load structured scoped rules from localStorage (automatically upgrades legacy plain string arrays). */
export function loadScopedAiRules(storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage?.getItem(RULES_KEY) || '[]');
    return normaliseScopedRules(Array.isArray(raw) ? raw : []);
  } catch {
    return [];
  }
}

/** Persist structured scoped rules to localStorage. */
export function saveScopedAiRules(rules, storage = globalThis.localStorage) {
  const clean = normaliseScopedRules(rules);
  try { storage?.setItem(RULES_KEY, JSON.stringify(clean)); } catch { /* private mode */ }
  return clean;
}

export function loadAiRules(storage = globalThis.localStorage) {
  return parseAiRules(loadScopedAiRules(storage));
}

export function saveAiRules(rulesOrText, storage = globalThis.localStorage) {
  const existing = loadScopedAiRules(storage);
  const byText = new Map(existing.map((r) => [r.text.toLowerCase(), r]));
  const parsed = parseAiRules(rulesOrText);
  const next = parsed.map((text) => {
    const prev = byText.get(text.toLowerCase());
    return prev ? { ...prev, text, enabled: true } : { id: makeRuleId('global', text), text, scope: 'global', enabled: true };
  });
  saveScopedAiRules(next, storage);
  return parsed;
}

/** Append one scoped preference rule (global, system:<Name>, or template:<id>). */
export function addScopedAiRule({ text, scope = 'global', enabled = true } = {}, storage = globalThis.localStorage) {
  const existing = loadScopedAiRules(storage);
  const cleanText = cleanRuleText(text);
  const normScope = normaliseRuleScope(scope);
  if (!cleanText) return { rules: existing, added: false, rule: null };
  const duplicate = existing.find((r) => r.scope.toLowerCase() === normScope.toLowerCase() && r.text.toLowerCase() === cleanText.toLowerCase());
  if (duplicate) {
    if (!duplicate.enabled && enabled) {
      const updated = existing.map((r) => (r.id === duplicate.id ? { ...r, enabled: true } : r));
      const saved = saveScopedAiRules(updated, storage);
      return { rules: saved, added: true, rule: saved.find((r) => r.id === duplicate.id) || duplicate };
    }
    return { rules: existing, added: false, rule: duplicate };
  }
  const rule = {
    id: makeRuleId(normScope, cleanText),
    text: cleanText,
    scope: normScope,
    enabled: enabled !== false,
    createdAt: new Date().toISOString()
  };
  const saved = saveScopedAiRules([...existing, rule], storage);
  return { rules: saved, added: true, rule };
}

/** Toggle a scoped rule on or off by id. */
export function toggleScopedAiRule(id, enabled, storage = globalThis.localStorage) {
  const existing = loadScopedAiRules(storage);
  const next = existing.map((r) => (r.id === id ? { ...r, enabled: Boolean(enabled) } : r));
  return saveScopedAiRules(next, storage);
}

/** Update text, scope, or enabled flag of a scoped rule by id. */
export function updateScopedAiRule(id, patch = {}, storage = globalThis.localStorage) {
  const existing = loadScopedAiRules(storage);
  const next = existing.map((r) => {
    if (r.id !== id) return r;
    const text = patch.text !== undefined ? cleanRuleText(patch.text) : r.text;
    const scope = patch.scope !== undefined ? normaliseRuleScope(patch.scope) : r.scope;
    const enabled = patch.enabled !== undefined ? Boolean(patch.enabled) : r.enabled;
    return text ? { ...r, id: makeRuleId(scope, text), text, scope, enabled } : r;
  });
  return saveScopedAiRules(next, storage);
}

/** Delete a scoped rule by id. */
export function deleteScopedAiRule(id, storage = globalThis.localStorage) {
  const existing = loadScopedAiRules(storage);
  return saveScopedAiRules(existing.filter((r) => r.id !== id), storage);
}

/** Append one new personal AI rule (global) if non-empty and not already present. */
export function addAiRule(ruleText, storage = globalThis.localStorage) {
  const res = addScopedAiRule({ text: ruleText, scope: 'global' }, storage);
  return { rules: parseAiRules(res.rules), added: res.added };
}

/** Merge local and Drive-synced scoped rules without duplicates (remote first, local additions preserved). */
export function mergeScopedAiRules(localRules = [], remoteRules = []) {
  return normaliseScopedRules([
    ...(Array.isArray(remoteRules) ? remoteRules : []),
    ...(Array.isArray(localRules) ? localRules : [])
  ]);
}

/** Merge local and Drive-synced AI rules without case-insensitive duplicates (remote rules first, local additions preserved). */
export function mergeAiRules(localRules = [], remoteRules = []) {
  return parseAiRules([...(Array.isArray(remoteRules) ? remoteRules : []), ...(Array.isArray(localRules) ? localRules : [])]);
}

/** Filter enabled rules applicable to the current case's templates and organ systems. */
export function filterRulesForCase(rules = [], { templateIds = [], systems = [] } = {}) {
  const tSet = new Set((templateIds || []).map((t) => String(t || '').trim().toLowerCase()).filter(Boolean));
  const sSet = new Set((systems || []).map((s) => String(s || '').trim().toLowerCase()).filter(Boolean));
  return normaliseScopedRules(rules).filter((r) => {
    if (!r.enabled) return false;
    if (r.scope === 'global') return true;
    if (r.scope.startsWith('template:')) return tSet.has(r.scope.slice(9).toLowerCase());
    if (r.scope.startsWith('system:')) return sSet.has(r.scope.slice(7).toLowerCase());
    return false;
  });
}

/** Append the consultant's personal preference rules (strings or scoped objects) to any AI system prompt. */
export function appendRulesToSystem(system, rules = []) {
  const base = String(system ?? '');
  const list = parseAiRules(rules);
  if (!list.length) return base;
  return [
    base,
    '',
    'Consultant personal preferences (follow strictly unless contradicted by explicit clinical facts):',
    ...list.map((r) => `- ${r}`)
  ].join('\n');
}

/** Whether deterministic rule checks should flag American vs British spelling (false = Transatlantic UK+US accepted). */
export function loadEnforceBritish(storage = globalThis.localStorage) {
  try { return storage?.getItem(SPELLING_KEY) === 'true'; } catch { return false; }
}

export function saveEnforceBritish(on, storage = globalThis.localStorage) {
  const val = Boolean(on);
  try { storage?.setItem(SPELLING_KEY, val ? 'true' : 'false'); } catch { /* private mode */ }
  return val;
}

// ---------- Implicit PHI-free AI Telemetry Log ----------

const safeToken = (s, max = 64) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max);

export function loadAiLog(storage = globalThis.localStorage) {
  try {
    const raw = JSON.parse(storage?.getItem(LOG_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function clearAiLog(storage = globalThis.localStorage) {
  try { storage?.removeItem(LOG_KEY); } catch { /* private mode */ }
}

/**
 * Record one PHI-free AI interaction event (metadata only — never patient or report text).
 * `action`: 'run' | 'accepted' | 'applied' | 'dismissed' | 'undone' | 'flagged'
 */
export function recordAiEvent({
  workflow = '',
  action = '',
  templateId = '',
  model = '',
  seconds = 0,
  reason = '',
  tag = '',
  count = 0
} = {}, storage = globalThis.localStorage) {
  const wf = safeToken(workflow, 32).toLowerCase();
  const act = safeToken(action, 24).toLowerCase();
  if (!wf || !act) return null;

  const entry = {
    at: new Date().toISOString(),
    workflow: wf,
    action: act,
    ...(templateId ? { templateId: safeToken(templateId, 48) } : {}),
    ...(model ? { model: safeToken(model, 48) } : {}),
    ...(Number.isFinite(seconds) && seconds > 0 ? { seconds: Math.round(seconds * 10) / 10 } : {}),
    ...(reason && VALID_REASONS.has(reason) ? { reason } : {}),
    ...(tag ? { tag: safeToken(tag, 48) } : {}),
    ...(Number.isInteger(count) && count > 0 ? { count } : {})
  };

  const list = loadAiLog(storage);
  list.push(entry);
  const trimmed = list.length > MAX_LOG_EVENTS ? list.slice(list.length - MAX_LOG_EVENTS) : list;
  try { storage?.setItem(LOG_KEY, JSON.stringify(trimmed)); } catch { /* private mode */ }
  return entry;
}

/** Aggregate telemetry counts and latency by AI workflow for Settings / export. */
export function summariseAiLog(events = []) {
  const map = new Map();
  for (const e of events || []) {
    if (!e?.workflow || !e?.action) continue;
    let row = map.get(e.workflow);
    if (!row) {
      row = { workflow: e.workflow, runs: 0, accepted: 0, applied: 0, dismissed: 0, undone: 0, flagged: 0, totalSeconds: 0, timedRuns: 0 };
      map.set(e.workflow, row);
    }
    if (e.action === 'run') {
      row.runs++;
      if (Number.isFinite(e.seconds) && e.seconds > 0) { row.totalSeconds += e.seconds; row.timedRuns++; }
    } else if (e.action === 'accepted') row.accepted += e.count || 1;
    else if (e.action === 'applied') row.applied += e.count || 1;
    else if (e.action === 'dismissed') row.dismissed++;
    else if (e.action === 'undone') row.undone++;
    else if (e.action === 'flagged') row.flagged++;
  }
  const byWorkflow = [...map.values()].map((r) => ({
    workflow: r.workflow,
    runs: r.runs,
    accepted: r.accepted,
    applied: r.applied,
    dismissed: r.dismissed,
    undone: r.undone,
    flagged: r.flagged,
    avgSeconds: r.timedRuns ? Math.round((r.totalSeconds / r.timedRuns) * 10) / 10 : 0
  })).sort((a, b) => b.runs - a.runs || a.workflow.localeCompare(b.workflow));

  return { total: (events || []).length, byWorkflow };
}

/** Compact one-line summary for Settings › AI Feedback. */
export function formatAiLogSummary(events = []) {
  const s = summariseAiLog(events);
  if (!s.total) return 'No AI events logged yet on this browser.';
  const runs = s.byWorkflow.reduce((n, r) => n + r.runs, 0);
  const pos = s.byWorkflow.reduce((n, r) => n + r.accepted + r.applied, 0);
  const neg = s.byWorkflow.reduce((n, r) => n + r.dismissed + r.undone + r.flagged, 0);
  const parts = [`${runs} run${runs === 1 ? '' : 's'}`];
  if (pos) parts.push(`${pos} accepted/applied`);
  if (neg) parts.push(`${neg} dismissed/undone/flagged`);
  const top = s.byWorkflow.slice(0, 3).map((r) => `${r.workflow}:${r.runs}`).join(', ');
  return `${parts.join(' · ')}${top ? ` (${top})` : ''}.`;
}

/** Build a PHI-free JSON export payload of AI rules + telemetry summary + events. */
export function exportAiLogPayload(events = [], rules = []) {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    rules: parseAiRules(rules),
    summary: summariseAiLog(events),
    events: Array.isArray(events) ? events : []
  };
}
