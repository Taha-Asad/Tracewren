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

export interface FileGroup {
  id: string;
  title: string;
  /** Who can open what is in here. */
  readers?: string;
  match: (file: SealedFile) => boolean;
  /** Shown when nothing is in here. Left out, an empty group is not shown at all. */
  empty?: string;
  /** Ways to add a file. Left out when this person may only read. */
  add?: Array<{ label: string; run: (file: File) => Promise<unknown> }>;
  /** A word beside the file, when files in one group differ. */
  tag?: (file: SealedFile) => string | null;
}

export interface SealedFilesProps {
  /** Lists the report's files. Keep it stable between renders. */
  list: () => Promise<SealedFile[]>;
  groups: FileGroup[];
  /** Changes when the report did, so the list is read again. */
  version?: number | string;
  /** Asks for the key when a sealed file is opened while locked. */
  onLocked: () => void;
  /** Inside another panel, so without a frame of its own. */
  bare?: boolean;
}

/** The ending of a file name, when it is short enough to be one. */
const kindOfFile = (name?: string | null) => name?.match(/\.([a-z0-9]{1,4})$/i)?.[1].toUpperCase() ?? null;

interface Message { group: string; kind: "ok" | "bad"; title: string; text?: string }

/** FR-3.5b: files are sealed here before upload and opened here after download, once their fingerprint matches. */
export function SealedFiles({ list, groups, version, onLocked, bare }: SealedFilesProps) {
  const key = useKeySession();
  const [files, setFiles] = useState<SealedFile[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Message | null>(null);
  const names = useSealed((files ?? []).map((f) => f.originalFilenameCiphertext));

  const load = useCallback(async (): Promise<SealedFile[]> => {
    const answer = await list();
    const rows = Array.isArray(answer) ? answer : [];
    setFiles(rows);
    setFailed(null);
    return rows;
  }, [list]);
  useEffect(() => {
    let live = true;
    queueMicrotask(() => { if (live) load().catch((err: unknown) => { if (live) setFailed(err instanceof Error ? err.message : "Try again."); }); });
    return () => { live = false; };
  }, [load, version]);

  const run = async (id: string, group: string, title: string, task: () => Promise<string>) => {
    setBusy(id);
    setNote(null);
    try {
      setNote({ group, kind: "ok", title: await task() });
    } catch (err) {
      setNote({ group, kind: "bad", title, text: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(null);
    }
  };
  const send = (group: string, label: string, add: (file: File) => Promise<unknown>) => (file: File | null) => file && void run(`${group} ${label}`, group, "The file was not added", async () => {
    await add(file);
    await load();
    return `${file.name} was sealed and added.`;
  });
  // A download link works for a few minutes only, so a new one is asked for at the moment of opening.
  const open = (group: string, f: SealedFile) => key.unlocked
    ? void run(f.id, group, "The file could not be opened", async () => {
        const fresh = (await load()).find((row) => row.id === f.id);
        if (!fresh) throw new Error("This file is no longer on the report.");
        return `${await key.withKey((k) => openSealedFile(fresh, k))} matches its fingerprint and was saved.`;
      })
    : onLocked();

  const rows = (files ?? []).map((file, i) => ({ file, name: names[i]?.text }));
  return (
    <div className={styles.groups} data-testid="report-files">
      {failed && <Note kind="bad" title="The files could not be listed" action={<Button kind="plain" onClick={() => void load().catch(() => undefined)}>Try again</Button>}>{failed}</Note>}
      {groups.map((g) => {
        const mine = rows.filter(({ file }) => g.match(file));
        if (mine.length === 0 && (g.empty === undefined || (!files && !g.add))) return null;
        return (
          <section key={g.id} className={bare ? styles.panel : `u-panel ${styles.panel}`} data-testid={`files-${g.id}`} aria-labelledby={`files-${g.id}-title`}>
            <div><h2 id={`files-${g.id}-title`}>{g.title}</h2>{g.readers && <p className="u-sm u-soft">{g.readers}</p>}</div>
            {note?.group === g.id && <Note kind={note.kind} title={note.title}>{note.text}</Note>}
            {files && mine.length === 0 && <p className="u-soft">{g.empty}</p>}
            {mine.length > 0 && (
              <ul className={styles.files}>
                {mine.map(({ file: f, name }) => (
                  <li key={f.id}>
                    <span className={styles.tile} aria-hidden="true">{kindOfFile(name) ?? <Icon name={name ? "file" : "lock"} />}</span>
                    <span className="u-break">{name || "Sealed file"}<small>{[formatBytes(f.fileBytes), shortTime(f.createdAt), g.tag?.(f)].filter(Boolean).join(", ")}</small></span>
                    {f.downloadUrl ? <button type="button" className="u-iconbtn" disabled={busy !== null} aria-label={`Open ${name || "sealed file"}`} onClick={() => open(g.id, f)}>{busy === f.id ? <span className="u-spin" aria-hidden="true" /> : <Icon name="download" />}</button> : <span className="u-sm u-soft">No access</span>}
                  </li>
                ))}
              </ul>
            )}
            {g.add && (
              <div className="u-row">
                {g.add.map(({ label, run: add }) => (
                  <FileButton key={label} onChange={send(g.id, label, add)} inputProps={{ "aria-label": `${label}: choose a file` }}>
                    {(p) => <Button kind="quiet" icon="clip" busy={busy === `${g.id} ${label}`} disabled={busy !== null} onClick={p.onClick}>{busy === `${g.id} ${label}` ? "Sealing" : label}</Button>}
                  </FileButton>
                ))}
                <span className="u-sm u-soft">Sealed on this device, up to 25 MiB each.</span>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
