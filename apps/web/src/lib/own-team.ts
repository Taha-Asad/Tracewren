import type { Membership } from "@/components/workspace/types";

/**
 * The visitor's place in the organization behind a program, or null for everyone else. Only decides what a page shows: the
 * server refuses a member's report to their own organization by itself (FR-1.2a). No answer counts as a visitor.
 */
export async function ownTeam(organizationId: string): Promise<Membership | null> {
  try {
    const res = await fetch("/api/auth/me", { credentials: "include", cache: "no-store" });
    if (!res.ok) return null;
    const { memberships } = (await res.json()) as { memberships?: Membership[] };
    return Array.isArray(memberships) ? memberships.find((m) => m.organizationId === organizationId) ?? null : null;
  } catch {
    return null;
  }
}

export const canEditPrograms = (team: Membership) => team.role === "ORG_OWNER" || team.role === "ORG_ADMIN";

/** A place in the workspace of this very organization, for people who belong to several. */
export const teamHref = (team: Membership, view?: "programs") => `/workspace?${new URLSearchParams({ ...(view ? { view } : {}), orgId: team.organizationId })}`;
