"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ProgramMissing } from "@/components/intake/ReportForm";
import { ProgramAcknowledgments } from "@/components/programs/ProgramAcknowledgments";
import { ProgramContact } from "@/components/programs/ProgramContact";
import { ProgramHero } from "@/components/programs/ProgramHero";
import { ProgramLimits } from "@/components/programs/ProgramLimits";
import styles from "@/components/programs/page.module.css";
import { ProgramScopeTables } from "@/components/programs/ProgramScopeTables";
import { SectionBar } from "@/components/programs/SectionBar";
import { StandardTerms } from "@/components/programs/StandardTerms";
import { SecurityTxtVerificationCard } from "@/components/programs/SecurityTxtVerificationCard";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { SitePage } from "@/components/site/SitePage";
import { Note } from "@/components/ui/Bits";
import { usesStandardTerms } from "@/lib/safe-harbor";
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

  const isPublic = program.visibility === "PUBLIC";
  const report = program.submissionsPaused ? undefined : `/programs/${encodeURIComponent(program.slug)}/report`;
  const parts = [
    { id: "scope", label: "Scope" },
    { id: "rules", label: "Rules" },
    { id: "response-times", label: "What to expect" },
    ...(program.contactEmail ? [{ id: "contact", label: "Contact", narrow: true }] : []),
    ...(isPublic ? [{ id: "acknowledgments", label: "Acknowledgments" }] : []),
  ];
  return (
    <SitePage wide>
      <ProgramHero program={program} report={report} />
      <SectionBar parts={parts} />
      <div className={`u-wrap ${styles.body}`}>
        {program.submissionsPaused && <div className={styles.note}><Note kind="wait" title="New reports are paused.">Reports already sent are still being handled.</Note></div>}
        {!isPublic && <div className={styles.note}><Note kind="lock" title="A private program">Only researchers it invited can see this page. Do not share what is on it.</Note></div>}
        <div className={styles.columns}>
          <div className={styles.parts}>
            <ProgramScopeTables inScope={program.inScope ?? []} outOfScope={program.outOfScope ?? []} />
            <section id="rules">
              <h2>Their rules</h2>
              <div className={styles.prose}>{usesStandardTerms(program.policyMarkdown) ? <StandardTerms /> : program.policyMarkdown ? <SafeMarkdown content={program.policyMarkdown} /> : <p className="u-soft">This program has not published its rules yet. Ask before you test anything.</p>}</div>
            </section>
            <ProgramLimits targets={program.targets ?? []} />
          </div>
          {(program.contactEmail || isPublic) && (
            <aside className={styles.aside} aria-label="Contact and key">
              {program.contactEmail && <ProgramContact email={program.contactEmail} report={report} />}
              {isPublic && <SecurityTxtVerificationCard slug={program.slug} />}
            </aside>
          )}
        </div>
        {isPublic && <div className={styles.thanks}><ProgramAcknowledgments slug={program.slug} organizationName={program.organization?.name || program.name} report={report} /></div>}
      </div>
    </SitePage>
  );
}
