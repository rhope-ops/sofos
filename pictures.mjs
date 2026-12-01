/**
 * Sofos scene validator and normalizer for topology and dashboard diagrams.
 * Mirrors scripts/item_lint.py canonical scene rules while gracefully supporting
 * legacy pilot links and tiles structures, and re-exports renderPictureSvg.
 */

import { parseViewBox, renderPictureSvg, buildPictureSvgMarkup } from './pictures-svg.mjs';

const CANONICAL_KEYS = new Set([
  'title', 'viewBox', 'nodes', 'edges', 'zones', 'panels', 'metrics', 'caption',
  'layout', 'steps', 'layers', 'columns', 'rows', 'actors', 'messages', 'formula', 'items',
]);
const DIAGRAM_LAYOUTS = new Set([
  'flow', 'layers', 'matrix', 'compare', 'timeline', 'formula', 'handshake', 'lifecycle',
]);
const LEGACY_KEYS = new Set(['links', 'tiles']);

const CANONICAL_NODE_TYPES = new Set([
  'host', 'server', 'router', 'switch', 'firewall', 'cloud', 'user', 'attacker',
  'sensor', 'siem', 'db', 'gateway', 'proxy', 'waf', 'ids', 'ips', 'vpn',
  'endpoint', 'subnet', 'zone', 'service', 'storage', 'client', 'appliance',
]);
const LEGACY_NODE_TYPES = new Set([
  'clients', 'workstation', 'pc', 'laptop', 'internet', 'dmz', 'lan', 'wan',
  'idps', 'controller', 'directory', 'ca', 'dns', 'mail', 'web', 'app', 'database',
]);
const EDGE_STYLES = new Set(['solid', 'dashed', 'dotted', 'alert', 'encrypted']);

// Validate scene nodes for canonical coordinates/types or legacy pilot node shapes.
function validateNodes(nodes, vb, isLegacy) {
  const errors = [];
  const ids = new Set();
  if (!Array.isArray(nodes)) {
    return { errors: ['nodes must be an array'], ids };
  }
  for (let i = 0; i < nodes.length; i += 1) {
    const nd = nodes[i];
    if (!nd || typeof nd !== 'object') {
      errors.push(`node[${i}] must be an object`);
      continue;
    }
    const id = nd.id;
    if (typeof id !== 'string' || !id.trim()) {
      errors.push(`node[${i}] missing non-empty id`);
    } else if (ids.has(id)) {
      errors.push(`duplicate node id: ${id}`);
    } else {
      ids.add(id);
    }
    validateSingleNode(nd, i, vb, isLegacy, errors);
  }
  return { errors, ids };
}

// Validate label, type, and coordinates for a single scene node.
function validateSingleNode(nd, idx, vb, isLegacy, errors) {
  const tag = nd.id || idx;
  if (typeof nd.label !== 'string' || nd.label.trim().length < 1 || nd.label.trim().length > 64) {
    errors.push(`node ${tag}: label must be 1..64 chars`);
  }
  const allowedTypes = isLegacy ? new Set([...CANONICAL_NODE_TYPES, ...LEGACY_NODE_TYPES]) : CANONICAL_NODE_TYPES;
  if (!allowedTypes.has(nd.type)) {
    errors.push(`node ${tag}: unsupported type ${String(nd.type)}`);
  }
  const hasCoords = nd.x !== undefined || nd.y !== undefined;
  if (!isLegacy || hasCoords) {
    if (typeof nd.x !== 'number' || typeof nd.y !== 'number' || !Number.isFinite(nd.x) || !Number.isFinite(nd.y)) {
      errors.push(`node ${tag}: x and y must be numeric`);
    } else if (nd.x < vb.x || nd.x > vb.x + vb.w || nd.y < vb.y || nd.y > vb.y + vb.h) {
      errors.push(`node ${tag}: (${nd.x}, ${nd.y}) outside viewBox`);
    }
  }
}

// Validate topology edges or legacy pilot links against known node IDs.
function validateEdges(edges, nodeIds, fieldName) {
  const errors = [];
  if (!Array.isArray(edges)) {
    return [`${fieldName} must be an array`];
  }
  for (let i = 0; i < edges.length; i += 1) {
    const ed = edges[i];
    if (!ed || typeof ed !== 'object') {
      errors.push(`${fieldName}[${i}] must be an object`);
      continue;
    }
    if (!nodeIds.has(ed.from) || !nodeIds.has(ed.to)) {
      errors.push(`${fieldName}[${i}]: from/to must reference existing node IDs`);
    } else if (ed.from === ed.to) {
      errors.push(`${fieldName}[${i}]: self-loop on ${ed.from}`);
    }
    if (ed.label !== undefined && typeof ed.label !== 'string') {
      errors.push(`${fieldName}[${i}]: label must be a string`);
    }
    if (ed.style !== undefined && !EDGE_STYLES.has(ed.style)) {
      errors.push(`${fieldName}[${i}]: unsupported style ${String(ed.style)}`);
    }
  }
  return errors;
}

