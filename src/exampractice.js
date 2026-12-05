// Isolated No-Drive Exam Practice Mode controller:
// Pure timer state transitions, deep clinical-snapshot isolation, hard Drive-save gate,
// and British English self-review debrief formatting.

export const PRACTICE_PRESETS_MIN = Object.freeze([6, 8, 10, 15]);

const DEFAULT_DURATION_MIN = 8;

function cloneSnapshot(snapshot) {
  if (snapshot === null || snapshot === undefined) return null;
  try {
    if (typeof structuredClone === 'function') return structuredClone(snapshot);
  } catch {
    // Fall back to JSON clone for objects with non-cloneable properties.
  }
  return JSON.parse(JSON.stringify(snapshot));
}

function toDurationSeconds(durationMinutes, fallbackSeconds = DEFAULT_DURATION_MIN * 60) {
  const n = Number(durationMinutes);
  if (!Number.isFinite(n) || n <= 0) return fallbackSeconds;
  return Math.max(1, Math.round(n * 60));
}

/**
 * Create a new isolated Exam Practice session, holding a deep clone of the pre-practice
 * clinical `caseState` so exiting Practice Mode restores the clinical case untouched.
 */
export function createPracticeSession({
  durationMinutes = DEFAULT_DURATION_MIN,
  savedClinicalSnapshot = null,
  now = Date.now()
} = {}) {
  const durationSeconds = toDurationSeconds(durationMinutes);
  return {
    active: true,
    durationSeconds,
    remainingSeconds: durationSeconds,
    elapsedSeconds: 0,
    paused: false,
    timeUp: false,
    startedAt: now,
    lastTickAt: now,
    finished: false,
    savedClinicalSnapshot: cloneSnapshot(savedClinicalSnapshot)
  };
}

/**
 * Pure timer tick: advances `elapsedSeconds` and decrements `remainingSeconds` (clamped at 0,
 * setting `timeUp: true` when reaching 0). Respects `paused` and `finished` states without
 * mutating the input session object.
 */
export function tickPracticeSession(session, now = Date.now()) {
  if (!session) return null;
  if (!session.active || session.paused || session.finished) return { ...session };

  if (session.remainingSeconds <= 0) {
    return {
      ...session,
      remainingSeconds: 0,
      timeUp: true,
      lastTickAt: now
    };
  }

  const deltaMs = Math.max(0, now - session.lastTickAt);
  const deltaSeconds = Math.floor(deltaMs / 1000);
  if (deltaSeconds <= 0) return { ...session };

  const nextElapsed = Math.min(session.durationSeconds, session.elapsedSeconds + deltaSeconds);
  const nextRemaining = Math.max(0, session.durationSeconds - nextElapsed);
  const timeUp = nextRemaining === 0;

  return {
    ...session,
    elapsedSeconds: nextElapsed,
    remainingSeconds: nextRemaining,
    timeUp,
    lastTickAt: timeUp ? now : session.lastTickAt + deltaSeconds * 1000
  };
}

/** Pause or resume an active, unfinished practice session without losing or skipping time. */
export function togglePracticePause(session, now = Date.now()) {
  if (!session) return null;
  if (!session.active || session.finished) return { ...session };
  if (session.paused) {
    return {
      ...session,
      paused: false,
      lastTickAt: now
    };
  }
  const ticked = tickPracticeSession(session, now);
  return {
    ...ticked,
    paused: true,
    lastTickAt: now
  };
}

/** Reset the station clock to `durationMinutes` (or keep current duration) while preserving the snapshot. */
export function resetPracticeTimer(session, durationMinutes, now = Date.now()) {
  if (!session) return null;
  const durationSeconds = toDurationSeconds(durationMinutes, session.durationSeconds);
  return {
    ...session,
    durationSeconds,
    remainingSeconds: durationSeconds,
    elapsedSeconds: 0,
    paused: false,
    timeUp: false,
    finished: false,
    startedAt: now,
    lastTickAt: now
  };
}

/** Freeze the clock and mark the session finished for immediate self-review (Drive stays blocked while active). */
export function finishPracticeSession(session, now = Date.now()) {
  if (!session) return null;
  if (session.finished) return { ...session };
  const settled = session.paused ? { ...session } : tickPracticeSession(session, now);
  return {
    ...settled,
    finished: true,
    paused: true,
    lastTickAt: now
  };
}

/** Format a second count as `MM:SS` (e.g. `"08:00"`, `"00:45"`). */
export function formatClock(totalSeconds) {
  const n = Number(totalSeconds);
  const safe = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Hard gate preventing any Google Drive save while Exam Practice Mode is active. */
export function assertDriveAllowed(session) {
  if (session?.active) {
    return { allowed: false, reason: 'Drive saving is disabled during Exam Practice Mode.' };
  }
  return { allowed: true };
}

function normaliseCheckItem(item) {
  if (typeof item === 'string') {
    const message = item.trim();
    return message ? { level: 'warn', message, part: '', field: '' } : null;
  }
  if (!item || typeof item !== 'object') return null;
  const message = String(item.message ?? item.label ?? '').trim();
  if (!message) return null;
  return {
    level: String(item.level || 'warn').trim(),
    message,
    part: String(item.part || '').trim(),
    field: String(item.field || '').trim()
  };
}

/**
 * Build a concise British English self-review debrief summary from the engine checks
 * (`out.checks` or `out.issues`) and current `readiness` score.
 */
export function buildPracticeDebrief({ session, out, readiness, templateLabel = '' } = {}) {
  const rawChecks = Array.isArray(out?.checks)
    ? out.checks
    : Array.isArray(out?.issues)
      ? out.issues
      : [];
  const checks = rawChecks.map(normaliseCheckItem).filter(Boolean);
  const checkCount = checks.length;

  const elapsedFormatted = formatClock(session?.elapsedSeconds ?? 0);
  const timeUp = Boolean(
    session?.timeUp ||
    (session && session.durationSeconds > 0 && session.remainingSeconds === 0)
  );

  const score =
    typeof readiness?.score === 'number' && Number.isFinite(readiness.score)
      ? readiness.score
      : null;
  const bandLabel = String(readiness?.label || readiness?.shortLabel || '').trim();

  let scoreSuffix = '';
  if (score !== null && bandLabel) scoreSuffix = ` (Readiness ${score}/100, ${bandLabel})`;
  else if (score !== null) scoreSuffix = ` (Readiness ${score}/100)`;
  else if (bandLabel) scoreSuffix = ` (${bandLabel})`;

  const checkPhrase =
    checkCount === 0
      ? 'no checks flagged'
      : `${checkCount} ${checkCount === 1 ? 'check' : 'checks'} to review`;

  const timePrefix = timeUp
    ? `Time up at ${elapsedFormatted}`
    : `Completed in ${elapsedFormatted}`;

  const headline = `${timePrefix} — ${checkPhrase}${scoreSuffix}.`;

  return {
    templateLabel: String(templateLabel ?? '').trim(),
    elapsedFormatted,
    timeUp,
    checkCount,
    checks,
    score,
    bandLabel,
    headline
  };
}
