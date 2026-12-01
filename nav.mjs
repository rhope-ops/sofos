/**
 * Client-side screen routing, back-stack history, and header chrome controller
 * for Sofos, enforcing live-exam navigation locks and accessible focus management.
 */

import { setState, state } from './app-state.mjs';
import { confirmDialog } from './setup-ui.mjs';
import { loadLastResult } from './storage.mjs';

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

// The header section each screen belongs to, as the reference design's SCREEN_OF: setup screens and Scholar sit under Mode,
// the screens where study happens under Study, and every results screen under Results.
export const SECTION_OF = {
  home: 'home', flagged: 'home',
  mode: 'mode', 'quiz-setup': 'mode', 'exam-setup': 'mode', 'adaptive-setup': 'mode', cards: 'mode', scholar: 'mode', exam: 'mode', adaptive: 'mode',
  quiz: 'quiz', glossary: 'quiz',
  results: 'results', 'exam-results': 'results', 'adaptive-results': 'results', 'missed-review': 'results', 'session-review': 'results',
};
const RESULT_SCREENS = new Set(['results', 'exam-results', 'adaptive-results']);
const HASH_ALLOWED_SCREENS = new Set([
  'welcome', 'home', 'flagged', 'mode', 'quiz-setup', 'quiz', 'results', 'missed-review', 'session-review',
  'exam-setup', 'exam-results', 'adaptive-setup', 'adaptive-results',
  'scholar', 'glossary', 'cards', 'settings', 'tutorial',
]);
const SWAP_ICON = '<svg class="ico" width="14" height="14" viewBox="1 1 14 14" aria-hidden="true" focusable="false"><path d="M2 4.75H14M11 1.75 14 4.75 11 7.75M14 11.25H2M5 8.25 2 11.25 5 14.25" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** Parse a URL hash string (e.g. `#scholar/SG-1.1-01` or `#home`) into `{ screen, params }`, or null if invalid. */
export function parseHashRoute(hash) {
  const clean = String(hash || '').replace(/^#\/?/, '').trim();
  if (!clean) return null;
  const [rawScreen, ...rest] = clean.split('/');
  const screen = decodeURIComponent(rawScreen || '').trim();
  if (!HASH_ALLOWED_SCREENS.has(screen)) return null;
  const params = {};
  if (rest.length > 0 && rest[0]) {
    const slug = decodeURIComponent(rest.join('/'));
    if (screen === 'scholar') params.guideId = slug;
    else if (screen === 'glossary') params.termId = slug;
    else params.id = slug;
  }
  return { screen, params };
}

/** Format a screen name and optional route params into a canonical `#screen[/id]` hash. */
export function formatHashRoute(screen, params = {}) {
  const name = String(screen || 'home').trim();
  const slug = params?.guideId || params?.termId || params?.id || '';
  if (slug) return `#${encodeURIComponent(name)}/${encodeURIComponent(String(slug))}`;
  return `#${encodeURIComponent(name)}`;
}

/** Push or replace browser hash history when running in a window environment. */
function syncBrowserHash(screen, params, { replace = false, fromPopstate = false } = {}) {
  if (fromPopstate || typeof globalThis.window === 'undefined') return;
  const win = globalThis.window;
  if (!win.history || !win.location) return;
  const nextHash = formatHashRoute(screen, params);
  if (win.location.hash === nextHash) return;
  try {
    const fn = replace ? win.history.replaceState : win.history.pushState;
    fn?.call(win.history, { screen, params }, '', nextHash);
  } catch {
    // Ignore history errors in restricted origins (e.g. opaque/sandboxed frames).
  }
}

/** True while a quiz session is open (started, not ended). */
const quizOpen = () => Boolean(
  state.session
  && !state.session.summary
  && (state.session.items?.length || state.session.itemIds?.length),
);

/** The screen the Study link opens, as the reference studyTarget: the last study screen if it can open, else the open
 * quiz, else the glossary (always available, so the Study link never greys out). */
export function studyTarget() {
  if (state.lastStudy === 'quiz' && quizOpen()) return 'quiz';
  if (state.lastStudy === 'glossary') return 'glossary';
  return quizOpen() ? 'quiz' : 'glossary';
}

/** The screen the Results link opens: the newest finished result (in-memory or persisted), else 'results'. */
export function resultsTarget() {
  const has = { results: Boolean(state.session?.summary), 'exam-results': Boolean(state.exam?.summary), 'adaptive-results': Boolean(state.adaptive?.summary) };
  if (state.lastResults && has[state.lastResults]) return state.lastResults;
  const inMemory = Object.keys(has).find((k) => has[k]);
  if (inMemory) return inMemory;
  const persisted = loadLastResult();
  if (persisted?.kind && RESULT_SCREENS.has(persisted.kind)) return persisted.kind;
  return 'results';
}

/** Sync the exam lock, the current section, the header links, and the header Resume link. */
function syncHeaderIndicators(screen) {
  if (typeof globalThis.document === 'undefined') return;
  const doc = globalThis.document;
  if (doc.documentElement) {
    if (LIVE_EXAM_SCREENS.has(screen)) doc.documentElement.dataset.exam = 'live';
    else delete doc.documentElement.dataset.exam;
  }
  const available = { quiz: Boolean(studyTarget()), results: true };
  for (const btn of doc.querySelectorAll?.('[data-screen-link]') || []) {
    const target = btn.getAttribute('data-screen-link');
    if (SECTION_OF[screen] === target) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
    const open = available[target] ?? true;
    btn.setAttribute('aria-disabled', String(!open));
    btn.title = '';
  }
  // Header Resume link (#context-link): shown while a quiz is open and another screen is on view.
  const ctx = doc.getElementById?.('context-link');
  if (ctx) {
    const show = quizOpen() && screen !== 'quiz' && !LIVE_EXAM_SCREENS.has(screen);
    ctx.hidden = !show;
    if (show) {
      ctx.dataset.tone = 'blue';
      ctx.innerHTML = `<span class="ctx-arrow">${SWAP_ICON}</span>Resume`;
      ctx.setAttribute('aria-label', 'Resume Quiz');
    }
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
  const memory = {};
  if (nextScreen === 'quiz' || nextScreen === 'glossary') memory.lastStudy = nextScreen;
  if (RESULT_SCREENS.has(nextScreen)) memory.lastResults = nextScreen;
  setState({ screen: nextScreen, params: nextParams, navHistory: history, ...memory });
  syncHeaderIndicators(nextScreen);
  syncBrowserHash(nextScreen, nextParams, opts);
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
  syncBrowserHash(target, params, { replace: true });
  if (routeListener) routeListener(target, params);
  return getCurrentRoute();
}

/** Wire header navigation links, settings drawer toggle, and hash/popstate routing on the root DOM. */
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
      if (LIVE_EXAM_SCREENS.has(state.screen) || btn.getAttribute('aria-disabled') === 'true') return;
      const link = btn.getAttribute('data-screen-link');
      const to = link === 'quiz' ? studyTarget() : link === 'results' ? resultsTarget() : link;
      if (to && to !== state.screen) navigate(to);
    });
  }
  bind(doc.getElementById?.('context-link'), 'click', () => {
    if (!LIVE_EXAM_SCREENS.has(state.screen) && quizOpen()) navigate('quiz');
  });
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
  bind(doc.getElementById?.('menu-reset'), 'click', () => {
    closeMenu();
    confirmDialog({
      label: 'This device',
      title: 'Delete local data',
      text: 'Deletes your nickname, sessions, exams, scores, settings, saved cards and review notes on this device. Export notes first: Diagnostics.',
      action: 'Delete',
      onConfirm: () => opts.onReset?.(),
    });
  });

  if (typeof globalThis.window !== 'undefined') {
    const handleHashNav = () => {
      if (LIVE_EXAM_SCREENS.has(state.screen)) {
        syncBrowserHash(state.screen, state.params, { replace: true });
        return;
      }
      const parsed = parseHashRoute(globalThis.window.location?.hash);
      if (parsed && parsed.screen !== state.screen) {
        navigate(parsed.screen, parsed.params, { replace: true, fromPopstate: true });
      }
    };
    bind(globalThis.window, 'popstate', handleHashNav);
    bind(globalThis.window, 'hashchange', handleHashNav);
  }

  syncHeaderIndicators(state.screen);
  return () => { for (const fn of cleanups) fn(); };
}
