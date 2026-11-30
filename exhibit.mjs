/**
 * Sofos exhibit renderer for real-text terminal/log/config/table snippets and SVG diagrams.
 * Provides non-selectable line numbers, horizontal scroll shadows without page overflow at 360px,
 * tap-line highlight, accessible alt captions, and a full-size Expand dialog.
 */

import { renderPictureSvg } from './pictures.mjs';
import { createEl } from './pbq.mjs';

const TEXT_KINDS = new Set(['terminal', 'log', 'config', 'table']);
const KIND_LABELS = {
  terminal: 'Terminal',
  log: 'Log',
  config: 'Config',
  table: 'Table',
  topology: 'Topology',
  dashboard: 'Dashboard',
};

// Build a bordered <pre> block with non-selectable line numbers and tap-line highlight.
function buildTextPre(doc, text) {
  const pre = createEl(doc, 'pre', { class: 'exhibit-pre', tabindex: '0' });
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const attrs = {
      class: 'exhibit-line',
      'data-line': i + 1,
      role: 'button',
      tabindex: '0',
      'aria-pressed': 'false',
    };
    if (!lines[i].trim()) {
      attrs['aria-label'] = `Line ${i + 1}: blank`;
    }
    const row = createEl(doc, 'span', attrs);
    const ln = createEl(doc, 'span', {
      class: 'exhibit-ln',
      'aria-hidden': 'true',
      style: 'user-select:none;-webkit-user-select:none;',
    }, String(i + 1));
    const code = createEl(doc, 'span', { class: 'exhibit-code' }, lines[i]);
    // Toggle tap-line highlight state and aria-pressed attribute.
    const toggle = () => {
      const next = !row.classList.toggle('is-highlighted');
      row.setAttribute('aria-pressed', String(!next));
    };
    row.addEventListener('click', toggle);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      }
    });
    row.append(ln, code);
    pre.appendChild(row);
  }
  return pre;
}

// Update horizontal scroll shadow indicator classes on the exhibit scroll container.
function syncScrollShadows(scrollEl) {
  const maxScroll = Math.max(0, (scrollEl.scrollWidth || 0) - (scrollEl.clientWidth || 0));
  const left = scrollEl.scrollLeft || 0;
  scrollEl.classList.toggle('has-scroll-left', left > 2);
  scrollEl.classList.toggle('has-scroll-right', maxScroll - left > 2);
}

// Build the inner exhibit body for either a text exhibit or an SVG scene exhibit.
function buildExhibitBody(doc, exhibit) {
  if (TEXT_KINDS.has(exhibit.kind)) {
    const wrap = createEl(doc, 'div', {
      class: 'exhibit-scroll',
      style: 'max-width:100%;overflow-x:auto;',
    });
    wrap.appendChild(buildTextPre(doc, exhibit.text));
    wrap.addEventListener('scroll', () => syncScrollShadows(wrap));
    syncScrollShadows(wrap);
    return wrap;
  }
  const wrap = createEl(doc, 'div', { class: 'exhibit-svg-wrap' });
  const svg = renderPictureSvg(exhibit.scene || {}, { alt: exhibit.alt });
  if (typeof svg === 'string') {
    wrap.innerHTML = svg;
  } else if (svg) {
    wrap.appendChild(svg);
  }
  return wrap;
}

// Open a modal <dialog> displaying an expanded view of the exhibit with a 44x44px Close button.
function openExpandDialog(doc, figure, exhibit) {
  const dialog = createEl(doc, 'dialog', {
    class: 'exhibit-dialog',
    'aria-label': `Expanded ${KIND_LABELS[exhibit.kind] || 'exhibit'}`,
  });
  const bar = createEl(doc, 'div', { class: 'exhibit-dialog-bar' });
  const title = createEl(doc, 'span', { class: 'exhibit-dialog-title' }, KIND_LABELS[exhibit.kind] || 'Exhibit');
  const closeBtn = createEl(doc, 'button', {
    type: 'button',
    class: 'exhibit-close-btn',
    'aria-label': 'Close expanded exhibit',
    style: 'min-width:44px;min-height:44px;',
  }, 'Close');
  // Close and remove the expanded exhibit dialog.
  const closeDialog = () => {
    if (typeof dialog.close === 'function' && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
    }
    dialog.remove();
  };
  closeBtn.addEventListener('click', closeDialog);
  dialog.addEventListener('cancel', closeDialog);
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) {
      closeDialog();
    }
  });
  bar.append(title, closeBtn);
  dialog.append(bar, buildExhibitBody(doc, exhibit));
  (doc.body || figure).appendChild(dialog);
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
  return dialog;
}

// Render a text or drawn exhibit into container and return the created <figure> element.
export function renderExhibit(container, exhibit, opts = {}) {
  if (!container || !exhibit) {
    throw new Error('renderExhibit requires container and exhibit');
  }
  const doc = container.ownerDocument;
  const isText = TEXT_KINDS.has(exhibit.kind);
  const alt = exhibit.alt || `${KIND_LABELS[exhibit.kind] || 'Exhibit'} content`;
  const fig = createEl(doc, 'figure', {
    class: `exhibit exhibit--${isText ? 'text' : 'scene'} exhibit--${exhibit.kind || 'unknown'}`,
    'aria-label': alt,
  });
  const header = createEl(doc, 'div', { class: 'exhibit-header' });
  header.appendChild(createEl(doc, 'span', { class: 'exhibit-kind-badge' }, KIND_LABELS[exhibit.kind] || 'Exhibit'));
  if (opts.expandable !== false) {
    const expandBtn = createEl(doc, 'button', {
      type: 'button',
      class: 'exhibit-expand-btn',
      'aria-label': 'Expand exhibit',
      style: 'min-width:44px;min-height:44px;',
    }, 'Expand');
    expandBtn.addEventListener('click', () => openExpandDialog(doc, fig, exhibit));
    header.appendChild(expandBtn);
  }
  const body = buildExhibitBody(doc, exhibit);
  const caption = createEl(doc, 'figcaption', { class: 'exhibit-alt sr-only' }, alt);
  fig.append(header, body, caption);
  container.innerHTML = '';
  container.appendChild(fig);
  return fig;
}
