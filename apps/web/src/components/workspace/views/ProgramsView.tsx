"use client";

import { useState } from "react";
import { Figure } from "@/components/figures/Figure";
import { Note, StatePanel, Status } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EditProgramModal } from "../modals/EditProgramModal";
import { CreateProgramModal } from "../modals/CreateProgramModal";
import { ProgramSecurityTxtPanel } from "../security-txt/ProgramSecurityTxtPanel";
import type { Membership, ProgramItem } from "../types";
import type { WorkspaceData } from "../use-workspace";
import { PageHead } from "./PageHead";
import styles from "./views.module.css";
import { Loading } from "@/components/ui/Loading";

export function ProgramsView({ org, data }: { org: Membership; data: WorkspaceData }) {
  const [creating, setCreating] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [editing, setEditing] = useState<ProgramItem | null>(null);
  const [created, setCreated] = useState<string | null>(null);
  const [bannerProblem, setBannerProblem] = useState<string | null>(null);
  const isOwner = org.role === "ORG_OWNER";
  const canEdit = isOwner || org.role === "ORG_ADMIN";
  const add = isOwner && <Button icon="plus" onClick={() => setCreating(true)}>New program</Button>;

  return (
    <>
      <PageHead title="Programs" action={data.programs.length > 0 && add}>What may be tested, and where researchers report it.</PageHead>
      {created && <div className="u-gap"><Note kind="ok" title={`${created} is open.`}>Researchers can report to it now.</Note></div>}
      {created && bannerProblem && <div className="u-gap"><Note kind="wait" title="Its banner was not saved.">{bannerProblem} Open Edit to add it again.</Note></div>}
      {saved && !created && <div className="u-gap"><Note kind="ok" title={`${saved} was changed.`}>A published security.txt is signed text, so sign it again if the address or contact changed.</Note></div>}
      {!data.loaded && <Loading>Opening your programs</Loading>}
      {data.programsFailed && <Note kind="bad" title="Programs could not be loaded" action={<Button kind="quiet" onClick={() => void data.refresh()}>Try again</Button>} />}
      {data.loaded && !data.programsFailed && data.programs.length === 0 && (
        <StatePanel art={<Figure name="queue" width={260} />} title="No programs yet." actions={add}>{isOwner ? "A program says what may be tested, and gives researchers a place to report." : "Only the workspace owner can open a program."}</StatePanel>
      )}
      <div className={styles.programs}>
        {data.programs.map((p) => (
          <article key={p.id} className={styles.program}>
            <div>
              <h2>{p.name}{p.paused && <Status kind="wait">Paused</Status>}</h2>
              <div className={styles.counts}><span>{p.visibility === "PUBLIC" ? "Public" : "Invite only"}</span><span>{p.activeReportsCount} open {p.activeReportsCount === 1 ? "report" : "reports"}</span><span>{p.defendersCount} {p.defendersCount === 1 ? "defender" : "defenders"}</span>{p.repository && <span className="u-break">Fixes from {p.repository}</span>}</div>
              <div><h3>In scope</h3>{p.inScope.length ? <ul className={styles.scopeList}>{p.inScope.map((a) => <li key={a} className="u-mono u-break">{a}</li>)}</ul> : <p className="u-sm u-soft">Nothing is listed as in scope.</p>}</div>
              <ProgramSecurityTxtPanel orgId={org.organizationId} programId={p.id} programSlug={p.slug} visibility={p.visibility} canSign={isOwner} />
            </div>
            <div className={styles.programActs}>
              {canEdit && <Button kind="quiet" onClick={() => { setCreated(null); setEditing(p); }} aria-label={`Edit ${p.name}`}>Edit</Button>}
              <ButtonLink kind="quiet" href={`/programs/${encodeURIComponent(p.slug)}`}>{p.visibility === "PUBLIC" ? "Public page" : "Program page"}</ButtonLink>
            </div>
          </article>
        ))}
      </div>
      <EditProgramModal program={editing} organizationId={org.organizationId} onClose={() => setEditing(null)} onSaved={async () => { await data.refresh(); setCreated(null); setSaved(editing?.name ?? null); setEditing(null); }} />
      <CreateProgramModal opened={creating} onClose={() => setCreating(false)} organizationId={org.organizationId} onCreated={(p, problem) => { setCreated(p.name); setBannerProblem(problem ?? null); void data.refresh(); }} />
    </>
  );
}
