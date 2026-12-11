/**
 * Client-side screen routing, back-stack history, and header chrome controller
 * for Sofos, enforcing live-exam navigation locks and accessible focus management.
 */

import { setState, state, subscribe } from './app-state.mjs';
import { loadLastResult } from './storage.mjs';

const LIVE_EXAM_SCREENS = new Set(['exam', 'adaptive']);
const NON_FLIP_SCREENS = new Set(['quiz', 'quiz-setup', 'exam', 'adaptive', 'welcome', 'tutorial']);
const FLIP_LABELS = Object.freeze({
  home: 'Home',
  practice: 'Practice',
  learn: 'Learn',
  'exam-hub': 'Exam',
  mode: 'Practice',
  'quiz-setup': 'Quiz',
  results: 'Results',
  'exam-setup': 'Exam',
  'exam-results': 'Results',
  'adaptive-setup': 'Adaptive',
  'adaptive-results': 'Results',
  'missed-review': 'Review',
  'session-review': 'Review',
  scholar: 'Scholar',
  cheatsheets: 'Sheets',
  glossary: 'Glossary',
  cards: 'Cards',
  drill: 'Drill',
  flagged: 'Flagged',
  settings: 'Settings',
});
const SWAP_ICON = '<svg class="ico ctx-arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M2 4.75H14M11 1.75 14 4.75 11 7.75M14 11.25H2M5 8.25 2 11.25 5 14.25" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
let routeListener = null;

/** Register a route change callback invoked whenever `navigate` or `goBack` runs. */
export function onRouteChange(fn) {
  routeListener = typeof fn === 'function' ? fn : null;
}

/** Return the active screen name and parameters snapshot. */
export function getCurrentRoute() {
  return { screen: state.screen, params: { ...(state.params || {}) } };
}

// 4-Pillar Purpose Nav ownership: Home (readiness, results, flagged), Practice (quiz, cards, drill),
// Learn (scholar, glossary, cheat sheets), and Exam (practice exam, adaptive exam).
export const SECTION_OF = {
  home: 'home', flagged: 'home', results: 'home', 'exam-results': 'home', 'adaptive-results': 'home', 'missed-review': 'home', 'session-review': 'home',
  practice: 'practice', mode: 'practice', 'quiz-setup': 'practice', quiz: 'practice', cards: 'practice', drill: 'practice',
  learn: 'learn', scholar: 'learn', glossary: 'learn', cheatsheets: 'learn',
  'exam-hub': 'exam-hub', 'exam-setup': 'exam-hub', exam: 'exam-hub', 'adaptive-setup': 'exam-hub', adaptive: 'exam-hub',
};
const RESULT_SCREENS = new Set(['results', 'exam-results', 'adaptive-results']);
const HASH_ALLOWED_SCREENS = new Set([
  'welcome', 'home', 'flagged', 'practice', 'learn', 'exam-hub', 'mode', 'quiz-setup', 'quiz', 'results', 'missed-review', 'session-review',
  'exam-setup', 'exam-results', 'adaptive-setup', 'adaptive-results',
  'scholar', 'cheatsheets', 'glossary', 'cards', 'drill', 'settings', 'tutorial',
]);

/** Parse a URL hash string (e.g. `#scholar/SG-1.1-01`, `#cheatsheets/ports`, or `#home`) into `{ screen, params }`, or null if invalid. */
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
    else if (screen === 'cheatsheets') params.tab = slug;
    else params.id = slug;
  }
  return { screen, params };
}

