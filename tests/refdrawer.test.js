import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normMatchText,
  shortPillLabel,
  matchGroupOption,
  matchingGroupIndex,
  plateKey,
  shouldClampCaption
} from '../src/refdrawer.js';

test('normMatchText normalises British/American variants and punctuation', () => {
  assert.equal(normMatchText('Neuroendocrine tumour (NET)'), normMatchText('Neuroendocrine tumor (NET)'));
  assert.equal(normMatchText('Oesophageal ischaemia & oedema'), normMatchText('Esophageal ischemia and edema'));
  assert.equal(normMatchText('Haemorrhoid — Caecum'), normMatchText('Hemorrhoid - Cecum'));
});

test('shortPillLabel keeps short headings intact and trims overly long parentheticals', () => {
  assert.equal(shortPillLabel('LSIL (CIN 1)'), 'LSIL (CIN 1)');
  assert.equal(
    shortPillLabel('Low-grade appendiceal mucinous neoplasm (LAMN)'),
    'Low-grade appendiceal mucinous ne…'
  );
  assert.equal(
    shortPillLabel('Acute neutrophilic exudate — septic arthritis & crystal synovitis'),
    'Acute neutrophilic exudate'
  );
});

test('matchGroupOption conservatively maps unambiguous entity headings and skips sentinels', () => {
  const gbOpts = ['Chronic', 'Acute', 'Acute-on-chronic', 'Xanthogranulomatous', 'Gangrenous', 'None'];
  assert.deepEqual(
    matchGroupOption('Xanthogranulomatous cholecystitis', gbOpts),
    { option: 'Xanthogranulomatous', label: 'Xanthogranulomatous' }
  );
  assert.deepEqual(
    matchGroupOption('Chronic cholecystitis & Rokitansky-Aschoff sinuses', gbOpts),
    { option: 'Chronic', label: 'Chronic' }
  );
  // Sentinel / negative options are never offered as Choose buttons
  assert.equal(matchGroupOption('None', gbOpts), null);
  assert.equal(matchGroupOption('Other causes', ['Other', 'Not assessed', 'Absent']), null);
  // Multi-word exact label match (e.g. gastric polyps)
  const gastricOpts = ['None', 'Hyperplastic polyp', 'Foveolar-type adenoma', 'Pyloric gland adenoma', 'Oxyntic gland adenoma'];
  assert.deepEqual(
    matchGroupOption('Pyloric gland adenoma', gastricOpts),
    { option: 'Pyloric gland adenoma', label: 'Pyloric gland adenoma' }
  );
});

test('matchingGroupIndex highlights the group matching single or multiselect values', () => {
  const groups = [
    { heading: 'Acute & gangrenous cholecystitis' },
    { heading: 'Chronic cholecystitis & Rokitansky-Aschoff sinuses' },
    { heading: 'Xanthogranulomatous cholecystitis' }
  ];
  const opts = ['Chronic', 'Acute', 'Xanthogranulomatous', 'None'];
  assert.equal(matchingGroupIndex(groups, opts, 'Xanthogranulomatous'), 2);
  assert.equal(matchingGroupIndex(groups, opts, 'Chronic'), 1);
  assert.equal(matchingGroupIndex(groups, opts, 'None'), -1);
  assert.equal(matchingGroupIndex(groups, opts, ['Acute']), 0);
});

test('plateKey and shouldClampCaption behave deterministically', () => {
  assert.equal(plateKey({ driveId: '1AbC' }, 'dx', 0, 0), 'drv:1AbC');
  assert.equal(plateKey({ src: 'assets/ref/x.jpg' }, 'dx', 0, 0), 'src:assets/ref/x.jpg');
  assert.equal(plateKey({}, 'dx', 2, 1), 'idx:dx:2:1');
  assert.equal(shouldClampCaption('Short legend.'), false);
  assert.equal(shouldClampCaption('A'.repeat(120)), true);
});
