# Legal documents

The website shows, and sign-up asks people to accept, the text in two files placed in this folder:

- `terms.md`: the Terms of Use
- `privacy.md`: the Privacy Policy

The first line of each file is its version, for example `version: 2027-01-15`. The rest is Markdown.
Change the version whenever the text changes; new sign-ups then accept the new one, and each acceptance is
stored with the version and the SHA-256 of the exact text.

Until a file exists, its page says the document is not published yet and sign-up does not claim any acceptance.
The text must come from the owner of the service or their lawyer. It is not generated.

Set `LEGAL_DIR` to read the files from another folder.
