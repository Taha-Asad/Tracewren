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
import { BRAND } from "@/lib/brand";
import { geist, geistMono } from "./fonts";

const forestPalette = ["#EEF5F5", "#DCEAEA", "#A1CEC5", "#84CDC3", "#6DB5AB", "#4A9D93", "#2A6F69", "#18605D", "#174C49", "#0E3B39"] as const;

// Mantine's default gray with index 6 darkened from #868e96 (3.32:1) to #5f666d (5.82:1 on white),
// because gray[6] drives dimmed text and gray outline/subtle controls in light mode (WCAG 1.4.3).
const grayPalette = [
  "#f8f9fa",
  "#f1f3f5",
  "#e9ecef",
  "#dee2e6",
  "#ced4da",
  "#adb5bd",
  "#5f666d",
  "#495057",
  "#343a40",
  "#212529",
] as const;

// Warm colours mean failure or attention only; Mantine's red, orange, yellow and blue follow the same palette.
const emberPalette = ["#F8E9E4", "#F3D8D0", "#F2A08C", "#E88870", "#D9694F", "#C9583F", "#A8402C", "#A8402C", "#A8402C", "#8A3323"] as const;
const honeyPalette = ["#FAF1DF", "#F5E3C0", "#E9BC69", "#DDA94D", "#C98F2E", "#A87318", "#83530B", "#83530B", "#83530B", "#6B4409"] as const;

const theme = createTheme({
  primaryColor: "forest",
  primaryShade: { light: 9, dark: 7 },
  colors: {
    forest: forestPalette,
    teal: forestPalette,
    gray: grayPalette,
    red: emberPalette,
    orange: emberPalette,
    yellow: honeyPalette,
    blue: forestPalette,
    green: forestPalette,
  },
  fontFamily: "var(--font-sans)",
  fontFamilyMonospace: "var(--font-mono)",
  headings: { fontFamily: "var(--font-sans)", fontWeight: "600" },
  defaultRadius: 10,
  respectReducedMotion: true,
  fontSizes: { xs: "0.8125rem", sm: "0.875rem", md: "0.9375rem", lg: "1.0625rem", xl: "1.25rem" },
});

export const metadata = {
  title: { default: `${BRAND}: private bug bounty, with proof the fix worked`, template: `%s | ${BRAND}` },
  description: "A private bug bounty platform. Reports are encrypted in the researcher's browser, and nothing closes as fixed until it is tested again.",
};

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  // Reading the request headers renders every route per request, which nonce-based CSP requires (NFR-05).
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" {...mantineHtmlProps} className={`${geist.variable} ${geistMono.variable}`}>
      <head>
        <ColorSchemeScript defaultColorScheme="auto" nonce={nonce} />
      </head>

      <body suppressHydrationWarning>
        <MantineProvider theme={theme} defaultColorScheme="auto">
          {children}
        </MantineProvider>
      </body>
    </html>
  );
}
