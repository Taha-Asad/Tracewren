/** Step names and types for the setup flow. */
export const SETUP_STEPS = ["Workspace", "Two-step sign-in", "Domain", "Your key", "Recovery key", "People", "Open"];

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
