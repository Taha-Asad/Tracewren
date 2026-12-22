"use client";

import { useCallback, useEffect, useState } from "react";
import { PasswordInput, Textarea } from "@mantine/core";
import { Barrier } from "@/components/art/Barrier";
import { EmptyDrawer } from "@/components/art/EmptyDrawer";
import styles from "@/components/guest/guest.module.css";
import { SitePage } from "@/components/site/SitePage";
import { Note, Severity, severityOf, StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { MiniTrack } from "@/components/ui/Track";
import { listEncryptedKeys } from "@/lib/key-vault";
import { readableReportBody } from "@/lib/report-body";
import { problemKind, shortDate, stateWords, trackOf } from "@/lib/report-words";
import { decryptArmoredOpenPgpText, isArmoredPgpMessage } from "@/lib/openpgp-v6";
import { SafeMarkdown } from "@/components/SafeMarkdown";

interface HunterReportItem {
  id: string;
  displayId: string | null;
  programSlug: string;
  programName: string;
  state: string;
  stateVersion: number;
  operationalLabel: string;
  cvssScore: number | null;
  titleCiphertext: string;
  encryptedPayload: string;
  createdAt: string;
}

export default function HunterReportsPage() {
  const [reports, setReports] = useState<HunterReportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [privateKeyArmored, setPrivateKeyArmored] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [decryptedById, setDecryptedById] = useState<Record<string, { title: string; body: string }>>({});
  const [decryptingId, setDecryptingId] = useState<string | null>(null);
  const [decryptError, setDecryptError] = useState<string | null>(null);

  const [signedOut, setSignedOut] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [hasStoredKey, setHasStoredKey] = useState(false);

  // The key made with this account is kept in this browser, still locked by its passphrase.
  useEffect(() => {
    let live = true;
    void (async () => {
      const me = await fetch("/api/auth/me", { credentials: "include" }).then((r) => (r.ok ? r.json() : null));
      const userId = (me as { user?: { id?: string } } | null)?.user?.id;
      if (!userId) return;
      const newest = (await listEncryptedKeys(userId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      if (live && newest) {
        setPrivateKeyArmored(newest.privateKeyArmored);
        setHasStoredKey(true);
      }
    })().catch(() => undefined);
    return () => { live = false; };
  }, []);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/hunter/reports", {
        method: "GET",
        credentials: "include",
      });
      if (res.status === 401) {
        setSignedOut(true);
        setReports([]);
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.message || `The server answered with ${res.status}.`);
      }
      const data = (await res.json()) as HunterReportItem[];
      setReports(Array.isArray(data) ? data : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void loadReports();
    });
    return () => {
      cancelled = true;
    };
  }, [loadReports]);

  const handleDecryptReport = async (report: HunterReportItem) => {
    if (!privateKeyArmored.trim() || !passphrase) {
      setDecryptError("Your private key and its passphrase are both needed.");
      return;
    }
    setDecryptingId(report.id);
    setDecryptError(null);
    try {
      const title = isArmoredPgpMessage(report.titleCiphertext)
        ? await decryptArmoredOpenPgpText({
            armoredMessage: report.titleCiphertext,
            privateKeyArmored,
            passphrase,
          })
        : report.titleCiphertext;
      const body = isArmoredPgpMessage(report.encryptedPayload)
        ? await decryptArmoredOpenPgpText({
            armoredMessage: report.encryptedPayload,
            privateKeyArmored,
            passphrase,
          })
        : report.encryptedPayload;
      setDecryptedById((prev) => ({ ...prev, [report.id]: { title, body } }));
    } catch (err: unknown) {
      setDecryptError(err instanceof Error ? err.message : "Check the passphrase.");
    } finally {
      setDecryptingId(null);
    }
  };

  const waiting = reports.filter((r) => r.state === "RETEST_PENDING" || r.state === "NEED_MORE_INFO");
  const headline = waiting.length === 0
    ? "Your reports"
    : waiting.length > 1
      ? `${waiting.length} reports are waiting for you.`
      : waiting[0].state === "RETEST_PENDING" ? "One fix is waiting for your retest." : "One team has a question for you.";

  return (
    <SitePage footer={false}>
      <div className="u-row" style={{ justifyContent: "space-between", marginBottom: 28 }}>
        <h1 style={{ fontSize: "var(--type-h1)" }}>{headline}</h1>
        <div className="u-row">{!signedOut && <ButtonLink kind="quiet" href="/settings#keys" icon="key">Your keys</ButtonLink>}<ButtonLink href="/programs" icon="plus">New report</ButtonLink></div>
      </div>

      {loading && <p role="status" className="u-panel">Opening your reports</p>}
      {signedOut && (
        <StatePanel art={<Barrier width={360} />} title="Sign in with your researcher account." actions={<><ButtonLink href="/auth/login">Sign in</ButtonLink><ButtonLink kind="quiet" href="/report/restore">I reported without an account</ButtonLink></>}>
          Your reports are listed here once you are signed in.
        </StatePanel>
      )}
      {error && <Note kind="bad" title="Your reports could not be loaded" action={<Button kind="quiet" onClick={() => void loadReports()}>Try again</Button>}>{error}</Note>}
      {!loading && !error && !signedOut && reports.length === 0 && (
        <StatePanel art={<EmptyDrawer width={360} />} title="Nothing sent yet." actions={<><ButtonLink href="/programs">Find a program</ButtonLink><ButtonLink kind="quiet" href="/learn/write-a-report">How to write a good report</ButtonLink></>}>
          Reports you send while signed in appear here, with whose move it is.
        </StatePanel>
      )}

      {reports.length > 0 && (
        <div className={styles.list}>
          {reports.map((report) => {
            const decrypted = decryptedById[report.id];
            const open = openId === report.id;
            const title = decrypted?.title ?? (isArmoredPgpMessage(report.titleCiphertext) ? problemKind(report.operationalLabel) : report.titleCiphertext);
            return (
              <article key={report.id} className={styles.row} data-testid={`hunter-report-${report.id}`}>
                <button type="button" className={styles.rowTop} aria-expanded={open} onClick={() => setOpenId(open ? null : report.id)}>
                  <span className="u-mono">{report.displayId || report.id.slice(0, 8)}</span>
                  <span><b>{title}</b><small>{report.programName}, sent {shortDate(report.createdAt)}</small></span>
                  <Severity level={severityOf(report.cvssScore)} score={report.cvssScore} />
                  <MiniTrack {...trackOf(report.state)} />
                  <span className="u-sm">{stateWords(report.state)}</span>
                  <Icon name="down" />
                </button>
                {open && (
                  <div className={styles.rowBody}>
                    {(report.state === "RETEST_PENDING" || report.state === "NEED_MORE_INFO") && (
                      <Note kind="wait" title={report.state === "RETEST_PENDING" ? "The fix is live and ready to test" : "The team asked you a question"}>
                        Answering from an account is not available yet. Reports sent without an account can be answered from their private link.
                      </Note>
                    )}
                    {decrypted ? <SafeMarkdown content={readableReportBody(decrypted.body)} /> : (
                      <form className={styles.stack} style={{ maxWidth: 520 }} onSubmit={(e) => { e.preventDefault(); void handleDecryptReport(report); }}>
                        <p className="u-soft">Sealed. {hasStoredKey ? "Your key is in this browser, so only the passphrase is needed." : "Paste the key you saved when you made your account. It stays in this tab."}</p>
                        {!hasStoredKey && <Textarea label="Private key" autosize minRows={3} maxRows={6} value={privateKeyArmored} onChange={(e) => setPrivateKeyArmored(e.currentTarget.value)} spellCheck={false} />}
                        <PasswordInput label="Key passphrase" value={passphrase} onChange={(e) => setPassphrase(e.currentTarget.value)} autoComplete="off" />
                        {decryptError && <Note kind="bad" title="That did not open it">{decryptError}</Note>}
                        <div><Button type="submit" icon="unlock" disabled={decryptingId === report.id}>{decryptingId === report.id ? "Unlocking" : "Unlock"}</Button></div>
                      </form>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </SitePage>
  );
}
