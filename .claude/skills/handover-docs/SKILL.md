---
name: handover-docs
description: Create or update the client handover documentation in docs/ (setup, environment variables, deployment, operations runbook, admin guide, account ownership). Use when asked for "handover docs", "client docs", "runbook", or before a release to the client.
---

# Handover docs

Goal: the client (or a new developer) can run, operate and recover the store without us.
Write plain language. Facts only from the repo and the user; mark anything unknown as **TODO (ask)**.
Never put real secrets, passwords or account numbers in docs; refer to env var names instead.

## Files to create or update in `docs/`
1. `setup.md`: prerequisites (Node version from `package.json` engines; Google Chrome for the
   end-to-end tests), clone, `npm install`, copy `.env.example` → `.env.local`, create Neon database,
   `npm run db:migrate`, `npm run dev`, then `npm test` and `npm run test:e2e`.
2. `environment.md`: table of every variable in `.env.example`: purpose, where to get it
   (Neon console, Chapa dashboard…), secret or public, which environments need it.
   Check it matches `.env.example` exactly; report differences.
3. `deployment.md`: hosting target, how to set env vars there, how migrations run on deploy,
   how to roll back (previous deploy + Neon point-in-time restore / branch).
4. `runbook.md`: what to do when:
   - a customer paid but the order shows unpaid (check webhook logs, re-run verify, never edit status by hand without audit);
   - a bank transfer arrives (admin steps);
   - a delivery slot is overbooked; stock is wrong; the site is down; a secret leaked (rotate steps).
5. `admin-guide.md`: for shop staff, step by step with screenshots placeholders: log in, manage
   products and prices, stock, delivery slots, orders, mark bank transfer paid, read audit log.
   Short sentences; note which parts need Amharic or Afaan Oromoo translation.
6. `accounts.md`: every external account the store depends on (domain, hosting, Neon, Chapa,
   email/SMS if any), **who owns it (should be the client)**, who has access, and 2FA status.
   Values as TODO (ask); never credentials.
7. `architecture.md`: one-page overview: Next.js app, Neon Postgres via Drizzle, next-intl locales
   (`en` default, `om`, `am`), server functions in `src/server/`, Chapa + bank transfer flow,
   order state machine, audit log. Link to CLAUDE.md and DESIGN.md.

## Checks before finishing
- [ ] Every command in the docs exists in `package.json` scripts.
- [ ] Every env var in code (`process.env.*`) appears in `.env.example` and `environment.md`.
- [ ] Payment flow description matches CLAUDE.md rules (paid only via verified webhook + verify
      call, or admin bank-transfer confirmation).
- [ ] README links to `docs/`.

Finish with: files written, TODOs that need answers from the client, and mismatches found.
