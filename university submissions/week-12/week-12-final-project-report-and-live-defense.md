# BugBountyTrack (Tracewren) — Final FYP Project Report & Live Defense Consolidation (Week 12)

| Academic Parameter | Specification |
| :--- | :--- |
| **Project Identifier** | `PTUT - PRJ - 089` |
| **Project Title** | **BugBountyTrack (Web App: Tracewren) — Multi-Tenant Vulnerability Disclosure Platform with Client-Side Cryptographic Isolation and Evidence-Based Remediation Tracking** |
| **Student Author** | **Taha Asadullah** (Roll No: `24-ST-013`, Section: `SET-B`, Batch `24-SET-Fall`) |
| **Academic Supervisor** | **Sir Umar Hayat** (Assistant Professor, Department of Software Engineering Technology) |
| **Institution** | Punjab Tianjin University of Technology (PTUT), Lahore |
| **Milestone** | **Week 12 — Final Project Report & Live Defense** |
| **Verified Codebase Baseline** | `https://github.com/Taha-Asad/Tracewren` — branch `feat/pro-01-merge` (`HEAD 0b94b43`, `2026-12-30`) |

---

## 1. Abstract & Problem Statement

Small and medium software engineering teams (`5–50` developers) lack a trustworthy, affordable vulnerability disclosure channel that does not surrender plaintext zero-day exploit payloads to a third-party SaaS vendor. Falling back to ad-hoc `security@company.com` email inboxes or standard issue trackers causes missing RFC 9116 (`security.txt`) discovery manifests, account-registration friction for ethical researchers, subjective severity disputes, and a "fix-and-forget" verification gap where vulnerabilities are closed without verifiable commit linkage or attested retesting.

**BugBountyTrack** (web interface branded **Tracewren**, `DEC-043`) solves these gaps as a multi-tenant Vulnerability Disclosure Platform combining:
1. **Browser-Signed RFC 9116 `security.txt` & Safe Harbor Discovery** (`FR-2.1`–`2.5`, verbatim disclose.io CC0 1.0 Safe Harbor, `DEC-049`),
2. **Zero-Plaintext Client-Side RFC 9580 OpenPGP v6 (`Curve25519`) Payload & Attachment Encryption** (`FR-3.1`–`3.8`, Argon2id S2K `IndexedDB` vault, account-less guest submission & `.bbt-recovery.json` recovery),
3. **Deterministic FIRST.org CVSS 3.1 Scoring Engine** (`FR-4.1`–`4.4`, 45/45 official NVD fixtures passing, zero third-party CVSS dependencies),
4. **Evidence-Based Remediation & 15-State Attested Retest Lifecycle** (`FR-5.1`–`7.7`, server-side GitHub commit/branch ancestry checks, proof-backed configuration fixes, dual-lane `Class B`/`Class C` threads, and append-only Ed25519 hash-chained audit logging), and
5. **Defense-in-Depth Multi-Tenant Isolation** (`FR-1.1`, `FR-8.2`, `ENABLE + FORCE ROW LEVEL SECURITY` under non-superuser `bbt_app_runtime` + 14 composite `(organization_id, id)` foreign keys, `DEC-052`).

---

## 2. Complete 12-Week Delivery Ledger

