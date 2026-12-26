"use client";

import { useEffect, useState } from "react";
import { shortDate } from "@/lib/report-words";
import { Breaks } from "@/components/ui/Breaks";
import { ButtonLink } from "@/components/ui/Button";
import { Mark } from "@/components/ui/Icon";
import styles from "./programs.module.css";

interface Thanks { name: string; acknowledgedAt: string }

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
  const some = thanks && thanks.length > 0;
  return (
    <section id="acknowledgments" className={`on-deep ${styles.wall}`} data-testid="program-acknowledgments">
      <div className={styles.wallWords}>
        <h2>Acknowledgments</h2>
        <p>{some ? `${organizationName} thanks these researchers for reports that led to a fix.` : thanks === null ? "The list could not be loaded." : `Researchers that ${organizationName} publicly thanks are listed here. No one has been listed yet.`}</p>
      </div>
      {/* The names hang on wires, and the wren sits on the first one. */}
      <div className={styles.wires}>
        <Mark size={92} />
        {some && <ul>{thanks.map((t) => <li key={`${t.name} ${t.acknowledgedAt}`}><strong><Breaks text={t.name} /></strong><small>{shortDate(t.acknowledgedAt)}</small></li>)}</ul>}
        {report && <p className={styles.next}><span>{some ? "Your name could be next." : "Yours could be the first name."}</span><ButtonLink href={report} icon="lock">Report a problem</ButtonLink></p>}
      </div>
    </section>
  );
}
