import { getTranslations } from 'next-intl/server';
import { OrderLookup } from '@/components/orders/order-lookup';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';
import { AlertIcon } from '@/components/ui/icons';

export const LINK_PROBLEMS = ['invalid', 'limited', 'failed'] as const;
export type LinkProblem = (typeof LINK_PROBLEMS)[number];

/**
 * The lookup page, and with `link` the same page saying why a tracking link
 * (/t/…) brought the customer here (orders/link/[reason]). Static, never
 * streamed: a form posted before the JavaScript loads gets its answer in place.
 */
export async function OrderLookupView({ link }: { link?: LinkProblem }) {
  const t = await getTranslations('OrderLookup');
  const tLink = await getTranslations('TrackLink');
  return (
    <>
      {/* No delivery line: it streams, and a plain form post to a streaming page shows a blank screen. */}
      <ShopHeader path="/orders" deliveryLine={false} />
      <PageMain className="mx-auto max-w-xl px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('title')}</h1>
        {link && (
          <p role="status" className="my-3 flex items-start gap-2 rounded-md bg-accent p-3 text-on-surface">
            <AlertIcon className="mt-0.5 size-5 shrink-0" />
            <span>{tLink(link)}</span>
          </p>
        )}
        <p className="mb-4 text-on-surface-variant">{t('intro')}</p>
        <OrderLookup />
      </PageMain>
    </>
  );
}
