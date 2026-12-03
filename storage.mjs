/**
 * Local persistence layer for Sofos using the `sofos:` key prefix, supporting
 * polymorphic answers, integer scoreSumBp stats, reload timer reset, compact
 * telemetry event retention, and manifest-only pruning.
 *
 * Network: none (browser Web Storage / localStorage only).
 * Writes: sofos:* keys in localStorage.
 * Credentials: none.
 */

import {
  clampScoreBp,
  compactRunPayload,
  extractRunItemIds,
  migrateStorage,
  normalizeAnswer,
  normalizeStatRecord,
  SCHEMA_VERSION,
} from './storage-migrate.mjs';

export const STORAGE_PREFIX = 'sofos:';

export const KEYS = Object.freeze({
  settings: 'sofos:settings',
  stats: 'sofos:stats',
  flags: 'sofos:flags',
  flagDetails: 'sofos:flag-details',
  savedCards: 'sofos:saved-cards',
  session: 'sofos:session',
  exam: 'sofos:exam',
  adaptive: 'sofos:adaptive',
  lastResult: 'sofos:last-result',
  history: 'sofos:history',
  srs: 'sofos:srs',
  checklist: 'sofos:checklist',
  examDate: 'sofos:exam-date',
  scholarRead: 'sofos:scholar-read',
  schemaVersion: 'sofos:schemaVersion',
  nickname: 'sofos:nickname',
});

const KNOWN_IMPORT_KEYS = new Set([
  'schemaVersion', 'settings', 'stats', 'flags', 'flagDetails',
  'savedCards', 'session', 'exam', 'adaptive', 'lastResult',
  'history', 'srs', 'checklist', 'examDate', 'scholarRead', 'nickname',
]);

const memoryFallback = new Map();
const importListeners = new Set();
let customBackend = null;

/** Display a status or error message in `#storage-notice` when running in a browser. */
export function showStorageNotice(message, tone = '') {
  if (typeof globalThis.document === 'undefined') return;
  const el = globalThis.document.getElementById?.('storage-notice');
  if (!el) return;
  el.textContent = String(message || '');
  if (tone) el.dataset.tone = tone;
  else delete el.dataset.tone;
}

/** Register a callback invoked after `importAllState` persists an imported payload. */
export function onStateImported(fn) {
  if (typeof fn !== 'function') return () => {};
  importListeners.add(fn);
  return () => importListeners.delete(fn);
}

