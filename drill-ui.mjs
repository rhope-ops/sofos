/**
 * Dedicated SRS Drill screen for Sofos with spaced-repetition intervals,
 * Saved Questions (labeled Question / Answer), and an interactive step-by-step
 * tutorial explaining every button and setting on first visit (replayable anytime).
 */

import { el, arrowButton, buildSubScreenBar } from './setup-ui.mjs';
import { isEditableTarget } from './cards-ui.mjs';
import { deriveDecks } from './flashcards.mjs';
import { shuffleList } from './presentation.mjs';
import { loadGlossary } from './data-load.mjs';
import { loadSavedCards, toggleSavedCard } from './storage.mjs';
import { getSettings, saveSettings } from './settings.mjs';
import { navigate } from './nav.mjs';
import {
  getDueCards,
  getMasterySummary,
  isDue,
  isKnown,
  loadSrs,
  markKnown,
  previewIntervals,
  rateCard,
} from './srs.mjs';

export const DRILL_TUTORIAL_STEPS = [
  {
    id: 'overview',
    title: 'How SRS Drill Works',
    summary: 'SRS Drill uses spaced repetition to schedule cards based on how well you recall them.',
    bullets: [
      'Cards you miss return sooner so you practice weak spots.',
      'Cards you recall easily wait longer before returning.',
      'The badge shows how many cards are known and how many are due today.',
    ],
    demo: 'overview',
  },
  {
    id: 'filters',
    title: 'Deck Filters',
    summary: 'Use the three filter buttons above the card to control which cards appear.',
    bullets: [
      '<strong>Due Now</strong> shows only cards scheduled for review today.',
      '<strong>Hide Known</strong> skips cards you marked as known.',
      '<strong>Reverse</strong> shows the definition or answer first.',
    ],
    demo: 'filters',
  },
  {
    id: 'rating',
    title: 'Flip and Recall Rating',
    summary: 'Flip the card first, then pick a rating button to schedule the next review.',
    bullets: [
      '<strong>Again</strong> puts the card back 3 spots later in this session.',
      '<strong>Hard</strong> brings the card back sooner than <strong>Good</strong>.',
      '<strong>Good</strong> schedules the standard next interval.',
      '<strong>Easy</strong> pushes the card further out.',
      'The label on each button (such as <strong>Now</strong> or <strong>6d</strong>) shows when the card returns.',
    ],
    demo: 'rating',
  },
  {
    id: 'tools',
    title: 'Deck Tools and Saved Questions',
    summary: 'Use the bottom controls to manage cards and review saved quiz questions.',
    bullets: [
      '<strong>Known</strong> marks a card mastered right away so <strong>Hide Known</strong> skips it.',
      '<strong>Shuffle</strong> randomizes the remaining cards in the deck.',
      '<strong>Saved Questions</strong> holds quiz questions you saved with the Save icon, labeled <strong>Question</strong> and <strong>Answer</strong>.',
    ],
    demo: 'tools',
  },
];

// Render the interactive filter-toggles preview for Tutorial Step 2.
function buildFilterTutorialDemo() {
  const box = el('div', 'drill-tut-demo');
  const row = el('div', 'sofos-pill-row');
  const feedback = el('p', 'drill-tut-feedback', 'Select any filter button above to see what it does.');
  const info = {
    dueOnly: 'Due Now is active: only cards whose review timer reached today stay in the queue.',
    hideKnown: 'Hide Known is active: mastered cards stay out of the queue until you turn this off.',
    reverse: 'Reverse is active: the definition or answer shows on the front so you recall the term.',
  };
  for (const def of [{ key: 'dueOnly', label: 'Due Now' }, { key: 'hideKnown', label: 'Hide Known' }, { key: 'reverse', label: 'Reverse' }]) {
    const btn = el('button', 'sofos-pill', def.label);
    btn.type = 'button';
    btn.dataset.tone = 'blue';
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('aria-pressed') !== 'true';
      btn.classList.toggle('active', next);
      btn.setAttribute('aria-pressed', String(next));
      feedback.textContent = next ? info[def.key] : `${def.label} is off: showing all cards normally.`;
    });
    row.appendChild(btn);
  }
  box.append(row, feedback);
  return box;
}

