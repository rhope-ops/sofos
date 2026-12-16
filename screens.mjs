/**
 * Core screens for Sofos: Welcome (intro), Home (readiness + domain
 * breakdown + mode launcher), Study Quiz (MC/PBQ + D17 progressive hints +
 * keyboard shortcuts + telemetry), Quiz Results, and Settings.
 */

import {
  state,
  setState,
  getExamLabel,
  formatDomainWeightsPct,
  isItemEligibleForExamVersion,
  normalizeExamVersion,
} from './app-state.mjs';
import { loadAllBankShards, loadBankShard, loadScholarShard } from './data-load.mjs';
import { getSettings, saveSettings, applyPinQuestion } from './settings.mjs';
import { recordStat, loadStats, saveSession, clearSession, saveLastResult, loadLastResult, isCardSaved, toggleSavedCard } from './storage.mjs';
import { toggleFlag, isFlagged, getFlaggedIds, getFlagDetail, saveFlagDetail, clearFlagDetail } from './flags.mjs';
import { navigate, positionStudyQuestion, resultsTarget } from './nav.mjs';
import { computeReadiness, MIN_ATTEMPTS } from './readiness.mjs';
import { scoreTone, shine, objectiveBreakdown } from './analytics.mjs';
import { computeHint, buildQuizPool, extractStemClues } from './engine.mjs';
import { presentItem, parseItemReferences } from './presentation.mjs';
import {
  getCurrentQuizItem,
  advanceQuizHint,
  submitQuizAnswer,
  moveQuizIndex,
  finishQuizSession,
  createQuizSession,
  attemptKey,
  isRetry,
  queueRetry,
  pendingRetries,
  poolItems,
  getAssistedSchedule,
  getStudyMode,
  getAssistedState,
  setSessionStudyMode,
  recordAssistedWrongPick,
  tickAssistedAttempt,
} from './session.mjs';
import { installStudyKeys } from './study-ui.mjs';
import { renderPbq } from './pbq.mjs';
import { renderExhibit } from './exhibit.mjs';
import { applyHardnessCard } from './hardness.mjs';
import { createTelemetrySession } from './telemetry.mjs';
import { el, arrowButton, ARROW_BACK, ARROW_NEXT, confirmDialog } from './setup-ui.mjs';
import { loadHistory, recordRunHistory, buildHistoryTrendWidget } from './history.mjs';
import { buildObjectiveChecklistWidget } from './checklist.mjs';
import { loadAllScholarGuides, loadScholarReadIds } from './scholar-data.mjs';
import { findScholarGuideForItem } from './screens-review.mjs';

// Hub figure tone for each scoreTone class (the tones the block-figures row understands).
const ACCURACY_TONES = { 'score-gold': 'gold', 'correct-label': 'good', 'incorrect-label': 'bad', muted: '' };
// Domain names the "Weak or new" line shows before it writes "and N more".
const NAMED_DOMAINS = 3;

let activeKeyCleanup = null;
let activeAssistedTimer = null;
let activeQuizTelemetry = null;
let cachedScholarGuides = null;

// Clean up any registered study keyboard listeners and active Assisted timer.
function clearStudyKeys() {
  if (typeof activeKeyCleanup === 'function') {
    activeKeyCleanup();
    activeKeyCleanup = null;
  }
  if (activeAssistedTimer !== null) {
    clearInterval(activeAssistedTimer);
    activeAssistedTimer = null;
  }
}

// Build a key-figure definition list item (<dt> + <dd>) with optional tone.
function figureItem(label, value, tone = '') {
  const wrap = document.createElement('div');
  if (tone) wrap.dataset.tone = tone;
  wrap.appendChild(el('dt', '', label));
  wrap.appendChild(el('dd', '', String(value)));
  return wrap;
}

// Count eligible Learning and Test items from manifest.items for the active exam version.
function countBankTotals(manifest, examVersion = '801') {
  let learning = 0;
  let test = 0;
  const items = manifest?.items || {};
  for (const meta of Object.values(items)) {
    if (!meta || !isItemEligibleForExamVersion(meta, examVersion)) continue;
    if (meta.bank === 'test') test += 1;
    else learning += 1;
  }
  return { learning, test };
}

// Count flagged item IDs eligible for the active exam version using manifest metadata.
function countEligibleFlagged(manifest, examVersion = '801') {
  const items = manifest?.items || {};
  return getFlaggedIds().filter((id) => !items[id] || isItemEligibleForExamVersion(items[id], examVersion)).length;
}

/**
 * Render the Welcome intro screen with optional nickname entry, CompTIA disclaimer,
 * and Start/Resume actions leading into the 4-card interactive tutorial on first visit.
 * @param {HTMLElement} container Root screen container.
 */
export function renderWelcomeScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const settings = getSettings();
  const hasOpenSession = Boolean(
    state.session && !state.session.summary && (state.session.items?.length || state.session.itemIds?.length),
  );
  const sec = el('section', 'sofos-screen sofos-welcome-screen');

  const hero = el('div', 'hero welcome-copy');
  const h1 = document.createElement('h1');
  h1.className = 'sofos-h1';
  h1.innerHTML = 'Security+ <em>Companion</em>';
  hero.appendChild(h1);
  hero.appendChild(el('p', 'label', 'Learn · Practice · Master'));
  hero.appendChild(el('p', 'lede sofos-lead', 'You have what it takes. Lock in.'));
  sec.appendChild(hero);

  const form = el('div', 'panel welcome-form');
  const field = el('div', 'field');
  const lbl = el('label', '', 'Nickname ');
  lbl.htmlFor = 'sofos-nickname';
  lbl.appendChild(el('span', 'muted', '(optional)'));
  const input = document.createElement('input');
  input.id = 'sofos-nickname';
  input.type = 'text';
  input.maxLength = 32;
  input.placeholder = 'Your nickname';
  input.autocomplete = 'nickname';
  input.value = settings.nickname || '';
  field.appendChild(lbl);
  field.appendChild(input);
  form.appendChild(field);

  const saveNickname = () => {
    const nickname = input.value.trim();
    const updated = saveSettings({ nickname });
    setState({ settings: updated, nickname: updated.nickname });
    return updated;
  };
  const actions = el('div', 'welcome-actions');
  const startBtn = el('button', hasOpenSession ? 'sofos-btn' : 'primary sofos-btn sofos-btn-primary', 'Start');
  startBtn.type = 'button';
  startBtn.addEventListener('click', () => {
    const updated = saveNickname();
    navigate(updated.tutorialSeen ? 'home' : 'tutorial');
  });
  actions.appendChild(startBtn);

  if (hasOpenSession) {
    const resumeBtn = el('button', 'primary sofos-btn sofos-btn-primary', 'Resume');
    resumeBtn.type = 'button';
    resumeBtn.addEventListener('click', () => {
      saveNickname();
      navigate('quiz');
    });
    actions.appendChild(resumeBtn);
  }
  form.appendChild(actions);
  form.appendChild(el('p', 'privacy-note', 'Your nickname and progress stay on this device.'));
  sec.appendChild(form);
  container.appendChild(sec);
}

// Pick the weakest attempted objective for the active exam version, or the first unattempted objective.
function pickWeakestObjective(stats, manifest, examVersion = '801') {
  const list = objectiveBreakdown(stats, manifest, { examVersion }).filter((o) => o.learningItems > 0 || o.totalItems > 0);
  if (!list.length) return { code: '1.1', domain: '1', title: 'Security concepts and controls' };
  const attempted = list.filter((o) => o.attempts > 0);
  if (attempted.length) {
    attempted.sort((a, b) => a.scoreBp - b.scoreBp || a.attempts - b.attempts || a.code.localeCompare(b.code, undefined, { numeric: true }));
    return attempted[0];
  }
  return list[0];
}

// Launch a 1-tap smart study quiz directly from the Command Hub (Quick 10, Weakest Objective, or Checklist Drill).
async function launchQuickQuiz({ domains = ['1', '2', '3', '4', '5'], objectives = [], poolSize = 10, source = 'quick', triggerBtn = null } = {}) {
  if (triggerBtn) triggerBtn.disabled = true;
  try {
    const settings = getSettings();
    const domList = Array.isArray(domains) && domains.length ? domains.map(String) : ['1', '2', '3', '4', '5'];
    const shards = await Promise.all(domList.map((d) => loadBankShard('learning', d).catch(() => [])));
    const items = shards.flat();
    const config = {
      examVersion: normalizeExamVersion(settings.examVersion),
      domains: domList,
      objectives: Array.isArray(objectives) ? objectives.map(String) : [],
      poolKind: 'smart',
      formatFilter: 'all',
      autoLevel: false,
      minLevel: 1,
      maxLevel: 4,
      onlyMissed: false,
      onlyFlagged: false,
      poolSize,
      source,
    };
    const pool = buildQuizPool(items, loadStats(), { ...config, allowFallback: !config.objectives.length });
    if (!pool.length) {
      showSaveToast('No matching questions found');
      return;
    }
    const priorSeenIds = Object.keys(loadStats());
    const session = createQuizSession(pool, { ...config, studyMode: settings.studyMode });
    session.priorSeenIds = priorSeenIds;
    saveSession(session);
    setState({ session });
    navigate('quiz');
  } finally {
    if (triggerBtn) triggerBtn.disabled = false;
  }
}

// Persist a completed Study Quiz run into `sofos:history` (excluding standalone missed-retry runs).
function recordQuizRunHistory(session, summary, missedOnlyRun) {
  if (missedOnlyRun || !summary || !summary.answered) return;
  const missedCount = Array.isArray(summary.missed) ? summary.missed.length : (Number(summary.missedCount) || 0);
  const correct = Math.max(0, summary.answered - missedCount);
  recordRunHistory({
    id: session.id,
    mode: 'quiz',
    ts: session.finishedAt || Date.now(),
    scoreBp: summary.scoreBp,
    percent: Math.round(summary.scoreBp / 100),
    passed: summary.scoreBp >= 7500,
    total: summary.total,
    correct,
    paused: false,
    itemCount: summary.answered,
  });
}

/**
 * Render the Hub dashboard (Command Hub): Overall Honest Readiness with coverage progress,
 * 1-tap Quick 10 / Weakest Objective / Flagged Questions actions, Domain Readiness Breakdown,
 * Score History trend widget, optional Exam Date countdown, and Objective Checklist.
 * Stats are read from storage on every render, so answers given since boot show at once.
 * @param {HTMLElement} container Root screen container.
 */
