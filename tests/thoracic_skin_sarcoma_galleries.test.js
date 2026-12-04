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
const AMERICAN_SPELLING_RE = /\b(tumors?|organizing|necrotizing|keratinizing|decidualized|artifacts?|hemorrhag\w*|hemosiderin|edema\w*|molding|hybridization|cytologic|hyalinized|characterize[sd]?|calibers?|fibers?|nevus|nevi)\b/i;

function imageDimensions(filePath) {
  const buf = readFileSync(filePath);
  // PNG signature
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  // JPEG SOF marker scan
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
  {
    id: 'lung_carcinoma',
    dir: 'assets/reference/lung_carcinoma/',
    fields: ['histType', 'patterns', 'grade', 'stas', 'pleuralInvasion'],
    minPlacements: 30,
    minUniqueInDir: 14,
  },
  {
    id: 'skin_scc',
    dir: 'assets/reference/skin_scc/',
    fields: ['histType', 'grade', 'beyondFat', 'pni'],
    minPlacements: 18,
    minUniqueInDir: 14,
  },
  {
    id: 'melanoma',
    dir: 'assets/reference/melanoma/',
    fields: ['histType', 'ulceration', 'ihcText'],
    minPlacements: 18,
    minUniqueInDir: 16,
  },
  {
    id: 'soft_tissue_sarcoma',
    dir: 'assets/reference/soft_tissue_sarcoma/',
    fields: ['histType', 'gradeMode', 'necrosis'],
    minPlacements: 26,
    minUniqueInDir: 21,
  },
  {
    id: 'bone_tumour',
    dir: 'assets/reference/bone_tumour/',
    fields: ['histType', 'histGrade', 'cortexStatus', 'treatmentEffect', 'siteGroup'],
    minPlacements: 28,
    minUniqueInDir: 22,
  },
];

