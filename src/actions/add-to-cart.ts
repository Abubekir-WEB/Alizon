import 'server-only';
import { unstable_rethrow } from 'next/navigation';
import type { Locale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { MAX_CART_LINES, MAX_LINE_QUANTITY } from '@/lib/cart-cookie';
import { addToCart, type CartChangeResult, setCartQuantity } from '@/server/cart';
import { logError } from '@/server/log-error';
import { readCart, writeCart } from './request';

// "Add" for one shopper: reads the cart cookie, runs addToCart() from
// src/server/cart.ts (or setCartQuantity() when `set` is given: a product card's
// − button, where 0 removes the product), saves the cookie and answers with a
// translated message.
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
  /** The new quantity instead of adding (a card's − button); absent or '' adds. */
  set?: unknown;
  locale: Locale;
}): Promise<AddToCartState> {
  const { locale } = input;
  const t = await getTranslations({ locale, namespace: 'CartFeedback' });
  const quantity = input.quantity === '' || input.quantity === null ? undefined : input.quantity;

  let result: CartChangeResult;
  try {
    const context = { cart: await readCart(), locale };
    result =
      input.set === undefined || input.set === null || input.set === ''
        ? await addToCart({ productId: input.productId, quantity }, context)
        : await setCartQuantity({ productId: input.productId, quantity: input.set }, context);
    if (result.status !== 'unavailable' && result.status !== 'out_of_stock' && result.status !== 'cart_full' && result.status !== 'invalid') {
      await writeCart(result.cart);
    }
  } catch (error) {
    unstable_rethrow(error);
    logError('addToCart', error);
    return { status: 'failed', message: t('failed'), answeredAt: Date.now() };
  }

  return { status: result.status, message: cartChangeMessage(t, result), answeredAt: Date.now() };
}

/** The shopper's feedback after a cart change (also said by the voice assistant). */
export function cartChangeMessage(
  t: Awaited<ReturnType<typeof getTranslations<'CartFeedback'>>>,
  result: CartChangeResult,
): string {
  switch (result.status) {
    case 'added':
    case 'updated':
    case 'removed':
      return t('inCart', { count: result.quantity });
    case 'limited':
      return result.limit?.reason === 'stock'
        ? t('onlyLeft', { count: result.quantity })
        : t('maxPerProduct', { count: result.quantity });
    case 'out_of_stock':
      return t('outOfStock');
    case 'unavailable':
      return t('unavailable');
    case 'cart_full':
      return t('cartFull', { count: MAX_CART_LINES });
    case 'invalid':
      return t('invalid', { max: MAX_LINE_QUANTITY });
  }
}
