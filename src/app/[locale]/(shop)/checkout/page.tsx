import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { checkoutFieldMessages, checkoutOutcomeFromQuery, describeCheckoutOutcome } from '@/actions/checkout-answer';
import { type AreaAnswer, areaAnswerFromQuery } from '@/actions/delivery-answer';
import { readCart, readDeliveryZone } from '@/actions/request';
import { CartSync } from '@/components/cart/cart-sync';
import { CheckoutForm } from '@/components/checkout/checkout-form';
import { DeliveryArea } from '@/components/checkout/delivery-area';
import { DeliveryTimes } from '@/components/checkout/delivery-times';
import { OrderSummary } from '@/components/checkout/order-summary';
import { LoadError } from '@/components/shop/load-error';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';
import { CheckoutSkeleton } from '@/components/shop/skeletons';
import { outlineButton } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { serializeCart } from '@/lib/cart-cookie';
import { formatEtb } from '@/lib/money';
import { type CartView, getCart } from '@/server/cart';
import { cartSnapshot } from '@/server/checkout';
import { logError } from '@/server/log-error';

type Props = PageProps<'/[locale]/checkout'>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Checkout');
  return { title: t('title'), robots: { index: false } };
}

/**
 * Guest checkout (no payment yet; we call the shopper). First the delivery
 * area, which sets the fee, the minimum order and the delivery times; then the
 * order form with the summary, the delivery time and the shopper's details.
 * Everything comes from this shopper's cart and area, priced on every request.
 * After a form post without JavaScript, the address carries the answer
 * (src/actions/checkout-answer.ts, src/actions/delivery-answer.ts).
 */
export default async function CheckoutPage({ searchParams }: Props) {
  const t = await getTranslations('Checkout');
  return (
    <>
      <ShopHeader path="/checkout" />
      <PageMain className="mx-auto max-w-5xl px-4 pt-4">
        <h1 className="mb-4 text-2xl font-semibold text-primary-dark">{t('title')}</h1>
        <Suspense fallback={<CheckoutSkeleton />}>
          <CheckoutContent searchParams={searchParams} />
        </Suspense>
      </PageMain>
    </>
  );
}

async function CheckoutContent({ searchParams }: Pick<Props, 'searchParams'>) {
  // Per request, never in a prerender or a link's prefetch (database access
  // and the checkout key below; see the cart page).
  await connection();
  const locale = await getLocale();
  const [cart, zoneCookie] = await Promise.all([readCart(), readDeliveryZone()]);
  let priced: CartView;
  try {
    priced = await getCart({}, { cart, locale, zoneId: zoneCookie });
  } catch (error) {
    unstable_rethrow(error);
    logError('checkout page', error);
    return <LoadError />;
  }

  const t = await getTranslations('Checkout');
  const query = await searchParams;
  const sync = <CartSync cart={serializeCart(cart)} />;
  if (!priced.canCheckout) {
    const empty = priced.lines.length === 0;
    return (
      <div className="mb-8 flex flex-col items-start gap-3">
        {sync}
        <p className="text-lg">{empty ? t('cartEmpty') : t('nothingToBuy')}</p>
        <Link href={empty ? '/' : '/cart'} className={outlineButton}>
          {empty ? t('browse') : t('backToCart')}
        </Link>
      </div>
    );
  }

  const zone = priced.zone;
  // The area chosen before (its cookie) is no longer served: say so, unless
  // the address has the answer to a newer choice.
  const areaAnswer: AreaAnswer | null = areaAnswerFromQuery(query) ?? (zoneCookie && !zone ? { status: 'gone' } : null);
  const area = <DeliveryArea zones={priced.zones} chosen={zone} answer={areaAnswer} locale={locale} />;

  // No order form until the area is chosen and its minimum order is reached.
  if (!zone || priced.shortfallSantim > 0) {
    return (
      <div className="mb-8 flex flex-col gap-6">
        {sync}
        {area}
        <OrderSummary cart={priced} />
        {zone && (
          <Link href="/cart" className={`${outlineButton} self-start`}>
            {t('backToCart')}
          </Link>
        )}
      </div>
    );
  }

  const outcome = checkoutOutcomeFromQuery(query);
  const answer = outcome ? { status: outcome.status, ...(await describeCheckoutOutcome(outcome, locale)) } : undefined;
  return (
    <div className="flex flex-col gap-6">
      {sync}
      {area}
      <CheckoutForm
        locale={locale}
        // After connection(): a new key for every request, never part of a
        // prerender. After a failure the form's key comes back, so trying again
        // can't place a second order.
        checkoutKey={(outcome?.status === 'failed' && outcome.checkoutKey) || randomUUID()}
        seen={cartSnapshot(priced)}
        zoneId={zone.id}
        total={formatEtb(priced.totalSantim)}
        summary={<OrderSummary cart={priced} />}
        delivery={<DeliveryTimes zoneId={zone.id} locale={locale} />}
        answer={answer}
        labels={{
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
        }}
      >
        <section>
          <h2 className="mb-1 text-xl font-semibold text-primary-dark">{t('paymentTitle')}</h2>
          <p>{t('paymentText')}</p>
        </section>
      </CheckoutForm>
    </div>
  );
}
