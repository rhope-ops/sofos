/**
 * Rapid-drill Flashcards screen for Sofos. Renders auto-derived flip-card
 * decks built directly from glossary.json (SY0-801 Acronyms, Ports & Protocols,
 * Recovery & Risk Metrics, and domain-filtered drills; no cards.json).
 */

import { el, arrowButton } from './setup-ui.mjs';
import { deriveDecks } from './flashcards.mjs';
import { shuffleList } from './presentation.mjs';
import { loadGlossary } from './data-load.mjs';
import { loadSavedCards, toggleSavedCard } from './storage.mjs';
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

function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = String(target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable);
}

// Render the deck selection grid when no deck is currently open.
function renderDeckPicker(container, decks, onSelect) {
  const srsMap = loadSrs();
  const now = Date.now();
  const wrap = el('section', 'sofos-screen sofos-cards-picker');
  const head = el('div', 'page-head');
  head.appendChild(el('p', 'label', 'Auto-Derived from Glossary'));
  head.appendChild(el('h1', 'sofos-h1', 'Rapid-Drill Flashcards'));
  head.appendChild(el('p', 'lede sofos-lead', 'Spaced-repetition decks derived automatically from the SY0-801 glossary.'));
  wrap.appendChild(head);

  const grid = el('div', 'type-grid sofos-card-grid');
  for (const deck of decks) {
    const summary = getMasterySummary(deck.cards, now, srsMap);
    const card = el('article', 'mode-tile sofos-deck-card');
    const top = el('div', 'sofos-row-between');
    top.appendChild(el('h2', 'sofos-h2', deck.title));
    const countTag = el('span', 'tag sofos-badge', `${deck.cards.length} ${deck.cards.length === 1 ? 'card' : 'cards'}`);
    countTag.dataset.tone = 'blue';
    top.appendChild(countTag);
    card.appendChild(top);
    card.appendChild(el('p', 'sofos-muted', deck.description));
    if (deck.cards.length > 0) {
      card.appendChild(el('p', 'sofos-muted', `${summary.known} known · ${summary.due} due`));
    }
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

// Build SRS rating buttons (Again / Hard / Good / Easy), Known toggle, Previous/Next, and deck tools.
function buildCardStageControls(isSavedDeck, handlers) {
  const frag = document.createDocumentFragment();
  const rateHint = el('p', 'sofos-muted cards-rate-hint', 'Flip card to rate (Space)');

  const rateRow = el('div', 'srs-rate-row');
  // Build one SRS rating button wired to handlers.onRate.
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
  const nextBtn = arrowButton('primary sofos-btn sofos-btn-primary', 'Next', 'next');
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
    deleteBtn = el('button', 'small sofos-btn', 'Delete Saved Card');
    deleteBtn.type = 'button';
    deleteBtn.dataset.tone = 'bad';
    deleteBtn.addEventListener('click', handlers.onDeleteSaved);
    toolRow.appendChild(deleteBtn);
  }

  frag.append(rateHint, rateRow, navRow, toolRow);
  return { frag, rateHint, prevBtn, nextBtn, againBtn, hardBtn, goodBtn, easyBtn, knownBtn, shuffleBtn, deleteBtn };
}

// Build the Deck Complete summary panel shown after rating the final card in a session.
function buildDeckCompletePanel(onStudyAgain, onBackToDecks) {
  const box = el('section', 'panel cards-complete-box');
  box.dataset.tone = 'good';
  box.hidden = true;
  box.appendChild(el('h2', 'sofos-h2', 'Deck complete!'));
  const summaryEl = el('p', 'sofos-body', '');
  const actions = el('div', 'navrow actions');
  const againBtn = el('button', 'primary sofos-btn sofos-btn-primary', 'Study Again');
  againBtn.type = 'button';
  againBtn.addEventListener('click', onStudyAgain);
  const backBtn = el('button', 'sofos-btn', 'Back to Decks');
  backBtn.type = 'button';
  backBtn.addEventListener('click', onBackToDecks);
  actions.append(againBtn, backBtn);
  box.append(summaryEl, actions);
  return { box, summaryEl };
}

// Populate clickable Scholar Guide and Glossary chips beneath the card when the back face is visible.
function syncCardBackLinks(linksRow, card, showBack, onNavigate) {
  linksRow.innerHTML = '';
  if (!showBack || (!card?.scholarId && !card?.glossaryId)) {
    linksRow.hidden = true;
    return;
  }
  if (card.scholarId) {
    const sBtn = el('button', 'small sofos-btn', 'Scholar Guide');
    sBtn.type = 'button';
    sBtn.dataset.tone = 'scholar';
    sBtn.addEventListener('click', () => onNavigate('scholar', { guideId: card.scholarId, returnTo: 'cards' }));
    linksRow.appendChild(sBtn);
  }
  if (card.glossaryId) {
    const gBtn = el('button', 'small sofos-btn', 'Glossary');
    gBtn.type = 'button';
    gBtn.dataset.tone = 'blue';
    gBtn.addEventListener('click', () => onNavigate('glossary', { entryId: card.glossaryId, returnTo: 'cards' }));
    linksRow.appendChild(gBtn);
  }
  linksRow.hidden = false;
}

// Re-queue a card rated "again" 3 positions later (or at the end of the queue) so it returns in this session.
function requeueAgainCard(cards, index) {
  if (!cards.length) return { nextCards: cards, nextIndex: 0 };
  const nextCards = cards.slice();
  const [card] = nextCards.splice(index, 1);
  if (!card) return { nextCards, nextIndex: Math.min(index, Math.max(0, nextCards.length - 1)) };
  const targetIdx = Math.min(nextCards.length, index + 3);
  nextCards.splice(targetIdx, 0, card);
  const nextIndex = nextCards.length > 0 ? Math.min(index, nextCards.length - 1) : 0;
  return { nextCards, nextIndex };
}

// Build the filter toggle row (Due Now, Hide Known, Reverse) for a flashcard stage.
function buildCardFilterRow(onToggle) {
  const filterRow = el('div', 'sofos-pill-row');
  const defs = [
    { key: 'dueOnly', label: 'Due Now' },
    { key: 'hideKnown', label: 'Hide Known' },
    { key: 'reverse', label: 'Reverse' },
  ];
  const btns = {};
  for (const def of defs) {
    const b = el('button', 'sofos-pill', def.label);
    b.type = 'button';
    b.dataset.tone = 'blue';
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => onToggle(def.key));
    btns[def.key] = b;
    filterRow.appendChild(b);
  }
  return { filterRow, btns };
}

