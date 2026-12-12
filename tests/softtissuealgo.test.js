import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { loadAll } from '../src/registry.js';
import { createCase, generate } from '../src/engine.js';
import { computeReadiness } from '../src/readiness.js';
import { findHospitalStain } from '../src/ihcinventory.js';
import {
  ST_MARKERS,
  ST_LOSS_MARKERS,
  MORPH,
  stResultField,
  stIhcSentence,
  demiccoRisk,
} from '../generators/soft_tissue_sarcoma.js';
import {
  MORPH_PATTERNS,
  SOFTTISSUE_MATRIX_GROUPS,
  softTissueAlgoSupported,
  setStMarkersPatch,
  deriveSoftTissue,
  buildSoftTissueMatrixCards,
  buildSoftTissueAlgoView,
  renderSoftTissueAlgoDrawer,
  resolveAtlasTarget,
} from '../src/softtissuealgo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const registry = await loadAll();
const stsTpl = registry.soft_tissue_sarcoma;
const { schema, generator } = stsTpl;
const EXAMPLE = schema.example.parts[0].values;

function runCase(values = {}, options = {}) {
  const cs = createCase(schema, 1);
  cs.options = { ...cs.options, ...schema.example.options, includeHeader: false, ...options };
  cs.parts[0].values = { ...cs.parts[0].values, ...EXAMPLE, ...values };
  return generate(schema, generator, cs);
}

test('softtissuealgo: pure zero-DOM module with QMH-grounded 29-stain panel, progressive r_st_* fields, and preserved references', () => {
  const algoSrc = fs.readFileSync(path.join(root, 'src/softtissuealgo.js'), 'utf8');
  assert.doesNotMatch(algoSrc, /\b(?:document|window)\b/, 'src/softtissuealgo.js must have zero global document/window references');
  assert.equal(softTissueAlgoSupported(schema), true);
  assert.equal(softTissueAlgoSupported('cns_tumour'), false);

  const byId = new Map(schema.fields.map((f) => [f.id, f]));
  assert.ok(byId.has('patientAge'), 'patientAge exists');
  assert.deepEqual(byId.get('patientAge').showIf, { field: 'histType', is: 'Solitary fibrous tumour' });
  assert.ok(byId.has('morphPattern'), 'morphPattern exists');
  assert.deepEqual(byId.get('morphPattern').options, ['', ...MORPH_PATTERNS]);
  assert.ok(byId.has('stPanel'), 'stPanel exists');
  assert.ok(byId.has('fusionStudy'), 'fusionStudy exists');
  assert.equal(byId.get('fusionStudy').default, 'Not performed');

  // Preserve all 3 reference galleries intact
  for (const refFid of ['histType', 'gradeMode', 'necrosis']) {
    assert.ok(byId.get(refFid)?.reference?.groups?.length >= 2, `${refFid} reference gallery preserved`);
  }

  // Every marker in ST_MARKERS is grounded in QMH live 190-stain inventory and has its progressive r_st_<Key> field
  assert.equal(ST_MARKERS.length, 29);
  assert.deepEqual(byId.get('stPanel').options, ST_MARKERS.map(([m]) => m));
  for (const [marker] of ST_MARKERS) {
    const invHit = findHospitalStain(marker);
    assert.ok(invHit, `${marker} resolves in QMH ihcinventory.js`);
    assert.equal(invHit.displayName, marker, `${marker} uses canonical QMH displayName`);

    const rfId = stResultField(marker);
    const rf = byId.get(rfId);
    assert.ok(rf, `progressive field ${rfId} exists for ${marker}`);
    assert.deepEqual(rf.showIf, { field: 'stPanel', is: marker });
    if (ST_LOSS_MARKERS.includes(marker)) {
      assert.equal(rf.default, 'Loss of nuclear expression');
      assert.deepEqual(rf.options, ['Loss of nuclear expression', 'Retained nuclear expression', 'Mosaic / partial loss', 'Not assessable']);
    } else {
      assert.equal(rf.default, 'Positive');
      assert.deepEqual(rf.options, ['Positive', 'Focal / patchy positive', 'Negative', 'Not assessable']);
    }
  }

  // Untouched new draft starts clean with Drafting readiness band
  const fresh = createCase(schema, 1);
  assert.equal(fresh.parts[0].values.morphPattern, '');
  assert.deepEqual(fresh.parts[0].values.stPanel, []);
  assert.equal(fresh.parts[0].values.fusionStudy, 'Not performed');
  assert.equal(fresh.parts[0].values.patientAge, '');
  const r = computeReadiness({ caseState: fresh, schemas: [schema], userEdited: false });
  assert.equal(r.band, 'pending');
  assert.equal(r.label, 'Drafting');
});

