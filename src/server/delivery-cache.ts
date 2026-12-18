import 'server-only';
import { cacheLife, cacheTag } from 'next/cache';
import type { Locale } from 'next-intl';
import { localDate } from '@/lib/addis-time';
import { orderWithinMinutes } from '@/lib/delivery-rules';
import { lastDeliveryBy, nextDelivery } from './delivery';

/** Cache tag on delivery data shown in the shop. */
export const DELIVERY_TAG = 'delivery';

/** The next delivery time for an area: one query a minute per area and language, whatever the traffic. */
export async function getCachedNextDelivery(zoneId: number, locale: Locale) {
  'use cache';
  cacheLife('minutes');
  cacheTag(DELIVERY_TAG);
  return nextDelivery({ zoneId }, { locale });
}

/** A holiday banner's last delivery time on or before `date` (an Addis Ababa date), cached like the next delivery. */
export async function getCachedLastDeliveryBy(zoneId: number, date: string, locale: Locale) {
  'use cache';
  cacheLife('minutes');
  cacheTag(DELIVERY_TAG);
  return lastDeliveryBy({ zoneId, date }, { locale });
}

/**
 * The countdown for the cart and checkout: minutes left to order for the
 * area's next delivery, when it starts today and closes within 3 hours
 * (orderWithinMinutes). Null otherwise, and when it can't be worked out: it
 * never stops the page. Call it per request only (it reads the clock).
 */
export async function getOrderCountdown(zoneId: unknown, locale: Locale) {
  const id = Number(zoneId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const next = await getCachedNextDelivery(id, locale).catch(() => null);
  if (!next?.slot) return null;
  const now = new Date();
  if (next.slot.date !== localDate(now)) return null;
  const minutes = orderWithinMinutes(new Date(next.slot.closesAt), now);
  return minutes === null ? null : { minutes, slot: next.slot };
}

export type OrderCountdown = NonNullable<Awaited<ReturnType<typeof getOrderCountdown>>>;
