import type { DiscussionMessageItem, ProgramItem, ReportItem, TriageMemberItem } from "./types";
import type { GithubConnectionState } from "./github/types";
import { orgRequest, verifyStepUp } from "@/lib/api-client";

/** Maps an organization program from GET /api/v1/programs (FR-2.4 scope comes from the server only). */
export function mapServerProgram(d: Record<string, unknown>): ProgramItem {
  const slug = String(d.slug);
  return {
    id: (d.id as string) || `prog-${slug}`,
    name: (d.name as string) || slug,
    slug,
    visibility: d.visibility === "INVITE_ONLY" ? "INVITE_ONLY" : "PUBLIC",
    inScope: Array.isArray(d.inScope) ? (d.inScope as string[]) : [],
    outOfScope: Array.isArray(d.outOfScope) ? (d.outOfScope as string[]) : [],
    safeHarborPolicy: (d.policyMarkdown as string) || "",
    activeReportsCount: Number(d.activeReportsCount) || 0,
    defendersCount: Number(d.defendersCount) || 0,
    rfc9116Url: `/api/v1/programs/${slug}/security.txt`,
    contactEmail: (d.contactEmail as string) || null,
    repository: (d.repository as string) || null,
    bannerVersion: (d.bannerVersion as string) || null,
    paused: typeof d.submissionsPausedAt === "string",
    createdAt: d.createdAt ? String(d.createdAt) : "",
  };
}

function tenantQuery(orgId?: string | null, orgSlug?: string | null): string {
  const params = new URLSearchParams();
  if (orgId && orgId.trim()) params.set("orgId", orgId.trim());
  if (orgSlug && orgSlug.trim()) params.set("orgSlug", orgSlug.trim());
  return params.toString() ? `?${params.toString()}` : "";
}

/** Server lists are authoritative: an empty array means "none", null means the request failed. */
async function fetchTenantList<T>(path: string, orgId?: string | null, orgSlug?: string | null): Promise<T[] | null> {
  try {
    const res = await fetch(`${path}${tenantQuery(orgId, orgSlug)}`, {
      credentials: "include",
      headers: orgId ? { "x-organization-id": orgId } : undefined,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) ? (data as T[]) : null;
  } catch {
    return null;
  }
}

export async function fetchServerPrograms(orgId?: string | null, orgSlug?: string | null): Promise<ProgramItem[] | null> {
  const rows = await fetchTenantList<Record<string, unknown>>("/api/v1/programs", orgId, orgSlug);
  return rows ? rows.map(mapServerProgram) : null;
}

export async function fetchServerDefenders(orgId?: string | null, orgSlug?: string | null): Promise<TriageMemberItem[] | null> {
  return fetchTenantList<TriageMemberItem>("/api/v1/defenders", orgId, orgSlug);
}

const REPORT_PAGE = 200;
/** The queue sorts by deadline, so it needs every open report. Past this many, search asks the server instead. */
export const REPORT_LIMIT = 2_000;

export interface ReportList { items: ReportItem[]; total: number }

async function reportPage(params: Record<string, string>, orgId: string): Promise<{ items: ReportItem[]; nextCursor: string | null; total: number } | null> {
  try {
    const res = await fetch(`/api/v1/reports?${new URLSearchParams({ orgId, ...params })}`, { credentials: "include", headers: { "x-organization-id": orgId } });
    if (!res.ok) return null;
    const page = (await res.json()) as { items?: unknown; nextCursor?: unknown; total?: unknown };
    if (!Array.isArray(page.items)) return null;
    return { items: page.items as ReportItem[], nextCursor: typeof page.nextCursor === "string" ? page.nextCursor : null, total: Number(page.total) || page.items.length };
  } catch {
    return null;
  }
}

/** Every report of the workspace, page by page. A page that fails fails the whole list: half a queue would mislead. */
export async function fetchServerReports(orgId?: string | null): Promise<ReportList | null> {
  if (!orgId) return null;
  const items = new Map<string, ReportItem>();
  let cursor: string | null = null;
  let total = 0;
  do {
    const page = await reportPage({ limit: String(REPORT_PAGE), ...(cursor ? { cursor } : {}) }, orgId);
    if (!page) return null;
    for (const r of page.items) items.set(r.uuid ?? r.id, r);
    total = page.total;
    cursor = page.nextCursor;
  } while (cursor && items.size < REPORT_LIMIT);
  return { items: [...items.values()], total };
}

/** Finds reports by number, asset or id on the server. Titles are sealed, so it cannot search those. */
export async function searchServerReports(orgId: string, q: string): Promise<ReportItem[]> {
  return (await reportPage({ limit: "20", q }, orgId))?.items ?? [];
}

/** null means the messages could not be loaded, which is not the same as having none. */
export async function fetchServerDiscussions(
  reportId: string
): Promise<DiscussionMessageItem[] | null> {
  try {
    const res = await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}/discussions`, { credentials: "include" });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) return data;
    }
  } catch {
    // Reported as null below.
  }
  return null;
}

export async function fetchDiscussionEncryptionTargets(reportId: string, organizationId: string): Promise<{
  programId: string;
  guestPublicKey: string | null;
}> {
  const res = await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}`, {
    credentials: "include",
    headers: { "x-organization-id": organizationId },
  });
  if (!res.ok) throw new Error(`Could not load report encryption targets (${res.status}).`);
  const report = await res.json() as { programId?: unknown; guestPublicKey?: unknown };
  if (typeof report.programId !== "string") throw new Error("Report has no program encryption scope.");
  return {
    programId: report.programId,
    guestPublicKey: typeof report.guestPublicKey === "string" ? report.guestPublicKey : null,
  };
}

