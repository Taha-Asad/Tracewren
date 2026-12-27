"use client";

import { useEffect, useRef, useState } from "react";
import { FilePick } from "@/components/ui/FilePick";
import { Button } from "@/components/ui/Button";
import { BANNER_ACCEPT, MIN_BANNER_WIDTH, makeBanner } from "@/lib/banner";
import styles from "./banner.module.css";

/** undefined leaves the banner as it is, null takes it away. */
export type BannerChoice = Blob | null | undefined;

/** The wide picture at the top of the program page, shown the way the page will show it. */
export function BannerField({ name, current, value, onChange, disabled }: { name: string; /** Where the banner in use now is. */ current?: string | null; value: BannerChoice; onChange: (banner: BannerChoice) => void; disabled?: boolean }) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<string | null>(null);
  const turn = useRef(0);
  useEffect(() => () => { if (made) URL.revokeObjectURL(made); }, [made]);

  const pick = async (next: File | null) => {
    const mine = ++turn.current; // A slower, earlier picture must not replace a later choice.
    setFile(next); setError(null); setMade(null); onChange(undefined);
    if (!next) return;
    try {
      const banner = await makeBanner(next);
      if (mine !== turn.current) return;
      setMade(URL.createObjectURL(banner));
      onChange(banner);
    } catch (err) {
      if (mine === turn.current) setError(err instanceof Error ? err.message : "This picture cannot be used.");
    }
  };
  const shown = made ?? (value === null ? null : current ?? null);
  return (
    <fieldset className={styles.field} disabled={disabled}>
      <FilePick label="Company banner (optional)" hint={`A wide picture, at least ${MIN_BANNER_WIDTH} pixels across`} icon="upload" accept={BANNER_ACCEPT} file={file} onPick={(f) => void pick(f)} error={error} />
      {shown && (
        <figure className={styles.preview}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a local or signed-in address, which the image service cannot read */}
          <div><img src={shown} alt="" /><strong>{name.trim() || "Your program"}</strong></div>
          <figcaption>How it looks on your program page.</figcaption>
        </figure>
      )}
      {current && !file && (value === null
        ? <div className={styles.gone}><p>The banner is removed when you save.</p><Button kind="quiet" onClick={() => onChange(undefined)}>Keep it</Button></div>
        : <Button kind="quiet" icon="trash" onClick={() => onChange(null)}>Remove the banner</Button>)}
    </fieldset>
  );
}