// Validate dashboard panels, metrics, and legacy pilot tiles arrays.
function validateDashboard(scene) {
  const errors = [];
  if (scene.panels !== undefined) {
    if (!Array.isArray(scene.panels)) {
      errors.push('dashboard panels must be an array');
    } else {
      for (const p of scene.panels) {
        if (!p || typeof p !== 'object' || !(p.title || p.label)) {
          errors.push('dashboard panel must be an object with title or label');
        }
      }
    }
  }
  for (const key of ['metrics', 'tiles']) {
    if (scene[key] === undefined) {
      continue;
    }
    if (!Array.isArray(scene[key])) {
      errors.push(`dashboard ${key} must be an array`);
    } else {
      for (const m of scene[key]) {
        if (!m || typeof m !== 'object' || !m.label || m.value === undefined) {
          errors.push(`dashboard ${key} entry must have label and value`);
        }
      }
    }
  }
  return errors;
}

// Validate structured diagram template scene payloads.
function validateDiagram(scene) {
  const errors = [];
  const layout = scene.layout;
  if (!DIAGRAM_LAYOUTS.has(layout)) {
    return [`diagram scene requires layout in ${[...DIAGRAM_LAYOUTS].join(', ')}`];
  }
  if ((layout === 'flow' || layout === 'timeline' || layout === 'lifecycle') && (!Array.isArray(scene.steps) || !scene.steps.length)) {
    errors.push(`${layout} diagram requires non-empty steps array`);
  } else if (layout === 'layers' && (!Array.isArray(scene.layers) || !scene.layers.length)) {
    errors.push('layers diagram requires non-empty layers array');
  } else if (layout === 'matrix') {
    if (!Array.isArray(scene.columns) || !scene.columns.length) errors.push('matrix diagram requires non-empty columns array');
    if (!Array.isArray(scene.rows) || !scene.rows.length) errors.push('matrix diagram requires non-empty rows array');
  } else if (layout === 'compare' && (!Array.isArray(scene.columns) || scene.columns.length < 2)) {
    errors.push('compare diagram requires at least 2 columns');
  } else if (layout === 'formula' && (!scene.formula || typeof scene.formula !== 'object' || !scene.formula.lhs || !scene.formula.rhs)) {
    errors.push('formula diagram requires formula object with lhs and rhs');
  } else if (layout === 'handshake') {
    if (!Array.isArray(scene.actors) || scene.actors.length < 2) errors.push('handshake diagram requires at least 2 actors');
    if (!Array.isArray(scene.messages) || !scene.messages.length) errors.push('handshake diagram requires non-empty messages array');
  }
  return errors;
}

// Validate a canonical, diagram, or legacy pilot scene object and return an array of error strings.
export function pictureProblem(scene, kind) {
  if (!scene || typeof scene !== 'object' || Array.isArray(scene)) {
    return ['scene must be an object'];
  }
  const errors = [];
  const keys = Object.keys(scene);
  const isLegacy = keys.includes('links') || keys.includes('tiles');
  for (const k of keys) {
    if (!CANONICAL_KEYS.has(k) && !LEGACY_KEYS.has(k)) {
      errors.push(`unknown scene key: ${k}`);
    }
  }
  const vb = parseViewBox(scene.viewBox);
  if (!vb) {
    errors.push('invalid viewBox');
  }
  const safeVb = vb || { x: 0, y: 0, w: 480, h: 280 };
  let nodeIds = new Set();
  if (scene.nodes !== undefined) {
    const res = validateNodes(scene.nodes, safeVb, isLegacy);
    errors.push(...res.errors);
    nodeIds = res.ids;
  }
  if (scene.edges !== undefined) {
    errors.push(...validateEdges(scene.edges, nodeIds, 'edges'));
  }
  if (scene.links !== undefined) {
    errors.push(...validateEdges(scene.links, nodeIds, 'links'));
  }
  errors.push(...validateDashboard(scene));
  if (kind === 'topology' && (!Array.isArray(scene.nodes) || scene.nodes.length === 0)) {
    errors.push('topology scene requires non-empty nodes');
  }
  if (kind === 'dashboard' && !scene.panels?.length && !scene.metrics?.length && !scene.tiles?.length && !scene.nodes?.length) {
    errors.push('dashboard scene requires panels, metrics, tiles, or nodes');
  }
  if (kind === 'diagram' || scene.layout !== undefined) {
    errors.push(...validateDiagram(scene));
  }
  return errors;
}

export { renderPictureSvg, buildPictureSvgMarkup };
