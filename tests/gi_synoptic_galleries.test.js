import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from '../src/engine.js';
import { loadAll } from '../src/registry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = await loadAll();

const OPEN_LICENCE_RE = /^(CC0|CC BY(?:-SA)?(?:\s+\d+\.\d+)?|Public domain)$/i;
const RESTRICTED_LICENCE_RE = /\b(NC|ND|BY-NC|BY-ND|all rights reserved)\b/i;
const AMERICAN_SPELLING_RE = /\b(tumors?|esophagus|esophageal|hemorrhag\w*|hemosiderin|ischemi\w*|edematous|edema|keratinizing|polarized|hybridization|hyalinized|necrotizing|pediatric|anatomic)\b/i;

const GI_SYNOPTIC_SCHEMAS = [
  'colon_resection',
  'gastric_carcinoma',
  'oesophageal_carcinoma',
  'appendix_carcinoma',
  'gist_resection',
  'bowel_benign',
  'anal_carcinoma',
];

/** Read width and height from a JPEG or PNG buffer without external dependencies. */
function imageSize(filePath) {
  const buf = readFileSync(filePath);
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      while (i < buf.length && buf[i] === 0xff) i++;
      const marker = buf[i++];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (i + 2 > buf.length) break;
      const len = buf.readUInt16BE(i);
      const isSof = (marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7)
        || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf);
      if (isSof && i + 7 < buf.length) {
        return { height: buf.readUInt16BE(i + 3), width: buf.readUInt16BE(i + 5) };
      }
      i += len;
    }
  }
  throw new Error(`Unsupported or unreadable image format: ${filePath}`);
}

test('all seven GI synoptic schemas attach illustrated reference galleries to real fields', () => {
  const expected = {
    colon_resection: ['histType', 'tumourExtension', 'lvi', 'buddingScore', 'tumourDeposits', 'treatmentEffect', 'mmr'],
    gastric_carcinoma: ['histType', 'lauren', 'treatmentEffect', 'histologyNotes'],
    oesophageal_carcinoma: ['histType', 'barrett', 'budding', 'trg', 'her2', 'pdl1Cps', 'mmr'],
    appendix_carcinoma: ['histType', 'gobletGrade'],
    gist_resection: ['histType', 'kitIhc', 'dog1Ihc', 'cd34Ihc', 'sdhbIhc'],
    bowel_benign: ['pattern', 'ibdDysplasia'],
    anal_carcinoma: ['histType', 'p16'],
  };

  for (const [schemaId, fieldIds] of Object.entries(expected)) {
    const { schema } = registry[schemaId];
    const byId = new Map(schema.fields.map((f) => [f.id, f]));
    for (const fid of fieldIds) {
      const f = byId.get(fid);
      assert.ok(f, `${schemaId}.${fid} exists`);
      assert.ok(f.reference && Array.isArray(f.reference.groups) && f.reference.groups.length > 0, `${schemaId}.${fid} has reference groups`);
      for (const g of f.reference.groups) {
        assert.ok(g.heading, `${schemaId}.${fid} group has heading`);
        assert.ok(Array.isArray(g.points) && g.points.length > 0, `${schemaId}.${fid} -> ${g.heading} has criteria points`);
        assert.ok(Array.isArray(g.images) && g.images.length > 0, `${schemaId}.${fid} -> ${g.heading} is illustrated (zero empty groups)`);
      }
    }
  }
});

