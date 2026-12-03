/**
 * 90-minute SY0-801 Exam session state machine for Sofos (D48).
 * Supports free navigation, skip/flag/return, partial PBQ submission (E6),
 * countdown timing, coarse examBand computation, and end-of-exam telemetry generation.
 *
 * Network: none (pure client exam state machine).
 * Writes: none (mutates passed exam object in memory).
 * Credentials: none.
 */

import { EXAM_MINUTES } from './exam-draw.mjs';
import { scoreItem } from './engine.mjs';
import { timeBucket } from './analytics.mjs';
import { computeExamBand } from './telemetry.mjs';

export const EXAM_PASS_BP = 7500;

/**
 * Classify a single exam response as 'blank', 'partial', or 'answered' (E6).
 * Prevents empty PBQ objects ({}) from counting as answered and distinguishes partial answers.
 * @param {object} item Public item object.
 * @param {*} resp Stored response for the item.
 * @returns {'blank'|'partial'|'answered'} Response completeness state.
 */
export function classifyExamResponse(item, resp) {
  if (resp === undefined || resp === null || resp === '') {
    return 'blank';
  }
  const fmt = item?.format || 'single';
  if (fmt === 'match' || fmt === 'place') {
    if (typeof resp !== 'object' || Array.isArray(resp)) {
      return 'blank';
    }
    const partCount = fmt === 'match'
      ? (Array.isArray(item.left) ? item.left.length : Object.keys(item.key || {}).length)
      : (Array.isArray(item.slots) ? item.slots.length : Object.keys(item.key || {}).length);
    const filled = Object.values(resp).filter((v) => v !== undefined && v !== null && v !== '').length;
    if (filled === 0) return 'blank';
    if (partCount > 0 && filled < partCount) return 'partial';
    return 'answered';
  }
  if (fmt === 'choose-n') {
    if (!Array.isArray(resp) || resp.length === 0) return 'blank';
    const need = Number(item.n) || (Array.isArray(item.key) ? item.key.length : 0);
    if (need > 0 && resp.length < need) return 'partial';
    return 'answered';
  }
  if (fmt === 'order') {
    return Array.isArray(resp) && resp.length > 0 ? 'answered' : 'blank';
  }
  return 'answered';
}

/**
 * Create a new 90-minute exam session from a drawExam() result.
 * @param {object} drawn Result of drawExam().
 * @param {object} opts Optional { nowMs }.
 * @returns {object} Initialized exam session state.
 */
export function createExamSession(drawn, opts = {}) {
  const nowMs = opts.nowMs ?? Date.now();
  return {
    id: `exam-${nowMs}`,
    mode: 'exam',
    items: Array.isArray(drawn?.items) ? drawn.items.slice() : [],
    pbqCount: Number(drawn?.pbqCount) || 0,
    index: 0,
    responses: {},
    flagged: {},
    elapsedByItem: {},
    results: {},
    startedAt: nowMs,
    durationMs: EXAM_MINUTES * 60 * 1000,
    itemStartedAt: nowMs,
    paused: false,
    isPaused: false,
    pausedAt: null,
    pausedTotalMs: 0,
    finished: false,
    timedOut: false,
    bankExhausted: Boolean(drawn?.bankExhausted),
    reusedCount: Number(drawn?.reusedCount) || 0
  };
}

// Compute remaining exam time in milliseconds (>= 0), frozen while paused.
export function remainingExamMs(exam, nowMs = Date.now()) {
  const pausedTotal = Number(exam?.pausedTotalMs) || 0;
  const activePause = exam?.isPaused && exam?.pausedAt ? Math.max(0, nowMs - exam.pausedAt) : 0;
  const elapsed = Math.max(0, nowMs - (exam?.startedAt || nowMs) - pausedTotal - activePause);
  return Math.max(0, (exam?.durationMs || EXAM_MINUTES * 60 * 1000) - elapsed);
}

// Return true if the 90-minute exam countdown has expired (never expires while paused).
export function isExamExpired(exam, nowMs = Date.now()) {
  if (exam?.isPaused) return false;
  return remainingExamMs(exam, nowMs) <= 0;
}

