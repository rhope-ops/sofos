/**
 * Core screens for Sofos: Welcome (tutorial), Home (readiness + domain
 * breakdown + mode launcher), Study Quiz (MC/PBQ + D17 progressive hints +
 * keyboard shortcuts + telemetry), Quiz Results, and Settings.
 */

import { state, setState } from './app-state.mjs';
import { getSettings, saveSettings, applyTheme } from './settings.mjs';
import { recordStat, saveSession, clearSession, exportAllState, importAllState } from './storage.mjs';
import { toggleFlag, isFlagged } from './flags.mjs';
import { navigate } from './nav.mjs';
import { downloadDiagnostics } from './diagnostics.mjs';
import { computeReadiness } from './readiness.mjs';
import { presentItem } from './presentation.mjs';
import { getCurrentQuizItem, advanceQuizHint, submitQuizAnswer, moveQuizIndex, finishQuizSession } from './session.mjs';
import { installStudyKeys } from './study-ui.mjs';
import { renderPbq } from './pbq.mjs';
import { renderExhibit } from './exhibit.mjs';
import { applyHardnessCard } from './hardness.mjs';
import { createTelemetrySession } from './telemetry.mjs';
import { el } from './setup-ui.mjs';

let activeKeyCleanup = null;
let activeQuizTelemetry = null;

// Clean up any registered study keyboard listeners.
function clearStudyKeys() {
  if (typeof activeKeyCleanup === 'function') {
    activeKeyCleanup();
    activeKeyCleanup = null;
  }
}

/**
 * Render the Welcome intro screen with optional nickname entry, CompTIA disclaimer,
 * and Start action leading into the 4-card interactive tutorial on first visit.
 * @param {HTMLElement} container Root screen container.
 */
export function renderWelcomeScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const settings = getSettings();
  const sec = el('section', 'sofos-screen sofos-welcome-screen');
  const card = el('div', 'sofos-card sofos-hero');
  card.appendChild(el('h1', 'sofos-h1', 'Sofos Security+ (SY0-801) Companion'));
  card.appendChild(el('p', 'sofos-lead', 'Original offline-capable Security+ practice questions, PBQs, exhibits, glossary, and 90-minute exam simulator.'));

  const field = el('label', 'field', 'Optional nickname (stored only on this device)');
  field.htmlFor = 'sofos-nickname';
  const input = document.createElement('input');
  input.id = 'sofos-nickname';
  input.type = 'text';
  input.maxLength = 32;
  input.placeholder = 'Optional nickname';
  input.value = settings.nickname || '';
  field.appendChild(input);
  card.appendChild(field);

  const actions = el('div', 'sofos-action-row');
  const startBtn = el('button', 'sofos-btn sofos-btn-primary', 'Start');
  startBtn.type = 'button';
  startBtn.addEventListener('click', () => {
    const nickname = input.value.trim();
    const updated = saveSettings({ nickname });
    setState({ settings: updated, nickname: updated.nickname });
    navigate(updated.tutorialSeen ? 'home' : 'tutorial');
  });
  actions.appendChild(startBtn);
  card.appendChild(actions);

  card.appendChild(el('p', 'sofos-footer-note', 'Sofos is not affiliated with or endorsed by CompTIA. No CompTIA logo is used. All questions are original practice items.'));
  sec.appendChild(card);
  container.appendChild(sec);
}

/**
 * Render the Home dashboard with domain-weighted readiness, domain breakdown,
 * mode launcher cards, and CompTIA non-affiliation notice.
 * @param {HTMLElement} container Root screen container.
 */
