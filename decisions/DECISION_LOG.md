# Decision Log — BugBountyTrack

**Project**: BugBountyTrack — Vulnerability Disclosure Platform with Remediation Tracking  
**Classification**: Fifth-Semester Project Proposal (Evaluated Prototype) & Commercial Launch Baseline  
**Current Phase**: SDLC Phase 2/3 Transition — SRS Revision 2.8 (`5f46e62`) Frozen as Implementation Baseline (`PENDING_LIVE_INTERVIEWS` tracked)  
**Last Updated**: 2026-12-29  
**Governing Standard**: IEEE Std 830-1998 / ISO/IEC/IEEE 29148:2018 & Architecture Decision Record (ADR) Governance

---

## State Taxonomy
- **`[CONFIRMED]`**: Formally verified and approved by Taha Asadullah.
- **`[PROPOSED]`**: Under engineering evaluation, pending final confirmation.
- **`[ASSUMPTION]`**: Working premise assumed true until empirical evidence or user input alters it.
- **`[OPEN QUESTION]`**: High-impact branch point requiring explicit decision before proceeding.
- **`[DEFERRED]`**: Valid concept explicitly postponed to post-semester or downstream release.

---

## 1. Confirmed Decisions (`[CONFIRMED]`)
- **DEC-001**: Project target is a university Fifth-Semester Project under the Application Security sub-field with an approximate 16-week execution window, delivering an **evaluated prototype**.
- **DEC-002**: Technical stack baseline: Next.js 14+ (App Router, TypeScript), Node.js 22 LTS, Neon PostgreSQL 16 (Prisma ORM), OpenPGP.js (client-side cryptography), Cloudflare R2, and Tailwind CSS.
- **DEC-003**: Elimination of hype: No automated AI/LLM triage and no live exploit/PoC automated scanners.
- **DEC-004**: Engineering methodology adheres to continuous requirement validation and test-driven design ("Build with me" interactive paired execution).
- **DEC-005**: All project artifacts must reside in `projects/BugBountyTrack/` conforming to `projects/PROJECT_SCHEMA.md`.
- **DEC-006**: **Core Objective**: Focus on structured vulnerability reporting connected to verifiable fix references, retest evidence, and accountable closure.
- **DEC-007**: **State Machine Verification Scope**: The remediation state machine is an **integration-tested finite state machine** enforced at the application and database level; it is not claimed to be mathematically formally verified.
- **DEC-008**: **VCS Linkage Scope**: Checking a Git commit SHA confirms commit existence via API; branch inclusion is verified via GitHub compare API; it does **not** prove runtime fix efficacy or deployment.
- **DEC-009**: **Exploratory Evaluation**: Project evaluation is an exploratory peer study (3–5 peers with 2 containerized reference apps like OWASP Juice Shop), providing empirical qualitative/quantitative data rather than claims of industry-wide proof.
- **DEC-010**: **Document Governance**: Proposal is a working draft until approved by the university department.
- **DEC-011**: **Tenancy Architecture**: Multi-tenant SaaS architecture where multiple organizations host isolated programs on one shared platform instance.
- **DEC-012**: **Mandatory PGP Constraint & Library**: PGP encryption is a strict project requirement implemented using the maintained `openpgp.js` library.
- **DEC-013**: **Program-Scoped Multi-Defender Key Management & Recipient Boundary**:
  - Program directory and public policy pages are discoverable.
  - Submissions support both frictionless account-less guest intake (DEC-020) and registered researcher accounts.
  - Report decryption access is bounded to the submitting researcher/ephemeral key, the offline organization recovery key, and active defenders explicitly assigned to that specific program (up to 10 authorized defenders).
  - Key concurrency is governed by an integer `recipient_set_version`; submissions and replies targeting stale versions are rejected with `409 Conflict`.
- **DEC-014**: **Evidence Preservation & Safe Rendering**: Original vulnerability descriptions, PoC text, and sensitive remediation notes are preserved unmodified. Safe rendering (AST-level HTML escaping, strict markdown parsing, code-block containment) is enforced on the client after decryption.
- **DEC-015**: **Remediation & Retest Verification Rules**:
  - Fix declaration is strictly decoupled from retest verification.
  - Remediation evidence supports both code commits (validated via GitHub API) and non-code fixes (e.g., infrastructure config, WAF rules, DNS updates).
  - Internal verification must be performed by an authorized user with access to the evidence; the audit record explicitly tracks whether the verifier also implemented the fix.
  - Required verification audit fields: Tested version/environment, retest steps, outcome, evidence reference, verifier identity, organizational relationship, implementer flag, and timestamp.
  - Distinct terminal states: `VERIFIED_RESEARCHER`, `VERIFIED_INTERNAL`, `CLOSED_UNVERIFIED_TIMEOUT`, `RISK_ACCEPTED`, `REJECTED_SPAM`, `REJECTED_INVALID`, `DUPLICATE`, `WITHDRAWN`, and `CLOSED_INCOMPLETE`.
  - Closing under `CLOSED_UNVERIFIED_TIMEOUT` requires an **explicit authorized user action and recorded rationale**; expiration of a grace period alone never triggers automated closure or indicates successful verification.
  - Reopening is supported with a mandatory recorded reason, returning status to `TRIAGING`.