// Accumulate active time spent on the current item before switching or saving.
function touchCurrentItemTime(exam, nowMs) {
  if (!exam || exam.isPaused) {
    return;
  }
  const current = exam.items[exam.index];
  if (!current) {
    return;
  }
  const delta = Math.max(0, nowMs - (exam.itemStartedAt || nowMs));
  exam.elapsedByItem[current.id] = (exam.elapsedByItem[current.id] || 0) + delta;
  exam.itemStartedAt = nowMs;
}

/**
 * Reset the active item's start timestamp without accruing away-time (e.g. after page reload).
 * @param {object} exam Active exam session.
 * @param {number} nowMs Current timestamp in ms.
 * @returns {boolean} True if reset.
 */
export function resetItemTimer(exam, nowMs = Date.now()) {
  if (!exam || exam.finished) {
    return false;
  }
  exam.itemStartedAt = nowMs;
  return true;
}

/**
 * Pause an active practice exam, freezing countdown timing and marking `exam.paused = true`
 * so results distinguish paused runs from strict timed runs.
 * @param {object} exam Active exam session.
 * @param {number} nowMs Current timestamp in ms.
 * @returns {boolean} True if transitioned to paused.
 */
export function pauseExam(exam, nowMs = Date.now()) {
  if (!exam || exam.finished || exam.isPaused) {
    return false;
  }
  touchCurrentItemTime(exam, nowMs);
  exam.isPaused = true;
  exam.paused = true;
  exam.pausedAt = nowMs;
  return true;
}

/**
 * Resume a paused practice exam, accumulating paused time so the countdown resumes cleanly.
 * @param {object} exam Paused exam session.
 * @param {number} nowMs Current timestamp in ms.
 * @returns {boolean} True if transitioned to running.
 */
export function resumeExam(exam, nowMs = Date.now()) {
  if (!exam || exam.finished || !exam.isPaused) {
    return false;
  }
  const pausedSpan = exam.pausedAt ? Math.max(0, nowMs - exam.pausedAt) : 0;
  exam.pausedTotalMs = (Number(exam.pausedTotalMs) || 0) + pausedSpan;
  exam.isPaused = false;
  exam.pausedAt = null;
  exam.itemStartedAt = nowMs;
  return true;
}

/**
 * Toggle pause/resume on an active practice exam and return the new `isPaused` boolean.
 * @param {object} exam Active exam session.
 * @param {number} nowMs Current timestamp in ms.
 * @returns {boolean} Current `isPaused` state after toggle.
 */
export function toggleExamPause(exam, nowMs = Date.now()) {
  if (!exam || exam.finished) {
    return false;
  }
  if (exam.isPaused) {
    resumeExam(exam, nowMs);
  } else {
    pauseExam(exam, nowMs);
  }
  return Boolean(exam.isPaused);
}

/**
 * Save or update a response for an exam item (supports partial PBQ states per E6).
 * @param {object} exam Active exam session.
 * @param {string} itemId Canonical item ID.
 * @param {*} response Canonical response (may be partial for PBQs).
 * @param {number} nowMs Current timestamp in ms.
 */
export function saveExamResponse(exam, itemId, response, nowMs = Date.now()) {
  touchCurrentItemTime(exam, nowMs);
  exam.responses[itemId] = response;
}

// Toggle the review flag for an exam item.
export function toggleExamFlag(exam, itemId) {
  exam.flagged[itemId] = !exam.flagged[itemId];
  return exam.flagged[itemId];
}

// Navigate freely to any question index in the exam (skip/flag/return).
export function navigateExam(exam, nextIndex, nowMs = Date.now()) {
  if (!exam || !exam.items.length) {
    return 0;
  }
  touchCurrentItemTime(exam, nowMs);
  const bounded = Math.max(0, Math.min(exam.items.length - 1, nextIndex));
  exam.index = bounded;
  return bounded;
}

