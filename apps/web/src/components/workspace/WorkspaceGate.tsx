"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Figure } from "@/components/figures/Figure";
import { SitePage } from "@/components/site/SitePage";
import { StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import type { WorkspaceView } from "@/app/workspace/workspace-helpers";
import { KeySessionProvider } from "./key-session";
import { CreateWorkspaceModal } from "./modals/CreateWorkspaceModal";
import { WorkspaceShell } from "./shell/WorkspaceShell";
import type { Membership, UserProfile } from "./types";
import { useSession, useWorkspaceData, type WorkspaceData } from "./use-workspace";
import { Loading } from "@/components/ui/Loading";

export interface WorkspaceGateProps {
  here: WorkspaceView | "settings";
  /** The report that is open, for the path in the top bar. */
  report?: string | null;
  onGo: (href: string) => void;
  /** What someone in no workspace can still use here, such as their own keys. */
  alone?: (user: UserProfile, onMfa: () => void) => ReactNode;
  children: (ctx: { org: Membership; user: UserProfile; data: WorkspaceData; /** Two-step sign-in was just turned on. */ onMfa: () => void }) => ReactNode;
}

/** Signs the visitor in, opens their workspace and draws the frame around it. */
export function WorkspaceGate({ here, report, onGo, alone, children }: WorkspaceGateProps) {
  const { session, org, switchOrg, signOut, retry, onMfa } = useSession();
  const data = useWorkspaceData(org);
  const [creating, setCreating] = useState(false);

  // Keys and re-sealing happen in Settings and change what the lists hold, so leaving it brings them up to date.
  const { refresh } = data;
  const inSettings = here === "settings", was = useRef(inSettings);
  useEffect(() => {
    if (was.current && !inSettings) void refresh();
    was.current = inSettings;
  }, [inSettings, refresh]);

  if (session.status === "error") {
    return <SitePage footer={false}><StatePanel as="h1" art={<Figure name="offline" width={260} />} title="Your workspace could not be opened." actions={<Button onClick={retry}>Try again</Button>}>{session.message}</StatePanel></SitePage>;
  }
  if (session.status === "loading") return <SitePage footer={false}><Loading>Opening your workspace</Loading></SitePage>;
  if (!org && alone) return <SitePage>{alone(session.user, onMfa)}</SitePage>;
  if (!org) {
    return (
      <SitePage footer={false}>
        <StatePanel as="h1" art={<Figure name="access" width={260} />} title="You are not in a workspace yet." actions={<><Button onClick={() => setCreating(true)}>Start a program</Button><ButtonLink kind="quiet" href="/hunter/reports">See reports I sent</ButtonLink></>}>Ask a workspace owner to add you, or start your own.</StatePanel>
        <CreateWorkspaceModal opened={creating} onClose={() => setCreating(false)} />
      </SitePage>
    );
  }
  return (
    <KeySessionProvider>
      <WorkspaceShell here={here} report={report} user={session.user} memberships={session.memberships} org={org} data={data} onSwitch={(id) => { switchOrg(id); onGo(here === "settings" ? "/settings" : "/workspace"); }} onNewWorkspace={() => setCreating(true)} onSignOut={() => void signOut()} onGo={onGo}>
        {children({ org, user: session.user, data, onMfa })}
      </WorkspaceShell>
      <CreateWorkspaceModal opened={creating} onClose={() => setCreating(false)} />
    </KeySessionProvider>
  );
}
