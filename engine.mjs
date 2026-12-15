/**
 * Core scoring, progressive D17 hint computation, and D16 quiz pool builder
 * for Sofos. Supports all 5 Security+ item formats (single, choose-n, order,
 * match, place) and SY0-801 / SY0-701 exam-version domain weighting.
 */

import { getDomainWeights, isItemEligibleForExamVersion } from './app-state.mjs';

const VALID_SINGLE_PICKS = new Set(['A', 'B', 'C', 'D']);

// Normalize a single-choice key that may be ["A"] or "A".
function normalizeSingleKey(key) {
  if (Array.isArray(key)) {
    return key.length ? String(key[0]).trim() : '';
  }
  return key ? String(key).trim() : '';
}

// Score a single-choice item and return canonical pick (A..D or null).
function scoreSingle(item, response) {
  const expected = normalizeSingleKey(item.key);
  const raw = Array.isArray(response) ? response[0] : (response?.choice ?? response);
  const chosen = raw ? String(raw).trim() : null;
  const pick = chosen && VALID_SINGLE_PICKS.has(chosen) ? chosen : null;
  const correct = Boolean(chosen && chosen === expected);
  const score = correct ? 1 : 0;
  return {
    score,
    scoreBp: correct ? 10000 : 0,
    correct,
    partial: false,
    partResults: chosen ? { [chosen]: correct } : {},
    pick,
    missMask: 0
  };
}

// Score a choose-n multi-select item with fractional partial credit and 6-bit missMask.
function scoreChooseN(item, response) {
  const keyList = Array.isArray(item.key) ? item.key.map(String) : [];
  const keySet = new Set(keyList);
  const rawArr = Array.isArray(response) ? response : (response ? Array.from(response) : []);
  const selected = Array.from(new Set(rawArr.map(String)));
  const selectedSet = new Set(selected);
  let hits = 0;
  let missMask = 0;
  const partResults = {};
  keyList.forEach((id, idx) => {
    const ok = selectedSet.has(id);
    partResults[id] = ok;
    if (ok) {
      hits += 1;
    } else if (idx < 6) {
      missMask |= (1 << idx);
    }
  });
  const required = Number(item.n) || keyList.length;
  const over = Math.max(0, selected.length - required);
  const effective = Math.max(0, hits - over);
  const score = keyList.length ? effective / keyList.length : 0;
  const scoreBp = Math.round(score * 10000);
  return {
    score,
    scoreBp,
    correct: scoreBp === 10000,
    partial: scoreBp > 0 && scoreBp < 10000,
    partResults,
    pick: null,
    missMask: missMask & 63
  };
}

// Score an order PBQ by comparing each step position against item.key.
function scoreOrder(item, response) {
  const keyList = Array.isArray(item.key) ? item.key.map(String) : [];
  const arr = Array.isArray(response) ? response.map(String) : [];
  let hits = 0;
  let missMask = 0;
  const partResults = {};
  keyList.forEach((expectedId, idx) => {
    const chosen = arr[idx] ?? '';
    const ok = chosen === expectedId;
    partResults[expectedId] = { correct: ok, expected: expectedId, chosen };
    if (ok) {
      hits += 1;
    } else if (idx < 6) {
      missMask |= (1 << idx);
    }
  });
  const score = keyList.length ? hits / keyList.length : 0;
  const scoreBp = Math.round(score * 10000);
  return {
    score,
    scoreBp,
    correct: scoreBp === 10000,
    partial: scoreBp > 0 && scoreBp < 10000,
    partResults,
    pick: null,
    missMask: missMask & 63
  };
}

// Score a match or place PBQ by comparing each slot/left mapping against item.key.
function scoreMappingPbq(item, response) {
  const keyMap = item.key && typeof item.key === 'object' ? item.key : {};
  const orderedIds = item.format === 'match'
    ? (item.left || []).map((x) => x.id)
    : (item.slots || []).map((x) => x.id);
  const partIds = orderedIds.length ? orderedIds : Object.keys(keyMap);
  const respObj = response && typeof response === 'object' ? response : {};
  let hits = 0;
  let missMask = 0;
  const partResults = {};
  partIds.forEach((partId, idx) => {
    const expected = keyMap[partId] !== undefined && keyMap[partId] !== null ? String(keyMap[partId]) : '';
    const chosen = respObj[partId] !== undefined && respObj[partId] !== null ? String(respObj[partId]) : '';
    const ok = Boolean(expected && chosen && chosen === expected);
    partResults[partId] = { correct: ok, expected, chosen };
    if (ok) {
      hits += 1;
    } else if (idx < 6) {
      missMask |= (1 << idx);
    }
  });
  const score = partIds.length ? hits / partIds.length : 0;
  const scoreBp = Math.round(score * 10000);
  return {
    score,
    scoreBp,
    correct: scoreBp === 10000,
    partial: scoreBp > 0 && scoreBp < 10000,
    partResults,
    pick: null,
    missMask: missMask & 63
  };
}