| Week | Milestone | Primary Engineering & Academic Deliverables |
| :---: | :--- | :--- |
| **1** | Problem Discovery & Personas | `WEEK_1_DISCOVERY_REPORT.md`, `WEEK_1_PART_A_USER_PERSONAS.docx`, `WEEK_1_PART_B_CHARTER_AND_MVP.docx`, `HOD_PROPOSAL.md`, `BugBountyTrack_HOD_Presentation.pptx` |
| **2** | IEEE 830 SRS, BRD & WBS | `SRS.docx` (Rev 2.8), `SRS_UNIVERSITY_SUBMISSION.docx`, `BRD.docx`, `WBS.xlsx`, `TRACEABILITY_MATRIX.docx`, 6 UML/ERD diagrams |
| **3** | High-Level Architecture | `HIGH_LEVEL_ARCHITECTURE.docx` (synced to Rev 1.4 on `2026-12-29`), `KEY_MANAGEMENT.md`, 3-tier & DFD diagrams |
| **4** | Database Modeling & UI Design | 31-model / 15-enum Prisma schema in `bbt_core`, 29 timestamped SQL migrations, Tracewren light-first navy design system (`apps/web/DESIGN.md`) |
| **5** | Scaffolding & Core Auth Layer | Decoupled NestJS 12 + Next.js 16 monorepo, Argon2id (`64 MiB, t=3, p=4`), constant-time login defense, DB-hashed sessions, TOTP MFA + 10 recovery codes, RBAC guards |
| **6** | Core Business Logic & Vertical Slice | Pure TypeScript FIRST.org CVSS 3.1 engine (45/45 NVD fixtures), `ValidationPipe`, `PrismaExceptionFilter`, end-to-end report ingestion slice |
| **7** | Live Working Prototype Milestone Gate | 39-check browser E2E smoke suite (`apps/web/e2e/run.sh`), Mid-Term Presentation (`BugBountyTrack_MidTerm_Presentation.pptx`), `LIVE_DEMO_AND_SUPERVISOR_DEFENSE_GUIDE.md` |
| **8** | Secondary Modules & Third-Party APIs | GitHub REST API v3 verification & 30/page commit picker (`FR-6.2`/`FR-6.4`), Class A email outbox, SSRF-locked Slack webhooks, in-app inbox (`FR-5.6`), hint-only SSE (`/api/v1/live`), 3-phase claim-lease hourly cron (`FR-5.4`), search/filter/batch re-wrap |
| **9** | Admin Workstation & UX Polish | Unified `WorkspaceApp` (`/workspace` + `/settings`), 15m key idle auto-lock, member offboarding with last-defender `409` guard, governance analytics (`OverviewView`, `HistoryView`, `ThanksGraph`), responsive layouts down to `320px`, `role="status"` undo toasts |
| **10** | Automated Testing & Security Audits | **576 API + 343 Web + 39 E2E + 11/12 live PG suites**, **86.96% API / 98.02% Web statement coverage** (`clover.xml`), Trivy SARIF CI scanning, 106-vector OWASP XSS sanitization + nonce CSP, **16/16 `SECURITY`/`AUTH`/`DATA_INTEGRITY` bypasses RESOLVED** |
| **11** | Zero-Cost Cloud Deployment & CI/CD | `$0.00/mo` Vercel two-service deployment (`vercel.json`, `sin1`, SSL) + Neon PostgreSQL 16 + `Dockerfile`, GitHub Actions (`ci.yml`, `deploy.yml`, `lifecycle-cron.yml`), `GET /api/v1/health` (400 MiB warning) |
| **12** | **Final Report & Live Defense** | Consolidated Final FYP Report, synchronized `.docx`/`.xlsx` deliverables, 53 architectural decisions (`DEC-001`–`DEC-053`), and live defense package |

---

## 3. Final Architecture, Security & Verification Summary

### 3.1 Production Stack (`DEC-027`, `DEC-044`)
- **Frontend (`apps/web`)**: Next.js 16.4 (App Router), React 19.3, TypeScript, Mantine 9.8, OpenPGP.js 6.3, per-request nonce CSP, `rehype-sanitize` Markdown pipeline.
- **Backend (`apps/api`)**: NestJS 12 (17 modules, 26 controllers), Node.js 22 LTS, Prisma 6.19, PostgreSQL-backed `@nestjs/throttler`, Argon2id, OpenPGP.js 6.3.
- **Database (`bbt_core`)**: PostgreSQL 16 (29 SQL migrations), `ENABLE + FORCE ROW LEVEL SECURITY` on all tenant tables, non-superuser `bbt_app_runtime` (`NOBYPASSRLS`), `bbt_fn_owner` `SECURITY DEFINER` lookups, 14 composite `(organization_id, id)` FKs (`DEC-052`), and append-only dual hash-chained `audit_events` with Ed25519 checkpoints.

