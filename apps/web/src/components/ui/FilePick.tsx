"use client";

import { useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import { formatBytes } from "@/components/workspace/quota/quota-api";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icon";

export interface FilePickProps {
  label: string;
  hint: ReactNode;
  /** Endings the file window offers, such as ".json,.asc". A dropped file is checked by whoever reads it. */
  accept?: string;
  icon?: IconName;
  file: File | null;
  onPick: (file: File | null) => void;
  /** Why this file cannot be used. */
  error?: ReactNode;
  /** The name of the hidden file input, when it should say more than the label. */
  inputLabel?: string;
}

/** Choose or drop one file. It is only handed to the page; nothing is uploaded here. */
export function FilePick({ label, hint, accept, icon = "file", file, onPick, error, inputLabel }: FilePickProps) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const id = useId();
  const verb = file ? "Change file" : "Choose file";

  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) onPick(dropped);
  };
  return (
    <div className="u-pick">
      <span className="u-pick-label" id={id}>{label}</span>
      <div
        className="u-pick-box" role="group" aria-labelledby={id} data-over={over || undefined} data-has={file && !error ? "" : undefined} data-bad={error ? "" : undefined}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }} onDrop={drop}
      >
        <span className="u-pick-icon"><Icon name={file ? (error ? "warn" : "check") : icon} size={20} /></span>
        <span className="u-pick-words" role="status">{file ? <><strong><span className="u-sr">Loaded </span>{file.name}</strong><small>{formatBytes(file.size)}</small></> : <><strong>{over ? "Let go to use this file" : "Choose or drop a file"}</strong><small>{hint}</small></>}</span>
        <span className="u-pick-acts">
          <Button kind="quiet" aria-label={`${verb}: ${label}`} aria-describedby={error ? `${id}-bad` : undefined} onClick={() => input.current?.click()}>{verb}</Button>
          {file && <button type="button" className="u-iconbtn" aria-label={`Remove ${file.name}`} onClick={() => onPick(null)}><Icon name="x" size={18} /></button>}
        </span>
        {/* Emptied after each choice, so the same file can be chosen again after it was removed or corrected. */}
        <input ref={input} type="file" hidden accept={accept} aria-label={inputLabel ?? label} onChange={(e) => { const chosen = e.currentTarget.files?.[0]; if (chosen) onPick(chosen); e.currentTarget.value = ""; }} />
      </div>
      {error && <p className="u-pick-bad" id={`${id}-bad`} role="alert">{error}</p>}
    </div>
  );
}
