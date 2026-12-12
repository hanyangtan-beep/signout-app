import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { loadAll } from '../src/registry.js';
import { createCase } from '../src/engine.js';
import { computeReadiness } from '../src/readiness.js';
import {
  CORE_FAMILIES,
  SIGNOUT_PRELIM,
  deriveCnsTumour,
  getCompartment,
  cnsAlgoSupported,
} from '../src/cnsalgo.js';
import {
  resolveAtlasTarget,
  renderCnsAlgoDrawer,
} from '../src/cnsalgodrawer.js';

const registry = await loadAll();
const cnsTpl = registry.cns_tumour;

test('untouched new cns_tumour draft starts with neutral blank defaults and Drafting readiness band', () => {
  const cs = createCase(cnsTpl.schema);
  const v = cs.parts[0].values;
  assert.equal(v.dxFamily, '');
  assert.equal(v.site, '');
  assert.equal(v.mvp, 'Not identified');
  assert.equal(v.necrosis, 'Not identified');
  assert.deepEqual(v.features, []);

  const d = deriveCnsTumour(v);
  assert.equal(d.effectiveEntity, '');
  assert.ok(d.funnelSteps.some((s) => s.id === 'family' && s.state === 'next'));

  const r = computeReadiness({
    caseState: cs,
    schemas: [cnsTpl.schema],
    userEdited: false,
  });
  assert.equal(r.score, null);
  assert.equal(r.band, 'pending');
  assert.equal(r.label, 'Drafting');
});

