// PathExam Reference Bridge & Entity Mapper (Phase 1B):
// Zero-PHI entity matching, synonym expansion, manual pin/relink overrides,
// coverage/scan-gap matrix computation, deep-link URL builders, Tailscale live sync,
// offline scan-gap queue, and optional zero-PHI Vertex AI batch mapping suggestions.

import { phiWarnings } from './docformat.js';

export const PATHEXAM_CATALOG_SCHEMA = 'pathexam-catalog/v1';
export const ENTITY_CATALOG_URL = 'assets/shared/entities.v1.json';
export const PATHEXAM_SETTINGS_KEY = 'signout.pathexam.settings.v1';
export const PATHEXAM_STATE_KEY = 'signout.pathexam.state.v1';

// Abbreviations & pathology synonyms (aligned with pathexam/app/wishlist.py ALIASES + WHO/CAP terms).
const ALIAS_MAP = {
  fsgs: 'focal segmental glomerulosclerosis',
  mpgn: 'membranoproliferative glomerulonephritis',
  mcd: 'minimal change disease',
  mn: 'membranous nephropathy',
  igan: 'iga nephropathy',
  gvhd: 'graft versus host disease',
  nsip: 'nonspecific interstitial pneumonia',
  uip: 'usual interstitial pneumonia',
  dad: 'diffuse alveolar damage',
  ards: 'diffuse alveolar damage',
  dcis: 'ductal carcinoma in situ',
  lcis: 'lobular carcinoma in situ',
  adh: 'atypical ductal hyperplasia',
  alh: 'atypical lobular hyperplasia',
  ilc: 'invasive lobular carcinoma',
  idc: 'invasive ductal carcinoma',
  nst: 'no special type',
  gcnis: 'germ cell neoplasia in situ',
  niftp: 'non invasive follicular thyroid neoplasm',
  ptc: 'papillary thyroid carcinoma',
  ftc: 'follicular thyroid carcinoma',
  mtc: 'medullary thyroid carcinoma',
  atc: 'anaplastic thyroid carcinoma',
  hsil: 'high grade squamous intraepithelial lesion',
  lsil: 'low grade squamous intraepithelial lesion',
  ais: 'adenocarcinoma in situ',
  ascus: 'atypical squamous cells of undetermined significance',
  asch: 'atypical squamous cells cannot exclude hsil',
  agc: 'atypical glandular cells',
  nilm: 'negative for intraepithelial lesion or malignancy',
  cin: 'cervical intraepithelial neoplasia',
  vin: 'vulvar intraepithelial neoplasia',
  dvin: 'differentiated vulvar intraepithelial neoplasia',
  sos: 'sinusoidal obstruction syndrome',
  mi: 'myocardial infarct',
  eos: 'eosinophilic',
  eoe: 'eosinophilic esophagitis',
  pv: 'polycythemia vera',
  et: 'essential thrombocythemia',
  pmf: 'primary myelofibrosis',
  mds: 'myelodysplastic',
  mpn: 'myeloproliferative',
  gist: 'gastrointestinal stromal tumor',
  rcc: 'renal cell carcinoma',
  ccrcc: 'clear cell renal cell carcinoma',
  prcc: 'papillary renal cell carcinoma',
  chrcc: 'chromophobe renal cell carcinoma',
  net: 'neuroendocrine tumor',
  nec: 'neuroendocrine carcinoma',
  minen: 'mixed neuroendocrine non neuroendocrine neoplasm',
  alcl: 'anaplastic large cell lymphoma',
  dlbcl: 'diffuse large b cell lymphoma',
  chl: 'classic hodgkin lymphoma',
  nlphl: 'nodular lymphocyte predominant hodgkin lymphoma',
  mzl: 'marginal zone lymphoma',
  mcl: 'mantle cell lymphoma',
  cll: 'chronic lymphocytic leukemia',
  sll: 'small lymphocytic lymphoma',
  tfh: 't follicular helper',
  cidp: 'chronic inflammatory demyelinating polyneuropathy',
  fvm: 'fetal vascular malperfusion',
  rcb: 'residual cancer burden',
  tma: 'thrombotic microangiopathy',
  aih: 'autoimmune hepatitis',
  pbc: 'primary biliary cholangitis',
  psc: 'primary sclerosing cholangitis',
  dili: 'drug induced liver injury',
  mash: 'metabolic dysfunction associated steatohepatitis',
  nash: 'steatohepatitis',
  masld: 'metabolic dysfunction associated steatotic liver disease',
  nafld: 'fatty liver disease',
  hcc: 'hepatocellular carcinoma',
  cca: 'cholangiocarcinoma',
  ihcca: 'intrahepatic cholangiocarcinoma',
  ipmn: 'intraductal papillary mucinous neoplasm',
  mcn: 'mucinous cystic neoplasm',
  pdac: 'pancreatic ductal adenocarcinoma',
  ssl: 'sessile serrated lesion',
  ssa: 'sessile serrated lesion',
  tsa: 'traditional serrated adenoma',
  ta: 'tubular adenoma',
  tva: 'tubulovillous adenoma',
  va: 'villous adenoma',
  ibd: 'inflammatory bowel disease',
  uc: 'ulcerative colitis',
  bcc: 'basal cell carcinoma',
  scc: 'squamous cell carcinoma',
  ak: 'actinic keratosis',
  gbm: 'glioblastoma',
  hgsc: 'high grade serous carcinoma',
  lgsc: 'low grade serous carcinoma',
  mmmt: 'carcinosarcoma',
  stic: 'serous tubal intraepithelial carcinoma',
  lbc: 'liquid based cytology',
  csf: 'cerebrospinal fluid',
  bal: 'bronchoalveolar lavage',
  ebus: 'endobronchial ultrasound',
  hp: 'helicobacter pylori',
  im: 'intestinal metaplasia',
  lvi: 'lymphovascular invasion'
};

