/**
 * Privacy-safe diagnostics builder and JSON downloader (`sofos-diagnostics.json`).
 * Excludes all personal data and nicknames; reports only build, cache, and storage metadata.
 */

import { state } from './app-state.mjs';
import { KEYS, loadJson } from './storage.mjs';

export const DIAGNOSTICS_FILENAME = 'sofos-diagnostics.json';

/** Read the build number from `<meta name="sofos-build">` when running in a browser. */
function readBuildNumber() {
  if (typeof globalThis.document === 'undefined') return state.manifest?.build ?? 1;
  const meta = globalThis.document.querySelector?.('meta[name="sofos-build"]');
  const parsed = Number(meta?.getAttribute('content') || 0);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : (state.manifest?.build ?? 1);
}

/** Measure approximate byte length of each non-personal Sofos storage key. */
function measureStorageKeys() {
  const sizes = {};
  for (const [name, key] of Object.entries(KEYS)) {
    if (name === 'nickname') continue;
    const val = loadJson(key, null);
    sizes[name] = val === null ? 0 : JSON.stringify(val).length;
  }
  return sizes;
}

/** Build a zero-PII diagnostics snapshot; free-text flag notes are opt-in via `{ includeFlagNotes: true }`. */
export async function buildDiagnostics(opts = {}) {
  let cachedNames = [];
  if (typeof globalThis.caches !== 'undefined' && globalThis.caches?.keys) {
    try {
      const names = await globalThis.caches.keys();
      cachedNames = names.filter((n) => n.startsWith('sofos-'));
    } catch {
      cachedNames = [];
    }
  }
  const flags = loadJson(KEYS.flags, []);
  const flagDetails = loadJson(KEYS.flagDetails, {});
  const report = {
    app: 'Sofos',
    build: readBuildNumber(),
    bankVersion: state.manifest?.bankVersion ?? null,
    domainsLoaded: Array.isArray(state.manifest?.domains) ? state.manifest.domains.length : 0,
    indexedItems: state.manifest?.items ? Object.keys(state.manifest.items).length : 0,
    screen: state.screen,
    theme: state.settings?.theme ?? 'auto',
    telemetryOptIn: Boolean(state.settings?.telemetryOptIn),
    offlineStatus: { ...state.offlineStatus },
    caches: cachedNames,
    storageBytes: measureStorageKeys(),
    flagCount: Array.isArray(flags) ? flags.length : 0,
    flagNotesCount: flagDetails && typeof flagDetails === 'object' ? Object.keys(flagDetails).length : 0,
    generatedAt: new Date().toISOString(),
  };
  if (opts?.includeFlagNotes === true) {
    report.flagDetails = flagDetails;
  }
  return report;
}

/** Trigger a browser download of `sofos-diagnostics.json` and return the report object. */
export async function downloadDiagnostics(opts = {}) {
  const report = await buildDiagnostics(opts);
  if (typeof globalThis.document === 'undefined' || typeof globalThis.Blob === 'undefined') {
    return report;
  }
  const blob = new globalThis.Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
  const url = globalThis.URL.createObjectURL(blob);
  const link = globalThis.document.createElement('a');
  link.href = url;
  link.download = DIAGNOSTICS_FILENAME;
  globalThis.document.body?.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => globalThis.URL.revokeObjectURL(url), 1000);
  return report;
}
