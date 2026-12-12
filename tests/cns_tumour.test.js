// Glioma and ependymoma resection - generator, grade proposal, Layer 4 branching, golden fixtures.
// Fixtures: tests/fixtures/cns_tumour/*.json (golden; regenerate with --update only after a
// deliberate change, and record the reason in the fixture description and the commit message).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from '../src/engine.js';
import { loadAll } from '../src/registry.js';
import { entity, proposedGrade, grade, gradeValue, organPhrase, molecularBits, integratedDiagnosis } from '../generators/cns_tumour.js';
import { gradeText, gradeClause, upperEntity } from '../generators/cns_layers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures', 'cns_tumour');
const UPDATE = process.argv.includes('--update');
const registry = await loadAll();
const { schema, generator } = registry.cns_tumour;
const EX = schema.example.parts[0].values;
const defaults = (s) => Object.fromEntries(s.fields.filter((f) => f.default !== undefined).map((f) => [f.id, f.default]));

function run(patch = {}, options = {}) {
  const values = { ...defaults(schema), ...EX, ...patch };
  const cs = { schemaId: 'cns_tumour', caseTitle: '', options: { ...schema.example.options, ...options }, parts: [{ label: 'A', values }] };
  return generate(schema, generator, cs);
}
const warns = (out) => out.issues.filter((i) => i.level === 'warn').map((i) => i.message);
const errs = (out) => out.issues.filter((i) => i.level === 'error').map((i) => i.message);
const infos = (out) => out.issues.filter((i) => i.level === 'info').map((i) => i.message);

// Clear the IDH-wildtype example panel when the case is not a glioblastoma.
const NOWT = { h3k27me3: 'Not performed', h3g34w: 'Not performed', h3seq: 'Not performed', braf: 'Not performed', chr710: 'Not performed', egfr: 'Not performed', tert: 'Not performed', tertDetail: '' };

