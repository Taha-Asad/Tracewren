"use client";

import { useMantineColorScheme } from "@mantine/core";
import { Icon } from "@/components/ui/Icon";

export function ThemeToggle() {
  const { setColorScheme } = useMantineColorScheme();
  // The attribute is what is on screen, whatever the stored choice says.
  const toggle = () => setColorScheme(document.documentElement.getAttribute("data-mantine-color-scheme") === "dark" ? "light" : "dark");
  return (
    <button type="button" className="u-iconbtn" onClick={toggle} aria-label="Switch between light and dark">
      <Icon name="sun" className="theme-toggle-icon-sun" />
      <Icon name="moon" className="theme-toggle-icon-moon" />
    </button>
  );
}