export function renderHomeScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const stats = loadStats();
  setState({ stats });
  const settings = getSettings();
  const examVersion = normalizeExamVersion(settings.examVersion);
  const examLabel = getExamLabel(examVersion);
  const readiness = computeReadiness(stats, state.manifest || {}, { examVersion });
  const counts = countBankTotals(state.manifest, examVersion);
  const nickname = state.nickname || settings.nickname || '';
  const history = readiness.totalAttempts > 0;
  const flaggedCount = countEligibleFlagged(state.manifest, examVersion);
  const weakestObj = pickWeakestObjective(stats, state.manifest || {}, examVersion);
  const sec = el('section', 'sofos-screen sofos-home-screen');

  const head = el('div', 'page-head');
  head.appendChild(el('p', 'label', nickname ? `Welcome, ${nickname} · ${examLabel}` : `Security+ · ${examLabel}`));
  head.appendChild(el('h1', 'sofos-h1', 'Home'));
  sec.appendChild(head);

  const summaryPanel = el('section', 'panel readiness-summary');
  summaryPanel.dataset.tone = 'blue';
  const sumHead = el('div', 'step-head');
  sumHead.appendChild(el('span', 'num', 'Overall Readiness'));
  sumHead.appendChild(el('h2', '', `${readiness.score}% · ${readiness.label}`));
  summaryPanel.appendChild(sumHead);

  const figures = el('dl', 'block-figures');
  figures.appendChild(figureItem('Standard Bank', counts.learning || '—', 'blue'));
  figures.appendChild(figureItem('Exam Bank', counts.test || '—', 'violet'));
  figures.appendChild(figureItem('Domains', `${readiness.coverage?.domainsCovered ?? 0}/${readiness.domains.length || 5}`, 'scholar'));
  summaryPanel.appendChild(figures);

  // Player facts, as the reference readiness figures: Seen N of T, then Accuracy (toned after MIN_ATTEMPTS answers).
  const mine = el('dl', 'block-figures readiness-figures');
  const seen = figureItem('Seen', '');
  seen.querySelector('dd').append(String(readiness.uniqueSeen), el('small', '', ` of ${readiness.totalItems}`));
  mine.appendChild(seen);
  const accTone = history && readiness.totalAttempts >= MIN_ATTEMPTS ? ACCURACY_TONES[scoreTone(readiness.accuracy)] : '';
  const acc = figureItem('Accuracy', history ? '' : 'Unknown', accTone);
  if (history) acc.querySelector('dd').innerHTML = shine(`${Math.round(readiness.accuracy * 100)}%`);
  mine.appendChild(acc);
  if (history) mine.appendChild(figureItem('Attempts', readiness.totalAttempts));
  const facts = el('div', 'readiness');
  facts.appendChild(mine);
  summaryPanel.appendChild(facts);

  appendReadinessBlockers(facts, readiness.coverage?.readyBlockers);

  const nextLine = el('p', 'readiness-next');
  nextLine.appendChild(el('span', 'label', readiness.fallback ? 'Lowest' : 'Weak or new'));
  const shown = readiness.targets.slice(0, Math.max(NAMED_DOMAINS, readiness.targets.filter((d) => d.attempts > 0).length));
  const more = readiness.targets.length - shown.length;
  nextLine.append(` ${history
    ? `${shown.map((d) => d.name).join(', ')}${more > 0 ? ` and ${more} more` : ''}`
    : 'Take at least one quiz first'}`);
  if (!history || shown.length) facts.appendChild(nextLine);

  const hubActions = el('div', 'block-actions sofos-hub-actions');
  if (flaggedCount === 0) hubActions.classList.add('is-three-up');

  const quick10Btn = el('button', 'sofos-btn', 'Quick 10');
  quick10Btn.type = 'button';
  quick10Btn.dataset.action = 'quick-10';
  quick10Btn.addEventListener('click', () => launchQuickQuiz({ poolSize: 10, source: 'quick10', triggerBtn: quick10Btn }));

  const weakestBtn = el('button', 'sofos-btn', `Weakest Objective (${weakestObj.code})`);
  weakestBtn.type = 'button';
  weakestBtn.dataset.action = 'weakest-objective';
  weakestBtn.addEventListener('click', () => launchQuickQuiz({
    domains: [weakestObj.domain],
    objectives: [weakestObj.code],
    poolSize: 10,
    source: 'weakest',
    triggerBtn: weakestBtn,
  }));

  hubActions.append(quick10Btn, weakestBtn);

  if (flaggedCount > 0) {
    const flaggedBtn = el('button', 'sofos-btn', `Flagged Questions (${flaggedCount})`);
    flaggedBtn.type = 'button';
    flaggedBtn.dataset.action = 'flagged';
    flaggedBtn.addEventListener('click', () => navigate('flagged'));
    hubActions.appendChild(flaggedBtn);
  }

  const practiceBtn = arrowButton('primary', 'Practice');
  practiceBtn.addEventListener('click', () => navigate('practice'));
  hubActions.appendChild(practiceBtn);
  summaryPanel.appendChild(hubActions);

  const domDivider = el('div', 'home-domain-block');
  domDivider.appendChild(el('p', 'label home-domain-label', `${examLabel} Domain Readiness · tag = exam weight`));

  // One bar row per domain: name, exam-weight tag, honest coverage-weighted readiness bar, score, and SR breakdown.
  const bars = el('div', 'bars');
  for (const d of readiness.domains) {
    const pct = d.attempts > 0 ? (Number.isFinite(d.readinessPct) ? d.readinessPct : d.accuracyPct) : null;
    const ratio = pct === null ? null : pct / 100;
    const row = el('div', 'barrow');
    row.dataset.domain = d.id;
    const nameWrap = el('span', 'bar-name');
    nameWrap.appendChild(el('span', 'unit-number', d.code));
    nameWrap.appendChild(el('span', 'bar-title', d.name));
    const tagWrap = el('span', 'bar-tag');
    tagWrap.appendChild(el('span', 'tag', `${Math.round(d.weight * 100)}%`));
    tagWrap.setAttribute('aria-hidden', 'true');
    const track = el('span', 'b');
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('i');
    fill.style.width = `${pct === null ? 0 : Math.min(100, Math.max(0, pct)).toFixed(1)}%`;
    track.appendChild(fill);
    const scoreWrap = el('span', 'bar-score-wrap');
    scoreWrap.setAttribute('aria-hidden', 'true');
    const score = el('span', `mono ${d.attempts >= MIN_ATTEMPTS && d.isCovered ? scoreTone(ratio) : 'muted'}`);
    if (pct === null) score.textContent = '—';
    else score.innerHTML = shine(`${pct}%`);
    const targetN = d.coverageTarget || d.totalItems;
    const seenCap = el('span', 'bar-seen', `${d.uniqueSeen}/${targetN}`);
    scoreWrap.append(score, seenCap);
    const sr = el('span', 'sr-only', `${Math.round(d.weight * 100)}% of the exam. ${pct === null
      ? `Not attempted (0 of ${targetN} coverage questions).`
      : `${pct}% readiness (${d.accuracyPct}% accuracy across ${d.uniqueSeen} of ${targetN} coverage questions).`}`);
    row.append(nameWrap, tagWrap, track, scoreWrap, sr);
    bars.appendChild(row);
  }
  domDivider.appendChild(bars);
  summaryPanel.appendChild(domDivider);
  sec.appendChild(summaryPanel);

  // Section 2: Persistent Score History trend widget with 1-tap Latest Results when available.
  const hasSavedResult = Boolean(
    state.session?.summary || state.exam?.summary || state.adaptive?.summary || loadLastResult(),
  );
  const historyWidget = buildHistoryTrendWidget(loadHistory(), {
    onOpenLatestResults: hasSavedResult ? () => navigate(resultsTarget()) : null,
  });
  if (historyWidget) sec.appendChild(historyWidget);

  // Section 3: Unified Study Planner (optional Exam Date Countdown + collapsed Objective Checklist).
  sec.appendChild(buildObjectiveChecklistWidget({
    stats,
    manifest: state.manifest || {},
    includeCountdown: true,
    examVersion,
    onDrill: (obj) => launchQuickQuiz({
      domains: [obj.domain],
      objectives: [obj.code],
      poolSize: 10,
      source: 'checklist',
    }),
  }));

  container.appendChild(sec);
}

// Build one full-width Pillar Hub entry card with title, optional badge, subtitle, and primary CTA button.
function buildPillarEntryCard(entry) {
  const panel = el('section', 'card exam-entry');
  panel.dataset.tone = entry.tone;
  if (entry.studyKey) panel.dataset.study = entry.studyKey;
  const textWrap = el('div', 'exam-entry-text');
  const titleRow = el('div', 'pillar-card-head');
  titleRow.appendChild(el('h2', '', entry.title));
  if (entry.badge) {
    const tag = el('span', `tag sofos-badge ${entry.badgeClass || ''}`.trim(), entry.badge);
    if (entry.badgeTone) tag.dataset.tone = entry.badgeTone;
    titleRow.appendChild(tag);
  }
  textWrap.append(titleRow, el('p', 'exam-entry-sub', entry.desc));
  const btn = arrowButton('primary', entry.cta);
  btn.dataset.tone = entry.tone;
  btn.addEventListener('click', () => navigate(entry.id));
  panel.append(textWrap, btn);
  return panel;
}

/**
 * Render the Practice pillar hub (`#practice`): Study Quiz, Flashcards, and SRS Drill.
 * @param {HTMLElement} container Root screen container.
 */
export function renderPracticeScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const sec = el('section', 'sofos-screen sofos-practice-screen sofos-mode-screen');
  const head = el('div', 'page-head');
  head.append(
    el('p', 'label', 'Active Recall · Standard Bank'),
    el('h1', 'sofos-h1', 'Practice'),
    el('p', 'lede sofos-lead', 'Build mastery with instant-feedback quizzes, flip cards, and spaced repetition.'),
  );
  sec.append(
    head,
    buildPillarEntryCard({
      id: 'quiz-setup', studyKey: 'quiz', title: 'Study Quiz', tone: 'blue',
      desc: 'Filter by domain, objective, difficulty, or PBQ format with instant feedback and retries.',
      cta: 'Configure Quiz',
    }),
    buildPillarEntryCard({
      id: 'cards', studyKey: 'cards', title: 'Flashcards', tone: 'blue',
      desc: 'Simple term and definition flip cards derived from the SY0-801 glossary.',
      cta: 'Open Flashcards',
    }),
    buildPillarEntryCard({
      id: 'drill', studyKey: 'drill', title: 'SRS Drill', tone: 'blue',
      desc: 'Spaced-repetition recall decks with review intervals and saved quiz questions.',
      cta: 'Open SRS Drill',
    }),
  );
  container.appendChild(sec);
}

/** Backward-compatible export alias for legacy callers of renderModeScreen. */
export const renderModeScreen = renderPracticeScreen;

/**
 * Render the Learn pillar hub (`#learn`): Scholar Guides, SY0-801 Glossary, and Cheat Sheets.
 * @param {HTMLElement} container Root screen container.
 */
export function renderLearnScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const readCount = loadScholarReadIds().length;
  const sec = el('section', 'sofos-screen sofos-learn-screen');
  const head = el('div', 'page-head');
  head.append(
    el('p', 'label', 'Reference Library · SY0-801'),
    el('h1', 'sofos-h1', 'Learn'),
    el('p', 'lede sofos-lead', 'Study concept guides, look up terms and acronyms, and review quick-reference tables.'),
  );
  sec.append(
    head,
    buildPillarEntryCard({
      id: 'scholar', studyKey: 'scholar', title: 'Scholar Guides', tone: 'scholar',
      badge: readCount > 0 ? `${readCount} read` : '', badgeTone: 'scholar',
      desc: 'Go in-depth on core concepts with contrast tables, diagrams, and ungraded checks.',
      cta: 'Open Scholar Guides',
    }),
    buildPillarEntryCard({
      id: 'glossary', studyKey: 'glossary', title: 'SY0-801 Glossary', tone: 'scholar',
      desc: 'Search terms, acronyms, ports, and metrics with plain-English definitions and A–Z jump.',
      cta: 'Open Glossary',
    }),
    buildPillarEntryCard({
      id: 'cheatsheets', studyKey: 'cheatsheets', title: 'Cheat Sheets', tone: 'scholar',
      desc: 'Six printable quick-reference tables covering ports, crypto, controls, and CLI.',
      cta: 'Open Cheat Sheets',
    }),
  );
  container.appendChild(sec);
}

/**
 * Render the Exam pillar hub (`#exam-hub`): Practice Exam (90Q/90m) and Adaptive Exam (Beta).
 * @param {HTMLElement} container Root screen container.
 */
