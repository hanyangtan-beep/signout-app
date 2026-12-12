import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { loadAll } from '../src/registry.js';
import { createCase, generate } from '../src/engine.js';
import { findHospitalStain } from '../src/ihcinventory.js';
import {
  DX_OPTIONS,
  DLBCL,
  DOUBLE_HIT,
  FL,
  CHL,
  NLPHL,
  MIXED,
  MARKER_NAMES,
} from '../generators/lymphoma_node.js';
import {
  LYMPHOMA_MATRIX_GROUPS,
  ATLAS_TARGETS,
  setMarkersPatch,
  markerPill,
  markerResult,
  detectLymphomaBranch,
  deriveLymphoma,
  buildLymphomaMatrixCards,
  buildLymphomaAlgoView,
  renderLymphomaAlgoDrawer,
  resolveAtlasTarget,
} from '../src/lymphomaalgo.js';

const registry = await loadAll();
const lymphomaTpl = registry.lymphoma_node;
const schema = lymphomaTpl.schema;
const here = path.dirname(fileURLToPath(import.meta.url));
const algoSrcPath = path.join(here, '..', 'src', 'lymphomaalgo.js');

const allRefs = schema.fields
  .filter((f) => f.reference)
  .map((f) => ({
    field: f,
    label: f.label || f.id,
    ref: f.reference,
    photoCount: (f.reference.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0),
  }));

function makeDomHelper() {
  const dom = new JSDOM('<!doctype html><html><body><div id="drawer"></div></body></html>');
  const doc = dom.window.document;
  const el = (tag, attrs = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'value') node.value = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
    }
    for (const ch of children.flat()) {
      if (ch !== null && ch !== undefined && ch !== false) {
        node.append(typeof ch === 'string' ? doc.createTextNode(ch) : ch);
      }
    }
    return node;
  };
  return { doc, el, container: doc.getElementById('drawer') };
}

test('src/lymphomaalgo.js is pure zero-DOM, uses British English, and resolves all 21 illustrated Atlas targets', () => {
  const srcText = fs.readFileSync(algoSrcPath, 'utf8');
  assert.doesNotMatch(srcText, /\b(?:document|window)\b/, 'zero global DOM references in src/lymphomaalgo.js');
  assert.doesNotMatch(srcText, /\b(?:tumor|leukemia|centers|polarized|characterized|hematolymphoid)\b/i, 'British English enforced');

  // Every configured ATLAS_TARGETS entry resolves against schemas/lymphoma_node.json with images
  const targetEntries = Object.entries(ATLAS_TARGETS);
  assert.equal(targetEntries.length, 21);
  for (const [key, target] of targetEntries) {
    const hit = resolveAtlasTarget(target, allRefs);
    assert.ok(hit && hit.count > 0 && typeof hit.groupIdx === 'number', `Atlas target "${key}" (${target.fieldId} -> ${target.groupHeading}) must resolve to a photo group`);
  }

  // 5 matrix groups covering >= 18 valid DX_OPTIONS entities
  assert.deepEqual(
    LYMPHOMA_MATRIX_GROUPS.map((g) => g.id),
    ['large_b', 'small_b', 'hodgkin', 'tnk', 'reactive']
  );
  const allMatrixEntities = new Set();
  for (const grp of LYMPHOMA_MATRIX_GROUPS) {
    const cards = buildLymphomaMatrixCards(grp.id, {});
    assert.ok(cards.length >= 3, `Expected >=3 cards in matrix group ${grp.id}`);
    for (const card of cards) {
      assert.ok(DX_OPTIONS.includes(card.entity), `Matrix card entity "${card.entity}" must exist in DX_OPTIONS`);
      const hit = resolveAtlasTarget(card.atlasTarget, allRefs);
      assert.ok(hit && hit.count > 0, `Matrix card "${card.entity}" atlasTarget must resolve`);
      allMatrixEntities.add(card.entity);
    }
  }
  assert.ok(allMatrixEntities.size >= 18, `Expected >=18 distinct WHO-HAEM5 entities in matrix, got ${allMatrixEntities.size}`);
});

