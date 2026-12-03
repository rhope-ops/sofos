/**
 * Study Quiz setup screen renderer for Sofos:
 * Step 1 (Domains & Objectives), Step 2 (Pool Mode, Length, Format/PBQ filter),
 * D16 Difficulty Level (autoLevel + L1-L4 range), Missed-only & Flagged-only toggles,
 * live matching question count, and bottom Mode (back) | Study (next) buttons.
 */

import { state, setState } from './app-state.mjs';
import { loadBankShard } from './data-load.mjs';
import { getFlaggedIds } from './flags.mjs';
import { getSettings } from './settings.mjs';
import { saveSession, loadStats } from './storage.mjs';
import { navigate } from './nav.mjs';
import { buildQuizPool, computeAutoLevelRange } from './engine.mjs';
import { createQuizSession } from './session.mjs';
import {
  el,
  arrowButton,
  buildDomainPicker,
  buildObjectivePicker,
  buildLevelControls,
  buildPoolKindPicker,
  buildPoolSizePicker,
  buildFormatPicker,
} from './setup-ui.mjs';

// Load all selected learning bank shards and flatten into one pool.
async function loadSelectedShards(domains) {
  const list = domains.length ? domains : ['1', '2', '3', '4', '5'];
  const shards = await Promise.all(list.map((d) => loadBankShard('learning', d).catch(() => [])));
  return shards.flat();
}

// Compute live count of Learning Bank items matching the active D16 filters using manifest.items.
export function countMatchingItems(manifest, stats, config, flaggedIds = []) {
  const itemsMap = manifest?.items || {};
  const entries = Object.entries(itemsMap);
  if (!entries.length) return null;

  const domSet = Array.isArray(config.domains) && config.domains.length
    ? new Set(config.domains.map(String))
    : null;
  const objSet = Array.isArray(config.objectives) && config.objectives.length
    ? new Set(config.objectives.map(String))
    : null;
  const flagSet = config.onlyFlagged ? new Set(flaggedIds) : null;
  const onlyMissed = Boolean(config.onlyMissed);
  const fmt = String(config.formatFilter || 'all');
  const [minL, maxL] = config.autoLevel
    ? computeAutoLevelRange(stats)
    : [Math.max(1, Number(config.minLevel) || 1), Math.min(4, Number(config.maxLevel) || 4)];
  const lo = Math.min(minL, maxL);
  const hi = Math.max(minL, maxL);

  let count = 0;
  for (const [id, meta] of entries) {
    if (!meta || meta.bank === 'test') continue;
    if (domSet && !domSet.has(String(meta.domain))) continue;
    if (objSet && !objSet.has(String(meta.objective))) continue;
    if (flagSet && !flagSet.has(id)) continue;
    if (onlyMissed) {
      const rec = stats?.[id];
      const missed = Boolean(rec && rec.attempts > 0 && (rec.lastScoreBp !== undefined ? Number(rec.lastScoreBp) < 10000 : (Number(rec.scoreSumBp) || 0) / rec.attempts < 10000));
      if (!missed) continue;
    }
    const isPbq = meta.format === 'order' || meta.format === 'match' || meta.format === 'place';
    if (fmt === 'pbq' && !isPbq) continue;
    if (fmt === 'mc' && isPbq) continue;
    const lvl = Number(meta.level) || 2;
    if (lvl < lo || lvl > hi) continue;
    count += 1;
  }
  return count;
}

/**
 * Render the Study Quiz setup screen into container using Pool layout + D16 controls.
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params: { domains, objectives, onlyMissed, formatFilter } }.
 */