export function renderHomeScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const readiness = computeReadiness(state.stats || {}, state.manifest || {});
  const sec = el('section', 'sofos-screen sofos-home-screen');

  const hero = el('div', 'sofos-card sofos-hero');
  hero.appendChild(el('h1', 'sofos-h1', 'Sofos Security+ (SY0-801) Companion'));
  hero.appendChild(el('p', 'sofos-lead', `Readiness: ${readiness.score}% — ${readiness.label} (${readiness.totalAttempts} attempts)`));
  sec.appendChild(hero);

  const modes = [
    { id: 'quiz-setup', title: 'Study Quiz', desc: 'Domain/level filters, D17 hints, instant rationales.' },
    { id: 'exam-setup', title: '90-Min Exam', desc: '90 questions, 4–5 PBQs first, 90-minute timer.' },
    { id: 'adaptive-setup', title: 'Adaptive (Beta)', desc: '30–90 items, 100–900 practice estimate.' },
    { id: 'cards', title: 'Flashcards', desc: 'Auto-derived acronym, port, and metric drills.' },
    { id: 'glossary', title: 'Glossary', desc: 'Searchable D1–D5 terms and standalone acronyms.' },
    { id: 'scholar', title: 'Umbrella Scholar', desc: '6-part topic guides with diagrams and checks.' }
  ];
  const grid = el('div', 'sofos-card-grid');
  for (const m of modes) {
    const card = el('article', 'sofos-card');
    card.appendChild(el('h2', 'sofos-h2', m.title));
    card.appendChild(el('p', 'sofos-muted', m.desc));
    const btn = el('button', 'sofos-btn sofos-btn-primary', `Open ${m.title}`);
    btn.type = 'button';
    btn.addEventListener('click', () => navigate(m.id));
    card.appendChild(btn);
    grid.appendChild(card);
  }
  sec.appendChild(grid);

  const domBox = el('section', 'sofos-card');
  domBox.appendChild(el('h2', 'sofos-h2', 'Domain Readiness Breakdown'));
  const ul = el('ul', 'sofos-list');
  for (const d of readiness.domains) {
    const pct = Math.round(d.weight * 100);
    ul.appendChild(el('li', '', `${d.code} ${d.name} (${pct}%): ${d.accuracyPct}% (${d.attempts} attempts)`));
  }
  domBox.appendChild(ul);
  sec.appendChild(domBox);

  sec.appendChild(el('p', 'sofos-footer-note', 'Sofos is not affiliated with or endorsed by CompTIA. All questions are original practice items.'));
  container.appendChild(sec);
}

// Render MC options for Study Quiz with progressive hint elimination and rationale feedback.
function renderQuizMc(host, item, pres, hint, result, selectedSet, onPick) {
  const isMulti = item.format === 'choose-n';
  const eliminated = new Set(hint?.eliminatedIds || []);
  const keySet = new Set(Array.isArray(item.key) ? item.key.map(String) : [String(item.key || '')]);
  const list = el('div', 'sofos-options');

  pres.answers.forEach((ans, idx) => {
    const btn = el('button', 'sofos-option-btn');
    btn.type = 'button';
    btn.disabled = Boolean(result) || eliminated.has(ans.id);
    btn.classList.toggle('eliminated', eliminated.has(ans.id));
    btn.classList.toggle('selected', selectedSet.has(ans.id));
    btn.setAttribute('aria-pressed', String(selectedSet.has(ans.id)));
    if (result) {
      btn.classList.toggle('is-correct', keySet.has(ans.id));
      btn.classList.toggle('is-wrong', selectedSet.has(ans.id) && !keySet.has(ans.id));
    }
    btn.appendChild(el('span', 'sofos-opt-num', String(idx + 1)));
    btn.appendChild(el('span', 'sofos-opt-text', ans.text));
    if (result && ans.rationale) {
      btn.appendChild(el('div', 'sofos-rationale', ans.rationale));
    }
    btn.addEventListener('click', () => onPick(ans.id, isMulti));
    list.appendChild(btn);
  });
  host.appendChild(list);
}

