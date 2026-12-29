# Project Milestone Progress Report — Week 11

| Attribute | Details |
| :--- | :--- |
| **Project Identifier** | `PTUT - PRJ - 089` |
| **Project Title** | **BugBountyTrack (Web App: Tracewren) — Private Bug Bounty & Vulnerability Disclosure Platform** |
| **Student Candidate** | **Taha Asadullah** (Roll No: `24-ST-013`, Section: `SET-B`) |
| **Academic Supervisor** | **Sir Umar Hayat** (Assistant Professor, PTUT Lahore) |
| **Academic Institution** | Punjab Tianjin University of Technology (PTUT), Lahore |
| **Department** | Department of Software Engineering Technology |
| **Milestone Period** | **Week 11** — Zero-Cost Cloud Deployment & CI/CD |
| **Verified Repository Baseline** | Branch `feat/pro-01-merge` (`HEAD 257e383`, `https://github.com/Taha-Asad/Tracewren`) |
| **Official Submissions Drive** | [View Week 11 Submissions Folder (Google Drive)](https://drive.google.com/drive/folders/1xtsb4vsmd8sENMKjOqZc2omo9VXofgIB) |

---

## Weekly Progress Report

### 1. Work Completed This Week
- Delivered the **Week 11 Zero-Cost Cloud Deployment, SSL Topology, Automated GitHub Actions CI/CD Pipeline, and Production Health Check** architecture for BugBountyTrack (`$0.00 / month` academic free-tier budget per `WBS.md` Sheet 5):
  - **Vercel Two-Service Cloud Deployment with Automatic SSL (`vercel.json`, `DEC-044`)**:
    - Configured unified multi-service deployment in `vercel.json` (region `sin1`) deploying **`web`** (`apps/web`, Next.js 16) and **`api`** (`apps/api`, NestJS 12, `maxDuration: 300`, `buildCommand: prisma generate && nest build && cp -r legal dist/legal`) behind Vercel edge HTTPS/SSL.
    - Connected `web` to `api` over a private Vercel service binding (`API_URL`) with clean routing rewrites (`/api/(.*)` and `/.well-known/security.txt` → `api`; `/(.*)` → `web`) after removing dead `/api/github/*` Next.js proxy routes (`DEC-051`).
    - Resolved serverless runtime compatibility in `apps/api/src/main.ts` (non-awaited `bootstrap()` preventing Vercel request hangs) and documented `NODE_OPTIONS=--experimental-require-module` for CommonJS `@nestjs/throttler` interoperability with NestJS 12 ESM.
  - **Neon Serverless PostgreSQL 16 Least-Privilege Setup (`DEC-044`, `FR-8.2`)**:
    - Separated database credentials into a restricted runtime login (`bbt_runtime_login` / `bbt_app_runtime`, `NOSUPERUSER NOBYPASSRLS`) routed through PgBouncer pooled `DATABASE_URL` with TLS, and an owner login (`DIRECT_DATABASE_URL`) used exclusively for Prisma DDL migrations (29 migrations in `bbt_core` enforcing `FORCE ROW LEVEL SECURITY` + 14 composite tenant FKs).
  - **Containerized Fallback (`Dockerfile`)**:
    - Maintained a multi-stage `node:22-alpine` Docker build compiling both `apps/api` and `apps/web` with placeholder build-time DB URLs (never baked into the runner stage) for portable container hosting on GHCR / Render.
  - **Automated GitHub Actions CI/CD Pipelines (`.github/workflows/`)**:
    - **`ci.yml` (Continuous Integration & Branch Protection Gate)**: Executes 4 parallel jobs on push/PR to `main` and `develop`: `audit-and-lint` (Prisma generate + API & Web builds), `test-api` (576 Vitest tests), `test-web` (ESLint + 343 Vitest tests), and `database-schema-validation` (`prisma validate`).
    - **`deploy.yml` (Container Build & Security Scan)**: Runs real API + Web Vitest suites before building and pushing the GHCR Docker image, followed by `aquasecurity/trivy-action` (`CRITICAL,HIGH`) SARIF upload to GitHub Code Scanning.
    - **`lifecycle-cron.yml` (Hourly Scheduled Worker)**: Signs `POST /api/cron/lifecycle-evaluate` with HMAC-SHA256 (`X-Cron-Timestamp` + `X-Cron-Signature`) and chains up to 10 follow-up runs via `workflow_dispatch` while `has_more_backlog` is true.
    - Removed the unused legacy `.gitlab-ci.yml` (`No tests configured` stub) in commit `50d4534`.
  - **Production Health Check Endpoint (`NFR-09`, `apps/api/src/quota/quota.controller.ts`)**:
    - Implemented unauthenticated, throttle-exempt `GET /api/v1/health` (`@Public()`, `@SkipThrottle()`), verifying live PostgreSQL connectivity and reporting physical database size (`database.physicalBytes`) plus proactive `PHYSICAL_DB_400_MIB` warning at `>= 400 MiB` (ahead of Neon's 512 MiB free-tier limit) while exposing zero tenant data.

### 2. Evidence & Technical Verification
- **Automated Verification (`2026-12-29`, `feat/pro-01-merge`)**:
  - **API & Web Builds**: `npm --prefix apps/api run build` and `npm --prefix apps/web run build` exit `0` with zero TypeScript errors.
  - **Test Suites**: **576 API unit tests**, **343 Web unit tests** (+ 0 ESLint errors), **39 browser E2E checks** (`apps/web/e2e/run.sh`), and **11/12 live PostgreSQL 16 suites** (`apps/api/test/live-pg/run-live-pg.sh`, including `GET /api/v1/health` physical-byte verification and `lifecycle-cron.e2e-spec.ts` 4/4). *(1/12 exception: `domain-verification.e2e-spec.ts` passed against live DNS on `2026-12-21` [`BYP-004`]; `_bbt-challenge.wreckwright.com` was intentionally changed afterward.)*
  - **CI Workflow Validation**: Both `.github/workflows/ci.yml` and `.github/workflows/deploy.yml` validated for YAML syntax and wired to real API + Web tests; `.gitlab-ci.yml` removed.
- **Honest Operational Status**:
  - `ci.yml` and `deploy.yml` trigger on pushes/PRs to `main`/`develop` (opening a PR from `feat/pro-01-merge` to `main` executes the full cloud CI gate).
  - Provisioning live external secrets for `lifecycle-cron.yml` (`CRON_HMAC_SECRET`, `LIFECYCLE_API_URL`), Cloudflare R2, Turnstile, SMTP/Resend, and Slack remains an operational cutover step documented transparently in `HIGH_LEVEL_ARCHITECTURE.md` (Rev 1.4) and `TRACEABILITY_MATRIX.md`.

### 3. Challenges & Technical Solutions
- **Challenge 1: NestJS 12 ESM / CommonJS Interoperability & Serverless Request Hangs on Vercel (`DEC-044`)**:
  - *Issue*: Deploying NestJS 12 (ESM) with `@nestjs/throttler` (CommonJS) failed without Node module interop, and awaiting `bootstrap()` in `apps/api/src/main.ts` caused Vercel serverless invocations to hang indefinitely.
  - *Solution*: Documented and configured `NODE_OPTIONS=--experimental-require-module` and switched `main.ts` to non-awaited `bootstrap().catch(...)`, enabling clean two-service deployment in `vercel.json`.
- **Challenge 2: No-Op CI Test Stub & Missing Web Tests in GitHub Actions (`DEC-051`)**:
  - *Issue*: `deploy.yml` previously ran `echo "No tests configured"` before building the Docker image, and `ci.yml` omitted `apps/web` ESLint and Vitest suites.
  - *Solution*: Added `test-web` (ESLint + Vitest) to `ci.yml`, replaced the `deploy.yml` stub with Prisma generate + API + Web Vitest runs, and deleted unused `.gitlab-ci.yml`.
- **Challenge 3: Proactive Monitoring of Neon Free-Tier Physical Storage Ceiling (`NFR-09`, `FR-8.4`)**:
  - *Issue*: Free-tier Neon PostgreSQL imposes a 512 MiB physical cap; hitting it unexpectedly triggers `SQLSTATE 53100` (`disk_full`).
  - *Solution*: Built `GET /api/v1/health` to surface `database.physicalBytes` and raise `PHYSICAL_DB_400_MIB` at `400 MiB` (Bucket C early warning) alongside `53100` -> `503 DATABASE_PHYSICAL_STORAGE_EXHAUSTED` fallback handling in `PrismaExceptionFilter`.

### 4. Next Week Plan
- Proceed into **Week 12: Final Project Report, Live Defense & Academic Submission (`ACAD-01`, `ACAD-02`)**:
  - Complete the 3–5 peer usability evaluation (`NFR-04`, `SUS >= 75.0`) and log discovery interviews (`DISCOVERY_INTERVIEW_LOG.md`).
  - Execute `k6` load smoke testing (`NFR-01`) and 50-iteration Chromium OpenPGP v6 encryption benchmarks (`NFR-02`).
  - Compile the final FYP thesis report, merge `feat/pro-01-merge` into `main` to capture green GitHub Actions CI evidence, and complete the final faculty defense demonstration.

---

### Verification & Submission Reference
- **GitHub Repository & Branch**: [https://github.com/Taha-Asad/Tracewren](https://github.com/Taha-Asad/Tracewren) — branch `feat/pro-01-merge` (`HEAD 257e383`)
- **Google Drive Week 11 Submissions Folder**: [https://drive.google.com/drive/folders/1xtsb4vsmd8sENMKjOqZc2omo9VXofgIB](https://drive.google.com/drive/folders/1xtsb4vsmd8sENMKjOqZc2omo9VXofgIB)
  - **Week 11 Technical Specification**: [week-11-zero-cost-cloud-deployment-and-cicd.md](https://drive.google.com/file/d/1y___g9gt-J8_-tujccggzwfVZKu29VTv/view?usp=drivesdk) *(GitHub path: `university submissions/week-11/week-11-zero-cost-cloud-deployment-and-cicd.md`)*
  - **Deployment Configs**: [vercel.json](https://drive.google.com/file/d/1ITQll8vS4u1nsNwoXclJcd6-2uN9ck0z/view?usp=drivesdk), [Dockerfile](https://drive.google.com/file/d/1GLCsPBohe8l-d8dytnoUJLIQzGvXSCIj/view?usp=drivesdk) *(GitHub paths: `vercel.json`, `Dockerfile`)*
  - **GitHub Actions Workflows**: [ci.yml](https://drive.google.com/file/d/15claS5cTJtBjhNYMTndlKuzEHznGDVaH/view?usp=drivesdk), [deploy.yml](https://drive.google.com/file/d/1ADnlV7n1sjaK7ZvD1xfbUi3u4VUvExYi/view?usp=drivesdk), [lifecycle-cron.yml](https://drive.google.com/file/d/1i2bU4CzSqguMzZq-ZCzWd9O8N_7VK8Qq/view?usp=drivesdk) *(GitHub paths: `.github/workflows/ci.yml`, `.github/workflows/deploy.yml`, `.github/workflows/lifecycle-cron.yml`)*
- **Weekly Progress Summary (GitHub path)**: `university submissions/week-11/PROGRESS_REPORT.md`
