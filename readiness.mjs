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
 * @returns {object} Readiness summary with score, label, totalAttempts, and domains.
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

  return {
    score,
    label: readinessLabel(score, totalAttempts),
    totalAttempts,
    domains
  };
}
