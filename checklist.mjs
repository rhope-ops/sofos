/**
 * Interactive 27-Objective SY0-801 Checklist & Optional Exam Date Countdown (F-15).
 * Persists manual objective checkmarks in `localStorage['sofos:checklist']` and target
 * exam date in `localStorage['sofos:exam-date']`, combining them with live per-objective
 * mastery from `sofos:stats` and 1-click objective quiz drill actions.
 */

import {
  getDomainNames,
  getExamLabel,
  isItemEligibleForExamVersion,
  normalizeExamVersion,
  SY0801_ONLY_OBJECTIVES,
} from './app-state.mjs';
import { loadJson, saveJson, removeKey } from './storage.mjs';
import { objectiveBreakdown, scoreTone } from './analytics.mjs';
import { el } from './setup-ui.mjs';
import { navigate } from './nav.mjs';

export const CHECKLIST_KEY = 'sofos:checklist';
export const EXAM_DATE_KEY = 'sofos:exam-date';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86400000;

export const SY0801_OBJECTIVES = Object.freeze([
  { domain: '1', code: '1.1', title: 'Explain security concepts and controls.' },
  { domain: '1', code: '1.2', title: 'Given a scenario, demonstrate the impact of change management processes on security.' },
  { domain: '1', code: '1.3', title: 'Explain the importance of using appropriate cryptographic solutions.' },
  { domain: '2', code: '2.1', title: 'Explain characteristics of threats and vulnerabilities.' },
  { domain: '2', code: '2.2', title: 'Describe common threat actors and motivations.' },
  { domain: '2', code: '2.3', title: 'Describe threat vectors and sources.' },
  { domain: '2', code: '2.4', title: 'Explain types of vulnerabilities and attack surfaces.' },
  { domain: '2', code: '2.5', title: 'Given a scenario, analyze indicators of malicious activity.' },
  { domain: '2', code: '2.6', title: 'Summarize threats and vulnerabilities associated with artificial intelligence (AI) usage.' },
  { domain: '3', code: '3.1', title: 'Compare and contrast security implications of different architecture models.' },
  { domain: '3', code: '3.2', title: 'Given a scenario, manage the security architecture to best protect the infrastructure.' },
  { domain: '3', code: '3.3', title: 'Summarize concepts and strategies used to protect data.' },
  { domain: '3', code: '3.4', title: 'Explain the importance of resilience and recovery in security architecture.' },
  { domain: '4', code: '4.1', title: 'Given a scenario, apply mitigating controls, techniques, and solutions to secure the environment.' },
  { domain: '4', code: '4.2', title: 'Explain the security implications of proper hardware, software, and data asset management.' },
  { domain: '4', code: '4.3', title: 'Given a scenario, perform tasks associated with vulnerability management.' },
  { domain: '4', code: '4.4', title: 'Explain security alerting and monitoring concepts and tools.' },
  { domain: '4', code: '4.5', title: 'Given a scenario, apply concepts related to identity and access management.' },
  { domain: '4', code: '4.6', title: 'Given a scenario, apply automation and orchestration solutions to secure operations.' },
  { domain: '4', code: '4.7', title: 'Summarize concepts associated with incident response activities.' },
  { domain: '4', code: '4.8', title: 'Given a scenario, use data, artifacts and sources to support a security investigation.' },
  { domain: '5', code: '5.1', title: 'Explain the importance of governance, risk, and compliance artifacts.' },
  { domain: '5', code: '5.2', title: 'Explain the impact of risk management processes on the security of the organization.' },
  { domain: '5', code: '5.3', title: 'Explain the assessment and management processes associated with third-party risk.' },
  { domain: '5', code: '5.4', title: 'Summarize elements of effective security compliance.' },
  { domain: '5', code: '5.5', title: 'Explain concepts associated with audit and assessment activities.' },
  { domain: '5', code: '5.6', title: 'Given a scenario, apply security awareness concepts to improve organizational security.' },
]);

