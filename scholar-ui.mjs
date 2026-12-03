/**
 * Scholar Guides UI components for Sofos. Renders the guide directory and
 * the 6-part Scholar Guide view (summary, how_it_works, on_the_job,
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
 * Render the browsable list of Scholar Guides.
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

// Build an inline Reset Check button (hidden until the learner answers a guided check).
function buildGuidedResetButton(onReset) {
  const btn = el('button', 'small sofos-btn scholar-guided-reset', 'Reset Check');
  btn.type = 'button';
  btn.hidden = true;
  btn.addEventListener('click', onReset);
  return btn;
}

// Create one guided-check option button with letter badge, option text, and hidden inline rationale.
function buildGuidedOptionButton(ans, idx) {
  const btn = el('button', 'item sofos-option-btn');
  btn.type = 'button';
  const letter = el('span', 'letter sofos-opt-num', String.fromCharCode(65 + idx));
  const textEl = el('span', 'answer-text sofos-opt-text', ans.text);
  const back = el('span', 'back pending sofos-rationale', ans.rationale || '\u00A0');
  back.setAttribute('aria-hidden', 'true');
  btn.append(letter, textEl, back);
  return btn;
}

// Toggle inline rationales on all guided-check option buttons (visible after answering, hidden on reset).
function setGuidedRationalesVisible(buttons, visible) {
  for (const btn of buttons) {
    const back = btn.querySelector('.back');
    if (!back) continue;
    back.classList.toggle('pending', !visible);
    if (visible) back.removeAttribute('aria-hidden');
    else back.setAttribute('aria-hidden', 'true');
  }
}

// Render warm-amber partial-credit feedback with ✓/✕ pips (or standard correct/wrong verdict) into feedback.
function renderGuidedPartialFeedback(feedback, res, wrongLabel) {
  feedback.innerHTML = '';
  if (res.partial) {
    feedback.className = 'sofos-feedback is-partial';
    feedback.dataset.tone = 'gold';
    const flags = Object.values(res.partResults || {}).map((v) => (typeof v === 'boolean' ? v : Boolean(v?.correct)));
    const hits = flags.filter(Boolean).length;
    const head = el('div', 'partial-head');
    head.append(
      el('strong', 'partial-title', `Partial credit · ${Math.round((res.scoreBp || 0) / 100)}%`),
      el('span', 'partial-ratio', `${hits} of ${flags.length} correct`),
    );
    const pips = el('div', 'partial-pips');
    pips.setAttribute('aria-hidden', 'true');
    for (const ok of flags) pips.appendChild(el('span', ok ? 'partial-pip is-hit' : 'partial-pip is-miss', ok ? '✓' : '✕'));
    feedback.append(head, pips);
    return;
  }
  delete feedback.dataset.tone;
  feedback.className = res.correct ? 'sofos-feedback is-correct' : 'sofos-feedback is-wrong';
  feedback.appendChild(el('strong', '', res.correct ? 'Correct.' : wrongLabel));
}

// Build interactive PBQ (match/order/place) guided check body using pbq.mjs + R30 scorer.
function mountPbqGuidedCheck(card, item, feedback, onAnswered) {
  const pbqHost = el('div', 'sofos-answer-body');
  card.appendChild(pbqHost);
  let ctrl = renderPbq(pbqHost, item, { seed: `guided-${item.id}` });
  const checkBtn = el('button', 'sofos-btn sofos-btn-primary', 'Check Answer');
  checkBtn.type = 'button';
  const resetBtn = buildGuidedResetButton(() => {
    ctrl?.destroy?.();
    ctrl = renderPbq(pbqHost, item, { seed: `guided-${item.id}` });
    checkBtn.disabled = false;
    resetBtn.hidden = true;
    feedback.innerHTML = '';
    feedback.className = 'sofos-feedback';
    delete feedback.dataset.tone;
    card.querySelector('.guided-source-wrap')?.remove();
  });
  checkBtn.addEventListener('click', () => {
    const res = scoreGuidedQuestion(item, ctrl.getResponse());
    ctrl.setDisabled(true);
    ctrl.showFeedback(res);
    checkBtn.disabled = true;
    resetBtn.hidden = false;
    renderGuidedPartialFeedback(feedback, res, 'Not quite. Review the expected answers above.');
    mountGuidedSource(card, feedback, item);
    onAnswered?.();
    feedback.focus({ preventScroll: true });
  });
  const actions = el('div', 'actions sofos-action-row');
  actions.append(checkBtn, resetBtn);
  card.appendChild(actions);
}

// Build interactive multi-select (choose-n) guided check body using R30 scorer with inline rationales & Reset.
function mountChooseNGuidedCheck(card, item, feedback, onAnswered) {
  const answers = presentItem(item, `guided-${item.id}`).answers || [];
  const keySet = new Set(Array.isArray(item.key) ? item.key.map(String) : [String(item.key || '')]);
  const selected = new Set();
  const optsWrap = el('div', 'sofos-options');
  const buttons = [];
  if (item.n) card.appendChild(el('p', 'sofos-muted', `Select ${item.n} answers, then choose Check Answer.`));

  answers.forEach((ans, i) => {
    const btn = buildGuidedOptionButton(ans, i);
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      if (selected.has(ans.id)) selected.delete(ans.id);
      else selected.add(ans.id);
      btn.classList.toggle('selected', selected.has(ans.id));
      btn.setAttribute('aria-pressed', String(selected.has(ans.id)));
    });
    buttons.push(btn);
    optsWrap.appendChild(btn);
  });
  card.appendChild(optsWrap);

  const checkBtn = el('button', 'sofos-btn sofos-btn-primary', 'Check Answer');
  checkBtn.type = 'button';
  const resetBtn = buildGuidedResetButton(() => {
    selected.clear();
    checkBtn.disabled = false;
    resetBtn.hidden = true;
    buttons.forEach((b, j) => {
      b.disabled = false;
      b.classList.remove('selected', 'is-correct', 'is-wrong');
      b.setAttribute('aria-pressed', 'false');
      b.querySelector('.letter').textContent = String.fromCharCode(65 + j);
    });
    setGuidedRationalesVisible(buttons, false);
    feedback.innerHTML = '';
    feedback.className = 'sofos-feedback';
    delete feedback.dataset.tone;
    card.querySelector('.guided-source-wrap')?.remove();
    buttons[0]?.focus?.();
  });

  checkBtn.addEventListener('click', () => {
    const res = scoreGuidedQuestion(item, Array.from(selected));
    checkBtn.disabled = true;
    resetBtn.hidden = false;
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
    setGuidedRationalesVisible(buttons, true);
    renderGuidedPartialFeedback(feedback, res, 'Not quite.');
    for (const ka of answers.filter((a) => keySet.has(String(a.id)))) {
      const kaLine = el('p', 'scholar-keyed-rationale');
      kaLine.append(el('strong', '', `Correct answer — ${ka.text}: `), document.createTextNode(ka.rationale || 'Review the guide section above.'));
      feedback.appendChild(kaLine);
    }
    mountGuidedSource(card, feedback, item);
    onAnswered?.();
    feedback.focus({ preventScroll: true });
  });
  const actions = el('div', 'actions sofos-action-row');
  actions.append(checkBtn, resetBtn);
  card.appendChild(actions);
}

// Build interactive single-choice MC guided check body with inline rationales for all 4 options & Reset Check.
function mountSingleGuidedCheck(card, item, feedback, onAnswered) {
  const pres = presentItem(item, `guided-${item.id}`);
  const optsWrap = el('div', 'sofos-options');
  const answers = pres.answers || [];
  const keySet = new Set(Array.isArray(item.key) ? item.key.map(String) : [String(item.key || '')]);
  const buttons = [];

  const resetBtn = buildGuidedResetButton(() => {
    resetBtn.hidden = true;
    buttons.forEach((b, j) => {
      b.disabled = false;
      b.classList.remove('is-correct', 'is-wrong');
      b.querySelector('.letter').textContent = String.fromCharCode(65 + j);
    });
    setGuidedRationalesVisible(buttons, false);
    feedback.innerHTML = '';
    feedback.className = 'sofos-feedback';
    card.querySelector('.guided-source-wrap')?.remove();
    buttons[0]?.focus?.();
  });

  answers.forEach((ans, i) => {
    const btn = buildGuidedOptionButton(ans, i);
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
      setGuidedRationalesVisible(buttons, true);
      resetBtn.hidden = false;
      feedback.innerHTML = '';
      feedback.className = res.correct ? 'sofos-feedback is-correct' : 'sofos-feedback is-wrong';
      const lead = el('p', '');
      lead.append(el('strong', '', res.correct ? 'Correct. ' : 'Not quite. '), document.createTextNode(ans.rationale || 'Review the guide section above.'));
      feedback.appendChild(lead);
      if (!res.correct) {
        for (const ka of answers.filter((a) => keySet.has(String(a.id)))) {
          const keyLine = el('p', 'scholar-keyed-rationale');
          keyLine.appendChild(el('strong', '', `Correct answer: ${ka.text}. `));
          if (ka.rationale) keyLine.appendChild(document.createTextNode(ka.rationale));
          feedback.appendChild(keyLine);
        }
      }
      mountGuidedSource(card, feedback, item);
      onAnswered?.();
      feedback.focus({ preventScroll: true });
    });
    buttons.push(btn);
    optsWrap.appendChild(btn);
  });
  card.append(optsWrap, resetBtn);
}

// Render one interactive R30 guided practice question (never writes stats or telemetry).
function buildGuidedQuestionCard(item, index, onAnswered) {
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
    mountPbqGuidedCheck(card, item, feedback, onAnswered);
  } else if (item.format === 'choose-n') {
    mountChooseNGuidedCheck(card, item, feedback, onAnswered);
  } else {
    mountSingleGuidedCheck(card, item, feedback, onAnswered);
  }

  card.appendChild(feedback);
  return card;
}

// Build the top header action bar (optional Return button, All Guides button, domain badge, Read toggle).
function buildScholarHeaderBar(guide, callbacks) {
  const top = el('div', 'sofos-row-between');
  const leftGroup = el('div', 'actions sofos-action-row scholar-back-row');
  if (typeof callbacks.onReturn === 'function') {
    const retBtn = el('button', 'sofos-btn small', 'Return');
    retBtn.type = 'button';
    retBtn.addEventListener('click', () => callbacks.onReturn());
    leftGroup.appendChild(retBtn);
  }
  const backBtn = el('button', 'sofos-btn small', 'All Guides');
  backBtn.type = 'button';
  backBtn.addEventListener('click', () => callbacks.onBack?.());
  leftGroup.appendChild(backBtn);
  top.appendChild(leftGroup);

  const metaGroup = el('div', 'sofos-meta-row');
  metaGroup.appendChild(el('span', 'sofos-badge', `Domain ${guide.domain} · ${guide.objective || 'SY0-801'}`));
  let readBtn = null;
  if (typeof callbacks.onToggleRead === 'function') {
    let readNow = Boolean(callbacks.isRead);
    readBtn = el('button', 'sofos-btn small scholar-read-toggle', readNow ? 'Read \u2713' : 'Mark as Read');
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
  return { top, readBtn };
}

// Build previous/next neighbor guide navigation bar at the bottom of a Scholar guide.
function buildScholarPrevNext(prevGuide, nextGuide, onOpenGuide) {
  const navBar = el('nav', 'scholar-prev-next');
  navBar.setAttribute('aria-label', 'Adjacent Scholar guides');
  if (prevGuide) {
    const prevBtn = el('button', 'sofos-btn scholar-nav-btn scholar-prev-btn');
    prevBtn.type = 'button';
    prevBtn.append(
      el('span', 'scholar-nav-kicker', '\u2190 Previous'),
      el('span', 'scholar-nav-title', prevGuide.title),
    );
    prevBtn.addEventListener('click', () => onOpenGuide?.(prevGuide));
    navBar.appendChild(prevBtn);
  } else {
    navBar.appendChild(el('span', 'scholar-nav-spacer', ''));
  }
  if (nextGuide) {
    const nextBtn = el('button', 'sofos-btn scholar-nav-btn scholar-next-btn');
    nextBtn.type = 'button';
    nextBtn.append(
      el('span', 'scholar-nav-kicker', 'Next \u2192'),
      el('span', 'scholar-nav-title', nextGuide.title),
    );
    nextBtn.addEventListener('click', () => onOpenGuide?.(nextGuide));
    navBar.appendChild(nextBtn);
  }
  return navBar;
}

/**
 * Render the complete Scholar Guide detail view.
 * @param {object} guide Guide object from scholar-D*.json.
 * @param {object} callbacks { onBack, onReturn, onPracticeObjective, onPracticeDomain, isRead, onToggleRead, onGuidedAnswered, prevGuide, nextGuide, onOpenGuide }.
 * @returns {HTMLElement} Article element containing all guide sections and checks.
 */
