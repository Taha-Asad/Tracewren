export interface CachedAuthUser {
  id: string;
  email: string;
  fullName: string | null;
}

const AUTH_USER_CACHE_KEY = "caulvyn_nav_user";

/**
 * Reads the cached non-sensitive user summary for instant navbar hydration.
 */
export function getCachedAuthUser(): CachedAuthUser | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(AUTH_USER_CACHE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<CachedAuthUser>;
    if (typeof parsed?.id === "string" && typeof parsed?.email === "string") {
      return {
        id: parsed.id,
        email: parsed.email,
        fullName: typeof parsed.fullName === "string" ? parsed.fullName : null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Persists the non-sensitive user summary after login or session verification.
 */
export function setCachedAuthUser(user: CachedAuthUser): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(
      AUTH_USER_CACHE_KEY,
      JSON.stringify({
        id: user.id,
        email: user.email,
        fullName: user.fullName ?? null,
      }),
    );
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

/**
 * Clears the cached user summary on logout or invalid session.
 */
export function clearCachedAuthUser(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(AUTH_USER_CACHE_KEY);
  } catch {
    // Ignore storage access errors
  }
}