// Phrase-level canonical rewrites bridging WHO/CAP terminology differences.
const PHRASE_SYNONYMS = [
  [/\binvasive\s+breast\s+carcinoma\s+of\s+no\s+special\s+type\b/g, 'invasive ductal carcinoma nst'],
  [/\binvasive\s+carcinoma\s+of\s+no\s+special\s+type\b/g, 'invasive ductal carcinoma nst'],
  [/\bductal\s+carcinoma\s+of\s+no\s+special\s+type\b/g, 'invasive ductal carcinoma nst'],
  [/\bsessile\s+serrated\s+(?:adenoma|polyp)\b/g, 'sessile serrated lesion'],
  [/\bhelicobacter[- ]like\s+organisms?\b/g, 'helicobacter pylori'],
  [/\bh\.?\s*pylori\b/g, 'helicobacter pylori'],
  [/\bnon[- ]small\s+cell\b/g, 'nsclc'],
  [/\bsmall\s+cell\s+neuroendocrine\s+carcinoma\b/g, 'small cell carcinoma'],
  [/\bendometrioid\s+adenocarcinoma\b/g, 'endometrioid carcinoma'],
  [/\bcolorectal\s+adenocarcinoma\b/g, 'colonic adenocarcinoma'],
  [/\bgastric\s+adenocarcinoma\b/g, 'stomach adenocarcinoma'],
  [/\burothelial\s+carcinoma\b/g, 'transitional cell carcinoma urothelial carcinoma'],
  [/\bmucoepidermoid\b/g, 'mucoepidermoid'],
  [/\bpleomorphic\s+adenoma\b/g, 'pleomorphic adenoma'],
  [/\bwarthin\s+tumor\b/g, 'warthin tumor']
];

const STOP_WORDS = new Set([
  'of', 'the', 'and', 'or', 'in', 'with', 'without', 'a', 'an', 'for', 'to', 'by', 'on', 'at', 'from',
  'not', 'otherwise', 'specified', 'nos', 'type', 'subtype', 'variant', 'pattern', 'grade', 'high', 'low',
  'classic', 'conventional', 'usual', 'primary', 'invasive', 'infiltrating', 'malignant', 'benign',
  'lesion', 'disease', 'syndrome', 'category', 'bethesda', 'milan', 'paris', 'who', 'cap', 'figo', 'ajcc',
  'i', 'ii', 'iii', 'iv', 'v', 'vi', '1', '2', '3', '4', '5', '6', 'see', 'comment'
]);

const GENERIC_HEAD_WORDS = new Set([
  'adenocarcinoma', 'carcinoma', 'sarcoma', 'lymphoma', 'melanoma', 'neoplasm', 'tumor',
  'adenoma', 'polyp', 'cyst', 'hyperplasia', 'dysplasia', 'inflammation', 'metastatic',
  'squamous', 'cell', 'neuroendocrine', 'gastritis', 'colitis', 'hepatitis', 'dermatitis',
  'nephropathy', 'rejection', 'granulomatous', 'chronic', 'acute', 'necrosis', 'fibrosis'
]);

