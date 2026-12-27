import type { ProgramItem, ProgramRole } from "./types";
import { mapServerProgram } from "./storage";
import { orgRequest, readApiError, verifyStepUp } from "@/lib/api-client";

export interface GitHubCommitData {
  sha: string;
  shortSha: string;
  authorName: string;
  authorEmail: string;
  authorLogin: string | null;
  authorAvatar: string | null;
  message: string;
  committedAt: string;
  gpgVerified: boolean;
  gpgReason: string;
  gpgSignature: string | null;
  htmlUrl: string;
  repoUrl: string;
  comparisonStatus: string;
  aheadBy: number;
  behindBy: number;
  targetBranch: string;
  verifiedAt: string;
}

export async function createWorkspaceApi(params: {
  orgName: string;
  slug: string;
  domain?: string;
}): Promise<{ organizationSlug?: string; slug?: string; [key: string]: unknown }> {
  const res = await fetch("/api/auth/create-workspace", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    const rawMsg = Array.isArray(errorData.message)
      ? errorData.message.join(". ")
      : errorData.message;
    throw new Error(rawMsg || "Failed to provision workspace. Slug may already be taken.");
  }

  return res.json();
}

/**
 * FR-1.3c (1) / FR-2.4: creates a program on the server after a fresh TOTP step-up. The program
 * inherits the organization recovery key server-side; the returned row is what the UI shows.
 */
export async function createProgramApi(params: {
  name: string;
  slug: string;
  visibility: "PUBLIC" | "INVITE_ONLY";
  inScope: string[];
  outOfScope: string[];
  safeHarborPolicy: string;
  /** Left out only when no GitHub account is connected. */
  repository?: string;
  organizationId: string;
  totpCode: string;
}): Promise<ProgramItem> {
  await verifyStepUp(params.totpCode);
  const { totpCode: _code, ...body } = params;
  const result = await orgRequest<{ program?: Record<string, unknown> }>(
    params.organizationId,
    "/api/v1/programs",
    { method: "POST", body },
    "The program was not created",
  );
  if (!result.program) throw new Error("The server did not return the new program.");
  return mapServerProgram(result.program);
}

/** Sets or removes a program's banner. The authenticator code was checked just before, by creating or changing the program. */
export async function saveBannerApi(organizationId: string, programId: string, banner: Blob | null): Promise<void> {
  const res = await fetch(`/api/v1/programs/${encodeURIComponent(programId)}/banner`, {
    method: banner ? "PUT" : "DELETE",
    credentials: "include",
    headers: { "x-organization-id": organizationId, ...(banner ? { "Content-Type": banner.type } : {}) },
    ...(banner ? { body: banner } : {}),
  });
  if (!res.ok) throw new Error(await readApiError(res, "The banner was not saved"));
}

export interface MemberInviteResponse {
  success: boolean;
  onboardingUrl?: string;
  directAccepted?: boolean;
  message?: string;
  smtpSent?: boolean;
}

/** FR-1.3c (3): invites a defender to a program after a fresh TOTP step-up. Throws on any failure. */
export async function sendMemberInviteApi(params: {
  email: string;
  role: string;
  programName: string;
  programSlug: string;
  organizationId: string;
  totpCode: string;
}): Promise<MemberInviteResponse> {
  await verifyStepUp(params.totpCode);
  const { totpCode: _code, ...body } = params;
  return orgRequest<MemberInviteResponse>(
    params.organizationId,
    "/api/v1/invitations/send",
    { method: "POST", body },
    "The invitation was not sent",
  );
}

/** FR-6.2: asks the server about a commit. It looks in the repository of the report's program, with the token from Settings. */
export async function checkCommitApi(params: { organizationId: string; reportId: string; commitSha: string; targetBranch?: string }): Promise<GitHubCommitData> {
  const { organizationId, ...body } = params;
  const result = await orgRequest<{ verified?: boolean; data?: GitHubCommitData }>(
    organizationId,
    `/api/v1/organizations/${encodeURIComponent(organizationId)}/github/verify-commit`,
    { method: "POST", body },
    "This commit could not be checked",
  );
  if (result.verified !== true || !result.data) throw new Error("GitHub could not confirm this commit.");
  return result.data;
}

export async function assignReportDefenderApi(
  reportId: string,
  params: { defenderId?: string; defenderEmail?: string; defenderName?: string }
): Promise<Record<string, unknown>> {
  const res = await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}/assign`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(params),
  });
  if (!res.ok) throw new Error(await readApiError(res, "The report was not reassigned"));
  return res.json();
}

export interface ProgramChange {
  name?: string;
  visibility?: "PUBLIC" | "INVITE_ONLY";
  policyMarkdown?: string;
  /** Empty removes the address. */
  contactEmail?: string;
  inScope?: string[];
  outOfScope?: string[];
  repository?: string;
  paused?: boolean;
}

/** G-11: changes or pauses a program after a fresh TOTP step-up. */
export async function updateProgramApi(params: { organizationId: string; programId: string; change: ProgramChange; totpCode: string; /** The code was already checked; it works only once. */ verified?: boolean }): Promise<void> {
  if (!params.verified) await verifyStepUp(params.totpCode);
  await orgRequest(params.organizationId, `/api/v1/programs/${encodeURIComponent(params.programId)}`, { method: "PATCH", body: params.change }, "The program was not changed");
}

/** G-12 / FR-1.3c (3): changes a member's role after a fresh TOTP step-up. */
export async function changeRoleApi(params: { organizationId: string; defenderId: string; change: { programRole?: ProgramRole; organizationRole?: "ORG_ADMIN" | "ORG_DEFENDER" }; totpCode: string }): Promise<void> {
  await verifyStepUp(params.totpCode);
  await orgRequest(params.organizationId, `/api/v1/defenders/${encodeURIComponent(params.defenderId)}/role`, { method: "PATCH", body: params.change }, "The role was not changed");
}