// Build the interactive keyboard handler for the flashcard stage (Space flip, 1-4 rate, K known, arrows nav).
function createCardKeyHandler(st, actions) {
  // Dispatch keyboard shortcuts while the stage is mounted and focus is not inside an input.
  return function onKeyDown(e) {
    if (!st.wrap.isConnected) {
      actions.cleanup();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditableTarget(e.target) || isEditableTarget(globalThis.document?.activeElement)) return;
    if (!st.cards.length || st.completed) return;

    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      actions.flip();
    } else if (['1', '2', '3', '4'].includes(e.key)) {
      e.preventDefault();
      if (!st.flipped) {
        actions.flip();
      } else {
        const ratings = ['again', 'hard', 'good', 'easy'];
        actions.rate(ratings[Number(e.key) - 1]);
      }
    } else if (e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      actions.toggleKnown();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      actions.prev();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      actions.nextOnly();
    }
  };
}

// Disable card stage buttons and hide flip/back-links when empty or deck complete.
function setInactiveStageUi(ui, rateBtns, counterText) {
  ui.counter.textContent = counterText;
  ui.flipBox.hidden = true;
  ui.backLinksRow.hidden = true;
  ui.ctrls.rateHint.textContent = '';
  for (const b of [...rateBtns, ui.ctrls.prevBtn, ui.ctrls.knownBtn, ui.ctrls.shuffleBtn]) b.disabled = true;
  if (ui.ctrls.deleteBtn) ui.ctrls.deleteBtn.disabled = true;
  ui.ctrls.nextBtn.querySelector('.lbl').firstChild.nodeValue = 'Finish';
}

