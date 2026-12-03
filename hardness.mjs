/**
 * Sofos empirical difficulty tier classification, visibility rules, and centered pill badge.
 * Two-tier telemetry visual indicator:
 *   - "legendary" (golden): only 1 in 3 get it right (accuracy <= 1/3, missRate >= 2/3)
 *   - "mythic" (darker magenta): only 1 in 4 get it right (accuracy <= 0.25, missRate >= 0.75)
 * Hides difficulty badges during live Exam and Adaptive modes, and reveals a clean centered
 * pill post-answer by default in Standard Quiz with no card border or foil strip effects.
 *
 * Network: none (pure client UI classification and DOM helper).
 * Writes: none (mutates passed card DOM element only).
 * Credentials: none.
 */

export const HARDNESS_TIERS = ['standard', 'legendary', 'mythic'];

const TIER_SET = new Set(HARDNESS_TIERS);
const TIER_LABELS = {
  legendary: 'LEGENDARY',
  mythic: 'MYTHIC',
};
const TIER_ARIA_LABELS = {
  legendary: 'Legendary hard question',
  mythic: 'Mythic hard question',
};
const MIN_CALIBRATION_N = 50;
const LEGENDARY_MAX_ACCURACY = 1 / 3;
const MYTHIC_MAX_ACCURACY = 0.25;
const LEGENDARY_MIN_MISS = 2 / 3;
const MYTHIC_MIN_MISS = 0.75;

// Classify an item's empirical hardness metadata into standard, legendary, mythic, or null.
export function classifyHardness(meta, opts = {}) {
  if (!meta) {
    return null;
  }
  if (typeof meta === 'string') {
    const lower = meta.trim().toLowerCase();
    return TIER_SET.has(lower) ? lower : null;
  }
  if (typeof meta !== 'object') {
    return null;
  }
  if (meta.anomaly === true) {
    return 'standard';
  }
  const minN = typeof opts.minN === 'number' && Number.isFinite(opts.minN) ? opts.minN : MIN_CALIBRATION_N;
  if (typeof meta.n === 'number' && (!Number.isFinite(meta.n) || meta.n < minN)) {
    return null;
  }
  if (typeof meta.tier === 'string') {
    const lower = meta.tier.trim().toLowerCase();
    return TIER_SET.has(lower) ? lower : null;
  }
  if (typeof meta.accuracy === 'number' && Number.isFinite(meta.accuracy)) {
    if (meta.accuracy <= MYTHIC_MAX_ACCURACY) {
      return 'mythic';
    }
    if (meta.accuracy <= LEGENDARY_MAX_ACCURACY) {
      return 'legendary';
    }
    return 'standard';
  }
  if (typeof meta.missRate === 'number' && Number.isFinite(meta.missRate)) {
    if (meta.missRate >= MYTHIC_MIN_MISS) {
      return 'mythic';
    }
    if (meta.missRate >= LEGENDARY_MIN_MISS) {
      return 'legendary';
    }
    return 'standard';
  }
  return null;
}

// Determine whether a difficulty tier badge and foil border may be displayed for the current state.
export function shouldShowHardness(hardness, opts = {}) {
  const tier = classifyHardness(hardness, opts);
  if (!tier || tier === 'standard') {
    return false;
  }
  const mode = opts.mode || 'quiz';
  if (mode === 'exam' || mode === 'adaptive') {
    return false;
  }
  const pref = opts.preference || 'after';
  if (pref === 'off') {
    return false;
  }
  if (pref === 'always') {
    return true;
  }
  return Boolean(opts.answered);
}

// Detect whether the user prefers reduced motion so foil shimmer stays frozen.
function isReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// Clear any previous hardness classes, data attributes, and badge pills from a card element.
function clearHardnessCard(cardEl) {
  cardEl.classList.remove(
    'hardness-card',
    'hardness-legendary',
    'hardness-mythic',
    'hardness-challenging',
    'hardness-hard',
    'hardness-apex',
    'hardness-static',
  );
  cardEl.removeAttribute('data-hardness');
  cardEl.removeAttribute('data-hardness-surface');
  cardEl.removeAttribute('data-reduced-motion');
  const existing = cardEl.querySelector('.hardness-badge');
  if (existing) {
    existing.remove();
  }
}

// Apply golden (legendary) or darker-magenta (mythic) centered badge pill to a question card.
export function applyHardnessCard(cardEl, item, opts = {}) {
  if (!cardEl) {
    return null;
  }
  clearHardnessCard(cardEl);
  const tier = classifyHardness(item?.hardness, opts);
  if (!shouldShowHardness(tier, opts)) {
    return null;
  }
  const reduced = opts.reducedMotion !== undefined ? Boolean(opts.reducedMotion) : isReducedMotion();
  cardEl.classList.add('hardness-card', `hardness-${tier}`);
  if (reduced) {
    cardEl.classList.add('hardness-static');
  }
  cardEl.setAttribute('data-hardness', tier);
  cardEl.setAttribute('data-hardness-surface', 'sheet');
  cardEl.setAttribute('data-reduced-motion', String(reduced));
  const doc = cardEl.ownerDocument;
  const label = TIER_LABELS[tier] || tier.toUpperCase();
  const ariaLabel = TIER_ARIA_LABELS[tier] || `${label} hard question`;
  const badge = doc.createElement('span');
  badge.className = `hardness-badge hardness-badge--${tier}`;
  badge.setAttribute('role', 'status');
  badge.setAttribute('aria-label', ariaLabel);
  badge.textContent = label;
  const heading = cardEl.querySelector('.question-heading');
  const unitLbl = heading ? heading.querySelector('.unit-label') : null;
  if (heading && unitLbl && typeof heading.insertBefore === 'function') {
    heading.insertBefore(badge, unitLbl);
  } else if (heading) {
    heading.appendChild(badge);
  } else {
    cardEl.prepend(badge);
  }
  return tier;
}