// Render the interactive flip + 4-rating preview for Tutorial Step 3.
function buildRatingTutorialDemo() {
  const box = el('div', 'drill-tut-demo');
  let flipped = false;
  const cardBtn = el('button', 'tut-mini-card');
  cardBtn.type = 'button';
  cardBtn.setAttribute('aria-pressed', 'false');
  const kicker = el('span', 'label', 'Term');
  const body = el('strong', 'tut-mini-card-body', 'Zero Trust');
  cardBtn.append(kicker, body);

  const feedback = el('p', 'drill-tut-feedback', 'Select the card to flip it, then try a rating button.');
  const rateRow = el('div', 'srs-rate-row');
  const specs = [
    { label: 'Again · Now', tone: 'bad', msg: 'Again: this card returns 3 cards later in this session.' },
    { label: 'Hard · 1d', tone: 'warn', msg: 'Hard: scheduled to return in 1 day (shorter than Good).' },
    { label: 'Good · 6d', tone: 'blue', msg: 'Good: scheduled to return in 6 days on the standard curve.' },
    { label: 'Easy · 12d', tone: 'good', msg: 'Easy: scheduled 12 days out because recall was effortless.' },
  ];
  const rateBtns = specs.map((s) => {
    const b = el('button', 'small sofos-btn', s.label);
    b.type = 'button';
    b.dataset.tone = s.tone;
    b.disabled = true;
    b.addEventListener('click', () => { feedback.textContent = s.msg; });
    rateRow.appendChild(b);
    return b;
  });

  cardBtn.addEventListener('click', () => {
    flipped = !flipped;
    cardBtn.setAttribute('aria-pressed', String(flipped));
    kicker.textContent = flipped ? 'Definition' : 'Term';
    body.textContent = flipped ? 'Verify every requester and device per session before granting access.' : 'Zero Trust';
    for (const b of rateBtns) b.disabled = !flipped;
    if (flipped) feedback.textContent = 'Now select Again, Hard, Good, or Easy to see what each interval does.';
  });

  box.append(cardBtn, rateRow, feedback);
  return box;
}

// Build a single SRS Drill tutorial step panel with interactive demo and Back/Next navigation.
function buildDrillTutorialPanel(stepIndex, onStep, onFinish) {
  const step = DRILL_TUTORIAL_STEPS[stepIndex];
  const panel = el('section', 'panel drill-tut-panel');
  panel.dataset.stepId = step.id;

  const head = el('div', 'drill-tut-head');
  head.appendChild(el('span', 'label', `SRS Drill Guide · ${stepIndex + 1} of ${DRILL_TUTORIAL_STEPS.length}`));
  const closeBtn = el('button', 'small sofos-btn', 'Close');
  closeBtn.type = 'button';
  closeBtn.addEventListener('click', onFinish);
  head.appendChild(closeBtn);

  const list = el('ul', 'drill-tut-list');
  for (const item of step.bullets) {
    const li = el('li', '');
    li.innerHTML = item;
    list.appendChild(li);
  }

  panel.append(head, el('h1', 'sofos-h1', step.title), el('p', 'sofos-body', step.summary), list);
  if (step.demo === 'filters') panel.appendChild(buildFilterTutorialDemo());
  if (step.demo === 'rating') panel.appendChild(buildRatingTutorialDemo());

  const nav = el('div', 'navrow drill-tut-nav');
  const backBtn = arrowButton('sofos-btn', 'Back', 'back');
  backBtn.disabled = stepIndex === 0;
  backBtn.addEventListener('click', () => onStep(stepIndex - 1));
  const isLast = stepIndex === DRILL_TUTORIAL_STEPS.length - 1;
  const nextBtn = arrowButton('primary sofos-btn sofos-btn-primary', isLast ? 'Start Drill' : 'Next', 'next');
  nextBtn.addEventListener('click', () => (isLast ? onFinish() : onStep(stepIndex + 1)));
  nav.append(backBtn, nextBtn);
  panel.appendChild(nav);
  return panel;
}

// Render the interactive step-by-step SRS Drill Tutorial with keyboard navigation.
function renderDrillTutorial(container, onFinish) {
  let stepIndex = 0;
  const wrap = el('section', 'sofos-screen sofos-drill-tutorial');

  // Persist tutorial completion and remove the keyboard listener.
  const finish = () => {
    globalThis.document?.removeEventListener('keydown', onKeyDown);
    saveSettings({ drillTutorialSeen: true });
    onFinish();
  };

  // Render the requested tutorial step index.
  const goToStep = (nextIdx) => {
    stepIndex = Math.max(0, Math.min(DRILL_TUTORIAL_STEPS.length - 1, nextIdx));
    wrap.innerHTML = '';
    wrap.appendChild(buildDrillTutorialPanel(stepIndex, goToStep, finish));
  };

  // Support Escape, ArrowLeft, and ArrowRight keyboard navigation while mounted.
  const onKeyDown = (e) => {
    if (!wrap.isConnected) { globalThis.document?.removeEventListener('keydown', onKeyDown); return; }
    if (isEditableTarget(e.target)) return;
    if (e.key === 'Escape') { e.preventDefault(); finish(); }
    else if (e.key === 'ArrowRight' && stepIndex < DRILL_TUTORIAL_STEPS.length - 1) { e.preventDefault(); goToStep(stepIndex + 1); }
    else if (e.key === 'ArrowLeft' && stepIndex > 0) { e.preventDefault(); goToStep(stepIndex - 1); }
  };

  globalThis.document?.addEventListener('keydown', onKeyDown);
  goToStep(0);
  container.appendChild(wrap);
}

