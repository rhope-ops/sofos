/**
 * Glossary screen renderer for Sofos. Loads glossary.json, filters across
 * Domains D1..D5 and standalone acronyms (domain: null), and links back to
 * Quiz, Flashcards, and Scholar Guides screens.
 */

import { el } from './setup-ui.mjs';
import { filterGlossary, findGlossaryEntry } from './glossary.mjs';
import { buildGlossaryToolbar, buildGlossaryEntryCard } from './glossary-ui.mjs';
import { loadGlossary } from './data-load.mjs';
import { navigate, goBack } from './nav.mjs';

// Resolve a deep-link entryId or termId (exact ID, acronym, or term) to a canonical glossary ID.
function resolveDeepLinkEntryId(entries, entryById, rawId) {
  const key = String(rawId || '').trim();
  if (!key) return null;
  if (entryById.has(key)) return key;
  return findGlossaryEntry(entries, key)?.id || null;
}

// Build the Glossary page header row with optional Return and Flashcards buttons.
function buildGlossaryHeader(totalCount, returnTo) {
  const header = el('div', 'sofos-row-between');
  const pageHead = el('div', 'page-head');
  pageHead.append(el('p', 'label', `${totalCount} SY0-801 Terms & Acronyms`), el('h1', 'sofos-h1', 'SY0-801 Glossary'));
  const headerActions = el('div', 'actions sofos-action-row');
  if (returnTo) {
    const backBtn = el('button', 'small sofos-btn', 'Return');
    backBtn.type = 'button';
    backBtn.addEventListener('click', () => goBack());
    headerActions.appendChild(backBtn);
  }
  const cardsBtn = el('button', 'small sofos-btn', 'Flashcards');
  cardsBtn.type = 'button';
  cardsBtn.dataset.tone = 'blue';
  cardsBtn.addEventListener('click', () => navigate('cards'));
  headerActions.appendChild(cardsBtn);
  header.append(pageHead, headerActions);
  return header;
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

/**
 * Render the Glossary screen into the provided container.
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params: { query, domain, category, entryId, termId, returnTo } }.
 */
export async function renderGlossaryScreen(container, ctx = {}) {
  container.innerHTML = '';
  const entries = await loadGlossary();
  let filterState = {
    query: ctx?.params?.query || '',
    domain: ctx?.params?.domain || 'all',
    category: ctx?.params?.category || 'all'
  };

  const section = el('section', 'sofos-screen sofos-glossary-screen');
  section.appendChild(buildGlossaryHeader(entries.length, ctx?.params?.returnTo));

  const toolbarHost = el('div', 'sofos-toolbar-host');
  const countLine = el('p', 'status count sofos-muted', '');
  countLine.setAttribute('role', 'status');
  const listHost = el('div', 'gloss-list sofos-glossary-list');
  section.append(toolbarHost, countLine, listHost);
  container.appendChild(section);

  const PAGE_SIZE = 30;
  let visibleLimit = PAGE_SIZE;

  const entryById = new Map(entries.map((e) => [e.id, e]));
  let highlightedId = resolveDeepLinkEntryId(entries, entryById, ctx?.params?.entryId || ctx?.params?.termId || null);

  const toolbarEl = buildGlossaryToolbar(filterState, (next) => {
    filterState = next;
    visibleLimit = PAGE_SIZE;
    sync();
  }, { debounceMs: 40 });
  toolbarHost.appendChild(toolbarEl);

  function jumpToEntry(relId, instant = false) {
    if (!entryById.has(relId)) return;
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

  // Re-render filtered entries (paginated by PAGE_SIZE) whenever filter or page limit changes.
  function sync() {
    const matches = filterGlossary(entries, filterState);
    const shown = matches.slice(0, visibleLimit);
    countLine.textContent = matches.length > shown.length
      ? `Showing ${shown.length} of ${matches.length} terms`
      : `${matches.length} ${matches.length === 1 ? 'term' : 'terms'} shown`;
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
        onSelectRelated: (relId) => jumpToEntry(relId),
        resolveEntry: (id) => entryById.get(id) || null
      }));
    }
    if (matches.length > shown.length) {
      frag.appendChild(buildGlossaryPagerRow(
        matches.length - shown.length,
        matches.length,
        PAGE_SIZE,
        () => { visibleLimit += PAGE_SIZE; sync(); },
        () => { visibleLimit = matches.length; sync(); },
      ));
    }
    listHost.appendChild(frag);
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
