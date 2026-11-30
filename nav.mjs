/**
 * Client-side screen routing, back-stack history, and header chrome controller
 * for Sofos, enforcing live-exam navigation locks and accessible focus management.
 */

import { setState, state } from './app-state.mjs';

const LIVE_EXAM_SCREENS = new Set(['exam', 'adaptive']);
let routeListener = null;

/** Register a route change callback invoked whenever `navigate` or `goBack` runs. */
export function onRouteChange(fn) {
  routeListener = typeof fn === 'function' ? fn : null;
}

/** Return the active screen name and parameters snapshot. */
export function getCurrentRoute() {
  return { screen: state.screen, params: { ...(state.params || {}) } };
}

/** Sync the document exam-lock attribute and primary nav active indicators. */
function syncHeaderIndicators(screen) {
  if (typeof globalThis.document === 'undefined') return;
  const root = globalThis.document.documentElement;
  if (root) {
    if (LIVE_EXAM_SCREENS.has(screen)) root.dataset.exam = 'live';
    else delete root.dataset.exam;
  }
  const MODE_SCREENS = new Set(['mode', 'exam-setup', 'adaptive-setup', 'cards', 'glossary', 'scholar']);
  const STUDY_SCREENS = new Set(['quiz', 'quiz-setup']);
  const links = globalThis.document.querySelectorAll?.('[data-screen-link]') || [];
  for (const btn of links) {
    const target = btn.getAttribute('data-screen-link');
    const isActive = target === screen
      || (target === 'mode' && MODE_SCREENS.has(screen))
      || (target === 'quiz' && STUDY_SCREENS.has(screen));
    if (isActive) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
}

/** Navigate to a target screen with optional route parameters and history push. */
export function navigate(screen, params = {}, opts = {}) {
  const nextScreen = String(screen || 'home');
  const nextParams = params && typeof params === 'object' ? { ...params } : {};
  const history = Array.isArray(state.navHistory) ? [...state.navHistory] : [];
  if (!opts.replace && state.screen && state.screen !== nextScreen) {
    history.push({ screen: state.screen, params: { ...(state.params || {}) } });
    if (history.length > 30) history.shift();
  }
  setState({ screen: nextScreen, params: nextParams, navHistory: history });
  syncHeaderIndicators(nextScreen);
  if (routeListener) routeListener(nextScreen, nextParams);
  return getCurrentRoute();
}

/** Return to the previous screen in navigation history, or fallback to `home`. */
export function goBack(fallback = 'home') {
  const history = Array.isArray(state.navHistory) ? [...state.navHistory] : [];
  const prev = history.pop();
  const target = prev ? prev.screen : fallback;
  const params = prev ? prev.params : {};
  setState({ screen: target, params, navHistory: history });
  syncHeaderIndicators(target);
  if (routeListener) routeListener(target, params);
  return getCurrentRoute();
}

/** Wire header navigation links, settings drawer toggle, and theme switch on the root DOM. */
export function renderChrome(root, opts = {}) {
  const doc = root || (typeof globalThis.document !== 'undefined' ? globalThis.document : null);
  if (!doc) return () => {};
  const cleanups = [];
  // Bind an event listener and register its cleanup callback.
  const bind = (el, evt, fn) => {
    if (!el) return;
    el.addEventListener(evt, fn);
    cleanups.push(() => el.removeEventListener(evt, fn));
  };
  const homeLink = doc.getElementById?.('home');
  bind(homeLink, 'click', (e) => {
    e.preventDefault();
    if (!LIVE_EXAM_SCREENS.has(state.screen)) navigate('home');
  });
  for (const btn of doc.querySelectorAll?.('[data-screen-link]') || []) {
    bind(btn, 'click', () => {
      if (!LIVE_EXAM_SCREENS.has(state.screen)) navigate(btn.getAttribute('data-screen-link'));
    });
  }
  const toggle = doc.getElementById?.('tools-toggle');
  const panel = doc.getElementById?.('tools-panel');
  // Collapse the header settings drawer and update aria-expanded.
  const closeMenu = () => {
    if (panel) panel.hidden = true;
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  };
  bind(toggle, 'click', () => {
    if (!panel) return;
    const nextOpen = panel.hidden;
    panel.hidden = !nextOpen;
    toggle.setAttribute('aria-expanded', String(nextOpen));
  });
  bind(doc.getElementById?.('menu-settings'), 'click', () => { closeMenu(); navigate('settings'); });
  bind(doc.getElementById?.('menu-tutorial'), 'click', () => { closeMenu(); navigate('tutorial', { replay: true }); });
  bind(doc.getElementById?.('menu-offline'), 'click', () => { closeMenu(); opts.onOfflinePack?.(); });
  bind(doc.getElementById?.('menu-diagnostics'), 'click', () => { closeMenu(); opts.onDiagnostics?.(); });
  bind(doc.getElementById?.('menu-reset'), 'click', () => { closeMenu(); opts.onReset?.(); });
  syncHeaderIndicators(state.screen);
  return () => { for (const fn of cleanups) fn(); };
}
