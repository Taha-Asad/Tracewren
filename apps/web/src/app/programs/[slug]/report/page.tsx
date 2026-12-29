"use client";

import { useParams } from "next/navigation";
import { ReportForm } from "@/components/intake/ReportForm";
import { SitePage } from "@/components/site/SitePage";

export default function ReportPage() {
  const params = useParams<{ slug: string }>();
  return <SitePage footer={false}><ReportForm slug={params?.slug || ""} /></SitePage>;
}
