/**
 * Sofos exhibit renderer for real-text terminal/log/config/table snippets,
 * responsive semantic HTML/CSS dashboards, and auto-fitting SVG topology diagrams.
 * Provides non-selectable line numbers, horizontal scroll shadows without page overflow at 360px,
 * tap-line highlight, deduplicated ARIA labeling, and a mobile-friendly zoomable Expand dialog.
 */

import { renderPictureSvg } from './pictures.mjs';
import { createEl } from './pbq.mjs';
import { state, subscribe } from './app-state.mjs';

const TEXT_KINDS = new Set(['terminal', 'log', 'config', 'table']);
const KIND_LABELS = {
  terminal: 'Terminal',
  log: 'Log',
  config: 'Config',
  table: 'Table',
  topology: 'Topology',
  dashboard: 'Dashboard',
  diagram: 'Diagram',
};

// Move roving tabindex and keyboard focus to the target exhibit line index.
function activateExhibitLine(rows, activeState, nextIdx, shouldFocus = true) {
  if (!rows.length) return;
  const bounded = Math.max(0, Math.min(rows.length - 1, nextIdx));
  if (rows[activeState.index]) {
    rows[activeState.index].setAttribute('tabindex', '-1');
  }
  activeState.index = bounded;
  rows[bounded].setAttribute('tabindex', '0');
  if (shouldFocus && typeof rows[bounded].focus === 'function') {
    rows[bounded].focus();
  }
}

// Build a bordered <pre> block with non-selectable line numbers, tap highlight, and roving tabindex.
function buildTextPre(doc, text) {
  const pre = createEl(doc, 'pre', { class: 'exhibit-pre' });
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const rows = [];
  const activeState = { index: 0 };
  for (let i = 0; i < lines.length; i += 1) {
    const attrs = {
      class: 'exhibit-line',
      'data-line': i + 1,
      role: 'button',
      tabindex: i === 0 ? '0' : '-1',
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
      activateExhibitLine(rows, activeState, i, false);
      const next = !row.classList.toggle('is-highlighted');
      row.setAttribute('aria-pressed', String(!next));
    };
    row.addEventListener('click', toggle);
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        activateExhibitLine(rows, activeState, i + 1, true);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        activateExhibitLine(rows, activeState, i - 1, true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        activateExhibitLine(rows, activeState, 0, true);
      } else if (e.key === 'End') {
        e.preventDefault();
        activateExhibitLine(rows, activeState, rows.length - 1, true);
      }
    });
    row.append(ln, code);
    rows.push(row);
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

// Disconnect any tracked ResizeObserver instances inside a root container.
export function disconnectExhibitObservers(root) {
  if (!root) return;
  const targets = [];
  if (root._sofosResizeObserver) targets.push(root);
  if (typeof root.querySelectorAll === 'function') {
    for (const node of root.querySelectorAll('.exhibit-scroll')) {
      if (node._sofosResizeObserver) targets.push(node);
    }
  }
  for (const el of targets) {
    try {
      el._sofosResizeObserver.disconnect();
    } catch {
      // Ignore observer disconnect errors on detached nodes.
    }
    delete el._sofosResizeObserver;
  }
}

// Schedule scroll-shadow sync once mounted in DOM and observe container resizes.
function observeScrollShadows(scrollEl) {
  const run = () => {
    if (scrollEl.isConnected === false && scrollEl._sofosResizeObserver) {
      scrollEl._sofosResizeObserver.disconnect();
      delete scrollEl._sofosResizeObserver;
      return;
    }
    syncScrollShadows(scrollEl);
  };
  run();
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(run);
  }
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(run);
    ro.observe(scrollEl);
    scrollEl._sofosResizeObserver = ro;
  }
}

