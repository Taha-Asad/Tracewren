import type { NextConfig } from "next";

/** The address of the API server itself, without the /api part. */
const apiOrigin = () => resolveApiDestination().replace(/\/api\/:path\*$/, "").replace(/\/:path\*$/, "");

function resolveApiDestination(): string {
  const configured = process.env.API_URL?.trim();
  if (!configured) {
    return "http://127.0.0.1:3001/api/:path*";
  }
  if (configured.includes(":path*")) {
    return configured;
  }
  const normalized = configured.replace(/\/+$/, "").replace(/\/api$/, "");
  return `${normalized}/api/:path*`;
}

// cacheComponents / partialPrefetching are off: a nonce-based CSP needs every page rendered per
// request, and prerendered static shells cannot carry a per-request nonce (NFR-05).
const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ["@mantine/core", "@mantine/hooks"],
  },
  async rewrites() {
    // On Vercel, vercel.json sends these paths to the API service. API_URL is a binding there and does not exist during the build.
    if (process.env.VERCEL && !process.env.API_URL?.trim()) return [];
    return [
      {
        source: "/api/:path*",
        destination: resolveApiDestination(),
      },
      // One security.txt for the service, built by the API from its own settings (G-17).
      { source: "/.well-known/security.txt", destination: `${apiOrigin()}/.well-known/security.txt` },
    ];
  },
};

export default nextConfig;
