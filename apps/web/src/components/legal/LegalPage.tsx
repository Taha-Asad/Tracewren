"use client";

import { useEffect, useMemo, useState } from "react";
import { Figure } from "@/components/figures/Figure";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { PrivacyArt, TermsArt } from "@/components/text/art";
import { TextPage } from "@/components/text/TextPage";
import styles from "@/components/text/text.module.css";
import { SitePage } from "@/components/site/SitePage";
import { StatePanel } from "@/components/ui/Bits";
import { ButtonLink } from "@/components/ui/Button";
import { Loading } from "@/components/ui/Loading";
import { LEGAL_DRAFT_DATE, LEGAL_DRAFTS } from "@/content/legal-drafts";
import { BRAND } from "@/lib/brand";
import { outlineMarkdown } from "@/lib/markdown-pipeline";

type State = { status: "loading" | "missing" | "failed" } | { status: "ready"; version: string; markdown: string };

const LEADS = { terms: `The rules for using ${BRAND}, for you and for us.`, privacy: `What ${BRAND} keeps about you, and why.` };

/** Shows the owner's published text word for word. Until there is one, a draft that nobody is asked to accept (DEC-050). */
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

  const text = useMemo(() => outlineMarkdown(state.status === "ready" ? state.markdown : LEGAL_DRAFTS[doc], title), [state, doc, title]);
  const art = doc === "terms" ? <TermsArt /> : <PrivacyArt />;

  if (state.status === "loading") return <SitePage><div style={{ minHeight: "70vh" }}><Loading>Opening the {title}</Loading></div></SitePage>;
  if (state.status === "failed") return <SitePage><StatePanel as="h1" art={<Figure name="offline" width={260} />} title="This page did not load." actions={<ButtonLink href="/">Go to the start page</ButtonLink>}>Check your connection and open it again.</StatePanel></SitePage>;
  return (
    <TextPage title={title} art={art} parts={text.parts} lead={LEADS[doc]} facts={state.status === "ready" ? <>Version {state.version}</> : <>Draft of {LEGAL_DRAFT_DATE}</>}>
      {state.status === "missing" && <p className={styles.draft} role="note"><strong>This is a draft and not in effect.</strong> It was written with the help of AI and no lawyer has checked it. Nobody is asked to accept it, and it will change before it is published.</p>}
      <SafeMarkdown tree={text.tree} className={styles.prose} />
    </TextPage>
  );
}
