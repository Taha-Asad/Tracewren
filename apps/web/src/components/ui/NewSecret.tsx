"use client";

import { PasswordInput, type PasswordInputProps } from "@mantine/core";
import type { Need } from "@/lib/secret-needs";
import { Icon } from "./Icon";

/** Where a password or passphrase is chosen: the field, and under it what is still missing. Never for one that already exists. */
export function NewSecret({ needs, ...field }: PasswordInputProps & { needs: Need[] }) {
  return (
    <div className="u-secret">
      <PasswordInput autoComplete="new-password" {...field} />
      <ul className="u-needs" aria-label="What it needs">
        {needs.map(({ text, met }) => (
          <li key={text} data-met={met ? "" : undefined}>
            <span className="u-needs-mark" aria-hidden="true">{met && <Icon name="check" size={12} weight={3} />}</span>
            <span>{text}<span className="u-sr">{met ? ": done" : ": not yet"}</span></span>
          </li>
        ))}
      </ul>
      <span className="u-sr" role="status">{needs.every((n) => n.met) ? "It has everything it needs." : ""}</span>
    </div>
  );
}
