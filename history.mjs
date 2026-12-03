/**
 * Persistent compact score history (`sofos:history`) and accessible Hub trend
 * widget for Sofos (GAP-3). Stores up to the last 20 completed Exam, Adaptive,
 * and Quiz runs as compact summary records only (never raw item arrays).
 */

import { showStorageNotice } from './storage.mjs';

export const HISTORY_KEY = 'sofos:history';
export const MAX_HISTORY = 20;

const ALLOWED_MODES = new Set(['exam', 'adaptive', 'quiz']);
const SVG_NS = 'http://www.w3.org/2000/svg';
const memoryFallback = new Map();

/** Safely read a raw string from localStorage, falling back to memory on error. */
function readRaw(key) {
  try {
    if (typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage.getItem(key);
    }
  } catch {
    // Fall through to in-memory fallback when storage is unavailable or blocked.
  }
  return memoryFallback.has(key) ? memoryFallback.get(key) : null;
}

/** Safely write a raw string to localStorage, falling back to memory on error. */
function writeRaw(key, value) {
  try {
    if (typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage) {
      globalThis.localStorage.setItem(key, value);
      return true;
    }
  } catch (err) {
    const isQuota = err?.name === 'QuotaExceededError'
      || err?.name === 'NS_ERROR_DOM_QUOTA_REACHED'
      || err?.code === 22
      || err?.code === 1014;
    showStorageNotice(
      isQuota
        ? 'Device storage is full. Clear site data in your browser settings to keep saving.'
        : 'Unable to save progress on this device.',
      'bad',
    );
  }
  memoryFallback.set(key, value);
  return false;
}

/** Safely remove a key from localStorage and memory fallback. */
function removeRaw(key) {
  try {
    if (typeof globalThis.localStorage !== 'undefined' && globalThis.localStorage) {
      globalThis.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage removal errors.
  }
  memoryFallback.delete(key);
}

/** Clamp a basis-point score integer into [0, 10000]. */
function clampBp(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(10000, n));
}

/** Clamp a percentage integer into [0, 100]. */
function clampPercent(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

/** Clamp a non-negative integer count. */
function clampCount(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n < 0) return 0;
  return n;
}

/**
 * Compact domain breakdown into a small `{ [domain]: { total, scoreBp } }` map,
 * stripping any raw item arrays or extraneous fields.
 */
function sanitizeDomainBreakdown(raw) {
  const out = {};
  if (Array.isArray(raw)) {
    for (const row of raw) {
      if (!row || typeof row !== 'object') continue;
      const dom = String(row.domain ?? '').trim();
      if (!dom) continue;
      out[dom] = {
        total: clampCount(row.total),
        scoreBp: clampBp(row.scoreBp),
      };
    }
    return out;
  }
  if (raw && typeof raw === 'object') {
    for (const [key, val] of Object.entries(raw)) {
      const dom = String(key).trim();
      if (!dom || !val || typeof val !== 'object') continue;
      out[dom] = {
        total: clampCount(val.total),
        scoreBp: clampBp(val.scoreBp),
      };
    }
  }
  return out;
}

/**
 * Sanitize a candidate history record into the strict compact schema:
 * `{ id, mode, ts, scoreBp, percent, passed, total, correct, paused, domainBreakdown, itemCount }`
 * plus optional `scaledScore` for Adaptive runs. Never retains raw item arrays.
 */
function sanitizeEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const rawMode = String(entry.mode || 'quiz').toLowerCase();
  const mode = ALLOWED_MODES.has(rawMode) ? rawMode : 'quiz';
  const ts = Number.isFinite(Number(entry.ts)) && Number(entry.ts) > 0
    ? Math.round(Number(entry.ts))
    : Date.now();
  const id = String(entry.id || `${mode}-${ts}`).slice(0, 80);
  const total = clampCount(entry.total ?? entry.itemCount);
  const itemCount = clampCount(entry.itemCount ?? total);
  const correct = Math.min(total || itemCount || clampCount(entry.correct), clampCount(entry.correct));
  const scoreBp = entry.scoreBp !== undefined && entry.scoreBp !== null
    ? clampBp(entry.scoreBp)
    : clampBp((clampPercent(entry.percent) || 0) * 100);
  const percent = entry.percent !== undefined && entry.percent !== null
    ? clampPercent(entry.percent)
    : clampPercent(scoreBp / 100);

  const compact = {
    id,
    mode,
    ts,
    scoreBp,
    percent,
    passed: typeof entry.passed === 'boolean' ? entry.passed : scoreBp >= 7500,
    total,
    correct,
    paused: Boolean(entry.paused),
    domainBreakdown: sanitizeDomainBreakdown(entry.domainBreakdown),
    itemCount,
  };
  if (mode === 'adaptive' && Number.isFinite(Number(entry.scaledScore))) {
    compact.scaledScore = Math.max(100, Math.min(900, Math.round(Number(entry.scaledScore))));
  }
  return compact;
}