/**
 * Score any of the 5 Sofos item formats (single, choose-n, order, match, place).
 * @param {object} item Public item object.
 * @param {*} response Canonical user response.
 * @returns {object} Scoring result with score, scoreBp, correct, partial, partResults, pick, missMask.
 */
export function scoreItem(item, response) {
  const format = item?.format || 'single';
  if (format === 'single') {
    return scoreSingle(item, response);
  }
  if (format === 'choose-n') {
    return scoreChooseN(item, response);
  }
  if (format === 'order') {
    return scoreOrder(item, response);
  }
  if (format === 'match' || format === 'place') {
    return scoreMappingPbq(item, response);
  }
  return { score: 0, scoreBp: 0, correct: false, partial: false, partResults: {}, pick: null, missMask: 1 };
}

const INSTRUCTION_UPPER = new Set([
  'TWO', 'THREE', 'FOUR', 'NOT', 'ALL', 'BEST', 'FIRST', 'MOST', 'LEAST', 'EXCEPT', 'SELECT',
]);

/**
 * Return curated verbatim in-stem deciding clues for Hint step 1 / Assisted Terms.
 * Prefers `item.stem_clues`, falling back only to stem-matched `item.key_terms` (never ALL-CAPS scraping).
 * @param {object} item Public item object.
 * @returns {Array<string>} Ordered list of non-empty verbatim stem clues.
 */
export function extractStemClues(item) {
  const stem = String(item?.stem || '');
  const stemLower = stem.toLowerCase();
  if (Array.isArray(item?.stem_clues) && item.stem_clues.length > 0) {
    const valid = item.stem_clues
      .map((c) => String(c || '').trim())
      .filter((c) => c.length >= 2 && stemLower.includes(c.toLowerCase()));
    if (valid.length > 0) return valid.slice(0, 4);
  }
  if (Array.isArray(item?.key_terms) && item.key_terms.length > 0) {
    const matched = item.key_terms
      .map((t) => String(t || '').trim())
      .filter((t) => t.length >= 2 && !INSTRUCTION_UPPER.has(t) && stemLower.includes(t.toLowerCase()));
    if (matched.length > 0) return matched.slice(0, 4);
  }
  return [];
}

// Extract key terms for Hint step 1: prefer curated in-stem clues, else clean item.key_terms.
function extractKeyTerms(item) {
  const clues = extractStemClues(item);
  if (clues.length > 0) return clues;
  if (Array.isArray(item?.key_terms) && item.key_terms.length > 0) {
    return item.key_terms
      .map((t) => String(t || '').trim())
      .filter((t) => t.length >= 2 && !INSTRUCTION_UPPER.has(t))
      .slice(0, 5);
  }
  return [];
}

// Return wrong answer IDs for single and choose-n items.
function getDistractorIds(item) {
  const keySet = new Set(Array.isArray(item.key) ? item.key.map(String) : [String(item.key || '')]);
  return (item.answers || []).map((a) => String(a.id)).filter((id) => !keySet.has(id));
}

// Build partial PBQ reveal object for Hint steps 2 and 3.
function buildPbqPartialHint(item, count) {
  if (item.format === 'order') {
    const key = Array.isArray(item.key) ? item.key : [];
    const stepMap = new Map((item.steps || []).map((s) => [String(s.id), s.text || String(s.id)]));
    const cap = Math.min(count, Math.max(1, key.length - 1));
    const revealedOrder = key.slice(0, cap);
    const labels = revealedOrder.map((id) => stepMap.get(String(id)) || String(id));
    return {
      revealedParts: Object.fromEntries(revealedOrder.map((id, i) => [i, id])),
      text: `Place first in sequence: ${labels.join(' -> ')}.`
    };
  }
  const keyMap = item.key && typeof item.key === 'object' ? item.key : {};
  const leftList = item.format === 'match' ? (item.left || []) : (item.slots || []);
  const rightList = item.format === 'match' ? (item.right || []) : (item.tokens || []);
  const leftMap = new Map(leftList.map((x) => [String(x.id), x.text || String(x.id)]));
  const rightMap = new Map(rightList.map((x) => [String(x.id), x.text || String(x.id)]));
  const entries = Object.entries(keyMap);
  const cap = Math.min(count, Math.max(1, entries.length - 1));
  const slice = entries.slice(0, cap);
  const pairs = slice.map(([k, v]) => `${leftMap.get(String(k)) || k} -> ${rightMap.get(String(v)) || v}`).join('; ');
  return {
    revealedParts: Object.fromEntries(slice),
    text: `Confirmed mapping: ${pairs}.`
  };
}

