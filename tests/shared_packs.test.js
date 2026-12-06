// Shared read-only data packs (docs/specs/han-bridge-v2.md, Section 5):
// verifies zero drift from styles.css / organicons / schemas / generators, key token and criteria
// coverage, the pathexam-wishlist/v1 consumer scaffold contract, and zero PHI/accession leakage.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildDesignTokens, buildCriteria } from '../tools/build-shared-packs.mjs';
import { ICON_IDS, ORGAN_ICON } from '../src/organicons.js';
import { checkPhi } from '../cloud-run-proxy/server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHARED_DIR = path.join(ROOT, 'assets', 'shared');

const readShared = async (name) => {
  const raw = await readFile(path.join(SHARED_DIR, name), 'utf8');
  return { raw, data: JSON.parse(raw) };
};

describe('shared data packs — design-tokens.v1.json', () => {
  it('matches fresh buildDesignTokens() output byte-for-byte (zero drift)', async () => {
    const { raw, data } = await readShared('design-tokens.v1.json');
    const fresh = await buildDesignTokens({ root: ROOT });
    assert.deepEqual(data, fresh);
    assert.equal(raw, JSON.stringify(fresh, null, 2) + '\n');
  });

  it('contains schema metadata, key theme/typography tokens, shadows, and organ icons', async () => {
    const { data } = await readShared('design-tokens.v1.json');
    assert.equal(data.schema, 'han-design-tokens/v1');
    assert.equal(data.source, 'signout-app');

    // Structured groups
    for (const group of ['typography', 'spacing', 'radii', 'light', 'dark', 'shadows', 'organIcons']) {
      assert.ok(data[group] && typeof data[group] === 'object', `missing group ${group}`);
    }

    // Key tokens in light, dark, and typography
    for (const token of ['--color-bg', '--color-primary', '--color-alert']) {
      assert.ok(typeof data.light[token] === 'string' && data.light[token].length > 0, `light.${token}`);
      assert.ok(typeof data.dark[token] === 'string' && data.dark[token].length > 0, `dark.${token}`);
    }
    for (const token of ['--font-body', '--font-mono']) {
      assert.ok(typeof data.typography[token] === 'string' && data.typography[token].length > 0, `typography.${token}`);
    }
    assert.ok(Object.keys(data.spacing).length >= 5);
    assert.ok(Object.keys(data.radii).length >= 3);
    assert.ok(data.shadows.light['--shadow-sm'] && data.shadows.dark['--shadow-md']);

    // Organ icons synced from src/organicons.js
    assert.equal(data.organIcons.sprite, 'assets/icons/organ-icons-sprite.svg');
    assert.ok(data.organIcons.ids.length > 0);
    assert.deepEqual(data.organIcons.ids, ICON_IDS);
    assert.deepEqual(data.organIcons.organMap, ORGAN_ICON);
  });
});

