# PRO-01 Project Analysis Checklist

**Review date:** 2026-12-04  
**Project:** BugBountyTrack / PRO-01  
**Review type:** Document and source analysis, followed by baseline-aligned fixes  
**Branch at review start:** `feat/pro-01-merge` (HEAD `c7e75b5`)  
**Scope note:** Analysis is read-only until the initial analysis checklist has been created and updated. No database, deployment, Git staging, or destructive operations are authorized by this review.

## Review checklist

- [x] Inventory project-authored Markdown/text/PDF/DOCX/XLSX documents outside dependency directories (141 files); extract PDF and Word text for review.
- [x] Identify current governing requirements, decision log, milestone baselines, and permission matrix.
- [x] Inspect the current API, Prisma schema, web application, dependencies, tests, and design evidence.
- [x] Compare claimed functionality with executable source and distinguish design-only work from implementation.
- [x] Inspect current Git branch and working tree before editing.
- [x] Identify security-sensitive untracked files without reading their contents.
- [x] Record confirmed findings, root causes, priorities, and uncertainty before implementation.
- [x] Apply fixes that fit the frozen baseline, test-first.
- [x] Run the project's required native build checks and record exact results.
- [x] Recheck changed-file scope, 1 kLoC ceiling, UI glyph rule, diff, session-log hygiene, and remaining uncertainty.

## Current project state

### Product and architecture

- The repository is a TypeScript/npm monorepo with `apps/api` (NestJS 12, Prisma 6) and `apps/web` (Next.js 16, React 19). It is not the single Next.js 14 API/serverless architecture still described in portions of the SRS/architecture documents.
- The Prisma model contains a broad domain schema, including report lifecycle enum states, tenant models, programs, keys, quotas, and audit-related models. A schema declaration is not evidence that the corresponding flow is implemented.
- Executable API modules cover authentication, CVSS, email, public program lookup, and an early report vertical slice. Report submission calculates CVSS and creates a `NEW` report; no report transition service was found in the inspected API module.
- The web app includes public pages, auth/onboarding, and a large workspace presentation. Several workspace records are sourced from mock data. The report evidence tab presents static local sample files; it does not perform R2 presigning or OpenPGP decryption.
- Figma/ FigCraft v6 contains 581 design views across 17 pages per its README. Its runtime evidence says clicks/scrolling were exercised with prepared service results and explicitly says authentication, encryption, signatures, file operations, GitHub, and backend authorization do not execute. This is design-prototype verification, not product backend verification.
- The SRS describes OpenPGP v6 intake, guest recovery, encrypted R2 attachments, dual-lane triage, GitHub remediation verification, a 15-state FSM, quotas, and a hash-chained audit ledger. These are not all present in the current executable code. No OpenPGP package or R2 client implementation was found in app dependencies/source during this review.
- The discovery interview ledger is explicit and current within its own baseline: `PENDING_LIVE_INTERVIEWS`, 0 of 4 target-user interviews. Personas and problem statements remain provisional rather than empirically validated.

### Git and local state at review start

- Branch: `feat/pro-01-merge`, tracking `origin/feat/pro-01-merge`; HEAD `c7e75b5`.
- Working tree already had 20 modified tracked source files and multiple untracked code additions before this task. They include authentication and broad workspace UI changes. These are treated as user work and must be preserved; nothing is staged or reset.
- `bbt-user-keys.json` and `org-recovery-key.asc` are untracked, not ignored, and were not opened. They appear sensitive by filename. They must not be staged or committed; verify local protection outside this review.
- `SESSION_LOG.md` and `apps/api/.env` are ignored by Git. The repository `.gitignore` does not ignore the two key-related files.
- No `scripts/preflight.sh` was found in the project-authored file inventory.

## Findings and traceability

### A. Authentication regressions in active local changes — high priority

**Verified source:** `apps/api/src/auth/auth.service.ts` lines 451–504, 739–742; `apps/api/src/auth/auth.service.spec.ts` lines 451–475; `apps/api/src/auth/dto/login.dto.ts`.

