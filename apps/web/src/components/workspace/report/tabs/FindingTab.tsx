"use client";

import { Figure } from "@/components/figures/Figure";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { BRAND } from "@/lib/brand";
import { readableReportBody } from "@/lib/report-body";
import { useKeySession, type SealedText } from "../../key-session";
import type { ReportItem } from "../../types";
import { FilesPanel } from "./FilesPanel";
import styles from "../report.module.css";
import { Loading } from "@/components/ui/Loading";

export function SealedPanel({ what }: { what: string }) {
  const { askToUnlock } = useKeySession();
  return (
    <section className={`u-panel ${styles.sealed}`}>
      <Figure name="seal" width={220} />
      <div><h2 style={{ fontSize: "var(--type-h3)" }}>{what} is sealed.</h2><p className="u-soft">Only people with a key can open it. {BRAND} cannot.</p><Button size="lg" icon="unlock" onClick={askToUnlock}>Unlock to read</Button></div>
    </section>
  );
}

export const NotForYourKey = () => <Note kind="wait" title="This is not sealed to the key you opened.">Ask the owner to re-seal the report for you, or unlock with a different key.</Note>;

export function FindingTab({ report, body, organizationId, canWrite }: { report: ReportItem; body: SealedText; organizationId: string; canWrite: boolean }) {
  return (
    <>
      {body.state === "locked" && <SealedPanel what="This report" />}
      {body.state === "opening" && <Loading>Opening the report on this device</Loading>}
      {body.state === "unreadable" && <NotForYourKey />}
      {body.state === "plain" && <section className={`u-panel ${styles.finding}`} aria-labelledby="finding-title"><h2 id="finding-title" className="u-sr">The finding</h2><SafeMarkdown content={readableReportBody(body.text)} /></section>}
      <FilesPanel report={report} organizationId={organizationId} canWrite={canWrite} />
    </>
  );
}
