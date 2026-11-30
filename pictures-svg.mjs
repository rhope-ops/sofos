/**
 * Sofos SVG renderer for network topology (and standalone dashboard) exhibit scenes.
 * Produces theme-aware, high-contrast, WCAG AA/AAA vector diagrams using real ICF CSS tokens
 * (--paper, --sheet, --ink, --muted, --rule, --blue, --blue-ink, --good, --bad),
 * with multi-line wrapped labels, dynamic node/pill sizing, collision-free auto-fitting layout,
 * colorblind-safe edge styles, and optional conditional style legend.
 */

const DEFAULT_VB = { x: 0, y: 0, w: 480, h: 280 };

const NODE_GLYPHS = {
  firewall: 'FW', waf: 'WAF', router: 'RTR', switch: 'SW', server: 'SRV',
  cloud: 'CLD', sensor: 'IDS', ids: 'IDS', ips: 'IPS', siem: 'SIEM',
  db: 'DB', database: 'DB', vpn: 'VPN', proxy: 'PRX', gateway: 'GW',
  attacker: 'ATK', user: 'USR', client: 'PC', clients: 'PC', workstation: 'PC',
  pc: 'PC', laptop: 'PC', endpoint: 'EP', storage: 'STG', host: 'HST',
  service: 'SVC', appliance: 'APP', subnet: 'SUB', zone: 'ZN', dmz: 'DMZ',
  lan: 'LAN', wan: 'WAN', internet: 'NET', directory: 'DIR', ca: 'CA',
  dns: 'DNS', mail: 'MAIL', web: 'WEB', app: 'APP', controller: 'CTL', idps: 'IDPS',
};

const EDGE_LEGEND_LABELS = {
  solid: 'Standard',
  encrypted: 'Encrypted',
  dashed: 'Logical / Tap',
  dotted: 'Offline / Log',
  alert: 'Alert / Risk',
};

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

// Estimate rendered SVG text width conservatively so boxes never clip in condensed or system fonts.
function estimateTextWidth(text, fontSize, isBold = false) {
  let units = 0;
  for (const ch of String(text || '')) {
    if ('WMmw@%#'.includes(ch)) units += 0.78;
    else if ('ilI1.,:;|\'!()[]/\\ '.includes(ch)) units += 0.36;
    else if (ch >= 'A' && ch <= 'Z') units += 0.62;
    else units += 0.56;
  }
  return units * fontSize * (isBold ? 1.07 : 1.0);
}

// Wrap a label onto multiple lines at word/parenthesis boundaries without ever dropping text.
function wrapLabelLines(text, maxWidth, fontSize, isBold = false) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return [''];
  if (estimateTextWidth(clean, fontSize, isBold) <= maxWidth) return [clean];
  // Prefer a clean break right before an opening parenthesis if both halves fit.
  const parenIdx = clean.indexOf(' (');
  if (parenIdx > 2) {
    const left = clean.slice(0, parenIdx).trim();
    const right = clean.slice(parenIdx + 1).trim();
    if (estimateTextWidth(left, fontSize, isBold) <= maxWidth && estimateTextWidth(right, fontSize, isBold) <= maxWidth) {
      return [left, right];
    }
  }
  const words = clean.split(' ');
  const lines = [];
  let cur = '';
  for (const word of words) {
    const cand = cur ? `${cur} ${word}` : word;
    if (!cur || estimateTextWidth(cand, fontSize, isBold) <= maxWidth) {
      cur = cand;
    } else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

// Assign deterministic grid coordinates to legacy nodes that omit x and y.
function seedNodeCoords(rawNodes, vb, hasTitle) {
  const nodes = Array.isArray(rawNodes) ? rawNodes : [];
  const needsLayout = nodes.some((n) => typeof n.x !== 'number' || typeof n.y !== 'number');
  if (!needsLayout) {
    return nodes.map((n) => ({ ...n }));
  }
  const cols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(nodes.length))));
  const rows = Math.max(1, Math.ceil(nodes.length / cols));
  const topPad = hasTitle ? 64 : 40;
  const xStep = Math.max(180, vb.w / (cols + 1));
  const yStep = Math.max(96, (vb.h - topPad - 24) / Math.max(1, rows));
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
  return NODE_GLYPHS[String(type || '').toLowerCase()] || 'ND';
}

