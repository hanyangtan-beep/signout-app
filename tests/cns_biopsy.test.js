// Brain and CNS biopsy + smear - generator, grading and golden fixtures.
// Fixtures: tests/fixtures/cns_biopsy/*.json (golden; regenerate with --update only after a deliberate change).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from '../src/engine.js';
import { loadAll } from '../src/registry.js';
import { meningiomaGrade, gliomaGrade, sftGrade, smearBlock, organPhrase, diagnosisText, validate, UPGRADE_TO } from '../generators/cns_biopsy.js';
import { cnsAlgoSupported } from '../src/cnsalgo.js';
import { isVisible } from '../src/engine.js';
import * as resection from '../generators/cns_tumour.js';
import { upperEntity, gradeClause } from '../generators/cns_layers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(here, 'fixtures', 'cns_biopsy');
const UPDATE = process.argv.includes('--update');
const registry = await loadAll();
const { schema, generator } = registry.cns_biopsy;
const EX = schema.example.parts[0].values;
const defaults = (s) => Object.fromEntries(s.fields.filter((f) => f.default !== undefined).map((f) => [f.id, f.default]));

function run(patch = {}, options = {}) {
  const values = { ...defaults(schema), ...EX, ...patch };
  const cs = { schemaId: 'cns_biopsy', caseTitle: '', options: { ...schema.example.options, ...options }, parts: [{ label: 'A', values }] };
  return generate(schema, generator, cs);
}
const warns = (out) => out.issues.filter((i) => i.level === 'warn').map((i) => i.message);
const infos = (out) => out.issues.filter((i) => i.level === 'info').map((i) => i.message);

// Clear the glioma block when the finding is not a glioma, so the example values do not leak in.
const NOGLIOMA = {
  features: [], mitoses: '', ihc: [], ihcOther: '', histClass: '', grade: 'From the findings',
  molStatus: 'Not performed', idh1R132H: 'Not performed', tert: 'Not performed', tertDetail: ''
};