// Build a single semantic HTML panel card supporting all canonical & production panel schemas.
function buildDashboardPanel(doc, panel) {
  const titleText = String(panel.title || panel.label || 'Panel').trim();
  const hasSecondaryLabel = Boolean(panel.title && panel.label && String(panel.label).trim() !== titleText);
  const hasVal = panel.value !== undefined && panel.value !== null && String(panel.value).trim() !== '';
  const hasBody = Boolean(panel.body && String(panel.body).trim());
  const hasDetail = Boolean(panel.detail && String(panel.detail).trim());
  const hasItems = Array.isArray(panel.items) && panel.items.length > 0;
  const hasSubMetrics = Array.isArray(panel.metrics) && panel.metrics.length > 0;
  const hasStatus = Boolean(panel.status && String(panel.status).trim());
  const isBannerOnly = !hasSecondaryLabel && !hasVal && !hasBody && !hasDetail && !hasItems && !hasSubMetrics && !hasStatus;

  const card = createEl(doc, 'section', {
    class: isBannerOnly ? 'exhibit-panel-card exhibit-panel-card--banner' : 'exhibit-panel-card',
  });
  const head = createEl(doc, 'div', { class: 'exhibit-panel-head' });
  head.appendChild(createEl(doc, 'div', { class: 'exhibit-panel-title' }, titleText));
  if (hasStatus) {
    head.appendChild(createEl(doc, 'span', { class: 'exhibit-panel-status' }, String(panel.status).trim()));
  }
  card.appendChild(head);

  if (hasVal) {
    card.appendChild(createEl(doc, 'div', { class: 'exhibit-panel-val' }, String(panel.value).trim()));
  }
  if (hasSecondaryLabel) {
    card.appendChild(createEl(doc, 'p', { class: 'exhibit-panel-text' }, String(panel.label).trim()));
  }
  if (hasBody) {
    card.appendChild(createEl(doc, 'p', { class: 'exhibit-panel-text' }, String(panel.body).trim()));
  }
  if (hasDetail) {
    card.appendChild(createEl(doc, 'p', { class: 'exhibit-panel-text' }, String(panel.detail).trim()));
  }
  if (hasItems) {
    const ul = createEl(doc, 'ul', { class: 'exhibit-panel-list' });
    for (const entry of panel.items) {
      if (entry === null || entry === undefined) continue;
      ul.appendChild(createEl(doc, 'li', {}, String(entry)));
    }
    card.appendChild(ul);
  }
  if (hasSubMetrics) {
    const dl = createEl(doc, 'dl', { class: 'exhibit-submetrics' });
    for (const sm of panel.metrics) {
      if (!sm || typeof sm !== 'object') continue;
      const row = createEl(doc, 'div', { class: 'exhibit-submetric' });
      row.appendChild(createEl(doc, 'dt', {}, String(sm.label || '')));
      row.appendChild(createEl(doc, 'dd', {}, String(sm.value ?? '')));
      dl.appendChild(row);
    }
    card.appendChild(dl);
  }
  return card;
}

// Build a responsive, accessible semantic HTML/CSS dashboard grid for kind="dashboard" exhibits.
function buildDashboardDom(doc, scene) {
  const safe = scene && typeof scene === 'object' ? scene : {};
  const wrap = createEl(doc, 'div', { class: 'exhibit-dash' });
  if (safe.title) {
    wrap.appendChild(createEl(doc, 'div', { class: 'exhibit-dash-title' }, String(safe.title).trim()));
  }

  const metricItems = [
    ...(Array.isArray(safe.metrics) ? safe.metrics : []),
    ...(Array.isArray(safe.tiles) ? safe.tiles : []),
  ].filter((m) => m && typeof m === 'object');
  if (metricItems.length > 0) {
    const dl = createEl(doc, 'dl', { class: 'exhibit-dash-metrics' });
    for (const m of metricItems) {
      const item = createEl(doc, 'div', { class: 'exhibit-metric-card' });
      item.appendChild(createEl(doc, 'dt', { class: 'exhibit-metric-label' }, String(m.label || '')));
      item.appendChild(createEl(doc, 'dd', { class: 'exhibit-metric-val' }, String(m.value ?? '')));
      if (m.detail) {
        item.appendChild(createEl(doc, 'dd', { class: 'exhibit-metric-detail' }, String(m.detail).trim()));
      }
      dl.appendChild(item);
    }
    wrap.appendChild(dl);
  }

  const panels = (Array.isArray(safe.panels) ? safe.panels : []).filter((p) => p && typeof p === 'object');
  if (panels.length > 0) {
    const grid = createEl(doc, 'div', { class: 'exhibit-dash-panels' });
    for (const p of panels) {
      grid.appendChild(buildDashboardPanel(doc, p));
    }
    wrap.appendChild(grid);
  }

  if (safe.caption) {
    wrap.appendChild(createEl(doc, 'p', { class: 'exhibit-dash-caption' }, String(safe.caption).trim()));
  }
  return wrap;
}

