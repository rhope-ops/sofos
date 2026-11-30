/**
 * Sofos SVG renderer for network topology and dashboard exhibit scenes.
 * Produces theme-aware, high-contrast vector diagrams using CSS custom properties
 * for both canonical item_lint.py scenes and legacy pilot links/tiles scenes.
 */

const DEFAULT_VB = { x: 0, y: 0, w: 480, h: 280 };

// Escape XML special characters so scene text never injects raw SVG markup.
function escXml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Parse a scene viewBox from string, array, or object into { x, y, w, h }.
export function parseViewBox(vb) {
  if (vb === undefined || vb === null) {
    return { ...DEFAULT_VB };
  }
  if (typeof vb === 'string') {
    const parts = vb.trim().split(/\s+/).map(Number);
    if (parts.length === 4 && parts.every((n) => Number.isFinite(n)) && parts[2] > 0 && parts[3] > 0) {
      return { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
    }
    return null;
  }
  if (Array.isArray(vb) && (vb.length === 2 || vb.length === 4) && vb.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    const [x, y, w, h] = vb.length === 2 ? [0, 0, vb[0], vb[1]] : vb;
    return w > 0 && h > 0 ? { x, y, w, h } : null;
  }
  if (typeof vb === 'object') {
    const w = vb.w ?? vb.width;
    const h = vb.h ?? vb.height;
    if (typeof w === 'number' && typeof h === 'number' && w > 0 && h > 0) {
      return { x: Number(vb.x || 0), y: Number(vb.y || 0), w, h };
    }
  }
  return null;
}

// Assign deterministic grid coordinates to legacy nodes that omit x and y.
function layoutNodes(rawNodes, vb, hasTitle) {
  const nodes = Array.isArray(rawNodes) ? rawNodes : [];
  const needsLayout = nodes.some((n) => typeof n.x !== 'number' || typeof n.y !== 'number');
  if (!needsLayout) {
    return nodes.map((n) => ({ ...n }));
  }
  const cols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(nodes.length))));
  const rows = Math.max(1, Math.ceil(nodes.length / cols));
  const topPad = hasTitle ? 56 : 36;
  const xStep = vb.w / (cols + 1);
  const yStep = (vb.h - topPad - 20) / Math.max(1, rows);
  return nodes.map((n, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    return {
      ...n,
      x: typeof n.x === 'number' ? n.x : Math.round(vb.x + xStep * (col + 1)),
      y: typeof n.y === 'number' ? n.y : Math.round(vb.y + topPad + yStep * row + yStep * 0.45),
    };
  });
}

// Map node type to a concise visual glyph badge for high-contrast identification.
function nodeGlyph(type) {
  const map = {
    firewall: 'FW', waf: 'WAF', router: 'RTR', switch: 'SW', server: 'SRV',
    cloud: 'CLD', sensor: 'IDS', ids: 'IDS', ips: 'IPS', siem: 'SIEM',
    db: 'DB', database: 'DB', vpn: 'VPN', proxy: 'PRX', gateway: 'GW',
    attacker: 'ATK', user: 'USR', client: 'PC', clients: 'PC', workstation: 'PC',
    endpoint: 'EP', storage: 'STG', host: 'HST', service: 'SVC', appliance: 'APP',
  };
  return map[String(type || '').toLowerCase()] || 'ND';
}

