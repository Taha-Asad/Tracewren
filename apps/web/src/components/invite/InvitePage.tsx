"use client";

import { useCallback, useEffect, useState } from "react";
import { Expired } from "@/components/art/Expired";
import { KeyHolders } from "@/components/art/KeyHolders";
import { Barrier } from "@/components/art/Barrier";
import { Unplugged } from "@/components/art/Unplugged";
import { SitePage } from "@/components/site/SitePage";
import { Note, Pairs, StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { roleWords } from "@/components/workspace/roles";
import { readApiError } from "@/lib/api-client";
import { clearCachedAuthUser } from "@/lib/auth-session-cache";
import { useQueryValue, withNext } from "@/lib/next-path";
import { shortDate } from "@/lib/report-words";

interface Invitation {
  kind: "DEFENDER" | "RESEARCHER";
  role: string | null;
  organizationName: string;
  programName: string;
  programSlug: string;
  email: string;
  expiresAt: string;
  status: "OPEN" | "ACCEPTED" | "EXPIRED";
}
type State = { status: "loading" } | { status: "invalid" } | { status: "failed"; message: string } | { status: "ready"; invitation: Invitation; signedInAs: string | null };

const post = (path: string, body: unknown) => fetch(path, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function look(token: string): Promise<State> {
  const [res, me] = await Promise.all([post("/api/v1/invitations/lookup", { token }), fetch("/api/auth/me", { credentials: "include" })]);
  if (res.status === 404 || res.status === 400) return { status: "invalid" };
  if (!res.ok) return { status: "failed", message: await readApiError(res, "The invitation could not be opened") };
  const user = me.ok ? ((await me.json()) as { user?: { email?: string } }).user : undefined;
  return { status: "ready", invitation: (await res.json()) as Invitation, signedInAs: user?.email ?? null };
}

/** G-02 / G-27: opens an invitation from its link, for a teammate or for a researcher joining a private program. */
export function InvitePage() {
  const token = useQueryValue("token") ?? "";
  const [state, setState] = useState<State>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!/^[0-9a-f]{48}$/.test(token)) return setState({ status: "invalid" });
    setState(await look(token).catch((): State => ({ status: "failed", message: "Check your connection and try again." })));
  }, [token]);
  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live) void load(); });
    return () => { live = false; };
  }, [load]);

  if (state.status === "loading") return <p role="status" className="u-panel">Opening your invitation</p>;
  if (state.status === "invalid") return <StatePanel as="h1" art={<Barrier width={360} />} title="This invitation link does not work." actions={<ButtonLink href="/">Go to the start page</ButtonLink>}>Part of it may be missing. Open it again from the email, or ask for a new one.</StatePanel>;
  if (state.status === "failed") return <StatePanel as="h1" art={<Unplugged width={360} />} title="Your invitation could not be opened." actions={<Button onClick={() => void load()}>Try again</Button>}>{state.message}</StatePanel>;

  const { invitation: inv, signedInAs } = state;
  const joinsTeam = inv.kind === "DEFENDER";
  const target = joinsTeam ? "/workspace" : `/programs/${encodeURIComponent(inv.programSlug)}`;
  if (inv.status === "EXPIRED") return <StatePanel as="h1" art={<Expired width={360} />} title="This invitation has expired.">It was open until {shortDate(inv.expiresAt)}. Ask {inv.organizationName} for a new one.</StatePanel>;
  if (inv.status === "ACCEPTED") return <StatePanel as="h1" art={<KeyHolders width={360} />} title="This invitation was already used." actions={<ButtonLink href={target}>{joinsTeam ? "Open the workspace" : "Open the program"}</ButtonLink>}>If you accepted it yourself, you are in.</StatePanel>;

  const back = `${window.location.pathname}?token=${token}`;
  const mine = signedInAs?.toLowerCase() === inv.email.toLowerCase();
  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await post("/api/v1/invitations/accept", { token });
      if (!res.ok) throw new Error(await readApiError(res, "The invitation was not accepted"));
      window.location.assign(target);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The invitation was not accepted.");
      setBusy(false);
    }
  };
  const switchAccount = async () => {
    setBusy(true);
    clearCachedAuthUser();
    await post("/api/auth/logout", {}).catch(() => undefined);
    window.location.assign(withNext("/auth/login", back));
  };

  return (
    <StatePanel
      as="h1"
      art={<KeyHolders width={400} />}
      title={joinsTeam ? `Join ${inv.organizationName}.` : `${inv.programName} invited you.`}
      actions={mine
        ? <Button size="lg" disabled={busy} onClick={() => void accept()}>{busy ? "Joining" : "Accept the invitation"}</Button>
        : signedInAs
          ? <Button size="lg" disabled={busy} onClick={() => void switchAccount()}>Use another account</Button>
          : <><ButtonLink size="lg" href={withNext("/auth/login", back)}>Sign in</ButtonLink><ButtonLink size="lg" kind="quiet" href={`${withNext("/auth/register", back)}&email=${encodeURIComponent(inv.email)}`}>Create an account</ButtonLink></>}
      more={<>
      <Pairs rows={[...(inv.role ? [["Your role", roleWords(inv.role)]] : []), ["Invited", <span key="e" className="u-break">{inv.email}</span>], ["Open until", shortDate(inv.expiresAt)]] as Array<[string, React.ReactNode]>} />
      {!mine && (signedInAs ? <Note kind="wait" title={`You are signed in as ${signedInAs}.`}>The invitation is for {inv.email}, so it needs that account.</Note> : <p className="u-sm u-soft">Use the invited address. We bring you back here afterwards.</p>)}
      {error && <Note kind="bad" title={error} />}
      </>}
    >
      {joinsTeam ? `You will help handle reports to ${inv.programName}.` : `It is a private program run by ${inv.organizationName}. Accepting lets you see its rules and report to it.`}
    </StatePanel>
  );
}

export function InviteRoute() {
  return <SitePage footer={false}><InvitePage /></SitePage>;
}
