/**
 * Smart study pool ordering for Sofos Learning Bank sessions.
 * Ranks items by unseen first, then recently missed, lowest accuracy, and staleness.
 */

/** Compute a deterministic priority tuple for a single study item. */
function itemRank(item, stat) {
  if (!stat || !stat.attempts) {
    return { bucket: 0, accuracyBp: 0, lastSeen: 0 };
  }
  const accuracyBp = Math.round((Number(stat.scoreSumBp) || 0) / Math.max(1, stat.attempts));
  const lastScoreBp = Number(stat.lastScoreBp ?? accuracyBp);
  const bucket = lastScoreBp < 10000 ? 1 : (accuracyBp < 8500 ? 2 : 3);
  return { bucket, accuracyBp, lastSeen: Number(stat.lastSeen) || 0 };
}

/** Compare two ranked entries: lower bucket, then lower accuracy, then older lastSeen. */
function compareRanked(a, b) {
  if (a.rank.bucket !== b.rank.bucket) return a.rank.bucket - b.rank.bucket;
  if (a.rank.accuracyBp !== b.rank.accuracyBp) return a.rank.accuracyBp - b.rank.accuracyBp;
  if (a.rank.lastSeen !== b.rank.lastSeen) return a.rank.lastSeen - b.rank.lastSeen;
  return a.tieBreak - b.tieBreak;
}

/** Order candidate items for smart study: unseen -> missed -> lowest accuracy -> stale. */
export function prioritize(items, stats = {}, opts = {}) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const statMap = stats && typeof stats === 'object' ? stats : {};
  const rng = typeof opts.rng === 'function' ? opts.rng : null;
  const limit = Number.isInteger(opts.limit) && opts.limit > 0 ? opts.limit : items.length;
  const ranked = items.map((item, idx) => ({
    item,
    rank: itemRank(item, statMap[item?.id]),
    tieBreak: rng ? rng() : idx,
  }));
  ranked.sort(compareRanked);
  return ranked.slice(0, limit).map((entry) => entry.item);
}
