/**
 * Sofos PBQ (Performance-Based Question) scoring and accessible 360px interactive widget.
 * Supports match, place, and order items with R24 partial credit, sticky bottom token trays,
 * bidirectional tap, 2-tap swap, move buttons, and full keyboard operation (WCAG 2.5.7).
 */

// Deterministic PRNG (Mulberry32) used when a seed is provided to shuffle options.
function makeRng(seed) {
  let state = typeof seed === 'number' ? seed >>> 0 : hashSeed(String(seed));
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Hash an arbitrary string seed into an unsigned 32-bit integer.
function hashSeed(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Return a shuffled shallow copy of list using the provided RNG or Math.random.
export function shuffleList(list, seed) {
  const copy = Array.isArray(list) ? list.slice() : [];
  const rand = seed !== undefined && seed !== null ? makeRng(seed) : Math.random;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

// Return the canonical ordered list of part IDs for a match or place PBQ item.
function mappingPartIds(item) {
  const parts = item.format === 'match' ? item.left : item.slots;
  if (Array.isArray(parts) && parts.length > 0) {
    return parts.map((p) => p.id);
  }
  return item.key && typeof item.key === 'object' ? Object.keys(item.key) : [];
}

// Score an order PBQ item by comparing each position against item.key (R24).
function scoreOrderPbq(item, response) {
  const key = Array.isArray(item.key) ? item.key : [];
  const actualArr = Array.isArray(response) ? response : [];
  const partResults = {};
  let correctParts = 0;
  let missMask = 0;
  for (let i = 0; i < key.length; i += 1) {
    const expected = key[i];
    const actual = actualArr[i] ?? null;
    const isHit = actual === expected;
    if (isHit) {
      correctParts += 1;
    } else if (i < 6) {
      missMask |= 1 << i;
    }
    partResults[expected] = { expected, actual, chosen: actual ?? '', correct: isHit, index: i };
  }
  return buildScoreResult(correctParts, key.length, partResults, missMask);
}

// Score a match or place PBQ item by comparing each canonical part against item.key (R24).
function scoreMappingPbq(item, response) {
  const partIds = mappingPartIds(item);
  const key = item.key && typeof item.key === 'object' ? item.key : {};
  const ans = response && typeof response === 'object' ? response : {};
  const partResults = {};
  let correctParts = 0;
  let missMask = 0;
  for (let i = 0; i < partIds.length; i += 1) {
    const pid = partIds[i];
    const expected = key[pid] ?? null;
    const actual = ans[pid] ?? null;
    const isHit = actual !== null && actual !== '' && actual === expected;
    if (isHit) {
      correctParts += 1;
    } else if (i < 6) {
      missMask |= 1 << i;
    }
    partResults[pid] = { expected: expected ?? '', actual, chosen: actual ?? '', correct: isHit, index: i };
  }
  return buildScoreResult(correctParts, partIds.length, partResults, missMask);
}

// Build the normalized R24 score summary object from part counts and miss mask.
function buildScoreResult(correctParts, scoredParts, partResults, missMask) {
  const score = scoredParts > 0 ? correctParts / scoredParts : 0;
  const scoreBp = Math.round(score * 10000);
  const correct = scoredParts > 0 && correctParts === scoredParts;
  const partial = correctParts > 0 && correctParts < scoredParts;
  return { score, scoreBp, correct, partial, partResults, missMask };
}

// Pure R24 PBQ scorer for match, place, and order items.
export function scorePbq(item, response) {
  if (!item || typeof item !== 'object') {
    return buildScoreResult(0, 0, {}, 0);
  }
  if (item.format === 'order') {
    return scoreOrderPbq(item, response);
  }
  if (item.format === 'match' || item.format === 'place') {
    return scoreMappingPbq(item, response);
  }
  return buildScoreResult(0, 0, {}, 0);
}

// Create a DOM element with attributes and optional text content.
export function createEl(doc, tag, attrs, text) {
  const node = doc.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) {
        node.setAttribute(k, String(v));
      }
    }
  }
  if (text !== undefined && text !== null) {
    node.textContent = String(text);
  }
  return node;
}

// Build lookup map from option ID to option text for match/place/order PBQs.
function buildLabelMap(list) {
  const map = new Map();
  for (const entry of Array.isArray(list) ? list : []) {
    map.set(entry.id, entry.text);
  }
  return map;
}