/**
 * Load up to the last 20 compact run history entries from `localStorage['sofos:history']`,
 * ordered newest-first. Survives missing storage or corrupted JSON cleanly.
 * @returns {Array<object>} Sanitized compact history entries.
 */
export function loadHistory() {
  try {
    const raw = readRaw(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const clean = [];
    for (const row of parsed) {
      const item = sanitizeEntry(row);
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      clean.push(item);
    }
    clean.sort((a, b) => b.ts - a.ts);
    return clean.slice(0, MAX_HISTORY);
  } catch {
    showStorageNotice('Some saved history could not be read and was reset to defaults.', 'bad');
    return [];
  }
}

/**
 * Record one completed Exam, Adaptive, or Quiz run into `localStorage['sofos:history']`.
 * Deduplicates by `id`, sorts newest-first, trims to `MAX_HISTORY` (20), and persists safely.
 * @param {object} entry Compact summary record for a completed run.
 * @returns {Array<object>} Updated history list (newest-first, max 20).
 */
export function recordRunHistory(entry) {
  const clean = sanitizeEntry(entry);
  const existing = loadHistory();
  if (!clean) return existing;
  const merged = [clean, ...existing.filter((row) => row.id !== clean.id)];
  merged.sort((a, b) => b.ts - a.ts);
  const trimmed = merged.slice(0, MAX_HISTORY);
  try {
    writeRaw(HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // Keep non-fatal if serialization or storage fails.
  }
  return trimmed;
}

/**
 * Clear all persisted score history entries from `localStorage['sofos:history']`.
 */
export function clearHistory() {
  removeRaw(HISTORY_KEY);
}

/** Format a compact human-readable UTC/local short date for a run timestamp. */
function formatShortDate(ts) {
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

/** Map a history mode key to its display label and CSS tone. */
function modeMeta(mode) {
  if (mode === 'exam') return { label: 'Exam', tone: 'violet' };
  if (mode === 'adaptive') return { label: 'Adaptive', tone: 'gold' };
  return { label: 'Quiz', tone: 'blue' };
}

/** Build a compact accessible SVG sparkline showing chronological score percent trend. */
function buildSparklineSvg(entries) {
  const chronological = entries.slice().reverse();
  const width = 280;
  const height = 64;
  const padX = 12;
  const padY = 10;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'history-sparkline');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('role', 'img');

  const firstPct = chronological[0]?.percent ?? 0;
  const lastPct = chronological[chronological.length - 1]?.percent ?? 0;
  const label = `Score trend across last ${chronological.length} ${chronological.length === 1 ? 'run' : 'runs'}: ${firstPct}% to ${lastPct}%`;
  svg.setAttribute('aria-label', label);

  const title = document.createElementNS(SVG_NS, 'title');
  title.textContent = label;
  svg.appendChild(title);

  // 75% pass-mark dashed reference line.
  const passY = Number((padY + innerH * (1 - 0.75)).toFixed(1));
  const passLine = document.createElementNS(SVG_NS, 'line');
  passLine.setAttribute('class', 'history-pass-line');
  passLine.setAttribute('x1', String(padX));
  passLine.setAttribute('x2', String(width - padX));
  passLine.setAttribute('y1', String(passY));
  passLine.setAttribute('y2', String(passY));
  passLine.setAttribute('stroke', 'currentColor');
  passLine.setAttribute('stroke-opacity', '0.35');
  passLine.setAttribute('stroke-dasharray', '4 3');
  passLine.setAttribute('stroke-width', '1');
  svg.appendChild(passLine);

  const points = chronological.map((row, idx) => {
    const x = chronological.length === 1
      ? width / 2
      : padX + (idx / (chronological.length - 1)) * innerW;
    const pct = clampPercent(row.percent);
    const y = padY + innerH * (1 - pct / 100);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), row };
  });

  if (points.length > 1) {
    const polyline = document.createElementNS(SVG_NS, 'polyline');
    polyline.setAttribute('class', 'history-trend-line');
    polyline.setAttribute('fill', 'none');
    polyline.setAttribute('stroke', 'currentColor');
    polyline.setAttribute('stroke-width', '2');
    polyline.setAttribute('stroke-linecap', 'round');
    polyline.setAttribute('stroke-linejoin', 'round');
    polyline.setAttribute('points', points.map((p) => `${p.x},${p.y}`).join(' '));
    svg.appendChild(polyline);
  }

  for (const pt of points) {
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('class', pt.row.passed ? 'history-dot is-pass' : 'history-dot is-fail');
    dot.setAttribute('cx', String(pt.x));
    dot.setAttribute('cy', String(pt.y));
    dot.setAttribute('r', '3.5');
    dot.setAttribute('fill', 'currentColor');
    svg.appendChild(dot);
  }

  return svg;
}