test('setMarkersPatch and markerPill atomically add, update, sort in MARKER_NAMES order, and toggle off IHC stains', () => {
  // Out-of-order insertion sorts strictly by canonical MARKER_NAMES order
  const p1 = setMarkersPatch({}, {
    CD3: 'Negative',
    MUM1: 'Positive',
    CD20: 'Positive',
    PAX5: 'Weak',
  });
  assert.deepEqual(p1, {
    panel: ['CD20', 'PAX5', 'MUM1', 'CD3'],
    r_CD20: 'Positive',
    r_PAX5: 'Weak',
    r_MUM1: 'Positive',
    r_CD3: 'Negative',
  });
  assert.ok(
    p1.panel.every((m, idx) => idx === 0 || MARKER_NAMES.indexOf(p1.panel[idx - 1]) < MARKER_NAMES.indexOf(m)),
    'panel preserves canonical MARKER_NAMES order'
  );

  // Supports pair arrays and toggling off a marker cleanly
  const p2 = setMarkersPatch(p1, [['PAX5', null], ['CD10', 'Negative']]);
  assert.deepEqual(p2.panel, ['CD20', 'CD10', 'MUM1', 'CD3']);
  assert.equal(p2.r_CD10, 'Negative');
  assert.equal(p2.r_PAX5, 'Positive'); // reset to schema select default while removed from panel
  assert.equal(markerResult({ ...p1, ...p2 }, 'PAX5'), '');
  assert.equal(markerResult({ ...p1, ...p2 }, 'CD10'), 'Negative');

  // markerPill toggles on when inactive and toggles off when already active with matching result
  const vInactive = { panel: ['CD20'], r_CD20: 'Positive' };
  const pillAdd = markerPill(vInactive, 'BCL6', 'Positive', 'BCL6 +');
  assert.equal(pillAdd.active, false);
  const vActive = { ...vInactive, ...pillAdd.patch };
  assert.deepEqual(vActive.panel, ['CD20', 'BCL6']);
  assert.equal(vActive.r_BCL6, 'Positive');

  const pillRemove = markerPill(vActive, 'BCL6', 'Positive', 'BCL6 +');
  assert.equal(pillRemove.active, true);
  const vRemoved = { ...vActive, ...pillRemove.getPatch(vActive) };
  assert.deepEqual(vRemoved.panel, ['CD20']);
  assert.equal(markerResult(vRemoved, 'BCL6'), '');
});