// Compute dynamic node box geometry (width, height, wrapped label lines, badge width).
function measureNode(nd) {
  const glyph = nodeGlyph(nd.type);
  const badgeW = Math.max(32, Math.ceil(estimateTextWidth(glyph, 9.5, true) + 14));
  const lines = wrapLabelLines(nd.label || nd.id, 138, 11.5, true);
  const maxLineW = Math.max(...lines.map((l) => estimateTextWidth(l, 11.5, true)), badgeW + 20);
  const w = Math.max(122, Math.ceil(maxLineW + 24));
  const h = Math.ceil(32 + lines.length * 19.5 + 8);
  return { ...nd, glyph, badgeW, lines, w, h };
}

// Measure pill dimensions for an edge label.
function measureEdge(ed) {
  const style = ed.style || (ed.status === 'down' ? 'alert' : 'solid');
  const lbl = String(ed.label || (ed.status ? ed.status : '')).trim();
  const pillW = lbl ? Math.max(44, Math.ceil(estimateTextWidth(lbl, 10, true) + 18)) : 0;
  const pillH = lbl ? 18 : 0;
  return { ...ed, _style: style, _lbl: lbl, pillW, pillH };
}

// Cluster numeric coordinates within tolerance to identify logical columns/rows.
function buildAxisClusters(values, tol = 14) {
  const sorted = [...values].sort((a, b) => a - b);
  const clusters = [];
  for (const v of sorted) {
    const last = clusters[clusters.length - 1];
    if (!last || v - last.max > tol) {
      clusters.push({ min: v, max: v, vals: [v], center: v });
    } else {
      last.max = v;
      last.vals.push(v);
      last.center = last.vals.reduce((s, n) => s + n, 0) / last.vals.length;
    }
  }
  return clusters;
}

