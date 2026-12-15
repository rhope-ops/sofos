/**
 * Exam (90 Qs / 90 min, D48) and Adaptive CAT (Beta, R29) screen renderers
 * for Sofos. Integrates exam-draw.mjs, exam.mjs, adaptive.mjs, exam-ui.mjs,
 * and telemetry.mjs batch flushing at session completion.
 */

import {
  state,
  setState,
  getDomainNames,
  getExamLabel,
  formatDomainWeightsPct,
  isItemEligibleForExamVersion,
  normalizeExamVersion,
} from './app-state.mjs';
import { loadAllBankShards } from './data-load.mjs';
import { saveExam, clearExam, saveAdaptive, clearAdaptive, saveLastResult, loadLastResult, recordStat, loadStats } from './storage.mjs';
import { getSettings } from './settings.mjs';
import { navigate, positionStudyQuestion } from './nav.mjs';
import { EXAM_COUNT, EXAM_MINUTES, drawExam } from './exam-draw.mjs';
import {
  createExamSession, remainingExamMs, saveExamResponse,
  toggleExamFlag, navigateExam, examProgressCounts, finalizeExam, EXAM_PASS_BP, resetItemTimer
} from './exam.mjs';
import {
  MIN_ITEMS, MAX_ITEMS, ADAPTIVE_MINUTES, R29_DISCLAIMER,
  createAdaptiveSession, selectNextAdaptiveItem, recordAdaptiveAnswer,
  shouldStopAdaptive, finalizeAdaptive
} from './adaptive.mjs';
import { scoreItem } from './engine.mjs';
import { timeBucket } from './analytics.mjs';
import { createTelemetrySession, buildBatchPayload, sendTelemetryBatch } from './telemetry.mjs';
import { el, arrowButton, ARROW_BACK, ARROW_NEXT, confirmDialog } from './setup-ui.mjs';
import { formatCountdown, startCountdown, buildExamNavigator, renderAssessmentCard } from './exam-ui.mjs';
import { recordRunHistory } from './history.mjs';

let activeExamCleanup = null;
let lastPositionedExamKey = null;
let activeAdaptivePool = [];
let adaptivePoolPromise = null;

// Clean up any active countdown timer before re-rendering a screen.
function clearActiveTimer({ resetPan = true } = {}) {
  if (typeof activeExamCleanup === 'function') {
    activeExamCleanup();
    activeExamCleanup = null;
  }
  if (resetPan) lastPositionedExamKey = null;
}

// Schedule camera pan to the active assessment question (deduped by panKey when provided).
function scheduleAssessmentPan(sec, panKey = null) {
  if (panKey && lastPositionedExamKey === panKey) return;
  if (panKey) lastPositionedExamKey = panKey;
  if (typeof globalThis.requestAnimationFrame === 'function') {
    globalThis.requestAnimationFrame(() => positionStudyQuestion(sec));
  } else {
    positionStudyQuestion(sec);
  }
}

// Rehydrate activeAdaptivePool from test bank shards after page reload or resume.
async function ensureAdaptivePool() {
  if (activeAdaptivePool.length > 0) {
    return activeAdaptivePool;
  }
  if (!adaptivePoolPromise) {
    adaptivePoolPromise = loadAllBankShards('test')
      .then((items) => {
        if (Array.isArray(items) && items.length) {
          activeAdaptivePool = items;
        }
        return activeAdaptivePool;
      })
      .finally(() => {
        adaptivePoolPromise = null;
      });
  }
  return adaptivePoolPromise;
}

// Rehydrate ID-only exam snapshots (from F-17 storage) back into full item objects.
async function hydrateExamItems(exam) {
  if (!exam || (Array.isArray(exam.items) && exam.items.length > 0)) {
    return exam;
  }
  if (!Array.isArray(exam.itemIds) || !exam.itemIds.length) {
    return exam;
  }
  const pools = [await loadAllBankShards('test')];
  if (exam.includeLearningL34 || exam.itemIds.some((id) => String(id).startsWith('L'))) {
    pools.push(await loadAllBankShards('learning'));
  }
  const byId = new Map();
  for (const list of pools) {
    for (const it of list || []) {
      if (it?.id) byId.set(it.id, it);
    }
  }
  exam.items = exam.itemIds.map((id) => byId.get(id)).filter(Boolean);
  if (!exam.isPaused) {
    resetItemTimer(exam);
  }
  return exam;
}

// Build a key-figure definition item (<dt> + <dd>).
function figureItem(label, value, tone = '') {
  const wrap = document.createElement('div');
  if (tone) wrap.dataset.tone = tone;
  wrap.append(el('dt', '', label), el('dd', '', String(value)));
  return wrap;
}

// Build the in-progress Practice Exam resume banner shown on Exam Setup.
function buildExamResumePanel(exam) {
  const resumePanel = el('section', 'panel resume-panel');
  resumePanel.dataset.tone = 'violet';
  const info = el('div', '');
  const total = exam.items?.length || exam.itemIds?.length || EXAM_COUNT;
  const rem = formatCountdown(remainingExamMs(exam, Date.now()));
  info.append(
    el('p', 'label', 'In Progress'),
    el('h2', '', 'Unfinished Practice Exam'),
    el('p', 'muted', `${total} questions · ${rem} remaining`)
  );
  const resumeBtn = arrowButton('primary sofos-btn sofos-btn-primary', 'Resume Exam', 'next');
  resumeBtn.id = 'resume-exam';
  resumeBtn.dataset.tone = 'violet';
  resumeBtn.addEventListener('click', () => navigate('exam'));
  resumePanel.append(info, resumeBtn);
  return resumePanel;
}

