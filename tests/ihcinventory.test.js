import test from 'node:test';
import assert from 'node:assert/strict';

import {
  HOSPITAL_IHC_INVENTORY,
  HOSPITAL_DIAGNOSTIC_STAINS,
  HOSPITAL_IMMUNO_CODES,
  HOSPITAL_ISH_CODES,
  HOSPITAL_IMMUNO_NAMES,
  HOSPITAL_ISH_NAMES,
  HOSPITAL_IHC_PROMPT_LIST,
  findHospitalStain
} from '../src/ihcinventory.js';
import { IHC_SYSTEM_PROMPT, buildIhcPrompt, vetIhcReply } from '../src/aiihc.js';
import { DRAFT_SYSTEM_PROMPT, buildDraftPrompt } from '../src/aidraft.js';

test('QMH IHC inventory counts and control exclusions are exact', () => {
  assert.equal(HOSPITAL_IHC_INVENTORY.length, 190);
  assert.equal(HOSPITAL_IMMUNO_CODES.length, 184);
  assert.equal(HOSPITAL_ISH_CODES.length, 5);
  assert.equal(HOSPITAL_IMMUNO_NAMES.length, 184);
  assert.equal(HOSPITAL_ISH_NAMES.length, 3);
  assert.equal(HOSPITAL_DIAGNOSTIC_STAINS.length, 187);

  // Control entries must never match as diagnostic stains
  assert.equal(findHospitalStain('-ve'), null);
  assert.equal(findHospitalStain('RNA +ve'), null);
  assert.equal(findHospitalStain('ISH -ve'), null);
});

test('findHospitalStain resolves standard pathology names, QMH codes, and qualifiers', () => {
  const cases = [
    ['SMA', 'Actin', 'SMA'],
    ['Smooth Muscle Actin', 'Actin', 'SMA'],
    ['AE1/AE3', 'AE', 'AE1/AE3'],
    ['Ki-67', 'MIB1', 'Ki-67'],
    ['Ki-67 (MIB1)', 'MIB1', 'Ki-67'],
    ['TTF-1', 'TTF', 'TTF-1'],
    ['34βE12', 'K903', '34betaE12'],
    ['34betaE12', 'K903', '34betaE12'],
    ['HepPar-1', 'Hepa', 'HepPar-1'],
    ['CD117', 'c-kit', 'CD117'],
    ['Chromogranin A', 'CG', 'Chromogranin A'],
    ['Synaptophysin', 'Syn', 'Synaptophysin'],
    ['BRG1', 'SMARCA4', 'SMARCA4'],
    ['SMARCB1', 'INI-1', 'INI1'],
    ['p57 IHC', 'p57***', 'p57'],
    ['AR', 'AR.', 'AR'],
    ['EBER ISH', 'EBER', 'EBER ISH'],
    ['Kappa ISH', 'K-ISH', 'Kappa ISH'],
    ['Lambda ISH', 'L-ISH', 'Lambda ISH'],
    ['BRAF V600E', 'BRAF V600E', 'BRAF V600E']
  ];
  for (const [query, expectedCode, expectedDisplay] of cases) {
    const hit = findHospitalStain(query);
    assert.ok(hit, `Expected match for "${query}"`);
    assert.equal(hit.code, expectedCode);
    assert.equal(hit.displayName, expectedDisplay);
  }
});

test('findHospitalStain returns null for stains not stocked in-house (no false positives)', () => {
  for (const missing of ['TRPS1', 'INSM1', 'SOX2', 'NUT', 'MUC5AC', 'S100P', 'PAX2', 'TFE3', 'MDM2 FISH']) {
    assert.equal(findHospitalStain(missing), null, `Expected "${missing}" to be flagged not in-house`);
  }
});

test('IHC and draft system prompts include standard pathology names from QMH inventory', () => {
  assert.ok(HOSPITAL_IHC_PROMPT_LIST.includes('Ki-67'));
  assert.ok(HOSPITAL_IHC_PROMPT_LIST.includes('AE1/AE3'));
  assert.ok(HOSPITAL_IHC_PROMPT_LIST.includes('EBER ISH'));
  assert.ok(!HOSPITAL_IHC_PROMPT_LIST.includes('-ve'));
  assert.ok(IHC_SYSTEM_PROMPT.includes('Available in-house Immuno stains (184)'));
  assert.ok(DRAFT_SYSTEM_PROMPT.includes('Available in-house Immuno stains (184)'));

  const ihcReq = buildIhcPrompt({ notes: 'CK7+, CK20-, GATA3 weak+' });
  assert.ok(ihcReq.system.includes('standard pathology names'));

  const draftReq = buildDraftPrompt({ shorthand: 'invasive carcinoma, pending Ki-67 and ER' });
  assert.ok(draftReq.system.includes('standard pathology names'));
});

test('vetIhcReply tags inHouse/lisCode, normalises cryptic QMH codes to standard names, and deduplicates', () => {
  const vetted = vetIhcReply({
    summary: 'Metastatic adenocarcinoma workup.',
    differential: [{ entity: 'Breast carcinoma', likelihood: 'primary', rationale: 'GATA3 positive.', profile: 'CK7+, GATA3+' }],
    nextStains: [
      { marker: 'MIB1', purpose: 'Proliferation index.' },
      { marker: 'Ki-67', purpose: 'Duplicate should be dropped.' },
      { marker: 'Actin', purpose: 'Assess myoepithelial layer.' },
      { marker: 'p57***', purpose: 'Exclude complete hydatidiform mole.' },
      { marker: 'TRPS1', purpose: 'Send-out breast marker if GATA3 equivocal.' },
      { marker: 'EBER ISH', purpose: 'Exclude EBV-associated carcinoma.' }
    ],
    pitfalls: [],
    commentDraft: 'Further immunohistochemistry is pending.'
  });

  assert.equal(vetted.nextStains.length, 5);
  assert.deepEqual(
    vetted.nextStains.map((s) => ({ marker: s.marker, inHouse: s.inHouse, lisCode: s.lisCode })),
    [
      { marker: 'Ki-67', inHouse: true, lisCode: 'MIB1' },
      { marker: 'SMA', inHouse: true, lisCode: 'Actin' },
      { marker: 'p57', inHouse: true, lisCode: 'p57***' },
      { marker: 'TRPS1', inHouse: false, lisCode: '' },
      { marker: 'EBER ISH', inHouse: true, lisCode: 'EBER' }
    ]
  );
});