// Assign each coordinate to its nearest cluster index.
function clusterIndex(val, clusters) {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < clusters.length; i += 1) {
    const d = Math.abs(val - clusters[i].center);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

// Check whether two axis-aligned rectangles overlap with optional padding.
function rectsOverlap(a, b, pad = 0) {
  return (a.x - pad < b.x + b.w + pad)
    && (a.x + a.w + pad > b.x - pad)
    && (a.y - pad < b.y + b.h + pad)
    && (a.y + a.h + pad > b.y - pad);
}

// Expand node X/Y cluster spacing so no nodes overlap and every labeled edge has clearance.
function layoutTopology(rawNodes, rawEdges, rawZones, vb, hasTitle, hasCaption, hasLegend) {
  const seeded = seedNodeCoords(rawNodes, vb, hasTitle);
  const nodes = seeded.map(measureNode);
  const edges = rawEdges.map(measureEdge);
  if (nodes.length === 0) {
    return { nodes, edges, zones: [], vb };
  }

  const xClusters = buildAxisClusters(nodes.map((n) => n.x), 14);
  const yClusters = buildAxisClusters(nodes.map((n) => n.y), 14);
  for (const nd of nodes) {
    nd._cx = clusterIndex(nd.x, xClusters);
    nd._cy = clusterIndex(nd.y, yClusters);
  }

  const edgeBetween = new Map();
  for (const ed of edges) {
    edgeBetween.set(`${ed.from}|${ed.to}`, ed);
    edgeBetween.set(`${ed.to}|${ed.from}`, ed);
  }

  // Compute non-overlapping X positions for every column cluster.
  const colPos = xClusters.map((c) => c.center);
  for (let i = 1; i < xClusters.length; i += 1) {
    let minNext = colPos[i - 1] + (xClusters[i].center - xClusters[i - 1].center);
    for (const u of nodes) {
      if (u._cx >= i) continue;
      for (const v of nodes) {
        if (v._cx !== i) continue;
        const ed = edgeBetween.get(`${u.id}|${v.id}`);
        const sameBand = Math.abs(u._cy - v._cy) <= 1 || Math.abs(u.y - v.y) < (u.h + v.h) / 2 + 28;
        if (!ed && !sameBand) continue;
        const gap = ed && ed._lbl ? ed.pillW + 28 : ed ? 34 : 24;
        const required = colPos[u._cx] + (u.w + v.w) / 2 + gap;
        if (required > minNext) minNext = required;
      }
    }
    colPos[i] = Math.round(minNext);
  }

  // Compute non-overlapping Y positions for every row cluster.
  const rowPos = yClusters.map((c) => c.center);
  for (let j = 1; j < yClusters.length; j += 1) {
    let minNext = rowPos[j - 1] + (yClusters[j].center - yClusters[j - 1].center);
    for (const u of nodes) {
      if (u._cy >= j) continue;
      for (const v of nodes) {
        if (v._cy !== j) continue;
        const ed = edgeBetween.get(`${u.id}|${v.id}`);
        const horizOverlap = Math.abs(colPos[u._cx] - colPos[v._cx]) < (u.w + v.w) / 2 + 24;
        if (!ed && !horizOverlap) continue;
        const colSpan = Math.abs(u._cx - v._cx);
        const gap = ed && ed._lbl ? (colSpan >= 2 ? ed.pillH + 86 : ed.pillH + 48) : horizOverlap ? 24 : 16;
        const required = rowPos[u._cy] + (u.h + v.h) / 2 + gap;
        if (required > minNext) minNext = required;
      }
    }
    rowPos[j] = Math.round(minNext);
  }

  // Apply mapped positions while recording original coordinates for zone refitting.
  for (const nd of nodes) {
    nd._rawX = nd.x;
    nd._rawY = nd.y;
    nd.x = Math.round(colPos[nd._cx]);
    nd.y = Math.round(rowPos[nd._cy]);
  }

  // Resolve any residual pairwise overlap (e.g., two nodes mapped into same (cx, cy)).
  for (let pass = 0; pass < 4; pass += 1) {
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const a = nodes[i];
        const b = nodes[j];
        const boxA = { x: a.x - a.w / 2, y: a.y - a.h / 2, w: a.w, h: a.h };
        const boxB = { x: b.x - b.w / 2, y: b.y - b.h / 2, w: b.w, h: b.h };
        if (rectsOverlap(boxA, boxB, 10)) {
          b.y += Math.ceil((a.h + b.h) / 2 + 22);
        }
      }
    }
  }

  // Refit zones around the expanded bounds of nodes originally inside them (with NaN guards).
  const zones = (Array.isArray(rawZones) ? rawZones : []).filter((z) => z && typeof z === 'object').map((z) => {
    const zx = Number.isFinite(Number(z.x)) ? Number(z.x) : 0;
    const zy = Number.isFinite(Number(z.y)) ? Number(z.y) : 0;
    const rawW = z.w ?? z.width ?? 140;
    const rawH = z.h ?? z.height ?? 100;
    const zw = Number.isFinite(Number(rawW)) && Number(rawW) > 0 ? Number(rawW) : 140;
    const zh = Number.isFinite(Number(rawH)) && Number(rawH) > 0 ? Number(rawH) : 100;
    const label = String(z.label || z.title || '').trim();
    const minLblW = label ? Math.ceil(estimateTextWidth(label, 11, true) + 20) : 0;
    const inside = nodes.filter((n) => n._rawX >= zx && n._rawX <= zx + zw && n._rawY >= zy && n._rawY <= zy + zh);
    if (inside.length > 0) {
      const left = Math.min(...inside.map((n) => n.x - n.w / 2)) - 12;
      const right = Math.max(...inside.map((n) => n.x + n.w / 2)) + 12;
      const top = Math.min(...inside.map((n) => n.y - n.h / 2)) - (label ? 24 : 12);
      const bottom = Math.max(...inside.map((n) => n.y + n.h / 2)) + 12;
      return { x: Math.round(left), y: Math.round(top), w: Math.max(minLblW, Math.round(right - left)), h: Math.round(bottom - top), label };
    }
    return { x: zx, y: zy, w: Math.max(zw, minLblW), h: zh, label };
  });

  // Compute node bounding box and shift into clean padded canvas below title.
  const topReserve = hasTitle ? 46 : 18;
  const padX = 18;
  const minLeft = Math.min(...nodes.map((n) => n.x - n.w / 2), ...(zones.length ? zones.map((z) => z.x) : [Infinity]));
  const minTop = Math.min(...nodes.map((n) => n.y - n.h / 2), ...(zones.length ? zones.map((z) => z.y) : [Infinity]));
  const shiftX = Math.round(padX - minLeft);
  const shiftY = Math.round(topReserve - minTop);
  for (const nd of nodes) {
    nd.x += shiftX;
    nd.y += shiftY;
  }
  for (const z of zones) {
    z.x += shiftX;
    z.y += shiftY;
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const placedEdges = placeEdgeGeometry(edges, nodeById, nodes);

  // Compute final viewBox covering nodes, zones, edge pills, title, legend, and caption.
  const allBoxes = [
    ...nodes.map((n) => ({ x: n.x - n.w / 2, y: n.y - n.h / 2, w: n.w, h: n.h })),
    ...zones.map((z) => ({ x: z.x, y: z.y, w: z.w, h: z.h })),
    ...placedEdges.filter((e) => e.pillBox).map((e) => e.pillBox),
  ];
  const leftEdge = Math.min(...allBoxes.map((b) => b.x));
  if (leftEdge < padX) {
    const fixX = Math.ceil(padX - leftEdge);
    for (const nd of nodes) nd.x += fixX;
    for (const z of zones) z.x += fixX;
    for (const e of placedEdges) {
      e.x1 += fixX; e.x2 += fixX;
      if (e.pillBox) e.pillBox.x += fixX;
    }
  }
  const topEdge = Math.min(...allBoxes.map((b) => b.y));
  if (topEdge < topReserve) {
    const fixY = Math.ceil(topReserve - topEdge);
    for (const nd of nodes) nd.y += fixY;
    for (const z of zones) z.y += fixY;
    for (const e of placedEdges) {
      e.y1 += fixY; e.y2 += fixY;
      if (e.pillBox) e.pillBox.y += fixY;
    }
  }

  const maxRight = Math.max(
    ...nodes.map((n) => n.x + n.w / 2),
    ...zones.map((z) => z.x + z.w),
    ...placedEdges.filter((e) => e.pillBox).map((e) => e.pillBox.x + e.pillBox.w),
  );
  const maxBottom = Math.max(
    ...nodes.map((n) => n.y + n.h / 2),
    ...zones.map((z) => z.y + z.h),
    ...placedEdges.filter((e) => e.pillBox).map((e) => e.pillBox.y + e.pillBox.h),
  );
  const legendH = hasLegend ? 28 : 0;
  const captionH = hasCaption ? 22 : 0;
  const finalW = Math.max(360, Math.ceil(maxRight + padX));
  const finalH = Math.ceil(maxBottom + 18 + legendH + captionH);
  return {
    nodes,
    edges: placedEdges,
    zones,
    vb: { x: 0, y: 0, w: finalW, h: finalH },
    contentBottom: Math.ceil(maxBottom + 14),
  };
}

