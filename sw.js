/**
 * Two-tier offline Service Worker for Sofos (`sofos-assets-1` core/hashed assets and
 * `sofos-release-1` on-demand shards & build metadata) with `#release-files` SHA-256
 * verification, monotonic `<meta name="sofos-build">` floor, flat-path safety, and
 * full Offline Pack prefetch progress broadcasts.
 */

const ASSETS = 'sofos-assets-1';
const RELEASE = 'sofos-release-1';
const FLAT_NAME_RE = /^[\w.-]+$/;
const HASH_RE = /^[0-9a-f]{12}$/;
const SHARD_RE = /^(?:bank-[LT]-D[1-5]|glossary|scholar-D[1-5])\.json$/;
const FONT_ASSETS = [
  'font-body-400.woff2',
  'font-body-500.woff2',
  'font-body-600.woff2',
  'font-body-700.woff2',
  'font-body-italic-400.woff2',
  'font-display-500.woff2',
  'font-display-600.woff2',
  'font-display-700.woff2',
  'font-display-italic-500.woff2',
];
const PWA_ASSETS = [
  'manifest.webmanifest',
  'favicon.svg',
  'favicon.ico',
  'icon-192.png',
  'icon-512.png',
  'icon-512-maskable.png',
  'apple-touch-icon.png',
  'sofos-emblem-full.svg',
  'epsilon-usaf.svg',
  'epsilon-usaf-light.svg',
];
const CORE_PRECACHE = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './manifest.webmanifest',
  './favicon.svg',
  './icon-192.png',
  './icon-512.png',
  './sofos-emblem-full.svg',
  './epsilon-usaf.svg',
  './epsilon-usaf-light.svg',
  ...FONT_ASSETS.map((f) => `./${f}`),
];
const DEFAULT_SHARDS = [
  'bank-L-D1.json', 'bank-L-D2.json', 'bank-L-D3.json', 'bank-L-D4.json', 'bank-L-D5.json',
  'bank-T-D1.json', 'bank-T-D2.json', 'bank-T-D3.json', 'bank-T-D4.json', 'bank-T-D5.json',
  'glossary.json',
  'scholar-D1.json', 'scholar-D2.json', 'scholar-D3.json', 'scholar-D4.json', 'scholar-D5.json',
];

let seenFloor = 0;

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

/** Extract the monotonic build number from `<meta name="sofos-build" content="N">`. */
function buildNumber(html) {
  if (typeof html !== 'string') return 0;
  const m = html.match(/<meta\s+name="sofos-build"\s+content="(\d{1,15})"/i);
  return m ? Number(m[1]) : 0;
}

/** Validate a `#release-files` JSON map `{ [flatName]: 12-hex-hash }`. */
function validFiles(files) {
  if (!files || typeof files !== 'object' || Array.isArray(files) || !files['app.mjs']) return false;
  return Object.entries(files).every(([name, hash]) => isFlatName(name) && typeof hash === 'string' && HASH_RE.test(hash));
}

/** Parse `#release-files` from an `index.html` document string; returns null if missing or invalid. */
function listedFiles(html) {
  if (typeof html !== 'string') return null;
  const found = html.match(/<script\s+type="application\/json"\s+id="release-files">([\s\S]*?)<\/script>/i);
  if (!found) return null;
  try {
    const files = JSON.parse(found[1]);
    return validFiles(files) ? files : null;
  } catch {
    return null;
  }
}

