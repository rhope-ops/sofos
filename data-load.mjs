/**
 * Lazy JSON shard loader and in-memory cache for Sofos static data assets.
 * Boots on `manifest.json` and loads flat domain shards, glossary, and scholar guides on demand.
 */

const FLAT_NAME_RE = /^[\w.-]+$/;
const HASH_RE = /^[0-9a-f]{12}$/;
const cache = new Map();
let manifestCache = null;
let releaseFilesCache = null;

/** Read and cache the `#release-files` SHA-256 map embedded in `index.html`, if present. */
export function getReleaseFiles() {
  if (releaseFilesCache) return releaseFilesCache;
  if (typeof globalThis.document === 'undefined') return null;
  const el = globalThis.document.getElementById?.('release-files');
  if (!el || !el.textContent) return null;
  try {
    const parsed = JSON.parse(el.textContent);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      releaseFilesCache = parsed;
      return releaseFilesCache;
    }
  } catch {
    // Ignore malformed inline release-files JSON.
  }
  return null;
}

/** Return `./<safe>?v=<hash>` when `#release-files` has a valid 12-hex hash for the file. */
export function buildAssetUrl(filename, releaseFiles = getReleaseFiles()) {
  const safe = assertFlatFilename(filename);
  const hash = releaseFiles?.[safe];
  if (typeof hash === 'string' && HASH_RE.test(hash)) {
    return `./${safe}?v=${hash}`;
  }
  return `./${safe}`;
}

/** Validate that a shard filename is a safe flat root filename without traversal. */
function assertFlatFilename(name) {
  const clean = String(name || '').trim();
  if (!FLAT_NAME_RE.test(clean) || clean === '.' || clean === '..' || clean.includes('..')) {
    throw new Error(`Unsafe shard filename: ${clean}`);
  }
  return clean;
}

/** Fetch and parse a flat JSON asset relative to the site root with in-memory caching. */
async function fetchCachedJson(filename, fetchImpl = globalThis.fetch, opts = {}) {
  const safe = assertFlatFilename(filename);
  if (cache.has(safe)) return cache.get(safe);
  const fetcher = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch;
  const url = opts.bypassHash ? `./${safe}` : buildAssetUrl(safe);
  // Fetch and parse the flat JSON file once for concurrent callers.
  const pending = (async () => {
    const resp = await fetcher(url);
    if (!resp || !resp.ok) {
      throw new Error(`Failed to load ${safe} (${resp ? resp.status : 'no response'})`);
    }
    return resp.json();
  })();
  cache.set(safe, pending);
  try {
    const data = await pending;
    cache.set(safe, Promise.resolve(data));
    return data;
  } catch (err) {
    cache.delete(safe);
    throw err;
  }
}

/** Load and cache `manifest.json` without fetching any domain item shards. */
export async function loadManifest(opts = {}) {
  if (manifestCache && !opts.force) return manifestCache;
  if (opts.force) cache.delete('manifest.json');
  const data = await fetchCachedJson('manifest.json', opts.fetch, { bypassHash: Boolean(opts.force) });
  manifestCache = data;
  return data;
}

/** Resolve the flat shard filename for a given bank (`learning`|`test`) and domain (`1..5`). */
function resolveBankShardName(bank, domain, manifest) {
  const dom = String(domain);
  const mapped = manifest?.shards?.[bank]?.[dom];
  if (mapped) return assertFlatFilename(mapped);
  const prefix = bank === 'test' ? 'T' : 'L';
  return assertFlatFilename(`bank-${prefix}-D${dom}.json`);
}

/** Lazy-load one domain bank shard (`bank-L-D1..5.json` or `bank-T-D1..5.json`). */
export async function loadBankShard(bank, domain, opts = {}) {
  const normalizedBank = bank === 'test' ? 'test' : 'learning';
  const manifest = opts.manifest || manifestCache;
  const filename = resolveBankShardName(normalizedBank, domain, manifest);
  const items = await fetchCachedJson(filename, opts.fetch);
  return Array.isArray(items) ? items : [];
}

/** Load and flatten all 5 domain shards for a bank (`learning` or `test`). */
export async function loadAllBankShards(bank, opts = {}) {
  const domains = ['1', '2', '3', '4', '5'];
  const shards = await Promise.all(domains.map((d) => loadBankShard(bank, d, opts)));
  return shards.flat();
}

/** Lazy-load the flat `glossary.json` dataset. */
export async function loadGlossary(opts = {}) {
  const manifest = opts.manifest || manifestCache;
  const filename = assertFlatFilename(manifest?.shards?.glossary || 'glossary.json');
  const entries = await fetchCachedJson(filename, opts.fetch);
  return Array.isArray(entries) ? entries : [];
}

/** Lazy-load one Umbrella Scholar domain shard (`scholar-D1..5.json`). */
export async function loadScholarShard(domain, opts = {}) {
  const dom = String(domain);
  const manifest = opts.manifest || manifestCache;
  const filename = assertFlatFilename(manifest?.shards?.scholar?.[dom] || `scholar-D${dom}.json`);
  const guides = await fetchCachedJson(filename, opts.fetch);
  return Array.isArray(guides) ? guides : [];
}

/** Clear all in-memory cached manifest and shard promises. */
export function clearCache() {
  cache.clear();
  manifestCache = null;
  releaseFilesCache = null;
}