1. The active login change allows a TOTP code without the password. That makes the one-time code a sole login credential, whereas the frozen SRS describes mandatory organization-owner TOTP MFA and MFA step-up for privileged operations; the Week 5 authentication baseline documents Argon2id password verification and session issuance. No approved requirement for passwordless authenticator login was found. **Action:** restore password-first login and require TOTP as the additional factor when enabled.
2. `verifyTotp()` returns `true` when `totpSecretCipher` is null. The active test explicitly expects an MFA-enabled user with a null seed to authenticate. This is a fail-open path. The utility verifier itself correctly returns false for a missing or malformed seed; the bypass is in the service wrapper. **Action:** fail closed and replace the test with a rejection regression test.
3. The onboarding route `apps/web/src/app/onboarding/page.tsx` initializes every owner with the same hard-coded Base32 seed `JBSWY3DPEHPK3PXP`. This means accounts share a known authenticator secret. The alternative workspace creation page generates a random seed on progression, but its initial state also contains that fixed seed. Registration accepts `totpSecret`/`totpCode` DTO fields but the service does not verify the code; it enables MFA and stores either the submitted seed or a fabricated `vault_totp_...` placeholder. Onboarding later persists the supplied Base32 seed directly into `totpSecretCipher`; the schema comment says encrypted seed and WBS (`WP-7.1`) explicitly requires encryption at rest. No encryption/decryption helper, key source, or environment configuration was found. **Action:** generate unique client secrets using Web Crypto, verify enrollment server-side, and prevent placeholder MFA configuration. However, persisting the secret securely is blocked until an approved key source, envelope format, rotation/recovery, and legacy-data treatment are defined. Do not claim the seed-at-rest issue fixed by TOTP verification alone.
4. The API returns `{ success: false, mfaRequired: true }` with HTTP 200 when password verification succeeds but TOTP is still needed. The login UI only checks `mfaRequired` inside its non-OK / HTTP 403 branch, then treats the 200 body as success and redirects without a user session. **Action:** inspect the parsed response body for `mfaRequired` before treating any 2xx response as authenticated.
5. TOTP verification allows a +/- 1 time-step window. The API source has no `@Throttle`/`ThrottlerGuard` usage or other visible login attempt limiter, and no replay counter exists in the user/session model. Six-digit online verification without an attempt limit or replay policy is a remaining security risk. These controls are not necessary to fix the immediate fail-open bug but are required before claiming hardened MFA.

**Requirement basis:** `requirements/SRS.md` §2.4.2 and Table 2.2; `university submissions/week-5/PROJECT_SCAFFOLDING_AND_CORE_AUTH_LAYER.md`; `requirements/WBS.md` WP-7.1; `apps/api/prisma/schema.prisma` field comment.

### B. Report access and intake boundary — high priority

**Verified source:** `apps/api/src/reports/reports.controller.ts` lines 22–49; `apps/api/src/reports/reports.service.ts` lines 28–44, 67–107, 113–126; `apps/api/src/reports/dto/submit-report.dto.ts`.

1. `GET /api/reports/:id` is marked public and calls `findUnique` with all report scalar fields plus organization/program relations. UUID opacity is not authorization. This can expose report metadata and ciphertext to anyone with the identifier. **Action:** make the route require an authenticated tenant context and only return fields allowed by that context; do not expose ciphertext via a general metadata lookup. Guest and researcher token access remain unimplemented and must be added through their specified authorization flows, not this unauthenticated UUID lookup.
2. `POST /api/reports/submit` is public and accepts caller-supplied `organizationId`, `programId`, optional `hunterId` and `guestActorId`. The service checks only that the program belongs to that organization. It does not enforce `ProgramVisibility.PUBLIC`, submission-session authorization, the conflict-of-interest rule, rate limits/Turnstile, or verification that the payload is encrypted by an authorized recipient key. The Prisma schema has `PUBLIC`/`INVITE_ONLY` visibility. **Action:** for the current simple public endpoint, reject non-public programs and inactive organizations; do not claim this implements the full SRS guest submission protocol. Full identity/coI/session/captcha enforcement remains an incomplete P1 requirement.
3. Current report list is tenant-filtered, but controller assumes `CurrentOrganization` resolved; missing scope behavior should be checked as part of endpoint tests.

