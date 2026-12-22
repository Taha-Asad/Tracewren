import { NextRequest, NextResponse } from "next/server";
import { normalizeSafeOrg, requireAuthenticatedSession } from "../_auth";

export async function POST(req: NextRequest) {
  const authError = await requireAuthenticatedSession(req);
  if (authError) return authError;

  try {
    const body = await req.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    const hasOrgInput = body?.org !== undefined && body?.org !== null && body?.org !== "";
    const org = hasOrgInput ? normalizeSafeOrg(body.org) : null;

    if (hasOrgInput && !org) {
      return NextResponse.json(
        { ok: false, error: "Invalid GitHub organization or user handle." },
        { status: 400 }
      );
    }

    const headers: Record<string, string> = {
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "BugBountyTracker/1.0",
    };

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let reposUrl = "https://api.github.com/user/repos?per_page=100&affiliation=owner,collaborator,organization_member&sort=updated";

    if (!token && org) {
      reposUrl = `https://api.github.com/users/${encodeURIComponent(org)}/repos?per_page=100&sort=updated`;
    } else if (!token && !org) {
      return NextResponse.json(
        { ok: false, error: "A GitHub token or organization handle is required to discover repositories." },
        { status: 400 }
      );
    }

    const reposRes = await fetch(reposUrl, { headers, signal: AbortSignal.timeout(10000) });

    if (!reposRes.ok) {
      if (reposRes.status === 401) {
        return NextResponse.json(
          { ok: false, error: "Authentication failed. Token is invalid or expired." },
          { status: 401 }
        );
      }
      if (reposRes.status === 404) {
        return NextResponse.json(
          { ok: false, error: `GitHub entity '${org || "account"}' was not found.` },
          { status: 404 }
        );
      }
      return NextResponse.json(
        { ok: false, error: `GitHub API error: HTTP ${reposRes.status}` },
        { status: reposRes.status }
      );
    }

    const reposData = await reposRes.json();

    if (!Array.isArray(reposData)) {
      return NextResponse.json({ ok: true, repos: [] });
    }

    interface RawRepoItem {
      full_name?: string;
      name?: string;
      owner?: { login?: string; avatar_url?: string };
      private?: boolean;
      default_branch?: string;
      updated_at?: string;
      description?: string | null;
      html_url?: string;
    }

    const repos = reposData
      .filter((r: RawRepoItem) => typeof r?.full_name === "string" && r.full_name.length > 0)
      .map((r: RawRepoItem) => {
        const fullName = r.full_name as string;
        return {
          fullName,
          name: r.name || fullName.split("/")[1] || fullName,
          owner: r.owner?.login || fullName.split("/")[0],
          ownerAvatar: r.owner?.avatar_url || null,
          isPrivate: Boolean(r.private),
          defaultBranch: r.default_branch || "main",
          updatedAt: r.updated_at || new Date().toISOString(),
          description: r.description || null,
          htmlUrl: r.html_url || `https://github.com/${fullName}`,
        };
      });

    return NextResponse.json({ ok: true, repos });
  } catch {
    return NextResponse.json({ ok: false, error: "Internal error fetching GitHub repositories." }, { status: 500 });
  }
}
