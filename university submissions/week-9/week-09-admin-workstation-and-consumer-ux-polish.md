# BugBountyTrack — Week 9: Admin Workstation, Governance Analytics & Consumer UX Polish Specification

**Project Identifier**: `PTUT - PRJ - 089`  
**Project Title**: **BugBountyTrack (Web App: Tracewren) — Multi-Tenant Vulnerability Disclosure Platform with Client-Side Cryptographic Isolation and Evidence-Based Remediation Tracking**  
**Candidate Name**: **Taha Asadullah** (Roll No: `24-ST-013`, Section: `SET-B`)  
**Academic Supervisor**: **Sir Umar Hayat** (Assistant Professor, Department of Software Engineering Technology)  
**Academic Institution**: Punjab Tianjin University of Technology (PTUT), Lahore  
**Milestone Period**: **Week 9 — Admin Workstation & Consumer UX Polish**  
**Document Revision**: `Version 1.0 (Baseline — 2026-12-29)`  
**Verified Repository Baseline**: `feat/pro-01-merge` (`HEAD 50d4534`, `https://github.com/Taha-Asad/Tracewren`)  

---

## Executive Summary & Scope

Milestone Week 9 delivers the **Protected Organization Admin Workstation with Role-Based Access Control (RBAC)**, **Telemetry & Governance Analytics**, and **Responsive Consumer UX Polish** across the Tracewren web application (`apps/web`) and NestJS API (`apps/api`).

*(Scope transparency: Multi-tenant platform-level SuperAdmin abuse management `WP-7.11` is scoped to the Commercial Launch extension; Week 9 covers the complete organization-level Owner/Admin Workstation, RBAC enforcement, governance analytics, and responsive UX polish.)*

---

## 1. Protected Admin Workstation & RBAC Architecture

### 1.1 Defense-in-Depth Access Control
1. **Next.js Edge Proxy (`apps/web/src/proxy.ts`)**: Enforces 64-hex `caulvyn_session` cookie validation on `/workspace`, `/settings`, and `/onboarding` (exempting `/workspace/new`), redirecting unauthenticated requests to `/auth/login?next=...` while injecting per-request nonce CSP, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: strict-origin-when-cross-origin`.
2. **NestJS Guard Chain (`apps/api/src/`)**:
   - `SessionAuthGuard`: Validates SHA-256 hashed session token, rejects inactive memberships, strips sensitive credential fields (`BYP-013`).
   - `TenantScopeGuard`: Resolves tenant scope strictly from verified memberships, blocks all non-GET/HEAD/OPTIONS verbs for `ORG_READONLY` (`BYP-001`), and prevents header-over-param smuggling (`BYP-008`).
   - `RolesGuard` & `ProgramRolesGuard`: Enforces `ORG_OWNER`, `ORG_ADMIN`, `ORG_DEFENDER`, `ORG_READONLY`, and program-scoped defender roles (`LEAD_TRIAGER`, `TRIAGER`, `REVIEWER`, `REMEDIATOR`).
   - `StepUpMfaGuard`: Requires TOTP verification within the last 10 minutes (`FR-1.3c`) for privileged admin mutations (member offboarding, GitHub PAT updates, Slack webhook setup, banner updates, `security.txt` signing, recovery key rotation, and emergency quota expansion).

### 1.2 Unified Admin & Workspace Shell (`WorkspaceApp.tsx`, `DEC-045`)
- `/workspace` and `/settings` run inside one client application (`WorkspaceApp.tsx`, `WorkspaceShell.tsx`), keeping the unlocked OpenPGP v6 key open across admin and triage navigation while locking immediately on:
  - 15 minutes of wall-clock inactivity (`key-session.tsx`, `DEC-041`),
  - switching workspaces (`WorkspaceShell.tsx`),
  - revoking the active key (`KeysSettings.tsx`),
  - signing out or reloading the page.
- **Admin Governance Views**:
  - `PeopleView.tsx`: Role management (`ChangeRoleModal`), MFA-gated offboarding (`RemoveMemberModal`) with last-defender `409 Conflict` protection (`DEC-039`), and post-removal banner linking directly to `/settings#reseal`.
  - `ProgramsView.tsx`: Program creation/editing, per-program GitHub repository binding (`DEC-047`), EXIF-stripped company banner upload (`DEC-049`), and RFC 9116 `security.txt` signing.
  - `SettingsView.tsx`: Modular governance sections (`KeysSettings`, `RecoveryKeySettings`, `SignInSettings`, `RecoveryCodes`, `GithubSettings`, `SlackSettings`, `RewrapSettings`, `DeviceSettings`).

---

## 2. Telemetry Visualizations & Governance Analytics

