# BugBountyTrack — Week 8: Secondary Modules, Third-Party APIs & Background Processing Specification

**Project Identifier**: `PTUT - PRJ - 089`  
**Project Title**: **BugBountyTrack (Web App: Tracewren) — Multi-Tenant Vulnerability Disclosure Platform with Client-Side Cryptographic Isolation and Evidence-Based Remediation Tracking**  
**Candidate Name**: **Taha Asadullah** (Roll No: `24-ST-013`, Section: `SET-B`)  
**Academic Supervisor**: **Sir Umar Hayat** (Assistant Professor, Department of Software Engineering Technology)  
**Academic Institution**: Punjab Tianjin University of Technology (PTUT), Lahore  
**Milestone Period**: **Week 8 — Secondary Modules & Third-Party APIs**  
**Document Revision**: `Version 1.0 (Baseline — 2026-12-29)`  
**Verified Repository Baseline**: `feat/pro-01-merge` (`HEAD 6004761`, `https://github.com/Taha-Asad/Tracewren`)  

---

## Executive Summary & Scope Alignment

Milestone Week 8 documents the **Secondary Modules, External API Integrations, Background Task Architecture, Error Fallback Pipelines, and Search/Filter/Batch Operations** implemented in BugBountyTrack (`PTUT - PRJ - 089`).

### Domain Alignment with Generic Week 8 Rubric Categories

| Generic Rubric Category | BugBountyTrack Implementation & Governing Decision |
| :--- | :--- |
| **External APIs (VCS, Anti-Bot, Storage, DNS)** | **Implemented**: GitHub REST API v3 (`FR-6.2`, `FR-6.4`, `DEC-046/047`), Cloudflare Turnstile (`FR-3.5a`), Cloudflare R2 S3 Presigned API (`FR-3.5b/c`, `DEC-048`), and live `dns.promises` TXT resolver (`FR-2.5`). |
| **Messaging & Real-Time Notifications** | **Implemented**: Class A transactional email outbox (`nodemailer`, `FR-5.3`), SSRF-hardened Slack webhooks (`DEC-033`), per-user RLS in-app notification inbox (`FR-5.6`, `DEC-035`), and hint-only Server-Sent Events (`GET /api/v1/live`, `DEC-040`). |
| **Background Tasks & Error Fallbacks** | **Implemented**: 3-phase claim-lease hourly lifecycle cron (`POST /api/cron/lifecycle-evaluate`, `FR-5.4`, `DEC-028`), claim-lease outbox worker, `GithubOutageFilter` (`503` + `Retry-After`), `PrismaExceptionFilter` (`BBT_QUOTA:*` + `SQLSTATE 53100`), capacity-pause savepoints, and SSE-to-polling fallback. |
| **Search, Filtering & Batch Operations** | **Implemented**: Workspace queue search/multi-facet filter/sort (`QueueToolbar.tsx`, `QueueTable.tsx`), batch inbox `read-all`, batch post-offboarding OpenPGP key re-wrap (`RewrapSettings.tsx`), batch audit-chain verification (`HistoryView.tsx`), and multi-batch cron/outbox workers. |
| **AI / Maps / Payment Processing** | **Explicitly Scoped**: Automated AI/LLM triage is prohibited by `DEC-003` (zero-plaintext confidentiality & deterministic CVSS 3.1 math); Maps are non-applicable to a VDP; Lemon Squeezy Merchant-of-Record billing (`DEC-022`, `WP-7.7`) is deferred to the Commercial Launch extension (Weeks 15–16). |

---

## 1. Third-Party API Integrations

### 1.1 GitHub REST API v3 (Commit Verification, Branch Ancestry & Commit Picker)
- **Implementation**: `apps/api/src/crypto/github-verify.helper.ts`, `apps/api/src/programs/github-commits.ts`, `apps/api/src/programs/program-repo.ts`, `apps/api/src/crypto/github-errors.ts`, `apps/api/src/crypto/github-outage.filter.ts`.
- **Capabilities**:
  - **Per-Program Repository Binding (`DEC-047`)**: Each program binds one repository (`programs.github_repo`, `programs.github_branch`) verified against the organization's encrypted GitHub PAT in Settings (`GithubSettings.tsx`). Client-supplied repo names or tokens on remediation routes are rejected (`400`).
  - **Server-Side Verification (`FR-6.2a/b`, `DEC-046`)**: Validates commit existence (`/repos/{owner}/{repo}/commits/{sha}`), extracts GPG signature status (`commit.verification.verified`), and checks branch inclusion (`/compare/{sha}...{branch}`, requiring `identical` or `ahead`) outside database transactions before persisting remediation records.
  - **Recent Commit Picker (`FR-6.2c`, `DEC-034`)**: `GET /api/v1/organizations/:id/github/commits` returns 30 commits per page (`sha`, first-line `message`, `authorName`, `committedAt`) without storing private commit messages in the database.

