/**
 * Shared UI helpers for Sofos 90-minute Exam and Adaptive CAT modes.
 * Provides countdown timer formatting/ticker (with Pause support), collapsible
 * question navigator grid, MC option strikethrough, run-scoped collapsible
 * scratchpad, Practice Exam pause overlay, and Exam/Adaptive keyboard shortcuts.
 */

import { el } from './setup-ui.mjs';
import { presentItem } from './presentation.mjs';
import { renderPbq } from './pbq.mjs';
import { renderExhibit } from './exhibit.mjs';
import { applyHardnessCard } from './hardness.mjs';
import { classifyExamResponse, pauseExam, resumeExam, remainingExamMs } from './exam.mjs';
import { saveExam } from './storage.mjs';

let activeExamRef = null;
let lastExamStrikeSeed = null;
const examStruckSet = new Set();
const scratchpadState = { runId: null, text: '', open: false };
let activeExamKeyCleanup = null;

/** Clear in-memory Exam/Adaptive option strikethrough state (run-scoped). */
export function clearExamStrikethrough() {
  lastExamStrikeSeed = null;
  examStruckSet.clear();
}

/** Reset the in-memory run-scoped scratchpad state. */
export function resetScratchpad(runId = null) {
  scratchpadState.runId = runId;
  scratchpadState.text = '';
  scratchpadState.open = false;
}

/** Return current run-scoped scratchpad text for `runId` (empty string if different run). */
export function getScratchpadText(runId = scratchpadState.runId) {
  return scratchpadState.runId === runId ? scratchpadState.text : '';
}

/** Set run-scoped scratchpad text for `runId` in memory (never persisted to localStorage). */
export function setScratchpadText(runId, text) {
  if (scratchpadState.runId !== runId) {
    resetScratchpad(runId);
  }
  scratchpadState.text = String(text || '');
}

// Derive a stable run ID from a question seed like "exam-1700000000000-T10001".
function deriveRunId(seed, itemId) {
  const s = String(seed || '');
  const id = String(itemId || '');
  if (s && id && s.endsWith(`-${id}`)) {
    return s.slice(0, -(id.length + 1));
  }
  const dash = s.lastIndexOf('-');
  return dash > 0 ? s.slice(0, dash) : (s || 'default-run');
}

// Return true when the active DOM element is an editable text input control.
function isTypingElement(node) {
  if (!node || !node.tagName) return false;
  const tag = node.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(node.isContentEditable);
}

// Format remaining milliseconds as MM:SS for the countdown timer display.
export function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Start a 1-second interval countdown timer updating timerEl and invoking
 * onExpire once remaining time reaches zero. Freezes cleanly while paused.
 * @param {HTMLElement} timerEl Target timer display element.
 * @param {function(): number} getRemainingMs Callback returning remaining ms.
 * @param {function(): void} onExpire Callback fired on expiration.
 * @param {object} opts Optional `{ isPaused }`.
 * @returns {function(): void} Stop/cleanup function.
 */
export function startCountdown(timerEl, getRemainingMs, onExpire, opts = {}) {
  let expired = false;

  // Update timer text and check for expiration unless paused.
  function tick() {
    const paused = Boolean(
      (typeof opts.isPaused === 'function' && opts.isPaused())
      || (activeExamRef && !activeExamRef.finished && activeExamRef.isPaused),
    );
    const rem = getRemainingMs();
    timerEl.textContent = formatCountdown(rem);
    timerEl.classList.toggle('is-paused', paused);
    const low = !paused && rem <= 5 * 60 * 1000;
    timerEl.classList.toggle('sofos-timer-low', low);
    timerEl.classList.toggle('low', low);
    if (paused) {
      return;
    }
    if (rem <= 0 && !expired) {
      expired = true;
      clearInterval(handle);
      if (typeof onExpire === 'function') {
        onExpire();
      }
    }
  }

  tick();
  const handle = setInterval(tick, 1000);
  return () => clearInterval(handle);
}

/**
 * Render the free-navigation question strip for Exam mode showing current,
 * answered, partial (E6), and flagged states across all 90 questions inside a
 * collapsible details box on mobile viewports.
 * @param {object} exam Active exam session.
 * @param {function(number): void} onJump Callback invoked with chosen index.
 * @returns {HTMLElement} Navigator panel element.
 */
