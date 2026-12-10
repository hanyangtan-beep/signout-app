import test from 'node:test';
import assert from 'node:assert/strict';

import {
  REF_ATLAS_SCHEMA,
  cleanAtlasCaption,
  normaliseRefAtlas,
  loadCachedRefAtlas,
  saveCachedRefAtlas,
  clearCachedRefAtlas,
  resolveFieldReference,
  fetchPrivatePlateUrl,
  cachedPrivatePlateUrl,
  clearPrivatePlateCache,
  formatRefAtlasStatus
} from '../src/refatlas.js';
import { loadDriveReferenceAtlas, fetchDriveMediaBlob } from '../src/drive.js';

function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); }
  };
}

function makeCaches() {
  const stores = new Map();
  return {
    stores,
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const bucket = stores.get(name);
      return {
        async match(url) { return bucket.get(url) || undefined; },
        async put(url, res) { bucket.set(url, res); }
      };
    },
    async delete(name) { return stores.delete(name); }
  };
}

test('cleanAtlasCaption expands ExpertPath arrows, strips WHO fileId tokens and HTML tags', () => {
  const ep = "Vaguely nodular architecture <img src='/img/arrows/WS.png' alt='white solid arrow'/> surrounded by larger cells <img src='/img/arrows/WO.png' alt='white open arrow'/>.";
  assert.equal(
    cleanAtlasCaption(ep),
    'Vaguely nodular architecture (white solid arrow) surrounded by larger cells (white open arrow).'
  );
  const who = 'Invasive carcinoma &times;200 <<69904>> showing <b>nuclear</b> pleomorphism&nbsp;.';
  assert.equal(cleanAtlasCaption(who), 'Invasive carcinoma ×200 showing nuclear pleomorphism.');
});

test('normaliseRefAtlas validates schema, computes stats, and rejects PHI', () => {
  const raw = {
    schema: REF_ATLAS_SCHEMA,
    version: 1,
    wave: 'Wave 1',
    updatedAt: '2026-12-09T16:30:00Z',
    templates: {
      gallbladder: {
        fields: {
          diagnosis: {
            title: 'Gallbladder — reference atlas',
            groups: [
              {
                heading: 'Chronic cholecystitis',
                points: ['Rokitansky-Aschoff sinuses and transmural chronic inflammation.'],
                images: [
                  {
                    driveId: '1AbCdEfGhIjKlMnOpQr',
                    caption: 'Rokitansky-Aschoff sinuses extending into muscularis.',
                    credit: 'ExpertPath · Gallbladder',
                    source: 'ExpertPath'
                  },
                  { driveId: 'bad', caption: 'ignored invalid id' }
                ]
              }
            ]
          }
        }
      }
    }
  };
  const clean = normaliseRefAtlas(raw);
  assert.ok(clean);
  assert.equal(clean.stats.templateCount, 1);
  assert.equal(clean.stats.fieldCount, 1);
  assert.equal(clean.stats.groupCount, 1);
  assert.equal(clean.stats.plateCount, 1);
  assert.equal(clean.stats.sourceCounts.ExpertPath, 1);

  assert.equal(normaliseRefAtlas({ schema: 'wrong', templates: {} }), null);

  // PHI guard blocks accidental patient identifiers in captions.
  const phiRaw = structuredClone(raw);
  phiRaw.templates.gallbladder.fields.diagnosis.groups[0].images[0].caption = 'Patient Mr John Chan, HKID A123456(3)';
  assert.equal(normaliseRefAtlas(phiRaw), null);
});

test('account-scoped localStorage cache isolates private atlas between colleagues', () => {
  const storage = makeStorage();
  const atlas = normaliseRefAtlas({
    schema: REF_ATLAS_SCHEMA,
    templates: {
      appendix: {
        fields: {
          diagnosis: {
            groups: [{ heading: 'Acute appendicitis', images: [{ driveId: '1ValidDriveId123456', caption: 'Transmural neutrophils', source: 'ExpertPath' }] }]
          }
        }
      }
    }
  });
  assert.equal(saveCachedRefAtlas('owner@gmail.com', { fileId: 'F1', modifiedTime: '2026-12-09T16:30:00Z', atlas }, storage), true);
  assert.equal(loadCachedRefAtlas('owner@gmail.com', storage)?.fileId, 'F1');
  assert.equal(loadCachedRefAtlas('colleague@gmail.com', storage), null);
  clearCachedRefAtlas(storage);
  assert.equal(loadCachedRefAtlas('owner@gmail.com', storage), null);
});

