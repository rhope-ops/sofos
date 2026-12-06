/**
 * Glossary UI components for Sofos. Renders ICF-styled search panel, domain
 * filter pills (All, D1..D5, Standalone Acronyms), and crisp entry cards with
 * links to Scholar guides and Quiz study sessions.
 */

import { el } from './setup-ui.mjs';
import { formatGlossaryTitle } from './glossary.mjs';

const FILTER_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: '1', label: 'D1' },
  { id: '2', label: 'D2' },
  { id: '3', label: 'D3' },
  { id: '4', label: 'D4' },
  { id: '5', label: 'D5' },
  { id: 'standalone', label: 'Standalone Acronyms' }
];

const CATEGORY_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: 'term', label: 'Terms' },
  { id: 'port', label: 'Ports' },
  { id: 'metric', label: 'Metrics' },
  { id: 'acronym', label: 'Acronyms' }
];

// Build one accessible fieldset of toggle pills (used for domain and category filters).
function buildPillFieldset(legendText, options, activeId, attrKey, onSelect) {
  const fs = el('fieldset', 'sofos-fieldset');
  fs.appendChild(el('legend', 'label', legendText));
  const pills = el('div', 'sofos-pill-row');
  const btns = [];

  // Sync active class and aria-pressed state across all pills in this group.
  function sync(val) {
    for (const pb of btns) {
      const on = pb.dataset[attrKey] === val;
      pb.classList.toggle('active', on);
      pb.setAttribute('aria-pressed', String(on));
    }
  }

  for (const opt of options) {
    const isActive = activeId === opt.id;
    const btn = el('button', isActive ? 'sofos-pill active' : 'sofos-pill', opt.label);
    btn.type = 'button';
    btn.dataset[attrKey] = opt.id;
    btn.setAttribute('aria-pressed', String(isActive));
    btn.addEventListener('click', () => {
      sync(opt.id);
      onSelect(opt.id);
    });
    btns.push(btn);
    pills.appendChild(btn);
  }
  fs.appendChild(pills);
  return { fieldset: fs, sync };
}

// Build the debounced glossary search label and input element.
function buildGlossarySearchField(initialValue, onInput) {
  const searchField = el('label', 'field', 'Search');
  const input = document.createElement('input');
  input.type = 'search';
  input.className = 'sofos-input';
  input.placeholder = 'Search terms, acronyms, or objectives...';
  input.value = initialValue;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Search glossary');
  input.addEventListener('input', () => onInput(input.value));
  searchField.appendChild(input);
  return { searchField, input };
}

/**
 * Render the glossary search input, domain filter pills, and category filter pills inside an ICF .panel.
 * @param {object} initialState Current filter state { query, domain, category }.
 * @param {function(object): void} onFilterChange Callback with updated filter state.
 * @param {object} [opts] Optional settings `{ debounceMs }`.
 * @returns {HTMLElement} Toolbar panel element (with `.syncFilterState(next)` helper).
 */
export function buildGlossaryToolbar(initialState, onFilterChange, opts = {}) {
  const debounceMs = Number.isFinite(Number(opts.debounceMs)) ? Math.max(0, Number(opts.debounceMs)) : 150;
  const current = { query: initialState.query || '', domain: initialState.domain || 'all', category: initialState.category || 'all' };
  const bar = el('div', 'panel gloss-tools sofos-glossary-toolbar');
  bar.dataset.tone = 'scholar';
  let debounceTimer = null;

  // Cancel any pending debounced search update and emit the latest filter state.
  function emitNow() {
    if (debounceTimer !== null) { clearTimeout(debounceTimer); debounceTimer = null; }
    onFilterChange({ ...current });
  }

  const { searchField, input } = buildGlossarySearchField(current.query, (val) => {
    current.query = val;
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    if (debounceMs === 0) onFilterChange({ ...current });
    else debounceTimer = setTimeout(() => { debounceTimer = null; onFilterChange({ ...current }); }, debounceMs);
  });
  bar.appendChild(searchField);

  const domGroup = buildPillFieldset('Filter by domain', FILTER_OPTIONS, current.domain, 'domain', (id) => { current.domain = id; emitNow(); });
  const catGroup = buildPillFieldset('Filter by category', CATEGORY_OPTIONS, current.category, 'category', (id) => { current.category = id; emitNow(); });
  bar.append(domGroup.fieldset, catGroup.fieldset);

  bar.syncFilterState = (next = {}) => {
    if (debounceTimer !== null) { clearTimeout(debounceTimer); debounceTimer = null; }
    if (typeof next.query === 'string') { current.query = next.query; input.value = next.query; }
    if (typeof next.domain === 'string') { current.domain = next.domain; domGroup.sync(next.domain); }
    if (typeof next.category === 'string') { current.category = next.category; catGroup.sync(next.category); }
  };
  return bar;
}

/**
 * Render a single glossary entry card with domain badge, definition,
 * clickable related_ids chips, and navigation links to Scholar or Quiz practice.
 * @param {object} entry Glossary entry object.
 * @param {object} callbacks { onOpenScholar, onPracticeDomain, onSelectRelated, resolveEntry }.
 * @returns {HTMLElement} Article element for the entry.
 */
export function buildGlossaryEntryCard(entry, callbacks = {}) {
  const card = el('article', 'panel sofos-card sofos-glossary-card');
  card.dataset.entryId = entry.id;
  card.id = `glossary-${entry.id}`;

  const head = el('div', 'sofos-row-between');
  // Format heading uniformly as "Full Term (ACRONYM)" without "ACRONYM —" duplication.
  const heading = formatGlossaryTitle(entry);
  head.appendChild(el('h2', 'sofos-h3', heading));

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
        // Format related chip uniformly as "Full Term (ACRONYM)" without nested parens.
        const label = formatGlossaryTitle(target);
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
    const qBtn = el('button', 'small sofos-btn sofos-btn-sm', entry.objective ? `Quiz ${entry.objective}` : `Quiz D${entry.domain}`);
    qBtn.type = 'button';
    qBtn.dataset.tone = 'blue';
    qBtn.addEventListener('click', () => callbacks.onPracticeDomain(String(entry.domain), entry.objective || null));
    actions.appendChild(qBtn);
  }
  if (actions.childElementCount > 0) {
    card.appendChild(actions);
  }
  return card;
}
