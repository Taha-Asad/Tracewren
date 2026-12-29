# BugBountyTrack — Week 7: Live Working Prototype Milestone Gate & Mid-Term Progress Report

**Project Identifier**: `PTUT - PRJ - 089`  
**Project Title**: **BugBountyTrack (Web App: Tracewren) — Multi-Tenant Vulnerability Disclosure Platform with Client-Side Cryptographic Isolation and Evidence-Based Remediation Tracking**  
**Candidate Name**: **Taha Asadullah** (Roll No: `24-ST-013`, Section: `SET-B`)  
**Academic Supervisor**: **Sir Umar Hayat** (Assistant Professor, Department of Software Engineering Technology)  
**Academic Institution**: Punjab Tianjin University of Technology (PTUT), Lahore  
**Milestone Period**: **Week 7 — Live Working Prototype Milestone Gate (Mid-Term Evaluation)**  
**Document Revision**: `Version 1.0 (Mid-Term Baseline — 2026-12-29)`  
**Verified Repository Baseline**: `feat/pro-01-merge` (`HEAD 50d4534`, `https://github.com/Taha-Asad/Tracewren`)  

---

## Executive Summary & Milestone Gate Scope

Milestone Week 7 marks the **Live Working Prototype Milestone Gate (Gate 3)** for **BugBountyTrack** (`PTUT - PRJ - 089`, web interface branded **Tracewren** per `DEC-043`). Building on the requirements baseline (Weeks 1–2), 3-tier zero-plaintext architecture (Week 3), database modeling and wireframes (Week 4), multi-tenant scaffolding and Argon2id/TOTP auth layer (Week 5), and CVSS 3.1 + vertical slice engine (Week 6), this milestone delivers a **verified, end-to-end live working prototype** ready for faculty supervisor evaluation:

1. **End-to-End Functional User Journey (39/39 Browser Smoke Checks Passing)**: Automated and live-demonstrable flow from organization workspace creation and 8-step guided onboarding through public program discovery, account-less guest submission (with browser-side RFC 9580 OpenPGP v6 Curve25519 encryption), in-browser triage decryption, deterministic FIRST.org CVSS 3.1 rescoring, dual-lane encrypted discussions, GitHub-verified remediation (commit ancestry or proof-backed configuration change), and attested retest closure backed by an append-only hash-chained audit ledger.
2. **Defense-in-Depth Multi-Tenant Isolation (`FR-1.1`, `FR-8.2`, `DEC-052`)**: 30 Prisma SQL migrations in schema `bbt_core`, `ENABLE + FORCE ROW LEVEL SECURITY` enforced under non-superuser role `bbt_app_runtime` (`NOBYPASSRLS`), `SECURITY DEFINER` lookups owned by `bbt_fn_owner`, and 14 composite `(organization_id, id)` foreign keys preventing cross-tenant references at the database engine level.
3. **Comprehensive Automated Verification (958+ Automated Checks Passing)**: **576 API unit tests**, **343 Web unit tests**, **39 browser E2E smoke tests**, **11/12 live PostgreSQL 16 integration suites**, and **0 TypeScript / ESLint errors**, wired into GitHub Actions CI (`ci.yml` and `deploy.yml`).
4. **Zero Open Security Bypasses**: All 16 previously logged `SECURITY`, `AUTH`, and `DATA_INTEGRITY` bypasses (`BYP-001`–`BYP-005`, `BYP-008`–`BYP-018`) are independently verified and `RESOLVED` in `BYPASS_LEDGER.md`. Remaining deferred items (live external R2/SMTP/Turnstile/Slack credentials, `k6` and Chromium perf runs, peer usability study `ACAD-01`, and draft legal text `BYP-007`) are transparently documented with zero fabricated claims.

---

## 1. Cumulative Mid-Term Engineering Progress (Weeks 1–7)

