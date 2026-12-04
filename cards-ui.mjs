/**
 * Simple Term & Definition Flashcards screen for Sofos.
 * Renders clean flip-card decks derived directly from glossary.json
 * (no SRS interval clutter and no saved quiz scenarios — those live in SRS Drill).
 */

import { el, arrowButton, buildSubScreenBar } from './setup-ui.mjs';
import { deriveDecks } from './flashcards.mjs';
import { shuffleList } from './presentation.mjs';
import { loadGlossary } from './data-load.mjs';
import { navigate } from './nav.mjs';

// Return true when a keyboard event originates inside an editable field.
export function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = String(target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable);
}

// Render the clean deck selection grid for Glossary Term & Definition flashcards.
function renderDeckPicker(container, decks, onSelect) {
  const wrap = el('section', 'sofos-screen sofos-cards-picker');
  const head = el('div', 'page-head');
  head.appendChild(el('p', 'label', 'SY0-801 Glossary'));
  head.appendChild(el('h1', 'sofos-h1', 'Flashcards'));
  head.appendChild(el('p', 'lede sofos-lead', 'Simple term and definition flip cards derived from the SY0-801 glossary.'));
  wrap.appendChild(head);

  const grid = el('div', 'type-grid sofos-card-grid');
  for (const deck of decks) {
    const card = el('article', 'mode-tile sofos-deck-card');
    const top = el('div', 'sofos-deck-head');
    top.appendChild(el('h2', 'sofos-h2', deck.title));
    const countTag = el('span', 'tag sofos-badge', `${deck.cards.length} ${deck.cards.length === 1 ? 'card' : 'cards'}`);
    countTag.dataset.tone = 'blue';
    top.appendChild(countTag);
    card.appendChild(top);
    card.appendChild(el('p', 'sofos-muted', deck.description));
    const btn = el('button', 'primary sofos-btn sofos-btn-primary', 'Open Deck');
    btn.type = 'button';
    btn.disabled = deck.cards.length === 0;
    btn.addEventListener('click', () => onSelect(deck));
    card.appendChild(btn);
    grid.appendChild(card);
  }
  wrap.appendChild(grid);
  container.appendChild(wrap);
}

// Build clickable Scholar Guide and Glossary chips inside the card's reserved bottom footer on flip.
function syncCardBackLinks(linksRow, card, showLinks, onNavigate) {
  linksRow.innerHTML = '';
  const hasLinks = Boolean(showLinks && (card?.scholarId || card?.glossaryId));
  linksRow.classList.toggle('is-visible', hasLinks);
  linksRow.setAttribute('aria-hidden', String(!hasLinks));
  if (!hasLinks) return;
  if (card.scholarId) {
    const sBtn = el('button', 'small sofos-btn', 'Scholar Guide');
    sBtn.type = 'button';
    sBtn.dataset.tone = 'scholar';
    sBtn.addEventListener('click', (e) => { e.stopPropagation(); onNavigate('scholar', { guideId: card.scholarId, returnTo: 'cards' }); });
    linksRow.appendChild(sBtn);
  }
  if (card.glossaryId) {
    const gBtn = el('button', 'small sofos-btn', 'Glossary');
    gBtn.type = 'button';
    gBtn.dataset.tone = 'blue';
    gBtn.addEventListener('click', (e) => { e.stopPropagation(); onNavigate('glossary', { entryId: card.glossaryId, returnTo: 'cards' }); });
    linksRow.appendChild(gBtn);
  }
}

// Build the Deck Complete summary panel shown after finishing the last card.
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

// Build simple keyboard handler for flashcards (Space flip, ArrowLeft/ArrowRight nav).
function createSimpleCardKeyHandler(st, actions) {
  // Handle flip and prev/next shortcuts while the stage is mounted.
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
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      actions.prev();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      actions.next();
    }
  };
}

