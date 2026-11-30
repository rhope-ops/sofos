/**
 * Shared setup UI helpers for Sofos Study Quiz configuration.
 * Renders domain filters with SY0-801 weights, D16 manual level range
 * [minLevel, maxLevel] with autoLevel toggle, and pool size controls.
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
  fs.appendChild(el('legend', 'sofos-legend', 'Domains'));
  const grid = el('div', 'sofos-domain-grid');

  for (const id of ['1', '2', '3', '4', '5']) {
    const label = el('label', 'sofos-check-card');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = id;
    cb.checked = set.has(id);
    cb.addEventListener('change', () => {
      if (cb.checked) {
        set.add(id);
      } else {
        set.delete(id);
      }
      onChange(Array.from(set));
    });
    const pct = Math.round((DOMAIN_WEIGHTS[id] || 0) * 100);
    label.appendChild(cb);
    label.appendChild(el('span', 'sofos-check-title', `D${id}: ${DOMAIN_NAMES[id]} (${pct}%)`));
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
  const fs = el('fieldset', 'sofos-fieldset');
  fs.appendChild(el('legend', 'sofos-legend', 'Difficulty Level'));

  const autoLabel = el('label', 'sofos-toggle-row');
  const autoCb = document.createElement('input');
  autoCb.type = 'checkbox';
  autoCb.checked = Boolean(config.autoLevel);
  autoLabel.appendChild(autoCb);
  autoLabel.appendChild(el('span', '', 'Auto-adjust level from past stats'));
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

  row.appendChild(minSel.wrap);
  row.appendChild(maxSel.wrap);
  fs.appendChild(row);
  return fs;
}

// Build a single labeled select dropdown for levels 1..4.
function buildLevelSelect(labelText, value) {
  const wrap = el('label', 'sofos-select-label', `${labelText} `);
  const select = document.createElement('select');
  select.className = 'sofos-select';
  for (const lvl of [1, 2, 3, 4]) {
    const opt = document.createElement('option');
    opt.value = String(lvl);
    opt.textContent = `Level ${lvl}`;
    if (lvl === Number(value)) {
      opt.selected = true;
    }
    select.appendChild(opt);
  }
  wrap.appendChild(select);
  return { wrap, select };
}

/**
 * Render quiz length (pool size) selector buttons.
 * @param {number} selectedSize Active pool size.
 * @param {function(number): void} onChange Callback on size change.
 * @returns {HTMLElement} Fieldset element.
 */
export function buildPoolSizePicker(selectedSize, onChange) {
  const fs = el('fieldset', 'sofos-fieldset');
  fs.appendChild(el('legend', 'sofos-legend', 'Session Length'));
  const row = el('div', 'sofos-pill-row');
  const sizes = [10, 20, 30, 50];

  for (const sz of sizes) {
    const btn = el('button', sz === selectedSize ? 'sofos-pill active' : 'sofos-pill', `${sz} questions`);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      row.querySelectorAll('.sofos-pill').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      onChange(sz);
    });
    row.appendChild(btn);
  }
  fs.appendChild(row);
  return fs;
}
