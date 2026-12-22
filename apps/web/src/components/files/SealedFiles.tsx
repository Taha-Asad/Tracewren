"use client";

import { useCallback, useEffect, useState } from "react";
import { FileButton } from "@mantine/core";
import { Note } from "@/components/ui/Bits";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { useKeySession, useSealed } from "@/components/workspace/key-session";
import { formatBytes } from "@/components/workspace/quota/quota-api";
import { openSealedFile, type SealedFile } from "@/lib/attachments-client";
import { shortTime } from "@/lib/report-words";
import styles from "./files.module.css";

export interface SealedFilesProps {
  /** Lists the report's files. Keep it stable between renders. */
  list: () => Promise<SealedFile[]>;
  /** Seals and uploads one file. Left out when this person may only read. */
  add?: (file: File) => Promise<void>;
  /** Changes when the report did, so the list is read again. */
  version?: number | string;
  /** Asks for the key when a sealed file is opened while locked. */
  onLocked: () => void;
}

/** FR-3.5b: files are sealed here before upload and opened here after download, once their fingerprint matches. */
export function SealedFiles({ list, add, version, onLocked }: SealedFilesProps) {
  const key = useKeySession();
  const [files, setFiles] = useState<SealedFile[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ kind: "ok" | "bad"; title: string; text?: string } | null>(null);
  const names = useSealed((files ?? []).map((f) => f.originalFilenameCiphertext));

  const load = useCallback(async () => {
    try {
      const rows = await list();
      setFiles(Array.isArray(rows) ? rows : []);
    } catch (err) {
      setNote({ kind: "bad", title: "The files could not be listed", text: err instanceof Error ? err.message : undefined });
    }
  }, [list]);
  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live) void load(); });
    return () => { live = false; };
  }, [load, version]);

  const run = async (id: string, title: string, task: () => Promise<string>) => {
    setBusy(id);
    setNote(null);
    try {
      setNote({ kind: "ok", title: await task() });
    } catch (err) {
      setNote({ kind: "bad", title, text: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(null);
    }
  };
  const send = (file: File | null) => file && add && void run("add", "The file was not added", async () => {
    await add(file);
    await load();
    return `${file.name} was sealed and added.`;
  });
  const open = (f: SealedFile) => key.unlocked
    ? void run(f.id, "The file could not be opened", async () => `${await key.withKey((k) => openSealedFile(f, k))} matches its fingerprint and was saved.`)
    : onLocked();

  return (
    <section className={`u-panel ${styles.panel}`} data-testid="report-files">
      <div className="u-row" style={{ justifyContent: "space-between" }}>
        <h2>Proof files</h2>
        {add && <FileButton onChange={send} inputProps={{ "aria-label": "Add a proof file" }}>{(p) => <Button kind="quiet" icon="clip" disabled={busy !== null} onClick={p.onClick}>{busy === "add" ? "Sealing" : "Add a file"}</Button>}</FileButton>}
      </div>
      {note && <Note kind={note.kind} title={note.title}>{note.text}</Note>}
      {files?.length === 0 && <p className="u-soft">No files on this report.{add ? " Sealed on this device, up to 25 MiB each." : ""}</p>}
      {files && files.length > 0 && (
        <ul className={styles.files}>
          {files.map((f, i) => (
            <li key={f.id}>
              <Icon name="file" />
              <span className="u-break">{names[i]?.text || "Sealed file"}<small>{formatBytes(f.fileBytes)}, {shortTime(f.createdAt)}</small></span>
              {f.downloadUrl ? <button type="button" className="u-iconbtn" disabled={busy !== null} aria-label={`Open ${names[i]?.text || "sealed file"}`} onClick={() => open(f)}><Icon name="download" /></button> : <span className="u-sm u-soft">No access</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
