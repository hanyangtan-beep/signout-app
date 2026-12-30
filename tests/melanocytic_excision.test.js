// Unit & golden-fixture tests for melanocytic_excision (148th template — WHO 5th edition spectrum).
// Fixtures live in tests/fixtures/melanocytic_excision/*.json (--update only after deliberate wording change).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, createPart, generate, normalisePart, applyLinkedDefaults, isVisible } from '../src/engine.js';
import { parseIntake, matchParts, presetValues } from '../src/intake.js';
import { rankTemplates } from '../src/picker.js';
import { loadAll, loadManifest } from '../src/registry.js';
import {
  DX_COMPOUND, DX_DYSPLASTIC_COMPOUND_HIGH,
  DX_AST, DX_DPN, DX_BAP1, DX_PEM, DX_MIS_LM, DX_MIS_SSM, DX_INVASIVE,
  DX_COMBINED, DX_SPECIAL_SITE, UPGRADE_TO
} from '../generators/melanocytic_excision.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const FIX = path.join(here, 'fixtures', 'melanocytic_excision');
const UPDATE = process.argv.includes('--update');

const registry = await loadAll();
const manifest = await loadManifest();
const entry = registry.melanocytic_excision;
const { schema, generator } = entry;

const jpegSize = (buf) => {
  for (let i = 2; i < buf.length - 8;) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
};

function run(overrides = {}, options = {}) {
  const c = createCase(schema, 1);
  c.options = { ...c.options, ...options };
  c.parts[0].values = { ...c.parts[0].values, ...overrides };
  return generate(schema, generator, c);
}

function route(line, history = '') {
  return matchParts(parseIntake(line), history, manifest)[0];
}

function opened(line, history = '') {
  const row = route(line, history);
  const part = createPart(schema, 0);
  const match = row.templateId === schema.id ? row : { ...row, templateId: schema.id, role: null };
  const preset = presetValues(schema, row, match);
  const before = { ...part.values };
  Object.assign(part.values, preset);
  for (const k of Object.keys(preset)) applyLinkedDefaults(schema, part, k, before[k], preset);
  normalisePart(schema, part);
  return { row, preset, part };
}

test('registration: melanocytic_excision in manifest (148 templates), Skin benign resection, <=3 keystroke reachability', () => {
  assert.ok(entry, 'melanocytic_excision registered');
  assert.equal(schema.system, 'Skin');
  assert.equal(schema.kind, 'benign resection');
  assert.equal(schema.style.british, true);
  assert.ok(manifest.length >= 148, `manifest has >= 148 templates (got ${manifest.length})`);
  assert.ok(manifest.some((t) => t.id === 'melanocytic_excision'));
  const reached = rankTemplates(manifest, 'mel').map((t) => t.id).slice(0, 3);
  assert.ok(reached.includes('melanocytic_excision'), `reachable via "mel" (got ${reached.join(', ')})`);
});

