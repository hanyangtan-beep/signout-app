// Wave 2C: Illustrated reference galleries for HPB synoptic cancer resection templates
// (pancreas_carcinoma, ampulla_carcinoma, gallbladder_carcinoma, pancreas_net,
//  hcc, bile_duct_carcinoma, intrahepatic_cholangiocarcinoma).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll } from '../src/registry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = await loadAll();

const TARGETS = [
  'pancreas_carcinoma',
  'ampulla_carcinoma',
  'gallbladder_carcinoma',
  'pancreas_net',
  'hcc',
  'bile_duct_carcinoma',
  'intrahepatic_cholangiocarcinoma'
];

const NEW_FOLDERS = [
  'pancreas_carcinoma',
  'ampulla_carcinoma',
  'gallbladder_carcinoma',
  'pancreas_net'
];

const OPEN_LIC = /^(CC0|CC BY(?:-SA)?|Public domain)\b/i;
const AMERICAN_RE = /\b(tumors?|hyalinized|characterized|recognized|labeled|organized|metastasized?|edema|hemosiderin|anemia|fibers?|centers?|colors?)\b/i;

const jpegSize = (buf) => {
  for (let i = 2; i < buf.length - 8;) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
};

const imageSize = (buf) => {
  if (buf[0] === 0xff && buf[1] === 0xd8) return jpegSize(buf);
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  }
  return null;
};

const fieldRef = (schemaId, fieldId) => {
  const f = registry[schemaId].schema.fields.find((x) => x.id === fieldId);
  assert.ok(f && f.reference, `${schemaId}.${fieldId} has a reference gallery`);
  return f.reference;
};

