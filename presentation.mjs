/**
 * Deterministic option and PBQ token presentation shuffling for Sofos.
 * Maps rendered screen positions back to canonical item IDs so scoring and
 * telemetry pick/missMask values are always recorded in canonical form.
 */

/**
 * Compute a 32-bit FNV-1a hash seed from an arbitrary string or number.
 * @param {string|number} value Seed input.
 * @returns {number} Unsigned 32-bit integer seed.
 */
export function hashSeed(value) {
  const text = String(value ?? 'sofos');
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Create a deterministic Mulberry32 PRNG returning floats in [0, 1).
 * @param {number|string} seed Numeric or string seed.
 * @returns {function(): number} PRNG function.
 */
export function createRng(seed) {
  let state = typeof seed === 'number' ? (seed >>> 0) : hashSeed(seed);
  return function nextRandom() {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Return a Fisher-Yates shuffled shallow copy of an array using rng.
 * @param {Array} list Source array.
 * @param {function(): number} rng Random number generator.
 * @returns {Array} Shuffled copy.
 */
export function shuffleList(list, rng = Math.random) {
  const copy = Array.isArray(list) ? list.slice() : [];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

// Shuffle order steps while avoiding starting in the exact solved key order.
function shuffleOrderSteps(steps, key, rng) {
  const shuffled = shuffleList(steps, rng);
  if (shuffled.length > 1 && Array.isArray(key)) {
    const same = shuffled.every((s, idx) => s.id === key[idx]);
    if (same) {
      const first = shuffled[0];
      shuffled[0] = shuffled[1];
      shuffled[1] = first;
    }
  }
  return shuffled;
}

/**
 * Build a deterministic presentation wrapper for an item, shuffling options
 * or PBQ draggable tokens/targets while preserving canonical ID mappings.
 * @param {object} item Public item object.
 * @param {string|number} seed Seed combining session ID and item ID.
 * @returns {object} Presentation metadata with displayed lists and ID maps.
 */
export function presentItem(item, seed = item?.id || 'sofos') {
  const rng = createRng(seed);
  const format = item?.format || 'single';
  const base = { itemId: item?.id || '', format, posToId: {}, idToPos: {} };
  if (format === 'single' || format === 'choose-n') {
    const answers = shuffleList(item.answers || [], rng);
    answers.forEach((ans, idx) => {
      base.posToId[idx] = ans.id;
      base.idToPos[ans.id] = idx;
    });
    return { ...base, answers };
  }
  if (format === 'order') {
    const steps = shuffleOrderSteps(item.steps || [], item.key, rng);
    steps.forEach((st, idx) => {
      base.posToId[idx] = st.id;
      base.idToPos[st.id] = idx;
    });
    return { ...base, steps };
  }
  if (format === 'match') {
    const right = shuffleList(item.right || [], rng);
    right.forEach((opt, idx) => {
      base.posToId[idx] = opt.id;
      base.idToPos[opt.id] = idx;
    });
    return { ...base, left: (item.left || []).slice(), right };
  }
  if (format === 'place') {
    const tokens = shuffleList(item.tokens || [], rng);
    tokens.forEach((tok, idx) => {
      base.posToId[idx] = tok.id;
      base.idToPos[tok.id] = idx;
    });
    return { ...base, slots: (item.slots || []).slice(), tokens };
  }
  return base;
}

/**
 * Map a display position index (0-based) or canonical ID back to canonical ID.
 * @param {object} presentation Result from presentItem().
 * @param {number|string|null} value Display index or canonical ID.
 * @returns {string|null} Canonical ID or null.
 */
export function resolveCanonicalId(presentation, value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (typeof value === 'number' && presentation?.posToId) {
    return presentation.posToId[value] ?? null;
  }
  const str = String(value);
  if (presentation?.idToPos && Object.prototype.hasOwnProperty.call(presentation.idToPos, str)) {
    return str;
  }
  if (/^\d+$/.test(str) && presentation?.posToId) {
    return presentation.posToId[Number(str)] ?? null;
  }
  return str;
}

/**
 * Normalize a raw UI response into canonical IDs using the item presentation.
 * @param {object} item Public item object.
 * @param {object} presentation Presentation object from presentItem().
 * @param {*} response Raw response from UI (indices or canonical IDs).
 * @returns {*} Canonical response ready for scoreItem().
 */
export function canonicalizeResponse(item, presentation, response) {
  const format = item?.format || 'single';
  if (format === 'single') {
    const raw = Array.isArray(response) ? response[0] : (response?.choice ?? response);
    return resolveCanonicalId(presentation, raw);
  }
  if (format === 'choose-n' || format === 'order') {
    const arr = Array.isArray(response) ? response : [];
    return arr.map((v) => resolveCanonicalId(presentation, v)).filter(Boolean);
  }
  if (format === 'match' || format === 'place') {
    const out = {};
    if (response && typeof response === 'object') {
      for (const [k, v] of Object.entries(response)) {
        out[k] = resolveCanonicalId(presentation, v);
      }
    }
    return out;
  }
  return response;
}

/** Parse one or more public reference citations from an item into an array of trimmed strings. */
export function parseItemReferences(item) {
  if (Array.isArray(item?.ref_labels) && item.ref_labels.length) {
    return item.ref_labels.map((r) => String(r || '').trim()).filter(Boolean);
  }
  const raw = String(item?.ref_label || '').trim();
  if (!raw) return [];
  return raw.split(/\s*;\s*/).map((s) => s.trim()).filter(Boolean);
}
