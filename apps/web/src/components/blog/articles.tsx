import type { ReactNode } from "react";
import { At, Beetle, Clock, Frame, Glass, Jar, Line, Sheets, Sights } from "@/components/landing/comic/ink";

export interface Source { label: string; by: string; href: string; about: string }
export interface Article {
  slug: string;
  title: string;
  summary: string;
  date: string;
  /** A paragraph, a heading or a list. */
  body: Array<string | { h: string } | { list: string[] }>;
  sources: Array<keyof typeof SOURCES>;
  art: ReactNode;
}

/** Public documents the articles rest on. Each link and its subject was checked before it was listed. */
export const SOURCES = {
  cvss: { label: "CVSS v3.1 User Guide", by: "FIRST", href: "https://www.first.org/cvss/v3-1/user-guide", about: "How to score a vulnerability, and what the score does not mean." },
  securitytxt: { label: "RFC 9116: security.txt", by: "IETF, 2022", href: "https://www.rfc-editor.org/rfc/rfc9116.html", about: "The small file that tells people where to report a problem." },
  openpgp: { label: "RFC 9580: OpenPGP", by: "IETF, 2024", href: "https://www.rfc-editor.org/rfc/rfc9580.html", about: "The standard our sealed reports are written in." },
  cert: { label: "Guide to Coordinated Vulnerability Disclosure", by: "CERT/CC", href: "https://certcc.github.io/CERT-Guide-to-CVD/", about: "Who does what, from the first message to the public notice." },
  owasp: { label: "Vulnerability Disclosure Cheat Sheet", by: "OWASP", href: "https://cheatsheetseries.owasp.org/cheatsheets/Vulnerability_Disclosure_Cheat_Sheet.html", about: "Short advice for both sides of a report." },
  p0: { label: "Vulnerability disclosure policy", by: "Google Project Zero", href: "https://projectzero.google/vulnerability-disclosure-policy.html", about: "How one research team sets public deadlines, and why it changes them." },
} satisfies Record<string, Source>;

