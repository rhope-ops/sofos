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
import { presentItem, parseItemReferences } from './presentation.mjs';
import { renderPbq } from './pbq.mjs';

const PBQ_FORMATS = new Set(['match', 'order', 'place']);

// Split multi-paragraph prose on blank lines (\n\n) into clean <p> elements.
function appendProseParagraphs(container, text, className = 'sofos-body') {
  const parts = String(text || '').trim().split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    container.appendChild(el('p', className, part));
  }
}

const ANSWER_MARKER_OK = '<svg class="answer-marker" data-marker="correct" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12l4 4L19 8"/></svg>';
const ANSWER_MARKER_BAD = '<svg class="answer-marker" data-marker="incorrect" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M7 7l10 10M17 7L7 17"/></svg>';

// Render the SVG check/X marker or fallback option letter inside a guided-check option badge.
function applyGuidedMarker(letterEl, isKey, isWrongPick, index) {
  if (isKey) letterEl.innerHTML = ANSWER_MARKER_OK;
  else if (isWrongPick) letterEl.innerHTML = ANSWER_MARKER_BAD;
  else letterEl.textContent = String.fromCharCode(65 + index);
}

// Build a collapsible Source dropdown row containing the item's public reference(s).
function buildGuidedSourceRow(item) {
  const refs = parseItemReferences(item);
  if (!refs.length) return null;
  const row = el('div', 'source-row no-save no-terms no-flag only-source');
  const drop = el('div', 'drop drop-source');
  const toggle = el('button', 'drop-toggle');
  toggle.type = 'button';
  toggle.dataset.drop = 'source';
  toggle.setAttribute('aria-expanded', 'false');
  const lbl = el('span', 'label', 'Source ');
  const cnt = el('span', 'drop-count', String(refs.length));
  cnt.appendChild(el('span', 'sr-only', refs.length === 1 ? ' reference' : ' references'));
  lbl.appendChild(cnt);
  toggle.appendChild(lbl);

  const panel = el('div', 'drop-panel');
  panel.hidden = true;
  const ul = el('ul', 'source-ref-list');
  refs.forEach((ref) => ul.appendChild(el('li', 'source-ref-item', ref)));
  panel.appendChild(ul);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') === 'true';
    toggle.setAttribute('aria-expanded', String(!open));
    panel.hidden = open;
  });
  drop.append(toggle, panel);
  row.appendChild(drop);
  return row;
}

// Mount or replace the guided-check Source dropdown right after the feedback banner.
function mountGuidedSource(card, feedback, item) {
  card.querySelector('.guided-source-wrap')?.remove();
  const row = buildGuidedSourceRow(item);
  if (!row) return;
  row.classList.add('guided-source-wrap');
  feedback.after(row);
}

