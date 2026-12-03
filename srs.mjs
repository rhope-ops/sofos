/**
 * Persistent Leitner / FSRS-lite spaced-repetition scheduler for Sofos flashcards.
 * Stores compact per-card scheduling state under `localStorage['sofos:srs']`
 * and degrades safely when storage is unavailable or corrupted.
 */

import { loadJson, saveJson, removeKey } from './storage.mjs';

export const SRS_KEY = 'sofos:srs';
const DAY_MS = 86_400_000;
const MIN_EASE = 1.3;
const MAX_EASE = 3.0;
const DEFAULT_EASE = 2.5;
const KNOWN_INTERVAL_DAYS = 30;

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function toFiniteNumber(val, fallback) {
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

/** Normalize one raw SRS card record into a clean, bounded shape. */
function normalizeRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const box = clamp(Math.trunc(toFiniteNumber(raw.box, 0)), 0, 5);
  const intervalDays = Math.max(0, toFiniteNumber(raw.intervalDays, 0));
  const ease = clamp(toFiniteNumber(raw.ease, DEFAULT_EASE), MIN_EASE, MAX_EASE);
  const dueAt = Math.max(0, Math.trunc(toFiniteNumber(raw.dueAt, 0)));
  const reps = Math.max(0, Math.trunc(toFiniteNumber(raw.reps, 0)));
  const lapses = Math.max(0, Math.trunc(toFiniteNumber(raw.lapses, 0)));
  const known = Boolean(raw.known);
  const lastAt = Math.max(0, Math.trunc(toFiniteNumber(raw.lastAt, 0)));
  return { box, intervalDays, ease, dueAt, reps, lapses, known, lastAt };
}

/**
 * Load the persisted SRS map `{ [cardId]: record }` from `localStorage['sofos:srs']`.
 * Safely returns `{}` on corrupted JSON or malformed entries.
 */
export function loadSrs() {
  try {
    const raw = loadJson(SRS_KEY, {});
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const clean = {};
    for (const [id, rec] of Object.entries(raw)) {
      const key = String(id || '').trim();
      if (!key) continue;
      const norm = normalizeRecord(rec);
      if (norm) clean[key] = norm;
    }
    return clean;
  } catch {
    return {};
  }
}

/** Persist the SRS map to `localStorage['sofos:srs']`. */
export function saveSrs(map) {
  try {
    const safe = map && typeof map === 'object' && !Array.isArray(map) ? map : {};
    return saveJson(SRS_KEY, safe);
  } catch {
    return false;
  }
}

/** Return the normalized SRS record for a card, or a fresh unreviewed default. */
export function getCardState(cardId, srsMap = null) {
  const id = String(cardId || '').trim();
  const map = srsMap || loadSrs();
  const existing = id ? normalizeRecord(map[id]) : null;
  return existing || {
    box: 0,
    intervalDays: 0,
    ease: DEFAULT_EASE,
    dueAt: 0,
    reps: 0,
    lapses: 0,
    known: false,
    lastAt: 0,
  };
}

// Compute the next SRS schedule record for a rating without persisting it.
function computeNextSchedule(prev, rating, ts) {
  const action = String(rating || 'good').toLowerCase();
  let { box, intervalDays, ease, reps, lapses, known } = prev;
  if (action === 'again') {
    box = 0;
    reps = 0;
    intervalDays = 0;
    ease = clamp(Number((ease - 0.2).toFixed(2)), MIN_EASE, MAX_EASE);
    lapses += 1;
    known = false;
  } else if (action === 'hard') {
    box = Math.max(1, box);
    intervalDays = intervalDays > 0 ? Math.max(1, Math.round(intervalDays * 1.2)) : 1;
    ease = clamp(Number((ease - 0.15).toFixed(2)), MIN_EASE, MAX_EASE);
    reps += 1;
    known = false;
  } else if (action === 'known') {
    box = 5;
    intervalDays = KNOWN_INTERVAL_DAYS;
    reps = Math.max(reps, 1);
    known = true;
  } else if (action === 'easy') {
    box = Math.min(5, box + 2);
    intervalDays = reps === 0 ? 4 : Math.max(4, Math.round(Math.max(intervalDays, 3) * ease * 1.3));
    ease = clamp(Number((ease + 0.15).toFixed(2)), MIN_EASE, MAX_EASE);
    reps += 1;
    known = box >= 4;
  } else {
    // Default / 'good': re-climb learning ladder and gradually recover ease after lapses.
    box = clamp(box + 1, 1, 5);
    if (reps >= 2) {
      ease = clamp(Number((ease + 0.05).toFixed(2)), MIN_EASE, MAX_EASE);
    }
    if (reps === 0) intervalDays = 1;
    else if (reps === 1) intervalDays = 3;
    else intervalDays = Math.max(intervalDays + 1, Math.round(Math.max(intervalDays, 3) * ease));
    reps += 1;
    known = box >= 4;
  }
  return {
    box,
    intervalDays,
    ease,
    dueAt: ts + Math.round(intervalDays * DAY_MS),
    reps,
    lapses,
    known,
    lastAt: ts,
  };
}