// Render the SRS Drill deck selection grid with uniform deck badges and Guide action.
function renderDrillDeckPicker(container, decks, onSelect, onOpenTutorial) {
  const srsMap = loadSrs();
  const now = Date.now();
  const wrap = el('section', 'sofos-screen sofos-drill-picker');
  const helpBtn = el('button', 'small sofos-btn', 'How Drill Works');
  helpBtn.type = 'button';
  helpBtn.dataset.tone = 'blue';
  helpBtn.addEventListener('click', onOpenTutorial);
  wrap.appendChild(buildSubScreenBar('', null, { rightActions: [helpBtn] }));

  const head = el('div', 'page-head');
  head.append(
    el('p', 'label', 'Spaced Repetition'),
    el('h1', 'sofos-h1', 'SRS Drill'),
    el('p', 'lede sofos-lead', 'Spaced-repetition recall decks with review intervals and saved quiz questions.'),
  );
  wrap.appendChild(head);

  const grid = el('div', 'type-grid sofos-card-grid');
  for (const deck of decks) {
    const summary = getMasterySummary(deck.cards, now, srsMap);
    const card = el('article', 'mode-tile sofos-deck-card');
    const top = el('div', 'sofos-deck-head');
    top.appendChild(el('h2', 'sofos-h2', deck.title));
    const countTag = el('span', 'tag sofos-badge', `${deck.cards.length} ${deck.cards.length === 1 ? 'card' : 'cards'}`);
    countTag.dataset.tone = 'blue';
    top.appendChild(countTag);
    card.appendChild(top);
    card.appendChild(el('p', 'sofos-muted', deck.description));
    if (deck.cards.length > 0) card.appendChild(el('p', 'sofos-muted', `${summary.known} known · ${summary.due} due`));
    const btn = el('button', 'primary sofos-btn sofos-btn-primary', 'Start Drill');
    btn.type = 'button';
    btn.disabled = deck.cards.length === 0;
    btn.addEventListener('click', () => onSelect(deck));
    card.appendChild(btn);
    grid.appendChild(card);
  }
  wrap.appendChild(grid);
  container.appendChild(wrap);
}

// Build Flip->Rate swapped controls, Known toggle, Previous/Next, and deck tools.
function buildDrillStageControls(isSavedDeck, handlers) {
  const frag = document.createDocumentFragment();
  const flipBtn = el('button', 'primary sofos-btn sofos-btn-primary drill-flip-btn', 'Flip Card (Space)');
  flipBtn.type = 'button';
  flipBtn.dataset.tone = 'blue';
  flipBtn.addEventListener('click', handlers.onFlip);

  const rateHint = el('p', 'sofos-muted cards-rate-hint', 'Rate recall (1–4)');
  rateHint.hidden = true;
  const rateRow = el('div', 'srs-rate-row');
  rateRow.hidden = true;

  // Create one rating button wired to handlers.onRate.
  const makeRateBtn = (label, tone, rating) => {
    const btn = el('button', 'small sofos-btn', label);
    btn.type = 'button';
    btn.dataset.tone = tone;
    btn.dataset.rating = rating;
    btn.addEventListener('click', () => handlers.onRate(rating));
    return btn;
  };
  const againBtn = makeRateBtn('Again', 'bad', 'again');
  const hardBtn = makeRateBtn('Hard', 'warn', 'hard');
  const goodBtn = makeRateBtn('Good', 'blue', 'good');
  const easyBtn = makeRateBtn('Easy', 'good', 'easy');
  rateRow.append(againBtn, hardBtn, goodBtn, easyBtn);

  const navRow = el('div', 'navrow actions');
  const prevBtn = arrowButton('sofos-btn', 'Previous', 'back');
  const nextBtn = arrowButton('sofos-btn', 'Next', 'next');
  prevBtn.addEventListener('click', handlers.onPrev);
  nextBtn.addEventListener('click', handlers.onNext);
  navRow.append(prevBtn, nextBtn);

  const toolRow = el('div', 'tool-row');
  const knownBtn = el('button', 'small sofos-btn', 'Known');
  knownBtn.type = 'button';
  knownBtn.dataset.tone = 'good';
  knownBtn.addEventListener('click', handlers.onToggleKnown);
  const shuffleBtn = el('button', 'small sofos-btn', 'Shuffle');
  shuffleBtn.type = 'button';
  shuffleBtn.addEventListener('click', handlers.onShuffle);
  toolRow.append(knownBtn, shuffleBtn);

  let deleteBtn = null;
  if (isSavedDeck) {
    deleteBtn = el('button', 'small sofos-btn', 'Delete Saved Question');
    deleteBtn.type = 'button';
    deleteBtn.dataset.tone = 'bad';
    deleteBtn.addEventListener('click', handlers.onDeleteSaved);
    toolRow.appendChild(deleteBtn);
  }
  frag.append(flipBtn, rateHint, rateRow, navRow, toolRow);
  return { frag, flipBtn, rateHint, rateRow, prevBtn, nextBtn, againBtn, hardBtn, goodBtn, easyBtn, knownBtn, shuffleBtn, deleteBtn };
}

