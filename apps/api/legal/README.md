# Legal documents

The website shows, and sign-up asks people to accept, the text in two files placed in this folder:

- `terms.md`: the Terms of Use
- `privacy.md`: the Privacy Policy

The first line of each file is its version, for example `version: 2027-01-15`. The rest is Markdown.
Change the version whenever the text changes; new sign-ups then accept the new one, and each acceptance is
stored with the version and the SHA-256 of the exact text.

Until a file exists, its page shows a draft marked as not in effect and sign-up does not claim any acceptance.
The drafts are in `apps/web/src/content/legal-drafts.ts` and were written with the help of AI (DEC-050, BYP-007).
Do not copy a draft here before the owner of the service or their lawyer has approved it: a file in this folder is in
effect, and every new user must accept it.

Set `LEGAL_DIR` to read the files from another folder.
