"use client";

import { useEffect, useMemo, useState } from "react";
import { Select } from "@mantine/core";
import { TrayEmpty } from "@/components/art/TrayEmpty";
import { Unplugged } from "@/components/art/Unplugged";
import { routeHref } from "@/app/workspace/workspace-helpers";
import { Severity, severityOf, StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { MiniTrack } from "@/components/ui/Track";
import { stateWords, trackOf } from "@/lib/report-words";
import { useSealed } from "../key-session";
import { nextClock, nextStep, queueHeadline, splitQueue } from "../queue";
import type { ReportItem } from "../types";
import type { WorkspaceData } from "../use-workspace";
import styles from "./views.module.css";

/** The current time, moved on each minute so deadlines stay true while the page is open. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function Rows({ title, hint, reports, now, onOpen }: { title: string; hint?: string; reports: ReportItem[]; now: Date; onOpen: (id: string) => void }) {
  const titles = useSealed(reports.map((r) => r.title));
  if (reports.length === 0) return null;
  return (
    <section className={styles.group}>
      <h2>{title} <span>{hint ?? reports.length}</span></h2>
      <div className={styles.table}>
        <div className={styles.head} aria-hidden="true"><span>Report</span><span>Title</span><span>Severity</span><span>Progress</span><span>Deadline</span><span>Next step</span></div>
        {reports.map((r, i) => {
          const clock = nextClock(r, now);
          const step = nextStep(r, now);
                    return (
            <a key={r.uuid ?? r.id} className={styles.row} href={routeHref({ report: r.id })} onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onOpen(r.id); }}>
              <span className="u-mono">{r.id}</span>
              <span><b>{titles[i].text ?? (titles[i].state === "unreadable" ? "Not sealed to your key" : titles[i].state === "opening" ? "Opening" : "Sealed report")}</b><small>{r.programName || r.programSlug}, from {r.reporter}</small></span>
              <Severity level={severityOf(r.cvss)} score={r.cvss} suggested={!r.cvssAssessed && r.cvss !== null} />
              <MiniTrack {...trackOf(r.state)} />
              <span className={styles.due} data-late={clock?.overdue ? "" : undefined} data-soon={clock?.dueSoon ? "" : undefined}>{r.capacityDeadlinePaused ? "Paused, storage is full" : clock?.text ?? "None"}</span>
              <span>{step.mover === "nobody" ? stateWords(r.state) : step.text}</span>
            </a>
          );
        })}
      </div>
    </section>
  );
}

export function QueueView({ data, onOpen }: { data: WorkspaceData; onOpen: (id: string) => void }) {
  const now = useNow();
  const [show, setShow] = useState<"open" | "closed" | "all">("open");
  const [program, setProgram] = useState<string | null>(null);
  const [level, setLevel] = useState<string | null>(null);

  const filtered = useMemo(
    () => data.reports.filter((r) => (!program || r.programSlug === program) && (!level || severityOf(r.cvss) === level)),
    [data.reports, program, level],
  );
  const all = splitQueue(data.reports, now);
  const { team, researcher, closed } = splitQueue(filtered, now);
  const nothing = (show === "closed" || team.length + researcher.length === 0) && (show === "open" || closed.length === 0);

  if (!data.loaded) return <p role="status" className="u-panel">Opening your reports</p>;
  if (data.reportsFailed) {
    return <StatePanel as="h1" art={<Unplugged width={360} />} title="Your reports could not be loaded." actions={<Button onClick={() => void data.refresh()}>Try again</Button>}>Nothing is lost. We will also keep trying every minute.</StatePanel>;
  }
  if (data.reports.length === 0) {
    return (
      <StatePanel as="h1" art={<TrayEmpty width={380} />} title="No reports yet." actions={<><ButtonLink href={data.programs[0] ? `/programs/${encodeURIComponent(data.programs[0].slug)}` : "/workspace?view=programs"}>See your program page</ButtonLink><ButtonLink kind="quiet" href="/learn/teams">What happens next</ButtonLink></>}>
        Reports land here sealed. Share your program page or publish a signed security.txt so researchers can find you.
      </StatePanel>
    );
  }

  return (
    <>
      <div className={styles.top}>
        <h1>{queueHeadline(all.team.length, all.researcher.length)}</h1>
        <div className={styles.filters}>
          <div className="u-seg">{(["open", "closed", "all"] as const).map((s) => <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)}>{s === "open" ? "Open" : s === "closed" ? "Closed" : "All"}</button>)}</div>
          {data.programs.length > 1 && <Select aria-label="Program" placeholder="Every program" clearable data={data.programs.map((p) => ({ value: p.slug, label: p.name }))} value={program} onChange={setProgram} w={190} />}
          <Select aria-label="Severity" placeholder="Every severity" clearable data={["Critical", "High", "Medium", "Low", "Unscored"]} value={level} onChange={setLevel} w={170} />
        </div>
      </div>
      {show !== "closed" && <><Rows title="Your move" reports={team} now={now} onOpen={onOpen} /><Rows title="Waiting on the researcher" reports={researcher} now={now} onOpen={onOpen} /></>}
      {show !== "open" && <Rows title="Closed" reports={closed} now={now} onOpen={onOpen} />}
      {data.reportsTotal > data.reports.length && <p className="u-sm u-soft">Showing the newest {data.reports.length} of {data.reportsTotal} reports. Search finds the older ones by number or system.</p>}
      {nothing && <StatePanel art={<TrayEmpty width={300} />} title="No reports match." actions={(program || level) && <Button kind="quiet" onClick={() => { setProgram(null); setLevel(null); }}>Clear filters</Button>} />}
    </>
  );
}