- **DEC-016**: **Assistance vs. Security Boundary**: Client-side completeness checks are advisory user assistance, not trusted server-enforced security validation.
- **DEC-017**: **Key Management Boundaries & Failure Modes**:
  - Losing one recipient's private key removes that recipient's access to historical messages; other recipients possessing their own private keys retain decryption capability.
  - Key rotation applies to new replies in existing threads as well as new reports. Messages record recipient key fingerprints.
  - Attachments use direct presigned uploads to Cloudflare R2 with client-side OpenPGP multi-recipient encryption.
  - Trust assumption: The client browser and platform-delivered JavaScript code are assumed trusted.
- **DEC-018 (ADR-007)**: **Private Programs & Tokenized Invitation Lifecycle**:
  - Organizations can set program visibility to `PUBLIC` or `INVITE_ONLY`.
  - Invitations are stored exclusively as SHA-256 `token_hash` values, expire after 72 hours, are single-use, and validate against target recipient email addresses.
  - Commercial launch feature.
- **DEC-019 (ADR-008)**: **Audited Historical Session Key Re-Wrapping**:
  - Newly assigned program defenders do not possess historical keys and cannot decrypt reports filed prior to their assignment.
  - Historical access is granted via client-side re-wrapping of the symmetric session key (`K_S`) by an existing authorized defender using standard OpenPGP PKESK packets (`grant-defender-access` for `CLASS_B_AND_C`; `rewrap-researcher-key` for `CLASS_B_ONLY`, verified against `seipdv2_body_sha256`). Every re-wrap emits an immutable audit event.
- **DEC-020 (ADR-009)**: **Account-Less (Guest) Vulnerability Submission**:
  - Researchers do not need to register an account, set a password, or configure TOTP to submit findings.
  - The client browser generates an ephemeral Curve25519 keypair in memory.
  - Submissions are encrypted to program defenders, the offline organization recovery key, and the ephemeral report key.
  - The server encrypts `{ report_id, guest_actor_id, access_token }` to `guest_public_key` (`encrypted_guest_credentials_armored`) and issues a client-side URI fragment tracking link (`/report/track/BBT-RPT-XXXX#token=<access_token>`), allowing anonymous dialogue and retest verification without persisting raw tokens in database caches or logs.
  - Registered researchers can optionally claim past report tokens to build their portfolio.
  - Supersedes `DEF-005`.
- **DEC-021 (ADR-010)**: **Offline Organization Master Recovery Key**:
  - During onboarding, an Organization Master Recovery Keypair (`K_rec_pub`, `K_rec_priv`) is generated in the browser.
  - `K_rec_pub` is saved on the server and added as a mandatory PKESK recipient on every report.
  - `K_rec_priv` is exported offline as an emergency recovery kit. Organization activation is gated on a mandatory browser test decryption challenge.
- **DEC-022 (ADR-011)**: **Merchant of Record (Lemon Squeezy) Billing Architecture**:
  - Replaces direct Stripe integration. Lemon Squeezy serves as Merchant of Record, handling global sales tax, VAT, and direct bank payouts to Pakistani founders.
  - Commercial pricing structure: **Single Paid Plan ($49/mo Team)** + **Free Open-Source Community Tier ($0/mo)**.
  - Pro tier ($149/mo), custom PDF branding, and SAML SSO deferred to v1.1.
- **DEC-023 (ADR-012)**: **Direct-to-R2 Presigned Upload Architecture & Claim-Lease Cleanup**:
  - Bypasses Vercel 4.5 MB serverless function payload limit.
  - Browser requests presigned S3/R2 direct `PUT` URL from `/api/uploads/presign` after validating storage quota.
  - Automated cron job cleans up orphaned unconfirmed uploads using 3-phase claim-lease recovery (`claim_id`, `claim_expires_at`, sequential per-batch Phase 1 -> Phase 2 -> Phase 3 finalization, and enforceable DB timeouts).
- **DEC-024 (ADR-013)**: **Cryptographic Primitives Pinning & Dual Hash-Chained Audit Ledger**:
  - Standardizes on RFC 9580 Version 6 Ed25519 / X25519 Curve25519 keys with 64-character SHA-256 fingerprints; drops legacy RSA-4096 and v4 keys to eliminate in-browser keygen freezes and target sub-50ms bare keygen.
  - Uses OpenPGP native Argon2id S2K (`t=3, m=65536, p=4`) for browser key storage protection.
  - Audit log table maintains dual tamper-evident SHA-256 hash chains (`prev_tenant_row_hash` -> `row_hash` and `prev_report_chain_hash` -> `report_chain_hash`) over `event_digest`, supporting Redacted Closure Evidence Exports (`bbt-closure-export-v1`, `closure_report_seq_no = M` <= `total_report_events = K`).