// Hydrate valid slot->chip assignments from opts.initialResponse.
function hydrateMappingResponse(initialResponse, targets, chipLabels, reusable) {
  const assignments = {};
  if (!initialResponse || typeof initialResponse !== 'object' || Array.isArray(initialResponse)) {
    return assignments;
  }
  const validSlots = new Set(targets.map((t) => t.id));
  const usedChips = new Set();
  for (const [slotId, chipId] of Object.entries(initialResponse)) {
    if (!validSlots.has(slotId) || !chipLabels.has(chipId)) {
      continue;
    }
    if (!reusable && usedChips.has(chipId)) {
      continue;
    }
    assignments[slotId] = chipId;
    usedChips.add(chipId);
  }
  return assignments;
}

// Render an interactive match or place PBQ widget with sticky bottom token tray.
function renderMappingWidget(container, item, opts) {
  const doc = container.ownerDocument;
  const isMatch = item.format === 'match';
  const targets = isMatch ? item.left || [] : item.slots || [];
  const rawChips = isMatch ? item.right || [] : item.tokens || [];
  const seed = opts.seed !== undefined && opts.seed !== null ? opts.seed : (item.id ?? null);
  const chips = shuffleList(rawChips, seed);
  const chipLabels = buildLabelMap(rawChips);
  const reusable = item.reusable_targets === true;
  const assignments = hydrateMappingResponse(opts.initialResponse, targets, chipLabels, reusable);
  const ctx = {
    doc, item, targets, chips, chipLabels, reusable,
    assignments, selectedSlotId: null, selectedChipId: null,
    disabled: Boolean(opts.disabled), eliminated: new Set(), lockedSlots: new Set(),
    onChange: opts.onChange, root: null, slotEls: new Map(), chipEls: new Map(),
  };
  ctx.root = buildMappingDom(ctx);
  container.innerHTML = '';
  container.appendChild(ctx.root);
  syncMappingUi(ctx);
  return createMappingApi(container, ctx);
}

// Construct DOM structure for match/place slots and sticky bottom token tray.
function buildMappingDom(ctx) {
  const { doc, item, targets, chips, reusable } = ctx;
  const root = createEl(doc, 'div', { class: `pbq-widget pbq-${item.format}` });
  root.appendChild(createEl(doc, 'p', { class: 'pbq-instruction muted' }, 'Tap a chip in the tray, then tap a socket to place it.'));
  if (reusable) {
    root.appendChild(createEl(doc, 'div', { class: 'pbq-reusable-badge', role: 'note' }, 'Chips may be used more than once'));
  }
  const slotList = createEl(doc, 'div', { class: 'pbq-slots', role: 'list', 'aria-label': 'Target slots' });
  for (let i = 0; i < targets.length; i += 1) {
    const row = buildSlotRow(ctx, targets[i], i);
    slotList.appendChild(row);
  }
  root.appendChild(slotList);
  const trayWrap = createEl(doc, 'div', { class: 'pbq-tray-wrap' });
  const trayHead = createEl(doc, 'div', { class: 'pbq-tray-head' });
  trayHead.appendChild(createEl(doc, 'span', { class: 'pbq-tray-title' }, 'Token Tray'));
  trayHead.appendChild(createEl(doc, 'span', { class: 'pbq-tray-sub muted' }, 'Tap a chip to plug in'));
  const tray = createEl(doc, 'div', { class: 'pbq-tray', role: 'group', 'aria-label': 'Token tray choices', tabindex: '0' });
  for (let i = 0; i < chips.length; i += 1) {
    const chipBtn = buildChipButton(ctx, chips[i], i);
    ctx.chipEls.set(chips[i].id, chipBtn);
    tray.appendChild(chipBtn);
  }
  trayWrap.append(trayHead, tray);
  root.appendChild(trayWrap);
  return root;
}

