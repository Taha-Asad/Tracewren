"use client";

import { useEffect, useState } from "react";
import { shortDate } from "@/lib/report-words";
import styles from "@/components/intake/intake.module.css";

interface Thanks { name: string; acknowledgedAt: string }

/**
 * Target of the signed security.txt `Acknowledgments:` directive (FR-2.1): `/programs/<slug>#acknowledgments`.
 * A name is here only when the researcher asked for it and the program agreed (G-25).
 */
export function ProgramAcknowledgments({ slug, organizationName }: { slug: string; organizationName: string }) {
  const [thanks, setThanks] = useState<Thanks[] | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void fetch(`/api/v1/public/programs/${encodeURIComponent(slug)}/acknowledgments`)
      .then(async (res) => (res.ok ? ((await res.json()) as Thanks[]) : null))
      .catch(() => null)
      .then((rows) => { if (live) setThanks(Array.isArray(rows) ? rows : null); });
    return () => { live = false; };
  }, [slug]);
  return (
    <section id="acknowledgments" className="u-stack" data-testid="program-acknowledgments" style={{ scrollMarginTop: 110 }}>
      <h2 style={{ fontSize: "var(--type-h4)" }}>Acknowledgments</h2>
      {thanks && thanks.length > 0 ? (
        <>
          <p className="u-sm u-soft">{organizationName} thanks these researchers for reports that led to a fix.</p>
          <ul className={styles.thanks}>{thanks.map((t) => <li key={`${t.name} ${t.acknowledgedAt}`}><strong className="u-break">{t.name}</strong><small>{shortDate(t.acknowledgedAt)}</small></li>)}</ul>
        </>
      ) : (
        <p className="u-sm u-soft">{thanks === null ? "The list could not be loaded." : `Researchers that ${organizationName} publicly thanks are listed here. No one has been listed yet.`}</p>
      )}
    </section>
  );
}