### 1.2 Messaging, Slack Webhooks, In-App Inbox & SSE
- **Transactional Email Outbox (`FR-5.3`)**: `apps/api/src/notifications/sla-and-notifications.service.ts` and `apps/api/src/email/email.service.ts` dispatch strictly Class A metadata notifications (report display ID, status change, SLA alerts) via `nodemailer`, preventing zero-day plaintext leakage through mail relays.
- **Slack Webhooks (`BR-5.3`, `DEC-033`)**: `apps/api/src/notifications/team-slack.ts` enforces owner-only MFA step-up configuration, strict URL allowlisting (`https://hooks.slack.com/services/...`), AES-256-GCM encryption at rest, 5-second request timeout, and zero HTTP redirects.
- **In-App Notification Inbox (`FR-5.6`, `DEC-035`)**: `apps/api/src/notifications/inbox.controller.ts` and `apps/web/src/components/inbox/InboxDrawer.tsx` provide per-user RLS-isolated notifications with inbox/archive tabs, read/unread toggles, batch `read-all`, delete with undo, and 24-hour cron purge.
- **Server-Sent Events (`DEC-040`)**: `apps/api/src/live/live.controller.ts` (`GET /api/v1/live`) pushes hint-only `{ kind, reportId }` events while re-checking session validity every 25 seconds; `apps/web/src/lib/live.ts` triggers normal authenticated reloads and falls back to 60-second polling (`BACKUP_MS = 60_000`).

### 1.3 Cloudflare Turnstile, Cloudflare R2 & Live DNS
- **Turnstile (`FR-3.5a`, `BYP-003`)**: Fail-closed server verification on `POST /api/reports/submission-sessions` issuing 30-minute single-use `OPEN -> CONSUMED` sessions protected by PostgreSQL-backed rate limiting (`5 req/hr/IP`).
- **Cloudflare R2 (`FR-3.5b/c`, `DEC-048`)**: Direct-to-R2 presigned `PUT`/`GET` (`apps/api/src/attachments/`, `apps/web/src/lib/attachments-client.ts`) for client-encrypted OpenPGP v6 `SEIPDv2` binary files (`<= 25 MiB` each), partitioned into `RESEARCHER`, `TEAM_SHARED`, `TEAM_ONLY`, and `FIX_PROOF` (1–5 proof files required for configuration fixes).
- **Live DNS TXT (`FR-2.5`, `BYP-004`)**: `AuthService.verifyDomain()` queries `_bbt-challenge.<domain>` via `dns.promises.resolveTxt` to verify tenant domain ownership.

---

## 2. Background Tasks & Error Fallback Pipelines

### 2.1 3-Phase Claim-Lease Hourly Lifecycle Cron (`FR-5.4`, `DEC-028`)
- **Trigger**: `.github/workflows/lifecycle-cron.yml` signs `POST /api/cron/lifecycle-evaluate` with `X-Cron-Timestamp` and `X-Cron-Signature` (`HMAC-SHA256` over `<timestamp>.<rawBody>`), verified before any database query.
- **Execution Loop (`apps/api/src/cron/lifecycle-cron.service.ts`)**:
  - Acquires PostgreSQL advisory lock (`889001`) to prevent overlapping runs.
  - Runs up to 3 sequential batches within an `8s` start budget:
    1. **Phase 1 (DB)**: Purges expired `submission_sessions`, `guest_mutation_nonces`, and 24h-old deleted `user_notifications`; resumes eligible capacity-paused deadlines (`fn_cron_resume_capacity_pauses`); lists overdue reports (`<= 50/batch`); claims expired R2 upload reservations.
    2. **Phase 2 (API / External)**: Closes overdue reports in per-tenant transactions (canonical lock order `organizations -> reports -> organization_audit_heads`) with Ed25519-signed audit rows; dispatches pending outbox email/Slack rows; deletes orphaned R2 objects (`11s` hard cutoff).
    3. **Phase 3 (DB)**: Finalizes claimed R2 reservations and releases credits atomically.
  - Returns `has_more_backlog`; GitHub Actions chains up to 10 follow-up runs via `workflow_dispatch` until drained.

### 2.2 Standardized Error Fallback Matrix

