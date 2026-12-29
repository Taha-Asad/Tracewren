"use client";

import { useEffect, useState } from "react";
import { ProgramRows } from "@/components/programs/ProgramRows";
import { ButtonLink } from "@/components/ui/Button";
import { loadPublicPrograms, type PublicProgram } from "@/lib/public-programs";
import styles from "./landing.module.css";

/** The newest public programs. The section is left out until there is one to show. */
export function OpenPrograms() {
  const [programs, setPrograms] = useState<PublicProgram[]>([]);
  useEffect(() => {
    let live = true;
    loadPublicPrograms().then((p) => { if (live && p) setPrograms(p.slice(0, 5)); });
    return () => { live = false; };
  }, []);
  if (programs.length === 0) return null;
  return (
    <section className={`u-wrap ${styles.section}`}>
      <div className={`u-row u-between ${styles.programsHead}`}><h2>Programs open for testing</h2><ButtonLink href="/programs" kind="plain" trail="arrow">All programs</ButtonLink></div>
      <ProgramRows programs={programs} />
    </section>
  );
}
