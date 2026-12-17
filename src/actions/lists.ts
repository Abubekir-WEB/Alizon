'use server';

import { redirect } from '@/i18n/navigation';
import {
  addToList,
  createList,
  deleteList,
  type ListChangeResult,
  type ListSource,
  listToCart,
  renameList,
  setListItem,
} from '@/server/lists';
import {
  formLocale,
  formText,
  readCart,
  readHistory,
  readOrderAccess,
  writeCart,
  writeReorderSummary,
} from './request';

// Saved lists: thin wrappers around src/server/lists.ts. The list pages
// stream, so every action answers with a redirect (see isPlainFormPost), with
// codes in the address, never what was typed.

/** The product source sent by the "Add to a list" page (hidden fields), or none. */
function sourceOf(formData: FormData): ListSource | undefined {
  const source = formText(formData, 'source');
  if (source === 'product') return { source, productId: formText(formData, 'productId') };
  if (source === 'cart') return { source };
  if (source === 'order') return { source, number: formText(formData, 'number') };
  return undefined;
}

/** The "Add to a list" page again, for the same source, with an error code. */
function addPageQuery(source: ListSource | undefined): Record<string, string> {
  if (source?.source === 'product') return { product: String(source.productId) };
  if (source?.source === 'cart') return { cart: '1' };
  if (source?.source === 'order') return { order: String(source.number) };
  return {};
}

async function context() {
  const [history, cart, orderAccess] = await Promise.all([readHistory(), readCart(), readOrderAccess()]);
  return { history, cart, orderAccess };
}

function answer(result: ListChangeResult, locale: ReturnType<typeof formLocale>, done: string, back: { pathname: string; query?: Record<string, string> }): never {
  if (result.status === 'done') redirect({ href: { pathname: `/lists/${result.id}`, query: { done } }, locale });
  if (result.status === 'no_owner') redirect({ href: '/lists', locale });
  return redirect({ href: { pathname: back.pathname, query: { ...back.query, error: result.status } }, locale });
}

/** "Create list", on the lists page or the "Add to a list" page (then with the products to add). */
export async function createListAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const source = sourceOf(formData);
  const result = await createList({ name: formText(formData, 'name'), ...source }, { ...(await context()), locale });
  answer(result, locale, 'created', source ? { pathname: '/lists/add', query: addPageQuery(source) } : { pathname: '/lists' });
}

/** One of the owner's lists, chosen on the "Add to a list" page. */
export async function addToListAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const source = sourceOf(formData) ?? { source: 'cart' as const };
  const result = await addToList({ id: formText(formData, 'id'), ...source }, { ...(await context()), locale });
  answer(result, locale, 'added', { pathname: '/lists/add', query: addPageQuery(source) });
}

export async function renameListAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await renameList({ id, name: formText(formData, 'name') }, { history: await readHistory(), locale });
  answer(result, locale, 'renamed', { pathname: `/lists/${encodeURIComponent(id.slice(0, 40))}` });
}

/** Asked for on the list page first ("Delete this list?"), so a tap by mistake deletes nothing. */
export async function deleteListAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await deleteList({ id }, { history: await readHistory(), locale });
  if (result.status === 'done') redirect({ href: { pathname: '/lists', query: { done: 'deleted' } }, locale });
  answer(result, locale, 'deleted', { pathname: `/lists/${encodeURIComponent(id.slice(0, 40))}` });
}

/** − / + and Remove on a list's product (each button sends its own quantity). */
export async function setListItemAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await setListItem(
    { id, productId: formText(formData, 'productId'), quantity: formText(formData, 'quantity') },
    { history: await readHistory(), locale },
  );
  answer(result, locale, 'updated', { pathname: `/lists/${encodeURIComponent(id.slice(0, 40))}` });
}

/** "Add all to cart": the cart page then says what went in (as after "Order again"). */
export async function listToCartAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await listToCart({ id }, { history: await readHistory(), cart: await readCart(), locale });
  if (result.status === 'not_found') redirect({ href: '/lists', locale });
  await writeCart(result.cart);
  await writeReorderSummary(result.summary);
  redirect({ href: '/cart', locale });
}
