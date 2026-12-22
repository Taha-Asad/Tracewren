import { NextRequest, NextResponse } from "next/server";
import {
  getApiBaseOrigin,
  normalizeSafeBranch,
  normalizeSafeRepo,
  normalizeSafeSha,
  requireAuthenticatedSession,
} from "../_auth";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const authError = await requireAuthenticatedSession(req);
  if (authError) return authError;

  try {
    const body = await req.json().catch(() => ({}));
    const cleanRepo = normalizeSafeRepo(body?.repoName);
    if (!cleanRepo) {
      return NextResponse.json(
        { verified: false, error: "Invalid repository format. Expected format: 'owner/repo'." },
        { status: 400 }
      );
    }

    const cleanSha = normalizeSafeSha(body?.commitSha);
    if (!cleanSha) {
      return NextResponse.json(
        { verified: false, error: "Invalid commit SHA. Please provide a valid 6 to 40-character hex identifier." },
        { status: 400 }
      );
    }

    const cleanBranch = normalizeSafeBranch(body?.targetBranch, "main");
    if (!cleanBranch) {
      return NextResponse.json(
        { verified: false, error: "Invalid target branch name." },
        { status: 400 }
      );
    }

    const [owner, repoSegment] = cleanRepo.split("/");
    const commitUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoSegment)}/commits/${encodeURIComponent(cleanSha)}`;
    const headers: Record<string, string> = {
      Accept: "application/vnd.github.v3+json",
      "User-Agent": "BugBountyTracker/1.0",
    };

    const token = typeof body?.githubToken === "string" ? body.githubToken.trim() : "";
    const orgId = typeof body?.organizationId === "string" ? body.organizationId.trim() : "";

    // When no explicit PAT is supplied and an organizationId is provided, delegate to NestJS so the
    // organization's stored AES-256-GCM PAT is decrypted and used strictly server-side (Audit #85 F1 / #93).
    if (!token && UUID_REGEX.test(orgId)) {
      const cookieToken = req.cookies.get("caulvyn_session")?.value?.trim() || "";
      const authHeader = req.headers.get("authorization") || "";
      const sessionBearer = /^bearer\s+/i.test(authHeader)
        ? authHeader.replace(/^bearer\s+/i, "").trim()
        : cookieToken;
      const backendRes = await fetch(
        `${getApiBaseOrigin()}/api/v1/organizations/${encodeURIComponent(orgId)}/github/verify-commit`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionBearer}`,
            "x-organization-id": orgId,
          },
          body: JSON.stringify({
            repoName: cleanRepo,
            commitSha: cleanSha,
            targetBranch: cleanBranch,
          }),
          signal: AbortSignal.timeout(15000),
        },
      );
      const backendData = await backendRes.json().catch(() => ({ verified: false, error: "Backend verification error." }));
      return NextResponse.json(backendData, { status: backendRes.status });
    }

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const commitRes = await fetch(commitUrl, { headers, signal: AbortSignal.timeout(10000) });

    if (!commitRes.ok) {
      if (commitRes.status === 404) {
        return NextResponse.json(
          {
            verified: false,
            error: `GitHub REST API v3: Repository '${cleanRepo}' or commit '${cleanSha.slice(0, 10)}' was not found (404 Not Found).`,
          },
          { status: 404 }
        );
      }
      if (commitRes.status === 403) {
        const remaining = commitRes.headers.get("x-ratelimit-remaining");
        if (remaining === "0") {
          return NextResponse.json(
            {
              verified: false,
              error: "GitHub API rate limit exceeded. Please retry in a few moments.",
            },
            { status: 429 }
          );
        }
        return NextResponse.json(
          {
            verified: false,
            error: "GitHub API access forbidden. Verify repository permissions or token scope.",
          },
          { status: 403 }
        );
      }
      return NextResponse.json(
        { verified: false, error: `GitHub API error (HTTP ${commitRes.status}).` },
        { status: commitRes.status }
      );
    }

    const commitData = await commitRes.json();
    const resolvedSha = typeof commitData?.sha === "string" && commitData.sha.length > 0 ? commitData.sha : cleanSha;

    let comparisonStatus = "unverified_branch";
    let behindBy = 0;
    let aheadBy = 0;
    let isMergedIntoTargetBranch = false;

    try {
      // Encode each branch path segment separately so slash-delimited branches (e.g. feature/fix) resolve cleanly.
      // SRS FR-6.2b: compare base=commit_sha ... head=target_branch -> 'identical' or 'ahead' proves ancestry on target_branch.
      const encodedBranch = cleanBranch
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
      const compareUrl = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoSegment)}/compare/${encodeURIComponent(resolvedSha)}...${encodedBranch}`;
      const compareRes = await fetch(compareUrl, { headers, signal: AbortSignal.timeout(10000) });
      if (compareRes.ok) {
        const compareData = await compareRes.json();
        comparisonStatus = compareData.status || "identical";
        aheadBy = compareData.ahead_by || 0;
        behindBy = compareData.behind_by || 0;
        isMergedIntoTargetBranch = comparisonStatus === "identical" || comparisonStatus === "ahead";
      }
    } catch {
      // Comparison failed; keep isMergedIntoTargetBranch = false (fail closed on ancestry)
    }

    const result = {
      verified: isMergedIntoTargetBranch,
      data: {
        sha: resolvedSha,
        shortSha: resolvedSha.slice(0, 7),
        authorName: commitData.commit?.author?.name || commitData.author?.login || "Unknown Author",
        authorEmail: commitData.commit?.author?.email || "unknown@github.com",
        authorLogin: commitData.author?.login || null,
        authorAvatar: commitData.author?.avatar_url || null,
        message: commitData.commit?.message || "No commit message provided.",
        committedAt: commitData.commit?.author?.date || new Date().toISOString(),
        gpgVerified: Boolean(commitData.commit?.verification?.verified),
        gpgReason: commitData.commit?.verification?.reason || "unsigned",
        gpgSignature: commitData.commit?.verification?.signature || null,
        htmlUrl: commitData.html_url || `https://github.com/${cleanRepo}/commit/${resolvedSha}`,
        repoUrl: `https://github.com/${cleanRepo}`,
        comparisonStatus,
        isMergedIntoTargetBranch,
        aheadBy,
        behindBy,
        targetBranch: cleanBranch,
        verifiedAt: new Date().toISOString(),
      },
    };

    return NextResponse.json(result, { status: 200 });
  } catch {
    return NextResponse.json({ verified: false, error: "Internal error verifying GitHub commit." }, { status: 500 });
  }
}