test('Large & High-Grade B-cell branch: Hans COO, MYC/BCL2 dual-expressor, Burkitt Ki-67, EBV+ DLBCL & Double-Hit FISH', () => {
  // 1. Non-GCB DLBCL with MYC/BCL2 dual expression
  let v = {
    dx: DLBCL,
    architecture: 'Effaced',
    pattern: 'Diffuse',
    cellSize: 'Large',
    ...setMarkersPatch({}, {
      CD20: 'Positive',
      CD3: 'Negative',
      CD10: 'Negative',
      BCL6: 'Positive',
      MUM1: 'Positive',
      MYC: 'Positive',
      BCL2: 'Positive',
    }),
    mycPct: '55',
    bcl2Pct: '80',
    ki67: '85',
    eber: 'Negative',
    fishMYC: 'Not rearranged',
    fishBCL2: 'Not rearranged',
  };
  const dNonGcb = deriveLymphoma(v);
  assert.equal(dNonGcb.branch, 'large_b');
  assert.equal(dNonGcb.hansCoo, 'non-GCB type');
  assert.equal(dNonGcb.isDualExpressor, true);
  assert.equal(dNonGcb.derivedEntity, DLBCL);
  assert.equal(dNonGcb.reclassification, null);
  assert.ok(dNonGcb.funnelSteps.every((s) => s.state === 'settled'));

  // Manual COO conflict sets hasOverride
  const dConflictCoo = deriveLymphoma({ ...v, coo: 'GCB type' });
  assert.equal(dConflictCoo.manualCooConflict, true);
  assert.equal(dConflictCoo.hasOverride, true);

  // 2. EBER+ in tumour cells on DLBCL triggers 1-click WHO-HAEM5 reclassification to EBV-positive DLBCL
  const dEbv = deriveLymphoma({ ...v, eber: 'Positive in the atypical cells' });
  assert.equal(dEbv.derivedEntity, 'EBV-positive diffuse large B-cell lymphoma');
  assert.equal(dEbv.reclassification?.targetDx, 'EBV-positive diffuse large B-cell lymphoma');
  const ebvStep = dEbv.funnelSteps.find((s) => s.id === 'myc_bcl2_ebv');
  assert.equal(ebvStep.state, 'next');
  const ebvSwitchPill = ebvStep.quickPills.find((p) => p.id === 'reclass:ebv_dlbcl');
  assert.deepEqual(ebvSwitchPill?.patch, { dx: 'EBV-positive diffuse large B-cell lymphoma' });

  // 3. MYC + BCL2 FISH rearrangements trigger WHO-HAEM5 reclassification to DLBCL/HGBL-MYC/BCL2
  const dDoubleHit = deriveLymphoma({ ...v, fishMYC: 'Rearranged', fishBCL2: 'Rearranged' });
  assert.equal(dDoubleHit.derivedEntity, DOUBLE_HIT);
  assert.equal(dDoubleHit.reclassification?.targetDx, DOUBLE_HIT);
  const fishStep = dDoubleHit.funnelSteps.find((s) => s.id === 'double_hit_fish');
  assert.equal(fishStep.state, 'next');
  const dhSwitchPill = fishStep.quickPills.find((p) => p.id === 'reclass:double_hit');
  assert.deepEqual(dhSwitchPill?.patch, { dx: DOUBLE_HIT });

  // Once reclassified to DOUBLE_HIT, the FISH gate settles
  const dDoubleHitSettled = deriveLymphoma({ ...v, dx: DOUBLE_HIT, fishMYC: 'Rearranged', fishBCL2: 'Rearranged' });
  assert.equal(dDoubleHitSettled.reclassification, null);
  assert.equal(dDoubleHitSettled.funnelSteps.find((s) => s.id === 'double_hit_fish').state, 'settled');

  // 4. WHO-HAEM5 exclusion of MYC + BCL6 without BCL2 from DLBCL/HGBL-MYC/BCL2
  const dMycBcl6 = deriveLymphoma({
    ...v,
    dx: DOUBLE_HIT,
    fishMYC: 'Rearranged',
    fishBCL2: 'Not rearranged',
    fishBCL6: 'Rearranged',
  });
  assert.equal(dMycBcl6.reclassification?.targetDx, DLBCL);
  assert.match(dMycBcl6.funnelSteps.find((s) => s.id === 'double_hit_fish').summary, /excludes MYC\/BCL6/i);

  // 5. Burkitt lymphoma screen (CD10+/BCL6+/BCL2-/Ki-67 >=95%)
  const dBurkitt = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Diffuse',
    cellSize: 'Medium',
    features: ['Starry-sky pattern'],
    ...setMarkersPatch({}, {
      CD20: 'Positive',
      CD10: 'Positive',
      BCL6: 'Positive',
      BCL2: 'Negative',
    }),
    ki67: '99',
  });
  assert.equal(dBurkitt.derivedEntity, 'Burkitt lymphoma');
  assert.ok(dBurkitt.recommendedMol.some((m) => /MYC/i.test(m)));

  // 6. TdT+ B-lymphoblastic leukaemia/lymphoma
  const dBall = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Diffuse',
    cellSize: 'Medium',
    cytology: ['Blastoid chromatin'],
    ...setMarkersPatch({}, { PAX5: 'Positive', CD79a: 'Positive', TdT: 'Positive', CD3: 'Negative' }),
  });
  assert.equal(dBall.derivedEntity, 'B-lymphoblastic leukaemia/lymphoma');
});

