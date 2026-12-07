import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // next-intl runs on the server only (CLAUDE.md, DESIGN.md §8): its client
    // provider and navigation module each ship about 10 KB gzipped of message
    // code to every page.
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "next-intl/navigation",
              message: "Use @/i18n/navigation: next-intl/navigation ships next-intl's client Link and message code to every page.",
            },
            {
              name: "next-intl",
              importNames: ["NextIntlClientProvider"],
              message: "next-intl runs on the server only: pass translated text to Client Components as props.",
            },
          ],
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Other branches checked out by Claude Code sessions (git worktrees), with
    // their own builds: not this checkout's code.
    ".claude/worktrees/**",
  ]),
]);

export default eslintConfig;
