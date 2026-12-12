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
  LIVER_PATTERNS,
  LIVER_MATRIX_GROUPS,
  PATTERN_DEFAULT_STAGE_SYSTEM,
  liverAlgoSupported,
  toggleArrayItemPatch,
  buildPatternSwitchPatch,
  buildLiverMatrixCards,
  deriveLiverBiopsy,
  buildLiverAlgoView,
  renderLiverAlgoDrawer,
  resolveAtlasTarget,
} from '../src/liveralgo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const liverAlgoSrc = fs.readFileSync(path.join(here, '..', 'src', 'liveralgo.js'), 'utf8');

const registry = await loadAll();
const liverTpl = registry.liver_biopsy;
const schema = liverTpl.schema;

const allRefs = schema.fields
  .filter((f) => f.reference)
  .map((f) => ({
    field: f,
    label: f.label || f.id,
    ref: f.reference,
    photoCount: (f.reference.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0),
  }));

const CANONICAL_SPECIAL_NAMES = new Set(COMMON_SPECIAL_STAINS.map((s) => s.name));
const CANONICAL_QMH_IHC_NAMES = new Set(
  HOSPITAL_IHC_INVENTORY.filter((s) => !s.isControl).map((s) => s.displayName)
);

function assertValidSchemaPatch(patch, contextLabel = '') {
  assert.ok(patch && typeof patch === 'object', `expected patch object (${contextLabel})`);
  const fieldsById = new Map(schema.fields.map((f) => [f.id, f]));
  for (const [fid, val] of Object.entries(patch)) {
    const field = fieldsById.get(fid);
    assert.ok(field, `unknown field "${fid}" in patch (${contextLabel})`);
    if (field.type === 'multiselect') {
      assert.ok(Array.isArray(val), `expected array for multiselect "${fid}" (${contextLabel})`);
      for (const item of val) {
        assert.ok(
          field.options.includes(item),
          `invalid multiselect option "${item}" on "${fid}" (${contextLabel})`
        );
      }
    } else if (field.type === 'checkbox') {
      assert.equal(typeof val, 'boolean', `expected boolean for checkbox "${fid}" (${contextLabel})`);
    } else if (Array.isArray(field.options)) {
      assert.ok(
        field.options.includes(val),
        `invalid select option "${val}" on "${fid}" (${contextLabel})`
      );
    }
  }
}

test('src/liveralgo.js is a pure zero-DOM British-English ES module supporting liver_biopsy', () => {
  assert.equal(liverAlgoSupported(schema), true);
  assert.equal(liverAlgoSupported('liver_biopsy'), true);
  assert.equal(liverAlgoSupported('cns_tumour'), false);

  // Zero global document / window identifiers in src/liveralgo.js
  assert.doesNotMatch(liverAlgoSrc, /\b(?:document|window)\b/);

  // British English terminology check (no American spellings)
  assert.doesNotMatch(liverAlgoSrc, /\b(?:hemorrhage|edema|ischemia|ischemic|non-necrotizing|necrotizing|polarized)\b/i);
  assert.match(liverAlgoSrc, /haemorrhage/);
  assert.match(liverAlgoSrc, /oedema/);
  assert.match(liverAlgoSrc, /ischaemic/);
  assert.match(liverAlgoSrc, /siderosis/);

  // toggleArrayItemPatch supports both (values, fieldId, itemOrArray) and (fieldId, itemOrArray, current)
  assert.deepEqual(
    toggleArrayItemPatch({ stains: ['Reticulin'] }, 'stains', 'Perls'),
    { stains: ['Reticulin', 'Perls'] }
  );
  assert.deepEqual(
    toggleArrayItemPatch({ stains: ['Reticulin', 'Perls'] }, 'stains', 'Perls'),
    { stains: ['Reticulin'] }
  );
  assert.deepEqual(
    toggleArrayItemPatch({ hepFeatures: ['Hepatocyte rosettes'] }, 'hepFeatures', ['Hepatocyte rosettes', 'Emperipolesis']),
    { hepFeatures: ['Hepatocyte rosettes', 'Emperipolesis'] }
  );
  assert.deepEqual(
    toggleArrayItemPatch({ hepFeatures: ['Hepatocyte rosettes', 'Emperipolesis', 'Eosinophils'] }, 'hepFeatures', ['Hepatocyte rosettes', 'Emperipolesis']),
    { hepFeatures: ['Eosinophils'] }
  );
  assert.deepEqual(
    toggleArrayItemPatch('stains', 'Orcein', ['Reticulin']),
    { stains: ['Reticulin', 'Orcein'] }
  );
});