test('all 7 HPB synoptic schemas carry verified open-licence images, British English prose, valid AR/size, and zero orphans in new asset folders', () => {
  const usedByNewFolder = new Map(NEW_FOLDERS.map((id) => [id, new Set()]));
  let totalPlacements = 0;

  for (const id of TARGETS) {
    const { schema } = registry[id];
    for (const f of schema.fields) {
      if (!f.reference) continue;
      assert.ok(Array.isArray(f.reference.groups) && f.reference.groups.length > 0, `${id}.${f.id} has groups`);
      for (const g of f.reference.groups) {
        assert.ok(g.heading, `${id}.${f.id} group has heading`);
        for (const pt of g.points || []) {
          assert.doesNotMatch(pt, AMERICAN_RE, `${id}.${f.id}[${g.heading}] point uses British English: ${pt}`);
        }
        for (const l of g.links || []) {
          assert.ok(l.label && /^https:\/\//.test(l.url || ''), `${id}.${f.id} link has label and https URL`);
        }
        for (const im of g.images || []) {
          totalPlacements++;
          const full = path.join(root, im.src);
          assert.ok(fs.existsSync(full), `${id}.${f.id}: missing ${im.src}`);
          const buf = fs.readFileSync(full);
          assert.ok(buf.length <= 150 * 1024, `${id}.${f.id}: ${im.src} is ${(buf.length / 1024).toFixed(1)} KB (> 150 KB)`);
          const sz = imageSize(buf);
          assert.ok(sz && sz.w >= 380, `${id}.${f.id}: ${im.src} width ${sz?.w} < 380px`);
          const ar = sz.w / sz.h;
          const isNewAsset = NEW_FOLDERS.some((folder) => im.src.startsWith(`assets/reference/${folder}/`));
          if (isNewAsset) {
            assert.ok(ar >= 0.55 && ar <= 2.0, `${id}.${f.id}: new image ${im.src} AR ${ar.toFixed(2)} outside 0.55..2.0`);
            assert.ok(sz.w <= 900 && sz.h <= 900, `${id}.${f.id}: new image ${im.src} exceeds 900px (${sz.w}x${sz.h})`);
          }
          assert.ok(im.caption && im.caption.trim().length > 10, `${id}.${f.id}: ${im.src} has caption`);
          assert.doesNotMatch(im.caption, AMERICAN_RE, `${id}.${f.id}: ${im.src} caption uses British English: ${im.caption}`);
          assert.ok(im.credit && im.credit.trim().length > 2, `${id}.${f.id}: ${im.src} has credit`);
          assert.match(im.license || '', OPEN_LIC, `${id}.${f.id}: ${im.src} has open licence (${im.license})`);
          assert.doesNotMatch(im.license || '', /NC|ND/i, `${id}.${f.id}: ${im.src} is not NC/ND`);
          assert.match(im.url || '', /^https:\/\//, `${id}.${f.id}: ${im.src} has https URL`);
          for (const l of g.links || []) {
            assert.notEqual(new URL(im.url).host, new URL(l.url).host, `${id}.${f.id}: ${im.src} must not be from linked site`);
          }
          for (const folder of NEW_FOLDERS) {
            const prefix = `assets/reference/${folder}/`;
            if (im.src.startsWith(prefix)) usedByNewFolder.get(folder).add(im.src.slice(prefix.length));
          }
        }
      }
    }
  }

  assert.ok(totalPlacements >= 95, `expected >= 95 total image placements across 7 HPB schemas, got ${totalPlacements}`);

  for (const folder of NEW_FOLDERS) {
    const dir = path.join(root, 'assets', 'reference', folder);
    const onDisk = fs.readdirSync(dir).sort();
    const used = [...usedByNewFolder.get(folder)].sort();
    assert.deepEqual(onDisk.filter((fn) => !usedByNewFolder.get(folder).has(fn)), [], `no orphaned files in assets/reference/${folder}/`);
    assert.ok(used.length >= 10, `assets/reference/${folder}/ has ${used.length} referenced images (expected >= 10)`);
  }
});

test('pancreas_carcinoma illustrates PDAC & variants, precursors, PNI/LVI and CAP treatment effect', () => {
  for (const fid of ['histType', 'precursor', 'pni', 'treatmentEffect']) {
    const ref = fieldRef('pancreas_carcinoma', fid);
    for (const g of ref.groups) assert.ok((g.images || []).length >= 1, `pancreas_carcinoma.${fid}[${g.heading}] is illustrated`);
  }
  assert.ok(fieldRef('pancreas_carcinoma', 'histType').groups.length >= 4);
  assert.ok(fieldRef('pancreas_carcinoma', 'precursor').groups.length >= 3);
});

test('ampulla_carcinoma illustrates subtypes, subtype IHC, precursors/adenomyoma mimic and invasion depth landmarks', () => {
  for (const fid of ['histType', 'ihc', 'precursor', 'tumourExtension']) {
    const ref = fieldRef('ampulla_carcinoma', fid);
    for (const g of ref.groups) assert.ok((g.images || []).length >= 1, `ampulla_carcinoma.${fid}[${g.heading}] is illustrated`);
  }
  assert.ok(fieldRef('ampulla_carcinoma', 'histType').groups.length >= 3);
});

test('gallbladder_carcinoma illustrates subtypes, RAS mimic & pT2a/pT2b landmarks, and BilIN/ICPN', () => {
  for (const fid of ['histType', 'tumourExtension', 'hgIEN']) {
    const ref = fieldRef('gallbladder_carcinoma', fid);
    for (const g of ref.groups) assert.ok((g.images || []).length >= 1, `gallbladder_carcinoma.${fid}[${g.heading}] is illustrated`);
  }
  assert.ok(fieldRef('gallbladder_carcinoma', 'tumourExtension').groups.length >= 3);
});

test('pancreas_net fills all 4 panels (grade, functionalType, extension, marginStatus) with zero empty groups', () => {
  for (const fid of ['grade', 'functionalType', 'extension', 'marginStatus']) {
    const ref = fieldRef('pancreas_net', fid);
    for (const g of ref.groups) assert.ok((g.images || []).length >= 1, `pancreas_net.${fid}[${g.heading}] is illustrated`);
  }
});

test('hcc preserves exact 6 histType photos for qa-browser while filling grade, vascularInvasion and treatmentEffect', () => {
  const histPhotos = fieldRef('hcc', 'histType').groups.reduce((n, g) => n + (g.images || []).length, 0);
  assert.equal(histPhotos, 6, 'hcc.histType remains at exactly 6 photos');
  for (const fid of ['grade', 'satellitosis', 'vascularInvasion', 'treatmentEffect']) {
    const ref = fieldRef('hcc', fid);
    for (const g of ref.groups) assert.ok((g.images || []).length >= 1, `hcc.${fid}[${g.heading}] is illustrated`);
  }
});

test('bile_duct_carcinoma and intrahepatic_cholangiocarcinoma have zero empty groups across all reference panels', () => {
  for (const fid of ['anatomicLocation', 'histType', 'precursor', 'marginStatus']) {
    const ref = fieldRef('bile_duct_carcinoma', fid);
    for (const g of ref.groups) assert.ok((g.images || []).length >= 1, `bile_duct_carcinoma.${fid}[${g.heading}] is illustrated`);
  }
  for (const fid of ['histType', 'extension']) {
    const ref = fieldRef('intrahepatic_cholangiocarcinoma', fid);
    for (const g of ref.groups) assert.ok((g.images || []).length >= 1, `intrahepatic_cholangiocarcinoma.${fid}[${g.heading}] is illustrated`);
  }
  assert.ok(fieldRef('intrahepatic_cholangiocarcinoma', 'histType').groups.length >= 3);
});