// Sync the simple flashcard face, counter, nav buttons, and back-links from stage state.
function syncSimpleStageUi(st, ui, onNavigate) {
  if (st.completed) {
    ui.completePanel.summaryEl.textContent = `Reviewed ${st.cards.length} ${st.cards.length === 1 ? 'card' : 'cards'}.`;
    ui.completePanel.box.hidden = false;
    ui.flipBox.hidden = true;
    ui.counter.textContent = `${st.cards.length} / ${st.cards.length}`;
    ui.prevBtn.disabled = true;
    ui.shuffleBtn.disabled = true;
    ui.swapBtn.disabled = true;
    ui.nextBtn.querySelector('.lbl').firstChild.nodeValue = 'Back to Decks';
    return;
  }

  ui.completePanel.box.hidden = true;
  ui.flipBox.hidden = false;
  ui.shuffleBtn.disabled = false;
  ui.swapBtn.disabled = false;

  const card = st.cards[st.index];
  ui.counter.textContent = `${st.index + 1} / ${st.cards.length}`;
  const showDef = st.swapSides ? !st.flipped : st.flipped;
  ui.sideLabel.textContent = showDef ? 'Definition' : 'Term';
  const faceText = showDef ? card.back : card.front;
  ui.cardBody.textContent = faceText;
  ui.cardBody.classList.toggle('is-long-face', showDef || String(faceText || '').length > 80);
  ui.flipBox.classList.toggle('is-flipped', st.flipped);
  ui.swapBtn.classList.toggle('active', st.swapSides);
  ui.swapBtn.setAttribute('aria-pressed', String(st.swapSides));
  ui.prevBtn.disabled = st.index === 0;
  ui.nextBtn.querySelector('.lbl').firstChild.nodeValue = st.index >= st.cards.length - 1 ? 'Finish' : 'Next';
  syncCardBackLinks(ui.backLinksRow, card, st.flipped, onNavigate);
}

// Build Previous/Next navigation and Swap Sides/Shuffle tools for the simple flashcard stage.
function buildSimpleStageControls(handlers) {
  const navRow = el('div', 'navrow actions');
  const prevBtn = arrowButton('sofos-btn', 'Previous', 'back');
  const nextBtn = arrowButton('primary sofos-btn sofos-btn-primary', 'Next', 'next');
  prevBtn.addEventListener('click', handlers.onPrev);
  nextBtn.addEventListener('click', handlers.onNext);
  navRow.append(prevBtn, nextBtn);

  const toolRow = el('div', 'tool-row');
  const swapBtn = el('button', 'small sofos-btn', 'Swap Sides');
  swapBtn.type = 'button';
  swapBtn.setAttribute('aria-pressed', 'false');
  swapBtn.addEventListener('click', handlers.onSwap);
  const shuffleBtn = el('button', 'small sofos-btn', 'Shuffle');
  shuffleBtn.type = 'button';
  shuffleBtn.addEventListener('click', handlers.onShuffle);
  toolRow.append(swapBtn, shuffleBtn);
  return { navRow, toolRow, prevBtn, nextBtn, swapBtn, shuffleBtn };
}

