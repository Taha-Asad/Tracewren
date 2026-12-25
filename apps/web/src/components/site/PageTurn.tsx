import { ViewTransition, type ReactNode } from "react";

/**
 * Wraps a whole public or sign-in page. On navigation the new page slides up over the old one like a sheet of paper (page-turn in
 * globals.css); the header has its own name and stays put. It must be the outermost element of the page, or React skips it.
 * Browsers without view transitions, and reduced motion, just switch.
 */
export function PageTurn({ children }: { children: ReactNode }) {
  return <ViewTransition enter="page-turn" exit="page-turn" default="none">{children}</ViewTransition>;
}
