/**
 * Sofos anonymous first-try aggregate telemetry client (same-origin POST /v1/batch).
 * Sends Content-Type: text/plain JSON via navigator.sendBeacon (per answer in Quiz/Adaptive, session end in Exam).
 * Enforces first-try deduplication (session and cross-session), reload hydration,
 * bank_version tagging, coarse exam_band classification, Scholar exclusion (R30), and opt-out.
 *
 * Network: same-origin POST /v1/batch via navigator.sendBeacon when enabled and opted in.
 * Writes: none (in-memory session buffer only).
 * Credentials: none (zero cookies, tokens, user IDs, or PII).
 */

export const TELEMETRY_ENDPOINT = '/v1/batch';
export const VALID_MODES = ['quiz', 'exam', 'adaptive'];
// D5 / A1 (2026-12-01): Live anonymous /v1/batch telemetry enabled by default with client opt-out.
export const TELEMETRY_PAUSED = false;

const VALID_MODE_SET = new Set(VALID_MODES);
const PUBLIC_ITEM_ID = /^[LT][0-9]{5}$/;
const BANK_VERSION_RE = /^[A-Za-z0-9._-]{1,32}$/;
const VALID_PICKS = new Set(['A', 'B', 'C', 'D']);
const VALID_EXAM_BANDS = new Set(['hi', 'lo', 'mid']);
const MAX_BATCH_EVENTS = 90;

