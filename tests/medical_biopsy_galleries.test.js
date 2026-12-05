// Wave 1D: Illustrated reference galleries for medical & transplant biopsy templates
// (renal_biopsy, endomyocardial_biopsy, gvhd_biopsy, liver_biopsy, liver_explant).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll } from '../src/registry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = await loadAll();

const TARGETS = ['renal_biopsy', 'endomyocardial_biopsy', 'gvhd_biopsy', 'liver_biopsy', 'liver_explant'];
const OPEN_LIC = /^(CC0|CC BY(?:-SA)?|Public domain)\b/i;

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

test('every referenced image across all 5 medical/transplant schemas exists, is <= 150 KB, >= 380px wide, and carries open-licence metadata', () => {
  const usedByFolder = new Map(TARGETS.map((id) => [id, new Set()]));
  let totalPlacements = 0;

  for (const id of TARGETS) {
    const { schema } = registry[id];
    for (const f of schema.fields) {
      if (!f.reference) continue;
      assert.ok(Array.isArray(f.reference.groups) && f.reference.groups.length > 0, `${id}.${f.id} has groups`);
      for (const g of f.reference.groups) {
        assert.ok(g.heading, `${id}.${f.id} group has heading`);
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
          assert.ok(im.caption && im.caption.trim().length > 10, `${id}.${f.id}: ${im.src} has caption`);
          assert.ok(im.credit && im.credit.trim().length > 2, `${id}.${f.id}: ${im.src} has credit`);
          assert.match(im.license || '', OPEN_LIC, `${id}.${f.id}: ${im.src} has open licence (${im.license})`);
          assert.doesNotMatch(im.license || '', /NC|ND/i, `${id}.${f.id}: ${im.src} is not NC/ND`);
          assert.match(im.url || '', /^https:\/\//, `${id}.${f.id}: ${im.src} has https URL`);
          for (const l of g.links || []) {
            assert.notEqual(new URL(im.url).host, new URL(l.url).host, `${id}.${f.id}: ${im.src} must not be from linked site`);
          }
          for (const folder of TARGETS) {
            const prefix = `assets/reference/${folder}/`;
            if (im.src.startsWith(prefix)) usedByFolder.get(folder).add(im.src.slice(prefix.length));
          }
        }
      }
    }
  }

  assert.ok(totalPlacements >= 110, `expected >= 110 total image placements across 5 schemas, got ${totalPlacements}`);

  for (const folder of TARGETS) {
    const dir = path.join(root, 'assets', 'reference', folder);
    const onDisk = fs.readdirSync(dir).sort();
    const used = [...usedByFolder.get(folder)].sort();
    assert.deepEqual(onDisk.filter((fn) => !usedByFolder.get(folder).has(fn)), [], `no orphaned files in assets/reference/${folder}/`);
    assert.ok(used.length >= 2, `assets/reference/${folder}/ has at least 2 referenced images`);
  }
});

test('renal_biopsy carries illustrated galleries on primaryDx, mestcScore, lupusClass and banffScores', () => {
  const dx = fieldRef('renal_biopsy', 'primaryDx');
  assert.ok(dx.groups.length >= 7, `renal_biopsy.primaryDx has ${dx.groups.length} groups`);
  for (const g of dx.groups) assert.ok((g.images || []).length >= 1, `renal_biopsy.primaryDx[${g.heading}] is illustrated`);
  for (const fid of ['mestcScore', 'lupusClass', 'banffScores']) {
    const ref = fieldRef('renal_biopsy', fid);
    for (const g of ref.groups) assert.ok((g.images || []).length >= 1, `renal_biopsy.${fid}[${g.heading}] is illustrated`);
  }
});

test('endomyocardial_biopsy carries illustrated galleries on acrGrade, pamrGrade and nativeDx', () => {
  const acr = fieldRef('endomyocardial_biopsy', 'acrGrade');
  assert.ok(acr.groups.length >= 4, `endomyocardial_biopsy.acrGrade has ${acr.groups.length} groups`);
  for (const g of acr.groups) assert.ok((g.images || []).length >= 1, `endomyocardial_biopsy.acrGrade[${g.heading}] is illustrated`);
  for (const fid of ['pamrGrade', 'nativeDx']) {
    const ref = fieldRef('endomyocardial_biopsy', fid);
    for (const g of ref.groups) assert.ok((g.images || []).length >= 1, `endomyocardial_biopsy.${fid}[${g.heading}] is illustrated`);
  }
});

test('gvhd_biopsy illustrates NIH categories/mimics and all four Lerner gut grades (1–4)', () => {
  const nih = fieldRef('gvhd_biopsy', 'nih');
  assert.ok(nih.groups.length >= 3, 'gvhd_biopsy.nih has categories, site criteria and mimics');
  for (const g of nih.groups) assert.ok((g.images || []).length >= 2, `gvhd_biopsy.nih[${g.heading}] has >= 2 images`);
  const grade = fieldRef('gvhd_biopsy', 'grade');
  assert.deepEqual(grade.groups.map((g) => g.heading), ['1', '2', '3', '4']);
  for (const g of grade.groups) assert.ok((g.images || []).length >= 1, `gvhd_biopsy.grade[${g.heading}] is illustrated`);
});

test('liver_biopsy and liver_explant fill high-value morphology groups while preserving procedural checklists', () => {
  for (const fid of ['adequacy', 'raiPortal', 'ironSite']) {
    const ref = fieldRef('liver_biopsy', fid);
    for (const g of ref.groups) assert.ok((g.images || []).length >= 1, `liver_biopsy.${fid}[${g.heading}] is illustrated`);
  }
  const cause = fieldRef('liver_explant', 'causeFeatures');
  assert.equal(cause.groups.length, 6);
  for (const g of cause.groups) assert.ok((g.images || []).length >= 1, `liver_explant.causeFeatures[${g.heading}] is illustrated`);
  const nec = fieldRef('liver_explant', 'necrosisPattern');
  assert.equal(nec.groups.length, 2);
  for (const g of nec.groups) assert.ok((g.images || []).length >= 1, `liver_explant.necrosisPattern[${g.heading}] is illustrated`);
  // Procedural checklists remain clean text-only panels
  assert.equal(fieldRef('liver_explant', 'hilum').groups.every((g) => !(g.images || []).length), true);
  assert.equal(fieldRef('liver_explant', 'bgFindings').groups.every((g) => !(g.images || []).length), true);
});