const CASES = [
  ['01-meningioma-grade1', {
    ...NOGLIOMA, specimenName: 'Dura, right sphenoidal ridge', site: 'Sphenoidal ridge', side: 'right',
    procedure: 'craniotomy and excision', prep: 'Paraffin sections only', pieces: '',
    finding: 'Meningioma', mgSubtype: 'Transitional', mgMitoses: '1', mgAtypical: [], mgBrain: 'Not identified',
    mgBone: 'Not applicable', mgIhc: ['EMA positive', 'SSTR2A positive', 'Progesterone receptor positive'], mgMolecular: [], ki67: '2'
  }],
  ['02-glioblastoma-idh-wildtype', {}],
  ['03-metastatic-adenocarcinoma', {
    ...NOGLIOMA, finding: 'Metastatic malignancy', metType: 'Adenocarcinoma', metPrimary: 'lung',
    metIhc: ['TTF-1 positive', 'CK7 positive', 'CK20 negative'], pieces: '2', ki67: ''
  }],
  ['04-atypical-meningioma-brain-invasion', {
    ...NOGLIOMA, finding: 'Meningioma', mgSubtype: 'Meningothelial', mgMitoses: '6',
    mgAtypical: ['High cellularity', 'Sheet-like growth', 'Prominent nucleoli'], mgBrain: 'Present',
    mgIhc: ['EMA positive', 'SSTR2A positive'], mgMolecular: [], ki67: '9', prep: 'Paraffin sections only', pieces: ''
  }],
  ['05-astrocytoma-idh-mutant-cdkn2a', {
    finding: 'Astrocytoma, IDH-mutant', histClass: 'Diffuse astrocytoma',
    features: ['Increased cellularity', 'Nuclear atypia', 'Mitoses'], mitoses: '4',
    ihc: ['GFAP positive'], ihcOther: '',
    molStatus: 'Reported', idhBranch: 'IDH-mutant', idh1R132H: 'Positive',
    atrx: 'Loss of nuclear expression', p53: 'Abnormal (mutated pattern)',
    codel: 'No deletion detected', cdkn2a: 'Homozygous deletion detected',
    tert: 'Not performed', tertDetail: '', ki67: '12'
  }],
  ['06-smear-only-lymphoma', {
    ...NOGLIOMA, finding: 'Lymphoma', prep: 'Smear preparation only', smears: '3', pieces: '1',
    lyIhc: ['CD20 positive', 'CD3 negative', 'MUM1 positive'], lyFresh: false, lySteroid: true, ki67: '90'
  }],
  ['07-no-lesional-tissue', {
    ...NOGLIOMA, adequacy: 'No lesional tissue identified', finding: 'Gliosis, no tumour identified',
    prep: 'Smear and paraffin sections', smears: '2', pieces: '2', ki67: ''
  }],
  ['08-oligodendroglioma-pending', {
    finding: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted', histClass: 'Oligodendroglioma',
    features: ['Rounded nuclei with perinuclear haloes', 'Delicate branching capillary network', 'Microcalcification'],
    mitoses: '0', ihc: ['GFAP positive', 'OLIG2 positive'], ihcOther: '',
    molStatus: 'Sent, result pending', grade: 'Pending', tert: 'Not performed', tertDetail: '', ki67: '4'
  }],
  // Added 2026-10-10 with the solitary fibrous tumour block (user request): a new fixture, not a change.
  ['09-solitary-fibrous-tumour-grade-2', {
    ...NOGLIOMA, specimenName: 'Dura, left parafalcine tumour', site: 'Falx', side: 'left',
    procedure: 'craniotomy and excision', prep: 'Smear and paraffin sections', smears: '2', pieces: '',
    finding: 'Solitary fibrous tumour', sftPattern: 'Cellular', sftMitoses: '7', sftNecrosis: 'Not identified',
    sftGrade: 'From the findings', sftIhc: ['STAT6 strong diffuse nuclear', 'CD34 patchy and weak', 'EMA negative', 'SSTR2A negative', 'S100 negative'],
    sftFusion: 'Not performed', ki67: '8'
  }]
];

for (const [name, patch, options] of CASES) {
  test(`cns_biopsy fixture ${name}`, () => {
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

test('meningioma grading follows WHO CNS5', () => {
  const v = (p) => ({ finding: 'Meningioma', mgSubtype: 'Meningothelial', mgAtypical: [], mgMolecular: [], ...p });
  assert.equal(meningiomaGrade(v({ mgMitoses: 2 })), 1);
  assert.equal(meningiomaGrade(v({ mgMitoses: 4 })), 2);
  assert.equal(meningiomaGrade(v({ mgMitoses: 20 })), 3);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgAtypical: ['High cellularity', 'Sheet-like growth'] })), 1);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgAtypical: ['High cellularity', 'Sheet-like growth', 'Prominent nucleoli'] })), 2);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgBrain: 'Present' })), 2);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgSubtype: 'Chordoid' })), 2);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgSubtype: 'Clear cell' })), 2);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgMolecular: ['TERT promoter mutation detected'] })), 3);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgMolecular: ['CDKN2A/B homozygous deletion detected'] })), 3);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgAnaplasia: 'Present' })), 3);
  // cIMPACT-NOW update 8 withdrew the automatic grade 3 for rhabdoid and papillary morphology;
  // both now take the grade the criteria give.
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgSubtype: 'Rhabdoid' })), 1);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgSubtype: 'Papillary' })), 1);
  assert.equal(meningiomaGrade(v({ mgMitoses: 25, mgSubtype: 'Papillary' })), 3);
  // Hemizygous CDKN2A/B loss, 1p alone and K27me3 loss do not grade; 1p with a partner does.
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgMolecular: ['CDKN2A/B hemizygous deletion detected'] })), 1);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgMolecular: ['1p deletion detected'] })), 1);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgMolecular: ['1p deletion detected', '22q deletion detected'] })), 2);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgMolecular: ['1p deletion detected', 'NF2 pathogenic variant detected'] })), 2);
  assert.equal(meningiomaGrade(v({ mgMitoses: 1, mgIhc: ['H3 K27me3 loss of nuclear expression'] })), 1);
});

