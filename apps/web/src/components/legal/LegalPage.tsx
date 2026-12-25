"use client";

import { useEffect, useState } from "react";
import { Figure } from "@/components/figures/Figure";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { SitePage } from "@/components/site/SitePage";
import { StatePanel } from "@/components/ui/Bits";
import { ButtonLink } from "@/components/ui/Button";
import { Loading } from "@/components/ui/Loading";

type State = { status: "loading" | "missing" | "failed" } | { status: "ready"; version: string; markdown: string };

/** Shows the owner's published text word for word. Until there is one, it says so. */
export function LegalPage({ doc, title }: { doc: "terms" | "privacy"; title: string }) {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    let live = true;
    void (async (): Promise<State> => {
      const res = await fetch(`/api/v1/public/legal/${doc}`);
      if (res.status === 404) return { status: "missing" };
      if (!res.ok) return { status: "failed" };
      const body = (await res.json()) as { version: string; markdown: string };
      return { status: "ready", version: body.version, markdown: body.markdown };
    })().catch((): State => ({ status: "failed" })).then((s) => { if (live) setState(s); });
    return () => { live = false; };
  }, [doc]);

  return (
    <SitePage>
      {state.status === "loading" && <Loading>Opening the {title}</Loading>}
      {state.status === "missing" && <StatePanel as="h1" art={<Figure name="empty" width={260} />} title={`The ${title} has not been published yet.`} actions={<ButtonLink href="/">Go to the start page</ButtonLink>}>Nobody is asked to accept it until it is here to read.</StatePanel>}
      {state.status === "failed" && <StatePanel as="h1" art={<Figure name="offline" width={260} />} title="This page did not load." actions={<ButtonLink href="/">Go to the start page</ButtonLink>}>Check your connection and open it again.</StatePanel>}
      {state.status === "ready" && (
        <article className="u-panel u-stack">
          <header><h1>{title}</h1><p className="u-soft">Version {state.version}</p></header>
          <SafeMarkdown content={state.markdown} />
        </article>
      )}
    </SitePage>
  );
}