test('every GI synoptic reference image exists, meets size/width/AR bounds, uses open licence and British English', () => {
  let totalPlacements = 0;

  for (const schemaId of GI_SYNOPTIC_SCHEMAS) {
    const { schema } = registry[schemaId];
    for (const f of schema.fields) {
      if (!f.reference) continue;
      for (const text of [f.reference.title, f.reference.intro, f.reference.note]) {
        if (text) {
          assert.doesNotMatch(text, AMERICAN_SPELLING_RE, `${schemaId}.${f.id} gallery header uses British English: ${text}`);
        }
      }
      for (const g of f.reference.groups) {
        assert.doesNotMatch(g.heading, AMERICAN_SPELLING_RE, `${schemaId}.${f.id} heading uses British English: ${g.heading}`);
        for (const pt of g.points || []) {
          assert.doesNotMatch(pt, AMERICAN_SPELLING_RE, `${schemaId}.${f.id} point uses British English: ${pt}`);
        }
        for (const l of g.links || []) {
          assert.ok(l.label && /^https:\/\//.test(l.url || ''), `${schemaId}.${f.id} link has label and https URL`);
          assert.doesNotMatch(l.label, AMERICAN_SPELLING_RE, `${schemaId}.${f.id} link label uses British English: ${l.label}`);
        }
        for (const im of g.images || []) {
          totalPlacements += 1;
          const abs = path.join(root, im.src);
          assert.ok(existsSync(abs), `${schemaId}.${f.id}: missing ${im.src}`);
          const bytes = statSync(abs).size;
          const isLegacyAmyloid = schemaId === 'bowel_benign' && im.src.startsWith('assets/reference/heart_explant/amyloid_');
          if (!isLegacyAmyloid) {
            assert.ok(bytes <= 150 * 1024, `${im.src} is ${Math.round(bytes / 1024)} KB (must be <= 150 KB)`);
          }
          const { width, height } = imageSize(abs);
          assert.ok(width >= 380, `${im.src} width ${width}px must be >= 380px`);
          const ratio = width / height;
          assert.ok(ratio >= 0.55 && ratio <= 2.0, `${im.src} aspect ratio ${ratio.toFixed(2)} must be within 0.55..2.0`);
          assert.ok(im.caption && im.caption.trim().length > 10, `${im.src} has descriptive caption`);
          assert.doesNotMatch(im.caption, AMERICAN_SPELLING_RE, `${schemaId}.${f.id} caption uses British English: ${im.caption}`);
          assert.ok(im.credit && im.credit.trim().length > 2, `${im.src} has credit`);
          assert.match(im.license || '', OPEN_LICENCE_RE, `${im.src} carries open licence (${im.license})`);
          assert.doesNotMatch(im.license || '', RESTRICTED_LICENCE_RE, `${im.src} must not carry NC/ND licence`);
          assert.match(im.url || '', /^https:\/\//, `${im.src} carries https source URL`);
          for (const l of g.links || []) {
            assert.notEqual(new URL(im.url).host, new URL(l.url).host, `${schemaId}.${f.id}: ${im.src} host must differ from linked site`);
          }
        }
      }
    }
  }

  assert.ok(totalPlacements >= 120, `expected comprehensive GI synoptic gallery coverage, got ${totalPlacements} placements`);
});

test('anal_carcinoma replaces the old vertical strip anal_scc.jpg with a clean single-frame image and adds p16 gallery', () => {
  const sccPath = path.join(root, 'assets/reference/anal_carcinoma/anal_scc.jpg');
  const { width, height } = imageSize(sccPath);
  const ratio = width / height;
  assert.ok(width >= 600, `anal_scc.jpg width ${width}px should be >= 600px`);
  assert.ok(ratio >= 1.0 && ratio <= 2.0, `anal_scc.jpg aspect ratio ${ratio.toFixed(2)} must be clean landscape single-frame`);
  assert.ok(statSync(sccPath).size <= 150 * 1024, 'anal_scc.jpg <= 150 KB');

  const p16Field = registry.anal_carcinoma.schema.fields.find((f) => f.id === 'p16');
  assert.ok(p16Field.reference && p16Field.reference.groups[0].images.length >= 3, 'anal_carcinoma.p16 has illustrated block vs mosaic gallery');
});

test('bowel_benign fills all previously empty groups in pattern and ibdDysplasia', () => {
  const fields = new Map(registry.bowel_benign.schema.fields.map((f) => [f.id, f]));
  const patternGroups = fields.get('pattern').reference.groups;
  assert.ok(patternGroups.length >= 6, 'bowel_benign.pattern has >= 6 pathology groups');
  for (const g of patternGroups) {
    assert.ok((g.images || []).length >= 2, `bowel_benign.pattern -> ${g.heading} has >= 2 images`);
  }
  const dysGroups = fields.get('ibdDysplasia').reference.groups;
  assert.ok(dysGroups.every((g) => (g.images || []).length >= 3), 'bowel_benign.ibdDysplasia is illustrated');
});

test('every image across the seven GI synoptic asset directories is referenced with zero orphans', () => {
  const dirToSchema = [
    ['assets/reference/colon_resection/', 'colon_resection'],
    ['assets/reference/gastric_carcinoma/', 'gastric_carcinoma'],
    ['assets/reference/oesophageal_carcinoma/', 'oesophageal_carcinoma'],
    ['assets/reference/appendix_carcinoma/', 'appendix_carcinoma'],
    ['assets/reference/gist_resection/', 'gist_resection'],
    ['assets/reference/bowel_benign/', 'bowel_benign'],
    ['assets/reference/anal_carcinoma/', 'anal_carcinoma'],
  ];

  for (const [dirRel, schemaId] of dirToSchema) {
    const used = new Set();
    for (const f of registry[schemaId].schema.fields) {
      for (const g of f.reference?.groups || []) {
        for (const im of g.images || []) {
          if (im.src.startsWith(dirRel)) used.add(im.src.slice(dirRel.length));
        }
      }
    }
    const onDisk = readdirSync(path.join(root, dirRel)).sort();
    assert.deepEqual([...used].sort(), onDisk, `${dirRel} has no orphan or unreferenced images`);
  }
});

test('GI synoptic reference galleries never leak into generated reports', () => {
  for (const schemaId of GI_SYNOPTIC_SCHEMAS) {
    const { schema, generator } = registry[schemaId];
    const ex = schema.example;
    const out = generate(schema, generator, {
      schemaId,
      caseTitle: ex.caseTitle || '',
      options: ex.options || {},
      parts: ex.parts,
    });
    const combined = `${out.specimen}\n${out.microscopy}\n${out.diagnosis}`;
    assert.doesNotMatch(combined, /Wikimedia Commons|CC BY|never prints|pmc\.ncbi\.nlm\.nih\.gov|ExpertPath/i, `${schemaId} report never prints gallery metadata`);
  }
});
