import { GuestReport } from "@/components/guest/GuestReport";
import { SitePage } from "@/components/site/SitePage";

export const metadata = { title: "Your report" };

export default function GuestReportTrackPage() {
  return <SitePage footer={false}><GuestReport /></SitePage>;
}