// Render optional zone boxes behind topology nodes and edges.
function renderZones(zones) {
  if (!Array.isArray(zones) || zones.length === 0) {
    return '';
  }
  return zones.map((z) => {
    const x = Number(z.x || 0);
    const y = Number(z.y || 0);
    const w = Number(z.w ?? z.width ?? 140);
    const h = Number(z.h ?? z.height ?? 100);
    const label = escXml(z.label || z.title || '');
    return [
      `<g class="pic-zone">`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="var(--paper, #edf1f5)" fill-opacity="0.55" stroke="var(--line, #9fb1c6)" stroke-dasharray="5 3" stroke-width="1.5"/>`,
      label ? `<text x="${x + 8}" y="${y + 16}" font-size="11" font-weight="600" fill="var(--muted, #4a5a70)">${label}</text>` : '',
      `</g>`,
    ].join('');
  }).join('');
}

// Determine SVG stroke attributes for an edge style or legacy link status.
function edgeStyleAttrs(edge) {
  const style = edge.style || (edge.status === 'down' ? 'alert' : 'solid');
  if (style === 'dashed') {
    return 'stroke="var(--accent, #00539f)" stroke-dasharray="6 4" stroke-width="2"';
  }
  if (style === 'dotted') {
    return 'stroke="var(--muted, #4a5a70)" stroke-dasharray="2 3" stroke-width="2"';
  }
  if (style === 'alert') {
    return 'stroke="var(--bad, #b42318)" stroke-dasharray="4 3" stroke-width="2.2"';
  }
  if (style === 'encrypted') {
    return 'stroke="var(--good, #157347)" stroke-width="2.4"';
  }
  return 'stroke="var(--line, #6b7c93)" stroke-width="2"';
}

// Render topology edges (and legacy pilot links) connecting positioned nodes.
function renderEdges(edges, nodeById) {
  if (!Array.isArray(edges) || edges.length === 0) {
    return '';
  }
  return edges.map((ed) => {
    const a = nodeById.get(ed.from);
    const b = nodeById.get(ed.to);
    if (!a || !b) {
      return '';
    }
    const mx = Math.round((a.x + b.x) / 2);
    const my = Math.round((a.y + b.y) / 2);
    const lbl = ed.label || (ed.status ? ed.status : '');
    const lblSvg = lbl
      ? `<rect x="${mx - 28}" y="${my - 10}" width="56" height="16" rx="4" fill="var(--sheet, #ffffff)" stroke="var(--line, #c7d3e0)" stroke-width="1"/><text x="${mx}" y="${my + 2}" text-anchor="middle" font-size="10" fill="var(--ink, #0e1a2b)">${escXml(lbl)}</text>`
      : '';
    return `<g class="pic-edge"><line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" ${edgeStyleAttrs(ed)}/>${lblSvg}</g>`;
  }).join('');
}

// Truncate long label text to fit cleanly inside a topology node card.
function clipText(text, maxLen) {
  const str = String(text || '').trim();
  return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
}

// Render positioned topology nodes with high-contrast badge pills and labels.
function renderNodes(nodes) {
  return nodes.map((nd) => {
    const w = 108;
    const h = 44;
    const x = Math.round(nd.x - w / 2);
    const y = Math.round(nd.y - h / 2);
    const isThreat = String(nd.type || '').toLowerCase() === 'attacker';
    const stroke = isThreat ? 'var(--bad, #b42318)' : 'var(--accent, #00539f)';
    const badgeFill = isThreat ? 'var(--bad, #b42318)' : 'var(--accent, #00539f)';
    const glyph = escXml(nodeGlyph(nd.type));
    const label = escXml(clipText(nd.label || nd.id, 18));
    return [
      `<g class="pic-node" data-node-id="${escXml(nd.id)}">`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" fill="var(--sheet, #ffffff)" stroke="${stroke}" stroke-width="1.8"/>`,
      `<rect x="${x + 6}" y="${y + 6}" width="32" height="16" rx="4" fill="${badgeFill}"/>`,
      `<text x="${x + 22}" y="${y + 18}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#ffffff">${glyph}</text>`,
      `<text x="${x + 54}" y="${y + 35}" text-anchor="middle" font-size="11" font-weight="600" fill="var(--ink, #0e1a2b)">${label}</text>`,
      `</g>`,
    ].join('');
  }).join('');
}

// Render dashboard metrics, panels, or legacy pilot tiles in a clean SVG card grid.
function renderDashboardCards(scene, vb, yStart) {
  const cards = [];
  for (const m of Array.isArray(scene.metrics) ? scene.metrics : []) {
    cards.push({ label: m.label, value: String(m.value), detail: m.detail || '' });
  }
  for (const t of Array.isArray(scene.tiles) ? scene.tiles : []) {
    cards.push({ label: t.label, value: String(t.value ?? ''), detail: t.detail || '' });
  }
  for (const p of Array.isArray(scene.panels) ? scene.panels : []) {
    const val = p.value !== undefined ? String(p.value) : Array.isArray(p.items) ? p.items.join(' · ') : '';
    cards.push({ label: p.title || p.label || 'Panel', value: val, detail: p.status || '' });
  }
  if (cards.length === 0) {
    return '';
  }
  const cols = Math.min(3, Math.max(1, cards.length));
  const gap = 10;
  const pad = 14;
  const cardW = Math.floor((vb.w - pad * 2 - gap * (cols - 1)) / cols);
  const rows = Math.ceil(cards.length / cols);
  const cardH = Math.max(54, Math.min(78, Math.floor((vb.h - yStart - 16 - gap * (rows - 1)) / rows)));
  return cards.map((c, idx) => {
    const x = vb.x + pad + (idx % cols) * (cardW + gap);
    const y = yStart + Math.floor(idx / cols) * (cardH + gap);
    return [
      `<g class="pic-card">`,
      `<rect x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="7" fill="var(--sheet, #ffffff)" stroke="var(--line, #c7d3e0)" stroke-width="1.5"/>`,
      `<text x="${x + 10}" y="${y + 18}" font-size="10.5" font-weight="600" fill="var(--muted, #4a5a70)">${escXml(clipText(c.label, 24))}</text>`,
      `<text x="${x + 10}" y="${y + 40}" font-size="16" font-weight="700" fill="var(--ink, #0e1a2b)">${escXml(clipText(c.value, 22))}</text>`,
      c.detail ? `<text x="${x + 10}" y="${y + 56}" font-size="9.5" fill="var(--muted, #4a5a70)">${escXml(clipText(c.detail, 30))}</text>` : '',
      `</g>`,
    ].join('');
  }).join('');
}

// Build complete, self-contained, XSS-safe SVG markup for a topology or dashboard scene.
export function buildPictureSvgMarkup(scene, opts = {}) {
  const safeScene = scene && typeof scene === 'object' ? scene : {};
  const vb = parseViewBox(safeScene.viewBox) || { ...DEFAULT_VB };
  const title = safeScene.title ? String(safeScene.title) : '';
  const caption = safeScene.caption ? String(safeScene.caption) : '';
  const alt = opts.alt || title || caption || 'Security diagram';
  const nodes = layoutNodes(safeScene.nodes, vb, Boolean(title));
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const edges = Array.isArray(safeScene.edges) ? safeScene.edges : Array.isArray(safeScene.links) ? safeScene.links : [];
  const headerSvg = title
    ? `<text x="${vb.x + 14}" y="${vb.y + 24}" font-size="13" font-weight="700" fill="var(--ink, #0e1a2b)">${escXml(title)}</text>`
    : '';
  const bodySvg = nodes.length > 0
    ? `${renderZones(safeScene.zones)}${renderEdges(edges, nodeById)}${renderNodes(nodes)}`
    : renderDashboardCards(safeScene, vb, vb.y + (title ? 38 : 16));
  const capSvg = caption
    ? `<text x="${vb.x + 14}" y="${vb.y + vb.h - 8}" font-size="10.5" fill="var(--muted, #4a5a70)">${escXml(caption)}</text>`
    : '';
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" class="sofos-picture-svg" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" role="img" aria-label="${escXml(alt)}">`,
    `<title>${escXml(alt)}</title>`,
    `<rect x="${vb.x}" y="${vb.y}" width="${vb.w}" height="${vb.h}" rx="10" fill="var(--paper, #edf1f5)" stroke="var(--line, #c7d3e0)" stroke-width="1.2"/>`,
    headerSvg,
    bodySvg,
    capSvg,
    `</svg>`,
  ].join('');
}

// Render a scene into a live SVGElement in browser DOM, or return safe SVG markup in Node.
export function renderPictureSvg(scene, opts = {}) {
  const markup = buildPictureSvgMarkup(scene, opts);
  if (opts.asString || typeof document === 'undefined') {
    return markup;
  }
  const wrap = document.createElement('div');
  wrap.innerHTML = markup;
  return wrap.firstElementChild;
}
