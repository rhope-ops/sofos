/**
 * Cookieless Cloudflare Web Analytics page-count initializer for Sofos.
 * Loads no cookies, collects zero personal data, and skips injection on localhost or offline.
 */

const BEACON_SRC = 'https://static.cloudflareinsights.com/beacon.min.js';

/** Determine whether the current host is a public production origin eligible for page counts. */
function isPublicHost() {
  const host = globalThis.location?.hostname || '';
  return Boolean(host) && host !== 'localhost' && host !== '127.0.0.1' && !host.endsWith('.local');
}

/** Initialize cookieless Cloudflare Web Analytics if a beacon token meta tag is configured. */
export function initPagecount() {
  if (typeof globalThis.document === 'undefined') return false;
  if (!isPublicHost() || globalThis.navigator?.onLine === false) return false;
  const tokenMeta = globalThis.document.querySelector?.('meta[name="cf-beacon-token"]');
  const token = tokenMeta?.getAttribute('content')?.trim();
  if (!token) return false;
  if (globalThis.document.querySelector?.(`script[src="${BEACON_SRC}"]`)) return true;
  const script = globalThis.document.createElement('script');
  script.defer = true;
  script.src = BEACON_SRC;
  script.setAttribute('data-cf-beacon', JSON.stringify({ token, spa: true }));
  globalThis.document.head?.appendChild(script);
  return true;
}

if (typeof globalThis.document !== 'undefined') {
  initPagecount();
}
