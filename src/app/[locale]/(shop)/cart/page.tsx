import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import {
  readCart,
  readDeliveryZone,
  readHistory,
  readOrderAccess,
  readRemovedLine,
  readReorderSummary,
  readSaved,
} from '@/actions/request';
import { CartSync } from '@/components/cart/cart-sync';
import { CartView, type RemovedRow } from '@/components/cart/cart-view';
import { LoadError } from '@/components/shop/load-error';
import { PageMain } from '@/components/shop/page-main';
import { ShopBanner } from '@/components/shop/shop-banner';
import { ShopHeader } from '@/components/shop/shop-header';
import { CartSkeleton } from '@/components/shop/skeletons';
import { serializeCart } from '@/lib/cart-cookie';
import { describeReorder, getBuyAgain } from '@/server/buy-again';
import { getCart } from '@/server/cart';
import { getOrderCountdown } from '@/server/delivery-cache';
import { logError } from '@/server/log-error';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Cart');
  return { title: t('title'), robots: { index: false } };
}

/**
 * The cart. The header and title are static; the lines come from this
 * shopper's cart cookie, priced from the database on every request.
 */
export default async function CartPage() {
  const t = await getTranslations('Cart');
  return (
    <>
      <ShopHeader path="/cart" prefetchHome={false} />
      <PageMain className="mx-auto max-w-5xl px-4 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('title')}</h1>
        <ShopBanner placement="cart" className="my-4" />
        <Suspense fallback={<CartSkeleton />}>
          <CartContent />
        </Suspense>
      </PageMain>
    </>
  );
}

async function CartContent() {
  // Per request, never in a prerender or a link's prefetch: the header links
  // here from every page, and the database driver's connection setup uses
  // random bytes, which Next.js refuses while prerendering.
  await connection();
  const locale = await getLocale();
  const [cart, saved, removedLine, zoneId, orderAccess, history, reorderSummary] = await Promise.all([
    readCart(),
    readSaved(),
    readRemovedLine(),
    readDeliveryZone(),
    readOrderAccess(),
    readHistory(),
    readReorderSummary(),
  ]);
  // Needs only the area cookie: looked up while the cart is priced (it never throws).
  const countdown = getOrderCountdown(zoneId, locale);
  const inCart = [...cart, ...saved].map((line) => line.productId);
  let priced: Awaited<ReturnType<typeof getCart>>;
  let buyAgain: Awaited<ReturnType<typeof getBuyAgain>>;
  let reorder: Awaited<ReturnType<typeof describeReorder>> | null;
  try {
    // Priced for the delivery area chosen at checkout before, if any.
    [priced, buyAgain, reorder] = await Promise.all([
      getCart({ removedProductId: removedLine?.productId }, { cart, saved, locale, zoneId }),
      getBuyAgain({ exclude: inCart }, { orderAccess, history, locale }),
      reorderSummary ? describeReorder(reorderSummary, locale) : null,
    ]);
  } catch (error) {
    unstable_rethrow(error);
    logError('cart page', error);
    return <LoadError />;
  }
  // "Undo" only for a line that can be put back (getCart checks it).
  const removed: RemovedRow | null =
    priced.removed && removedLine ? { ...priced.removed, index: removedLine.index } : null;
  return (
    <>
      <CartSync cart={serializeCart(cart)} />
      <CartView cart={priced} removed={removed} countdown={await countdown} buyAgain={buyAgain} reorder={reorder} />
    </>
  );
}
