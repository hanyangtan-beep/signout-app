import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll } from '../src/registry.js';
import { BIOMARKER_FIELD_MAP } from '../generators/breast_biomarkers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = await loadAll();
const OPEN_LIC_RE = /^(CC0|CC BY(?:-SA)?|Public domain)/i;
const AMERICAN_RE = /\b(tumors?|edemas?|fibers?|hemorrhag\w*|estrogens?|hyalinized|characterize\w*|organize\w*|color\w*|artifact\w*|keratiniz\w*|vasculariz\w*|necrotiz\w*|canceriz\w*|luteiniz\w*|immunoreactive\s+color)\b/i;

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

const TEMPLATES = [
  {
    key: 'breast_carcinoma',
    ownDir: 'assets/reference/breast_carcinoma/',
    expectedFields: ['histType', 'tubule', 'nuclear', 'mitotic', 'lvi', 'treatmentEffect', 'biomarkers'],
    minPlacements: 35,
  },
  {
    key: 'breast_dcis',
    ownDir: 'assets/reference/breast_dcis/',
    expectedFields: ['histType', 'dcisPatterns', 'dcisGrade', 'microcalcs', 'nipple'],
    minPlacements: 20,
  },
  {
    key: 'phyllodes',
    ownDir: 'assets/reference/phyllodes/',
    expectedFields: ['histType', 'stromalCellularity', 'stromalAtypia', 'stromalOvergrowth', 'tumourBorder', 'heterologous'],
    minPlacements: 20,
  },
  {
    key: 'ovary_ft_peritoneum',
    ownDir: 'assets/reference/ovary_ft_peritoneum/',
    expectedFields: ['histType', 'solidPct', 'mucinousGrade', 'p53', 'tubalMucosa', 'crs'],
    minPlacements: 30,
  },
  {
    key: 'cervical_carcinoma',
    ownDir: 'assets/reference/cervical_carcinoma/',
    expectedFields: ['histType', 'p16', 'silva', 'lvi', 'adjacent'],
    minPlacements: 25,
  },
];

for (const cfg of TEMPLATES) {
  test(`${cfg.key} carries comprehensive, single-frame British English reference galleries with zero orphans`, () => {
    const schema = registry[cfg.key].schema;
    const fields = new Map(schema.fields.map((f) => [f.id, f]));
    const ownUsed = new Set();
    let placements = 0;

    for (const id of cfg.expectedFields) {
      const f = fields.get(id);
      assert.ok(f && f.reference, `${cfg.key}.${id} has a reference gallery`);
      assert.ok(f.reference.title, `${cfg.key}.${id} has a gallery title`);
      assert.ok(!AMERICAN_RE.test(f.reference.title), `${cfg.key}.${id} title uses British English: ${f.reference.title}`);
      if (f.reference.intro) {
        assert.ok(!AMERICAN_RE.test(f.reference.intro), `${cfg.key}.${id} intro uses British English: ${f.reference.intro}`);
      }
      assert.ok(Array.isArray(f.reference.groups) && f.reference.groups.length >= 1, `${cfg.key}.${id} has groups`);

      for (const g of f.reference.groups) {
        assert.ok(g.heading, `${cfg.key}.${id} group has heading`);
        assert.ok((g.images || []).length >= 1, `${cfg.key}.${id} "${g.heading}" has at least one image`);
        assert.ok(!AMERICAN_RE.test(g.heading), `${cfg.key}.${id} heading uses British English: ${g.heading}`);
        for (const pt of g.points || []) {
          assert.ok(!AMERICAN_RE.test(pt), `${cfg.key}.${id} point uses British English: ${pt}`);
        }
        for (const im of g.images || []) {
          const full = path.join(root, im.src);
          assert.ok(fs.existsSync(full), `${cfg.key}.${id}: missing ${im.src}`);
          const size = fs.statSync(full).size;
          assert.ok(size <= 150 * 1024, `${cfg.key}.${id}: ${im.src} is ${(size / 1024).toFixed(1)} kB (> 150 kB)`);
          const { w, h } = imageDims(full);
          const ratio = w / h;
          assert.ok(w >= 380, `${cfg.key}.${id}: ${im.src} width ${w}px < 380px`);
          assert.ok(ratio >= 0.55 && ratio <= 2.0, `${cfg.key}.${id}: ${im.src} aspect ratio ${ratio.toFixed(2)} outside 0.55..2.0`);
          assert.ok(im.caption && im.credit, `${cfg.key}.${id}: ${im.src} has caption and credit`);
          assert.ok(!AMERICAN_RE.test(im.caption), `${cfg.key}.${id}: caption uses British English: ${im.caption}`);
          assert.match(im.license, OPEN_LIC_RE, `${cfg.key}.${id}: ${im.src} has open licence (${im.license})`);
          assert.match(im.url, /^https:\/\//, `${cfg.key}.${id}: ${im.src} has https url`);
          placements += 1;
          if (im.src.startsWith(cfg.ownDir)) ownUsed.add(im.src.slice(cfg.ownDir.length));
        }
      }
    }

    assert.ok(placements >= cfg.minPlacements, `${cfg.key} galleries hold ${placements} placements (>= ${cfg.minPlacements})`);
    const onDisk = fs.readdirSync(path.join(root, cfg.ownDir)).sort();
    assert.ok(onDisk.length >= 8, `${cfg.key} owns at least 8 fresh images on disk`);
    assert.deepEqual([...ownUsed].sort(), onDisk, `every file in ${cfg.ownDir} is referenced with zero orphans`);
  });
}

test('breast_carcinoma and breast_dcis leave all 22 shared BIOMARKER_FIELD_MAP fields untouched', () => {
  const sharedIds = new Set(Object.values(BIOMARKER_FIELD_MAP));
  assert.equal(sharedIds.size, 22, 'BIOMARKER_FIELD_MAP covers 22 shared fields');
  for (const key of ['breast_carcinoma', 'breast_dcis']) {
    const schema = registry[key].schema;
    for (const f of schema.fields) {
      if (sharedIds.has(f.id)) {
        assert.equal(f.reference, undefined, `${key}.${f.id} is a shared biomarker field and must not carry a reference block`);
      }
    }
  }
});
