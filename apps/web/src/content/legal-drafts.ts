import { BRAND } from "@/lib/brand";

/**
 * @TEMP_BYPASS(BYP-007): drafts of the Privacy Policy and the Terms of Use, written by an AI at the request of the owner (DEC-050) |
 * REASON: no approved text exists yet | CIRCLE_BACK: before commercial launch, when the owner or a lawyer has approved a text
 *
 * They are shown only while nothing is published, always marked as drafts, and nobody is asked to accept them. The approved
 * text goes to apps/api/legal, never here. The privacy draft describes what the code does: change it when that changes.
 */
export const LEGAL_DRAFT_DATE = "27 December 2026";

export const LEGAL_DRAFTS: Record<"terms" | "privacy", string> = {
  privacy: `
This draft says what ${BRAND} stores about you today, who else handles it, and what you can ask for.

## 1. Your account

When you sign up we store your email address, your name if you give one, and a scrambled form of your password that cannot be turned back into it. If you turn on two-step sign-in, we store its secret in encrypted form.

For each sign-in we store when it started, when it ends, your internet address and the name of your browser. You see this list in Settings and can end any sign-in there. A sign-in lasts up to 30 days.

If you belong to a team, we store which workspace and programs you belong to and your role. If a team connects GitHub, we store the name and picture address of that GitHub account, and its access key in encrypted form.

## 2. Reports

A report is locked in your browser before it is sent. We cannot read its title, its text, its files, the names of those files or the messages about it.

We can read what is needed to run the service:

- which program the report is for, and the system it names
- its severity, its label and its status
- when things happened and which account did them
- the size of each file
- the repository, branch and commit of a fix, if the team links one

Do not put secrets in the name of a system.

You can report without an account. We then store no name or email address for you, unless you write one in a field we can read.

## 3. What everybody can see

A public program page shows what the company enters there, including its contact address. If you ask to be thanked and the company agrees, the page shows the name you chose and the date.

## 4. Keeping the service safe

To stop password guessing and abuse we count attempts, using a scrambled form of the internet address or account. Each workspace also keeps a log of actions that is built so that entries cannot be changed or removed unnoticed.

## 5. Cookies and your browser

We use one cookie. It keeps you signed in. Your browser also remembers your name and email address for the menu, the workspace you used last, and your locked keys. We have no advertising and no visitor tracking.

## 6. Who handles data for us

- **Vercel** runs the website, so it sees each visit, including the internet address.
- **Neon** holds the database, in Singapore.
- **Cloudflare** stores the locked files and checks that a report is sent by a person. For that check it receives your internet address.
- **An email provider** sends our messages, so it sees your address and the message. Messages do not contain the text of a report.
- **GitHub and Slack** are used only if a team connects them.

We do not sell your data.

## 7. How long we keep it

We keep your account and reports while the service needs them. There is no automatic end date yet.

## 8. What you can ask for

You can ask for a copy of your data, a correction, or that we delete it. There is no button for this yet, so write to the contact address on our Security page. We cannot give you the readable text of a report, because we do not have it. Some entries in the log of actions may have to stay.

## 9. Still to be decided

- the full name and address of the person or company responsible
- a contact address for privacy questions
- how long each kind of data is kept
- the legal grounds for using it, and the rules for sending it to other countries
- the youngest age for an account
- the name of the email provider
`,
  terms: `
This draft says what you may expect from ${BRAND} and what we would expect from you.

## 1. What ${BRAND} does

${BRAND} is a place where companies receive reports about security problems, and where researchers send them. We provide the tool. We do not run the programs, unless a page says that a program is ours.

## 2. Your account

- Give an email address that is yours, and keep your password to yourself.
- You are responsible for what happens in your account.
- Your key, its passphrase and your recovery file are in your hands. If you lose them, we cannot open your reports for you.

## 3. If you report problems

- Test only what a program lists as in scope, and follow its rules.
- The promise not to take legal action comes from the company that runs the program, not from us. Read it before you test.
- Do not use ${BRAND} to threaten anybody or to demand money.
- Rewards, if there are any, are between you and the company.

## 4. If you run a program

- List only systems that you own or are allowed to have tested.
- Keep your scope, rules and contact address correct.
- Keep the promises that your program page makes to researchers.
- Give access only to people who need it, and remove those who leave.
- Upload only pictures and text that you may use.

## 5. What is not allowed

- attacking ${BRAND} outside the rules we publish for it
- uploading things that are against the law
- pretending to be another person or company
- using the service to harm other people

## 6. What belongs to you

Your reports, files and program texts stay yours. You allow us to store them and show them to the people you share them with, only so that the service works.

## 7. If something goes wrong

The service can stop, change or have faults. Keep your own copy of anything important. We may close an account that breaks these rules.

## 8. Changes

If the final terms change, we will publish the new version with its number. Leaving is always possible: write to the contact address on our Security page.

## 9. Still to be decided

- the full name and address of the person or company behind ${BRAND}
- which country's law applies, and which court
- how far we are liable if something goes wrong
- prices and payment, if the service is not free
- the youngest age for an account
- how and when we tell you about changes or a closed account
`,
};