**Requirement basis:** `requirements/SRS.md` Table 2.2 (read metadata/ciphertext and Submit Report permissions), UC-01, FR-1.5a/FR-1.6.

### C. Requirements and implementation maturity — release-readiness gap

- The documentation describes a broad zero-plaintext vulnerability platform. Current code supports a partial auth/workspace/CVSS/report slice, not the full end-to-end product. In particular, the report state machine is an enum in Prisma but the inspected ReportsService only creates state `NEW`, reads, and lists; R2/OpenPGP intake and remediation transitions were not found.
- The product stack differs from architecture metadata (Next.js 16 + separate NestJS API versus Next.js 14/serverless API in the SRS). This is documentation drift, not itself a code defect. Reconcile the baseline before representing the system as matching those architecture claims.
- University progress reports contain historical claims such as past test counts and completed milestones. Those are not current verification evidence. Design verification must not be presented as backend execution.
- The week-5 academic reports describe previous stack and test state. Treat these as dated submissions, not authoritative status for the December 2026 working tree.

### D. Existing tests and verification state

- API unit tests exist for auth, guards, CVSS, email, and the report service. Current report-service tests do not cover non-public program rejection, scoped report lookup, or an allowlisted response projection.
- Auth tests currently include an explicit test encoding the missing-seed bypass; it must be changed before production code so the regression is demonstrated (red-green).
- No test/build command was executed during the analysis phase. Historical PASS statements in session logs and milestone docs are not treated as current verification.
- The root has no project-wide preflight script. The charter requires native build checks; final verification should use API `npm run build` and web `npm run build`, plus the focused API test suites. Record failures as failures, never assume clean status.

## User decision: TOTP seed encryption

On 2026-12-04 the user approved the recommended option: versioned AES-256-GCM with a dedicated environment/secret-manager key and a controlled legacy-data migration plan. The implementation contract is: `TOTP_ENCRYPTION_KEY` contains exactly 32 bytes encoded as Base64; stored values use `v1.<base64url-iv>.<base64url-auth-tag>.<base64url-ciphertext>` with a fresh 12-byte IV and fixed purpose AAD `bbt:totp-secret:v1`; no plaintext fallback is permitted. Key rotation requires an explicitly invoked decrypt/re-encrypt migration with the old key available, followed by switching the environment key. Existing valid Base32 plaintext seeds can be migrated in dry-run/apply mode; invalid placeholder values are reported and left untouched for explicit account recovery. The utility will not be run against any database as part of this task.

## Fixes planned after checklist review

1. **Auth (baseline-aligned):** require password and a second TOTP factor where enabled; fail closed for absent/malformed secrets; generate unique seeds with browser CSPRNG; verify enrollment server-side; encrypt stored seeds with the approved v1 AES-GCM envelope; handle the API MFA challenge body correctly in the web login flow.
2. **Report read boundary:** add tests first; require session auth and tenant scope for report-by-ID metadata; return a strict allowlist of Class A fields rather than full report scalar fields. Preserve authorization distinctions from SRS where implementable.
3. **Public intake boundary:** add tests first; ensure this basic public endpoint only accepts an active organization and `PUBLIC` program. Keep the endpoint's remaining SRS security gaps explicitly listed.
4. Avoid unrelated layout/UI changes, new architectural features, data migrations, database writes, deployments, commits, or staging.

## Implemented changes