test('the meningioma diagnosis line names the subtype without doubling the grade word', () => {
  const dx = (p) => diagnosisText({ label: 'A', values: { ...defaults(schema), ...EX, finding: 'Meningioma', ...p } });
  assert.equal(dx({ mgSubtype: 'Clear cell' }), 'CLEAR CELL MENINGIOMA, CNS WHO grade 2');
  assert.equal(dx({ mgSubtype: 'Rhabdoid', mgMitoses: 25 }), 'RHABDOID MENINGIOMA, CNS WHO grade 3');
  assert.equal(dx({ mgSubtype: 'Meningothelial', mgMitoses: 6 }), 'ATYPICAL MENINGIOMA, CNS WHO grade 2');
  assert.equal(dx({ mgSubtype: 'Meningothelial', mgAnaplasia: 'Present' }), 'ANAPLASTIC MENINGIOMA, CNS WHO grade 3');
  assert.equal(dx({ mgSubtype: 'Transitional' }), 'MENINGIOMA, transitional type, CNS WHO grade 1');
});

test('the meningioma checks name the criterion and refuse the ones that do not grade', () => {
  const issues = (p) => validate({ label: 'A', values: { ...defaults(schema), ...EX, finding: 'Meningioma', ...p } });
  const msgs = (p, level) => issues(p).filter((i) => i.level === level).map((i) => i.message);
  assert.ok(msgs({ mgMitoses: 6 }, 'info').some((m) => /grade 2 on 6 mitoses/.test(m)));
  // Brain invasion standing alone: graded 2 per CNS5, with the update 8 proposal raised beside it.
  assert.ok(msgs({ mgBrain: 'Present' }, 'warn').some((m) => /cIMPACT-NOW update 8/.test(m)));
  // Choosing a grade name the findings do not support.
  assert.ok(msgs({ mgSubtype: 'Anaplastic' }, 'warn').some((m) => /support CNS WHO grade 1/.test(m)));
  assert.ok(msgs({ mgMolecular: ['CDKN2A/B hemizygous deletion detected'] }, 'info').some((m) => /Hemizygous CDKN2A\/B/.test(m)));
  assert.ok(msgs({ mgIhc: ['H3 K27me3 loss of nuclear expression'] }, 'info').some((m) => /prognostic/.test(m)));
  assert.ok(msgs({ mgSubtype: 'Papillary' }, 'info').some((m) => /no longer grades on its own/.test(m)));
});

