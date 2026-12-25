"use client";

import { useState } from "react";
import { PasswordInput, Textarea, TextInput } from "@mantine/core";
import { Figure } from "@/components/figures/Figure";
import { Note, StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { KeySessionProvider, useKeySession } from "@/components/workspace/key-session";
import { ReportCase } from "./ReportCase";
import { useGuestReport } from "./use-guest-report";
import styles from "./guest.module.css";
import { Loading } from "@/components/ui/Loading";

type Guest = ReturnType<typeof useGuestReport>;

/** By hand, for people who kept the token or key themselves. Everyone else uses the recovery file. */
function ManualAccess({ g }: { g: Guest }) {
  return (
    <details>
      <summary className="u-link" style={{ cursor: "pointer" }}>Enter the link token or key by hand</summary>
      <div className={styles.stack} style={{ paddingTop: 12 }}>
        <TextInput label="Private link token" value={g.accessToken} onChange={(e) => g.setAccessToken(e.currentTarget.value)} autoComplete="off" spellCheck={false} />
        <Textarea label="Private key" autosize minRows={3} maxRows={6} value={g.privateKeyArmored} onChange={(e) => g.setPrivateKeyArmored(e.currentTarget.value)} spellCheck={false} />
        <Button kind="quiet" disabled={g.loading || !g.accessToken.trim()} onClick={() => void g.loadReport(g.accessToken)}>{g.loading ? "Opening" : "Open with this token"}</Button>
      </div>
    </details>
  );
}

function GuestUnlock({ g }: { g: Guest }) {
  const { unlock } = useKeySession();
  const [passphrase, setPassphrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await unlock(g.privateKeyArmored, passphrase);
    } catch {
      setError("That passphrase does not open this key.");
      setBusy(false);
    }
  };
  return (
    <form className={`u-panel ${styles.stack}`} onSubmit={submit}>
      <h2 style={{ fontSize: "var(--type-h3)" }}>Unlock to read it</h2>
      <p className="u-soft">{g.privateKeyArmored ? "Your key is in this browser. The passphrase you chose for the recovery file opens it." : "Your key is not in this browser. Open your recovery file, or paste the key below."}</p>
      <PasswordInput label="Recovery passphrase" value={passphrase} onChange={(e) => setPassphrase(e.currentTarget.value)} autoComplete="off" />
      {error && <Note kind="bad" title={error} />}
      <div className="u-row"><Button type="submit" size="lg" icon="unlock" busy={busy} disabled={busy || !g.privateKeyArmored.trim() || !passphrase}>{busy ? "Unlocking" : "Unlock"}</Button>{!g.privateKeyArmored && <ButtonLink size="lg" kind="quiet" href="/report/restore">Use recovery file</ButtonLink>}</div>
      <ManualAccess g={g} />
    </form>
  );
}

/** Replacing the link also replaces the recovery file, which carries the link. The passphrase seals the new one. */
function ReplaceLink({ g }: { g: Guest }) {
  const { unlocked } = useKeySession();
  const [asking, setAsking] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const replace = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    await g.rotateLink(passphrase);
    setPassphrase("");
    setAsking(false);
  };
  return (
    <section className={styles.side}>
      <h2 style={{ fontSize: "var(--type-ui)" }}>Your access</h2>
      <p className="u-sm u-soft">This tab holds your private link. When you close it, come back with your recovery file.</p>
      {asking ? (
        <form className="u-stack" onSubmit={replace}>
          <p className="u-sm">The old link and the old recovery file stop working at once. You get a new recovery file.</p>
          <PasswordInput w="100%" label="Recovery passphrase" value={passphrase} onChange={(e) => setPassphrase(e.currentTarget.value)} autoComplete="off" />
          <div className="u-row"><Button type="submit" disabled={g.busy || !passphrase}>{g.busy ? "Replacing" : "Replace the link"}</Button><Button kind="plain" onClick={() => setAsking(false)}>Cancel</Button></div>
        </form>
      ) : (
        <>
          <Button kind="quiet" icon="retry" disabled={g.busy || !unlocked} onClick={() => setAsking(true)}>Replace my private link</Button>
          <p className="u-sm u-soft">Do this if someone else may have seen the link.</p>
        </>
      )}
    </section>
  );
}

function Guest() {
  const g = useGuestReport();
  const key = useKeySession();
  const { report } = g;

  if (!g.ready || (g.loading && !report)) return <Loading>Opening your report</Loading>;
  if (!report) {
    return (
      <>
        <StatePanel as="h1" art={<Figure name="access" width={400} />} title={g.error ? "This private link does not open anything." : "This page needs your private link."} actions={<ButtonLink href="/report/restore">Use recovery file</ButtonLink>}>
          {g.error ? "It may have been replaced when you restored access, or part of it was cut off. Your recovery file still works." : "Open your recovery file and we bring you straight back here."}
        </StatePanel>
        <div style={{ marginTop: 20, maxWidth: 640 }}>
          {g.error && <p className="u-sm u-soft">Details: {g.error}</p>}
          <ManualAccess g={g} />
        </div>
      </>
    );
  }
  return (
    <ReportCase
      c={{ ...g, report }}
      unlock={<GuestUnlock g={g} />}
      access={<ReplaceLink g={g} />}
    />
  );
}

export function GuestReport() {
  return <KeySessionProvider><Guest /></KeySessionProvider>;
}