export async function postServerDiscussion(
  reportId: string,
  msg: Pick<DiscussionMessageItem, "content" | "lane"> & { recipientSetVersion: number }
): Promise<DiscussionMessageItem> {
    const res = await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}/discussions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(msg),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.success && data?.message) {
        return data.message;
      }
    }
    const reason = ((await res.json().catch(() => null)) as { message?: unknown } | null)?.message;
    if (reason === "STALE_RECIPIENT_SET_VERSION") throw new Error("The people on this program changed while you were writing. Send it again.");
    throw new Error(typeof reason === "string" && reason ? reason : `The message was not saved (${res.status}).`);
}

/** null means the report has no fix; undefined means the server could not be asked. */
export async function fetchServerRemediation(reportId: string): Promise<Record<string, unknown> | null | undefined> {
  try {
    const res = await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}/remediation`, { credentials: "include" });
    if (res.ok) return (await res.json().catch(() => null)) as Record<string, unknown> | null;
  } catch {
    // Reported as undefined below.
  }
  return undefined;
}

export async function postServerRemediation(
  reportId: string,
  data: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const res = await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}/remediation`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data),
  });
  const json = (await res.json().catch(() => null)) as { remediation?: Record<string, unknown>; message?: unknown } | null;
  if (!res.ok || !json?.remediation) {
    // Surface the server's FR-6.1 reason (wrong state, missing environment, ...) instead of a generic failure.
    const message = Array.isArray(json?.message) ? json?.message.join(" ") : json?.message;
    throw new Error(typeof message === "string" && message ? message : `The remediation record was not saved (HTTP ${res.status}).`);
  }
  return json.remediation;
}

/** The report's authoritative lifecycle state and version (GET /api/v1/reports/:id). */
export async function fetchServerReportState(reportId: string): Promise<{ state: string; stateVersion: number } | null> {
  try {
    const res = await fetch(`/api/v1/reports/${encodeURIComponent(reportId)}`, { credentials: "include" });
    if (!res.ok) return null;
    const body = (await res.json()) as { state?: unknown; stateVersion?: unknown };
    return typeof body.state === "string" && typeof body.stateVersion === "number"
      ? { state: body.state, stateVersion: body.stateVersion }
      : null;
  } catch {
    return null;
  }
}

export async function transitionServerReportState(
  reportId: string,
  targetState: string,
  extra: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const endpoint = `/api/v1/reports/${encodeURIComponent(reportId)}`;
  const currentResponse = await fetch(endpoint, { credentials: "include" });
  const current = await currentResponse.json().catch(() => null);
  if (!currentResponse.ok || !Number.isInteger(current?.stateVersion)) {
    throw new Error(current?.message || "Could not read the current report state version.");
  }
  const response = await fetch(`${endpoint}/state`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ targetState, expectedStateVersion: current.stateVersion, ...extra }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(result?.message || `Report state transition failed (HTTP ${response.status}).`);
  }
  return result as Record<string, unknown>;
}

export interface OffboardResult {
  success: boolean;
  recipientSetVersion: number;
  removedRecipients: number;
  affectedReportIds: string[];
  rewrapRequired: boolean;
}

/**
 * FR-3.8a / FR-1.3c (3): removes a defender from a program through the audited key-lifecycle route
 * (bumps recipientSetVersion and deletes their REPORT_RECIPIENT rows). Requires a fresh TOTP step-up.
 */
export async function offboardServerDefender(params: {
  orgId: string;
  programId: string;
  defenderId: string;
  totpCode: string;
}): Promise<OffboardResult> {
  await verifyStepUp(params.totpCode);
  return orgRequest<OffboardResult>(
    params.orgId,
    `/api/v1/programs/${encodeURIComponent(params.programId)}/defenders/${encodeURIComponent(params.defenderId)}/offboard`,
    { method: "POST", body: {} },
    "The member could not be removed",
  );
}

export async function fetchServerGithubConfig(
  orgId?: string | null
): Promise<GithubConnectionState | null> {
  if (!orgId) return null;
  try {
    const res = await fetch(`/api/v1/organizations/${encodeURIComponent(orgId)}/github`, { credentials: "include", headers: { "x-organization-id": orgId } });
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === "object") {
        return data;
      }
    }
  } catch {
    // Offline fallback
  }
  return null;
}

/** FR-6.4 / FR-1.3c (5): only ORG_OWNER, after a fresh TOTP step-up, may configure the GitHub PAT. */
export async function saveServerGithubConfig(
  orgId: string,
  config: GithubConnectionState | null,
  totpCode: string,
): Promise<void> {
  await verifyStepUp(totpCode);
  await orgRequest(orgId, `/api/v1/organizations/${encodeURIComponent(orgId)}/github`, { method: "POST", body: config }, "The GitHub connection was not saved");
}