const CASES = [
  ['01-glioblastoma-idh-wildtype', {}],
  ['02-astrocytoma-idh-mutant-cdkn2a', {
    ...NOWT, dxFamily: 'Adult-type diffuse gliomas', dxAdult: 'Astrocytoma, IDH-mutant',
    histClass: 'Anaplastic astrocytoma', specimenName: 'Brain, left temporal tumour', side: 'left', site: 'Temporal lobe',
    features: ['Increased cellularity', 'Nuclear atypia', 'Mitoses', 'Gemistocytic change'], mitoses: '5', ki67: '14',
    ihc: ['GFAP positive', 'OLIG2 positive'], idhBranch: 'IDH-mutant', idh1R132H: 'Positive', idhSeq: 'Mutation detected (specify)', idhSeqDetail: 'IDH1 p.R132H',
    atrx: 'Loss of nuclear expression', p53: 'Abnormal (mutated pattern)', codel: 'No deletion detected',
    cdkn2a: 'Homozygous deletion detected', grossDetails: 'The cut surface is firm and grey-white'
  }],
  ['03-oligodendroglioma-grade-2', {
    ...NOWT, dxAdult: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted', histClass: 'Oligodendroglioma',
    features: ['Rounded nuclei with perinuclear haloes', 'Delicate branching capillary network', 'Microcalcification'],
    mitoses: '1', ki67: '4', ihc: ['GFAP positive', 'OLIG2 positive'],
    idhBranch: 'IDH-mutant', idh1R132H: 'Positive', atrx: 'Intact nuclear expression',
    p53: 'Normal (wild-type pattern)', codel: '1p/19q codeletion detected', cdkn2a: 'No homozygous deletion detected',
    tert: 'Mutation detected (specify)', tertDetail: 'C228T'
  }],
  ['04-posterior-fossa-ependymoma-pfa', {
    ...NOWT, dxFamily: 'Ependymal tumours', dxEpendymal: 'Posterior fossa ependymoma, group PFA',
    histClass: 'Ependymoma', site: 'Fourth ventricle', side: '', procedure: 'suboccipital craniectomy and excision',
    specimenName: 'Brain, fourth ventricular tumour', extent: 'Gross total resection', integrity: 'Single intact mass',
    features: ['True ependymal rosettes', 'Increased cellularity'], mitoses: '2', ki67: '8',
    ihc: ['GFAP positive', 'EMA positive with dot-like staining'], ihcOther: 'H3 K27 trimethylation shows loss of nuclear expression',
    idhBranch: 'Not applicable', idh1R132H: 'Not performed', molOthers: 'Methylation profiling assigns the tumour to the posterior fossa group A class',
    additionalFindings: ['Adjacent brain parenchyma with reactive gliosis']
  }],
  ['05-diffuse-midline-glioma', {
    dxFamily: 'Paediatric-type diffuse high-grade gliomas', dxPaedHigh: 'Diffuse midline glioma, H3 K27-altered',
    histClass: 'Not applicable', site: 'Thalamus', side: 'left', specimenName: 'Brain, left thalamic tumour',
    procedure: 'craniotomy and debulking', extent: 'Partial resection / debulking',
    features: ['Increased cellularity', 'Nuclear atypia', 'Mitoses', 'Microvascular proliferation'], mitoses: '6', ki67: '30',
    ihc: ['GFAP positive', 'OLIG2 positive'], idhBranch: 'IDH-wildtype', idh1R132H: 'Negative',
    h3k27me3: 'Loss of nuclear expression', h3seq: 'H3 K27M detected', h3g34w: 'Negative',
    braf: 'Not performed', chr710: 'Not performed', egfr: 'Not performed', tert: 'Not performed', tertDetail: ''
  }],
  ['06-pilocytic-astrocytoma', {
    ...NOWT, dxFamily: 'Circumscribed astrocytic gliomas', dxCircumscribed: 'Pilocytic astrocytoma',
    histClass: 'Pilocytic astrocytoma', site: 'Cerebellum', side: 'right', specimenName: 'Brain, right cerebellar tumour',
    procedure: 'suboccipital craniectomy and excision', extent: 'Gross total resection',
    features: ['Biphasic pattern with Rosenthal fibres', 'Eosinophilic granular bodies'], mitoses: '0', ki67: '2',
    ihc: ['GFAP positive', 'OLIG2 positive'], idhBranch: 'IDH-wildtype', idh1R132H: 'Negative',
    molOthers: 'A KIAA1549-BRAF fusion is detected'
  }],
  ['07-molecular-pending-treated', {
    ...NOWT, molStatus: 'Sent, result pending', idh1R132H: 'Not performed', grade: 'Pending',
    dxQualifier: 'Pending further studies', dxQualifierDetail: 'awaiting the molecular panel',
    treatmentEffect: 'Present', necroticPct: '60', ki67: '',
    features: ['Increased cellularity', 'Nuclear atypia', 'Necrosis without pseudopalisading'], mitoses: '2',
    additionalFindings: ['Previous surgical site changes', 'Radiation-induced vascular change']
  }]
];