/** Return the active Web Storage backend or an in-memory fallback for tests. */
function getBackend() {
  if (customBackend) return customBackend;
  try {
    if (typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Fall through to in-memory fallback when localStorage is blocked.
  }
  return {
    getItem: (k) => (memoryFallback.has(k) ? memoryFallback.get(k) : null),
    setItem: (k, v) => { memoryFallback.set(k, String(v)); },
    removeItem: (k) => { memoryFallback.delete(k); },
  };
}

/** Allow unit tests to inject a deterministic storage backend. */
export function setStorageBackend(backend) {
  customBackend = backend || null;
}

/** Ensure a storage key carries the mandatory `sofos:` prefix. */
function prefixKey(key) {
  return key.startsWith(STORAGE_PREFIX) ? key : `${STORAGE_PREFIX}${key}`;
}

/** Read and parse a JSON value under a `sofos:` key, returning fallback on error. */
export function loadJson(key, fallback = null) {
  try {
    const raw = getBackend().getItem(prefixKey(key));
    if (raw === null || raw === undefined) return fallback;
    return JSON.parse(raw);
  } catch {
    showStorageNotice('Some saved progress could not be read and was reset to defaults.', 'bad');
    return fallback;
  }
}

/** Serialize and store a JSON value under a `sofos:` key; surfaces `#storage-notice` on quota errors. */
export function saveJson(key, val) {
  try {
    getBackend().setItem(prefixKey(key), JSON.stringify(val));
    return true;
  } catch (err) {
    const isQuota = err?.name === 'QuotaExceededError'
      || err?.name === 'NS_ERROR_DOM_QUOTA_REACHED'
      || err?.code === 22
      || err?.code === 1014;
    showStorageNotice(
      isQuota
        ? 'Device storage is full. Clear site data in your browser settings to keep saving.'
        : 'Unable to save progress on this device.',
      'bad',
    );
    return false;
  }
}

/** Delete a stored `sofos:` key from the active storage backend. */
export function removeKey(key) {
  try {
    getBackend().removeItem(prefixKey(key));
  } catch {
    // Ignore storage removal errors.
  }
}

/** Run storage schema migration on the active backend. */
export function ensureMigrated() {
  return migrateStorage(getBackend());
}

/** Load normalized per-item study statistics keyed by stable item ID. */
export function loadStats() {
  const raw = loadJson(KEYS.stats, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [id, rec] of Object.entries(raw)) {
    const norm = normalizeStatRecord(rec);
    if (norm) clean[id] = norm;
  }
  return clean;
}

/** Save the per-item statistics map to local storage. */
export function saveStats(stats) {
  return saveJson(KEYS.stats, stats && typeof stats === 'object' ? stats : {});
}

/** Record one scored attempt for an item using integer basis points (0..10000). */
export function recordStat(itemId, { scoreBp = 0, assisted = false, mode = 'quiz' } = {}) {
  const id = String(itemId || '').trim();
  if (!id) return null;
  const stats = loadStats();
  const prev = stats[id] || {
    attempts: 0,
    unassistedAttempts: 0,
    assistedAttempts: 0,
    scoreSumBp: 0,
    lastScoreBp: 0,
    lastSeen: 0,
    mode,
  };
  const clamped = clampScoreBp(scoreBp);
  const next = {
    attempts: prev.attempts + 1,
    unassistedAttempts: prev.unassistedAttempts + (assisted ? 0 : 1),
    assistedAttempts: prev.assistedAttempts + (assisted ? 1 : 0),
    scoreSumBp: prev.scoreSumBp + clamped,
    lastScoreBp: clamped,
    lastSeen: Date.now(),
    mode: String(mode || 'quiz'),
  };
  stats[id] = next;
  saveStats(stats);
  return next;
}

/** Normalize answers map inside a saved session, exam, or adaptive state object. */
function normalizeSessionPayload(payload) {
  if (!payload || typeof payload !== 'object') return null;
  if (payload.answers && typeof payload.answers === 'object') {
    const cleanAnswers = {};
    for (const [id, entry] of Object.entries(payload.answers)) {
      if (entry && typeof entry === 'object' && 'format' in entry && 'response' in entry) {
        cleanAnswers[id] = { ...entry, response: normalizeAnswer(entry.format, entry.response) };
      } else {
        cleanAnswers[id] = entry;
      }
    }
    return { ...payload, answers: cleanAnswers };
  }
  return payload;
}

const TELEMETRY_ID_RE = /^[LT][0-9]{5}$/;
const TELEMETRY_PICKS = new Set(['A', 'B', 'C', 'D']);
const MAX_STORED_TELEMETRY_EVENTS = 90;

/** Sanitize and cap persisted telemetryEvents to at most 90 compact wire-shape objects. */
function compactTelemetryEvents(rawEvents) {
  const seen = new Set();
  const out = [];
  for (const ev of rawEvents) {
    if (!ev || typeof ev !== 'object' || !TELEMETRY_ID_RE.test(String(ev.id || ''))) continue;
    if (seen.has(ev.id)) continue;
    seen.add(ev.id);
    const pick = TELEMETRY_PICKS.has(ev.pick) ? ev.pick : null;
    const scoreBp = clampScoreBp(ev.score_bp);
    out.push({
      id: ev.id,
      score_bp: pick !== null ? (scoreBp >= 10000 ? 10000 : 0) : scoreBp,
      assisted: Boolean(ev.assisted),
      pick,
      miss_mask: pick !== null ? 0 : Math.max(0, Math.min(63, Math.trunc(Number(ev.miss_mask) || 0))),
      tb: Math.max(0, Math.min(3, Math.trunc(Number(ev.tb) || 0))),
    });
    if (out.length >= MAX_STORED_TELEMETRY_EVENTS) break;
  }
  return out;
}

/** Return an ID-only snapshot of a session, exam, or adaptive run for compact persistence. */
export function dehydrateRun(run) {
  const compacted = compactRunPayload(normalizeSessionPayload(run));
  if (compacted && Array.isArray(compacted.telemetryEvents)) {
    compacted.telemetryEvents = compactTelemetryEvents(compacted.telemetryEvents);
  }
  return compacted;
}

/** Rehydrate an ID-only run by resolving `itemIds` against an array, Map, or `{ [id]: item }` index. */
export function hydrateRun(run, itemLookup) {
  if (!run || typeof run !== 'object') return null;
  const ids = Array.isArray(run.itemIds)
    ? run.itemIds
    : (Array.isArray(run.queue) ? run.queue : []);
  let map = null;
  if (itemLookup instanceof Map) {
    map = itemLookup;
  } else if (Array.isArray(itemLookup)) {
    map = new Map(itemLookup.filter((it) => it && it.id).map((it) => [it.id, it]));
  } else if (itemLookup && typeof itemLookup === 'object') {
    map = new Map(Object.entries(itemLookup));
  }
  if (!map || ids.length === 0) return { ...run };
  const items = ids.map((id) => map.get(String(id))).filter(Boolean);
  if (Array.isArray(run.retryQueue) && run.retryQueue.length > 0) {
    for (const entry of run.retryQueue) {
      const rid = typeof entry === 'string' ? entry.trim() : String(entry?.id || entry?.itemId || '').trim();
      const retry = typeof entry === 'object' && entry ? Math.max(1, Math.trunc(Number(entry.retry) || 1)) : 1;
      if (rid && map.has(rid)) items.push({ id: rid, retry });
    }
  }
  return { ...run, itemIds: [...ids], items };
}

/** Load the active quiz session if present and reset itemStartedAt to avoid reload tb_3 inflation. */
export function loadSession() {
  const session = normalizeSessionPayload(loadJson(KEYS.session, null));
  if (session && !session.summary) {
    session.itemStartedAt = Date.now();
  }
  return session;
}

/** Save the active quiz session as an ID-only snapshot with normalized polymorphic answers. */
export function saveSession(session) {
  return saveJson(KEYS.session, dehydrateRun(session));
}

/** Clear the saved quiz session. */
export function clearSession() {
  removeKey(KEYS.session);
}

/** Load the active exam state if present. */
export function loadExam() {
  const exam = normalizeSessionPayload(loadJson(KEYS.exam, null));
  if (exam && !exam.finished && !exam.isPaused) {
    exam.itemStartedAt = Date.now();
  }
  return exam;
}

/** Save the active exam state as an ID-only snapshot. */
export function saveExam(exam) {
  return saveJson(KEYS.exam, dehydrateRun(exam));
}

/** Clear the saved exam state. */
export function clearExam() {
  removeKey(KEYS.exam);
}

/** Load the active adaptive session if present and reset itemStartedAt to avoid reload tb_3 inflation. */
export function loadAdaptive() {
  const adaptive = normalizeSessionPayload(loadJson(KEYS.adaptive, null));
  if (adaptive && !adaptive.finished) {
    adaptive.itemStartedAt = Date.now();
  }
  return adaptive;
}

/** Save the active adaptive session as an ID-only snapshot. */
export function saveAdaptive(adaptive) {
  return saveJson(KEYS.adaptive, dehydrateRun(adaptive));
}

/** Clear the saved adaptive session. */
export function clearAdaptive() {
  removeKey(KEYS.adaptive);
}

/** Compact a finished quiz/exam/adaptive summary into an ID-only record (zero raw item blobs). */
function compactResultSummary(summary) {
  if (!summary || typeof summary !== 'object') return null;
  const { missed, telemetryEvents, history, ...rest } = summary;
  const out = { ...rest };
  if (Array.isArray(missed)) {
    out.missedCount = missed.length;
    out.missedIds = missed
      .map((m) => (typeof m === 'string' ? m : (m?.item?.id || m?.itemId || '')))
      .filter(Boolean);
  }
  return out;
}

/** Persist the latest completed session result (quiz, exam, or adaptive) as compact metrics only. */
export function saveLastResult(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const hasEnvelope = typeof entry.kind === 'string' && entry.summary && typeof entry.summary === 'object';
  const kind = hasEnvelope ? entry.kind : 'results';
  const rawSummary = hasEnvelope ? entry.summary : entry;
  const summary = compactResultSummary(rawSummary);
  if (!summary) return false;
  return saveJson(KEYS.lastResult, {
    kind,
    summary,
    finishedAt: Number(entry.finishedAt) || Date.now(),
    isMissedRetryRun: Boolean(entry.isMissedRetryRun),
  });
}

/** Load the latest completed session result summary if present. */
export function loadLastResult() {
  const raw = loadJson(KEYS.lastResult, null);
  if (!raw || typeof raw !== 'object' || !raw.summary || typeof raw.summary !== 'object') return null;
  return raw;
}

/** Clear the persisted latest completed session result. */
export function clearLastResult() {
  removeKey(KEYS.lastResult);
}

/** Check whether any item ID referenced by a saved run is missing from the manifest item index. */
export function runHasStaleItems(run, validIds) {
  if (!run || typeof run !== 'object') return false;
  const list = extractRunItemIds(run);
  return list.some((id) => !validIds.has(String(id)));
}

/** Prune stale item IDs across stats, flags, and active runs using only a non-empty online manifest. */
export function validateAgainstManifest(manifest) {
  const summary = { prunedStats: 0, prunedFlags: 0, clearedSession: false, clearedExam: false, clearedAdaptive: false };
  if (!manifest || typeof manifest !== 'object' || manifest.bankVersion === 'offline') return summary;
  const itemsIndex = manifest.items;
  if (!itemsIndex || typeof itemsIndex !== 'object') return summary;
  const validIds = new Set(Object.keys(itemsIndex));
  if (validIds.size === 0) return summary;
  const stats = loadStats();
  const nextStats = {};
  for (const [id, rec] of Object.entries(stats)) {
    if (validIds.has(id)) nextStats[id] = rec;
    else summary.prunedStats += 1;
  }
  if (summary.prunedStats > 0) saveStats(nextStats);
  const rawFlags = loadJson(KEYS.flags, []);
  if (Array.isArray(rawFlags)) {
    const keptFlags = rawFlags.filter((id) => validIds.has(String(id)));
    summary.prunedFlags = rawFlags.length - keptFlags.length;
    if (summary.prunedFlags > 0) saveJson(KEYS.flags, keptFlags);
  }
  if (runHasStaleItems(loadSession(), validIds)) { clearSession(); summary.clearedSession = true; }
  if (runHasStaleItems(loadExam(), validIds)) { clearExam(); summary.clearedExam = true; }
  if (runHasStaleItems(loadAdaptive(), validIds)) { clearAdaptive(); summary.clearedAdaptive = true; }
  return summary;
}

/** Load the array of user-saved flashcards ({ id, front, back, domain, objective, savedAt }). */
export function loadSavedCards() {
  const raw = loadJson(KEYS.savedCards, []);
  return Array.isArray(raw) ? raw.filter((c) => c && typeof c === 'object' && c.id && c.front) : [];
}

/** Return true if a flashcard with the given item/card ID is currently saved. */
export function isCardSaved(id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return false;
  return loadSavedCards().some((c) => c.id === cleanId);
}

/** Toggle a saved flashcard entry by ID; returns true if saved, false if removed. */
export function toggleSavedCard(card) {
  const cleanId = String(card?.id || '').trim();
  if (!cleanId) return false;
  const list = loadSavedCards();
  const idx = list.findIndex((c) => c.id === cleanId);
  if (idx >= 0) {
    list.splice(idx, 1);
    saveJson(KEYS.savedCards, list);
    return false;
  }
  const entry = {
    id: cleanId,
    front: String(card.front || '').trim(),
    back: String(card.back || '').trim(),
    domain: card.domain ?? null,
    objective: card.objective ?? null,
    savedAt: Date.now(),
  };
  if (card.exhibitKind) entry.exhibitKind = String(card.exhibitKind);
  if (card.scholarId) entry.scholarId = String(card.scholarId);
  list.unshift(entry);
  saveJson(KEYS.savedCards, list);
  return true;
}

/** Export all local Sofos state keys as a versioned JSON-serializable object. */
export function exportAllState() {
  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    settings: loadJson(KEYS.settings, null),
    stats: loadStats(),
    flags: loadJson(KEYS.flags, []),
    flagDetails: loadJson(KEYS.flagDetails, {}),
    savedCards: loadSavedCards(),
    session: loadSession(),
    exam: loadExam(),
    adaptive: loadAdaptive(),
    lastResult: loadLastResult(),
    history: loadJson(KEYS.history, []),
    srs: loadJson(KEYS.srs, {}),
    checklist: loadJson(KEYS.checklist, {}),
    examDate: loadJson(KEYS.examDate, null),
    scholarRead: loadJson(KEYS.scholarRead, []),
    nickname: loadJson(KEYS.nickname, ''),
  };
}

