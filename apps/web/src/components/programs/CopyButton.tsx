"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import type { IconName } from "@/components/ui/Icon";

/** Copies a text and says whether it worked, on the button and to a screen reader. */
export function CopyButton({ text, what, icon = "copy", size, children }: { text: string | (() => string); /** What is copied, for the message: "address". */ what: string; icon?: IconName; size?: "md" | "lg"; children: string }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    const done = await Promise.resolve().then(() => navigator.clipboard.writeText(typeof text === "string" ? text : text())).then(() => true, () => false);
    setCopied(done);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(null), 2500);
  };
  return (
    <>
      <Button kind="quiet" size={size} icon={copied ? "check" : copied === false ? "warn" : icon} onClick={() => void copy()}>{copied ? "Copied" : copied === false ? "Could not copy" : children}</Button>
      <span className="u-sr" role="status">{copied ? `The ${what} was copied.` : copied === false ? `Copying is blocked in this browser. Select the ${what} instead.` : ""}</span>
    </>
  );
}
