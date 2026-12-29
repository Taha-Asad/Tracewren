# Project Milestone Progress Report — Week 10

| Attribute | Details |
| :--- | :--- |
| **Project Identifier** | `PTUT - PRJ - 089` |
| **Project Title** | **BugBountyTrack (Web App: Tracewren) — Private Bug Bounty & Vulnerability Disclosure Platform** |
| **Student Candidate** | **Taha Asadullah** (Roll No: `24-ST-013`, Section: `SET-B`) |
| **Academic Supervisor** | **Sir Umar Hayat** (Assistant Professor, PTUT Lahore) |
| **Academic Institution** | Punjab Tianjin University of Technology (PTUT), Lahore |
| **Department** | Department of Software Engineering Technology |
| **Milestone Period** | **Week 10** — Automated Testing & Security Audits |
| **Verified Repository Baseline** | Branch `feat/pro-01-merge` (`HEAD 2e00d42`, `https://github.com/Taha-Asad/Tracewren`) |
| **Official Submissions Drive** | [View Week 10 Submissions Folder (Google Drive)](https://drive.google.com/drive/folders/1lzZXMk5lbp0DWzi0Bod-S-286gI5zwH1) |

---

## Weekly Progress Report

### 1. Work Completed This Week
- Completed the **Week 10 Automated Testing, Code Coverage, Static Security Scanning, and OWASP Top 10 Input Sanitization & Security Audit** milestone across `apps/api`, `apps/web`, and PostgreSQL `bbt_core`:
  - **Automated Test Suite Exceeding `>= 70%` Coverage Target**:
    - Built and verified **121 automated test files** (**76 API spec/e2e files** + **45 Web spec files**) executing **576 API unit/integration tests**, **343 Web unit/component tests**, **39 browser E2E checks** (`apps/web/e2e/run.sh`), and **12 live PostgreSQL 16 integration suites** (`apps/api/test/live-pg/run-live-pg.sh`).
    - Recorded measured coverage snapshots (`clover.xml`, `2026-12-20`) well above the `70%` requirement:
      - **API (`apps/api/coverage/clover.xml`)**: **86.96% statements** (`2,027/2,331`), **78.66% branches** (`1,791/2,277`), **91.61% functions** (`295/322`).
      - **Web (`apps/web/coverage/clover.xml`)**: **98.02% statements** (`2,867/2,925`), **85.06% branches** (`2,432/2,859`), **97.83% functions** (`856/875`).
  - **Independent Cross-CLI Security Audits & Bypass Ledger Closure (`BYP-001`–`BYP-018`)**:
    - Conducted a multi-pass security audit (118-file audit, `reports/2026-12-20_01` through `2026-12-20_09`, plus `DEC-051` and `DEC-052` closure passes on `2026-12-29`) closing **all 16 `SECURITY`, `AUTH`, and `DATA_INTEGRITY` bypasses** in `BYPASS_LEDGER.md` (**0 open security/auth bypasses**).
    - Enforced **14 composite `(organization_id, id)` foreign keys** (`20261229000000_same_organization_links`, `DEC-052`) on top of `ENABLE + FORCE ROW LEVEL SECURITY` (`bbt_app_runtime` with `NOBYPASSRLS`) and removed unused/legacy attack surface (`/api/github/*` Next.js proxies, unguarded `GET /api/reports*`, `POST /api/cvss/bounty-estimate`, `DEC-051`).
  - **Static Security Scans, Linting & Supply-Chain Hardening**:
    - Configured automated **Trivy container & dependency vulnerability scanning** (`aquasecurity/trivy-action`, `CRITICAL,HIGH`, SARIF upload to GitHub Code Scanning) in `.github/workflows/deploy.yml` gated behind real API + Web Vitest execution.
    - Wired **ESLint** (`apps/web`), **TypeScript strict compilation** (`apps/api` + `apps/web`), **Prisma schema validation**, and **Vitest** into `.github/workflows/ci.yml` (`0` lint errors, `0` compiler errors).
  - **OWASP Top 10 Input Sanitization & Defense Matrix**:
    - **XSS & Injection (`A03`)**: `rehype-sanitize` AST allowlist Markdown pipeline (`markdown-pipeline.ts`, `allowDangerousHtml: false`, `guardLinks` stripping relative/`//` URLs, zero `dangerouslySetInnerHTML`) verified against a **106-vector OWASP XSS corpus** (`markdown-pipeline.spec.tsx`) + per-request 16-byte random **nonce CSP** (`lib/csp.ts`, `proxy.ts`) + global NestJS `ValidationPipe` (`whitelist: true`, `forbidNonWhitelisted: true`) + parameterized Prisma queries.
    - **Broken Access Control (`A01`)**: `SessionAuthGuard`, `TenantScopeGuard` (blocking `ORG_READONLY` writes and header-over-param smuggling), `RolesGuard`, `ProgramRolesGuard`, `StepUpMfaGuard` (10m TOTP), `FORCE RLS`, and 14 composite tenant FKs.
    - **Cryptographic Failures (`A02`)**: Argon2id password hashing (`64 MiB, t=3, p=4`), AES-256-GCM envelopes for TOTP seeds / GitHub PATs / Slack webhooks, RFC 9580 OpenPGP v6 Curve25519 + Argon2id S2K `IndexedDB` vault (zero `sessionStorage`), SHA-256 hashed session/invite/guest tokens, and append-only Ed25519 hash-chained audit ledger (`FR-8.5`).
    - **SSRF, CRLF & File Upload Safety (`A10` / `A04`)**: Strict regex allowlist for Slack webhooks (`https://hooks.slack.com/services/...`, redirects refused, 5s timeout), CRLF injection neutralization on `security.txt` (`BYP-016`), magic-byte image validation + EXIF-stripping redraw on program banners (`DEC-049`, SVG refused), and `X-Content-Type-Options: nosniff` on isolated `Blob` downloads.

### 2. Evidence & Technical Verification
- **Automated Test Execution (`2026-12-29`, `feat/pro-01-merge`)**:
  - **API Unit & Integration (`apps/api`)**: **576 / 576 passed** (`0` failed).
  - **Web Unit & Security (`apps/web`)**: **343 / 343 passed** (`0` failed), including 110/110 XSS + CSP tests (`markdown-pipeline.spec.tsx` + `proxy.spec.ts`).
  - **Browser E2E Suite (`apps/web/e2e/run.sh`)**: **39 / 39 passed**.
  - **Live PostgreSQL 16 Suite (`apps/api/test/live-pg/run-live-pg.sh`)**: **11 / 12 passed** (`rls-checks.sql` checks 1–9 including cross-org composite FK rejection, `byp002` auth throttling/TOTP replay 5/5, `runtime-role` 8/8, `quotas` 7/7, `discussions` 3/3, `guest-actions`, `security-txt`, `lifecycle-cron` 4/4). *(1/12 documented exception: `domain-verification.e2e-spec.ts` passed against live DNS on `2026-12-21` [`BYP-004`]; `_bbt-challenge.wreckwright.com` was intentionally changed afterward.)*
- **Security Audit Artifacts**:
  - `BYPASS_LEDGER.md` (16/16 `SECURITY`/`AUTH`/`DATA_INTEGRITY` bypasses `RESOLVED`; only commercial-launch draft legal notice `BYP-007` remains open).
  - `reports/2026-12-20_09_current_state_srs_audit.md` and `requirements/TRACEABILITY_MATRIX.docx` (updated `2026-12-29`).

### 3. Challenges & Technical Solutions
- **Challenge 1: Cross-Tenant Foreign Key Bypass Under `FORCE RLS`**:
  - *Issue*: `FORCE ROW LEVEL SECURITY` restricts reading/writing rows owned by another tenant, but single-column foreign keys still allowed a row in Organization A to point to a `program_id` or `duplicate_of_report_id` in Organization B if an application check were omitted.
  - *Solution*: Added migration `20261229000000_same_organization_links` (`DEC-052`) enforcing 14 composite `(organization_id, id)` FKs and added automated SQL regression check 9 in `rls-checks.sql`.
- **Challenge 2: Legacy Proxy & Unscoped Read Endpoints Expanding Attack Surface**:
  - *Issue*: Post-redesign audit identified three unused Next.js `/api/github/*` proxy routes, unguarded legacy `GET /api/reports*`, and a leftover `POST /api/cvss/bounty-estimate` endpoint.
  - *Solution*: Deleted all unused routes and `vercel.json` proxy rewrites in `DEC-051`, verified zero remaining references via `api-contract.spec.ts` and `reports-routes.spec.ts`, and standardized CVSS rescoring on `POST /api/v1/reports/:id/cvss`.
- **Challenge 3: Preventing TOTP Replay and Brute-Force Under Multi-Instance Deployment**:
  - *Issue*: Process-local rate limiters fail across horizontally scaled serverless instances, and a +/- 1 TOTP time-step window allows replay within 90 seconds.
  - *Solution*: Implemented PostgreSQL-backed `@nestjs/throttler` (`PgThrottlerStorage`), SHA-256 hashed account/IP attempt buckets (`5` account / `20` IP per 15m with `429` + `Retry-After`), and atomic compare-and-set `last_totp_counter` replay protection verified under live PostgreSQL concurrency (`BYP-002`, 5/5 pass).

### 4. Next Week Plan
- Proceed into **Week 11: Performance Benchmarking, Cloud Cutover & Peer Usability Study**:
  - Execute `k6` load testing (`NFR-01`, `apps/api/test/perf/k6-smoke.js`, 20 VUs / 60s) and the 50-iteration Chromium OpenPGP v6 client encryption benchmark (`NFR-02`).
  - Provision live Cloudflare R2, Turnstile, SMTP/Resend, Slack, and GitHub Actions `lifecycle-cron.yml` secrets for staging verification.
  - Execute the controlled 3–5 peer usability evaluation (`NFR-04` / `ACAD-01`, `SUS >= 75.0`) and log target-user interviews in `DISCOVERY_INTERVIEW_LOG.md`.

---

### Verification & Submission Reference
- **GitHub Repository & Branch**: [https://github.com/Taha-Asad/Tracewren](https://github.com/Taha-Asad/Tracewren) — branch `feat/pro-01-merge` (`HEAD 2e00d42`)
- **Google Drive Week 10 Submissions Folder**: [https://drive.google.com/drive/folders/1lzZXMk5lbp0DWzi0Bod-S-286gI5zwH1](https://drive.google.com/drive/folders/1lzZXMk5lbp0DWzi0Bod-S-286gI5zwH1)
  - **Week 10 Technical Specification**: [week-10-automated-testing-and-security-audits.md](https://drive.google.com/file/d/1MZNbLVKinvhqeL2ckgCz4KSUx11oCu9b/view?usp=drivesdk) *(GitHub path: `university submissions/week-10/week-10-automated-testing-and-security-audits.md`)*
  - **Security Ledgers & Audit Reports**: [BYPASS_LEDGER.md](https://drive.google.com/file/d/1nSNklEU9IRcSpxtlvqkZB-ZW4LcOsy-1/view?usp=drivesdk), [2026-12-20_09_current_state_srs_audit.md](https://drive.google.com/file/d/14D496LEKe8syTNV4KEFlulvK9rLuXZP6/view?usp=drivesdk), [DECISION_LOG.md](https://drive.google.com/file/d/1elrfff0qHyWwG55uIIfxeYZb4o1Qb-mV/view?usp=drivesdk), [TRACEABILITY_MATRIX.docx](https://drive.google.com/file/d/14BzMhpdeZOsipLFNyx25MYEYqzcTadIW/view?usp=drivesdk) *(GitHub paths: `BYPASS_LEDGER.md`, `reports/2026-12-20_09_current_state_srs_audit.md`, `decisions/DECISION_LOG.md`, `requirements/TRACEABILITY_MATRIX.docx`)*
- **Weekly Progress Summary (GitHub path)**: `university submissions/week-10/PROGRESS_REPORT.md`
