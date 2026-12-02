/**
 * 6-Tab SY0-801 Cheat Sheet Hub (D-6A / F-21) for Sofos.
 * Curated, offline-ready reference tables covering Ports & Protocols,
 * Cryptography & PKI, Security Controls, Access Control Models, Risk & Recovery
 * Formulas, and CLI & Log Commands with instant filtering and print support.
 */

const CHEATSHEET_TABS = [
  {
    id: 'ports',
    label: 'Ports & Protocols',
    subtitle: 'Common SY0-801 TCP/UDP ports and cleartext vs. encrypted pairs.',
    refLabel: 'Ref: IANA Service Name & Port Registry; RFC 4253 (SSH), RFC 8484 (DoH), RFC 9110 (HTTP)',
    columns: ['Port(s)', 'Protocol', 'Transport', 'Security / Pair', 'Exam Role'],
    rows: [
      ['20 / 21', 'FTP', 'TCP', 'Cleartext (use SFTP 22 or FTPS 989/990)', 'Legacy file transfer: 20 data, 21 control'],
      ['22', 'SSH / SCP / SFTP', 'TCP', 'Encrypted (replaces Telnet 23, FTP 21)', 'Secure remote shell, tunneling, and file transfer'],
      ['23', 'Telnet', 'TCP', 'Cleartext (replace with SSH 22)', 'Unencrypted remote terminal; exposes credentials'],
      ['25 / 465 / 587', 'SMTP / SMTPS / Submission', 'TCP', 'Cleartext 25; TLS on 465 & 587 (STARTTLS)', 'Mail relay (25) and authenticated client submission (587)'],
      ['49', 'TACACS+', 'TCP', 'Encrypted (full packet)', 'Centralized network device AAA; separates A/A/A'],
      ['53 / 853 / 443', 'DNS / DoT / DoH', 'UDP/TCP', 'Cleartext 53; Encrypted DoT (853) & DoH (443)', 'Name resolution; TCP 53 for zone transfers & large replies'],
      ['67 / 68', 'DHCP', 'UDP', 'Cleartext (protect with DHCP snooping)', 'Dynamic IP lease assignment (67 server, 68 client)'],
      ['69', 'TFTP', 'UDP', 'Cleartext (no authentication)', 'Lightweight PXE boot images and network device configs'],
      ['80 / 443', 'HTTP / HTTPS', 'TCP', 'Cleartext 80 vs. TLS-encrypted 443', 'Web traffic; enforce HTTPS + HSTS'],
      ['88', 'Kerberos', 'TCP/UDP', 'Encrypted tickets (symmetric KDC)', 'Active Directory SSO authentication and TGT/TGS issuance'],
      ['110 / 995', 'POP3 / POP3S', 'TCP', 'Cleartext 110 vs. TLS 995', 'Downloads mail from server to client'],
      ['123', 'NTP', 'UDP', 'Cleartext (use NTS or symmetric auth)', 'Clock sync for Kerberos, TLS certs, and SIEM log correlation'],
      ['137–139 / 445', 'NetBIOS / SMB', 'TCP/UDP', 'SMBv3 supports encryption; block at edge', 'Windows file/printer sharing and lateral movement target'],
      ['143 / 993', 'IMAP / IMAPS', 'TCP', 'Cleartext 143 vs. TLS 993', 'Server-synchronized email access across devices'],
      ['161 / 162', 'SNMP / Traps', 'UDP', 'v1/v2c cleartext vs. v3 AuthPriv encrypted', 'Device monitoring (161 queries, 162 unsolicited traps)'],
      ['389 / 636', 'LDAP / LDAPS', 'TCP', 'Cleartext 389 (or StartTLS) vs. TLS 636', 'Directory queries and authentication (AD / OpenLDAP)'],
      ['514 / 6514', 'Syslog / Syslog-TLS', 'UDP / TCP', 'Cleartext UDP 514 vs. TLS TCP 6514', 'Centralized log forwarding to SIEM collectors'],
      ['1433 / 3306 / 5432', 'MSSQL / MySQL / PostgreSQL', 'TCP', 'Enforce TLS; never expose to Internet', 'Relational database listeners (MS SQL, MySQL, Postgres)'],
      ['1701 / 1723 / 500 / 4500', 'L2TP / PPTP / IKE / IPsec NAT-T', 'UDP / TCP', 'IPsec (500/4500) encrypted; PPTP (1723) weak', 'VPN tunneling and IKE key negotiation across NAT'],
      ['1812 / 1813', 'RADIUS', 'UDP', 'Encrypts password only (legacy 1645/1646)', 'Network access AAA (802.1X, Wi-Fi Enterprise, VPN)'],
      ['3389', 'RDP', 'TCP/UDP', 'Encrypted (enforce NLA, VPN, and MFA)', 'Windows Remote Desktop Protocol administration'],
    ],
  },
  {
    id: 'crypto',
    label: 'Cryptography & PKI',
    subtitle: 'Symmetric/asymmetric algorithms, block modes, hashing, KDFs, TLS 1.3, and PKI.',
    refLabel: 'Ref: NIST FIPS 197 (AES), SP 800-38D (GCM), FIPS 180-4 (SHA), RFC 8446 (TLS 1.3), RFC 5280 (PKI)',
    columns: ['Category', 'Mechanism / Term', 'Key / Output', 'Properties & Exam Notes'],
    rows: [
      ['Symmetric', 'AES', '128 / 192 / 256-bit', 'NIST standard block cipher (128-bit block); fast for bulk data at rest/transit'],
      ['Symmetric', 'ChaCha20', '256-bit', 'High-speed stream cipher; paired with Poly1305 for AEAD in TLS 1.3'],
      ['Block Mode', 'GCM (AEAD)', 'Nonce + Auth Tag', 'Provides confidentiality and integrity/authenticity in one pass; never reuse nonce'],
      ['Block Mode', 'CBC', 'IV + Chaining', 'Hides plaintext patterns via XOR with prior ciphertext; needs separate HMAC'],
      ['Block Mode', 'ECB', 'No IV', 'Insecure: identical plaintext blocks produce identical ciphertext blocks'],
      ['Asymmetric', 'RSA', '2048–4096-bit', 'Based on integer factorization; used for digital signatures and legacy key transport'],
      ['Asymmetric', 'ECC (ECDSA / Ed25519)', '256–384-bit', 'Equivalent security to RSA-3072+ with much smaller keys and faster handshakes'],
      ['Key Exchange', 'DH / ECDHE', 'Ephemeral keys', 'Establishes shared session key over untrusted channel; ECDHE gives Perfect Forward Secrecy'],
      ['Hashing', 'SHA-256 / SHA-3', '256–512-bit', 'One-way collision-resistant integrity digests; avoid MD5 and SHA-1 (broken)'],
      ['KDF / Passwords', 'Argon2id / bcrypt / PBKDF2', 'Salted + work factor', 'Key stretching slows offline brute-force; Argon2id adds memory-hardness against GPUs'],
      ['Transport', 'TLS 1.3', '1-RTT, AEAD only', 'Mandates PFS (ECDHE), removes RSA key exchange, CBC, RC4, SHA-1, and renegotiation'],
      ['PKI Issuance', 'CSR & CA', 'X.509 certificate', 'Requester sends public key + identity in CSR; trusted CA signs cert with CA private key'],
      ['PKI Scope', 'SAN (Subject Alternative Name)', 'DNS / IP entries', 'Lists multiple hostnames/domains protected by one X.509 certificate'],
      ['PKI Revocation', 'CRL', 'Signed list', 'Periodic CA-published list of revoked cert serial numbers; can lag until refresh'],
      ['PKI Revocation', 'OCSP & OCSP Stapling', 'Real-time status', 'OCSP queries CA responder live; Stapling has the server deliver a CA-signed cached response'],
      ['PKI Hardening', 'Certificate Pinning', 'Pinned key/hash', 'Client rejects certs that do not match an expected public key or CA hash (mitigates rogue CAs)'],
    ],
  },
  {
    id: 'controls',
    label: 'Security Controls',
    subtitle: 'Category (Technical, Managerial, Operational, Physical) × Type matrix.',
    refLabel: 'Ref: NIST SP 800-53 Rev. 5 (Control Families); NIST CSF 2.0',
    columns: ['Category', 'Preventive', 'Detective', 'Corrective', 'Deterrent', 'Compensating', 'Directive'],
    rows: [
      [
        'Technical (Logical)',
        'Firewall, IPS, MFA, RBAC, disk encryption',
        'IDS, SIEM alerts, FIM, EDR telemetry',
        'Auto-quarantine, endpoint patching, backup restore',
        'Login warning banner, account lockout notice',
        'WAF virtual patch for unpatchable legacy app',
        'OS GPO / MDM baseline configuration rules',
      ],
      [
        'Managerial (Admin)',
        'Separation of duties, background checks, risk assessment',
        'Security audits, access reviews, vulnerability assessments',
        'Incident response plan update, disciplinary action',
        'Acceptable use policy sanctions, NDA penalties',
        'Dual-control sign-off when RBAC cannot split a role',
        'Security policies, standards, SLAs, compliance mandates',
      ],
      [
        'Operational',
        'Security awareness training, change control board',
        'SOC log review, phishing simulations, tabletop exercises',
        'IR containment & eradication runbooks, DR failover',
        'Mandatory annual recertification, audit notices',
        'Manual log inspection when SIEM agent is unsupported',
        'Standard operating procedures (SOPs), playbooks',
      ],
      [
        'Physical',
        'Badge readers, access control vestibule, bollards, locks',
        'CCTV cameras, motion sensors, visitor sign-in logs',
        'Fire suppression, lock replacement, guard dispatch',
        'Fences, warning signs, bright perimeter lighting',
        'Security guard posted while badge reader is repaired',
        'Posted restricted-area and badge-display signs',
      ],
    ],
  },
  {
    id: 'access',
    label: 'Access Control Models',
    subtitle: 'Authorization models, Zero Trust architecture, AAA, and identity federation.',
    refLabel: 'Ref: NIST SP 800-162 (ABAC), SP 800-207 (Zero Trust), SP 800-63B (Identity), RFC 6749 (OAuth 2.0)',
    columns: ['Group', 'Model / Protocol', 'Core Mechanism', 'Best Fit & Exam Cue'],
    rows: [
      ['Access Model', 'MAC (Mandatory)', 'OS enforces security labels vs. user clearance', 'Classified/military systems; users cannot change permissions'],
      ['Access Model', 'DAC (Discretionary)', 'Resource owner sets ACLs and shares access', 'Standard OS file shares; flexible but prone to permission creep'],
      ['Access Model', 'RBAC (Role-Based)', 'Permissions tied to job roles, not individuals', 'Enterprise onboarding/offboarding; enforces least privilege at scale'],
      ['Access Model', 'ABAC (Attribute-Based)', 'Dynamic rules on user, resource, action, and context', 'Fine-grained cloud policies (time, geo, device posture, department)'],
      ['Access Model', 'RuBAC (Rule-Based)', 'Admin-defined conditional allow/deny rules', 'Firewall ACLs, NAC rules, or time-of-day login restrictions'],
      ['Zero Trust', 'PDP (PE + PA)', 'Policy Engine decides; Policy Admin signals path', 'Control plane evaluates every per-session request dynamically'],
      ['Zero Trust', 'PEP (Enforcement Point)', 'Gateway/agent enables, monitors, and terminates session', 'Data plane sits inline; never grants implicit network trust'],
      ['AAA', 'Identification', 'User claims an identity (username, badge ID)', 'First step; uniquely names the subject without proving it'],
      ['AAA', 'Authentication', 'Proves identity (know / have / are factors)', 'MFA combines 2+ distinct factor categories'],
      ['AAA', 'Authorization', 'Determines allowed actions after authentication', 'Enforces RBAC/ABAC/ACL decisions on resources'],
      ['AAA', 'Accounting', 'Logs sessions, actions, and timestamps', 'Supports auditing, non-repudiation, and forensic timelines'],
      ['Federation', 'SAML 2.0', 'XML assertions signed by IdP for Service Provider', 'Enterprise browser SSO across organizational boundaries'],
      ['Federation', 'OAuth 2.0', 'Scoped bearer access tokens (delegated authorization)', 'Grants an app limited API access without sharing user password'],
      ['Federation', 'OpenID Connect (OIDC)', 'Identity layer on OAuth 2.0 using JWT ID tokens', 'Modern web/mobile SSO authentication + profile claims'],
      ['Enterprise SSO', 'Kerberos', 'KDC issues TGT (AS) and service tickets (TGS)', 'Symmetric ticket-based AD SSO; requires synchronized clocks (NTP)'],
    ],
  },
  {
    id: 'formulas',
    label: 'Risk & Recovery Formulas',
    subtitle: 'Quantitative risk math, reliability/recovery targets, sites, and backups.',
    refLabel: 'Ref: NIST SP 800-30 Rev. 1 (Risk Assessment); NIST SP 800-34 Rev. 1 (Contingency Planning)',
    columns: ['Topic', 'Metric / Type', 'Formula / Rule', 'Meaning & Exam Distinction'],
    rows: [
      ['Quantitative Risk', 'SLE', 'SLE = AV × EF', 'Single Loss Expectancy = Asset Value × Exposure Factor (0–100%)'],
      ['Quantitative Risk', 'ALE', 'ALE = SLE × ARO', 'Annualized Loss Expectancy = SLE × Annualized Rate of Occurrence'],
      ['Quantitative Risk', 'ARO', 'Events / Year', 'Expected frequency per year (e.g., once in 5 years = 0.2)'],
      ['Quantitative Risk', 'Control Value', 'ALE(before) − ALE(after) − Cost', 'Control is cost-effective when annual savings exceed annual cost'],
      ['Recovery Target', 'RTO', 'Max tolerable downtime', 'How quickly a system must be restored after an outage'],
      ['Recovery Target', 'RPO', 'Max tolerable data loss', 'Maximum age of data loss (sets required backup/replication interval)'],
      ['Reliability', 'MTTR', 'Total Repair Time / Failures', 'Mean Time to Repair — average time to fix a failed component'],
      ['Reliability', 'MTBF', 'Total Uptime / Failures', 'Mean Time Between Failures — average uptime for repairable systems'],
      ['Reliability', 'MTTF', 'Total Lifespan / Units', 'Mean Time to Failure — average lifetime for non-repairable parts'],
      ['Recovery Site', 'Cold Site', 'Space + power/HVAC only', 'Lowest cost, slowest activation (days–weeks); must ship & install gear'],
      ['Recovery Site', 'Warm Site', 'Hardware + network ready', 'Moderate cost/time (hours–days); restore latest backups to cut over'],
      ['Recovery Site', 'Hot Site', 'Live mirrored systems + data', 'Highest cost, fastest failover (minutes); near-zero RTO/RPO'],
      ['Backup Type', 'Full Backup', 'Copies all data; clears bit', 'Slowest backup, most storage; fastest single-step restore'],
      ['Backup Type', 'Differential', 'Changes since last Full; keeps bit', 'Grows daily; restore needs only Last Full + Latest Differential'],
      ['Backup Type', 'Incremental', 'Changes since last backup; clears bit', 'Fastest backup, least storage; restore needs Full + every Incremental in order'],
    ],
  },
  {
    id: 'cli',
    label: 'CLI & Log Commands',
    subtitle: 'Essential Linux and Windows security inspection commands and log queries.',
    refLabel: 'Ref: OpenSSL Docs; Linux man-pages (ss, tcpdump, nft, chmod); Microsoft Learn (wevtutil, icacls, gpresult)',
    columns: ['Command', 'Platform', 'Example Syntax', 'What It Inspects / Does'],
    rows: [
      ['nmap', 'Cross-platform', 'nmap -sV -sC -p 22,80,443 192.0.2.10', 'Discovers open ports, service versions (-sV), and runs default scripts (-sC)'],
      ['openssl', 'Cross-platform', 'openssl s_client -connect host.example:443', 'Inspects live TLS handshake, cipher suite, and X.509 certificate chain'],
      ['dig', 'Linux / macOS', 'dig +short TXT _dmarc.example.com', 'Queries DNS records (A, MX, TXT/SPF/DMARC/DKIM) and traces delegation'],
      ['tcpdump', 'Linux / macOS', "tcpdump -i eth0 -nn -w cap.pcap 'tcp port 443'", 'Captures live packets to PCAP with numeric output (-nn) and BPF filter'],
      ['ss / netstat', 'Linux / Windows', 'ss -tulnp  |  netstat -ano', 'Lists listening TCP/UDP sockets and owning process IDs (PIDs)'],
      ['grep / awk', 'Linux / macOS', "grep 'Failed password' auth.log | awk '{print $11}'", 'Filters log lines by regex and extracts structured whitespace fields'],
      ['nft / iptables', 'Linux', 'nft list ruleset  |  iptables -L -n -v', 'Displays active host firewall chains, rules, and packet counters'],
      ['chmod / chown / stat', 'Linux / macOS', 'chmod 600 key.pem; chown root:root f; stat f', 'Sets POSIX permissions, file ownership, and inspects MACB timestamps'],
      ['wevtutil', 'Windows', 'wevtutil qe Security /q:"*[System[(EventID=4625)]]" /c:10 /f:text', 'Queries Windows Event Logs from CLI (e.g., 4625 failed logon events)'],
      ['icacls', 'Windows', 'icacls C:\\Sensitive /save acl.txt', 'Displays, backs up, or modifies Windows NTFS file/folder ACLs'],
      ['gpresult', 'Windows', 'gpresult /r /scope computer', 'Reports Resultant Set of Policy (RSoP) applied by Active Directory GPOs'],
    ],
  },
];

