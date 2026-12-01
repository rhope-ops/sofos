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
  isKnown,
  loadSrs,
  markKnown,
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
      const masteryLine = el('p', 'sofos-muted', `${summary.known} known · ${summary.due} due`);
      card.appendChild(masteryLine);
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

// Build Previous/Next, SRS rating (Again / Good / Known), and deck tool controls.
function buildCardStageControls(isSavedDeck, handlers) {
  const frag = document.createDocumentFragment();
  const navRow = el('div', 'navrow actions');
  const prevBtn = arrowButton('sofos-btn', 'Previous', 'back');
  const nextBtn = arrowButton('primary sofos-btn sofos-btn-primary', 'Next', 'next');
  navRow.append(prevBtn, nextBtn);

  const rateRow = el('div', 'tool-row');
  const againBtn = el('button', 'small sofos-btn', 'Again');
  const goodBtn = el('button', 'small sofos-btn', 'Good');
  const knownBtn = el('button', 'small sofos-btn', 'Known');
  againBtn.type = 'button';
  goodBtn.type = 'button';
  knownBtn.type = 'button';
  againBtn.dataset.tone = 'bad';
  goodBtn.dataset.tone = 'blue';
  knownBtn.dataset.tone = 'good';
  rateRow.append(againBtn, goodBtn, knownBtn);

  const toolRow = el('div', 'tool-row');
  const shuffleBtn = el('button', 'small sofos-btn', 'Shuffle');
  shuffleBtn.type = 'button';
  toolRow.appendChild(shuffleBtn);

  let deleteBtn = null;
  if (isSavedDeck) {
    deleteBtn = el('button', 'small sofos-btn', 'Delete Saved Card');
    deleteBtn.type = 'button';
    deleteBtn.dataset.tone = 'bad';
    deleteBtn.addEventListener('click', handlers.onDeleteSaved);
    toolRow.appendChild(deleteBtn);
  }

  prevBtn.addEventListener('click', handlers.onPrev);
  nextBtn.addEventListener('click', handlers.onNext);
  againBtn.addEventListener('click', () => handlers.onRate('again'));
  goodBtn.addEventListener('click', () => handlers.onRate('good'));
  knownBtn.addEventListener('click', () => handlers.onRate('known'));
  shuffleBtn.addEventListener('click', handlers.onShuffle);

  frag.append(rateRow, navRow, toolRow);
  return { frag, prevBtn, nextBtn, againBtn, goodBtn, knownBtn, shuffleBtn, deleteBtn };
}

