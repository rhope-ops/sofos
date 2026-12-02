/**
 * Main application bootstrap and screen router for Sofos.
 * Boots strictly on `manifest.json`, registers `sw.js`, and lazy-renders each screen.
 */

import { setState, state, subscribe } from './app-state.mjs';
import { clearCache, loadManifest } from './data-load.mjs';
import { downloadDiagnostics } from './diagnostics.mjs';
import { loadFlags } from './flags.mjs';
import { goBack, navigate, onRouteChange, parseHashRoute, renderChrome } from './nav.mjs';
import {
  applyPinQuestion,
  applyTheme,
  loadSettings,
  mountSettingsOfflinePanel,
  saveSettings,
  syncOfflinePackUi,
} from './settings.mjs';
import {
  clearAdaptive,
  clearExam,
  clearSession,
  ensureMigrated,
  KEYS,
  loadAdaptive,
  loadExam,
  loadSession,
  loadStats,
  onStateImported,
  removeKey,
  validateAgainstManifest,
} from './storage.mjs';

let swRegistration = null;
let activeCleanup = null;

/** Announce a short status message to screen readers via the live region. */
export function announce(message) {
  if (typeof globalThis.document === 'undefined') return;
  const region = globalThis.document.getElementById('answer-status');
  if (region) region.textContent = String(message || '');
}

/** Update the footer version label with the app version and release date. */
function updateVersionFooter(manifest) {
  const el = globalThis.document?.getElementById('app-version');
  if (!el || !manifest) return;
  const ver = manifest.version || 'v2.0.1';
  const rawDate = String(manifest.bankVersion || '').slice(0, 10);
  let dateStr = '1 Dec 2026';
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    const dt = new Date(`${rawDate}T12:00:00Z`);
    if (!Number.isNaN(dt.getTime())) {
      dateStr = dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
    }
  }
  el.textContent = `Sofos · ${ver} · ${dateStr}`;
}

/** Register `./sw.js` and subscribe to offline pack prefetch progress messages. */
async function registerServiceWorker() {
  if (typeof globalThis.navigator === 'undefined' || !('serviceWorker' in globalThis.navigator)) return null;
  try {
    swRegistration = await globalThis.navigator.serviceWorker.register('./sw.js', { scope: './' });
    if (swRegistration.waiting) swRegistration.waiting.postMessage({ type: 'activate' });
    globalThis.navigator.serviceWorker.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'prefetch-progress') {
        setState({
          offlineStatus: {
            ready: false,
            downloading: true,
            done: msg.done,
            total: msg.total,
            error: null,
          },
        });
      } else if (msg.type === 'prefetch-complete') {
        setState({
          offlineStatus: {
            ready: msg.failed === 0,
            downloading: false,
            done: msg.done,
            total: msg.total,
            error: msg.failed > 0 ? `${msg.failed} files failed to cache` : null,
          },
        });
        announce(msg.failed === 0 ? 'Offline pack ready.' : 'Offline pack finished with errors.');
      }
    });
    return swRegistration;
  } catch {
    return null;
  }
}

/** Request the active Service Worker to download all app assets and study shards. */
export function triggerOfflinePack() {
  const worker = swRegistration?.active || globalThis.navigator?.serviceWorker?.controller;
  if (!worker) {
    setState({
      offlineStatus: {
        ...state.offlineStatus,
        downloading: false,
        error: 'Offline service worker unavailable. Reload the page and try again.',
      },
    });
    return false;
  }
  setState({ offlineStatus: { ready: false, downloading: true, done: 0, total: 0, error: null } });
  worker.postMessage({ type: 'prefetch-all' });
  return true;
}

/** Rehydrate global app state and active theme from localStorage after an import. */
function rehydrateFromStorage() {
  const freshSettings = loadSettings();
  applyTheme(freshSettings.theme);
  applyPinQuestion(freshSettings.pinQuestion);
  setState({
    settings: freshSettings,
    nickname: freshSettings.nickname || '',
    stats: loadStats(),
    flags: loadFlags(),
    session: loadSession(),
    exam: loadExam(),
    adaptive: loadAdaptive(),
  });
}