- **DEC-025 (ADR-014)**: **Versioned JSON Guest Recovery Package & Durable Guest Identity**:
  - Standardizes guest recovery exclusively on a single versioned `.bbt-recovery.json` bundle protected with client-side Argon2id S2K (`openpgp-symenc-seipdv2`); defers 24-word mnemonic seeds to eliminate server-side lookup or seed-derivation coupling.
  - Tracking URL contains only `#token=<access_token>` in hash fragment; address bar is immediately scrubbed via `window.history.replaceState`.
  - Establishes a durable, report-scoped `guest_actor_id` (UUIDv4) decoupled from mutable bearer token hashes.
  - Enforces strict program-level authorization boundaries and atomic membership updates via `PROGRAM_DEFENDER`.
- **DEC-026 (Baseline Freeze)**: **SRS Revision 2.8 (`5f46e62`) Frozen as Implementation Baseline**:
  - Freezes `requirements/SRS.md` (`Revision 2.8`, commit `5f46e62`) as the authoritative engineering baseline and closes specification-level editing unless contradicted by empirical test or interview findings.
  - Enforces client-owned outer transactions with nested PL/pgSQL `BEGIN ... EXCEPTION WHEN SQLSTATE 'P0001'` subtransaction deadline pausing (`bbt_core.fn_process_researcher_response_or_pause`) under held `organizations -> reports FOR UPDATE` locks, universal 6-table canonical lock ordering (`1. cluster_storage_state -> 2. organizations -> 3. programs -> 4. user_memberships/program_defenders -> 5. reports/report_recipients -> 6. organization_audit_heads`), and sequential per-batch R2 cleanup finalization with `lock_timeout = '250ms'` and `statement_timeout = '800ms'`.
  - Tracks live stakeholder interviews explicitly as `PENDING_LIVE_INTERVIEWS` (`0` of `4` completed in `requirements/DISCOVERY_INTERVIEW_LOG.md`) and advances the project to **Stage 2: Working End-to-End Implementation & Executable Verification**.

- **DEC-027 (ADR-015)**: **As-Built Stack: Next.js Web App + Separate NestJS API** *(confirmed by Taha Asadullah, 2026-12-20; amends DEC-002)*:
  - **What changed**: DEC-002 named a single Next.js 14 app serving both UI and API routes, styled with Tailwind CSS, on Prisma 5. The implemented system is two applications in one npm-workspaces monorepo:
    - `apps/web`: Next.js 16.4 (App Router), React 19.3, **Mantine 9.8** (replaces Tailwind CSS), OpenPGP.js 6.3. It forwards `/api/*` to the API through a Next.js rewrite (`API_URL`, default `http://127.0.0.1:3001`).
    - `apps/api`: **NestJS 12** on Node.js 22 LTS, **Prisma 6.19** against PostgreSQL 16, `@nestjs/throttler` 6.7, argon2, nodemailer, OpenPGP.js 6.3.
  - **Unchanged from DEC-002**: Node.js 22 LTS, PostgreSQL 16 with `FORCE ROW LEVEL SECURITY`, client-side OpenPGP.js v6 cryptography, TypeScript throughout.
  - **Why**: The workload needs guards, dependency injection, request validation pipes and long transactional services (canonical lock order, audit append in the same transaction). A dedicated NestJS service keeps that boundary explicit and testable, and leaves the web app as a pure client of a versioned `/api/v1` contract. Mantine provides accessible form and overlay components out of the box. The frozen SRS (DEC-026) specifies behaviour, not frameworks, so the functional and security requirements are unaffected.
  - **Consequences**:
    - The session cookie is currently named `caulvyn_session` (HttpOnly, SameSite=Lax, Secure in production). The SRS names `__Host-bbt-session`; the rename is deliberately deferred (it would sign out every session) and is tracked as a known deviation.
    - Hosting is not finalized: CI builds a Docker image (`deploy.yml`, GHCR), Neon and Cloudflare R2 are still the intended managed services, and all database verification so far runs on a disposable local PostgreSQL 16 (`apps/api/test/live-pg/run-live-pg.sh`).
    - CI currently skips the test step (`deploy.yml`: "Skip tests (no tests configured)") although 329 API and 43 web tests exist locally; wiring them into CI is open work.
    - `architecture/HIGH_LEVEL_ARCHITECTURE.md` Revision 1.3 and `requirements/WBS.md` statuses are updated to this as-built state.
