import 'server-only';
import { unstable_rethrow } from 'next/navigation';
import type { Locale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { MAX_CART_LINES, MAX_LINE_QUANTITY } from '@/lib/cart-cookie';
import { addToCart, type CartChangeResult } from '@/server/cart';
import { logError } from '@/server/log-error';
import { readCart, writeCart } from './request';

// "Add" for one shopper: reads the cart cookie, runs addToCart() from
// src/server/cart.ts, saves the cookie and answers with a translated message.
// Shared by the Server Action (forms without JavaScript) and the route handler
// /api/cart (with JavaScript: a small answer, no page sent again).

export type AddToCartState = {
  status: 'idle' | CartChangeResult['status'] | 'failed';
  /** Translated feedback next to the button ('' before the first tap). */
  message: string;
  /** Changes with every answer, so the page can react to each one. */
  answeredAt: number;
};

export async function addToCartForShopper(input: {
  productId: unknown;
  quantity: unknown;
  locale: Locale;
}): Promise<AddToCartState> {
  const { locale } = input;
  const t = await getTranslations({ locale, namespace: 'CartFeedback' });
  const quantity = input.quantity === '' || input.quantity === null ? undefined : input.quantity;

  let result: CartChangeResult;
  try {
    result = await addToCart({ productId: input.productId, quantity }, { cart: await readCart(), locale });
    if (result.status === 'added' || result.status === 'updated' || result.status === 'limited') {
      await writeCart(result.cart);
    }
  } catch (error) {
    unstable_rethrow(error);
    logError('addToCart', error);
    return { status: 'failed', message: t('failed'), answeredAt: Date.now() };
  }

  let message = t('failed');
  switch (result.status) {
    case 'added':
    case 'updated':
      message = t('inCart', { count: result.quantity });
      break;
    case 'limited':
      message =
        result.limit?.reason === 'stock'
          ? t('onlyLeft', { count: result.quantity })
          : t('maxPerProduct', { count: result.quantity });
      break;
    case 'out_of_stock':
      message = t('outOfStock');
      break;
    case 'unavailable':
      message = t('unavailable');
      break;
    case 'cart_full':
      message = t('cartFull', { count: MAX_CART_LINES });
      break;
    case 'invalid':
      message = t('invalid', { max: MAX_LINE_QUANTITY });
      break;
  }
  return { status: result.status, message, answeredAt: Date.now() };
}
