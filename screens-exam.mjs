/**
 * Exam (90 Qs / 90 min, D48) and Adaptive CAT (Beta, R29) screen renderers
 * for Sofos. Integrates exam-draw.mjs, exam.mjs, adaptive.mjs, exam-ui.mjs,
 * and telemetry.mjs batch flushing at session completion.
 */

import { state, setState, DOMAIN_NAMES } from './app-state.mjs';
import { loadAllBankShards } from './data-load.mjs';
import { saveExam, clearExam, saveAdaptive, clearAdaptive, recordStat } from './storage.mjs';
import { getSettings } from './settings.mjs';
import { navigate } from './nav.mjs';
import { EXAM_COUNT, EXAM_MINUTES, drawExam } from './exam-draw.mjs';
import {
  createExamSession, remainingExamMs, saveExamResponse,
  toggleExamFlag, navigateExam, examProgressCounts, finalizeExam
} from './exam.mjs';
import {
  MIN_ITEMS, MAX_ITEMS, ADAPTIVE_MINUTES, R29_DISCLAIMER,
  createAdaptiveSession, selectNextAdaptiveItem, recordAdaptiveAnswer,
  shouldStopAdaptive, finalizeAdaptive
} from './adaptive.mjs';
import { scoreItem } from './engine.mjs';
import { timeBucket } from './analytics.mjs';
import { createTelemetrySession, buildBatchPayload, sendTelemetryBatch } from './telemetry.mjs';
import { el } from './setup-ui.mjs';
import { startCountdown, buildExamNavigator, renderAssessmentCard } from './exam-ui.mjs';

let activeExamCleanup = null;
let activeAdaptivePool = [];

// Clean up any active countdown timer before re-rendering a screen.
function clearActiveTimer() {
  if (typeof activeExamCleanup === 'function') {
    activeExamCleanup();
    activeExamCleanup = null;
  }
}

/**
 * Render the 90-question / 90-minute Exam setup screen (D48: no 100Q/2h toggle).
 * @param {HTMLElement} container Root screen container.
 */
export function renderExamSetupScreen(container) {
  clearActiveTimer();
  container.innerHTML = '';
  const sec = el('section', 'sofos-screen sofos-exam-setup');
  sec.appendChild(el('h1', 'sofos-h1', 'SY0-801 Practice Exam'));
  sec.appendChild(el('p', 'sofos-lead', `${EXAM_COUNT} questions · ${EXAM_MINUTES} minutes · 4–5 PBQs placed first.`));

  const rules = el('ul', 'sofos-list');
  [
    'Follows official SY0-801 domain weights (16/24/19/27/14%).',
    'Free navigation: skip, flag, and return to any question before submitting.',
    'Partial credit applies to performance-based questions (PBQs).',
    'No hints or answer feedback during the timed exam.'
  ].forEach((txt) => rules.appendChild(el('li', '', txt)));
  sec.appendChild(rules);

  const errMsg = el('p', 'sofos-error', '');
  const startBtn = el('button', 'sofos-btn sofos-btn-primary', 'Start 90-Minute Exam');
  startBtn.type = 'button';

  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    errMsg.textContent = '';
    const testItems = await loadAllBankShards('test');
    startBtn.disabled = false;
    if (!testItems.length) {
      errMsg.textContent = 'Test bank shards are not available yet.';
      return;
    }
    const drawn = drawExam(testItems);
    const exam = createExamSession(drawn);
    saveExam(exam);
    setState({ exam });
    navigate('exam');
  });

  sec.appendChild(startBtn);
  sec.appendChild(errMsg);
  container.appendChild(sec);
}

// Finalize exam, record local stats, flush telemetry batch, and navigate to results.
function completeExamAndFlush(exam, timedOut) {
  clearActiveTimer();
  const summary = finalizeExam(exam, Date.now(), timedOut);
  for (const item of exam.items) {
    const res = exam.results[item.id];
    if (res) {
      recordStat(item.id, { scoreBp: res.scoreBp, assisted: false, mode: 'exam' });
    }
  }
  const settings = getSettings();
  if (settings.telemetryOptIn && summary.telemetryEvents.length) {
    const payload = buildBatchPayload('exam', summary.telemetryEvents);
    sendTelemetryBatch(payload, { telemetryOptIn: true });
  }
  clearExam();
  setState({ exam: { ...exam, summary } });
  navigate('exam-results');
}

