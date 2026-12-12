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
const AMERICAN_RE = /\b(tumors?|edemas?|fibers?|hemorrhag\w*|estrogens?|esophag\w*|hyalinized|artifact\w*|characterize\w*|organize\w*|anatomic\b|histologic\b)\b/i;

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

const NEW_ASSET_SETS = {
  kidney_carcinoma: new Set([
    'rcc_grade1.jpg',
    'rcc_grade2.jpg',
    'rcc_gross_nephrectomy.jpg',
    'rcc_medullary.jpg',
    'rcc_perinephric_gross.jpg',
    'rcc_rhabdoid.jpg',
    'rcc_sarcomatoid.jpg',
    'rcc_tfe3_translocation.jpg',
  ]),
  bladder_carcinoma: new Set([
    'bladder_adeno.jpg',
    'bladder_scc.jpg',
    'bladder_small_cell.jpg',
    'uc_high_grade.jpg',
    'uc_positive_margin.jpg',
    'uc_positive_margin_high.jpg',
    'uc_pt1_lamina_propria.jpg',
    'uc_pt2_detrusor.jpg',
    'uc_pt4a_prostate.jpg',
    'uc_pt4a_seminal_vesicle.jpg',
  ]),
  prostate_radical: new Set([
    'apical_skeletal_muscle.jpg',
    'bladder_neck_invasion.jpg',
    'epe_adipose.jpg',
    'margin_positive_ink_a.jpg',
    'margin_positive_ink_b.jpg',
    'prostate_nec.jpg',
    'sv_invasion.jpg',
  ]),
  thyroid_carcinoma: new Set([
    'angioinvasion_endothelial_ihc.jpg',
    'follicular_capsule_intact.jpg',
    'ftc_angioinvasion_low.jpg',
    'ftc_capsular_bulge.jpg',
    'ln_ene_reference.jpg',
    'ln_lateral_ptc_met.jpg',
    'ptc_psammoma_lymphatic.jpg',
  ]),
};

const FILLED_SYNOPTICS = [
  {
    id: 'kidney_carcinoma',
    fields: ['histType', 'grade', 'sarcomatoid', 'extension', 'marginStatus'],
    folder: 'assets/reference/kidney_carcinoma/',
  },
  {
    id: 'bladder_carcinoma',
    fields: ['histType', 'grade', 'cisStatus', 'extension', 'marginStatus'],
    folder: 'assets/reference/bladder_carcinoma/',
  },
  {
    id: 'prostate_radical',
    fields: ['histType', 'primary', 'idcp', 'cribriform', 'epe', 'marginStatus'],
    folder: 'assets/reference/prostate_radical/',
  },
  {
    id: 'thyroid_carcinoma',
    fields: ['histType', 'capsule', 'angioinvasion', 'mitoticCount', 'ete', 'ene'],
    folder: 'assets/reference/thyroid_carcinoma/',
  },
];

const NEW_SYNOPTICS = [
  {
    id: 'ureter_renal_pelvis_carcinoma',
    fields: ['histType', 'grade', 'extension', 'cisExtent', 'proximalMargin'],
    folder: 'assets/reference/ureter_renal_pelvis_carcinoma/',
    minPlacements: 25,
  },
  {
    id: 'oral_carcinoma',
    fields: ['histType', 'grade', 'pni', 'wpoi', 'p16', 'hgdMargin'],
    folder: 'assets/reference/oral_carcinoma/',
    minPlacements: 20,
  },
  {
    id: 'cns_tumour',
    fields: ['dxFamily', 'features', 'idh1R132H', 'atrx', 'h3k27me3', 'emaIhc', 'ini1Ihc', 'codel', 'cdkn2a', 'dxAdult', 'dxCircumscribed', 'dxEpendymal', 'dxEmbryonal'],
    folder: 'assets/reference/cns_tumour/',
    minPlacements: 40,
  },
  {
    id: 'pituitary_net',
    fields: ['tumourType', 'architecture', 'reticulin', 'ihcDiffuse', 'keratinPattern'],
    folder: 'assets/reference/pituitary_net/',
    minPlacements: 20,
  },
  {
    id: 'lymphoma_node',
    fields: ['dx', 'flGrade', 'chlSubtype', 'panel', 'coo'],
    folder: 'assets/reference/lymphoma_node/',
    minPlacements: 40,
  },
];

