"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ProgramMissing } from "@/components/intake/ReportForm";
import styles from "@/components/intake/intake.module.css";
import { ProgramAcknowledgments } from "@/components/programs/ProgramAcknowledgments";
import { ProgramContact } from "@/components/programs/ProgramContact";
import { ProgramLimits } from "@/components/programs/ProgramLimits";
import programs from "@/components/programs/programs.module.css";
import { ProgramScopeTables } from "@/components/programs/ProgramScopeTables";
import { SecurityTxtVerificationCard } from "@/components/programs/SecurityTxtVerificationCard";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { SitePage } from "@/components/site/SitePage";
import { Note } from "@/components/ui/Bits";
import { ButtonLink } from "@/components/ui/Button";
import { openProgram } from "@/lib/open-program";
import type { PublicProgram } from "@/lib/public-programs";
import { Loading } from "@/components/ui/Loading";

export default function ProgramPage() {
  const slug = useParams<{ slug: string }>()?.slug || "";
  const [program, setProgram] = useState<PublicProgram | null | undefined>(undefined);

  useEffect(() => {
    if (!slug) return;
    let live = true;
    void openProgram(slug).then((found) => { if (live) setProgram(found?.program ?? null); });
    return () => { live = false; };
  }, [slug]);

  if (program === undefined) return <SitePage><Loading>Opening the program</Loading></SitePage>;
  if (!program) return <SitePage><ProgramMissing /></SitePage>;

  const org = program.organization;
  const report = `/programs/${encodeURIComponent(program.slug)}/report`;
  return (
    <SitePage>
      <section className={styles.hero}>
        <div>
          <h1>{program.name}</h1>
          <p className="u-lead u-soft">{org?.name && org.name !== program.name ? `Run by ${org.name}. ` : ""}{org?.domainVerified && org.domain ? `They have proven that ${org.domain} is theirs.` : "They have not proven a domain yet, so check who you are writing to."}</p>
          {program.submissionsPaused && <Note kind="wait" title="New reports are paused.">Reports already sent are still being handled.</Note>}
          <div className="u-row">{!program.submissionsPaused && <ButtonLink href={report} size="lg" icon="lock">Report a problem</ButtonLink>}<ButtonLink href="/learn" size="lg" kind="quiet">How reporting works</ButtonLink></div>
        </div>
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
          {program.visibility === "PUBLIC" ? <SecurityTxtVerificationCard slug={program.slug} /> : <Note kind="lock" title="A private program">Only researchers it invited can see this page. Do not share what is on it.</Note>}
          <ProgramLimits targets={program.targets ?? []} />
        </div>
      </div>
      <div className={programs.people}>
        {program.contactEmail && <ProgramContact email={program.contactEmail} report={program.submissionsPaused ? undefined : report} />}
        {program.visibility === "PUBLIC" && <ProgramAcknowledgments slug={program.slug} organizationName={org?.name || program.name} report={program.submissionsPaused ? undefined : report} />}
      </div>
    </SitePage>
  );
}
