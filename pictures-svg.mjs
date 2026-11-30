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
function renderZones(zones, sx, sy, dy) {
  if (!Array.isArray(zones) || zones.length === 0) {
    return '';
  }
  return zones.map((z) => {
    const x = Math.round(Number(z.x || 0) * sx);
    const y = Math.round(Number(z.y || 0) * sy + dy);
    const w = Math.round(Number(z.w ?? z.width ?? 140) * sx);
    const h = Math.round(Number(z.h ?? z.height ?? 100) * sy);
    const label = escXml(z.label || z.title || '');
    return [
      `<g class="pic-zone">`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="var(--paper, #edf1f5)" fill-opacity="0.55" stroke="var(--rule, #9fb1c6)" stroke-dasharray="5 3" stroke-width="1.5"/>`,
      label ? `<text x="${x + 10}" y="${y + 18}" font-size="11.5" font-weight="600" fill="var(--muted, #4a5a70)">${label}</text>` : '',
      `</g>`,
    ].join('');
  }).join('');
}

// Determine SVG stroke attributes for an edge style or legacy link status.
function edgeStyleAttrs(edge) {
  const style = edge.style || (edge.status === 'down' ? 'alert' : 'solid');
  if (style === 'dashed') {
    return 'stroke="var(--blue, #00539f)" stroke-dasharray="6 4" stroke-width="2"';
  }
  if (style === 'dotted') {
    return 'stroke="var(--muted, #4a5a70)" stroke-dasharray="3 3" stroke-width="2"';
  }
  if (style === 'alert') {
    return 'stroke="var(--bad, #b42318)" stroke-dasharray="4 3" stroke-width="2.2"';
  }
  if (style === 'encrypted') {
    return 'stroke="var(--good, #157347)" stroke-width="2.5"';
  }
  return 'stroke="var(--rule, #6b7c93)" stroke-width="2"';
}

// Split a node label cleanly onto 1 or 2 lines without cutting off key parenthetical details.
function wrapNodeLabel(raw) {
  const str = String(raw || '').trim();
  if (str.length <= 18) return [str];
  const parenIdx = str.indexOf('(');
  if (parenIdx > 2 && parenIdx < str.length - 2) {
    return [str.slice(0, parenIdx).trim(), str.slice(parenIdx).trim()];
  }
  const mid = Math.ceil(str.length / 2);
  let split = str.lastIndexOf(' ', mid + 4);
  if (split < 3) split = str.indexOf(' ', mid - 4);
  if (split > 2 && split < str.length - 2) {
    return [str.slice(0, split).trim(), str.slice(split + 1).trim()];
  }
  return [str.slice(0, 24)];
}

// Compute node card geometry { w, h, lines } so text never overflows or clips.
function measureNode(nd) {
  const lines = wrapNodeLabel(nd.label || nd.id);
  const longest = Math.max(...lines.map((l) => l.length), 8);
  const w = Math.max(122, Math.min(200, Math.round(longest * 6.8 + 24)));
  const h = lines.length > 1 ? 58 : 46;
  return { w, h, lines };
}

// Check if two axis-aligned boxes overlap (with small margin).
function boxesOverlap(a, b, pad = 4) {
  return !(a.x2 + pad < b.x1 || a.x1 - pad > b.x2 || a.y2 + pad < b.y1 || a.y1 - pad > b.y2);
}

// Render topology edges (lines first, then dynamically sized label pills avoiding node boxes).
function renderEdges(edges, nodeById, nodeBoxes = []) {
  if (!Array.isArray(edges) || edges.length === 0) {
    return { svg: '', boxes: [] };
  }
  const linesSvg = [];
  const pillsSvg = [];
  const boxes = [];
  for (const ed of edges) {
    const a = nodeById.get(ed.from);
    const b = nodeById.get(ed.to);
    if (!a || !b) continue;
    linesSvg.push(`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" ${edgeStyleAttrs(ed)}/>`);
    const lbl = ed.label || (ed.status ? ed.status : '');
    if (lbl) {
      const pw = Math.max(58, Math.round(lbl.length * 6.4 + 16));
      const ph = 19;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      let chosen = null;
      outer: for (const off of [0, 20, -20, 34, -34]) {
        for (const t of [0.56, 0.72, 0.40, 0.66, 0.32]) {
          const mx = Math.round(a.x + dx * t + nx * off);
          const my = Math.round(a.y + dy * t + ny * off);
          const cand = { mx, my, px: Math.round(mx - pw / 2), py: Math.round(my - ph / 2) };
          const rect = { x1: cand.px, y1: cand.py, x2: cand.px + pw, y2: cand.py + ph };
          if (!nodeBoxes.some((nb) => boxesOverlap(rect, nb)) && !boxes.some((eb) => boxesOverlap(rect, eb))) {
            chosen = { ...cand, rect };
            break outer;
          }
          if (!chosen) chosen = { ...cand, rect };
        }
      }
      boxes.push(chosen.rect);
      pillsSvg.push(
        `<g class="pic-edge-label"><rect x="${chosen.px}" y="${chosen.py}" width="${pw}" height="${ph}" rx="4" fill="var(--sheet, #ffffff)" stroke="var(--rule, #c7d3e0)" stroke-width="1.2"/><text x="${chosen.mx}" y="${chosen.my + 3.5}" text-anchor="middle" font-size="10.5" font-weight="600" fill="var(--ink, #0e1a2b)">${escXml(lbl)}</text></g>`
      );
    }
  }
  return {
    svg: `<g class="pic-edge">${linesSvg.join('')}${pillsSvg.join('')}</g>`,
    boxes,
  };
}

// Truncate long label text to fit cleanly inside a dashboard card.
function clipText(text, maxLen) {
  const str = String(text || '').trim();
  return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
}

// Render positioned topology nodes with high-contrast badge pills and wrapped labels.
function renderNodes(nodes) {
  const boxes = [];
  const svg = nodes.map((nd) => {
    const { w, h, lines } = nd._box;
    const x = Math.round(nd.x - w / 2);
    const y = Math.round(nd.y - h / 2);
    boxes.push({ x1: x, y1: y, x2: x + w, y2: y + h });
    const isThreat = String(nd.type || '').toLowerCase() === 'attacker';
    const stroke = isThreat ? 'var(--bad, #b42318)' : 'var(--blue, #00539f)';
    const badgeFill = isThreat ? 'var(--bad, #b42318)' : 'var(--blue, #00539f)';
    const glyph = escXml(nodeGlyph(nd.type));
    const textSvg = lines.length > 1
      ? `<text x="${x + w / 2}" y="${y + 36}" text-anchor="middle" font-size="11.5" font-weight="700" fill="var(--ink, #0e1a2b)">${escXml(lines[0])}</text>`
        + `<text x="${x + w / 2}" y="${y + 50}" text-anchor="middle" font-size="10.5" font-weight="500" fill="var(--muted, #4a5a70)">${escXml(lines[1])}</text>`
      : `<text x="${x + w / 2}" y="${y + 37}" text-anchor="middle" font-size="11.5" font-weight="600" fill="var(--ink, #0e1a2b)">${escXml(lines[0])}</text>`;
    return [
      `<g class="pic-node" data-node-id="${escXml(nd.id)}">`,
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" fill="var(--sheet, #ffffff)" stroke="${stroke}" stroke-width="1.8"/>`,
      `<rect x="${x + 6}" y="${y + 6}" width="34" height="16" rx="4" fill="${badgeFill}"/>`,
      `<text x="${x + 23}" y="${y + 17.5}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#ffffff">${glyph}</text>`,
      textSvg,
      `</g>`,
    ].join('');
  }).join('');
  return { svg, boxes };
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
  const cardH = Math.max(58, Math.min(82, Math.floor((vb.h - yStart - 16 - gap * (rows - 1)) / rows)));
  return cards.map((c, idx) => {
    const x = vb.x + pad + (idx % cols) * (cardW + gap);
    const y = yStart + Math.floor(idx / cols) * (cardH + gap);
    return [
      `<g class="pic-card">`,
      `<rect x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="7" fill="var(--sheet, #ffffff)" stroke="var(--rule, #c7d3e0)" stroke-width="1.5"/>`,
      `<text x="${x + 10}" y="${y + 18}" font-size="10.5" font-weight="600" fill="var(--muted, #4a5a70)">${escXml(clipText(c.label, 28))}</text>`,
      `<text x="${x + 10}" y="${y + 40}" font-size="15.5" font-weight="700" fill="var(--ink, #0e1a2b)">${escXml(clipText(c.value, 24))}</text>`,
      c.detail ? `<text x="${x + 10}" y="${y + 56}" font-size="9.5" fill="var(--muted, #4a5a70)">${escXml(clipText(c.detail, 34))}</text>` : '',
      `</g>`,
    ].join('');
  }).join('');
}

// Build complete, self-contained, XSS-safe SVG markup for a topology or dashboard scene.
export function buildPictureSvgMarkup(scene, opts = {}) {
  const safeScene = scene && typeof scene === 'object' ? scene : {};
  const rawVb = parseViewBox(safeScene.viewBox) || { ...DEFAULT_VB };
  const title = safeScene.title ? String(safeScene.title) : '';
  const caption = safeScene.caption ? String(safeScene.caption) : '';
  const alt = opts.alt || title || caption || 'Security diagram';
  const rawNodes = layoutNodes(safeScene.nodes, rawVb, Boolean(title));
  const edges = Array.isArray(safeScene.edges) ? safeScene.edges : Array.isArray(safeScene.links) ? safeScene.links : [];

  let vb = { ...rawVb };
  let bodySvg = '';
  let headerSvg = '';
  let capSvg = '';

  if (rawNodes.length > 0) {
    const sx = rawNodes.length >= 4 && rawVb.w <= 540 ? 1.48 : 1.15;
    const sy = rawNodes.length >= 4 && rawVb.h <= 300 ? 1.38 : 1.15;
    const scaled = rawNodes.map((n) => ({
      ...n,
      x: Math.round(n.x * sx),
      y: Math.round(n.y * sy),
      _box: measureNode(n),
    }));
    const minTop = Math.min(...scaled.map((n) => n.y - n._box.h / 2));
    const titleReserve = title ? 46 : 16;
    const dy = minTop < titleReserve ? Math.round(titleReserve - minTop) : 0;
    const positioned = scaled.map((n) => ({ ...n, y: n.y + dy }));
    const nodeById = new Map(positioned.map((n) => [n.id, n]));

    const nodeRes = renderNodes(positioned);
    const edgeRes = renderEdges(edges, nodeById, nodeRes.boxes);
    const allBoxes = [...edgeRes.boxes, ...nodeRes.boxes];

    const minX = Math.min(0, ...allBoxes.map((b) => b.x1)) - 16;
    const maxX = Math.max(Math.round(rawVb.w * sx), ...allBoxes.map((b) => b.x2)) + 16;
    const minY = Math.min(0, ...allBoxes.map((b) => b.y1)) - (title ? 36 : 0);
    const maxY = Math.max(Math.round(rawVb.h * sy + dy), ...allBoxes.map((b) => b.y2)) + (caption ? 34 : 18);
    vb = { x: minX, y: minY, w: Math.max(360, maxX - minX), h: Math.max(200, maxY - minY) };

    headerSvg = title
      ? `<text x="${vb.x + 16}" y="${vb.y + 24}" font-size="14" font-weight="700" fill="var(--ink, #0e1a2b)">${escXml(title)}</text>`
      : '';
    bodySvg = `${renderZones(safeScene.zones, sx, sy, dy)}${edgeRes.svg}${nodeRes.svg}`;
    capSvg = caption
      ? `<text x="${vb.x + 16}" y="${vb.y + vb.h - 10}" font-size="11" fill="var(--muted, #4a5a70)">${escXml(caption)}</text>`
      : '';
  } else {
    headerSvg = title
      ? `<text x="${vb.x + 14}" y="${vb.y + 24}" font-size="13.5" font-weight="700" fill="var(--ink, #0e1a2b)">${escXml(title)}</text>`
      : '';
    bodySvg = renderDashboardCards(safeScene, vb, vb.y + (title ? 38 : 16));
    capSvg = caption
      ? `<text x="${vb.x + 14}" y="${vb.y + vb.h - 8}" font-size="10.5" fill="var(--muted, #4a5a70)">${escXml(caption)}</text>`
      : '';
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" class="sofos-picture-svg" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" role="img" aria-label="${escXml(alt)}">`,
    `<title>${escXml(alt)}</title>`,
    `<rect x="${vb.x}" y="${vb.y}" width="${vb.w}" height="${vb.h}" rx="10" fill="var(--paper, #edf1f5)" stroke="var(--rule, #c7d3e0)" stroke-width="1.2"/>`,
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
