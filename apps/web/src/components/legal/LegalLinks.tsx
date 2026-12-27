import Link from "next/link";

/** Always in the footer. While a document is not published its page shows a draft and says so. */
export function LegalLinks() {
  return <><Link href="/terms">Terms of Use</Link><Link href="/privacy">Privacy Policy</Link></>;
}
