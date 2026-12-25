import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

interface Look {
  kind?: "primary" | "quiet" | "plain" | "danger" | "deep";
  size?: "md" | "lg";
  icon?: IconName;
  trail?: IconName;
  /** Working on it: shows a spinner and says so to a screen reader. Disable the button as well. */
  busy?: boolean;
  children: ReactNode;
}

function Inside({ icon, trail, busy, children }: Pick<Look, "icon" | "trail" | "busy" | "children">) {
  return (
    <>
      {busy ? <span className="u-spin" aria-hidden="true" /> : icon && <Icon name={icon} size={18} />}
      {children}
      {trail && <Icon name={trail} size={18} />}
    </>
  );
}

export function Button({ kind = "primary", size = "md", icon, trail, busy, children, className = "", type = "button", ...rest }: Look & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={`u-btn ${className}`.trim()} data-kind={kind} data-size={size} aria-busy={busy || undefined} {...rest}>
      <Inside icon={icon} trail={trail} busy={busy}>{children}</Inside>
    </button>
  );
}

export function ButtonLink({ kind = "primary", size = "md", icon, trail, children, href, className = "" }: Omit<Look, "busy"> & { href: string; className?: string }) {
  return (
    <Link href={href} className={`u-btn ${className}`.trim()} data-kind={kind} data-size={size}>
      <Inside icon={icon} trail={trail}>{children}</Inside>
    </Link>
  );
}
