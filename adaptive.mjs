/**
 * Adaptive CAT (Computerized Adaptive Testing) engine for Sofos (Beta).
 * Faithfully matches scripts/adaptive_sim.py: Rasch 1PL EAP posterior over
 * GRID [-7..7 step 0.05], fractional quasi-Bernoulli PBQ likelihood, soft
 * domain balancing, enemy/term_id exclusion, 95% CI stopping (n >= 30),
 * 90-item / 90-minute caps, 100-900 scale transform, catCalibrated gating, and R29 disclaimer.
 *
 * Network: none (pure client Rasch 1PL CAT engine).
 * Writes: none (mutates passed session object in memory).
 * Credentials: none.
 */

import {
  DOMAIN_WEIGHTS_701,
  DOMAIN_WEIGHTS_801,
  getDomainWeights,
  isItemEligibleForExamVersion,
  normalizeExamVersion,
} from './app-state.mjs';

export const STEP = 1.0;
export const DOMAIN_SHARE = { ...DOMAIN_WEIGHTS_801 };
export const DOMAIN_SHARE_701 = { ...DOMAIN_WEIGHTS_701 };
export const MIX = [0.10, 0.40, 0.40, 0.10];
export const MIN_ITEMS = 30;
export const MAX_ITEMS = 90;
export const CANDIDATES = 5;
export const PRIOR_SD = 2.0;
export const DOMAIN_WEIGHT = 0.5;
export const SCORE_MIN = 100;
export const SCORE_MAX = 900;
export const SCORE_PASS = 750;
export const POINTS_PER_LOGIT = 100.0;
export const ADAPTIVE_MINUTES = 90;
export const R29_DISCLAIMER = 'Beta — practice estimate, not a prediction of the CompTIA result.';

// Build the deterministic ability grid [-7.00, 7.00] in 0.05 logit increments (281 points).
function buildAbilityGrid() {
  const grid = [];
  for (let i = 0; i <= 280; i += 1) {
    grid.push(Number((-7 + i * 0.05).toFixed(4)));
  }
  return grid;
}

export const GRID = buildAbilityGrid();

// Compute Rasch 1PL probability p(theta, b) = 1 / (1 + exp(-(theta - b))).
export function raschP(theta, b) {
  return 1.0 / (1.0 + Math.exp(-(theta - b)));
}

/**
 * Solve for the passing ability logit whose weighted expected exam result is 75% (D-2A / R28)
 * using 60-iteration bisection on [-6.0, 6.0], matching scripts/adaptive_sim.py.
 * @param {Array<number>} bArr Item difficulty logits.
 * @param {Array<number>} wArr Corresponding weights summing to 1.
 * @returns {number} Passing ability in logits.
 */
