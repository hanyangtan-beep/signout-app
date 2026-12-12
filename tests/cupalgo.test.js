import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { loadAll } from '../src/registry.js';
import { createCase, generate } from '../src/engine.js';
import { COMMON_SPECIAL_STAINS } from '../src/holdstains.js';
import { HOSPITAL_IHC_INVENTORY } from '../src/ihcinventory.js';
import lnGen, { UPGRADE_TO as LN_UPGRADE_TO } from '../generators/lymphnode.js';
import {
  CUP_TEMPLATE_IDS,
  CK7_CK20_QUADRANTS,
  CUP_CANDIDATE_SITES,
  LIVER_LESION_MATRIX_GROUPS,
  PERITONEAL_MATRIX_GROUPS,
  LYMPH_NODE_MATRIX_GROUPS,
  cupAlgoSupported,
  deriveCupCoordinate,
  toggleLiverLesionIhcPatch,
  togglePeritonealIhcPatch,
  toggleLymphNodeIhcPatch,
  buildLiverLesionMatrixCards,
  deriveLiverLesion,
  buildLiverLesionAlgoView,
  renderLiverLesionAlgoDrawer,
  buildPeritonealMatrixCards,
  derivePeritonealNodule,
  buildPeritonealAlgoView,
  renderPeritonealAlgoDrawer,
  buildLymphNodeMatrixCards,
  deriveLymphNode,
  buildLymphNodeAlgoView,
  renderLymphNodeAlgoDrawer,
  resolveAtlasTarget,
} from '../src/cupalgo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const cupAlgoSrc = fs.readFileSync(path.join(here, '..', 'src', 'cupalgo.js'), 'utf8');

const registry = await loadAll();
const liverTpl = registry.liver_lesion_biopsy;
const periTpl = registry.peritoneal_nodule;
const lnTpl = registry.lymph_node;

function collectRefs(schema) {
  return schema.fields
    .filter((f) => f.reference)
    .map((f) => ({
      field: f,
      label: f.label || f.id,
      ref: f.reference,
      photoCount: (f.reference.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0),
    }));
}

const liverRefs = collectRefs(liverTpl.schema);
const periRefs = collectRefs(periTpl.schema);
const lnRefs = collectRefs(lnTpl.schema);

const CANONICAL_SPECIAL_NAMES = new Set(COMMON_SPECIAL_STAINS.map((s) => s.name));
const CANONICAL_QMH_IHC_NAMES = new Set(
  HOSPITAL_IHC_INVENTORY.filter((s) => !s.isControl).map((s) => s.displayName)
);

function assertValidSchemaPatch(schema, patch, contextLabel = '') {
  assert.ok(patch && typeof patch === 'object', `expected patch object (${contextLabel})`);
  const fieldsById = new Map(schema.fields.map((f) => [f.id, f]));
  for (const [fid, val] of Object.entries(patch)) {
    const field = fieldsById.get(fid);
    assert.ok(field, `unknown field "${fid}" on ${schema.id} (${contextLabel})`);
    if (field.type === 'multiselect') {
      assert.ok(Array.isArray(val), `expected array for multiselect "${fid}" (${contextLabel})`);
      for (const item of val) {
        assert.ok(
          field.options.includes(item),
          `invalid multiselect option "${item}" on "${schema.id}.${fid}" (${contextLabel})`
        );
      }
      if (Array.isArray(field.exclusive)) {
        for (const ex of field.exclusive) {
          if (val.includes(ex)) {
            assert.equal(val.length, 1, `exclusive option "${ex}" combined with other options on "${schema.id}.${fid}" (${contextLabel})`);
          }
        }
      }
    } else if (field.type === 'checkbox') {
      assert.equal(typeof val, 'boolean', `expected boolean for checkbox "${fid}" (${contextLabel})`);
    } else if (Array.isArray(field.options)) {
      assert.ok(
        field.options.includes(val),
        `invalid select option "${val}" on "${schema.id}.${fid}" (${contextLabel})`
      );
    }
  }
}

function assertGroundedHoldStains(derivation, label) {
  for (const sp of derivation.recommendedSpecial || []) {
    assert.ok(CANONICAL_SPECIAL_NAMES.has(sp), `unrecognised special stain "${sp}" (${label})`);
  }
  for (const ihc of derivation.recommendedIhc || []) {
    assert.ok(CANONICAL_QMH_IHC_NAMES.has(ihc), `non-QMH IHC displayName "${ihc}" (${label})`);
  }
}