| Week | Milestone | Core Deliverables & Verified Status |
| :---: | :--- | :--- |
| **Week 1** | Problem Discovery, Personas & Project Charter | 4 operational frictions (`FRC-01`–`FRC-04`), 2 provisional composite personas (Alex Rivera & Sarah Chen), 5 Core MVP features, HOD Proposal & Deck. *(Live discovery interviews tracked transparently as `PENDING_LIVE_INTERVIEWS` in `DISCOVERY_INTERVIEW_LOG.md`.)* |
| **Week 2** | Software Requirements Specification (`SRS`) & WBS | IEEE 830 / ISO 29148 SRS (`Revision 2.8`), Table 2.1 cryptographic classification, Table 2.2 RBAC permission matrix, `FR-1`–`FR-8`, `UC-01`–`UC-07`, `NFR-01`–`NFR-09`, WBS (`WBS.xlsx`), and BRD. |
| **Week 3** | High-Level Architecture & Cloud Topology | 3-tier zero-plaintext architecture, DFDs, trust boundaries, key management spec (`KEY_MANAGEMENT.md`), synchronized to **Revision 1.4** (`2026-12-29`) reflecting the as-built Next.js 16 + NestJS 12 + PostgreSQL 16 + Vercel/Neon topology (`DEC-027`, `DEC-044`). |
| **Week 4** | Database Modeling & UI Wireframes | 33-model / 14-enum Prisma schema in `bbt_core`, 30 timestamped SQL migrations, and Tracewren light-first navy interface system (`apps/web/DESIGN.md`, `DEC-043`). |
| **Week 5** | Project Scaffolding & Core Auth Layer | Monorepo (`apps/api`, `apps/web`), Argon2id (`64 MiB, t=3, p=4`), constant-time login timing defense, SHA-256 DB-backed sessions, mandatory `ORG_OWNER` TOTP MFA with 10m step-up and 10 one-time recovery codes (`DEC-036`), and RBAC guards. |
| **Week 6** | Core Business Logic & Vertical Slice | Pure TypeScript FIRST.org CVSS 3.1 engine (45/45 official NVD fixtures passing), strict DTO `ValidationPipe`, `PrismaExceptionFilter`, and end-to-end report ingestion slice. |
| **Week 7** | **Live Working Prototype Milestone Gate** | Full encrypted triage-to-retest lifecycle, 39-check browser E2E smoke suite, live PostgreSQL 16 RLS + composite FK verification (`DEC-052`), `FR-6.4` GitHub error & `53100` disk-full compliance (`DEC-051`), CI test wiring, synchronized `.docx`/`.xlsx` deliverables, and Mid-Term Slide Deck. |

---

## 2. As-Built Prototype Architecture & Verified Capabilities

### 2.1 Implemented Stack (`DEC-027`, `DEC-044`)
- **Frontend (`apps/web`)**: Next.js 16.4 (App Router), React 19.3, TypeScript, Mantine 9.8, OpenPGP.js 6.3, per-request nonce CSP (`src/proxy.ts`, `src/lib/csp.ts`), `rehype-sanitize` allowlist Markdown renderer (`src/lib/markdown-pipeline.ts`).
- **Backend (`apps/api`)**: NestJS 12 on Node.js 22 LTS, 17 feature modules, 26 controllers, Prisma 6.19, PostgreSQL-backed `@nestjs/throttler` (`PgThrottlerStorage`), Argon2id, OpenPGP.js 6.3.
- **Database (`bbt_core`)**: PostgreSQL 16 (Neon for hosting; disposable local PostgreSQL 16 for live RLS verification), 30 SQL migrations, `ENABLE + FORCE ROW LEVEL SECURITY` on all tenant tables, 14 composite `(organization_id, id)` foreign keys (`DEC-052`), append-only dual hash-chained `audit_events` with Ed25519 checkpoints (`FR-8.5`).

### 2.2 End-to-End Functional Capabilities Verified in Prototype

