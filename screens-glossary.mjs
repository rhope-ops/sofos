/**
 * Glossary screen renderer for Sofos. Loads glossary.json, filters across
 * Domains D1..D5 and standalone acronyms (domain: null), and links back to
 * Quiz, Flashcards, and Scholar Guides screens.
 */

import { el, buildSubScreenBar } from './setup-ui.mjs';
import { filterGlossary, findGlossaryEntry } from './glossary.mjs';
import { buildGlossaryToolbar, buildGlossaryEntryCard } from './glossary-ui.mjs';
import { loadGlossary } from './data-load.mjs';
import { navigate, goBack } from './nav.mjs';

const ALPHA_KEYS = Object.freeze(['all', '#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')]);

// Resolve a deep-link entryId or termId (exact ID, acronym, or term) to a canonical glossary ID.
function resolveDeepLinkEntryId(entries, entryById, rawId) {
  const key = String(rawId || '').trim();
  if (!key) return null;
  if (entryById.has(key)) return key;
  return findGlossaryEntry(entries, key)?.id || null;
}

// Compute the displayed starting letter ('#' or 'A'..'Z') for a glossary entry heading.
function glossaryEntryLetter(entry) {
  const display = entry?.acronym && entry.acronym !== entry.term ? entry.acronym : (entry?.term || '#');
  const ch = String(display || '#').trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(ch) ? ch : '#';
}

// Build the uniform Glossary top breadcrumb bar (← Back to Learn, optional ← Return, Flashcards).
function buildGlossaryTopBar(returnTo) {
  const cardsBtn = el('button', 'small sofos-btn', 'Flashcards');
  cardsBtn.type = 'button';
  cardsBtn.dataset.tone = 'blue';
  cardsBtn.addEventListener('click', () => navigate('cards'));
  return buildSubScreenBar('Learn', () => navigate('learn'), {
    returnAction: returnTo ? { label: 'Return', onClick: () => goBack() } : null,
    rightActions: [cardsBtn],
  });
}

// Build the compact A–Z quick-jump strip with live enabled/active sync for matching entries.
function buildGlossaryAlphaStrip(onSelect) {
  const bar = el('div', 'glossary-alpha-bar');
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Jump to starting letter');
  const btns = new Map();
  for (const key of ALPHA_KEYS) {
    const btn = el('button', 'glossary-alpha-btn', key === 'all' ? 'All' : key);
    btn.type = 'button';
    btn.dataset.letter = key;
    btn.setAttribute('aria-pressed', String(key === 'all'));
    btn.addEventListener('click', () => onSelect(key));
    btns.set(key, btn);
    bar.appendChild(btn);
  }
  // Sync active state and disabled counts whenever base matches or active letter changes.
  const syncAlpha = (baseMatches, activeLetter) => {
    const present = new Set();
    for (const entry of baseMatches) present.add(glossaryEntryLetter(entry));
    for (const [key, btn] of btns.entries()) {
      const on = key === activeLetter;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
      btn.disabled = key !== 'all' && !present.has(key);
    }
  };
  return { bar, syncAlpha };
}

// Build the incremental Show More / Show All pager row for long Glossary result sets.
function buildGlossaryPagerRow(remaining, total, pageSize, onMore, onAll) {
  const moreRow = el('div', 'actions sofos-action-row gloss-more-row');
  const moreBtn = el('button', 'primary sofos-btn sofos-btn-primary', `Show ${Math.min(pageSize, remaining)} more (${remaining} left)`);
  moreBtn.type = 'button';
  moreBtn.dataset.tone = 'scholar';
  moreBtn.addEventListener('click', onMore);
  const allBtn = el('button', 'sofos-btn', `Show all ${total}`);
  allBtn.type = 'button';
  allBtn.addEventListener('click', onAll);
  moreRow.append(moreBtn, allBtn);
  return moreRow;
}

// Highlight the requested glossary card inside listHost and clear any previous highlight.
function applyGlossaryHighlight(listHost, entryId) {
  const prev = listHost.querySelector('.sofos-glossary-card.is-highlighted');
  if (prev) {
    prev.classList.remove('is-highlighted');
    prev.style.outline = '';
    prev.style.outlineOffset = '';
  }
  if (!entryId) return null;
  const targetEl = listHost.querySelector(`[data-entry-id="${entryId}"]`);
  if (targetEl) {
    targetEl.classList.add('is-highlighted');
    targetEl.style.outline = '2px solid var(--blue)';
    targetEl.style.outlineOffset = '2px';
  }
  return targetEl;
}

// Render the paginated glossary cards and Show More/All controls into listHost.
function renderGlossaryEntries(listHost, matches, shown, pageSize, callbacks) {
  listHost.innerHTML = '';
  if (!matches.length) {
    listHost.appendChild(el('p', 'panel muted sofos-empty', 'No glossary entries match this filter.'));
    return;
  }
  const frag = document.createDocumentFragment();
  for (const entry of shown) {
    frag.appendChild(buildGlossaryEntryCard(entry, {
      onOpenScholar: (scholarId) => navigate('scholar', { guideId: scholarId, returnTo: 'glossary' }),
      onPracticeDomain: (domId, objective) => navigate('quiz-setup', objective ? { domains: [domId], objectives: [objective] } : { domains: [domId] }),
      onSelectRelated: callbacks.onSelectRelated,
      resolveEntry: callbacks.resolveEntry,
    }));
  }
  if (matches.length > shown.length) {
    frag.appendChild(buildGlossaryPagerRow(matches.length - shown.length, matches.length, pageSize, callbacks.onMore, callbacks.onAll));
  }
  listHost.appendChild(frag);
}

