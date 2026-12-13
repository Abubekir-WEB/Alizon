import { CHECKOUT_FIELDS, type CheckoutField } from '@/lib/checkout-fields';

// What the shopper typed and chose at checkout, kept in this page's memory only
// (a JavaScript variable), never in the browser's storage: it survives the
// checkout page opening again inside the shop (choosing another delivery
// area, an answer that reloads the page, the page fetched again after a cart
// change) and is gone when the page itself is left or reloaded. The form is
// then made again from scratch, and gives back from here what is still
// valid (checkout-form.tsx). Kept:
// - the five text fields, only those with text in them;
// - how to pay (the paymentMethod radio button), given back if the shop still
//   offers that method for the new total;
// - the delivery time (slotId), with the area it was chosen for: given back
//   only for the same area, and only if that time can still be chosen
//   (another area has other times).
//
// Closing the tab is not counted on to forget it (on a shared phone the shop
// may stay open for the next person), so it also goes:
// - when the order is sent (checkout-form.tsx),
// - when the shopper taps "Clear my details" (checkout-form.tsx),
// - after DRAFT_IDLE_MS without typing or choosing.

export type CheckoutDraft = Partial<Record<CheckoutField, string>> & {
  paymentMethod?: string;
  /** The delivery time chosen, and the delivery area it was chosen in. */
  slot?: { slotId: string; zoneId: string };
};

/** A draft nobody has typed into for this long is not given back. */
export const DRAFT_IDLE_MS = 30 * 60 * 1000;

let kept: { values: CheckoutDraft; savedAt: number } | null = null;

const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : undefined);

/**
 * Keeps what the form shows now (or nothing, if it is all empty): its text
 * fields, `paymentMethod`, and `slotId` together with `zoneId`.
 */
export function keepDraft(values: Partial<Record<string, unknown>>, now = Date.now()): void {
  // Pages rendered on the server share this module: never keep anything there.
  if (typeof window === 'undefined') return;
  const draft: CheckoutDraft = {};
  for (const field of CHECKOUT_FIELDS) {
    const value = text(values[field]);
    if (value) draft[field] = value;
  }
  const paymentMethod = text(values.paymentMethod);
  if (paymentMethod) draft.paymentMethod = paymentMethod;
  const slotId = text(values.slotId);
  const zoneId = text(values.zoneId);
  if (slotId && zoneId) draft.slot = { slotId, zoneId };
  kept = Object.keys(draft).length > 0 ? { values: draft, savedAt: now } : null;
}

/** What was typed and chosen before, unless it was cleared or left untouched for DRAFT_IDLE_MS. */
export function readDraft(now = Date.now()): CheckoutDraft {
  if (kept && now - kept.savedAt > DRAFT_IDLE_MS) kept = null;
  if (!kept) return {};
  const { slot, ...rest } = kept.values;
  return { ...rest, ...(slot && { slot: { ...slot } }) };
}

export function discardDraft(): void {
  kept = null;
}

/**
 * Chooses again, in a checkout form made from scratch, the delivery time kept
 * here: only in the same area (the form's zoneId), only if no time is chosen
 * yet and that time can still be chosen. A time under "More days" opens that
 * list, so the shopper sees it. Called by the form when it is made, and by the
 * time picker when its times arrive (they stream in after the form).
 */
export function chooseTimeAgain(form: HTMLFormElement, now = Date.now()): void {
  const slot = readDraft(now).slot;
  const zone = form.elements.namedItem('zoneId');
  if (!slot || !(zone instanceof HTMLInputElement) || zone.value !== slot.zoneId) return;
  const times = [...form.querySelectorAll<HTMLInputElement>('input[type="radio"][name="slotId"]')];
  if (times.some((radio) => radio.checked)) return;
  const time = times.find((radio) => radio.value === slot.slotId && !radio.disabled);
  if (!time) return;
  time.checked = true;
  const moreDays = time.closest('details');
  if (moreDays) moreDays.open = true;
}
