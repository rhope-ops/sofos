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
import { renderQuizMc, startMissedRetry, buildAnswerToolsRow, buildPartialCreditBanner } from './screens.mjs';
import { loadScholarShard } from './data-load.mjs';
import { loadAllScholarGuides } from './scholar-data.mjs';

const PBQ_FORMATS = new Set(['order', 'match', 'place']);
const REVIEW_FILTERS = Object.freeze([
  { id: 'all', label: 'All' },
  { id: 'missed', label: 'Missed' },
  { id: 'flagged', label: 'Flagged' },
  { id: 'pbq', label: 'PBQs' },
]);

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
 * Find the best matching Scholar guide for an item using its `term_id`,
 * `key_terms`, and `objective`.
 * @param {object} item Public question item.
 * @param {Array<object>} guides Loaded Scholar guides.
 * @returns {object|null} Matching Scholar guide or null.
 */
export function findScholarGuideForItem(item, guides = []) {
  if (!item || !Array.isArray(guides) || !guides.length) {
    return null;
  }
  const termId = String(item.term_id || '').trim();
  if (termId) {
    const byCover = guides.find((g) => Array.isArray(g.covers) && g.covers.includes(termId));
    if (byCover) return byCover;
  }

  const keyTerms = Array.isArray(item.key_terms)
    ? item.key_terms.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean)
    : [];
  const itemObj = String(item.objective || '').trim();
  const itemDom = String(item.domain || '').trim();

  if (keyTerms.length) {
    let best = null;
    let bestScore = 0;
    for (const guide of guides) {
      const hayTerms = [
        ...(Array.isArray(guide.cover_terms) ? guide.cover_terms : []),
        guide.title || '',
      ].map((s) => String(s).toLowerCase());
      let hits = 0;
      for (const kt of keyTerms) {
        if (hayTerms.some((h) => h === kt || h.includes(kt) || kt.includes(h))) {
          hits += 1;
        }
      }
      if (hits > 0) {
        const objBonus = itemObj && String(guide.objective || '') === itemObj ? 10 : 0;
        const domBonus = itemDom && String(guide.domain || '') === itemDom ? 2 : 0;
        const score = hits + objBonus + domBonus;
        if (score > bestScore) {
          bestScore = score;
          best = guide;
        }
      }
    }
    if (best) return best;
  }

  if (itemObj) {
    const byObj = guides.find((g) => String(g.objective || '') === itemObj);
    if (byObj) return byObj;
  }
  return null;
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
    const wrongIds = Array.isArray(entry.wrongIds) ? entry.wrongIds : (Array.isArray(result?.wrongIds) ? result.wrongIds : []);
    renderQuizMc(body, item, presentItem(item, seed), null, result, picked, () => {}, wrongIds);
  }
  if (result?.partial && !result?.revealed) {
    card.appendChild(buildPartialCreditBanner(item, result, entry.recovered ? 'recovered on retry' : 'first try'));
  } else {
    const verdict = result?.revealed ? 'Answer shown' : 'Incorrect';
    card.appendChild(el('p', 'sofos-feedback is-wrong', entry.recovered ? `${verdict} on the first try. Correct on the retry.` : `${verdict} on the first try.`));
  }
  card.appendChild(buildAnswerToolsRow(item, () => {}));
  const scholarSlot = el('div', 'review-scholar-slot');
  card.appendChild(scholarSlot);
  return card;
}

