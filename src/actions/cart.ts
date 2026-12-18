'use server';

import { redirect } from '@/i18n/navigation';
import type { CartLine } from '@/lib/cart-cookie';
import {
  addToCart,
  type CartChangeResult,
  moveToCart,
  removeFromCart,
  removeSaved,
  restoreCartLine,
  type SavedChangeResult,
  saveForLater,
  setCartQuantity,
  setSubstitution,
} from '@/server/cart';
import { type AddToCartState, addToCartForShopper } from './add-to-cart';
import {
  formLocale,
  formText,
  isPlainFormPost,
  readCart,
  readRemovedLine,
  readSaved,
  writeCart,
  writeRemovedLine,
  writeSaved,
} from './request';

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
    set: formText(formData, 'set'),
    locale,
  });
  if (IN_CART.includes(state.status) && (await isPlainFormPost())) redirect({ href: '/cart', locale });
  return state;
}

/**
 * The − / + and Remove buttons of a cart line. Each − / + button sends the new
 * quantity itself (name="quantity"), so the form works without JavaScript;
 * the cart page then opens again (see isPlainFormPost).
 *
 * A removed line is remembered (product, quantity, place in the list), so the
 * cart page can offer "Undo" where the line was.
 */
export async function updateCartLineAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const context = { cart: await readCart(), locale };
  const productId = formText(formData, 'productId');
  const result =
    formText(formData, 'intent') === 'remove'
      ? await removeFromCart({ productId }, context)
      : await setCartQuantity({ productId, quantity: formText(formData, 'quantity') }, context);
  if (CHANGED.includes(result.status)) {
    await writeCart(result.cart);
    const removed = result.status === 'removed' ? removedLine(context.cart, result.cart) : null;
    if (removed) await writeRemovedLine(removed);
  }
  if (await isPlainFormPost()) redirect({ href: '/cart', locale });
}

/** The line that is in `before` but not in `after`, with its place in `before`. */
function removedLine(before: CartLine[], after: CartLine[]) {
  const index = before.findIndex((line) => !after.some((kept) => kept.productId === line.productId));
  return index === -1 ? null : { ...before[index], index };
}

/**
 * "Undo" after Remove: puts the remembered line back where it was. The form
 * names the product the page showed, so an Undo from an older page (another
 * tab, the back button) never brings back a different product.
 */
export async function undoRemoveAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const removed = await readRemovedLine();
  if (removed && String(removed.productId) === formText(formData, 'productId')) {
    const result = await restoreCartLine(removed, { cart: await readCart(), locale });
    // writeCart also forgets the removed line; when it can't come back, forget it here.
    if (CHANGED.includes(result.status)) await writeCart(result.cart);
    else await writeRemovedLine(null);
  }
  if (await isPlainFormPost()) redirect({ href: '/cart', locale });
}

/**
 * "If it runs out": the line's choice between a similar product and a refund
 * (the button sends the new choice, replace=1 or 0). Works without JavaScript.
 */
export async function setSubstitutionAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const result = await setSubstitution(
    { productId: formText(formData, 'productId'), replace: formText(formData, 'replace') },
    { cart: await readCart(), locale },
  );
  if (result.status === 'updated') await writeCart(result.cart);
  if (await isPlainFormPost()) redirect({ href: '/cart', locale });
}

const SAVED_CHANGES: SavedChangeResult['status'][] = ['saved', 'moved', 'removed'];

/** "Save for later", "Move to cart" and the saved line's "Remove" (intent = save / move / forget). */
export async function savedLineAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const context = { cart: await readCart(), saved: await readSaved(), locale };
  const input = { productId: formText(formData, 'productId') };
  const intent = formText(formData, 'intent');
  const result =
    intent === 'save'
      ? await saveForLater(input, context)
      : intent === 'move'
        ? await moveToCart(input, context)
        : await removeSaved(input, context);
  if (SAVED_CHANGES.includes(result.status)) {
    if (result.status !== 'removed') await writeCart(result.cart);
    await writeSaved(result.saved);
  }
  if (await isPlainFormPost()) redirect({ href: '/cart', locale });
}

/** "Add" in the cart page's Buy again list: a plain form, so the cart page shows the new line at once. */
export async function addFromCartPageAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const result = await addToCart({ productId: formText(formData, 'productId') }, { cart: await readCart(), locale });
  if (CHANGED.includes(result.status)) await writeCart(result.cart);
  if (await isPlainFormPost()) redirect({ href: '/cart', locale });
}