export function renderExamHubScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const examVersion = normalizeExamVersion(getSettings().examVersion);
  const examLabel = getExamLabel(examVersion);
  const openExam = Boolean(state.exam && !state.exam.finished && !state.exam.summary && (state.exam.items?.length || state.exam.itemIds?.length));
  const openAdaptive = Boolean(state.adaptive && !state.adaptive.finished && !state.adaptive.summary && (state.adaptive.currentItem || state.adaptive.currentItemId));
  const sec = el('section', 'sofos-screen sofos-exam-hub-screen');
  const head = el('div', 'page-head');
  head.append(
    el('p', 'label', `Timed Assessments · ${examLabel} · Test Bank`),
    el('h1', 'sofos-h1', 'Exam'),
    el('p', 'lede sofos-lead', 'Test readiness on unseen Test Bank items with full exam pacing or adaptive scoring.'),
  );
  sec.append(
    head,
    buildPillarEntryCard({
      id: openExam ? 'exam' : 'exam-setup', studyKey: 'exam', title: 'Practice Exam', tone: 'violet',
      badge: openExam ? 'In Progress' : '90 Q · 90 min', badgeTone: 'violet',
      desc: `Official ${examLabel} domain weights (${formatDomainWeightsPct(examVersion)}), 4–5 PBQs first, free navigation, and full post-exam review.`,
      cta: openExam ? 'Resume Exam' : 'Take Exam',
    }),
    buildPillarEntryCard({
      id: openAdaptive ? 'adaptive' : 'adaptive-setup', studyKey: 'adaptive', title: 'Adaptive Exam', tone: 'gold',
      badge: openAdaptive ? 'In Progress' : 'Beta', badgeClass: openAdaptive ? '' : 'sofos-badge-beta', badgeTone: 'gold',
      desc: `Computer-adaptive estimate (30–90 items, 100–900 scale) balanced to ${examLabel} domain weights.`,
      cta: openAdaptive ? 'Resume Adaptive' : 'Take Adaptive Exam',
    }),
  );
  container.appendChild(sec);
}

const ICON_STROKE = 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';
const SAVE_SVG = `<svg class="flag-ico" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path class="flag-cloth" d="M6.5 4.5A1.5 1.5 0 0 1 8 3h8a1.5 1.5 0 0 1 1.5 1.5V21l-5.5-3.8L6.5 21V4.5Z" ${ICON_STROKE}/></svg>`;
const FLAG_SVG = `<svg class="flag-ico" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 21V4" ${ICON_STROKE}/><path class="flag-cloth" d="M5 4.5c2.6-1 5.2 1 7.8 0s4.4-1 6.2 0v9.5c-1.8-1-3.6-1-6.2 0s-5.2-1-7.8 0Z" ${ICON_STROKE}/></svg>`;

const ANSWER_MARKER_OK = '<svg class="answer-marker" data-marker="correct" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5.5 12.5l4.2 4.2L18.5 7.5"/></svg>';
const ANSWER_MARKER_BAD = '<svg class="answer-marker" data-marker="incorrect" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7.5 7.5l9 9M16.5 7.5l-9 9"/></svg>';

let lastPositionedQuizKey = null;

// Pan the viewport to the question sheet + answers on quiz start or question change (ICF parity).
function positionQuizViewport(sec, session) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const item = getCurrentQuizItem(session);
  const key = `${session.id}:${session.index}:${item?.id || ''}`;
  if (lastPositionedQuizKey === key) return;
  lastPositionedQuizKey = key;
  const run = () => { positionStudyQuestion(sec); };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  else run();
}

// Show a brief centered bottom toast (auto-clears after 2.2s).
let toastTimer = null;
function showSaveToast(message) {
  if (typeof document === 'undefined') return;
  let toast = document.getElementById('sofos-save-toast');
  if (!toast) {
    toast = el('div', 'save-toast');
    toast.id = 'sofos-save-toast';
    toast.setAttribute('aria-hidden', 'true');
    document.body.appendChild(toast);
  }
  toast.innerHTML = '';
  toast.appendChild(el('span', 'tag', message));
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 2200);
}

// Build a compact exhibit excerpt (up to 400 chars) to embed on Saved Card fronts.
function formatSavedExhibitSnippet(exhibit) {
  if (!exhibit || typeof exhibit !== 'object') return '';
  const raw = String(exhibit.text || exhibit.alt || exhibit.scene?.title || '').trim();
  if (!raw) return '';
  const trimmed = raw.length > 400 ? `${raw.slice(0, 400).trimEnd()}…` : raw;
  const kindLabel = String(exhibit.kind || 'exhibit').toUpperCase();
  return `[${kindLabel}]\n${trimmed}`;
}

// Build a clean human-readable answer summary for match, place, or order PBQ Saved Cards.
function formatSavedPbqBack(item) {
  const rationales = item.rationales && typeof item.rationales === 'object' ? item.rationales : {};
  if (item.format === 'order') {
    const stepMap = new Map((item.steps || []).map((s) => [String(s.id), s.text || String(s.id)]));
    const keyArr = Array.isArray(item.key) ? item.key : [];
    return keyArr.map((id, i) => {
      const txt = stepMap.get(String(id)) || String(id);
      const rat = rationales[id] ? ` — ${rationales[id]}` : '';
      return `${i + 1}. ${txt}${rat}`;
    }).join('\n');
  }
  const leftList = item.format === 'match' ? (item.left || []) : (item.slots || []);
  const rightList = item.format === 'match' ? (item.right || []) : (item.tokens || []);
  const rightMap = new Map(rightList.map((r) => [String(r.id), r.text || String(r.id)]));
  const keyObj = item.key && typeof item.key === 'object' ? item.key : {};
  return leftList.map((t) => {
    const ansId = keyObj[t.id];
    const ansTxt = ansId ? (rightMap.get(String(ansId)) || String(ansId)) : '';
    const rat = rationales[t.id] ? ` — ${rationales[t.id]}` : '';
    return `${t.text} → ${ansTxt}${rat}`;
  }).join('\n');
}

// Convert a quiz item (MC, PBQ, or exhibit) into a Saved Cards flashcard.
export function itemToSavedCard(item) {
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';
  const snippet = formatSavedExhibitSnippet(item.exhibit);
  const front = snippet ? `${String(item.stem || '').trim()}\n\n${snippet}` : String(item.stem || '').trim();
  let back = '';
  if (isPbq) {
    back = formatSavedPbqBack(item);
  } else if (Array.isArray(item.answers) && item.answers.length) {
    const keySet = new Set(Array.isArray(item.key) ? item.key.map(String) : [String(item.key || '')]);
    const rights = item.answers.filter((a) => keySet.has(String(a.id)));
    back = rights.map((a) => (a.rationale ? `${a.text} — ${a.rationale}` : a.text)).join('\n\n');
  } else if (item.rationales && typeof item.rationales === 'object') {
    back = Object.values(item.rationales).join(' ');
  }
  const scholarGuide = item.scholar_id
    ? { id: item.scholar_id }
    : (cachedScholarGuides ? findScholarGuideForItem(item, cachedScholarGuides) : null);
  return {
    id: item.id,
    front,
    back: back || `Review objective ${item.objective || 'SY0-801'}.`,
    domain: item.domain,
    objective: item.objective || null,
    exhibitKind: item.exhibit?.kind || null,
    scholarId: scholarGuide?.id || null,
  };
}

// Open the ICF-style Flag Question modal dialog so the learner can mark issues and add a note.
function openFlagDialog(item, onUpdated) {
  const dlg = typeof document !== 'undefined' ? document.getElementById('dialog') : null;
  if (!dlg || typeof dlg.showModal !== 'function') {
    toggleFlag(item.id);
    onUpdated();
    return;
  }
  const existing = getFlagDetail(item.id);
  const flaggedNow = isFlagged(item.id);
  const oldAns = new Set(existing?.answerIds || []);
  dlg.innerHTML = '';

  const head = el('div', 'dialog-head');
  const title = el('h2', '', 'Flag Question');
  title.id = 'dialog-title';
  const closeBtn = el('button', 'small dialog-close', 'Close');
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', () => dlg.close());
  head.append(title, closeBtn);
  dlg.appendChild(head);

  const form = document.createElement('form');
  form.className = 'flag-dialog-form';
  form.appendChild(el('p', 'muted', 'Select the question or answers to flag. Notes stay on this device.'));
  form.appendChild(el('p', 'sofos-body', item.stem));

  const qRow = el('label', 'card row');
  const qChk = document.createElement('input');
  qChk.type = 'checkbox';
  qChk.checked = existing ? Boolean(existing.questionFlag) : true;
  qRow.append(qChk, el('span', '', 'Question'));
  form.appendChild(qRow);

  const ansChecks = [];
  if (Array.isArray(item.answers)) {
    item.answers.forEach((a) => {
      const aRow = el('label', 'card row');
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.value = String(a.id);
      chk.checked = oldAns.has(String(a.id));
      aRow.append(chk, el('span', '', a.text));
      form.appendChild(aRow);
      ansChecks.push(chk);
    });
  }

  const noteLbl = el('label', 'field', 'Optional note');
  const noteInput = document.createElement('textarea');
  noteInput.maxLength = 2000;
  noteInput.placeholder = 'Describe what looks wrong or unclear...';
  noteInput.value = existing?.note || '';
  noteLbl.appendChild(noteInput);
  form.appendChild(noteLbl);

  const errEl = el('p', 'status', '');
  errEl.setAttribute('role', 'status');
  form.appendChild(errEl);

  const actions = el('div', 'actions');
  const saveBtn = el('button', 'primary', 'Save flag');
  saveBtn.type = 'submit';
  actions.appendChild(saveBtn);

  if (flaggedNow || existing) {
    const clearBtn = el('button', 'danger', 'Clear flag');
    clearBtn.type = 'button';
    clearBtn.addEventListener('click', () => {
      clearFlagDetail(item.id);
      dlg.close();
      showSaveToast('Flag cleared');
      onUpdated();
    });
    actions.appendChild(clearBtn);
  }
  form.appendChild(actions);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const checkedAns = ansChecks.filter((c) => c.checked).map((c) => c.value);
    if (!qChk.checked && checkedAns.length === 0 && !noteInput.value.trim()) {
      errEl.textContent = 'Select Question, an answer, or enter a note.';
      return;
    }
    saveFlagDetail(item.id, {
      questionFlag: qChk.checked,
      answerIds: checkedAns,
      note: noteInput.value,
    });
    dlg.close();
    showSaveToast('Flag saved');
    onUpdated();
  });

  dlg.appendChild(form);
  dlg.showModal();
}

// Safely highlight matching key terms inline in a stem using <mark> elements.
function appendHighlightedStem(stemEl, text, terms) {
  const cleanTerms = (terms || []).filter((t) => typeof t === 'string' && t.trim().length >= 2);
  if (!cleanTerms.length) {
    stemEl.textContent = text;
    return false;
  }
  const escaped = cleanTerms
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // Whole words only: a term never lights up inside a longer word.
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  let matched = false;
  let lastIdx = 0;
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > lastIdx) {
      stemEl.appendChild(document.createTextNode(text.slice(lastIdx, idx)));
    }
    stemEl.appendChild(el('mark', '', m[0]));
    lastIdx = idx + m[0].length;
    matched = true;
  }
  if (lastIdx < text.length) {
    stemEl.appendChild(document.createTextNode(text.slice(lastIdx)));
  }
  return matched;
}

// Return Glossary key terms for post-answer dropdown links (never raw internal IDs).
function getVisibleKeyTerms(item) {
  const raw = Array.isArray(item?.key_terms) ? item.key_terms : [];
  return raw.filter((t) => typeof t === 'string' && t.trim().length >= 2 && !/^(T\d+\.\d+|Objective\s)/i.test(t.trim()));
}

