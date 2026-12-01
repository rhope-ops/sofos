/**
 * Interactive 27-Objective SY0-801 Checklist & Optional Exam Date Countdown (F-15).
 * Persists manual objective checkmarks in `localStorage['sofos:checklist']` and target
 * exam date in `localStorage['sofos:exam-date']`, combining them with live per-objective
 * mastery from `sofos:stats` and 1-click objective quiz drill actions.
 */

import { DOMAIN_NAMES } from './app-state.mjs';
import { loadJson, saveJson, removeKey } from './storage.mjs';
import { objectiveBreakdown, scoreTone } from './analytics.mjs';
import { el } from './setup-ui.mjs';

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

// Resolve canonical 27-objective catalog from manifest (falling back to SY0801_OBJECTIVES).
function resolveObjectiveCatalog(manifest) {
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
  return fromManifest.length >= 27 ? fromManifest : SY0801_OBJECTIVES;
}

/**
 * Combine `sofos:checklist` manual checkmarks with live per-objective mastery from `sofos:stats`.
 * @param {object} stats Local stats map.
 * @param {object} manifest Public manifest.
 * @param {object} [checkedMap] Optional checklist map override (defaults to `loadChecklist()`).
 * @returns {object} Summary `{ total, checkedCount, practicedCount, masteredCount, objectives }`.
 */