// Render the Quiz action bar (Hint, Submit, Flag, Next/Finish).
function buildQuizControls(session, item, answered, callbacks) {
  const row = el('div', 'sofos-action-row');
  const hintStep = Number(session.hints[item.id]?.step) || 0;
  const hintBtn = el('button', 'sofos-btn', hintStep >= 4 ? 'Hint (4/4)' : `Hint (${hintStep}/4)`);
  hintBtn.type = 'button';
  hintBtn.disabled = answered || hintStep >= 4;
  hintBtn.addEventListener('click', callbacks.onHint);

  const submitBtn = el('button', 'sofos-btn sofos-btn-primary', 'Submit Answer');
  submitBtn.type = 'button';
  submitBtn.disabled = answered;
  submitBtn.addEventListener('click', callbacks.onSubmit);

  const flagBtn = el('button', 'sofos-btn', isFlagged(item.id) ? 'Flagged' : 'Flag');
  flagBtn.type = 'button';
  flagBtn.addEventListener('click', callbacks.onFlag);

  const isLast = session.index >= session.items.length - 1;
  const nextBtn = el('button', 'sofos-btn sofos-btn-primary', isLast ? 'Finish Quiz' : 'Next Question');
  nextBtn.type = 'button';
  nextBtn.disabled = !answered;
  nextBtn.addEventListener('click', callbacks.onNext);

  [hintBtn, submitBtn, flagBtn, nextBtn].forEach((b) => row.appendChild(b));
  return row;
}

// Build the Study Quiz question card (stem, exhibit, hardness, MC/PBQ body, hint, feedback).
function buildQuizCard(session, item, pres, selectedSet, settings, rerender) {
  const hint = session.hints[item.id] || null;
  const result = session.results[item.id] || null;
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';

  const card = el('article', 'sofos-card sofos-question-card');
  card.appendChild(el('p', 'sofos-stem', item.stem));
  if (item.exhibit) {
    const exWrap = el('div', 'sofos-exhibit-wrap');
    renderExhibit(exWrap, item.exhibit, { mode: 'quiz' });
    card.appendChild(exWrap);
  }
  applyHardnessCard(card, item, {
    mode: 'quiz',
    answered: Boolean(result),
    preference: settings.hardnessDisplay || 'after'
  });

  const body = el('div', 'sofos-answer-body');
  card.appendChild(body);
  let pbqCtrl = null;
  if (isPbq) {
    pbqCtrl = renderPbq(body, item, {
      initialResponse: session.responses[item.id],
      onChange: (resp) => {
        session.responses[item.id] = resp;
        saveSession(session);
      },
    });
    if (hint) { pbqCtrl.applyHint(hint); }
    if (result) { pbqCtrl.setDisabled(true); pbqCtrl.showFeedback(result); }
  } else {
    renderQuizMc(body, item, pres, hint, result, selectedSet, (cid, isMulti) => {
      if (isMulti) {
        if (selectedSet.has(cid)) { selectedSet.delete(cid); } else { selectedSet.add(cid); }
      } else {
        selectedSet.clear();
        selectedSet.add(cid);
      }
      session.responses[item.id] = isMulti ? Array.from(selectedSet) : Array.from(selectedSet)[0];
      rerender();
    });
  }

  if (hint) {
    card.appendChild(el('div', 'sofos-hint-box', `Hint ${hint.step}/4: ${hint.text}`));
  }
  if (result) {
    const label = result.correct ? 'Correct!' : (result.partial ? `Partial credit: ${Math.round(result.scoreBp / 100)}%` : 'Incorrect.');
    card.appendChild(el('div', result.correct ? 'sofos-feedback is-correct' : 'sofos-feedback is-wrong', label));
  }
  return { card, pbqCtrl };
}

// Create quiz submit, next, hint, and flag handlers for the active question.
function createQuizHandlers(session, item, pbqCtrl, selectedSet, rerender) {
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';

  // Submit the current answer, record stats/telemetry, and re-render feedback.
  const onSubmit = () => {
    if (session.results[item.id]) {
      return;
    }
    const resp = isPbq
      ? pbqCtrl.getResponse()
      : (item.format === 'choose-n' ? Array.from(selectedSet) : (Array.from(selectedSet)[0] ?? null));
    const res = submitQuizAnswer(session, item, resp);
    recordStat(item.id, { scoreBp: res.scoreBp, assisted: res.assisted, mode: 'quiz' });
    activeQuizTelemetry.record(item, res, { assisted: res.assisted, elapsedMs: res.elapsedMs });
    saveSession(session);
    rerender();
  };

  // Advance to the next question or finalize the quiz and flush telemetry.
  const onNext = () => {
    if (session.index >= session.items.length - 1) {
      const summary = finishQuizSession(session);
      activeQuizTelemetry.flush();
      activeQuizTelemetry = null;
      clearSession();
      setState({ session: { ...session, summary } });
      navigate('results');
      return;
    }
    moveQuizIndex(session, session.index + 1);
    saveSession(session);
    rerender();
  };

  // Advance progressive D17 hint step and re-render.
  const onHint = () => {
    advanceQuizHint(session, item);
    saveSession(session);
    rerender();
  };

  // Toggle question review flag and re-render.
  const onFlag = () => {
    toggleFlag(item.id);
    rerender();
  };

  return { onSubmit, onNext, onHint, onFlag };
}