// Return curated verbatim in-stem deciding clues for green Hint / Assisted highlighting.
function getStemClues(item) {
  const clues = extractStemClues(item);
  if (clues.length) return clues;
  return getVisibleKeyTerms(item);
}

// Build one collapsible dropdown (Key terms or Source) inside `.source-row`.
function buildToolsDropdown(kind, label, count, unit, bodyEl, onToggle) {
  const drop = el('div', `drop drop-${kind}`);
  const toggle = el('button', 'drop-toggle');
  toggle.type = 'button';
  toggle.dataset.drop = kind;
  toggle.setAttribute('aria-expanded', 'false');
  const lbl = el('span', 'label', `${label} `);
  const cnt = el('span', 'drop-count', String(count));
  cnt.appendChild(el('span', 'sr-only', ` ${unit}`));
  lbl.appendChild(cnt);
  toggle.appendChild(lbl);
  const panel = el('div', 'drop-panel');
  panel.hidden = true;
  panel.appendChild(bodyEl);
  toggle.addEventListener('click', () => onToggle(toggle, panel));
  drop.append(toggle, panel);
  return drop;
}

// Sync the Flag button's aria-pressed, aria-label, and title from current flag storage.
function syncFlagButtonState(btn, itemId) {
  const on = isFlagged(itemId);
  btn.setAttribute('aria-pressed', String(on));
  btn.setAttribute('aria-label', on ? 'Edit question flag' : 'Flag question');
  btn.title = on ? 'Edit question flag' : 'Flag question';
}

// Build the 4-column answer tools row inside .q-sheet: [Save] | [Key Terms N ▾] | [Source N ▾] | [Flag].
export function buildAnswerToolsRow(item, onUpdated) {
  const terms = getVisibleKeyTerms(item);
  const refs = parseItemReferences(item);
  const row = el('div', ['source-row', !terms.length && 'no-terms', !refs.length && 'no-source'].filter(Boolean).join(' '));

  const saved = isCardSaved(item.id);
  const saveBtn = el('button', 'save-btn');
  saveBtn.type = 'button';
  saveBtn.setAttribute('aria-label', saved ? 'Remove from Saved Questions' : 'Save to SRS Drill');
  saveBtn.setAttribute('aria-pressed', String(saved));
  saveBtn.title = saved ? 'Remove from Saved Questions' : 'Save to SRS Drill';
  saveBtn.innerHTML = SAVE_SVG;
  saveBtn.addEventListener('click', () => {
    const nowSaved = toggleSavedCard(itemToSavedCard(item));
    saveBtn.setAttribute('aria-pressed', String(nowSaved));
    saveBtn.setAttribute('aria-label', nowSaved ? 'Remove from Saved Questions' : 'Save to SRS Drill');
    saveBtn.title = nowSaved ? 'Remove from Saved Questions' : 'Save to SRS Drill';
    showSaveToast(nowSaved ? 'Saved to SRS Drill' : 'Removed from SRS Drill');
  });
  row.appendChild(saveBtn);

  // Close sibling dropdown panels in this row so only one full-width panel opens at a time.
  const toggleExclusive = (toggle, panel) => {
    const wasOpen = toggle.getAttribute('aria-expanded') === 'true';
    for (const btn of row.querySelectorAll('.drop-toggle')) btn.setAttribute('aria-expanded', 'false');
    for (const p of row.querySelectorAll('.drop-panel')) p.hidden = true;
    if (!wasOpen) { toggle.setAttribute('aria-expanded', 'true'); panel.hidden = false; }
  };

  if (terms.length) {
    const ul = el('ul', 'term-list');
    terms.forEach((term) => {
      const li = document.createElement('li');
      const link = el('button', 'term-link', term);
      link.type = 'button';
      link.addEventListener('click', () => navigate('glossary', { query: term, returnTo: state.screen || 'quiz' }));
      li.appendChild(link);
      ul.appendChild(li);
    });
    row.appendChild(buildToolsDropdown('terms', 'Key terms', terms.length, terms.length === 1 ? 'term' : 'terms', ul, toggleExclusive));
  }
  if (refs.length) {
    const ul = el('ul', 'source-ref-list');
    refs.forEach((ref) => ul.appendChild(el('li', 'source-ref-item', ref)));
    row.appendChild(buildToolsDropdown('source', 'Source', refs.length, refs.length === 1 ? 'reference' : 'references', ul, toggleExclusive));
  }

  const flagBtn = el('button', 'flag-btn');
  flagBtn.type = 'button';
  flagBtn.innerHTML = FLAG_SVG;
  syncFlagButtonState(flagBtn, item.id);
  flagBtn.addEventListener('click', () => openFlagDialog(item, () => { syncFlagButtonState(flagBtn, item.id); onUpdated?.(); }));
  row.appendChild(flagBtn);
  return row;
}

// Check whether the non-destructive hard-question preview URL flag (?previewHardness=1) is active.
function isHardnessPreviewEnabled() {
  if (typeof window === 'undefined' || !window.location?.search) return false;
  return new URLSearchParams(window.location.search).get('previewHardness') === '1';
}

// Overlay deterministic Legendary/Mythic sample hardness in preview mode without mutating bank items.
function resolveQuizHardnessItem(item, index) {
  if (!item || item.hardness || !isHardnessPreviewEnabled()) return item;
  const sample = index % 2 === 0
    ? { tier: 'legendary', accuracy: 0.31, missRate: 0.69, n: 64 }
    : { tier: 'mythic', accuracy: 0.22, missRate: 0.78, n: 80 };
  return { ...item, hardness: sample };
}

// True when the active quiz session is a standalone missed-retry or onlyMissed practice run.
function isMissedRetrySession(session) {
  return Boolean(
    session?.config?.source === 'missed'
    || session?.config?.isMissedRetryRun
    || session?.config?.onlyMissed
  );
}

// Resolve visible .sofos-hint-box text for Study Quiz (keeping Step 1 clues visible across Steps 2-3).
function resolveQuizHintBoxText(hint, stemMatched, visibleClues, isPbq) {
  if (!hint || hint.step >= 4) return null;
  if (hint.kind === 'focus') return hint.text || null;
  if (isPbq) {
    if (hint.step === 1) return !stemMatched && visibleClues.length ? `Key clues: ${visibleClues.join(', ')}` : null;
    return hint.text || null;
  }
  if (!stemMatched && hint.step >= 1 && visibleClues.length) {
    return `Key clues: ${visibleClues.join(', ')}`;
  }
  return null;
}

// Advance Study Quiz progressive hint while guaranteeing Step 1 never renders empty/invisible.
export function applyNextQuizHint(session, item, key) {
  const prev = Number(session.hints[key]?.step) || 0;
  if (prev >= 3) return false;
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';
  if (prev === 0) {
    const visibleClues = getStemClues(item);
    if (!visibleClues.length) {
      const h2 = computeHint(item, 2);
      const hasStep2Effect = isPbq
        ? Boolean(h2.revealedParts && Object.keys(h2.revealedParts).length > 0)
        : Boolean(Array.isArray(h2.eliminatedIds) && h2.eliminatedIds.length > 0);
      if (hasStep2Effect) {
        session.hints[key] = h2;
        if (Array.isArray(session.responses?.[key]) && Array.isArray(h2.eliminatedIds) && h2.eliminatedIds.length) {
          const elim = new Set(h2.eliminatedIds.map(String));
          session.responses[key] = session.responses[key].filter((id) => !elim.has(String(id)));
        }
        return true;
      }
      session.hints[key] = {
        step: 1,
        kind: 'focus',
        label: 'Objective focus',
        terms: [],
        text: `Focus on SY0-801 objective ${item.objective || 'concepts'} in the stem.`,
        eliminatedIds: [],
        revealedParts: null,
        revealed: null,
      };
      return true;
    }
  }
  advanceQuizHint(session, item);
  return true;
}

// Append all open readiness blocker lines as a compact list on the Hub summary card.
function appendReadinessBlockers(facts, blockers) {
  if (!Array.isArray(blockers) || !blockers.length) return;
  const ul = el('ul', 'readiness-coverage readiness-blockers muted');
  for (const blocker of blockers) ul.appendChild(el('li', '', blocker));
  facts.appendChild(ul);
}

// Derive per-part pass/fail booleans from a scoring result for elegant partial-credit pips.
function collectPartFlags(item, result) {
  const pr = result?.partResults;
  if (pr && typeof pr === 'object' && Object.keys(pr).length > 0) {
    return Object.values(pr).map((v) => (typeof v === 'boolean' ? v : Boolean(v?.correct)));
  }
  const total = item?.format === 'choose-n'
    ? (Number(item?.n) || (Array.isArray(item?.key) ? item.key.length : 2))
    : (item?.format === 'order'
      ? (item?.key?.length || 4)
      : Object.keys(item?.key || {}).length || 3);
  const hits = Math.round(((Number(result?.scoreBp) || 0) / 10000) * total);
  return Array.from({ length: total }, (_, idx) => idx < hits);
}

/**
 * Build a warm-amber partial-credit feedback banner with per-part ✓/✕ pips (reused in Quiz, Review, Scholar).
 * @param {object} item Public question item.
 * @param {object} result Scoring result object with scoreBp and partResults.
 * @param {string} [suffix] Optional trailing note (e.g. 'on the first try').
 * @returns {HTMLElement} Styled partial-credit banner element.
 */
export function buildPartialCreditBanner(item, result, suffix = '') {
  const pct = Math.round((Number(result?.scoreBp) || 0) / 100);
  const flags = collectPartFlags(item, result);
  const hits = flags.filter(Boolean).length;
  const total = flags.length;

  const box = el('div', 'sofos-feedback is-partial');
  box.dataset.tone = 'gold';
  const head = el('div', 'partial-head');
  const title = el('strong', 'partial-title', `Partial credit · ${pct}%`);
  const ratio = el('span', 'partial-ratio', `${hits} of ${total} correct${suffix ? ` · ${suffix}` : ''}`);
  head.append(title, ratio);

  const pips = el('div', 'partial-pips');
  pips.setAttribute('aria-hidden', 'true');
  for (const ok of flags) {
    pips.appendChild(el('span', ok ? 'partial-pip is-hit' : 'partial-pip is-miss', ok ? '✓' : '✕'));
  }
  box.append(head, pips);
  return box;
}

// Append post-answer feedback banner, answer tools row, and Scholar link to a Study Quiz card.
function appendQuizResultSection(card, item, result, isPbq, isMulti, rerender) {
  const isRevealed = Boolean(result.revealed);
  if (result.partial && !isRevealed) {
    card.appendChild(buildPartialCreditBanner(item, result));
  } else {
    const label = isRevealed
      ? 'Answer revealed — counts as missed for mastery.'
      : (result.solvedAfterMiss
        ? 'Correct — retry queued from earlier miss.'
        : (result.correct ? 'Correct!' : 'Incorrect.'));
    const fbClass = isRevealed
      ? 'sofos-feedback is-revealed'
      : (result.correct ? 'sofos-feedback is-correct' : (result.solvedAfterMiss ? 'sofos-feedback is-revealed' : 'sofos-feedback is-wrong'));
    if (isPbq || isMulti || isRevealed || result.solvedAfterMiss) {
      card.appendChild(el('div', fbClass, label));
    } else {
      const sr = el('p', 'sr-only sofos-feedback', label);
      sr.setAttribute('role', 'status');
      card.appendChild(sr);
    }
  }
  card.appendChild(buildAnswerToolsRow(item, rerender));
  mountQuizScholarLink(card, item);
}

