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
import {
  CYTO_ALGO_TEMPLATE_IDS,
  QMH_CYTO_DISPLAY_STAINS,
  LYMPH_NODE_FNA_MATRIX_GROUPS,
  URINE_MATRIX_GROUPS,
  EFFUSION_MATRIX_GROUPS,
  RESPIRATORY_MATRIX_GROUPS,
  cytoAlgoSupported,
  extractCytoAncillaryIhcMap,
  toggleCytoAncillaryIhcPatch,
  buildLymphNodeFnaMatrixCards,
  deriveLymphNodeFna,
  buildLymphNodeFnaAlgoView,
  renderLymphNodeFnaAlgoDrawer,
  toggleUrineParisCriterionPatch,
  buildUrineMatrixCards,
  deriveUrineCytology,
  buildUrineAlgoView,
  renderUrineAlgoDrawer,
  toggleEffusionCellBlockIhcPatch,
  buildEffusionMatrixCards,
  deriveEffusionCytology,
  buildEffusionAlgoView,
  renderEffusionAlgoDrawer,
  toggleRespiratoryIhcPatch,
  toggleRespiratoryPanelOptionPatch,
  buildRespiratoryMatrixCards,
  deriveRespiratoryCytology,
  buildRespiratoryAlgoView,
  renderRespiratoryAlgoDrawer,
  deriveCytoAlgo,
  buildCytoAlgoView,
  renderCytoAlgoDrawer,
  resolveAtlasTarget,
} from '../src/cytoalgo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const cytoAlgoSrc = fs.readFileSync(path.join(here, '..', 'src', 'cytoalgo.js'), 'utf8');

const registry = await loadAll();
const lnfTpl = registry.lymph_node_fna;
const urineTpl = registry.urine_cytology;
const effTpl = registry.effusion_cytology;
const respTpl = registry.respiratory_cytology;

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