// Compute the intersection point of ray (cx, cy)->(tx, ty) with a node box perimeter.
function boxEdgePoint(node, tx, ty) {
  const dx = tx - node.x;
  const dy = ty - node.y;
  if (dx === 0 && dy === 0) return { x: node.x, y: node.y };
  const hw = node.w / 2 + 2;
  const hh = node.h / 2 + 2;
  const scale = Math.min(
    dx !== 0 ? hw / Math.abs(dx) : Infinity,
    dy !== 0 ? hh / Math.abs(dy) : Infinity,
  );
  return { x: node.x + dx * scale, y: node.y + dy * scale };
}

// Place edge lines border-to-border and find collision-free label pill rectangles.
function placeEdgeGeometry(edges, nodeById, allNodes) {
  const nodeBoxes = allNodes.map((n) => ({ x: n.x - n.w / 2, y: n.y - n.h / 2, w: n.w, h: n.h }));
  const placedPills = [];
  const out = [];

  for (const ed of edges) {
    const a = nodeById.get(ed.from);
    const b = nodeById.get(ed.to);
    if (!a || !b) continue;
    const p1 = boxEdgePoint(a, b.x, b.y);
    const p2 = boxEdgePoint(b, a.x, a.y);
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    let pillBox = null;
    if (ed._lbl) {
      const candidates = [
        [0.5, 0], [0.42, 0], [0.58, 0], [0.32, 0], [0.68, 0], [0.22, 0], [0.78, 0],
        [0.5, -16], [0.5, 16], [0.36, -16], [0.64, 16], [0.26, -16], [0.74, 16],
        [0.5, -28], [0.5, 28], [0.3, -28], [0.7, 28],
      ];
      let chosen = null;
      for (const [t, perp] of candidates) {
        const cx = p1.x + dx * t + nx * perp;
        const cy = p1.y + dy * t + ny * perp;
        const cand = { x: Math.round(cx - ed.pillW / 2), y: Math.round(cy - ed.pillH / 2), w: ed.pillW, h: ed.pillH };
        const hitsNode = nodeBoxes.some((nb) => rectsOverlap(cand, nb, 3));
        const hitsPill = placedPills.some((pb) => rectsOverlap(cand, pb, 3));
        if (!hitsNode && !hitsPill) {
          chosen = cand;
          break;
        }
      }
      if (!chosen) {
        const cx = (p1.x + p2.x) / 2;
        const cy = (p1.y + p2.y) / 2;
        chosen = { x: Math.round(cx - ed.pillW / 2), y: Math.round(cy - ed.pillH / 2), w: ed.pillW, h: ed.pillH };
      }
      placedPills.push(chosen);
      pillBox = chosen;
    }

    out.push({
      ...ed,
      x1: Math.round(p1.x),
      y1: Math.round(p1.y),
      x2: Math.round(p2.x),
      y2: Math.round(p2.y),
      pillBox,
    });
  }
  return out;
}

