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
    "next-env.d.ts",
    // Design-handoff mocks aren't shipped — keep them out of CI noise.
    "design_handoff_admin_overhaul/**",
    // Local agent worktrees and scratch handoff folders.
    ".claude/**",
    ".handoff/**",
  ]),
]);

export default eslintConfig;