const lnfRefs = collectRefs(lnfTpl.schema);
const urineRefs = collectRefs(urineTpl.schema);
const effRefs = collectRefs(effTpl.schema);
const respRefs = collectRefs(respTpl.schema);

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
    } else if (field.type === 'checkbox') {
      assert.equal(typeof val, 'boolean', `expected boolean for checkbox "${fid}" (${contextLabel})`);
    } else if (field.type === 'number') {
      assert.ok(
        typeof val === 'number' || typeof val === 'string',
        `expected number/string for number "${fid}" (${contextLabel})`
      );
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

function runTemplate(tpl, patchValues = {}) {
  const cs = createCase(tpl.schema, 1);
  cs.parts[0].values = { ...cs.parts[0].values, ...patchValues };
  return generate(tpl.schema, tpl.generator, cs);
}

test('src/cytoalgo.js is a pure zero-DOM British-English ES module with 100% QMH-grounded stain inventory', () => {
  assert.deepEqual(CYTO_ALGO_TEMPLATE_IDS, [
    'lymph_node_fna',
    'urine_cytology',
    'effusion_cytology',
    'respiratory_cytology',
  ]);
  for (const tpl of [
    lnfTpl.schema,
    urineTpl.schema,
    effTpl.schema,
    respTpl.schema,
    'lymph_node_fna',
    'urine_cytology',
    'effusion_cytology',
    'respiratory_cytology',
  ]) {
    assert.equal(cytoAlgoSupported(tpl), true);
  }
  assert.equal(cytoAlgoSupported('thyroid_fna'), false);
  assert.equal(cytoAlgoSupported('cns_tumour'), false);

  // Strictly zero DOM globals in src/cytoalgo.js
  assert.doesNotMatch(cytoAlgoSrc, /\b(?:document|window)\b/i);

  // Crisp British-English source audit (zero American spellings)
  assert.doesNotMatch(
    cytoAlgoSrc,
    /\b(?:tumor|tumors|favor|favors|favored|favoring|hemorrhage|hemorrhagic|hemosiderin|necrotizing|non-necrotizing|keratinization|keratinizing|non-keratinizing|molding|catheterized|characterized|estrogen)\b/i
  );
  assert.match(cytoAlgoSrc, /tumour/);
  assert.match(cytoAlgoSrc, /haemosiderin/);
  assert.match(cytoAlgoSrc, /keratinisation/);
  assert.match(cytoAlgoSrc, /non-necrotising/);
  assert.match(cytoAlgoSrc, /moulding/);
  assert.match(cytoAlgoSrc, /catheterised/);

  // Every stain in QMH_CYTO_DISPLAY_STAINS exists verbatim in HOSPITAL_IHC_INVENTORY
  for (const stain of QMH_CYTO_DISPLAY_STAINS) {
    assert.ok(CANONICAL_QMH_IHC_NAMES.has(stain), `QMH_CYTO_DISPLAY_STAINS "${stain}" missing from src/ihcinventory.js`);
  }
});

test('toggleCytoAncillaryIhcPatch round-trips cell-block IHC in values.ancillary without trailing double periods', () => {
  let v = { ancillary: '' };
  v = { ...v, ...toggleCytoAncillaryIhcPatch(v, 'TTF-1', 'pos') };
  assert.equal(v.ancillary, 'Immunostaining on the cell block shows the tumour cells to be positive for TTF-1');

  v = { ...v, ...toggleCytoAncillaryIhcPatch(v, 'CK7', 'pos') };
  v = { ...v, ...toggleCytoAncillaryIhcPatch(v, 'p40', 'neg') };
  assert.equal(
    v.ancillary,
    'Immunostaining on the cell block shows the tumour cells to be positive for TTF-1 and CK7 and negative for p40'
  );

  // Verify generator rendering has a single clean full stop (zero '..')
  const out = runTemplate(lnfTpl, {
    category: 'L5. Malignant',
    malignantDx: 'Metastatic adenocarcinoma',
    favourPrimary: 'Consistent with lung primary',
    ancillary: v.ancillary,
  });
  assert.ok(out.microscopy.includes(`${v.ancillary}.`));
  assert.doesNotMatch(out.microscopy, /\.\./);

  // Handles markers with periods (NKX3.1, CAM 5.2) and ISH probes (EBER ISH) without splitting mid-token
  v = { ...v, ...toggleCytoAncillaryIhcPatch(v, 'NKX3.1', 'neg') };
  v = { ...v, ...toggleCytoAncillaryIhcPatch(v, 'EBER ISH', 'pos') };
  const parsed = extractCytoAncillaryIhcMap(v.ancillary);
  assert.equal(parsed['TTF-1'], 'pos');
  assert.equal(parsed.CK7, 'pos');
  assert.equal(parsed.p40, 'neg');
  assert.equal(parsed['NKX3.1'], 'neg');
  assert.equal(parsed['EBER ISH'], 'pos');

  // Flipping state & toggling off on repeat click preserves non-IHC sentences
  let multi = { ancillary: 'ZN and GMS stains are negative.' };
  multi = { ...multi, ...toggleCytoAncillaryIhcPatch(multi, 'CD20', 'pos', { cellNoun: 'atypical cells' }) };
  assert.equal(
    multi.ancillary,
    'ZN and GMS stains are negative. Immunostaining on the cell block shows the atypical cells to be positive for CD20'
  );
  multi = { ...multi, ...toggleCytoAncillaryIhcPatch(multi, 'CD20', 'neg', { cellNoun: 'atypical cells' }) };
  assert.equal(
    multi.ancillary,
    'ZN and GMS stains are negative. Immunostaining on the cell block shows the atypical cells to be negative for CD20'
  );
  multi = { ...multi, ...toggleCytoAncillaryIhcPatch(multi, 'CD20', 'neg', { cellNoun: 'atypical cells' }) };
  assert.equal(multi.ancillary, 'ZN and GMS stains are negative');
});

test('Adapter 1 (lymph_node_fna): Sydney L1-L5, EBUS bronchial-cartilage trap, CUP primary sync, 4-group matrix & JSDOM drawer', () => {
  assert.equal(LYMPH_NODE_FNA_MATRIX_GROUPS.length, 4);
  assert.deepEqual(LYMPH_NODE_FNA_MATRIX_GROUPS.map((g) => g.id), [
    'reactive_infectious',
    'lymphoma_hodgkin',
    'metastatic_thoracic_hn',
    'metastatic_extrathoracic',
  ]);
  const allCards = buildLymphNodeFnaMatrixCards('all', {});
  assert.ok(allCards.length >= 15, `expected >= 15 lymph_node_fna matrix cards, got ${allCards.length}`);

  for (const card of allCards) {
    assertValidSchemaPatch(lnfTpl.schema, card.choosePatch, `ln_fna card ${card.id}`);
    const hit = resolveAtlasTarget(card.atlasTarget, lnfRefs);
    assert.ok(hit && hit.count > 0, `expected non-null atlasTarget on ln_fna card ${card.id}`);
  }

  // 1. EBUS-TBNA bronchial epithelial cells & cartilage only -> unrepresentative L1 trap + 1-click fix pill
  const ebusTrap = deriveLymphNodeFna({
    specimenName: 'station 7',
    procedure: 'EBUS-TBNA',
    smearsAir: 2,
    smearsAlc: 2,
    cellBlock: 1,
    adequacy: 'Adequate',
    category: 'L2. Benign',
    features: ['Bronchial epithelial cells and cartilage'],
    lnFnaFeatures: [],
  });
  assert.equal(ebusTrap.funnelSteps.length, 4);
  assert.equal(ebusTrap.ebusCartilageOnlyTrap, true);
  assert.equal(ebusTrap.unhandledCartilageTrap, true);
  assert.equal(ebusTrap.funnelSteps[0].id, 'sydney_ebus_adequacy');
  assert.equal(ebusTrap.funnelSteps[0].state, 'next');
  const fixPill = ebusTrap.funnelSteps[0].quickPills.find((p) => p.id === 'fix_ebus_cartilage_l1');
  assert.ok(fixPill);
  assertValidSchemaPatch(lnfTpl.schema, fixPill.patch, 'EBUS L1 fix pill');
  assert.equal(fixPill.patch.category, 'L1. Inadequate / non-diagnostic');
  assert.equal(fixPill.patch.inadequacyReason, 'Bronchial epithelial cells and cartilage only');

  // Adding anthracotic macrophages / polymorphous lymphoid clears the bronchial-cartilage-only trap
  const ebusRepresented = deriveLymphNodeFna({
    specimenName: 'station 4R',
    procedure: 'EBUS-TBNA',
    smearsAir: 2,
    adequacy: 'Adequate',
    category: 'L2. Benign',
    features: ['Bronchial epithelial cells and cartilage', 'Anthracotic macrophages', 'Polymorphous lymphoid population'],
  });
  assert.equal(ebusRepresented.ebusCartilageOnlyTrap, false);
  assert.equal(ebusRepresented.funnelSteps[0].state, 'settled');

  // 2. Granulomatous lymphadenitis queues ZN + GMS (+ TB culture note when necrotising)
  const granD = deriveLymphNodeFna({
    category: 'L2. Benign',
    benignDx: 'Granulomatous inflammation, necrotising',
    features: ['Epithelioid granulomas', 'Necrosis'],
  });
  assert.deepEqual(granD.recommendedSpecial, ['ZN', 'GMS']);
  assert.ok(granD.recommendedMol.some((m) => /Mycobacterial culture/i.test(m)));
  assertGroundedHoldStains(granD, 'ln_fna granuloma');

  // 3. Monotonous lymphoid queues QMH lymphoid IHC + Flow cytometry in recommendedMol
  const lymphD = deriveLymphNodeFna({
    category: 'L4. Suspicious for malignancy',
    suspDx: 'Lymphoma',
    features: ['Monotonous small lymphoid population', 'Lymphoglandular bodies'],
  });
  assertGroundedHoldStains(lymphD, 'ln_fna lymphoma');
  assert.ok(lymphD.recommendedIhc.includes('CD20'));
  assert.ok(lymphD.recommendedMol.some((m) => /Flow cytometry/i.test(m)));

  // 4. CUP Coordinate Engine & 1-click Sync malignantDx & favourPrimary across primaries
  const lungCup = deriveLymphNodeFna({
    procedure: 'EBUS-TBNA',
    category: 'L4. Suspicious for malignancy',
    features: ['Cohesive epithelial clusters'],
    ancillary: 'Immunostaining on the cell block shows the tumour cells to be positive for TTF-1, Napsin A and CK7 and negative for p40 and CK20',
  });
  assert.equal(lungCup.cup.quadrant, 'CK7+/CK20\u2212');
  assert.equal(lungCup.cup.topSite, 'Lung (adenocarcinoma)');
  assert.equal(lungCup.canSyncPrimary, true);
  const syncLungPill = lungCup.funnelSteps[2].quickPills.find((p) => p.id === 'sync_ln_fna_cup');
  assert.ok(syncLungPill);
  assertValidSchemaPatch(lnfTpl.schema, syncLungPill.patch, 'ln_fna lung sync');
  assert.deepEqual(syncLungPill.patch, {
    category: 'L5. Malignant',
    malignantDx: 'Metastatic adenocarcinoma',
    favourPrimary: 'Consistent with lung primary',
  });

  // NPC EBER ISH+ sync & Thyroid TTF-1+/PAX8+/Thyroglobulin+ sync
  const npcCup = deriveLymphNodeFna({
    specimenName: 'right cervical level II',
    category: 'L5. Malignant',
    malignantDx: 'Metastatic squamous cell carcinoma',
    favourPrimary: 'Not stated',
    ancillary: 'Immunostaining on the cell block shows the tumour cells to be positive for p40 and EBER ISH',
  });
  assert.deepEqual(npcCup.syncCandidate.patch, {
    category: 'L5. Malignant',
    malignantDx: 'Metastatic nasopharyngeal carcinoma',
    favourPrimary: 'Consistent with nasopharyngeal primary',
  });

  const ptcCup = deriveLymphNodeFna({
    category: 'L5. Malignant',
    malignantDx: 'Metastatic carcinoma, type undetermined',
    ancillary: 'Immunostaining on the cell block shows the tumour cells to be positive for TTF-1, PAX8 and Thyroglobulin',
  });
  assert.deepEqual(ptcCup.syncCandidate.patch, {
    category: 'L5. Malignant',
    malignantDx: 'Metastatic papillary thyroid carcinoma',
    favourPrimary: 'Consistent with thyroid primary',
  });

  // Validate all quickPills across all 4 funnel steps
  for (const st of [...ebusTrap.funnelSteps, ...lungCup.funnelSteps, ...granD.funnelSteps]) {
    for (const qp of st.quickPills || []) {
      assertValidSchemaPatch(lnfTpl.schema, qp.patch, `ln_fna quickPill ${qp.id}`);
    }
  }

  // JSDOM drawer interaction test (Funnel, Matrix Choose entity, View plates, Queue Hold)
  const { host, el } = makeElHelper();
  const applied = [];
  let openedAtlas = null;
  let queuedHold = null;
  let activeTab = 'funnel';
  const part = {
    label: 'A',
    values: {
      specimenName: 'station 7',
      procedure: 'EBUS-TBNA',
      smearsAir: 2,
      cellBlock: 1,
      adequacy: 'Adequate',
      category: 'L2. Benign',
      benignDx: 'Granulomatous inflammation, necrotising',
      features: ['Epithelioid granulomas', 'Necrosis'],
      ancillary: '',
    },
  };
  const view = buildLymphNodeFnaAlgoView(part.values, { tab: 'funnel' });
  assert.equal(view.badge, 'WHO / Sydney Lymph Node FNA');

  renderLymphNodeFnaAlgoDrawer(host, {
    el,
    part,
    schema: lnfTpl.schema,
    allRefs: lnfRefs,
    drawerState: { tab: activeTab },
    onSelectTab: (t) => { activeTab = t; },
    onApplyPatch: (p) => applied.push(p),
    onOpenAtlasTarget: (hit) => { openedAtlas = hit; },
    onQueueHold: (h) => { queuedHold = h; },
  });
  assert.ok(host.querySelector('[data-step-id="sydney_ebus_adequacy"]'));
  assert.ok(host.querySelector('[data-step-id="sydney_tier_hold"]'));
  const holdBtn = host.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn);
  holdBtn.click();
  assert.deepEqual(queuedHold.recommendedSpecial, ['ZN', 'GMS']);

  // Switch to Matrix tab, click View plates (N) and Choose entity
  renderLymphNodeFnaAlgoDrawer(host, {
    el,
    part,
    schema: lnfTpl.schema,
    allRefs: lnfRefs,
    drawerState: { tab: 'matrix', matrixGroup: 'metastatic_thoracic_hn' },
    onApplyPatch: (p) => applied.push(p),
    onOpenAtlasTarget: (hit) => { openedAtlas = hit; },
  });
  const plateBtn = host.querySelector('.cns-plate-pill');
  assert.ok(plateBtn && /View plates \(\d+\)/.test(plateBtn.textContent));
  plateBtn.click();
  assert.ok(openedAtlas && openedAtlas.count > 0);
  const chooseBtn = host.querySelector('.cns-choose-entity');
  assert.ok(chooseBtn);
  chooseBtn.click();
  assert.equal(applied.length, 1);
  assertValidSchemaPatch(lnfTpl.schema, applied[0], 'ln_fna matrix choose');
});

