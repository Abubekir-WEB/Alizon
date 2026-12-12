import { CHECKOUT_FIELDS, type CheckoutField } from '@/lib/checkout-fields';

// What the shopper typed at checkout, kept in this page's memory only (a
// JavaScript variable), never in the browser's storage: it survives the
// checkout page opening again inside the shop (choosing another delivery
// area, an answer that reloads the page) and is gone when the page itself is
// left or reloaded. Kept: the five text fields, and only those with text in
// them. Not kept: the delivery time (another area has other times).
//
// Closing the tab is not counted on to forget it (on a shared phone the shop
// may stay open for the next person), so it also goes:
// - when the order is sent (checkout-form.tsx),
// - when the shopper taps "Clear my details" (checkout-form.tsx),
// - after DRAFT_IDLE_MS without typing.

export type CheckoutDraft = Partial<Record<CheckoutField, string>>;

/** A draft nobody has typed into for this long is not given back. */
export const DRAFT_IDLE_MS = 30 * 60 * 1000;

let kept: { values: CheckoutDraft; savedAt: number } | null = null;

/** Keeps what the form shows now (or nothing, if it is all empty). */
export function keepDraft(values: Partial<Record<string, unknown>>, now = Date.now()): void {
  // Pages rendered on the server share this module: never keep anything there.
  if (typeof window === 'undefined') return;
  const draft: CheckoutDraft = {};
  for (const field of CHECKOUT_FIELDS) {
    const value = values[field];
    if (typeof value === 'string' && value !== '') draft[field] = value;
  }
  kept = Object.keys(draft).length > 0 ? { values: draft, savedAt: now } : null;
}

/** What was typed before, unless it was cleared or left untouched for DRAFT_IDLE_MS. */
export function readDraft(now = Date.now()): CheckoutDraft {
  if (kept && now - kept.savedAt > DRAFT_IDLE_MS) kept = null;
  return { ...kept?.values };
}

export function discardDraft(): void {
  kept = null;
}