function makeElHelper() {
  const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>');
  const doc = dom.window.document;
  const el = (tag, attrs = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [k, val] of Object.entries(attrs || {})) {
      if (val === null || val === undefined) continue;
      if (k === 'class') node.className = String(val);
      else if (k === 'text') node.textContent = String(val);
      else if (k.startsWith('on') && typeof val === 'function') {
        node.addEventListener(k.slice(2).toLowerCase(), val);
      } else {
        node.setAttribute(k, String(val));
      }
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined) continue;
      node.append(typeof child === 'string' ? doc.createTextNode(child) : child);
    }
    return node;
  };
  return { dom, doc, host: doc.getElementById('host'), el };
}

test('src/cupalgo.js is a pure zero-DOM British-English ES module supporting all 3 CUP templates', () => {
  assert.deepEqual(CUP_TEMPLATE_IDS, ['liver_lesion_biopsy', 'peritoneal_nodule', 'lymph_node']);
  for (const tpl of [liverTpl.schema, periTpl.schema, lnTpl.schema, 'liver_lesion_biopsy', 'peritoneal_nodule', 'lymph_node']) {
    assert.equal(cupAlgoSupported(tpl), true);
  }
  assert.equal(cupAlgoSupported('cns_tumour'), false);
  assert.equal(cupAlgoSupported('liver_biopsy'), false);

  // Strictly zero DOM globals in src/cupalgo.js
  assert.doesNotMatch(cupAlgoSrc, /\b(?:document|window)\b/i);

  // British English terminology check (no American spellings)
  assert.doesNotMatch(
    cupAlgoSrc,
    /\b(?:tumor|tumors|favor|favors|hemangioma|hemangioendothelioma|hemorrhage|hemosiderin|nevus|nevi|necrotizing|non-necrotizing|keratinizing|edema|estrogen)\b/i
  );
  assert.match(cupAlgoSrc, /tumour/);
  assert.match(cupAlgoSrc, /haemangioendothelioma/);
  assert.match(cupAlgoSrc, /naevus/);
  assert.match(cupAlgoSrc, /necrotising/);
});

test('generators/lymphnode.js exports non-breaking UPGRADE_TO handoff to lymphoma_node', () => {
  assert.equal(LN_UPGRADE_TO, lnGen.UPGRADE_TO);
  assert.equal(LN_UPGRADE_TO.to, 'lymphoma_node');
  assert.equal(LN_UPGRADE_TO.label, 'Switch to Lymphoma');
  assert.equal(LN_UPGRADE_TO.when({ result: 'Lymphoma - see comment' }), true);
  assert.equal(LN_UPGRADE_TO.when({ result: 'Negative - reactive' }), false);
  assert.equal(LN_UPGRADE_TO.when({ result: 'Metastatic carcinoma' }), false);

  assert.deepEqual(
    LN_UPGRADE_TO.map({
      specimenName: 'left cervical.',
      procedure: 'Excision',
      largestNode: '2.4 cm.',
      tissueSize: '3.5 x 2.5 x 1.5',
      blocks: 3,
      additionalNotes: 'Diffuse large lymphoid cells.',
    }),
    {
      specimenName: 'left cervical',
      procedure: 'Excisional biopsy',
      size: '2.4 cm',
      blocks: '3',
      notes: 'Diffuse large lymphoid cells',
    }
  );

  assert.equal(
    LN_UPGRADE_TO.map({ procedure: 'Sentinel lymph node biopsy' }).procedure,
    'Excisional biopsy'
  );
  assert.equal(
    LN_UPGRADE_TO.map({ procedure: 'Dissection', tissueSize: '4 x 3 x 2' }).procedure,
    'Resection'
  );
  assert.equal(
    LN_UPGRADE_TO.map({ procedure: 'Dissection', tissueSize: '4 x 3 x 2' }).size,
    '4 x 3 x 2'
  );
  assert.equal(LN_UPGRADE_TO.map({}).blocks, '1');
});