// Create a DOM element with optional className and textContent using the target document.
function mk(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/**
 * Render the 6-Tab SY0-801 Cheat Sheet Hub into the provided container.
 * @param {HTMLElement} main Root screen container.
 * @param {object} ctx Screen context with optional { state, navigate, params: { tab } }.
 */
export function renderCheatSheetsScreen(main, ctx = {}) {
  const doc = main.ownerDocument || document;
  main.textContent = '';

  const requestedTab = String(ctx?.params?.tab || '').toLowerCase();
  let activeTabId = CHEATSHEET_TABS.some((t) => t.id === requestedTab) ? requestedTab : CHEATSHEET_TABS[0].id;
  let query = '';

  const section = mk(doc, 'section', 'sofos-screen sofos-cheatsheets-screen');

  // Header row with title, subtitle, and Print button.
  const header = mk(doc, 'div', 'sofos-row-between cheatsheet-header');
  const pageHead = mk(doc, 'div', 'page-head');
  pageHead.appendChild(mk(doc, 'p', 'label', 'SY0-801 Quick Reference'));
  pageHead.appendChild(mk(doc, 'h1', 'sofos-h1', 'Cheat Sheet Hub'));
  header.appendChild(pageHead);

  const actions = mk(doc, 'div', 'actions sofos-action-row cheatsheet-actions');
  if (typeof ctx?.navigate === 'function') {
    const scholarBtn = mk(doc, 'button', 'small sofos-btn', 'Scholar Guides');
    scholarBtn.type = 'button';
    scholarBtn.addEventListener('click', () => ctx.navigate('scholar'));
    actions.appendChild(scholarBtn);
  }
  const printBtn = mk(doc, 'button', 'small sofos-btn cheatsheet-print-btn', 'Print Cheat Sheet');
  printBtn.type = 'button';
  printBtn.setAttribute('data-tone', 'blue');
  printBtn.addEventListener('click', () => {
    const win = doc.defaultView || (typeof window !== 'undefined' ? window : null);
    win?.print?.();
  });
  actions.appendChild(printBtn);
  header.appendChild(actions);
  section.appendChild(header);

  // Accessible tablist bar.
  const tablist = mk(doc, 'div', 'cheatsheet-tabs');
  tablist.setAttribute('role', 'tablist');
  tablist.setAttribute('aria-label', 'SY0-801 Cheat Sheet categories');

  const tabButtons = new Map();
  CHEATSHEET_TABS.forEach((tab, idx) => {
    const btn = mk(doc, 'button', 'cheatsheet-tab', tab.label);
    btn.type = 'button';
    btn.id = `cs-tab-${tab.id}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-controls', `cs-panel-${tab.id}`);
    btn.setAttribute('data-tab', tab.id);
    btn.addEventListener('click', () => selectTab(tab.id));
    btn.addEventListener('keydown', (ev) => {
      let nextIdx = idx;
      if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % CHEATSHEET_TABS.length;
      else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + CHEATSHEET_TABS.length) % CHEATSHEET_TABS.length;
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = CHEATSHEET_TABS.length - 1;
      else return;
      ev.preventDefault();
      const target = CHEATSHEET_TABS[nextIdx];
      selectTab(target.id);
      tabButtons.get(target.id)?.focus?.();
    });
    tabButtons.set(tab.id, btn);
    tablist.appendChild(btn);
  });
  section.appendChild(tablist);

  // Filter toolbar.
  const filterRow = mk(doc, 'div', 'cheatsheet-toolbar');
  const filterLabel = mk(doc, 'label', 'sr-only', 'Filter current cheat sheet');
  filterLabel.setAttribute('for', 'cheatsheet-filter-input');
  const filterInput = mk(doc, 'input', 'cheatsheet-filter');
  filterInput.id = 'cheatsheet-filter-input';
  filterInput.type = 'search';
  filterInput.placeholder = 'Filter rows (port, cipher, control, formula, command)…';
  filterInput.setAttribute('aria-label', 'Filter cheat sheet rows');
  filterInput.addEventListener('input', () => {
    query = filterInput.value || '';
    renderActivePanel();
  });
  const statusLine = mk(doc, 'p', 'status count sofos-muted cheatsheet-status', '');
  statusLine.setAttribute('role', 'status');
  filterRow.append(filterLabel, filterInput, statusLine);
  section.appendChild(filterRow);

  // Active tabpanel container.
  const panelHost = mk(doc, 'div', 'panel cheatsheet-panel');
  panelHost.setAttribute('role', 'tabpanel');
  panelHost.tabIndex = 0;
  section.appendChild(panelHost);

  main.appendChild(section);

  function selectTab(tabId) {
    if (!CHEATSHEET_TABS.some((t) => t.id === tabId)) return;
    activeTabId = tabId;
    syncTabs();
    renderActivePanel();
  }

  function syncTabs() {
    for (const tab of CHEATSHEET_TABS) {
      const btn = tabButtons.get(tab.id);
      const isSelected = tab.id === activeTabId;
      btn.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      btn.tabIndex = isSelected ? 0 : -1;
      btn.classList.toggle('is-active', isSelected);
    }
    panelHost.id = `cs-panel-${activeTabId}`;
    panelHost.setAttribute('aria-labelledby', `cs-tab-${activeTabId}`);
  }

  function renderActivePanel() {
    const tab = CHEATSHEET_TABS.find((t) => t.id === activeTabId) || CHEATSHEET_TABS[0];
    const needle = query.trim().toLowerCase();
    const filteredRows = needle
      ? tab.rows.filter((row) => row.some((cell) => String(cell).toLowerCase().includes(needle)))
      : tab.rows;

    statusLine.textContent = `${filteredRows.length} of ${tab.rows.length} ${tab.rows.length === 1 ? 'row' : 'rows'} shown`;
    panelHost.textContent = '';

    const heading = mk(doc, 'div', 'cheatsheet-panel-head');
    heading.appendChild(mk(doc, 'h2', 'cheatsheet-panel-title', tab.label));
    heading.appendChild(mk(doc, 'p', 'muted cheatsheet-panel-sub', tab.subtitle));
    if (tab.refLabel) {
      heading.appendChild(mk(doc, 'p', 'muted sofos-ref-label', tab.refLabel));
    }
    panelHost.appendChild(heading);

    if (!filteredRows.length) {
      panelHost.appendChild(mk(doc, 'p', 'muted sofos-empty', 'No rows match that filter in this tab.'));
      return;
    }

    const wrap = mk(doc, 'div', 'cheatsheet-table-wrap');
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', `${tab.label} reference table`);
    wrap.tabIndex = 0;
    const table = mk(doc, 'table', 'cheatsheet-table');
    const thead = mk(doc, 'thead');
    const headRow = mk(doc, 'tr');
    for (const col of tab.columns) {
      const th = mk(doc, 'th', '', col);
      th.setAttribute('scope', 'col');
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = mk(doc, 'tbody');
    for (const row of filteredRows) {
      const tr = mk(doc, 'tr');
      row.forEach((cell, cIdx) => {
        if (cIdx === 0) {
          const th = mk(doc, 'th', 'cheatsheet-key-cell', cell);
          th.setAttribute('scope', 'row');
          tr.appendChild(th);
        } else {
          const td = mk(doc, 'td', tab.id === 'cli' && cIdx === 2 ? 'cheatsheet-code-cell' : '');
          if (tab.id === 'cli' && cIdx === 2) {
            td.appendChild(mk(doc, 'code', '', cell));
          } else {
            td.textContent = cell;
          }
          tr.appendChild(td);
        }
      });
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    wrap.appendChild(table);
    panelHost.appendChild(wrap);
  }

  syncTabs();
  renderActivePanel();
}

export { CHEATSHEET_TABS };
