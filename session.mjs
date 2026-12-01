/**
 * Study Quiz session state machine for Sofos. Tracks active question index,
 * per-item responses, progressive D17 hint steps, timing, and summary totals.
 */

import { computeHint, scoreItem } from './engine.mjs';
import { timeBucket } from './analytics.mjs';

// Times a missed question comes back later in the same session before it stays missed.
export const RETRY_LIMIT = 2;

/** True when this session entry is a queued retry of an earlier question. */
export function isRetry(item) {
  return Boolean(item?.retry);
}

/** Key for responses, results and hints: the item ID for a first try, the ID plus the retry number for a retry. */
export function attemptKey(item) {
  return isRetry(item) ? `${item.id}~r${item.retry}` : item?.id;
}

/** First-try entries only (the question pool, without queued retries). */
export function poolItems(session) {
  return (session?.items || []).filter((it) => !isRetry(it));
}

// Resolve an ID-only retry entry ({ id, retry }) against the in-memory pool item.
function resolveSessionItem(session, entry) {
  if (!entry) return null;
  if (!isRetry(entry) || entry.stem) return entry;
  const base = poolItems(session).find((it) => it.id === entry.id);
  return base ? { ...base, retry: entry.retry } : entry;
}

/**
 * Queue a missed question to come back at the end of the session (up to RETRY_LIMIT times).
 * Stores ID-only retry stubs ({ id, retry }) to avoid duplicating raw item JSON in storage (F-17).
 * @param {object} session Active quiz session.
 * @param {object} item The entry just missed (a first try or a retry).
 * @returns {boolean} True when a retry was queued.
 */
export function queueRetry(session, item) {
  if (!session || !item || !item.id) return false;
  const next = (Number(item.retry) || 0) + 1;
  if (next > RETRY_LIMIT) return false;
  const stub = { id: item.id, retry: next };
  if (!Array.isArray(session.retryQueue)) {
    session.retryQueue = [];
  }
  session.retryQueue.push(stub);
  session.items.push(stub);
  return true;
}

/** Number of queued retries not answered yet. */
export function pendingRetries(session) {
  return (session?.items || []).filter((it) => isRetry(it) && !session.results?.[attemptKey(it)]).length;
}

/**
 * Create a new study quiz session object.
 * @param {Array<object>} items Pool of learning items.
 * @param {object} config Quiz configuration options.
 * @param {number} nowMs Current timestamp in milliseconds.
 * @returns {object} Initialized quiz session.
 */
export function createQuizSession(items, config = {}, nowMs = Date.now()) {
  const pool = Array.isArray(items) ? items.slice() : [];
  return {
    id: `quiz-${nowMs}`,
    mode: 'quiz',
    items: pool,
    itemIds: pool.map((it) => it.id),
    retryQueue: [],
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

// Return the active item in the quiz session, hydrating ID-only retry stubs from the pool.
export function getCurrentQuizItem(session) {
  if (!session || !Array.isArray(session.items)) {
    return null;
  }
  return resolveSessionItem(session, session.items[session.index] || null);
}

/**
 * Advance the D17 progressive hint step (1..4) for the given item in the session.
 * @param {object} session Active quiz session.
 * @param {object} item Item to hint.
 * @returns {object} Computed hint descriptor.
 */
export function advanceQuizHint(session, item) {
  const full = resolveSessionItem(session, item);
  const key = attemptKey(item);
  const prev = Number(session.hints[key]?.step) || 0;
  const nextStep = Math.min(4, prev + 1);
  const hint = computeHint(full, nextStep);
  session.hints[key] = hint;
  return hint;
}

/**
 * Score and record a user answer for a quiz item.
 * @param {object} session Active quiz session.
 * @param {object} item Public item object or ID-only retry stub.
 * @param {*} response Canonical response.
 * @param {number} nowMs Current timestamp in milliseconds.
 * @returns {object} Result object with scoring, assisted flag, and elapsedMs.
 */
export function submitQuizAnswer(session, item, response, nowMs = Date.now()) {
  const full = resolveSessionItem(session, item);
  const result = scoreItem(full, response);
  const elapsedMs = Math.max(0, nowMs - (session.itemStartedAt || nowMs));
  const key = attemptKey(item);
  const assisted = Boolean(session.hints[key]?.step > 0);
  session.responses[key] = response;
  session.results[key] = {
    ...result,
    assisted,
    elapsedMs,
    tb: timeBucket(elapsedMs)
  };
  session.timings[key] = elapsedMs;
  return session.results[key];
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
 * Scores count first tries only; a retry answered correctly marks its missed entry as recovered.
 * @param {object} session Active quiz session.
 * @param {number} nowMs Current timestamp in milliseconds.
 * @returns {object} Summary of answered items, scoreBp, missed item list, retries and recovered counts.
 */
export function finishQuizSession(session, nowMs = Date.now()) {
  session.finished = true;
  session.finishedAt = nowMs;
  let answered = 0;
  let scoreSumBp = 0;
  let assistedCount = 0;
  const missed = [];
  const recoveredIds = new Set();
  let retries = 0;

  for (const it of session.items) {
    const res = isRetry(it) ? session.results[attemptKey(it)] : null;
    if (!res) continue;
    retries += 1;
    if (res.correct) recoveredIds.add(it.id);
  }

  for (const item of poolItems(session)) {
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
      missed.push({
        item,
        result: res,
        response: session.responses[item.id],
        recovered: recoveredIds.has(item.id)
      });
    }
  }

  return {
    total: poolItems(session).length,
    answered,
    scoreBp: answered ? Math.round(scoreSumBp / answered) : 0,
    assistedCount,
    elapsedMs: Math.max(0, nowMs - session.startedAt),
    missed,
    retries,
    recovered: missed.filter((m) => m.recovered).length
  };
}