// Build the Exam Blueprint panel with official weights and optional unseen Learning L3-L4 toggle.
function buildExamBlueprintPanel(examVersion, examLabel) {
  const panel = el('section', 'panel exam-setup');
  panel.dataset.tone = 'violet';
  const step = el('div', 'step-head');
  step.append(el('span', 'num', 'Official Pacing'), el('h2', '', 'Exam Blueprint'));
  panel.appendChild(step);
  const figs = el('dl', 'block-figures exam-figures');
  figs.append(
    figureItem('Questions', EXAM_COUNT, 'violet'),
    figureItem('Time limit', `${EXAM_MINUTES}:00`, 'violet'),
    figureItem('PBQs first', '4–5'),
    figureItem('Pass mark', `${Math.round(EXAM_PASS_BP / 100)}%`)
  );
  panel.appendChild(figs);
  const rules = el('ul', 'exam-rules sofos-list');
  const ruleItems = [
    `Follows official ${examLabel} domain weights (${formatDomainWeightsPct(examVersion)}).`,
    ...(examVersion === '701' ? ['Excludes SY0-801-only AI and post-quantum items.'] : []),
    'Prioritizes unseen questions before repeating past items.',
    'Free navigation: skip, flag, and return to any question before submitting.',
    'Partial credit applies to performance-based questions (PBQs).',
    'No hints or answer feedback during the timed exam.'
  ];
  ruleItems.forEach((txt) => rules.appendChild(el('li', '', txt)));
  panel.appendChild(rules);
  const extLabel = el('label', 'card row sofos-toggle-row');
  extLabel.dataset.tone = 'violet';
  const extToggle = Object.assign(document.createElement('input'), { type: 'checkbox', id: 'exam-include-learning' });
  const extCopy = el('span', 'setup-toggle-copy');
  extCopy.append(
    el('strong', '', 'Include unseen L3–L4 Learning items'),
    el('em', 'setup-toggle-sub', 'Also draws unseen Level 3–4 scenario questions from the Learning Bank to reduce repeats after multiple exams.')
  );
  extLabel.append(extToggle, extCopy);
  panel.appendChild(extLabel);
  return { panel, extToggle };
}

// Load test shards (plus optional unseen L3-L4 Learning items), draw an exam, and open it.
async function launchPracticeExam({ examVersion, includeLearning, startBtn, errMsg }) {
  startBtn.disabled = true;
  errMsg.textContent = '';
  const testItems = await loadAllBankShards('test');
  const seenIds = Object.keys(loadStats());
  const seenSet = new Set(seenIds);
  let pool = testItems;
  if (includeLearning) {
    const learningItems = await loadAllBankShards('learning');
    const unseenL34 = learningItems.filter((it) => Number(it.level) >= 3 && !seenSet.has(it.id));
    pool = [...testItems, ...unseenL34];
  }
  startBtn.disabled = false;
  if (!pool.length) {
    errMsg.textContent = 'Test bank shards are not available yet.';
    return;
  }
  const drawn = drawExam(pool, { seenIds, examVersion });
  const exam = Object.assign(createExamSession(drawn), {
    examVersion,
    includeLearningL34: includeLearning,
    priorSeenIds: seenIds,
  });
  saveExam(exam);
  setState({ exam });
  navigate('exam');
}

/**
 * Render the 90-question / 90-minute Exam setup screen (D48: no 100Q/2h toggle).
 * @param {HTMLElement} container Root screen container.
 */
export function renderExamSetupScreen(container) {
  clearActiveTimer();
  container.innerHTML = '';
  const examVersion = normalizeExamVersion(getSettings().examVersion);
  const examLabel = getExamLabel(examVersion);
  const sec = el('section', 'sofos-screen sofos-exam-setup');

  const head = el('div', 'page-head');
  const lbl = el('p', 'label', 'Shared Test Bank · Timed Assessment');
  const tag = el('span', 'tag', 'Exam');
  tag.dataset.tone = 'violet';
  lbl.appendChild(tag);
  head.append(lbl, el('h1', 'sofos-h1', `${examLabel} Practice Exam`), el('p', 'lede sofos-lead', `${EXAM_COUNT} questions · ${EXAM_MINUTES} minutes · 4–5 PBQs placed first.`));
  sec.appendChild(head);

  const openExam = state.exam && !state.exam.finished && !state.exam.summary
    && ((state.exam.items?.length > 0) || (state.exam.itemIds?.length > 0));
  if (openExam) sec.appendChild(buildExamResumePanel(state.exam));

  const { panel, extToggle } = buildExamBlueprintPanel(examVersion, examLabel);
  sec.appendChild(panel);

  const errMsg = el('p', 'sofos-error', '');
  const actions = el('div', 'navrow actions');
  const backBtn = arrowButton('sofos-btn', 'Exam', 'back');
  backBtn.addEventListener('click', () => navigate('exam-hub'));
  const startBtn = arrowButton('primary sofos-btn sofos-btn-primary', 'Start 90-Minute Exam', 'next');
  startBtn.dataset.tone = 'violet';
  startBtn.addEventListener('click', () => launchPracticeExam({
    examVersion, includeLearning: Boolean(extToggle.checked), startBtn, errMsg,
  }));

  actions.append(backBtn, startBtn);
  sec.append(errMsg, actions);
  container.appendChild(sec);
}

// Build a full review-run descriptor for a completed Practice Exam.
function buildExamReviewRun(exam, initialFilter = 'all') {
  if (!exam || !Array.isArray(exam.items) || !exam.items.length) return null;
  const examLabel = getExamLabel(exam.examVersion || exam.summary?.examVersion);
  return {
    id: exam.id || 'exam',
    mode: 'exam',
    title: `${examLabel} Practice Exam Review`,
    backScreen: 'exam-results',
    initialFilter,
    paused: Boolean(exam.paused),
    summary: exam.summary || null,
    entries: exam.items.map((item, idx) => ({
      item,
      result: exam.results?.[item.id] || { correct: false, scoreBp: 0, partial: false },
      response: exam.responses?.[item.id],
      flagged: Boolean(exam.flagged?.[item.id]),
      number: idx + 1,
    })),
  };
}

