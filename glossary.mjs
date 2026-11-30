/**
 * Glossary search and filtering engine for Sofos.
 * Filters entries across Domains D1..D5 plus standalone acronyms (domain: null)
 * by text query, domain, and category, and groups entries alphabetically.
 */

// Normalize text for case-insensitive search matching.
function norm(text) {
  return String(text || '').trim().toLowerCase();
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
      entry.acronym,
      entry.plain_definition,
      entry.objective
    ].map(norm).join(' ');
    return haystack.includes(query);
  });

  return filtered.sort((a, b) => norm(a.term).localeCompare(norm(b.term)));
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
    norm(e.id) === needle || norm(e.acronym) === needle || norm(e.term) === needle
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
    const ch = String(entry.term || '#').trim().charAt(0).toUpperCase();
    const letter = /[A-Z]/.test(ch) ? ch : '#';
    if (!map.has(letter)) {
      map.set(letter, []);
    }
    map.get(letter).push(entry);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([letter, list]) => ({ letter, entries: list }));
}
