/**
 * Domain-weighted Security+ Honest Readiness computation (SY0-801 or SY0-701) for Sofos.
 * Combines minimum domain coverage across all 5 domains, unassisted attempt
 * weighting, and recency decay so short L1 or hint-assisted streaks cannot claim "On track".
 */

import { domainBreakdown } from './analytics.mjs';
import {
  DOMAIN_WEIGHTS_701,
  DOMAIN_WEIGHTS_801,
  getDomainWeights,
  isItemEligibleForExamVersion,
  normalizeExamVersion,
} from './app-state.mjs';

export const READINESS_WEIGHTS = { ...DOMAIN_WEIGHTS_801 };
export const READINESS_WEIGHTS_701 = { ...DOMAIN_WEIGHTS_701 };

// Minimum unique questions seen per domain for full domain coverage.
export const MIN_DOMAIN_UNIQUE = 10;
// Minimum share of unassisted attempts required for "On track" and "Approaching ready".
export const MIN_UNASSISTED_RATIO = 0.7;
// Minimum Level 2-4 scenario items seen (capped by available L2-L4 bank size) for readiness gates.
export const MIN_HIGHER_LEVEL_SEEN = 10;

// Compute the minimum unique items required for a single domain (proportional to domain size, >= MIN_DOMAIN_UNIQUE).
function domainCoverageTarget(dom) {
  if (dom.totalItems > 0) {
    return Math.min(dom.totalItems, Math.max(MIN_DOMAIN_UNIQUE, Math.round(dom.totalItems * 0.15)));
  }
  return MIN_DOMAIN_UNIQUE;
}

// Build the list of open readiness gates explaining why the learner is not yet "On track".
function buildReadyBlockers({
  domainsCount,
  domainsCovered,
  itemsRemainingForCoverage,
  uncoveredDomains,
  unassistedRatio,
  hasHigherLevelBank,
  uniqueSeen,
  higherLevelSeen,
  minHigherLevel,
  totalStale,
  score,
}) {
  const blockers = [];
  if (domainsCovered < domainsCount) {
    blockers.push(`Cover all ${domainsCount} domains (${domainsCovered}/${domainsCount} covered; ${itemsRemainingForCoverage} more unique questions needed in ${uncoveredDomains.join(', ')})`);
  }
  if (unassistedRatio !== null && unassistedRatio < MIN_UNASSISTED_RATIO) {
    blockers.push(`Answer at least ${Math.round(MIN_UNASSISTED_RATIO * 100)}% of questions without hints (currently ${Math.round(unassistedRatio * 100)}%)`);
  }
  if (hasHigherLevelBank && uniqueSeen > 0 && higherLevelSeen < minHigherLevel) {
    blockers.push(`Practice at least ${minHigherLevel} Level 2–4 scenario questions beyond Level 1 recall (${higherLevelSeen}/${minHigherLevel} seen)`);
  }
  if (totalStale > 0 && score < 80) {
    blockers.push(`Refresh ${totalStale} older ${totalStale === 1 ? 'question' : 'questions'} (>14 days since last seen)`);
  }
  return blockers;
}

// Map numeric readiness score, coverage, and quality gates to an honest status label.
function readinessLabel(score, totalAttempts, uniqueSeen, coverage) {
  if (totalAttempts < 10 || uniqueSeen < 10) {
    return 'Just starting';
  }
  const allCovered = coverage.totalDomains > 0 && coverage.domainsCovered >= coverage.totalDomains;
  const unassistedOk = coverage.unassistedRatio === null || coverage.unassistedRatio >= MIN_UNASSISTED_RATIO;
  const minHigher = Number.isFinite(coverage.minHigherLevel) ? coverage.minHigherLevel : MIN_HIGHER_LEVEL_SEEN;
  const levelOk = !coverage.hasHigherLevelBank || coverage.higherLevelSeen >= minHigher;

  if (score >= 80 && allCovered && unassistedOk && levelOk) {
    return 'On track';
  }
  if (score >= 70 && coverage.domainsCovered >= Math.ceil(coverage.totalDomains * 0.6) && unassistedOk && levelOk) {
    return 'Approaching ready';
  }
  if (score >= 45 || (coverage.rawAccuracy !== null && coverage.rawAccuracy >= 0.7 && !allCovered)) {
    return 'Building foundation';
  }
  return 'Needs focus';
}