// Build one recent-run list item for the Hub Score History widget.
function buildHistoryRow(row) {
  const li = document.createElement('li');
  li.className = 'history-row';

  const meta = modeMeta(row.mode);
  const modeTag = document.createElement('span');
  modeTag.className = 'tag history-mode';
  modeTag.dataset.tone = meta.tone;
  modeTag.textContent = meta.label;

  const scoreText = row.mode === 'adaptive' && Number.isFinite(row.scaledScore)
    ? `${row.scaledScore}/900 (${row.percent}%)`
    : `${row.percent}%`;
  const scoreEl = document.createElement('strong');
  scoreEl.className = 'mono history-score';
  scoreEl.textContent = scoreText;

  const detailEl = document.createElement('span');
  detailEl.className = 'muted history-detail';
  const countPart = row.total > 0 ? `${row.correct}/${row.total}` : `${row.itemCount} items`;
  const datePart = formatShortDate(row.ts);
  detailEl.textContent = datePart ? `${countPart} · ${datePart}` : countPart;

  const statusTag = document.createElement('span');
  statusTag.className = 'tag history-status';
  statusTag.dataset.tone = row.passed ? 'good' : 'bad';
  statusTag.textContent = row.passed ? 'Pass' : 'Below 75%';

  li.append(modeTag, scoreEl, detailEl, statusTag);
  if (row.paused) {
    const pausedTag = document.createElement('span');
    pausedTag.className = 'tag history-paused';
    pausedTag.textContent = 'Paused';
    li.appendChild(pausedTag);
  }
  return li;
}

// Append a compact Latest Results button to the Score History section when a saved result exists.
function appendLatestResultsButton(sec, onOpenLatestResults) {
  if (typeof onOpenLatestResults !== 'function') return;
  const foot = document.createElement('div');
  foot.className = 'actions sofos-action-row';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'small sofos-btn history-latest-btn';
  btn.textContent = 'View Latest Results';
  btn.addEventListener('click', onOpenLatestResults);
  foot.appendChild(btn);
  sec.appendChild(foot);
}

/**
 * Build an accessible `<section class="history-trend">` DOM widget displaying
 * recent completed runs and a compact SVG trend sparkline (for Home/Hub).
 * @param {Array<object>} [entries] Optional history list (defaults to `loadHistory()`).
 * @param {object} [opts] Optional `{ onOpenLatestResults }` callback.
 * @returns {HTMLElement} Section element ready to mount in the DOM.
 */
export function buildHistoryTrendWidget(entries, opts = {}) {
  const list = Array.isArray(entries)
    ? entries.map(sanitizeEntry).filter(Boolean).slice(0, MAX_HISTORY)
    : loadHistory();

  const sec = document.createElement('section');
  sec.className = 'panel history-trend';
  sec.dataset.tone = 'blue';
  sec.setAttribute('aria-label', 'Score history');

  const header = document.createElement('div');
  header.className = 'step-head history-trend-head';
  const num = document.createElement('span');
  num.className = 'num';
  num.textContent = 'Recent Runs';
  const heading = document.createElement('h2');
  heading.textContent = 'Score History';
  header.append(num, heading);

  if (list.length > 0) {
    const avg = Math.round(list.reduce((sum, r) => sum + r.percent, 0) / list.length);
    const meta = document.createElement('span');
    meta.className = 'tag';
    meta.dataset.tone = 'blue';
    meta.textContent = `${list.length} ${list.length === 1 ? 'run' : 'runs'} · ${avg}% avg`;
    header.appendChild(meta);
  }
  sec.appendChild(header);

  if (!list.length) {
    const empty = document.createElement('p');
    empty.className = 'muted history-empty';
    empty.textContent = 'No completed runs yet. Finish a Quiz, Practice Exam, or Adaptive session to see your score trend.';
    sec.appendChild(empty);
    appendLatestResultsButton(sec, opts?.onOpenLatestResults);
    return sec;
  }

  const chartWrap = document.createElement('div');
  chartWrap.className = 'history-chart-wrap';
  chartWrap.appendChild(buildSparklineSvg(list));
  const passCaption = document.createElement('span');
  passCaption.className = 'muted history-chart-note';
  passCaption.textContent = 'Dashed line: 75% pass mark';
  chartWrap.appendChild(passCaption);
  sec.appendChild(chartWrap);

  const ol = document.createElement('ol');
  ol.className = 'history-list';
  for (const row of list.slice(0, 8)) ol.appendChild(buildHistoryRow(row));
  sec.appendChild(ol);
  appendLatestResultsButton(sec, opts?.onOpenLatestResults);
  return sec;
}
