/**
 * Exam drawer for Sofos (D48: strictly 90 questions / 90 minutes).
 * Places 4-5 PBQs first, enforces 16/24/19/27/14% domain weights and
 * 10/40/40/10% level mix with nearest-level fallback (E3), and guarantees
 * zero enemy item pairs (A3) on any drawn exam.
 */

import { createRng, shuffleList } from './presentation.mjs';
import {
  DOMAIN_WEIGHTS_701,
  DOMAIN_WEIGHTS_801,
  getDomainWeights,
  isItemEligibleForExamVersion,
  normalizeExamVersion,
} from './app-state.mjs';

export const EXAM_COUNT = 90;
export const EXAM_MINUTES = 90;
export const EXAM_WEIGHTS_801 = { ...DOMAIN_WEIGHTS_801 };
export const EXAM_WEIGHTS_701 = { ...DOMAIN_WEIGHTS_701 };
export const EXAM_WEIGHTS = EXAM_WEIGHTS_801;
export const EXAM_LEVEL_MIX = { 1: 0.10, 2: 0.40, 3: 0.40, 4: 0.10 };
const PBQ_FORMATS = new Set(['order', 'match', 'place']);

// Return true if an item is a performance-based question (order, match, place).
export function isPbqItem(item) {
  return PBQ_FORMATS.has(item?.format);
}

/**
 * Allocate integer quotas summing to total using the largest-remainder method.
 * @param {object} weights Map of key -> fractional share.
 * @param {number} total Integer total to distribute.
 * @returns {object} Map of key -> integer quota.
 */
export function allocateQuotas(weights, total) {
  const entries = Object.entries(weights).map(([k, w]) => {
    const exact = w * total;
    const base = Math.floor(exact);
    return { k, base, rem: exact - base };
  });
  let used = entries.reduce((acc, e) => acc + e.base, 0);
  entries.sort((a, b) => b.rem - a.rem);
  for (let i = 0; used < total && i < entries.length; i += 1) {
    entries[i].base += 1;
    used += 1;
  }
  const out = {};
  for (const e of entries) {
    out[e.k] = e.base;
  }
  return out;
}

// Check whether candidate item conflicts with any already-picked item via A3 enemies.
function canAddCandidate(item, usedIds, excludedIds) {
  if (!item || usedIds.has(item.id) || excludedIds.has(item.id)) {
    return false;
  }
  if (Array.isArray(item.enemies)) {
    for (const enemyId of item.enemies) {
      if (usedIds.has(enemyId)) {
        return false;
      }
    }
  }
  return true;
}

// Mark an item as selected and add all of its enemies to the exclusion set.
function markSelected(item, usedIds, excludedIds, domainCounts, levelCounts) {
  usedIds.add(item.id);
  if (Array.isArray(item.enemies)) {
    for (const enemyId of item.enemies) {
      excludedIds.add(enemyId);
    }
  }
  const dom = String(item.domain);
  const lvl = String(item.level || 2);
  domainCounts[dom] = (domainCounts[dom] || 0) + 1;
  levelCounts[lvl] = (levelCounts[lvl] || 0) + 1;
}

// Order a candidate list unseen-first while shuffling within unseen and seen partitions.
function orderUnseenFirst(list, seenSet, rng) {
  if (!seenSet || seenSet.size === 0) {
    return shuffleList(list, rng);
  }
  const unseen = [];
  const seen = [];
  for (const item of list) {
    if (seenSet.has(item.id)) {
      seen.push(item);
    } else {
      unseen.push(item);
    }
  }
  return [...shuffleList(unseen, rng), ...shuffleList(seen, rng)];
}

