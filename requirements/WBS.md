# WORK BREAKDOWN STRUCTURE (WBS) & GOVERNANCE BASELINE
## Project BugBountyTrack — Final Year Project (FYP) Engineering Charter & Commercial Launch Plan
**Document Release State**: Commercial Baseline & Academic Evaluation Specification (Version 3.2.0)  
**Standard Compliance**: IEEE Std 830-1998 / ISO/IEC/IEEE 29148:2018  

---

## Sheet 1: Executive Overview

| Project Parameter | Engineering Specification |
| :--- | :--- |
| **Project Identifier** | `PTUT - PRJ - 089` |
| **Project Title** | BugBountyTrack: Private Bug Bounty & Vulnerability Disclosure Platform |
| **Academic Sub-Field** | 9. Cybersecurity, Privacy & LegalTech |
| **Single Accountable Author**| Taha Asadullah (Roll No: **`24-ST-013`**) |
| **Academic Institution** | Punjab Tianjin University of Technology (PTUT), Lahore |
| **Department** | Department of Software Engineering Technology |
| **Session / Batch / Section**| Session 2024–2028 / Batch 24-SET-Fall / Section SET-B |
| **Official Student Email** | `24-st-013@students.ptut.edu.pk` |
| **Project Supervisor** | Sir Umar Hayat |
| **Client Platform** | As built: Next.js 16.4 App Router, React 19.3, TypeScript, Mantine 9.8, OpenPGP.js 6.3 (planned: Next.js 14, Tailwind CSS) |
| **Backend & API Gateway** | As built: NestJS 12 API on Node.js 22 LTS behind a Next.js `/api` rewrite (planned: unified Next.js serverless routes on Vercel) |
| **Persistence Tier** | PostgreSQL 16 via Prisma ORM 6.19 (FORCE RLS & append-only signed audit); Neon not yet provisioned (planned: Neon, Prisma 5.x) |
| **Planned Workload** | **424 Total Hours** (264h Academic Baseline across 12 Weeks + 160h Commercial Launch across 6 Weeks) |
| **Release State** | Commercial Baseline & Academic Evaluation Specification (Version 3.2.0) |

---

## Sheet 2: Module-Wise Work Breakdown Structure (WBS)

### Part A: Core Academic Prototype & Defense Baseline (Weeks 1–12)

> **Status as of 2026-12-20 (as-built sync, DEC-027).** `[DONE]` implemented and tested · `[PARTIAL]` part implemented (note says what is missing) · `[IN PROGRESS]` assigned and under way · `[NOT STARTED]` · `[ONGOING]` buffer in use · `[ROADMAP]` commercial extension, not started. Original week ranges are kept as the baseline plan. As built, the stack is a Next.js 16 web app (Mantine) plus a NestJS 12 API on Prisma 6 (see `architecture/HIGH_LEVEL_ARCHITECTURE.md` §0); Tailwind and Vercel-only API routes in Sheet 1 were the original plan.

