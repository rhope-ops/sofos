/**
 * Shared UI helpers for Sofos 90-minute Exam and Adaptive CAT modes.
 * Provides countdown timer formatting/ticker, collapsible question navigator
 * grid (free navigation, skip/flag/return), and ICF-styled MC/PBQ question sheet.
 */

import { el } from './setup-ui.mjs';
import { presentItem } from './presentation.mjs';
import { renderPbq } from './pbq.mjs';
import { renderExhibit } from './exhibit.mjs';
import { applyHardnessCard } from './hardness.mjs';
import { classifyExamResponse } from './exam.mjs';

// Format remaining milliseconds as MM:SS for the countdown timer display.
export function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Start a 1-second interval countdown timer updating timerEl and invoking
 * onExpire once remaining time reaches zero. Returns a cleanup function.
 * @param {HTMLElement} timerEl Target timer display element.
 * @param {function(): number} getRemainingMs Callback returning remaining ms.
 * @param {function(): void} onExpire Callback fired on expiration.
 * @returns {function(): void} Stop/cleanup function.
 */
export function startCountdown(timerEl, getRemainingMs, onExpire) {
  let expired = false;

  // Update timer text and check for expiration.
  function tick() {
    const rem = getRemainingMs();
    timerEl.textContent = formatCountdown(rem);
    const low = rem <= 5 * 60 * 1000;
    timerEl.classList.toggle('sofos-timer-low', low);
    timerEl.classList.toggle('low', low);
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

// Render shuffled single or choose-n options for Exam or Adaptive mode using fixed-height .item tiles.
function renderExamMc(host, item, pres, initialResp, onChange) {
  const isMulti = item.format === 'choose-n';
  const selected = new Set(Array.isArray(initialResp) ? initialResp : (initialResp ? [initialResp] : []));
  const list = el('div', 'answers sofos-options');

  pres.answers.forEach((ans, idx) => {
    const isPicked = selected.has(ans.id);
    const btn = el('button', 'item sofos-option-btn');
    btn.type = 'button';
    btn.dataset.canonicalId = ans.id;
    btn.dataset.examAnswer = '';
    btn.classList.toggle('selected', isPicked);
    btn.classList.toggle('picked', isPicked);
    btn.setAttribute('aria-pressed', String(isPicked));
    btn.appendChild(el('span', 'letter sofos-opt-num', String.fromCharCode(65 + idx)));
    btn.appendChild(el('span', 'answer-text sofos-opt-text', ans.text));
    const fb = el('span', 'feedback-label', 'Your answer');
    if (!isPicked) fb.setAttribute('aria-hidden', 'true');
    btn.appendChild(fb);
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
    list.appendChild(btn);
  });

  host.appendChild(list);
  return {
    getResponse: () => (isMulti ? Array.from(selected) : (Array.from(selected)[0] ?? null)),
    destroy: () => {}
  };
}

/**
 * Render an Exam or Adaptive question card (question-focus header, exhibit, MC/PBQ, optional flag row).
 * Applies hardness.mjs with live exam/adaptive mode so hardness stays hidden.
 * @param {HTMLElement} container Host container.
 * @param {object} item Public item object.
 * @param {object} opts { mode, seed, initialResponse, onChange, number, total, flagControl }.
 * @returns {object} Controller with { getResponse, destroy }.
 */
export function renderAssessmentCard(container, item, opts = {}) {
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

  let ctrl;
  if (item.format === 'order' || item.format === 'match' || item.format === 'place') {
    ctrl = renderPbq(body, item, {
      seed: opts.seed || item.id,
      initialResponse: opts.initialResponse,
      onChange: opts.onChange
    });
  } else {
    const pres = presentItem(item, opts.seed || item.id);
    ctrl = renderExamMc(body, item, pres, opts.initialResponse, opts.onChange || (() => {}));
  }

  if (opts.flagControl) {
    const flagRow = el('div', 'exam-flag-row');
    const flagBtn = el('button', 'small exam-flag sofos-btn');
    flagBtn.type = 'button';
    flagBtn.setAttribute('aria-pressed', String(Boolean(opts.flagControl.flagged)));
    flagBtn.innerHTML = `${EXAM_FLAG_SVG}<span>${opts.flagControl.flagged ? 'Unflag' : 'Flag for Review'}</span>`;
    flagBtn.addEventListener('click', opts.flagControl.onFlag);
    flagRow.appendChild(flagBtn);
    card.appendChild(flagRow);
  }

  container.appendChild(card);
  return ctrl;
}