/**
 * Compute D17 progressive Hint content for steps 1..4 (no auto-timer).
 * Step 1: key terms; Step 2: eliminate 1 wrong (or 1 PBQ part);
 * Step 3: eliminate 2nd wrong (or 2 PBQ parts); Step 4: reveal answer.
 * @param {object} item Public item object.
 * @param {number} step Hint step (1..4).
 * @returns {object} Hint descriptor for UI rendering.
 */
export function computeHint(item, step) {
  const clamped = Math.max(1, Math.min(4, Number(step) || 1));
  const format = item?.format || 'single';
  const isMc = format === 'single' || format === 'choose-n';
  if (clamped === 1) {
    const terms = extractKeyTerms(item);
    return {
      step: 1,
      kind: 'terms',
      label: 'Key terms',
      terms,
      text: `Key terms: ${terms.join(', ')}`,
      eliminatedIds: [],
      revealedParts: null,
      revealed: null
    };
  }
  if (clamped === 4) {
    const distractors = isMc ? getDistractorIds(item) : [];
    return {
      step: 4,
      kind: 'reveal',
      label: 'Reveal answer',
      terms: extractKeyTerms(item),
      text: 'Answer revealed.',
      eliminatedIds: distractors,
      revealedParts: isMc ? null : item.key,
      revealed: item.key
    };
  }
  if (isMc) {
    const distractors = getDistractorIds(item);
    const eliminateCount = clamped === 2 ? 1 : 2;
    const eliminatedIds = distractors.slice(0, Math.min(eliminateCount, distractors.length));
    const verb = eliminatedIds.length === 1 ? '1 wrong option' : `${eliminatedIds.length} wrong options`;
    return {
      step: clamped,
      kind: 'eliminate',
      label: `Eliminate ${eliminatedIds.length}`,
      terms: extractKeyTerms(item),
      text: eliminatedIds.length ? `Removed ${verb}.` : 'Review the stem carefully.',
      eliminatedIds,
      revealedParts: null,
      revealed: null
    };
  }
  const pbqHint = buildPbqPartialHint(item, clamped === 2 ? 1 : 2);
  return {
    step: clamped,
    kind: 'pbq-partial',
    label: clamped === 2 ? 'Hint 1 part' : 'Hint 2 parts',
    terms: extractKeyTerms(item),
    text: pbqHint.text,
    eliminatedIds: [],
    revealedParts: pbqHint.revealedParts,
    revealed: null
  };
}

/**
 * Derive an automatic [minLevel, maxLevel] difficulty window from past stats (D16).
 * @param {object} stats Local stats map keyed by item ID.
 * @returns {[number, number]} Inclusive [minLevel, maxLevel] window.
 */
export function computeAutoLevelRange(stats) {
  let attempts = 0;
  let scoreSumBp = 0;
  for (const rec of Object.values(stats || {})) {
    const a = Number(rec?.attempts) || 0;
    attempts += a;
    scoreSumBp += Number(rec?.scoreSumBp) || 0;
  }
  if (attempts < 5) {
    return [1, 3];
  }
  const avgBp = scoreSumBp / attempts;
  if (avgBp < 5500) {
    return [1, 2];
  }
  if (avgBp < 7500) {
    return [2, 3];
  }
  if (avgBp < 8800) {
    return [2, 4];
  }
  return [3, 4];
}

// Compute priority tuple for quiz ordering: unseen -> missed -> low accuracy -> stale.
function itemPriorityScore(item, stats) {
  const rec = stats?.[item.id];
  if (!rec || !rec.attempts) {
    return [0, 0, 0];
  }
  const avgBp = (rec.scoreSumBp || 0) / rec.attempts;
  const lastMissed = rec.lastScoreBp !== undefined && rec.lastScoreBp < 10000 ? 1 : 2;
  return [lastMissed, avgBp, rec.lastSeen ?? rec.lastAt ?? 0];
}