export function buildExamNavigator(exam, onJump) {
  activeExamRef = exam || null;
  const panel = el('section', 'panel ledger exam-ledger');
  panel.dataset.tone = 'violet';
  panel.setAttribute('aria-label', 'Question navigator');

  const total = exam.items.length;
  let answered = 0;
  let partial = 0;
  let flagged = 0;
  const statuses = exam.items.map((item) => {
    const st = classifyExamResponse(item, exam.responses[item.id]);
    if (st === 'answered') {
      answered += 1;
    } else if (st === 'partial') {
      answered += 1;
      partial += 1;
    }
    if (exam.flagged[item.id]) flagged += 1;
    return st;
  });
  const blank = total - answered;

  const figs = el('dl', 'track-row ledger-figures');
  const figRows = [['Answered', `${answered}/${total}`], ['Blank', blank], ['Flagged', flagged]];
  if (partial > 0) figRows.splice(1, 0, ['In part', partial]);
  for (const [label, val] of figRows) {
    const cell = document.createElement('div');
    cell.append(el('dt', '', label), el('dd', '', String(val)));
    figs.appendChild(cell);
  }
  panel.appendChild(figs);

  const timeBar = el('div', 'exam-time');
  timeBar.setAttribute('aria-hidden', 'true');
  const fill = document.createElement('i');
  fill.style.width = `${total > 0 ? Math.round((answered / total) * 100) : 0}%`;
  timeBar.appendChild(fill);
  panel.appendChild(timeBar);

  const details = document.createElement('details');
  details.className = 'exam-nav-box';
  const isWide = typeof window !== 'undefined' && window.innerWidth > 640;
  if (isWide) details.open = true;
  details.appendChild(el('summary', '', `Questions (${answered}/${total} answered)`));

  const nav = el('nav', 'exam-nav sofos-exam-nav');
  nav.setAttribute('aria-label', 'Exam question navigator');
  exam.items.forEach((item, idx) => {
    const btn = el('button', 'exam-cell sofos-nav-dot', String(idx + 1));
    btn.type = 'button';
    const st = statuses[idx];
    const isFlagged = Boolean(exam.flagged[item.id]);
    if (idx === exam.index) {
      btn.classList.add('current', 'now');
      btn.setAttribute('aria-current', 'step');
    }
    if (st === 'answered') btn.classList.add('answered');
    else if (st === 'partial') btn.classList.add('partial');
    if (isFlagged) btn.classList.add('flagged');
    const stateDesc = st === 'answered' ? 'answered' : (st === 'partial' ? 'answered in part' : 'blank');
    btn.setAttribute('aria-label', `Question ${idx + 1}, ${stateDesc}${isFlagged ? ', flagged' : ''}`);
    btn.addEventListener('click', () => onJump(idx));
    nav.appendChild(btn);
  });
  details.appendChild(nav);

  const legend = el('div', 'legend');
  legend.setAttribute('aria-hidden', 'true');
  legend.innerHTML = '<span><i class="answered"></i>Answered</span><span><i class="partial"></i>In part</span><span><i class="blank"></i>Blank</span><span><i class="flagged"></i>Flagged</span><span><i class="now"></i>Current</span>';
  details.appendChild(legend);

  panel.appendChild(details);
  return panel;
}

