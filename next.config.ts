import { readFileSync } from "node:fs";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

// Colors live only in src/app/globals.css (CLAUDE.md). The phone's address bar
// color (<meta name="theme-color">) is the header's, --color-surface, read from
// there at build time and passed to the layout as process.env.THEME_COLOR.
const surfaceColor = readFileSync("src/app/globals.css", "utf8").match(/--color-surface:\s*(#[0-9a-f]{6})\b/i)?.[1];
if (!surfaceColor) throw new Error("--color-surface is missing from src/app/globals.css");

// Development only: when NEXT_PUBLIC_SITE_URL is a tunnel's address (ngrok, for testing Chapa
// payments), the dev server must accept requests that come in through that host.
const siteHost = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "").hostname;
  } catch {
    return "";
  }
})();

const nextConfig: NextConfig = {
  allowedDevOrigins: siteHost && siteHost !== "localhost" ? [siteHost] : [],
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  env: { THEME_COLOR: surfaceColor },
  // Admin pages stay out of search engines (also their robots meta tag and robots.txt).
  async headers() {
    const noindex = [{ key: "X-Robots-Tag", value: "noindex, nofollow" }];
    return [
      { source: "/:locale/admin", headers: noindex },
      { source: "/:locale/admin/:path*", headers: noindex },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default withNextIntl(nextConfig);
