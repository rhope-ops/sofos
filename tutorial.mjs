/**
 * Sofos interactive onboarding tutorial shown after Welcome on first visit.
 * 10 screens: Welcome, Privacy & Telemetry (matching Settings toggle verbatim),
 * Study Quiz (Assisted/Unassisted + non-distorting green hint demo),
 * PBQs & Exhibits (tactile Token Tray + smooth socket holes + line highlight),
 * and 1 concise screen per mode (Flashcards, Glossary, Scholar Guides,
 * Cheat Sheets, Practice Exam, Adaptive Exam).
 * No Skip button; keyboard ArrowLeft/ArrowRight supported.
 */

import { createEl } from './pbq.mjs';

export const TUTORIAL_CARDS = [
  {
    id: 'welcome-intro',
    title: 'Welcome to SOFOS',
    demo: 'welcome',
    tone: 'blue',
    summary: 'SOFOS helps you prepare for CompTIA Security+ (SY0-801) with original practice questions and study guides.',
    steps: [],
  },
  {
    id: 'privacy',
    title: 'Privacy and Telemetry',
    demo: 'privacy',
    tone: 'scholar',
    summary: 'SOFOS keeps your study history on this device and sends no personal data, cookies, or user IDs.',
    steps: [
      'Select or clear <strong>Share anonymous aggregate question outcomes</strong>.',
    ],
  },
  {
    id: 'study-quiz',
    title: 'Study Quiz',
    demo: 'quiz',
    tone: 'blue',
    summary: 'Study Quiz runs in <strong>Assisted</strong> mode with timed hints that show important words in the question in green and remove wrong answers, or <strong>Unassisted</strong> mode with manual hints and cross-outs.',
    steps: [
      'Select <strong>Try Hint</strong> one time to show important words in the question in green.',
      'Select <strong>Try Hint</strong> again to remove <strong>Telnet</strong>.',
    ],
  },
  {
    id: 'pbq-exhibits',
    title: 'PBQs and Exhibits',
    demo: 'pbq',
    tone: 'blue',
    summary: 'Performance-based questions ask you to put tokens into sockets and inspect log or configuration exhibits.',
    steps: [
      'Select <strong>SSH</strong> in <strong>Token Tray</strong>.',
      'Select <strong>Port 22</strong> to put <strong>SSH</strong> in the <strong>Port 22</strong> socket.',
      'Select any line in the <strong>sshd_config</strong> exhibit to mark that line in blue.',
    ],
  },
  {
    id: 'flashcards',
    title: 'Flashcards',
    demo: 'flashcards',
    tone: 'blue',
    summary: 'Flashcards give simple term and definition flip cards from the glossary, while SRS Drill adds spaced-repetition intervals and saved quiz questions.',
    steps: [
      'Select the <strong>Zero Trust</strong> card to show the definition.',
    ],
  },
  {
    id: 'glossary',
    title: 'Glossary',
    demo: 'glossary',
    tone: 'scholar',
    summary: 'Glossary lists SY0-801 acronyms and terms A to Z with definitions and clickable related-term links.',
    steps: [],
  },
  {
    id: 'scholar-guides',
    title: 'Scholar Guides',
    demo: 'scholar',
    tone: 'scholar',
    summary: 'Scholar Guides explain core SY0-801 concepts with diagrams, contrast tables, worked examples, and ungraded practice checks.',
    steps: [],
  },
  {
    id: 'cheat-sheets',
    title: 'Cheat Sheets',
    demo: 'cheatsheets',
    tone: 'scholar',
    summary: 'Cheat Sheets group ports, ciphers, controls, access models, risk formulas, and CLI commands into 6 searchable, printable tabs.',
    steps: [],
  },
  {
    id: 'practice-exam',
    title: 'Practice Exam',
    demo: 'exam',
    tone: 'violet',
    summary: 'Practice Exam gives a timed 90-question, 90-minute test starting with 4 to 5 PBQs, plus flagging, skipping, cross-outs, and a scratchpad.',
    steps: [],
  },
  {
    id: 'adaptive-exam',
    title: 'Adaptive Exam',
    demo: 'adaptive',
    tone: 'gold',
    summary: 'Adaptive Exam gives 30 to 90 forward-only questions without backtracking, adjusts difficulty after each answer, and estimates a 100 to 900 score.',
    steps: [],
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
    const summary = card.summary ? `<p>${card.summary}</p>` : '';
    const list = card.steps.length ? `<ol>${card.steps.map((step) => `<li>${step}</li>`).join('')}</ol>` : '';
    return `<section data-card="${card.id}"><h2>${idx + 1}. ${card.title}</h2>${summary}${list}</section>`;
  });
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Sofos Tutorial</title></head><body>${sections.join('')}</body></html>`;
}

// Build Card 1: Full SOFOS logo (light/dark USAF emblem) and welcome line.
function buildWelcomeDemo(doc) {
  const box = createEl(doc, 'div', { class: 'tut-welcome-hero' });
  const lightImg = createEl(doc, 'img', {
    class: 'tut-full-logo tut-logo-light',
    src: './epsilon-usaf-light.svg',
    alt: 'SOFOS emblem',
    width: '180',
    height: '180',
  });
  const darkImg = createEl(doc, 'img', {
    class: 'tut-full-logo tut-logo-dark',
    src: './epsilon-usaf.svg',
    alt: 'SOFOS emblem',
    width: '180',
    height: '180',
  });
  const msg = createEl(doc, 'h1', { class: 'tut-welcome-copy' }, "Welcome to SOFOS. Let's cover the basics.");
  box.append(lightImg, darkImg, msg);
  return box;
}

// Build Card 2: Privacy & Telemetry notice with toggle matching Settings verbatim.
function buildPrivacyDemo(doc, state, onToggleTelemetry) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-privacy' });
  const copy = createEl(doc, 'p', { class: 'tut-privacy-copy' });
  copy.innerHTML = 'When enabled, Sofos sends anonymous first-try item counters (item ID, mode, score, option or part mask, coarse time bucket, and UTC day) as you answer in Quiz or Adaptive and at Exam end. <strong>Zero personal data, cookies, user IDs, or IP logs.</strong>';
  const label = createEl(doc, 'label', { class: 'card row tut-telemetry-toggle', style: 'min-height:44px;' });
  const input = createEl(doc, 'input', { type: 'checkbox', class: 'tut-telemetry-input' });
  input.checked = state.telemetryOptIn;
  input.addEventListener('change', () => {
    state.telemetryOptIn = input.checked;
    if (typeof onToggleTelemetry === 'function') onToggleTelemetry(input.checked);
  });
  label.append(input, createEl(doc, 'span', null, 'Share anonymous aggregate question outcomes'));
  box.append(copy, label);
  return box;
}

// Build Card 3: Live miniature 2-option quiz demo with non-distorting green highlight & elimination.
function buildQuizDemo(doc) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-quiz' });
  const stem = createEl(doc, 'p', { class: 'tut-mini-stem' });
  stem.innerHTML = 'An admin needs <span class="tut-key">encrypted remote shell</span> access on port 22.';
  const answers = createEl(doc, 'div', { class: 'answers' });
  const optA = createEl(doc, 'button', { type: 'button', class: 'item tut-mini-opt', style: 'min-height:48px;' });
  optA.innerHTML = '<span class="letter">A</span><span class="answer-text">SSH</span>';
  const optB = createEl(doc, 'button', { type: 'button', class: 'item tut-mini-opt', style: 'min-height:48px;' });
  optB.innerHTML = '<span class="letter">B</span><span class="answer-text">Telnet</span>';
  answers.append(optA, optB);

  const toolRow = createEl(doc, 'div', { class: 'tool-row tut-hint-row' });
  const hintBtn = createEl(doc, 'button', {
    type: 'button', class: 'small tut-hint-btn', 'aria-pressed': 'false', style: 'min-width:44px;min-height:44px;',
  }, 'Try Hint');
  let stage = 0;
  hintBtn.addEventListener('click', () => {
    stage = (stage + 1) % 3;
    const keyEl = stem.querySelector('.tut-key');
    if (keyEl) keyEl.classList.toggle('is-highlighted', stage >= 1);
    optB.classList.toggle('eliminated', stage >= 2);
    optB.classList.toggle('is-eliminated', stage >= 2);
    hintBtn.setAttribute('aria-pressed', String(stage > 0));
  });
  toolRow.appendChild(hintBtn);
  box.append(stem, answers, toolRow);
  return box;
}

// Build the recessed Token Tray demo element with tactile chips for Card 4.
function buildTutPbqTray(doc, onPick) {
  const trayWrap = createEl(doc, 'div', { class: 'pbq-tray-wrap tut-tray-wrap' });
  const trayHead = createEl(doc, 'div', { class: 'pbq-tray-head' });
  trayHead.append(
    createEl(doc, 'span', { class: 'pbq-tray-title' }, 'Token Tray'),
    createEl(doc, 'span', { class: 'pbq-tray-sub muted' }, 'Tap a chip, then tap a socket'),
  );
  const tray = createEl(doc, 'div', { class: 'pbq-tray tut-mini-tray' });
  const chipBtns = [];
  for (const tok of ['SSH', 'HTTPS']) {
    const chip = createEl(doc, 'button', { type: 'button', class: 'pbq-chip tut-chip-btn', 'aria-pressed': 'false' });
    chip.append(
      createEl(doc, 'span', { class: 'pbq-chip-grip', 'aria-hidden': 'true' }, '⋮⋮'),
      createEl(doc, 'span', { class: 'pbq-chip-text' }, tok),
    );
    chipBtns.push({ tok, btn: chip });
    chip.addEventListener('click', () => onPick(tok));
    tray.appendChild(chip);
  }
  trayWrap.append(trayHead, tray);
  return { trayWrap, chipBtns };
}

// Build Card 4: Live 2-slot PBQ demo with unmistakable Token Tray, tactile chips, and smooth socket holes.
function buildPbqDemo(doc) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-pbq' });
  let pickedChip = null;
  let selectedSlot = null;
  const slots = [
    { id: 'S1', label: 'Port 22', value: null, btn: null, valEl: null },
    { id: 'S2', label: 'Port 443', value: null, btn: null, valEl: null },
  ];
  const { trayWrap, chipBtns } = buildTutPbqTray(doc, (tok) => {
    if (selectedSlot) {
      for (const other of slots) if (other.value === tok) other.value = null;
      selectedSlot.value = tok;
      selectedSlot = null;
      pickedChip = null;
    } else {
      pickedChip = pickedChip === tok ? null : tok;
    }
    syncDemo();
  });
  // Sync selection states and seated chip labels without changing socket dimensions or typography.
  const syncDemo = () => {
    const placed = new Set(slots.map((s) => s.value).filter(Boolean));
    for (const s of slots) {
      s.valEl.textContent = s.value || 'Drop or tap a chip';
      s.btn.classList.toggle('is-filled', Boolean(s.value));
      s.btn.classList.toggle('is-selected', selectedSlot === s);
      s.btn.setAttribute('aria-pressed', String(selectedSlot === s));
    }
    for (const { tok, btn } of chipBtns) {
      btn.classList.toggle('is-selected', pickedChip === tok);
      btn.classList.toggle('is-placed', placed.has(tok));
      btn.setAttribute('aria-pressed', String(pickedChip === tok));
    }
  };
  const slotList = createEl(doc, 'div', { class: 'pbq-slots' });
  for (const s of slots) {
    const row = createEl(doc, 'div', { class: 'tut-slot-row' });
    row.appendChild(createEl(doc, 'span', { class: 'tut-slot-name' }, s.label));
    const btn = createEl(doc, 'button', { type: 'button', class: 'pbq-slot-btn tut-slot-btn', 'aria-pressed': 'false' });
    const valEl = createEl(doc, 'span', { class: 'pbq-slot-value' }, 'Drop or tap a chip');
    btn.appendChild(valEl);
    s.btn = btn;
    s.valEl = valEl;
    btn.addEventListener('click', () => {
      if (pickedChip) {
        for (const other of slots) if (other.value === pickedChip) other.value = null;
        s.value = pickedChip;
        pickedChip = null;
        selectedSlot = null;
      } else if (s.value) { s.value = null; } else { selectedSlot = selectedSlot === s ? null : s; }
      syncDemo();
    });
    row.appendChild(btn);
    slotList.appendChild(row);
  }
  box.append(slotList, trayWrap, buildTutCodeSnippet(doc));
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

// Build Card 5: Interactive mini Flashcard flip demo.
function buildFlashcardsDemo(doc) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-mode' });
  let flipped = false;
  const btn = createEl(doc, 'button', { type: 'button', class: 'tut-mini-card', 'aria-pressed': 'false' });
  const kicker = createEl(doc, 'span', { class: 'label' }, 'Term · Tap to flip');
  const text = createEl(doc, 'strong', { class: 'tut-mini-card-body' }, 'Zero Trust');
  btn.append(kicker, text);
  btn.addEventListener('click', () => {
    flipped = !flipped;
    btn.setAttribute('aria-pressed', String(flipped));
    kicker.textContent = flipped ? 'Definition · Tap to flip' : 'Term · Tap to flip';
    text.textContent = flipped
      ? 'Verify every requester and device per session before granting access.'
      : 'Zero Trust';
  });
  box.appendChild(btn);
  return box;
}

// Build Card 6..8 concise mode preview cards (Glossary, Scholar Guides, Cheat Sheets).
function buildModeSummaryDemo(doc, kind) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-mode' });
  const figs = createEl(doc, 'dl', { class: 'block-figures' });
  const spec = kind === 'glossary'
    ? [['Lookup', 'A–Z'], ['Coverage', 'SY0-801'], ['Links', 'Related terms']]
    : kind === 'scholar'
      ? [['Format', 'Deep dive'], ['Visuals', 'Diagrams'], ['Checks', 'Ungraded']]
      : [['Tables', '6 tabs'], ['Search', 'Instant'], ['Print', '1 or all 6']];
  for (const [k, v] of spec) {
    const item = createEl(doc, 'div');
    item.append(createEl(doc, 'dt', null, k), createEl(doc, 'dd', null, v));
    figs.appendChild(item);
  }
  const note = kind === 'glossary'
    ? 'Look up any SY0-801 acronym or concept and jump between linked definitions.'
    : kind === 'scholar'
      ? 'Go in-depth on core concepts with contrast tables, worked examples, and practice checks.'
      : 'Memorize the small stuff: ports, cryptography, controls, access models, risk formulas, and CLI commands.';
  box.append(figs, createEl(doc, 'p', { class: 'muted' }, note));
  return box;
}

// Build Card 9 (Practice Exam) and Card 10 (Adaptive Exam) clean summary cards.
function buildAssessmentDemo(doc, isAdaptive) {
  const box = createEl(doc, 'div', { class: 'tut-demo tut-demo-exam' });
  const figs = createEl(doc, 'dl', { class: 'block-figures' });
  const rows = isAdaptive
    ? [['Items', '30–90'], ['Time', '90 min'], ['Scale', '100–900'], ['Flow', 'Forward only']]
    : [['Exam', '90 Qs'], ['Time', '90 min'], ['PBQs first', '4–5'], ['Flag & skip', 'Enabled']];
  for (const [k, v] of rows) {
    const item = createEl(doc, 'div');
    item.append(createEl(doc, 'dt', null, k), createEl(doc, 'dd', null, v));
    figs.appendChild(item);
  }
  const note = isAdaptive
    ? 'Each answer adjusts the next question difficulty until your pass/fail estimate converges.'
    : 'Flag or skip opening PBQs during a timed exam, then return to finish them before you submit.';
  box.append(figs, createEl(doc, 'p', { class: 'muted' }, note));
  return box;
}

// Build the interactive demo block corresponding to the active tutorial card.
function buildCardDemo(doc, card, state, opts) {
  if (card.demo === 'welcome') return buildWelcomeDemo(doc);
  if (card.demo === 'privacy') return buildPrivacyDemo(doc, state, opts.onToggleTelemetry);
  if (card.demo === 'quiz') return buildQuizDemo(doc);
  if (card.demo === 'pbq') return buildPbqDemo(doc);
  if (card.demo === 'flashcards') return buildFlashcardsDemo(doc);
  if (card.demo === 'glossary' || card.demo === 'scholar' || card.demo === 'cheatsheets') {
    return buildModeSummaryDemo(doc, card.demo);
  }
  return buildAssessmentDemo(doc, card.demo === 'adaptive');
}

// Render the currently active tutorial card into container.
function renderCardInto(container, doc, state, opts, onRefresh) {
  const card = TUTORIAL_CARDS[state.index];
  const root = createEl(doc, 'section', {
    class: 'panel tut-card',
    'data-card-id': card.id,
    'data-tone': card.tone || 'blue',
    'aria-label': `Tutorial step ${state.index + 1} of ${TUTORIAL_CARDS.length}`,
  });
  const head = createEl(doc, 'div', { class: 'tut-header' });
  head.appendChild(createEl(doc, 'span', { class: 'label tut-progress' }, `${state.index + 1} of ${TUTORIAL_CARDS.length}`));

  const nodes = [head];
  if (card.demo !== 'welcome') {
    nodes.push(createEl(doc, 'h1', { class: 'tut-title' }, card.title));
    if (card.summary && card.demo !== 'privacy') {
      const sum = createEl(doc, 'p', { class: 'tut-summary' });
      sum.innerHTML = card.summary;
      nodes.push(sum);
    }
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

const TUT_ARROW_STROKE = 'fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"';
const TUT_ARROW_BACK = `<svg class="ico" width="14" height="14" viewBox="1 1 14 14" aria-hidden="true" focusable="false"><path d="M14.5 8H2M7.5 2.5 2 8l5.5 5.5" ${TUT_ARROW_STROKE}/></svg>`;
const TUT_ARROW_NEXT = `<svg class="ico" width="14" height="14" viewBox="1 1 14 14" aria-hidden="true" focusable="false"><path d="M1.5 8H14M8.5 2.5 14 8l-5.5 5.5" ${TUT_ARROW_STROKE}/></svg>`;

// Build an arrow-labeled span with separate icon and text elements so textContent remains exact.
function buildArrowLabel(doc, text, dir) {
  const lbl = createEl(doc, 'span', { class: 'lbl' });
  const ico = createEl(doc, 'span', { class: 'tut-ico', 'aria-hidden': 'true' });
  ico.innerHTML = dir === 'back' ? TUT_ARROW_BACK : TUT_ARROW_NEXT;
  const txt = createEl(doc, 'span', {}, text);
  if (dir === 'back') lbl.append(ico, txt);
  else lbl.append(txt, ico);
  return lbl;
}

// Build the Back / Next / Done navigation footer with matching arrow icons (no Skip button).
function buildNavFooter(doc, state, renderCurrent, onComplete) {
  const foot = createEl(doc, 'div', { class: 'navrow tut-footer' });
  const backBtn = createEl(doc, 'button', {
    type: 'button', class: 'tut-back-btn', style: 'min-width:44px;min-height:44px;',
  });
  backBtn.appendChild(buildArrowLabel(doc, 'Back', 'back'));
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
  });
  nextBtn.appendChild(buildArrowLabel(doc, isLast ? 'Done' : 'Next', 'next'));
  nextBtn.addEventListener('click', () => {
    if (isLast) {
      if (typeof onComplete === 'function') onComplete();
    } else {
      state.index += 1;
      renderCurrent();
    }
  });
  foot.append(backBtn, nextBtn);
  return foot;
}