for (const target of TARGETS) {
  test(`${target.id} carries verified illustrated galleries with clean single-frame assets, British English, and zero orphans`, () => {
    const entry = registry[target.id];
    assert.ok(entry?.schema, `schema ${target.id} exists`);
    const { schema, generator } = entry;
    const fieldMap = new Map(schema.fields.map((f) => [f.id, f]));
    let placements = 0;
    const usedInDir = new Set();

    for (const fid of target.fields) {
      const f = fieldMap.get(fid);
      assert.ok(f, `${target.id}.${fid} exists`);
      assert.ok(f.reference, `${target.id}.${fid} carries a reference gallery`);
      assert.ok(Array.isArray(f.reference.groups) && f.reference.groups.length >= 2, `${target.id}.${fid} has at least 2 groups`);

      for (const text of [f.reference.title, f.reference.intro]) {
        if (text) assert.doesNotMatch(text, AMERICAN_SPELLING_RE, `${target.id}.${fid} uses British English: ${text}`);
      }

      for (const g of f.reference.groups) {
        assert.ok(g.heading && g.heading.trim(), `${target.id}.${fid} group has heading`);
        assert.doesNotMatch(g.heading, AMERICAN_SPELLING_RE, `${target.id}.${fid} heading uses British English: ${g.heading}`);
        assert.ok(Array.isArray(g.points) && g.points.length >= 1, `${target.id}.${fid} (${g.heading}) has points`);
        for (const pt of g.points) {
          assert.doesNotMatch(pt, AMERICAN_SPELLING_RE, `${target.id}.${fid} point uses British English: ${pt}`);
        }
        assert.ok(Array.isArray(g.images) && g.images.length >= 1, `${target.id}.${fid} (${g.heading}) has at least 1 image`);

        for (const l of g.links || []) {
          assert.ok(l.label && l.label.trim(), `${target.id}.${fid} link has label`);
          assert.match(l.url || '', /^https:\/\//, `${target.id}.${fid} link has https:// url`);
        }

        for (const im of g.images) {
          const full = path.join(root, im.src);
          assert.ok(existsSync(full), `${target.id}.${fid}: missing ${im.src}`);
          const bytes = statSync(full).size;
          assert.ok(bytes > 0 && bytes <= 150 * 1024, `${im.src} is ${(bytes / 1024).toFixed(1)} KB (must be <= 150 KB)`);

          const { width, height } = imageDimensions(full);
          assert.ok(width >= 380 && width <= 900 && height <= 900, `${im.src} dimensions ${width}x${height} must have 380 <= w <= 900 and h <= 900`);
          const ratio = width / height;
          assert.ok(ratio >= 0.55 && ratio <= 2.0, `${im.src} aspect ratio ${ratio.toFixed(2)} must be within 0.55..2.0`);

          assert.ok(im.caption && im.caption.trim(), `${im.src} has caption`);
          assert.doesNotMatch(im.caption, AMERICAN_SPELLING_RE, `${im.src} caption uses British English: ${im.caption}`);
          assert.ok(im.credit && im.credit.trim(), `${im.src} has credit`);
          assert.match(im.license || '', OPEN_LICENSE_RE, `${im.src} carries open licence (${im.license})`);
          assert.match(im.url || '', /^https:\/\//, `${im.src} carries https:// source url`);

          placements += 1;
          if (im.src.startsWith(target.dir)) usedInDir.add(im.src.slice(target.dir.length));
        }
      }
    }

    assert.ok(placements >= target.minPlacements, `${target.id} has ${placements} image placements (expected >= ${target.minPlacements})`);
    const onDisk = readdirSync(path.join(root, target.dir)).sort();
    assert.ok(onDisk.length >= target.minUniqueInDir, `${target.dir} holds ${onDisk.length} files (expected >= ${target.minUniqueInDir})`);
    assert.deepEqual([...usedInDir].sort(), onDisk, `every file in ${target.dir} is referenced with no orphans`);

    // Reference prose and captions must never leak into generated reports.
    const c = createCase(schema, 1);
    c.options = { ...c.options, ...(schema.example?.options || {}) };
    c.parts[0].values = { ...c.parts[0].values, ...(schema.example?.parts?.[0]?.values || {}) };
    const out = generate(schema, generator, c);
    for (const fid of target.fields) {
      const ref = fieldMap.get(fid).reference;
      for (const txt of [ref.intro, ...ref.groups.flatMap((g) => [...g.points, ...g.images.map((im) => im.caption)])]) {
        assert.ok(!out.report.includes(txt), `${target.id}.${fid} reference text leaked into report`);
      }
    }
  });
}

test('lung_carcinoma reuses verified lung_biopsy images alongside dedicated resection-specific photos', () => {
  const schema = registry.lung_carcinoma.schema;
  const srcs = new Set(
    schema.fields.flatMap((f) => (f.reference?.groups || []).flatMap((g) => (g.images || []).map((im) => im.src))),
  );
  const reused = [...srcs].filter((s) => s.startsWith('assets/reference/lung_biopsy/'));
  const resection = [...srcs].filter((s) => s.startsWith('assets/reference/lung_carcinoma/'));
  assert.ok(reused.length >= 10, `expected >= 10 reused lung_biopsy images, got ${reused.length}`);
  assert.ok(resection.length >= 14, `expected >= 14 dedicated lung_carcinoma images, got ${resection.length}`);
});

test('melanoma replaces the legacy 5-panel dermoscopy/confocal composite mel_ssm.jpg with clean single-frame histology', () => {
  const schema = registry.melanoma.schema;
  const allImgs = schema.fields.flatMap((f) => (f.reference?.groups || []).flatMap((g) => g.images || []));
  const ssm = allImgs.find((im) => im.src === 'assets/reference/melanoma/mel_ssm.jpg');
  assert.ok(ssm, 'mel_ssm.jpg is referenced');
  assert.doesNotMatch(ssm.url, /dermoscopy|reflectance_confocal/i, 'mel_ssm.jpg no longer cites the 5-panel dermoscopy/confocal composite');
  assert.doesNotMatch(ssm.caption, /dermoscopy|confocal/i, 'mel_ssm.jpg caption describes pure H&E histology');
});

test('bone_tumour preserves all 10 original reference files and fills all 20 groups across its 5 galleries', () => {
  const schema = registry.bone_tumour.schema;
  const originalTen = [
    'adamantinoma.jpg',
    'chondrosarcoma_dediff.jpg',
    'chondrosarcoma_mesench.jpg',
    'chordoma.jpg',
    'ewing_sarcoma.jpg',
    'gct_bone.jpg',
    'osteoblastoma.jpg',
    'osteosarcoma_conv.jpg',
    'osteosarcoma_parosteal.jpg',
    'osteosarcoma_small_cell.jpg',
  ];
  const onDisk = new Set(readdirSync(path.join(root, 'assets/reference/bone_tumour')));
  for (const name of originalTen) {
    assert.ok(onDisk.has(name), `preserved original bone_tumour file: ${name}`);
  }
  const refFields = schema.fields.filter((f) => f.reference);
  assert.equal(refFields.length, 5, '5 gallery panels on bone_tumour');
  const groups = refFields.flatMap((f) => f.reference.groups);
  assert.equal(groups.length, 20, '20 groups total across bone_tumour galleries');
  assert.equal(groups.filter((g) => !(g.images && g.images.length)).length, 0, 'zero empty groups remaining in bone_tumour');
});
