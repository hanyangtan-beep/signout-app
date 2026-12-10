import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractPriorSummary,
  mapPriorToCaseFields,
  mapPriorToPartFields,
  appendPriorNoteToImaging
} from '../src/priorlookup.js';
import { loadAll } from '../src/registry.js';
import { createCase, generateCase } from '../src/engine.js';
import { buildPayload, MICRO_DX_KEYS } from '../src/lisbridge.js';

test('extractPriorSummary & mapPriorToCaseFields populate lung_carcinoma completion resection prior fields cleanly', async () => {
  const all = await loadAll();
  const lungSchema = all.lung_carcinoma.schema;
  const prior = createCase(lungSchema);
  prior.meta = { accession: 'S26-01234', status: 'signed' };
  prior.drive = { savedAt: '2026-09-03T10:15:00Z' };
  prior.options = { ...(prior.options || {}), printPTNM: true };
  prior.parts[0].values = {
    ...prior.parts[0].values,
    procedure: 'Wedge resection',
    laterality: 'Right',
    histType: 'Invasive non-mucinous adenocarcinoma',
    invasiveSizeMm: '8',
    tumourSizeMm: '8'
  };
  const priorOut = generateCase(all, prior);
  const summary = extractPriorSummary(prior, priorOut, { templateLabel: 'Lung Ca' });

  assert.equal(summary.accession, 'S26-01234');
  assert.equal(summary.date, '03/09/2026');
  assert.equal(summary.procedure, 'Wedge resection');
  assert.equal(summary.sizeMm, '8');
  assert.match(summary.pT, /^pT1a/);
  assert.deepEqual(summary.phiWarnings, []);

  const { patch, filledLabels } = mapPriorToCaseFields(summary, lungSchema.caseFields, { sourceFieldId: 'priorAccession' });
  assert.equal(patch.priorAccession, 'S26-01234');
  assert.equal(patch.priorDate, '03/09/2026');
  assert.equal(patch.priorProcedure, 'wedge resection');
  assert.equal(patch.priorSizeMm, '8');
  assert.match(patch.priorPT, /^pT1a/);
  assert.ok(filledLabels.length >= 5);
});

test('extractPriorSummary extracts prior sentinel node counts and prior breast core biomarkers cleanly', async () => {
  const all = await loadAll();
  const breastSchema = all.breast_carcinoma.schema;

  // 1. Prior sentinel lymph node specimen
  const slnCase = {
    schemaId: 'lymph_node',
    meta: { accession: 'S26-01200', status: 'signed' },
    drive: { savedAt: '2026-09-01T09:00:00Z' },
    parts: [{ label: 'A', values: { nodesTotal: '2', positiveNodes: '1', largestDeposit: '4', metCategory: 'Macrometastasis' } }]
  };
  const slnSummary = extractPriorSummary(slnCase, null, { templateLabel: 'Lymph node' });
  assert.equal(slnSummary.slnSummary, '1/2, macrometastasis, 4 mm');
  const slnMap = mapPriorToCaseFields(slnSummary, breastSchema.caseFields, { sourceFieldId: 'priorSlnAccession' });
  assert.equal(slnMap.patch.priorSlnAccession, 'S26-01200');
  assert.equal(slnMap.patch.priorSlnSummary, '1/2, macrometastasis, 4 mm');

  // 2. Prior breast core biopsy with ER/PR/HER2/Ki-67
  const coreCase = {
    schemaId: 'breast_biopsy',
    meta: { accession: 'S26-00789', status: 'signed' },
    drive: { savedAt: '2026-08-18T11:00:00Z' },
    parts: [{
      label: 'A',
      values: {
        invType: 'Invasive breast carcinoma of no special type',
        er: 'Positive, strong',
        pr: 'Negative',
        her2Ihc: 'Positive',
        her2Score: '3+',
        ki67: '25'
      }
    }]
  };
  const coreSummary = extractPriorSummary(coreCase, null, { templateLabel: 'Breast core' });
  assert.equal(coreSummary.biomarkerSummary, 'ER positive, PR negative, HER2 positive (3+), Ki-67 25%');
  const bioMap = mapPriorToPartFields(coreSummary, breastSchema.fields);
  assert.equal(bioMap.patch.priorBiomarkerAccession, 'S26-00789');
  assert.equal(bioMap.patch.priorBiomarkerSummary, 'ER positive, PR negative, HER2 positive (3+), Ki-67 25%');
});

test('appendPriorNoteToImaging is idempotent, never leaks into LIS payload, and PHI check catches HKID', async () => {
  const all = await loadAll();
  const gastricSchema = all.gastric_biopsy.schema;
  const target = createCase(gastricSchema);
  target.meta = { accession: 'S26-09999', status: 'draft', imaging: '' };

  const summary = extractPriorSummary({
    meta: { accession: 'S26-01234', status: 'signed' },
    drive: { savedAt: '2026-08-12T08:00:00Z' },
    parts: [{ label: 'A', values: { procedure: 'polypectomy', histType: 'Tubular adenoma with high-grade dysplasia' } }]
  }, { diagnosis: 'COLON, polyp, polypectomy:\n- TUBULAR ADENOMA with HIGH GRADE DYSPLASIA.' }, { templateLabel: 'Colonic polyp' });

  const r1 = appendPriorNoteToImaging(target, summary);
  assert.equal(r1.changed, true);
  assert.match(target.meta.imaging, /Prior S26-01234 \(12\/08\/2026\)/);

  // Calling again with same accession does not duplicate
  const r2 = appendPriorNoteToImaging(target, summary);
  assert.equal(r2.changed, false);

  // Never leaks into Copy Micro + Dx
  const out = generateCase(all, target);
  assert.ok(!buildPayload(out, MICRO_DX_KEYS).includes('Prior S26-01234'));

  // PHI guard catches HKID if present in prior text
  const dirtySummary = extractPriorSummary({
    meta: { accession: 'S26-01235', status: 'signed' },
    parts: [{ label: 'A', values: { histType: 'Adenocarcinoma HKID A123456(7)' } }]
  });
  assert.ok(dirtySummary.phiWarnings.length > 0, 'HKID in prior text must trigger phiWarnings');
});