export function getChecklistSummary(stats = {}, manifest = {}, checkedMap = null) {
  const checked = checkedMap && typeof checkedMap === 'object' ? checkedMap : loadChecklist();
  const catalog = resolveObjectiveCatalog(manifest);
  const breakdown = objectiveBreakdown(stats, manifest);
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

/**
 * Build the optional Exam Date Countdown panel (`localStorage['sofos:exam-date']`).
 * Shows days remaining and recommended daily question pace.
 * @param {object} opts `{ stats, manifest, onChange }`.
 * @returns {HTMLElement} Section panel element.
 */
export function buildExamCountdownWidget({ stats = {}, manifest = {}, onChange } = {}) {
  const panel = el('section', 'panel sofos-countdown-panel');
  panel.dataset.tone = 'violet';

  const head = el('div', 'step-head');
  head.appendChild(el('span', 'num', 'Exam Target'));
  head.appendChild(el('h2', 'sofos-h2', 'SY0-801 Exam Countdown'));
  panel.appendChild(head);

  const learningTotal = Object.values(manifest?.items || {}).filter((m) => m?.bank !== 'test').length || 1027;
  const seenLearning = Object.keys(stats || {}).filter((id) => manifest?.items?.[id]?.bank !== 'test').length;
  const remainingItems = Math.max(0, learningTotal - seenLearning);

  const controls = el('div', 'sofos-countdown-controls');
  controls.style.display = 'flex';
  controls.style.flexWrap = 'wrap';
  controls.style.alignItems = 'flex-end';
  controls.style.gap = '0.75rem';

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

  const updateView = () => {
    const saved = loadExamDate();
    clearBtn.hidden = !saved;
    const info = computeExamCountdown(saved, remainingItems);
    if (!info) {
      statusBox.textContent = 'Set an optional exam date to track days remaining and a recommended daily question pace.';
      return;
    }
    if (info.isToday) {
      statusBox.textContent = 'Exam day is today — do a light review of flagged questions and trust your preparation.';
    } else if (info.isPast) {
      statusBox.textContent = `Target date (${info.targetDate}) was ${Math.abs(info.daysRemaining)} ${Math.abs(info.daysRemaining) === 1 ? 'day' : 'days'} ago. Update or clear it to plan your next target.`;
    } else {
      statusBox.textContent = `${info.daysRemaining} ${info.daysRemaining === 1 ? 'day' : 'days'} remaining · Recommended pace: ${info.recommendedPerDay} questions/day (${info.remainingItems} unseen learning items left).`;
    }
  };

  input.addEventListener('change', () => {
    saveExamDate(input.value);
    updateView();
    onChange?.(loadExamDate());
  });
  clearBtn.addEventListener('click', () => {
    input.value = '';
    saveExamDate('');
    updateView();
    onChange?.(null);
  });

  controls.append(field, clearBtn);
  panel.append(controls, statusBox);
  updateView();
  return panel;
}

/**
 * Build the interactive 27-Objective SY0-801 Checklist panel with live per-objective mastery
 * and a 1-click Drill button to launch a quiz on any objective.
 * @param {object} opts `{ stats, manifest, onDrill }`.
 * @returns {HTMLElement} Section panel element.
 */
export function buildObjectiveChecklistWidget({ stats = {}, manifest = {}, onDrill } = {}) {
  const panel = el('section', 'panel sofos-checklist-panel');
  panel.dataset.tone = 'scholar';

  const summary = getChecklistSummary(stats, manifest);

  const head = el('div', 'step-head');
  head.appendChild(el('span', 'num', '27 Objectives'));
  head.appendChild(el('h2', 'sofos-h2', 'SY0-801 Objective Checklist'));
  panel.appendChild(head);

  const metaLine = el(
    'p',
    'label sofos-checklist-summary',
    `${summary.checkedCount} of ${summary.total} checked · ${summary.practicedCount} practiced · ${summary.masteredCount} mastered (≥80%)`,
  );
  panel.appendChild(metaLine);

  const refreshSummaryLine = () => {
    const latest = getChecklistSummary(stats, manifest);
    metaLine.textContent = `${latest.checkedCount} of ${latest.total} checked · ${latest.practicedCount} practiced · ${latest.masteredCount} mastered (≥80%)`;
  };

  const byDomain = new Map();
  for (const obj of summary.objectives) {
    if (!byDomain.has(obj.domain)) byDomain.set(obj.domain, []);
    byDomain.get(obj.domain).push(obj);
  }

  for (const domId of ['1', '2', '3', '4', '5']) {
    const list = byDomain.get(domId) || [];
    if (!list.length) continue;
    const domChecked = list.filter((o) => o.checked).length;
    const details = document.createElement('details');
    details.className = 'sofos-checklist-domain';
    if (domId === '1') details.open = true;

    const sum = document.createElement('summary');
    sum.style.cursor = 'pointer';
    sum.style.padding = '0.5rem 0';
    sum.style.fontWeight = '600';
    const sumCount = el('span', 'muted mono', ` (${domChecked}/${list.length})`);
    sum.append(el('span', 'unit-number', `D${domId}`), document.createTextNode(` ${DOMAIN_NAMES[domId] || `Domain ${domId}`}`), sumCount);
    details.appendChild(sum);

    const rows = el('div', 'stack sofos-checklist-rows');
    for (const obj of list) {
      const row = el('div', 'card row sofos-checklist-row');
      row.dataset.objective = obj.code;
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.justifyContent = 'space-between';
      row.style.gap = '0.75rem';
      row.style.flexWrap = 'wrap';

      const left = el('label', 'sofos-checklist-label');
      left.style.display = 'flex';
      left.style.alignItems = 'flex-start';
      left.style.gap = '0.5rem';
      left.style.flex = '1 1 220px';
      left.style.cursor = 'pointer';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = obj.checked;
      cb.setAttribute('aria-label', `Mark objective ${obj.code} complete`);
      cb.addEventListener('change', () => {
        obj.checked = toggleObjectiveChecked(obj.code);
        cb.checked = obj.checked;
        const nowChecked = list.filter((o) => o.checked).length;
        sumCount.textContent = ` (${nowChecked}/${list.length})`;
        refreshSummaryLine();
      });

      const titleWrap = el('span', '');
      const codeStrong = el('strong', 'mono', `${obj.code} `);
      titleWrap.append(codeStrong, document.createTextNode(obj.title));
      left.append(cb, titleWrap);

      const right = el('div', 'sofos-checklist-actions');
      right.style.display = 'flex';
      right.style.alignItems = 'center';
      right.style.gap = '0.5rem';

      const ratio = obj.accuracyPct !== null ? obj.scoreBp / 10000 : null;
      const masteryTag = el(
        'span',
        `tag mono ${obj.attempts >= 3 ? scoreTone(ratio) : 'muted'}`,
        obj.accuracyPct !== null ? `${obj.accuracyPct}% · ${obj.uniqueSeen}/${obj.totalItems}` : `New · 0/${obj.totalItems}`,
      );
      right.appendChild(masteryTag);

      const drillBtn = el('button', 'small sofos-btn', 'Drill');
      drillBtn.type = 'button';
      drillBtn.setAttribute('aria-label', `Drill objective ${obj.code}`);
      drillBtn.addEventListener('click', () => onDrill?.(obj));
      right.appendChild(drillBtn);

      row.append(left, right);
      rows.appendChild(row);
    }
    details.appendChild(rows);
    panel.appendChild(details);
  }

  return panel;
}
