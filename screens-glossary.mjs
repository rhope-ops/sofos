/**
 * Glossary screen renderer for Sofos. Loads glossary.json, filters across
 * Domains D1..D5 and standalone acronyms (domain: null), and links back to
 * Quiz, Flashcards, and Umbrella Scholar screens.
 */

import { el } from './setup-ui.mjs';
import { filterGlossary } from './glossary.mjs';
import { buildGlossaryToolbar, buildGlossaryEntryCard } from './glossary-ui.mjs';
import { loadGlossary } from './data-load.mjs';
import { navigate, goBack } from './nav.mjs';

/**
 * Render the Glossary screen into the provided container.
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params: { query, domain, returnTo } }.
 */
export async function renderGlossaryScreen(container, ctx = {}) {
  container.innerHTML = '';
  const entries = await loadGlossary();
  let filterState = {
    query: ctx?.params?.query || '',
    domain: ctx?.params?.domain || 'all'
  };

  const section = el('section', 'sofos-screen sofos-glossary-screen');
  const header = el('div', 'sofos-row-between');
  const pageHead = el('div', 'page-head');
  pageHead.appendChild(el('p', 'label', `${entries.length} SY0-801 Terms & Acronyms`));
  pageHead.appendChild(el('h1', 'sofos-h1', 'SY0-801 Glossary'));
  header.appendChild(pageHead);

  const headerActions = el('div', 'actions sofos-action-row');
  if (ctx?.params?.returnTo) {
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
  header.appendChild(headerActions);
  section.appendChild(header);

  const toolbarHost = el('div', 'sofos-toolbar-host');
  const countLine = el('p', 'status count sofos-muted', '');
  countLine.setAttribute('role', 'status');
  const listHost = el('div', 'gloss-list sofos-glossary-list');
  section.append(toolbarHost, countLine, listHost);
  container.appendChild(section);

  const entryById = new Map(entries.map((e) => [e.id, e]));
  let highlightedId = ctx?.params?.entryId || null;

  const toolbarEl = buildGlossaryToolbar(filterState, (next) => {
    filterState = next;
    sync();
  }, { debounceMs: 150 });
  toolbarHost.appendChild(toolbarEl);

  function applyHighlight(entryId) {
    const prev = listHost.querySelector('.sofos-glossary-card.is-highlighted');
    if (prev) {
      prev.classList.remove('is-highlighted');
      prev.style.outline = '';
      prev.style.outlineOffset = '';
    }
    highlightedId = entryId;
    if (!entryId) return null;
    const targetEl = listHost.querySelector(`[data-entry-id="${entryId}"]`);
    if (targetEl) {
      targetEl.classList.add('is-highlighted');
      targetEl.style.outline = '2px solid var(--blue)';
      targetEl.style.outlineOffset = '2px';
    }
    return targetEl;
  }

  function jumpToEntry(relId) {
    if (!entryById.has(relId)) return;
    let targetEl = listHost.querySelector(`[data-entry-id="${relId}"]`);
    if (!targetEl) {
      filterState = { query: '', domain: 'all' };
      toolbarEl.syncFilterState?.(filterState);
      sync();
      targetEl = listHost.querySelector(`[data-entry-id="${relId}"]`);
    }
    const elNode = applyHighlight(relId) || targetEl;
    if (elNode) {
      elNode.tabIndex = -1;
      elNode.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      elNode.focus?.({ preventScroll: true });
    }
  }

  // Re-render filtered entries whenever search query or domain pill changes.
  function sync() {
    const matches = filterGlossary(entries, filterState);
    countLine.textContent = `${matches.length} ${matches.length === 1 ? 'term' : 'terms'} shown`;
    listHost.innerHTML = '';

    if (!matches.length) {
      listHost.appendChild(el('p', 'panel muted sofos-empty', 'No glossary entries match this filter.'));
      return;
    }
    const frag = document.createDocumentFragment();
    for (const entry of matches) {
      frag.appendChild(buildGlossaryEntryCard(entry, {
        onOpenScholar: (scholarId) => navigate('scholar', { guideId: scholarId }),
        onPracticeDomain: (domId) => navigate('quiz-setup', { domains: [domId] }),
        onSelectRelated: (relId) => jumpToEntry(relId),
        resolveEntry: (id) => entryById.get(id) || null
      }));
    }
    listHost.appendChild(frag);
    if (highlightedId) {
      applyHighlight(highlightedId);
    }
  }

  sync();
  if (highlightedId) {
    jumpToEntry(highlightedId);
  }
}
