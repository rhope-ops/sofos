/**
 * Rapid-drill Flashcards screen for Sofos. Renders auto-derived flip-card
 * decks built directly from glossary.json (SY0-801 Acronyms, Ports & Protocols,
 * Recovery & Risk Metrics, and domain-filtered drills; no cards.json).
 */

import { el, arrowButton } from './setup-ui.mjs';
import { deriveDecks } from './flashcards.mjs';
import { shuffleList } from './presentation.mjs';
import { loadGlossary } from './data-load.mjs';
import { loadSavedCards } from './storage.mjs';
import { navigate } from './nav.mjs';

// Render the deck selection grid when no deck is currently open.
function renderDeckPicker(container, decks, onSelect) {
  const wrap = el('section', 'sofos-screen sofos-cards-picker');
  const head = el('div', 'page-head');
  head.appendChild(el('p', 'label', 'Auto-Derived from Glossary'));
  head.appendChild(el('h1', 'sofos-h1', 'Rapid-Drill Flashcards'));
  head.appendChild(el('p', 'lede sofos-lead', 'Decks derived automatically from the SY0-801 glossary.'));
  wrap.appendChild(head);

  const grid = el('div', 'type-grid sofos-card-grid');
  for (const deck of decks) {
    const card = el('article', 'mode-tile sofos-deck-card');
    const top = el('div', 'sofos-row-between');
    top.appendChild(el('h2', 'sofos-h2', deck.title));
    const countTag = el('span', 'tag sofos-badge', `${deck.cards.length} ${deck.cards.length === 1 ? 'card' : 'cards'}`);
    countTag.dataset.tone = 'blue';
    top.appendChild(countTag);
    card.appendChild(top);
    card.appendChild(el('p', 'sofos-muted', deck.description));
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

// Build Previous, Next (.navrow) and Mark Known, Shuffle (.tool-row) controls.
function buildCardStageControls(handlers) {
  const frag = document.createDocumentFragment();
  const navRow = el('div', 'navrow actions');
  const prevBtn = arrowButton('sofos-btn', 'Previous', 'back');
  const nextBtn = arrowButton('primary sofos-btn sofos-btn-primary', 'Next', 'next');
  navRow.append(prevBtn, nextBtn);

  const toolRow = el('div', 'tool-row');
  const knownBtn = el('button', 'small sofos-btn', 'Mark Known');
  const shuffleBtn = el('button', 'small sofos-btn', 'Shuffle');
  knownBtn.type = 'button';
  shuffleBtn.type = 'button';
  toolRow.append(knownBtn, shuffleBtn);

  prevBtn.addEventListener('click', handlers.onPrev);
  knownBtn.addEventListener('click', handlers.onKnown);
  shuffleBtn.addEventListener('click', handlers.onShuffle);
  nextBtn.addEventListener('click', handlers.onNext);
  frag.append(navRow, toolRow);
  return { frag, prevBtn, knownBtn, nextBtn };
}

// Render the interactive flip-card stage for an active flashcard deck.
function renderCardStage(container, deck, onBack) {
  let cards = deck.cards.slice();
  let index = 0;
  let flipped = false;
  const known = new Set();

  const wrap = el('section', 'sofos-screen sofos-cards-stage');
  const topBar = el('div', 'study-top');
  const backBtn = el('button', 'small study-end sofos-btn', 'All Decks');
  backBtn.type = 'button';
  backBtn.addEventListener('click', onBack);
  const titleTag = el('span', 'tag', deck.title);
  const counter = el('span', 'tag sofos-badge', '');
  const metaWrap = el('div', 'meta');
  metaWrap.appendChild(counter);
  topBar.append(backBtn, titleTag, metaWrap);
  wrap.appendChild(topBar);

  const flipBox = el('button', 'flash-card sofos-flip-card');
  flipBox.type = 'button';
  flipBox.setAttribute('aria-live', 'polite');
  const sideLabel = el('span', 'sofos-flip-label', 'Front — tap to flip');
  const cardBody = el('div', 'sofos-flip-body', '');
  flipBox.append(sideLabel, cardBody);
  wrap.appendChild(flipBox);

  const ctrls = buildCardStageControls({
    onPrev: () => { index = Math.max(0, index - 1); flipped = false; sync(); },
    // Next on the last card ends the deck and returns to the deck picker.
    onNext: () => {
      if (index >= cards.length - 1) { onBack(); return; }
      index += 1; flipped = false; sync();
    },
    onKnown: () => {
      const id = cards[index].id;
      if (known.has(id)) known.delete(id);
      else known.add(id);
      sync();
    },
    onShuffle: () => { cards = shuffleList(cards); index = 0; flipped = false; sync(); }
  });
  wrap.appendChild(ctrls.frag);

  // Sync the visible card face, counter, and button states.
  function sync() {
    const card = cards[index];
    counter.textContent = `${index + 1} / ${cards.length} (${known.size} known)`;
    sideLabel.textContent = flipped ? 'Definition — tap to flip back' : 'Term — tap to flip';
    cardBody.textContent = flipped ? card.back : card.front;
    flipBox.classList.toggle('is-flipped', flipped);
    ctrls.knownBtn.textContent = known.has(card.id) ? 'Known' : 'Mark Known';
    ctrls.prevBtn.disabled = index === 0;
    // On the last card the button says Finish: it ends the deck and returns to All Decks.
    ctrls.nextBtn.querySelector('.lbl').firstChild.nodeValue = index >= cards.length - 1 ? 'Finish' : 'Next';
  }

  flipBox.addEventListener('click', () => { flipped = !flipped; sync(); });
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
