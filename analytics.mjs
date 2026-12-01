/**
 * Local learning analytics for Sofos using integer basis-point scores
 * (0..10000), coarse time buckets (0..3), and per-domain breakdowns.
 */

const FALLBACK_DOMAINS = [
  { id: '1', code: 'D1', name: 'General Security Concepts', weight: 0.16 },
  { id: '2', code: 'D2', name: 'Threats, Vulnerabilities, and Mitigations', weight: 0.24 },
  { id: '3', code: 'D3', name: 'Security Architecture', weight: 0.19 },
  { id: '4', code: 'D4', name: 'Security Operations', weight: 0.27 },
  { id: '5', code: 'D5', name: 'Security Program Management and Oversight', weight: 0.14 }
];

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

/**
 * Compute per-domain attempt counts, coverage, and integer basis-point scores.
 * @param {object} stats Local stats map keyed by item ID.
 * @param {object} manifest Public manifest with domains and items index.
 * @returns {Array<object>} Per-domain analytics entries.
 */
export function domainBreakdown(stats = {}, manifest = {}) {
  const domains = getDomainList(manifest);
  const itemIndex = manifest?.items || {};
  const buckets = {};
  for (const d of domains) {
    const id = String(d.id);
    buckets[id] = {
      id,
      code: d.code || `D${id}`,
      name: d.name || `Domain ${id}`,
      weight: Number(d.weight) || 0,
      attempts: 0,
      scoreSumBp: 0,
      uniqueSeen: 0,
      totalItems: Number(d.learningCount || 0) + Number(d.testCount || 0)
    };
  }
  for (const [itemId, rec] of Object.entries(stats || {})) {
    const meta = itemIndex[itemId];
    const domId = meta ? String(meta.domain) : null;
    if (!domId || !buckets[domId]) {
      continue;
    }
    const attempts = Math.max(0, Math.floor(Number(rec?.attempts) || 0));
    if (attempts > 0) {
      buckets[domId].attempts += attempts;
      buckets[domId].scoreSumBp += Math.max(0, Math.round(Number(rec?.scoreSumBp) || 0));
      buckets[domId].uniqueSeen += 1;
    }
  }
  return domains.map((d) => {
    const b = buckets[String(d.id)];
    const scoreBp = b.attempts > 0 ? Math.min(10000, Math.round(b.scoreSumBp / b.attempts)) : 0;
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      weight: b.weight,
      attempts: b.attempts,
      scoreSumBp: b.scoreSumBp,
      uniqueSeen: b.uniqueSeen,
      totalItems: b.totalItems,
      scoreBp,
      accuracyPct: Math.round(scoreBp / 100)
    };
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
