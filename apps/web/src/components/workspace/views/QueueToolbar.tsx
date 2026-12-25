"use client";

import { Checkbox, Select, TextInput } from "@mantine/core";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { stateWords } from "@/lib/report-words";
import { assignedTo, NO_FILTER, type QueueFilter, type Show } from "../queue-filter";
import type { ProgramItem, ReportItem } from "../types";
import styles from "./queue.module.css";

const SHOW: Array<[Show, string]> = [["open", "Open"], ["closed", "Closed"], ["all", "All"]];
const STATES = ["PENDING_TRIAGE", "NEW", "TRIAGING", "NEED_MORE_INFO", "ACCEPTED", "FIX_PROPOSED", "RETEST_PENDING"];
const unique = (list: string[]) => [...new Set(list)].sort((a, b) => a.localeCompare(b));

export function QueueToolbar({ filter, reports, programs, onChange }: { filter: QueueFilter; reports: ReportItem[]; programs: ProgramItem[]; onChange: (f: QueueFilter) => void }) {
  const set = (change: Partial<QueueFilter>) => onChange({ ...filter, ...change });
  const used = Boolean(filter.search || filter.severity || filter.state || filter.assigned || filter.program || filter.lateOnly);
  const known = new Set(reports.map((r) => r.state));
  return (
    <div className={styles.toolbar} role="group" aria-label="Filter reports">
      <TextInput type="search" className={styles.find} aria-label="Filter by ID, asset, program or person" placeholder="Filter reports" leftSection={<Icon name="search" size={18} />} value={filter.search} onChange={(e) => set({ search: e.currentTarget.value })} />
      <div className="u-seg" role="group" aria-label="Open or closed">{SHOW.map(([id, label]) => <button key={id} type="button" aria-pressed={filter.show === id} onClick={() => set({ show: id, state: null })}>{label}</button>)}</div>
      <Select aria-label="Severity" placeholder="Any severity" clearable data={[{ value: "severe", label: "Critical and high" }, "Critical", "High", "Medium", "Low", "Unscored"]} value={filter.severity} onChange={(severity) => set({ severity })} />
      {filter.show === "open" && <Select aria-label="State" placeholder="Any state" clearable data={STATES.filter((s) => s === "PENDING_TRIAGE" || s === filter.state || known.has(s)).map((s) => ({ value: s, label: s === "PENDING_TRIAGE" ? "In triage" : stateWords(s) }))} value={filter.state} onChange={(state) => set({ state })} />}
      <Select aria-label="Assigned person" placeholder="Anyone" clearable data={unique(reports.map(assignedTo))} value={filter.assigned} onChange={(assigned) => set({ assigned })} />
      {programs.length > 1 && <Select aria-label="Program" placeholder="Any program" clearable data={programs.map((p) => ({ value: p.slug, label: p.name }))} value={filter.program} onChange={(program) => set({ program })} />}
      {filter.show !== "closed" && <Checkbox label="Overdue" checked={filter.lateOnly} onChange={(e) => set({ lateOnly: e.currentTarget.checked })} />}
      {used && <Button kind="plain" onClick={() => onChange({ ...NO_FILTER, show: filter.show })}>Clear filters</Button>}
    </div>
  );
}
