/**
 * Storage schema migration and polymorphic answer normalizer for Sofos local
 * persistence (single, choose-n, order, match, place, and integer scoreSumBp).
 */

export const SCHEMA_VERSION = 1;

/** Clamp a numeric score value to an integer basis-point range of 0..10000. */
export function clampScoreBp(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(10000, Math.round(num)));
}

/** Normalize a polymorphic learner response according to item format. */
export function normalizeAnswer(format, raw) {
  if (raw == null) return null;
  if (format === 'single') {
    if (Array.isArray(raw)) return raw.length ? String(raw[0]) : null;
    return typeof raw === 'string' && raw.length ? raw : null;
  }
  if (format === 'choose-n' || format === 'order') {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const entry of raw) {
      const id = String(entry ?? '').trim();
      if (id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }
  if (format === 'match' || format === 'place') {
    if (typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v != null && String(v).trim() !== '') out[String(k)] = String(v);
    }
    return out;
  }
  return raw;
}

/** Normalize one per-item statistics record to integer basis-point fields. */
export function normalizeStatRecord(rec) {
  if (!rec || typeof rec !== 'object') return null;
  const attempts = Math.max(0, Math.trunc(Number(rec.attempts) || 0));
  const assistedAttempts = Math.max(0, Math.trunc(Number(rec.assistedAttempts) || 0));
  const unassistedAttempts = Math.max(
    0,
    Math.trunc(Number(rec.unassistedAttempts ?? (attempts - assistedAttempts)) || 0),
  );
  let scoreSumBp = Number(rec.scoreSumBp);
  if (!Number.isFinite(scoreSumBp)) {
    const legacyCorrect = Math.max(0, Math.trunc(Number(rec.correct) || 0));
    scoreSumBp = legacyCorrect * 10000;
  }
  scoreSumBp = Math.max(0, Math.round(scoreSumBp));
  const lastScoreBp = clampScoreBp(rec.lastScoreBp ?? (attempts > 0 ? scoreSumBp / attempts : 0));
  const lastSeen = Number.isFinite(Number(rec.lastSeen)) ? Math.trunc(Number(rec.lastSeen)) : 0;
  const mode = typeof rec.mode === 'string' ? rec.mode : 'quiz';
  return { attempts, unassistedAttempts, assistedAttempts, scoreSumBp, lastScoreBp, lastSeen, mode };
}

/** Parse JSON safely from a storage backend without throwing. */
function readRaw(store, key) {
  try {
    const text = store.getItem(key);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/** Migrate stored Sofos records in place to SCHEMA_VERSION. */
export function migrateStorage(store) {
  if (!store || typeof store.getItem !== 'function') return { migrated: false, version: SCHEMA_VERSION };
  const current = Number(readRaw(store, 'sofos:schemaVersion') || 0);
  if (current >= SCHEMA_VERSION) return { migrated: false, version: current };
  const rawStats = readRaw(store, 'sofos:stats');
  if (rawStats && typeof rawStats === 'object' && !Array.isArray(rawStats)) {
    const clean = {};
    for (const [id, rec] of Object.entries(rawStats)) {
      const normalized = normalizeStatRecord(rec);
      if (normalized) clean[id] = normalized;
    }
    try {
      store.setItem('sofos:stats', JSON.stringify(clean));
    } catch {
      // Ignore quota errors during migration.
    }
  }
  try {
    store.setItem('sofos:schemaVersion', JSON.stringify(SCHEMA_VERSION));
  } catch {
    // Ignore quota errors during migration.
  }
  return { migrated: true, version: SCHEMA_VERSION };
}