for (const [name, patch, options] of CASES) {
  test(`cns_tumour fixture ${name}`, () => {
    const out = run(patch, options);
    const file = path.join(FIX, `${name}.json`);
    if (UPDATE || !fs.existsSync(file)) {
      fs.mkdirSync(FIX, { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify({ description: name, report: out.report }, null, 2)}\n`);
    }
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(out.report, saved.report);
  });
}

test('the entity comes from the family field, and free text fills the gaps', () => {
  const v = { ...defaults(schema), ...EX };
  assert.equal(entity(v), 'Glioblastoma, IDH-wildtype');
  assert.equal(entity({ ...v, dxFamily: 'Ependymal tumours', dxEpendymal: 'Subependymoma' }), 'Subependymoma');
  assert.equal(entity({ ...v, dxFamily: 'Other / not listed', dxOther: 'Gliomatosis cerebri pattern' }), 'Gliomatosis cerebri pattern');
  assert.equal(entity({ ...v, dxFamily: 'Pineal tumours', dxPineal: 'Other entity in this family (specify)', dxOther: 'Pineal cyst' }), 'Pineal cyst');
});

test('the grade proposal follows the current IDH-mutant grading rules', () => {
  const v = (p) => ({ ...defaults(schema), features: [], mitoses: '', grade: 'From the findings', ...p });
  assert.equal(proposedGrade(v({ dxAdult: 'Glioblastoma, IDH-wildtype' })), 4);
  assert.equal(proposedGrade(v({ dxAdult: 'Astrocytoma, IDH-mutant' })), 2);
  // The mitotic count carries grade 2 against grade 3, at three or more per 2.4 mm2 (10 fields of
  // 0.24 mm2). Ticking the mitoses chip without a count no longer reaches grade 3 on its own.
  assert.equal(proposedGrade(v({ dxAdult: 'Astrocytoma, IDH-mutant', features: ['Mitoses'] })), 2);
  assert.equal(proposedGrade(v({ dxAdult: 'Astrocytoma, IDH-mutant', mitoses: '2' })), 2);
  assert.equal(proposedGrade(v({ dxAdult: 'Astrocytoma, IDH-mutant', mitoses: '3' })), 3);
  assert.equal(proposedGrade(v({ dxAdult: 'Astrocytoma, IDH-mutant', molHigher: ['CDK4 amplification'] })), 3);
  assert.equal(proposedGrade(v({ dxAdult: 'Astrocytoma, IDH-mutant', features: ['Microvascular proliferation'] })), 4);
  assert.equal(proposedGrade(v({ dxAdult: 'Astrocytoma, IDH-mutant', cdkn2a: 'Homozygous deletion detected' })), 4);
  assert.equal(proposedGrade(v({ dxAdult: 'Astrocytoma, IDH-mutant', pdgfra: 'Amplified' })), 4);
  // Hemizygous loss is not a criterion, and a grade 4 finding outranks a grade 3 alteration.
  assert.equal(proposedGrade(v({ dxAdult: 'Astrocytoma, IDH-mutant', cdkn2a: 'Hemizygous loss detected' })), 2);
  assert.equal(proposedGrade(v({ dxAdult: 'Astrocytoma, IDH-mutant', molHigher: ['MYCN amplification'], pdgfra: 'Amplified' })), 4);
  // Oligodendroglioma grading is unchanged; CDKN2A/B homozygous deletion prompts reconsideration
  // of a grade 2 designation but is not itself a grading criterion there.
  assert.equal(proposedGrade(v({ dxAdult: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted', cdkn2a: 'Homozygous deletion detected' })), 2);
  assert.equal(proposedGrade(v({ dxAdult: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted' })), 2);
  assert.equal(proposedGrade(v({ dxAdult: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted', features: ['Necrosis without pseudopalisading'] })), 3);
  assert.equal(proposedGrade(v({ dxFamily: 'Ependymal tumours', dxEpendymal: 'Supratentorial ependymoma' })), 2);
  assert.equal(proposedGrade(v({ dxFamily: 'Ependymal tumours', dxEpendymal: 'Supratentorial ependymoma', mitoses: '7' })), 3);
  assert.equal(proposedGrade(v({ dxFamily: 'Ependymal tumours', dxEpendymal: 'Subependymoma' })), 1);
  assert.equal(proposedGrade(v({ dxFamily: 'Circumscribed astrocytic gliomas', dxCircumscribed: 'Pilocytic astrocytoma' })), 1);
  // Entities without a settled grade return nothing rather than a guess.
  assert.equal(proposedGrade(v({ dxFamily: 'Mesenchymal tumours involving the CNS', dxMesenchymal: 'Solitary fibrous tumour' })), null);
});

test('the chosen grade overrides the proposal and the disagreement is flagged', () => {
  const out = run({ grade: 'CNS WHO grade 3' });
  assert.equal(grade({ ...defaults(schema), ...EX, grade: 'CNS WHO grade 3' }), 3);
  assert.ok(warns(out).some((m) => /grade 3 is recorded but the entity and the recorded findings support grade 4/.test(m)));
});

test('an ungradeable entity asks for a grade rather than inventing one', () => {
  const out = run({ dxFamily: 'Mesenchymal tumours involving the CNS', dxMesenchymal: 'Solitary fibrous tumour', histClass: 'Not applicable' });
  assert.ok(errs(out).some((m) => /CNS WHO grade is required/.test(m)));
  assert.equal(gradeValue({ ...defaults(schema), ...EX, dxFamily: 'Mesenchymal tumours involving the CNS', dxMesenchymal: 'Solitary fibrous tumour' }), '');
});

/**
 * Two different situations that look alike on the form. A solitary fibrous tumour has a grade that
 * the recorded findings did not settle, so the form must ask for one - that is the test above. An
 * entity WHO assigns no grade to has nothing to ask for, and asking made the pathologist pick
 * "Not applicable" by hand on every such case.
 */
test('an entity WHO assigns no grade reads Not applicable without being asked', () => {
  for (const [family, field, entityName] of [
    ['Paediatric-type diffuse high-grade gliomas', 'dxPaedHigh', 'Infant-type hemispheric glioma'],
    ['Paediatric-type diffuse low-grade gliomas', 'dxPaedLow', 'Diffuse low-grade glioma, MAPK pathway-altered'],
  ]) {
    const patch = { dxFamily: family, [field]: entityName };
    const out = run(patch);
    assert.ok(
      !errs(out).some((m) => /CNS WHO grade is required/.test(m)),
      `${entityName} must not be asked for a grade it does not have`,
    );
    const v = { ...defaults(schema), ...EX, ...patch };
    assert.equal(gradeText(v), 'Not applicable');
    // It reads "Not applicable" in the synoptic row and drops off the diagnosis line entirely -
    // a diagnosis that ended "..., not applicable" would be nonsense.
    assert.equal(gradeValue(v), 'Not applicable');
    assert.equal(gradeClause(v), '');
    // The synoptic row says so, but the diagnosis line must not: "..., not applicable" is nonsense.
    assert.ok(out.report.includes('- CNS WHO grade: Not applicable'), 'the synoptic row reads Not applicable');
    // The diagnosis line is the uppercased one, not the "Integrated diagnosis:" synoptic row.
    // upperEntity preserves gene casing ("MAPK pathway-altered"), so ask it rather than guessing.
    const dxLine = out.report.split('\n').find((l) => l.includes(upperEntity(entityName)));
    assert.ok(dxLine, `the diagnosis names ${entityName}`);
    assert.ok(!/not applicable/i.test(dxLine), `the diagnosis line must not read "not applicable": ${dxLine}`);
  }
});

test('a grade chosen by hand still wins on an ungraded entity', () => {
  // The exemption is a default, not a lock: a pathologist who records a grade gets that grade.
  const v = {
    ...defaults(schema), ...EX,
    dxFamily: 'Paediatric-type diffuse high-grade gliomas',
    dxPaedHigh: 'Infant-type hemispheric glioma',
    grade: 'CNS WHO grade 4',
  };
  assert.equal(gradeText(v), 'CNS WHO grade 4');
  assert.equal(gradeClause(v), 'CNS WHO grade 4');
});

test('Layer 4 branches: the IDH-mutant panel and the IDH-wildtype panel are different lists', () => {
  const base = { ...defaults(schema), ...EX };
  const wt = molecularBits(base).map((b) => b.label);
  assert.ok(wt.includes('Chromosome 7 / 10 (FISH)') && wt.includes('EGFR amplification'));
  assert.ok(!wt.includes('ATRX (immunohistochemistry)'));
  const mut = molecularBits({ ...base, idhBranch: 'IDH-mutant', atrx: 'Loss of nuclear expression', codel: 'No deletion detected', cdkn2a: 'Homozygous deletion detected' }).map((b) => b.label);
  assert.ok(mut.includes('ATRX (immunohistochemistry)') && mut.includes('1p/19q (FISH)') && mut.includes('CDKN2A / CDKN2B'));
  assert.ok(!mut.includes('EGFR amplification'));
});

test('the ependymal molecular items print as released-report prose', () => {
  const base = {
    ...defaults(schema), ...EX, ...NOWT, dxFamily: 'Ependymal tumours',
    dxEpendymal: 'Supratentorial ependymoma, ZFTA fusion-positive', site: 'Frontal lobe',
    molStatus: 'Reported',
  };
  const bits = (patch) => molecularBits({ ...base, ...patch });
  const by = (patch, label) => bits(patch).find((b) => b.label === label);

  const zfta = by({ zfta: 'ZFTA::RELA fusion detected' }, 'ZFTA fusion');
  assert.equal(zfta.value, 'ZFTA::RELA fusion detected');
  assert.match(zfta.prose, /a ZFTA::RELA fusion is detected/);

  const other = by({ zfta: 'ZFTA fusion detected, other partner (specify)', zftaDetail: 'ZFTA::MAML2' }, 'ZFTA fusion');
  assert.match(other.value, /ZFTA::MAML2/);
  assert.match(other.prose, /a ZFTA fusion is detected \(ZFTA::MAML2\)/);

  const yap1 = by({ zfta: 'No fusion detected', yap1: 'YAP1::MAMLD1 fusion detected' }, 'YAP1 fusion');
  assert.match(yap1.prose, /a YAP1::MAMLD1 fusion is detected/);

  const mycn = by({ mycn: 'Amplified' }, 'MYCN amplification');
  assert.match(mycn.prose, /MYCN is amplified/);

  const ihc = by({ epIhc: ['L1CAM positive (strong diffuse)', 'p65 nuclear expression'] }, 'Ependymal surrogate immunohistochemistry');
  assert.match(ihc.prose, /L1CAM shows strong diffuse staining/);
  assert.match(ihc.prose, /p65 shows nuclear expression/);

  const cnv = by({ epCnv: ['Gain of 1q', 'Loss of 6q'] }, 'Copy number (ependymal)');
  assert.match(cnv.prose, /there is gain of 1q/);
  assert.match(cnv.prose, /there is loss of 6q/);

  // Nothing is printed for a test that was not done, and nothing about prognosis or survival reaches
  // the report: the associations of 1q gain and 6q loss are panel text only.
  const none = bits({}).map((b) => b.label);
  assert.ok(!none.includes('ZFTA fusion') && !none.includes('YAP1 fusion') && !none.includes('MYCN amplification'));
  const printed = bits({ epCnv: ['Gain of 1q'], zfta: 'ZFTA::RELA fusion detected' }).map((b) => `${b.value} ${b.prose}`).join(' ');
  assert.doesNotMatch(printed, /survival|prognos|worse outcome|WHO|by definition/i);
});

test('H3 K27me3 prints without the case ever reaching the IDH branch', () => {
  const out = run({
    ...NOWT, dxFamily: 'Ependymal tumours', dxEpendymal: 'Posterior fossa ependymoma, group PFA',
    site: 'Fourth ventricle', patientAge: '7', histClass: 'Ependymoma',
    ihc: ['GFAP positive'], molStatus: 'Reported', idhBranch: 'Not applicable',
    h3k27me3: 'Loss of nuclear expression', grade: 'CNS WHO grade 2',
  });
  const labels = molecularBits({
    ...defaults(schema), ...EX, ...NOWT, dxFamily: 'Ependymal tumours',
    dxEpendymal: 'Posterior fossa ependymoma, group PFA', molStatus: 'Reported',
    idhBranch: 'Not applicable', h3k27me3: 'Loss of nuclear expression',
  }).map((b) => b.label);
  assert.ok(labels.some((l) => /trimethylated K27/i.test(l)), labels.join(' | '));
  assert.ok(!errs(out).length, errs(out).join(' | '));
});

test('the ependymal checks fire on the compartment, not the entity name alone', () => {
  const ep = (patch) => run({
    ...NOWT, dxFamily: 'Ependymal tumours', histClass: 'Ependymoma', ihc: ['GFAP positive'],
    idhBranch: 'Not applicable', mitoses: '2', ki67: '6', grade: 'CNS WHO grade 2',
    features: ['True ependymal rosettes'], ...patch,
  });

  // Supratentorial, nothing sent: the prompt names ZFTA and the surrogate stains.
  assert.ok(infos(ep({
    dxEpendymal: 'Supratentorial ependymoma', site: 'Frontal lobe', molStatus: 'Reported',
  })).some((m) => /classified on ZFTA/.test(m)));

  // Both fusions tested and neither found: NEC.
  assert.ok(infos(ep({
    dxEpendymal: 'Supratentorial ependymoma', site: 'Frontal lobe', molStatus: 'Reported',
    zfta: 'No fusion detected', yap1: 'No fusion detected',
  })).some((m) => /reported NEC/.test(m)));

  // PFB without methylation.
  assert.ok(warns(ep({
    dxEpendymal: 'Posterior fossa ependymoma, group PFB', site: 'Fourth ventricle',
    molStatus: 'Reported', h3k27me3: 'Retained nuclear expression',
  })).some((m) => /essential criterion for group PFB/.test(m)));

  // A ZFTA fusion in the posterior fossa is NEC, not the supratentorial entity.
  assert.ok(infos(ep({
    dxEpendymal: 'Posterior fossa ependymoma', site: 'Cerebellum', molStatus: 'Reported',
    zfta: 'ZFTA::RELA fusion detected',
  })).some((m) => /ZFTA fusion-positive, NEC/.test(m)));

  // Spinal, high-grade histology, MYCN not sent.
  assert.ok(infos(ep({
    dxEpendymal: 'Spinal ependymoma', site: 'Spinal cord', molStatus: 'Reported',
    features: ['True ependymal rosettes', 'Microvascular proliferation'], mitoses: '6', grade: 'CNS WHO grade 3',
  })).some((m) => /no MYCN result/.test(m)));

  // Spinal with K27me3 loss: exclude a drop metastasis.
  assert.ok(infos(ep({
    dxEpendymal: 'Spinal ependymoma', site: 'Spinal cord', molStatus: 'Reported',
    h3k27me3: 'Loss of nuclear expression',
  })).some((m) => /drop metastasis/.test(m)));

  // The compartment named and the compartment recorded disagree.
  assert.ok(warns(ep({
    dxEpendymal: 'Supratentorial ependymoma', site: 'Fourth ventricle', molStatus: 'Reported',
  })).some((m) => /the site is recorded as/.test(m)));

  // Myxopapillary away from the filum with no HOXB13.
  assert.ok(infos(ep({
    dxEpendymal: 'Myxopapillary ependymoma', site: 'Spinal cord', molStatus: 'Reported', grade: 'CNS WHO grade 2',
  })).some((m) => /HOXB13 separates it/.test(m)));

  // None of the posterior fossa checks reach a supratentorial tumour.
  const st = ep({ dxEpendymal: 'Supratentorial ependymoma', site: 'Parietal lobe', molStatus: 'Reported', h3k27me3: 'Retained nuclear expression' });
  assert.ok(!warns(st).some((m) => /group A or group B/.test(m)));
});

test('an oligodendroglioma without codeletion warns', () => {
  const out = run({ ...NOWT, dxAdult: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted', histClass: 'Oligodendroglioma', idhBranch: 'IDH-mutant', codel: 'No deletion detected' });
  assert.ok(warns(out).some((m) => /1p\/19q codeletion is not recorded/.test(m)));
});

test('IDH1 R132H positive contradicts an IDH-wildtype glioblastoma', () => {
  const out = run({ idh1R132H: 'Positive', idhBranch: 'IDH-wildtype' });
  assert.ok(warns(out).some((m) => /not compatible with glioblastoma, IDH-wildtype/.test(m)));
});

test('a stated gross total resection on a fragmented specimen is noted, not corrected', () => {
  const out = run({ extent: 'Gross total resection' });
  assert.ok(infos(out).some((m) => /received fragmented/.test(m)));
  assert.ok(out.report.includes('- Extent of resection as stated by the surgeon: Gross total resection'));
});

test('pending molecular studies reach the diagnosis line and the synoptic', () => {
  const out = run({ molStatus: 'Sent, result pending', grade: 'Pending' });
  assert.ok(out.diagnosis.includes('molecular studies pending'));
  assert.ok(out.report.includes('- Molecular studies: Requested, result pending'));
  assert.ok(out.report.includes('- CNS WHO grade: Pending'));
});

test('the organ line names the organ from the site', () => {
  const v = { ...defaults(schema), ...EX };
  assert.equal(organPhrase({ values: v }), 'BRAIN, right frontal lobe, craniotomy and excision');
  assert.equal(organPhrase({ values: { ...v, site: 'Spinal cord', side: '', procedure: 'laminectomy and excision' } }), 'SPINAL CORD, spinal cord, laminectomy and excision');
});

test('the integrated diagnosis carries the grade and any qualifier', () => {
  const v = { ...defaults(schema), ...EX };
  assert.equal(integratedDiagnosis(v), 'Glioblastoma, IDH-wildtype, CNS WHO grade 4');
  assert.match(integratedDiagnosis({ ...v, dxQualifier: 'NOS (not otherwise specified)' }), /, NOS$/);
  assert.match(integratedDiagnosis({ ...v, grade: 'Pending', dxQualifier: 'Pending further studies', dxQualifierDetail: 'awaiting the molecular panel' }), /pending further studies \(awaiting the molecular panel\)$/);
});

test('immunohistochemistry stays inside the microscopy paragraph', () => {
  const report = run().report;
  const para = report.split('Microscopic findings')[1].split('Integrated diagnosis')[0];
  assert.ok(/On immunohistochemistry/.test(para));
  assert.ok(!/^\s*- Immunohistochemistry:/m.test(report));
});

test('printed prose stays in the released-report register', () => {
  for (const [name, patch, options] of CASES) {
    const report = run(patch, options).report;
    for (const banned of [/WHO CNS5/, /by definition/, /\bcIMPACT\b/, /prognos/i, /5-year/, /literature/i, /criteri(a|on)/i, /\bCAP\b/]) {
      assert.ok(!banned.test(report), `${name}: ${banned} appears in the printed report`);
    }
  }
});

// The MMR node used to open the generic glial panel, which held no MMR protein. These lock the
// dedicated field to the four proteins, and keep the printed sentence in the released-report
// register: what the stains show, never what a loss pattern implies for the family.
test('mismatch repair is its own field, offering the house loss patterns', () => {
  const f = schema.fields.find((x) => x.id === 'mmr');
  assert.ok(f, 'cns_tumour carries an mmr field');
  assert.equal(f.type, 'select');
  for (const opt of ['Not performed', 'Retained (MMR proficient)', 'Loss of MLH1 and PMS2',
    'Loss of MSH2 and MSH6', 'Loss of MSH6', 'Loss of PMS2']) {
    assert.ok(f.options.includes(opt), `mmr offers ${opt}`);
  }
  for (const p of ['MLH1', 'PMS2', 'MSH2', 'MSH6']) {
    assert.match(f.help, new RegExp(p), `the help names ${p}`);
  }
});

test('a recorded mismatch repair result prints in the microscopy paragraph', () => {
  const para = (patch) => {
    const report = run(patch).report;
    return report.split('Microscopic findings')[1].split('Integrated diagnosis')[0];
  };
  assert.ok(!/mismatch|MLH1/i.test(para({ mmr: 'Not performed' })), 'nothing printed when not performed');
  assert.match(para({ mmr: 'Retained (MMR proficient)' }), /retained nuclear expression of MLH1, PMS2, MSH2 and MSH6/);
  assert.match(para({ mmr: 'Loss of MLH1 and PMS2' }), /loss of nuclear expression of MLH1 and PMS2/);
  // The register rule: the printed sentence says what is seen and stops there.
  const lossReport = run({ mmr: 'Loss of MSH2 and MSH6' }).report;
  for (const banned of [/Lynch/i, /germline/i, /syndrome/i, /counselling/i, /hypermutat/i, /proficient/i]) {
    assert.ok(!banned.test(lossReport), `${banned} must not reach the printed report`);
  }
});

test('stereotactic/open biopsy procedures support intraoperative smear prose and omit surgical resection extent', () => {
  const out = run({
    specimenName: '',
    procedure: 'stereotactic biopsy',
    site: 'Thalamus',
    side: 'left',
    prep: 'Smear and paraffin sections',
    smears: '2',
    dxFamily: 'Paediatric-type diffuse high-grade gliomas',
    dxPaedHigh: '',
    h3k27m: 'Positive',
    h3k27me3: 'Loss of nuclear expression',
    molStatus: 'Not performed',
  });
  assert.match(out.report, /Brain, left thalamus lesion, stereotactic biopsy/);
  assert.match(out.report, /Two intraoperative smear preparations are examined and show/);
  assert.match(out.report, /All tissue is embedded; see block key\./);
  assert.ok(!out.report.includes('Extent of resection as stated by the surgeon'));
  assert.match(out.diagnosis, /DIFFUSE MIDLINE GLIOMA, H3 K27-altered, CNS WHO grade 4/);
});

test('Tumour histology paragraph does not repeat Layer 4 FISH/PCR/MGMT molecular bullets a second time', () => {
  const report = run({
    mgmt: 'Methylated',
    tert: 'Mutation detected (specify)',
    tertDetail: 'C228T',
    egfr: 'Amplified',
    chr710: 'Combined gain of chromosome 7 and loss of chromosome 10',
  }).report;
  const microSection = report.split('Microscopic findings')[1].split('Integrated diagnosis')[0];
  const molSection = report.split('Molecular information')[1];
  assert.ok(!/On molecular testing|MGMT|C228T|chromosome 7/i.test(microSection), 'Layer 4 molecular results must not duplicate inside Microscopic findings');
  assert.match(molSection, /- MGMT promoter methylation: Methylated/);
  assert.match(molSection, /- TERT promoter: Mutation detected \(C228T\)/);
});

test('Preliminary mode prints safe working Layer 1 diagnosis and pending grade until FISH/molecular settles', () => {
  const out = run({
    ...NOWT,
    dxFamily: 'Adult-type diffuse gliomas',
    dxAdult: '',
    signoutStage: 'Preliminary (molecular studies pending)',
    idh1R132H: 'Positive',
    atrx: 'Loss of nuclear expression',
    p53: 'Strong diffuse overexpression (>10% / mutant-pattern)',
    mvp: 'Not identified',
    necrosis: 'Not identified',
    features: ['Increased cellularity', 'Nuclear atypia'],
    mitoses: '2',
    molStatus: 'Sent, result pending',
    cdkn2a: 'Not performed',
  });
  assert.match(out.report, /Astrocytoma, IDH-mutant; pending further studies\s+\(molecular studies pending\)/);
  assert.match(out.report, /- CNS WHO grade: Pending/);
  assert.match(out.diagnosis, /ASTROCYTOMA, IDH-mutant; molecular studies pending; see synoptic report/);
});

test('dynamic UPGRADE_TO hands off non-neuroepithelial CNS families to their dedicated templates', () => {
  const { UPGRADE_TO } = generator;
  assert.equal(UPGRADE_TO.when({ dxFamily: 'Adult-type diffuse gliomas' }), false);
  assert.equal(UPGRADE_TO.when({ dxFamily: 'Mesenchymal tumours involving the CNS' }), true);
  assert.equal(UPGRADE_TO.to({ dxFamily: 'Mesenchymal tumours involving the CNS' }), 'meningioma');
  assert.equal(UPGRADE_TO.to({ dxFamily: 'Tumours of the sellar region' }), 'pituitary_net');
  assert.equal(UPGRADE_TO.to({ dxFamily: 'Haematolymphoid tumours involving the CNS' }), 'lymphoma_node');
  assert.equal(UPGRADE_TO.to({ dxFamily: 'Germ cell tumours' }), 'extragonadal_gct');
});
