// Regression and feature tests for the Clinical Quick-Wins & Bug-Fix Sweep:
// Track A — intake & generic-leak fixes (soft tissue reach, testicular/epididymal appendages,
//           digital gouty tophus, middle-ear ossicles, sinonasal biopsies & papillomas).
// Track B — stray hidden-parent fields (all 143 schemas), multi-part flag snippet part-scoping,
//           TURP <= -> ≤, and peritoneal nodule PSOGI + Atypical mesothelial proliferation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, defaultValues, generate, generateCase, isVisible, snippetsFor } from '../src/engine.js';
import { parseIntake, matchParts, presetValues } from '../src/intake.js';
import { loadAll, loadManifest } from '../src/registry.js';
import { OSSICLE } from '../generators/ear_cholesteatoma.js';
import {
  ATYPICAL_MESO,
  PSOGI,
  PSOGI_ACELLULAR,
  PSOGI_LOW,
  PSOGI_HIGH,
  PSOGI_SIGNET
} from '../generators/peritoneal_nodule.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const registry = await loadAll();
const manifest = await loadManifest();

const route = (line, history = '') => matchParts(parseIntake(line), history, manifest)[0];
const preset = (line, history = '') => {
  const parsed = parseIntake(line);
  const m = matchParts(parsed, history, manifest)[0];
  return presetValues(registry[m.templateId].schema, parsed.parts[0], m);
};

// ---------- Track A: Intake & Generic-Leak Fixes ----------

test('Track A1 — soft tissue reach: bare soft-tissue lines and biopsies land on soft_tissue_benign without stealing bare organ masses', () => {
  for (const line of [
    'Soft tissue, right thigh',
    'Soft tissue, left calf, biopsy',
    'Soft tissue, right thigh mass, core biopsy',
    'Soft tissue, left forearm, tru-cut biopsy',
    'Soft tissue, right back, punch biopsy',
    'Right buttock, lipoma'
  ]) {
    const m = route(line);
    assert.deepEqual([m.templateId, m.tier], ['soft_tissue_benign', 'confident'], line);
  }
  assert.equal(preset('Soft tissue, left calf, biopsy').procedure, 'Biopsy');
  assert.equal(preset('Soft tissue, right thigh mass, core biopsy').procedure, 'Biopsy');
  // Bare organ masses must not be stolen by soft_tissue_benign.
  for (const guard of ['Left breast mass', 'Right thyroid nodule', 'Liver mass']) {
    assert.notEqual(route(guard).templateId, 'soft_tissue_benign', guard);
  }
});

test('Track A2 — testicular and epididymal appendages route to testis_benign and never to ovarian_cyst; gynae appendages stay untouched', () => {
  for (const line of [
    'Testicular appendage(s), scrotal exploration',
    'Testicular appendage, excision',
    'Left epididymal appendage, excision',
    'Appendix testis, excision',
    'Hydatid of Morgagni'
  ]) {
    const m = route(line);
    assert.deepEqual([m.templateId, m.tier], ['testis_benign', 'confident'], line);
    assert.ok(!m.candidates.some((c) => c.id === 'ovarian_cyst'), `${line} must exclude ovarian_cyst`);
  }
  assert.equal(route('Uterus and appendages, TLHBSO').templateId, 'uterus_benign');
  assert.equal(route('Right ovarian cyst, cystectomy').templateId, 'ovarian_cyst');
});

test('Track A3 — gouty tophus of a digit routes to nail_digit; elbow tophus and non-gout finger excisions stay on soft_tissue_benign', () => {
  for (const line of [
    'Soft tissue, right big toe, gouty tophus, curettage',
    'Soft tissue, left index finger, tophus, excision',
    'Right thumb, gouty tophus, excision'
  ]) {
    const m = route(line);
    assert.deepEqual([m.templateId, m.tier], ['nail_digit', 'confident'], line);
    assert.equal(preset(line).diagnosis, 'Gouty tophus', line);
  }
  assert.equal(route('Soft tissue, right elbow, gouty tophus, excision').templateId, 'soft_tissue_benign');
  assert.equal(route('Soft tissue, right finger, excision').templateId, 'soft_tissue_benign');
});

