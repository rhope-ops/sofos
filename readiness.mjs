/**
 * Domain-weighted SY0-801 readiness computation (16/24/19/27/14%) for Sofos.
 * Aggregates local domain accuracy into a 0..100 readiness indicator and label.
 */

import { domainBreakdown } from './analytics.mjs';

export const READINESS_WEIGHTS = {
  '1': 0.16,
  '2': 0.24,
  '3': 0.19,
  '4': 0.27,
  '5': 0.14
};

// Map numeric readiness score and attempt volume to a concise status label.
function readinessLabel(score, totalAttempts) {
  if (totalAttempts < 10) {
    return 'Just starting';
  }
  if (score >= 80) {
    return 'Exam ready';
  }
  if (score >= 70) {
    return 'Approaching ready';
  }
  if (score >= 50) {
    return 'Building foundation';
  }
  return 'Needs focus';
}

/**
 * Compute domain-weighted SY0-801 readiness score (0..100) from local stats.
 * @param {object} stats Local stats map keyed by item ID.
 * @param {object} manifest Public manifest with domains and items index.
 * @returns {object} Readiness summary with score, label, totalAttempts, uniqueSeen, totalItems, accuracy
 *   (0..1 or null), targets and fallback (see readinessTargets), and domains.
 */
export function computeReadiness(stats = {}, manifest = {}) {
  const domains = domainBreakdown(stats, manifest);
  let weightedSum = 0;
  let weightTotal = 0;
  let totalAttempts = 0;

  for (const dom of domains) {
    const w = dom.weight > 0 ? dom.weight : (READINESS_WEIGHTS[dom.id] || 0);
    const pct = dom.attempts > 0 ? (dom.scoreBp / 100) : 0;
    weightedSum += w * pct;
    weightTotal += w;
    totalAttempts += dom.attempts;
  }

  const score = weightTotal > 0
    ? Math.max(0, Math.min(100, Math.round(weightedSum / weightTotal)))
    : 0;
  const uniqueSeen = domains.reduce((sum, d) => sum + d.uniqueSeen, 0);
  const totalItems = domains.reduce((sum, d) => sum + d.totalItems, 0);
  const scoreSumBp = domains.reduce((sum, d) => sum + d.scoreSumBp, 0);

  return {
    score,
    label: readinessLabel(score, totalAttempts),
    totalAttempts,
    uniqueSeen,
    totalItems,
    accuracy: totalAttempts > 0 ? scoreSumBp / totalAttempts / 10000 : null,
    ...readinessTargets(domains),
    domains
  };
}

// Answers a domain needs before its accuracy can call it weak or colour its figure.
export const MIN_ATTEMPTS = 3;
// Accuracy under this share marks a domain weak.
export const WEAK_RATIO = 0.7;
// Domains the "Lowest" line names when no domain is weak or new.
const FALLBACK_DOMAINS = 2;

/**
 * Pick the domains to study next, with the reference readiness rule: weak domains (under WEAK_RATIO after
 * MIN_ATTEMPTS answers, or answered with no credit) lowest first, then new (never answered) domains;
 * when there are none, the FALLBACK_DOMAINS lowest answered domains stand in.
 * @param {Array<object>} domains Entries of domainBreakdown().
 * @returns {{targets: Array<object>, fallback: boolean}} Domains to name, and whether they are the fallback.
 */
export function readinessTargets(domains) {
  const ratio = (d) => d.scoreSumBp / d.attempts / 10000;
  const byRatio = (a, b) => ratio(a) - ratio(b) || Number(a.id) - Number(b.id);
  const weak = domains.filter((d) => d.attempts > 0 && ((d.attempts >= MIN_ATTEMPTS && ratio(d) < WEAK_RATIO) || d.scoreSumBp === 0)).sort(byRatio);
  const fresh = domains.filter((d) => d.attempts === 0 && d.totalItems > 0);
  if (weak.length || fresh.length) return { targets: [...weak, ...fresh], fallback: false };
  return { targets: domains.filter((d) => d.attempts > 0).sort(byRatio).slice(0, FALLBACK_DOMAINS), fallback: true };
}