test('glioma grading follows the current IDH-mutant grading rules', () => {
  const v = (p) => ({ features: [], molStatus: 'Reported', grade: 'From the findings', ...p });
  assert.equal(gliomaGrade(v({ finding: 'Glioblastoma, IDH-wildtype' })), 4);
  assert.equal(gliomaGrade(v({ finding: 'Diffuse midline glioma, H3 K27-altered' })), 4);
  assert.equal(gliomaGrade(v({ finding: 'Astrocytoma, IDH-mutant' })), 2);
  // Three or more mitoses per 2.4 mm2, or a higher-risk alteration, carries grade 3; the mitoses
  // chip on its own no longer does.
  assert.equal(gliomaGrade(v({ finding: 'Astrocytoma, IDH-mutant', features: ['Mitoses'] })), 2);
  assert.equal(gliomaGrade(v({ finding: 'Astrocytoma, IDH-mutant', mitoses: '4' })), 3);
  assert.equal(gliomaGrade(v({ finding: 'Astrocytoma, IDH-mutant', molHigher: ['EGFR amplification'] })), 3);
  assert.equal(gliomaGrade(v({ finding: 'Astrocytoma, IDH-mutant', pdgfra: 'Amplified' })), 4);
  assert.equal(gliomaGrade(v({ finding: 'Astrocytoma, IDH-mutant', features: ['Microvascular proliferation'] })), 4);
  assert.equal(gliomaGrade(v({ finding: 'Astrocytoma, IDH-mutant', cdkn2a: 'Homozygous deletion detected' })), 4);
  assert.equal(gliomaGrade(v({ finding: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted' })), 2);
  assert.equal(gliomaGrade(v({ finding: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted', features: ['Necrosis without pseudopalisading'] })), 3);
  assert.equal(gliomaGrade(v({ finding: 'Pilocytic astrocytoma' })), 1);
  // The explicit grade select overrides the derived grade.
  assert.equal(gliomaGrade(v({ finding: 'Astrocytoma, IDH-mutant', grade: 'CNS WHO grade 3' })), 3);
});

test('glioblastoma without a defining feature warns', () => {
  const out = run({ features: ['Increased cellularity', 'Nuclear atypia'], molStatus: 'Not performed', tert: 'Not performed' });
  assert.ok(warns(out).some((m) => /Glioblastoma, IDH-wildtype: record/.test(m)));
});

test('oligodendroglioma without codeletion warns', () => {
  const out = run({ finding: 'Oligodendroglioma, IDH-mutant and 1p/19q-codeleted', molStatus: 'Reported', idhBranch: 'IDH-mutant', codel: 'No deletion detected' });
  assert.ok(warns(out).some((m) => /codeletion is not recorded/.test(m)));
});

test('two atypical meningioma features prompt molecular testing', () => {
  const out = run({ ...NOGLIOMA, finding: 'Meningioma', mgSubtype: 'Meningothelial', mgMitoses: '2', mgAtypical: ['High cellularity', 'Sheet-like growth'], mgBrain: 'Not identified', mgMolecular: [] });
  assert.ok(infos(out).some((m) => /grade 1 \/ grade 2 border/.test(m)));
  assert.ok(out.report.includes('TERT promoter sequencing'));
});

test('IDH1 R132H positive contradicts an IDH-wildtype glioblastoma', () => {
  const out = run({ idh1R132H: 'Positive' });
  assert.ok(warns(out).some((m) => /IDH1 R132H is positive; this is not compatible/.test(m)));
});

test('the smear block is written only when smears were made', () => {
  const part = { label: 'A', values: { ...defaults(schema), ...EX } };
  assert.match(smearBlock(part), /^Two smear preparations are made from the tissue\./);
  assert.equal(smearBlock({ label: 'A', values: { ...part.values, prep: 'Paraffin sections only' } }), '');
  assert.match(smearBlock({ label: 'A', values: { ...part.values, smears: '1' } }), /^One smear preparation is made from the tissue\. It shows/);
});

test('the organ line names the organ from the site', () => {
  const v = { ...defaults(schema), ...EX };
  assert.equal(organPhrase({ values: v }), 'BRAIN, right frontal lobe, stereotactic biopsy');
  assert.equal(organPhrase({ values: { ...v, site: 'Sphenoidal ridge', side: 'left', procedure: 'craniotomy and excision' } }), 'DURA, left, craniotomy and excision');
  assert.equal(organPhrase({ values: { ...v, site: 'Sellar region', side: '', procedure: 'transsphenoidal excision' } }), 'PITUITARY, sellar region, transsphenoidal excision');
});

test('layered lines can be switched off', () => {
  const on = run({}, { layered: true });
  const off = run({}, { layered: false });
  assert.ok(on.diagnosis.includes('- CNS WHO grade 4'));
  assert.ok(!off.diagnosis.includes('- CNS WHO grade 4'));
  assert.ok(off.diagnosis.includes('GLIOBLASTOMA, IDH-wildtype, CNS WHO grade 4'));
});

test('printed prose stays in the released-report register', () => {
  for (const [name, patch, options] of CASES) {
    const report = run(patch, options).report;
    for (const banned of [/WHO CNS5/, /by definition/, /\bcIMPACT\b/, /prognos/i, /5-year/, /literature/i, /criteri(a|on)/i]) {
      assert.ok(!banned.test(report), `${name}: ${banned} appears in the printed report`);
    }
  }
});

test('a glioblastoma reads alike on the biopsy and on the resection', () => {
  // The shared CNS diagnosis core: the same tumour, entered on a core and on a craniotomy, must
  // print the same Layer 1 wording and the same Layer 4 prose.
  const shared = {
    features: ['Increased cellularity', 'Nuclear atypia', 'Mitoses', 'Microvascular proliferation', 'Necrosis with pseudopalisading'],
    mitoses: '8', ihc: ['GFAP positive', 'OLIG2 positive'], ihcOther: '', grade: 'From the findings',
    molStatus: 'Reported', idhBranch: 'IDH-wildtype', idh1R132H: 'Negative',
    tert: 'Mutation detected (specify)', tertDetail: 'C228T', egfr: 'Not performed', chr710: 'Not performed'
  };
  const biopsy = { ...defaults(schema), ...EX, ...shared, finding: 'Glioblastoma, IDH-wildtype' };
  const res = { ...shared, dxFamily: 'Adult-type diffuse gliomas', dxAdult: 'Glioblastoma, IDH-wildtype' };
  assert.equal(diagnosisText({ label: 'A', values: biopsy }), upperEntity(resection.entity(res)) + ', ' + gradeClause(res));
  assert.equal(diagnosisText({ label: 'A', values: biopsy }), 'GLIOBLASTOMA, IDH-wildtype, CNS WHO grade 4');
  assert.equal(resection.integratedDiagnosis(res), 'Glioblastoma, IDH-wildtype, CNS WHO grade 4');
  assert.equal(resection.molecularClause(biopsy), resection.molecularClause(res));
});

test('a layer field needs a glioma finding, reported molecular status and its own branch', () => {
  const field = schema.fields.find((f) => f.id === 'atrx');
  assert.ok(Array.isArray(field.showIf.all));
  const base = { finding: 'Glioblastoma, IDH-wildtype', molStatus: 'Reported', idhBranch: 'IDH-mutant' };
  assert.equal(isVisible(field, base), true);
  assert.equal(isVisible(field, { ...base, molStatus: 'Not performed' }), false);
  assert.equal(isVisible(field, { ...base, idhBranch: 'IDH-wildtype' }), false);
  assert.equal(isVisible(field, { ...base, finding: 'Meningioma' }), false);
});

// ---------- solitary fibrous tumour (user request 2026-10-10) ----------

const SFTV = { ...NOGLIOMA, finding: 'Solitary fibrous tumour', prep: 'Paraffin sections only', pieces: '', ki67: '' };

test('solitary fibrous tumour grading follows the mitotic count and necrosis', () => {
  const v = (p) => ({ finding: 'Solitary fibrous tumour', sftNecrosis: 'Not identified', sftGrade: 'From the findings', ...p });
  assert.equal(sftGrade(v({ sftMitoses: '0' })), 1);
  assert.equal(sftGrade(v({ sftMitoses: '4' })), 1);
  assert.equal(sftGrade(v({ sftMitoses: '5' })), 2);
  assert.equal(sftGrade(v({ sftMitoses: '5', sftNecrosis: 'Present' })), 3);
  // Necrosis counts only at 5 or more mitoses per 10 high-power fields.
  assert.equal(sftGrade(v({ sftMitoses: '3', sftNecrosis: 'Present' })), 1);
  // No count, no grade; a chosen grade prints as chosen; "Cannot be determined" prints none.
  assert.equal(sftGrade(v({ sftMitoses: '' })), null);
  assert.equal(sftGrade(v({ sftMitoses: '', sftGrade: 'CNS WHO grade 2' })), 2);
  assert.equal(sftGrade(v({ sftMitoses: '9', sftGrade: 'Cannot be determined' })), null);
});

test('the solitary fibrous tumour diagnosis line carries a grade only when there is one', () => {
  const dx = (p) => diagnosisText({ label: 'A', values: { ...defaults(schema), ...EX, finding: 'Solitary fibrous tumour', ...p } });
  assert.equal(dx({ sftMitoses: '2' }), 'SOLITARY FIBROUS TUMOUR, CNS WHO grade 1');
  assert.equal(dx({ sftMitoses: '6' }), 'SOLITARY FIBROUS TUMOUR, CNS WHO grade 2');
  assert.equal(dx({ sftMitoses: '6', sftNecrosis: 'Present' }), 'SOLITARY FIBROUS TUMOUR, CNS WHO grade 3');
  assert.equal(dx({ sftMitoses: '' }), 'SOLITARY FIBROUS TUMOUR');
  assert.equal(dx({ sftGrade: 'Cannot be determined' }), 'SOLITARY FIBROUS TUMOUR, CNS WHO grade cannot be determined');
});

test('the solitary fibrous tumour microscopy leads with STAT6 and prints only its own block', () => {
  const a = run({
    ...SFTV, sftPattern: 'Classic (collagenous)', sftMitoses: '0',
    sftIhc: ['STAT6 strong diffuse nuclear', 'CD34 positive', 'CD99 positive', 'EMA negative', 'SSTR2A negative'], sftFusion: 'Detected',
    // Values left behind on the hidden meningioma block must not print.
    mgAtypical: ['High cellularity'], mgIhc: ['EMA positive'], mgMitoses: '9', mgBrain: 'Present'
  });
  assert.match(a.report, /Sections show a spindle cell neoplasm with alternating hypocellular and hypercellular areas/);
  assert.ok(a.report.includes('Mitoses are not identified in 10 high-power fields. No necrosis is identified.'));
  assert.ok(a.report.includes('On immunohistochemistry, the tumour cells show strong diffuse nuclear STAT6 expression. They are positive for CD34 and CD99, and negative for EMA and SSTR2A.'));
  assert.ok(a.report.includes('On molecular testing, a NAB2::STAT6 fusion is detected.'));
  assert.ok(a.diagnosis.includes('- Molecular parameters: NAB2::STAT6 fusion detected'));
  assert.ok(a.diagnosis.includes('- CNS WHO grade 1'));
  assert.ok(!/high cellularity|brain parenchyma|1\.6 mm2|EMA positive/i.test(a.report));
  const b = run({ ...SFTV, sftPattern: 'Cellular', sftIhc: ['CD34 patchy and weak', 'EMA focally positive'] });
  assert.ok(b.report.includes('On immunohistochemistry, there is patchy weak staining for CD34 and focal staining for EMA.'));
  assert.ok(b.diagnosis.includes('- Histological appearance: cellular neoplasm with staghorn vessels'));
  assert.ok(!b.diagnosis.includes('- CNS WHO grade'));
});

test('the solitary fibrous tumour checks ask for the count and STAT6, and flag a grade the findings do not support', () => {
  const msgs = (p, level) => validate({ label: 'A', values: { ...defaults(schema), ...EX, finding: 'Solitary fibrous tumour', ...p } })
    .filter((i) => i.level === level).map((i) => i.message);
  assert.ok(msgs({ sftMitoses: '' }, 'info').some((m) => /record the mitotic count/.test(m)));
  assert.ok(msgs({ sftMitoses: '', sftGrade: 'CNS WHO grade 1' }, 'info').every((m) => !/record the mitotic count/.test(m)));
  assert.ok(msgs({ sftMitoses: '2' }, 'info').some((m) => /record the STAT6 immunostain/.test(m)));
  assert.ok(msgs({ sftMitoses: '2', sftIhc: ['STAT6 strong diffuse nuclear'] }, 'info').every((m) => !/STAT6/.test(m)));
  assert.ok(msgs({ sftMitoses: '8', sftNecrosis: 'Present', sftGrade: 'CNS WHO grade 2' }, 'warn').some((m) => /support grade 3/.test(m)));
  assert.ok(msgs({ sftMitoses: '3', sftNecrosis: 'Present' }, 'info').some((m) => /stays CNS WHO grade 1/.test(m)));
  assert.ok(msgs({ sftMitoses: '2', sftIhc: ['STAT6 negative'] }, 'warn').some((m) => /dedifferentiated/.test(m)));
  assert.ok(msgs({ sftMitoses: '2', sftIhc: ['STAT6 negative'], sftFusion: 'Detected' }, 'warn').every((m) => !/dedifferentiated/.test(m)));
  assert.ok(msgs({ sftMitoses: '2', sftFusion: 'Not detected' }, 'warn').some((m) => /nothing on the form confirms/.test(m)));
  assert.ok(msgs({ sftMitoses: '2', sftIhc: ['STAT6 strong diffuse nuclear', 'CD34 positive', 'CD34 negative'] }, 'warn')
    .some((m) => /both CD34 positive and CD34 negative/.test(m)));
  // CD34 is lost in some higher-grade tumours, so CD34 negative on its own raises nothing.
  assert.deepEqual(msgs({ sftMitoses: '6', sftIhc: ['STAT6 strong diffuse nuclear', 'CD34 negative'] }, 'warn'), []);
});

test('the solitary fibrous tumour block shows only for that finding, and Ki-67 shows with it', () => {
  for (const id of ['sftPattern', 'sftMitoses', 'sftNecrosis', 'sftGrade', 'sftIhc', 'sftFusion', 'ki67']) {
    assert.equal(isVisible(schema.fields.find((x) => x.id === id), { finding: 'Solitary fibrous tumour' }), true, id);
  }
  assert.equal(isVisible(schema.fields.find((x) => x.id === 'sftIhc'), { finding: 'Meningioma' }), false);
});

test('cns_biopsy stays isolated from cns_tumour algorithm drawer and offers UPGRADE_TO -> cns_tumour for neuroepithelial findings', () => {
  assert.equal(cnsAlgoSupported(schema), false);
  assert.equal(cnsAlgoSupported(registry.cns_tumour.schema), true);
  assert.equal(UPGRADE_TO.to, 'cns_tumour');
  assert.equal(UPGRADE_TO.when({ finding: 'Solitary fibrous tumour' }), false);
  assert.equal(UPGRADE_TO.when({ finding: 'Meningioma' }), false);
  assert.equal(UPGRADE_TO.when({ finding: 'Astrocytoma, IDH-mutant' }), true);
  assert.equal(UPGRADE_TO.when({ finding: 'Ependymoma' }), true);

  const mapped = UPGRADE_TO.map({
    finding: 'Astrocytoma, IDH-mutant',
    site: 'Temporal lobe',
    side: 'left',
    procedure: 'stereotactic biopsy',
    prep: 'Smear and paraffin sections',
    smears: '2',
    mitoses: '4',
    ihc: ['GFAP positive', 'OLIG2 positive', 'IDH1 R132H positive', 'ATRX nuclear loss'],
    molStatus: 'Sent, result pending',
  });
  assert.equal(mapped.dxFamily, 'Adult-type diffuse gliomas');
  assert.equal(mapped.dxAdult, 'Astrocytoma, IDH-mutant');
  assert.equal(mapped.procedure, 'stereotactic biopsy');
  assert.equal(mapped.prep, 'Smear and paraffin sections');
  assert.equal(mapped.gfapIhc, 'Positive');
  assert.equal(mapped.idh1R132H, 'Positive');
  assert.equal(mapped.atrx, 'Loss of nuclear expression');
  assert.equal(mapped.signoutStage, 'Preliminary (molecular studies pending)');
});
