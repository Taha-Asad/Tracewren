"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ProgramMissing } from "@/components/intake/ReportForm";
import styles from "@/components/intake/intake.module.css";
import { ProgramAcknowledgments } from "@/components/programs/ProgramAcknowledgments";
import { AssetArt } from "@/components/programs/ProgramRows";
import { ProgramScopeTables } from "@/components/programs/ProgramScopeTables";
import { SecurityTxtVerificationCard } from "@/components/programs/SecurityTxtVerificationCard";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { SitePage } from "@/components/site/SitePage";
import { Pairs } from "@/components/ui/Bits";
import { ButtonLink } from "@/components/ui/Button";
import { assetKind, type PublicProgram } from "@/lib/public-programs";

export default function ProgramPage() {
  const slug = useParams<{ slug: string }>()?.slug || "";
  const [program, setProgram] = useState<PublicProgram | null | undefined>(undefined);

  useEffect(() => {
    if (!slug) return;
    let live = true;
    fetch(`/api/v1/public/programs/${encodeURIComponent(slug)}`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((data) => { if (live) setProgram(data?.id ? data : null); });
    return () => { live = false; };
  }, [slug]);

  if (program === undefined) return <SitePage><p role="status" className="u-panel">Opening the program</p></SitePage>;
  if (!program) return <SitePage><ProgramMissing /></SitePage>;

  const org = program.organization;
  const report = `/programs/${encodeURIComponent(program.slug)}/report`;
  return (
    <SitePage>
      <section className={styles.hero}>
        <div>
          <h1>{program.name}</h1>
          <p className="u-lead u-soft">{org?.name && org.name !== program.name ? `Run by ${org.name}. ` : ""}{org?.domainVerified && org.domain ? `They have proven that ${org.domain} is theirs.` : "They have not proven a domain yet, so check who you are writing to."}</p>
          <div className="u-row"><ButtonLink href={report} size="lg" icon="lock">Report a problem</ButtonLink><ButtonLink href="/learn" size="lg" kind="quiet">How reporting works</ButtonLink></div>
        </div>
        <AssetArt kind={assetKind(program)} width={260} />
      </section>
      <div className={styles.policy}>
        <div>
          <ProgramScopeTables inScope={program.inScope ?? []} outOfScope={program.outOfScope ?? []} />
          <section className="u-panel u-stack">
            <h2 style={{ fontSize: "var(--type-h3)" }}>Their rules</h2>
            {program.policyMarkdown ? <SafeMarkdown content={program.policyMarkdown} /> : <p className="u-soft">This program has not published its rules yet. Ask before you test anything.</p>}
          </section>
        </div>
        <div>
          <SecurityTxtVerificationCard slug={program.slug} />
          <section className="u-stack">
            <h2 style={{ fontSize: "var(--type-h4)" }}>What to expect</h2>
            <Pairs rows={[["Critical", "Reply in 48 hours, fix in 14 days"], ["High", "Reply in 72 hours, fix in 30 days"], ["Medium", "Reply in 7 days, fix in 90 days"], ["Low", "Reply in 14 days, fix in 180 days"]]} />
            <p className="u-sm u-soft">These targets are the same for every program. Rewards, if any, are set and paid by the program.</p>
          </section>
          <ProgramAcknowledgments organizationName={org?.name || program.name} />
        </div>
      </div>
    </SitePage>
  );
}
