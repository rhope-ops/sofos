/**
 * User settings persistence and light/dark/auto theme controller for Sofos.
 * Manages nickname, tutorial completion, telemetry opt-in, hardness display, and auto-level.
 */

import { KEYS, loadJson, saveJson } from './storage.mjs';

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'auto',
  nickname: '',
  tutorialSeen: false,
  drillTutorialSeen: false,
  telemetryOptIn: true,
  hardnessDisplay: 'after',
  autoLevel: true,
  pinQuestion: false,
  studyMode: 'Assisted',
  examVersion: '801',
});

const VALID_THEMES = new Set(['light', 'dark', 'auto']);
const VALID_HARDNESS = new Set(['after', 'always', 'off']);
const VALID_STUDY_MODES = new Set(['Assisted', 'Unassisted']);
const VALID_EXAM_VERSIONS = new Set(['801', '701']);

let cachedSettings = null;

/** Sanitize a raw settings object against DEFAULT_SETTINGS and allowed enum values. */
function sanitizeSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const theme = VALID_THEMES.has(src.theme) ? src.theme : DEFAULT_SETTINGS.theme;
  const hardnessDisplay = VALID_HARDNESS.has(src.hardnessDisplay)
    ? src.hardnessDisplay
    : DEFAULT_SETTINGS.hardnessDisplay;
  const studyMode = VALID_STUDY_MODES.has(src.studyMode)
    ? src.studyMode
    : DEFAULT_SETTINGS.studyMode;
  const rawExam = String(src.examVersion ?? '').trim().replace(/^SY0-/i, '');
  const examVersion = VALID_EXAM_VERSIONS.has(rawExam) ? rawExam : DEFAULT_SETTINGS.examVersion;
  const nickname = typeof src.nickname === 'string' ? src.nickname.slice(0, 40) : DEFAULT_SETTINGS.nickname;
  return {
    theme,
    nickname,
    tutorialSeen: Boolean(src.tutorialSeen),
    drillTutorialSeen: Boolean(src.drillTutorialSeen),
    telemetryOptIn: src.telemetryOptIn === undefined ? DEFAULT_SETTINGS.telemetryOptIn : Boolean(src.telemetryOptIn),
    hardnessDisplay,
    autoLevel: src.autoLevel === undefined ? DEFAULT_SETTINGS.autoLevel : Boolean(src.autoLevel),
    pinQuestion: Boolean(src.pinQuestion),
    studyMode,
    examVersion,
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
  const themeBtn = globalThis.document.getElementById?.('theme-toggle');
  if (themeBtn) {
    const isDark = resolved === 'dark';
    themeBtn.setAttribute('aria-pressed', String(isDark));
    themeBtn.setAttribute('aria-label', isDark ? 'Switch to light theme' : 'Switch to dark theme');
    themeBtn.title = isDark ? 'Switch to light theme' : 'Switch to dark theme';
  }
  return resolved;
}
