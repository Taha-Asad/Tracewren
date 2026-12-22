import { LearnPage } from "@/components/learn/LearnPage";
import { TEAM_STEPS } from "@/components/learn/steps";

export const metadata = { title: "Learn: for teams" };

export default function Page() {
  return <LearnPage side="team" title="From open inbox to proven fix." steps={TEAM_STEPS} ready={{ text: "Setting up takes seven steps.", label: "Start a program", href: "/workspace/new" }} />;
}
