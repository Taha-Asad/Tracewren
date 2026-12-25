"use client";

import { useState } from "react";
import { Figure } from "@/components/figures/Figure";
import { Note, StatePanel, Status } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { isClosed } from "@/lib/report-words";
import { ChangeRoleModal } from "../modals/ChangeRoleModal";
import { InviteMemberModal } from "../modals/InviteMemberModal";
import { RevokeMemberModal } from "../modals/RevokeMemberModal";
import { formatRole, type Membership, type TriageMemberItem } from "../types";
import type { WorkspaceData } from "../use-workspace";
import { PageHead } from "./PageHead";
import styles from "./views.module.css";
import { Loading } from "@/components/ui/Loading";

/** FR-3.8a: who can read reports, by program. Adding or removing someone needs a fresh authenticator code. */
export function PeopleView({ org, data }: { org: Membership; data: WorkspaceData }) {
  const [inviting, setInviting] = useState(false);
  const [changing, setChanging] = useState<TriageMemberItem | null>(null);
  const [removing, setRemoving] = useState<TriageMemberItem | null>(null);
  const [notice, setNotice] = useState<{ title: string; rewrap: string[] } | null>(null);
  const canManage = org.role === "ORG_OWNER" || org.role === "ORG_ADMIN";
  const add = canManage && <Button icon="plus" disabled={data.programs.length === 0} onClick={() => setInviting(true)}>Add someone</Button>;

  return (
    <>
      <PageHead title="Team" action={data.people.length > 0 && add}>Everyone with an active key here can open the reports of their program.</PageHead>
      {notice && (
        <div className="u-gap">
          <Note kind={notice.rewrap.length ? "wait" : "ok"} title={notice.title} action={notice.rewrap.length > 0 && <ButtonLink href="/settings#reseal">Re-seal reports</ButtonLink>}>
            {notice.rewrap.length > 0 && `${notice.rewrap.length} older ${notice.rewrap.length === 1 ? "report is" : "reports are"} still sealed to their key until you re-seal ${notice.rewrap.length === 1 ? "it" : "them"}.`}
          </Note>
        </div>
      )}
      {data.peopleFailed && <Note kind="bad" title="The team could not be loaded" action={<Button kind="quiet" onClick={() => void data.refresh()}>Try again</Button>} />}
      {!data.loaded && <Loading>Opening the list</Loading>}
      {data.loaded && !data.peopleFailed && data.people.length === 0 && (
        <StatePanel art={<Figure name="keys" width={260} />} title="Only you so far." actions={add}>{data.programs.length === 0 ? "Open a program first. People are added to a program." : "Add a second defender, so a report never waits for one person."}</StatePanel>
      )}
      {data.people.length > 0 && (
        <div className={styles.table}>
          {data.people.map((m) => {
            const open = data.reports.filter((r) => r.assignedDefenderId === m.userId && !isClosed(r.state)).length;
            return (
              <article key={m.id} className={styles.person}>
                <span className={styles.face} aria-hidden="true">{m.name.charAt(0).toUpperCase()}</span>
                <span><b>{m.name}</b><small>{m.email}</small></span>
                <span>{formatRole(m.role)}{m.programRole && m.programRole !== m.role && <small>{formatRole(m.programRole)}</small>}</span>
                <span className="u-soft">{m.programName}{open > 0 && `, ${open} open`}</span>
                <span><Status kind={m.keyFingerprint ? "good" : "wait"}>{m.keyFingerprint ? "Active key" : "No key registered"}</Status></span>
                <span className={styles.acts}>{canManage && m.programId && <Button kind="plain" onClick={() => { setNotice(null); setChanging(m); }} aria-label={`Change the role of ${m.name}`}>Role</Button>}{canManage && m.programId && <Button kind="plain" onClick={() => { setNotice(null); setRemoving(m); }} aria-label={`Remove ${m.name}`}>Remove</Button>}</span>
              </article>
            );
          })}
        </div>
      )}
      <InviteMemberModal opened={inviting} onClose={() => setInviting(false)} organizationId={org.organizationId} programsList={data.programs} onInvited={() => void data.refresh()} />
      <ChangeRoleModal member={changing} organizationId={org.organizationId} isOwner={org.role === "ORG_OWNER"} onClose={() => setChanging(null)} onChanged={async () => { await data.refresh(); setNotice({ title: `The role of ${changing?.name} was changed.`, rewrap: [] }); setChanging(null); }} />
      <RevokeMemberModal
        removeMemberTarget={removing} organizationId={org.organizationId} onClose={() => setRemoving(null)}
        onRemoved={(member, result) => { setRemoving(null); setNotice({ title: `${member.name} was removed from ${member.programName}.`, rewrap: result.rewrapRequired ? result.affectedReportIds : [] }); void data.refresh(); }}
      />
    </>
  );
}
