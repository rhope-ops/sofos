/**
 * Local learning analytics for Sofos using integer basis-point scores
 * (0..10000), coarse time buckets (0..3), and per-domain breakdowns.
 */

import {
  getDomainNames,
  getDomainWeights,
  isItemEligibleForExamVersion,
  normalizeExamVersion,
  SY0801_ONLY_OBJECTIVES,
} from './app-state.mjs';

const FALLBACK_DOMAINS = [
  { id: '1', code: 'D1', name: 'General Security Concepts', weight: 0.16 },
  { id: '2', code: 'D2', name: 'Threats, Vulnerabilities, and Attacks', weight: 0.24 },
  { id: '3', code: 'D3', name: 'Security Architecture', weight: 0.19 },
  { id: '4', code: 'D4', name: 'Security Operations', weight: 0.27 },
  { id: '5', code: 'D5', name: 'Security Program Management and Oversight', weight: 0.14 }
];

const MS_PER_DAY = 86400000;
const RECENCY_GRACE_DAYS = 7;
const RECENCY_HALF_LIFE_DAYS = 42;
const RECENCY_FLOOR = 0.5;
const STALE_THRESHOLD_DAYS = 14;
const ASSISTED_CREDIT_WEIGHT = 0.5;

/**
 * Compute a 0.5..1.0 recency decay multiplier for a stat timestamp.
 * Full credit within 7 days; gradual exponential decay over subsequent weeks (floor 0.5).
 * Legacy records without a timestamp return 1.0.
 * @param {number} lastSeen Timestamp in ms (0 or missing for legacy records).
 * @param {number} [nowMs] Reference current time in ms.
 * @returns {number} Multiplier in [0.5, 1.0].
 */
export function recencyFactor(lastSeen, nowMs = Date.now()) {
  const ts = Number(lastSeen);
  if (!Number.isFinite(ts) || ts <= 0) return 1;
  const ageDays = Math.max(0, (nowMs - ts) / MS_PER_DAY);
  if (ageDays <= RECENCY_GRACE_DAYS) return 1;
  const decayed = Math.pow(0.5, (ageDays - RECENCY_GRACE_DAYS) / RECENCY_HALF_LIFE_DAYS);
  return Math.max(RECENCY_FLOOR, Math.min(1, decayed));
}

/**
 * Compute a 0.5..1.0 unassisted weighting multiplier for a stat record.
 * Unassisted attempts earn full credit (1.0); hint-assisted attempts are discounted (0.5).
 * Legacy records lacking assisted/unassisted counters return 1.0.
 * @param {object} rec Per-item stat record.
 * @returns {number} Multiplier in [0.5, 1.0].
 */
export function unassistedFactor(rec) {
  if (!rec || typeof rec !== 'object') return 1;
  const attempts = Math.max(0, Math.floor(Number(rec.attempts) || 0));
  const assisted = Math.max(0, Math.floor(Number(rec.assistedAttempts) || 0));
  const unassisted = Math.max(0, Math.floor(Number(rec.unassistedAttempts) || 0));
  if (attempts === 0 || (assisted === 0 && unassisted === 0)) return 1;
  const totalTracked = Math.max(attempts, assisted + unassisted);
  const assistedShare = Math.min(1, assisted / totalTracked);
  return 1 - (1 - ASSISTED_CREDIT_WEIGHT) * assistedShare;
}

/**
 * Map elapsed item duration in milliseconds to a coarse telemetry bucket:
 * 0 (<15s), 1 (15-45s), 2 (45-90s), 3 (>=90s).
 * @param {number} ms Elapsed duration in milliseconds.
 * @returns {number} Integer bucket 0..3.
 */
export function timeBucket(ms) {
  const val = Number(ms);
  if (!Number.isFinite(val) || val < 15000) {
    return 0;
  }
  if (val < 45000) {
    return 1;
  }
  if (val < 90000) {
    return 2;
  }
  return 3;
}

/**
 * Compute overall integer basis-point score (0..10000) from local stats.
 * @param {object} stats Local stats map keyed by item ID.
 * @returns {number} Integer score in 0..10000.
 */
export function overallScoreBp(stats) {
  let totalAttempts = 0;
  let totalScoreSumBp = 0;
  for (const rec of Object.values(stats || {})) {
    const attempts = Math.max(0, Math.floor(Number(rec?.attempts) || 0));
    const sumBp = Math.max(0, Math.round(Number(rec?.scoreSumBp) || 0));
    if (attempts > 0) {
      totalAttempts += attempts;
      totalScoreSumBp += sumBp;
    }
  }
  if (totalAttempts === 0) {
    return 0;
  }
  return Math.max(0, Math.min(10000, Math.round(totalScoreSumBp / totalAttempts)));
}

