"use client";

import { useEffect, useMemo, useState } from "react";
import { Modal, TextInput } from "@mantine/core";
import { Icon, type IconName } from "@/components/ui/Icon";
import { stateWords } from "@/lib/report-words";
import { routeHref } from "@/app/workspace/workspace-helpers";
import { useSealed } from "../key-session";
import type { WorkspaceData } from "../use-workspace";
import styles from "./shell.module.css";

interface Hit { group: string; icon: IconName; label: string; note: string; href: string; words: string }

const PAGES: Hit[] = [
  ["Overview", "/workspace?view=overview"], ["Reports", "/workspace"], ["Programs", "/workspace?view=programs"], ["Team", "/workspace?view=people"], ["Audit history", "/workspace?view=history"],
  ["Your keys", "/settings#keys"], ["Recovery key", "/settings#recovery"], ["GitHub", "/settings#github"], ["Storage", "/settings#storage"], ["CVSS calculator", "/workspace?view=cvss"],
].map(([label, href]) => ({ group: "Pages", icon: "arrow", label, note: "", href, words: label.toLowerCase() }));

function Results({ data, onGo }: { data: WorkspaceData; onGo: (href: string) => void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const { reportsTotal, reports: { length: held }, findReport } = data;
  const wide = query.trim();
  useEffect(() => {
    if (held >= reportsTotal || wide.length < 3) return;
    const wait = setTimeout(() => void findReport(wide), 300);
    return () => clearTimeout(wait);
  }, [wide, held, reportsTotal, findReport]);
  const titles = useSealed(data.reports.map((r) => r.title));
  const q = query.trim().toLowerCase();

  const all = useMemo<Hit[]>(() => [
    ...data.reports.map((r, i): Hit => {
      const label = titles[i]?.text || "Sealed report";
      return { group: "Reports", icon: "file", label, note: `${r.id}, ${stateWords(r.state).toLowerCase()}`, href: routeHref({ report: r.id }), words: `${r.id} ${label} ${r.programSlug} ${r.targetAsset ?? ""} ${stateWords(r.state)}`.toLowerCase() };
    }),
    ...data.programs.map((p): Hit => ({ group: "Programs", icon: "globe", label: p.name, note: "", href: routeHref({ view: "programs" }), words: `${p.name} ${p.slug} ${p.inScope.join(" ")}`.toLowerCase() })),
    ...data.people.map((p): Hit => ({ group: "People", icon: "user", label: p.name, note: p.programName, href: routeHref({ view: "people" }), words: `${p.name} ${p.email}`.toLowerCase() })),
    ...PAGES,
  ], [data, titles]);
  const hits = (q ? all.filter((h) => q.split(/\s+/).every((w) => h.words.includes(w))) : all.filter((h) => h.group === "Reports").slice(0, 5).concat(PAGES.slice(0, 4))).slice(0, 12);

  return (
    <>
      <TextInput
        aria-label="Search this workspace" placeholder="A report number, program or person" size="md" data-autofocus leftSection={<Icon name="search" size={20} />} value={query}
        role="combobox" aria-expanded aria-controls="search-results" aria-activedescendant={hits[at] ? `hit-${at}` : undefined}
        onChange={(e) => { setQuery(e.currentTarget.value); setAt(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(i + 1, hits.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
          if (e.key === "Enter" && hits[at]) onGo(hits[at].href);
        }}
      />
      <div id="search-results" role="listbox" aria-label="Results" className={styles.results}>
        {hits.map((h, i) => (
          <a key={`${h.group}${h.href}${h.label}`} id={`hit-${i}`} role="option" aria-selected={i === at} href={h.href} tabIndex={-1} onClick={(e) => { e.preventDefault(); onGo(h.href); }}>
            <Icon name={h.icon} /><b>{h.label}</b><span className="u-sm u-soft">{h.note || (h.group === "Pages" ? "" : h.group)}</span>
          </a>
        ))}
      </div>
      {hits.length === 0 && <p className="u-soft" style={{ padding: "20px 12px" }}>Nothing matches. Titles can only be searched while your key is unlocked, because we cannot read them.</p>}
    </>
  );
}

export function SearchPalette({ opened, onClose, data, onGo }: { opened: boolean; onClose: () => void; data: WorkspaceData; onGo: (href: string) => void }) {
  return <Modal opened={opened} onClose={onClose} withCloseButton={false} size="lg" yOffset="10vh" attributes={{ content: { "aria-label": "Search" } }}>{opened && <Results data={data} onGo={(href) => { onClose(); onGo(href); }} />}</Modal>;
}
