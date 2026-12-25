"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { decryptArmoredOpenPgpText, isArmoredPgpMessage, unlockPrivateKeyArmored } from "@/lib/openpgp-v6";

/** A sealed text is waiting for a key, readable, or not addressed to the key that is open. */
export type SealedText = { state: "plain"; text: string } | { state: "locked" | "opening" | "unreadable"; text: null };

interface KeySession {
  unlocked: boolean;
  fingerprint: string | null;
  /** Throws when the passphrase does not open the key. */
  unlock: (privateKeyArmored: string, passphrase: string) => Promise<void>;
  lock: () => void;
  read: (sealed?: string | null) => SealedText;
  request: (sealed: string[]) => void;
  /** Runs one task with the opened key. The key is passed in, never stored by the caller. */
  withKey: <T>(task: (unlockedArmored: string) => Promise<T>) => Promise<T>;
  askToUnlock: () => void;
  asking: boolean;
  stopAsking: () => void;
}

/** An opened key locks itself after this long without a sign of the person (decided 2026-12-22, DEC-041). */
export const IDLE_LOCK_MS = 15 * 60_000;
const IDLE_CHECK_MS = 10_000;
const SIGNS_OF_LIFE = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;

const Context = createContext<KeySession | null>(null);

/** FR-3.6 key hygiene: the opened key and everything read with it live in this tab's memory and go when it is locked. */
export function KeySessionProvider({ children }: { children: ReactNode }) {
  const key = useRef<string | null>(null);
  const pending = useRef(new Set<string>());
  const [fingerprint, setFingerprint] = useState<string | null>(null);
  const [opened, setOpened] = useState<ReadonlyMap<string, string | null>>(new Map());
  const [asking, setAsking] = useState(false);

  const lock = useCallback(() => {
    key.current = null;
    pending.current.clear();
    setFingerprint(null);
    setOpened(new Map());
  }, []);

  const open = fingerprint !== null;
  useEffect(() => {
    if (!open) return;
    let last = Date.now();
    // The clock is compared, not counted: timers stop while a laptop sleeps, and the first touch after that must lock, not extend.
    const check = () => {
      if (Date.now() - last < IDLE_LOCK_MS) return false;
      lock();
      return true;
    };
    const seen = () => { if (!check()) last = Date.now(); };
    const timer = setInterval(check, IDLE_CHECK_MS);
    for (const sign of SIGNS_OF_LIFE) window.addEventListener(sign, seen, { capture: true, passive: true });
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      for (const sign of SIGNS_OF_LIFE) window.removeEventListener(sign, seen, { capture: true });
      document.removeEventListener("visibilitychange", check);
    };
  }, [open, lock]);

  const unlock = useCallback(async (privateKeyArmored: string, passphrase: string) => {
    const result = await unlockPrivateKeyArmored({ privateKeyArmored, passphrase });
    key.current = result.unlockedArmored;
    pending.current.clear();
    setOpened(new Map());
    setFingerprint(result.fingerprint);
    setAsking(false);
  }, []);

  const request = useCallback((sealed: string[]) => {
    const armored = key.current;
    if (!armored) return;
    for (const text of sealed) {
      if (!isArmoredPgpMessage(text) || pending.current.has(text)) continue;
      pending.current.add(text);
      void decryptArmoredOpenPgpText({ armoredMessage: text, privateKeyArmored: armored, passphrase: "" })
        .catch(() => null)
        .then((plain) => {
          // Locked, or another key opened, while this was running: drop the result.
          if (key.current === armored) setOpened((prev) => new Map(prev).set(text, plain));
        });
    }
  }, []);

  const read = useCallback((sealed?: string | null): SealedText => {
    if (!sealed) return { state: "plain", text: "" };
    if (!isArmoredPgpMessage(sealed)) return { state: "plain", text: sealed };
    if (!fingerprint) return { state: "locked", text: null };
    const plain = opened.get(sealed);
    if (plain === undefined) return { state: "opening", text: null };
    return plain === null ? { state: "unreadable", text: null } : { state: "plain", text: plain };
  }, [fingerprint, opened]);

  const withKey = useCallback(async <T,>(task: (k: string) => Promise<T>) => {
    if (!key.current) throw new Error("Unlock your key first.");
    return task(key.current);
  }, []);

  const askToUnlock = useCallback(() => setAsking(true), []);
  const stopAsking = useCallback(() => setAsking(false), []);
  const value = useMemo<KeySession>(
    () => ({ unlocked: fingerprint !== null, fingerprint, unlock, lock, read, request, withKey, askToUnlock, asking, stopAsking }),
    [fingerprint, unlock, lock, read, request, withKey, askToUnlock, asking, stopAsking],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useKeySession(): KeySession {
  const session = useContext(Context);
  if (!session) throw new Error("useKeySession needs a KeySessionProvider.");
  return session;
}

/** For places that also work outside a workspace, where no key can be open. */
export const useOpenKey = (): KeySession | null => useContext(Context);

/** Reads several sealed texts, opening them when a key is available. */
export function useSealed(sealed: Array<string | null | undefined>): SealedText[] {
  const { read, request, fingerprint } = useKeySession();
  const wanted = sealed.filter((s): s is string => isArmoredPgpMessage(s));
  const id = wanted.join("\u0000");
  useEffect(() => {
    if (fingerprint && id) request(id.split("\u0000"));
  }, [fingerprint, id, request]);
  return sealed.map(read);
}