/** Compute lower-case SHA-256 hex digest of an ArrayBuffer, or null when WebCrypto is unavailable. */
async function sha256Hex(buffer) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function') return null;
  const hashBuf = await subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(hashBuf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Read the stored monotonic build floor from `sofos-release-1`. */
async function readFloor() {
  let stored = 0;
  try {
    const cache = await caches.open(RELEASE);
    const hit = await cache.match(new URL('__sofos_floor__', self.registration.scope).href);
    if (hit && typeof hit.json === 'function') {
      const data = await hit.json();
      const val = Number(data?.build || 0);
      if (Number.isFinite(val)) stored = val;
    }
  } catch {
    // Ignore storage read errors.
  }
  return Math.max(seenFloor, stored);
}

/** Raise the monotonic build floor in memory and in `sofos-release-1`. */
async function raiseFloor(build) {
  if (!Number.isFinite(build) || build <= 0) return;
  seenFloor = Math.max(seenFloor, build);
  if (typeof Response === 'undefined') return;
  try {
    const current = await readFloor();
    if (seenFloor >= current) {
      const cache = await caches.open(RELEASE);
      await cache.put(
        new URL('__sofos_floor__', self.registration.scope).href,
        new Response(JSON.stringify({ build: seenFloor }), { headers: { 'content-type': 'application/json' } }),
      );
    }
  } catch {
    // Keep in-memory floor even if storage fails.
  }
}

/** Read cached `#release-files` map from `sofos-release-1`, or null if absent. */
async function readReleaseFiles() {
  try {
    const cache = await caches.open(RELEASE);
    const hit = await cache.match(new URL('__sofos_release_files__', self.registration.scope).href);
    if (hit && typeof hit.json === 'function') {
      const parsed = await hit.json();
      return validFiles(parsed) ? parsed : null;
    }
  } catch {
    // Ignore storage read errors.
  }
  return null;
}

/** Persist `#release-files` map in `sofos-release-1`. */
async function writeReleaseFiles(files) {
  if (!validFiles(files) || typeof Response === 'undefined') return;
  try {
    const cache = await caches.open(RELEASE);
    await cache.put(
      new URL('__sofos_release_files__', self.registration.scope).href,
      new Response(JSON.stringify(files), { headers: { 'content-type': 'application/json' } }),
    );
  } catch {
    // Ignore storage write errors.
  }
}

/** Delete cached ?v= entries in ASSETS/RELEASE that are no longer in the active `#release-files` map (C7). */
async function pruneStaleAssets(files) {
  if (!validFiles(files)) return;
  try {
    const scope = self.registration.scope;
    const keepAssets = new Set(CORE_PRECACHE.map((rel) => new URL(rel, scope).href));
    const keepRelease = new Set([
      new URL('__sofos_floor__', scope).href,
      new URL('__sofos_release_files__', scope).href,
      new URL('manifest.json', scope).href,
    ]);
    for (const [name, hash] of Object.entries(files)) {
      if (name === 'sw.js' || name === 'refresh.html') continue;
      const versioned = new URL(`${name}?v=${hash}`, scope).href;
      const bare = new URL(name, scope).href;
      if (isOnDemandShard(name)) {
        keepRelease.add(versioned);
        keepRelease.add(bare);
      } else {
        keepAssets.add(versioned);
        keepAssets.add(bare);
      }
    }
    const assetsCache = await caches.open(ASSETS);
    const assetKeys = typeof assetsCache.keys === 'function' ? await assetsCache.keys() : [];
    await Promise.allSettled(
      assetKeys.filter((req) => !keepAssets.has(req.url)).map((req) => assetsCache.delete(req)),
    );
    const releaseCache = await caches.open(RELEASE);
    const releaseKeys = typeof releaseCache.keys === 'function' ? await releaseCache.keys() : [];
    await Promise.allSettled(
      releaseKeys.filter((req) => !keepRelease.has(req.url)).map((req) => releaseCache.delete(req)),
    );
  } catch {
    // Ignore cache pruning errors.
  }
}

/** Verify response bytes against an expected 12-hex SHA-256 prefix before caching. */
async function verifyAndCache(cache, cacheKey, resp, expectedHash) {
  if (!resp || !resp.ok) return { ok: false, response: resp };
  if (!expectedHash || !HASH_RE.test(expectedHash) || typeof resp.arrayBuffer !== 'function' || !globalThis.crypto?.subtle) {
    await cache.put(cacheKey, resp.clone());
    return { ok: true, response: resp };
  }
  const buf = await resp.clone().arrayBuffer();
  const hex = await sha256Hex(buf);
  if (hex && hex.startsWith(expectedHash)) {
    await cache.put(cacheKey, resp.clone());
    return { ok: true, response: resp };
  }
  // Hash mismatch (stale host asset): serve once with no-store and do not cache.
  if (typeof Response !== 'undefined') {
    const headers = {};
    if (resp.headers && typeof resp.headers.forEach === 'function') {
      resp.headers.forEach((v, k) => {
        if (k !== 'content-encoding' && k !== 'content-length') headers[k] = v;
      });
    }
    headers['cache-control'] = 'no-store';
    return {
      ok: false,
      response: new Response(buf, { status: resp.status, statusText: resp.statusText, headers }),
    };
  }
  return { ok: false, response: resp };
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

/** Fetch `index.html` to extract `#release-files` (and update monotonic build floor). */
async function fetchReleaseFilesFromIndex() {
  try {
    const scope = self.registration.scope;
    const resp = await fetch(new URL('index.html', scope).href, { cache: 'no-cache' });
    if (resp && resp.ok && typeof resp.text === 'function') {
      const html = await resp.text();
      const b = buildNumber(html);
      if (b > 0) await raiseFloor(b);
      const files = listedFiles(html);
      if (files) {
        await writeReleaseFiles(files);
        return files;
      }
    }
  } catch {
    // Fall through to cached release-files.
  }
  return readReleaseFiles();
}

/** Collect all assets & shards to download for a complete Offline Pack. */
async function resolveOfflinePackEntries(explicitFiles, knownReleaseFiles = null) {
  const scope = self.registration.scope;
  if (Array.isArray(explicitFiles) && explicitFiles.length > 0) {
    return explicitFiles
      .filter((f) => isFlatName(f))
      .map((name) => ({ name, hash: null, url: new URL(name, scope).href, cacheName: isOnDemandShard(name) ? RELEASE : ASSETS }));
  }
  const releaseFiles = knownReleaseFiles || await fetchReleaseFilesFromIndex();
  if (releaseFiles) {
    const entries = [];
    const seen = new Set();
    for (const [name, hash] of Object.entries(releaseFiles)) {
      if (name === 'sw.js' || name === 'refresh.html') continue;
      const url = new URL(`${name}?v=${hash}`, scope).href;
      seen.add(name);
      entries.push({ name, hash, url, cacheName: isOnDemandShard(name) ? RELEASE : ASSETS });
    }
    for (const extra of [...FONT_ASSETS, ...PWA_ASSETS, 'index.html']) {
      if (seen.has(extra)) continue;
      seen.add(extra);
      entries.push({ name: extra, hash: null, url: new URL(extra, scope).href, cacheName: ASSETS });
    }
    return entries;
  }
  // Fallback when index.html has no #release-files (e.g. minimal manifest-only environments).
  try {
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
      if (valid.length > 0) {
        return valid.map((name) => ({ name, hash: null, url: new URL(name, scope).href, cacheName: RELEASE }));
      }
    }
  } catch {
    // Fall back to default shard filenames when manifest is unreachable.
  }
  return DEFAULT_SHARDS.map((name) => ({ name, hash: null, url: new URL(name, scope).href, cacheName: RELEASE }));
}

/** Download all Offline Pack assets and shards and broadcast live progress updates. */
async function prefetchAllShards(explicitFiles, knownReleaseFiles = null) {
  const entries = await resolveOfflinePackEntries(explicitFiles, knownReleaseFiles);
  const assetsCache = await caches.open(ASSETS);
  const releaseCache = await caches.open(RELEASE);
  let done = 0;
  let failed = 0;
  for (const entry of entries) {
    try {
      const targetCache = entry.cacheName === RELEASE ? releaseCache : assetsCache;
      const hit = await targetCache.match(entry.url);
      if (!hit) {
        const resp = await fetch(entry.url, { cache: 'no-cache' });
        const res = await verifyAndCache(targetCache, entry.url, resp, entry.hash);
        if (!res.ok) failed += 1;
      }
    } catch {
      failed += 1;
    }
    done += 1;
    await broadcastClients({
      type: 'prefetch-progress',
      done,
      total: entries.length,
      current: entry.name,
      failed,
    });
  }
  await broadcastClients({ type: 'prefetch-complete', done, total: entries.length, failed });
}

/** Handle navigation requests with network-first fallback guarded by the monotonic build floor. */
async function handleNavigation(request, event = null) {
  const cache = await caches.open(ASSETS);
  const indexUrl = new URL('index.html', self.registration.scope).href;
  try {
    const resp = await fetch(request, { cache: 'no-cache' });
    if (resp && resp.ok) {
      if (typeof resp.clone === 'function' && typeof resp.text === 'function') {
        try {
          const html = await resp.clone().text();
          const b = buildNumber(html);
          if (b > 0) await raiseFloor(b);
          const files = listedFiles(html);
          if (files) {
            const prevFiles = await readReleaseFiles();
            const changed = !prevFiles || JSON.stringify(prevFiles) !== JSON.stringify(files);
            await writeReleaseFiles(files);
            await pruneStaleAssets(files);
            if (changed && event && typeof event.waitUntil === 'function') {
              event.waitUntil(prefetchAllShards(null, files).catch(() => {}));
            }
          }
        } catch {
          // Ignore HTML parse errors on navigation caching.
        }
      }
      await cache.put(indexUrl, resp.clone());
    }
    return resp;
  } catch (err) {
    const cached = await cache.match(indexUrl);
    if (cached) {
      const floor = await readFloor();
      if (floor > 0 && typeof cached.clone === 'function' && typeof cached.text === 'function') {
        try {
          const cachedHtml = await cached.clone().text();
          if (buildNumber(cachedHtml) < floor) throw err;
        } catch (parseErr) {
          if (parseErr === err) throw err;
        }
      }
      return cached;
    }
    throw err;
  }
}

/** Handle flat static assets and on-demand shards with SHA-256 verification on `?v=` URLs. */
async function handleAsset(request, name) {
  const cacheName = isOnDemandShard(name) ? RELEASE : ASSETS;
  const cache = await caches.open(cacheName);
  const parsed = new URL(request.url);
  const tag = parsed.searchParams.get('v');
  const expectedHash = tag && HASH_RE.test(tag) ? tag : null;

  if (name === 'manifest.json' && !expectedHash) {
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
  if (resp && resp.ok) {
    const checked = await verifyAndCache(cache, request, resp, expectedHash);
    return checked.response;
  }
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
    const releaseFiles = await fetchReleaseFilesFromIndex();
    if (releaseFiles) {
      const coreEntries = Object.entries(releaseFiles).filter(
        ([name]) => !isOnDemandShard(name) && name !== 'sw.js' && name !== 'refresh.html',
      );
      await Promise.allSettled(
        coreEntries.map(async ([name, hash]) => {
          const url = new URL(`${name}?v=${hash}`, scope).href;
          const hit = await cache.match(url);
          if (!hit) {
            const resp = await fetch(url, { cache: 'no-cache' });
            await verifyAndCache(cache, url, resp, hash);
          }
        }),
      );
    }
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
    const releaseFiles = await readReleaseFiles();
    if (releaseFiles) await pruneStaleAssets(releaseFiles);
    await self.clients.claim();
    // Auto-cache all 16 JSON study shards (~750 KB gzipped) inside waitUntil so the SW stays alive.
    await prefetchAllShards().catch(() => {});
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
    event.respondWith(handleNavigation(req, event));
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
