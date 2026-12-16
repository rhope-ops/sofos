/**
 * Reactive global application state, SY0-801 / SY0-701 domain constants and
 * exam-version helpers, and subscriber notifications shared across Sofos UI.
 */

export const EXAM_VERSIONS = Object.freeze(['801', '701']);
export const DEFAULT_EXAM_VERSION = '801';

export const DOMAIN_NAMES_801 = Object.freeze({
  '1': 'General Security Concepts',
  '2': 'Threats, Vulnerabilities, and Attacks',
  '3': 'Security Architecture',
  '4': 'Security Operations',
  '5': 'Security Program Management and Oversight',
});

export const DOMAIN_NAMES_701 = Object.freeze({
  '1': 'General Security Concepts',
  '2': 'Threats, Vulnerabilities, and Mitigations',
  '3': 'Security Architecture',
  '4': 'Security Operations',
  '5': 'Security Program Management and Oversight',
});

export const DOMAIN_NAMES = DOMAIN_NAMES_801;

export const DOMAIN_WEIGHTS_801 = Object.freeze({
  '1': 0.16,
  '2': 0.24,
  '3': 0.19,
  '4': 0.27,
  '5': 0.14,
});

export const DOMAIN_WEIGHTS_701 = Object.freeze({
  '1': 0.12,
  '2': 0.22,
  '3': 0.18,
  '4': 0.28,
  '5': 0.20,
});

export const DOMAIN_WEIGHTS = DOMAIN_WEIGHTS_801;

export const SY0801_ONLY_OBJECTIVES = Object.freeze(new Set(['2.6']));
export const SY0801_ONLY_TERM_IDS = Object.freeze(new Set([
  'T1.3-022-M04',
  'T1.3-023-M08',
  'T2.3-004',
  'T2.3-007',
  'T2.4-019',
  'T2.5-028',
  'T2.5-030',
  'T4.1-039',
  'T4.6-006',
  'T4.6-013',
  'T5.5-029-M06',
  'T5.5-030-M06',
  'T5.5-030-M09',
  'T5.5-030-M10',
]));

export const SY0701_ONLY_TERM_IDS = Object.freeze(new Set([
  'T1.1-701',
  'T1.3-701',
  'T3.1-701',
  'T3.1-702',
  'T3.2-701',
  'T3.2-702',
  'T4.1-701',
  'T4.1-702',
  'T4.5-701',
  'T5.2-701',
]));

/** Normalize an exam version input to '701' or '801' (default '801'). */
export function normalizeExamVersion(version) {
  const s = String(version ?? '').trim().toUpperCase();
  return s === '701' || s === 'SY0-701' ? '701' : '801';
}

/** Return the formatted exam code label ('SY0-701' or 'SY0-801'). */
export function getExamLabel(version) {
  return normalizeExamVersion(version) === '701' ? 'SY0-701' : 'SY0-801';
}

/** Return the official domain weight map for the active exam version. */
export function getDomainWeights(version) {
  return normalizeExamVersion(version) === '701' ? DOMAIN_WEIGHTS_701 : DOMAIN_WEIGHTS_801;
}

/** Return the official domain title map for the active exam version. */
export function getDomainNames(version) {
  return normalizeExamVersion(version) === '701' ? DOMAIN_NAMES_701 : DOMAIN_NAMES_801;
}

/** Format official domain weights as a compact slash-separated percentage string. */
export function formatDomainWeightsPct(version) {
  const w = getDomainWeights(version);
  return `${['1', '2', '3', '4', '5'].map((d) => Math.round((w[d] || 0) * 100)).join('/')}%`;
}

// Extract the canonical term ID from an item or manifest metadata record.
function itemBaseTermId(item) {
  if (item.term_id) return String(item.term_id);
  if (typeof item.point === 'string' && item.point) {
    const dotIdx = item.point.lastIndexOf('.');
    return dotIdx > 0 ? item.point.slice(0, dotIdx) : item.point;
  }
  return '';
}

/** Return true when an item or manifest entry is eligible under the selected exam version. */
export function isItemEligibleForExamVersion(item, examVersion = DEFAULT_EXAM_VERSION) {
  if (!item || typeof item !== 'object') return false;
  const ver = normalizeExamVersion(examVersion);
  const baseTerm = itemBaseTermId(item);
  if (ver === '801') {
    if (item.only701 === true) return false;
    if (baseTerm && SY0701_ONLY_TERM_IDS.has(baseTerm)) return false;
    return true;
  }
  if (item.only801 === true) return false;
  if (item.objective && SY0801_ONLY_OBJECTIVES.has(String(item.objective))) return false;
  if (baseTerm && SY0801_ONLY_TERM_IDS.has(baseTerm)) return false;
  return true;
}

export const state = {
  screen: 'welcome',
  params: {},
  manifest: null,
  settings: null,
  stats: {},
  flags: [],
  session: null,
  exam: null,
  adaptive: null,
  navHistory: [],
  lastNonQuizRoute: null,
  nickname: '',
};

const listeners = new Set();

/** Register a state change listener and return an unsubscribe callback. */
export function subscribe(fn) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Notify all active subscribers with the current state snapshot. */
export function notify() {
  for (const fn of listeners) {
    try {
      fn(state);
    } catch {
      // Keep other subscribers running if one listener throws.
    }
  }
}

/** Merge a shallow patch object into global state and notify subscribers. */
export function setState(patch) {
  if (!patch || typeof patch !== 'object') return state;
  Object.assign(state, patch);
  notify();
  return state;
}
