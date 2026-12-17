import 'server-only';
import { cacheLife, cacheTag } from 'next/cache';
import type { Locale } from 'next-intl';
import { nextDelivery } from './delivery';

/** Cache tag on delivery data shown in the shop. */
export const DELIVERY_TAG = 'delivery';

/** The next delivery time for an area: one query a minute per area and language, whatever the traffic. */
export async function getCachedNextDelivery(zoneId: number, locale: Locale) {
  'use cache';
  cacheLife('minutes');
  cacheTag(DELIVERY_TAG);
  return nextDelivery({ zoneId }, { locale });
}
