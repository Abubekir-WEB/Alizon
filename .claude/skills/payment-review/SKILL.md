---
name: payment-review
description: Review any change that touches payments, Chapa, bank transfers, order status, prices, totals, delivery fees or refunds. Use before finishing such a change and whenever asked to "review payments" or "check checkout".
---

# Payment review

Run this on the diff (or the files named). Report each item as PASS / FAIL / N/A with `file:line`.
Any FAIL blocks the change until fixed or explicitly accepted by the user.

## 1. Money
- [ ] Every amount is an integer number of santim (`number` integer or `bigint`). No floats, no
      `parseFloat`, no `toFixed` in calculations, no `real`/float DB columns.
- [ ] Display formatting happens only in the shared formatter; nothing parses display strings.
- [ ] Rounding rules (discounts, percentages) are explicit and tested.

## 2. Server-side truth
- [ ] Item prices, discounts, delivery fee and total are recomputed on the server from the DB.
- [ ] Any price/total/fee in the request body is ignored.
- [ ] The amount sent to Chapa equals the server-computed order total.

## 3. Chapa
- [ ] Checkout creates the order (status `PENDING_PAYMENT`) and a unique `tx_ref` **before**
      redirecting to Chapa.
- [ ] Webhook verifies the signature with the webhook secret using a constant-time compare,
      as described in Chapa's current docs. Unsigned or bad-signature requests are rejected.
- [ ] After the signature check, the server calls Chapa's verify endpoint for that `tx_ref` and
      checks status = success, amount, currency `ETB` and `tx_ref` all match our order.
- [ ] The return/redirect page never changes order status. It only reads status from our DB.

## 4. Idempotency and state
- [ ] Webhook processing runs in one DB transaction with a unique key (`tx_ref` or event id).
- [ ] Only allowed transitions happen (e.g. `PENDING_PAYMENT → PAID`); `PAID` is never set twice,
      and stock/slot side effects run once.
- [ ] Duplicate or late webhooks return 200 with no side effects.

## 5. Bank transfer
- [ ] Only an authenticated admin (role checked on the server) can mark a transfer as paid.
- [ ] It records admin id, time, bank reference, and amount received; amount mismatches are flagged.

## 6. Audit, secrets, logs
- [ ] Every status, payment, price or stock change writes an audit log entry (who/what/before/after).
- [ ] Secret keys come from env vars, are never logged, never sent to the client, never in tests.
- [ ] Logs contain `tx_ref`/order id, not card data, full phone numbers or secrets.

## 7. Tests (must exist and pass)
- [ ] Money math and total calculation.
- [ ] Webhook: valid, bad signature, duplicate, verify-call mismatch (amount/currency/status).
- [ ] Redirect without webhook leaves the order unpaid.
- [ ] Admin bank-transfer marking: allowed for admin, rejected for others, audited.

Finish with: list of FAILs, risks, and the exact test command output.