test('stIhcSentence, expanded WHO 5e MORPH prose, fusionStudy molecular row, and SFT modified Demicco risk model', () => {
  // Exact multi-clause IHC sentence formatting with lowercased non-acronyms and H3K27me3 loss tail
  const s = stIhcSentence({
    stPanel: ['STAT6', 'CD34', 'EMA', 'SMA', 'Desmin', 'S100', 'SOX10', 'H3K27me3'],
    r_st_STAT6: 'Positive',
    r_st_CD34: 'Positive',
    r_st_EMA: 'Focal / patchy positive',
    r_st_SMA: 'Negative',
    r_st_Desmin: 'Negative',
    r_st_S100: 'Negative',
    r_st_SOX10: 'Negative',
    r_st_H3K27me3: 'Loss of nuclear expression',
  });
  assert.equal(
    s,
    'On immunohistochemistry, the tumour cells are positive for STAT6 and CD34, focally positive for EMA, and negative for SMA, desmin, S100 and SOX10, with loss of nuclear H3K27me3 expression.'
  );

  // Loss-only marker sentence & lowercased non-acronyms (caldesmon, myogenin, beta-catenin, cathepsin K, pan-TRK)
  assert.equal(
    stIhcSentence({ stPanel: ['INI1'], r_st_INI1: 'Loss of nuclear expression' }),
    'On immunohistochemistry, the tumour cells show loss of nuclear INI1 expression.'
  );
  assert.equal(
    stIhcSentence({
      stPanel: ['Caldesmon', 'Myogenin', 'Beta-catenin', 'Cathepsin K', 'Pan-TRK'],
      r_st_Caldesmon: 'Positive',
      r_st_Myogenin: 'Negative',
      r_st_BetaCatenin: 'Positive',
      r_st_CathepsinK: 'Positive',
      r_st_PanTRK: 'Negative',
    }),
    'On immunohistochemistry, the tumour cells are positive for caldesmon, beta-catenin and cathepsin K, and negative for myogenin and pan-TRK.'
  );

  // When ihcText is blank, stPanel prints in Tumour histology; when both are present, stPanel precedes ihcText
  const sftReport = runCase({
    histType: 'Solitary fibrous tumour',
    patientAge: '62',
    tumourSizeMm: '120',
    tumourDims: '120 x 80 x 60',
    mitoticCount: '5',
    necrosis: 'Less than 50% tumour necrosis',
    necrosisPct: '15',
    ihcText: '',
    stPanel: ['STAT6', 'CD34', 'S100'],
    r_st_STAT6: 'Positive',
    r_st_CD34: 'Positive',
    r_st_S100: 'Negative',
    mdm2: 'Not performed',
    fusionStudy: 'NAB2::STAT6 fusion detected',
  }, { includeHeader: true });

  const flatSft = sftReport.report.replace(/\n {2,}(?!- )/g, ' ');
  assert.match(flatSft, /staghorn-shaped blood vessels/);
  assert.match(flatSft, /On immunohistochemistry, the tumour cells are positive for STAT6 and CD34, and negative for S100\./);
  assert.match(sftReport.report, /- Gene fusion \/ molecular study: NAB2::STAT6 fusion detected\n/);

  // Demicco High risk: age 62 (>=55 -> 1) + size 120 mm (10-<15 cm -> 2) + mitoses 5 (>=4 -> 2) + necrosis 15% (>=10% -> 1) = 6/7 High
  const drHigh = demiccoRisk({
    patientAge: '62',
    tumourSizeMm: '120',
    mitoticCount: '5',
    necrosisPct: '15',
  });
  assert.equal(drHigh.complete, true);
  assert.equal(drHigh.score, 6);
  assert.equal(drHigh.risk, 'High');
  assert.ok(sftReport.issues.some((i) => i.level === 'info' && /modified Demicco 4-variable metastasis risk score: 6\/7 \(High risk/.test(i.message)));

  // Demicco Low & Intermediate boundaries
  const drLow = demiccoRisk({ patientAge: '45', tumourSizeMm: '40', mitoticCount: '0', necrosis: 'No tumour necrosis' });
  assert.equal(drLow.score, 0);
  assert.equal(drLow.risk, 'Low');
  const drInt = demiccoRisk({ patientAge: '58', tumourSizeMm: '110', mitoticCount: '2', necrosisPct: '5' });
  assert.equal(drInt.score, 4);
  assert.equal(drInt.risk, 'Intermediate');

  // Both stPanel and ihcText populated
  const bothIhc = runCase({
    histType: 'Synovial sarcoma',
    stPanel: ['SS18-SSX', 'EMA'],
    r_st_SS18SSX: 'Positive',
    r_st_EMA: 'Focal / patchy positive',
    ihcText: 'External TLE1 slide is diffusely positive',
  });
  const flatHist = bothIhc.report.replace(/\n {2,}(?!- )/g, ' ');
  assert.match(flatHist, /On immunohistochemistry, the tumour cells are positive for SS18-SSX and focally positive for EMA\. External TLE1 slide is diffusely positive\./);

  // All 28 newly added WHO 5e entities carry clean British-English MORPH prose without textbook cut-offs or citations
  const requiredNewMorph = [
    'Solitary fibrous tumour', 'Malignant peripheral nerve sheath tumour, NOS', 'Malignant Triton tumour',
    'Low-grade fibromyxoid sarcoma', 'Sclerosing epithelioid fibrosarcoma', 'Dermatofibrosarcoma protuberans',
    'Fibrosarcomatous dermatofibrosarcoma protuberans', 'Desmoid-type fibromatosis', 'Inflammatory myofibroblastic tumour',
    'Adult fibrosarcoma', 'Angiosarcoma, NOS', 'Epithelioid angiosarcoma', 'Epithelioid haemangioendothelioma, NOS',
    'Epithelioid haemangioendothelioma with WWTR1::CAMTA1 fusion', 'Epithelioid haemangioendothelioma with YAP1::TFE3 fusion',
    'Kaposi sarcoma', 'Epithelioid sarcoma, distal (classic) type', 'Epithelioid sarcoma, proximal (large cell) type',
    'Alveolar soft part sarcoma', 'Clear cell sarcoma of soft tissue', 'Extraskeletal myxoid chondrosarcoma',
    'Embryonal rhabdomyosarcoma', 'Alveolar rhabdomyosarcoma', 'Pleomorphic rhabdomyosarcoma',
    'Spindle cell / sclerosing rhabdomyosarcoma, NOS', 'Extraskeletal Ewing sarcoma',
    'Desmoplastic small round cell tumour', 'Extrarenal rhabdoid tumour',
  ];
  const americanRe = /\b(tumors?|hemorrhag\w*|hemosiderin|edema\w*|hyalinized|characterize[sd]?|fibers?)\b/i;
  for (const entity of requiredNewMorph) {
    assert.ok(MORPH[entity] && MORPH[entity].length > 40, `MORPH covers ${entity}`);
    assert.doesNotMatch(MORPH[entity], americanRe, `British English in MORPH[${entity}]`);
    assert.doesNotMatch(MORPH[entity], /\b(?:WHO|CAP|AJCC|PubMed|et al|score \d|>\d+%)\b/i, `no textbook citations/cut-offs in MORPH[${entity}]`);
  }
});

test('validate flags surrogate IHC and gene-fusion contradictions only when stPanel / fusionStudy are populated', () => {
  const warnMsgs = (vals) => runCase(vals).issues.filter((i) => i.level === 'warn').map((i) => i.message).join(' | ');

  assert.match(
    warnMsgs({ histType: 'Solitary fibrous tumour', stPanel: ['STAT6'], r_st_STAT6: 'Negative', mdm2: 'Not performed' }),
    /Solitary fibrous tumour with negative STAT6/
  );
  assert.match(
    warnMsgs({ histType: 'Low-grade fibromyxoid sarcoma', stPanel: ['MUC4'], r_st_MUC4: 'Negative', mdm2: 'Not performed' }),
    /Low-grade fibromyxoid sarcoma with negative MUC4/
  );
  assert.match(
    warnMsgs({ histType: 'Synovial sarcoma', stPanel: ['SS18-SSX'], r_st_SS18SSX: 'Negative', mdm2: 'Not performed' }),
    /Synovial sarcoma with negative SS18-SSX/
  );
  assert.match(
    warnMsgs({ histType: 'Epithelioid sarcoma, distal (classic) type', stPanel: ['INI1'], r_st_INI1: 'Retained nuclear expression', mdm2: 'Not performed' }),
    /Epithelioid sarcoma with retained nuclear INI1/
  );
  assert.match(
    warnMsgs({ histType: 'Leiomyosarcoma', stPanel: ['CD117', 'DOG1'], r_st_CD117: 'Positive', r_st_DOG1: 'Positive', mdm2: 'Not performed' }),
    /Both CD117 and DOG1 are positive: exclude gastrointestinal stromal tumour \(GIST\)/
  );
  assert.match(
    warnMsgs({ histType: 'Synovial sarcoma', fusionStudy: 'NAB2::STAT6 fusion detected', mdm2: 'Not performed' }),
    /NAB2::STAT6 fusion detected does not match synovial sarcoma/
  );
  assert.match(
    warnMsgs({ histType: 'Epithelioid haemangioendothelioma with WWTR1::CAMTA1 fusion', gradeMode: 'Not graded', fusionStudy: 'YAP1::TFE3 fusion detected', mdm2: 'Not performed' }),
    /YAP1::TFE3 fusion detected does not match/
  );
});

test('deriveSoftTissue & setStMarkersPatch drive all 4 Funnel gates, all 8 patterns, and all 5 Discriminator Matrix groups', () => {
  // setStMarkersPatch adds, updates, unticks, and sorts in canonical ST_MARKERS order
  const p1 = setStMarkersPatch({ stPanel: ['EMA'], r_st_EMA: 'Positive' }, { STAT6: 'Positive', H3K27me3: 'Loss of nuclear expression' });
  assert.deepEqual(p1.stPanel, ['STAT6', 'H3K27me3', 'EMA']);
  assert.equal(p1.r_st_STAT6, 'Positive');
  assert.equal(p1.r_st_H3K27me3, 'Loss of nuclear expression');
  const p2 = setStMarkersPatch({ ...p1 }, { EMA: null });
  assert.deepEqual(p2.stPanel, ['STAT6', 'H3K27me3']);

  // 1. Blank case: 4 gates, all 'next', recommends MDM2 FISH & lineage IHC
  const blank = deriveSoftTissue({});
  assert.equal(blank.funnelSteps.length, 4);
  assert.deepEqual(blank.funnelSteps.map((s) => s.id), ['context', 'pattern', 'lineage', 'grading_staging']);
  assert.ok(blank.funnelSteps.every((s) => s.state === 'next'));
  assert.ok(blank.recommendedMol.includes('MDM2 FISH'));

  // 2. Gate 1 CAP Note D ALT vs WDLPS site/depth guidance + MDM2 amplified suggestion
  const supLimb = deriveSoftTissue({
    siteGroup: 'Trunk and extremities',
    site: 'right thigh',
    depth: ['Subcutis'],
    tumourSizeMm: '85',
    morphPattern: 'Adipocytic / lipomatous',
    mdm2: 'Amplification detected',
  });
  assert.equal(supLimb.suggestedEntity, 'Atypical lipomatous tumour');
  assert.match(supLimb.funnelSteps[0].summary, /Atypical lipomatous tumour \(ALT/);
  assert.match(supLimb.funnelSteps[2].rule, /WHO 6e \(2026\): >=5 mitoses\/10 HPF/);

  const rpLipo = deriveSoftTissue({
    siteGroup: 'Retroperitoneum',
    site: 'left retroperitoneum',
    tumourSizeMm: '160',
    morphPattern: 'Adipocytic / lipomatous',
    mdm2: 'Amplification detected',
  });
  assert.equal(rpLipo.suggestedEntity, 'Well-differentiated liposarcoma');
  assert.match(rpLipo.funnelSteps[0].summary, /Well-differentiated liposarcoma \(WDLPS\)/);
  assert.equal(rpLipo.tnm.T, 'T4');

  // 3. Spindle / SFT / MPNST / GIST mimic alert
  const mpnst = deriveSoftTissue({
    siteGroup: 'Trunk and extremities',
    tumourSizeMm: '75',
    morphPattern: 'Spindle cell — fascicular / herringbone',
    stPanel: ['H3K27me3', 'SOX10', 'SS18-SSX'],
    r_st_H3K27me3: 'Loss of nuclear expression',
    r_st_SOX10: 'Focal / patchy positive',
    r_st_SS18SSX: 'Negative',
    mitoticCount: '22',
    necrosis: 'Less than 50% tumour necrosis',
  });
  assert.equal(mpnst.suggestedEntity, 'Malignant peripheral nerve sheath tumour, NOS');
  assert.equal(mpnst.matchedMatrixGroup, 'muscle_nerve_synovial');

  const gistMimic = deriveSoftTissue({
    siteGroup: 'Retroperitoneum',
    morphPattern: 'Spindle cell — fascicular / herringbone',
    stPanel: ['CD117', 'DOG1'],
    r_st_CD117: 'Positive',
    r_st_DOG1: 'Positive',
  });
  assert.match(gistMimic.funnelSteps[2].summary, /GIST mimic alert/);

  // 4. Epithelioid INI1 loss & Small round blue cell Alveolar RMS
  const epSarc = deriveSoftTissue({
    morphPattern: 'Epithelioid / rhabdoid',
    stPanel: ['INI1', 'AE1/AE3', 'CD34'],
    r_st_INI1: 'Loss of nuclear expression',
    r_st_AE1AE3: 'Positive',
    r_st_CD34: 'Positive',
  });
  assert.equal(epSarc.suggestedEntity, 'Epithelioid sarcoma, distal (classic) type');
  assert.equal(epSarc.matchedMatrixGroup, 'epithelioid_vascular');

  const arms = deriveSoftTissue({
    siteGroup: 'Trunk and extremities',
    tumourSizeMm: '65',
    morphPattern: 'Small round blue cell',
    histType: 'Alveolar rhabdomyosarcoma',
    stPanel: ['Desmin', 'Myogenin', 'MyoD1'],
    r_st_Desmin: 'Positive',
    r_st_Myogenin: 'Positive',
    r_st_MyoD1: 'Positive',
    fusionStudy: 'PAX3::FOXO1 / PAX7::FOXO1 fusion detected',
  });
  assert.equal(arms.fnclcc.mode, 'high by definition');
  assert.equal(arms.stageGroup, 'IIIA');
  assert.ok(arms.funnelSteps.every((st) => st.state === 'settled'));

  // 5. All 5 matrix groups cover >= 18 valid WHO 5e schema entities with +1/-1/0 criteria and choosePatch
  assert.deepEqual(
    SOFTTISSUE_MATRIX_GROUPS.map((g) => g.id),
    ['adipocytic', 'spindle_fibro', 'muscle_nerve_synovial', 'epithelioid_vascular', 'round_pleomorphic']
  );
  const validHistTypes = new Set(schema.fields.find((f) => f.id === 'histType').options);
  let totalEntities = 0;
  for (const grp of SOFTTISSUE_MATRIX_GROUPS) {
    const cards = buildSoftTissueMatrixCards(grp.id, mpnst);
    assert.ok(cards.length >= 4, `${grp.id} has >= 4 discriminator cards`);
    totalEntities += cards.length;
    for (const card of cards) {
      assert.ok(validHistTypes.has(card.entity), `${card.entity} is a valid histType option`);
      assert.deepEqual(card.choosePatch, { histType: card.entity });
      assert.ok(card.criteria.length >= 3, `${card.entity} has >= 3 criteria`);
    }
  }
  assert.ok(totalEntities >= 18, `expected >= 18 matrix entities, got ${totalEntities}`);
});

test('Layout-B renderSoftTissueAlgoDrawer renders Funnel, Matrix, View plates (N) ->, quickPills, and Queue Hold', () => {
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

  const atlasHit = resolveAtlasTarget(
    { fieldId: 'histType', groupHeading: 'Synovial sarcoma (monophasic & biphasic; SS18::SSX)' },
    allRefs
  );
  assert.ok(atlasHit && atlasHit.count === 3);

  const part = {
    label: 'A',
    values: {
      siteGroup: 'Trunk and extremities',
      site: 'right forearm',
      tumourSizeMm: '55',
      morphPattern: 'Spindle cell — storiform / haemangiopericytic',
      stPanel: [],
      mdm2: 'Not performed',
      ddit3: 'Not performed',
      fusionStudy: 'Not performed',
    },
  };
  const drawerState = { tab: 'funnel', fromTab: 'funnel', matrixGroup: '' };
  let openedAtlas = null;
  let appliedPatch = null;
  let queuedHold = null;
  let chosenCard = null;

  const container = doc.getElementById('drawer');
  const view = buildSoftTissueAlgoView(part.values, drawerState);
  assert.equal(view.badge, 'WHO 5e / FNCLCC Sarcoma');
  assert.equal(view.activeMatrixGroup, 'spindle_fibro');

  renderSoftTissueAlgoDrawer(container, {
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

  // 4 Funnel step cards + embedded Atlas plate pill + atomic Gate 3 STAT6+ pill + Queue Hold button
  assert.equal(container.querySelectorAll('.cns-step-card').length, 4);
  const plateBtn = container.querySelector('.cns-plate-pill');
  assert.ok(plateBtn, 'View plates (N) -> button rendered');
  plateBtn.click();
  assert.equal(openedAtlas.from, 'funnel');
  assert.ok(openedAtlas.hit.count > 0);

  const stat6Pill = [...container.querySelectorAll('.cns-quick-pill')].find((b) => b.textContent === 'STAT6 +');
  assert.ok(stat6Pill, 'Gate 3 renders STAT6 + quickPill');
  stat6Pill.click();
  assert.deepEqual(appliedPatch, { stPanel: ['STAT6'], r_st_STAT6: 'Positive' });

  const holdBtn = container.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn, 'Queue Hold button rendered when QMH IHC / Fusion NGS pending');
  holdBtn.click();
  assert.ok(queuedHold.hold.recommendedIhc.includes('STAT6'));
  assert.ok(queuedHold.hold.recommendedIhc.every((m) => Boolean(findHospitalStain(m))), 'every queued stain is in QMH inventory');
  assert.ok(queuedHold.hold.recommendedMol.includes('Fusion NGS'));
  assert.equal(queuedHold.hold.patchOnHold.fusionStudy, 'Pending');

  // Switch to Matrix tab and choose Solitary fibrous tumour
  drawerState.tab = 'matrix';
  part.values = { ...part.values, ...appliedPatch };
  renderSoftTissueAlgoDrawer(container, {
    el,
    part,
    schema,
    allRefs,
    drawerState,
    onChooseMatrixCard: (card) => { chosenCard = card; },
  });
  const sftCard = container.querySelector('.cns-matrix-card[data-entity="Solitary fibrous tumour"]');
  assert.ok(sftCard, 'Solitary fibrous tumour matrix card rendered');
  assert.ok(sftCard.querySelector('.cns-fit-badge.is-fit'), 'shows live positive fit badge after STAT6+');
  sftCard.querySelector('.cns-choose-entity').click();
  assert.equal(chosenCard.entity, 'Solitary fibrous tumour');
  assert.deepEqual(chosenCard.choosePatch, { histType: 'Solitary fibrous tumour' });
});
