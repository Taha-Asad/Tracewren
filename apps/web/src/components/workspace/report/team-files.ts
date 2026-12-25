import { orgJsonHeaders, orgRequest } from "@/lib/api-client";
import { sealAndUploadFile, type SealedFile, type TeamFileArea } from "@/lib/attachments-client";
import { loadReportKeyring } from "@/lib/keyring";
import { fetchDiscussionEncryptionTargets } from "../storage";
import type { ReportItem } from "../types";
import { serverId } from "./report-actions";

const pathOf = (report: ReportItem) => `/api/v1/reports/${encodeURIComponent(serverId(report))}/attachments`;

export const listReportFiles = (report: ReportItem, organizationId: string) =>
  orgRequest<SealedFile[]>(organizationId, pathOf(report), {}, "The files could not be listed");

/**
 * DEC-048: seals a file for its area and uploads it. Only a shared file is sealed to the researcher's key; for the others
 * the server refuses a copy sealed to them and never lists it for them. Returns the id of the stored file.
 */
export async function addTeamFile(report: ReportItem, organizationId: string, file: File, area: TeamFileArea): Promise<string> {
  const id = serverId(report);
  const recipients = [...(await loadReportKeyring(organizationId, id)).publicKeys];
  if (area === "TEAM_SHARED") {
    const { guestPublicKey } = await fetchDiscussionEncryptionTargets(id, organizationId);
    if (!guestPublicKey) throw new Error("This report has no researcher key on file, so the researcher could not open the file. It was not sent.");
    recipients.push(guestPublicKey);
  }
  const post = (step: string, extra: object = {}) => (body: object) => fetch(`${pathOf(report)}/${step}`, { method: "POST", credentials: "include", headers: orgJsonHeaders(organizationId), body: JSON.stringify({ ...body, ...extra }) });
  return sealAndUploadFile({ reserve: post("reserve", { area }), commit: post("commit") }, file, recipients);
}