// Render optional zone boxes behind topology nodes and edges.
function renderZones(zones) {
  if (!Array.isArray(zones) || zones.length === 0) return '';
  return zones.map((z) => {
    const label = escXml(z.label || '');
    return [
      `<g class="pic-zone">`,
      `<rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="8" fill="var(--paper, #EDF1F5)" fill-opacity="0.55" stroke="var(--rule, #C9D2DD)" stroke-dasharray="5 3" stroke-width="1.5"/>`,
      label ? `<text x="${z.x + 8}" y="${z.y + 16}" font-size="11" font-weight="600" fill="var(--muted, #4A586B)">${label}</text>` : '',
      `</g>`,
    ].join('');
  }).join('');
}

// Render SVG stroke markup for an edge style with distinct non-color cues (WCAG 1.4.1).
function renderEdgeStroke(x1, y1, x2, y2, style) {
  if (style === 'encrypted') {
    // Double-rail green line: distinct from single solid line even in grayscale/colorblind vision.
    return [
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--good, #11683A)" stroke-width="4.6" stroke-linecap="round"/>`,
      `<line class="pic-edge-inner" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--paper, #EDF1F5)" stroke-width="1.6"/>`,
    ].join('');
  }
  if (style === 'dashed') {
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--blue, #00539F)" stroke-dasharray="7 4" stroke-width="2.2"/>`;
  }
  if (style === 'dotted') {
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--muted, #4A586B)" stroke-dasharray="2 4" stroke-width="2.2" stroke-linecap="round"/>`;
  }
  if (style === 'alert') {
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--bad, #A3201B)" stroke-dasharray="10 3 2 3" stroke-width="2.4"/>`;
  }
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--muted, #4A586B)" stroke-width="2"/>`;
}

// Render edge connection lines (painted beneath nodes).
function renderEdgeLines(edges) {
  if (!edges.length) return '';
  return edges.map((ed) => `<g class="pic-edge-line">${renderEdgeStroke(ed.x1, ed.y1, ed.x2, ed.y2, ed._style)}</g>`).join('');
}