// Build exam action buttons (Prev, Flag, Next, Submit Exam).
function buildExamActions(exam, item, getResp, rerender) {
  const row = el('div', 'sofos-action-row');
  const prevBtn = el('button', 'sofos-btn', 'Previous');
  prevBtn.type = 'button';
  prevBtn.disabled = exam.index === 0;
  prevBtn.addEventListener('click', () => {
    saveExamResponse(exam, item.id, getResp());
    navigateExam(exam, exam.index - 1);
    saveExam(exam);
    rerender();
  });

  const flagBtn = el('button', 'sofos-btn', exam.flagged[item.id] ? 'Unflag' : 'Flag for Review');
  flagBtn.type = 'button';
  flagBtn.addEventListener('click', () => {
    toggleExamFlag(exam, item.id);
    saveExam(exam);
    rerender();
  });

  const nextBtn = el('button', 'sofos-btn sofos-btn-primary', 'Next');
  nextBtn.type = 'button';
  nextBtn.disabled = exam.index >= exam.items.length - 1;
  nextBtn.addEventListener('click', () => {
    saveExamResponse(exam, item.id, getResp());
    navigateExam(exam, exam.index + 1);
    saveExam(exam);
    rerender();
  });

  const finishBtn = el('button', 'sofos-btn sofos-btn-danger', 'Submit Exam');
  finishBtn.type = 'button';
  finishBtn.addEventListener('click', () => {
    saveExamResponse(exam, item.id, getResp());
    completeExamAndFlush(exam, false);
  });

  [prevBtn, flagBtn, nextBtn, finishBtn].forEach((b) => row.appendChild(b));
  return row;
}

/**
 * Render the active 90-minute Exam screen with countdown, navigator, and PBQ/MC host.
 * @param {HTMLElement} container Root screen container.
 */
export function renderExamScreen(container) {
  clearActiveTimer();
  container.innerHTML = '';
  const exam = state.exam;
  if (!exam || !exam.items?.length) {
    navigate('exam-setup');
    return;
  }

  const item = exam.items[exam.index];
  const sec = el('section', 'sofos-screen sofos-exam-screen');
  const bar = el('div', 'sofos-row-between sofos-exam-bar');
  const counts = examProgressCounts(exam);
  bar.appendChild(el('span', 'sofos-badge', `Q ${exam.index + 1} / ${exam.items.length} · ${counts.answered} answered`));
  const timerEl = el('span', 'sofos-timer', '90:00');
  bar.appendChild(timerEl);
  sec.appendChild(bar);

  const cardHost = el('div', '');
  sec.appendChild(cardHost);

  const ctrl = renderAssessmentCard(cardHost, item, {
    mode: 'exam',
    seed: `${exam.id}-${item.id}`,
    initialResponse: exam.responses[item.id],
    onChange: (resp) => {
      saveExamResponse(exam, item.id, resp);
      saveExam(exam);
    }
  });

  // Re-render the exam screen after navigation or flag updates.
  const rerender = () => renderExamScreen(container);
  sec.appendChild(buildExamActions(exam, item, () => ctrl.getResponse(), rerender));
  sec.appendChild(buildExamNavigator(exam, (idx) => {
    saveExamResponse(exam, item.id, ctrl.getResponse());
    navigateExam(exam, idx);
    saveExam(exam);
    rerender();
  }));

  container.appendChild(sec);
  activeExamCleanup = startCountdown(
    timerEl,
    () => remainingExamMs(exam, Date.now()),
    () => {
      saveExamResponse(exam, item.id, ctrl.getResponse());
      completeExamAndFlush(exam, true);
    }
  );
}

/**
 * Render the Exam Results screen with score, domain breakdown, and missed review.
 * @param {HTMLElement} container Root screen container.
 */