export function lineAbility(bArr, wArr) {
  let lo = -6.0;
  let hi = 6.0;
  for (let iter = 0; iter < 60; iter += 1) {
    const mid = (lo + hi) / 2;
    let expected = 0;
    for (let i = 0; i < bArr.length; i += 1) {
      expected += wArr[i] * raschP(mid, bArr[i]);
    }
    if (expected < 0.75) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return (lo + hi) / 2;
}

export const PASS_LINE_LOGIT = lineAbility([-2, -1, 0, 1], MIX);

/**
 * Map Rasch ability theta (logits) to the published 100-900 scale
 * (750 at PASS_LINE_LOGIT, 100 points per logit).
 * @param {number} theta Ability estimate in logits.
 * @param {number} line Passing line in logits.
 * @param {number} ppl Points per logit.
 * @returns {number} Integer score clamped to [100, 900].
 */
export function logitToScore(theta, line = PASS_LINE_LOGIT, ppl = POINTS_PER_LOGIT) {
  const raw = Math.round(SCORE_PASS + (Number(theta) - line) * ppl);
  return Math.max(SCORE_MIN, Math.min(SCORE_MAX, raw));
}

// Resolve item difficulty logit: empirical item.logit when useEmpirical is true and finite, else (level - 3) * STEP.
export function itemDifficulty(item, useEmpirical = true) {
  if (useEmpirical && typeof item?.logit === 'number' && Number.isFinite(item.logit)) {
    return item.logit;
  }
  const level = Number(item?.level) || 3;
  return (level - 3) * STEP;
}

/**
 * Initialize a new Adaptive CAT session with Gaussian prior centered at the active passing line.
 * Holds on nominal level logits until manifest.hardnessMeta.catCalibrated is true (or opts.useEmpiricalLogits).
 * @param {Array<object>} items Available test bank items.
 * @param {object} opts Optional { nowMs, lineLogit, seenIds, manifest, useEmpiricalLogits, examVersion }.
 * @returns {object} Adaptive session state.
 */
export function createAdaptiveSession(items = [], opts = {}) {
  const nowMs = opts.nowMs ?? Date.now();
  const examVersion = normalizeExamVersion(opts.examVersion);
  const domainShare = { ...getDomainWeights(examVersion) };
  const useEmpiricalLogits = opts.useEmpiricalLogits !== undefined
    ? Boolean(opts.useEmpiricalLogits)
    : Boolean(opts.manifest?.hardnessMeta?.catCalibrated);
  const calLine = opts.manifest?.hardnessMeta?.catPassLineLogit;
  const defaultLine = useEmpiricalLogits && typeof calLine === 'number' && Number.isFinite(calLine)
    ? calLine
    : PASS_LINE_LOGIT;
  const line = opts.lineLogit ?? defaultLine;
  const logpost = GRID.map((g) => -0.5 * ((g - line) / PRIOR_SD) ** 2);
  const seenIds = opts.seenIds ? Array.from(new Set(Array.from(opts.seenIds, String))) : [];
  const eligibleCount = Array.isArray(items)
    ? items.filter((it) => isItemEligibleForExamVersion(it, examVersion)).length
    : 0;
  return {
    id: `adaptive-${nowMs}`,
    mode: 'adaptive',
    examVersion,
    domainShare,
    beta: true,
    disclaimer: R29_DISCLAIMER,
    useEmpiricalLogits,
    lineLogit: line,
    logpost,
    est: line,
    sd: PRIOR_SD,
    n: 0,
    seenDomains: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
    usedIds: [],
    usedTerms: [],
    excludedIds: [],
    seenIds,
    history: [],
    poolSize: eligibleCount,
    startedAt: nowMs,
    itemStartedAt: nowMs,
    durationMs: ADAPTIVE_MINUTES * 60 * 1000,
    finished: false,
    notFinished: false
  };
}

// Filter eligible items enforcing examVersion, usedIds, A3 enemies, and optionally term_id exclusion.
function filterAdaptiveEligible(session, items, enforceTerm) {
  const usedSet = new Set(session.usedIds);
  const excludedSet = new Set(session.excludedIds);
  const termSet = enforceTerm ? new Set(session.usedTerms) : null;
  const examVersion = normalizeExamVersion(session.examVersion);
  return (items || []).filter((item) => {
    if (!item || !isItemEligibleForExamVersion(item, examVersion)) {
      return false;
    }
    if (usedSet.has(item.id) || excludedSet.has(item.id)) {
      return false;
    }
    if (Array.isArray(item.enemies) && item.enemies.some((e) => usedSet.has(e))) {
      return false;
    }
    if (termSet && item.term_id && termSet.has(item.term_id)) {
      return false;
    }
    return true;
  });
}

/**
 * Select the next adaptive item using minimum |b - est| - DOMAIN_WEIGHT * deficit
 * with cross-session unseen-first exposure control (D-5A) and random tie-breaking
 * across the top CANDIDATES (5) items.
 * @param {object} session Active adaptive session.
 * @param {Array<object>} items Available bank items.
 * @param {function(): number} rng Optional PRNG function.
 * @returns {object|null} Next item to present, or null if none remain.
 */
export function selectNextAdaptiveItem(session, items, rng = Math.random) {
  let eligible = filterAdaptiveEligible(session, items, true);
  if (!eligible.length) {
    eligible = filterAdaptiveEligible(session, items, false);
  }
  if (!eligible.length) {
    return null;
  }
  const useEmpirical = Boolean(session.useEmpiricalLogits);
  const domainShare = session.domainShare || getDomainWeights(session.examVersion);
  const priorSeen = Array.isArray(session.seenIds) && session.seenIds.length
    ? new Set(session.seenIds)
    : null;
  let candidates = eligible;
  if (priorSeen) {
    const unseen = eligible.filter((item) => !priorSeen.has(item.id));
    if (unseen.length && unseen.some((item) => Math.abs(itemDifficulty(item, useEmpirical) - session.est) <= 2.0)) {
      candidates = unseen;
    }
  }
  const nextN = session.n + 1;
  const scored = candidates.map((item) => {
    const dom = String(item.domain);
    const share = domainShare[dom] ?? 0.2;
    const deficit = share * nextN - (session.seenDomains[dom] || 0);
    const seenPenalty = priorSeen && priorSeen.has(item.id) ? 0.75 : 0;
    const cost = Math.abs(itemDifficulty(item, useEmpirical) - session.est)
      - DOMAIN_WEIGHT * deficit
      + seenPenalty
      + rng() * 1e-6;
    return { item, cost };
  });
  scored.sort((a, b) => a.cost - b.cost);
  const k = Math.min(CANDIDATES, scored.length);
  const pickIdx = Math.floor(rng() * k);
  return scored[pickIdx].item;
}

// Update logpost in place with quasi-Bernoulli likelihood and return { est, sd }.
function updatePosteriorEap(logpost, b, s) {
  let maxLp = -Infinity;
  for (let i = 0; i < GRID.length; i += 1) {
    const pg = Math.max(1e-12, Math.min(1 - 1e-12, raschP(GRID[i], b)));
    const lp = logpost[i] + s * Math.log(pg) + (1 - s) * Math.log(1 - pg);
    logpost[i] = lp;
    if (lp > maxLp) {
      maxLp = lp;
    }
  }
  let sumW = 0;
  const weights = new Array(GRID.length);
  for (let i = 0; i < GRID.length; i += 1) {
    const w = Math.exp(logpost[i] - maxLp);
    weights[i] = w;
    sumW += w;
  }
  let est = 0;
  for (let i = 0; i < GRID.length; i += 1) {
    weights[i] /= sumW;
    est += weights[i] * GRID[i];
  }
  let variance = 0;
  for (let i = 0; i < GRID.length; i += 1) {
    variance += weights[i] * (GRID[i] - est) ** 2;
  }
  return { est, sd: Math.sqrt(variance) };
}

/**
 * Update the EAP posterior using fractional quasi-Bernoulli likelihood
 * s * log(p) + (1 - s) * log(1 - p) and record enemy/term exclusions.
 * @param {object} session Active adaptive session.
 * @param {object} item Answered item.
 * @param {number} score Fractional score in [0, 1] (or scoreBp / 10000).
 * @param {object} meta Optional { result, elapsedMs, nowMs }.
 * @returns {object} Updated { est, sd, n, scaledScore }.
 */
export function recordAdaptiveAnswer(session, item, score, meta = {}) {
  const s = Math.max(0, Math.min(1, Number(score) || 0));
  const b = itemDifficulty(item, Boolean(session.useEmpiricalLogits));
  const { est, sd } = updatePosteriorEap(session.logpost, b, s);

  session.est = est;
  session.sd = sd;
  session.n += 1;
  const dom = String(item.domain);
  session.seenDomains[dom] = (session.seenDomains[dom] || 0) + 1;
  session.usedIds.push(item.id);
  if (item.term_id) {
    session.usedTerms.push(item.term_id);
  }
  if (Array.isArray(item.enemies)) {
    for (const enemyId of item.enemies) {
      if (!session.excludedIds.includes(enemyId)) {
        session.excludedIds.push(enemyId);
      }
    }
  }
  session.history.push({
    itemId: item.id,
    format: item.format || 'single',
    domain: dom,
    difficulty: b,
    score: s,
    estAfter: est,
    sdAfter: sd,
    result: meta.result || null,
    elapsedMs: meta.elapsedMs || 0
  });
  session.itemStartedAt = meta.nowMs ?? Date.now();

  return { est: session.est, sd: session.sd, n: session.n, scaledScore: logitToScore(session.est, session.lineLogit) };
}

/**
 * Evaluate adaptive CAT stopping rules: 90m timeout, n === 90, or 95% CI
 * separation from PASS_LINE_LOGIT once n >= 30.
 * @param {object} session Active adaptive session.
 * @param {number} nowMs Current timestamp in ms.
 * @returns {object} { stop, reason, timedOut }.
 */
export function shouldStopAdaptive(session, nowMs = Date.now()) {
  if (nowMs - session.startedAt >= session.durationMs) {
    return { stop: true, reason: 'timeout', timedOut: true };
  }
  if (session.n >= MAX_ITEMS) {
    return { stop: true, reason: 'max_items', timedOut: false };
  }
  if (session.n >= MIN_ITEMS && Math.abs(session.est - session.lineLogit) > 1.96 * session.sd) {
    return { stop: true, reason: 'ci_reached', timedOut: false };
  }
  return { stop: false, reason: null, timedOut: false };
}

/**
 * Finalize an adaptive CAT session, applying the 100-900 scale transform,
 * Beta label, R29 disclaimer, and notFinished flag on timeout.
 * @param {object} session Active adaptive session.
 * @param {boolean} timedOut True when stopped due to 90-minute timeout.
 * @returns {object} Adaptive results summary.
 */
export function finalizeAdaptive(session, timedOut = false) {
  session.finished = true;
  session.notFinished = Boolean(timedOut);
  const passed = !session.notFinished && session.est >= session.lineLogit;
  const rawScaled = logitToScore(session.est, session.lineLogit);
  const scaledScore = (!session.notFinished && !passed && rawScaled >= 750) ? 749 : rawScaled;
  const ciLow = logitToScore(session.est - 1.96 * session.sd, session.lineLogit);
  const ciHigh = logitToScore(session.est + 1.96 * session.sd, session.lineLogit);
  return {
    beta: true,
    disclaimer: R29_DISCLAIMER,
    notFinished: session.notFinished,
    itemsTaken: session.n,
    est: session.est,
    sd: session.sd,
    lineLogit: session.lineLogit,
    scaledScore,
    ciLow,
    ciHigh,
    passed,
    seenDomains: { ...session.seenDomains },
    history: session.history.slice()
  };
}
