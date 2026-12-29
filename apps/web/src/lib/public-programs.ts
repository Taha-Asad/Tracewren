export interface PublicProgram {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  visibility: string;
  policyMarkdown?: string;
  inScope?: string[];
  outOfScope?: string[];
  contactEmail?: string | null;
  submissionsPaused?: boolean;
  /** Where the company's banner is. Only on a single program, not in the list. */
  banner?: string | null;
  targets?: Array<{ severity: string; firstReplyHours: number; fixDays: number }>;
  organization?: { id: string; name: string; slug: string; domain?: string | null; domainVerified?: boolean };
}

export type AssetKind = "web" | "api" | "mobile" | "desktop";

/** Picks the small picture for a program from what it lists as in scope. */
export function assetKind(program: Pick<PublicProgram, "inScope" | "name">): AssetKind {
  const text = `${program.name} ${(program.inScope ?? []).join(" ")}`.toLowerCase();
  if (/android|\bios\b|iphone|mobile/.test(text)) return "mobile";
  if (/desktop|windows|macos|electron/.test(text)) return "desktop";
  if (/\bapi\b|api\.|\/api|\/v\d/.test(text)) return "api";
  return "web";
}

/** null means the directory could not be reached; an empty list means nothing is published. */
export async function loadPublicPrograms(): Promise<PublicProgram[] | null> {
  try {
    const res = await fetch("/api/v1/public/programs");
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}