test('Gate 1 evaluates RCPath G064 / BSG 2020 adequacy, Donor >=6 PT threshold, and linked pattern stageSystem patches', () => {
  // Good (>20 mm & >=11 PT)
  const good = deriveLiverBiopsy({ pattern: 'Hepatitic', coreLength: '24', portalTracts: '14' });
  assert.equal(good.adequacy.rcpathBsgTier, 'Good');
  assert.equal(good.adequacy.settled, true);

  // Compromised by length (10-20 mm)
  const compLen = deriveLiverBiopsy({ pattern: 'Hepatitic', coreLength: '15', portalTracts: '12' });
  assert.equal(compLen.adequacy.rcpathBsgTier, 'Compromised');

  // Compromised by portal-tract count (<=10 PT despite >20 mm)
  const compPt = deriveLiverBiopsy({ pattern: 'Hepatitic', coreLength: '25', portalTracts: '8' });
  assert.equal(compPt.adequacy.rcpathBsgTier, 'Compromised');
  assert.equal(compPt.adequacy.fewPortalTracts, true);

  // Inadequate (<10 mm)
  const inad = deriveLiverBiopsy({ pattern: 'Hepatitic', coreLength: '7', portalTracts: '4' });
  assert.equal(inad.adequacy.rcpathBsgTier, 'Inadequate');

  // Manual adequacy override mismatch surfaces hasOverride + clearPatch
  const mismatch = deriveLiverBiopsy({ pattern: 'Hepatitic', coreLength: '8', portalTracts: '4', adequacy: 'Good' });
  assert.equal(mismatch.adequacy.hasMismatch, true);
  assert.equal(mismatch.hasOverride, true);
  assert.equal(mismatch.clearPatch.adequacy, 'Auto');

  // Donor time-zero >=6 PT standard
  const donorOk = deriveLiverBiopsy({ pattern: 'Donor (time zero)', portalTracts: '7' });
  assert.equal(donorOk.adequacy.isDonor, true);
  assert.equal(donorOk.adequacy.donorAdequate, true);
  assert.equal(donorOk.adequacy.settled, true);

  const donorLow = deriveLiverBiopsy({ pattern: 'Donor (time zero)', portalTracts: '4' });
  assert.equal(donorLow.adequacy.donorAdequate, false);
  assert.equal(donorLow.adequacy.rcpathBsgTier, 'Compromised');

  // Pattern-switch quickPills update stageSystem automatically and clear incompatible stages
  const steatState = { pattern: 'Steatotic', stageSystem: 'NASH CRN', stage: '1b' };
  const toHep = buildPatternSwitchPatch(steatState, 'Hepatitic');
  assert.deepEqual(toHep, { pattern: 'Hepatitic', stageSystem: 'Ishak', stage: '' });

  for (const pat of LIVER_PATTERNS) {
    const p = buildPatternSwitchPatch({ pattern: 'Hepatitic', stageSystem: 'Ishak', stage: '2' }, pat);
    assert.equal(p.pattern, pat);
    assert.equal(p.stageSystem, PATTERN_DEFAULT_STAGE_SYSTEM[pat]);
    assertValidSchemaPatch(p, `pattern switch -> ${pat}`);
  }
});

