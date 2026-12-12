import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { loadAll } from '../src/registry.js';
import { createCase, generate, isVisible } from '../src/engine.js';
import { HOSPITAL_DIAGNOSTIC_STAINS } from '../src/ihcinventory.js';
import { COMMON_SPECIAL_STAINS } from '../src/holdstains.js';
import {
  RENAL_MATRIX_GROUPS,
  deriveOxfordFromCounts,
  classifyBanffAllograft,
  deriveRenalBiopsy,
  buildRenalAlgoView,
  renderRenalAlgoDrawer,
  resolveAtlasTarget,
} from '../src/renalalgo.js';

const registry = await loadAll();
const renalTpl = registry.renal_biopsy;
const { schema, generator } = renalTpl;

function run(overrides = {}, options = {}) {
  const c = createCase(schema, 1);
  c.options = { ...c.options, ...options };
  c.parts[0].values = { ...c.parts[0].values, ...overrides };
  return generate(schema, generator, c);
}

const fieldById = (id) => schema.fields.find((f) => f.id === id);

test('src/renalalgo.js is a pure zero-DOM module and schemas/renal_biopsy.json uses the 6 progressive Findings-First groups', () => {
  const algoSrc = fs.readFileSync(new URL('../src/renalalgo.js', import.meta.url), 'utf8');
  assert.doesNotMatch(algoSrc, /\b(?:document|window)\b/, 'src/renalalgo.js must have zero global document/window references');

  const seenGroups = [];
  for (const f of schema.fields) {
    if (!seenGroups.includes(f.group)) seenGroups.push(f.group);
  }
  assert.deepEqual(seenGroups, [
    'Specimen & Adequacy',
    'Light Microscopy Compartments',
    'Immunofluorescence (IF & C4d)',
    'Electron Microscopy (EM)',
    'Banff Allograft Lesion Scores',
    'Diagnosis & Classification',
  ]);

  // Preserve primaryDx default and verify every validate() check names a real schema field
  assert.equal(fieldById('primaryDx').default, 'IgA nephropathy');
  const schemaFieldIds = new Set(schema.fields.map((f) => f.id));
  const genSrc = fs.readFileSync(new URL('../generators/renal_biopsy.js', import.meta.url), 'utf8');
  const checkFields = [...genSrc.matchAll(/(?:err|warn|info)\([^\n]*?,\s*'([A-Za-z0-9_]+)'\)/g)].map((m) => m[1]);
  assert.ok(checkFields.length >= 10);
  for (const fid of checkFields) {
    assert.ok(schemaFieldIds.has(fid), `validate() check references unknown field "${fid}"`);
  }

  // Verify progressive showIf visibility on EM, Banff, RPS Diabetic and MN extended antigen fields
  assert.equal(isVisible(fieldById('emFootProcess'), { emStatus: '' }), true);
  assert.equal(isVisible(fieldById('emFootProcess'), { emStatus: 'Reported' }), true);
  assert.equal(isVisible(fieldById('emFootProcess'), { emStatus: 'Pending' }), false);
  assert.equal(isVisible(fieldById('emFootProcess'), { emStatus: 'Not performed' }), false);

  assert.equal(isVisible(fieldById('banff_t'), { biopsyContext: 'Native kidney biopsy' }), false);
  assert.equal(isVisible(fieldById('banff_t'), { biopsyContext: 'Transplant allograft kidney biopsy (Banff)' }), true);
  assert.equal(isVisible(fieldById('rpsDiabeticClass'), { primaryDx: 'Diabetic nephropathy (RPS)' }), true);
  assert.equal(isVisible(fieldById('rpsDiabeticClass'), { primaryDx: 'IgA nephropathy' }), false);
  assert.equal(isVisible(fieldById('mnAntigen'), { primaryDx: 'Membranous nephropathy (PLA2R-associated / secondary)' }), true);
  assert.equal(isVisible(fieldById('mnAntigen'), { primaryDx: 'IgA nephropathy' }), false);
});

