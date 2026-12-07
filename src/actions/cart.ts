'use server';

import { redirect } from '@/i18n/navigation';
import { type CartChangeResult, removeFromCart, setCartQuantity } from '@/server/cart';
import { type AddToCartState, addToCartForShopper } from './add-to-cart';
import { formLocale, formText, isPlainFormPost, readCart, writeCart } from './request';

// Cart Server Actions: thin wrappers around src/server/cart.ts that read and
// write the cart cookie. Writing the cookie makes Next.js send the current page
// again in the same response, so the cart page's totals update at once.

const CHANGED: CartChangeResult['status'][] = ['added', 'updated', 'removed', 'limited'];
const IN_CART: AddToCartState['status'][] = ['added', 'updated', 'limited'];

/**
 * "Add" on product cards and "Add to cart" on the product page, when the form
 * is posted without JavaScript. With JavaScript the same work goes through
 * POST /api/cart, which answers in a few hundred bytes instead of sending the
 * whole page again.
 *
 * Once the product is in the cart, the cart page opens and shows it (see
 * isPlainFormPost). Any other answer is shown next to the button.
 */
export async function addToCartAction(_previous: AddToCartState, formData: FormData): Promise<AddToCartState> {
  const locale = formLocale(formData);
  const state = await addToCartForShopper({
    productId: formText(formData, 'productId'),
    quantity: formText(formData, 'quantity'),
    locale,
  });
  if (IN_CART.includes(state.status) && (await isPlainFormPost())) redirect({ href: '/cart', locale });
  return state;
}

/**
 * The − / + and Remove buttons of a cart line. Each − / + button sends the new
 * quantity itself (name="quantity"), so the form works without JavaScript;
 * the cart page then opens again (see isPlainFormPost).
 */
export async function updateCartLineAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const context = { cart: await readCart(), locale };
  const productId = formText(formData, 'productId');
  const result =
    formText(formData, 'intent') === 'remove'
      ? await removeFromCart({ productId }, context)
      : await setCartQuantity({ productId, quantity: formText(formData, 'quantity') }, context);
  if (CHANGED.includes(result.status)) await writeCart(result.cart);
  if (await isPlainFormPost()) redirect({ href: '/cart', locale });
}
