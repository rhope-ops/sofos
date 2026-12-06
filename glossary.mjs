/**
 * Glossary search and filtering engine for Sofos.
 * Filters entries across Domains D1..D5 plus standalone acronyms (domain: null)
 * by text query, domain, and category, and groups entries alphabetically.
 */

const TRAILING_DASH_PORT_RE = /\s+[-–—]\s+(?:(?:tcp|udp)(?:\s*\/\s*(?:tcp|udp))?\s+)?(?:ports?\s+)?\d{1,5}(?:\s*[/,–-]\s*\d{1,5})*\s*$/i;
const TRAILING_PAREN_PORT_RE = /\s*\((?:(?:tcp|udp)(?:\s*\/\s*(?:tcp|udp))?\s+)?(?:ports?\s*)?\d{1,5}(?:\s*[/,–-]\s*\d{1,5})*\)\s*$/i;

// Normalize text for case-insensitive search matching.
function norm(text) {
  return String(text || '').trim().toLowerCase();
}

// Escape a literal string for safe insertion into a RegExp.
function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Split any trailing port annotation (e.g. " - TCP 443", " (22)", " (UDP 67/68)") from a glossary term.
export function splitTrailingPort(text) {
  const raw = String(text || '').trim();
  if (!raw) return { base: '', portSuffix: '' };
  let base = raw.replace(TRAILING_DASH_PORT_RE, '').trim();
  base = base.replace(TRAILING_PAREN_PORT_RE, '').trim();
  if (!base || base === raw) return { base: raw, portSuffix: '' };
  return { base, portSuffix: raw.slice(base.length) };
}

/**
 * Strip trailing port numbers (e.g. "SSH (22)", "HTTPS - TCP 443",
 * "DHCP (UDP 67/68)") from flashcard front text so fronts do not spoil answers.
 * @param {string} text Raw term or card front text.
 * @returns {string} Front text without trailing port numbers.
 */
export function stripPortFromFront(text) {
  return splitTrailingPort(text).base;
}

// Return true when text contains token (or its exact-case plural + 's') on alphanumeric boundaries.
export function hasAcronymToken(text, token) {
  const src = String(text || '');
  const tok = String(token || '').trim();
  if (!src || !tok) return false;
  const esc = escapeRegExp(tok);
  return new RegExp(`(?<![A-Za-z0-9])${esc}(?![A-Za-z0-9])`, 'i').test(src)
    || new RegExp(`(?<![A-Za-z0-9])${esc}s(?![A-Za-z0-9])`).test(src);
}

// Return true when cleanTerm already embeds or equals the given acronym.
export function acronymInTerm(cleanTerm, acronym) {
  const term = String(cleanTerm || '').trim();
  const acr = String(acronym || '').trim();
  if (!acr) return true;
  if (!term) return false;
  if (term.toLowerCase() === acr.toLowerCase() || hasAcronymToken(term, acr)) return true;
  const parts = acr.split(/[\s/]+/).filter(Boolean);
  return parts.length > 1 && parts.every((p) => hasAcronymToken(term, p));
}

// Insert (ACRONYM) onto base without creating nested or awkward trailing parentheticals.
export function appendAcronymCleanly(base, acronym) {
  const cleanBase = String(base || '').trim();
  const acr = String(acronym || '').trim().replace(/^\((.+)\)$/, '$1').trim();
  if (!cleanBase) return acr;
  if (!acr) return cleanBase;
  const m = /^(.*?)(\([^()]+\))$/.exec(cleanBase);
  if (m && m[1].trim()) {
    return `${m[1].trim()} (${acr}) ${m[2]}`;
  }
  return `${cleanBase} (${acr})`;
}

