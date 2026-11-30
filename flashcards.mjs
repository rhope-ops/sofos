/**
 * Auto-derived rapid-drill flashcard deck builder for Sofos.
 * Derives flip-card decks directly from glossary.json (SY0-801 Acronyms,
 * Ports & Protocols, Recovery & Risk Metrics, and domain-filtered drills)
 * without any separate cards.json asset.
 */

const PORT_PROTOCOL_RE = /\b(port|tcp|udp|protocol|https?|ssh|rdp|dns|dhcp|snmp|ldap|kerberos|tls|ipsec|smb|smtp|imap|pop3|ntp|syslog|radius|tacacs|sftp|ftps|icmp|bgp|ospf|sip|srtp|mqtt)\b/i;
const METRIC_RE = /\b(rto|rpo|mttr|mtbf|mttf|mttd|ale|sle|aro|ef|bia|sla|slo|cvss|epss|kpi|kri|roi|tco|exposure factor|annualized|recovery time|recovery point)\b/i;

const DOMAIN_LABELS = {
  '1': 'Domain 1: General Security Concepts',
  '2': 'Domain 2: Threats, Vulnerabilities, and Mitigations',
  '3': 'Domain 3: Security Architecture',
  '4': 'Domain 4: Security Operations',
  '5': 'Domain 5: Security Program Management'
};

// Convert a glossary entry into a flip-card object.
function toFlashcard(entry, preferAcronymFront = false) {
  const hasAcronym = Boolean(entry.acronym && entry.acronym.trim());
  const front = preferAcronymFront && hasAcronym
    ? entry.acronym.trim()
    : (hasAcronym && entry.term !== entry.acronym ? `${entry.acronym} — ${entry.term}` : entry.term);
  const back = preferAcronymFront && hasAcronym
    ? `${entry.term}: ${entry.plain_definition}`
    : entry.plain_definition;
  return {
    id: `card-${entry.id}`,
    glossaryId: entry.id,
    front,
    back,
    acronym: entry.acronym || null,
    term: entry.term,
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
  const text = `${entry.term || ''} ${entry.acronym || ''} ${entry.plain_definition || ''}`;
  return PORT_PROTOCOL_RE.test(text);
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
