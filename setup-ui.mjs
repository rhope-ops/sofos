/**
 * Shared setup UI helpers for Sofos Study Quiz configuration.
 * Renders domain filters with SY0-801 weights as .card.row items,
 * D16 manual level range [minLevel, maxLevel] with autoLevel toggle,
 * and pool size selector pills.
 */

import {
  getDomainNames,
  getDomainWeights,
  getExamLabel,
  normalizeExamVersion,
  SY0801_ONLY_OBJECTIVES,
} from './app-state.mjs';

// Create a DOM element with optional className and textContent.
export function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined && text !== null && text !== '') {
    node.textContent = String(text);
  }
  return node;
}

const ARROW_STROKE = 'fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"';
export const ARROW_BACK = `<svg class="ico" width="14" height="14" viewBox="1 1 14 14" aria-hidden="true" focusable="false"><path d="M14.5 8H2M7.5 2.5 2 8l5.5 5.5" ${ARROW_STROKE}/></svg>`;
export const ARROW_NEXT = `<svg class="ico" width="14" height="14" viewBox="1 1 14 14" aria-hidden="true" focusable="false"><path d="M1.5 8H14M8.5 2.5 14 8l-5.5 5.5" ${ARROW_STROKE}/></svg>`;

/**
 * Build a button whose label carries an SVG arrow, as the reference design's nextLabel/backLabel do.
 * @param {string} className Button classes.
 * @param {string} text Plain label text (set as text, never as HTML).
 * @param {'next'|'back'} dir Arrow direction: after the text for next, before it for back.
 * @returns {HTMLButtonElement}
 */
export function arrowButton(className, text, dir = 'next') {
  const btn = el('button', className);
  btn.type = 'button';
  const lbl = el('span', 'lbl');
  const label = document.createTextNode(text);
  if (dir === 'back') {
    lbl.innerHTML = ARROW_BACK;
    lbl.appendChild(label);
  } else {
    lbl.appendChild(label);
    lbl.insertAdjacentHTML('beforeend', ARROW_NEXT);
  }
  btn.appendChild(lbl);
  return btn;
}

/**
 * Build a uniform compact top breadcrumb bar (`← Back to <Parent>`) for sub-screens,
 * with optional contextual Return button and right-side utility actions.
 * @param {string} parentLabel Parent hub name (e.g. 'Home', 'Practice', 'Learn', 'Exam', 'Results').
 * @param {function(): void} onBack Callback when Back button is clicked.
 * @param {object} [opts] Optional `{ rightActions, returnAction, backLabel }`.
 * @returns {HTMLElement} Breadcrumb bar element.
 */
export function buildSubScreenBar(parentLabel, onBack, { rightActions = [], returnAction = null, backLabel = '' } = {}) {
  const bar = el('div', 'subscreen-bar');
  const left = el('div', 'subscreen-bar-left');
  if (returnAction && typeof returnAction.onClick === 'function') {
    const retBtn = arrowButton('small sofos-btn subscreen-return', returnAction.label || 'Return', 'back');
    retBtn.addEventListener('click', returnAction.onClick);
    left.appendChild(retBtn);
  }
  if (typeof onBack === 'function') {
    const backBtn = arrowButton('small sofos-btn subscreen-back', backLabel || `Back to ${parentLabel}`, 'back');
    backBtn.addEventListener('click', onBack);
    left.appendChild(backBtn);
  }
  if (left.childNodes.length > 0) bar.appendChild(left);
  if (Array.isArray(rightActions) && rightActions.length > 0) {
    const right = el('div', 'subscreen-bar-right actions sofos-action-row');
    for (const node of rightActions) {
      if (node) right.appendChild(node);
    }
    bar.appendChild(right);
  }
  return bar;
}

const STUDY_MODES = [
  { id: 'Assisted', title: 'Assisted', help: 'Timed key terms, then removes wrong choices.' },
  { id: 'Unassisted', title: 'Unassisted', help: 'No timed help. Hint and cross-outs are available.' },
];