test('Branch A (Hepatitic): IAIHG 2022 AIH derivation + 1-click Apply pill, Ishak HAI (/14 vs /18), METAVIR & Batts-Ludwig', () => {
  // Plasma cell-rich + Moderate interface meets IAIHG 2022 Likely AIH even while hepDx is still Chronic hepatitis
  const preAih = deriveLiverBiopsy({
    pattern: 'Hepatitic',
    hepDx: 'Chronic hepatitis',
    portalInfl: 'Moderate',
    infiltrate: 'Plasma cell-rich',
    interface: 'Moderate',
    lobular: 'Mild',
    coreLength: '22',
    portalTracts: '14',
  });
  assert.equal(preAih.aih.derived2022, 'Likely AIH');
  const hepStep = preAih.funnelSteps.find((s) => s.id === 'hep_etiology');
  assert.ok(hepStep);
  const applyPill = hepStep.quickPills.find((qp) => qp.label === 'Apply IAIHG 2022: Likely AIH');
  assert.ok(applyPill, 'expected 1-click Apply IAIHG 2022: Likely AIH quickPill');
  assert.deepEqual(applyPill.patch, {
    hepDx: 'Autoimmune hepatitis',
    aihSystem: 'IAIHG 2022',
    aihCategory: 'Likely AIH',
  });

  // Check atomic quickPills on Hepatitic gate
  for (const expectedLbl of [
    'Plasma cell-rich',
    'Interface: Moderate',
    '+ Rosettes & emperipolesis',
    '+ Ground-glass hepatocytes',
    '+ Eosinophils',
  ]) {
    const qp = hepStep.quickPills.find((p) => p.label === expectedLbl);
    assert.ok(qp, `missing hepatitic quickPill "${expectedLbl}"`);
    assertValidSchemaPatch(qp.patch, expectedLbl);
  }

  // AIH Ishak Modified HAI excludes item D (/14)
  const aihScored = deriveLiverBiopsy({
    ...schema.example.parts[0].values,
    ishakD: '4', // ignored for AIH per IAIHG 2022
  });
  assert.equal(aihScored.grading.hai.complete, true);
  assert.equal(aihScored.grading.hai.total, 5);
  assert.equal(aihScored.grading.hai.max, 14);
  assert.match(aihScored.headline, /Modified HAI 5\/14/);
  assert.match(aihScored.headline, /Ishak stage 3\/6/);

  // Chronic hepatitis B Ishak Modified HAI sums all 4 items (/18) and recommends HBsAg when unrecorded
  const hbv = deriveLiverBiopsy({
    pattern: 'Hepatitic',
    hepDx: 'Chronic hepatitis B',
    hepFeatures: ['Ground-glass hepatocytes'],
    gradeSystem: 'Ishak modified HAI',
    ishakA: '2',
    ishakB: '1',
    ishakC: '2',
    ishakD: '3',
    stageSystem: 'Ishak',
    stage: '2',
  });
  assert.equal(hbv.grading.hai.total, 8);
  assert.equal(hbv.grading.hai.max, 18);
  assert.ok(hbv.recommendedIhc.includes('HBsAg'));

  // METAVIR activity calculator + override detection
  const mv = deriveLiverBiopsy({
    pattern: 'Hepatitic',
    hepDx: 'Chronic hepatitis C',
    gradeSystem: 'METAVIR',
    metavirPn: '2',
    metavirLn: '1',
    metavirA: 'A1', // conflicts with derived A2
    stageSystem: 'METAVIR',
    stage: '3',
  });
  assert.equal(mv.grading.metavirAuto, 'A2');
  assert.equal(mv.grading.metavirMismatch, true);
  assert.equal(mv.hasOverride, true);
  assert.equal(mv.clearPatch.metavirA, 'Auto');

  // Batts-Ludwig grading
  const batts = deriveLiverBiopsy({
    pattern: 'Hepatitic',
    hepDx: 'Chronic hepatitis B',
    gradeSystem: 'Batts-Ludwig',
    battsGrade: '3',
    stageSystem: 'Batts-Ludwig',
    stage: '2',
  });
  assert.equal(batts.grading.battsGrade, 3);
  assert.match(batts.headline, /Batts-Ludwig 3\/4/);
});

