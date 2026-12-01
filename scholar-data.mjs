/**
 * Scholar guide data loader and cache for Sofos Umbrella Category Guides.
 * Loads domain-sharded scholar-D1.json .. scholar-D5.json files via
 * data-load.mjs and supports filtering by domain, objective, or keyword.
 */

let cachedGuides = null;

// Clear the in-memory Umbrella Scholar guide cache.
export function clearScholarCache() {
  cachedGuides = null;
}

/**
 * Load all Umbrella Scholar guides across Domains 1..5 using the provided shard loader.
 * @param {function(string): Promise<Array<object>>} loadShardFn Shard loader (from data-load.mjs).
 * @returns {Promise<Array<object>>} Combined list of scholar guides.
 */
export async function loadAllScholarGuides(loadShardFn) {
  if (cachedGuides) {
    return cachedGuides;
  }
  const domains = ['1', '2', '3', '4', '5'];
  const shards = await Promise.all(
    domains.map(async (d) => {
      try {
        const res = await loadShardFn(d);
        return Array.isArray(res) ? res : [];
      } catch {
        return [];
      }
    })
  );
  cachedGuides = shards.flat();
  return cachedGuides;
}

// Find a single Umbrella Scholar guide by ID.
export function getGuideById(guides = [], id = '') {
  return (guides || []).find((g) => g.id === id) || null;
}

/**
 * Filter Umbrella Scholar guides by domain ('all' or '1'..'5') and keyword query.
 * @param {Array<object>} guides All loaded guides.
 * @param {object} opts Filter options { domain, query }.
 * @returns {Array<object>} Matching guides.
 */
export function filterScholarGuides(guides = [], opts = {}) {
  const domain = opts.domain || 'all';
  const q = String(opts.query || '').trim().toLowerCase();
  return (guides || []).filter((g) => {
    if (domain !== 'all' && String(g.domain) !== String(domain)) {
      return false;
    }
    if (!q) {
      return true;
    }
    const hay = [
      g.id,
      g.title,
      g.objective,
      g.summary,
      g.how_it_works,
      g.on_the_job,
      g.how_the_exam_asks,
      ...(Array.isArray(g.covers) ? g.covers : []),
      ...(Array.isArray(g.cover_terms) ? g.cover_terms : []),
      ...(Array.isArray(g.key_takeaways) ? g.key_takeaways : [])
    ].join(' ').toLowerCase();
    return hay.includes(q);
  });
}