// Build a full review-run descriptor for a completed Adaptive CAT session.
function buildAdaptiveReviewRun(session, pool = [], initialFilter = 'all') {
  const hist = Array.isArray(session?.history) ? session.history : [];
  if (!hist.length) return null;
  const byId = new Map();
  for (const it of pool || []) {
    if (it?.id) byId.set(it.id, it);
  }
  const entries = [];
  hist.forEach((h, idx) => {
    const item = byId.get(h.itemId);
    if (!item) return;
    entries.push({
      item,
      result: h.result || { correct: Number(h.score) >= 1, scoreBp: Math.round((Number(h.score) || 0) * 10000), partial: Number(h.score) > 0 && Number(h.score) < 1 },
      response: h.response,
      flagged: Boolean(session.flagged?.[h.itemId]),
      number: idx + 1,
    });
  });
  if (!entries.length) return null;
  return {
    id: session.id || 'adaptive',
    mode: 'adaptive',
    title: 'Adaptive Practice Review (Beta)',
    backScreen: 'adaptive-results',
    initialFilter,
    paused: Boolean(session.paused),
    summary: session.summary || null,
    entries,
  };
}

// Navigate to the routed session-review screen with state.reviewRun populated so Glossary Return works.
function openSessionReview(reviewRun) {
  if (!reviewRun || !reviewRun.entries?.length) return;
  setState({ reviewRun });
  navigate('session-review');
}

// Compute the coarse exam ability band ('lo' | 'mid' | 'hi') for telemetry calibration.
function resolveExamBand(summary) {
  if (summary?.examBand) return summary.examBand;
  const bp = Number(summary?.scoreBp) || 0;
  return bp >= 7500 ? 'hi' : (bp < 6000 ? 'lo' : 'mid');
}

// Finalize exam, record local stats & history, flush telemetry batch (unpaused only), and navigate to results.
function completeExamAndFlush(exam, timedOut) {
  // Run once only: the timer and the Submit dialog can both end the exam.
  if (exam.finished) return;
  clearActiveTimer();
  const finishedAt = Date.now();
  const priorSeenIds = Array.isArray(exam.priorSeenIds) ? exam.priorSeenIds : [];
  const summary = finalizeExam(exam, finishedAt, timedOut, { priorSeenIds });
  const paused = Boolean(exam.paused);
  const finalSummary = { ...summary, paused, examVersion: normalizeExamVersion(exam.examVersion || getSettings().examVersion) };
  let correct = 0;
  for (const item of exam.items) {
    const res = exam.results[item.id];
    if (res) {
      if (res.correct) correct += 1;
      recordStat(item.id, { scoreBp: res.scoreBp, assisted: false, mode: 'exam' });
    }
  }
  recordRunHistory({
    id: exam.id, mode: 'exam', ts: finishedAt, scoreBp: finalSummary.scoreBp,
    percent: finalSummary.percent, passed: Boolean(finalSummary.passed),
    total: finalSummary.total, correct, paused, domainBreakdown: finalSummary.domains,
    itemCount: finalSummary.total,
  });
  const settings = getSettings();
  if (!paused && settings.telemetryOptIn && finalSummary.telemetryEvents.length) {
    const payload = buildBatchPayload('exam', finalSummary.telemetryEvents, {
      bankVersion: state.manifest?.bankVersion,
      examBand: resolveExamBand(finalSummary),
    });
    sendTelemetryBatch(payload, { telemetryOptIn: true });
  }
  clearExam();
  const finishedExam = { ...exam, summary: finalSummary };
  const reviewRun = buildExamReviewRun(finishedExam, 'all');
  saveLastResult({ kind: 'exam-results', summary: finalSummary, finishedAt });
  setState({ exam: finishedExam, reviewRun });
  navigate('exam-results');
}

// Persist active card response unless it is an untouched order PBQ (prevents initial shuffle from counting as answered).
export function persistActiveExamResponse(exam, item, getResp) {
  if (!exam || !item || typeof getResp !== 'function') {
    return;
  }
  if (item.format === 'order' && !(item.id in exam.responses)) {
    return;
  }
  saveExamResponse(exam, item.id, getResp());
}

// Build exam action buttons (Previous, Next in .navrow).
function buildExamActions(exam, item, getResp, rerender) {
  const navRow = el('div', 'navrow actions');

  const prevBtn = el('button', 'sofos-btn');
  prevBtn.type = 'button';
  prevBtn.innerHTML = `<span class="lbl">${ARROW_BACK}Previous</span>`;
  prevBtn.disabled = exam.index === 0;
  prevBtn.addEventListener('click', () => {
    persistActiveExamResponse(exam, item, getResp);
    navigateExam(exam, exam.index - 1);
    saveExam(exam);
    rerender();
  });

  const nextBtn = el('button', 'primary sofos-btn sofos-btn-primary');
  nextBtn.type = 'button';
  nextBtn.innerHTML = `<span class="lbl">Next${ARROW_NEXT}</span>`;
  nextBtn.dataset.tone = 'violet';
  nextBtn.disabled = exam.index >= exam.items.length - 1;
  nextBtn.addEventListener('click', () => {
    persistActiveExamResponse(exam, item, getResp);
    navigateExam(exam, exam.index + 1);
    saveExam(exam);
    rerender();
  });
  navRow.append(prevBtn, nextBtn);
  return navRow;
}

/**
 * Render the active 90-minute Exam screen with sticky violet top bar,
 * countdown clock, collapsible question navigator, and PBQ/MC question sheet.
 * @param {HTMLElement} container Root screen container.
 */