/**
 * Render the active Study Quiz screen with MC/PBQ support, progressive D17
 * hints (no auto-timer), keyboard shortcuts, and end-of-session telemetry.
 * @param {HTMLElement} container Root screen container.
 */
export function renderQuizScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const session = state.session;
  const item = getCurrentQuizItem(session);
  if (!session || !item) {
    navigate('quiz-setup');
    return;
  }

  const settings = getSettings();
  if (!activeQuizTelemetry || activeQuizTelemetry.sessionId !== session.id) {
    activeQuizTelemetry = createTelemetrySession('quiz', {
      isOptedIn: () => getSettings().telemetryOptIn !== false,
    });
    activeQuizTelemetry.sessionId = session.id;
  }

  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';
  const pres = isPbq ? null : presentItem(item, `${session.id}-${item.id}`);
  const savedResp = session.responses[item.id];
  const selectedSet = new Set(Array.isArray(savedResp) ? savedResp : (savedResp ? [savedResp] : []));
  // Re-render current quiz screen state.
  const rerender = () => renderQuizScreen(container);

  const sec = el('section', 'sofos-screen sofos-quiz-screen');
  const head = el('div', 'sofos-row-between');
  head.appendChild(el('span', 'sofos-badge', `Question ${session.index + 1} of ${session.items.length}`));
  head.appendChild(el('span', 'sofos-badge', `D${item.domain} · ${item.objective || 'SY0-801'} · L${item.level || 2}`));
  sec.appendChild(head);

  const { card, pbqCtrl } = buildQuizCard(session, item, pres, selectedSet, settings, rerender);
  sec.appendChild(card);

  const handlers = createQuizHandlers(session, item, pbqCtrl, selectedSet, rerender);
  sec.appendChild(buildQuizControls(session, item, Boolean(session.results[item.id]), handlers));
  container.appendChild(sec);

  const hint = session.hints[item.id] || null;
  activeKeyCleanup = installStudyKeys(sec, {
    format: item.format,
    isAnswered: () => Boolean(session.results[item.id]),
    onSelectOption: (idx) => {
      const ans = pres?.answers?.[idx];
      if (ans && !hint?.eliminatedIds?.includes(ans.id)) {
        session.responses[item.id] = ans.id;
        rerender();
      }
    },
    onToggleOption: (idx) => {
      const ans = pres?.answers?.[idx];
      if (ans && !hint?.eliminatedIds?.includes(ans.id)) {
        if (selectedSet.has(ans.id)) { selectedSet.delete(ans.id); } else { selectedSet.add(ans.id); }
        session.responses[item.id] = Array.from(selectedSet);
        rerender();
      }
    },
    ...handlers
  });
}

/**
 * Render the Study Quiz Results summary screen.
 * @param {HTMLElement} container Root screen container.
 */
