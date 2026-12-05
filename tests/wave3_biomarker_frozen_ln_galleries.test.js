// Wave 3C: Upgraded reference galleries across all 10 biomarker templates
// plus the final 2 zero-image shells (lymph_node and frozen_section).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCase, generate } from '../src/engine.js';
import { loadAll } from '../src/registry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = await loadAll();

const OPEN_LICENSE_RE = /^(CC0|CC BY(?:-SA)?|Public domain)/i;
const AMERICAN_SPELLING_RE = /\b(tumors?|peritumoral|intratumoral|organizing|necrotizing|keratinizing|decidualized|artifacts?|hemorrhag\w*|hemosiderin|edema\w*|molding|hybridization|cytologic|histologic|hyalinized|hyalinization|characterize[sd]?|calibers?|fibers?|nevus|nevi|pediatric|favorable|unfavorable|esophag\w*|gynecolog\w*|pheochromocytoma|estrogen\w*|normalized|normalization|signaling|hematoxylin|ischemi\w*)\b/i;

function imageDimensions(filePath) {
  const buf = readFileSync(filePath);
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const len = buf.readUInt16BE(offset + 2);
      const isSof = (marker >= 0xc0 && marker <= 0xc3)
        || (marker >= 0xc5 && marker <= 0xc7)
        || (marker >= 0xc9 && marker <= 0xcb)
        || (marker >= 0xcd && marker <= 0xcf);
      if (isSof && offset + 8 < buf.length) {
        return {
          height: buf.readUInt16BE(offset + 5),
          width: buf.readUInt16BE(offset + 7),
        };
      }
      if (len < 2) break;
      offset += 2 + len;
    }
  }
  throw new Error(`Unsupported or corrupt image header: ${filePath}`);
}

const TARGETS = [
  { id: 'pdl1_ihc', panels: 1, minPlacements: 7, files: 4, biomarker: true },
  { id: 'breast_biomarkers', panels: 2, minPlacements: 10, files: 7, biomarker: true },
  { id: 'stomach_biomarkers', panels: 3, minPlacements: 12, files: 1, biomarker: true },
  { id: 'colon_her2', panels: 1, minPlacements: 6, files: 3, biomarker: true },
  { id: 'mmr_msi', panels: 1, minPlacements: 9, files: 8, biomarker: true },
  { id: 'gyn_biomarkers', panels: 3, minPlacements: 15, files: 6, biomarker: true },
  { id: 'fish_tests', panels: 1, minPlacements: 7, files: 5, biomarker: true },
  { id: 'ngs_tests', panels: 1, minPlacements: 4, files: 4, biomarker: true },
  { id: 'dna_pcr_tests', panels: 1, minPlacements: 6, files: 6, biomarker: true },
  { id: 'rna_rtpcr_tests', panels: 1, minPlacements: 4, files: 3, biomarker: true },
  { id: 'lymph_node', panels: 2, minPlacements: 27, files: 13, biomarker: false },
  { id: 'frozen_section', panels: 6, minPlacements: 37, files: 7, biomarker: false },
];

