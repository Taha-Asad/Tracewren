/** Step names and types for the setup flow. */
export const SETUP_STEPS = ["Workspace", "Two-step sign-in", "Domain", "Your key", "Recovery key", "People", "GitHub", "Open"];

export interface UserProfile {
  id: string;
  email: string;
  fullName: string | null;
  mfaEnabled: boolean;
  avatarUrl: string | null;
}

export interface Membership {
  organizationId: string;
  organizationName: string;
  organizationSlug: string;
  role: string;
  domain: string | null;
  domainVerified: boolean;
  onboardingCompletedAt?: string | null;
}

/** The first program as typed on the last step. Scope lists have one entry per line. */
export interface ProgramDetails { name: string; contactEmail: string; inScope: string; outOfScope: string }

export const scopeLines = (text: string) => [...new Set(text.split("\n").map((line) => line.trim()).filter(Boolean))];
