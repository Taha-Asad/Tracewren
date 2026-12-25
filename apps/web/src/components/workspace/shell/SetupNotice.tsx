"use client";

import { useEffect, useState } from "react";
import { Note } from "@/components/ui/Bits";
import { ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { orgRequest } from "@/lib/api-client";
import type { Membership } from "../types";
import styles from "./shell.module.css";

const hiddenKey = (organizationId: string) => `tracewren_github_later_${organizationId}`;
const isHidden = (organizationId: string) => { try { return window.localStorage.getItem(hiddenKey(organizationId)) === "1"; } catch { return false; } };

/** DEC-048: leaving setup half way must not lose it, and an owner is told once that GitHub is still missing. */
export function SetupNotice({ org, inSettings, onFollow }: { org: Membership; inSettings: boolean; onFollow: (href: string) => (e: React.MouseEvent) => void }) {
  const id = org.organizationId;
  const unfinished = org.onboardingCompletedAt === null && (org.role === "ORG_OWNER" || org.role === "ORG_ADMIN");
  const ask = Boolean(org.onboardingCompletedAt) && org.role === "ORG_OWNER" && !inSettings;
  const [missing, setMissing] = useState<string | null>(null);

  // Asked again after a visit to Settings, where it is connected. No answer means no notice.
  useEffect(() => {
    if (!ask || isHidden(id)) return;
    let live = true;
    orgRequest<{ hasToken?: boolean } | null>(id, `/api/v1/organizations/${encodeURIComponent(id)}/github`, {}, "GitHub settings could not be read")
      .then((cfg) => { if (live) setMissing(cfg?.hasToken ? null : id); }, () => undefined);
    return () => { live = false; };
  }, [ask, id]);

  if (unfinished) {
    return <div className={styles.notice}><Note kind="wait" title="Setup is not finished." action={<ButtonLink href={`/onboarding?slug=${encodeURIComponent(org.organizationSlug)}`}>Continue setup</ButtonLink>}>Researchers cannot report to {org.organizationName} until it is.</Note></div>;
  }
  if (!ask || missing !== id) return null;
  const later = () => { try { window.localStorage.setItem(hiddenKey(id), "1"); } catch { /* Shown again next time. */ } setMissing(null); };
  return (
    <div className={styles.notice}>
      <Note
        kind="info" title="Connect your GitHub account."
        action={<span className="u-row"><span onClickCapture={onFollow("/settings#github")}><ButtonLink kind="quiet" href="/settings#github">Connect</ButtonLink></span><button type="button" className="u-iconbtn" aria-label="Hide this" onClick={later}><Icon name="x" size={18} /></button></span>}
      >
        Then every fix is checked against your real commits. Until you do, only configuration changes can be linked.
      </Note>
    </div>
  );
}