// Format a glossary entry title as "Full Term (ACRONYM)" (retaining trailing port unless stripPort is true).
export function formatGlossaryTitle(entry, opts = {}) {
  const rawTerm = String(entry?.term || '').trim();
  const { base, portSuffix } = splitTrailingPort(rawTerm);
  const acr = entry?.acronym ? String(entry.acronym).trim() : '';
  if (!base) return acr;
  const withAcr = acr && !acronymInTerm(base, acr) ? appendAcronymCleanly(base, acr) : base;
  return opts.stripPort ? withAcr : `${withAcr}${portSuffix}`;
}

// Remove redundant "(ACRONYM)" from a clean title for Acronyms deck backs while preserving "(ACR)-based" hyphens.
export function stripAcronymFromTitle(cleanTerm, acronym) {
  const term = String(cleanTerm || '').trim();
  const acr = String(acronym || '').trim();
  if (!term || !acr) return term;
  const esc = escapeRegExp(acr);
  const out = term
    .replace(new RegExp(`\\s*\\(${esc}\\)(?!-)`, 'gi'), '')
    .replace(new RegExp(`\\s*\\(${esc}s\\)(?!-)`, 'g'), '')
    .replace(new RegExp(`\\(${esc}\\s*[;,/]\\s*`, 'gi'), '(')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!out || out.startsWith('(')) return term;
  return out;
}

// Compute the displayed starting letter ('#' or 'A'..'Z') for a formatted glossary title.
export function glossaryHeadingLetter(entry) {
  const ch = String(formatGlossaryTitle(entry) || '#').trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(ch) ? ch : '#';
}

/**
 * Filter glossary entries by query string, domain ('all'|'1'..'5'|'standalone'),
 * and optional category ('all'|'acronym'|'port'|'metric'|'term').
 * @param {Array<object>} entries Glossary entries from glossary.json.
 * @param {object} opts Filter options { query, domain, category }.
 * @returns {Array<object>} Filtered and alphabetically sorted entries.
 */
export function filterGlossary(entries = [], opts = {}) {
  const query = norm(opts.query);
  const domain = opts.domain || 'all';
  const category = opts.category || 'all';

  const filtered = (entries || []).filter((entry) => {
    if (domain === 'standalone') {
      if (entry.domain !== null && entry.domain !== undefined && entry.domain !== '') {
        return false;
      }
    } else if (domain !== 'all') {
      if (String(entry.domain) !== String(domain)) {
        return false;
      }
    }
    if (category !== 'all' && (entry.category || 'term') !== category) {
      return false;
    }
    if (!query) {
      return true;
    }
    const haystack = [
      entry.term,
      formatGlossaryTitle(entry),
      entry.acronym,
      entry.plain_definition,
      entry.objective
    ].map(norm).join(' ');
    return haystack.includes(query);
  });

  return filtered.sort((a, b) => norm(formatGlossaryTitle(a)).localeCompare(norm(formatGlossaryTitle(b))));
}

/**
 * Find a single glossary entry by ID, acronym, or exact term (case-insensitive).
 * @param {Array<object>} entries Glossary entries.
 * @param {string} idOrTerm Entry ID, acronym, or term.
 * @returns {object|null} Matching entry or null.
 */
export function findGlossaryEntry(entries = [], idOrTerm = '') {
  const needle = norm(idOrTerm);
  if (!needle) {
    return null;
  }
  return (entries || []).find((e) => (
    norm(e.id) === needle
    || norm(e.acronym) === needle
    || norm(e.term) === needle
    || norm(formatGlossaryTitle(e)) === needle
    || norm(formatGlossaryTitle(e, { stripPort: true })) === needle
  )) || null;
}

/**
 * Group glossary entries by their starting uppercase letter (or '#' for digits/symbols).
 * @param {Array<object>} entries Filtered glossary entries.
 * @returns {Array<{letter: string, entries: Array<object>}>} Grouped sections.
 */
export function groupGlossaryByLetter(entries = []) {
  const map = new Map();
  for (const entry of entries || []) {
    const letter = glossaryHeadingLetter(entry);
    if (!map.has(letter)) {
      map.set(letter, []);
    }
    map.get(letter).push(entry);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([letter, list]) => ({ letter, entries: list }));
}