- **DEC-028 (ADR-016)**: **Lifecycle Scheduler Closes Overdue Reports in the API, Not in SQL** *(confirmed by Taha Asadullah, 2026-12-20; amends SRS FR-5.4 Phase 1 and Section 2.6)*:
  - **Conflict**: FR-5.4 has `fn_cron_evaluate_overdue_deadlines` transition overdue reports itself. Every report state change must commit with its audit row in the same transaction (FR-8.5), and each audit row carries an Ed25519 checkpoint signature from a key that exists only in the API process (`AUDIT_CHECKPOINT_*`). SQL cannot produce that signature, so a database-side transition would either skip the audit row or write it later and non-atomically.
  - **Decision**: Phase 1 keeps the advisory lock (`889001`), the bounded session/nonce purges and the reservation claim-lease exactly as specified, but only **lists** overdue reports (`deadlines: [{report_id, organization_id}]`, at most 50, plus `has_more_deadline_backlog`). The API then runs one transaction per organization that locks `organizations -> reports (ORDER BY id)`, re-checks each condition under the lock and applies the change together with its signed audit row and outbox entry. Phase 2 and Phase 3 are unchanged.
  - **Also decided in this slice**:
    - SLA breach alerts fire once per target: new columns `reports.sla_triage_alerted_at` / `sla_remediation_alerted_at`. `sla_triage_due` is set at submission and `sla_remediation_due` at first acceptance from the FR-5.4 targets; a report without a usable CVSS score uses the Low band (longest window). That fallback is an assumption for Taha to confirm.
    - The human-triggered `POST /api/v1/sla/run-sweeps` route is removed: Table 2.2 permits deadline evaluation to the cron only.
    - The cron route is exempt from the PostgreSQL-backed throttler, because Section 2.6 requires the HMAC check before any database work.
  - **Consequences**: A tenant transaction that fails (lock timeout, crash) leaves its reports untouched and they are listed again on the next run; `has_more_deadline_backlog` stays true so the workflow chains a follow-up. Deadline work adds per-tenant transactions inside the 8-second batch window; the 11 s R2 cutoff and 4 s Phase 3 headroom are unchanged.

