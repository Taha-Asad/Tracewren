"use client";

import { useState } from "react";
import { TrayEmpty } from "@/components/art/TrayEmpty";
import { AssetArt } from "@/components/programs/ProgramRows";
import { Note, StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { assetKind } from "@/lib/public-programs";
import { CreateProgramModal } from "../modals/CreateProgramModal";
import { ProgramSecurityTxtPanel } from "../security-txt/ProgramSecurityTxtPanel";
import type { Membership } from "../types";
import type { WorkspaceData } from "../use-workspace";
import styles from "./views.module.css";

export function ProgramsView({ org, data }: { org: Membership; data: WorkspaceData }) {
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const isOwner = org.role === "ORG_OWNER";
  const add = isOwner && <Button icon="plus" onClick={() => setCreating(true)}>New program</Button>;

  return (
    <>
      <div className={styles.top}><h1>Programs</h1>{data.programs.length > 0 && add}</div>
      {created && <div style={{ marginBottom: 20 }}><Note kind="ok" title={`${created} is open.`}>Researchers can report to it now.</Note></div>}
      {data.programsFailed && <Note kind="bad" title="Programs could not be loaded" action={<Button kind="quiet" onClick={() => void data.refresh()}>Try again</Button>} />}
      {data.loaded && !data.programsFailed && data.programs.length === 0 && (
        <StatePanel art={<TrayEmpty width={340} />} title="No programs yet." actions={add}>{isOwner ? "A program says what may be tested, and gives researchers a place to report." : "Only the workspace owner can open a program."}</StatePanel>
      )}
      <div className={styles.programs}>
        {data.programs.map((p) => (
          <article key={p.id} className={`u-panel ${styles.program}`}>
            <AssetArt kind={assetKind({ name: p.name, inScope: p.inScope })} width={150} />
            <div>
              <h2>{p.name}</h2>
              <div className={styles.counts}><span>{p.visibility === "PUBLIC" ? "Public" : "Invite only"}</span><span>{p.activeReportsCount} open {p.activeReportsCount === 1 ? "report" : "reports"}</span><span>{p.defendersCount} {p.defendersCount === 1 ? "defender" : "defenders"}</span></div>
              <div className={styles.scopeList}>{p.inScope.length ? p.inScope.map((a) => <span key={a} className="u-chip u-mono u-break">{a}</span>) : <span className="u-soft">Nothing is listed as in scope.</span>}</div>
              <ProgramSecurityTxtPanel orgId={org.organizationId} programId={p.id} programSlug={p.slug} visibility={p.visibility} canSign={isOwner} />
            </div>
            {p.visibility === "PUBLIC" && <ButtonLink kind="quiet" href={`/programs/${encodeURIComponent(p.slug)}`}>Public page</ButtonLink>}
          </article>
        ))}
      </div>
      <CreateProgramModal opened={creating} onClose={() => setCreating(false)} organizationId={org.organizationId} onCreated={(p) => { setCreated(p.name); void data.refresh(); }} />
    </>
  );
}
