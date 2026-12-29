import Link from "next/link";
import { Checkbox } from "@mantine/core";
import { needsConsent, type LegalVersions } from "@/lib/legal";

/** FR-1.7: asked only for documents that are really published, each one linked. */
export function ConsentCheck({ versions, checked, onChange }: { versions: LegalVersions; checked: boolean; onChange: (checked: boolean) => void }) {
  if (!needsConsent(versions)) return null;
  return (
    <Checkbox
      required
      checked={checked}
      onChange={(e) => onChange(e.currentTarget.checked)}
      label={<>I have read and accept the {versions.terms && <Link href="/terms" target="_blank">Terms of Use</Link>}{versions.terms && versions.privacy && " and the "}{versions.privacy && <Link href="/privacy" target="_blank">Privacy Policy</Link>}.</>}
    />
  );
}
