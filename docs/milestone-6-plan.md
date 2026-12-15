# Milestone 6 plan: order tracking, notifications, reliability

Status: **plan only, waiting for approval.** No code is written yet.
Research date: 2026-12-15. The sources are listed at the end.

## 0. Before we start

- **Milestone 5 isn't fully committed.** The last commit is `051b619`. Not yet committed:
  - the Chapa reference fix;
  - audit fixes 1 to 4 and their tests;
  - the dev-only ngrok setting in `next.config.ts`.

  Proposal: commit these first as their own commit, so Milestone 6 starts clean.
- `.env.local` still points `NEXT_PUBLIC_SITE_URL` at the ngrok tunnel. Set it back to
  `http://localhost:3000` when Chapa testing is done.
- **New dependencies: none.** Telegram and SMS are plain `fetch` calls, and logging uses
  `console` with JSON lines.

## 1. What already exists (reused, not rebuilt)

| Need | Already there |
|---|---|
| Lookup by number + phone | `/orders` page, `findOrder` (`src/server/orders.ts:205`), the same `not_found` answer for a wrong number and a wrong phone |
| Rate limits | `consumeRateLimits` (`src/server/rate-limit.ts`): `lookup-ip` allows 10 per 10 min and `lookup-order` allows 5 per hour. Keys are stored as HMAC hashes |
| Order numbers that can't be guessed | 8 random Crockford base-32 characters = 40 bits, about 1.1 trillion. They are not sequential |
| No personal data before the phone matches | `getOrder` returns nothing without an access grant (an HttpOnly cookie, HMAC with `APP_SECRET`). The phone is shown masked |
| Customer's language | `orders.locale` is already stored at checkout |
| Customer notes | `orders.notes` is already stored and shown in the admin |
| Status history | Every status change writes `audit_log` (`order.created`, `order.paid`, `order.status_changed`, `order.cancelled`, `order.expired`) |
| Jobs | `/api/jobs/*`, `runJob` with a constant-time `CRON_SECRET` check, and Vercel Cron once a day |

## 2. Customer order tracking

**Routes**

- `/[locale]/orders` already exists. I keep it and add `data-tour="track-order"` to the form.
- `/[locale]/orders/[number]` already exists. I add:
  - **Timeline:** status and time only, read from `audit_log` for that order. No new table.
  - **"Contact the store":** an outline button for a phone call (`tel:`) and an outline link to
    Telegram (`t.me/<name>`). DESIGN.md allows only one filled button per screen, so both are outline.
  - **`data-tour` attributes:** `order-number` on the number in the "order placed" banner and
    heading (this is the confirmation page, `?placed=1`), and `order-status` on the status and
    timeline block. DESIGN.md §10 and CLAUDE.md list both.
- **New:** `/[locale]/t/[token]` is the tracking link. It shows the same order view without any
  typing.
  - `noindex` and `Referrer-Policy: no-referrer`, so the token doesn't leak.
  - Rate-limited by IP (new bucket `track-link-ip`, 30 per 10 min).
  - The token is never written to our logs.

**The tracking token (no secret stored in the database)**

- New table `order_tracking_links` with columns `id`, `order_id`, `created_at`, `created_by`
  (admin, nullable) and `revoked_at`.
- Token = `base64url(id) + "." + base64url(HMAC-SHA256(APP_SECRET, "track:" + id))`, a 256-bit MAC.
  - Checking it means recomputing the MAC, comparing in constant time, then checking `revoked_at`.
  - We never store the token, so a database leak leaks no links. We can still rebuild the link
    later to put it in a message.
  - Changing `APP_SECRET` revokes every link at once.
- A link is created when the order is placed. "Resend tracking link" in the admin revokes the
  old links and makes a new one. An admin can also revoke links without making a new one.
  Both actions are audited.
- **Question 4:** should a link stop working by itself, for example 30 days after the order is
  delivered, cancelled or expired?

**Statuses shown** (with an icon and words, never color alone):

