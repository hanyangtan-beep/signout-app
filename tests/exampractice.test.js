import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PRACTICE_PRESETS_MIN,
  createPracticeSession,
  tickPracticeSession,
  togglePracticePause,
  resetPracticeTimer,
  finishPracticeSession,
  formatClock,
  assertDriveAllowed,
  buildPracticeDebrief
} from '../src/exampractice.js';

test('PRACTICE_PRESETS_MIN exposes standard exam station durations', () => {
  assert.deepEqual([...PRACTICE_PRESETS_MIN], [6, 8, 10, 15]);
});

test('formatClock formats MM:SS cleanly and clamps negative/invalid values to 00:00', () => {
  assert.equal(formatClock(480), '08:00');
  assert.equal(formatClock(45), '00:45');
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(905), '15:05');
  assert.equal(formatClock(61.9), '01:01');
  assert.equal(formatClock(-10), '00:00');
  assert.equal(formatClock(Number.NaN), '00:00');
});

test('createPracticeSession deep-clones savedClinicalSnapshot so clinical case restores untouched', () => {
  const liveClinicalCase = {
    schemaId: 'gastric_biopsy',
    meta: { accession: '26ZZ012345', clinical: 'F42, dyspepsia' },
    parts: [{ label: 'A', values: { site: 'antrum', tags: ['mild'] } }]
  };

  const session = createPracticeSession({
    durationMinutes: 8,
    savedClinicalSnapshot: liveClinicalCase,
    now: 1_000_000
  });

  // Mutating the live clinical object after session creation must not corrupt the snapshot.
  liveClinicalCase.meta.accession = 'MUTATED';
  liveClinicalCase.parts[0].values.site = 'body';
  liveClinicalCase.parts[0].values.tags.push('severe');

  assert.equal(session.active, true);
  assert.equal(session.durationSeconds, 480);
  assert.equal(session.remainingSeconds, 480);
  assert.equal(session.elapsedSeconds, 0);
  assert.equal(session.paused, false);
  assert.equal(session.finished, false);
  assert.equal(session.savedClinicalSnapshot.meta.accession, '26ZZ012345');
  assert.equal(session.savedClinicalSnapshot.parts[0].values.site, 'antrum');
  assert.deepEqual(session.savedClinicalSnapshot.parts[0].values.tags, ['mild']);
});

test('timer ticks purely, respects pause/resume without skipping time, handles reset and timeUp', () => {
  const t0 = 10_000;
  const s0 = createPracticeSession({ durationMinutes: 6, now: t0 });
  assert.equal(s0.durationSeconds, 360);

  // Advance 30 seconds (pure: s0 stays unchanged).
  const s1 = tickPracticeSession(s0, t0 + 30_000);
  assert.equal(s0.elapsedSeconds, 0);
  assert.equal(s1.elapsedSeconds, 30);
  assert.equal(s1.remainingSeconds, 330);
  assert.equal(s1.timeUp, false);

  // Pause at +35s -> banks 5s, freezes timer.
  const s2 = togglePracticePause(s1, t0 + 35_000);
  assert.equal(s2.paused, true);
  assert.equal(s2.elapsedSeconds, 35);
  assert.equal(s2.remainingSeconds, 325);

  // Ticking while paused does nothing.
  const s3 = tickPracticeSession(s2, t0 + 95_000);
  assert.equal(s3.elapsedSeconds, 35);
  assert.equal(s3.remainingSeconds, 325);

  // Unpause at +95s and tick 10s -> only 10s elapse, not 70s.
  const s4 = togglePracticePause(s3, t0 + 95_000);
  assert.equal(s4.paused, false);
  const s5 = tickPracticeSession(s4, t0 + 105_000);
  assert.equal(s5.elapsedSeconds, 45);
  assert.equal(s5.remainingSeconds, 315);

  // Ticking past station limit clamps remainingSeconds to 0 and sets timeUp: true.
  const s6 = tickPracticeSession(s5, t0 + 600_000);
  assert.equal(s6.remainingSeconds, 0);
  assert.equal(s6.elapsedSeconds, 360);
  assert.equal(s6.timeUp, true);

  // Resetting to 10 minutes restores fresh clock while preserving active state & snapshot.
  const s7 = resetPracticeTimer(s6, 10, t0 + 605_000);
  assert.equal(s7.durationSeconds, 600);
  assert.equal(s7.remainingSeconds, 600);
  assert.equal(s7.elapsedSeconds, 0);
  assert.equal(s7.paused, false);
  assert.equal(s7.timeUp, false);
  assert.equal(s7.finished, false);

  // Finishing freezes the timer and prevents further ticks.
  const s8 = finishPracticeSession(s7, t0 + 665_000);
  assert.equal(s8.finished, true);
  assert.equal(s8.elapsedSeconds, 60);
  assert.equal(s8.remainingSeconds, 540);
  assert.equal(s8.active, true);
  const s9 = tickPracticeSession(s8, t0 + 725_000);
  assert.equal(s9.elapsedSeconds, 60);
  assert.equal(s9.remainingSeconds, 540);
});

