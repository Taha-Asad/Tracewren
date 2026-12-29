# Project Milestone Progress Report — Week 9

| Attribute | Details |
| :--- | :--- |
| **Project Identifier** | `PTUT - PRJ - 089` |
| **Project Title** | **BugBountyTrack (Web App: Tracewren) — Private Bug Bounty & Vulnerability Disclosure Platform** |
| **Student Candidate** | **Taha Asadullah** (Roll No: `24-ST-013`, Section: `SET-B`) |
| **Academic Supervisor** | **Sir Umar Hayat** (Assistant Professor, PTUT Lahore) |
| **Academic Institution** | Punjab Tianjin University of Technology (PTUT), Lahore |
| **Department** | Department of Software Engineering Technology |
| **Milestone Period** | **Week 9** — Admin Workstation & Consumer UX Polish |
| **Verified Repository Baseline** | Branch `feat/pro-01-merge` (`HEAD 6004761`, `https://github.com/Taha-Asad/Tracewren`) |
| **Official Submissions Drive** | [View Week 9 Submissions Folder (Google Drive)](https://drive.google.com/drive/folders/1DjBxvq7Qp5h5zMVN-Qy_RhVS9RYRuwCM) |

---

## Weekly Progress Report

### 1. Work Completed This Week
- Delivered the **Week 9 Admin Workstation, RBAC Governance Portal, Telemetry & Analytics Views, and Consumer UX Polish** across `apps/web` and `apps/api`:
  - **Protected Admin & Workspace Portal with Hierarchical RBAC (`FR-1.2`, `FR-1.3c`, `DEC-039`, `DEC-045`)**:
    - **Edge & API Route Protection**: Enforced session cookie verification (`caulvyn_session`, 64-hex) in `apps/web/src/proxy.ts` across `/workspace`, `/settings`, and `/onboarding`, paired with server-side `SessionAuthGuard`, `TenantScopeGuard`, `RolesGuard` (`ORG_OWNER`, `ORG_ADMIN`, `ORG_DEFENDER`, `ORG_READONLY`), `ProgramRolesGuard`, and 10-minute `StepUpMfaGuard` for privileged admin actions.
    - **Unified `WorkspaceApp` Shell (`DEC-045`)**: Combined `/workspace` and `/settings` into one client shell (`WorkspaceApp.tsx`, `WorkspaceShell.tsx`) so admins can move between triage and governance settings without reloading or dropping their unlocked OpenPGP v6 key, while enforcing 15-minute idle auto-lock (`DEC-041`), workspace-switch lock, and immediate lock on key revocation.
    - **Team, Program & Security Governance Screens**:
      - **Members & Roles (`PeopleView.tsx`)**: Role assignment (`ChangeRoleModal`), MFA-gated member offboarding (`RemoveMemberModal`) enforcing the last-defender `409 Conflict` guard (`DEC-039`), and immediate prompts to re-seal affected reports.
      - **Programs (`ProgramsView.tsx`)**: Program creation/editing, per-program GitHub repo binding (`DEC-047`), company banner management (`DEC-049`), and browser-signed RFC 9116 `security.txt` management.
      - **Admin Settings (`SettingsView.tsx`)**: Dedicated sections for personal keys (`KeysSettings`), offline Master Recovery Key rotation (`RecoveryKeySettings`), TOTP & 10 recovery codes (`SignInSettings`, `RecoveryCodes`), GitHub integration (`GithubSettings`), Slack webhooks (`SlackSettings`), post-offboarding report re-seal (`RewrapSettings`), and active sessions (`DeviceSettings`).
    - *(Scope note: Platform-wide multi-tenant SuperAdmin abuse console `WP-7.11` remains scoped to the Commercial Launch extension; Week 9 delivers the full organization-level Owner/Admin Workstation & RBAC portal.)*
  - **Telemetry Visualizations & Governance Analytics (`FR-8.4`, `FR-8.5`, `DEC-049`)**:
    - **Governance Overview (`OverviewView.tsx`, `SeverityView.tsx`)**: Real-time breakdown of open reports waiting on the team vs. researcher, **Open by Severity** visual distribution, and live workspace audit activity stream.
    - **Cryptographic Audit Ledger Verification (`HistoryView.tsx`)**: Full audit event timeline with one-click chain verification (`GET /api/v1/audit/verify`) confirming hash-chain continuity and Ed25519 checkpoint signatures across all recorded entries.
    - **Public Program Contribution Analytics (`ProgramAcknowledgments.tsx`)**: GitHub-style contribution heatmap (`ThanksGraph`) rendered in semantic `--c-good` shades alongside a top-5 contributors ranking (`TopContributors`) and full researcher acknowledgments list (`AllContributors`).
    - **Storage & Quota Governance (`GET /api/v1/organizations/:id/quota`)**: Real-time DB/R2 storage telemetry with owner-only MFA-gated emergency reserve expansion (`FR-8.4`).
  - **Consumer UX Polish, Responsive Mobile Layouts & Accessible Feedback (`NFR-04`, `DESIGN.md`, `DEC-043`)**:
    - **Tracewren Navy Design System**: Light-first navy palette (`src/styles/tokens.css`, `#17263D` primary, `#F5F7FA`/`#FFFFFF` surfaces, `#FF6A47` coral public CTA accent, self-hosted Geist & Geist Mono typography), zero pill-chip clutter, and drawn SVG icons only.
    - **Responsive Mobile Architecture (down to `320px`)**: Workspace sidebar collapses to a drawer below `1024px`; public header collapses below `960px`; reports queue converts from table to stacked mobile entries below `1240px` (`QueueTable.tsx`); dedicated responsive breakpoints across Auth (`960px`/`520px`), Intake (`960px`/`560px`), Guest Tracker (`960px`/`480px`), Field Guide (`999px`/`359px`), Program pages (`1200px`/`960px`), and Landing (`1024px`/`960px`/`560px`/`379px`).
    - **Toast / Status Banners & Micro-Interactions**: Non-blocking `role="status"` undo toast banner in `InboxDrawer.tsx` (`"Undo"` on delete with 24h purge notice), contextual setup/GitHub/re-seal banners (`SetupNotice.tsx`, `Note`), live password/passphrase checklist (`NewSecret.tsx`), `RouteTrace` top loading bar (>180ms), custom `FilePick` validation, and `prefers-reduced-motion` compliance with `>= 44×44px` touch targets.

### 2. Evidence & Technical Verification
- **Automated Verification (`2026-12-29`, `feat/pro-01-merge`, `HEAD 6004761`)**:
  - **Web Unit, Component & Accessibility Tests (`apps/web`, Vitest)**: **343 passed** (0 failed), including `admin-modals.spec.tsx`, `personal-security.spec.tsx`, `workspace-page.spec.tsx`, `workspace-views.spec.tsx`, `own-program.spec.tsx`, `new-secret.spec.tsx`, and `proxy.spec.ts`.
  - **API RBAC & Step-Up MFA Tests (`apps/api`, Vitest)**: **576 passed** (0 failed), including `roles.guard.spec.ts`, `tenant-scope.guard.coverage.spec.ts`, `step-up-routes.spec.ts`, and `backend-edge-cases.spec.ts` (`ORG_READONLY` write refusal, header-smuggling rejection, last-defender `409`).
  - **Browser E2E Smoke Suite (`apps/web/e2e/run.sh`)**: **39 passed** (0 failed), verifying onboarding, RBAC settings, inbox undo/archive, team own-program view, password checklist, and audit ledger verification in a real browser.
  - **Accessibility & Static Checks**: 0 axe WCAG 2.1 AA violations on audited auth/guest surfaces (Audits `#130`/`#143`/`#144`), 0 ESLint errors, and 0 TypeScript compiler errors across `apps/web` and `apps/api`. *(Formal 3–5 peer usability study `ACAD-01` remains scheduled for Phase 4 evaluation.)*

### 3. Challenges & Technical Solutions
- **Challenge 1: Preserving Unlocked OpenPGP Keys Across Admin & Workspace Navigation**:
  - *Issue*: Navigating from `/workspace` to `/settings` previously triggered a full page load, wiping the in-memory unlocked OpenPGP v6 private key and forcing repeated Argon2id passphrase entry during admin tasks like post-offboarding re-sealing.
  - *Solution*: Unified `/workspace` and `/settings` under `WorkspaceApp.tsx` (`DEC-045`) using `history.pushState` while enforcing strict lock triggers: 15-minute wall-clock idle timeout (`DEC-041`), workspace switch, active-key revocation, sign-out, or page reload.
- **Challenge 2: Maintaining Readability of Dense Security Metadata on 320px Mobile Viewports**:
  - *Issue*: 64-character SHA-256 fingerprints, CVSS vectors, commit SHAs, and multi-column queue tables overflowed narrow mobile screens.
  - *Solution*: Implemented stacked mobile queue rows below `1240px` (`queue.module.css`), responsive single-column phone tables on program/report pages, and a `Breaks` component that inserts clean wrap points only after separator characters.
- **Challenge 3: Preventing Accidental Admin Lockout or Stale Access During Offboarding**:
  - *Issue*: Removing the last active defender on a program would leave new reports with no team decryption recipient, while removing a non-last defender left older reports sealed to their key.
  - *Solution*: Enforced a server-side `409 Conflict` guard against removing the final program defender (`DEC-039`), paired with an immediate post-removal banner in `PeopleView.tsx` linking directly to `/settings#reseal` (`RewrapSettings.tsx`).

### 4. Next Week Plan
- Proceed into **Week 10: External Service Cutover, Performance Benchmarking & Usability Evaluation**:
  - Provision live Cloudflare R2, Turnstile, SMTP/Resend, Slack, and GitHub Actions `lifecycle-cron.yml` secrets and execute end-to-end live-cloud verification.
  - Execute `k6` load testing (`NFR-01`, `apps/api/test/perf/k6-smoke.js`) and the 50-run Chromium OpenPGP v6 encryption benchmark (`NFR-02`).
  - Conduct the 3–5 peer usability study (`NFR-04` / `ACAD-01`, target `SUS >= 75.0`) and log target-user interviews in `DISCOVERY_INTERVIEW_LOG.md`.

---

### Verification & Submission Reference
- **GitHub Repository & Branch**: [https://github.com/Taha-Asad/Tracewren](https://github.com/Taha-Asad/Tracewren) — branch `feat/pro-01-merge` (`HEAD 6004761`)
- **Google Drive Week 9 Submissions Folder**: [https://drive.google.com/drive/folders/1DjBxvq7Qp5h5zMVN-Qy_RhVS9RYRuwCM](https://drive.google.com/drive/folders/1DjBxvq7Qp5h5zMVN-Qy_RhVS9RYRuwCM)
  - **Week 9 Technical Specification**: [week-09-admin-workstation-and-consumer-ux-polish.md](https://drive.google.com/file/d/1trfHue8i3Dr5BLQJCfsIF4e5clojAcjn/view?usp=drivesdk) *(GitHub path: `university submissions/week-9/week-09-admin-workstation-and-consumer-ux-polish.md`)*
  - **Design System & Product Specs**: [DESIGN.md](https://drive.google.com/file/d/1RIWNUR8CAjBIi5zubTLIjM5AqFLwwQBd/view?usp=drivesdk), [PRODUCT.md](https://drive.google.com/file/d/1gfYQouE5ZhUZPuwljR-rVKwtmqx8CIrQ/view?usp=drivesdk) *(GitHub paths: `apps/web/DESIGN.md`, `apps/web/PRODUCT.md`)*
  - **Synchronized Baseline Docs**: [HIGH_LEVEL_ARCHITECTURE.docx](https://drive.google.com/file/d/1j5r1ORed5qXMJU3MXaxYubqrKmylWaq6/view?usp=drivesdk) (Rev 1.4), [TRACEABILITY_MATRIX.docx](https://drive.google.com/file/d/1W5p1tnLb8KKccmKh8_GVCk9_UPieVyFV/view?usp=drivesdk), [WBS.xlsx](https://drive.google.com/file/d/1W7jUHCYDl4lvEJaI9aVLuitT4H7OFiqK/view?usp=drivesdk) *(GitHub paths: `architecture/HIGH_LEVEL_ARCHITECTURE.docx`, `requirements/TRACEABILITY_MATRIX.docx`, `requirements/WBS.xlsx`)*
- **Weekly Progress Summary (GitHub path)**: `university submissions/week-9/PROGRESS_REPORT.md`