// Pick the best eligible item from candidates matching target level or nearest level (E3),
// Pick the best candidate matching targetLevel (exact level unseen then seen before dist = 1..3).
function pickWithNearestLevel(candidates, targetLevel, usedIds, excludedIds, seenSet = null) {
  const passes = seenSet && seenSet.size > 0 ? [true, false] : [false];
  for (let dist = 0; dist <= 3; dist += 1) {
    for (const onlyUnseen of passes) {
      for (const item of candidates) {
        if (!canAddCandidate(item, usedIds, excludedIds)) {
          continue;
        }
        if (onlyUnseen && seenSet.has(item.id)) {
          continue;
        }
        const lvl = Number(item.level) || 2;
        if (Math.abs(lvl - targetLevel) === dist) {
          return item;
        }
      }
    }
  }
  return null;
}

// Choose the next level with the largest remaining level quota.
function nextTargetLevel(levelQuotas, levelCounts) {
  let bestLevel = 3;
  let bestDeficit = -Infinity;
  for (const lvl of [1, 2, 3, 4]) {
    const deficit = (levelQuotas[String(lvl)] || 0) - (levelCounts[String(lvl)] || 0);
    if (deficit > bestDeficit) {
      bestDeficit = deficit;
      bestLevel = lvl;
    }
  }
  return bestLevel;
}

// Select 4-5 PBQs first while honoring domain quotas, unseen-first priority, and A3 enemies.
// Prefer unseen scarce-level (L4, L1) PBQs when their level quota still has deficit so scarce
// PBQs are utilized instead of starved by L3's larger initial deficit.
function selectInitialPbqs(pbqPool, targetPbqs, domQuotas, levelQuotas, state, seenSet) {
  const picked = [];
  const { usedIds, excludedIds, domainCounts, levelCounts } = state;
  const unseenScarceDomCounts = {};
  if (seenSet && seenSet.size > 0) {
    for (const it of pbqPool) {
      const lvl = Number(it.level);
      if ((lvl === 4 || lvl === 1) && !seenSet.has(it.id)) {
        const key = `${lvl}:${it.domain}`;
        unseenScarceDomCounts[key] = (unseenScarceDomCounts[key] || 0) + 1;
      }
    }
  }
  const scarceCap = (seenSet && seenSet.size > 0) ? targetPbqs : Math.max(1, targetPbqs - 1);
  let scarcePicked = 0;
  while (picked.length < targetPbqs) {
    const preferred = pbqPool.filter((it) => (domainCounts[String(it.domain)] || 0) < (domQuotas[String(it.domain)] || 0));
    const hasLevelQuota = (it) => (levelCounts[String(Number(it.level) || 2)] || 0) < (levelQuotas[String(Number(it.level) || 2)] || 0);
    let choice = null;
    if (scarcePicked < scarceCap) {
      for (const scarceLvl of [4, 1]) {
        if ((levelCounts[String(scarceLvl)] || 0) >= (levelQuotas[String(scarceLvl)] || 0)) {
          continue;
        }
        const unseenMatches = preferred.filter((it) => (
          Number(it.level) === scarceLvl
          && canAddCandidate(it, usedIds, excludedIds)
          && (!seenSet || !seenSet.has(it.id))
        ));
        if (unseenMatches.length > 0) {
          if (seenSet && seenSet.size > 0) {
            unseenMatches.sort((a, b) => (
              (unseenScarceDomCounts[`${scarceLvl}:${b.domain}`] || 0)
              - (unseenScarceDomCounts[`${scarceLvl}:${a.domain}`] || 0)
            ));
          }
          choice = unseenMatches[0];
          scarcePicked += 1;
          break;
        }
      }
    }
    if (!choice) {
      choice = preferred.find((it) => canAddCandidate(it, usedIds, excludedIds) && hasLevelQuota(it)) || null;
    }
    if (!choice) {
      const targetLevel = nextTargetLevel(levelQuotas, levelCounts);
      choice = pickWithNearestLevel(preferred, targetLevel, usedIds, excludedIds, seenSet);
      if (!choice) {
        choice = pbqPool.find((it) => canAddCandidate(it, usedIds, excludedIds) && hasLevelQuota(it))
          || pickWithNearestLevel(pbqPool, targetLevel, usedIds, excludedIds, seenSet);
      }
    }
    if (!choice) {
      break;
    }
    markSelected(choice, usedIds, excludedIds, domainCounts, levelCounts);
    picked.push(choice);
  }
  return picked;
}