test('resolveFieldReference overlays matching groups, fills empty groups, synthesises new galleries, and falls back silently', () => {
  const atlas = normaliseRefAtlas({
    schema: REF_ATLAS_SCHEMA,
    templates: {
      liver_biopsy: {
        fields: {
          steatDx: {
            groups: [
              {
                heading: 'Steatosis grade',
                images: [{ driveId: '1SteatosisDrivePlateA', caption: 'Macrovesicular steatosis, H&E', credit: 'ExpertPath · Liver', source: 'ExpertPath' }]
              },
              {
                heading: 'Empty criteria group',
                images: [{ driveId: '1EmptyFilledDrivePlate', caption: 'Ballooned hepatocyte with Mallory-Denk body', credit: 'ClinicalKey · MacSween 8e', source: 'ClinicalKey' }]
              }
            ]
          }
        }
      },
      gallbladder: {
        fields: {
          finding: {
            title: 'Gallbladder — private reference plates',
            groups: [
              {
                heading: 'Acute cholecystitis',
                points: ['Oedema, congestion, and transmural acute inflammation.'],
                images: [{ driveId: '1GallbladderAcutePlate', caption: 'Acute gangrenous cholecystitis', credit: 'ExpertPath · Gallbladder', source: 'ExpertPath' }]
              }
            ]
          }
        }
      }
    }
  });

  // 1. Existing field with a defective group + an empty Criteria-only group + an untouched group.
  const liverField = {
    id: 'steatDx',
    label: 'Steatosis',
    reference: {
      title: 'Steatosis reference',
      columns: 2,
      groups: [
        {
          heading: 'Steatosis grade',
          points: ['Mild 5–33%, moderate 34–66%, severe >66%.'],
          images: [{ src: 'assets/reference/liver_biopsy/steatosis_grades.jpg', caption: 'Old composite' }],
          links: [{ label: 'ExpertPath', url: 'https://app.expertpath.com/example' }]
        },
        {
          heading: 'Empty criteria group',
          points: ['Look for hepatocyte ballooning.'],
          images: []
        },
        {
          heading: 'Untouched group',
          images: [{ src: 'assets/reference/liver_biopsy/keep_me.jpg', caption: 'Keep me' }]
        }
      ]
    }
  };

  // Silent fallback when atlas is null:
  assert.equal(resolveFieldReference('liver_biopsy', liverField, null), liverField.reference);

  // Connected private atlas:
  const merged = resolveFieldReference('liver_biopsy', liverField, atlas);
  assert.equal(merged.groups[0].images[0].driveId, '1SteatosisDrivePlateA');
  assert.equal(merged.groups[0].images[0].fallbackSrc, 'assets/reference/liver_biopsy/steatosis_grades.jpg');
  assert.deepEqual(merged.groups[0].points, ['Mild 5–33%, moderate 34–66%, severe >66%.']);
  assert.equal(merged.groups[0].links.length, 1);
  // Empty group now illustrated:
  assert.equal(merged.groups[1].images.length, 1);
  assert.equal(merged.groups[1].images[0].driveId, '1EmptyFilledDrivePlate');
  assert.equal(merged.groups[1].images[0].fallbackSrc, '');
  // Untouched group stays open-licence:
  assert.equal(merged.groups[2].images[0].src, 'assets/reference/liver_biopsy/keep_me.jpg');

  // 2. Previously unillustrated template field gets a full gallery when connected, null when disconnected:
  const gbField = { id: 'finding', label: 'Diagnosis', options: ['Chronic cholecystitis', 'Acute cholecystitis'] };
  assert.equal(resolveFieldReference('gallbladder', gbField, null), null);
  const gbRef = resolveFieldReference('gallbladder', gbField, atlas);
  assert.ok(gbRef);
  assert.equal(gbRef.title, 'Gallbladder — private reference plates');
  assert.equal(gbRef.groups[0].images[0].driveId, '1GallbladderAcutePlate');
});