// Append a Study in Scholar deep-link button beneath an answered Study Quiz card without layout shift.
function mountQuizScholarLink(card, item) {
  const slot = el('div', 'study-scholar-row');
  // Mount the Scholar link button once Scholar guides are available.
  const renderBtn = (guides) => {
    if (!Array.isArray(guides) || !guides.length || slot.childElementCount > 0) return;
    const guide = findScholarGuideForItem(item, guides);
    if (!guide) return;
    const btn = el('button', 'small sofos-btn study-scholar-btn', 'Study this in Scholar');
    btn.type = 'button';
    btn.dataset.tone = 'scholar';
    btn.addEventListener('click', () => navigate('scholar', { guideId: guide.id, returnTo: 'quiz' }));
    slot.appendChild(btn);
  };
  if (cachedScholarGuides) {
    renderBtn(cachedScholarGuides);
  } else {
    loadAllScholarGuides(loadScholarShard)
      .then((guides) => {
        if (Array.isArray(guides) && guides.length) cachedScholarGuides = guides;
        if (slot.isConnected) renderBtn(cachedScholarGuides);
      })
      .catch(() => {});
  }
  card.appendChild(slot);
}

let quizPageHideBound = false;

// Initialize or rehydrate the active Study Quiz telemetry collector with immediate per-answer sends.
function ensureQuizTelemetry(session, missedOnlyRun) {
  if (missedOnlyRun) {
    activeQuizTelemetry = null;
    return null;
  }
  if (!Array.isArray(session.priorSeenIds)) {
    session.priorSeenIds = Object.keys(loadStats());
  }
  if (!activeQuizTelemetry || activeQuizTelemetry.sessionId !== session.id) {
    activeQuizTelemetry = createTelemetrySession('quiz', {
      initialEvents: Array.isArray(session.telemetryEvents) ? session.telemetryEvents : [],
      priorSeenIds: session.priorSeenIds,
      bankVersion: state.manifest?.bankVersion,
      immediate: true,
      disabled: false,
      isOptedIn: () => getSettings().telemetryOptIn !== false,
    });
    activeQuizTelemetry.sessionId = session.id;
  }
  if (!quizPageHideBound && typeof window !== 'undefined') {
    quizPageHideBound = true;
    window.addEventListener('pagehide', () => {
      const pendingIds = (activeQuizTelemetry?.getEvents?.() || []).map((ev) => ev.id);
      if (!pendingIds.length || !activeQuizTelemetry?.flushPending?.()) return;
      const cur = state.session;
      if (cur && cur.id === activeQuizTelemetry.sessionId) {
        cur.telemetryEvents = [];
        if (!Array.isArray(cur.priorSeenIds)) cur.priorSeenIds = [];
        for (const id of pendingIds) if (!cur.priorSeenIds.includes(id)) cur.priorSeenIds.push(id);
        saveSession(cur);
      }
    });
  }
  return activeQuizTelemetry;
}

// Build the quiz pool progress ledger bar (Pool, Cleared, Retries + Solid Red / Retry dot cells).
function buildQuizLedger(session) {
  const panel = el('section', 'panel ledger');
  panel.setAttribute('aria-label', 'Pool progress');
  const pool = poolItems(session);
  const total = pool.length;
  const answeredCount = pool.filter((it) => session.results?.[it.id]).length;
  const pending = pendingRetries(session);
  const current = session.items[session.index];
  const queued = new Set(session.items.filter((it) => isRetry(it) && !session.results?.[attemptKey(it)]).map((it) => it.id));

  const figs = el('dl', 'track-row ledger-figures');
  figs.appendChild(figureItem('Pool', total));
  const clearedWrap = document.createElement('div');
  clearedWrap.appendChild(el('dt', '', 'Cleared'));
  const clearedDd = el('dd', '', String(answeredCount));
  clearedDd.appendChild(el('small', '', `/${total}`));
  clearedWrap.appendChild(clearedDd);
  figs.appendChild(clearedWrap);
  figs.appendChild(figureItem(pending === 1 ? 'Retry' : 'Retries', pending));
  panel.appendChild(figs);

  const cells = el('div', total > 30 ? 'cells dense' : 'cells');
  cells.setAttribute('aria-hidden', 'true');
  pool.forEach((it) => {
    const res = session.results?.[it.id];
    const hasPendingRetry = queued.has(it.id);
    const attMiss = Boolean(session.assistedState?.[it.id]?.firstMissRecorded);
    const cls = ['cell'];
    if (res) cls.push(res.correct ? 'ok' : 'miss');
    else if (hasPendingRetry || attMiss) cls.push('miss');
    if (hasPendingRetry) cls.push('retry');
    if (current && it.id === current.id) cls.push('now');
    cells.appendChild(el('span', cls.join(' ')));
  });
  panel.appendChild(cells);

  const legend = el('div', 'legend');
  legend.setAttribute('aria-hidden', 'true');
  legend.innerHTML = '<span><i class="ok"></i>Correct</span><span><i class="miss"></i>Missed</span><span><i class="miss retry"></i>Retry queued</span><span><i class="now"></i>Now</span>';
  panel.appendChild(legend);
  return panel;
}