// Render an accessible horizontally scrollable contrast table for 360px mobile safety.
function buildContrastTableSection(ct) {
  if (!ct || !Array.isArray(ct.columns) || !ct.columns.length || !Array.isArray(ct.rows) || !ct.rows.length) {
    return null;
  }
  const sec = el('section', 'sofos-scholar-section scholar-contrast-table');
  const title = ct.title || 'Comparison';
  sec.appendChild(el('h2', 'sofos-h2', title));

  const wrap = el('div', 'scholar-table-wrap');
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('aria-label', title);
  wrap.tabIndex = 0;

  const table = document.createElement('table');
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const col of ct.columns) {
    const th = el('th', '', String(col ?? ''));
    th.scope = 'col';
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  for (const row of ct.rows) {
    if (!Array.isArray(row)) continue;
    const tr = document.createElement('tr');
    row.forEach((cell, idx) => {
      const cellEl = idx === 0 ? el('th', '', String(cell ?? '')) : el('td', '', String(cell ?? ''));
      if (idx === 0) cellEl.scope = 'row';
      tr.appendChild(cellEl);
    });
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  sec.appendChild(wrap);
  return sec;
}

// Render a titled worked-example callout with scenario, numbered steps, and takeaway.
function buildWorkedExampleSection(we) {
  if (!we || !we.scenario) return null;
  const sec = el('section', 'sofos-scholar-section scholar-worked-example');
  sec.appendChild(el('h2', 'sofos-h2', we.title || 'Worked Example'));
  appendProseParagraphs(sec, we.scenario, 'sofos-body scholar-worked-scenario');
  if (Array.isArray(we.steps) && we.steps.length) {
    const ol = el('ol', 'scholar-worked-steps');
    for (const step of we.steps) {
      ol.appendChild(el('li', '', String(step)));
    }
    sec.appendChild(ol);
  }
  if (we.takeaway) {
    const p = el('p', 'sofos-body scholar-worked-takeaway');
    p.appendChild(el('strong', '', 'Takeaway: '));
    p.appendChild(document.createTextNode(String(we.takeaway)));
    sec.appendChild(p);
  }
  return sec;
}

// Render a concise bullet list of key takeaways.
function buildKeyTakeawaysSection(takeaways) {
  if (!Array.isArray(takeaways) || !takeaways.length) return null;
  const sec = el('section', 'sofos-scholar-section scholar-key-takeaways');
  sec.appendChild(el('h2', 'sofos-h2', 'Key Takeaways'));
  const ul = el('ul', 'scholar-takeaway-list');
  for (const point of takeaways) {
    ul.appendChild(el('li', '', String(point)));
  }
  sec.appendChild(ul);
  return sec;
}

/**
 * Render the browsable list of Umbrella Category Guides.
 * @param {Array<object>} guides Filtered guides.
 * @param {function(object): void} onOpen Callback when a guide is selected.
 * @param {object} [opts] Optional { readIds: Set<string>|Array<string> }.
 * @returns {HTMLElement} Grid container of guide cards.
 */
export function buildScholarList(guides, onOpen, opts = {}) {
  const readSet = opts.readIds instanceof Set
    ? opts.readIds
    : new Set(Array.isArray(opts.readIds) ? opts.readIds : []);
  const grid = el('div', 'sofos-card-grid');
  if (!guides.length) {
    grid.appendChild(el('p', 'sofos-empty', 'No Scholar guides available for this domain yet.'));
    return grid;
  }
  for (const guide of guides) {
    const card = el('article', 'sofos-card sofos-scholar-card');
    const badgeRow = el('div', 'sofos-row-between');
    badgeRow.appendChild(el('span', 'sofos-badge', `D${guide.domain} · ${guide.objective || 'SY0-801'}`));
    if (readSet.has(guide.id)) {
      const readBadge = el('span', 'sofos-badge scholar-read-badge', 'Read');
      readBadge.dataset.tone = 'good';
      badgeRow.appendChild(readBadge);
    }
    card.appendChild(badgeRow);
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

// Build interactive PBQ (match/order/place) guided check body using pbq.mjs + R30 scorer.
function mountPbqGuidedCheck(card, item, feedback) {
  const pbqHost = el('div', 'sofos-answer-body');
  card.appendChild(pbqHost);
  const ctrl = renderPbq(pbqHost, item, { seed: `guided-${item.id}` });
  const checkBtn = el('button', 'sofos-btn sofos-btn-primary', 'Check Answer');
  checkBtn.type = 'button';
  checkBtn.addEventListener('click', () => {
    const resp = ctrl.getResponse();
    const res = scoreGuidedQuestion(item, resp);
    ctrl.setDisabled(true);
    ctrl.showFeedback(res);
    checkBtn.disabled = true;
    feedback.innerHTML = '';
    feedback.className = res.correct ? 'sofos-feedback is-correct' : 'sofos-feedback is-wrong';
    const verdict = res.correct
      ? 'Correct.'
      : res.partial
        ? `Partial credit: ${Math.round((res.scoreBp || 0) / 100)}%. Review the expected answers above.`
        : 'Not quite. Review the expected answers above.';
    feedback.appendChild(el('strong', '', verdict));
    mountGuidedSource(card, feedback, item);
    feedback.focus({ preventScroll: true });
  });
  card.appendChild(checkBtn);
}

// Build interactive multi-select (choose-n) guided check body using R30 scorer.
function mountChooseNGuidedCheck(card, item, feedback) {
  const pres = presentItem(item, `guided-${item.id}`);
  const answers = pres.answers || [];
  const keySet = new Set(Array.isArray(item.key) ? item.key.map(String) : [String(item.key || '')]);
  const selected = new Set();
  const optsWrap = el('div', 'sofos-options');
  const buttons = [];

  if (item.n) {
    card.appendChild(el('p', 'sofos-muted', `Select ${item.n} answers, then choose Check Answer.`));
  }

  answers.forEach((ans, i) => {
    const btn = el('button', 'sofos-option-btn');
    btn.type = 'button';
    btn.setAttribute('aria-pressed', 'false');
    const letter = el('span', 'letter sofos-opt-num', String.fromCharCode(65 + i));
    btn.append(letter, el('span', 'answer-text sofos-opt-text', ans.text));
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      if (selected.has(ans.id)) selected.delete(ans.id);
      else selected.add(ans.id);
      const on = selected.has(ans.id);
      btn.classList.toggle('selected', on);
      btn.setAttribute('aria-pressed', String(on));
    });
    buttons.push(btn);
    optsWrap.appendChild(btn);
  });
  card.appendChild(optsWrap);

  const checkBtn = el('button', 'sofos-btn sofos-btn-primary', 'Check Answer');
  checkBtn.type = 'button';
  checkBtn.addEventListener('click', () => {
    const res = scoreGuidedQuestion(item, Array.from(selected));
    checkBtn.disabled = true;
    answers.forEach((opt, j) => {
      const b = buttons[j];
      b.disabled = true;
      const isKey = keySet.has(String(opt.id));
      const isWrongPick = selected.has(opt.id) && !isKey;
      b.classList.remove('selected');
      b.classList.toggle('is-correct', isKey);
      b.classList.toggle('is-wrong', isWrongPick);
      applyGuidedMarker(b.querySelector('.letter'), isKey, isWrongPick, j);
    });

    feedback.innerHTML = '';
    feedback.className = res.correct ? 'sofos-feedback is-correct' : 'sofos-feedback is-wrong';
    const verdict = res.correct
      ? 'Correct.'
      : res.partial
        ? `Partial credit: ${Math.round((res.scoreBp || 0) / 100)}%.`
        : 'Not quite.';
    feedback.appendChild(el('strong', '', `${verdict} `));

    const wrongPicks = answers.filter((a) => selected.has(a.id) && !keySet.has(String(a.id)));
    if (wrongPicks.length) {
      for (const wp of wrongPicks) {
        if (wp.rationale) {
          const wpLine = el('p', 'scholar-keyed-rationale');
          wpLine.appendChild(el('strong', '', `${wp.text}: `));
          wpLine.appendChild(document.createTextNode(wp.rationale));
          feedback.appendChild(wpLine);
        }
      }
    }

    const keyedAnswers = answers.filter((a) => keySet.has(String(a.id)));
    for (const ka of keyedAnswers) {
      const kaLine = el('p', 'scholar-keyed-rationale');
      kaLine.appendChild(el('strong', '', `Correct answer — ${ka.text}: `));
      kaLine.appendChild(document.createTextNode(ka.rationale || 'Review the guide section above.'));
      feedback.appendChild(kaLine);
    }

    mountGuidedSource(card, feedback, item);
    feedback.focus({ preventScroll: true });
  });
  card.appendChild(checkBtn);
}

// Build interactive single-choice MC guided check body with F-11 wrong-answer keyed rationale + Source dropdown.
function mountSingleGuidedCheck(card, item, feedback) {
  const pres = presentItem(item, `guided-${item.id}`);
  const optsWrap = el('div', 'sofos-options');
  const answers = pres.answers || [];
  const keySet = new Set(Array.isArray(item.key) ? item.key.map(String) : [String(item.key || '')]);
  const buttons = [];

  answers.forEach((ans, i) => {
    const btn = el('button', 'sofos-option-btn');
    btn.type = 'button';
    const letter = el('span', 'letter sofos-opt-num', String.fromCharCode(65 + i));
    btn.append(letter, el('span', 'answer-text sofos-opt-text', ans.text));
    btn.addEventListener('click', () => {
      const res = scoreGuidedQuestion(item, ans.id);
      answers.forEach((other, j) => {
        const b = buttons[j];
        b.disabled = true;
        const isKey = keySet.has(String(other.id)) || scoreGuidedQuestion(item, other.id).correct;
        const isWrongPick = other.id === ans.id && !res.correct;
        b.classList.toggle('is-correct', isKey);
        b.classList.toggle('is-wrong', isWrongPick);
        applyGuidedMarker(b.querySelector('.letter'), isKey, isWrongPick, j);
      });
      feedback.innerHTML = '';
      feedback.className = res.correct ? 'sofos-feedback is-correct' : 'sofos-feedback is-wrong';
      const lead = el('p', '');
      lead.appendChild(el('strong', '', res.correct ? 'Correct. ' : 'Not quite. '));
      lead.appendChild(document.createTextNode(ans.rationale || 'Review the guide section above.'));
      feedback.appendChild(lead);

      if (!res.correct) {
        const keyedAnswers = answers.filter((a) => keySet.has(String(a.id)));
        for (const ka of keyedAnswers) {
          const keyLine = el('p', 'scholar-keyed-rationale');
          keyLine.appendChild(el('strong', '', `Correct answer: ${ka.text}. `));
          if (ka.rationale) {
            keyLine.appendChild(document.createTextNode(ka.rationale));
          }
          feedback.appendChild(keyLine);
        }
      }

      mountGuidedSource(card, feedback, item);
      // The options are now disabled, so keep keyboard focus on the result.
      feedback.focus({ preventScroll: true });
    });
    buttons.push(btn);
    optsWrap.appendChild(btn);
  });
  card.appendChild(optsWrap);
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
  feedback.setAttribute('role', 'status');
  feedback.tabIndex = -1;

  if (PBQ_FORMATS.has(item.format)) {
    mountPbqGuidedCheck(card, item, feedback);
  } else if (item.format === 'choose-n') {
    mountChooseNGuidedCheck(card, item, feedback);
  } else {
    mountSingleGuidedCheck(card, item, feedback);
  }

  card.appendChild(feedback);
  return card;
}

/**
 * Render the complete Umbrella Category Guide detail view.
 * @param {object} guide Guide object from scholar-D*.json.
 * @param {object} callbacks { onBack, onPracticeObjective, onPracticeDomain, isRead, onToggleRead, prevGuide, nextGuide, onOpenGuide }.
 * @returns {HTMLElement} Article element containing all guide sections and checks.
 */
export function buildScholarGuideDetail(guide, callbacks = {}) {
  const article = el('article', 'sofos-scholar-detail');
  const top = el('div', 'sofos-row-between');
  const backBtn = el('button', 'sofos-btn small', 'All Guides');
  backBtn.type = 'button';
  backBtn.addEventListener('click', () => callbacks.onBack?.());
  top.appendChild(backBtn);

  const metaGroup = el('div', 'sofos-meta-row');
  metaGroup.appendChild(el('span', 'sofos-badge', `Domain ${guide.domain} · ${guide.objective || 'SY0-801'}`));
  if (typeof callbacks.onToggleRead === 'function') {
    let readNow = Boolean(callbacks.isRead);
    const readBtn = el('button', 'sofos-btn small scholar-read-toggle', readNow ? 'Read \u2713' : 'Mark as Read');
    readBtn.type = 'button';
    readBtn.setAttribute('aria-pressed', String(readNow));
    readBtn.addEventListener('click', () => {
      const next = callbacks.onToggleRead(guide.id);
      readNow = typeof next === 'boolean' ? next : !readNow;
      readBtn.textContent = readNow ? 'Read \u2713' : 'Mark as Read';
      readBtn.setAttribute('aria-pressed', String(readNow));
    });
    metaGroup.appendChild(readBtn);
  }
  top.appendChild(metaGroup);
  article.appendChild(top);

  article.appendChild(el('h1', 'sofos-h1', guide.title));

  for (const sec of SCHOLAR_SECTIONS) {
    if (!guide[sec.key]) {
      continue;
    }
    const block = el('section', 'sofos-scholar-section');
    block.appendChild(el('h2', 'sofos-h2', sec.title));
    appendProseParagraphs(block, guide[sec.key]);
    article.appendChild(block);
  }

  const contrastSec = buildContrastTableSection(guide.contrast_table);
  if (contrastSec) article.appendChild(contrastSec);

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

  const workedSec = buildWorkedExampleSection(guide.worked_example);
  if (workedSec) article.appendChild(workedSec);

  const takeawaysSec = buildKeyTakeawaysSection(guide.key_takeaways);
  if (takeawaysSec) article.appendChild(takeawaysSec);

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
  const ctaLabel = guide.objective ? `Practice Objective ${guide.objective}` : `Practice Domain ${guide.domain} Quiz`;
  const quizBtn = el('button', 'sofos-btn sofos-btn-primary', ctaLabel);
  quizBtn.type = 'button';
  quizBtn.addEventListener('click', () => {
    if (typeof callbacks.onPracticeObjective === 'function') {
      callbacks.onPracticeObjective(String(guide.domain), guide.objective || null);
    } else {
      callbacks.onPracticeDomain?.(String(guide.domain));
    }
  });
  foot.appendChild(quizBtn);
  article.appendChild(foot);

  if (callbacks.prevGuide || callbacks.nextGuide) {
    const navBar = el('nav', 'scholar-prev-next');
    navBar.setAttribute('aria-label', 'Adjacent Scholar guides');
    if (callbacks.prevGuide) {
      const prevBtn = el('button', 'sofos-btn scholar-prev-btn', `\u2190 ${callbacks.prevGuide.title}`);
      prevBtn.type = 'button';
      prevBtn.addEventListener('click', () => callbacks.onOpenGuide?.(callbacks.prevGuide));
      navBar.appendChild(prevBtn);
    } else {
      navBar.appendChild(el('span', 'scholar-nav-spacer', ''));
    }
    if (callbacks.nextGuide) {
      const nextBtn = el('button', 'sofos-btn scholar-next-btn', `${callbacks.nextGuide.title} \u2192`);
      nextBtn.type = 'button';
      nextBtn.addEventListener('click', () => callbacks.onOpenGuide?.(callbacks.nextGuide));
      navBar.appendChild(nextBtn);
    }
    article.appendChild(navBar);
  }

  return article;
}
