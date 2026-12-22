import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "e2e/**",
    "next-env.d.ts",
    "vitest.config.ts",
    "vitest.setup.ts",
    "src/test-utils.tsx",
    "**/*.spec.ts",
    "**/*.spec.tsx",
  ]),
]);

export default eslintConfig;
