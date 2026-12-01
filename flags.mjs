/**
 * Bookmark and review-flag persistence for Sofos practice and exam items.
 * Stores unique item IDs under `sofos:flags` in local storage.
 */

import { KEYS, loadJson, saveJson } from './storage.mjs';

/** Load the deduplicated list of flagged item IDs from local storage. */
export function loadFlags() {
  const raw = loadJson(KEYS.flags, []);
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of raw) {
    const id = String(entry || '').trim();
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Toggle the flagged state of an item ID and return the new boolean flag state. */
export function toggleFlag(id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return false;
  const list = loadFlags();
  const idx = list.indexOf(cleanId);
  let flagged;
  if (idx >= 0) {
    list.splice(idx, 1);
    flagged = false;
  } else {
    list.push(cleanId);
    flagged = true;
  }
  saveJson(KEYS.flags, list);
  return flagged;
}

/** Check whether a given item ID is currently flagged. */
export function isFlagged(id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return false;
  return loadFlags().includes(cleanId);
}

/** Return a shallow copy of all currently flagged item IDs. */
export function getFlaggedIds() {
  return loadFlags();
}

/** Load the map of structured flag details keyed by item ID. */
export function loadAllFlagDetails() {
  const raw = loadJson(KEYS.flagDetails, {});
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
}

/** Return saved flag detail ({ questionFlag, answerIds, note, updatedAt }) for an item ID, or null. */
export function getFlagDetail(id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;
  const all = loadAllFlagDetails();
  return all[cleanId] || null;
}

/** Save structured flag details for an item ID and ensure the ID is in the flagged list. */
export function saveFlagDetail(id, detail = {}) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;
  const list = loadFlags();
  if (!list.includes(cleanId)) {
    list.push(cleanId);
    saveJson(KEYS.flags, list);
  }
  const all = loadAllFlagDetails();
  const record = {
    questionFlag: Boolean(detail.questionFlag),
    answerIds: Array.isArray(detail.answerIds) ? detail.answerIds.map(String) : [],
    note: String(detail.note || '').trim().slice(0, 2000),
    updatedAt: Date.now(),
  };
  all[cleanId] = record;
  saveJson(KEYS.flagDetails, all);
  return record;
}

/** Remove an item ID from both the flagged list and structured flag details. */
export function clearFlagDetail(id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return false;
  const list = loadFlags().filter((x) => x !== cleanId);
  saveJson(KEYS.flags, list);
  const all = loadAllFlagDetails();
  delete all[cleanId];
  saveJson(KEYS.flagDetails, all);
  return true;
}

/** Update only the personal study note for a flagged item ID, preserving existing flag metadata. */
export function updateFlagNote(id, note) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;
  const existing = getFlagDetail(cleanId) || { questionFlag: true, answerIds: [] };
  return saveFlagDetail(cleanId, {
    questionFlag: Boolean(existing.questionFlag),
    answerIds: Array.isArray(existing.answerIds) ? existing.answerIds : [],
    note: String(note || ''),
  });
}

/** Unflag an item ID and remove its stored personal note/details. */
export function unflagItem(id) {
  return clearFlagDetail(id);
}

/** Return all flagged items joined with their stored flag details ({ id, detail }). */
export function getFlaggedEntries() {
  const ids = loadFlags();
  const details = loadAllFlagDetails();
  return ids.map((id) => ({
    id,
    detail: details[id] || { questionFlag: false, answerIds: [], note: '', updatedAt: 0 },
  }));
}