// Hydrate Study in Scholar buttons into a list of { slot, item } review cards once Scholar guides load.
function hydrateReviewScholarSlots(slots, go, returnTo) {
  loadAllScholarGuides(loadScholarShard)
    .then((guides) => {
      if (!Array.isArray(guides) || !guides.length) return;
      for (const { slot, item } of slots) {
        if (!slot || slot.childElementCount > 0) continue;
        const matched = findScholarGuideForItem(item, guides);
        if (matched) {
          slot.appendChild(buildScholarLinkRow(matched, (scr, params) => go(scr, { ...params, returnTo })));
        }
      }
    })
    .catch(() => {
      // Keep review screen functional if Scholar shards are unavailable offline.
    });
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

  const slots = [];
  missed.forEach((entry, i) => {
    const sheet = buildReviewSheet(entry, i, missed.length, state.session.id);
    const slot = sheet.querySelector('.review-scholar-slot');
    if (slot) slots.push({ slot, item: entry.item });
    sec.appendChild(sheet);
  });

  const actions = el('div', 'navrow actions');
  const back = arrowButton('sofos-btn', 'Results', 'back');
  back.addEventListener('click', () => navigate('results'));
  const retry = arrowButton('primary sofos-btn sofos-btn-primary', `Retry missed only (${missed.length})`, 'next');
  retry.addEventListener('click', () => startMissedRetry(summary));
  actions.append(back, retry);
  sec.appendChild(actions);
  container.appendChild(sec);
  hydrateReviewScholarSlots(slots, navigate, 'missed-review');
}

/** Return true if a response value is blank/unanswered. */
function isBlankResponse(response) {
  if (response === undefined || response === null || response === '') return true;
  if (Array.isArray(response)) return response.length === 0;
  if (typeof response === 'object') {
    return Object.values(response).filter((v) => v !== undefined && v !== null && v !== '').length === 0;
  }
  return false;
}

/** Determine whether a review entry matches a filter pill (`all`, `missed`, `flagged`, `pbq`). */
function matchesReviewFilter(entry, filterId) {
  if (filterId === 'missed') return !entry?.result?.correct;
  if (filterId === 'flagged') return Boolean(entry?.flagged);
  if (filterId === 'pbq') return PBQ_FORMATS.has(entry?.item?.format);
  return true;
}

/** Resolve a review run from `state.reviewRun`, with fallbacks to finished `exam` or `session`. */
function resolveReviewRun(appState) {
  if (appState?.reviewRun && Array.isArray(appState.reviewRun.entries) && appState.reviewRun.entries.length) {
    return appState.reviewRun;
  }
  if (appState?.exam && Array.isArray(appState.exam.items) && appState.exam.items.length) {
    const exam = appState.exam;
    return {
      id: exam.id || 'exam',
      mode: 'exam',
      title: 'SY0-801 Practice Exam Review',
      backScreen: 'exam-results',
      initialFilter: 'all',
      paused: Boolean(exam.paused),
      summary: exam.summary || null,
      entries: exam.items.map((item, idx) => ({
        item,
        result: exam.results?.[item.id] || { correct: false, scoreBp: 0, partial: false },
        response: exam.responses?.[item.id],
        flagged: Boolean(exam.flagged?.[item.id]),
        number: idx + 1,
      })),
    };
  }
  return null;
}

/** Build a clickable Scholar deep-link footer row when a matching Scholar guide exists. */
function buildScholarLinkRow(guide, go) {
  const wrap = el('div', 'review-scholar-row');
  const link = el('a', 'sofos-btn small scholar-deep-link', 'Study this in Scholar');
  link.href = `#scholar/${encodeURIComponent(guide.id)}`;
  link.dataset.guideId = guide.id;
  link.addEventListener('click', (e) => {
    e.preventDefault();
    go('scholar', { guideId: guide.id, returnTo: state.screen || 'session-review' });
  });
  wrap.appendChild(link);
  return wrap;
}