export function renderExamScreen(container) {
  clearActiveTimer({ resetPan: false });
  container.innerHTML = '';
  const exam = state.exam;
  if (!exam || (!exam.items?.length && !exam.itemIds?.length)) {
    navigate('exam-setup');
    return;
  }
  if (!exam.items?.length && exam.itemIds?.length) {
    container.appendChild(el('p', 'muted', 'Restoring exam session…'));
    hydrateExamItems(exam).then((hydrated) => {
      if (state.screen === 'exam' && hydrated?.items?.length) {
        renderExamScreen(container);
      } else if (state.screen === 'exam') {
        navigate('exam-setup');
      }
    });
    return;
  }

  const item = exam.items[exam.index];
  const rerender = () => renderExamScreen(container);
  const sec = el('section', 'sofos-screen sofos-exam-screen');
  sec.appendChild(el('h1', 'sr-only', `Exam Question ${exam.index + 1} of ${exam.items.length}`));

  const bar = el('div', 'exam-top sofos-exam-bar');
  const timerEl = el('span', 'exam-clock sofos-timer', '90:00');
  timerEl.setAttribute('role', 'timer');
  timerEl.setAttribute('aria-label', 'Time remaining');

  const counts = examProgressCounts(exam);
  const statusBadge = el('span', 'tag sofos-badge', `Q ${exam.index + 1} / ${exam.items.length} · ${counts.answered} ans`);
  statusBadge.dataset.tone = 'violet';

  const finishBtn = el('button', 'small sofos-btn sofos-btn-danger', 'Submit Exam');
  finishBtn.type = 'button';
  bar.append(timerEl, statusBadge, finishBtn);
  sec.appendChild(bar);
  if (exam.bankExhausted) {
    const bankNote = el('p', 'muted sofos-note', 'Bank used up: you have seen all available test-bank questions, so this exam repeats some earlier items.');
    bankNote.id = 'exam-bank-exhausted-notice';
    sec.appendChild(bankNote);
  }

  let ctrl = null;
  sec.appendChild(buildExamNavigator(exam, (idx) => {
    if (ctrl) persistActiveExamResponse(exam, item, () => ctrl.getResponse());
    navigateExam(exam, idx);
    saveExam(exam);
    rerender();
  }));

  const cardHost = el('div', '');
  sec.appendChild(cardHost);

  ctrl = renderAssessmentCard(cardHost, item, {
    mode: 'exam',
    seed: `${exam.id}-${item.id}`,
    initialResponse: exam.responses[item.id],
    number: exam.index + 1,
    total: exam.items.length,
    onChange: (resp) => {
      saveExamResponse(exam, item.id, resp);
      saveExam(exam);
    },
    flagControl: {
      flagged: Boolean(exam.flagged[item.id]),
      onFlag: () => {
        toggleExamFlag(exam, item.id);
        saveExam(exam);
        rerender();
      }
    }
  });

  finishBtn.addEventListener('click', () => {
    persistActiveExamResponse(exam, item, () => ctrl.getResponse());
    saveExam(exam);
    // Ask first: a submit cannot be undone.
    const now = examProgressCounts(exam);
    const blank = exam.items.length - now.answered;
    confirmDialog({
      label: `${now.answered} of ${exam.items.length} answered`,
      title: 'Submit exam',
      text: blank > 0
        ? `${blank} ${blank === 1 ? 'question is' : 'questions are'} blank. Blank questions score zero. You cannot change answers after you submit.`
        : 'You cannot change answers after you submit.',
      action: 'Submit exam',
      onConfirm: () => completeExamAndFlush(exam, false),
    });
  });

  sec.appendChild(buildExamActions(exam, item, () => ctrl.getResponse(), rerender));
  container.appendChild(sec);
  scheduleAssessmentPan(sec, `${exam.id}:${exam.index}:${item?.id || ''}`);
  activeExamCleanup = startCountdown(
    timerEl,
    () => remainingExamMs(exam, Date.now()),
    () => {
      persistActiveExamResponse(exam, item, () => ctrl.getResponse());
      completeExamAndFlush(exam, true);
    }
  );
}

// Build the per-domain horizontal bar breakdown panel for Exam Results.
function buildExamDomainBars(domains, domainNames) {
  const domPanel = el('section', 'panel unit-bars');
  domPanel.dataset.tone = 'violet';
  domPanel.appendChild(el('h2', '', 'Score by Domain'));
  const bars = el('div', 'bars');
  for (const d of domains || []) {
    const pct = Math.round(d.scoreBp / 100);
    const row = el('div', 'barrow');
    const nameWrap = el('span', 'bar-name');
    nameWrap.append(el('span', 'unit-number', `D${d.domain}`), el('span', 'bar-title', domainNames[d.domain] || ''));
    const tagWrap = el('span', 'bar-tag');
    tagWrap.appendChild(el('span', 'tag', `${d.total} items`));
    const track = el('span', 'b');
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('i');
    fill.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    track.appendChild(fill);
    row.append(nameWrap, tagWrap, track, el('span', 'mono', `${pct}%`));
    bars.appendChild(row);
  }
  domPanel.appendChild(bars);
  return domPanel;
}

// Build post-exam review buttons (Review all / Review missed) when review entries exist.
function buildExamReviewActions(reviewRun) {
  const reviewRow = el('div', 'navrow actions sofos-action-row review-cta-row');
  const reviewAllBtn = el('button', 'primary sofos-btn sofos-btn-primary', `Review all questions (${reviewRun.entries.length})`);
  reviewAllBtn.id = 'exam-review-all';
  reviewAllBtn.type = 'button';
  reviewAllBtn.dataset.tone = 'violet';
  reviewAllBtn.addEventListener('click', () => {
    openSessionReview({ ...reviewRun, initialFilter: 'all' });
  });
  reviewRow.appendChild(reviewAllBtn);
  const reviewMissedCount = reviewRun.entries.filter((e) => !e.result?.correct).length;
  if (reviewMissedCount > 0) {
    const reviewMissedBtn = el('button', 'sofos-btn', `Review missed (${reviewMissedCount})`);
    reviewMissedBtn.id = 'exam-review-missed';
    reviewMissedBtn.type = 'button';
    reviewMissedBtn.addEventListener('click', () => {
      openSessionReview({ ...reviewRun, initialFilter: 'missed' });
    });
    reviewRow.appendChild(reviewMissedBtn);
  }
  return reviewRow;
}

