/**
 * Study Quiz session state machine for Sofos. Tracks active question index,
 * per-item responses, progressive D17 hint steps, timing, and summary totals.
 */

import { computeHint, scoreItem } from './engine.mjs';
import { timeBucket } from './analytics.mjs';

/**
 * Create a new study quiz session object.
 * @param {Array<object>} items Pool of learning items.
 * @param {object} config Quiz configuration options.
 * @param {number} nowMs Current timestamp in milliseconds.
 * @returns {object} Initialized quiz session.
 */
export function createQuizSession(items, config = {}, nowMs = Date.now()) {
  return {
    id: `quiz-${nowMs}`,
    mode: 'quiz',
    items: Array.isArray(items) ? items.slice() : [],
    index: 0,
    responses: {},
    results: {},
    hints: {},
    timings: {},
    startedAt: nowMs,
    itemStartedAt: nowMs,
    finished: false,
    config: { ...config }
  };
}

// Return the active item in the quiz session, or null if out of bounds.
export function getCurrentQuizItem(session) {
  if (!session || !Array.isArray(session.items)) {
    return null;
  }
  return session.items[session.index] || null;
}

/**
 * Advance the D17 progressive hint step (1..4) for the given item in the session.
 * @param {object} session Active quiz session.
 * @param {object} item Item to hint.
 * @returns {object} Computed hint descriptor.
 */
export function advanceQuizHint(session, item) {
  const prev = Number(session.hints[item.id]?.step) || 0;
  const nextStep = Math.min(4, prev + 1);
  const hint = computeHint(item, nextStep);
  session.hints[item.id] = hint;
  return hint;
}

/**
 * Score and record a user answer for a quiz item.
 * @param {object} session Active quiz session.
 * @param {object} item Public item object.
 * @param {*} response Canonical response.
 * @param {number} nowMs Current timestamp in milliseconds.
 * @returns {object} Result object with scoring, assisted flag, and elapsedMs.
 */
export function submitQuizAnswer(session, item, response, nowMs = Date.now()) {
  const result = scoreItem(item, response);
  const elapsedMs = Math.max(0, nowMs - (session.itemStartedAt || nowMs));
  const assisted = Boolean(session.hints[item.id]?.step > 0);
  session.responses[item.id] = response;
  session.results[item.id] = {
    ...result,
    assisted,
    elapsedMs,
    tb: timeBucket(elapsedMs)
  };
  session.timings[item.id] = elapsedMs;
  return session.results[item.id];
}

// Move to another question index in the quiz session and reset the item timer.
export function moveQuizIndex(session, nextIndex, nowMs = Date.now()) {
  if (!session || !session.items.length) {
    return 0;
  }
  const bounded = Math.max(0, Math.min(session.items.length - 1, nextIndex));
  session.index = bounded;
  session.itemStartedAt = nowMs;
  return bounded;
}

/**
 * Finalize a quiz session and compute aggregate summary metrics.
 * @param {object} session Active quiz session.
 * @param {number} nowMs Current timestamp in milliseconds.
 * @returns {object} Summary of answered items, scoreBp, and missed item list.
 */
export function finishQuizSession(session, nowMs = Date.now()) {
  session.finished = true;
  session.finishedAt = nowMs;
  let answered = 0;
  let scoreSumBp = 0;
  let assistedCount = 0;
  const missed = [];

  for (const item of session.items) {
    const res = session.results[item.id];
    if (!res) {
      continue;
    }
    answered += 1;
    scoreSumBp += res.scoreBp;
    if (res.assisted) {
      assistedCount += 1;
    }
    if (!res.correct) {
      missed.push({ item, result: res, response: session.responses[item.id] });
    }
  }

  return {
    total: session.items.length,
    answered,
    scoreBp: answered ? Math.round(scoreSumBp / answered) : 0,
    assistedCount,
    elapsedMs: Math.max(0, nowMs - session.startedAt),
    missed
  };
}
