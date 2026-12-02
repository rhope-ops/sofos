/**
 * User settings persistence and light/dark/auto theme controller for Sofos.
 * Manages nickname, tutorial completion, telemetry opt-in, hardness display, and auto-level.
 */

import { KEYS, loadJson, saveJson } from './storage.mjs';

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'auto',
  nickname: '',
  tutorialSeen: false,
  telemetryOptIn: true,
  hardnessDisplay: 'after',
  autoLevel: true,
  pinQuestion: false,
});

const VALID_THEMES = new Set(['light', 'dark', 'auto']);
const VALID_HARDNESS = new Set(['after', 'always', 'off']);

let cachedSettings = null;

/** Sanitize a raw settings object against DEFAULT_SETTINGS and allowed enum values. */
function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const theme = VALID_THEMES.has(src.theme) ? src.theme : DEFAULT_SETTINGS.theme;
  const hardnessDisplay = VALID_HARDNESS.has(src.hardnessDisplay)
    ? src.hardnessDisplay
    : DEFAULT_SETTINGS.hardnessDisplay;
  const nickname = typeof src.nickname === 'string' ? src.nickname.slice(0, 40) : DEFAULT_SETTINGS.nickname;
  return {
    theme,
    nickname,
    tutorialSeen: Boolean(src.tutorialSeen),
    telemetryOptIn: src.telemetryOptIn === undefined ? DEFAULT_SETTINGS.telemetryOptIn : Boolean(src.telemetryOptIn),
    hardnessDisplay,
    autoLevel: src.autoLevel === undefined ? DEFAULT_SETTINGS.autoLevel : Boolean(src.autoLevel),
    pinQuestion: Boolean(src.pinQuestion),
  };
}

/** Load user settings from local storage merged with defaults. */
export function loadSettings() {
  const raw = loadJson(KEYS.settings, {});
  cachedSettings = sanitizeSettings(raw);
  return { ...cachedSettings };
}

/** Return the in-memory settings snapshot, loading from storage if needed. */
export function getSettings() {
  if (!cachedSettings) return loadSettings();
  return { ...cachedSettings };
}

/** Merge a settings patch, persist to local storage, and apply theme or pin-question state if updated. */
export function saveSettings(patch) {
  const next = sanitizeSettings({ ...getSettings(), ...(patch || {}) });
  cachedSettings = next;
  saveJson(KEYS.settings, next);
  if (typeof next.nickname === 'string') saveJson(KEYS.nickname, next.nickname);
  if (patch && 'theme' in patch) applyTheme(next.theme);
  if (patch && 'pinQuestion' in patch) applyPinQuestion(next.pinQuestion);
  return { ...next };
}

/** Apply the "Pin question while scrolling" preference to `html[data-pin-question]` and sync its switch. */
export function applyPinQuestion(enabled = false) {
  const on = Boolean(enabled);
  if (typeof globalThis.document === 'undefined') return on;
  const root = globalThis.document.documentElement;
  if (root) root.dataset.pinQuestion = on ? 'true' : 'false';
  const sw = globalThis.document.getElementById?.('settings-pin-question');
  if (sw) sw.checked = on;
  return on;
}

/** Resolve and apply the active theme (`light`, `dark`, or `auto`) to the document. */
export function applyTheme(theme = 'auto') {
  const choice = VALID_THEMES.has(theme) ? theme : 'auto';
  if (typeof globalThis.window !== 'undefined' && globalThis.window.sofosTheme) {
    globalThis.window.sofosTheme.set(choice);
  }
  if (typeof globalThis.document === 'undefined') return choice;
  const prefersDark = typeof globalThis.matchMedia === 'function'
    ? globalThis.matchMedia('(prefers-color-scheme: dark)').matches
    : false;
  const resolved = choice === 'auto' ? (prefersDark ? 'dark' : 'light') : choice;
  const root = globalThis.document.documentElement;
  if (root) {
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
  }
  const meta = globalThis.document.querySelector?.('meta[name="theme-color"]');
  if (meta) meta.content = resolved === 'dark' ? '#121C2B' : '#FFFFFF';
  const headerSw = globalThis.document.getElementById?.('settings-dark');
  if (headerSw) headerSw.checked = resolved === 'dark';
  const screenSw = globalThis.document.getElementById?.('settings-screen-dark');
  if (screenSw) screenSw.checked = resolved === 'dark';
  return resolved;
}

