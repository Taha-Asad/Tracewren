# Tracewren

A place to report security problems in private, and to prove that they are fixed. Reports are encrypted in the browser, so the server stores text it cannot read. The project documents use its first name, BugBountyTrack.

- **Live site:** https://tracewren.vercel.app
- **Student:** Taha Asadullah, 24-ST-013, Punjab Tianjin University of Technology, Lahore
- **Supervisor:** Sir Umar Hayat

## Ownership

This is my own final year project. I am Taha Asadullah (24-ST-013), and I am the only contributor to this repository.

GitHub may show it as a fork of `WreckWright/Tracewren`. WreckWright is the GitHub organization I run under my studio name, Wreckwright. I keep a second copy of this project there, and every commit in that copy is also from my account. This is why the name Wreckwright appears in the website footer and in some documents.

**For evaluation, please use this repository.** The WreckWright copy may get later changes that are not part of my university submission.

## What it does

1. A team sets up a program: scope, rules, a verified domain and a signed `security.txt`.
2. A researcher sends an encrypted report, with an account or as a guest.
3. The team reads it in the browser, scores it (CVSS 3.1), discusses it and links the fix to a real GitHub commit.
4. The researcher tests the fix again. Every step goes into a signed log that cannot be changed.

## What is in this repository

| Folder | Content |
|---|---|
| `apps/web` | The website: Next.js 16, React 19, Mantine 9, OpenPGP.js 6 |
| `apps/api` | The API: NestJS 12, Prisma 6, PostgreSQL 16 with row-level security |
| `requirements` | SRS, BRD, work breakdown (WBS) and traceability matrix |
| `architecture` | High-level architecture, key management and diagrams |
| `decisions` | The decision log |
| `figma` | The final designs |
| `university submissions` | The weekly submissions, as handed in |

What is built, tested and still open is in the [traceability matrix](requirements/TRACEABILITY_MATRIX.md), the [architecture snapshot](architecture/HIGH_LEVEL_ARCHITECTURE.md) and the [bypass ledger](BYPASS_LEDGER.md).

## Check that it works

You need Node.js 22 or later, Docker, OpenSSL and curl.

```bash
npm ci
(cd apps/api && npx prisma generate)

npm --prefix apps/api test              # API unit tests
npm --prefix apps/web test              # web unit tests
npm --prefix apps/web run test:browser  # the whole product in a real browser, on a temporary database
```

The browser test needs no accounts or keys. It starts its own database, API and website, goes from sign-up to a verified fix, and removes everything at the end.

## Run it on your computer

1. Copy `apps/api/.env.example` to `apps/api/.env` and fill in the database addresses and `TOTP_ENCRYPTION_KEY`. The file explains each value.
2. In `apps/api`, run `npx prisma migrate deploy`, then `npm run start:dev`.
3. In `apps/web`, run `API_URL=http://127.0.0.1:<API port>/api npm run dev`.

The API must use a database role that row-level security applies to, not the database owner. [The migration notes](apps/api/prisma/migrations/README.md) and [the browser test script](apps/web/e2e/run.sh) show how it is set up.
