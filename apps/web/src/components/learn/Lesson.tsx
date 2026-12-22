"use client";

import { useState } from "react";
import { SitePage } from "@/components/site/SitePage";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import styles from "./learn.module.css";

const PARTS = [
  { title: "Name the place", text: "Choose the system and the kind of problem. These two stay readable, so the right person is told.", field: "Affected system", value: "api.northstar.example", tip: "Pick from what the program lists" },
  { title: "Say what happens", text: "One sentence about the result. Leave out guesses about the code.", field: "What happens, and why it matters", value: "Changing workspace_id returns another workspace’s exports.", tip: "Result first, then who it hurts" },
  { title: "Write steps a stranger can follow", text: "Number them. Say which test accounts you used.", field: "Steps to reproduce", value: "1. Create workspaces A and B with two test accounts.\n2. Signed in to A, request B’s export.\n3. The response contains B’s metadata.", tip: "Numbered, with the accounts you used" },
];

export function Lesson() {
  const [at, setAt] = useState(0);
  const part = PARTS[at];
  return (
    <SitePage>
      <div className={styles.lesson}>
        <div className={styles.lessonWords}>
          <ButtonLink href="/learn" kind="plain" icon="back">All steps</ButtonLink>
          <div className="u-stack" aria-live="polite">
            <h1>{part.title}</h1>
            <p className="u-lead u-soft">{part.text}</p>
          </div>
          <div className={styles.dots} role="img" aria-label={`Part ${at + 1} of 3`}>
            {PARTS.map((p, i) => <i key={p.title} data-done={i <= at ? "" : undefined} data-now={i === at ? "" : undefined} />)}
          </div>
          <div className="u-row">
            {at < 2 ? <Button size="lg" onClick={() => setAt(at + 1)}>Next</Button> : <ButtonLink size="lg" href="/programs">Find a program</ButtonLink>}
            {at > 0 && <Button size="lg" kind="quiet" onClick={() => setAt(at - 1)}>Back</Button>}
          </div>
        </div>
        <div className={styles.sample} aria-label="Sample report">
          {PARTS.map((p, i) => (
            <div key={p.field} data-now={i === at ? "" : undefined}>
              <b>{p.field}</b>
              <p>{p.value}</p>
              {i === at && <span><Icon name="arrow" size={18} />{p.tip}</span>}
            </div>
          ))}
        </div>
      </div>
    </SitePage>
  );
}
