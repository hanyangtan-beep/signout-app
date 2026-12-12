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
import { COMMON_SPECIAL_STAINS } from '../src/holdstains.js';
import {
  SAL_MARKERS,
  salResultField,
  salivaryIhcSentence,
  molecular as salivaryMolecular,
} from '../generators/salivary_carcinoma.js';
import {
  UPGRADE_TO as SALIVARY_BENIGN_UPGRADE,
} from '../generators/salivary.js';
import {
  MORPH_ARCH_OPTIONS,
  SALIVARY_CA_MATRIX_GROUPS,
  SALIVARY_BENIGN_MATRIX_GROUPS,
  salivaryAlgoSupported,
  setSalMarkersPatch,
  deriveSalivaryCarcinoma,
  buildSalivaryCaMatrixCards,
  buildSalivaryCarcinomaAlgoView,
  renderSalivaryCarcinomaAlgoDrawer,
  deriveSalivaryBenign,
  buildSalivaryBenignMatrixCards,
  buildSalivaryBenignAlgoView,
  renderSalivaryBenignAlgoDrawer,
  resolveAtlasTarget,
} from '../src/salivaryalgo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const registry = await loadAll();
const caTpl = registry.salivary_carcinoma;
const benTpl = registry.salivary_benign;
const { schema: caSchema, generator: caGen } = caTpl;
const { schema: benSchema } = benTpl;
const CA_EXAMPLE = caSchema.example.parts[0].values;

const SPECIAL_NAMES = new Set(COMMON_SPECIAL_STAINS.map((s) => s.name));

function runCaCase(values = {}, options = {}) {
  const cs = createCase(caSchema, 1);
  cs.options = { ...cs.options, ...caSchema.example.options, includeHeader: false, ...options };
  cs.parts[0].values = { ...cs.parts[0].values, ...CA_EXAMPLE, ...values };
  return generate(caSchema, caGen, cs);
}

function makeDomHelper() {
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
  return { doc, el, container: doc.getElementById('drawer') };
}

function refsForSchema(sc) {
  return sc.fields
    .filter((f) => f.reference)
    .map((f) => ({
      field: f,
      label: f.label || f.id,
      ref: f.reference,
      photoCount: (f.reference.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0),
    }));
}

test('salivaryalgo: zero-DOM module, QMH-grounded 22-stain salPanel, progressive r_sal_* visibility, and preserved references/EXAMPLE', () => {
  const algoSrc = fs.readFileSync(path.join(root, 'src/salivaryalgo.js'), 'utf8');
  assert.doesNotMatch(algoSrc, /\b(?:document|window)\b/, 'src/salivaryalgo.js must have zero global document/window references');

  const usSpellingRe = /\b(tumors?|hyalinized|necrotizing|hemorrhag\w*|mucocele|characterize[sd]?|centers\b|color\b|gray\b|hybridization)\b/i;
  assert.doesNotMatch(algoSrc, usSpellingRe, 'src/salivaryalgo.js uses strict British English');

  assert.equal(salivaryAlgoSupported('salivary_carcinoma'), true);
  assert.equal(salivaryAlgoSupported(caSchema), true);
  assert.equal(salivaryAlgoSupported('salivary_benign'), true);
  assert.equal(salivaryAlgoSupported(benSchema), true);
  assert.equal(salivaryAlgoSupported('cns_tumour'), false);

  const byId = new Map(caSchema.fields.map((f) => [f.id, f]));
  assert.ok(byId.has('morphArch'));
  assert.equal(byId.get('morphArch').default, '');
  assert.deepEqual(byId.get('morphArch').options, ['', ...MORPH_ARCH_OPTIONS]);
  assert.equal(byId.get('morphArch').optionLabels[''], 'Auto / from histologic type');

  assert.ok(byId.has('mucinStain'));
  assert.equal(byId.get('mucinStain').default, 'Not performed');
  assert.ok(byId.has('fusionSalivary'));
  assert.equal(byId.get('fusionSalivary').default, 'Not performed');

  // Preserve all 3 reference galleries on salivary_carcinoma intact
  for (const refFid of ['histType', 'grade', 'pni']) {
    assert.ok(byId.get(refFid)?.reference?.groups?.length >= 1, `${refFid} reference gallery preserved`);
  }

  // Every marker in SAL_MARKERS is grounded in live QMH ihcinventory.js and progressively gated
  assert.equal(SAL_MARKERS.length, 22);
  assert.deepEqual(byId.get('salPanel').options, SAL_MARKERS.map(([m]) => m));
  for (const [marker] of SAL_MARKERS) {
    const invHit = findHospitalStain(marker);
    assert.ok(invHit, `${marker} resolves in QMH ihcinventory.js`);
    assert.equal(invHit.displayName, marker, `${marker} matches canonical QMH displayName`);

    const rfId = salResultField(marker);
    const rf = byId.get(rfId);
    assert.ok(rf, `progressive result field ${rfId} exists for ${marker}`);
    assert.equal(rf.default, 'Positive');
    assert.deepEqual(rf.options, ['Positive', 'Focal / patchy positive', 'Weak positive', 'Negative']);
    assert.equal(isVisible(rf, { salPanel: [] }), false, `${rfId} hidden when salPanel is empty`);
    assert.equal(isVisible(rf, { salPanel: [marker] }), true, `${rfId} visible when ${marker} ticked`);
  }

  // Existing EXAMPLE renders cleanly with empty molecular block and Drafting readiness on untouched case
  const exOut = runCaCase();
  assert.equal(exOut.molecular, '');
  assert.doesNotMatch(exOut.report, /MOLECULAR FINDINGS|Molecular studies|immunohistochemistry|Mucin special staining/);
  assert.match(exOut.synoptic, /pT2 pN0/);

  const fresh = createCase(caSchema, 1);
  assert.equal(fresh.parts[0].values.morphArch, '');
  assert.deepEqual(fresh.parts[0].values.salPanel, []);
  assert.equal(fresh.parts[0].values.mucinStain, 'Not performed');
  assert.equal(fresh.parts[0].values.fusionSalivary, 'Not performed');
  const readiness = computeReadiness({ caseState: fresh, schemas: [caSchema], userEdited: false });
  assert.equal(readiness.band, 'pending');
  assert.equal(readiness.label, 'Drafting');
});