test('Small & Follicular B-cell branch: FL centroblast grading, MCL (Cyclin D1+ & SOX11+), CLL/SLL, MZL & LPL', () => {
  // 1. Classic Follicular lymphoma with cbCount = 18 -> Grade 3A sync pill
  const vFl = {
    dx: FL,
    architecture: 'Effaced',
    pattern: 'Follicular / nodular',
    cellSize: 'Small to medium',
    cytology: ['Centrocytes and centroblasts'],
    flGrade: 'Grade 1-2',
    cbCount: '18',
    ...setMarkersPatch({}, {
      CD20: 'Positive',
      CD3: 'Negative',
      CD10: 'Positive',
      BCL6: 'Positive',
      BCL2: 'Positive',
      CD21: 'Positive',
    }),
    ki67: '35',
  };
  const dFl = deriveLymphoma(vFl);
  assert.equal(dFl.branch, 'small_b');
  assert.equal(dFl.derivedEntity, FL);
  assert.equal(dFl.derivedFlGrade, 'Grade 3A');
  const flGate = dFl.funnelSteps.find((s) => s.id === 'fl_grading');
  assert.equal(flGate.state, 'next', 'conflict between cbCount=18 (Grade 3A) and flGrade=Grade 1-2 keeps gate open');
  const syncPill = flGate.quickPills.find((p) => p.id === 'sync-fl:Grade 3A');
  assert.deepEqual(syncPill?.patch, { dx: FL, flGrade: 'Grade 3A' });

  // Centrocyte-absent follicular large-cell -> Follicular large B-cell lymphoma
  const dFlbl = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Follicular / nodular',
    cellSize: 'Large',
    cbCount: '24',
    ...setMarkersPatch({}, { CD20: 'Positive', BCL6: 'Positive', BCL2: 'Positive' }),
  });
  assert.equal(dFlbl.derivedEntity, 'Follicular large B-cell lymphoma');

  // 2. Mantle cell lymphoma (Cyclin D1+ AND Cyclin D1-/SOX11+)
  const dMcl = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Diffuse',
    cellSize: 'Small to medium',
    ...setMarkersPatch({}, { CD20: 'Positive', CD5: 'Positive', 'Cyclin D1': 'Positive', CD23: 'Negative' }),
  });
  assert.equal(dMcl.branch, 'small_b');
  assert.equal(dMcl.derivedEntity, 'Mantle cell lymphoma');

  const dMclSox11 = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Diffuse',
    cellSize: 'Small to medium',
    ...setMarkersPatch({}, { CD20: 'Positive', CD5: 'Positive', 'Cyclin D1': 'Negative', SOX11: 'Positive' }),
  });
  assert.equal(dMclSox11.derivedEntity, 'Mantle cell lymphoma');

  // 3. CLL/SLL (CD5+ CD23+ LEF1+ Cyclin D1-)
  const dCll = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Diffuse',
    cellSize: 'Small',
    ...setMarkersPatch({}, { CD20: 'Weak', CD5: 'Positive', CD23: 'Positive', LEF1: 'Positive', 'Cyclin D1': 'Negative' }),
  });
  assert.equal(dCll.branch, 'small_b');
  assert.equal(dCll.derivedEntity, 'Chronic lymphocytic leukaemia/small lymphocytic lymphoma');

  // 4. Nodal marginal zone vs Lymphoplasmacytic lymphoma (CD5- CD10- Cyclin D1-)
  const dMzl = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Interfollicular',
    cellSize: 'Small',
    ...setMarkersPatch({}, { CD20: 'Positive', CD5: 'Negative', CD10: 'Negative', 'Cyclin D1': 'Negative' }),
  });
  assert.equal(dMzl.derivedEntity, 'Nodal marginal zone lymphoma');

  const dLpl = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Diffuse',
    cellSize: 'Small',
    cytology: ['Plasmacytoid differentiation'],
    ...setMarkersPatch({}, { CD20: 'Positive', CD138: 'Positive', CD5: 'Negative', CD10: 'Negative', 'Cyclin D1': 'Negative' }),
  });
  assert.equal(dLpl.derivedEntity, 'Lymphoplasmacytic lymphoma');
});