/** Build one read-only full review card for Exam or Adaptive question review. */
function buildSessionReviewCard(entry, totalItems, sessionId, guides, go) {
  const { item, result, response, flagged, number } = entry;
  const seed = `${sessionId}-${item.id}`;
  const isPbq = PBQ_FORMATS.has(item.format);
  const isCorrect = Boolean(result?.correct);
  const isPartial = Boolean(result?.partial);
  const unanswered = isBlankResponse(response);

  const card = el('article', 'panel q-sheet sofos-card sofos-question-card review-sheet');
  card.dataset.itemId = item.id;

  const head = el('section', 'question-focus');
  const heading = el('div', 'question-heading');
  const qnum = el('p', 'qnum', `#${number} `);
  qnum.appendChild(el('small', '', `of ${totalItems}`));

  const metaWrap = el('span', 'review-meta-badges');
  metaWrap.appendChild(el('span', 'unit-label', `D${item.domain} · ${item.objective || 'SY0-801'}`));
  if (isPbq) {
    const pbqTag = el('span', 'tag', 'PBQ');
    pbqTag.dataset.tone = 'violet';
    metaWrap.appendChild(pbqTag);
  }
  if (flagged) {
    const flagTag = el('span', 'tag', 'Flagged');
    flagTag.dataset.tone = 'gold';
    metaWrap.appendChild(flagTag);
  }
  const statusTag = el(
    'span',
    'tag',
    isCorrect ? 'Correct' : (isPartial ? `Partial ${Math.round((result?.scoreBp || 0) / 100)}%` : (unanswered ? 'Unanswered' : 'Missed'))
  );
  statusTag.dataset.tone = isCorrect ? 'good' : (isPartial ? 'gold' : 'bad');
  metaWrap.appendChild(statusTag);

  heading.append(qnum, metaWrap);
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
  const effectiveResult = result || { correct: false, scoreBp: 0, partial: false };
  if (isPbq) {
    const ctrl = renderPbq(body, item, { initialResponse: response, seed });
    ctrl?.setDisabled?.(true);
    ctrl?.showFeedback?.(normalizePbqReviewResult(item, effectiveResult, response));
  } else {
    const picked = new Set(Array.isArray(response) ? response.map(String) : (response ? [String(response)] : []));
    renderQuizMc(body, item, presentItem(item, seed), null, effectiveResult, picked, () => {});
  }

  if (isPartial) {
    card.appendChild(buildPartialCreditBanner(item, effectiveResult));
  } else {
    const feedbackText = isCorrect
      ? 'Correct.'
      : (unanswered ? 'Unanswered (scored 0%).' : 'Incorrect.');
    card.appendChild(el('p', isCorrect ? 'sofos-feedback is-correct' : 'sofos-feedback is-wrong', feedbackText));
  }
  card.appendChild(buildAnswerToolsRow(item, () => {}));

  const scholarSlot = el('div', 'review-scholar-slot');
  const matchedGuide = findScholarGuideForItem(item, guides);
  if (matchedGuide) {
    scholarSlot.appendChild(buildScholarLinkRow(matchedGuide, go));
  }
  card.appendChild(scholarSlot);
  return { card, scholarSlot, item };
}

// Wrap a full Session Review card in a compact expandable <details> row for fast 90Q scanning.
function buildCompactReviewItem(entry, built, openByDefault) {
  const { item, result, response, flagged, number } = entry;
  const isCorrect = Boolean(result?.correct);
  const isPartial = Boolean(result?.partial);
  const unanswered = isBlankResponse(response);
  const det = document.createElement('details');
  det.className = 'review-item review-compact';
  if (openByDefault) det.open = true;

  const sum = document.createElement('summary');
  sum.appendChild(el('span', 'review-number', `#${number}`));
  sum.appendChild(el('span', 'unit-label', `D${item.domain} · ${item.objective || 'SY0-801'}`));
  sum.appendChild(el('span', 'review-compact-stem', item.stem || ''));
  const badgeWrap = el('span', 'review-compact-tags');
  if (flagged) {
    const fTag = el('span', 'tag', 'Flagged');
    fTag.dataset.tone = 'gold';
    badgeWrap.appendChild(fTag);
  }
  const sTag = el('span', 'tag', isCorrect ? 'Correct' : (isPartial ? `Partial ${Math.round((result?.scoreBp || 0) / 100)}%` : (unanswered ? 'Unanswered' : 'Missed')));
  sTag.dataset.tone = isCorrect ? 'good' : (isPartial ? 'gold' : 'bad');
  badgeWrap.appendChild(sTag);
  sum.appendChild(badgeWrap);
  det.append(sum, built.card);
  return det;
}