// Resolve domain list from manifest or fallback defaults.
function getDomainList(manifest) {
  if (Array.isArray(manifest?.domains) && manifest.domains.length) {
    return manifest.domains;
  }
  return FALLBACK_DOMAINS;
}

// Count eligible manifest items per domain when computing exam-version-scoped totals.
function countEligibleDomainItems(itemIndex, examVersion) {
  const counts = {};
  let foundAny = false;
  for (const meta of Object.values(itemIndex || {})) {
    if (!meta || !isItemEligibleForExamVersion(meta, examVersion)) continue;
    const domId = String(meta.domain || '');
    if (!domId) continue;
    counts[domId] = (counts[domId] || 0) + 1;
    foundAny = true;
  }
  return foundAny ? counts : null;
}

// Accumulate one item's attempt stats into its domain bucket.
function accumulateDomainStat(bucket, meta, rec, nowMs) {
  const attempts = Math.max(0, Math.floor(Number(rec?.attempts) || 0));
  if (attempts <= 0) return;
  const sumBp = Math.max(0, Math.round(Number(rec?.scoreSumBp) || 0));
  const assisted = Math.max(0, Math.floor(Number(rec?.assistedAttempts) || 0));
  const unassisted = Number.isFinite(Number(rec?.unassistedAttempts))
    ? Math.max(0, Math.floor(Number(rec.unassistedAttempts)))
    : Math.max(0, attempts - assisted);
  bucket.attempts += attempts;
  bucket.unassistedAttempts += unassisted;
  bucket.assistedAttempts += assisted;
  bucket.scoreSumBp += sumBp;
  bucket.effectiveSumBp += sumBp * unassistedFactor(rec) * recencyFactor(rec?.lastSeen, nowMs);
  bucket.uniqueSeen += 1;
  if (Number(meta?.level) >= 2) bucket.higherLevelSeen += 1;
  const ts = Number(rec?.lastSeen);
  if (Number.isFinite(ts) && ts > 0 && (nowMs - ts) > STALE_THRESHOLD_DAYS * MS_PER_DAY) {
    bucket.staleItems += 1;
  }
}

/**
 * Compute per-domain attempt counts, coverage, integer basis-point scores,
 * and honest-readiness weighted metrics (unassisted weighting + recency decay).
 * @param {object} stats Local stats map keyed by item ID.
 * @param {object} manifest Public manifest with domains and items index.
 * @param {object} [opts] Optional { nowMs, examVersion } options.
 * @returns {Array<object>} Per-domain analytics entries.
 */
export function domainBreakdown(stats = {}, manifest = {}, opts = {}) {
  const nowMs = Number.isFinite(Number(opts?.nowMs)) ? Number(opts.nowMs) : Date.now();
  const examVersion = normalizeExamVersion(opts?.examVersion);
  const versionWeights = getDomainWeights(examVersion);
  const versionNames = getDomainNames(examVersion);
  const domains = getDomainList(manifest);
  const itemIndex = manifest?.items || {};
  const hasExcluded = Object.values(itemIndex).some((m) => m && !isItemEligibleForExamVersion(m, examVersion));
  const eligibleTotals = hasExcluded ? countEligibleDomainItems(itemIndex, examVersion) : null;
  const buckets = {};
  for (const d of domains) {
    const id = String(d.id);
    const defaultTotal = Number(d.learningCount || 0) + Number(d.testCount || 0);
    buckets[id] = {
      id,
      code: d.code || `D${id}`,
      name: examVersion === '701' ? (versionNames[id] || d.name || `Domain ${id}`) : (d.name || versionNames[id] || `Domain ${id}`),
      weight: examVersion === '701' ? (versionWeights[id] ?? Number(d.weight) ?? 0) : (Number(d.weight) || versionWeights[id] || 0),
      attempts: 0,
      unassistedAttempts: 0,
      assistedAttempts: 0,
      scoreSumBp: 0,
      effectiveSumBp: 0,
      uniqueSeen: 0,
      staleItems: 0,
      higherLevelSeen: 0,
      totalItems: eligibleTotals ? (eligibleTotals[id] ?? defaultTotal) : defaultTotal
    };
  }
  for (const [itemId, rec] of Object.entries(stats || {})) {
    const meta = itemIndex[itemId];
    if (!meta || !isItemEligibleForExamVersion(meta, examVersion)) continue;
    const domId = String(meta.domain);
    if (buckets[domId]) accumulateDomainStat(buckets[domId], meta, rec, nowMs);
  }
  return domains.map((d) => {
    const b = buckets[String(d.id)];
    const scoreBp = b.attempts > 0 ? Math.min(10000, Math.round(b.scoreSumBp / b.attempts)) : 0;
    const effectiveScoreBp = b.attempts > 0 ? Math.min(10000, Math.round(b.effectiveSumBp / b.attempts)) : 0;
    const tracked = b.unassistedAttempts + b.assistedAttempts;
    const unassistedRatio = tracked > 0 ? b.unassistedAttempts / tracked : (b.attempts > 0 ? 1 : null);
    return {
      ...b,
      unassistedRatio,
      scoreBp,
      effectiveScoreBp,
      accuracyPct: Math.round(scoreBp / 100),
      effectivePct: Math.round(effectiveScoreBp / 100)
    };
  });
}