### 3.2 Final Empirical Test & Coverage Summary (`2026-12-29`)

| Verification Gate | Result | Notes |
| :--- | :---: | :--- |
| **API Unit & Integration (`apps/api`)** | **576 / 576 PASS** | 76 spec/e2e files; `clover.xml` coverage: **86.96% stmts**, **78.66% branches**, **91.61% funcs** |
| **Web Unit & Security (`apps/web`)** | **343 / 343 PASS** | 45 spec files; `clover.xml` coverage: **98.02% stmts**, **85.06% branches**, **97.83% funcs**; 106/106 OWASP XSS vectors |
| **Browser E2E Smoke Suite (`apps/web/e2e/run.sh`)** | **39 / 39 PASS** | Full encrypted submission, triage, GitHub fix verification, retest, re-seal, inbox, and audit verification |
| **Live PostgreSQL 16 (`run-live-pg.sh`)** | **11 / 12 PASS** | 29 migrations, schema parity `PASS`, RLS + composite FK checks 1–9, `BYP-002` 5/5, quotas 7/7, cron 4/4 *(1/12 exception: `_bbt-challenge.wreckwright.com` DNS record intentionally changed after `2026-12-21` proof)* |
| **Security Bypass Ledger (`BYPASS_LEDGER.md`)** | **0 Open Security Bypasses** | 16/16 `SECURITY`/`AUTH`/`DATA_INTEGRITY` resolved; only non-security legal draft notice `BYP-007` remains open |
| **Static Builds & Linting** | **0 Errors** | Clean `nest build`, `next build`, `eslint`, and `prisma validate` |

---

## 4. Honest Academic Limitations & Future Work (`ASM-001`)

To uphold strict academic integrity, all remaining non-prototype / external / commercial items are explicitly declared rather than overstated:
1. **External Cloud Credentials**: Live Cloudflare R2, Cloudflare Turnstile, SMTP/Resend, Slack webhook, and GitHub Actions `lifecycle-cron.yml` secrets are built and unit/integration-tested with stand-ins, awaiting production credential provisioning.
2. **Performance & Human Evaluation Gates**: `NFR-01` (`k6` load run via `apps/api/test/perf/k6-smoke.js`), `NFR-02` (50-run Chromium encryption benchmark), `NFR-04` / `ACAD-01` (3–5 peer usability study, `SUS >= 75.0`), and `DISCOVERY_INTERVIEW_LOG.md` (`0/4` live target-user interviews) remain transparently marked pending.
3. **Commercial Launch Extensions (Weeks 13–18 Roadmap)**: Counsel-approved `/privacy` and `/terms` (`BYP-007`), `FR-7.7a` PDF Associated File closure export (JSON export `bbt-closure-export-v1` is live), Lemon Squeezy Merchant-of-Record billing (`DEC-022` / `WP-7.7`), Sentry observability (`WP-7.10`), multi-tenant SuperAdmin console (`WP-7.11`), and self-service GDPR hard deletion (`WP-7.12`).

---

## 5. Final Live Defense Execution Script (5–7 Minutes)

1. **Public Program & Zero-Plaintext Guest Submission (90s)**: Open `/programs/[slug]`, show scope, disclose.io Safe Harbor, company banner, and submit an encrypted report in-browser (`#token=` fragment scrubbed; `.bbt-recovery.json` exported).
2. **Defender Workspace & In-Browser OpenPGP v6 Decryption (90s)**: Open `/workspace`, unlock the Argon2id-protected private key from `IndexedDB`, and decrypt the sealed report title and PoC payload (demonstrating zero plaintext in DB).
3. **Deterministic CVSS 3.1 Rescoring & Dual-Lane Triage (90s)**: Score via `POST /api/v1/reports/:id/cvss` (FIRST.org Appendix A math) and show strict separation between Researcher Coordination (Class B) and Internal Notes (Class C).
4. **Evidence-Based Remediation, Attested Retest & Audit Verification (90s)**: Link a GitHub-verified commit (or `FIX_PROOF` config change), complete attested retest closure, and click **Verify Chain** in `HistoryView` (`GET /api/v1/audit/verify`).
5. **Automated Test & Security Proof (60s)**: Show `576` API + `343` Web + `39` E2E + `11/12` live PostgreSQL RLS results and `BYPASS_LEDGER.md` (`0` open security bypasses).