// Build the Session Review header and top Back / Expand All bar.
function buildReviewHeaderAndTopBar({ run, totalItems, missedCount, backScreen, runTone, initialExpanded, go, onToggleExpand }) {
  const head = el('div', 'page-head');
  const labelRow = el('p', 'label', run.mode === 'adaptive' ? 'Adaptive Practice Review' : 'SY0-801 Practice Exam Review');
  const modeTag = el('span', 'tag', run.mode === 'adaptive' ? 'Adaptive' : 'Exam');
  modeTag.dataset.tone = runTone;
  labelRow.appendChild(modeTag);
  if (run.paused) labelRow.appendChild(el('span', 'tag', 'Paused'));
  head.append(
    labelRow,
    el('h1', 'sofos-h1', run.title || 'Question Review'),
    el('p', 'lede sofos-lead', `${totalItems} ${totalItems === 1 ? 'question' : 'questions'} · ${missedCount} missed · ✓ marks the correct answer, ✕ marks your answer.`)
  );

  const topNav = el('div', 'sofos-row-between review-top-actions');
  const topBack = arrowButton('small sofos-btn', 'Back to Results', 'back');
  topBack.addEventListener('click', () => go(backScreen));
  const expandBtn = el('button', 'small sofos-btn', initialExpanded ? 'Collapse All' : 'Expand All');
  expandBtn.type = 'button';
  expandBtn.addEventListener('click', () => {
    const next = onToggleExpand();
    expandBtn.textContent = next ? 'Collapse All' : 'Expand All';
  });
  topNav.append(topBack, expandBtn);
  return { head, topNav, expandBtn };
}

/**
 * Render the full post-Exam / post-Adaptive question-by-question review screen (F-05 / GAP-3).
 * Supports `All`, `Missed`, `Flagged`, and `PBQs` filter pills with counts, compact expandable rows
 * with an Expand/Collapse All toggle, full exhibits, aligned PBQ feedback, and Scholar deep-links.
 *
 * Compatible with both `(container, state, nav)` and `(container, ctx)` calling signatures.
 * @param {HTMLElement} container Root screen container.
 * @param {object} [stateArg] Global app state (or screen `ctx` object).
 * @param {object} [navArg] Optional nav helper (`{ go(screen, params) }` or `{ navigate }`).
 */
