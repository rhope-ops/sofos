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

  toolbarHost.appendChild(buildGlossaryToolbar(filterState, (next) => {
    filterState = next;
    sync();
  }));

  // Re-render filtered entries whenever search query or domain pill changes.
  function sync() {
    const matches = filterGlossary(entries, filterState);
    countLine.textContent = `${matches.length} ${matches.length === 1 ? 'term' : 'terms'} shown`;
    listHost.innerHTML = '';

    if (!matches.length) {
      listHost.appendChild(el('p', 'panel muted sofos-empty', 'No glossary entries match this filter.'));
      return;
    }
    for (const entry of matches) {
      listHost.appendChild(buildGlossaryEntryCard(entry, {
        onOpenScholar: (scholarId) => navigate('scholar', { guideId: scholarId }),
        onPracticeDomain: (domId) => navigate('quiz-setup', { domains: [domId] })
      }));
    }
  }

  sync();
}
