/**
 * Auto-derived rapid-drill flashcard deck builder for Sofos.
 * Derives flip-card decks directly from glossary.json (SY0-801 Acronyms,
 * Ports & Protocols, Recovery & Risk Metrics, and domain-filtered drills)
 * without any separate cards.json asset.
 */

const PORT_NUMBER_RE = /\b(?:tcp|udp)\s*(?:\/\s*(?:tcp|udp)\s*)?(?:ports?\s*)?\d{1,5}\b|\bports?\s+\d{1,5}\b/i;
const METRIC_RE = /\b(rto|rpo|mttr|mtbf|mttf|mttd|mtd|ale|sle|aro|ef|av|bia|sla|slo|cvss|epss|kpi|kri|roi|tco|exposure factor|asset value|annualized|recovery time|recovery point|maximum tolerable downtime)\b/i;

const TRAILING_DASH_PORT_RE = /\s+[-–—]\s+(?:(?:tcp|udp)(?:\s*\/\s*(?:tcp|udp))?\s+)?(?:ports?\s+)?\d{1,5}(?:\s*[/,–-]\s*\d{1,5})*\s*$/i;
const TRAILING_PAREN_PORT_RE = /\s*\((?:(?:tcp|udp)(?:\s*\/\s*(?:tcp|udp))?\s+)?(?:ports?\s*)?\d{1,5}(?:\s*[/,–-]\s*\d{1,5})*\)\s*$/i;

/**
 * Strip trailing port numbers (e.g. "SSH (22)", "HTTPS - TCP 443",
 * "DHCP (UDP 67/68)") from flashcard front text so fronts do not spoil answers.
 * @param {string} text Raw term or card front text.
 * @returns {string} Front text without trailing port numbers.
 */
export function stripPortFromFront(text) {
  let out = String(text || '').trim();
  if (!out) return '';
  out = out.replace(TRAILING_DASH_PORT_RE, '').trim();
  out = out.replace(TRAILING_PAREN_PORT_RE, '').trim();
  return out || String(text || '').trim();
}

const DOMAIN_LABELS = {
  '1': 'Domain 1: General Security Concepts',
  '2': 'Domain 2: Threats, Vulnerabilities, and Mitigations',
  '3': 'Domain 3: Security Architecture',
  '4': 'Domain 4: Security Operations',
  '5': 'Domain 5: Security Program Management'
};

// Escape a literal string for safe insertion into a RegExp.
function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Convert a glossary entry into a flip-card object scoped to its deck.
function toFlashcard(entry, preferAcronymFront = false, deckId = '') {
  const rawTerm = String(entry.term || '').trim();
  const cleanTerm = stripPortFromFront(rawTerm);
  const portStripped = cleanTerm !== rawTerm;
  const acronym = entry.acronym ? String(entry.acronym).trim() : '';
  const hasAcronym = Boolean(acronym);
  const sameAsAcronym = hasAcronym && cleanTerm.toLowerCase() === acronym.toLowerCase();
  const acronymInTerm = hasAcronym && (
    sameAsAcronym
    || cleanTerm.toLowerCase().includes(`(${acronym.toLowerCase()})`)
    || new RegExp(`^${escapeRegExp(acronym)}(?:\\b|\\s|\\(|-)`, 'i').test(cleanTerm)
  );

  const rawFront = preferAcronymFront && hasAcronym
    ? acronym
    : (hasAcronym && !acronymInTerm ? `${acronym} — ${cleanTerm}` : cleanTerm);
  const front = stripPortFromFront(rawFront);

  const def = String(entry.plain_definition || '').trim();
  let back;
  if (preferAcronymFront && hasAcronym && !sameAsAcronym) {
    back = `${rawTerm}: ${def}`;
  } else if (portStripped && !def.toLowerCase().includes(rawTerm.toLowerCase())) {
    back = `${rawTerm} — ${def}`;
  } else {
    back = def;
  }

  return {
    id: deckId ? `card-${deckId}-${entry.id}` : `card-${entry.id}`,
    glossaryId: entry.id,
    front,
    back,
    acronym: acronym || null,
    term: rawTerm,
    domain: entry.domain ?? null,
    objective: entry.objective ?? null,
    scholarId: entry.scholar_id ?? null
  };
}