test('Findings-First structured LM, IF, EM & Banff fields auto-compose clean British released-report prose without textbook cut-offs', () => {
  const auto = run({
    biopsyContext: 'Native kidney biopsy',
    glomTotal: '16',
    glomGlobalScl: '2',
    glomSegScl: '1',
    glomCrescents: '2',
    glomNecrosis: '1',
    iftaPct: '15',
    lmPattern: 'Mesangial proliferative',
    tubularFindings: ['Erythrocyte casts', 'Acute tubular epithelial injury / simplification'],
    vascularFindings: ['Arteriolar hyalinosis (afferent / efferent)'],
    congoRed: 'Negative',
    ifGlomCount: '5',
    ifPattern: 'Mesangial IgA-dominant / co-dominant (granular)',
    ifIgA: '3+',
    ifC3: '2+',
    ifKappa: '1+',
    ifLambda: '2+',
    ifIgG: 'Negative',
    ifIgM: 'Negative',
    ifC1q: 'Negative',
    emStatus: 'Reported',
    emGbm: 'Normal thickness and trilaminar architecture',
    emFootProcess: 'Focal / segmental effacement',
    emDeposits: ['Mesangial / paramesangial electron-dense deposits'],
    primaryDx: 'IgA nephropathy',
    oxfordM: 'M1',
    oxfordE: 'E0',
    oxfordS: 'S1',
    oxfordT: 'T0',
    oxfordC: 'C1',
  });

  assert.match(auto.synoptic, /Glomeruli with fibrinoid necrosis \/ karyorrhexis: 1/);
  assert.match(auto.synoptic, /Sections contain 16 glomeruli \(2 globally sclerosed, 1 segmentally sclerosed, 2 with cellular or fibrocellular crescents and 1 with fibrinoid necrosis or karyorrhexis\)/);
  assert.match(auto.synoptic, /intratubular erythrocyte casts/);
  assert.match(auto.synoptic, /Congo red special stain is negative for amyloid/);
  assert.match(auto.synoptic, /Immunofluorescence tissue contains 5 glomeruli/);
  assert.match(auto.synoptic, /IgA \(3\+\), C3 \(2\+\), kappa \(1\+\) and lambda \(2\+\)/);
  assert.match(auto.synoptic, /IgG, IgM and C1q are negative/);
  assert.match(auto.synoptic, /mesangial \/ paramesangial electron-dense deposits/i);

  // Manual textarea overrides win over auto-composition
  const overridden = run({
    lmPattern: 'Mesangial proliferative',
    lmSummary: 'Custom consultant light microscopy narrative',
    ifPattern: 'Negative / pauci-immune',
    ifSummary: 'Custom immunofluorescence narrative',
    emStatus: 'Pending',
    emSummary: 'Custom electron microscopy narrative',
  });
  assert.match(overridden.synoptic, /Custom consultant light microscopy narrative\./);
  assert.match(overridden.synoptic, /Custom immunofluorescence narrative\./);
  assert.match(overridden.synoptic, /Custom electron microscopy narrative\./);

  // EM Pending auto-sentence when emSummary is blank
  const emPending = run({ emStatus: 'Pending' });
  assert.match(emPending.synoptic, /Electron microscopy is pending and will be reported in a supplementary report\./);

  // RPS Diabetic Class IV strips "> 50% global sclerosis" threshold from released report prose, and MN antigen renders
  const dm4 = run({
    primaryDx: 'Diabetic nephropathy (RPS)',
    rpsDiabeticClass: 'RPS Class IV (advanced diabetic glomerulosclerosis, > 50% global sclerosis)',
  });
  assert.match(dm4.synoptic, /RPS Diabetic Nephropathy class: RPS Class IV \(advanced diabetic\s+glomerulosclerosis\)/);
  assert.match(dm4.diagnosis, /RPS Class IV \(advanced diabetic glomerulosclerosis\)/);
  assert.doesNotMatch(dm4.report, />\s*50%/);

  const mnNell1 = run({
    primaryDx: 'Membranous nephropathy (PLA2R-associated / secondary)',
    pla2r: 'Negative',
    mnAntigen: 'NELL1 positive',
  });
  assert.match(mnNell1.synoptic, /Extended membranous antigen IHC: NELL1 positive/);
  assert.match(mnNell1.diagnosis, /PLA2R negative[\s\S]*NELL1 positive/);

  // Auto-joined Banff lesion scores in canonical order
  const graft = run({
    biopsyContext: 'Transplant allograft kidney biopsy (Banff)',
    primaryDx: 'Allograft: Acute T-cell-mediated rejection (TCMR, Banff Category 4)',
    glomTotal: '14',
    arteriesCount: '3',
    banff_i: 'i2',
    banff_t: 't3',
    banff_v: 'v0',
    banff_g: 'g0',
    banff_ptc: 'ptc0',
    banff_c4d: 'C4d0',
    banff_cg: 'cg0',
    banff_ci: 'ci1',
    banff_ct: 'ct1',
    dsaStatus: 'DSA negative',
  });
  assert.match(graft.synoptic, /Banff lesion scores: i2 t3 v0 g0 ptc0 C4d0 cg0 ci1 ct1/);
  assert.match(graft.diagnosis, /Banff scores: i2 t3 v0 g0 ptc0 C4d0 cg0 ci1 ct1/);
  assert.match(graft.synoptic, /Donor-specific antibody \(DSA\) status: DSA negative/);

  // Released-report register sweep across all 28 primaryDx options
  for (const dxOpt of fieldById('primaryDx').options) {
    const res = run({
      primaryDx: dxOpt,
      primaryDxOther: 'Fibrillary glomerulonephritis (DNAJB9-positive)',
      ifPattern: 'C3-dominant (>= 2 intensities above immunoglobulins)',
      ifC4d: 'Diffuse > 50% PTC (C4d3)',
    });
    assert.doesNotMatch(res.report, />=|<=|<\s*50%|>\s*50%|<\s*10%|10-50%|Banff adequacy requires/, `no textbook threshold leaked for ${dxOpt}`);
    assert.doesNotMatch(res.report, /undefined|NaN|\[object/);
  }
});

test('deriveOxfordFromCounts & Native 5-Gate Funnel branch across IF, LM, EM and disease-specific scoring gates', () => {
  const ox = deriveOxfordFromCounts({
    glomTotal: '20',
    glomSegScl: '3',
    glomCrescents: '6',
    iftaPct: '32',
    oxfordT: 'T0',
    oxfordC: 'C1',
  });
  assert.equal(ox.oxfordAdequate, true);
  assert.equal(ox.derivedS, 'S1');
  assert.equal(ox.derivedT, 'T1');
  assert.equal(ox.derivedC, 'C2'); // 6/20 = 30% >= 25%
  assert.equal(ox.mismatchT, true);
  assert.equal(ox.mismatchC, true);
  assert.deepEqual(ox.syncPatch, { oxfordT: 'T1', oxfordC: 'C2' });

  // Anti-GBM branch
  const antiGbm = deriveRenalBiopsy({
    glomTotal: '12',
    glomCrescents: '8',
    ifPattern: 'Linear glomerular basement membrane (IgG)',
  });
  assert.equal(antiGbm.derivedDx, 'Anti-GBM glomerulonephritis');
  assert.equal(antiGbm.funnelSteps.length, 5);

  // Full-house Lupus nephritis: >= 90% global sclerosis suggests Class VI; >= 50% active lesions suggests Class IV
  const lupus6 = deriveRenalBiopsy({
    glomTotal: '10',
    glomGlobalScl: '9',
    ifPattern: 'Full-house mesangial and capillary-wall (IgG, IgA, IgM, C3, C1q)',
  });
  assert.equal(lupus6.derivedDx, 'Lupus nephritis (ISN/RPS)');
  assert.equal(lupus6.scoring.suggestedLupusClass, 'Class VI (advanced sclerosing)');

  const lupus4 = deriveRenalBiopsy({
    glomTotal: '12',
    glomCrescents: '5',
    glomNecrosis: '2',
    ifPattern: 'Full-house mesangial and capillary-wall (IgG, IgA, IgM, C3, C1q)',
  });
  assert.equal(lupus4.scoring.suggestedLupusClass, 'Class IV (diffuse)');

  // C3-dominant with exudative endocapillary proliferation + humps -> Post-infectious GN; with ribbon DDD -> C3G
  const pign = deriveRenalBiopsy({
    lmPattern: 'Endocapillary proliferative / exudative',
    ifPattern: 'C3-dominant (>= 2 intensities above immunoglobulins)',
    emStatus: 'Reported',
    emDeposits: ['Large subepithelial hump-like deposits'],
  });
  assert.equal(pign.derivedDx, 'Post-infectious / infection-related glomerulonephritis');

  const c3g = deriveRenalBiopsy({
    lmPattern: 'Membranoproliferative (lobular with GBM double contours)',
    ifPattern: 'C3-dominant (>= 2 intensities above immunoglobulins)',
    emStatus: 'Reported',
    emDeposits: ['Intramembranous ribbon-like dense transformation'],
  });
  assert.equal(c3g.derivedDx, 'C3 glomerulopathy (C3GN / dense deposit disease)');

  // Podocytopathy vs Thin GBM / Alport
  const mcd = deriveRenalBiopsy({
    lmPattern: 'Normocellular / minimal change',
    ifPattern: 'Negative / pauci-immune',
    emStatus: 'Reported',
    emFootProcess: 'Extensive / diffuse effacement',
    emDeposits: ['No electron-dense immune-type deposits'],
  });
  assert.equal(mcd.derivedDx, 'Minimal change disease');

  const alport = deriveRenalBiopsy({
    lmPattern: 'Normocellular / minimal change',
    ifPattern: 'Negative / pauci-immune',
    emStatus: 'Reported',
    emGbm: 'Irregular splitting and basket-weave lamination of lamina densa',
  });
  assert.equal(alport.derivedDx, 'Thin basement membrane lesion / Alport spectrum');

  // Paraprotein branches: Congo red+ -> Amyloid; fractured casts + kappa -> Cast nephropathy; kappa without casts/amyloid -> MIDD/PGNMID
  const amyloid = deriveRenalBiopsy({
    congoRed: 'Positive (apple-green birefringence under polarised light)',
    ifKappa: 'Negative',
    ifLambda: '3+',
  });
  assert.equal(amyloid.derivedDx, 'Renal amyloidosis (AL / AA)');

  const castNeph = deriveRenalBiopsy({
    tubularFindings: ['Fractured polychromatophilic casts with cellular reaction'],
    ifKappa: '3+',
    ifLambda: 'Negative',
  });
  assert.equal(castNeph.derivedDx, 'Light chain cast nephropathy / MGRS');

  const midd = deriveRenalBiopsy({
    congoRed: 'Negative',
    ifKappa: '3+',
    ifLambda: 'Negative',
    emStatus: 'Reported',
    emDeposits: ['Punctate powdery deposits along lamina rara interna / TBM'],
  });
  assert.equal(midd.derivedDx, 'Monoclonal immunoglobulin deposition disease / PGNMID (MGRS)');

  // Diabetic RPS Class III vs Class IV suggestion
  const dm3 = deriveRenalBiopsy({
    glomTotal: '15',
    glomGlobalScl: '3',
    lmPattern: 'Nodular glomerulosclerosis (Kimmelstiel-Wilson)',
  });
  assert.equal(dm3.derivedDx, 'Diabetic nephropathy (RPS)');
  assert.match(dm3.scoring.suggestedRpsClass, /^RPS Class III/);

  const dm4 = deriveRenalBiopsy({
    glomTotal: '12',
    glomGlobalScl: '8',
    lmPattern: 'Nodular glomerulosclerosis (Kimmelstiel-Wilson)',
  });
  assert.match(dm4.scoring.suggestedRpsClass, /^RPS Class IV/);
});

test('classifyBanffAllograft deterministically classifies Banff 2022 Adequacy, Active/Chronic Active AMR, TCMR Grades IA-III/Borderline/Chronic Active, BK & CNI', () => {
  // Adequacy tiers
  assert.match(classifyBanffAllograft({ glomTotal: '12', arteriesCount: '2' }).adequacy, /^Satisfactory/);
  assert.match(classifyBanffAllograft({ glomTotal: '8', arteriesCount: '1' }).adequacy, /^Minimal/);
  assert.match(classifyBanffAllograft({ glomTotal: '5', arteriesCount: '2' }).adequacy, /^Unsatisfactory/);

  // Active AMR vs Chronic active AMR
  const activeAmr = classifyBanffAllograft({
    banff_g: 'g2',
    banff_ptc: 'ptc1',
    banff_c4d: 'C4d2',
    banff_cg: 'cg0',
    dsaStatus: 'DSA positive',
  });
  assert.equal(activeAmr.mviSum, 3);
  assert.equal(activeAmr.amrCategory, 'Active AMR');
  assert.equal(activeAmr.derivedPrimaryDx, 'Allograft: Active antibody-mediated rejection (AMR, Banff Category 2)');

  const chronicActiveAmr = classifyBanffAllograft({
    banff_g: 'g1',
    banff_ptc: 'ptc2',
    banff_c4d: 'C4d0',
    banff_cg: 'cg1b',
    dsaStatus: 'DSA positive',
  });
  assert.equal(chronicActiveAmr.amrCategory, 'Chronic active AMR');
  assert.equal(chronicActiveAmr.derivedPrimaryDx, 'Allograft: Chronic active antibody-mediated rejection (Banff Category 2)');

  // All deterministic Banff 2022 TCMR grades
  assert.equal(classifyBanffAllograft({ banff_i: 'i1', banff_t: 't2', banff_v: 'v0' }).tcmrGrade, 'Borderline suspicious for acute TCMR');
  assert.equal(classifyBanffAllograft({ banff_i: 'i2', banff_t: 't1', banff_v: 'v0' }).tcmrGrade, 'Borderline suspicious for acute TCMR');
  assert.equal(classifyBanffAllograft({ banff_i: 'i2', banff_t: 't2', banff_v: 'v0' }).tcmrGrade, 'Acute TCMR Grade IA');
  assert.equal(classifyBanffAllograft({ banff_i: 'i3', banff_t: 't3', banff_v: 'v0' }).tcmrGrade, 'Acute TCMR Grade IB');
  assert.equal(classifyBanffAllograft({ banff_i: 'i1', banff_t: 't1', banff_v: 'v1' }).tcmrGrade, 'Acute TCMR Grade IIA');
  assert.equal(classifyBanffAllograft({ banff_v: 'v2' }).tcmrGrade, 'Acute TCMR Grade IIB');
  assert.equal(classifyBanffAllograft({ banff_v: 'v3' }).tcmrGrade, 'Acute TCMR Grade III');

  const caTcmr = classifyBanffAllograft({
    banff_i: 'i1',
    banff_t: 't2',
    banff_v: 'v0',
    banff_ti: 'ti2',
    banff_iifta: 'i-IFTA2',
  });
  assert.equal(caTcmr.chronicActiveTcmr, true);
  assert.equal(caTcmr.derivedPrimaryDx, 'Allograft: Chronic active T-cell-mediated rejection (Banff Category 4)');

  // BK polyomavirus, CNI toxicity, and Category 1 No evidence of rejection
  assert.equal(
    classifyBanffAllograft({ sv40Ihc: 'Positive (nuclear staining in tubular epithelium)', banff_pvl: 'pvl2' }).derivedPrimaryDx,
    'Allograft: Polyomavirus (BK) nephropathy'
  );
  assert.equal(
    classifyBanffAllograft({ banff_ah: 'ah3', tubularFindings: ['Isometric proximal tubular cytoplasmic vacuolation'] }).derivedPrimaryDx,
    'Allograft: Calcineurin inhibitor (CNI) nephrotoxicity'
  );
  assert.equal(
    classifyBanffAllograft({ banff_i: 'i0', banff_t: 't0', banff_v: 'v0', banff_g: 'g0', banff_ptc: 'ptc0', banff_c4d: 'C4d0', banff_cg: 'cg0' }).derivedPrimaryDx,
    'Allograft: No evidence of rejection (Banff Category 1)'
  );
});

test('validate() Checks catch Oxford T/C mismatches, Anti-GBM urgency, light-chain restriction discordance, and Banff category conflicts', () => {
  // Oxford T & C mismatches
  const oxMismatch = run({
    primaryDx: 'IgA nephropathy',
    glomTotal: '16',
    glomCrescents: '5', // 31.25% -> C2
    iftaPct: '40', // 26-50% -> T1
    oxfordM: 'M1',
    oxfordE: 'E0',
    oxfordS: 'S1',
    oxfordT: 'T0',
    oxfordC: 'C1',
  });
  assert.ok(oxMismatch.issues.some((i) => i.level === 'warn' && i.field === 'oxfordT' && /Oxford T mismatch/i.test(i.message)));
  assert.ok(oxMismatch.issues.some((i) => i.level === 'warn' && i.field === 'oxfordC' && /Oxford C mismatch/i.test(i.message)));

  // Anti-GBM urgent communication warning (Checks only, never report prose)
  const antiGbm = run({ primaryDx: 'Anti-GBM glomerulonephritis', glomTotal: '12' });
  assert.ok(antiGbm.issues.some((i) => i.level === 'warn' && /urgent clinical communication/i.test(i.message)));
  assert.doesNotMatch(antiGbm.report, /urgent clinical communication/i);

  // Light-chain restriction discordance warning when IgAN chosen, cleared when MGRS chosen
  const lcWarn = run({
    primaryDx: 'IgA nephropathy',
    glomTotal: '12',
    oxfordM: 'M1',
    ifKappa: '3+',
    ifLambda: 'Negative',
  });
  assert.ok(lcWarn.issues.some((i) => i.level === 'warn' && i.field === 'ifKappa' && /Light-chain restriction/i.test(i.message)));

  const lcMgrsOk = run({
    primaryDx: 'Monoclonal immunoglobulin deposition disease / PGNMID (MGRS)',
    glomTotal: '12',
    ifKappa: '3+',
    ifLambda: 'Negative',
  });
  assert.equal(lcMgrsOk.issues.some((i) => /Light-chain restriction/i.test(i.message)), false);

  // Banff discordance warnings
  const cat1WithTcmr = run({
    biopsyContext: 'Transplant allograft kidney biopsy (Banff)',
    primaryDx: 'Allograft: No evidence of rejection (Banff Category 1)',
    glomTotal: '12',
    arteriesCount: '2',
    banff_i: 'i2',
    banff_t: 't2',
    banff_v: 'v0',
  });
  assert.ok(cat1WithTcmr.issues.some((i) => i.level === 'warn' && /Banff discordance/i.test(i.message)));

  const activeAmrWithCg = run({
    biopsyContext: 'Transplant allograft kidney biopsy (Banff)',
    primaryDx: 'Allograft: Active antibody-mediated rejection (AMR, Banff Category 2)',
    glomTotal: '12',
    arteriesCount: '2',
    banff_g: 'g2',
    banff_ptc: 'ptc2',
    banff_c4d: 'C4d2',
    banff_cg: 'cg2',
  });
  assert.ok(activeAmrWithCg.issues.some((i) => i.level === 'warn' && i.field === 'banff_cg' && /Chronic active AMR/i.test(i.message)));
});

test('5-group RENAL_MATRIX_GROUPS (>= 18 entities), QMH stain grounding, and JSDOM renderRenalAlgoDrawer interactions work end-to-end', () => {
  assert.deepEqual(RENAL_MATRIX_GROUPS.map((g) => g.id), [
    'nephritic_ic',
    'nephrotic_podo',
    'crescentic_vasc',
    'paraprotein_ti',
    'allograft',
  ]);
  const allEntities = RENAL_MATRIX_GROUPS.flatMap((g) => g.entities);
  assert.ok(allEntities.length >= 18, `expected >= 18 entities across 5 matrix groups, got ${allEntities.length}`);
  const validDxOpts = new Set(fieldById('primaryDx').options);
  for (const ent of allEntities) {
    assert.ok(validDxOpts.has(ent), `matrix entity "${ent}" is a valid primaryDx option`);
  }

  // QMH stain grounding check on unrecorded native and allograft biopsies
  const qmhIhcNames = new Set(HOSPITAL_DIAGNOSTIC_STAINS.map((s) => s.displayName));
  const qmhSpecialNames = new Set(COMMON_SPECIAL_STAINS.map((s) => s.name));
  for (const ctxMode of ['Native kidney biopsy', 'Transplant allograft kidney biopsy (Banff)']) {
    const d = deriveRenalBiopsy({ biopsyContext: ctxMode, primaryDx: 'Membranous nephropathy (PLA2R-associated / secondary)' });
    for (const st of d.recommendedIhc) assert.ok(qmhIhcNames.has(st), `recommended IHC "${st}" exists in QMH inventory`);
    for (const sp of d.recommendedSpecial) assert.ok(qmhSpecialNames.has(sp), `recommended special stain "${sp}" exists in QMH special stains`);
    assert.ok(d.extraReasons.includes('Electron microscopy'));
  }

  // JSDOM drawer test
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

  const allRefs = schema.fields
    .filter((f) => f.reference)
    .map((f) => ({
      field: f,
      label: f.label || f.id,
      ref: f.reference,
      photoCount: (f.reference.groups || []).reduce((n, g) => n + (g.images?.length || 0), 0),
    }));

  // Verify resolveAtlasTarget finds renal_biopsy galleries
  const hitBanff = resolveAtlasTarget({ fieldId: 'banffScores', groupHeading: 'Antibody-mediated rejection (g, ptc, C4d, cg)' }, allRefs);
  assert.ok(hitBanff && hitBanff.count === 3);

  const part = {
    label: 'A',
    values: {
      biopsyContext: 'Native kidney biopsy',
      glomTotal: '16',
      glomCrescents: '2', // 12.5% -> C1
      iftaPct: '30', // -> T1
      primaryDx: 'IgA nephropathy',
    },
  };
  const drawerState = { tab: 'funnel', fromTab: 'funnel', matrixGroup: '' };
  let lastPatch = null;
  let openedAtlas = null;
  let queuedHold = null;
  let chosenCard = null;

  const container = doc.getElementById('drawer');
  const rerender = () => renderRenalAlgoDrawer(container, {
    el,
    part,
    schema,
    allRefs,
    drawerState,
    onApplyPatch: (patch) => {
      lastPatch = patch;
      Object.assign(part.values, patch);
    },
    onOpenAtlasTarget: (t, from) => { openedAtlas = { t, from }; },
    onSelectMatrixGroup: (gid) => { drawerState.matrixGroup = gid; },
    onChooseMatrixCard: (card) => {
      chosenCard = card;
      Object.assign(part.values, card.choosePatch);
    },
    onQueueHold: (hold, rawD) => { queuedHold = { hold, rawD }; },
  });

  rerender();
  assert.equal(container.querySelectorAll('.cns-step-card').length, 5, 'Native funnel renders 5 progressive gates');

  // Click Queue Hold button while LM/IF/EM are still pending
  const holdBtn = container.querySelector('#btn-cns-queue-hold');
  assert.ok(holdBtn, 'expected Queue Hold button when special stains / IF / EM are pending');
  holdBtn.click();
  assert.ok(queuedHold.hold.recommendedSpecial.includes('PAS'));
  assert.ok(queuedHold.hold.recommendedIhc.includes('IgA'));
  assert.deepEqual(queuedHold.hold.patchOnHold, { emStatus: 'Pending' });

  // Click Sync Oxford T & C quickPill
  const syncBtn = container.querySelector('[data-quick-pill="sync-oxford-tc"]');
  assert.ok(syncBtn, 'expected Sync Oxford T & C quickPill');
  syncBtn.click();
  assert.equal(lastPatch.oxfordT, 'T1');
  assert.equal(lastPatch.oxfordC, 'C1');

  // Click View plates (N) -> on Funnel step
  const plateBtn = container.querySelector('.cns-plate-pill');
  assert.ok(plateBtn);
  plateBtn.click();
  assert.equal(openedAtlas.from, 'funnel');
  assert.ok(openedAtlas.t.count > 0);

  // Switch to Matrix tab, switch group pill to crescentic_vasc, and choose Anti-GBM
  drawerState.tab = 'matrix';
  rerender();
  const grpBtn = container.querySelector('[data-matrix-family="crescentic_vasc"]');
  assert.ok(grpBtn);
  grpBtn.click();
  rerender();
  const antiGbmCard = container.querySelector('[data-entity="Anti-GBM glomerulonephritis"] .cns-choose-entity');
  assert.ok(antiGbmCard);
  antiGbmCard.click();
  assert.equal(chosenCard.entity, 'Anti-GBM glomerulonephritis');
  assert.equal(part.values.primaryDx, 'Anti-GBM glomerulonephritis');

  // Switch to Allograft context and test 4-gate Banff Funnel + Apply derived Banff Dx quickPill
  part.values = {
    biopsyContext: 'Transplant allograft kidney biopsy (Banff)',
    glomTotal: '14',
    arteriesCount: '2',
    banff_i: 'i2',
    banff_t: 't2',
    banff_v: 'v1',
    primaryDx: 'Allograft: No evidence of rejection (Banff Category 1)',
  };
  drawerState.tab = 'funnel';
  const allograftView = buildRenalAlgoView(part.values, drawerState);
  assert.equal(allograftView.badge, 'Banff 2022 Algorithm');
  assert.equal(allograftView.footer.hasOverride, true);
  rerender();
  assert.equal(container.querySelectorAll('.cns-step-card').length, 4, 'Banff Allograft funnel renders 4 gates');
  const applyBanffBtn = container.querySelector('[data-quick-pill="apply-banff-dx"]');
  assert.ok(applyBanffBtn, 'expected Apply derived Banff Dx quickPill');
  applyBanffBtn.click();
  assert.equal(part.values.primaryDx, 'Allograft: Acute T-cell-mediated rejection (TCMR, Banff Category 4)');
});
