import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  WISHLIST_SCHEMA,
  DEFAULT_WISHLIST_URL,
  normaliseWishlist,
  loadWishlist,
  matchWishlist
} from '../src/wishlist.js';

const SAMPLE_WISHLIST = {
  schema: 'pathexam-wishlist/v1',
  updatedAt: '2026-12-05T00:00:00Z',
  entities: [
    {
      id: 'thyroid-tall-cell',
      name: 'Papillary thyroid carcinoma, tall cell subtype',
      organ: 'Thyroid',
      priority: 'high',
      templates: ['thyroid_carcinoma'],
      keywords: ['tall cell', 'tall-cell'],
      exam: 'FRCPath / HKCPath'
    },
    {
      id: 'skin-mcc',
      name: 'Merkel cell carcinoma',
      organ: 'Skin',
      priority: 'high',
      templates: ['skin_excision'],
      keywords: ['merkel cell carcinoma'],
      exam: 'FRCPath'
    },
    {
      id: 'bladder-malakoplakia',
      name: 'Malakoplakia',
      organ: 'GU',
      priority: 'medium',
      templates: ['bladder_biopsy'],
      keywords: ['malakoplakia'],
      exam: 'HKCPath'
    },
    {
      id: 'breast-mucinous',
      name: 'Mucinous carcinoma of breast',
      organ: 'Breast',
      priority: 'normal',
      templates: ['breast_carcinoma'],
      keywords: ['mucinous'],
      exam: 'FRCPath'
    },
    {
      id: 'soft-tissue-generic',
      name: 'Soft tissue tumour resection',
      organ: 'Soft tissue',
      priority: 'low',
      templates: ['soft_tissue_tumour'],
      keywords: [],
      exam: 'FRCPath'
    }
  ]
};

test('DEFAULT_WISHLIST_URL points to the shared wishlist pack', () => {
  assert.equal(DEFAULT_WISHLIST_URL, 'assets/shared/wishlist.v1.json');
  assert.equal(WISHLIST_SCHEMA, 'pathexam-wishlist/v1');
});

test('normaliseWishlist handles null, malformed, wrong-schema, and valid payloads safely', () => {
  assert.deepEqual(normaliseWishlist(null), { schema: WISHLIST_SCHEMA, updatedAt: '', entities: [] });
  assert.deepEqual(normaliseWishlist(undefined), { schema: WISHLIST_SCHEMA, updatedAt: '', entities: [] });
  assert.deepEqual(normaliseWishlist('bad'), { schema: WISHLIST_SCHEMA, updatedAt: '', entities: [] });
  assert.deepEqual(normaliseWishlist([]), { schema: WISHLIST_SCHEMA, updatedAt: '', entities: [] });
  assert.deepEqual(
    normaliseWishlist({ schema: 'other/v1', updatedAt: '2026-12-05', entities: [{ id: 'x', name: 'X' }] }),
    { schema: WISHLIST_SCHEMA, updatedAt: '', entities: [] }
  );

  const norm = normaliseWishlist({
    schema: 'pathexam-wishlist/v1',
    updatedAt: ' 2026-12-05T00:00:00Z ',
    entities: [
      null,
      { id: '', name: 'Missing id' },
      { id: 'no-name', name: '   ' },
      {
        id: ' gist ',
        name: ' Gastrointestinal stromal tumour ',
        organ: ' GI ',
        priority: 'HIGH',
        templates: ['gi_tumour', 'gi_tumour', 42, ''],
        keywords: ['GIST', 'gist', 'gastrointestinal stromal tumour'],
        exam: ['FRCPath', 'HKCPath']
      },
      {
        id: 'unknown-priority',
        name: 'Schwannoma',
        priority: 'urgent'
      }
    ]
  });

  assert.equal(norm.updatedAt, '2026-12-05T00:00:00Z');
  assert.equal(norm.entities.length, 2);
  assert.deepEqual(norm.entities[0], {
    id: 'gist',
    name: 'Gastrointestinal stromal tumour',
    organ: 'GI',
    priority: 'high',
    templates: ['gi_tumour'],
    keywords: ['GIST', 'gastrointestinal stromal tumour'],
    exam: 'FRCPath / HKCPath'
  });
  assert.equal(norm.entities[1].priority, 'normal');
  assert.deepEqual(norm.entities[1].templates, []);
  assert.deepEqual(norm.entities[1].keywords, []);
});