// Build the Deck Complete summary panel shown after rating the final card in a drill session.
function buildDrillCompletePanel(onStudyAgain, onBackToDecks) {
  const box = el('section', 'panel cards-complete-box');
  box.dataset.tone = 'good';
  box.hidden = true;
  box.appendChild(el('h2', 'sofos-h2', 'Deck complete!'));
  const summaryEl = el('p', 'sofos-body', '');
  const actions = el('div', 'navrow actions');
  const againBtn = el('button', 'primary sofos-btn sofos-btn-primary', 'Drill Again');
  againBtn.type = 'button';
  againBtn.addEventListener('click', onStudyAgain);
  const backBtn = el('button', 'sofos-btn', 'Back to Decks');
  backBtn.type = 'button';
  backBtn.addEventListener('click', onBackToDecks);
  actions.append(againBtn, backBtn);
  box.append(summaryEl, actions);
  return { box, summaryEl };
}

// Populate clickable Scholar Guide and Glossary chips inside the card's reserved bottom footer on flip.
function syncDrillBackLinks(linksRow, card, showBack, onNavigate) {
  linksRow.innerHTML = '';
  const hasLinks = Boolean(showBack && (card?.scholarId || card?.glossaryId));
  linksRow.classList.toggle('is-visible', hasLinks);
  linksRow.setAttribute('aria-hidden', String(!hasLinks));
  if (!hasLinks) return;
  if (card.scholarId) {
    const sBtn = el('button', 'small sofos-btn', 'Scholar Guide');
    sBtn.type = 'button';
    sBtn.dataset.tone = 'scholar';
    sBtn.addEventListener('click', (e) => { e.stopPropagation(); onNavigate('scholar', { guideId: card.scholarId, returnTo: 'drill' }); });
    linksRow.appendChild(sBtn);
  }
  if (card.glossaryId) {
    const gBtn = el('button', 'small sofos-btn', 'Glossary');
    gBtn.type = 'button';
    gBtn.dataset.tone = 'blue';
    gBtn.addEventListener('click', (e) => { e.stopPropagation(); onNavigate('glossary', { entryId: card.glossaryId, returnTo: 'drill' }); });
    linksRow.appendChild(gBtn);
  }
}

// Re-queue a card rated "again" 3 positions later (or at the end) so it returns in this session.
function requeueAgainCard(cards, index) {
  if (!cards.length) return { nextCards: cards, nextIndex: 0 };
  const nextCards = cards.slice();
  const [card] = nextCards.splice(index, 1);
  if (!card) return { nextCards, nextIndex: Math.min(index, Math.max(0, nextCards.length - 1)) };
  nextCards.splice(Math.min(nextCards.length, index + 3), 0, card);
  return { nextCards, nextIndex: nextCards.length > 0 ? Math.min(index, nextCards.length - 1) : 0 };
}

// Rebuild the active drill card queue based on dueOnly, hideKnown, and shuffle state.
function rebuildDrillQueue(st, keepCardId = null) {
  const srsMap = loadSrs();
  const now = Date.now();
  let list = st.dueOnly
    ? (st.isShuffled ? st.orderedBase.filter((c) => isDue(c.id, now, srsMap)) : getDueCards(st.orderedBase, now, srsMap))
    : st.orderedBase.slice();
  if (st.hideKnown) list = list.filter((c) => !isKnown(c.id, srsMap));
  st.cards = list;
  const nextIdx = keepCardId ? st.cards.findIndex((c) => c.id === keepCardId) : -1;
  st.index = nextIdx >= 0 ? nextIdx : Math.min(st.index, Math.max(0, st.cards.length - 1));
  st.flipped = false;
}

