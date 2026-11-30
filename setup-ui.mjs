/**
 * Shared setup UI helpers for Sofos Study Quiz configuration.
 * Renders domain filters with SY0-801 weights as ICF .card.row items,
 * D16 manual level range [minLevel, maxLevel] with autoLevel toggle,
 * and pool size selector pills.
 */

import { DOMAIN_NAMES, DOMAIN_WEIGHTS } from './app-state.mjs';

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

/**
 * Render checkboxes for SY0-801 Domains 1..5 showing official exam weights.
 * @param {Array<string>} selectedDomains Currently selected domain IDs.
 * @param {function(Array<string>): void} onChange Callback with updated domain IDs.
 * @returns {HTMLElement} Fieldset element.
 */
export function buildDomainPicker(selectedDomains, onChange) {
  const set = new Set(selectedDomains.map(String));
  const fs = el('fieldset', 'sofos-fieldset');
  fs.appendChild(el('legend', 'label sofos-legend', 'SY0-801 Domains'));
  const grid = el('div', 'units sofos-domain-grid');

  for (const id of ['1', '2', '3', '4', '5']) {
    const label = el('label', 'card row sofos-check-card');
    label.dataset.tone = 'blue';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = id;
    cb.checked = set.has(id);
    cb.addEventListener('change', () => {
      if (cb.checked) set.add(id);
      else set.delete(id);
      onChange(Array.from(set));
    });
    const pct = Math.round((DOMAIN_WEIGHTS[id] || 0) * 100);
    const titleWrap = el('span', 'sofos-check-title');
    titleWrap.appendChild(el('span', 'unit-number', `D${id}`));
    titleWrap.appendChild(document.createTextNode(DOMAIN_NAMES[id]));
    const weightBadge = el('span', 'mono', `${pct}%`);
    weightBadge.dataset.tone = 'blue';
    label.append(cb, titleWrap, weightBadge);
    grid.appendChild(label);
  }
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

const POOL_KINDS = [
  { id: 'weighted', label: 'Weighted', help: 'Matches official SY0-801 domain percentages.' },
  { id: 'random', label: 'Random', help: 'A random mix from the selected domains.' },
  { id: 'smart', label: 'Smart', help: 'Prioritizes unseen and missed questions, weighted by domain.' },
];

/**
 * Render ICF-style connected segmented control for Weighted / Random / Smart pool selection.
 * @param {string} selectedKind Active kind ('weighted' | 'random' | 'smart').
 * @param {function(string): void} onChange Callback on kind change.
 * @returns {HTMLElement} Container with segmented control and live helper text.
 */
export function buildPoolKindPicker(selectedKind, onChange) {
  const wrap = el('div', 'stack');
  const seg = el('div', 'seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Question selection mode');
  const current = POOL_KINDS.find((k) => k.id === selectedKind) || POOL_KINDS[2];
  const help = el('p', 'pool-help', current.help);

  for (const kind of POOL_KINDS) {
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
 * Render ICF-style connected segmented quiz length selector (10, 20, 30, 50, All).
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
