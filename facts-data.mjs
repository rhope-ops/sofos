// GENERATED from data/reference/sy0-801-facts.json by scripts/build_dist.py — do not edit by hand.
// Canonical SY0-801 factual reference tables for Sofos cheat sheets and study tools.
// Network: none (generated static data module).
// Writes: none.
// Credentials: none.

export const SY0_801_FACTS = {
  "version": "1.0.0",
  "updated": "2026-12-02",
  "cheatsheetTabs": [
    {
      "id": "ports",
      "label": "Ports & Protocols",
      "subtitle": "Common SY0-801 TCP/UDP ports and cleartext vs. encrypted pairs.",
      "refLabel": "Ref: IANA Service Name & Port Registry; RFC 4253 (SSH), RFC 7858 (DoT), RFC 8484 (DoH), RFC 9110 (HTTP)",
      "columns": [
        "Port(s)",
        "Protocol",
        "Transport",
        "Security / Pair",
        "Exam Role"
      ],
      "rows": [
        [
          "20 / 21",
          "FTP",
          "TCP",
          "Cleartext (use SFTP 22 or FTPS 989/990)",
          "Legacy file transfer: 20 data, 21 control"
        ],
        [
          "22",
          "SSH / SCP / SFTP",
          "TCP",
          "Encrypted (replaces Telnet 23, FTP 21)",
          "Secure remote shell, tunneling, and file transfer"
        ],
        [
          "23",
          "Telnet",
          "TCP",
          "Cleartext (replace with SSH 22)",
          "Unencrypted remote terminal; exposes credentials"
        ],
        [
          "25 / 465 / 587",
          "SMTP / SMTPS / Submission",
          "TCP",
          "Cleartext 25; TLS on 465 & 587 (STARTTLS)",
          "Mail relay (25) and authenticated client submission (587)"
        ],
        [
          "49",
          "TACACS+",
          "TCP",
          "Encrypted (full packet)",
          "Centralized network device AAA; separates A/A/A"
        ],
        [
          "53 / 853 / 443",
          "DNS / DoT / DoH",
          "UDP/TCP",
          "Cleartext 53 (DNSSEC signs DNS 53, does not encrypt); Encrypted DoT (853) & DoH (443)",
          "Name resolution; TCP 53 for zone transfers & large replies; DNSSEC authenticates records"
        ],
        [
          "67 / 68",
          "DHCP",
          "UDP",
          "Cleartext (protect with DHCP snooping)",
          "Dynamic IP lease assignment (67 server, 68 client)"
        ],
        [
          "69",
          "TFTP",
          "UDP",
          "Cleartext (no authentication)",
          "Lightweight PXE boot images and network device configs"
        ],
        [
          "80 / 443",
          "HTTP / HTTPS",
          "TCP",
          "Cleartext 80 vs. TLS-encrypted 443",
          "Web traffic; enforce HTTPS + HSTS"
        ],
        [
          "88",
          "Kerberos",
          "TCP/UDP",
          "Encrypted tickets (symmetric KDC)",
          "Active Directory SSO authentication and TGT/TGS issuance"
        ],
        [
          "110 / 995",
          "POP3 / POP3S",
          "TCP",
          "Cleartext 110 vs. TLS 995",
          "Downloads mail from server to client"
        ],
        [
          "123",
          "NTP",
          "UDP",
          "Cleartext (use NTS or symmetric auth)",
          "Clock sync for Kerberos, TLS certs, and SIEM log correlation"
        ],
        [
          "137–139 / 445",
          "NetBIOS / SMB",
          "TCP/UDP",
          "SMBv3 supports encryption; block at edge",
          "Windows file/printer sharing and lateral movement target"
        ],
        [
          "143 / 993",
          "IMAP / IMAPS",
          "TCP",
          "Cleartext 143 vs. TLS 993",
          "Server-synchronized email access across devices"
        ],
        [
          "161 / 162",
          "SNMP / Traps",
          "UDP",
          "v1/v2c cleartext vs. v3 AuthPriv encrypted",
          "Device monitoring (161 queries, 162 unsolicited traps)"
        ],
        [
          "389 / 636",
          "LDAP / LDAPS",
          "TCP",
          "Cleartext 389 (or StartTLS) vs. TLS 636",
          "Directory queries and authentication (AD / OpenLDAP)"
        ],
        [
          "514 / 6514",
          "Syslog / Syslog-TLS",
          "UDP / TCP",
          "Cleartext UDP 514 vs. TLS TCP 6514",
          "Centralized log forwarding to SIEM collectors"
        ],
        [
          "1433 / 3306 / 5432",
          "MSSQL / MySQL / PostgreSQL",
          "TCP",
          "Enforce TLS; never expose to Internet",
          "Relational database listeners (MS SQL, MySQL, Postgres)"
        ],
        [
          "1701 / 1723 / 500 / 4500",
          "L2TP / PPTP / IKE / IPsec NAT-T",
          "UDP / TCP",
          "IPsec (500/4500) encrypted; PPTP (1723) weak",
          "VPN tunneling and IKE key negotiation across NAT"
        ],
        [
          "1812 / 1813",
          "RADIUS",
          "UDP",
          "Encrypts password only (legacy 1645/1646)",
          "Network access AAA (802.1X, Wi-Fi Enterprise, VPN)"
        ],
        [
          "3389",
          "RDP",
          "TCP/UDP",
          "Encrypted (TCP primary; UDP optional since RDP 8.0; enforce NLA, VPN, and MFA)",
          "Windows Remote Desktop Protocol administration"
        ],
        [
          "5900",
          "VNC",
          "TCP",
          "Cleartext unless tunneled over SSH or VPN",
          "Cross-platform Remote Framebuffer (RFB) desktop sharing"
        ]
      ]
    },
    {
      "id": "crypto",
      "label": "Cryptography & PKI",
      "subtitle": "Symmetric/asymmetric algorithms, block modes, hashing, PQC, KDFs, TLS 1.3, and PKI.",
      "refLabel": "Ref: NIST FIPS 197 (AES), SP 800-38D (GCM), FIPS 180-4 (SHA), FIPS 203/204 (PQC), RFC 2104 (HMAC), RFC 8446 (TLS 1.3), RFC 5280 (PKI)",
      "columns": [
        "Category",
        "Mechanism / Term",
        "Key / Output",
        "Properties & Exam Notes"
      ],
      "rows": [
        [
          "Symmetric",
          "AES",
          "128 / 192 / 256-bit",
          "NIST standard block cipher (128-bit block); fast for bulk data at rest/transit"
        ],
        [
          "Symmetric",
          "ChaCha20",
          "256-bit",
          "High-speed stream cipher; paired with Poly1305 for AEAD in TLS 1.3"
        ],
        [
          "Block Mode",
          "GCM (AEAD)",
          "Nonce + Auth Tag",
          "Provides confidentiality and integrity/authenticity in one pass; never reuse nonce"
        ],
        [
          "Block Mode",
          "CBC",
          "IV + Chaining",
          "Hides plaintext patterns via XOR with prior ciphertext; needs separate HMAC"
        ],
        [
          "Block Mode",
          "ECB",
          "No IV",
          "Insecure: identical plaintext blocks produce identical ciphertext blocks"
        ],
        [
          "Asymmetric",
          "RSA",
          "2048–4096-bit",
          "Based on integer factorization; used for digital signatures and legacy key transport"
        ],
        [
          "Asymmetric",
          "ECC (ECDSA / Ed25519)",
          "256–384-bit",
          "Equivalent security to RSA-3072+ with much smaller keys and faster handshakes"
        ],
        [
          "Asymmetric",
          "Digital Signatures",
          "Sign private / verify public",
          "Proves integrity, authenticity, and non-repudiation (RSA-PSS, ECDSA, Ed25519, ML-DSA)"
        ],
        [
          "Key Exchange",
          "DH / ECDHE",
          "Ephemeral keys",
          "Establishes shared session key over untrusted channel; ECDHE gives Perfect Forward Secrecy"
        ],
        [
          "Post-Quantum",
          "FIPS 203 (ML-KEM)",
          "Module-Lattice KEM",
          "NIST post-quantum key encapsulation standard protecting key exchange against quantum threats"
        ],
        [
          "Post-Quantum",
          "FIPS 204 (ML-DSA)",
          "Module-Lattice Signature",
          "NIST post-quantum digital signature standard for quantum-resistant authentication"
        ],
        [
          "Hashing",
          "SHA-256 / SHA-3",
          "256–512-bit",
          "One-way collision-resistant integrity digests; avoid MD5 and SHA-1 (broken)"
        ],
        [
          "Message Auth",
          "HMAC (RFC 2104)",
          "Keyed hash digest",
          "Combines a shared secret key with SHA-256/SHA-3 to verify message integrity and authenticity"
        ],
        [
          "KDF / Passwords",
          "Argon2id / bcrypt / PBKDF2",
          "Salted + work factor",
          "Key stretching slows offline brute-force; Argon2id adds memory-hardness against GPUs"
        ],
        [
          "Password Hardening",
          "Salting & Peppering",
          "Per-user salt / secret pepper",
          "Unique random salt defeats rainbow tables; secret app-wide pepper hardens stolen password databases"
        ],
        [
          "Hardware Crypto",
          "HSM / TPM / SED",
          "Hardware key protection",
          "HSM vaults enterprise keys; TPM secures endpoint boot and keys; SED encrypts drives in hardware"
        ],
        [
          "Transport",
          "TLS 1.3",
          "1-RTT, AEAD only",
          "Mandates PFS (ECDHE), removes RSA key exchange, CBC, RC4, SHA-1, and renegotiation"
        ],
        [
          "PKI Issuance",
          "CSR & CA",
          "X.509 certificate",
          "Requester sends public key + identity in CSR; trusted CA signs cert with CA private key"
        ],
        [
          "PKI Scope",
          "SAN (Subject Alternative Name)",
          "DNS / IP entries",
          "Lists multiple hostnames/domains protected by one X.509 certificate"
        ],
        [
          "PKI Scope",
          "Wildcard Certificate",
          "*.example.com",
          "Single left-most asterisk covers one subdomain level only (never nested subdomains)"
        ],
        [
          "PKI Revocation",
          "CRL",
          "Signed list",
          "Periodic CA-published list of revoked cert serial numbers; can lag until refresh"
        ],
        [
          "PKI Revocation",
          "OCSP & OCSP Stapling",
          "Real-time status",
          "OCSP queries CA responder live; Stapling has the server deliver a CA-signed cached response"
        ],
        [
          "PKI Hardening",
          "Certificate Pinning",
          "Pinned key/hash",
          "Client rejects certs that do not match an expected public key or CA hash (mitigates rogue CAs)"
        ]
      ]
    },
    {
      "id": "controls",
      "label": "Security Controls",
      "subtitle": "Category (Technical, Managerial, Operational, Physical) × Type matrix.",
      "refLabel": "Ref: NIST SP 800-53 Rev. 5 (Control Families); NIST CSF 2.0",
      "columns": [
        "Category",
        "Preventive",
        "Detective",
        "Corrective",
        "Deterrent",
        "Compensating",
        "Directive"
      ],
      "rows": [
        [
          "Technical (Logical)",
          "Firewall, IPS, MFA, RBAC, GPO/MDM enforcement, disk encryption",
          "IDS, SIEM alerts, FIM, EDR telemetry",
          "Auto-quarantine, endpoint patching, backup restore",
          "Login warning banner, account lockout notice",
          "WAF virtual patch or isolated VLAN for legacy host",
          "Automated compliance policy notice, configuration compliance guidance"
        ],
        [
          "Managerial (Admin)",
          "Separation of duties, background checks, risk assessment",
          "Security audits, access reviews, vulnerability assessments",
          "Incident response plan update, disciplinary action",
          "Acceptable use policy sanctions, NDA penalties",
          "Dual-control exception sign-off when RBAC cannot split a role",
          "Security policies, AUP, standards, SLAs, compliance mandates"
        ],
        [
          "Operational",
          "Security awareness training, change control board",
          "SOC log review, phishing simulations, guard patrol",
          "IR containment & eradication runbooks, DR failover",
          "Mandatory annual recertification, security briefing",
          "Manual log inspection when SIEM agent is unsupported",
          "Standard operating procedures (SOPs), posted playbooks"
        ],
        [
          "Physical",
          "Badge readers, access control vestibule, bollards, locked doors",
          "CCTV cameras, motion sensors, visitor sign-in logs",
          "Fire suppression, lock replacement, guard dispatch",
          "Fences, warning signs, perimeter lighting",
          "Security guard escort while badge reader is repaired",
          "Posted restricted-area and badge-display signs"
        ]
      ]
    },
    {
      "id": "access",
      "label": "Access Control Models",
      "subtitle": "Authorization models, Zero Trust architecture, AAA, PAM/JIT, 802.1X, and identity federation.",
      "refLabel": "Ref: NIST SP 800-162 (ABAC), SP 800-207 (Zero Trust), SP 800-63B (Identity), RFC 6749 (OAuth 2.0), IEEE 802.1X",
      "columns": [
        "Group",
        "Model / Protocol",
        "Core Mechanism",
        "Best Fit & Exam Cue"
      ],
      "rows": [
        [
          "Access Model",
          "MAC (Mandatory)",
          "OS enforces security labels vs. user clearance",
          "Classified/military systems; users cannot change permissions"
        ],
        [
          "Access Model",
          "DAC (Discretionary)",
          "Resource owner sets ACLs and shares access",
          "Standard OS file shares; flexible but prone to permission creep"
        ],
        [
          "Access Model",
          "RBAC (Role-Based)",
          "Permissions tied to job roles, not individuals",
          "Enterprise onboarding/offboarding; enforces least privilege at scale"
        ],
        [
          "Access Model",
          "ABAC (Attribute-Based)",
          "Dynamic rules on user, resource, action, and context",
          "Fine-grained cloud policies (time, geo, device posture, department)"
        ],
        [
          "Access Model",
          "RuBAC (Rule-Based)",
          "Admin-defined conditional allow/deny rules",
          "Firewall ACLs, NAC rules, or time-of-day login restrictions"
        ],
        [
          "Principles",
          "Separation of Duties (SoD) & Least Privilege",
          "Split critical tasks; grant minimal required rights",
          "SoD blocks single-person fraud; Least Privilege limits account compromise blast radius"
        ],
        [
          "Privileged Access",
          "PAM (Privileged Access Management)",
          "Credential vaulting, checkout approval, session recording",
          "Controls root/admin secrets with rotation, auditing, and isolated admin workflows"
        ],
        [
          "Privileged Access",
          "JIT (Just-in-Time Access)",
          "Time-bound temporary privilege elevation",
          "Removes standing admin rights by granting access only for an approved window"
        ],
        [
          "Network Access",
          "802.1X / EAP",
          "Port-based NAC (Supplicant, Authenticator, Auth Server)",
          "Blocks wired/Wi-Fi access until RADIUS verifies EAP-TLS certificate or strong credentials"
        ],
        [
          "Zero Trust",
          "PDP (PE + PA)",
          "Policy Engine decides; Policy Admin signals path",
          "Control plane evaluates every per-session request dynamically"
        ],
        [
          "Zero Trust",
          "PEP (Enforcement Point)",
          "Gateway/agent enables, monitors, and terminates session",
          "Data plane sits inline; never grants implicit network trust"
        ],
        [
          "AAA",
          "Identification",
          "User claims an identity (username, badge ID)",
          "First step; uniquely names the subject without proving it"
        ],
        [
          "AAA",
          "Authentication",
          "Proves identity (know / have / are factors)",
          "MFA combines 2+ distinct factor categories"
        ],
        [
          "AAA",
          "Authorization",
          "Determines allowed actions after authentication",
          "Enforces RBAC/ABAC/ACL decisions on resources"
        ],
        [
          "AAA",
          "Accounting",
          "Logs sessions, actions, and timestamps",
          "Supports auditing, non-repudiation, and forensic timelines"
        ],
        [
          "Federation",
          "SAML 2.0",
          "XML assertions signed by IdP for Service Provider",
          "Enterprise browser SSO across organizational boundaries"
        ],
        [
          "Federation",
          "OAuth 2.0",
          "Scoped bearer access tokens (delegated authorization)",
          "Grants an app limited API access without sharing user password (not SSO by itself)"
        ],
        [
          "Federation",
          "OpenID Connect (OIDC)",
          "Identity layer on OAuth 2.0 using JWT ID tokens",
          "Modern web/mobile SSO authentication + profile claims (Authorization Code flow)"
        ],
        [
          "Enterprise SSO",
          "Kerberos",
          "KDC issues TGT (AS) and service tickets (TGS)",
          "Symmetric ticket-based AD SSO; requires synchronized clocks (NTP)"
        ]
      ]
    },
    {
      "id": "formulas",
      "label": "Risk & Recovery Formulas",
      "subtitle": "Quantitative risk math, continuity targets (MTD/RTO/WRT/RPO), reliability, SLAs, sites, and backups.",
      "refLabel": "Ref: NIST SP 800-34 Rev. 1 (BIA/RTO/RPO/MTD/WRT); NIST IR 8286A & Industry Consensus (SLE/ALE/ARO)",
      "columns": [
        "Topic",
        "Metric / Type",
        "Formula / Rule",
        "Meaning & Exam Distinction"
      ],
      "rows": [
        [
          "Quantitative Risk",
          "SLE",
          "SLE = AV × EF",
          "Single Loss Expectancy = Asset Value × Exposure Factor (0–100%)"
        ],
        [
          "Quantitative Risk",
          "ALE",
          "ALE = SLE × ARO",
          "Annualized Loss Expectancy = SLE × Annualized Rate of Occurrence"
        ],
        [
          "Quantitative Risk",
          "ARO",
          "Events / Year",
          "Expected frequency per year (e.g., once in 5 years = 0.2)"
        ],
        [
          "Quantitative Risk",
          "Control Value",
          "ALE(before) − ALE(after) − Cost",
          "Control is cost-effective when annual savings exceed annual cost"
        ],
        [
          "Continuity",
          "BIA",
          "Business Impact Analysis",
          "Links systems to mission-critical processes and sets MTD, RTO, and RPO"
        ],
        [
          "Recovery Target",
          "MTD",
          "Maximum Tolerable Downtime",
          "Max outage duration before unacceptable mission impact; RTO + WRT <= MTD"
        ],
        [
          "Recovery Target",
          "RTO",
          "Target restoration time",
          "Time goal to restore a service after disruption; RTO + WRT <= MTD"
        ],
        [
          "Recovery Target",
          "WRT",
          "Work Recovery Time",
          "Time to verify data and resume normal operations after system restore"
        ],
        [
          "Recovery Target",
          "RPO",
          "Max tolerable data loss",
          "Maximum age of data loss (sets required backup/replication interval)"
        ],
        [
          "SecOps Metric",
          "MTTD",
          "Mean Time to Detect",
          "Average time from incident start to security detection"
        ],
        [
          "Reliability",
          "MTTR",
          "Total Repair Time / Failures",
          "Mean Time to Repair — average time to fix a failed component"
        ],
        [
          "Reliability",
          "MTBF",
          "Total Uptime / Failures",
          "Mean Time Between Failures — average uptime for repairable systems"
        ],
        [
          "Reliability",
          "MTTF",
          "Total Lifespan / Units",
          "Mean Time to Failure — average lifetime for non-repairable parts"
        ],
        [
          "Reliability",
          "Availability",
          "MTBF / (MTBF + MTTR)",
          "Percentage of scheduled time a repairable system remains operational"
        ],
        [
          "Governance",
          "SLA",
          "Service-Level Agreement",
          "Contractual target for uptime, response time, and penalties"
        ],
        [
          "Governance",
          "SLO",
          "Service-Level Objective",
          "Measurable internal reliability target inside an SLA"
        ],
        [
          "Recovery Site",
          "Cold Site",
          "Space + power/HVAC only",
          "Lowest cost, slowest activation (days–weeks); must ship & install gear"
        ],
        [
          "Recovery Site",
          "Warm Site",
          "Hardware + network ready",
          "Moderate cost/time (hours–days); restore latest backups to cut over"
        ],
        [
          "Recovery Site",
          "Hot Site",
          "Live mirrored systems + data",
          "Highest cost, fastest failover (minutes); near-zero RTO/RPO"
        ],
        [
          "Backup Type",
          "Full Backup",
          "Copies all data; clears bit",
          "Slowest backup, most storage; fastest single-step restore"
        ],
        [
          "Backup Type",
          "Differential",
          "Changes since last Full; keeps bit",
          "Grows daily; restore needs only Last Full + Latest Differential"
        ],
        [
          "Backup Type",
          "Incremental",
          "Changes since last backup; clears bit",
          "Fastest backup, least storage; restore needs Full + every Incremental in order"
        ]
      ]
    },
    {
      "id": "cli",
      "label": "CLI & Log Commands",
      "subtitle": "Essential Linux and Windows security inspection commands and log queries.",
      "refLabel": "Ref: OpenSSL Docs; Linux man-pages (ss, tcpdump, nft, chmod, ip, jq); Wireshark (tshark); Microsoft Learn (wevtutil, icacls, gpresult)",
      "columns": [
        "Command",
        "Platform",
        "Example Syntax",
        "What It Inspects / Does"
      ],
      "rows": [
        [
          "nmap",
          "Cross-platform",
          "nmap -sV -sC -p 22,80,443 192.0.2.10",
          "Discovers open ports, service versions (-sV), and runs default scripts (-sC)"
        ],
        [
          "openssl",
          "Cross-platform",
          "openssl s_client -connect portal.example.com:443",
          "Inspects live TLS handshake, cipher suite, and X.509 certificate chain"
        ],
        [
          "dig",
          "Linux / macOS",
          "dig +short TXT _dmarc.example.com",
          "Queries DNS records (A, MX, TXT/SPF/DMARC/DKIM) and traces delegation"
        ],
        [
          "nslookup / whois",
          "Cross-platform",
          "nslookup -type=MX example.com  |  whois example.com",
          "Resolves DNS records and checks domain registration and registrar ownership"
        ],
        [
          "curl",
          "Cross-platform",
          "curl -I https://portal.example.com",
          "Fetches HTTP headers (HSTS, CSP, redirects) and tests web/API endpoints"
        ],
        [
          "nc (netcat)",
          "Linux / macOS",
          "nc -zv 192.0.2.10 22 443",
          "Checks TCP/UDP port reachability (-zv) and performs raw banner grabbing"
        ],
        [
          "tcpdump",
          "Linux / macOS",
          "tcpdump -i eth0 -nn -w cap.pcap 'tcp port 443'",
          "Captures live packets to PCAP with numeric output (-nn) and BPF filter"
        ],
        [
          "tshark",
          "Cross-platform",
          "tshark -r cap.pcap -Y 'dns.qry.name'",
          "CLI packet dissector that filters and extracts protocol fields from PCAP files"
        ],
        [
          "ss / netstat",
          "Linux / Windows",
          "ss -tulnp  |  netstat -ano",
          "Lists listening TCP/UDP sockets and owning process IDs (PIDs)"
        ],
        [
          "traceroute / tracert",
          "Cross-platform",
          "traceroute -n 198.51.100.14  |  tracert -d 198.51.100.14",
          "Traces Layer 3 routing hops to locate perimeter gateways or blackholes"
        ],
        [
          "arp",
          "Cross-platform",
          "arp -a",
          "Shows local IP-to-MAC address cache to spot ARP spoofing or duplicate MACs"
        ],
        [
          "ip",
          "Linux",
          "ip addr show  |  ip route show",
          "Inspects network interfaces, IP/CIDR addresses, and kernel routing tables"
        ],
        [
          "grep / awk",
          "Linux / macOS",
          "grep 'Failed password' auth.log | awk '{for(i=1;i<=NF;i++) if($i==\"from\") print $(i+1)}'",
          "Filters auth logs with grep and extracts source IPs with awk across valid and invalid-user lines"
        ],
        [
          "jq",
          "Cross-platform",
          "jq '.events[] | select(.status==\"FAIL\")' audit.json",
          "Parses, filters, and extracts fields from structured JSON security logs"
        ],
        [
          "sha256sum",
          "Linux / macOS",
          "sha256sum -c evidence.sha256",
          "Computes and verifies SHA-256 integrity hashes for forensic images and files"
        ],
        [
          "nft / iptables",
          "Linux",
          "nft list ruleset  |  iptables -L -n -v",
          "Displays active host firewall chains, rules, and packet counters"
        ],
        [
          "chmod / chown / stat",
          "Linux / macOS",
          "chmod 600 key.pem; chown root:root f; stat f",
          "Sets POSIX permissions, file ownership, and inspects MACB timestamps"
        ],
        [
          "wevtutil",
          "Windows",
          "wevtutil qe Security /q:\"*[System[(EventID=4625)]]\" /c:10 /f:text",
          "Queries Windows Event Logs from CLI (e.g., 4625 failed logon events)"
        ],
        [
          "icacls",
          "Windows",
          "icacls C:\\Sensitive /save acl.txt",
          "Displays, backs up, or modifies Windows NTFS file/folder ACLs"
        ],
        [
          "gpresult",
          "Windows",
          "gpresult /r /scope computer",
          "Reports Resultant Set of Policy (RSoP) applied by Active Directory GPOs"
        ]
      ]
    }
  ],
  "canonicalPorts": {
    "FTP": {
      "ports": "20/21",
      "transport": "TCP",
      "encrypted": false,
      "secureAlternative": "SFTP (TCP 22) / FTPS (TCP 989/990)"
    },
    "SSH": {
      "ports": "22",
      "transport": "TCP",
      "encrypted": true,
      "notes": "Also SCP and SFTP"
    },
    "Telnet": {
      "ports": "23",
      "transport": "TCP",
      "encrypted": false,
      "secureAlternative": "SSH (TCP 22)"
    },
    "SMTP": {
      "ports": "25/587/465",
      "transport": "TCP",
      "encrypted": false,
      "notes": "25 relay, 587 submission (STARTTLS), 465 implicit TLS"
    },
    "TACACS+": {
      "ports": "49",
      "transport": "TCP",
      "encrypted": true,
      "notes": "Full-packet encryption; separates AAA"
    },
    "DNS": {
      "ports": "53",
      "transport": "UDP/TCP",
      "encrypted": false,
      "notes": "DNSSEC signs records over port 53 without encrypting; DoT (853) and DoH (443) encrypt"
    },
    "DHCP": {
      "ports": "67/68",
      "transport": "UDP",
      "encrypted": false,
      "notes": "67 server, 68 client"
    },
    "TFTP": {
      "ports": "69",
      "transport": "UDP",
      "encrypted": false,
      "notes": "Unauthenticated lightweight transfer"
    },
    "HTTP": {
      "ports": "80",
      "transport": "TCP",
      "encrypted": false,
      "secureAlternative": "HTTPS (TCP 443)"
    },
    "Kerberos": {
      "ports": "88",
      "transport": "TCP/UDP",
      "encrypted": true,
      "notes": "Symmetric KDC tickets (TGT/TGS)"
    },
    "POP3": {
      "ports": "110",
      "transport": "TCP",
      "encrypted": false,
      "secureAlternative": "POP3S (TCP 995)"
    },
    "NTP": {
      "ports": "123",
      "transport": "UDP",
      "encrypted": false,
      "notes": "Clock sync; use NTS or symmetric auth"
    },
    "IMAP": {
      "ports": "143",
      "transport": "TCP",
      "encrypted": false,
      "secureAlternative": "IMAPS (TCP 993)"
    },
    "SNMP": {
      "ports": "161/162",
      "transport": "UDP",
      "encrypted": false,
      "notes": "161 queries, 162 traps; use SNMPv3 AuthPriv"
    },
    "LDAP": {
      "ports": "389",
      "transport": "TCP",
      "encrypted": false,
      "secureAlternative": "LDAPS (TCP 636) or StartTLS"
    },
    "HTTPS": {
      "ports": "443",
      "transport": "TCP",
      "encrypted": true,
      "notes": "HTTP over TLS; also DoH"
    },
    "SMB": {
      "ports": "445",
      "transport": "TCP",
      "encrypted": true,
      "notes": "SMBv3 encryption; block inbound at edge"
    },
    "Syslog": {
      "ports": "514",
      "transport": "UDP",
      "encrypted": false,
      "secureAlternative": "Syslog-TLS (TCP 6514)"
    },
    "LDAPS": {
      "ports": "636",
      "transport": "TCP",
      "encrypted": true,
      "notes": "LDAP over TLS"
    },
    "DoT": {
      "ports": "853",
      "transport": "TCP",
      "encrypted": true,
      "notes": "DNS over TLS"
    },
    "FTPS": {
      "ports": "989/990",
      "transport": "TCP",
      "encrypted": true,
      "notes": "Implicit TLS data (989) and control (990)"
    },
    "IMAPS": {
      "ports": "993",
      "transport": "TCP",
      "encrypted": true,
      "notes": "IMAP over implicit TLS"
    },
    "POP3S": {
      "ports": "995",
      "transport": "TCP",
      "encrypted": true,
      "notes": "POP3 over implicit TLS"
    },
    "L2TP": {
      "ports": "1701",
      "transport": "UDP",
      "encrypted": false,
      "notes": "Typically paired with IPsec (UDP 500/4500)"
    },
    "RADIUS": {
      "ports": "1812/1813",
      "transport": "UDP",
      "encrypted": false,
      "notes": "Encrypts password only; 1812 auth, 1813 accounting"
    },
    "RDP": {
      "ports": "3389",
      "transport": "TCP/UDP",
      "encrypted": true,
      "notes": "TCP primary; optional UDP since RDP 8.0"
    },
    "VNC": {
      "ports": "5900",
      "transport": "TCP",
      "encrypted": false,
      "notes": "Cleartext RFB unless tunneled over SSH or VPN"
    },
    "Syslog-TLS": {
      "ports": "6514",
      "transport": "TCP",
      "encrypted": true,
      "notes": "Encrypted centralized log forwarding"
    }
  },
  "canonicalFormulas": {
    "SLE": {
      "formula": "SLE = AV × EF",
      "refSource": "NIST IR 8286A & Industry Consensus",
      "forbiddenReferences": [
        "NIST SP 800-30"
      ]
    },
    "ALE": {
      "formula": "ALE = SLE × ARO",
      "refSource": "NIST IR 8286A & Industry Consensus",
      "forbiddenReferences": [
        "NIST SP 800-30"
      ]
    },
    "ARO": {
      "formula": "Events / Year",
      "refSource": "NIST IR 8286A & Industry Consensus",
      "forbiddenReferences": [
        "NIST SP 800-30"
      ]
    },
    "ControlValue": {
      "formula": "ALE(before) − ALE(after) − Cost",
      "refSource": "Industry Consensus"
    },
    "BIA": {
      "formula": "Business Impact Analysis",
      "refSource": "NIST SP 800-34 Rev. 1"
    },
    "MTD": {
      "formula": "Maximum Tolerable Downtime",
      "rule": "RTO + WRT <= MTD",
      "refSource": "NIST SP 800-34 Rev. 1"
    },
    "RTO": {
      "formula": "Target restoration time",
      "rule": "RTO + WRT <= MTD",
      "forbiddenDefinitions": [
        "Max tolerable downtime"
      ],
      "refSource": "NIST SP 800-34 Rev. 1"
    },
    "WRT": {
      "formula": "Work Recovery Time",
      "rule": "RTO + WRT <= MTD",
      "refSource": "NIST SP 800-34 Rev. 1"
    },
    "RPO": {
      "formula": "Max tolerable data loss",
      "refSource": "NIST SP 800-34 Rev. 1"
    },
    "MTTD": {
      "formula": "Mean Time to Detect",
      "refSource": "Industry Consensus"
    },
    "MTTR": {
      "formula": "Total Repair Time / Failures",
      "refSource": "Industry Consensus"
    },
    "MTBF": {
      "formula": "Total Uptime / Failures",
      "refSource": "Industry Consensus"
    },
    "MTTF": {
      "formula": "Total Lifespan / Units",
      "refSource": "Industry Consensus"
    },
    "Availability": {
      "formula": "MTBF / (MTBF + MTTR)",
      "refSource": "Industry Consensus"
    },
    "SLA": {
      "formula": "Service-Level Agreement",
      "refSource": "Industry Consensus"
    },
    "SLO": {
      "formula": "Service-Level Objective",
      "refSource": "Industry Consensus"
    }
  },
  "canonicalControls": {
    "Technical": {
      "Preventive": "Firewall, IPS, MFA, RBAC, GPO/MDM enforcement, disk encryption",
      "Detective": "IDS, SIEM alerts, FIM, EDR telemetry",
      "Corrective": "Auto-quarantine, endpoint patching, backup restore",
      "Deterrent": "Login warning banner, account lockout notice",
      "Compensating": "WAF virtual patch or isolated VLAN for legacy host",
      "Directive": "Automated compliance policy notice, configuration compliance guidance"
    },
    "Managerial": {
      "Preventive": "Separation of duties, background checks, risk assessment",
      "Detective": "Security audits, access reviews, vulnerability assessments",
      "Corrective": "Incident response plan update, disciplinary action",
      "Deterrent": "Acceptable use policy sanctions, NDA penalties",
      "Compensating": "Dual-control exception sign-off when RBAC cannot split a role",
      "Directive": "Security policies, AUP, standards, SLAs, compliance mandates"
    },
    "Operational": {
      "Preventive": "Security awareness training, change control board",
      "Detective": "SOC log review, phishing simulations, guard patrol",
      "Corrective": "IR containment & eradication runbooks, DR failover",
      "Deterrent": "Mandatory annual recertification, security briefing",
      "Compensating": "Manual log inspection when SIEM agent is unsupported",
      "Directive": "Standard operating procedures (SOPs), posted playbooks"
    },
    "Physical": {
      "Preventive": "Badge readers, access control vestibule, bollards, locked doors",
      "Detective": "CCTV cameras, motion sensors, visitor sign-in logs",
      "Corrective": "Fire suppression, lock replacement, guard dispatch",
      "Deterrent": "Fences, warning signs, perimeter lighting",
      "Compensating": "Security guard escort while badge reader is repaired",
      "Directive": "Posted restricted-area and badge-display signs"
    }
  },
  "canonicalSpelling": {
    "SAML": {
      "canonical": "Security Assertion Markup Language",
      "forbidden": [
        "Security Assertions Markup Language"
      ]
    }
  }
};

export const CHEATSHEET_TABS = SY0_801_FACTS.cheatsheetTabs;