// Build a single interactive slot row with recessed socket button, clear button, and feedback slot.
function buildSlotRow(ctx, target, idx) {
  const { doc } = ctx;
  const row = createEl(doc, 'div', { class: 'pbq-slot-row', role: 'listitem', 'data-part-id': target.id });
  const label = createEl(doc, 'div', { class: 'pbq-slot-label' }, target.text);
  const btn = createEl(doc, 'button', {
    type: 'button', class: 'pbq-slot-btn', 'data-slot-id': target.id, 'data-index': idx,
    'aria-label': `Drop or tap a chip — Slot ${idx + 1}: ${target.text}`,
  });
  const textSpan = createEl(doc, 'span', { class: 'pbq-slot-value' }, 'Drop or tap a chip');
  btn.appendChild(textSpan);
  btn.addEventListener('click', () => handleSlotTap(ctx, target.id));
  btn.addEventListener('keydown', (e) => handleSlotKey(ctx, e, target.id, idx));
  const clearBtn = createEl(doc, 'button', {
    type: 'button', class: 'pbq-clear-btn', 'aria-label': `Clear slot ${idx + 1}`, hidden: '',
  }, '×');
  clearBtn.addEventListener('click', () => clearSlot(ctx, target.id));
  const fb = createEl(doc, 'div', { class: 'pbq-part-feedback', hidden: '' });
  row.append(label, btn, clearBtn, fb);
  ctx.slotEls.set(target.id, { row, btn, textSpan, clearBtn, fb, text: target.text, idx });
  return row;
}

// Build a single interactive tactile token chip button inside the sticky bottom tray.
function buildChipButton(ctx, chip, idx) {
  const btn = createEl(ctx.doc, 'button', {
    type: 'button', class: 'pbq-chip', 'data-chip-id': chip.id, 'data-index': idx, 'aria-pressed': 'false',
  });
  btn.append(
    createEl(ctx.doc, 'span', { class: 'pbq-chip-grip', 'aria-hidden': 'true' }, '⋮⋮'),
    createEl(ctx.doc, 'span', { class: 'pbq-chip-text' }, chip.text),
  );
  btn.addEventListener('click', () => handleChipTap(ctx, chip.id));
  btn.addEventListener('keydown', (e) => handleChipKey(ctx, e, chip.id, idx));
  return btn;
}

// Handle bidirectional tap on a slot: assign selected chip, or toggle slot selection.
function handleSlotTap(ctx, slotId) {
  if (ctx.disabled || ctx.lockedSlots.has(slotId)) {
    return;
  }
  if (ctx.selectedChipId) {
    assignChipToSlot(ctx, slotId, ctx.selectedChipId);
    return;
  }
  ctx.selectedSlotId = ctx.selectedSlotId === slotId ? null : slotId;
  syncMappingUi(ctx);
}

// Handle bidirectional tap on a token chip: assign to selected slot, or toggle chip selection.
function handleChipTap(ctx, chipId) {
  if (ctx.disabled || ctx.eliminated.has(chipId)) {
    return;
  }
  if (ctx.selectedSlotId && !ctx.lockedSlots.has(ctx.selectedSlotId)) {
    assignChipToSlot(ctx, ctx.selectedSlotId, chipId);
    return;
  }
  ctx.selectedChipId = ctx.selectedChipId === chipId ? null : chipId;
  syncMappingUi(ctx);
}

// Assign chipId to slotId, enforcing single-use when reusable_targets is false.
function assignChipToSlot(ctx, slotId, chipId) {
  if (ctx.lockedSlots.has(slotId)) {
    return;
  }
  if (!ctx.reusable) {
    for (const [otherSlot, assigned] of Object.entries(ctx.assignments)) {
      if (assigned === chipId && otherSlot !== slotId && !ctx.lockedSlots.has(otherSlot)) {
        delete ctx.assignments[otherSlot];
      }
    }
  }
  ctx.assignments[slotId] = chipId;
  ctx.selectedSlotId = null;
  ctx.selectedChipId = null;
  syncMappingUi(ctx);
  if (typeof ctx.onChange === 'function') {
    ctx.onChange({ ...ctx.assignments });
  }
}

// Clear an assigned token from a slot and notify listeners.
function clearSlot(ctx, slotId) {
  if (ctx.disabled || ctx.lockedSlots.has(slotId)) {
    return;
  }
  delete ctx.assignments[slotId];
  ctx.selectedSlotId = null;
  syncMappingUi(ctx);
  if (typeof ctx.onChange === 'function') {
    ctx.onChange({ ...ctx.assignments });
  }
}