test('deriveCupCoordinate classifies all CK7 x CK20 quadrants, ranks all 18 primaries, and grounds second-line IHC to QMH', () => {
  assert.equal(CK7_CK20_QUADRANTS.length, 4);
  assert.equal(CUP_CANDIDATE_SITES.length, 18);

  assert.equal(deriveCupCoordinate({}).quadrant, 'CK7/CK20 pending');
  assert.equal(deriveCupCoordinate({ CK7: 'pos' }).quadrant, 'CK7/CK20 pending');
  assert.equal(deriveCupCoordinate({ CK7: 'pos', CK20: 'neg' }).quadrant, 'CK7+/CK20\u2212');
  assert.equal(deriveCupCoordinate({ CK7: 'neg', CK20: 'pos' }).quadrant, 'CK7\u2212/CK20+');
  assert.equal(deriveCupCoordinate({ CK7: 'pos', CK20: 'pos' }).quadrant, 'CK7+/CK20+');
  assert.equal(deriveCupCoordinate({ CK7: 'neg', CK20: 'neg' }).quadrant, 'CK7\u2212/CK20\u2212');

  // Supports raw string, Map, and parseIhc input formats
  assert.equal(deriveCupCoordinate('CK7-, CK20+, CDX2+, SATB2+').topSite, 'Colorectal / Appendiceal');
  assert.equal(
    deriveCupCoordinate(new Map([['CK7', '+'], ['CK20', '-'], ['TTF-1', '+'], ['Napsin A', '+']])).topSite,
    'Lung (adenocarcinoma)'
  );

  const classicProfiles = [
    ['Colorectal / Appendiceal', { CK7: 'neg', CK20: 'pos', CDX2: 'pos', SATB2: 'pos' }],
    ['Lung (adenocarcinoma)', { CK7: 'pos', CK20: 'neg', 'TTF-1': 'pos', 'Napsin A': 'pos' }],
    ['Breast', { CK7: 'pos', CK20: 'neg', GATA3: 'pos', ER: 'pos', 'GCDFP-15': 'pos' }],
    ['Tubo-ovarian / M\u00fcllerian', { CK7: 'pos', CK20: 'neg', PAX8: 'pos', WT1: 'pos', p53: 'aberrant' }],
    ['Endometrial', { CK7: 'pos', CK20: 'neg', PAX8: 'pos', WT1: 'neg', ER: 'pos', PR: 'pos' }],
    ['Pancreatobiliary / Upper GI', { CK7: 'pos', CK20: 'pos', 'Claudin 18': 'pos', SATB2: 'neg', GATA3: 'neg' }],
    ['Urothelial', { CK7: 'pos', CK20: 'pos', GATA3: 'pos', p40: 'pos', p63: 'pos' }],
    ['Prostatic', { CK7: 'neg', CK20: 'neg', 'NKX3.1': 'pos', PSA: 'pos' }],
    ['Renal cell', { CK7: 'neg', CK20: 'neg', PAX8: 'pos', 'CA-IX': 'pos' }],
    ['Hepatocellular', { CK7: 'neg', CK20: 'neg', 'Arginase-1': 'pos', 'HepPar-1': 'pos', 'Glypican-3': 'pos' }],
    ['Thyroid', { CK7: 'pos', CK20: 'neg', 'TTF-1': 'pos', PAX8: 'pos', Thyroglobulin: 'pos' }],
    ['Adrenocortical', { CK7: 'neg', CK20: 'neg', SF1: 'pos', Inhibin: 'pos', 'Melan-A': 'pos' }],
    ['Germ cell', { CK7: 'neg', CK20: 'neg', SALL4: 'pos', 'OCT3/4': 'pos' }],
    ['Squamous cell', { CK7: 'neg', CK20: 'neg', p40: 'pos', 'CK5/6': 'pos', p63: 'pos' }],
    ['Neuroendocrine (NET / NEC)', { CK7: 'neg', CK20: 'neg', Synaptophysin: 'pos', 'Chromogranin A': 'pos', INSM1: 'pos', SSTR2A: 'pos' }],
    ['Melanoma', { SOX10: 'pos', 'Melan-A': 'pos', HMB45: 'pos', PRAME: 'pos', 'AE1/AE3': 'neg' }],
    ['GIST', { DOG1: 'pos', CD117: 'pos', 'AE1/AE3': 'neg' }],
    ['Mesothelioma', { Calretinin: 'pos', 'D2-40': 'pos', WT1: 'pos', 'Ber-EP4': 'neg', 'Claudin-4': 'neg', BAP1: 'lost' }],
  ];

  for (const [expectedSite, profile] of classicProfiles) {
    const res = deriveCupCoordinate(profile);
    assert.equal(res.topSite, expectedSite, `expected ${expectedSite} to rank #1`);
    for (const st of res.recommendedIhc) {
      assert.ok(CANONICAL_QMH_IHC_NAMES.has(st), `non-QMH recommendedIhc "${st}" for ${expectedSite}`);
    }
  }

  // TTF-1 + PAX8 co-expression alone separates Thyroid from Lung and Mullerian
  assert.equal(deriveCupCoordinate({ CK7: 'pos', CK20: 'neg', 'TTF-1': 'pos', PAX8: 'pos' }).topSite, 'Thyroid');
});

