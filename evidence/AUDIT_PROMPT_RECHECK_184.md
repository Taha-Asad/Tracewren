# Re-audit: Tracewren (PRO-01), fixes for audit #184

You are an independent auditor. Another AI wrote these fixes. Read the code and run the checks; do not trust the summary. Do not change any file, do not deploy, and do not touch the live site, the live database, GitHub, Cloudflare or DNS. Never read or print `.env`, `.credentials.json`, `auth.json` or `secrets.env`.

- Folder: `/run/media/thefoolishcrow/New Volume/wreckwright/.worktrees/PRO-01/claude-tracewren-design`, branch `ww/claude/tracewren-design`.
- The fixes: `git -c core.fileMode=false diff 01f7fca..HEAD`. The whole release: `2048430..HEAD`.
- The first audit is #184 on handoff #212. The full scope and rules are in `evidence/AUDIT_PROMPT_DEC-046-048.md`.

## Check that each finding is closed
1. **F1:** `activeTeamKeys` in `apps/api/src/attachments/file-areas.ts` reads the team's keys from the database. Re-sealing refuses any recipient whose user and fingerprint do not match one. Try a missing `userId`, a researcher's key under a defender's name, a revoked key, an offboarded defender, and upper and lower case.
2. **F2:** no order of requests, including two at once, leaves more than 5 proof files on one attempt, or any proof on a commit. Released files stay hidden from the researcher.
3. **F3:** a file name sealed to the researcher, or to a recipient it does not name, is refused for team files. Honest uploads by a guest, a signed-in researcher and the team still work.
4. **F4:** a member who sent a report and holds no key on it sees none of its entries in `GET /v1/audit/events`, and gets no live signal for a hidden file. Everyone else still sees everything. Decide whether leaving out all of that report's entries is right, or hides too much from an owner.
5. Look for anything these fixes broke, above all re-sealing after someone leaves the team.

## Run these yourself
```
cd "/run/media/thefoolishcrow/New Volume/wreckwright/.worktrees/PRO-01/claude-tracewren-design"
(cd apps/api && npx tsc --noEmit -p . && npx vitest run)
(cd apps/api && bash test/live-pg/run-live-pg.sh)
(cd apps/web && npm run test:browser)
```
`run-live-pg.sh` stops at the domain-verification suite, which reads a real DNS record. Run the suites after it one by one; the new attack tests are in `gap-researcher.e2e-spec.ts`.

## Your answer
Start with one line: PASS, CHANGES_REQUIRED or BLOCKED. Then a few plain sentences for Taha. Then say for F1 to F4 whether each is closed, and list anything new with severity, file and line, how to reproduce it, and the smallest fix. Say what you could not check. If you can, store the verdict with `record_audit_verdict`.
