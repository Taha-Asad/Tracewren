# Final audit: Tracewren (PRO-01), DEC-046 to DEC-048

You are an independent auditor. Another AI wrote this work. Do not trust its summary: read the code and run the checks. Do not change any file, do not deploy, and do not touch the live site, the live database, GitHub, Cloudflare or DNS. Never read or print `.env`, `.credentials.json`, `auth.json` or `secrets.env`.

## Where
- Folder: `/run/media/thefoolishcrow/New Volume/wreckwright/.worktrees/PRO-01/claude-tracewren-design`
- Branch: `ww/claude/tracewren-design`. Audit `git -c core.fileMode=false diff 2048430..HEAD`. `2048430` is what runs on the live site now.
- Specification: `requirements/SRS.md` (FR-1.2b, FR-1.4, FR-3.5b, FR-3.8, FR-6.1 to FR-6.4) and `decisions/DECISION_LOG.md` (DEC-046, DEC-047, DEC-048).
- Handoff: the newest one by `claude` for PRO-01 with status AWAITING_AUDIT, in the `wreckwright-brain` tool. Use the `cross-cli-audit` skill if you have it.

## What the product is
Security researchers send encrypted reports to a company ("workspace"). The team triages a report, links a fix, says it is live, and the researcher retests it. The server must never be able to read reports or files.

## What was changed
1. **DEC-046:** the server asks GitHub itself before it stores a commit as a fix.
2. **DEC-047:** each program has one repository. It must belong to the same GitHub owner as the repository in Settings, and the saved token must be able to read it.
3. **DEC-048:**
   - Report files have areas: RESEARCHER, TEAM_SHARED, TEAM_ONLY, FIX_PROOF.
   - A configuration fix needs 1 to 5 proof files, which only the team can open.
   - A file is opened with a new download link each time.
   - Setup has a GitHub step, and workspace pages lead back to unfinished setup.

## Try to break these claims
1. A researcher, signed in or guest, can never list, download, count or be notified about a TEAM_ONLY or FIX_PROOF file. Check every route that returns files, reports, remediations, notifications, history, live updates and certificates. Include a person who sent the report and is also a member of the workspace.
2. The server refuses a team file whose key packet includes the researcher's key. There is one exception: the same key also belongs to a team recipient. Decide whether that exception can be abused, above all in re-sealing, where the recipient list comes from the request.
3. The server cannot check who the encrypted file **name** is sealed to, only the file key. Decide whether that matters.
4. Re-sealing after someone leaves never gives the researcher a team file.
5. A configuration cannot be stored without proof, with another report's file, with a file already used, or with a file that is not FIX_PROOF. Try it through FIX_PROPOSED updates and with two requests at once.
6. A commit that is not on the release branch of the program's own repository cannot be stored. The request cannot name another repository or token.
7. No other workspace can read or link any of this (row-level security, `x-organization-id`).
8. The two migrations, `20261226000000_program_repository` and `20261226010000_file_areas`, only add columns, can run twice, and do not break the version now live. Check that old files are sorted into the right area.
9. Upload limits and storage accounting still hold with the separate limits for each side.
10. The GitHub token never reaches the browser, a log or an error message.
11. No step in the fix form lets someone link a configuration without noticing it.

## Run these yourself
```
cd "/run/media/thefoolishcrow/New Volume/wreckwright/.worktrees/PRO-01/claude-tracewren-design"
(cd apps/api && npx tsc --noEmit -p . && npx vitest run)
(cd apps/web && npx tsc --noEmit -p . && npx eslint src && npx vitest run)
(cd apps/api && bash test/live-pg/run-live-pg.sh)
(cd apps/web && npm run test:browser)
```
The author saw: API 547 passed, website 321 passed, browser 37 of 37. `run-live-pg.sh` stops at the domain-verification suite, 2 of 2 failed, because it reads a real DNS record that now holds another value. The suites after it (core loop, quotas, discussions, accounts, both gap suites) must then be started one by one; the author did that with a copy of the script.

## Not proven by the author
- The reason for the live download failure ("Failed to fetch"). Links stop working after five minutes, and it is believed that storage then refuses without the headers a browser needs. That was imitated in the browser check, not seen on the live storage.
- Real GitHub was never used, only a stand-in. Safari, Firefox and a real phone were not tested.
- The server cannot see what a proof file shows, only that one was attached.
- Not deployed. Both migrations must run before the new API.

## Your answer
Start with one line: PASS, CHANGES_REQUIRED or BLOCKED. Then three to five plain sentences for Taha, who is not a security expert. Then the findings, most serious first. For each one give: severity (critical, high, medium, low), file and line, how to reproduce it, what a real person would notice, and the smallest fix. Say which checks you ran and their results, and what you could not check. Keep proven problems apart from guesses. If you can, store the verdict with `record_audit_verdict`.