| Analytics Surface | Source Module | What It Measures & Verifies |
| :--- | :--- | :--- |
| **Workspace Governance Overview** | `apps/web/src/components/workspace/views/OverviewView.tsx` | Reports awaiting team action vs. researcher response, **Open by Severity** breakdown (`SeverityView.tsx`), and live recent audit activity. |
| **Tamper-Evident Audit Ledger** | `apps/web/src/components/workspace/views/HistoryView.tsx` | Workspace audit timeline with on-demand cryptographic verification (`GET /api/v1/audit/verify`) confirming hash-chain links and Ed25519 checkpoint signatures. |
| **Program Contribution Heatmap & Ranking** | `apps/web/src/components/programs/ProgramAcknowledgments.tsx` | GitHub-style activity heatmap (`ThanksGraph` in `--c-good` shades), top-5 thanked researchers (`TopContributors`), and full acknowledgments wall (`AllContributors`, `DEC-049`). |
| **Tenant Storage & Quota Telemetry** | `apps/api/src/quota/quota.controller.ts` | Live DB (`20 MiB` intake + `6 MiB` security reserve) and R2 (`1 GiB`) utilization metrics with owner-only MFA emergency recovery (`FR-8.4`). |

---

## 3. Consumer UX Polish: Responsive Design, Notifications & Accessibility

### 3.1 Tracewren Design System (`apps/web/DESIGN.md`, `DEC-043`)
- **Visual Direction**: Light-first navy case-file aesthetic (`--c-action: #17263D`, `--c-canvas: #F5F7FA`, `--c-white: #FFFFFF`, `--c-accent: #FF6A47` on public CTAs, self-hosted Geist & Geist Mono), zero pill-chip clutter, and drawn SVG icons only.
- **Strict Dual-Lane Isolation (`DESIGN.md` Rule 1)**: Shared researcher conversation (`RESEARCHER_ORG`) and internal defender notes (`REVIEWER_INTERNAL`) never share a surface, ground color, or composer (`ConversationTab.tsx`).

### 3.2 Responsive Mobile Layouts (Verified Down to `320px`)
- **Navigation**: `248px` workspace sidebar converts to a mobile drawer below `1024px`; floating public header converts to a drawer below `960px`.
- **Tables & Case Files**: Reports queue (`QueueTable.tsx`, `queue.module.css`) transitions to stacked mobile cards below `1240px`; report case folders (`CaseFolder`), program pages (`page.module.css`), auth (`AuthFrame.module.css`), intake (`intake.module.css`), guest tracker (`guest.module.css`), field guide (`guide.module.css`), and landing sections (`landing.module.css`, `bad.module.css`, `sealed.module.css`) include dedicated breakpoints down to `359px`/`320px`.
- **Overflow Protection**: Long SHA-256 fingerprints, CVSS vectors, and filenames route through `Breaks` so they wrap cleanly after separators.

### 3.3 Toast / Live Status Feedback & Accessibility (`NFR-04`)
- **Undo Toast & Status Banners**: `InboxDrawer.tsx` renders an accessible `role="status"` undo toast banner on notification deletion (with 24-hour purge notice); `SetupNotice.tsx` and `Note` surface non-blocking warnings for unfinished setup, missing GitHub integration, and pending report re-seals.
- **Interactive Ergonomics**: Live password/passphrase checklist (`NewSecret.tsx`), `RouteTrace` top loading indicator (>180ms), custom `FilePick` error feedback, `>= 44×44px` touch targets, visible focus rings, and `prefers-reduced-motion` support across all animations.
- **Accessibility Baseline**: 0 axe WCAG 2.1 AA violations on audited auth/guest pages (Audits `#130`/`#143`/`#144`); formal 3–5 peer usability study (`ACAD-01`) scheduled for Phase 4.

---

## 4. Empirical Verification Summary

Executed on `2026-12-29` (`feat/pro-01-merge`, `HEAD 50d4534`):
- **Web Unit & Component Tests (`apps/web`)**: **343 / 343 passed** (`admin-modals.spec.tsx`, `personal-security.spec.tsx`, `workspace-page.spec.tsx`, `workspace-views.spec.tsx`, `own-program.spec.tsx`, `new-secret.spec.tsx`, `proxy.spec.ts`).
- **API RBAC & Security Tests (`apps/api`)**: **576 / 576 passed** (`roles.guard.spec.ts`, `tenant-scope.guard.coverage.spec.ts`, `step-up-routes.spec.ts`, `backend-edge-cases.spec.ts`).
- **Browser E2E Smoke Suite (`apps/web/e2e/run.sh`)**: **39 / 39 passed**.
- **Lint & Type Safety**: 0 ESLint errors, 0 TypeScript errors across both `apps/web` and `apps/api`.
