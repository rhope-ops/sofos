/**
 * Study Quiz setup screen renderer for Sofos:
 * Step 1 (Domains & Objectives), Step 2 (Pool Mode, Length, Format/PBQ filter),
 * D16 Difficulty Level (autoLevel + L1-L4 range), Missed-only & Flagged-only toggles,
 * live matching question count, and bottom Mode (back) | Study (next) buttons.
 */

import { state, setState, getExamLabel, isItemEligibleForExamVersion, normalizeExamVersion } from './app-state.mjs';
import { loadBankShard } from './data-load.mjs';
import { getFlaggedIds } from './flags.mjs';
import { getSettings, saveSettings } from './settings.mjs';
import { saveSession, loadStats } from './storage.mjs';
import { navigate } from './nav.mjs';
import { buildQuizPool, computeAutoLevelRange } from './engine.mjs';
import { createQuizSession } from './session.mjs';
import {
  el,
  arrowButton,
  buildStudyModePicker,
  buildDomainPicker,
  buildObjectivePicker,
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

// Compute per-domain Learning Bank totals and missed count from manifest.items + stats for active examVersion.
function computeDomainAndFilterCounts(manifest, stats, flaggedIds, examVersion = '801') {
  const itemsMap = manifest?.items || {};
  const entries = Object.entries(itemsMap);
  if (!entries.length) return { domainCounts: null, missedCount: 0, flaggedCount: flaggedIds.length };

  const byDomain = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  let all = 0;
  let missedCount = 0;
  const flagSet = new Set(flaggedIds);
  let flaggedInBank = 0;

  for (const [id, meta] of entries) {
    if (!meta || meta.bank === 'test' || !isItemEligibleForExamVersion(meta, examVersion)) continue;
    const d = String(meta.domain);
    if (d in byDomain) byDomain[d] += 1;
    all += 1;
    if (flagSet.has(id)) flaggedInBank += 1;
    const rec = stats?.[id];
    if (rec && rec.attempts > 0) {
      const score = rec.lastScoreBp !== undefined
        ? Number(rec.lastScoreBp)
        : (Number(rec.scoreSumBp) || 0) / rec.attempts;
      if (score < 10000) missedCount += 1;
    }
  }
  return { domainCounts: { all, byDomain }, missedCount, flaggedCount: flaggedInBank };
}

// Compute live count of Learning Bank items matching the active D16 filters using manifest.items.
export function countMatchingItems(manifest, stats, config, flaggedIds = []) {
  const itemsMap = manifest?.items || {};
  const entries = Object.entries(itemsMap);
  if (!entries.length) return null;

  const examVersion = normalizeExamVersion(config.examVersion);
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
    if (!meta || meta.bank === 'test' || !isItemEligibleForExamVersion(meta, examVersion)) continue;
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

// Build Step 3 panel containing Missed-only and Flagged-only toggles in a compact 2-column grid.
function buildSetupFilterPanel(config, counts, refreshMatchCount) {
  const filterPanel = el('section', 'panel');
  const filterHead = el('div', 'step-head');
  filterHead.append(el('span', 'num', 'Step 3'), el('h2', '', 'Filters'));
  filterPanel.appendChild(filterHead);

  const grid = el('div', 'setup-filter-grid');

  // Build one filter toggle row inside Step 3.
  const makeToggle = (title, sub, count, checked, onToggle) => {
    const lbl = el('label', 'card row sofos-toggle-row');
    lbl.dataset.tone = 'blue';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = checked;
    cb.addEventListener('change', () => { onToggle(cb.checked); refreshMatchCount(); });
    const txt = el('span', 'setup-toggle-copy');
    txt.append(el('strong', '', title), el('em', 'setup-toggle-sub', sub));
    const badge = el('span', 'mono', String(count));
    badge.dataset.tone = count > 0 ? 'blue' : '';
    lbl.append(cb, txt, badge);
    return lbl;
  };
  grid.append(
    makeToggle('Only Missed', 'Missed on your last attempt.', counts.missedCount, config.onlyMissed, (v) => { config.onlyMissed = v; }),
    makeToggle('Only Flagged', 'Questions you flagged for review.', counts.flaggedCount, config.onlyFlagged, (v) => { config.onlyFlagged = v; }),
  );
  filterPanel.appendChild(grid);
  return filterPanel;
}

// Build Step 2 panel containing Selection mode, Questions count, and Question format.
function buildSetupPoolPanel(config, refreshMatchCount) {
  const poolPanel = el('section', 'panel');
  const poolHead = el('div', 'step-head');
  poolHead.append(el('span', 'num', 'Step 2'), el('h2', '', 'Pool & Format'));
  const kindField = el('div', 'setup-sub-group');
  kindField.append(
    el('p', 'label', 'Selection mode'),
    buildPoolKindPicker(config.poolKind, (k) => { config.poolKind = k; }, config.examVersion),
  );
  const pairRow = el('div', 'setup-pair');
  const sizeField = el('div', 'setup-sub-group');
  sizeField.append(el('p', 'label', 'Questions'), buildPoolSizePicker(config.poolSize, (sz) => { config.poolSize = sz; refreshMatchCount(); }));
  const fmtField = el('div', 'setup-sub-group');
  fmtField.append(el('p', 'label', 'Question format'), buildFormatPicker(config.formatFilter, (fmt) => { config.formatFilter = fmt; refreshMatchCount(); }));
  pairRow.append(sizeField, fmtField);
  poolPanel.append(poolHead, kindField, pairRow);
  return poolPanel;
}

// Build initial quiz setup config from route params and saved user settings.
function buildInitialSetupConfig(ctx, settings) {
  return {
    examVersion: normalizeExamVersion(settings.examVersion),
    studyMode: settings.studyMode === 'Unassisted' ? 'Unassisted' : 'Assisted',
    domains: Array.isArray(ctx?.params?.domains) && ctx.params.domains.length ? ctx.params.domains.map(String) : ['1', '2', '3', '4', '5'],
    objectives: Array.isArray(ctx?.params?.objectives) && ctx.params.objectives.length ? ctx.params.objectives.map(String) : [],
    poolKind: 'smart',
    formatFilter: ctx?.params?.formatFilter || 'all',
    autoLevel: false,
    minLevel: 1,
    maxLevel: 4,
    onlyMissed: Boolean(ctx?.params?.onlyMissed),
    onlyFlagged: Boolean(ctx?.params?.onlyFlagged),
    poolSize: 20,
  };
}

/**
 * Render the Study Quiz setup screen into container with Assisted/Unassisted cards and Pool layout.
 * @param {HTMLElement} container Root screen container.
 * @param {object} ctx Screen context with optional { params: { domains, objectives, onlyMissed, formatFilter } }.
 */
export function renderQuizSetupScreen(container, ctx = {}) {
  container.innerHTML = '';
  const stats = loadStats();
  const flaggedIds = getFlaggedIds();
  const config = buildInitialSetupConfig(ctx, getSettings());
  const counts = computeDomainAndFilterCounts(state.manifest, stats, flaggedIds, config.examVersion);

  const sec = el('section', 'sofos-screen sofos-setup-screen');
  const head = el('div', 'page-head');
  head.append(el('p', 'label', `${getExamLabel(config.examVersion)} · Standard Bank · Instant Feedback`), el('h1', 'sofos-h1', 'Quiz'));
  sec.appendChild(head);

  sec.appendChild(buildStudyModePicker(config.studyMode, (mode) => {
    config.studyMode = mode;
    setState({ settings: saveSettings({ studyMode: mode }) });
  }));

  const matchBar = el('div', 'sofos-match-bar');
  const matchLine = el('p', 'sofos-match-count', '');
  matchLine.setAttribute('aria-live', 'polite');
  matchBar.appendChild(matchLine);
  const errMsg = el('p', 'sofos-error', '');
  const startBtn = arrowButton('primary sofos-btn sofos-btn-primary', 'Study');
  startBtn.dataset.tone = 'blue';

  // Refresh matching question count badge and disable Start when 0 items match or no domains are selected.
  const refreshMatchCount = () => {
    if (!config.domains.length) {
      matchLine.textContent = 'Select at least 1 domain to start.';
      matchBar.classList.add('is-empty');
      startBtn.disabled = true;
      return;
    }
    const n = countMatchingItems(state.manifest, stats, config, flaggedIds);
    if (n === null) { matchLine.textContent = ''; matchBar.classList.remove('is-empty'); startBtn.disabled = false; return; }
    const effectiveSize = config.poolSize > 0 ? Math.min(config.poolSize, n) : n;
    matchBar.classList.toggle('is-empty', n === 0);
    matchLine.textContent = n === 0
      ? '0 matching questions — broaden a filter to start.'
      : `${n.toLocaleString()} matching ${n === 1 ? 'question' : 'questions'} available${config.poolSize > 0 && n > config.poolSize ? ` · drawing ${effectiveSize}` : ''}`;
    startBtn.disabled = n === 0;
  };

  const objPicker = buildObjectivePicker(state.manifest, config.domains, config.objectives, (nextObjs) => { config.objectives = nextObjs; refreshMatchCount(); }, config.examVersion);
  const domPanel = el('section', 'panel');
  const domHead = el('div', 'step-head');
  domHead.append(el('span', 'num', 'Step 1'), el('h2', '', 'Domains & Objectives'));
  domPanel.append(domHead, buildDomainPicker(config.domains, (next) => { config.domains = next; objPicker.updateDomains(next); refreshMatchCount(); }, counts.domainCounts, config.examVersion), objPicker.element);

  const actions = el('div', 'navrow actions sofos-action-row');
  const backBtn = arrowButton('sofos-btn', 'Practice', 'back');
  backBtn.addEventListener('click', () => navigate('practice'));
  startBtn.addEventListener('click', async () => {
    errMsg.textContent = '';
    if (!config.domains.length) { errMsg.textContent = 'Select at least 1 domain to start.'; return; }
    startBtn.disabled = true;
    const items = await loadSelectedShards(config.domains);
    const hasStrictFilter = Boolean(config.onlyFlagged || config.onlyMissed || config.formatFilter !== 'all' || config.objectives.length > 0);
    const pool = buildQuizPool(items, loadStats(), { ...config, flaggedIds: getFlaggedIds(), allowFallback: !hasStrictFilter });
    startBtn.disabled = false;
    if (!pool.length) { errMsg.textContent = 'No questions match the selected filters.'; return; }
    const session = createQuizSession(pool, { ...config, studyMode: config.studyMode });
    saveSession(session);
    setState({ session });
    navigate('quiz');
  });

  actions.append(backBtn, startBtn);
  sec.append(domPanel, buildSetupPoolPanel(config, refreshMatchCount), buildSetupFilterPanel(config, counts, refreshMatchCount), matchBar, errMsg, actions);
  container.appendChild(sec);
  refreshMatchCount();
}