- **DEC-029 [CONFIRMED-PENDING-AUDIT] SRS closure slice (worktree #25, 2026-12-21): mechanisms and recorded deviations**
  - **Context**: Report 09 (2026-12-20) listed open items for the core loop, quotas, CSP, sanitizer, scheduling and traceability. These choices were made while closing them; each still needs cross-CLI audit and Taha's approval.
  - **CSP (NFR-05)**: per-request nonce CSP from `apps/web/src/proxy.ts` (`lib/csp.ts` builds the SRS policy). A nonce requires dynamic rendering, so `cacheComponents` / partial prefetching are switched off. Trade-off: no static page cache.
  - **Route contract**: the browser calls `/api/v1/reports/:id` and `PATCH /api/v1/reports/:id/state`; the API previously served only `/api/reports/...`, so every workspace transition returned 404. `reports-v1.controller.ts` adds the v1 routes with the same guards.
  - **Quotas (FR-8.4 / NFR-06)**: DB usage is metered in PostgreSQL by an AFTER-row trigger (`fn_enforce_tenant_db_quota`), with an intake bucket (95% new-intake cap, 100% intake cap) and a security-reserve bucket (Priority-0 only above quota minus 300 KiB, read-only lock at quota). R2 usage is charged at upload reservation (cluster ceiling, then tenant quota). Errors are prefixed `BBT_QUOTA:` and mapped to 413/507/503.
  - **Capacity pause (deviation in mechanism, not behaviour)**: `fn_process_researcher_response_or_pause` is implemented in Node as a SAVEPOINT around the researcher write; on a quota refusal it rolls back to the savepoint and sets the pause columns under the `CAPACITY_DEADLINE_PAUSE` exemption. Resumption is `fn_cron_resume_capacity_pauses` in the hourly cron.
  - **Outbox delivery**: the hourly cron delivers pending notification outbox rows per tenant after the deadline batches; the manual dispatch route stays role-gated.
  - **Remediation lifecycle (FR-6.1)**: remediation writes are state-bound and audited (`REMEDIATION_PROPOSED/UPDATED/DEPLOYED`). VERIFIED/FAILED come only from retest closures and SUPERSEDED only from a new proposal or cancellation. The server stamps `deployed_at`; the browser no longer submits a timestamp.
  - **Removed, not in the SRS**: OAuth buttons (no OAuth routes exist); invented bounty amounts, environment/version placeholders and a fixed activity feed in the workspace. The activity tab reads the report's audit events (`GET /api/v1/audit/events?reportId=`).
  - **Re-wrap (FR-3.8)**: re-wrap must replace every ciphertext the report holds (including rejection reason, risk rationale and retest evidence notes) or nothing is written.
  - **Closed since (2026-12-29)**: re-wrapping has a screen in Settings, the manual pause route was removed (DEC-030), the researcher discussion path uses the pause wrapper, and `disk_full` is mapped (DEC-051). The Low band assumption is still open.
  - **Open at the time, not decided here**: the browser flow that performs a re-wrap after offboarding (the endpoint and helper exist; no UI calls them), the manual `POST v1/reports/:id/capacity-pause` toggle, the hunter discussion path outside the pause wrapper, physical `disk_full` (53100) mapping, and the "no CVSS uses Low band" assumption from DEC-028.

- **DEC-030 [CONFIRMED-PENDING-AUDIT] UI closure slice (worktree #26, 2026-12-21): route and data changes**
  - **Context**: Handoff #122 and the gap list after report 09: lifecycle UI, settings, password reset, researcher accounts, security gaps, notifications. Each item still needs cross-CLI audit and Taha's approval.
  - **Lifecycle (FR-5.5a / FR-7.6)**: duplicate marking and CVSS rescoring go only through the audited routes (`PATCH v1/reports/:id/state`, `POST v1/reports/:id/cvss`); `POST v1/reports/:id/duplicate` and `PATCH v1/reports/:id/cvss` were removed. Mandatory reopen/timeout/risk justifications are stored in the append-only `report_transition_justifications` table (runtime may only replace the ciphertext column, for re-wraps).
  - **Programs (FR-2.4)**: structured in/out-of-scope arrays and a public directory function; invented public counts removed.
  - **Removed**: `DELETE v1/defenders/:id` (offboarding is the step-up offboard route) and the manual capacity-pause toggle (pauses are quota-driven, DEC-029).
  - **Recipient versions (FR-3.8b)**: intake records the recipient set version it was encrypted for, and a complete re-wrap sets it to the program's current version, so the pending list is accurate.
- **DEC-031 [CONFIRMED-PENDING-AUDIT] Key revocation keeps the program assignment (FR-3.8a)**
  - Revoking a key removes its report bindings in every organization, bumps each defended program's `recipient_set_version` and audits `USER_KEY_REVOKED`, but leaves `PROGRAM_DEFENDER` active: that row binds a person, not a key. The defender regains access to new reports by registering a new key; old reports need a re-wrap by someone who can still read them.
- **DEC-032 [CONFIRMED-PENDING-AUDIT] Registered researcher key at intake (FR-3.3a, UC-01 Branch A)**
  - The server resolves the signed-in researcher's newest active key itself (never from the request), requires it as a recipient of title and payload after the conflict-of-interest check, and stores it in `reports.guest_public_key` (the report's researcher key column used by every Class B write) plus `reports.submitter_key_id`. Deviation: the column name says "guest"; renaming is a contract migration left for later. If the researcher later replaces the key, Class B writes still use the snapshot until the FR-3.8b Path 2 re-wrap exists.
- **DEC-033 [CONFIRMED-PENDING-AUDIT] Slack-compatible team notifications (BR-5.3)**
  - Source is the BRD (BR-5.3, Team plan); the frozen SRS has no requirement, so scope is the narrowest safe version: owner-only with TOTP step-up, only `https://hooks.slack.com/services/...` URLs (no SSRF to other hosts), stored as an AES-256-GCM envelope with its own AAD, one outbox row per event (new report, status change, deadline breach or timeout), Class A text only, redirects refused, 5 s timeout. Generic webhooks, other providers and per-event toggles are not built.
- **DEC-034 [CONFIRMED-PENDING-AUDIT] Pick a fix from recent commits (SRS FR-6.2c, 2026-12-22)**
  - Taha approved adding the list to the SRS. Listing commits is a convenience: the selected SHA still goes through FR-6.2a and FR-6.2b. Results are not stored or logged because private commit messages can be sensitive. Implemented on `ww/claude/studio-v7-ui`. Taha confirmed 30 per page on 2026-12-22.
- **DEC-035 [CONFIRMED-PENDING-AUDIT] In-app notification inbox with archive and delete (SRS FR-5.6, 2026-12-22)**
  - Taha approved adding archive and delete to the SRS. State is per user and never touches reports, the audit ledger or the outbox. The 24-hour purge delay is a proposed value. It needs a new tenant table and an FR-5.4 purge target; `notification_outbox` is email/Slack delivery and must not be reused as the inbox. Implemented on `ww/claude/studio-v7-ui`. Taha confirmed 24 hours on 2026-12-22.
- **DEC-036 [CONFIRMED-PENDING-AUDIT] Recovery codes and two-step sign-in for everyone (FR-1.3c, FR-3.8a, 2026-12-22)**
  - Any account can enrol an authenticator, because revoking a lost key needs a fresh code. Enrolment gives ten one-time recovery codes, stored hashed. A code can sign in once or authorise moving the authenticator to a new phone.
- **DEC-037 [CONFIRMED-PENDING-AUDIT] Researchers act on their own report (FR-1.2b, FR-5.2, FR-7.2, 2026-12-22)**
  - Researchers use separate `v1/hunter/reports/:id` routes that check they submitted the report. The tenant guard for team routes was not loosened. Colleagues stay unnamed to the researcher.
- **DEC-038 [CONFIRMED-PENDING-AUDIT] Stored report numbers (2026-12-22)**
  - A database trigger gives each report a number per workspace, unique by constraint. Existing reports are numbered by the migration. Before, numbers were derived on read and could repeat.
- **DEC-039 [CONFIRMED-PENDING-AUDIT] A program always keeps one reader (FR-3.7, 2026-12-22)**
  - Removing the last active defender is refused with `409`, because new reports would have no team recipient. Limit: it does not check that the remaining defender has an active key, since a key can be revoked and replaced (DEC-031). The creator of a program becomes its first lead triager.
- **DEC-040 [CONFIRMED-PENDING-AUDIT] Live updates by server-sent events (2026-12-22)**
  - `GET /api/v1/live` sends only a hint that something changed, never report content. Pages then load the data through the normal routes with normal checks, and also refresh every 60 seconds.
- **DEC-041 [CONFIRMED-PENDING-AUDIT] An unlocked key locks itself after 15 minutes without use (FR-3.6, 2026-12-22)**
  - Confirmed by Taha. Pointer, keyboard, wheel and touch count as use; background refreshes do not. The time is compared with the clock, so waking a laptop after 15 minutes locks at once. Opened text is dropped. A message that is still being written stays.
- **DEC-042 [CONFIRMED-PENDING-AUDIT] Researchers without a name are shown as "Researcher" (2026-12-22)**
  - Confirmed by Taha. The team no longer sees their email address, or the part before the @, in the queue, the report or the conversation. The address is no longer loaded for the report list.
- **DEC-043 [CONFIRMED-PENDING-AUDIT] The web app is named Tracewren and uses the navy design in `apps/web/DESIGN.md` (2026-12-22)**
  - From Taha's design brief. It replaces the visible name BugBountyTracker (2026-12-20) and the frost teal palette. The amber proposal of 2026-12-22 is dropped.
  - Light is the default theme. Colours exist only as tokens. Conversation with the researcher and team notes never share a view.
  - Unchanged: API, database, sign-in and encryption, plus technical names that contain the old name (cookies, storage keys, key-file names, OpenPGP user IDs, GitHub User-Agent). Emails sent by the API still carry the old name.

- **DEC-044 [CONFIRMED-PENDING-AUDIT] Hosting on Vercel as two services, database on Neon (2026-12-25)**
  `vercel.json` deploys `web` (Next.js) and `api` (NestJS) in one project, region `sin1`. `web` reaches `api` over a private binding (`API_URL`, set by Vercel). The API signs in to Neon as `bbt_runtime_login` (no BYPASSRLS); the owner login is used only for migrations. `NODE_OPTIONS=--experimental-require-module` is required, because `@nestjs/throttler` is CommonJS and NestJS 12 is ESM. `main.ts` must not `await bootstrap()`: on Vercel that hangs every request. Open: the hourly lifecycle job (DEC-028) has no trigger yet.
- **DEC-045 [CONFIRMED-PENDING-AUDIT] An opened key stays open between the workspace and Settings (2026-12-25)**
    - `/workspace` and `/settings` are one client app (`WorkspaceApp`), so moving between them no longer loads a page. Taha approved keeping the key open there.
    - The key still closes after 15 minutes without use (DEC-041), on switching workspace, on signing out, and when the page is closed or reloaded. New: revoking the key that is open closes it at once, because the page load that used to do so is gone.
- **DEC-046 [PENDING-AUDIT] The server checks a commit with GitHub before it stores it (SRS FR-6.2, FR-6.4, 2026-12-26)**
    - Before this, only the browser form asked GitHub; `POST /reports/:id/remediation` stored any well-formed SHA. The route now asks GitHub itself, outside a transaction, and stores the branch head and signature result. Anything but a clear yes is refused with the FR-6.4 codes and the report stays where it was. A deployment of an already checked commit is not checked again.
    - Configuration fixes (FR-6.3) still cannot be checked by GitHub. The form and the Remediation tab now say so.
    - Known limit: any repository the person names is accepted, and its name is not stored with the fix. Closed by DEC-047.
- **DEC-047 [PENDING-AUDIT] Each program has one GitHub repository, from the account connected in Settings (SRS FR-6.2c, FR-6.4, 2026-12-26)**
    - Asked for by Taha. A program names its repository when it is created or edited. The server accepts it only if it belongs to the same GitHub owner as the repository in Settings and the saved token can read it. The program keeps the name GitHub returns and its release branch (`programs.github_repo`, `programs.github_branch`).
    - Listing, checking and linking a commit take the repository from the report's program and the token from Settings. A repository name or token in the request is refused (400). Listing and checking are for recipients of the report. The fix stores where it was checked (`remediation_records.repo_name`).
    - Without a GitHub connection a program can still be created, but only configurations can be linked. A program without its own repository (made at sign-up or before this) uses the one in Settings. If Settings moves to another owner, commits are refused until the program's repository is chosen again.
    - The website route `/api/github/verify-commit`, which accepted any repository and token, is removed. The repository is not shown on public program pages.
- **DEC-048 [PENDING-AUDIT] Files have areas, a configuration fix needs proof, and setup asks for GitHub (SRS FR-1.4, FR-3.5b, FR-6.3, 2026-12-26)**
    - Asked for by Taha. The fix form starts with commits only. "It was a configuration change" is a separate choice, and it needs 1 to 5 proof files. They stay with the report, bound to the attempt (`attachments.remediation_record_id`), and are never sealed to or listed for the researcher. Attempts linked before this have no proof and say so.
    - `attachments.area` is RESEARCHER, TEAM_SHARED, TEAM_ONLY or FIX_PROOF. It is fixed when the upload slot is reserved; a researcher cannot choose it. The researcher's lists use an allow-list, so an area added later stays hidden. Re-sealing keeps team files closed to the researcher, checked by the browser and the server. Null means an older file; those were always shared. The migration sorts older files by their audit event.
    - The server cannot read a proof file, so it proves only that one was attached, by whom and when, not what it shows.
    - A file is opened with a link made at that moment. Before, the link came with the list and stopped working after five minutes.
    - Setup has eight steps; the seventh connects GitHub and may be left for later. Unfinished setup, and a missing GitHub connection, are shown on workspace pages. Finishing or leaving setup opens the workspace it was for.
    - Exception: someone who reports to their own team with the same key can open team files, because that key is also a team key.
    - Corrected after audit #184 (CHANGES_REQUIRED on handoff #212):
        - F1: which keys are the team's comes from the database (active keys of the program's active defenders), on upload and on re-sealing. A re-seal that names any other key, or a key without its owner, is refused.
        - F2: the limit of 5 counts the files already bound to the attempt. When a commit or another configuration takes a configuration's place, its proof files are released: they stay with the report as team files.
        - F3: the sealed file name follows the same rule as the file key, and may not hide a recipient.
        - F4: a member who sent a report and holds no key on it, whatever their role, finds none of that report's entries in the workspace history and gets no live signal for a hidden file. Workspace-wide totals (entry numbers, entries checked, storage used) still move, without saying why.
    - Known limit: the other internal texts of a report (configuration, notes, justifications, internal messages) are never sent to the researcher, but the server does not check whose keys they are sealed to.