const EXAM_FLAG_SVG = '<svg class="flag-ico" width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path class="flag-cloth" d="M5 3.5 16 7.75 5 12Z" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 2.5V17.5" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Render shuffled single or choose-n options for Exam or Adaptive mode with right-click & button strikethrough.
function renderExamMc(host, item, pres, initialResp, onChange, seed) {
  const strikeSeed = String(seed || item.id || '');
  if (strikeSeed !== lastExamStrikeSeed) {
    examStruckSet.clear();
    lastExamStrikeSeed = strikeSeed;
  }

  const isMulti = item.format === 'choose-n';
  const selected = new Set(Array.isArray(initialResp) ? initialResp : (initialResp ? [initialResp] : []));
  const list = el('div', 'answers sofos-options');

  pres.answers.forEach((ans, idx) => {
    const letter = String.fromCharCode(65 + idx);
    const isPicked = selected.has(ans.id);
    const row = el('div', 'option-row');
    const btn = el('button', 'item sofos-option-btn');
    btn.type = 'button';
    btn.dataset.canonicalId = ans.id;
    btn.dataset.examAnswer = '';
    btn.classList.toggle('selected', isPicked);
    btn.classList.toggle('picked', isPicked);
    btn.setAttribute('aria-pressed', String(isPicked));
    btn.appendChild(el('span', 'letter sofos-opt-num', letter));
    btn.appendChild(el('span', 'answer-text sofos-opt-text', ans.text));
    const fb = el('span', 'feedback-label', 'Your answer');
    if (!isPicked) fb.setAttribute('aria-hidden', 'true');
    btn.appendChild(fb);

    const strikeBtn = el('button', 'option-strike-btn', '✕');
    strikeBtn.type = 'button';
    strikeBtn.title = `Cross out option ${letter} (or right-click)`;
    strikeBtn.setAttribute('aria-label', `Cross out option ${letter}`);

    // Sync `.is-struck` visual state and strike button `aria-pressed`.
    const syncStrike = () => {
      const struck = examStruckSet.has(ans.id);
      btn.classList.toggle('is-struck', struck);
      strikeBtn.classList.toggle('is-active', struck);
      strikeBtn.setAttribute('aria-pressed', String(struck));
    };

    // Toggle distractor strikethrough without affecting answer selection.
    const onToggleStrike = (evt) => {
      evt?.preventDefault?.();
      evt?.stopPropagation?.();
      if (examStruckSet.has(ans.id)) {
        examStruckSet.delete(ans.id);
      } else {
        examStruckSet.add(ans.id);
      }
      syncStrike();
    };

    syncStrike();
    btn.addEventListener('contextmenu', onToggleStrike);
    strikeBtn.addEventListener('click', onToggleStrike);

    btn.addEventListener('click', () => {
      if (isMulti) {
        if (selected.has(ans.id)) selected.delete(ans.id);
        else selected.add(ans.id);
        const nowOn = selected.has(ans.id);
        btn.classList.toggle('selected', nowOn);
        btn.classList.toggle('picked', nowOn);
        btn.setAttribute('aria-pressed', String(nowOn));
        if (nowOn) fb.removeAttribute('aria-hidden');
        else fb.setAttribute('aria-hidden', 'true');
        onChange(Array.from(selected));
      } else {
        selected.clear();
        selected.add(ans.id);
        list.querySelectorAll('.sofos-option-btn').forEach((b) => {
          b.classList.remove('selected', 'picked');
          b.setAttribute('aria-pressed', 'false');
          const fl = b.querySelector('.feedback-label');
          if (fl) fl.setAttribute('aria-hidden', 'true');
        });
        btn.classList.add('selected', 'picked');
        btn.setAttribute('aria-pressed', 'true');
        fb.removeAttribute('aria-hidden');
        onChange(ans.id);
      }
    });

    row.append(btn, strikeBtn);
    list.appendChild(row);
  });

  host.appendChild(list);
  return {
    getResponse: () => (isMulti ? Array.from(selected) : (Array.from(selected)[0] ?? null)),
    destroy: () => {}
  };
}

/**
 * Build a collapsible, run-scoped Scratchpad toggle button and drawer panel
 * for Exam and Adaptive modes (in-memory only, cleared automatically on new runs).
 * @param {string} runId Unique run identifier.
 * @returns {{ toggleBtn: HTMLButtonElement, drawer: HTMLElement, toggle: function(): boolean, isOpen: function(): boolean }}
 */
