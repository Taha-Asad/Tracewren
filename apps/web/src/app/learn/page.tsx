import { LearnPage } from "@/components/learn/LearnPage";
import { RESEARCHER_STEPS } from "@/components/learn/steps";

export const metadata = { title: "Learn: for researchers" };

export default function Page() {
  return <LearnPage side="researcher" title="From first finding to proven fix." steps={RESEARCHER_STEPS} ready={{ text: "Reporting needs no account.", label: "Find a program", href: "/programs" }} />;
}