// Advance or requeue the drill state after a recall rating is recorded.
function applyDrillRatingAdvance(st, rating) {
  st.ratedCount += 1;
  if (rating === 'again') {
    const rq = requeueAgainCard(st.cards, st.index);
    st.cards = rq.nextCards;
    st.index = rq.nextIndex;
    st.flipped = false;
    return;
  }
  if (st.dueOnly || (st.hideKnown && st.cards[st.index] && isKnown(st.cards[st.index].id))) {
    st.cards.splice(st.index, 1);
    if (st.cards.length === 0) st.completed = true;
    else st.index = Math.min(st.index, st.cards.length - 1);
    st.flipped = false;
    return;
  }
  if (st.index >= st.cards.length - 1) st.completed = true;
  else st.index += 1;
  st.flipped = false;
}

// Build the filter toggle row (Due Now, Hide Known, Reverse) with neutral inactive borders.
function buildDrillFilterRow(onToggle) {
  const filterRow = el('div', 'sofos-pill-row');
  filterRow.dataset.tone = 'blue';
  const defs = [
    { key: 'dueOnly', label: 'Due Now', tip: 'Show only cards due for review today' },
    { key: 'hideKnown', label: 'Hide Known', tip: 'Hide cards marked as known' },
    { key: 'reverse', label: 'Reverse', tip: 'Show the definition or answer first' },
  ];
  const btns = {};
  for (const def of defs) {
    const b = el('button', 'sofos-pill', def.label);
    b.type = 'button';
    b.title = def.tip;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => onToggle(def.key));
    btns[def.key] = b;
    filterRow.appendChild(b);
  }
  return { filterRow, btns };
}