- Auth now requires password verification before the TOTP step-up, rejects missing/invalid stored secrets, verifies TOTP during enrollment, and stores a versioned AES-256-GCM envelope. Browser enrollment uses a unique Web Crypto generated seed; the shared fixed seed and fabricated placeholder were removed.
- Added a dry-run-by-default migration utility for valid legacy plaintext seeds and explicit old-key rotation. It never prints secret values and requires `--apply` to update records. It has not been run against a database.
- Login UI now recognizes the API's MFA challenge body even with HTTP 200 and only treats a response with a successful user session as authenticated.
- Report-by-ID metadata now requires session auth and organization scope and returns an explicit field allowlist. Public report intake now rejects invite-only programs and inactive organizations.
- Added `.gitignore` entries for the existing local key/recovery filenames; the files were not opened, changed, staged, or committed.

## Remaining uncertainty

- A valid secret key value must be provisioned separately in each runtime/secret manager. It is not present in this repository, and no live database migration will be run here.
- Invalid legacy placeholders cannot be converted into real TOTP enrollment secrets; affected accounts require an explicit reset/re-enrollment flow.
- TOTP attempt throttling and replay prevention are implemented in code; database-backed concurrency behavior remains unverified until the additive migration is applied and exercised against a disposable PostgreSQL database.

## Next checklist item: TOTP throttling and replay prevention

**Status: implemented in code and migration; database migration not applied.**

- Verified: `@nestjs/throttler` is already declared in `apps/api/package.json`, but no throttle guard/decorator or distributed backing store is configured in the auth route. A Nest process-local limiter would not meet the architecture's stateless API model or protect multiple instances.
- Verified: the architecture describes stateless routing and a shared PostgreSQL limiter for public intake (`architecture/HIGH_LEVEL_ARCHITECTURE.md`, §6 threat table and §8.3 trust boundaries); SRS FR-8.3 explicitly scopes that PostgreSQL limiter to submission-session and report endpoints. No auth-attempt threshold/window/lockout contract was found.
- Verified: `User` has no last accepted TOTP counter; `Session` has no replay state. The login verifier accepts a +/- 1 time-step window and does not return which counter matched. The SRS requires replay prevention for guest signatures, but does not define TOTP replay semantics or a persistence field.
- The user approved proceeding with the recommended baseline update. SRS FR-1.3d now defines account/IP ceilings (5 and 20 attempts per 15-minute fixed window), generic HTTP 429 with `Retry-After`, counter one-time use, and reset on re-enrollment.
- Implemented hashed account/IP attempt buckets in shared PostgreSQL, a migration adding `last_totp_counter`, and atomic compare-and-set TOTP counter consumption. TOTP enrollment resets the counter. Database migration was not run.
- Tests now cover exact TOTP counter matching. Full API suite passes, but database-backed limiter/concurrency behavior still needs integration verification against a disposable PostgreSQL database before production rollout.

## Test-first evidence

- Updated auth service tests to reject (a) MFA-enabled login when its TOTP secret is missing and (b) authenticator-only login. Ran `npm test -- src/auth/auth.service.spec.ts` from `apps/api` before changing production code. Result: **RED as expected**, 2 failed / 32 passed. The missing-secret case resolved to a successful session; the authenticator-only case also resolved successfully. A first attempt at the second regression test failed due to an incomplete test fixture (`createdAt` absent); the fixture was corrected and the expected behavioral failure reproduced.
- The test-first auth change is implemented; later added storage/enrollment assertions were also run and pass. A UI challenge-response mismatch was discovered after the document update and is now recorded in finding A.4 before its fix.

## Final verification record

- `apps/api`: `npm test` — passed, 15 test files / 139 tests.
- `apps/api`: `npm run build` — passed (Nest build exit 0).
- `apps/web`: `npm run build` — passed; TypeScript completed and 18/18 pages generated.
- Root: `git diff --check` — passed; `node --check apps/api/scripts/migrate-totp-secrets.mjs` — passed.
- Root: `git check-ignore -v bbt-user-keys.json org-recovery-key.asc SESSION_LOG.md` — all three ignored as intended.
- No database migration was executed. Runtime encryption key provisioning and production data migration remain operational steps.

