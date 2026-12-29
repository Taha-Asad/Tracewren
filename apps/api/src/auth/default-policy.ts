/** The starting policy of a new program. The team is asked to edit it during setup. */
export function defaultPolicyFor(organizationName: string, domain: string): string {
  return `# Vulnerability Disclosure Policy for ${organizationName}

## 1. Safe Harbor Guarantee
We consider security research conducted under this policy to be authorized. We will not initiate legal action against researchers who make a good-faith effort to avoid privacy violations, data destruction, and service interruption.

## 2. In-Scope Targets
* Primary Domain: ${domain}
* Associated web endpoints and APIs.

## 3. How to Report
Send reports through this program's page on BugBountyTracker. Your browser encrypts the report before it is sent, so only this team can read it.`;
}
