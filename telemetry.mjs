/**
 * Sofos anonymous first-try aggregate telemetry client (same-origin POST /v1/batch).
 * Sends Content-Type: text/plain JSON via navigator.sendBeacon at session end only.
 * Enforces first-try deduplication, assisted flagging, Scholar exclusion (R30), and opt-out.
 */

export const TELEMETRY_ENDPOINT = '/v1/batch';
export const VALID_MODES = ['quiz', 'exam', 'adaptive'];
// D-7A: Live /v1/batch transmission is paused by default until explicitly re-enabled.
export const TELEMETRY_PAUSED = true;

const VALID_MODE_SET = new Set(VALID_MODES);
const PUBLIC_ITEM_ID = /^[LT][0-9]{5}$/;
const VALID_PICKS = new Set(['A', 'B', 'C', 'D']);
const MAX_BATCH_EVENTS = 90;

// Determine whether telemetry transmission is explicitly enabled for this call.
function isTelemetryEnabled(opts = {}) {
  if (opts.enabled !== undefined) {
    return Boolean(opts.enabled);
  }
  if (opts.paused !== undefined) {
    return !opts.paused;
  }
  if (typeof globalThis !== 'undefined' && globalThis.__SOFOS_TELEMETRY_ENABLED__ === true) {
    return true;
  }
  // Allow injected mock beacon functions in isolated unit tests without firing live sendBeacon.
  if (typeof opts.beaconFn === 'function') {
    return true;
  }
  return !TELEMETRY_PAUSED;
}

// Convert elapsed milliseconds into the coarse 0..3 time bucket (tb).
export function computeTimeBucket(elapsedMs) {
  if (typeof elapsedMs !== 'number' || !Number.isFinite(elapsedMs) || elapsedMs < 15000) {
    return 0;
  }
  if (elapsedMs < 45000) {
    return 1;
  }
  if (elapsedMs < 90000) {
    return 2;
  }
  return 3;
}

// Clamp a value to an integer within [min, max].
function clampInt(val, min, max) {
  const num = Math.round(Number(val));
  if (!Number.isFinite(num)) {
    return min;
  }
  return Math.max(min, Math.min(max, num));
}

// Sanitize a single raw telemetry event into the strict Worker API wire shape.
function sanitizeEvent(raw) {
  if (!raw || typeof raw !== 'object' || !PUBLIC_ITEM_ID.test(String(raw.id || ''))) {
    return null;
  }
  const pick = VALID_PICKS.has(raw.pick) ? raw.pick : null;
  return {
    id: raw.id,
    score_bp: clampInt(raw.score_bp, 0, 10000),
    assisted: Boolean(raw.assisted),
    pick,
    miss_mask: clampInt(raw.miss_mask ?? 0, 0, 63),
    tb: clampInt(raw.tb ?? 0, 0, 3),
  };
}

// Build a validated v1 telemetry batch payload with unique public item IDs (max 90).
export function buildBatchPayload(mode, events) {
  if (!VALID_MODE_SET.has(mode)) {
    throw new Error(`Invalid telemetry mode: ${String(mode)}`);
  }
  const seen = new Set();
  const clean = [];
  for (const raw of Array.isArray(events) ? events : []) {
    const ev = sanitizeEvent(raw);
    if (!ev || seen.has(ev.id)) {
      continue;
    }
    seen.add(ev.id);
    clean.push(ev);
    if (clean.length >= MAX_BATCH_EVENTS) {
      break;
    }
  }
  return { v: 1, mode, events: clean };
}

// Verify that an endpoint is strictly same-origin relative (starts with / and not //).
function isSameOriginPath(endpoint) {
  return typeof endpoint === 'string' && endpoint.startsWith('/') && !endpoint.startsWith('//');
}

// Send a telemetry batch via same-origin navigator.sendBeacon with Content-Type: text/plain.
export function sendTelemetryBatch(payload, opts = {}) {
  if (!isTelemetryEnabled(opts)) {
    return false;
  }
  if (opts.telemetryOptIn === false) {
    return false;
  }
  if (!payload || payload.v !== 1 || !VALID_MODE_SET.has(payload.mode)) {
    return false;
  }
  if (!Array.isArray(payload.events) || payload.events.length === 0) {
    return false;
  }
  const endpoint = opts.endpoint || TELEMETRY_ENDPOINT;
  if (!isSameOriginPath(endpoint)) {
    return false;
  }
  const beacon = typeof opts.beaconFn === 'function'
    ? opts.beaconFn
    : (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
      ? navigator.sendBeacon.bind(navigator)
      : null);
  if (!beacon) {
    return false;
  }
  const json = JSON.stringify(payload);
  const body = typeof Blob !== 'undefined' ? new Blob([json], { type: 'text/plain' }) : json;
  return Boolean(beacon(endpoint, body));
}

// Build a single sanitized telemetry event from an item, scoring result, and attempt metadata.
function buildSessionEvent(item, result, meta) {
  const isSingle = item.format === 'single';
  const scoreBp = result && typeof result.scoreBp === 'number'
    ? clampInt(result.scoreBp, 0, 10000)
    : clampInt((result?.score ?? 0) * 10000, 0, 10000);
  const pick = isSingle && VALID_PICKS.has(result?.pick) ? result.pick : null;
  const missMask = isSingle ? 0 : clampInt(result?.missMask ?? 0, 0, 63);
  return {
    id: item.id,
    score_bp: scoreBp,
    assisted: Boolean(meta.assisted),
    pick,
    miss_mask: missMask,
    tb: computeTimeBucket(meta.elapsedMs ?? 0),
  };
}

// Create a session-scoped telemetry collector that records first tries and flushes once at session end.
export function createTelemetrySession(mode, opts = {}) {
  if (!VALID_MODE_SET.has(mode)) {
    throw new Error(`Invalid telemetry mode: ${String(mode)}`);
  }
  const seen = new Set();
  const events = [];
  let flushed = false;

  // Record a first-try item outcome; ignores retries and Scholar S* items (R30).
  function record(item, result, meta = {}) {
    if (flushed || !item || typeof item.id !== 'string' || !PUBLIC_ITEM_ID.test(item.id)) {
      return false;
    }
    if (seen.has(item.id) || events.length >= MAX_BATCH_EVENTS) {
      return false;
    }
    seen.add(item.id);
    events.push(buildSessionEvent(item, result, meta));
    return true;
  }

  // Flush recorded events once at session completion; no-op when paused, opted out, or empty.
  function flush() {
    if (flushed) {
      return false;
    }
    flushed = true;
    if (!isTelemetryEnabled(opts)) {
      return false;
    }
    const optedIn = typeof opts.isOptedIn === 'function' ? Boolean(opts.isOptedIn()) : opts.telemetryOptIn !== false;
    if (!optedIn || events.length === 0) {
      return false;
    }
    return sendTelemetryBatch(buildBatchPayload(mode, events), {
      telemetryOptIn: true,
      endpoint: opts.endpoint || TELEMETRY_ENDPOINT,
      beaconFn: opts.beaconFn,
      enabled: opts.enabled,
      paused: opts.paused,
    });
  }

  // Return a shallow copy of recorded events for inspection or diagnostics.
  function getEvents() {
    return events.map((ev) => ({ ...ev }));
  }

  return { record, flush, getEvents };
}
