import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll } from '../src/registry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = await loadAll();
const OPEN_LIC_RE = /^(CC0|CC BY(?:-SA)?|Public domain)/i;
const AMERICAN_RE = /\b(tumors?|edemas?|fibers?|hemorrhag\w*|estrogens?|hyalinized|calcifications?z|characterize\w*|organize\w*)\b/i;

function imageDims(filePath) {
  const buf = fs.readFileSync(filePath);
  // JPEG SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) break;
      const marker = buf[i + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      const len = buf.readUInt16BE(i + 2);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
  }
  // PNG IHDR
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  throw new Error(`Unsupported or unreadable image format: ${filePath}`);
}

test('breast_biopsy carries rich B1–B5 core biopsy and biomarker galleries alongside intact papillary galleries', () => {
  const schema = registry.breast_biopsy.schema;
  const fields = new Map(schema.fields.map((f) => [f.id, f]));
  const newGalleryFields = ['category', 'b2Lesion', 'b3Lesion', 'dcisGrade', 'invType', 'calcification', 'biomarkers'];
  const allGalleryFields = [...newGalleryFields, 'papLesion', 'papInvasion'];
  const coreDir = 'assets/reference/breast_biopsy_core/';
  const coreUsed = new Set();
  let newPlacements = 0;

  for (const id of allGalleryFields) {
    const f = fields.get(id);
    assert.ok(f && f.reference, `breast_biopsy.${id} has a reference gallery`);
    assert.ok(Array.isArray(f.reference.groups) && f.reference.groups.length >= 1, `breast_biopsy.${id} has groups`);
    const isNew = newGalleryFields.includes(id);

    for (const g of f.reference.groups) {
      assert.ok(g.heading, `breast_biopsy.${id} group has heading`);
      if (isNew) {
        assert.ok((g.images || []).length >= 1, `breast_biopsy.${id} "${g.heading}" has at least one image`);
        assert.ok(!AMERICAN_RE.test(g.heading), `breast_biopsy.${id} heading uses British English: ${g.heading}`);
        for (const pt of g.points || []) {
          assert.ok(!AMERICAN_RE.test(pt), `breast_biopsy.${id} point uses British English: ${pt}`);
        }
      }
      for (const im of g.images || []) {
        const full = path.join(root, im.src);
        assert.ok(fs.existsSync(full), `breast_biopsy.${id}: missing ${im.src}`);
        const size = fs.statSync(full).size;
        assert.ok(size <= 150 * 1024, `breast_biopsy.${id}: ${im.src} is ${(size / 1024).toFixed(1)} kB (> 150 kB)`);
        assert.ok(im.caption && im.credit, `breast_biopsy.${id}: ${im.src} has caption and credit`);
        assert.match(im.license, OPEN_LIC_RE, `breast_biopsy.${id}: ${im.src} has open licence (${im.license})`);
        assert.match(im.url, /^https:\/\//, `breast_biopsy.${id}: ${im.src} has https url`);
        if (isNew) {
          assert.ok(!AMERICAN_RE.test(im.caption), `breast_biopsy.${id}: caption uses British English: ${im.caption}`);
          const { w, h } = imageDims(full);
          const ratio = w / h;
          assert.ok(w >= 380, `breast_biopsy.${id}: ${im.src} width ${w}px < 380px`);
          assert.ok(ratio >= 0.55 && ratio <= 2.0, `breast_biopsy.${id}: ${im.src} aspect ratio ${ratio.toFixed(2)} outside 0.55..2.0`);
          newPlacements += 1;
        }
        if (im.src.startsWith(coreDir)) coreUsed.add(im.src.slice(coreDir.length));
      }
    }
  }

  assert.ok(newPlacements >= 30, `breast_biopsy new galleries hold ${newPlacements} placements`);
  const onDisk = fs.readdirSync(path.join(root, coreDir)).sort();
  assert.deepEqual([...coreUsed].sort(), onDisk, 'every file in assets/reference/breast_biopsy_core/ is referenced with zero orphans');
});

test('cns_biopsy carries comprehensive neuropathology biopsy and smear galleries across all key tumour families and mimics', () => {
  const schema = registry.cns_biopsy.schema;
  const fields = new Map(schema.fields.map((f) => [f.id, f]));
  const expectedFields = ['finding', 'mgSubtype', 'sftPattern', 'features', 'ihc', 'swIhc', 'metType', 'lyIhc', 'demyIhc'];
  const cnsDir = 'assets/reference/cns_biopsy/';
  const cnsUsed = new Set();
  let placements = 0;

  for (const id of expectedFields) {
    const f = fields.get(id);
    assert.ok(f && f.reference, `cns_biopsy.${id} has a reference gallery`);
    assert.ok(Array.isArray(f.reference.groups) && f.reference.groups.length >= 1, `cns_biopsy.${id} has groups`);
    for (const g of f.reference.groups) {
      assert.ok(g.heading, `cns_biopsy.${id} group has heading`);
      assert.ok((g.images || []).length >= 1, `cns_biopsy.${id} "${g.heading}" has at least one image`);
      assert.ok(!AMERICAN_RE.test(g.heading), `cns_biopsy.${id} heading uses British English: ${g.heading}`);
      for (const pt of g.points || []) {
        assert.ok(!AMERICAN_RE.test(pt), `cns_biopsy.${id} point uses British English: ${pt}`);
      }
      for (const im of g.images || []) {
        const full = path.join(root, im.src);
        assert.ok(fs.existsSync(full), `cns_biopsy.${id}: missing ${im.src}`);
        const size = fs.statSync(full).size;
        assert.ok(size <= 150 * 1024, `cns_biopsy.${id}: ${im.src} is ${(size / 1024).toFixed(1)} kB (> 150 kB)`);
        const { w, h } = imageDims(full);
        const ratio = w / h;
        assert.ok(w >= 380, `cns_biopsy.${id}: ${im.src} width ${w}px < 380px`);
        assert.ok(ratio >= 0.55 && ratio <= 2.0, `cns_biopsy.${id}: ${im.src} aspect ratio ${ratio.toFixed(2)} outside 0.55..2.0`);
        assert.ok(im.caption && im.credit, `cns_biopsy.${id}: ${im.src} has caption and credit`);
        assert.ok(!AMERICAN_RE.test(im.caption), `cns_biopsy.${id}: caption uses British English: ${im.caption}`);
        assert.match(im.license, OPEN_LIC_RE, `cns_biopsy.${id}: ${im.src} has open licence (${im.license})`);
        assert.match(im.url, /^https:\/\//, `cns_biopsy.${id}: ${im.src} has https url`);
        placements += 1;
        if (im.src.startsWith(cnsDir)) cnsUsed.add(im.src.slice(cnsDir.length));
      }
    }
  }

  assert.equal(fields.get('finding').reference.groups.length, 4, 'finding overview covers all four neuropathology families');
  assert.ok(placements >= 35, `cns_biopsy galleries hold ${placements} placements`);
  const onDisk = fs.readdirSync(path.join(root, cnsDir)).sort();
  assert.deepEqual([...cnsUsed].sort(), onDisk, 'every file in assets/reference/cns_biopsy/ is referenced with zero orphans');
});
