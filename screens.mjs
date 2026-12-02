/**
 * Core screens for Sofos: Welcome (intro), Home (readiness + domain
 * breakdown + mode launcher), Study Quiz (MC/PBQ + D17 progressive hints +
 * keyboard shortcuts + telemetry), Quiz Results, and Settings.
 */

import { state, setState } from './app-state.mjs';
import { loadAllBankShards, loadBankShard } from './data-load.mjs';
import { getSettings, saveSettings, applyTheme } from './settings.mjs';
import { recordStat, loadStats, saveSession, clearSession, saveLastResult, loadLastResult, exportAllState, importAllState, isCardSaved, toggleSavedCard } from './storage.mjs';
import { toggleFlag, isFlagged, getFlaggedIds, getFlagDetail, saveFlagDetail, clearFlagDetail } from './flags.mjs';
import { navigate, positionStudyQuestion } from './nav.mjs';
import { downloadDiagnostics } from './diagnostics.mjs';
import { computeReadiness, MIN_ATTEMPTS } from './readiness.mjs';
import { scoreTone, shine, objectiveBreakdown } from './analytics.mjs';
import { computeHint, buildQuizPool } from './engine.mjs';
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
} from './session.mjs';
import { installStudyKeys } from './study-ui.mjs';
import { renderPbq } from './pbq.mjs';
import { renderExhibit } from './exhibit.mjs';
import { applyHardnessCard } from './hardness.mjs';
import { createTelemetrySession } from './telemetry.mjs';
import { el, arrowButton, ARROW_BACK, ARROW_NEXT, confirmDialog } from './setup-ui.mjs';
import { loadHistory, recordRunHistory, buildHistoryTrendWidget } from './history.mjs';
import { buildExamCountdownWidget, buildObjectiveChecklistWidget } from './checklist.mjs';

// Hub figure tone for each scoreTone class (the tones the block-figures row understands).
const ACCURACY_TONES = { 'score-gold': 'gold', 'correct-label': 'good', 'incorrect-label': 'bad', muted: '' };
// Domain names the "Weak or new" line shows before it writes "and N more".
const NAMED_DOMAINS = 3;

let activeKeyCleanup = null;
let activeQuizTelemetry = null;

