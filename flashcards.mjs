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

// Convert a glossary entry into a flip-card object.
function toFlashcard(entry, preferAcronymFront = false) {
  const rawTerm = String(entry.term || '').trim();
  const cleanTerm = stripPortFromFront(rawTerm);
  const portStripped = cleanTerm !== rawTerm;
  const acronym = entry.acronym ? String(entry.acronym).trim() : '';
  const hasAcronym = Boolean(acronym);
  const sameAsAcronym = hasAcronym && cleanTerm.toLowerCase() === acronym.toLowerCase();

  const rawFront = preferAcronymFront && hasAcronym
    ? acronym
    : (hasAcronym && !sameAsAcronym ? `${acronym} — ${cleanTerm}` : cleanTerm);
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
    id: `card-${entry.id}`,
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

// Return true when a glossary entry belongs in the SY0-801 Acronyms deck.
function isAcronymEntry(entry) {
  return entry.category === 'acronym' || Boolean(entry.acronym && entry.acronym.trim());
}

// Return true when a glossary entry belongs in the Ports & Protocols deck.
function isPortEntry(entry) {
  if (entry.category === 'port') {
    return true;
  }
  const text = `${entry.term || ''} ${entry.plain_definition || ''}`;
  return PORT_NUMBER_RE.test(text);
}

// Return true when a glossary entry belongs in the Recovery & Risk Metrics deck.
function isMetricEntry(entry) {
  if (entry.category === 'metric') {
    return true;
  }
  const text = `${entry.term || ''} ${entry.acronym || ''} ${entry.plain_definition || ''}`;
  return METRIC_RE.test(text);
}

/**
 * Derive all rapid-drill flashcard decks directly from glossary.json entries.
 * @param {Array<object>} glossary Array of public glossary entries.
 * @returns {Array<object>} Deck descriptors with derived cards arrays.
 */
export function deriveDecks(glossary = []) {
  const list = Array.isArray(glossary) ? glossary : [];
  const decks = [
    {
      id: 'acronyms',
      title: 'SY0-801 Acronyms',
      description: 'Expand and define Security+ acronyms rapidly.',
      cards: list.filter(isAcronymEntry).map((e) => toFlashcard(e, true))
    },
    {
      id: 'ports',
      title: 'Ports & Protocols',
      description: 'Core network protocols, secure alternatives, and port numbers.',
      cards: list.filter(isPortEntry).map((e) => toFlashcard(e, false))
    },
    {
      id: 'metrics',
      title: 'Recovery & Risk Metrics',
      description: 'Quantitative risk, resilience, and recovery measurements.',
      cards: list.filter(isMetricEntry).map((e) => toFlashcard(e, false))
    }
  ];

  for (const domId of ['1', '2', '3', '4', '5']) {
    const domCards = list.filter((e) => String(e.domain) === domId).map((e) => toFlashcard(e, false));
    decks.push({
      id: `domain-${domId}`,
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
