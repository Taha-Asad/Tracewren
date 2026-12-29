"use client";

import { useCallback, useEffect, useState } from "react";
import { Stack } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { shortDate, shortTime } from "@/lib/report-words";
import { deviceName, endDevice, endOtherDevices, listDevices, type SignedInDevice } from "@/lib/security-api";
import styles from "./settings.module.css";
import { LoadingLine } from "@/components/ui/Loading";

/** G-13: where this account is signed in, and a way to end each one. */
export function DeviceSettings() {
  const [devices, setDevices] = useState<SignedInDevice[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDevices(await listDevices());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your devices could not be listed.");
    }
  }, []);
  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live) void load(); });
    return () => { live = false; };
  }, [load]);

  const run = async (task: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await task());
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nothing was changed.");
    } finally {
      setBusy(false);
    }
  };

  const others = devices?.filter((d) => !d.current) ?? [];
  return (
    <Stack gap={18}>
      {error && <Note kind="bad" title="That did not work">{error}</Note>}
      {notice && <Note kind="ok" title={notice} />}
      {devices === null && !error && <LoadingLine>Looking up your devices</LoadingLine>}
      {devices && (
        <ul className={styles.rows}>
          {devices.map((d) => (
            <li key={d.id}>
              <span><strong>{deviceName(d.userAgent)}</strong><small>Signed in {shortTime(d.createdAt)}{d.ipAddress ? ` from ${d.ipAddress}` : ""}. Lasts until {shortDate(d.expiresAt)}.</small></span>
              {d.current ? <span className="u-status">This device</span> : <span />}
              {d.current ? <span /> : <Button kind="plain" disabled={busy} onClick={() => void run(async () => { await endDevice(d.id); return `${deviceName(d.userAgent)} was signed out.`; })}>Sign out</Button>}
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && <div><Button kind="quiet" disabled={busy} onClick={() => void run(async () => { const { ended } = await endOtherDevices(); return `${ended} ${ended === 1 ? "device was" : "devices were"} signed out.`; })}>Sign out everywhere else</Button></div>}
      <p className="u-sm u-soft">If you do not recognise one, sign it out and change your password.</p>
    </Stack>
  );
}
