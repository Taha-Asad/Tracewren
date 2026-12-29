"use client";

import type { ReactNode } from "react";
import { routeHref } from "@/app/workspace/workspace-helpers";
import type { SealedText } from "../key-session";

/** What to call a report whose title may still be sealed. */
export function titleWords(title: SealedText): string {
  return title.text ?? (title.state === "unreadable" ? "Not sealed to your key" : title.state === "opening" ? "Opening" : "Sealed report");
}

/** A real link, so it can be opened in a new tab; a plain click stays inside the workspace. */
export function ReportLink({ id, onOpen, className, children }: { id: string; onOpen: (id: string) => void; className?: string; children: ReactNode }) {
  return <a className={className} href={routeHref({ report: id })} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onOpen(id); }}>{children}</a>;
}