test('Track A4 — middle-ear ossicles route to ear_cholesteatoma with dedicated Ossicle diagnosis and macro wording', () => {
  for (const line of [
    'Bone, right incus, excision',
    'Left malleus and incus',
    'Right stapes, stapedectomy',
    'Left ossicle, ossiculoplasty'
  ]) {
    const m = route(line);
    assert.deepEqual([m.templateId, m.tier], ['ear_cholesteatoma', 'confident'], line);
  }
  const p = preset('Bone, right incus, excision');
  assert.equal(p.side, 'Right');
  assert.equal(p.organ, 'MIDDLE EAR');
  assert.equal(p.diagnosis, OSSICLE);
  assert.equal(p.description, 'An ossicle / fragment of bone');

  const t = registry.ear_cholesteatoma;
  const c = createCase(t.schema, 1);
  c.parts[0].values = { ...c.parts[0].values, ...p, dimensions: '0.4 x 0.3 x 0.2', blocks: '1' };
  const out = generate(t.schema, t.generator, c);
  assert.equal(out.specimens, 'Middle ear, right incus, excision');
  assert.match(out.macro, /fragment of bony tissue labelled right incus, measuring 0\.4 x 0\.3 x 0\.2 cm/);
  assert.equal(out.blockKey, '(1) Ossicle, all embedded.');
  assert.match(out.microscopy, /mature lamellar bone of a middle-ear ossicle/);
  assert.match(out.microscopy, /There is no evidence of cholesteatoma or malignancy\./);
  assert.equal(out.diagnosis, 'MIDDLE EAR, right incus, excision - BENIGN OSSICLE, no evidence of cholesteatoma or malignancy');
});

test('Track A5 — sinonasal biopsies and papillomas route to nasal_polyps while external nose skin, NPC and sinonasal cancer keep their routes', () => {
  for (const line of [
    'Left nasal cavity, punch biopsy',
    'Right maxillary sinus, biopsy',
    'Right sphenoid sinus, biopsy',
    'Left middle meatus, curettings',
    'Nose, inverted papilloma, excision',
    'Nasal septum, biopsy'
  ]) {
    const m = route(line);
    assert.deepEqual([m.templateId, m.tier], ['nasal_polyps', 'confident'], line);
  }
  assert.deepEqual([route('Nose, left ala, BCC, excision').templateId, route('Nose, left ala, BCC, excision').tier], ['skin_excision', 'confident']);
  assert.equal(route('Post-nasal space, biopsy').templateId, 'nasopharyngeal_biopsy');
  assert.equal(route('Left maxillary sinus, squamous cell carcinoma, maxillectomy').templateId, 'sinonasal_carcinoma');
});

// ---------- Track B: Stray Fields, Flag Snippet Scoping, TURP, Peritoneal Nodule ----------

test('Track B6 — zero stray hidden-parent fields across all 143 schemas on default values', () => {
  const dir = path.join(root, 'schemas');
  const directFields = (rule) => {
    if (!rule) return [];
    if (Array.isArray(rule.all)) return rule.all.flatMap(directFields);
    if (Array.isArray(rule.any)) return [];
    return rule.field ? [rule.field] : [];
  };
  const allRefs = (rule) => {
    if (!rule) return [];
    if (Array.isArray(rule.all)) return rule.all.flatMap(allRefs);
    if (Array.isArray(rule.any)) return rule.any.flatMap(allRefs);
    return rule.field ? [rule.field] : [];
  };
  const strays = [];
  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith('.json') || file.startsWith('_')) continue;
    const s = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    if (!s.fields) continue;
    const byId = Object.fromEntries(s.fields.map((f) => [f.id, f]));
    const defs = defaultValues(s);
    for (const f of s.fields) {
      if (!f.showIf) continue;
      for (const pid of new Set(directFields(f.showIf))) {
        const p = byId[pid];
        if (!p || !p.showIf) continue;
        for (const ppId of new Set(allRefs(p.showIf))) {
          const pp = byId[ppId];
          if (!pp) continue;
          const vals = pp.type === 'checkbox' ? [true, false] : (pp.options || []);
          for (const v of vals) {
            const testVals = { ...defs, [ppId]: v };
            if (!isVisible(p, testVals) && isVisible(f, testVals)) {
              strays.push(`${s.id}: ${f.id} visible when ${pid} hidden (${ppId}=${JSON.stringify(v)})`);
              break;
            }
          }
        }
      }
    }
  }
  assert.deepEqual(strays, []);

  // Explicit regression checks on the three reported schemas
  const aorta = registry.aortic_valve_aorta.schema;
  const aortaDefs = defaultValues(aorta);
  for (const id of ['intimalTear', 'tearSize', 'falseLumen']) {
    const f = aorta.fields.find((x) => x.id === id);
    assert.equal(isVisible(f, { ...aortaDefs, specimenName: 'Aortic valve, resection', aortaDx: 'Aortic dissection' }), false, `aortic_valve_aorta.${id}`);
    assert.equal(isVisible(f, { ...aortaDefs, specimenName: 'Ascending aorta, resection', aortaDx: 'Aortic dissection' }), true, `aortic_valve_aorta.${id}`);
  }

  const gastric = registry.gastric_carcinoma.schema;
  const gastricDefs = defaultValues(gastric);
  const hmTrigger = 'Uninvolved by invasive carcinoma, involved by high-grade dysplasia (specify location)';
  const vmTrigger = 'Uninvolved (specify distance)';
  for (const id of ['hmMarginDetail', 'vmMarginMm']) {
    const f = gastric.fields.find((x) => x.id === id);
    assert.equal(isVisible(f, { ...gastricDefs, procedure: 'Total gastrectomy', hmMargin: hmTrigger, vmMargin: vmTrigger }), false, `gastric_carcinoma.${id}`);
    assert.equal(isVisible(f, { ...gastricDefs, procedure: 'Endoscopic resection', hmMargin: hmTrigger, vmMargin: vmTrigger }), true, `gastric_carcinoma.${id}`);
  }

  const cns = registry.cns_tumour.schema;
  const cnsDefs = defaultValues(cns);
  for (const id of ['h3seq', 'chr710', 'egfr', 'mgmt']) {
    const f = cns.fields.find((x) => x.id === id);
    assert.equal(isVisible(f, { ...cnsDefs, molStatus: 'Not performed' }), false, `cns_tumour.${id} hidden when molStatus=Not performed`);
    assert.equal(isVisible(f, { ...cnsDefs, molStatus: 'Reported', dxFamily: 'Ependymal tumours' }), false, `cns_tumour.${id} hidden for Ependymal tumours`);
    assert.equal(isVisible(f, { ...cnsDefs, molStatus: 'Reported', dxFamily: 'Adult-type diffuse gliomas' }), true, `cns_tumour.${id} visible for Adult-type diffuse gliomas`);
  }
});