## Execution log (to complete)

| Item | Status | Evidence |
| --- | --- | --- |
| Initial checklist created and deep-analysis update copied | Complete | `PROJECT_ANALYSIS_CHECKLIST.md` in project root |
| Deeper analysis | Complete | Findings A–D above, cross-referenced to source and SRS |
| Project copy/update | Complete | `PROJECT_ANALYSIS_CHECKLIST.md` in project root, updated with user-approved encryption contract and implemented fixes |
| Baseline-aligned fixes | Complete | Auth, seed encryption/enrollment, MFA challenge handling, and report access/intake guards implemented; next item investigated and paused at baseline contract gate |
| Tests/builds | Complete | API: 139 tests and build pass; web production build pass; diff, migration-script syntax, and ignore checks pass |

---

## Pair-Programmer Review Notes (2026-12-04)

An independent pair-programmer audit of the completed checklist work verified the TOTP AES-256-GCM envelope, fail-closed auth behavior, login MFA challenge handling, `GET /api/reports/:id` scoping, and `.gitignore` hygiene, and identified **3 defects** that were fixed prior to commit plus **open items** handed off for the next pass.

### Issues Found & Fixed Before Commit

1. **Critical Runtime Crash — Non-Existent Prisma Fields in `ReportsService.submitReport`:**
   - **Finding:** `apps/api/src/reports/reports.service.ts` selected `organization: { select: { id: true, displayName: true, slug: true, isActive: true } }` and checked `!program.organization?.isActive`. In `apps/api/prisma/schema.prisma`, `model Organization` has `name` (not `displayName`) and `onboardingCompletedAt` (no `isActive` column). `dist/reports/reports.service.d.ts` emitted `isActive: never; displayName: never;`. Unit tests passed only because `mockPrisma.program.findFirst` returned fake fields; live PostgreSQL calls would throw `PrismaClientValidationError`.
   - **Fix:** Updated `apps/api/src/reports/reports.service.ts` to select real schema fields `{ id: true, name: true, slug: true, onboardingCompletedAt: true }`, reject programs whose organization has `onboardingCompletedAt === null` (not yet activated), and return `{ id, name, slug }`. Updated `apps/api/src/reports/reports.service.spec.ts` fixtures and assertions to match real schema fields.

2. **TypeScript Compilation Failure (`TS6059`) in `apps/api`:**
   - **Finding:** `apps/api/src/auth/login-response.spec.ts` and `apps/api/src/auth/totp-secret.spec.ts` imported `../../../web/src/lib/...`, violating `apps/api/tsconfig.json`'s `rootDir: "."`. `npm run build` passed only because `tsconfig.build.json` excludes `**/*spec.ts`, while `tsc -p apps/api/tsconfig.json --noEmit` exited with code 2.
   - **Fix:** Relocated both specs beside their source modules as `apps/web/src/lib/auth-login.spec.ts` and `apps/web/src/lib/totp-secret.spec.ts`, added `../web/src/lib/**/*.spec.ts` to `apps/api/vitest.config.ts`, excluded `**/*.spec.ts` in `apps/web/tsconfig.json`, and removed the misplaced copies from `apps/api/src/auth/`. Both `tsc --noEmit` (API & Web) and Vitest (15/15 files, 139/139 tests) now pass cleanly.

3. **Onboarding Step-2 TOTP Secret Initialization Edge Case:**
   - **Finding:** In `apps/web/src/app/onboarding/page.tsx`, `mfaSecret` started as `""` and was only generated inside `handleSaveStep1()`. Navigating directly to `/onboarding?step=2` or clicking Step 2 in the timeline stepper left `mfaSecret` empty (blank QR code), and revisiting Step 1 unconditionally regenerated/rotated an already-scanned secret.
   - **Fix:** Added a `useEffect` in `apps/web/src/app/onboarding/page.tsx` to initialize `mfaSecret` with `generateTotpSecret()` whenever `activeStep === 2 && !mfaSecret && !mfaVerified`, and guarded `handleSaveStep1()` so it does not overwrite an active secret.

