import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { loadAll } from '../src/registry.js';
import { createCase, generate, isVisible } from '../src/engine.js';
import { computeReadiness } from '../src/readiness.js';
import { findHospitalStain } from '../src/ihcinventory.js';
import {
  BONE_MARKERS,
  BONE_LOSS_MARKERS,
  TYPE_MORPH,
  boneResultField,
  boneIhcSentence,
} from '../generators/bone_tumour.js';
import {
  MATRIX_PATTERNS,
  BONE_MATRIX_GROUPS,
  boneAlgoSupported,
  setBoneMarkersPatch,
  inferMatrixPattern,
  deriveBoneTumour,
  buildBoneMatrixCards,
  buildBoneAlgoView,
  renderBoneAlgoDrawer,
  resolveAtlasTarget,
} from '../src/bonealgo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const registry = await loadAll();
const boneTpl = registry.bone_tumour;
const { schema, generator } = boneTpl;
const EXAMPLE = schema.example.parts[0].values;

function runCase(values = {}, options = {}) {
  const cs = createCase(schema, 1);
  cs.options = { ...cs.options, ...schema.example.options, includeHeader: false, ...options };
  cs.parts[0].values = { ...cs.parts[0].values, ...EXAMPLE, ...values };
  return generate(schema, generator, cs);
}

test('bonealgo: pure zero-DOM module with QMH-grounded 28-stain bonePanel, progressive r_bt_* fields, and preserved 5 galleries', () => {
  const algoSrc = fs.readFileSync(path.join(root, 'src/bonealgo.js'), 'utf8');
  assert.doesNotMatch(algoSrc, /\b(?:document|window)\b/, 'src/bonealgo.js must have zero global document/window references');
  assert.equal(boneAlgoSupported(schema), true);
  assert.equal(boneAlgoSupported('bone_tumour'), true);
  assert.equal(boneAlgoSupported('cns_tumour'), false);

  const byId = new Map(schema.fields.map((f) => [f.id, f]));
  assert.ok(byId.has('patientAge'), 'patientAge exists');
  assert.equal(byId.get('patientAge').default, '');
  assert.ok(byId.has('radiologyPattern'), 'radiologyPattern exists');
  assert.deepEqual(byId.get('radiologyPattern').optionLabels, { '': 'Not stated' });
  assert.ok(byId.has('matrixPattern'), 'matrixPattern exists');
  assert.deepEqual(byId.get('matrixPattern').options, ['', ...MATRIX_PATTERNS]);
  assert.deepEqual(byId.get('matrixPattern').optionLabels, { '': 'Auto / from histologic type' });
  assert.ok(byId.has('bonePanel'), 'bonePanel exists');
  assert.ok(byId.has('fusionBone'), 'fusionBone exists');
  assert.equal(byId.get('fusionBone').default, 'Not performed');

  // Preserve all 5 illustrated reference galleries intact
  for (const refFid of ['histType', 'histGrade', 'treatmentEffect', 'siteGroup', 'cortexStatus']) {
    assert.ok(byId.get(refFid)?.reference?.groups?.length >= 3, `${refFid} reference gallery preserved`);
  }

  // Every marker in BONE_MARKERS is grounded in QMH live 190-stain inventory and has progressive r_bt_<Key> visibility
  assert.equal(BONE_MARKERS.length, 28);
  assert.deepEqual(byId.get('bonePanel').options, BONE_MARKERS.map(([m]) => m));
  for (const [marker] of BONE_MARKERS) {
    const invHit = findHospitalStain(marker);
    assert.ok(invHit, `${marker} resolves in QMH ihcinventory.js`);
    assert.equal(invHit.displayName, marker, `${marker} uses canonical QMH displayName`);

    const rfId = boneResultField(marker);
    const rf = byId.get(rfId);
    assert.ok(rf, `progressive field ${rfId} exists for ${marker}`);
    assert.deepEqual(rf.showIf, { field: 'bonePanel', is: marker });
    assert.equal(isVisible(rf, { bonePanel: [] }), false, `${rfId} hidden when unticked`);
    assert.equal(isVisible(rf, { bonePanel: [marker] }), true, `${rfId} visible when ${marker} ticked`);

    if (BONE_LOSS_MARKERS.includes(marker)) {
      assert.equal(rf.default, 'Loss of nuclear expression');
      assert.deepEqual(rf.options, ['Loss of nuclear expression', 'Retained (intact nuclear)', 'Mosaic / reduced']);
    } else {
      assert.equal(rf.default, 'Positive');
      assert.deepEqual(rf.options, ['Positive', 'Focal / patchy positive', 'Weak positive', 'Negative']);
    }
  }

  // Fresh draft starts clean with neutral defaults and Drafting readiness band
  const fresh = createCase(schema, 1);
  assert.equal(fresh.parts[0].values.patientAge, '');
  assert.equal(fresh.parts[0].values.radiologyPattern, '');
  assert.equal(fresh.parts[0].values.matrixPattern, '');
  assert.deepEqual(fresh.parts[0].values.bonePanel, []);
  assert.equal(fresh.parts[0].values.fusionBone, 'Not performed');
  const r = computeReadiness({ caseState: fresh, schemas: [schema], userEdited: false });
  assert.equal(r.band, 'pending');
  assert.equal(r.label, 'Drafting');
});

