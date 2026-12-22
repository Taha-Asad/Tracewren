"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Barrier } from "@/components/art/Barrier";
import { EmptyDrawer } from "@/components/art/EmptyDrawer";
import { Unplugged } from "@/components/art/Unplugged";
import { StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { KeySessionProvider } from "@/components/workspace/key-session";
import { UnlockForm } from "@/components/workspace/shell/UnlockDialog";
import { ReportCase } from "./ReportCase";
import { useHunterReport } from "./use-hunter-report";
import styles from "./guest.module.css";

function Hunter({ id }: { id: string }) {
  const h = useHunterReport(id);
  const [userId, setUserId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void fetch("/api/auth/me", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((me: { user?: { id?: string } } | null) => { if (live) setUserId(me?.user?.id ?? null); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);

  if (h.report) {
    return (
      <ReportCase
        c={{ ...h, report: h.report }}
        unlock={<section className={`u-panel ${styles.stack}`}><h2 style={{ fontSize: "var(--type-h3)" }}>Unlock to read it</h2>{userId && <UnlockForm userId={userId} />}</section>}
      />
    );
  }
  if (!h.failure) return <p role="status" className="u-panel">Opening your report</p>;
  if (h.failure.status === 401) return <StatePanel as="h1" art={<Barrier width={360} />} title="Sign in to open this report." actions={<ButtonLink href={`/auth/login?next=${encodeURIComponent(`/hunter/reports/${id}`)}`}>Sign in</ButtonLink>} />;
  if (h.failure.status === 404 || h.failure.status === 400) return <StatePanel as="h1" art={<EmptyDrawer width={340} />} title="This report is not in your account." actions={<><ButtonLink href="/hunter/reports">Your reports</ButtonLink><ButtonLink kind="quiet" href="/report/restore">I reported without an account</ButtonLink></>}>You may have sent it from another account, or without one.</StatePanel>;
  return <StatePanel as="h1" art={<Unplugged width={360} />} title="Your report could not be opened." actions={<Button onClick={() => void h.refresh()}>Try again</Button>}>{h.failure.message}</StatePanel>;
}

export function HunterReport() {
  const id = useParams<{ id: string }>()?.id ?? "";
  return (
    <KeySessionProvider>
      <div className={styles.back}><ButtonLink kind="plain" icon="back" href="/hunter/reports">Your reports</ButtonLink></div>
      <Hunter key={id} id={id} />
    </KeySessionProvider>
  );
}
