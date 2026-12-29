"use client";

import { useEffect, useState } from "react";

export type SignedInResearcher =
  | { status: "loading" }
  | { status: "guest" }
  | { status: "no-key"; email: string }
  | { status: "ready"; email: string; publicKeyArmor: string; fingerprint: string };

/**
 * UC-01 Branch A: when a session exists, submissions are made as the registered researcher and encrypted to
 * their newest active public key (the server checks the same key). Without a session the guest branch applies.
 */
export function useSignedInResearcher(): SignedInResearcher {
  const [state, setState] = useState<SignedInResearcher>({ status: "loading" });
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const me = await fetch("/api/auth/me", { credentials: "include" });
        if (!me.ok) return live && setState({ status: "guest" });
        const profile = (await me.json()) as { user?: { email?: string } };
        const email = profile.user?.email ?? "";
        const keysRes = await fetch("/api/v1/keys", { credentials: "include" });
        const keys = keysRes.ok
          ? ((await keysRes.json()) as Array<{ isActive: boolean; publicKeyArmor?: string; fingerprint: string; createdAt: string }>)
          : [];
        const active = keys
          .filter((k) => k.isActive && k.publicKeyArmor)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
        if (!live) return;
        setState(active ? { status: "ready", email, publicKeyArmor: active.publicKeyArmor!, fingerprint: active.fingerprint } : { status: "no-key", email });
      } catch {
        if (live) setState({ status: "guest" });
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  return state;
}
