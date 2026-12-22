import { SitePage } from "@/components/site/SitePage";
import { CvssCalculatorWidget } from "@/components/workspace/CvssCalculatorWidget";

export const metadata = { title: "Severity calculator", description: "Answer eight questions to get a CVSS 3.1 base score." };

export default function SeverityCalculatorPage() {
  return (
    <SitePage>
      <h1>How serious is it?</h1>
      <p className="u-lead u-soft" style={{ maxWidth: "58ch", margin: "14px 0 32px" }}>Answer eight questions about what an attacker needs and what they get. The score follows the CVSS 3.1 standard.</p>
      <div className="u-panel"><CvssCalculatorWidget /></div>
    </SitePage>
  );
}