for (const target of TARGETS) {
  test(`${target.id}: zero empty groups, verified single-frame assets, open licences, British English & zero orphans`, () => {
    const entry = registry[target.id];
    assert.ok(entry?.schema, `schema ${target.id} exists`);
    const { schema, generator } = entry;
    const refFields = schema.fields.filter((f) => f.reference);
    assert.equal(refFields.length, target.panels, `${target.id} panel count`);

    const dir = `assets/reference/${target.id}/`;
    const usedInDir = new Set();
    let placements = 0;

    for (const f of refFields) {
      const ref = f.reference;
      if (target.biomarker) {
        assert.match(ref.note || '', /own ExpertPath login/, `${target.id}.${f.id} preserves ExpertPath note`);
      }
      assert.ok(Array.isArray(ref.groups) && ref.groups.length >= 1, `${target.id}.${f.id} has groups`);

      for (const text of [ref.title, ref.intro, ref.note]) {
        if (text) assert.doesNotMatch(text, AMERICAN_SPELLING_RE, `${target.id}.${f.id} uses British English: ${text}`);
      }

      for (const g of ref.groups) {
        assert.ok(g.heading && g.heading.trim(), `${target.id}.${f.id} group has heading`);
        assert.doesNotMatch(g.heading, AMERICAN_SPELLING_RE, `${target.id}.${f.id} heading uses British English: ${g.heading}`);
        assert.ok(Array.isArray(g.points) && g.points.length >= 1, `${target.id}.${f.id} (${g.heading}) has points`);
        for (const pt of g.points) {
          assert.doesNotMatch(pt, AMERICAN_SPELLING_RE, `${target.id}.${f.id} point uses British English: ${pt}`);
        }
        assert.ok(Array.isArray(g.images) && g.images.length >= 1, `${target.id}.${f.id} (${g.heading}) must not be empty`);

        for (const l of g.links || []) {
          assert.doesNotMatch(l.label || '', AMERICAN_SPELLING_RE, `${target.id}.${f.id} link uses British English: ${l.label}`);
          if (target.biomarker) {
            assert.ok(l.label.startsWith('ExpertPath: '), `${target.id}.${f.id} link has ExpertPath prefix: ${l.label}`);
            assert.match(l.url || '', /^https:\/\/app\.expertpath\.com\//, `${target.id}.${f.id} ExpertPath https url`);
          } else {
            assert.match(l.url || '', /^https:\/\//, `${target.id}.${f.id} link https url`);
          }
        }

        for (const im of g.images) {
          const full = path.join(root, im.src);
          assert.ok(existsSync(full), `${target.id}.${f.id}: missing ${im.src}`);
          const bytes = statSync(full).size;
          assert.ok(bytes > 0 && bytes <= 150 * 1024, `${im.src} is ${(bytes / 1024).toFixed(1)} KB (must be <= 150 KB)`);

          const { width, height } = imageDimensions(full);
          assert.ok(width >= 380 && width <= 900 && height <= 900, `${im.src} dimensions ${width}x${height} out of bounds`);
          const ratio = width / height;
          assert.ok(ratio >= 0.55 && ratio <= 2.0, `${im.src} aspect ratio ${ratio.toFixed(2)} must be within 0.55..2.0`);

          assert.ok(im.caption && im.caption.trim(), `${im.src} has caption`);
          assert.doesNotMatch(im.caption, AMERICAN_SPELLING_RE, `${im.src} caption uses British English: ${im.caption}`);
          assert.ok(im.credit && im.credit.trim(), `${im.src} has credit`);
          assert.match(im.license || '', OPEN_LICENSE_RE, `${im.src} carries open licence (${im.license})`);
          assert.match(im.url || '', /^https:\/\//, `${im.src} carries https:// source url`);

          placements += 1;
          if (im.src.startsWith(dir)) usedInDir.add(im.src.slice(dir.length));
        }
      }
    }

    assert.ok(placements >= target.minPlacements, `${target.id} has ${placements} placements (expected >= ${target.minPlacements})`);
    const onDisk = readdirSync(path.join(root, dir)).sort();
    assert.equal(onDisk.length, target.files, `${dir} holds ${onDisk.length} files (expected ${target.files})`);
    assert.deepEqual([...usedInDir].sort(), onDisk, `${dir} has zero orphan/unused images`);

    // Reference text must never leak into generated reports.
    const c = createCase(schema, 1);
    c.options = { ...c.options, ...(schema.example?.options || {}) };
    c.parts[0].values = { ...c.parts[0].values, ...(schema.example?.parts?.[0]?.values || {}) };
    const out = generate(schema, generator, c);
    for (const f of refFields) {
      const ref = f.reference;
      for (const txt of [ref.intro, ...ref.groups.flatMap((g) => [...g.points, ...g.images.map((im) => im.caption)])]) {
        assert.ok(!out.report.includes(txt), `${target.id}.${f.id} reference text leaked into report`);
      }
    }
  });
}

test('Wave 3C contracts: breast_biomarkers dishCounts keeps 3 photos, lymph_node & frozen_section zero-image shells filled, legacy stubs removed', () => {
  const breast = registry.breast_biomarkers.schema;
  const dishCounts = breast.fields.find((f) => f.id === 'dishCounts');
  const dishCountImages = (dishCounts?.reference?.groups || []).flatMap((g) => g.images || []);
  assert.deepEqual(
    dishCountImages.map((im) => im.src),
    [
      'assets/reference/breast_biomarkers/her2_fish_amp.jpg',
      'assets/reference/breast_biomarkers/her2_fish_equivocal.jpg',
      'assets/reference/breast_biomarkers/her2_ihc_3plus.jpg',
    ],
    'breast_biomarkers.dishCounts keeps exact 3 photos for tools/qa-browser.js'
  );
  const dishIhc = breast.fields.find((f) => f.id === 'dishIhc');
  const dishIhcImages = (dishIhc?.reference?.groups || []).flatMap((g) => g.images || []);
  assert.ok(dishIhcImages.length >= 6, 'breast_biomarkers.dishIhc carries expanded HER2 IHC/ISH gallery');

  const lnCriteria = registry.lymph_node.schema.fields.find((f) => f.id === 'criteria').reference;
  const fsSln = registry.frozen_section.schema.fields.find((f) => f.id === 'slnResult').reference;
  assert.equal(lnCriteria.groups.length, 5, 'lymph_node.criteria has all 5 groups');
  assert.equal(fsSln.groups.length, 4, 'frozen_section.slnResult has all 4 groups');
  assert.deepEqual(fsSln.groups, lnCriteria.groups.slice(0, 4), 'frozen_section.slnResult shares first 4 illustrated groups with lymph_node.criteria');
  for (const g of lnCriteria.groups) {
    assert.ok(g.images.length >= 2, `lymph_node.criteria (${g.heading}) has >= 2 images`);
  }

  for (const fieldId of ['marginResult', 'pdResult', 'parathyroidResult', 'cnsResult', 'ovaryResult']) {
    const f = registry.frozen_section.schema.fields.find((x) => x.id === fieldId);
    assert.ok(f?.reference?.groups?.length >= 1, `frozen_section.${fieldId} has reference panel`);
    for (const g of f.reference.groups) {
      assert.ok(g.images?.length >= 1, `frozen_section.${fieldId} (${g.heading}) has images`);
    }
  }

  const removedStubs = [
    'assets/reference/pdl1_ihc/pdl1_levels.jpg',
    'assets/reference/stomach_biomarkers/pdl1_levels.jpg',
    'assets/reference/gyn_biomarkers/p53_patterns.jpg',
    'assets/reference/ngs_tests/sbs_sequencing.jpg',
    'assets/reference/ngs_tests/ngs_workflow.jpg',
    'assets/reference/dna_pcr_tests/qpcr_melting.jpg',
  ];
  for (const rel of removedStubs) {
    assert.ok(!existsSync(path.join(root, rel)), `legacy stub/collage/cartoon removed: ${rel}`);
  }
});