- **DEC-049 [PENDING-AUDIT] Company banner, standard safe harbor terms, and contributors on the program page (SRS FR-2.4, BR-2.4, FR-2.1, 2026-12-27)**
    - Asked for by Taha. An owner or administrator chooses a banner when creating or editing a program, with a fresh authenticator code. The first program, made during setup, gets one through Edit.
    - The browser redraws the picture (JPEG, PNG, WebP or AVIF, at least 1000 pixels wide) at 2000 by 1000 pixels at most, which leaves out camera data such as a location. The server takes JPEG or WebP up to 500 KB, decided by the bytes and not the stated type; SVG is refused. It is kept in `program_banners` (FORCE RLS) and served from our own address, so the content policy did not change.
    - Banners of invitation-only programs are read only by the team and admitted researchers. Setting and removing are in the audit log. Nobody checks what a picture shows.
    - `/safe-harbor` holds the standard terms: the disclose.io safe harbor text, word for word (CC0 1.0, commit 0a19d51 of disclose/dioterms). Until now programs without rules of their own said "Standard safe harbor terms applied." and no such text existed. The page now links it for them, including programs made before. A first version was adapted by an AI, which audit #192 blocked under the rule that AI must not write legal text (BYP-007). Taha chose the original text on 2026-12-27. A test compares the page with the unchanged file. It has not been reviewed by a lawyer.
    - The ranking counts the published thanks of one program. It is not points, levels or badges, so DEF-004 stays deferred. Only the chosen name is public, so equal names count as one person, and the ranking covers the 200 newest thanks the API returns. Pictures are made from the name; there is no upload for researchers yet.
