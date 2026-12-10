import test from 'node:test';
import assert from 'node:assert/strict';
import {
  searchOrderableStains,
  parseStainInputList,
  addPendingStainsToPart,
  buildStainOrderText,
  formatStainResultsSentence,
  insertStainsIntoMicroscopy
} from '../src/holdstains.js';
import { HOSPITAL_DIAGNOSTIC_STAINS, findHospitalStain } from '../src/ihcinventory.js';
import { partHoldReasonsOf, togglePartHoldReason } from '../src/readiness.js';
import { loadAll } from '../src/registry.js';
import { createCase, generateCase, isVisible } from '../src/engine.js';
import { buildPayload, MICRO_DX_KEYS } from '../src/lisbridge.js';

test('searchOrderableStains grounds against QMH 187 diagnostic stains + special stains using standard pathology names', () => {
  const ki67 = searchOrderableStains('MIB1', HOSPITAL_DIAGNOSTIC_STAINS);
  assert.equal(ki67[0]?.name, 'Ki-67', 'raw LIS code MIB1 must resolve to standard Ki-67');

  const sma = searchOrderableStains('Actin', HOSPITAL_DIAGNOSTIC_STAINS);
  assert.equal(sma[0]?.name, 'SMA', 'raw LIS code Actin must resolve to standard SMA');

  const ae = searchOrderableStains('AE1/AE3', HOSPITAL_DIAGNOSTIC_STAINS);
  assert.equal(ae[0]?.name, 'AE1/AE3');

  const pasd = searchOrderableStains('PAS-D', HOSPITAL_DIAGNOSTIC_STAINS);
  assert.equal(pasd[0]?.name, 'PAS-D');
  assert.equal(pasd[0]?.category, 'Special');
});

test('parseStainInputList & addPendingStainsToPart support comma-separated entry and multi-reason holds (IHC + Levels + Special stains)', () => {
  const parsed = parseStainInputList('MIB1, AE1/AE3, PAS-D, EBER', HOSPITAL_DIAGNOSTIC_STAINS, findHospitalStain);
  assert.deepEqual(parsed.map((x) => [x.name, x.category]), [
    ['Ki-67', 'IHC'],
    ['AE1/AE3', 'IHC'],
    ['PAS-D', 'Special'],
    ['EBER ISH', 'ISH']
  ]);

  const part = { label: 'A', partStatus: 'hold', values: {} };
  togglePartHoldReason(part, 'Levels');
  const added = addPendingStainsToPart(part, 'TTF-1, p40, PAS-D', {
    block: 'A1',
    inventory: HOSPITAL_DIAGNOSTIC_STAINS,
    findHospitalStainFn: findHospitalStain
  });
  assert.equal(added.length, 3);
  assert.deepEqual(partHoldReasonsOf(part), ['IHC', 'Levels', 'Special stains']);

  // Duplicate stain on same block is ignored
  const dup = addPendingStainsToPart(part, 'TTF-1', { block: 'A1', inventory: HOSPITAL_DIAGNOSTIC_STAINS, findHospitalStainFn: findHospitalStain });
  assert.equal(dup.length, 0);

  part.holdNote = 'deeper x3';
  const order = buildStainOrderText(part, 0);
  assert.equal(order, 'Block A1: TTF-1, p40, PAS-D; Levels; deeper x3');
});

test('formatStainResultsSentence outputs clean British-English IHC, ISH, and special-stain prose and ignores pending stains', () => {
  const fmt = formatStainResultsSentence([
    { name: 'TTF-1', category: 'IHC', status: 'pos', note: 'diffuse nuclear' },
    { name: 'Napsin A', category: 'IHC', status: 'equiv', note: 'weak' },
    { name: 'p40', category: 'IHC', status: 'neg', note: '' },
    { name: 'Ki-67', category: 'IHC', status: 'pending', note: '' },
    { name: 'EBER ISH', category: 'ISH', status: 'neg', note: '' },
    { name: 'GMS', category: 'Special', status: 'neg', note: '' },
    { name: 'ZN', category: 'Special', status: 'neg', note: '' }
  ]);
  assert.equal(fmt.resultedCount, 6);
  assert.equal(fmt.pendingCount, 1);
  assert.equal(
    fmt.sentence,
    'Immunohistochemical staining is positive for TTF-1 (diffuse nuclear), focal/equivocal for Napsin A (weak) and negative for p40. In situ hybridisation is negative for EBER. Special stains for GMS and ZN are negative.'
  );
  assert.ok(!fmt.sentence.includes('Ki-67'), 'pending stain must not appear in formatted result sentence');
});

test('insertStainsIntoMicroscopy writes into the part Microscopy field (or Microscopy edit fallback) and flows into Copy Micro + Dx', async () => {
  const all = await loadAll();
  const gastricSchema = all.gastric_biopsy.schema;
  const cs = createCase(gastricSchema);
  cs.meta = { accession: 'S2609001', status: 'draft' };

  const { sentence } = formatStainResultsSentence([
    { name: 'Synaptophysin', category: 'IHC', status: 'pos', note: '' },
    { name: 'Chromogranin A', category: 'IHC', status: 'neg', note: '' }
  ]);

  const res = insertStainsIntoMicroscopy({
    caseState: cs,
    partIndex: 0,
    schema: gastricSchema,
    generateFn: (c) => generateCase(all, c),
    fieldVisibleFn: (f, p) => isVisible(f, p.values),
    sentence
  });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'field');
  const out = generateCase(all, cs);
  assert.ok(out.microscopy.includes(sentence), 'inserted IHC prose must appear in Microscopic examination');
  const microDxPayload = buildPayload(out, MICRO_DX_KEYS);
  assert.ok(microDxPayload.includes(sentence), 'inserted IHC prose must flow into Copy Micro + Dx payload');
  assert.ok(!microDxPayload.includes('<<<COMMENT>>>'));

  // Re-inserting the same sentence is rejected cleanly without duplication
  const dup = insertStainsIntoMicroscopy({
    caseState: cs,
    partIndex: 0,
    schema: gastricSchema,
    generateFn: (c) => generateCase(all, c),
    fieldVisibleFn: (f, p) => isVisible(f, p.values),
    sentence
  });
  assert.equal(dup.ok, false);

  // Fallback when manual Microscopy edit already exists
  cs.edits = { microscopy: 'Custom microscopic paragraph.' };
  const { sentence: s2 } = formatStainResultsSentence([{ name: 'PAS-D', category: 'Special', status: 'neg', note: '' }]);
  const resEdit = insertStainsIntoMicroscopy({
    caseState: cs,
    partIndex: 0,
    schema: gastricSchema,
    generateFn: (c) => generateCase(all, c),
    sentence: s2
  });
  assert.equal(resEdit.ok, true);
  assert.equal(resEdit.mode, 'edit');
  assert.ok(cs.edits.microscopy.includes('Custom microscopic paragraph.'));
  assert.ok(cs.edits.microscopy.includes('Special stain for PAS-D is negative.'));
});
