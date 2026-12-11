/**
 * Study Quiz session state machine for Sofos. Tracks active question index,
 * per-item responses, progressive D17 hint steps, timing, and summary totals.
 */

import { computeHint, scoreItem } from './engine.mjs';
import { timeBucket } from './analytics.mjs';

// Times a missed question comes back later in the same session before it stays missed (2 total attempts).
export const RETRY_LIMIT = 1;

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

export const ASSISTED_MC_MARKS = Object.freeze([
  [35000, 'mk-terms', 'Terms'],
  [45000, 'mk-x', '✕'],
  [55000, 'mk-x', '✕'],
  [65000, 'mk-ok', '✓'],
]);

export const ASSISTED_PBQ_MARKS = Object.freeze([
  [45000, 'mk-terms', 'Terms'],
  [60000, 'mk-ok', '✓1'],
  [75000, 'mk-ok', '✓2'],
  [90000, 'mk-ok', '✓'],
]);

const VALID_MODES = new Set(['Assisted', 'Unassisted']);
const PBQ_FORMATS = new Set(['order', 'match', 'place']);

/** Return the Assisted progress schedule ([ms, className, label][]) and total duration for an item. */
export function getAssistedSchedule(item) {
  const isPbq = PBQ_FORMATS.has(item?.format);
  const marks = isPbq ? ASSISTED_PBQ_MARKS : ASSISTED_MC_MARKS;
  return { marks, totalMs: marks[marks.length - 1][0], isPbq };
}

/** Return the active study mode ('Assisted' | 'Unassisted') for the session or specific item attempt. */
export function getStudyMode(session, item) {
  if (!session) return 'Assisted';
  const key = item ? attemptKey(item) : null;
  const att = key ? session.assistedState?.[key] : null;
  if (att && VALID_MODES.has(att.mode)) return att.mode;
  return VALID_MODES.has(session.studyMode) ? session.studyMode : 'Assisted';
}

/** Ensure and return mutable Assisted-mode tracking state for the active item attempt. */
export function getAssistedState(session, item) {
  if (!session.assistedState || typeof session.assistedState !== 'object') {
    session.assistedState = {};
  }
  const key = attemptKey(item);
  if (!session.assistedState[key]) {
    const mode = VALID_MODES.has(session.studyMode) ? session.studyMode : 'Assisted';
    session.assistedState[key] = { mode, assistedMs: 0, stage: 0, wrongIds: [], firstMissRecorded: false };
  }
  return session.assistedState[key];
}

/** Toggle Assisted/Unassisted mode immediately if unanswered, or queue nextMode if already answered. */
export function setSessionStudyMode(session, item, nextMode) {
  if (!session || !VALID_MODES.has(nextMode)) return getStudyMode(session, item);
  const key = item ? attemptKey(item) : null;
  const resolved = Boolean(key && session.results?.[key]);
  if (resolved) {
    session.nextMode = nextMode;
    return getStudyMode(session, item);
  }
  session.studyMode = nextMode;
  session.nextMode = null;
  if (item) {
    const att = getAssistedState(session, item);
    att.mode = nextMode;
  }
  return nextMode;
}

/** Record a wrong single-choice tap in Assisted mode without resolving the question, letting the learner keep trying. */
export function recordAssistedWrongPick(session, item, choiceId) {
  const att = getAssistedState(session, item);
  const cid = String(choiceId || '');
  if (!att.wrongIds.includes(cid)) att.wrongIds.push(cid);
  const firstMiss = !att.firstMissRecorded;
  att.firstMissRecorded = true;
  return { firstMiss, wrongIds: att.wrongIds.slice() };
}

// Remove any newly eliminated option IDs from a choose-n session response array.
function pruneEliminatedSelection(session, key, eliminatedIds) {
  if (!Array.isArray(session?.responses?.[key]) || !Array.isArray(eliminatedIds) || !eliminatedIds.length) {
    return;
  }
  const elim = new Set(eliminatedIds.map(String));
  session.responses[key] = session.responses[key].filter((id) => !elim.has(String(id)));
}

// Compute a single Assisted-mode distractor elimination excluding prior wrong picks and eliminations.
function computeAssistedMcStep(full, prevElim, wrongIds, targetStage) {
  const keySet = new Set(Array.isArray(full.key) ? full.key.map(String) : [String(full.key || '')]);
  const ruled = new Set([...prevElim, ...wrongIds]);
  const remainingWrong = (full.answers || [])
    .map((a) => String(a.id))
    .filter((id) => !keySet.has(id) && !ruled.has(id));
  if (remainingWrong.length === 0) {
    return { revealNow: true, hint: computeHint(full, 4) };
  }
  const base = computeHint(full, targetStage);
  if (remainingWrong.length === 1) {
    return { revealNow: false, hint: { ...base, eliminatedIds: prevElim.slice() } };
  }
  const nextElim = [...prevElim, remainingWrong[0]];
  return { revealNow: false, hint: { ...base, eliminatedIds: nextElim } };
}

