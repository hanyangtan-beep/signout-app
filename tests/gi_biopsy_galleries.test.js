import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from '../src/engine.js';
import { loadAll } from '../src/registry.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const registry = await loadAll();

const OPEN_LICENCE_RE = /^(CC0|CC BY(?:-SA)?|Public domain)/i;
const GI_BIOPSY_SCHEMAS = [
  'colonic_polyp',
  'duodenal_biopsy',
  'oesophageal_biopsy',
  'gastric_biopsy',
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

test('all four GI biopsy schemas attach verified reference galleries to real select/grade fields', () => {
  const expected = {
    colonic_polyp: ['type', 'dysplasia', 'depth', 'mmr'],
    duodenal_biopsy: ['villi', 'foveolar', 'giardia', 'other', 'neoplasia'],
    oesophageal_biopsy: ['basalHyperplasia', 'eosFeatures', 'candida', 'columnarType', 'glandularDysplasia', 'squamousNeoplasia'],
    gastric_biopsy: ['imType', 'polyp', 'her2', 'eber', 'pdl1', 'claudin'],
  };
  for (const [schemaId, fieldIds] of Object.entries(expected)) {
    const { schema } = registry[schemaId];
    const byId = new Map(schema.fields.map((f) => [f.id, f]));
    for (const fid of fieldIds) {
      const f = byId.get(fid);
      assert.ok(f, `${schemaId}.${fid} exists`);
      assert.ok(['select', 'multiselect', 'grade'].includes(f.type), `${schemaId}.${fid} is select/multiselect/grade`);
      assert.ok(f.reference && Array.isArray(f.reference.groups) && f.reference.groups.length > 0, `${schemaId}.${fid} has reference groups`);
      for (const g of f.reference.groups) {
        assert.ok(g.heading, `${schemaId}.${fid} group has heading`);
        assert.ok(Array.isArray(g.points) && g.points.length > 0, `${schemaId}.${fid} -> ${g.heading} has criteria points`);
        const hasMedia = (g.images || []).length > 0 || (g.links || []).length > 0;
        const hasNote = Boolean(f.reference.note);
        assert.ok(hasMedia || hasNote, `${schemaId}.${fid} -> ${g.heading} has images, links or gallery note`);
      }
    }
  }
});

test('every GI biopsy reference image exists, meets size/width/ratio thresholds and carries valid open-licence attribution', () => {
  let totalPlacements = 0;
  for (const schemaId of GI_BIOPSY_SCHEMAS) {
    const { schema } = registry[schemaId];
    for (const f of schema.fields) {
      if (!f.reference) continue;
      for (const g of f.reference.groups) {
        for (const l of g.links || []) {
          assert.ok(l.label && /^https:\/\//.test(l.url || ''), `${schemaId}.${f.id} link has label and https URL`);
        }
        for (const im of g.images || []) {
          totalPlacements += 1;
          const abs = path.join(root, im.src);
          assert.ok(existsSync(abs), `${schemaId}.${f.id}: missing ${im.src}`);
          const bytes = statSync(abs).size;
          const isLegacyGastricIm = schemaId === 'gastric_biopsy' && f.id === 'imType' && im.src.startsWith('assets/reference/gastric/im_');
          if (!isLegacyGastricIm) {
            assert.ok(bytes <= 150 * 1024, `${im.src} is ${Math.round(bytes / 1024)} KB (must be <= 150 KB)`);
          }
          const { width, height } = imageSize(abs);
          assert.ok(width >= 380, `${im.src} width ${width}px must be >= 380px`);
          const ratio = width / height;
          assert.ok(ratio >= 0.50 && ratio <= 2.10, `${im.src} aspect ratio ${ratio.toFixed(2)} out of bounds`);
          assert.ok(im.caption && im.caption.trim().length > 10, `${im.src} has descriptive caption`);
          assert.ok(im.credit && im.credit.trim().length > 2, `${im.src} has credit`);
          assert.match(im.license || '', OPEN_LICENCE_RE, `${im.src} carries open licence`);
          assert.match(im.url || '', /^https:\/\//, `${im.src} carries https source URL`);
          for (const l of g.links || []) {
            assert.notEqual(new URL(im.url).host, new URL(l.url).host, `${schemaId}.${f.id}: ${im.src} host must differ from linked site`);
          }
        }
      }
    }
  }
  assert.ok(totalPlacements >= 85, `expected rich GI biopsy gallery coverage, got ${totalPlacements} image placements`);
});

test('every image in the four GI biopsy asset directories is referenced with zero orphans', () => {
  const dirToSchema = [
    ['assets/reference/colonic_polyp/', 'colonic_polyp'],
    ['assets/reference/duodenal_biopsy/', 'duodenal_biopsy'],
    ['assets/reference/oesophageal_biopsy/', 'oesophageal_biopsy'],
    ['assets/reference/gastric/', 'gastric_biopsy'],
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

test('gastric_biopsy preserves the original imType gallery and all 7 legacy im_*.jpg files', () => {
  const imField = registry.gastric_biopsy.schema.fields.find((f) => f.id === 'imType');
  assert.deepEqual(imField.reference.groups.map((g) => g.heading), ['Complete (type I)', 'Incomplete (type II/III)']);
  const legacyFiles = [
    'im_complete_he.jpg', 'im_complete_abpas.jpg', 'im_type1_abpas.jpg',
    'im_incomplete_he.jpg', 'im_incomplete_abpas.jpg', 'im_type2_abpas.jpg', 'im_type3_hid.jpg',
  ];
  const srcs = imField.reference.groups.flatMap((g) => g.images.map((i) => path.basename(i.src)));
  assert.deepEqual(srcs, legacyFiles);
});

test('reference galleries never leak into generated reports and colonic/gastric golden fixtures stay byte-identical', () => {
  for (const schemaId of GI_BIOPSY_SCHEMAS) {
    const { schema, generator } = registry[schemaId];
    const ex = schema.example;
    const out = generate(schema, generator, {
      schemaId,
      caseTitle: ex.caseTitle || '',
      options: ex.options || {},
      parts: ex.parts,
    });
    const combined = `${out.specimen}\n${out.microscopy}\n${out.diagnosis}`;
    assert.doesNotMatch(combined, /Wikimedia Commons|CC BY|never printed|pmc\.ncbi\.nlm\.nih\.gov/i, `${schemaId} report never prints gallery metadata`);
  }

  // Verify colonic polyp golden fixtures reproduce byte-for-byte
  const colonic = registry.colonic_polyp;
  const colonicDir = path.join(root, 'tests', 'fixtures', 'colonic');
  for (const file of readdirSync(colonicDir).filter((f) => f.endsWith('.json')).sort()) {
    const fx = JSON.parse(readFileSync(path.join(colonicDir, file), 'utf8'));
    const parts = fx.input.specimens.map((values, idx) => ({
      label: String.fromCharCode(65 + idx),
      values: { ...values },
    }));
    const out = generate(colonic.schema, colonic.generator, {
      schemaId: 'colonic_polyp',
      caseTitle: '',
      options: { includeHeader: !!fx.input.includeHeader, uppercaseDx: !!fx.input.uppercaseDx, alwaysLetter: true },
      parts,
    });
    for (const key of Object.keys(fx.expected)) {
      assert.equal(out[key], fx.expected[key], `colonic golden fixture ${file} (${key}) unchanged`);
    }
  }

  // Verify gastric biopsy golden fixtures reproduce byte-for-byte
  const gastric = registry.gastric_biopsy;
  const gastricDir = path.join(root, 'tests', 'fixtures', 'gastric');
  for (const file of readdirSync(gastricDir).filter((f) => f.endsWith('.json')).sort()) {
    const fx = JSON.parse(readFileSync(path.join(gastricDir, file), 'utf8'));
    const parts = fx.input.parts.map((p) => {
      const { label, ...values } = p;
      return { label, values };
    });
    const out = generate(gastric.schema, gastric.generator, {
      schemaId: 'gastric_biopsy',
      caseTitle: fx.input.caseTitle || '',
      options: { alwaysLetter: true },
      parts,
    });
    for (const key of Object.keys(fx.expected)) {
      assert.equal(out[key], fx.expected[key], `gastric golden fixture ${file} (${key}) unchanged`);
    }
  }
});