test('boneIhcSentence, expanded WHO 5e TYPE_MORPH prose, and fusionBone molecular synoptic row', () => {
  const s = boneIhcSentence({
    bonePanel: ['Brachyury', 'AE1/AE3', 'S100', 'CD99', 'Desmin', 'INI1'],
    r_bt_Brachyury: 'Positive',
    r_bt_AE1AE3: 'Positive',
    r_bt_S100: 'Focal / patchy positive',
    r_bt_CD99: 'Weak positive',
    r_bt_Desmin: 'Negative',
    r_bt_INI1: 'Loss of nuclear expression',
  });
  assert.equal(
    s,
    'On immunohistochemistry, the tumour cells are positive for brachyury and AE1/AE3, focally positive for S100, weakly positive for CD99, and negative for desmin, with loss of nuclear INI1 expression.'
  );

  assert.equal(
    boneIhcSentence({ bonePanel: ['INI1', 'SMARCA4'], r_bt_INI1: 'Retained (intact nuclear)', r_bt_SMARCA4: 'Mosaic / reduced' }),
    'On immunohistochemistry, the tumour cells show mosaic or reduced nuclear SMARCA4 expression and retained nuclear INI1 expression.'
  );

  // bonePanel sentence precedes free-text ihcText in Tumour histology, and fusionBone prints under Molecular studies
  const gctReport = runCase({
    histType: 'Giant cell tumour of bone',
    osteosarcomaSubtype: '',
    histGrade: 'Not applicable',
    preresection: ['No known preresection therapy'],
    treatmentEffect: 'No known presurgical therapy',
    viablePct: '',
    treatmentFeatures: [],
    bonePanel: ['H3.3 G34W', 'SATB2', 'CD1a'],
    r_bt_H33G34W: 'Positive',
    r_bt_SATB2: 'Focal / patchy positive',
    r_bt_CD1a: 'Negative',
    ihcText: 'Mononuclear stromal cells show strong nuclear staining while multinucleated giant cells are negative',
    fusionBone: 'H3-3A (H3F3A) p.G34W / G34 mutation detected',
  }, { includeHeader: true });

  const flatReport = gctReport.report.replace(/\n {2,}(?!- )/g, ' ');
  assert.match(
    flatReport,
    /On immunohistochemistry, the tumour cells are positive for H3\.3 G34W, focally positive for SATB2, and negative for CD1a\. Mononuclear stromal cells show strong nuclear staining while multinucleated giant cells are negative\./
  );
  assert.match(gctReport.report, /- Gene fusion \/ mutation study: H3-3A \(H3F3A\) p\.G34W \/ G34 mutation detected\n/);

  // All 23 newly added WHO 5e bone entities have crisp British-English released-report prose without textbook citations/cut-offs
  const requiredMorphEntities = [
    'Synovial chondromatosis',
    'Periosteal chondrosarcoma',
    'Osteoblastoma',
    'Periosteal osteosarcoma',
    'High-grade surface osteosarcoma',
    'Low-grade central osteosarcoma with high-grade transformation',
    'Parosteal osteosarcoma with high-grade transformation',
    'Round cell sarcoma with EWSR1::non-ETS fusions (specify)',
    'CIC-rearranged sarcoma',
    'Sarcoma with BCOR genetic alterations',
    'Sclerosing epithelioid fibrosarcoma',
    'Primary malignant giant cell tumour of bone',
    'Secondary malignant giant cell tumour of bone',
    'Langerhans cell histiocytosis',
    'Desmoplastic fibroma',
    'Dedifferentiated chordoma',
    'Epithelioid haemangioma',
    'Pseudomyogenic haemangioendothelioma',
    'Epithelioid haemangioendothelioma',
    'Angiosarcoma',
    'Osteofibrous dysplasia-like adamantinoma',
    'Dedifferentiated adamantinoma',
    'Leiomyosarcoma of bone',
  ];
  const americanRe = /\b(tumors?|hemorrhag\w*|hemosiderin|edema\w*|hyalinized|vascularized|characterize[sd]?|fibers?)\b/i;
  for (const entity of requiredMorphEntities) {
    assert.ok(TYPE_MORPH[entity] && TYPE_MORPH[entity].length > 40, `TYPE_MORPH covers ${entity}`);
    assert.doesNotMatch(TYPE_MORPH[entity], americanRe, `British English in TYPE_MORPH[${entity}]`);
    assert.doesNotMatch(TYPE_MORPH[entity], /\b(?:WHO|CAP|AJCC|PubMed|et al|score \d|>\d+%)\b/i, `no textbook citations/cut-offs in TYPE_MORPH[${entity}]`);
  }
});

