# CLAUDE.md

Alizon: grocery e-commerce for shoppers in Jimma, Ethiopia. Mobile-first, slow networks, three languages.
Design rules live in [DESIGN.md](DESIGN.md). Read it before any UI work; it overrides generic design skills.
Project skills in `.claude/skills/`: `payment-review`, `i18n-check`, `new-feature-checklist`, `handover-docs`.

## Stack
- Next.js 16 (App Router, Cache Components on) + TypeScript (strict). **Next 16 differs from
  older training data** (e.g. Middleware is now `src/proxy.ts`): read the guide in
  `node_modules/next/dist/docs/` before writing Next.js code (see AGENTS.md).
  Forms work before the JavaScript files load (slow networks). A form posted that way to a page
  that streams part of its content gets only that part back from Next 16, a blank screen, so its
  Server Action answers with a redirect (`isPlainFormPost()` in `src/actions/request.ts`): codes
  in the address, never what was typed. `e2e/checkout.spec.ts` tests this with the JS files blocked.
- Tailwind CSS v4. Colors are defined **only** in the `@theme static` block of `src/app/globals.css`
  (Tailwind classes + CSS variables; `npm test` checks contrast). Never write a hex color elsewhere.
- Postgres on Neon with Drizzle ORM (schema in `src/db/schema/`, migrations in `drizzle/`). The app's
  db client must use `drizzle-orm/neon-serverless` (interactive transactions), not `neon-http`.
  Uncached database reads in pages go below `await connection()` (`next/server`): with Partial
  Prefetching, code above it also runs in link prefetches, where the driver's connection setup
  (random bytes) is refused. Cached reads (`'use cache'`) don't need it.
  Neon CLI: project and branch linked in `.neon` (git-ignored), branch policy in `neon.ts`. Branches:
  `production` (default, never sample data), `test` (automated tests only) and `dev` (local
  development with the sample catalog, no expiry; `.neon` and `.env.local` point here).
- next-intl: locales `am`, `om`, `en`; default `en` with locale detection off (`src/i18n/routing.ts`);
  messages in `messages/*.json`; locale read via `next/root-params` in `src/i18n/request.ts`; use
  links and redirects from `src/i18n/navigation.ts`. next-intl runs on the server only: no
  `NextIntlClientProvider` and no imports from `next-intl/navigation` (either ships ~10 KB gzipped
  of message code to every page, DESIGN.md §8); Client Components get translated text as props.
- Tests: Vitest (`src/**/*.test.ts`) and Playwright end-to-end (`e2e/*.spec.ts`, installed Chrome).
- Payments: Chapa (online, hosted checkout), manual bank transfer (confirmed by admin) and cash on delivery
  (confirmed by phone for a new customer, cash recorded by admin). Code in `src/server/payments/`
  (Chapa client, verify/apply, webhook, start) and `src/server/admin/payments.ts`; Chapa is faked in tests
  (`FakeChapa` in `src/server/payments/payments.db.test.ts`, `e2e/mock-chapa.mts`). `CHAPA_MODE=test` shows a
  TEST MODE banner in the admin; `CHAPA_API_BASE` (the stand-in) is honoured in test mode only.
- Notifications (Milestone 6): an outbox table (`notifications`) written in the same transaction as the
  order change (`src/db/notification-queue.ts`), sent after the commit (`src/server/notifications/`: Next
  `after()`, then the frequent job with retries 1, 2, 4… 32 min). A failed send never touches an order.
  Customer messages go by hand through Telegram (`telegram-link`, admin order page); staff alerts through a
  Telegram bot. Messages carry no name, phone, address or payment details. Tracking links (`/t/<token>`)
  are an HMAC of a row id (`src/server/tracking-links.ts`), never stored, revocable.
- Seasonal banners (`docs/seasonal-banners-plan.md`, DESIGN.md §11): schema `src/db/schema/banners.ts`, rules
  `src/lib/banners.ts`, admin `src/server/admin/banners.ts` (staff `banners.edit` draft, the owner `banners.approve`,
  every change audited, any edit makes it a draft again), shop `src/server/banners.ts` and `banners-cache.ts`
  (cached until the next start or end; refresh with `refreshBanners(from, shopPlace)` only for what the shop
  can see), component `src/components/shop/shop-banner.tsx`. No holiday date is written in code;
  moon-sighted holidays are never given a date. `e2e/banners-shop.spec.ts` runs after all other specs
  (its own Playwright project), because live banners show on every shop page.
- Scheduled jobs: Vercel Schedules in `vercel.json` (`/api/jobs/frequent` every 15 min: expiry and
  messages; slots and the payment check daily). Health check: `GET /api/health`.

