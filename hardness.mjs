/**
 * Sofos empirical difficulty tier classification, visibility rules, and prism foil card styling.
 * Hides difficulty badges during live Exam and Adaptive modes, reveals post-answer by default
 * in Standard Quiz, and keeps a solid --sheet surface with reduced-motion static fallback.
 */

export const HARDNESS_TIERS = ['standard', 'challenging', 'hard', 'apex'];

const TIER_SET = new Set(HARDNESS_TIERS);
const TIER_LABELS = {
  challenging: 'Challenging',
  hard: 'Hard',
  apex: 'Apex',
};
const MIN_CALIBRATION_N = 50;

// Classify an item's empirical hardness metadata into standard, challenging, hard, apex, or null.
export function classifyHardness(meta) {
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
  if (typeof meta.n === 'number' && meta.n < MIN_CALIBRATION_N) {
    return null;
  }
  if (typeof meta.tier === 'string') {
    const lower = meta.tier.trim().toLowerCase();
    return TIER_SET.has(lower) ? lower : null;
  }
  if (typeof meta.missRate === 'number' && Number.isFinite(meta.missRate)) {
    if (meta.missRate < 0.30) {
      return 'standard';
    }
    if (meta.missRate < 0.50) {
      return 'challenging';
    }
    if (meta.missRate < 0.65) {
      return 'hard';
    }
    const lowerOk = meta.lowerBound === undefined || meta.lowerBound === null || meta.lowerBound >= 0.60;
    return !meta.anomaly && lowerOk ? 'apex' : 'hard';
  }
  return null;
}

// Determine whether a difficulty tier badge and foil border may be displayed for the current state.
export function shouldShowHardness(hardness, opts = {}) {
  const tier = classifyHardness(hardness);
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
  cardEl.classList.remove('hardness-card', 'hardness-challenging', 'hardness-hard', 'hardness-apex', 'hardness-static');
  cardEl.removeAttribute('data-hardness');
  cardEl.removeAttribute('data-hardness-surface');
  cardEl.removeAttribute('data-reduced-motion');
  const existing = cardEl.querySelector('.hardness-badge');
  if (existing) {
    existing.remove();
  }
}

// Apply metallic prism foil border classes and an accessible badge pill to a question card.
export function applyHardnessCard(cardEl, item, opts = {}) {
  if (!cardEl) {
    return null;
  }
  clearHardnessCard(cardEl);
  const tier = classifyHardness(item?.hardness);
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
  const label = TIER_LABELS[tier] || tier;
  const pct = typeof item?.hardness?.missRate === 'number'
    ? ` (${Math.round(item.hardness.missRate * 100)}% miss)`
    : '';
  const badge = doc.createElement('span');
  badge.className = `hardness-badge hardness-badge--${tier}`;
  badge.setAttribute('role', 'status');
  badge.setAttribute('aria-label', `Difficulty tier: ${label}${pct}`);
  badge.textContent = label;
  cardEl.prepend(badge);
  return tier;
}