/**
 * Render the Exam Results screen with verdict card, score, domain bars, and actions.
 * @param {HTMLElement} container Root screen container.
 */
export function renderExamResultsScreen(container) {
  clearActiveTimer();
  container.innerHTML = '';
  const persisted = loadLastResult();
  const summary = state.exam?.summary || (persisted?.kind === 'exam-results' ? persisted.summary : null);
  if (!summary) {
    navigate('results', {}, { replace: true });
    return;
  }

  const examVersion = normalizeExamVersion(summary.examVersion || state.exam?.examVersion || getSettings().examVersion);
  const domainNames = getDomainNames(examVersion);
  const sec = el('section', 'sofos-screen sofos-results-screen');
  const head = el('div', 'page-head');
  const lbl = el('p', 'label', `${getExamLabel(examVersion)} Practice Exam`);
  const tag = el('span', 'tag', 'Exam');
  tag.dataset.tone = 'violet';
  lbl.appendChild(tag);
  head.append(lbl, el('h1', 'sofos-h1', summary.passed ? 'Exam Passed' : 'Exam Complete'));
  sec.appendChild(head);

  const verdict = el('section', 'panel exam-verdict');
  verdict.dataset.tone = 'violet';
  const vRow = el('div', 'verdict-row');
  vRow.appendChild(el('strong', summary.percent === 100 ? 'verdict-score perfect' : 'verdict-score', `${summary.percent}%`));
  const vTag = el('span', 'tag verdict-tag', summary.passed ? 'Pass' : 'Not Passing');
  vTag.dataset.tone = summary.passed ? 'good' : 'bad';
  vRow.appendChild(vTag);
  if (summary.paused || state.exam?.paused) {
    const pBadge = el('span', 'tag exam-paused-badge', 'Paused');
    pBadge.dataset.tone = 'warn';
    vRow.appendChild(pBadge);
  }
  verdict.appendChild(vRow);
  const status = summary.timedOut ? ' · Time expired' : '';
  const missedCount = Array.isArray(summary.missed) ? summary.missed.length : (Number(summary.missedCount) || 0);
  const fullCredit = Math.max(0, summary.total - missedCount);
  verdict.appendChild(el('p', 'muted sofos-lead', `${fullCredit} of ${summary.total} correct · pass mark ${Math.round(EXAM_PASS_BP / 100)}%${status}`));
  sec.append(verdict, buildExamDomainBars(summary.domains, domainNames));

  const reviewRun = (state.reviewRun?.mode === 'exam' && state.reviewRun.entries?.length)
    ? state.reviewRun
    : buildExamReviewRun(state.exam, 'all');
  if (reviewRun && reviewRun.entries.length > 0) sec.appendChild(buildExamReviewActions(reviewRun));

  const actions = el('div', 'navrow actions sofos-action-row');
  const homeBtn = el('button', reviewRun ? 'sofos-btn' : 'primary sofos-btn sofos-btn-primary', 'Return Home');
  homeBtn.type = 'button';
  homeBtn.addEventListener('click', () => navigate('home'));
  const retryBtn = el('button', 'sofos-btn', 'New Exam');
  retryBtn.type = 'button';
  retryBtn.dataset.tone = 'violet';
  retryBtn.addEventListener('click', () => navigate('exam-setup'));
  actions.append(homeBtn, retryBtn);
  sec.appendChild(actions);
  container.appendChild(sec);
}

// Build the in-progress Adaptive session resume banner shown on Adaptive Setup.
function buildAdaptiveResumePanel(adaptive) {
  const resumePanel = el('section', 'panel resume-panel');
  resumePanel.dataset.tone = 'gold';
  const info = el('div', '');
  const rem = formatCountdown(Math.max(0, adaptive.durationMs - (Date.now() - adaptive.startedAt)));
  info.append(
    el('p', 'label', 'In Progress'),
    el('h2', '', 'Unfinished Adaptive Session'),
    el('p', 'muted', `${adaptive.n || 0} items completed · ${rem} remaining`)
  );
  const resumeBtn = arrowButton('primary sofos-btn sofos-btn-primary', 'Resume Adaptive', 'next');
  resumeBtn.id = 'resume-adaptive';
  resumeBtn.dataset.tone = 'gold';
  resumeBtn.addEventListener('click', () => navigate('adaptive'));
  resumePanel.append(info, resumeBtn);
  return resumePanel;
}

// Load eligible test bank shards, create an Adaptive CAT session, and navigate to it.
async function launchAdaptiveSession({ examVersion, startBtn, errMsg }) {
  startBtn.disabled = true;
  errMsg.textContent = '';
  const testItems = await loadAllBankShards('test');
  const eligibleItems = testItems.filter((it) => isItemEligibleForExamVersion(it, examVersion));
  startBtn.disabled = false;
  if (!eligibleItems.length) {
    errMsg.textContent = 'Test bank shards are not available yet.';
    return;
  }
  activeAdaptivePool = eligibleItems;
  const seenIds = Object.keys(loadStats());
  const session = Object.assign(
    createAdaptiveSession(eligibleItems, { seenIds, manifest: state.manifest, examVersion }),
    { priorSeenIds: seenIds },
  );
  const firstItem = selectNextAdaptiveItem(session, eligibleItems);
  session.currentItem = firstItem;
  session.currentItemId = firstItem?.id || null;
  saveAdaptive(session);
  setState({ adaptive: session });
  navigate('adaptive');
}

/**
 * Render the Adaptive CAT (Beta) setup screen with R29 disclaimer.
 * @param {HTMLElement} container Root screen container.
 */