test('loadWishlist fetches JSON cleanly and falls back gracefully on 404, bad JSON, or network error', async () => {
  const seenUrls = [];
  const okFetch = async (url) => {
    seenUrls.push(url);
    return { ok: true, status: 200, json: async () => SAMPLE_WISHLIST };
  };
  const loaded = await loadWishlist({ fetchImpl: okFetch });
  assert.deepEqual(seenUrls, [DEFAULT_WISHLIST_URL]);
  assert.equal(loaded.entities.length, SAMPLE_WISHLIST.entities.length);

  const notFound = await loadWishlist({
    url: 'assets/shared/missing.json',
    fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) })
  });
  assert.deepEqual(notFound.entities, []);

  const networkFail = await loadWishlist({
    fetchImpl: async () => { throw new Error('offline'); }
  });
  assert.deepEqual(networkFail.entities, []);

  const badJson = await loadWishlist({
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('invalid'); } })
  });
  assert.deepEqual(badJson.entities, []);

  const noFetch = await loadWishlist({ fetchImpl: null });
  assert.deepEqual(noFetch.entities, []);
});

test('matchWishlist returns [] cleanly for empty wishlist scaffold', () => {
  const scaffold = { schema: 'pathexam-wishlist/v1', updatedAt: '2026-12-05T00:00:00Z', entities: [] };
  const caseState = {
    schemaId: 'thyroid_carcinoma',
    parts: [{ label: 'A', templateId: 'thyroid_carcinoma', values: { subtype: 'Tall cell' } }]
  };
  const out = { diagnosis: 'THYROID, right lobe - PAPILLARY THYROID CARCINOMA, tall cell subtype' };
  assert.deepEqual(matchWishlist(caseState, out, scaffold), []);
  assert.deepEqual(matchWishlist(caseState, out, null), []);
});

test('matchWishlist matches template with empty keywords directly, and requires keyword hit when keywords are non-empty', () => {
  // Template match with empty keywords suffices.
  const softTissueCase = {
    schemaId: 'soft_tissue_tumour',
    parts: [{ label: 'A', templateId: 'soft_tissue_tumour', values: { histology: 'Spindle cell neoplasm' } }]
  };
  const softHits = matchWishlist(softTissueCase, { diagnosis: 'THIGH - SPINDLE CELL NEOPLASM' }, SAMPLE_WISHLIST);
  assert.deepEqual(softHits, [
    {
      id: 'soft-tissue-generic',
      name: 'Soft tissue tumour resection',
      organ: 'Soft tissue',
      priority: 'low',
      exam: 'FRCPath',
      matchedPart: 'A'
    }
  ]);

  // Template match with non-empty keywords does NOT fire when keyword is absent.
  const classicPtcCase = {
    schemaId: 'thyroid_carcinoma',
    parts: [{ label: 'A', templateId: 'thyroid_carcinoma', values: { subtype: 'Classic' } }]
  };
  const noHits = matchWishlist(
    classicPtcCase,
    { diagnosis: 'THYROID, right lobe - PAPILLARY THYROID CARCINOMA, classic' },
    SAMPLE_WISHLIST
  );
  assert.deepEqual(noHits, []);

  // Template + keyword hit in part.values fires case-insensitively.
  const tallCellValuesCase = {
    schemaId: 'thyroid_carcinoma',
    parts: [{ label: 'A', templateId: 'thyroid_carcinoma', values: { subtype: 'Tall Cell Variant' } }]
  };
  const valHits = matchWishlist(
    tallCellValuesCase,
    { diagnosis: 'THYROID, right lobe - PAPILLARY THYROID CARCINOMA' },
    SAMPLE_WISHLIST
  );
  assert.equal(valHits.length, 1);
  assert.equal(valHits[0].id, 'thyroid-tall-cell');
  assert.equal(valHits[0].matchedPart, 'A');
});