/** Update the global `#offline-pack-bar` and any mounted Settings offline panel with live status. */
export function syncOfflinePackUi(status, onTrigger) {
  if (typeof globalThis.document === 'undefined' || !status) return;
  const doc = globalThis.document;
  const bar = doc.getElementById?.('offline-pack-bar');
  const textEl = doc.getElementById?.('offline-pack-text');
  const progEl = doc.getElementById?.('offline-pack-progress');
  const retryBtn = doc.getElementById?.('offline-pack-retry');
  const closeBtn = doc.getElementById?.('offline-pack-close');

  const done = Math.max(0, Number(status.done) || 0);
  const total = Math.max(0, Number(status.total) || 0);
  const hasActivity = Boolean(status.downloading || status.ready || status.error);

  let label = 'Offline pack not downloaded yet.';
  let tone = '';
  if (status.downloading) {
    label = total > 0
      ? `Downloading offline pack: ${done} / ${total} files…`
      : 'Downloading offline pack…';
    tone = 'blue';
  } else if (status.error) {
    label = `Offline pack error: ${status.error}`;
    tone = 'bad';
  } else if (status.ready) {
    label = total > 0
      ? `Offline pack ready (${done} / ${total} files cached).`
      : 'Offline pack ready.';
    tone = 'good';
  }

  if (bar) {
    bar.hidden = !hasActivity;
    if (tone) bar.dataset.tone = tone;
    else delete bar.dataset.tone;
  }
  if (textEl) textEl.textContent = label;
  if (progEl) {
    progEl.max = total > 0 ? total : 1;
    progEl.value = status.ready ? (total > 0 ? total : 1) : done;
    progEl.hidden = !status.downloading && !status.ready;
  }
  if (retryBtn) {
    retryBtn.hidden = !status.error;
    retryBtn.onclick = () => onTrigger?.();
  }
  if (closeBtn) {
    closeBtn.hidden = Boolean(status.downloading);
    closeBtn.onclick = () => { if (bar) bar.hidden = true; };
  }

  // Also sync the Settings screen offline panel if currently mounted.
  const settingsPanel = doc.getElementById?.('settings-offline-panel');
  if (settingsPanel) {
    const sText = settingsPanel.querySelector?.('.offline-pack-status');
    const sProg = settingsPanel.querySelector?.('progress');
    const sBtn = settingsPanel.querySelector?.('button');
    if (sText) sText.textContent = label;
    if (sProg) {
      sProg.max = total > 0 ? total : 1;
      sProg.value = status.ready ? (total > 0 ? total : 1) : done;
      sProg.hidden = !status.downloading && !status.ready;
    }
    if (sBtn) {
      sBtn.disabled = Boolean(status.downloading);
      sBtn.textContent = status.error ? 'Retry Offline Pack' : (status.ready ? 'Refresh Offline Pack' : 'Download Offline Pack');
    }
  }
}

/** Inject or update the Offline Pack card inside the rendered Settings screen container. */
export function mountSettingsOfflinePanel(status, onTrigger) {
  if (typeof globalThis.document === 'undefined') return;
  const doc = globalThis.document;
  const screen = doc.querySelector?.('.sofos-settings-screen');
  if (!screen || doc.getElementById?.('settings-offline-panel')) {
    syncOfflinePackUi(status, onTrigger);
    return;
  }
  const panel = doc.createElement('section');
  panel.id = 'settings-offline-panel';
  panel.className = 'panel';
  panel.dataset.tone = 'blue';
  const h2 = doc.createElement('h2');
  h2.textContent = 'Offline Pack';
  const p = doc.createElement('p');
  p.className = 'muted offline-pack-status';
  p.setAttribute('role', 'status');
  const prog = doc.createElement('progress');
  prog.max = 1;
  prog.value = 0;
  prog.hidden = true;
  const actions = doc.createElement('div');
  actions.className = 'actions sofos-action-row';
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'small sofos-btn';
  btn.textContent = 'Download Offline Pack';
  btn.addEventListener('click', () => onTrigger?.());
  actions.appendChild(btn);
  panel.append(h2, p, prog, actions);
  screen.appendChild(panel);
  syncOfflinePackUi(status, onTrigger);
}
