# BugBountyTrack — Week 10: Automated Testing, Code Coverage & Security Audit Specification

**Project Identifier**: `PTUT - PRJ - 089`  
**Project Title**: **BugBountyTrack (Web App: Tracewren) — Multi-Tenant Vulnerability Disclosure Platform with Client-Side Cryptographic Isolation and Evidence-Based Remediation Tracking**  
**Candidate Name**: **Taha Asadullah** (Roll No: `24-ST-013`, Section: `SET-B`)  
**Academic Supervisor**: **Sir Umar Hayat** (Assistant Professor, Department of Software Engineering Technology)  
**Academic Institution**: Punjab Tianjin University of Technology (PTUT), Lahore  
**Milestone Period**: **Week 10 — Automated Testing & Security Audits**  
**Document Revision**: `Version 1.0 (Baseline — 2026-12-29)`  
**Verified Repository Baseline**: `feat/pro-01-merge` (`HEAD a0294c7`, `https://github.com/Taha-Asad/Tracewren`)  

---

## Executive Summary & Audit Scope

Milestone Week 10 documents BugBountyTrack's **automated testing pyramid, measured code coverage (`>= 70%` target exceeded across both API and Web), static security scanning pipeline, independent security audit remediation (`BYP-001`–`BYP-018`), and OWASP Top 10 input sanitization controls**.

---

## 1. Automated Testing Pyramid & Measured Code Coverage

### 1.1 Measured Code Coverage (`clover.xml` Baseline — Exceeds `>= 70%` Target)

| Application | Statements | Branches | Functions / Methods | Target (`>= 70%`) |
| :--- | :---: | :---: | :---: | :---: |
| **Backend (`apps/api/coverage/clover.xml`)** | **86.96%** (`2,027 / 2,331`) | **78.66%** (`1,791 / 2,277`) | **91.61%** (`295 / 322`) | **PASS** |
| **Frontend (`apps/web/coverage/clover.xml`)** | **98.02%** (`2,867 / 2,925`) | **85.06%** (`2,432 / 2,859`) | **97.83%** (`856 / 875`) | **PASS** |

*(Snapshot measured `2026-12-20`; test suites subsequently expanded to 76 API spec/e2e files and 45 Web spec files as of `2026-12-29`.)*

### 1.2 Full Automated Verification Matrix (`2026-12-29`, `feat/pro-01-merge`)

| Test Layer | Runner / Script | Result | Key Security & Domain Assertions |
| :--- | :--- | :---: | :--- |
| **API Unit & Integration** | `npm --prefix apps/api run test` | **576 / 576 PASS** | Auth/Argon2id/TOTP replay, RBAC/TenantScope, 45/45 FIRST.org CVSS 3.1 fixtures, 15-state FSM, GitHub `FR-6.4`, quotas & `53100`, dual hash-chained audit, cron. |
| **Web Unit & Security** | `npm --prefix apps/web run test` | **343 / 343 PASS** | OpenPGP v6 Argon2id S2K (`0x04`, `memExp=16`), `IndexedDB` vault, 106-vector OWASP XSS corpus (`markdown-pipeline.spec.tsx`), per-request nonce CSP (`proxy.spec.ts`), re-wrap & disclose.io Safe Harbor checks. |
| **Browser E2E Smoke Suite** | `bash apps/web/e2e/run.sh` | **39 / 39 PASS** | Full encrypted submission, onboarding, triage, GitHub-verified remediation, attested retest, inbox, and audit verification. |
| **Live PostgreSQL 16 Suite** | `bash apps/api/test/live-pg/run-live-pg.sh` | **11 / 12 PASS** | 29 migrations from empty DB, schema parity `PASS`, `FORCE RLS` + 14 composite tenant FKs (`rls-checks.sql` checks 1–9), `bbt_app_runtime` (`NOBYPASSRLS`), `BYP-002` auth throttling/TOTP replay 5/5, quotas 7/7, discussions 3/3, lifecycle cron 4/4. *(1/12 exception: live DNS record for `_bbt-challenge.wreckwright.com` was intentionally changed after `2026-12-21` proof.)* |

---

## 2. Static Security Scans & CI/CD Gates

1. **Container & Dependency Vulnerability Scanning (`.github/workflows/deploy.yml`)**:
   - Runs full API + Web Vitest suites before Docker image build.
   - Scans built container images via **`aquasecurity/trivy-action`** (`severity: CRITICAL,HIGH`) and uploads SARIF reports via `github/codeql-action/upload-sarif@v4`.
2. **Continuous Integration Gate (`.github/workflows/ci.yml`)**:
   - Enforces TypeScript build checks (`apps/api` and `apps/web`), ESLint (`apps/web`), Vitest suites (`apps/api` and `apps/web`), and Prisma schema validation (`prisma validate`).
   - Unused legacy `.gitlab-ci.yml` (`No tests configured` stub) removed in commit `6004761`.