// Sync rating buttons, face typography, back-links, and empty/complete panels from stage state.
function syncCardStageUi(st, ui, onNavigate) {
  const srsMap = loadSrs();
  const summary = getMasterySummary(st.baseCards, Date.now(), srsMap);
  ui.masteryTag.textContent = `${summary.known} known · ${summary.due} due`;
  const rateBtns = [ui.ctrls.againBtn, ui.ctrls.hardBtn, ui.ctrls.goodBtn, ui.ctrls.easyBtn];

  if (st.completed) {
    ui.emptyBox.hidden = true;
    ui.completePanel.summaryEl.textContent = `${st.ratedCount} ${st.ratedCount === 1 ? 'card' : 'cards'} reviewed · ${summary.known} known · ${summary.due} due.`;
    ui.completePanel.box.hidden = false;
    setInactiveStageUi(ui, rateBtns, `${st.ratedCount} done`);
    return;
  }
  ui.completePanel.box.hidden = true;
  if (st.cards.length === 0) {
    ui.emptyBox.hidden = false;
    setInactiveStageUi(ui, rateBtns, '0 / 0');
    return;
  }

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
  for (const b of rateBtns) b.disabled = !st.flipped;
  ui.ctrls.rateHint.textContent = st.flipped ? 'Rate recall (1–4)' : 'Flip card to rate (Space)';

  ui.counter.textContent = `${st.index + 1} / ${st.cards.length}`;
  const showBack = st.reverse ? !st.flipped : st.flipped;
  ui.sideLabel.textContent = st.reverse
    ? (st.flipped ? 'Term — tap to flip back' : 'Definition — tap to flip')
    : (st.flipped ? 'Definition — tap to flip back' : 'Term — tap to flip');
  const faceText = showBack ? card.back : card.front;
  ui.cardBody.textContent = faceText;
  ui.cardBody.classList.toggle('is-long-face', showBack || String(faceText || '').length > 80);
  ui.flipBox.classList.toggle('is-flipped', st.flipped);
  ui.ctrls.knownBtn.textContent = cardKnown ? 'Known ✓' : 'Known';
  ui.ctrls.knownBtn.setAttribute('aria-pressed', String(cardKnown));
  ui.ctrls.prevBtn.disabled = st.index === 0;
  ui.ctrls.nextBtn.querySelector('.lbl').firstChild.nodeValue = st.index >= st.cards.length - 1 ? 'Finish' : 'Next';
  syncCardBackLinks(ui.backLinksRow, card, st.flipped, onNavigate);
}

