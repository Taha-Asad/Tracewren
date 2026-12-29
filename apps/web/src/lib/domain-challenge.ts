/**
 * The TXT record that proves a domain (FR-2.5). It must equal AuthService.computeDomainChallengeToken in
 * apps/api/src/auth/auth.service.ts: the server compares the published record with that exact value.
 */
export async function domainChallenge(organizationId: string, domain: string): Promise<{ name: string; value: string }> {
  const clean = domain.toLowerCase().trim();
  const bytes = new TextEncoder().encode(`bbt-dns-challenge:${organizationId}:${clean}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  return { name: `_bbt-challenge.${clean}`, value: `bbt-verify=${hex.slice(0, 32)}` };
}