// Handle keyboard navigation and clearing on a match/place slot button.
function handleSlotKey(ctx, event, slotId, idx) {
  if (event.key === 'Backspace' || event.key === 'Delete') {
    event.preventDefault();
    clearSlot(ctx, slotId);
    return;
  }
  if (event.key === 'Escape') {
    ctx.selectedSlotId = null;
    ctx.selectedChipId = null;
    syncMappingUi(ctx);
    return;
  }
  const delta = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1
    : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
  if (delta !== 0) {
    event.preventDefault();
    const next = ctx.targets[(idx + delta + ctx.targets.length) % ctx.targets.length];
    ctx.slotEls.get(next.id)?.btn.focus();
  }
}

// Handle keyboard navigation across token chips in the sticky tray.
function handleChipKey(ctx, event, chipId, idx) {
  if (event.key === 'Escape') {
    ctx.selectedChipId = null;
    syncMappingUi(ctx);
    return;
  }
  const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
    : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0;
  if (delta !== 0) {
    event.preventDefault();
    const visible = ctx.chips.filter((c) => !ctx.chipEls.get(c.id)?.hidden);
    const pos = visible.findIndex((c) => c.id === chipId);
    if (pos >= 0 && visible.length > 0) {
      const next = visible[(pos + delta + visible.length) % visible.length];
      ctx.chipEls.get(next.id)?.focus();
    }
  }
}

// Synchronize visual selection, slot labels, and tray chip visibility with state.
function syncMappingUi(ctx) {
  const usedChips = new Set(Object.values(ctx.assignments));
  for (const [slotId, entry] of ctx.slotEls.entries()) {
    const chipId = ctx.assignments[slotId] || null;
    const chipText = chipId ? ctx.chipLabels.get(chipId) || chipId : null;
    const visibleLabel = chipText || 'Drop or tap a chip';
    const isLocked = ctx.lockedSlots.has(slotId);
    const slotDisabled = ctx.disabled || isLocked;
    if (entry.textSpan) entry.textSpan.textContent = visibleLabel;
    else entry.btn.textContent = visibleLabel;
    entry.btn.disabled = slotDisabled;
    entry.btn.classList.toggle('is-selected', !slotDisabled && ctx.selectedSlotId === slotId);
    entry.btn.classList.toggle('is-filled', Boolean(chipId));
    entry.btn.classList.toggle('is-locked', isLocked);
    entry.btn.setAttribute('aria-pressed', String(!slotDisabled && ctx.selectedSlotId === slotId));
    entry.btn.setAttribute('aria-label', `${visibleLabel} — Slot ${entry.idx + 1}: ${entry.text}`);
    entry.clearBtn.hidden = !chipId || slotDisabled;
    entry.clearBtn.disabled = slotDisabled;
  }
  for (const [chipId, btn] of ctx.chipEls.entries()) {
    const isHidden = (!ctx.reusable && usedChips.has(chipId)) || ctx.eliminated.has(chipId);
    btn.hidden = isHidden;
    btn.disabled = ctx.disabled || isHidden;
    btn.classList.toggle('is-selected', ctx.selectedChipId === chipId);
    btn.setAttribute('aria-pressed', String(ctx.selectedChipId === chipId));
  }
}

// Apply a progressive hint to a match/place widget, locking revealed slots and notifying onChange.
function applyMappingHint(ctx, hint) {
  if (!hint || typeof hint !== 'object') {
    return;
  }
  const elimList = Array.isArray(hint.eliminatedIds)
    ? hint.eliminatedIds
    : (Array.isArray(hint.eliminateIds) ? hint.eliminateIds : []);
  for (const cid of elimList) {
    ctx.eliminated.add(cid);
  }
  const revealMap = {};
  if (hint.revealedParts && typeof hint.revealedParts === 'object' && !Array.isArray(hint.revealedParts)) {
    Object.assign(revealMap, hint.revealedParts);
  }
  if (hint.revealPart && ctx.item.key && ctx.item.key[hint.revealPart]) {
    revealMap[hint.revealPart] = ctx.item.key[hint.revealPart];
  }
  let revealedAny = false;
  for (const [slotId, chipId] of Object.entries(revealMap)) {
    if (!ctx.slotEls.has(slotId) || !chipId) continue;
    if (!ctx.reusable) {
      for (const [otherSlot, assigned] of Object.entries(ctx.assignments)) {
        if (assigned === chipId && otherSlot !== slotId) {
          delete ctx.assignments[otherSlot];
        }
      }
    }
    ctx.assignments[slotId] = chipId;
    ctx.lockedSlots.add(slotId);
    revealedAny = true;
  }
  if (ctx.selectedSlotId && ctx.lockedSlots.has(ctx.selectedSlotId)) {
    ctx.selectedSlotId = null;
  }
  syncMappingUi(ctx);
  if (revealedAny && typeof ctx.onChange === 'function') {
    ctx.onChange({ ...ctx.assignments });
  }
}

