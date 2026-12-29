# Project Milestone Progress Report — Week 7

| Attribute | Details |
| :--- | :--- |
| **Project Identifier** | `PTUT - PRJ - 089` |
| **Project Title** | **BugBountyTrack (Web App: Tracewren) — Private Bug Bounty & Vulnerability Disclosure Platform** |
| **Student Candidate** | **Taha Asadullah** (Roll No: `24-ST-013`, Section: `SET-B`) |
| **Academic Supervisor** | **Sir Umar Hayat** (Assistant Professor, PTUT Lahore) |
| **Academic Institution** | Punjab Tianjin University of Technology (PTUT), Lahore |
| **Department** | Department of Software Engineering Technology |
| **Milestone Period** | **Week 7** — Live Working Prototype Milestone Gate (Mid-Term Evaluation) |
| **Verified Repository Baseline** | Branch `feat/pro-01-merge` (commits `d3a6133`, `81fa1a9`, `06cf4c7`, `50d4534` on `2026-12-29`) |
| **Official Submissions Drive** | [View Week 7 Submissions Folder (Google Drive)](https://drive.google.com/drive/folders/1PXQI3vvQTDJ8lfKz2-3ZdqtnnogIvQBF) |

---

## Weekly Progress Report

### 1. Work Completed This Week
- Executed the **Week 7 Live Working Prototype Milestone Gate** covering end-to-end smoke testing, security and contract audit closure, Mid-Term Progress Report compilation, and faculty supervisor demonstration readiness:
  - **End-to-End Functional User Journey (Browser Smoke Suite — `apps/web/e2e/run.sh`)**: Executed all **39 automated browser checks** spanning workspace registration, 8-step guided onboarding (TOTP MFA + recovery codes, DNS verification workflow, OpenPGP v6 Curve25519 personal keypair generation, offline Master Recovery Key decryption challenge, optional GitHub connection), public program discovery, account-less guest submission with `#token=` URI fragment scrubbing and `.bbt-recovery.json` recovery package, in-browser decryption, deterministic CVSS 3.1 rescoring, dual-lane triage discussions (`RESEARCHER_ORG` vs. `REVIEWER_INTERNAL`), GitHub-verified commit remediation and configuration proof attachments, attested retest closure (`VERIFIED_RESEARCHER` / `VERIFIED_INTERNAL` / `CLOSED_UNVERIFIED_TIMEOUT`), and tamper-evident audit ledger inspection.
  - **Database-Level Multi-Tenant Hardening (`DEC-052`, `FR-1.1`)**: Added Prisma migration `20261229000000_same_organization_links` (30th migration in `bbt_core`), enforcing **14 composite `(organization_id, id)` foreign keys** across programs, reports, submission sessions, and child tables alongside `ENABLE + FORCE ROW LEVEL SECURITY` under the non-superuser `bbt_app_runtime` role (`NOBYPASSRLS`).
  - **SRS Contract Alignment & Attack-Surface Cleanup (`DEC-051`)**:
    - Removed unused legacy routes: `/api/github/*` Next.js proxies, unguarded `GET /api/reports` & `GET /api/reports/:id`, and legacy `POST /api/cvss/bounty-estimate`.
    - Standardized CVSS rescoring on `POST /api/v1/reports/:id/cvss` (`TenantScopeGuard` + `SessionAuthGuard`) while preserving backward-compatible routing during rolling updates.
    - Unified GitHub commit-list (`FR-6.2c`) and commit-verification (`FR-6.2a/b`) error handling under `FR-6.4` (`503 GITHUB_RATE_LIMIT_OR_OUTAGE` with `Retry-After` header via global `GithubOutageFilter`, `422 GITHUB_AUTH_OR_PERMISSION_ERROR`, `422 COMMIT_NOT_FOUND_OR_NOT_ANCESTOR`).
    - Mapped PostgreSQL physical disk exhaustion (`SQLSTATE 53100`) to `503 DATABASE_PHYSICAL_STORAGE_EXHAUSTED` across `PrismaExceptionFilter` and all service catch paths (`FR-8.4`).
  - **CI/CD Pipeline Completion**: Wired `apps/web` ESLint and Vitest unit tests into `.github/workflows/ci.yml`, replaced the no-op test stub in `.github/workflows/deploy.yml` with real API + Web Vitest execution prior to Docker image builds, and removed the unused legacy `.gitlab-ci.yml`.
  - **Mid-Term Documentation & Deliverable Synchronization**: Updated `HIGH_LEVEL_ARCHITECTURE.md` to Revision 1.4, deduplicated and updated `TRACEABILITY_MATRIX.md` (51 requirements marked `TESTED (audit needed)`), confirmed `DEC-052` and `DEC-053` in `DECISION_LOG.md`, regenerated and synchronized `.docx` and `.xlsx` artifacts across `architecture/` and `requirements/`, and prepared the Week 7 Mid-Term Progress Report (`week-07-live-working-prototype-milestone-gate.md`), slide deck (`BugBountyTrack_MidTerm_Presentation.pptx` / `.html`), and live demo script (`LIVE_DEMO_AND_SUPERVISOR_DEFENSE_GUIDE.md`).

### 2. Evidence & Technical Verification
- **Comprehensive Automated Test Results (`2026-12-29`, `feat/pro-01-merge`)**:
  - **API Unit & Integration Tests (`apps/api`, Vitest)**: **576 passed** (0 failed).
  - **Web Unit & Component Tests (`apps/web`, Vitest)**: **343 passed** (0 failed), including 106-vector OWASP XSS sanitization tests (`rehype-sanitize`), per-request nonce CSP checks, and OpenPGP v6 Argon2id S2K packet verification.
  - **End-to-End Browser Smoke Suite (`apps/web/e2e/run.sh`)**: **39 passed** (0 failed) covering the full user journey with stand-ins for GitHub, R2 object storage, and Turnstile.
  - **Live PostgreSQL 16 Verification (`apps/api/test/live-pg/run-live-pg.sh`)**: **11 of 12 suites passed** (30 migrations from empty database, Prisma schema parity `PASS`, `FORCE RLS` + composite cross-org FK rejection checks 1–9, runtime-role isolation, quotas, dual-lane discussions, guest PoP actions, security.txt signing, and 3-phase lifecycle cron).
    - *Documented Exception (1/12)*: `domain-verification.e2e-spec.ts` passed against live public DNS on `2026-12-21` (`BYP-004`, `_bbt-challenge.wreckwright.com`); the published DNS record was intentionally changed afterward, so the live DNS check fails until restored.
  - **Static Analysis & Type Checking**: Zero TypeScript compiler errors and zero ESLint errors across both `apps/api` and `apps/web`.
- **Security & Bypass Posture**:
  - **Zero open `SECURITY`, `AUTH`, or `DATA_INTEGRITY` bypasses** (`BYP-001`–`BYP-005` and `BYP-008`–`BYP-018` independently verified and `RESOLVED` in `BYPASS_LEDGER.md`).
  - Only `BYP-007` (`FEATURE_STUB`) remains open: `/privacy` and `/terms` display clearly labeled AI-assisted drafts (`"not in effect"`) until counsel-reviewed text is published prior to commercial launch (`DEC-050`).
- **Mid-Term Deliverables Prepared**:
  - `week-07-live-working-prototype-milestone-gate.md` (Formal Week 7 Mid-Term Progress Report)
  - `PROGRESS_REPORT.md` (This weekly progress summary)
  - `BugBountyTrack_MidTerm_Presentation.pptx` & `BugBountyTrack_MidTerm_Presentation.html` (9-slide Mid-Term Presentation Deck)
  - `LIVE_DEMO_AND_SUPERVISOR_DEFENSE_GUIDE.md` (Live Demo Runbook & Supervisor Defense Q&A)

### 3. Challenges & Technical Solutions
- **Challenge 1: Cross-Tenant Foreign Key Links Bypassing Row-Level Security (`FR-1.1`)**:
  - *Issue*: While `FORCE ROW LEVEL SECURITY` blocks reading or writing rows belonging to another organization, PostgreSQL single-column foreign keys still permitted a row in Organization A to reference a `program_id` or `duplicate_of_report_id` from Organization B if an application guard were ever bypassed.
  - *Solution*: Authored migration `20261229000000_same_organization_links` (`DEC-052`) replacing 14 foreign keys with composite `(organization_id, id)` constraints, backed by live PostgreSQL regression checks (`rls-checks.sql` check 9) that fail if any future table introduces a cross-tenant link.
- **Challenge 2: GitHub Rate Limits Misclassified as Branch-Ancestry Failures (`FR-6.4`)**:
  - *Issue*: During `/compare/{sha}...{branch}` verification, a GitHub `403`/`429` rate limit or token failure was previously surfaced as a generic branch mismatch, and `GET /api/v1/organizations/:id/github/commits` returned `429`/`409`/`502` without `Retry-After`.
  - *Solution*: Centralized GitHub error classification in `apps/api/src/crypto/github-errors.ts` and registered a global `GithubOutageFilter` that attaches the `Retry-After` header (capped at 3600s) and returns exact SRS `FR-6.4` error codes across both commit listing and verification.
- **Challenge 3: Physical Database Disk Exhaustion (`SQLSTATE 53100`) Swallowed by Service Catch Blocks**:
  - *Issue*: Handling `53100` only inside `PrismaExceptionFilter` missed `AppService` methods whose `try/catch` blocks converted unrecognized database errors into generic `500 Internal Server Error` responses.
  - *Solution*: Added `isStorageRefusal()` in `quota-errors.ts` and updated all service catch blocks in `app.service.ts` to rethrow both logical quota rejections (`BBT_QUOTA:*`) and physical disk exhaustion (`53100`) directly to `PrismaExceptionFilter`, returning `503 DATABASE_PHYSICAL_STORAGE_EXHAUSTED` with `deadline_paused: false`.

### 4. Next Week Plan
- Proceed into **Phase 4: Evaluation, External Integration & Final Defense Preparation (Weeks 8–12)**:
  - **External Service Verification**: Provision live credentials and run end-to-end verification against Cloudflare R2 object storage, Cloudflare Turnstile, SMTP/Resend mail delivery, Slack webhooks, and GitHub Actions scheduled `lifecycle-cron.yml`.
  - **Performance & Academic Evaluation (`NFR-01`, `NFR-02`, `NFR-04`, `ACAD-01`)**:
    - Execute `k6` load smoke tests (`apps/api/test/perf/k6-smoke.js`, 20 VUs / 60s, target `p95 < 500ms`).
    - Run the 50-iteration Chromium OpenPGP v6 client encryption benchmark (`100 KiB` payload, 5 recipients).
    - Conduct the controlled peer usability study (`3–5` peers, `SUS >= 75.0`) and complete target-user discovery interviews (`DISCOVERY_INTERVIEW_LOG.md`).
  - **Optional P2 & Hardening**: Evaluate `FR-7.7a` PDF Associated File closure export and complete final FYP thesis report (`ACAD-02`).

---

### Verification & Submission Reference
- **GitHub Repository & Branch**: [https://github.com/Taha-Asad/Tracewren](https://github.com/Taha-Asad/Tracewren) — branch `feat/pro-01-merge` (`HEAD 50d4534`)
- **Google Drive Week 7 Submissions Folder**: [https://drive.google.com/drive/folders/1PXQI3vvQTDJ8lfKz2-3ZdqtnnogIvQBF](https://drive.google.com/drive/folders/1PXQI3vvQTDJ8lfKz2-3ZdqtnnogIvQBF)
  - **Week 7 Mid-Term Progress Report**: [week-07-live-working-prototype-milestone-gate.md](https://drive.google.com/file/d/1nRgXOaQ-cULthl0PcS-WftJ-WuNGmcIT/view?usp=drivesdk) *(GitHub path: `university submissions/week-7/week-07-live-working-prototype-milestone-gate.md`)*
  - **Mid-Term Slide Deck**: [BugBountyTrack_MidTerm_Presentation.pptx](https://drive.google.com/file/d/1WGu0VUwROu97kTxrPfUxqaXLJ3uUWYwN/view?usp=drivesdk) & [BugBountyTrack_MidTerm_Presentation.html](https://drive.google.com/file/d/1DSY5D34VcYPWhGAOnI4qMmsTNPR_Fq7S/view?usp=drivesdk) *(GitHub paths: `university submissions/week-7/BugBountyTrack_MidTerm_Presentation.pptx`, `university submissions/week-7/BugBountyTrack_MidTerm_Presentation.html`)*
  - **Live Demo & Defense Guide**: [LIVE_DEMO_AND_SUPERVISOR_DEFENSE_GUIDE.md](https://drive.google.com/file/d/1iCnNMF8rN_bz3knEYQjGWenH0DAzagiy/view?usp=drivesdk) *(GitHub path: `university submissions/week-7/LIVE_DEMO_AND_SUPERVISOR_DEFENSE_GUIDE.md`)*
  - **Synchronized Architecture & Traceability Deliverables**: [HIGH_LEVEL_ARCHITECTURE.docx](https://drive.google.com/file/d/19AHRk32QF51zXXCxqUuz-iTqIYgpKdGo/view?usp=drivesdk) (Rev 1.4), [WBS.xlsx](https://drive.google.com/file/d/1oYTlF8rXSCZkQkCEbto2YRN7K-ocry5G/view?usp=drivesdk), [TRACEABILITY_MATRIX.docx](https://drive.google.com/file/d/1hNleN5Y_EJzLrESuQ0Bas-tEhS_gqRrb/view?usp=drivesdk) *(GitHub paths: `architecture/HIGH_LEVEL_ARCHITECTURE.docx`, `requirements/WBS.xlsx`, `requirements/TRACEABILITY_MATRIX.docx`)*
- **Weekly Progress Summary (GitHub path)**: `university submissions/week-7/PROGRESS_REPORT.md`