/** Import a previously exported Sofos state payload and optionally validate against manifest. */
export function importAllState(payload, manifest = null) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, error: 'Invalid progress file: expected a JSON object.' };
  }
  const hasKnownKey = Object.keys(payload).some((k) => KNOWN_IMPORT_KEYS.has(k));
  if (!hasKnownKey) {
    return { ok: false, error: 'Invalid progress file: unrecognized format.' };
  }
  let writeOk = true;
  const checkSave = (res) => { if (res === false) writeOk = false; };
  if (payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)) {
    checkSave(saveJson(KEYS.settings, payload.settings));
  }
  if (payload.stats && typeof payload.stats === 'object' && !Array.isArray(payload.stats)) {
    checkSave(saveStats(payload.stats));
  }
  if (Array.isArray(payload.flags)) checkSave(saveJson(KEYS.flags, payload.flags.map(String)));
  if (payload.flagDetails && typeof payload.flagDetails === 'object' && !Array.isArray(payload.flagDetails)) {
    checkSave(saveJson(KEYS.flagDetails, payload.flagDetails));
  }
  if (Array.isArray(payload.savedCards)) checkSave(saveJson(KEYS.savedCards, payload.savedCards));
  if (payload.session) checkSave(saveSession(payload.session));
  else clearSession();
  if (payload.exam) checkSave(saveExam(payload.exam));
  else clearExam();
  if (payload.adaptive) checkSave(saveAdaptive(payload.adaptive));
  else clearAdaptive();
  if (payload.lastResult && typeof payload.lastResult === 'object' && !Array.isArray(payload.lastResult)) {
    checkSave(saveJson(KEYS.lastResult, payload.lastResult));
  }
  if (Array.isArray(payload.history)) checkSave(saveJson(KEYS.history, payload.history));
  if (payload.srs && typeof payload.srs === 'object' && !Array.isArray(payload.srs)) {
    checkSave(saveJson(KEYS.srs, payload.srs));
  }
  if (payload.checklist && typeof payload.checklist === 'object' && !Array.isArray(payload.checklist)) {
    checkSave(saveJson(KEYS.checklist, payload.checklist));
  }
  if (typeof payload.examDate === 'string' || payload.examDate === null) {
    checkSave(saveJson(KEYS.examDate, payload.examDate));
  }
  if (Array.isArray(payload.scholarRead)) {
    checkSave(saveJson(KEYS.scholarRead, payload.scholarRead.map(String)));
  }
  if (typeof payload.nickname === 'string') checkSave(saveJson(KEYS.nickname, payload.nickname));
  checkSave(saveJson(KEYS.schemaVersion, SCHEMA_VERSION));
  if (!writeOk) {
    return { ok: false, error: 'Device storage is full. Clear site data in your browser settings to keep saving.' };
  }
  const validation = manifest ? validateAgainstManifest(manifest) : null;
  for (const fn of importListeners) {
    try { fn({ payload, validation }); } catch { /* ignore listener errors */ }
  }
  return { ok: true, validation };
}

/** Parse and import a raw JSON string safely without throwing; surfaces visible notice on error. */
export function importAllStateJson(rawText, manifest = null) {
  let parsed;
  try {
    parsed = JSON.parse(String(rawText ?? ''));
  } catch {
    const error = 'Import failed: file is not valid JSON.';
    showStorageNotice(error, 'bad');
    return { ok: false, error };
  }
  const result = importAllState(parsed, manifest);
  if (!result.ok) {
    showStorageNotice(result.error || 'Import failed.', 'bad');
  } else {
    showStorageNotice('Progress imported.', 'good');
  }
  return result;
}
