# Alizon: online grocery store

Mobile-first grocery e-commerce for shoppers in Ethiopia, in Amharic, Afaan Oromo and English.

> **Status:** app skeleton only (Next.js 16.4, three languages, design tokens, Drizzle and Vitest
> configured). A placeholder page renders at `/am`, `/om` and `/en`; no store features yet.

- Project rules for developers and Claude Code: [CLAUDE.md](CLAUDE.md)
- Design system (colors, type, layout, performance budget): [DESIGN.md](DESIGN.md)

## Stack

Next.js (App Router) · TypeScript · Tailwind CSS · Neon Postgres + Drizzle ORM · next-intl (`am`, `om`, `en`) ·
Vitest · Chapa payments + manual bank transfer

## Prerequisites

- Node.js 22 or newer (developed on Node 24) and npm
- Git
- A [Neon](https://neon.tech) account and project (the client should own it)
- A [Chapa](https://chapa.co) account with test keys (the client should own it)

## Setup

1. Clone the repository and install dependencies:
   ```sh
   git clone <repo-url>
   cd AliCommerce
   npm install
   ```
2. Create your local env file and fill it in:
   ```sh
   cp .env.example .env.local
   ```
   - **Neon:** in the Neon console, open your project → *Connect*. Copy the **pooled** connection
     string into `DATABASE_URL` and the **direct** one into `DATABASE_URL_UNPOOLED`.
     Use a separate Neon branch for development, not the production branch.
   - **Chapa:** in the Chapa dashboard, copy the **test** secret key into `CHAPA_SECRET_KEY` and set a
     webhook secret in `CHAPA_WEBHOOK_SECRET`.
   - **Auth:** set `AUTH_SECRET` to a long random string.
3. Create the database tables (once the first migration exists in `drizzle/`):
   ```sh
   npm run db:migrate
   ```
4. Start the dev server and open http://localhost:3000:
   ```sh
   npm run dev
   ```

To receive Chapa webhooks locally you need a public HTTPS URL that forwards to your machine
(a tunnel). Point the Chapa webhook at `<public-url>/api/webhooks/chapa` (route to be created).

## Commands

| Task | Command |
|---|---|
| Dev server | `npm run dev` |
| Production build | `npm run build` |
| Lint | `npm run lint` |
| Type check | `npm run typecheck` |
| Tests | `npm test` |
| Generate migration | `npm run db:generate` |
| Apply migrations | `npm run db:migrate` |

## Secrets

Secrets live only in `.env.local` locally and in the hosting provider's environment settings in
production. `.env*` files are git-ignored except `.env.example`, which holds fake values only.

## Claude Code setup (for developers using it)

Committed with the repo:
- **Project skills** in `.claude/skills/`: `payment-review`, `i18n-check`, `new-feature-checklist`,
  `handover-docs`, plus Vercel's `web-design-guidelines` and `vercel-react-best-practices`
  (copied from [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills), MIT, on 2026-12-05).
- **frontend-design** plugin enabled in `.claude/settings.json` (from the official Anthropic marketplace).
  DESIGN.md overrides its stylistic advice.
- **Playwright MCP** in `.mcp.json` (pinned `@playwright/mcp@0.0.86`, `--isolated`). Claude Code asks
  each developer to approve it on first run.
