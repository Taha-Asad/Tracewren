"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Icon } from "@/components/ui/Icon";
import { inkInView } from "./comic/camera";
import styles from "./seam.module.css";

const SEALED: Array<[string, string, string]> = [
  ["Title", "Workspace export crosses the authorization boundary", "tOaT0lu3ioop9h8ONukwaZ0xNRWagL8sXRTu+QaRE3ISQJmPOlL6"],
  ["What happened", "I changed workspace_id in the export request and got someone else’s file. Both workspaces are mine, so no customer data was touched.", "ZAWw3gpzlEvDTYgOSsNCH2GqmGg4MIMQZaJX3I0K3t7clItA8pohvtgg/e6C4NsbRtY4N1QYBUsPVyuXrfXPF2IhEZ3aVkzJfKKWwSz5SsFSG8IbdLgWig0Igsy1ANkeYx1S1V2r"],
  ["Attached file", "evidence-request.txt", "V66yDU3Z1pICuSScXpU+q0LkR7mWb2"],
];

/** Both layers hold both texts, one of them hidden, so every line sits at the same height on either side of the seam. */
function Layer({ ours }: { ours?: boolean }) {
  return (
    <div className={styles.layer} data-ours={ours || undefined} aria-hidden={ours || undefined}>
      <p className={styles.who}>{ours ? <>We see<Icon name="lock" size={22} /></> : <><Icon name="unlock" size={22} />You see</>}</p>
      {SEALED.map(([name, text, cipher]) => <div key={name}><small>{name}</small><p><span data-off={ours || undefined}>{text}</span><code data-off={!ours || undefined} aria-hidden="true">{cipher}</code></p></div>)}
    </div>
  );
}

/** One report under a line. Left of it is what the team reads, right of it is what we store. Scrolling moves the line until a person takes hold of it. */
export function SeamView() {
  const root = useRef<HTMLDivElement>(null), held = useRef(false);
  const [seam, setSeam] = useState(50);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const move = () => { frame = 0; if (root.current && !held.current) setSeam(Math.round(94 - 52 * inkInView(root.current.getBoundingClientRect().top - window.innerHeight * 0.1, window.innerHeight))); };
    const ask = () => { frame ||= requestAnimationFrame(move); };
    ask();
    window.addEventListener("scroll", ask, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", ask); };
  }, []);
  return (
    <div ref={root} className={styles.report} style={{ "--seam": `${seam}%` } as CSSProperties}>
      <Layer /><Layer ours />
      <i className={styles.handle} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9 6l-6 6 6 6M15 6l6 6-6 6" /></svg></i>
      <input type="range" min={6} max={94} value={seam} aria-label="Move the line between what your team reads and what we hold" aria-valuetext={`${seam} percent readable`} onChange={(e) => { held.current = true; setSeam(Number(e.target.value)); }} />
    </div>
  );
}