export function renderAdaptiveSetupScreen(container) {
  clearActiveTimer();
  container.innerHTML = '';
  const examVersion = normalizeExamVersion(getSettings().examVersion);
  const examLabel = getExamLabel(examVersion);
  const sec = el('section', 'sofos-screen sofos-adaptive-setup');
  const head = el('div', 'page-head');
  const lbl = el('p', 'label', `${examLabel} · Rasch 1PL Computer-Adaptive Test`);
  lbl.appendChild(el('span', 'tag sofos-badge sofos-badge-beta', 'Beta'));
  head.append(
    lbl,
    el('h1', 'sofos-h1', 'Adaptive Practice Exam'),
    el('p', 'lede sofos-lead', `${MIN_ITEMS}–${MAX_ITEMS} questions · ${ADAPTIVE_MINUTES} minutes · 100–900 scale · ${formatDomainWeightsPct(examVersion)}.`),
  );
  sec.appendChild(head);

  const openAdaptive = state.adaptive && !state.adaptive.finished && !state.adaptive.summary
    && Boolean(state.adaptive.currentItem || state.adaptive.currentItemId);
  if (openAdaptive) sec.appendChild(buildAdaptiveResumePanel(state.adaptive));

  const panel = el('section', 'panel');
  panel.dataset.tone = 'gold';
  const step = el('div', 'step-head');
  step.append(el('span', 'num', 'Computer-Adaptive Blueprint'), el('h2', '', 'Session Format'));
  panel.appendChild(step);
  const figs = el('dl', 'block-figures exam-figures');
  figs.append(
    figureItem('Items', `${MIN_ITEMS}–${MAX_ITEMS}`, 'gold'),
    figureItem('Time limit', `${ADAPTIVE_MINUTES}:00`, 'gold'),
    figureItem('Scale', '100–900'),
    figureItem('Navigation', 'Forward only')
  );
  panel.append(figs, el('p', 'sofos-disclaimer', R29_DISCLAIMER));
  sec.appendChild(panel);

  const errMsg = el('p', 'sofos-error', '');
  const actions = el('div', 'navrow actions');
  const backBtn = arrowButton('sofos-btn', 'Exam', 'back');
  backBtn.addEventListener('click', () => navigate('exam-hub'));
  const startBtn = arrowButton('primary sofos-btn sofos-btn-primary', 'Start Adaptive Session', 'next');
  startBtn.dataset.tone = 'gold';
  startBtn.addEventListener('click', () => launchAdaptiveSession({ examVersion, startBtn, errMsg }));

  actions.append(backBtn, startBtn);
  sec.append(errMsg, actions);
  container.appendChild(sec);
}

// Summarize adaptive history scores and per-domain breakdown for persistent run history.
function summarizeAdaptiveHistory(hist, total) {
  let scoreSumBp = 0;
  let correct = 0;
  const domAgg = {};
  for (const h of hist) {
    const bp = Math.round((Number(h.score) || 0) * 10000);
    scoreSumBp += bp;
    if (h.result?.correct || Number(h.score) >= 1) correct += 1;
    const dom = String(h.domain || '');
    if (dom) {
      if (!domAgg[dom]) domAgg[dom] = { domain: dom, total: 0, scoreSumBp: 0 };
      domAgg[dom].total += 1;
      domAgg[dom].scoreSumBp += bp;
    }
  }
  const scoreBp = total > 0 ? Math.round(scoreSumBp / total) : 0;
  const domainBreakdown = Object.values(domAgg).map((d) => ({
    domain: d.domain, total: d.total, scoreBp: d.total ? Math.round(d.scoreSumBp / d.total) : 0,
  }));
  return { scoreBp, percent: Math.round(scoreBp / 100), correct, domainBreakdown };
}

let activeAdaptiveTelemetry = null;
let adaptivePageHideBound = false;

// Initialize or rehydrate the active Adaptive CAT telemetry collector with immediate per-answer sends.
function ensureAdaptiveTelemetry(session) {
  if (!session || session.paused) {
    activeAdaptiveTelemetry = null;
    return null;
  }
  if (!Array.isArray(session.priorSeenIds)) session.priorSeenIds = Object.keys(loadStats());
  if (!activeAdaptiveTelemetry || activeAdaptiveTelemetry.sessionId !== session.id) {
    activeAdaptiveTelemetry = createTelemetrySession('adaptive', {
      initialEvents: Array.isArray(session.telemetryEvents) ? session.telemetryEvents : [],
      priorSeenIds: session.priorSeenIds,
      bankVersion: state.manifest?.bankVersion,
      immediate: true,
      disabled: false,
      isOptedIn: () => getSettings().telemetryOptIn !== false,
    });
    activeAdaptiveTelemetry.sessionId = session.id;
  }
  if (!adaptivePageHideBound && typeof window !== 'undefined') {
    adaptivePageHideBound = true;
    window.addEventListener('pagehide', () => {
      const pendingIds = (activeAdaptiveTelemetry?.getEvents?.() || []).map((ev) => ev.id);
      if (!pendingIds.length || !activeAdaptiveTelemetry?.flushPending?.()) return;
      const cur = state.adaptive;
      if (cur && cur.id === activeAdaptiveTelemetry.sessionId) {
        cur.telemetryEvents = [];
        if (!Array.isArray(cur.priorSeenIds)) cur.priorSeenIds = [];
        for (const id of pendingIds) if (!cur.priorSeenIds.includes(id)) cur.priorSeenIds.push(id);
        saveAdaptive(cur);
      }
    });
  }
  return activeAdaptiveTelemetry;
}

// Record local stat and immediately send one first-try Adaptive CAT telemetry event, guarding reload dedup.
function recordAdaptiveOutcome(session, item, result, elapsedMs) {
  recordStat(item.id, { scoreBp: result.scoreBp, assisted: false, mode: 'adaptive' });
  const tel = ensureAdaptiveTelemetry(session);
  if (!tel) return;
  const recorded = tel.record(item, result, { assisted: false, elapsedMs });
  const pending = tel.getEvents();
  session.telemetryEvents = pending;
  if (recorded && !pending.some((ev) => ev.id === item.id)) {
    if (!Array.isArray(session.priorSeenIds)) session.priorSeenIds = [];
    if (!session.priorSeenIds.includes(item.id)) session.priorSeenIds.push(item.id);
  }
}

