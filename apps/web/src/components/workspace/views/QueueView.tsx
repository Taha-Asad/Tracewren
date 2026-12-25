"use client";

import { useMemo, useState } from "react";
import type { QueueFocus } from "@/app/workspace/workspace-helpers";
import { Figure } from "@/components/figures/Figure";
import { StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { useSealed } from "../key-session";
import { queueHeadline, splitQueue } from "../queue";
import { filterForFocus, filterQueue, NO_FILTER, sortQueue, type QueueFilter, type Sort, type SortKey } from "../queue-filter";
import type { ReportItem } from "../types";
import { useNow } from "../use-now";
import type { WorkspaceData } from "../use-workspace";
import { PageHead } from "./PageHead";
import { QueueTable, type QueueGroup } from "./QueueTable";
import { QueueToolbar } from "./QueueToolbar";
import styles from "./queue.module.css";
import { Loading } from "@/components/ui/Loading";

const PAGE = 25;

/** Cuts the groups to one page without losing who has to act. */
function pageOf(groups: Array<{ title: string; reports: ReportItem[] }>, page: number): QueueGroup[] {
  let skip = page * PAGE;
  let left = PAGE;
  return groups.map(({ title, reports }) => {
    const rows = reports.slice(skip, skip + left);
    skip = Math.max(0, skip - reports.length);
    left -= rows.length;
    return { title, total: reports.length, rows };
  });
}

export function QueueView({ data, focus, onOpen }: { data: WorkspaceData; focus?: QueueFocus; onOpen: (id: string) => void }) {
  const now = useNow();
  const [filter, setFilter] = useState<QueueFilter>(() => filterForFocus(focus));
  const [sort, setSort] = useState<Sort | null>(null);
  const [page, setPage] = useState(0);
  const titles = useSealed(data.reports.map((r) => r.title));
  const byReport = useMemo(() => new Map(data.reports.map((r, i) => [r, titles[i]])), [data.reports, titles]);

  if (!data.loaded) return <Loading>Opening your reports</Loading>;
  if (data.reportsFailed) {
    return <StatePanel as="h1" art={<Figure name="offline" width={260} />} title="Your reports could not be loaded." actions={<Button onClick={() => void data.refresh()}>Try again</Button>}>Nothing is lost. We will also keep trying every minute.</StatePanel>;
  }
  if (data.reports.length === 0) {
    return (
      <StatePanel as="h1" art={<Figure name="queue" width={260} />} title="No reports yet." actions={<><ButtonLink href={data.programs[0] ? `/programs/${encodeURIComponent(data.programs[0].slug)}` : "/workspace?view=programs"}>See your program page</ButtonLink><ButtonLink kind="quiet" href="/learn/teams">What happens next</ButtonLink></>}>
        Reports land here sealed. Share your program page or publish a signed security.txt so researchers can find you.
      </StatePanel>
    );
  }

  const titleOf = (r: ReportItem) => byReport.get(r) ?? { state: "locked" as const, text: null };
  const found = filterQueue(data.reports, filter, (r) => titleOf(r).text, now);
  const all = splitQueue(data.reports, now);
  const split = splitQueue(found, now);
  const groups = [{ title: "Needs your team", reports: split.team }, { title: "Waiting on the researcher", reports: split.researcher }, { title: "Closed", reports: split.closed }].map((g) => ({ ...g, reports: sortQueue(g.reports, sort, now) }));
  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  const at = Math.min(page, pages - 1);
  const change = (f: QueueFilter) => { setFilter(f); setPage(0); };
  const sortBy = (key: SortKey) => { setPage(0); setSort((s) => (s?.key !== key ? { key, down: key === "severity" || key === "submitted" } : { key, down: !s.down })); };

  return (
    <>
      <PageHead title={queueHeadline(all.team.length, all.researcher.length)}>{all.team.length + all.researcher.length} open, {all.researcher.length} waiting on the researcher. The nearest deadline comes first.</PageHead>
      <QueueToolbar filter={filter} reports={data.reports} programs={data.programs} onChange={change} />
      <p className="u-sr" role="status">{found.length} {found.length === 1 ? "report matches" : "reports match"}</p>
      {found.length === 0
        ? <StatePanel art={<Figure name="empty" width={240} />} title="No reports match." actions={<Button kind="quiet" onClick={() => change({ ...NO_FILTER, show: "all" })}>Show every report</Button>}>Sealed titles can only be searched while your key is unlocked.</StatePanel>
        : <QueueTable groups={pageOf(groups, at)} titleOf={titleOf} now={now} sort={sort} onSort={sortBy} onOpen={onOpen} />}
      {pages > 1 && (
        <nav className={styles.pager} aria-label="Pages of reports">
          <span className="u-sm u-soft">{at * PAGE + 1} to {Math.min(found.length, (at + 1) * PAGE)} of {found.length}</span>
          <Button kind="quiet" icon="back" disabled={at === 0} onClick={() => setPage(at - 1)}>Previous</Button>
          <Button kind="quiet" trail="arrow" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</Button>
        </nav>
      )}
      {data.reportsTotal > data.reports.length && <p className={`u-sm u-soft ${styles.more}`}>Showing the newest {data.reports.length} of {data.reportsTotal} reports. Search in the top bar finds the older ones by number or system.</p>}
    </>
  );
}