| Domain | SRS / DEC Anchor | Implemented & Verified Behavior |
| :--- | :--- | :--- |
| **Onboarding & Identity** | `FR-1.3`, `FR-1.4`, `DEC-036`, `DEC-048` | 8-step guided wizard: workspace setup, TOTP MFA + 10 recovery codes, DNS TXT ownership challenge, browser OpenPGP v6 personal keypair + `.bbt-user-keys.json` backup, offline Master Recovery Key decryption challenge, team invites, optional GitHub PAT connection, and program activation. |
| **Public Discovery & Policy** | `FR-1.5a/b`, `FR-2.1`–`2.5`, `DEC-049` | Public `/programs` directory and `/programs/[slug]` pages with company banner upload (JPEG/WebP, magic-byte validated, EXIF-stripped), structured `IN_SCOPE`/`OUT_OF_SCOPE` tables, verbatim disclose.io CC0 1.0 Safe Harbor (`/safe-harbor`), top contributors wall, and browser-signed RFC 9116 `security.txt`. |
| **Zero-Plaintext Intake & Guest Tracking** | `FR-1.6a–f`, `FR-3.1`–`3.5`, `DEC-041` | Account-less guest and registered-researcher intake encrypted in-browser to program defenders + offline recovery key + submitter key using RFC 9580 v6 Curve25519 and Argon2id S2K (`IndexedDB` vault, zero `sessionStorage`, 15-minute idle auto-lock). Guest links scrub `#token=` via `history.replaceState` and export `.bbt-recovery.json`. |
| **Triage, CVSS & Dual-Lane Threads** | `FR-4.1`–`4.4`, `FR-5.1`–`5.6`, `DEC-035`, `DEC-040` | Unified `WorkspaceApp` (`/workspace` + `/settings` preserving unlocked key), 45/45 FIRST.org CVSS 3.1 calculator with server-side `POST /api/v1/reports/:id/cvss` rescoring, strictly separated `RESEARCHER_ORG` (Class B) vs. `REVIEWER_INTERNAL` (Class C) threads, in-app notification inbox (archive/delete/undo), and hint-only SSE live updates (`GET /api/v1/live`). |
| **Remediation & Attested Retest** | `FR-6.1`–`6.4`, `FR-7.1`–`7.7`, `DEC-046`–`048`, `DEC-051` | 15-state lifecycle FSM, server-side GitHub commit existence + branch ancestry verification against each program's bound repo with `FR-6.4` error codes + `Retry-After`, proof-backed configuration fixes (1–5 `FIX_PROOF` encrypted attachments), numbered remediation attempts, `RETEST_FAILED` loopback, `VERIFIED_RESEARCHER` / `VERIFIED_INTERNAL` / `CLOSED_UNVERIFIED_TIMEOUT` closures, post-offboarding key re-wrap UI (`/settings#reseal`), and JSON closure export (`bbt-closure-export-v1`). |
| **Quotas, Cron & Audit Ledger** | `FR-5.4`, `FR-8.4`, `FR-8.5`, `DEC-028`, `DEC-051` | PostgreSQL trigger-enforced tenant DB quotas + `53100` physical disk-full `503` handling, capacity-pause savepoint wrapper, 3-phase claim-lease hourly lifecycle cron (`POST /api/cron/lifecycle-evaluate`), and append-only SHA-256 + Ed25519 checkpoint audit chain (`GET /api/v1/audit/verify`). |

---

## 3. End-to-End Smoke Test & Empirical Verification Matrix

All automated checks below were executed on `2026-12-29` against branch `feat/pro-01-merge`:

| Verification Layer | Command / Suite | Result | Scope Covered |
| :--- | :--- | :---: | :--- |
| **API Unit & Integration** | `npm --prefix apps/api run test` | **576 / 576 PASS** | Auth, TOTP/replay, RBAC, CVSS 3.1 (45 FIRST.org fixtures), FSM, dual-lane threads, GitHub `FR-6.4`, quotas & `53100`, audit chain, cron, key lifecycle, banners. |
| **Web Unit & Security** | `npm --prefix apps/web run test` | **343 / 343 PASS** | OpenPGP v6 Argon2id S2K, `IndexedDB` vault, 106-vector OWASP XSS sanitization (`rehype-sanitize`), nonce CSP, workspace triage & re-wrap, disclose.io verbatim Safe Harbor check, legal draft notices. |
| **Browser E2E Smoke Suite** | `bash apps/web/e2e/run.sh` | **39 / 39 PASS** | Full user journey: `1-setup.cjs` (sign-up, onboarding, program creation), `2-report.cjs` (guest & researcher encrypted intake), `3-fix.cjs` (decrypt, rescore, fix verification, attested retest), `4-rest.cjs` (re-wrap, inbox, settings, own-program view, audit verification). |
| **Live PostgreSQL 16 Suite** | `bash apps/api/test/live-pg/run-live-pg.sh` | **11 / 12 PASS** | 30 migrations from empty DB, schema parity `PASS`, `FORCE RLS` + 14 composite FKs (`rls-checks.sql` checks 1–9), `bbt_app_runtime` isolation, quotas, discussions, guest PoP actions, security.txt signing, lifecycle cron. *(1/12 exception: `domain-verification.e2e-spec.ts` passed against live DNS on `2026-12-21` [`BYP-004`]; `_bbt-challenge.wreckwright.com` was intentionally changed afterward.)* |
| **Lint & Static Types** | `npm --prefix apps/web run lint`, `npm --prefix apps/api run build`, `npm --prefix apps/web run build` | **0 Errors** | Clean TypeScript compilation and ESLint compliance across monorepo; wired into `.github/workflows/ci.yml` and `.github/workflows/deploy.yml`. |

---

## 4. Documented Architectural Decisions & Honest Limitations

In accordance with `ASM-001` (engineering transparency over inflated claims), all known deviations and pending external/academic items are formally recorded:

