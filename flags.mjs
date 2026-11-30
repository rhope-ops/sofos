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