// Map canonical system buckets across signout-app & PathExam for organ-system affinity checks.
function systemBucket(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return 'other';
  if (/cytolog|fna|fluid|effusion|csf|cervical_cyt|urine_cyt|respiratory_cyt/.test(s)) return 'cytology';
  if (/medical\s*renal|native\s*renal|glomerul|renal\s*biopsy/.test(s)) return 'medical_renal';
  if (/medical\s*liver|liver\s*biopsy|liver\s*allograft/.test(s)) return 'medical_liver';
  if (/gastro|gi\b|colon|rect|gastric|stomach|oesophag|esophag|duoden|bowel|appendi|anal|intestin|ibd|hirschsprung/.test(s)) return 'gi';
  if (/hepato|hpb|liver|pancrea|bile|gallbladder|ampull|cholangio/.test(s)) return 'hpb';
  if (/breast/.test(s)) return 'breast';
  if (/gyn|uter|endometr|cervi|ovar|vulv|vagin|fallopian|adnexa|placenta|obstet/.test(s)) return 'gyn';
  if (/genitourin|gu\b|prostat|bladder|urothel|kidney|renal|testis|peni|ureter|urethra|wilms/.test(s)) return 'gu';
  if (/thorac|lung|pleura|mediastin|thym/.test(s)) return 'thoracic';
  if (/head|neck|oral|laryn|pharyn|nasopharyn|sinonas|salivar|tonsil|ear|jaw|ent\b/.test(s)) return 'head_neck';
  if (/endocrin|thyroid|parathyroid|adrenal|pituitary/.test(s)) return 'endocrine';
  if (/skin|derm|melanoma|nail/.test(s)) return 'skin';
  if (/cns|neuro|brain|mening|gliom|pituitary/.test(s)) return 'cns';
  if (/bone|soft\s*tissue|sarcoma|ewing|joint|musculoskel/.test(s)) return 'bst';
  if (/haem|hem|lymph|spleen|marrow/.test(s)) return 'haem';
  if (/cardio|heart|aort|myocard/.test(s)) return 'cardiovascular';
  if (/frozen/.test(s)) return 'frozen';
  return 'other';
}

function systemsCompatible(signoutSys, pathexamSys) {
  const a = systemBucket(signoutSys);
  const b = systemBucket(pathexamSys);
  if (a === b) return true;
  if (a === 'other' || b === 'other') return true;
  if ((a === 'medical_renal' && b === 'gu') || (a === 'gu' && b === 'medical_renal')) return true;
  if ((a === 'medical_liver' && b === 'hpb') || (a === 'hpb' && b === 'medical_liver')) return true;
  if ((a === 'gi' && b === 'hpb') || (a === 'hpb' && b === 'gi')) return false;
  if (a === 'frozen') return true;
  return false;
}

/** Normalise pathology text (UK/US spelling, dashes, abbreviations, phrase synonyms). */
export function normalisePathologyText(text) {
  let s = String(text ?? '')
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/\btumour/g, 'tumor')
    .replace(/\boesophag/g, 'esophag')
    .replace(/\bhaem/g, 'hem')
    .replace(/\bleukaem/g, 'leukem')
    .replace(/\bseborrhoe/g, 'seborrhe')
    .replace(/\bphaeo/g, 'pheo')
    .replace(/\bgynae/g, 'gyne')
    .replace(/\bfoet/g, 'fet')
    .replace(/\boedema/g, 'edema')
    .replace(/\banaemi/g, 'anemi')
    .replace(/\bdiarrhoe/g, 'diarrhe')
    .replace(/\bkeratinising\b/g, 'keratinizing')
    .replace(/\bfibrosing\b/g, 'fibrosing')
    .replace(/\bmorphoea\b/g, 'morphea');

  for (const [re, rep] of PHRASE_SYNONYMS) s = s.replace(re, rep);
  s = s.replace(/[^a-z0-9+/]+/g, ' ').trim();
  if (!s) return '';
  const expanded = s.split(/\s+/).map((tok) => ALIAS_MAP[tok] || tok).join(' ');
  return expanded.replace(/\s+/g, ' ').trim();
}

function stemToken(w) {
  if (w.length <= 4) return w;
  for (const suf of ['itides', 'omas', 'oses', 'ies', 'ing', 'ous', 'ic', 'al', 'es', 's']) {
    if (w.endsWith(suf) && w.length - suf.length >= 4) return w.slice(0, -suf.length);
  }
  return w;
}

function significantTokens(normText) {
  return normText
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
    .map(stemToken);
}