1. **Confirmed Deviations**:
   - `DEC-027` / `DEC-044`: Decoupled Next.js 16 (Mantine 9.8) + NestJS 12 monorepo deployed as two Vercel services with Neon PostgreSQL 16 (superseding initial Next.js 14 / Tailwind single-app plan).
   - `DEC-052`: 14 composite `(organization_id, id)` foreign keys implemented on `2026-12-29` (`FR-1.1`).
   - `DEC-053`: As-built `OperationalLabel` enum values retained (`FR-3.4`).
   - `DEC-027` / `DEC-043`: Session cookie remains `caulvyn_session` (HttpOnly, SameSite=Lax, Secure in production); API email templates retain `BugBountyTracker` while all user-facing web UI uses `Tracewren`.
2. **Open Feature Stub (`BYP-007`)**: `/privacy` and `/terms` display clearly marked AI-assisted drafts (`"not in effect"`) until counsel-reviewed legal text is published prior to commercial launch (`DEC-050`).
3. **Pending External / Performance / Academic Gates (Scheduled for Weeks 8–12)**:
   - Live external credentials for Cloudflare R2, Cloudflare Turnstile, SMTP/Resend, Slack webhooks, and GitHub Actions `lifecycle-cron.yml` secrets.
   - `NFR-01` (`k6` load run via `apps/api/test/perf/k6-smoke.js`) and `NFR-02` (50-run Chromium encryption benchmark).
   - `NFR-04` / `ACAD-01` (3–5 peer usability evaluation, `SUS >= 75.0`) and `DISCOVERY_INTERVIEW_LOG.md` (`0/4` live target-user interviews).
   - `FR-7.7a` PDF Associated File closure export (JSON export `bbt-closure-export-v1` is implemented and wired; PDF is P2 optional).

---

## 5. Faculty Supervisor Live Demonstration Summary

The live demonstration for **Sir Umar Hayat** follows [LIVE_DEMO_AND_SUPERVISOR_DEFENSE_GUIDE.md](LIVE_DEMO_AND_SUPERVISOR_DEFENSE_GUIDE.md) and executes in **5–7 minutes**:
1. **Public Program & Zero-Plaintext Guest Intake**: Open `/programs/[slug]`, show scope/Safe Harbor/banner and submit an encrypted report in-browser (highlighting `#token=` scrubbing and `.bbt-recovery.json`).
2. **Defender Workspace & In-Browser Decryption**: Open `/workspace`, unlock the Argon2id-protected OpenPGP v6 key from `IndexedDB`, and decrypt the sealed report title and payload.
3. **Deterministic CVSS 3.1 Rescoring & Dual-Lane Triage**: Adjust metrics on the CVSS 3.1 calculator (`POST /api/v1/reports/:id/cvss`) and demonstrate strict separation between Researcher Coordination (Class B) and Internal Notes (Class C).
4. **Evidence-Based Remediation & Attested Retest**: Link a GitHub-verified commit (or proof-backed configuration fix), transition through `RETEST_PENDING` to a verified terminal state, and verify the append-only hash-chained audit ledger (`GET /api/v1/audit/verify`).
5. **Live Verification Proof**: Display passing Vitest / E2E / live PostgreSQL RLS results and the Mid-Term Slide Deck (`BugBountyTrack_MidTerm_Presentation.pptx`).

---

## 6. Complete Week 7 Deliverable Index

| Deliverable Artifact | Format | Description & Status |
| :--- | :---: | :--- |
| **`week-07-live-working-prototype-milestone-gate.md`** | Markdown | Authoritative Week 7 Mid-Term Progress Report & Milestone Gate Specification. |
| **`PROGRESS_REPORT.md`** | Markdown | Standardized weekly milestone progress report matching Weeks 1–6 format. |
| **`BugBountyTrack_MidTerm_Presentation.pptx`** | PPTX | 9-slide widescreen Mid-Term Presentation Deck for faculty supervisor defense. |
| **`BugBountyTrack_MidTerm_Presentation.html`** | HTML | Interactive browser-ready slide deck (supports `Ctrl + P` PDF export). |
| **`LIVE_DEMO_AND_SUPERVISOR_DEFENSE_GUIDE.md`** | Markdown | Step-by-step live demo script and anticipated supervisor defense Q&A. |
| **`architecture/HIGH_LEVEL_ARCHITECTURE.docx`** | DOCX | Updated As-Built Architecture Specification (Revision 1.4, synced `2026-12-29`). |
| **`requirements/SRS.docx`** & **`requirements/WBS.xlsx`** | DOCX / XLSX | Synchronized SRS and Work Breakdown Structure deliverables. |
| **`requirements/TRACEABILITY_MATRIX.docx`** | DOCX | Updated Bidirectional Requirements Traceability Matrix (`2026-12-29`). |