// Format milliseconds as M:SS for the Assisted mode progress clock.
function formatAssistedClock(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Build the ICF Assisted-mode progress track with live clock, fill bar, tick marks, and stage labels.
function buildAssistedTrack(item, att, answered) {
  const { marks, totalMs } = getAssistedSchedule(item);
  const ms = Number(att?.assistedMs) || 0;
  const fillPct = Math.min(100, (ms / totalMs) * 100);
  const wrap = el('div', 'track');
  wrap.id = 'track';

  const clock = el('span', 'mono clock', formatAssistedClock(ms));
  clock.id = 'clock';
  clock.setAttribute('aria-hidden', 'true');

  const body = el('div', 'track-body');
  const bar = el('div', 'track-bar');
  const fill = el('div', 'track-fill');
  fill.id = 'track-fill';
  fill.style.width = `${fillPct.toFixed(1)}%`;
  bar.appendChild(fill);

  const marksRow = el('div', 'marks');
  marksRow.setAttribute('aria-hidden', 'true');
  for (const [at, kind, text] of marks) {
    const pct = (at / totalMs) * 100;
    const tick = document.createElement('i');
    tick.className = 'tick';
    tick.style.left = `${pct}%`;
    bar.appendChild(tick);

    const mk = el('span', `${kind}${ms >= at ? ' hit' : ''}`, text);
    mk.dataset.at = String(at);
    mk.style.left = `${pct}%`;
    marksRow.appendChild(mk);
  }
  body.append(bar, marksRow);
  wrap.append(clock, body);
  if (!answered) {
    const sr = el('span', 'sr-only', 'Assisted mode timer running');
    sr.id = 'assisted-sr';
    wrap.appendChild(sr);
  }
  return wrap;
}

// Start the 200ms active Assisted-mode ticker, updating clock/bar smoothly and re-rendering only on stage changes.
function startAssistedTicker(session, item, sec, onReveal, rerender) {
  if (typeof window === 'undefined') return;
  const key = attemptKey(item);
  if (session.results?.[key] || getStudyMode(session, item) !== 'Assisted') return;
  const { marks, totalMs } = getAssistedSchedule(item);
  let lastTickAt = Date.now();
  activeAssistedTimer = setInterval(() => {
    const now = Date.now();
    const dt = Math.min(1000, Math.max(0, now - lastTickAt));
    lastTickAt = now;
    if (document.hidden || document.querySelector('dialog[open]') || session.results?.[key]) return;
    const step = tickAssistedAttempt(session, item, dt);
    const fillEl = sec.querySelector('#track-fill');
    const clockEl = sec.querySelector('#clock');
    if (fillEl) fillEl.style.width = `${Math.min(100, (step.assistedMs / totalMs) * 100).toFixed(1)}%`;
    if (clockEl) clockEl.textContent = formatAssistedClock(step.assistedMs);
    sec.querySelectorAll('.marks span').forEach((mk, idx) => {
      mk.classList.toggle('hit', step.assistedMs >= marks[idx][0]);
    });
    if (step.revealed) {
      clearStudyKeys();
      onReveal();
    } else if (step.changedStage) {
      saveSession(session);
      rerender();
    }
  }, 200);
}

// Render MC options for Study Quiz with fixed equal-height tiles, ICF SVG ✓/✕ markers, and full-width rationales.
export function renderQuizMc(host, item, pres, hint, result, selectedSet, onPick, wrongIds = []) {
  const isMulti = item.format === 'choose-n';
  const eliminated = new Set(hint?.eliminatedIds || []);
  const wrongSet = new Set(Array.isArray(wrongIds) ? wrongIds.map(String) : []);
  const keySet = new Set(Array.isArray(item.key) ? item.key.map(String) : [String(item.key || '')]);
  const list = el('div', 'answers sofos-options');

  pres.answers.forEach((ans, idx) => {
    const letterChar = String.fromCharCode(65 + idx);
    const isPriorWrong = wrongSet.has(String(ans.id));
    const isElim = eliminated.has(ans.id);
    const isSelected = selectedSet.has(ans.id) && !isElim && !isPriorWrong;
    const btn = el('button', 'item sofos-option-btn');
    btn.type = 'button';
    btn.dataset.canonicalId = ans.id;
    btn.disabled = Boolean(result) || isElim || isPriorWrong;
    btn.classList.toggle('eliminated', isElim && !isPriorWrong);
    btn.classList.toggle('selected', isSelected && !result);
    btn.classList.toggle('picked', isSelected && !result);
    btn.setAttribute('aria-pressed', String(isSelected));
    const isRight = Boolean(result) && keySet.has(ans.id);
    const isWrongPick = isPriorWrong || (Boolean(result) && isSelected && !isRight);
    if (result || isPriorWrong) {
      btn.classList.toggle('is-correct', isRight);
      btn.classList.toggle('correct', isRight);
      btn.classList.toggle('is-wrong', isWrongPick);
      btn.classList.toggle('wrong', isWrongPick);
    }
    const letterEl = el('span', 'letter sofos-opt-num');
    letterEl.setAttribute('aria-hidden', 'true');
    if (isRight) letterEl.innerHTML = ANSWER_MARKER_OK;
    else if (isWrongPick) letterEl.innerHTML = ANSWER_MARKER_BAD;
    else letterEl.textContent = letterChar;
    btn.appendChild(letterEl);
    btn.appendChild(el('span', 'answer-text sofos-opt-text', ans.text));
    const showBack = Boolean(result || isPriorWrong);
    const back = el('span', showBack ? 'back sofos-rationale' : 'back pending sofos-rationale', ans.rationale || '\u00A0');
    if (!showBack) back.setAttribute('aria-hidden', 'true');
    btn.appendChild(back);
    btn.addEventListener('click', () => onPick(ans.id, isMulti));
    list.appendChild(btn);
  });
  host.appendChild(list);
}

// Render the Quiz bottom navigation row (← Back / Next →, or Submit Answer for multi/PBQ) and tool row.
function buildQuizControls(session, item, answered, studyMode, callbacks) {
  const frag = document.createDocumentFragment();
  const isSingleMc = item.format !== 'choose-n' && item.format !== 'order' && item.format !== 'match' && item.format !== 'place';

  const navRow = el('div', 'navrow actions');
  if (!isSingleMc && !answered) {
    const submitBtn = el('button', 'primary sofos-btn sofos-btn-primary', 'Submit Answer');
    submitBtn.type = 'button';
    submitBtn.addEventListener('click', () => callbacks.onSubmit());
    navRow.appendChild(submitBtn);
  } else {
    const backBtn = el('button', 'sofos-btn');
    backBtn.type = 'button';
    backBtn.innerHTML = `<span class="lbl">${ARROW_BACK}Back</span>`;
    backBtn.disabled = session.index === 0;
    backBtn.addEventListener('click', callbacks.onPrev);
    navRow.appendChild(backBtn);
  }

  const isLast = session.index >= session.items.length - 1;
  const nextBtn = el('button', 'primary sofos-btn sofos-btn-primary');
  nextBtn.type = 'button';
  nextBtn.innerHTML = `<span class="lbl">${isLast ? 'Finish' : 'Next'}${ARROW_NEXT}</span>`;
  nextBtn.disabled = !answered;
  nextBtn.addEventListener('click', callbacks.onNext);
  navRow.appendChild(nextBtn);

  const toolRow = el('div', 'tool-row');
  if (studyMode === 'Unassisted') {
    const hintStep = Number(session.hints[attemptKey(item)]?.step) || 0;
    const hintLabel = hintStep === 0 ? 'Hint' : `Hint (${Math.min(3, hintStep)}/3)`;
    const hintBtn = el('button', 'small sofos-btn', hintLabel);
    hintBtn.type = 'button';
    hintBtn.disabled = answered || hintStep >= 3;
    hintBtn.addEventListener('click', callbacks.onHint);
    toolRow.appendChild(hintBtn);
  }

  const revealBtn = el('button', 'small sofos-btn', 'Show Answer');
  revealBtn.type = 'button';
  revealBtn.disabled = answered;
  revealBtn.hidden = answered;
  revealBtn.addEventListener('click', callbacks.onReveal);
  toolRow.appendChild(revealBtn);

  frag.append(navRow, toolRow);
  return frag;
}

// Build the .question-focus header (number, domain/objective, and optionally highlighted stem).
function buildQuestionFocusHead(session, item, visibleClues, showClues) {
  const focusHead = el('section', 'question-focus');
  focusHead.setAttribute('aria-label', 'Current question');
  const heading = el('div', 'question-heading');
  const pool = poolItems(session);
  const number = isRetry(item) ? pool.findIndex((it) => it.id === item.id) + 1 : session.index + 1;
  const qnum = el('p', 'qnum', `#${number} `);
  qnum.appendChild(el('small', '', `of ${pool.length}${isRetry(item) ? ' · Retry' : ''}`));
  heading.append(qnum, el('span', 'unit-label', `D${item.domain} · ${item.objective || 'SY0-801'}`));
  focusHead.appendChild(heading);

  const stemEl = el('h2', 'stem sofos-stem');
  stemEl.tabIndex = -1;
  const stemMatched = showClues
    ? appendHighlightedStem(stemEl, item.stem, visibleClues)
    : ((stemEl.textContent = item.stem), false);
  focusHead.appendChild(stemEl);
  return { focusHead, stemMatched };
}

// Build the Study Quiz question sheet (question-focus header, Assisted track, stem, exhibit, hardness, body, tools).
function buildQuizCard(session, item, pres, selectedSet, settings, studyMode, callbacks, rerender) {
  const key = attemptKey(item);
  const hint = session.hints[key] || null;
  const result = session.results[key] || null;
  const att = getAssistedState(session, item);
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';
  const isMulti = item.format === 'choose-n';
  const visibleClues = getStemClues(item);
  const showClues = Boolean(hint?.step >= 1 || (studyMode === 'Assisted' && att.stage >= 1));

  const card = el('article', 'panel q-sheet sofos-card sofos-question-card');
  const { focusHead, stemMatched } = buildQuestionFocusHead(session, item, visibleClues, showClues);
  card.appendChild(focusHead);
  if (studyMode === 'Assisted') card.appendChild(buildAssistedTrack(item, att, Boolean(result)));
  if (item.exhibit) {
    const exWrap = el('div', 'sofos-exhibit-wrap');
    renderExhibit(exWrap, item.exhibit, { mode: 'quiz' });
    card.appendChild(exWrap);
  }

  const body = el('div', 'sofos-answer-body');
  card.appendChild(body);
  let pbqCtrl = null;
  if (isPbq) {
    pbqCtrl = renderPbq(body, item, {
      initialResponse: session.responses[key],
      seed: `${session.id}-${item.id}`,
      onChange: (resp) => { session.responses[key] = resp; saveSession(session); },
    });
    if (hint && !result) pbqCtrl.applyHint(hint);
    if (result) { pbqCtrl.setDisabled(true); pbqCtrl.showFeedback(result); }
  } else {
    renderQuizMc(body, item, pres, hint, result, selectedSet, (cid, multi) => {
      if (result) return;
      if (multi) {
        if (selectedSet.has(cid)) selectedSet.delete(cid); else selectedSet.add(cid);
        session.responses[key] = Array.from(selectedSet);
        rerender();
      } else callbacks.onSinglePick(cid);
    }, att.wrongIds || []);
  }

  const hintBoxText = resolveQuizHintBoxText(hint, stemMatched, visibleClues, isPbq);
  if (hintBoxText) card.appendChild(el('div', 'sofos-hint-box', hintBoxText));
  if (result) appendQuizResultSection(card, item, result, isPbq, isMulti, rerender);

  const hardnessPref = settings?.hardnessDisplay || 'after';
  const effectivePref = isHardnessPreviewEnabled() && hardnessPref === 'after' ? 'always' : hardnessPref;
  applyHardnessCard(card, resolveQuizHardnessItem(item, session.index), {
    mode: 'quiz', answered: Boolean(result), preference: effectivePref,
  });
  return { card, pbqCtrl };
}

// Record a single first-try stat + immediate anonymous telemetry event onto the active quiz session.
function recordFirstTryQuizOutcome(session, item, res, { recordFirstTry, assisted, elapsedMs }) {
  if (!recordFirstTry) return;
  recordStat(item.id, { scoreBp: res.scoreBp, assisted, mode: 'quiz' });
  const recorded = activeQuizTelemetry?.record?.(item, res, { assisted, elapsedMs });
  if (activeQuizTelemetry) {
    const pending = activeQuizTelemetry.getEvents();
    session.telemetryEvents = pending;
    if (recorded && !pending.some((ev) => ev.id === item.id)) {
      if (!Array.isArray(session.priorSeenIds)) session.priorSeenIds = [];
      if (!session.priorSeenIds.includes(item.id)) session.priorSeenIds.push(item.id);
    }
  }
}

// Finalize a quiz session, flush telemetry (when applicable), save history, and navigate to Results.
function finalizeQuizToResults(session, missedOnlyRun) {
  const summary = finishQuizSession(session);
  if (!missedOnlyRun) activeQuizTelemetry?.flush?.();
  activeQuizTelemetry = null;
  clearSession();
  recordQuizRunHistory(session, summary, missedOnlyRun);
  saveLastResult({ kind: 'results', summary, isMissedRetryRun: missedOnlyRun, finishedAt: session.finishedAt || Date.now() });
  setState({ session: { ...session, summary }, lastSummary: summary });
  navigate('results');
}

// Handle a single-choice MC tap: Assisted wrong picks show rationale and keep trying; otherwise submit.
function handleQuizSinglePick(session, item, cid, { selectedSet, recordFirstTry, studyMode, onSubmit, rerender }) {
  const key = attemptKey(item);
  if (session.results[key]) return;
  const expected = Array.isArray(item.key) ? String(item.key[0] || '') : String(item.key || '');
  if (studyMode === 'Assisted' && String(cid) !== expected) {
    const { firstMiss } = recordAssistedWrongPick(session, item, cid);
    if (firstMiss) {
      const elapsedMs = Math.max(0, Date.now() - (session.itemStartedAt || Date.now()));
      const assisted = Boolean(session.hints[key]?.step > 0 || getAssistedState(session, item).stage >= 1);
      recordFirstTryQuizOutcome(session, item, { scoreBp: 0, correct: false, pick: cid, missMask: 0 }, { recordFirstTry, assisted, elapsedMs });
      queueRetry(session, item);
    }
    saveSession(session);
    rerender();
    return;
  }
  selectedSet.clear();
  selectedSet.add(cid);
  session.responses[key] = cid;
  onSubmit(cid);
}

// Create quiz submit, single-pick (Assisted/Unassisted), prev, next, hint, reveal, and flag handlers.
function createQuizHandlers(session, item, getPbqCtrl, selectedSet, rerender) {
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';
  const key = attemptKey(item);
  const missedOnlyRun = isMissedRetrySession(session);
  const recordFirstTry = !isRetry(item) && !missedOnlyRun;
  const studyMode = getStudyMode(session, item);

  // Submit the current answer and record first-try stats/telemetry once.
  const onSubmit = (explicitChoice = undefined) => {
    if (session.results[key]) return;
    const choice = explicitChoice && typeof explicitChoice === 'object' && 'preventDefault' in explicitChoice
      ? undefined : explicitChoice;
    const resp = choice !== undefined
      ? choice
      : (isPbq ? getPbqCtrl()?.getResponse?.() : (item.format === 'choose-n' ? Array.from(selectedSet) : (Array.from(selectedSet)[0] ?? null)));
    const priorMiss = Boolean(getAssistedState(session, item).firstMissRecorded);
    const res = submitQuizAnswer(session, item, resp);
    if (!priorMiss) recordFirstTryQuizOutcome(session, item, res, { recordFirstTry, assisted: res.assisted, elapsedMs: res.elapsedMs });
    if (!res.correct && !priorMiss) queueRetry(session, item);
    saveSession(session);
    rerender();
  };
  // Handle single-choice MC pick (Assisted wrong picks reveal rationale and keep trying).
  const onSinglePick = (cid) => handleQuizSinglePick(session, item, cid, { selectedSet, recordFirstTry, studyMode, onSubmit, rerender });
  // Reveal the correct answer immediately and count the item as assisted/missed.
  const onReveal = () => {
    if (session.results[key]) return;
    const priorMiss = Boolean(getAssistedState(session, item).firstMissRecorded);
    session.hints[key] = computeHint(item, 4);
    const res = submitQuizAnswer(session, item, null);
    res.revealed = true;
    if (!priorMiss) {
      recordFirstTryQuizOutcome(session, item, { ...res, scoreBp: 0 }, { recordFirstTry, assisted: true, elapsedMs: res.elapsedMs });
      queueRetry(session, item);
    }
    saveSession(session);
    rerender();
  };
  // Move to the previous question in the pool.
  const onPrev = () => { if (session.index > 0) { moveQuizIndex(session, session.index - 1); saveSession(session); rerender(); } };
  // Move to the next question or finalize into Results.
  const onNext = () => {
    if (session.index >= session.items.length - 1) { finalizeQuizToResults(session, missedOnlyRun); return; }
    moveQuizIndex(session, session.index + 1);
    saveSession(session);
    rerender();
  };
  // Advance manual progressive hints (Unassisted mode only).
  const onHint = () => { if (studyMode === 'Unassisted' && applyNextQuizHint(session, item, key)) { saveSession(session); rerender(); } };
  // Toggle review flag on the current item.
  const onFlag = () => { toggleFlag(item.id); rerender(); };
  return { onSubmit, onSinglePick, onReveal, onPrev, onNext, onHint, onFlag };
}

// Build the Study Quiz top bar: [End Session] | [1st Try / Retry] | [Format Tag] + [Assisted/Unassisted Toggle].
function buildQuizTopBar(session, item, studyMode, missedOnlyRun, rerender) {
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';
  const topBar = el('div', 'study-top');
  const endBtn = el('button', 'small study-end', 'End Session');
  endBtn.type = 'button';
  endBtn.addEventListener('click', () => {
    const poolLeft = poolItems(session).filter((it) => !session.results?.[it.id] && !session.assistedState?.[it.id]?.firstMissRecorded).length;
    const retriesLeft = pendingRetries(session);
    if (poolLeft + retriesLeft === 0) { finalizeQuizToResults(session, missedOnlyRun); return; }
    const parts = [];
    if (poolLeft > 0) parts.push(`${poolLeft} ${poolLeft === 1 ? 'question is' : 'questions are'} not answered yet`);
    if (retriesLeft > 0) parts.push(`${retriesLeft} ${retriesLeft === 1 ? 'retry is' : 'retries are'} pending`);
    confirmDialog({
      title: 'End session',
      text: `${parts.join(' and ')}. Your first-try answers so far count in Results.`,
      action: 'End session',
      onConfirm: () => finalizeQuizToResults(session, missedOnlyRun),
    });
  });

  const tryTag = el('span', 'tag', isRetry(item) ? `Retry ${item.retry}` : (missedOnlyRun ? 'Missed Retry' : '1st Try'));
  const metaWrap = el('div', 'meta');
  if (isPbq) {
    const fmtTag = el('span', 'tag', `PBQ · ${item.format}`);
    fmtTag.dataset.tone = 'gold';
    metaWrap.appendChild(fmtTag);
  }

  const shownMode = session.nextMode || studyMode;
  const flipTo = shownMode === 'Assisted' ? 'Unassisted' : 'Assisted';
  const modeBtn = el('button', 'small study-mode', shownMode);
  modeBtn.id = 'study-mode';
  modeBtn.type = 'button';
  modeBtn.dataset.mode = shownMode;
  if (shownMode === 'Assisted') modeBtn.dataset.tone = 'blue';
  else delete modeBtn.dataset.tone;
  modeBtn.setAttribute('aria-pressed', String(shownMode === 'Assisted'));
  modeBtn.setAttribute('aria-label', `Study mode: ${shownMode}. Switch to ${flipTo}`);
  modeBtn.title = `Switch to ${flipTo} mode`;
  modeBtn.addEventListener('click', () => {
    setSessionStudyMode(session, item, flipTo);
    setState({ settings: saveSettings({ studyMode: flipTo }) });
    saveSession(session);
    rerender();
  });
  metaWrap.appendChild(modeBtn);
  topBar.append(endBtn, tryTag, metaWrap);
  return topBar;
}

// Rehydrate an ID-only Study Quiz session (from F-17 localStorage) back into full items + retry stubs.
export async function hydrateQuizSession(session) {
  if (!session || (Array.isArray(session.items) && session.items.length > 0)) {
    return session;
  }
  if (!Array.isArray(session.itemIds) || !session.itemIds.length) {
    return session;
  }
  const list = await loadAllBankShards('learning');
  const byId = new Map();
  for (const it of list || []) {
    if (it?.id) byId.set(it.id, it);
  }
  const hydratedPool = session.itemIds.map((id) => byId.get(id)).filter(Boolean);
  if (!hydratedPool.length) {
    return session;
  }
  const retryStubs = Array.isArray(session.retryQueue)
    ? session.retryQueue
        .map((entry) => {
          const id = typeof entry === 'string' ? entry.trim() : String(entry?.id || entry?.itemId || '').trim();
          const retry = typeof entry === 'object' && entry ? Math.max(1, Math.trunc(Number(entry.retry) || 1)) : 1;
          return id && byId.has(id) ? { id, retry } : null;
        })
        .filter(Boolean)
    : [];
  session.retryQueue = retryStubs;
  session.items = [...hydratedPool, ...retryStubs];
  if (session.index >= session.items.length) {
    session.index = Math.max(0, session.items.length - 1);
  }
  return session;
}

// Return active selected option IDs with any eliminated choices stripped from session.responses.
function resolveQuizSelection(session, key, hint) {
  const elimSet = new Set((hint?.eliminatedIds || []).map(String));
  const savedResp = session.responses[key];
  const rawSel = Array.isArray(savedResp) ? savedResp : (savedResp ? [savedResp] : []);
  const selectedSet = new Set(rawSel.filter((id) => !elimSet.has(String(id))));
  if (Array.isArray(savedResp) && selectedSet.size !== savedResp.length) {
    session.responses[key] = Array.from(selectedSet);
  }
  return selectedSet;
}

/**
 * Render the active Study Quiz screen with Assisted/Unassisted top toggle, live timer bar,
 * pool ledger, question sheet, curated stem clues, keyboard shortcuts, and telemetry.
 * @param {HTMLElement} container Root screen container.
 */
export function renderQuizScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const session = state.session;
  if (!session || (!session.items?.length && !session.itemIds?.length)) { navigate('quiz-setup'); return; }
  if (!session.items?.length && session.itemIds?.length) {
    container.appendChild(el('p', 'muted', 'Restoring study session…'));
    hydrateQuizSession(session).then((hydrated) => {
      if (state.screen === 'quiz' && hydrated?.items?.length) renderQuizScreen(container);
      else if (state.screen === 'quiz') navigate('quiz-setup');
    });
    return;
  }
  const item = getCurrentQuizItem(session);
  if (!item) { navigate('quiz-setup'); return; }

  const settings = getSettings();
  const missedOnlyRun = isMissedRetrySession(session);
  ensureQuizTelemetry(session, missedOnlyRun);
  if (!cachedScholarGuides) {
    loadAllScholarGuides(loadScholarShard).then((g) => { if (Array.isArray(g) && g.length) cachedScholarGuides = g; }).catch(() => {});
  }

  const key = attemptKey(item);
  const studyMode = getStudyMode(session, item);
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';
  const pres = isPbq ? null : presentItem(item, `${session.id}-${item.id}`);
  const hint = session.hints[key] || null;
  const selectedSet = resolveQuizSelection(session, key, hint);
  const rerender = () => renderQuizScreen(container);

  const sec = el('section', 'sofos-screen sofos-quiz-screen');
  const pool = poolItems(session);
  const qNum = isRetry(item) ? pool.findIndex((it) => it.id === item.id) + 1 : session.index + 1;
  sec.appendChild(el('h1', 'sr-only', `Question ${qNum} of ${pool.length}${isRetry(item) ? ' (Retry)' : ''}`));
  sec.appendChild(buildQuizTopBar(session, item, studyMode, missedOnlyRun, rerender));
  sec.appendChild(buildQuizLedger(session));

  let pbqCtrlRef = null;
  const handlers = createQuizHandlers(session, item, () => pbqCtrlRef, selectedSet, rerender);
  const { card, pbqCtrl } = buildQuizCard(session, item, pres, selectedSet, settings, studyMode, handlers, rerender);
  pbqCtrlRef = pbqCtrl;
  sec.appendChild(card);
  sec.appendChild(buildQuizControls(session, item, Boolean(session.results[key]), studyMode, handlers));
  container.appendChild(sec);
  positionQuizViewport(sec, session);

  const att = getAssistedState(session, item);
  activeKeyCleanup = installStudyKeys(sec, {
    format: item.format,
    enableStrikethrough: studyMode === 'Unassisted',
    isAnswered: () => Boolean(session.results[key]),
    onSelectOption: (idx) => {
      const ans = pres?.answers?.[idx];
      const blocked = hint?.eliminatedIds?.includes(ans?.id) || att.wrongIds?.includes(String(ans?.id));
      if (ans && !blocked && !session.results[key]) handlers.onSinglePick(ans.id);
    },
    onToggleOption: (idx) => {
      const ans = pres?.answers?.[idx];
      if (ans && !hint?.eliminatedIds?.includes(ans.id) && !session.results[key]) {
        if (selectedSet.has(ans.id)) selectedSet.delete(ans.id);
        else selectedSet.add(ans.id);
        session.responses[key] = Array.from(selectedSet);
        rerender();
      }
    },
    ...handlers,
    onHint: studyMode === 'Unassisted' ? handlers.onHint : undefined,
  });
  if (studyMode === 'Assisted') {
    startAssistedTicker(session, item, sec, handlers.onReveal, rerender);
  }
  return () => { clearStudyKeys(); lastPositionedQuizKey = null; };
}