export function renderQuizSetupScreen(container, ctx = {}) {
  container.innerHTML = '';
  const stats = loadStats();
  const flaggedIds = getFlaggedIds();
  const config = {
    domains: Array.isArray(ctx?.params?.domains) && ctx.params.domains.length
      ? ctx.params.domains.map(String)
      : ['1', '2', '3', '4', '5'],
    objectives: Array.isArray(ctx?.params?.objectives) && ctx.params.objectives.length
      ? ctx.params.objectives.map(String)
      : [],
    poolKind: 'smart',
    formatFilter: ctx?.params?.formatFilter || 'all',
    autoLevel: false,
    minLevel: 1,
    maxLevel: 4,
    onlyMissed: Boolean(ctx?.params?.onlyMissed),
    onlyFlagged: Boolean(ctx?.params?.onlyFlagged),
    poolSize: 20,
  };

  const sec = el('section', 'sofos-screen sofos-setup-screen');

  const head = el('div', 'page-head');
  head.appendChild(el('p', 'label', 'Standard Bank · Instant Feedback'));
  head.appendChild(el('h1', 'sofos-h1', 'Quiz'));
  sec.appendChild(head);

  const matchLine = el('p', 'label sofos-match-count', '');
  matchLine.setAttribute('aria-live', 'polite');

  const errMsg = el('p', 'sofos-error', '');
  const startBtn = arrowButton('primary sofos-btn sofos-btn-primary', 'Study');
  startBtn.dataset.tone = 'blue';

  const refreshMatchCount = () => {
    const n = countMatchingItems(state.manifest, stats, config, flaggedIds);
    if (n === null) {
      matchLine.textContent = '';
      startBtn.disabled = false;
      return;
    }
    const effectiveSize = config.poolSize > 0 ? Math.min(config.poolSize, n) : n;
    matchLine.textContent = n === 0
      ? '0 matching questions — broaden a filter to start.'
      : `${n} matching ${n === 1 ? 'question' : 'questions'} available${config.poolSize > 0 && n > config.poolSize ? ` (drawing ${effectiveSize})` : ''}`;
    startBtn.disabled = n === 0;
  };

  const objPicker = buildObjectivePicker(state.manifest, config.domains, config.objectives, (nextObjs) => {
    config.objectives = nextObjs;
    refreshMatchCount();
  });

  const domPanel = el('section', 'panel');
  const domHead = el('div', 'step-head');
  domHead.appendChild(el('span', 'num', 'Step 1'));
  domHead.appendChild(el('h2', '', 'Domains & Objectives'));
  domPanel.append(
    domHead,
    buildDomainPicker(config.domains, (next) => {
      config.domains = next;
      objPicker.updateDomains(next);
      refreshMatchCount();
    }),
    objPicker.element,
  );
  sec.appendChild(domPanel);

  const poolPanel = el('section', 'panel');
  const poolHead = el('div', 'step-head');
  poolHead.appendChild(el('span', 'num', 'Pool'));
  poolHead.appendChild(el('h2', '', 'Questions & Format'));
  poolPanel.append(
    poolHead,
    buildPoolKindPicker(config.poolKind, (k) => { config.poolKind = k; }),
    buildPoolSizePicker(config.poolSize, (sz) => { config.poolSize = sz; refreshMatchCount(); }),
    buildFormatPicker(config.formatFilter, (fmt) => { config.formatFilter = fmt; refreshMatchCount(); }),
  );
  sec.appendChild(poolPanel);

  const levelPanel = el('section', 'panel');
  const levelDetails = document.createElement('details');
  levelDetails.className = 'sofos-level-details';
  const levelSum = document.createElement('summary');
  levelSum.style.cursor = 'pointer';
  levelSum.style.fontWeight = '600';
  levelSum.textContent = 'Difficulty Level (L1–L4)';
  levelDetails.append(
    levelSum,
    buildLevelControls(config, (lvlCfg) => {
      config.autoLevel = lvlCfg.autoLevel;
      config.minLevel = lvlCfg.minLevel;
      config.maxLevel = lvlCfg.maxLevel;
      refreshMatchCount();
    }),
  );
  levelPanel.appendChild(levelDetails);
  sec.appendChild(levelPanel);

  const missedLabel = el('label', 'card row sofos-toggle-row');
  missedLabel.dataset.tone = 'blue';
  const missedCb = document.createElement('input');
  missedCb.type = 'checkbox';
  missedCb.checked = config.onlyMissed;
  missedCb.addEventListener('change', () => {
    config.onlyMissed = missedCb.checked;
    refreshMatchCount();
  });
  const missedText = el('span', '');
  missedText.innerHTML = '<strong>Only Missed Questions</strong><em style="display:block;flex-basis:100%;color:var(--muted);font-size:var(--t2);font-style:normal">Drill only questions you missed on your most recent attempt.</em>';
  missedLabel.append(missedCb, missedText);
  sec.appendChild(missedLabel);

  const flagLabel = el('label', 'card row sofos-toggle-row');
  flagLabel.dataset.tone = 'blue';
  const flagCb = document.createElement('input');
  flagCb.type = 'checkbox';
  flagCb.checked = config.onlyFlagged;
  flagCb.addEventListener('change', () => {
    config.onlyFlagged = flagCb.checked;
    refreshMatchCount();
  });
  const flagText = el('span', '');
  flagText.innerHTML = '<strong>Only Flagged Questions</strong><em style="display:block;flex-basis:100%;color:var(--muted);font-size:var(--t2);font-style:normal">Study only questions you flagged for review.</em>';
  flagLabel.append(flagCb, flagText);
  sec.appendChild(flagLabel);

  const actions = el('div', 'navrow actions sofos-action-row');
  const backBtn = arrowButton('sofos-btn', 'Mode', 'back');
  backBtn.addEventListener('click', () => navigate('mode'));

  startBtn.addEventListener('click', async () => {
    errMsg.textContent = '';
    startBtn.disabled = true;
    const items = await loadSelectedShards(config.domains);
    const hasStrictFilter = Boolean(
      config.onlyFlagged || config.onlyMissed || config.formatFilter !== 'all' || config.objectives.length > 0,
    );
    const pool = buildQuizPool(items, loadStats(), {
      ...config,
      flaggedIds: getFlaggedIds(),
      allowFallback: !hasStrictFilter,
    });
    startBtn.disabled = false;
    if (!pool.length) {
      errMsg.textContent = 'No questions match the selected filters.';
      return;
    }
    const session = createQuizSession(pool, { ...config, studyMode: getSettings().studyMode });
    saveSession(session);
    setState({ session });
    navigate('quiz');
  });

  actions.append(backBtn, startBtn);
  sec.append(matchLine, errMsg, actions);
  container.appendChild(sec);
  refreshMatchCount();
}
