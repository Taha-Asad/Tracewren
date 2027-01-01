import "@mantine/core/styles.css";
import "../styles/tokens.css";
import "./globals.css";
import "../styles/ui.css";

import type { ReactNode } from "react";
import { headers } from "next/headers";
import {
  ColorSchemeScript,
  MantineProvider,
  createTheme,
  mantineHtmlProps,
} from "@mantine/core";
import { RouteTrace } from "@/components/site/RouteTrace";
import { BRAND } from "@/lib/brand";
import { geist, geistMono } from "./fonts";

// Mantine needs ten steps per colour. The values used on screen are the tokens; these cover what Mantine derives itself.
const navyPalette = ["#F5F7FA", "#EDF1F5", "#CFD9E5", "#B7C3D2", "#8490A0", "#78869A", "#596779", "#53657B", "#24364F", "#17263D"] as const;
const redPalette = ["#FAEEEE", "#F3D9D9", "#F19C9C", "#E08080", "#C65050", "#B33A3A", "#B33A3A", "#B33A3A", "#982F2F", "#7E2626"] as const;
const amberPalette = ["#FAF3E7", "#F2E2C6", "#E2B467", "#D09A45", "#B97E28", "#A96B18", "#8A5611", "#8A5611", "#8A5611", "#6B420C"] as const;
const greenPalette = ["#EAF4EF", "#D2E7DD", "#7CC9A3", "#54AE82", "#35946A", "#237A57", "#237A57", "#237A57", "#1C6246", "#154A35"] as const;
const bluePalette = ["#EBF1F7", "#D3E0ED", "#94BDE5", "#6E9BC6", "#4A7CAB", "#315F8C", "#315F8C", "#315F8C", "#274C70", "#1D3954"] as const;

const theme = createTheme({
  primaryColor: "navy",
  primaryShade: { light: 9, dark: 7 },
  colors: { navy: navyPalette, gray: navyPalette, teal: navyPalette, red: redPalette, orange: amberPalette, yellow: amberPalette, green: greenPalette, blue: bluePalette },
  fontFamily: "var(--font-sans)",
  fontFamilyMonospace: "var(--font-mono)",
  headings: { fontFamily: "var(--font-sans)", fontWeight: "600" },
  defaultRadius: 8,
  respectReducedMotion: true,
  components: {
    Modal: { defaultProps: { closeButtonProps: { "aria-label": "Close" } } },
    Drawer: { defaultProps: { radius: 0, transitionProps: { duration: 380, exitDuration: 240, timingFunction: "var(--ease-out)" }, closeButtonProps: { "aria-label": "Close" } } },
  },
  fontSizes: { xs: "0.8125rem", sm: "0.875rem", md: "0.9375rem", lg: "1rem", xl: "1.125rem" },
});

export const metadata = {
  title: { default: `${BRAND}: private vulnerability disclosure, with verified fixes`, template: `%s | ${BRAND}` },
  description: "Private vulnerability disclosure and coordination. Reports are encrypted in the researcher's browser, and nothing closes as fixed until it is tested again.",
};

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Reading the request headers renders every route per request, which nonce-based CSP requires (NFR-05).
  const hdrs = await headers();
  const nonce = hdrs.get("x-nonce") ?? undefined;
  const hasSession = hdrs.get("x-has-session") === "1";
  return (
    <html lang="en" data-scroll-behavior="smooth" {...mantineHtmlProps} className={`${geist.variable} ${geistMono.variable}`}>
      <head>
        <ColorSchemeScript defaultColorScheme="light" nonce={nonce} />
      </head>

      <body suppressHydrationWarning data-has-session={hasSession ? "1" : "0"}>
        <MantineProvider theme={theme} defaultColorScheme="light">
          <RouteTrace />
          {children}
        </MantineProvider>
      </body>
    </html>
  );
}
