"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import styles from "./security.module.css";

const FILE = "/.well-known/security.txt";
type State = { kind: "loading" | "none" | "down" } | { kind: "file"; text: string };

/** The service's own security.txt, read here so that a missing file or a stopped server is explained, not shown as an error page. */
export function SecurityContact() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const load = useCallback(async () => {
    try {
      const res = await fetch(FILE, { cache: "no-store" });
      const text = res.ok ? await res.text() : "";
      setState(text.includes("Contact:") ? { kind: "file", text } : { kind: res.status === 404 ? "none" : "down" });
    } catch {
      setState({ kind: "down" });
    }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the request answers
  useEffect(() => { void load(); }, [load]);
  return (
    <div className={styles.contact} role="status">
      {state.kind === "loading" && <p>Looking up the contact address.</p>}
      {state.kind === "file" && <><pre>{state.text.trim()}</pre><ButtonLink href={FILE} size="lg" kind="deep">Open security.txt</ButtonLink></>}
      {state.kind === "none" && <p><strong>No contact address is set yet.</strong> The people who run this copy of the site have not added one, so there is no security.txt to show.</p>}
      {state.kind === "down" && <><p><strong>The server is not answering.</strong> Our security.txt comes from it, so we cannot show the contact address right now.</p><Button size="lg" kind="deep" onClick={() => { setState({ kind: "loading" }); void load(); }}>Try again</Button></>}
    </div>
  );
}