- **DEC-050 [PENDING-AUDIT] Drafts of the Privacy Policy and Terms of Use (SRS FR-1.7, BYP-007, 2026-12-27)**
    - Taha asked for drafts on 2026-12-27, which is an exception to the rule that AI must not write legal text. It covers drafts only. The published text must still be approved by Taha or a lawyer.
    - The drafts are shown only while nothing is published, under a notice that they are not in effect, were written with the help of AI and were not checked by a lawyer. They live in the web app, not in `apps/api/legal`, so nobody is asked to accept them and no acceptance is stored.
    - The privacy draft says what the code does today, including what is missing: no automatic end date for data and no delete button. Each draft ends with what the owner still has to decide.
    - The footer links to both pages at all times. BYP-007 stays open until an approved text is published.

- **DEC-051 [PENDING-AUDIT] Unused routes are gone, and GitHub and storage failures answer as the SRS says (SRS FR-4.4, FR-6.2c, FR-6.4, FR-8.4, 2026-12-29)**
    - From an audit that Taha passed on. Removed, because nothing called them: the website routes `/api/github/*`, `GET /api/reports`, `GET /api/reports/:id` and `POST /api/cvss/bounty-estimate`. Reports are read through `/api/v1/reports`, which always checks the organization.
    - Rescoring is now `POST /api/v1/reports/:id/cvss`, as DEC-030 already said. The old address `/api/reports/:id/cvss` still works, with the same checks, for pages that are open during an update.
    - The commit list and the commit check share one set of errors: 503 `GITHUB_RATE_LIMIT_OR_OUTAGE` with `Retry-After`, 422 `GITHUB_AUTH_OR_PERMISSION_ERROR`, 422 `COMMIT_NOT_FOUND_OR_NOT_ANCESTOR`. The list used 429, 409 and 502 before. A limit or a refused token during the branch comparison is no longer reported as "not on the branch".
    - The wait is GitHub's own, or the reset time of a used-up limit, or 60 seconds. It is never more than an hour.
    - Choosing a program's repository keeps its own status codes, because FR-6.4 covers linking a fix.
    - A full database disk (SQLSTATE 53100) answers 503 `DATABASE_PHYSICAL_STORAGE_EXHAUSTED` and writes `PHYSICAL_DB_STORAGE_CRITICAL` to the log. Nothing forwards that line to a person yet.