## Commands (update this table if a command changes)
| Task | Command |
|---|---|
| Install | `npm install` |
| Dev server | `npm run dev` |
| Production build | `npm run build` |
| Lint | `npm run lint` |
| Type check | `npm run typecheck` (generates route types first) |
| Unit and integration tests | `npm test` (Vitest, single run; DB tests use `DATABASE_URL_TEST` only) |
| End-to-end tests | `npm run test:e2e` (sets up test DB, builds, serves on port 3100, phone 390x844) |
| Migrations | `npm run db:generate` (create), `npm run db:migrate` (apply), `npm run db:seed` (sample catalog, dev; also 3 draft banners once an owner exists) |
| Test database | `npm run db:test:setup` (migrate + seed the Neon `test` branch; clears its orders, banners, admins, audit log, rate limits and delivery slots) |
| Scheduled jobs by hand | `npm run jobs -- generate-slots` (next 14 days' delivery slots), `npm run jobs -- expire-orders`, `npm run jobs -- rebuild-search-text` (after a change to `buildSearchText`; against `DATABASE_URL`) |
| Admin accounts | `npm run admin -- create-owner` (first owner from `ADMIN_OWNER_*`), `npm run admin -- unlock <email>`, `npm run admin -- reset-password <email>` (from `ADMIN_NEW_PASSWORD`) |
| Tour review sheet | `npm run tour:sheet` (writes `docs/tour-review.md` from `content/tour.*.json`) |
| Shopping helper evaluation | `npm run voice:eval -- --locale am\|om\|en [--model <name>]` (real Gemini, `GEMINI_API_KEY`; writes `docs/voice-eval-<locale>.md`) |
| Neon env vars | `neon env pull` (linked branch's `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_*` into `.env.local`) |

## Non-negotiable rules
### Money and time
- All money is an **integer number of santim** (1 ETB = 100 santim). Never use floats for money,
  in the database, in code, or in tests. Use integer columns (`integer`/`bigint`), never `real`/`numeric` as float.
- Format for display only at the edge (one shared formatter, `ETB 1,250.00` in every locale).
  Never parse a displayed price back into money.
- Store times as UTC (`timestamptz`). Show them on the Ethiopian clock (9:00 AM = 3:00) through one
  shared, tested formatter. See DESIGN.md §6.

### Payments and order status
- An order becomes `PAID` **only** after one of:
  1. Chapa's verify endpoint, called by our server, confirms status `SUCCESS`, amount, currency `ETB`
     and our merchant reference (`tx_ref`) for that order. A webhook (signature verified, constant-time)
     or the return/callback visit only *triggers* that call; nothing in them is believed. Anything that
     doesn't match goes to `needs_review` for the owner and never marks the order paid; or
  2. an authenticated admin marking a bank transfer as paid (record who, when, and the bank reference); or
  3. cash on delivery: an authenticated admin enters "Delivered, cash collected" with the exact total. The
     order then becomes `delivered` (a cash order is never `paid` before: it waits as
     `awaiting_delivery_payment`) and its payment row is `paid` (who, when), in one transaction.
- **Never trust the browser redirect / return URL.** The return page only shows "checking payment"
  and reads status from our database.
- One `payments` row per attempt (Chapa: a new merchant reference and Idempotency-Key each time; a
  partial unique index allows one `paid` payment per order). How long an unpaid order holds its stock and
  delivery place depends on the method (owner-editable payment settings: Chapa 60 min, bank 24 h,
  an unconfirmed cash order 24 h); `ORDER_PAYMENT_WINDOW_MINUTES`, if set, overrides all of them (dev/e2e).
- Payment settings (bank account, cash on delivery switch/maximum/new-customer rule, windows) are owner-only
  (`payments.settings`), as is closing a payment in review (`payments.review`), both audited.
- Webhook handling is **idempotent**: a repeated or out-of-order webhook must not double-apply.
  Use a unique key (e.g. `tx_ref`) and allowed state transitions inside a DB transaction.
  Duplicates return 200 without side effects.

### Server-side truth
- Prices, discounts, totals and delivery fees are computed **on the server** from the database.
  Ignore any price, total or fee sent by the client.
- Delivery slot capacity is checked **and** reserved in the same database transaction
  (row lock or conditional update). Never check-then-insert in separate steps.
- Stock changes that matter for orders happen in a transaction as well.

### Admin and audit
- Every admin route, server action and API handler requires authentication and an admin role check
  on the server. Hiding a button is not access control.
- Write an audit log entry (who, what, before/after, when) for every change to orders, payments,
  stock and prices.

### Secrets and dependencies
- Secrets live only in `.env.local` (and the hosting provider's env settings). Never commit them,
  never log them, never send them to the client. Only `NEXT_PUBLIC_*` vars may reach the browser.
- `.env.example` lists every variable with a fake value. Keep it current.
- **Ask before adding any new dependency** (npm package, service, or MCP server). Say why it is
  needed, its size, and the alternative without it.

## Languages (`am`, `om`, `en`)
- No hard-coded user-facing text. Every string goes through next-intl messages in all three files.
- Any `am` or `om` string not yet approved by a native speaker is marked under `_review` in its file
  (same key path, value `"needs native review"`). Claude marks every `am`/`om` string it drafts or
  changes; remove a mark only after a native speaker approves. `npm test` checks the marks.
- Use the `i18n-check` skill before finishing UI work.

## Language gate, guided ordering tour and shopping helper (DESIGN.md §10)
- Key elements carry stable `data-tour` attributes: `search`, `categories`, `add-to-cart`, `cart`,
  `cart-page`, `checkout-form`, `delivery-zone`, `delivery-fee`, `delivery-slot`, `contact`, `address`,
  `payment-options`, `track-order`, `order-number`, `order-status`, `filters`, `delivery-promise`
  (`TOUR_TARGETS`, `src/lib/tour.ts`).
  Never rename or remove them.
- The bare address `/` is the language gate (`src/app/(gate)`, `src/proxy.ts`); the choice lives in
  `src/lib/locale-choice.ts` (cookie `alizon_locale` + local storage). next-intl's own cookie is off.
- The tour: steps in `content/tour.{am,om,en}.json` (am/om marked `"review": "needs native review"`
  per step; `npm run tour:sheet` writes `docs/tour-review.md`), sounds in `public/audio/{locale}/` (optional per step:
  `delivery-promise` and `filters` have captions only until they are recorded).
  `src/components/tour/tour-loader.tsx` is on every page and must stay tiny; the engine loads only
  while the tour runs. The tour never adds to the cart or sends a form. Sound plays only after a tap.
- Search, cart, delivery-slot selection and checkout are server-only functions in `src/server/`: one
  validated input object plus explicit context (user, locale), a plain serializable result, no
  `redirect()`, cookies or JSX inside. Server Actions and route handlers only wrap them, and the
  shopping helper calls the same functions as tools; the functions enforce auth and every rule above.
- The shopping helper (Milestone 8, `docs/milestone-8-plan.md`): Gemini API **free tier**, so nothing
  personal may reach it. Code in `src/server/voice/` (provider interfaces `provider.ts`, `gemini.ts` with
  plain fetch and `store: false`, the 12 tools in `definitions.ts`/`tools.ts`, `assistant.ts`,
  `redact.ts` removes phones, order numbers and emails before any model call, `confirm.ts` signed Yes/No
  tokens, `budget.ts` the shop-wide `VOICE_DAILY_REQUEST_BUDGET` in `rate_limits`), routes
  `/api/assistant`, `/api/voice/{stt,tts,status}`, widget `src/components/voice/voice-widget.tsx`
  (loaded by the tour loader on a tap on the header's Talk button, `data-voice-start`). No tool may
  take personal data, place orders, pay, read orders, set prices or reach the admin (`reorder_last_order`
  sees only the product lines of an order this browser may see, never its number or details); cart
  changes, "order again" and checkout wait for the shopper's Yes. Speech in and out: `am` and `en` only (Gemini lists no Oromoo
  speech); `om` is typed. Logs never hold what was said or typed. `GEMINI_API_KEY` is server-only.
  The privacy page (`/[locale]/privacy#voice`) says voice goes to Google and may improve its products;
  `#keep` lists what the shop keeps (search counts, the history cookie, saved lists, the reorder cookie).

## Workflow (every task)
1. **Plan first**: state the approach, files to touch, schema changes, and risks. Wait for approval on
   anything touching payments, auth, schema, or dependencies.
2. **Implement** in small steps that follow the rules above.
3. **Add tests**: money math, order state transitions, webhook idempotency and slot reservation
   always get tests. User flows get a Playwright test in `e2e/`.
4. **Check** changed pages with the Playwright MCP at a 390x844 viewport in `am`, `om` and `en`.
5. **Run** `npm run build`, `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:e2e`.
6. **Report**: what changed, command results (paste failures, don't summarize them away), what is
   not done or not verified, and every `am`/`om` string marked "needs native review".