// Return counts of answered, partial, unanswered, and flagged questions in the exam.
export function examProgressCounts(exam) {
  let answered = 0;
  let partial = 0;
  let flagged = 0;
  for (const item of exam?.items || []) {
    const status = classifyExamResponse(item, exam.responses[item.id]);
    if (status === 'answered') {
      answered += 1;
    } else if (status === 'partial') {
      answered += 1;
      partial += 1;
    }
    if (exam.flagged[item.id]) {
      flagged += 1;
    }
  }
  const total = (exam?.items || []).length;
  return { total, answered, partial, unanswered: total - answered, flagged };
}

// Score all items in an exam and collect domain aggregates, missed list, and first-try telemetry events.
function scoreAllExamItems(exam, priorSeen) {
  let scoreSumBp = 0;
  const domainStats = {};
  const telemetryEvents = [];
  const missed = [];
  for (const item of exam.items) {
    const resp = exam.responses[item.id];
    const res = scoreItem(item, resp);
    const elapsedMs = exam.elapsedByItem[item.id] || 0;
    exam.results[item.id] = res;
    scoreSumBp += res.scoreBp;

    const dom = String(item.domain);
    if (!domainStats[dom]) {
      domainStats[dom] = { domain: dom, total: 0, scoreSumBp: 0 };
    }
    domainStats[dom].total += 1;
    domainStats[dom].scoreSumBp += res.scoreBp;

    if (classifyExamResponse(item, resp) !== 'blank' && !priorSeen.has(item.id)) {
      telemetryEvents.push({
        id: item.id,
        score_bp: res.scoreBp,
        assisted: false,
        pick: item.format === 'single' ? res.pick : null,
        miss_mask: item.format === 'single' ? 0 : res.missMask,
        tb: timeBucket(elapsedMs)
      });
    }

    if (!res.correct) {
      missed.push({ item, result: res, response: resp, flagged: Boolean(exam.flagged[item.id]) });
    }
  }
  return { scoreSumBp, domainStats, telemetryEvents, missed };
}

/**
 * Finalize an exam session, scoring every item (including partial PBQs per E6)
 * and producing domain summaries, coarse examBand, and first-try telemetry events.
 * @param {object} exam Active exam session.
 * @param {number} nowMs Completion timestamp in ms.
 * @param {boolean} timedOut True when finished due to 90-minute timeout.
 * @param {object} opts Optional `{ priorSeenIds }` for cross-session telemetry dedup.
 * @returns {object} Final exam summary with scoreBp, examBand, passed, domainStats, and events.
 */
export function finalizeExam(exam, nowMs = Date.now(), timedOut = false, opts = {}) {
  if (exam.isPaused) {
    resumeExam(exam, nowMs);
  }
  touchCurrentItemTime(exam, nowMs);
  exam.finished = true;
  exam.timedOut = Boolean(timedOut);
  exam.finishedAt = nowMs;

  const priorSeen = new Set(
    opts.priorSeenIds && (Array.isArray(opts.priorSeenIds) || opts.priorSeenIds instanceof Set)
      ? Array.from(opts.priorSeenIds, String)
      : [],
  );
  const { scoreSumBp, domainStats, telemetryEvents, missed } = scoreAllExamItems(exam, priorSeen);

  const total = exam.items.length || 1;
  const scoreBp = Math.round(scoreSumBp / total);
  const domains = Object.values(domainStats).map((d) => ({
    domain: d.domain,
    total: d.total,
    scoreBp: d.total ? Math.round(d.scoreSumBp / d.total) : 0
  }));

  const passed = scoreBp >= EXAM_PASS_BP;
  const percent = passed ? Math.round(scoreBp / 100) : Math.min(74, Math.round(scoreBp / 100));
  const examBand = computeExamBand(scoreBp);
  const pausedTotalMs = Number(exam.pausedTotalMs) || 0;

  return {
    total: exam.items.length,
    scoreBp,
    percent,
    examBand,
    passed,
    timedOut: exam.timedOut,
    paused: Boolean(exam.paused),
    pausedTotalMs,
    elapsedMs: Math.max(0, nowMs - exam.startedAt - pausedTotalMs),
    domains,
    missed,
    telemetryEvents
  };
}