// Render edge label pills in a dedicated top layer above nodes so labels are never buried.
function renderEdgePills(edges) {
  if (!edges.length) return '';
  return edges.filter((ed) => ed.pillBox).map((ed) => {
    const b = ed.pillBox;
    const cx = Math.round(b.x + b.w / 2);
    const cy = Math.round(b.y + b.h / 2 + 3.5);
    const borderStroke = ed._style === 'alert'
      ? 'var(--bad, #A3201B)'
      : ed._style === 'encrypted'
        ? 'var(--good, #11683A)'
        : 'var(--rule, #C9D2DD)';
    return [
      `<g class="pic-edge">`,
      `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="4" fill="var(--sheet, #FFFFFF)" stroke="${borderStroke}" stroke-width="1.2"/>`,
      `<text x="${cx}" y="${cy}" text-anchor="middle" font-size="10" font-weight="600" fill="var(--ink, #0E1A2B)">${escXml(ed._lbl)}</text>`,
      `</g>`,
    ].join('');
  }).join('');
}

// Render positioned topology nodes with WCAG-AAA dark/light badge pills and multi-line labels.
function renderNodes(nodes) {
  return nodes.map((nd) => {
    const x = Math.round(nd.x - nd.w / 2);
    const y = Math.round(nd.y - nd.h / 2);
    const isThreat = String(nd.type || '').toLowerCase() === 'attacker';
    const stroke = isThreat ? 'var(--bad, #A3201B)' : 'var(--blue, #00539F)';
    const badgeFill = isThreat ? 'var(--bad, #A3201B)' : 'var(--blue, #00539F)';
    const badgeInk = 'var(--blue-ink, #FFFFFF)';
    const glyph = escXml(nd.glyph);
    const cx = Math.round(x + nd.w / 2);
    const labelStartY = y + 39;
    const textEls = nd.lines.map((line, idx) => (
      `<text x="${cx}" y="${labelStartY + idx * 19.5}" text-anchor="middle" font-size="11.5" font-weight="600" fill="var(--ink, #0E1A2B)">${escXml(line)}</text>`
    )).join('');
    return [
      `<g class="pic-node" data-node-id="${escXml(nd.id)}">`,
      `<rect x="${x}" y="${y}" width="${nd.w}" height="${nd.h}" rx="7" fill="var(--sheet, #FFFFFF)" stroke="${stroke}" stroke-width="1.8"/>`,
      `<rect x="${x + 6}" y="${y + 6}" width="${nd.badgeW}" height="16" rx="4" fill="${badgeFill}"/>`,
      `<text x="${Math.round(x + 6 + nd.badgeW / 2)}" y="${y + 17.5}" text-anchor="middle" font-size="9.5" font-weight="700" fill="${badgeInk}">${glyph}</text>`,
      textEls,
      `</g>`,
    ].join('');
  }).join('');
}

// Render a compact wrapping non-color edge-style legend when non-solid edge styles appear.
function renderEdgeLegend(edges, vbW, yPos) {
  const styles = [...new Set(edges.map((e) => e._style))];
  const nonSolid = styles.filter((s) => s !== 'solid');
  if (nonSolid.length === 0) return { svg: '', height: 0 };
  let curX = 18;
  let curY = yPos;
  let rows = 1;
  const parts = [];
  for (const st of styles) {
    const lbl = EDGE_LEGEND_LABELS[st] || st;
    const lblW = Math.ceil(estimateTextWidth(lbl, 10, false));
    const itemW = 44 + lblW;
    if (curX > 18 && curX + 34 + lblW > vbW - 14) {
      curX = 18;
      curY += 18;
      rows += 1;
    }
    parts.push(renderEdgeStroke(curX, curY, curX + 24, curY, st));
    parts.push(`<text x="${curX + 30}" y="${curY + 3.5}" font-size="10" fill="var(--muted, #4A586B)">${escXml(lbl)}</text>`);
    curX += itemW;
  }
  return { svg: `<g class="pic-legend">${parts.join('')}</g>`, height: rows * 18 + 8 };
}

