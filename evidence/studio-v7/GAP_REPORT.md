# Gap report: new website UI against the backend

Date: 2026-12-22. Branch: `ww/claude/studio-v7-ui`. Base: `7ba7e00`.

The new UI covers every route in `apps/web`. This report lists what it cannot do because the backend, a decision or a live service is missing. No backend code was changed. Where something is missing, the UI says so or leaves it out. It does not pretend.

Every item was checked in the code. Paths without a folder are in `apps/api/src/`.

## Fix first

| ID | What a person cannot do | Evidence | What to build |
| :-- | :-- | :-- | :-- |
| **G-01** | **A signed-in researcher cannot follow their report.** They can list and open what they sent. They cannot read the team's messages, answer, retest, withdraw or add files. The team can write to them, so those messages go unread. | `v1/hunter` has one route, `GET reports` (`reports/hunter-reports.controller.ts:35`). Every other report route uses `TenantScopeGuard`, which requires a membership (`tenant-scope.guard.ts`). `reports.service.ts` (`isResearcherSelfAction`) and `keys.service.ts` (`isHunter`) already allow a researcher, but the guard stops them first. SRS FR-1.2b, FR-5.2, FR-7.2. | A guard that accepts the submitting researcher, on read, messages, retest, withdraw and attachments. Check it against conflict-of-interest and row-level security. The guest page already has the screens to reuse. |
| **G-02** | **A person without an account cannot accept an invitation.** The email links to `/onboarding?token=…`, but nothing ever reads that token. | `email/email.service.ts:171-190` writes `program_invitations`. No code reads it. | An accept route: check the hash, expiry and email, then add membership, program role and key, and mark the token used. Until then the UI tells owners to have the person register first, then add them again. That works today. **The email still sends the dead link.** |
| **G-03** | **Defenders and researchers cannot revoke a lost key.** Revoking needs a fresh two-step code, but only owners and admins can turn on two-step sign-in. | `keys/keys.controller.ts:46` (`StepUpMfaGuard`). `auth/auth.service.ts`, `enrollTotp`: "Only active organization owners or administrators". FR-1.3c, FR-3.8a. | Let any account turn on two-step sign-in. Then I can add it to Settings. |
| **G-04** | **A lost authenticator locks an owner out.** There are no recovery codes, and turning it on again is refused. | `auth/auth.service.ts`: "Re-enrollment is not permitted". No recovery code exists in the code or schema. | One-time recovery codes, stored hashed, or an audited reset. |
| **G-05** | **Terms and Privacy pages do not exist**, but sign-up asks people to accept the Terms. The answer is optional on the server and not saved. | `auth/dto/register-workspace.dto.ts:83`. Nothing else uses the field. BYP-007: this text must not be written by AI. | You supply the text. Then make the field required and save the version and time. |

## Fix next

| ID | Gap | Evidence | What to build | In the UI now |
| :-- | :-- | :-- | :-- | :-- |
| G-06 | No notification inbox (FR-5.6). | Only `NotificationOutbox`, for outgoing mail. No route. | Table, routes and the 24-hour purge (FR-5.6d). | Notices are worked out from open reports. Read, archive and delete are kept in this browser only, and the drawer says so. |
| G-07 | The commit list cannot use the saved GitHub token (FR-6.2c). | `apps/web/src/app/api/github/commits/route.ts` only takes a token from the request. | A backend route that lists commits with the stored token. | Public repositories work. Private ones need a read-only token pasted each time. |
| G-08 | Ordinary defenders cannot load the repository or check a commit. | `tenant-scope.guard.ts`, `githubRoute` is admin-only. | Let program defenders read the repository name (never the token) and run the check. | They type the repository. |
| G-09 | The server lets a fix be cancelled without a reason (FR-6.1d requires one). | `reports/report-fsm.ts`, `CANCEL_PROPOSED_FIX` has no check. | Require `auditJustificationCiphertext`, as reopening does. | The UI asks for the reason and seals it. |
| G-10 | Only the latest fix attempt is returned. | `app.service.ts`, `getRemediation` uses `findFirst`. | Return every attempt. | Shows the latest. "Already tried" marks only that commit. |
| G-11 | A program cannot be edited or paused. | Only `GET` and `POST v1/programs`. | Update route for scope, rules and paused state, with an audit entry. | Shown read-only. |
| G-12 | A member's role cannot be changed. | No route. | Update route with step-up. | Remove and add again. |
| G-13 | No list of signed-in devices. | `auth/auth.controller.ts` has logout only. | List and end sessions. | Not shown. |
| G-14 | Researchers cannot attach files, and files a team adds are not sealed to the researcher. | No attachment field in `reports/dto/submit-report.dto.ts` or the guest controller. | An upload path tied to the submission session or guest signature. | The form does not offer files. |
| G-15 | Setup cannot name the program or its contact, or set scope (FR-1.4). | `auth/dto/complete-onboarding.dto.ts` has no such fields. | Add the fields. | Step 1 shows the saved facts only. |
| G-16 | Owners may use an 8-character password. Researchers need 12. | `auth/dto/register-workspace.dto.ts:66`, `account/dto/account.dto.ts:26` | Pick one rule. I suggest 12. | Each form states its own rule. |
| G-17 | Our own `security.txt` has old addresses, including pages that do not exist, and invitation emails say "BugBountyTrack". | `app.controller.ts:146-153`, `email/email.service.ts:176-177` | Use the real domain, contact and name. | The web copy has the same `caulvyn.com` default. |

## Smaller

| ID | Gap | Evidence |
| :-- | :-- | :-- |
| G-18 | The team cannot see the severity the researcher suggested. It is stored but not returned. | `reports/reports.service.ts:338` |
| G-19 | A report nobody took shows the first defender's name as if assigned. | `app.service.ts:333-363` |
| G-20 | Dates in the report list and messages are server-formatted text, not ISO, so they read as 12/18/2026 for everyone. | `app.service.ts:403-404, 605-607` |
| G-21 | The report list has no paging or server search. | `app.service.ts:314` |
| G-22 | History shows "a defender", not which one. The audit list returns no name. | `audit/audit.controller.ts:21` |
| G-23 | The public program page cannot show reply or fix targets. | No such fields on `Program` in the schema |
| G-24 | No closure certificate (FR-7.7, P2). | No route |
| G-25 | Signed `security.txt` points to `#acknowledgments` on the program page, but no thank-you list is recorded. | `security-txt/security-txt.manifest.ts:78` |
| G-26 | Messages refresh every 5 seconds and lists every 10. There is no live connection. | No socket gateway |
| G-27 | Private programs cannot be joined by invitation (FR-1.5b, P2). | No `/programs/[slug]/join` route |

## Decisions I need from you

1. **Notification purge:** 24 hours after deletion. Still marked `[PROPOSED]` in the SRS.
2. **Commits per page:** 30. Still marked `[PROPOSED]`.
3. **Auto-lock:** the SRS sets no idle time for an unlocked key. It stays open until the tab closes or the person locks it. I suggest 15 minutes.

## Checked, and what was not

- Passed: 244 web tests, TypeScript, ESLint (0 errors, 8 warnings), and a production build.
- Screens were checked at 1440, 390 and 320 px, in light and dark, against a **mock API**. The mock used a real OpenPGP v6 key.
- **Not checked:** the UI against the running backend and PostgreSQL, live email, Slack, Turnstile, R2 storage, a private GitHub repository, or a screen reader.
- `SRS.docx` was not regenerated from `SRS.md`.
- Still open from before: load test, 50-run encryption benchmark, peer study.