test('Unified atomic IHC toggle helpers serialize cleanly and round-trip across all 3 templates', () => {
  // 1. toggleLiverLesionIhcPatch
  let liv = { ihc: 'HepPar-1-, Ki-67 15%' };
  liv = { ...liv, ...toggleLiverLesionIhcPatch(liv, 'CK7', 'pos') };
  assert.equal(liv.ihc, 'HepPar-1-, CK7+, Ki-67 15%');
  liv = { ...liv, ...toggleLiverLesionIhcPatch(liv, 'CK20', 'neg') };
  liv = { ...liv, ...toggleLiverLesionIhcPatch(liv, 'CDX2', 'pos') };
  assert.equal(liv.ihc, 'HepPar-1-, CK7+, CK20-, CDX2+, Ki-67 15%');
  // Flip CK7 from pos to neg
  liv = { ...liv, ...toggleLiverLesionIhcPatch(liv, 'CK7', 'neg') };
  assert.equal(liv.ihc, 'HepPar-1-, CK7-, CK20-, CDX2+, Ki-67 15%');
  // Toggle CK7 off by clicking neg again
  liv = { ...liv, ...toggleLiverLesionIhcPatch(liv, 'CK7', 'neg') };
  assert.equal(liv.ihc, 'HepPar-1-, CK20-, CDX2+, Ki-67 15%');

  // 2. togglePeritonealIhcPatch
  let peri = { ihcPos: ['WT1'], ihcNeg: ['calretinin'], ihcOther: '', bap1: 'Not performed', mtap: 'Not performed' };
  // Flipping calretinin to pos removes it from ihcNeg so it is NEVER in both arrays
  peri = { ...peri, ...togglePeritonealIhcPatch(peri, 'Calretinin', 'pos') };
  assert.deepEqual(peri.ihcPos, ['WT1', 'calretinin']);
  assert.deepEqual(peri.ihcNeg, []);
  // Ber-EP4 synonym maps to BerEP4 chip
  peri = { ...peri, ...togglePeritonealIhcPatch(peri, 'Ber-EP4', 'neg') };
  assert.deepEqual(peri.ihcNeg, ['BerEP4']);
  // BAP1 / MTAP select toggles
  peri = { ...peri, ...togglePeritonealIhcPatch(peri, 'BAP1', 'lost') };
  assert.equal(peri.bap1, 'Lost');
  peri = { ...peri, ...togglePeritonealIhcPatch(peri, 'BAP1', 'lost') };
  assert.equal(peri.bap1, 'Not performed');
  peri = { ...peri, ...togglePeritonealIhcPatch(peri, 'MTAP', 'retained') };
  assert.equal(peri.mtap, 'Retained');
  // Non-chip stains toggle cleanly in ihcOther
  peri = { ...peri, ...togglePeritonealIhcPatch(peri, 'NKX3.1', 'pos') };
  peri = { ...peri, ...togglePeritonealIhcPatch(peri, 'SOX10', 'neg') };
  assert.equal(peri.ihcOther, 'NKX3.1+, SOX10-');
  const periCase = createCase(periTpl.schema, 1);
  periCase.parts[0].values = { ...periCase.parts[0].values, ...peri, dx: 'Metastatic carcinoma' };
  const periOut = generate(periTpl.schema, periTpl.generator, periCase);
  assert.equal(periOut.issues.filter((i) => i.level === 'error').length, 0);

  // 3. toggleLymphNodeIhcPatch
  let ln = { result: 'Negative - reactive', ihc: ['None'], ihcResult: '' };
  // Single pancytokeratin SLN screen clears 'None' and leaves ihcResult blank for generator default prose
  ln = { ...ln, ...toggleLymphNodeIhcPatch(ln, 'MNF116', 'pos') };
  assert.deepEqual(ln.ihc, ['MNF116']);
  assert.equal(ln.ihcResult, '');
  // Multi-marker CUP panel on metastatic carcinoma builds structured sentence & valid chips
  let lnMet = { result: 'Metastatic carcinoma', ihc: ['None'], ihcResult: '' };
  lnMet = { ...lnMet, ...toggleLymphNodeIhcPatch(lnMet, 'CK7', 'pos') };
  lnMet = { ...lnMet, ...toggleLymphNodeIhcPatch(lnMet, 'CK20', 'neg') };
  lnMet = { ...lnMet, ...toggleLymphNodeIhcPatch(lnMet, 'TTF-1', 'pos') };
  lnMet = { ...lnMet, ...toggleLymphNodeIhcPatch(lnMet, 'CDX2', 'neg') };
  assert.deepEqual(lnMet.ihc, ['CK7', 'TTF-1', 'Other']);
  assert.equal(
    lnMet.ihcResult,
    'On immunohistochemistry, the tumour cells are positive for CK7 and TTF-1, and negative for CK20 and CDX2.'
  );
  assertValidSchemaPatch(lnTpl.schema, { ihc: lnMet.ihc, ihcResult: lnMet.ihcResult }, 'lnMet toggle');
  // Toggling off removes markers cleanly
  lnMet = { ...lnMet, ...toggleLymphNodeIhcPatch(lnMet, 'TTF-1', 'pos') };
  assert.deepEqual(lnMet.ihc, ['CK7', 'Other']);
  assert.equal(
    lnMet.ihcResult,
    'On immunohistochemistry, the tumour cells are positive for CK7, and negative for CK20 and CDX2.'
  );
});