export function renderSessionReviewScreen(container, stateArg = state, navArg = null) {
  const isCtx = Boolean(stateArg && stateArg.state && typeof stateArg.navigate === 'function');
  const appState = isCtx ? stateArg.state : (stateArg || state);
  const go = (screen, params = {}) => {
    if (isCtx) return stateArg.navigate(screen, params);
    if (typeof navArg?.go === 'function') return navArg.go(screen, params);
    if (typeof navArg?.navigate === 'function') return navArg.navigate(screen, params);
    return navigate(screen, params);
  };

  container.innerHTML = '';
  const run = resolveReviewRun(appState);
  if (!run || !run.entries.length) {
    const emptySec = el('section', 'sofos-screen sofos-review-screen');
    emptySec.append(
      el('h1', 'sofos-h1', 'Question Review'),
      el('p', 'muted sofos-lead', 'No completed Exam or Adaptive session is loaded for question review.')
    );
    const backBtn = arrowButton('sofos-btn', 'Return Home', 'back');
    backBtn.addEventListener('click', () => go('home'));
    emptySec.appendChild(backBtn);
    container.appendChild(emptySec);
    return;
  }

  const entries = run.entries;
  const totalItems = entries.length;
  const backScreen = run.backScreen || (run.mode === 'adaptive' ? 'adaptive-results' : 'exam-results');
  const runTone = run.mode === 'adaptive' ? 'gold' : 'violet';
  const counts = {
    all: totalItems,
    missed: entries.filter((e) => matchesReviewFilter(e, 'missed')).length,
    flagged: entries.filter((e) => matchesReviewFilter(e, 'flagged')).length,
    pbq: entries.filter((e) => matchesReviewFilter(e, 'pbq')).length,
  };
  let activeFilter = REVIEW_FILTERS.some((f) => f.id === run.initialFilter) ? run.initialFilter : 'all';
  let allExpanded = totalItems <= 3;
  let loadedGuides = [];
  let mountedSlots = [];

  const sec = el('section', 'sofos-screen sofos-review-screen sofos-session-review');
  sec.dataset.tone = runTone;
  const listHost = el('div', 'review-cards-list');
  const { head, topNav, expandBtn } = buildReviewHeaderAndTopBar({
    run, totalItems, missedCount: counts.missed, backScreen, runTone, initialExpanded: allExpanded, go,
    onToggleExpand: () => {
      allExpanded = !allExpanded;
      listHost.querySelectorAll('details.review-compact').forEach((d) => { d.open = allExpanded; });
      return allExpanded;
    },
  });
  sec.append(head, topNav);

  const pillBar = el('div', 'sofos-pill-row review-filter-bar');
  pillBar.dataset.tone = runTone;
  pillBar.setAttribute('role', 'group');
  pillBar.setAttribute('aria-label', 'Filter reviewed questions');
  const pillButtons = new Map();

  for (const f of REVIEW_FILTERS) {
    const btn = el('button', f.id === activeFilter ? 'sofos-pill active' : 'sofos-pill', `${f.label} (${counts[f.id]})`);
    btn.type = 'button';
    btn.dataset.filter = f.id;
    btn.setAttribute('aria-pressed', String(f.id === activeFilter));
    btn.addEventListener('click', () => {
      activeFilter = f.id;
      allExpanded = false;
      for (const [id, pb] of pillButtons.entries()) {
        const on = id === activeFilter;
        pb.classList.toggle('active', on);
        pb.setAttribute('aria-pressed', String(on));
      }
      renderList();
    });
    pillButtons.set(f.id, btn);
    pillBar.appendChild(btn);
  }
  sec.appendChild(pillBar);
  sec.appendChild(listHost);

  /** Render the filtered question review rows (compact expandable details) into `listHost`. */
  function renderList() {
    listHost.innerHTML = '';
    mountedSlots = [];
    const filtered = entries.filter((e) => matchesReviewFilter(e, activeFilter));
    expandBtn.hidden = filtered.length === 0;
    if (!filtered.length) {
      const empty = el('section', 'panel review-empty');
      empty.appendChild(el('p', 'muted', 'No questions match this filter.'));
      listHost.appendChild(empty);
      return;
    }
    allExpanded = allExpanded || filtered.length <= 3;
    expandBtn.textContent = allExpanded ? 'Collapse All' : 'Expand All';
    for (const entry of filtered) {
      const built = buildSessionReviewCard(entry, totalItems, run.id || 'review', loadedGuides, go);
      mountedSlots.push({ slot: built.scholarSlot, item: built.item });
      listHost.appendChild(buildCompactReviewItem(entry, built, allExpanded));
    }
  }

  renderList();

  const bottomActions = el('div', 'navrow actions');
  const backBtn = arrowButton('sofos-btn', 'Back to Results', 'back');
  backBtn.addEventListener('click', () => go(backScreen));
  const homeBtn = el('button', 'primary sofos-btn sofos-btn-primary', 'Return Home');
  homeBtn.type = 'button';
  homeBtn.dataset.tone = runTone;
  homeBtn.addEventListener('click', () => go('home'));
  bottomActions.append(backBtn, homeBtn);
  sec.appendChild(bottomActions);
  container.appendChild(sec);
  globalThis.scrollTo?.(0, 0);

  // Lazy-load Scholar guides (cached after first fetch) and hydrate deep-link slots without blocking initial render.
  loadAllScholarGuides(loadScholarShard)
    .then((guides) => {
      if (!Array.isArray(guides) || !guides.length) return;
      loadedGuides = guides;
      for (const { slot, item } of mountedSlots) {
        if (!slot || slot.childElementCount > 0) continue;
        const matched = findScholarGuideForItem(item, loadedGuides);
        if (matched) {
          slot.appendChild(buildScholarLinkRow(matched, go));
        }
      }
    })
    .catch(() => {
      // Keep review screen functional if Scholar shards are unavailable offline.
    });
}