| Status | Shown as |
|---|---|
| `pending_payment` | Waiting for payment |
| `awaiting_delivery_payment` | Pay on delivery |
| `paid` | Paid |
| `packing` | Packing |
| `out_for_delivery` | Out for delivery |
| `delivered` | Delivered |
| `cancelled` and `expired` | Cancelled |

All of these labels already exist in the messages files.

**Contact settings**

- New single-row table `shop_settings` with `contact_phone` and `contact_telegram`.
- Only the owner can edit it, on a new admin page "Messages and contact". It is audited.
- **Question 5:** owner-editable like this, or environment variables? Environment variables are
  less code, but every change needs a redeploy.

## 3. Notifications

### 3.1 Channel options (prices from current official pages)

Assumed volume: 100 orders a day × about 4 customer messages = about 12,000 messages a month.

| Option | What it is | Cost | Needs | Amharic / Oromo | Notes |
|---|---|---|---|---|---|
| **(a) Manual WhatsApp/Telegram button** | The admin order page shows a "Send on WhatsApp" button that opens `wa.me/2519…?text=…` with the message filled in. A staff member taps Send, then "Mark as sent" | **0** | Nothing | Yes (UTF-8 in the link) | A person must tap for every message. Telegram can't open a chat by phone number unless the customer allows it in privacy settings, so for customers WhatsApp is the realistic one |
| **(b) SMS: AfroMessage** | Automatic SMS through an HTTP API | **0.1725 Br per SMS + a monthly plan** (before VAT). Plans: Beta Tester Br 0 (100 a day, sender name "AfroMessage"), Developers Br 499 (100 a day), Small Business Br 1,999 (1,000 a day), Medium Br 4,999. At our volume: about Br 2,070 + Br 1,999 ≈ **Br 4,070 a month before VAT** | **"A legally established business in Ethiopia (with a renewed license)"** to leave the free trial. A sender name must be requested and verified | Their pages don't say. Unicode SMS usually holds fewer characters per part. Ask them | Free tier is good for testing only |
| (b) SMS: GeezSMS | Same idea | **Price not readable** (their price table didn't load). Ask them | Not stated | "Supports Unicode", up to 335 characters | Their API says numbers must start with 2519, so Safaricom (07…) numbers may fail |
| (b) SMS: Twilio | Same idea | **$0.3425 per SMS part** + fees. About 20× AfroMessage | Sender ID pre-registration (about 14 days). Ethio telecom blocks unregistered sender IDs from 8 Oct 2026 | Unicode yes | Not recommended |
| (b) SMS: Ethio telecom bulk | Direct | 0.16 per SMS under 10,000 (currency not labelled), minimum Br 1,000 | Requirements page didn't load (likely a business licence; **not verified**) | Not stated | Bought at a service center |
| **(c) Telegram bot for staff** | The bot posts new-order and "payment needs review" alerts to a staff group | **Free** | A bot from BotFather + a staff group. Token and chat id go in env. No licence | Yes (UTF-8) | At most 20 messages a minute per group, far above our need. **A bot can't message a customer who never started it**, so this is for staff only |
| WhatsApp Cloud API (later) | Automatic WhatsApp | Ethiopia = "Rest of Africa": **utility $0.004** per delivered message (about $48 a month at our volume) | Meta Business onboarding, message templates (approved within 24 h). New numbers can reach 250 customers a day until verified | Yes | Meta's own pages disagree on what is free since 1 Oct 2026. Confirm before choosing |

**My recommendation**

- **Now:** (c) the Telegram bot for staff alerts, plus (a) manual WhatsApp buttons for customer
  messages. It costs nothing and needs no licence.
- **Later:** when the shop has its business licence, add AfroMessage SMS as an automatic channel.
  It is one new channel file; no order code changes.

**Question 1:** which customer channel?
**Question 2:** is the Telegram staff bot OK? You would create the bot and the group and put
the token in `.env.local` and Vercel yourself.

### 3.2 How it's built

- **Small interface (`src/server/notifications/channel.ts`):**
  `interface Channel { id; send(msg: {to, text}): Promise<{ok: true} | {ok: false, retry: boolean, code: string}> }`
  - Built now: `manual-whatsapp` (never sends; marks the row "ready for staff"),
    `telegram-staff`, and `log` (dev and e2e: writes to the outbox only).
  - Tests use a `fake` channel.
  - Later: `sms-afromessage`.
  - The channel for each audience (customer, staff) comes from env. Order code only calls
    `enqueue`.
- **Outbox table `notifications`:**

  | Column | Notes |
  |---|---|
  | `id` | |
  | `order_id` | |
  | `event` | enum |
  | `audience` | `customer` or `staff` |
  | `channel` | |
  | `locale` | |
  | `payload` | jsonb: template values only, no personal data |
  | `status` | `pending`, `sending`, `ready` (manual: waiting for staff), `sent`, `failed`, `skipped` |
  | `attempts` | |
  | `next_attempt_at` | |
  | `last_error` | an error code only, never a message body |
  | `sent_at`, `sent_by` | `sent_by` is the admin, for manual sends |
  | `created_at` | |

  - A unique key `(order_id, event, audience)` means a repeated webhook or a double click can't
    queue the same message twice.
  - **The recipient phone is not copied into the outbox.** It is read from the order at send time.
- **Events:**

  | Event | Audience |
  |---|---|
  | `order_placed` | customer + staff |
  | `payment_received` (Chapa) | customer |
  | `bank_transfer_confirmed` | customer |
  | `out_for_delivery` | customer |
  | `delivered` | customer |
  | `cancelled` (also expired) | customer |
  | `payment_needs_review` | staff |
  | `tracking_link` (resend) | customer |

  One pure function, `eventsFor(fromStatus, toStatus, paymentMethod)` in `src/lib/`, decides
  which events follow a status change. It is unit-tested for every allowed transition.
- **Enqueue inside the same transaction as the status change, send after it.** The outbox row
  commits or rolls back together with the order. Sending never happens inside the order
  transaction.
  - Enqueue is called at the 7 places that change status:
    - `placeOrder`
    - `applyVerified`
    - `changeOrderStatus`
    - `markBankTransferPaid`
    - `releaseOrders` (cancel and expire)
    - `markCashCollected`
    - the review branch in `apply.ts`
- **Sending:**
  - Right after the response, `after()` from `next/server` tries the new rows once.
  - The job then retries what's left.
  - A row is claimed with a conditional update (`pending → sending`), so `after()` and the job
    can't both send it.
  - A row stuck in `sending` for more than 10 minutes goes back to `pending`.
- **Backoff:** the next try is in 1, 2, 4, 8, 16 then 32 minutes (at most 6 tries). After that
  the row is `failed`. The admin "Retry" button sets it back to `pending` with the tries reset.
  A provider error, a timeout or a throw are all caught per row and never reach the order code.
- **Templates and language:**
  - The default text lives in `messages/{am,om,en}.json` under `Notifications.*`.
  - New `am` and `om` strings are marked "needs native review".
  - The owner can override any template per event and language (table
    `message_templates(event, locale, body, updated_by, updated_at)`, unique `(event, locale)`).
  - **Allowed placeholders only:** `{order_number}`, `{total}`, `{delivery_time}`,
    `{tracking_link}`, `{store_phone}`. Saving a template with any other `{…}` is refused.
    Rendering is a plain text replace, so there is no code injection.
  - Times use the Ethiopian clock and money uses `ETB 1,250.00`, through the shared formatters.
- **Personal data in messages:**
  - Customer messages contain the order number, total, delivery time, link and shop phone.
  - Staff messages contain the order number, total, area, delivery time, payment method and an
    admin link. No customer name, phone or address.
  - No payment references or secrets in any message.

## 4. Admin additions

- **Notification log** on the admin order page:
  - Each message shows its event, channel, language, status, tries, last error code and time.
  - **Retry** (permission `orders.update`, audited).
  - For manual messages: **Send on WhatsApp** (opens the filled-in message) and **Mark as sent**.
- **Resend tracking link:** makes a new link, revokes the old ones and queues the message. Audited.
- **"Messages and contact" page:**
  - Edit the templates per language, with a preview of each.
  - Edit the shop phone and Telegram.
  - New permission `messages.settings`, owner only. Audited with before and after.
- **Internal comments:**
  - New table `order_comments` (`id`, `order_id`, `admin_id`, `body` up to 1,000 characters,
    `created_at`). Comments are added only, never edited or deleted.
  - Staff with `orders.view` can read them; `orders.update` can add them.
  - The audit entry `order.comment_added` has no body, because comments may contain personal data.
- **Customer notes** already show. No change.

## 5. Reliability

- **Health check: `GET /api/health`.**
  - Answers `{status, db, version}`. `version` is the first 7 characters of
    `VERCEL_GIT_COMMIT_SHA`, or `dev`.
  - Answers 503 if `select 1` fails within 3 seconds.
  - No env names, no error text, `Cache-Control: no-store`.
  - It isn't rate-limited, so an uptime monitor can call it.
- **Structured logging (`src/server/log.ts`):**
  - One JSON line per event, `{level, event, requestId, ...fields}`.
  - The request id comes from `x-vercel-id`. Otherwise `proxy.ts` sets `x-request-id` for pages,
    and routes make their own.
  - Fields are an allowlist with types. A phone goes through `maskEthiopianMobile`, and tokens and
    secrets have no field to go in.
  - The existing `logError` keeps its rule (error name and code only, never the message) and
    writes through this logger.
  - A unit test checks that a phone, a token and a secret never appear in the output.
- **Error pages:**
  - Add `[locale]/error.tsx` (the error boundary, with a "Try again" button) and
    `app/global-error.tsx`.
  - `not-found.tsx` already exists and is translated.
  - The text comes from the `Errors` namespace in all three message files.
  - Error boundaries are client code, and next-intl stays on the server. So `error.tsx` imports
    only the `Errors` text, and I measure the bundle against the 150 KB budget.
  - `global-error.tsx` replaces the whole page and can't tell the language reliably, so it
    shows the three short messages stacked (am / om / en).
  - I'll read the Next 16 docs in `node_modules/next/dist/docs/` before writing these.

### 5.1 Scheduled jobs: how they run in production (your choice)

What has to run:

- order expiry, ideally within about 15 min;
- notification retries;
- the payment check;
- the daily slot generation.

All of these are idempotent and safe to run twice. `jobs-cli.ts` will call the same functions
instead of its own copy.

| Option | How often | Cost | Catch |
|---|---|---|---|
| **A. Vercel Schedules on Hobby** (recommended to start) | Every 15 min, starting up to 15 min late. So expiry and retries happen within 15 to 30 min | 0. Hobby is capped at **5,000 runs a month**: one combined job every 15 min ≈ 2,900, plus the daily one | **Beta**. Vercel calls the current Cron Jobs "legacy". It is a `vercel.json` change (`schedules`, `requestMethod: "GET"`), and the `CRON_SECRET` check stays. Check that Vercel's Hobby terms allow a commercial shop before launch |
| B. A + cron-job.org every 5 min for retries only | Retries within about 5 min | 0 | An outside service holds `CRON_SECRET`. No guarantee on timing. Disabled after 25 failures in a row |
| **C. Vercel Pro** (recommended at launch) | Expiry every 5 min, retries every 1 to 2 min, at most 1 min late | **$20 a month** per seat, with $20 of usage included | None for this shop |
| GitHub Actions, QStash, Neon pg_cron | Not recommended | | GitHub can drop scheduled runs. QStash's free tier is 1,000 a day. Neon's pg_cron can't call our routes |

Either way, `after()` sends the first message right away, so the jobs only matter for retries.

**Question 3:** A, B or C? **Question 8:** which Vercel plan is the shop on now?

## 6. Payment test coverage (Milestone 5)

| Case | Already tested |
|---|---|
| Duplicate webhook | Yes. `payments.db.test.ts` "answers 200 to a repeated delivery without doing anything again", "does nothing the second time, whatever Chapa says then", and the new "checks again when the same delivery comes back…" |
| Late webhook after expiry | **Partly.** "sends the money of a cancelled or expired order to review" goes through `verifyChapaPayment`. The full signed webhook path is tested only for a *cancelled* order. **Add:** a signed webhook for an *expired* order goes to review and the order stays expired |
| Amount mismatch | Yes. `it.each` "sends %s to review" (different, larger, missing), `payments.test.ts`, and e2e "money that does not match the order goes to review" |
| Forged webhook | Yes. "refuses a missing or wrong signature and writes nothing", "does not trust what the body says", and e2e "pays an order only with a valid signature" |
| Parallel verifies | Yes. "applies one payment of two verifies at the same moment", "lets the database refuse a second paid payment" |
| Return page alone never marks paid | Yes. "leave the order unpaid when Chapa has not confirmed", "never mark anything paid from a made-up reference", e2e "coming back from Chapa without paying leaves the order unpaid" |

## 7. Tables and migration (`drizzle/0006_tracking_notifications.sql`)

- **New tables:**
  - `order_tracking_links`
  - `notifications` (the outbox)
  - `message_templates`
  - `order_comments`
  - `shop_settings` (one row, like `payment_settings`)
- **New enums:** `notification_event`, `notification_status`, `notification_audience`.
- **Indexes:**
  - `notifications (status, next_attempt_at)` for the job;
  - `notifications (order_id)`;
  - unique `(order_id, event, audience)`;
  - `order_tracking_links (order_id)`;
  - `order_comments (order_id, created_at)`.
- **`orders` doesn't change** (`locale` and `notes` already exist).
- **New env vars** (added to `.env.example` with fake values):
  - `NOTIFY_CUSTOMER_CHANNEL`
  - `NOTIFY_STAFF_CHANNEL`
  - `TELEGRAM_BOT_TOKEN`
  - `TELEGRAM_STAFF_CHAT_ID`
  - later `AFROMESSAGE_TOKEN` and `AFROMESSAGE_SENDER`

## 8. Files (server unless marked)

- `src/lib/notification-events.ts` (`eventsFor`), `src/lib/message-template.ts` (render and
  validate placeholders)
- `src/server/notifications/{channel,outbox,send,channels/*}.ts`
- `src/server/tracking-links.ts`, `src/server/order-timeline.ts`
- `src/server/admin/{notifications,comments,messages-settings}.ts`
- `src/server/log.ts`
- The 7 status-change functions above each get one `enqueue` call
- Routes:
  - `src/app/api/health/route.ts`
  - `src/app/api/jobs/frequent/route.ts`
  - `src/app/[locale]/(shop)/t/[token]/page.tsx`
  - `src/app/[locale]/admin/messages/page.tsx`
  - `[locale]/error.tsx` (client)
  - `app/global-error.tsx` (client)
- Components:
  - `components/orders/order-timeline.tsx`
  - `components/orders/contact-store.tsx`
  - `components/admin/notification-log.tsx` (a small client part for the WhatsApp button)
  - `components/admin/order-comments.tsx`
- `messages/{am,om,en}.json`, `vercel.json`, `src/db/jobs-cli.ts`, `src/proxy.ts`, DESIGN.md §10,
  CLAUDE.md (data-tour list, commands, notifications rules)

## 9. Tests

- **Unit (Vitest, `src/lib`):**
  - `eventsFor` for every allowed transition and payment method;
  - every template renders in am, om and en with each placeholder;
  - unknown placeholders are refused;
  - the backoff schedule (1, 2, 4… then failed);
  - a tracking token is created, checked and refused when changed, made for another id, or revoked;
  - the logger never prints a phone, a token or a secret.
- **Database (test branch):**
  - the outbox gets the right rows in the customer's language for each status change;
  - a repeated webhook queues nothing twice;
  - **a throwing provider leaves the order committed, marks the row for retry, and the next run sends it**;
  - two senders can't send one row twice;
  - a stuck `sending` row is picked up again;
  - Retry resets a failed row and is audited;
  - comments are allowed only with the right permission;
  - templates can be edited by the owner only.
- **Tracking:**
  - a wrong phone gets the same answer as a wrong number;
  - the 6th lookup in an hour for one order is refused, and so is the 11th from one IP in 10 min;
  - a revoked link and a changed link show "not found";
  - a cancelled order shows "Cancelled" and its timeline.
- **Payments:** a signed webhook after expiry goes to review (the gap above).
- **End-to-end (Playwright, 390×844), as one flow:**
  1. Place an order in `om`.
  2. Track it by number and phone, and by link.
  3. An admin moves it through packing, out for delivery and delivered.
  4. The admin notification log shows each message in Afaan Oromoo.
  5. A revoked link stops working.

  The e2e build uses the `log` channel.
- Then the usual checks: `build`, `lint`, `typecheck`, `npm test` and `test:e2e`, plus Playwright
  MCP checks of the tracking page, the order page and the admin pages in am, om and en.

## 10. Risks

- **Manual WhatsApp needs a person.** If no one taps Send, customers get nothing. The admin
  dashboard will show a count of "messages waiting".
- **SMS needs a business licence** (AfroMessage says so). Amharic SMS segment sizes are not
  published, so ask the provider.
- **Vercel Schedules is beta**, and its Hobby limits may change. The Hobby terms for commercial
  use are not checked.
- **Tracking links in addresses** can show up in browser history and Vercel's own request logs.
  They can be revoked, and our logs never contain them.
- **A missed `enqueue` call** means a missing message. The `eventsFor` tests and one database test
  per status-change function cover this.
- **The error-boundary text adds client JS.** I measure it against the 150 KB budget.
- **The health route wakes a sleeping Neon database** if it's polled often. Keep the monitor at
  5 min or more.

## 11. Questions

1. Customer channel: (a) manual WhatsApp buttons [recommended now], (b) AfroMessage SMS
   [needs a licence], or WhatsApp Cloud API later?
2. Telegram bot for staff alerts: yes? You create the bot and group and set the env values.
3. Jobs: A (Hobby Schedules, every 15 min), B (A + cron-job.org) or C (Vercel Pro)?
4. Tracking links: valid until revoked, or stop by themselves 30 days after the order ends?
5. Shop phone and Telegram: owner-editable in the admin [recommended] or env vars?
6. Templates: owner only [recommended], or staff too?
7. Commit the uncommitted Milestone 5 fixes first, as their own commit?
8. Which Vercel plan is the shop on today?

## Sources (read 2026-12-15)

- **Messaging and SMS:**
  - WhatsApp click-to-chat: faq.whatsapp.com/5913398998672934
  - Telegram links: core.telegram.org/api/links, telegram.org/faq
  - AfroMessage: afromessage.com (pricing, requirements), afromessage.com/developers
  - GeezSMS: geezsms.com, documenter.getpostman.com/view/11254016/TzK2YZ2J
  - Ethio telecom: ethiotelecom.et/mobile-group-offering-package/
  - Twilio: twilio.com/en-us/sms/pricing/et, twilio.com/en-us/guidelines/et/sms
  - Telegram bots: core.telegram.org/bots, core.telegram.org/bots/faq, core.telegram.org/bots/api
  - WhatsApp pricing: whatsappbusiness.com/products/platform-pricing (Rest of Africa),
    developers.facebook.com/docs/whatsapp/pricing, …/messaging-limits
- **Scheduling:**
  - Vercel: vercel.com/docs/schedules/limits, vercel.com/docs/schedules/migrate-from-cron-jobs,
    vercel.com/docs/cron-jobs/usage-and-pricing, vercel.com/pricing
  - Next.js `after()`: nextjs.org/docs/app/api-reference/functions/after
  - GitHub Actions: docs.github.com (events that trigger workflows, Actions billing)
  - QStash: upstash.com/pricing/qstash
  - cron-job.org: cron-job.org/en/faq
  - Neon: neon.com/docs/extensions/pg_cron
