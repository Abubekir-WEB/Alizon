'use server';

import { RedirectType, unstable_rethrow } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { chooseDeliveryZone, type ChooseZoneResult } from '@/server/delivery';
import { logError } from '@/server/log-error';
import { areaAnswerQuery } from './delivery-answer';
import { formLocale, formText, writeDeliveryZone } from './request';

/**
 * "Find" and the area buttons on the checkout page: a thin wrapper around
 * chooseDeliveryZone() in src/server/delivery.ts. A chosen area is remembered
 * in a cookie (the cart and checkout price the delivery for it). It always
 * opens the checkout page again, with or without JavaScript, with any other
 * answer as codes in the address (src/actions/delivery-answer.ts).
 */
export async function chooseDeliveryZoneAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const zoneId = formText(formData, 'zoneId');
  let result: ChooseZoneResult | { status: 'failed' };
  try {
    result = await chooseDeliveryZone(
      zoneId ? { zoneId } : { neighborhood: formText(formData, 'neighborhood') },
      { locale },
    );
  } catch (error) {
    unstable_rethrow(error);
    logError('chooseDeliveryZoneAction', error);
    result = { status: 'failed' };
  }
  if (result.status === 'chosen') await writeDeliveryZone(result.zone.id);
  // Replace: "Back" leaves the checkout page instead of stepping through each choice.
  redirect({ href: { pathname: '/checkout', query: areaAnswerQuery(result) }, locale }, RedirectType.replace);
}
