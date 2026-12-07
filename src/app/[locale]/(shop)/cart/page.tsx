import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { readCart } from '@/actions/request';
import { CartSync } from '@/components/cart/cart-sync';
import { CartView } from '@/components/cart/cart-view';
import { LoadError } from '@/components/shop/load-error';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';
import { CartSkeleton } from '@/components/shop/skeletons';
import { serializeCart } from '@/lib/cart-cookie';
import { getCart, type PricedCart } from '@/server/cart';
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
      <ShopHeader path="/cart" />
      <PageMain className="mx-auto max-w-5xl px-4 pt-4">
        <h1 className="text-2xl font-semibold text-primary-dark">{t('title')}</h1>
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
  const cart = await readCart();
  let priced: PricedCart;
  try {
    priced = await getCart({}, { cart, locale });
  } catch (error) {
    unstable_rethrow(error);
    logError('cart page', error);
    return <LoadError />;
  }
  return (
    <>
      <CartSync cart={serializeCart(cart)} />
      <CartView cart={priced} />
    </>
  );
}