// Count eligible MC candidates per domain and level (both unseen and total).
function computeDomainLevelSupply(byDomain, usedIds, excludedIds, seenSet) {
  const domains = ['1', '2', '3', '4', '5'];
  const unseen = {};
  const total = {};
  for (const d of domains) {
    unseen[d] = { '1': 0, '2': 0, '3': 0, '4': 0 };
    total[d] = { '1': 0, '2': 0, '3': 0, '4': 0 };
    for (const item of byDomain[d] || []) {
      if (!canAddCandidate(item, usedIds, excludedIds)) {
        continue;
      }
      const l = String(item.level || 2);
      if (!(l in total[d])) {
        continue;
      }
      total[d][l] += 1;
      if (!seenSet || !seenSet.has(item.id)) {
        unseen[d][l] += 1;
      }
    }
  }
  return { unseen, total };
}

// Redistribute scarce-level deficit to donor domains with spare supply and L3/L2 slack.
function distributeDeficit(matrix, domains, l, fbOrder, cap, deficit) {
  let rem = deficit;
  while (rem > 0) {
    const donors = domains
      .filter((d) => matrix[d][l] < cap[d] && fbOrder.some((fb) => matrix[d][fb] > 0))
      .sort((a, b) => (cap[b] - matrix[b][l]) - (cap[a] - matrix[a][l]));
    if (donors.length === 0) {
      break;
    }
    for (const donor of donors) {
      if (rem <= 0) break;
      const fb = fbOrder.find((lvl) => matrix[donor][lvl] > 0);
      if (!fb) continue;
      matrix[donor][l] += 1;
      matrix[donor][fb] -= 1;
      rem -= 1;
    }
  }
}

// Rebalance scarce levels (L4, L1) against per-domain unseen supply first, then total supply
// for any remaining deficit, while keeping every domain row sum exact.
function rebalanceScarceLevels(matrix, levelRemaining, supply) {
  const domains = ['1', '2', '3', '4', '5'];
  for (const l of ['4', '1']) {
    const fbOrder = l === '4' ? ['3', '2'] : ['2', '3'];
    const targetCol = Math.max(0, levelRemaining[l] || 0);
    const unseenCap = {};
    const totalCap = {};
    let unseenSum = 0;
    let totalSum = 0;
    for (const d of domains) {
      unseenCap[d] = supply.unseen[d][l] || 0;
      totalCap[d] = supply.total[d][l] || 0;
      unseenSum += unseenCap[d];
      totalSum += totalCap[d];
    }

    // Phase 1: Cap over-allocated domains to unseen supply and shift excess to nearest fallback.
    for (const d of domains) {
      if (matrix[d][l] > unseenCap[d]) {
        const excess = matrix[d][l] - unseenCap[d];
        matrix[d][l] -= excess;
        matrix[d][fbOrder[0]] += excess;
      }
    }

    // Phase 1b: Allocate all available unseen supply first across donor domains.
    const wantUnseen = Math.min(targetCol, unseenSum);
    let colSum = domains.reduce((s, d) => s + matrix[d][l], 0);
    if (colSum < wantUnseen) {
      distributeDeficit(matrix, domains, l, fbOrder, unseenCap, wantUnseen - colSum);
    }

    // Phase 2: Cover any remaining deficit (targetCol - unseenSum) from total supply.
    const wantTotal = Math.min(targetCol, totalSum);
    colSum = domains.reduce((s, d) => s + matrix[d][l], 0);
    if (colSum < wantTotal) {
      distributeDeficit(matrix, domains, l, fbOrder, totalCap, wantTotal - colSum);
    }
  }

  // Zero-sum unseen swap for L2/L3: preserves both domain row sums and global level column sums.
  for (const l of ['3', '2']) {
    const fb = l === '3' ? '2' : '3';
    for (const dOver of domains) {
      while (matrix[dOver][l] > (supply.unseen[dOver][l] || 0)) {
        const dUnder = domains.find((d) => (
          matrix[d][l] < (supply.unseen[d][l] || 0)
          && matrix[d][fb] > 0
        ));
        if (!dUnder) break;
        matrix[dOver][l] -= 1;
        matrix[dOver][fb] += 1;
        matrix[dUnder][l] += 1;
        matrix[dUnder][fb] -= 1;
      }
    }
  }
}