test('salivaryIhcSentence, mucinStain prose, and molecular(part) section format British-English output only when recorded', () => {
  assert.equal(salivaryIhcSentence({ salPanel: [] }), '');

  const ihc1 = salivaryIhcSentence({
    salPanel: ['S100', 'Pan-TRK', 'GCDFP-15', 'SOX10', 'DOG1'],
    r_sal_S100: 'Positive',
    r_sal_PanTRK: 'Positive',
    r_sal_GCDFP15: 'Focal / patchy positive',
    r_sal_SOX10: 'Weak positive',
    r_sal_DOG1: 'Negative',
  });
  assert.equal(
    ihc1,
    'On immunohistochemistry, the tumour cells are positive for S100 and pan-TRK, focally positive for GCDFP-15, weakly positive for SOX10, and negative for DOG1.'
  );

  const ihcEber = salivaryIhcSentence({
    salPanel: ['AE1/AE3', 'p63', 'EBER ISH'],
    r_sal_AE1AE3: 'Positive',
    r_sal_p63: 'Positive',
    r_sal_EBERISH: 'Positive',
  });
  assert.equal(
    ihcEber,
    'On immunohistochemistry, the tumour cells are positive for AE1/AE3 and p63. EBER in situ hybridisation is positive.'
  );

  // Wire salivaryIhcSentence + mucinStain before ihcText, and emit Molecular studies section
  const mecOut = runCaCase({
    histType: 'Mucoepidermoid carcinoma',
    grade: 'Low grade',
    salPanel: ['p63', 'p40', 'CK5/6', 'S100'],
    r_sal_p63: 'Positive',
    r_sal_p40: 'Positive',
    r_sal_CK56: 'Positive',
    r_sal_S100: 'Negative',
    mucinStain: 'Positive (intracytoplasmic mucocytes)',
    ihcText: 'Ki-67 proliferation index is approximately 5%',
    fusionSalivary: 'CRTC1::MAML2 or CRTC3::MAML2 fusion detected',
  }, { includeHeader: true });

  const flat = mecOut.report.replace(/\n {2,}(?!- )/g, ' ');
  assert.match(
    flat,
    /On immunohistochemistry, the tumour cells are positive for p63, p40 and CK5\/6, and negative for S100\. Mucin special staining \(AB-PAS \/ mucicarmine\) demonstrates intracytoplasmic mucin within mucocytes\. Ki-67 proliferation index is approximately 5%\./
  );
  assert.equal(
    mecOut.molecular,
    'Molecular studies\n- Gene fusion / molecular study: CRTC1::MAML2 or CRTC3::MAML2 fusion detected'
  );
  assert.match(mecOut.report, /MOLECULAR FINDINGS:\nMolecular studies/);
  assert.equal(salivaryMolecular({ values: { fusionSalivary: 'Not performed' } }), '');
});

