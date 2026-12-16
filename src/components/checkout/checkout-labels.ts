import type { Locale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { checkoutFieldMessages } from '@/actions/checkout-answer';
import type { CheckoutLabels } from './checkout-form';

/** The checkout form's text in `locale` (the checkout page and the tour's example checkout). */
export async function checkoutLabels(locale: Locale): Promise<CheckoutLabels> {
  const t = await getTranslations({ locale, namespace: 'Checkout' });
  return {
    detailsTitle: t('detailsTitle'),
    addressTitle: t('addressTitle'),
    name: { label: t('fields.name.label') },
    phone: { label: t('fields.phone.label'), hint: t('fields.phone.hint') },
    address: { label: t('fields.address.label'), hint: t('fields.address.hint') },
    landmark: { label: t('fields.landmark.label'), hint: t('fields.landmark.hint') },
    notes: { label: t('fields.notes.label') },
    optional: t('optional'),
    total: t('total'),
    placeOrder: t('placeOrder'),
    placing: t('placing'),
    networkError: t('networkError'),
    fixFields: t('fixFields'),
    slotRequired: t('errors.slotRequired'),
    clearDetails: t('clearDetails'),
    detailsCleared: t('detailsCleared'),
    errors: await checkoutFieldMessages(locale),
  };
}