// Build a 2D domain×level allocation table matching remaining domain quotas and global level mix.
function allocateDomainLevelMatrix(domRemaining, levelRemaining, supply = null) {
  const domains = ['1', '2', '3', '4', '5'];
  const levels = ['1', '2', '3', '4'];
  const totalRem = domains.reduce((sum, d) => sum + Math.max(0, domRemaining[d] || 0), 0);
  const matrix = {};
  for (const d of domains) {
    const need = Math.max(0, domRemaining[d] || 0);
    if (need === 0 || totalRem === 0) {
      matrix[d] = { '1': 0, '2': 0, '3': 0, '4': 0 };
      continue;
    }
    const levelWeights = {};
    let wSum = 0;
    for (const l of levels) {
      const rem = Math.max(0, levelRemaining[l] || 0);
      levelWeights[l] = rem;
      wSum += rem;
    }
    if (wSum > 0) {
      for (const l of levels) levelWeights[l] /= wSum;
      matrix[d] = allocateQuotas(levelWeights, need);
    } else {
      matrix[d] = allocateQuotas(EXAM_LEVEL_MIX, need);
    }
  }
  if (supply) {
    rebalanceScarceLevels(matrix, levelRemaining, supply);
  }
  return matrix;
}

// Fill remaining non-PBQ slots via 2D domain×level allocation with E3 nearest-level fallback and spillover.
function fillMcSlots(mcPool, targetTotal, pbqCount, domQuotas, levelQuotas, state, seenSet, rng) {
  const picked = [];
  const { usedIds, excludedIds, domainCounts, levelCounts } = state;
  const byDomain = { '1': [], '2': [], '3': [], '4': [], '5': [] };
  for (const item of mcPool) {
    const dom = String(item.domain);
    if (byDomain[dom]) {
      byDomain[dom].push(item);
    }
  }

  const domRemaining = {};
  for (const d of ['1', '2', '3', '4', '5']) {
    domRemaining[d] = Math.max(0, (domQuotas[d] || 0) - (domainCounts[d] || 0));
  }
  const levelRemaining = {};
  for (const l of ['1', '2', '3', '4']) {
    levelRemaining[l] = Math.max(0, (levelQuotas[l] || 0) - (levelCounts[l] || 0));
  }
  const supply = computeDomainLevelSupply(byDomain, usedIds, excludedIds, seenSet);
  const matrix = allocateDomainLevelMatrix(domRemaining, levelRemaining, supply);
  const domainOrder = shuffleList(['1', '2', '3', '4', '5'], rng);

  // Fill scarcest levels first (L4, L1, L2, L3) across domains so no domain starves L1/L4.
  for (const lvl of [4, 1, 2, 3]) {
    const lKey = String(lvl);
    for (const dom of domainOrder) {
      const cellNeed = matrix[dom][lKey] || 0;
      for (let k = 0; k < cellNeed && pbqCount + picked.length < targetTotal; k += 1) {
        if ((domainCounts[dom] || 0) >= (domQuotas[dom] || 0)) break;
        const choice = pickWithNearestLevel(
          byDomain[dom],
          lvl,
          usedIds,
          excludedIds,
          seenSet
        );
        if (!choice) break;
        markSelected(choice, usedIds, excludedIds, domainCounts, levelCounts);
        picked.push(choice);
      }
    }
  }

  // Top up any domain that still has unfilled quota after 2D pass.
  for (const dom of domainOrder) {
    const need = (domQuotas[dom] || 0) - (domainCounts[dom] || 0);
    for (let k = 0; k < need && pbqCount + picked.length < targetTotal; k += 1) {
      const targetLevel = nextTargetLevel(levelQuotas, levelCounts);
      const choice = pickWithNearestLevel(byDomain[dom], targetLevel, usedIds, excludedIds, seenSet);
      if (!choice) break;
      markSelected(choice, usedIds, excludedIds, domainCounts, levelCounts);
      picked.push(choice);
    }
  }

  // Global spillover across remaining MC pool if any domain lacked supply.
  while (pbqCount + picked.length < targetTotal) {
    const targetLevel = nextTargetLevel(levelQuotas, levelCounts);
    const choice = pickWithNearestLevel(mcPool, targetLevel, usedIds, excludedIds, seenSet);
    if (!choice) {
      break;
    }
    markSelected(choice, usedIds, excludedIds, domainCounts, levelCounts);
    picked.push(choice);
  }
  return picked;
}

