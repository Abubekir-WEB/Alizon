import { parseEtbInput } from './money';
import { isSlug, NAME_MAX, slugify } from './product-fields';

// What an admin types into the delivery area, time and weekly time forms
// (Milestone 4), checked the same way wherever it is saved. Fees are ETB read
// into integer santim; clock times are "HH:MM" on the international 24-hour
// clock (what <input type="time"> sends), stored as minutes after midnight in
// Addis Ababa. Pages show them on the Ethiopian clock (src/i18n/delivery-text.ts).

export const NEIGHBORHOODS_MAX = 500;
export const ZONE_ALIASES_MAX = 500;
export const NOTES_MAX = 500;
/** Orders one delivery time can take. */
export const CAPACITY_MAX = 1000;
/** Orders close at most a week before a time starts. */
export const CUTOFF_MAX = 7 * 24 * 60;

export type DeliveryFieldProblem =
  | 'required'
  | 'too_long'
  | 'slug_invalid'
  | 'amount_invalid'
  | 'time_invalid'
  | 'end_before_start'
  | 'number_invalid';

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** "09:00" or "9:00" as 540; null for anything else (24:00 included). */
export function parseClock(text: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** 540 as "09:00", for <input type="time">. */
export function clockInput(minute: number): string {
  const hours = Math.floor(minute / 60) % 24;
  return `${String(hours).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/** A whole number from 0 to `max` typed as digits only; null otherwise. */
export function parseWholeNumber(text: string, max: number): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,7}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value <= max ? value : null;
}

export type ZoneText = {
  slug: string;
  nameEn: string;
  nameAm: string;
  nameOm: string;
  neighborhoodsEn: string;
  neighborhoodsAm: string;
  neighborhoodsOm: string;
  fee: string;
  minimumOrder: string;
  /** Optional: empty means no free delivery. */
  freeDelivery: string;
  aliases: string;
  notes: string;
};
export type ZoneFieldName = keyof ZoneText;
export type ZoneValues = {
  slug: string;
  names: { en: string; am: string | null; om: string | null };
  neighborhoods: { en: string; am: string; om: string };
  feeSantim: number;
  minimumOrderSantim: number;
  freeDeliveryOverSantim: number | null;
  aliases: string;
  notes: string | null;
};

/**
 * A delivery area's form: the English name is needed, Amharic and Afaan
 * Oromoo are optional (neighborhoods in a language need its name), the fee
 * and minimum order are ETB amounts (0 is allowed).
 */
export function checkZoneText(
  input: ZoneText,
): { ok: true; values: ZoneValues } | { ok: false; fieldErrors: Partial<Record<ZoneFieldName, DeliveryFieldProblem>> } {
  const errors: Partial<Record<ZoneFieldName, DeliveryFieldProblem>> = {};
  const names = { en: clean(input.nameEn), am: clean(input.nameAm), om: clean(input.nameOm) };
  const neighborhoods = {
    en: clean(input.neighborhoodsEn),
    am: clean(input.neighborhoodsAm),
    om: clean(input.neighborhoodsOm),
  };
  if (!names.en) errors.nameEn = 'required';
  for (const [field, value] of [
    ['nameEn', names.en],
    ['nameAm', names.am],
    ['nameOm', names.om],
  ] as const) {
    if (value.length > NAME_MAX) errors[field] = 'too_long';
  }
  for (const [field, value] of [
    ['neighborhoodsEn', neighborhoods.en],
    ['neighborhoodsAm', neighborhoods.am],
    ['neighborhoodsOm', neighborhoods.om],
  ] as const) {
    if (value.length > NEIGHBORHOODS_MAX) errors[field] = 'too_long';
  }
  if (neighborhoods.am && !names.am && !errors.nameAm) errors.nameAm = 'required';
  if (neighborhoods.om && !names.om && !errors.nameOm) errors.nameOm = 'required';

  const slug = clean(input.slug).toLowerCase() || slugify(names.en);
  if (!slug) errors.slug = names.en ? 'slug_invalid' : 'required';
  else if (!isSlug(slug)) errors.slug = 'slug_invalid';

  const feeSantim = input.fee.trim() ? parseEtbInput(input.fee) : null;
  if (feeSantim === null) errors.fee = input.fee.trim() ? 'amount_invalid' : 'required';
  const minimumOrderSantim = input.minimumOrder.trim() ? parseEtbInput(input.minimumOrder) : null;
  if (minimumOrderSantim === null) errors.minimumOrder = input.minimumOrder.trim() ? 'amount_invalid' : 'required';
  const freeDeliveryOverSantim = input.freeDelivery.trim() ? parseEtbInput(input.freeDelivery) : null;
  if (input.freeDelivery.trim() && freeDeliveryOverSantim === null) errors.freeDelivery = 'amount_invalid';

  const aliases = clean(input.aliases);
  if (aliases.length > ZONE_ALIASES_MAX) errors.aliases = 'too_long';
  const notes = input.notes.replace(/\r\n?/g, '\n').trim();
  if (notes.length > NOTES_MAX) errors.notes = 'too_long';

  if (Object.keys(errors).length > 0 || feeSantim === null || minimumOrderSantim === null) {
    return { ok: false, fieldErrors: errors };
  }
  return {
    ok: true,
    values: {
      slug,
      names: { en: names.en, am: names.am || null, om: names.om || null },
      neighborhoods,
      feeSantim,
      minimumOrderSantim,
      freeDeliveryOverSantim,
      aliases,
      notes: notes || null,
    },
  };
}

export type SlotTimesText = { startTime: string; endTime: string; capacity: string; cutoffMinutes: string };
export type SlotTimesField = keyof SlotTimesText;
export type SlotTimes = { startMinute: number; endMinute: number; capacity: number; cutoffMinutes: number };

/** A delivery time's clock times (same day, end after start), capacity and cutoff. */
export function checkSlotTimes(
  input: SlotTimesText,
): { ok: true; values: SlotTimes } | { ok: false; fieldErrors: Partial<Record<SlotTimesField, DeliveryFieldProblem>> } {
  const errors: Partial<Record<SlotTimesField, DeliveryFieldProblem>> = {};
  const startMinute = parseClock(input.startTime);
  const endMinute = parseClock(input.endTime);
  if (startMinute === null) errors.startTime = input.startTime.trim() ? 'time_invalid' : 'required';
  if (endMinute === null) errors.endTime = input.endTime.trim() ? 'time_invalid' : 'required';
  else if (startMinute !== null && endMinute <= startMinute) errors.endTime = 'end_before_start';
  const capacity = parseWholeNumber(input.capacity, CAPACITY_MAX);
  if (capacity === null) errors.capacity = input.capacity.trim() ? 'number_invalid' : 'required';
  const cutoffMinutes = parseWholeNumber(input.cutoffMinutes, CUTOFF_MAX);
  if (cutoffMinutes === null) errors.cutoffMinutes = input.cutoffMinutes.trim() ? 'number_invalid' : 'required';
  if (startMinute === null || endMinute === null || capacity === null || cutoffMinutes === null || errors.endTime) {
    return { ok: false, fieldErrors: errors };
  }
  return { ok: true, values: { startMinute, endMinute, capacity, cutoffMinutes } };
}
