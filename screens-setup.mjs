/**
 * Study Quiz setup screen renderer for Sofos matching ICF Companion's layout:
 * Step 1 (Domains), Step 2 (POOL / QUESTIONS with Weighted | Random | Smart
 * and 10 | 20 | 30 | 50 | All connected segmented bars), flagged-only card,
 * collapsible D16 Difficulty Level, and bottom ← Mode | Study → buttons.
 */

import { state, setState } from './app-state.mjs';
import { loadBankShard } from './data-load.mjs';
import { getFlaggedIds } from './flags.mjs';
import { saveSession } from './storage.mjs';
import { getSettings } from './settings.mjs';
import { navigate } from './nav.mjs';
import { buildQuizPool } from './engine.mjs';
import { createQuizSession } from './session.mjs';
import { el, buildDomainPicker, buildPoolKindPicker, buildPoolSizePicker } from './setup-ui.mjs';

// Load all selected learning bank shards and flatten into one pool.
async function loadSelectedShards(domains) {
  const list = domains.length ? domains : ['1', '2', '3', '4', '5'];
  const shards = await Promise.all(list.map((d) => loadBankShard('learning', d).catch(() => [])));
  return shards.flat();
}

/**
 * Render the Study Quiz setup screen into container using Pool layout.
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params: { domains } }.
 */
export function renderQuizSetupScreen(container, ctx = {}) {
  container.innerHTML = '';
  const config = {
    domains: Array.isArray(ctx?.params?.domains) && ctx.params.domains.length
      ? ctx.params.domains.map(String)
      : ['1', '2', '3', '4', '5'],
    poolKind: 'smart',
    autoLevel: false,
    minLevel: 1,
    maxLevel: 4,
    onlyFlagged: false,
    poolSize: 20
  };

  const sec = el('section', 'sofos-screen sofos-setup-screen');

  const head = el('div', 'page-head');
  head.appendChild(el('p', 'label', 'Standard Bank · Instant Feedback'));
  head.appendChild(el('h1', 'sofos-h1', 'Quiz Setup'));
  sec.appendChild(head);

  const domPanel = el('section', 'panel');
  domPanel.dataset.tone = 'blue';
  const domHead = el('div', 'step-head');
  domHead.appendChild(el('span', 'num', 'Step 1'));
  domHead.appendChild(el('h2', '', 'Domains'));
  domPanel.append(domHead, buildDomainPicker(config.domains, (next) => { config.domains = next; }));
  sec.appendChild(domPanel);

  const poolPanel = el('section', 'panel');
  poolPanel.dataset.tone = 'blue';
  const poolHead = el('div', 'step-head');
  poolHead.appendChild(el('span', 'num', 'Pool'));
  poolHead.appendChild(el('h2', '', 'Questions'));
  poolPanel.append(
    poolHead,
    buildPoolKindPicker(config.poolKind, (k) => { config.poolKind = k; }),
    buildPoolSizePicker(config.poolSize, (sz) => { config.poolSize = sz; })
  );
  sec.appendChild(poolPanel);

  const flagLabel = el('label', 'card row sofos-toggle-row');
  flagLabel.dataset.tone = 'blue';
  const flagCb = document.createElement('input');
  flagCb.type = 'checkbox';
  flagCb.addEventListener('change', () => { config.onlyFlagged = flagCb.checked; });
  const flagText = el('span', '');
  flagText.innerHTML = '<strong>Only Flagged Questions</strong><em style="display:block;flex-basis:100%;color:var(--muted);font-size:var(--t2);font-style:normal">Study only questions you flagged for review.</em>';
  flagLabel.append(flagCb, flagText);
  sec.appendChild(flagLabel);

  const errMsg = el('p', 'sofos-error', '');
  const actions = el('div', 'navrow actions sofos-action-row');
  const backBtn = el('button', 'sofos-btn', '← Mode');
  backBtn.type = 'button';
  backBtn.addEventListener('click', () => navigate('mode'));

  const startBtn = el('button', 'primary sofos-btn sofos-btn-primary', 'Study →');
  startBtn.type = 'button';
  startBtn.dataset.tone = 'blue';
  startBtn.addEventListener('click', async () => {
    errMsg.textContent = '';
    startBtn.disabled = true;
    const items = await loadSelectedShards(config.domains);
    const pool = buildQuizPool(items, state.stats || {}, {
      ...config,
      flaggedIds: getFlaggedIds(),
      allowFallback: true
    });
    startBtn.disabled = false;
    if (!pool.length) {
      errMsg.textContent = 'No questions match the selected filters.';
      return;
    }
    const session = createQuizSession(pool, config);
    saveSession(session);
    setState({ session });
    navigate('quiz');
  });

  actions.append(backBtn, startBtn);
  sec.append(errMsg, actions);
  container.appendChild(sec);
}
