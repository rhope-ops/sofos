/**
 * Reactive global application state, SY0-801 domain constants, and subscriber
 * notification helpers shared across all Sofos UI screens and controllers.
 */

export const DOMAIN_NAMES = Object.freeze({
  '1': 'General Security Concepts',
  '2': 'Threats, Vulnerabilities, and Mitigations',
  '3': 'Security Architecture',
  '4': 'Security Operations',
  '5': 'Security Program Management and Oversight',
});

export const DOMAIN_WEIGHTS = Object.freeze({
  '1': 0.16,
  '2': 0.24,
  '3': 0.19,
  '4': 0.27,
  '5': 0.14,
});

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
  nickname: '',
  offlineStatus: { ready: false, downloading: false, done: 0, total: 0, error: null },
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