test('fetchPrivatePlateUrl caches blobs in Cache API + memory, falls back silently on error, and clears on sign-out', async () => {
  const cachesImpl = makeCaches();
  let nextBlobId = 1;
  const revoked = [];
  const urlApi = {
    createObjectURL: () => `blob:test-${nextBlobId++}`,
    revokeObjectURL: (u) => revoked.push(u)
  };
  let networkCalls = 0;
  const fetchBlob = async (_cfg, id) => {
    networkCalls += 1;
    if (id === '1FailDriveId9999') throw new Error('403 Forbidden');
    return new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' });
  };

  const im = { driveId: '1PlateCacheTest01', fallbackSrc: 'assets/reference/fallback.jpg' };
  const u1 = await fetchPrivatePlateUrl({ account: 'owner@gmail.com' }, im, { fetchBlob, account: 'owner@gmail.com', cachesImpl, urlApi });
  assert.equal(u1, 'blob:test-1');
  assert.equal(networkCalls, 1);
  assert.equal(cachedPrivatePlateUrl('owner@gmail.com', '1PlateCacheTest01'), 'blob:test-1');

  // Second call hits in-memory cache (0 network calls):
  const u2 = await fetchPrivatePlateUrl({ account: 'owner@gmail.com' }, im, { fetchBlob, account: 'owner@gmail.com', cachesImpl, urlApi });
  assert.equal(u2, 'blob:test-1');
  assert.equal(networkCalls, 1);

  // Error falls back silently to fallbackSrc:
  const uFail = await fetchPrivatePlateUrl(
    { account: 'owner@gmail.com' },
    { driveId: '1FailDriveId9999', fallbackSrc: 'assets/reference/fallback.jpg' },
    { fetchBlob, account: 'owner@gmail.com', cachesImpl, urlApi }
  );
  assert.equal(uFail, 'assets/reference/fallback.jpg');

  // Sign-out wipes memory URLs and Cache API store:
  await clearPrivatePlateCache({ cachesImpl, urlApi });
  assert.deepEqual(revoked, ['blob:test-1']);
  assert.equal(cachedPrivatePlateUrl('owner@gmail.com', '1PlateCacheTest01'), '');
  assert.equal(cachesImpl.stores.size, 0);
});

test('loadDriveReferenceAtlas short-circuits on unchanged modifiedTime and degrades cleanly under drive.file', async () => {
  const calls = [];
  const api = async (_cfg, url) => {
    calls.push(url);
    const decoded = decodeURIComponent(url);
    if (url.includes('/files/FOLD?')) {
      return new globalThis.Response(JSON.stringify({ id: 'FOLD', trashed: false, mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true } }));
    }
    if (decoded.includes("name='reference-atlas.v1.json'")) {
      return new globalThis.Response(JSON.stringify({ files: [{ id: 'ATLAS123', modifiedTime: '2026-12-09T16:30:00Z' }] }));
    }
    if (url.includes('/files/ATLAS123?alt=media')) {
      return new globalThis.Response(JSON.stringify({ schema: REF_ATLAS_SCHEMA, templates: {} }));
    }
    if (url.includes('/files/IMG789?alt=media')) {
      return new globalThis.Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Type': 'image/jpeg' } });
    }
    return new globalThis.Response('{}', { status: 404 });
  };

  const cfg = { folderId: 'FOLD', folderName: 'Pathology reports', scopeMode: 'full', account: 'owner@gmail.com' };
  // Unchanged modifiedTime skips downloading JSON body:
  const skip = await loadDriveReferenceAtlas(cfg, { cachedModifiedTime: '2026-12-09T16:30:00Z' }, api);
  assert.equal(skip.found, true);
  assert.equal(skip.unchanged, true);
  assert.equal(calls.some((u) => u.includes('ATLAS123?alt=media')), false);

  // Changed modifiedTime downloads JSON body:
  const fresh = await loadDriveReferenceAtlas(cfg, { cachedModifiedTime: '2026-12-01T00:00:00Z' }, api);
  assert.equal(fresh.found, true);
  assert.equal(fresh.unchanged, false);
  assert.equal(fresh.atlas.schema, REF_ATLAS_SCHEMA);

  // fetchDriveMediaBlob returns a Blob:
  const blob = await fetchDriveMediaBlob(cfg, 'IMG789', api);
  assert.equal(blob.size, 4);

  // drive.file cannot see the file -> returns found: false, scopeDenied: true without throwing:
  const emptyApi = async (_cfg, url) => {
    if (url.includes('/files/FOLD?')) {
      return new globalThis.Response(JSON.stringify({ id: 'FOLD', trashed: false, mimeType: 'application/vnd.google-apps.folder', capabilities: { canAddChildren: true } }));
    }
    return new globalThis.Response(JSON.stringify({ files: [] }));
  };
  const denied = await loadDriveReferenceAtlas({ ...cfg, scopeMode: 'file' }, {}, emptyApi);
  assert.equal(denied.found, false);
  assert.equal(denied.scopeDenied, true);
  assert.match(formatRefAtlasStatus({ signedIn: true, scopeDenied: true, scopeMode: 'file' }), /Drive scope to "drive"/);
});