test('Track B7 — flag-driven auto snippets scope to triggering part(s) while preserving multi-part aggregate flags', () => {
  // Per-part flag snippet: only Part A has beta-catenin adenoma in a 2-part liver_benign case.
  const liver = registry.liver_benign;
  const lc = createCase(liver.schema, 2);
  lc.parts[0].values = {
    ...lc.parts[0].values,
    lesionType: 'Hepatocellular adenoma',
    adenomaSubtype: 'β-catenin-activated – nuclear β-catenin, diffuse glutamine synthetase'
  };
  lc.parts[1].values = { ...lc.parts[1].values, lesionType: 'Focal nodular hyperplasia' };
  const lSnips = snippetsFor(registry, lc).filter((s) => s.id === 'liver_beta_catenin_adenoma');
  assert.equal(lSnips.length, 1);
  assert.equal(lSnips[0].active, true);
  assert.deepEqual(lSnips[0].matchedParts, ['A']);
  const lOut = generateCase(registry, lc);
  assert.match(lOut.comment, /\(part A\)/);
  assert.ok(!/parts A and B/.test(lOut.comment));

  // Aggregate multi-part flag: OLGA III/IV across Antrum (A) + Body (B) in gastric_biopsy.
  const gastric = registry.gastric_biopsy;
  const gc = createCase(gastric.schema, 2);
  gc.parts[0].values = { ...gc.parts[0].values, biopsySite: 'Antrum, greater curvature', atrophy: 'Marked', imDegree: 'Marked' };
  gc.parts[1].values = { ...gc.parts[1].values, biopsySite: 'Body, greater curvature', atrophy: 'Moderate', imDegree: 'Moderate' };
  const gSnips = snippetsFor(registry, gc).filter((s) => s.id === 'gastric_surveillance');
  assert.equal(gSnips.length, 1);
  assert.equal(gSnips[0].active, true);
  assert.deepEqual(gSnips[0].matchedParts, ['A', 'B']);
});

test('Track B8 — TURP UI reference uses Unicode ≤ instead of ASCII <=', () => {
  const turp = registry.turp.schema;
  const carcinomaField = turp.fields.find((f) => f.id === 'carcinoma');
  assert.ok(carcinomaField?.reference?.intro.includes('≤ 5%'));
  assert.ok(!carcinomaField?.reference?.intro.includes('<= 5%'));
});