// Collect normalized dashboard cards from metrics, tiles, and all production panel schemas.
function collectDashboardCards(scene) {
  const cards = [];
  for (const m of Array.isArray(scene.metrics) ? scene.metrics : []) {
    if (!m || typeof m !== 'object') continue;
    cards.push({ label: m.label || '', value: String(m.value ?? ''), detail: m.detail || '' });
  }
  for (const t of Array.isArray(scene.tiles) ? scene.tiles : []) {
    if (!t || typeof t !== 'object') continue;
    cards.push({ label: t.label || '', value: String(t.value ?? ''), detail: t.detail || '' });
  }
  for (const p of Array.isArray(scene.panels) ? scene.panels : []) {
    if (!p || typeof p !== 'object') continue;
    const title = p.title || p.label || 'Panel';
    const bodyParts = [];
    if (p.title && p.label && p.label !== p.title) bodyParts.push(String(p.label));
    if (p.value !== undefined && p.value !== null && String(p.value) !== '') bodyParts.push(String(p.value));
    if (p.body) bodyParts.push(String(p.body));
    if (p.detail) bodyParts.push(String(p.detail));
    if (Array.isArray(p.items) && p.items.length) bodyParts.push(...p.items.map(String));
    if (Array.isArray(p.metrics) && p.metrics.length) {
      bodyParts.push(...p.metrics.filter((sm) => sm && typeof sm === 'object').map((sm) => `${sm.label}: ${sm.value}`));
    }
    const tail = bodyParts.slice(1);
    if (p.status) tail.push(String(p.status));
    cards.push({
      label: title,
      value: bodyParts[0] || '',
      detail: tail.join(' · '),
    });
  }
  return cards;
}

// Render dashboard metrics/panels as auto-sized wrapping SVG cards (for standalone renderPictureSvg callers).
function renderDashboardSvg(scene, vb, title, caption) {
  const cards = collectDashboardCards(scene);
  const pad = 16;
  const gap = 10;
  const cols = Math.min(3, Math.max(1, cards.length));
  const width = Math.max(vb.w, 480);
  const cardW = Math.floor((width - pad * 2 - gap * (cols - 1)) / cols);
  const innerW = cardW - 20;
  const titleLines = title ? wrapLabelLines(title, width - pad * 2, 13, true) : [];
  const yStart = pad + (titleLines.length ? titleLines.length * 17 + 12 : 4);

  const measured = cards.map((c) => {
    const lblLines = wrapLabelLines(c.label, innerW, 10.5, true);
    const valLines = c.value ? wrapLabelLines(c.value, innerW, 13, true) : [];
    const detLines = c.detail ? wrapLabelLines(c.detail, innerW, 10, false) : [];
    const h = 14 + lblLines.length * 14 + (valLines.length ? valLines.length * 16 + 4 : 0)
      + (detLines.length ? detLines.length * 13 + 4 : 0) + 8;
    return { lblLines, valLines, detLines, h: Math.max(54, h) };
  });

  const rows = Math.ceil(measured.length / cols);
  const rowHeights = [];
  for (let r = 0; r < rows; r += 1) {
    const slice = measured.slice(r * cols, (r + 1) * cols);
    rowHeights.push(Math.max(...slice.map((s) => s.h), 54));
  }

  let curY = yStart;
  const cardSvg = [];
  for (let r = 0; r < rows; r += 1) {
    const rh = rowHeights[r];
    for (let cIdx = 0; cIdx < cols; cIdx += 1) {
      const idx = r * cols + cIdx;
      if (idx >= measured.length) break;
      const m = measured[idx];
      const x = pad + cIdx * (cardW + gap);
      let ty = curY + 18;
      const parts = [
        `<g class="pic-card">`,
        `<rect x="${x}" y="${curY}" width="${cardW}" height="${rh}" rx="7" fill="var(--sheet, #FFFFFF)" stroke="var(--rule, #C9D2DD)" stroke-width="1.5"/>`,
      ];
      for (const l of m.lblLines) {
        parts.push(`<text x="${x + 10}" y="${ty}" font-size="10.5" font-weight="600" fill="var(--muted, #4A586B)">${escXml(l)}</text>`);
        ty += 14;
      }
      if (m.valLines.length) {
        ty += 4;
        for (const l of m.valLines) {
          parts.push(`<text x="${x + 10}" y="${ty}" font-size="13" font-weight="700" fill="var(--ink, #0E1A2B)">${escXml(l)}</text>`);
          ty += 16;
        }
      }
      if (m.detLines.length) {
        ty += 2;
        for (const l of m.detLines) {
          parts.push(`<text x="${x + 10}" y="${ty}" font-size="10" fill="var(--muted, #4A586B)">${escXml(l)}</text>`);
          ty += 13;
        }
      }
      parts.push(`</g>`);
      cardSvg.push(parts.join(''));
    }
    curY += rh + gap;
  }

  const capLines = caption ? wrapLabelLines(caption, width - pad * 2, 10.5, false) : [];
  const capH = capLines.length ? capLines.length * 14 + 8 : 0;
  const finalH = Math.max(vb.h, curY + 6 + capH);
  const headerSvg = titleLines.map((l, i) => (
    `<text x="${pad}" y="${pad + 14 + i * 17}" font-size="13" font-weight="700" fill="var(--ink, #0E1A2B)">${escXml(l)}</text>`
  )).join('');
  const capSvg = capLines.map((l, i) => (
    `<text x="${pad}" y="${curY + 12 + i * 14}" font-size="10.5" fill="var(--muted, #4A586B)">${escXml(l)}</text>`
  )).join('');
  return { vb: { x: 0, y: 0, w: width, h: finalH }, headerSvg, bodySvg: cardSvg.join(''), capSvg };
}

