/**
 * Keyboard shortcut controller for Sofos study, exam, and adaptive screens.
 * Supports 1-6 option selection/toggling (choose-n toggles without auto-submit
 * on first key, requiring explicit Submit or Enter), Hint (H), Flag (F), and
 * Next (N / ArrowRight). Ignores keys when typing inside form inputs.
 */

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

/**
 * Install keyboard shortcuts on document for the active question container.
 * Returns a cleanup function that removes the listener.
 * @param {HTMLElement|null} container Question host element.
 * @param {object} opts Handler callbacks: { format, isAnswered, onSelectOption, onToggleOption, onSubmit, onHint, onFlag, onNext }.
 * @returns {function(): void} Cleanup function.
 */
export function installStudyKeys(container, opts = {}) {
  const targetDoc = container?.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!targetDoc) {
    return () => {};
  }

  // Dispatch keyboard events to the configured study handlers.
  function onKeyDown(evt) {
    if (evt.metaKey || evt.ctrlKey || evt.altKey) {
      return;
    }
    if (isTypingTarget(evt.target)) {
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
  return () => targetDoc.removeEventListener('keydown', onKeyDown);
}
