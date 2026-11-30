/**
 * Umbrella Scholar UI components for Sofos. Renders the guide directory and
 * the 6-part Umbrella Category Guide view (summary, how_it_works, on_the_job,
 * how_the_exam_asks, optional picture via pictures.mjs, and guided_questions
 * scored strictly in memory per R30 with zero stats/telemetry recording).
 */

import { el } from './setup-ui.mjs';
import { SCHOLAR_SECTIONS, scoreGuidedQuestion } from './scholar.mjs';
import { renderPictureSvg } from './pictures.mjs';
import { renderExhibit } from './exhibit.mjs';
import { presentItem } from './presentation.mjs';

/**
 * Render the browsable list of Umbrella Category Guides.
 * @param {Array<object>} guides Filtered guides.
 * @param {function(object): void} onOpen Callback when a guide is selected.
 * @returns {HTMLElement} Grid container of guide cards.
 */
export function buildScholarList(guides, onOpen) {
  const grid = el('div', 'sofos-card-grid');
  if (!guides.length) {
    grid.appendChild(el('p', 'sofos-empty', 'No Scholar guides available for this domain yet.'));
    return grid;
  }
  for (const guide of guides) {
    const card = el('article', 'sofos-card sofos-scholar-card');
    card.appendChild(el('span', 'sofos-badge', `D${guide.domain} · ${guide.objective || 'SY0-801'}`));
    card.appendChild(el('h2', 'sofos-h2', guide.title));
    card.appendChild(el('p', 'sofos-body', guide.summary));
    const btn = el('button', 'sofos-btn sofos-btn-primary', 'Read Guide');
    btn.type = 'button';
    btn.addEventListener('click', () => onOpen(guide));
    card.appendChild(btn);
    grid.appendChild(card);
  }
  return grid;
}

// Render one interactive R30 guided practice question (never writes stats or telemetry).
function buildGuidedQuestionCard(item, index) {
  const card = el('div', 'sofos-card sofos-guided-card');
  card.appendChild(el('span', 'sofos-badge', `Guided Check ${index + 1} · Not recorded in stats`));
  card.appendChild(el('p', 'sofos-stem', item.stem));
  if (item.exhibit) {
    const exWrap = el('div', 'sofos-exhibit-wrap');
    renderExhibit(exWrap, item.exhibit, { mode: 'scholar' });
    card.appendChild(exWrap);
  }

  const feedback = el('div', 'sofos-feedback');
  const pres = presentItem(item, `guided-${item.id}`);
  const optsWrap = el('div', 'sofos-options');

  for (const ans of pres.answers || []) {
    const btn = el('button', 'sofos-option-btn', ans.text);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      const res = scoreGuidedQuestion(item, ans.id);
      feedback.innerHTML = '';
      feedback.className = res.correct ? 'sofos-feedback is-correct' : 'sofos-feedback is-wrong';
      feedback.appendChild(el('strong', '', res.correct ? 'Correct. ' : 'Not quite. '));
      feedback.appendChild(el('span', '', ans.rationale || 'Review the guide section above.'));
    });
    optsWrap.appendChild(btn);
  }
  card.appendChild(optsWrap);
  card.appendChild(feedback);
  return card;
}

/**
 * Render the complete 6-part Umbrella Category Guide detail view.
 * @param {object} guide Guide object from scholar-D*.json.
 * @param {object} callbacks { onBack, onPracticeDomain }.
 * @returns {HTMLElement} Article element containing all 6 parts.
 */
export function buildScholarGuideDetail(guide, callbacks = {}) {
  const article = el('article', 'sofos-scholar-detail');
  const top = el('div', 'sofos-row-between');
  const backBtn = el('button', 'sofos-btn', 'All Guides');
  backBtn.type = 'button';
  backBtn.addEventListener('click', () => callbacks.onBack?.());
  top.appendChild(backBtn);
  top.appendChild(el('span', 'sofos-badge', `Domain ${guide.domain} · ${guide.objective || 'SY0-801'}`));
  article.appendChild(top);

  article.appendChild(el('h1', 'sofos-h1', guide.title));

  for (const sec of SCHOLAR_SECTIONS) {
    if (!guide[sec.key]) {
      continue;
    }
    const block = el('section', 'sofos-scholar-section');
    block.appendChild(el('h2', 'sofos-h2', sec.title));
    block.appendChild(el('p', 'sofos-body', guide[sec.key]));
    article.appendChild(block);
  }

  if (guide.picture) {
    if (guide.picture.kind) {
      const picWrap = el('div', 'sofos-scholar-picture');
      renderExhibit(picWrap, guide.picture, { mode: 'scholar' });
      article.appendChild(picWrap);
    } else {
      const fig = el('figure', 'sofos-scholar-picture');
      const svg = renderPictureSvg(guide.picture);
      if (svg) {
        fig.appendChild(svg);
      }
      article.appendChild(fig);
    }
  }

  if (Array.isArray(guide.guided_questions) && guide.guided_questions.length) {
    const gSec = el('section', 'sofos-scholar-section');
    gSec.appendChild(el('h2', 'sofos-h2', 'Guided Practice Checks'));
    gSec.appendChild(el('p', 'sofos-muted', 'Practice checks run locally only and are never recorded in stats or telemetry.'));
    guide.guided_questions.forEach((q, idx) => {
      gSec.appendChild(buildGuidedQuestionCard(q, idx));
    });
    article.appendChild(gSec);
  }

  const foot = el('div', 'sofos-action-row');
  const quizBtn = el('button', 'sofos-btn sofos-btn-primary', `Practice Domain ${guide.domain} Quiz`);
  quizBtn.type = 'button';
  quizBtn.addEventListener('click', () => callbacks.onPracticeDomain?.(String(guide.domain)));
  foot.appendChild(quizBtn);
  article.appendChild(foot);
  return article;
}