test('Branch B (Biliary): PBC Nakanuma Stage 1-4 (/6 & /9), PSC, Large-duct obstruction & Ductopenia >=50% calculator', () => {
  // PBC with 6/10 ductless portal tracts (60% -> ductopenia) and 3-item Nakanuma (/9)
  const pbc3 = deriveLiverBiopsy({
    pattern: 'Biliary',
    coreLength: '22',
    portalTracts: '10',
    bilDx: 'Primary biliary cholangitis',
    bilFeatures: ['Florid duct lesion', 'Bile duct loss'],
    ductlessTracts: '6',
    nkFibrosis: '2',
    nkDuctLoss: '2',
    nkOrcein: '1', // sum 5/9 -> Stage 3
  });
  assert.equal(pbc3.biliary.ductopeniaPct, 60);
  assert.equal(pbc3.biliary.isDuctopenic, true);
  assert.deepEqual(
    [pbc3.biliary.nakanuma.sum, pbc3.biliary.nakanuma.max, pbc3.biliary.nakanuma.stage],
    [5, 9, 3]
  );
  assert.ok(pbc3.recommendedSpecial.includes('Orcein'));
  assert.ok(pbc3.recommendedIhc.includes('CK7'));
  assert.ok(pbc3.recommendedIhc.includes('CK19'));

  // PBC 2-item Nakanuma (/6 without Orcein)
  const pbc2 = deriveLiverBiopsy({
    pattern: 'Biliary',
    portalTracts: '12',
    bilDx: 'Primary biliary cholangitis',
    bilFeatures: ['Lymphocytic cholangitis', 'Bile duct loss'],
    ductlessTracts: '3', // 25% -> below 50% ductopenia cut-off
    nkFibrosis: '1',
    nkDuctLoss: '1',
    nkOrcein: 'Not assessed', // sum 2/6 -> Stage 2
  });
  assert.equal(pbc2.biliary.ductopeniaPct, 25);
  assert.equal(pbc2.biliary.isDuctopenic, false);
  assert.deepEqual(
    [pbc2.biliary.nakanuma.sum, pbc2.biliary.nakanuma.max, pbc2.biliary.nakanuma.stage],
    [2, 6, 2]
  );

  // Invalid duct count (> total portal tracts) keeps step unsettled
  const badDucts = deriveLiverBiopsy({
    pattern: 'Biliary',
    portalTracts: '8',
    bilDx: 'Primary sclerosing cholangitis',
    bilFeatures: ['Periductal concentric fibrosis', 'Bile duct loss'],
    ductlessTracts: '11',
  });
  assert.equal(badDucts.biliary.invalidDuctCount, true);
  assert.equal(badDucts.funnelSteps.find((s) => s.id === 'bil_pattern').state, 'next');
});

test('Branch C (Steatotic): steatosisGrade %, FLIP algorithm, NAS (0-8), SAF score & 1-click Sync quickPills', () => {
  // Unsynced steatosisPct (45% -> grade 2, entered 1) and unsynced FLIP (ballooning 0 -> steatosis, entered Steatohepatitis)
  const unsynced = deriveLiverBiopsy({
    pattern: 'Steatotic',
    coreLength: '24',
    portalTracts: '13',
    steatDx: 'Steatohepatitis',
    steatosisPct: '45',
    nasSteatosis: '1',
    nasBallooning: '0',
    nasLobular: '1',
    stageSystem: 'NASH CRN',
    stage: '1b',
  });
  assert.equal(unsynced.steatosis.pctGrade, 2);
  assert.equal(unsynced.steatosis.gradeMismatch, true);
  assert.equal(unsynced.steatosis.flip, 'steatosis');
  assert.equal(unsynced.steatosis.expectedSteatDx, 'Steatosis without steatohepatitis');
  assert.equal(unsynced.steatosis.flipMismatch, true);
  assert.equal(unsynced.hasOverride, true);
  assert.equal(unsynced.clearPatch.nasSteatosis, '2');
  assert.equal(unsynced.clearPatch.steatDx, 'Steatosis without steatohepatitis');

  const flipStep = unsynced.funnelSteps.find((s) => s.id === 'steat_flip');
  const syncGradePill = flipStep.quickPills.find((p) => /Sync NAS steatosis grade/i.test(p.label));
  const syncFlipPill = flipStep.quickPills.find((p) => /Sync FLIP diagnosis/i.test(p.label));
  assert.ok(syncGradePill);
  assert.deepEqual(syncGradePill.patch, { nasSteatosis: '2' });
  assert.ok(syncFlipPill);
  assert.deepEqual(syncFlipPill.patch, { steatDx: 'Steatosis without steatohepatitis' });

  // Settled MASH with complete NAS (5/8) and SAF (S2 A3 F1 from CRN 1b)
  const mash = deriveLiverBiopsy({
    pattern: 'Steatotic',
    coreLength: '24',
    portalTracts: '13',
    steatDx: 'Steatohepatitis',
    steatContext: 'Metabolic dysfunction-associated',
    steatosisPct: '50',
    nasSteatosis: '2',
    nasLobular: '2',
    nasBallooning: '1',
    safReport: true,
    safLobular: '2',
    stageSystem: 'NASH CRN',
    stage: '1b',
    stains: ['Masson trichrome', 'Reticulin', 'Perls', 'D-PAS'],
  });
  assert.equal(mash.steatosis.nas.total, 5);
  assert.equal(mash.steatosis.saf.label, 'SAF S2 A3 F1');
  assert.equal(mash.steatosis.flip, 'steatohepatitis');
  assert.ok(mash.funnelSteps.every((s) => s.state === 'settled'));
});