| WBS Code | Req ID | Module / Area | Work Package Name | Deliverable Scope & Acceptance Criteria | Start–End Week | Est. Hours | Human Owner | Predecessor | Status |
| :--- | :---: | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **WP-1.1** | FR-1.1 | MOD-1: Foundation & Security | Monorepo Scaffolding & CI Pipeline | Next.js 14+ monorepo, ESLint, Prettier, and GitHub Actions CI workflow | W1–W2 | 8 | Taha Asadullah | — | `[DONE]` Monorepo, lint, and API and web tests in CI (2026-12-29) |
| **WP-1.2** | FR-8.2 | MOD-1: Foundation & Security | PostgreSQL Schema, Neon RLS & Hash-Chained Audit | Prisma relational schema, PostgreSQL RLS tenant context, and append-only audit ledger with SHA-256 prev_hash | W1–W2 | 12 | Taha Asadullah | WP-1.1 | `[DONE]` FORCE RLS + signed audit chain live-verified; BYP-018 RESOLVED (Audit #129) |
| **WP-1.3** | FR-8.1 | MOD-1: Foundation & Security | Early Markdown AST Sanitization Engine | `rehype-sanitize` pipeline neutralizing OWASP XSS cheat sheet attack vectors | W1–W2 | 10 | Taha Asadullah | WP-1.1 | `[DONE]` Allowlist Markdown sanitizer (SafeMarkdown); awaiting audit (#109) |
| **WP-1.4** | NFR-04 | MOD-1: Foundation & Security | Design Tokens & Accessible UI Base | Tailwind CSS tokens meeting WCAG 2.2 AA (24 × 24 px touch targets) | W1–W2 | 10 | Taha Asadullah | WP-1.1 | `[PARTIAL]` Mantine + CSS tokens; 320 px / touch-target review pending |
| **WP-2.1** | FR-1.3 | MOD-2: Identity & Multi-Tenancy | Tenant Registration Wizard & Profiles | Organization creation, slug reservation, and public program profile | W3–W4 | 8 | Taha Asadullah | WP-1.4 | `[DONE]` |
| **WP-2.2** | FR-1.3 | MOD-2: Identity & Multi-Tenancy | Email / Password Auth & Database-Backed Sessions | Bcrypt/Argon2 password hashing, database-persisted session tokens, and secure HTTP-only cookies | W3–W4 | 11 | Taha Asadullah | WP-2.1 | `[DONE]` Argon2id, hashed DB sessions |
| **WP-2.3** | FR-1.2 | MOD-2: Identity & Multi-Tenancy | Server-Enforced RBAC Middleware | Access control enforcing Owner, Defender, Hunter, and ReadOnly roles | W3–W4 | 11 | Taha Asadullah | WP-2.2 | `[DONE]` Guards + live RLS checks |
| **WP-2.4** | FR-8.3 | MOD-2: Identity & Multi-Tenancy | Shared Store Rate Limiter & Turnstile CAPTCHA | Shared store rate limiting (Postgres/Upstash) and Turnstile CAPTCHA (5 req/hr/IP) | W3–W4 | 10 | Taha Asadullah | WP-1.2 | `[DONE]` Turnstile + FR-8.3 limits on a shared PostgreSQL store; awaiting audit (#109) |
| **WP-3.1** | FR-2.1 | MOD-3: Policy & Cryptography Base | RFC 9116 security.txt Endpoint & Download | Compliant RFC 9116 text policy preview and download route per tenant | W5–W6 | 8 | Taha Asadullah | WP-2.1 | `[DONE]` Merged (`33652e2`, audited #138/#143): signed manifest per public program with all FR-2.1 directives |
| **WP-3.2** | FR-2.2 | MOD-3: Policy & Cryptography Base | In-Browser Cleartext PGP Signing UI | Browser workflow signing security.txt inline using private signing key | W5–W6 | 11 | Taha Asadullah | WP-3.1 | `[DONE]` Merged (`33652e2`, audited #143): in-browser Ed25519 cleartext signing with TOTP step-up and server-side verification |
| **WP-3.3** | FR-2.5 | MOD-3: Policy & Cryptography Base | DNS TXT Challenge Ownership Verifier | Node.js DNS challenge record lookup verifying domain ownership | W5–W6 | 11 | Taha Asadullah | WP-3.1 | `[DONE]` Merged (`33652e2`): `BYP-004` independently verified (live DNS 2/2) and `RESOLVED` |
| **WP-3.4** | FR-3.1 | MOD-3: Policy & Cryptography Base | WebCrypto Keypair Generator & Argon2 S2K KeyStore | Ed25519 signing + X25519 encryption keys stored in IndexedDB protected by OpenPGP Argon2 S2K | W5–W6 | 10 | Taha Asadullah | WP-2.2 | `[DONE]` Merged (`33652e2`, audited #144): RFC 9580 v6 Curve25519 + Argon2id S2K IndexedDB keystore (`lib/key-vault.ts`) used by guest restore, tracker, and workspace |
| **WP-4.1** | FR-3.3 | MOD-4: Cryptographic Intake & CVSS | Multi-Recipient OpenPGP Payload Encrypt | In-browser payload encryption targeting Org defenders + Hunter key with neutral operational labels | W7–W8 | 11 | Taha Asadullah | WP-3.4 | `[DONE]` Merged (`33652e2`, `BYP-003` RESOLVED): guest & registered-researcher intake encrypts to program keyring |
| **WP-4.2** | FR-3.5 | MOD-4: Cryptographic Intake & CVSS | Direct-to-R2 Presigned Attachment Upload | Client-side encrypted streaming binary uploads (≤ 25 MB) directly to Cloudflare R2 via presigned URLs | W7–W8 | 7 | Taha Asadullah | WP-4.1 | `[PARTIAL]` Backend presign/commit/list + browser encrypt/upload/decrypt UI (`ReportEvidenceTab.tsx`, `attachments-client.ts`) complete; live external Cloudflare R2 bucket test pending credentials |
| **WP-4.3** | FR-4.1 | MOD-4: Cryptographic Intake & CVSS | Pure TypeScript CVSS 3.1 & 45-Vector Test | 8 Base metric scoring engine asserting 100% parity across FIRST.org suite in CVSS_TEST_FIXTURES.md | W7–W8 | 11 | Taha Asadullah | WP-1.1 | `[DONE]` 45/45 FIRST.org fixtures pass |
| **WP-4.4** | FR-5.1 | MOD-4: Cryptographic Intake & CVSS | In-Browser Decrypt & Basic Triage State | Passphrase key unlocking, decrypted triage view, and basic state transitions (NEW->TRIAGING->ACCEPTED); Week 7 Live Working Prototype | W7–W8 | 11 | Taha Asadullah | WP-4.1 | `[DONE]` Merged (`33652e2`, audited #138/#143): workspace on live API with in-browser decryption and `SafeMarkdown` |
| **WP-5.1** | FR-5.2 | MOD-5: Triage & Commit Verification | Dual-Lane Threading Interface | Confidential conversation thread and private reviewer-only internal notes | W9–W10 | 10 | Taha Asadullah | WP-4.4 | `[DONE]` Merged (`33652e2`, live PG discussions 3/3 PASS): dual-lane encrypted discussions with strict recipient verification |
| **WP-5.2** | FR-5.3 | MOD-5: Triage & Commit Verification | Metadata Notifications & Duplicate Link | Resend email dispatching metadata only; reviewer-driven duplicate linking | W9–W10 | 9 | Taha Asadullah | WP-5.1 | `[DONE]` Merged (`33652e2`, audited #138): Class A metadata outbox with atomic claim-lease + ownership guard, duplicate linking with `FOR UPDATE` + `stateVersion` CAS; live external SMTP pending credentials |
| **WP-5.3** | FR-6.2 | MOD-5: Triage & Commit Verification | GitHub REST API Commit SHA & Branch Check | GitHub API v3 lookup validating commit existence and branch compare inclusion across public/private repos | W9–W10 | 10 | Taha Asadullah | WP-5.1 | `[DONE]` Merged (`33652e2`, audited #143): server-encrypted PAT + GitHub commit/branch verification wired in workspace & `/settings` |
| **WP-5.4** | FR-6.3 | MOD-5: Triage & Commit Verification | Infrastructure Config SHA-256 Hash Binder | Non-code remediation hash generator and deployment environment recording | W9–W10 | 9 | Taha Asadullah | WP-5.3 | `[DONE]` Config snapshot hash + encrypted artifact write AND read-side `decryptAndVerifyConfigSnapshot` verify UI wired in `ReportRemediationTab.tsx` |
| **WP-6.1** | FR-7.2 | MOD-6: Attested Retest & Defense | Attested Retest State Machine & Closure | Attested retest state machine (3 distinct fan-out terminal states), failed retest loopback to ACCEPTED, and ticket reopening | W11–W12 | 10 | Taha Asadullah | WP-5.3 | `[DONE]` Merged (`33652e2`, audited #138/#143): FSM + numbered remediation attempts + live PG core-loop + workspace triage/retest UI |
| **WP-6.2** | FR-8.4 | MOD-6: Attested Retest & Defense | Storage Quota Monitor & Enforcer | Quota enforcement (50 MB DB per tenant / 512 MB Neon, 2 GB R2 per tenant / 10 GB free tier; 90% warning, 100% rejection) | W11–W12 | 6 | Taha Asadullah | WP-1.2 | `[DONE]` Merged (`33652e2`, audited #138/#143): DB trigger metering, intake/reserve buckets, R2 charging, capacity pause + cron resume, quota API + `StorageQuotaPanel` (live PG quotas 7/7 PASS) |
| **ACAD-01**| EV-01 | ACAD: Evaluation & Usability | Controlled Peer Usability Study | Controlled evaluation with 3–5 peers across OWASP Juice Shop targets | W11–W12 | 8 | Taha Asadullah | WP-6.1 | `[NOT STARTED]` |
| **ACAD-02**| EV-02 | ACAD: Evaluation & Usability | Final Project Report & Live Demo Defense | Comprehensive academic report, presentation slides, and defense demo | W11–W12 | 14 | Taha Asadullah | ACAD-01 | `[NOT STARTED]` Mid-term report due (Week 7) |
| **WP-BUF-1**| GOV-01 | GOV: Contingency & Buffer | Project Buffer & Defense Contingency | Distributed buffer for unexpected debugging, security fixes & defense trials | W1–W12 | 28 | Taha Asadullah | WP-1.1 | `[ONGOING]` |

**CORE PLANNED ENGINEERING EFFORT**: **236 Hours**  
**CONTINGENCY & REHEARSAL BUFFER**: **28 Hours**  
**TOTAL ACADEMIC WORKLOAD**: **264 Hours** (Consistent 22.0 Hours / Week across 12 Academic Weeks)

---

### Part B: Commercial Launch & Deployment Extension (Weeks 13–18)

| WBS Code | Req ID | Module / Area | Work Package Name | Deliverable Scope & Concrete Acceptance Criteria | Start–End Week | Est. Hours | Human Owner | Predecessor | Status |
| :--- | :---: | :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **WP-7.1** | FR-1.3 | MOD-7: Commercial Launch | Auth Hardening, TOTP MFA & Password Reset | TOTP MFA enrollment, password reset with immediate session revocation, encrypted totp_secret at rest | W13–W14 | 14 | Taha Asadullah | WP-2.2 | `[DONE]` Merged (`33652e2`, `BYP-002`/`BYP-005` RESOLVED): TOTP MFA, password reset (`/auth/reset-password`) with session kill, researcher registration + `/hunter/reports` |
| **WP-7.2** | FR-1.4 | MOD-7: Commercial Launch | Guided Onboarding & Offline Org Recovery Key | Step-by-step wizard: DNS verification, Offline Master Recovery Key generation, mandatory backup test challenge | W13–W14 | 12 | Taha Asadullah | WP-3.2 | `[DONE]` Merged (`33652e2`, `BYP-004`/`BYP-005` RESOLVED) |
| **WP-7.3** | FR-1.6 | MOD-7: Commercial Launch | Account-Less Guest Submission, Recovery & Invitations | Ephemeral Curve25519 key generation in browser, secret tracking URL issuance with client URI fragment (#token=...&key=...), exportable Guest Recovery Package, multi-device restoration UI (/report/restore), and tokenized private program access enforcement | W13–W14 | 10 | Taha Asadullah | WP-4.1 | `[DONE]` Merged (`33652e2`, audited #144): IndexedDB key vault restore, `#token=` fragment scrub, zero `sessionStorage` |
| **WP-7.4** | FR-8.4 | MOD-7: Commercial Launch | Direct-to-R2 Presigned Upload & Orphan Cleanup | Presigned S3/R2 direct upload route (`/api/uploads/presign`), upload quota verification at issuance, and automated orphan cleanup | W13–W14 | 10 | Taha Asadullah | WP-4.2 | `[PARTIAL]` Presign/commit/cron-orphan-cleanup + UI wired; live Cloudflare R2 bucket verification pending credentials |
| **WP-7.5** | FR-5.4 | MOD-7: Commercial Launch | SLA Countdown Engine & Slack Webhooks | Hourly scheduled SLA cron check, notification outbox worker, visual countdown alerts, and Slack-compatible webhook payloads | W15–W16 | 12 | Taha Asadullah | WP-5.2 | `[DONE]` Merged (`33652e2`, audited #138/#143): hourly cron (`lifecycle-cron.yml`), 3-phase claim-lease outbox, SLA countdown badges, Slack webhook delivery (`team-slack.ts`); live external Slack/SMTP & GitHub Actions secret setup pending |
| **WP-7.6** | FR-7.7 | MOD-7: Commercial Launch | Redacted Evidence Export Engine (PDF & JSON) | Sanitized PDF and JSON closure summary generation documenting timeline, commit SHA/branch, deployment env, and retest attestations | W15–W16 | 10 | Taha Asadullah | WP-6.1 | `[PARTIAL]` JSON closure export built (`GET /api/v1/audit/reports/:id/closure-export`); PDF not built |
| **WP-7.7** | FR-8.6 | MOD-7: Commercial Launch | Merchant of Record (Lemon Squeezy) Billing | Lemon Squeezy checkout integration ($49/mo Team & Free Tier), webhook handler, subscription downgrade, direct bank payouts to Pakistan | W15–W16 | 14 | Taha Asadullah | WP-2.1 | `[ROADMAP]` |
| **WP-7.8** | FR-2.1 | MOD-7: Commercial Launch | Landing Page, Public Docs & Legal Pack | Marketing landing page, public documentation, free RFC 9116 generator tool, Terms of Service, Privacy Policy, DPA, and subprocessor list | W15–W16 | 18 | Taha Asadullah | WP-3.1 | `[PARTIAL]` Public site and guides merged; legal pages are drafts that are not in effect (DEC-050, BYP-007); DPA and subprocessor list not written |
| **WP-7.9** | FR-8.1 | MOD-7: Commercial Launch | Application Security Hardening & Pen-Test Pass | Strict CSP, Subresource Integrity (SRI), CSRF protection on cookies, login/MFA lockout, SSRF checks on GitHub URLs, and self pen-test | W17–W18 | 16 | Taha Asadullah | WP-1.3 | `[ROADMAP]` |
| **WP-7.10**| NFR-01 | MOD-7: Commercial Launch | Observability (Sentry), Environments & Uptime | Sentry error tracking, staging and production database migrations in CI, and external uptime monitoring (BetterStack/UptimeRobot) | W17–W18 | 12 | Taha Asadullah | WP-1.1 | `[ROADMAP]` |
| **WP-7.11**| FR-1.2 | MOD-7: Commercial Launch | SuperAdmin Abuse Management & Console | Administrative dashboard to inspect tenant counts, view platform error rates, handle abuse reports, and suspend abusive tenants | W13–W14 | 8 | Taha Asadullah | WP-2.3 | `[ROADMAP]` |
| **WP-7.12**| FR-8.7 | MOD-7: Commercial Launch | Disaster Recovery & GDPR Hard Deletion | Automated daily PostgreSQL + R2 backup restore drill in sandbox, customer hard-deletion workflow, and incident response runbook | W17–W18 | 8 | Taha Asadullah | WP-1.2 | `[ROADMAP]` |
| **WP-BUF-2**| GOV-02 | GOV: Contingency & Buffer | Commercial Pilot Support & Launch Buffer | Buffer for unexpected billing edge cases, webhook debugging, and production pilot customer support | W17–W18 | 16 | Taha Asadullah | WP-7.7 | `[ROADMAP]` |

**COMMERCIAL EXTENSION WORKLOAD**: **160 Hours** (Planned Engineering: 144h + Commercial Contingency: 16h)  
**TOTAL DOCUMENTED PROJECT WORKLOAD**: **424 Hours** (Academic Baseline: 264h + Commercial Extension: 160h across 38 Work Packages)

---

## Sheet 3: RACI Governance Matrix

* **R (Responsible)**: Taha Asadullah (Carries out engineering implementation).
* **A (Accountable)**: Taha Asadullah (Single human individual with ultimate delivery accountability).
* **C (Consulted)**: Sir Umar Hayat (Academic Supervisor providing guidance and defense evaluation).
* **I (Informed)**: Department Faculty Panel (Academic stakeholders updated at milestone boundaries).

| Module Code | Module Name | Human Accountable (Taha) | Supervisor (Sir Umar) | Faculty Panel (PTUT) | Technical Standards & Governance Reference |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **MOD-1** | Foundation, RLS & Markdown Sanitization | **A / R** | C | I | PostgreSQL Row-Level Security & OWASP ASVS v4.0 |
| **MOD-2** | Multi-Tenancy, Auth & Server RBAC | **A / R** | C | I | NIST SP 800-63B Authentication & Multi-Tenant RBAC |
| **MOD-3** | RFC 9116 Policy & Browser Keygen | **A / R** | C | I | IETF RFC 9116 (security.txt) & W3C WebCrypto API |
| **MOD-4** | Client Cryptography & CVSS 3.1 | **A / R** | C | I | IETF RFC 9580 (OpenPGP v6) & FIRST CVSS 3.1 Standard |
| **MOD-5** | Confidential Triage & GitHub Validation | **A / R** | C | I | GitHub REST API v3 & ISO/IEC 29147 Vulnerability Disclosure |
| **MOD-6** | Attested Retest & Quota Management | **A / R** | C | I | ISO/IEC 30111 Vulnerability Handling Processes |
| **MOD-7** | Commercial Deployment, Billing & Hardening | **A / R** | C | I | SaaS Merchant-of-Record & Cloud Security Hardening |
| **ACAD** | Usability Study & FYP Defense | **A / R** | C | I | IEEE 830-1998 Standards & PTUT FYP Evaluation Criteria |

---

## Sheet 4: Sprint Milestones & Delivery Schedule

| Sprint ID | Academic Weeks | Target Work Packages | Key Engineering Deliverables | Prerequisite Gates & Evaluation | Planned Hours | Status |
| :--- | :--- | :--- | :--- | :--- | :---: | :---: |
| **Sprint 1** | Weeks 1–2 | WP-1.1 to WP-1.4 + Buffer (4h) | Monorepo scaffolding, PostgreSQL RLS schema, AST sanitization, and UI tokens | Gate 0: Foundation Review | 44 | `[PARTIAL]` |
| **Sprint 2** | Weeks 3–4 | WP-2.1 to WP-2.4 + Buffer (4h) | Tenant registration, DB-backed sessions, server RBAC, and shared store rate limiter | Gate 1: Identity & Multi-Tenancy | 44 | `[PARTIAL]` |
| **Sprint 3** | Weeks 5–6 | WP-3.1 to WP-3.4 + Buffer (4h) | RFC 9116 download, in-browser PGP cleartext signing, DNS TXT verifier, Ed25519 keypair generator | Gate 2: Policy & Keys | 44 | `[PARTIAL]` |
| **Sprint 4** | Weeks 7–8 | WP-4.1 to WP-4.4 + Buffer (4h) | Dual-recipient encryption, direct R2 presigned upload, pure TS CVSS 3.1 engine, in-browser decryption | **Gate 3: Working Prototype Demonstration** | 44 | `[PARTIAL]` Gate 3 pending |
| **Sprint 5** | Weeks 9–10 | WP-5.1 to WP-5.4 + Buffer (6h) | Dual-lane triage threads, metadata email alerts, GitHub commit & branch compare validation, config SHA binder | Gate 4: Remediation Evidence | 44 | `[PARTIAL]` |
| **Sprint 6** | Weeks 11–12 | WP-6.1, WP-6.2, ACAD-01, ACAD-02 + Defense Buffer (6h) | Attested retest state machine, storage quotas, Juice Shop usability study, final thesis & demo defense | **Gate 5: Academic FYP Defense Certified** | 44 | `[NOT STARTED]` |
| **Sprint 7** | Weeks 13–14 | WP-7.1, WP-7.2, WP-7.3, WP-7.4, WP-7.11 | TOTP MFA, offline recovery key onboarding, account-less guest intake & recovery, direct R2 upload hardening, SuperAdmin | Gate 6: Commercial Core Intake | 54 | `[PARTIAL]` |
| **Sprint 8** | Weeks 15–16 | WP-7.5, WP-7.6, WP-7.7, WP-7.8 | SLA countdown engine & Slack webhooks, redacted PDF export, Lemon Squeezy MoR billing, landing page & legal | Gate 7: Commercial Operations Ready | 54 | `[ROADMAP]` |
| **Sprint 9** | Weeks 17–18 | WP-7.9, WP-7.10, WP-7.12, WP-BUF-2 | Security hardening & pen-test pass, Sentry observability, disaster recovery sandbox drill, launch buffer | **Gate 8: Commercial Production Release** | 52 | `[ROADMAP]` |

**TOTAL PLANNED SPRINT HOURS**: **424 Hours** across 9 Sprints (Weeks 1–18)

---

## Sheet 5: Infrastructure Budget & Financial Viability

### Part A: Academic Demonstration Budget (Zero-Cost Baseline)

| Infrastructure Layer | Platform Provider | Provisioned Cloud Tier | Resource Allocations & Quotas | Monthly Cost ($USD) |
| :--- | :--- | :--- | :--- | :---: |
| **Application & API Gateway** | Vercel Cloud | Hobby Developer Tier | Edge CDN, serverless functions, global SSL certificate | 0.00 |
| **Relational Database** | Neon Serverless | PostgreSQL Free Tier | 512 MB storage, connection pooling via PgBouncer (50 MB / tenant demo) | 0.00 |
| **Encrypted File Storage** | Cloudflare R2 | Free Tier Object Storage | 10 GB storage allowance, zero egress bandwidth fees (2 GB / tenant demo) | 0.00 |
| **Transactional Email** | Resend API | Developer Free Tier | 3,000 minimal-metadata triage notifications / month | 0.00 |
| **CI/CD Build Automation** | GitHub Actions | Standard Runner Free Tier| 2,000 automated build & test minutes / month | 0.00 |

**TOTAL DEMO INFRASTRUCTURE COST**: **$0.00 / Month** (Demonstrates full FYP feasibility with zero external cash outlay)

### Part B: Commercial Production Cloud Budget (10–25 Tenants)

| Infrastructure Layer | Commercial Provider | Provisioned Commercial Tier | Purpose & Quota Bounds | Monthly Cost ($USD) |
| :--- | :--- | :--- | :--- | :---: |
| **Application & API Gateway** | Vercel Pro | Pro Team Tier ($20 / seat) | Commercial SLA, hourly SLA crons, zero cold starts | 20.00 |
| **Production Database** | Neon Serverless | Launch Tier Baseline | PostgreSQL 16 (10 GB storage, PITR branching, autoscaling compute) | 19.00 |
| **Encrypted Object Storage** | Cloudflare R2 | Pay-As-You-Go ($0.015/GB-mo) | Encrypted report attachments, 50 GB pooled baseline, zero egress fees | 0.75 |
| **Transactional Email Delivery** | Resend / Postmark Pro | Essential Commercial Tier | High deliverability minimal-metadata notifications (50,000/mo) | 20.00 |
| **Domain & DNS Registration** | Cloudflare Registrar | `.com` / `.security` TLD | Amortized domain registrar fee ($15.00/year) | 1.25 |
| **Merchant of Record Gateway** | Lemon Squeezy | MoR Billing & Global Tax | Handles global VAT, sales tax, direct bank payouts to Pakistan (5% + 50¢/tx) | 0.00 |

**TOTAL PRODUCTION OPERATING BASELINE**: **~$61.00 / Month** (100% covered by 2 paying tenants on the $49/mo Team plan)

---

*--- End of Work Breakdown Structure (WBS) ---*
