import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareStageEditionsForPart,
  computeStageMigrationReport,
  computeClinicalQa,
  computeReadinessBlindSpots
} from '../src/observatory.js';

test('Living Guidelines compares Endometrial FIGO 2009 <-> FIGO 2023 accurately', () => {
  // Serous carcinoma with <50% myometrial invasion: FIGO 2009 IA -> FIGO 2023 IIC (upstaged)
  const serous = compareStageEditionsForPart('endometrial_carcinoma', {
    histType: 'Serous carcinoma',
    myoInvasion: 'Estimated less than 50% myometrial invasion'
  });
  assert.equal(serous.supported, true);
  assert.equal(serous.stageA, 'IA');
  assert.equal(serous.stageB, 'IIC');
  assert.equal(serous.changed, true);
  assert.equal(serous.direction, 'up');

  // Endometrioid G1 with <50% myoinvasion + POLEmut -> FIGO 2009 IA -> FIGO 2023 IAm
  const pole = compareStageEditionsForPart('endometrial_carcinoma', {
    histType: 'Endometrioid carcinoma',
    grade: 'FIGO grade 1 (endometrioid carcinoma)',
    myoInvasion: 'Estimated less than 50% myometrial invasion',
    promise: 'POLE-ultramutated (POLEmut)'
  });
  assert.equal(pole.stageA, 'IA');
  assert.equal(pole.stageB, 'IAm');
});

test('Living Guidelines compares Lung AJCC 8th <-> AJCC 9th accurately', () => {
  // T1b (15 mm) + single ipsilateral mediastinal station (7: 1/3 -> N2a): AJCC 8th IIIA -> AJCC 9th IIB (downstaged)
  const n2a = compareStageEditionsForPart('lung_carcinoma', {
    histType: 'Adenocarcinoma',
    tumourSizeMm: '15',
    laterality: 'Right upper lobe',
    nodeStations: '7: 1/3; 10R: 0/2'
  });
  assert.equal(n2a.stageA, 'IIIA');
  assert.equal(n2a.stageB, 'IIB');
  assert.equal(n2a.changed, true);
  assert.equal(n2a.direction, 'down');

  // T2a (35 mm) + multi-station mediastinal N2b (4R + 7): AJCC 8th IIIA -> AJCC 9th IIIB (upstaged)
  const n2b = compareStageEditionsForPart('lung_carcinoma', {
    histType: 'Adenocarcinoma',
    tumourSizeMm: '35',
    laterality: 'Right upper lobe',
    nodeStations: '4R: 1/2; 7: 1/3'
  });
  assert.equal(n2b.stageA, 'IIIA');
  assert.equal(n2b.stageB, 'IIIB');
  assert.equal(n2b.changed, true);
  assert.equal(n2b.direction, 'up');
});

test('Living Guidelines compares Cervical FIGO 2018 <-> AJCC 9th adnexal divergence', () => {
  const cx = compareStageEditionsForPart('cervical_carcinoma', {
    doiMm: '8',
    tumourSizeMm: '18',
    extension: ['Right ovary'],
    pelvicExamined: '10',
    pelvicMacro: '0'
  });
  assert.equal(cx.supported, true);
  assert.equal(cx.stageA, 'IB1');
  assert.equal(cx.stageB, 'IVB');
  assert.equal(cx.changed, true);
  assert.equal(cx.direction, 'up');
});

