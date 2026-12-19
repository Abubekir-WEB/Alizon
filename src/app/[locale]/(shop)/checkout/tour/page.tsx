import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { CheckoutForm } from '@/components/checkout/checkout-form';
import { checkoutLabels } from '@/components/checkout/checkout-labels';
import { DeliveryArea } from '@/components/checkout/delivery-area';
import { DeliveryTimes } from '@/components/checkout/delivery-times';
import { OrderSummary } from '@/components/checkout/order-summary';
import { PaymentOptions } from '@/components/checkout/payment-options';
import { LoadError } from '@/components/shop/load-error';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';
import { CheckoutSkeleton } from '@/components/shop/skeletons';
import { AlertIcon } from '@/components/ui/icons';
import { formatEtb } from '@/lib/money';
import { getCart } from '@/server/cart';
import { getCategory, listCategories } from '@/server/catalog';
import { cartSnapshot } from '@/server/checkout';
import { logError } from '@/server/log-error';
import { getPaymentOptions } from '@/server/payments/options';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Tour');
  return { title: t('demoTitle'), robots: { index: false } };
}

/**
 * The tour's example checkout (steps 4-7): the real checkout form with two of
 * the shop's products, its first delivery area, real times and payment
 * methods, so a first-time visitor with an empty cart sees every part. Inside a
 * disabled fieldset: nothing can be chosen, typed or sent, with or without
 * JavaScript. It never reads or changes the visitor's cart.
 */
export default async function TourCheckoutPage() {
  const t = await getTranslations('Tour');
  return (
    <>
      <ShopHeader path="/checkout/tour" />
      <PageMain className="mx-auto max-w-5xl px-4 pt-4">
        <h1 className="mb-2 text-2xl font-semibold text-primary-container">{t('demoTitle')}</h1>
        <p role="note" className="mb-4 flex items-start gap-2 rounded-md bg-accent px-3 py-2 font-semibold">
          <AlertIcon className="mt-0.5 size-5 shrink-0" />
          {t('demoNotice')}
        </p>
        <Suspense fallback={<CheckoutSkeleton />}>
          <Example />
        </Suspense>
      </PageMain>
    </>
  );
}

async function Example() {
  // Database reads, per request (CLAUDE.md).
  await connection();
  const locale = await getLocale();
  let example;
  try {
    const [first] = await listCategories({}, { locale });
    const products = first ? ((await getCategory({ slug: first.slug }, { locale }))?.products ?? []) : [];
    const cart = products
      .filter((product) => product.inStock)
      .slice(0, 2)
      .map((product) => ({ productId: product.id, quantity: 1 }));
    const zone = (await getCart({}, { cart, locale })).zones[0];
    const priced = await getCart({}, { cart, locale, zoneId: zone?.id });
    example = { zone, priced, payment: await getPaymentOptions({ totalSantim: priced.totalSantim }), labels: await checkoutLabels(locale) };
  } catch (error) {
    unstable_rethrow(error);
    logError('tour checkout page', error);
    return <LoadError />;
  }
  const { zone, priced, payment, labels } = example;
  return (
    // A disabled fieldset turns off every field and button inside, both forms included.
    <fieldset disabled className="flex min-w-0 flex-col gap-6">
      <DeliveryArea zones={priced.zones} chosen={zone ?? null} answer={null} locale={locale} />
      {zone && (
        <CheckoutForm
          locale={locale}
          checkoutKey="tour-example"
          seen={cartSnapshot(priced)}
          zoneId={zone.id}
          total={formatEtb(priced.totalSantim)}
          summary={<OrderSummary cart={priced} />}
          delivery={<DeliveryTimes zoneId={zone.id} locale={locale} />}
          labels={labels}
        >
          <PaymentOptions options={payment} />
        </CheckoutForm>
      )}
    </fieldset>
  );
}
