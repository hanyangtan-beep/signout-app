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
const AMERICAN_SPELLING_RE = /\b(tumors?|organizing|necrotizing|keratinizing|decidualized|artifacts?|hemorrhag\w*|hemosiderin|hemangioma\w*|edema\w*|molding|hybridization|cytologic|histologic|hyalinized|characterize[sd]?|calibers?|fibers?|nevus|nevi|seborrheic|ischemic|polarized|localized)\b/i;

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
    id: 'skin_excision',
    dir: 'assets/reference/skin_excision/',
    fields: ['diagnosis', 'pni'],
    minPlacements: 24,
    minUniqueInDir: 16,
  },
  {
    id: 'breast_excision',
    dir: 'assets/reference/breast_excision/',
    fields: ['result', 'biopsySite', 'calcification', 'margins'],
    minPlacements: 30,
    minUniqueInDir: 9,
  },
  {
    id: 'turbt',
    dir: 'assets/reference/turbt/',
    fields: ['neoplasm', 'invasion', 'muscularisPropria', 'variant', 'cystitis'],
    minPlacements: 30,
    minUniqueInDir: 10,
  },
  {
    id: 'turp',
    dir: 'assets/reference/turp/',
    fields: ['hyperplasia', 'inflammation', 'basalCellHyperplasia', 'carcinoma'],
    minPlacements: 24,
    minUniqueInDir: 8,
  },
  {
    id: 'uterus_benign',
    dir: 'assets/reference/uterus_benign/',
    fields: ['leiomyoma', 'adenomyosis', 'endometrium', 'cervix', 'adnexaFindings', 'tubeFindings'],
    minPlacements: 36,
    minUniqueInDir: 15,
  },
  {
    id: 'soft_tissue_benign',
    dir: 'assets/reference/soft_tissue_benign/',
    fields: ['diagnosis', 'mdm2'],
    minPlacements: 28,
    minUniqueInDir: 16,
  },
];

for (const target of TARGETS) {
  test(`${target.id} carries verified illustrated galleries with zero empty groups, British English, and zero orphans`, () => {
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

        for (const im of g.images) {
          const full = path.join(root, im.src);
          assert.ok(existsSync(full), `${target.id}.${fid}: missing ${im.src}`);
          const bytes = statSync(full).size;
          assert.ok(bytes > 0 && bytes <= 150 * 1024, `${im.src} is ${(bytes / 1024).toFixed(1)} KB (must be <= 150 KB)`);

          const { width, height } = imageDimensions(full);
          const ratio = width / height;
          assert.ok(width >= 380, `${im.src} width ${width}px must be >= 380px`);
          assert.ok(ratio >= 0.55 && ratio <= 2.0, `${im.src} aspect ratio ${ratio.toFixed(2)} must be within 0.55..2.0`);
          if (im.src.startsWith(target.dir)) {
            assert.ok(width >= 400 && width <= 900 && height <= 900, `new image ${im.src} dimensions ${width}x${height} must satisfy 400 <= w <= 900 and h <= 900`);
            usedInDir.add(im.src.slice(target.dir.length));
          }

          assert.ok(im.caption && im.caption.trim(), `${im.src} has caption`);
          assert.doesNotMatch(im.caption, AMERICAN_SPELLING_RE, `${im.src} caption uses British English: ${im.caption}`);
          assert.ok(im.credit && im.credit.trim(), `${im.src} has credit`);
          assert.match(im.license || '', OPEN_LICENSE_RE, `${im.src} carries open licence (${im.license})`);
          assert.match(im.url || '', /^https:\/\//, `${im.src} carries https:// source url`);

          placements += 1;
        }
      }
    }

    assert.ok(placements >= target.minPlacements, `${target.id} has ${placements} image placements (expected >= ${target.minPlacements})`);
    const onDisk = readdirSync(path.join(root, target.dir)).sort();
    assert.ok(onDisk.length >= target.minUniqueInDir, `${target.dir} holds ${onDisk.length} files (expected >= ${target.minUniqueInDir})`);
    assert.deepEqual([...usedInDir].sort(), onDisk, `every file in ${target.dir} is referenced with zero orphans`);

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

test('Wave 3D benign resections reuse verified local assets alongside dedicated resection photomicrographs', () => {
  const srcsFor = (id) => new Set(
    registry[id].schema.fields.flatMap((f) => (f.reference?.groups || []).flatMap((g) => (g.images || []).map((im) => im.src))),
  );
  const countPrefix = (srcs, prefix) => [...srcs].filter((s) => s.startsWith(prefix)).length;

  assert.ok(countPrefix(srcsFor('skin_excision'), 'assets/reference/skin_scc/') >= 5, 'skin_excision reuses skin_scc assets');
  assert.ok(countPrefix(srcsFor('breast_excision'), 'assets/reference/breast_biopsy_core/') >= 12, 'breast_excision reuses breast_biopsy_core assets');
  assert.ok(countPrefix(srcsFor('breast_excision'), 'assets/reference/breast_dcis/') >= 2, 'breast_excision reuses breast_dcis assets');
  assert.ok(countPrefix(srcsFor('turbt'), 'assets/reference/bladder_carcinoma/') >= 12, 'turbt reuses bladder_carcinoma assets');
  assert.ok(countPrefix(srcsFor('turp'), 'assets/reference/prostate/') >= 12, 'turp reuses prostate assets');
  assert.ok(countPrefix(srcsFor('uterus_benign'), 'assets/reference/endometrial_biopsy/') >= 8, 'uterus_benign reuses endometrial_biopsy assets');
  assert.ok(countPrefix(srcsFor('uterus_benign'), 'assets/reference/lower_genital/') >= 2, 'uterus_benign reuses lower_genital assets');
  assert.ok(countPrefix(srcsFor('soft_tissue_benign'), 'assets/reference/soft_tissue_sarcoma/') >= 4, 'soft_tissue_benign reuses soft_tissue_sarcoma assets');
  assert.ok(countPrefix(srcsFor('soft_tissue_benign'), 'assets/reference/cns_biopsy/') >= 4, 'soft_tissue_benign reuses cns_biopsy schwannoma & SFT assets');
});
