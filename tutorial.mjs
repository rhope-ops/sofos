/**
 * Sofos 4-card ASD-STE100 interactive feature preview tutorial shown after Welcome on first visit.
 * Includes live miniature demos for Hints, PBQs/Exhibits, Exam domain weights, Glossary/Privacy,
 * persistent Skip (>= 44x44px), keyboard navigation, and prefers-reduced-motion safety.
 */

import { createEl } from './pbq.mjs';

export const TUTORIAL_CARDS = [
  {
    id: 'quiz-hints',
    title: 'Smart Quiz and Hints',
    demo: 'quiz',
    steps: [
      'Tap <strong>Hint</strong> to highlight key terms in the question.',
      'Tap <strong>Hint</strong> again to remove a wrong choice.',
      'Select an answer to read the explanation for every choice.',
    ],
  },
  {
    id: 'pbq-exhibits',
    title: 'PBQs and Exhibits',
    demo: 'pbq',
    steps: [
      'Tap a chip in the tray, then tap a slot to place it.',
      'Tap a slot first, then tap a chip to assign it.',
      'Tap a code line to highlight it, or tap <strong>Expand</strong> for a larger view.',
    ],
  },
  {
    id: 'exam-pacing',
    title: 'Exam Pacing (90 Qs / 90m) and Readiness',
    demo: 'exam',
    steps: [
      'Check the 5 domain weights to focus your study time.',
      'Flag or skip opening PBQs during an exam, then return after multiple-choice items.',
      'Check your readiness bar after each completed run.',
    ],
  },
  {
    id: 'glossary-privacy',
    title: 'Glossary, Rapid Cards, Offline Pack, and Privacy',
    demo: 'privacy',
    steps: [
      'Tap an acronym chip to view its full name and definition.',
      'Open <strong>Settings</strong> to download the offline pack for travel.',
      'Set the anonymous difficulty stats switch before you start.',
    ],
  },
];

const DOMAIN_BARS = [
  { code: 'D1', name: 'General Security Concepts', pct: 16 },
  { code: 'D2', name: 'Threats, Vulnerabilities, and Mitigations', pct: 24 },
  { code: 'D3', name: 'Security Architecture', pct: 19 },
  { code: 'D4', name: 'Security Operations', pct: 27 },
  { code: 'D5', name: 'Program Management and Oversight', pct: 14 },
];

const SSHD_SNIPPET = [
  '1  PermitRootLogin no',
  '2  PasswordAuthentication no',
  '3  PubkeyAuthentication yes',
];

