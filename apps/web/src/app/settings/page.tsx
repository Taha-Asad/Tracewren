"use client";

import { useEffect, useState } from "react";
import { GithubSettings } from "@/components/settings/GithubSettings";
import { KeysSettings } from "@/components/settings/KeysSettings";
import { RecoveryKeySettings } from "@/components/settings/RecoveryKeySettings";
import { RewrapSettings } from "@/components/settings/RewrapSettings";
import { SettingsSection } from "@/components/settings/SettingsSection";
import { SlackSettings } from "@/components/settings/SlackSettings";
import styles from "@/components/settings/settings.module.css";
import { StorageQuotaPanel } from "@/components/workspace/quota/StorageQuotaPanel";
import type { Membership, UserProfile } from "@/components/workspace/types";
import { WorkspaceGate } from "@/components/workspace/WorkspaceGate";

const GROUPS = [
  { title: "You", items: [["keys", "Your keys"]] },
  { title: "This workspace", items: [["recovery", "Recovery key"], ["reseal", "Re-seal reports"], ["storage", "Storage"], ["github", "GitHub"], ["slack", "Slack"]] },
] as const;
/** Section names used in links before the redesign. */
const OLD: Record<string, string> = { reencrypt: "reseal", notifications: "slack" };

function sectionFrom(hash: string): string {
  const id = OLD[hash.slice(1)] ?? hash.slice(1);
  return GROUPS.some((g) => g.items.some(([i]) => i === id)) ? id : "keys";
}

function Sections({ org, user }: { org: Membership; user: UserProfile }) {
  const [here, setHere] = useState("keys");
  const [stale, setStale] = useState(0);
  useEffect(() => {
    let live = true;
    const read = () => {
      if (window.location.hash === "#members") return window.location.replace("/workspace?view=people");
      if (live) setHere(sectionFrom(window.location.hash));
    };
    queueMicrotask(read);
    window.addEventListener("hashchange", read);
    return () => { live = false; window.removeEventListener("hashchange", read); };
  }, []);

  const isOwner = org.role === "ORG_OWNER";
  const canView = isOwner || org.role === "ORG_ADMIN";
  const id = org.organizationId;
  return (
    <>
      <h1 style={{ fontSize: "var(--type-h1)", marginBottom: "var(--space-6)" }}>Settings</h1>
      <div className={styles.layout}>
        <nav className={styles.side} aria-label="Settings">
          {GROUPS.map((g) => [<h2 key={g.title}>{g.title}</h2>, ...g.items.map(([i, label]) => <a key={i} href={`#${i}`} aria-current={here === i ? "page" : undefined}>{label}</a>)])}
        </nav>
        {here === "keys" && <SettingsSection id="keys" title="Your keys" description="These open the reports sealed to you, in every workspace you belong to. Only the public half is on our server."><KeysSettings userName={user.fullName || user.email} userEmail={user.email} onRewrapNeeded={() => setStale((n) => n + 1)} /></SettingsSection>}
        {here === "recovery" && <SettingsSection id="recovery" title="Recovery key" description="The key you keep offline. It opens every report if all your defenders lose theirs."><RecoveryKeySettings key={id} organizationId={id} organizationName={org.organizationName} isOwner={isOwner} /></SettingsSection>}
        {here === "reseal" && <SettingsSection id="reseal" title="Re-seal reports" description="When someone leaves or a key changes, older reports are sealed again for the people who should still read them. It happens on this device."><RewrapSettings key={id} organizationId={id} stale={stale} /></SettingsSection>}
        {here === "storage" && <SettingsSection id="storage" title="Storage" description="Space for researcher replies and security actions is kept aside, so a full workspace never blocks them."><StorageQuotaPanel key={id} orgId={id} role={org.role} /></SettingsSection>}
        {here === "github" && <SettingsSection id="github" title="GitHub" description="Lets your team pick a fix from recent commits, and checks that it is really on your release branch."><GithubSettings key={id} organizationId={id} isOwner={isOwner} /></SettingsSection>}
        {here === "slack" && <SettingsSection id="slack" title="Slack" description="Tells your channel when a report arrives, moves or misses a deadline."><SlackSettings key={id} organizationId={id} isOwner={isOwner} canView={canView} /></SettingsSection>}
      </div>
    </>
  );
}

/** Researchers have keys but no workspace, so their settings are just those. */
function OwnKeys({ user }: { user: UserProfile }) {
  return (
    <>
      <h1 style={{ fontSize: "var(--type-h1)", marginBottom: "var(--space-6)" }}>Settings</h1>
      <SettingsSection id="keys" title="Your keys" description="These open the reports you sent and every reply to them. Only the public half is on our server."><KeysSettings userName={user.fullName || user.email} userEmail={user.email} onRewrapNeeded={() => undefined} /></SettingsSection>
    </>
  );
}

/** SCR-10 / SCR-11: personal keys and workspace security settings. People are managed in the workspace itself. */
export default function SettingsPage() {
  return <WorkspaceGate here="settings" onGo={(href) => window.location.assign(href)} alone={(user) => <OwnKeys user={user} />}>{({ org, user }) => <Sections org={org} user={user} />}</WorkspaceGate>;
}