test('assertDriveAllowed blocks Drive saving whenever Exam Practice Mode is active', () => {
  const active = createPracticeSession({ durationMinutes: 8, now: 0 });
  assert.deepEqual(assertDriveAllowed(active), {
    allowed: false,
    reason: 'Drive saving is disabled during Exam Practice Mode.'
  });

  // Still blocked during post-finish debrief until the user explicitly exits Practice Mode.
  const finished = finishPracticeSession(active, 60_000);
  assert.equal(assertDriveAllowed(finished).allowed, false);

  // Allowed when no practice session is active.
  assert.deepEqual(assertDriveAllowed(null), { allowed: true });
  assert.deepEqual(assertDriveAllowed(undefined), { allowed: true });
  assert.deepEqual(assertDriveAllowed({ active: false }), { allowed: true });
});

test('buildPracticeDebrief formats British English summary from checks/issues and readiness', () => {
  const s0 = createPracticeSession({ durationMinutes: 8, now: 0 });
  const finished = finishPracticeSession(s0, 340_000); // 05:40

  const debriefWithChecks = buildPracticeDebrief({
    session: finished,
    out: {
      checks: [
        { level: 'warn', message: 'DCIS within 2 mm of the superior margin.', part: 'A', field: 'marginsDcis' },
        { level: 'error', message: 'Tumour size is required.', part: 'A', field: 'sizeMm' }
      ]
    },
    readiness: { score: 45, label: 'Not ready' },
    templateLabel: 'Breast carcinoma'
  });

  assert.equal(debriefWithChecks.templateLabel, 'Breast carcinoma');
  assert.equal(debriefWithChecks.elapsedFormatted, '05:40');
  assert.equal(debriefWithChecks.timeUp, false);
  assert.equal(debriefWithChecks.checkCount, 2);
  assert.equal(debriefWithChecks.checks.length, 2);
  assert.equal(debriefWithChecks.score, 45);
  assert.equal(debriefWithChecks.bandLabel, 'Not ready');
  assert.equal(
    debriefWithChecks.headline,
    'Completed in 05:40 — 2 checks to review (Readiness 45/100, Not ready).'
  );

  // Also supports direct engine `out.issues` and time-up reporting.
  const timedOut = tickPracticeSession(s0, 500_000);
  const debriefTimeUp = buildPracticeDebrief({
    session: timedOut,
    out: { issues: [] },
    readiness: { score: 96, label: 'Ready to sign' },
    templateLabel: 'Thyroid carcinoma'
  });
  assert.equal(debriefTimeUp.elapsedFormatted, '08:00');
  assert.equal(debriefTimeUp.timeUp, true);
  assert.equal(debriefTimeUp.checkCount, 0);
  assert.equal(
    debriefTimeUp.headline,
    'Time up at 08:00 — no checks flagged (Readiness 96/100, Ready to sign).'
  );
});