// Display per-part grading markers (or neutral .is-revealed answer markers when revealed).
function showMappingFeedback(ctx, result) {
  const parts = result?.partResults || {};
  const rationales = ctx.item.rationales || {};
  const isRevealed = Boolean(result?.revealed);
  if (isRevealed) {
    for (const [slotId] of ctx.slotEls.entries()) {
      const expId = ctx.item.key?.[slotId];
      if (expId) ctx.assignments[slotId] = expId;
    }
    syncMappingUi(ctx);
  }
  for (const [slotId, entry] of ctx.slotEls.entries()) {
    const rawPr = parts[slotId];
    const expId = (typeof rawPr === 'object' && rawPr?.expected) ? rawPr.expected : ctx.item.key?.[slotId];
    const expText = expId ? ctx.chipLabels.get(expId) || expId : '';
    const note = rationales[slotId] || '';
    if (isRevealed) {
      entry.row.classList.remove('is-correct', 'is-wrong');
      entry.row.classList.add('is-revealed');
      entry.fb.textContent = `Answer: ${expText}.${note ? ` ${note}` : ''}`.trim();
    } else {
      const isCorrect = typeof rawPr === 'boolean' ? rawPr : Boolean(rawPr?.correct);
      const hasResult = rawPr !== undefined;
      entry.row.classList.remove('is-revealed');
      entry.row.classList.toggle('is-correct', isCorrect);
      entry.row.classList.toggle('is-wrong', hasResult && !isCorrect);
      entry.fb.textContent = isCorrect ? (note || 'Correct.') : `Expected: ${expText}. ${note}`.trim();
    }
    entry.fb.hidden = false;
  }
}

// Create the public controller API for a rendered match/place PBQ widget.
function createMappingApi(container, ctx) {
  return {
    // Return a shallow copy of current part-to-choice assignments.
    getResponse() {
      return { ...ctx.assignments };
    },
    // Enable or disable all interactive controls in the widget.
    setDisabled(flag) {
      ctx.disabled = Boolean(flag);
      syncMappingUi(ctx);
    },
    // Apply a progressive hint (eliminate unused distractor chips or reveal and lock parts).
    applyHint(hint) {
      applyMappingHint(ctx, hint);
    },
    // Display per-part correctness or revealed answer markers and rationales after grading.
    showFeedback(result) {
      showMappingFeedback(ctx, result);
    },
    // Tear down DOM content created by this widget.
    destroy() {
      container.innerHTML = '';
    },
  };
}

// Resolve initial step order from opts.initialResponse if it contains all valid step IDs.
function resolveInitialOrder(steps, stepLabels, opts, key, itemId) {
  const init = opts.initialResponse;
  if (Array.isArray(init) && init.length === steps.length) {
    const seen = new Set(init);
    if (seen.size === steps.length && init.every((id) => stepLabels.has(id))) {
      return init.slice();
    }
  }
  const seed = opts.seed !== undefined && opts.seed !== null ? opts.seed : (itemId ?? null);
  let order = shuffleList(steps.map((s) => s.id), seed);
  if (order.length > 1 && Array.isArray(key) && order.every((id, i) => id === key[i])) {
    order = order.slice(1).concat(order[0]);
  }
  return order;
}

// Render an interactive order PBQ widget with 2-tap swap and accessible move buttons.
function renderOrderWidget(container, item, opts) {
  const doc = container.ownerDocument;
  const steps = Array.isArray(item.steps) ? item.steps : [];
  const stepLabels = buildLabelMap(steps);
  const order = resolveInitialOrder(steps, stepLabels, opts, item.key, item.id);
  const ctx = {
    doc, item, stepLabels, order, selectedIdx: null,
    disabled: Boolean(opts.disabled), onChange: opts.onChange,
    listEl: createEl(doc, 'ol', { class: 'pbq-order-list', 'aria-label': 'Ordered steps' }),
    feedbackResult: null,
  };
  const root = createEl(doc, 'div', { class: 'pbq-widget pbq-order' });
  root.appendChild(createEl(doc, 'p', { class: 'pbq-instruction muted' }, 'Use Up/Down or tap two steps to swap order.'));
  root.appendChild(ctx.listEl);
  container.innerHTML = '';
  container.appendChild(root);
  renderOrderRows(ctx);
  return createOrderApi(container, ctx);
}