// Clean up any registered study keyboard listeners.
function clearStudyKeys() {
  if (typeof activeKeyCleanup === 'function') {
    activeKeyCleanup();
    activeKeyCleanup = null;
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

// Count Learning and Test items from manifest.items for the Home hub figures.
function countBankTotals(manifest) {
  let learning = 0;
  let test = 0;
  const items = manifest?.items || {};
  for (const meta of Object.values(items)) {
    if (meta?.bank === 'test') test += 1;
    else learning += 1;
  }
  return { learning, test };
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

// Pick the weakest attempted SY0-801 objective, or the first unattempted objective if none tried.
function pickWeakestObjective(stats, manifest) {
  const list = objectiveBreakdown(stats, manifest).filter((o) => o.learningItems > 0 || o.totalItems > 0);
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
    const domList = Array.isArray(domains) && domains.length ? domains.map(String) : ['1', '2', '3', '4', '5'];
    const shards = await Promise.all(domList.map((d) => loadBankShard('learning', d).catch(() => [])));
    const items = shards.flat();
    const config = {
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
    const session = createQuizSession(pool, config);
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
 * Score History trend widget, optional Exam Date countdown, and 27-Objective Checklist.
 * Stats are read from storage on every render, so answers given since boot show at once.
 * @param {HTMLElement} container Root screen container.
 */
export function renderHomeScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const stats = loadStats();
  setState({ stats });
  const readiness = computeReadiness(stats, state.manifest || {});
  const counts = countBankTotals(state.manifest);
  const nickname = state.nickname || getSettings().nickname || '';
  const hasOpenSession = Boolean(
    state.session && !state.session.summary && (state.session.items?.length || state.session.itemIds?.length),
  );
  const history = readiness.totalAttempts > 0;
  const flaggedCount = getFlaggedIds().length;
  const weakestObj = pickWeakestObjective(stats, state.manifest || {});
  const sec = el('section', 'sofos-screen sofos-home-screen');

  const head = el('div', 'page-head');
  head.appendChild(el('p', 'label', nickname ? `Welcome, ${nickname}` : 'Security+ · SY0-801'));
  head.appendChild(el('h1', 'sofos-h1', 'Stats'));
  sec.appendChild(head);

  if (hasOpenSession) {
    const resumePanel = el('section', 'panel resume-panel');
    resumePanel.dataset.tone = 'blue';
    const info = el('div', '');
    const totalPool = poolItems(state.session).length || state.session.itemIds?.length || 1;
    info.appendChild(el('h2', '', 'Continue your session'));
    info.appendChild(el('p', 'muted', `Question ${Math.min((state.session.index || 0) + 1, totalPool)} of ${totalPool} saved on this device.`));
    const resumeBtn = el('button', 'primary', 'Resume');
    resumeBtn.type = 'button';
    resumeBtn.id = 'resume';
    resumeBtn.addEventListener('click', () => navigate('quiz'));
    resumePanel.append(info, resumeBtn);
    sec.appendChild(resumePanel);
  }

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

  if (readiness.coverage?.readyBlockers?.length) {
    const covLine = el('p', 'readiness-coverage muted', readiness.coverage.readyBlockers[0]);
    facts.appendChild(covLine);
  }

  const nextLine = el('p', 'readiness-next');
  nextLine.appendChild(el('span', 'label', readiness.fallback ? 'Lowest' : 'Weak or new'));
  const shown = readiness.targets.slice(0, Math.max(NAMED_DOMAINS, readiness.targets.filter((d) => d.attempts > 0).length));
  const more = readiness.targets.length - shown.length;
  nextLine.append(` ${history
    ? `${shown.map((d) => d.name).join(', ')}${more > 0 ? ` and ${more} more` : ''}`
    : 'Take at least one quiz first'}`);
  if (!history || shown.length) facts.appendChild(nextLine);

  const hubActions = el('div', 'block-actions sofos-hub-actions');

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

  const modeBtn = arrowButton('primary', 'Mode');
  modeBtn.addEventListener('click', () => navigate('mode'));
  hubActions.appendChild(modeBtn);
  summaryPanel.appendChild(hubActions);
  sec.appendChild(summaryPanel);

  const domBox = el('section', 'panel unit-bars');
  domBox.dataset.tone = 'blue';
  const domHead = el('div', 'step-head');
  domHead.appendChild(el('span', 'num', 'SY0-801 Blueprint'));
  domHead.appendChild(el('h2', 'sofos-h2', 'Domain Readiness Breakdown'));
  domBox.appendChild(domHead);
  domBox.appendChild(el('p', 'label', 'All sessions on this device · tag = exam weight'));

  // One bar row per domain, as the reference unitBarsHtml: name, weight tag, accuracy bar, toned score, screen-reader line.
  const bars = el('div', 'bars');
  for (const d of readiness.domains) {
    const ratio = d.attempts > 0 ? d.scoreBp / 10000 : null;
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
    fill.style.width = `${ratio === null ? 0 : Math.min(100, Math.max(0, ratio * 100)).toFixed(1)}%`;
    track.appendChild(fill);
    const score = el('span', `mono ${d.attempts >= MIN_ATTEMPTS ? scoreTone(ratio) : 'muted'}`);
    score.setAttribute('aria-hidden', 'true');
    if (ratio === null) score.textContent = '—';
    else score.innerHTML = shine(`${d.accuracyPct}%`);
    const sr = el('span', 'sr-only', `${Math.round(d.weight * 100)}% of the exam. ${ratio === null
      ? 'Not attempted.'
      : `${d.accuracyPct}% accuracy over ${d.attempts} ${d.attempts === 1 ? 'answer' : 'answers'}; ${d.uniqueSeen} of ${d.totalItems} questions seen.`}`);
    row.append(nameWrap, tagWrap, track, score, sr);
    bars.appendChild(row);
  }
  domBox.appendChild(bars);
  sec.appendChild(domBox);

  // Mount persistent Score History trend widget (GAP-3).
  const historyWidget = buildHistoryTrendWidget(loadHistory());
  if (historyWidget) sec.appendChild(historyWidget);

  // Mount optional SY0-801 Exam Date Countdown and 27-Objective Checklist (F-15).
  sec.appendChild(buildExamCountdownWidget({ stats, manifest: state.manifest || {} }));
  sec.appendChild(buildObjectiveChecklistWidget({
    stats,
    manifest: state.manifest || {},
    onDrill: (obj) => launchQuickQuiz({
      domains: [obj.domain],
      objectives: [obj.code],
      poolSize: 10,
      source: 'checklist',
    }),
  }));

  container.appendChild(sec);
}

/**
 * Render the Mode selection screen matching ICF Companion's Mode Hub:
 * 3 clickable study tiles (Quiz, Flashcards, Glossary), then "Or"-separated
 * Scholar, Exam and Adaptive Exam entry cards.
 * @param {HTMLElement} container Root screen container.
 */
export function renderModeScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const sec = el('section', 'sofos-screen sofos-mode-screen');

  const head = el('div', 'page-head');
  head.appendChild(el('p', 'label', 'Choose How to Study'));
  head.appendChild(el('h1', 'sofos-h1', 'Mode'));
  sec.appendChild(head);

  const tiles = [
    { id: 'quiz-setup', key: 'quiz', title: 'Quiz', tone: 'blue', desc: 'Answer, score and retry.' },
    { id: 'cards', key: 'cards', title: 'Flashcards', tone: 'blue', desc: 'Terms and their definitions.' },
    { id: 'glossary', key: 'glossary', title: 'Glossary', tone: 'scholar', desc: 'Terms and their sources.' },
  ];
  const grid = el('div', 'type-grid');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Study type');
  for (const t of tiles) {
    const btn = el('button', 'card');
    btn.type = 'button';
    btn.dataset.tone = t.tone;
    btn.dataset.study = t.key;
    btn.appendChild(el('strong', '', t.title));
    btn.appendChild(el('span', '', t.desc));
    btn.addEventListener('click', () => navigate(t.id));
    grid.appendChild(btn);
  }
  sec.appendChild(grid);

  const entries = [
    { id: 'scholar', title: 'Scholar', tone: 'scholar', desc: 'Go deeper with interactive lessons.', cta: 'Open Scholar' },
    { id: 'cheatsheets', title: 'Cheat Sheets', tone: 'scholar', desc: 'Ports, crypto, controls, access models, formulas and CLI.', cta: 'Open Cheat Sheets' },
    { id: 'exam-setup', title: 'Exam', tone: 'violet', desc: 'Prove your mastery of the material.', cta: 'Take Exam' },
    { id: 'adaptive-setup', title: 'Adaptive Exam', tone: 'gold', desc: 'For the ultimate challenge.', cta: 'Take Adaptive Exam' },
  ];
  for (const entry of entries) {
    const divider = el('div', 'exam-divider');
    divider.setAttribute('aria-hidden', 'true');
    divider.appendChild(el('span', '', 'Or'));
    sec.appendChild(divider);
    const panel = el('section', 'card exam-entry');
    panel.dataset.tone = entry.tone;
    const textWrap = el('div', 'exam-entry-text');
    textWrap.appendChild(el('h2', '', entry.title));
    textWrap.appendChild(el('p', 'exam-entry-sub', entry.desc));
    const btn = arrowButton('primary', entry.cta);
    btn.dataset.tone = entry.tone;
    btn.addEventListener('click', () => navigate(entry.id));
    panel.append(textWrap, btn);
    sec.appendChild(panel);
  }

  container.appendChild(sec);
}

const ICON_STROKE = 'fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"';
const SAVE_SVG = `<svg class="flag-ico" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path class="flag-cloth" d="M3.5 3.5h10l3 3v10h-13Z" ${ICON_STROKE}/><path class="save-slot" d="M6.5 3.5v3.5h6V3.5M6.5 16.5v-4.5h7v4.5" ${ICON_STROKE}/></svg>`;
const FLAG_SVG = `<svg class="flag-ico" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path class="flag-cloth" d="M5 3.5 16 7.75 5 12Z" ${ICON_STROKE}/><path d="M5 2.5V17.5" ${ICON_STROKE}/></svg>`;

const ANSWER_MARKER_OK = '<svg class="answer-marker" data-marker="correct" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12l4 4L19 8"/></svg>';
const ANSWER_MARKER_BAD = '<svg class="answer-marker" data-marker="incorrect" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 7l10 10M17 7L7 17"/></svg>';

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

// Convert a quiz item into a Saved Cards flashcard { id, front, back, domain, objective }.
function itemToSavedCard(item) {
  const keySet = new Set(Array.isArray(item.key) ? item.key.map(String) : [String(item.key || '')]);
  let back = '';
  if (Array.isArray(item.answers) && item.answers.length) {
    const rights = item.answers.filter((a) => keySet.has(String(a.id)));
    back = rights.map((a) => (a.rationale ? `${a.text} — ${a.rationale}` : a.text)).join('\n\n');
  } else if (item.rationales && typeof item.rationales === 'object') {
    back = Object.values(item.rationales).join(' ');
  }
  return {
    id: item.id,
    front: item.stem,
    back: back || `Review objective ${item.objective || 'SY0-801'}.`,
    domain: item.domain,
    objective: item.objective || null,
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

// Return human-readable key terms for a question (filtering internal point IDs like T1.1-001.def).
function getVisibleKeyTerms(item) {
  const raw = computeHint(item, 1).terms || [];
  return raw.filter((t) => typeof t === 'string' && t.trim().length >= 2 && !/^(T\d+\.\d+|Objective\s)/i.test(t.trim()));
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
  saveBtn.setAttribute('aria-label', saved ? 'Remove from Saved Cards' : 'Save as flashcard');
  saveBtn.setAttribute('aria-pressed', String(saved));
  saveBtn.title = saved ? 'Remove from Saved Cards' : 'Save as flashcard';
  saveBtn.innerHTML = SAVE_SVG;
  saveBtn.addEventListener('click', () => {
    const nowSaved = toggleSavedCard(itemToSavedCard(item));
    saveBtn.setAttribute('aria-pressed', String(nowSaved));
    saveBtn.setAttribute('aria-label', nowSaved ? 'Remove from Saved Cards' : 'Save as flashcard');
    saveBtn.title = nowSaved ? 'Remove from Saved Cards' : 'Save as flashcard';
    showSaveToast(nowSaved ? 'Saved to Saved Cards' : 'Removed from Saved Cards');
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
      link.addEventListener('click', () => navigate('glossary', { query: term, returnTo: 'quiz' }));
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

// True when the active quiz session is a standalone "Retry missed only" practice run.
function isMissedRetrySession(session) {
  return Boolean(session?.config?.source === 'missed' || session?.config?.isMissedRetryRun);
}

// Build the quiz pool progress ledger bar (Pool, Cleared, Retries + square cells).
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
    const cls = ['cell'];
    if (queued.has(it.id)) cls.push('retry');
    else if (res) cls.push(res.correct ? 'ok' : 'miss');
    if (current && it.id === current.id) cls.push('now');
    cells.appendChild(el('span', cls.join(' ')));
  });
  panel.appendChild(cells);

  const legend = el('div', 'legend');
  legend.setAttribute('aria-hidden', 'true');
  legend.innerHTML = '<span><i class="ok"></i>Correct</span><span><i class="miss"></i>Missed</span><span><i class="retry"></i>Retry queued</span><span><i class="now"></i>Now</span>';
  panel.appendChild(legend);
  return panel;
}

// Render MC options for Study Quiz with fixed equal-height tiles, ICF SVG ✓/✕ markers, and full-width rationales.
export function renderQuizMc(host, item, pres, hint, result, selectedSet, onPick) {
  const isMulti = item.format === 'choose-n';
  const eliminated = new Set(hint?.eliminatedIds || []);
  const keySet = new Set(Array.isArray(item.key) ? item.key.map(String) : [String(item.key || '')]);
  const list = el('div', 'answers sofos-options');

  pres.answers.forEach((ans, idx) => {
    const letterChar = String.fromCharCode(65 + idx);
    const btn = el('button', 'item sofos-option-btn');
    btn.type = 'button';
    btn.disabled = Boolean(result) || eliminated.has(ans.id);
    btn.classList.toggle('eliminated', eliminated.has(ans.id));
    btn.classList.toggle('selected', selectedSet.has(ans.id) && !result);
    btn.classList.toggle('picked', selectedSet.has(ans.id) && !result);
    btn.setAttribute('aria-pressed', String(selectedSet.has(ans.id)));
    const isRight = Boolean(result) && keySet.has(ans.id);
    const isWrongPick = Boolean(result) && selectedSet.has(ans.id) && !isRight;
    if (result) {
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
    const back = el('span', result ? 'back sofos-rationale' : 'back pending sofos-rationale', ans.rationale || '\u00A0');
    if (!result) back.setAttribute('aria-hidden', 'true');
    btn.appendChild(back);
    btn.addEventListener('click', () => onPick(ans.id, isMulti));
    list.appendChild(btn);
  });
  host.appendChild(list);
}

// Render the Quiz bottom navigation row (← Back / Next →, or Submit Answer for multi/PBQ) and tool row (Hint / Show Answer).
function buildQuizControls(session, item, answered, callbacks) {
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
  const hintStep = Number(session.hints[attemptKey(item)]?.step) || 0;
  const hintLabel = hintStep === 0 ? 'Hint' : `Hint (${Math.min(3, hintStep)}/3)`;
  const hintBtn = el('button', 'small sofos-btn', hintLabel);
  hintBtn.type = 'button';
  hintBtn.disabled = answered || hintStep >= 3;
  hintBtn.addEventListener('click', callbacks.onHint);

  const revealBtn = el('button', 'small sofos-btn', 'Show Answer');
  revealBtn.type = 'button';
  revealBtn.disabled = answered;
  revealBtn.addEventListener('click', callbacks.onReveal);
  toolRow.append(hintBtn, revealBtn);

  frag.append(navRow, toolRow);
  return frag;
}

// Build the Study Quiz question sheet (question-focus header, stem, exhibit, hardness, MC/PBQ body, answer tools).
function buildQuizCard(session, item, pres, selectedSet, settings, callbacks, rerender) {
  const key = attemptKey(item);
  const hint = session.hints[key] || null;
  const result = session.results[key] || null;
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';
  const isMulti = item.format === 'choose-n';

  const card = el('article', 'panel q-sheet sofos-card sofos-question-card');
  const focusHead = el('section', 'question-focus');
  focusHead.setAttribute('aria-label', 'Current question');
  const heading = el('div', 'question-heading');
  const pool = poolItems(session);
  const number = isRetry(item) ? pool.findIndex((it) => it.id === item.id) + 1 : session.index + 1;
  const qnum = el('p', 'qnum', `#${number} `);
  qnum.appendChild(el('small', '', `of ${pool.length}${isRetry(item) ? ' · Retry' : ''}`));
  const unitLbl = el('span', 'unit-label', `D${item.domain} · ${item.objective || 'SY0-801'}`);
  heading.append(qnum, unitLbl);
  focusHead.appendChild(heading);

  const stemEl = el('h2', 'stem sofos-stem');
  stemEl.tabIndex = -1;
  const visibleTerms = getVisibleKeyTerms(item);
  const stemMatched = hint?.step >= 1
    ? appendHighlightedStem(stemEl, item.stem, visibleTerms)
    : ((stemEl.textContent = item.stem), false);
  focusHead.appendChild(stemEl);
  card.appendChild(focusHead);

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
      onChange: (resp) => {
        session.responses[key] = resp;
        saveSession(session);
      },
    });
    if (hint) { pbqCtrl.applyHint(hint); }
    if (result) { pbqCtrl.setDisabled(true); pbqCtrl.showFeedback(result); }
  } else {
    renderQuizMc(body, item, pres, hint, result, selectedSet, (cid, multi) => {
      if (result) return;
      if (multi) {
        if (selectedSet.has(cid)) { selectedSet.delete(cid); } else { selectedSet.add(cid); }
        session.responses[key] = Array.from(selectedSet);
        rerender();
      } else {
        selectedSet.clear();
        selectedSet.add(cid);
        session.responses[key] = cid;
        callbacks.onSubmit(cid);
      }
    });
  }

  if (hint && (isPbq || (!stemMatched && hint.step === 1 && visibleTerms.length))) {
    const hintText = isPbq ? hint.text : `Key terms: ${visibleTerms.join(', ')}`;
    card.appendChild(el('div', 'sofos-hint-box', hintText));
  }
  if (result) {
    const label = result.correct ? 'Correct!' : (result.partial ? `Partial credit: ${Math.round(result.scoreBp / 100)}%` : 'Incorrect.');
    if (isPbq || isMulti) {
      card.appendChild(el('div', result.correct ? 'sofos-feedback is-correct' : 'sofos-feedback is-wrong', label));
    } else {
      const sr = el('p', 'sr-only sofos-feedback', label);
      sr.setAttribute('role', 'status');
      card.appendChild(sr);
    }
    card.appendChild(buildAnswerToolsRow(item, rerender));
  }

  const previewOn = isHardnessPreviewEnabled();
  const hardnessPref = settings?.hardnessDisplay || 'after';
  const effectivePref = previewOn && hardnessPref === 'after' ? 'always' : hardnessPref;
  applyHardnessCard(card, resolveQuizHardnessItem(item, session.index), {
    mode: 'quiz',
    answered: Boolean(result),
    preference: effectivePref,
  });

  return { card, pbqCtrl };
}

// Create quiz submit, prev, next, hint, reveal, and flag handlers for the active question.
function createQuizHandlers(session, item, getPbqCtrl, selectedSet, rerender) {
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';
  const key = attemptKey(item);
  const retryAttempt = isRetry(item);
  const missedOnlyRun = isMissedRetrySession(session);
  const recordFirstTry = !retryAttempt && !missedOnlyRun;

  // Submit the current answer (or explicit single-tap choice), record first-try stats/telemetry, and queue retries on miss.
  const onSubmit = (explicitChoice = undefined) => {
    if (session.results[key]) return;
    if (explicitChoice && typeof explicitChoice === 'object' && 'preventDefault' in explicitChoice) {
      explicitChoice = undefined;
    }
    const pbqCtrl = getPbqCtrl();
    const resp = explicitChoice !== undefined
      ? explicitChoice
      : (isPbq
        ? pbqCtrl?.getResponse?.()
        : (item.format === 'choose-n' ? Array.from(selectedSet) : (Array.from(selectedSet)[0] ?? null)));
    const res = submitQuizAnswer(session, item, resp);
    if (recordFirstTry) {
      recordStat(item.id, { scoreBp: res.scoreBp, assisted: res.assisted, mode: 'quiz' });
      activeQuizTelemetry?.record?.(item, res, { assisted: res.assisted, elapsedMs: res.elapsedMs });
    }
    if (!res.correct) {
      queueRetry(session, item);
    }
    saveSession(session);
    rerender();
  };

  // Reveal the correct answer immediately (D17 step 4) and mark the item as assisted/missed.
  const onReveal = () => {
    if (session.results[key]) return;
    session.hints[key] = computeHint(item, 4);
    const res = submitQuizAnswer(session, item, null);
    res.revealed = true;
    if (recordFirstTry) {
      recordStat(item.id, { scoreBp: 0, assisted: true, mode: 'quiz' });
      activeQuizTelemetry?.record?.(item, res, { assisted: true, elapsedMs: res.elapsedMs });
    }
    queueRetry(session, item);
    saveSession(session);
    rerender();
  };

  // Move to the previous question in the pool.
  const onPrev = () => {
    if (session.index <= 0) return;
    moveQuizIndex(session, session.index - 1);
    saveSession(session);
    rerender();
  };

  // Advance to the next question or finalize the quiz and flush telemetry (non-missed-retry runs only).
  const onNext = () => {
    if (session.index >= session.items.length - 1) {
      const summary = finishQuizSession(session);
      if (!missedOnlyRun) {
        activeQuizTelemetry?.flush?.();
      }
      activeQuizTelemetry = null;
      clearSession();
      recordQuizRunHistory(session, summary, missedOnlyRun);
      saveLastResult({ kind: 'results', summary, isMissedRetryRun: missedOnlyRun, finishedAt: session.finishedAt || Date.now() });
      setState({ session: { ...session, summary }, lastSummary: summary });
      navigate('results');
      return;
    }
    moveQuizIndex(session, session.index + 1);
    saveSession(session);
    rerender();
  };

  // Advance progressive D17 hint step (1..3) and re-render.
  const onHint = () => {
    const prev = Number(session.hints[key]?.step) || 0;
    if (prev >= 3) return;
    advanceQuizHint(session, item);
    saveSession(session);
    rerender();
  };

  // Toggle question review flag and re-render.
  const onFlag = () => {
    toggleFlag(item.id);
    rerender();
  };

  return { onSubmit, onReveal, onPrev, onNext, onHint, onFlag };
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

/**
 * Render the active Study Quiz screen with top bar, pool ledger, question sheet,
 * progressive D17 hints (no auto-timer), keyboard shortcuts, and telemetry.
 * @param {HTMLElement} container Root screen container.
 */
export function renderQuizScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const session = state.session;
  if (!session || (!session.items?.length && !session.itemIds?.length)) {
    navigate('quiz-setup');
    return;
  }
  if (!session.items?.length && session.itemIds?.length) {
    container.appendChild(el('p', 'muted', 'Restoring study session…'));
    hydrateQuizSession(session).then((hydrated) => {
      if (state.screen === 'quiz' && hydrated?.items?.length) {
        renderQuizScreen(container);
      } else if (state.screen === 'quiz') {
        navigate('quiz-setup');
      }
    });
    return;
  }
  const item = getCurrentQuizItem(session);
  if (!item) {
    navigate('quiz-setup');
    return;
  }

  const settings = getSettings();
  const missedOnlyRun = isMissedRetrySession(session);
  if (!missedOnlyRun && (!activeQuizTelemetry || activeQuizTelemetry.sessionId !== session.id)) {
    activeQuizTelemetry = createTelemetrySession('quiz', {
      isOptedIn: () => getSettings().telemetryOptIn !== false,
    });
    activeQuizTelemetry.sessionId = session.id;
  }

  const key = attemptKey(item);
  const retryAttempt = isRetry(item);
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';
  const pres = isPbq ? null : presentItem(item, `${session.id}-${item.id}`);
  const savedResp = session.responses[key];
  const selectedSet = new Set(Array.isArray(savedResp) ? savedResp : (savedResp ? [savedResp] : []));
  const rerender = () => renderQuizScreen(container);

  const sec = el('section', 'sofos-screen sofos-quiz-screen');
  const pool = poolItems(session);
  sec.appendChild(el('h1', 'sr-only', `Question ${session.index + 1} of ${pool.length}`));

  const topBar = el('div', 'study-top');
  const endBtn = el('button', 'small study-end', 'End Session');
  endBtn.type = 'button';
  endBtn.addEventListener('click', () => {
    const end = () => {
      const summary = finishQuizSession(session);
      if (!missedOnlyRun) {
        activeQuizTelemetry?.flush?.();
      }
      activeQuizTelemetry = null;
      clearSession();
      recordQuizRunHistory(session, summary, missedOnlyRun);
      saveLastResult({ kind: 'results', summary, isMissedRetryRun: missedOnlyRun, finishedAt: session.finishedAt || Date.now() });
      setState({ session: { ...session, summary }, lastSummary: summary });
      navigate('results');
    };
    // Ask first when pool questions or queued retries remain; with none left, end at once.
    const poolLeft = poolItems(session).filter((it) => !session.results?.[it.id]).length;
    const retriesLeft = pendingRetries(session);
    if (poolLeft + retriesLeft > 0) {
      const parts = [];
      if (poolLeft > 0) parts.push(`${poolLeft} ${poolLeft === 1 ? 'question is' : 'questions are'} not answered yet`);
      if (retriesLeft > 0) parts.push(`${retriesLeft} ${retriesLeft === 1 ? 'retry is' : 'retries are'} pending`);
      confirmDialog({
        title: 'End session',
        text: `${parts.join(' and ')}. Your first-try answers so far count in Results.`,
        action: 'End session',
        onConfirm: end,
      });
    } else end();
  });
  const tryLabel = retryAttempt ? `Retry ${item.retry}` : (missedOnlyRun ? 'Missed Retry' : '1st Try');
  const tryTag = el('span', 'tag', tryLabel);
  const metaWrap = el('div', 'meta');
  if (isPbq || item.format === 'choose-n') {
    const modeTag = el('span', 'tag', isPbq ? `PBQ · ${item.format}` : `Choose ${item.n || 2}`);
    modeTag.dataset.tone = isPbq ? 'gold' : 'blue';
    metaWrap.appendChild(modeTag);
  }
  topBar.append(endBtn, tryTag, metaWrap);
  sec.appendChild(topBar);

  sec.appendChild(buildQuizLedger(session));

  let pbqCtrlRef = null;
  const handlers = createQuizHandlers(session, item, () => pbqCtrlRef, selectedSet, rerender);
  const { card, pbqCtrl } = buildQuizCard(session, item, pres, selectedSet, settings, handlers, rerender);
  pbqCtrlRef = pbqCtrl;
  sec.appendChild(card);

  sec.appendChild(buildQuizControls(session, item, Boolean(session.results[key]), handlers));
  container.appendChild(sec);
  positionQuizViewport(sec, session);
  const hint = session.hints[key] || null;
  activeKeyCleanup = installStudyKeys(sec, {
    format: item.format,
    isAnswered: () => Boolean(session.results[key]),
    onSelectOption: (idx) => {
      const ans = pres?.answers?.[idx];
      if (ans && !hint?.eliminatedIds?.includes(ans.id) && !session.results[key]) {
        selectedSet.clear();
        selectedSet.add(ans.id);
        session.responses[key] = ans.id;
        handlers.onSubmit(ans.id);
      }
    },
    onToggleOption: (idx) => {
      const ans = pres?.answers?.[idx];
      if (ans && !hint?.eliminatedIds?.includes(ans.id) && !session.results[key]) {
        if (selectedSet.has(ans.id)) { selectedSet.delete(ans.id); } else { selectedSet.add(ans.id); }
        session.responses[key] = Array.from(selectedSet);
        rerender();
      }
    },
    ...handlers
  });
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
    empty.appendChild(el('h2', '', 'No completed session yet'));
    empty.appendChild(el('p', 'muted', 'Finish a Study Quiz, Practice Exam, or Adaptive session to view your score breakdown here.'));
    const ctaRow = el('div', 'navrow actions');
    const quizBtn = el('button', 'primary sofos-btn sofos-btn-primary', 'Start Study Quiz');
    quizBtn.type = 'button';
    quizBtn.addEventListener('click', () => navigate('quiz-setup'));
    const examBtn = el('button', 'sofos-btn', 'Take Practice Exam');
    examBtn.type = 'button';
    examBtn.addEventListener('click', () => navigate('exam-setup'));
    ctaRow.append(quizBtn, examBtn);
    empty.appendChild(ctaRow);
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
    const missedActions = el('div', 'actions');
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
  const homeBtn = el('button', 'primary sofos-btn sofos-btn-primary', 'Return Home');
  homeBtn.type = 'button';
  homeBtn.addEventListener('click', () => navigate('home'));
  const againBtn = el('button', 'sofos-btn', 'New Quiz');
  againBtn.type = 'button';
  againBtn.addEventListener('click', () => navigate('quiz-setup'));
  actions.append(homeBtn, againBtn);
  sec.appendChild(actions);
  container.appendChild(sec);
}

// Build a labeled dropdown select control wrapped in .selwrap for Settings.
function buildSelectControl(labelText, values, current, onChange) {
  const wrap = el('label', 'field sofos-select-label', `${labelText}`);
  const selWrap = el('span', 'selwrap');
  const sel = document.createElement('select');
  sel.className = 'sofos-select';
  for (const entry of values) {
    const val = typeof entry === 'object' ? entry.value : entry;
    const text = typeof entry === 'object' ? entry.label : entry;
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = text;
    opt.selected = current === val;
    sel.appendChild(opt);
  }
  sel.addEventListener('change', () => onChange(sel.value));
  selWrap.appendChild(sel);
  wrap.appendChild(selWrap);
  return wrap;
}

// Build diagnostics download and JSON progress export/import controls.
function buildProgressTransferRow() {
  const box = el('div', 'stack');
  const actions = el('div', 'actions sofos-action-row');
  const diagBtn = el('button', 'small sofos-btn', 'Download Diagnostics');
  diagBtn.type = 'button';
  diagBtn.addEventListener('click', () => downloadDiagnostics());

  const exportBtn = el('button', 'small sofos-btn', 'Export Progress JSON');
  exportBtn.type = 'button';
  exportBtn.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(exportAllState(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sofos-progress.json';
    a.click();
    URL.revokeObjectURL(url);
  });
  actions.append(diagBtn, exportBtn);

  const importLabel = el('label', 'field sofos-select-label', 'Import Progress JSON');
  const importInput = document.createElement('input');
  importInput.type = 'file';
  importInput.accept = 'application/json';
  importInput.setAttribute('aria-label', 'Import Progress JSON');
  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      const payload = JSON.parse(await file.text());
      confirmDialog({
        label: 'Overwrite local progress',
        title: 'Import progress file',
        text: 'This replaces your current study progress, history, flags, and settings on this device.',
        action: 'Import progress',
        onConfirm: () => {
          const res = importAllState(payload, state.manifest);
          if (res?.ok !== false) {
            const nextSettings = getSettings();
            applyTheme(nextSettings.theme);
            setState({ settings: nextSettings, stats: loadStats() });
            navigate('home');
          } else {
            showSaveToast(res?.error || 'Invalid progress file');
          }
        },
      });
    } catch {
      showSaveToast('Could not read progress JSON');
    } finally {
      importInput.value = '';
    }
  });
  importLabel.appendChild(importInput);

  box.append(actions, importLabel);
  return box;
}

