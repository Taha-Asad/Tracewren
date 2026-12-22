"use client";

import { useCallback, useEffect, useState } from "react";
import { FileButton } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { orgRequest } from "@/lib/api-client";
import { encryptAndUploadReportAttachment } from "@/lib/attachments-client";
import { decryptBinaryAttachment } from "@/lib/openpgp-v6";
import { shortTime } from "@/lib/report-words";
import { useKeySession, useSealed } from "../../key-session";
import type { ReportItem } from "../../types";
import { formatBytes } from "../../quota/quota-api";
import { programKeys } from "../report-actions";
import styles from "../report.module.css";

export interface ReportAttachmentItem {
  id: string;
  fileBytes: number;
  ciphertextSha256: string;
  originalFilenameCiphertext: string | null;
  encryptedFileKeyPacket: string | null;
  downloadUrl: string | null;
  createdAt: string;
}

/** FR-3.5b: files are sealed here before upload and opened here after download, once their hash matches. */
export function FilesPanel({ report, organizationId, canWrite }: { report: ReportItem; organizationId: string; canWrite: boolean }) {
  const key = useKeySession();
  const [files, setFiles] = useState<ReportAttachmentItem[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ kind: "ok" | "bad"; title: string; text?: string } | null>(null);
  const names = useSealed((files ?? []).map((f) => f.originalFilenameCiphertext));
  const path = report.uuid ? `/api/v1/reports/${encodeURIComponent(report.uuid)}/attachments` : null;

  const load = useCallback(async () => {
    if (!path) return;
    try {
      const rows = await orgRequest<ReportAttachmentItem[]>(organizationId, path, {}, "The files could not be listed");
      setFiles(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setNote({ kind: "bad", title: "The files could not be listed", text: err instanceof Error ? err.message : undefined });
    }
  }, [organizationId, path]);
  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live) void load(); });
    return () => { live = false; };
  }, [load]);

  const add = async (file: File | null) => {
    if (!file || !report.uuid) return;
    setBusy("add");
    setNote(null);
    try {
      const { publicKeys } = await programKeys(report.programSlug);
      await encryptAndUploadReportAttachment({ reportId: report.uuid, organizationId, fileName: file.name, mimeType: file.type || "application/octet-stream", fileBytes: new Uint8Array(await file.arrayBuffer()), recipientPublicKeysArmored: publicKeys });
      setNote({ kind: "ok", title: `${file.name} was sealed and added.` });
      await load();
    } catch (err) {
      setNote({ kind: "bad", title: "The file was not added", text: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const open = async (f: ReportAttachmentItem) => {
    if (!key.unlocked) return key.askToUnlock();
    if (!f.downloadUrl) return;
    setBusy(f.id);
    setNote(null);
    try {
      const res = await fetch(f.downloadUrl);
      if (!res.ok) throw new Error(`The download failed (${res.status}).`);
      const ciphertextBytes = new Uint8Array(await res.arrayBuffer());
      const out = await key.withKey((k) => decryptBinaryAttachment({ ciphertextBytes, ciphertextSha256: f.ciphertextSha256, encryptedFileKeyPacket: f.encryptedFileKeyPacket || "", privateKeyArmored: k, passphrase: "" }));
      const url = URL.createObjectURL(new Blob([out.bytes as BlobPart], { type: out.mimeType || "application/octet-stream" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = out.fileName || `file-${f.id.slice(0, 8)}`;
      a.click();
      URL.revokeObjectURL(url);
      setNote({ kind: "ok", title: `${a.download} matches its fingerprint and was saved.` });
    } catch (err) {
      setNote({ kind: "bad", title: "The file could not be opened", text: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className={`u-panel ${styles.stack}`} data-testid="report-files">
      <div className="u-row" style={{ justifyContent: "space-between" }}>
        <h2>Proof files</h2>
        {canWrite && report.uuid && <FileButton onChange={(f) => void add(f)} inputProps={{ "aria-label": "Add a proof file" }}>{(p) => <Button kind="quiet" icon="clip" disabled={busy !== null} onClick={p.onClick}>{busy === "add" ? "Sealing" : "Add a file"}</Button>}</FileButton>}
      </div>
      {note && <Note kind={note.kind} title={note.title}>{note.text}</Note>}
      {files?.length === 0 && <p className="u-soft">No files on this report.</p>}
      {files && files.length > 0 && (
        <ul className={styles.files}>
          {files.map((f, i) => (
            <li key={f.id}>
              <Icon name="file" />
              <span className="u-break">{names[i]?.text || "Sealed file"}<small>{formatBytes(f.fileBytes)}, {shortTime(f.createdAt)}</small></span>
              {f.downloadUrl ? <button type="button" className="u-iconbtn" disabled={busy !== null} aria-label={`Open ${names[i]?.text || "sealed file"}`} onClick={() => void open(f)}><Icon name="download" /></button> : <span className="u-sm u-soft">No access</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