test('generators/salivary_carcinoma.js validate surfaces WHO 5e / CAP discriminator, grading, Ca ex PA, and fusion-mismatch checks', () => {
  const warnMsgs = (vals) => runCaCase(vals).issues.filter((i) => i.level === 'warn').map((i) => i.message).join(' | ');

  // 1. Acinic cell carcinoma with DOG1- and S100+/Pan-TRK+/GCDFP-15+ -> Secretory carcinoma warning
  assert.match(
    warnMsgs({
      histType: 'Acinic cell carcinoma',
      salPanel: ['DOG1', 'S100', 'Pan-TRK'],
      r_sal_DOG1: 'Negative',
      r_sal_S100: 'Positive',
      r_sal_PanTRK: 'Positive',
    }),
    /Secretory carcinoma/
  );

  // 2. Polymorphous adenocarcinoma with p40+ -> discordant p63+/p40- coordinate warning
  assert.match(
    warnMsgs({
      histType: 'Polymorphous adenocarcinoma, conventional',
      salPanel: ['p63', 'p40'],
      r_sal_p63: 'Positive',
      r_sal_p40: 'Positive',
    }),
    /characteristically p63-positive and p40-negative/
  );

  // 3. Salivary duct carcinoma with AR negative -> warning
  assert.match(
    warnMsgs({
      histType: 'Salivary duct carcinoma',
      grade: 'High grade',
      salPanel: ['AR'],
      r_sal_AR: 'Negative',
    }),
    /androgen receptor \(AR\)/
  );

  // 4. Carcinoma ex PA capsular invasion contradictions
  assert.match(
    warnMsgs({
      histType: 'Carcinoma ex pleomorphic adenoma, minimally invasive',
      grade: 'High grade',
      caExPaInvasionMm: '8.5',
    }),
    /exceeds the WHO 5th edition minimally invasive threshold/
  );
  assert.match(
    warnMsgs({
      histType: 'Carcinoma ex pleomorphic adenoma, intracapsular (non-invasive)',
      grade: 'High grade',
      caExPaInvasionMm: '2',
    }),
    /Intracapsular \(non-invasive\) carcinoma ex pleomorphic adenoma conflicts with 2 mm/
  );

  // 5. Intrinsic high-grade entity with Low grade selected
  assert.match(
    warnMsgs({ histType: 'Salivary duct carcinoma', grade: 'Low grade' }),
    /intrinsically high-grade/
  );
  assert.match(
    warnMsgs({ histType: 'Adenoid cystic carcinoma, solid pattern', grade: 'Low grade' }),
    /intrinsically high-grade/
  );

  // 6. Mismatched fusionSalivary vs histType
  assert.match(
    warnMsgs({
      histType: 'Acinic cell carcinoma',
      fusionSalivary: 'ETV6::NTRK3 or ETV6::RET fusion detected',
    }),
    /ETV6::NTRK3 or ETV6::RET fusion detected does not match Acinic cell carcinoma/
  );
});