---

## 3. OWASP Top 10 Input Sanitization & Security Controls Matrix

| OWASP Risk | Implemented Technical Control | Verification Anchor |
| :--- | :--- | :--- |
| **A01: Broken Access Control** | `SessionAuthGuard`, `TenantScopeGuard` (blocks `ORG_READONLY` writes & header smuggling), `RolesGuard`, `ProgramRolesGuard`, `StepUpMfaGuard` (10m TOTP), PostgreSQL `ENABLE + FORCE ROW LEVEL SECURITY` under `bbt_app_runtime` (`NOBYPASSRLS`), and **14 composite `(organization_id, id)` FKs** (`DEC-052`). | `rls-checks.sql` (checks 1–9), `tenant-scope.guard.coverage.spec.ts`, `step-up-routes.spec.ts`, `backend-edge-cases.spec.ts` |
| **A02: Cryptographic Failures** | Argon2id (`64 MiB, t=3, p=4`), constant-time login dummy hash, AES-256-GCM envelopes (TOTP seeds, GitHub PATs, Slack webhooks), RFC 9580 OpenPGP v6 Curve25519 + Argon2id S2K `IndexedDB` keystore (zero `sessionStorage`), SHA-256 hashed session/invite/guest tokens, `#token=` URI fragment scrubbing, and Ed25519 hash-chained audit ledger. | `openpgp-v6.spec.ts`, `key-vault.spec.ts`, `audit-fail-closed.spec.ts` |
| **A03: Injection & XSS** | `rehype-sanitize` allowlist Markdown AST pipeline (`allowDangerousHtml: false`, `guardLinks`, zero `dangerouslySetInnerHTML`), per-request 16-byte nonce CSP (`lib/csp.ts`, `proxy.ts`), NestJS global `ValidationPipe` (`whitelist`, `forbidNonWhitelisted`), CRLF sanitization on `security.txt` (`BYP-016`), and parameterized Prisma queries. | `markdown-pipeline.spec.tsx` (106 XSS vectors), `proxy.spec.ts`, `app.controller.spec.ts` |
| **A04: Insecure Design** | Single-use Turnstile `submission_sessions`, PostgreSQL-backed `@nestjs/throttler` (`PgThrottlerStorage`), 15-state deterministic lifecycle FSM with `state_version` CAS, and DB/R2 storage quota triggers + `SQLSTATE 53100` handling (`DEC-051`). | `phase-d.spec.ts`, `quotas.e2e-spec.ts`, `database.spec.ts` |
| **A05: Security Misconfiguration** | Removed unused `/api/github/*` Next.js proxies, unguarded `GET /api/reports*`, and legacy `POST /api/cvss/bounty-estimate` (`DEC-051`); `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `frame-ancestors 'none'`. | `reports-routes.spec.ts`, `proxy.spec.ts`, `api-contract.spec.ts` |
| **A07: Auth & Session Failures** | Hashed DB sessions, password-reset session revocation, account/IP attempt throttling (`5` / `20` per 15m, `429` + `Retry-After`), monotonic `last_totp_counter` replay protection (`BYP-002`), and 10 hashed one-time recovery codes (`DEC-036`). | `auth-byp002-pg.e2e-spec.ts` (5/5), `accounts.e2e-spec.ts` |
| **A08: Software & Data Integrity** | Append-only `audit_events` (`UPDATE`/`DELETE` denied `42501` at PostgreSQL role level), SHA-256 dual hash chain + Ed25519 checkpoints, attachment `ciphertext_sha256` verification, and server-side GitHub commit/branch ancestry checks (`DEC-046/047`). | `rls-checks.sql` (checks 6–7), `commit-proof.spec.ts`, `github-errors.spec.ts` |
| **A10: SSRF & File Upload Abuse** | Slack webhooks strictly allowlisted to `https://hooks.slack.com/services/...` with redirects refused and 5s timeout (`DEC-033`); program banners validated by magic bytes (JPEG/WebP <= 500 KB, SVG refused) and EXIF-stripped (`DEC-049`); isolated `Blob` downloads. | `team-slack.spec.ts`, `program-banner` tests |

---

## 4. Security Bypass Ledger Closure Summary (`BYPASS_LEDGER.md`)

- **16 / 16 `SECURITY`, `AUTH`, and `DATA_INTEGRITY` bypasses RESOLVED** (`BYP-001`–`BYP-005`, `BYP-008`–`BYP-018`), each independently verified with live PostgreSQL or automated test evidence.
- **0 open `SECURITY`, `AUTH`, or `DATA_INTEGRITY` bypasses**.
- Only **`BYP-007`** (`FEATURE_STUB`, non-security) remains open: `/privacy` and `/terms` render clearly labeled AI-assisted drafts (`"not in effect"`) until counsel-approved legal text is published before commercial launch (`DEC-050`).
