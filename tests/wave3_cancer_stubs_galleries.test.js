// Wave 3B: Upgraded reference galleries across 17 paediatric, thoracic, CNS,
// GU, endocrine & gynae cancer resection templates.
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
const AMERICAN_SPELLING_RE = /\b(tumors?|organizing|necrotizing|keratinizing|decidualized|artifacts?|hemorrhag\w*|hemosiderin|edema\w*|molding|hybridization|cytologic|histologic|hyalinized|characterize[sd]?|calibers?|fibers?|nevus|nevi|pediatric|favorable|unfavorable|esophag\w*|gynecolog\w*|pheochromocytoma)\b/i;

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
  { id: 'mesothelioma', panels: 1, minPlacements: 6, files: 6 },
  { id: 'thymic_tumour', panels: 1, minPlacements: 8, files: 8 },
  { id: 'meningioma', panels: 1, minPlacements: 8, files: 8 },
  { id: 'ewing_sarcoma', panels: 1, minPlacements: 6, files: 5 },
  { id: 'rhabdomyosarcoma', panels: 1, minPlacements: 6, files: 6 },
  { id: 'extragonadal_gct', panels: 1, minPlacements: 6, files: 6 },
  { id: 'neuroblastoma', panels: 1, minPlacements: 7, files: 7 },
  { id: 'wilms_tumour', panels: 1, minPlacements: 6, files: 6 },
  { id: 'hepatoblastoma', panels: 4, minPlacements: 10, files: 8 },
  { id: 'testis_tumour', panels: 1, minPlacements: 8, files: 8 },
  { id: 'penile_carcinoma', panels: 1, minPlacements: 8, files: 8 },
  { id: 'urethral_carcinoma', panels: 1, minPlacements: 6, files: 6 },
  { id: 'adrenal_cortical_carcinoma', panels: 1, minPlacements: 6, files: 6 },
  { id: 'pheochromocytoma', panels: 1, minPlacements: 6, files: 6 },
  { id: 'uterine_sarcoma', panels: 1, minPlacements: 10, files: 9 },
  { id: 'vaginal_carcinoma', panels: 1, minPlacements: 8, files: 7 },
  { id: 'gtd', panels: 1, minPlacements: 7, files: 7 },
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
      assert.match(ref.note || '', /own ExpertPath login/, `${target.id}.${f.id} preserves ExpertPath note`);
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
          assert.ok(l.label.startsWith('ExpertPath: '), `${target.id}.${f.id} link has ExpertPath prefix: ${l.label}`);
          assert.match(l.url || '', /^https:\/\/app\.expertpath\.com\//, `${target.id}.${f.id} ExpertPath https url`);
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

test('Wave 3B hygiene: replaces legacy non-histology images in gtd (aircraft) and hepatoblastoma (CT scan)', () => {
  const gtdImgs = registry.gtd.schema.fields.flatMap((f) => (f.reference?.groups || []).flatMap((g) => g.images || []));
  const pstt = gtdImgs.find((im) => im.src === 'assets/reference/gtd/pstt.jpg');
  assert.ok(pstt, 'gtd/pstt.jpg is referenced');
  assert.doesNotMatch(pstt.url, /G-PSST|33068002045/i, 'gtd/pstt.jpg no longer cites the Hawker Hunter aircraft');

  const hbImgs = registry.hepatoblastoma.schema.fields.flatMap((f) => (f.reference?.groups || []).flatMap((g) => g.images || []));
  const mixed = hbImgs.find((im) => im.src === 'assets/reference/hepatoblastoma/hb_mixed_mesenchymal.jpg');
  assert.ok(mixed, 'hepatoblastoma/hb_mixed_mesenchymal.jpg is referenced');
  assert.doesNotMatch(mixed.url, /Adult_Hepatoblastoma_with_rhabdoid_features/i, 'hb_mixed_mesenchymal.jpg no longer cites the abdominal CT scan');

  // Verify all 4 hepatoblastoma panels (including treatmentEffect, ini1, marginStatus) have images
  const hbPanels = registry.hepatoblastoma.schema.fields.filter((f) => f.reference);
  assert.equal(hbPanels.length, 4, 'hepatoblastoma keeps all 4 panels');
  for (const p of hbPanels) {
    for (const g of p.reference.groups) {
      assert.ok(g.images && g.images.length >= 1, `hepatoblastoma.${p.id} (${g.heading}) has >= 1 image`);
    }
  }
});