/** Strip trailing qualifiers / parentheticals to get a clean PathExam browse search term. */
export function searchTermForEntity(label) {
  return String(label ?? '')
    .replace(/\s*\([^)]{0,60}\)\s*/g, ' ')
    .replace(/^(?:Bethesda|Milan|Paris|TIS|WHO)\s+[IVX0-9]+[a-z]?\s*[-–—:]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------- URL & Settings ----------

/** Validate and canonicalise a PathExam base URL (`https://...` or loopback `http://127.0.0.1:...`). */
export function normalisePathExamUrl(raw) {
  const s = String(raw ?? '').trim().replace(/\/+$/, '');
  if (!s) return '';
  try {
    const u = new URL(s);
    const isHttps = u.protocol === 'https:';
    const isLoopbackHttp = u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]');
    if (!isHttps && !isLoopbackHttp) return '';
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
}

export function buildCaseUrl(baseUrl, caseId) {
  const base = normalisePathExamUrl(baseUrl);
  const id = Number(caseId);
  if (!base || !Number.isInteger(id) || id <= 0) return '';
  return `${base}/#case/${id}`;
}

export function buildBrowseUrl(baseUrl, { q = '', system = '' } = {}) {
  const base = normalisePathExamUrl(baseUrl);
  if (!base) return '';
  const params = new URLSearchParams();
  if (q) params.set('q', String(q).trim());
  if (system) params.set('system', String(system).trim());
  const qs = params.toString();
  return qs ? `${base}/#browse?${qs}` : `${base}/#browse`;
}

export function buildLessonUrl(baseUrl, slug) {
  const base = normalisePathExamUrl(baseUrl);
  const clean = String(slug ?? '').trim();
  if (!base || !clean) return '';
  return `${base}/#learn/${encodeURIComponent(clean)}`;
}

export function loadPathExamSettings() {
  try {
    const raw = localStorage.getItem(PATHEXAM_SETTINGS_KEY);
    if (!raw) return { baseUrl: '', token: '' };
    const parsed = JSON.parse(raw);
    return {
      baseUrl: normalisePathExamUrl(parsed?.baseUrl || ''),
      token: typeof parsed?.token === 'string' ? parsed.token.trim() : ''
    };
  } catch {
    return { baseUrl: '', token: '' };
  }
}

export function savePathExamSettings({ baseUrl = '', token = '' } = {}) {
  const next = {
    baseUrl: normalisePathExamUrl(baseUrl),
    token: String(token ?? '').trim()
  };
  try { localStorage.setItem(PATHEXAM_SETTINGS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

// ---------- Zero-PHI Catalog & Local/Drive State ----------

export function emptyPathExamState() {
  return {
    version: 1,
    updatedAt: '',
    catalog: null,
    overrides: {},
    pendingScanFlags: []
  };
}

/** Validate and strictly whitelist a zero-PHI `pathexam-catalog/v1` payload. */
export function normalisePathExamCatalog(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (raw.schema !== PATHEXAM_CATALOG_SCHEMA) return null;
  const rawEntities = Array.isArray(raw.entities) ? raw.entities : [];
  const entities = [];
  for (const e of rawEntities) {
    if (!e || typeof e !== 'object') continue;
    const label = String(e.label ?? '').trim();
    const key = String(e.key ?? '').trim() || normalisePathologyText(label);
    if (!label || !key) continue;
    const caseIds = Array.isArray(e.caseIds)
      ? e.caseIds.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)
      : [];
    const count = Number.isFinite(Number(e.count)) ? Math.max(0, Math.round(Number(e.count))) : caseIds.length;
    entities.push({
      key,
      label,
      system: String(e.system ?? 'Other').trim() || 'Other',
      isCytology: Boolean(e.isCytology),
      isMedical: Boolean(e.isMedical),
      isFrozen: Boolean(e.isFrozen),
      count,
      caseIds,
      lessonSlugs: Array.isArray(e.lessonSlugs) ? e.lessonSlugs.map((s) => String(s).trim()).filter(Boolean) : []
    });
  }
  const systems = {};
  if (raw.systems && typeof raw.systems === 'object' && !Array.isArray(raw.systems)) {
    for (const [k, v] of Object.entries(raw.systems)) {
      const n = Number(v);
      if (k && Number.isFinite(n) && n >= 0) systems[k] = Math.round(n);
    }
  }
  const lessons = Array.isArray(raw.lessons)
    ? raw.lessons
      .filter((l) => l && typeof l.slug === 'string' && l.slug.trim())
      .map((l) => ({
        slug: l.slug.trim(),
        title: String(l.title || l.slug).trim(),
        system: String(l.system || '').trim()
      }))
    : [];
  const signoutFlags = Array.isArray(raw.signoutFlags)
    ? raw.signoutFlags
      .filter((f) => f && typeof f.entity === 'string' && f.entity.trim())
      .map((f) => ({
        id: Number(f.id) || 0,
        key: String(f.key || '').trim(),
        entity: f.entity.trim(),
        templateId: String(f.templateId || '').trim(),
        system: String(f.system || '').trim(),
        priority: String(f.priority || 'high').trim(),
        note: String(f.note || '').trim()
      }))
    : [];

  return {
    schema: PATHEXAM_CATALOG_SCHEMA,
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : '',
    totalSlides: Number.isFinite(Number(raw.totalSlides)) ? Math.max(0, Math.round(Number(raw.totalSlides))) : entities.reduce((s, e) => s + e.count, 0),
    totalEntities: entities.length,
    systems,
    entities,
    wishlist: raw.wishlist && raw.wishlist.schema === 'pathexam-wishlist/v1' ? raw.wishlist : null,
    signoutFlags,
    lessons
  };
}

export function normalisePathExamState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyPathExamState();
  const overrides = {};
  if (raw.overrides && typeof raw.overrides === 'object' && !Array.isArray(raw.overrides)) {
    for (const [k, v] of Object.entries(raw.overrides)) {
      if (!k || !v || typeof v !== 'object') continue;
      const keys = Array.isArray(v.keys) ? v.keys.map((s) => String(s).trim()).filter(Boolean) : [];
      if (v.key && typeof v.key === 'string' && !keys.includes(v.key.trim())) keys.unshift(v.key.trim());
      overrides[k] = {
        keys,
        query: typeof v.query === 'string' ? v.query.trim() : '',
        ignore: Boolean(v.ignore)
      };
    }
  }
  const pendingScanFlags = Array.isArray(raw.pendingScanFlags)
    ? raw.pendingScanFlags
      .filter((f) => f && typeof f.entity === 'string' && f.entity.trim())
      .map((f) => ({
        entity: f.entity.trim(),
        templateId: String(f.templateId || '').trim(),
        system: String(f.system || '').trim(),
        priority: String(f.priority || 'high').trim(),
        note: String(f.note || '').trim(),
        flaggedAt: String(f.flaggedAt || '')
      }))
    : [];
  return {
    version: 1,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    catalog: normalisePathExamCatalog(raw.catalog),
    overrides,
    pendingScanFlags
  };
}

export function loadLocalPathExamState() {
  try {
    const raw = localStorage.getItem(PATHEXAM_STATE_KEY);
    if (!raw) return emptyPathExamState();
    return normalisePathExamState(JSON.parse(raw));
  } catch {
    return emptyPathExamState();
  }
}

export function saveLocalPathExamState(st) {
  const clean = normalisePathExamState(st);
  clean.updatedAt = clean.updatedAt || new Date().toISOString();
  const raw = JSON.stringify(clean);
  try {
    localStorage.setItem(PATHEXAM_STATE_KEY, raw);
  } catch {
    try {
      localStorage.removeItem?.('signout.observatory.cohort.v1');
      localStorage.setItem(PATHEXAM_STATE_KEY, raw);
    } catch { /* ignore */ }
  }
  return clean;
}

export function overrideKeyFor(templateId, option) {
  return `${String(templateId || '').trim()}::${normalisePathologyText(option)}`;
}

// ---------- Deterministic Entity Matching ----------

export function coverageBand(count) {
  const n = Number(count) || 0;
  if (n <= 0) return 'gap';
  if (n === 1) return 'thin';
  return 'covered';
}

/** Pre-index a normalised PathExam catalog for fast repeated matching across 2,200+ entities. */
export function indexPathExamCatalog(catalog) {
  const norm = normalisePathExamCatalog(catalog);
  if (!norm) return null;
  const byKey = new Map();
  const indexed = norm.entities.map((e) => {
    const normLabel = normalisePathologyText(e.label);
    const tokens = significantTokens(normLabel);
    const tokenSet = new Set(tokens);
    const rec = { ...e, normLabel, tokens, tokenSet };
    byKey.set(e.key, rec);
    return rec;
  });
  return { catalog: norm, byKey, indexed };
}

/**
 * Match one template diagnostic entity (`{ templateId, option, system, isCytology }`)
 * against a PathExam catalog (or pre-built index) with manual pin/relink overrides.
 */
export function matchEntityToCatalog(entity, catalogOrIndex, overrides = {}) {
  const option = String(entity?.option ?? '').trim();
  const templateId = String(entity?.templateId ?? '').trim();
  const system = String(entity?.system ?? '').trim();
  const isCytology = Boolean(entity?.isCytology);
  const query = searchTermForEntity(option);

  const index = catalogOrIndex && catalogOrIndex.byKey
    ? catalogOrIndex
    : indexPathExamCatalog(catalogOrIndex);

  if (!index || !option) {
    return {
      option, templateId, system, isCytology,
      band: 'gap', count: 0, matchType: 'none',
      matchedEntries: [], caseIds: [], lessonSlugs: [],
      query, override: null
    };
  }

  // 1. Manual pin / relink override wins unconditionally
  const ovKey = overrideKeyFor(templateId, option);
  const ov = overrides?.[ovKey] || null;
  if (ov) {
    if (ov.ignore) {
      return {
        option, templateId, system, isCytology,
        band: 'covered', count: 0, matchType: 'ignored',
        matchedEntries: [], caseIds: [], lessonSlugs: [],
        query: ov.query || query, override: ov
      };
    }
    const pinnedEntries = (ov.keys || []).map((k) => index.byKey.get(k)).filter(Boolean);
    const caseIds = [...new Set(pinnedEntries.flatMap((e) => e.caseIds))];
    const lessonSlugs = [...new Set(pinnedEntries.flatMap((e) => e.lessonSlugs))];
    const count = pinnedEntries.reduce((s, e) => s + e.count, 0);
    return {
      option, templateId, system, isCytology,
      band: coverageBand(count), count, matchType: 'pinned',
      matchedEntries: pinnedEntries, caseIds, lessonSlugs,
      query: ov.query || pinnedEntries[0]?.label || query, override: ov
    };
  }

  // 2. Deterministic matching with organ-system affinity + cytology separation
  const normOpt = normalisePathologyText(option);
  const normClean = normalisePathologyText(query);
  const optTokens = significantTokens(normClean || normOpt);
  const optSet = new Set(optTokens);
  const specificTokens = optTokens.filter((t) => !GENERIC_HEAD_WORDS.has(t) && t.length >= 3);
  const isGenericOnly = specificTokens.length === 0;

  const hits = [];
  for (const entry of index.indexed) {
    // Strict cytology separation
    const entryIsCyto = entry.isCytology || systemBucket(entry.system) === 'cytology';
    if (isCytology !== entryIsCyto) continue;

    const sysCompat = systemsCompatible(system, entry.system);
    if (!sysCompat) {
      // Never allow cross-organ match on generic histological terms or single-token terms
      if (isGenericOnly || specificTokens.length < 2) continue;
    }

    let score = 0;
    let matchType = 'none';

    if (entry.normLabel === normOpt || (normClean && entry.normLabel === normClean)) {
      score = sysCompat ? 100 : 78;
      matchType = 'exact';
    } else if (
      normClean.length >= 6
      && (entry.normLabel.includes(normClean) || normClean.includes(entry.normLabel))
      && (!isGenericOnly || sysCompat)
      && Math.min(entry.normLabel.length, normClean.length) >= 6
    ) {
      const lenRatio = Math.min(entry.normLabel.length, normClean.length) / Math.max(entry.normLabel.length, normClean.length);
      if (lenRatio >= 0.48 && (sysCompat || specificTokens.length >= 2)) {
        score = Math.round((sysCompat ? 82 : 66) + lenRatio * 12);
        matchType = 'synonym';
      }
    }

    if (score === 0 && optTokens.length > 0 && entry.tokens.length > 0) {
      let overlap = 0;
      let specOverlap = 0;
      for (const tok of optSet) {
        if (entry.tokenSet.has(tok)) {
          overlap += 1;
          if (!GENERIC_HEAD_WORDS.has(tok) && tok.length >= 3) specOverlap += 1;
        }
      }
      if (overlap > 0) {
        const recallOpt = overlap / optSet.size;
        const recallEnt = overlap / entry.tokenSet.size;
        const f1 = (2 * recallOpt * recallEnt) / (recallOpt + recallEnt);
        const passesSpecific = isGenericOnly
          ? (sysCompat && recallOpt >= 0.99 && recallEnt >= 0.75)
          : (specOverlap >= Math.min(specificTokens.length, 2) || (specificTokens.length === 1 && specOverlap === 1 && recallOpt >= 0.66));
        if (passesSpecific && f1 >= 0.6 && (sysCompat || (specOverlap >= 2 && f1 >= 0.78))) {
          score = Math.round(f1 * (sysCompat ? 85 : 70));
          matchType = 'token';
        }
      }
    }

    if (score >= 58) {
      hits.push({ entry, score, matchType });
    }
  }

  hits.sort((a, b) => b.score - a.score || b.entry.count - a.entry.count);
  // Keep top tier matches (within 12 pts of best score, capped at 5 distinct catalog groups)
  const bestScore = hits[0]?.score || 0;
  const kept = hits.filter((h) => h.score >= Math.max(60, bestScore - 12)).slice(0, 5);
  const matchedEntries = kept.map((h) => h.entry);
  const caseIds = [...new Set(matchedEntries.flatMap((e) => e.caseIds))];
  const lessonSlugs = [...new Set(matchedEntries.flatMap((e) => e.lessonSlugs))];
  const count = matchedEntries.reduce((s, e) => s + e.count, 0);

  return {
    option, templateId, system, isCytology,
    band: coverageBand(count),
    count,
    matchType: kept[0]?.matchType || 'none',
    matchedEntries,
    caseIds,
    lessonSlugs,
    query,
    override: null
  };
}

// ---------- Coverage & Scan-Gap Matrix ----------

/** Compute organ-by-organ and template-by-template coverage matrix across all entities. */
export function computeCoverageReport(entityCatalog, pathexamCatalog, overrides = {}, pendingScanFlags = []) {
  const templatesRaw = Array.isArray(entityCatalog?.templates) ? entityCatalog.templates : [];
  const index = indexPathExamCatalog(pathexamCatalog);

  // Build quick lookup of PathExam Wish-List priority entity terms & flagged keys
  const wlTerms = [];
  if (pathexamCatalog?.wishlist?.entities) {
    for (const w of pathexamCatalog.wishlist.entities) {
      const terms = [w.name, ...(w.keywords || [])].map(normalisePathologyText).filter((t) => t.length >= 4);
      wlTerms.push({ name: w.name, priority: w.priority || 'normal', terms });
    }
  }
  const flaggedSet = new Set([
    ...(pathexamCatalog?.signoutFlags || []).map((f) => normalisePathologyText(f.entity)),
    ...(pendingScanFlags || []).map((f) => normalisePathologyText(f.entity))
  ]);

  const bySystem = new Map();
  const templates = [];
  let totalEntities = 0;
  let covered = 0;
  let thin = 0;
  let gap = 0;

  for (const tpl of templatesRaw) {
    if (!tpl.entities || tpl.entities.length === 0) continue;
    const rows = [];
    let tCovered = 0;
    let tThin = 0;
    let tGap = 0;

    for (const ent of tpl.entities) {
      const m = matchEntityToCatalog(
        { templateId: tpl.id, option: ent.option, system: tpl.system, isCytology: tpl.isCytology },
        index,
        overrides
      );
      const normOpt = normalisePathologyText(ent.option);
      const isWishlistPriority = wlTerms.some((w) => w.terms.some((t) => t === normOpt || (t.length >= 7 && (normOpt.includes(t) || t.includes(normOpt)))));
      const isFlagged = flaggedSet.has(normOpt);
      rows.push({
        fieldId: ent.fieldId,
        option: ent.option,
        templateId: tpl.id,
        templateName: tpl.name,
        system: tpl.system,
        isCytology: tpl.isCytology,
        ...m,
        isWishlistPriority,
        isFlagged
      });
      totalEntities += 1;
      if (m.band === 'covered') { covered += 1; tCovered += 1; }
      else if (m.band === 'thin') { thin += 1; tThin += 1; }
      else { gap += 1; tGap += 1; }
    }

    const sysKey = tpl.system || 'Other';
    if (!bySystem.has(sysKey)) bySystem.set(sysKey, { system: sysKey, total: 0, covered: 0, thin: 0, gap: 0, templates: 0 });
    const sRec = bySystem.get(sysKey);
    sRec.total += rows.length;
    sRec.covered += tCovered;
    sRec.thin += tThin;
    sRec.gap += tGap;
    sRec.templates += 1;

    templates.push({
      id: tpl.id,
      name: tpl.name,
      system: sysKey,
      isCytology: tpl.isCytology,
      hasReference: tpl.hasReference,
      primaryFieldId: tpl.primaryFieldId,
      total: rows.length,
      covered: tCovered,
      thin: tThin,
      gap: tGap,
      rows
    });
  }

  const systems = [...bySystem.values()]
    .map((s) => ({
      ...s,
      pctCovered: s.total ? Math.round((100 * s.covered) / s.total) : 0,
      pctAny: s.total ? Math.round((100 * (s.covered + s.thin)) / s.total) : 0
    }))
    .sort((a, b) => a.pctCovered - b.pctCovered || b.gap - a.gap);

  return {
    hasCatalog: Boolean(index),
    totalSlides: index?.catalog?.totalSlides || 0,
    catalogEntityCount: index?.catalog?.totalEntities || 0,
    generatedAt: index?.catalog?.generatedAt || '',
    totalEntities,
    covered,
    thin,
    gap,
    pctCovered: totalEntities ? Math.round((100 * covered) / totalEntities) : 0,
    pctAny: totalEntities ? Math.round((100 * (covered + thin)) / totalEntities) : 0,
    systems,
    templates
  };
}

// ---------- Live Tailscale Sync & Flag Push ----------

export async function fetchLiveCatalog({ baseUrl, token = '', fetchImpl = globalThis.fetch } = {}) {
  const base = normalisePathExamUrl(baseUrl);
  if (!base) throw new Error('Enter your PathExam URL in Settings first (e.g. https://your-mac.tailnet.ts.net).');
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token.trim()}`;
  const url = `${base}/api/export/signout-catalog.json`;
  let res;
  try {
    res = await fetchImpl(url, { method: 'GET', headers, mode: 'cors', credentials: token ? 'omit' : 'include' });
  } catch {
    throw new Error('Could not reach PathExam from this workstation (off Tailscale or PathExam not running). Use Import catalog JSON or sync from your Mac.');
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error('PathExam refused sync (401/403). Run `python app/security.py catalog-token` on your Mac mini and paste the scoped token in Settings, or use Download/Import catalog JSON.');
  }
  if (!res.ok) throw new Error(`PathExam sync failed (HTTP ${res.status}).`);
  const raw = await res.json();
  const norm = normalisePathExamCatalog(raw);
  if (!norm) throw new Error('PathExam returned an unexpected catalog format.');
  return norm;
}

export async function pushScanFlag({ baseUrl = '', token = '', flag, fetchImpl = globalThis.fetch } = {}) {
  const entity = String(flag?.entity ?? '').trim();
  if (!entity) throw new Error('Entity name is required.');
  const payload = {
    entity,
    templateId: String(flag?.templateId ?? '').trim(),
    system: String(flag?.system ?? '').trim(),
    priority: String(flag?.priority ?? 'high').trim(),
    note: String(flag?.note ?? '').trim()
  };
  const phi = phiWarnings({ flag: JSON.stringify(payload) });
  if (phi.length > 0) {
    throw new Error(`Flag blocked by privacy guard: ${phi.join('; ')}`);
  }
  const base = normalisePathExamUrl(baseUrl);
  if (!base || !token) return { sent: false, queued: true, flag: { ...payload, flaggedAt: new Date().toISOString() } };
  try {
    const res = await fetchImpl(`${base}/api/wishlist/flag`, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token.trim()}`
      },
      body: JSON.stringify(payload)
    });
    if (res.ok) return { sent: true, queued: false, flag: { ...payload, flaggedAt: new Date().toISOString() } };
  } catch { /* off Tailscale -> fall through to queue */ }
  return { sent: false, queued: true, flag: { ...payload, flaggedAt: new Date().toISOString() } };
}