export function renderExamResultsScreen(container) {
  clearActiveTimer();
  container.innerHTML = '';
  const summary = state.exam?.summary;
  if (!summary) {
    navigate('home');
    return;
  }

  const sec = el('section', 'sofos-screen sofos-results-screen');
  sec.appendChild(el('h1', 'sofos-h1', summary.passed ? 'Exam Passed' : 'Exam Complete'));
  const status = summary.timedOut ? ' (Time expired)' : '';
  sec.appendChild(el('p', 'sofos-lead', `Score: ${summary.percent}% (${summary.scoreBp} / 10000 bp)${status}`));

  const domList = el('ul', 'sofos-list');
  for (const d of summary.domains || []) {
    const pct = Math.round(d.scoreBp / 100);
    domList.appendChild(el('li', '', `D${d.domain} ${DOMAIN_NAMES[d.domain] || ''}: ${pct}% (${d.total} items)`));
  }
  sec.appendChild(domList);

  const actions = el('div', 'sofos-action-row');
  const homeBtn = el('button', 'sofos-btn sofos-btn-primary', 'Return Home');
  homeBtn.type = 'button';
  homeBtn.addEventListener('click', () => navigate('home'));
  const retryBtn = el('button', 'sofos-btn', 'New Exam');
  retryBtn.type = 'button';
  retryBtn.addEventListener('click', () => navigate('exam-setup'));
  actions.appendChild(homeBtn);
  actions.appendChild(retryBtn);
  sec.appendChild(actions);
  container.appendChild(sec);
}

/**
 * Render the Adaptive CAT (Beta) setup screen with R29 disclaimer.
 * @param {HTMLElement} container Root screen container.
 */
export function renderAdaptiveSetupScreen(container) {
  clearActiveTimer();
  container.innerHTML = '';
  const sec = el('section', 'sofos-screen sofos-adaptive-setup');
  sec.appendChild(el('span', 'sofos-badge sofos-badge-beta', 'Beta'));
  sec.appendChild(el('h1', 'sofos-h1', 'Adaptive Practice Exam (Beta)'));
  sec.appendChild(el('p', 'sofos-lead', `${MIN_ITEMS}–${MAX_ITEMS} questions · ${ADAPTIVE_MINUTES} minutes · 100–900 scale.`));
  sec.appendChild(el('p', 'sofos-disclaimer', R29_DISCLAIMER));

  const errMsg = el('p', 'sofos-error', '');
  const startBtn = el('button', 'sofos-btn sofos-btn-primary', 'Start Adaptive Session');
  startBtn.type = 'button';

  startBtn.addEventListener('click', async () => {
    startBtn.disabled = true;
    errMsg.textContent = '';
    const testItems = await loadAllBankShards('test');
    startBtn.disabled = false;
    if (!testItems.length) {
      errMsg.textContent = 'Test bank shards are not available yet.';
      return;
    }
    activeAdaptivePool = testItems;
    const session = createAdaptiveSession(testItems);
    const firstItem = selectNextAdaptiveItem(session, testItems);
    session.currentItem = firstItem;
    saveAdaptive(session);
    setState({ adaptive: session });
    navigate('adaptive');
  });

  sec.appendChild(startBtn);
  sec.appendChild(errMsg);
  container.appendChild(sec);
}

// Finalize adaptive CAT session, flush telemetry batch, and show results.
function finishAdaptiveSession(session, timedOut) {
  clearActiveTimer();
  const summary = finalizeAdaptive(session, timedOut);
  const settings = getSettings();
  if (settings.telemetryOptIn && session.history.length) {
    const tel = createTelemetrySession('adaptive', { telemetryOptIn: true });
    for (const h of session.history) {
      if (h.result) {
        tel.record({ id: h.itemId, format: h.format }, h.result, { assisted: false, elapsedMs: h.elapsedMs });
      }
    }
    tel.flush();
  }
  clearAdaptive();
  setState({ adaptive: { ...session, summary } });
  navigate('adaptive-results');
}

/**
 * Render the active Adaptive CAT (Beta) screen.
 * @param {HTMLElement} container Root screen container.
 */