/**
 * Render the Settings screen (theme, hardness display, telemetry opt-in,
 * state export/import, and diagnostics download) in clean ICF panels.
 * @param {HTMLElement} container Root screen container.
 */
export function renderSettingsScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const settings = getSettings();
  const sec = el('section', 'sofos-screen sofos-settings-screen');

  const head = el('div', 'page-head');
  head.appendChild(el('p', 'label', 'Device Preferences'));
  head.appendChild(el('h1', 'sofos-h1', 'Settings'));
  sec.appendChild(head);

  const displayPanel = el('section', 'panel');
  displayPanel.dataset.tone = 'blue';
  displayPanel.appendChild(el('h2', '', 'Display & Study'));

  const isDark = document.documentElement.dataset.theme === 'dark';
  const themeToggle = document.createElement('label');
  themeToggle.className = 'menu-toggle settings-theme-toggle';
  themeToggle.htmlFor = 'settings-screen-dark';
  themeToggle.innerHTML = '<span>Theme<span class="sr-only">: dark</span></span><input type="checkbox" id="settings-screen-dark" role="switch" class="sw-input"><span class="track-sw" aria-hidden="true"><span class="knob"><svg class="ico-sun" viewBox="0 0 16 16"><circle cx="8" cy="8" r="3"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M3 13l1.4-1.4M11.6 4.4L13 3"/></svg><svg class="ico-moon" viewBox="0 0 16 16"><path d="M13 9.5A5.5 5.5 0 1 1 6.5 3a4.5 4.5 0 0 0 6.5 6.5z"/></svg></span></span>';
  const themeInput = themeToggle.querySelector('#settings-screen-dark');
  themeInput.checked = isDark;
  themeInput.addEventListener('change', () => {
    const nextTheme = themeInput.checked ? 'dark' : 'light';
    saveSettings({ theme: nextTheme });
    applyTheme(nextTheme);
  });
  displayPanel.appendChild(themeToggle);

  const hardnessSelect = buildSelectControl(
    'Hard-question indicator (Study Quiz)',
    [
      { value: 'after', label: 'After answering (default)' },
      { value: 'always', label: 'Always in Study Quiz' },
      { value: 'off', label: 'Off' },
    ],
    settings.hardnessDisplay || 'after',
    (val) => {
      const updated = saveSettings({ hardnessDisplay: val });
      setState({ settings: updated });
    },
  );
  hardnessSelect.querySelector('select').id = 'settings-hardness-display';
  displayPanel.appendChild(hardnessSelect);
  sec.appendChild(displayPanel);

  const privacyPanel = el('section', 'panel');
  privacyPanel.dataset.tone = 'scholar';
  privacyPanel.appendChild(el('h2', '', 'Privacy & Telemetry'));
  const telLabel = el('label', 'card row sofos-toggle-row');
  const telCb = document.createElement('input');
  telCb.type = 'checkbox';
  telCb.checked = settings.telemetryOptIn !== false;
  telCb.addEventListener('change', () => {
    const updated = saveSettings({ telemetryOptIn: telCb.checked });
    setState({ settings: updated });
  });
  telLabel.append(telCb, el('span', '', 'Share anonymous aggregate question outcomes'));
  const telNote = el(
    'p',
    'muted',
    'When enabled, Sofos sends anonymous first-try item counters (item ID, mode, score, option or part mask, coarse time bucket, and UTC day) at session end. Zero personal data, cookies, user IDs, or IP logs.'
  );
  privacyPanel.append(telLabel, telNote);
  sec.appendChild(privacyPanel);

  const dataPanel = el('section', 'panel');
  dataPanel.appendChild(el('h2', '', 'Progress & Diagnostics'));
  dataPanel.appendChild(buildProgressTransferRow());
  sec.appendChild(dataPanel);

  container.appendChild(sec);
}
