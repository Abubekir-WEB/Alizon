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
  const t = await getTranslations('BuyAgain');
  return (
    <section aria-labelledby="buy-again-title" className="mt-8">
      <h2 id="buy-again-title" className="mb-1 text-xl font-semibold text-primary-container">
        {t('title')}
      </h2>
      {phone && (
        // Always answers with a redirect: this page streams (see isPlainFormPost).
        <form action={forgetHistoryAction} className="mb-2 flex flex-wrap items-center gap-x-3 text-sm text-on-surface-variant">
          <input type="hidden" name="locale" value={locale} />
          <span>{t('historyFor', { phone: maskEthiopianMobile(phone) })}</span>
          <button type="submit" className={`${textLink} text-sm`}>
            {t('forget')}
          </button>
        </form>
      )}
      {products.length > 0 ? <ProductGrid products={products} /> : <p className="text-on-surface-variant">{t('none')}</p>}
    </section>
  );
}