test('generators/salivary.js UPGRADE_TO hands off malignant salivary_benign parts cleanly into salivary_carcinoma', () => {
  assert.equal(SALIVARY_BENIGN_UPGRADE.to, 'salivary_carcinoma');
  assert.equal(SALIVARY_BENIGN_UPGRADE.label, 'Upgrade to Salivary Ca');
  assert.equal(SALIVARY_BENIGN_UPGRADE.when({ lesion: 'Pleomorphic adenoma' }), false);
  assert.equal(SALIVARY_BENIGN_UPGRADE.when({ lesion: 'Warthin tumour' }), false);
  assert.equal(SALIVARY_BENIGN_UPGRADE.when({ lesion: 'Malignant - see comment' }), true);

  // 1. Superficial parotidectomy MEC with cm->mm size, margin, PNI/LVI and nodes
  const m1 = SALIVARY_BENIGN_UPGRADE.map({
    gland: 'Parotid',
    laterality: 'Left',
    procedure: 'Superficial parotidectomy',
    dimensions: '4.5 x 3.5 x 2',
    noduleSize: '2.5 x 2 x 1.8',
    blocks: '6',
    marginDistance: '2.5',
    margin: 'Completely excised',
    lesion: 'Malignant - see comment',
    salivaryMalSubtype: 'Mucoepidermoid carcinoma',
    mecGrade: 'Intermediate grade',
    malPni: 'Present',
    malLvi: 'Not identified',
    lymphNodes: true,
    nodeTotal: '3',
    nodePositive: '1',
  });
  assert.equal(m1.site, 'Parotid gland, superficial lobe');
  assert.equal(m1.laterality, 'Left');
  assert.equal(m1.procedure, 'Parotidectomy, superficial');
  assert.equal(m1.specimenDims, '4.5 x 3.5 x 2');
  assert.equal(m1.sizeMm, '25');
  assert.equal(m1.blocks, '6');
  assert.equal(m1.closestMarginMm, '2.5');
  assert.equal(m1.histType, 'Mucoepidermoid carcinoma');
  assert.equal(m1.grade, 'Intermediate grade');
  assert.equal(m1.pni, 'Present');
  assert.equal(m1.lvi, 'Not identified');
  assert.equal(m1.nodesExamined, '3');
  assert.equal(m1.nodesInvolved, '1');

  // Verify upgraded payload generates an error-free AJCC 9th pT2 pN1 report on salivary_carcinoma
  const upgradedCs = createCase(caSchema, 1);
  upgradedCs.options.printPTNM = true;
  upgradedCs.parts[0].values = { ...upgradedCs.parts[0].values, ...m1 };
  const upgradedReport = generate(caSchema, caGen, upgradedCs);
  assert.equal(upgradedReport.issues.filter((i) => i.level === 'error').length, 0);
  assert.match(upgradedReport.synoptic, /pT2 pN1/);

  // 2. Total parotidectomy solid AdCC
  const m2 = SALIVARY_BENIGN_UPGRADE.map({
    gland: 'Parotid',
    laterality: 'Right',
    procedure: 'Total parotidectomy',
    noduleSize: '4.2',
    lesion: 'Malignant - see comment',
    salivaryMalSubtype: 'Adenoid cystic carcinoma',
    adccSolid: 'Solid component (>=30% solid, high grade)',
  });
  assert.equal(m2.site, 'Parotid gland, entire parotid gland');
  assert.equal(m2.procedure, 'Parotidectomy, total');
  assert.equal(m2.sizeMm, '42');
  assert.equal(m2.histType, 'Adenoid cystic carcinoma, solid pattern');
  assert.equal(m2.grade, 'High grade');

  // 3. Submandibular gland intracapsular vs minimally invasive vs widely invasive Ca ex PA
  const m3 = SALIVARY_BENIGN_UPGRADE.map({
    gland: 'Submandibular gland',
    laterality: 'Not stated',
    procedure: 'Submandibular gland excision',
    lesion: 'Malignant - see comment',
    salivaryMalSubtype: 'Carcinoma ex pleomorphic adenoma',
    caExPaExtent: 'Intracapsular (non-invasive)',
  });
  assert.equal(m3.site, 'Submandibular gland');
  assert.equal(m3.laterality, 'Not specified');
  assert.equal(m3.procedure, 'Resection, submandibular gland');
  assert.equal(m3.histType, 'Carcinoma ex pleomorphic adenoma, intracapsular (non-invasive)');

  assert.equal(
    SALIVARY_BENIGN_UPGRADE.map({
      lesion: 'Malignant - see comment',
      salivaryMalSubtype: 'Carcinoma ex pleomorphic adenoma',
      caExPaExtent: 'Minimally invasive',
    }).histType,
    'Carcinoma ex pleomorphic adenoma, minimally invasive'
  );
  assert.equal(
    SALIVARY_BENIGN_UPGRADE.map({
      lesion: 'Malignant - see comment',
      salivaryMalSubtype: 'Carcinoma ex pleomorphic adenoma',
      caExPaExtent: 'Widely invasive',
    }).histType,
    'Carcinoma ex pleomorphic adenoma, invasive'
  );

  // 4. Minor salivary gland excision biopsy
  const m4 = SALIVARY_BENIGN_UPGRADE.map({
    gland: 'Minor salivary gland, palate',
    procedure: 'Excision biopsy',
    noduleSize: '1.4',
    lesion: 'Malignant - see comment',
    whoType: 'Polymorphous adenocarcinoma',
  });
  assert.equal(m4.site, 'Other (specify)');
  assert.equal(m4.siteOther, 'Minor salivary gland, palate');
  assert.equal(m4.procedure, 'Excision');
  assert.equal(m4.sizeMm, '14');
  assert.equal(m4.histType, 'Polymorphous adenocarcinoma, conventional');
});