test('Branch D (Transplant) & Branch E (Donor time zero) & Branch F (Other): Banff RAI, 3-Step Donor Fat/IRI & Siderosis', () => {
  // Transplant TCMR with RAI 6/9, Bile duct loss & Viral inclusions -> queues C4d, CK7, CK19, CMV
  const tx = deriveLiverBiopsy({
    pattern: 'Transplant',
    coreLength: '21',
    portalTracts: '12',
    txDx: 'Moderate acute T-cell-mediated rejection',
    raiPortal: '2',
    raiBileDuct: '2',
    raiVenous: '2',
    txFeatures: ['Central perivenulitis', 'Bile duct loss', 'Viral inclusions'],
  });
  assert.equal(tx.transplant.rai.total, 6);
  assert.match(tx.headline, /RAI 6\/9/);
  assert.ok(tx.recommendedIhc.includes('C4d'));
  assert.ok(tx.recommendedIhc.includes('CK7'));
  assert.ok(tx.recommendedIhc.includes('CK19'));
  assert.ok(tx.recommendedIhc.includes('CMV'));

  // Donor time-zero graft-risk thresholds: 20% (none), 30% (UCLA), 40% (UCLA + >33%), 65% (all 3 + reperfusion), necrosis >=10%, Ishak >=2
  assert.equal(deriveLiverBiopsy({ pattern: 'Donor (time zero)', dnLdfPct: '20' }).donor.ldfRiskTiers.length, 0);
  assert.equal(deriveLiverBiopsy({ pattern: 'Donor (time zero)', dnLdfPct: '30' }).donor.ldfRiskTiers.length, 1);
  assert.equal(deriveLiverBiopsy({ pattern: 'Donor (time zero)', dnLdfPct: '40' }).donor.ldfRiskTiers.length, 2);
  const highRiskDonor = deriveLiverBiopsy({
    pattern: 'Donor (time zero)',
    portalTracts: '8',
    dnTiming: 'Post-reperfusion',
    dnDonor: 'DCD',
    dnLdfPct: '65',
    dnSdfPct: '15',
    dnMicro: 'Present',
    dnIri: 'Moderate',
    dnNecrosisPct: '20',
    stageSystem: 'Ishak',
    stage: '2',
  });
  assert.equal(highRiskDonor.donor.ldfRiskTiers.length, 3);
  assert.equal(highRiskDonor.donor.microvesicular, true);
  assert.equal(highRiskDonor.donor.necrosisWarning, true);
  assert.equal(highRiskDonor.donor.ishStageWarning, true);

  // Branch F (Other): Iron overload Scheuer/Searle Grade 3/4, Venous outflow, Granulomatous hepatitis
  const iron = deriveLiverBiopsy({
    pattern: 'Other',
    otherDx: 'Iron overload',
    ironSite: 'Hepatocellular',
    ironGrade: '3',
    ironGradient: 'Periportal-to-centrilobular gradient',
  });
  assert.match(iron.headline, /Scheuer grade 3\/4/);
  assert.ok(iron.recommendedSpecial.includes('Perls Prussian blue'));

  const outflow = deriveLiverBiopsy({
    pattern: 'Other',
    otherDx: 'Venous outflow obstruction',
    outflowFeatures: ['Zone 3 sinusoidal dilatation', 'Sinusoidal congestion', 'Perivenular haemorrhage'],
  });
  assert.equal(outflow.funnelSteps.find((s) => s.id === 'other_dx').state, 'settled');

  const gran = deriveLiverBiopsy({
    pattern: 'Other',
    otherDx: 'Granulomatous hepatitis',
    granulomaType: 'Fibrin-ring',
    granulomaSite: 'Lobular',
  });
  assert.equal(gran.other.granulomaType, 'Fibrin-ring');
});

