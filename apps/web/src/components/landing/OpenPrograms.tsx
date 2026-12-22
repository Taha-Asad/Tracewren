"use client";

import { useEffect, useState } from "react";
import { ProgramRows, AssetArt } from "@/components/programs/ProgramRows";
import { ButtonLink } from "@/components/ui/Button";
import { loadPublicPrograms, type AssetKind, type PublicProgram } from "@/lib/public-programs";
import styles from "./landing.module.css";

const SAMPLES: Array<[string, AssetKind, string]> = [["Northstar Labs", "web", "Web app and public API"], ["Larkspur Pay", "mobile", "Android and iOS apps"], ["Orbitkit", "api", "Public API v2"], ["Fieldnote", "desktop", "Desktop client"]];

/** Real programs when there are any; otherwise labelled samples that do not pretend to be links. */
export function OpenPrograms() {
  const [programs, setPrograms] = useState<PublicProgram[]>([]);
  useEffect(() => {
    let live = true;
    loadPublicPrograms().then((p) => { if (live && p) setPrograms(p.slice(0, 5)); });
    return () => { live = false; };
  }, []);
  return (
    <section className={`${styles.section} ${styles.sheet}`}>
      <div className="u-wrap">
        <div className="u-row" style={{ justifyContent: "space-between", alignItems: "flex-end", marginBottom: 32 }}>
          <h2 style={{ fontSize: "var(--type-h1)" }}>Programs open for testing</h2>
          <ButtonLink href="/programs" kind="plain" trail="arrow">See all programs</ButtonLink>
        </div>
        {programs.length > 0 ? <ProgramRows programs={programs} /> : (
          <ul className={styles.programs}>
            {SAMPLES.map(([name, kind, what]) => (
              <li key={name} className={styles.program}><AssetArt kind={kind} width={112} /><h3>{name}</h3><span className="u-soft">{what}</span><span><small>Sample</small>Not a real program</span><span /></li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
