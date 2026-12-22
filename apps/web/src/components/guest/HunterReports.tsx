"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Barrier } from "@/components/art/Barrier";
import { EmptyDrawer } from "@/components/art/EmptyDrawer";
import { InboxDrawer } from "@/components/inbox/InboxDrawer";
import { SitePage } from "@/components/site/SitePage";
import { Note, Severity, severityOf, StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { MiniTrack } from "@/components/ui/Track";
import { KeySessionProvider, useKeySession, useSealed } from "@/components/workspace/key-session";
import { UnlockDialog } from "@/components/workspace/shell/UnlockDialog";
import { readApiError } from "@/lib/api-client";
import { useLive } from "@/lib/live";
import { isArmoredPgpMessage } from "@/lib/openpgp-v6";
import type { PublicProgram } from "@/lib/public-programs";
import { problemKind, shortDate, stateWords, trackOf } from "@/lib/report-words";
import { useInbox } from "@/lib/use-inbox";
import styles from "./guest.module.css";

interface Row {
  id: string;
  displayId: string | null;
  programName: string;
  state: string;
  operationalLabel: string;
  cvssScore: number | null;
  titleCiphertext: string;
  createdAt: string;
}
interface Data { userId: string; reports: Row[]; programs: PublicProgram[] }
type State = { status: "loading" | "signed-out" } | { status: "error"; message: string } | { status: "ready"; data: Data };

const get = (path: string) => fetch(path, { credentials: "include" });

async function load(): Promise<State> {
  const [res, me, invited] = await Promise.all([get("/api/v1/hunter/reports"), get("/api/auth/me"), get("/api/v1/hunter/programs").catch(() => null)]);
  if (res.status === 401) return { status: "signed-out" };
  if (!res.ok) return { status: "error", message: await readApiError(res, "Your reports could not be loaded") };
  const reports = (await res.json()) as Row[];
  const user = me.ok ? ((await me.json()) as { user?: { id?: string } }).user : undefined;
  const programs = invited?.ok ? ((await invited.json()) as PublicProgram[]) : [];
  return { status: "ready", data: { userId: user?.id ?? "", reports: Array.isArray(reports) ? reports : [], programs: Array.isArray(programs) ? programs : [] } };
}

function headlineFor(reports: Row[]): string {
  const waiting = reports.filter((r) => r.state === "RETEST_PENDING" || r.state === "NEED_MORE_INFO");
  if (waiting.length === 0) return "Your reports";
  if (waiting.length > 1) return `${waiting.length} reports are waiting for you.`;
  return waiting[0].state === "RETEST_PENDING" ? "One fix is waiting for your retest." : "One team has a question for you.";
}

function List() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [bell, setBell] = useState(false);
  const key = useKeySession();

  const refresh = useCallback(async () => {
    const next = await load().catch((): State => ({ status: "error", message: "Check your connection and try again." }));
    // A passing problem must not take away a list that is already on screen.
    setState((now) => (next.status === "error" && now.status === "ready" ? now : next));
  }, []);
  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live) void refresh(); });
    return () => { live = false; };
  }, [refresh]);

  const ready = state.status === "ready";
  useLive(null, () => void refresh(), { enabled: ready });
  const inbox = useInbox(null, ready);
  const reports = ready ? state.data.reports : [];
  const programs = ready ? state.data.programs : [];
  const titles = useSealed(reports.map((r) => r.titleCiphertext));
  const sealed = reports.some((r) => isArmoredPgpMessage(r.titleCiphertext));

  return (
    <>
      <div className="u-row" style={{ justifyContent: "space-between", marginBottom: 28 }}>
        <h1 style={{ fontSize: "var(--type-h1)" }}>{headlineFor(reports)}</h1>
        <div className="u-row">
          {ready && <button type="button" className={`u-iconbtn ${styles.bell}`} aria-label={inbox.unread ? `Notifications, ${inbox.unread} unread` : "Notifications"} onClick={() => setBell(true)}><Icon name="bell" />{inbox.unread > 0 && <i aria-hidden="true">{inbox.unread > 9 ? "9+" : inbox.unread}</i>}</button>}
          {ready && <ButtonLink kind="quiet" href="/settings#keys" icon="key">Keys and sign-in</ButtonLink>}
          <ButtonLink href="/programs" icon="plus">New report</ButtonLink>
        </div>
      </div>

      {state.status === "loading" && <p role="status" className="u-panel">Opening your reports</p>}
      {state.status === "signed-out" && (
        <StatePanel art={<Barrier width={360} />} title="Sign in with your researcher account." actions={<><ButtonLink href="/auth/login?next=/hunter/reports">Sign in</ButtonLink><ButtonLink kind="quiet" href="/report/restore">I reported without an account</ButtonLink></>}>
          Your reports are listed here once you are signed in.
        </StatePanel>
      )}
      {state.status === "error" && <Note kind="bad" title="Your reports could not be loaded" action={<Button kind="quiet" onClick={() => void refresh()}>Try again</Button>}>{state.message}</Note>}
      {ready && reports.length === 0 && (
        <StatePanel art={<EmptyDrawer width={360} />} title="Nothing sent yet." actions={<><ButtonLink href="/programs">Find a program</ButtonLink><ButtonLink kind="quiet" href="/learn/write-a-report">How to write a good report</ButtonLink></>}>
          Reports you send while signed in appear here, with whose move it is.
        </StatePanel>
      )}

      {reports.length > 0 && (
        <>
          {sealed && !key.unlocked && <div style={{ marginBottom: 20 }}><Note kind="lock" title="Titles are sealed." action={<Button kind="quiet" icon="unlock" onClick={key.askToUnlock}>Unlock</Button>}>Until you unlock them, only the kind of problem is shown.</Note></div>}
          <div className={styles.list}>
            {reports.map((r, i) => (
              <Link key={r.id} href={`/hunter/reports/${r.id}`} className={`${styles.row} ${styles.rowTop}`} data-testid={`hunter-report-${r.id}`}>
                <span className="u-mono">{r.displayId || r.id.slice(0, 8)}</span>
                <span><b>{titles[i]?.text || problemKind(r.operationalLabel)}</b><small>{r.programName}, sent {shortDate(r.createdAt)}</small></span>
                <Severity level={severityOf(r.cvssScore)} score={r.cvssScore} />
                <MiniTrack {...trackOf(r.state)} />
                <span className="u-sm">{stateWords(r.state)}</span>
                <Icon name="arrow" />
              </Link>
            ))}
          </div>
        </>
      )}

      {programs.length > 0 && (
        <section className={styles.invited} aria-labelledby="invited-title">
          <h2 id="invited-title" style={{ fontSize: "var(--type-h3)" }}>Private programs that invited you</h2>
          <ul>
            {programs.map((p) => (
              <li key={p.id}>
                <span><strong>{p.name}</strong><small>{p.organization?.name}{p.submissionsPaused ? ". New reports are paused" : ""}</small></span>
                <ButtonLink kind="quiet" href={`/programs/${encodeURIComponent(p.slug)}`}>Rules and scope</ButtonLink>
              </li>
            ))}
          </ul>
        </section>
      )}

      {ready && <UnlockDialog userId={state.data.userId} />}
      {ready && <InboxDrawer opened={bell} onClose={() => setBell(false)} inbox={inbox} onOpenReport={(id) => window.location.assign(`/hunter/reports/${id}`)} />}
    </>
  );
}

/** Every report a signed-in researcher sent, and the private programs that invited them. */
export function HunterReports() {
  return <SitePage footer={false}><KeySessionProvider><List /></KeySessionProvider></SitePage>;
}