test('all 6 Matrix groups (>=18 cards), Funnel atlasTargets, schema patches, and canonical QMH stain names validate cleanly', () => {
  assert.equal(LIVER_MATRIX_GROUPS.length, 6);
  assert.deepEqual(
    LIVER_MATRIX_GROUPS.map((g) => g.id),
    ['hepatitic', 'biliary', 'steatotic', 'transplant', 'donor', 'other']
  );

  const allCards = buildLiverMatrixCards('all', {});
  assert.ok(allCards.length >= 18, `expected >=18 discriminator cards, got ${allCards.length}`);

  for (const card of allCards) {
    const hit = resolveAtlasTarget(card.atlasTarget, allRefs);
    assert.ok(
      hit && hit.count > 0 && typeof hit.groupIdx === 'number',
      `card "${card.entity}" atlasTarget ${JSON.stringify(card.atlasTarget)} failed to resolve`
    );
    assertValidSchemaPatch(card.choosePatch, `matrix card "${card.entity}"`);
    assert.ok(Array.isArray(card.criteria) && card.criteria.length >= 3, `card "${card.entity}" needs >=3 criteria`);
  }

  // Walk every pattern branch to verify Funnel step atlasTargets, quickPills, and holdAction stain names
  const branchSamples = [
    { pattern: 'Hepatitic', hepDx: 'Autoimmune hepatitis', gradeSystem: 'Ishak modified HAI' },
    { pattern: 'Biliary', bilDx: 'Primary biliary cholangitis', bilFeatures: ['Bile duct loss'] },
    { pattern: 'Biliary', bilDx: 'Drug-induced liver injury', diliCholPattern: 'Acute (bland) cholestasis' },
    { pattern: 'Steatotic', steatosisPct: '40', safReport: true },
    { pattern: 'Transplant', txFeatures: ['Central perivenulitis', 'Bile duct loss', 'Viral inclusions'] },
    { pattern: 'Donor (time zero)', dnOther: ['Alpha-1 antitrypsin globules'], dnDonor: 'Living' },
    { pattern: 'Other', otherDx: 'Granulomatous hepatitis' },
    { pattern: 'Other', otherDx: 'Iron overload', ironSite: 'Kupffer cells and macrophages' },
    { pattern: 'Other', otherDx: 'Venous outflow obstruction' },
    { pattern: 'No significant abnormality' },
  ];

  for (const sample of branchSamples) {
    const view = buildLiverAlgoView(sample);
    for (const st of view.funnelSteps) {
      if (st.atlasTarget) {
        const hit = resolveAtlasTarget(st.atlasTarget, allRefs);
        assert.ok(
          hit && hit.count > 0 && typeof hit.groupIdx === 'number',
          `step "${st.id}" (${sample.pattern}) atlasTarget ${JSON.stringify(st.atlasTarget)} failed to resolve`
        );
      }
      for (const qp of st.quickPills || []) {
        assertValidSchemaPatch(qp.patch, `step "${st.id}" pill "${qp.label}"`);
      }
    }
    for (const sp of view.footer.holdAction.recommendedSpecial) {
      assert.ok(CANONICAL_SPECIAL_NAMES.has(sp), `non-canonical special stain "${sp}"`);
    }
    for (const ihc of view.footer.holdAction.recommendedIhc) {
      assert.ok(CANONICAL_QMH_IHC_NAMES.has(ihc), `non-canonical QMH IHC stain "${ihc}"`);
    }
  }
});

