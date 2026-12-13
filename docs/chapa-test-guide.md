# Testing Chapa (test mode) end to end

How to try the whole online-payment flow with **Chapa test keys** on your own computer,
including the webhook. Nothing here uses real money. Facts below come from Chapa's current docs
(docs.chapa.global, API v2); **"Not in Chapa's docs"** marks what you must check yourself in the
Chapa dashboard or with Chapa support, because the docs don't say.

The automated tests (`npm test`, `npm run test:e2e`) never call Chapa: they use a stand-in
(`e2e/mock-chapa.mts`, `FakeChapa` in the database tests). This guide is the one time you
talk to the real Chapa test environment.

## 1. What you need

- A Chapa account with **test mode** keys (Chapa dashboard → Settings → API Keys).
- A **public https address** that reaches your computer. Chapa must be able to call your webhook,
  and Chapa wants https for the callback and return addresses. A localhost address does not work.
  Options (install nothing until you decide; the assistant will not install any of them):
  1. **ngrok** with a free static domain (recommended: the address stays the same, so you set the
     Chapa webhook once).
  2. **Cloudflare Tunnel** (`cloudflared`), free, needs a Cloudflare account for a stable name.
  3. Deploy a preview to Vercel and use its https address (no tunnel; the database then must be
     the `dev` branch, never `production`).
- The `dev` Neon branch (already what `.env.local` points to), migrated:

```powershell
npm run db:migrate
```

## 2. Settings in `.env.local` (names only: never paste a key into chat or commit it)

| Variable | Value for testing |
|---|---|
| `CHAPA_MODE` | `test` |
| `CHAPA_SECRET_KEY` | your **test** secret key from the Chapa dashboard (the app refuses a live key while the mode is `test`) |
| `CHAPA_WEBHOOK_SECRET` | the webhook secret (step 3); the same text goes into the Chapa dashboard |
| `NEXT_PUBLIC_SITE_URL` | your public https address, no trailing slash, e.g. `https://alizon-dev.ngrok.app` |

Do not set `CHAPA_API_BASE` (it is only for the automated tests).

Restart `npm run dev` after changing these.

## 3. What you must do by hand in the Chapa dashboard

1. Switch the dashboard to **test mode** (the toggle at the top) so you see test keys and test payments.
2. **API key**: Settings → API Keys → copy the test **secret** key into `CHAPA_SECRET_KEY`.
3. **Webhook**: in the dashboard's settings, under Webhooks (the exact menu path is not in the docs and may differ):
   - Webhook URL: `https://<your-public-address>/api/webhooks/chapa`
   - Enable the **payment** events (success, failed/cancelled) and, if offered, refund and payout
     events are safe to leave on: the app records them and ignores them.
   - **Signature**: choose the **Chapa Signature** type (the app checks the `x-chapa-signature`
     header: a lowercase hex HMAC-SHA256 of the exact request body, keyed with your webhook secret).
   - **Webhook secret**: set a long random value and put the same value in `CHAPA_WEBHOOK_SECRET`.
4. Nothing else in the dashboard is needed: the callback and return addresses are sent with every
   payment (`/api/payments/chapa/callback/<reference>` and `/api/payments/chapa/return/<reference>`).

**Not in Chapa's docs** (check in the dashboard, or ask Chapa):
- Where exactly the webhook secret is set, and whether test and live have different secrets.
- Whether Chapa sends a second signature header (`chapa-signature`) next to `x-chapa-signature`
  (the app only needs one).
- What Chapa sends to `callback_url` (the app treats it only as "ask Chapa about this payment").
- How often and for how long Chapa retries a webhook, its timeout, and its source IP addresses.
- Test wallet or card numbers and OTPs for test mode, and the complete list of payment methods.
- The exact format of a test secret key (the v2 docs show `CHAPA_TEST-…`, older material
  `CHASECK_TEST-…`; the app accepts either as long as it contains "TEST" and not "LIVE").
- Which characters `merchant_reference` allows (the app uses only capital letters and digits, 16 characters).

## 4. Start the shop and set it up

1. Start your tunnel pointing at port 3000 and note its https address (step 2 uses it).
2. `npm run dev`.
3. **Open the shop through the public address**, not `localhost:3000`: the cookie that lets a
   browser see its orders belongs to the address you ordered from, and Chapa sends the shopper back
   to `NEXT_PUBLIC_SITE_URL`.
4. Sign in as the owner (`npm run admin -- create-owner` if there is none) and open
   **Payment settings** (admin menu): enter the shop's bank account (or leave it empty to hide bank
   transfer), switch cash on delivery on if you want it, and check the payment times. The admin
   pages show a **TEST MODE** bar while test keys are set.

## 5. The test run

1. Add products to the cart, go to checkout, fill your details, choose a delivery time and
   **Pay online with Chapa**, then **Place order**. You are sent to Chapa's test checkout page.
2. Pay with a Chapa test method. The order page you come back to says "Payment received" and shows the
   order **Paid**. (The page only reads our database: the app asked Chapa's verify endpoint first.)
3. In the admin, open the order: **Payment attempts** shows the attempt, Chapa's reference, the
   amount Chapa reported, and a history of checks (return visit, webhook, ...). The **Audit log**
   (type "Order") has one `order.paid` entry.
4. Webhook check: the history of the attempt should list a check by "Chapa webhook". If it does
   not, look at the tunnel's request log, then at the Chapa dashboard's webhook log (the app
   answers 401 to a bad signature, 503 when `CHAPA_WEBHOOK_SECRET` is not set, 200 otherwise).
5. Other cases worth trying (all are covered by automated tests with the stand-in; with real Chapa you
   mostly learn how its test mode behaves):
   - Close Chapa's page without paying, then **Check my payment** on the order page: the order stays
     "Waiting for payment".
   - Cancel or fail the payment on Chapa, then **Try paying again**: a new attempt with a new reference.
   - Pay, then in the admin press **Re-verify with Chapa**: nothing changes, the order is paid once.
   - Ask Chapa (or your tunnel's replay) to send the same webhook again: the app answers 200 and does
     nothing the second time.
6. Payments Chapa confirms but that don't match the order (a different amount, an order cancelled
   or expired meanwhile, a second payment) are **not** applied: they appear under **Payments to
   review** (admin menu, also a tile on the dashboard). The owner closes each with a note after
   refunding or fixing it outside the shop. Refunds are done by hand in the Chapa dashboard.

## 6. Before going live (not part of testing)

- Set `CHAPA_MODE=live`, the **live** secret key, the live webhook secret and an `https://`
  `NEXT_PUBLIC_SITE_URL` **in the hosting provider's settings**, never in a committed file.
- Register the production webhook URL in the Chapa dashboard (live mode).
- Leave `ORDER_PAYMENT_WINDOW_MINUTES` empty in production (payment times are set on the Payment
  settings page).
- The sweep job (`/api/jobs/verify-payments`, in `vercel.json`) asks Chapa about payments still
  waiting, as a safety net for a lost webhook.