- **DEC-052 [PENDING-AUDIT] The database refuses links into another organization (SRS FR-1.1, 2026-12-29)**
    - Taha chose to build the composite foreign keys, if they matter. They do: a test showed that the app's own database role could give a report the program of another organization, or mark it as a duplicate of another organization's report. Row-level security checks the row that is written, not the row it points to.
    - Migration `20261229000000_same_organization_links` replaces 14 keys, so that each link between programs, reports, submission sessions and their tables includes `organization_id`. If existing data has a wrong link, the migration stops, names the table and changes nothing.
    - Tables without an `organization_id` of their own (for example attachments and messages) follow their report, as before. Their links to each other are still checked by id only.
    - The live checks fail if a later table gets a link without the organization.
- **DEC-053 [CONFIRMED] The report labels stay as they are built (deviation from SRS FR-3.4, 2026-12-29)**
    - Confirmed by Taha: no change. The database uses `REMOTE_CODE_EXECUTION`, `PRIVILEGE_ESCALATION`, `DATA_EXFILTRATION`, `CONFIGURATION_INTEGRITY` and `UNSPECIFIED_SECURITY_DEFECT` where the SRS has `INFORMATION_DISCLOSURE`, `CROSS_SITE_SCRIPTING`, `ACCESS_CONTROL_ISSUE`, `CRYPTOGRAPHIC_CONFIGURATION` and `OTHER`. The purpose is the same: a coarse label that gives nothing away. The SRS text is not amended.

---

## 2. Proposed Decisions (`[PROPOSED]`)
*(None currently pending review.)*

---

## 3. Assumptions (`[ASSUMPTION]`)
- **ASM-001**: Academic evaluators value clear software engineering discipline, verifiable controls, and documented limitations over inflated commercial claims or unverified security absolutes.
- **ASM-002**: Development and evaluation will run in a local Dockerized Linux environment before any staging deployment.
- **ASM-003**: OpenPGP multi-recipient encryption functions reliably in client browser JavaScript via `openpgp.js` with Curve25519.
- **ASM-004**: Single $49/mo Team plan provides an accessible, credible entry point for early commercial customer validation.

---

## 4. Open Questions (`[OPEN QUESTION]`)
*(All initial scoping questions resolved for the 2–3 page HOD proposal and commercial launch baseline.)*

---

## 5. Deferred Decisions (`[DEFERRED]`)
- **DEF-001**: Direct Stripe Connect / US entity incorporation (replaced by DEC-022 Lemon Squeezy MoR).
- **DEF-002**: Automated sandbox reproduction and dynamic exploit scanning.
- **DEF-003**: Full two-way external bug tracker synchronization (Jira/Linear full bi-directional sync beyond webhook alerts).
- **DEF-004**: Gamification features: Researcher reputation points, levels, and badges.
- **DEF-005**: *[SUPERSEDED by DEC-020 / ADR-009]*: Account-less guest vulnerability reporting is now an active core feature.
- **DEF-006**: *[SUPERSEDED by DEC-018 / ADR-007]*: Private programs now included in Commercial Launch extension.
- **DEF-007**: Multi-member centralized key escrow / automated historical key recovery backdoors (rejected; replaced by DEC-019 client-side session key re-wrapping and DEC-021 offline recovery key).
- **DEF-008**: Enterprise Pro Tier features ($149/mo: custom PDF branding, executive summaries, GitHub App bot, SAML SSO) deferred to Version 1.1.