test('Layout-B renderLiverAlgoDrawer renders Funnel, Matrix, View plates (N) -> links, quickPills, and Queue Hold in JSDOM', () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="drawer"></div></body></html>');
  const doc = dom.window.document;
  const el = (tag, attrs = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [k, val] of Object.entries(attrs)) {
      if (k === 'class') node.className = val;
      else if (k === 'text') node.textContent = val;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), val);
      else if (val !== undefined && val !== null && val !== false) node.setAttribute(k, val === true ? '' : val);
    }
    for (const ch of children.flat()) {
      if (ch !== null && ch !== undefined && ch !== false) {
        node.append(typeof ch === 'string' ? doc.createTextNode(ch) : ch);
      }
    }
    return node;
  };

  const cs = createCase(schema, 1);
  const part = cs.parts[0];
  part.values = {
    ...part.values,
    specimenName: 'random',
    cores: '2',
    coreLength: '24',
    portalTracts: '14',
    pattern: 'Hepatitic',
    hepDx: 'Chronic hepatitis',
    portalInfl: 'Moderate',
    infiltrate: 'Plasma cell-rich',
    interface: 'Moderate',
    lobular: 'Mild',
  };

  const drawerState = { tab: 'funnel', fromTab: 'funnel', matrixGroup: '' };
  let openedAtlas = null;
  let queuedHold = null;
  let selectedGroup = null;
  let chosenCard = null;
  const container = doc.getElementById('drawer');

  const rerender = () => renderLiverAlgoDrawer(container, {
    el,
    part,
    schema,
    allRefs,
    drawerState,
    onSelectTab: (nextTab) => { drawerState.tab = nextTab; rerender(); },
    onOpenAtlasTarget: (hit, from) => { openedAtlas = { hit, from }; },
    onSelectMatrixGroup: (grpId) => {
      selectedGroup = grpId;
      drawerState.matrixGroup = grpId;
      rerender();
    },
    onSetField: (fid, val) => {
      part.values[fid] = val;
      rerender();
    },
    onApplyPatch: (patch) => {
      Object.assign(part.values, patch);
      rerender();
    },
    onChooseMatrixCard: (card) => {
      chosenCard = card;
      Object.assign(part.values, card.choosePatch);
      rerender();
    },
    onClearOverrides: (clearPatch) => {
      if (clearPatch) Object.assign(part.values, clearPatch);
      rerender();
    },
    onQueueHold: (hold, rawD) => {
      queuedHold = { hold, rawD };
    },
  });

  rerender();

  // Funnel tab renders all 5 Hepatitic gates + View plates (N) -> buttons + Queue Hold button
  assert.equal(container.querySelectorAll('.cns-step-card').length, 5);
  const plateBtn = container.querySelector('.cns-plate-pill');
  assert.ok(plateBtn, 'expected View plates (N) -> pill button');
  plateBtn.click();
  assert.equal(openedAtlas.from, 'funnel');
  assert.ok(openedAtlas.hit.count > 0);

  // Click 1-click "Apply IAIHG 2022: Likely AIH" quickPill
  const applyAihBtn = container.querySelector('[data-quick-pill="apply-iaihg-2022"]');
  assert.ok(applyAihBtn, 'expected Apply IAIHG 2022 quickPill button in DOM');
  applyAihBtn.click();
  assert.equal(part.values.hepDx, 'Autoimmune hepatitis');
  assert.equal(part.values.aihCategory, 'Likely AIH');

  // Click Queue Hold in sticky footer -> queues unrecorded core medical liver stains
  const holdBtn = container.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn, 'expected Queue Hold button in sticky footer');
  holdBtn.click();
  assert.ok(queuedHold.hold.recommendedSpecial.includes('Reticulin'));
  assert.ok(queuedHold.hold.recommendedSpecial.includes('Masson trichrome'));
  assert.ok(queuedHold.hold.recommendedSpecial.includes('PAS-D'));
  assert.ok(queuedHold.hold.recommendedSpecial.includes('Perls Prussian blue'));

  // Switch to Matrix tab, switch group to Biliary, and click Choose entity on PBC
  drawerState.tab = 'matrix';
  rerender();
  assert.equal(container.querySelectorAll('[data-matrix-family]').length, 6);

  const bilPill = container.querySelector('[data-matrix-family="biliary"]');
  assert.ok(bilPill);
  bilPill.click();
  assert.equal(selectedGroup, 'biliary');
  assert.equal(container.querySelectorAll('.cns-matrix-card').length, 4);

  const pbcChooseBtn = container.querySelector('[data-entity="Primary biliary cholangitis (PBC)"] .cns-choose-entity');
  assert.ok(pbcChooseBtn);
  pbcChooseBtn.click();
  assert.equal(chosenCard.id, 'bil_pbc');
  assert.equal(part.values.pattern, 'Biliary');
  assert.equal(part.values.bilDx, 'Primary biliary cholangitis');
  assert.equal(part.values.stageSystem, '');

  // Confirm generated report from patched caseState runs cleanly with British house prose
  const out = generate(schema, liverTpl.generator, cs);
  assert.match(out.diagnosis, /PRIMARY BILIARY CHOLANGITIS/);
});
