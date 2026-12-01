/**
 * Glossary UI components for Sofos. Renders ICF-styled search panel, domain
 * filter pills (All, D1..D5, Standalone Acronyms), and crisp entry cards with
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
 * Render the glossary search input and domain filter pill bar inside an ICF .panel.
 * @param {object} initialState Current filter state { query, domain }.
 * @param {function(object): void} onFilterChange Callback with updated filter state.
 * @param {object} [opts] Optional settings `{ debounceMs }`.
 * @returns {HTMLElement} Toolbar panel element (with `.syncFilterState(next)` helper).
 */
export function buildGlossaryToolbar(initialState, onFilterChange, opts = {}) {
  const debounceMs = Number.isFinite(Number(opts.debounceMs)) ? Math.max(0, Number(opts.debounceMs)) : 150;
  const current = { query: initialState.query || '', domain: initialState.domain || 'all' };
  const bar = el('div', 'panel gloss-tools sofos-glossary-toolbar');
  let debounceTimer = null;

  const searchField = el('label', 'field', 'Search');
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'sofos-input';
  input.placeholder = 'Search terms, acronyms, or objectives...';
  input.value = current.query;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Search glossary');
  input.addEventListener('input', () => {
    current.query = input.value;
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
    }
    if (debounceMs === 0) {
      onFilterChange({ ...current });
    } else {
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        onFilterChange({ ...current });
      }, debounceMs);
    }
  });
  searchField.appendChild(input);
  bar.appendChild(searchField);

  const fs = el('fieldset', 'sofos-fieldset');
  fs.appendChild(el('legend', 'label', 'Filter by domain'));
  const pills = el('div', 'sofos-pill-row');
  const pillBtns = [];

  function syncPills(domainId) {
    for (const pb of pillBtns) {
      const on = pb.dataset.domain === domainId;
      pb.classList.toggle('active', on);
      pb.setAttribute('aria-pressed', String(on));
    }
  }

  for (const opt of FILTER_OPTIONS) {
    const isActive = current.domain === opt.id;
    const btn = el('button', isActive ? 'sofos-pill active' : 'sofos-pill', opt.label);
    btn.type = 'button';
    btn.dataset.domain = opt.id;
    btn.dataset.tone = 'scholar';
    btn.setAttribute('aria-pressed', String(isActive));
    btn.addEventListener('click', () => {
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      current.domain = opt.id;
      syncPills(opt.id);
      onFilterChange({ ...current });
    });
    pillBtns.push(btn);
    pills.appendChild(btn);
  }
  fs.appendChild(pills);
  bar.appendChild(fs);

  bar.syncFilterState = (next = {}) => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (typeof next.query === 'string') {
      current.query = next.query;
      input.value = next.query;
    }
    if (typeof next.domain === 'string') {
      current.domain = next.domain;
      syncPills(next.domain);
    }
  };

  return bar;
}

/**
 * Render a single glossary entry card with domain badge, definition,
 * clickable related_ids chips, and navigation links to Umbrella Scholar or Quiz practice.
 * @param {object} entry Glossary entry object.
 * @param {object} callbacks { onOpenScholar, onPracticeDomain, onSelectRelated, resolveEntry }.
 * @returns {HTMLElement} Article element for the entry.
 */
export function buildGlossaryEntryCard(entry, callbacks = {}) {
  const card = el('article', 'panel sofos-card sofos-glossary-card');
  card.dataset.entryId = entry.id;
  card.id = `glossary-${entry.id}`;

  const head = el('div', 'sofos-row-between');
  const heading = entry.acronym && entry.acronym !== entry.term
    ? `${entry.acronym} — ${entry.term}`
    : entry.term;
  head.appendChild(el('h3', 'sofos-h3', heading));

  const badgeText = entry.domain ? `D${entry.domain}${entry.objective ? ` · ${entry.objective}` : ''}` : 'Standalone Acronym';
  const badge = el('span', 'tag sofos-badge', badgeText);
  badge.dataset.tone = entry.domain ? 'scholar' : 'blue';
  head.appendChild(badge);
  card.appendChild(head);
  card.appendChild(el('p', 'sofos-body', entry.plain_definition));

  if (Array.isArray(entry.related_ids) && entry.related_ids.length > 0 && typeof callbacks.onSelectRelated === 'function') {
    const resolved = [];
    for (const relId of entry.related_ids) {
      if (typeof callbacks.resolveEntry === 'function') {
        const target = callbacks.resolveEntry(relId);
        if (!target) continue;
        const label = target.acronym && target.acronym !== target.term
          ? `${target.acronym} (${target.term})`
          : target.term;
        resolved.push({ id: relId, label });
      } else {
        resolved.push({ id: relId, label: relId });
      }
    }
    if (resolved.length > 0) {
      const relRow = el('div', 'sofos-pill-row sofos-related-row');
      relRow.appendChild(el('span', 'sofos-muted', 'Related:'));
      for (const rel of resolved) {
        const chip = el('button', 'sofos-pill', rel.label);
        chip.type = 'button';
        chip.dataset.relatedId = rel.id;
        chip.dataset.tone = 'scholar';
        chip.setAttribute('aria-label', `Jump to related term: ${rel.label}`);
        chip.addEventListener('click', () => callbacks.onSelectRelated(rel.id));
        relRow.appendChild(chip);
      }
      card.appendChild(relRow);
    }
  }

  const actions = el('div', 'actions sofos-action-row');
  if (entry.scholar_id && typeof callbacks.onOpenScholar === 'function') {
    const sBtn = el('button', 'small sofos-btn sofos-btn-sm', 'Read Scholar Guide');
    sBtn.type = 'button';
    sBtn.dataset.tone = 'scholar';
    sBtn.addEventListener('click', () => callbacks.onOpenScholar(entry.scholar_id));
    actions.appendChild(sBtn);
  }
  if (entry.domain && typeof callbacks.onPracticeDomain === 'function') {
    const qBtn = el('button', 'small sofos-btn sofos-btn-sm', `Quiz D${entry.domain}`);
    qBtn.type = 'button';
    qBtn.dataset.tone = 'blue';
    qBtn.addEventListener('click', () => callbacks.onPracticeDomain(String(entry.domain)));
    actions.appendChild(qBtn);
  }
  if (actions.childElementCount > 0) {
    card.appendChild(actions);
  }
  return card;
}