/**
 * Draw a 90-question practice exam (SY0-801 or SY0-701) with 4-5 PBQs placed first,
 * official domain weights (16/24/19/27/14% or 12/22/18/28/20%), 2D domain×level allocation
 * targeting 10/40/40/10% (E3 nearest-level fallback), cross-session unseen-first exposure,
 * and zero A3 enemy pairs.
 * @param {Array<object>} items Available test bank items.
 * @param {object} opts Optional { seed, count, pbqTarget, seenIds, examVersion, weights }.
 * @returns {object} { items, pbqCount, domainCounts, levelCounts, reusedCount, bankExhausted, examVersion }.
 */
export function drawExam(items, opts = {}) {
  const rng = opts.seed !== undefined ? createRng(opts.seed) : Math.random;
  const examVersion = normalizeExamVersion(opts.examVersion);
  const eligible = (items || []).filter((it) => isItemEligibleForExamVersion(it, examVersion));
  const targetCount = Math.min(opts.count || EXAM_COUNT, eligible.length);
  const weights = opts.weights || getDomainWeights(examVersion);
  const domQuotas = allocateQuotas(weights, targetCount);
  const levelQuotas = allocateQuotas(EXAM_LEVEL_MIX, targetCount);
  const seenSet = opts.seenIds ? new Set(Array.from(opts.seenIds, String)) : null;

  const pbqPool = orderUnseenFirst(eligible.filter(isPbqItem), seenSet, rng);
  const mcPool = orderUnseenFirst(eligible.filter((it) => !isPbqItem(it)), seenSet, rng);

  const desiredPbqs = opts.pbqTarget !== undefined
    ? opts.pbqTarget
    : (pbqPool.length >= 5 ? (rng() < 0.5 ? 4 : 5) : pbqPool.length);
  const targetPbqs = Math.min(desiredPbqs, pbqPool.length, targetCount);

  const state = {
    usedIds: new Set(),
    excludedIds: new Set(),
    domainCounts: { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 },
    levelCounts: { '1': 0, '2': 0, '3': 0, '4': 0 }
  };

  const pbqs = selectInitialPbqs(pbqPool, targetPbqs, domQuotas, levelQuotas, state, seenSet);
  const mcs = fillMcSlots(mcPool, targetCount, pbqs.length, domQuotas, levelQuotas, state, seenSet, rng);
  while (pbqs.length + mcs.length < targetCount) {
    const targetLevel = nextTargetLevel(levelQuotas, state.levelCounts);
    const choice = pickWithNearestLevel(pbqPool, targetLevel, state.usedIds, state.excludedIds, seenSet);
    if (!choice) {
      break;
    }
    markSelected(choice, state.usedIds, state.excludedIds, state.domainCounts, state.levelCounts);
    pbqs.push(choice);
  }
  const ordered = [...shuffleList(pbqs, rng), ...shuffleList(mcs, rng)];
  const reusedCount = seenSet ? ordered.filter((it) => seenSet.has(it.id)).length : 0;
  const bankExhausted = reusedCount > 0 || ordered.length < targetCount;

  return {
    items: ordered,
    pbqCount: pbqs.length,
    domainCounts: state.domainCounts,
    levelCounts: state.levelCounts,
    reusedCount,
    bankExhausted,
    examVersion
  };
}