export const ARTICLES: Article[] = [
  {
    slug: "closed-is-not-fixed", title: "Closed is not the same as fixed", date: "2026-12-25",
    summary: "A ticket can be closed by anybody. A bug is only gone when somebody tries it again.",
    body: [
      "Most trackers have one word for the end of a problem: closed. It covers a fix that was tested, a fix that nobody tried, and a ticket somebody got tired of looking at. Six months later all three look the same.",
      "For an ordinary bug that is untidy. For a security problem it is a risk, because people make decisions on that word. They tell customers, they answer auditors, and they stop watching the logs.",
      { h: "Three endings, three words" },
      "We keep the endings apart. A report can close as verified by the researcher, as verified by the team, or as closed without a retest. The last one is allowed. Sometimes the person who found the problem has moved on, and the team cannot wait for ever. But the label stays, so nobody can mistake it for the other two.",
      { h: "Why the finder tests first" },
      "The person who found the hole knows the exact path that led to it. The person who fixed it knows the path they meant to block. Those are often not the same path, and the gap between them is where a bug survives its own fix.",
      { h: "What you can do today, with any tool" },
      { list: ["Write down who tested the fix and on which system.", "Run the original steps again, not a new test that is easier to pass.", "Test the live version. A fix that is merged is not yet a fix that is running.", "Keep the failed attempts. They tell the next person where to look."] },
    ],
    sources: ["cert", "owasp"],
    art: <><At x={150} y={134} s={0.72}><Jar sealed><At y={50} r={16}><Beetle caught /></At></Jar></At><At x={330} y={134} s={0.72}><Jar lid={40}><At y={36} r={-20}><Beetle /></At></Jar></At></>,
  },
  {
    slug: "what-a-score-leaves-out", title: "What a severity score leaves out", date: "2026-12-25",
    summary: "The number says how bad a hole could be. It does not say how bad it is for you.",
    body: [
      "A CVSS score looks like a verdict. Eight answers go in and one number between 0 and 10 comes out. It is tempting to sort by it and start at the top.",
      "The people who maintain CVSS warn against exactly that. Their user guide has a section named “CVSS Measures Severity, not Risk”. The base score describes the hole itself: how it is reached, what an attacker needs, and what they get. It knows nothing about your company.",
      { h: "Two holes, one number" },
      "Picture two systems with the same flaw and the same score. One holds a list of lunch menus. The other holds pay slips. The number is equal and the damage is not. That difference lives in what the system is for, and only you know that.",
      { h: "What the score is good for" },
      { list: ["Agreeing on facts. Two people who disagree about the score usually disagree about one of the eight answers, and that is quick to find.", "Setting a first deadline, before anybody has had time to look closely.", "Comparing reports that came from different people."] },
      { h: "Use it as the start" },
      "Score the hole, then ask what sits behind it, who can reach it, and whether anybody is already using it. If that changes the order of your work, change the order and write down why. On Tracewren the researcher sees the score and the reason, because a number without a reason invites an argument.",
    ],
    sources: ["cvss"],
    art: <><At x={160} y={120}><Sights r={78} /></At><At x={160} y={120} s={0.7}><Beetle /></At><At x={350} y={124}><Clock r={64} /></At></>,
  },
  {
    slug: "a-report-somebody-can-repeat", title: "Write a report somebody else can repeat", date: "2026-12-25",
    summary: "The best report is dull. A stranger follows it, step by step, and sees what you saw.",
    body: [
      "A report has one job. Somebody who has never met you should follow it and reach the same result. If they cannot, the rest does not matter, however clever the finding was.",
      { h: "Start with the result" },
      "“Changing one number in the export request returns another company’s file.” That sentence says what happens and who it hurts. Leave guesses about the code for later, or leave them out. A wrong guess sends the team to the wrong place.",
      { h: "Then the steps" },
      { list: ["Number them. One action to a step.", "Say which accounts you used, and use ones you own.", "Copy the exact address and the exact value you changed.", "Say what you expected, and what you got instead."] },
      { h: "Stop early" },
      "Once you have shown that the door opens, do not walk through it. One record is proof. A thousand records is a second problem, and this time you caused it. If you saw somebody’s data by accident, say so in the report and do not keep it.",
      { h: "Read it once as a stranger" },
      "Before you send it, follow your own steps from a clean browser. You will find the one you forgot, because it was the one you did without thinking.",
    ],
    sources: ["owasp", "cert"],
    art: <><At x={110} y={60} s={1.05}><Sheets /></At><At x={270} y={56}><Frame w={150} h={130}><Line d="M22 66H120M22 90H96" /></Frame></At></>,
  },
  {
    slug: "why-we-lock-it-first", title: "Why the report locks before it leaves", date: "2026-12-25",
    summary: "A list of unfixed holes is worth stealing. So we built a place that cannot read its own list.",
    body: [
      "Think about what a disclosure service holds: working instructions for breaking into its customers, gathered in one place, before anything is fixed. Few databases are more useful to a thief.",
      "The usual answer is to guard that database well. We wanted a second answer for the day the guard fails: the database should be of little use to whoever takes it.",
      { h: "The lock is in the browser" },
      "The researcher’s browser encrypts the title, the text and the files for the team’s keys, and sends us only the result. The format is OpenPGP, an open standard, so nobody has to trust a recipe we made up.",
      { h: "What it costs" },
      { list: ["We cannot search inside reports for you.", "We cannot reset a lost passphrase or rebuild a lost recovery file.", "A few facts stay readable, such as the system, the severity and the dates. Without them we could not sort a queue or warn about a deadline."] },
      { h: "What it does not solve" },
      "Your browser runs the page we send it, so you still trust us to send an honest page. A sealed report does not help on an infected computer either. Both limits are listed on our Security page, because a promise is only useful when you can see where it ends.",
    ],
    sources: ["openpgp", "securitytxt"],
    art: <><At x={76} y={50}><Frame w={200} h={150}><Line d="M24 70H140M24 96H170M24 122H110" /></Frame></At><At x={350} y={138} s={0.7}><Jar sealed><At y={50} r={18}><Beetle /></At></Jar></At><At x={236} y={170} s={0.4}><Glass /></At></>,
  },
];

const wordsIn = (a: Article) => a.body.map((b) => (typeof b === "string" ? b : "h" in b ? b.h : b.list.join(" "))).join(" ").split(/\s+/).length;
/** At 200 words a minute, rounded up. */
export const minutes = (a: Article) => Math.ceil(wordsIn(a) / 200);
export const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const articleOf = (slug: string) => ARTICLES.find((a) => a.slug === slug);
