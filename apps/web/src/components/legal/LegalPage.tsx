"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Figure } from "@/components/figures/Figure";
import { SafeMarkdown } from "@/components/SafeMarkdown";
import { PrivacyArt, TermsArt } from "@/components/text/art";
import { TextPage } from "@/components/text/TextPage";
import styles from "@/components/text/text.module.css";
import { SitePage } from "@/components/site/SitePage";
import { Icon } from "@/components/ui/Icon";
import { StatePanel } from "@/components/ui/Bits";
import { ButtonLink } from "@/components/ui/Button";
import { Loading } from "@/components/ui/Loading";
import { BRAND } from "@/lib/brand";
import { outlineMarkdown } from "@/lib/markdown-pipeline";

type State = { status: "loading" | "missing" | "failed" } | { status: "ready"; version: string; markdown: string };

const MEANWHILE: Array<[href: string, title: string, text: string]> = [
  ["/security", "What we can read", "Which parts of a report are open to us, and which stay sealed."],
  ["/safe-harbor", "Standard safe harbor terms", "The disclose.io text, for programs that did not write their own."],
];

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

  const text = useMemo(() => (state.status === "ready" ? outlineMarkdown(state.markdown, title) : null), [state, title]);
  const art = doc === "terms" ? <TermsArt /> : <PrivacyArt />;

  if (state.status === "loading") return <SitePage><Loading>Opening the {title}</Loading></SitePage>;
  if (state.status === "failed") return <SitePage><StatePanel as="h1" art={<Figure name="offline" width={260} />} title="This page did not load." actions={<ButtonLink href="/">Go to the start page</ButtonLink>}>Check your connection and open it again.</StatePanel></SitePage>;
  if (!text) {
    return (
      <TextPage title={title} art={art} lead={`The ${title} has not been published yet. Nobody is asked to accept it until it is here to read.`}>
        <section>
          <h2>Until then</h2>
          <ul className={styles.ways}>{MEANWHILE.map(([href, name, about]) => <li key={href}><Link href={href}><Icon name="book" size={26} /><span><strong>{name}</strong><span>{about}</span></span><Icon name="right" size={22} /></Link></li>)}</ul>
        </section>
      </TextPage>
    );
  }
  return (
    <TextPage title={title} art={art} parts={text.parts} lead={doc === "terms" ? `The agreement between you and ${BRAND} when you use it.` : `What ${BRAND} keeps about you, and why.`} facts={state.status === "ready" && <>Version {state.version}</>}>
      <SafeMarkdown tree={text.tree} className={styles.prose} />
    </TextPage>
  );
}