// Build one metric tile for the 4-column .stats strip.
function statTile(label, value, sub, valueClass = '') {
  const tile = el('div', 'stat');
  tile.appendChild(el('span', 'label', label));
  tile.appendChild(el('strong', valueClass, String(value)));
  tile.appendChild(el('small', '', sub));
  return tile;
}

/**
 * Start a new study quiz with only the questions missed on the first try in the given summary.
 * Missed-retry runs are marked so they stay out of first-try stats and telemetry counters.
 * @param {object} summary Finished quiz summary with a missed list.
 */
export function startMissedRetry(summary) {
  const items = (summary?.missed || []).map(({ item }) => {
    const { retry: _ignored, ...base } = item;
    return base;
  });
  if (!items.length) return;
  const session = createQuizSession(items, {
    ...(state.session?.config || {}),
    studyMode: getSettings().studyMode,
    source: 'missed',
    isMissedRetryRun: true,
  });
  saveSession(session);
  setState({ session });
  navigate('quiz');
}

/**
 * Render the Study Quiz Results summary screen with 4-tile stats bar, missed-review
 * navigation, persisted last-result fallback, and an empty state when no session exists.
 * @param {HTMLElement} container Root screen container.
 */
export function renderResultsScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const persisted = loadLastResult();
  let summary = state.session?.summary || state.lastSummary || null;
  let missedOnlyRun = isMissedRetrySession(state.session);
  if (!summary && persisted) {
    if (persisted.kind === 'exam-results' || persisted.kind === 'adaptive-results') {
      navigate(persisted.kind, {}, { replace: true });
      return;
    }
    summary = persisted.summary;
    missedOnlyRun = Boolean(persisted.isMissedRetryRun);
  }

  const sec = el('section', 'sofos-screen sofos-results-screen');
  if (!summary) {
    const head = el('div', 'page-head');
    head.append(el('p', 'label', 'Latest session results'), el('h1', 'sofos-h1', 'Results'));
    sec.appendChild(head);
    const empty = el('section', 'panel sofos-empty-results');
    empty.dataset.tone = 'blue';
    const ctaRow = el('div', 'navrow actions');
    const quizBtn = el('button', 'primary sofos-btn sofos-btn-primary', 'Start Study Quiz');
    quizBtn.type = 'button';
    quizBtn.addEventListener('click', () => navigate('quiz-setup'));
    const examBtn = el('button', 'sofos-btn', 'Take Practice Exam');
    examBtn.type = 'button';
    examBtn.addEventListener('click', () => navigate('exam-setup'));
    ctaRow.append(quizBtn, examBtn);
    empty.append(el('h2', '', 'No completed session yet'), el('p', 'muted', 'Finish a Study Quiz, Practice Exam, or Adaptive session to view your score breakdown here.'), ctaRow);
    sec.appendChild(empty);
    container.appendChild(sec);
    return;
  }

  const pct = Math.round(summary.scoreBp / 100);
  const missedCount = Array.isArray(summary.missed) ? summary.missed.length : (Number(summary.missedCount) || 0);
  const hasMissedItems = Array.isArray(summary.missed) && summary.missed.length > 0;
  const correctCount = Math.max(0, summary.answered - missedCount);

  const head = el('div', 'page-head');
  const lbl = el('p', 'label', 'Latest session results');
  const tag = el('span', 'tag', missedOnlyRun ? 'Missed Retry' : 'Study Quiz');
  tag.dataset.tone = 'blue';
  lbl.appendChild(tag);
  head.append(lbl, el('h1', 'sofos-h1', 'Results'));
  sec.appendChild(head);

  const stats = el('div', 'stats');
  stats.appendChild(statTile('Score', `${pct}%`, `${summary.answered} of ${summary.total} answered`, pct === 100 ? 'perfect' : ''));
  stats.appendChild(statTile('Correct', correctCount, 'Full credit', 'correct-label'));
  stats.appendChild(statTile('Missed', missedCount, 'Needs review', missedCount > 0 ? 'incorrect-label' : ''));
  stats.appendChild(statTile('Total', summary.total, 'Questions in pool'));
  sec.appendChild(stats);

  if (missedOnlyRun) {
    sec.appendChild(el('p', 'muted', 'Missed-retry practice does not change your first-try stats.'));
  }

  // Retry figures, only when the session queued retries (scores above count first tries only).
  if (summary.retries > 0) {
    const extras = el('dl', 'ledger-figures metrics');
    extras.setAttribute('aria-label', 'Retries');
    extras.appendChild(figureItem(summary.retries === 1 ? 'Retry' : 'Retries', summary.retries));
    extras.appendChild(figureItem('Correct on retry', summary.recovered || 0));
    sec.appendChild(extras);
  }

  if (hasMissedItems) {
    const missedActions = el('div', 'navrow actions');
    const reviewBtn = el('button', 'primary sofos-btn sofos-btn-primary', `Review missed questions (${missedCount})`);
    reviewBtn.type = 'button';
    reviewBtn.addEventListener('click', () => navigate('missed-review'));
    const retryBtn = el('button', 'sofos-btn', `Retry missed only (${missedCount})`);
    retryBtn.type = 'button';
    retryBtn.addEventListener('click', () => startMissedRetry(summary));
    missedActions.append(reviewBtn, retryBtn);
    sec.appendChild(missedActions);
  }

  const actions = el('div', 'navrow actions');
  const homeBtn = el('button', hasMissedItems ? 'sofos-btn' : 'primary sofos-btn sofos-btn-primary', 'Return Home');
  homeBtn.type = 'button';
  homeBtn.addEventListener('click', () => navigate('home'));
  const againBtn = el('button', 'sofos-btn', 'New Quiz');
  againBtn.type = 'button';
  againBtn.addEventListener('click', () => navigate('quiz-setup'));
  actions.append(homeBtn, againBtn);
  sec.appendChild(actions);
  container.appendChild(sec);
}