// ---------- On-Demand Zero-PHI Vertex AI Batch Suggester ----------

/**
 * Build a strictly zero-PHI prompt asking Gemini to propose mappings from unmapped
 * signout-app template entities to existing PathExam catalog keys.
 */
export function buildAiSuggestPrompt(unmappedRows, pathexamCatalog, { maxBatch = 35 } = {}) {
  const batch = (unmappedRows || []).slice(0, maxBatch).map((r) => ({
    id: overrideKeyFor(r.templateId, r.option),
    template: r.templateName || r.templateId,
    system: r.system,
    cytology: Boolean(r.isCytology),
    entity: r.option
  }));
  const catalogList = (pathexamCatalog?.entities || []).map((e) => ({
    key: e.key,
    label: e.label,
    system: e.system,
    cytology: Boolean(e.isCytology),
    count: e.count
  }));
  const promptText = [
    'You are an anatomical pathology ontology mapper.',
    'Map each unmapped reporting-template entity below to 0, 1, or 2 EXACT matching keys from the user\'s PathExam slide catalog.',
    'Rules:',
    '1. NEVER invent catalog keys — only return keys present in `catalog`.',
    '2. Respect organ system and cytology separation (cytology entities match cytology slides only).',
    '3. Only map genuine histopathological equivalents/synonyms (e.g. WHO 5th ed vs legacy name). Leave genuinely absent entities unmapped (omit them).',
    '4. Return STRICT JSON ONLY: {"suggestions":[{"id":"<entity id>","keys":["<catalog.key>"],"reason":"<short reason>"}]}',
    '',
    'UNMAPPED_ENTITIES:',
    JSON.stringify(batch),
    '',
    'CATALOG:',
    JSON.stringify(catalogList)
  ].join('\n');

  const phi = phiWarnings({ prompt: promptText });
  if (phi.length > 0) throw new Error(`AI suggest blocked by PHI guard: ${phi.join('; ')}`);
  return { promptText, batchCount: batch.length };
}

export function parseAiSuggestResponse(rawText, pathexamCatalog) {
  const validKeys = new Set((pathexamCatalog?.entities || []).map((e) => e.key));
  const text = String(rawText ?? '').trim();
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return [];
  let parsed;
  try { parsed = JSON.parse(jsonMatch[0]); } catch { return []; }
  const items = Array.isArray(parsed?.suggestions) ? parsed.suggestions : [];
  const out = [];
  for (const it of items) {
    if (!it || typeof it.id !== 'string' || !Array.isArray(it.keys)) continue;
    const keys = it.keys.map((k) => String(k).trim()).filter((k) => validKeys.has(k));
    if (keys.length === 0) continue;
    out.push({
      id: it.id.trim(),
      keys,
      reason: String(it.reason || '').trim().slice(0, 140)
    });
  }
  return out;
}

/** Lazy-fetch `assets/shared/entities.v1.json` (never called on startup). */
export async function loadEntityCatalog({ url = ENTITY_CATALOG_URL, fetchImpl = globalThis.fetch } = {}) {
  const res = await fetchImpl(url);
  if (!res || !res.ok) throw new Error(`Could not load template entity catalog (${res?.status || 'network'})`);
  return res.json();
}
