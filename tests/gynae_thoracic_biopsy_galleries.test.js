import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll } from '../src/registry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = await loadAll();

const OPEN_LICENSE_RE = /^(CC0|CC BY(?:-SA)?|Public domain)/i;
const AMERICAN_SPELLING_RE = /\b(tumors?|organizing|necrotizing|keratinizing|decidualized|artifacts?|hemorrhag\w*|hemosiderin|edema\w*|molding|hybridization|cytologic)\b/i;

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
    id: 'endometrial_biopsy',
    dir: 'assets/reference/endometrial_biopsy/',
    fields: ['phase', 'polyp', 'hyperplasia', 'carcinoma'],
    minPlacements: 24,
  },
  {
    id: 'lung_biopsy',
    dir: 'assets/reference/lung_biopsy/',
    fields: ['neoplasia', 'adenoPattern', 'benign', 'granuloma', 'organisms'],
    minPlacements: 24,
  },
  {
    id: 'nasopharyngeal_biopsy',
    dir: 'assets/reference/nasopharyngeal_biopsy/',
    fields: ['finding', 'eber'],
    minPlacements: 7,
  },
  {
    id: 'peritoneal_nodule',
    dir: 'assets/reference/peritoneal_nodule/',
    fields: ['dx', 'carcinomaType'],
    minPlacements: 18,
  },
];

for (const target of TARGETS) {
  test(`${target.id} carries verified illustrated galleries with clean single-frame assets and no orphans`, () => {
    const schema = registry[target.id]?.schema;
    assert.ok(schema, `schema ${target.id} exists`);
    const fieldMap = new Map(schema.fields.map((f) => [f.id, f]));
    let placements = 0;
    const usedInDir = new Set();

    for (const fid of target.fields) {
      const f = fieldMap.get(fid);
      assert.ok(f, `${target.id}.${fid} exists`);
      assert.ok(f.type === 'select' || f.type === 'multiselect', `${target.id}.${fid} is select or multiselect`);
      assert.ok(f.reference, `${target.id}.${fid} carries a reference gallery`);
      assert.ok(Array.isArray(f.reference.groups) && f.reference.groups.length >= 2, `${target.id}.${fid} has at least 2 groups`);

      for (const text of [f.reference.title, f.reference.intro]) {
        if (text) assert.doesNotMatch(text, AMERICAN_SPELLING_RE, `${target.id}.${fid} uses British English`);
      }

      for (const g of f.reference.groups) {
        assert.ok(g.heading && g.heading.trim(), `${target.id}.${fid} group has heading`);
        assert.doesNotMatch(g.heading, AMERICAN_SPELLING_RE, `${target.id}.${fid} heading uses British English`);
        for (const pt of g.points || []) {
          assert.doesNotMatch(pt, AMERICAN_SPELLING_RE, `${target.id}.${fid} point uses British English: ${pt}`);
        }
        assert.ok(Array.isArray(g.images) && g.images.length >= 1, `${target.id}.${fid} (${g.heading}) has at least 1 image`);

        for (const im of g.images) {
          const full = path.join(root, im.src);
          assert.ok(existsSync(full), `${target.id}.${fid}: missing ${im.src}`);
          const bytes = statSync(full).size;
          assert.ok(bytes <= 150 * 1024, `${im.src} is ${(bytes / 1024).toFixed(1)} KB (must be <= 150 KB)`);

          const { width, height } = imageDimensions(full);
          assert.ok(width >= 380, `${im.src} width ${width}px must be >= 380px`);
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
    assert.deepEqual([...usedInDir].sort(), onDisk, `every file in ${target.dir} is referenced with no orphans`);
  });
}
