/**
 * Study Quiz setup screen renderer for Sofos. Allows selecting Domains 1..5,
 * D16 manual level range [minLevel, maxLevel] or autoLevel, flagged-only filter,
 * and session length, then builds the prioritized quiz pool and launches Quiz.
 */

import { state, setState } from './app-state.mjs';
import { loadBankShard } from './data-load.mjs';
import { getFlaggedIds } from './flags.mjs';
import { saveSession } from './storage.mjs';
import { getSettings } from './settings.mjs';
import { navigate } from './nav.mjs';
import { buildQuizPool } from './engine.mjs';
import { createQuizSession } from './session.mjs';
import { el, buildDomainPicker, buildLevelControls, buildPoolSizePicker } from './setup-ui.mjs';

// Load all selected learning bank shards and flatten into one pool.
async function loadSelectedShards(domains) {
  const list = domains.length ? domains : ['1', '2', '3', '4', '5'];
  const shards = await Promise.all(list.map((d) => loadBankShard('learning', d).catch(() => [])));
  return shards.flat();
}

/**
 * Render the Study Quiz setup screen into container.
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params: { domains } }.
 */
export function renderQuizSetupScreen(container, ctx = {}) {
  container.innerHTML = '';
  const settings = getSettings();
  const config = {
    domains: Array.isArray(ctx?.params?.domains) && ctx.params.domains.length
      ? ctx.params.domains.map(String)
      : ['1', '2', '3', '4', '5'],
    autoLevel: settings.autoLevel !== false,
    minLevel: 1,
    maxLevel: 4,
    onlyFlagged: false,
    poolSize: 20
  };

  const sec = el('section', 'sofos-screen sofos-setup-screen');
  sec.appendChild(el('h1', 'sofos-h1', 'Study Quiz Setup'));
  sec.appendChild(el('p', 'sofos-lead', 'Practice with instant feedback, progressive hints, and rationales.'));

  sec.appendChild(buildDomainPicker(config.domains, (next) => { config.domains = next; }));
  sec.appendChild(buildLevelControls(config, (lvl) => { Object.assign(config, lvl); }));
  sec.appendChild(buildPoolSizePicker(config.poolSize, (sz) => { config.poolSize = sz; }));

  const flagLabel = el('label', 'sofos-toggle-row');
  const flagCb = document.createElement('input');
  flagCb.type = 'checkbox';
  flagCb.addEventListener('change', () => { config.onlyFlagged = flagCb.checked; });
  flagLabel.appendChild(flagCb);
  flagLabel.appendChild(el('span', '', 'Only flagged questions'));
  sec.appendChild(flagLabel);

  const errMsg = el('p', 'sofos-error', '');
  const actions = el('div', 'sofos-action-row');
  const startBtn = el('button', 'sofos-btn sofos-btn-primary', 'Start Study Quiz');
  startBtn.type = 'button';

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

  actions.appendChild(startBtn);
  sec.appendChild(actions);
  sec.appendChild(errMsg);
  container.appendChild(sec);
}