test('validate flags surrogate IHC and molecular contradictions only when bonePanel / FISH / fusionBone are recorded', () => {
  const warnMsgs = (vals) => runCase({
    osteosarcomaSubtype: '',
    preresection: ['No known preresection therapy'],
    treatmentEffect: 'No known presurgical therapy',
    viablePct: '',
    treatmentFeatures: [],
    ...vals,
  }).issues.filter((i) => i.level === 'warn').map((i) => i.message).join(' | ');

  // 1. GCTB with H3.3 G34W negative (and USP6 rearrangement)
  assert.match(
    warnMsgs({ histType: 'Giant cell tumour of bone', histGrade: 'Not applicable', bonePanel: ['H3.3 G34W'], r_bt_H33G34W: 'Negative' }),
    /negative H3\.3 G34W.*USP6/
  );
  assert.match(
    warnMsgs({ histType: 'Giant cell tumour of bone', histGrade: 'Not applicable', fusionBone: 'USP6 rearrangement detected' }),
    /USP6 rearrangement.*aneurysmal bone cyst/
  );

  // 2. Chordoma with Brachyury negative & Poorly differentiated chordoma with INI1 retained
  assert.match(
    warnMsgs({ histType: 'Conventional chordoma', histGrade: 'Not applicable', bonePanel: ['Brachyury'], r_bt_Brachyury: 'Negative' }),
    /Conventional chordoma with negative brachyury/
  );
  assert.match(
    warnMsgs({ histType: 'Poorly differentiated chordoma', histGrade: 'G3: Poorly differentiated, high grade', bonePanel: ['INI1'], r_bt_INI1: 'Retained (intact nuclear)' }),
    /Poorly differentiated chordoma with retained nuclear INI1/
  );

  // 3. Parosteal / Low-grade central OS with MDM2 non-amplified
  assert.match(
    warnMsgs({ histType: 'Parosteal osteosarcoma', histGrade: 'G1: Well differentiated, low grade', mdm2: 'No amplification detected' }),
    /Parosteal osteosarcoma with no MDM2 amplification.*GNAS.*osteoblastoma/
  );
  assert.match(
    warnMsgs({ histType: 'Low-grade central osteosarcoma', histGrade: 'G1: Well differentiated, low grade', mdm2: 'No amplification detected' }),
    /Low-grade central osteosarcoma with no MDM2 amplification/
  );

  // 4. Ewing sarcoma with CD99 negative or No EWSR1 rearrangement
  assert.match(
    warnMsgs({ histType: 'Ewing sarcoma', bonePanel: ['CD99'], r_bt_CD99: 'Negative' }),
    /Ewing sarcoma with negative CD99.*CIC.*BCOR/
  );
  assert.match(
    warnMsgs({ histType: 'Ewing sarcoma', ewsr1: 'No EWSR1 rearrangement detected' }),
    /Ewing sarcoma with no EWSR1 rearrangement.*CIC.*BCOR/
  );

  // 5. SEF with MUC4 negative
  assert.match(
    warnMsgs({ histType: 'Sclerosing epithelioid fibrosarcoma', bonePanel: ['MUC4'], r_bt_MUC4: 'Negative' }),
    /Sclerosing epithelioid fibrosarcoma with negative MUC4/
  );

  // 6. Adamantinoma with AE1/AE3 & MNF116 negative (and silent when MNF116 is positive)
  assert.match(
    warnMsgs({
      histType: 'Adamantinoma of long bones',
      histGrade: 'G1: Well differentiated, low grade',
      bonePanel: ['AE1/AE3', 'MNF116'],
      r_bt_AE1AE3: 'Negative',
      r_bt_MNF116: 'Negative',
    }),
    /Adamantinoma of long bones with negative pan-cytokeratin/
  );
  assert.equal(
    warnMsgs({
      histType: 'Adamantinoma of long bones',
      histGrade: 'G1: Well differentiated, low grade',
      bonePanel: ['AE1/AE3', 'MNF116'],
      r_bt_AE1AE3: 'Negative',
      r_bt_MNF116: 'Positive',
    }),
    ''
  );
});