test('Cohort stage migration, Clinical QA, IHC radar, and Readiness blind spots aggregate cleanly', () => {
  const rows = [
    {
      accession: 'S26-001',
      updated: '2026-11-01',
      template: 'endometrial_carcinoma',
      review_score: 94,
      review_band: 'ready',
      caseState: {
        schemaId: 'endometrial_carcinoma',
        parts: [{
          label: 'A',
          templateId: 'endometrial_carcinoma',
          values: {
            histType: 'Serous carcinoma',
            myoInvasion: 'Estimated less than 50% myometrial invasion',
            ancillary: 'p53 aberrant, MIB1 high, ER negative'
          }
        }]
      }
    },
    {
      accession: 'S26-002',
      updated: '2026-11-02',
      template: 'prostate_biopsy',
      review_score: 78,
      review_band: 'review',
      caseState: {
        schemaId: 'prostate_biopsy',
        review: { score: 78, band: 'review', items: [{ source: 'rule', summary: 'Missing % GP4 for Gleason 3+4' }] },
        parts: [
          { label: 'A', templateId: 'prostate_biopsy', values: { category: 'Adenocarcinoma', samplingType: 'MRI-targeted', primary: '3', secondary: '4', pct45: '15' } },
          { label: 'B', templateId: 'prostate_biopsy', values: { category: 'Benign', samplingType: 'Systematic / sector', additionalNotes: 'K903 and p63 confirm basal cells' } }
        ]
      }
    },
    {
      accession: 'S26-003',
      updated: '2026-11-03',
      template: 'colon_resection',
      review_score: 88,
      review_band: 'ready',
      caseState: {
        schemaId: 'colon_resection',
        parts: [{
          label: 'A',
          templateId: 'colon_resection',
          values: { nodesExamined: 16, nodesPositive: 2, proximalMargin: 'Uninvolved', distalMargin: 'Uninvolved', radialMargin: 'Involved by invasive carcinoma' }
        }]
      }
    },
    {
      accession: 'S26-004',
      updated: '2026-11-04',
      template: 'colonic_polyp',
      review_score: 96,
      review_band: 'ready',
      caseState: {
        schemaId: 'colonic_polyp',
        parts: [
          { label: 'A', templateId: 'colonic_polyp', values: { type: 'Sessile serrated lesion', dysplasia: 'Absent' } },
          { label: 'B', templateId: 'colonic_polyp', values: { type: 'Tubular adenoma', dysplasia: 'High grade' } }
        ]
      }
    },
    {
      accession: 'S26-005',
      updated: '2026-11-05',
      template: 'gastric_biopsy',
      caseState: {
        schemaId: 'gastric_biopsy',
        parts: [{ label: 'A', templateId: 'gastric_biopsy', values: { hp: 'Moderate density', imDegree: 'Mild', atrophy: 'Absent' } }]
      }
    },
    {
      accession: 'S26-006',
      updated: '2026-11-06',
      template: 'frozen_section',
      caseState: {
        schemaId: 'frozen_section',
        parts: [
          { label: 'A', templateId: 'frozen_section', values: { correlation: 'Concordant' } },
          { label: 'B', templateId: 'frozen_section', values: { correlation: 'Discordant', discordanceReason: 'Sampling' } },
          { label: 'C', templateId: 'frozen_section', values: { correlation: 'Deferred' } }
        ]
      }
    }
  ];

  const mig = computeStageMigrationReport(rows);
  const endo = mig.find((p) => p.templateId === 'endometrial_carcinoma');
  assert.equal(endo.total, 1);
  assert.equal(endo.upstaged, 1);
  assert.deepEqual(endo.migrations[0].accessions, ['S26-001']);

  const qa = computeClinicalQa(rows);
  assert.equal(qa.prostate.caseCount, 1);
  assert.equal(qa.prostate.positivityPct, 50);
  assert.equal(qa.prostate.targetedPct, 100);
  assert.equal(qa.prostate.systematicPct, 0);
  assert.equal(qa.prostate.gradeGroups['GG2 (3+4)'], 1);
  assert.equal(qa.prostate.gp4Buckets['5–20%'], 1);

  assert.equal(qa.crc.lnCompliancePct, 100);
  assert.equal(qa.crc.lnMean, 16);
  assert.equal(qa.crc.marginPositivePct, 100);

  assert.equal(qa.polyps.sslPct, 50);
  assert.equal(qa.polyps.hgdPct, 50);

  assert.equal(qa.gastric.hpPct, 100);
  assert.equal(qa.gastric.imPct, 100);
  assert.equal(qa.gastric.atrophyPct, 0);

  assert.equal(qa.frozen.concordancePct, 50);
  assert.equal(qa.frozen.deferralPct, 33);
  assert.equal(qa.frozen.reasons.Sampling, 1);

  // IHC radar maps raw QMH LIS codes (MIB1 -> Ki-67, K903 -> 34betaE12)
  const stainNames = qa.ihc.topStains.map((s) => s.name);
  assert.ok(stainNames.includes('Ki-67'));
  assert.ok(stainNames.includes('34betaE12'));
  assert.ok(stainNames.includes('p53'));

  const rd = computeReadinessBlindSpots(rows, []);
  assert.equal(rd.scoredCount, 4);
  assert.equal(rd.bands.ready, 3);
  assert.equal(rd.bands.review, 1);
  assert.equal(rd.topBlindSpots.length, 1);
  assert.ok(rd.topBlindSpots[0].label.includes('% GP4'));
});