// Shuffle a shallow copy of an array in place (Fisher-Yates).
function shuffleCopy(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Return true when an item format is a PBQ (order, match, or place).
function isPbqFormat(format) {
  return format === 'order' || format === 'match' || format === 'place';
}

// Return true when a stat record indicates the item was missed on its most recent attempt.
function isItemMissed(rec) {
  if (!rec || !rec.attempts) return false;
  if (rec.lastScoreBp !== undefined) return Number(rec.lastScoreBp) < 10000;
  return (Number(rec.scoreSumBp) || 0) / rec.attempts < 10000;
}

// Interleave fresh unseen items with due/missed items (2 unseen : 1 missed cadence)
// while keeping Wave A's shuffleCopy pre-shuffle and rec.lastSeen staleness ordering.
function orderSmartBucket(list, stats) {
  const mixed = shuffleCopy(list);
  const unseen = [];
  const dueMissed = [];
  const seenMastered = [];

  for (const item of mixed) {
    const rec = stats?.[item.id];
    if (!rec || !rec.attempts) {
      unseen.push(item);
    } else if (isItemMissed(rec)) {
      dueMissed.push(item);
    } else {
      seenMastered.push(item);
    }
  }

  dueMissed.sort((a, b) => {
    const ra = stats[a.id];
    const rb = stats[b.id];
    const avgA = (ra.scoreSumBp || 0) / ra.attempts;
    const avgB = (rb.scoreSumBp || 0) / rb.attempts;
    if (avgA !== avgB) return avgA - avgB;
    return (ra.lastSeen ?? ra.lastAt ?? 0) - (rb.lastSeen ?? rb.lastAt ?? 0);
  });

  seenMastered.sort((a, b) => {
    const ra = stats[a.id];
    const rb = stats[b.id];
    const avgA = (ra.scoreSumBp || 0) / ra.attempts;
    const avgB = (rb.scoreSumBp || 0) / rb.attempts;
    if (avgA !== avgB) return avgA - avgB;
    return (ra.lastSeen ?? ra.lastAt ?? 0) - (rb.lastSeen ?? rb.lastAt ?? 0);
  });

  const out = [];
  let u = 0;
  let m = 0;
  while (u < unseen.length && m < dueMissed.length) {
    out.push(unseen[u++]);
    if (u < unseen.length) out.push(unseen[u++]);
    out.push(dueMissed[m++]);
  }
  while (u < unseen.length) out.push(unseen[u++]);
  while (m < dueMissed.length) out.push(dueMissed[m++]);
  for (const item of seenMastered) out.push(item);
  return out;
}

// Interleave per-domain item arrays round-robin across a shuffled domain order.
function interleaveDomainBuckets(activeDoms, selectedByDom, count) {
  if (activeDoms.length === 1) return selectedByDom[activeDoms[0]];
  const out = [];
  const domOrder = shuffleCopy(activeDoms);
  const pos = Object.fromEntries(domOrder.map((d) => [d, 0]));
  while (out.length < count) {
    let progressed = false;
    for (const d of domOrder) {
      if (pos[d] < selectedByDom[d].length) {
        out.push(selectedByDom[d][pos[d]]);
        pos[d] += 1;
        progressed = true;
      }
    }
    if (!progressed) break;
  }
  return out;
}

// Draw up to limit items proportionally across active domains using largest-remainder quotas
// for the selected exam weights, then interleave domains round-robin.
function drawDomainWeighted(buckets, limit, weights = getDomainWeights('801')) {
  const activeDoms = Object.keys(buckets).filter((d) => buckets[d].length > 0);
  if (!activeDoms.length) return [];
  const totalAvail = activeDoms.reduce((s, d) => s + buckets[d].length, 0);
  const target = limit > 0 ? Math.min(limit, totalAvail) : totalAvail;
  const weightSum = activeDoms.reduce((s, d) => s + (weights[d] || 0.2), 0);

  const rawShares = activeDoms.map((d) => {
    const exact = (target * (weights[d] || 0.2)) / weightSum;
    const floor = Math.floor(exact);
    return { d, floor, rem: exact - floor };
  });
  const selectedByDom = {};
  const cursors = {};
  let count = 0;
  for (const { d, floor } of rawShares) {
    const take = Math.min(floor, buckets[d].length);
    selectedByDom[d] = buckets[d].slice(0, take);
    cursors[d] = take;
    count += take;
  }
  const remOrder = rawShares
    .slice()
    .sort((a, b) => (b.rem - a.rem) || ((weights[b.d] || 0) - (weights[a.d] || 0)) || (Number(a.d) - Number(b.d)));
  while (count < target) {
    let added = false;
    for (const { d } of remOrder) {
      if (count >= target) break;
      if (cursors[d] < buckets[d].length) {
        selectedByDom[d].push(buckets[d][cursors[d]]);
        cursors[d] += 1;
        count += 1;
        added = true;
      }
    }
    if (!added) break;
  }
  return interleaveDomainBuckets(activeDoms, selectedByDom, count);
}

/**
 * Build a filtered and prioritized study quiz pool supporting examVersion ('801' | '701'),
 * domain/objective filters, format/PBQ and missed-only filters, poolKind ('weighted' | 'random' | 'smart'),
 * D16 manual [minLevel, maxLevel], and autoLevel from past stats.
 * @param {Array<object>} items Available learning items.
 * @param {object} stats Local stats map.
 * @param {object} config Quiz setup options.
 * @returns {Array<object>} Ordered pool of items.
 */
export function buildQuizPool(items, stats = {}, config = {}) {
  const domains = Array.isArray(config.domains) && config.domains.length ? new Set(config.domains.map(String)) : null;
  const objectives = Array.isArray(config.objectives) && config.objectives.length
    ? new Set(config.objectives.map(String))
    : null;
  const flaggedSet = config.onlyFlagged && Array.isArray(config.flaggedIds) ? new Set(config.flaggedIds) : null;
  const onlyMissed = Boolean(config.onlyMissed);
  const formatFilter = config.onlyPbq ? 'pbq' : String(config.formatFilter || 'all');
  const [minL, maxL] = config.autoLevel
    ? computeAutoLevelRange(stats)
    : [Math.max(1, Number(config.minLevel) || 1), Math.min(4, Number(config.maxLevel) || 4)];
  const lo = Math.min(minL, maxL);
  const hi = Math.max(minL, maxL);

  const base = (items || []).filter((item) => {
    if (!isItemEligibleForExamVersion(item, config.examVersion)) return false;
    if (domains && !domains.has(String(item.domain))) return false;
    if (objectives && !objectives.has(String(item.objective))) return false;
    if (flaggedSet && !flaggedSet.has(item.id)) return false;
    if (onlyMissed && !isItemMissed(stats?.[item.id])) return false;
    if (formatFilter === 'pbq' && !isPbqFormat(item.format)) return false;
    if (formatFilter === 'mc' && isPbqFormat(item.format)) return false;
    if (formatFilter !== 'all' && formatFilter !== 'pbq' && formatFilter !== 'mc' && item.format !== formatFilter) return false;
    return true;
  });

  let filtered = base.filter((item) => {
    const lvl = Number(item.level) || 2;
    return lvl >= lo && lvl <= hi;
  });
  if (!filtered.length && config.allowFallback) filtered = base.slice();

  const limit = Number(config.poolSize) || 0;
  const kind = config.poolKind || '';
  if (kind === 'random') {
    const mixed = shuffleCopy(filtered);
    return limit > 0 ? mixed.slice(0, limit) : mixed;
  }
  if (kind === 'weighted' || kind === 'smart') {
    const buckets = {};
    for (const item of filtered) {
      const d = String(item.domain || '1');
      if (!buckets[d]) buckets[d] = [];
      buckets[d].push(item);
    }
    for (const d of Object.keys(buckets)) {
      buckets[d] = kind === 'weighted' ? shuffleCopy(buckets[d]) : orderSmartBucket(buckets[d], stats);
    }
    return drawDomainWeighted(buckets, limit, getDomainWeights(config.examVersion));
  }
  const byPriority = (a, b) => {
    const pa = itemPriorityScore(a, stats);
    const pb = itemPriorityScore(b, stats);
    return (pa[0] - pb[0]) || (pa[1] - pb[1]) || (pa[2] - pb[2]);
  };
  const sorted = shuffleCopy(filtered).sort(byPriority);
  return limit > 0 ? sorted.slice(0, limit) : sorted;
}