/** Load the persisted checklist map `{ [objectiveCode]: boolean }` from `sofos:checklist`. */
export function loadChecklist() {
  const raw = loadJson(CHECKLIST_KEY, {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [code, val] of Object.entries(raw)) {
    const key = String(code || '').trim();
    if (key && val === true) clean[key] = true;
  }
  return clean;
}

/** Save the checklist map to `sofos:checklist`. */
export function saveChecklist(map) {
  const clean = {};
  if (map && typeof map === 'object' && !Array.isArray(map)) {
    for (const [code, val] of Object.entries(map)) {
      const key = String(code || '').trim();
      if (key && val === true) clean[key] = true;
    }
  }
  return saveJson(CHECKLIST_KEY, clean);
}

/** Toggle a single objective code in `sofos:checklist` and return its new boolean state. */
export function toggleObjectiveChecked(code) {
  const key = String(code || '').trim();
  if (!key) return false;
  const current = loadChecklist();
  const next = !current[key];
  if (next) current[key] = true;
  else delete current[key];
  saveChecklist(current);
  return next;
}

/** Load the persisted target exam date string (`YYYY-MM-DD`) or `null` if unset. */
export function loadExamDate() {
  const raw = loadJson(EXAM_DATE_KEY, null);
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return ISO_DATE_RE.test(trimmed) ? trimmed : null;
}

/** Save or clear the target exam date (`YYYY-MM-DD`) in `sofos:exam-date`. */
export function saveExamDate(dateStr) {
  const trimmed = String(dateStr || '').trim();
  if (!trimmed) {
    removeKey(EXAM_DATE_KEY);
    return null;
  }
  if (!ISO_DATE_RE.test(trimmed)) return loadExamDate();
  saveJson(EXAM_DATE_KEY, trimmed);
  return trimmed;
}

/**
 * Compute days remaining until the target exam date and recommended daily practice pace.
 * @param {string|null} dateStr Target exam date in `YYYY-MM-DD` format.
 * @param {number} remainingItems Number of remaining unseen/target questions to cover.
 * @param {number} [nowMs] Reference current timestamp in ms.
 * @returns {object|null} Countdown summary or null when no valid date is set.
 */
export function computeExamCountdown(dateStr, remainingItems = 0, nowMs = Date.now()) {
  if (!dateStr || !ISO_DATE_RE.test(String(dateStr).trim())) return null;
  const [y, m, d] = String(dateStr).trim().split('-').map(Number);
  const targetUtc = Date.UTC(y, m - 1, d);
  const nowDate = new Date(nowMs);
  const todayUtc = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate());
  const daysRemaining = Math.round((targetUtc - todayUtc) / MS_PER_DAY);
  const remaining = Math.max(0, Math.floor(Number(remainingItems) || 0));
  const recommendedPerDay = daysRemaining > 0
    ? (remaining > 0 ? Math.max(1, Math.ceil(remaining / daysRemaining)) : 10)
    : (remaining > 0 ? Math.min(remaining, 30) : 10);
  return {
    targetDate: String(dateStr).trim(),
    daysRemaining,
    isPast: daysRemaining < 0,
    isToday: daysRemaining === 0,
    remainingItems: remaining,
    recommendedPerDay,
  };
}

// Resolve canonical objective catalog from manifest (excluding 801-only objectives in 701 mode).
function resolveObjectiveCatalog(manifest, examVersion = '801') {
  const fromManifest = [];
  if (Array.isArray(manifest?.domains)) {
    for (const dom of manifest.domains) {
      const domId = String(dom.id);
      for (const obj of (dom.objectives || [])) {
        if (obj?.code) {
          fromManifest.push({ domain: domId, code: String(obj.code), title: String(obj.title || `Objective ${obj.code}`) });
        }
      }
    }
  }
  const list = fromManifest.length >= 27 ? fromManifest : SY0801_OBJECTIVES;
  return normalizeExamVersion(examVersion) === '701'
    ? list.filter((o) => !SY0801_ONLY_OBJECTIVES.has(o.code))
    : list;
}

/**
 * Combine `sofos:checklist` manual checkmarks with live per-objective mastery from `sofos:stats`.
 * @param {object} stats Local stats map.
 * @param {object} manifest Public manifest.
 * @param {object} [checkedMap] Optional checklist map override (defaults to `loadChecklist()`).
 * @param {string} [examVersion] Active exam version ('801' | '701').
 * @returns {object} Summary `{ total, checkedCount, practicedCount, masteredCount, objectives }`.
 */
export function getChecklistSummary(stats = {}, manifest = {}, checkedMap = null, examVersion = '801') {
  const checked = checkedMap && typeof checkedMap === 'object' ? checkedMap : loadChecklist();
  const catalog = resolveObjectiveCatalog(manifest, examVersion);
  const breakdown = objectiveBreakdown(stats, manifest, { examVersion });
  const byCode = new Map(breakdown.map((o) => [o.code, o]));

  let checkedCount = 0;
  let practicedCount = 0;
  let masteredCount = 0;

  const objectives = catalog.map((base) => {
    const stat = byCode.get(base.code) || {
      totalItems: 0,
      learningItems: 0,
      uniqueSeen: 0,
      attempts: 0,
      scoreBp: 0,
      accuracyPct: null,
      missedCount: 0,
    };
    const isChecked = Boolean(checked[base.code]);
    if (isChecked) checkedCount += 1;
    if (stat.attempts > 0) practicedCount += 1;
    const isMastered = stat.attempts >= 3 && stat.scoreBp >= 8000;
    if (isMastered) masteredCount += 1;
    let status = 'not-started';
    if (isMastered) status = 'mastered';
    else if (stat.attempts > 0 && stat.scoreBp < 7000) status = 'needs-work';
    else if (stat.attempts > 0) status = 'in-progress';

    return {
      domain: base.domain,
      code: base.code,
      title: base.title,
      checked: isChecked,
      attempts: stat.attempts,
      uniqueSeen: stat.uniqueSeen,
      totalItems: stat.totalItems,
      learningItems: stat.learningItems,
      scoreBp: stat.scoreBp,
      accuracyPct: stat.accuracyPct,
      missedCount: stat.missedCount,
      status,
    };
  });

  return {
    total: objectives.length,
    checkedCount,
    practicedCount,
    masteredCount,
    objectives,
  };
}

