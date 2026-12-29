# Project Milestone Progress Report — Week 8

| Attribute | Details |
| :--- | :--- |
| **Project Identifier** | `PTUT - PRJ - 089` |
| **Project Title** | **BugBountyTrack (Web App: Tracewren) — Private Bug Bounty & Vulnerability Disclosure Platform** |
| **Student Candidate** | **Taha Asadullah** (Roll No: `24-ST-013`, Section: `SET-B`) |
| **Academic Supervisor** | **Sir Umar Hayat** (Assistant Professor, PTUT Lahore) |
| **Academic Institution** | Punjab Tianjin University of Technology (PTUT), Lahore |
| **Department** | Department of Software Engineering Technology |
| **Milestone Period** | **Week 8** — Secondary Modules & Third-Party APIs |
| **Verified Repository Baseline** | Branch `feat/pro-01-merge` (`HEAD 50d4534`, `https://github.com/Taha-Asad/Tracewren`) |
| **Official Submissions Drive** | [View Week 8 Submissions Folder (Google Drive)](https://drive.google.com/drive/folders/1Ce91xiyltwzK1-XFWKQ-tHecatbQJXEx) |

---

## Weekly Progress Report

### 1. Work Completed This Week
- Delivered all **Week 8 Secondary Modules, Third-Party API Integrations, Background Tasks, Error Fallbacks, and Search/Filter/Batch Operations** tailored to BugBountyTrack's zero-plaintext cybersecurity architecture:
  - **Third-Party API Integrations (Domain-Aligned with `DEC-003` & `DEC-022`)**:
    - **GitHub REST API v3 Integration (`FR-6.2a/b/c`, `FR-6.4`, `DEC-046`, `DEC-047`)**: Built server-side commit existence, GPG signature (`commit.verification.verified`), and branch ancestry verification (`/compare/{sha}...{branch}`) in `apps/api/src/crypto/github-verify.helper.ts`, paginated recent-commit listing (`30/page`) in `apps/api/src/programs/github-commits.ts`, and per-program repository binding (`programs.github_repo`, `programs.github_branch`) authenticated with AES-256-GCM encrypted PATs stored in Settings (`GithubSettings.tsx`).
    - **Messaging, Alerts & Real-Time Delivery (`FR-5.3`, `FR-5.6`, `BR-5.3`, `DEC-033`, `DEC-035`, `DEC-040`)**:
      - **Transactional Email Outbox**: Implemented Class A metadata-only email notifications (`apps/api/src/email/email.service.ts`, `apps/api/src/notifications/sla-and-notifications.service.ts`) via `nodemailer`, guaranteeing zero Class B/C plaintext payload bytes in outbound mail.
      - **Slack-Compatible Team Webhooks**: Implemented owner-only, MFA-step-up-gated Slack webhook alerts (`apps/api/src/notifications/team-slack.ts`, `SlackSettings.tsx`), SSRF-locked strictly to `https://hooks.slack.com/services/...`, encrypted at rest with AES-256-GCM, 5-second timeout, and redirects refused.
      - **In-App Notification Inbox**: Built per-user RLS-isolated notification inbox (`apps/api/src/notifications/inbox.controller.ts`, `InboxDrawer.tsx`) supporting read/unread, archive/unarchive, delete with undo, and 24-hour scheduled purge.
      - **Server-Sent Events (`GET /api/v1/live`)**: Built hint-only SSE stream (`apps/api/src/live/live.controller.ts`, `apps/web/src/lib/live.ts`) that emits `{ kind, reportId }` change hints (never report content) and re-validates sessions every 25 seconds.
    - **Cloudflare Turnstile, Cloudflare R2 & Live DNS (`FR-2.5`, `FR-3.5a/b/c`, `DEC-048`)**: Integrated fail-closed Turnstile anti-bot verification on single-use `submission_sessions`, direct-to-R2 presigned S3 upload/download for client-encrypted attachments with file areas (`RESEARCHER`, `TEAM_SHARED`, `TEAM_ONLY`, `FIX_PROOF`), and live `dns.promises.resolveTxt` domain ownership checks (`_bbt-challenge.<domain>`).
    - **Explicit Scope Boundary on Generic Rubric Examples (AI / Maps / Payments)**: Per confirmed architectural decisions, AI/LLM triage is deliberately excluded (`DEC-003`) to prevent leaking zero-day plaintext to third-party LLM APIs and to preserve deterministic FIRST.org CVSS 3.1 scoring; Maps are non-applicable to a VDP; Lemon Squeezy Merchant-of-Record billing (`DEC-022`, `WP-7.7`) is scoped to the post-academic Commercial Launch extension (Weeks 15–16).
  - **Background Tasks & Resilient Error Fallbacks**:
    - **3-Phase Claim-Lease Hourly Lifecycle Scheduler (`FR-5.4`, `DEC-028`)**: Built `POST /api/cron/lifecycle-evaluate` (`apps/api/src/cron/lifecycle-cron.service.ts`, `deadline-processor.ts`) triggered hourly by `.github/workflows/lifecycle-cron.yml` with HMAC-SHA256 authentication prior to any DB work, PostgreSQL advisory lock (`889001`), bounded session/nonce/notification purges, per-tenant overdue SLA/timeout closures with Ed25519-signed audit entries, capacity-pause resumption (`fn_cron_resume_capacity_pauses`), R2 orphan cleanup (`11s` cutoff), and `has_more_backlog` workflow chaining (up to 10 follow-up runs).
    - **Outbox Claim-Lease Worker**: Implemented atomic lease claiming with a hard batch cutoff 60 seconds prior to lease expiry (`BATCH_LEASE_SAFETY_MARGIN_MS`), cleanly releasing unfinished leases without burning `retryCount`.
    - **Deterministic Error Fallbacks**:
      - `GithubOutageFilter` (`apps/api/src/crypto/github-outage.filter.ts`) maps rate limits/outages to `503 GITHUB_RATE_LIMIT_OR_OUTAGE` with `Retry-After` header (1–3600s) and auth/missing errors to `422` (`FR-6.4`).
      - `PrismaExceptionFilter` (`apps/api/src/database/prisma-exception.filter.ts`) maps logical DB quotas (`BBT_QUOTA:*`) to `413`/`507`, physical disk exhaustion (`SQLSTATE 53100`) to `503 DATABASE_PHYSICAL_STORAGE_EXHAUSTED`, and Neon cold-start errors (`P1001–P1003`) to retryable `503`.
      - Capacity-pause `SAVEPOINT bbt_researcher_response` (`capacity-pause.ts`) pauses researcher deadlines on quota refusal rather than dropping submissions; SSE client (`lib/live.ts`) falls back to 60-second polling and `visibilitychange` refresh.
  - **Secondary Features (Search, Multi-Facet Filtering, Sorting & Batch Operations)**:
    - **Workspace Queue Search, Filtering & Sorting (`QueueToolbar.tsx`, `QueueTable.tsx`, `queue-filter.ts`)**: Real-time search across report ID, asset, program, and assignee; Open/Closed toggle; multi-facet filtering by severity, lifecycle state, assigned defender, program, and overdue-only (`lateOnly`); sortable columns (ID, severity, submitted date, deadline); grouped by required actor.
    - **Batch Operations**:
      - Batch mark-all-read in-app notifications (`POST /api/v1/notifications/inbox/read-all`).
      - Post-offboarding batch report key re-wrap (`RewrapSettings.tsx`, `GET /api/v1/rewrap/pending`, `POST /api/v1/reports/:id/rewrap`, `FR-3.8b`).
      - Batch workspace audit chain cryptographic verification (`HistoryView.tsx`, `GET /api/v1/audit/verify`).
      - Bounded multi-batch cron & notification outbox processing (up to 3 sequential batches per scheduler run).

### 2. Evidence & Technical Verification
- **Automated Verification Suite (`2026-12-29`, `feat/pro-01-merge`, `HEAD 50d4534`)**:
  - **API Unit & Integration Tests (`apps/api`, Vitest)**: **576 passed** (0 failed), including `github-errors.spec.ts`, `commit-proof.spec.ts`, `team-slack.spec.ts`, `sla-and-notifications.service.spec.ts`, `lifecycle-cron.spec.ts`, `rewrap-inventory.spec.ts`, and `database.spec.ts` (`53100` disk-full handling).
  - **Web Unit & Component Tests (`apps/web`, Vitest)**: **343 passed** (0 failed), including `report-rewrap.spec.ts`, `workspace-logic.spec.ts`, `workspace-page.spec.tsx`, and `workspace-views.spec.tsx`.
  - **Browser E2E Smoke Suite (`apps/web/e2e/run.sh`)**: **39 passed** (0 failed) across setup, reporting, GitHub-verified remediation/retest, inbox, and re-wrap flows (with local stand-ins for GitHub, R2, and Turnstile).
  - **Live PostgreSQL 16 Suite (`apps/api/test/live-pg/run-live-pg.sh`)**: **11 of 12 suites passed**, including `lifecycle-cron.e2e-spec.ts` (advisory lock, purge bounds, lease reclaim, credit-once, signed closure), `quotas.e2e-spec.ts` (7/7), `gap-team.e2e-spec.ts` (inbox & commit picker), and `rls-checks.sql` (checks 1–9). *(1/12 exception: `domain-verification.e2e-spec.ts` passed against live DNS on `2026-12-21` [`BYP-004`]; `_bbt-challenge.wreckwright.com` was intentionally changed afterward.)*
  - **CI/CD & Static Checks**: `.github/workflows/ci.yml` and `.github/workflows/deploy.yml` execute API + Web Vitest suites and ESLint; zero TypeScript or ESLint errors.
- **Honest External-Credential Status**: Live external Cloudflare R2, SMTP/Resend, Slack webhook, and GitHub Actions `lifecycle-cron.yml` secret runs remain pending external credential provisioning and are tracked transparently in `HIGH_LEVEL_ARCHITECTURE.md` (Rev 1.4) and `TRACEABILITY_MATRIX.md`.

### 3. Challenges & Technical Solutions
- **Challenge 1: GitHub Secondary `403` Rate Limits & Branch-Compare Failure Masking (`FR-6.4`)**:
  - *Issue*: GitHub returns HTTP `403` for both invalid tokens and secondary rate limits; additionally, a rate limit during `/compare/{sha}...{branch}` was previously misreported as `"not on the branch"`.
  - *Solution*: Implemented `isGithubRateLimit()` in `apps/api/src/crypto/github-errors.ts` inspecting `429`, `x-ratelimit-remaining: 0`, `retry-after`, and `403` response bodies matching `/rate limit/i`, computing bounded wait times (`1–3600s`), and routing all GitHub failures through `GithubOutageFilter` to emit `503` + `Retry-After` or `422` deterministically.
- **Challenge 2: Background Cron & Outbox Lease Overruns Under Serverless Timeouts (`FR-5.4`)**:
  - *Issue*: Long-running R2 deletions or slow SMTP servers could exceed serverless function timeouts or outlive claim leases, causing duplicate email sends or lost R2 cleanup credits.
  - *Solution*: Enforced a 3-phase claim-lease architecture with an `8s` batch-start budget, `11s` R2 cutoff, `BATCH_LEASE_SAFETY_MARGIN_MS` (60s before lease expiry) in the outbox dispatcher, and `has_more_backlog` chaining in `lifecycle-cron.yml` (up to 10 chained runs).
- **Challenge 3: Preserving End-to-End Encryption While Supporting Search & Filtering**:
  - *Issue*: Server-side full-text search over vulnerability descriptions or titles would break BugBountyTrack's zero-plaintext guarantee (`Class B`).
  - *Solution*: Kept server-side filtering strictly on `Class A` operational metadata (state, severity, program, deadline, assignee, operational label) and performed title/queue search client-side in `QueueToolbar.tsx` / `queue-filter.ts` after in-browser OpenPGP v6 decryption.

### 4. Next Week Plan
- Proceed into **Week 9: Security Hardening, Live External Service Verification & Performance Benchmarking**:
  - Provision live credentials for Cloudflare R2, Cloudflare Turnstile, SMTP/Resend, Slack webhooks, and GitHub Actions `CRON_HMAC_SECRET` / `LIFECYCLE_API_URL`, and execute live integration smoke runs.
  - Execute `k6` API load smoke tests (`NFR-01`, `apps/api/test/perf/k6-smoke.js`) and the 50-iteration Chromium client-side OpenPGP v6 encryption benchmark (`NFR-02`).
  - Prepare the controlled peer usability study (`NFR-04` / `ACAD-01`, 3–5 peers, `SUS >= 75.0`) and target-user discovery interviews (`DISCOVERY_INTERVIEW_LOG.md`).

---

### Verification & Submission Reference
- **GitHub Repository & Branch**: [https://github.com/Taha-Asad/Tracewren](https://github.com/Taha-Asad/Tracewren) — branch `feat/pro-01-merge` (`HEAD 50d4534`)
- **Google Drive Week 8 Submissions Folder**: [https://drive.google.com/drive/folders/1Ce91xiyltwzK1-XFWKQ-tHecatbQJXEx](https://drive.google.com/drive/folders/1Ce91xiyltwzK1-XFWKQ-tHecatbQJXEx)
  - **Week 8 Technical Specification**: [week-08-secondary-modules-and-third-party-apis.md](https://drive.google.com/file/d/1GTjO7ZdBAbuq7pM6C9DP3rw3ZGqTyb8z/view?usp=drivesdk) *(GitHub path: `university submissions/week-8/week-08-secondary-modules-and-third-party-apis.md`)*
  - **High-Level Architecture (Rev 1.4)**: [HIGH_LEVEL_ARCHITECTURE.docx](https://drive.google.com/file/d/1bH857_vaXhN4UF_GGMrWuqaQWJWyiYEU/view?usp=drivesdk) *(GitHub path: `architecture/HIGH_LEVEL_ARCHITECTURE.docx`)*
  - **Requirements Traceability Matrix**: [TRACEABILITY_MATRIX.docx](https://drive.google.com/file/d/1DIPaGMNuBM_ZIHZd3DCRXHAfYgRN8GQi/view?usp=drivesdk) *(GitHub path: `requirements/TRACEABILITY_MATRIX.docx`)*
  - **Work Breakdown Structure**: [WBS.xlsx](https://drive.google.com/file/d/1dvN-EVvq9pEp-CPBZIexVw4_30pnCHPF/view?usp=drivesdk) *(GitHub path: `requirements/WBS.xlsx`)*
- **Weekly Progress Summary**: *(GitHub path: `university submissions/week-8/PROGRESS_REPORT.md`)*
