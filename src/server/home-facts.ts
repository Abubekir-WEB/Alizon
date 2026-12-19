import 'server-only';
import { cacheLife, cacheTag } from 'next/cache';
import type { Locale } from 'next-intl';
import { listDeliveryZones } from './delivery';
import { DELIVERY_TAG } from './delivery-cache';
import { offeredMethods } from './payments/options';
import { loadPaymentSettings } from './payments/settings';
import { getStoreContact } from './shop-contact';

/**
 * The home page's delivery, payment and contact box: the area names, the payment methods the
 * shop offers and its phone and Telegram. Cached for minutes like the next delivery, so an
 * owner's change shows within minutes; the checkout reads the methods again.
 */
export async function getCachedHomeFacts(locale: Locale) {
  'use cache';
  cacheLife('minutes');
  cacheTag(DELIVERY_TAG);
  const [zones, settings, contact] = await Promise.all([
    listDeliveryZones({}, { locale }),
    loadPaymentSettings(),
    getStoreContact(),
  ]);
  return { areas: zones.map((zone) => zone.name), methods: offeredMethods(settings), contact };
}
