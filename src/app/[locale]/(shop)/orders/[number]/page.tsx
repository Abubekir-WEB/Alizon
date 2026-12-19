import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { describeLookupOutcome, lookupOutcomeFromQuery } from '@/actions/order-lookup-answer';
import { readOrderAccess } from '@/actions/request';
import { OrderDetails } from '@/components/orders/order-details';
import { OrderLookup } from '@/components/orders/order-lookup';
import { queryCode } from '@/components/admin/query';
import { PAY_CODES } from '@/components/orders/payment-panel';
import { LoadError } from '@/components/shop/load-error';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';
import { OrderSkeleton } from '@/components/shop/skeletons';
import { formatOrderNumber, normalizeOrderNumber } from '@/lib/order-number';
import { logError } from '@/server/log-error';
import { getOrder, type OrderView } from '@/server/orders';

type Props = PageProps<'/[locale]/orders/[number]'>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('OrderPage');
  return { title: t('title'), robots: { index: false } };
}

/**
 * One order. It shows the customer's name and address, so it opens only in a
 * browser that placed the order or found it with the phone number (an
 * HttpOnly access cookie, src/server/order-access.ts); anyone else gets the
 * "Find your order" form.
 */
export default function OrderPage({ params, searchParams }: Props) {
  const path = params.then(({ number }) => `/orders/${encodeURIComponent(number)}`);
  return (
    <>
      <ShopHeader path={path} />
      <PageMain className="mx-auto max-w-5xl px-4 pt-4">
        <Suspense fallback={<OrderSkeleton />}>
          <OrderContent params={params} searchParams={searchParams} />
        </Suspense>
      </PageMain>
    </>
  );
}

async function OrderContent({ params, searchParams }: Props) {
  // Per request, never in a prerender or a link's prefetch (see the cart page).
  await connection();
  const { number } = await params;
  const query = await searchParams;
  let order: OrderView | null;
  try {
    order = await getOrder({ number }, { orderAccess: await readOrderAccess() });
  } catch (error) {
    unstable_rethrow(error);
    logError('order page', error);
    return <LoadError />;
  }
  if (order) {
    return <OrderDetails order={order} placed={query.placed === '1'} pay={queryCode(query, 'pay', PAY_CODES)} />;
  }

  const t = await getTranslations('OrderPage');
  const known = normalizeOrderNumber(number);
  // The answer to a lookup posted here without JavaScript (src/actions/order-lookup-answer.ts).
  const outcome = lookupOutcomeFromQuery(query);
  const answer = outcome ? { status: outcome.status, ...(await describeLookupOutcome(outcome, await getLocale())) } : undefined;
  return (
    <div className="mx-auto mb-12 max-w-xl">
      <h1 className="text-2xl font-semibold text-primary-container">{t('noAccessTitle')}</h1>
      <p className="mb-4 text-on-surface-variant">{t('noAccessText')}</p>
      <OrderLookup
        defaultNumber={known ? formatOrderNumber(known) : undefined}
        orderPage={known ?? undefined}
        answer={answer}
      />
    </div>
  );
}
