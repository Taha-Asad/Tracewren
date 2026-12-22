"use client";

import { useMantineColorScheme } from "@mantine/core";
import { flushSync } from "react-dom";
import { Icon } from "@/components/ui/Icon";

export function ThemeToggle() {
  const { setColorScheme } = useMantineColorScheme();

  const handleToggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    // Read current theme directly from the DOM attribute for instant, reliable state
    const currentScheme =
      document.documentElement.getAttribute("data-mantine-color-scheme") ||
      "light";
    const nextScheme = currentScheme === "dark" ? "light" : "dark";

    // Fallback if View Transitions API is not supported in the browser
    if (
      typeof document === "undefined" ||
      !("startViewTransition" in document) ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setColorScheme(nextScheme);
      document.documentElement.setAttribute(
        "data-mantine-color-scheme",
        nextScheme
      );
      return;
    }

    // Determine the exact center of the button as the ripple origin
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX || rect.left + rect.width / 2;
    const y = event.clientY || rect.top + rect.height / 2;

    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const doc = document as Document & {
      startViewTransition: (cb: () => void) => { ready: Promise<void> };
    };

    // Use flushSync so React immediately re-renders the DOM before the transition snapshot is captured
    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        setColorScheme(nextScheme);
      });
      document.documentElement.setAttribute(
        "data-mantine-color-scheme",
        nextScheme
      );
    });

    // Animate the incoming theme (::view-transition-new) as an expanding circular ripple
    transition.ready.then(() => {
      document.documentElement.animate(
        {
          clipPath: [
            `circle(0px at ${x}px ${y}px)`,
            `circle(${endRadius}px at ${x}px ${y}px)`,
          ],
        },
        {
          duration: 480,
          easing: "cubic-bezier(0.16, 1, 0.3, 1)",
          pseudoElement: "::view-transition-new(root)",
        }
      );
    });
  };

  return (
    <button type="button" className="u-iconbtn" onClick={handleToggle} aria-label="Switch between light and dark">
      <Icon name="sun" className="theme-toggle-icon-sun" />
      <Icon name="moon" className="theme-toggle-icon-moon" />
    </button>
  );
}