test('Track B9 — peritoneal_nodule supports Atypical mesothelial proliferation and all 4 PSOGI categories', () => {
  const t = registry.peritoneal_nodule;
  const run = (values, meta) => {
    const c = createCase(t.schema, 1);
    c.parts[0].values = { ...c.parts[0].values, ...values };
    if (meta) c.meta = meta;
    return generate(t.schema, t.generator, c);
  };
  const active = (values) => {
    const c = createCase(t.schema, 1);
    c.parts[0].values = { ...c.parts[0].values, ...values };
    return snippetsFor(registry, c).filter((s) => s.active).map((s) => s.id);
  };

  // Atypical mesothelial proliferation
  const amp = run({ site: 'Omentum', lesion: 'Nodule', dx: ATYPICAL_MESO, ihcPos: ['calretinin', 'WT1'] });
  assert.equal(amp.diagnosis, 'OMENTUM, nodule, biopsy - ATYPICAL MESOTHELIAL PROLIFERATION; see comment');
  assert.match(amp.microscopy, /atypical proliferation of mesothelial cells/);
  assert.match(amp.microscopy, /Definitive stromal invasion is not identified/);
  assert.ok(amp.issues.some((i) => i.level === 'info' && i.field === 'bap1' && /BAP1 and MTAP/.test(i.message)));
  assert.deepEqual(active({ dx: ATYPICAL_MESO }), ['peri_atypical_meso']);
  assert.equal(t.generator.contribution({ label: 'A', values: { dx: ATYPICAL_MESO } }).malignant, false);

  const ampLost = run({ dx: ATYPICAL_MESO, bap1: 'Lost' });
  assert.ok(ampLost.issues.some((i) => i.level === 'warn' && i.field === 'bap1' && /Loss of BAP1 supports mesothelioma/.test(i.message)));
  assert.match(ampLost.microscopy, /There is loss of BAP1 expression\./);

  // PSOGI 1: Acellular mucin
  const acell = run({ site: 'Omentum', lesion: 'Nodule', dx: PSOGI, psogiCategory: PSOGI_ACELLULAR });
  assert.equal(acell.diagnosis, 'OMENTUM, nodule, biopsy - ACELLULAR MUCIN; see comment');
  assert.match(acell.microscopy, /dissecting pools of extracellular mucin\. No neoplastic epithelium is identified/);
  assert.ok(acell.issues.some((i) => i.level === 'info' && i.field === 'psogiCategory' && /acellular mucin/i.test(i.message)));
  assert.deepEqual(active({ dx: PSOGI, psogiCategory: PSOGI_ACELLULAR }), ['peri_acellular_mucin']);
  assert.equal(t.generator.contribution({ label: 'A', values: { dx: PSOGI, psogiCategory: PSOGI_ACELLULAR } }).malignant, false);

  // PSOGI 2: Low-grade mucinous carcinoma peritonei
  const low = run({ site: 'Omentum', lesion: 'Nodule', dx: PSOGI, psogiCategory: PSOGI_LOW, primarySite: 'Appendiceal', ihcPos: ['CK20', 'CDX2', 'SATB2'] });
  assert.equal(low.diagnosis, 'OMENTUM, nodule, biopsy - LOW-GRADE MUCINOUS CARCINOMA PERITONEI, in keeping with appendiceal primary');
  assert.match(low.microscopy, /low-grade neoplastic mucinous epithelium/);
  assert.ok(low.issues.some((i) => i.level === 'info' && i.field === 'psogiCategory' && /PSOGI grading/.test(i.message)));
  assert.equal(t.generator.contribution({ label: 'A', values: { dx: PSOGI, psogiCategory: PSOGI_LOW } }).malignant, true);

  // PSOGI 3: High-grade mucinous carcinoma peritonei
  const high = run({ site: 'Omentum', lesion: 'Nodule', dx: PSOGI, psogiCategory: PSOGI_HIGH, primarySite: 'Appendiceal', ihcPos: ['CDX2'] });
  assert.equal(high.diagnosis, 'OMENTUM, nodule, biopsy - HIGH-GRADE MUCINOUS CARCINOMA PERITONEI, in keeping with appendiceal primary');
  assert.match(high.microscopy, /high-grade cytological atypia/);
  assert.equal(t.generator.contribution({ label: 'A', values: { dx: PSOGI, psogiCategory: PSOGI_HIGH } }).malignant, true);

  // PSOGI 4: High-grade mucinous carcinoma peritonei with signet-ring cells
  const sig = run({ site: 'Omentum', lesion: 'Nodule', dx: PSOGI, psogiCategory: PSOGI_SIGNET });
  assert.equal(sig.diagnosis, 'OMENTUM, nodule, biopsy - HIGH-GRADE MUCINOUS CARCINOMA PERITONEI with SIGNET-RING CELLS');
  assert.match(sig.microscopy, /signet-ring cells with intracytoplasmic mucin/);
  assert.equal(t.generator.contribution({ label: 'A', values: { dx: PSOGI, psogiCategory: PSOGI_SIGNET } }).malignant, true);
});
