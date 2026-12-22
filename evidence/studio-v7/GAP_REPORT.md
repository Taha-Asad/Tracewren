# Gap report: new website UI against the backend

Date: 2026-12-22. Branch: `ww/claude/studio-v7-ui`. Base: `7ba7e00`.

All 27 gaps from the first version of this report are closed in the code, and so are 6 more found on the way. Closed means that the page, the API and the database work together, and that a test which stays in the repository proves it. This branch still needs an independent audit.

- **live**: `apps/api/test/live-pg`, the real API on real PostgreSQL with the restricted database role.
- **browser**: `apps/web/e2e`, real Chromium against the real API, PostgreSQL and the production web build, starting from an empty database.
- **unit**: component or service tests only.

## The 27 gaps

| ID | Now | Proof |
| :-- | :-- | :-- |
| G-01 | A signed-in researcher can read messages, answer, add files, retest, withdraw and ask for credit. | live, browser |
| G-02 | The invitation link works once, only for the invited address, and gives the chosen role. A new account can be made on the way. | live, browser |
| G-03 | Everyone can turn on two-step sign-in, so everyone can revoke a lost key. | live; revoking has unit tests |
| G-04 | Ten one-time recovery codes, stored hashed. They also move the authenticator to a new phone. | live, browser |
| G-05 | Terms and Privacy pages, and stored consent with version, time and hash. **The text itself must come from you.** | live, browser with placeholder text |
| G-06 | Inbox on the server: read, archive, delete, undo, and a purge after 24 hours. | live, browser |
| G-07 | The commit list uses the stored GitHub token. The browser never sees the token. | live, browser |
| G-08 | Program defenders can load the repository and check a commit. | live, browser |
| G-09 | Cancelling a fix needs a sealed reason, also on the server. | unit, browser |
| G-10 | Every fix attempt is returned. A commit that failed cannot be picked again. | browser |
| G-11 | Programs can be edited, paused and opened again. | live, browser |
| G-12 | Roles can be changed. Only the owner decides who is an administrator. | live, browser |
| G-13 | List of signed-in devices, each with a way to sign it out. | live, browser |
| G-14 | Guests, researchers and the team can add files that the other side can open. | live, browser |
| G-15 | Setup asks for the program name, contact and scope. | browser |
| G-16 | Passwords and key passphrases need 12 characters everywhere. Recovery passphrases need 16. | unit, browser |
| G-17 | Our own `security.txt` and the emails use the configured address, contact and name. | live |
| G-18 | The suggested severity is shown and kept apart from the official one. | live, browser |
| G-19 | A report nobody took says so. | live, browser |
| G-20 | Dates are sent as ISO and shown in one format. | live |
| G-21 | The queue has pages and server search. | live, browser |
| G-22 | History names the teammate for the team, and hides teammates from the researcher. | live, browser |
| G-23 | The program page shows reply and fix targets from the server. | live, browser |
| G-24 | Signed closure certificate that can be checked offline. | live, browser |
| G-25 | Public credit: the researcher asks, an administrator publishes. | live, browser |
| G-26 | Live updates over one open connection, with a 60-second backup. | live, browser |
| G-27 | Private programs can be joined by invitation. Others cannot see them. | live, browser |

## Found while closing them

| ID | What was wrong | Proof |
| :-- | :-- | :-- |
| G-28 | A guest's signature for files did not match what the server checks. | live, browser |
| G-29 | A guest could not follow new messages live from the recovery file. | browser |
| G-30 | Nobody could seal a message or file in a private program, because the keys were only served for public ones. | live, browser |
| G-31 | Report numbers were made up while reading, so two reports could show the same one. They are now stored and unique. | live |
| G-32 | Replacing a private link never worked and left the old recovery file as the only copy. It now makes and downloads a new one. | browser |
| G-33 | The last defender of a program could be removed. This is now refused. It does not check that the remaining defender still has an active key. | unit, browser |

Running the product in a real browser also showed faults that the component tests could not see. All are fixed:

- **No report could be sent from a real browser.** The page hashed an empty body, so the server refused every report.
- Attached files were sealed with an older packet type that the server refuses.
- No team message was ever saved, because the page sent a field that the server refuses.
- Setting the official score called an address that does not exist.
- A paused program could not be opened again from the page.
- A key that was already unlocked could not be used again.
- The creator of a program could not read its reports until they were added by hand.
- On phones, the History text was squeezed into a column one word wide.

## Why these should not come back

1. `npm run test:browser` in `apps/web` runs 33 steps through the whole product with four kinds of people. It builds everything, starts from an empty database and cleans up.
2. `src/lib/api-contract.spec.ts` fails when a page calls an address or method that the API does not have.
3. `test/live-pg/run-live-pg.sh` in `apps/api` includes the two gap suites.

The browser check is not part of CI yet.

## Last results

| Check | Result |
| :-- | :-- |
| Browser check | 33 of 33 |
| Web tests | 270 of 270 |
| API tests | 511 of 511 |
| Live PostgreSQL suites | 11 of 12 suites (61 tests) pass; domain verification fails, see below |
| TypeScript, ESLint, oxlint | 0 errors |
| Layout at 320, 390, 1440 and 2560 px, light and dark | 36 pages on real data: no sideways scrolling and no undersized controls, except two links inside a sentence |

**The failing suite:** it reads the real DNS record `_bbt-challenge.wreckwright.com`. The record now holds `bbt-verification=1838e0c7-494b-45`, and the test expects `bbt-verify=50fd05269fbd4a7747dc6f03e4738b4d`. The record changed; the code for this did not. `run-live-pg.sh` stops at this suite, so the later ones, including the gap suites, were run one by one here.

## Needed from you

1. **Terms and Privacy text** in `apps/api/legal/terms.md` and `privacy.md`. The first line is the version. Until then the pages say that they are not published, and sign-up claims no consent.
2. **The DNS record** above: put the old value back, or say that the new one is right.
3. **Two database migrations** to apply when you deploy: `20261222000000_studio_v7_gap_closure` and `20261222010000_stable_report_numbers`. No data is deleted. The second one gives existing reports new stored numbers and makes them unique per workspace, so a number that somebody wrote down earlier may change.
4. **Settings** for deployment: `APP_URL`, `SECURITY_CONTACT_EMAIL`, and `LEGAL_DIR` if the legal text lives elsewhere.

## Decisions still open

1. **Inbox purge:** built with 24 hours.
2. **Commits per page:** built with 30.
3. **Auto-lock:** not built, because the SRS sets no time. An unlocked key stays open until the tab closes or the person locks it. I suggest 15 minutes.
4. **Researcher without a name:** the team sees their email address. Say if it should be "Researcher" instead.

## Not tested

- Live email, Slack, the real Turnstile check, real R2 storage and a private GitHub repository. The browser check uses local stand-ins for storage and GitHub, and sets the domain as proven directly in the database.
- Screen readers, and browsers other than Chromium.
- `SRS.docx` was not regenerated from `SRS.md`.
- Still open from before: load test, 50-run encryption benchmark, peer study.