/**
 * Render the Assisted / Unassisted study mode radio cards.
 * @param {string} selectedMode Active study mode ('Assisted' | 'Unassisted').
 * @param {function(string): void} onChange Callback with the newly selected mode.
 * @returns {HTMLElement} Fieldset element containing mode radio cards.
 */
export function buildStudyModePicker(selectedMode, onChange) {
  const current = selectedMode === 'Unassisted' ? 'Unassisted' : 'Assisted';
  const fs = el('fieldset', 'modes mode-options');
  fs.appendChild(el('legend', 'sr-only', 'Study mode'));

  for (const mode of STUDY_MODES) {
    const card = el('label', 'card');
    card.dataset.tone = 'blue';
    card.dataset.studyMode = mode.id;
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'study-mode';
    radio.value = mode.id;
    radio.checked = mode.id === current;
    radio.addEventListener('change', () => {
      if (radio.checked) onChange(mode.id);
    });
    card.append(radio, el('strong', '', mode.title), el('span', '', mode.help));
    fs.appendChild(card);
  }
  return fs;
}

// Build one domain checkbox row with its D-code, active exam name, item count, and official weight.
function buildDomainRow(id, set, domainCounts, onToggle, weights, names) {
  const label = el('label', 'card row sofos-check-card');
  label.dataset.tone = 'blue';
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.value = id;
  cb.checked = set.has(id);
  cb.addEventListener('change', () => onToggle(id, cb.checked));
  const pct = Math.round((weights[id] || 0) * 100);
  const titleWrap = el('span', 'sofos-check-title');
  titleWrap.appendChild(el('span', 'unit-number', `D${id}`));
  titleWrap.appendChild(document.createTextNode(names[id]));
  const metaWrap = el('span', 'sofos-domain-meta mono');
  metaWrap.dataset.tone = 'blue';
  const qCount = domainCounts?.byDomain?.[id];
  metaWrap.textContent = Number.isFinite(qCount) ? `${qCount} Qs · ${pct}%` : `${pct}%`;
  label.append(cb, titleWrap, metaWrap);
  return { label, cb };
}

/**
 * Render checkboxes for Domains 1..5 with an All-domains master toggle, active exam weights, and optional item counts.
 * @param {Array<string>} selectedDomains Currently selected domain IDs.
 * @param {function(Array<string>): void} onChange Callback with updated domain IDs.
 * @param {object|null} [domainCounts] Optional `{ all: number, byDomain: Record<string, number> }`.
 * @param {string} [examVersion] Active exam version ('801' | '701').
 * @returns {HTMLElement} Fieldset element.
 */
export function buildDomainPicker(selectedDomains, onChange, domainCounts = null, examVersion = '801') {
  const allIds = ['1', '2', '3', '4', '5'];
  const set = new Set(selectedDomains.map(String));
  const weights = getDomainWeights(examVersion);
  const names = getDomainNames(examVersion);
  const fs = el('fieldset', 'sofos-fieldset');
  fs.appendChild(el('legend', 'sr-only', `${getExamLabel(examVersion)} Domains`));

  const allLabel = el('label', 'card row all-row sofos-check-card');
  allLabel.dataset.tone = 'blue';
  const allCb = document.createElement('input');
  allCb.type = 'checkbox';
  allCb.dataset.allDomains = 'true';
  const allTitle = el('span', 'sofos-check-title');
  allTitle.appendChild(el('strong', '', 'All domains'));
  const allBadge = el('span', 'mono', domainCounts && Number.isFinite(domainCounts.all) ? `${domainCounts.all} Qs` : '100%');
  allBadge.dataset.tone = 'blue';
  allLabel.append(allCb, allTitle, allBadge);
  fs.appendChild(allLabel);

  const grid = el('div', 'units sofos-domain-grid');
  const checkboxes = [];
  // Sync the All-domains master checkbox (checked, indeterminate, or clear) from the active set.
  const syncAllState = () => {
    allCb.checked = set.size === allIds.length;
    allCb.indeterminate = set.size > 0 && set.size < allIds.length;
  };
  allCb.addEventListener('change', () => {
    set.clear();
    if (allCb.checked) allIds.forEach((id) => set.add(id));
    checkboxes.forEach((cb) => { cb.checked = allCb.checked; });
    syncAllState();
    onChange(Array.from(set));
  });
  for (const id of allIds) {
    const { label, cb } = buildDomainRow(id, set, domainCounts, (domId, checked) => {
      if (checked) set.add(domId);
      else set.delete(domId);
      syncAllState();
      onChange(Array.from(set));
    }, weights, names);
    checkboxes.push(cb);
    grid.appendChild(label);
  }
  syncAllState();
  fs.appendChild(grid);
  return fs;
}