// Build the keyboard handler for the SRS Drill stage (Space flip, 1-4 rate, K known, arrows nav).
function createDrillKeyHandler(st, actions) {
  // Dispatch shortcuts while the drill stage is mounted and focus is outside inputs.
  return function onKeyDown(e) {
    if (!st.wrap.isConnected) { actions.cleanup(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditableTarget(e.target) || isEditableTarget(globalThis.document?.activeElement)) return;
    if (!st.cards.length || st.completed) return;

    if (e.code === 'Space' || e.key === ' ') { e.preventDefault(); actions.flip(); }
    else if (['1', '2', '3', '4'].includes(e.key)) {
      e.preventDefault();
      if (!st.flipped) actions.flip();
      else actions.rate(['again', 'hard', 'good', 'easy'][Number(e.key) - 1]);
    } else if (e.key === 'k' || e.key === 'K') { e.preventDefault(); actions.toggleKnown(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); actions.prev(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); actions.nextOnly(); }
  };
}

// Compute the front/back face label so Saved Questions say Question/Answer and glossary decks say Term/Definition.
function getDrillFaceLabel(isSavedDeck, reverse, flipped) {
  const frontWord = isSavedDeck ? 'Question' : 'Term';
  const backWord = isSavedDeck ? 'Answer' : 'Definition';
  const showBack = reverse ? !flipped : flipped;
  return showBack ? backWord : frontWord;
}

// Disable and hide drill stage flip/rating controls when empty or complete.
function setInactiveDrillUi(ui, rateBtns, counterText) {
  ui.counter.textContent = counterText;
  ui.flipBox.hidden = true;
  ui.ctrls.flipBtn.hidden = true;
  ui.ctrls.rateRow.hidden = true;
  ui.ctrls.rateHint.hidden = true;
  for (const b of [...rateBtns, ui.ctrls.prevBtn, ui.ctrls.knownBtn, ui.ctrls.shuffleBtn]) b.disabled = true;
  if (ui.ctrls.deleteBtn) ui.ctrls.deleteBtn.disabled = true;
  ui.ctrls.nextBtn.querySelector('.lbl').firstChild.nodeValue = 'Finish';
}

// Sync flip/rating swap, face labels, back-links, and empty/complete panels from drill stage state.
function syncDrillStageUi(st, ui, onNavigate) {
  const srsMap = loadSrs();
  const summary = getMasterySummary(st.baseCards, Date.now(), srsMap);
  ui.masteryTag.textContent = `${summary.known} known · ${summary.due} due`;
  const rateBtns = [ui.ctrls.againBtn, ui.ctrls.hardBtn, ui.ctrls.goodBtn, ui.ctrls.easyBtn];

  if (st.completed) {
    ui.emptyBox.hidden = true;
    ui.completePanel.summaryEl.textContent = `${st.ratedCount} ${st.ratedCount === 1 ? 'card' : 'cards'} reviewed · ${summary.known} known · ${summary.due} due.`;
    ui.completePanel.box.hidden = false;
    setInactiveDrillUi(ui, rateBtns, `${st.ratedCount} done`);
    return;
  }
  ui.completePanel.box.hidden = true;
  if (st.cards.length === 0) { ui.emptyBox.hidden = false; setInactiveDrillUi(ui, rateBtns, '0 / 0'); return; }

  ui.emptyBox.hidden = true;
  ui.flipBox.hidden = false;
  ui.ctrls.knownBtn.disabled = false;
  ui.ctrls.shuffleBtn.disabled = false;
  if (ui.ctrls.deleteBtn) ui.ctrls.deleteBtn.disabled = false;

  const card = st.cards[st.index];
  const cardKnown = isKnown(card.id, srsMap);
  const iv = previewIntervals(card.id, srsMap);
  ui.ctrls.againBtn.textContent = `Again · ${iv.again}`;
  ui.ctrls.hardBtn.textContent = `Hard · ${iv.hard}`;
  ui.ctrls.goodBtn.textContent = `Good · ${iv.good}`;
  ui.ctrls.easyBtn.textContent = `Easy · ${iv.easy}`;
  ui.ctrls.flipBtn.hidden = st.flipped;
  ui.ctrls.rateRow.hidden = !st.flipped;
  ui.ctrls.rateHint.hidden = !st.flipped;
  for (const b of rateBtns) b.disabled = !st.flipped;

  ui.counter.textContent = `${st.index + 1} / ${st.cards.length}`;
  const showBack = st.reverse ? !st.flipped : st.flipped;
  ui.sideLabel.textContent = getDrillFaceLabel(st.isSavedDeck, st.reverse, st.flipped);
  const faceText = showBack ? card.back : card.front;
  ui.cardBody.textContent = faceText;
  ui.cardBody.classList.toggle('is-long-face', showBack || st.isSavedDeck || String(faceText || '').length > 80);
  ui.flipBox.classList.toggle('is-flipped', st.flipped);
  ui.ctrls.knownBtn.textContent = cardKnown ? 'Known ✓' : 'Known';
  ui.ctrls.knownBtn.setAttribute('aria-pressed', String(cardKnown));
  ui.ctrls.prevBtn.disabled = st.index === 0;
  ui.ctrls.nextBtn.querySelector('.lbl').firstChild.nodeValue = st.index >= st.cards.length - 1 ? 'Finish' : 'Next';
  syncDrillBackLinks(ui.backLinksRow, card, st.flipped, onNavigate);
}

// Build a uniform top breadcrumb bar (← All Decks | Guide) plus compact deck metadata strip.
function buildDrillStageHeader(deckTitle, onBack, onOpenTutorial) {
  const helpBtn = el('button', 'small sofos-btn', 'Guide');
  helpBtn.type = 'button';
  helpBtn.title = 'How Drill Works';
  helpBtn.setAttribute('aria-label', 'Guide: How Drill Works');
  helpBtn.addEventListener('click', onOpenTutorial);
  const topBar = buildSubScreenBar('Decks', onBack, { backLabel: 'All Decks', rightActions: [helpBtn] });

  const metaRow = el('div', 'drill-meta');
  const masteryTag = el('span', 'tag sofos-badge', '');
  masteryTag.dataset.tone = 'scholar';
  const counter = el('span', 'tag sofos-badge', '');
  metaRow.append(el('span', 'tag', deckTitle), counter, masteryTag);
  return { topBar, metaRow, masteryTag, counter };
}

// Build the action callbacks wired to SRS Drill stage controls and keyboard shortcuts.
function buildDrillHandlers(st, deck, exitStage, sync) {
  // Toggle known mastery on the active card.
  const toggleKnown = () => {
    const card = st.cards[st.index];
    if (!card) return;
    const nextKnown = !isKnown(card.id);
    markKnown(card.id, nextKnown, Date.now());
    if (st.hideKnown && nextKnown) rebuildDrillQueue(st, null);
    sync();
  };
  return {
    onFlip: () => { if (st.cards.length && !st.completed) { st.flipped = !st.flipped; sync(); } },
    onPrev: () => { if (st.cards.length) { st.index = Math.max(0, st.index - 1); st.flipped = false; sync(); } },
    onNext: () => {
      if (!st.cards.length || st.completed || st.index >= st.cards.length - 1) { exitStage(); return; }
      st.index += 1; st.flipped = false; sync();
    },
    onRate: (rating) => {
      const card = st.cards[st.index];
      if (!card || !st.flipped) return;
      rateCard(card.id, rating, Date.now());
      applyDrillRatingAdvance(st, rating);
      sync();
    },
    onToggleKnown: toggleKnown,
    onShuffle: () => {
      if (!st.orderedBase.length) return;
      st.orderedBase = shuffleList(st.orderedBase);
      st.isShuffled = true; st.completed = false; st.index = 0;
      rebuildDrillQueue(st, null);
      sync();
    },
    onDeleteSaved: () => {
      const card = st.cards[st.index];
      if (!card || !st.isSavedDeck) return;
      toggleSavedCard(card);
      st.baseCards = st.baseCards.filter((c) => c.id !== card.id);
      st.orderedBase = st.orderedBase.filter((c) => c.id !== card.id);
      deck.cards = st.baseCards.slice();
      rebuildDrillQueue(st, null);
      if (st.baseCards.length === 0) { exitStage(); return; }
      sync();
    },
  };
}

// Build the empty-filter notice box with a one-tap Show All Cards reset button.
function buildDrillEmptyBox(st, filters, sync) {
  const emptyBox = el('div', 'panel sofos-empty');
  emptyBox.hidden = true;
  const resetFilterBtn = el('button', 'small sofos-btn', 'Show All Cards');
  resetFilterBtn.type = 'button';
  resetFilterBtn.addEventListener('click', () => {
    st.dueOnly = false; st.hideKnown = false; st.completed = false;
    for (const k of ['dueOnly', 'hideKnown']) { filters.btns[k].classList.remove('active'); filters.btns[k].setAttribute('aria-pressed', 'false'); }
    rebuildDrillQueue(st, null);
    sync();
  });
  emptyBox.append(el('p', 'sofos-body', 'No cards match the current filter.'), resetFilterBtn);
  return emptyBox;
}

// Build the flip card shell with clickable face button and reserved inside-card back-links footer.
function buildDrillFlipCard(initialLabel, onFlip) {
  const flipBox = el('div', 'flash-card sofos-flip-card');
  const flipFace = el('button', 'sofos-flip-face');
  flipFace.type = 'button';
  flipFace.setAttribute('aria-live', 'polite');
  const sideLabel = el('span', 'sofos-flip-label', initialLabel);
  const cardBody = el('div', 'sofos-flip-body', '');
  flipFace.append(sideLabel, cardBody);
  flipFace.addEventListener('click', onFlip);
  const backLinksRow = el('div', 'cards-back-links');
  backLinksRow.setAttribute('aria-hidden', 'true');
  flipBox.append(flipFace, backLinksRow);
  flipBox.addEventListener('click', (e) => {
    if (!e.target.closest?.('.cards-back-links') && !e.target.closest?.('.sofos-flip-face')) onFlip();
  });
  return { flipBox, sideLabel, cardBody, backLinksRow };
}

// Render the interactive SRS Drill stage for a deck.
function renderDrillStage(container, deck, onBack, onOpenTutorial) {
  const isSavedDeck = deck.id === 'saved';
  const wrap = el('section', 'sofos-screen sofos-drill-stage');
  wrap.appendChild(el('h1', 'sr-only', `${deck.title} SRS Drill`));
  const st = {
    wrap, isSavedDeck, baseCards: deck.cards.slice(), orderedBase: deck.cards.slice(), cards: deck.cards.slice(),
    index: 0, flipped: false, dueOnly: false, hideKnown: false, reverse: false, isShuffled: false, completed: false, ratedCount: 0,
  };

  let onKeyDown = null;
  // Remove active keyboard listener on navigation or exit.
  const cleanupKeyHandler = () => { if (onKeyDown) globalThis.document?.removeEventListener('keydown', onKeyDown); };
  // Exit the drill stage back to the deck picker.
  const exitStage = () => { cleanupKeyHandler(); onBack(); };
  const hdr = buildDrillStageHeader(deck.title, exitStage, () => { cleanupKeyHandler(); onOpenTutorial(); });

  const filters = buildDrillFilterRow((key) => {
    const curId = st.cards[st.index]?.id || null;
    st[key] = !st[key];
    filters.btns[key].classList.toggle('active', st[key]);
    filters.btns[key].setAttribute('aria-pressed', String(st[key]));
    st.completed = false;
    if (key === 'reverse') st.flipped = false; else rebuildDrillQueue(st, curId);
    sync();
  });

  const emptyBox = buildDrillEmptyBox(st, filters, () => sync());
  const completePanel = buildDrillCompletePanel(() => {
    st.completed = false; st.ratedCount = 0; st.index = 0; rebuildDrillQueue(st, null); sync();
  }, exitStage);
  const cardUi = buildDrillFlipCard(getDrillFaceLabel(isSavedDeck, false, false), () => { st.flipped = !st.flipped; sync(); });

  // Sync visible card face, intervals, mastery badge, and controls.
  const sync = () => syncDrillStageUi(st, ui, (scr, params) => { cleanupKeyHandler(); navigate(scr, params); });
  const handlers = buildDrillHandlers(st, deck, exitStage, sync);
  const ctrls = buildDrillStageControls(isSavedDeck, handlers);
  const ui = { masteryTag: hdr.masteryTag, counter: hdr.counter, emptyBox, completePanel, ...cardUi, ctrls };

  wrap.append(hdr.topBar, hdr.metaRow, filters.filterRow, emptyBox, completePanel.box, cardUi.flipBox, ctrls.frag, el('p', 'sofos-muted', 'Shortcuts: Space flip · 1–4 rate · K toggle known · ← / → prev / next'));
  onKeyDown = createDrillKeyHandler(st, {
    cleanup: cleanupKeyHandler,
    flip: () => { st.flipped = !st.flipped; sync(); },
    rate: (r) => { const c = st.cards[st.index]; if (c) { rateCard(c.id, r, Date.now()); applyDrillRatingAdvance(st, r); sync(); } },
    toggleKnown: handlers.onToggleKnown,
    prev: handlers.onPrev,
    nextOnly: () => { if (st.index < st.cards.length - 1) { st.index += 1; st.flipped = false; sync(); } },
  });
  globalThis.document?.addEventListener('keydown', onKeyDown);
  sync();
  container.appendChild(wrap);
}

// Refresh the Saved Questions deck descriptor from local storage.
function buildSavedQuestionsDeck() {
  const saved = loadSavedCards();
  return {
    id: 'saved',
    title: 'Saved Questions',
    description: saved.length
      ? 'Quiz questions you saved for spaced-repetition review (Question / Answer).'
      : 'Use the Save icon on any quiz question to add it here.',
    cards: saved,
  };
}

/**
 * Render the dedicated SRS Drill screen, auto-opening its interactive tutorial on first visit.
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params }.
 */
export async function renderDrillScreen(container, ctx = {}) {
  container.innerHTML = '';
  const glossary = await loadGlossary();
  const savedDeck = buildSavedQuestionsDeck();
  const derived = deriveDecks(glossary);
  const decks = savedDeck.cards.length ? [savedDeck, ...derived] : [...derived, savedDeck];

  // Show the interactive Drill Tutorial, then return to the deck picker or active deck.
  const openTutorial = (returnToDeck = null) => {
    container.innerHTML = '';
    renderDrillTutorial(container, () => (returnToDeck && returnToDeck.cards.length > 0 ? openDeck(returnToDeck) : showPicker()));
    globalThis.scrollTo?.(0, 0);
  };

  // Show the SRS Drill deck picker with links to simple Flashcards and Glossary inside the screen section.
  const showPicker = () => {
    Object.assign(savedDeck, buildSavedQuestionsDeck());
    container.innerHTML = '';
    renderDrillDeckPicker(container, decks, openDeck, () => openTutorial(null));
    const pickerSec = container.querySelector('.sofos-drill-picker') || container;
    const foot = el('div', 'actions sofos-action-row');
    const cardsBtn = el('button', 'small sofos-btn', 'Switch to Flashcards');
    cardsBtn.type = 'button';
    cardsBtn.addEventListener('click', () => navigate('cards'));
    const glossBtn = el('button', 'small sofos-btn', 'Open Full Glossary');
    glossBtn.type = 'button';
    glossBtn.addEventListener('click', () => navigate('glossary'));
    foot.append(cardsBtn, glossBtn);
    pickerSec.appendChild(foot);
    globalThis.scrollTo?.(0, 0);
  };

  // Open a specific deck in the SRS Drill stage.
  const openDeck = (deck) => {
    container.innerHTML = '';
    renderDrillStage(container, deck, showPicker, () => openTutorial(deck));
    globalThis.scrollTo?.(0, 0);
  };

  const presetId = ctx?.params?.deckId;
  const preset = presetId ? decks.find((d) => d.id === presetId && d.cards.length > 0) : null;
  if (!getSettings().drillTutorialSeen) { openTutorial(preset); return; }
  if (preset) { openDeck(preset); return; }
  showPicker();
}