test('Adapter 2 (urine_cytology): Paris 2.0 4-criterion calculator, volume override, LGUN fibrovascular-core & decoy traps, 4-group matrix & JSDOM drawer', () => {
  assert.equal(URINE_MATRIX_GROUPS.length, 4);
  assert.deepEqual(URINE_MATRIX_GROUPS.map((g) => g.id), [
    'benign_reactive_mimics',
    'lgun_auc',
    'shguc_hguc',
    'non_urothelial_secondary',
  ]);
  const allCards = buildUrineMatrixCards('all', {});
  assert.ok(allCards.length >= 12, `expected >= 12 urine matrix cards, got ${allCards.length}`);

  for (const card of allCards) {
    assertValidSchemaPatch(urineTpl.schema, card.choosePatch, `urine card ${card.id}`);
    const hit = resolveAtlasTarget(card.atlasTarget, urineRefs);
    assert.ok(hit && hit.count > 0, `expected non-null atlasTarget on urine card ${card.id}`);
  }

  // 1. Voided urine < 25 ml without atypia = suboptimal; atypia overrides low volume / Unsatisfactory -> Satisfactory!
  const lowVolBenign = deriveUrineCytology({
    specimenType: 'Voided urine',
    volume: '15',
    adequacy: 'Satisfactory',
    category: 'Negative for high grade urothelial carcinoma',
    features: ['Benign urothelial cells'],
  });
  assert.equal(lowVolBenign.lowVolumeVoidedSuboptimal, true);
  assert.equal(lowVolBenign.funnelSteps[0].state, 'next');

  const lowVolWithHguc = deriveUrineCytology({
    specimenType: 'Voided urine',
    volume: '10',
    adequacy: 'Unsatisfactory',
    category: 'Non-diagnostic / unsatisfactory',
    features: ['N:C ratio 0.7 or more', 'Hyperchromasia', 'Irregular nuclear membranes'],
  });
  assert.equal(lowVolWithHguc.unsatisfactoryWithAtypiaTrap, true);
  assert.equal(lowVolWithHguc.qualifiesHighGrade, true);

  // 2. Live Paris 2.0 4-Criterion Calculator: NHGUC -> AUC -> SHGUC / HGUC + synchronised toggles
  let uv = {
    specimenType: 'Voided urine',
    volume: '35',
    adequacy: 'Satisfactory',
    category: 'Negative for high grade urothelial carcinoma',
    features: ['Benign urothelial cells'],
    parisFeatures: [],
  };
  assert.equal(deriveUrineCytology(uv).parisCriteriaCount, 0);
  assert.equal(deriveUrineCytology(uv).derivedParisCategory, 'Negative for high grade urothelial carcinoma');

  // Sub-threshold (1 criterion only) -> AUC
  uv = { ...uv, ...toggleUrineParisCriterionPatch(uv, 'nc07') };
  assert.ok(uv.features.includes('N:C ratio 0.7 or more'));
  assert.ok(uv.parisFeatures.includes('Markedly increased N:C ratio'));
  const aucD = deriveUrineCytology(uv);
  assert.equal(aucD.parisCriteriaCount, 1);
  assert.equal(aucD.qualifiesHighGrade, false);
  assert.equal(aucD.derivedParisCategory, 'Atypical urothelial cells');

  // Add Hyperchromasia + Coarse chromatin -> qualifies for SHGUC / HGUC!
  uv = { ...uv, ...toggleUrineParisCriterionPatch(uv, 'hyperchromasia') };
  uv = { ...uv, ...toggleUrineParisCriterionPatch(uv, 'coarseChromatin') };
  const shgucD = deriveUrineCytology(uv);
  assert.equal(shgucD.parisCriteriaCount, 3);
  assert.equal(shgucD.qualifiesHighGrade, true);
  assert.equal(shgucD.derivedParisCategory, 'Suspicious for high grade urothelial carcinoma');

  // Add Necrotic background -> favours definitive HGUC
  uv = { ...uv, ...toggleUrineParisCriterionPatch(uv, 'necrosis') };
  const hgucD = deriveUrineCytology(uv);
  assert.equal(hgucD.derivedParisCategory, 'High grade urothelial carcinoma');

  // 1-click Apply Paris 2.0 HGUC produces a clean report with 0 validation warnings/errors
  const applyHgucPill = hgucD.funnelSteps[1].quickPills.find((p) => p.id === 'apply_paris_hguc');
  assert.ok(applyHgucPill);
  assertValidSchemaPatch(urineTpl.schema, applyHgucPill.patch, 'apply_paris_hguc');
  const hgucReport = runTemplate(urineTpl, { ...uv, ...applyHgucPill.patch });
  assert.deepEqual(hgucReport.issues, []);
  assert.match(hgucReport.diagnosis, /HIGH GRADE UROTHELIAL CARCINOMA \(Paris System: HGUC\)/);

  // 3. LGUN fibrovascular-core rule & Polyomavirus decoy trap
  const badLgun = deriveUrineCytology({
    specimenType: 'Bladder washing',
    volume: '40',
    adequacy: 'Satisfactory',
    category: 'Negative for high grade urothelial carcinoma',
    lgun: true,
    features: ['Benign urothelial cells', 'Urothelial tissue fragments'],
  });
  assert.equal(badLgun.lgunWithoutCoresTrap, true);
  assert.equal(badLgun.funnelSteps[2].state, 'next');

  const trueLgun = deriveUrineCytology({
    specimenType: 'Voided urine',
    volume: '35',
    adequacy: 'Satisfactory',
    category: 'Negative for high grade urothelial carcinoma',
    lgun: true,
    features: ['Benign urothelial cells', 'Urothelial tissue fragments', 'Fibrovascular cores'],
  });
  assert.equal(trueLgun.lgunWithoutCoresTrap, false);
  assert.equal(trueLgun.funnelSteps[2].state, 'settled');

  const decoyTrap = deriveUrineCytology({
    specimenType: 'Voided urine',
    volume: '30',
    adequacy: 'Satisfactory',
    category: 'Suspicious for high grade urothelial carcinoma',
    features: ['Benign urothelial cells', 'Polyomavirus (decoy) cells', 'N:C ratio 0.7 or more', 'Hyperchromasia'],
  });
  assert.equal(decoyTrap.decoyMimicOnly, true);
  assert.equal(decoyTrap.decoyOvercalledTrap, true);

  // 4. Non-urothelial / secondary malignancy QMH stain grounding & JSDOM drawer
  const otherMalD = deriveUrineCytology({
    volume: '30',
    cellBlock: 1,
    category: 'Other malignancy',
    otherMalignancy: 'Small cell neuroendocrine carcinoma',
  });
  assertGroundedHoldStains(otherMalD, 'urine small cell NEC');
  assert.ok(otherMalD.recommendedIhc.includes('Synaptophysin'));

  for (const st of [...hgucD.funnelSteps, ...badLgun.funnelSteps, ...otherMalD.funnelSteps]) {
    for (const qp of st.quickPills || []) {
      assertValidSchemaPatch(urineTpl.schema, qp.patch, `urine quickPill ${qp.id}`);
    }
  }

  const { host, el } = makeElHelper();
  const patches = [];
  let held = null;
  const part = {
    label: 'A',
    values: {
      specimenType: 'Catheterised urine',
      volume: '30',
      cellBlock: 1,
      adequacy: 'Satisfactory',
      category: 'Other malignancy',
      otherMalignancy: 'Metastatic carcinoma',
      features: ['Hyperchromasia', 'Irregular nuclear membranes'],
    },
  };
  const uView = buildUrineAlgoView(part.values, { tab: 'funnel' });
  assert.equal(uView.badge, 'Paris System 2.0 Urine');
  renderUrineAlgoDrawer(host, {
    el,
    part,
    schema: urineTpl.schema,
    allRefs: urineRefs,
    drawerState: { tab: 'funnel' },
    onApplyPatch: (p) => patches.push(p),
    onQueueHold: (h) => { held = h; },
  });
  assert.ok(host.querySelector('[data-step-id="paris_4_criteria_calculator"]'));
  host.querySelector('[data-quick-pill="paris_crit_nc07"]').click();
  assert.equal(patches.length, 1);
  assertValidSchemaPatch(urineTpl.schema, patches[0], 'urine quickPill click');
  const uHoldBtn = host.querySelector('#btn-cns-queue-hold');
  assert.ok(uHoldBtn);
  uHoldBtn.click();
  assert.ok(held && held.recommendedIhc.includes('GATA3'));
});

