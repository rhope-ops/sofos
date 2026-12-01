/**
 * Missed-question review screen for Sofos: after a study quiz, shows each question missed on the first try
 * with the learner's answer (✕), the correct answer (✓) and the rationales, then offers a retry of the missed ones.
 */

import { state } from './app-state.mjs';
import { navigate } from './nav.mjs';
import { presentItem } from './presentation.mjs';
import { renderPbq } from './pbq.mjs';
import { renderExhibit } from './exhibit.mjs';
import { el, arrowButton } from './setup-ui.mjs';
import { renderQuizMc, startMissedRetry } from './screens.mjs';

const PBQ_FORMATS = new Set(['order', 'match', 'place']);

// Normalize PBQ partResults into the aligned { [partId]: { correct, expected, chosen } } object shape.
function normalizePbqReviewResult(item, result, response) {
  const rawParts = result?.partResults;
  if (!rawParts || typeof rawParts !== 'object') {
    return result;
  }
  const normalized = {};
  if (item.format === 'order') {
    const keyArr = Array.isArray(item.key) ? item.key.map(String) : [];
    const respArr = Array.isArray(response) ? response.map(String) : [];
    keyArr.forEach((expId, idx) => {
      const pr = rawParts[idx] ?? rawParts[String(idx)] ?? rawParts[expId];
      if (pr && typeof pr === 'object') {
        normalized[idx] = {
          correct: Boolean(pr.correct),
          expected: pr.expected ?? expId,
          chosen: pr.chosen ?? respArr[idx] ?? null,
        };
      } else {
        normalized[idx] = {
          correct: Boolean(pr),
          expected: expId,
          chosen: respArr[idx] ?? null,
        };
      }
    });
  } else {
    const keyObj = item.key && typeof item.key === 'object' ? item.key : {};
    const respObj = response && typeof response === 'object' ? response : {};
    for (const [partId, expId] of Object.entries(keyObj)) {
      const pr = rawParts[partId];
      if (pr && typeof pr === 'object') {
        normalized[partId] = {
          correct: Boolean(pr.correct),
          expected: pr.expected || String(expId),
          chosen: pr.chosen ?? (respObj[partId] ? String(respObj[partId]) : null),
        };
      } else {
        normalized[partId] = {
          correct: Boolean(pr),
          expected: String(expId),
          chosen: respObj[partId] ? String(respObj[partId]) : null,
        };
      }
    }
  }
  return { ...result, partResults: normalized };
}

/**
 * Build one read-only review sheet for a missed item.
 * @param {object} entry Missed entry { item, result, response, recovered }.
 * @param {number} index Zero-based index in missed list.
 * @param {number} total Total missed count.
 * @param {string} sessionId Session ID for deterministic presentation seed.
 * @returns {HTMLElement} Review sheet article element.
 */
export function buildReviewSheet(entry, index, total, sessionId) {
  const { item, result, response } = entry;
  const seed = `${sessionId}-${item.id}`;
  const card = el('article', 'panel q-sheet sofos-card sofos-question-card review-sheet');
  const head = el('section', 'question-focus');
  const heading = el('div', 'question-heading');
  const qnum = el('p', 'qnum', `#${index + 1} `);
  qnum.appendChild(el('small', '', `of ${total}`));
  heading.append(qnum, el('span', 'unit-label', `D${item.domain} · ${item.objective || 'SY0-801'}`));
  head.appendChild(heading);
  head.appendChild(el('h2', 'stem sofos-stem', item.stem));
  card.appendChild(head);

  if (item.exhibit) {
    const exWrap = el('div', 'sofos-exhibit-wrap');
    renderExhibit(exWrap, item.exhibit, { mode: 'quiz' });
    card.appendChild(exWrap);
  }

  const body = el('div', 'sofos-answer-body');
  card.appendChild(body);
  if (PBQ_FORMATS.has(item.format)) {
    const ctrl = renderPbq(body, item, { initialResponse: response, seed });
    ctrl?.setDisabled?.(true);
    ctrl?.showFeedback?.(normalizePbqReviewResult(item, result, response));
  } else {
    const picked = new Set(Array.isArray(response) ? response.map(String) : (response ? [String(response)] : []));
    renderQuizMc(body, item, presentItem(item, seed), null, result, picked, () => {});
  }
  const verdict = result?.revealed ? 'Answer shown' : (result?.partial ? `Partial credit: ${Math.round(result.scoreBp / 100)}%` : 'Incorrect');
  card.appendChild(el('p', 'sofos-feedback is-wrong', entry.recovered ? `${verdict} on the first try. Correct on the retry.` : `${verdict} on the first try.`));
  return card;
}

/**
 * Render the missed-question review for the latest finished study quiz.
 * @param {HTMLElement} container Root screen container.
 */
export function renderMissedReviewScreen(container) {
  container.innerHTML = '';
  const summary = state.session?.summary;
  const missed = summary?.missed || [];
  if (!missed.length) {
    navigate('results');
    return;
  }
  const sec = el('section', 'sofos-screen sofos-review-screen');
  const head = el('div', 'page-head');
  head.appendChild(el('p', 'label', 'Latest session results'));
  head.appendChild(el('h1', 'sofos-h1', 'Missed questions'));
  head.appendChild(el('p', 'lede sofos-lead', `${missed.length} ${missed.length === 1 ? 'question' : 'questions'}. ✓ marks the correct answer. ✕ marks your answer.`));
  sec.appendChild(head);

  missed.forEach((entry, i) => sec.appendChild(buildReviewSheet(entry, i, missed.length, state.session.id)));

  const actions = el('div', 'navrow actions');
  const back = arrowButton('sofos-btn', 'Results', 'back');
  back.addEventListener('click', () => navigate('results'));
  const retry = arrowButton('primary sofos-btn sofos-btn-primary', `Retry missed only (${missed.length})`, 'next');
  retry.addEventListener('click', () => startMissedRetry(summary));
  actions.append(back, retry);
  sec.appendChild(actions);
  container.appendChild(sec);
}