test('deriveSalivaryCarcinoma & setSalMarkersPatch drive all 4 Funnel gates, coordinate IHC pearls, AJCC 9th staging, and 26 Matrix entities', () => {
  // setSalMarkersPatch adds, updates, unticks, and preserves canonical SAL_MARKERS order
  const p1 = setSalMarkersPatch({ salPanel: ['Ki-67'], r_sal_Ki67: 'Positive' }, { p63: 'Positive', p40: 'Negative', DOG1: 'Positive' });
  assert.deepEqual(p1.salPanel, ['DOG1', 'p63', 'p40', 'Ki-67']);
  assert.equal(p1.r_sal_p63, 'Positive');
  assert.equal(p1.r_sal_p40, 'Negative');
  const p2 = setSalMarkersPatch(p1, { DOG1: null });
  assert.deepEqual(p2.salPanel, ['p63', 'p40', 'Ki-67']);

  // Blank derivation: 4 exact gate IDs
  const blank = deriveSalivaryCarcinoma({});
  assert.deepEqual(blank.funnelSteps.map((s) => s.id), ['site_arch', 'ihc_fusion', 'ca_ex_pa_pni', 'ajcc9_staging']);
  assert.ok(blank.funnelSteps.every((s) => s.state === 'next'));

  // Secretory vs Acinic cell discriminator
  const sec = deriveSalivaryCarcinoma({
    site: 'Parotid gland, superficial lobe',
    sizeMm: '22',
    morphArch: 'Serous acinar / microcystic / secretory',
    salPanel: ['S100', 'Pan-TRK', 'GCDFP-15', 'DOG1'],
    r_sal_S100: 'Positive',
    r_sal_PanTRK: 'Positive',
    r_sal_GCDFP15: 'Positive',
    r_sal_DOG1: 'Negative',
    pni: 'Not identified',
    grade: 'Low grade',
    nodesExamined: '4',
    nodesInvolved: '0',
  });
  assert.equal(sec.suggestedEntity, 'Secretory carcinoma');
  assert.equal(sec.matchedMatrixGroup, 'acinar_secretory_lowgrade');
  assert.equal(sec.tnm.tnm, 'pT2 pN0');
  assert.equal(sec.stageGroup, 'II');
  assert.ok(sec.funnelSteps.every((s) => s.state === 'settled'));

  // Discordant p63+/p40- Polymorphous adenocarcinoma
  const pac = deriveSalivaryCarcinoma({
    site: 'Other (specify)',
    siteOther: 'Hard palate minor salivary gland',
    sizeMm: '16',
    morphArch: 'Myoepithelial / polymorphous / targetoid',
    salPanel: ['p63', 'p40', 'S100'],
    r_sal_p63: 'Positive',
    r_sal_p40: 'Negative',
    r_sal_S100: 'Positive',
    pni: 'Present',
    grade: 'Low grade',
  });
  assert.equal(pac.suggestedEntity, 'Polymorphous adenocarcinoma, conventional');
  assert.match(pac.funnelSteps[1].summary, /Discordant p63\+\/p40\u2212/);

  // AJCC 9th pN2 upgrade from minor ENE on single node -> Stage IVA
  const sdc = deriveSalivaryCarcinoma({
    site: 'Parotid gland, entire parotid gland',
    sizeMm: '32',
    histType: 'Salivary duct carcinoma',
    grade: 'High grade',
    salPanel: ['AR', 'GATA3', 'HER2'],
    r_sal_AR: 'Positive',
    r_sal_GATA3: 'Positive',
    r_sal_HER2: 'Positive',
    pni: 'Present',
    nodesExamined: '18',
    nodesInvolved: '1',
    ene: 'Present, minor (<= 2 mm)',
  });
  assert.equal(sdc.tnm.tnm, 'pT2 pN2');
  assert.equal(sdc.stageGroup, 'IVA');

  // All 5 Matrix groups cover >= 20 valid WHO 5e histType options
  assert.deepEqual(
    SALIVARY_CA_MATRIX_GROUPS.map((g) => g.id),
    [
      'mucinous_squamoid_clear',
      'biphasic_cribriform_basaloid',
      'acinar_secretory_lowgrade',
      'apocrine_caexpa_highgrade',
      'oncocytic_neuro_lympho',
    ]
  );
  const validCaTypes = new Set(caSchema.fields.find((f) => f.id === 'histType').options);
  let totalCaCards = 0;
  for (const grp of SALIVARY_CA_MATRIX_GROUPS) {
    const cards = buildSalivaryCaMatrixCards(grp.id, sec);
    assert.ok(cards.length >= 4, `${grp.id} has >= 4 entities`);
    totalCaCards += cards.length;
    for (const card of cards) {
      assert.ok(validCaTypes.has(card.entity), `${card.entity} is a valid salivary_carcinoma histType option`);
      assert.deepEqual(card.choosePatch, { histType: card.entity });
      assert.ok(card.criteria.length >= 3, `${card.entity} has >= 3 discriminator criteria`);
    }
  }
  assert.ok(totalCaCards >= 24, `expected >= 24 WHO 5e matrix entities, got ${totalCaCards}`);
});