/** Format a screen name and optional route params into a canonical `#screen[/id]` hash. */
export function formatHashRoute(screen, params = {}) {
  const name = String(screen || 'home').trim();
  const slug = params?.guideId || params?.termId || params?.tab || params?.id || '';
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

/** The screen the Study link opens: return to an open quiz if on Glossary or lastStudy was quiz, else glossary. */
export function studyTarget() {
  if (state.screen === 'glossary' && quizOpen()) return 'quiz';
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

/** Resolve the quick-flip context target (`#context-link`) between active Quiz and the last non-quiz screen. */
export function contextFlipTarget(currentScreen = state.screen) {
  if (LIVE_EXAM_SCREENS.has(currentScreen) || currentScreen === 'tutorial' || currentScreen === 'welcome' || !quizOpen()) return null;
  if (currentScreen !== 'quiz') {
    return { screen: 'quiz', params: {}, label: 'Resume', ariaLabel: 'Resume Quiz', tone: 'blue' };
  }
  const last = state.lastNonQuizRoute;
  if (!last || !last.screen || NON_FLIP_SCREENS.has(last.screen)) return null;
  const shortName = FLIP_LABELS[last.screen] || 'Back';
  let tone = 'blue';
  if (['learn', 'scholar', 'glossary', 'cheatsheets'].includes(last.screen)) tone = 'scholar';
  else if (['exam-hub', 'exam-setup'].includes(last.screen)) tone = 'violet';
  else if (last.screen === 'adaptive-setup') tone = 'gold';
  return {
    screen: last.screen,
    params: { ...(last.params || {}) },
    label: shortName,
    ariaLabel: `Return to ${shortName}`,
    tone,
  };
}

/** Sync the `#context-link` quick-flip button visibility, label, and tone. */
export function syncContextLink(screen = state.screen, doc = globalThis.document) {
  const btn = doc?.getElementById?.('context-link');
  if (!btn) return;
  const target = contextFlipTarget(screen);
  btn.hidden = !target;
  if (!target) {
    btn.innerHTML = '';
    delete btn.dataset.tone;
    delete btn.dataset.context;
    btn.removeAttribute('aria-label');
    return;
  }
  btn.dataset.tone = target.tone;
  btn.dataset.context = target.screen;
  btn.innerHTML = `${SWAP_ICON}<span>${target.label}</span>`;
  btn.setAttribute('aria-label', target.ariaLabel);
  btn.title = target.ariaLabel;
}

/** Sync the exam/tutorial chrome lock, the active pillar tab, the settings indicator, and the quick-flip button. */
function syncHeaderIndicators(screen) {
  if (typeof globalThis.document === 'undefined') return;
  const doc = globalThis.document;
  if (doc.documentElement) {
    if (LIVE_EXAM_SCREENS.has(screen)) doc.documentElement.dataset.exam = 'live';
    else delete doc.documentElement.dataset.exam;
    if (screen === 'tutorial') doc.documentElement.dataset.tutorial = 'active';
    else delete doc.documentElement.dataset.tutorial;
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
  const settingsBtn = doc.getElementById?.('settings-btn');
  if (settingsBtn) {
    if (screen === 'settings') settingsBtn.setAttribute('aria-current', 'page');
    else settingsBtn.removeAttribute('aria-current');
  }
  syncContextLink(screen, doc);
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
  if (!NON_FLIP_SCREENS.has(nextScreen)) {
    memory.lastNonQuizRoute = { screen: nextScreen, params: nextParams };
  } else if (nextScreen === 'quiz' && state.screen && !NON_FLIP_SCREENS.has(state.screen)) {
    memory.lastNonQuizRoute = { screen: state.screen, params: { ...(state.params || {}) } };
  }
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
  const memory = !NON_FLIP_SCREENS.has(target)
    ? { lastNonQuizRoute: { screen: target, params: { ...params } } }
    : {};
  setState({ screen: target, params, navHistory: history, ...memory });
  syncHeaderIndicators(target);
  syncBrowserHash(target, params, { replace: true });
  if (routeListener) routeListener(target, params);
  return getCurrentRoute();
}

const PHONE_QUERY = '(max-width: 640px)';
const NARROW_OR_SHORT_QUERY = '(max-width: 640px), (max-height: 520px)';
const TOP_REVEAL = 48;
const INTENT_MS = 1000;
let navScrollState = { lastY: 0, upRun: 0, intentUpAt: 0 };

/** Measure header height and its collapsible top row on phones, storing CSS custom properties on `:root`. */
export function measureHeaderRows(doc = globalThis.document) {
  if (!doc) return { headerHeight: 64, topRow: 56 };
  const header = doc.getElementById?.('app-header') || doc.querySelector?.('header');
  if (!header) return { headerHeight: 64, topRow: 56 };
  const h = Math.round(header.getBoundingClientRect?.().height || 64);
  const screensRow = header.querySelector?.('.screens');
  const screensH = screensRow ? Math.round(screensRow.getBoundingClientRect?.().height || 44) : 44;
  const topRow = Math.max(0, h - screensH);
  const root = doc.documentElement;
  if (root?.style) {
    root.style.setProperty('--header-height', `${h}px`);
    if (topRow > 0) root.style.setProperty('--top-row', `${topRow}px`);
  }
  return { headerHeight: h, topRow };
}

/** Toggle mobile `header.nav-only` (hides the top logo/gear row while keeping screen tabs sticky). */
export function navOnly(on, doc = globalThis.document) {
  if (!doc || typeof globalThis.window === 'undefined') return false;
  const isPhone = Boolean(globalThis.window.matchMedia?.(PHONE_QUERY)?.matches);
  const header = doc.getElementById?.('app-header') || doc.querySelector?.('header');
  if (!header) return false;
  const panel = doc.getElementById?.('tools-panel');
  const menuOpen = Boolean(panel && !panel.hidden);
  const lockedChrome = doc.documentElement?.dataset?.exam === 'live'
    || doc.documentElement?.dataset?.tutorial === 'active';
  const next = Boolean(on && isPhone && !menuOpen && !lockedChrome);
  measureHeaderRows(doc);
  header.classList.toggle('nav-only', next);
  return next;
}

/** Return the visible sticky header cover height in px (accounting for `header.nav-only` on phones). */
export function headerCover(doc = globalThis.document) {
  const { headerHeight, topRow } = measureHeaderRows(doc);
  const header = doc?.getElementById?.('app-header') || doc?.querySelector?.('header');
  if (header?.classList?.contains('nav-only')) {
    return Math.max(0, headerHeight - topRow);
  }
  return headerHeight;
}

/**
 * Pan the viewport to the active question sheet and its answers:
 * - On phones/short viewports: collapses the top header row (`navOnly(true)`), resets scroll to 0 before
 *   measuring so sticky pins never skew the offset, and scrolls `.question-focus` right under the sticky bar.
 * - On desktop: centers `.q-sheet` through `.navrow` in the space beneath the sticky header.
 */
export function positionStudyQuestion(sec, { instant = true } = {}) {
  if (typeof globalThis.window === 'undefined' || typeof globalThis.document === 'undefined' || !sec) return false;
  const win = globalThis.window;
  const doc = globalThis.document;
  const narrow = Boolean(win.matchMedia?.(NARROW_OR_SHORT_QUERY)?.matches);
  const liveExam = doc.documentElement?.dataset?.exam === 'live';

  if (narrow) {
    if (!liveExam) navOnly(true, doc);
    const focus = sec.querySelector?.('.question-focus') || sec.querySelector?.('.q-sheet');
    if (!focus) return false;
    win.scrollTo?.({ top: 0, behavior: 'instant' });
    const cover = liveExam
      ? Math.round(sec.querySelector?.('.exam-top')?.getBoundingClientRect?.().height || 0)
      : headerCover(doc);
    const top = (focus.getBoundingClientRect?.().top || 0) + (win.scrollY || 0);
    const targetY = Math.max(0, Math.round(top - cover - 10));
    win.scrollTo?.({ top: targetY, behavior: 'instant' });
    if (!liveExam && (win.scrollY || 0) <= measureHeaderRows(doc).topRow) {
      navOnly(false, doc);
    }
    for (const item of sec.querySelectorAll?.('.answers .item') || []) {
      item.scrollTop = 0;
    }
    return true;
  }

  const sheet = sec.querySelector?.('.q-sheet');
  const nav = sec.querySelector?.('.navrow') || sheet;
  if (!sheet) return false;
  const coverTop = liveExam
    ? headerCover(doc) + Math.round(sec.querySelector?.('.exam-top')?.getBoundingClientRect?.().height || 0)
    : headerCover(doc);
  const sRect = sheet.getBoundingClientRect?.();
  const nRect = nav?.getBoundingClientRect?.() || sRect;
  if (!sRect) return false;
  const space = (win.innerHeight || 800) - coverTop;
  const height = (nRect?.bottom ?? sRect.bottom) - sRect.top;
  const gap = 10;
  const offset = height + 2 * gap <= space ? coverTop + (space - height) / 2 : coverTop + gap;
  const maxScroll = Math.max(0, (doc.documentElement?.scrollHeight || 0) - (win.innerHeight || 800));
  const targetY = Math.round(Math.min(Math.max(0, (win.scrollY || 0) + sRect.top - offset), maxScroll));
  const reduced = Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  win.scrollTo?.({ top: targetY, behavior: instant || reduced ? 'instant' : 'smooth' });
  return true;
}

// Wire mobile scroll-intent auto-hide on the sticky header top row.
function installMobileHeaderAutoHide(doc, win, bind) {
  let touchStartY = 0;
  // Record intentional upward scroll gesture timestamp.
  const markUpIntent = () => { navScrollState.intentUpAt = Date.now(); };
  bind(win, 'touchstart', (e) => { touchStartY = e.touches?.[0]?.clientY ?? 0; }, { passive: true });
  bind(win, 'touchmove', (e) => {
    const y = e.touches?.[0]?.clientY ?? touchStartY;
    if (y - touchStartY > 12) markUpIntent();
  }, { passive: true });
  bind(win, 'wheel', (e) => { if (e.deltaY < 0) markUpIntent(); }, { passive: true });
  bind(win, 'scroll', () => {
    if (!win.matchMedia?.(PHONE_QUERY)?.matches) {
      navOnly(false, doc);
      return;
    }
    const y = Math.max(0, win.scrollY || 0);
    const dy = y - navScrollState.lastY;
    navScrollState.lastY = y;
    if (y <= measureHeaderRows(doc).topRow) {
      navScrollState.upRun = 0;
      navOnly(false, doc);
      return;
    }
    if (dy > 4) {
      navScrollState.upRun = 0;
      navOnly(true, doc);
    } else if (dy < 0 && Date.now() - navScrollState.intentUpAt <= INTENT_MS) {
      navScrollState.upRun -= dy;
      if (navScrollState.upRun >= TOP_REVEAL) navOnly(false, doc);
    }
  }, { passive: true });
  bind(win, 'resize', () => {
    measureHeaderRows(doc);
    if (!win.matchMedia?.(PHONE_QUERY)?.matches) navOnly(false, doc);
  }, { passive: true });
  measureHeaderRows(doc);
}

// Wire direct header Settings button and fallback dropdown toggle if present.
function bindSettingsControls(doc, bind) {
  const toggle = doc.getElementById?.('tools-toggle');
  const panel = doc.getElementById?.('tools-panel');
  // Collapse the fallback settings drawer when present.
  const closeMenu = () => {
    if (panel) panel.hidden = true;
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  };
  bind(doc.getElementById?.('settings-btn'), 'click', () => {
    if (!LIVE_EXAM_SCREENS.has(state.screen)) {
      import('./screens.mjs').then((m) => m.openSettingsDialog?.()).catch(() => navigate('settings'));
    }
  });
  bind(toggle, 'click', () => {
    if (!panel) return;
    const nextOpen = panel.hidden;
    panel.hidden = !nextOpen;
    toggle.setAttribute('aria-expanded', String(nextOpen));
    if (nextOpen) navOnly(false, doc);
  });
  bind(doc.getElementById?.('menu-settings'), 'click', () => { closeMenu(); navigate('settings'); });
  return closeMenu;
}

/** Wire header navigation links, settings button, mobile auto-hide header, and hash/popstate routing. */
export function renderChrome(root, opts = {}) {
  const doc = root || (typeof globalThis.document !== 'undefined' ? globalThis.document : null);
  if (!doc) return () => {};
  const cleanups = [];
  // Bind an event listener and register its cleanup callback.
  const bind = (el, evt, fn, options) => {
    if (!el) return;
    el.addEventListener(evt, fn, options);
    cleanups.push(() => el.removeEventListener(evt, fn, options));
  };
  const closeMenu = bindSettingsControls(doc, bind);
  bind(doc.getElementById?.('home'), 'click', (e) => {
    e.preventDefault();
    closeMenu();
    if (!LIVE_EXAM_SCREENS.has(state.screen) && state.screen !== 'tutorial' && state.screen !== 'home') {
      navigate('home');
    }
  });
  for (const btn of doc.querySelectorAll?.('[data-screen-link]') || []) {
    bind(btn, 'click', () => {
      if (LIVE_EXAM_SCREENS.has(state.screen) || state.screen === 'tutorial' || btn.getAttribute('aria-disabled') === 'true') return;
      const link = btn.getAttribute('data-screen-link');
      const to = link === 'quiz' ? studyTarget() : link === 'results' ? resultsTarget() : link;
      if (to && to !== state.screen) navigate(to);
    });
  }
  bind(doc.getElementById?.('context-link'), 'click', () => {
    closeMenu();
    const target = contextFlipTarget(state.screen);
    if (target) navigate(target.screen, target.params);
  });
  cleanups.push(subscribe(() => syncContextLink(state.screen, doc)));

  if (typeof globalThis.window !== 'undefined') {
    const win = globalThis.window;
    // Handle browser back/forward hash navigation outside live exams.
    const handleHashNav = () => {
      if (LIVE_EXAM_SCREENS.has(state.screen)) { syncBrowserHash(state.screen, state.params, { replace: true }); return; }
      const parsed = parseHashRoute(win.location?.hash);
      if (parsed && formatHashRoute(parsed.screen, parsed.params) !== formatHashRoute(state.screen, state.params)) navigate(parsed.screen, parsed.params, { replace: true, fromPopstate: true });
    };
    bind(win, 'popstate', handleHashNav);
    bind(win, 'hashchange', handleHashNav);
    installMobileHeaderAutoHide(doc, win, bind);
  }
  syncHeaderIndicators(state.screen);
  return () => { for (const fn of cleanups) fn(); };
}