/** Advance Assisted timer by deltaMs and trigger stage 1 (Terms), 2 (Elim/Part 1), 3 (Elim/Part 2), or 4 (Reveal). */
export function tickAssistedAttempt(session, item, deltaMs) {
  const key = attemptKey(item);
  if (!session || !item || session.results?.[key] || !Number.isFinite(deltaMs) || deltaMs < 0) {
    return { changedStage: false, revealed: false, assistedMs: 0, stage: 0 };
  }
  const att = getAssistedState(session, item);
  if (att.mode !== 'Assisted') {
    return { changedStage: false, revealed: false, assistedMs: att.assistedMs, stage: att.stage };
  }
  const full = resolveSessionItem(session, item);
  const { marks, isPbq } = getAssistedSchedule(full);
  att.assistedMs = Math.min(marks[marks.length - 1][0], att.assistedMs + deltaMs);
  let changedStage = false;
  let revealed = false;

  while (att.stage < marks.length && att.assistedMs >= marks[att.stage][0]) {
    const nextStage = att.stage + 1;
    att.stage = nextStage;
    changedStage = true;
    if (nextStage === 1) {
      if (!session.hints[key] || session.hints[key].step < 1) {
        session.hints[key] = computeHint(full, 1);
      }
    } else if (nextStage === 2 || nextStage === 3) {
      if (isPbq) {
        session.hints[key] = computeHint(full, nextStage);
      } else {
        const prevElim = session.hints[key]?.eliminatedIds || [];
        const stepRes = computeAssistedMcStep(full, prevElim, att.wrongIds || [], nextStage);
        session.hints[key] = stepRes.hint;
        pruneEliminatedSelection(session, key, stepRes.hint?.eliminatedIds);
        if (stepRes.revealNow) {
          att.stage = 4;
          revealed = true;
          break;
        }
      }
    } else if (nextStage >= 4) {
      revealed = true;
      break;
    }
  }
  return { changedStage, revealed, assistedMs: att.assistedMs, stage: att.stage };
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
  const studyMode = VALID_MODES.has(config?.studyMode) ? config.studyMode : 'Assisted';
  return {
    id: `quiz-${nowMs}`,
    mode: 'quiz',
    studyMode,
    nextMode: null,
    assistedState: {},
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
    config: { ...config, studyMode },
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
  pruneEliminatedSelection(session, key, hint?.eliminatedIds);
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
  const rawResult = scoreItem(full, response);
  const elapsedMs = Math.max(0, nowMs - (session.itemStartedAt || nowMs));
  const key = attemptKey(item);
  const att = session.assistedState?.[key];
  const wrongIds = Array.isArray(att?.wrongIds) ? att.wrongIds.slice() : [];
  const hadWrongPick = wrongIds.length > 0;
  const assisted = Boolean(session.hints[key]?.step > 0 || (att && att.stage >= 1));
  const result = hadWrongPick && rawResult.correct
    ? { ...rawResult, score: 0, scoreBp: 0, correct: false, solvedAfterMiss: true }
    : rawResult;
  session.responses[key] = response;
  session.results[key] = {
    ...result,
    ...(wrongIds.length ? { wrongIds } : {}),
    assisted,
    elapsedMs,
    tb: timeBucket(elapsedMs),
  };
  session.timings[key] = elapsedMs;
  return session.results[key];
}

// Move to another question index in the quiz session, applying any queued mode switch.
export function moveQuizIndex(session, nextIndex, nowMs = Date.now()) {
  if (!session || !session.items.length) {
    return 0;
  }
  if (session.nextMode && VALID_MODES.has(session.nextMode)) {
    session.studyMode = session.nextMode;
    session.nextMode = null;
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
    let res = session.results[item.id];
    let response = session.responses[item.id];
    if (!res) {
      const att = session.assistedState?.[item.id];
      if (!att?.firstMissRecorded) continue;
      const wrongIds = Array.isArray(att.wrongIds) ? att.wrongIds.slice() : [];
      res = {
        score: 0,
        scoreBp: 0,
        correct: false,
        assisted: Boolean(session.hints?.[item.id]?.step > 0 || att.stage >= 1),
        wrongIds,
      };
      response = wrongIds[0] ?? null;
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
        response,
        wrongIds: Array.isArray(res.wrongIds) ? res.wrongIds.slice() : [],
        recovered: recoveredIds.has(item.id),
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
    recovered: missed.filter((m) => m.recovered).length,
  };
}
