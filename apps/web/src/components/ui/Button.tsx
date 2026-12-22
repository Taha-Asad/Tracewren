import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

interface Look {
  kind?: "primary" | "quiet" | "plain" | "danger" | "deep";
  size?: "md" | "lg";
  icon?: IconName;
  trail?: IconName;
  children: ReactNode;
}

function Inside({ icon, trail, children }: Pick<Look, "icon" | "trail" | "children">) {
  return (
    <>
      {icon && <Icon name={icon} size={18} weight={1.9} />}
      {children}
      {trail && <Icon name={trail} size={18} weight={1.9} className="u-trail" />}
    </>
  );
}

export function Button({ kind = "primary", size = "md", icon, trail, children, className = "", type = "button", ...rest }: Look & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={`u-btn ${className}`.trim()} data-kind={kind} data-size={size} {...rest}>
      <Inside icon={icon} trail={trail}>{children}</Inside>
    </button>
  );
}

export function ButtonLink({ kind = "primary", size = "md", icon, trail, children, href, className = "" }: Look & { href: string; className?: string }) {
  return (
    <Link href={href} className={`u-btn ${className}`.trim()} data-kind={kind} data-size={size}>
      <Inside icon={icon} trail={trail}>{children}</Inside>
    </Link>
  );
}
