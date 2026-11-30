/**
 * Two-tier offline Service Worker for Sofos (`sofos-assets-1` core precache and
 * `sofos-release-1` on-demand shards) with flat-path safety and prefetch progress broadcasts.
 */

const ASSETS = 'sofos-assets-1';
const RELEASE = 'sofos-release-1';
const FLAT_NAME_RE = /^[\w.-]+$/;
const SHARD_RE = /^(?:bank-[LT]-D[1-5]|glossary|scholar-D[1-5])\.json$/;
const CORE_PRECACHE = ['./', './index.html', './styles.css', './manifest.json', './sofos-emblem-full.svg'];
const DEFAULT_SHARDS = [
  'bank-L-D1.json', 'bank-L-D2.json', 'bank-L-D3.json', 'bank-L-D4.json', 'bank-L-D5.json',
  'bank-T-D1.json', 'bank-T-D2.json', 'bank-T-D3.json', 'bank-T-D4.json', 'bank-T-D5.json',
  'glossary.json',
  'scholar-D1.json', 'scholar-D2.json', 'scholar-D3.json', 'scholar-D4.json', 'scholar-D5.json',
];

/** Validate that a filename is a safe flat root name without traversal segments. */
function isFlatName(name) {
  return typeof name === 'string'
    && FLAT_NAME_RE.test(name)
    && name !== '.'
    && name !== '..'
    && !name.includes('..');
}

/** Return the flat filename relative to the worker scope, or null if unsafe or nested. */
function extractFlatName(requestUrl, scopeUrl) {
  let parsed;
  let scope;
  try {
    parsed = new URL(requestUrl);
    scope = new URL(scopeUrl);
  } catch {
    return null;
  }
  if (parsed.origin !== scope.origin || !parsed.pathname.startsWith(scope.pathname)) {
    return null;
  }
  const rel = parsed.pathname.slice(scope.pathname.length);
  if (rel === '') return '';
  if (!isFlatName(rel)) return null;
  return rel;
}

/** Check whether a flat filename is an on-demand data shard stored in `sofos-release-1`. */
function isOnDemandShard(name) {
  return SHARD_RE.test(name);
}

/** Broadcast a JSON message object to all controlled window clients. */
async function broadcastClients(payload) {
  const list = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
  for (const client of list) {
    try {
      client.postMessage(payload);
    } catch {
      // Ignore disconnected clients.
    }
  }
}

/** Collect all flat shard filenames listed in `manifest.json`, falling back to defaults. */
async function resolveShardList(explicitFiles) {
  if (Array.isArray(explicitFiles) && explicitFiles.length > 0) {
    return explicitFiles.filter((f) => isFlatName(f));
  }
  try {
    const scope = self.registration.scope;
    const resp = await fetch(new URL('manifest.json', scope).href, { cache: 'no-cache' });
    if (resp && resp.ok) {
      const manifest = await resp.json();
      const shards = manifest?.shards || {};
      const collected = [];
      for (const group of [shards.learning, shards.test, shards.scholar]) {
        if (group && typeof group === 'object') collected.push(...Object.values(group));
      }
      if (typeof shards.glossary === 'string') collected.push(shards.glossary);
      const valid = [...new Set(collected)].filter((f) => isFlatName(f));
      if (valid.length > 0) return valid;
    }
  } catch {
    // Fall back to default shard filenames when manifest is unreachable.
  }
  return DEFAULT_SHARDS;
}

/** Download all on-demand shards into `sofos-release-1` and broadcast progress updates. */
async function prefetchAllShards(explicitFiles) {
  const files = await resolveShardList(explicitFiles);
  const cache = await caches.open(RELEASE);
  const scope = self.registration.scope;
  let done = 0;
  let failed = 0;
  for (const name of files) {
    try {
      const targetUrl = new URL(name, scope).href;
      const resp = await fetch(targetUrl, { cache: 'no-cache' });
      if (resp && resp.ok) await cache.put(targetUrl, resp.clone());
      else failed += 1;
    } catch {
      failed += 1;
    }
    done += 1;
    await broadcastClients({ type: 'prefetch-progress', done, total: files.length, current: name, failed });
  }
  await broadcastClients({ type: 'prefetch-complete', done, total: files.length, failed });
}

/** Handle navigation requests with network-first fallback to cached `index.html`. */
async function handleNavigation(request) {
  const cache = await caches.open(ASSETS);
  try {
    const resp = await fetch(request, { cache: 'no-cache' });
    if (resp && resp.ok) await cache.put(new URL('index.html', self.registration.scope).href, resp.clone());
    return resp;
  } catch (err) {
    const cached = await cache.match(new URL('index.html', self.registration.scope).href);
    if (cached) return cached;
    throw err;
  }
}

/** Handle flat static assets and on-demand shards across the two-tier caches. */
async function handleAsset(request, name) {
  const cacheName = isOnDemandShard(name) ? RELEASE : ASSETS;
  const cache = await caches.open(cacheName);
  if (name === 'manifest.json') {
    try {
      const fresh = await fetch(request, { cache: 'no-cache' });
      if (fresh && fresh.ok) await cache.put(request, fresh.clone());
      return fresh;
    } catch (err) {
      const fallback = await cache.match(request);
      if (fallback) return fallback;
      throw err;
    }
  }
  const hit = await cache.match(request);
  if (hit) return hit;
  const resp = await fetch(request);
  if (resp && resp.ok) await cache.put(request, resp.clone());
  return resp;
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(ASSETS);
    const scope = self.registration.scope;
    await Promise.allSettled(
      CORE_PRECACHE.map(async (rel) => {
        const url = new URL(rel, scope).href;
        const resp = await fetch(url, { cache: 'no-cache' });
        if (resp && resp.ok) await cache.put(url, resp);
      }),
    );
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.allSettled(
      names
        .filter((n) => n.startsWith('sofos-') && n !== ASSETS && n !== RELEASE)
        .map((n) => caches.delete(n)),
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const scope = self.registration.scope;
  const name = extractFlatName(req.url, scope);
  if (name === null) return;
  if (name === 'sw.js' || name === 'refresh.html') return;
  if (req.mode === 'navigate' && (name === '' || name === 'index.html')) {
    event.respondWith(handleNavigation(req));
    return;
  }
  if (name !== '' && name !== 'index.html') {
    event.respondWith(handleAsset(req, name));
  }
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'activate') {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (data.type === 'prefetch-all') {
    event.waitUntil(prefetchAllShards(data.files));
  }
});
