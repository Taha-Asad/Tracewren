import type { ReactNode } from "react";
import { Figure } from "@/components/figures/Figure";

export interface LearnStep {
  title: string;
  text: string;
  art: (width: number) => ReactNode;
  /** Where the step happens in the product, when it can be opened without a report. */
  link?: { label: string; href: string };
}

export const RESEARCHER_STEPS: LearnStep[] = [
  { title: "Find where to report", text: "Search for the company. Read what you may test before you start.", art: (w) => <Figure name="empty" width={w} />, link: { label: "Search programs", href: "/programs" } },
  { title: "Write it so they can repeat it", text: "One title, the steps, and what you saw. Your draft stays in your browser.", art: (w) => <Figure name="write" width={w} />, link: { label: "Show me how", href: "/learn/write-a-report" } },
  { title: "Seal it and save your way back", text: "The report locks before it leaves. Keep the recovery file somewhere safe.", art: (w) => <Figure name="recovery" width={w} />, link: { label: "Get back to a report", href: "/report/restore" } },
  { title: "Answer questions", text: "The team writes to you in one thread. You can stay anonymous.", art: (w) => <Figure name="mail" width={w} /> },
  { title: "Test the fix", text: "Run your steps again and say what you saw. Only then is it verified.", art: (w) => <Figure name="verified" width={w} /> },
];

export const TEAM_STEPS: LearnStep[] = [
  { title: "Open your program", text: "Prove your domain, make your key and publish what may be tested.", art: (w) => <Figure name="domain" width={w} />, link: { label: "Start setup", href: "/workspace/new" } },
  { title: "Unlock and read", text: "Your passphrase opens reports on your device, nowhere else.", art: (w) => <Figure name="unseal" width={w} /> },
  { title: "Score it together", text: "Answer eight questions. The researcher sees your score and your reason.", art: (w) => <Figure name="queue" width={w} />, link: { label: "Try the calculator", href: "/cvss" } },
  { title: "Pick the commit that fixes it", text: "Choose from your recent commits, then say when it went live.", art: (w) => <Figure name="commit" width={w} /> },
  { title: "Wait for the proof", text: "The researcher tests the live version. If it still fails, it comes back.", art: (w) => <Figure name="retestFailed" width={w} /> },
];
