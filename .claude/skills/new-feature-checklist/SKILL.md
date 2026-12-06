---
name: new-feature-checklist
description: Plan-to-report checklist for building any new feature or page in this store. Use at the start of a feature ("add X", "build the Y page") and again before reporting it done.
---

# New feature checklist

## Before coding: plan (share it, then wait for approval when marked ⚠)
1. Restate the feature in one or two sentences and who uses it (shopper, admin, rider).
2. List files/routes to add or change, and whether each is server or client code.
3. ⚠ Schema changes: tables/columns, indexes, constraints; migration via `npm run db:generate`.
   Money columns are integer santim.
4. ⚠ Touches payments, order status, prices, auth, or delivery slots? Say so; `payment-review` applies.
5. ⚠ New dependency? Name it, its size, and the no-dependency alternative. Do not install yet.
6. Test plan: which behaviors get Vitest tests and which user flows get Playwright tests (`e2e/`).
7. Risks and open questions for the client.

## While building
- [ ] Follow every rule in CLAUDE.md (santim, server-side totals, transactions, admin auth + audit log).
- [ ] UI uses DESIGN.md tokens and components only: same header, same product card, same button roles.
      No hex colors outside `src/app/globals.css`.
- [ ] Touch targets ≥ 48px, mobile-first (works from 360px wide, checked at 390x844), labels with icons.
- [ ] All text through next-intl in `am`, `om`, `en`; `am`/`om` strings Claude drafted are marked
      `"needs native review"` under `_review`.
- [ ] Key elements keep their `data-tour` attribute (`search`, `add-to-cart`, `cart`, `delivery-slot`,
      `address`, `payment-options`; DESIGN.md §10).
- [ ] Search, cart, delivery-slot and checkout logic lives in server-only functions in `src/server/`
      (validated input + explicit context, serializable result); Server Actions and route handlers
      only wrap them, so a voice assistant can later call the same functions as tools.
- [ ] Server components by default; client JS only where interaction needs it.
- [ ] Inputs validated on the server (never trust the client), with clear translated error messages.
- [ ] Loading, empty and error states exist and are translated.
- [ ] No secrets in code; new env vars added to `.env.example` with fake values.

## Before reporting done
- [ ] Tests added for the new behavior (and for money/state/slot logic, always); user flows get a
      Playwright test in `e2e/`.
- [ ] Run and capture output of: `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`,
      `npm run test:e2e`.
- [ ] Run the `i18n-check` skill on changed UI.
- [ ] Run `payment-review` if step 4 applied.
- [ ] Check the performance budget (DESIGN.md §8) for new pages: no new heavy client bundles,
      images sized and lazy-loaded.
- [ ] View each changed page with the Playwright MCP at a 390x844 viewport in `am`, `om` and `en`.

## Report format
- **What changed** (files, migrations)
- **Command results** (pass/fail with the failing output, not a summary)
- **Not done / not verified**
- **Needs native review** (`am`/`om` strings marked under `_review`)
- **Questions for the client**