// Check whether a scene exhibit should render as a responsive HTML dashboard instead of fixed SVG.
function isHtmlDashboard(exhibit) {
  const sc = exhibit.scene && typeof exhibit.scene === 'object' ? exhibit.scene : {};
  return exhibit.kind === 'dashboard' && !(Array.isArray(sc.nodes) && sc.nodes.length > 0);
}

// Build the inner exhibit body for text, HTML dashboard, or SVG topology exhibits.
function buildExhibitBody(doc, exhibit, bodyOpts = {}) {
  if (TEXT_KINDS.has(exhibit.kind)) {
    const wrap = createEl(doc, 'div', {
      class: 'exhibit-scroll',
      style: 'max-width:100%;overflow-x:auto;',
    });
    wrap.appendChild(buildTextPre(doc, exhibit.text));
    wrap.addEventListener('scroll', () => syncScrollShadows(wrap));
    observeScrollShadows(wrap);
    return wrap;
  }
  if (isHtmlDashboard(exhibit)) {
    return buildDashboardDom(doc, exhibit.scene || {});
  }
  const wrapAttrs = bodyOpts.inDialog
    ? { class: 'exhibit-svg-wrap', tabindex: '0', role: 'region', 'aria-label': 'Zoomable diagram viewport' }
    : { class: 'exhibit-svg-wrap' };
  const wrap = createEl(doc, 'div', wrapAttrs);
  // Inline inside <figure aria-label>, mark SVG decorative; inside Expand dialog, expose role="img".
  const svg = renderPictureSvg(exhibit.scene || {}, { alt: exhibit.alt, decorative: !bodyOpts.inDialog });
  if (typeof svg === 'string') {
    wrap.innerHTML = svg;
  } else if (svg) {
    wrap.appendChild(svg);
  }
  if (!bodyOpts.inDialog && (exhibit.kind === 'topology' || exhibit.kind === 'diagram')) {
    wrap.appendChild(createEl(doc, 'div', { class: 'exhibit-zoom-hint', 'aria-hidden': 'true' }, 'Tap Expand to zoom & pan'));
  }
  return wrap;
}

// Apply a zoom scale factor to an expanded topology SVG inside the Expand dialog.
function applyDialogZoom(bodyWrap, zoom) {
  const svg = bodyWrap.querySelector?.('svg.sofos-picture-svg');
  if (!svg) return;
  const vb = String(svg.getAttribute('viewBox') || '').trim().split(/\s+/).map(Number);
  const baseW = vb.length === 4 && Number.isFinite(vb[2]) && vb[2] > 0 ? vb[2] : 640;
  if (zoom <= 1) {
    svg.style.width = '';
    svg.style.minWidth = '';
    svg.style.maxWidth = '100%';
  } else {
    const targetW = Math.round(baseW * zoom);
    svg.style.maxWidth = 'none';
    svg.style.minWidth = `${targetW}px`;
    svg.style.width = `${targetW}px`;
  }
}