test('deriveBoneTumour & setBoneMarkersPatch drive all 4 Funnel gates, WHO 5e ACT vs Axial G1 CS check, Huvos response, and 38 Matrix entities', () => {
  // setBoneMarkersPatch preserves canonical BONE_MARKERS order and supports loss markers + untick
  const p1 = setBoneMarkersPatch(
    { bonePanel: ['S100'], r_bt_S100: 'Positive' },
    { 'H3.3 G34W': 'Positive', INI1: 'Loss of nuclear expression' }
  );
  assert.deepEqual(p1.bonePanel, ['H3.3 G34W', 'INI1', 'S100']);
  assert.equal(p1.r_bt_H33G34W, 'Positive');
  assert.equal(p1.r_bt_INI1, 'Loss of nuclear expression');
  const p2 = setBoneMarkersPatch(p1, { S100: null });
  assert.deepEqual(p2.bonePanel, ['H3.3 G34W', 'INI1']);

  // 1. Blank case: 4 gates with exact IDs, all 'next', recommends QMH IHC + MDM2 FISH + Decal hold
  const blank = deriveBoneTumour({});
  assert.equal(blank.funnelSteps.length, 4);
  assert.deepEqual(
    blank.funnelSteps.map((s) => s.id),
    ['anatomic_radiologic', 'matrix_pattern', 'ihc_molecular', 'grade_treatment_staging']
  );
  assert.ok(blank.funnelSteps.every((s) => s.state === 'next'));
  assert.ok(blank.recommendedMol.includes('MDM2 FISH'));
  assert.deepEqual(blank.extraReasons, ['Decal']);

  // 2. Surface fibro-osseous MDM2+ -> Parosteal osteosarcoma vs Medullary MDM2+ -> Low-grade central OS
  const parosteal = deriveBoneTumour({
    siteGroup: 'Appendicular skeleton, trunk, skull, and facial bones',
    site: 'posterior distal femur',
    locationExtent: ['Surface'],
    cortexStatus: 'Surface lesion without medullary invasion',
    tumourSizeMm: '62',
    matrixPattern: 'Low-grade fibro-osseous / parallel bone trabeculae',
    mdm2: 'Amplification detected',
    histGrade: 'G1: Well differentiated, low grade',
  });
  assert.equal(parosteal.suggestedEntity, 'Parosteal osteosarcoma');
  assert.equal(parosteal.stageGroup, 'IA');
  assert.ok(parosteal.funnelSteps.every((s) => s.state === 'settled'));

  const lgcos = deriveBoneTumour({
    siteGroup: 'Appendicular skeleton, trunk, skull, and facial bones',
    site: 'proximal tibia',
    locationExtent: ['Medullary cavity'],
    tumourSizeMm: '70',
    matrixPattern: 'Low-grade fibro-osseous / parallel bone trabeculae',
    mdm2: 'Amplification detected',
  });
  assert.equal(lgcos.suggestedEntity, 'Low-grade central osteosarcoma');

  // 3. WHO 5e terminology check: ACT in Pelvis (axial) triggers alert & switch pill; Appendicular G1 Chondrosarcoma suggests ACT
  const axialAct = deriveBoneTumour({
    siteGroup: 'Pelvis',
    site: 'right ilium',
    pelvisExtent: 'Confined to 1 pelvic segment with no extraosseous extension',
    tumourSizeMm: '75',
    histType: 'Atypical cartilaginous tumour',
    histGrade: 'G1: Well differentiated, low grade',
  });
  assert.match(axialAct.actTerminologyAlert, /WHO 5e terminology check.*appendicular tubular bones/);
  assert.ok(axialAct.funnelSteps[3].quickPills.some((qp) => qp.id === 'who5_axial_cs_g1'));

  const appendicularCsG1 = deriveBoneTumour({
    siteGroup: 'Appendicular skeleton, trunk, skull, and facial bones',
    site: 'proximal right humerus',
    tumourSizeMm: '55',
    histType: 'Chondrosarcoma',
    histGrade: 'G1: Well differentiated, low grade',
  });
  assert.match(appendicularCsG1.actTerminologyAlert, /Atypical cartilaginous tumour \(ACT\)/);
  assert.ok(appendicularCsG1.funnelSteps[3].quickPills.some((qp) => qp.id === 'who5_appendicular_act'));

  // 4. Giant-cell-rich H3.3 G34W+ -> GCTB (CAP Not staged) & Small round cell BCOR+ -> BCOR sarcoma
  const gctb = deriveBoneTumour({
    siteGroup: 'Appendicular skeleton, trunk, skull, and facial bones',
    site: 'distal radius',
    locationExtent: ['Epiphysis or apophysis'],
    tumourSizeMm: '42',
    matrixPattern: 'Osteoclast-rich giant cell proliferation',
    bonePanel: ['H3.3 G34W'],
    r_bt_H33G34W: 'Positive',
  });
  assert.equal(gctb.suggestedEntity, 'Giant cell tumour of bone');
  assert.equal(gctb.stagingExempt, true);
  assert.equal(gctb.matchedMatrixGroup, 'giant_cell_fibro_histio');

  const bcor = deriveBoneTumour({
    siteGroup: 'Appendicular skeleton, trunk, skull, and facial bones',
    site: 'femoral diaphysis',
    locationExtent: ['Diaphysis'],
    tumourSizeMm: '85',
    matrixPattern: 'Small round blue cell sheets',
    bonePanel: ['CD99', 'BCOR'],
    r_bt_CD99: 'Focal / patchy positive',
    r_bt_BCOR: 'Positive',
    ewsr1: 'No EWSR1 rearrangement detected',
  });
  assert.equal(bcor.suggestedEntity, 'Sarcoma with BCOR genetic alterations');
  assert.ok(bcor.recommendedMol.includes('Fusion NGS'));

  // 5. Poorly differentiated chordoma (Brachyury+ & INI1 loss) & Huvos post-neoadjuvant osteosarcoma
  const pdChordoma = deriveBoneTumour({
    siteGroup: 'Spine',
    site: 'clivus and C1-C2',
    spineExtent: 'Extension into the spinal canal',
    matrixPattern: 'Physaliphorous / epithelioid cords in myxoid stroma',
    bonePanel: ['Brachyury', 'AE1/AE3', 'INI1'],
    r_bt_Brachyury: 'Positive',
    r_bt_AE1AE3: 'Positive',
    r_bt_INI1: 'Loss of nuclear expression',
  });
  assert.equal(pdChordoma.suggestedEntity, 'Poorly differentiated chordoma');
  assert.equal(pdChordoma.tnm.T, 'T4a');

  const exDeriv = deriveBoneTumour(EXAMPLE);
  assert.equal(exDeriv.necrosisPctTreated, 95);
  assert.equal(exDeriv.stageGroup, 'IIB');
  assert.equal(exDeriv.tnm.tnm, 'ypT2');
  assert.deepEqual(exDeriv.extraReasons, []);

  // 6. All 5 matrix groups cover 38 valid WHO 5e schema entities and link into all 8 histType gallery groups
  assert.deepEqual(
    BONE_MATRIX_GROUPS.map((g) => g.id),
    ['osteogenic', 'chondrogenic', 'giant_cell_fibro_histio', 'round_cell', 'notochordal_epithelial_vascular']
  );
  const validHistTypes = new Set(schema.fields.find((f) => f.id === 'histType').options);
  for (const opt of validHistTypes) {
    if (!['Other histologic type not listed (specify)', 'Cannot be determined'].includes(opt)) {
      assert.ok(inferMatrixPattern({ histType: opt }), `inferMatrixPattern maps ${opt}`);
    }
  }

  const allRefs = schema.fields
    .filter((f) => f.reference)
    .map((f) => ({
      field: f,
      label: f.label || f.id,
      ref: f.reference,
      photoCount: (f.reference.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0),
    }));

  let totalEntities = 0;
  const hitHistGroups = new Set();
  for (const grp of BONE_MATRIX_GROUPS) {
    const cards = buildBoneMatrixCards(grp.id, EXAMPLE);
    assert.ok(cards.length >= 4, `${grp.id} has >= 4 discriminator cards`);
    totalEntities += cards.length;
    for (const card of cards) {
      assert.ok(validHistTypes.has(card.entity), `${card.entity} is a valid histType option`);
      assert.deepEqual(card.choosePatch, { histType: card.entity });
      assert.ok(card.criteria.length >= 3, `${card.entity} has >= 3 criteria`);
      const resolved = resolveAtlasTarget(card.atlasTarget, allRefs);
      assert.ok(resolved && resolved.count > 0, `${card.entity} resolves an embedded Atlas group`);
      hitHistGroups.add(resolved.groupIdx);
    }
  }
  assert.ok(totalEntities >= 28, `expected >= 28 matrix entities, got ${totalEntities}`);
  assert.equal(hitHistGroups.size, 8, 'Matrix cards cover all 8 histType WHO 5e gallery groups');
});