export function buildScratchpadPanel(runId) {
  const cleanRunId = String(runId || 'default-run');
  if (scratchpadState.runId !== cleanRunId) {
    resetScratchpad(cleanRunId);
  }

  const drawerId = `exam-scratchpad-${cleanRunId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const toggleBtn = el('button', 'small sofos-btn exam-scratchpad-toggle', 'Scratchpad');
  toggleBtn.type = 'button';
  toggleBtn.setAttribute('aria-controls', drawerId);
  toggleBtn.setAttribute('aria-expanded', String(Boolean(scratchpadState.open)));
  toggleBtn.title = 'Toggle scratchpad (S)';

  const drawer = el('section', 'exam-scratchpad');
  drawer.id = drawerId;
  drawer.setAttribute('aria-label', 'Exam scratchpad');
  drawer.hidden = !scratchpadState.open;

  const head = el('div', 'exam-scratchpad-head');
  const label = el('label', 'label', 'Scratchpad · Run Only (S)');
  const textareaId = `${drawerId}-input`;
  label.setAttribute('for', textareaId);
  const clearBtn = el('button', 'small sofos-btn exam-scratchpad-clear', 'Clear');
  clearBtn.type = 'button';
  head.append(label, clearBtn);

  const textarea = document.createElement('textarea');
  textarea.id = textareaId;
  textarea.className = 'exam-scratchpad-input';
  textarea.rows = 4;
  textarea.placeholder = 'Jot down subnet math, ALE = SLE × ARO, or elimination notes…';
  textarea.value = scratchpadState.text;
  textarea.addEventListener('input', () => {
    scratchpadState.text = textarea.value;
  });

  clearBtn.addEventListener('click', () => {
    scratchpadState.text = '';
    textarea.value = '';
    textarea.focus();
  });

  drawer.append(head, textarea);

  // Toggle drawer visibility and keep aria-expanded in sync.
  const toggle = () => {
    scratchpadState.open = !scratchpadState.open;
    drawer.hidden = !scratchpadState.open;
    toggleBtn.setAttribute('aria-expanded', String(scratchpadState.open));
    if (scratchpadState.open && typeof textarea.focus === 'function') {
      textarea.focus();
    }
    return scratchpadState.open;
  };

  toggleBtn.addEventListener('click', toggle);

  return {
    toggleBtn,
    drawer,
    toggle,
    isOpen: () => Boolean(scratchpadState.open),
  };
}

/**
 * Render the Practice Exam pause overlay obscuring the question stem and choices
 * while paused, with a primary Resume Exam button.
 * @param {HTMLElement} host Screen or document container.
 * @param {object} exam Active exam session.
 * @param {function(): void} onResume Callback fired when Resume is clicked.
 * @returns {HTMLElement} Overlay element.
 */
export function renderExamPauseOverlay(host, exam, onResume) {
  const existing = host?.querySelector?.('.exam-pause-overlay');
  if (existing) existing.remove();

  const overlay = el('div', 'exam-pause-overlay');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Practice exam paused');

  const card = el('div', 'exam-pause-card');
  card.appendChild(el('p', 'label', 'Practice Exam'));
  card.appendChild(el('h2', '', 'Exam Paused'));
  const rem = formatCountdown(remainingExamMs(exam, Date.now()));
  card.appendChild(el('p', 'exam-pause-time mono', `Time remaining: ${rem}`));
  card.appendChild(el('p', 'muted', 'The question is hidden and the timer is paused. Paused runs display a "Paused" badge on results.'));

  const resumeBtn = el('button', 'primary sofos-btn sofos-btn-primary exam-resume-btn', 'Resume Exam');
  resumeBtn.type = 'button';
  resumeBtn.dataset.tone = 'violet';
  resumeBtn.addEventListener('click', () => {
    overlay.remove();
    if (typeof onResume === 'function') {
      onResume();
    }
  });
  card.appendChild(resumeBtn);
  overlay.appendChild(card);

  if (host && typeof host.appendChild === 'function') {
    host.appendChild(overlay);
  }
  if (typeof resumeBtn.focus === 'function') {
    resumeBtn.focus();
  }
  return overlay;
}

// Mount the Practice Exam Pause/Resume button in .exam-top (or fallback toolsRow) and sync pause overlay.
function mountExamPauseControl(card, toolsRow, exam) {
  if (!exam || exam.finished) return;
  const screenEl = card.closest?.('.sofos-exam-screen') || card.parentElement || card;
  const topBar = screenEl?.querySelector?.('.exam-top');
  const existingBtn = screenEl?.querySelector?.('.exam-pause-btn');
  if (existingBtn) existingBtn.remove();

  const pauseBtn = el('button', 'small sofos-btn exam-pause-btn', exam.isPaused ? 'Resume' : 'Pause');
  pauseBtn.type = 'button';
  pauseBtn.setAttribute('aria-pressed', String(Boolean(exam.isPaused)));

  const syncPauseUi = () => {
    pauseBtn.textContent = exam.isPaused ? 'Resume' : 'Pause';
    pauseBtn.setAttribute('aria-pressed', String(Boolean(exam.isPaused)));
    const timerEl = screenEl?.querySelector?.('.exam-clock, .sofos-timer');
    if (timerEl) {
      timerEl.textContent = formatCountdown(remainingExamMs(exam, Date.now()));
      timerEl.classList.toggle('is-paused', Boolean(exam.isPaused));
    }
  };

  const handleResume = () => {
    resumeExam(exam, Date.now());
    saveExam(exam);
    syncPauseUi();
    if (typeof pauseBtn.focus === 'function') {
      pauseBtn.focus();
    }
  };

  const handlePause = () => {
    pauseExam(exam, Date.now());
    saveExam(exam);
    syncPauseUi();
    renderExamPauseOverlay(screenEl, exam, handleResume);
  };

  pauseBtn.addEventListener('click', () => {
    if (exam.isPaused) {
      screenEl?.querySelector?.('.exam-pause-overlay')?.remove();
      handleResume();
    } else {
      handlePause();
    }
  });

  if (topBar) {
    const finishBtn = topBar.querySelector('.sofos-btn-danger');
    if (finishBtn) {
      topBar.insertBefore(pauseBtn, finishBtn);
    } else {
      topBar.appendChild(pauseBtn);
    }
  } else if (toolsRow) {
    toolsRow.appendChild(pauseBtn);
  }

  if (exam.isPaused) {
    renderExamPauseOverlay(screenEl, exam, handleResume);
  }
}

// Resolve an option index (0..5) from 1-6 or A..maxLetter keys (dynamic for 4, 5, or 6 options).
function resolveExamOptionIndex(key, lower, optCount, shiftKey) {
  if (key >= '1' && key <= '6') {
    const idx = Number(key) - 1;
    return idx < optCount ? idx : -1;
  }
  if (!shiftKey && optCount > 0) {
    const maxLetter = String.fromCharCode(96 + Math.min(6, optCount));
    if (lower >= 'a' && lower <= maxLetter) {
      return lower.charCodeAt(0) - 97;
    }
  }
  return -1;
}

// Build a concise keyboard shortcut hint line tailored to the item format, option count, and mode.
function buildExamShortcutHint(mode, item) {
  const isPbq = item.format === 'order' || item.format === 'match' || item.format === 'place';
  const optCount = isPbq ? 0 : (Array.isArray(item.answers) ? item.answers.length : 4);
  const optText = optCount > 0
    ? `1–${Math.min(6, optCount)} / A–${String.fromCharCode(64 + Math.min(6, optCount))} options · `
    : '';
  if (mode === 'adaptive') {
    return `Keys: ${optText}Enter / N submit · S scratchpad`;
  }
  const flagKey = optCount >= 6 ? 'Shift+F' : 'F';
  return `Keys: ${optText}${flagKey} flag · N/P next/prev · S scratchpad`;
}

// Return true when the assessment card currently has a non-empty user selection.
function cardHasSelection(card, opts) {
  if (typeof opts.hasSelection === 'function') {
    return Boolean(opts.hasSelection());
  }
  return Boolean(card?.querySelector?.('.sofos-option-btn.selected, .sofos-option-btn.picked, .pbq-slot-btn.is-filled, .pbq-order-item'));
}

// Trigger an assessment shortcut action (next/prev/flag/scratchpad/submit) with DOM fallback.
function dispatchExamAction(card, opts, lower, key, evt, clickNavButton) {
  if (key === 'Enter') {
    const tag = evt.target?.tagName?.toUpperCase();
    if (tag === 'BUTTON' || tag === 'A' || evt.target?.getAttribute?.('role') === 'button') return;
    if (!cardHasSelection(card, opts)) return;
    if (typeof opts.onSubmit === 'function') {
      evt.preventDefault();
      opts.onSubmit();
    } else if (clickNavButton('submit answer')) {
      evt.preventDefault();
    }
    return;
  }
  if (lower === 'n') {
    if (typeof opts.onNext === 'function') {
      evt.preventDefault();
      opts.onNext();
    } else if (typeof opts.onSubmit === 'function') {
      if (!cardHasSelection(card, opts)) return;
      evt.preventDefault();
      opts.onSubmit();
    } else {
      evt.preventDefault();
      clickNavButton('next') || (cardHasSelection(card, opts) && clickNavButton('submit answer'));
    }
  } else if (lower === 'p') {
    evt.preventDefault();
    if (typeof opts.onPrev === 'function') opts.onPrev();
    else clickNavButton('previous');
  } else if (lower === 'f') {
    if (typeof opts.onFlag === 'function') {
      evt.preventDefault();
      opts.onFlag();
    } else {
      const flagBtn = card?.querySelector?.('.exam-flag');
      if (flagBtn && !flagBtn.disabled) { evt.preventDefault(); flagBtn.click(); }
    }
  } else if (lower === 's') {
    if (typeof opts.onToggleScratchpad === 'function') {
      evt.preventDefault();
      opts.onToggleScratchpad();
    } else {
      const scratchBtn = card?.querySelector?.('.exam-scratchpad-toggle');
      if (scratchBtn && !scratchBtn.disabled) { evt.preventDefault(); scratchBtn.click(); }
    }
  }
}

/**
 * Install keyboard shortcuts for Exam and Adaptive modes:
 * - `1–6` / `A–F` (dynamic up to visible option count): select/toggle MC option
 * - `F` (or `Shift+F` when >= 6 options are present): Flag/unflag question
 * - `N` / `P`: Next / Previous question (or Submit in Adaptive)
 * - `Enter` (Adaptive): Submit when an option is selected
 * - `S`: Toggle collapsible scratchpad
 * Always ignored inside `<input>`/`<textarea>`/`<select>` or while a modal/pause overlay is open.
 * @param {HTMLElement} card Active question card element.
 * @param {object} opts Optional handlers `{ onNext, onPrev, onFlag, onToggleScratchpad, onSubmit, hasSelection, isPaused }`.
 * @returns {function(): void} Cleanup function.
 */
export function installExamKeys(card, opts = {}) {
  const doc = card?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc || typeof doc.addEventListener !== 'function') {
    return () => {};
  }
  let wasConnected = Boolean(card?.isConnected);
  let active = true;

  const cleanup = () => {
    if (!active) return;
    active = false;
    doc.removeEventListener('keydown', onKeyDown);
  };

  // Find an enabled navigation button by text inside the enclosing exam screen.
  const clickNavButton = (labelPrefix) => {
    const scope = card?.closest?.('.sofos-exam-screen, .sofos-adaptive-screen') || card?.parentElement;
    if (!scope || typeof scope.querySelectorAll !== 'function') return false;
    const buttons = Array.from(scope.querySelectorAll('.navrow button, .actions button, .sofos-action-row button'));
    const match = buttons.find((b) => !b.disabled && b.textContent?.trim().toLowerCase().includes(labelPrefix));
    if (match) {
      match.click();
      return true;
    }
    return false;
  };

  function onKeyDown(evt) {
    if (card?.isConnected) wasConnected = true;
    else if (wasConnected) { cleanup(); return; }
    if (evt.metaKey || evt.ctrlKey || evt.altKey) return;
    if (isTypingElement(evt.target) || isTypingElement(doc.activeElement)) return;
    if (doc.querySelector?.('dialog[open]') || doc.querySelector?.('.exam-pause-overlay')) return;
    if (typeof opts.isPaused === 'function' && opts.isPaused()) return;

    const key = String(evt.key || '');
    const lower = key.toLowerCase();
    const options = card?.querySelectorAll?.('.sofos-option-btn') || [];
    const optIdx = resolveExamOptionIndex(key, lower, options.length, Boolean(evt.shiftKey));
    if (optIdx >= 0) {
      const targetBtn = options[optIdx];
      if (targetBtn && !targetBtn.disabled) {
        evt.preventDefault();
        targetBtn.click();
      }
      return;
    }
    if (lower === 'f' && options.length >= 6 && !evt.shiftKey) return;
    dispatchExamAction(card, opts, lower, key, evt, clickNavButton);
  }

  doc.addEventListener('keydown', onKeyDown);
  return cleanup;
}

/**
 * Render an Exam or Adaptive question card (question-focus header, exhibit, MC/PBQ,
 * option strikethrough, flag button, collapsible run-scoped scratchpad, Practice Exam
 * pause control, and keyboard shortcuts).
 * Applies hardness.mjs with live exam/adaptive mode so hardness stays hidden.
 * @param {HTMLElement} container Host container.
 * @param {object} item Public item object.
 * @param {object} opts { mode, seed, runId, exam, initialResponse, onChange, onSubmit, hasSelection, number, total, flagControl }.
 * @returns {object} Controller with { getResponse, destroy }.
 */
export function renderAssessmentCard(container, item, opts = {}) {
  if (typeof activeExamKeyCleanup === 'function') {
    activeExamKeyCleanup();
    activeExamKeyCleanup = null;
  }

  const card = el('article', 'panel q-sheet exam-sheet sofos-card sofos-question-card');
  const focusHead = el('section', 'question-focus');
  focusHead.setAttribute('aria-label', 'Current question');

  const heading = el('div', 'question-heading');
  if (opts.number) {
    const qnum = el('p', 'qnum', `#${opts.number} `);
    if (opts.total) qnum.appendChild(el('small', '', `of ${opts.total}`));
    heading.appendChild(qnum);
  }
  const metaRow = el('div', 'sofos-meta-row');
  metaRow.appendChild(el('span', 'unit-label', `D${item.domain} · ${item.objective || 'SY0-801'}`));
  if (item.format !== 'single' && item.format !== 'choose-n') {
    metaRow.appendChild(el('span', 'tag sofos-badge sofos-badge-pbq', `PBQ: ${item.format}`));
  } else if (item.format === 'choose-n') {
    metaRow.appendChild(el('span', 'tag sofos-badge', `Choose ${item.n || (item.key?.length || 2)}`));
  }
  heading.appendChild(metaRow);
  focusHead.appendChild(heading);

  const stemEl = el('h2', 'stem sofos-stem', item.stem);
  stemEl.tabIndex = -1;
  focusHead.appendChild(stemEl);
  card.appendChild(focusHead);

  if (item.exhibit) {
    const exWrap = el('div', 'sofos-exhibit-wrap');
    renderExhibit(exWrap, item.exhibit, { mode: opts.mode || 'exam' });
    card.appendChild(exWrap);
  }

  applyHardnessCard(card, item, { mode: opts.mode || 'exam', answered: false, preference: 'off' });

  const body = el('div', 'sofos-answer-body');
  card.appendChild(body);

  const seed = opts.seed || item.id;
  let ctrl;
  if (item.format === 'order' || item.format === 'match' || item.format === 'place') {
    ctrl = renderPbq(body, item, { seed, initialResponse: opts.initialResponse, onChange: opts.onChange });
  } else {
    ctrl = renderExamMc(body, item, presentItem(item, seed), opts.initialResponse, opts.onChange || (() => {}), seed);
  }

  const optCount = Array.isArray(item.answers) ? item.answers.length : 0;
  const toolsRow = el('div', 'exam-flag-row exam-tools-row');
  if (opts.flagControl) {
    const flagBtn = el('button', 'small exam-flag sofos-btn');
    flagBtn.type = 'button';
    flagBtn.title = optCount >= 6 ? 'Flag for Review (Shift+F)' : 'Flag for Review (F)';
    flagBtn.setAttribute('aria-pressed', String(Boolean(opts.flagControl.flagged)));
    flagBtn.innerHTML = `${EXAM_FLAG_SVG}<span>${opts.flagControl.flagged ? 'Unflag' : 'Flag for Review'}</span>`;
    flagBtn.addEventListener('click', opts.flagControl.onFlag);
    toolsRow.appendChild(flagBtn);
  }

  const runId = opts.runId || deriveRunId(seed, item.id);
  const scratchpad = buildScratchpadPanel(runId);
  toolsRow.appendChild(scratchpad.toggleBtn);
  card.append(toolsRow, scratchpad.drawer, el('p', 'sofos-muted exam-kbd-hint', buildExamShortcutHint(opts.mode || 'exam', item)));
  container.appendChild(card);

  const examRef = opts.mode === 'exam' ? (opts.exam || activeExamRef) : null;
  if (examRef) mountExamPauseControl(card, toolsRow, examRef);

  const keyCleanup = installExamKeys(card, {
    onFlag: opts.flagControl?.onFlag,
    onToggleScratchpad: scratchpad.toggle,
    onSubmit: opts.onSubmit,
    onNext: opts.onNext,
    onPrev: opts.onPrev,
    hasSelection: opts.hasSelection,
    isPaused: () => Boolean(examRef?.isPaused),
  });
  activeExamKeyCleanup = keyCleanup;

  return {
    getResponse: ctrl.getResponse,
    destroy: () => {
      keyCleanup();
      if (activeExamKeyCleanup === keyCleanup) activeExamKeyCleanup = null;
      ctrl.destroy?.();
    }
  };
}