### Open Handoff Notes for Next Agent Pass (Tracked in `BYPASS_LEDGER.md`)

All deferred security controls and known gaps are now explicitly tracked in `BYPASS_LEDGER.md` (zero silent bypasses):

1. **`BYP-001` (`AUTH` — Critical, Missed by Initial Checklist):** `apps/api/src/app.controller.ts` lines 23–105 expose workspace endpoints (`GET/POST /api/v1/programs`, `GET/DELETE /api/v1/defenders`, `GET/POST /api/v1/reports`, `PATCH /api/v1/reports/:id/cvss`, `PATCH /api/v1/reports/:id/assign`, `GET/POST /api/v1/reports/:id/discussions`, `GET/POST /api/v1/reports/:id/remediation`, `POST /api/v1/reports/:id/retest`, `GET/POST /api/v1/organizations/:id/github`) with **no `SessionAuthGuard`** (and no global `APP_GUARD`), trusting caller-supplied `orgId`/`orgSlug` query/body params. **Next action:** Lock all non-public `/api/v1/*` routes behind `SessionAuthGuard` + membership validation and derive tenant scope from the verified session.
2. **`BYP-002` (`SECURITY` — High):** The approved TOTP attempt rate limit and atomic `last_totp_counter` replay protection are implemented in code; disposable-PostgreSQL migration and concurrency verification remain pending (see the BYP-002 implementation entry below).
3. **`BYP-003` (`SECURITY` — High):** `POST /api/reports/submit` still lacks full SRS guest intake protocol (Cloudflare Turnstile, `SubmissionSession`, conflict-of-interest check, and OpenPGP v6 recipient verification).
4. **`BYP-004` (`FEATURE_STUB` — Medium):** `AuthService.verifyDomain()` (`apps/api/src/auth/auth.service.ts` lines 704–743) marks `domainVerified: true` without executing a real DNS TXT record lookup.
5. **`BYP-005` (`FEATURE_STUB` — Medium):** Onboarding Step 2 -> Step 7 TOTP code expiry: if an owner takes > 90 seconds across Steps 3–6, the Step-2 `mfaCode` posted to `/api/auth/complete-onboarding` at Step 7 will expire outside the ±30s TOTP window. **Recommended fix:** Add a dedicated Step-2 server enrollment endpoint (`POST /api/auth/enroll-totp`) or require a fresh 6-digit code confirmation at Step 7 once approved in the API contract.
6. **File-Size Ceiling Hygiene:** `apps/web/src/app/onboarding/page.tsx` (~2,026 lines) and `apps/web/src/app/workspace/page.tsx` (1,050 lines) exceed the 1,000-line file ceiling and should be decomposed into cohesive step/section components in a dedicated refactor pass.
7. **Commit Scope Note:** This commit intentionally stages the verified report boundary fixes, web auth/onboarding fixes, relocated web unit tests (`TS6059` fix), `.gitignore`, `BYPASS_LEDGER.md`, and `PROJECT_ANALYSIS_CHECKLIST.md`. Both the active in-flight `FR-1.3d` auth/TOTP/migration changes (`apps/api/src/auth/*`, `apps/api/prisma/*`, `apps/api/scripts/*`, `requirements/SRS.md`) and pre-existing workspace UI edits were left unstaged to avoid partial-commit collisions.

| Next item: MFA rate limits/replay | Implemented; DB pending | API suite: 16 files / 141 tests pass; API build and Prisma schema validation pass; migration added but not applied |

## BYP-001 authorization pass — 2026-12-04