test('Hodgkin, T/NK-cell, and Reactive branches derive cHL, NLPHL, THRLBCL, nTFHL (>=2 TFH), ALCL, EBV+ T/NK, PTCL-NOS & Kikuchi', () => {
  // 1. Classic Hodgkin lymphoma (CD30+ CD15+ PAX5 weak CD20- CD45-)
  const dChl = deriveLymphoma({
    dx: CHL,
    architecture: 'Effaced',
    pattern: 'Nodular with fibrous bands',
    cellSize: MIXED,
    chlSubtype: 'Nodular sclerosis',
    bnli: 'Grade 2',
    ...setMarkersPatch({}, {
      CD30: 'Positive',
      CD15: 'Positive',
      PAX5: 'Weak',
      CD20: 'Negative',
      CD3: 'Negative',
      CD45: 'Negative',
    }),
  });
  assert.equal(dChl.branch, 'hodgkin');
  assert.equal(dChl.derivedEntity, CHL);
  assert.match(dChl.qualifierBadge, /Nodular sclerosis · Grade 2 \(BNLI\)/);

  // 2. NLPHL (CD20+ OCT2+ BOB1+ CD21+ CD30- CD15-)
  const dNlphl = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Follicular / nodular',
    cellSize: MIXED,
    cytology: ['LP (popcorn) cells'],
    ...setMarkersPatch({}, {
      CD20: 'Positive',
      PAX5: 'Positive',
      OCT2: 'Positive',
      BOB1: 'Positive',
      CD21: 'Positive',
      CD30: 'Negative',
      CD15: 'Negative',
    }),
  });
  assert.equal(dNlphl.branch, 'hodgkin');
  assert.equal(dNlphl.derivedEntity, NLPHL);

  // 3. THRLBCL (Diffuse, Scattered large cells, CD20+, CD30-, CD21-)
  const dThrlbcl = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Diffuse',
    cellSize: MIXED,
    ...setMarkersPatch({}, {
      CD20: 'Positive',
      OCT2: 'Positive',
      CD30: 'Negative',
      CD15: 'Negative',
      CD21: 'Negative',
    }),
  });
  assert.equal(dThrlbcl.branch, 'hodgkin');
  assert.equal(dThrlbcl.derivedEntity, 'T-cell/histiocyte-rich large B-cell lymphoma');

  // 4. WHO-HAEM5 Nodal TFH-cell lymphoma (>=2 TFH markers among PD1, ICOS, CXCL13, CD10, BCL6)
  const dAitl = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Diffuse',
    cellSize: 'Medium',
    features: ['Proliferated high endothelial venules'],
    ...setMarkersPatch({}, {
      CD3: 'Positive',
      CD4: 'Positive',
      CD20: 'Negative',
      PD1: 'Positive',
      ICOS: 'Positive',
      CXCL13: 'Positive',
      CD21: 'Positive',
    }),
  });
  assert.equal(dAitl.branch, 'tnk');
  assert.equal(dAitl.tfhCount, 3);
  assert.equal(dAitl.derivedEntity, 'Nodal TFH-cell lymphoma, angioimmunoblastic-type');

  // 5. ALK-positive vs ALK-negative ALCL
  const dAlkPos = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Sinusoidal',
    cellSize: 'Large',
    cytology: ['Hallmark cells'],
    ...setMarkersPatch({}, { CD30: 'Positive', ALK: 'Positive', CD2: 'Positive', PAX5: 'Negative' }),
  });
  assert.equal(dAlkPos.branch, 'tnk');
  assert.equal(dAlkPos.derivedEntity, 'ALK-positive anaplastic large cell lymphoma');

  const dAlkNeg = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Sinusoidal',
    cellSize: 'Large',
    cytology: ['Hallmark cells'],
    ...setMarkersPatch({}, { CD30: 'Positive', ALK: 'Negative', CD3: 'Positive', PAX5: 'Negative' }),
  });
  assert.equal(dAlkNeg.derivedEntity, 'ALK-negative anaplastic large cell lymphoma');

  // 6. EBV-positive nodal T- and NK-cell lymphoma & PTCL, NOS
  const dEbvTnk = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Diffuse',
    cellSize: 'Medium to large',
    eber: 'Positive in the atypical cells',
    ...setMarkersPatch({}, { CD3: 'Positive', TIA1: 'Positive', 'Granzyme B': 'Positive', CD20: 'Negative' }),
  });
  assert.equal(dEbvTnk.derivedEntity, 'EBV-positive nodal T- and NK-cell lymphoma');

  const dPtcl = deriveLymphoma({
    architecture: 'Effaced',
    pattern: 'Diffuse',
    cellSize: 'Medium to large',
    eber: 'Negative',
    ...setMarkersPatch({}, {
      CD3: 'Positive',
      CD20: 'Negative',
      PD1: 'Negative',
      ICOS: 'Negative',
      CD10: 'Negative',
      CD30: 'Negative',
      TdT: 'Negative',
    }),
  });
  assert.equal(dPtcl.derivedEntity, 'Peripheral T-cell lymphoma, NOS');

  // 7. Kikuchi-Fujimoto disease & Reactive follicular hyperplasia
  const dKikuchi = deriveLymphoma({
    architecture: 'Partially effaced',
    pattern: 'Paracortical',
    features: ['Karyorrhectic debris', 'Necrosis'],
    ...setMarkersPatch({}, { CD68: 'Positive', MPO: 'Positive', CD123: 'Positive' }),
  });
  assert.equal(dKikuchi.branch, 'reactive');
  assert.equal(dKikuchi.derivedEntity, 'Kikuchi-Fujimoto disease');

  const dReactive = deriveLymphoma({
    architecture: 'Preserved',
    background: ['Tingible body macrophages'],
    ...setMarkersPatch({}, { BCL2: 'Negative' }),
  });
  assert.equal(dReactive.branch, 'reactive');
  assert.equal(dReactive.derivedEntity, 'Reactive lymphoid hyperplasia');
});

