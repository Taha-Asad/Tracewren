import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.spec.ts", "src/**/*.spec.tsx"],
    // The DOM coverage specs render whole pages (Mantine + jsdom); under parallel workers they
    // take 5-16 s on a laptop, so the 5 s default made the suite fail with no logic failure.
    testTimeout: 30_000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts", "src/**/*.tsx"],
      exclude: [
        "**/*.spec.ts",
        "**/*.spec.tsx",
        "src/test-utils.tsx",
        "src/components/workspace/github/types.ts",
      ],
    },
  },
});
