/**
 * Local persistence layer for Sofos using the `sofos:` key prefix, supporting
 * polymorphic answers, integer scoreSumBp stats, and manifest-only pruning.
 */

import { clampScoreBp, migrateStorage, normalizeAnswer, normalizeStatRecord, SCHEMA_VERSION } from './storage-migrate.mjs';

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
  schemaVersion: 'sofos:schemaVersion',
  nickname: 'sofos:nickname',
});

const memoryFallback = new Map();
let customBackend = null;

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
    return fallback;
  }
}

/** Serialize and store a JSON value under a `sofos:` key; returns success boolean. */
export function saveJson(key, val) {
  try {
    getBackend().setItem(prefixKey(key), JSON.stringify(val));
    return true;
  } catch {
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

/** Load the active quiz session if present. */
export function loadSession() {
  return normalizeSessionPayload(loadJson(KEYS.session, null));
}

/** Save the active quiz session with normalized polymorphic answers. */
export function saveSession(session) {
  return saveJson(KEYS.session, normalizeSessionPayload(session));
}

/** Clear the saved quiz session. */
export function clearSession() {
  removeKey(KEYS.session);
}

/** Load the active exam state if present. */
export function loadExam() {
  return normalizeSessionPayload(loadJson(KEYS.exam, null));
}

/** Save the active exam state. */
export function saveExam(exam) {
  return saveJson(KEYS.exam, normalizeSessionPayload(exam));
}

/** Clear the saved exam state. */
export function clearExam() {
  removeKey(KEYS.exam);
}

/** Load the active adaptive session if present. */
export function loadAdaptive() {
  return normalizeSessionPayload(loadJson(KEYS.adaptive, null));
}

/** Save the active adaptive session. */
export function saveAdaptive(adaptive) {
  return saveJson(KEYS.adaptive, normalizeSessionPayload(adaptive));
}

/** Clear the saved adaptive session. */
export function clearAdaptive() {
  removeKey(KEYS.adaptive);
}

/** Check whether a saved run's item list still exists in the manifest item index. */
function runHasStaleItems(run, validIds) {
  if (!run || typeof run !== 'object') return false;
  const list = Array.isArray(run.itemIds) ? run.itemIds : (Array.isArray(run.queue) ? run.queue : []);
  return list.some((id) => !validIds.has(String(id)));
}

/** Prune stale item IDs across stats, flags, and active runs using only manifest.items. */
export function validateAgainstManifest(manifest) {
  const itemsIndex = manifest?.items;
  const summary = { prunedStats: 0, prunedFlags: 0, clearedSession: false, clearedExam: false, clearedAdaptive: false };
  if (!itemsIndex || typeof itemsIndex !== 'object') return summary;
  const validIds = new Set(Object.keys(itemsIndex));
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
  list.unshift({
    id: cleanId,
    front: String(card.front || '').trim(),
    back: String(card.back || '').trim(),
    domain: card.domain ?? null,
    objective: card.objective ?? null,
    savedAt: Date.now(),
  });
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
    nickname: loadJson(KEYS.nickname, ''),
  };
}

/** Import a previously exported Sofos state payload and optionally validate against manifest. */
export function importAllState(payload, manifest = null) {
  if (!payload || typeof payload !== 'object') return { ok: false, error: 'Invalid payload' };
  if (payload.settings && typeof payload.settings === 'object') saveJson(KEYS.settings, payload.settings);
  if (payload.stats && typeof payload.stats === 'object') saveStats(payload.stats);
  if (Array.isArray(payload.flags)) saveJson(KEYS.flags, payload.flags.map(String));
  if (payload.flagDetails && typeof payload.flagDetails === 'object') saveJson(KEYS.flagDetails, payload.flagDetails);
  if (Array.isArray(payload.savedCards)) saveJson(KEYS.savedCards, payload.savedCards);
  if (payload.session) saveSession(payload.session);
  else clearSession();
  if (payload.exam) saveExam(payload.exam);
  else clearExam();
  if (payload.adaptive) saveAdaptive(payload.adaptive);
  else clearAdaptive();
  if (typeof payload.nickname === 'string') saveJson(KEYS.nickname, payload.nickname);
  saveJson(KEYS.schemaVersion, SCHEMA_VERSION);
  const validation = manifest ? validateAgainstManifest(manifest) : null;
  return { ok: true, validation };
}