// Render the interactive flip-card stage for an active flashcard deck.
function renderCardStage(container, deck, onBack) {
  const isSavedDeck = deck.id === 'saved';
  const wrap = el('section', 'sofos-screen sofos-cards-stage');
  const st = {
    wrap,
    baseCards: deck.cards.slice(),
    orderedBase: deck.cards.slice(),
    cards: deck.cards.slice(),
    index: 0,
    flipped: false,
    dueOnly: false,
    hideKnown: false,
    reverse: false,
    isShuffled: false,
    completed: false,
    ratedCount: 0,
  };

  const topBar = el('div', 'study-top');
  const backBtn = el('button', 'small study-end sofos-btn', 'All Decks');
  backBtn.type = 'button';
  const titleTag = el('span', 'tag', deck.title);
  const masteryTag = el('span', 'tag sofos-badge', '');
  masteryTag.dataset.tone = 'scholar';
  const counter = el('span', 'tag sofos-badge', '');
  const metaWrap = el('div', 'meta');
  metaWrap.append(masteryTag, counter);
  topBar.append(backBtn, titleTag, metaWrap);
  wrap.appendChild(topBar);

  let onKeyDown = null;
  function cleanupKeyHandler() {
    if (onKeyDown) globalThis.document?.removeEventListener('keydown', onKeyDown);
  }
  function exitStage() {
    cleanupKeyHandler();
    onBack();
  }
  backBtn.addEventListener('click', exitStage);

  function rebuildQueue(keepCardId = null) {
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

  const filters = buildCardFilterRow((key) => {
    const curId = st.cards[st.index]?.id || null;
    st[key] = !st[key];
    filters.btns[key].classList.toggle('active', st[key]);
    filters.btns[key].setAttribute('aria-pressed', String(st[key]));
    st.completed = false;
    if (key === 'reverse') st.flipped = false;
    else rebuildQueue(curId);
    sync();
  });
  wrap.appendChild(filters.filterRow);

  const emptyBox = el('div', 'panel sofos-empty');
  emptyBox.hidden = true;
  const resetFilterBtn = el('button', 'small sofos-btn', 'Show All Cards');
  resetFilterBtn.type = 'button';
  resetFilterBtn.addEventListener('click', () => {
    st.dueOnly = false;
    st.hideKnown = false;
    st.completed = false;
    for (const k of ['dueOnly', 'hideKnown']) {
      filters.btns[k].classList.remove('active');
      filters.btns[k].setAttribute('aria-pressed', 'false');
    }
    rebuildQueue(null);
    sync();
  });
  emptyBox.append(el('p', 'sofos-body', 'No cards match the current filter.'), resetFilterBtn);
  wrap.appendChild(emptyBox);

  const completePanel = buildDeckCompletePanel(() => {
    st.completed = false;
    st.ratedCount = 0;
    st.index = 0;
    rebuildQueue(null);
    sync();
  }, exitStage);
  wrap.appendChild(completePanel.box);

  const flipBox = el('button', 'flash-card sofos-flip-card');
  flipBox.type = 'button';
  flipBox.setAttribute('aria-live', 'polite');
  const sideLabel = el('span', 'sofos-flip-label', 'Term — tap to flip');
  const cardBody = el('div', 'sofos-flip-body', '');
  flipBox.append(sideLabel, cardBody);
  flipBox.addEventListener('click', () => { st.flipped = !st.flipped; sync(); });
  const backLinksRow = el('div', 'cards-back-links');
  backLinksRow.hidden = true;
  wrap.append(flipBox, backLinksRow);

  function advanceAfterRating(rating) {
    st.ratedCount += 1;
    if (rating === 'again') {
      const rq = requeueAgainCard(st.cards, st.index);
      st.cards = rq.nextCards;
      st.index = rq.nextIndex;
      st.flipped = false;
      sync();
      return;
    }
    if (st.dueOnly || (st.hideKnown && st.cards[st.index] && isKnown(st.cards[st.index].id))) {
      st.cards.splice(st.index, 1);
      if (st.cards.length === 0) st.completed = true;
      else st.index = Math.min(st.index, st.cards.length - 1);
      st.flipped = false;
      sync();
      return;
    }
    if (st.index >= st.cards.length - 1) {
      st.completed = true;
    } else {
      st.index += 1;
    }
    st.flipped = false;
    sync();
  }

  // Toggle known state for the active card (shared by Known button and keyboard K).
  function handleToggleKnown() {
    const card = st.cards[st.index];
    if (!card) return;
    const nextKnown = !isKnown(card.id);
    markKnown(card.id, nextKnown, Date.now());
    if (st.hideKnown && nextKnown) rebuildQueue(null);
    sync();
  }

  const ctrls = buildCardStageControls(isSavedDeck, {
    onPrev: () => { if (!st.cards.length) return; st.index = Math.max(0, st.index - 1); st.flipped = false; sync(); },
    onNext: () => {
      if (!st.cards.length || st.completed || st.index >= st.cards.length - 1) { exitStage(); return; }
      st.index += 1;
      st.flipped = false;
      sync();
    },
    onRate: (rating) => {
      const card = st.cards[st.index];
      if (!card || !st.flipped) return;
      rateCard(card.id, rating, Date.now());
      advanceAfterRating(rating);
    },
    onToggleKnown: handleToggleKnown,
    onShuffle: () => {
      if (!st.orderedBase.length) return;
      st.orderedBase = shuffleList(st.orderedBase);
      st.isShuffled = true;
      st.completed = false;
      st.index = 0;
      rebuildQueue(null);
      sync();
    },
    onDeleteSaved: () => {
      const card = st.cards[st.index];
      if (!card || !isSavedDeck) return;
      toggleSavedCard(card);
      st.baseCards = st.baseCards.filter((c) => c.id !== card.id);
      st.orderedBase = st.orderedBase.filter((c) => c.id !== card.id);
      deck.cards = st.baseCards.slice();
      rebuildQueue(null);
      if (st.baseCards.length === 0) { exitStage(); return; }
      sync();
    },
  });

  const hintLine = el('p', 'sofos-muted', 'Shortcuts: Space flip · 1–4 rate · K toggle known · ← / → prev / next');
  wrap.append(ctrls.frag, hintLine);

  const ui = { masteryTag, counter, emptyBox, completePanel, flipBox, sideLabel, cardBody, backLinksRow, ctrls };
  // Sync visible card face, intervals, mastery badge, and controls.
  function sync() {
    syncCardStageUi(st, ui, (scr, params) => {
      cleanupKeyHandler();
      navigate(scr, params);
    });
  }

  onKeyDown = createCardKeyHandler(st, {
    cleanup: cleanupKeyHandler,
    flip: () => { st.flipped = !st.flipped; sync(); },
    rate: (r) => {
      const card = st.cards[st.index];
      if (!card) return;
      rateCard(card.id, r, Date.now());
      advanceAfterRating(r);
    },
    toggleKnown: handleToggleKnown,
    prev: () => { if (st.index > 0) { st.index -= 1; st.flipped = false; sync(); } },
    nextOnly: () => { if (st.index < st.cards.length - 1) { st.index += 1; st.flipped = false; sync(); } },
  });
  globalThis.document?.addEventListener('keydown', onKeyDown);
  sync();
  container.appendChild(wrap);
}

/**
 * Render the Flashcards screen, loading glossary.json and deriving decks.
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params }.
 */
export async function renderCardsScreen(container, ctx = {}) {
  container.innerHTML = '';
  const glossary = await loadGlossary();
  const saved = loadSavedCards();
  const savedDeck = {
    id: 'saved',
    title: 'Saved Cards',
    description: saved.length
      ? 'Questions you saved during study quizzes.'
      : 'Use the Save icon on any quiz question to add cards here.',
    cards: saved,
  };
  const derived = deriveDecks(glossary);
  const decks = saved.length ? [savedDeck, ...derived] : [...derived, savedDeck];

  // Show the deck picker with its glossary footer (the footer must come back after "All Decks").
  function showPicker() {
    const latestSaved = loadSavedCards();
    savedDeck.cards = latestSaved;
    savedDeck.description = latestSaved.length
      ? 'Questions you saved during study quizzes.'
      : 'Use the Save icon on any quiz question to add cards here.';
    container.innerHTML = '';
    renderDeckPicker(container, decks, openDeck);
    const foot = el('div', 'actions sofos-action-row');
    const glossBtn = el('button', 'small sofos-btn', 'Open Full Glossary');
    glossBtn.type = 'button';
    glossBtn.addEventListener('click', () => navigate('glossary'));
    foot.appendChild(glossBtn);
    container.appendChild(foot);
    globalThis.scrollTo?.(0, 0);
  }

  // Open a specific deck in the stage view.
  function openDeck(deck) {
    container.innerHTML = '';
    renderCardStage(container, deck, showPicker);
    globalThis.scrollTo?.(0, 0);
  }

  const presetId = ctx?.params?.deckId;
  const preset = presetId ? decks.find((d) => d.id === presetId && d.cards.length > 0) : null;
  if (preset) {
    openDeck(preset);
    return;
  }
  showPicker();
}