// Render or re-render all step rows for an order PBQ widget.
function renderOrderRows(ctx) {
  ctx.listEl.innerHTML = '';
  const total = ctx.order.length;
  for (let i = 0; i < total; i += 1) {
    const sid = ctx.order[i];
    const text = ctx.stepLabels.get(sid) || sid;
    const li = createEl(ctx.doc, 'li', { class: 'pbq-order-item', 'data-step-id': sid });
    const swapBtn = createEl(ctx.doc, 'button', {
      type: 'button', class: 'pbq-order-btn', 'aria-pressed': String(ctx.selectedIdx === i),
      'aria-label': `${i + 1}. ${text} — select to swap`,
    }, `${i + 1}. ${text}`);
    swapBtn.disabled = ctx.disabled;
    swapBtn.classList.toggle('is-selected', ctx.selectedIdx === i);
    swapBtn.addEventListener('click', () => handleOrderTap(ctx, i));
    const upBtn = buildMoveBtn(ctx, i, -1, text, i === 0);
    const dnBtn = buildMoveBtn(ctx, i, 1, text, i === total - 1);
    const controls = createEl(ctx.doc, 'div', { class: 'pbq-order-controls' });
    controls.append(upBtn, dnBtn);
    li.append(swapBtn, controls);
    applyOrderRowFeedback(ctx, li, i, sid);
    ctx.listEl.appendChild(li);
  }
}

// Build an accessible up or down move button for an order PBQ step.
function buildMoveBtn(ctx, idx, delta, text, atEdge) {
  const dir = delta < 0 ? 'up' : 'down';
  const btn = createEl(ctx.doc, 'button', {
    type: 'button', class: `pbq-move-btn pbq-move-${dir}`,
    'aria-label': `Move "${text}" ${dir}`,
  }, delta < 0 ? '↑' : '↓');
  btn.disabled = ctx.disabled || atEdge;
  btn.addEventListener('click', () => moveOrderStep(ctx, idx, idx + delta, dir));
  return btn;
}

// Handle 2-tap swap selection on an order PBQ step.
function handleOrderTap(ctx, idx) {
  if (ctx.disabled) {
    return;
  }
  if (ctx.selectedIdx === null) {
    ctx.selectedIdx = idx;
    renderOrderRows(ctx);
    return;
  }
  if (ctx.selectedIdx === idx) {
    ctx.selectedIdx = null;
    renderOrderRows(ctx);
    return;
  }
  const prev = ctx.selectedIdx;
  ctx.selectedIdx = null;
  moveOrderStep(ctx, prev, idx, null);
}

// Swap two positions in the order PBQ list, preserve keyboard focus, and notify onChange.
function moveOrderStep(ctx, fromIdx, toIdx, focusDir = null) {
  if (ctx.disabled || toIdx < 0 || toIdx >= ctx.order.length) {
    return;
  }
  const tmp = ctx.order[fromIdx];
  ctx.order[fromIdx] = ctx.order[toIdx];
  ctx.order[toIdx] = tmp;
  ctx.selectedIdx = null;
  renderOrderRows(ctx);
  const targetRow = ctx.listEl.children?.[toIdx] || null;
  if (targetRow && typeof targetRow.querySelector === 'function') {
    let focusTarget = null;
    if (focusDir === 'up' || focusDir === 'down') {
      const sameBtn = targetRow.querySelector(`.pbq-move-${focusDir}`);
      const oppBtn = targetRow.querySelector(`.pbq-move-${focusDir === 'up' ? 'down' : 'up'}`);
      focusTarget = (sameBtn && !sameBtn.disabled) ? sameBtn
        : ((oppBtn && !oppBtn.disabled) ? oppBtn : targetRow.querySelector('.pbq-order-btn'));
    } else {
      focusTarget = targetRow.querySelector('.pbq-order-btn');
    }
    if (focusTarget && typeof focusTarget.focus === 'function') {
      focusTarget.focus();
    }
  }
  if (typeof ctx.onChange === 'function') {
    ctx.onChange(ctx.order.slice());
  }
}