// Build complete, self-contained, XSS-safe SVG markup for a topology or dashboard scene.
export function buildPictureSvgMarkup(scene, opts = {}) {
  const safeScene = scene && typeof scene === 'object' ? scene : {};
  const baseVb = parseViewBox(safeScene.viewBox) || { ...DEFAULT_VB };
  const title = safeScene.title ? String(safeScene.title).trim() : '';
  const caption = safeScene.caption ? String(safeScene.caption).trim() : '';
  const alt = opts.alt || title || caption || 'Security diagram';
  const rawNodes = Array.isArray(safeScene.nodes) ? safeScene.nodes : [];
  const rawEdges = Array.isArray(safeScene.edges) ? safeScene.edges : Array.isArray(safeScene.links) ? safeScene.links : [];

  let vb;
  let headerSvg = '';
  let bodySvg = '';
  let capSvg = '';

  if (rawNodes.length > 0) {
    const layout = layoutTopology(rawNodes, rawEdges, safeScene.zones, baseVb, Boolean(title), false, false);
    vb = { ...layout.vb };
    const titleNeedW = title ? Math.ceil(estimateTextWidth(title, 13.5, true) + 36) : 0;
    if (titleNeedW > vb.w) vb.w = titleNeedW;
    if (title) {
      headerSvg = `<text x="18" y="26" font-size="13.5" font-weight="700" fill="var(--ink, #0E1A2B)">${escXml(title)}</text>`;
    }
    const legend = renderEdgeLegend(layout.edges, vb.w, layout.contentBottom + 10);
    bodySvg = `${renderZones(layout.zones)}${renderEdgeLines(layout.edges)}${renderNodes(layout.nodes)}${renderEdgePills(layout.edges)}${legend.svg}`;
    let footerY = layout.contentBottom + legend.height;
    if (caption) {
      const capLines = wrapLabelLines(caption, vb.w - 36, 10.5, false);
      const capStartY = footerY + 14;
      capSvg = capLines.map((l, i) => (
        `<text x="18" y="${capStartY + i * 15}" font-size="10.5" fill="var(--muted, #4A586B)">${escXml(l)}</text>`
      )).join('');
      footerY = capStartY + (capLines.length - 1) * 15 + 10;
    }
    vb.h = Math.max(vb.h, Math.ceil(footerY + 8));
  } else {
    const dash = renderDashboardSvg(safeScene, baseVb, title, caption);
    vb = dash.vb;
    headerSvg = dash.headerSvg;
    bodySvg = dash.bodySvg;
    capSvg = dash.capSvg;
  }

  const a11yAttrs = opts.decorative
    ? 'aria-hidden="true" focusable="false"'
    : `role="img" aria-label="${escXml(alt)}"`;
  const titleTag = opts.decorative ? '' : `<title>${escXml(alt)}</title>`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" class="sofos-picture-svg" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" width="${vb.w}" height="${vb.h}" ${a11yAttrs}>`,
    titleTag,
    `<rect x="${vb.x}" y="${vb.y}" width="${vb.w}" height="${vb.h}" rx="10" fill="var(--paper, #EDF1F5)" stroke="var(--rule, #C9D2DD)" stroke-width="1.2"/>`,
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