- Added session and tenant-scope guards to `AppController` and `EmailController`; explicitly retained public access only for `/`, `/v1/public/programs*`, `.well-known/security.txt`, and program `security.txt`.
- The tenant guard resolves report/defender organization ownership, requires an `ACTIVE` membership for the selected organization, and checks owner/admin role for program creation, defender revocation, GitHub configuration writes, invitations, and outbox reads.
- `AppService` now scopes report resolution, tenant lists, defender revocation, and GitHub access to the authorized organization. Invitation and outbox service methods independently check active admin membership and filter records by organization.
- Updated workspace API fetches to send cookies and `x-organization-id` when caller context provides it.
- Regression evidence: existing SessionAuthGuard tests cover missing/invalid session (401); TenantScopeGuard tests cover cross-tenant and insufficient role (403); EmailService tests cover admin requirement and outbox tenant filter.
- Verification after these changes: API tests 17 files / 146 tests passed; API and web TypeScript checks passed; API and web production builds passed; `git diff --check` passed.
- FR-1.3d in-flight auth/migration files were not edited in this pass.

### Pair-Programmer Audit Notes on BYP-001 (Fixed Before Commit)

1. **`TenantScopeGuard` global `/api` prefix mismatch (`apps/api/src/tenant-scope.guard.ts`):** `main.ts` configures `app.setGlobalPrefix('api')`, so `req.route.path` resolves to `/api/v1/programs`, `/api/v1/invitations/send`, and `/api/v1/invitations/outbox` at runtime. Exact equality checks against `/v1/...` evaluated to `false` in the guard. Fixed by normalizing a leading `/api` prefix before matching `adminOnly` routes and added a regression test in `apps/api/src/tenant-scope.guard.spec.ts`.
2. **Dropped `Content-Type: application/json` in `postServerDiscussion` (`apps/web/src/components/workspace/storage.ts`):** Adding `credentials: "include"` inadvertently removed the JSON `Content-Type` header on `POST /api/v1/reports/:id/discussions`. Restored `headers: { "Content-Type": "application/json" }`.
3. **Fail-closed `userId` & cross-tenant assignee guards (`email.service.ts` & `app.service.ts`):**
   - `EmailService.getOutboxMessages` now rejects missing `userId` before querying Prisma (preventing Prisma from omitting an `undefined` filter).
   - `AppService.assignDefender` now verifies the target defender holds an `ACTIVE` membership in the report's organization and rethrows `ForbiddenException` / `NotFoundException` instead of swallowing them.

### Next Handoff Priority for Peer Agent (`BYP-002` / `FR-1.3d`)

The three code-level findings below are fixed. `BYP-002` remains open in the ledger until the additive migration and database-backed behavior are verified against a disposable PostgreSQL database.
1. Added regression coverage for account/IP HTTP 429 thresholds, database-derived remaining `retryAfterSeconds`, the controller's `Retry-After` header, and rejection when the atomic TOTP counter compare-and-set affects zero rows.
2. Replaced the limiter's separate UPSERT and SELECT with one `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` statement. The returned retry interval is calculated from the stored fixed-window start and PostgreSQL `now()`.
3. Rate-limit buckets are incremented only after failed credentials. A valid password MFA challenge does not consume an attempt; invalid TOTP and replay do. Successful authentication clears only that account's bucket, preserving the shared IP bucket across accounts.

## BYP-002 implementation hardening — 2026-12-05

- Closed the three code-level review gaps recorded above. The limiter now atomically increments and returns its count/window retry time; the controller maps `retryAfterSeconds` to the HTTP `Retry-After` header.
- Failed password, unknown-account, invalid TOTP, and replay attempts consume account and IP buckets. The password-only MFA challenge does not. A successful login clears the account bucket only, so another account's successful login cannot reset the shared IP ceiling.
- Added tests for both threshold boundaries, HTTP 429 and retry seconds, controller header output, replay compare-and-set rejection, and MFA challenge accounting.
- Verification: targeted auth service tests passed (39/39); final full API suite passed (17 files / 151 tests); API TypeScript check, Nest build, and `git diff --check` exited 0. Database-backed concurrency tests remain pending; migration was not applied.
- `BYP-002` remains `OPEN` pending migration application and disposable-PostgreSQL integration checks. No production database was touched.