test('deriveCnsTumour covers all 9 WHO CNS5 neuroepithelial families and cIMPACT-NOW / AOSNP-ADAPTR gates', () => {
  assert.equal(CORE_FAMILIES.length, 9);
  assert.equal(cnsAlgoSupported(cnsTpl.schema), true);
  assert.equal(getCompartment('Thalamus'), 'Midline');
  assert.equal(getCompartment('Fourth ventricle'), 'Posterior fossa');
  assert.equal(getCompartment('Cauda equina'), 'Spinal');
  assert.equal(getCompartment('Frontal lobe'), 'Supratentorial');

  // 1. Adult IDH-mutant astrocytoma settled via ATRX loss without 1p/19q FISH (cIMPACT-NOW Update 2)
  const astroG2 = deriveCnsTumour({
    dxFamily: 'Adult-type diffuse gliomas',
    site: 'Frontal lobe',
    idh1R132H: 'Positive',
    atrx: 'Loss of nuclear expression',
    cdkn2a: 'No homozygous deletion detected',
    mitoses: '1',
  });
  assert.equal(astroG2.effectiveEntity, 'Astrocytoma, IDH-mutant');
  assert.equal(astroG2.effectiveGradeNum, 2);
  assert.equal(astroG2.nextTest, '');

  // Molecular Grade 4 via CDKN2A/B homozygous deletion without necrosis/MVP (cIMPACT-NOW Update 9)
  const astroG4 = deriveCnsTumour({
    dxFamily: 'Adult-type diffuse gliomas',
    site: 'Temporal lobe',
    idh1R132H: 'Positive',
    atrx: 'Loss of nuclear expression',
    cdkn2a: 'Homozygous deletion detected',
    mitoses: '2',
  });
  assert.equal(astroG4.effectiveEntity, 'Astrocytoma, IDH-mutant');
  assert.equal(astroG4.effectiveGradeNum, 4);

  // Oligodendroglioma (IDH-mutant + 1p/19q codeleted)
  const oligoG3 = deriveCnsTumour({
    dxFamily: 'Adult-type diffuse gliomas',
    site: 'Frontal lobe',
    idh1R132H: 'Positive',
    atrx: 'Intact nuclear expression',
    codel: '1p/19q codeletion detected',
    mvp: 'Present',
  });
  assert.equal(oligoG3.effectiveEntity, 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted');
  assert.equal(oligoG3.effectiveGradeNum, 3);

  // Adult IDH-wildtype <55 yrs triggers IDH1/2 sequencing recommendation before finalising GBM
  const youngWt = deriveCnsTumour({
    dxFamily: 'Adult-type diffuse gliomas',
    site: 'Parietal lobe',
    patientAge: '42',
    idh1R132H: 'Negative',
    mvp: 'Present',
  });
  assert.ok(/IDH1\/IDH2 sequencing/i.test(youngWt.nextTest));
  assert.ok(youngWt.recommendedMol.some((m) => /IDH1\/2/i.test(m)));

  // Molecular GBM >=55 yrs via TERT promoter mutation (cIMPACT-NOW Update 3)
  const molGbm = deriveCnsTumour({
    dxFamily: 'Adult-type diffuse gliomas',
    site: 'Temporal lobe',
    patientAge: '66',
    idh1R132H: 'Negative',
    tert: 'Mutation detected (specify)',
    tertDetail: 'C228T',
  });
  assert.equal(molGbm.effectiveEntity, 'Glioblastoma, IDH-wildtype');
  assert.equal(molGbm.effectiveGradeNum, 4);

  // 2. Paediatric diffuse HGG: Midline H3 K27-altered vs Hemispheric H3 G34-mutant
  const dmg = deriveCnsTumour({
    dxFamily: 'Paediatric-type diffuse high-grade gliomas',
    site: 'Brainstem',
    h3k27m: 'Positive',
    h3k27me3: 'Loss of nuclear expression',
  });
  assert.equal(dmg.effectiveEntity, 'Diffuse midline glioma, H3 K27-altered');
  assert.equal(dmg.effectiveGradeNum, 4);

  const dhg = deriveCnsTumour({
    dxFamily: 'Paediatric-type diffuse high-grade gliomas',
    site: 'Parietal lobe',
    h3g34w: 'Positive',
  });
  assert.equal(dhg.effectiveEntity, 'Diffuse hemispheric glioma, H3 G34-mutant');
  assert.equal(dhg.effectiveGradeNum, 4);

  // 3. Paediatric diffuse LGG: PLNTY via extravascular CD34 + BRAF V600E
  const plnty = deriveCnsTumour({
    dxFamily: 'Paediatric-type diffuse low-grade gliomas',
    site: 'Temporal lobe',
    cd34Ihc: 'Extravascular ramified / diffuse positive',
    brafV600eIhc: 'Positive',
  });
  assert.equal(plnty.effectiveEntity, 'Polymorphous low-grade neuroepithelial tumour of the young');
  assert.equal(plnty.effectiveGradeNum, 1);

  // 4. Circumscribed astrocytic: Pilocytic vs PXA Grade 3 vs HGAP
  const pxa3 = deriveCnsTumour({
    dxFamily: 'Circumscribed astrocytic gliomas',
    pattern: 'Pleomorphic xanthoastrocytic (pleomorphic, lipidised & EGBs)',
    brafV600eIhc: 'Positive',
    cdkn2a: 'Homozygous deletion detected',
    mitoses: '6',
  });
  assert.equal(pxa3.effectiveEntity, 'Pleomorphic xanthoastrocytoma');
  assert.equal(pxa3.effectiveGradeNum, 3);

  const hgap = deriveCnsTumour({
    dxFamily: 'Circumscribed astrocytic gliomas',
    atrx: 'Loss of nuclear expression',
    cdkn2a: 'Homozygous deletion detected',
  });
  assert.equal(hgap.effectiveEntity, 'High-grade astrocytoma with piloid features');
  assert.equal(hgap.effectiveGradeNum, 3);

  // 5. Glioneuronal: Ganglioglioma vs Central neurocytoma
  const cNeuro = deriveCnsTumour({
    dxFamily: 'Glioneuronal and neuronal tumours',
    site: 'Lateral ventricle',
    synaptophysinIhc: 'Positive',
    neunIhc: 'Positive',
  });
  assert.equal(cNeuro.effectiveEntity, 'Central neurocytoma');
  assert.equal(cNeuro.effectiveGradeNum, 2);

  // 6. Ependymal: Supratentorial ZFTA, Posterior fossa PFA, Cauda equina Myxopapillary (WHO CNS5 Grade 2), Spinal MYCN
  const epZfta = deriveCnsTumour({
    dxFamily: 'Ependymal tumours',
    site: 'Frontal lobe',
    zfta: 'ZFTA::RELA fusion detected',
  });
  assert.equal(epZfta.effectiveEntity, 'Supratentorial ependymoma, ZFTA fusion-positive');

  const epPfa = deriveCnsTumour({
    dxFamily: 'Ependymal tumours',
    site: 'Fourth ventricle',
    h3k27me3: 'Loss of nuclear expression',
  });
  assert.equal(epPfa.effectiveEntity, 'Posterior fossa ependymoma, group PFA');

  const myxo = deriveCnsTumour({
    dxFamily: 'Ependymal tumours',
    site: 'Cauda equina',
    pattern: 'Myxopapillary ependymal',
  });
  assert.equal(myxo.effectiveEntity, 'Myxopapillary ependymoma');
  assert.equal(myxo.effectiveGradeNum, 2);

  const spMycn = deriveCnsTumour({
    dxFamily: 'Ependymal tumours',
    site: 'Spinal cord',
    mycn: 'Amplified',
  });
  assert.equal(spMycn.effectiveEntity, 'Spinal ependymoma, MYCN-amplified');

  // 7. Choroid plexus: mitotic thresholds (<2 = G1, >=2 = G2, >=5/necrosis = G3)
  assert.equal(deriveCnsTumour({ dxFamily: 'Choroid plexus tumours', mitoses: '1' }).effectiveGradeNum, 1);
  assert.equal(deriveCnsTumour({ dxFamily: 'Choroid plexus tumours', mitoses: '3' }).effectiveEntity, 'Atypical choroid plexus papilloma');
  assert.equal(deriveCnsTumour({ dxFamily: 'Choroid plexus tumours', mitoses: '6' }).effectiveEntity, 'Choroid plexus carcinoma');

  // 8. Embryonal / Medulloblastoma: AT/RT INI1 loss vs WNT vs SHH TP53-mutant
  assert.equal(deriveCnsTumour({
    dxFamily: 'Embryonal tumours and medulloblastomas',
    ini1Ihc: 'Loss of nuclear expression',
  }).effectiveEntity, 'Atypical teratoid/rhabdoid tumour');

  assert.equal(deriveCnsTumour({
    dxFamily: 'Embryonal tumours and medulloblastomas',
    ini1Ihc: 'Retained nuclear expression',
    betaCateninIhc: 'Nuclear positive (WNT-activated)',
  }).effectiveEntity, 'Medulloblastoma, WNT-activated');

  assert.equal(deriveCnsTumour({
    dxFamily: 'Embryonal tumours and medulloblastomas',
    ini1Ihc: 'Retained nuclear expression',
    gab1Ihc: 'Positive',
    yap1Ihc: 'Positive',
    p53: 'Abnormal, overexpression in over 90% of nuclei',
  }).effectiveEntity, 'Medulloblastoma, SHH-activated and TP53-mutant');

  // 9. Pineal: Pineocytoma vs Pineoblastoma vs SMARCB1-mutant DMT
  assert.equal(deriveCnsTumour({ dxFamily: 'Pineal tumours', mitoses: '0' }).effectiveEntity, 'Pineocytoma');
  assert.equal(deriveCnsTumour({ dxFamily: 'Pineal tumours', mitoses: '12' }).effectiveEntity, 'Pineoblastoma');
  assert.equal(deriveCnsTumour({ dxFamily: 'Pineal tumours', ini1Ihc: 'Loss of nuclear expression' }).effectiveEntity, 'Desmoplastic myxoid tumour of the pineal region, SMARCB1-mutant');
});

test('Layout-B renderCnsAlgoDrawer renders Funnel, Matrix, View plates (N) -> links, and Queue Hold & Prelim cleanly', () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="drawer"></div></body></html>');
  const doc = dom.window.document;
  const el = (tag, attrs = {}, ...children) => {
    const node = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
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

  const allRefs = cnsTpl.schema.fields
    .filter((f) => f.reference)
    .map((f) => ({
      field: f,
      label: f.label || f.id,
      ref: f.reference,
      photoCount: (f.reference.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0),
    }));

  const hit = resolveAtlasTarget({ fieldId: 'dxAdult', groupHeading: 'Glioblastoma, IDH-wildtype (CNS WHO grade 4)' }, allRefs);
  assert.ok(hit && hit.count > 0 && typeof hit.groupIdx === 'number');

  const part = {
    label: 'A',
    values: {
      site: 'Frontal lobe',
      patientAge: '44',
      dxFamily: 'Adult-type diffuse gliomas',
      idh1R132H: 'Positive',
      atrx: 'Not performed',
      signoutStage: SIGNOUT_PRELIM,
    },
  };
  const drawerState = { tab: 'funnel', fromTab: 'funnel', matrixFamily: '' };
  let openedAtlas = null;
  let queuedHold = null;
  let chosenEntity = null;

  const container = doc.getElementById('drawer');
  renderCnsAlgoDrawer(container, {
    el,
    part,
    schema: cnsTpl.schema,
    allRefs,
    drawerState,
    onOpenAtlasTarget: (t, from) => { openedAtlas = { t, from }; },
    onQueueHoldAndPrelim: (d) => { queuedHold = d; },
    onChooseMatrixEntity: (card) => { chosenEntity = card.entity; },
  });

  // Funnel tab renders settled and next steps + View plates (N) -> button + Queue Hold & Prelim footer button
  assert.ok(container.querySelectorAll('.cns-step-card').length >= 3);
  const plateBtn = container.querySelector('.cns-plate-pill');
  assert.ok(plateBtn, 'expected View plates (N) -> pill button on Funnel step');
  plateBtn.click();
  assert.equal(openedAtlas.from, 'funnel');
  assert.ok(openedAtlas.t.count > 0);

  const holdBtn = container.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn, 'expected Queue Hold & Prelim button when ATRX/p53 IHC is pending');
  holdBtn.click();
  assert.ok(queuedHold.recommendedIhc.includes('ATRX'));

  // Switch to Matrix tab and click Choose entity
  drawerState.tab = 'matrix';
  renderCnsAlgoDrawer(container, {
    el,
    part,
    schema: cnsTpl.schema,
    allRefs,
    drawerState,
    onChooseMatrixEntity: (card) => { chosenEntity = card.entity; },
  });
  const matrixCards = container.querySelectorAll('.cns-matrix-card');
  assert.ok(matrixCards.length >= 4);
  container.querySelector('.cns-choose-entity').click();
  assert.ok(chosenEntity);
});