// Format status prose for the optional exam countdown widget.
function formatCountdownStatus(info) {
  if (!info) return 'Set an optional exam date to track days remaining and daily question pace.';
  if (info.isToday) return 'Exam day is today — do a light review of flagged questions and trust your preparation.';
  const unit = Math.abs(info.daysRemaining) === 1 ? 'day' : 'days';
  if (info.isPast) return `Target date (${info.targetDate}) was ${Math.abs(info.daysRemaining)} ${unit} ago. Update or clear it to plan your next target.`;
  return `${info.daysRemaining} ${unit} remaining · Recommended pace: ${info.recommendedPerDay} questions/day (${info.remainingItems} unseen learning items left).`;
}

/**
 * Build the optional Exam Date Countdown panel (`localStorage['sofos:exam-date']`).
 * Shows days remaining and recommended daily question pace.
 * @param {object} opts `{ stats, manifest, onChange, embedded, examVersion }`.
 * @returns {HTMLElement} Section panel or embedded block element.
 */
export function buildExamCountdownWidget({ stats = {}, manifest = {}, onChange, embedded = false, examVersion = '801' } = {}) {
  const panel = el(embedded ? 'div' : 'section', embedded ? 'sofos-countdown-block' : 'panel sofos-countdown-panel');
  if (!embedded) {
    panel.dataset.tone = 'blue';
    const head = el('div', 'step-head');
    head.append(el('span', 'num', 'Exam Target'), el('h2', 'sofos-h2', `${getExamLabel(examVersion)} Exam Countdown`));
    panel.appendChild(head);
  }
  const learningTotal = Object.values(manifest?.items || {})
    .filter((m) => m?.bank !== 'test' && isItemEligibleForExamVersion(m, examVersion)).length || 1039;
  const seenLearning = Object.keys(stats || {})
    .filter((id) => {
      const m = manifest?.items?.[id];
      return m?.bank !== 'test' && isItemEligibleForExamVersion(m, examVersion);
    }).length;
  const remainingItems = Math.max(0, learningTotal - seenLearning);

  const controls = el('div', 'sofos-countdown-controls');
  const field = el('label', 'field', 'Target exam date (optional)');
  const input = document.createElement('input');
  input.type = 'date';
  input.id = 'sofos-exam-date';
  input.value = loadExamDate() || '';
  field.appendChild(input);

  const clearBtn = el('button', 'small sofos-btn', 'Clear');
  clearBtn.type = 'button';
  clearBtn.hidden = !input.value;

  const statusBox = el('p', 'sofos-countdown-status muted', '');
  statusBox.setAttribute('aria-live', 'polite');

  // Refresh countdown prose and clear-button visibility after date changes.
  const updateView = () => {
    const saved = loadExamDate();
    clearBtn.hidden = !saved;
    statusBox.textContent = formatCountdownStatus(computeExamCountdown(saved, remainingItems));
  };
  input.addEventListener('change', () => { saveExamDate(input.value); updateView(); onChange?.(loadExamDate()); });
  clearBtn.addEventListener('click', () => { input.value = ''; saveExamDate(''); updateView(); onChange?.(null); });

  controls.append(field, clearBtn);
  panel.append(controls, statusBox);
  updateView();
  return panel;
}