test('Layout-B renderSalivaryCarcinomaAlgoDrawer & renderSalivaryBenignAlgoDrawer render Funnel, Matrix, Atlas plates, Queue Hold, and Upgrade Handoff', () => {
  // 1. salivary_carcinoma drawer
  const caDom = makeDomHelper();
  const caRefs = refsForSchema(caSchema);
  assert.ok(resolveAtlasTarget({ fieldId: 'histType', groupHeading: 'Adenoid cystic carcinoma (AdCC)' }, caRefs)?.count === 3);
  assert.ok(resolveAtlasTarget({ fieldId: 'pni', groupHeading: 'Perineural tracking & targetoid neurotropism' }, caRefs)?.count === 2);

  const caPart = {
    label: 'A',
    values: {
      site: 'Parotid gland, superficial lobe',
      sizeMm: '28',
      histType: 'Acinic cell carcinoma',
      morphArch: 'Serous acinar / microcystic / secretory',
      grade: 'Low grade',
      salPanel: [],
      mucinStain: 'Not performed',
      fusionSalivary: 'Not performed',
    },
  };
  const caDrawerState = { tab: 'funnel', fromTab: 'funnel', matrixGroup: '' };
  const caView = buildSalivaryCarcinomaAlgoView(caPart.values, caDrawerState);
  assert.equal(caView.badge, 'WHO 5e / AJCC 9th Salivary Ca');
  assert.equal(caView.activeMatrixGroup, 'acinar_secretory_lowgrade');
  assert.equal(caView.footer.hasOverride, false);
  assert.equal(
    buildSalivaryCarcinomaAlgoView({ ...caPart.values, tnmOverride: 'pT3 pN0' }, caDrawerState).footer.hasOverride,
    true
  );

  let openedAtlas = null;
  let appliedPatch = null;
  let queuedHold = null;
  let chosenCard = null;

  renderSalivaryCarcinomaAlgoDrawer(caDom.container, {
    el: caDom.el,
    part: caPart,
    schema: caSchema,
    allRefs: caRefs,
    drawerState: caDrawerState,
    onOpenAtlasTarget: (hit, from) => { openedAtlas = { hit, from }; },
    onApplyPatch: (patch) => { appliedPatch = patch; },
    onQueueHold: (hold, rawD) => { queuedHold = { hold, rawD }; },
    onChooseMatrixCard: (card) => { chosenCard = card; },
  });

  assert.equal(caDom.container.querySelectorAll('.cns-step-card').length, 4);
  caDom.container.querySelector('.cns-plate-pill').click();
  assert.equal(openedAtlas.from, 'funnel');
  assert.ok(openedAtlas.hit.count >= 2);

  const panTrkPill = [...caDom.container.querySelectorAll('.cns-quick-pill')].find((b) => b.textContent === 'Pan-TRK +');
  assert.ok(panTrkPill, 'Gate 2 renders Pan-TRK + quickPill');
  panTrkPill.click();
  assert.deepEqual(appliedPatch, { salPanel: ['Pan-TRK'], r_sal_PanTRK: 'Positive' });

  const holdBtn = caDom.container.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn, 'Queue Hold button rendered for unrecorded QMH stains / fusion');
  holdBtn.click();
  assert.ok(queuedHold.hold.recommendedIhc.includes('DOG1'));
  assert.ok(queuedHold.hold.recommendedIhc.every((m) => Boolean(findHospitalStain(m))), 'every queued IHC stain is in QMH inventory');
  assert.ok(queuedHold.hold.recommendedSpecial.every((s) => SPECIAL_NAMES.has(s)));
  assert.equal(queuedHold.hold.patchOnHold.fusionSalivary, 'Pending');

  // Switch to Matrix tab and choose Secretory carcinoma
  caDrawerState.tab = 'matrix';
  caPart.values = {
    ...caPart.values,
    salPanel: ['S100', 'Pan-TRK', 'DOG1'],
    r_sal_S100: 'Positive',
    r_sal_PanTRK: 'Positive',
    r_sal_DOG1: 'Negative',
  };
  renderSalivaryCarcinomaAlgoDrawer(caDom.container, {
    el: caDom.el,
    part: caPart,
    schema: caSchema,
    allRefs: caRefs,
    drawerState: caDrawerState,
    onChooseMatrixCard: (card) => { chosenCard = card; },
  });
  const secCard = caDom.container.querySelector('.cns-matrix-card[data-entity="Secretory carcinoma"]');
  assert.ok(secCard.querySelector('.cns-fit-badge.is-fit'));
  secCard.querySelector('.cns-choose-entity').click();
  assert.deepEqual(chosenCard.choosePatch, { histType: 'Secretory carcinoma' });

  // 2. salivary_benign drawer: 3 gates, all 11 matrix entities, IgG4-RD Queue Hold, and 1-click Upgrade handoff
  const benValidLesions = new Set(benSchema.fields.find((f) => f.id === 'lesion').options);
  const allBenignCards = SALIVARY_BENIGN_MATRIX_GROUPS.flatMap((g) => buildSalivaryBenignMatrixCards(g.id, {}));
  assert.equal(allBenignCards.length, 11);
  for (const card of allBenignCards) {
    assert.ok(benValidLesions.has(card.entity), `${card.entity} is a valid salivary_benign lesion`);
  }

  const igg4Der = deriveSalivaryBenign({
    gland: 'Submandibular gland',
    noduleDescription: 'No discrete nodule',
    lesion: 'Küttner tumour (chronic sclerosing sialadenitis)',
    igg4: true,
  });
  assert.deepEqual(igg4Der.funnelSteps.map((s) => s.id), ['capsule_nodule', 'benign_discriminator', 'malignancy_screen']);
  assert.deepEqual(igg4Der.recommendedIhc, ['IgG4', 'IgG']);
  assert.ok(igg4Der.recommendedIhc.every((m) => Boolean(findHospitalStain(m))));

  // Render benign drawer with Malignant - see comment -> surfaces handoff card & triggers onUpgradePart
  const benDom = makeDomHelper();
  const benRefs = refsForSchema(benSchema);
  const benPart = {
    label: 'A',
    values: {
      gland: 'Parotid',
      noduleDescription: 'Firm, tan',
      noduleSize: '3.0',
      grossCapsule: 'Breached',
      lesion: 'Malignant - see comment',
      salivaryMalSubtype: 'Carcinoma ex pleomorphic adenoma',
    },
  };
  let upgraded = false;
  const benView = buildSalivaryBenignAlgoView(benPart.values, { tab: 'funnel' });
  assert.equal(benView.handoff.to, 'salivary_carcinoma');
  assert.equal(benView.handoff.label, 'Salivary gland carcinoma synoptic');

  renderSalivaryBenignAlgoDrawer(benDom.container, {
    el: benDom.el,
    part: benPart,
    schema: benSchema,
    allRefs: benRefs,
    drawerState: { tab: 'funnel' },
    onUpgradePart: () => { upgraded = true; },
  });

  assert.equal(benDom.container.querySelectorAll('.cns-step-card').length, 3);
  const handoffCard = benDom.container.querySelector('.cns-handoff-card');
  assert.ok(handoffCard, 'dedicated carcinoma synoptic handoff card rendered');
  handoffCard.querySelector('button').click();
  assert.equal(upgraded, true);
});
