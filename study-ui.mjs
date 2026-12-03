/**
 * Keyboard shortcut and option-strikethrough controller for Sofos study screens.
 * Supports 1-6 option selection/toggling (choose-n toggles without auto-submit
 * on first key, requiring explicit Submit or Enter), Hint (H), Flag (F),
 * Next (N / ArrowRight), and right-click / button distractor strikethrough.
 */

let lastQuizStrikeKey = null;
const quizStruckSet = new Set();

/** Clear in-memory Quiz option strikethrough state (run-scoped). */
export function clearQuizStrikethrough() {
  lastQuizStrikeKey = null;
  quizStruckSet.clear();
}

// Return true when the active DOM element is an editable text input control.
function isTypingTarget(el) {
  if (!el || !el.tagName) {
    return false;
  }
  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return Boolean(el.isContentEditable);
}

// Handle numeric 1-6 option keys for single and choose-n questions.
function handleNumberKey(digit, opts) {
  const index = digit - 1;
  if (opts.format === 'choose-n') {
    if (typeof opts.onToggleOption === 'function') {
      opts.onToggleOption(index);
    }
    return;
  }
  if (typeof opts.onSelectOption === 'function') {
    opts.onSelectOption(index);
  }
}

// Wrap an option button in `.option-row` with its 32px strike button (or hidden spacer when inactive).
function createOptionStrikeRow(doc, parent, btn, letter, isInactive) {
  const row = doc.createElement('div');
  row.className = isInactive ? 'option-row is-answered' : 'option-row';
  parent.insertBefore(row, btn);
  row.appendChild(btn);
  const strikeBtn = doc.createElement('button');
  strikeBtn.type = 'button';
  strikeBtn.className = 'option-strike-btn';
  strikeBtn.textContent = '✕';
  if (isInactive) {
    strikeBtn.disabled = true;
    strikeBtn.tabIndex = -1;
    strikeBtn.setAttribute('aria-hidden', 'true');
  } else {
    strikeBtn.title = `Cross out option ${letter} (or right-click)`;
    strikeBtn.setAttribute('aria-label', `Cross out option ${letter}`);
  }
  row.appendChild(strikeBtn);
  return strikeBtn;
}

/**
 * Attach right-click (`contextmenu`) and compact accessible strike buttons
 * (`.option-strike-btn`) to MC option buttons inside `container`.
 * Run-scoped and cleared automatically when moving to the next question or answered state.
 * @param {HTMLElement|null} container Question host element.
 * @param {object} opts Optional `{ isAnswered, questionKey }`.
 * @returns {function(): void} Cleanup function.
 */
export function installOptionStrikethrough(container, opts = {}) {
  if (!container || typeof container.querySelectorAll !== 'function') return () => {};
  const doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc || typeof doc.createElement !== 'function') return () => {};
  const answered = typeof opts.isAnswered === 'function' && opts.isAnswered();
  if (answered) clearQuizStrikethrough();
  const stemText = container.querySelector?.('.sofos-stem')?.textContent?.trim() || '';
  const questionKey = String(opts.questionKey || stemText || '');
  if (!answered && questionKey && questionKey !== lastQuizStrikeKey) {
    quizStruckSet.clear();
    lastQuizStrikeKey = questionKey;
  }
  const cleanups = [];
  Array.from(container.querySelectorAll('.sofos-option-btn')).forEach((btn, idx) => {
    const parent = btn?.parentElement;
    if (!btn || !parent || parent.classList?.contains('option-row')) return;
    const isInactive = answered || btn.disabled || btn.classList?.contains('eliminated');
    const optKey = btn.dataset?.canonicalId || btn.querySelector?.('.answer-text, .sofos-opt-text')?.textContent?.trim() || String(idx);
    const letter = btn.querySelector?.('.letter, .sofos-opt-num')?.textContent?.trim() || String.fromCharCode(65 + idx);
    const strikeBtn = createOptionStrikeRow(doc, parent, btn, letter, isInactive);
    if (isInactive) return;

    // Sync `.is-struck` styling and aria-pressed state for this option.
    const syncStrike = () => {
      const struck = quizStruckSet.has(optKey);
      btn.classList.toggle('is-struck', struck);
      strikeBtn.classList.toggle('is-active', struck);
      strikeBtn.setAttribute('aria-pressed', String(struck));
    };

    // Toggle distractor strikethrough without selecting or submitting the option.
    const onToggleStrike = (evt) => {
      evt?.preventDefault?.();
      evt?.stopPropagation?.();
      if ((typeof opts.isAnswered === 'function' && opts.isAnswered()) || btn.disabled) {
        return;
      }
      if (quizStruckSet.has(optKey)) {
        quizStruckSet.delete(optKey);
      } else {
        quizStruckSet.add(optKey);
      }
      syncStrike();
    };

    syncStrike();
    btn.addEventListener('contextmenu', onToggleStrike);
    strikeBtn.addEventListener('click', onToggleStrike);

    cleanups.push(() => {
      btn.removeEventListener('contextmenu', onToggleStrike);
      strikeBtn.removeEventListener('click', onToggleStrike);
    });
  });

  return () => {
    for (const fn of cleanups) {
      fn();
    }
  };
}