test('Adapter 1 (liver_lesion_biopsy): 4-gate funnel, RCPath HCC/HCA/FNH vs CUP gates, 5-group matrix, and JSDOM drawer', () => {
  assert.equal(LIVER_LESION_MATRIX_GROUPS.length, 5);
  const allCards = buildLiverLesionMatrixCards('all', {});
  assert.ok(allCards.length >= 22, `expected >= 22 liver lesion matrix cards, got ${allCards.length}`);

  for (const card of allCards) {
    assertValidSchemaPatch(liverTpl.schema, card.choosePatch, `liver card ${card.id}`);
    const hit = resolveAtlasTarget(card.atlasTarget, liverRefs);
    assert.ok(hit && hit.count > 0, `expected valid atlasTarget on liver card ${card.id}`);
  }

  // Branch A: Hepatocellular (RCPath G050 3-marker HCC panel)
  const hccD = deriveLiverLesion({
    cores: 2,
    coreLength: 18,
    dx: 'Hepatocellular carcinoma',
    hccGrade: 'Well differentiated',
    ihc: 'HepPar-1+, glypican-3+, HSP70+',
    gs: 'Diffuse strong',
    reticulin: 'Lost',
    cd34: 'Diffuse sinusoidal',
    nonLesional: 'Present',
    bgFindings: ['Cirrhosis', 'Chronic hepatitis (specify aetiology)'],
    bgStageSystem: 'Ishak',
    bgStage: '6',
    bgAetiology: 'Hepatitis B',
  });
  assert.equal(hccD.funnelSteps.length, 4);
  assert.equal(hccD.funnelSteps[1].id, 'hepatocellular_gate');
  assert.equal(hccD.hcc3Count, 3);
  assert.ok(hccD.funnelSteps.every((s) => s.state === 'settled'));
  assertGroundedHoldStains(hccD, 'liver HCC');

  // Branch B: Metastatic CUP (CK7-/CK20+/CDX2+/SATB2+ -> 1-click Sync primarySite & dx)
  const cupD = deriveLiverLesion({
    cores: 1,
    coreLength: 14,
    dx: 'Metastatic adenocarcinoma',
    primarySite: '',
    ihc: 'CK7-, CK20+, CDX2+, SATB2+',
  });
  assert.equal(cupD.funnelSteps.length, 4);
  assert.equal(cupD.funnelSteps[1].id, 'ck7_ck20_grid');
  assert.equal(cupD.cup.quadrant, 'CK7\u2212/CK20+');
  assert.equal(cupD.needsSync, true);
  assert.deepEqual(cupD.syncCandidate.patch, { dx: 'Metastatic adenocarcinoma', primarySite: 'Colorectal' });
  const syncPill = cupD.funnelSteps[2].quickPills.find((p) => p.id === 'sync_liver_dx');
  assert.ok(syncPill, 'expected 1-click Sync primarySite & dx quickPill');
  assertValidSchemaPatch(liverTpl.schema, syncPill.patch, 'liver sync pill');

  // iCCA FGFR2 / IDH1 tissue-conservation rule & normalised view contract
  const iccaD = deriveLiverLesion({ dx: 'Intrahepatic cholangiocarcinoma', ihc: 'CK7+, CK20-' });
  assert.match(iccaD.funnelSteps[1].rule, /FGFR2/);
  assert.match(iccaD.funnelSteps[1].rule, /IDH1/);
  const livView = buildLiverLesionAlgoView({ dx: 'Metastatic adenocarcinoma', ihc: 'CK7-, CK20+, CDX2+' }, { matrixGroup: 'met_extra_gi' });
  assert.equal(livView.badge, 'Liver Mass / CUP Algorithm');
  assert.equal(livView.activeMatrixGroup, 'met_extra_gi');
  assert.equal(livView.footer.hasOverride, true);

  // Validate all quickPills across both hepatocellular and CUP branches
  for (const st of [...hccD.funnelSteps, ...cupD.funnelSteps]) {
    for (const qp of st.quickPills || []) {
      assertValidSchemaPatch(liverTpl.schema, qp.patch, `liver quickPill ${qp.id}`);
    }
  }

  // JSDOM drawer render & interactions
  const { host, el } = makeElHelper();
  const patches = [];
  let held = null;
  const part = { label: 'A', values: { dx: 'Metastatic adenocarcinoma', ihc: 'CK7-, CK20+' } };
  renderLiverLesionAlgoDrawer(host, {
    el,
    part,
    schema: liverTpl.schema,
    allRefs: liverRefs,
    drawerState: { tab: 'funnel' },
    onApplyPatch: (p) => patches.push(p),
    onQueueHold: (h) => { held = h; },
  });
  assert.ok(host.querySelector('[data-step-id="ck7_ck20_grid"]'));
  const holdBtn = host.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn);
  holdBtn.click();
  assert.ok(held && held.recommendedIhc.includes('CDX2'));
});

