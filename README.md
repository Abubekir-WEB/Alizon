# Alizon: online grocery store

Mobile-first grocery e-commerce for shoppers in Jimma, Ethiopia, in English (default), Afaan Oromoo
and Amharic.

> **Status:** app skeleton only (Next.js 16.4, three languages, the Alizon color palette, Drizzle,
> Vitest and Playwright configured). A placeholder page renders at `/en` (the default; `/` opens it),
> `/om` and `/am`; no store features yet.

- Project rules for developers and Claude Code: [CLAUDE.md](CLAUDE.md)
- Design system (colors, type, layout, performance budget, planned features): [DESIGN.md](DESIGN.md)

## Stack

Next.js (App Router) · TypeScript · Tailwind CSS · Neon Postgres + Drizzle ORM · next-intl (`am`, `om`, `en`) ·
Vitest · Playwright · Chapa payments + manual bank transfer

## Prerequisites

- Node.js 22 or newer (developed on Node 24) and npm
- Git
- Google Chrome (the end-to-end tests run in it)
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
   - **Neon** (project *Alizon* in **Frankfurt, AWS eu-central-1**, the closest region to
     Ethiopia). Install the Neon CLI, sign in, and link this folder to the project:
     ```sh
     npm i -g neon
     neon login
     neon link
     ```
     `neon link` writes `.neon` (git-ignored) and pulls the linked branch's `DATABASE_URL`
     (pooled), `DATABASE_URL_UNPOOLED` (direct) and `NEON_*` variables into `.env.local`;
     `neon env pull` refreshes them. Branches: `production` (the live store, the default) and
     `test`. For local work with sample data, make a `dev` branch (`neon branches create --name dev`)
     and switch to it with `neon checkout dev` (this also rewrites `.env.local`;
     `neon checkout production` switches back). `npm run db:seed` refuses the `production` branch.
   - **Test database:** put the `test` branch's **pooled** connection string
     (`neon connection-string test --pooled`) into `DATABASE_URL_TEST`. Automated tests write data,
     so they only use that branch and refuse the database in `DATABASE_URL`.
   - **Chapa:** in the Chapa dashboard, copy the **test** secret key into `CHAPA_SECRET_KEY` and set a
     webhook secret in `CHAPA_WEBHOOK_SECRET`.
   - **Admin:** after step 3, create the first owner: set `ADMIN_OWNER_EMAIL`, `ADMIN_OWNER_NAME` and
     `ADMIN_OWNER_PASSWORD` (at least 12 characters), run `npm run admin -- create-owner`, then remove
     the password again. The owner signs in at `/en/admin` and adds the other admins there.
     `npm run admin -- unlock <email>` lifts a lock after wrong passwords; `npm run admin --
     reset-password <email>` sets `ADMIN_NEW_PASSWORD` as a new password.
3. Create the database tables, and on a `dev` branch load the sample catalog:
   ```sh
   npm run db:migrate
   npm run db:seed
   ```
   On `production`, run only `npm run db:migrate`: sample data never goes there. The build reads
   the catalog from the database (catalog pages are prerendered), so `npm run build` needs a
   reachable, migrated database too.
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
| Unit and integration tests | `npm test` (database tests run only when `DATABASE_URL_TEST` is set) |
| End-to-end tests | `npm run test:e2e` (prepares the test database, builds the app, serves it on port 3100, phone viewport 390x844) |
| Generate migration | `npm run db:generate` |
| Apply migrations | `npm run db:migrate` |
| Load the sample catalog, delivery areas and times (dev) | `npm run db:seed` |
| Prepare the test database | `npm run db:test:setup` (migrates and seeds the `test` branch) |
| Run a scheduled job by hand | `npm run jobs -- generate-slots` or `npm run jobs -- expire-orders` (against `DATABASE_URL`) |
| Pull Neon connection strings | `neon env pull` (the branch in `.neon`, into `.env.local`) |

## Scheduled jobs

Two jobs keep the delivery times up to date. Running one twice does no harm, and a missed run is
made up by the next one.

| Job | What it does | Route |
|---|---|---|
| `generate-slots` | Makes the next 14 days' delivery times from the weekly templates. Times made earlier stay as they are. | `GET /api/jobs/generate-slots` |
| `expire-orders` | Marks unpaid orders whose payment time is over as "expired" and gives their packs back to stock. | `GET /api/jobs/expire-orders` |

In production (Vercel):

1. Set `CRON_SECRET` (at least 32 random characters) in the Vercel project's environment variables.
   Vercel Cron sends it as `Authorization: Bearer <CRON_SECRET>`. The routes refuse calls without
   it (401), and answer 500 `not_configured` while it is missing.
2. `vercel.json` runs both jobs once a day, at 21:05 and 21:20 UTC (00:05 and 00:20 in Addis
   Ababa). Every Vercel plan allows this. Vercel runs cron jobs for the production deployment only,
   and on the Hobby plan at some point within the scheduled hour. A Hobby project that schedules a
   job more often than daily fails to deploy.
3. Leave `ORDER_PAYMENT_WINDOW_MINUTES` empty until online payment (Milestone 4) is live: orders
   then never expire. Once it is set, an unpaid order stops holding its delivery place as soon as
   its payment time is over, even before the job runs; the job sets the status and returns the
   stock. On the Pro plan, `expire-orders` can run every 10 minutes (`*/10 * * * *`) so stock comes
   back sooner.
4. If `generate-slots` stops running, checkout runs out of delivery times within 14 days. To run a
   job from somewhere else (another scheduler, or by hand), send the same header:
   `curl -H "Authorization: Bearer $CRON_SECRET" https://<your-domain>/api/jobs/generate-slots`

## Translations

All text lives in `messages/en.json`, `messages/om.json` and `messages/am.json`. An Afaan Oromoo or
Amharic text that a native speaker has not approved yet is marked `"needs native review"` under
`_review` in its file (same key path). Once a native speaker has checked (and if needed corrected)
the text, delete its mark. `npm test` checks that the files and marks stay in sync.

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
- **Playwright MCP** in `.mcp.json` (pinned `@playwright/mcp@0.0.86`, `--isolated`). Claude Code uses it
  to check pages at a 390x844 phone viewport in all three languages, and asks each developer to
  approve it on first run.