/** Wipe all Sofos local storage keys and return to the Welcome screen. */
export function resetLocalData() {
  for (const key of Object.values(KEYS)) removeKey(key);
  for (const key of ['sofos:history', 'sofos:srs', 'sofos:checklist', 'sofos:exam-date', 'sofos:scholar-read']) removeKey(key);
  clearSession();
  clearExam();
  clearAdaptive();
  clearCache();
  const freshSettings = loadSettings();
  applyTheme(freshSettings.theme);
  applyPinQuestion(freshSettings.pinQuestion);
  setState({
    settings: freshSettings,
    stats: {},
    flags: [],
    session: null,
    exam: null,
    adaptive: null,
    lastSummary: null,
    reviewRun: null,
    nickname: '',
    navHistory: [],
  });
  navigate('welcome', {}, { replace: true });
}

/** Build the shared screen context object passed to every route renderer. */
function buildScreenContext(params) {
  return {
    state,
    manifest: state.manifest,
    params,
    navigate,
    goBack,
    setState,
    saveSettings: (patch) => {
      const next = saveSettings(patch);
      setState({ settings: next, nickname: next.nickname });
      return next;
    },
    triggerOfflinePack,
    downloadDiagnostics,
    resetLocalData,
    announce,
  };
}

const CAMERA_PAN_SCREENS = new Set(['quiz', 'exam', 'adaptive']);

/** Resolve and invoke the lazy-loaded renderer for the requested screen name. */
async function renderRoute(screen, params) {
  const main = globalThis.document?.getElementById('main');
  if (!main) return;
  if (typeof activeCleanup === 'function') {
    try { activeCleanup(); } catch { /* ignore cleanup errors */ }
    activeCleanup = null;
  }
  // A dialog left open (for example Submit exam when the timer ends) must not stay over the next screen.
  const dlg = globalThis.document.getElementById('dialog');
  if (dlg?.open) dlg.close();
  const ctx = buildScreenContext(params);
  try {
    const cleanup = await dispatchScreen(main, screen, ctx);
    if (typeof cleanup === 'function') activeCleanup = cleanup;
    if (screen === 'settings') {
      mountSettingsOfflinePanel(state.offlineStatus, triggerOfflinePack);
    }
  } catch (err) {
    main.innerHTML = '';
    const panel = globalThis.document.createElement('section');
    panel.className = 'panel';
    panel.dataset.tone = 'bad';
    const h2 = globalThis.document.createElement('h2');
    h2.textContent = 'Screen unavailable';
    const p = globalThis.document.createElement('p');
    p.className = 'muted';
    p.textContent = String(err?.message || 'Unable to load screen.');
    panel.append(h2, p);
    main.appendChild(panel);
  }
  if (!CAMERA_PAN_SCREENS.has(screen)) {
    globalThis.scrollTo?.(0, 0);
  }
  main.focus?.({ preventScroll: true });
}