test('Adapter 2 (peritoneal_nodule): IMIG 2024, BAP1/MTAP, PSOGI 4-tier, Serous Mullerian, 4-group matrix, and JSDOM drawer', () => {
  assert.equal(PERITONEAL_MATRIX_GROUPS.length, 4);
  const allCards = buildPeritonealMatrixCards('all', {});
  assert.ok(allCards.length >= 18, `expected >= 18 peritoneal matrix cards, got ${allCards.length}`);

  for (const card of allCards) {
    assertValidSchemaPatch(periTpl.schema, card.choosePatch, `peritoneal card ${card.id}`);
    const hit = resolveAtlasTarget(card.atlasTarget, periRefs);
    assert.ok(hit && hit.count > 0, `expected valid atlasTarget on peritoneal card ${card.id}`);
  }

  // Branch A: IMIG 2024 Mesothelioma (2+ mesothelial, 2+ epithelial neg, BAP1 lost)
  const mesoD = derivePeritonealNodule({
    dx: 'Mesothelioma',
    ihcPos: ['calretinin', 'WT1', 'D2-40'],
    ihcNeg: ['BerEP4', 'claudin-4'],
    bap1: 'Lost',
    mtap: 'Retained',
    mesoInvasion: 'Adipose tissue',
  });
  assert.equal(mesoD.funnelSteps.length, 4);
  assert.equal(mesoD.mesoPosCount, 3);
  assert.equal(mesoD.epiNegCount, 2);
  assert.ok(mesoD.funnelSteps.every((s) => s.state === 'settled'));
  assertGroundedHoldStains(mesoD, 'peritoneal mesothelioma');

  // Branch B: PSOGI 2016 Mucinous peritoneal disease
  const psogiD = derivePeritonealNodule({
    dx: 'Mucinous peritoneal disease (PSOGI)',
    psogiCategory: 'Low-grade mucinous carcinoma peritonei',
    ihcPos: ['CK20', 'CDX2', 'SATB2'],
    primarySite: '',
  });
  assert.equal(psogiD.isPsogiBranch, true);
  assert.equal(psogiD.needsSync, true);
  assert.deepEqual(psogiD.syncCandidate.patch, {
    dx: 'Mucinous peritoneal disease (PSOGI)',
    primarySite: 'Appendiceal',
  });

  // Branch C: Serous Mullerian (PAX8+/WT1+ & aberrant p53 -> 1-click Apply derived primarySite & carcinomaType)
  const serousD = derivePeritonealNodule({
    dx: 'Metastatic carcinoma',
    carcinomaType: 'Adenocarcinoma',
    primarySite: '',
    ihcPos: ['CK7', 'PAX8', 'WT1', 'claudin-4'],
    ihcNeg: ['CK20', 'calretinin'],
    p53: 'Aberrant, overexpression',
  });
  assert.equal(serousD.needsSync, true);
  assert.deepEqual(serousD.syncCandidate.patch, {
    dx: 'Metastatic carcinoma',
    carcinomaType: 'High-grade serous carcinoma',
    primarySite: 'Tubo-ovarian',
  });
  const applyPill = serousD.funnelSteps[2].quickPills.find((p) => p.id === 'apply_peri_sync');
  assert.ok(applyPill);
  assertValidSchemaPatch(periTpl.schema, applyPill.patch, 'peritoneal apply sync pill');

  // Branch D: Necrotising granuloma queues ZN & GMS + normalised view contract
  const granD = derivePeritonealNodule({
    dx: 'Granulomatous inflammation',
    granType: 'Necrotising granulomas',
    specialStains: 'Not performed',
  });
  assert.deepEqual(granD.recommendedSpecial, ['ZN', 'GMS']);
  assertGroundedHoldStains(granD, 'peritoneal granuloma');
  const periView = buildPeritonealAlgoView({
    dx: 'Granulomatous inflammation',
    granType: 'Necrotising granulomas',
    specialStains: 'Not performed',
  });
  assert.equal(periView.badge, 'Peritoneal / IMIG / PSOGI Algorithm');
  assert.deepEqual(periView.footer.holdAction.patchOnHold, { stainsPending: true, specialStains: 'Pending' });

  for (const st of [...mesoD.funnelSteps, ...psogiD.funnelSteps, ...serousD.funnelSteps, ...granD.funnelSteps]) {
    for (const qp of st.quickPills || []) {
      assertValidSchemaPatch(periTpl.schema, qp.patch, `peritoneal quickPill ${qp.id}`);
    }
  }

  // JSDOM Matrix tab choose entity interaction
  const { host, el } = makeElHelper();
  let chosenCard = null;
  renderPeritonealAlgoDrawer(host, {
    el,
    part: { label: 'A', values: { dx: 'No evidence of malignancy' } },
    schema: periTpl.schema,
    allRefs: periRefs,
    drawerState: { tab: 'matrix', matrixGroup: 'mullerian_serous' },
    onChooseMatrixCard: (card) => { chosenCard = card; },
  });
  const chooseBtn = host.querySelector('.cns-choose-entity');
  assert.ok(chooseBtn);
  chooseBtn.click();
  assert.equal(chosenCard.entity, 'High-grade serous carcinoma (HGSC)');
});