/**
 * Render D16 difficulty controls: autoLevel toggle plus manual [minLevel, maxLevel].
 * @param {object} config Current { autoLevel, minLevel, maxLevel }.
 * @param {function(object): void} onChange Callback with updated level config.
 * @returns {HTMLElement} Fieldset element.
 */
export function buildLevelControls(config, onChange) {
  const fs = el('fieldset', 'sofos-fieldset stack');
  fs.appendChild(el('legend', 'label sofos-legend', 'Difficulty Level'));

  const autoLabel = el('label', 'card row sofos-toggle-row');
  autoLabel.dataset.tone = 'blue';
  const autoCb = document.createElement('input');
  autoCb.type = 'checkbox';
  autoCb.checked = Boolean(config.autoLevel);
  autoLabel.append(autoCb, el('span', '', 'Auto-adjust level from past stats'));
  fs.appendChild(autoLabel);

  const row = el('div', 'sofos-range-row');
  const minSel = buildLevelSelect('Min level', config.minLevel || 1);
  const maxSel = buildLevelSelect('Max level', config.maxLevel || 4);
  minSel.select.disabled = autoCb.checked;
  maxSel.select.disabled = autoCb.checked;

  // Emit updated difficulty configuration to caller.
  function emit() {
    const lo = Number(minSel.select.value);
    const hi = Number(maxSel.select.value);
    onChange({
      autoLevel: autoCb.checked,
      minLevel: Math.min(lo, hi),
      maxLevel: Math.max(lo, hi)
    });
  }

  autoCb.addEventListener('change', () => {
    minSel.select.disabled = autoCb.checked;
    maxSel.select.disabled = autoCb.checked;
    emit();
  });
  minSel.select.addEventListener('change', emit);
  maxSel.select.addEventListener('change', emit);

  row.append(minSel.wrap, maxSel.wrap);
  fs.appendChild(row);
  return fs;
}

// Build a single labeled select dropdown wrapped in .selwrap for levels 1..4.
function buildLevelSelect(labelText, value) {
  const wrap = el('label', 'field sofos-select-label', labelText);
  const selWrap = el('span', 'selwrap');
  const select = document.createElement('select');
  select.className = 'sofos-select';
  for (const lvl of [1, 2, 3, 4]) {
    const opt = document.createElement('option');
    opt.value = String(lvl);
    opt.textContent = `Level ${lvl}`;
    if (lvl === Number(value)) opt.selected = true;
    select.appendChild(opt);
  }
  selWrap.appendChild(select);
  wrap.appendChild(selWrap);
  return { wrap, select };
}

// Build pool selection mode options with exam-version-aware copy.
function getPoolKinds(examVersion = '801') {
  return [
    { id: 'weighted', label: 'Weighted', help: `Matches official ${getExamLabel(examVersion)} domain percentages.` },
    { id: 'random', label: 'Random', help: 'A random mix from the selected domains.' },
    { id: 'smart', label: 'Smart', help: 'Prioritizes unseen and missed questions, weighted by domain.' },
  ];
}

/**
 * Render the connected segmented control for Weighted / Random / Smart pool selection.
 * @param {string} selectedKind Active kind ('weighted' | 'random' | 'smart').
 * @param {function(string): void} onChange Callback on kind change.
 * @param {string} [examVersion] Active exam version ('801' | '701').
 * @returns {HTMLElement} Container with segmented control and live helper text.
 */