export function renderResultsScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const summary = state.session?.summary;
  if (!summary) {
    navigate('home');
    return;
  }

  const sec = el('section', 'sofos-screen sofos-results-screen');
  sec.appendChild(el('h1', 'sofos-h1', 'Quiz Results'));
  sec.appendChild(el('p', 'sofos-lead', `Score: ${Math.round(summary.scoreBp / 100)}% · ${summary.answered} / ${summary.total} answered`));

  if (summary.missed?.length) {
    sec.appendChild(el('h2', 'sofos-h2', `Review Missed Items (${summary.missed.length})`));
    const ul = el('ul', 'sofos-list');
    for (const m of summary.missed) {
      ul.appendChild(el('li', '', `${m.item.id} (D${m.item.domain}): ${m.item.stem.slice(0, 100)}`));
    }
    sec.appendChild(ul);
  }

  const actions = el('div', 'sofos-action-row');
  const homeBtn = el('button', 'sofos-btn sofos-btn-primary', 'Return Home');
  homeBtn.type = 'button';
  homeBtn.addEventListener('click', () => navigate('home'));
  const againBtn = el('button', 'sofos-btn', 'New Quiz');
  againBtn.type = 'button';
  againBtn.addEventListener('click', () => navigate('quiz-setup'));
  actions.appendChild(homeBtn);
  actions.appendChild(againBtn);
  sec.appendChild(actions);
  container.appendChild(sec);
}

// Build a labeled dropdown select control for Settings.
function buildSelectControl(labelText, values, current, onChange) {
  const wrap = el('label', 'sofos-select-label', `${labelText} `);
  const sel = document.createElement('select');
  sel.className = 'sofos-select';
  for (const val of values) {
    const opt = document.createElement('option');
    opt.value = val;
    opt.textContent = val;
    opt.selected = current === val;
    sel.appendChild(opt);
  }
  sel.addEventListener('change', () => onChange(sel.value));
  wrap.appendChild(sel);
  return wrap;
}

// Build diagnostics download and JSON progress export/import controls.
function buildProgressTransferRow() {
  const actions = el('div', 'sofos-action-row');
  const diagBtn = el('button', 'sofos-btn', 'Download Diagnostics');
  diagBtn.type = 'button';
  diagBtn.addEventListener('click', () => downloadDiagnostics());

  const exportBtn = el('button', 'sofos-btn', 'Export Progress JSON');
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

  const importLabel = el('label', 'sofos-select-label', 'Import Progress JSON');
  const importInput = document.createElement('input');
  importInput.type = 'file';
  importInput.accept = 'application/json';
  importInput.setAttribute('aria-label', 'Import Progress JSON');
  importInput.addEventListener('change', async () => {
    const file = importInput.files?.[0];
    if (!file) {
      return;
    }
    const payload = JSON.parse(await file.text());
    importAllState(payload, state.manifest);
    navigate('home');
  });
  importLabel.appendChild(importInput);

  actions.appendChild(diagBtn);
  actions.appendChild(exportBtn);
  actions.appendChild(importLabel);
  return actions;
}

/**
 * Render the Settings screen (theme, hardness display, telemetry opt-in,
 * state export/import, and diagnostics download).
 * @param {HTMLElement} container Root screen container.
 */
export function renderSettingsScreen(container) {
  clearStudyKeys();
  container.innerHTML = '';
  const settings = getSettings();
  const sec = el('section', 'sofos-screen sofos-settings-screen');
  sec.appendChild(el('h1', 'sofos-h1', 'Settings'));

  sec.appendChild(buildSelectControl('Theme', ['auto', 'light', 'dark'], settings.theme || 'auto', (val) => {
    saveSettings({ theme: val });
    applyTheme(val);
  }));
  sec.appendChild(buildSelectControl(
    'Hardness badge display',
    ['after', 'always', 'off'],
    settings.hardnessDisplay || 'after',
    (val) => saveSettings({ hardnessDisplay: val })
  ));

  const telLabel = el('label', 'sofos-toggle-row');
  const telCb = document.createElement('input');
  telCb.type = 'checkbox';
  telCb.checked = settings.telemetryOptIn !== false;
  telCb.addEventListener('change', () => saveSettings({ telemetryOptIn: telCb.checked }));
  telLabel.appendChild(telCb);
  telLabel.appendChild(el('span', '', 'Share anonymous aggregate question outcomes (zero PII, zero cookies)'));
  sec.appendChild(telLabel);

  sec.appendChild(buildProgressTransferRow());
  container.appendChild(sec);
}
