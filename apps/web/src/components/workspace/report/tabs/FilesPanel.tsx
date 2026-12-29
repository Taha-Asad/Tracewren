"use client";

import { useCallback } from "react";
import { SealedFiles, type FileGroup } from "@/components/files/SealedFiles";
import { isFromResearcher, type SealedFile } from "@/lib/attachments-client";
import { useKeySession } from "../../key-session";
import type { ReportItem } from "../../types";
import { addTeamFile, listReportFiles } from "../team-files";

const TAGS: Record<string, string> = { TEAM_SHARED: "the researcher can open it", TEAM_ONLY: "team only", FIX_PROOF: "proof of a fix, team only" };

/** DEC-048: what the researcher sent and what the team keeps or sends are two areas. The team only adds to its own. */
export function FilesPanel({ report, organizationId, canWrite }: { report: ReportItem; organizationId: string; canWrite: boolean }) {
  const { askToUnlock } = useKeySession();
  const list = useCallback(async (): Promise<SealedFile[]> => (report.uuid ? listReportFiles(report, organizationId) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the id of the report is used
    [organizationId, report.uuid]);
  const groups: FileGroup[] = [
    { id: "researcher", title: "Proof from the researcher", match: isFromResearcher, empty: "The researcher sent no files. You can ask for one in the conversation." },
    {
      id: "team", title: "Files from your team", match: (f) => !isFromResearcher(f), empty: "Nothing here yet.", tag: (f) => TAGS[f.area ?? ""] ?? null,
      add: canWrite && report.uuid ? [
        { label: "Add for the team", run: (file) => addTeamFile(report, organizationId, file, "TEAM_ONLY") },
        { label: "Send to the researcher", run: (file) => addTeamFile(report, organizationId, file, "TEAM_SHARED") },
      ] : undefined,
    },
  ];
  return <SealedFiles list={list} groups={groups} version={report.updatedAt} onLocked={askToUnlock} />;
}