export function buildPoolKindPicker(selectedKind, onChange, examVersion = '801') {
  const poolKinds = getPoolKinds(examVersion);
  const wrap = el('div', 'stack');
  const seg = el('div', 'seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Question selection mode');
  const current = poolKinds.find((k) => k.id === selectedKind) || poolKinds[2];
  const help = el('p', 'pool-help', current.help);

  for (const kind of poolKinds) {
    const isOn = kind.id === current.id;
    const btn = el('button', isOn ? 'active' : '', kind.label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(isOn));
    btn.addEventListener('click', () => {
      seg.querySelectorAll('button').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      help.textContent = kind.help;
      onChange(kind.id);
    });
    seg.appendChild(btn);
  }
  wrap.append(seg, help);
  return wrap;
}

/**
 * Render the connected segmented quiz length selector (10, 20, 30, 50, All).
 * @param {number} selectedSize Active pool size (0 = All).
 * @param {function(number): void} onChange Callback on size change.
 * @returns {HTMLElement} Segmented control element.
 */
export function buildPoolSizePicker(selectedSize, onChange) {
  const seg = el('div', 'seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Number of questions');
  const sizes = [
    { val: 10, label: '10' },
    { val: 20, label: '20' },
    { val: 30, label: '30' },
    { val: 50, label: '50' },
    { val: 0, label: 'All' },
  ];

  for (const sz of sizes) {
    const isOn = sz.val === Number(selectedSize);
    const btn = el('button', isOn ? 'active' : '', sz.label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(isOn));
    btn.addEventListener('click', () => {
      seg.querySelectorAll('button').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      onChange(sz.val);
    });
    seg.appendChild(btn);
  }
  return seg;
}

const FORMAT_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: 'mc', label: 'MC Only' },
  { id: 'pbq', label: 'PBQs' },
];

/**
 * Render the connected segmented control for item format filtering (All / MC / PBQs Only).
 * @param {string} selectedFormat Active format filter ('all' | 'mc' | 'pbq').
 * @param {function(string): void} onChange Callback on format change.
 * @returns {HTMLElement} Segmented control element.
 */
export function buildFormatPicker(selectedFormat, onChange) {
  const seg = el('div', 'seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Question format filter');
  const current = FORMAT_OPTIONS.find((f) => f.id === selectedFormat) ? selectedFormat : 'all';

  for (const opt of FORMAT_OPTIONS) {
    const isOn = opt.id === current;
    const btn = el('button', isOn ? 'active' : '', opt.label);
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(isOn));
    btn.addEventListener('click', () => {
      seg.querySelectorAll('button').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      onChange(opt.id);
    });
    seg.appendChild(btn);
  }
  return seg;
}

// Collect manifest objectives across domains, excluding SY0-801-only objectives in SY0-701 mode.
function collectManifestObjectives(manifest, examVersion = '801') {
  const is701 = normalizeExamVersion(examVersion) === '701';
  const out = [];
  if (!Array.isArray(manifest?.domains)) return out;
  for (const dom of manifest.domains) {
    const domId = String(dom.id);
    for (const obj of (dom.objectives || [])) {
      const code = obj?.code ? String(obj.code) : '';
      if (!code || (is701 && SY0801_ONLY_OBJECTIVES.has(code))) continue;
      out.push({ domain: domId, code, title: String(obj.title || `Objective ${code}`) });
    }
  }
  return out;
}

// Build the objective checkbox grid for the currently visible objectives.
function buildObjectiveCheckGrid(visible, selected, onToggle) {
  const grid = el('div', 'units sofos-objective-grid');
  for (const obj of visible) {
    const lbl = el('label', 'card row sofos-check-card');
    lbl.dataset.tone = 'blue';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = obj.code;
    cb.checked = selected.has(obj.code);
    cb.addEventListener('change', () => onToggle(obj.code, cb.checked));
    const wrap = el('span', 'sofos-check-title');
    wrap.appendChild(el('span', 'unit-number', obj.code));
    wrap.appendChild(document.createTextNode(obj.title));
    lbl.append(cb, wrap);
    grid.appendChild(lbl);
  }
  return grid;
}

