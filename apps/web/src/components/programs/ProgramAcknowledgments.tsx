"use client";

import { useEffect, useMemo, useState } from "react";
import type { Thanks } from "@/lib/thanks-graph";
import { contributors } from "@/lib/contributors";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { AllContributors, TopContributors } from "./Contributors";
import { ThanksGraph } from "./ThanksGraph";
import styles from "./thanks.module.css";

/**
 * Target of the signed security.txt `Acknowledgments:` directive (FR-2.1): `/programs/<slug>#acknowledgments`.
 * A name is here only when the researcher asked for it and the program agreed (G-25).
 */
export function ProgramAcknowledgments({ slug, organizationName, report }: { slug: string; organizationName: string; /** Where to report, unless the program is paused. */ report?: string }) {
  const [thanks, setThanks] = useState<Thanks[] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void fetch(`/api/v1/public/programs/${encodeURIComponent(slug)}/acknowledgments`)
      .then(async (res) => (res.ok ? ((await res.json()) as Thanks[]) : null))
      .catch(() => null)
      .then((rows) => { if (live) setThanks(Array.isArray(rows) ? rows : null); });
    return () => { live = false; };
  }, [slug]);
  const people = useMemo(() => contributors(thanks ?? []), [thanks]);
  const some = people.length > 0;
  return (
    <section id="acknowledgments" className={styles.thanks} data-testid="program-acknowledgments">
      <header>
        <h2>Acknowledgments</h2>
        <p>{some ? `${organizationName} thanks these researchers for reports that led to a fix.` : thanks === null ? "The list could not be loaded." : thanks === undefined ? "Loading the list." : `Researchers that ${organizationName} publicly thanks are listed here. No one has been listed yet.`}</p>
      </header>
      {thanks && some && (
        <>
          <div className={styles.split}><ThanksGraph thanks={thanks} /><TopContributors people={people} /></div>
          <AllContributors people={people} />
        </>
      )}
      {report && (
        <div className={styles.next}>
          <span className={styles.empty} aria-hidden="true"><Icon name="user" size={34} /></span>
          <div>
            <h3>{some ? "Your name could be next." : "Yours could be the first name."}</h3>
            <p>Report a problem, and once it is fixed, ask to be named here.</p>
          </div>
          <ButtonLink href={report} size="lg" icon="lock">Report a problem</ButtonLink>
        </div>
      )}
    </section>
  );
}
