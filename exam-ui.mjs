/**
 * Shared UI helpers for Sofos 90-minute Exam and Adaptive CAT modes.
 * Provides countdown timer formatting/ticker, question navigator strip
 * (free navigation, skip/flag/return), and MC/PBQ answer rendering.
 */

import { el } from './setup-ui.mjs';
import { presentItem } from './presentation.mjs';
import { renderPbq } from './pbq.mjs';
import { renderExhibit } from './exhibit.mjs';
import { applyHardnessCard } from './hardness.mjs';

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
    timerEl.classList.toggle('sofos-timer-low', rem <= 5 * 60 * 1000);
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
 * answered, and flagged states across all 90 questions.
 * @param {object} exam Active exam session.
 * @param {function(number): void} onJump Callback invoked with chosen index.
 * @returns {HTMLElement} Navigator strip element.
 */
export function buildExamNavigator(exam, onJump) {
  const nav = el('nav', 'sofos-exam-nav');
  nav.setAttribute('aria-label', 'Exam question navigator');
  exam.items.forEach((item, idx) => {
    const btn = el('button', 'sofos-nav-dot', String(idx + 1));
    btn.type = 'button';
    const resp = exam.responses[item.id];
    const hasResp = resp !== undefined && resp !== null && resp !== ''
      && (!Array.isArray(resp) || resp.length > 0);
    if (idx === exam.index) {
      btn.classList.add('current');
      btn.setAttribute('aria-current', 'step');
    }
    if (hasResp) {
      btn.classList.add('answered');
    }
    if (exam.flagged[item.id]) {
      btn.classList.add('flagged');
    }
    btn.addEventListener('click', () => onJump(idx));
    nav.appendChild(btn);
  });
  return nav;
}

// Render shuffled single or choose-n options for Exam or Adaptive mode.
function renderExamMc(host, item, pres, initialResp, onChange) {
  const isMulti = item.format === 'choose-n';
  const selected = new Set(Array.isArray(initialResp) ? initialResp : (initialResp ? [initialResp] : []));
  const list = el('div', 'sofos-options');

  pres.answers.forEach((ans, idx) => {
    const btn = el('button', 'sofos-option-btn');
    btn.type = 'button';
    btn.dataset.canonicalId = ans.id;
    btn.classList.toggle('selected', selected.has(ans.id));
    btn.setAttribute('aria-pressed', String(selected.has(ans.id)));
    btn.appendChild(el('span', 'sofos-opt-num', String(idx + 1)));
    btn.appendChild(el('span', 'sofos-opt-text', ans.text));
    btn.addEventListener('click', () => {
      if (isMulti) {
        if (selected.has(ans.id)) {
          selected.delete(ans.id);
        } else {
          selected.add(ans.id);
        }
        btn.classList.toggle('selected', selected.has(ans.id));
        btn.setAttribute('aria-pressed', String(selected.has(ans.id)));
        onChange(Array.from(selected));
      } else {
        selected.clear();
        selected.add(ans.id);
        list.querySelectorAll('.sofos-option-btn').forEach((b) => {
          b.classList.remove('selected');
          b.setAttribute('aria-pressed', 'false');
        });
        btn.classList.add('selected');
        btn.setAttribute('aria-pressed', 'true');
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
 * Render an Exam or Adaptive question card (exhibit + MC or PBQ widget).
 * Applies hardness.mjs with live exam/adaptive mode so hardness stays hidden.
 * @param {HTMLElement} container Host container.
 * @param {object} item Public item object.
 * @param {object} opts { mode, seed, initialResponse, onChange }.
 * @returns {object} Controller with { getResponse, destroy }.
 */
export function renderAssessmentCard(container, item, opts = {}) {
  const card = el('article', 'sofos-card sofos-question-card');
  const metaRow = el('div', 'sofos-meta-row');
  metaRow.appendChild(el('span', 'sofos-badge', `Domain ${item.domain}`));
  metaRow.appendChild(el('span', 'sofos-badge', item.objective || 'SY0-801'));
  if (item.format !== 'single' && item.format !== 'choose-n') {
    metaRow.appendChild(el('span', 'sofos-badge sofos-badge-pbq', `PBQ: ${item.format}`));
  } else if (item.format === 'choose-n') {
    metaRow.appendChild(el('span', 'sofos-badge', `Choose ${item.n || (item.key?.length || 2)}`));
  }
  card.appendChild(metaRow);
  card.appendChild(el('p', 'sofos-stem', item.stem));

  if (item.exhibit) {
    const exWrap = el('div', 'sofos-exhibit-wrap');
    renderExhibit(exWrap, item.exhibit, { mode: opts.mode || 'exam' });
    card.appendChild(exWrap);
  }

  applyHardnessCard(card, item, { mode: opts.mode || 'exam', answered: false, preference: 'off' });

  const body = el('div', 'sofos-answer-body');
  card.appendChild(body);
  container.appendChild(card);

  if (item.format === 'order' || item.format === 'match' || item.format === 'place') {
    return renderPbq(body, item, {
      initialResponse: opts.initialResponse,
      onChange: opts.onChange
    });
  }
  const pres = presentItem(item, opts.seed || item.id);
  return renderExamMc(body, item, pres, opts.initialResponse, opts.onChange || (() => {}));
}