for (const cfg of FILLED_SYNOPTICS) {
  test(`${cfg.id}: all gallery groups filled with zero empty groups, crisp new assets, valid attribution, and zero orphans`, () => {
    const schema = registry[cfg.id].schema;
    const fields = new Map(schema.fields.map((f) => [f.id, f]));
    const usedInFolder = new Set();
    const newNames = NEW_ASSET_SETS[cfg.id];
    let verifiedNew = 0;

    for (const fieldId of cfg.fields) {
      const f = fields.get(fieldId);
      assert.ok(f && f.reference, `${cfg.id}.${fieldId} has a reference gallery`);
      assert.ok(Array.isArray(f.reference.groups) && f.reference.groups.length >= 1, `${cfg.id}.${fieldId} has groups`);

      for (const g of f.reference.groups) {
        assert.ok(g.heading, `${cfg.id}.${fieldId} group has heading`);
        assert.ok((g.images || []).length >= 1, `${cfg.id}.${fieldId} "${g.heading}" has at least one image (zero empty groups)`);
        for (const im of g.images) {
          const full = path.join(root, im.src);
          assert.ok(fs.existsSync(full), `${cfg.id}.${fieldId}: missing ${im.src}`);
          const size = fs.statSync(full).size;
          assert.ok(size <= 150 * 1024, `${cfg.id}.${fieldId}: ${im.src} is ${(size / 1024).toFixed(1)} kB (> 150 kB)`);
          assert.ok(im.caption && im.credit, `${cfg.id}.${fieldId}: ${im.src} has caption and credit`);
          assert.match(im.license, OPEN_LIC_RE, `${cfg.id}.${fieldId}: ${im.src} has open licence (${im.license})`);
          assert.ok(!RESTRICTED_LIC_RE.test(im.license), `${cfg.id}.${fieldId}: ${im.src} licence forbids NC/ND (${im.license})`);
          assert.match(im.url, /^https:\/\//, `${cfg.id}.${fieldId}: ${im.src} has https url`);

          if (im.src.startsWith(cfg.folder)) {
            const fname = im.src.slice(cfg.folder.length);
            usedInFolder.add(fname);
            if (newNames.has(fname)) {
              const { w, h } = imageDims(full);
              const ratio = w / h;
              assert.ok(w >= 380, `${cfg.id}.${fieldId}: new ${im.src} width ${w}px < 380px`);
              assert.ok(w <= 900 && h <= 900, `${cfg.id}.${fieldId}: new ${im.src} exceeds 900px (${w}x${h})`);
              assert.ok(ratio >= 0.55 && ratio <= 2.0, `${cfg.id}.${fieldId}: new ${im.src} aspect ratio ${ratio.toFixed(2)} outside 0.55..2.0`);
              assert.ok(!AMERICAN_RE.test(im.caption), `${cfg.id}.${fieldId}: new caption uses British English: ${im.caption}`);
              verifiedNew += 1;
            }
          }
        }
      }
    }

    assert.ok(verifiedNew >= newNames.size, `${cfg.id}: all ${newNames.size} new assets verified in galleries`);
    const onDisk = fs.readdirSync(path.join(root, cfg.folder)).sort();
    assert.deepEqual([...usedInFolder].sort(), onDisk, `every file in ${cfg.folder} is referenced with zero orphans`);
  });
}

for (const cfg of NEW_SYNOPTICS) {
  test(`${cfg.id}: comprehensive synoptic galleries with crisp single-frame images, British English, valid attribution, and zero orphans`, () => {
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
        assert.ok((g.images || []).length >= 1, `${cfg.id}.${fieldId} "${g.heading}" has at least one image`);
        assert.ok(!AMERICAN_RE.test(g.heading), `${cfg.id}.${fieldId} heading uses British English: ${g.heading}`);
        for (const pt of g.points || []) {
          assert.ok(!AMERICAN_RE.test(pt), `${cfg.id}.${fieldId} point uses British English: ${pt}`);
        }
        for (const im of g.images) {
          const full = path.join(root, im.src);
          assert.ok(fs.existsSync(full), `${cfg.id}.${fieldId}: missing ${im.src}`);
          const size = fs.statSync(full).size;
          assert.ok(size <= 150 * 1024, `${cfg.id}.${fieldId}: ${im.src} is ${(size / 1024).toFixed(1)} kB (> 150 kB)`);
          const { w, h } = imageDims(full);
          const ratio = w / h;
          assert.ok(w >= 380, `${cfg.id}.${fieldId}: ${im.src} width ${w}px < 380px`);
          assert.ok(ratio >= 0.55 && ratio <= 2.0, `${cfg.id}.${fieldId}: ${im.src} aspect ratio ${ratio.toFixed(2)} outside 0.55..2.0`);
          assert.ok(im.caption && im.credit, `${cfg.id}.${fieldId}: ${im.src} has caption and credit`);
          assert.ok(!AMERICAN_RE.test(im.caption), `${cfg.id}.${fieldId}: caption uses British English: ${im.caption}`);
          assert.match(im.license, OPEN_LIC_RE, `${cfg.id}.${fieldId}: ${im.src} has open licence (${im.license})`);
          assert.ok(!RESTRICTED_LIC_RE.test(im.license), `${cfg.id}.${fieldId}: ${im.src} licence forbids NC/ND (${im.license})`);
          assert.match(im.url, /^https:\/\//, `${cfg.id}.${fieldId}: ${im.src} has https url`);
          placements += 1;
          if (im.src.startsWith(cfg.folder)) usedInFolder.add(im.src.slice(cfg.folder.length));
        }
      }
    }

    assert.ok(placements >= cfg.minPlacements, `${cfg.id} galleries hold ${placements} placements (>= ${cfg.minPlacements})`);
    const onDisk = fs.readdirSync(path.join(root, cfg.folder)).sort();
    assert.deepEqual([...usedInFolder].sort(), onDisk, `every file in ${cfg.folder} is referenced with zero orphans`);
  });
}