describe('shared data packs — criteria.v1.json', () => {
  it('matches fresh buildCriteria() output byte-for-byte (zero drift)', async () => {
    const { raw, data } = await readShared('criteria.v1.json');
    const fresh = await buildCriteria({ root: ROOT });
    assert.deepEqual(data, fresh);
    assert.equal(raw, JSON.stringify(fresh, null, 2) + '\n');
  });

  it('populates all 6 canonical pathology criteria sections accurately', async () => {
    const { data } = await readShared('criteria.v1.json');
    assert.equal(data.schema, 'han-criteria/v1');
    assert.equal(data.source, 'signout-app');

    for (const section of ['mitoses', 'allred', 'her2Ihc', 'her2DualIsh', 'pdl1', 'nodal']) {
      assert.ok(data[section] && typeof data[section] === 'object', `missing section ${section}`);
    }

    // 1. Mitoses: breast Nottingham, phyllodes, FNCLCC sarcoma, GIST, NET
    const { mitoses } = data;
    assert.equal(mitoses.breastNottingham.eyepieceMm, 22);
    assert.equal(mitoses.breastNottingham.fieldDiameterMm, 0.55);
    assert.deepEqual(
      mitoses.breastNottingham.scores.map((s) => [s.score, s.min, s.max]),
      [[1, 0, 8], [2, 9, 17], [3, 18, null]]
    );
    assert.equal(mitoses.phyllodes.per10Hpf.benign.lt, 5);
    assert.equal(mitoses.phyllodes.per10Hpf.malignant.gte, 10);
    assert.equal(mitoses.phyllodes.perMm2.benign.lt, 2.5);
    assert.equal(mitoses.phyllodes.perMm2.malignant.gte, 5);
    assert.deepEqual(
      mitoses.fnclccSarcoma.per10Hpf.scores.map((s) => [s.score, s.min, s.max]),
      [[1, 0, 13], [2, 14, 28], [3, 29, null]]
    );
    assert.deepEqual(
      mitoses.fnclccSarcoma.perMm2.scores.map((s) => [s.score, s.min, s.max]),
      [[1, 0, 5], [2, 6, 11], [3, 12, null]]
    );
    assert.equal(mitoses.gist.areaMm2, 5);
    assert.equal(mitoses.gist.cutoff, 5);
    assert.deepEqual(
      mitoses.net.tiers.map((t) => t.grade),
      ['G1', 'G2', 'G3']
    );
    assert.equal(mitoses.net.tiers[0].mitosesPer2Mm2.lt, 2);
    assert.equal(mitoses.net.tiers[0].ki67Pct.lt, 3);
    assert.equal(mitoses.net.tiers[2].mitosesPer2Mm2.gt, 20);
    assert.equal(mitoses.net.tiers[2].ki67Pct.gt, 20);

    // 2. Allred
    const { allred } = data;
    assert.deepEqual(allred.intensity.map((x) => x.score), [0, 1, 2, 3]);
    assert.deepEqual(allred.proportion.map((x) => x.score), [0, 1, 2, 3, 4, 5]);
    assert.equal(allred.positiveThreshold.gt, 2);
    assert.equal(allred.positiveThreshold.minPositiveTotal, 3);

    // 3. HER2 IHC (breast, gastric, colorectal)
    const { her2Ihc } = data;
    assert.equal(her2Ihc.breast.scoreOptions.length, 7);
    assert.deepEqual(her2Ihc.breast.patterns.map((p) => p.code), ['0', '0+', '1+', '2+', '2+', '2+', '3+']);
    assert.deepEqual(her2Ihc.gastric.scores.map((s) => s.code), ['0', '1+', '2+', '3+']);
    assert.deepEqual(her2Ihc.colorectal.scores.map((s) => s.code), ['0', '1+', '2+', '3+']);

    // 4. HER2 Dual ISH (ASCO/CAP Groups 1-5)
    const { her2DualIsh } = data;
    assert.equal(her2DualIsh.minNuclei, 20);
    assert.deepEqual(her2DualIsh.groups.map((g) => g.group), [1, 2, 3, 4, 5]);
    assert.equal(her2DualIsh.thresholds.ratioPositiveGte, 2);
    assert.equal(her2DualIsh.thresholds.her2SignalsLowLt, 4);
    assert.equal(her2DualIsh.thresholds.her2SignalsHighGte, 6);
    assert.equal(her2DualIsh.groups[0].status, 'Positive');
    assert.equal(her2DualIsh.groups[4].status, 'Negative');
    assert.deepEqual(her2DualIsh.groups[1].positiveIhcScores, ['3+']);
    assert.deepEqual(her2DualIsh.groups[2].positiveIhcScores, ['2+', '3+']);
    assert.deepEqual(her2DualIsh.groups[3].positiveIhcScores, ['3+']);

    // 5. PD-L1
    const { pdl1 } = data;
    assert.ok(pdl1.clones.standalone.length >= 4);
    assert.ok(pdl1.clones.gastric.length >= 3);
    assert.equal(pdl1.adequacy.minViableTumourCells, 100);
    assert.deepEqual(pdl1.tps.bands.map((b) => b.id), ['negative', 'low', 'high']);
    assert.deepEqual(pdl1.cps.gastricThresholds, [1, 5, 10]);
    assert.ok(pdl1.ic.label.includes('IC'));

    // 6. Nodal (AJCC ITC/micro/macro, ENE, vulva)
    const { nodal } = data;
    assert.equal(nodal.ajcc.itc.lteMm, 0.2);
    assert.equal(nodal.ajcc.micrometastasis.gtMm, 0.2);
    assert.equal(nodal.ajcc.micrometastasis.lteMm, 2);
    assert.equal(nodal.ajcc.macrometastasis.gtMm, 2);
    assert.equal(nodal.ene.extentThresholdMm, 2);
    assert.deepEqual(nodal.ene.extentOptions, ['2 mm or less', 'More than 2 mm']);
    assert.deepEqual(
      nodal.vulva.categories.map((c) => c.category),
      ['pN0(i+)', 'pN1mi', 'pN1a', 'pN1b', 'pN1c', 'pN2']
    );
  });
});

describe('shared data packs — wishlist.v1.json', () => {
  it('matches the pathexam-wishlist/v1 contract', async () => {
    const { data } = await readShared('wishlist.v1.json');
    assert.equal(data.schema, 'pathexam-wishlist/v1');
    assert.equal(data.source, 'pathexam');
    assert.ok(data.updatedAt === null || typeof data.updatedAt === 'string');
    assert.equal(typeof data.description, 'string');
    assert.ok(data.description.length > 0);
    assert.ok(Array.isArray(data.entities));
  });
});

describe('shared data packs — entities.v1.json', () => {
  it('matches fresh buildEntityCatalog() output byte-for-byte (zero drift)', async () => {
    const { buildEntityCatalog } = await import('../tools/build-entity-catalog.mjs');
    const { raw, data } = await readShared('entities.v1.json');
    const fresh = await buildEntityCatalog({ root: ROOT });
    assert.deepEqual(data, fresh);
    assert.equal(raw, JSON.stringify(fresh, null, 2) + '\n');
  });
});

describe('shared data packs — privacy & PHI guard', () => {
  for (const file of ['design-tokens.v1.json', 'criteria.v1.json', 'wishlist.v1.json', 'entities.v1.json']) {
    it(`${file} contains zero PHI or accession patterns (checkPhi)`, async () => {
      const { raw } = await readShared(file);
      const hits = checkPhi(raw, { allowAccession: false });
      assert.deepEqual(hits, [], `${file} triggered checkPhi: ${hits.join(', ')}`);
    });
  }
});
