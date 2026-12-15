/**
 * Main application bootstrap and screen router for Sofos.
 * Boots strictly on `manifest.json`, registers `sw.js`, and lazy-renders each screen.
 */

import { setState, state } from './app-state.mjs';
import { loadManifest } from './data-load.mjs';
import { loadFlags } from './flags.mjs';
import { goBack, navigate, onRouteChange, parseHashRoute, renderChrome } from './nav.mjs';
import {
  applyPinQuestion,
  applyTheme,
  loadSettings,
  saveSettings,
} from './settings.mjs';
import {
  ensureMigrated,
  loadAdaptive,
  loadExam,
  loadSession,
  loadStats,
  onStateImported,
  showStorageNotice,
  validateAgainstManifest,
} from './storage.mjs';

let activeCleanup = null;

/** Announce a short status message to screen readers via the live region. */
export function announce(message) {
  if (typeof globalThis.document === 'undefined') return;
  const region = globalThis.document.getElementById('answer-status');
  if (region) region.textContent = String(message || '');
}

const RELEASE_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Format an ISO YYYY-MM-DD date string as 'D Mon YYYY' in UTC, or return empty string. */
function formatReleaseDate(rawDate) {
  const iso = String(rawDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const dt = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== iso) return '';
  return `${dt.getUTCDate()} ${RELEASE_MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
}

/** Update the footer version label from manifest.version and <meta name="sofos-updated">. */
export function updateVersionFooter(manifest, doc = globalThis.document) {
  const el = doc?.getElementById?.('app-version');
  if (!el || !manifest) return;
  const parts = String(el.textContent || '').split('·').map((s) => s.trim()).filter(Boolean);
  const existingVer = parts.find((p) => /^v\d/i.test(p)) || '';
  const existingDate = parts.length >= 3 ? parts[parts.length - 1] : '';
  const ver = String(manifest.version || existingVer || '').trim();
  const metaDate = doc?.querySelector?.('meta[name="sofos-updated"]')?.getAttribute?.('content') || '';
  const dateStr = formatReleaseDate(metaDate)
    || formatReleaseDate(manifest.releaseDate)
    || formatReleaseDate(manifest.bankVersion)
    || existingDate;
  const label = ['Sofos', ver, dateStr].filter(Boolean).join(' · ');
  if (label) el.textContent = label;
}

/** Register `./sw.js` so core assets and all study shards auto-cache silently for offline use. */
async function registerServiceWorker() {
  if (typeof globalThis.navigator === 'undefined' || !('serviceWorker' in globalThis.navigator)) return null;
  try {
    const reg = await globalThis.navigator.serviceWorker.register('./sw.js', { scope: './' });
    if (reg.waiting) reg.waiting.postMessage({ type: 'activate' });
    return reg;
  } catch {
    return null;
  }
}

/** Rehydrate global app state and active theme from localStorage after a storage sync. */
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
    announce,
  };
}

const CAMERA_PAN_SCREENS = new Set(['quiz', 'exam', 'adaptive']);
const LIVE_RERENDER_SCREENS = new Set([
  'home', 'practice', 'mode', 'learn', 'exam-hub', 'quiz-setup', 'exam-setup', 'adaptive-setup', 'flagged',
]);

/** Resolve and invoke the lazy-loaded renderer for the requested screen name. */
async function renderRoute(screen, params, { keepDialog = false } = {}) {
  const main = globalThis.document?.getElementById('main');
  if (!main) return;
  if (typeof activeCleanup === 'function') {
    try { activeCleanup(); } catch { /* ignore cleanup errors */ }
    activeCleanup = null;
  }
  // A dialog left open (for example Submit exam when the timer ends) must not stay over the next screen.
  if (!keepDialog) {
    const dlg = globalThis.document.getElementById('dialog');
    if (dlg?.open) dlg.close();
  }
  const ctx = buildScreenContext(params);
  try {
    const cleanup = await dispatchScreen(main, screen, ctx);
    if (typeof cleanup === 'function') activeCleanup = cleanup;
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
  if (!keepDialog && !CAMERA_PAN_SCREENS.has(screen)) {
    globalThis.scrollTo?.(0, 0);
  }
  if (!keepDialog) {
    main.focus?.({ preventScroll: true });
  }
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
  if (screen === 'drill') return (await import('./drill-ui.mjs')).renderDrillScreen(main, ctx);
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
  if (screen === 'practice' || screen === 'mode') return screens.renderPracticeScreen(main, ctx);
  if (screen === 'learn') return screens.renderLearnScreen(main, ctx);
  if (screen === 'exam-hub') return screens.renderExamHubScreen(main, ctx);
  if (screen === 'quiz') return screens.renderQuizScreen(main, ctx);
  if (screen === 'results') return screens.renderResultsScreen(main, ctx);
  if (screen === 'settings') return screens.renderSettingsScreen(main, ctx);
  return screens.renderHomeScreen(main, ctx);
}

/** Wire the header dark-theme control and apply saved pin-question state at boot. */
function wireThemeSwitch(settings) {
  const resolved = applyTheme(settings.theme);
  const btn = globalThis.document?.getElementById('theme-toggle');
  if (btn) {
    btn.addEventListener('click', () => {
      const isDark = globalThis.document?.documentElement?.dataset?.theme === 'dark';
      const next = saveSettings({ theme: isDark ? 'light' : 'dark' });
      setState({ settings: next });
    });
  }
  const input = globalThis.document?.getElementById('settings-dark');
  if (input) {
    input.checked = resolved === 'dark';
    input.addEventListener('change', () => {
      const next = saveSettings({ theme: input.checked ? 'dark' : 'light' });
      setState({ settings: next });
    });
  }
  applyPinQuestion(settings.pinQuestion);
}

/** Empty manifest used when `manifest.json` fails to load; tells the learner why no questions show. */
export function offlineManifest() {
  showStorageNotice('The question list did not load. Reload the page when you are online.', 'bad');
  return { bankVersion: 'offline', build: 1, domains: [], shards: {}, items: {} };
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
    manifest = offlineManifest();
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
  onStateImported(() => { rehydrateFromStorage(); });
  globalThis.window?.addEventListener?.('storage', (e) => {
    if (!e?.key || String(e.key).startsWith('sofos:')) {
      rehydrateFromStorage();
    }
  });
  globalThis.window?.addEventListener?.('sofos:settings-updated', () => {
    if (LIVE_RERENDER_SCREENS.has(state.screen)) {
      renderRoute(state.screen, state.params, { keepDialog: true });
    }
  });
  onRouteChange((screen, params) => { renderRoute(screen, params); });
  renderChrome(globalThis.document);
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
