/**
 * 6-Tab SY0-801 Cheat Sheet Hub (D-6A / F-21) for Sofos.
 * Curated, offline-ready reference tables covering Ports & Protocols,
 * Cryptography & PKI, Security Controls, Access Control Models, Risk & Recovery
 * Formulas, and CLI & Log Commands with instant filtering and single/all-tab print support.
 * Network: none (renders bundled static facts from facts-data.mjs).
 * Writes:  none (DOM updates only).
 * Credentials: none.
 */

import { CHEATSHEET_TABS } from './facts-data.mjs';

// Create a DOM element with optional className and textContent using the target document.
function mk(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

// Build a reference table DOM subtree for one cheat-sheet tab and its rows.
function buildTabSectionContent(doc, target, tab, rows) {
  const heading = mk(doc, 'div', 'cheatsheet-panel-head');
  heading.appendChild(mk(doc, 'h2', 'cheatsheet-panel-title', tab.label));
  heading.appendChild(mk(doc, 'p', 'muted cheatsheet-panel-sub', tab.subtitle));
  if (tab.refLabel) heading.appendChild(mk(doc, 'p', 'muted sofos-ref-label', tab.refLabel));
  target.appendChild(heading);

  if (!rows.length) {
    target.appendChild(mk(doc, 'p', 'muted sofos-empty', 'No rows match that filter in this tab.'));
    return;
  }

  const scrollHint = mk(doc, 'p', 'cheatsheet-scroll-hint muted', 'Swipe table horizontally →');
  scrollHint.setAttribute('aria-hidden', 'true');
  target.appendChild(scrollHint);

  const wrap = mk(doc, 'div', 'cheatsheet-table-wrap');
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('aria-label', `${tab.label} reference table`);
  wrap.tabIndex = 0;
  const table = mk(doc, 'table', 'cheatsheet-table');
  const headRow = mk(doc, 'tr');
  for (const col of tab.columns) {
    const th = mk(doc, 'th', '', col);
    th.setAttribute('scope', 'col');
    headRow.appendChild(th);
  }
  const thead = mk(doc, 'thead');
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = mk(doc, 'tbody');
  for (const row of rows) {
    const tr = mk(doc, 'tr');
    row.forEach((cell, cIdx) => {
      if (cIdx === 0) {
        const th = mk(doc, 'th', 'cheatsheet-key-cell', cell);
        th.setAttribute('scope', 'row');
        tr.appendChild(th);
      } else {
        const isCode = tab.id === 'cli' && cIdx === 2;
        const td = mk(doc, 'td', isCode ? 'cheatsheet-code-cell' : '');
        if (isCode) td.appendChild(mk(doc, 'code', '', cell));
        else td.textContent = cell;
        tr.appendChild(td);
      }
    });
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  target.appendChild(wrap);
}

// Render all 6 tabs into the print-all host, trigger window.print(), and clean up afterward.
function triggerPrintAllTabs(doc, section, allPrintHost) {
  allPrintHost.textContent = '';
  for (const tab of CHEATSHEET_TABS) {
    const block = mk(doc, 'article', 'panel cheatsheet-print-section');
    block.setAttribute('data-print-tab', tab.id);
    buildTabSectionContent(doc, block, tab, tab.rows);
    allPrintHost.appendChild(block);
  }
  allPrintHost.hidden = false;
  section.classList.add('is-printing-all');

  const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
  let cleaned = false;
  let timer = null;
  // Remove print-all state and hidden markup after printing completes or times out.
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
    section.classList.remove('is-printing-all');
    allPrintHost.hidden = true;
    allPrintHost.textContent = '';
  };

  win?.addEventListener?.('afterprint', cleanup, { once: true });
  if (typeof setTimeout === 'function') {
    timer = setTimeout(cleanup, 60000);
    timer?.unref?.();
  }
  win?.print?.();
}

const CS_ARROW_BACK = '<svg class="ico" width="14" height="14" viewBox="1 1 14 14" aria-hidden="true" focusable="false"><path d="M14.5 8H2M7.5 2.5 2 8l5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// Build uniform top breadcrumb bar (← Back to Learn) with Print Sheet / Print All Tabs actions.
function buildCheatSheetTopBar(doc, ctx, section, allPrintHost) {
  const bar = mk(doc, 'div', 'subscreen-bar');
  const left = mk(doc, 'div', 'subscreen-bar-left');
  const backBtn = mk(doc, 'button', 'small sofos-btn subscreen-back');
  backBtn.type = 'button';
  const lbl = mk(doc, 'span', 'lbl');
  lbl.innerHTML = `${CS_ARROW_BACK}Back to Learn`;
  backBtn.appendChild(lbl);
  backBtn.addEventListener('click', () => { ctx?.navigate?.('learn'); });
  left.appendChild(backBtn);
  bar.appendChild(left);

  const actions = mk(doc, 'div', 'subscreen-bar-right actions sofos-action-row cheatsheet-actions');
  const printBtn = mk(doc, 'button', 'small sofos-btn cheatsheet-print-btn', 'Print Sheet');
  printBtn.type = 'button';
  printBtn.setAttribute('data-tone', 'scholar');
  printBtn.addEventListener('click', () => {
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    win?.print?.();
  });
  const printAllBtn = mk(doc, 'button', 'small sofos-btn cheatsheet-print-all-btn', 'Print All Tabs');
  printAllBtn.type = 'button';
  printAllBtn.addEventListener('click', () => triggerPrintAllTabs(doc, section, allPrintHost));
  actions.append(printBtn, printAllBtn);
  bar.appendChild(actions);
  return bar;
}

// Build Cheat Sheets page head block.
function buildCheatSheetHeader(doc) {
  const pageHead = mk(doc, 'div', 'page-head');
  pageHead.appendChild(mk(doc, 'p', 'label', 'SY0-801 Quick Reference'));
  pageHead.appendChild(mk(doc, 'h1', 'sofos-h1', 'Cheat Sheets'));
  return pageHead;
}

// Build accessible tablist bar with arrow-key navigation across all 6 cheat-sheet tabs.
function buildTabList(doc, onSelect) {
  const tablist = mk(doc, 'div', 'cheatsheet-tabs');
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', 'SY0-801 Cheat Sheet categories');

  const tabButtons = new Map();
  CHEATSHEET_TABS.forEach((tab, idx) => {
    const btn = mk(doc, 'button', 'cheatsheet-tab', tab.label);
    btn.type = 'button';
    btn.id = `cs-tab-${tab.id}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-controls', `cs-panel-${tab.id}`);
    btn.setAttribute('data-tab', tab.id);
    btn.addEventListener('click', () => onSelect(tab.id));
    btn.addEventListener('keydown', (ev) => {
      let nextIdx = idx;
      if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % CHEATSHEET_TABS.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + CHEATSHEET_TABS.length) % CHEATSHEET_TABS.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = CHEATSHEET_TABS.length - 1;
      else return;
      ev.preventDefault();
      const target = CHEATSHEET_TABS[nextIdx];
      onSelect(target.id);
      tabButtons.get(target.id)?.focus?.();
    });
    tabButtons.set(tab.id, btn);
    tablist.appendChild(btn);
  });
  return { tablist, tabButtons };
}

// Build the search filter toolbar and live status counter for the active cheat-sheet tab.
function buildFilterToolbar(doc, onQuery) {
  const filterRow = mk(doc, 'div', 'panel cheatsheet-toolbar');
  filterRow.setAttribute('data-tone', 'scholar');
  const filterLabel = mk(doc, 'label', 'sr-only', 'Filter current cheat sheet');
  filterLabel.setAttribute('for', 'cheatsheet-filter-input');
  const filterInput = mk(doc, 'input', 'cheatsheet-filter');
  filterInput.id = 'cheatsheet-filter-input';
  filterInput.type = 'search';
  filterInput.placeholder = 'Filter rows (port, cipher, control, formula, command)…';
  filterInput.setAttribute('aria-label', 'Filter cheat sheet rows');
  filterInput.addEventListener('input', () => onQuery(filterInput.value || ''));
  const statusLine = mk(doc, 'p', 'status count sofos-muted cheatsheet-status', '');
  statusLine.setAttribute('role', 'status');
  filterRow.append(filterLabel, filterInput, statusLine);
  return { filterRow, statusLine };
}

/**
 * Render the 6-Tab SY0-801 Cheat Sheet Hub into the provided container.
 * @param {HTMLElement} main Root screen container.
 * @param {object} ctx Screen context with optional { state, navigate, params: { tab } }.
 */
export function renderCheatSheetsScreen(main, ctx = {}) {
  const doc = main.ownerDocument || document;
  main.textContent = '';
  const requestedTab = String(ctx?.params?.tab || '').toLowerCase();
  let activeTabId = CHEATSHEET_TABS.some((t) => t.id === requestedTab) ? requestedTab : CHEATSHEET_TABS[0].id;
  let query = '';
  const section = mk(doc, 'section', 'sofos-screen sofos-cheatsheets-screen');
  const allPrintHost = mk(doc, 'div', 'cheatsheet-all-print');
  allPrintHost.hidden = true;
  section.append(
    buildCheatSheetTopBar(doc, ctx, section, allPrintHost),
    buildCheatSheetHeader(doc),
  );

  // Switch active tab and re-render the visible panel.
  const selectTab = (tabId) => {
    if (!CHEATSHEET_TABS.some((t) => t.id === tabId)) return;
    activeTabId = tabId;
    ctx?.setState?.({ lastNonQuizRoute: { screen: 'cheatsheets', params: { tab: tabId } } });
    syncTabs();
    renderActivePanel();
  };

  const { tablist, tabButtons } = buildTabList(doc, selectTab);
  const { filterRow, statusLine } = buildFilterToolbar(doc, (val) => { query = val; renderActivePanel(); });
  const panelHost = mk(doc, 'div', 'panel cheatsheet-panel');
  panelHost.setAttribute('role', 'tabpanel');
  panelHost.tabIndex = 0;
  section.append(tablist, filterRow, panelHost, allPrintHost);
  main.appendChild(section);

  // Synchronize aria-selected, tabindex, and panel labelling with the active tab.
  function syncTabs() {
    for (const tab of CHEATSHEET_TABS) {
      const btn = tabButtons.get(tab.id);
      const isSelected = tab.id === activeTabId;
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.tabIndex = isSelected ? 0 : -1;
      btn.classList.toggle('is-active', isSelected);
    }
    panelHost.id = `cs-panel-${activeTabId}`;
    panelHost.setAttribute('aria-labelledby', `cs-tab-${activeTabId}`);
  }

  // Filter rows for the current tab and render them into panelHost.
  function renderActivePanel() {
    const tab = CHEATSHEET_TABS.find((t) => t.id === activeTabId) || CHEATSHEET_TABS[0];
    const needle = query.trim().toLowerCase();
    const filteredRows = needle
      ? tab.rows.filter((row) => row.some((cell) => String(cell).toLowerCase().includes(needle)))
      : tab.rows;
    statusLine.textContent = `${filteredRows.length} of ${tab.rows.length} ${tab.rows.length === 1 ? 'row' : 'rows'} shown`;
    panelHost.textContent = '';
    buildTabSectionContent(doc, panelHost, tab, filteredRows);
  }
  syncTabs();
  renderActivePanel();
}

export { CHEATSHEET_TABS };
