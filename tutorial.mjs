/**
 * Sofos interactive onboarding tutorial shown after Welcome on first visit.
 * Card 1: Full SOFOS logo + Welcome intro.
 * Card 2: Anonymous answer calibration notice + checked opt-in toggle.
 * Card 3: Smart Quiz & Hints (Hint button in ICF's dedicated tool-row below choices).
 * Card 4: Interactive PBQs & CLI Exhibits.
 * Card 5: 90-Minute Exam Mode, Glossary, & Offline Pack (final button: Done).
 * No Skip button on any card; keyboard ArrowLeft/ArrowRight supported.
 */

import { createEl } from './pbq.mjs';

export const TUTORIAL_CARDS = [
  {
    id: 'welcome-intro',
    title: 'Welcome to SOFOS',
    demo: 'welcome',
    steps: [
      'Review each screen to see how SOFOS works.',
    ],
  },
  {
    id: 'privacy',
    title: 'Consent to Share Data',
    demo: 'privacy',
    steps: [
      'Choose whether to share anonymous answer data before you begin.',
    ],
  },
  {
    id: 'quiz-hints',
    title: 'Smart Quiz and Hints',
    demo: 'quiz',
    steps: [
      'Select an answer to read the explanation for every choice.',
      'Tap <strong>Hint</strong> below the choices to highlight key terms or remove a wrong choice.',
    ],
  },
  {
    id: 'pbq-exhibits',
    title: 'PBQs and Exhibits',
    demo: 'pbq',
    steps: [
      'Tap a chip in the tray, then tap a slot to place it.',
      'Tap a code line to highlight it, or tap <strong>Expand</strong> for a larger view.',
    ],
  },
  {
    id: 'exam-tools',
    title: 'Exam Mode and Study Tools',
    demo: 'exam',
    steps: [
      'Take the 90-question, 90-minute exam with 4 to 5 PBQs first; flag or skip items and return before you submit.',
      'Tap an acronym in Glossary or Flashcards to drill key terms, and download the offline pack in <strong>Settings</strong>.',
    ],
  },
];

const SSHD_SNIPPET = [
  '1  PermitRootLogin no',
  '2  PasswordAuthentication no',
  '3  PubkeyAuthentication yes',
];

