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
const AMERICAN_RE = /\b(tumors?|edemas?|fibers?|hemorrhag\w*|estrogens?|esophag\w*|hyalinized|artifact\w*|characterize\w*|organize\w*|anatomic\b|histologic\b|keratinizing|nonkeratinizing|non-keratinizing|behavior|favorable|center\b|centers\b|color\b|gray\b)\b/i;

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

const TARGETS = [
  {
    id: 'salivary_carcinoma',
    fields: ['histType', 'grade', 'pni'],
    folder: 'assets/reference/salivary_carcinoma/',
    newFiles: new Set([
      'acinic_cell_high.jpg',
      'acinic_cell_intermed.jpg',
      'adcc_comedo.jpg',
      'adcc_cribriform.jpg',
      'adcc_high.jpg',
      'ca_ex_pa_low.jpg',
      'emc_high.jpg',
      'mec_abpas.jpg',
      'mec_high.jpg',
      'mec_intermed.jpg',
      'polymorphous_adeno.jpg',
      'sdc_high.jpg',
      'sdc_intermed.jpg',
      'secretory_ca.jpg',
      'secretory_s100.jpg',
    ]),
  },
  {
    id: 'sinonasal_carcinoma',
    fields: ['histType', 'ancillaryStatus', 'pni'],
    folder: 'assets/reference/sinonasal_carcinoma/',
    newFiles: new Set([
      'inverted_papilloma.jpg',
      'nut_carcinoma.jpg',
      'olfactory_neuroblastoma.jpg',
      'sinonasal_adcc.jpg',
      'sinonasal_nkscc_he.jpg',
      'sinonasal_nkscc_p16.jpg',
      'smarcb1_ini1_loss.jpg',
      'snuc_intermed.jpg',
    ]),
  },
  {
    id: 'larynx_carcinoma',
    fields: ['histType', 'grade', 'extension', 'dysplasiaMargin'],
    folder: 'assets/reference/larynx_carcinoma/',
    newFiles: new Set([
      'larynx_scc_intermed.jpg',
      'larynx_scc_lvi.jpg',
      'vocal_cord_papilloma.jpg',
    ]),
  },
  {
    id: 'hypopharynx_oropharynx_carcinoma',
    fields: ['histType', 'p16', 'pni', 'ene'],
    folder: 'assets/reference/hypopharynx_oropharynx_carcinoma/',
    newFiles: new Set([
      'ene_hilar.jpg',
      'ene_matted.jpg',
      'ene_minor.jpg',
    ]),
  },
  {
    id: 'nasopharyngeal_carcinoma',
    fields: ['histType', 'eber', 'p16', 'ene'],
    folder: 'assets/reference/nasopharyngeal_carcinoma/',
    newFiles: new Set([
      'npc_undiff_high.jpg',
    ]),
  },
  {
    id: 'mucosal_melanoma',
    fields: ['histType', 'ihcText', 'pni'],
    folder: 'assets/reference/mucosal_melanoma/',
    newFiles: new Set([
      'amelanotic_spindle.jpg',
      'mucosal_mel_spindle.jpg',
      'sinonasal_mel_he.jpg',
      'sinonasal_mel_sox10.jpg',
    ]),
  },
];

for (const cfg of TARGETS) {
  test(`Wave 3A ${cfg.id}: zero empty groups, crisp single-frame images, open licences, British English, and zero orphans`, () => {
    const schema = registry[cfg.id].schema;
    const fieldsById = new Map(schema.fields.map((f) => [f.id, f]));

    for (const fid of cfg.fields) {
      const f = fieldsById.get(fid);
      assert.ok(f && f.reference, `${cfg.id}.${fid} has a reference panel`);
    }

    const refFields = schema.fields.filter((f) => f.reference);
    assert.ok(refFields.length >= cfg.fields.length, `${cfg.id} has expected reference panels`);

    const usedInFolder = new Set();
    const checkedNew = new Set();

    for (const f of refFields) {
      const ref = f.reference;
      assert.match(ref.note || '', /own ExpertPath login/, `${cfg.id}.${f.id} preserves ExpertPath login note`);
      assert.ok(Array.isArray(ref.groups) && ref.groups.length >= 1, `${cfg.id}.${f.id} has groups`);

      const prose = [ref.title, ref.intro, ref.note];
      for (const g of ref.groups) {
        assert.ok(Array.isArray(g.points) && g.points.length >= 1, `${cfg.id}.${f.id}:${g.heading} has diagnostic points`);
        assert.ok(Array.isArray(g.images) && g.images.length >= 1, `${cfg.id}.${f.id}:${g.heading} has >= 1 image (no empty groups)`);
        prose.push(g.heading, ...g.points);

        for (const l of g.links || []) {
          assert.ok(
            l.label.startsWith('ExpertPath: ') && l.url.startsWith('https://app.expertpath.com/'),
            `${cfg.id}.${f.id}: invalid ExpertPath link ${l.label}`
          );
        }

        for (const im of g.images) {
          prose.push(im.caption);
          assert.ok(typeof im.caption === 'string' && im.caption.trim().length >= 10, `${im.src} caption`);
          assert.ok(typeof im.credit === 'string' && im.credit.trim().length >= 3, `${im.src} credit`);
          assert.match(im.license || '', OPEN_LIC_RE, `${im.src} open licence (${im.license})`);
          assert.doesNotMatch(im.license || '', RESTRICTED_LIC_RE, `${im.src} must not be NC/ND (${im.license})`);
          assert.match(im.url || '', /^https:\/\//, `${im.src} https URL`);

          const abs = path.join(root, im.src);
          assert.ok(fs.existsSync(abs), `${im.src} exists on disk`);
          const size = fs.statSync(abs).size;
          assert.ok(size <= 150 * 1024, `${im.src} size ${size} <= 150 KB`);

          const { w, h } = imageDims(abs);
          assert.ok(w <= 900 && h <= 900, `${im.src} dims ${w}x${h} <= 900x900`);

          if (im.src.startsWith(cfg.folder)) {
            const base = path.basename(im.src);
            usedInFolder.add(base);
            if (cfg.newFiles.has(base)) {
              const ar = w / h;
              assert.ok(w >= 380, `${im.src} width ${w} >= 380px`);
              assert.ok(ar >= 0.55 && ar <= 2.0, `${im.src} aspect ratio ${ar.toFixed(2)} in 0.55..2.0`);
              checkedNew.add(base);
            }
          }
        }
      }

      for (const text of prose) {
        const hit = AMERICAN_RE.exec(text || '');
        assert.equal(hit, null, `${cfg.id}.${f.id} British English check failed on "${hit?.[0]}": ${text}`);
      }
    }

    assert.equal(checkedNew.size, cfg.newFiles.size, `${cfg.id} all ${cfg.newFiles.size} new files referenced and verified`);

    const onDisk = fs
      .readdirSync(path.join(root, cfg.folder))
      .filter((n) => /\.(jpe?g|png|webp)$/i.test(n));
    const orphans = onDisk.filter((n) => !usedInFolder.has(n));
    assert.deepEqual(orphans, [], `${cfg.id} has zero orphan image files in ${cfg.folder}`);
  });
}
