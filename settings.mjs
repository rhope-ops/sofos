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

/** Merge a settings patch, persist to local storage, and apply theme if updated. */
export function saveSettings(patch) {
  const next = sanitizeSettings({ ...getSettings(), ...(patch || {}) });
  cachedSettings = next;
  saveJson(KEYS.settings, next);
  if (typeof next.nickname === 'string') saveJson(KEYS.nickname, next.nickname);
  if (patch && 'theme' in patch) applyTheme(next.theme);
  return { ...next };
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