/**
 * Install keyboard shortcuts and MC option strikethrough on document for the active
 * question container. Returns a cleanup function that removes all listeners.
 * @param {HTMLElement|null} container Question host element.
 * @param {object} opts Handler callbacks: { format, isAnswered, onSelectOption, onToggleOption, onSubmit, onHint, onFlag, onNext }.
 * @returns {function(): void} Cleanup function.
 */
export function installStudyKeys(container, opts = {}) {
  const targetDoc = container?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!targetDoc) return () => {};
  const cleanupStrike = opts.enableStrikethrough === false ? () => {} : installOptionStrikethrough(container, opts);

  // Dispatch keyboard events to the configured study handlers.
  function onKeyDown(evt) {
    if (evt.metaKey || evt.ctrlKey || evt.altKey) {
      return;
    }
    if (isTypingTarget(evt.target)) {
      return;
    }
    if (targetDoc.querySelector?.('dialog[open]')) {
      return;
    }
    const key = evt.key;
    if (key >= '1' && key <= '6') {
      if (typeof opts.isAnswered === 'function' && opts.isAnswered()) {
        return;
      }
      evt.preventDefault();
      handleNumberKey(Number(key), opts);
      return;
    }
    if (key === 'Enter' && typeof opts.onSubmit === 'function') {
      const targetTag = evt.target?.tagName?.toUpperCase();
      if (targetTag === 'BUTTON' || targetTag === 'A' || evt.target?.getAttribute?.('role') === 'button') {
        return;
      }
      if (typeof opts.isAnswered === 'function' && opts.isAnswered()) {
        return;
      }
      if (typeof opts.hasSelection === 'function') {
        if (!opts.hasSelection()) {
          return;
        }
      } else if (container && typeof container.querySelector === 'function'
        && (opts.format === 'single' || opts.format === 'choose-n' || !opts.format)) {
        const picked = container.querySelector('.picked')
          || container.querySelector('.selected')
          || container.querySelector('[aria-pressed="true"]');
        if (!picked) {
          return;
        }
      }
      evt.preventDefault();
      opts.onSubmit();
      return;
    }
    const lower = key.toLowerCase();
    if (lower === 'h' && typeof opts.onHint === 'function') {
      evt.preventDefault();
      opts.onHint();
    } else if (lower === 'f' && typeof opts.onFlag === 'function') {
      evt.preventDefault();
      opts.onFlag();
    } else if ((lower === 'n' || key === 'ArrowRight') && typeof opts.onNext === 'function') {
      if (typeof opts.isAnswered !== 'function' || opts.isAnswered()) {
        evt.preventDefault();
        opts.onNext();
      }
    }
  }

  targetDoc.addEventListener('keydown', onKeyDown);
  return () => {
    targetDoc.removeEventListener('keydown', onKeyDown);
    cleanupStrike();
  };
}