// Determine whether telemetry transmission is enabled for this call.
function isTelemetryEnabled(opts = {}) {
  if (opts.enabled !== undefined) {
    return Boolean(opts.enabled);
  }
  if (opts.paused !== undefined) {
    return !opts.paused;
  }
  // Allow injected mock beacon functions in isolated unit tests without requiring live global state.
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

// Convert a final exam score in basis points (0..10000) into a coarse zero-PII score band.
export function computeExamBand(scoreBp) {
  const bp = clampInt(scoreBp, 0, 10000);
  if (bp >= 7500) {
    return 'hi';
  }
  if (bp < 6000) {
    return 'lo';
  }
  return 'mid';
}

// Sanitize a single raw telemetry event into the strict Worker API wire shape with semantic consistency.
function sanitizeEvent(raw, mode = null) {
  if (!raw || typeof raw !== 'object' || !PUBLIC_ITEM_ID.test(String(raw.id || ''))) {
    return null;
  }
  if (mode === 'adaptive' && String(raw.id).startsWith('L')) {
    return null;
  }
  const pick = VALID_PICKS.has(raw.pick) ? raw.pick : null;
  const rawScore = clampInt(raw.score_bp, 0, 10000);
  const scoreBp = pick !== null ? (rawScore >= 10000 ? 10000 : 0) : rawScore;
  const missMask = pick !== null ? 0 : clampInt(raw.miss_mask ?? 0, 0, 63);
  return {
    id: raw.id,
    score_bp: scoreBp,
    assisted: mode && mode !== 'quiz' ? false : Boolean(raw.assisted),
    pick,
    miss_mask: missMask,
    tb: clampInt(raw.tb ?? 0, 0, 3),
  };
}

// Build a validated v1 telemetry batch payload with optional bank_version and exam-only exam_band.
export function buildBatchPayload(mode, events, opts = {}) {
  if (!VALID_MODE_SET.has(mode)) {
    throw new Error(`Invalid telemetry mode: ${String(mode)}`);
  }
  const seen = new Set();
  const clean = [];
  for (const raw of Array.isArray(events) ? events : []) {
    const ev = sanitizeEvent(raw, mode);
    if (!ev || seen.has(ev.id)) {
      continue;
    }
    seen.add(ev.id);
    clean.push(ev);
    if (clean.length >= MAX_BATCH_EVENTS) {
      break;
    }
  }
  const payload = { v: 1, mode, events: clean };
  if (typeof opts.bankVersion === 'string' && BANK_VERSION_RE.test(opts.bankVersion)) {
    payload.bank_version = opts.bankVersion;
  }
  if (mode === 'exam' && typeof opts.examBand === 'string' && VALID_EXAM_BANDS.has(opts.examBand)) {
    payload.exam_band = opts.examBand;
  }
  return payload;
}

// Verify that an endpoint is strictly same-origin relative (starts with / and not //).
function isSameOriginPath(endpoint) {
  return typeof endpoint === 'string' && endpoint.startsWith('/') && !endpoint.startsWith('//');
}

// Send a telemetry batch via same-origin navigator.sendBeacon with Content-Type: text/plain.
export function sendTelemetryBatch(payload, opts = {}) {
  if (!isTelemetryEnabled(opts) || opts.telemetryOptIn === false) {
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
function buildSessionEvent(item, result, meta, mode) {
  const isSingle = item.format === 'single';
  const rawScore = result && typeof result.scoreBp === 'number'
    ? clampInt(result.scoreBp, 0, 10000)
    : clampInt((result?.score ?? 0) * 10000, 0, 10000);
  const pick = isSingle && VALID_PICKS.has(result?.pick) ? result.pick : null;
  const scoreBp = isSingle ? (rawScore >= 10000 ? 10000 : 0) : rawScore;
  const missMask = isSingle ? 0 : clampInt(result?.missMask ?? 0, 0, 63);
  return {
    id: item.id,
    score_bp: scoreBp,
    assisted: mode === 'quiz' ? Boolean(meta.assisted) : false,
    pick,
    miss_mask: missMask,
    tb: computeTimeBucket(meta.elapsedMs ?? 0),
  };
}

// Hydrate previously persisted telemetry events into the session buffer while honoring dedup and cap.
function hydrateInitialEvents(initialEvents, mode, seen) {
  const out = [];
  for (const raw of Array.isArray(initialEvents) ? initialEvents : []) {
    const ev = sanitizeEvent(raw, mode);
    if (!ev || seen.has(ev.id)) {
      continue;
    }
    seen.add(ev.id);
    out.push(ev);
    if (out.length >= MAX_BATCH_EVENTS) {
      break;
    }
  }
  return out;
}

// Convert an optional Array or Set of item IDs into a normalized Set of strings.
function toIdSet(rawIds) {
  if (Array.isArray(rawIds) || rawIds instanceof Set) {
    return new Set(Array.from(rawIds, String));
  }
  return new Set();
}

// Send a non-empty list of session events when enabled and opted in, returning true if beacon accepted.
function sendSessionEvents(mode, eventList, opts, flushOpts = {}) {
  const optedIn = typeof opts.isOptedIn === 'function' ? Boolean(opts.isOptedIn()) : opts.telemetryOptIn !== false;
  if (!isTelemetryEnabled(opts) || !optedIn || eventList.length === 0) return false;
  const payload = buildBatchPayload(mode, eventList, {
    bankVersion: flushOpts.bankVersion ?? opts.bankVersion,
    examBand: flushOpts.examBand ?? opts.examBand,
  });
  return sendTelemetryBatch(payload, {
    telemetryOptIn: true,
    endpoint: opts.endpoint || TELEMETRY_ENDPOINT,
    beaconFn: opts.beaconFn,
    enabled: opts.enabled,
    paused: opts.paused,
  });
}

// Create a session-scoped telemetry collector supporting immediate Quiz/Adaptive sends, reload hydration, dedup, and opt-out.
export function createTelemetrySession(mode, opts = {}) {
  if (!VALID_MODE_SET.has(mode)) {
    throw new Error(`Invalid telemetry mode: ${String(mode)}`);
  }
  const disabled = Boolean(opts.disabled);
  const immediate = Boolean(opts.immediate) && mode !== 'exam';
  const priorSeen = toIdSet(opts.priorSeenIds);
  const seen = new Set();
  const events = disabled ? [] : hydrateInitialEvents(opts.initialEvents, mode, seen);
  let recordedCount = events.length;
  let flushed = false;

  // Record a first-try item outcome; sends immediately when opts.immediate is enabled (Quiz/Adaptive only).
  function record(item, result, meta = {}) {
    if (disabled || flushed || !item || typeof item.id !== 'string' || !PUBLIC_ITEM_ID.test(item.id)) return false;
    if (mode === 'adaptive' && item.id.startsWith('L')) return false;
    if (priorSeen.has(item.id) || seen.has(item.id) || recordedCount >= MAX_BATCH_EVENTS) return false;
    seen.add(item.id);
    recordedCount += 1;
    const ev = buildSessionEvent(item, result, meta, mode);
    if (immediate) {
      const optedIn = typeof opts.isOptedIn === 'function' ? Boolean(opts.isOptedIn()) : opts.telemetryOptIn !== false;
      if (!optedIn) return true;
      if (sendSessionEvents(mode, [ev], opts)) return true;
    }
    events.push(ev);
    return true;
  }

  // Flush any remaining unsent events (e.g. on pagehide) without closing the session.
  function flushPending(flushOpts = {}) {
    if (disabled || flushed || events.length === 0) return false;
    const ok = sendSessionEvents(mode, events, opts, flushOpts);
    if (ok) events.length = 0;
    return ok;
  }

  // Flush recorded events once at session completion; no-op when disabled, paused, opted out, or empty.
  function flush(flushOpts = {}) {
    if (disabled || flushed) return false;
    flushed = true;
    const ok = sendSessionEvents(mode, events, opts, flushOpts);
    if (ok) events.length = 0;
    return ok;
  }

  // Return a shallow copy of unsent buffered events for inspection or reload persistence.
  function getEvents() {
    return events.map((ev) => ({ ...ev }));
  }

  return { record, flush, flushPending, getEvents };
}