// Render all tutorial cards as semantic HTML for ASD-STE100 instruction verification.
export function renderTutorialHtml() {
  const sections = TUTORIAL_CARDS.map((card, idx) => {
    const items = card.steps.map((step) => `<li>${step}</li>`).join('');
    return `<section data-card="${card.id}"><h2>${idx + 1}. ${card.title}</h2><ol>${items}</ol></section>`;
  });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Sofos Tutorial</title></head><body>${sections.join('')}</body></html>`;
}

// Build Card 1: Full SOFOS logo and welcome line.
function buildWelcomeDemo(doc) {
  const box = createEl(doc, 'div', { class: 'tut-welcome-hero' });
  const img = createEl(doc, 'img', {
    class: 'tut-full-logo',
    src: './sofos-emblem-full.svg',
    alt: 'SOFOS full emblem',
    width: '168',
    height: '168',
  });
  const msg = createEl(doc, 'p', { class: 'tut-welcome-copy' }, "Welcome to SOFOS. Let's go over the basics.");
  box.append(img, msg);
  return box;
}

// Build Card 2: Consent to share anonymous answer data and checked opt-in switch.
function buildPrivacyDemo(doc, state, onToggleTelemetry) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-privacy' });
  const copy = createEl(doc, 'p', { class: 'tut-privacy-copy' });
  copy.innerHTML = 'To calibrate and improve SOFOS, anonymous data about your answers is collected. <strong>No identifiable information about you or your device is collected.</strong>';
  const label = createEl(doc, 'label', { class: 'card row tut-telemetry-toggle', style: 'min-height:44px;' });
  const input = createEl(doc, 'input', { type: 'checkbox', class: 'tut-telemetry-input' });
  input.checked = state.telemetryOptIn;
  input.addEventListener('change', () => {
    state.telemetryOptIn = input.checked;
    if (typeof onToggleTelemetry === 'function') {
      onToggleTelemetry(input.checked);
    }
  });
  label.append(input, createEl(doc, 'span', null, 'Share anonymous data about my answers'));
  box.append(copy, label);
  return box;
}

// Build Card 3: Live miniature 2-option quiz demo with Hint in ICF's dedicated tool-row below choices.
function buildQuizDemo(doc) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-quiz' });
  const stem = createEl(doc, 'p', { class: 'tut-mini-stem' });
  stem.innerHTML = 'An admin needs <span class="tut-key">encrypted remote shell</span> access on port 22.';
  const answers = createEl(doc, 'div', { class: 'answers' });
  const optA = createEl(doc, 'button', { type: 'button', class: 'item tut-mini-opt', style: 'min-height:48px;' });
  optA.innerHTML = '<span class="letter">1</span><span class="answer-text">SSH</span>';
  const optB = createEl(doc, 'button', { type: 'button', class: 'item tut-mini-opt', style: 'min-height:48px;' });
  optB.innerHTML = '<span class="letter">2</span><span class="answer-text">Telnet</span>';
  answers.append(optA, optB);

  const toolRow = createEl(doc, 'div', { class: 'tool-row tut-hint-row' });
  const hintBtn = createEl(doc, 'button', {
    type: 'button', class: 'small tut-hint-btn', 'aria-pressed': 'false', style: 'min-width:44px;min-height:44px;',
  }, 'Hint');
  let stage = 0;
  hintBtn.addEventListener('click', () => {
    stage = (stage + 1) % 3;
    const keyEl = stem.querySelector('.tut-key');
    if (keyEl) {
      keyEl.classList.toggle('is-highlighted', stage >= 1);
    }
    optB.classList.toggle('eliminated', stage >= 2);
    optB.classList.toggle('is-eliminated', stage >= 2);
    hintBtn.setAttribute('aria-pressed', String(stage > 0));
  });
  toolRow.appendChild(hintBtn);
  box.append(stem, answers, toolRow);
  return box;
}

// Build Card 4: Live 2-slot place demo (bidirectional tap) and keyboard-accessible exhibit snippet.
function buildPbqDemo(doc) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-pbq' });
  let pickedChip = null;
  let selectedSlot = null;
  const slots = [
    { id: 'S1', label: 'Port 22', value: null, btn: null },
    { id: 'S2', label: 'Port 443', value: null, btn: null },
  ];
  const chipBtns = [];
  // Sync selection classes and aria-pressed on slot and chip controls.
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
      type: 'button', class: 'pbq-chip tut-chip-btn', 'aria-pressed': 'false', style: 'min-width:44px;min-height:44px;',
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

// Build the keyboard-accessible 3-line sshd_config exhibit snippet.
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

// Build Card 5: Clean Exam Mode summary + interactive SIEM acronym drill chip (no sloppy % bars).
function buildExamToolsDemo(doc) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-exam' });
  const examCard = createEl(doc, 'div', { class: 'tut-exam-summary' });
  const figs = createEl(doc, 'dl', { class: 'block-figures' });
  for (const [k, v] of [['Exam', '90 Qs'], ['Time', '90 min'], ['PBQs first', '4–5'], ['Flag & skip', 'Enabled']]) {
    const item = createEl(doc, 'div');
    item.append(createEl(doc, 'dt', null, k), createEl(doc, 'dd', null, v));
    figs.appendChild(item);
  }
  examCard.append(
    figs,
    createEl(doc, 'p', { class: 'muted' }, 'Flag or skip opening PBQs during a timed exam, then return to finish them after multiple-choice questions.')
  );

  const glossRow = createEl(doc, 'div', { class: 'tut-gloss-demo' });
  const chip = createEl(doc, 'button', {
    type: 'button', class: 'small tut-acronym-chip', 'aria-expanded': 'false', style: 'min-width:44px;min-height:44px;',
  }, 'SIEM');
  const def = createEl(doc, 'p', { class: 'tut-acronym-def muted', hidden: '' }, 'Security Information and Event Management: collects and correlates security logs.');
  chip.addEventListener('click', () => {
    const open = def.hidden;
    def.hidden = !open;
    chip.setAttribute('aria-expanded', String(open));
  });
  glossRow.append(chip, def);

  box.append(examCard, glossRow);
  return box;
}

// Build the interactive demo block corresponding to the active tutorial card.
function buildCardDemo(doc, card, state, opts) {
  if (card.demo === 'welcome') return buildWelcomeDemo(doc);
  if (card.demo === 'privacy') return buildPrivacyDemo(doc, state, opts.onToggleTelemetry);
  if (card.demo === 'quiz') return buildQuizDemo(doc);
  if (card.demo === 'pbq') return buildPbqDemo(doc);
  return buildExamToolsDemo(doc);
}

// Render the currently active tutorial card into container.
function renderCardInto(container, doc, state, opts, onRefresh) {
  const card = TUTORIAL_CARDS[state.index];
  const root = createEl(doc, 'section', {
    class: 'panel tut-card',
    'data-card-id': card.id,
    'data-tone': card.demo === 'exam' ? 'violet' : 'blue',
    'aria-label': `Tutorial step ${state.index + 1} of ${TUTORIAL_CARDS.length}`,
  });
  const head = createEl(doc, 'div', { class: 'tut-header' });
  head.appendChild(createEl(doc, 'span', { class: 'label tut-progress' }, `${state.index + 1} of ${TUTORIAL_CARDS.length}`));

  const nodes = [head];
  if (card.demo !== 'welcome') {
    nodes.push(createEl(doc, 'h2', { class: 'tut-title' }, card.title));
    if (card.demo !== 'privacy' && card.steps.length) {
      const ol = createEl(doc, 'ol', { class: 'tut-steps' });
      for (const stepHtml of card.steps) {
        const li = createEl(doc, 'li');
        li.innerHTML = stepHtml;
        ol.appendChild(li);
      }
      nodes.push(ol);
    }
  }
  nodes.push(buildCardDemo(doc, card, state, opts));
  nodes.push(buildNavFooter(doc, state, onRefresh, opts.onComplete));
  root.append(...nodes);
  container.innerHTML = '';
  container.appendChild(root);
}

// Render the interactive tutorial into container and return its navigation controller.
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

  // Handle ArrowLeft and ArrowRight keyboard navigation.
  function handleKeydown(event) {
    if (event.key === 'ArrowRight' && state.index < TUTORIAL_CARDS.length - 1) {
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
    // Jump directly to a card index within 0..N-1.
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

// Build the Back / Next / Done navigation footer for the active card (no Skip button).
function buildNavFooter(doc, state, renderCurrent, onComplete) {
  const foot = createEl(doc, 'div', { class: 'navrow tut-footer' });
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
    type: 'button', class: 'primary tut-next-btn', style: 'min-width:44px;min-height:44px;',
  }, isLast ? 'Done' : 'Next');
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