// Build a short, non-spoiling context qualifier to disambiguate colliding card fronts.
function buildFrontQualifier(entry) {
  const cleanLower = stripPortFromFront(entry?.term || '').toLowerCase();
  let role = '';
  if (/\bsubmission\b/.test(cleanLower)) role = 'Submission';
  else if (/\binsecure\b/.test(cleanLower)) role = 'Insecure';
  else if (/\bmalicious\b|\b-based\b/.test(cleanLower)) role = 'Threat Vector';
  else if (/\baddress\b/.test(cleanLower)) role = 'Addressing';
  else if (/\b1\.0\b|\b1\.1\b|\bdeprecated\b/.test(cleanLower)) role = 'Legacy Versions';
  else if (/\bproperty\b/.test(cleanLower)) role = 'Legal / Asset';
  else if (PORT_NUMBER_RE.test(String(entry?.term || ''))) role = 'Port';
  else if (entry?.category === 'port') role = 'Protocol';
  else if (entry?.category === 'acronym') role = 'Acronym';

  const scope = entry?.objective
    ? `Obj ${entry.objective}`
    : (entry?.domain ? `D${entry.domain}` : 'General');
  return role ? `${role}, ${scope}` : scope;
}

// Ensure every card in a deck has a unique front string by qualifying colliding fronts.
function disambiguateDeckFronts(cards, entriesById) {
  const counts = new Map();
  for (const c of cards) {
    const key = String(c.front || '').trim().toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const seenQualified = new Map();
  return cards.map((card) => {
    const key = String(card.front || '').trim().toLowerCase();
    if ((counts.get(key) || 0) <= 1) {
      return card;
    }
    const qual = buildFrontQualifier(entriesById.get(card.glossaryId));
    let candidate = `${card.front} (${qual})`;
    const candKey = candidate.toLowerCase();
    const prev = seenQualified.get(candKey) || 0;
    seenQualified.set(candKey, prev + 1);
    if (prev > 0) {
      candidate = `${card.front} (${qual} #${prev + 1})`;
    }
    return { ...card, front: candidate };
  });
}

// Return true when a glossary entry belongs in the SY0-801 Acronyms deck.
function isAcronymEntry(entry) {
  return entry.category === 'acronym' || Boolean(entry.acronym && entry.acronym.trim());
}

// Return true when a glossary entry references a concrete numeric port for Ports & Protocols.
function isPortEntry(entry) {
  const text = `${entry.term || ''} ${entry.plain_definition || ''}`;
  return PORT_NUMBER_RE.test(text);
}

// Return true when a glossary entry is a true metric (category or term/acronym match, never passing prose).
function isMetricEntry(entry) {
  if (entry.category === 'metric') {
    return true;
  }
  const text = `${entry.term || ''} ${entry.acronym || ''}`;
  return METRIC_RE.test(text);
}

/**
 * Derive all rapid-drill flashcard decks directly from glossary.json entries.
 * @param {Array<object>} glossary Array of public glossary entries.
 * @returns {Array<object>} Deck descriptors with derived cards arrays.
 */
export function deriveDecks(glossary = []) {
  const list = Array.isArray(glossary) ? glossary : [];
  const entriesById = new Map(list.map((e) => [e.id, e]));
  const decks = [
    {
      id: 'acronyms',
      title: 'SY0-801 Acronyms',
      description: 'Expand and define Security+ acronyms rapidly.',
      cards: disambiguateDeckFronts(
        list.filter(isAcronymEntry).map((e) => toFlashcard(e, true, 'acronyms')),
        entriesById,
      )
    },
    {
      id: 'ports',
      title: 'Ports & Protocols',
      description: 'Core network protocols, secure alternatives, and port numbers.',
      cards: disambiguateDeckFronts(
        list.filter(isPortEntry).map((e) => toFlashcard(e, false, 'ports')),
        entriesById,
      )
    },
    {
      id: 'metrics',
      title: 'Recovery & Risk Metrics',
      description: 'Quantitative risk, resilience, and recovery measurements.',
      cards: disambiguateDeckFronts(
        list.filter(isMetricEntry).map((e) => toFlashcard(e, false, 'metrics')),
        entriesById,
      )
    }
  ];

  for (const domId of ['1', '2', '3', '4', '5']) {
    const deckId = `domain-${domId}`;
    const domCards = disambiguateDeckFronts(
      list
        .filter((e) => String(e.domain) === domId)
        .map((e) => toFlashcard(e, false, deckId)),
      entriesById,
    );
    decks.push({
      id: deckId,
      title: DOMAIN_LABELS[domId],
      description: `Domain ${domId} terminology drill.`,
      domain: domId,
      cards: domCards
    });
  }

  return decks;
}

/**
 * Return the derived cards array for a specific deck ID.
 * @param {Array<object>} glossary Array of public glossary entries.
 * @param {string} deckId Target deck ID (e.g. 'acronyms', 'ports', 'metrics', 'domain-1').
 * @returns {Array<object>} Cards in the requested deck.
 */
export function getDeckCards(glossary = [], deckId = 'acronyms') {
  const decks = deriveDecks(glossary);
  const found = decks.find((d) => d.id === deckId);
  return found ? found.cards : [];
}