// Create an empty objective analytics entry.
function createObjectiveEntry(code, domain, title) {
  return { code, domain, title, totalItems: 0, learningItems: 0, uniqueSeen: 0, attempts: 0, scoreSumBp: 0, missedCount: 0 };
}

/**
 * Compute per-objective attempt counts, coverage, and accuracy from local stats and manifest.
 * @param {object} stats Local stats map keyed by item ID.
 * @param {object} manifest Public manifest with domains[].objectives and items index.
 * @param {object} [opts] Optional { examVersion } filter.
 * @returns {Array<object>} Ordered per-objective analytics entries.
 */
export function objectiveBreakdown(stats = {}, manifest = {}, opts = {}) {
  const examVersion = normalizeExamVersion(opts?.examVersion);
  const itemIndex = manifest?.items || {};
  const map = new Map();

  for (const dom of getDomainList(manifest)) {
    const domId = String(dom.id);
    for (const obj of (Array.isArray(dom.objectives) ? dom.objectives : [])) {
      const code = String(obj.code || '').trim();
      if (!code || map.has(code) || (examVersion === '701' && SY0801_ONLY_OBJECTIVES.has(code))) continue;
      map.set(code, createObjectiveEntry(code, domId, String(obj.title || `Objective ${code}`)));
    }
  }

  for (const [itemId, meta] of Object.entries(itemIndex)) {
    if (!meta || !isItemEligibleForExamVersion(meta, examVersion)) continue;
    const code = meta?.objective ? String(meta.objective).trim() : '';
    if (!code) continue;
    if (!map.has(code)) map.set(code, createObjectiveEntry(code, String(meta.domain || code.split('.')[0] || '1'), `Objective ${code}`));
    const entry = map.get(code);
    entry.totalItems += 1;
    if (meta.bank !== 'test') entry.learningItems += 1;
    const rec = stats?.[itemId];
    const attempts = Math.max(0, Math.floor(Number(rec?.attempts) || 0));
    if (attempts > 0) {
      entry.uniqueSeen += 1;
      entry.attempts += attempts;
      entry.scoreSumBp += Math.max(0, Math.round(Number(rec?.scoreSumBp) || 0));
      const lastBp = rec?.lastScoreBp !== undefined ? Number(rec.lastScoreBp) : (Number(rec?.scoreSumBp) || 0) / attempts;
      if (lastBp < 10000) entry.missedCount += 1;
    }
  }

  return Array.from(map.values())
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
    .map((e) => {
      const scoreBp = e.attempts > 0 ? Math.min(10000, Math.round(e.scoreSumBp / e.attempts)) : 0;
      return { ...e, scoreBp, accuracyPct: e.attempts > 0 ? Math.round(scoreBp / 100) : null };
    });
}

/**
 * Map a score ratio (0..1) to the CSS class for score figures: muted when there is no score,
 * score-gold above 96 percent, correct-label from 70 percent, incorrect-label below.
 * @param {number|null} ratio Score ratio, or null when nothing was answered.
 * @returns {string} CSS class name.
 */
export const scoreTone = (ratio) => (ratio === null ? 'muted' : ratio > 0.96 ? 'score-gold' : ratio >= 0.7 ? 'correct-label' : 'incorrect-label');

/** Wrap a perfect "100%" figure in the prism `.perfect` span: other text is returned unchanged. */
export const shine = (text) => (text === '100%' ? '<span class="perfect">100%</span>' : text);
