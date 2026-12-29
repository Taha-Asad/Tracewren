# BugBountyTrack — Week 11: Zero-Cost Cloud Deployment, CI/CD & Production Health Verification

**Project Identifier**: `PTUT - PRJ - 089`  
**Project Title**: **BugBountyTrack (Web App: Tracewren) — Multi-Tenant Vulnerability Disclosure Platform with Client-Side Cryptographic Isolation and Evidence-Based Remediation Tracking**  
**Candidate Name**: **Taha Asadullah** (Roll No: `24-ST-013`, Section: `SET-B`)  
**Academic Supervisor**: **Sir Umar Hayat** (Assistant Professor, Department of Software Engineering Technology)  
**Academic Institution**: Punjab Tianjin University of Technology (PTUT), Lahore  
**Milestone Period**: **Week 11 — Zero-Cost Cloud Deployment & CI/CD**  
**Document Revision**: `Version 1.0 (Baseline — 2026-12-29)`  
**Verified Repository Baseline**: `feat/pro-01-merge` (`HEAD 257e383`, `https://github.com/Taha-Asad/Tracewren`)  

---

## Executive Summary

Milestone Week 11 documents BugBountyTrack's **zero-cost (`$0.00 / month`) cloud deployment topology**, **SSL/TLS & least-privilege database architecture**, **automated GitHub Actions CI/CD & security scanning workflows**, and **production health check verification**.

---

## 1. Zero-Cost Cloud Deployment Topology (`$0.00 / Month` Academic Tier)

| Infrastructure Layer | Provider / Config | Tier & Security Boundary | Monthly Cost |
| :--- | :--- | :--- | :---: |
| **Web + API Services** | Vercel (`vercel.json`, region `sin1`, `DEC-044`) | Hobby Free Tier; automatic edge HTTPS/SSL; two services (`web` Next.js 16 + `api` NestJS 12) connected via private `API_URL` service binding. | `$0.00` |
| **Relational Database** | Neon Serverless PostgreSQL 16 | Free Tier (512 MiB storage); TLS 1.3; pooled `DATABASE_URL` as `bbt_runtime_login` (`NOSUPERUSER NOBYPASSRLS`) + `DIRECT_DATABASE_URL` for Prisma DDL migrations. | `$0.00` |
| **Encrypted Attachments** | Cloudflare R2 (`src/attachments/`) | Free Tier (10 GiB storage, zero egress); direct browser-to-R2 presigned `PUT`/`GET` of OpenPGP v6 `SEIPDv2` ciphertext. *(Live credentials pending cutover.)* | `$0.00` |
| **Container Registry & CI/CD** | GitHub Actions + GHCR (`.github/workflows/*`, `Dockerfile`) | Free Tier (2,000 build minutes/mo); automated test gates, Docker builds, Trivy SARIF scans, and hourly HMAC lifecycle cron. | `$0.00` |
| **Total Academic Cost** | — | Full zero-plaintext prototype operable at zero cash outlay | **`$0.00 / mo`** |

### 1.1 Vercel Multi-Service Routing (`vercel.json`)
- `/api/(.*)` → `api` service (`apps/api`, NestJS 12, `maxDuration: 300`, `buildCommand: prisma generate && nest build && cp -r legal dist/legal`)
- `/.well-known/security.txt` → `api` service (RFC 9116 signed discovery manifest)
- `/(.*)` → `web` service (`apps/web`, Next.js 16 App Router with per-request nonce CSP)
- Serverless runtime notes (`DEC-044`): `apps/api/src/main.ts` invokes `bootstrap()` without top-level `await` to avoid Vercel request hangs; `NODE_OPTIONS=--experimental-require-module` enables CommonJS `@nestjs/throttler` under NestJS 12 ESM.

### 1.2 Portable Container Build (`Dockerfile`)
- Two-stage `node:22-alpine` Dockerfile installs `openssl` and `libc6-compat`, runs `npm ci`, generates Prisma Client, compiles both `apps/api` and `apps/web` using build-only placeholder DB URLs, and copies minimal production artifacts into the runner stage exposing ports `3000` (Web) and `3001` (API).

---

## 2. Automated GitHub Actions CI/CD Pipelines

| Workflow File | Trigger | Jobs & Quality Gates |
| :--- | :--- | :--- |
| **`.github/workflows/ci.yml`** | Push & PR to `main`, `develop` | 1. `audit-and-lint`: `npm ci`, `prisma generate`, API & Web production builds.<br>2. `test-api`: `apps/api` Vitest suite (576 tests).<br>3. `test-web`: `apps/web` ESLint + Vitest suite (343 tests).<br>4. `database-schema-validation`: `prisma validate`. |
| **`.github/workflows/deploy.yml`** | Push & PR to `main`/`master`, manual dispatch | 1. `test`: `prisma generate` + API & Web Vitest suites.<br>2. `build` (on push): Docker Buildx multi-stage build & push to `ghcr.io`.<br>3. `scan`: Trivy (`CRITICAL,HIGH`) vulnerability scan + GitHub Code Scanning SARIF upload. |
| **`.github/workflows/lifecycle-cron.yml`** | Hourly (`0 * * * *`) & `workflow_dispatch` | Signs `POST /api/cron/lifecycle-evaluate` with HMAC-SHA256 (`X-Cron-Timestamp`, `X-Cron-Signature`) and chains up to 10 follow-up runs while `has_more_backlog == true`. |

*(Unused legacy `.gitlab-ci.yml` containing a `No tests configured` stub was removed in commit `50d4534`.)*

---

## 3. Production Health Check Verification (`GET /api/v1/health`)

Implemented in `apps/api/src/quota/quota.controller.ts:38-45` (`@Public()`, `@SkipThrottle()`, `NFR-09`):
- Executes a lightweight live database size query (`QuotaService.getPhysicalDatabaseBytes()`), proving both API process liveness and PostgreSQL connectivity.
- Returns strictly operational metadata with zero tenant data:
  ```json
  {
    "status": "ok",
    "database": {
      "physicalBytes": "18452480",
      "warning": null
    }
  }
  ```
- Raises `"warning": "PHYSICAL_DB_400_MIB"` whenever physical DB usage reaches `>= 400 MiB` (Bucket C proactive alert ahead of Neon's 512 MiB free-tier ceiling), complementing `SQLSTATE 53100` (`503 DATABASE_PHYSICAL_STORAGE_EXHAUSTED`) handling in `PrismaExceptionFilter`.

---

## 4. Verification Status & Remaining Operational Cutover Items

- **Verified Locally (`2026-12-29`, `feat/pro-01-merge`)**: 576 API tests, 343 Web tests, 39 browser E2E checks, 11/12 live PostgreSQL 16 suites (`29` migrations, `FORCE RLS`, 14 composite FKs, quotas, cron), 0 TypeScript errors, 0 ESLint errors.
- **Pending Live Cloud Cutover**:
  1. Open/merge PR from `feat/pro-01-merge` → `main` to trigger live GitHub Actions `ci.yml` and `deploy.yml` runs on GitHub.
  2. Configure `CRON_HMAC_SECRET` and `LIFECYCLE_API_URL` in GitHub repository secrets/variables to activate hourly `lifecycle-cron.yml`.
  3. Provision live Cloudflare R2, Turnstile, SMTP/Resend, and Slack credentials for production cutover.
