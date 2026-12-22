"use client";

import { useEffect, useRef, useState } from "react";
import { DeviceSettings } from "@/components/settings/DeviceSettings";
import { GithubSettings } from "@/components/settings/GithubSettings";
import { KeysSettings } from "@/components/settings/KeysSettings";
import { RecoveryKeySettings } from "@/components/settings/RecoveryKeySettings";
import { RewrapSettings } from "@/components/settings/RewrapSettings";
import { SettingsSection } from "@/components/settings/SettingsSection";
import { SignInSettings } from "@/components/settings/SignInSettings";
import { SlackSettings } from "@/components/settings/SlackSettings";
import styles from "@/components/settings/settings.module.css";
import { StorageQuotaPanel } from "@/components/workspace/quota/StorageQuotaPanel";
import type { Membership, UserProfile } from "@/components/workspace/types";
import { WorkspaceGate } from "@/components/workspace/WorkspaceGate";

const GROUPS = [
  { title: "You", items: [["keys", "Your keys"], ["sign-in", "Two-step sign-in"], ["devices", "Devices"]] },
  { title: "This workspace", items: [["recovery", "Recovery key"], ["reseal", "Re-seal reports"], ["storage", "Storage"], ["github", "GitHub"], ["slack", "Slack"]] },
] as const;
/** Section names used in links before the redesign. */
const OLD: Record<string, string> = { reencrypt: "reseal", notifications: "slack" };

type Group = (typeof GROUPS)[number];

function sectionFrom(hash: string, groups: readonly Group[]): string {
  const id = OLD[hash.slice(1)] ?? hash.slice(1);
  return groups.some((g) => g.items.some(([i]) => i === id)) ? id : "keys";
}

/** Everyone has the first group. People without a workspace, such as researchers, have only that one. */
function Sections({ org, user }: { org: Membership | null; user: UserProfile }) {
  const inWorkspace = org !== null;
  const groups = inWorkspace ? GROUPS : GROUPS.slice(0, 1);
  const [mfa, setMfa] = useState(user.mfaEnabled);
  const [here, setHere] = useState("keys");
  const [stale, setStale] = useState(0);
  useEffect(() => {
    let live = true;
    const read = () => {
      if (window.location.hash === "#members") return window.location.replace("/workspace?view=people");
      if (live) setHere(sectionFrom(window.location.hash, inWorkspace ? GROUPS : GROUPS.slice(0, 1)));
    };
    queueMicrotask(read);
    window.addEventListener("hashchange", read);
    return () => { live = false; window.removeEventListener("hashchange", read); };
  }, [inWorkspace]);

  // On a phone the sections are one sliding row: keep the open one in sight.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = nav.current;
    const link = row?.querySelector<HTMLElement>(`a[href="#${here}"]`);
    if (row && link && row.scrollWidth > row.clientWidth) row.scrollLeft += link.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - link.offsetWidth) / 2;
  }, [here]);

  const isOwner = org?.role === "ORG_OWNER";
  const canView = isOwner || org?.role === "ORG_ADMIN";
  const id = org?.organizationId ?? "";
  return (
    <>
      <h1 style={{ fontSize: "var(--type-h1)", marginBottom: "var(--space-6)" }}>Settings</h1>
      <div className={styles.layout}>
        <nav ref={nav} className={styles.side} aria-label="Settings">
          {groups.map((g) => [<h2 key={g.title}>{g.title}</h2>, ...g.items.map(([i, label]) => <a key={i} href={`#${i}`} aria-current={here === i ? "page" : undefined}>{label}</a>)])}
        </nav>
        {here === "keys" && <SettingsSection id="keys" title="Your keys" description="These open the reports sealed to you, and every reply to them. Only the public half is on our server."><KeysSettings userName={user.fullName || user.email} userEmail={user.email} mfaEnabled={mfa} onRewrapNeeded={() => setStale((n) => n + 1)} /></SettingsSection>}
        {here === "sign-in" && <SettingsSection id="sign-in" title="Two-step sign-in" description="Your password and a code from your phone. One without the other opens nothing."><SignInSettings email={user.email} mfaEnabled={mfa} onEnrolled={() => setMfa(true)} /></SettingsSection>}
        {here === "devices" && <SettingsSection id="devices" title="Devices" description="Every browser where your account is signed in right now."><DeviceSettings /></SettingsSection>}
        {org && here === "recovery" && <SettingsSection id="recovery" title="Recovery key" description="The key you keep offline. It opens every report if all your defenders lose theirs."><RecoveryKeySettings key={id} organizationId={id} organizationName={org.organizationName} isOwner={isOwner} /></SettingsSection>}
        {org && here === "reseal" && <SettingsSection id="reseal" title="Re-seal reports" description="When someone leaves or a key changes, older reports are sealed again for the people who should still read them. It happens on this device."><RewrapSettings key={id} organizationId={id} stale={stale} /></SettingsSection>}
        {org && here === "storage" && <SettingsSection id="storage" title="Storage" description="Space for researcher replies and security actions is kept aside, so a full workspace never blocks them."><StorageQuotaPanel key={id} orgId={id} role={org.role} /></SettingsSection>}
        {org && here === "github" && <SettingsSection id="github" title="GitHub" description="Lets your team pick a fix from recent commits, and checks that it is really on your release branch."><GithubSettings key={id} organizationId={id} isOwner={isOwner} /></SettingsSection>}
        {org && here === "slack" && <SettingsSection id="slack" title="Slack" description="Tells your channel when a report arrives, moves or misses a deadline."><SlackSettings key={id} organizationId={id} isOwner={isOwner} canView={canView} /></SettingsSection>}
      </div>
    </>
  );
}

/** SCR-10 / SCR-11: personal security and workspace settings. People are managed in the workspace itself. */
export default function SettingsPage() {
  return <WorkspaceGate here="settings" onGo={(href) => window.location.assign(href)} alone={(user) => <Sections org={null} user={user} />}>{({ org, user }) => <Sections org={org} user={user} />}</WorkspaceGate>;
}
