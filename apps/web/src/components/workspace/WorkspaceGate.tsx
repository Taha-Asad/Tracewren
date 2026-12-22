"use client";

import { useState, type ReactNode } from "react";
import { Barrier } from "@/components/art/Barrier";
import { Unplugged } from "@/components/art/Unplugged";
import { SitePage } from "@/components/site/SitePage";
import { StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import type { WorkspaceView } from "@/app/workspace/workspace-helpers";
import { KeySessionProvider } from "./key-session";
import { CreateWorkspaceModal } from "./modals/CreateWorkspaceModal";
import { WorkspaceShell } from "./shell/WorkspaceShell";
import type { Membership, UserProfile } from "./types";
import { useSession, useWorkspaceData, type WorkspaceData } from "./use-workspace";

export interface WorkspaceGateProps {
  here: WorkspaceView | "settings";
  onGo: (href: string) => void;
  /** What someone in no workspace can still use here, such as their own keys. */
  alone?: (user: UserProfile) => ReactNode;
  children: (ctx: { org: Membership; user: UserProfile; data: WorkspaceData }) => ReactNode;
}

/** Signs the visitor in, opens their workspace and draws the frame around it. */
export function WorkspaceGate({ here, onGo, alone, children }: WorkspaceGateProps) {
  const { session, org, switchOrg, signOut, retry } = useSession();
  const data = useWorkspaceData(org);
  const [creating, setCreating] = useState(false);

  if (session.status === "error") {
    return <SitePage footer={false}><StatePanel as="h1" art={<Unplugged width={360} />} title="Your workspace could not be opened." actions={<Button onClick={retry}>Try again</Button>}>{session.message}</StatePanel></SitePage>;
  }
  if (session.status === "loading") return <SitePage footer={false}><p role="status" className="u-panel">Opening your workspace</p></SitePage>;
  if (!org && alone) return <SitePage>{alone(session.user)}</SitePage>;
  if (!org) {
    return (
      <SitePage footer={false}>
        <StatePanel as="h1" art={<Barrier width={360} />} title="You are not in a workspace yet." actions={<><Button onClick={() => setCreating(true)}>Start a program</Button><ButtonLink kind="quiet" href="/hunter/reports">See reports I sent</ButtonLink></>}>Ask a workspace owner to add you, or start your own.</StatePanel>
        <CreateWorkspaceModal opened={creating} onClose={() => setCreating(false)} />
      </SitePage>
    );
  }
  return (
    <KeySessionProvider>
      <WorkspaceShell here={here} user={session.user} memberships={session.memberships} org={org} data={data} onSwitch={(id) => { switchOrg(id); onGo(here === "settings" ? "/settings" : "/workspace"); }} onNewWorkspace={() => setCreating(true)} onSignOut={() => void signOut()} onGo={onGo}>
        {children({ org, user: session.user, data })}
      </WorkspaceShell>
      <CreateWorkspaceModal opened={creating} onClose={() => setCreating(false)} />
    </KeySessionProvider>
  );
}