// Apply per-position feedback styling and rationale to an order PBQ list item.
function applyOrderRowFeedback(ctx, li, idx, sid) {
  if (!ctx.feedbackResult) {
    return;
  }
  const expected = Array.isArray(ctx.item.key) ? ctx.item.key[idx] : null;
  const note = (ctx.item.rationales && ctx.item.rationales[expected]) || '';
  const expText = expected ? ctx.stepLabels.get(expected) || expected : '';
  if (ctx.feedbackResult.revealed) {
    li.classList.remove('is-correct', 'is-wrong');
    li.classList.add('is-revealed');
    const msg = `Answer: ${expText}.${note ? ` ${note}` : ''}`.trim();
    li.appendChild(createEl(ctx.doc, 'div', { class: 'pbq-part-feedback' }, msg));
    return;
  }
  const isHit = expected === sid;
  li.classList.remove('is-revealed');
  li.classList.toggle('is-correct', isHit);
  li.classList.toggle('is-wrong', !isHit);
  const msg = isHit ? (note || 'Correct position.') : `Expected step ${idx + 1}: ${expText}. ${note}`.trim();
  li.appendChild(createEl(ctx.doc, 'div', { class: 'pbq-part-feedback' }, msg));
}

// Create the public controller API for a rendered order PBQ widget.
function createOrderApi(container, ctx) {
  return {
    // Return current step IDs in display order.
    getResponse() {
      return ctx.order.slice();
    },
    // Enable or disable all order controls.
    setDisabled(flag) {
      ctx.disabled = Boolean(flag);
      renderOrderRows(ctx);
    },
    // Apply a progressive hint (place revealed key steps into their positions).
    applyHint(hint) {
      if (!hint || !Array.isArray(ctx.item.key)) {
        return;
      }
      const placements = [];
      if (Array.isArray(hint.revealedParts)) {
        hint.revealedParts.forEach((targetId, idx) => placements.push([idx, targetId]));
      } else if (hint.revealedParts && typeof hint.revealedParts === 'object') {
        Object.entries(hint.revealedParts)
          .map(([k, v]) => [Number(k), v])
          .filter(([idx]) => Number.isInteger(idx) && idx >= 0 && idx < ctx.order.length)
          .sort((a, b) => a[0] - b[0])
          .forEach((pair) => placements.push(pair));
      } else if (hint.revealIndex !== undefined && ctx.item.key[hint.revealIndex]) {
        placements.push([Number(hint.revealIndex), ctx.item.key[hint.revealIndex]]);
      }
      let changed = false;
      for (const [targetIdx, targetId] of placements) {
        const curIdx = ctx.order.indexOf(targetId);
        if (curIdx >= 0 && curIdx !== targetIdx) {
          const tmp = ctx.order[curIdx];
          ctx.order[curIdx] = ctx.order[targetIdx];
          ctx.order[targetIdx] = tmp;
          changed = true;
        }
      }
      if (changed) {
        ctx.selectedIdx = null;
        renderOrderRows(ctx);
        if (typeof ctx.onChange === 'function') {
          ctx.onChange(ctx.order.slice());
        }
      }
    },
    // Show per-position feedback (displaying canonical sequence cleanly when revealed).
    showFeedback(result) {
      ctx.feedbackResult = result;
      if (result?.revealed && Array.isArray(ctx.item.key) && ctx.item.key.length) {
        ctx.order = ctx.item.key.slice();
      }
      renderOrderRows(ctx);
    },
    // Tear down DOM content created by this widget.
    destroy() {
      container.innerHTML = '';
    },
  };
}

// Render any PBQ item (match, place, or order) into container and return its controller API.
export function renderPbq(container, item, opts = {}) {
  if (!container || !item) {
    throw new Error('renderPbq requires container and item');
  }
  if (item.format === 'order') {
    return renderOrderWidget(container, item, opts);
  }
  if (item.format === 'match' || item.format === 'place') {
    return renderMappingWidget(container, item, opts);
  }
  throw new Error(`Unsupported PBQ format: ${item.format}`);
}