// Render all 4 tutorial cards as semantic HTML for ASD-STE100 instruction verification.
export function renderTutorialHtml() {
  const sections = TUTORIAL_CARDS.map((card, idx) => {
    const items = card.steps.map((step) => `<li>${step}</li>`).join('');
    return `<section data-card="${card.id}"><h2>${idx + 1}. ${card.title}</h2><ol>${items}</ol></section>`;
  });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Sofos Tutorial</title></head><body>${sections.join('')}</body></html>`;
}

// Build Card 1 live miniature 2-option quiz demo with 1-tap Hint button.
function buildQuizDemo(doc) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-quiz' });
  const stem = createEl(doc, 'p', { class: 'tut-mini-stem' });
  stem.innerHTML = 'An admin needs <span class="tut-key">encrypted remote shell</span> access on port 22.';
  const optA = createEl(doc, 'button', { type: 'button', class: 'tut-mini-opt', style: 'min-height:44px;' }, 'A. SSH');
  const optB = createEl(doc, 'button', { type: 'button', class: 'tut-mini-opt', style: 'min-height:44px;' }, 'B. Telnet');
  const hintBtn = createEl(doc, 'button', {
    type: 'button', class: 'tut-hint-btn', 'aria-pressed': 'false', style: 'min-width:44px;min-height:44px;',
  }, 'Hint');
  let stage = 0;
  hintBtn.addEventListener('click', () => {
    stage = (stage + 1) % 3;
    const keyEl = stem.querySelector('.tut-key');
    if (keyEl) {
      keyEl.classList.toggle('is-highlighted', stage >= 1);
    }
    optB.classList.toggle('is-eliminated', stage >= 2);
    hintBtn.setAttribute('aria-pressed', String(stage > 0));
  });
  box.append(stem, optA, optB, hintBtn);
  return box;
}

// Build Card 2 live 2-slot place demo (bidirectional tap) and keyboard-accessible exhibit snippet.
function buildPbqDemo(doc) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-pbq' });
  let pickedChip = null;
  let selectedSlot = null;
  const slots = [
    { id: 'S1', label: 'Port 22', value: null, btn: null },
    { id: 'S2', label: 'Port 443', value: null, btn: null },
  ];
  const chipBtns = [];
  // Sync selection classes and aria-pressed on Card 2 slot and chip controls.
  const syncDemo = () => {
    for (const s of slots) {
      s.btn.textContent = `${s.label}: ${s.value || '—'}`;
      s.btn.classList.toggle('is-selected', selectedSlot === s);
      s.btn.setAttribute('aria-pressed', String(selectedSlot === s));
    }
    for (const { tok, btn } of chipBtns) {
      btn.classList.toggle('is-selected', pickedChip === tok);
      btn.setAttribute('aria-pressed', String(pickedChip === tok));
    }
  };
  const slotBtns = slots.map((s) => {
    const btn = createEl(doc, 'button', {
      type: 'button', class: 'tut-slot-btn', 'aria-pressed': 'false', style: 'min-height:44px;',
    }, `${s.label}: —`);
    s.btn = btn;
    btn.addEventListener('click', () => {
      if (pickedChip) {
        s.value = pickedChip;
        pickedChip = null;
        selectedSlot = null;
      } else {
        selectedSlot = selectedSlot === s ? null : s;
      }
      syncDemo();
    });
    return btn;
  });
  const tray = createEl(doc, 'div', { class: 'tut-mini-tray' });
  for (const tok of ['SSH', 'HTTPS']) {
    const chip = createEl(doc, 'button', {
      type: 'button', class: 'tut-chip-btn', 'aria-pressed': 'false', style: 'min-width:44px;min-height:44px;',
    }, tok);
    chipBtns.push({ tok, btn: chip });
    chip.addEventListener('click', () => {
      if (selectedSlot) {
        selectedSlot.value = tok;
        selectedSlot = null;
        pickedChip = null;
      } else {
        pickedChip = pickedChip === tok ? null : tok;
      }
      syncDemo();
    });
    tray.appendChild(chip);
  }
  box.append(...slotBtns, tray, buildTutCodeSnippet(doc));
  return box;
}

// Build the keyboard-accessible 3-line sshd_config exhibit snippet for Card 2.
function buildTutCodeSnippet(doc) {
  const pre = createEl(doc, 'pre', { class: 'tut-mini-pre', 'aria-label': 'sshd_config snippet' });
  for (const line of SSHD_SNIPPET) {
    const row = createEl(doc, 'button', { type: 'button', class: 'tut-code-line', 'aria-pressed': 'false' }, line);
    row.addEventListener('click', () => {
      const lit = row.classList.toggle('is-highlighted');
      row.setAttribute('aria-pressed', String(lit));
    });
    pre.appendChild(row);
  }
  return pre;
}

// Build Card 3 exam domain weight bars (16/24/19/27/14%) and PBQ pacing tip.
function buildExamDemo(doc) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-exam' });
  for (const d of DOMAIN_BARS) {
    const row = createEl(doc, 'div', { class: 'tut-weight-row' });
    const lbl = createEl(doc, 'span', { class: 'tut-weight-label' }, `${d.code} ${d.name} (${d.pct}%)`);
    const track = createEl(doc, 'div', { class: 'tut-weight-track' });
    const fill = createEl(doc, 'div', { class: 'tut-weight-fill', style: `width:${d.pct}%` });
    track.appendChild(fill);
    row.append(lbl, track);
    box.appendChild(row);
  }
  box.appendChild(createEl(doc, 'p', { class: 'tut-pacing-tip' }, 'Tip: Flag or skip opening PBQs, then finish them after multiple-choice items.'));
  return box;
}

// Build Card 4 tappable acronym chip and live anonymous difficulty stats opt-out toggle.
function buildPrivacyDemo(doc, state, onToggleTelemetry) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-privacy' });
  const chip = createEl(doc, 'button', {
    type: 'button', class: 'tut-acronym-chip', 'aria-expanded': 'false', style: 'min-width:44px;min-height:44px;',
  }, 'SIEM');
  const def = createEl(doc, 'p', { class: 'tut-acronym-def', hidden: '' }, 'Security Information and Event Management: collects and correlates security logs.');
  chip.addEventListener('click', () => {
    const open = def.hidden;
    def.hidden = !open;
    chip.setAttribute('aria-expanded', String(open));
  });
  const label = createEl(doc, 'label', { class: 'tut-telemetry-toggle', style: 'min-height:44px;' });
  const input = createEl(doc, 'input', { type: 'checkbox', class: 'tut-telemetry-input' });
  input.checked = state.telemetryOptIn;
  input.addEventListener('change', () => {
    state.telemetryOptIn = input.checked;
    if (typeof onToggleTelemetry === 'function') {
      onToggleTelemetry(input.checked);
    }
  });
  label.append(input, createEl(doc, 'span', null, 'Share anonymous question difficulty stats'));
  box.append(chip, def, label);
  return box;
}

// Build the interactive demo block corresponding to the active tutorial card.
function buildCardDemo(doc, card, state, opts) {
  if (card.demo === 'quiz') {
    return buildQuizDemo(doc);
  }
  if (card.demo === 'pbq') {
    return buildPbqDemo(doc);
  }
  if (card.demo === 'exam') {
    return buildExamDemo(doc);
  }
  return buildPrivacyDemo(doc, state, opts.onToggleTelemetry);
}

// Render the currently active tutorial card into container.
function renderCardInto(container, doc, state, opts, onRefresh) {
  const card = TUTORIAL_CARDS[state.index];
  const root = createEl(doc, 'section', {
    class: 'tut-card', 'data-card-id': card.id, 'aria-label': `Tutorial step ${state.index + 1} of ${TUTORIAL_CARDS.length}`,
  });
  const head = createEl(doc, 'header', { class: 'tut-header' });
  head.append(
    createEl(doc, 'span', { class: 'tut-progress' }, `${state.index + 1} of ${TUTORIAL_CARDS.length}`),
    createSkipBtn(doc, opts.onSkip),
  );
  const title = createEl(doc, 'h2', { class: 'tut-title' }, card.title);
  const ol = createEl(doc, 'ol', { class: 'tut-steps' });
  for (const stepHtml of card.steps) {
    const li = createEl(doc, 'li');
    li.innerHTML = stepHtml;
    ol.appendChild(li);
  }
  const demo = buildCardDemo(doc, card, state, opts);
  const foot = buildNavFooter(doc, state, onRefresh, opts.onComplete);
  root.append(head, title, ol, demo, foot);
  container.innerHTML = '';
  container.appendChild(root);
}

// Render the 4-card interactive tutorial into container and return its navigation controller.
export function renderTutorial(container, opts = {}) {
  if (!container) {
    throw new Error('renderTutorial requires container');
  }
  const doc = container.ownerDocument;
  const state = { index: 0, telemetryOptIn: opts.telemetryOptIn !== false };

  // Re-render the active card in place.
  function refresh() {
    renderCardInto(container, doc, state, opts, refresh);
  }

  // Handle Escape, ArrowLeft, and ArrowRight keyboard navigation.
  function handleKeydown(event) {
    if (event.key === 'Escape' && typeof opts.onSkip === 'function') {
      opts.onSkip();
    } else if (event.key === 'ArrowRight' && state.index < TUTORIAL_CARDS.length - 1) {
      state.index += 1;
      refresh();
    } else if (event.key === 'ArrowLeft' && state.index > 0) {
      state.index -= 1;
      refresh();
    }
  }

  const keyTarget = doc.defaultView || container;
  keyTarget.addEventListener('keydown', handleKeydown);
  refresh();

  return {
    // Jump directly to a card index within 0..3.
    goTo(idx) {
      state.index = Math.max(0, Math.min(TUTORIAL_CARDS.length - 1, Number(idx) || 0));
      refresh();
    },
    // Return the active card index.
    getIndex() {
      return state.index;
    },
    // Remove key listeners and clear rendered tutorial markup.
    destroy() {
      keyTarget.removeEventListener('keydown', handleKeydown);
      container.innerHTML = '';
    },
  };
}

// Build the persistent >= 44x44px Skip button present on every tutorial card.
function createSkipBtn(doc, onSkip) {
  const btn = createEl(doc, 'button', {
    type: 'button', class: 'tut-skip-btn', 'aria-label': 'Skip tutorial', style: 'min-width:44px;min-height:44px;',
  }, 'Skip');
  btn.addEventListener('click', () => {
    if (typeof onSkip === 'function') {
      onSkip();
    }
  });
  return btn;
}

// Build the Back / Next / Choose a Domain navigation footer for the active card.
function buildNavFooter(doc, state, renderCurrent, onComplete) {
  const foot = createEl(doc, 'footer', { class: 'tut-footer' });
  const backBtn = createEl(doc, 'button', {
    type: 'button', class: 'tut-back-btn', style: 'min-width:44px;min-height:44px;',
  }, 'Back');
  backBtn.disabled = state.index === 0;
  backBtn.addEventListener('click', () => {
    if (state.index > 0) {
      state.index -= 1;
      renderCurrent();
    }
  });
  const isLast = state.index === TUTORIAL_CARDS.length - 1;
  const nextBtn = createEl(doc, 'button', {
    type: 'button', class: 'tut-next-btn', style: 'min-width:44px;min-height:44px;',
  }, isLast ? 'Choose a Domain' : 'Next');
  nextBtn.addEventListener('click', () => {
    if (isLast) {
      if (typeof onComplete === 'function') {
        onComplete();
      }
    } else {
      state.index += 1;
      renderCurrent();
    }
  });
  foot.append(backBtn, nextBtn);
  return foot;
}