// Render the minimal Term & Definition flip-card stage for a glossary deck.
function renderSimpleCardStage(container, deck, onBack) {
  const wrap = el('section', 'sofos-screen sofos-cards-stage');
  wrap.appendChild(el('h1', 'sr-only', `${deck.title} Flashcards`));
  const st = { wrap, cards: deck.cards.slice(), index: 0, flipped: false, swapSides: false, completed: false };

  let onKeyDown = null;
  const cleanupKeyHandler = () => { if (onKeyDown) globalThis.document?.removeEventListener('keydown', onKeyDown); };
  const exitStage = () => { cleanupKeyHandler(); onBack(); };

  const topBar = buildSubScreenBar('All Decks', exitStage, { backLabel: 'All Decks' });
  const counter = el('span', 'tag sofos-badge', '');
  const metaRow = el('div', 'drill-meta');
  metaRow.append(el('span', 'tag', deck.title), counter);

  const completePanel = buildDeckCompletePanel(() => {
    st.completed = false; st.index = 0; st.flipped = false; sync();
  }, exitStage);

  const flipBox = el('div', 'flash-card sofos-flip-card');
  const flipFace = el('button', 'sofos-flip-face');
  flipFace.type = 'button';
  flipFace.setAttribute('aria-live', 'polite');
  const sideLabel = el('span', 'sofos-flip-label', 'Term');
  const cardBody = el('div', 'sofos-flip-body', '');
  flipFace.append(sideLabel, cardBody);
  flipFace.addEventListener('click', () => { st.flipped = !st.flipped; sync(); });
  const backLinksRow = el('div', 'cards-back-links');
  backLinksRow.setAttribute('aria-hidden', 'true');
  flipBox.append(flipFace, backLinksRow);
  flipBox.addEventListener('click', (e) => {
    if (e.target.closest?.('.cards-back-links') || e.target.closest?.('.sofos-flip-face')) return;
    st.flipped = !st.flipped; sync();
  });

  const ctrls = buildSimpleStageControls({
    onPrev: () => { if (st.index > 0) { st.index -= 1; st.flipped = false; sync(); } },
    onNext: () => {
      if (st.completed) { exitStage(); return; }
      if (st.index >= st.cards.length - 1) { st.completed = true; sync(); return; }
      st.index += 1; st.flipped = false; sync();
    },
    onSwap: () => { st.swapSides = !st.swapSides; st.flipped = false; sync(); },
    onShuffle: () => { st.cards = shuffleList(st.cards); st.index = 0; st.flipped = false; st.completed = false; sync(); },
  });

  wrap.append(topBar, metaRow, completePanel.box, flipBox, ctrls.navRow, ctrls.toolRow, el('p', 'sofos-muted', 'Shortcuts: Space flip · ← / → prev / next'));
  const ui = { counter, completePanel, flipBox, sideLabel, cardBody, backLinksRow, ...ctrls };
  // Sync visible card face, counter, and controls.
  const sync = () => syncSimpleStageUi(st, ui, (scr, params) => { cleanupKeyHandler(); navigate(scr, params); });

  onKeyDown = createSimpleCardKeyHandler(st, {
    cleanup: cleanupKeyHandler,
    flip: () => { st.flipped = !st.flipped; sync(); },
    prev: () => { if (st.index > 0) { st.index -= 1; st.flipped = false; sync(); } },
    next: () => { if (st.index >= st.cards.length - 1) { st.completed = true; sync(); } else { st.index += 1; st.flipped = false; sync(); } },
  });
  globalThis.document?.addEventListener('keydown', onKeyDown);
  sync();
  container.appendChild(wrap);
}

/**
 * Render the simple Flashcards screen (Glossary Term & Definition decks only).
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params }.
 */
export async function renderCardsScreen(container, ctx = {}) {
  container.innerHTML = '';
  const glossary = await loadGlossary();
  const decks = deriveDecks(glossary);

  // Show the deck picker with links to Glossary and SRS Drill inside the screen section.
  function showPicker() {
    container.innerHTML = '';
    renderDeckPicker(container, decks, openDeck);
    const pickerSec = container.querySelector('.sofos-cards-picker') || container;
    const foot = el('div', 'actions sofos-action-row');
    const glossBtn = el('button', 'small sofos-btn', 'Open Full Glossary');
    glossBtn.type = 'button';
    glossBtn.addEventListener('click', () => navigate('glossary'));
    const drillBtn = el('button', 'small sofos-btn', 'Open SRS Drill');
    drillBtn.type = 'button';
    drillBtn.addEventListener('click', () => navigate('drill'));
    foot.append(glossBtn, drillBtn);
    pickerSec.appendChild(foot);
    globalThis.scrollTo?.(0, 0);
  }

  // Open a specific glossary deck in the simple flip-card stage.
  function openDeck(deck) {
    container.innerHTML = '';
    renderSimpleCardStage(container, deck, showPicker);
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
