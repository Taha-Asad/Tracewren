"use client";

import { useEffect } from "react";
import { Unplugged } from "@/components/art/Unplugged";
import { PlainPage } from "@/components/site/SitePage";
import { Button, ButtonLink } from "@/components/ui/Button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Only the reference: an error message could quote something the visitor typed.
    console.error("Page failed", error.digest ?? "no reference");
  }, [error]);
  return (
    <PlainPage
      title="That is on us."
      art={<Unplugged width={600} />}
      actions={<><Button size="lg" onClick={reset}>Try again</Button><ButtonLink href="/" size="lg" kind="quiet">Go to the start</ButtonLink></>}
    >
      Something failed on our side. Nothing you were typing was sent.{error.digest ? ` Reference ${error.digest}.` : ""}
    </PlainPage>
  );
}