/**
 * Render a collapsible objective picker scoped to the currently selected domains and exam version.
 * @param {object} manifest Public manifest with `domains[].objectives`.
 * @param {Array<string>} selectedDomains Active domain IDs.
 * @param {Array<string>} selectedObjectives Initially selected objective codes.
 * @param {function(Array<string>): void} onChange Callback with updated objective codes.
 * @param {string} [examVersion] Active exam version ('801' | '701').
 * @returns {{ element: HTMLElement, updateDomains: function(Array<string>): void }}
 */
export function buildObjectivePicker(manifest, selectedDomains, selectedObjectives, onChange, examVersion = '801') {
  const selected = new Set((selectedObjectives || []).map(String));
  const details = document.createElement('details');
  details.className = 'sofos-objective-details';
  if (selected.size > 0) details.open = true;

  const summary = el('summary', 'sofos-objective-summary');
  const sumBadge = el('span', 'tag sofos-objective-summary-badge', 'All');
  sumBadge.dataset.tone = 'blue';
  summary.append(el('span', 'sofos-objective-summary-label', 'Filter by Objectives'), sumBadge);
  const body = el('div', 'stack sofos-objective-list');
  details.append(summary, body);

  const allObjectives = collectManifestObjectives(manifest, examVersion);
  let currentDomains = new Set((selectedDomains || ['1', '2', '3', '4', '5']).map(String));
  // Sync badge text with active selection count.
  const updateSummary = () => { sumBadge.textContent = selected.size > 0 ? `${selected.size} selected` : 'All'; };

  // Render visible objectives and prune deselected domains.
  const renderList = () => {
    body.innerHTML = '';
    const visible = allObjectives.filter((o) => currentDomains.size === 0 || currentDomains.has(o.domain));
    const visibleCodes = new Set(visible.map((o) => o.code));
    let pruned = false;
    for (const code of Array.from(selected)) {
      if (!visibleCodes.has(code)) { selected.delete(code); pruned = true; }
    }
    updateSummary();
    if (pruned) onChange(Array.from(selected));
    if (!visible.length) { body.appendChild(el('p', 'muted', 'Select at least one domain to filter by objective.')); return; }
    if (selected.size > 0) {
      const clearBtn = el('button', 'small sofos-btn', 'Clear objective filter');
      clearBtn.type = 'button';
      clearBtn.addEventListener('click', () => { selected.clear(); renderList(); onChange([]); });
      body.appendChild(clearBtn);
    }
    body.appendChild(buildObjectiveCheckGrid(visible, selected, (code, checked) => {
      if (checked) selected.add(code);
      else selected.delete(code);
      updateSummary();
      onChange(Array.from(selected));
    }));
  };

  renderList();
  return {
    element: details,
    updateDomains(nextDomains) { currentDomains = new Set((nextDomains || []).map(String)); renderList(); },
  };
}

/**
 * Ask before an action that loses work, with the reference design's confirm dialog: a small label over the title, one line of
 * text, then the action (danger fill) and Close. Without <dialog> support the action runs after window.confirm.
 * @param {{title:string, text:string, action:string, onConfirm:()=>void, label?:string}} opts Dialog content and the action.
 * @returns {void}
 */
export function confirmDialog({ title, text, action, onConfirm, label = '' }) {
  const dlg = typeof document !== 'undefined' ? document.getElementById('dialog') : null;
  if (!dlg || typeof dlg.showModal !== 'function') {
    if (typeof globalThis.confirm !== 'function' || globalThis.confirm(`${title}\n\n${text}`)) onConfirm();
    return;
  }
  dlg.innerHTML = '';
  delete dlg.dataset.tone;
  const head = el('div', 'step-head dialog-head');
  if (label) head.appendChild(el('span', 'num', label));
  const h2 = el('h2', '', title);
  h2.id = 'dialog-title';
  head.appendChild(h2);
  const actions = el('div', 'actions');
  const go = el('button', 'danger fill', action);
  go.type = 'button';
  go.addEventListener('click', () => { dlg.close(); onConfirm(); });
  const close = el('button', 'dialog-close', 'Close');
  close.type = 'button';
  close.addEventListener('click', () => dlg.close());
  actions.append(go, close);
  dlg.append(head, el('p', 'muted', text), actions);
  dlg.showModal();
  // First focus goes to Close, so one Enter or Space cannot run the destructive action.
  close.focus();
}