// Build a single SY0-801 objective row with checkbox, live mastery badge, Read Scholar, and Quiz actions.
function buildObjectiveRow(obj, list, sumCount, refreshSummaryLine, onDrill, onScholar) {
  const row = el('div', 'sofos-checklist-row');
  row.dataset.objective = obj.code;

  const left = el('label', 'sofos-checklist-label');
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = obj.checked;
  cb.setAttribute('aria-label', `Mark objective ${obj.code} complete`);
  cb.addEventListener('change', () => {
    obj.checked = toggleObjectiveChecked(obj.code);
    cb.checked = obj.checked;
    const nowChecked = list.filter((o) => o.checked).length;
    sumCount.textContent = `(${nowChecked}/${list.length})`;
    refreshSummaryLine();
  });

  const titleWrap = el('span', '');
  titleWrap.append(el('strong', 'mono', `${obj.code} `), document.createTextNode(obj.title));
  left.append(cb, titleWrap);

  const right = el('div', 'sofos-checklist-actions');
  const ratio = obj.accuracyPct !== null ? obj.scoreBp / 10000 : null;
  const masteryTag = el(
    'span',
    `tag mono ${obj.attempts >= 3 ? scoreTone(ratio) : 'muted'}`,
    obj.accuracyPct !== null ? `${obj.accuracyPct}% · ${obj.uniqueSeen}/${obj.totalItems}` : `New · 0/${obj.totalItems}`,
  );
  right.appendChild(masteryTag);

  const scholarBtn = el('button', 'small sofos-btn', 'Read Scholar');
  scholarBtn.type = 'button';
  scholarBtn.dataset.tone = 'scholar';
  scholarBtn.setAttribute('aria-label', `Read Scholar for objective ${obj.code}`);
  scholarBtn.addEventListener('click', () => {
    if (typeof onScholar === 'function') onScholar(obj);
    else navigate('scholar', { domain: obj.domain });
  });
  right.appendChild(scholarBtn);

  const drillBtn = el('button', 'small sofos-btn', 'Quiz');
  drillBtn.type = 'button';
  drillBtn.setAttribute('aria-label', `Quiz objective ${obj.code}`);
  drillBtn.addEventListener('click', () => onDrill?.(obj));
  right.appendChild(drillBtn);

  row.append(left, right);
  return row;
}

// Build one collapsible domain section inside the Objective Checklist panel.
function buildChecklistDomainDetails(domId, list, domainNames, refreshSummaryLine, onDrill, onScholar) {
  const domChecked = list.filter((o) => o.checked).length;
  const details = document.createElement('details');
  details.className = 'sofos-checklist-domain';

  const sum = document.createElement('summary');
  const sumTitle = el('span', 'sofos-checklist-domain-title', domainNames[domId] || `Domain ${domId}`);
  const sumCount = el('span', 'muted mono sofos-checklist-count', `(${domChecked}/${list.length})`);
  sum.append(el('span', 'unit-number', `D${domId}`), sumTitle, sumCount);
  details.appendChild(sum);

  const rows = el('div', 'stack sofos-checklist-rows');
  for (const obj of list) {
    rows.appendChild(buildObjectiveRow(obj, list, sumCount, refreshSummaryLine, onDrill, onScholar));
  }
  details.appendChild(rows);
  return details;
}

/**
 * Build the interactive Objective Study Planner panel with optional exam countdown,
 * live per-objective mastery, Read Scholar link, and 1-click Quiz button (all 5 domains collapsed by default).
 * @param {object} opts `{ stats, manifest, onDrill, onScholar, includeCountdown, examVersion }`.
 * @returns {HTMLElement} Section panel element.
 */
export function buildObjectiveChecklistWidget({
  stats = {}, manifest = {}, onDrill, onScholar, includeCountdown = false, examVersion = '801',
} = {}) {
  const panel = el('section', 'panel sofos-checklist-panel');
  panel.dataset.tone = 'blue';

  const ver = normalizeExamVersion(examVersion);
  const domainNames = getDomainNames(ver);
  const summary = getChecklistSummary(stats, manifest, null, ver);
  const head = el('div', 'step-head');
  head.append(
    el('span', 'num', includeCountdown ? `Study Planner · ${summary.total} Objectives` : `${summary.total} Objectives`),
    el('h2', 'sofos-h2', includeCountdown ? 'Exam Target & Objective Checklist' : `${getExamLabel(ver)} Objective Checklist`),
  );
  panel.appendChild(head);
  if (includeCountdown) {
    panel.appendChild(buildExamCountdownWidget({ stats, manifest, embedded: true, examVersion: ver }));
  }

  const metaLine = el(
    'p',
    'label sofos-checklist-summary',
    `${summary.checkedCount} of ${summary.total} checked · ${summary.practicedCount} practiced · ${summary.masteredCount} mastered (≥80%)`,
  );
  panel.appendChild(metaLine);
  const refreshSummaryLine = () => {
    const latest = getChecklistSummary(stats, manifest, null, ver);
    metaLine.textContent = `${latest.checkedCount} of ${latest.total} checked · ${latest.practicedCount} practiced · ${latest.masteredCount} mastered (≥80%)`;
  };

  const byDomain = new Map();
  for (const obj of summary.objectives) {
    if (!byDomain.has(obj.domain)) byDomain.set(obj.domain, []);
    byDomain.get(obj.domain).push(obj);
  }
  for (const domId of ['1', '2', '3', '4', '5']) {
    const list = byDomain.get(domId) || [];
    if (list.length) panel.appendChild(buildChecklistDomainDetails(domId, list, domainNames, refreshSummaryLine, onDrill, onScholar));
  }
  return panel;
}