// Finalize adaptive CAT session, record score history, flush any unsent telemetry, and show results.
function finishAdaptiveSession(session, timedOut) {
  if (!session || session.finished) return;
  clearActiveTimer();
  const finishedAt = Date.now();
  const summary = finalizeAdaptive(session, timedOut);
  const hist = Array.isArray(session.history) ? session.history : [];
  const total = summary.itemsTaken || hist.length;
  const agg = summarizeAdaptiveHistory(hist, total);
  recordRunHistory({
    id: session.id, mode: 'adaptive', ts: finishedAt, scoreBp: agg.scoreBp, percent: agg.percent,
    passed: Boolean(summary.passed), total, correct: agg.correct, paused: Boolean(session.paused),
    domainBreakdown: agg.domainBreakdown, itemCount: total, scaledScore: summary.scaledScore,
  });

  if (!session.paused) {
    const tel = ensureAdaptiveTelemetry(session);
    tel?.flush?.();
  }
  activeAdaptiveTelemetry = null;
  clearAdaptive();
  const finishedSession = { ...session, summary };
  const reviewRun = buildAdaptiveReviewRun(finishedSession, activeAdaptivePool, 'all');
  saveLastResult({ kind: 'adaptive-results', summary, finishedAt });
  setState({ adaptive: finishedSession, reviewRun });
  navigate('adaptive-results');
}

// Build the gold-toned sticky top bar (countdown timer, item badge, End Adaptive trigger) for Live Adaptive.
function buildAdaptiveTopBar(session) {
  const bar = el('div', 'exam-top sofos-exam-bar');
  bar.dataset.tone = 'gold';
  const timerEl = el('span', 'exam-clock sofos-timer', '90:00');
  timerEl.setAttribute('role', 'timer');
  timerEl.setAttribute('aria-label', 'Time remaining');
  const endBtn = el('button', 'small sofos-btn sofos-btn-danger', 'End Adaptive');
  endBtn.type = 'button';
  endBtn.addEventListener('click', () => {
    confirmDialog({
      label: `${session.n} ${session.n === 1 ? 'item' : 'items'} completed`,
      title: 'End adaptive session',
      text: 'Your current estimate will be scored from the items answered so far. You cannot resume after ending.',
      action: 'End session',
      onConfirm: () => finishAdaptiveSession(session, false),
    });
  });
  bar.append(timerEl, el('span', 'tag sofos-badge sofos-badge-beta', `Adaptive · Item ${session.n + 1}`), endBtn);
  return { bar, timerEl };
}

/**
 * Render the active Adaptive CAT (Beta) screen.
 * Rehydrates activeAdaptivePool on reload and provides a confirmed End Adaptive button.
 * @param {HTMLElement} container Root screen container.
 */
export function renderAdaptiveScreen(container) {
  clearActiveTimer();
  container.innerHTML = '';
  const session = state.adaptive;
  if (!session || (!session.currentItem && !session.currentItemId)) {
    navigate('adaptive-setup');
    return;
  }

  // Rehydrate pool and currentItem after page reload or ID-only storage restore.
  if (!session.currentItem && session.currentItemId) {
    container.appendChild(el('p', 'muted', 'Restoring adaptive session…'));
    ensureAdaptivePool().then((pool) => {
      if (state.screen !== 'adaptive') return;
      const found = pool.find((it) => it.id === session.currentItemId)
        || selectNextAdaptiveItem(session, pool);
      if (found) {
        session.currentItem = found;
        session.currentItemId = found.id;
        renderAdaptiveScreen(container);
      } else {
        navigate('adaptive-setup');
      }
    });
    return;
  }
  if (!activeAdaptivePool.length) ensureAdaptivePool();

  const item = session.currentItem;
  const sec = el('section', 'sofos-screen sofos-adaptive-screen');
  sec.dataset.tone = 'gold';
  sec.appendChild(el('h1', 'sr-only', `Adaptive Beta Item ${session.n + 1}`));
  const { bar, timerEl } = buildAdaptiveTopBar(session);
  sec.appendChild(bar);

  const cardHost = el('div', '');
  sec.appendChild(cardHost);
  let latestResp = null;
  let ctrl = null;
  const submitBtn = el('button', 'primary sofos-btn sofos-btn-primary', 'Submit Answer');
  submitBtn.type = 'button';
  submitBtn.dataset.tone = 'gold';

  // Submit the active adaptive answer and advance to the next Rasch-selected item or results.
  const handleAdaptiveSubmit = async () => {
    if (session.finished || submitBtn.disabled) return;
    submitBtn.disabled = true;
    const resp = ctrl?.getResponse?.() ?? latestResp;
    const result = scoreItem(item, resp);
    const elapsedMs = Math.max(0, Date.now() - (session.itemStartedAt || Date.now()));
    recordAdaptiveOutcome(session, item, result, elapsedMs);
    recordAdaptiveAnswer(session, item, result.score, { result, elapsedMs, tb: timeBucket(elapsedMs) });
    const latestHistory = session.history[session.history.length - 1];
    if (latestHistory) latestHistory.response = resp;
    const check = shouldStopAdaptive(session, Date.now());
    if (check.stop) { finishAdaptiveSession(session, check.timedOut); return; }
    const pool = await ensureAdaptivePool();
    if (session.finished) return;
    const nextItem = selectNextAdaptiveItem(session, pool);
    if (!nextItem) { finishAdaptiveSession(session, false); return; }
    session.currentItem = nextItem;
    session.currentItemId = nextItem.id;
    saveAdaptive(session);
    renderAdaptiveScreen(container);
  };

  ctrl = renderAssessmentCard(cardHost, item, {
    mode: 'adaptive',
    seed: `${session.id}-${item.id}`,
    number: session.n + 1,
    onChange: (r) => { latestResp = r; },
    hasSelection: () => hasNonEmptyResponse(ctrl?.getResponse?.() ?? latestResp),
    onSubmit: () => { handleAdaptiveSubmit(); },
  });
  submitBtn.addEventListener('click', handleAdaptiveSubmit);
  const submitRow = el('div', 'adaptive-submit-row sofos-action-row');
  submitRow.appendChild(submitBtn);
  sec.appendChild(submitRow);
  container.appendChild(sec);
  scheduleAssessmentPan(sec);
  activeExamCleanup = startCountdown(
    timerEl,
    () => Math.max(0, session.durationMs - (Date.now() - session.startedAt)),
    () => finishAdaptiveSession(session, true)
  );
}