export function renderAdaptiveScreen(container) {
  clearActiveTimer();
  container.innerHTML = '';
  const session = state.adaptive;
  if (!session || !session.currentItem) {
    navigate('adaptive-setup');
    return;
  }

  const item = session.currentItem;
  const sec = el('section', 'sofos-screen sofos-adaptive-screen');
  const bar = el('div', 'sofos-row-between sofos-exam-bar');
  bar.appendChild(el('span', 'sofos-badge sofos-badge-beta', `Adaptive Beta · Item ${session.n + 1} (${MIN_ITEMS}–${MAX_ITEMS})`));
  const timerEl = el('span', 'sofos-timer', '90:00');
  bar.appendChild(timerEl);
  sec.appendChild(bar);

  const cardHost = el('div', '');
  sec.appendChild(cardHost);
  let latestResp = null;
  const ctrl = renderAssessmentCard(cardHost, item, {
    mode: 'adaptive',
    seed: `${session.id}-${item.id}`,
    onChange: (r) => { latestResp = r; }
  });

  const submitBtn = el('button', 'sofos-btn sofos-btn-primary', 'Submit Answer');
  submitBtn.type = 'button';
  submitBtn.addEventListener('click', () => {
    const resp = ctrl.getResponse() ?? latestResp;
    const result = scoreItem(item, resp);
    const elapsedMs = Math.max(0, Date.now() - (session.itemStartedAt || Date.now()));
    recordStat(item.id, { scoreBp: result.scoreBp, assisted: false, mode: 'adaptive' });
    recordAdaptiveAnswer(session, item, result.score, { result, elapsedMs, tb: timeBucket(elapsedMs) });

    const check = shouldStopAdaptive(session, Date.now());
    if (check.stop) {
      finishAdaptiveSession(session, check.timedOut);
      return;
    }
    const nextItem = selectNextAdaptiveItem(session, activeAdaptivePool);
    if (!nextItem) {
      finishAdaptiveSession(session, false);
      return;
    }
    session.currentItem = nextItem;
    saveAdaptive(session);
    renderAdaptiveScreen(container);
  });

  sec.appendChild(el('div', 'sofos-action-row')).appendChild(submitBtn);
  container.appendChild(sec);
  activeExamCleanup = startCountdown(
    timerEl,
    () => Math.max(0, session.durationMs - (Date.now() - session.startedAt)),
    () => finishAdaptiveSession(session, true)
  );
}

/**
 * Render the Adaptive CAT (Beta) Results screen with 100-900 score, Beta badge,
 * notFinished warning on timeout, and R29 disclaimer.
 * @param {HTMLElement} container Root screen container.
 */
export function renderAdaptiveResultsScreen(container) {
  clearActiveTimer();
  container.innerHTML = '';
  const summary = state.adaptive?.summary;
  if (!summary) {
    navigate('home');
    return;
  }

  const sec = el('section', 'sofos-screen sofos-results-screen');
  sec.appendChild(el('span', 'sofos-badge sofos-badge-beta', 'Beta'));
  sec.appendChild(el('h1', 'sofos-h1', summary.notFinished ? 'Adaptive Session Timed Out (Not Finished)' : 'Adaptive Estimate Complete'));
  sec.appendChild(el('p', 'sofos-score-big', `${summary.scaledScore} / 900`));
  sec.appendChild(el('p', 'sofos-lead', `95% CI: ${summary.ciLow}–${summary.ciHigh} · ${summary.itemsTaken} items completed`));
  sec.appendChild(el('p', 'sofos-disclaimer', summary.disclaimer || R29_DISCLAIMER));

  const actions = el('div', 'sofos-action-row');
  const homeBtn = el('button', 'sofos-btn sofos-btn-primary', 'Return Home');
  homeBtn.type = 'button';
  homeBtn.addEventListener('click', () => navigate('home'));
  const againBtn = el('button', 'sofos-btn', 'New Adaptive Session');
  againBtn.type = 'button';
  againBtn.addEventListener('click', () => navigate('adaptive-setup'));
  actions.appendChild(homeBtn);
  actions.appendChild(againBtn);
  sec.appendChild(actions);
  container.appendChild(sec);
}