// Compute coverage ratio and coverage-weighted readiness for one domain record.
function scoreDomainReadiness(dom, fallbackWeights = READINESS_WEIGHTS) {
  const weight = dom.weight > 0 ? dom.weight : (fallbackWeights[dom.id] || 0);
  const minUnique = domainCoverageTarget(dom);
  const covRatio = minUnique > 0 ? Math.min(1, dom.uniqueSeen / minUnique) : 1;
  const effPct = dom.attempts > 0 ? (dom.effectiveScoreBp / 100) : 0;
  const domReadiness = effPct * covRatio;
  dom.readinessPct = Math.max(0, Math.min(100, Math.round(domReadiness)));
  dom.coverageTarget = minUnique;
  dom.coverageRatio = covRatio;
  dom.coveragePct = Math.round(covRatio * 100);
  dom.isCovered = dom.uniqueSeen >= minUnique;
  return { weight, domReadiness, remaining: dom.isCovered ? 0 : Math.max(0, minUnique - dom.uniqueSeen) };
}

/**
 * Compute honest domain-weighted readiness score (0..100) from local stats.
 * @param {object} stats Local stats map keyed by item ID.
 * @param {object} manifest Public manifest with domains and items index.
 * @param {object} [opts] Optional { nowMs, examVersion } options.
 * @returns {object} Readiness summary with score, label, totalAttempts, uniqueSeen, totalItems,
 *   accuracy (0..1 or null), coverage metrics, targets/fallback, domains, and examVersion.
 */
export function computeReadiness(stats = {}, manifest = {}, opts = {}) {
  const examVersion = normalizeExamVersion(opts?.examVersion);
  const fallbackWeights = getDomainWeights(examVersion);
  const domains = domainBreakdown(stats, manifest, opts);
  let weightedSum = 0, weightTotal = 0, totalAttempts = 0, totalUnassisted = 0, totalAssisted = 0;
  let totalStale = 0, higherLevelSeen = 0, domainsCovered = 0, itemsRemainingForCoverage = 0;
  const uncoveredDomains = [];

  for (const dom of domains) {
    const res = scoreDomainReadiness(dom, fallbackWeights);
    if (dom.isCovered) domainsCovered += 1;
    else { itemsRemainingForCoverage += res.remaining; uncoveredDomains.push(dom.code); }
    weightedSum += res.weight * res.domReadiness;
    weightTotal += res.weight;
    totalAttempts += dom.attempts;
    totalUnassisted += dom.unassistedAttempts || 0;
    totalAssisted += dom.assistedAttempts || 0;
    totalStale += dom.staleItems || 0;
    higherLevelSeen += dom.higherLevelSeen || 0;
  }

  const score = weightTotal > 0 ? Math.max(0, Math.min(100, Math.round(weightedSum / weightTotal))) : 0;
  const uniqueSeen = domains.reduce((sum, d) => sum + d.uniqueSeen, 0);
  const totalItems = domains.reduce((sum, d) => sum + d.totalItems, 0);
  const scoreSumBp = domains.reduce((sum, d) => sum + d.scoreSumBp, 0);
  const rawAccuracy = totalAttempts > 0 ? scoreSumBp / totalAttempts / 10000 : null;
  const trackedAttempts = totalUnassisted + totalAssisted;
  const unassistedRatio = trackedAttempts > 0 ? totalUnassisted / trackedAttempts : (totalAttempts > 0 ? 1 : null);
  const higherLevelBankCount = Object.values(manifest?.items || {})
    .filter((m) => isItemEligibleForExamVersion(m, examVersion) && Number(m?.level) >= 2).length;
  const hasHigherLevelBank = higherLevelBankCount > 0;
  const minHigherLevel = Math.min(MIN_HIGHER_LEVEL_SEEN, higherLevelBankCount);
  const readyBlockers = buildReadyBlockers({
    domainsCount: domains.length, domainsCovered, itemsRemainingForCoverage, uncoveredDomains,
    unassistedRatio, hasHigherLevelBank, uniqueSeen, higherLevelSeen, minHigherLevel, totalStale, score,
  });
  const coverage = {
    domainsCovered, totalDomains: domains.length, minPerDomain: MIN_DOMAIN_UNIQUE,
    itemsRemainingForCoverage, uncoveredDomains, unassistedRatio, staleItems: totalStale,
    higherLevelSeen, minHigherLevel, higherLevelBankCount, hasHigherLevelBank, rawAccuracy, readyBlockers,
  };
  return {
    score,
    label: readinessLabel(score, totalAttempts, uniqueSeen, coverage),
    examVersion,
    totalAttempts,
    uniqueSeen,
    totalItems,
    accuracy: rawAccuracy,
    coverage,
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