/** Dispatch a screen name to its corresponding ES module export per wave contracts. */
async function dispatchScreen(main, screen, ctx) {
  if (screen === 'tutorial') {
    const mod = await import('./tutorial.mjs');
    const ctrl = mod.renderTutorial(main, {
      telemetryOptIn: Boolean(ctx.state.settings?.telemetryOptIn),
      onToggleTelemetry: (val) => ctx.saveSettings({ telemetryOptIn: Boolean(val) }),
      onComplete: () => { ctx.saveSettings({ tutorialSeen: true }); navigate('home', {}, { replace: true }); },
      onSkip: () => { ctx.saveSettings({ tutorialSeen: true }); navigate('home', {}, { replace: true }); },
    });
    return () => ctrl?.destroy?.();
  }
  if (screen === 'quiz-setup') return (await import('./screens-setup.mjs')).renderQuizSetupScreen(main, ctx);
  if (screen === 'glossary') return (await import('./screens-glossary.mjs')).renderGlossaryScreen(main, ctx);
  if (screen === 'scholar') return (await import('./screens-scholar.mjs')).renderScholarScreen(main, ctx);
  if (screen === 'cheatsheets') return (await import('./cheatsheets.mjs')).renderCheatSheetsScreen(main, ctx);
  if (screen === 'cards') return (await import('./cards-ui.mjs')).renderCardsScreen(main, ctx);
  if (screen === 'flagged') return (await import('./screens-flags.mjs')).renderFlaggedScreen(main, ctx);
  if (screen === 'missed-review') return (await import('./screens-review.mjs')).renderMissedReviewScreen(main, ctx);
  if (screen === 'session-review') return (await import('./screens-review.mjs')).renderSessionReviewScreen(main, ctx);
  if (screen === 'exam-setup') return (await import('./screens-exam.mjs')).renderExamSetupScreen(main, ctx);
  if (screen === 'exam') return (await import('./screens-exam.mjs')).renderExamScreen(main, ctx);
  if (screen === 'exam-results') return (await import('./screens-exam.mjs')).renderExamResultsScreen(main, ctx);
  if (screen === 'adaptive-setup') return (await import('./screens-exam.mjs')).renderAdaptiveSetupScreen(main, ctx);
  if (screen === 'adaptive') return (await import('./screens-exam.mjs')).renderAdaptiveScreen(main, ctx);
  if (screen === 'adaptive-results') return (await import('./screens-exam.mjs')).renderAdaptiveResultsScreen(main, ctx);
  const screens = await import('./screens.mjs');
  if (screen === 'welcome') return screens.renderWelcomeScreen(main, ctx);
  if (screen === 'mode') return screens.renderModeScreen(main, ctx);
  if (screen === 'quiz') return screens.renderQuizScreen(main, ctx);
  if (screen === 'results') return screens.renderResultsScreen(main, ctx);
  if (screen === 'settings') return screens.renderSettingsScreen(main, ctx);
  return screens.renderHomeScreen(main, ctx);
}

/** Wire the header dark-theme and pin-question switches to persist changes cleanly. */
function wireThemeSwitch(settings) {
  const input = globalThis.document?.getElementById('settings-dark');
  if (input) {
    const resolved = applyTheme(settings.theme);
    input.checked = resolved === 'dark';
    input.addEventListener('change', () => {
      const next = saveSettings({ theme: input.checked ? 'dark' : 'light' });
      setState({ settings: next });
    });
  }
  const pinInput = globalThis.document?.getElementById('settings-pin-question');
  applyPinQuestion(settings.pinQuestion);
  if (pinInput) {
    pinInput.addEventListener('change', () => {
      const next = saveSettings({ pinQuestion: pinInput.checked });
      setState({ settings: next });
    });
  }
}

/** Boot Sofos on `manifest.json` only, validate stored IDs, and open the initial screen. */
export async function bootApp() {
  ensureMigrated();
  const settings = loadSettings();
  wireThemeSwitch(settings);
  let manifest = null;
  try {
    manifest = await loadManifest();
  } catch {
    manifest = { bankVersion: 'offline', build: 1, domains: [], shards: {}, items: {} };
  }
  if (manifest && manifest.bankVersion !== 'offline' && manifest.items && Object.keys(manifest.items).length > 0) {
    validateAgainstManifest(manifest);
  }
  updateVersionFooter(manifest);
  setState({
    manifest,
    settings,
    nickname: settings.nickname || '',
    stats: loadStats(),
    flags: loadFlags(),
    session: loadSession(),
    exam: loadExam(),
    adaptive: loadAdaptive(),
  });
  subscribe((s) => { syncOfflinePackUi(s.offlineStatus, triggerOfflinePack); });
  onStateImported(() => { rehydrateFromStorage(); });
  globalThis.window?.addEventListener?.('storage', (e) => {
    if (!e?.key || String(e.key).startsWith('sofos:')) {
      rehydrateFromStorage();
    }
  });
  onRouteChange((screen, params) => { renderRoute(screen, params); });
  renderChrome(globalThis.document, {
    onOfflinePack: triggerOfflinePack,
    onDiagnostics: downloadDiagnostics,
    onReset: resetLocalData,
  });
  registerServiceWorker();
  const hashRoute = parseHashRoute(globalThis.window?.location?.hash);
  if (hashRoute) {
    navigate(hashRoute.screen, hashRoute.params, { replace: true });
  } else {
    const initialScreen = settings.tutorialSeen ? 'home' : 'welcome';
    navigate(initialScreen, { showTutorialOnStart: !settings.tutorialSeen }, { replace: true });
  }
}

if (typeof globalThis.document !== 'undefined') {
  bootApp();
}