test('Layout-B renderBoneAlgoDrawer renders Funnel, Matrix, View plates (N) ->, quickPills, and Queue Hold', () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="drawer"></div></body></html>');
  const doc = dom.window.document;
  const el = (tag, attrs = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [k, val] of Object.entries(attrs)) {
      if (k === 'class') node.className = val;
      else if (k === 'text') node.textContent = val;
      else if (k.startsWith('on') && typeof val === 'function') node.addEventListener(k.slice(2), val);
      else if (val !== undefined && val !== null && val !== false) node.setAttribute(k, val === true ? '' : val);
    }
    for (const ch of children.flat()) {
      if (ch !== null && ch !== undefined && ch !== false) {
        node.append(typeof ch === 'string' ? doc.createTextNode(ch) : ch);
      }
    }
    return node;
  };

  const allRefs = schema.fields
    .filter((f) => f.reference)
    .map((f) => ({
      field: f,
      label: f.label || f.id,
      ref: f.reference,
      photoCount: (f.reference.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0),
    }));

  const part = {
    label: 'A',
    values: {
      siteGroup: 'Appendicular skeleton, trunk, skull, and facial bones',
      site: 'mid-diaphysis left femur',
      locationExtent: ['Diaphysis'],
      tumourSizeMm: '75',
      decalcification: 'EDTA',
      blocks: '',
      matrixPattern: 'Small round blue cell sheets',
      bonePanel: [],
      ewsr1: 'Not performed',
      mdm2: 'Not performed',
      idh: 'Not performed',
      fusionBone: 'Not performed',
    },
  };
  const drawerState = { tab: 'funnel', fromTab: 'funnel', matrixGroup: '' };
  let openedAtlas = null;
  let appliedPatch = null;
  let queuedHold = null;
  let chosenCard = null;

  const container = doc.getElementById('drawer');
  const view = buildBoneAlgoView(part.values, drawerState);
  assert.equal(view.badge, 'WHO 5e / AJCC 8th Bone');
  assert.equal(view.activeMatrixGroup, 'round_cell');

  renderBoneAlgoDrawer(container, {
    el,
    part,
    schema,
    allRefs,
    drawerState,
    onOpenAtlasTarget: (hit, from) => { openedAtlas = { hit, from }; },
    onApplyPatch: (patch) => { appliedPatch = patch; },
    onQueueHold: (hold, rawD) => { queuedHold = { hold, rawD }; },
    onChooseMatrixCard: (card) => { chosenCard = card; },
  });

  // 4 Funnel step cards + embedded Atlas plate trigger + atomic CD99+ quickPill + Queue Hold with EWSR1 FISH & Decal
  assert.equal(container.querySelectorAll('.cns-step-card').length, 4);
  const plateBtn = container.querySelector('.cns-plate-pill');
  assert.ok(plateBtn, 'View plates (N) -> button rendered');
  plateBtn.click();
  assert.equal(openedAtlas.from, 'funnel');
  assert.ok(openedAtlas.hit.count > 0);

  const cd99Pill = [...container.querySelectorAll('.cns-quick-pill')].find((b) => b.textContent === 'CD99 +');
  assert.ok(cd99Pill, 'Gate 3 renders CD99 + quickPill');
  cd99Pill.click();
  assert.deepEqual(appliedPatch, { bonePanel: ['CD99'], r_bt_CD99: 'Positive' });

  const holdBtn = container.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn, 'Queue Hold button rendered when QMH IHC / EWSR1 FISH / Decal pending');
  holdBtn.click();
  assert.ok(queuedHold.hold.recommendedIhc.includes('CD99'));
  assert.ok(queuedHold.hold.recommendedIhc.includes('BCOR'));
  assert.ok(queuedHold.hold.recommendedIhc.every((m) => Boolean(findHospitalStain(m))), 'every queued stain is in QMH inventory');
  assert.ok(queuedHold.hold.recommendedMol.includes('EWSR1 FISH'));
  assert.deepEqual(queuedHold.hold.extraReasons, ['Decal']);
  assert.equal(queuedHold.hold.patchOnHold.ewsr1, 'Pending');

  // Switch to Matrix tab after CD99+ & EWSR1::FLI1 and choose Ewing sarcoma
  drawerState.tab = 'matrix';
  part.values = { ...part.values, ...appliedPatch, ewsr1: 'EWSR1::FLI1 fusion detected' };
  renderBoneAlgoDrawer(container, {
    el,
    part,
    schema,
    allRefs,
    drawerState,
    onChooseMatrixCard: (card) => { chosenCard = card; },
  });
  const ewingCard = container.querySelector('.cns-matrix-card[data-entity="Ewing sarcoma"]');
  assert.ok(ewingCard, 'Ewing sarcoma matrix card rendered');
  assert.ok(ewingCard.querySelector('.cns-fit-badge.is-fit'), 'shows live positive fit badge');
  ewingCard.querySelector('.cns-choose-entity').click();
  assert.equal(chosenCard.entity, 'Ewing sarcoma');
  assert.deepEqual(chosenCard.choosePatch, { histType: 'Ewing sarcoma' });
});