const THEME_KNOB_SVG = '<svg class="ico-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg><svg class="ico-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/></svg>';

// Format the live subnote explaining the active Security+ exam version weights and scope.
function examVersionNoteText(version) {
  return normalizeExamVersion(version) === '701'
    ? 'SY0-701 weights (12/22/18/28/20%); includes SY0-701-only items and excludes SY0-801-only items (retires Jun 11, 2027).'
    : 'SY0-801 weights (16/24/19/27/14%) across all 27 objectives; excludes SY0-701-only items.';
}

// Build a unified Settings switch row (pill toggle) with consistent styling and optional knob SVG.
function buildSettingsSwitchRow(id, labelText, checked, onChange, extraClass = '', knobHtml = '') {
  const row = document.createElement('label');
  row.className = `settings-switch-row ${extraClass}`.trim();
  row.htmlFor = id;
  const textSpan = el('span', 'settings-switch-label', labelText);
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.id = id;
  input.className = 'sw-input';
  input.setAttribute('role', 'switch');
  input.checked = Boolean(checked);
  input.addEventListener('change', () => onChange(input.checked));
  const track = el('span', 'track-sw');
  track.setAttribute('aria-hidden', 'true');
  const knob = el('span', 'knob');
  if (knobHtml) knob.innerHTML = knobHtml;
  track.appendChild(knob);
  row.append(textSpan, input, track);
  return row;
}

// Build the SY0-801 / SY0-701 segmented Exam version control and live scope subnote.
function buildSettingsExamVersionRow(activeVersion) {
  const current = normalizeExamVersion(activeVersion);
  const frag = document.createDocumentFragment();
  const row = el('div', 'settings-seg-row');
  const label = el('span', 'settings-seg-label', 'Exam version');
  label.id = 'settings-exam-version-label';
  const seg = el('div', 'seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-labelledby', 'settings-exam-version-label');
  const note = el('p', 'muted settings-subnote', examVersionNoteText(current));
  note.id = 'settings-exam-version-note';

  for (const ver of ['801', '701']) {
    const isOn = ver === current;
    const btn = el('button', isOn ? 'active' : '', getExamLabel(ver));
    btn.type = 'button';
    btn.id = `settings-exam-${ver}`;
    btn.dataset.examVersion = ver;
    btn.setAttribute('aria-pressed', String(isOn));
    btn.addEventListener('click', () => {
      seg.querySelectorAll('button').forEach((b) => {
        const active = b.dataset.examVersion === ver;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      });
      const updated = saveSettings({ examVersion: ver });
      setState({ settings: updated });
      note.textContent = examVersionNoteText(ver);
      if (typeof globalThis.window?.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        globalThis.window.dispatchEvent(new CustomEvent('sofos:settings-updated', { detail: { examVersion: ver } }));
      }
    });
    seg.appendChild(btn);
  }
  row.append(label, seg);
  frag.append(row, note);
  return frag;
}

// Build the Preferences section inside Settings (Exam version, Theme, Pin question, Telemetry).
function buildSettingsPrefsGroup(settings, isDark) {
  const prefs = el('section', 'settings-group');
  prefs.setAttribute('aria-label', 'Preferences');
  prefs.append(
    el('p', 'label', 'Preferences'),
    buildSettingsExamVersionRow(settings.examVersion),
    buildSettingsSwitchRow(
      'settings-dark',
      'Theme',
      isDark,
      (on) => {
        const updated = saveSettings({ theme: on ? 'dark' : 'light' });
        setState({ settings: updated });
      },
      '',
      THEME_KNOB_SVG,
    ),
    buildSettingsSwitchRow(
      'settings-pin-question',
      'Pin question while scrolling',
      settings.pinQuestion,
      (on) => {
        const updated = saveSettings({ pinQuestion: on });
        applyPinQuestion(updated.pinQuestion);
        setState({ settings: updated });
      },
      'settings-pin-toggle',
    ),
    buildSettingsSwitchRow(
      'settings-telemetry',
      'Share anonymous aggregate question outcomes',
      settings.telemetryOptIn !== false,
      (on) => {
        const updated = saveSettings({ telemetryOptIn: on });
        setState({ settings: updated });
      },
      'sofos-toggle-row',
    ),
    el('p', 'muted settings-subnote', 'Anonymous first-try item counters only; zero personal data, cookies, user IDs, or IP logs.'),
  );
  return prefs;
}

// Build the Tools & Offline section inside Settings (Replay tutorial, Refresh app, Nickname).
function buildSettingsToolsGroup(settings, onClose) {
  const toolsGroup = el('section', 'settings-group');
  toolsGroup.setAttribute('aria-label', 'Tools and offline');
  toolsGroup.appendChild(el('p', 'label', 'Tools & Offline'));
  const grid = el('div', 'settings-btn-grid');
  const tourBtn = el('button', 'small', 'Replay tutorial');
  tourBtn.type = 'button';
  tourBtn.id = 'settings-replay-tour';
  tourBtn.addEventListener('click', () => { if (onClose) onClose(); navigate('tutorial'); });
  const refreshLink = document.createElement('a');
  refreshLink.id = 'refresh-app';
  refreshLink.className = 'settings-link-btn';
  refreshLink.href = './refresh.html';
  refreshLink.textContent = 'Refresh app';
  grid.append(tourBtn, refreshLink);

  const nickRow = el('div', 'settings-offline-row');
  const nickInput = document.createElement('input');
  nickInput.type = 'text';
  nickInput.id = 'settings-nickname';
  nickInput.maxLength = 40;
  nickInput.placeholder = 'Nickname (stored on this device)';
  nickInput.setAttribute('aria-label', 'Nickname');
  nickInput.value = settings.nickname || '';
  const saveNickBtn = el('button', 'small', 'Save');
  saveNickBtn.type = 'button';
  // Persist the trimmed nickname locally and update app state.
  const commitNickname = () => {
    const trimmed = nickInput.value.trim().slice(0, 40);
    nickInput.value = trimmed;
    const updated = saveSettings({ nickname: trimmed });
    setState({ settings: updated, nickname: trimmed });
    saveNickBtn.textContent = 'Saved';
    setTimeout(() => { saveNickBtn.textContent = 'Save'; }, 1500);
  };
  saveNickBtn.addEventListener('click', commitNickname);
  nickInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); commitNickname(); } });
  nickRow.append(nickInput, saveNickBtn);
  toolsGroup.append(grid, nickRow);
  return toolsGroup;
}

// Build the Local data danger zone inside Settings with two-click armed reset confirmation.
function buildSettingsDangerGroup() {
  const danger = el('section', 'settings-group settings-danger-zone');
  danger.setAttribute('aria-label', 'Local data');
  danger.appendChild(el('p', 'muted settings-danger-note', 'Progress, flags, and SRS history stay on this device.'));
  const resetBtn = el('button', 'small danger', 'Delete local data');
  resetBtn.type = 'button';
  resetBtn.id = 'dlg-reset';
  resetBtn.addEventListener('click', () => {
    if (resetBtn.dataset.armed === '1') {
      try {
        Object.keys(localStorage).filter((k) => k.startsWith('sofos:')).forEach((k) => localStorage.removeItem(k));
      } catch {
        // Ignore storage errors if unavailable.
      }
      location.reload();
      return;
    }
    resetBtn.dataset.armed = '1';
    resetBtn.textContent = 'Confirm delete';
    setTimeout(() => { resetBtn.dataset.armed = ''; resetBtn.textContent = 'Delete local data'; }, 4000);
  });
  danger.appendChild(resetBtn);
  return danger;
}

// Build the unified Kesseler-style Settings body (Preferences, Tools & Offline, Local data).
function buildSettingsBody(onClose = null) {
  const settings = getSettings();
  const isDark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
  const wrap = el('div', 'settings-modal');
  wrap.append(
    buildSettingsPrefsGroup(settings, isDark),
    buildSettingsToolsGroup(settings, onClose),
    buildSettingsDangerGroup(),
  );
  return wrap;
}

/**
 * Open the Kesseler-style hybrid Settings <dialog> modal with top-right Close button.
 */
export function openSettingsDialog() {
  const dlg = typeof document !== 'undefined' ? document.getElementById('dialog') : null;
  if (!dlg || typeof dlg.showModal !== 'function') {
    navigate('settings');
    return;
  }
  dlg.innerHTML = '';
  const head = el('div', 'step-head dialog-head');
  const title = el('h2', '', 'Settings');
  title.id = 'dialog-title';
  const closeBtn = el('button', 'small dialog-close', 'Close');
  closeBtn.type = 'button';
  closeBtn.id = 'close-dialog';
  closeBtn.addEventListener('click', () => dlg.close());
  head.append(title, closeBtn);
  dlg.append(head, buildSettingsBody(() => dlg.close()));
  if (!dlg.open) dlg.showModal();
}

/**
 * Render the Settings screen fallback (if #settings hash is visited directly).
 * @param {HTMLElement} container Root screen container.
 */
export function renderSettingsScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const sec = el('section', 'sofos-screen sofos-settings-screen');
  const head = el('div', 'page-head');
  head.append(el('p', 'label', 'Device Preferences'), el('h1', 'sofos-h1', 'Settings'));
  const card = el('section', 'panel');
  card.appendChild(buildSettingsBody());
  sec.append(head, card);
  container.appendChild(sec);
}
