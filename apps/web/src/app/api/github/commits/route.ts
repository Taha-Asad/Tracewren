import { NextRequest, NextResponse } from "next/server";
import { normalizeSafeBranch, normalizeSafeRepo, requireAuthenticatedSession } from "../_auth";

export async function POST(req: NextRequest) {
  const authError = await requireAuthenticatedSession(req);
  if (authError) return authError;

  try {
    const body = await req.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    const cleanRepo = normalizeSafeRepo(body?.repo);

    if (!cleanRepo) {
      return NextResponse.json(
        { ok: false, error: "Repository in valid 'owner/repo' format is required." },
        { status: 400 }
      );
    }

    const cleanBranch = normalizeSafeBranch(body?.branch, "main");
    if (!cleanBranch) {
      return NextResponse.json(
        { ok: false, error: "Invalid branch name." },
        { status: 400 }
      );
    }

    // FR-6.2c: 30 commits a page, older pages on request.
    const page = Number.isInteger(body?.page) && body.page >= 1 && body.page <= 100 ? body.page : 1;

    const headers: Record<string, string> = {
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "BugBountyTracker/1.0",
    };

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const [owner, repoName] = cleanRepo.split("/");
    const commitsUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/commits?sha=${encodeURIComponent(cleanBranch)}&per_page=30&page=${page}`;
    const commitsRes = await fetch(commitsUrl, { headers, signal: AbortSignal.timeout(10000) });

    if (!commitsRes.ok) {
      if (commitsRes.status === 404) {
        return NextResponse.json(
          { ok: false, error: `Repository '${cleanRepo}' or branch '${cleanBranch}' not found (404).` },
          { status: 404 }
        );
      }
      if (commitsRes.status === 401) {
        return NextResponse.json(
          { ok: false, error: "Access denied. A private repository needs a read-only token." },
          { status: 401 }
        );
      }
      return NextResponse.json(
        { ok: false, error: `GitHub API error (HTTP ${commitsRes.status}).` },
        { status: commitsRes.status }
      );
    }

    const commitsData = await commitsRes.json();

    if (!Array.isArray(commitsData)) {
      return NextResponse.json({ ok: true, commits: [] });
    }

    interface RawCommitItem {
      sha?: string;
      commit?: {
        message?: string;
        author?: { name?: string; email?: string; date?: string };
        verification?: { verified?: boolean; reason?: string };
      };
      author?: { login?: string; avatar_url?: string };
      html_url?: string;
    }

    const commits = commitsData
      .filter((c: RawCommitItem) => typeof c?.sha === "string" && c.sha.length > 0)
      .map((c: RawCommitItem) => {
        const sha = c.sha as string;
        return {
          sha,
          shortSha: sha.slice(0, 7),
          message: c.commit?.message?.split("\n")[0] || "No commit message",
          fullMessage: c.commit?.message || "",
          authorName: c.commit?.author?.name || c.author?.login || "Unknown Author",
          authorEmail: c.commit?.author?.email || "",
          authorLogin: c.author?.login || null,
          authorAvatar: c.author?.avatar_url || null,
          committedAt: c.commit?.author?.date || new Date().toISOString(),
          gpgVerified: Boolean(c.commit?.verification?.verified),
          gpgReason: c.commit?.verification?.reason || "unsigned",
          htmlUrl: c.html_url || `https://github.com/${cleanRepo}/commit/${sha}`,
        };
      });

    return NextResponse.json({ ok: true, commits });
  } catch {
    return NextResponse.json({ ok: false, error: "Internal error fetching GitHub commits." }, { status: 500 });
  }
}
