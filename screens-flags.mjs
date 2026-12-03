/**
 * Dedicated Flagged Questions & Notes Workbench screen (`F-22`).
 * Lists all flagged items with domain filter, inline editable personal notes
 * persisted via `flags.mjs`, unflag controls, and a "Study flagged (N)" launcher.
 */

import { state as defaultState, setState, DOMAIN_NAMES } from './app-state.mjs';
import { loadAllBankShards } from './data-load.mjs';
import { getFlaggedEntries, getFlaggedIds, updateFlagNote, unflagItem } from './flags.mjs';
import { createQuizSession } from './session.mjs';
import { getSettings } from './settings.mjs';
import { saveSession } from './storage.mjs';
import { navigate as defaultNavigate } from './nav.mjs';
import { el, arrowButton } from './setup-ui.mjs';

let renderSequence = 0;

// Resolve flagged item IDs against learning and test bank shards.
async function resolveFlaggedItems(entries) {
  if (!entries.length) {
    return new Map();
  }
  const needsTest = entries.some((e) => String(e.id).startsWith('T'));
  const needsLearning = entries.some((e) => !String(e.id).startsWith('T'));
  const loads = [];
  if (needsLearning) loads.push(loadAllBankShards('learning').catch(() => []));
  if (needsTest) loads.push(loadAllBankShards('test').catch(() => []));
  const pools = await Promise.all(loads);
  const byId = new Map();
  for (const list of pools) {
    for (const item of list || []) {
      if (item?.id) byId.set(item.id, item);
    }
  }
  return byId;
}

// Infer SY0-801 domain (1..5) from an item object or its canonical ID prefix (e.g. L20001 / T40010).
function inferDomain(entry, item) {
  if (item?.domain !== undefined && item?.domain !== null) {
    return String(item.domain);
  }
  const m = String(entry?.id || '').match(/^[LT]([1-5])/i);
  return m ? m[1] : '0';
}

// Build the empty-state panel shown when zero items are flagged.
function buildEmptyPanel(navFn) {
  const panel = el('section', 'panel flagged-empty');
  panel.dataset.tone = 'gold';
  panel.append(
    el('h2', '', 'No flagged questions yet'),
    el('p', 'muted', 'Flag any question during a Study Quiz or Practice Exam to save it here with your own personal notes.'),
  );
  const actions = el('div', 'actions sofos-action-row');
  const quizBtn = arrowButton('primary sofos-btn sofos-btn-primary', 'Start Study Quiz', 'next');
  quizBtn.addEventListener('click', () => navFn('quiz-setup'));
  const homeBtn = el('button', 'sofos-btn', 'Return Home');
  homeBtn.type = 'button';
  homeBtn.addEventListener('click', () => navFn('home'));
  actions.append(quizBtn, homeBtn);
  panel.appendChild(actions);
  return panel;
}