/**
 * Render the Glossary screen into the provided container.
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params: { query, domain, category, entryId, termId, returnTo } }.
 */
export async function renderGlossaryScreen(container, ctx = {}) {
  container.innerHTML = '';
  const entries = await loadGlossary();
  let filterState = { query: ctx?.params?.query || '', domain: ctx?.params?.domain || 'all', category: ctx?.params?.category || 'all' };
  let activeLetter = 'all';
  const PAGE_SIZE = 30;
  let visibleLimit = PAGE_SIZE;

  const section = el('section', 'sofos-screen sofos-glossary-screen');
  const pageHead = el('div', 'page-head');
  pageHead.append(el('p', 'label', `${entries.length} SY0-801 Terms & Acronyms`), el('h1', 'sofos-h1', 'SY0-801 Glossary'));
  const toolbarHost = el('div', 'sofos-toolbar-host');
  const countLine = el('p', 'status count sofos-muted', '');
  countLine.setAttribute('role', 'status');
  const listHost = el('div', 'gloss-list sofos-glossary-list');
  const alpha = buildGlossaryAlphaStrip((letter) => {
    activeLetter = activeLetter === letter && letter !== 'all' ? 'all' : letter;
    visibleLimit = PAGE_SIZE;
    sync();
  });
  section.append(buildGlossaryTopBar(ctx?.params?.returnTo), pageHead, toolbarHost, alpha.bar, countLine, listHost);
  container.appendChild(section);

  const entryById = new Map(entries.map((e) => [e.id, e]));
  let highlightedId = resolveDeepLinkEntryId(entries, entryById, ctx?.params?.entryId || ctx?.params?.termId || null);
  const toolbarEl = buildGlossaryToolbar(filterState, (next) => {
    filterState = next;
    activeLetter = 'all';
    visibleLimit = PAGE_SIZE;
    sync();
  }, { debounceMs: 40 });
  toolbarHost.appendChild(toolbarEl);

  function jumpToEntry(relId, instant = false) {
    if (!entryById.has(relId)) return;
    activeLetter = 'all';
    let matches = filterGlossary(entries, filterState);
    let idx = matches.findIndex((e) => e.id === relId);
    if (idx < 0) {
      filterState = { query: '', domain: 'all', category: 'all' };
      toolbarEl.syncFilterState?.(filterState);
      matches = filterGlossary(entries, filterState);
      idx = matches.findIndex((e) => e.id === relId);
    }
    if (idx >= visibleLimit) visibleLimit = idx + PAGE_SIZE;
    highlightedId = relId;
    sync();
    const elNode = applyGlossaryHighlight(listHost, relId) || listHost.querySelector(`[data-entry-id="${relId}"]`);
    if (elNode) {
      elNode.tabIndex = -1;
      elNode.scrollIntoView?.({ behavior: (instant || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) ? 'instant' : 'smooth', block: 'center' });
      elNode.focus?.({ preventScroll: true });
    }
  }

  // Re-render filtered entries (paginated by PAGE_SIZE) whenever filter, letter, or page limit changes.
  function sync() {
    const baseMatches = filterGlossary(entries, filterState);
    if (activeLetter !== 'all' && !baseMatches.some((e) => glossaryEntryLetter(e) === activeLetter)) activeLetter = 'all';
    alpha.syncAlpha(baseMatches, activeLetter);
    const matches = activeLetter === 'all' ? baseMatches : baseMatches.filter((e) => glossaryEntryLetter(e) === activeLetter);
    const shown = matches.slice(0, visibleLimit);
    const suffix = activeLetter === 'all' ? '' : ` starting with ${activeLetter}`;
    countLine.textContent = matches.length > shown.length
      ? `Showing ${shown.length} of ${matches.length} terms${suffix}`
      : `${matches.length} ${matches.length === 1 ? 'term' : 'terms'} shown${suffix}`;
    renderGlossaryEntries(listHost, matches, shown, PAGE_SIZE, {
      onSelectRelated: (relId) => jumpToEntry(relId),
      resolveEntry: (id) => entryById.get(id) || null,
      onMore: () => { visibleLimit += PAGE_SIZE; sync(); },
      onAll: () => { visibleLimit = matches.length; sync(); },
    });
    if (highlightedId) applyGlossaryHighlight(listHost, highlightedId);
  }

  sync();
  if (highlightedId) scheduleDeepLinkJump(listHost, () => jumpToEntry(highlightedId, true));
}

// Defer glossary deep-link pan/focus past app.mjs post-render scrollTo(0, 0) and main.focus().
function scheduleDeepLinkJump(listHost, fn) {
  const raf = globalThis.requestAnimationFrame;
  if (typeof raf === 'function') raf(() => raf(() => { if (listHost.isConnected !== false) fn(); }));
  else fn();
}
