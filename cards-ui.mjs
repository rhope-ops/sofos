/**
 * Rapid-drill Flashcards screen for Sofos. Renders auto-derived flip-card
 * decks built directly from glossary.json (SY0-801 Acronyms, Ports & Protocols,
 * Recovery & Risk Metrics, and domain-filtered drills; no cards.json).
 */

import { el } from './setup-ui.mjs';
import { deriveDecks } from './flashcards.mjs';
import { shuffleList } from './presentation.mjs';
import { loadGlossary } from './data-load.mjs';
import { navigate } from './nav.mjs';

// Render the deck selection grid when no deck is currently open.
function renderDeckPicker(container, decks, onSelect) {
  const wrap = el('section', 'sofos-screen sofos-cards-picker');
  wrap.appendChild(el('h1', 'sofos-h1', 'Rapid-Drill Flashcards'));
  wrap.appendChild(el('p', 'sofos-lead', 'Decks derived automatically from the SY0-801 glossary.'));

  const grid = el('div', 'sofos-card-grid');
  for (const deck of decks) {
    const card = el('article', 'sofos-card sofos-deck-card');
    card.appendChild(el('h2', 'sofos-h2', deck.title));
    card.appendChild(el('p', 'sofos-muted', deck.description));
    card.appendChild(el('p', 'sofos-badge', `${deck.cards.length} cards`));
    const btn = el('button', 'sofos-btn sofos-btn-primary', 'Start Drill');
    btn.type = 'button';
    btn.disabled = deck.cards.length === 0;
    btn.addEventListener('click', () => onSelect(deck));
    card.appendChild(btn);
    grid.appendChild(card);
  }
  wrap.appendChild(grid);
  container.appendChild(wrap);
}

// Build Previous, Mark Known, Shuffle, and Next controls for the card stage.
function buildCardStageControls(handlers) {
  const row = el('div', 'sofos-action-row');
  const prevBtn = el('button', 'sofos-btn', 'Previous');
  const knownBtn = el('button', 'sofos-btn', 'Mark Known');
  const shuffleBtn = el('button', 'sofos-btn', 'Shuffle');
  const nextBtn = el('button', 'sofos-btn sofos-btn-primary', 'Next');
  [prevBtn, knownBtn, shuffleBtn, nextBtn].forEach((b) => {
    b.type = 'button';
    row.appendChild(b);
  });
  prevBtn.addEventListener('click', handlers.onPrev);
  knownBtn.addEventListener('click', handlers.onKnown);
  shuffleBtn.addEventListener('click', handlers.onShuffle);
  nextBtn.addEventListener('click', handlers.onNext);
  return { row, prevBtn, knownBtn, nextBtn };
}

// Render the interactive flip-card stage for an active flashcard deck.
function renderCardStage(container, deck, onBack) {
  let cards = deck.cards.slice();
  let index = 0;
  let flipped = false;
  const known = new Set();

  const wrap = el('section', 'sofos-screen sofos-cards-stage');
  const topBar = el('div', 'sofos-row-between');
  const backBtn = el('button', 'sofos-btn', 'All Decks');
  backBtn.type = 'button';
  backBtn.addEventListener('click', onBack);
  const counter = el('span', 'sofos-badge', '');
  topBar.appendChild(backBtn);
  topBar.appendChild(el('h2', 'sofos-h2', deck.title));
  topBar.appendChild(counter);
  wrap.appendChild(topBar);

  const flipBox = el('button', 'sofos-flip-card');
  flipBox.type = 'button';
  flipBox.setAttribute('aria-live', 'polite');
  const sideLabel = el('span', 'sofos-flip-label', 'Front — tap to flip');
  const cardBody = el('div', 'sofos-flip-body', '');
  flipBox.appendChild(sideLabel);
  flipBox.appendChild(cardBody);
  wrap.appendChild(flipBox);

  const ctrls = buildCardStageControls({
    onPrev: () => { index = Math.max(0, index - 1); flipped = false; sync(); },
    onNext: () => { index = Math.min(cards.length - 1, index + 1); flipped = false; sync(); },
    onKnown: () => {
      const id = cards[index].id;
      if (known.has(id)) { known.delete(id); } else { known.add(id); }
      sync();
    },
    onShuffle: () => { cards = shuffleList(cards); index = 0; flipped = false; sync(); }
  });
  wrap.appendChild(ctrls.row);

  // Sync the visible card face, counter, and button states.
  function sync() {
    const card = cards[index];
    counter.textContent = `${index + 1} / ${cards.length} (${known.size} known)`;
    sideLabel.textContent = flipped ? 'Definition — tap to flip back' : 'Term — tap to flip';
    cardBody.textContent = flipped ? card.back : card.front;
    flipBox.classList.toggle('is-flipped', flipped);
    ctrls.knownBtn.textContent = known.has(card.id) ? 'Known' : 'Mark Known';
    ctrls.prevBtn.disabled = index === 0;
    ctrls.nextBtn.disabled = index >= cards.length - 1;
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
  const decks = deriveDecks(glossary);

  // Open a specific deck in the stage view.
  function openDeck(deck) {
    container.innerHTML = '';
    renderCardStage(container, deck, () => {
      container.innerHTML = '';
      renderDeckPicker(container, decks, openDeck);
    });
  }

  const presetId = ctx?.params?.deckId;
  const preset = presetId ? decks.find((d) => d.id === presetId && d.cards.length > 0) : null;
  if (preset) {
    openDeck(preset);
    return;
  }
  renderDeckPicker(container, decks, openDeck);

  const foot = el('div', 'sofos-action-row');
  const glossBtn = el('button', 'sofos-btn', 'Open Full Glossary');
  glossBtn.type = 'button';
  glossBtn.addEventListener('click', () => navigate('glossary'));
  foot.appendChild(glossBtn);
  container.appendChild(foot);
}
