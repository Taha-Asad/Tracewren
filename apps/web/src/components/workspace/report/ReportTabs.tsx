"use client";

import { useEffect, useRef } from "react";
import styles from "./report.module.css";

export const REPORT_TABS = [["finding", "Finding"], ["conversation", "Conversation"], ["fixes", "Remediation"], ["activity", "Audit trail"]] as const;

/** Tabs with the usual keys: arrows move and open, Home and End jump, and only the open tab is a Tab stop. */
export function ReportTabs({ here, onTab }: { here: string; onTab: (id: string) => void }) {
  const list = useRef<HTMLDivElement>(null);
  // On a narrow screen the row scrolls: keep the open tab in sight.
  useEffect(() => {
    const row = list.current, tab = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (row && tab) row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
  }, [here]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const at = REPORT_TABS.findIndex(([id]) => id === here);
    const to = e.key === "ArrowRight" ? (at + 1) % REPORT_TABS.length : e.key === "ArrowLeft" ? (at + REPORT_TABS.length - 1) % REPORT_TABS.length : e.key === "Home" ? 0 : e.key === "End" ? REPORT_TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    onTab(REPORT_TABS[to][0]);
    list.current?.querySelectorAll("button")[to]?.focus();
  };
  return (
    <div ref={list} className={styles.tabs} role="tablist" aria-label="Report" onKeyDown={onKeyDown}>
      {REPORT_TABS.map(([id, label]) => <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={here === id} aria-controls="report-panel" tabIndex={here === id ? 0 : -1} onClick={() => onTab(id)}>{label}</button>)}
    </div>
  );
}
