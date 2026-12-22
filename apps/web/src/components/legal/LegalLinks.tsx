"use client";

import Link from "next/link";
import { useLegalVersions } from "@/lib/legal";

/** Footer links to the documents that are published. */
export function LegalLinks() {
  const { terms, privacy } = useLegalVersions();
  return <>{terms && <Link href="/terms">Terms of Use</Link>}{privacy && <Link href="/privacy">Privacy Policy</Link>}</>;
}