test('Adapter 3 (lymph_node): Lymphoma handoff, Breast/Vulva/Melanoma SLN thresholds, Naevus vs Melanoma, CUP Sync tumourType, and JSDOM drawer', () => {
  assert.equal(LYMPH_NODE_MATRIX_GROUPS.length, 4);
  const allCards = buildLymphNodeMatrixCards('all', {});
  assert.ok(allCards.length >= 18, `expected >= 18 lymph node matrix cards, got ${allCards.length}`);

  for (const card of allCards) {
    assertValidSchemaPatch(lnTpl.schema, card.choosePatch, `lymph node card ${card.id}`);
    const hit = resolveAtlasTarget(card.atlasTarget, lnRefs);
    assert.ok(hit && hit.count > 0, `expected valid atlasTarget on lymph node card ${card.id}`);
  }

  // 1. Lymphoma handoff when result === 'Lymphoma - see comment'
  const lymView = buildLymphNodeAlgoView({ result: 'Lymphoma - see comment' });
  assert.ok(lymView.handoff);
  assert.equal(lymView.handoff.to, 'lymphoma_node');
  assert.equal(lymView.handoff.label, 'Lymphoma (WHO-HAEM5)');
  assert.match(lymView.handoff.reason, /WHO-HAEM5/);

  // 2. Breast SLN thresholds (<=0.2 mm ITC vs >0.2-2 mm Micromet vs >2 mm Macromet)
  const itcD = deriveLymphNode({ procedure: 'Sentinel lymph node biopsy', criteria: 'Breast', result: 'Isolated tumour cells', largestDeposit: '0.15' });
  assert.equal(itcD.handoff, null);
  assert.equal(itcD.funnelSteps.length, 4);
  assert.equal(itcD.positiveNodes, 0);
  assert.equal(itcD.involvedNodes, 1);

  const microD = deriveLymphNode({ criteria: 'Breast', result: 'Metastatic carcinoma', largestDeposit: '1.4' });
  assert.equal(microD.metCategory, 'Micrometastasis');

  const macroD = deriveLymphNode({ criteria: 'Breast', result: 'Metastatic carcinoma', largestDeposit: '4.5', extranodal: 'Present', eneExtent: '2 mm or less' });
  assert.equal(macroD.metCategory, 'Macrometastasis');
  assert.ok(macroD.funnelSteps.every((s) => s.state === 'settled'));

  // 3. Vulva AJCC 9th thresholds (pN1mi / pN1a / pN1b / pN1c)
  assert.equal(deriveLymphNode({ criteria: 'Vulva', result: 'Metastatic carcinoma', largestDeposit: '1.5' }).vulvaCategory, 'pN1mi');
  assert.equal(deriveLymphNode({ criteria: 'Vulva', result: 'Metastatic carcinoma', largestDeposit: '3.5' }).vulvaCategory, 'pN1a');
  assert.equal(deriveLymphNode({ criteria: 'Vulva', result: 'Metastatic carcinoma', largestDeposit: '6.5' }).vulvaCategory, 'pN1b');
  assert.equal(deriveLymphNode({ criteria: 'Vulva', result: 'Metastatic carcinoma', largestDeposit: '3.0', extranodal: 'Present' }).vulvaCategory, 'pN1c');

  // 4. CUP nodal metastasis with 1-click Sync tumourType quickPill
  const cupLn = deriveLymphNode({
    result: 'Metastatic carcinoma',
    ihc: ['CK7', 'TTF-1', 'Other'],
    ihcResult: 'On immunohistochemistry, the tumour cells are positive for CK7, TTF-1 and PAX8, and negative for CK20.',
    tumourType: '',
  });
  assert.equal(cupLn.cup.topSite, 'Thyroid');
  assert.equal(cupLn.canSyncTumourType, true);
  const syncPill = cupLn.funnelSteps[2].quickPills.find((p) => p.id === 'sync_ln_tumour_type');
  assert.ok(syncPill);
  assert.match(syncPill.patch.tumourType, /thyroid primary/);
  assertValidSchemaPatch(lnTpl.schema, syncPill.patch, 'ln sync tumourType pill');
  assertGroundedHoldStains(cupLn, 'ln CUP');

  for (const st of [...macroD.funnelSteps, ...cupLn.funnelSteps]) {
    for (const qp of st.quickPills || []) {
      assertValidSchemaPatch(lnTpl.schema, qp.patch, `ln quickPill ${qp.id}`);
    }
  }

  // 5. JSDOM handoff card renders & triggers onUpgradePart
  const { host, el } = makeElHelper();
  let upgraded = false;
  renderLymphNodeAlgoDrawer(host, {
    el,
    part: { label: 'A', values: { result: 'Lymphoma - see comment' } },
    schema: lnTpl.schema,
    allRefs: lnRefs,
    drawerState: { tab: 'funnel' },
    onUpgradePart: () => { upgraded = true; },
  });
  const handoffCard = host.querySelector('.cns-handoff-card');
  assert.ok(handoffCard, 'expected handoff card when result is Lymphoma - see comment');
  const switchBtn = handoffCard.querySelector('button');
  assert.ok(switchBtn);
  switchBtn.click();
  assert.equal(upgraded, true);
});