test('every stain emitted in recommendedIhc across all 5 branches is grounded in the QMH 190-stain inventory', () => {
  const sampleBranchInputs = [
    {}, // default large_b
    { dx: 'Burkitt lymphoma' },
    { dx: 'Plasmablastic lymphoma' },
    { dx: 'B-lymphoblastic leukaemia/lymphoma' },
    { pattern: 'Follicular / nodular', cellSize: 'Small to medium' },
    { dx: 'Mantle cell lymphoma', ...setMarkersPatch({}, { 'Cyclin D1': 'Negative' }) },
    { dx: 'Chronic lymphocytic leukaemia/small lymphocytic lymphoma' },
    { dx: 'Lymphoplasmacytic lymphoma', cytology: ['Plasmacytoid differentiation'] },
    { dx: CHL },
    { dx: NLPHL },
    { dx: 'Peripheral T-cell lymphoma, NOS' },
    { dx: 'ALK-positive anaplastic large cell lymphoma' },
    { dx: 'T-lymphoblastic leukaemia/lymphoma' },
    { dx: 'Extranodal NK/T-cell lymphoma' },
    { dx: 'Kikuchi-Fujimoto disease' },
    { dx: 'Castleman disease' },
    { dx: 'Atypical lymphoid proliferation', architecture: 'Partially effaced' },
  ];

  for (const input of sampleBranchInputs) {
    const d = deriveLymphoma(input);
    for (const stain of d.recommendedIhc) {
      const hit = findHospitalStain(stain);
      assert.ok(hit, `Recommended stain "${stain}" (branch ${d.branch}) must resolve in QMH ihcinventory.js`);
    }
  }
});

