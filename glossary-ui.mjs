/**
 * Glossary UI components for Sofos. Renders search bar, domain filter pills
 * (All, D1..D5, Standalone Acronyms for domain: null), and entry cards with
 * links to Umbrella Scholar guides and Quiz study sessions.
 */

import { el } from './setup-ui.mjs';

const FILTER_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: '1', label: 'D1' },
  { id: '2', label: 'D2' },
  { id: '3', label: 'D3' },
  { id: '4', label: 'D4' },
  { id: '5', label: 'D5' },
  { id: 'standalone', label: 'Standalone Acronyms' }
];

/**
 * Render the glossary search input and domain filter pill bar.
 * @param {object} state Current filter state { query, domain }.
 * @param {function(object): void} onFilterChange Callback with updated filter state.
 * @returns {HTMLElement} Toolbar element.
 */
export function buildGlossaryToolbar(initialState, onFilterChange) {
  const current = { query: initialState.query || '', domain: initialState.domain || 'all' };
  const bar = el('div', 'sofos-glossary-toolbar');
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'sofos-input';
  input.placeholder = 'Search terms, acronyms, or objectives...';
  input.value = current.query;
  input.setAttribute('aria-label', 'Search glossary');
  input.addEventListener('input', () => {
    current.query = input.value;
    onFilterChange({ ...current });
  });
  bar.appendChild(input);

  const pills = el('div', 'sofos-pill-row');
  const pillBtns = [];
  for (const opt of FILTER_OPTIONS) {
    const btn = el('button', current.domain === opt.id ? 'sofos-pill active' : 'sofos-pill', opt.label);
    btn.type = 'button';
    btn.dataset.domain = opt.id;
    btn.addEventListener('click', () => {
      current.domain = opt.id;
      for (const pb of pillBtns) {
        pb.classList.toggle('active', pb.dataset.domain === opt.id);
      }
      onFilterChange({ ...current });
    });
    pillBtns.push(btn);
    pills.appendChild(btn);
  }
  bar.appendChild(pills);
  return bar;
}

/**
 * Render a single glossary entry card with domain badge, definition, and
 * navigation links to Umbrella Scholar or Quiz practice.
 * @param {object} entry Glossary entry object.
 * @param {object} callbacks { onOpenScholar, onPracticeDomain }.
 * @returns {HTMLElement} Article element for the entry.
 */
export function buildGlossaryEntryCard(entry, callbacks = {}) {
  const card = el('article', 'sofos-card sofos-glossary-card');
  const head = el('div', 'sofos-row-between');
  const heading = entry.acronym && entry.acronym !== entry.term
    ? `${entry.acronym} — ${entry.term}`
    : entry.term;
  head.appendChild(el('h3', 'sofos-h3', heading));

  const badgeText = entry.domain ? `D${entry.domain}${entry.objective ? ` (${entry.objective})` : ''}` : 'Standalone Acronym';
  head.appendChild(el('span', 'sofos-badge', badgeText));
  card.appendChild(head);
  card.appendChild(el('p', 'sofos-body', entry.plain_definition));

  const actions = el('div', 'sofos-action-row');
  if (entry.scholar_id && typeof callbacks.onOpenScholar === 'function') {
    const sBtn = el('button', 'sofos-btn sofos-btn-sm', 'Read Scholar Guide');
    sBtn.type = 'button';
    sBtn.addEventListener('click', () => callbacks.onOpenScholar(entry.scholar_id));
    actions.appendChild(sBtn);
  }
  if (entry.domain && typeof callbacks.onPracticeDomain === 'function') {
    const qBtn = el('button', 'sofos-btn sofos-btn-sm', `Quiz D${entry.domain}`);
    qBtn.type = 'button';
    qBtn.addEventListener('click', () => callbacks.onPracticeDomain(String(entry.domain)));
    actions.appendChild(qBtn);
  }
  if (actions.childElementCount > 0) {
    card.appendChild(actions);
  }
  return card;
}
