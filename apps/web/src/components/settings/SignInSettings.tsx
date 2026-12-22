"use client";

import { useCallback, useEffect, useState } from "react";
import { PasswordInput, Stack, TextInput } from "@mantine/core";
import QRCode from "qrcode";
import frame from "@/components/auth/AuthFrame.module.css";
import { AuthenticatorPairing } from "@/components/auth/AuthenticatorPairing";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { StepUpCodeInput } from "@/components/workspace/StepUpCodeInput";
import { createRecoveryCodes, enrollAuthenticator, recoveryCodeStatus, replaceAuthenticator, type RecoveryCodeStatus } from "@/lib/security-api";
import { generateTotpSecret } from "@/lib/totp-secret";
import { verifyTotpClient } from "@/lib/totp-verify";
import { RecoveryCodes } from "./RecoveryCodes";

type Doing = "nothing" | "enrol" | "codes" | "replace";

/** FR-1.3c / FR-1.3d: two-step sign-in and the way back in when the phone is gone (G-03, G-04). */
export function SignInSettings({ email, mfaEnabled, onEnrolled }: { email: string; mfaEnabled: boolean; onEnrolled: () => void }) {
  const [status, setStatus] = useState<RecoveryCodeStatus | null>(null);
  const [doing, setDoing] = useState<Doing>("nothing");
  const [pair, setPair] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadStatus = useCallback(async () => setStatus(await recoveryCodeStatus().catch(() => null)), []);
  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live && mfaEnabled) void loadStatus(); });
    return () => { live = false; };
  }, [mfaEnabled, loadStatus]);

  const start = async (what: Doing) => {
    setDoing(what);
    setError(null);
    setNotice(null);
    setCode("");
    setPassword("");
    setRecoveryCode("");
    setPair(null);
    if (what !== "enrol" && what !== "replace") return;
    const secret = generateTotpSecret();
    const qr = await QRCode.toDataURL(`otpauth://totp/BugBountyTracker:${encodeURIComponent(email)}?secret=${secret}&issuer=BugBountyTracker`, { width: 170, margin: 1, color: { dark: "#0E3B39", light: "#FFFFFF" } }).catch(() => "");
    setPair({ secret, qr });
  };

  const submit = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code)) return setError("Enter the 6-digit code from your authenticator app.");
    setBusy(true);
    setError(null);
    try {
      if (pair && !(await verifyTotpClient(pair.secret, code))) throw new Error("That is not the code this app should show. Wait for the next one and try again.");
      if (doing === "enrol" && pair) {
        await enrollAuthenticator(pair.secret, code);
        onEnrolled();
        setNotice("Two-step sign-in is on. Make recovery codes next, so a lost phone does not lock you out.");
        setDoing("nothing");
      } else if (doing === "replace" && pair) {
        setCodes(await replaceAuthenticator({ password, recoveryCode: recoveryCode.trim(), totpSecret: pair.secret, totpCode: code }));
        setNotice("The new app is in use. Your other devices were signed out.");
        setDoing("nothing");
      } else if (doing === "codes") {
        setCodes(await createRecoveryCodes(code));
        setDoing("nothing");
      }
      void loadStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Nothing was changed. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const left = status?.remaining ?? 0;
  const cancel = <Button kind="plain" disabled={busy} onClick={() => void start("nothing")}>Cancel</Button>;
  return (
    <Stack gap={24}>
      {notice && <Note kind="ok" title={notice} />}
      {codes && <RecoveryCodes codes={codes} onDone={() => setCodes(null)} />}

      {doing === "nothing" && !codes && (mfaEnabled ? (
        <>
          <div className="u-row" style={{ justifyContent: "space-between" }}>
            <div><strong>Authenticator app</strong><p className="u-sm u-soft">On. We ask for a code when you sign in and before sensitive changes.</p></div>
            <Button kind="quiet" onClick={() => void start("replace")}>Move to a new phone</Button>
          </div>
          <div className="u-row" style={{ justifyContent: "space-between" }}>
            <div><strong>Recovery codes</strong><p className="u-sm u-soft">{status === null ? "Checking" : status.total === 0 ? "None yet. Without them, a lost phone locks you out." : `${left} of ${status.total} left.`}</p></div>
            <Button kind={status?.total === 0 ? "primary" : "quiet"} onClick={() => void start("codes")}>{status?.total ? "Make new codes" : "Make recovery codes"}</Button>
          </div>
        </>
      ) : (
        <div className="u-stack">
          <p>Two-step sign-in is off. Turning it on protects your account, and you need it to revoke a key.</p>
          <div><Button onClick={() => void start("enrol")}>Turn on two-step sign-in</Button></div>
        </div>
      ))}

      {doing !== "nothing" && (
        <form onSubmit={submit} noValidate>
          <Stack gap={18}>
            {doing === "replace" && (left > 0 ? (
              <>
                <p>Moving needs your password and one of your recovery codes, because the old phone may be gone.</p>
                <PasswordInput label="Password" required value={password} onChange={(e) => setPassword(e.currentTarget.value)} autoComplete="current-password" />
                <TextInput label="Recovery code" required value={recoveryCode} onChange={(e) => setRecoveryCode(e.currentTarget.value.toUpperCase())} maxLength={24} autoComplete="off" spellCheck={false} />
              </>
            ) : <Note kind="wait" title="You need a recovery code first.">Make a set with your current phone, then come back.</Note>)}
            {pair && (doing === "enrol" || left > 0) && <AuthenticatorPairing qr={pair.qr} secret={pair.secret} />}
            {doing === "codes"
              ? <StepUpCodeInput value={code} onChange={setCode} />
              : (doing === "enrol" || left > 0) && <TextInput label={doing === "replace" ? "Six-digit code from the new app" : "Six-digit code"} required inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.currentTarget.value.replace(/\D/g, ""))} className={frame.code} />}
            {error && <Note kind="bad" title="Nothing was changed">{error}</Note>}
            <div className="u-row">
              {(doing !== "replace" || left > 0) && <Button type="submit" disabled={busy || (doing === "replace" && (!password || !recoveryCode.trim()))}>{busy ? "Checking" : doing === "enrol" ? "Turn it on" : doing === "codes" ? "Make ten codes" : "Use the new app"}</Button>}
              {cancel}
            </div>
          </Stack>
        </form>
      )}
    </Stack>
  );
}