test('matchWishlist matches specific multi-word and exact diagnosis keywords without false-positive single-word spillover', () => {
  // Multi-word keyword hits in out.diagnosis even when template differs.
  const genericCase = {
    schemaId: 'general_biopsy',
    parts: [{ label: 'A', templateId: 'general_biopsy', values: {} }]
  };
  const mccHits = matchWishlist(
    genericCase,
    { diagnosis: 'SKIN, left cheek, biopsy - MERKEL CELL CARCINOMA' },
    SAMPLE_WISHLIST
  );
  assert.equal(mccHits.length, 1);
  assert.equal(mccHits[0].id, 'skin-mcc');
  assert.equal(mccHits[0].matchedPart, 'A');

  // Exact single-word entity diagnosis hit works across templates.
  const malakoHits = matchWishlist(
    genericCase,
    { diagnosis: 'COLON, sigmoid, biopsy - MALAKOPLAKIA' },
    SAMPLE_WISHLIST
  );
  assert.equal(malakoHits.length, 1);
  assert.equal(malakoHits[0].id, 'bladder-malakoplakia');

  // Generic single-word modifier ("mucinous") scoped to breast_carcinoma does NOT spill into colon_carcinoma.
  const colonCase = {
    schemaId: 'colon_carcinoma',
    parts: [{ label: 'A', templateId: 'colon_carcinoma', values: { histologicType: 'Mucinous adenocarcinoma' } }]
  };
  const colonHits = matchWishlist(
    colonCase,
    { diagnosis: 'COLON, sigmoid - MUCINOUS ADENOCARCINOMA' },
    SAMPLE_WISHLIST
  );
  assert.deepEqual(colonHits, []);
});

test('matchWishlist deduplicates by entity.id and sorts by priority (high > medium > normal > low)', () => {
  const multiPartCase = {
    schemaId: 'soft_tissue_tumour',
    parts: [
      { label: 'A', templateId: 'soft_tissue_tumour', values: {} },
      { label: 'B', templateId: 'breast_carcinoma', values: { histologicType: 'Mucinous carcinoma' } },
      { label: 'C', templateId: 'bladder_biopsy', values: { finding: 'Malakoplakia' } },
      { label: 'D', templateId: 'thyroid_carcinoma', values: { subtype: 'Tall cell' } },
      { label: 'E', templateId: 'thyroid_carcinoma', values: { subtype: 'Tall-cell' } }
    ]
  };
  const out = {
    diagnosis: [
      '(A) SOFT TISSUE - SPINDLE CELL TUMOUR',
      '(B) BREAST, left - MUCINOUS CARCINOMA',
      '(C) BLADDER - MALAKOPLAKIA',
      '(D) THYROID, right lobe - PAPILLARY THYROID CARCINOMA, tall cell subtype',
      '(E) THYROID, left lobe - PAPILLARY THYROID CARCINOMA, tall cell subtype'
    ].join('\n')
  };

  // Include a duplicate entity id in the wishlist input to confirm deduplication.
  const wishlistWithDup = {
    ...SAMPLE_WISHLIST,
    entities: [
      ...SAMPLE_WISHLIST.entities,
      { ...SAMPLE_WISHLIST.entities[0], priority: 'low' }
    ]
  };

  const hits = matchWishlist(multiPartCase, out, wishlistWithDup);
  assert.deepEqual(
    hits.map((h) => [h.id, h.priority, h.matchedPart]),
    [
      ['thyroid-tall-cell', 'high', 'D'],
      ['bladder-malakoplakia', 'medium', 'C'],
      ['breast-mucinous', 'normal', 'B'],
      ['soft-tissue-generic', 'low', 'A']
    ]
  );
});