test('Layout-B renderLymphomaAlgoDrawer renders Funnel quickPills, View plates (N) ->, Queue Hold, and 5-group Matrix cleanly', () => {
  const { el, container } = makeDomHelper();
  const cs = createCase(schema, 1);
  const part = cs.parts[0];
  const drawerState = { tab: 'funnel', fromTab: 'funnel', matrixGroup: '' };

  let openedAtlas = null;
  let queuedHold = null;

  const rerender = () => renderLymphomaAlgoDrawer(container, {
    el,
    part,
    schema,
    allRefs,
    drawerState,
    onSelectTab: (nextTab) => { drawerState.tab = nextTab; rerender(); },
    onSelectMatrixGroup: (grpId) => { drawerState.matrixGroup = grpId; rerender(); },
    onSetField: (fid, val) => { part.values[fid] = val; rerender(); },
    onApplyPatch: (patch) => { Object.assign(part.values, patch); rerender(); },
    onChooseMatrixCard: (card) => { Object.assign(part.values, card.choosePatch); rerender(); },
    onOpenAtlasTarget: (hit, fromTab) => { openedAtlas = { hit, fromTab }; },
    onQueueHold: (hold, rawD) => { queuedHold = { hold, rawD }; },
  });

  rerender();

  // 1. Funnel renders 5 steps for the default Large B-cell branch + View plates (N) -> + Queue Hold button
  assert.equal(container.querySelectorAll('.cns-step-card').length, 5);
  const plateBtn = container.querySelector('.cns-plate-pill');
  assert.ok(plateBtn, 'Funnel step renders View plates (N) -> button');
  plateBtn.click();
  assert.equal(openedAtlas.fromTab, 'funnel');
  assert.ok(openedAtlas.hit.count > 0);

  const holdBtn = container.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn, 'Queue Hold & Stains button renders when IHC/FISH are pending');
  holdBtn.click();
  assert.ok(queuedHold.hold.recommendedIhc.includes('CD20'));
  assert.ok(queuedHold.hold.recommendedIhc.includes('c-MYC'));

  // 2. Click atomic IHC quickPill "CD20 +" in Gate 2 -> adds CD20 to panel, then click again to toggle off
  const cd20Btn = container.querySelector('[data-quick-pill="CD20:Positive"]');
  assert.ok(cd20Btn);
  cd20Btn.click();
  assert.deepEqual(part.values.panel, ['CD20']);
  assert.equal(part.values.r_CD20, 'Positive');
  assert.equal(container.querySelector('[data-quick-pill="CD20:Positive"]').getAttribute('aria-pressed'), 'true');

  // Toggle off
  container.querySelector('[data-quick-pill="CD20:Positive"]').click();
  assert.deepEqual(part.values.panel, []);

  // 3. Switch morphology via Gate 1 quickPill to Follicular / nodular + Small-medium -> adapts dynamically to small_b
  const folPill = container.querySelector('[data-quick-pill="pat:follicular_small"]');
  assert.ok(folPill);
  folPill.click();
  assert.equal(detectLymphomaBranch(part.values), 'small_b');
  assert.ok(container.querySelector('[data-step-id="small_b_subtyping"]'));
  assert.ok(container.querySelector('[data-step-id="fl_grading"]'));

  // 4. Switch to Matrix tab, inspect all 5 group pills, and Choose entity
  drawerState.tab = 'matrix';
  rerender();
  const groupBtns = container.querySelectorAll('[data-matrix-family]');
  assert.equal(groupBtns.length, 5);

  // Switch to Mantle cell lymphoma via small_b matrix card
  const mclCard = container.querySelector('[data-entity="Mantle cell lymphoma"]');
  assert.ok(mclCard);
  mclCard.querySelector('.cns-choose-entity').click();
  assert.equal(part.values.dx, 'Mantle cell lymphoma');

  // 5. Verify generated report remains pure released-report register without leaked thresholds/citations
  Object.assign(part.values, setMarkersPatch(part.values, {
    CD20: 'Positive',
    CD5: 'Positive',
    'Cyclin D1': 'Positive',
  }));
  const rep = generate(schema, lymphomaTpl.generator, cs);
  assert.match(rep.diagnosis, /MANTLE CELL LYMPHOMA/);
  assert.doesNotMatch(rep.report, /WHO|HAEM5|ICC|threshold|cut-?off|>=|≥/);

  // Also check buildLymphomaAlgoView contract fields directly
  const view = buildLymphomaAlgoView(part.values, drawerState);
  assert.equal(view.badge, 'WHO-HAEM5 / ICC Algorithm');
  assert.equal(view.activeMatrixGroup, 'small_b');
  assert.ok(Array.isArray(view.stripPills));
  assert.ok(view.stripTitle.includes('Mantle cell lymphoma'));
});
