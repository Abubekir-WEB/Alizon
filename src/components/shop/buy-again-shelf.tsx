import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { getLocale, getTranslations } from 'next-intl/server';
import { forgetHistoryAction } from '@/actions/orders';
import { readHistory, readOrderAccess } from '@/actions/request';
import { textLink } from '@/components/ui/styles';
import { maskEthiopianMobile } from '@/lib/phone';
import { getBuyAgain } from '@/server/buy-again';
import { logError } from '@/server/log-error';
import { historyPhone } from '@/server/order-access';
import { ProductGrid } from './product-card';
import { SectionHeading } from './section-heading';

/**
 * The home page's "Buy again": products from this browser's orders (and a
 * phone proved with "Show my past orders"). Reads cookies, so it renders per
 * request inside <Suspense>; nothing for a new shopper.
 */
export async function BuyAgainShelf() {
  await connection();
  const [locale, orderAccess, history] = await Promise.all([getLocale(), readOrderAccess(), readHistory()]);
  const phone = historyPhone(history);
  let products: Awaited<ReturnType<typeof getBuyAgain>>;
  try {
    products = await getBuyAgain({}, { orderAccess, history, locale });
  } catch (error) {
    unstable_rethrow(error);
    logError('buy again shelf', error);
    return null;
  }
  if (products.length === 0 && !phone) return null;
  const [t, browse] = await Promise.all([getTranslations('BuyAgain'), getTranslations('Browse')]);
  return (
    <section aria-labelledby="buy-again-title" className="flex flex-col gap-gutter-md">
      {/* No prefetch: the order lookup's script would come with the home page (DESIGN.md §8). */}
      <SectionHeading id="buy-again-title" title={t('title')} seeAll={{ href: '/orders', label: browse('seeAll'), prefetch: false }} />
      {phone && (
        // Always answers with a redirect: this page streams (see isPlainFormPost).
        <form action={forgetHistoryAction} className="-mt-gutter-sm flex flex-wrap items-center gap-x-gutter-md font-body text-body-sm text-on-surface-variant">
          <input type="hidden" name="locale" value={locale} />
          <span>{t('historyFor', { phone: maskEthiopianMobile(phone) })}</span>
          <button type="submit" className={`${textLink} text-sm`}>
            {t('forget')}
          </button>
        </form>
      )}
      {products.length > 0 ? (
        <ProductGrid products={products} shelf />
      ) : (
        <p className="font-body text-body-md text-on-surface-variant">{t('none')}</p>
      )}
    </section>
  );
}