test('blank/default and legacy partial case_json generate cleanly without undefined/NaN', () => {
  const blank = generate(schema, generator, createCase(schema, 1));
  assert.doesNotMatch(blank.report, /undefined|\[object|NaN/);
  assert.match(blank.diagnosis, /^SKIN, excision - COMPOUND MELANOCYTIC NAEVUS; completely excised$/);

  const legacy = createCase(schema, 1);
  legacy.parts[0].values = { specimenName: 'left forearm', diagnosis: DX_COMPOUND };
  const out = generate(schema, generator, legacy);
  assert.doesNotMatch(out.report, /undefined|\[object|NaN/);
  assert.match(out.diagnosis, /^SKIN, left forearm, excision - COMPOUND MELANOCYTIC NAEVUS; completely excised$/);
});

test('all 28 WHO 5th edition diagnosis options produce British-English prose with zero MPATH-Dx/cut-off leaks', () => {
  const dxField = schema.fields.find((f) => f.id === 'diagnosis');
  assert.equal(dxField.options.length, 28);
  for (const opt of dxField.options) {
    const r = run({ specimenName: 'left back', diagnosis: opt, ihcDone: false });
    assert.doesNotMatch(r.report, /undefined|\[object|NaN/, `${opt}: no leaked tokens`);
    assert.doesNotMatch(r.report, /MPATH-Dx|NCCN|RCPath|typically recommend 5 mm|germline BAP1|Carney complex/i, `${opt}: no Checks rules in prose`);
    assert.doesNotMatch(r.report, /\b(tumor|nevus|nevi|hematoma|hemorrhage|dysplastic nevus)\b/i, `${opt}: British English enforced`);
    assert.ok(r.microscopy.length > 60, `${opt}: substantial microscopy`);
    assert.ok(r.diagnosis.includes('SKIN, left back, excision - '), `${opt}: house diagnosis header`);
  }
  const comb = run({ specimenName: 'right thigh', diagnosis: DX_COMBINED, combinedSecond: 'blue naevus' });
  assert.match(comb.diagnosis, /COMBINED MELANOCYTIC NAEVUS \(with blue naevus\)/);
  const spec = run({ specimenName: 'right sole', diagnosis: DX_SPECIAL_SITE, specialSite: 'Acral (palm / sole)' });
  assert.match(spec.diagnosis, /SPECIAL-SITE MELANOCYTIC NAEVUS \(acral \(palm \/ sole\)\)/);
});

test('margins: unoriented, clock-face, anatomical, involved, and partial biopsy wording + visibility', () => {
  const unor = run({ specimenName: 'left back', procedure: 'Excision', marginScheme: 'Unoriented (radial / deep)', marginRadial: '3', marginDeep: '2' });
  assert.match(unor.microscopy, /- Closest radial: 3 mm\n- Deep: 2 mm/);
  assert.match(unor.diagnosis, /completely excised \(closest margin 2 mm, deep\)/);

  const anat = run({ specimenName: 'right arm', procedure: 'Excision', marginScheme: 'Anatomical (superior / inferior / lateral / medial / deep)', marginSuperior: '4', marginInferior: '5', marginLateral: '2.5', marginMedial: '3', marginDeep: '2' });
  assert.match(anat.microscopy, /- Lateral: 2\.5 mm/);
  assert.match(anat.diagnosis, /closest margin 2 mm, deep/);

  const inv = run({ specimenName: 'left cheek', procedure: 'Excision', diagnosis: DX_MIS_LM, marginStatus: 'Involved / extends to edge', marginScheme: 'Anatomical (superior / inferior / lateral / medial / deep)', involvedMargins: ['Superior', 'Lateral'] });
  assert.match(inv.diagnosis, /superior and lateral margins involved/);

  const shave = run({ specimenName: 'left back', procedure: 'Shave', marginStatus: 'Involved / extends to edge' });
  assert.match(shave.macro, /shave biopsy of skin/);
  assert.match(shave.diagnosis, /shave - COMPOUND MELANOCYTIC NAEVUS; lesion extends to the edge of the biopsy/);
  assert.equal(isVisible(schema.fields.find((f) => f.id === 'marginScheme'), shave.partValues || { procedure: 'Shave', diagnosis: DX_COMPOUND }), false);
});

test('IHC & molecular: canonical QMH stain names render inside microscopy when ihcDone is checked', () => {
  const r = run({
    specimenName: 'right cheek',
    diagnosis: DX_BAP1,
    ihcDone: true,
    ihcSox10: 'Strong diffuse positivity',
    ihcPrame: 'Negative (0)',
    ihcP16: 'Retained mosaic nuclear/cytoplasmic expression',
    ihcKi67: 'Low (<2% in dermal component)',
    ihcSpecial: ['BAP1: loss of nuclear expression in epithelioid component (retained in lymphocytes)', 'BRAF V600E: positive']
  });
  assert.match(r.microscopy, /Immunohistochemistry shows SOX10\/Melan-A: strong diffuse positivity; PRAME: negative \(0\); p16: retained mosaic nuclear\/cytoplasmic expression; Ki-67: low \(<2% in dermal component\); BAP1: loss of nuclear expression in epithelioid component \(retained in lymphocytes\); BRAF V600E: positive\./);
});

test('validate() Checks panel: MPATH-Dx v2.0, red flags, MIS margin, partial biopsy, syndromic advisories, and invasive error', () => {
  const inv = run({ specimenName: 'back', diagnosis: DX_INVASIVE });
  assert.ok(inv.issues.some((i) => i.level === 'error' && /Upgrade to Melanoma excision synoptic/.test(i.message)));

  const red = run({
    specimenName: 'back',
    diagnosis: DX_COMPOUND,
    dermalMitoses: '3',
    deepMitoses: 'Present',
    ulceration: 'Present',
    ihcDone: true,
    ihcPrame: 'Diffuse strong nuclear positivity (4+)',
    ihcP16: 'Clonal / complete loss'
  });
  for (const field of ['dermalMitoses', 'deepMitoses', 'ulceration', 'ihcPrame', 'ihcP16']) {
    assert.ok(red.issues.some((i) => i.level === 'warn' && i.field === field), `warn on ${field}`);
  }

  const misClose = run({ specimenName: 'left cheek', diagnosis: DX_MIS_LM, marginScheme: 'Unoriented (radial / deep)', marginRadial: '2', marginDeep: '3' });
  assert.ok(misClose.issues.some((i) => i.level === 'info' && /5 mm clearance/.test(i.message)));
  assert.ok(misClose.issues.some((i) => i.level === 'info' && /MPATH-Dx v2\.0 context: Class II/.test(i.message)));

  const shaveMis = run({ specimenName: 'left cheek', procedure: 'Shave', diagnosis: DX_MIS_SSM });
  assert.ok(shaveMis.issues.some((i) => i.level === 'warn' && /Partial sampling/.test(i.message)));

  assert.ok(run({ specimenName: 'arm', diagnosis: DX_BAP1 }).issues.some((i) => i.level === 'info' && /germline BAP1/.test(i.message)));
  assert.ok(run({ specimenName: 'back', diagnosis: DX_PEM }).issues.some((i) => i.level === 'info' && /Carney complex/.test(i.message)));
  assert.ok(run({ specimenName: 'back', diagnosis: DX_DPN }).issues.some((i) => i.level === 'info' && /CTNNB1\/APC/.test(i.message)));
  assert.ok(run({ specimenName: '', diagnosis: DX_COMPOUND }).issues.some((i) => i.level === 'info' && i.field === 'specimenName'));
});

test('UPGRADE_TO -> melanoma maps site, procedure, dimensions (cm->mm), blocks, ulceration, histType, and ihcText', () => {
  assert.equal(UPGRADE_TO.to, 'melanoma');
  assert.equal(UPGRADE_TO.when({ diagnosis: DX_COMPOUND }), false);
  assert.equal(UPGRADE_TO.when({ diagnosis: DX_MIS_LM }), true);
  assert.equal(UPGRADE_TO.when({ diagnosis: DX_INVASIVE }), true);

  const mapped = UPGRADE_TO.map({
    specimenName: 'right upper back',
    procedure: 'Wide local excision',
    ellipseSize: '3.0 x 1.5 x 0.5',
    lesionSize: '0.8',
    blocks: '4',
    ulceration: 'Present',
    diagnosis: DX_MIS_LM,
    ihcDone: true,
    ihcPrame: 'Diffuse strong nuclear positivity (4+)'
  });
  assert.equal(mapped.site, 'Right upper back');
  assert.equal(mapped.procedure, 'Wide local excision');
  assert.equal(mapped.specimenDims, '3.0 x 1.5 x 0.5');
  assert.equal(mapped.lesionSizeMm, '8');
  assert.equal(mapped.blocks, '4');
  assert.equal(mapped.ulceration, 'Present');
  assert.equal(mapped.histType, 'Melanoma in situ');
  assert.match(mapped.ihcText, /PRAME: diffuse strong nuclear positivity/);
});

test('intake routing: positive melanocytic lines route confidently; non-melanocytic & invasive lines keep their forms', () => {
  const pos = [
    ['Left calf naevus, excision', 'Pigmented lesion', 'left calf'],
    ['Right back dysplastic naevus, excision', 'Dysplastic naevus', 'right back'],
    ['Left cheek Spitz naevus, excision', 'Spitz naevus', 'left cheek'],
    ['Right forearm blue naevus, excision', 'Blue naevus', 'right forearm'],
    ['Left temple lentigo maligna, excision', 'Lentigo maligna', 'left temple'],
    ['Right back melanoma in situ, wide local excision', 'MIS', 'right back'],
    ['Skin, right shoulder pigmented lesion, excision', '', 'right shoulder']
  ];
  for (const [line, hist, wantSite] of pos) {
    const { row, part } = opened(line, hist);
    assert.deepEqual([row.templateId, row.tier], ['melanocytic_excision', 'confident'], line);
    assert.equal(part.values.specimenName, wantSite, `${line} site`);
  }

  // Non-melanocytic cutaneous lesions & special naevi stay off melanocytic_excision
  assert.equal(route('Left cheek BCC, excision', 'BCC').templateId, 'skin_excision');
  assert.notEqual(route('Right thigh naevus lipomatosus, excision', '').templateId, 'melanocytic_excision');
  assert.notEqual(route('Scalp naevus sebaceus, excision', '').templateId, 'melanocytic_excision');
  assert.equal(route('Right back seb cyst, excision', 'Skin').templateId, 'skin_cyst');
  // Invasive cutaneous melanoma & LMM stay on melanoma
  assert.equal(route('Left sole melanoma, wide local excision', 'Melanoma').templateId, 'melanoma');
  assert.equal(route('Left cheek lentigo maligna melanoma, excision', '').templateId, 'melanoma');
});

test('reference galleries: open licences, <=900px/<=150kB, valid links, zero unused images', () => {
  const refs = schema.fields.filter((f) => f.reference);
  assert.equal(refs.length, 2, 'diagnosis and ihcDone galleries');
  const usedLocal = new Set();

  for (const f of refs) {
    for (const g of f.reference.groups) {
      assert.ok(g.heading && g.points?.length, `${f.id}: ${g.heading} has points`);
      for (const l of g.links || []) {
        assert.ok(l.label && /^https:\/\//.test(l.url), `${f.id}: valid link ${l.label}`);
      }
      for (const im of g.images || []) {
        assert.ok(im.caption && im.credit, `${im.src} has caption & credit`);
        assert.match(im.license, /^(CC0|CC BY|Public domain|NIH|TCGA|Open access)/i, `${im.src} open licence`);
        assert.match(im.url, /^https:\/\//, `${im.src} https url`);
        const full = path.join(root, im.src);
        assert.ok(fs.existsSync(full), `${im.src} exists on disk`);
        const buf = fs.readFileSync(full);
        const sz = jpegSize(buf);
        assert.ok(buf.length <= 150 * 1024 && sz && sz.w <= 900 && sz.h <= 900, `${im.src} <= 900px and <= 150 kB (${sz?.w}x${sz?.h}, ${Math.round(buf.length / 1024)} KB)`);
        if (im.src.startsWith('assets/reference/melanocytic_excision/')) usedLocal.add(im.src);
      }
    }
  }

  const folder = 'assets/reference/melanocytic_excision';
  const onDisk = fs.readdirSync(path.join(root, folder)).map((n) => `${folder}/${n}`);
  assert.equal(onDisk.length, 6, '6 new open-licence plates in melanocytic_excision/');
  assert.deepEqual(onDisk.filter((s) => !usedLocal.has(s)), [], 'zero unused local images');
});

// ---------- 6 byte-for-byte golden fixtures ----------

const FIXTURES = [
  ['01-dysplastic-low-grade', schema.example.parts[0].values],
  ['02-dysplastic-high-grade-involved', {
    specimenName: 'left shoulder', procedure: 'Excision', ellipseSize: '1.6 x 0.9 x 0.3',
    lesionSize: '0.7', blocks: '2', diagnosis: DX_DYSPLASTIC_COMPOUND_HIGH,
    symmetry: 'Slightly asymmetrical', cytologicalAtypia: 'Severe / marked',
    marginStatus: 'Involved / extends to edge', marginScheme: 'Anatomical (superior / inferior / lateral / medial / deep)',
    involvedMargins: ['Lateral'], marginDeep: '2'
  }],
  ['03-spitz-melanocytoma-ast', {
    specimenName: 'right thigh', procedure: 'Excision', ellipseSize: '2.0 x 1.2 x 0.5',
    lesionSize: '0.9', blocks: '3', diagnosis: DX_AST,
    symmetry: 'Slightly asymmetrical', maturation: 'Incomplete / impaired', dermalMitoses: '1',
    ihcDone: true, ihcP16: 'Focal loss', ihcKi67: 'Mildly increased (2-5%)',
    ihcSpecial: ['ALK: positive'], marginStatus: 'Clear', marginScheme: 'Unoriented (radial / deep)', marginRadial: '3', marginDeep: '2'
  }],
  ['04-bap1-inactivated', {
    specimenName: 'left upper arm', procedure: 'Excision', ellipseSize: '1.4 x 0.8 x 0.4',
    lesionSize: '0.5', blocks: '2', diagnosis: DX_BAP1,
    ihcDone: true, ihcPrame: 'Negative (0)',
    ihcSpecial: ['BAP1: loss of nuclear expression in epithelioid component (retained in lymphocytes)', 'BRAF V600E: positive'],
    marginStatus: 'Clear', marginScheme: 'Unoriented (radial / deep)', marginRadial: '2', marginDeep: '1.5'
  }],
  ['05-lentigo-maligna-mis', {
    specimenName: 'left cheek', procedure: 'Excision', ellipseSize: '2.4 x 1.5 x 0.4',
    lesionSize: '1.1', blocks: '4', diagnosis: DX_MIS_LM,
    solarElastosis: 'Severe', adnexalExtension: 'Present',
    ihcDone: true, ihcSox10: 'Confluent basal proliferation with follicular extension', ihcPrame: 'Diffuse strong nuclear positivity (4+)',
    marginStatus: 'Clear', marginScheme: 'Anatomical (superior / inferior / lateral / medial / deep)',
    marginSuperior: '3', marginInferior: '5', marginLateral: '4', marginMedial: '4', marginDeep: '3'
  }],
  ['06-invasive-upgrade-flag', {
    specimenName: 'right back', procedure: 'Wide local excision', diagnosis: DX_INVASIVE
  }]
];

test('golden fixtures reproduce byte-for-byte', () => {
  fs.mkdirSync(FIX, { recursive: true });
  for (const [name, values] of FIXTURES) {
    const out = run(values, { includeHeader: true, macro: true });
    const file = path.join(FIX, `${name}.json`);
    const current = { templateId: 'melanocytic_excision', values, report: out.report, checks: out.issues };
    if (UPDATE || !fs.existsSync(file)) { fs.writeFileSync(file, JSON.stringify(current, null, 2) + '\n'); continue; }
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(out.report, saved.report, `${file} changed; re-run with --update only after deliberate wording change`);
    assert.deepEqual(out.issues, saved.checks, `${file} checks changed`);
  }
});