// Open a modal <dialog> displaying an expanded (and zoomable for topologies) view of the exhibit.
function openExpandDialog(doc, figure, exhibit, triggerBtn) {
  const isTopo = !TEXT_KINDS.has(exhibit.kind) && !isHtmlDashboard(exhibit);
  const dialog = createEl(doc, 'dialog', {
    class: isTopo ? 'exhibit-dialog exhibit-dialog--scene' : 'exhibit-dialog',
    'aria-label': `Expanded ${KIND_LABELS[exhibit.kind] || 'exhibit'}`,
  });
  const bar = createEl(doc, 'div', { class: 'exhibit-dialog-bar' });
  const title = createEl(doc, 'span', { class: 'exhibit-dialog-title' }, KIND_LABELS[exhibit.kind] || 'Exhibit');
  const controls = createEl(doc, 'div', { class: 'exhibit-dialog-controls' });
  const body = buildExhibitBody(doc, exhibit, { inDialog: true });

  if (isTopo) {
    const zoomGroup = createEl(doc, 'div', { class: 'exhibit-zoom-group', role: 'group', 'aria-label': 'Diagram zoom' });
    const levels = [
      { label: 'Fit', value: 1 },
      { label: '1.25×', value: 1.25 },
      { label: '1.75×', value: 1.75 },
    ];
    const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 640;
    let activeZoom = isNarrow ? 1.25 : 1;
    const zoomBtns = [];
    const syncZoom = (nextVal) => {
      activeZoom = nextVal;
      applyDialogZoom(body, activeZoom);
      for (const item of zoomBtns) {
        const pressed = item.value === activeZoom;
        item.btn.setAttribute('aria-pressed', String(pressed));
        item.btn.classList.toggle('active', pressed);
      }
    };
    for (const lv of levels) {
      const zb = createEl(doc, 'button', {
        type: 'button',
        class: 'exhibit-zoom-btn',
        'aria-pressed': 'false',
        style: 'min-width:44px;min-height:44px;',
      }, lv.label);
      zb.addEventListener('click', () => syncZoom(lv.value));
      zoomBtns.push({ btn: zb, value: lv.value });
      zoomGroup.appendChild(zb);
    }
    controls.appendChild(zoomGroup);
    syncZoom(activeZoom);
  }

  const closeBtn = createEl(doc, 'button', {
    type: 'button',
    class: 'exhibit-close-btn',
    'aria-label': 'Close expanded exhibit',
    style: 'min-width:44px;min-height:44px;',
  }, 'Close');
  const openScreen = state.screen;
  let closed = false;
  let unsubRoute = null;
  const onRouteEvent = () => closeDialog(false);
  // Close and remove the expanded exhibit dialog, clean up listeners/observers, and optionally restore focus.
  const closeDialog = (restoreFocus = true) => {
    if (closed) return;
    closed = true;
    if (typeof unsubRoute === 'function') {
      unsubRoute();
      unsubRoute = null;
    }
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('hashchange', onRouteEvent);
      window.removeEventListener('popstate', onRouteEvent);
    }
    disconnectExhibitObservers(dialog);
    if (typeof dialog.close === 'function' && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
    }
    dialog.remove();
    if (restoreFocus && triggerBtn && typeof triggerBtn.focus === 'function') {
      triggerBtn.focus();
    }
  };
  unsubRoute = subscribe((nextState) => {
    if (nextState.screen !== openScreen) {
      closeDialog(false);
    }
  });
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('hashchange', onRouteEvent);
    window.addEventListener('popstate', onRouteEvent);
  }
  closeBtn.addEventListener('click', () => closeDialog(true));
  dialog.addEventListener('cancel', () => closeDialog(true));
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) {
      closeDialog(true);
    }
  });
  controls.appendChild(closeBtn);
  bar.append(title, controls);
  dialog.append(bar, body);
  (doc.body || figure).appendChild(dialog);
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', '');
  }
  return dialog;
}

// Close and remove any open .exhibit-dialog elements in the given document.
export function closeExhibitDialogs(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || typeof doc.querySelectorAll !== 'function') return;
  for (const dlg of doc.querySelectorAll('dialog.exhibit-dialog')) {
    disconnectExhibitObservers(dlg);
    if (typeof dlg.close === 'function' && dlg.open) {
      dlg.close();
    } else {
      dlg.removeAttribute('open');
    }
    dlg.remove();
  }
}

// Render a text, dashboard, or topology exhibit into container and return the created <figure>.
export function renderExhibit(container, exhibit, opts = {}) {
  if (!container || !exhibit) {
    throw new Error('renderExhibit requires container and exhibit');
  }
  disconnectExhibitObservers(container);
  const doc = container.ownerDocument;
  const isText = TEXT_KINDS.has(exhibit.kind);
  const isDash = isHtmlDashboard(exhibit);
  const alt = exhibit.alt || `${KIND_LABELS[exhibit.kind] || 'Exhibit'} content`;
  const kindClass = isText ? 'text' : isDash ? 'dashboard-html' : 'scene';
  const fig = createEl(doc, 'figure', {
    class: `exhibit exhibit--${kindClass} exhibit--${exhibit.kind || 'unknown'}`,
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
    expandBtn.addEventListener('click', () => openExpandDialog(doc, fig, exhibit, expandBtn));
    header.appendChild(expandBtn);
  }
  const body = buildExhibitBody(doc, exhibit);
  fig.append(header, body);
  container.innerHTML = '';
  container.appendChild(fig);
  return fig;
}