---

## 6. PTUT Academic Rubric Alignment (`Lab_Rubrics_Workbook`)

| Rubric Component (Domain / PLO) | Target (Above Expectation — 4) | Verified Project Evidence (`PTUT - PRJ - 089`) |
| :--- | :--- | :--- |
| **Recording Measurements** *(Cognitive/Psychomotor)* | Record accurate measurements consistently | Exact automated verification metrics recorded without fabrication: `576` API tests (`86.96%` stmts), `343` Web tests (`98.02%` stmts), `39` E2E checks, `11/12` live PG suites, `45/45` FIRST.org CVSS fixtures, `106` OWASP XSS vectors. |
| **Investigation** *(Software)* | Formulate/evaluate parameters by assessing data | Root-cause investigations across 16 resolved security bypasses (`BYP-001`–`BYP-018`), cross-tenant FK analysis (`DEC-052`), GitHub `403` rate-limit classification (`DEC-051`), and PostgreSQL `53100` disk-full handling. |
| **Design / Development of Solution** *(Software)* | Design/develop solution and add features beyond baseline | Full zero-plaintext RFC 9580 OpenPGP v6 architecture, 15-state attested retest FSM, 14 composite tenant FKs + `FORCE RLS`, plus extensions: per-program GitHub repos (`DEC-047`), `FIX_PROOF` file areas (`DEC-048`), company banners & top contributors (`DEC-049`), in-app inbox (`FR-5.6`), and hint-only SSE (`DEC-040`). |
| **Software Usage** *(Software)* | Adept use of tools & advanced features | Advanced usage of PostgreSQL 16 (`FORCE RLS`, `SECURITY DEFINER`, advisory locks, triggers, savepoints), Prisma 6, NestJS 12 guards/filters, Next.js 16 nonce CSP, OpenPGP.js v6, Vitest, Docker multi-stage builds, Vercel multi-service `vercel.json`, and GitHub Actions (CI + Trivy SARIF + HMAC cron). |
| **Programming Language** *(Software)* | Efficiently complete tasks using advanced constructs | Strict end-to-end TypeScript across 17 NestJS modules and Next.js 16 App Router with `0` compiler errors, `0` ESLint errors, pure-TS CVSS 3.1 engine, and type-safe DTO/guard/filter pipelines. |
| **Professional Ethics (`PLO8`)** | Exemplary ethics in reporting and attribution | Zero fabricated interview quotes (`DISCOVERY_INTERVIEW_LOG.md`), zero silent security bypasses (`BYPASS_LEDGER.md`), verbatim CC0 1.0 disclose.io Safe Harbor attribution (`DEC-049`), explicit `"not in effect"` draft notices on `/privacy` and `/terms` (`BYP-007`), and transparent disclosure of pending external/academic items (`ASM-001`). |
| **Contribution (`PLO9`)** | Full preparation, agreed tasks completed + additional resources | Single accountable author (`Taha Asadullah`, `24-ST-013`) delivering all 12 weekly milestones, 53 documented ADRs (`DEC-001`–`DEC-053`), compiled Word/Excel deliverables, and live demo defense guides. |
| **Report Writing (`PLO10`)** | All relevant sections completed accurately and on time | Complete, synchronized academic documentation set (`SRS.docx`, `HIGH_LEVEL_ARCHITECTURE.docx` Rev 1.4, `TRACEABILITY_MATRIX.docx`, `WBS.xlsx`, and 12 weekly `PROGRESS_REPORT.md` submissions). |
| **Lab Task Management (`PLO11`)** | Manages tasks well within given timeframe | All 12 academic weekly milestones executed and archived on schedule with full Git commit traceability and synchronized Google Drive submission folders (`Week 1`–`Week 12`). |