// Format a numeric interval in days into a compact label for SRS rating buttons.
function formatIntervalDays(days) {
  const d = Math.max(0, Math.round(Number(days) || 0));
  if (d <= 0) return 'Now';
  if (d < 60) return `${d}d`;
  if (d < 365) return `${Math.round(d / 30)}mo`;
  return `${Math.round(d / 365)}y`;
}

/**
 * Preview the next scheduled interval label for each rating button (`again`, `hard`, `good`, `easy`).
 * @param {string} cardId Card identifier.
 * @param {object|null} [srsMap] Optional preloaded SRS map.
 * @returns {{ again: string, hard: string, good: string, easy: string }} Short formatted interval labels.
 */
export function previewIntervals(cardId, srsMap = null) {
  const prev = getCardState(cardId, srsMap);
  const now = 0;
  return {
    again: formatIntervalDays(computeNextSchedule(prev, 'again', now).intervalDays),
    hard: formatIntervalDays(computeNextSchedule(prev, 'hard', now).intervalDays),
    good: formatIntervalDays(computeNextSchedule(prev, 'good', now).intervalDays),
    easy: formatIntervalDays(computeNextSchedule(prev, 'easy', now).intervalDays),
  };
}

/**
 * Apply a spaced-repetition rating (`again` | `hard` | `good` | `easy` | `known`)
 * to a card, persist the updated schedule, and return the new record.
 */
export function rateCard(cardId, rating, now = Date.now()) {
  const id = String(cardId || '').trim();
  if (!id) return null;
  const ts = Math.max(0, Math.trunc(toFiniteNumber(now, Date.now())));
  const map = loadSrs();
  const prev = getCardState(id, map);
  const next = computeNextSchedule(prev, rating, ts);
  map[id] = next;
  saveSrs(map);
  return next;
}

/** Return true when a card is unreviewed or its due timestamp has elapsed. */
export function isDue(cardId, now = Date.now(), srsMap = null) {
  const id = String(cardId || '').trim();
  if (!id) return false;
  const map = srsMap || loadSrs();
  const rec = normalizeRecord(map[id]);
  if (!rec) return true;
  const ts = Math.max(0, Math.trunc(toFiniteNumber(now, Date.now())));
  return rec.dueAt <= ts;
}

/** Return true when a card is currently marked known. */
export function isKnown(cardId, srsMap = null) {
  const id = String(cardId || '').trim();
  if (!id) return false;
  const map = srsMap || loadSrs();
  return Boolean(normalizeRecord(map[id])?.known);
}

/**
 * Filter a list of cards to those currently due, prioritizing lapsed/overdue
 * cards ahead of never-reviewed cards.
 */
export function getDueCards(cards = [], now = Date.now(), srsMap = null) {
  const list = Array.isArray(cards) ? cards : [];
  const map = srsMap || loadSrs();
  const ts = Math.max(0, Math.trunc(toFiniteNumber(now, Date.now())));
  const due = list.filter((c) => c && c.id && isDue(c.id, ts, map));
  return due.sort((a, b) => {
    const ra = normalizeRecord(map[a.id]);
    const rb = normalizeRecord(map[b.id]);
    const aReviewed = Boolean(ra && ra.lastAt > 0);
    const bReviewed = Boolean(rb && rb.lastAt > 0);
    if (aReviewed && !bReviewed) return -1;
    if (!aReviewed && bReviewed) return 1;
    if (aReviewed && bReviewed) return ra.dueAt - rb.dueAt;
    return 0;
  });
}

/** Compute mastery counts (`total`, `known`, `due`, `learning`, `newCount`, `reviewed`) for a card set. */
export function getMasterySummary(cards = [], now = Date.now(), srsMap = null) {
  const list = Array.isArray(cards) ? cards : [];
  const map = srsMap || loadSrs();
  const ts = Math.max(0, Math.trunc(toFiniteNumber(now, Date.now())));
  let known = 0;
  let due = 0;
  let learning = 0;
  let newCount = 0;
  let reviewed = 0;
  for (const card of list) {
    if (!card || !card.id) continue;
    const rec = normalizeRecord(map[card.id]);
    if (!rec) {
      newCount += 1;
      due += 1;
      continue;
    }
    reviewed += 1;
    if (rec.known) known += 1;
    else learning += 1;
    if (rec.dueAt <= ts) due += 1;
  }
  return { total: list.length, known, due, learning, newCount, reviewed };
}

/** Explicitly toggle a card as known (fixed 30d interval, non-compounding) or unknown (immediately due). */
export function markKnown(cardId, knownFlag = true, now = Date.now()) {
  const id = String(cardId || '').trim();
  if (!id) return null;
  const ts = Math.max(0, Math.trunc(toFiniteNumber(now, Date.now())));
  const map = loadSrs();
  const prev = getCardState(id, map);
  const flag = Boolean(knownFlag);
  const intervalDays = flag ? KNOWN_INTERVAL_DAYS : 0;
  const next = {
    box: flag ? 5 : 0,
    intervalDays,
    ease: prev.ease,
    dueAt: flag ? ts + intervalDays * DAY_MS : ts,
    reps: flag ? Math.max(prev.reps, 1) : 0,
    lapses: prev.lapses,
    known: flag,
    lastAt: ts,
  };
  map[id] = next;
  saveSrs(map);
  return next;
}

/** Clear all persisted spaced-repetition scheduling state. */
export function resetSrs() {
  removeKey(SRS_KEY);
}
