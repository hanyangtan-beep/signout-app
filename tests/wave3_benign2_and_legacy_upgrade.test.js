import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll } from '../src/registry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = await loadAll();

const OPEN_LIC_RE = /^(CC0|CC BY(?:-SA)?|Public domain|NIH|TCGA|Open access)/i;
const RESTRICTED_LIC_RE = /\b(NC|ND)\b/i;
const AMERICAN_RE = /\b(tumors?|edemas?|edematous|fibers?|hemorrhag\w*|hemosiderin|estrogens?|esophag\w*|hyalinized|artifact\w*|characterize\w*|organize\w*|anatomic\b|histologic\b|etiolog\w*|fetal\b|fetus\w*|goiters?|mucoceles?|necrotizing|keratinizing|parakeratinized|luteinized)\b/i;

function imageDims(filePath) {
  const buf = fs.readFileSync(filePath);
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
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  throw new Error(`Unsupported or unreadable image format: ${filePath}`);
}

const BENIGN_TEMPLATES = [
  {
    id: 'placenta',
    fields: ['membraneLayers', 'chorioamnionitis', 'fetalResponse', 'mvm', 'fvm', 'villitis'],
    folder: 'assets/reference/placenta/',
    minPlacements: 16,
  },
  {
    id: 'ovarian_cyst',
    fields: ['cystType', 'tubeFindings'],
    folder: 'assets/reference/ovarian_cyst/',
    minPlacements: 18,
  },
  {
    id: 'adnexa_benign',
    fields: ['tubeFindings', 'p53Pattern', 'ovaryFindings'],
    folder: 'assets/reference/adnexa_benign/',
    minPlacements: 18,
  },
  {
    id: 'thyroid_benign',
    fields: ['diagnosis', 'noduleCapsule', 'thyroiditis'],
    folder: 'assets/reference/thyroid_benign/',
    minPlacements: 18,
  },
  {
    id: 'salivary_benign',
    fields: ['lesion'],
    folder: 'assets/reference/salivary_benign/',
    minPlacements: 11,
  },
  {
    id: 'nasal_polyps',
    fields: ['lesion', 'fungus'],
    folder: 'assets/reference/nasal_polyps/',
    minPlacements: 12,
  },
  {
    id: 'jaw_cyst',
    fields: ['cystType', 'tumourSubtype'],
    folder: 'assets/reference/jaw_cyst/',
    minPlacements: 8,
  },
];