test('Adapter 3 (effusion_cytology): TIS ROM, IMIG cellBlockIhc toggles, Claudin-4 vs Mesothelioma conflict, CUP sync, 4-group matrix & JSDOM drawer', () => {
  assert.equal(EFFUSION_MATRIX_GROUPS.length, 4);
  assert.deepEqual(EFFUSION_MATRIX_GROUPS.map((g) => g.id), [
    'reactive_benign_washing',
    'mesothelial_spectrum',
    'metastatic_adenocarcinoma',
    'neuroendocrine_lymphoma_melanoma',
  ]);
  const allCards = buildEffusionMatrixCards('all', {});
  assert.ok(allCards.length >= 13, `expected >= 13 effusion matrix cards, got ${allCards.length}`);

  for (const card of allCards) {
    assertValidSchemaPatch(effTpl.schema, card.choosePatch, `effusion card ${card.id}`);
    const hit = resolveAtlasTarget(card.atlasTarget, effRefs);
    assert.ok(hit && hit.count > 0, `expected non-null atlasTarget on effusion card ${card.id}`);
  }

  // 1. Atomic cellBlockIhc toggles preserve schema option order and round-trip cleanly
  let ev = { cellBlockIhc: [] };
  ev = { ...ev, ...toggleEffusionCellBlockIhcPatch(ev, 'TTF-1 positive') };
  ev = { ...ev, ...toggleEffusionCellBlockIhcPatch(ev, 'Claudin-4 positive') };
  assert.deepEqual(ev.cellBlockIhc, ['Claudin-4 positive', 'TTF-1 positive']);
  assertValidSchemaPatch(effTpl.schema, ev, 'effusion cellBlockIhc toggle');

  // 2. IMIG 2024 rules: definitive Malignant Mesothelioma without BAP1/MTAP loss flagged; Claudin-4+ vs Mesothelioma conflict detected!
  const mesoNoLoss = deriveEffusionCytology({
    specimenType: 'Pleural fluid',
    volume: '80',
    adequacy: 'Adequate',
    category: 'Malignant',
    malignantType: 'Mesothelioma',
    malignantMorphology: 'Mesothelioma (morulae, scalloped borders, intercellular windows, macronucleoli)',
    cellBlockIhc: ['Calretinin / WT1 positive'],
  });
  assert.equal(mesoNoLoss.mesoDefinitiveWithoutLoss, true);
  assert.equal(mesoNoLoss.funnelSteps[1].state, 'next');
  assertGroundedHoldStains(mesoNoLoss, 'effusion meso no loss');

  const claudinConflict = deriveEffusionCytology({
    specimenType: 'Pleural fluid',
    volume: '100',
    adequacy: 'Adequate',
    category: 'Malignant',
    malignantType: 'Mesothelioma',
    cellBlockIhc: ['Claudin-4 positive', 'TTF-1 positive'],
  });
  assert.equal(claudinConflict.claudin4MesoConflict, true);
  assert.equal(claudinConflict.funnelSteps[2].state, 'next');
  assert.deepEqual(claudinConflict.syncCandidate.patch, {
    category: 'Malignant',
    malignantType: 'Metastatic adenocarcinoma',
    favourPrimary: 'Consistent with lung primary',
    malignantMorphology: 'Adenocarcinoma (three-dimensional clusters / mucin vacuoles)',
  });

  // BAP1 loss + Calretinin/WT1+ without Claudin-4 -> confirms Malignant Mesothelioma!
  const mesoConfirmed = deriveEffusionCytology({
    specimenType: 'Pleural fluid',
    volume: '120',
    adequacy: 'Adequate',
    category: 'Suspicious for malignancy',
    malignantType: 'Mesothelioma',
    cellBlockIhc: ['Calretinin / WT1 positive', 'BAP1 loss'],
  });
  assert.equal(mesoConfirmed.claudin4MesoConflict, false);
  assert.equal(mesoConfirmed.syncCandidate.patch.category, 'Malignant');
  assert.equal(mesoConfirmed.syncCandidate.patch.malignantType, 'Mesothelioma');

  // 3. Peritoneal HGSC CUP sync (Claudin-4+ / PAX8+ / ER+) & Pelvic washing endosalpingiosis alert
  const hgscD = deriveEffusionCytology({
    specimenType: 'Peritoneal (ascitic) fluid',
    volume: '60',
    adequacy: 'Adequate',
    category: 'Suspicious for malignancy',
    malignantType: 'Metastatic carcinoma, type undetermined',
    features: ['Reactive mesothelial cells', 'Foreign cell population', 'Papillary clusters', 'Psammoma bodies'],
    cellBlockIhc: ['Claudin-4 positive', 'PAX8 positive', 'ER positive'],
  });
  assert.equal(hgscD.tisRom, '82%');
  const syncEffPill = hgscD.funnelSteps[2].quickPills.find((p) => p.id === 'sync_effusion_cup');
  assert.ok(syncEffPill);
  assertValidSchemaPatch(effTpl.schema, syncEffPill.patch, 'effusion HGSC sync');
  assert.equal(syncEffPill.patch.favourPrimary, 'Consistent with ovarian / tubal serous carcinoma');

  const pelvicWashD = deriveEffusionCytology({
    specimenType: 'Pelvic washing',
    volume: '20',
    adequacy: 'Adequate',
    category: 'Negative for malignancy',
    features: ['Reactive mesothelial cells', 'Papillary clusters', 'Psammoma bodies'],
  });
  assert.equal(pelvicWashD.isWashing, true);
  assert.equal(pelvicWashD.lowVolumeBenignEffusion, false);
  assert.equal(pelvicWashD.washingEndosalpingiosisAlert, true);

  for (const st of [...claudinConflict.funnelSteps, ...hgscD.funnelSteps]) {
    for (const qp of st.quickPills || []) {
      assertValidSchemaPatch(effTpl.schema, qp.patch, `effusion quickPill ${qp.id}`);
    }
  }

  // JSDOM drawer test
  const { host, el } = makeElHelper();
  const patches = [];
  let held = null;
  const part = {
    label: 'A',
    values: {
      specimenType: 'Pleural fluid',
      volume: '50',
      cellBlock: 1,
      adequacy: 'Adequate',
      category: 'Atypia of undetermined significance',
      features: ['Reactive mesothelial cells', 'Three-dimensional clusters'],
      cellBlockIhc: [],
    },
  };
  const effView = buildEffusionAlgoView(part.values, { tab: 'funnel' });
  assert.equal(effView.badge, 'TIS Serous Fluid & IMIG/CUP');
  assert.ok(effView.contextPills.includes('ROM ~66%'));
  renderEffusionAlgoDrawer(host, {
    el,
    part,
    schema: effTpl.schema,
    allRefs: effRefs,
    drawerState: { tab: 'funnel' },
    onApplyPatch: (p) => patches.push(p),
    onQueueHold: (h) => { held = h; },
  });
  assert.ok(host.querySelector('[data-step-id="tis_imig_cup_cellblock"]'));
  host.querySelector('[data-quick-pill="eff_chip_claudin4positive"]').click();
  assert.deepEqual(patches[0], { cellBlockIhc: ['Claudin-4 positive'] });
  const effHoldBtn = host.querySelector('#btn-cns-queue-hold');
  assert.ok(effHoldBtn);
  effHoldBtn.click();
  assert.ok(held && held.recommendedIhc.includes('Ber-EP4') && held.recommendedIhc.includes('Calretinin'));
  for (const s of held.recommendedIhc) {
    assert.ok(CANONICAL_QMH_IHC_NAMES.has(s), `non-QMH effusion hold stain "${s}"`);
  }
});

