"use client";

import { useCallback } from "react";
import { SealedFiles } from "@/components/files/SealedFiles";
import { orgJsonHeaders, orgRequest } from "@/lib/api-client";
import { sealAndUploadFile, type SealedFile } from "@/lib/attachments-client";
import { loadReportKeyring } from "@/lib/keyring";
import { useKeySession } from "../../key-session";
import { fetchDiscussionEncryptionTargets } from "../../storage";
import type { ReportItem } from "../../types";

/** The team's side of a report's files. */
export function FilesPanel({ report, organizationId, canWrite }: { report: ReportItem; organizationId: string; canWrite: boolean }) {
  const { askToUnlock } = useKeySession();
  const uuid = report.uuid;
  const path = uuid ? `/api/v1/reports/${encodeURIComponent(uuid)}/attachments` : null;
  const list = useCallback(async () => (path ? orgRequest<SealedFile[]>(organizationId, path, {}, "The files could not be listed") : []), [organizationId, path]);

  const add = async (file: File) => {
    if (!uuid) return;
    // The researcher must be able to open it too, so their key is added, like every message to them.
    const [{ publicKeys }, { guestPublicKey }] = await Promise.all([loadReportKeyring(organizationId, uuid), fetchDiscussionEncryptionTargets(uuid, organizationId)]);
    const post = (step: string) => (body: unknown) => fetch(`${path}/${step}`, { method: "POST", credentials: "include", headers: orgJsonHeaders(organizationId), body: JSON.stringify(body) });
    await sealAndUploadFile({ reserve: post("reserve"), commit: post("commit") }, file, guestPublicKey ? [...publicKeys, guestPublicKey] : publicKeys);
  };
  return <SealedFiles list={list} add={canWrite && uuid ? add : undefined} version={report.updatedAt} onLocked={askToUnlock} />;
}