/**
 * Render the Adaptive CAT (Beta) Results screen with 100-900 score, Beta badge,
 * notFinished warning on timeout, R29 disclaimer, and post-session question review.
 * @param {HTMLElement} container Root screen container.
 */
export function renderAdaptiveResultsScreen(container) {
  clearActiveTimer();
  container.innerHTML = '';
  const persisted = loadLastResult();
  const summary = state.adaptive?.summary || (persisted?.kind === 'adaptive-results' ? persisted.summary : null);
  if (!summary) {
    navigate('results', {}, { replace: true });
    return;
  }

  const sec = el('section', 'sofos-screen sofos-results-screen');
  const head = el('div', 'page-head');
  const lbl = el('p', 'label', 'Adaptive Practice Result');
  lbl.appendChild(el('span', 'tag sofos-badge sofos-badge-beta', 'Beta'));
  head.append(lbl, el('h1', 'sofos-h1', summary.notFinished ? 'Adaptive Session Timed Out (Not Finished)' : 'Adaptive Estimate Complete'));
  sec.appendChild(head);

  const verdict = el('section', 'panel exam-verdict');
  verdict.dataset.tone = 'gold';
  const vRow = el('div', 'verdict-row');
  vRow.appendChild(el('strong', 'verdict-score sofos-score-big', `${summary.scaledScore} / 900`));
  if (!summary.notFinished && typeof summary.passed === 'boolean') {
    const vTag = el('span', 'tag verdict-tag', summary.passed ? 'Pass' : 'Not Passing');
    vTag.dataset.tone = summary.passed ? 'good' : 'bad';
    vRow.appendChild(vTag);
  }
  verdict.appendChild(vRow);
  verdict.appendChild(el('p', 'lede sofos-lead', `95% CI: ${summary.ciLow}–${summary.ciHigh} · ${summary.itemsTaken} items completed`));
  verdict.appendChild(el('p', 'sofos-disclaimer', summary.disclaimer || R29_DISCLAIMER));
  sec.appendChild(verdict);

  const reviewRun = (state.reviewRun?.mode === 'adaptive' && state.reviewRun.entries?.length)
    ? state.reviewRun
    : buildAdaptiveReviewRun(state.adaptive, activeAdaptivePool, 'all');
  const hasAdaptiveHistory = Boolean(reviewRun?.entries?.length || state.adaptive?.history?.length);

  if (hasAdaptiveHistory) {
    const totalCount = reviewRun?.entries?.length || state.adaptive.history.length;
    const missedCount = reviewRun
      ? reviewRun.entries.filter((e) => !e.result?.correct).length
      : state.adaptive.history.filter((h) => !(h.result?.correct || Number(h.score) >= 1)).length;

    const launchReview = async (filterId) => {
      let readyRun = reviewRun;
      if (!readyRun) {
        const pool = await ensureAdaptivePool();
        readyRun = buildAdaptiveReviewRun(state.adaptive, pool, filterId);
      }
      if (readyRun) {
        openSessionReview({ ...readyRun, initialFilter: filterId });
      }
    };

    const reviewRow = el('div', 'navrow actions sofos-action-row review-cta-row');
    const reviewAllBtn = el('button', 'primary sofos-btn sofos-btn-primary', `Review all questions (${totalCount})`);
    reviewAllBtn.id = 'adaptive-review-all';
    reviewAllBtn.type = 'button';
    reviewAllBtn.dataset.tone = 'gold';
    reviewAllBtn.addEventListener('click', () => { launchReview('all'); });
    reviewRow.appendChild(reviewAllBtn);

    if (missedCount > 0) {
      const reviewMissedBtn = el('button', 'sofos-btn', `Review missed (${missedCount})`);
      reviewMissedBtn.id = 'adaptive-review-missed';
      reviewMissedBtn.type = 'button';
      reviewMissedBtn.addEventListener('click', () => { launchReview('missed'); });
      reviewRow.appendChild(reviewMissedBtn);
    }
    sec.appendChild(reviewRow);
  }

  const actions = el('div', 'navrow actions sofos-action-row');
  const homeBtn = el('button', hasAdaptiveHistory ? 'sofos-btn' : 'primary sofos-btn sofos-btn-primary', 'Return Home');
  homeBtn.type = 'button';
  homeBtn.addEventListener('click', () => navigate('home'));
  const againBtn = el('button', 'sofos-btn', 'New Adaptive Session');
  againBtn.type = 'button';
  againBtn.addEventListener('click', () => navigate('adaptive-setup'));
  actions.append(homeBtn, againBtn);
  sec.appendChild(actions);
  container.appendChild(sec);
}

// Return true when an Adaptive CAT response holds at least one selected option, mapping, or step order.
function hasNonEmptyResponse(resp) {
  if (typeof resp === 'string') return resp.length > 0;
  if (Array.isArray(resp)) return resp.length > 0;
  if (resp && typeof resp === 'object') return Object.values(resp).some((v) => v != null && String(v).length > 0);
  return false;
}
