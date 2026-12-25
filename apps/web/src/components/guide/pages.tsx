import type { ReactNode } from "react";
import { At, Beetle, Clock, Commits, Frame, Glass, Jar, Key, Line, Padlock, Roll, Sheets, Sights, Tiles, Wren } from "@/components/landing/comic/ink";

export interface GuidePage {
  title: string;
  part?: "For researchers" | "For teams";
  /** Address of the page, for links such as /guide#teams. */
  anchor?: string;
  text?: string;
  points?: string[];
  terms?: Array<[string, string]>;
  link?: { label: string; href: string };
  art?: ReactNode;
}

/** The pages between the two covers. Odd places are left pages, even places right pages. Every point describes something the product does. */
export const PAGES: GuidePage[] = [
  { title: "What’s inside" },
  {
    title: "Five words first", anchor: "words",
    terms: [["Program", "A team’s page that says what you may test."], ["Report", "One problem, written so somebody else can repeat it."], ["Seal", "Locking the report so only the team’s keys open it."], ["Retest", "Trying the same steps again after the fix."], ["Recovery file", "A guest’s only way back to a report."]],
  },
  {
    title: "Find the right door", part: "For researchers", anchor: "researchers", text: "Look the company up before you test anything.",
    points: ["Read which systems you may test.", "Stay out of everything that is not listed.", "Compare the key here with the one on their own site."], link: { label: "Search programs", href: "/programs" },
    art: <><At x={110} y={30}><Frame w={250} h={170}><Line at={0.1} d="M24 74H150M24 104H190M24 134H120" /></Frame></At><At x={318} y={146} s={0.72}><Glass at={0.1} /></At></>,
  },
  {
    title: "Write it to be repeated", part: "For researchers", text: "A stranger should reach the same result with your words alone.",
    points: ["Say what happens first, then who it hurts.", "Number the steps.", "Use test accounts you own, and name them."], link: { label: "Practise with a sample", href: "/learn/write-a-report" },
    art: <><At x={150} y={56} s={1.1}><Sheets /></At><At x={372} y={150} s={0.6} r={24}><Beetle at={0.2} /></At></>,
  },
  {
    title: "Seal it", part: "For researchers", text: "Sending locks the report in your browser. We only ever receive the locked copy.",
    points: ["No account is needed.", "The system, the kind of problem and the score stay readable, so choose them with care.", "Attached files are locked too."], link: { label: "What we can read", href: "/security" },
    art: <At x={240} y={132} s={0.76}><Jar sealed><At y={50} r={18}><Beetle at={0.2} /></At></Jar></At>,
  },
  {
    title: "Save your way back", part: "For researchers", text: "Guests choose a passphrase and save one small file.",
    points: ["Keep the file and the passphrase in two different places.", "We cannot make you a new one.", "Open it here to read answers and test the fix."], link: { label: "Get back to a report", href: "/report/restore" },
    art: <><At x={110} y={20} s={0.74}><Roll w={150} h={210} /></At><At x={276} y={130} s={0.7} r={-10}><Key at={0.1} /></At></>,
  },
  {
    title: "Answer questions", part: "For researchers", text: "The team writes to you in one thread on the report.",
    points: ["Messages are sealed like the report.", "You can stay anonymous.", "You see the score they gave and the reason."],
    art: <><At x={96} y={36}><Frame w={200} h={130}><Line at={0.1} d="M24 70H150M24 96H110" /></Frame></At><At x={214} y={104}><Frame w={190} h={110}><Line at={0.2} d="M24 66H140M24 88H100" /></Frame></At></>,
  },
  {
    title: "Test the fix", part: "For researchers", text: "Run your own steps again on the live system. Only then is it verified.",
    points: ["If the bug is gone, say so and the report can close.", "If it is still there, say that. The report goes back to the team.", "Both answers stay on the record."],
    art: <><At x={240} y={120} s={1.05}><Sights r={86} /></At><At x={240} y={120} s={0.9}><Beetle caught at={0.1} /></At></>,
  },
  {
    title: "Open your program", part: "For teams", anchor: "teams", text: "Setup takes seven steps. Have your domain’s DNS and an authenticator app at hand.",
    points: ["Prove that the domain is yours.", "Make your key and choose a passphrase.", "List exactly what may be tested."], link: { label: "Start a program", href: "/workspace/new" },
    art: <><At x={120} y={64}><Tiles rows={[1, 3, 4, 4]} /></At><At x={330} y={140} s={1.3}><Padlock at={0.1} /></At></>,
  },
  {
    title: "Unlock and read", part: "For teams", text: "Your passphrase opens reports on your own device and nowhere else.",
    points: ["Everybody uses their own key.", "It locks itself after 15 minutes without use.", "Keep the recovery key offline, away from the everyday ones."],
    art: <><At x={92} y={110} s={0.8}><Key /></At><At x={372} y={132} s={0.68}><Jar lid={36} at={0.1} /></At></>,
  },
  {
    title: "Score it together", part: "For teams", text: "Eight plain questions give a score from 0 to 10, and the score sets the clock.",
    points: ["Critical: reply in 48 hours, fix in 14 days.", "High: reply in 72 hours, fix in 30 days.", "Write down why. The researcher reads it."], link: { label: "Try the calculator", href: "/cvss" },
    art: <><At x={180} y={124}><Clock r={84} /></At><At x={352} y={130} s={0.8} r={90}><Beetle at={0.15} /></At></>,
  },
  {
    title: "Link the fix", part: "For teams", text: "Point to the commit that fixes it, then say when it went live.",
    points: ["Pick it from your recent commits.", "We check that the commit is in your code.", "A retest only starts once the fix is live."],
    art: <><At x={170} y={28}><Commits /></At><At x={270} y={62}><Frame w={150} h={120}><Line at={0.1} d="M24 68H110M24 92H90" /></Frame></At></>,
  },
  {
    title: "Wait for the proof", part: "For teams", text: "The person who found it tests it again.",
    points: ["If it passes, the report closes as verified.", "If it fails, it comes back to you with the reason.", "If nobody retests, it closes as unverified and stays marked that way."],
    art: <><Line solid d="M150 24H330V216H150Z" /><Line at={0.06} d="M168 42H312V198H168ZM150 24L168 42M330 24L312 42M150 216L168 198M330 216L312 198" /><At x={240} y={118} s={0.72}><Beetle caught at={0.1} /></At></>,
  },
  {
    title: "When it goes wrong", anchor: "help",
    terms: [["I lost my recovery file", "Send a new report and mention the old number. We cannot rebuild the file."], ["It asks for my passphrase again", "Your key locked itself after 15 minutes. Nothing is lost."], ["The two keys do not match", "Do not send. Ask the company through its own website."], ["The fix failed twice", "Link the next commit. Every try is kept."]],
  },
];

export const CoverArt = ({ caught }: { caught?: boolean }) => <svg viewBox="0 0 480 400" aria-hidden="true" focusable="false"><Line d="M40 376H440" /><At x={150} y={250} s={0.86}><Jar sealed><At y={50} r={-16}><Beetle caught={caught} /></At></Jar></At><At x={330} y={376} s={0.5}><Wren flip /></At></svg>;