// Build one flagged question card with metadata, stem, inline note editor, and unflag button.
function buildFlaggedCard(entry, item, onUnflag) {
  const id = entry.id;
  const dom = inferDomain(entry, item);
  const card = el('article', 'panel flagged-card');
  card.dataset.tone = 'gold';
  card.dataset.itemId = id;

  const head = el('div', 'flagged-card-head');
  const meta = el('div', 'sofos-meta-row');
  const domLabel = dom !== '0' ? `D${dom} · ${item?.objective || DOMAIN_NAMES[dom] || 'SY0-801'}` : 'SY0-801';
  meta.appendChild(el('span', 'unit-label', domLabel));
  meta.appendChild(el('span', 'tag mono', id));
  if (item?.format && item.format !== 'single') {
    const fmtLabel = item.format === 'choose-n'
      ? `Choose ${item.n || (item.key?.length || 2)}`
      : `PBQ: ${item.format}`;
    meta.appendChild(el('span', 'tag sofos-badge', fmtLabel));
  }

  const unflagBtn = el('button', 'small sofos-btn flagged-unflag-btn', 'Unflag');
  unflagBtn.type = 'button';
  unflagBtn.setAttribute('aria-label', `Unflag question ${id}`);
  unflagBtn.addEventListener('click', () => onUnflag(id));
  head.append(meta, unflagBtn);
  card.appendChild(head);

  const stemText = item?.stem || `Question ${id} (not available in loaded shards)`;
  card.appendChild(el('p', 'flagged-stem', stemText));

  const noteWrap = el('div', 'flagged-note-wrap');
  const noteHead = el('div', 'row-between');
  const noteId = `flagged-note-${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const label = el('label', 'label', 'Personal note');
  label.setAttribute('for', noteId);
  const statusEl = el('span', 'flagged-note-status muted', '');
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');
  noteHead.append(label, statusEl);

  const textarea = document.createElement('textarea');
  textarea.id = noteId;
  textarea.className = 'flagged-note-input';
  textarea.rows = 2;
  textarea.placeholder = 'Add a personal study note, mnemonic, or reminder…';
  textarea.value = String(entry.detail?.note || '');

  let saveTimer = null;
  const persistNote = () => {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    updateFlagNote(id, textarea.value);
    entry.detail = { ...(entry.detail || {}), note: textarea.value.trim() };
    statusEl.textContent = 'Saved';
  };

  textarea.addEventListener('input', () => {
    statusEl.textContent = 'Saving…';
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(persistNote, 300);
  });
  textarea.addEventListener('blur', persistNote);

  noteWrap.append(noteHead, textarea);
  card.appendChild(noteWrap);
  return card;
}

/**
 * Render the Flagged Questions & Notes Workbench screen (`F-22`).
 * Supports domain filtering, inline personal notes persisted via `flags.mjs`,
 * unflagging, and launching a focused "Study flagged (N)" quiz session.
 * @param {HTMLElement} container Root screen container.
 * @param {object} [stateArg] Optional app state object (falls back to global `state`).
 * @param {function|object} [navArg] Optional navigate function or nav module (falls back to `navigate`).
 */
export function renderFlaggedScreen(container, stateArg = defaultState, navArg = defaultNavigate) {
  const seq = ++renderSequence;
  const appState = (stateArg && typeof stateArg === 'object' && 'screen' in stateArg) ? stateArg : defaultState;
  const navFn = typeof navArg === 'function'
    ? navArg
    : (typeof navArg?.navigate === 'function' ? navArg.navigate : defaultNavigate);

  container.innerHTML = '';
  const sec = el('section', 'sofos-screen flagged-screen');

  const head = el('div', 'page-head');
  const lbl = el('p', 'label', 'Review Workbench');
  const tag = el('span', 'tag', 'Flagged');
  tag.dataset.tone = 'gold';
  lbl.appendChild(tag);
  head.append(
    lbl,
    el('h1', 'sofos-h1', 'Flagged Questions & Notes'),
    el('p', 'lede sofos-lead', 'Review bookmarked questions, keep personal notes, and drill your flagged set.'),
  );
  sec.appendChild(head);

  const initialEntries = getFlaggedEntries();
  if (!initialEntries.length) {
    sec.appendChild(buildEmptyPanel(navFn));
    container.appendChild(sec);
    return;
  }

  const bodyHost = el('div', 'stack');
  bodyHost.appendChild(el('p', 'muted', 'Loading flagged questions…'));
  sec.appendChild(bodyHost);
  container.appendChild(sec);

  let activeDomain = 'all';

  resolveFlaggedItems(initialEntries).then((itemsById) => {
    if (seq !== renderSequence) return;

    const renderList = () => {
      bodyHost.innerHTML = '';
      const entries = getFlaggedEntries();
      if (!entries.length) {
        bodyHost.appendChild(buildEmptyPanel(navFn));
        return;
      }

      // Compute per-domain counts for filter pills.
      const domainCounts = { all: entries.length, '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
      const enriched = entries.map((entry) => {
        const item = itemsById.get(entry.id) || null;
        const domain = inferDomain(entry, item);
        if (domainCounts[domain] !== undefined) {
          domainCounts[domain] += 1;
        }
        return { entry, item, domain };
      });

      if (activeDomain !== 'all' && domainCounts[activeDomain] === 0) {
        activeDomain = 'all';
      }

      const filtered = activeDomain === 'all'
        ? enriched
        : enriched.filter((row) => row.domain === activeDomain);
      const launchableItems = filtered.map((row) => row.item).filter(Boolean);

      // Toolbar: domain filter pills + "Study flagged (N)" launch CTA.
      const toolbar = el('div', 'panel flagged-toolbar');
      toolbar.dataset.tone = 'gold';

      const filterBar = el('div', 'flagged-filter-bar sofos-pill-row');
      filterBar.setAttribute('role', 'group');
      filterBar.setAttribute('aria-label', 'Filter flagged questions by domain');
      const filterDefs = [
        ['all', `All (${domainCounts.all})`],
        ['1', `D1 (${domainCounts['1']})`],
        ['2', `D2 (${domainCounts['2']})`],
        ['3', `D3 (${domainCounts['3']})`],
        ['4', `D4 (${domainCounts['4']})`],
        ['5', `D5 (${domainCounts['5']})`],
      ];
      for (const [domKey, text] of filterDefs) {
        const pill = el('button', 'sofos-pill', text);
        pill.type = 'button';
        const isActive = activeDomain === domKey;
        pill.classList.toggle('active', isActive);
        pill.setAttribute('aria-pressed', String(isActive));
        if (domKey !== 'all' && domainCounts[domKey] === 0) {
          pill.disabled = true;
        }
        pill.addEventListener('click', () => {
          activeDomain = domKey;
          renderList();
        });
        filterBar.appendChild(pill);
      }

      const launchRow = el('div', 'flagged-launch-row row-between');
      launchRow.appendChild(el('span', 'muted', `Showing ${filtered.length} of ${entries.length} flagged`));
      const launchBtn = arrowButton(
        'primary sofos-btn sofos-btn-primary flagged-launch-btn',
        `Study flagged (${launchableItems.length})`,
        'next',
      );
      launchBtn.disabled = launchableItems.length === 0;
      launchBtn.addEventListener('click', () => {
        if (!launchableItems.length) return;
        const session = createQuizSession(launchableItems, { mode: 'flagged', pool: 'flagged', domain: activeDomain, studyMode: getSettings().studyMode });
        saveSession(session);
        setState({ session, flags: getFlaggedIds() });
        if (appState && appState !== defaultState) {
          appState.session = session;
        }
        navFn('quiz');
      });
      launchRow.appendChild(launchBtn);

      toolbar.append(filterBar, launchRow);
      bodyHost.appendChild(toolbar);

      const listEl = el('div', 'flagged-list');
      for (const row of filtered) {
        listEl.appendChild(buildFlaggedCard(row.entry, row.item, (idToRemove) => {
          unflagItem(idToRemove);
          const nextIds = getFlaggedIds();
          setState({ flags: nextIds });
          if (appState && appState !== defaultState) {
            appState.flags = nextIds;
          }
          renderList();
        }));
      }
      bodyHost.appendChild(listEl);

      const footerActions = el('div', 'actions sofos-action-row');
      const homeBtn = el('button', 'sofos-btn', 'Return Home');
      homeBtn.type = 'button';
      homeBtn.addEventListener('click', () => navFn('home'));
      footerActions.appendChild(homeBtn);
      bodyHost.appendChild(footerActions);
    };

    renderList();
  });
}