export function buildScholarGuideDetail(guide, callbacks = {}) {
  const article = el('article', 'sofos-scholar-detail');
  const { top, readBtn } = buildScholarHeaderBar(guide, callbacks);
  article.appendChild(top);
  article.appendChild(el('h1', 'sofos-h1', guide.title));

  // Sync the Read toggle UI when a guided check or scroll observer auto-marks the guide read.
  const markReadUi = () => {
    if (readBtn) {
      readBtn.textContent = 'Read \u2713';
      readBtn.setAttribute('aria-pressed', 'true');
    }
  };
  article.markReadUi = markReadUi;

  for (const sec of SCHOLAR_SECTIONS) {
    if (!guide[sec.key]) continue;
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
      if (svg) fig.appendChild(svg);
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
    // Mark the guide read and update the Read button when any guided check is answered.
    const onCheckDone = () => {
      if (callbacks.onGuidedAnswered?.(guide.id) !== false) markReadUi();
    };
    guide.guided_questions.forEach((q, idx) => {
      gSec.appendChild(buildGuidedQuestionCard(q, idx, onCheckDone));
    });
    article.appendChild(gSec);
  }

  const sentinel = el('div', 'scholar-read-sentinel');
  sentinel.setAttribute('aria-hidden', 'true');
  article.appendChild(sentinel);

  const foot = el('div', 'sofos-action-row');
  const ctaLabel = guide.objective ? `Practice Objective ${guide.objective}` : `Practice Domain ${guide.domain} Quiz`;
  const quizBtn = el('button', 'sofos-btn sofos-btn-primary', ctaLabel);
  quizBtn.type = 'button';
  quizBtn.addEventListener('click', () => {
    if (typeof callbacks.onPracticeObjective === 'function') callbacks.onPracticeObjective(String(guide.domain), guide.objective || null);
    else callbacks.onPracticeDomain?.(String(guide.domain));
  });
  foot.appendChild(quizBtn);
  article.appendChild(foot);

  if (callbacks.prevGuide || callbacks.nextGuide) {
    article.appendChild(buildScholarPrevNext(callbacks.prevGuide, callbacks.nextGuide, callbacks.onOpenGuide));
  }

  return article;
}
