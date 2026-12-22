import type { ReactNode } from "react";
import { CommitChain } from "@/components/art/CommitChain";
import { DomainRecord } from "@/components/art/DomainRecord";
import { Email } from "@/components/art/Email";
import { EmptyDrawer } from "@/components/art/EmptyDrawer";
import { KeyHolders } from "@/components/art/KeyHolders";
import { RecoveryKey } from "@/components/art/RecoveryKey";
import { RetestFailed } from "@/components/art/RetestFailed";
import { SealDone } from "@/components/art/SealDone";
import { TrayFull } from "@/components/art/TrayFull";
import { VerifiedFix } from "@/components/art/VerifiedFix";

export interface LearnStep {
  title: string;
  text: string;
  art: (width: number) => ReactNode;
  /** Where the step happens in the product, when it can be opened without a report. */
  link?: { label: string; href: string };
}

export const RESEARCHER_STEPS: LearnStep[] = [
  { title: "Find where to report", text: "Search for the company. Read what you may test before you start.", art: (w) => <EmptyDrawer width={w} />, link: { label: "Search programs", href: "/programs" } },
  { title: "Write it so they can repeat it", text: "One title, the steps, and what you saw. Your draft stays in your browser.", art: (w) => <Email width={w} />, link: { label: "Show me how", href: "/learn/write-a-report" } },
  { title: "Seal it and save your way back", text: "The report locks before it leaves. Keep the recovery file somewhere safe.", art: (w) => <RecoveryKey width={w} />, link: { label: "Get back to a report", href: "/report/restore" } },
  { title: "Answer questions", text: "The team writes to you in one thread. You can stay anonymous.", art: (w) => <KeyHolders width={w} /> },
  { title: "Test the fix", text: "Run your steps again and say what you saw. Only then is it verified.", art: (w) => <VerifiedFix width={w} /> },
];

export const TEAM_STEPS: LearnStep[] = [
  { title: "Open your program", text: "Prove your domain, make your key and publish what may be tested.", art: (w) => <DomainRecord width={w} />, link: { label: "Start setup", href: "/workspace/new" } },
  { title: "Unlock and read", text: "Your passphrase opens reports on your device, nowhere else.", art: (w) => <SealDone width={w} /> },
  { title: "Score it together", text: "Answer eight questions. The researcher sees your score and your reason.", art: (w) => <TrayFull width={w} />, link: { label: "Try the calculator", href: "/cvss" } },
  { title: "Pick the commit that fixes it", text: "Choose from your recent commits, then say when it went live.", art: (w) => <CommitChain width={w} /> },
  { title: "Wait for the proof", text: "The researcher tests the live version. If it still fails, it comes back.", art: (w) => <RetestFailed width={w} /> },
];
