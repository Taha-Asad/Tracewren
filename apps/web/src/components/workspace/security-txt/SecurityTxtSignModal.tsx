"use client";

import React, { useState } from "react";
import { Modal, PasswordInput, Select, Stack, TextInput } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { extractArmoredPrivateKey, signSecurityTxtManifest } from "@/lib/security-txt";
import {
  publishSignedSecurityTxt,
  requestSecurityTxtDraft,
  verifyStepUp,
  type SecurityTxtDraftResponse,
  type SecurityTxtStatusResponse,
} from "./security-txt-api";

const VALIDITY_OPTIONS = [
  { value: "90", label: "90 days" },
  { value: "180", label: "180 days" },
  { value: "365", label: "365 days (maximum)" },
];

export interface SecurityTxtSignModalProps {
  opened: boolean;
  onClose: () => void;
  orgId: string;
  programId: string;
  programSlug: string;
  onPublished: (status: SecurityTxtStatusResponse) => void;
}

export function SecurityTxtSignModal({ opened, onClose, orgId, programId, programSlug, onPublished }: SecurityTxtSignModalProps) {
  const [validity, setValidity] = useState<string>("365");
  const [draft, setDraft] = useState<SecurityTxtDraftResponse | null>(null);
  const [keyText, setKeyText] = useState("");
  const [keyFileName, setKeyFileName] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [busy, setBusy] = useState<"draft" | "sign" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setDraft(null);
    setKeyText("");
    setKeyFileName(null);
    setPassphrase("");
    setTotpCode("");
    setError(null);
    setBusy(null);
  };

  const close = () => {
    reset();
    onClose();
  };

  const handleKeyFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setKeyText(reader.result);
        setKeyFileName(file.name);
      }
    };
    reader.readAsText(file);
  };

  const buildDraft = async () => {
    setError(null);
    setBusy("draft");
    try {
      setDraft(await requestSecurityTxtDraft(orgId, programId, Number(validity)));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not build the draft.");
    } finally {
      setBusy(null);
    }
  };

  const signAndPublish = async () => {
    if (!draft) return;
    setError(null);
    setBusy("sign");
    try {
      const armored = extractArmoredPrivateKey(keyText);
      const { signedManifest } = await signSecurityTxtManifest({
        manifest: draft.manifest,
        privateKeyArmored: armored,
        passphrase,
      });
      setPassphrase("");
      setKeyText("");
      await verifyStepUp(totpCode.replace(/\s+/g, ""));
      const status = await publishSignedSecurityTxt(orgId, programId, signedManifest);
      onPublished(status);
      close();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Signing failed.");
    } finally {
      setBusy(null);
    }
  };

  const canSign = Boolean(draft && keyText.trim() && passphrase && /^\d{6}$/.test(totpCode.replace(/\s+/g, "")));

  return (
    <Modal opened={opened} onClose={close} title={`Sign security.txt for ${programSlug}`} size="lg" centered>
      <Stack gap={18}>
        <p className="u-soft">
          The manifest is signed in this browser with your personal key. Your private key and passphrase are never sent to
          the server; the server only checks the signature against the public key you registered at onboarding.
        </p>

        <div className="u-row" style={{ alignItems: "flex-end" }}>
          <Select
            label="Valid for"
            data={VALIDITY_OPTIONS}
            value={validity}
            onChange={(v) => {
              setValidity(v || "365");
              setDraft(null);
            }}
            allowDeselect={false}
            style={{ flex: 1, minWidth: 180 }}
          />
          <Button kind="quiet" disabled={busy === "draft"} onClick={() => void buildDraft()}>
            {draft ? "Rebuild draft" : "Build draft"}
          </Button>
        </div>

        {draft && (
          <>
            <div className="u-stack"><strong>The text you are signing</strong><pre data-testid="security-txt-draft" className="u-break" style={{ whiteSpace: "pre-wrap" }}>
                {draft.manifest}
              </pre></div>

            <Stack gap={10}>
              <strong>Your personal key</strong>
              <input
                type="file"
                accept=".json,.asc,.key,.txt"
                aria-label="Load your .bbt-user-keys.json or private key file"
                onChange={handleKeyFile}

              />
              {keyFileName && (
                <p className="u-soft">
                  Loaded {keyFileName}
                </p>
              )}
              <PasswordInput
                label="Key passphrase"
                value={passphrase}
                onChange={(e) => setPassphrase(e.currentTarget.value)}
                autoComplete="off"
              />
            </Stack>

            <TextInput
              label="Authenticator code"
              description="Publishing needs a fresh two-factor check."
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={7}
              value={totpCode}
              onChange={(e) => setTotpCode(e.currentTarget.value)}
            />
          </>
        )}

        {error && (
          <Note kind="bad" title="Not published">{error}</Note>
        )}

        <div className="u-row">
          <Button kind="plain" onClick={close}>
            Cancel
          </Button>
          <Button
            icon="lock"
            disabled={!canSign || busy === "sign"}
            onClick={() => void signAndPublish()}
          >
            Sign in browser and publish
          </Button>
        </div>
      </Stack>
    </Modal>
  );
}
