"use client";

import { useEffect, useState } from "react";
import { TextInput } from "@mantine/core";
import { EmptyDrawer } from "@/components/art/EmptyDrawer";
import { TrayEmpty } from "@/components/art/TrayEmpty";
import { Unplugged } from "@/components/art/Unplugged";
import { ProgramRows } from "@/components/programs/ProgramRows";
import { SitePage } from "@/components/site/SitePage";
import { StatePanel } from "@/components/ui/Bits";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { loadPublicPrograms, type PublicProgram } from "@/lib/public-programs";

export default function PublicProgramsPage() {
  const [programs, setPrograms] = useState<PublicProgram[] | null | undefined>(undefined);
  const [search, setSearch] = useState("");

  const load = () => { void loadPublicPrograms().then(setPrograms); };
  useEffect(load, []);

  const q = search.trim().toLowerCase();
  const found = (programs ?? []).filter((p) => !q || [p.name, p.slug, p.organization?.name, p.organization?.domain, ...(p.inScope ?? [])].some((v) => v?.toLowerCase().includes(q)));

  return (
    <SitePage>
      <div className="u-row" style={{ justifyContent: "space-between", alignItems: "flex-end", gap: "24px 48px", marginBottom: 28 }}>
        <h1>Find where to report it.</h1>
        <TextInput
          type="search"
          label="Company, domain or app"
          placeholder={programs?.length ? `Search ${programs.length} open ${programs.length === 1 ? "program" : "programs"}` : "Search programs"}
          leftSection={<Icon name="search" size={18} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          style={{ flex: "0 1 520px", minWidth: "min(100%, 280px)" }}
        />
      </div>

      {programs === undefined ? (
        <p className="u-panel" role="status">Loading programs</p>
      ) : programs === null ? (
        <StatePanel art={<Unplugged width={380} />} title="The list did not load." actions={<Button onClick={() => { setPrograms(undefined); load(); }}>Try again</Button>}>
          We could not reach the directory. If you already have a program’s address, you can still open it directly.
        </StatePanel>
      ) : programs.length === 0 ? (
        <StatePanel art={<TrayEmpty width={340} />} title="No program is open yet." actions={<ButtonLink href="/workspace/new">Start a program</ButtonLink>}>
          Public programs appear here as soon as a team publishes one.
        </StatePanel>
      ) : found.length === 0 ? (
        <StatePanel art={<EmptyDrawer width={360} />} title={`${search.trim()} has no program here.`} actions={<Button onClick={() => setSearch("")}>Clear search</Button>}>
          Look for a security.txt file on their site first. If there is none, their support address is the next best place. Do not test systems without permission.
        </StatePanel>
      ) : (
        <>
          <div className="u-panel" style={{ background: "var(--c-sheet)", paddingBlock: 12 }}><ProgramRows programs={found} /></div>
          <p className="u-sm u-soft" style={{ marginTop: 20 }}>Rewards, if any, are set and paid by each program.</p>
        </>
      )}
    </SitePage>
  );
}