// Render the interactive flip-card stage for an active flashcard deck.
function renderCardStage(container, deck, onBack) {
  const isSavedDeck = deck.id === 'saved';
  let baseCards = deck.cards.slice();
  let cards = baseCards.slice();
  let index = 0;
  let flipped = false;
  let dueOnly = false;
  let hideKnown = false;
  let reverse = false;

  const wrap = el('section', 'sofos-screen sofos-cards-stage');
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

  // Filter & study mode pills: Due Now, Hide Known, Reverse.
  const filterRow = el('div', 'sofos-pill-row');
  const dueBtn = el('button', 'sofos-pill', 'Due Now');
  const hideKnownBtn = el('button', 'sofos-pill', 'Hide Known');
  const reverseBtn = el('button', 'sofos-pill', 'Reverse');
  for (const b of [dueBtn, hideKnownBtn, reverseBtn]) {
    b.type = 'button';
    b.dataset.tone = 'blue';
    b.setAttribute('aria-pressed', 'false');
    filterRow.appendChild(b);
  }
  wrap.appendChild(filterRow);

  const emptyBox = el('div', 'panel sofos-empty');
  emptyBox.hidden = true;
  const emptyMsg = el('p', 'sofos-body', 'No cards match the current filter.');
  const resetFilterBtn = el('button', 'small sofos-btn', 'Show All Cards');
  resetFilterBtn.type = 'button';
  emptyBox.append(emptyMsg, resetFilterBtn);
  wrap.appendChild(emptyBox);

  const flipBox = el('button', 'flash-card sofos-flip-card');
  flipBox.type = 'button';
  flipBox.setAttribute('aria-live', 'polite');
  const sideLabel = el('span', 'sofos-flip-label', 'Term — tap to flip');
  const cardBody = el('div', 'sofos-flip-body', '');
  flipBox.append(sideLabel, cardBody);
  wrap.appendChild(flipBox);

  const hintLine = el('p', 'sofos-muted', 'Shortcuts: Space flip · K toggle known · ← / → prev / next');

  function cleanupKeyHandler() {
    globalThis.document?.removeEventListener('keydown', onKeyDown);
  }

  function exitStage() {
    cleanupKeyHandler();
    onBack();
  }

  backBtn.addEventListener('click', exitStage);

  function rebuildQueue(keepCardId = null) {
    const srsMap = loadSrs();
    const now = Date.now();
    let list = dueOnly ? getDueCards(baseCards, now, srsMap) : baseCards.slice();
    if (hideKnown) {
      list = list.filter((c) => !isKnown(c.id, srsMap));
    }
    cards = list;
    if (keepCardId) {
      const nextIdx = cards.findIndex((c) => c.id === keepCardId);
      index = nextIdx >= 0 ? nextIdx : Math.min(index, Math.max(0, cards.length - 1));
    } else {
      index = Math.min(index, Math.max(0, cards.length - 1));
    }
    flipped = false;
  }

  function advanceAfterRating(prevCardId) {
    const hadMore = index < cards.length - 1;
    if (dueOnly || hideKnown) {
      rebuildQueue(null);
      if (cards.length === 0) {
        sync();
        return;
      }
      if (cards[index]?.id === prevCardId && cards.length > 1) {
        index = (index + 1) % cards.length;
      }
      flipped = false;
      sync();
      return;
    }
    if (hadMore) {
      index += 1;
    }
    flipped = false;
    sync();
  }

  const ctrls = buildCardStageControls(isSavedDeck, {
    onPrev: () => {
      if (!cards.length) return;
      index = Math.max(0, index - 1);
      flipped = false;
      sync();
    },
    onNext: () => {
      if (!cards.length || index >= cards.length - 1) {
        exitStage();
        return;
      }
      index += 1;
      flipped = false;
      sync();
    },
    onRate: (rating) => {
      const card = cards[index];
      if (!card) return;
      rateCard(card.id, rating, Date.now());
      advanceAfterRating(card.id);
    },
    onShuffle: () => {
      if (!cards.length) return;
      cards = shuffleList(cards);
      index = 0;
      flipped = false;
      sync();
    },
    onDeleteSaved: () => {
      const card = cards[index];
      if (!card || !isSavedDeck) return;
      toggleSavedCard(card);
      baseCards = baseCards.filter((c) => c.id !== card.id);
      deck.cards = baseCards.slice();
      rebuildQueue(null);
      if (baseCards.length === 0) {
        exitStage();
        return;
      }
      sync();
    },
  });
  wrap.append(ctrls.frag, hintLine);

  dueBtn.addEventListener('click', () => {
    const curId = cards[index]?.id || null;
    dueOnly = !dueOnly;
    dueBtn.classList.toggle('active', dueOnly);
    dueBtn.setAttribute('aria-pressed', String(dueOnly));
    rebuildQueue(curId);
    sync();
  });

  hideKnownBtn.addEventListener('click', () => {
    const curId = cards[index]?.id || null;
    hideKnown = !hideKnown;
    hideKnownBtn.classList.toggle('active', hideKnown);
    hideKnownBtn.setAttribute('aria-pressed', String(hideKnown));
    rebuildQueue(curId);
    sync();
  });

  reverseBtn.addEventListener('click', () => {
    reverse = !reverse;
    reverseBtn.classList.toggle('active', reverse);
    reverseBtn.setAttribute('aria-pressed', String(reverse));
    flipped = false;
    sync();
  });

  resetFilterBtn.addEventListener('click', () => {
    dueOnly = false;
    hideKnown = false;
    dueBtn.classList.remove('active');
    dueBtn.setAttribute('aria-pressed', 'false');
    hideKnownBtn.classList.remove('active');
    hideKnownBtn.setAttribute('aria-pressed', 'false');
    rebuildQueue(null);
    sync();
  });

  // Sync the visible card face, mastery indicator, counter, and button states.
  function sync() {
    const srsMap = loadSrs();
    const summary = getMasterySummary(baseCards, Date.now(), srsMap);
    masteryTag.textContent = `${summary.known} known · ${summary.due} due`;

    if (cards.length === 0) {
      counter.textContent = '0 / 0';
      emptyBox.hidden = false;
      flipBox.hidden = true;
      ctrls.prevBtn.disabled = true;
      ctrls.againBtn.disabled = true;
      ctrls.goodBtn.disabled = true;
      ctrls.knownBtn.disabled = true;
      ctrls.shuffleBtn.disabled = true;
      if (ctrls.deleteBtn) ctrls.deleteBtn.disabled = true;
      ctrls.nextBtn.querySelector('.lbl').firstChild.nodeValue = 'Finish';
      return;
    }

    emptyBox.hidden = true;
    flipBox.hidden = false;
    ctrls.againBtn.disabled = false;
    ctrls.goodBtn.disabled = false;
    ctrls.knownBtn.disabled = false;
    ctrls.shuffleBtn.disabled = false;
    if (ctrls.deleteBtn) ctrls.deleteBtn.disabled = false;

    const card = cards[index];
    const cardKnown = isKnown(card.id, srsMap);
    counter.textContent = `${index + 1} / ${cards.length}`;

    const showBack = reverse ? !flipped : flipped;
    if (reverse) {
      sideLabel.textContent = flipped ? 'Term — tap to flip back' : 'Definition — tap to flip';
    } else {
      sideLabel.textContent = flipped ? 'Definition — tap to flip back' : 'Term — tap to flip';
    }
    cardBody.textContent = showBack ? card.back : card.front;
    flipBox.classList.toggle('is-flipped', flipped);
    ctrls.knownBtn.textContent = cardKnown ? 'Known ✓' : 'Known';
    ctrls.prevBtn.disabled = index === 0;
    ctrls.nextBtn.querySelector('.lbl').firstChild.nodeValue = index >= cards.length - 1 ? 'Finish' : 'Next';
  }

  function onKeyDown(e) {
    if (!wrap.isConnected) {
      cleanupKeyHandler();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isEditableTarget(e.target) || isEditableTarget(globalThis.document?.activeElement)) return;
    if (!cards.length) return;

    if (e.code === 'Space' || e.key === ' ') {
      e.preventDefault();
      flipped = !flipped;
      sync();
    } else if (e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      const card = cards[index];
      if (!card) return;
      const nextKnown = !isKnown(card.id);
      markKnown(card.id, nextKnown, Date.now());
      if (hideKnown && nextKnown) {
        rebuildQueue(null);
      }
      sync();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (index > 0) {
        index -= 1;
        flipped = false;
        sync();
      }
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (index < cards.length - 1) {
        index += 1;
        flipped = false;
        sync();
      }
    }
  }

  flipBox.addEventListener('click', () => {
    flipped = !flipped;
    sync();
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
