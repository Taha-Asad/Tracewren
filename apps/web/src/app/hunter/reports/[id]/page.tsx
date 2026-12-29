import { HunterReport } from "@/components/guest/HunterReport";
import { SitePage } from "@/components/site/SitePage";

export const metadata = { title: "Your report" };

export default function HunterReportPage() {
  return <SitePage footer={false}><HunterReport /></SitePage>;
}