for (const cfg of BENIGN_TEMPLATES) {
  test(`${cfg.id}: illustrated benign resection galleries have zero empty groups, crisp single-frame images, British English, valid attribution, and zero orphans`, () => {
    const schema = registry[cfg.id].schema;
    const fields = new Map(schema.fields.map((f) => [f.id, f]));
    const usedInFolder = new Set();
    let placements = 0;

    for (const fieldId of cfg.fields) {
      const f = fields.get(fieldId);
      assert.ok(f && f.reference, `${cfg.id}.${fieldId} has a reference gallery`);
      assert.ok(f.reference.title, `${cfg.id}.${fieldId} has title`);
      assert.ok(!AMERICAN_RE.test(f.reference.title), `${cfg.id}.${fieldId} title uses British English: ${f.reference.title}`);
      if (f.reference.intro) {
        assert.ok(!AMERICAN_RE.test(f.reference.intro), `${cfg.id}.${fieldId} intro uses British English: ${f.reference.intro}`);
      }
      assert.ok(Array.isArray(f.reference.groups) && f.reference.groups.length >= 1, `${cfg.id}.${fieldId} has groups`);

      for (const g of f.reference.groups) {
        assert.ok(g.heading, `${cfg.id}.${fieldId} group has heading`);
        assert.ok(!AMERICAN_RE.test(g.heading), `${cfg.id}.${fieldId} heading uses British English: ${g.heading}`);
        assert.ok(Array.isArray(g.points) && g.points.length >= 1, `${cfg.id}.${fieldId} "${g.heading}" has diagnostic points`);
        for (const pt of g.points) {
          assert.ok(!AMERICAN_RE.test(pt), `${cfg.id}.${fieldId} "${g.heading}" point uses British English: ${pt}`);
        }
        assert.ok(Array.isArray(g.images) && g.images.length >= 1, `${cfg.id}.${fieldId} "${g.heading}" has >=1 image (zero empty groups)`);

        for (const im of g.images) {
          placements += 1;
          const full = path.join(root, im.src);
          assert.ok(fs.existsSync(full), `${cfg.id}.${fieldId}: missing ${im.src}`);
          const size = fs.statSync(full).size;
          assert.ok(size > 0 && size <= 150 * 1024, `${cfg.id}.${fieldId}: ${im.src} is ${(size / 1024).toFixed(1)} kB (> 150 kB)`);
          assert.ok(im.caption && im.credit, `${cfg.id}.${fieldId}: ${im.src} has caption and credit`);
          assert.match(im.license, OPEN_LIC_RE, `${cfg.id}.${fieldId}: ${im.src} has open licence (${im.license})`);
          assert.ok(!RESTRICTED_LIC_RE.test(im.license), `${cfg.id}.${fieldId}: ${im.src} forbids NC/ND (${im.license})`);
          assert.match(im.url, /^https:\/\//, `${cfg.id}.${fieldId}: ${im.src} has https url`);
          assert.ok(!AMERICAN_RE.test(im.caption), `${cfg.id}.${fieldId}: caption uses British English: ${im.caption}`);

          if (im.src.startsWith(cfg.folder)) {
            usedInFolder.add(im.src.slice(cfg.folder.length));
            const { w, h } = imageDims(full);
            const ar = w / h;
            assert.ok(w >= 380 && h >= 240, `${cfg.id}.${fieldId}: ${im.src} dimensions ${w}x${h} below 380x240`);
            assert.ok(w <= 900 && h <= 900, `${cfg.id}.${fieldId}: ${im.src} exceeds 900px (${w}x${h})`);
            assert.ok(ar >= 0.55 && ar <= 2.0, `${cfg.id}.${fieldId}: ${im.src} aspect ratio ${ar.toFixed(2)} outside 0.55..2.0`);
          }
        }
      }
    }

    assert.ok(placements >= cfg.minPlacements, `${cfg.id}: expected >= ${cfg.minPlacements} placements, got ${placements}`);
    const onDisk = fs.readdirSync(path.join(root, cfg.folder)).filter((x) => /\.(jpe?g|png|webp)$/i.test(x)).sort();
    assert.deepEqual([...usedInFolder].sort(), onDisk, `every file in ${cfg.folder} is referenced with zero orphans`);
  });
}

const LEGACY_UPGRADES = [
  {
    schemaId: 'endometrial_carcinoma',
    folder: 'assets/reference/endometrium/',
    files: [
      'type_lcnec_abc.jpg',
      'type_scnec_cytology.jpg',
      'grade1_squamous_not_solid.jpg',
      'grade2_under50_solid.jpg',
      'grade3_microacinar.jpg',
      'diff_squamous_extensive.jpg',
      'nuclear_grade3_glandular.jpg',
    ],
  },
  {
    schemaId: 'ibd_biopsy',
    folder: 'assets/reference/ibd_biopsy/',
    files: [
      'indefinite_dysplasia_uc.jpg',
      'basal_plasmacytosis_deroche.jpg',
      'drug_apoptotic_colopathy.jpg',
      'uc_flat_lgd.jpg',
      'reactive_maturation_uc.jpg',
      'uc_hgd.jpg',
    ],
  },
  {
    schemaId: 'prostate_biopsy',
    folder: 'assets/reference/prostate/',
    files: [
      'crib_large_complex.jpg',
      'idcp_vs_inv_34be12.jpg',
      'idcp_vs_inv_merging.jpg',
      'idcp_vs_pin_florid.jpg',
      'idcp_vs_pin_p63.jpg',
      'idcp_vs_pin_pten.jpg',
      'idcp_vs_pin_pten_loss.jpg',
    ],
  },
  {
    schemaId: 'liver_lesion_biopsy',
    folder: 'assets/reference/liver_lesion_biopsy/',
    files: [
      'hca_hnf1a_lfabp.jpg',
      'hca_inflammatory_saa.jpg',
      'hca_bcatenin_gs.jpg',
    ],
  },
];

for (const cfg of LEGACY_UPGRADES) {
  test(`legacy upgrade (${cfg.schemaId}): all upgraded files are >= 380x240, 0.55..2.0 AR, <= 150 kB, attributed in British English, and no <300px wide or <200px tall images remain`, () => {
    const schema = registry[cfg.schemaId].schema;
    const targetSrcs = new Set(cfg.files.map((f) => `${cfg.folder}${f}`));
    const seen = new Set();

    // 1. Check every upgraded file on disk
    for (const fname of cfg.files) {
      const full = path.join(root, cfg.folder, fname);
      assert.ok(fs.existsSync(full), `missing upgraded file ${cfg.folder}${fname}`);
      const size = fs.statSync(full).size;
      assert.ok(size > 0 && size <= 150 * 1024, `${cfg.folder}${fname} is ${(size / 1024).toFixed(1)} kB (> 150 kB)`);
      const { w, h } = imageDims(full);
      const ar = w / h;
      assert.ok(w >= 380 && h >= 240, `${cfg.folder}${fname} is ${w}x${h} (< 380x240)`);
      assert.ok(ar >= 0.55 && ar <= 2.0, `${cfg.folder}${fname} aspect ratio ${ar.toFixed(2)} outside 0.55..2.0`);
    }

    // 2. Check NO file in the folder remains < 300px wide or < 200px tall
    for (const fname of fs.readdirSync(path.join(root, cfg.folder))) {
      if (!/\.(jpe?g|png|webp)$/i.test(fname)) continue;
      const { w, h } = imageDims(path.join(root, cfg.folder, fname));
      assert.ok(w >= 300 && h >= 200, `${cfg.folder}${fname} still low-res (${w}x${h})`);
    }

    // 3. Check schema metadata for every reference to the upgraded files
    for (const f of schema.fields) {
      for (const g of f.reference?.groups || []) {
        for (const im of g.images || []) {
          if (!targetSrcs.has(im.src)) continue;
          seen.add(im.src);
          assert.ok(im.caption && im.credit, `${cfg.schemaId}.${f.id}: ${im.src} has caption and credit`);
          assert.match(im.license, OPEN_LIC_RE, `${cfg.schemaId}.${f.id}: ${im.src} has open licence (${im.license})`);
          assert.ok(!RESTRICTED_LIC_RE.test(im.license), `${cfg.schemaId}.${f.id}: ${im.src} forbids NC/ND (${im.license})`);
          assert.match(im.url, /^https:\/\//, `${cfg.schemaId}.${f.id}: ${im.src} has https url`);
          assert.ok(!AMERICAN_RE.test(im.caption), `${cfg.schemaId}.${f.id}: upgraded caption uses British English: ${im.caption}`);
        }
      }
    }

    assert.equal(seen.size, targetSrcs.size, `${cfg.schemaId}: all ${targetSrcs.size} upgraded files referenced in schema`);
  });
}