test('Adapter 4 (respiratory_cytology): Sputum alveolar-macrophage gate, PJP/Granuloma workup, IASLC 2-stain NSCC/NE triage, 4-group matrix & JSDOM drawer', () => {
  assert.equal(RESPIRATORY_MATRIX_GROUPS.length, 4);
  assert.deepEqual(RESPIRATORY_MATRIX_GROUPS.map((g) => g.id), [
    'benign_reactive_asthma',
    'infectious_granulomatous',
    'pulmonary_nscc',
    'neuroendocrine_metastatic',
  ]);
  const allCards = buildRespiratoryMatrixCards('all', {});
  assert.ok(allCards.length >= 14, `expected >= 14 respiratory matrix cards, got ${allCards.length}`);

  for (const card of allCards) {
    assertValidSchemaPatch(respTpl.schema, card.choosePatch, `respiratory card ${card.id}`);
    const hit = resolveAtlasTarget(card.atlasTarget, respRefs);
    assert.ok(hit && hit.count > 0, `expected non-null atlasTarget on respiratory card ${card.id}`);
  }

  // 1. Sputum without alveolar macrophages (and no atypia/pathogens) -> oral saliva inadequacy trap + 1-click fix pill
  const salivaSputum = deriveRespiratoryCytology({
    specimenType: 'Sputum (spontaneous)',
    adequacy: 'Adequate',
    category: 'Negative for malignancy',
    features: ['Benign bronchial epithelium'],
  });
  assert.equal(salivaSputum.sputumMissingMacrophagesTrap, true);
  assert.equal(salivaSputum.funnelSteps[0].state, 'next');
  const markNdPill = salivaSputum.funnelSteps[0].quickPills.find((p) => p.id === 'mark_sputum_nd');
  assert.ok(markNdPill);
  assertValidSchemaPatch(respTpl.schema, markNdPill.patch, 'respiratory sputum ND pill');
  const ndReport = runTemplate(respTpl, { specimenType: 'Sputum (spontaneous)', ...markNdPill.patch });
  assert.deepEqual(ndReport.issues.filter((i) => i.level === 'error'), []);
  assert.match(ndReport.diagnosis, /SQUAMOUS CELLS ONLY, NO ALVEOLAR MACROPHAGES/);

  // 2. Pneumocystis & Granuloma opportunistic workup (GMS / ZN holds & 1-click GMS+ confirmation)
  const pjpPending = deriveRespiratoryCytology({
    specimenType: 'Bronchoalveolar lavage',
    adequacy: 'Adequate',
    category: 'Negative for malignancy',
    features: ['Alveolar macrophages', 'Pneumocystis'],
    respInfectious: [],
  });
  assert.equal(pjpPending.pjpMissingGms, true);
  assert.ok(pjpPending.recommendedSpecial.includes('GMS'));
  assertGroundedHoldStains(pjpPending, 'respiratory PJP');
  const pjpPill = pjpPending.funnelSteps[1].quickPills.find((p) => p.id === 'confirm_pjp_gms');
  assert.ok(pjpPill);
  assertValidSchemaPatch(respTpl.schema, pjpPill.patch, 'confirm_pjp_gms');
  assert.deepEqual(pjpPill.patch.respInfectious, ['Pneumocystis jirovecii (GMS positive)']);

  const granResp = deriveRespiratoryCytology({
    specimenType: 'Bronchial washing',
    adequacy: 'Adequate',
    category: 'Negative for malignancy',
    features: ['Alveolar macrophages', 'Granuloma'],
  });
  assert.equal(granResp.granulomaMissingZnGms, true);
  assert.deepEqual(granResp.recommendedSpecial, ['ZN', 'GMS']);
  assertGroundedHoldStains(granResp, 'respiratory granuloma');

  // 3. IASLC Tissue-Sparing NSCC & Neuroendocrine Cell-Block Gate
  let rv = {
    specimenType: 'Bronchial washing',
    cellBlock: 1,
    adequacy: 'Adequate',
    category: 'Suspicious for malignancy',
    malignantType: 'Non-small cell carcinoma, NOS',
    features: ['Marked pleomorphism'],
    ihcTtf1: 'Not performed',
    ihcP40: 'Not performed',
  };
  rv = { ...rv, ...toggleRespiratoryIhcPatch(rv, 'ihcTtf1', 'Positive') };
  rv = { ...rv, ...toggleRespiratoryIhcPatch(rv, 'ihcP40', 'Negative') };
  assert.equal(rv.ihcTtf1, 'Positive');
  assert.equal(rv.ihcP40, 'Negative');
  const nsccFavAdeno = deriveRespiratoryCytology(rv);
  assert.equal(nsccFavAdeno.canSyncIhc, true);
  assert.deepEqual(nsccFavAdeno.syncCandidate.patch, {
    adequacy: 'Adequate',
    category: 'Malignant',
    malignantType: 'Non-small cell carcinoma, favour adenocarcinoma',
  });

  // Neuroendocrine: bland plasmacytoid without moulding/necrosis -> PSC IV Neoplasm (Carcinoid); with moulding -> PSC VI Small cell carcinoma
  const carcinoidD = deriveRespiratoryCytology({
    specimenType: 'Bronchial brushing',
    adequacy: 'Adequate',
    category: 'Atypical',
    features: ['Alveolar macrophages', 'Benign bronchial epithelium'],
    ihcInsm1: 'Positive',
    ihcSyn: 'Positive',
  });
  assert.deepEqual(carcinoidD.syncCandidate.patch, {
    adequacy: 'Adequate',
    category: 'Neoplasm',
    neoplasmType: 'Carcinoid / neuroendocrine tumour',
  });

  const sclcD = deriveRespiratoryCytology({
    specimenType: 'Bronchial brushing',
    adequacy: 'Adequate',
    category: 'Suspicious for malignancy',
    features: ['Small cells with nuclear moulding', 'Necrosis'],
    ihcInsm1: 'Positive',
    ihcSyn: 'Positive',
  });
  assert.deepEqual(sclcD.syncCandidate.patch, {
    adequacy: 'Adequate',
    category: 'Malignant',
    malignantType: 'Small cell carcinoma',
  });

  // IHC / Diagnosis discordance (SCC selected with TTF-1+ / p40-) + PD-L1/molecular toggle
  const discordantResp = deriveRespiratoryCytology({
    specimenType: 'Bronchial washing',
    adequacy: 'Adequate',
    category: 'Malignant',
    malignantType: 'Squamous cell carcinoma',
    ihcTtf1: 'Positive',
    ihcP40: 'Negative',
  });
  assert.equal(discordantResp.ihcDxDiscordance, true);
  assert.equal(discordantResp.funnelSteps[2].state, 'next');

  const pdl1Patch = toggleRespiratoryPanelOptionPatch({ respCellBlockIhc: [] }, 'PD-L1 / molecular testing requested');
  assert.deepEqual(pdl1Patch, { respCellBlockIhc: ['PD-L1 / molecular testing requested'] });
  assertValidSchemaPatch(respTpl.schema, pdl1Patch, 'PD-L1 toggle');

  for (const st of [...salivaSputum.funnelSteps, ...nsccFavAdeno.funnelSteps, ...pjpPending.funnelSteps]) {
    for (const qp of st.quickPills || []) {
      assertValidSchemaPatch(respTpl.schema, qp.patch, `respiratory quickPill ${qp.id}`);
    }
  }

  // JSDOM drawer & unified dispatcher verification
  assert.equal(deriveCytoAlgo('respiratory_cytology', rv).category, 'Suspicious for malignancy');
  const directRespView = buildRespiratoryAlgoView(rv, { tab: 'funnel' });
  assert.equal(directRespView.badge, 'WHO / PSC Respiratory Cytology');
  assert.equal(buildCytoAlgoView('respiratory_cytology', rv).badge, 'WHO / PSC Respiratory Cytology');
  assert.equal(deriveCytoAlgo('unknown_tpl', {}), null);

  const { host, el } = makeElHelper();
  const patches = [];
  let held = null;
  let openedAtlas = null;
  const part = {
    label: 'A',
    values: {
      specimenType: 'Bronchial washing',
      cellBlock: 1,
      adequacy: 'Adequate',
      category: 'Malignant',
      malignantType: 'Non-small cell carcinoma, NOS',
      features: ['Alveolar macrophages', 'Marked pleomorphism'],
      ihcTtf1: 'Not performed',
      ihcP40: 'Not performed',
    },
  };
  renderRespiratoryAlgoDrawer(host, {
    el,
    part,
    schema: respTpl.schema,
    allRefs: respRefs,
    drawerState: { tab: 'funnel' },
    onApplyPatch: (p) => patches.push(p),
    onOpenAtlasTarget: (hit) => { openedAtlas = hit; },
    onQueueHold: (h) => { held = h; },
  });
  assert.ok(host.querySelector('[data-step-id="resp_iaslc_cellblock_ihc"]'));
  host.querySelector('[data-quick-pill="resp_ihcTtf1_pos"]').click();
  assert.deepEqual(patches[0], { ihcTtf1: 'Positive' });
  const respHoldBtn = host.querySelector('#btn-cns-queue-hold');
  assert.ok(respHoldBtn);
  respHoldBtn.click();
  assert.ok(held && held.recommendedIhc.includes('TTF-1') && held.recommendedIhc.includes('p40'));
  assert.deepEqual(held.patchOnHold, { stainsPending: true });

  // Matrix tab Choose entity & View plates (N) across urine, effusion, and respiratory drawers
  for (const [tid, tpl, refs] of [
    ['urine_cytology', urineTpl, urineRefs],
    ['effusion_cytology', effTpl, effRefs],
    ['respiratory_cytology', respTpl, respRefs],
  ]) {
    const mPatches = [];
    let mAtlas = null;
    const cs = createCase(tpl.schema, 1);
    renderCytoAlgoDrawer(tid, host, {
      el,
      part: cs.parts[0],
      schema: tpl.schema,
      allRefs: refs,
      drawerState: { tab: 'matrix' },
      onApplyPatch: (p) => mPatches.push(p),
      onOpenAtlasTarget: (hit) => { mAtlas = hit; },
    });
    const pBtn = host.querySelector('.cns-plate-pill');
    assert.ok(pBtn, `expected View plates pill in ${tid} Matrix tab`);
    pBtn.click();
    assert.ok(mAtlas && mAtlas.count > 0, `expected resolved atlas target in ${tid}`);
    openedAtlas = mAtlas;
    const cBtn = host.querySelector('.cns-choose-entity');
    assert.ok(cBtn, `expected Choose entity button in ${tid} Matrix tab`);
    cBtn.click();
    assert.equal(mPatches.length, 1, `expected Choose entity patch on ${tid}`);
    assertValidSchemaPatch(tpl.schema, mPatches[0], `${tid} matrix choose`);
  }
  assert.ok(openedAtlas && openedAtlas.count > 0);
});

test('Every Matrix card across all 4 cytology templates generates a clean British-English report with 0 errors', () => {
  const suites = [
    ['lymph_node_fna', lnfTpl, buildLymphNodeFnaMatrixCards('all', {})],
    ['urine_cytology', urineTpl, buildUrineMatrixCards('all', {})],
    ['effusion_cytology', effTpl, buildEffusionMatrixCards('all', {})],
    ['respiratory_cytology', respTpl, buildRespiratoryMatrixCards('all', {})],
  ];
  for (const [tid, tpl, cards] of suites) {
    for (const card of cards) {
      const out = runTemplate(tpl, card.choosePatch);
      const errors = (out.issues || []).filter((i) => i.level === 'error');
      assert.deepEqual(errors, [], `${tid} card ${card.id} produced errors: ${JSON.stringify(errors)}`);
      assert.doesNotMatch(out.report, /undefined|null|\bNaN\b|\.\./, `${tid} card ${card.id} clean prose`);
    }
  }
});