| Failure Condition | Handler / Mechanism | HTTP Response & Fallback Behavior |
| :--- | :--- | :--- |
| **GitHub Rate Limit / Outage (`FR-6.4`)** | `github-errors.ts` + `GithubOutageFilter` | `503 GITHUB_RATE_LIMIT_OR_OUTAGE` + `Retry-After` header (`1–3600s`); report remains in `ACCEPTED`. |
| **GitHub Auth / Missing Commit (`FR-6.4`)** | `github-errors.ts` | `422 GITHUB_AUTH_OR_PERMISSION_ERROR` or `422 COMMIT_NOT_FOUND_OR_NOT_ANCESTOR` (never misreported as session `401` or branch mismatch). |
| **Logical Tenant DB / R2 Quota (`FR-8.4`)** | `PrismaExceptionFilter` + `quota-errors.ts` | `413` / `507` with exact `BBT_QUOTA:*` code; researcher replies trigger `SAVEPOINT bbt_researcher_response` capacity pause instead of silent deadline expiry. |
| **Physical DB Disk Full (`SQLSTATE 53100`)** | `PrismaExceptionFilter` + `isStorageRefusal()` | `503 DATABASE_PHYSICAL_STORAGE_EXHAUSTED` (`deadline_paused: false`, `retryable: true`) across all service catch blocks (`DEC-051`). |
| **Neon Cold Start (`P1001–P1003`)** | `PrismaExceptionFilter` | `503 Database Unavailable` with retry prompt. |
| **SSE Disconnect / Tab Sleep** | `apps/web/src/lib/live.ts` | Automatic fallback to 60-second polling and `visibilitychange` refresh. |

---

## 3. Secondary Features: Search, Filtering, Sorting & Batch Operations

1. **Workspace Queue Search, Filtering & Sorting** (`apps/web/src/components/workspace/views/QueueToolbar.tsx`, `QueueTable.tsx`, `queue-filter.ts`):
   - Live search across report display ID, asset, program, and assignee (zero server-side plaintext indexing).
   - Segmented `Open` / `Closed` filter plus multi-facet filters for severity (`Critical`–`Low`), lifecycle state, assigned defender, program, and overdue-only (`lateOnly`).
   - Deterministic sorting by ID, CVSS severity, submission timestamp, or SLA deadline, grouped by who must act next.
2. **Batch Operations**:
   - **Inbox Batch Read**: `POST /api/v1/notifications/inbox/read-all` marks all unread notifications for the authenticated user in one RLS-scoped update.
   - **Batch Post-Offboarding Key Re-Wrap (`FR-3.8b`)**: `apps/web/src/components/settings/RewrapSettings.tsx` fetches all reports pending re-seal (`GET /api/v1/rewrap/pending`) and re-wraps report envelopes in-browser to the active program keyring (`POST /api/v1/reports/:id/rewrap`).
   - **Batch Audit Chain Verification (`FR-8.5`)**: `HistoryView.tsx` invokes `GET /api/v1/audit/verify` to validate the full hash chain and Ed25519 checkpoints across the workspace.
   - **Batch Outbox & Cron Processing**: Claim-lease batch dispatchers process bounded batches atomically with lease-safety cutoffs.

---

## 4. Empirical Verification Summary

Executed on `2026-12-29` (`feat/pro-01-merge`, `HEAD 6004761`):
- **API Unit & Integration (`apps/api`)**: **576 / 576 passed** (including `github-errors.spec.ts`, `commit-proof.spec.ts`, `team-slack.spec.ts`, `sla-and-notifications.service.spec.ts`, `lifecycle-cron.spec.ts`, `rewrap-inventory.spec.ts`, `database.spec.ts`).
- **Web Unit & Component (`apps/web`)**: **343 / 343 passed** (including `report-rewrap.spec.ts`, `workspace-logic.spec.ts`, `workspace-views.spec.tsx`).
- **Browser E2E Smoke Suite (`apps/web/e2e/run.sh`)**: **39 / 39 passed**.
- **Live PostgreSQL 16 Suite (`apps/api/test/live-pg/run-live-pg.sh`)**: **11 / 12 passed** (`lifecycle-cron`, `quotas`, `gap-team`, `rls-checks` 1–9, `runtime-role`, `discussions`, `guest-actions`, `security-txt`; `domain-verification` exception documented since `2026-12-21` DNS change).
- **CI / Lint / Build**: Zero TypeScript or ESLint errors; API + Web test suites wired into `.github/workflows/ci.yml` and `.github/workflows/deploy.yml`.
