// Sign-out UI: renders any schema in the registry, keeps case state, previews the report live.

import { loadManifest, loadPlanned, loadTemplate, setAssetErrorRecovery } from './registry.js';
import { startOffline, offlineRunning, releaseReady, handOver, recoverFromStaleRelease } from './offline.js';
import { rowGroups, standalonePlanned, biopsyRow, groupBySystem, selectorGroups, rankTemplates, labelOf, isBiopsy, pushRecent, togglePin, rowOfKind, KIND_LABEL } from './picker.js';
import {
  createCase, createPart, defaultValues, relabel, isVisible, optionsFor, normalisePart, generateCase, caseOptions, templateIdOf, templatesInUse, snippetsFor, toggleOption, applyPreset,
  applyLinkedDefaults, applyDerived
} from './engine.js';
import { loadDraft, setDraftOwner, saveCase as storeSaveCase, clearCase, copyText } from './store.js';
import { loadConfig, saveConfig, accountConfig, rememberForAccount } from './config.js';
import { getToken, fetchUserInfo, isSignedIn, currentUser, signOut, consumeRedirect, setActiveAction, renewalDue, renewSignIn, gfetchQuiet } from './gauth.js';
import { gateEnabled, gateState, parseAllowList, formatAllowList, BUILT_IN_ALLOWED, emailDigest, canonicalEmail } from './gate.js';
import { saveCase as driveSave, listCases, openCase as driveOpen, setCaseStatus, deleteCase as driveDelete, lookupDocUrl, loadDriveAiRules, saveDriveAiRules, loadDrivePathExamState, saveDrivePathExamState, fetchCohortRows, loadDriveReferenceAtlas, fetchDriveMediaBlob } from './drive.js';
import { normaliseAccession, accessionsMatch, phiWarnings, STATUSES, statusOf } from './docformat.js';
import { buildPayload, payloadKeys, payloadLabel, parseHarvest, nextCaptureTarget, PAYLOAD_KEYS, MICRO_DX_KEYS } from './lisbridge.js';
import {
  filterAccessionMatches, findExactAccessionRow, assessAccessionSwitch, signAndNewHoldPrompt,
  OPEN_WORKLIST_FILTERS, classifyCaseWorklist, countWorklistBuckets, filterWorklistCases,
  findNextReadyCase, detectCapturedDuplicate, mergeCapturedFieldsIntoCase
} from './caseopen.js';
import { parseIntake, matchParts, presetValues, deriveTitle, MAX_PARTS, GENERIC_ID } from './intake.js';
import { applyMacroToCase } from './macroparse.js';
import { britishise } from './style.js';
import { spanFull, groupProgress as progressOf } from './formlayout.js';
import { organIcon, mountOrganSprite } from './organicons.js';
import {
  SECTIONS as PROOF_SECTIONS, reportSections, ruleChecks, buildPrompt, parseReply, vetReply, newRecord, openItems, groupEditsAsRewrites, recordSummary, changedSince, applyEdit,
  fingerprint, sectionOf, KIND_LABEL as PROOF_KIND, MODEL_NAME, formTerms, factChange, rewriteChanges, checkTicked, tickedText
} from './proofread.js';
import { writeBack, carryPatches, carryText, blockText, showValue, patchFor } from './writeback.js';
import {
  loadSettings as loadProofSettings, saveSettings as saveProofSettings, loadBridgeSync, saveBridgeSync,
  status as hanSlideStatus, proofread as hanSlideProofread, describeStatus, normaliseCode,
  isBridgeV2, hasCapability, clinicalFocus, clinicalScores, clinicalCompleteness, clinicalJump, teachingExport,
  stashPendingCase, clearPendingCase, takePendingCase, stripCaseParam
} from './hanslide.js';
import { loadWishlist, matchWishlist, normaliseWishlist } from './wishlist.js';
import {
  loadPathExamSettings, savePathExamSettings, loadLocalPathExamState, saveLocalPathExamState,
  normalisePathExamCatalog, normalisePathExamState, indexPathExamCatalog, matchEntityToCatalog,
  overrideKeyFor, fetchLiveCatalog, pushScanFlag, loadEntityCatalog
} from './pathexam.js';
import { loadVertexSettings, saveVertexSettings, vertexStatus, vertexProofread, vertexExtract, vertexAudit, vertexReviewChat, vertexDraft, vertexIhc, describeVertexStatus, VERTEX_PROOFREAD_SYSTEM_PROMPT } from './vertexai.js';
import { isAuditEligible, hasCpcContext, AUDIT_RESPONSE_SCHEMA, buildAuditPrompt, parseAuditReply, vetAuditFindings, applyAuditFieldPatch, makeAuditRecord, auditChangedSections } from './aiaudit.js';
import { spliceEditedBlocks } from './reconcile.js';
import {
  computeReadiness, makeReadinessRecord, BAND_META,
  HOLD_REASONS, partStatusOf, partTagFor, partHoldReasonsOf, togglePartHoldReason, partPendingStainsOf,
  formatPartHoldDetail, summarisePartStatuses, nextPendingPartIndex
} from './readiness.js';
import {
  FLAG_REASONS, loadAiRules, saveAiRules, addAiRule, formatAiRules, appendRulesToSystem,
  loadScopedAiRules, saveScopedAiRules, addScopedAiRule, toggleScopedAiRule, deleteScopedAiRule,
  mergeScopedAiRules, filterRulesForCase, loadEnforceBritish, saveEnforceBritish,
  loadAiLog, clearAiLog, recordAiEvent, formatAiLogSummary, exportAiLogPayload
} from './aifeedback.js';
import { loadFestivePrefs, saveFestivePrefs, getFestiveTheme, formatFestiveToast } from './festive-data.js';

function triggerStaleReleaseRecovery() {
  return recoverFromStaleRelease({
    beforeReload: () => {
      state.leaving = true;
      if (state.caseState) cacheCase(state.caseState);
      leaveNote('Updated to the latest release');
    }
  });
}
setAssetErrorRecovery(triggerStaleReleaseRecovery);

/** Memoised dynamic import() wrapper with stale-release recovery if a chunk hash rotated. */
function makeLazyLoader(importer) {
  let promise = null;
  return () => {
    if (!promise) {
      promise = importer().catch(async (err) => {
        promise = null;
        await triggerStaleReleaseRecovery();
        throw err;
      });
    }
    return promise;
  };
}

// Lazy-loaded Observatory & PathExam UI + cohort analytics (never loaded on initial startup).
let obsUiMod = null;
let obsEngineMod = null;
let obsController = null;
const loadObservatoryUi = makeLazyLoader(async () => {
  obsUiMod = await import('./observatoryui.js');
  return obsUiMod;
});
const loadObservatoryEngine = makeLazyLoader(async () => {
  obsEngineMod = await import('./observatory.js');
  return obsEngineMod;
});

// Lazy-loaded on-demand modals, calculators, bridge receivers, and AI prompt/schema bundles.
let dishCalcMod = null;
const needsDishCalc = (s) => (s?.fields || []).some((f) => f.type === 'dishCounter');
const loadDishCalc = makeLazyLoader(async () => {
  dishCalcMod = await import('../generators/dish_calculator.js');
  return dishCalcMod;
});

let prostateCalcMod = null;
const needsProstateCalc = (s) => (s?.fields || []).some((f) => f.type === 'prostateCoreCalc' || f.type === 'prostateSingleCoreCalc');
const loadProstateCalc = makeLazyLoader(async () => {
  prostateCalcMod = await import('../generators/prostate_calculator.js');
  return prostateCalcMod;
});

let frozenBatchMod = null;
const loadFrozenBatch = makeLazyLoader(async () => {
  frozenBatchMod = await import('./frozenbatch.js');
  return frozenBatchMod;
});

const loadPanels = makeLazyLoader(async () => {
  const [panels, suggestMod] = await Promise.all([import('./panels.js'), import('./suggest.js')]);
  return { ...panels, ...suggestMod };
});

let bridgeScoresMod = null;
const loadBridgeScores = makeLazyLoader(async () => {
  bridgeScoresMod = await import('./bridgescores.js');
  return bridgeScoresMod;
});

let holdStainsMod = null;
const loadHoldStains = makeLazyLoader(async () => {
  const [hs, inv] = await Promise.all([import('./holdstains.js'), import('./ihcinventory.js')]);
  holdStainsMod = { ...hs, ...inv };
  return holdStainsMod;
});

let priorLookupMod = null;
const loadPriorLookup = makeLazyLoader(async () => {
  priorLookupMod = await import('./priorlookup.js');
  return priorLookupMod;
});

let teachingExportMod = null;
const loadTeachingExport = makeLazyLoader(async () => {
  teachingExportMod = await import('./teachingexport.js');
  return teachingExportMod;
});

let examPracticeMod = null;
const loadExamPractice = makeLazyLoader(async () => {
  examPracticeMod = await import('./exampractice.js');
  return examPracticeMod;
});
function checkDriveAllowed() {
  if (!state.practice?.active) return { allowed: true, reason: '' };
  return examPracticeMod ? examPracticeMod.assertDriveAllowed(state.practice) : { allowed: false, reason: 'Drive save is disabled during Exam Practice Mode.' };
}

const loadAiDraft = makeLazyLoader(() => import('./aidraft.js'));
const loadAiIhc = makeLazyLoader(() => import('./aiihc.js'));
const loadAiBlockKey = makeLazyLoader(() => import('./aiblockkey.js'));
const loadAiExtract = makeLazyLoader(() => import('./aiextract.js'));

let refAtlasMod = null;
const loadRefAtlas = makeLazyLoader(async () => {
  refAtlasMod = await import('./refatlas.js');
  return refAtlasMod;
});

let refDrawerMod = null;
const loadRefDrawer = makeLazyLoader(async () => {
  refDrawerMod = await import('./refdrawer.js');
  return refDrawerMod;
});

let reviewChatMod = null;
const loadReviewChat = makeLazyLoader(async () => {
  reviewChatMod = await import('./reviewchat.js');
  return reviewChatMod;
});

let reviewDrawerMod = null;
const loadReviewDrawer = makeLazyLoader(async () => {
  reviewDrawerMod = await import('./reviewdrawer.js');
  return reviewDrawerMod;
});

// Festive / Seasonal Mode visual engine (src/festive.js) loads lazily only when enabled or opened,
// keeping startup request count unchanged when Festive Mode is off (the default).
let festiveMod = null;
let festivePrefs = loadFestivePrefs();
let festiveToastSeed = 0;
const readinessCelebrated = new WeakSet();
let prevReadinessCase = null;
let prevReadinessScore = null;
async function loadFestive() {
  if (!festiveMod) {
    festiveMod = await import('./festive.js').catch(async (err) => { await triggerStaleReleaseRecovery(); throw err; });
  }
  return festiveMod;
}

// The CNS-only code (guided intake, pathway algorithm, family plates and live layered summary)
// loads the first time a CNS form opens rather than at start-up (docs/specs/speed.md, Phase 79).
// ensureTemplate waits for it whenever a template asks the CNS questions, so a CNS part never
// renders without it; until then the support checks answer no, which is right for every other form.
let cns = null;
const CNS_FIELDS = new Set(['idhBranch', 'molStatus', 'dxFamily']);
const needsCns = (s) => (s?.fields || []).some((f) => CNS_FIELDS.has(f.id));
async function loadCns() {
  if (!cns) {
    const [wizard, pathways, plates, layers] = await Promise.all([
      import('./cnswizard.js'),
      import('./cnspathway.js'),
      import('./cnsplates.js'),
      import('../generators/cns_layers.js'),
    ]).catch(async (err) => { await triggerStaleReleaseRecovery(); throw err; });
    cns = { ...wizard, ...pathways, ...plates, layers };
  }
  return cns;
}
const wizardSupported = (s) => !!cns && cns.wizardSupported(s);
const pathwaySupported = (s) => !!cns && cns.pathwaySupported(s);
const plateSupported = (values) => !!cns && cns.plateSupported(values);
const wizardSteps = (...a) => cns.wizardSteps(...a);
const wizardProgress = (...a) => cns.wizardProgress(...a);
const visibleSteps = (...a) => cns.visibleSteps(...a);
const stepAnswered = (...a) => cns.stepAnswered(...a);
const atDefault = (...a) => cns.atDefault(...a);
const cautions = (...a) => cns.cautions(...a);
const pathway = (...a) => cns.pathway(...a);
const pathwayChart = (...a) => cns.pathwayChart(...a);
const nodeFields = (...a) => cns.nodeFields(...a);
const upstreamKeys = (...a) => cns.upstreamKeys(...a);
const nextOutstanding = (...a) => cns.nextOutstanding(...a);
const isAdultGliomaFamily = (...a) => cns.isAdultGliomaFamily(...a);
const clearUntouchedGliomaDefaults = (...a) => cns.clearUntouchedGliomaDefaults(...a);
const isDefaultOnlyNode = (...a) => cns.isDefaultOnlyNode(...a);
const plateFor = (...a) => cns.plateFor(...a);
const plateSelection = (...a) => cns.plateSelection(...a);
const plateChart = (...a) => cns.plateChart(...a);
const plateEntries = (...a) => cns.plateEntries(...a);
const plateEntityFields = (...a) => cns.plateEntityFields(...a);
const plateDiscriminatorStates = (...a) => cns.plateDiscriminatorStates(...a);
const plateApplyEntity = (...a) => cns.plateApplyEntity(...a);

// Session-only field-touch tracker (WeakMap per part; never persisted in case_json or printed).
// Lets the CNS algorithm tell untouched schema defaults apart from pathologist-recorded answers
// without altering any schema defaults or golden fixtures.
const touchedFieldsMap = new WeakMap();
const userFormEditedCases = new WeakSet();
function touchedSetFor(part) {
  if (!part) return new Set();
  let set = touchedFieldsMap.get(part);
  if (!set) { set = new Set(); touchedFieldsMap.set(part, set); }
  return set;
}
function markFieldTouched(part, fieldId) {
  if (part && fieldId) touchedSetFor(part).add(fieldId);
}
function markAllPopulatedTouched(caseState) {
  for (const part of caseState?.parts || []) {
    const set = touchedSetFor(part);
    for (const [k, v] of Object.entries(part.values || {})) {
      const empty = Array.isArray(v) ? !v.length : v === undefined || v === null || v === '' || v === false;
      if (!empty) set.add(k);
    }
  }
}

const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c !== null && c !== undefined) node.append(c);
  return node;
};

function syncSelectTitle(sel) {
  if (!sel) return;
  sel.title = sel.selectedOptions?.[0]?.textContent?.trim() || '';
}

const state = {
  manifest: [],           // templates/manifest.json entries (metadata for every installed template)
  planned: [],            // templates/planned.json — placeholders for templates still to build
  templates: {},          // id -> { schema, generator } — lazy-loaded on first use
  pins: [],               // template ids pinned to the Resections row
  recents: [],            // non-biopsy template ids, most recent first
  caseState: null,        // { schemaId, caseTitle, options, parts, meta, drive }
  activePart: 0,
  editing: null,          // report block key currently open in the in-place editor
  lastOut: null,
  lastOutCase: null,      // the case lastOut was generated for (proofreading changes follow its form changes)
  lastReadiness: null,
  config: loadConfig(),
  dirty: false,           // edited since last Drive save
  contentDirty: false,    // real case content edited (excluding accession-box lookup typing)
  committedAccession: '', // normalised accession loaded from or last saved to Drive
  saving: false,
  navMode: 'top',         // which side of the header mode switch is showing ('top' = biopsy)
  navModeFor: null,       // the template the mode was chosen against; a new template re-follows its own kind
  cases: [],              // last fetched Sheet rows for the Open dialog
  casesAccount: '',       // canonical email that `state.cases` belongs to (prevents cross-account stale lists)
  openFilter: 'all',      // active worklist triage filter in Open dialog ('all'|'active'|'hold'|'ready'|'signed')
  accMenu: { open: false, activeIdx: 0, loading: false, items: [], browsingRecent: false, userNavigated: false, suppressNextFocus: false, filter: 'recent' },
  lisDup: null,           // non-blocking banner state when Capture from LIS matches a saved Drive accession
  holdStainTrayOpen: new Set(), // part labels with expanded Pending stains tray when toggled manually
  // Proofreading in progress (docs/specs/proofreading.md): `ticks` are the changes of each rewrite
  // ticked to accept (by suggestion key), `note` what the last accept put into the form.
  proof: { busy: false, error: '', caseState: null, startedAt: 0, copyAnyway: '', ticks: new Map(), previewMode: new Map(), note: null },
  audit: { busy: false, error: '', caseState: null, startedAt: 0, result: null, dismissed: new Set(), dismissedNotes: [], undo: null, note: '' },
  reconcileUndo: null,
  ihc: { busy: false, error: '', caseState: null, startedAt: 0, notes: '', result: null, undo: null, note: '' },
  blockCheck: { busy: false, error: '', caseState: null, startedAt: 0, result: null, dismissed: new Set(), undo: null, note: '' },
  bridge: { status: null, checkedAt: 0, testedCode: '', scoresPayload: null, scoresAccession: '', completeness: null, completenessAccession: '', dismissedScores: new Set(), lastFocusKey: '', focusTimer: null },
  wishlist: { loaded: false, loading: false, data: null },
  pathexam: (() => {
    const local = loadLocalPathExamState();
    return {
      state: local,
      index: local.catalog ? indexPathExamCatalog(local.catalog) : null,
      entityCatalog: null,
      driveSynced: false,
      driveBusy: false,
      syncStatus: '',
      guidelineFocus: 'B' // 'A' (prior edition) or 'B' (latest edition) in Checks toggle
    };
  })(),
  refAtlas: { atlas: null, account: '', fileId: '', modifiedTime: '', scopeDenied: false, busy: false, synced: false },
  practice: null,
  hiddenCols: { case: false, histo: false, report: false }
};

let cacheCaseTimer = null;
let pendingCacheCase = null;

function cancelPendingCache() {
  if (cacheCaseTimer) { clearTimeout(cacheCaseTimer); cacheCaseTimer = null; }
  pendingCacheCase = null;
}

/** Never overwrite the clinical draft in sessionStorage while Exam Practice Mode is active. */
function cacheCase(cs) {
  cancelPendingCache();
  if (!cs || state.practice?.active) return;
  storeSaveCase(cs);
}

/** Coalesce rapid per-keystroke JSON serialisation to sessionStorage; flushed immediately on blur/unload/save. */
function cacheCaseSoon(cs) {
  if (!cs || state.practice?.active) return;
  pendingCacheCase = cs;
  if (cacheCaseTimer) clearTimeout(cacheCaseTimer);
  cacheCaseTimer = setTimeout(() => {
    const next = pendingCacheCase;
    cacheCaseTimer = null;
    pendingCacheCase = null;
    if (next && !state.practice?.active) storeSaveCase(next);
  }, 150);
}

function flushCachedCase() {
  if (!pendingCacheCase) return;
  const next = pendingCacheCase;
  cancelPendingCache();
  if (!state.practice?.active) storeSaveCase(next);
}

const META_FIELDS = ['accession', 'status', 'specimen', 'clinical', 'imaging', 'macro', 'blockKey'];
function ensureMeta(caseState) {
  caseState.meta = { accession: '', status: 'draft', specimen: '', clinical: '', imaging: '', macro: '', blockKey: '', useLisMacro: false, useLisBlockKey: false, ...(caseState.meta || {}) };
  caseState.drive = caseState.drive || null;
  return caseState;
}

const nodes = {
  header: document.querySelector('header.topbar'),
  workspace: document.querySelector('main.workspace'),
  cols: { case: $('#case'), histo: $('#histo'), report: $('#report') },
  colBtns: { case: $('#col-case'), histo: $('#col-histo'), report: $('#col-report') },
  colCollapse: { case: $('#collapse-case'), histo: $('#collapse-histo'), report: $('#collapse-report') },
  colRail: { case: $('#rail-case'), histo: $('#rail-histo'), report: $('#rail-report') },
  railMeta: { case: $('#rail-case-meta'), histo: $('#rail-histo-meta'), report: $('#rail-report-meta') },
  systemRow: $('#system-row'),
  modeTop: $('#mode-top'),
  modeBottom: $('#mode-bottom'),
  caseId: $('#case-id'),
  wishlistPill: $('#wishlist-pill'),
  bridgeScoresBar: $('#bridge-scores-bar'),
  practiceBar: $('#practice-bar'),
  practicePreset: $('#practice-preset'),
  practiceClock: $('#practice-clock'),
  btnPracticePause: $('#btn-practice-pause'),
  btnPracticeReset: $('#btn-practice-reset'),
  btnPracticeFinish: $('#btn-practice-finish'),
  btnPracticeExit: $('#btn-practice-exit'),
  btnSendPearl: $('#btn-send-pearl'),
  btnExamPractice: $('#btn-exam-practice'),
  btnObservatory: $('#btn-observatory'),
  dlgPearl: $('#dlg-pearl'),
  dlgPracticeDebrief: $('#dlg-practice-debrief'),
  caseMenuBtn: $('#btn-case-menu'),
  caseMenuList: $('#case-menu-list'),
  paletteBtn: $('#btn-palette'),
  dlgPalette: $('#dlg-palette'),
  paletteSearch: $('#palette-search'),
  paletteList: $('#palette-list'),
  caseFields: $('#case-fields'),
  tabs: $('#part-tabs'),
  partProgressWrap: $('#part-progress-wrap'),
  addPart: $('#btn-add-part'),
  panel: $('#part-panel'),
  macroPanel: $('#macro-panel'),
  options: $('#case-options'),
  blocks: $('#report-blocks'),
  refDrawer: $('#ref-drawer'),
  refDrawerBackdrop: $('#ref-drawer-backdrop'),
  reviewDrawer: $('#review-drawer'),
  reviewDrawerBackdrop: $('#review-drawer-backdrop'),
  copyDx: $('#btn-copy-dx'),
  copyReport: $('#btn-copy-report'),
  revertAll: $('#btn-revert-edits'),
  example: $('#btn-example'),
  newCase: $('#btn-new'),
  theme: $('#theme-toggle'),
  festiveBtn: $('#btn-festive'),
  festiveMenu: $('#btn-festive-menu'),
  open: $('#btn-open'),
  frozenBatch: $('#btn-frozen-batch'),
  save: $('#btn-save'),
  saveNew: $('#btn-save-new'),
  signNew: $('#btn-sign-new'),
  openDoc: $('#btn-open-doc'),
  copyLisFull: $('#btn-copy-lis-full'),
  google: $('#btn-google'),
  settings: $('#btn-settings'),
  roadmap: $('#btn-roadmap'),
  suggest: $('#btn-suggest'),
  dlgOpen: $('#dlg-open'),
  dlgFrozenBatch: $('#dlg-frozen-batch'),
  openSearch: $('#open-search'),
  openFilters: $('#open-filters'),
  btnOpenNextReady: $('#btn-open-next-ready'),
  openList: $('#open-list'),
  openNote: $('#open-note'),
  dlgSettings: $('#dlg-settings'),
  dlgPathway: $('#dlg-pathway'),
  dlgPlate: $('#dlg-plate'),
  settingsForm: $('#settings-form'),
  signout: $('#btn-signout'),
  meta: Object.fromEntries(META_FIELDS.map((k) => [k, $(`#meta-${k}`)])),
  accCombo: $('#acc-combo'),
  accOpenBtn: $('#btn-acc-open'),
  accDropdown: $('#acc-dropdown'),
  lisDupBanner: $('#lis-dup-banner'),
  priorNoteAcc: $('#prior-note-acc'),
  btnPullPriorNote: $('#btn-pull-prior-note'),
  copyLis: $('#btn-copy-lis'),
  lisCapture: $('#btn-lis-capture'),
  lisCaptureStatus: $('#lis-status-capture'),
  lisHint: $('#lis-hint'),
  lis: {
    macro: { toggle: $('#meta-useLisMacro'), ai: $('#btn-macro-ai'), aiUndo: $('#btn-macro-ai-undo'), generated: $('#btn-macro-generated'), clear: $('#btn-macro-clear'), status: $('#lis-status-macro') },
    blockKey: { toggle: $('#meta-useLisBlockKey'), ai: $('#btn-blockKey-ai'), aiUndo: $('#btn-blockKey-ai-undo'), generated: $('#btn-blockKey-generated'), clear: $('#btn-blockKey-clear'), status: $('#lis-status-blockKey') }
  },
  statusTemplate: $('#status-template'),
  statusSave: $('#status-save'),
  toast: $('#toast')
};

function activePart() { return state.caseState.parts[state.activePart]; }
const LETTERS_NEXT = (n) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[n] || '?';
/** Template entry for a part (each part may use a different template). */
function templateOf(part) { return state.templates[templateIdOf(state.caseState, part)]; }
function schemaOf(part) { return templateOf(part).schema; }

const phoneLayout = window.matchMedia('(max-width: 700px)');

/**
 * Suggest a change (docs/specs/suggestions-and-roadmap.md). From a part's actions the dialog opens on
 * that part's template; from the header it opens on the whole app, with the active part's template
 * one pick away. Either way it can attach that part's choice fields, never its free text.
 */
async function suggest(i, fromPart) {
  try {
    const { openSuggest, choiceSummary } = await loadPanels();
    const part = state.caseState.parts[i];
    const s = part ? schemaOf(part) : null;
    const current = s ? { id: s.id, name: s.name, version: s.version || '', choices: choiceSummary(s, part.values, i) } : null;
    openSuggest({
      groups: selectorGroups(state.manifest),
      current,
      initial: fromPart && current ? current.id : '',
      email: currentUser() || '',
      layout: phoneLayout.matches ? 'phone' : 'desktop',
      toast
    });
  } catch (err) {
    toast(err.message || 'Could not open feedback dialog');
  }
}
/** Schema of the active part: the one new parts inherit and the nav highlights. */
function schema() { return schemaOf(activePart()); }
/** Schemas of every template used by the case, in order of first appearance. */
function schemasInUse() { return templatesInUse(state.caseState).map((id) => state.templates[id].schema); }
/** Keep `schemaId` (the case default) equal to part A's template. */
function syncPrimary() {
  const cs = state.caseState;
  cs.parts.forEach((p) => { p.templateId = templateIdOf(cs, p); });
  cs.schemaId = cs.parts[0].templateId;
  cs.schemaVersion = state.templates[cs.schemaId].schema.version;
}

// ---------- theme ----------
function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem('signout.theme'); } catch { /* preview iframe */ }
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const syncLabel = () => {
    nodes.theme.textContent = document.documentElement.dataset.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  };
  document.documentElement.dataset.theme = saved || (prefersDark ? 'dark' : 'light');
  syncLabel();
  nodes.theme.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    syncLabel();
    try { localStorage.setItem('signout.theme', next); } catch { /* ignore */ }
    festiveMod?.notifyColorSchemeChange();
  });
}

// ---------- festive / seasonal mode ----------
function festiveMsg(kind, baseMessage) {
  return formatFestiveToast(kind, baseMessage, festivePrefs, { seed: ++festiveToastSeed });
}

function celebrate(anchorEl, kind = 'save') {
  if (festivePrefs.mode !== 'full') return;
  loadFestive().then((m) => m.triggerCelebration(anchorEl, kind)).catch(() => {});
}

function updateFestivePrefs(next) {
  festivePrefs = saveFestivePrefs(next);
  const root = document.documentElement;
  if (festivePrefs.mode === 'off') {
    delete root.dataset.festive;
    delete root.dataset.festiveMode;
    if (festiveMod) festiveMod.applyFestiveVisuals(festivePrefs);
    else {
      if (nodes.festiveBtn) {
        nodes.festiveBtn.classList.remove('is-active');
        nodes.festiveBtn.setAttribute('aria-pressed', 'false');
        nodes.festiveBtn.title = 'Festive mode (Off) — seasonal themes';
      }
      if (nodes.festiveMenu) nodes.festiveMenu.textContent = 'Festive mode…';
    }
    return;
  }
  const theme = getFestiveTheme(festivePrefs.theme);
  root.dataset.festive = theme.id;
  root.dataset.festiveMode = festivePrefs.mode;
  loadFestive().then((m) => m.applyFestiveVisuals(festivePrefs)).catch(() => {});
}

function initFestive() {
  festivePrefs = loadFestivePrefs();
  if (festivePrefs.mode !== 'off') {
    const theme = getFestiveTheme(festivePrefs.theme);
    document.documentElement.dataset.festive = theme.id;
    document.documentElement.dataset.festiveMode = festivePrefs.mode;
    loadFestive().then((m) => m.applyFestiveVisuals(festivePrefs)).catch(() => {});
  }
  nodes.festiveBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeCaseMenu();
    loadFestive().then((m) => m.toggleFestivePopover(festivePrefs, updateFestivePrefs)).catch(() => {});
  });
  nodes.festiveMenu?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeCaseMenu();
    loadFestive().then((m) => m.toggleFestivePopover(festivePrefs, updateFestivePrefs, { forceOpen: true })).catch(() => {});
  });
}

// Form density is a display preference, so it lives in localStorage rather than in the Drive config.
function initDensity() {
  let saved = null;
  try { saved = localStorage.getItem('signout.density'); } catch { /* preview iframe */ }
  document.documentElement.dataset.density = saved === 'compact' ? 'compact' : 'comfortable';
}
function setDensity(value) {
  document.documentElement.dataset.density = value === 'compact' ? 'compact' : 'comfortable';
  try { localStorage.setItem('signout.density', document.documentElement.dataset.density); } catch { /* ignore */ }
}

// ---------- collapsible columns & slim edge rails ----------
const COL_KEYS = ['case', 'histo', 'report'];

function applyColumnLayout({ rerender = false } = {}) {
  const h = state.hiddenCols;
  if (nodes.workspace) {
    nodes.workspace.dataset.hideCase = String(!!h.case);
    nodes.workspace.dataset.hideHisto = String(!!h.histo);
    nodes.workspace.dataset.hideReport = String(!!h.report);
  }
  for (const k of COL_KEYS) {
    if (nodes.cols[k]) nodes.cols[k].dataset.collapsed = String(!!h[k]);
    if (nodes.colBtns[k]) nodes.colBtns[k].setAttribute('aria-pressed', String(!h[k]));
  }
  if (rerender && state.caseState) { renderPanel(); renderColRails(); }
}

function toggleColumn(col) {
  if (!COL_KEYS.includes(col)) return;
  const h = state.hiddenCols;
  const nextHidden = !h[col];
  if (nextHidden && COL_KEYS.filter((k) => k !== col && !h[k]).length === 0) {
    toast('Keep at least one column open');
    return;
  }
  h[col] = nextHidden;
  try { localStorage.setItem('signout.cols', JSON.stringify(h)); } catch { /* ignore */ }
  applyColumnLayout({ rerender: true });
}

function expandColumn(col) {
  if (!COL_KEYS.includes(col)) return;
  if (state.hiddenCols[col]) { toggleColumn(col); return; }
  if (nodes.cols[col]?.dataset.collapsed === 'true') {
    state.hiddenCols[col] = false;
    applyColumnLayout({ rerender: true });
  }
}

function initColumnLayout() {
  try {
    const raw = JSON.parse(localStorage.getItem('signout.cols') || 'null');
    if (raw && typeof raw === 'object') {
      const next = { case: !!raw.case, histo: !!raw.histo, report: !!raw.report };
      if (COL_KEYS.some((k) => !next[k])) state.hiddenCols = next;
    }
  } catch { /* ignore */ }
  for (const k of COL_KEYS) {
    nodes.colBtns[k]?.addEventListener('click', () => toggleColumn(k));
    nodes.colCollapse[k]?.addEventListener('click', () => toggleColumn(k));
    nodes.colRail[k]?.addEventListener('click', () => toggleColumn(k));
  }
  applyColumnLayout();
}

function renderColRails() {
  const cs = state.caseState;
  if (!cs) return;
  if (nodes.railMeta.case) {
    nodes.railMeta.case.textContent = cs.meta?.accession?.trim() || 'New';
  }
  if (nodes.railMeta.histo) {
    const p = cs.parts?.[state.activePart];
    const ps = summarisePartStatuses(cs.parts);
    nodes.railMeta.histo.textContent = p
      ? (cs.parts.length > 1
        ? (ps.hasExplicitStatus ? `${p.label} (${ps.ready}/${ps.total}\u2713)` : `${p.label} (${cs.parts.length})`)
        : `Part ${p.label}`)
      : '';
  }
  if (nodes.railMeta.report) {
    const out = state.lastOut;
    const issues = out ? [...(out.issues || []), ...patchIssues(out)] : [];
    const nErr = issues.filter((i) => i.level === 'error').length;
    const nWarn = issues.filter((i) => i.level === 'warn').length;
    nodes.railMeta.report.className = `rail-meta ${nErr ? 'has-error' : nWarn ? 'has-warn' : 'is-ok'}`;
    nodes.railMeta.report.textContent = nErr ? `${nErr} fix` : nWarn ? `${nWarn} warn` : 'OK';
  }
}

// ---------- toast ----------
let toastTimer = null;
function toast(msg) {
  nodes.toast.textContent = msg;
  nodes.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => nodes.toast.classList.remove('show'), 1800);
}

// ---------- state changes ----------
function setCase(caseState, activePart = 0) {
  state.caseState = ensureMeta(caseState);
  state.caseState.edits = state.caseState.edits || {};
  state.editing = null;
  state.lastReadiness = null;
  state.proof.copyAnyway = '';
  const savedAudit = state.caseState.audit;
  state.audit = savedAudit?.at
    ? {
      busy: false, error: '', caseState: state.caseState, startedAt: 0,
      result: { verdict: savedAudit.verdict || 'clear', summary: savedAudit.summary || '', model: savedAudit.model || 'gemini-4-neon', seconds: savedAudit.seconds || 0, findings: Array.isArray(savedAudit.findings) ? savedAudit.findings : [] },
      dismissed: new Set(savedAudit.dismissed || []),
      dismissedNotes: [...(savedAudit.dismissedNotes || [])],
      undo: null, note: ''
    }
    : { busy: false, error: '', caseState: state.caseState, startedAt: 0, result: null, dismissed: new Set(), dismissedNotes: [], undo: null, note: '' };
  syncPrimary();
  state.dirty = false;
  state.contentDirty = false;
  state.committedAccession = normaliseAccession(state.caseState.meta?.accession);
  state.holdStainTrayOpen.clear();
  clearLisDuplicateBanner();
  closeAccessionDropdown();
  resetReviewDrawerSession();
  state.activePart = Math.min(activePart, caseState.parts.length - 1);
  render();
}

/** Manifest entry for a template id. */
function entryOf(id) { return state.manifest.find((t) => t.id === id); }

function iconForPart(part) {
  const id = templateIdOf(state.caseState, part);
  const entry = entryOf(id) || { name: state.templates[id]?.schema?.name || '' };
  return organIcon(entry, { label: entry.organ || entry.name || '' });
}

async function ensureTemplate(id) {
  if (state.templates[id]) return state.templates[id];
  if (!entryOf(id)) throw new Error(`Template ${id} is not installed`);
  const t = await loadTemplate(id);
  const extras = [];
  if (needsCns(t.schema)) extras.push(loadCns());
  if (needsDishCalc(t.schema)) extras.push(loadDishCalc());
  if (needsProstateCalc(t.schema)) extras.push(loadProstateCalc());
  if (extras.length) await Promise.all(extras);
  state.templates[id] = t;
  return t;
}
async function ensureTemplates(ids) { return Promise.all([...new Set(ids)].map(ensureTemplate)); }

/** Quietly warm a template's schema + generator on hover or keyboard focus without error toasts. */
function prefetchTemplate(id) {
  if (!id || state.templates[id] || !entryOf(id)) return;
  ensureTemplate(id).catch(() => {});
}

/** Remember non-biopsy templates for the Resections row (biopsies have their own fixed row). */
function noteUsed(id) {
  const t = entryOf(id);
  if (!t || isBiopsy(t)) return;
  state.recents = pushRecent(state.recents, id);
  persistPicker();
}

function loadPicker() {
  try {
    state.pins = JSON.parse(localStorage.getItem('signout.pins') || '[]');
    state.recents = JSON.parse(localStorage.getItem('signout.recents') || '[]');
  } catch { state.pins = []; state.recents = []; }
  const known = new Set(state.manifest.map((t) => t.id));
  state.pins = state.pins.filter((id) => known.has(id));
  state.recents = state.recents.filter((id) => known.has(id));
}
function persistPicker() {
  try {
    localStorage.setItem('signout.pins', JSON.stringify(state.pins));
    localStorage.setItem('signout.recents', JSON.stringify(state.recents));
  } catch { /* preview iframe */ }
}

async function newCase(schemaId) {
  const { schema: s } = await ensureTemplate(schemaId);
  noteUsed(schemaId);
  refDrawerState.open = false;
  refDrawerState.comparePlates = [];
  refDrawerState.activeGroupIdx = 'all';
  setCase(createCase(s), 0);
}

function loadExample() {
  const s = schema();
  if (!s.example) return toast('No example for this template');
  const ex = JSON.parse(JSON.stringify(s.example));
  const meta = state.caseState?.meta;
  const caseFields = {};
  for (const f of s.caseFields || []) if (ex[f.id] !== undefined) caseFields[f.id] = ex[f.id];
  const cs = { schemaId: s.id, schemaVersion: s.version, caseTitle: ex.caseTitle || '', ...caseFields, options: { ...ex.options }, parts: ex.parts, meta: { ...meta, accession: meta?.accession || '' } };
  markAllPopulatedTouched(cs);
  userFormEditedCases.add(cs);
  setCase(cs, 0);
  toast('Example loaded');
}

/**
 * Header template buttons. On an untouched case they start a new case of that
 * template; once the case has been edited they switch the *active part* to that
 * template, so a case can mix parts (A gastric, B gastric, C polyp).
 */
async function switchTemplate(id) {
  if (!state.dirty && !state.caseState.meta?.accession && !state.caseState.drive?.savedAt) {
    if (id !== state.caseState.schemaId) await newCase(id);
    return;
  }
  await setPartTemplate(state.activePart, id);
}

/**
 * Change one part's template; its values are reset to that template's defaults, then pre-filled from
 * the part's specimen line when it has one (carriedRow), as Build parts fills them.
 */
async function setPartTemplate(i, id) {
  const parts = state.caseState.parts;
  if (templateIdOf(state.caseState, parts[i]) === id) return;
  const { schema: s } = await ensureTemplate(id);
  noteUsed(id);
  markDirty();
  if (i === state.activePart) {
    refDrawerState.open = false;
    refDrawerState.comparePlates = [];
    refDrawerState.activeGroupIdx = 'all';
  }
  const own = parts.filter((p, j) => j < i && templateIdOf(state.caseState, p) === id).length; // position within that template
  const keepLink = !!parts[i].linked && (Object.values(pairedTemplates()).includes(id) || (i > 0 && (hostGen(parts[i - 1])?.PAIR_TARGETS || []).includes(id)));
  const row = carriedRow(parts[i]);
  parts[i] = { ...createPart(s, own), label: parts[i].label, templateId: id, ...(keepLink ? { linked: true } : {}), ...(parts[i].lis ? { lis: parts[i].lis } : {}) };
  if (row) prefillFromLine(s, parts[i], row, own);
  relabel(parts);
  syncPrimary();
  applyMacro();
  render();
  toast(`Part ${parts[i].label}: ${s.name}`);
}

function maxPartsForCase() {
  return Math.min(MAX_PARTS, Math.max(...schemasInUse().map((s) => s.maxParts || 10)));
}

function addPart() {
  markDirty();
  const s = schema();
  const parts = state.caseState.parts;
  if (parts.length >= maxPartsForCase()) return toast(`Maximum ${maxPartsForCase()} parts`);
  const own = parts.filter((p) => templateIdOf(state.caseState, p) === s.id).length;
  parts.push({ ...createPart(s, own), templateId: s.id });
  relabel(parts);
  applyMacro();
  state.activePart = parts.length - 1;
  render();
}

/** Pre-fill macro fields from the pasted Macroscopic text (card (e)); remembers how many fields it filled. */
function applyMacro() {
  const cs = state.caseState;
  try {
    state.macroFilled = applyMacroToCase(cs, (part) => state.templates[templateIdOf(cs, part)]?.schema);
  } catch (err) { console.error(err); state.macroFilled = 0; }
  return state.macroFilled;
}

/** Frozen scenario -> paired synoptic template id (from the frozen generator when it is loaded). */
function pairedTemplates() { return state.templates.frozen_section?.generator?.PAIRED_TEMPLATE || {}; }
/**
 * The loaded generator of a part that hosts a linked synoptic of its own (Phase 82: a liver explant hosts the
 * HCC synoptic), else null. Such a generator exports `pairedTemplate(part)`, `PAIR_TARGETS`, `PAIR_BUTTON` and
 * `prefillPaired(values)`; the frozen section keeps its own pairing below.
 */
function hostGen(part) {
  const g = part ? state.templates[templateIdOf(state.caseState, part)]?.generator : null;
  return g && typeof g.pairedTemplate === 'function' ? g : null;
}
/** What a linked part is linked to, for the tab, the part header and the toast. */
function hostNoun(host) { return host && hostGen(host) ? `the ${schemaOf(host).specimenNoun || schemaOf(host).name}` : 'the frozen section'; }
/** Paired synoptic id for one frozen part: the generator's `pairTemplate` when it has one (the
 *  pancreatobiliary margin picks pancreas or ampulla from the origin), else the static map. A host
 *  part (hostGen) names its own. */
function pairIdFor(part) {
  const h = hostGen(part);
  if (h) return h.pairedTemplate(part) || '';
  const g = state.templates.frozen_section?.generator;
  if (typeof g?.pairTemplate === 'function') return g.pairTemplate(part.values) || '';
  return pairedTemplates()[part.values.scenario] || '';
}
/** True when the paired synoptic is a separate specimen with its own letter (breast SLN -> breast resection). */
function pairSeparate(scenario) { return !!(state.templates.frozen_section?.generator?.PAIR_SEPARATE || {})[scenario]; }

/** True when part i is a frozen part whose paraffin result is malignant and has a paired synoptic template. */
function canStage(i) {
  const parts = state.caseState.parts;
  const part = parts[i];
  if (part && hostGen(part)) return !part.linked && !!pairIdFor(part) && !parts[i + 1]?.linked;
  if (!part || templateIdOf(state.caseState, part) !== 'frozen_section') return false;
  const g = state.templates.frozen_section?.generator;
  if (!g || typeof g.stageable !== 'function' || !g.stageable(part)) return false;
  if (pairSeparate(part.values.scenario)) return !parts.some((p) => templateIdOf(state.caseState, p) === pairIdFor(part));
  return !parts[i + 1]?.linked;
}

/**
 * "Stage this part": add the paired synoptic template as a linked part directly after frozen part i.
 * The new part shares the frozen part's letter (engine `relabel`) and is pre-filled from the frozen
 * values through the synoptic generator's `prefillFromFrozen` (docs/specs/lung-pair.md, engine card).
 */
async function stageThisPart(i) {
  const parts = state.caseState.parts;
  const part = parts[i];
  const pairId = pairIdFor(part);
  if (!pairId) return toast('No synoptic template is paired with this frozen scenario');
  const separate = pairSeparate(part.values.scenario);
  if (separate) {
    const j = parts.findIndex((p) => templateIdOf(state.caseState, p) === pairId);
    if (j >= 0) { state.activePart = j; render(); return toast(`Part ${parts[j].label} is already the linked synoptic`); }
  } else if (parts[i + 1]?.linked) { state.activePart = i + 1; render(); return toast(`Part ${part.label} already has its synoptic`); }
  if (parts.length >= maxPartsForCase()) return toast(`Maximum ${maxPartsForCase()} parts`);
  const { schema: s, generator: g } = await ensureTemplate(pairId);
  noteUsed(pairId);
  markDirty();
  const own = parts.filter((p, j) => j <= i && templateIdOf(state.caseState, p) === pairId).length;
  const np = { ...createPart(s, own), templateId: pairId, ...(separate ? {} : { linked: true }) };
  const host = hostGen(part);
  if (host) Object.assign(np.values, (typeof host.prefillPaired === 'function' && host.prefillPaired(part.values)) || {});
  else if (typeof g.prefillFromFrozen === 'function') Object.assign(np.values, g.prefillFromFrozen(part.values) || {});
  if (separate) parts.push(np); else parts.splice(i + 1, 0, np);
  relabel(parts);
  syncPrimary();
  applyMacro();
  state.activePart = separate ? parts.length - 1 : i + 1;
  render();
  toast(separate ? `Part ${np.label}: ${s.name} added from part ${part.label}` : `Part ${np.label}: ${s.name} linked to ${hostNoun(part)}`);
}

/**
 * "Upgrade this part": a benign resection part whose generator exports `UPGRADE_TO` and owes
 * its `when(values)` tick (e.g. an appendicectomy with a ticked LAMN / adenocarcinoma) becomes
 * the paired synoptic template in place; `UPGRADE_TO.map(values)` seeds the synoptic fields.
 */
function canUpgrade(i) {
  const part = state.caseState.parts[i];
  if (!part || part.linked) return null;
  const id = templateIdOf(state.caseState, part);
  const g = state.templates[id]?.generator;
  const up = g?.UPGRADE_TO;
  return up && typeof up.when === 'function' && up.when(part.values || {}) ? { part, id, up, g } : null;
}

async function upgradeThisPart(i) {
  const hit = canUpgrade(i);
  if (!hit) return;
  const { part, up } = hit;
  const { schema: s } = await ensureTemplate(up.to).catch((err) => { toast(err.message); return null; });
  if (!s) return;
  noteUsed(up.to);
  markDirty();
  const fresh = createPart(s, 0);
  const values = { ...fresh.values, ...(typeof up.map === 'function' ? up.map(part.values) || {} : {}) };
  state.caseState.parts[i] = { ...fresh, label: part.label, templateId: up.to, values };
  syncPrimary();
  render();
  toast(`Part ${part.label}: upgraded to ${s.shortName || s.name}`);
}

function removePart(i) {
  const parts = state.caseState.parts;
  if (parts.length === 1) return toast('A case needs at least one part');
  markDirty();
  if (parts[i + 1]?.linked && !parts[i].linked) parts[i + 1].linked = false; // the synoptic keeps its own letter
  parts.splice(i, 1);
  relabel(parts);
  syncPrimary();
  state.activePart = Math.max(0, Math.min(state.activePart, parts.length - 1));
  render();
}

function resetPart(i) {
  markDirty();
  const part = state.caseState.parts[i];
  const id = templateIdOf(state.caseState, part);
  state.caseState.parts[i] = { ...createPart(schemaOf(part), i), label: part.label, templateId: id };
  if (state.caseState.parts.length === 1) userFormEditedCases.delete(state.caseState);
  render();
}

function copyFromPrevious(i) {
  if (i === 0) return;
  markDirty();
  const prev = state.caseState.parts[i - 1];
  const part = state.caseState.parts[i];
  part.templateId = templateIdOf(state.caseState, prev);
  part.values = JSON.parse(JSON.stringify(prev.values));
  touchedFieldsMap.set(part, new Set(touchedSetFor(prev)));
  syncPrimary();
  render();
}

function setPartStatus(partIndex, nextStatus, { focusNote = false } = {}) {
  const part = state.caseState?.parts?.[partIndex];
  if (!part) return;
  const norm = nextStatus === 'ready' || nextStatus === 'hold' ? nextStatus : 'draft';
  markDirty();
  if (norm === 'draft') {
    delete part.partStatus;
    delete part.holdReason;
    delete part.holdReasons;
    delete part.holdNote;
    delete part.pendingStains;
  } else {
    part.partStatus = norm;
    if (norm === 'hold' && !holdStainsMod) {
      loadHoldStains().then(() => { if (partStatusOf(activePart()) === 'hold') renderPanel(); }).catch(() => {});
    }
  }
  render();
  if (focusNote && norm === 'hold') {
    requestAnimationFrame(() => document.getElementById('part-hold-note')?.focus());
  }
}

function markAllPartsReady() {
  const parts = state.caseState?.parts || [];
  if (!parts.length) return;
  markDirty();
  for (const p of parts) p.partStatus = 'ready';
  render();
  toast(`All ${parts.length} parts marked Ready`);
}

function jumpToPart(idx) {
  const parts = state.caseState?.parts || [];
  if (idx < 0 || idx >= parts.length) return;
  state.activePart = idx;
  if (state.hiddenCols.histo) toggleColumn('histo');
  render();
  nodes.panel?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
}

function jumpToNextPendingPart() {
  const parts = state.caseState?.parts || [];
  const nextIdx = nextPendingPartIndex(parts, state.activePart);
  if (nextIdx < 0) {
    toast(`All ${parts.length} parts are marked Ready`);
    return;
  }
  state.activePart = nextIdx;
  if (state.hiddenCols.histo) toggleColumn('histo');
  render();
  const target = parts[nextIdx];
  const st = partStatusOf(target);
  const tag = partTagFor(target, nextIdx);
  toast(st === 'hold' ? `Part ${tag}: ${formatPartHoldDetail(target)}` : `Part ${tag}: still in draft`);
}

function markDirty({ accessionOnly = false } = {}) {
  if (!accessionOnly) state.contentDirty = true;
  if (!state.dirty) { state.dirty = true; renderSaveStatus(); }
}

function setValue(fieldId, value) {
  markDirty();
  userFormEditedCases.add(state.caseState);
  const part = activePart();
  const before = part.values[fieldId];
  markFieldTouched(part, fieldId);
  part.values[fieldId] = value;
  let clearedCount = 0;
  if (fieldId === 'dxFamily' && cns && !isAdultGliomaFamily(value) && (!before || isAdultGliomaFamily(before))) {
    const s = schemaOf(part);
    const { patch, cleared } = clearUntouchedGliomaDefaults(part.values, defaultValues(s, state.activePart), touchedSetFor(part));
    if (cleared.length) {
      Object.assign(part.values, patch);
      clearedCount = cleared.length;
    }
  }
  applyLinkedDefaults(schema(), part, fieldId, before);
  applyDerived(templateOf(part).generator, part, fieldId);
  normalisePart(schema(), part);
  render();
  if (clearedCount) toast(`Cleared ${clearedCount} untouched glioma default${clearedCount === 1 ? '' : 's'} for ${value}`);
}

// ---------- rendering ----------
function render() {
  renderNav();
  renderCaseFields();
  renderTabs();
  renderPanel();
  renderOptions();
  renderReport();
  renderRefDrawer();
  const inUse = schemasInUse();
  const label = inUse.length === 1 ? `${inUse[0].name} · v${inUse[0].version}` : `Mixed: ${inUse.map((s) => s.shortName || s.name).join(' + ')}`;
  nodes.statusTemplate.textContent = `${label} · ${state.caseState.parts.length} part${state.caseState.parts.length === 1 ? '' : 's'}`;
  cacheCase(state.caseState);
  renderMeta();
  renderIntake();
  renderSaveStatus();
  renderBridgeScoresBar();
  scheduleBridgeSync();
  if (nodes.dlgPathway?.open && cns && state.caseState?.parts?.[algo.partIndex] && pathwaySupported(schemaOf(state.caseState.parts[algo.partIndex]))) {
    renderAlgoModal();
  }
}

// ---------- header rows: system buttons opening a compact menu (docs/specs/navigation.md) ----------
const sysmenu = { open: null }; // key of the open menu ("top:GI"), one at a time

function closeSysmenu() {
  if (!sysmenu.open) return;
  sysmenu.open = null;
  renderNav();
}

/** Placeholder click: load Generic free text carrying the intended template's name (user 2026-09-12). */
async function openPlaceholder(t) {
  await switchTemplate('generic');
  const part = activePart();
  if (part && templateIdOf(state.caseState, part) === 'generic') {
    part.values.specimenName = t.name;
    markDirty();
    render();
  }
  toast(`${t.name}: pending build — Generic free text loaded (roadmap: ${t.roadmap || 'Later'})`);
}

function menuItem(t, current) {
  if (t.planned) {
    return el('button', {
      type: 'button', role: 'menuitem', class: 'menu-item pending', 'data-planned': t.id,
      title: `Not built yet (roadmap: ${t.roadmap || 'Later'}). Opens Generic free text with this name.`,
      onpointerenter: () => prefetchTemplate('generic'),
      onclick: () => { sysmenu.open = null; openPlaceholder(t).catch((e) => toast(e.message)); }
    }, organIcon(t), el('span', { class: 'mi-text' }, el('span', { class: 'mi-name', text: t.name }), el('span', { class: 'mi-sub', text: 'pending build' })));
  }
  return el('button', {
    type: 'button', role: 'menuitem', class: 'menu-item', 'aria-current': String(t.id === current), 'data-template': t.id,
    title: state.dirty || state.caseState.meta?.accession ? `Use ${t.name} for part ${activePart().label}` : `New ${t.name} case`,
    onpointerenter: () => prefetchTemplate(t.id),
    onfocus: () => prefetchTemplate(t.id),
    onclick: () => { sysmenu.open = null; switchTemplate(t.id).catch((e) => toast(e.message)); }
  }, organIcon(t), el('span', { class: 'mi-text' }, el('span', { class: 'mi-name', text: t.name }), el('span', { class: 'mi-sub', text: t.kindLabel || KIND_LABEL[t.kind] || t.kind })));
}

function systemButton(row, g, current) {
  const key = `${row}:${g.system}`;
  const holdsCurrent = g.items.some((t) => !t.planned && t.id === current);
  const open = sysmenu.open === key;
  const wrap = el('div', { class: 'sys' + (open ? ' open' : '') });
  const btn = el('button', {
    type: 'button', 'aria-pressed': String(holdsCurrent), 'aria-expanded': String(open), 'aria-haspopup': 'menu', 'data-system': g.system,
    title: g.items.map((t) => t.planned ? `${t.name} (pending build)` : t.name).join('\n'),
    onclick: (e) => { e.stopPropagation(); sysmenu.open = open ? null : key; renderNav(); }
  }, el('span', { text: g.label }));
  wrap.append(btn);
  if (open) wrap.append(el('div', { class: 'sysmenu', role: 'menu', 'aria-label': `${g.system} templates` }, ...g.items.map((t) => menuItem(t, current))));
  return wrap;
}

/** The mode switch follows the open template, until the user picks the other side for that template. */
function syncNavMode(current) {
  if (state.navModeFor === current) return;
  state.navMode = rowOfKind(entryOf(current)?.kind) || state.navMode;
  state.navModeFor = current;
}

function renderNav() {
  const current = schema().id;
  syncNavMode(current);
  const row = state.navMode;
  nodes.modeTop.setAttribute('aria-pressed', String(row === 'top'));
  nodes.modeBottom.setAttribute('aria-pressed', String(row === 'bottom'));
  const groups = rowGroups(state.manifest, state.planned, row, { pins: state.pins });
  const children = groups.map((g) => systemButton(row, g, current));
  // standalone placeholders (Autopsy) ride with the biopsy side; a dot marks them as pending
  if (row === 'top') {
    for (const t of standalonePlanned(state.planned)) {
      children.push(el('button', {
        type: 'button', class: 'pending', 'data-planned': t.id, title: `${t.name} — not built yet (roadmap: ${t.roadmap || 'Later'}). Opens Generic free text.`,
        onclick: () => openPlaceholder(t).catch((e) => toast(e.message))
      }, el('span', { class: 'pending-dot', 'aria-hidden': 'true' }), el('span', { text: t.label || t.name })));
    }
  }
  nodes.systemRow.replaceChildren(...children);
}

function initModeSwitch() {
  for (const [row, btn] of [['top', nodes.modeTop], ['bottom', nodes.modeBottom]]) {
    btn.addEventListener('click', () => {
      closeSysmenu();
      state.navMode = row;
      state.navModeFor = schema().id;
      renderNav();
    });
  }
}

const STATUS_LABEL = { draft: 'Draft', ready: 'Ready', signed: 'Signed' };

/** Accession, status and Drive state, kept in the bar because the case panel scrolls away. */
function renderCaseId() {
  const meta = state.caseState?.meta || {};
  const acc = meta.accession?.trim();
  const status = STATUS_LABEL[meta.status] || 'Draft';
  const d = state.caseState?.drive;
  let saveText = 'Unsaved';
  if (state.saving) saveText = 'Saving…';
  else if (d?.savedAt && !state.dirty) saveText = `Saved ${relTime(d.savedAt)}`;
  else if (d?.savedAt) saveText = `Edited ${relTime(d.savedAt)}`;
  const r = state.lastReadiness;
  const rPill = r ? el('span', {
    class: `readiness-pill is-${r.tone}`,
    text: r.score === null ? '\u2014' : `${r.score}`,
    title: r.score === null
      ? `Readiness \u2014 ${r.label} (enter case details to score)`
      : `Readiness ${r.score}/100 \u2014 ${r.label}${r.partProgress?.summaryText ? ` (${r.partProgress.summaryText})` : ''}`
  }) : null;
  nodes.caseId.replaceChildren(
    el('span', { class: 'ci-acc' + (acc ? '' : ' none'), text: acc || 'New case' }),
    el('span', { class: 'ci-status', 'data-status': meta.status || 'draft', text: status }),
    ...(rPill ? [rPill] : [])
  );
  nodes.caseId.title = acc ? `${acc} · ${status} · ${saveText} — go to the accession field` : 'No accession yet — go to the accession field';
  renderColRails();
}

/** Overflow / utilities menu (⋯): secondary actions always live here; core buttons join on narrow screens. */
function initCaseMenu() {
  const narrowItems = [
    ['New case', () => nodes.newCase.click()],
    ['Open…', () => nodes.open.click()],
    ['Save & new', () => nodes.saveNew.click()],
    ['Sign & new', () => nodes.signNew?.click()]
  ];
  const first = nodes.caseMenuList.firstChild;
  for (const [label, run] of narrowItems) {
    nodes.caseMenuList.insertBefore(el('button', {
      type: 'button', role: 'menuitem', class: 'menu-item narrow-only', text: label,
      onclick: () => { closeCaseMenu(); run(); }
    }), first);
  }
  // Walking away from a shared reporting station mid-list: drop the token and return to the gate.
  if (gateEnabled(location.hostname)) {
    nodes.caseMenuList.append(
      el('hr', { class: 'menu-sep' }),
      el('button', { type: 'button', role: 'menuitem', class: 'menu-item', text: 'Lock', onclick: () => { closeCaseMenu(); lockApp(); } })
    );
  }
  nodes.caseMenuList.addEventListener('click', (e) => {
    if (e.target.closest('.menu-item')) closeCaseMenu();
  });
  nodes.caseMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    festiveMod?.closeFestivePopover?.();
    const open = !nodes.caseMenuList.hidden;
    open ? closeCaseMenu() : (nodes.caseMenuList.hidden = false, nodes.caseMenuBtn.setAttribute('aria-expanded', 'true'));
  });
  document.addEventListener('click', (e) => { if (!nodes.caseMenuList.hidden && !e.target.closest('.case-menu')) closeCaseMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCaseMenu(); });
}

function closeCaseMenu() {
  nodes.caseMenuList.hidden = true;
  nodes.caseMenuBtn.setAttribute('aria-expanded', 'false');
}

/** The sticky bar gains a shadow once the page scrolls, so it sits above the content instead of floating in it. */
function initHeaderElevation() {
  const onScroll = () => nodes.header?.classList.toggle('scrolled', window.scrollY > 4);
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
}

document.addEventListener('click', (e) => { if (sysmenu.open && !e.target.closest('.sys')) closeSysmenu(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sysmenu.open) closeSysmenu(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (document.querySelector('dialog[open]')) return;
  if (e.target?.closest?.('.block.editing')) return;
  if (refDrawerState.open) {
    e.preventDefault();
    closeReferenceDrawer();
  } else if (reviewDrawerState.open) {
    e.preventDefault();
    closeReviewDrawer();
  }
});
nodes.refDrawerBackdrop?.addEventListener('click', () => closeReferenceDrawer());
nodes.reviewDrawerBackdrop?.addEventListener('click', () => closeReviewDrawer());

// ---------- template palette (Cmd/Ctrl-K, "/", Resections ▾) ----------
const palette = { mode: {}, items: [], index: 0 };

function paletteMatches(query) {
  const exclude = palette.mode.only === 'biopsy' ? ['benign resection', 'cancer resection', 'frozen', 'cytology'] : palette.mode.exclude || [];
  return rankTemplates(state.manifest, query, { exclude });
}

function openPalette(mode = {}) {
  closeSysmenu();
  closeCaseMenu();
  palette.mode = mode;
  palette.index = 0;
  nodes.paletteSearch.value = '';
  nodes.paletteSearch.placeholder = mode.placeholder || (mode.exclude?.includes('biopsy') ? 'Type a resection, cytology or alias (e.g. LEEP, frozen, thyroid FNA)' : 'Type a template, organ or alias (e.g. LEEP, Marsh, pylori)');
  renderPalette();
  if (!nodes.dlgPalette.open) nodes.dlgPalette.showModal();
  nodes.paletteSearch.focus();
}

function choosePaletteItem(t) {
  nodes.dlgPalette.close();
  if (typeof palette.mode?.onPick === 'function') {
    const cb = palette.mode.onPick;
    palette.mode = {};
    cb(t);
    return;
  }
  switchTemplate(t.id).catch((e) => toast(e.message));
}

function paletteRow(t, i, current) {
  const pinned = state.pins.includes(t.id);
  const pin = el('button', {
    type: 'button', class: 'pin', 'aria-pressed': String(pinned), text: pinned ? '★' : '☆',
    title: pinned ? 'Unpin (sorts by frequency again)' : 'Pin to the top of its system menu', 'aria-label': `${pinned ? 'Unpin' : 'Pin'} ${t.name}`,
    onclick: (e) => { e.stopPropagation(); e.preventDefault(); state.pins = togglePin(state.pins, t.id); persistPicker(); renderNav(); renderPalette(); }
  });
  const row = el('button', {
    type: 'button', class: 'palette-item', role: 'option', 'aria-selected': String(i === palette.index), 'data-template': t.id,
    onclick: () => choosePaletteItem(t), onmousemove: () => { if (palette.index !== i) { palette.index = i; markPaletteSelection(); } }
  },
  organIcon(t),
  el('span', {}, el('span', { class: 'pi-name', text: t.shortName === labelOf(t) ? t.name : t.shortName }), el('span', { class: 'pi-sub', text: `${t.name}${t.id === current ? ' · current' : ''}${t.aliases?.length ? ' · ' + t.aliases.slice(0, 4).join(', ') : ''}` })),
  el('span', { class: 'pi-kind', text: t.kindLabel || KIND_LABEL[t.kind] || t.kind }),
  isBiopsy(t) ? el('span') : pin);
  return row;
}

function renderPalette() {
  const q = nodes.paletteSearch.value.trim();
  const current = schema().id;
  const children = [];
  if (q) {
    palette.items = paletteMatches(q);
    palette.items.forEach((t, i) => children.push(paletteRow(t, i, current)));
    if (!palette.items.length) children.push(el('div', { class: 'palette-empty', text: `No template matches "${q}"` }));
  } else {
    // grouped browse: system × kind
    const exclude = palette.mode.only === 'biopsy' ? ['benign resection', 'cancer resection', 'frozen', 'cytology'] : palette.mode.exclude || [];
    const groups = groupBySystem(state.manifest, { exclude });
    palette.items = [];
    for (const g of groups) {
      children.push(el('div', { class: 'palette-group', text: g.system }));
      for (const t of g.items) { children.push(paletteRow(t, palette.items.length, current)); palette.items.push(t); }
    }
    if (!palette.items.length) children.push(el('div', { class: 'palette-empty', text: 'No resection templates installed yet — Phase 4b adds them. Small biopsies are on the row above.' }));
  }
  palette.index = Math.min(palette.index, Math.max(0, palette.items.length - 1));
  nodes.paletteList.replaceChildren(...children);
  markPaletteSelection();
}

function markPaletteSelection() {
  nodes.paletteList.querySelectorAll('.palette-item').forEach((n, i) => n.setAttribute('aria-selected', String(i === palette.index)));
  const sel = nodes.paletteList.querySelectorAll('.palette-item')[palette.index];
  sel?.scrollIntoView({ block: 'nearest' });
  const activeItem = palette.items[palette.index];
  if (nodes.dlgPalette?.open && activeItem?.id) prefetchTemplate(activeItem.id);
}

function initPalette() {
  nodes.paletteBtn.addEventListener('click', () => openPalette());
  nodes.paletteSearch.addEventListener('input', () => { palette.index = 0; renderPalette(); });
  nodes.paletteSearch.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); palette.index = Math.min(palette.index + 1, palette.items.length - 1); markPaletteSelection(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); palette.index = Math.max(palette.index - 1, 0); markPaletteSelection(); }
    else if (e.key === 'Enter') { e.preventDefault(); const t = palette.items[palette.index]; if (t) choosePaletteItem(t); }
  });
  nodes.dlgPalette.addEventListener('click', (e) => { if (e.target === nodes.dlgPalette) nodes.dlgPalette.close(); });
}

function renderCaseFields() {
  const fields = [];
  for (const s of schemasInUse()) for (const f of s.caseFields || []) if (!fields.some((g) => g.id === f.id)) fields.push(f);
  const presets = (schema().presets || []).map((pr) => el('button', {
    type: 'button', class: 'btn ghost small', text: pr.label, title: pr.help || `Replace the parts with the ${pr.label} set`,
    onclick: () => applyCasePreset(pr)
  }));
  if (schema().id === 'frozen_section') {
    presets.unshift(el('button', {
      type: 'button', class: 'btn small ai-btn', text: 'Batch create from transcript…',
      title: 'Paste a multi-case dictated frozen section transcript to create multiple cases and parts at once',
      onclick: () => openFrozenBatch()
    }));
  }
  const presetRow = presets.length ? el('div', { class: 'field presets' }, el('div', { class: 'field-label', text: 'Presets' }), el('div', { class: 'preset-buttons' }, ...presets)) : null;
  nodes.caseFields.replaceChildren(...[presetRow].filter(Boolean), ...fields.map((f) => {
    const id = `case-${f.id}`;
    const commit = (e, immediate = false) => {
      markDirty();
      userFormEditedCases.add(state.caseState);
      state.caseState[f.id] = e.target.value;
      renderReport();
      if (immediate) cacheCase(state.caseState);
      else cacheCaseSoon(state.caseState);
    };
    const isPriorAcc = f.id === 'priorAccession' || f.id === 'priorSlnAccession';
    const input = f.type === 'select'
      ? el('select', { class: 'input', id, onchange: (e) => { syncSelectTitle(e.target); commit(e, true); } },
        ...(f.options || []).map((o) => el('option', { value: o, text: labelFor(f, o), selected: (state.caseState[f.id] || f.default || '') === o })))
      : el('input', {
        class: `input${isPriorAcc ? ' mono' : ''}`, id, type: 'text', placeholder: f.placeholder || '', value: state.caseState[f.id] || '',
        oninput: (e) => commit(e, false),
        onkeydown: isPriorAcc ? (e) => { if (e.key === 'Enter') { e.preventDefault(); lookupPriorIntoCaseFields(f.id); } } : undefined
      });
    if (f.type === 'select') syncSelectTitle(input);
    const control = isPriorAcc
      ? el('div', { class: 'prior-lookup-wrap' },
        input,
        el('button', {
          type: 'button',
          class: 'btn ghost small prior-lookup-btn',
          text: 'Lookup',
          title: 'Look up this saved prior accession in Google Drive and pre-fill prior specimen fields',
          onclick: () => lookupPriorIntoCaseFields(f.id)
        }))
      : input;
    return el('div', { class: 'field' }, el('label', { for: id, text: f.label }), control,
      f.help ? el('div', { class: 'field-help', text: f.help }) : null);
  }));
  nodes.caseFields.hidden = fields.length === 0 && !presetRow;
}

/** Replace the case's parts with a schema preset (e.g. Sydney five-site gastric mapping). */
function applyCasePreset(preset) {
  const s = schema();
  const fresh = applyPreset(s, preset);
  const cs = state.caseState;
  if (cs.parts.some((p) => p.templateId && p.templateId !== s.id)) {
    if (!confirm('This case mixes templates. Replace all parts with the preset?')) return;
  }
  markDirty();
  userFormEditedCases.delete(cs);
  cs.parts = fresh.parts;
  if (fresh.caseTitle) cs.caseTitle = fresh.caseTitle;
  state.activePart = 0;
  render();
}

function renderTabs() {
  const parts = state.caseState.parts;
  nodes.tabs.replaceChildren(...parts.map((p, i) => {
    const st = partStatusOf(p);
    const baseTitle = p.linked ? `${schemaOf(p).name} (linked to ${hostNoun(parts[i - 1])} under the same letter)` : schemaOf(p).name;
    const statusTitle = st === 'ready' ? 'Ready for sign-out' : st === 'hold' ? formatPartHoldDetail(p) : (parts.length > 1 ? 'Draft' : '');
    const stateGlyph = st === 'ready'
      ? el('span', { class: 'tab-state is-ready', 'aria-hidden': 'true', text: '\u2713' })
      : st === 'hold'
        ? el('span', { class: 'tab-state is-hold', 'aria-hidden': 'true', text: '\u25f7' })
        : null;
    return el('button', {
      type: 'button',
      role: 'tab',
      class: 'tab',
      'data-part': p.label,
      'data-part-status': st,
      'aria-selected': String(i === state.activePart),
      title: statusTitle ? `${baseTitle} \u2014 ${statusTitle}` : baseTitle,
      onclick: () => { state.activePart = i; render(); }
    }, iconForPart(p), el('span', { class: 'tab-label', text: p.linked ? `${p.label} syn` : p.label }), stateGlyph);
  }));
  nodes.addPart.disabled = parts.length >= maxPartsForCase();
  nodes.addPart.title = `Add part ${LETTERS_NEXT(parts.length)} (${schema().name})`;
  if (nodes.partProgressWrap) {
    if (parts.length > 1) {
      const ps = summarisePartStatuses(parts);
      const toneCls = ps.allReady ? 'is-ready' : ps.hold > 0 ? 'is-hold' : 'is-draft';
      const pillText = ps.allReady ? `${ps.ready}/${ps.total} ready \u2713` : ps.summaryText;
      const pillTitle = ps.allReady
        ? `All ${ps.total} parts marked Ready for sign-out`
        : 'Click to jump to the next draft or on-hold part';
      nodes.partProgressWrap.hidden = false;
      nodes.partProgressWrap.replaceChildren(
        el('button', {
          type: 'button',
          class: `part-progress-pill ${toneCls}`,
          title: pillTitle,
          text: pillText,
          onclick: () => jumpToNextPendingPart()
        }),
        !ps.allReady && ps.hold === 0 ? el('button', {
          type: 'button',
          class: 'part-progress-all',
          title: 'Mark all parts Ready for sign-out',
          text: 'All \u2713',
          onclick: () => markAllPartsReady()
        }) : null
      );
    } else {
      nodes.partProgressWrap.hidden = true;
      nodes.partProgressWrap.replaceChildren();
    }
  }
  renderColRails();
}

/** Show tiny eosin/amber status dots on Part tabs that have open Checks errors or warnings. */
function renderTabBadges(issues = []) {
  const byPart = new Map();
  for (const iss of issues) {
    if (!iss.part || (iss.level !== 'error' && iss.level !== 'warn')) continue;
    const cur = byPart.get(iss.part) || { err: 0, warn: 0 };
    if (iss.level === 'error') cur.err++; else cur.warn++;
    byPart.set(iss.part, cur);
  }
  nodes.tabs.querySelectorAll('.tab[data-part]').forEach((tab) => {
    tab.querySelector('.tab-dot')?.remove();
    const hit = byPart.get(tab.dataset.part);
    if (!hit) return;
    const cls = hit.err ? 'tab-dot has-error' : 'tab-dot has-warn';
    const label = [hit.err ? `${hit.err} to fix` : '', hit.warn ? `${hit.warn} to review` : ''].filter(Boolean).join(', ');
    tab.append(el('span', { class: cls, 'aria-label': label, title: `Part ${tab.dataset.part}: ${label}` }));
  });
}

// Display only. The stored value keeps the schema's spelling (a saved case holds site "Cecum"), so
// the picker would otherwise read "Cecum" while the report printed CAECUM. Respelling on the way to
// the screen keeps the two consistent without renaming an option and orphaning saved cases.
function labelFor(field, value) {
  if (field.optionLabels && value in field.optionLabels) return field.optionLabels[value];
  if (value === '') return '—';
  return schema()?.style?.british ? britishise(value) : value;
}

// Optional per-field visual reference (schema `field.reference` + private Drive Reference Atlas) and
// PathExam Reference Bridge: rendered inside a docked Slide-over Reference Atlas Drawer (`#ref-drawer`
// in the Report column on desktop, fixed slide-over sheet on narrow screens) so the Histology form
// never expands inline or jumps while comparing photomicrographs.
const refDrawerState = {
  open: false,
  partLabel: '',
  fieldId: '',
  activeGroupIdx: 'all',
  compareMode: false,
  comparePlates: [],
  expandedCaptions: new Set()
};
const PATHEXAM_PRIMARY_IDS = /^(histType|histologicType|dx|diagnosis|primaryDx|mainDx|whoType|tumourType|tumorType|lesionType|polypType|adenomaType|cystType|entity|lesion|bethesda|milan|paris|tis|psc|category|interpretation|cytologyDx|histology|finding|findings|pattern|disease|pathology|condition|leiomyomaType|inflammation|gtd|dxFamily)$/i;

function templateSystemInfo(part) {
  const tplId = templateIdOf(state.caseState, part);
  const meta = entryOf(tplId);
  const kind = String(meta?.kind || '').toLowerCase();
  const isCytology = kind === 'cytology' || /cytology|_fna$/i.test(tplId);
  const system = isCytology ? 'Cytology' : (meta?.system || meta?.organ || '');
  return { tplId, tplName: meta?.name || tplId, system, isCytology };
}

function selectedOptionForField(field, part) {
  const val = part?.values?.[field.id];
  if (typeof val === 'string' && val.trim()) return val.trim();
  if (Array.isArray(val) && val.length) return String(val[0] || '').trim();
  return '';
}

function resolvedRefFor(field, part) {
  if (!field) return null;
  if (state.refAtlas.atlas && refAtlasMod) {
    const tplId = templateIdOf(state.caseState, part);
    return refAtlasMod.resolveFieldReference(tplId, field, state.refAtlas.atlas);
  }
  return field.reference || null;
}

function hydratePrivatePlate(imgEl, im, stillCurrent = () => imgEl.isConnected) {
  if (!refAtlasMod?.hasPrivateDriveImage(im)) return;
  const acct = state.refAtlas.account || canonicalEmail(currentUser()) || 'local';
  const cached = refAtlasMod.cachedPrivatePlateUrl(acct, im.driveId);
  if (cached) {
    imgEl.src = cached;
    imgEl.classList.remove('ref-img-loading');
    return;
  }
  imgEl.src = refAtlasMod.PLACEHOLDER_SVG;
  imgEl.classList.add('ref-img-loading');
  refAtlasMod.fetchPrivatePlateUrl(state.config, im, {
    fetchBlob: (cfg, id) => fetchDriveMediaBlob(cfg, id, gfetchQuiet),
    account: acct
  }).then((url) => {
    if (!stillCurrent()) return;
    imgEl.classList.remove('ref-img-loading');
    if (url) imgEl.src = url;
    else if (im.fallbackSrc) imgEl.src = im.fallbackSrc;
  }).catch(() => {
    if (!stillCurrent()) return;
    imgEl.classList.remove('ref-img-loading');
    if (im.fallbackSrc) imgEl.src = im.fallbackSrc;
  });
}

function hasReferenceDrawer(field, part) {
  if (resolvedRefFor(field, part)) return true;
  if (!Array.isArray(field.options) || field.options.length === 0) return false;
  const sc = schemaOf(part);
  if (!sc || !Array.isArray(sc.fields)) return false;
  if (sc.fields.some((f) => resolvedRefFor(f, part) && PATHEXAM_PRIMARY_IDS.test(f.id))) return false;
  const firstDx = sc.fields.find((f) => Array.isArray(f.options) && f.options.length > 0 && PATHEXAM_PRIMARY_IDS.test(f.id));
  return firstDx ? firstDx.id === field.id : false;
}

function refPhotoCount(ref) {
  return (ref?.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0);
}

/** Visible reference-bearing fields on `part` (used for the part-header Atlas button and drawer tabs). */
function visibleReferenceFields(part) {
  if (!part) return [];
  const sc = schemaOf(part);
  if (!sc || !Array.isArray(sc.fields)) return [];
  const out = [];
  for (const f of sc.fields) {
    if (!isVisible(f, part.values)) continue;
    const ref = resolvedRefFor(f, part);
    if (!ref) continue;
    out.push({ field: f, label: f.label || f.id, ref, photoCount: refPhotoCount(ref) });
  }
  return out;
}

function isRefDrawerOpenFor(part, fieldId) {
  return Boolean(refDrawerState.open && part && refDrawerState.partLabel === part.label && refDrawerState.fieldId === fieldId);
}

function closeReferenceDrawer({ rerender = true } = {}) {
  if (!refDrawerState.open) return;
  refDrawerState.open = false;
  refDrawerState.activeGroupIdx = 'all';
  if (rerender && state.caseState) render();
  else renderRefDrawer();
}

function openReferenceDrawer(part, fieldId, { toggle = true } = {}) {
  if (!part || !fieldId) return;
  if (toggle && isRefDrawerOpenFor(part, fieldId)) {
    closeReferenceDrawer();
    return;
  }
  closeReviewDrawer({ rerender: false });
  const switching = refDrawerState.partLabel !== part.label || refDrawerState.fieldId !== fieldId;
  refDrawerState.open = true;
  refDrawerState.partLabel = part.label;
  refDrawerState.fieldId = fieldId;
  if (switching) {
    refDrawerState.activeGroupIdx = 'all';
  }
  render();
}

/** Compact part-header Atlas button opening all visible reference galleries for the active part. */
function partAtlasButton(part) {
  const refs = visibleReferenceFields(part);
  if (!refs.length) return null;
  const totalPhotos = refs.reduce((n, r) => n + r.photoCount, 0);
  const open = refDrawerState.open && refDrawerState.partLabel === part.label;
  const label = totalPhotos > 0 ? `Atlas (${totalPhotos})` : 'Atlas';
  return el('button', {
    type: 'button',
    id: 'btn-part-atlas',
    class: `btn small ref-atlas-btn${open ? ' is-open' : ''}`,
    'aria-expanded': String(open),
    title: open
      ? 'Close Reference Atlas drawer and return to Report (Esc)'
      : `Browse all ${refs.length} reference ${refs.length === 1 ? 'gallery' : 'galleries'} for this template in the side drawer`,
    onclick: () => {
      if (open) {
        closeReferenceDrawer();
      } else {
        openReferenceDrawer(part, refs[0].field.id, { toggle: false });
      }
    }
  }, el('span', { 'aria-hidden': 'true', text: '\u25e7' }), document.createTextNode(label));
}

function referenceToggle(field, part) {
  if (!hasReferenceDrawer(field, part)) return null;
  const ref = resolvedRefFor(field, part);
  const open = isRefDrawerOpenFor(part, field.id);
  if (!ref) {
    // Primary diagnosis field without an open-licence photo gallery yet: show compact My slides toggle.
    let slideSuffix = '';
    if (state.pathexam.index) {
      const info = templateSystemInfo(part);
      const opt = selectedOptionForField(field, part) || info.tplName;
      const m = matchEntityToCatalog(
        { templateId: info.tplId, option: opt, system: info.system, isCytology: info.isCytology },
        state.pathexam.index,
        state.pathexam.state.overrides
      );
      slideSuffix = ` (${m.count})`;
    }
    const label = open ? `Hide slides${slideSuffix}` : `My slides${slideSuffix}`;
    return el('button', {
      type: 'button', class: 'ref-toggle pathexam-only', 'aria-expanded': String(open),
      title: 'Open your matched PathExam reference slides, QR for iPad, or flag as a scan gap',
      onclick: () => openReferenceDrawer(part, field.id, { toggle: true })
    }, el('span', { 'aria-hidden': 'true', text: '\u25e7' }), document.createTextNode(label));
  }
  // A panel without images (criteria-only) is labelled for what it holds.
  const photoCount = refPhotoCount(ref);
  const label = photoCount > 0
    ? (open ? `Hide photos (${photoCount})` : `Compare photos (${photoCount})`)
    : (open ? 'Hide criteria' : 'Show criteria');
  return el('button', {
    type: 'button', class: 'ref-toggle', 'aria-expanded': String(open),
    title: ref.title || (photoCount > 0 ? 'Show reference images in side drawer' : 'Show reference criteria in side drawer'),
    onclick: () => openReferenceDrawer(part, field.id, { toggle: true })
  }, el('span', { 'aria-hidden': 'true', text: '\u25e7' }), document.createTextNode(label));
}

function buildPathExamStripForField(field, part, ref) {
  const isDiagField = PATHEXAM_PRIMARY_IDS.test(field.id) || !ref;
  if (!isDiagField) return null;
  const info = templateSystemInfo(part);
  const selectedOpt = selectedOptionForField(field, part);
  const stripArgs = {
    templateId: info.tplId,
    templateName: info.tplName,
    option: selectedOpt,
    system: info.system,
    isCytology: info.isCytology,
    pathExamState: state.pathexam.state,
    pathExamIndex: state.pathexam.index,
    settings: loadPathExamSettings(),
    onFlag: (flag) => flagEntityToScan(flag),
    onPin: (pinArgs) => openPathExamPinModal(pinArgs),
    onOpenSettings: () => openSettings(),
    onOpenObservatory: (tab) => openObservatory(tab)
  };
  if (obsUiMod) return obsUiMod.buildPathExamDrawerStrip(stripArgs);
  const slot = el('div', { class: 'pathexam-strip' }, el('span', { class: 'pathexam-strip-meta', text: 'Loading PathExam reference strip\u2026' }));
  loadObservatoryUi().then((mod) => {
    if (slot.isConnected) slot.replaceWith(mod.buildPathExamDrawerStrip(stripArgs));
  }).catch(() => {});
  return slot;
}

function hideRefDrawerDom() {
  if (nodes.refDrawer) {
    nodes.refDrawer.hidden = true;
    nodes.refDrawer.replaceChildren();
    delete nodes.refDrawer.dataset.activeField;
    delete nodes.refDrawer.dataset.drawerScope;
  }
  if (nodes.refDrawerBackdrop) nodes.refDrawerBackdrop.hidden = true;
  if (nodes.cols?.report) nodes.cols.report.classList.remove('is-ref-drawer-open');
  if (nodes.workspace) delete nodes.workspace.dataset.refDrawer;
}

function renderRefDrawer() {
  if (!nodes.refDrawer) return;
  if (!refDrawerState.open || !state.caseState) {
    hideRefDrawerDom();
    return;
  }
  const part = activePart();
  const sc = part ? schemaOf(part) : null;
  if (!part || !sc || !Array.isArray(sc.fields)) {
    refDrawerState.open = false;
    hideRefDrawerDom();
    return;
  }

  // If the user switched parts or templates, close cleanly if the old field no longer applies.
  const refs = visibleReferenceFields(part);
  let field = sc.fields.find((f) => f.id === refDrawerState.fieldId && isVisible(f, part.values) && hasReferenceDrawer(f, part)) || null;
  if (!field && refDrawerState.partLabel === part.label && refs.length) {
    field = refs[0].field;
    refDrawerState.fieldId = field.id;
    refDrawerState.activeGroupIdx = 'all';
  }
  if (!field || refDrawerState.partLabel !== part.label) {
    refDrawerState.open = false;
    hideRefDrawerDom();
    return;
  }

  if (nodes.cols?.report) nodes.cols.report.classList.add('is-ref-drawer-open');
  if (nodes.workspace) nodes.workspace.dataset.refDrawer = 'true';
  nodes.refDrawer.hidden = false;
  if (nodes.refDrawerBackdrop) nodes.refDrawerBackdrop.hidden = false;

  if (!refDrawerMod) {
    nodes.refDrawer.replaceChildren(el('div', { class: 'ref-drawer-loading', text: 'Loading Reference Atlas\u2026' }));
    loadRefDrawer().then(() => renderRefDrawer()).catch((err) => {
      toast(`Could not load Reference Atlas drawer: ${err.message}`);
      closeReferenceDrawer();
    });
    return;
  }

  const ref = resolvedRefFor(field, part);
  const canChoose = field.type === 'select' || field.type === 'multiselect' || (!field.type && Array.isArray(field.options));
  const fieldOpts = canChoose ? optionsFor(field, part.values) : [];
  const acct = state.refAtlas.account || canonicalEmail(currentUser()) || 'local';

  refDrawerMod.renderRefDrawerContent(nodes.refDrawer, {
    el,
    part,
    field,
    ref,
    illustratedFields: refs,
    drawerState: refDrawerState,
    fieldOptions: fieldOpts,
    labelForField: (opt) => labelFor(field, opt),
    currentValue: part.values[field.id],
    canChooseOption: canChoose,
    pathExamStripNode: buildPathExamStripForField(field, part, ref),
    isPrivateImage: (im) => !!refAtlasMod?.hasPrivateDriveImage(im),
    cachedPrivateUrl: (driveId) => refAtlasMod?.cachedPrivatePlateUrl?.(acct, driveId) || '',
    placeholderSvg: refAtlasMod?.PLACEHOLDER_SVG || '',
    hydrateImage: (imgEl, im) => hydratePrivatePlate(imgEl, im),
    onSelectField: (nextFieldId) => {
      refDrawerState.fieldId = nextFieldId;
      refDrawerState.activeGroupIdx = 'all';
      render();
    },
    onSelectGroup: (groupIdx) => {
      refDrawerState.activeGroupIdx = groupIdx;
      renderRefDrawer();
    },
    onToggleCompareMode: () => {
      refDrawerState.compareMode = !refDrawerState.compareMode;
      renderRefDrawer();
    },
    onToggleComparePlate: (plateItem) => {
      const exists = refDrawerState.comparePlates.some((x) => x.key === plateItem.key);
      if (exists) {
        refDrawerState.comparePlates = refDrawerState.comparePlates.filter((x) => x.key !== plateItem.key);
      } else {
        refDrawerState.comparePlates = [...refDrawerState.comparePlates.slice(-1), plateItem];
      }
      renderRefDrawer();
    },
    onClearCompare: () => {
      refDrawerState.comparePlates = [];
      renderRefDrawer();
    },
    onToggleCaption: (pKey) => {
      if (refDrawerState.expandedCaptions.has(pKey)) refDrawerState.expandedCaptions.delete(pKey);
      else refDrawerState.expandedCaptions.add(pKey);
      renderRefDrawer();
    },
    onChooseOption: (opt, lbl) => {
      if (field.type === 'multiselect') {
        const cur = Array.isArray(part.values[field.id]) ? part.values[field.id] : [];
        if (!cur.includes(opt)) setValue(field.id, toggleOption(field, cur, opt));
      } else {
        setValue(field.id, opt);
      }
      toast(`Chose "${lbl}"`);
    },
    onOpenLightbox: (items, idx) => openLightbox(items, idx),
    onClose: () => closeReferenceDrawer()
  });
}

// Full-size view of a reference image; Esc, the close button or a click outside the figure dismisses it.
// Accepts either `(items, startIdx)` from a gallery panel or a single `(im, heading)` pair for compatibility.
let lightboxKeyHandler = null;
function openLightbox(itemsOrIm, startIdxOrHeading = 0) {
  const list = Array.isArray(itemsOrIm)
    ? itemsOrIm.filter((entry) => entry && entry.im)
    : (itemsOrIm ? [{ im: itemsOrIm, heading: typeof startIdxOrHeading === 'string' ? startIdxOrHeading : '' }] : []);
  if (!list.length) return;
  let idx = Array.isArray(itemsOrIm)
    ? Math.max(0, Math.min(Number(startIdxOrHeading) || 0, list.length - 1))
    : 0;
  let zoomed = false;

  let dlg = document.getElementById('ref-lightbox');
  if (!dlg) {
    dlg = el('dialog', { id: 'ref-lightbox', class: 'ref-lightbox', 'aria-label': 'Reference image' });
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', () => {
      dlg.classList.remove('is-zoomed');
      if (lightboxKeyHandler) {
        document.removeEventListener('keydown', lightboxKeyHandler);
        lightboxKeyHandler = null;
      }
    });
    document.body.append(dlg);
  }
  if (lightboxKeyHandler) {
    document.removeEventListener('keydown', lightboxKeyHandler);
    lightboxKeyHandler = null;
  }

  const multi = list.length > 1;
  const zoomBtn = el('button', {
    type: 'button', class: 'ref-lightbox-btn ref-lightbox-zoom', 'aria-pressed': 'false',
    title: 'Zoom in (2\u00d7)', text: 'Zoom in'
  });
  const closeBtn = el('button', {
    type: 'button', class: 'ref-lightbox-btn ref-lightbox-close', 'aria-label': 'Close',
    text: '\u00d7', onclick: () => dlg.close()
  });
  const prevBtn = el('button', {
    type: 'button', class: 'ref-lightbox-nav ref-lightbox-prev', 'aria-label': 'Previous photo',
    title: 'Previous photo (Left arrow)', text: '\u2039', hidden: !multi, disabled: !multi
  });
  const nextBtn = el('button', {
    type: 'button', class: 'ref-lightbox-nav ref-lightbox-next', 'aria-label': 'Next photo',
    title: 'Next photo (Right arrow)', text: '\u203a', hidden: !multi, disabled: !multi
  });
  const img = el('img', { class: 'ref-lightbox-img', title: 'Click to zoom in (2\u00d7)' });
  const stage = el('div', { class: 'ref-lightbox-stage' }, img);
  const headingEl = el('span', { class: 'ref-lightbox-heading' });
  const counterEl = el('span', { class: 'ref-lightbox-counter', 'aria-live': 'polite' });
  const captionEl = el('span', { class: 'ref-caption' });
  const creditEl = el('span', { class: 'ref-credit' });

  const setZoom = (next, clickEvent = null) => {
    if (next) {
      const rect = img.getBoundingClientRect();
      const rx = clickEvent && typeof clickEvent.clientX === 'number' && rect.width > 0
        ? Math.max(0, Math.min(1, (clickEvent.clientX - rect.left) / rect.width))
        : 0.5;
      const ry = clickEvent && typeof clickEvent.clientY === 'number' && rect.height > 0
        ? Math.max(0, Math.min(1, (clickEvent.clientY - rect.top) / rect.height))
        : 0.5;
      zoomed = true;
      dlg.classList.add('is-zoomed');
      stage.classList.add('is-zoomed');
      img.classList.add('is-zoomed');
      img.style.width = rect.width > 0 ? `${Math.round(rect.width * 2)}px` : '200%';
      zoomBtn.textContent = 'Zoom out';
      zoomBtn.setAttribute('aria-pressed', 'true');
      zoomBtn.title = 'Reset zoom (1\u00d7)';
      img.title = 'Click to zoom out (1\u00d7)';
      requestAnimationFrame(() => {
        if (!zoomed) return;
        stage.scrollLeft = Math.max(0, img.offsetWidth * rx - stage.clientWidth / 2);
        stage.scrollTop = Math.max(0, img.offsetHeight * ry - stage.clientHeight / 2);
      });
    } else {
      zoomed = false;
      dlg.classList.remove('is-zoomed');
      stage.classList.remove('is-zoomed');
      img.classList.remove('is-zoomed');
      img.style.width = '';
      stage.scrollLeft = 0;
      stage.scrollTop = 0;
      zoomBtn.textContent = 'Zoom in';
      zoomBtn.setAttribute('aria-pressed', 'false');
      zoomBtn.title = 'Zoom in (2\u00d7)';
      img.title = 'Click to zoom in (2\u00d7)';
    }
  };

  const paint = () => {
    const { im, heading = '' } = list[idx];
    if (refAtlasMod?.hasPrivateDriveImage(im)) {
      hydratePrivatePlate(img, im, () => dlg.open && list[idx]?.im === im);
    } else {
      img.classList.remove('ref-img-loading');
      img.src = im.src;
    }
    img.alt = im.caption || heading || 'Reference image';
    headingEl.textContent = heading;
    headingEl.hidden = !heading;
    counterEl.textContent = `${idx + 1} / ${list.length}`;
    captionEl.textContent = im.caption || '';
    captionEl.hidden = !im.caption;
    creditEl.replaceChildren();
    if (im.credit || im.source) {
      creditEl.hidden = false;
      creditEl.append(
        ...(im.source ? [el('span', { class: 'ref-source-pill', text: im.source })] : []),
        ...(im.credit ? [im.url ? el('a', { href: im.url, target: '_blank', rel: 'noopener', text: im.credit }) : document.createTextNode(im.credit)] : []),
        ...(im.license ? [document.createTextNode(` \u00b7 ${im.license}`)] : [])
      );
    } else {
      creditEl.hidden = true;
    }
  };

  const step = (delta) => {
    if (!multi) return;
    idx = (idx + delta + list.length) % list.length;
    setZoom(false);
    paint();
  };

  zoomBtn.onclick = () => setZoom(!zoomed);
  img.onclick = (e) => setZoom(!zoomed, e);
  prevBtn.onclick = () => step(-1);
  nextBtn.onclick = () => step(1);

  const shell = el('div', { class: 'ref-lightbox-shell' },
    el('div', { class: 'ref-lightbox-bar' }, zoomBtn, closeBtn),
    el('figure', { class: 'ref-lightbox-figure' },
      el('div', { class: 'ref-lightbox-body' }, prevBtn, stage, nextBtn),
      el('figcaption', { class: 'ref-lightbox-caption' },
        el('div', { class: 'ref-lightbox-caphead' }, headingEl, counterEl),
        captionEl,
        creditEl)));

  dlg.classList.remove('is-zoomed');
  dlg.replaceChildren(shell);
  paint();

  lightboxKeyHandler = (e) => {
    if (!dlg.open || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft' && multi) { e.preventDefault(); e.stopPropagation(); step(-1); }
    else if (e.key === 'ArrowRight' && multi) { e.preventDefault(); e.stopPropagation(); step(1); }
  };
  document.addEventListener('keydown', lightboxKeyHandler);

  if (typeof dlg.showModal === 'function') {
    if (!dlg.open) dlg.showModal();
  } else {
    dlg.setAttribute('open', '');
  }
}

// Consecutive fields sharing a `group` render inside one collapsible fieldset
// (e.g. "Macroscopy" on the benign resection templates). Ungrouped fields stay flat.
// With `pack`, each group's fields go into an auto-fitting grid instead of a single column,
// the summary carries a filled/total count, and a group that is finished collapses itself
// (only until the user touches it - an explicit toggle is remembered and wins).
function groupFields(fields, part, index, pack = false) {
  const out = [];
  let current = null;
  for (const f of fields) {
    const node = renderField(f, part, index);
    if (pack) {
      const count = f.type === 'select' || f.type === 'multiselect' ? optionsFor(f, part.values).length : 0;
      if (spanFull(f, count)) node.classList.add('span-full');
    }
    if (!f.group) {
      // Ungrouped runs pack too - several resections (colon, the benign organ templates) have no groups
      // in the histology column at all, and one field per row is exactly what wastes the width there.
      if (!pack) { current = null; out.push(node); continue; }
      if (!current || current.name !== null) { current = { name: null, node: el('div', { class: 'field-grid loose' }) }; out.push(current.node); }
      current.node.append(node);
      continue;
    }
    if (!current || current.name !== f.group) {
      const key = `signout.group.${f.group}`;
      const stored = localStorage.getItem(key);
      const members = fields.filter((x) => x.group === f.group);
      const progress = progressOf(members, part.values, isVisible);
      const summary = el('summary', { text: f.group });
      if (pack && progress.shown) {
        summary.append(el('span', { class: 'group-count', text: progress.complete ? `\u2713 ${progress.shown}` : `${progress.filled}/${progress.shown}` }));
      }
      const details = el('details', { class: `field-group${pack && progress.complete ? ' complete' : ''}`, 'data-group': f.group }, summary);
      details.open = stored ? stored !== 'closed' : !(pack && progress.complete);
      details.addEventListener('toggle', () => localStorage.setItem(key, details.open ? 'open' : 'closed'));
      const body = pack ? el('div', { class: 'field-grid' }) : details;
      if (pack) details.append(body);
      current = { name: f.group, node: body };
      out.push(details);
    }
    current.node.append(node);
  }
  return out;
}

// The group index above a packed form: one pill per group, showing how many of its visible fields are
// still empty. Clicking opens that group and scrolls to it, which beats scrolling a 75-field column.
function sectionRail(fields, part) {
  const names = [];
  for (const f of fields) if (f.group && !names.includes(f.group)) names.push(f.group);
  if (names.length < 2) return null;
  const rail = el('nav', { class: 'section-rail', 'aria-label': 'Form sections' });
  for (const name of names) {
    const progress = progressOf(fields.filter((f) => f.group === name), part.values, isVisible);
    rail.append(el('button', {
      type: 'button', class: progress.complete ? 'complete' : '', title: `Go to ${name}`,
      onclick: () => {
        const details = nodes.panel.querySelector(`.field-group[data-group="${CSS.escape(name)}"]`);
        if (!details) return;
        details.open = true;
        localStorage.setItem(`signout.group.${name}`, 'open');
        details.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, document.createTextNode(name),
      el('span', { class: 'n', text: progress.complete ? '\u2713' : `${progress.shown - progress.filled}` })));
  }
  return rail;
}

// Alt+Down / Alt+Up move to the next or previous field that still has no value, skipping hidden ones.
// Sign-out then runs as: answer, jump, answer - without reaching for the mouse to find the next gap.
function jumpToUnset(direction) {
  const part = state.caseState?.parts?.[state.activePart];
  if (!part) return false;
  const fields = [...nodes.panel.querySelectorAll('.field[data-field]'), ...nodes.macroPanel.querySelectorAll('.field[data-field]')]
    .filter((n) => !n.classList.contains('hidden'));
  const empty = fields.filter((n) => {
    const v = part.values[n.dataset.field];
    return Array.isArray(v) ? !v.length : v === undefined || v === null || v === '';
  });
  if (!empty.length) { toast('Every visible field has a value'); return true; }
  // Move relative to where the cursor is, whether or not that field is itself empty; wrap round the ends.
  const active = document.activeElement?.closest?.('.field[data-field]');
  const from = active ? fields.indexOf(active) : -1;
  const at = (n) => fields.indexOf(n);
  const next = direction > 0
    ? (empty.find((n) => at(n) > from) || empty[0])
    : ([...empty].reverse().find((n) => at(n) < from) || empty[empty.length - 1]);
  focusFieldNode(next);
  return true;
}

function focusFieldNode(node) {
  if (!node) return;
  let fieldEl = node;
  const fid = fieldEl.dataset?.field;
  const wasConnected = fieldEl.isConnected;
  const collapsedCol = fieldEl.closest('.case[data-collapsed="true"]') ? 'case'
    : fieldEl.closest('.histo[data-collapsed="true"]') ? 'histo'
    : null;
  if (collapsedCol) {
    expandColumn(collapsedCol);
    if (wasConnected && !fieldEl.isConnected && fid) {
      fieldEl = nodes.panel.querySelector(`.field[data-field="${CSS.escape(fid)}"]:not(.wiz-field)`) || fieldNode(fid);
    }
    if (!fieldEl) return;
  }
  fieldEl.closest('details')?.setAttribute('open', '');
  fieldEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const target = fieldEl.querySelector('input, textarea, select, .chips');
  target?.focus?.();
  fieldEl.classList.add('flash');
  setTimeout(() => fieldEl.classList.remove('flash'), 900);
}

function bridgeBookmarkFor(part, fieldId) {
  const bms = state.caseState?.bridgeBookmarks;
  if (!bms || !part || state.practice?.active) return null;
  return bms[`${part.label}:${fieldId}`] || bms[fieldId] || null;
}

function appendSlideJump(labelEl, part, fieldId) {
  const bm = bridgeBookmarkFor(part, fieldId);
  if (bm?.slideID) {
    labelEl.append(el('button', {
      type: 'button',
      class: 'bridge-jump-btn',
      text: 'Slide',
      title: `Jump in Han Slide${bm.stain ? ` (${bm.stain})` : ''}${bm.zoom ? ` at ${bm.zoom}\u00d7` : ''}`,
      onclick: (e) => { e.preventDefault(); e.stopPropagation(); jumpToBookmark(bm); }
    }));
  }
  return labelEl;
}

function renderField(field, part, index, idPrefix = 'f') {
  if (field.type === 'dishCounter') return dishCounterField(field, part);
  if (field.type === 'prostateCoreCalc') return prostateCoreCalcField(field, part);
  if (field.type === 'prostateSingleCoreCalc') return prostateSingleCoreCalcField(field, part);
  const visible = isVisible(field, part.values);
  const id = `${idPrefix}-${part.label}-${field.id}`;
  const value = part.values[field.id];
  const empty = field.type !== 'checkbox' && (Array.isArray(value) ? !value.length : value === undefined || value === null || value === '');
  const hasRef = hasReferenceDrawer(field, part);
  const wrap = el('div', { class: `field${visible ? '' : ' hidden'}${hasRef ? ' has-ref' : ''}${empty ? ' is-empty' : ''}`, 'data-field': field.id });

  if (field.type === 'text' || field.type === 'textarea' || field.type === 'number') {
    const input = el(field.type === 'textarea' ? 'textarea' : 'input', {
      class: 'input', id, placeholder: field.placeholder || '', rows: field.type === 'textarea' ? 2 : undefined,
      oninput: (e) => {
        markDirty();
        markFieldTouched(part, field.id);
        part.values[field.id] = e.target.value;
        wrap.classList.toggle('is-empty', e.target.value === '');
        // A derive hook may fill other fields from this one (the breast excision form reads the side and
        // margin from the specimen as received); they change in place, so the cursor stays in the box.
        const changed = applyDerived(templateOf(part).generator, part, field.id);
        const toSync = idPrefix === 'algo' ? [field.id, ...changed] : changed;
        if (toSync.length) syncControls(part, toSync);
        // Until 2026-10-23 a typed box changed what showed only through a derive hook, so fields keyed to a
        // typed value waited for the next redraw: the node fields on the colon, oral, skin SCC, ovary and vulva
        // forms, the benign thyroid nodule fields, and the pTNM override reason on the nine forms that show it
        // only once an override is typed. They now appear and go as the box is typed.
        if (changed.length || schemaOf(part).fields.some((f) => ruleReads(f.showIf, field.id))) syncVisibility(part);
        if (field.id === 'totalCoreMm' || field.id === 'coresTotal' || field.id === 'coresPositive') refreshProstateSingleCalc(part);
        renderReport(); cacheCaseSoon(state.caseState);
        if (nodes.dlgPathway?.open && cns && pathwaySupported(schemaOf(part))) {
          renderAlgoModal({ keepInspector: true });
        }
      }
    });
    if (field.type === 'text') input.type = 'text';
    if (field.type === 'number') { input.type = 'number'; input.min = field.min ?? 0; input.step = field.step ?? 1; input.inputMode = 'decimal'; }
    if (field.suffix) input.dataset.suffix = field.suffix;
    input.value = value ?? '';
    const isPriorBio = field.id === 'priorBiomarkerAccession';
    if (isPriorBio) {
      input.classList.add('mono');
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); lookupPriorIntoPartBiomarkers(part, index); }
      });
    }
    const coreControl = isPriorBio
      ? el('div', { class: 'prior-lookup-wrap' },
        input,
        el('button', {
          type: 'button',
          class: 'btn ghost small prior-lookup-btn',
          text: 'Lookup',
          title: 'Look up this prior core/biomarker accession in Google Drive and pre-fill the biomarker summary',
          onclick: () => lookupPriorIntoPartBiomarkers(part, index)
        }))
      : input;
    wrap.append(appendSlideJump(el('label', { for: id, text: field.label }), part, field.id),
      hasRef ? el('div', { class: 'field-control' }, coreControl, referenceToggle(field, part)) : coreControl);
    return wrap;
  }

  if (field.type === 'checkbox') {
    const input = el('input', { type: 'checkbox', id, onchange: (e) => setValue(field.id, e.target.checked) });
    input.checked = !!value;
    const control = hasRef
      ? el('div', { class: 'field-control' }, input, referenceToggle(field, part))
      : el('div', {}, input);
    wrap.append(appendSlideJump(el('label', { for: id, text: field.label }), part, field.id), control);
    return wrap;
  }

  const options = optionsFor(field, part.values);
  if (field.type === 'multiselect') {
    const chosen = Array.isArray(value) ? value : [];
    const group = el('div', {
      class: 'chips multi', role: 'group', 'aria-label': field.label, tabindex: '0', 'data-field': field.id,
      onkeydown: (e) => {
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= options.length) { e.preventDefault(); setValue(field.id, toggleOption(field, chosen, options[n - 1])); focusField(field.id); }
      }
    }, ...options.map((opt, i) => el('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(chosen.includes(opt)), onclick: () => setValue(field.id, toggleOption(field, chosen, opt))
    }, el('span', { class: 'key', text: String(i + 1) }), document.createTextNode(labelFor(field, opt)))));
    wrap.append(appendSlideJump(el('div', { class: 'field-label', id: `${id}-label`, text: field.label },
      el('span', { class: 'field-hint', text: ' (tick all that apply)' })), part, field.id),
      hasRef ? el('div', { class: 'field-control' }, group, referenceToggle(field, part)) : group);
    if (field.help) wrap.append(el('div', { class: 'field-help', text: field.help }));
    return wrap;
  }
  if (options.length <= 6) {
    const group = el('div', {
      class: 'chips', role: 'radiogroup', 'aria-label': field.label, tabindex: '0', 'data-field': field.id,
      onkeydown: (e) => {
        const n = parseInt(e.key, 10);
        if (n >= 1 && n <= options.length) { e.preventDefault(); setValue(field.id, options[n - 1]); focusField(field.id); }
      }
    }, ...options.map((opt, i) => el('button', {
      type: 'button', class: 'chip', 'aria-pressed': String(opt === value), onclick: () => setValue(field.id, opt)
    }, el('span', { class: 'key', text: String(i + 1) }), document.createTextNode(labelFor(field, opt)))));
    wrap.append(appendSlideJump(el('div', { class: 'field-label', id: `${id}-label`, text: field.label }), part, field.id),
      hasRef ? el('div', { class: 'field-control' }, group, referenceToggle(field, part)) : group);
    return wrap;
  }

  // A blank value the list does not offer (a pasted request that named no site) shows as blank, not as
  // the first option, which the report is not printing.
  const blank = value === '' && !options.includes('') ? [el('option', { value: '', text: labelFor(field, '') })] : [];
  if (blank.length) blank[0].selected = true;
  const optionNode = (opt) => {
    const o = el('option', { value: opt, text: labelFor(field, opt) });
    if (opt === value) o.selected = true;
    return o;
  };
  // `optionGroups` ([{label, options}]) only groups the list for reading; the flat `options` stays the
  // list that is validated and printed, and any option no group names is listed after the groups.
  const grouped = Array.isArray(field.optionGroups) && field.optionGroups.length
    ? [
      ...field.optionGroups.map((g) => el('optgroup', { label: g.label }, ...g.options.filter((o) => options.includes(o)).map(optionNode))),
      ...options.filter((o) => !field.optionGroups.some((g) => g.options.includes(o))).map(optionNode)
    ]
    : null;
  const select = el('select', { class: 'input', id, onchange: (e) => { syncSelectTitle(e.target); setValue(field.id, e.target.value); } },
    ...blank,
    ...(grouped || options.map(optionNode)));
  syncSelectTitle(select);
  wrap.append(appendSlideJump(el('label', { for: id, text: field.label }), part, field.id),
    hasRef ? el('div', { class: 'field-control' }, select, referenceToggle(field, part)) : select);
  // Help prints under a grouped list only: the boundary between the groups is what it explains, and the
  // older selects keep their help as schema notes.
  if (grouped && field.help) wrap.append(el('div', { class: 'field-help', text: field.help }));
  return wrap;
}

// ---------- HER2 DISH calculator (field type `dishCounter`; generators/dish_calculator.js, lazy-loaded) ----------
//
// The QMH 20-nucleus grid: HER2 (black) and CEP17 (red) signals per nucleus, nuclei 1-10 in the first
// column and 11-20 in the second, so Tab or Enter runs 1 to 20 in order. Every keystroke stores the
// counts and hands them to the generator's derive hook, which fills the cells counted, both averages,
// the ratio and the result. The grid is never redrawn while typing, so focus stays in it; the controls
// the hook changed are updated in place. Add 10 nuclei extends the grid (the stored list keeps its
// length, blank rows included, so the grid comes back the same size).
function dishCounterField(field, part) {
  const stored = Array.isArray(part.values[field.id]) ? part.values[field.id] : [];
  const rows = Math.max(dishCalcMod.MIN_NUCLEI, Math.ceil(stored.length / 10) * 10);
  const cell = (k, w) => String((Array.isArray(stored[k]) ? stored[k][w] : '') ?? '');
  const id = `f-${part.label}-${field.id}`;
  const inputs = [];
  const summary = el('div', { class: 'dish-summary', 'aria-live': 'polite' });
  const bad = (input) => { const ok = /^\d{0,3}$/.test(input.value.trim()); input.classList.toggle('bad', !ok); input.setAttribute('aria-invalid', String(!ok)); };
  const read = () => Array.from({ length: rows }, (_, k) => [inputs[2 * k].value.trim(), inputs[2 * k + 1].value.trim()]);
  const clear = el('button', {
    type: 'button', class: 'btn ghost small danger', text: 'Clear counts',
    onclick: () => { if (confirm('Clear every count in the HER2 DISH calculator?')) setValue(field.id, []); }
  });
  const showClear = (list) => { clear.hidden = !list.some((r) => Array.isArray(r) && (String(r[0] ?? '').trim() || String(r[1] ?? '').trim())); };
  const onEdit = (e) => {
    bad(e.target);
    markDirty();
    part.values[field.id] = read();
    showClear(part.values[field.id]);
    syncControls(part, applyDerived(templateOf(part).generator, part, field.id));
    paintDishSummary(summary, part.values);
    renderReport();
    cacheCaseSoon(state.caseState);
  };
  const onKey = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const at = inputs.indexOf(e.target) + (e.shiftKey ? -1 : 1);
    if (inputs[at]) { inputs[at].focus(); inputs[at].select(); }
  };
  const columns = [];
  for (let start = 0; start < rows; start += 10) {
    const col = el('div', { class: 'dish-col', role: 'group', 'aria-label': `Nuclei ${start + 1} to ${start + 10}` },
      el('span', { class: 'dish-colhead', text: '#' }),
      el('span', { class: 'dish-colhead' }, el('i', { class: 'dish-dot her2', 'aria-hidden': 'true' }), 'HER2'),
      el('span', { class: 'dish-colhead' }, el('i', { class: 'dish-dot cep17', 'aria-hidden': 'true' }), 'CEP17'));
    for (let k = start; k < start + 10; k++) {
      col.append(el('span', { class: 'dish-n', text: String(k + 1) }));
      for (const [w, probe] of [[0, 'HER2'], [1, 'CEP17']]) {
        const input = el('input', {
          class: 'input dish-in', type: 'text', id: `${id}-${w ? 'c' : 'h'}${k + 1}`, inputmode: 'numeric', pattern: '[0-9]*',
          maxlength: '3', autocomplete: 'off', 'aria-label': `Nucleus ${k + 1}, ${probe} signals`, oninput: onEdit, onkeydown: onKey
        });
        input.value = cell(k, w);
        bad(input);
        inputs.push(input);
        col.append(input);
      }
    }
    columns.push(col);
  }
  showClear(stored);
  const hasRef = hasReferenceDrawer(field, part);
  const actions = el('div', { class: 'dish-actions' },
    hasRef ? referenceToggle(field, part) : null,
    el('button', {
      type: 'button', class: 'btn ghost small', text: 'Add 10 nuclei', title: 'Extend the grid for a longer count or a second population',
      onclick: () => {
        markDirty();
        part.values[field.id] = [...read(), ...Array.from({ length: 10 }, () => ['', ''])];
        render();
        requestAnimationFrame(() => document.getElementById(`${id}-h${rows + 1}`)?.focus());
      }
    }),
    clear);
  paintDishSummary(summary, part.values);
  const wrap = el('div', { class: `field dish-calc${hasRef ? ' has-ref' : ''}`, 'data-field': field.id },
    el('div', { class: 'dish-head' }, el('div', { class: 'field-label', id: `${id}-label`, text: field.label }), actions));
  if (field.help) wrap.append(el('div', { class: 'field-help', text: field.help }));
  wrap.append(el('div', { class: 'dish-grid', role: 'group', 'aria-labelledby': `${id}-label` }, ...columns), summary);
  return wrap;
}

/** The line under the grid: the four numbers, then the group and the result they give. */
function paintDishSummary(node, values) {
  const v = dishCalcMod.calculatorView(values);
  const stat = (label, value) => el('span', { class: 'dish-stat' }, `${label} `, el('b', { text: value || '\u2013' }));
  const nucleiText = v.cells >= v.min ? String(v.cells) : `${v.cells} of ${v.min}`;
  const group = v.group ? el('span', { class: 'dish-group', text: `Group ${v.group}` }) : null;
  const say = {
    empty: () => [`Count at least ${v.min} nuclei; the cells counted, both averages, the ratio and the result below fill in as you go.`],
    'no-ratio': () => ['No CEP17 signal counted yet, so there is no ratio.'],
    counting: () => (v.group ? [group, ` so far (${v.rule}); ${v.min - v.cells} more to count.`] : [`${v.min - v.cells} more nuclei to count.`]),
    'needs-ihc': () => [group, ` (${v.rule}): choose the concurrent HER2 IHC score below to fill in the result.`],
    done: () => [group, ` (${v.rule}) \u2192 ${v.result}.`,
      ...(v.recount ? [el('span', { class: 'dish-recount', text: ` IHC 2+: recount at least ${v.min} nuclei, including the IHC 2+ area, by a second observer blinded to this count (ASCO/CAP).` })] : [])]
  }[v.state]();
  node.replaceChildren(
    el('div', { class: 'dish-stats' }, stat('Nuclei', nucleiText), stat('HER2 per cell', v.her2Text), stat('CEP17 per cell', v.cep17Text), stat('Ratio', v.ratioText)),
    el('div', { class: `dish-verdict ${v.state}` }, ...say));
}

// ---------- Prostate core-by-core calculator (field type `prostateCoreCalc`; generators/prostate_calculator.js, lazy-loaded) ----------
function prostateCoreCalcField(field, part) {
  const stored = Array.isArray(part.values[field.id]) ? part.values[field.id].map(prostateCalcMod.normaliseCoreRow) : [];
  const id = `f-${part.label}-${field.id}`;
  const summary = el('div', { class: 'dish-summary pcalc-summary', 'aria-live': 'polite' });
  const rowInputs = [];
  const focusOrder = [];

  const blankRow = () => ({ lengthMm: '', tumourMm: '', grade: 'Benign', pct4: '', gp3Mm: '', gp4Mm: '', gp5Mm: '', discontinuous: false });
  const read = () => rowInputs.map((r) => ({
    lengthMm: r.len.value.trim(),
    tumourMm: r.tum.value.trim(),
    grade: r.grade.value,
    pct4: r.pct4.value.trim(),
    gp3Mm: r.gp3.value.trim(),
    gp4Mm: r.gp4.value.trim(),
    gp5Mm: r.gp5.value.trim(),
    discontinuous: r.disc.checked
  }));

  const syncRowsVisuals = (v) => {
    const rvs = v?.rowViews || [];
    rowInputs.forEach((r, idx) => {
      const rv = rvs[idx];
      if (!rv) return;
      const pctText = rv.pctCore !== null ? (rv.exceedsCore ? '>100%' : `${rv.pctCore}%`) : '–';
      r.pctCell.textContent = pctText;
      r.pctCell.classList.toggle('is-warn', !!rv.exceedsCore);
      r.pctCell.classList.toggle('is-pos', rv.pctCore !== null && !rv.exceedsCore);
      r.patBtn.classList.toggle('active', !!rv.hasPatternMm);
      if (rv.hasPatternMm) {
        r.tum.value = rv.tumLen !== null ? prostateCalcMod.fmtNum(rv.tumLen) : '';
        r.tum.readOnly = true;
        r.tum.title = 'Calculated from GP3 / GP4 / GP5 lengths';
        r.grade.value = rv.grade;
        r.grade.disabled = true;
        r.pct4.value = rv.pct4;
        r.pct4.disabled = true;
        r.pct4.placeholder = rv.grade === '3+4' || rv.grade === '4+3' ? (rv.pct4 || '–') : '–';
        r.disc.checked = !!rv.discontinuous;
      } else {
        r.tum.readOnly = false;
        r.tum.title = 'Tumour length in mm (supports summed foci, e.g. 1.5 + 2)';
        r.grade.disabled = false;
        const gs7 = r.grade.value === '3+4' || r.grade.value === '4+3';
        r.pct4.disabled = !gs7;
        r.pct4.placeholder = gs7 ? '20' : '–';
        if (!gs7) r.pct4.value = '';
      }
      r.clearPatBtn.hidden = !rv.hasPatternMm;
    });
  };

  const commitInPlace = ({ immediateCache = false } = {}) => {
    markDirty();
    part.values[field.id] = read();
    const changed = applyDerived(templateOf(part).generator, part, field.id);
    if (changed.length) {
      syncControls(part, changed);
      syncVisibility(part);
    }
    const v = paintProstateCalcSummary(summary, part.values);
    syncRowsVisuals(v);
    refreshProstateSingleCalc(part);
    renderReport();
    if (immediateCache) cacheCase(state.caseState);
    else cacheCaseSoon(state.caseState);
  };

  const onKey = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const at = focusOrder.indexOf(e.target) + (e.shiftKey ? -1 : 1);
    if (focusOrder[at]) { focusOrder[at].focus(); focusOrder[at].select?.(); }
  };

  const setRows = (nextRows, focusIdx = -1) => {
    markDirty();
    part.values[field.id] = nextRows;
    applyDerived(templateOf(part).generator, part, field.id);
    render();
    if (focusIdx >= 0) requestAnimationFrame(() => document.getElementById(`${id}-len-${focusIdx}`)?.focus());
  };

  const makePresetBtn = (n) => el('button', {
    type: 'button', class: 'btn ghost small', text: n === 1 ? '1 core' : `${n} cores`,
    title: `Start with ${n} ${n === 1 ? 'core row' : 'core rows'} in this container`,
    onclick: () => setRows(Array.from({ length: n }, blankRow), 0)
  });

  const actions = el('div', { class: 'dish-actions' });
  if (!stored.length) {
    actions.append(makePresetBtn(1), makePresetBtn(2), makePresetBtn(3), makePresetBtn(4), el('button', {
      type: 'button', class: 'btn ghost small', text: '+ Core',
      onclick: () => setRows([blankRow()], 0)
    }));
  } else {
    actions.append(
      el('button', {
        type: 'button', class: 'btn ghost small', text: '+ Core',
        onclick: () => setRows([...read(), blankRow()], stored.length)
      }),
      el('button', {
        type: 'button', class: 'btn ghost small', text: 'All benign',
        title: 'Mark every core in this container as Benign and clear tumour lengths',
        onclick: () => setRows(read().map((r) => ({ ...r, tumourMm: '', grade: 'Benign', pct4: '', gp3Mm: '', gp4Mm: '', gp5Mm: '', discontinuous: false })))
      }),
      el('button', {
        type: 'button', class: 'btn ghost small danger', text: 'Clear',
        onclick: () => { if (confirm('Clear all core rows in this container?')) setRows([]); }
      })
    );
  }

  const wrap = el('div', { class: 'field dish-calc prostate-calc', 'data-field': field.id },
    el('div', { class: 'dish-head' }, el('div', { class: 'field-label', id: `${id}-label`, text: field.label }), actions));
  if (field.help) wrap.append(el('div', { class: 'field-help', text: field.help }));

  if (stored.length) {
    const table = el('div', { class: 'pcalc-table', role: 'group', 'aria-labelledby': `${id}-label` },
      el('div', { class: 'pcalc-row pcalc-head' },
        el('span', { text: '#' }),
        el('span', { text: 'Core' }),
        el('span', { text: 'Tumour' }),
        el('span', { text: '%' }),
        el('span', { text: 'Gleason' }),
        el('span', { text: '%GP4' }),
        el('span', { text: 'Disc' }),
        el('span', { text: 'P3/4/5' }),
        el('span', { text: '' })
      ));

    stored.forEach((r, idx) => {
      const len = el('input', {
        class: 'input pcalc-in', type: 'text', id: `${id}-len-${idx}`, inputmode: 'decimal',
        placeholder: '14', title: 'Core length in mm (supports fragmented sums, e.g. 8 + 6)',
        'aria-label': `Core ${idx + 1} length in mm`, oninput: () => commitInPlace(), onkeydown: onKey
      });
      len.value = r.lengthMm;

      const tum = el('input', {
        class: 'input pcalc-in', type: 'text', id: `${id}-tum-${idx}`, inputmode: 'decimal',
        placeholder: '0', title: 'Tumour length in mm (supports summed foci, e.g. 1.5 + 2)',
        'aria-label': `Core ${idx + 1} summed tumour length in mm`,
        oninput: () => {
          const expr = prostateCalcMod.parseMmExpr(tum.value);
          if (expr.valid && expr.total !== null && expr.total > 0) {
            if (grade.value === 'Benign') grade.value = '3+3';
            if (expr.count >= 2) disc.checked = true;
          } else if ((!tum.value.trim() || (expr.valid && expr.total === 0)) && grade.value !== 'Benign' && !pct4.value.trim()) {
            grade.value = 'Benign';
          }
          commitInPlace();
        },
        onkeydown: onKey
      });
      tum.value = r.tumourMm;

      const pctCell = el('span', { class: 'pcalc-pct', id: `${id}-pct-${idx}`, text: '–', title: 'Percentage of this core involved by carcinoma' });

      const grade = el('select', {
        class: 'input pcalc-grade', id: `${id}-gr-${idx}`, 'aria-label': `Core ${idx + 1} Gleason grade`,
        onchange: () => commitInPlace({ immediateCache: true })
      }, ...prostateCalcMod.CORE_GRADES.map((g) => el('option', { value: g, text: g, selected: g === r.grade })));

      const pct4 = el('input', {
        class: 'input pcalc-in', type: 'text', id: `${id}-p4-${idx}`, inputmode: 'decimal',
        placeholder: '–', 'aria-label': `Core ${idx + 1} percent Gleason pattern 4`, oninput: () => commitInPlace(), onkeydown: onKey
      });
      pct4.value = r.pct4;

      const disc = el('input', {
        type: 'checkbox', class: 'pcalc-disc', id: `${id}-dc-${idx}`,
        title: 'Discontinuous tumour foci (individual foci summed, excluding intervening benign tissue)',
        'aria-label': `Core ${idx + 1} discontinuous foci summed`,
        onchange: () => commitInPlace({ immediateCache: true })
      });
      disc.checked = !!r.discontinuous;

      const hasInitPat = !!(r.gp3Mm || r.gp4Mm || r.gp5Mm);
      const gp3 = el('input', {
        class: 'input pcalc-in', type: 'text', id: `${id}-gp3-${idx}`, inputmode: 'decimal',
        placeholder: '0 or 1.5+2', 'aria-label': `Core ${idx + 1} Gleason pattern 3 length in mm`,
        oninput: () => commitInPlace(), onkeydown: onKey
      });
      gp3.value = r.gp3Mm;
      const gp4 = el('input', {
        class: 'input pcalc-in', type: 'text', id: `${id}-gp4-${idx}`, inputmode: 'decimal',
        placeholder: '0', 'aria-label': `Core ${idx + 1} Gleason pattern 4 length in mm`,
        oninput: () => commitInPlace(), onkeydown: onKey
      });
      gp4.value = r.gp4Mm;
      const gp5 = el('input', {
        class: 'input pcalc-in', type: 'text', id: `${id}-gp5-${idx}`, inputmode: 'decimal',
        placeholder: '0', 'aria-label': `Core ${idx + 1} Gleason pattern 5 length in mm`,
        oninput: () => commitInPlace(), onkeydown: onKey
      });
      gp5.value = r.gp5Mm;

      const clearPatBtn = el('button', {
        type: 'button', class: 'btn ghost small', text: 'Reset', hidden: !hasInitPat,
        title: 'Clear GP3/GP4/GP5 lengths on this core and return to direct tumour/Gleason entry',
        onclick: () => {
          gp3.value = ''; gp4.value = ''; gp5.value = '';
          tum.value = ''; grade.value = 'Benign'; pct4.value = ''; disc.checked = false;
          commitInPlace({ immediateCache: true });
        }
      });

      const patRow = el('div', { class: 'pcalc-pat-row', id: `${id}-pat-${idx}`, hidden: !hasInitPat },
        el('span', { class: 'pcalc-pat-tag', text: `Core ${idx + 1} patterns` }),
        el('label', { class: 'pcalc-pat-cell' }, el('span', { text: 'GP3 mm' }), gp3),
        el('label', { class: 'pcalc-pat-cell' }, el('span', { text: 'GP4 mm' }), gp4),
        el('label', { class: 'pcalc-pat-cell' }, el('span', { text: 'GP5 mm' }), gp5),
        clearPatBtn
      );

      const patBtn = el('button', {
        type: 'button', class: `btn ghost small pcalc-pat-btn${hasInitPat ? ' active' : ''}`,
        id: `${id}-patbtn-${idx}`, text: 'P3/4/5', 'aria-expanded': String(hasInitPat),
        title: 'Calculate this core from Gleason pattern 3 / 4 / 5 lengths (mm)',
        onclick: () => {
          const open = patRow.hidden;
          patRow.hidden = !open;
          patBtn.setAttribute('aria-expanded', String(open));
          if (open) gp3.focus();
        }
      });

      const rm = el('button', {
        type: 'button', class: 'btn ghost small pcalc-rm', text: '×', title: `Remove core ${idx + 1}`, 'aria-label': `Remove core ${idx + 1}`,
        onclick: () => {
          const cur = read();
          cur.splice(idx, 1);
          setRows(cur);
        }
      });

      rowInputs.push({ len, tum, pctCell, grade, pct4, disc, gp3, gp4, gp5, patBtn, clearPatBtn });
      focusOrder.push(len, tum, pct4, gp3, gp4, gp5);
      table.append(
        el('div', { class: 'pcalc-row' },
          el('span', { class: 'dish-n', text: String(idx + 1) }),
          len, tum, pctCell, grade, pct4,
          el('label', { class: 'pcalc-disc-wrap' }, disc),
          patBtn,
          rm
        ),
        patRow
      );
    });
    const v = paintProstateCalcSummary(summary, part.values);
    syncRowsVisuals(v);
    wrap.append(table, summary);
  }
  return wrap;
}

function paintProstateCalcSummary(node, values) {
  const v = prostateCalcMod.prostateCalcView(values);
  const stat = (label, value) => el('span', { class: 'dish-stat' }, `${label} `, el('b', { text: value || '–' }));
  const verdictNodes = [];
  if (v.state === 'empty') {
    verdictNodes.push('Enter core lengths and tumour lengths (or open P3/4/5 on any row); container fields below update automatically.');
  } else if (v.state === 'benign') {
    const cLabel = v.coresTotal === 1 ? '1 core.' : `${v.coresTotal} cores.`;
    verdictNodes.push(el('span', { class: 'dish-group', text: 'Benign' }), ` across ${cLabel}`);
  } else {
    verdictNodes.push(el('span', { class: 'dish-group', text: v.gradeText }));
    if (v.pct4Text !== '–') verdictNodes.push(` · Pattern 4: ${v.pct4Text}`);
    if (v.heteroNote) verdictNodes.push(el('div', { class: 'pcalc-hetero', text: v.heteroNote }));
  }
  node.replaceChildren(
    el('div', { class: 'dish-stats' },
      stat('Cores+', v.coresText),
      stat('Total mm', v.lengthText),
      stat('Max core', v.extentText),
      stat('% Tissue', v.pctText)),
    el('div', { class: `dish-verdict ${v.state}` }, ...verdictNodes));
  return v;
}

// ---------- Prostate individual-core carcinoma calculator (field type `prostateSingleCoreCalc`) ----------
function prostateSingleCoreCalcField(field, part) {
  const visible = isVisible(field, part.values);
  const stored = prostateCalcMod.normaliseSingleCoreCalc(part.values[field.id]);
  const id = `f-${part.label}-${field.id}`;
  const summary = el('div', { class: 'dish-summary pcalc-summary pscalc-summary', 'aria-live': 'polite' });

  const coreIn = el('input', {
    class: 'input pcalc-in', type: 'text', id: `${id}-core`, inputmode: 'decimal',
    placeholder: String(part.values.totalCoreMm || '').trim() || '14',
    title: 'Core length in mm (leaves blank to inherit Total core length; supports sums like 8 + 6)',
    'aria-label': 'Individual core length in mm'
  });
  coreIn.value = stored.coreMm;

  const gp3In = el('input', {
    class: 'input pcalc-in', type: 'text', id: `${id}-gp3`, inputmode: 'decimal',
    placeholder: '0 or 1.5+2', title: 'Gleason pattern 3 linear extent in mm (use + for discontinuous foci)',
    'aria-label': 'Gleason pattern 3 length in mm'
  });
  gp3In.value = stored.gp3Mm;

  const gp4In = el('input', {
    class: 'input pcalc-in', type: 'text', id: `${id}-gp4`, inputmode: 'decimal',
    placeholder: '0', title: 'Gleason pattern 4 linear extent in mm (use + for discontinuous foci)',
    'aria-label': 'Gleason pattern 4 length in mm'
  });
  gp4In.value = stored.gp4Mm;

  const gp5In = el('input', {
    class: 'input pcalc-in', type: 'text', id: `${id}-gp5`, inputmode: 'decimal',
    placeholder: '0', title: 'Gleason pattern 5 linear extent in mm (use + for discontinuous foci)',
    'aria-label': 'Gleason pattern 5 length in mm'
  });
  gp5In.value = stored.gp5Mm;

  const discIn = el('input', {
    type: 'checkbox', class: 'pcalc-disc', id: `${id}-disc`,
    title: 'Discontinuous tumour foci (auto-ticked when + is used)',
    'aria-label': 'Discontinuous tumour foci summed'
  });
  discIn.checked = !!stored.discontinuous;

  const focusOrder = [coreIn, gp3In, gp4In, gp5In];
  const onKey = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const at = focusOrder.indexOf(e.target) + (e.shiftKey ? -1 : 1);
    if (focusOrder[at]) { focusOrder[at].focus(); focusOrder[at].select?.(); }
  };
  for (const inp of focusOrder) inp.onkeydown = onKey;

  const read = () => ({
    coreMm: coreIn.value.trim(),
    gp3Mm: gp3In.value.trim(),
    gp4Mm: gp4In.value.trim(),
    gp5Mm: gp5In.value.trim(),
    discontinuous: discIn.checked
  });

  const hasAny = (r) => !!(r.coreMm || r.gp3Mm || r.gp4Mm || r.gp5Mm || r.discontinuous);

  const pushBtn = el('button', {
    type: 'button', class: 'btn ghost small', id: `${id}-push`, text: '+ Add to core table',
    title: 'Copy this core into the Core-by-core calculator above to combine with additional cores',
    onclick: () => {
      const curRow = prostateCalcMod.singleCoreToRow(read(), parseFloat(part.values.totalCoreMm) || null);
      const existing = Array.isArray(part.values.coreEntries) ? part.values.coreEntries.map(prostateCalcMod.normaliseCoreRow) : [];
      markDirty();
      part.values.coreEntries = [...existing, curRow];
      part.values[field.id] = {};
      applyDerived(templateOf(part).generator, part, 'coreEntries');
      render();
    }
  });

  const clearBtn = el('button', {
    type: 'button', class: 'btn ghost small danger', id: `${id}-clear`, text: 'Clear',
    title: 'Clear the individual core calculator inputs (keeps current report fields)',
    onclick: () => {
      markDirty();
      coreIn.value = ''; gp3In.value = ''; gp4In.value = ''; gp5In.value = ''; discIn.checked = false;
      part.values[field.id] = {};
      const v = paintSingleCoreCalcSummary(summary, part.values);
      pushBtn.hidden = !v.canPushRow;
      clearBtn.hidden = true;
      cacheCase(state.caseState);
    }
  });

  const commitInPlace = ({ immediateCache = false } = {}) => {
    markDirty();
    const next = read();
    part.values[field.id] = hasAny(next) ? next : {};
    const changed = applyDerived(templateOf(part).generator, part, field.id);
    if (changed.length) {
      syncControls(part, changed);
      syncVisibility(part);
    }
    const v = paintSingleCoreCalcSummary(summary, part.values);
    if (v.discontinuous && !discIn.checked) discIn.checked = true;
    pushBtn.hidden = !v.canPushRow;
    clearBtn.hidden = !hasAny(next);
    renderReport();
    if (immediateCache) cacheCase(state.caseState);
    else cacheCaseSoon(state.caseState);
  };

  coreIn.oninput = () => commitInPlace();
  gp3In.oninput = () => commitInPlace();
  gp4In.oninput = () => commitInPlace();
  gp5In.oninput = () => commitInPlace();
  discIn.onchange = () => commitInPlace({ immediateCache: true });

  const actions = el('div', { class: 'dish-actions' }, pushBtn, clearBtn);
  const grid = el('div', { class: 'pscalc-grid', role: 'group', 'aria-labelledby': `${id}-label` },
    el('label', { class: 'pscalc-cell' }, el('span', { text: 'Core mm' }), coreIn),
    el('label', { class: 'pscalc-cell' }, el('span', { text: 'GP3 mm' }), gp3In),
    el('label', { class: 'pscalc-cell' }, el('span', { text: 'GP4 mm' }), gp4In),
    el('label', { class: 'pscalc-cell' }, el('span', { text: 'GP5 mm' }), gp5In),
    el('label', { class: 'pscalc-cell pscalc-disc-cell' }, el('span', { text: 'Disc.' }), el('span', { class: 'pcalc-disc-wrap' }, discIn))
  );

  const v = paintSingleCoreCalcSummary(summary, part.values);
  pushBtn.hidden = !v.canPushRow;
  clearBtn.hidden = !hasAny(stored);

  const wrap = el('div', { class: `field dish-calc prostate-single-calc${visible ? '' : ' hidden'}`, 'data-field': field.id },
    el('div', { class: 'dish-head' }, el('div', { class: 'field-label', id: `${id}-label`, text: field.label }), actions),
    ...(field.help ? [el('div', { class: 'field-help', text: field.help })] : []),
    grid,
    summary
  );
  return wrap;
}

function paintSingleCoreCalcSummary(node, values) {
  const v = prostateCalcMod.singleCoreCalcView(values);
  const stat = (label, value) => el('span', { class: 'dish-stat' }, `${label} `, el('b', { text: value || '–' }));
  const verdictNodes = [];
  if (v.state === 'empty') {
    verdictNodes.push('Enter core length and GP3 / GP4 / GP5 lengths (e.g. 1.5 + 2 for discontinuous foci); carcinoma fields below update live.');
  } else if (v.state === 'error') {
    verdictNodes.push(el('span', { class: 'dish-recount', text: v.warningText }));
  } else {
    verdictNodes.push(el('span', { class: 'dish-group', text: v.gradeText }));
    if (v.breakdownText) verdictNodes.push(` · ${v.breakdownText}`);
    if (v.discontinuous) verdictNodes.push(' · discontinuous foci summed');
    if (v.warningText) verdictNodes.push(el('div', { class: 'pcalc-hetero', text: v.warningText }));
    if (v.containerNote) verdictNodes.push(el('div', { class: 'pscalc-note', text: v.containerNote }));
    if (v.multiPosNote) verdictNodes.push(el('div', { class: 'pcalc-hetero', text: v.multiPosNote }));
  }
  node.replaceChildren(
    el('div', { class: 'dish-stats' },
      stat('Tumour', v.tumourText),
      stat('% Core', v.pctCoreText),
      stat('Grade', v.gradeText),
      stat('% GP4', v.pct4Text)),
    el('div', { class: `dish-verdict ${v.state}` }, ...verdictNodes));
  return v;
}

function refreshProstateSingleCalc(part) {
  const fieldEl = nodes.panel.querySelector('.field[data-field="singleCoreCalc"]');
  if (!fieldEl) return;
  const coreIn = fieldEl.querySelector('input[id$="-core"]');
  if (coreIn) coreIn.placeholder = String(part.values.totalCoreMm || '').trim() || '14';
  const sum = fieldEl.querySelector('.pscalc-summary');
  if (sum) paintSingleCoreCalcSummary(sum, part.values);
}

/** A field's node in the form: the histology column, or the macroscopy column of a three-column layout. */
const fieldNode = (fid) => nodes.panel.querySelector(`.field[data-field="${CSS.escape(fid)}"]`) || nodes.macroPanel.querySelector(`.field[data-field="${CSS.escape(fid)}"]`);

/** True when a `showIf` rule, or a member of its `all` / `any`, reads field `fid`. */
const ruleReads = (rule, fid) => !!rule && (rule.field === fid || [...(rule.all || []), ...(rule.any || [])].some((r) => ruleReads(r, fid)));

/** Fields shown or hidden in place after a derive hook, or a typed box, changed the values their `showIf` reads. */
function syncVisibility(part) {
  const s = schemaOf(part);
  const modalFields = nodes.dlgPathway?.open ? [...nodes.dlgPathway.querySelectorAll('.field[data-field]')] : [];
  for (const node of [...nodes.panel.querySelectorAll('.field[data-field]'), ...nodes.macroPanel.querySelectorAll('.field[data-field]'), ...modalFields]) {
    const f = s.fields.find((x) => x.id === node.dataset.field);
    if (f) node.classList.toggle('hidden', !isVisible(f, part.values));
  }
}

/** Controls whose values a derive hook rewrote, updated in place (a full redraw would take focus from the grid). */
function syncControls(part, ids) {
  const roots = [nodes.panel, nodes.macroPanel, ...(nodes.dlgPathway?.open ? [nodes.dlgPathway] : [])];
  for (const fid of ids) {
    const value = part.values[fid];
    const sel = `.field[data-field="${CSS.escape(fid)}"]`;
    for (const root of roots) {
      for (const node of root.querySelectorAll(sel)) {
        const control = node.querySelector('input.input, textarea.input, select.input');
        if (control) {
          if (control !== document.activeElement) {
            control.value = value ?? '';
            if (control.tagName === 'SELECT') syncSelectTitle(control);
          }
          continue;
        }
        const box = node.querySelector('input[type="checkbox"]');
        if (box) { box.checked = !!value; continue; }
        node.querySelectorAll('.chips .chip').forEach((chip) => {
          chip.setAttribute('aria-pressed', String(chip.lastChild?.textContent === labelFor(schemaOf(part).fields.find((f) => f.id === fid) || {}, value)));
        });
      }
    }
  }
}

function focusField(fieldId) {
  requestAnimationFrame(() => {
    const g = (nodes.dlgPathway?.open && nodes.dlgPathway.querySelector(`.chips[data-field="${fieldId}"]`))
      || nodes.panel.querySelector(`.chips[data-field="${fieldId}"]`);
    if (g) g.focus();
  });
}

// ---------- guided intake (src/cnswizard.js) ----------
//
// An option beside the form, never instead of it. The card asks one question at a time in the order
// the diagnostic funnel runs, renders the ordinary field for that step, and explains why the step is
// there. Closing it leaves every answer on the form. Open state and skipped steps are per part and
// per session only - nothing about the wizard is saved with the case or printed.

const wizard = { open: {}, skipped: {} };

function wizardOpen(i) { return !!wizard.open[i]; }
function toggleWizard(i) { wizard.open[i] = !wizard.open[i]; if (!wizard.open[i]) wizard.skipped[i] = []; }

function wizardCard(s, part, i) {
  if (!wizardOpen(i)) return null;
  const steps = wizardSteps(s);
  const skipped = wizard.skipped[i] || (wizard.skipped[i] = []);
  const { answered, total, step } = wizardProgress(steps, part.values, skipped);
  const bar = el('div', { class: 'wiz-bar' }, el('div', { class: 'wiz-bar-fill', style: `width:${total ? Math.round((answered / total) * 100) : 0}%` }));
  const headRow = el('div', { class: 'wiz-head' },
    el('strong', { text: 'Guided intake' }),
    el('span', { class: 'wiz-count', text: `${answered} of ${total} answered` }));

  if (!step) {
    const remaining = visibleSteps(steps, part.values).filter((x) => !stepAnswered(x, part.values));
    return el('section', { class: 'wiz', 'aria-label': 'Guided intake' }, headRow, bar,
      el('p', { class: 'wiz-done', text: remaining.length
        ? `The funnel is walked as far as it goes; ${remaining.length} step${remaining.length === 1 ? ' was' : 's were'} skipped. Check the panel beside the report for anything the recorded findings raise.`
        : 'The funnel is walked. Check the panel beside the report for anything the recorded findings raise, then read the report through before signing out.' }),
      skipped.length ? el('button', { type: 'button', class: 'btn ghost small', text: 'Go back over the skipped steps', onclick: () => { wizard.skipped[i] = []; render(); } }) : null);
  }

  const field = (s.fields || []).find((f) => f.id === step.field);
  const body = field ? renderField(field, part, i) : el('p', { class: 'wiz-why', text: 'This step has no field on the current template.' });
  body.classList.add('wiz-field');
  const notes = cautions(step, part.values);
  const done = visibleSteps(steps, part.values).filter((x) => stepAnswered(x, part.values));

  return el('section', { class: 'wiz', 'aria-label': 'Guided intake' }, headRow, bar,
    el('h4', { class: 'wiz-q', text: step.question }),
    el('p', { class: 'wiz-why', text: step.why }),
    ...notes.map((n) => el('p', { class: 'wiz-caution', text: n })),
    body,
    el('div', { class: 'wiz-foot' },
      // A field sitting on the value the schema gave it is asked rather than assumed: the wizard
      // exists so that each step is looked at. Confirming the default clears the step without
      // touching the value.
      atDefault(step, part.values) ? el('button', {
        type: 'button', class: 'btn small', text: 'That is right - continue',
        title: 'Keep the value already in the field and move to the next question.',
        onclick: () => { skipped.push(step.id); render(); }
      }) : el('button', {
        type: 'button', class: 'btn ghost small', text: step.optional ? 'Not done - move on' : 'Skip this step',
        title: 'Leave the field as it stands and move to the next question. The form keeps the field either way.',
        onclick: () => { skipped.push(step.id); render(); }
      }),
      done.length ? el('button', {
        type: 'button', class: 'btn ghost small', text: 'Back',
        title: `Reopen ${done[done.length - 1].question}`,
        onclick: () => {
          const last = done[done.length - 1];
          const node = nodes.panel.querySelector(`.field[data-field="${CSS.escape(last.field)}"]:not(.wiz-field)`);
          focusFieldNode(node);
        }
      }) : null,
      el('span', { class: 'wiz-hint', text: 'The form below is live throughout; answer here or there.' })));
}

// ---------- CNS pathway drawer & unified interactive algorithm (src/cnspathway.js, src/cnsplates.js) ----------
//
// Criterion text, teaching copy and source links here are panel text, exempt from the printed
// report register in the way reference-gallery criteria are. The modal opens read-only (opening
// and closing without changing a control sets nothing and leaves the report untouched), and every
// live control inside the docked inspector writes directly to the active part's ordinary form fields.

const pathways = { open: {}, sel: {} };
const algo = { partIndex: 0, tab: 'flowchart', selKey: null, plateSelKey: null, rendering: false };

function pathwayOpen(i) { return !!pathways.open[i]; }
function togglePathway(i) { pathways.open[i] = !pathways.open[i]; }

const PW_STATE = {
  satisfied: { icon: '\u25cf', label: 'satisfied' },
  outstanding: { icon: '\u25cb', label: 'outstanding' },
  na: { icon: '\u2014', label: 'not applicable' },
};

/** Compact inline Algorithm status strip shown at the top of CNS part panels. */
function cnsAlgoStrip(s, part, i) {
  if (!pathwaySupported(s)) return null;
  const p = pathway(part.values);
  const allNodes = p.stages.flatMap((st) => st.nodes);
  const sat = allNodes.filter((n) => n.state === 'satisfied').length;
  const out = allNodes.filter((n) => n.state === 'outstanding').length;
  const total = sat + out;
  const hasPlate = plateSupported(part.values);
  const plate = hasPlate ? plateFor(part.values.dxFamily) : null;
  const branchText = p.branch === 'none' && plate ? plate.title : p.title;
  const progressText = total ? `${sat}/${total} recorded${out ? ` \u00b7 ${out} open` : ''}` : 'Ready';
  const nextText = p.nextTest
    ? `Next: ${p.nextTest}`
    : (p.branch === 'none' && plate ? 'WHO family diagnostic plate available' : 'Pathway criteria complete');

  return el('section', {
    class: `cns-algo-strip${out ? ' has-outstanding' : ''}`,
    'aria-label': 'CNS algorithmic diagnosis summary',
  },
    el('div', { class: 'cns-algo-meta' },
      el('span', { class: 'cns-algo-branch', text: branchText }),
      el('span', { class: 'cns-algo-progress', text: progressText }),
      el('span', { class: 'cns-algo-next', text: nextText })),
    el('div', { class: 'cns-algo-btns' },
      el('button', {
        type: 'button', class: 'btn small primary', text: 'Open algorithm',
        title: 'Open the interactive CNS diagnostic algorithm (Alt+A)',
        onclick: () => openPathwayChart(i),
      }),
      hasPlate ? el('button', {
        type: 'button', class: 'btn ghost small', text: 'Family plate',
        title: 'Open the interactive WHO family plate for this CNS tumour family',
        onclick: () => openPathwayChart(i, { tab: 'plate' }),
      }) : null,
      wizardSupported(s) ? el('button', {
        type: 'button', class: `btn small${wizardOpen(i) ? '' : ' ghost'}`,
        text: wizardOpen(i) ? 'Close guided intake' : 'Guided intake',
        title: wizardOpen(i)
          ? 'Close the guided intake. Everything it recorded stays on the form.'
          : 'Walk the diagnostic funnel one question at a time inside the form column.',
        onclick: () => { toggleWizard(i); render(); },
      }) : null,
      el('button', {
        type: 'button', class: `btn small${pathwayOpen(i) ? '' : ' ghost'}`,
        text: pathwayOpen(i) ? 'Close pathway' : 'Pathway',
        title: pathwayOpen(i)
          ? 'Close the inline pathway list drawer.'
          : 'Show the criteria as an inline read-only list above the form.',
        onclick: () => { togglePathway(i); render(); },
      })));
}

function pathwayNode(n) {
  const mark = PW_STATE[n.state] || PW_STATE.na;
  return el('li', { class: `pw-node is-${n.state}` },
    el('span', { class: 'pw-dot', 'aria-hidden': 'true', text: mark.icon }),
    el('div', { class: 'pw-node-body' },
      el('div', { class: 'pw-node-head' },
        el('strong', { text: n.label }),
        el('span', { class: 'pw-state', text: mark.label })),
      el('p', { class: 'pw-detail', text: n.detail }),
      n.note ? el('p', { class: 'pw-note', text: n.note }) : null,
      n.state === 'outstanding' && n.test ? el('p', { class: 'pw-test', text: `Next: ${n.test}` }) : null,
      n.source ? el('a', { class: 'pw-src', href: n.source.url, target: '_blank', rel: 'noopener', text: n.source.label }) : null));
}

function pathwayCard(part, i) {
  if (!pathwayOpen(i)) return null;
  const p = pathway(part.values);
  return el('aside', { class: 'pw', 'aria-label': 'CNS pathway' },
    el('div', { class: 'pw-head' },
      el('div', {},
        el('strong', { text: p.title }),
        el('p', { class: 'pw-lede', text: p.lede })),
      el('div', { class: 'pw-headbtns' },
        el('button', { type: 'button', class: 'btn ghost small', text: 'Map', title: 'Open the interactive pathway flowchart', onclick: () => openPathwayChart(i) }),
        el('button', { type: 'button', class: 'btn ghost small', text: 'Close', onclick: () => { togglePathway(i); render(); } }))),
    p.nextTest
      ? el('p', { class: 'pw-next', text: `Next test: ${p.nextTest}` })
      : el('p', { class: 'pw-next is-clear', text: 'Nothing outstanding on the pathway.' }),
    ...p.stages.map((st) => el('section', { class: 'pw-stage' },
      el('h4', { class: 'pw-stage-h', text: st.label }),
      el('ul', { class: 'pw-nodes' }, ...st.nodes.map(pathwayNode)))),
    el('p', { class: 'pw-foot', text: 'Read-only list. Open Map / Algorithm to edit directly on the chart. Nothing here is printed.' }));
}

// ---------- Unified interactive split-pane CNS Algorithm modal (#dlg-pathway) ----------

const PWC_LEGEND = [
  ['satisfied', 'recorded'],
  ['outstanding', 'still outstanding'],
  ['na', 'does not apply here'],
];

function pwcBox(cls, geom, ...children) {
  return el('div', {
    class: cls,
    style: `left:${geom.x}px;top:${geom.y}px;width:${geom.w}px;height:${geom.h}px`,
  }, ...children);
}

function pwcLinks(chart) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'pwc-links');
  svg.style.color = 'var(--color-border-strong)';
  svg.setAttribute('viewBox', `0 0 ${chart.width} ${chart.height}`);
  svg.setAttribute('width', chart.width);
  svg.setAttribute('height', chart.height);
  svg.setAttribute('aria-hidden', 'true');
  svg.insertAdjacentHTML('afterbegin', '<defs><marker id="pwc-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M2 2L8 5L2 8z" fill="currentColor"/></marker></defs>');
  for (const link of chart.links) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('class', `pwc-link is-${link.kind}`);
    path.setAttribute('d', link.points.map(([x, y], k) => `${k ? 'L' : 'M'}${x} ${y}`).join(' '));
    if (link.kind === 'flow') path.setAttribute('marker-end', 'url(#pwc-arrow)');
    svg.append(path);
  }
  return svg;
}

function algoNodeBadge(n, isDef, isNext) {
  if (isDef && n.state === 'satisfied') return { cls: 'is-default', text: 'Confirm default' };
  if (n.state === 'satisfied') return { cls: 'is-satisfied', text: 'Recorded' };
  if (isNext && n.state === 'outstanding') return { cls: 'is-outstanding', text: 'Next' };
  if (n.state === 'outstanding') return { cls: 'is-outstanding', text: 'Open' };
  return { cls: 'is-na', text: 'N/A' };
}

function pwcNodeButton(cls, entry, opts) {
  const { selectedKey, nextKey, isDef, onpick, onstep } = opts;
  const n = entry.node;
  const mark = PW_STATE[n.state] || PW_STATE.na;
  const isNext = !!nextKey && entry.key === nextKey && n.state === 'outstanding';
  const stateCls = `${cls} is-${n.state}${isNext ? ' is-next' : ''}${isDef && n.state === 'satisfied' ? ' is-default' : ''}`;
  return pwcBox(stateCls, entry,
    el('button', {
      type: 'button', class: 'pwc-hit', 'data-key': entry.key,
      'aria-pressed': String(selectedKey === entry.key),
      title: `${entry.step}. ${n.label} (${isDef && n.state === 'satisfied' ? 'schema default — confirm' : mark.label})`,
      onclick: () => onpick(entry),
      onkeydown: (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); onstep(entry, 1); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); onstep(entry, -1); }
      },
    },
      el('span', { class: 'pwc-step', text: String(entry.step) }),
      el('span', { class: 'pwc-dot', 'aria-hidden': 'true', text: mark.icon }),
      el('span', { class: 'pwc-label', text: n.label })));
}

function clearGliomaDefaultsNow(part, i) {
  const s = schemaOf(part);
  const { patch, cleared } = clearUntouchedGliomaDefaults(part.values, defaultValues(s, i), touchedSetFor(part));
  if (!cleared.length) return;
  markDirty();
  Object.assign(part.values, patch);
  normalisePart(s, part);
  render();
  toast(`Cleared ${cleared.length} untouched glioma default${cleared.length === 1 ? '' : 's'}`);
}

function applyPlateEntityPatch(part, i, patch) {
  const s = schemaOf(part);
  const beforeFamily = part.values.dxFamily;
  markDirty();
  for (const [k, v] of Object.entries(patch)) {
    const prev = part.values[k];
    markFieldTouched(part, k);
    part.values[k] = v;
    applyLinkedDefaults(s, part, k, prev);
  }
  if (patch.dxFamily && !isAdultGliomaFamily(patch.dxFamily) && (!beforeFamily || isAdultGliomaFamily(beforeFamily))) {
    const { patch: clearPatch } = clearUntouchedGliomaDefaults(part.values, defaultValues(s, i), touchedSetFor(part));
    Object.assign(part.values, clearPatch);
  }
  for (const k of Object.keys(patch)) applyDerived(templateOf(part).generator, part, k);
  normalisePart(s, part);
  render();
  const picked = Object.entries(patch).find(([k]) => k !== 'dxFamily')?.[1] || patch.dxFamily || '';
  if (picked) toast(`Selected ${picked}`);
}

function algoFlowchartCanvas(chart, part, s, defaults, touched, entries, nextEntry) {
  const onpick = (entry) => {
    algo.selKey = entry.key;
    pathways.sel.key = entry.key;
    renderAlgoModal();
  };
  const onstep = (entry, dir) => {
    const idx = entries.findIndex((e) => e.key === entry.key);
    const target = entries[(idx + dir + entries.length) % entries.length];
    if (!target) return;
    algo.selKey = target.key;
    pathways.sel.key = target.key;
    renderAlgoModal();
    requestAnimationFrame(() => nodes.dlgPathway.querySelector(`.pwc-hit[data-key="${CSS.escape(target.key)}"]`)?.focus());
  };
  const nodeOpts = (entry) => ({
    selectedKey: algo.selKey,
    nextKey: nextEntry ? nextEntry.key : null,
    isDef: isDefaultOnlyNode(entry.key, part.values, defaults, touched, s),
    onpick,
    onstep,
  });

  const stage = chart.funnel;
  return el('div', { class: 'pwc-wrap' },
    el('p', { class: 'pwc-lede', text: 'Click any box on the flowchart to inspect its criterion and answer directly in the panel on the right. Dashed boxes hold untouched schema defaults.' }),
    el('div', { class: 'pwc-scroll' },
      el('div', { class: 'pwc', style: `width:${chart.width}px;height:${chart.height}px` },
        pwcLinks(chart),
        stage ? el('span', { class: 'pwc-rail-label', style: `left:28px;top:${Math.max(0, stage.nodes[0].y - 26)}px`, text: stage.label }) : null,
        ...(stage ? stage.nodes.map((e) => pwcNodeButton('pwc-node', e, nodeOpts(e))) : []),
        chart.stub ? pwcBox('pwc-stub', chart.stub, el('span', { class: 'pwc-label', text: chart.stub.label })) : null,
        chart.fork ? pwcBox(`pwc-fork is-${chart.fork.state}`, chart.fork,
          el('span', { class: 'pwc-diamond', 'aria-hidden': 'true', text: '\u25c6' }),
          el('span', { class: 'pwc-label', text: chart.fork.label })) : null,
        ...chart.stages.flatMap((st) => [
          pwcBox(`pwc-stage is-${st.state}`, st,
            el('div', { class: 'pwc-shead' },
              el('span', { class: 'pwc-stitle', text: st.label }),
              st.anyOf ? el('span', { class: 'pwc-any', text: 'any one' }) : null)),
          ...st.nodes.map((e) => pwcNodeButton('pwc-srow', e, nodeOpts(e))),
        ]))),
    el('div', { class: 'pwc-legend' },
      ...PWC_LEGEND.map(([st, label]) => el('span', { class: `pwc-key is-${st}` },
        el('span', { class: 'pwc-dot', 'aria-hidden': 'true', text: PW_STATE[st].icon }),
        el('span', { text: label }))),
      el('span', { class: 'pwc-key' }, el('span', { text: 'dashed border = untouched default or branch not taken' }))),
    el('p', { class: 'pw-foot', text: 'Criterion text and caveats stay in this workspace and are never printed in the report.' }));
}

function algoFlowchartInspector(selected, entries, nextEntry, part, i, s, defaults, touched) {
  if (!selected) {
    return el('div', { class: 'pwc-panel is-empty', 'aria-live': 'polite' },
      el('p', { text: 'Click any box on the flowchart to inspect and answer its fields.' }));
  }
  const n = selected.node;
  const isDef = isDefaultOnlyNode(selected.key, part.values, defaults, touched, s);
  const isNext = !!nextEntry && selected.key === nextEntry.key;
  const badge = algoNodeBadge(n, isDef, isNext);
  const allNodeFields = nodeFields(selected.key, part.values, s);
  const visibleNodeFields = allNodeFields.filter((f) => isVisible(f, part.values));

  const steps = wizardSupported(s) ? wizardSteps(s) : [];
  const matchingSteps = steps.filter((st) => allNodeFields.some((f) => f.id === st.field));
  const primaryStep = matchingSteps[0] || null;
  const caveatTexts = [];
  for (const st of matchingSteps) {
    for (const c of cautions(st, part.values)) {
      const txt = typeof c === 'string' ? c : (c?.text || c?.message || '');
      if (txt && !caveatTexts.includes(txt)) caveatTexts.push(txt);
    }
  }

  // If a molecular node's own fields are gated behind `molStatus !== 'Reported'`, offer `molStatus`
  // inline so the pathologist can unlock the molecular fields right from the inspector.
  let molGateField = null;
  if (!visibleNodeFields.length && allNodeFields.length && part.values.molStatus !== 'Reported') {
    const mf = (s.fields || []).find((f) => f.id === 'molStatus');
    if (mf && isVisible(mf, part.values)) molGateField = mf;
  }

  const upstreamEntries = upstreamKeys(selected.key)
    .map((k) => entries.find((e) => e.key === k))
    .filter(Boolean);

  const idx = entries.findIndex((e) => e.key === selected.key);
  const prevEntry = idx > 0 ? entries[idx - 1] : null;
  const afterNext = nextOutstanding(entries, selected.key);
  const forwardEntry = afterNext || (idx >= 0 && idx < entries.length - 1 ? entries[idx + 1] : null);

  const jumpTo = (target) => {
    if (!target) return;
    algo.selKey = target.key;
    pathways.sel.key = target.key;
    renderAlgoModal();
  };

  const panel = el('div', {
    class: `pwc-panel is-${n.state}${isDef && n.state === 'satisfied' ? ' is-default' : ''}`,
    'data-node-key': selected.key,
    'aria-live': 'polite',
  },
    el('div', { class: 'pwc-phead' },
      el('span', { class: 'pwc-step', text: `Step ${selected.step}/${entries.length}` }),
      el('strong', { text: primaryStep ? primaryStep.question : n.label }),
      el('span', { class: `pwc-badge ${badge.cls}`, text: badge.text })),
    el('p', { class: 'pw-detail', text: n.detail }),
    n.note ? el('p', { class: 'pw-note', text: n.note }) : null,
    primaryStep?.why && primaryStep.why !== n.detail ? el('p', { class: 'pw-note', text: primaryStep.why }) : null,
    ...caveatTexts.map((txt) => el('p', { class: 'cns-insp-caution', text: txt })),
    isDef && n.state === 'satisfied' ? el('div', { class: 'cns-insp-caution' },
      el('span', { text: 'Pre-filled from schema defaults — not yet confirmed for this case. ' }),
      el('button', {
        type: 'button', class: 'btn small', text: 'Confirm default',
        onclick: () => {
          for (const f of allNodeFields) markFieldTouched(part, f.id);
          renderAlgoModal();
          toast('Confirmed schema default');
        },
      })) : null);

  if (visibleNodeFields.length) {
    for (const f of visibleNodeFields) panel.append(renderField(f, part, i, 'algo'));
  } else if (molGateField) {
    panel.append(
      el('p', { class: 'pw-note', text: 'These molecular fields open once molecular studies are set to Reported.' }),
      renderField(molGateField, part, i, 'algo'));
  } else {
    panel.append(el('p', { class: 'pw-note', text: 'Derived from upstream findings on this template rather than a separate input.' }));
    if (upstreamEntries.length) {
      panel.append(el('div', { class: 'cns-gate-jumps' },
        ...upstreamEntries.map((u) => el('button', {
          type: 'button', class: 'btn ghost small', text: `\u2190 ${u.step}. ${u.node.label}`,
          onclick: () => jumpTo(u),
        }))));
    }
  }

  if (n.state === 'outstanding' && n.test) {
    panel.append(el('p', { class: 'pw-test', text: `Next test: ${n.test}` }));
  }

  panel.append(el('div', { class: 'cns-insp-nav' },
    el('div', { class: 'cns-algo-btns', style: 'margin-left:0' },
      el('button', {
        type: 'button', class: 'btn ghost small', text: '\u2190 Prev', disabled: !prevEntry,
        onclick: () => jumpTo(prevEntry),
      }),
      forwardEntry ? el('button', {
        type: 'button', class: `btn small${afterNext ? ' primary' : ' ghost'}`,
        text: afterNext ? 'Next outstanding \u2192' : 'Next \u2192',
        onclick: () => jumpTo(forwardEntry),
      }) : el('span', { class: 'pwc-badge is-satisfied', text: 'All complete' })),
    n.source ? el('a', { class: 'pw-src', href: n.source.url, target: '_blank', rel: 'noopener', text: n.source.label }) : null));

  return panel;
}

function plateEntityMark(entry, chosen) {
  return !!chosen && entry.node.label === chosen;
}

function algoPlateCanvas(plate, chart, entries, chosen, discStates) {
  const onpick = (entry) => {
    algo.plateSelKey = entry.key;
    renderAlgoModal();
  };
  const onstep = (entry, dir) => {
    const idx = entries.findIndex((e) => e.key === entry.key);
    const target = entries[(idx + dir + entries.length) % entries.length];
    if (!target) return;
    algo.plateSelKey = target.key;
    renderAlgoModal();
    requestAnimationFrame(() => nodes.dlgPathway.querySelector(`.pwc-hit[data-key="${CSS.escape(target.key)}"]`)?.focus());
  };
  const hit = (cls, entry, extra) => pwcBox(`${cls}${plateEntityMark(entry, chosen) ? ' is-here' : ''}`, entry,
    el('button', {
      type: 'button', class: 'pwc-hit', 'data-key': entry.key,
      'aria-pressed': String(algo.plateSelKey === entry.key),
      onclick: () => onpick(entry),
      onkeydown: (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); onstep(entry, 1); }
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); onstep(entry, -1); }
      },
    },
      el('span', { class: 'plc-label', text: entry.node.label }),
      extra ? extra(entry.node) : null));

  return el('div', { class: 'pwc-wrap' },
    el('p', { class: 'pwc-lede', text: plate.lede }),
    el('div', { class: 'pwc-scroll' },
      el('div', { class: 'pwc plc', style: `width:${chart.width}px;height:${chart.height}px` },
        pwcLinks(chart),
        el('span', { class: 'pwc-rail-label', style: `left:28px;top:${Math.max(0, chart.gate.nodes[0].y - 26)}px`, text: chart.gate.label }),
        ...chart.gate.nodes.map((e) => hit('plc-gate', e, null)),
        el('div', {
          class: 'plc-fork',
          style: `left:${chart.fork.x}px;top:${chart.fork.y}px;width:${chart.fork.w}px;height:${chart.fork.h}px`,
        },
          el('span', { class: 'pwc-diamond', 'aria-hidden': 'true', text: '\u25c6' }),
          el('span', { class: 'pwc-label', text: chart.fork.label })),
        ...chart.rails.flatMap((r) => [
          el('div', { class: 'plc-rail', style: `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px` },
            el('div', { class: 'plc-rhead' },
              el('span', { class: 'plc-rtitle', text: r.label }),
              r.note ? el('span', { class: 'plc-rnote', text: r.note }) : null)),
          ...r.nodes.map((e) => hit('plc-entity', e, (n) => el('span', {},
            el('span', { class: 'plc-key', text: n.key_line }),
            el('span', { class: 'plc-grade', text: n.grade })))),
        ]))),
    el('div', { class: 'plc-disc' },
      el('h4', { text: 'What decides it' }),
      el('dl', {}, ...discStates.flatMap((d) => [
        el('dt', { class: d.state === 'recorded' ? 'is-recorded' : '' },
          document.createTextNode(d.label),
          d.state === 'recorded' && d.value ? el('span', { class: 'plc-disc-val', text: d.value }) : null),
        el('dd', { text: d.why }),
      ]))),
    el('div', { class: 'plc-figs' },
      el('h4', { text: 'The published figures' }),
      el('p', { class: 'plc-fignote', text: 'Drawn here from WHO CNS5 criteria so it stays in step with the form. These links open the publisher figures.' }),
      el('ul', {}, ...plate.figures.map((f) => el('li', {},
        el('a', { href: f.url, target: '_blank', rel: 'noopener', text: f.label }),
        el('span', { class: 'plc-cite', text: f.cite }))))),
    el('p', { class: 'pw-foot' },
      el('span', { text: 'Criteria and links are panel-only and never print in the report. Sources: ' }),
      ...plate.sources.flatMap((src, k) => [
        k ? el('span', { text: ' \u00b7 ' }) : null,
        el('a', { class: 'pw-src', href: src.url, target: '_blank', rel: 'noopener', text: src.label }),
      ])));
}

function algoPlateInspector(plate, selected, entries, chosen, part, i, s) {
  if (!selected) {
    return el('div', { class: 'pwc-panel is-empty', 'aria-live': 'polite' },
      el('p', { text: 'Click any gate or entity box on the plate to inspect criteria and record values.' }));
  }
  const n = selected.node;
  const here = !!chosen && n.label === chosen;
  const applyPatch = plateApplyEntity(plate, n.label, s);
  const allFields = plateEntityFields(plate, n.label, s);
  const visibleFields = allFields.filter((f) => isVisible(f, part.values));
  let molGateField = null;
  if (allFields.length > visibleFields.length && part.values.molStatus !== 'Reported') {
    const mf = (s.fields || []).find((f) => f.id === 'molStatus');
    if (mf && isVisible(mf, part.values) && !visibleFields.includes(mf)) molGateField = mf;
  }

  const idx = entries.findIndex((e) => e.key === selected.key);
  const prevEntry = idx > 0 ? entries[idx - 1] : null;
  const nextEntry = idx >= 0 && idx < entries.length - 1 ? entries[idx + 1] : null;

  const panel = el('div', {
    class: `pwc-panel${here ? ' is-here' : ''}`,
    'data-node-key': selected.key,
    'aria-live': 'polite',
  },
    el('div', { class: 'pwc-phead' },
      el('strong', { text: n.label }),
      n.grade ? el('span', { class: 'plc-pgrade', text: n.grade }) : null,
      here ? el('span', { class: 'plc-phere', text: 'selected on the form' }) : null),
    el('p', { class: 'pw-detail', text: n.detail }),
    n.note ? el('p', { class: 'pw-note', text: n.note }) : null,
    applyPatch && !here ? el('div', { class: 'cns-gate-jumps' },
      el('button', {
        type: 'button', class: 'btn small primary', text: 'Select this entity on form',
        onclick: () => applyPlateEntityPatch(part, i, applyPatch),
      })) : null);

  for (const f of visibleFields) panel.append(renderField(f, part, i, 'algo'));
  if (molGateField) {
    panel.append(
      el('p', { class: 'pw-note', text: 'Set molecular studies to Reported to open the molecular discriminator fields for this entity.' }),
      renderField(molGateField, part, i, 'algo'));
  }

  panel.append(el('div', { class: 'cns-insp-nav' },
    el('div', { class: 'cns-algo-btns', style: 'margin-left:0' },
      el('button', {
        type: 'button', class: 'btn ghost small', text: '\u2190 Prev', disabled: !prevEntry,
        onclick: () => { algo.plateSelKey = prevEntry.key; renderAlgoModal(); },
      }),
      el('button', {
        type: 'button', class: 'btn ghost small', text: 'Next \u2192', disabled: !nextEntry,
        onclick: () => { algo.plateSelKey = nextEntry.key; renderAlgoModal(); },
      })),
    n.source ? el('a', { class: 'pw-src', href: n.source.url, target: '_blank', rel: 'noopener', text: n.source.label }) : null));

  return panel;
}

function cnsAlgoFooter(part, s, p, entries, plate, untouchedCount) {
  const v = part.values;
  const layers = cns.layers;
  const checks = [];
  if (layers) {
    try {
      const ent = layers.entity(v);
      const warn = (m, field) => checks.push({ level: 'warn', message: m, field });
      const at = (level, message, field) => checks.push({ level, message, field });
      layers.pathwayChecks(v, warn, at, ent);
      if (ent === 'Meningioma' || /^Meningioma/.test(v.finding || '')) {
        layers.meningiomaChecks(v, warn, (m, field) => at('info', m, field));
      }
    } catch { /* biopsy template uses finding rather than dxFamily */ }
  }

  const rawDx = layers
    ? (s.id === 'cns_tumour'
      ? layers.integratedDiagnosis(v)
      : (/^Meningioma/.test(v.finding || '') ? layers.meningiomaName(v) : (v.finding || '')))
    : '';
  const allUntouched = touchedSetFor(part).size === 0 && untouchedCount > 0;
  const dxText = rawDx ? (allUntouched ? `${rawDx} (schema defaults — confirm)` : rawDx) : '\u2014';
  const grade = layers ? layers.proposedGrade(v) : null;
  const gradeText = grade ? `CNS WHO grade ${grade}` : '\u2014';
  const nextText = p.nextTest || (plate && p.branch === 'none' ? 'Check WHO family discriminators' : 'Nothing outstanding');

  const checkNode = (c) => {
    const owner = c.field ? entries.find((e) => nodeFields(e.key, v, s).some((f) => f.id === c.field)) : null;
    if (!owner) return el('span', { class: `cns-foot-check is-${c.level}`, text: c.message });
    return el('button', {
      type: 'button',
      class: `cns-foot-check is-${c.level}`,
      title: `Jump to ${owner.step}. ${owner.node.label}`,
      text: c.message,
      onclick: () => {
        algo.tab = 'flowchart';
        algo.selKey = owner.key;
        pathways.sel.key = owner.key;
        renderAlgoModal();
      },
    });
  };

  return el('div', { class: 'cns-algo-foot' },
    el('div', { class: 'cns-foot-cell' },
      el('span', { class: 'cns-foot-k', text: 'Integrated diagnosis' }),
      el('span', { class: 'cns-foot-v', text: dxText })),
    el('div', { class: 'cns-foot-cell' },
      el('span', { class: 'cns-foot-k', text: 'Grade from findings' }),
      el('span', { class: 'cns-foot-v', text: gradeText })),
    el('div', { class: 'cns-foot-cell' },
      el('span', { class: 'cns-foot-k', text: 'Next test' }),
      el('span', { class: 'cns-foot-v', text: nextText })),
    el('div', { class: 'cns-foot-cell' },
      el('span', { class: 'cns-foot-k', text: checks.length > 1 ? `Checks \u00b7 ${checks.length}` : 'Checks' }),
      checks.length
        ? el('div', { class: 'cns-foot-checks' }, ...checks.map(checkNode))
        : el('span', { class: 'cns-foot-v', text: 'None raised' })));
}

function renderAlgoModal({ keepInspector = false } = {}) {
  if (algo.rendering || !cns || !state.caseState?.parts?.[algo.partIndex]) return;
  algo.rendering = true;
  try {
    const i = algo.partIndex;
    const part = state.caseState.parts[i];
    const s = schemaOf(part);
    const defaults = defaultValues(s, i);
    const touched = touchedSetFor(part);
    const p = pathway(part.values);
    const chart = pathwayChart(p, part.values);
    const entries = [...(chart.funnel ? chart.funnel.nodes : []), ...chart.stages.flatMap((st) => st.nodes)];
    const hasPlate = plateSupported(part.values);
    const plate = hasPlate ? plateFor(part.values.dxFamily) : null;
    if (algo.tab === 'plate' && !plate) algo.tab = 'flowchart';

    if (!entries.some((e) => e.key === algo.selKey)) {
      const firstOut = nextOutstanding(entries, null) || entries[0];
      algo.selKey = firstOut ? firstOut.key : null;
    }
    pathways.sel.key = algo.selKey;
    const selected = entries.find((e) => e.key === algo.selKey) || null;
    const nextEntry = nextOutstanding(entries, null);

    let pChart = null;
    let pEntries = [];
    let pSelected = null;
    let chosen = null;
    let discStates = [];
    if (plate) {
      pChart = plateChart(plate);
      pEntries = plateEntries(pChart);
      chosen = plateSelection(part.values);
      discStates = plateDiscriminatorStates(plate, part.values);
      if (!pEntries.some((e) => e.key === algo.plateSelKey)) {
        const here = pEntries.find((e) => plateEntityMark(e, chosen));
        algo.plateSelKey = here ? here.key : (pEntries[0]?.key || null);
      }
      pSelected = pEntries.find((e) => e.key === algo.plateSelKey) || null;
    }

    const { cleared: untouchedGlioma } = clearUntouchedGliomaDefaults(part.values, defaults, touched);
    const done = entries.filter((e) => e.node.state === 'satisfied').length;
    const out = entries.filter((e) => e.node.state === 'outstanding').length;

    const titleEl = nodes.dlgPathway.querySelector('#pathway-title');
    if (titleEl) titleEl.textContent = algo.tab === 'plate' && plate ? plate.title : p.title;
    const progEl = nodes.dlgPathway.querySelector('#pathway-progress');
    if (progEl) {
      progEl.hidden = false;
      if (algo.tab === 'plate' && plate) {
        const rec = discStates.filter((d) => d.state === 'recorded').length;
        progEl.textContent = `${rec}/${discStates.length} discriminators recorded`;
      } else {
        progEl.textContent = `${done}/${done + out} recorded${out ? ` \u00b7 ${out} open` : ''}`;
      }
    }

    const headTools = nodes.dlgPathway.querySelector('#pathway-head-tools');
    if (headTools) {
      headTools.replaceChildren(...[
        hasPlate ? el('div', { class: 'cns-algo-tabs', role: 'tablist', 'aria-label': 'CNS algorithm view' },
          el('button', {
            type: 'button', role: 'tab', class: 'cns-algo-tab',
            'aria-selected': String(algo.tab === 'flowchart'), text: 'Algorithm flowchart',
            onclick: () => { algo.tab = 'flowchart'; renderAlgoModal(); },
          }),
          el('button', {
            type: 'button', role: 'tab', class: 'cns-algo-tab',
            'aria-selected': String(algo.tab === 'plate'), text: 'WHO family plate',
            onclick: () => { algo.tab = 'plate'; renderAlgoModal(); },
          })) : null,
        untouchedGlioma.length ? el('button', {
          type: 'button', class: 'btn ghost small', text: 'Clear glioma defaults',
          title: 'Clear untouched glioblastoma schema defaults for a blank walkthrough',
          onclick: () => clearGliomaDefaultsNow(part, i),
        }) : null,
      ].filter(Boolean));
    }

    const host = nodes.dlgPathway.querySelector('.pwc-body');
    const prevCanvas = host.querySelector('.cns-algo-canvas');
    const prevInspector = host.querySelector('.cns-algo-inspector');
    const prevCanvasScroll = prevCanvas ? { left: prevCanvas.scrollLeft, top: prevCanvas.scrollTop } : null;
    const prevInspScroll = prevInspector ? prevInspector.scrollTop : 0;

    const canvasContent = algo.tab === 'plate' && plate
      ? algoPlateCanvas(plate, pChart, pEntries, chosen, discStates)
      : algoFlowchartCanvas(chart, part, s, defaults, touched, entries, nextEntry);
    const footEl = cnsAlgoFooter(part, s, p, entries, plate, untouchedGlioma.length);

    if (keepInspector && prevCanvas && prevInspector) {
      prevCanvas.replaceChildren(canvasContent);
      fitAlgoChart(prevCanvas);
      if (prevCanvasScroll) { prevCanvas.scrollLeft = prevCanvasScroll.left; prevCanvas.scrollTop = prevCanvasScroll.top; }
      // Update inspector header badge & criterion text in place so the active input never loses focus.
      const panelEl = prevInspector.querySelector('.pwc-panel');
      if (panelEl && algo.tab === 'flowchart' && selected) {
        const isDef = isDefaultOnlyNode(selected.key, part.values, defaults, touched, s);
        const badge = algoNodeBadge(selected.node, isDef, !!nextEntry && selected.key === nextEntry.key);
        panelEl.className = `pwc-panel is-${selected.node.state}${isDef && selected.node.state === 'satisfied' ? ' is-default' : ''}`;
        const badgeEl = panelEl.querySelector('.pwc-phead .pwc-badge');
        if (badgeEl) { badgeEl.className = `pwc-badge ${badge.cls}`; badgeEl.textContent = badge.text; }
        const detEl = panelEl.querySelector(':scope > .pw-detail');
        if (detEl) detEl.textContent = selected.node.detail;
      }
      const oldFoot = host.querySelector('.cns-algo-foot');
      if (oldFoot) oldFoot.replaceWith(footEl); else host.append(footEl);
    } else {
      const inspectorContent = algo.tab === 'plate' && plate
        ? algoPlateInspector(plate, pSelected, pEntries, chosen, part, i, s)
        : algoFlowchartInspector(selected, entries, nextEntry, part, i, s, defaults, touched);
      const canvasEl = el('div', { class: 'cns-algo-canvas' }, canvasContent);
      const inspectorEl = el('div', { class: 'cns-algo-inspector' }, inspectorContent);
      host.replaceChildren(el('div', { class: 'cns-algo-split' }, canvasEl, inspectorEl), footEl);
      requestAnimationFrame(() => {
        fitAlgoChart(canvasEl);
        if (prevCanvasScroll) { canvasEl.scrollLeft = prevCanvasScroll.left; canvasEl.scrollTop = prevCanvasScroll.top; }
        inspectorEl.scrollTop = prevInspScroll;
      });
    }
  } finally {
    algo.rendering = false;
  }
}

/** Scale the 1200px flowchart / plate smoothly to fit desktop split-pane width without clipping; keep 1:1 pan on phones. */
function fitAlgoChart(canvasEl) {
  if (!canvasEl) return;
  const scroll = canvasEl.querySelector('.pwc-scroll');
  const pwc = scroll?.querySelector('.pwc');
  if (!scroll || !pwc) return;
  const natW = Number(pwc.dataset.natW || parseFloat(pwc.style.width) || 1200);
  const natH = Number(pwc.dataset.natH || parseFloat(pwc.style.height) || 400);
  pwc.dataset.natW = String(natW);
  pwc.dataset.natH = String(natH);
  let fit = scroll.querySelector('.pwc-fit');
  if (!fit) {
    fit = el('div', { class: 'pwc-fit' });
    pwc.replaceWith(fit);
    fit.append(pwc);
  }
  const desktop = window.innerWidth > 700;
  const avail = Math.max(0, scroll.clientWidth - 4);
  const scale = desktop && avail > 0 && avail < natW ? Math.max(0.68, Math.min(1, avail / natW)) : 1;
  fit.style.width = `${Math.round(natW * scale)}px`;
  fit.style.height = `${Math.round(natH * scale)}px`;
  pwc.style.transformOrigin = 'top left';
  pwc.style.transform = scale < 1 ? `scale(${scale})` : '';
  pwc.style.margin = '0';
}

function openPathwayChart(i, opts = {}) {
  const part = state.caseState.parts[i];
  if (!part || !cns) return;
  const p = pathway(part.values);
  algo.partIndex = i;
  algo.selKey = null;
  algo.plateSelKey = null;
  if (opts.tab === 'plate' || opts.tab === 'flowchart') algo.tab = opts.tab;
  else algo.tab = p.branch === 'none' && plateSupported(part.values) ? 'plate' : 'flowchart';
  renderAlgoModal();
  if (!nodes.dlgPathway.open) nodes.dlgPathway.showModal();
  requestAnimationFrame(() => fitAlgoChart(nodes.dlgPathway.querySelector('.cns-algo-canvas')));
}

// ---------- Live AI preferences & PHI-free telemetry helpers (src/aifeedback.js) ----------
function activeCaseRuleTexts() {
  const scs = state.caseState ? schemasInUse() : [];
  const templateIds = [...new Set(scs.map((s) => s?.id).filter(Boolean))];
  const systems = [...new Set(scs.map((s) => s?.system).filter(Boolean))];
  return filterRulesForCase(loadScopedAiRules(), { templateIds, systems }).map((r) => r.text);
}
const withAiRules = (system) => appendRulesToSystem(system, activeCaseRuleTexts());
const withProofRules = (prompt) => {
  const rules = activeCaseRuleTexts();
  return rules.length ? `${prompt}\n\n[CONSULTANT PERSONAL PREFERENCES]\n${rules.map((r) => `- ${r}`).join('\n')}` : prompt;
};
const activeTemplateId = () => (state.caseState?.parts?.[state.activePart] ? templateIdOf(state.caseState, activePart()) : '');
const aiFlag = { key: '' };
const aiRulesSync = { status: '', synced: false, busy: false };

function setAiRulesStatus(msg) {
  aiRulesSync.status = msg;
  if ($('#cfg-aiRulesStatus')) $('#cfg-aiRulesStatus').textContent = msg;
}

async function syncAiRulesFromDrive() {
  if (!isSignedIn() || !state.config?.clientId || aiRulesSync.busy) {
    if (!isSignedIn()) setAiRulesStatus('Saved locally on this browser (sign in to Google Drive to sync across computers).');
    return;
  }
  aiRulesSync.busy = true;
  setAiRulesStatus('Syncing personal AI rules with Google Drive…');
  try {
    const remote = await loadDriveAiRules(state.config, gfetchQuiet);
    const local = loadScopedAiRules();
    const merged = mergeScopedAiRules(local, remote.rules);
    const sameList = (a, b) => a.length === b.length && a.every((r, i) => r.id === b[i]?.id && r.text === b[i]?.text && r.scope === b[i]?.scope && r.enabled === b[i]?.enabled);
    const remoteNorm = mergeScopedAiRules([], remote.rules);
    const localChanged = !sameList(merged, local);
    const remoteChanged = !remote.found || !sameList(merged, remoteNorm);
    if (localChanged) {
      saveScopedAiRules(merged);
      if ($('#cfg-aiRules') && nodes.dlgSettings?.open) $('#cfg-aiRules').value = formatAiRules(merged);
      if (state.caseState) renderReport();
    }
    if (remoteChanged && merged.length) {
      await saveDriveAiRules(state.config, merged, gfetchQuiet);
    }
    aiRulesSync.synced = true;
    setAiRulesStatus(merged.length ? `Synced with Google Drive (${merged.length} rule${merged.length === 1 ? '' : 's'})` : 'Connected to Google Drive (no personal rules yet)');
  } catch (err) {
    if (err?.status === 401) renderAccount();
    setAiRulesStatus('Saved locally (Google Drive sync unavailable right now).');
  } finally {
    aiRulesSync.busy = false;
  }
}

async function pushAiRulesToDrive(rules = loadScopedAiRules()) {
  if (!isSignedIn() || !state.config?.clientId) {
    setAiRulesStatus('Saved locally on this browser (sign in to Google Drive to sync across computers).');
    return;
  }
  setAiRulesStatus('Saving personal AI rules to Google Drive…');
  try {
    const payload = Array.isArray(rules) && rules.every((r) => typeof r === 'string') ? loadScopedAiRules() : rules;
    await saveDriveAiRules(state.config, payload, gfetchQuiet);
    aiRulesSync.synced = true;
    setAiRulesStatus(`Synced with Google Drive (${payload.length} rule${payload.length === 1 ? '' : 's'})`);
  } catch (err) {
    if (err?.status === 401) renderAccount();
    setAiRulesStatus('Saved locally (Google Drive sync failed; will retry on next save).');
  }
}

// ---------- PathExam Reference Bridge & Clinical Observatory ----------

function setPathExamStatus(msg) {
  state.pathexam.syncStatus = msg;
  if ($('#cfg-pathexamStatus')) $('#cfg-pathexamStatus').textContent = msg;
}

function hydrateWishlistFromPathExam(catalog) {
  if (!catalog?.wishlist) return;
  const wl = normaliseWishlist(catalog.wishlist);
  if (wl.entities.length > 0) {
    state.wishlist.data = wl;
    state.wishlist.loaded = true;
  }
}

// Hydrate Wish-List Radar immediately if a PathExam catalog is already cached locally.
if (state.pathexam.state?.catalog?.wishlist) {
  hydrateWishlistFromPathExam(state.pathexam.state.catalog);
}

async function persistPathExamState(nextState, { pushDrive = true } = {}) {
  const clean = saveLocalPathExamState(nextState);
  state.pathexam.state = clean;
  state.pathexam.index = clean.catalog ? indexPathExamCatalog(clean.catalog) : null;
  hydrateWishlistFromPathExam(clean.catalog);
  if (state.caseState) render();
  if (pushDrive && isSignedIn() && state.config?.clientId) {
    try {
      await saveDrivePathExamState(state.config, clean, gfetchQuiet);
      state.pathexam.driveSynced = true;
      setPathExamStatus(clean.catalog
        ? `Synced with Google Drive (${clean.catalog.totalSlides} slides · ${clean.catalog.totalEntities} entities)`
        : 'Saved to Google Drive');
    } catch (err) {
      if (err?.status === 401) renderAccount();
      setPathExamStatus('Saved locally on this browser (Google Drive sync unavailable right now).');
    }
  }
}

async function syncPathExamFromDrive() {
  if (!isSignedIn() || !state.config?.clientId || state.pathexam.driveBusy) return;
  state.pathexam.driveBusy = true;
  try {
    const remote = await loadDrivePathExamState(state.config, gfetchQuiet);
    const local = state.pathexam.state;
    if (remote.found && remote.state) {
      const rem = normalisePathExamState(remote.state);
      const useRemoteCat = rem.catalog && (!local.catalog || String(rem.catalog.generatedAt || '') >= String(local.catalog.generatedAt || ''));
      const mergedOverrides = { ...rem.overrides, ...local.overrides };
      const flagMap = new Map();
      for (const f of [...rem.pendingScanFlags, ...local.pendingScanFlags]) {
        const k = `${f.system}|${f.entity}`.toLowerCase();
        if (!flagMap.has(k)) flagMap.set(k, f);
      }
      const merged = {
        version: 1,
        updatedAt: new Date().toISOString(),
        catalog: useRemoteCat ? rem.catalog : local.catalog,
        overrides: mergedOverrides,
        pendingScanFlags: [...flagMap.values()]
      };
      state.pathexam.state = saveLocalPathExamState(merged);
      state.pathexam.index = state.pathexam.state.catalog ? indexPathExamCatalog(state.pathexam.state.catalog) : null;
      hydrateWishlistFromPathExam(state.pathexam.state.catalog);
      state.pathexam.driveSynced = true;
      if (state.pathexam.state.catalog) {
        setPathExamStatus(`Loaded from Google Drive (${state.pathexam.state.catalog.totalSlides} slides · ${state.pathexam.state.catalog.totalEntities} entities)`);
      }
      if (state.caseState) render();
      obsController?.render();
    } else if (local.catalog || Object.keys(local.overrides).length || local.pendingScanFlags.length) {
      await saveDrivePathExamState(state.config, local, gfetchQuiet);
      state.pathexam.driveSynced = true;
    }
  } catch (err) {
    if (err?.status === 401) renderAccount();
  } finally { state.pathexam.driveBusy = false; }
}

function updateRefAtlasStatusUi() {
  const elStatus = $('#cfg-refAtlasStatus');
  if (!elStatus) return;
  if (refAtlasMod) {
    elStatus.textContent = refAtlasMod.formatRefAtlasStatus({
      atlas: state.refAtlas.atlas,
      scopeDenied: state.refAtlas.scopeDenied,
      signedIn: isSignedIn(),
      scopeMode: state.config?.scopeMode || 'file',
      busy: state.refAtlas.busy
    });
  } else {
    elStatus.textContent = isSignedIn()
      ? 'Checking Google Drive for private Reference Atlas…'
      : 'Sign in with Google to load your private Reference Atlas (open-licence fallback active).';
  }
}

async function syncRefAtlasFromDrive({ force = false, silent = true } = {}) {
  if (!isSignedIn() || !state.config?.clientId || state.refAtlas.busy) {
    updateRefAtlasStatusUi();
    return false;
  }
  const acct = canonicalEmail(currentUser()) || '';
  state.refAtlas.busy = true;
  updateRefAtlasStatusUi();
  try {
    const mod = await loadRefAtlas();
    // Hydrate instantly from account-scoped localStorage before contacting Drive.
    if (!state.refAtlas.atlas && acct) {
      const cached = mod.loadCachedRefAtlas(acct);
      if (cached?.atlas) {
        state.refAtlas.atlas = cached.atlas;
        state.refAtlas.account = acct;
        state.refAtlas.fileId = cached.fileId;
        state.refAtlas.modifiedTime = cached.modifiedTime;
        state.refAtlas.scopeDenied = false;
        updateRefAtlasStatusUi();
        if (state.caseState) render();
      }
    }
    const remote = await loadDriveReferenceAtlas(
      state.config,
      { cachedModifiedTime: force ? '' : state.refAtlas.modifiedTime },
      gfetchQuiet
    );
    state.refAtlas.synced = true;
    if (remote.found && remote.unchanged) {
      state.refAtlas.scopeDenied = false;
      updateRefAtlasStatusUi();
      return true;
    }
    if (remote.found && remote.atlas) {
      const clean = mod.normaliseRefAtlas(remote.atlas);
      if (clean) {
        state.refAtlas.atlas = clean;
        state.refAtlas.account = acct || state.config?.account || '';
        state.refAtlas.fileId = remote.fileId || '';
        state.refAtlas.modifiedTime = remote.modifiedTime || '';
        state.refAtlas.scopeDenied = false;
        if (state.refAtlas.account) {
          mod.saveCachedRefAtlas(state.refAtlas.account, {
            fileId: state.refAtlas.fileId,
            modifiedTime: state.refAtlas.modifiedTime,
            atlas: clean
          });
        }
        updateRefAtlasStatusUi();
        if (state.caseState) render();
        if (!silent) toast(`Reference Atlas updated (${clean.stats.plateCount} private plates)`);
        return true;
      }
    }
    state.refAtlas.scopeDenied = Boolean(remote.scopeDenied);
    if (!remote.found && !remote.scopeDenied) {
      state.refAtlas.atlas = null;
      state.refAtlas.fileId = '';
      state.refAtlas.modifiedTime = '';
      mod.clearCachedRefAtlas();
      if (state.caseState) render();
    }
    updateRefAtlasStatusUi();
    if (!silent) {
      toast(remote.scopeDenied
        ? 'Switch Drive scope to "drive" in Settings and sign in again to load your private Reference Atlas'
        : 'No reference-atlas.v1.json found in Pathology reports');
    }
    return false;
  } catch (err) {
    if (err?.status === 401) renderAccount();
    if (!silent) toast(`Reference Atlas refresh failed: ${err.message}`);
    updateRefAtlasStatusUi();
    return false;
  } finally {
    state.refAtlas.busy = false;
    updateRefAtlasStatusUi();
  }
}

function resetRefAtlasSession() {
  state.refAtlas = { atlas: null, account: '', fileId: '', modifiedTime: '', scopeDenied: false, busy: false, synced: false };
  refDrawerState.open = false;
  refDrawerState.comparePlates = [];
  refDrawerState.activeGroupIdx = 'all';
  hideRefDrawerDom();
  if (refAtlasMod) {
    refAtlasMod.clearCachedRefAtlas();
    refAtlasMod.clearPrivatePlateCache().catch(() => {});
  } else {
    try { localStorage.removeItem('signout.refatlas.v1'); } catch { /* ignore */ }
    try { globalThis.caches?.delete?.('signout-ref-atlas-v1').catch?.(() => {}); } catch { /* ignore */ }
  }
}

async function syncPathExamLive() {
  const settings = loadPathExamSettings();
  if (!settings.baseUrl) {
    toast('Enter your private PathExam URL in Settings first.');
    openSettings();
    return false;
  }
  setPathExamStatus('Syncing zero-PHI catalog from PathExam…');
  try {
    // Flush any queued scan-gap flags first if we have a scoped token
    let remainingFlags = [...(state.pathexam.state.pendingScanFlags || [])];
    if (settings.token && remainingFlags.length > 0) {
      const stillQueued = [];
      for (const fl of remainingFlags) {
        const res = await pushScanFlag({ baseUrl: settings.baseUrl, token: settings.token, flag: fl });
        if (!res.sent) stillQueued.push(fl);
      }
      remainingFlags = stillQueued;
    }
    const catalog = await fetchLiveCatalog({ baseUrl: settings.baseUrl, token: settings.token });
    await persistPathExamState({
      ...state.pathexam.state,
      updatedAt: new Date().toISOString(),
      catalog,
      pendingScanFlags: remainingFlags
    });
    const msg = `Synced PathExam: ${catalog.totalSlides} slides (${catalog.totalEntities} entities)`;
    setPathExamStatus(msg);
    toast(msg);
    return true;
  } catch (err) {
    const msg = err?.message || 'Could not reach PathExam.';
    setPathExamStatus(msg);
    toast(msg);
    return false;
  }
}

async function importPathExamCatalogFile(file, onDone = null) {
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const catalog = normalisePathExamCatalog(parsed);
    if (!catalog) {
      toast('Invalid file: expected pathexam-catalog/v1 JSON downloaded from PathExam.');
      return;
    }
    await persistPathExamState({
      ...state.pathexam.state,
      updatedAt: new Date().toISOString(),
      catalog
    });
    const msg = `Imported PathExam catalog: ${catalog.totalSlides} slides (${catalog.totalEntities} entities)`;
    setPathExamStatus(msg);
    toast(msg);
    if (onDone) onDone();
  } catch (err) {
    toast(`Could not read catalog JSON: ${err?.message || 'invalid JSON'}`);
  }
}

function exportPendingScanFlags() {
  const flags = state.pathexam.state?.pendingScanFlags || [];
  if (flags.length === 0) {
    toast('No queued scan-gap flags to export.');
    return;
  }
  const blob = new Blob([JSON.stringify({ schema: 'signout-scan-flags/v1', exportedAt: new Date().toISOString(), flags }, null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: 'signout-scan-flags.json' });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast(`Exported ${flags.length} scan-gap flag${flags.length === 1 ? '' : 's'} — import on PathExam Dashboard.`);
}

async function flagEntityToScan(flag) {
  const settings = loadPathExamSettings();
  try {
    const res = await pushScanFlag({ baseUrl: settings.baseUrl, token: settings.token, flag });
    const nextFlags = [...(state.pathexam.state.pendingScanFlags || [])];
    const nextCatalog = state.pathexam.state.catalog ? { ...state.pathexam.state.catalog } : null;
    if (res.sent) {
      if (nextCatalog) {
        nextCatalog.signoutFlags = [...(nextCatalog.signoutFlags || []), res.flag];
      }
      await persistPathExamState({ ...state.pathexam.state, catalog: nextCatalog, updatedAt: new Date().toISOString() });
      toast(`Flagged "${flag.entity}" in PathExam scan wish list.`);
    } else {
      const k = `${flag.system || ''}|${flag.entity}`.toLowerCase();
      if (!nextFlags.some((f) => `${f.system || ''}|${f.entity}`.toLowerCase() === k)) {
        nextFlags.push(res.flag);
      }
      await persistPathExamState({ ...state.pathexam.state, pendingScanFlags: nextFlags, updatedAt: new Date().toISOString() });
      toast(`Queued "${flag.entity}" to scan (saved to Drive — syncs on Mac or export JSON).`);
    }
  } catch (err) {
    toast(err?.message || 'Could not flag entity.');
  }
}

async function openPathExamPinModal(pinArgs) {
  const ui = await loadObservatoryUi();
  ui.openPinModal({
    ...pinArgs,
    catalog: state.pathexam.state.catalog,
    onSave: async (overrideObj) => {
      const key = overrideKeyFor(pinArgs.templateId, pinArgs.option);
      const nextOverrides = { ...(state.pathexam.state.overrides || {}) };
      if (!overrideObj) delete nextOverrides[key];
      else nextOverrides[key] = overrideObj;
      await persistPathExamState({ ...state.pathexam.state, overrides: nextOverrides, updatedAt: new Date().toISOString() });
      toast(overrideObj ? `Pinned PathExam mapping for "${pinArgs.option}"` : `Reset automatic mapping for "${pinArgs.option}"`);
      obsController?.render();
    }
  });
}

async function ensureEntityCatalogLoaded() {
  if (state.pathexam.entityCatalog) return state.pathexam.entityCatalog;
  state.pathexam.entityCatalog = await loadEntityCatalog();
  return state.pathexam.entityCatalog;
}

async function openObservatory(initialTab = 'coverage') {
  const [ui] = await Promise.all([
    loadObservatoryUi(),
    ensureEntityCatalogLoaded().catch(() => null)
  ]);
  if (!obsController) {
    obsController = ui.createObservatoryController({
      getEntityCatalog: () => state.pathexam.entityCatalog,
      getPathExamState: () => state.pathexam.state,
      getPathExamSettings: () => loadPathExamSettings(),
      getAiLog: () => loadAiLog(),
      isSignedIn: () => isSignedIn(),
      toast: (msg) => toast(msg),
      openSettings: () => openSettings(),
      syncPathExamLive: () => syncPathExamLive(),
      exportPendingFlags: () => exportPendingScanFlags(),
      promptImportCatalog: (onDone) => {
        const inp = $('#inp-pathexam-import');
        if (!inp) return;
        inp.onchange = async () => {
          const f = inp.files?.[0];
          inp.value = '';
          if (f) await importPathExamCatalogFile(f, onDone);
        };
        inp.click();
      },
      flagEntityToScan: (flag) => flagEntityToScan(flag),
      saveOverride: async (templateId, option, ov) => {
        const key = overrideKeyFor(templateId, option);
        const nextOverrides = { ...(state.pathexam.state.overrides || {}) };
        if (!ov) delete nextOverrides[key];
        else nextOverrides[key] = ov;
        await persistPathExamState({ ...state.pathexam.state, overrides: nextOverrides, updatedAt: new Date().toISOString() });
        toast(ov ? `Pinned mapping for "${option}"` : `Reset mapping for "${option}"`);
      },
      saveOverridesBatch: async (patch) => {
        const nextOverrides = { ...(state.pathexam.state.overrides || {}), ...patch };
        await persistPathExamState({ ...state.pathexam.state, overrides: nextOverrides, updatedAt: new Date().toISOString() });
        toast(`Saved ${Object.keys(patch).length} AI-suggested mapping${Object.keys(patch).length === 1 ? '' : 's'}.`);
      },
      loadCohort: async ({ force = false } = {}) => {
        const eng = await loadObservatoryEngine();
        if (!force) {
          const cached = eng.loadCohortCache();
          if (cached && Array.isArray(cached.rows) && cached.rows.length > 0) return cached;
        }
        const rows = await fetchCohortRows(state.config);
        return eng.saveCohortCache(rows);
      },
      signInAndRefresh: async () => {
        await ensureSignedIn(true, 'signin');
        renderAccount();
        syncAiRulesFromDrive();
        syncPathExamFromDrive();
        syncRefAtlasFromDrive();
      },
      openCaseByAccession: async (accession) => {
        try {
          const cs = await driveOpen(state.config, accession);
          await ensureTemplates(templatesInUse(cs));
          markAllPopulatedTouched(cs);
          setCase(cs, 0);
          toast(`Opened ${accession}`);
        } catch (err) {
          toast(err?.message || `Could not open ${accession}`);
        }
      },
      callAiRaw: async (promptText) => {
        const vertex = loadVertexSettings();
        const token = isSignedIn() ? await getToken(state.config, { interactive: false }).catch(() => '') : '';
        const res = await vertexDraft({
          proxyUrl: vertex.proxyUrl,
          token,
          system: 'Return strict JSON only. Never invent keys outside the provided catalog.',
          prompt: promptText,
          maxOutputTokens: 2048,
          thinkingLevel: 'LOW'
        });
        return res.text;
      }
    });
  }
  obsController.open(initialTab);
}

const LIVING_GUIDELINE_SET = new Set(['endometrial_carcinoma', 'lung_carcinoma', 'cervical_carcinoma']);

/** Checks-only live edition comparison card for Endometrial (FIGO 2009/2023), Lung (AJCC 8/9), Cervix (FIGO 2018/AJCC 9). */
function renderLivingGuidelineBox() {
  const parts = state.caseState?.parts || [];
  const eligible = parts.filter((p) => LIVING_GUIDELINE_SET.has(templateIdOf(state.caseState, p)));
  if (eligible.length === 0) return null;
  if (!obsEngineMod) {
    loadObservatoryEngine().then(() => { if (state.caseState) renderReport(); }).catch(() => {});
    return null;
  }
  const diffs = eligible
    .map((p) => ({ part: p, diff: obsEngineMod.compareStageEditionsForPart(templateIdOf(state.caseState, p), p.values || {}) }))
    .filter((x) => x.diff.supported);
  if (diffs.length === 0) return null;

  const focusB = state.pathexam.guidelineFocus !== 'A';
  const wrap = el('div', { class: 'checks-guideline-card', role: 'region', 'aria-label': 'Living guidelines staging comparison' });
  for (const { part, diff } of diffs) {
    const prefix = parts.length > 1 ? `(${part.label}) ` : '';
    wrap.append(
      el('div', { class: 'checks-guideline-head' },
        el('span', { class: 'checks-guideline-title', text: `${prefix}${diff.title} (Checks reference only)` }),
        el('div', { class: 'pathexam-strip-actions' },
          el('button', {
            type: 'button',
            class: 'btn ghost small',
            text: focusB ? `Show ${diff.editionA} detail` : `Show ${diff.editionB} detail`,
            onclick: () => { state.pathexam.guidelineFocus = focusB ? 'A' : 'B'; renderReport(); }
          }),
          el('button', {
            type: 'button',
            class: 'btn ghost small',
            text: 'Cohort migration\u2026',
            onclick: () => openObservatory('guidelines')
          })
        )
      ),
      el('div', { class: 'checks-guideline-stages' },
        el('span', { class: 'obs-pill-muted mono', text: `${diff.editionA}: ${diff.stageA || 'unassigned'}` }),
        document.createTextNode('\u2192'),
        el('span', {
          class: `pathexam-badge ${diff.changed ? (diff.direction === 'up' ? 'pathexam-badge-gap' : 'pathexam-badge-covered') : 'pathexam-badge-muted'} mono`,
          text: `${diff.editionB}: ${diff.stageB || 'unassigned'}`
        }),
        diff.changed ? el('span', { class: 'pathexam-chip', text: diff.direction === 'up' ? 'Upstaged' : 'Downstaged' }) : null
      ),
      el('p', {
        class: 'checks-guideline-note',
        text: focusB ? diff.explanation : `${diff.editionA} basis: ${diff.detailA || diff.stageA || 'unassigned'}. ${diff.explanation}`
      })
    );
  }
  return wrap;
}

function promptAddAiRule(suggested = '') {
  const raw = window.prompt('Add a personal AI preference rule (applied to all AI workflows immediately):', suggested);
  if (raw === null) return;
  const { rules, added } = addAiRule(raw);
  if (added) {
    if (state.caseState) renderReport();
    pushAiRulesToDrive(rules);
  }
  toast(added ? `Saved AI rule (${rules.length} active)` : 'Rule already saved or blank');
}

function flagPickerRow({ workflow, key, model = '', tag = '', suggestedRule = '' }) {
  if (aiFlag.key !== key) return null;
  return el('div', { class: 'lis-row ai-flag-row' },
    el('span', { class: 'muted', text: 'Flag reason:' }),
    ...FLAG_REASONS.map((r) => el('button', {
      type: 'button', class: 'btn ghost small', text: r.label,
      onclick: () => {
        recordAiEvent({ workflow, action: 'flagged', templateId: activeTemplateId(), model, reason: r.id, tag });
        aiFlag.key = '';
        renderReport();
        toast(`Flagged (${r.label}) — use + Rule to prevent this next time`);
      }
    })),
    el('button', {
      type: 'button', class: 'btn ghost small', text: '+ Rule',
      title: 'Save a permanent personal AI rule',
      onclick: () => { aiFlag.key = ''; renderReport(); promptAddAiRule(suggestedRule); }
    }),
    el('button', { type: 'button', class: 'btn ghost small', text: 'Cancel', onclick: () => { aiFlag.key = ''; renderReport(); } }));
}

function exportAiLog() {
  const payload = exportAiLogPayload(loadAiLog(), loadAiRules());
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `signout-ai-log-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Exported ${payload.summary.total} AI log event${payload.summary.total === 1 ? '' : 's'}`);
}

// ---------- Master AI toggle & auto-proofread-on-Ready preference ----------
const AI_AUTO_READY_KEY = 'signout.ai.autoReady';
const aiEnabled = () => loadProofSettings().on;
const autoProofreadOn = () => {
  try { return localStorage.getItem(AI_AUTO_READY_KEY) !== 'false'; } catch { return true; }
};
const saveAutoProofread = (v) => {
  try { localStorage.setItem(AI_AUTO_READY_KEY, v ? 'true' : 'false'); } catch { /* preview iframe */ }
};

// ---------- Shorthand-to-report & Shorthand-to-form AI autofill (src/aidraft.js) ----------
const aiDraft = { text: {}, busy: false, note: '', undo: null };

function shorthandCard(s, part, i) {
  if (!aiEnabled()) return null;
  const isGeneric = s.id === GENERIC_ID;
  const key = `${part.label}:${i}`;
  const ta = el('textarea', {
    class: 'input',
    rows: '2',
    placeholder: isGeneric
      ? 'Jot shorthand findings (e.g. "ulcerated mod diff SCC, 18 mm, DOI 6 mm, PNI+, LVI-, deep margin 4 mm")'
      : 'Dictate or jot shorthand findings to autofill form fields (e.g. "mod diff adeno, pT3, LVI+, PNI-, 2/18 nodes+, CRM 4 mm, MMR intact")',
    oninput: (e) => { aiDraft.text[key] = e.target.value; }
  });
  ta.value = aiDraft.text[key] || '';
  const canUndo = aiDraft.undo?.caseState === state.caseState && aiDraft.undo?.partIndex === i;
  const row = el('div', { class: 'lis-row ai-row' },
    el('button', {
      type: 'button',
      class: 'btn small ai-btn',
      text: aiDraft.busy ? (isGeneric ? 'Drafting\u2026' : 'Filling\u2026') : (isGeneric ? 'Draft with AI' : 'Fill form with AI'),
      disabled: aiDraft.busy,
      title: isGeneric
        ? 'Expand shorthand notes into British-English, LIS-ready Microscopy and Diagnosis fields'
        : 'Map shorthand findings straight into this template\u2019s structured fields (schema-vetted, with Undo)',
      onclick: () => (isGeneric ? runGenericDraft(part, i, key) : runFormFill(s, part, i, key))
    }),
    canUndo ? el('button', {
      type: 'button',
      class: 'btn ghost small',
      text: isGeneric ? 'Undo AI draft' : 'Undo AI fill',
      onclick: () => undoAiDraft(i)
    }) : null,
    el('button', {
      type: 'button', class: 'btn ghost small', text: '+ Rule',
      title: 'Add a personal AI preference rule applied to all AI workflows',
      onclick: () => promptAddAiRule()
    }),
    aiDraft.note ? el('span', { class: 'muted lis-status', text: aiDraft.note }) : null);

  if (isGeneric) {
    return el('div', { class: 'field ai-shorthand-card' },
      el('label', { text: 'Draft from shorthand' }),
      ta,
      row);
  }
  const box = el('details', { class: 'field-group ai-shorthand' },
    el('summary', { text: 'Fill form from shorthand' }),
    el('div', { class: 'field ai-field' }, ta, row));
  box.open = localStorage.getItem('signout.shorthand') === 'open' || aiDraft.busy || canUndo || !!(aiDraft.text[key] || '').trim();
  box.addEventListener('toggle', () => localStorage.setItem('signout.shorthand', box.open ? 'open' : 'closed'));
  return box;
}

async function runGenericDraft(part, i, key) {
  const { DRAFT_RESPONSE_SCHEMA, buildDraftPrompt, parseDraftReply, vetDraftReply, applyDraftToPart } = await loadAiDraft();
  const cs = state.caseState;
  const req = buildDraftPrompt({
    shorthand: aiDraft.text[key] || '',
    part,
    specimen: cs.meta?.specimen || '',
    clinical: cs.meta?.clinical || '',
    macro: cs.meta?.macro || ''
  });
  if (req.error) { aiDraft.note = req.error; renderPanel(); return toast(req.error); }
  const token = await getToken(state.config, { interactive: false }).catch(() => '');
  if (!token) {
    aiDraft.note = 'Sign in to Google first to draft with AI.';
    renderPanel();
    return toast(aiDraft.note);
  }
  aiDraft.busy = true;
  aiDraft.note = 'Drafting Microscopy and Diagnosis with Gemini\u2026';
  renderPanel();
  try {
    const ans = await vertexDraft({
      system: withAiRules(req.system),
      prompt: req.prompt,
      responseSchema: DRAFT_RESPONSE_SCHEMA,
      proxyUrl: loadVertexSettings().proxyUrl,
      token
    });
    if (state.caseState !== cs || state.caseState.parts[i] !== part) return;
    const parsed = parseDraftReply(ans.text);
    if (!parsed.readable) throw new Error('Gemini returned an unreadable draft; try again.');
    const vetted = vetDraftReply(parsed, part);
    recordAiEvent({ workflow: 'draft', action: 'run', templateId: GENERIC_ID, model: ans.model || 'gemini-3.8-flash', seconds: ans.seconds || 0, count: Object.keys(vetted.patch).length });
    if (!Object.keys(vetted.patch).length) {
      aiDraft.note = `Gemini (${ans.seconds || 0}s) returned no draft text.`;
      return toast(aiDraft.note);
    }
    const prevComment = cs.comment || '';
    const snap = applyDraftToPart(part, vetted);
    if (vetted.comment && !prevComment.trim()) cs.comment = vetted.comment;
    aiDraft.undo = { caseState: cs, partIndex: i, workflow: 'draft', prevComment, ...snap };
    aiDraft.note = `Drafted Part ${part.label} (${ans.model || 'gemini-3.8-flash'}, ${ans.seconds || 0}s) — edit freely below.`;
    markDirty();
    render();
    toast(`Drafted Part ${part.label} from shorthand`);
  } catch (err) {
    aiDraft.note = err.message || 'AI drafting failed.';
    toast(aiDraft.note);
  } finally {
    aiDraft.busy = false;
    if (state.caseState === cs) renderPanel();
  }
}

async function runFormFill(s, part, i, key) {
  const { FORM_FILL_RESPONSE_SCHEMA, buildFormFillPrompt, parseFormFillReply, vetFormFillReply, applyFormFillToPart } = await loadAiDraft();
  const cs = state.caseState;
  const req = buildFormFillPrompt({
    shorthand: aiDraft.text[key] || '',
    schema: s,
    part,
    specimen: cs.meta?.specimen || '',
    clinical: cs.meta?.clinical || '',
    macro: cs.meta?.macro || ''
  });
  if (req.error) { aiDraft.note = req.error; renderPanel(); return toast(req.error); }
  const token = await getToken(state.config, { interactive: false }).catch(() => '');
  if (!token) {
    aiDraft.note = 'Sign in to Google first to autofill with AI.';
    renderPanel();
    return toast(aiDraft.note);
  }
  aiDraft.busy = true;
  aiDraft.note = `Mapping shorthand into ${s.shortName || s.name} fields with Gemini\u2026`;
  renderPanel();
  try {
    const ans = await vertexDraft({
      system: withAiRules(req.system),
      prompt: req.prompt,
      responseSchema: FORM_FILL_RESPONSE_SCHEMA,
      maxOutputTokens: 4096,
      proxyUrl: loadVertexSettings().proxyUrl,
      token
    });
    if (state.caseState !== cs || state.caseState.parts[i] !== part) return;
    const parsed = parseFormFillReply(ans.text);
    if (!parsed.readable) throw new Error('Gemini returned an unreadable form fill; try again.');
    const vetted = vetFormFillReply(parsed, s, part);
    recordAiEvent({ workflow: 'form-fill', action: 'run', templateId: s.id, model: ans.model || 'gemini-3.8-flash', seconds: ans.seconds || 0, count: vetted.applied.length });
    if (!vetted.applied.length && !vetted.comment) {
      aiDraft.note = `Gemini (${ans.seconds || 0}s) found no matching form fields to update.`;
      return toast(aiDraft.note);
    }
    const prevComment = cs.comment || '';
    const snap = applyFormFillToPart(s, templateOf(part).generator, part, vetted.applied);
    if (vetted.comment && !prevComment.trim()) cs.comment = vetted.comment;
    aiDraft.undo = { caseState: cs, partIndex: i, workflow: 'form-fill', prevComment, ...snap };
    const names = vetted.applied.slice(0, 4).map((a) => a.label).join(', ');
    const more = vetted.applied.length > 4 ? ` (+${vetted.applied.length - 4} more)` : '';
    const unmapped = vetted.unmapped.length ? ` · Unmapped: ${vetted.unmapped.join('; ')}` : '';
    aiDraft.note = `Filled ${vetted.applied.length} field${vetted.applied.length === 1 ? '' : 's'} (${ans.seconds || 0}s): ${names}${more}${unmapped}`;
    markDirty();
    render();
    toast(`AI filled ${vetted.applied.length} field${vetted.applied.length === 1 ? '' : 's'} in Part ${part.label}`);
  } catch (err) {
    aiDraft.note = err.message || 'AI form fill failed.';
    toast(aiDraft.note);
  } finally {
    aiDraft.busy = false;
    if (state.caseState === cs) renderPanel();
  }
}

function undoAiDraft(i) {
  const u = aiDraft.undo;
  const cs = state.caseState;
  if (!u || u.caseState !== cs || u.partIndex !== i) return;
  const part = cs.parts[i];
  if (!part || part.label !== u.partLabel) return;
  part.values = Object.fromEntries(u.previous.map(([k, v]) => [k, Array.isArray(v) ? [...v] : v]));
  cs.comment = u.prevComment;
  recordAiEvent({ workflow: u.workflow || 'form-fill', action: 'undone', templateId: templateIdOf(cs, part) });
  aiDraft.undo = null;
  aiDraft.note = `Reverted AI fill on Part ${part.label}.`;
  markDirty();
  render();
  toast(`Reverted AI fill on Part ${part.label}`);
}

function buildHoldBar(part, partIdx, partSchema) {
  const reasons = partHoldReasonsOf(part);
  const stains = partPendingStainsOf(part);
  const wantsStains = reasons.includes('IHC') || reasons.includes('Special stains') || stains.length > 0 || state.holdStainTrayOpen.has(part.label);

  if (wantsStains && !holdStainsMod) {
    loadHoldStains().then(() => {
      if (state.caseState?.parts?.[state.activePart] === part && partStatusOf(part) === 'hold') renderPanel();
    }).catch(() => {});
  }

  const copyOrder = async () => {
    const mod = holdStainsMod || await loadHoldStains();
    const txt = mod.buildStainOrderText(part, partIdx, { multiPart: (state.caseState?.parts?.length || 1) > 1 });
    if (!txt) return toast('Select a hold reason or add stains first');
    const ok = await copyText(txt);
    toast(ok ? `Copied order: ${txt}` : 'Copy failed');
  };

  const addStainsFromInputs = async (rawText, blockVal, inpEl, blkEl, sugEl) => {
    const clean = String(rawText || '').trim();
    if (!clean) return;
    const mod = holdStainsMod || await loadHoldStains();
    const added = mod.addPendingStainsToPart(part, clean, {
      block: blockVal,
      inventory: mod.HOSPITAL_DIAGNOSTIC_STAINS || [],
      findHospitalStainFn: mod.findHospitalStain
    });
    if (!added.length) {
      toast('Already in the pending stain list');
      return;
    }
    if (inpEl) inpEl.value = '';
    if (sugEl) sugEl.hidden = true;
    markDirty();
    cacheCase(state.caseState);
    render();
    requestAnimationFrame(() => {
      const nextInp = document.getElementById('hold-stain-input');
      const nextBlk = document.getElementById('hold-stain-block');
      if (nextBlk && blkEl && blockVal) nextBlk.value = blockVal;
      nextInp?.focus();
    });
  };

  const insertResults = async () => {
    const mod = holdStainsMod || await loadHoldStains();
    const fmt = mod.formatStainResultsSentence(partPendingStainsOf(part));
    if (!fmt.sentence) return toast('Set at least one stain result (+, −, or ±) first');
    const res = mod.insertStainsIntoMicroscopy({
      caseState: state.caseState,
      partIndex: partIdx,
      schema: partSchema,
      generateFn: (cs) => generateCase(state.templates, cs),
      fieldVisibleFn: (f, p) => isVisible(f, p.values),
      sentence: fmt.sentence
    });
    if (!res.ok) return toast(res.reason || 'Could not insert stain results');
    if (res.mode === 'field' && res.fieldId) {
      markFieldTouched(part, res.fieldId);
      userFormEditedCases.add(state.caseState);
    }
    if (Array.isArray(part.pendingStains)) {
      for (const s of part.pendingStains) {
        if (s && s.status && s.status !== 'pending') s.inserted = true;
      }
    }
    markDirty();
    cacheCase(state.caseState);
    render();
    toast(res.mode === 'field'
      ? `Inserted stain results into ${res.fieldLabel} (Microscopic examination)`
      : 'Inserted stain results into Microscopic examination');
  };

  let stainTray = null;
  if (wantsStains) {
    const suggestBox = el('div', { class: 'hold-stain-suggest', id: 'hold-stain-suggest', role: 'listbox', hidden: true });
    let activeSuggest = 0;
    let currentMatches = [];
    const stainInput = el('input', {
      id: 'hold-stain-input',
      type: 'text',
      class: 'input hold-stain-input',
      placeholder: 'Add QMH IHC / special stain (e.g. TTF-1, p40, PAS-D)',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': `Add pending stain for part ${part.label}`
    });
    const blockInput = el('input', {
      id: 'hold-stain-block',
      type: 'text',
      class: 'input mono hold-stain-block',
      maxlength: '16',
      placeholder: `Block (${part.label}1)`,
      'aria-label': 'Block label (optional)'
    });

    const paintSuggestions = async () => {
      const q = stainInput.value.trim();
      if (!q || q.includes(',') || q.includes(';')) {
        suggestBox.hidden = true;
        currentMatches = [];
        return;
      }
      const mod = holdStainsMod || await loadHoldStains();
      const matches = mod.searchOrderableStains(q, mod.HOSPITAL_DIAGNOSTIC_STAINS || [], 7);
      currentMatches = matches;
      activeSuggest = 0;
      if (!matches.length) {
        suggestBox.hidden = true;
        return;
      }
      suggestBox.hidden = false;
      suggestBox.replaceChildren(...matches.map((m, idx) => el('button', {
        type: 'button',
        role: 'option',
        class: 'hold-stain-opt',
        'data-active': String(idx === activeSuggest),
        onmousedown: (e) => {
          e.preventDefault();
          addStainsFromInputs(m.name, blockInput.value, stainInput, blockInput, suggestBox);
        }
      },
      el('span', { class: 'hold-stain-opt-name', text: m.name }),
      el('span', { class: 'hold-stain-opt-meta', text: m.desc ? `${m.category} · ${m.desc}` : m.category }))));
    };

    stainInput.addEventListener('focus', () => {
      if (!holdStainsMod) loadHoldStains().catch(() => {});
      if (stainInput.value.trim()) paintSuggestions();
    });
    stainInput.addEventListener('input', () => { paintSuggestions(); });
    stainInput.addEventListener('blur', () => { suggestBox.hidden = true; });
    stainInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        suggestBox.hidden = true;
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !suggestBox.hidden && currentMatches.length) {
        e.preventDefault();
        activeSuggest = e.key === 'ArrowDown'
          ? (activeSuggest + 1) % currentMatches.length
          : (activeSuggest - 1 + currentMatches.length) % currentMatches.length;
        for (const [idx, node] of [...suggestBox.children].entries()) {
          node.dataset.active = String(idx === activeSuggest);
        }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const pick = (!suggestBox.hidden && currentMatches[activeSuggest]) ? currentMatches[activeSuggest].name : stainInput.value;
        addStainsFromInputs(pick, blockInput.value, stainInput, blockInput, suggestBox);
      }
    });
    blockInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addStainsFromInputs(stainInput.value, blockInput.value, stainInput, blockInput, suggestBox);
      }
    });

    const resultOpts = [
      { id: 'pending', symbol: '?', title: 'Still pending' },
      { id: 'pos', symbol: '+', title: 'Positive' },
      { id: 'neg', symbol: '−', title: 'Negative' },
      { id: 'equiv', symbol: '±', title: 'Focal / equivocal' }
    ];

    const resultedCount = stains.filter((s) => s.status !== 'pending').length;
    const allResulted = stains.length > 0 && resultedCount === stains.length;

    const stainRows = stains.length ? el('div', { class: 'hold-stain-list' }, ...stains.map((st, sIdx) => el('div', {
      class: `hold-stain-row is-${st.status}${st.inserted ? ' is-inserted' : ''}`
    },
    el('span', { class: 'hold-stain-name', text: st.name }),
    st.category !== 'IHC' ? el('span', { class: 'hold-stain-cat', text: st.category }) : null,
    st.block ? el('span', { class: 'hold-stain-blk mono', text: st.block }) : null,
    el('div', { class: 'hold-stain-seg', role: 'group', 'aria-label': `Result for ${st.name}` },
      ...resultOpts.map((opt) => el('button', {
        type: 'button',
        class: `hold-stain-res is-${opt.id}`,
        'aria-pressed': String(st.status === opt.id),
        title: `${st.name}: ${opt.title}`,
        text: opt.symbol,
        onclick: () => {
          const list = partPendingStainsOf(part);
          if (!list[sIdx]) return;
          list[sIdx].status = opt.id;
          if (opt.id === 'pending') list[sIdx].inserted = false;
          part.pendingStains = list;
          markDirty();
          cacheCase(state.caseState);
          render();
        }
      }))),
    el('input', {
      type: 'text',
      class: 'input hold-stain-note',
      maxlength: '80',
      value: st.note || '',
      placeholder: 'detail (e.g. diffuse, focal)',
      'aria-label': `Qualifier note for ${st.name}`,
      oninput: (e) => {
        const list = partPendingStainsOf(part);
        if (!list[sIdx]) return;
        list[sIdx].note = e.target.value;
        part.pendingStains = list;
        markDirty();
        cacheCaseSoon(state.caseState);
      }
    }),
    el('button', {
      type: 'button',
      class: 'hold-stain-del',
      'aria-label': `Remove ${st.name}`,
      title: `Remove ${st.name}`,
      text: '×',
      onclick: () => {
        const next = partPendingStainsOf(part).filter((_, j) => j !== sIdx);
        if (next.length) part.pendingStains = next;
        else delete part.pendingStains;
        markDirty();
        cacheCase(state.caseState);
        render();
      }
    })))) : null;

    stainTray = el('div', { class: 'part-stains-tray', role: 'region', 'aria-label': `Pending stains for part ${part.label}` },
      el('div', { class: 'hold-stain-add-row' },
        el('div', { class: 'hold-stain-combo' }, stainInput, suggestBox),
        blockInput,
        el('button', {
          type: 'button',
          class: 'btn ghost small',
          text: 'Add',
          onclick: () => addStainsFromInputs(stainInput.value, blockInput.value, stainInput, blockInput, suggestBox)
        })
      ),
      stainRows,
      el('div', { class: 'hold-stain-actions' },
        el('button', {
          type: 'button',
          class: 'btn ghost small',
          id: 'btn-hold-copy-order',
          text: 'Copy order',
          title: 'Copy a concise lab order string for these pending stains / levels (never printed)',
          onclick: copyOrder
        }),
        el('button', {
          type: 'button',
          class: `btn small${resultedCount > 0 ? ' primary' : ' ghost'}`,
          id: 'btn-hold-insert-micro',
          disabled: resultedCount === 0,
          text: resultedCount > 0 ? `Insert into Microscopy (${resultedCount})` : 'Insert into Microscopy',
          title: 'Insert resulted stains (+, −, ±) in British-English house wording into Microscopic examination',
          onclick: insertResults
        }),
        allResulted ? el('button', {
          type: 'button',
          class: 'btn small hold-mark-ready-btn',
          id: 'btn-hold-mark-ready',
          text: '✓ Mark Ready',
          title: `All ${stains.length} ordered stain${stains.length === 1 ? '' : 's'} resulted — mark Part ${part.label} Ready`,
          onclick: () => {
            setPartStatus(partIdx, 'ready');
            toast(`Part ${part.label} marked Ready`);
          }
        }) : null
      )
    );
  }

  return el('div', { class: 'part-hold-bar', role: 'region', 'aria-label': `Hold details for part ${part.label}` },
    el('div', { class: 'part-hold-top' },
      el('span', { class: 'part-hold-label', text: 'On hold:' }),
      el('div', { class: 'part-hold-chips', role: 'group', 'aria-label': 'Hold reasons (select all that apply)' },
        ...HOLD_REASONS.map((reason) => el('button', {
          type: 'button',
          class: 'part-hold-chip',
          'aria-pressed': String(reasons.includes(reason)),
          text: reason,
          onclick: () => {
            markDirty();
            togglePartHoldReason(part, reason);
            cacheCase(state.caseState);
            render();
          }
        }))),
      el('input', {
        id: 'part-hold-note',
        type: 'text',
        class: 'input part-hold-note',
        maxlength: '140',
        value: part.holdNote || '',
        placeholder: 'Private note (e.g. deeper x3, discuss at MDM \u2014 never printed)',
        'aria-label': `Private hold note for part ${part.label}`,
        oninput: (e) => {
          const v = e.target.value;
          if (v.trim()) part.holdNote = v;
          else delete part.holdNote;
          markDirty();
          cacheCaseSoon(state.caseState);
          renderTabs();
          renderReport();
        }
      }),
      !wantsStains ? el('button', {
        type: 'button',
        class: 'btn ghost small part-hold-stains-toggle',
        text: '+ Stains',
        title: 'Add specific QMH IHC or special stains to track and insert on return',
        onclick: () => {
          state.holdStainTrayOpen.add(part.label);
          renderPanel();
        }
      }) : null,
      !wantsStains && (reasons.length > 0 || (part.holdNote || '').trim()) ? el('button', {
        type: 'button',
        class: 'btn ghost small',
        id: 'btn-hold-copy-order',
        text: 'Copy order',
        title: 'Copy a concise lab request line for this hold',
        onclick: copyOrder
      }) : null
    ),
    stainTray
  );
}

function renderPanel() {
  const i = state.activePart;
  const part = state.caseState.parts[i];
  const s = schemaOf(part);
  const picker = el('select', {
    class: 'input part-template', 'aria-label': `Template for part ${part.label}`,
    onchange: (e) => { syncSelectTitle(e.target); setPartTemplate(i, e.target.value).catch((err) => { toast(err.message); render(); }); }
  }, ...selectorGroups(state.manifest).map((g) => el('optgroup', { label: g.label }, ...g.items.map((t) => {
    const o = el('option', { value: t.id, text: t.name });
    if (t.id === s.id) o.selected = true;
    return o;
  }))));
  syncSelectTitle(picker);
  const algoStrip = cnsAlgoStrip(s, part, i);
  const wiz = wizardSupported(s) ? wizardCard(s, part, i) : null;
  const pw = pathwaySupported(s) ? pathwayCard(part, i) : null;
  const draft = shorthandCard(s, part, i);
  const pStatus = partStatusOf(part);
  const statusSeg = el('div', { class: 'part-status-seg', role: 'group', 'aria-label': `Sign-out readiness for part ${part.label}` },
    ...[
      { id: 'draft', text: 'Draft', title: `Mark Part ${part.label} as still in draft` },
      { id: 'hold', text: '\u25f7 Hold', title: `Put Part ${part.label} on hold (IHC, levels, decal, etc.) \u00b7 Alt+H` },
      { id: 'ready', text: '\u2713 Ready', title: `Mark Part ${part.label} ready for sign-out \u00b7 Alt+R` }
    ].map((opt) => el('button', {
      type: 'button',
      class: `part-status-btn is-${opt.id}`,
      'data-status': opt.id,
      'aria-pressed': String(pStatus === opt.id),
      title: opt.title,
      text: opt.text,
      onclick: () => setPartStatus(i, opt.id, { focusNote: opt.id === 'hold' && pStatus !== 'hold' })
    })));
  const holdBar = pStatus === 'hold' ? buildHoldBar(part, i, s) : null;
  const head = el('div', { class: 'part-head' },
    el('h3', {}, iconForPart(part), el('span', { text: part.linked ? `Part ${part.label} (synoptic, linked to ${hostNoun(state.caseState.parts[i - 1])})` : `Part ${part.label}` })),
    picker,
    statusSeg,
    el('div', { class: 'part-actions' },
      canUpgrade(i) ? el('button', { type: 'button', class: 'btn small', text: 'Upgrade this part', title: 'Switch this part to the synoptic template for the ticked neoplasm, carrying over what the benign form already answered', onclick: () => upgradeThisPart(i).catch((err) => { toast(err.message); render(); }) }) : null,
      canStage(i) ? el('button', {
        type: 'button',
        class: 'btn small',
        text: hostGen(part)?.PAIR_BUTTON?.text || (pairIdFor(part) === 'skin_excision' ? 'Add skin excision' : pairSeparate(part.values.scenario) ? 'Add breast synoptic' : 'Stage this part'),
        title: hostGen(part)?.PAIR_BUTTON?.title || (pairIdFor(part) === 'skin_excision' ? 'Add the skin excision form under the same letter, pre-filled from the frozen section' : pairSeparate(part.values.scenario) ? 'Add the breast carcinoma resection as the next part, with the sentinel node counts pre-filled' : 'Add the paired cancer synoptic under the same letter, pre-filled from the frozen section'),
        onclick: () => stageThisPart(i).catch((err) => { toast(err.message); render(); })
      }) : null,
      i > 0 && !part.linked ? el('button', { type: 'button', class: 'btn ghost small', text: 'Same as previous', onclick: () => copyFromPrevious(i) }) : null,
      pathwaySupported(s) ? el('button', {
        type: 'button', class: 'btn small primary',
        text: 'Algorithm',
        title: 'Open the unified interactive CNS diagnostic algorithm and WHO family plates (Alt+A)',
        onclick: () => openPathwayChart(i)
      }) : (wizardSupported(s) ? el('button', {
        type: 'button', class: `btn small${wizardOpen(i) ? '' : ' ghost'}`,
        text: wizardOpen(i) ? 'Close guided intake' : 'Guided intake',
        title: wizardOpen(i)
          ? 'Close the guided intake. Everything it recorded stays on the form.'
          : 'Walk the diagnostic funnel one question at a time. It writes the ordinary fields, and the form below stays exactly where it is.',
        onclick: () => { toggleWizard(i); render(); }
      }) : null),
      partAtlasButton(part),
      el('button', { type: 'button', class: 'btn ghost small', text: 'Suggest a change', title: 'Suggest a change or report an error in this template (opens a Google Form)', onclick: () => suggest(i, true) }),
      el('button', { type: 'button', class: 'btn ghost small', text: 'Reset', onclick: () => resetPart(i) }),
      el('button', { type: 'button', class: 'btn ghost small danger', text: 'Remove', onclick: () => removePart(i) })
    ));
  // Three-column layout: schemas that declare `layout.macroGroups` render those groups (and `layout.macroFields`)
  // in the case column under the LIS boxes, so macroscopy sits beside the report while histology fills the middle.
  const split = splitFields(s, part);
  // Packed forms are opt-in per template (`layout.pack`) and only once there is room for two cells;
  // collapsing Case or Report on desktop also frees enough width for two cells. docs/specs/layout-3col.md
  const pack = !!s.layout?.pack && (packLayout.matches || (desktopLayout.matches && (state.hiddenCols.case || state.hiddenCols.report)));
  nodes.panel.classList.toggle('pack', pack);
  nodes.macroPanel.classList.toggle('pack', pack);
  if (split) {
    nodes.macroPanel.hidden = false;
    nodes.macroPanel.replaceChildren(
      el('div', { class: 'part-head' }, el('h3', {}, iconForPart(part), el('span', { text: `Part ${part.label} \u00b7 specimen and macroscopy` }))),
      ...groupFields(split.macro, part, i, pack));
    nodes.panel.replaceChildren(head, ...[holdBar, algoStrip, draft, wiz, pw, pack ? sectionRail(split.histo, part) : null].filter(Boolean), ...groupFields(split.histo, part, i, pack));
  } else {
    nodes.macroPanel.hidden = true;
    nodes.macroPanel.replaceChildren();
    nodes.panel.replaceChildren(head, ...[holdBar, algoStrip, draft, wiz, pw, pack ? sectionRail(s.fields, part) : null].filter(Boolean), ...groupFields(s.fields, part, i, pack));
  }
}

// The sticky report sits under the (two-row, wrapping) header: publish its live height as --topbar-h.
const topbar = document.querySelector('header');
if (topbar) {
  const setTopbarH = () => document.documentElement.style.setProperty('--topbar-h', `${topbar.offsetHeight}px`);
  setTopbarH();
  if (typeof ResizeObserver === 'function') new ResizeObserver(setTopbarH).observe(topbar);
}

// Compact layout (phones): the form and the report are two tabs, and three actions sit in a bar at
// the bottom edge. Both elements exist at every width and are shown only by the 700px media query,
// so nothing here runs differently on a desktop. docs/specs/iphone-layout.md
function setCompactView(view) {
  document.body.dataset.mview = view === 'report' ? 'report' : 'case';
  for (const [name, btn] of [['case', $('#mview-case')], ['report', $('#mview-report')]]) {
    if (btn) btn.setAttribute('aria-selected', String(document.body.dataset.mview === name));
  }
}
setCompactView('case');
$('#mview-case')?.addEventListener('click', () => setCompactView('case'));
$('#mview-report')?.addEventListener('click', () => setCompactView('report'));
// Forward the tap to the button that already owns the action rather than re-implementing it: one
// copy path, one save state, and the clipboard write stays inside the user gesture iOS requires.
for (const [id, target] of [['#m-copy-dx', nodes.copyDx], ['#m-copy-report', nodes.copyReport], ['#m-save', nodes.save]]) {
  $(id)?.addEventListener('click', () => target?.click());
}

const desktopLayout = window.matchMedia('(min-width: 961px)');
desktopLayout.addEventListener('change', () => { if (state.caseState) render(); });
const wideLayout = window.matchMedia('(min-width: 1400px)');
wideLayout.addEventListener('change', () => { if (state.caseState) render(); });
// Two 320px cells plus the gap need roughly a 700px column, which the histology column reaches at
// about 1500px of viewport in three-column mode.
const packLayout = window.matchMedia('(min-width: 1500px)');
packLayout.addEventListener('change', () => { if (state.caseState) render(); });

function splitFields(s) {
  const lay = s.layout;
  if (!lay || !wideLayout.matches || state.hiddenCols.case) return null;
  const groups = new Set(lay.macroGroups || []);
  const ids = new Set(lay.macroFields || []);
  const macro = s.fields.filter((f) => groups.has(f.group) || ids.has(f.id));
  if (!macro.length) return null;
  return { macro, histo: s.fields.filter((f) => !macro.includes(f)) };
}

function renderOptions() {
  const opts = [];
  for (const s of schemasInUse()) for (const o of s.options || []) if (!opts.some((p) => p.id === o.id)) opts.push(o);
  // Tick what the report prints: template defaults under the case's own choices (engine caseOptions).
  const printed = caseOptions(state.templates, state.caseState);
  const optionNodes = opts.map((o) => {
    const input = el('input', { type: 'checkbox', onchange: (e) => { markDirty(); state.caseState.options[o.id] = e.target.checked; renderReport(); cacheCase(state.caseState); } });
    input.checked = !!printed[o.id];
    return el('label', {}, input, document.createTextNode(o.label));
  });
  const snippets = snippetsFor(state.templates, state.caseState);
  const snippetNodes = snippets.map((sn) => {
    const input = el('input', {
      type: 'checkbox',
      onchange: (e) => {
        markDirty();
        state.caseState.snippets = state.caseState.snippets || {};
        // Store an explicit choice only when it differs from the suggestion, so auto-suggestion keeps working.
        if (e.target.checked === sn.suggested) delete state.caseState.snippets[sn.id]; else state.caseState.snippets[sn.id] = e.target.checked;
        renderReport(); cacheCase(state.caseState);
      }
    });
    input.checked = sn.active;
    return el('label', { class: sn.suggested ? 'snippet suggested' : 'snippet', title: sn.text },
      input, document.createTextNode(sn.label), sn.suggested ? el('span', { class: 'tag', text: 'suggested' }) : null);
  });
  const comment = el('textarea', {
    class: 'input', id: 'case-comment', rows: '2', placeholder: 'Additional comment (appears after the diagnosis)',
    oninput: (e) => { markDirty(); state.caseState.comment = e.target.value; renderReport(); cacheCaseSoon(state.caseState); }
  });
  comment.value = state.caseState.comment || '';
  // replaceChildren stringifies null, so empty groups have to be filtered out rather than passed through.
  nodes.options.replaceChildren(...[
    optionNodes.length ? el('div', { class: 'option-row' }, ...optionNodes) : null,
    snippetNodes.length ? el('div', { class: 'snippet-group' }, el('div', { class: 'group-title', text: 'Comments' }), el('div', { class: 'option-row' }, ...snippetNodes)) : null,
    el('div', { class: 'field comment-field' }, el('label', { for: 'case-comment', text: 'Comment' }), comment)
  ].filter(Boolean));
  nodes.options.hidden = false;
}

function highlightParts(text) {
  // Wrap "(A)" part labels for a subtle visual anchor in the mono preview.
  const frag = document.createDocumentFragment();
  const re = /\(([A-Z])\)/g;
  let last = 0; let m;
  while ((m = re.exec(text))) {
    if (m.index > last) frag.append(text.slice(last, m.index));
    frag.append(el('span', { class: 'part-label', text: m[0] }));
    last = m.index + m[0].length;
  }
  if (last < text.length) frag.append(text.slice(last));
  return frag;
}

/** Return line indices in `nextText` that differ from `prevText`, for subtle live-edit flash. */
function diffLineIndices(prevText, nextText) {
  if (prevText === nextText) return null;
  const prevLines = String(prevText || '').split('\n');
  const nextLines = String(nextText || '').split('\n');
  const prevSet = new Set(prevLines);
  const changed = new Set();
  nextLines.forEach((line, idx) => {
    if (line.trim() && line !== prevLines[idx] && !prevSet.has(line)) changed.add(idx);
  });
  return changed.size ? changed : null;
}

/** Render block lines with part-label anchors and optional soft flash on newly changed lines. */
function renderBlockLines(text, changedIdx) {
  if (!changedIdx || !changedIdx.size) return highlightParts(text);
  const frag = document.createDocumentFragment();
  const lines = String(text || '').split('\n');
  lines.forEach((line, idx) => {
    if (idx > 0) frag.append('\n');
    if (changedIdx.has(idx)) frag.append(el('span', { class: 'changed-line' }, highlightParts(line)));
    else frag.append(highlightParts(line));
  });
  return frag;
}

// ---------- Slide-over Review & Proofread Drawer + Full-Report Live Proofread Preview ----------
const reviewDrawerState = {
  open: false,
  tab: 'chat', // 'chat' | 'checks' | 'prefs'
  tier: 'neon', // 'neon' | 'fast'
  previewMode: 'tracked', // 'tracked' | 'clean' | 'original'
  caseState: null,
  messages: [],
  tickedIds: new Set(),
  seenRuleIds: new Set(),
  appliedIds: new Set(),
  dismissedIds: new Set(),
  dismissedNotes: [],
  savedRuleCards: new Set(),
  dismissedRuleCards: new Set(),
  undoStack: [],
  busy: false,
  abortCtrl: null,
  error: '',
  notice: '',
  hoverSection: '',
  composerDraft: '',
  prefDraft: '',
  prefScope: 'global',
  prefsFilter: 'active',
  scrollToBottom: false
};

function hideReviewDrawerDom() {
  if (nodes.reviewDrawer) {
    nodes.reviewDrawer.hidden = true;
    nodes.reviewDrawer.replaceChildren();
  }
  if (nodes.reviewDrawerBackdrop) nodes.reviewDrawerBackdrop.hidden = true;
  if (nodes.cols?.histo) nodes.cols.histo.classList.remove('is-review-drawer-open');
  if (nodes.workspace) delete nodes.workspace.dataset.reviewDrawer;
  setPreviewHoverSection('');
}

function resetReviewDrawerSession() {
  if (reviewDrawerState.abortCtrl) {
    try { reviewDrawerState.abortCtrl.abort(); } catch { /* ignore */ }
  }
  reviewDrawerState.open = false;
  reviewDrawerState.tab = 'chat';
  reviewDrawerState.previewMode = 'tracked';
  reviewDrawerState.caseState = state.caseState || null;
  reviewDrawerState.messages = [];
  reviewDrawerState.tickedIds = new Set();
  reviewDrawerState.seenRuleIds = new Set();
  reviewDrawerState.appliedIds = new Set();
  reviewDrawerState.dismissedIds = new Set();
  reviewDrawerState.dismissedNotes = [];
  reviewDrawerState.savedRuleCards = new Set();
  reviewDrawerState.dismissedRuleCards = new Set();
  reviewDrawerState.undoStack = [];
  reviewDrawerState.busy = false;
  reviewDrawerState.abortCtrl = null;
  reviewDrawerState.error = '';
  reviewDrawerState.notice = '';
  reviewDrawerState.hoverSection = '';
  reviewDrawerState.composerDraft = '';
  reviewDrawerState.prefDraft = '';
  reviewDrawerState.scrollToBottom = false;
  hideReviewDrawerDom();
}

function setPreviewHoverSection(sectionKey) {
  reviewDrawerState.hoverSection = sectionKey || '';
  if (!nodes.blocks) return;
  for (const blk of nodes.blocks.querySelectorAll('.block[data-block-key]')) {
    blk.classList.toggle('is-preview-focus', Boolean(sectionKey) && blk.dataset.blockKey === sectionKey);
  }
}

function closeReviewDrawer({ rerender = true } = {}) {
  if (!reviewDrawerState.open) {
    hideReviewDrawerDom();
    return;
  }
  reviewDrawerState.open = false;
  hideReviewDrawerDom();
  if (rerender && state.caseState) renderReport();
}

async function openReviewDrawer(tab = 'chat', { autoRun = false } = {}) {
  if (!state.caseState) return;
  if (reviewDrawerState.caseState !== state.caseState) {
    resetReviewDrawerSession();
    reviewDrawerState.caseState = state.caseState;
  }
  closeReferenceDrawer({ rerender: false });
  if (state.hiddenCols.histo) toggleColumn('histo');
  if (tab && ['chat', 'checks', 'prefs'].includes(tab)) reviewDrawerState.tab = tab;
  reviewDrawerState.open = true;
  if (nodes.cols?.histo) nodes.cols.histo.classList.add('is-review-drawer-open');
  if (nodes.workspace) nodes.workspace.dataset.reviewDrawer = 'true';
  if (nodes.reviewDrawer) nodes.reviewDrawer.hidden = false;
  if (nodes.reviewDrawerBackdrop) nodes.reviewDrawerBackdrop.hidden = false;

  if (!reviewChatMod || !reviewDrawerMod) {
    if (nodes.reviewDrawer) {
      nodes.reviewDrawer.replaceChildren(el('div', { class: 'ref-drawer-loading', text: 'Loading Review & Proofread\u2026' }));
    }
    try {
      await Promise.all([loadReviewChat(), loadReviewDrawer()]);
    } catch (err) {
      if (nodes.reviewDrawer) {
        nodes.reviewDrawer.replaceChildren(el('p', { class: 'rv-error', text: `Could not load Review drawer: ${err.message}` }));
      }
      return;
    }
  }
  renderReport();
  if (autoRun && aiEnabled() && proofTarget().useVertex && !reviewDrawerState.busy && !reviewDrawerState.messages.length) {
    runReviewChatTurn('');
  }
}

/** Collect all open actionable Review items (Chat items + deterministic rule items when not using legacy Han Slide). */
function collectReviewItems(ruleItems = []) {
  const useLegacy = aiEnabled() && !proofTarget().useVertex;
  const chatItems = (reviewDrawerState.messages || [])
    .flatMap((m) => m.items || [])
    .filter((it) => !reviewDrawerState.appliedIds.has(it.id) && !reviewDrawerState.dismissedIds.has(it.id));
  const ruleConverted = !useLegacy && reviewChatMod
    ? reviewChatMod.ruleItemsToReviewItems(ruleItems).filter((it) => !reviewDrawerState.appliedIds.has(it.id) && !reviewDrawerState.dismissedIds.has(it.id))
    : [];
  for (const it of ruleConverted) {
    if (!reviewDrawerState.seenRuleIds.has(it.id)) {
      reviewDrawerState.seenRuleIds.add(it.id);
      if (it.defaultTicked) reviewDrawerState.tickedIds.add(it.id);
    }
  }
  return { chatItems, ruleConverted, all: [...ruleConverted, ...chatItems] };
}

/** Render full untruncated inline word-diff `<del>` / `<ins>` for Live Proofread Preview. */
function renderDiffPre(diffEntry) {
  const frag = document.createDocumentFragment();
  const base = diffEntry?.before || '';
  let last = 0;
  for (const h of diffEntry?.hunks || []) {
    if (h.from > last) frag.append(highlightParts(base.slice(last, h.from)));
    const oldTxt = base.slice(h.from, h.to);
    if (oldTxt) frag.append(el('del', { class: 'lp-del', text: oldTxt }));
    if (h.text) frag.append(el('ins', { class: 'lp-ins', text: h.text }));
    last = h.to;
  }
  if (last < base.length) frag.append(highlightParts(base.slice(last)));
  return frag;
}

/** Compact single-row Report launcher bar replacing the stacked Readiness/Proofread/Audit boxes. */
function renderCompactReviewBar({ readiness, issues, out, proofViewData }) {
  const tone = readiness?.tone || 'pending';
  const isPending = !readiness || readiness.score === null || readiness.band === 'pending';
  const scoreText = isPending ? '\u2014' : `${readiness.score}/100`;
  const labelText = readiness?.label || 'Drafting';

  const bar = el('div', { id: 'report-review-bar', class: `report-review-bar is-${tone}`, role: 'region', 'aria-label': 'Review and readiness summary' });
  const left = el('div', { class: 'report-review-bar-left' });

  left.append(el('button', {
    type: 'button',
    class: 'rrb-score-btn',
    title: 'Open Readiness & Checks',
    onclick: () => openReviewDrawer('checks')
  },
  el('span', { class: `readiness-pill is-${tone}`, text: scoreText }),
  el('span', { class: 'rrb-label', text: labelText })));

  const errCount = issues.filter((i) => i.level === 'error').length;
  const warnCount = issues.filter((i) => i.level === 'warn').length;
  if (errCount + warnCount > 0) {
    left.append(el('button', {
      type: 'button',
      class: `rrb-meta-chip${errCount ? ' is-alert' : ' is-warn'}`,
      text: errCount ? `${errCount} fix${warnCount ? ` \u00b7 ${warnCount} review` : ''}` : `${warnCount} check${warnCount === 1 ? '' : 's'}`,
      title: 'Inspect engine checks',
      onclick: () => openReviewDrawer('checks')
    }));
  }

  const reconPending = (out?.reconciliation?.items || []).filter((it) => it.status === 'needs-sync').length;
  if (reconPending > 0) {
    left.append(el('button', {
      type: 'button',
      class: 'rrb-meta-chip is-warn',
      text: `${reconPending} to sync`,
      title: 'Open multi-part reconciliation',
      onclick: () => openReviewDrawer('checks')
    }));
  }

  const chatOpenCount = (reviewDrawerState.messages || [])
    .flatMap((m) => m.items || [])
    .filter((it) => !reviewDrawerState.appliedIds.has(it.id) && !reviewDrawerState.dismissedIds.has(it.id)).length;
  const legacyOpenCount = proofViewData?.items?.length || 0;
  const openAiItems = chatOpenCount || legacyOpenCount;
  const busyNow = reviewDrawerState.busy || (state.proof.busy && state.proof.caseState === state.caseState) || (state.audit.busy && state.audit.caseState === state.caseState);

  if (busyNow) {
    left.append(el('button', {
      type: 'button',
      class: 'rrb-meta-chip is-ai',
      text: reviewDrawerState.busy ? 'Neon HIGH reviewing\u2026' : 'Proofreading\u2026',
      onclick: () => openReviewDrawer('chat')
    }));
  } else if (openAiItems > 0) {
    left.append(el('button', {
      type: 'button',
      class: 'rrb-meta-chip is-ai',
      text: `${openAiItems} review item${openAiItems === 1 ? '' : 's'}`,
      onclick: () => openReviewDrawer('chat')
    }));
  }

  const right = el('div', { class: 'report-review-bar-right' });
  if (reviewDrawerState.undoStack.length > 0 && !reviewDrawerState.open) {
    right.append(el('button', {
      type: 'button',
      class: 'btn ghost small',
      text: 'Undo',
      title: 'Revert the last applied Review change',
      onclick: () => undoReviewApplyAction()
    }));
  }
  right.append(el('button', {
    type: 'button',
    id: 'btn-open-review',
    class: `btn small rrb-open-btn${reviewDrawerState.open ? ' is-open' : ' ai-btn'}`,
    'aria-expanded': String(reviewDrawerState.open),
    text: reviewDrawerState.open ? 'Back to form' : 'Review & Chat',
    title: reviewDrawerState.open ? 'Close Review drawer and return to Part form (Esc)' : 'Open Review, Readiness & Neon HIGH Proofread Chat',
    onclick: () => { if (reviewDrawerState.open) closeReviewDrawer(); else openReviewDrawer('chat'); }
  }));

  bar.append(left, right);
  return bar;
}

/** Sticky Live Proofread Preview banner at top of #report-blocks whenever ticked items are previewing. */
function renderPreviewBanner(livePreview, tickedItems) {
  if (!livePreview || !livePreview.appliedCount) return null;
  const mode = reviewDrawerState.previewMode || 'tracked';
  const n = livePreview.appliedCount;
  const changedN = livePreview.changedKeys.length;
  return el('div', { id: 'report-preview-bar', class: 'report-preview-bar', role: 'region', 'aria-label': 'Live proofread preview controls' },
    el('div', { class: 'rpb-left' },
      el('span', { class: 'rpb-eyebrow', text: 'Live Proofread Preview' }),
      el('span', { class: 'rpb-count', text: `${n} ticked fix${n === 1 ? '' : 'es'} across ${changedN} block${changedN === 1 ? '' : 's'}` }),
      livePreview.factCount > 0
        ? el('span', { class: 'rpb-fact-pill', text: `${livePreview.factCount} clinical change${livePreview.factCount === 1 ? '' : 's'}` })
        : null
    ),
    el('div', { class: 'rpb-controls' },
      el('div', { class: 'rpb-seg', role: 'group', 'aria-label': 'Preview diff mode' },
        ...[
          { id: 'tracked', label: 'Tracked' },
          { id: 'clean', label: 'Clean' },
          { id: 'original', label: 'Original' }
        ].map((m) => el('button', {
          type: 'button',
          class: `rpb-seg-btn${mode === m.id ? ' is-active' : ''}`,
          'aria-pressed': String(mode === m.id),
          text: m.label,
          onclick: () => { reviewDrawerState.previewMode = m.id; renderReport(); }
        }))
      ),
      el('button', {
        type: 'button',
        class: 'btn primary small rpb-apply-btn',
        text: `Apply ticked (${n})`,
        onclick: () => applyReviewItemsAction(tickedItems)
      })
    )
  );
}

/** Execute an opening review or interactive chat turn via Gemini 4 Neon (HIGH) or Fast tier. */
async function runReviewChatTurn(userMessage = '') {
  const cs = state.caseState;
  if (!cs || !state.lastOut) return;
  if (!aiEnabled()) {
    toast('Enable AI assistants in Settings first');
    return;
  }
  const target = proofTarget();
  if (!target.useVertex) {
    // Local Han Slide backend: run classic PPLX 27B proofread directly inside drawer
    runProofread();
    return;
  }
  if (reviewDrawerState.busy) {
    toast('Review is already running');
    return;
  }

  const mod = await loadReviewChat();
  const isFollowUp = Boolean(String(userMessage || '').trim());
  const phi = mod.checkChatPhi({ caseState: cs, userMessage });
  if (phi.length && !window.confirm(`Possible patient identifiers detected:\n\n${phi.join('\n')}\n\nSend to Vertex AI anyway?`)) {
    return;
  }

  const token = await getToken(state.config, { interactive: false }).catch(() => '');
  if (!token) {
    reviewDrawerState.error = 'Sign in to Google first to use Gemini Review & Proofread Chat.';
    renderReport();
    toast('Sign in to Google first');
    return;
  }

  const sections = reportSections(state.lastOut);
  const req = mod.buildReviewChatPrompt({
    caseState: cs,
    parts: cs.parts,
    schemaFor: (p) => schemaOf(p),
    sections,
    reconciliation: state.lastOut?.reconciliation,
    edited: state.lastOut?.edited,
    messages: reviewDrawerState.messages,
    userMessage,
    dismissedNotes: reviewDrawerState.dismissedNotes,
    isOpeningReview: !isFollowUp
  });
  if (req.error) {
    reviewDrawerState.error = req.error;
    renderReport();
    return;
  }

  if (isFollowUp) {
    reviewDrawerState.messages.push({ id: `u_${Date.now()}`, role: 'user', text: userMessage.trim() });
  }
  reviewDrawerState.busy = true;
  reviewDrawerState.error = '';
  reviewDrawerState.notice = '';
  reviewDrawerState.scrollToBottom = true;
  const ctrl = new AbortController();
  reviewDrawerState.abortCtrl = ctrl;
  renderReport();

  try {
    const allowShorten = isFollowUp && /\b(tighten|shorten|concise|condense|trim|remove|delete|drop)\b/i.test(userMessage);
    const ans = await vertexReviewChat({
      system: withAiRules(req.system),
      prompt: req.prompt,
      responseSchema: mod.REVIEW_CHAT_RESPONSE_SCHEMA,
      tier: reviewDrawerState.tier,
      proxyUrl: target.proxyUrl,
      token,
      signal: ctrl.signal
    });
    if (state.caseState !== cs) return;

    const parsed = mod.parseReviewChatReply(ans.text, ans.finishReason || '');
    if (!parsed.readable) {
      throw new Error('Gemini returned an unreadable review reply; try again.');
    }
    const vetted = mod.vetReviewChatReply(parsed, {
      parts: cs.parts,
      schemaFor: (p) => schemaOf(p),
      sections,
      terms: proofTerms(),
      isFollowUp,
      allowShorten
    });

    const msgId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const modelLabel = ans.model
      ? `${ans.model}${ans.thinkingLevel ? ` \u00b7 ${ans.thinkingLevel}` : ''}`
      : (reviewDrawerState.tier === 'fast' ? 'Gemini 3.8 Flash \u00b7 LOW' : 'Gemini 4 Neon \u00b7 HIGH');

    reviewDrawerState.messages.push({
      id: msgId,
      role: 'assistant',
      text: vetted.reply,
      verdict: vetted.verdict,
      items: vetted.items,
      rememberRule: vetted.rememberRule,
      modelLabel,
      seconds: ans.seconds || 0,
      truncated: vetted.truncated
    });

    for (const it of vetted.items) {
      if (it.defaultTicked) reviewDrawerState.tickedIds.add(it.id);
    }

    reviewDrawerState.scrollToBottom = true;
    recordAiEvent({
      workflow: 'review_chat',
      action: 'run',
      templateId: activeTemplateId(),
      model: ans.model || (reviewDrawerState.tier === 'fast' ? 'gemini-3.8-flash' : 'gemini-4-neon'),
      seconds: ans.seconds || 0,
      count: vetted.items.length
    });
  } catch (err) {
    if (state.caseState === cs && err?.kind !== 'cancelled') {
      reviewDrawerState.error = err.message || 'Review request failed.';
    }
  } finally {
    if (reviewDrawerState.abortCtrl === ctrl) reviewDrawerState.abortCtrl = null;
    if (state.caseState === cs) {
      reviewDrawerState.busy = false;
      renderReport();
    }
  }
}

function stopReviewChatTurn() {
  if (reviewDrawerState.abortCtrl) {
    try { reviewDrawerState.abortCtrl.abort(); } catch { /* ignore */ }
    reviewDrawerState.abortCtrl = null;
  }
  reviewDrawerState.busy = false;
  renderReport();
}

function applyReviewItemsAction(items) {
  const cs = state.caseState;
  if (!cs || !reviewChatMod || !Array.isArray(items) || !items.length) return;
  const res = reviewChatMod.applyReviewItems({ caseState: cs, templates: state.templates, items });
  if (!res.appliedIds.length) {
    toast('The report text has changed; nothing applied');
    renderReport();
    return;
  }
  if (res.snapshot) {
    reviewDrawerState.undoStack.push({ snapshot: res.snapshot, appliedIds: res.appliedIds, summary: res.summary });
    if (reviewDrawerState.undoStack.length > 10) reviewDrawerState.undoStack.shift();
  }
  for (const id of res.appliedIds) {
    reviewDrawerState.appliedIds.add(id);
    reviewDrawerState.tickedIds.delete(id);
  }
  if (Number.isInteger(res.lastPartIndex) && res.lastPartIndex >= 0 && res.lastPartIndex < cs.parts.length) {
    state.activePart = res.lastPartIndex;
  }
  reviewDrawerState.notice = res.summary;
  recordAiEvent({ workflow: 'review_chat', action: 'applied', templateId: activeTemplateId(), count: res.appliedIds.length });
  markDirty();
  cacheCase(cs);
  render();
  toast(res.summary);
}

function undoReviewApplyAction() {
  const cs = state.caseState;
  const top = reviewDrawerState.undoStack.pop();
  if (!cs || !top || !reviewChatMod) return;
  reviewChatMod.restoreReviewSnapshot(cs, top.snapshot);
  for (const id of top.appliedIds || []) {
    reviewDrawerState.appliedIds.delete(id);
  }
  reviewDrawerState.notice = 'Reverted the last applied Review change.';
  recordAiEvent({ workflow: 'review_chat', action: 'undone', templateId: activeTemplateId() });
  markDirty();
  cacheCase(cs);
  render();
  toast('Reverted last applied Review change');
}

function dismissReviewItemAction(item) {
  if (!item) return;
  reviewDrawerState.dismissedIds.add(item.id);
  reviewDrawerState.tickedIds.delete(item.id);
  if (item.source === 'rule' && item.rawRule) {
    dismissProof(item.rawRule);
    return;
  }
  if (item.title) {
    reviewDrawerState.dismissedNotes = [...new Set([...reviewDrawerState.dismissedNotes, `${item.kind}: ${item.title}`])].slice(-20);
  }
  recordAiEvent({ workflow: 'review_chat', action: 'dismissed', templateId: activeTemplateId(), tag: item.kind });
  renderReport();
}

function saveScopedRuleAndSync({ text, scope = 'global', fromChip = false } = {}) {
  let finalText = text;
  if (fromChip) {
    const edited = window.prompt('Save personal AI preference rule (syncs to Google Drive):', text);
    if (edited === null) return false;
    finalText = edited;
  }
  const { rules, added } = addScopedAiRule({ text: finalText, scope });
  if (added) {
    if ($('#cfg-aiRules') && nodes.dlgSettings?.open) $('#cfg-aiRules').value = formatAiRules(rules);
    pushAiRulesToDrive(rules);
    renderReport();
    toast(`Saved preference (${rules.length} total)`);
    return true;
  }
  toast('Preference already saved or blank');
  return false;
}

function renderReviewDrawer({ out, readiness, issues, proofSections, proofRuleItems, ruleConverted, tickedItems }) {
  if (!nodes.reviewDrawer || !reviewDrawerState.open || !reviewDrawerMod) return;
  const aiOn = aiEnabled();
  const target = proofTarget();
  const useLegacy = aiOn && !target.useVertex;
  const legacyProofNode = useLegacy ? renderProofBox(out, { sections: proofSections, ruleItems: proofRuleItems }) : null;
  const legacyAuditNode = useLegacy ? renderAuditBox(out) : null;

  const parts = state.caseState?.parts || [];
  const ps = readiness?.partProgress;
  const partChips = [];
  if (ps && (ps.hold > 0 || (ps.total > 1 && !ps.allReady))) {
    parts.forEach((p, idx) => {
      const st = partStatusOf(p);
      if (st === 'ready') return;
      if (st === 'draft' && parts.length <= 1) return;
      const tag = partTagFor(p, idx);
      partChips.push({
        idx,
        tag,
        isHold: st === 'hold',
        label: st === 'hold' ? `(${tag}) ${formatPartHoldDetail(p)}` : `(${tag}) Draft`
      });
    });
  }

  reviewDrawerMod.renderReviewDrawerContent(nodes.reviewDrawer, {
    el,
    drawerState: reviewDrawerState,
    caseState: state.caseState,
    schemas: schemasInUse(),
    manifest: state.manifest || [],
    readiness,
    engineIssues: issues,
    ruleReviewItems: ruleConverted,
    allRules: loadScopedAiRules(),
    enforceBritish: loadEnforceBritish(),
    aiRulesStatus: aiRulesSync.status,
    aiOn,
    useVertex: target.useVertex,
    targetModel: target.model,
    tickedCount: tickedItems.length,
    canUndo: reviewDrawerState.undoStack.length > 0,
    legacyProofNode,
    legacyAuditNode,
    reconcileNode: renderReconcileBox(out),
    bridgeNode: renderBridgeCompletenessBox(),
    blockCheckNode: renderBlockCheckBox(),
    guidelineNode: renderLivingGuidelineBox(),
    partProgressMeta: { chips: partChips },
    onClose: () => closeReviewDrawer(),
    onSelectTab: (tab) => { reviewDrawerState.tab = tab; renderReport(); },
    onSelectTier: (tier) => { reviewDrawerState.tier = tier; renderReport(); },
    onRunReview: () => runReviewChatTurn(''),
    onSendChat: (msg) => runReviewChatTurn(msg),
    onStopChat: () => stopReviewChatTurn(),
    onClearChat: () => {
      reviewDrawerState.messages = [];
      reviewDrawerState.tickedIds.clear();
      reviewDrawerState.appliedIds.clear();
      reviewDrawerState.error = '';
      reviewDrawerState.notice = '';
      renderReport();
    },
    onToggleItem: (id, checked) => {
      if (checked) reviewDrawerState.tickedIds.add(id);
      else reviewDrawerState.tickedIds.delete(id);
      renderReport();
    },
    onApplySingle: (item) => applyReviewItemsAction([item]),
    onApplyTicked: () => applyReviewItemsAction(tickedItems),
    onDismissItem: (item) => dismissReviewItemAction(item),
    onHoverSection: (sec) => setPreviewHoverSection(sec),
    onUndo: () => undoReviewApplyAction(),
    onSaveRememberRule: (msgId, { text, scope }) => {
      if (saveScopedRuleAndSync({ text, scope })) {
        reviewDrawerState.savedRuleCards.add(msgId);
        renderReport();
      }
    },
    onDismissRememberRule: (msgId) => {
      reviewDrawerState.dismissedRuleCards.add(msgId);
      renderReport();
    },
    onAddRule: (opts) => saveScopedRuleAndSync(opts),
    onToggleRule: (id, enabled) => {
      const next = toggleScopedAiRule(id, enabled);
      pushAiRulesToDrive(next);
      renderReport();
    },
    onDeleteRule: (id) => {
      const next = deleteScopedAiRule(id);
      pushAiRulesToDrive(next);
      renderReport();
      toast('Deleted preference rule');
    },
    onToggleEnforceBritish: (on) => {
      saveEnforceBritish(on);
      renderReport();
      toast(on ? 'Deterministic checks now flag American spelling' : 'Transatlantic UK + US spelling accepted');
    },
    onSetPrefsFilter: (f) => { reviewDrawerState.prefsFilter = f; renderReport(); },
    onJumpField: (fieldId) => {
      closeReviewDrawer({ rerender: true });
      queueMicrotask(() => {
        focusFieldNode(nodes.panel.querySelector(`.field[data-field="${CSS.escape(fieldId)}"]`)
          || nodes.macroPanel.querySelector(`.field[data-field="${CSS.escape(fieldId)}"]`));
      });
    },
    onJumpPart: (idx) => {
      closeReviewDrawer({ rerender: false });
      jumpToPart(idx);
    },
    onOpenSettings: () => openSettings()
  });
}

function renderReport() {
  const prev = state.lastOutCase === state.caseState ? state.lastOut : null;
  let out;
  try {
    out = generateCase(state.templates, state.caseState);
    // After a form change, the changes accepted from proofreading follow it where their words allow:
    // those kept over the form's text, and the rewrites still open (docs/specs/proofreading.md).
    if (prev && carryPatches(state.caseState, prev, out)) out = generateCase(state.templates, state.caseState);
    if (prev) carryRewrites(prev, out);
  } catch (err) {
    nodes.blocks.replaceChildren(el('div', { class: 'block' }, el('pre', { text: `Generator error: ${err.message}` })));
    return;
  }
  state.lastOut = out;
  state.lastOutCase = state.caseState;
  const tagFor = (key) => ({ lis: 'from LIS', merged: '+ typed text', edited: 'edited' }[out.source?.[key]] || '');
  const biomarkerOnly = () => schemasInUse().every((s) => s.kind === 'biomarker');
  const issues = [...(out.issues || []), ...patchIssues(out)];
  // Checks collapse to their one-line count so the report starts at the top of the column; an issue that
  // names a field is clickable and focuses it. The open state is remembered between cases.
  const checksBox = issues.length ? el('details', { class: `checks ${issues.some((i) => i.level === 'error') ? 'has-error' : issues.some((i) => i.level === 'warn') ? 'has-warn' : 'info-only'}` },
    el('summary', {},
      el('div', { class: 'checks-head' }, el('h3', { text: 'Checks' }), el('span', { class: 'muted', text: [`${issues.filter((i) => i.level === 'error').length} to fix`, `${issues.filter((i) => i.level === 'warn').length} to review`, issues.some((i) => i.level === 'info') ? `${issues.filter((i) => i.level === 'info').length} for reference` : ''].filter(Boolean).join(' \u00b7 ') }))),
    el('ul', {}, ...issues.map((i) => el('li', {
      class: `issue ${i.level}${i.field ? ' jump' : ''}`,
      title: i.field ? 'Go to the field this refers to' : undefined,
      onclick: i.field ? () => focusFieldNode(nodes.panel.querySelector(`.field[data-field="${CSS.escape(i.field)}"]`) || nodes.macroPanel.querySelector(`.field[data-field="${CSS.escape(i.field)}"]`)) : undefined,
      text: `${state.caseState.parts.length > 1 && i.part ? `(${i.part}) ` : ''}${i.message}`
    })))) : null;
  if (checksBox) {
    checksBox.open = localStorage.getItem('signout.checks') !== 'closed';
    checksBox.addEventListener('toggle', () => localStorage.setItem('signout.checks', checksBox.open ? 'open' : 'closed'));
  }
  const auditMine = state.audit.caseState === state.caseState;
  const blockMine = state.blockCheck.caseState === state.caseState;
  const proofSections = reportSections(out);
  const proofRuleItems = ruleChecks(proofSections, { transatlantic: !loadEnforceBritish() });
  const readiness = computeReadiness({
    caseState: state.caseState,
    out,
    schemas: schemasInUse(),
    auditResult: auditMine ? state.audit.result : null,
    auditDismissed: auditMine ? state.audit.dismissed : new Set(),
    blockResult: blockMine ? state.blockCheck.result : null,
    blockDismissed: blockMine ? state.blockCheck.dismissed : new Set(),
    userEdited: userFormEditedCases.has(state.caseState),
    sections: proofSections,
    ruleItems: proofRuleItems
  });
  state.caseState.readiness = makeReadinessRecord(readiness);
  state.lastReadiness = readiness;
  if (state.caseState !== prevReadinessCase) {
    prevReadinessCase = state.caseState;
    prevReadinessScore = readiness.score;
  } else {
    if (prevReadinessScore !== null && prevReadinessScore < 100 && readiness.score === 100 && !readinessCelebrated.has(state.caseState)) {
      readinessCelebrated.add(state.caseState);
      celebrate(nodes.caseId, 'readiness');
    }
    prevReadinessScore = readiness.score;
  }
  renderCaseId();
  renderWishlistBadge(out);

  // Full-report Live Proofread Preview when #review-drawer is open and items are ticked
  const reviewItems = reviewDrawerState.open ? collectReviewItems(proofRuleItems) : { chatItems: [], ruleConverted: [], all: [] };
  const tickedItems = reviewDrawerState.open
    ? reviewItems.all.filter((it) => it.actionable && reviewDrawerState.tickedIds.has(it.id))
    : [];
  const livePreview = reviewDrawerState.open && reviewChatMod && tickedItems.length > 0
    ? reviewChatMod.computeLivePreview({ caseState: state.caseState, templates: state.templates, tickedItems, baseOut: out })
    : null;
  const previewOut = livePreview?.previewOut || out;

  const blocks = [
    ['specimens', 'Specimens', out.specimens],
    ['macro', 'Macroscopic description', out.macro],
    ['blockKey', 'Block key', out.blockKey],
    ['intraop', 'Intraoperative consultation', out.intraop],
    ['microscopy', out.microscopyHeading ? out.microscopyHeading.charAt(0) + out.microscopyHeading.slice(1).toLowerCase() : 'Microscopic examination', out.microscopy],
    ['molecular', 'Molecular findings', out.molecular],
    ['diagnosis', 'Diagnosis', out.diagnosis],
    ['comment', 'Comment', out.comment]
  ].filter(([key, , text]) => text || previewOut?.[key] || out.edited?.[key]
    || (key === 'microscopy' ? !biomarkerOnly() : key === 'molecular' ? biomarkerOnly() : ['specimens', 'diagnosis'].includes(key)));

  const proofViewData = proofView(out, { sections: proofSections, ruleItems: proofRuleItems });
  const compactBar = renderCompactReviewBar({ readiness, issues, out, proofViewData });
  const previewBanner = livePreview?.appliedCount ? renderPreviewBanner(livePreview, tickedItems) : null;
  const headerBoxes = reviewDrawerState.open
    ? [compactBar, previewBanner].filter(Boolean)
    : [compactBar, checksBox, renderLivingGuidelineBox()].filter(Boolean);
  const footerBoxes = [renderIhcBox(out)].filter(Boolean);

  nodes.blocks.replaceChildren(
    ...headerBoxes,
    ...blocks.map(([key, name, text]) => renderBlock(
      key,
      name,
      text,
      tagFor(key),
      out,
      prev ? diffLineIndices(prev[key], text) : null,
      livePreview
    )),
    ...footerBoxes
  );
  if (reviewDrawerState.open) {
    renderReviewDrawer({
      out,
      readiness,
      issues,
      proofSections,
      proofRuleItems,
      ruleConverted: reviewItems.ruleConverted,
      tickedItems
    });
  }
  const edits = Object.keys(state.caseState.edits || {}).length;
  nodes.revertAll.hidden = edits === 0;
  nodes.revertAll.textContent = `Revert ${edits === 1 ? 'edit' : `${edits} edits`}`;
  renderLisStatus(out);
  renderTabBadges(issues);
  renderColRails();
}

/** One report block: heading with tags, Copy and Edit / Revert; full-size live diff when previewing. */
function renderBlock(key, name, text, tag, out, changedIdx = null, livePreview = null) {
  const previewMode = reviewDrawerState.previewMode || 'tracked';
  const diffEntry = livePreview?.diffByBlock?.[key] || null;
  const previewActive = Boolean(diffEntry && previewMode !== 'original');
  const displayText = previewActive && previewMode === 'clean' ? (livePreview.previewOut?.[key] ?? text) : text;

  const h3 = el('h3', { text: name });
  if (tag) h3.append(' ', el('span', { class: `tag ${tag === 'edited' ? 'tag-edited' : ''}`, text: tag }));
  // Changes accepted from proofreading that no form field gives, kept over the form's text.
  const patched = !out.edited?.[key] && state.caseState.patches?.[key]?.length ? out.patched?.[key] : null;
  if (patched) {
    const n = patched.applied + patched.missed.length;
    h3.append(' ', el('span', { class: 'tag tag-proof', text: 'proofread changes', title: `${n === 1 ? 'A change' : `${n} changes`} accepted from proofreading, kept over the text the form gives. The block still follows the form.` }));
  }
  if (previewActive) {
    h3.append(' ', el('span', {
      class: 'tag tag-preview',
      text: previewMode === 'tracked' ? 'preview \u00b7 tracked' : 'preview \u00b7 clean'
    }));
  }
  const head = el('div', { class: 'block-head' }, h3);
  const body = el('div', { class: 'block-body' });
  const editing = state.editing === key;
  if (editing) {
    const ta = el('textarea', { class: 'input block-editor', 'aria-label': `Edit ${name.toLowerCase()}` });
    ta.value = text;
    const fit = () => { ta.style.height = 'auto'; ta.style.height = `${Math.max(72, ta.scrollHeight + 4)}px`; };
    ta.addEventListener('input', fit);
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelEdit(); }
      else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); commitEdit(key, ta.value); }
    });
    body.append(ta, el('div', { class: 'block-editor-bar' },
      el('span', { class: 'muted', text: 'Edited text prints verbatim and no longer follows the fields. Cmd/Ctrl+Enter to finish, Esc to cancel.' }),
      el('button', { type: 'button', class: 'btn ghost small', text: 'Cancel', onclick: cancelEdit }),
      el('button', { type: 'button', class: 'btn primary small', text: 'Done', onclick: () => commitEdit(key, ta.value) })));
    queueMicrotask(() => { fit(); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); });
    head.append(el('span', { class: 'block-actions' }));
  } else {
    const pre = el('pre', {});
    if (previewActive && previewMode === 'tracked') pre.append(renderDiffPre(diffEntry));
    else pre.append(renderBlockLines(displayText, previewActive ? null : changedIdx));
    body.append(pre);
    const actions = el('span', { class: 'block-actions' });
    if (out.edited?.[key]) actions.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Revert', title: 'Discard this edit and go back to the text generated from the fields', onclick: () => revertEdit(key) }));
    else if (patched) actions.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Revert', title: "Take out the proofreading changes kept over the form's text; the form stays as it is", onclick: () => revertPatches(key) }));
    if (out.edited?.[key]) h3.title = 'Edited by hand — this block no longer follows the fields. Revert to regenerate it.';
    actions.append(
      el('button', { type: 'button', class: 'btn ghost small', text: 'Edit', onclick: () => startEdit(key) }),
      el('button', { type: 'button', class: 'btn ghost small', text: 'Copy', onclick: () => doCopy(displayText, name) }));
    head.append(actions);
  }
  const focused = Boolean(reviewDrawerState.hoverSection && reviewDrawerState.hoverSection === key);
  return el('div', {
    class: `block${key === 'diagnosis' ? ' block-dx' : ''}${editing ? ' editing' : ''}${out.edited?.[key] ? ' edited' : ''}${previewActive ? ' is-preview-changed' : ''}${focused ? ' is-preview-focus' : ''}`,
    'data-block-key': key
  }, head, body);
}

// ---------- manual edits to the final report ----------
function startEdit(key) { state.editing = key; renderReport(); }
function cancelEdit() { state.editing = null; renderReport(); }

/** Store the edited block; identical to the generated text means no edit. */
function commitEdit(key, value) {
  state.editing = null;
  const generated = (state.lastOut?.generated?.[key] || '').trim();
  const text = (value || '').replace(/\s+$/, '');
  if (text.trim() === generated) delete state.caseState.edits?.[key];
  else { state.caseState.edits = state.caseState.edits || {}; state.caseState.edits[key] = text; }
  markDirty(); renderReport(); cacheCase(state.caseState);
}

function revertEdit(key) {
  if (state.caseState.edits) delete state.caseState.edits[key];
  state.editing = null;
  markDirty(); renderReport(); cacheCase(state.caseState);
  toast('Reverted to the generated text');
}

function revertAllEdits() {
  const n = Object.keys(state.caseState.edits || {}).length;
  if (!n) return;
  if (!window.confirm(`Discard ${n === 1 ? 'the manual edit' : `all ${n} manual edits`} and return to the generated text?`)) return;
  state.caseState.edits = {};
  state.editing = null;
  markDirty(); renderReport(); cacheCase(state.caseState);
  toast('All edits reverted');
}

/** Take out a block's proofreading changes kept over the form's text; the form's values stay. */
function revertPatches(key) {
  const n = state.caseState.patches?.[key]?.length || 0;
  if (!n) return;
  const name = blockLabel(key);
  if (!window.confirm(`Take out ${n === 1 ? 'the proofreading change' : `the ${n} proofreading changes`} kept over the form's text in ${name}? What was put into the form stays.`)) return;
  delete state.caseState.patches[key];
  markDirty(); renderReport(); cacheCase(state.caseState);
  toast(`${name} follows the form's text again`);
}

const blockLabel = (key) => sectionOf(key)?.label || { blockKey: 'Block key' }[key] || key;
const clipNote = (s, n = 48) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 3)}...` : t; };

/** Checks for proofreading changes that no longer fit the form's text, and so are left out. */
function patchIssues(out) {
  return Object.entries(out.patched || {}).filter(([key, p]) => p.missed.length && !out.edited?.[key]).map(([key, p]) => {
    const n = p.missed.length;
    const shown = p.missed.slice(0, 2).map((m) => `"${clipNote(m.find, 36)}" \u2192 "${clipNote(m.replace, 36)}"`).join('; ');
    return { level: 'warn', message: `${blockLabel(key)}: ${n === 1 ? 'a proofreading change no longer fits' : `${n} proofreading changes no longer fit`} the text the form now gives and ${n === 1 ? 'is' : 'are'} left out (${shown}). Edit the block, or Revert to drop ${n === 1 ? 'it' : 'them'}.` };
  });
}

// ---------- proofreading (src/proofread.js, src/hanslide.js, docs/specs/proofreading.md) ----------
// The rule checks are worked out whenever the report is shown, on every computer. PPLX 27B is asked
// through Han Slide only where Settings › Proofreading is on (the Mac that drafts; never the PC).
// Its record goes with the case, so the PC shows what was proofread and what has changed since.

/** The suggestions for the report on screen: { sections, record, items }. */
function proofView(out = state.lastOut, precomputed = null) {
  const sections = precomputed?.sections || reportSections(out || {});
  const rules = Array.isArray(precomputed?.ruleItems)
    ? precomputed.ruleItems
    : ruleChecks(sections, { transatlantic: !loadEnforceBritish() });
  const record = state.caseState?.proofread || null;
  return { sections, record, items: groupEditsAsRewrites(openItems(record, rules, sections), sections) };
}

const clock = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** The words of the case form's options, for telling a change of fact in a rewrite (memoised by template). */
let termsMemo = { key: '', terms: null };
function proofTerms() {
  const key = templatesInUse(state.caseState).join('+');
  if (termsMemo.key !== key) termsMemo = { key, terms: formTerms(schemasInUse()) };
  return termsMemo.terms;
}

/** A block's text as printed, as the proofreader read it. */
const printedText = (out, key) => String(out?.[key] ?? '').replace(/\s+$/, '');

/** A rewrite as tracked changes over the section's text now (memoised). */
const rewriteMemo = new Map();
function rewriteView(item, base) {
  const terms = proofTerms();
  const key = `${termsMemo.key}|${fingerprint(base)}|${fingerprint(item.text)}`;
  if (!rewriteMemo.has(key)) {
    if (rewriteMemo.size > 20) rewriteMemo.clear();
    rewriteMemo.set(key, rewriteChanges(base, item.text, terms));
  }
  return rewriteMemo.get(key);
}
/** The changes of a rewrite ticked to accept: at first each one but those that change a fact. */
function ticksFor(item, changes) {
  let t = state.proof.ticks.get(item.key);
  if (!t || t.length !== changes.length) { t = changes.map((c) => !c.flagged); state.proof.ticks.set(item.key, t); }
  return t;
}

/** A suggestion made in a block's text: the new text, or null where it no longer fits. */
function proofApply(item, text) {
  if (item.kind === 'rewrite') {
    if (!item.text || fingerprint(text) !== item.base) return null;
    const changes = rewriteView(item, text);
    const ticks = ticksFor(item, changes);
    if (!ticks.some(Boolean) || checkTicked(text, item.text, changes, ticks, proofTerms())) return null;
    return tickedText(text, changes, ticks);
  }
  if (item.kind === 'check') return item.suggestion === undefined ? null : applyEdit(text, { find: item.quote, replace: item.suggestion, all: item.all });
  return applyEdit(text, item);
}

/**
 * The rewrites still open, carried over a change of their section's text (a form change, an accepted
 * edit): each change made in the rewrite where its words are there once. One that cannot be is no
 * longer offered, as before.
 */
function carryRewrites(prev, out) {
  for (const item of state.caseState?.proofread?.items || []) {
    if (item.kind !== 'rewrite' || item.status !== 'open' || !item.text) continue;
    const before = printedText(prev, item.section); const after = printedText(out, item.section);
    if (before === after || fingerprint(before) !== item.base) continue;
    const t = carryText(before, after, item.text);
    if (t === null || t === after) continue;
    item.text = t;
    item.base = fingerprint(after);
    state.proof.ticks.delete(item.key);
  }
}

/** Which backend and display name the current case will use for AI proofreading. */
function proofTarget() {
  const vertex = loadVertexSettings();
  const kind = caseKindForAi();
  const useVertex = vertex.backend === 'vertex'
    || (vertex.backend === 'hybrid' && (kind === 'cancer resection' || kind === 'biomarker'));
  return useVertex
    ? { useVertex: true, kind, proxyUrl: vertex.proxyUrl, model: 'Gemini', via: 'Vertex AI' }
    : { useVertex: false, kind, proxyUrl: vertex.proxyUrl, model: MODEL_NAME, via: 'Han Slide on this computer' };
}

/** True when Proofreading and Staging audit run together in one unified panel (Build 2b). */
function isUnifiedReview() {
  return loadProofSettings().on && proofTarget().useVertex && isAuditEligible(schemasInUse(), state.caseState);
}

/** Deterministic multi-part reconciliation box under Checks (always active, independent of AI toggle). */
function renderReconcileBox(out) {
  const items = out?.reconciliation?.items || [];
  const canUndo = state.reconcileUndo?.caseState === state.caseState;
  if (!items.length && !canUndo) return null;
  const pending = items.filter((it) => it.status === 'needs-sync');
  const summary = pending.length ? `${pending.length} to sync` : 'synced';
  const cls = `checks proof ${pending.length ? 'has-warn' : 'info-only'}`;
  const box = el('details', { class: cls },
    el('summary', {}, el('div', { class: 'checks-head' }, el('h3', { text: 'Multi-part reconciliation' }), el('span', { class: 'muted', text: summary }))));
  if (items.length) {
    const list = el('ul', { class: 'proof-list' });
    for (const it of items) {
      const row = el('li', { class: 'proof-item' },
        el('span', { class: 'proof-kind', text: `${it.status === 'needs-sync' ? 'Needs sync' : 'Synced'} \u00b7 Part ${it.primaryLabel}` }),
        el('span', { class: 'proof-text' }, el('strong', { text: it.summary }), it.detail ? ` — ${it.detail}` : ''));
      if (it.patch) {
        row.append(el('span', { class: 'proof-act' },
          el('button', { type: 'button', class: 'btn small primary', text: `Sync to Part ${it.primaryLabel}`, onclick: () => applyReconcilePatch(it) })));
      }
      list.append(row);
    }
    box.append(list);
  }
  if (canUndo) {
    box.append(el('div', { class: 'proof-bar' },
      el('button', { type: 'button', class: 'btn ghost small', text: 'Undo last sync', onclick: () => undoReconcileSync() })));
  }
  box.open = pending.length > 0;
  return box;
}

function applyReconcilePatch(item) {
  const cs = state.caseState;
  const patch = item?.patch;
  if (!cs || !patch || !cs.parts[patch.partIndex]) return;
  const beforeGen = state.lastOut?.generated || generateCase(state.templates, cs).generated;
  const prevEdits = cs.edits ? { ...cs.edits } : {};
  const target = cs.parts[patch.partIndex];
  const prev = {};
  for (const [k, v] of Object.entries(patch.fields || {})) {
    const cur = target.values[k];
    prev[k] = Array.isArray(cur) ? [...cur] : cur;
    target.values[k] = Array.isArray(v) ? [...v] : v;
  }
  const afterOut = generateCase(state.templates, cs);
  const splice = spliceEditedBlocks(cs.edits, beforeGen, afterOut.generated);
  if (splice.updated.length) cs.edits = splice.edits;
  state.reconcileUndo = { caseState: cs, partIndex: patch.partIndex, prev, prevEdits };
  markDirty();
  cacheCase(cs);
  render();
  const label = item.kind === 'deposit' ? 'peritoneal findings' : item.kind === 'margin' ? 'separate margins' : 'satellite nodes';
  const editNote = splice.skipped.length ? ` (${splice.skipped.join(', ')} has manual edits on that line — review or run Proofread & audit)` : splice.updated.length ? ` and updated edited ${splice.updated.join(', ')}` : '';
  toast(`Synced ${label} into (${item.primaryLabel})${editNote}`);
}

function undoReconcileSync() {
  const u = state.reconcileUndo;
  const cs = state.caseState;
  if (!u || u.caseState !== cs || !cs?.parts[u.partIndex]) return;
  const target = cs.parts[u.partIndex];
  for (const [k, v] of Object.entries(u.prev)) {
    if (v === undefined) delete target.values[k];
    else target.values[k] = v;
  }
  if (u.prevEdits) cs.edits = { ...u.prevEdits };
  state.reconcileUndo = null;
  markDirty();
  cacheCase(cs);
  render();
  toast('Reconciliation sync undone');
}

/** The Proofreading (or unified Proofreading & audit) box under Checks, or null when nothing to show. */
function renderProofBox(out, precomputed = null) {
  const on = aiEnabled();
  const unified = isUnifiedReview();
  const { sections, record, items } = proofView(out, precomputed);
  const mine = state.proof.caseState === state.caseState;
  const busy = state.proof.busy && mine;
  const error = mine ? state.proof.error : '';
  const note = state.proof.note?.caseState === state.caseState ? state.proof.note : null;

  const auditMine = state.audit.caseState === state.caseState;
  const auditBusy = unified && state.audit.busy && auditMine;
  const auditError = unified && auditMine ? state.audit.error : '';
  const auditResult = unified && auditMine ? state.audit.result : null;
  const auditNote = unified && auditMine ? state.audit.note : '';
  const auditUndo = unified && auditMine ? state.audit.undo : null;
  const auditOpen = auditResult ? (auditResult.findings || []).filter((f) => !state.audit.dismissed.has(f.key)) : [];
  const nAuditCrit = auditOpen.filter((f) => f.severity === 'critical').length;
  const nAuditWarn = auditOpen.filter((f) => f.severity === 'warn').length;
  const nAuditInfo = auditOpen.length - nAuditCrit - nAuditWarn;

  if (!on && !items.length && !record?.at && !error && !note) return null;
  const target = (busy && state.proof.target) || proofTarget();
  const rewrites = items.filter((i) => i.kind === 'rewrite');
  const flagged = items.filter((i) => i.kind === 'check' && i.suggestion !== undefined);
  const edits = items.filter((i) => i.kind !== 'check' && i.kind !== 'rewrite');
  const looks = items.length - edits.length - flagged.length - rewrites.length;
  const count = [
    nAuditCrit ? `${nAuditCrit} critical` : '',
    nAuditWarn ? `${nAuditWarn} audit` : '',
    nAuditInfo ? `${nAuditInfo} note${nAuditInfo === 1 ? '' : 's'}` : '',
    edits.length ? `${edits.length} to accept` : '',
    flagged.length ? `${flagged.length} flagged` : '',
    rewrites.length ? `${rewrites.length} rewrite${rewrites.length === 1 ? '' : 's'}` : '',
    looks ? `${looks} to look at` : '',
    (error && !auditError) || (!error && auditError) ? 'partial error' : ''
  ].filter(Boolean).join(' \u00b7 ');
  const anyBusy = busy || auditBusy;
  const anyError = !!(error || auditError);
  const hasItems = items.length > 0 || auditOpen.length > 0;
  const summary = busy && auditBusy ? 'Auditing (Neon HIGH) & proofreading\u2026'
    : auditBusy ? 'Gemini 4 Neon is auditing\u2026'
      : busy ? `${target.model} is reading the report\u2026`
        : (error && (!unified || auditError)) ? 'did not run'
          : count || ((record?.at || auditResult) ? 'nothing open' : on ? (unified ? 'ready to proofread & audit' : 'not proofread yet') : 'nothing found');
  const cls = `checks proof ${anyError || nAuditCrit ? 'has-error' : nAuditWarn ? 'has-warn' : hasItems ? '' : 'info-only'}`;
  const box = el('details', { class: cls },
    el('summary', {}, el('div', { class: 'checks-head' }, el('h3', { text: unified ? 'Proofreading & audit' : 'Proofreading' }), el('span', { class: 'muted', text: summary }))));
  if (unified) {
    if (busy && auditBusy) {
      box.append(el('p', { class: 'proof-line', text: `Running Staging audit (Neon HIGH) and Proofreading (Neon MEDIUM) in parallel since ${clock(Math.min(state.proof.startedAt || Date.now(), state.audit.startedAt || Date.now()))}. You can keep working.` }));
    } else if (auditBusy) {
      box.append(el('p', { class: 'proof-line', text: `Staging audit (Neon HIGH) running since ${clock(state.audit.startedAt)}.${record?.at ? ` ${recordSummary(record, sections)}` : ' You can keep working.'}` }));
    } else if (busy) {
      box.append(el('p', { class: 'proof-line', text: `Proofreading running since ${clock(state.proof.startedAt)}.${auditResult ? ` Staging audit: ${auditResult.summary} (${auditResult.model || 'gemini-4-neon'} HIGH, ${auditResult.seconds || 0}s)` : ' You can keep working.'}` }));
    } else if (auditResult || record?.at) {
      if (auditResult) {
        const stale = auditChangedSections(state.caseState?.audit, sections);
        const staleNote = stale.length ? ` — changed since audit: ${stale.join(', ')}` : '';
        box.append(el('p', { class: 'proof-line', text: `Staging audit: ${auditResult.summary} (${auditResult.model || 'gemini-4-neon'} HIGH, ${auditResult.seconds || 0}s)${staleNote}` }));
      }
      if (record?.at) box.append(el('p', { class: 'proof-line', text: recordSummary(record, sections) }));
    } else {
      box.append(el('p', { class: 'proof-line', text: autoProofreadOn() ? 'Runs Staging audit (Neon HIGH) and Proofreading (Neon MEDIUM) in parallel. Marking Ready auto-runs proofreading only.' : 'Runs Staging audit (Neon HIGH) and Proofreading (Neon MEDIUM) in parallel.' }));
    }
  } else {
    const line = busy ? `Asked ${target.model} through ${target.via} at ${clock(state.proof.startedAt)}. You can keep working.`
      : record?.at ? recordSummary(record, sections)
        : on ? (autoProofreadOn() ? `Not proofread by ${target.model} yet: it runs when the case is marked Ready, or press Proofread.` : `Not proofread by ${target.model} yet: press Proofread to run.`)
          : 'Rule checks only. Turn on Settings › AI assistants to enable AI proofreading, audit, and drafting.';
    box.append(el('p', { class: 'proof-line', text: line }));
  }
  if (auditError) box.append(el('p', { class: 'proof-error', role: 'alert', text: `Staging audit: ${auditError}` }));
  if (error) box.append(el('p', { class: 'proof-error', role: 'alert', text: unified ? `Proofreading: ${error}` : error }));
  if (auditNote) {
    box.append(el('div', { class: 'proof-note', role: 'status' }, el('p', { text: auditNote }),
      el('button', { type: 'button', class: 'btn ghost small', text: 'OK', onclick: () => { state.audit.note = ''; renderReport(); } })));
  }
  if (note) {
    box.append(el('div', { class: 'proof-note', role: 'status' }, ...note.lines.map((l) => el('p', { text: l })),
      el('button', { type: 'button', class: 'btn ghost small', text: 'OK', title: 'Hide this note', onclick: () => { state.proof.note = null; renderReport(); } })));
  }
  const modelTag = (record?.by ? String(record.by).split(' via ')[0] : '') || target.model;
  if (hasItems) {
    const divider = auditOpen.length && items.length ? [el('li', { class: 'proof-divider', role: 'presentation', text: 'Proofreading' })] : [];
    box.append(el('ul', { class: 'proof-list' },
      ...auditOpen.map((f) => auditRow(f, out)),
      ...divider,
      ...items.map((i) => proofRow(i, out, modelTag))));
  }
  const bar = el('div', { class: 'proof-bar' });
  const ruleCount = loadAiRules().length;
  if (edits.length > 1) bar.append(el('button', { type: 'button', class: 'btn ghost small', text: `Accept all ${edits.length}`, title: 'The spelling, grammar and house-style edits; flagged changes and rewrites are accepted one by one', onclick: () => acceptProof(edits) }));
  if (unified) {
    bar.append(el('button', { type: 'button', class: 'btn small ai-btn', text: anyBusy ? 'Proofreading & auditing\u2026' : (record?.at || auditResult) ? 'Re-run proofread & audit' : 'Proofread & audit', disabled: anyBusy, onclick: () => runProofread({ withAudit: true }) }));
  } else if (on) {
    bar.append(el('button', { type: 'button', class: 'btn small ai-btn', text: busy ? 'Proofreading\u2026' : record?.at ? 'Proofread again' : 'Proofread', disabled: busy, onclick: () => runProofread() }));
  }
  if (auditUndo) bar.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Undo last fix', onclick: () => undoAuditFix() }));
  if (on) bar.append(el('button', { type: 'button', class: 'btn ghost small', text: ruleCount ? `+ Rule (${ruleCount})` : '+ Rule', title: 'Add a personal AI preference rule (applied to all AI workflows)', onclick: () => promptAddAiRule() }));
  if (bar.childElementCount) box.append(bar);
  const proofStored = localStorage.getItem('signout.proof');
  box.open = proofStored ? proofStored === 'open' : (anyBusy || anyError || hasItems || !!note || !!auditNote || !!auditResult);
  box.addEventListener('toggle', () => localStorage.setItem('signout.proof', box.open ? 'open' : 'closed'));
  return box;
}

/** One suggestion: what it is and where, the change or the text to look at, Accept and Dismiss. */
function proofRow(item, out, modelTag = MODEL_NAME) {
  const where = sectionOf(item.section)?.label || item.section;
  const flagged = item.kind === 'check' && item.suggestion !== undefined;
  const kind = flagged ? PROOF_KIND.flagged
    : item.kind === 'rewrite' && item.kinds?.length
      ? `${PROOF_KIND.rewrite} (${item.kinds.map((k) => PROOF_KIND[k] || k).join(', ')})`
      : PROOF_KIND[item.kind] || item.kind;
  const head = el('span', { class: 'proof-kind', text: `${kind} \u00b7 ${where}${item.source === 'model' ? ` \u00b7 ${modelTag.split(' ').join('\u00a0')}` : ''}` });
  if (item.kind === 'rewrite') return rewriteRow(item, head, printedText(out, item.section), modelTag);
  const body = el('span', { class: 'proof-text' });
  const change = (find, replace) => {
    body.append(el('del', { text: find }), ' \u2192 ', replace ? el('ins', { text: replace }) : el('span', { class: 'muted', text: '(removed)' }));
    if (item.all) body.append(el('span', { class: 'muted', text: ' (each time)' }));
  };
  if (flagged) {
    change(item.quote, item.suggestion);
    body.append(` \u2014 ${item.why}`);
    const facts = factChange(item.quote, item.suggestion, proofTerms());
    if (facts) body.append(' ', el('span', { class: 'proof-fact', text: facts }));
  } else if (item.kind === 'check') {
    body.append(el('q', { text: item.quote }), ` ${item.why}`);
  } else {
    change(item.find, item.replace);
    if (item.why) body.append(` \u2014 ${item.why}`);
  }
  const actions = el('span', { class: 'proof-actions' });
  if (item.kind !== 'check') actions.append(el('button', { type: 'button', class: 'btn small', text: 'Accept', onclick: () => acceptProof([item]) }));
  else if (flagged && proofApply(item, printedText(out, item.section)) !== null) {
    actions.append(el('button', { type: 'button', class: 'btn small', text: 'Accept change', title: 'Make this change; it goes into the form where a field gives the text', onclick: () => acceptProof([item]) }));
  }
  const fKey = `proof:${item.key}`;
  const suggestedRule = item.why ? `Do not flag: ${item.why}` : '';
  if (item.source === 'model') actions.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Flag', title: 'Flag bad AI suggestion or save a personal rule', onclick: () => { aiFlag.key = aiFlag.key === fKey ? '' : fKey; renderReport(); } }));
  actions.append(el('button', { type: 'button', class: 'btn ghost small', text: '+ Rule', title: 'Save a personal AI preference rule', onclick: () => promptAddAiRule(suggestedRule) }));
  actions.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Dismiss', onclick: () => dismissProof(item) }));
  const picker = item.source === 'model' ? flagPickerRow({ workflow: 'proofread', key: fKey, model: modelTag, tag: item.kind, suggestedRule }) : null;
  return el('li', { class: `proof-item ${flagged ? 'flag' : item.kind === 'check' ? 'look' : 'edit'}` }, head, body, actions, picker);
}

/**
 * A rewrite as tracked changes over the whole section, with a toggle to preview the clean
 * rewritten segment. Each change ticks or unticks on a click (or Enter or Space); one that changes
 * a fact is marked with what it changes and starts unticked.
 */
function rewriteRow(item, head, base, modelTag = MODEL_NAME) {
  const changes = rewriteView(item, base);
  const ticks = ticksFor(item, changes);
  const terms = proofTerms();
  const warn = el('p', { class: 'proof-warn', role: 'status', hidden: true });
  const accept = el('button', { type: 'button', class: 'btn small', onclick: () => acceptProof([item]) });
  const mode = state.proof.previewMode.get(item.key) || 'diff';
  const view = el('div', { class: `proof-rewrite${mode === 'clean' ? ' clean' : ''}` });
  const cleanPre = el('div', { class: 'proof-rewrite-clean', hidden: mode !== 'clean' });
  const diffSpan = el('div', { class: 'proof-rewrite-diff', hidden: mode === 'clean' });
  const toggleBtn = el('button', {
    type: 'button', class: 'btn ghost small',
    text: mode === 'clean' ? 'Tracked changes' : 'Clean preview',
    title: 'Switch between tracked changes and the clean rewritten segment preview'
  });
  const update = () => {
    const k = ticks.filter(Boolean).length;
    accept.textContent = k === changes.length ? `Accept all (${k})` : `Accept ticked (${k} of ${changes.length})`;
    const w = k ? checkTicked(base, item.text, changes, ticks, terms) : null;
    warn.textContent = w || '';
    warn.hidden = !w;
    accept.disabled = !k || !!w;
    cleanPre.textContent = tickedText(base, changes, ticks);
  };
  let last = 0;
  changes.forEach((c, i) => {
    if (c.from > last) diffSpan.append(base.slice(last, c.from));
    const btn = el('span', { class: `chg${c.flagged ? ' flagged' : ''}${ticks[i] ? '' : ' off'}`, role: 'button', tabindex: '0', 'aria-pressed': String(ticks[i]),
      title: `${c.flagged ? `Changes a fact (${c.facts}). ` : ''}Click to ${ticks[i] ? 'untick' : 'tick'} this change` });
    if (c.old) btn.append(el('del', { text: c.old }));
    if (c.text) btn.append(el('ins', { text: c.text }));
    if (c.flagged) btn.append(el('span', { class: 'chg-fact', text: c.facts }));
    const toggle = () => {
      ticks[i] = !ticks[i];
      btn.classList.toggle('off', !ticks[i]);
      btn.setAttribute('aria-pressed', String(ticks[i]));
      btn.title = `${c.flagged ? `Changes a fact (${c.facts}). ` : ''}Click to ${ticks[i] ? 'untick' : 'tick'} this change`;
      update();
    };
    btn.addEventListener('click', toggle);
    btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
    diffSpan.append(btn);
    last = c.to;
  });
  if (last < base.length) diffSpan.append(base.slice(last));
  view.append(diffSpan, cleanPre);
  toggleBtn.addEventListener('click', () => {
    const next = (state.proof.previewMode.get(item.key) || 'diff') === 'clean' ? 'diff' : 'clean';
    state.proof.previewMode.set(item.key, next);
    view.classList.toggle('clean', next === 'clean');
    diffSpan.hidden = next === 'clean';
    cleanPre.hidden = next !== 'clean';
    toggleBtn.textContent = next === 'clean' ? 'Tracked changes' : 'Clean preview';
  });
  update();
  const nFlagged = changes.filter((c) => c.flagged).length;
  const body = el('span', { class: 'proof-text' }, item.why ? `${item.why} ` : '',
    el('span', { class: 'muted', text: `${changes.length} change${changes.length === 1 ? '' : 's'}${nFlagged ? `; ${nFlagged} that change${nFlagged === 1 ? 's' : ''} a fact, left unticked` : ''}. Click a change to tick or untick it.` }));
  const fKey = `proof:${item.key}`;
  const suggestedRule = item.why ? `For ${sectionOf(item.section)?.label || item.section}: ${item.why}` : '';
  const actions = el('span', { class: 'proof-actions' },
    accept,
    toggleBtn,
    item.source === 'model' ? el('button', { type: 'button', class: 'btn ghost small', text: 'Flag', title: 'Flag bad AI suggestion or save a personal rule', onclick: () => { aiFlag.key = aiFlag.key === fKey ? '' : fKey; renderReport(); } }) : null,
    el('button', { type: 'button', class: 'btn ghost small', text: '+ Rule', title: 'Save a personal AI preference rule', onclick: () => promptAddAiRule(suggestedRule) }),
    el('button', { type: 'button', class: 'btn ghost small', text: 'Dismiss', onclick: () => dismissProof(item) }));
  const picker = item.source === 'model' ? flagPickerRow({ workflow: 'proofread', key: fKey, model: modelTag, tag: item.kind, suggestedRule }) : null;
  return el('li', { class: 'proof-item rewrite' }, head, body, view, warn, actions, picker);
}

// What a field change put into the form, for the note.
const KEEP_KEYS = new Set(['proofread', 'edits', 'drive']);
function describeChange(c) {
  if (c.typed) {
    const p = patchFor(String(c.from ?? ''), String(c.value ?? ''));
    return p ? `${c.label}: "${clipNote(p.find) || '(blank)'}" \u2192 "${clipNote(p.replace) || '(blank)'}"` : '';
  }
  return `${c.label}: ${showValue(c.from)} \u2192 ${showValue(c.to)}`;
}
function noteFor(label, r) {
  const lines = [];
  const changes = r.changes.map(describeChange).filter(Boolean);
  if (changes.length) lines.push(`Into the form (${label}): ${changes.join('; ')}.`);
  if (r.knockOn.length) lines.push(`The form also changed ${label}: ${r.knockOn.map((k) => `${k.old ? `"${clipNote(k.old)}"` : '(new)'} \u2192 ${k.text ? `"${clipNote(k.text)}"` : '(removed)'}`).join('; ')}.`);
  if (r.also.length) lines.push(`The form change also altered: ${r.also.map(blockLabel).join(', ')}.`);
  if (r.patches.length) lines.push(`${label}: ${r.patches.length === 1 ? 'one change' : `${r.patches.length} changes`} no field gives, kept over the form's wording (Revert in the block takes ${r.patches.length === 1 ? 'it' : 'them'} out).`);
  return lines;
}

/**
 * Accept suggestions, block by block. Each block is made to read as accepted through the form where
 * it can be: a typed text, a number, a choice or a tick is changed as typing it would, so the report
 * keeps following the form (src/writeback.js). What no field gives is kept as a proofreading change
 * over the form's text. A block edited by hand stays an edit; a block that cannot be made to read so
 * becomes one. A block unchanged since it was proofread keeps counting as proofread.
 */
function acceptProof(items) {
  const cs = state.caseState;
  if (!state.lastOut || !cs) return;
  const record = cs.proofread;
  const lines = []; const done = []; const nowEdited = []; const hashes = [];
  let intoForm = false;
  const macroBefore = cs.meta?.macro;
  for (const key of PROOF_SECTIONS.map((s) => s.key).filter((k) => items.some((i) => i.section === k))) {
    const out = generateCase(state.templates, cs);
    const before = printedText(out, key);
    let next = before;
    const took = [];
    for (const item of items.filter((i) => i.section === key)) {
      const t = proofApply(item, next);
      if (t === null) continue;
      next = t;
      took.push(item);
    }
    if (!took.length) continue;
    done.push(...took);
    for (const item of took) {
      const targets = item.combined?.length ? item.combined : [item];
      for (const sub of targets) {
        const own = sub.source === 'model' ? record?.items?.find((i) => i.key === sub.key) : null;
        if (!own) continue;
        own.status = 'accepted';
        if (own.kind === 'rewrite') { delete own.text; state.proof.ticks.delete(own.key); state.proof.previewMode.delete(own.key); } // kept small: the case goes in one Sheet cell
      }
      if (item.kind === 'rewrite') { state.proof.ticks.delete(item.key); state.proof.previewMode.delete(item.key); }
    }
    if (next === before) continue;
    if (record?.hashes?.[key] && record.hashes[key] === fingerprint(before)) hashes.push(key);
    const label = blockLabel(key);
    cs.edits = cs.edits || {};
    if (out.edited?.[key]) {
      if (next.trim() === blockText(out, key).trim()) delete cs.edits[key]; else cs.edits[key] = next;
      continue;
    }
    const r = writeBack(state.templates, cs, key, next);
    if (r) {
      for (const k of Object.keys(r.caseState)) if (!KEEP_KEYS.has(k) && JSON.stringify(r.caseState[k]) !== JSON.stringify(cs[k])) cs[k] = r.caseState[k];
      if (r.changes.length) intoForm = true;
      lines.push(...noteFor(label, r));
    } else {
      cs.edits[key] = next;
      nowEdited.push(label);
      lines.push(`${label}: could not be put into the form, so it now prints as edited text (Revert goes back).`);
    }
  }
  if (!done.length) { renderReport(); toast('The text has changed since; nothing accepted'); return; }
  if (cs.meta?.macro !== macroBefore) applyMacro();
  state.proof.note = lines.length ? { caseState: cs, lines } : null;
  state.editing = null;
  markDirty();
  render();
  if (hashes.length) {
    const now = reportSections(state.lastOut);
    for (const key of hashes) record.hashes[key] = fingerprint(now.find((s) => s.key === key)?.text ?? '');
    renderReport();
  }
  recordAiEvent({ workflow: 'proofread', action: 'accepted', templateId: activeTemplateId(), count: done.length });
  cacheCase(cs);
  const what = done.length === 1 ? 'Accepted' : `Accepted ${done.length} changes`;
  toast(nowEdited.length ? `${what}. ${nowEdited.join(', ')} now print${nowEdited.length === 1 ? 's' : ''} as edited text (Revert goes back)` : intoForm ? `${what} into the form` : what);
}

/** Dismiss a suggestion: it stays dismissed when it is suggested again. */
function dismissProof(item) {
  const cs = state.caseState;
  const record = cs.proofread || (cs.proofread = { v: 2, dismissed: [] });
  const targets = item.combined?.length ? item.combined : [item];
  for (const sub of targets) {
    const own = sub.source === 'model' ? (record.items || []).find((i) => i.key === sub.key) : null;
    if (own) {
      own.status = 'dismissed';
      if (own.kind === 'rewrite') { delete own.text; state.proof.ticks.delete(own.key); state.proof.previewMode.delete(own.key); }
    } else record.dismissed = [...new Set([...(record.dismissed || []), sub.key])];
    if (sub.source === 'model') recordAiEvent({ workflow: 'proofread', action: 'dismissed', templateId: activeTemplateId(), tag: sub.kind });
  }
  if (item.kind === 'rewrite') { state.proof.ticks.delete(item.key); state.proof.previewMode.delete(item.key); }
  markDirty(); renderReport(); cacheCase(cs);
}

/** On Ready, and on Save while Ready: proofread when the report has not been, or has changed since. */
function proofreadIfChanged() {
  const cs = state.caseState;
  if (!cs || cs.meta?.status !== 'ready' || !aiEnabled() || !autoProofreadOn()) return;
  if (cs.proofread?.at && !changedSince(cs.proofread, reportSections(state.lastOut || {})).length) return;
  runProofread({ auto: true });
}

/** Highest-complexity template kind in the current case, used to route Vertex AI tiers. */
function caseKindForAi() {
  const kinds = schemasInUse().map((s) => String(s?.kind || '').toLowerCase());
  if (kinds.some((k) => k.includes('cancer'))) return 'cancer resection';
  if (kinds.some((k) => k.includes('biomarker'))) return 'biomarker';
  return kinds[0] || 'biopsy';
}

/** Ask Han Slide or Vertex AI to proofread the report on screen; optionally runs Staging audit in parallel (Build 2b). */
async function runProofread({ auto = false, withAudit = false } = {}) {
  const settings = loadProofSettings();
  const cs = state.caseState;
  if (!settings.on || !cs || !state.lastOut) return;
  const target = proofTarget();
  const runAuditToo = withAudit && !auto && target.useVertex && isAuditEligible(schemasInUse(), cs);
  if (state.proof.busy || (runAuditToo && state.audit.busy)) {
    if (!auto) toast(state.proof.caseState === cs ? 'Proofreading & audit already running' : 'Proofreading is still running on the previous case; try again in a minute');
    return;
  }
  const sections = reportSections(state.lastOut);
  if (!sections.length) { if (!auto) toast('Nothing in the report to proofread yet'); return; }
  const question = buildPrompt(sections, cs.meta?.clinical || '');
  if (question.error) {
    state.proof = { ...state.proof, busy: false, error: question.error, caseState: cs, note: null, target };
    renderReport();
    return;
  }
  const { useVertex, kind, proxyUrl } = target;
  let sharedToken = '';
  if (useVertex) {
    sharedToken = await getToken(state.config, { interactive: false }).catch(() => '');
    if (!sharedToken) {
      const msg = 'Sign in to Google first to use Vertex AI proofreading.';
      state.proof = { ...state.proof, busy: false, error: msg, caseState: cs, note: null, target };
      renderReport();
      if (!auto) toast(msg);
      return;
    }
  }
  state.proof = { ...state.proof, busy: true, error: '', caseState: cs, startedAt: Date.now(), note: null, target };
  renderReport();

  let record = null;
  let label = target.model;
  const proofTask = (async () => {
    try {
      let answer;
      if (useVertex) {
        answer = await vertexProofread({ ...question, prompt: withProofRules(question.prompt), system: VERTEX_PROOFREAD_SYSTEM_PROMPT, kind, proxyUrl, token: sharedToken });
        label = answer.model || 'Vertex AI';
      } else {
        answer = await hanSlideProofread({ ...question, prompt: withProofRules(question.prompt), code: settings.code });
      }
      if (state.caseState === cs) {
        const parsed = parseReply(answer.text);
        if (!parsed.readable) throw new Error(`${label}'s answer could not be read; try Proofread again.`);
        const by = useVertex
          ? `${answer.model || 'Gemini'} via Vertex AI${answer.thinkingLevel ? ` (${answer.thinkingLevel})` : ''}`
          : `${answer.model || MODEL_NAME} via Han Slide${answer.version ? ` ${answer.version}` : ''}`;
        record = newRecord({ ...vetReply(parsed, sections), sections, by, seconds: answer.seconds, previous: cs.proofread });
        cs.proofread = record;
        recordAiEvent({ workflow: 'proofread', action: 'run', templateId: activeTemplateId(), model: label, seconds: answer.seconds || 0, count: (record.items || []).length });
      }
    } catch (err) {
      if (state.caseState === cs) state.proof.error = err.message || 'Proofreading failed.';
    } finally {
      if (state.proof.caseState === cs) state.proof.busy = false;
      if (state.caseState === cs) renderReport();
    }
  })();

  let auditOutcome = null;
  if (runAuditToo) {
    const [, auditSettled] = await Promise.allSettled([proofTask, runStagingAudit({ quiet: true, token: sharedToken })]);
    auditOutcome = auditSettled.status === 'fulfilled' ? auditSettled.value : { ok: false, count: 0 };
  } else {
    await proofTask;
  }

  if (state.caseState !== cs) return; // another case is open now; the answer was not for it
  renderReport();
  if (runAuditToo) {
    const pOpen = record ? openItems(record, [], reportSections(state.lastOut)).length : 0;
    const aOk = !!auditOutcome?.ok;
    const aCount = auditOutcome?.count || 0;
    if (record && aOk) {
      toast(aCount || pOpen
        ? `Audit: ${aCount} item${aCount === 1 ? '' : 's'} \u00b7 Proofreading: ${pOpen} suggestion${pOpen === 1 ? '' : 's'}`
        : 'Proofread & audit: no issues found');
    } else if (record || aOk) {
      toast(aOk ? `Staging audit done (${aCount}); proofreading failed` : `Proofreading done (${pOpen}); staging audit failed`);
    } else {
      toast('Proofread & audit did not run; see panel');
    }
    if (record) await keepProofRecord();
    return;
  }
  if (!record) { if (auto) toast('Proofreading did not run; see Proofreading'); return; }
  const open = openItems(record, [], reportSections(state.lastOut)).length;
  toast(open ? `${label}: ${open} suggestion${open === 1 ? '' : 's'} in Proofreading` : `${label} found nothing to change`);
  await keepProofRecord();
}

/**
 * The record goes with the case. A case saved to Drive and unchanged since is saved again quietly;
 * otherwise the case is marked as changed and the record goes with the next save.
 */
async function keepProofRecord() {
  cacheCase(state.caseState);
  const inDrive = !state.dirty && !!state.caseState.drive?.savedAt;
  if (inDrive && isSignedIn() && !state.saving && !saveWarnings().length && await doSave({ quiet: true })) return;
  markDirty();
}

/** Settings › Proofreading › Test: check the selected backend (Han Slide, Vertex AI, or both). */
async function testHanSlide() {
  const line = $('#cfg-proofStatus');
  if (!$('#cfg-proofOn').checked) { line.textContent = 'Tick the box first: this computer contacts the proofreader only when enabled.'; return; }
  const backend = $('#cfg-proofBackend')?.value || 'hanslide';
  const proxyUrl = $('#cfg-proofProxyUrl')?.value;
  if (backend === 'hanslide') {
    line.textContent = 'Asking Han Slide\u2026';
    try {
      const codeVal = normaliseCode($('#cfg-proofCode').value);
      const st = await hanSlideStatus({ code: codeVal });
      state.bridge.status = st;
      state.bridge.checkedAt = Date.now();
      state.bridge.testedCode = codeVal;
      line.textContent = describeStatus(st);
      if (isBridgeV2(st)) syncBridgeForCase({ forceStatus: false, fetchCompleteness: true });
    } catch (err) { line.textContent = err.message; }
    return;
  }
  const testVertex = async () => {
    const token = await getToken(state.config, { interactive: false }).catch(() => '');
    if (!token) throw new Error('Sign in to Google first to test Vertex AI.');
    return describeVertexStatus(await vertexStatus({ proxyUrl, token }));
  };
  if (backend === 'vertex') {
    line.textContent = 'Asking Vertex AI proxy\u2026';
    try { line.textContent = await testVertex(); } catch (err) { line.textContent = err.message; }
    return;
  }
  line.textContent = 'Testing Han Slide and Vertex AI proxy\u2026';
  const codeVal = normaliseCode($('#cfg-proofCode').value);
  const [hs, vx] = await Promise.allSettled([
    hanSlideStatus({ code: codeVal }).then((st) => {
      state.bridge.status = st;
      state.bridge.checkedAt = Date.now();
      state.bridge.testedCode = codeVal;
      if (isBridgeV2(st)) syncBridgeForCase({ forceStatus: false, fetchCompleteness: true });
      return describeStatus(st);
    }),
    testVertex()
  ]);
  const fmt = (r) => (r.status === 'fulfilled' ? r.value : r.reason?.message || 'failed');
  line.textContent = `Han Slide: ${fmt(hs)} | Vertex AI: ${fmt(vx)}`;
}

// ---------- Han Bridge v2: Part Focus Sync, Calibrated Score Transfer, Completeness, Wish-List, Send Pearl & Exam Practice ----------

function bridgeConfig() {
  const ps = loadProofSettings();
  return { on: ps.on && !!ps.code && loadBridgeSync() && !state.practice?.active, code: ps.code };
}

async function ensureBridgeStatus(force = false) {
  const cfg = bridgeConfig();
  if (!cfg.on) return null;
  if (!force && state.bridge.status && state.bridge.testedCode === cfg.code && Date.now() - state.bridge.checkedAt < 30000) {
    return state.bridge.status;
  }
  try {
    const st = await hanSlideStatus({ code: cfg.code });
    state.bridge.status = st;
    state.bridge.checkedAt = Date.now();
    state.bridge.testedCode = cfg.code;
    return st;
  } catch {
    state.bridge.status = null;
    state.bridge.checkedAt = Date.now();
    state.bridge.testedCode = cfg.code;
    return null;
  }
}

function scheduleBridgeSync(opts = {}) {
  clearTimeout(state.bridge.focusTimer);
  if (!bridgeConfig().on) return;
  const acc = normaliseAccession(state.caseState?.meta?.accession);
  if (!acc) return;
  state.bridge.focusTimer = setTimeout(() => { syncBridgeForCase(opts); }, 220);
}

async function syncBridgeForCase({ forceStatus = false, fetchCompleteness = false, forceScores = false } = {}) {
  const cfg = bridgeConfig();
  if (!cfg.on) {
    if (nodes.bridgeScoresBar) nodes.bridgeScoresBar.hidden = true;
    return;
  }
  const acc = normaliseAccession(state.caseState?.meta?.accession);
  const part = activePart();
  if (!acc || !part) {
    if (nodes.bridgeScoresBar) nodes.bridgeScoresBar.hidden = true;
    return;
  }
  const st = await ensureBridgeStatus(forceStatus);
  if (!isBridgeV2(st)) return;

  if (hasCapability(st, 'clinical_part_sync')) {
    const focusKey = `${acc}:${part.label}`;
    if (focusKey !== state.bridge.lastFocusKey) {
      state.bridge.lastFocusKey = focusKey;
      clinicalFocus({ accession: acc, part: part.label, activate: false }, { code: cfg.code }).catch(() => {});
    }
  }

  if (hasCapability(st, 'clinical_scores') && (forceScores || state.bridge.scoresAccession !== acc)) {
    try {
      const payload = await clinicalScores(acc, { code: cfg.code });
      await loadBridgeScores();
      if (normaliseAccession(state.caseState?.meta?.accession) === acc) {
        state.bridge.scoresPayload = payload;
        state.bridge.scoresAccession = acc;
        state.bridge.dismissedScores = new Set();
        renderBridgeScoresBar();
      }
    } catch { /* Han Slide offline or no matching case */ }
  }

  const shouldCheckCompleteness = fetchCompleteness
    || (state.caseState?.meta?.status === 'ready' && state.bridge.completenessAccession !== acc);
  if (hasCapability(st, 'clinical_completeness') && shouldCheckCompleteness) {
    try {
      const comp = await clinicalCompleteness(acc, { code: cfg.code });
      await loadBridgeScores();
      if (normaliseAccession(state.caseState?.meta?.accession) === acc) {
        state.bridge.completeness = comp;
        state.bridge.completenessAccession = acc;
        renderReport();
      }
    } catch { /* Han Slide offline or no matching case */ }
  }
}

async function jumpToBookmark(bm) {
  const ps = loadProofSettings();
  if (!ps.on || !ps.code) return toast('Enable Han Slide in Settings first to jump to a slide bookmark');
  const acc = bm.accession || normaliseAccession(state.caseState?.meta?.accession);
  try {
    await clinicalJump({ accession: acc, slideID: bm.slideID, x: bm.x, y: bm.y, zoom: bm.zoom, angle: bm.angle || 0 }, { code: ps.code });
    toast(`Jumped to ${bm.stain || 'slide'} in Han Slide`);
  } catch (err) {
    toast(err.message || 'Could not jump to bookmark in Han Slide');
  }
}

function renderBridgeScoresBar() {
  const host = nodes.bridgeScoresBar;
  if (!host) return;
  const acc = normaliseAccession(state.caseState?.meta?.accession);
  const part = activePart();
  if (!bridgeScoresMod || !part || !acc || state.practice?.active || state.bridge.scoresAccession !== acc || !state.bridge.scoresPayload) {
    host.hidden = true;
    host.replaceChildren();
    return;
  }
  const fullPlan = bridgeScoresMod.planScoreUpdates(part, schemaOf(part), state.bridge.scoresPayload);
  const items = (fullPlan?.items || []).filter((it) => !state.bridge.dismissedScores.has(it.scoreId) && it.changes.some((c) => c.changed));
  if (!items.length) {
    host.hidden = true;
    host.replaceChildren();
    return;
  }
  const plan = { ...fullPlan, items };
  const selected = new Set(items.map((it) => it.scoreId));
  const list = el('div', { class: 'bridge-scores-list' }, ...items.map((it) => {
    const cb = el('input', {
      type: 'checkbox',
      onchange: (e) => { if (e.target.checked) selected.add(it.scoreId); else selected.delete(it.scoreId); }
    });
    cb.checked = true;
    const diffSummary = it.changes
      .filter((c) => c.changed)
      .map((c) => `${c.label}: ${c.currentValue === '' || c.currentValue === undefined ? '\u2014' : c.currentValue} \u2192 ${c.proposedValue}`)
      .join(' \u00b7 ');
    const headerText = [it.kind.replace(/_/g, ' '), it.block ? `block ${it.block}` : '', it.stain || ''].filter(Boolean).join(' \u00b7 ');
    return el('div', { class: 'bridge-score-item', 'data-score-id': it.scoreId },
      el('label', { class: 'bridge-score-check' },
        cb,
        el('span', { class: 'bridge-score-meta' },
          el('strong', { text: headerText }),
          el('span', { class: 'bridge-score-diff', text: diffSummary })
        )
      ),
      el('div', { class: 'bridge-score-actions' },
        it.bookmark?.slideID
          ? el('button', {
            type: 'button', class: 'btn ghost small', text: 'Jump to slide',
            onclick: () => jumpToBookmark({ ...it.bookmark, accession: acc, stain: it.stain })
          })
          : null
      )
    );
  }));

  host.replaceChildren(
    el('div', { class: 'bridge-scores-head' },
      el('span', { class: 'bridge-scores-title', text: `Apply from Han Slide (${items.length})` }),
      el('div', { class: 'bridge-score-actions' },
        el('button', {
          type: 'button', class: 'btn primary small', id: 'btn-bridge-apply', text: 'Apply selected',
          onclick: () => {
            if (!selected.size) return toast('Tick at least one score to apply');
            const { appliedFields, bookmarks } = bridgeScoresMod.applyScorePlan(part, plan, [...selected]);
            const keys = Object.keys(appliedFields);
            if (!keys.length) return toast('Selected scores already match the form');
            markDirty();
            for (const [fid, val] of Object.entries(appliedFields)) {
              part.values[fid] = val;
              markFieldTouched(part, fid);
              applyDerived(templateOf(part).generator, part, fid);
            }
            if (Object.keys(bookmarks).length) {
              state.caseState.bridgeBookmarks = { ...(state.caseState.bridgeBookmarks || {}) };
              for (const [fid, bm] of Object.entries(bookmarks)) {
                state.caseState.bridgeBookmarks[`${part.label}:${fid}`] = bm;
              }
            }
            for (const sid of selected) state.bridge.dismissedScores.add(sid);
            render();
            toast(`Applied ${keys.length} field${keys.length === 1 ? '' : 's'} from Han Slide`);
          }
        }),
        el('button', {
          type: 'button', class: 'btn ghost small', text: 'Dismiss',
          onclick: () => { for (const it of items) state.bridge.dismissedScores.add(it.scoreId); renderBridgeScoresBar(); }
        })
      )
    ),
    plan.disclaimer ? el('p', { class: 'bridge-scores-disclaimer', text: plan.disclaimer }) : null,
    list
  );
  host.hidden = false;
}

function renderBridgeCompletenessBox() {
  if (!bridgeScoresMod || state.practice?.active) return null;
  const acc = normaliseAccession(state.caseState?.meta?.accession);
  if (!acc || !state.bridge.completeness || state.bridge.completenessAccession !== acc) return null;
  const checks = bridgeScoresMod.formatCompletenessChecks(state.bridge.completeness);
  if (!checks.length) return null;
  const hasWarn = checks.some((c) => c.level === 'warn');
  const box = el('details', { class: `checks bridge-completeness ${hasWarn ? 'has-warn' : 'info-only'}` },
    el('summary', {},
      el('div', { class: 'checks-head' },
        el('h3', { text: 'Han Slide completeness' }),
        el('span', { class: 'muted', text: `${checks.length} advisory \u00b7 0 pts` })
      )
    ),
    el('ul', {}, ...checks.map((c) => el('li', { class: `issue ${c.level}`, text: c.text })))
  );
  box.open = true;
  return box;
}

async function ensureWishlistLoaded() {
  if (state.wishlist.loaded || state.wishlist.loading) return state.wishlist.data;
  state.wishlist.loading = true;
  try {
    state.wishlist.data = await loadWishlist();
    state.wishlist.loaded = true;
    if (state.lastOut) renderWishlistBadge(state.lastOut);
  } finally {
    state.wishlist.loading = false;
  }
  return state.wishlist.data;
}

function renderWishlistBadge(out) {
  const pill = nodes.wishlistPill;
  if (!pill) return;
  if (state.practice?.active || !state.wishlist.data?.entities?.length || !state.caseState) {
    pill.hidden = true;
    return;
  }
  const hits = matchWishlist(state.caseState, out, state.wishlist.data);
  if (!hits.length) {
    pill.hidden = true;
    return;
  }
  const top = hits[0];
  pill.textContent = `\u2605 ${top.name}`;
  pill.classList.toggle('is-high', top.priority === 'high');
  pill.dataset.entityId = top.id;
  pill.title = `PathExam wish list (${top.priority || 'normal'}): ${top.name} — click to prepare a local teaching pearl`;
  pill.hidden = false;
}

function readPearlBundleFromForm() {
  const ddxRaw = ($('#pearl-ddx')?.value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return teachingExportMod.buildTeachingExportBundle({
    caseState: state.caseState,
    out: state.lastOut,
    partIndex: state.activePart,
    wishlistEntityID: $('#pearl-wishlist')?.value || '',
    age: $('#pearl-age')?.value || '',
    sex: $('#pearl-sex')?.value || '',
    site: $('#pearl-site')?.value || '',
    diagnosis: $('#pearl-diagnosis')?.value || '',
    pearl: {
      histology: $('#pearl-histology')?.value || '',
      ihcMolecular: $('#pearl-ihc')?.value || '',
      ddx: ddxRaw,
      examPearl: $('#pearl-exam')?.value || ''
    },
    includeLabelImageLocally: !!$('#pearl-include-label')?.checked,
    includeMacroImageLocally: !!$('#pearl-include-macro')?.checked
  });
}

function refreshPearlPreview() {
  if (!teachingExportMod) return { bundle: null, check: { ok: false, errors: [] } };
  const bundle = readPearlBundleFromForm();
  const check = teachingExportMod.validateTeachingExportBundle(bundle);
  const fn = $('#pearl-filename');
  const st = $('#pearl-status');
  const btn = $('#btn-pearl-send');
  if (fn) fn.textContent = bundle.suggestedFileName ? `Suggested local bank name: ${bundle.suggestedFileName}` : '';
  if (st) {
    st.classList.remove('is-err', 'is-ok');
    if (!check.ok) {
      st.classList.add('is-err');
      st.textContent = check.errors.join(' ');
    } else {
      st.textContent = 'Airlock check passed: patient identifiers and clinical report prose excluded.';
    }
  }
  if (btn) btn.disabled = !check.ok;
  return { bundle, check };
}

async function openPearlDialog(wishlistEntityID = '') {
  if (!nodes.dlgPearl) return;
  try { await loadTeachingExport(); } catch (err) { toast(err.message || 'Could not load teaching pearl exporter'); return; }
  const initial = teachingExportMod.buildTeachingExportBundle({
    caseState: state.caseState,
    out: state.lastOut,
    partIndex: state.activePart,
    wishlistEntityID
  });
  $('#pearl-accession').value = initial.accession;
  $('#pearl-age').value = initial.age;
  $('#pearl-sex').value = initial.sex;
  $('#pearl-wishlist').value = initial.wishlistEntityID;
  $('#pearl-site').value = initial.site;
  $('#pearl-diagnosis').value = initial.diagnosis;
  $('#pearl-histology').value = '';
  $('#pearl-ihc').value = '';
  $('#pearl-ddx').value = '';
  $('#pearl-exam').value = '';
  $('#pearl-include-label').checked = false;
  $('#pearl-include-macro').checked = false;
  refreshPearlPreview();
  nodes.dlgPearl.showModal();
}

async function sendPearlToHanSlide() {
  await loadTeachingExport();
  const { bundle, check } = refreshPearlPreview();
  const st = $('#pearl-status');
  if (!check.ok) return;
  const ps = loadProofSettings();
  if (!ps.on || !ps.code) {
    if (st) { st.classList.add('is-err'); st.textContent = 'Enable Han Slide and enter the pairing code in Settings first.'; }
    return;
  }
  const btn = $('#btn-pearl-send');
  if (btn) btn.disabled = true;
  if (st) { st.classList.remove('is-err', 'is-ok'); st.textContent = 'Sending to Han Slide (local Mac only)\u2026'; }
  try {
    await teachingExport(bundle, { code: ps.code });
    if (st) { st.classList.add('is-ok'); st.textContent = 'Teaching pearl transferred to Han Slide local PathExam bank.'; }
    toast('Teaching pearl sent to Han Slide (local only)');
    setTimeout(() => { if (nodes.dlgPearl?.open) nodes.dlgPearl.close(); }, 600);
  } catch (err) {
    if (st) { st.classList.add('is-err'); st.textContent = err.message || 'Could not transfer teaching pearl to Han Slide.'; }
  } finally {
    if (btn) btn.disabled = false;
  }
}

let practiceInterval = null;

function renderPracticeBar() {
  const bar = nodes.practiceBar;
  if (!bar) return;
  const p = state.practice;
  if (!p?.active || !examPracticeMod) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  if (nodes.practiceClock) {
    nodes.practiceClock.textContent = examPracticeMod.formatClock(p.remainingSeconds);
    nodes.practiceClock.classList.toggle('is-timeup', !!p.timeUp);
  }
  if (nodes.btnPracticePause) {
    nodes.btnPracticePause.textContent = p.paused ? 'Resume' : 'Pause';
  }
}

function stopPracticeTimer() {
  if (practiceInterval) { clearInterval(practiceInterval); practiceInterval = null; }
}

function startPracticeTicker() {
  stopPracticeTimer();
  practiceInterval = setInterval(() => {
    if (!state.practice?.active || !examPracticeMod) { stopPracticeTimer(); return; }
    state.practice = examPracticeMod.tickPracticeSession(state.practice, Date.now());
    renderPracticeBar();
    if (state.practice.timeUp && !state.practice.notifiedTimeUp) {
      state.practice = { ...state.practice, notifiedTimeUp: true };
      toast('Exam practice station time is up — click Finish & review');
    }
  }, 1000);
}

async function startExamPractice(durationMinutes = Number(nodes.practicePreset?.value) || 8) {
  let mod;
  try { mod = await loadExamPractice(); } catch (err) { toast(err.message || 'Could not load Exam Practice Mode'); return; }
  const snapshot = state.practice?.savedClinicalSnapshot || {
    caseState: state.caseState,
    activePart: state.activePart,
    dirty: state.dirty
  };
  state.practice = mod.createPracticeSession({ durationMinutes, savedClinicalSnapshot: snapshot, now: Date.now() });
  const fresh = createCase(schema());
  state.dirty = false;
  setCase(fresh, 0);
  renderPracticeBar();
  startPracticeTicker();
  toast(`Exam Practice Mode started (${durationMinutes} min · Drive save disabled)`);
}

function exitExamPractice() {
  stopPracticeTimer();
  const snap = state.practice?.savedClinicalSnapshot;
  state.practice = null;
  renderPracticeBar();
  if (snap?.caseState) {
    state.dirty = !!snap.dirty;
    setCase(snap.caseState, snap.activePart || 0);
  } else {
    render();
  }
  if (nodes.dlgPracticeDebrief?.open) nodes.dlgPracticeDebrief.close();
  toast('Exited Exam Practice Mode — clinical draft restored');
}

function openPracticeDebrief() {
  if (!state.practice?.active || !examPracticeMod) return;
  stopPracticeTimer();
  state.practice = examPracticeMod.finishPracticeSession(state.practice, Date.now());
  renderPracticeBar();
  const debrief = examPracticeMod.buildPracticeDebrief({
    session: state.practice,
    out: state.lastOut,
    readiness: state.lastReadiness,
    templateLabel: schema()?.name || ''
  });
  const body = $('#practice-debrief-body');
  if (body) {
    body.replaceChildren(
      el('p', { text: debrief.headline }),
      el('div', { class: 'practice-debrief-stats' },
        el('span', { class: 'tag', text: `Template: ${debrief.templateLabel}` }),
        el('span', { class: 'tag', text: `Elapsed: ${debrief.elapsedFormatted}` }),
        debrief.score !== null ? el('span', { class: 'tag', text: `Readiness: ${debrief.score}/100 (${debrief.bandLabel})` }) : null
      ),
      debrief.checks.length
        ? el('ul', { class: 'practice-debrief-list' }, ...debrief.checks.map((c) => el('li', { text: c })))
        : el('p', { class: 'muted', text: 'No open engine checks — clean synoptic completion.' })
    );
  }
  nodes.dlgPracticeDebrief?.showModal();
}

function initBridgeV2Ui() {
  nodes.wishlistPill?.addEventListener('click', () => { openPearlDialog(nodes.wishlistPill.dataset.entityId || ''); });
  nodes.btnSendPearl?.addEventListener('click', () => { ensureWishlistLoaded(); openPearlDialog(nodes.wishlistPill?.hidden ? '' : (nodes.wishlistPill?.dataset.entityId || '')); });
  nodes.btnExamPractice?.addEventListener('click', () => {
    if (state.practice?.active) exitExamPractice();
    else startExamPractice();
  });
  nodes.practicePreset?.addEventListener('change', (e) => {
    if (!state.practice?.active || !examPracticeMod) return;
    state.practice = examPracticeMod.resetPracticeTimer(state.practice, Number(e.target.value) || 8, Date.now());
    renderPracticeBar();
  });
  nodes.btnPracticePause?.addEventListener('click', () => {
    if (!state.practice?.active || !examPracticeMod) return;
    state.practice = examPracticeMod.togglePracticePause(state.practice, Date.now());
    renderPracticeBar();
  });
  nodes.btnPracticeReset?.addEventListener('click', () => {
    if (!state.practice?.active || !examPracticeMod) return;
    state.practice = examPracticeMod.resetPracticeTimer(state.practice, Number(nodes.practicePreset?.value) || 8, Date.now());
    renderPracticeBar();
    startPracticeTicker();
  });
  nodes.btnPracticeFinish?.addEventListener('click', openPracticeDebrief);
  nodes.btnPracticeExit?.addEventListener('click', exitExamPractice);
  $('#btn-practice-again')?.addEventListener('click', () => {
    nodes.dlgPracticeDebrief?.close();
    startExamPractice(Number(nodes.practicePreset?.value) || 8);
  });
  $('#btn-practice-return')?.addEventListener('click', exitExamPractice);
  $('#btn-pearl-send')?.addEventListener('click', sendPearlToHanSlide);
  for (const id of ['pearl-age', 'pearl-sex', 'pearl-wishlist', 'pearl-site', 'pearl-diagnosis', 'pearl-histology', 'pearl-ihc', 'pearl-ddx', 'pearl-exam', 'pearl-include-label', 'pearl-include-macro']) {
    $(`#${id}`)?.addEventListener('input', refreshPearlPreview);
    $(`#${id}`)?.addEventListener('change', refreshPearlPreview);
  }
}

// ---------- Cancer synoptic staging & clinical QA audit (src/aiaudit.js) ----------
const AUDIT_SEV = { critical: 'Critical', warn: 'Review', info: 'Note' };
const AUDIT_CAT = { staging: 'Staging', grading: 'Grading', margins: 'Margins', laterality: 'Laterality', 'cross-part': 'Cross-part', biomarkers: 'Biomarkers', history: 'History', cpc: 'CPC / Radiology', omission: 'Omission' };

// Readiness breakdown now renders inside Slide-over Review Drawer Tab 2 (src/reviewdrawer.js).

function renderAuditBox(out) {
  if (!aiEnabled() || isUnifiedReview()) return null;
  const eligible = isAuditEligible(schemasInUse(), state.caseState);
  const cpc = hasCpcContext(state.caseState);
  const mine = state.audit.caseState === state.caseState;
  const busy = state.audit.busy && mine;
  const error = mine ? state.audit.error : '';
  const result = mine ? state.audit.result : null;
  const note = mine ? state.audit.note : '';
  const undo = mine ? state.audit.undo : null;
  if (!eligible && !result && !busy && !error) return null;

  const open = (result?.findings || []).filter((f) => !state.audit.dismissed.has(f.key));
  const nCrit = open.filter((f) => f.severity === 'critical').length;
  const nWarn = open.filter((f) => f.severity === 'warn').length;
  const counts = [nCrit ? `${nCrit} critical` : '', nWarn ? `${nWarn} to review` : '', open.length - nCrit - nWarn > 0 ? `${open.length - nCrit - nWarn} note${open.length - nCrit - nWarn === 1 ? '' : 's'}` : ''].filter(Boolean).join(' \u00b7 ');
  const summary = busy ? 'Gemini 4 Neon is auditing\u2026' : error ? 'did not run' : result ? (counts || 'no issues found') : 'ready to audit';
  const cls = `checks proof ${error || nCrit ? 'has-error' : nWarn ? 'has-warn' : 'info-only'}`;
  const box = el('details', { class: cls },
    el('summary', {}, el('div', { class: 'checks-head' }, el('h3', { text: cpc ? 'Staging & CPC audit' : 'Staging audit' }), el('span', { class: 'muted', text: summary }))));
  const line = busy ? `Auditing staging, margins, cross-part concordance, and clinical/radiological correlation via Vertex AI at ${clock(state.audit.startedAt)}. You can keep working.`
    : result ? `${result.summary} (${result.model || 'gemini-4-neon'}, ${result.seconds || 0}s)`
      : 'Checks staging/grading arithmetic, cross-part totals, margins, biomarkers, and clinical/radiological correlation — and can write fixes or a CPC comment back into the report.';
  box.append(el('p', { class: 'proof-line', text: line }));
  if (error) box.append(el('p', { class: 'proof-error', role: 'alert', text: error }));
  if (note) {
    box.append(el('div', { class: 'proof-note', role: 'status' }, el('p', { text: note }),
      el('button', { type: 'button', class: 'btn ghost small', text: 'OK', onclick: () => { state.audit.note = ''; renderReport(); } })));
  }
  if (open.length) {
    box.append(el('ul', { class: 'proof-list' }, ...open.map((f) => auditRow(f, out))));
  }
  const bar = el('div', { class: 'proof-bar' });
  bar.append(el('button', { type: 'button', class: 'btn small ai-btn', text: busy ? 'Auditing\u2026' : result ? 'Audit again' : 'Run staging audit', disabled: busy, onclick: () => runStagingAudit() }));
  if (undo) bar.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Undo last fix', onclick: () => undoAuditFix() }));
  bar.append(el('button', { type: 'button', class: 'btn ghost small', text: '+ Rule', title: 'Add a personal AI preference rule', onclick: () => promptAddAiRule() }));
  box.append(bar);
  const auditStored = localStorage.getItem('signout.audit');
  box.open = auditStored ? auditStored === 'open' : (busy || !!error || !!result || !!note);
  box.addEventListener('toggle', () => localStorage.setItem('signout.audit', box.open ? 'open' : 'closed'));
  return box;
}

function auditRow(f, out) {
  const sev = AUDIT_SEV[f.severity] || 'Review';
  const cat = AUDIT_CAT[f.category] || f.category;
  const sevKey = ['critical', 'warn', 'info'].includes(f.severity) ? f.severity : 'warn';
  const head = el('span', { class: 'proof-kind' },
    el('span', { class: `audit-badge is-${sevKey}`, text: sev }),
    document.createTextNode(` \u00b7 ${cat}`));
  const body = el('span', { class: 'proof-text' }, el('strong', { text: f.title }), ` \u2014 ${f.detail}`);
  if (f.fieldPatch) {
    const fp = f.fieldPatch;
    const fmt = (v) => (Array.isArray(v) ? (v.length ? v.join(', ') : '(none)') : (v === '' || v === undefined ? '(blank)' : String(v)));
    body.append(' ', el('span', { class: 'muted', text: `[Part ${fp.partLabel} · ${fp.fieldLabel}: ` }), el('del', { text: fmt(fp.before) }), ' \u2192 ', el('ins', { text: fmt(fp.after) }), el('span', { class: 'muted', text: ']' }));
  } else if (f.textPatch) {
    const tp = f.textPatch;
    body.append(' ', el('span', { class: 'muted', text: `[${tp.sectionLabel}: ` }), el('del', { text: tp.find }), ' \u2192 ', el('ins', { text: tp.replace }), el('span', { class: 'muted', text: ']' }));
  }
  if (f.suggestedComment) {
    body.append(' ', el('span', { class: 'muted', text: `[Comment: "${f.suggestedComment}"]` }));
  }
  const actions = el('span', { class: 'proof-actions' });
  if (f.fieldPatch || (f.textPatch && applyEdit(printedText(out, f.textPatch.section), f.textPatch) !== null)) {
    actions.append(el('button', { type: 'button', class: 'btn small', text: 'Apply to form', title: 'Write this change back into the form and regenerate the report', onclick: () => applyAuditFix(f) }));
  }
  if (f.suggestedComment) {
    actions.append(el('button', { type: 'button', class: 'btn small', text: 'Insert CPC comment', title: 'Append this correlation sentence to the Comment block', onclick: () => insertAuditComment(f) }));
  }
  if (f.fieldPatch) {
    actions.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Jump', title: `Focus ${f.fieldPatch.fieldLabel} on Part ${f.fieldPatch.partLabel}`, onclick: () => {
      state.activePart = f.fieldPatch.partIndex;
      render();
      focusFieldNode(fieldNode(f.fieldPatch.fieldId));
    } }));
  }
  const fKey = `audit:${f.key}`;
  const suggestedRule = `In staging audit, do not flag: ${f.title}`;
  actions.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Flag', title: 'Flag bad audit item or save a personal rule', onclick: () => { aiFlag.key = aiFlag.key === fKey ? '' : fKey; renderReport(); } }));
  actions.append(el('button', { type: 'button', class: 'btn ghost small', text: '+ Rule', title: 'Save a personal AI preference rule', onclick: () => promptAddAiRule(suggestedRule) }));
  actions.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Dismiss', onclick: () => {
    state.audit.dismissed.add(f.key);
    const noteLine = `${f.category}: ${f.title}`;
    state.audit.dismissedNotes = [...new Set([...(state.audit.dismissedNotes || []), noteLine])].slice(-20);
    if (state.caseState?.audit) {
      state.caseState.audit.dismissed = [...state.audit.dismissed];
      state.caseState.audit.dismissedNotes = [...state.audit.dismissedNotes];
      cacheCase(state.caseState);
    }
    recordAiEvent({ workflow: 'audit', action: 'dismissed', templateId: activeTemplateId(), tag: f.category });
    renderReport();
  } }));
  const picker = flagPickerRow({ workflow: 'audit', key: fKey, model: state.audit.result?.model || 'gemini-4-neon', tag: f.category, suggestedRule });
  const itemCls = f.severity === 'critical' ? 'flag' : f.fieldPatch || f.textPatch ? 'edit' : 'look';
  return el('li', { class: `proof-item ${itemCls} audit-${sevKey}` }, head, body, actions, picker);
}

async function runStagingAudit({ quiet = false, token: sharedToken = '' } = {}) {
  const cs = state.caseState;
  if (!cs || !state.lastOut) return { ok: false, count: 0 };
  if (state.audit.busy) {
    if (!quiet) toast('Staging audit is already running');
    return { ok: false, count: 0 };
  }
  const phi = phiWarnings({ 'Clinical history': cs.meta?.clinical, 'Imaging & clinical notes': cs.meta?.imaging });
  if (phi.length && !window.confirm(`Possible patient identifiers in clinical/imaging context:\n\n${phi.join('\n')}\n\nSend to Vertex AI audit anyway?`)) {
    return { ok: false, count: 0, error: 'phi' };
  }
  const sections = reportSections(state.lastOut);
  const priorNotes = state.audit.caseState === cs ? [...(state.audit.dismissedNotes || [])] : [...(cs.audit?.dismissedNotes || [])];
  const req = buildAuditPrompt({
    caseState: cs,
    parts: cs.parts,
    schemaFor: (p) => schemaOf(p),
    sections,
    reconciliation: state.lastOut?.reconciliation,
    edited: state.lastOut?.edited,
    dismissedNotes: priorNotes
  });
  if (req.error) {
    if (!quiet) toast(req.error);
    return { ok: false, count: 0, error: req.error };
  }
  const token = sharedToken || await getToken(state.config, { interactive: false }).catch(() => '');
  if (!token) {
    state.audit = { ...state.audit, caseState: cs, error: 'Sign in to Google first to run Staging audit.', busy: false };
    renderReport();
    if (!quiet) toast('Sign in to Google first to run Staging audit');
    return { ok: false, count: 0, error: 'auth' };
  }
  state.audit = { busy: true, error: '', caseState: cs, startedAt: Date.now(), result: null, dismissed: new Set(), dismissedNotes: priorNotes, undo: null, note: '' };
  renderReport();
  let ok = false;
  let count = 0;
  try {
    const ans = await vertexAudit({
      system: withAiRules(req.system),
      prompt: req.prompt,
      responseSchema: AUDIT_RESPONSE_SCHEMA,
      proxyUrl: loadVertexSettings().proxyUrl,
      token
    });
    if (state.caseState !== cs) return { ok: false, count: 0 };
    const parsed = parseAuditReply(ans.text);
    if (!parsed.readable) throw new Error('Gemini returned an unreadable audit response; try again.');
    const vetted = vetAuditFindings(parsed, cs.parts, (p) => schemaOf(p), sections);
    state.audit.result = { ...vetted, model: ans.model || 'gemini-4-neon', seconds: ans.seconds || 0 };
    cs.audit = makeAuditRecord(state.audit.result, sections, [...state.audit.dismissed], state.audit.dismissedNotes);
    cacheCase(cs);
    recordAiEvent({ workflow: 'audit', action: 'run', templateId: activeTemplateId(), model: ans.model || 'gemini-4-neon', seconds: ans.seconds || 0, count: vetted.findings.length });
    ok = true;
    count = vetted.findings.length;
    if (!quiet) toast(count ? `Staging audit: ${count} item${count === 1 ? '' : 's'} to review` : 'Staging audit: no issues found');
  } catch (err) {
    if (state.caseState === cs) state.audit.error = err.message || 'Staging audit failed.';
  } finally {
    if (state.audit.caseState === cs) state.audit.busy = false;
  }
  if (state.caseState === cs) renderReport();
  return { ok, count };
}

function applyAuditFix(f) {
  const cs = state.caseState;
  if (!cs || !state.lastOut) return;
  if (f.fieldPatch) {
    const fp = f.fieldPatch;
    const part = cs.parts[fp.partIndex];
    if (!part) return toast('Target part no longer exists');
    const beforeGen = state.lastOut?.generated || generateCase(state.templates, cs).generated;
    const prevEdits = cs.edits ? { ...cs.edits } : {};
    const snap = applyAuditFieldPatch(schemaOf(part), templateOf(part).generator, part, fp);
    const afterOut = generateCase(state.templates, cs);
    const splice = spliceEditedBlocks(cs.edits, beforeGen, afterOut.generated);
    if (splice.updated.length) cs.edits = splice.edits;
    state.audit.undo = { caseState: cs, partIndex: fp.partIndex, prevEdits, ...snap };
    state.audit.dismissed.add(f.key);
    if (cs.audit) cs.audit.dismissed = [...state.audit.dismissed];
    const editNote = splice.skipped.length ? ` (${splice.skipped.join(', ')} has manual edits on that line)` : splice.updated.length ? ` and updated edited ${splice.updated.join(', ')}` : '';
    state.audit.note = `Updated (${fp.partLabel}) · ${fp.fieldLabel} in the form${editNote} (Undo last fix reverts it).`;
    state.activePart = fp.partIndex;
    recordAiEvent({ workflow: 'audit', action: 'applied', templateId: templateIdOf(cs, part), tag: f.category });
    markDirty();
    cacheCase(cs);
    render();
    toast(`Updated ${fp.fieldLabel} in (${fp.partLabel})${editNote}`);
    return;
  }
  if (f.textPatch) {
    const tp = f.textPatch;
    const out = generateCase(state.templates, cs);
    const before = printedText(out, tp.section);
    const next = applyEdit(before, tp);
    if (next === null) return toast('The report text has changed since the audit; run Audit again');
    const snapCase = JSON.parse(JSON.stringify({ parts: cs.parts, meta: cs.meta, options: cs.options, snippets: cs.snippets, comment: cs.comment, patches: cs.patches, edits: cs.edits }));
    const r = out.edited?.[tp.section] ? null : writeBack(state.templates, cs, tp.section, next);
    if (r) {
      for (const k of Object.keys(r.caseState)) if (!KEEP_KEYS.has(k) && JSON.stringify(r.caseState[k]) !== JSON.stringify(cs[k])) cs[k] = r.caseState[k];
      state.audit.note = r.changes.length ? `Written back into the form (${tp.sectionLabel}).` : `Applied as a reversible patch on ${tp.sectionLabel}.`;
    } else {
      cs.edits = cs.edits || {};
      cs.edits[tp.section] = next;
      state.audit.note = `Applied to ${tp.sectionLabel} as edited text (Revert goes back).`;
    }
    state.audit.undo = { caseState: cs, kind: 'case', snapCase };
    state.audit.dismissed.add(f.key);
    if (cs.audit) cs.audit.dismissed = [...state.audit.dismissed];
    recordAiEvent({ workflow: 'audit', action: 'applied', templateId: activeTemplateId(), tag: f.category });
    markDirty();
    cacheCase(cs);
    render();
    toast(`Applied fix to ${tp.sectionLabel}`);
  }
}

async function insertAuditComment(f) {
  const cs = state.caseState;
  if (!cs || !f?.suggestedComment) return;
  const { appendIhcComment } = await loadAiIhc();
  const snapCase = JSON.parse(JSON.stringify({ parts: cs.parts, meta: cs.meta, options: cs.options, snippets: cs.snippets, comment: cs.comment, patches: cs.patches, edits: cs.edits }));
  const { changed } = appendIhcComment(cs, f.suggestedComment);
  if (!changed) return toast('That correlation note is already in Comment');
  state.audit.undo = { caseState: cs, kind: 'case', snapCase };
  state.audit.dismissed.add(f.key);
  if (cs.audit) cs.audit.dismissed = [...state.audit.dismissed];
  state.audit.note = 'Inserted CPC correlation note into Comment (Undo last fix reverts it).';
  recordAiEvent({ workflow: 'audit', action: 'applied', templateId: activeTemplateId(), tag: f.category || 'cpc' });
  markDirty();
  cacheCase(cs);
  render();
  toast('Inserted CPC comment');
}

function undoAuditFix() {
  const u = state.audit.undo;
  const cs = state.caseState;
  if (!u || u.caseState !== cs) return;
  if (u.kind === 'field') {
    const part = cs.parts[u.partIndex];
    if (part && part.label === u.partLabel) {
      part.values = Object.fromEntries(u.previous.map(([k, v]) => [k, Array.isArray(v) ? [...v] : v]));
    }
    if (u.prevEdits) cs.edits = { ...u.prevEdits };
  } else if (u.kind === 'case' && u.snapCase) {
    Object.assign(cs, u.snapCase);
  }
  recordAiEvent({ workflow: 'audit', action: 'undone', templateId: activeTemplateId() });
  state.audit.undo = null;
  state.audit.note = 'Reverted the last staging audit fix.';
  markDirty();
  render();
  toast('Reverted staging audit fix');
}

// ---------- IHC Panel & Differential Diagnosis Assistant (src/aiihc.js, lazy-loaded) ----------
const IHC_LIKELIHOOD = { primary: 'Leading', consider: 'Consider', exclude: 'Exclude' };

function renderIhcBox() {
  if (!aiEnabled()) return null;
  const mine = state.ihc.caseState === state.caseState;
  const busy = state.ihc.busy && mine;
  const error = mine ? state.ihc.error : '';
  const result = mine ? state.ihc.result : null;
  const note = mine ? state.ihc.note : '';
  const undo = mine ? state.ihc.undo : null;

  const summary = busy ? 'Gemini 4 Neon is thinking\u2026' : error ? 'did not run' : result ? `${result.differential.length} DDx \u00b7 ${result.nextStains.length} stain${result.nextStains.length === 1 ? '' : 's'}` : 'optional consult';
  const box = el('details', { class: `checks proof ${error ? 'has-error' : 'info-only'}` },
    el('summary', {}, el('div', { class: 'checks-head' }, el('h3', { text: 'IHC & differential' }), el('span', { class: 'muted', text: summary }))));

  const ta = el('textarea', {
    class: 'input',
    rows: '2',
    placeholder: 'Morphology, site, and stains done so far (e.g. "epithelioid sheets, CK7+, CK20-, TTF1-, GATA3 weak+, rule out breast vs urothelial")',
    oninput: (e) => { state.ihc.caseState = state.caseState; state.ihc.notes = e.target.value; }
  });
  ta.value = mine ? (state.ihc.notes || '') : '';
  box.append(el('div', { class: 'field ai-field' }, ta));

  if (busy) {
    box.append(el('p', { class: 'proof-line', text: `Consulting Gemini 4 Neon via Vertex AI at ${clock(state.ihc.startedAt)}. You can keep working.` }));
  } else if (result?.summary) {
    box.append(el('p', { class: 'proof-line', text: `${result.summary} (${result.model || 'gemini-4-neon'}, ${result.seconds || 0}s)` }));
  }
  if (error) box.append(el('p', { class: 'proof-error', role: 'alert', text: error }));
  if (note) {
    box.append(el('div', { class: 'proof-note', role: 'status' }, el('p', { text: note }),
      el('button', { type: 'button', class: 'btn ghost small', text: 'OK', onclick: () => { state.ihc.note = ''; renderReport(); } })));
  }
  if (result) {
    if (result.differential.length) {
      box.append(el('ul', { class: 'proof-list' }, ...result.differential.map((d) => el('li', { class: `proof-item ${d.likelihood === 'primary' ? 'edit' : 'look'}` },
        el('span', { class: 'proof-kind', text: `${IHC_LIKELIHOOD[d.likelihood] || 'Consider'} \u00b7 DDx` }),
        el('span', { class: 'proof-text' }, el('strong', { text: d.entity }), ` \u2014 ${d.rationale}`, d.profile ? el('span', { class: 'muted', text: ` [${d.profile}]` }) : null)))));
    }
    if (result.nextStains.length) {
      box.append(el('ul', { class: 'proof-list' }, ...result.nextStains.map((st) => {
        const badge = st.inHouse === true
          ? el('span', { class: 'ihc-badge is-inhouse', text: 'In-house', title: st.lisCode ? `Available in-house (QMH LIS code: ${st.lisCode})` : 'Available in-house' })
          : st.inHouse === false
            ? el('span', { class: 'ihc-badge is-sendout', text: 'Not in-house', title: 'Not in QMH in-house IHC/ISH inventory (send-out or molecular test)' })
            : null;
        return el('li', { class: `proof-item ${st.inHouse === false ? 'flag' : 'look'}` },
          el('span', { class: 'proof-kind' }, document.createTextNode('Next stain '), badge),
          el('span', { class: 'proof-text' }, el('strong', { text: st.marker }), st.purpose ? ` \u2014 ${st.purpose}` : ''));
      })));
    }
    if (result.pitfalls.length) {
      box.append(el('ul', { class: 'proof-list' }, ...result.pitfalls.map((p) => el('li', { class: 'proof-item flag' },
        el('span', { class: 'proof-kind', text: 'Pitfall' }),
        el('span', { class: 'proof-text', text: p })))));
    }
    if (result.commentDraft) {
      box.append(el('div', { class: 'proof-note ai-note-top' },
        el('p', { text: `Draft comment: ${result.commentDraft}` }),
        el('button', {
          type: 'button', class: 'btn small', text: 'Insert into Comment',
          title: 'Append this British-English paragraph to the case Comment box (with Undo)',
          onclick: () => insertIhcComment(result.commentDraft)
        })));
    }
  }
  const bar = el('div', { class: 'proof-bar' });
  bar.append(el('button', {
    type: 'button', class: 'btn small ai-btn',
    text: busy ? 'Consulting\u2026' : result ? 'Re-run IHC consult' : 'Suggest IHC & differential',
    disabled: busy,
    onclick: () => runIhcConsult()
  }));
  if (undo) bar.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Undo comment insert', onclick: () => undoIhcComment() }));
  if (result) bar.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Flag', title: 'Flag IHC consult output', onclick: () => { aiFlag.key = aiFlag.key === 'ihc:result' ? '' : 'ihc:result'; renderReport(); } }));
  bar.append(el('button', { type: 'button', class: 'btn ghost small', text: '+ Rule', title: 'Add a personal AI preference rule', onclick: () => promptAddAiRule() }));
  box.append(bar);
  const picker = result ? flagPickerRow({ workflow: 'ihc', key: 'ihc:result', model: result.model || 'gemini-4-neon', tag: 'consult' }) : null;
  if (picker) box.append(picker);
  box.open = localStorage.getItem('signout.ihc') === 'open' || busy || !!result || !!error;
  box.addEventListener('toggle', () => localStorage.setItem('signout.ihc', box.open ? 'open' : 'closed'));
  return box;
}

async function runIhcConsult() {
  const cs = state.caseState;
  if (!cs || !state.lastOut) return;
  if (state.ihc.busy) return toast('IHC consult is already running');
  const { IHC_RESPONSE_SCHEMA, buildIhcPrompt, parseIhcReply, vetIhcReply } = await loadAiIhc();
  const notes = state.ihc.caseState === cs ? (state.ihc.notes || '') : '';
  const sections = reportSections(state.lastOut);
  const req = buildIhcPrompt({ notes, caseState: cs, sections });
  if (req.error) return toast(req.error);
  const token = await getToken(state.config, { interactive: false }).catch(() => '');
  if (!token) {
    state.ihc = { ...state.ihc, caseState: cs, error: 'Sign in to Google first to run IHC & differential.', busy: false };
    renderReport();
    return toast('Sign in to Google first to run IHC & differential');
  }
  state.ihc = { busy: true, error: '', caseState: cs, startedAt: Date.now(), notes, result: null, undo: state.ihc.undo?.caseState === cs ? state.ihc.undo : null, note: '' };
  renderReport();
  try {
    const ans = await vertexIhc({
      system: withAiRules(req.system),
      prompt: req.prompt,
      responseSchema: IHC_RESPONSE_SCHEMA,
      proxyUrl: loadVertexSettings().proxyUrl,
      token
    });
    if (state.caseState !== cs) return;
    const parsed = parseIhcReply(ans.text);
    if (!parsed.readable) throw new Error('Gemini returned an unreadable IHC consult; try again.');
    const vetted = vetIhcReply(parsed);
    state.ihc.result = { ...vetted, model: ans.model || 'gemini-4-neon', seconds: ans.seconds || 0 };
    recordAiEvent({ workflow: 'ihc', action: 'run', templateId: activeTemplateId(), model: ans.model || 'gemini-4-neon', seconds: ans.seconds || 0, count: vetted.nextStains.length });
    toast(`IHC consult ready (${vetted.differential.length} DDx, ${vetted.nextStains.length} stains)`);
  } catch (err) {
    if (state.caseState === cs) state.ihc.error = err.message || 'IHC consult failed.';
  } finally {
    if (state.ihc.caseState === cs) state.ihc.busy = false;
  }
  if (state.caseState === cs) renderReport();
}

async function insertIhcComment(draft) {
  const cs = state.caseState;
  if (!cs || !draft) return;
  const { appendIhcComment } = await loadAiIhc();
  const { prevComment, changed } = appendIhcComment(cs, draft);
  if (!changed) return;
  state.ihc.undo = { caseState: cs, prevComment };
  state.ihc.note = 'Inserted into Comment (Undo comment insert reverts it).';
  recordAiEvent({ workflow: 'ihc', action: 'applied', templateId: activeTemplateId(), tag: 'comment' });
  markDirty();
  render();
  toast('Inserted IHC paragraph into Comment');
}

function undoIhcComment() {
  const u = state.ihc.undo;
  const cs = state.caseState;
  if (!u || u.caseState !== cs) return;
  cs.comment = u.prevComment;
  recordAiEvent({ workflow: 'ihc', action: 'undone', templateId: activeTemplateId(), tag: 'comment' });
  state.ihc.undo = null;
  state.ihc.note = 'Reverted inserted IHC comment.';
  markDirty();
  render();
  toast('Reverted IHC comment');
}

// ---------- LIS macro / block key override ----------
const LIS_KEYS = { macro: { toggle: 'useLisMacro', label: 'macro' }, blockKey: { toggle: 'useLisBlockKey', label: 'block key' } };

/** Explain, under each pasted-text box, which text is printing in the report. */
function renderLisStatus(out) {
  const meta = state.caseState.meta;
  const nParts = state.caseState?.parts?.length || 1;
  const aiOn = aiEnabled();
  if (nodes.lis.macro.ai) {
    nodes.lis.macro.ai.hidden = !aiOn;
    if (!nodes.lis.macro.ai.disabled) {
      nodes.lis.macro.ai.textContent = nParts > 1 ? `Fill all ${nParts} parts with AI` : 'Fill with AI';
    }
  }
  if (nodes.lis.blockKey.ai) nodes.lis.blockKey.ai.hidden = !aiOn;
  if (!aiOn && nodes.lis.macro.aiUndo) nodes.lis.macro.aiUndo.hidden = true;
  if (!aiOn && nodes.lis.blockKey.aiUndo) nodes.lis.blockKey.aiUndo.hidden = true;
  for (const [key, { toggle, label }] of Object.entries(LIS_KEYS)) {
    const ui = nodes.lis[key];
    if (!ui.toggle) continue;
    if (ui.toggle.checked !== !!meta[toggle]) ui.toggle.checked = !!meta[toggle];
    const generated = out?.engineGenerated?.[key] !== undefined ? out.engineGenerated[key].trim() : generatedBlock(key);
    ui.generated.disabled = !generated;
    ui.clear.disabled = !(meta[key] || '').trim() && !meta[toggle];
    const src = out?.source?.[key];
    ui.status.textContent = {
      lis: `Pasted text prints instead of the generated ${label}.`,
      merged: `Generated ${label} prints, then the pasted text. Tick the box to replace it.`,
      typed: `No generated ${label} for this template; the pasted text prints.`,
      generated: meta[toggle] ? `Nothing pasted yet — the generated ${label} prints until you paste or Use generated.` : `Generated ${label} prints.`,
      none: ''
    }[src] || '';
    if (key === 'macro' && (meta.macro || '').trim() && state.macroFilled) ui.status.textContent += ` ${state.macroFilled} macro field${state.macroFilled === 1 ? '' : 's'} filled from the paste.`;
  }
}

/** The engine's own macro / block key for the current case, ignoring any pasted text. */
function generatedBlock(key) {
  if (state.lastOutCase === state.caseState && state.lastOut?.engineGenerated?.[key] !== undefined) {
    return state.lastOut.engineGenerated[key].trim();
  }
  try {
    const cs = { ...state.caseState, meta: { ...state.caseState.meta, [key]: '', [LIS_KEYS[key].toggle]: false } };
    return (generateCase(state.templates, cs)[key] || '').trim();
  } catch { return ''; }
}

let aiMacroUndo = null;

async function fillMacroWithAi() {
  const ui = nodes.lis.macro;
  const cs = state.caseState;
  if (!cs || !cs.parts?.length) return;
  const {
    EXTRACT_RESPONSE_SCHEMA, buildExtractPrompt, parseExtractReply, vetExtractedFields, applyExtractedFields,
    CASE_EXTRACT_RESPONSE_SCHEMA, buildCaseExtractPrompt, parseCaseExtractReply, vetCaseExtractedFields, applyCaseExtractedFields
  } = await loadAiExtract();
  const multi = cs.parts.length > 1;
  const part = activePart();
  const req = multi
    ? buildCaseExtractPrompt({
      parts: cs.parts,
      schemaFor: (p) => schemaOf(p),
      specimen: cs.meta?.specimen || '',
      clinical: cs.meta?.clinical || '',
      macro: cs.meta?.macro || ''
    })
    : buildExtractPrompt({
      schema: schemaOf(part),
      part,
      specimen: cs.meta?.specimen || '',
      clinical: cs.meta?.clinical || '',
      macro: cs.meta?.macro || ''
    });
  if (req.error) { ui.status.textContent = req.error; return toast(req.error); }
  const token = await getToken(state.config, { interactive: false }).catch(() => '');
  if (!token) {
    const msg = 'Sign in to Google first to use Fill with AI.';
    ui.status.textContent = msg;
    return toast(msg);
  }
  ui.ai.disabled = true;
  ui.ai.textContent = 'Extracting\u2026';
  ui.status.textContent = multi
    ? `Asking Gemini to extract specimen and macro fields across all ${cs.parts.length} parts\u2026`
    : 'Asking Gemini to extract specimen and macro fields\u2026';
  try {
    const ans = await vertexExtract({
      system: withAiRules(req.system),
      prompt: req.prompt,
      responseSchema: multi ? CASE_EXTRACT_RESPONSE_SCHEMA : EXTRACT_RESPONSE_SCHEMA,
      maxOutputTokens: multi ? 4096 : 2048,
      proxyUrl: loadVertexSettings().proxyUrl,
      token
    });
    if (state.caseState !== cs) return;
    if (multi) {
      const parsed = parseCaseExtractReply(ans.text);
      if (!parsed.readable) throw new Error('Gemini returned an unreadable multi-part extraction reply; try again.');
      const { byPart, totalApplied } = vetCaseExtractedFields(parsed, cs.parts, (p) => schemaOf(p));
      recordAiEvent({ workflow: 'macro', action: 'run', templateId: activeTemplateId(), model: ans.model || 'gemini-3.5-flash-lite', seconds: ans.seconds || 0, count: totalApplied });
      if (!totalApplied) {
        const msg = `Gemini (${ans.seconds || 0}s) found no new macro fields to fill across ${cs.parts.length} parts.`;
        ui.status.textContent = msg;
        return toast(msg);
      }
      const { snapshots } = applyCaseExtractedFields(cs.parts, (p) => schemaOf(p), (p) => templateOf(p).generator, byPart);
      aiMacroUndo = { caseState: cs, snapshots };
      if (ui.aiUndo) ui.aiUndo.hidden = false;
      markDirty();
      render();
      const perPart = byPart.map((e) => `(${e.label}) ${e.applied.length}`).join(', ');
      ui.status.textContent = `AI filled ${totalApplied} field${totalApplied === 1 ? '' : 's'} across ${byPart.length} part${byPart.length === 1 ? '' : 's'} (${ans.seconds || 0}s): ${perPart}.`;
      toast(`AI filled ${totalApplied} field${totalApplied === 1 ? '' : 's'} across ${byPart.length} part${byPart.length === 1 ? '' : 's'}`);
    } else {
      const s = schemaOf(part);
      const g = templateOf(part).generator;
      const parsed = parseExtractReply(ans.text);
      if (!parsed.readable) throw new Error('Gemini returned an unreadable extraction reply; try again.');
      const { applied } = vetExtractedFields(parsed, s, part);
      recordAiEvent({ workflow: 'macro', action: 'run', templateId: s.id, model: ans.model || 'gemini-3.5-flash-lite', seconds: ans.seconds || 0, count: applied.length });
      if (!applied.length) {
        const msg = `Gemini (${ans.seconds || 0}s) found no new macro fields to fill.`;
        ui.status.textContent = msg;
        return toast(msg);
      }
      const snap = applyExtractedFields(s, g, part, applied);
      aiMacroUndo = { caseState: cs, snapshots: [{ partIndex: state.activePart, ...snap }] };
      if (ui.aiUndo) ui.aiUndo.hidden = false;
      markDirty();
      render();
      const summary = applied.slice(0, 4).map((a) => `${a.label}: ${Array.isArray(a.after) ? a.after.join(', ') : a.after}`).join('; ');
      const more = applied.length > 4 ? ` (+${applied.length - 4} more)` : '';
      ui.status.textContent = `AI filled ${applied.length} field${applied.length === 1 ? '' : 's'} (${ans.seconds || 0}s): ${summary}${more}.`;
      toast(`AI filled ${applied.length} field${applied.length === 1 ? '' : 's'} in Part ${part.label}`);
    }
  } catch (err) {
    ui.status.textContent = err.message || 'AI extraction failed.';
    toast(err.message || 'AI extraction failed');
  } finally {
    ui.ai.disabled = false;
    const n = state.caseState?.parts?.length || 1;
    ui.ai.textContent = n > 1 ? `Fill all ${n} parts with AI` : 'Fill with AI';
  }
}

function undoMacroAi() {
  const u = aiMacroUndo;
  if (!u || u.caseState !== state.caseState || !u.snapshots?.length) return;
  let reverted = 0;
  for (const snap of u.snapshots) {
    const part = state.caseState.parts[snap.partIndex];
    if (!part || part.label !== snap.partLabel) continue;
    part.values = Object.fromEntries(snap.previous.map(([k, v]) => [k, Array.isArray(v) ? [...v] : v]));
    reverted++;
  }
  recordAiEvent({ workflow: 'macro', action: 'undone', templateId: activeTemplateId(), count: reverted });
  aiMacroUndo = null;
  if (nodes.lis.macro.aiUndo) nodes.lis.macro.aiUndo.hidden = true;
  markDirty();
  render();
  toast(reverted > 1 ? `Reverted AI fill across ${reverted} parts` : `Reverted AI fill on Part ${u.snapshots[0].partLabel}`);
}

let aiBlockKeyUndo = null;
const BLOCK_SEV = { critical: 'Critical', warn: 'Review', info: 'Note' };
const BLOCK_CAT = { margins: 'Margins', nodes: 'Nodes', blocks: 'Blocks', laterality: 'Laterality', lesion: 'Lesion', omission: 'Omission' };

function renderBlockCheckBox() {
  if (!aiEnabled()) return null;
  const mine = state.blockCheck.caseState === state.caseState;
  const busy = state.blockCheck.busy && mine;
  const error = mine ? state.blockCheck.error : '';
  const result = mine ? state.blockCheck.result : null;
  const note = mine ? state.blockCheck.note : '';
  const undo = mine ? state.blockCheck.undo : null;
  if (!busy && !error && !result && !note) return null;

  const open = (result?.checks || []).filter((c) => !state.blockCheck.dismissed.has(c.key));
  const nCrit = open.filter((c) => c.severity === 'critical').length;
  const nWarn = open.filter((c) => c.severity === 'warn').length;
  const counts = [nCrit ? `${nCrit} critical` : '', nWarn ? `${nWarn} to review` : '', open.length - nCrit - nWarn > 0 ? `${open.length - nCrit - nWarn} note${open.length - nCrit - nWarn === 1 ? '' : 's'}` : ''].filter(Boolean).join(' \u00b7 ');
  const summary = busy ? 'Gemini is reconciling blocks\u2026' : error ? 'did not run' : counts || 'all blocks reconciled';
  const cls = `checks proof ${error || nCrit ? 'has-error' : nWarn ? 'has-warn' : 'info-only'}`;
  const box = el('details', { class: cls },
    el('summary', {}, el('div', { class: 'checks-head' }, el('h3', { text: 'Gross-to-slide check' }), el('span', { class: 'muted', text: summary }))));
  const line = busy ? `Cleaning block key and reconciling cassettes against the form at ${clock(state.blockCheck.startedAt)}.`
    : result ? `${result.summary} (${result.model || 'gemini-3.8-flash'}, ${result.seconds || 0}s)` : '';
  if (line) box.append(el('p', { class: 'proof-line', text: line }));
  if (error) box.append(el('p', { class: 'proof-error', role: 'alert', text: error }));
  if (note) {
    box.append(el('div', { class: 'proof-note', role: 'status' }, el('p', { text: note }),
      el('button', { type: 'button', class: 'btn ghost small', text: 'OK', onclick: () => { state.blockCheck.note = ''; renderReport(); } })));
  }
  if (open.length) {
    box.append(el('ul', { class: 'proof-list' }, ...open.map((c) => blockCheckRow(c))));
  }
  const bar = el('div', { class: 'proof-bar' });
  bar.append(el('button', { type: 'button', class: 'btn small ai-btn', text: busy ? 'Checking\u2026' : 'Re-check blocks', disabled: busy, onclick: () => runBlockKeyAi() }));
  if (undo) bar.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Undo last fix', onclick: () => undoBlockCheckFix() }));
  bar.append(el('button', { type: 'button', class: 'btn ghost small', text: '+ Rule', title: 'Add a personal AI preference rule', onclick: () => promptAddAiRule() }));
  box.append(bar);
  box.open = localStorage.getItem('signout.blockCheck') !== 'closed';
  box.addEventListener('toggle', () => localStorage.setItem('signout.blockCheck', box.open ? 'open' : 'closed'));
  return box;
}

function blockCheckRow(c) {
  const sev = BLOCK_SEV[c.severity] || 'Review';
  const cat = BLOCK_CAT[c.category] || c.category;
  const head = el('span', { class: 'proof-kind', text: `${sev} \u00b7 ${cat}` });
  const body = el('span', { class: 'proof-text' }, el('strong', { text: c.title }), ` \u2014 ${c.detail}`);
  if (c.fieldPatch) {
    const fp = c.fieldPatch;
    const fmt = (v) => (Array.isArray(v) ? (v.length ? v.join(', ') : '(none)') : (v === '' || v === undefined ? '(blank)' : String(v)));
    body.append(' ', el('span', { class: 'muted', text: `[Part ${fp.partLabel} · ${fp.fieldLabel}: ` }), el('del', { text: fmt(fp.before) }), ' \u2192 ', el('ins', { text: fmt(fp.after) }), el('span', { class: 'muted', text: ']' }));
  }
  const actions = el('span', { class: 'proof-actions' });
  if (c.fieldPatch) {
    actions.append(el('button', { type: 'button', class: 'btn small', text: 'Apply to form', title: 'Write this fix straight into the form', onclick: () => applyBlockCheckFix(c) }));
    actions.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Jump', title: `Focus ${c.fieldPatch.fieldLabel} on Part ${c.fieldPatch.partLabel}`, onclick: () => {
      state.activePart = c.fieldPatch.partIndex;
      render();
      focusFieldNode(fieldNode(c.fieldPatch.fieldId));
    } }));
  }
  const fKey = `block:${c.key}`;
  actions.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Flag', title: 'Flag bad block-key item or save a personal rule', onclick: () => { aiFlag.key = aiFlag.key === fKey ? '' : fKey; renderReport(); } }));
  actions.append(el('button', { type: 'button', class: 'btn ghost small', text: 'Dismiss', onclick: () => { state.blockCheck.dismissed.add(c.key); recordAiEvent({ workflow: 'block-key', action: 'dismissed', templateId: activeTemplateId(), tag: c.category }); renderReport(); } }));
  const picker = flagPickerRow({ workflow: 'block-key', key: fKey, model: state.blockCheck.result?.model || 'gemini-3.8-flash', tag: c.category, suggestedRule: `In block-key check, do not flag: ${c.title}` });
  const itemCls = c.severity === 'critical' ? 'flag' : c.fieldPatch ? 'edit' : 'look';
  return el('li', { class: `proof-item ${itemCls}` }, head, body, actions, picker);
}

async function runBlockKeyAi() {
  const ui = nodes.lis.blockKey;
  const cs = state.caseState;
  if (!cs || !cs.parts?.length) return;
  if (state.blockCheck.busy) return toast('Block-key check is already running');
  const { BLOCK_KEY_RESPONSE_SCHEMA, buildBlockKeyPrompt, parseBlockKeyReply, vetBlockKeyReply } = await loadAiBlockKey();
  const sections = reportSections(state.lastOut || {});
  const req = buildBlockKeyPrompt({ caseState: cs, parts: cs.parts, schemaFor: (p) => schemaOf(p), sections });
  if (req.error) { if (ui.status) ui.status.textContent = req.error; return toast(req.error); }
  const token = await getToken(state.config, { interactive: false }).catch(() => '');
  if (!token) {
    const msg = 'Sign in to Google first to clean and check block keys with AI.';
    if (ui.status) ui.status.textContent = msg;
    return toast(msg);
  }
  if (ui.ai) { ui.ai.disabled = true; ui.ai.textContent = 'Checking\u2026'; }
  if (ui.status) ui.status.textContent = 'Cleaning block key and checking gross-to-slide concordance\u2026';
  state.blockCheck = { busy: true, error: '', caseState: cs, startedAt: Date.now(), result: null, dismissed: new Set(), undo: null, note: '' };
  renderReport();
  try {
    const ans = await vertexDraft({
      system: withAiRules(req.system),
      prompt: req.prompt,
      responseSchema: BLOCK_KEY_RESPONSE_SCHEMA,
      maxOutputTokens: 4096,
      proxyUrl: loadVertexSettings().proxyUrl,
      token
    });
    if (state.caseState !== cs) return;
    const parsed = parseBlockKeyReply(ans.text);
    if (!parsed.readable) throw new Error('Gemini returned an unreadable block-key check; try again.');
    const vetted = vetBlockKeyReply(parsed, cs.parts, (p) => schemaOf(p));
    if (vetted.cleanedBlockKey && vetted.cleanedBlockKey !== (cs.meta.blockKey || '').trim()) {
      aiBlockKeyUndo = { caseState: cs, prevText: cs.meta.blockKey || '', prevToggle: !!cs.meta.useLisBlockKey };
      cs.meta.blockKey = vetted.cleanedBlockKey;
      cs.meta.useLisBlockKey = true;
      if (nodes.meta.blockKey) nodes.meta.blockKey.value = vetted.cleanedBlockKey;
      if (ui.aiUndo) ui.aiUndo.hidden = false;
      markDirty();
    }
    state.blockCheck.result = { ...vetted, model: ans.model || 'gemini-3.8-flash', seconds: ans.seconds || 0 };
    recordAiEvent({ workflow: 'block-key', action: 'run', templateId: activeTemplateId(), model: ans.model || 'gemini-3.8-flash', seconds: ans.seconds || 0, count: vetted.checks.length });
    const n = vetted.checks.length;
    toast(n ? `Block key checked: ${n} item${n === 1 ? '' : 's'} to review` : 'Block key cleaned and reconciled');
  } catch (err) {
    if (state.caseState === cs) state.blockCheck.error = err.message || 'Block-key check failed.';
    if (ui.status) ui.status.textContent = err.message || 'Block-key check failed.';
    toast(err.message || 'Block-key check failed');
  } finally {
    if (state.blockCheck.caseState === cs) state.blockCheck.busy = false;
    if (ui.ai) { ui.ai.disabled = false; ui.ai.textContent = 'Clean & check with AI'; }
  }
  if (state.caseState === cs) { renderReport(); cacheCase(cs); }
}

function undoBlockKeyAi() {
  const u = aiBlockKeyUndo;
  const cs = state.caseState;
  if (!u || u.caseState !== cs) return;
  cs.meta.blockKey = u.prevText;
  cs.meta.useLisBlockKey = u.prevToggle;
  if (nodes.meta.blockKey) nodes.meta.blockKey.value = u.prevText;
  recordAiEvent({ workflow: 'block-key', action: 'undone', templateId: activeTemplateId(), tag: 'clean' });
  aiBlockKeyUndo = null;
  if (nodes.lis.blockKey.aiUndo) nodes.lis.blockKey.aiUndo.hidden = true;
  markDirty();
  renderReport();
  cacheCase(cs);
  toast('Reverted AI block-key clean');
}

async function applyBlockCheckFix(c) {
  const cs = state.caseState;
  const fp = c.fieldPatch;
  if (!cs || !fp) return;
  const part = cs.parts[fp.partIndex];
  if (!part) return toast('Target part no longer exists');
  const { applyBlockKeyFieldPatch } = await loadAiBlockKey();
  const snap = applyBlockKeyFieldPatch(schemaOf(part), templateOf(part).generator, part, fp);
  state.blockCheck.undo = { caseState: cs, partIndex: fp.partIndex, ...snap };
  state.blockCheck.dismissed.add(c.key);
  state.blockCheck.note = `Updated Part ${fp.partLabel} · ${fp.fieldLabel} in the form (Undo last fix reverts it).`;
  state.activePart = fp.partIndex;
  recordAiEvent({ workflow: 'block-key', action: 'applied', templateId: templateIdOf(cs, part), tag: c.category });
  markDirty();
  render();
  toast(`Updated ${fp.fieldLabel} in Part ${fp.partLabel}`);
}

function undoBlockCheckFix() {
  const u = state.blockCheck.undo;
  const cs = state.caseState;
  if (!u || u.caseState !== cs) return;
  const part = cs.parts[u.partIndex];
  if (part && part.label === u.partLabel) {
    part.values = Object.fromEntries(u.previous.map(([k, v]) => [k, Array.isArray(v) ? [...v] : v]));
  }
  recordAiEvent({ workflow: 'block-key', action: 'undone', templateId: activeTemplateId(), tag: 'fix' });
  state.blockCheck.undo = null;
  state.blockCheck.note = 'Reverted the last gross-to-slide fix.';
  markDirty();
  render();
  toast('Reverted gross-to-slide fix');
}

function initLis() {
  nodes.lis.macro.ai?.addEventListener('click', () => fillMacroWithAi());
  nodes.lis.macro.aiUndo?.addEventListener('click', () => undoMacroAi());
  nodes.lis.blockKey.ai?.addEventListener('click', () => runBlockKeyAi());
  nodes.lis.blockKey.aiUndo?.addEventListener('click', () => undoBlockKeyAi());
  for (const [key, { toggle, label }] of Object.entries(LIS_KEYS)) {
    const ui = nodes.lis[key];
    if (!ui.toggle) continue;
    ui.toggle.addEventListener('change', (e) => {
      markDirty(); state.caseState.meta[toggle] = e.target.checked; renderReport(); cacheCase(state.caseState);
    });
    ui.generated.addEventListener('click', () => {
      const text = generatedBlock(key);
      if (!text) return toast(`No generated ${label} for this case`);
      const current = (state.caseState.meta[key] || '').trim();
      if (current && current !== text && !window.confirm(`Replace the pasted ${label} with the generated text?`)) return;
      markDirty();
      state.caseState.meta[key] = text;
      state.caseState.meta[toggle] = true;
      nodes.meta[key].value = text;
      autoSizeMetaTextareas();
      renderReport(); cacheCase(state.caseState);
      nodes.meta[key].focus();
      toast(`Generated ${label} copied — edit it freely; it no longer follows the fields`);
    });
    ui.clear.addEventListener('click', () => {
      markDirty();
      state.caseState.meta[key] = '';
      state.caseState.meta[toggle] = false;
      nodes.meta[key].value = '';
      autoSizeMetaTextareas();
      if (key === 'macro') { applyMacro(); render(); } else renderReport();
      cacheCase(state.caseState);
    });
  }
}

async function doCopy(text, label) {
  const ok = await copyText(text);
  toast(ok ? `${label} copied` : 'Copy failed');
}

// ---------- LIS clipboard bridge (src/lisbridge.js, docs/specs/lis-bridge.md) ----------
// The LIS runs over Citrix, so nothing can read or write its fields directly and the clipboard is
// the whole interface. Out: every block as one marked payload the AHK script walks into the fields.
// In: the clipboard read into the case, either as a marked payload from the script or, for a plain
// copy done by hand, into the next empty box.

/** Copy Microscopic examination + Diagnosis (default) or full report blocks as the marked LIS payload. */
async function copyForLis(targetKeys = MICRO_DX_KEYS) {
  const out = state.lastOut;
  const keys = payloadKeys(out || {}, targetKeys);
  const microDxOnly = targetKeys === MICRO_DX_KEYS;
  if (!keys.length) return toast(microDxOnly ? 'No Microscopic examination or Diagnosis to copy yet' : 'Nothing in the report to copy yet');
  const r = state.lastReadiness;
  if (r?.band === 'blocked' || r?.blockingCount > 0) {
    const first = r.blocking?.[0];
    const detail = first ? `\n\nFirst blocking item: ${first.label}` : '';
    const bandLabel = r.label || 'Not ready';
    if (!window.confirm(`Readiness is ${bandLabel} (${r.score}/100, ${r.blockingCount} blocking item${r.blockingCount === 1 ? '' : 's'}).${detail}\n\nCopy for LIS anyway?`)) return;
  }
  // Open proofreading suggestions are asked about once: the same ones do not ask again.
  const { sections, record, items } = proofView(out);
  const open = items.map((i) => i.key).join(' ');
  if (items.length && state.proof.copyAnyway !== open) {
    if (!window.confirm(`${items.length} proofreading suggestion${items.length === 1 ? ' is' : 's are'} still open. Copy for LIS anyway?`)) return;
    state.proof.copyAnyway = open;
  }
  const ok = await copyText(buildPayload(out, keys));
  if (!ok) return toast('Copy failed');
  const changed = record?.at ? changedSince(record, sections).map((k) => sectionOf(k)?.label || k) : [];
  const hint = microDxOnly ? ' — in LIS (Microscopic examination), press Ctrl+Alt+F' : '';
  toast(festiveMsg('copyLis', `${keys.length} block${keys.length === 1 ? '' : 's'} on the clipboard: ${keys.map(payloadLabel).join(', ')}${changed.length ? `. Changed since proofreading: ${changed.join(', ')}` : ''}${hint}`));
}

/** Apply harvested text to the case meta and refresh whatever depends on it. */
function applyCapture(fields) {
  const cs = state.caseState;
  markDirty();
  for (const [key, text] of Object.entries(fields)) {
    const val = key === 'accession' ? (normaliseAccession(text) || text.trim()) : text;
    cs.meta[key] = val;
    if (nodes.meta[key]) nodes.meta[key].value = val;
  }
  if (typeof fields.macro === 'string' && fields.macro.trim()) cs.meta.useLisMacro = true;
  autoSizeMetaTextareas();
  // A captured macro refills the macro fields the same way a typed one does; a captured specimen
  // re-runs the intake strip. Everything else only changes the report.
  if (fields.macro !== undefined) { applyMacro(); render(); }
  else {
    if (fields.accession !== undefined) renderSaveStatus();
    renderIntake();
    renderReport();
  }
  cacheCase(cs);
}

function clearLisDuplicateBanner() {
  state.lisDup = null;
  if (nodes.lisDupBanner) {
    nodes.lisDupBanner.hidden = true;
    nodes.lisDupBanner.replaceChildren();
  }
}

async function openFromLisDuplicate({ merge = false } = {}) {
  const dup = state.lisDup;
  if (!dup?.hit) return;
  const target = normaliseAccession(dup.hit.accession);
  if (!target) return;
  const driveGate = checkDriveAllowed();
  if (!driveGate.allowed) { toast(driveGate.reason); return; }

  // If the user had real unsaved edits BEFORE the LIS capture, confirm before replacing their work.
  if (!dup.wasBlankBeforeCapture && state.contentDirty) {
    const label = dup.prevAccession || 'this draft';
    if (!window.confirm(`Discard unsaved changes to ${label} and open saved ${dup.hit.accession}?`)) return;
  }
  if (!isSignedIn() || !state.config?.clientId) {
    toast('Sign in with Google to open saved cases from Drive');
    return;
  }

  toast(`Opening ${dup.hit.accession}…`);
  try {
    const cs = await driveOpen(state.config, target);
    const ids = templatesInUse(cs);
    if (!ids.every((id) => entryOf(id))) {
      toast(`Could not open ${dup.hit.accession}: its template is not installed`);
      return;
    }
    await ensureTemplates(ids);
    let mergedKeys = [];
    if (merge && dup.capturedFields) {
      ({ mergedKeys } = mergeCapturedFieldsIntoCase(cs, dup.capturedFields));
    }
    markAllPopulatedTouched(cs);
    setCase(cs, 0);
    if (mergedKeys.length) {
      if (mergedKeys.includes('macro')) applyMacro();
      markDirty();
      cacheCase(state.caseState);
      render();
      toast(`Opened ${dup.hit.accession} & merged LIS ${mergedKeys.map(captureLabel).join(', ')}`);
    } else {
      toast(`Opened saved ${dup.hit.accession}`);
    }
  } catch (err) {
    toast(err?.message || `Could not open ${dup.hit.accession}`);
  }
}

function renderLisDuplicateBanner() {
  const box = nodes.lisDupBanner;
  if (!box) return;
  const dup = state.lisDup;
  if (!dup?.hit) {
    box.hidden = true;
    box.replaceChildren();
    return;
  }
  const hit = dup.hit;
  const stKey = statusOf(hit.status) || 'draft';
  const tplText = String(hit.template || '').split('+').map((id) => entryOf(id.trim())?.label || id.trim()).filter(Boolean).join(' + ');
  const partsLabel = `${hit.parts || '1'} part${String(hit.parts) === '1' ? '' : 's'}`;
  const hasMergeable = Boolean(dup.capturedFields && ['specimen', 'clinical', 'macro', 'blockKey'].some((k) => String(dup.capturedFields[k] || '').trim()));

  box.hidden = false;
  box.replaceChildren(
    el('div', { class: 'lis-dup-head' },
      el('div', { class: 'lis-dup-info' },
        el('strong', { class: 'mono', text: hit.accession }),
        el('span', { text: ' is already saved in Drive' }),
        hit.isOnHold ? el('span', { class: 'readiness-pill is-warn', text: 'On hold' }) : null,
        el('span', { class: 'ci-status', 'data-status': stKey, text: STATUS_LABEL[stKey] }),
        el('span', { class: 'muted lis-dup-meta', text: [tplText, partsLabel, hit.updated ? relTime(hit.updated) : ''].filter(Boolean).join(' · ') })
      ),
      el('button', {
        type: 'button',
        class: 'lis-dup-close',
        'aria-label': 'Dismiss existing-case notice',
        title: 'Dismiss and keep drafting here',
        text: '×',
        onclick: clearLisDuplicateBanner
      })
    ),
    el('div', { class: 'lis-dup-actions' },
      el('button', {
        type: 'button',
        class: 'btn small primary',
        id: 'btn-lis-dup-open',
        text: 'Open saved draft',
        onclick: () => openFromLisDuplicate({ merge: false })
      }),
      hasMergeable ? el('button', {
        type: 'button',
        class: 'btn small',
        id: 'btn-lis-dup-merge',
        text: 'Open & merge LIS macro/history',
        title: 'Open the saved Drive case and merge newly captured LIS macro, clinical history, or specimen text without losing saved histology/holds',
        onclick: () => openFromLisDuplicate({ merge: true })
      }) : null,
      el('button', {
        type: 'button',
        class: 'btn ghost small',
        text: 'Keep new',
        onclick: clearLisDuplicateBanner
      })
    )
  );
}

function checkCapturedDuplicate(fields, { wasBlankBeforeCapture, prevAccession, prevInDrive }) {
  const capAcc = normaliseAccession(fields?.accession);
  if (!capAcc || !canLookupDriveCases()) {
    clearLisDuplicateBanner();
    return;
  }
  const evaluate = (rows) => {
    const hit = detectCapturedDuplicate({
      capturedAccession: capAcc,
      currentAccession: prevAccession,
      currentInDrive: prevInDrive,
      cases: rows
    });
    if (!hit) { clearLisDuplicateBanner(); return; }
    state.lisDup = { hit, capturedFields: { ...fields }, wasBlankBeforeCapture, prevAccession };
    renderLisDuplicateBanner();
  };

  if (state.cases.length > 0) {
    evaluate(state.cases);
    return;
  }
  if (!isSignedIn() || !state.config?.clientId) return;
  listCases(state.config, gfetchQuiet).then((rows) => {
    state.cases = rows;
    state.casesAccount = canonicalEmail(currentUser());
    if (normaliseAccession(state.caseState?.meta?.accession) === capAcc) evaluate(rows);
  }).catch(() => {});
}

/** Read the clipboard into the case. Reports what landed, and what the paste looked like. */
async function captureFromLis() {
  let text = '';
  try {
    text = await navigator.clipboard.readText();
  } catch {
    // Reading needs permission the browser only grants on a gesture in a secure context; a denial is
    // not recoverable from here, so say what to do instead of failing mutely.
    return setCaptureStatus('The browser would not let the app read the clipboard. Paste into the boxes directly (Ctrl+V).', true);
  }
  if (!text.trim()) return setCaptureStatus('The clipboard is empty.', true);

  const { fields, found, unknown, marked } = parseHarvest(text);

  if (!marked) {
    // A plain copy out of one LIS field: no markers to route on, so it fills the next empty box.
    const target = nextCaptureTarget(state.caseState.meta);
    if (!target) return setCaptureStatus('Every box already has text. Clear one first, or paste into it directly.', true);
    applyCapture({ [target]: fields.specimen || text.trim() });
    return setCaptureStatus(`Captured into ${captureLabel(target)}. Copy the next field in the LIS and click again.`);
  }

  if (!found.length) return setCaptureStatus(`Nothing recognised in that payload${unknown.length ? ` (markers: ${unknown.join(', ')})` : ''}.`, true);
  const preState = {
    wasBlankBeforeCapture: !state.contentDirty && !state.caseState?.drive?.savedAt,
    prevAccession: state.committedAccession || normaliseAccession(state.caseState?.meta?.accession),
    prevInDrive: !!state.caseState?.drive?.savedAt
  };
  applyCapture(fields);
  const note = unknown.length ? ` Ignored: ${unknown.join(', ')}.` : '';
  setCaptureStatus(`Captured ${found.map(captureLabel).join(', ')}.${note}`, !!unknown.length);
  warnOnCapture(fields);
  checkCapturedDuplicate(fields, preState);
}

const CAPTURE_LABELS = { accession: 'Accession', specimen: 'Specimen', clinical: 'Clinical history', macro: 'Macroscopic', blockKey: 'Block key' };
function captureLabel(key) { return CAPTURE_LABELS[key] || key; }

function setCaptureStatus(msg, warn = false) {
  const node = nodes.lisCaptureStatus;
  if (!node) return;
  node.textContent = msg;
  node.classList.toggle('warn', !!warn);
  // The hint tells you the button exists; once it has been used the status is the more useful line,
  // and two lines of grey text under one button is one too many.
  if (nodes.lisHint) nodes.lisHint.hidden = !!msg;
}

/** Identifiers checked at capture, not only at save: this text came straight out of the LIS. */
function warnOnCapture(fields) {
  const warnings = phiWarnings(Object.fromEntries(Object.entries(fields).map(([k, v]) => [captureLabel(k), v])));
  if (warnings.length) toast(`Possible patient identifiers captured — ${warnings.join('; ')}`);
}


// ---------- specimen intake (LIS paste -> parts) ----------
// The Specimen box is parsed on every keystroke; the strip below it shows one row per part with
// the suggested template (dropdown: candidates first, then every template). Parts come from "(A)"
// markers when the paste has them and otherwise from the lines and spaceless commas the LIS writes,
// so a single specimen ("Antrum") is a part without needing a letter. "Build parts"
// replaces the case's parts, pre-fills what the LIS line tells us and derives the case title.
const intake = { key: '', raw: '', rows: [], picks: {}, userPicks: new Set(), allFrozen: false, savedPicks: null, built: false, aiBusy: false, aiNote: '' };   // picks: label -> template id in the strip; userPicks: labels the user changed; built: collapsed after Build

function intakeNodes() { return { box: nodes.meta.specimen, strip: $('#intake-preview') }; }

async function parseIntakeWithAi() {
  const { INTAKE_RESPONSE_SCHEMA, isComplexIntake, buildIntakePrompt, parseIntakeReply, vetIntakeParts } = await loadAiExtract();
  const meta = state.caseState?.meta || {};
  const raw = meta.specimen || '';
  const req = buildIntakePrompt({ raw, clinical: meta.clinical || '', macro: meta.macro || '', manifest: state.manifest });
  if (req.error) return toast(req.error);
  const token = await getToken(state.config, { interactive: false }).catch(() => '');
  if (!token) {
    intake.aiNote = 'Sign in to Google first to parse specimen lists with AI.';
    renderIntake();
    return toast(intake.aiNote);
  }
  const complex = isComplexIntake({ raw, clinical: meta.clinical || '', macro: meta.macro || '', parsedParts: parseIntake(raw).parts });
  intake.aiBusy = true;
  intake.aiNote = complex ? 'Asking Gemini 4 Neon (complex multi-part)\u2026' : 'Asking Gemini 3.8 Flash to split parts and match templates\u2026';
  renderIntake();
  try {
    const callOpts = {
      system: withAiRules(req.system),
      prompt: req.prompt,
      responseSchema: INTAKE_RESPONSE_SCHEMA,
      thinkingLevel: 'LOW',
      maxOutputTokens: 2048,
      proxyUrl: loadVertexSettings().proxyUrl,
      token
    };
    const ans = complex
      ? await vertexAudit({ ...callOpts, timeout: 60000 })
      : await vertexDraft(callOpts);
    if ((state.caseState?.meta?.specimen || '') !== raw) return;
    const parsedReply = parseIntakeReply(ans.text);
    if (!parsedReply.readable) throw new Error('Gemini returned an unreadable specimen list; try again.');
    const { parsed, rows } = vetIntakeParts(parsedReply, state.manifest, meta.clinical || '');
    recordAiEvent({ workflow: 'intake', action: 'run', model: ans.model || (complex ? 'gemini-4-neon' : 'gemini-3.8-flash'), seconds: ans.seconds || 0, count: rows.length });
    if (!rows.length) {
      intake.aiNote = `Gemini (${ans.seconds || 0}s) found no specimen parts.`;
      return toast(intake.aiNote);
    }
    intake.parsed = parsed;
    intake.rows = rows;
    intake.userPicks = new Set();
    intake.allFrozen = false;
    intake.savedPicks = null;
    intake.picks = Object.fromEntries(rows.map((r) => [r.label, r.templateId]));
    intake.built = false;
    intake.aiNote = `AI parsed ${rows.length} part${rows.length === 1 ? '' : 's'} (${ans.seconds || 0}s) — review and click Build parts.`;
    toast(`AI parsed ${rows.length} part${rows.length === 1 ? '' : 's'}`);
  } catch (err) {
    intake.aiNote = err.message || 'AI specimen parsing failed.';
    toast(intake.aiNote);
  } finally {
    intake.aiBusy = false;
    renderIntake();
  }
}

function renderIntake() {
  const { strip } = intakeNodes();
  if (!strip) return;
  const meta = state.caseState?.meta || {};
  const raw = meta.specimen || '';
  if (!raw.trim()) { strip.hidden = true; strip.replaceChildren(); intake.key = ''; intake.raw = ''; intake.rows = []; intake.picks = {}; intake.userPicks = new Set(); intake.allFrozen = false; intake.savedPicks = null; intake.built = false; intake.aiNote = ''; return; }
  const key = `${raw}\u0000${meta.clinical || ''}`;
  if (key !== intake.key) {
    const parsed = parseIntake(raw);
    const history = [parsed.history, meta.clinical || ''].filter(Boolean).join('\n');
    intake.parsed = parsed;
    intake.rows = matchParts(parsed, history, state.manifest);
    if (raw !== intake.raw) { intake.userPicks = new Set(); intake.allFrozen = false; intake.savedPicks = null; intake.built = false; intake.aiNote = ''; }   // a new list: forget manual picks and re-expand
    intake.picks = Object.fromEntries(intake.rows.map((r) => [r.label, intake.userPicks.has(r.label) && entryOf(intake.picks[r.label]) ? intake.picks[r.label] : r.templateId]));
    intake.key = key;
    intake.raw = raw;
  }
  const { rows, parsed } = intake;
  if (intake.built) {
    strip.replaceChildren(el('div', { class: 'intake-foot built' },
      el('span', { class: 'muted', text: `${rows.length} part${rows.length === 1 ? '' : 's'} built from the specimen list` }),
      el('button', { type: 'button', class: 'btn ghost small', text: 'Show list', onclick: () => { intake.built = false; renderIntake(); } })));
    strip.hidden = false;
    return;
  }
  const TIER = { confident: ['✓', 'Confident match'], choose: ['?', 'Close call — check the template'], none: ['—', 'No matching template: generic free-text form'] };
  const q = String(intake.filter || '').trim().toLowerCase();
  const matchesFilter = (t) => !q || [t.name, t.shortName, t.id, t.organ, t.system, ...(t.aliases || [])].some((s) => String(s || '').toLowerCase().includes(q));
  const allOpts = state.manifest.filter((t) => t.id !== GENERIC_ID).slice().sort((a, b) => a.name.localeCompare(b.name));
  const filteredOpts = q ? allOpts.filter(matchesFilter) : allOpts;
  const buildTable = () => el('table', {}, ...rows.map((r) => {
    const pickedId = intake.picks[r.label] || GENERIC_ID;
    const cands = r.candidates.filter((c) => c.score >= 0).map((c) => entryOf(c.id)).filter(Boolean);
    const restPool = filteredOpts.filter((t) => !cands.some((c) => c.id === t.id));
    if (pickedId !== GENERIC_ID && !cands.some((c) => c.id === pickedId) && !restPool.some((c) => c.id === pickedId)) {
      const cur = entryOf(pickedId);
      if (cur) restPool.unshift(cur);
    }
    const sel = el('select', { class: 'input', 'aria-label': `Template for part ${r.label}`, onchange: (e) => { syncSelectTitle(e.target); intake.picks[r.label] = e.target.value; intake.userPicks.add(r.label); renderIntake(); } },
      el('option', { value: GENERIC_ID, text: 'Generic (free text)' }),
      ...(cands.length ? [el('optgroup', { label: 'Suggested' }, ...cands.map((t) => el('option', { value: t.id, text: t.name })))] : []),
      el('optgroup', { label: q ? `Matching (${restPool.length})` : 'All templates' }, ...restPool.map((t) => el('option', { value: t.id, text: t.name })))
    );
    sel.value = pickedId;
    syncSelectTitle(sel);
    const pickBtn = el('button', {
      type: 'button',
      class: 'btn ghost small intake-pick-btn',
      title: `Search templates for (${r.label})`,
      'aria-label': `Search templates for part ${r.label}`,
      text: '⌕',
      onclick: () => openPalette({
        placeholder: `Search template for (${r.label}) ${r.text}`,
        onPick: (t) => {
          intake.picks[r.label] = t.id;
          intake.userPicks.add(r.label);
          renderIntake();
        }
      })
    });
    const [mark, tip] = TIER[r.tier] || TIER.none;
    return el('tr', {},
      el('td', { class: 'letter', text: `(${r.label})` }),
      el('td', { class: 'text', text: r.text, title: r.aiReason ? `${r.raw} — ${r.aiReason}` : r.raw }),
      el('td', { class: 'pick' }, el('div', { class: 'intake-pick-wrap' }, sel, pickBtn)),
      el('td', { class: `tier tier-${r.tier}`, text: mark, title: r.aiReason || tip }));
  }));
  const hasParts = rows.length > 0;
  const filterInput = el('input', {
    type: 'search',
    id: 'intake-tpl-search',
    class: 'input intake-search',
    placeholder: 'Filter template dropdowns (e.g. ovary, peritoneum, appendix, lung)…',
    'aria-label': 'Filter template dropdowns',
    value: intake.filter || '',
    oninput: (e) => {
      intake.filter = e.target.value;
      const pos = e.target.selectionStart;
      renderIntake();
      const fresh = $('#intake-tpl-search');
      if (fresh) { fresh.focus(); if (pos !== null) fresh.setSelectionRange(pos, pos); }
    }
  });
  const filterBar = hasParts ? el('div', { class: 'intake-search-bar' },
    filterInput,
    q ? el('span', { class: 'muted', text: `${filteredOpts.length} match${filteredOpts.length === 1 ? '' : 'es'}` }) : null,
    q ? el('button', { type: 'button', class: 'btn ghost small', text: 'Clear', onclick: () => { intake.filter = ''; renderIntake(); } }) : null) : null;
  const replacing = partsTouched();
  const build = el('button', { type: 'button', class: 'btn primary small', id: 'btn-build-parts', text: replacing ? 'Replace parts' : 'Build parts', disabled: !hasParts || intake.aiBusy, onclick: () => buildPartsFromIntake().catch((e) => toast(e.message)) });
  const allFrozen = hasParts && rows.every((r) => intake.picks[r.label] === 'frozen_section');
  intake.allFrozen = allFrozen;
  const allFrozenBtn = hasParts && entryOf('frozen_section')
    ? el('button', {
      type: 'button',
      id: 'btn-intake-all-frozen',
      class: 'btn small' + (allFrozen ? ' intake-frozen-on' : ' ghost'),
      'aria-pressed': String(allFrozen),
      disabled: intake.aiBusy,
      text: 'All rows frozen',
      title: 'Switch every specimen row to Frozen section (FS requests rarely say "frozen"); click again to restore auto-matched templates',
      onclick: () => {
        if (!allFrozen) {
          intake.savedPicks = { picks: { ...intake.picks }, userPicks: new Set(intake.userPicks) };
          for (const r of rows) {
            intake.picks[r.label] = 'frozen_section';
            intake.userPicks.add(r.label);
          }
          intake.allFrozen = true;
        } else {
          if (intake.savedPicks) {
            intake.picks = Object.fromEntries(rows.map((r) => [r.label, intake.savedPicks.picks[r.label] ?? r.templateId]));
            intake.userPicks = new Set(intake.savedPicks.userPicks);
          } else {
            intake.picks = Object.fromEntries(rows.map((r) => [r.label, r.templateId]));
            intake.userPicks = new Set();
          }
          intake.savedPicks = null;
          intake.allFrozen = false;
        }
        renderIntake();
      }
    })
    : null;
  const aiBtn = aiEnabled() ? el('button', { type: 'button', class: 'btn small ai-btn', id: 'btn-intake-ai', text: intake.aiBusy ? 'Parsing\u2026' : 'Parse with AI', disabled: intake.aiBusy, title: 'Use Gemini (Vertex AI) to split messy multi-part lists and pick the best template for each part', onclick: () => parseIntakeWithAi() }) : null;
  const summary = intake.aiNote || (hasParts ? `${rows.length} part${rows.length === 1 ? '' : 's'} · ${rows.filter((r) => r.tier === 'confident').length} confident · ${rows.filter((r) => intake.picks[r.label] === GENERIC_ID).length} generic` : '');
  const warns = [...(parsed?.warnings || [])];
  const foot = el('div', { class: 'intake-foot' }, build, allFrozenBtn, aiBtn, el('span', { class: 'muted', text: summary }),
    ...warns.map((w) => el('span', { class: 'intake-warn', text: w })));
  strip.replaceChildren(...(hasParts ? [filterBar, buildTable()] : []), foot);
  strip.hidden = false;
}

/** True when the case already has more than one part, or a part whose values differ from the template defaults. */
function partsTouched() {
  const cs = state.caseState;
  if (!cs?.parts?.length) return false;
  if (cs.parts.length > 1) return true;
  return cs.parts.some((p) => state.templates[templateIdOf(cs, p)] && JSON.stringify(p.values) !== JSON.stringify(createPart(schemaOf(p), 0).values));
}

async function buildPartsFromIntake() {
  const { rows, parsed } = intake;
  if (!rows.length) return;
  const cs = state.caseState;
  if (partsTouched() && !confirm(`Replace the current ${cs.parts.length} part${cs.parts.length === 1 ? '' : 's'} with ${rows.length} from the specimen list?`)) return;
  const ids = rows.map((r) => intake.picks[r.label] || GENERIC_ID);
  await ensureTemplates(ids);
  const counts = {};
  const parts = rows.map((r, i) => {
    const id = ids[i];
    const { schema: s } = state.templates[id];
    const own = counts[id] || 0; counts[id] = own + 1;
    const part = { ...createPart(s, own), label: r.label, templateId: id, lis: r.raw };
    prefillFromLine(s, part, r, own);
    return part;
  });
  cs.parts = parts;
  cs.caseTitle = deriveTitle(parsed.parts);
  applyMacro();
  for (const id of new Set(ids)) noteUsed(id);
  if (!(cs.meta.clinical || '').trim() && parsed.history) {
    cs.meta.clinical = parsed.history;
    const details = $('#meta-details'); if (details) details.open = true;
  }
  intake.built = true;
  userFormEditedCases.delete(cs);
  markDirty();
  syncPrimary();
  state.activePart = 0;
  render();
  toast(`${parts.length} part${parts.length === 1 ? '' : 's'} built from the specimen list`);
}

/**
 * Fill a fresh part of template `s` from its intake row `r` (the parsed line, its route and the case's
 * side). The role a row was routed with holds only on that template; picked onto another it is matched
 * as a plain line.
 */
function prefillFromLine(s, part, r, own) {
  const match = s.id === r.templateId ? r : { ...r, templateId: s.id, role: null };
  const preset = presetValues(s, r, match);
  // A part built from a pasted list takes its site from the paste. Where the paste names no site,
  // drop the positional default (the prostate sextant map, the IBD site series) rather than let a
  // guessed site reach the diagnosis line; a value the pathologist typed is never touched here.
  const positional = (s.partDefaults || [])[own] || {};
  for (const rule of [].concat(s.match?.fill || [])) {
    if (preset[rule.field] === undefined && positional[rule.field] !== undefined && part.values[rule.field] === positional[rule.field]) part.values[rule.field] = '';
  }
  const before = { ...part.values };
  Object.assign(part.values, preset);
  for (const k of Object.keys(preset)) markFieldTouched(part, k);
  if (preset.dxFamily && cns && !isAdultGliomaFamily(preset.dxFamily) && (!before.dxFamily || isAdultGliomaFamily(before.dxFamily))) {
    const { patch } = clearUntouchedGliomaDefaults(part.values, defaultValues(s, own), touchedSetFor(part));
    Object.assign(part.values, patch);
  }
  for (const k of Object.keys(preset)) applyLinkedDefaults(s, part, k, before[k], preset);
  normalisePart(s, part);
  part.intakeFill = JSON.parse(JSON.stringify(part.values));
}

/**
 * The specimen line a part carries into another template: the intake row it was built from, else its
 * pasted line or a Generic part's typed specimen, matched afresh. Switching "Breast, left superior
 * margin" from Generic to the breast excision form used to reset it to the form's right / superior
 * defaults (user, 2026-10-10).
 */
function carriedRow(part) {
  const typed = templateIdOf(state.caseState, part) === GENERIC_ID ? String(part.values?.specimenName || '').trim() : '';
  const line = part.lis || typed;
  if (!line) return null;
  const row = (intake.rows || []).find((r) => r.label === part.label && r.raw === line);
  if (row) return row;
  const parsed = parseIntake(line);
  if (parsed.parts.length !== 1) return null;
  return matchParts(parsed, state.caseState.meta?.clinical || '', state.manifest)[0] || null;
}

function initIntake() {
  renderIntake();
}

// ---------- case meta + Drive ----------
function autoSizeTextarea(node, maxVh = 0.55) {
  if (!node || node.offsetParent === null) return;
  node.style.height = 'auto';
  const maxPx = Math.max(140, Math.round(window.innerHeight * maxVh));
  const h = Math.min(node.scrollHeight + 4, maxPx);
  node.style.height = `${h}px`;
  node.style.overflowY = node.scrollHeight + 4 > maxPx ? 'auto' : 'hidden';
}

function autoSizeMetaTextareas() {
  autoSizeTextarea(nodes.meta.imaging, 0.35);
  autoSizeTextarea(nodes.meta.macro, 0.55);
  autoSizeTextarea(nodes.meta.blockKey, 0.32);
}

function renderMeta() {
  const meta = state.caseState.meta;
  for (const k of META_FIELDS) {
    const node = nodes.meta[k];
    if (node && node.value !== (meta[k] || '')) node.value = meta[k] || '';
  }
  autoSizeMetaTextareas();
}

function relTime(iso) {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
}

function renderSaveStatus() {
  const d = state.caseState?.drive;
  let text;
  if (state.saving) text = 'Saving to Drive…';
  else if (d?.savedAt) text = `${state.dirty ? 'Edited since Drive save' : 'Saved to Drive'} · ${relTime(d.savedAt)}`;
  else text = state.config.clientId ? 'Not saved to Drive.' : 'Not saved to Drive. Add the Google client id in Settings to enable saving.';
  nodes.statusSave.replaceChildren(text);
  if (d?.docUrl) nodes.statusSave.append(' · ', el('a', { href: d.docUrl, target: '_blank', rel: 'noopener', text: 'Open Doc' }));
  nodes.save.replaceChildren(
    el('span', { class: 'save-dot', 'aria-hidden': 'true' }),
    el('span', { text: state.saving ? 'Saving…' : (d?.savedAt && !state.dirty ? 'Saved' : 'Save') })
  );
  const practiceOn = !!state.practice?.active;
  nodes.save.disabled = state.saving || practiceOn;
  nodes.saveNew.disabled = state.saving || practiceOn;
  if (nodes.signNew) nodes.signNew.disabled = state.saving || practiceOn;
  if (nodes.openDoc) {
    const acc = normaliseAccession(state.caseState?.meta?.accession);
    nodes.openDoc.disabled = state.saving || practiceOn || (!d?.docUrl && !acc);
    nodes.openDoc.title = practiceOn
      ? 'Drive is disabled during Exam Practice Mode'
      : d?.docUrl
        ? (state.dirty ? `Open Google Doc (edited since save · ${relTime(d.savedAt)})` : `Open Google Doc (saved ${relTime(d.savedAt)})`)
        : (acc ? `Look up saved Google Doc for ${acc} in Drive` : 'Save case to Drive first');
  }
  const saveLabel = practiceOn ? 'Practice' : (state.saving ? 'Saving…' : (d?.savedAt && !state.dirty ? 'Saved' : 'Save'));
  const savePrimary = !practiceOn && state.dirty && !!state.caseState?.meta?.accession;
  nodes.save.classList.toggle('primary', savePrimary);
  nodes.save.classList.toggle('is-dirty', !practiceOn && state.dirty);
  nodes.save.classList.toggle('is-saved', !practiceOn && !state.dirty && !!d?.savedAt);
  nodes.save.title = practiceOn ? 'Drive saving is disabled during Exam Practice Mode' : text;
  const mSave = $('#m-save');
  if (mSave) {
    mSave.textContent = saveLabel;
    mSave.disabled = state.saving || practiceOn;
    mSave.classList.toggle('primary', savePrimary);
  }
  updateAccessionInlineOpen();
  renderCaseId();
}

/**
 * Point the live config at the signed-in account's own Drive ids. Called whenever the address
 * becomes known or changes, so two colleagues sharing one machine never write into each other's
 * folder; with nobody signed in it is the plain config.
 */
function useAccount() {
  state.config = accountConfig(loadConfig(), currentUser());
  setDraftOwner(canonicalEmail(currentUser())); // the tab's draft belongs to whoever is signed in
  return state.config;
}

function renderAccount() {
  const email = currentUser();
  const signed = isSignedIn();
  // Account state is an avatar at the end of the bar, not a text button beside Save, so it does not
  // read as a case action.
  nodes.google.querySelector('.initial').textContent = signed && email ? email.trim()[0].toUpperCase() : '';
  nodes.google.classList.toggle('signed', signed);
  const label = email ? `Google: ${email}` : (signed ? 'Signed in to Google' : 'Sign in to Google');
  nodes.google.title = label;
  nodes.google.setAttribute('aria-label', label);
}

/**
 * Show the gate instead of the workspace. `mode` is 'signin' (no Google account yet), 'refused'
 * (signed in, but not on the allow-list) or 'unconfirmed' (a built-in list is set and the signed-in
 * address could not be looked up).
 */
function showGate(mode) {
  const gate = $('#gate');
  const who = currentUser();
  const signedIn = mode === 'refused' || mode === 'unconfirmed';
  document.documentElement.dataset.gate = mode;
  gate.hidden = false;
  $('#gate-title').textContent = mode === 'refused' ? 'No access' : 'Sign-out';
  $('#gate-note').textContent = mode === 'refused'
    ? `${who || 'That account'} is not on the allowed list for this app. Sign in with a different Google account${BUILT_IN_ALLOWED.length ? '' : ', or add the address in Settings'}.`
    : mode === 'unconfirmed'
      ? 'Signed in, but the account could not be confirmed. Check the connection and reload, or sign out and sign in again.'
      : 'Sign in with Google to open the reporting workspace.';
  $('#gate-signin').hidden = signedIn;
  $('#gate-signout').hidden = !signedIn;
  $('#gate-signin').addEventListener('click', async () => {
    if (!state.config.clientId) { openSettings(); return toast('Paste the Google OAuth client id first'); }
    try { await ensureSignedIn(true, 'signin'); } catch (err) { toast(err.message); }
  });
  $('#gate-signout').addEventListener('click', () => { resetRefAtlasSession(); signOut(); location.reload(); });
  $('#gate-settings').addEventListener('click', openSettings);
  nodes.settingsForm.addEventListener('submit', (e) => {
    if (e.submitter?.value !== 'save') return;
    if (applySettingsForm().clientIdChanged) { resetRefAtlasSession(); signOut(); }
    location.reload(); // re-run the gate against the settings that were just saved
  });
  $('#gate-signin').focus();
}

/** Drop the Google token and come back to the gate. The cached draft stays, for this account only. */
function lockApp() {
  state.leaving = true;
  cacheCase(state.caseState);
  resetRefAtlasSession();
  signOut();
  location.reload();
}

const CANONICAL = 'https://hanyangtan-beep.github.io/signout-app/';
const AUTH_ORIGINS = ['https://hanyangtan-beep.github.io', 'https://han-signout.pplx.app', 'http://localhost:3000', 'http://127.0.0.1:3000'];

async function ensureSignedIn(interactive = true, action = 'signin') {
  if (interactive && !AUTH_ORIGINS.includes(location.origin)) {
    // Google only accepts the registered address; previews and proxies are different origins.
    const go = window.confirm(`Google sign-in only works when the app is opened at ${CANONICAL}\n\nThis copy is running at ${location.origin}. Open the app at the correct address now? (Your current draft stays in this tab.)`);
    if (go) window.open(CANONICAL, '_blank', 'noopener');
    throw new Error(`Open the app at ${CANONICAL} to sign in`);
  }
  setActiveAction(action);
  const t = await getToken(state.config, { interactive, action });
  if (!currentUser()) await fetchUserInfo(t).catch(() => null);
  useAccount();
  renderAccount();
  return t;
}

/**
 * Save the case to Drive. Resolves true once it is there, false when it was not saved (no accession,
 * identifiers declined, sign-in or Drive failed). `action` names what a Google sign-in round trip
 * resumes on the way back (see boot); `quiet` leaves the toast to the caller.
 */
function upsertCachedCaseRow(cs) {
  const acct = canonicalEmail(currentUser());
  if (!state.cases.length || state.casesAccount !== acct) return;
  const acc = normaliseAccession(cs?.meta?.accession);
  if (!acc) return;
  const nextRow = {
    accession: acc,
    updated: cs?.drive?.savedAt || new Date().toISOString(),
    status: statusOf(cs?.meta?.status) || 'draft',
    template: templatesInUse(cs).join('+'),
    parts: String(cs?.parts?.length || 1),
    doc_url: cs?.drive?.docUrl || '',
    doc_id: cs?.drive?.docId || '',
    review_score: cs?.readiness?.score === null || cs?.readiness?.score === undefined ? '' : String(cs.readiness.score),
    review_band: cs?.readiness?.band || '',
    review_at: cs?.readiness?.at || ''
  };
  const idx = state.cases.findIndex((r) => normaliseAccession(r.accession) === acc);
  if (idx >= 0) state.cases[idx] = { ...state.cases[idx], ...nextRow };
  else state.cases.unshift(nextRow);
}

async function doSave({ action = 'save', quiet = false } = {}) {
  const driveGate = checkDriveAllowed();
  if (!driveGate.allowed) { toast(driveGate.reason); return false; }
  if (state.saving) return false;
  const meta = state.caseState.meta;
  if (!normaliseAccession(meta.accession)) { focusAccessionWithoutDropdown(); toast('Enter an accession number first'); return false; }
  const warnings = saveWarnings();
  if (warnings.length && !window.confirm(`Possible patient identifiers:\n\n${warnings.join('\n')}\n\nOnly accession numbers and report text should go to Drive. Save anyway?`)) return false;
  try {
    state.saving = true; renderSaveStatus();
    cacheCase(state.caseState); // survives the Google round trip if sign-in is needed
    await ensureSignedIn(true, action);
    await driveSave(state.config, state.caseState, state.lastOut);
    state.dirty = false;
    state.contentDirty = false;
    state.committedAccession = normaliseAccession(meta.accession);
    cacheCase(state.caseState);
    upsertCachedCaseRow(state.caseState);
    if (!quiet) {
      toast(festiveMsg(meta.status === 'signed' ? 'signed' : 'save', `Saved ${normaliseAccession(meta.accession)} to Drive`));
      if (meta.status === 'signed') celebrate(nodes.save, 'signed');
      setTimeout(proofreadIfChanged, 0); // while Ready, a changed report is proofread again
    }
    return true;
  } catch (err) {
    toast(err.message || 'Save failed');
    return false;
  } finally {
    state.saving = false; renderSaveStatus();
  }
}

/** Possible patient identifiers in what a save sends to Drive. */
function saveWarnings() {
  const meta = state.caseState.meta;
  const holdNotes = (state.caseState.parts || []).map((p) => p?.holdNote || '').filter(Boolean).join('\n');
  const stainNotes = (state.caseState.parts || [])
    .flatMap((p) => partPendingStainsOf(p).map((s) => [s.name, s.block, s.note].filter(Boolean).join(' ')))
    .filter(Boolean)
    .join('\n');
  return phiWarnings({
    Specimen: meta.specimen,
    'Clinical history': meta.clinical,
    'Imaging & clinical notes': meta.imaging,
    Macroscopic: meta.macro,
    'Block key': meta.blockKey,
    'Part hold notes': holdNotes,
    'Pending stain notes': stainNotes,
    Report: state.lastOut?.report
  });
}

// ---------- natural breaks (docs/specs/speed.md, Phase 79) ----------
// New case and Save & new leave nothing in progress, so they are when a waiting release takes over
// and when a sign-in near its end is renewed rather than in the middle of the next save. Either
// one reloads the page: the blank case comes back from the tab's draft, and the message the user
// would have seen is kept in the tab and shown after the reload.
const NOTE_KEY = 'signout.note.v1';
function leaveNote(text) { try { sessionStorage.setItem(NOTE_KEY, text); } catch { /* preview iframe */ } }
function takeNote() {
  try { const t = sessionStorage.getItem(NOTE_KEY) || ''; sessionStorage.removeItem(NOTE_KEY); return t; } catch { return ''; }
}

/** At a break: take over a waiting release, renew a sign-in with under 10 minutes left. True when the page is leaving. */
async function atBreak(note) {
  const renew = renewalDue() && AUTH_ORIGINS.includes(location.origin) && !!state.config.clientId;
  const release = releaseReady();
  if (!renew && !release) return false;
  leaveNote(note);
  cacheCase(state.caseState);
  if (release) await handOver();
  if (renew) renewSignIn(state.config); // Google sends the browser back to the blank case
  else window.location.reload();
  return true;
}

/** A blank case of the current template, as New and Save & new start it; the tab's draft is dropped. */
async function startNewCase(note) {
  cancelPendingCache();
  clearCase();
  await newCase(state.caseState.schemaId);
  if (await atBreak(note)) return; // reloading, or away to Google; the note follows
  toast(note);
}

/**
 * Save & new (user request 2026-10-10): save the case to Drive, then start a new case as New does.
 * The new case starts only once the save has gone through, so a refused or failed save leaves the
 * case on screen; a case already in Drive and unchanged since is not written again.
 */
async function openCurrentDoc() {
  const driveGate = checkDriveAllowed();
  if (!driveGate.allowed) { toast(driveGate.reason); return; }
  const d = state.caseState?.drive;
  if (d?.docUrl) { window.open(d.docUrl, '_blank', 'noopener'); return; }
  const acc = normaliseAccession(state.caseState?.meta?.accession);
  if (!acc) { focusAccessionWithoutDropdown(); return toast('Enter an accession number or save the case first'); }
  try {
    await ensureSignedIn(true, 'opendoc');
    const url = await lookupDocUrl(state.config, acc);
    if (!url) return toast(`No saved Google Doc for ${acc} yet — click Save first`);
    state.caseState.drive = { ...(state.caseState.drive || {}), docUrl: url };
    cacheCase(state.caseState);
    renderSaveStatus();
    window.open(url, '_blank', 'noopener');
  } catch (err) {
    toast(err.message || 'Could not look up Google Doc');
  }
}

async function saveAndNew() {
  const driveGate = checkDriveAllowed();
  if (!driveGate.allowed) { toast(driveGate.reason); return; }
  if (state.saving) return;
  const accession = normaliseAccession(state.caseState.meta?.accession);
  const inDrive = !state.dirty && !!state.caseState.drive?.savedAt;
  if (!inDrive && !(await doSave({ action: 'savenew', quiet: true }))) return;
  celebrate(nodes.saveNew, 'saveNew');
  await startNewCase(festiveMsg('saveNew', inDrive ? `${accession} is already in Drive. New case started` : `Saved ${accession} to Drive. New case started`));
}

/**
 * Sign & new (Cmd/Ctrl + Shift + S): mark the case Signed, save to Drive, then start a new case.
 * Confirms only if a part is explicitly marked On hold (in addition to the normal PHI check);
 * if saving fails or is cancelled, the previous status is restored so the screen stays honest.
 */
async function signAndNew() {
  const driveGate = checkDriveAllowed();
  if (!driveGate.allowed) { toast(driveGate.reason); return; }
  if (state.saving) return;
  const meta = state.caseState.meta;
  const accession = normaliseAccession(meta?.accession);
  if (!accession) {
    focusAccessionWithoutDropdown();
    toast('Enter an accession number first');
    return;
  }
  const holdPrompt = signAndNewHoldPrompt(state.caseState);
  if (holdPrompt && !window.confirm(holdPrompt)) return;

  const prevStatus = meta.status || 'draft';
  const wasSignedAndClean = prevStatus === 'signed' && !state.dirty && !!state.caseState.drive?.savedAt;
  if (!wasSignedAndClean) {
    meta.status = 'signed';
    if (nodes.meta.status) nodes.meta.status.value = 'signed';
    renderSaveStatus();
    const ok = await doSave({ action: 'signnew', quiet: true });
    if (!ok) {
      meta.status = prevStatus;
      if (nodes.meta.status) nodes.meta.status.value = prevStatus;
      cacheCase(state.caseState);
      renderSaveStatus();
      return;
    }
  }
  celebrate(nodes.signNew || nodes.saveNew, 'signed');
  await startNewCase(festiveMsg('signed', wasSignedAndClean ? `${accession} is already signed in Drive. New case started` : `Signed & saved ${accession} to Drive. New case started`));
  if (!state.leaving) focusAccessionWithoutDropdown();
}

/**
 * A line under the Open list for what the list did. A toast would sit behind the dialog's shade,
 * and a modal dialog keeps the page under it from screen readers.
 */
function openNote(text, failed = false) {
  nodes.openNote.textContent = text;
  nodes.openNote.classList.toggle('failed', failed);
}

async function openFromList(r) {
  try {
    const cs = await driveOpen(state.config, r.accession);
    await ensureTemplates(templatesInUse(cs));
    nodes.dlgOpen.close();
    markAllPopulatedTouched(cs);
    setCase(cs, 0);
    toast(`Opened ${r.accession}`);
  } catch (err) { openNote(err.message, true); }
}

/** A status changed from the list reaches the case on screen when it is that case; it stays as clean or as edited as it was. */
function followStatus(accession, status) {
  const meta = state.caseState?.meta;
  if (!meta || normaliseAccession(meta.accession) !== normaliseAccession(accession)) return;
  meta.status = status;
  nodes.meta.status.value = status;
  cacheCase(state.caseState);
  renderSaveStatus();
}

/**
 * The row's status menu (user request 2026-10-27, docs/specs/open-status.md): a choice is written to
 * the Sheet row and the Doc without opening the case, and the row keeps its place; a write that
 * fails puts the menu back. A status the app does not know shows as Draft, as the top bar shows it.
 */
function statusMenu(r) {
  const menu = el('select', { class: 'case-status', 'aria-label': `Status of ${r.accession}`, title: 'Change the status without opening the case' },
    ...STATUSES.map((s) => el('option', { value: s, text: STATUS_LABEL[s] })));
  const show = (s) => { menu.value = s; menu.dataset.status = s; };
  show(statusOf(r.status) || 'draft');
  menu.addEventListener('change', async () => {
    const next = menu.value;
    menu.dataset.status = next;
    menu.disabled = true;
    try {
      const { doc } = await setCaseStatus(state.config, r.accession, next, r.doc_id);
      r.status = next;
      followStatus(r.accession, next);
      renderOpenTriage();
      if (next === 'signed') celebrate(menu, 'signed');
      openNote(`${r.accession} marked ${STATUS_LABEL[next]}${doc === 'failed' || doc === 'no-line' ? '; its Doc was not changed' : ''}`);
    } catch (err) {
      show(statusOf(r.status) || 'draft');
      openNote(`${r.accession} not changed: ${err.message}`, true);
    } finally {
      // Disabling the focused menu sends focus to the page; it comes back so the keyboard keeps its place.
      menu.disabled = false;
      if (document.activeElement === document.body && nodes.dlgOpen.open) menu.focus();
      // A search typed meanwhile drew the list again, from the case's status before this answer.
      if (!menu.isConnected && nodes.dlgOpen.open) renderCaseList(nodes.openSearch.value);
    }
  });
  return menu;
}

async function deleteFromList(r, btn) {
  if (!window.confirm(`Delete saved accession ${r.accession}?\n\nThis removes it from your saved list and moves its Google Doc to Drive Trash.`)) return;
  btn.disabled = true;
  try {
    const { doc } = await driveDelete(state.config, r.accession, r.doc_id);
    state.cases = state.cases.filter((c) => c !== r);
    const cur = state.caseState?.meta?.accession;
    if (cur && normaliseAccession(cur) === normaliseAccession(r.accession)) {
      state.caseState.drive = null;
      state.dirty = true;
      cacheCase(state.caseState);
      renderSaveStatus();
    }
    renderCaseList(nodes.openSearch.value);
    const note = doc === 'trashed' ? ' (Google Doc moved to Drive Trash)' : doc === 'failed' ? '; its Google Doc could not be trashed' : '';
    openNote(`Deleted ${r.accession}${note}`);
  } catch (err) {
    btn.disabled = false;
    openNote(`${r.accession} not deleted: ${err.message}`, true);
  }
}

function renderOpenTriage() {
  if (nodes.openFilters) {
    const counts = countWorklistBuckets(state.cases);
    nodes.openFilters.replaceChildren(...OPEN_WORKLIST_FILTERS.map((f) => {
      const n = counts[f.id] ?? 0;
      const active = state.openFilter === f.id;
      return el('button', {
        type: 'button',
        role: 'tab',
        class: `open-filter-btn is-${f.id}`,
        'data-filter': f.id,
        'aria-selected': String(active),
        onclick: () => {
          state.openFilter = f.id;
          renderCaseList(nodes.openSearch.value);
        }
      },
      el('span', { text: f.label }),
      el('span', { class: 'open-filter-count', text: String(n) }));
    }));
  }
  if (nodes.btnOpenNextReady) {
    const nextReady = findNextReadyCase(state.cases, state.caseState?.meta?.accession);
    nodes.btnOpenNextReady.hidden = !nextReady;
    if (nextReady) {
      nodes.btnOpenNextReady.dataset.acc = nextReady.accession;
      nodes.btnOpenNextReady.textContent = `Next Ready \u2192 ${nextReady.accession}`;
      nodes.btnOpenNextReady.title = `Open the next unsigned Ready case (${nextReady.accession})`;
    }
  }
}

function renderCaseList(filter = '') {
  renderOpenTriage();
  const rows = filterWorklistCases(state.cases, { filter: state.openFilter, query: filter });
  if (!rows.length) {
    const label = OPEN_WORKLIST_FILTERS.find((f) => f.id === state.openFilter)?.label || '';
    const emptyMsg = !state.cases.length
      ? 'No saved cases yet'
      : (filter.trim() ? 'No matching cases' : `No ${label.toLowerCase()} cases`);
    return nodes.openList.replaceChildren(el('div', { class: 'empty', text: emptyMsg }));
  }
  // A click anywhere on the row opens the case, except on its status menu or delete button.
  nodes.openList.replaceChildren(...rows.slice(0, 200).map((r) => {
    const del = el('button', {
      type: 'button', class: 'btn ghost small danger case-delete',
      'aria-label': `Delete ${r.accession}`,
      title: `Delete ${r.accession} (moves its Google Doc to Drive Trash)`,
      text: 'Delete',
      onclick: (e) => { e.stopPropagation(); deleteFromList(r, del); }
    });
    const hasScore = r.review_score !== '' && r.review_score !== undefined && r.review_score !== null;
    const bandMeta = BAND_META[r.review_band] || null;
    const isHoldBand = r.review_band === 'hold' && statusOf(r.status) !== 'signed';
    const rBadge = (hasScore || bandMeta) ? el('span', {
      class: `readiness-pill is-${bandMeta?.tone || 'info'}${isHoldBand ? ' is-hold-pill' : ''}`,
      text: isHoldBand ? 'On hold' : (hasScore ? `${r.review_score}` : (bandMeta?.shortLabel || r.review_band)),
      title: [
        isHoldBand ? 'On hold' : '',
        hasScore ? `Readiness ${r.review_score}/100` : '',
        !isHoldBand ? (bandMeta?.label || r.review_band || '') : '',
        r.review_at ? `reviewed ${relTime(r.review_at)}` : ''
      ].filter(Boolean).join(' \u00b7 ')
    }) : null;
    const warmRowTemplates = () => {
      for (const id of String(r.template || '').split('+')) prefetchTemplate(id.trim());
    };
    return el('div', {
      class: 'case-row', role: 'listitem',
      'data-acc': normaliseAccession(r.accession),
      onpointerenter: warmRowTemplates,
      onclick: (e) => { if (!e.target.closest('.case-status, .case-delete')) openFromList(r); }
    },
    el('button', { type: 'button', class: 'case-open', title: `Open ${r.accession}`, onfocus: warmRowTemplates },
      el('span', { class: 'acc', text: r.accession }),
      el('span', { class: 'sub', text: `${String(r.template).split('+').map((id) => entryOf(id)?.label || id).join(' + ')} · ${r.parts} part${r.parts === '1' ? '' : 's'}` })),
    ...(rBadge ? [rBadge] : []),
    statusMenu(r),
    el('span', { class: 'sub', text: relTime(r.updated) }),
    del);
  }));
}

let openSeq = 0;
async function doOpen() {
  const reqId = ++openSeq;
  const acct = canonicalEmail(currentUser());
  if (state.casesAccount !== acct) {
    state.cases = [];
    state.casesAccount = acct;
  }
  const hadCached = state.cases.length > 0;
  nodes.openSearch.value = '';
  openNote('');
  if (hadCached) {
    nodes.openList.setAttribute('aria-busy', 'true');
    renderCaseList();
  } else {
    renderOpenTriage();
    nodes.openList.replaceChildren(el('div', { class: 'empty', text: 'Loading…' }));
  }
  nodes.dlgOpen.showModal();
  try {
    await ensureSignedIn(true, 'open');
    const freshAcct = canonicalEmail(currentUser());
    const rows = await listCases(state.config);
    if (reqId !== openSeq) return;
    state.cases = rows;
    state.casesAccount = freshAcct;
    nodes.openList.removeAttribute('aria-busy');
    if (nodes.dlgOpen.open) renderCaseList(nodes.openSearch.value);
  } catch (err) {
    if (reqId !== openSeq) return;
    nodes.openList.removeAttribute('aria-busy');
    if (hadCached && state.cases.length) {
      openNote(err.message || 'Could not refresh saved accessions', true);
    } else {
      nodes.openList.replaceChildren(
        el('div', { class: 'empty' },
          el('div', { text: err.message || 'Could not load saved accessions' }),
          el('div', { style: 'margin-top:10px' },
            el('button', { type: 'button', class: 'btn small', text: 'Retry', onclick: () => doOpen() })
          )
        )
      );
    }
  }
}

// ---------- Accession quick-open combobox (Mode A: live dropdown + Enter) ----------
function canLookupDriveCases() {
  return !state.practice?.active && ((isSignedIn() && !!state.config?.clientId) || state.cases.length > 0);
}

function updateAccessionInlineOpen() {
  if (!nodes.accOpenBtn || !nodes.accCombo || !nodes.meta.accession) return;
  if (state.practice?.active) {
    nodes.accOpenBtn.hidden = true;
    nodes.accCombo.classList.remove('has-match');
    return;
  }
  const typed = normaliseAccession(nodes.meta.accession.value);
  const hit = findExactAccessionRow(state.cases, typed);
  const alreadyOpen = !!state.caseState?.drive?.savedAt && !!state.committedAccession && state.committedAccession === typed;
  const show = Boolean(hit && !alreadyOpen);
  nodes.accOpenBtn.hidden = !show;
  nodes.accCombo.classList.toggle('has-match', show);
}

function focusAccessionWithoutDropdown() {
  if (!nodes.meta.accession) return;
  state.accMenu.suppressNextFocus = true;
  nodes.meta.accession.focus();
  state.accMenu.suppressNextFocus = false;
}

function closeAccessionDropdown() {
  if (!state.accMenu) return;
  state.accMenu.open = false;
  state.accMenu.userNavigated = false;
  state.accMenu.browsingRecent = false;
  if (nodes.accDropdown) nodes.accDropdown.hidden = true;
  if (nodes.meta.accession) nodes.meta.accession.setAttribute('aria-expanded', 'false');
}

function warmCasesForAccession() {
  if (state.practice?.active || !isSignedIn() || !state.config?.clientId) return;
  const acct = canonicalEmail(currentUser());
  if (state.casesAccount === acct && state.cases.length > 0) return;
  if (state.accMenu.loading) return;
  if (state.casesAccount !== acct) {
    state.cases = [];
    state.casesAccount = acct;
  }
  state.accMenu.loading = true;
  if (state.accMenu.open) renderAccessionDropdown();
  listCases(state.config, gfetchQuiet).then((rows) => {
    state.accMenu.loading = false;
    state.cases = rows;
    state.casesAccount = canonicalEmail(currentUser());
    updateAccessionInlineOpen();
    if (state.accMenu.open) renderAccessionDropdown();
  }).catch((err) => {
    state.accMenu.loading = false;
    if (err?.status === 401) renderAccount();
    if (state.accMenu.open) renderAccessionDropdown();
  });
}

function renderAccessionDropdown() {
  const dd = nodes.accDropdown;
  if (!dd || !state.accMenu.open) return;
  const query = state.accMenu.browsingRecent ? '' : (nodes.meta.accession?.value || '');
  const qNorm = normaliseAccession(query);
  const counts = countWorklistBuckets(state.cases);
  const accFilter = qNorm ? 'recent' : (state.accMenu.filter || 'recent');
  const pool = accFilter === 'hold'
    ? state.cases.filter((r) => classifyCaseWorklist(r).isOnHold)
    : accFilter === 'ready'
      ? state.cases.filter((r) => classifyCaseWorklist(r).isReady)
      : state.cases;
  const rows = filterAccessionMatches(pool, query, 8);
  state.accMenu.items = rows;
  if (state.accMenu.activeIdx >= rows.length) state.accMenu.activeIdx = 0;

  const headText = state.accMenu.loading && !rows.length
    ? 'Loading saved cases…'
    : qNorm
      ? (rows.length ? `${rows.length} matching saved case${rows.length === 1 ? '' : 's'}` : 'New accession')
      : accFilter === 'hold'
        ? `On hold (${counts.hold})`
        : accFilter === 'ready'
          ? `Ready (${counts.ready})`
          : 'Recent saved cases';

  const quickTabs = (!qNorm && (counts.hold > 0 || counts.ready > 0))
    ? el('div', { class: 'acc-dd-tabs', role: 'tablist', 'aria-label': 'Filter saved cases' },
      ...[
        { id: 'recent', label: 'Recent', n: null },
        ...(counts.hold > 0 ? [{ id: 'hold', label: 'Hold', n: counts.hold }] : []),
        ...(counts.ready > 0 ? [{ id: 'ready', label: 'Ready', n: counts.ready }] : [])
      ].map((t) => el('button', {
        type: 'button',
        role: 'tab',
        class: `acc-dd-tab is-${t.id}`,
        'aria-selected': String(accFilter === t.id),
        text: t.n === null ? t.label : `${t.label} (${t.n})`,
        onmousedown: (e) => {
          e.preventDefault();
          state.accMenu.filter = t.id;
          state.accMenu.activeIdx = 0;
          state.accMenu.userNavigated = false;
          renderAccessionDropdown();
        }
      })))
    : null;

  const head = el('div', { class: 'acc-dd-head' },
    quickTabs || el('span', { text: headText }),
    el('span', { class: 'acc-dd-keys', text: '↑↓ · ↵ · Esc' })
  );

  let body;
  if (state.accMenu.loading && !rows.length) {
    body = el('div', { class: 'acc-dd-empty', text: 'Checking Drive for saved accessions…' });
  } else if (!rows.length) {
    const msg = qNorm
      ? `No saved case matching ${qNorm} — tab out to draft as a new case, or press Enter to check Drive.`
      : accFilter === 'hold'
        ? 'No cases currently on hold.'
        : accFilter === 'ready'
          ? 'No unsigned Ready cases.'
          : 'No saved cases in Drive yet.';
    body = el('div', { class: 'acc-dd-empty', text: msg });
  } else {
    body = el('div', { class: 'acc-dd-list' }, ...rows.map((r, idx) => {
      const rAcc = normaliseAccession(r.accession);
      const isCurrent = !!state.caseState?.drive?.savedAt && state.committedAccession === rAcc;
      const stKey = statusOf(r.status) || 'draft';
      const tplText = String(r.template || '').split('+').map((id) => entryOf(id.trim())?.label || id.trim()).filter(Boolean).join(' + ');
      const partsLabel = `${r.parts || '1'} part${String(r.parts) === '1' ? '' : 's'}`;
      const hasScore = r.review_score !== '' && r.review_score !== undefined && r.review_score !== null;
      const bandMeta = BAND_META[r.review_band] || null;
      const isHoldBand = r.review_band === 'hold' && stKey !== 'signed';
      const rBadge = (hasScore || bandMeta) ? el('span', {
        class: `readiness-pill is-${bandMeta?.tone || 'info'}${isHoldBand ? ' is-hold-pill' : ''}`,
        text: isHoldBand ? 'On hold' : (hasScore ? `${r.review_score}` : (bandMeta?.shortLabel || r.review_band))
      }) : null;
      const warmTemplates = () => {
        for (const id of String(r.template || '').split('+')) prefetchTemplate(id.trim());
      };
      return el('button', {
        type: 'button',
        role: 'option',
        class: 'acc-dd-row',
        'aria-selected': String(idx === state.accMenu.activeIdx),
        'data-active': String(idx === state.accMenu.activeIdx),
        'data-acc': rAcc,
        onpointerenter: () => {
          warmTemplates();
          if (state.accMenu.activeIdx !== idx) {
            state.accMenu.activeIdx = idx;
            for (const btn of dd.querySelectorAll('.acc-dd-row')) {
              const active = btn.dataset.acc === rAcc;
              btn.dataset.active = String(active);
              btn.setAttribute('aria-selected', String(active));
            }
          }
        },
        onmousedown: (e) => {
          e.preventDefault();
          openCaseFromAccessionBox(r.accession);
        }
      },
      el('div', { class: 'acc-dd-main' },
        el('div', { class: 'acc-dd-top' },
          el('span', { class: 'acc-dd-acc', text: r.accession }),
          isCurrent ? el('span', { class: 'acc-dd-cur', text: '· open' }) : null
        ),
        el('span', { class: 'acc-dd-sub', text: `${tplText} · ${partsLabel}` })
      ),
      el('div', { class: 'acc-dd-meta' },
        rBadge,
        el('span', { class: 'ci-status', 'data-status': stKey, text: STATUS_LABEL[stKey] }),
        r.updated ? el('span', { class: 'acc-dd-time', text: relTime(r.updated) }) : null
      ));
    }));
  }

  const foot = el('div', { class: 'acc-dd-foot' },
    el('span', { text: 'Tab out to keep as accession' }),
    el('button', {
      type: 'button',
      class: 'acc-dd-browse',
      text: 'Browse all…',
      onmousedown: (e) => {
        e.preventDefault();
        closeAccessionDropdown();
        doOpen();
      }
    })
  );

  dd.replaceChildren(head, body, foot);
}

function openAccessionDropdown({ browseCurrent = false } = {}) {
  if (!nodes.accDropdown || !canLookupDriveCases()) return;
  const typed = normaliseAccession(nodes.meta.accession?.value);
  state.accMenu.open = true;
  state.accMenu.activeIdx = 0;
  state.accMenu.userNavigated = false;
  state.accMenu.filter = 'recent';
  state.accMenu.browsingRecent = Boolean(browseCurrent && typed && !!state.caseState?.drive?.savedAt && typed === state.committedAccession);
  nodes.accDropdown.hidden = false;
  nodes.meta.accession?.setAttribute('aria-expanded', 'true');
  warmCasesForAccession();
  renderAccessionDropdown();
}

async function openCaseFromAccessionBox(rawTarget) {
  const target = normaliseAccession(rawTarget);
  if (!target) return;
  const driveGate = checkDriveAllowed();
  if (!driveGate.allowed) { toast(driveGate.reason); return; }

  const decision = assessAccessionSwitch({
    currentAccession: state.committedAccession,
    targetAccession: target,
    inDrive: !!state.caseState?.drive?.savedAt,
    contentDirty: state.contentDirty
  });
  if (decision.action === 'already-open') {
    closeAccessionDropdown();
    if (nodes.meta.accession) nodes.meta.accession.value = target;
    toast(`${target} is already open`);
    return;
  }
  if (decision.needsConfirm && !window.confirm(decision.prompt)) {
    // Restore the prior accession untouched when the user cancels a switch.
    const prev = state.committedAccession || '';
    if (state.caseState?.meta) state.caseState.meta.accession = prev;
    if (nodes.meta.accession) nodes.meta.accession.value = prev;
    cacheCase(state.caseState);
    renderSaveStatus();
    closeAccessionDropdown();
    return;
  }

  closeAccessionDropdown();
  if (!isSignedIn() || !state.config?.clientId) {
    toast('Sign in with Google to open saved cases from Drive');
    return;
  }

  toast(`Opening ${target}…`);
  try {
    const cs = await driveOpen(state.config, target);
    const ids = templatesInUse(cs);
    if (!ids.every((id) => entryOf(id))) {
      toast(`Could not open ${target}: its template is not installed`);
      return;
    }
    await ensureTemplates(ids);
    markAllPopulatedTouched(cs);
    setCase(cs, 0);
    upsertCachedCaseRow(cs);
    toast(`Opened ${target}`);
  } catch (err) {
    if (err?.notFound) {
      if (state.caseState?.meta) state.caseState.meta.accession = target;
      if (nodes.meta.accession) nodes.meta.accession.value = target;
      cacheCase(state.caseState);
      renderSaveStatus();
      toast(`${target} is not saved in Drive yet — ready to draft`);
      return;
    }
    toast(err?.message || `Could not open ${target}`);
  }
}

// ---------- Related prior specimen lookup (src/priorlookup.js, lazy-loaded) ----------
async function fetchPriorSummaryFromDrive(rawAccession) {
  const driveGate = checkDriveAllowed();
  if (!driveGate.allowed) { toast(driveGate.reason); return null; }
  const target = normaliseAccession(rawAccession);
  if (!target) {
    toast('Enter a prior accession number first');
    return null;
  }
  if (!isSignedIn() || !state.config?.clientId) {
    toast('Sign in with Google to look up saved prior specimens in Drive');
    return null;
  }
  toast(`Looking up prior ${target}…`);
  try {
    const [mod, priorCs] = await Promise.all([loadPriorLookup(), driveOpen(state.config, target)]);
    const ids = templatesInUse(priorCs);
    let out = null;
    if (ids.every((id) => entryOf(id))) {
      await ensureTemplates(ids);
      out = generateCase(state.templates, priorCs);
    }
    const tplLabel = ids.map((id) => entryOf(id)?.label || id).filter(Boolean).join(' + ');
    const summary = mod.extractPriorSummary(priorCs, out, { templateLabel: tplLabel });
    if (summary.phiWarnings?.length) {
      if (!window.confirm(`Possible patient identifiers in prior ${target}:\n\n${summary.phiWarnings.join('\n')}\n\nInsert summary anyway?`)) {
        return null;
      }
    }
    return { mod, summary };
  } catch (err) {
    if (err?.notFound) {
      toast(`Prior accession ${target} was not found in Drive`);
      return null;
    }
    toast(err?.message || `Could not look up prior ${target}`);
    return null;
  }
}

async function lookupPriorIntoCaseFields(sourceFieldId = 'priorAccession') {
  const raw = state.caseState?.[sourceFieldId] || $(`#case-${sourceFieldId}`)?.value || '';
  const got = await fetchPriorSummaryFromDrive(raw);
  if (!got) return;
  const allCaseFields = [];
  for (const s of schemasInUse()) {
    for (const f of s.caseFields || []) {
      if (!allCaseFields.some((g) => g.id === f.id)) allCaseFields.push(f);
    }
  }
  const { patch, filledLabels } = got.mod.mapPriorToCaseFields(got.summary, allCaseFields, { sourceFieldId });
  if (!filledLabels.length) {
    toast(`Loaded ${got.summary.accession}, but no matching prior fields could be extracted`);
    return;
  }
  markDirty();
  userFormEditedCases.add(state.caseState);
  for (const [k, v] of Object.entries(patch)) state.caseState[k] = v;
  renderCaseFields();
  renderReport();
  cacheCase(state.caseState);
  toast(`Filled ${filledLabels.length} prior field${filledLabels.length === 1 ? '' : 's'} from ${got.summary.accession}`);
}

async function lookupPriorIntoPartBiomarkers(part, partIdx) {
  if (!part) return;
  const raw = part.values?.priorBiomarkerAccession || state.caseState?.priorAccession || '';
  const got = await fetchPriorSummaryFromDrive(raw);
  if (!got) return;
  const s = schemaOf(part);
  const { patch, filledLabels } = got.mod.mapPriorToPartFields(got.summary, s?.fields || []);
  if (!filledLabels.length) {
    toast(`Loaded ${got.summary.accession}, but no biomarker summary was found`);
    return;
  }
  markDirty();
  userFormEditedCases.add(state.caseState);
  for (const [k, v] of Object.entries(patch)) {
    part.values[k] = v;
    markFieldTouched(part, k);
  }
  syncControls(part, Object.keys(patch));
  syncVisibility(part);
  renderReport();
  cacheCase(state.caseState);
  toast(`Filled prior biomarkers on Part ${partTagFor(part, partIdx)} from ${got.summary.accession}`);
}

async function lookupPriorIntoImagingNote() {
  const raw = nodes.priorNoteAcc?.value || '';
  const got = await fetchPriorSummaryFromDrive(raw);
  if (!got) return;
  const res = got.mod.appendPriorNoteToImaging(state.caseState, got.summary);
  if (!res.changed) {
    toast(res.reason || 'Nothing to add');
    return;
  }
  markDirty();
  if (nodes.meta.imaging) nodes.meta.imaging.value = state.caseState.meta.imaging || '';
  if (nodes.priorNoteAcc) nodes.priorNoteAcc.value = '';
  autoSizeMetaTextareas();
  cacheCase(state.caseState);
  renderReport();
  toast(`Added summary of prior ${got.summary.accession} to Clinical & imaging notes`);
}

// ---------- Batch frozen section creator (src/frozenbatch.js, lazy-loaded) ----------
const fb = { parsed: null, selected: new Set(), existing: new Set(), saved: new Map(), busy: false };

function fbExistingSet() {
  return new Set((state.cases || []).map((r) => normaliseAccession(r.accession)).filter(Boolean));
}

async function openFrozenBatch() {
  if (!nodes.dlgFrozenBatch) return;
  try { await loadFrozenBatch(); } catch (err) { toast(err.message || 'Could not load batch frozen creator'); return; }
  const curPath = $('#fb-pathologists');
  if (curPath && !curPath.value && state.caseState?.fsPathologists) curPath.value = state.caseState.fsPathologists;
  fb.existing = fbExistingSet();
  nodes.dlgFrozenBatch.showModal();
  renderFrozenBatch();
  $('#fb-input')?.focus();
  if (isSignedIn() && state.config?.clientId && !state.cases.length) {
    listCases(state.config, gfetchQuiet).then((rows) => {
      state.cases = rows;
      state.casesAccount = canonicalEmail(currentUser());
      fb.existing = fbExistingSet();
      if (nodes.dlgFrozenBatch.open) renderFrozenBatch();
    }).catch((err) => { if (err?.status === 401) renderAccount(); });
  }
}

async function parseFrozenBatchInput() {
  const mod = frozenBatchMod || await loadFrozenBatch();
  const raw = $('#fb-input')?.value || '';
  fb.parsed = mod.parseFrozenBatch(raw);
  fb.saved.clear();
  fb.selected = new Set(
    fb.parsed.cases
      .filter((c) => c.accession && !fb.existing.has(normaliseAccession(c.accession)))
      .map((_, i) => i)
  );
  renderFrozenBatch();
}

function fbBuildOpts() {
  return {
    useVerbatimMacro: $('#fb-verbatim')?.checked !== false,
    standardiseDims: $('#fb-dims')?.checked !== false,
    fsPathologists: ($('#fb-pathologists')?.value || '').trim(),
    fsDate: ($('#fb-date')?.value || '').trim()
  };
}

async function openBatchCaseInWorkspace(c) {
  const [mod, { schema: frozenSchema }] = await Promise.all([loadFrozenBatch(), ensureTemplate('frozen_section')]);
  const cs = mod.buildFrozenBatchCase(c, frozenSchema, fbBuildOpts());
  nodes.dlgFrozenBatch.close();
  setCase(cs, 0);
  markDirty();
  toast(`Loaded ${cs.meta.accession} (${cs.parts.length} part${cs.parts.length === 1 ? '' : 's'})`);
}

async function saveSelectedFrozenBatch() {
  if (fb.busy || !fb.parsed?.cases?.length) return;
  const indices = [...fb.selected].filter((i) => fb.parsed.cases[i]?.accession);
  if (!indices.length) return toast('Select at least one case to save');
  const progress = $('#fb-progress');
  const btn = $('#fb-save-all');
  fb.busy = true;
  if (btn) btn.disabled = true;
  try {
    await ensureSignedIn(true, 'save');
    const [mod, { schema: frozenSchema }] = await Promise.all([loadFrozenBatch(), ensureTemplate('frozen_section')]);
    const opts = fbBuildOpts();
    let okCount = 0;
    let failCount = 0;
    for (let k = 0; k < indices.length; k++) {
      const idx = indices[k];
      const c = fb.parsed.cases[idx];
      if (progress) progress.textContent = `Saving ${k + 1} of ${indices.length}: ${c.accession}…`;
      try {
        const cs = mod.buildFrozenBatchCase(c, frozenSchema, opts);
        const out = generateCase(state.templates, cs);
        await driveSave(state.config, cs, out);
        fb.saved.set(idx, { ok: true });
        fb.existing.add(normaliseAccession(cs.meta.accession));
        fb.selected.delete(idx);
        okCount++;
      } catch (err) {
        fb.saved.set(idx, { ok: false, error: err?.message || 'Save failed' });
        failCount++;
      }
      renderFrozenBatch();
    }
    state.cases = await listCases(state.config).catch(() => state.cases);
    state.casesAccount = canonicalEmail(currentUser());
    const msg = failCount
      ? `Saved ${okCount} case${okCount === 1 ? '' : 's'} to Drive (${failCount} failed)`
      : `Saved ${okCount} frozen section case${okCount === 1 ? '' : 's'} to Drive`;
    if (progress) progress.textContent = msg;
    toast(msg);
  } catch (err) {
    if (progress) progress.textContent = err?.message || 'Batch save cancelled';
    toast(err?.message || 'Batch save failed');
  } finally {
    fb.busy = false;
    renderFrozenBatch();
  }
}

async function parseFrozenBatchWithAi() {
  if (fb.busy) return;
  const mod = await loadFrozenBatch();
  const raw = $('#fb-input')?.value || '';
  const req = mod.buildFrozenBatchAiPrompt(raw);
  const progress = $('#fb-progress');
  const aiBtn = $('#fb-parse-ai');
  if (req.error) { if (progress) progress.textContent = req.error; return toast(req.error); }
  const token = await getToken(state.config, { interactive: false }).catch(() => '');
  if (!token) {
    const msg = 'Sign in to Google first to parse transcripts with AI.';
    if (progress) progress.textContent = msg;
    return toast(msg);
  }
  fb.busy = true;
  if (aiBtn) { aiBtn.disabled = true; aiBtn.textContent = 'Parsing…'; }
  if (progress) progress.textContent = 'Asking Gemini 3.8 Flash to parse transcript and format gross into house style…';
  renderFrozenBatch();
  try {
    const ans = await vertexDraft({
      system: withAiRules(req.system),
      prompt: req.prompt,
      responseSchema: mod.FROZEN_BATCH_RESPONSE_SCHEMA,
      thinkingLevel: 'LOW',
      maxOutputTokens: 8192,
      proxyUrl: loadVertexSettings().proxyUrl,
      token
    });
    const parsedReply = mod.parseFrozenBatchAiReply(ans.text);
    if (!parsedReply.readable) throw new Error('Gemini returned an unreadable batch transcript; try again.');
    const vetted = mod.vetFrozenBatchAiReply(parsedReply);
    recordAiEvent({ workflow: 'frozen-batch', action: 'run', templateId: 'frozen_section', model: ans.model || 'gemini-3.8-flash', seconds: ans.seconds || 0, count: vetted.cases.length });
    if (!vetted.cases.length) {
      const msg = `Gemini (${ans.seconds || 0}s) found no cases in that transcript.`;
      if (progress) progress.textContent = msg;
      return toast(msg);
    }
    fb.parsed = vetted;
    fb.saved.clear();
    fb.selected = new Set(
      vetted.cases
        .filter((c) => c.accession && !fb.existing.has(normaliseAccession(c.accession)))
        .map((_, i) => i)
    );
    const msg = `AI parsed ${vetted.entries.length} entr${vetted.entries.length === 1 ? 'y' : 'ies'} into ${vetted.cases.length} case${vetted.cases.length === 1 ? '' : 's'} (${ans.seconds || 0}s)`;
    if (progress) progress.textContent = msg;
    toast(msg);
  } catch (err) {
    const msg = err?.message || 'AI batch parsing failed.';
    if (progress) progress.textContent = msg;
    toast(msg);
  } finally {
    fb.busy = false;
    if (aiBtn) { aiBtn.disabled = false; aiBtn.textContent = 'Parse & tidy with AI'; }
    renderFrozenBatch();
  }
}

function renderFrozenBatch() {
  const summary = $('#fb-summary');
  const preview = $('#fb-preview');
  const saveBtn = $('#fb-save-all');
  const aiBtn = $('#fb-parse-ai');
  if (aiBtn) {
    aiBtn.hidden = !aiEnabled();
    aiBtn.disabled = fb.busy || !($('#fb-input')?.value || '').trim();
  }
  if (!summary || !preview || !saveBtn) return;
  const p = fb.parsed;
  if (!p || !p.cases.length) {
    summary.textContent = p?.warnings?.length ? p.warnings.join(' · ') : '';
    preview.replaceChildren();
    saveBtn.disabled = true;
    saveBtn.textContent = 'Save selected to Drive';
    return;
  }
  const totalParts = p.entries.length;
  const warnCount = p.cases.reduce((n, c) => n + c.warnings.length, 0);
  summary.textContent = `Parsed ${totalParts} dictated entr${totalParts === 1 ? 'y' : 'ies'} into ${p.cases.length} case${p.cases.length === 1 ? '' : 's'}${warnCount ? ` · ${warnCount} QC flag${warnCount === 1 ? '' : 's'} to review` : ''}${p.warnings.length ? ` · ${p.warnings.join('; ')}` : ''}`;

  const allChecked = p.cases.length > 0 && p.cases.every((_, i) => fb.selected.has(i));
  const thead = el('thead', {}, el('tr', {},
    el('th', {}, el('input', {
      type: 'checkbox', 'aria-label': 'Select all cases', checked: allChecked, disabled: fb.busy,
      onchange: (e) => {
        fb.selected = e.target.checked ? new Set(p.cases.map((_, i) => i)) : new Set();
        renderFrozenBatch();
      }
    })),
    el('th', { text: 'Accession' }),
    el('th', { text: 'Parts' }),
    el('th', { text: 'Specimens & QC' }),
    el('th', { text: 'FS Dx' }),
    el('th', { text: '' })
  ));

  const tbody = el('tbody', {}, ...p.cases.map((c, i) => {
    const accNorm = normaliseAccession(c.accession);
    const inDrive = fb.existing.has(accNorm);
    const saved = fb.saved.get(i);
    const subList = c.parts.map((x) => x.assignedLabel).join(', ');
    const labels = c.parts.map((x) => (c.parts.length > 1 ? `(${x.assignedLabel}) ${x.specimenLabel || '—'}` : (x.specimenLabel || '—'))).join(' · ');
    const badges = [];
    if (saved?.ok) badges.push(el('span', { class: 'fb-badge is-saved', text: 'Saved to Drive' }));
    else if (saved && !saved.ok) badges.push(el('span', { class: 'fb-badge is-err', text: saved.error || 'Failed' }));
    else if (inDrive) badges.push(el('span', { class: 'fb-badge is-drive', text: 'Already in Drive (tick to overwrite)' }));
    for (const w of c.warnings) badges.push(el('span', { class: 'fb-badge', text: w }));

    const accInput = el('input', {
      type: 'text', class: 'input fb-acc-in', value: c.accession, disabled: fb.busy, 'aria-label': `Accession for row ${i + 1}`,
      oninput: (e) => { c.accession = normaliseAccession(e.target.value); }
    });
    const phoneBits = [c.fsReportedTo, c.fsTime].filter(Boolean).join(' · ');
    const dxLabel = c.hasFrozenDx ? (phoneBits ? `Included (${phoneBits})` : 'Included') : 'Not dictated';
    return el('tr', {},
      el('td', {}, el('input', {
        type: 'checkbox', checked: fb.selected.has(i), disabled: fb.busy, 'aria-label': `Select ${c.accession}`,
        onchange: (e) => { if (e.target.checked) fb.selected.add(i); else fb.selected.delete(i); renderFrozenBatch(); }
      })),
      el('td', {}, accInput),
      el('td', { class: 'fb-parts', text: c.parts.length > 1 ? `${c.parts.length} (${subList})` : '1' }),
      el('td', {}, el('div', { class: 'fb-labels', text: labels }), badges.length ? el('div', { class: 'fb-warns' }, ...badges) : null),
      el('td', { class: `fb-dx${c.hasFrozenDx ? ' has-dx' : ''}`, text: dxLabel }),
      el('td', {}, el('button', {
        type: 'button', class: 'btn ghost small', text: 'Open', disabled: fb.busy,
        title: `Load ${c.accession} directly into the workspace`,
        onclick: () => openBatchCaseInWorkspace(c).catch((err) => toast(err.message))
      }))
    );
  }));

  preview.replaceChildren(el('table', { class: 'fb-table' }, thead, tbody));
  const nSel = fb.selected.size;
  saveBtn.disabled = fb.busy || nSel === 0;
  saveBtn.textContent = fb.busy ? 'Saving…' : (nSel ? `Save ${nSel} case${nSel === 1 ? '' : 's'} to Drive` : 'Save selected to Drive');
}

function initFrozenBatch() {
  nodes.frozenBatch?.addEventListener('click', () => { openFrozenBatch(); });
  $('#fb-input')?.addEventListener('input', () => { parseFrozenBatchInput().catch((err) => toast(err.message)); });
  $('#fb-parse-ai')?.addEventListener('click', () => parseFrozenBatchWithAi());
  $('#fb-clear')?.addEventListener('click', () => {
    if (fb.busy) return;
    if ($('#fb-input')) $('#fb-input').value = '';
    if ($('#fb-progress')) $('#fb-progress').textContent = '';
    fb.parsed = null; fb.selected.clear(); fb.saved.clear();
    renderFrozenBatch();
  });
  $('#fb-save-all')?.addEventListener('click', () => saveSelectedFrozenBatch());
}

/**
 * Read the Settings form back into the stored config. Shared by the workspace and the gate, which
 * has no `initDrive` to hang a submit handler on but must still be able to fix a wrong client id
 * or add an address to the allow-list.
 */
function applySettingsForm() {
  setDensity($('#cfg-density').value);
  if ($('#cfg-festiveMode')) {
    updateFestivePrefs({
      mode: $('#cfg-festiveMode').value,
      theme: $('#cfg-festiveTheme')?.value || 'auto',
      toasts: $('#cfg-festiveToasts') ? !!$('#cfg-festiveToasts').checked : true
    });
  }
  const patch = {};
  for (const k of ['clientId', 'folderId', 'sheetName', 'scopeMode']) patch[k] = $(`#cfg-${k}`).value.trim();
  // A built-in list is fixed in the build, so the Settings field is read-only and saves nothing.
  if (!BUILT_IN_ALLOWED.length) patch.allowedEmails = parseAllowList($('#cfg-allowedEmails').value);
  // A different sheet name, client id or scope invalidates the cached Sheet; a different folder id
  // invalidates the folder this account had resolved as well, so it is probed again on next save.
  const resetSheet = patch.sheetName !== state.config.sheetName || patch.clientId !== state.config.clientId || patch.scopeMode !== state.config.scopeMode;
  const resetFolder = patch.folderId !== (state.config.folderId || '');
  if (resetSheet || resetFolder) patch.sheetId = '';
  const hadClientId = state.config.clientId;
  const nextCode = normaliseCode($('#cfg-proofCode').value);
  const nextOn = !!$('#cfg-proofOn').checked;
  const nextSync = $('#cfg-bridgeSync') ? !!$('#cfg-bridgeSync').checked : loadBridgeSync();
  saveProofSettings({ on: nextOn, code: nextCode }); // this browser only
  if ($('#cfg-proofAutoReady')) saveAutoProofread($('#cfg-proofAutoReady').checked);
  if ($('#cfg-bridgeSync')) saveBridgeSync(nextSync);
  if (!nextOn || !nextSync || nextCode !== state.bridge.testedCode) {
    state.bridge.checkedAt = 0;
    state.bridge.scoresAccession = '';
  }
  if ($('#cfg-proofBackend')) {
    saveVertexSettings({ backend: $('#cfg-proofBackend').value, proxyUrl: $('#cfg-proofProxyUrl')?.value });
  }
  if ($('#cfg-aiRules')) {
    const savedRules = saveAiRules($('#cfg-aiRules').value);
    pushAiRulesToDrive(savedRules);
  }
  if ($('#cfg-pathexamUrl')) {
    savePathExamSettings({ baseUrl: $('#cfg-pathexamUrl').value, token: $('#cfg-pathexamToken')?.value || '' });
  }
  saveConfig(patch);
  useAccount(); // the account's own folder and sheet ids survive a Settings save
  if (resetFolder) rememberForAccount(state.config, { folderId: patch.folderId, sheetId: '' });
  else if (resetSheet) rememberForAccount(state.config, { sheetId: '' });
  return { clientIdChanged: patch.clientId !== hadClientId };
}

/** Show only the credential inputs relevant to the selected AI backend and disable Auto-proofread when AI is off. */
function syncAiSettingsUi() {
  const on = !!$('#cfg-proofOn')?.checked;
  const backend = $('#cfg-proofBackend')?.value || 'hanslide';
  if ($('#cfg-proofAutoReady')) $('#cfg-proofAutoReady').disabled = !on;
  if ($('#cfg-bridgeSync')) $('#cfg-bridgeSync').disabled = !on || backend === 'vertex';
  if ($('#cfg-proofCode')) $('#cfg-proofCode').hidden = backend === 'vertex';
  if ($('#cfg-proofProxyUrl')) $('#cfg-proofProxyUrl').hidden = backend === 'hanslide';
}

function openSettings() {
  for (const k of ['clientId', 'folderId', 'sheetName', 'scopeMode']) $(`#cfg-${k}`).value = state.config[k] || '';
  const allow = $('#cfg-allowedEmails');
  allow.disabled = BUILT_IN_ALLOWED.length > 0;
  allow.value = allow.disabled ? '' : formatAllowList(state.config.allowedEmails);
  if (allow.disabled) allow.placeholder = `Fixed in this build: ${BUILT_IN_ALLOWED.length} Google account${BUILT_IN_ALLOWED.length === 1 ? '' : 's'}`;
  $('#cfg-density').value = document.documentElement.dataset.density || 'comfortable';
  if ($('#cfg-festiveMode')) $('#cfg-festiveMode').value = festivePrefs.mode;
  if ($('#cfg-festiveTheme')) $('#cfg-festiveTheme').value = festivePrefs.theme;
  if ($('#cfg-festiveToasts')) $('#cfg-festiveToasts').checked = !!festivePrefs.toasts;
  const proof = loadProofSettings();
  $('#cfg-proofOn').checked = proof.on;
  if ($('#cfg-proofAutoReady')) $('#cfg-proofAutoReady').checked = autoProofreadOn();
  if ($('#cfg-bridgeSync')) $('#cfg-bridgeSync').checked = loadBridgeSync();
  $('#cfg-proofCode').value = proof.code;
  const vertex = loadVertexSettings();
  if ($('#cfg-proofBackend')) $('#cfg-proofBackend').value = vertex.backend;
  if ($('#cfg-proofProxyUrl')) $('#cfg-proofProxyUrl').value = vertex.proxyUrl;
  if ($('#cfg-aiRules')) $('#cfg-aiRules').value = formatAiRules(loadAiRules());
  if ($('#cfg-aiRulesStatus')) $('#cfg-aiRulesStatus').textContent = aiRulesSync.status || (isSignedIn() ? 'Syncing with Google Drive…' : 'Saved locally on this browser (sign in to Google Drive to sync across computers).');
  if ($('#cfg-aiLogSummary')) $('#cfg-aiLogSummary').textContent = formatAiLogSummary(loadAiLog());
  const peSet = loadPathExamSettings();
  if ($('#cfg-pathexamUrl')) $('#cfg-pathexamUrl').value = peSet.baseUrl;
  if ($('#cfg-pathexamToken')) $('#cfg-pathexamToken').value = peSet.token;
  if ($('#cfg-pathexamStatus')) {
    const cat = state.pathexam.state?.catalog;
    $('#cfg-pathexamStatus').textContent = state.pathexam.syncStatus || (cat
      ? `Catalog ready: ${cat.totalSlides} slides · ${cat.totalEntities} entities`
      : 'No PathExam catalog synced yet.');
  }
  $('#cfg-proofStatus').textContent = '';
  syncAiSettingsUi();
  nodes.signout.hidden = !isSignedIn();
  nodes.dlgSettings.showModal();
  const body = nodes.dlgSettings.querySelector('.dialog-body');
  if (body) body.scrollTop = 0;
  updateRefAtlasStatusUi();
  if (isSignedIn() && !aiRulesSync.synced) syncAiRulesFromDrive();
  if (isSignedIn() && !state.pathexam.driveSynced) syncPathExamFromDrive();
  if (isSignedIn() && !state.refAtlas.synced) syncRefAtlasFromDrive();
}

function initDrive() {
  for (const k of META_FIELDS) {
    nodes.meta[k].addEventListener('input', (e) => {
      markDirty({ accessionOnly: k === 'accession' });
      const prev = state.caseState.meta[k] || '';
      state.caseState.meta[k] = e.target.value;
      if (k === 'status' && prev !== 'signed' && e.target.value === 'signed') {
        celebrate(nodes.caseId, 'signed');
      }
      if (k === 'macro') {
        const hasText = !!e.target.value.trim();
        if (hasText && (!prev.trim() || e.inputType === 'insertFromPaste')) state.caseState.meta.useLisMacro = true;
        else if (!hasText) state.caseState.meta.useLisMacro = false;
      }
      if (k === 'status') cacheCase(state.caseState);
      else cacheCaseSoon(state.caseState);
      if (k === 'accession' || k === 'status') renderSaveStatus();
      if (k === 'accession') {
        scheduleBridgeSync();
        state.accMenu.browsingRecent = false;
        if (state.accMenu.open) {
          state.accMenu.activeIdx = 0;
          state.accMenu.userNavigated = false;
          renderAccessionDropdown();
        } else if (document.activeElement === nodes.meta.accession && canLookupDriveCases()) {
          openAccessionDropdown({ browseCurrent: false });
        }
      }
      if (k === 'imaging' || k === 'macro' || k === 'blockKey') autoSizeMetaTextareas();
      if (k === 'macro') { applyMacro(); render(); }
      else if (k === 'blockKey' || k === 'imaging') renderReport();
      if (k === 'specimen' || k === 'clinical') renderIntake();
    });
  }
  $('#meta-details')?.addEventListener('toggle', () => { if ($('#meta-details')?.open) autoSizeMetaTextareas(); });
  const dlgMacro = $('#dlg-macro-expand');
  const txtMacro = $('#macro-expand-text');
  $('#btn-macro-expand')?.addEventListener('click', () => {
    if (!dlgMacro || !txtMacro) return;
    txtMacro.value = state.caseState?.meta?.macro || '';
    dlgMacro.showModal();
    txtMacro.focus();
  });
  txtMacro?.addEventListener('input', () => {
    nodes.meta.macro.value = txtMacro.value;
    nodes.meta.macro.dispatchEvent(new Event('input', { bubbles: true }));
  });
  initLis();
  initIntake();
  nodes.meta.status.addEventListener('change', () => {
    const st = state.caseState?.meta?.status;
    if (st === 'ready' || st === 'signed') {
      const parts = state.caseState?.parts || [];
      const ps = summarisePartStatuses(parts);
      if (ps.hold > 0) {
        const held = parts.map((p, idx) => partStatusOf(p) === 'hold' ? `(${partTagFor(p, idx)})` : '').filter(Boolean).join(', ');
        toast(`Reminder: ${held} still marked On hold`);
      } else if (ps.total > 1 && !ps.allReady && ps.hasExplicitStatus) {
        toast(`Reminder: ${ps.draft} of ${ps.total} parts still marked Draft`);
      }
    }
    proofreadIfChanged();
    if (st === 'ready') syncBridgeForCase({ fetchCompleteness: true });
  }); // after 'input' has stored it
  $('#cfg-proofOn')?.addEventListener('change', syncAiSettingsUi);
  $('#cfg-proofBackend')?.addEventListener('change', syncAiSettingsUi);
  $('#btn-proof-test').addEventListener('click', testHanSlide);
  $('#btn-ai-log-export')?.addEventListener('click', exportAiLog);
  $('#btn-ai-log-clear')?.addEventListener('click', () => {
    if (!loadAiLog().length) return toast('AI log is already empty');
    if (!window.confirm('Clear all logged AI telemetry events on this browser? Your AI preference rules stay intact.')) return;
    clearAiLog();
    if ($('#cfg-aiLogSummary')) $('#cfg-aiLogSummary').textContent = formatAiLogSummary([]);
    toast('AI log cleared');
  });
  $('#btn-pathexam-sync')?.addEventListener('click', () => {
    savePathExamSettings({ baseUrl: $('#cfg-pathexamUrl')?.value || '', token: $('#cfg-pathexamToken')?.value || '' });
    syncPathExamLive();
  });
  $('#btn-pathexam-import')?.addEventListener('click', () => {
    const inp = $('#inp-pathexam-import');
    if (!inp) return;
    inp.onchange = async () => {
      const f = inp.files?.[0];
      inp.value = '';
      if (f) await importPathExamCatalogFile(f);
    };
    inp.click();
  });
  $('#btn-pathexam-export-flags')?.addEventListener('click', exportPendingScanFlags);
  $('#btn-refatlas-refresh')?.addEventListener('click', async () => {
    if (!isSignedIn()) { toast('Sign in with Google first to load your private Reference Atlas'); return; }
    await syncRefAtlasFromDrive({ force: true, silent: false });
  });
  $('#btn-refatlas-clear')?.addEventListener('click', async () => {
    const mod = await loadRefAtlas();
    await mod.clearPrivatePlateCache();
    mod.clearCachedRefAtlas();
    state.refAtlas.modifiedTime = '';
    if (state.caseState) render();
    toast('Cleared cached private reference plates on this browser');
  });
  nodes.btnObservatory?.addEventListener('click', () => openObservatory('coverage'));
  $('#cfg-proofCode').addEventListener('blur', (e) => { e.target.value = normaliseCode(e.target.value); });
  nodes.meta.accession.addEventListener('focus', () => {
    if (state.accMenu.suppressNextFocus) {
      state.accMenu.suppressNextFocus = false;
      return;
    }
    if (canLookupDriveCases()) openAccessionDropdown({ browseCurrent: true });
  });
  nodes.meta.accession.addEventListener('click', () => {
    if (!state.accMenu.open && canLookupDriveCases()) openAccessionDropdown({ browseCurrent: true });
  });
  nodes.meta.accession.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (state.accMenu.open) {
        e.preventDefault();
        closeAccessionDropdown();
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!state.accMenu.open && canLookupDriveCases()) openAccessionDropdown({ browseCurrent: true });
      const items = state.accMenu.items || [];
      if (!items.length) return;
      e.preventDefault();
      state.accMenu.userNavigated = true;
      state.accMenu.activeIdx = e.key === 'ArrowDown'
        ? (state.accMenu.activeIdx + 1) % items.length
        : (state.accMenu.activeIdx - 1 + items.length) % items.length;
      const active = items[state.accMenu.activeIdx];
      for (const id of String(active?.template || '').split('+')) prefetchTemplate(id.trim());
      renderAccessionDropdown();
      return;
    }
    if (e.key === 'Enter') {
      const typed = normaliseAccession(nodes.meta.accession.value);
      const exact = findExactAccessionRow(state.cases, typed);
      const items = state.accMenu.items || [];
      if (state.accMenu.open && state.accMenu.userNavigated && items[state.accMenu.activeIdx]) {
        e.preventDefault();
        openCaseFromAccessionBox(items[state.accMenu.activeIdx].accession);
        return;
      }
      if (exact) {
        e.preventDefault();
        openCaseFromAccessionBox(exact.accession);
        return;
      }
      if (state.accMenu.open && items.length && typed) {
        e.preventDefault();
        openCaseFromAccessionBox(items[state.accMenu.activeIdx]?.accession || typed);
        return;
      }
      if (typed && canLookupDriveCases()) {
        e.preventDefault();
        openCaseFromAccessionBox(typed);
      }
    }
  });
  nodes.meta.accession.addEventListener('blur', (e) => {
    closeAccessionDropdown();
    const n = normaliseAccession(e.target.value);
    if (n !== e.target.value) { e.target.value = n; state.caseState.meta.accession = n; cacheCase(state.caseState); }
    updateAccessionInlineOpen();
    scheduleBridgeSync({ forceScores: true });
  });
  nodes.accOpenBtn?.addEventListener('mousedown', (e) => { e.preventDefault(); });
  nodes.accOpenBtn?.addEventListener('click', () => openCaseFromAccessionBox(nodes.meta.accession.value));
  document.addEventListener('pointerdown', (e) => {
    if (state.accMenu.open && !nodes.accCombo?.contains(e.target)) closeAccessionDropdown();
  });
  nodes.save.addEventListener('click', () => doSave());
  nodes.saveNew.addEventListener('click', saveAndNew);
  nodes.signNew?.addEventListener('click', signAndNew);
  nodes.openDoc?.addEventListener('click', () => openCurrentDoc());
  nodes.open.addEventListener('click', doOpen);
  nodes.btnOpenNextReady?.addEventListener('click', () => {
    const nextReady = findNextReadyCase(state.cases, state.caseState?.meta?.accession);
    if (!nextReady) return openNote('No other unsigned Ready cases');
    openFromList(nextReady);
  });
  nodes.btnPullPriorNote?.addEventListener('click', lookupPriorIntoImagingNote);
  nodes.priorNoteAcc?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); lookupPriorIntoImagingNote(); }
  });
  initFrozenBatch();
  nodes.openSearch.addEventListener('input', (e) => renderCaseList(e.target.value));
  nodes.google.addEventListener('click', async () => {
    if (!state.config.clientId) { openSettings(); return toast('Paste the Google OAuth client id first'); }
    try { await ensureSignedIn(true, 'signin'); syncAiRulesFromDrive(); syncPathExamFromDrive(); syncRefAtlasFromDrive(); toast(`Signed in as ${currentUser() || 'Google user'}`); } catch (err) { toast(err.message); }
  });
  nodes.settings.addEventListener('click', openSettings);
  nodes.roadmap.addEventListener('click', () => { loadPanels().then((m) => m.openRoadmap()).catch((err) => toast(err.message)); });
  nodes.suggest.addEventListener('click', () => suggest(state.activePart, false));
  nodes.settingsForm.addEventListener('submit', (e) => {
    if (e.submitter?.value !== 'save') return;
    // A new client id invalidates the token issued by the old one, so the session has to go; on the
    // signed-in site that means the gate, as for Sign out.
    const prevScope = state.config.scopeMode;
    if (applySettingsForm().clientIdChanged) {
      if (gateEnabled(location.hostname)) return lockApp();
      resetRefAtlasSession();
      signOut();
    } else if (state.config.scopeMode !== prevScope) {
      state.refAtlas.synced = false;
      state.refAtlas.scopeDenied = false;
    }
    renderAccount(); render();
    toast('Settings saved');
  });
  // On the signed-in site Sign out is Lock: the workspace goes behind the gate instead of staying on
  // screen signed out, and the tab's draft is kept for this account only (security review
  // 2026-09-30). Signing in again always leaves for Google and reloads, so the gate runs again.
  nodes.signout.addEventListener('click', () => {
    if (gateEnabled(location.hostname)) return lockApp();
    resetRefAtlasSession();
    signOut(); renderAccount(); render(); nodes.dlgSettings.close(); toast('Signed out');
  });
  document.addEventListener('focusout', flushCachedCase);
  window.addEventListener('pagehide', flushCachedCase);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushCachedCase(); });
  window.addEventListener('beforeunload', (e) => { flushCachedCase(); if (state.dirty && !state.leaving && state.caseState?.drive?.savedAt) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('signout:redirect', () => { state.leaving = true; cacheCase(state.caseState); });
  renderAccount();
}

// ---------- keyboard ----------
function initKeys() {
  document.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable || e.target.closest?.('.chips, dialog');
    if (mod && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); if (nodes.dlgPalette.open) nodes.dlgPalette.close(); else openPalette(); return; }
    if (e.key === '/' && !mod && !e.altKey && !typing) { e.preventDefault(); openPalette(); return; }
    if (nodes.dlgPalette.open) return;
    if (mod && e.shiftKey && (e.key === 'C' || e.key === 'c')) { e.preventDefault(); doCopy(state.lastOut.diagnosis, 'Diagnosis'); }
    else if (mod && e.shiftKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); signAndNew(); }
    else if (mod && !e.shiftKey && (e.key === 's' || e.key === 'S')) { e.preventDefault(); doSave(); }
    else if (mod && e.key === 'Enter') { e.preventDefault(); doCopy(state.lastOut.report, 'Full report'); }
    // Ctrl+Shift+V pairs with the bridge script's Ctrl+Alt+H: harvest in the LIS, alt-tab, one key
    // here. The script's own hotkeys are scoped to the LIS window and cannot reach this page, so
    // without this the return leg is the only step in the round trip that needs the mouse. Not while
    // typing: in a text box Ctrl+Shift+V is paste-without-formatting, and capturing a stray clipboard
    // into the meta boxes instead of pasting it where the caret is would be a wrong-field surprise.
    else if (mod && e.shiftKey && !typing && (e.key === 'V' || e.key === 'v')) { e.preventDefault(); captureFromLis(); }
    else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); state.activePart = Math.min(state.activePart + 1, state.caseState.parts.length - 1); render(); }
    else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); state.activePart = Math.max(0, state.activePart - 1); render(); }
    else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); jumpToUnset(1); }
    else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); jumpToUnset(-1); }
    else if (e.altKey && !mod && !e.shiftKey && (e.code === 'Digit1' || e.key === '1')) { e.preventDefault(); toggleColumn('case'); }
    else if (e.altKey && !mod && !e.shiftKey && (e.code === 'Digit2' || e.key === '2')) { e.preventDefault(); toggleColumn('histo'); }
    else if (e.altKey && !mod && !e.shiftKey && (e.code === 'Digit3' || e.key === '3')) { e.preventDefault(); toggleColumn('report'); }
    else if (e.altKey && !mod && !e.shiftKey && (e.code === 'KeyA' || e.key === 'a' || e.key === 'A')) {
      const part = state.caseState?.parts?.[state.activePart];
      if (part && pathwaySupported(schemaOf(part))) {
        e.preventDefault();
        if (nodes.dlgPathway?.open) nodes.dlgPathway.close();
        else openPathwayChart(state.activePart);
      }
    } else if (e.altKey && !mod && !e.shiftKey && !typing && (e.code === 'KeyR' || e.key === 'r' || e.key === 'R')) {
      const part = state.caseState?.parts?.[state.activePart];
      if (part) {
        e.preventDefault();
        const next = partStatusOf(part) === 'ready' ? 'draft' : 'ready';
        const tag = partTagFor(part, state.activePart);
        setPartStatus(state.activePart, next);
        toast(`Part ${tag}: ${next === 'ready' ? 'Ready \u2713' : 'Draft'}`);
      }
    } else if (e.altKey && !mod && !e.shiftKey && !typing && (e.code === 'KeyH' || e.key === 'h' || e.key === 'H')) {
      const part = state.caseState?.parts?.[state.activePart];
      if (part) {
        e.preventDefault();
        const next = partStatusOf(part) === 'hold' ? 'draft' : 'hold';
        const tag = partTagFor(part, state.activePart);
        setPartStatus(state.activePart, next, { focusNote: next === 'hold' });
        toast(`Part ${tag}: ${next === 'hold' ? 'On hold' : 'Draft'}`);
      }
    }
  });
}

// ---------- boot ----------
/**
 * Start the offline copy (src/offline.js). When it already runs this tab its files are on the
 * computer and it starts at once, so a release that is waiting is taken at the first break. On a
 * first open it waits until the page has loaded, so it never competes with start-up for the network.
 */
function scheduleOffline() {
  const later = () => setTimeout(startOffline, 1000);
  if (offlineRunning()) startOffline();
  else if (document.readyState === 'complete') later();
  else window.addEventListener('load', later, { once: true });
}

/**
 * Open a case requested via `?case=<accession>` (e.g. from Han Slide's "Open in Han Sign-out").
 * Loads the saved case from Google Drive when signed in; if not saved yet (or offline/localhost),
 * starts a clean case pre-filled with that accession without overwriting an already-open copy of it.
 */
async function openLinkedCase(accession, defaultId) {
  const curAcc = normaliseAccession(state.caseState?.meta?.accession);
  if (accessionsMatch(curAcc, accession)) {
    toast(`Opened ${curAcc || accession}`);
    return;
  }
  const applyNewAccession = async (msg) => {
    await newCase(defaultId);
    state.caseState.meta.accession = accession;
    nodes.meta.accession.value = accession;
    render();
    cacheCase(state.caseState);
    toast(msg);
  };
  if (isSignedIn() && state.config?.clientId) {
    toast(`Opening ${accession}…`);
    try {
      const cs = await driveOpen(state.config, accession);
      const ids = templatesInUse(cs);
      if (!ids.every((id) => entryOf(id))) {
        toast(`Could not open ${accession}: its template is not installed`);
        return;
      }
      await ensureTemplates(ids);
      markAllPopulatedTouched(cs);
      setCase(cs, 0);
      toast(`Opened ${accession}`);
      return;
    } catch (err) {
      if (err?.notFound) {
        await applyNewAccession(`${accession} is not saved in Drive yet — ready to start`);
        return;
      }
      toast(`Could not open ${accession}: ${err.message}`);
      return;
    }
  }
  await applyNewAccession(`Ready for ${accession}`);
}

async function boot() {
  initTheme();
  initFestive();
  initDensity();
  initColumnLayout();
  mountOrganSprite(); // organ glyphs; non-blocking, falls back to a neutral glyph
  // Stash `?case=` before any OAuth redirect so a newly opened tab from Han Slide still opens the
  // requested case after signing in with Google.
  stashPendingCase(window.location.search);
  const back = consumeRedirect(); // did Google just send us back here?
  // The gate runs before any case is built, so a refused visitor gets an empty page rather than a
  // hidden-but-present workspace. Off on localhost so `npm run qa` drives the app without a
  // Google session — keyed on hostname only, never a flag a visitor could set.
  // Resolve the signed-in address before anything is decided or restored: the gate needs it, and so
  // does the tab's draft, which reopens only for the account that left it.
  if (isSignedIn() && !currentUser()) {
    await getToken(state.config, { interactive: false }).then((t) => fetchUserInfo(t)).catch(() => null);
  }
  useAccount(); // a returning session picks up its own folder and sheet before anything is loaded
  if (gateEnabled(location.hostname)) {
    const email = currentUser();
    const decision = gateState({
      enabled: true, signedIn: isSignedIn(), email, allowed: state.config.allowedEmails,
      builtIn: BUILT_IN_ALLOWED, digest: BUILT_IN_ALLOWED.length && email ? await emailDigest(email) : ''
    });
    if (decision !== 'open') {
      if (decision === 'denied' || back?.error) clearPendingCase();
      if (back?.error) toast(back.error === 'access_denied' ? 'Google sign-in was cancelled' : `Google sign-in failed: ${back.error}`);
      showGate(decision);
      // The sign-in screen starts the offline copy too, so a computer has it from its first open:
      // it holds the app's own files, which this screen has just loaded, and nothing from Google.
      // After the screen is up, so the copy can never stand in its way.
      scheduleOffline();
      return;
    }
  }
  [state.manifest, state.planned] = await Promise.all([loadManifest(), loadPlanned()]); // both preloaded by index.html on a build
  loadPicker();
  // A draft left on this tab by another account (locked, then somebody else signed in) is cleared
  // rather than shown to them; on the signed-in site so is an untagged one, left by the build
  // before drafts carried their account.
  const account = canonicalEmail(currentUser());
  setDraftOwner(account);
  const { caseState: saved, dropped: droppedDraft } = loadDraft(account, { strict: gateEnabled(location.hostname) });
  initDrive();
  initPalette();
  initModeSwitch();
  initCaseMenu();
  initHeaderElevation();
  nodes.dlgPathway?.querySelector('#pathway-close')?.addEventListener('click', () => nodes.dlgPathway.close());
  nodes.dlgPathway?.addEventListener('click', (e) => { if (e.target === nodes.dlgPathway) nodes.dlgPathway.close(); });
  window.addEventListener('resize', () => {
    if (nodes.dlgPathway?.open) fitAlgoChart(nodes.dlgPathway.querySelector('.cns-algo-canvas'));
  });
  nodes.caseId.addEventListener('click', () => { nodes.meta.accession.focus(); nodes.meta.accession.select?.(); });
  const defaultId = biopsyRow(state.manifest)[0]?.id || state.manifest[0].id; // most-used small biopsy
  let draftFallbackToast = '';
  if (saved && templatesInUse(saved).every((id) => entryOf(id))) {
    try {
      await ensureTemplates(templatesInUse(saved));
      markAllPopulatedTouched(saved);
      setCase(saved, 0);
    } catch {
      await newCase(defaultId);
      draftFallbackToast = 'Could not load the previous draft template offline — started a blank case';
    }
  } else await newCase(defaultId);
  const wantedCase = takePendingCase(window.location.search);
  if (wantedCase) {
    const cleaned = stripCaseParam(window.location.href);
    if (cleaned) try { history.replaceState(null, '', cleaned); } catch { /* ignore */ }
    await openLinkedCase(wantedCase, defaultId);
  }
  if (isSignedIn() && !currentUser()) fetchUserInfo(await getToken(state.config, { interactive: false })).then(() => { useAccount(); renderAccount(); syncAiRulesFromDrive(); syncPathExamFromDrive(); syncRefAtlasFromDrive(); }).catch(() => {});
  else if (isSignedIn()) { syncAiRulesFromDrive(); syncPathExamFromDrive(); syncRefAtlasFromDrive(); }
  const note = takeNote(); // what New case or Save & new said before a release or a renewed sign-in reloaded the page
  if (back?.error) toast(back.error === 'access_denied' ? 'Google sign-in was cancelled' : `Google sign-in failed: ${back.error}`);
  // A resumed Save or Open belonged to the draft that was cleared, so it is not carried out.
  else if (droppedDraft) toast('New case: the draft left on this tab was not saved under this account');
  else if (draftFallbackToast) toast(draftFallbackToast);
  else if (back?.token) {
    if (back.action === 'save') { state.dirty = true; queueMicrotask(doSave); }
    else if (back.action === 'savenew') { state.dirty = true; queueMicrotask(saveAndNew); }
    else if (back.action === 'signnew') { state.dirty = true; queueMicrotask(signAndNew); }
    else if (back.action === 'open') queueMicrotask(doOpen);
    else if (back.action === 'renew') toast(note || 'Google sign-in renewed');
    else if (!wantedCase) toast('Signed in');
  } else if (note) toast(note);

  nodes.addPart.addEventListener('click', addPart);
  nodes.example.addEventListener('click', loadExample);
  nodes.newCase.addEventListener('click', () => {
    if (state.dirty && !window.confirm('Discard unsaved changes to this case?')) return;
    startNewCase('New case').catch((err) => toast(err.message));
  });
  nodes.copyDx.addEventListener('click', () => doCopy(state.lastOut.diagnosis, 'Diagnosis'));
  nodes.copyReport.addEventListener('click', () => doCopy(state.lastOut.report, 'Full report'));
  nodes.copyLis?.addEventListener('click', () => copyForLis(MICRO_DX_KEYS));
  nodes.copyLisFull?.addEventListener('click', () => { closeCaseMenu(); copyForLis(PAYLOAD_KEYS); });
  nodes.lisCapture?.addEventListener('click', captureFromLis);
  nodes.revertAll.addEventListener('click', revertAllEdits);
  initBridgeV2Ui();
  initKeys();
  scheduleOffline();
  setTimeout(ensureWishlistLoaded, 4000); // deferred past initial report & SW install so start-up request count stays unchanged
}

boot().catch((err) => {
  scheduleOffline();
  const resetCacheAndReload = async () => {
    try {
      const regs = await navigator.serviceWorker?.getRegistrations?.();
      if (regs) await Promise.all(regs.map((r) => r.unregister()));
      if (window.caches) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
    } catch { /* ignore */ }
    window.location.reload();
  };
  nodes.blocks.replaceChildren(
    el('div', { class: 'block' },
      el('pre', { text: `Failed to start: ${err.message}` }),
      el('div', { style: 'display:flex;gap:8px;margin-top:10px;flex-wrap:wrap' },
        el('button', { type: 'button', class: 'btn primary small', text: 'Reload', onclick: () => window.location.reload() }),
        el('button', { type: 'button', class: 'btn ghost small', text: 'Reset offline cache & reload', onclick: () => resetCacheAndReload() })
      )
    )
  );
});
