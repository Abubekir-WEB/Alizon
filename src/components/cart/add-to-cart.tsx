'use client';

import NextLink from 'next/link';
import { type ChangeEvent, useEffect, useState, useSyncExternalStore } from 'react';
import type { AddToCartState } from '@/actions/add-to-cart';
import { addToCartAction } from '@/actions/cart';
import { useFormAction } from '@/components/forms/use-form-action';
import { AlertIcon } from '@/components/ui/control-icons/alert';
import { CheckIcon } from '@/components/ui/control-icons/check';
import { MinusIcon } from '@/components/ui/control-icons/minus';
import { PlusIcon } from '@/components/ui/control-icons/plus';
import { outlineButton, primaryButton, stepperButton, stickyBar, textLink } from '@/components/ui/styles';
import { CART_CHANGED_EVENT, MAX_LINE_QUANTITY } from '@/lib/cart-cookie';

// "Add" on product cards and "Add to cart" on the product page
// (data-tour="add-to-cart"). Without JavaScript the form posts to
// addToCartAction; with it, the same fields go to POST /api/cart, whose answer
// is a few hundred bytes instead of the whole page. Either way the server
// checks stock, saves the cart cookie and answers with a translated message.

const initialState: AddToCartState = { status: 'idle', message: '', answeredAt: 0 };
const IN_CART: AddToCartState['status'][] = ['added', 'updated', 'limited'];

async function addViaApi(_state: AddToCartState, formData: FormData): Promise<AddToCartState> {
  const response = await fetch('/api/cart', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      productId: formData.get('productId'),
      quantity: formData.get('quantity'),
      locale: formData.get('locale'),
    }),
  });
  if (!response.ok) throw new Error(`POST /api/cart answered ${response.status}`);
  return (await response.json()) as AddToCartState;
}

function useAddToCart(networkError: string) {
  const form = useFormAction(
    addToCartAction,
    initialState,
    (): AddToCartState => ({ status: 'failed', message: networkError, answeredAt: Date.now() }),
    addViaApi,
  );
  const { answeredAt } = form.state;
  useEffect(() => {
    // The action may have changed the cart cookie: the header's count reads it again.
    if (answeredAt > 0) window.dispatchEvent(new Event(CART_CHANGED_EVENT));
  }, [answeredAt]);
  return form;
}

/**
 * The server's answer, read out by screen readers. Always in the page (empty
 * at first): a live region must exist before its text changes to be announced.
 */
function Feedback({ state }: { state: AddToCartState }) {
  const ok = state.status === 'added' || state.status === 'updated';
  return (
    <p role="status" className="text-sm">
      {state.message && (
        <span className="flex items-start gap-1.5">
          {ok ? (
            <CheckIcon className="mt-0.5 size-4 shrink-0 text-primary" />
          ) : (
            <AlertIcon className="mt-0.5 size-4 shrink-0 text-error" />
          )}
          <span className={ok || state.status === 'limited' ? 'text-on-surface' : 'text-error'}>{state.message}</span>
        </span>
      )}
    </p>
  );
}

type CardLabels = { add: string; adding: string; addName: string; networkError: string };

/**
 * "Add" on a product card: one pack per tap. In the card's grid (subgrid, see
 * ProductGrid) the button and the message under it are two rows.
 */
export function AddToCartButton({ productId, locale, labels }: { productId: number; locale: string; labels: CardLabels }) {
  const { state, formAction, onSubmit, pending } = useAddToCart(labels.networkError);
  return (
    // relative z-10: above the card's stretched product link.
    <form
      action={formAction}
      onSubmit={onSubmit}
      className="relative z-10 mt-2 flex flex-col gap-1 with-subgrid:row-span-2 with-subgrid:grid with-subgrid:grid-rows-subgrid"
    >
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="locale" value={locale} />
      <button
        type="submit"
        data-tour="add-to-cart"
        aria-label={labels.addName}
        aria-disabled={pending || undefined}
        className={`${outlineButton} w-full`}
      >
        <PlusIcon className="size-5 shrink-0" />
        {pending ? labels.adding : labels.add}
      </button>
      <Feedback state={state} />
    </form>
  );
}

type BarLabels = {
  addToCart: string;
  adding: string;
  quantity: string;
  decrease: string;
  increase: string;
  viewCart: string;
  networkError: string;
};

const subscribeToNothing = () => () => {};

/** The product page's bottom bar: quantity stepper and "Add to cart". */
export function AddToCartBar({
  productId,
  locale,
  cartHref,
  labels,
}: {
  productId: number;
  locale: string;
  cartHref: string;
  labels: BarLabels;
}) {
  const { state, formAction, onSubmit, pending } = useAddToCart(labels.networkError);
  const [quantity, setQuantity] = useState('1');
  // − and + need JavaScript; until it has loaded they are shown disabled, and
  // the number can still be typed in.
  const hydrated = useSyncExternalStore(subscribeToNothing, () => true, () => false);
  const current = Number.parseInt(quantity, 10) || 1;
  const step = (by: number) => setQuantity(String(Math.min(MAX_LINE_QUANTITY, Math.max(1, current + by))));

  return (
    // noValidate: a wrong number gets the server's translated message, not the browser's.
    <form action={formAction} onSubmit={onSubmit} noValidate className={stickyBar}>
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="locale" value={locale} />
      <div className="flex flex-wrap items-center gap-x-3 has-[p:not(:empty)]:mb-2">
        <Feedback state={state} />
        {IN_CART.includes(state.status) && (
          <NextLink href={cartHref} className={textLink}>
            {labels.viewCart}
          </NextLink>
        )}
      </div>
      <div className="flex items-center gap-2">
        <div role="group" aria-label={labels.quantity} className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            aria-label={labels.decrease}
            disabled={!hydrated || current <= 1}
            onClick={() => step(-1)}
            className={stepperButton}
          >
            <MinusIcon className="size-5" />
          </button>
          <input
            name="quantity"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_LINE_QUANTITY}
            value={quantity}
            onChange={(event: ChangeEvent<HTMLInputElement>) => setQuantity(event.target.value.slice(0, 2))}
            onBlur={() => setQuantity(String(current))}
            aria-label={labels.quantity}
            className="h-12 w-14 rounded-md border border-outline bg-surface text-center font-semibold text-on-surface tabular-nums"
          />
          <button
            type="button"
            aria-label={labels.increase}
            disabled={!hydrated || current >= MAX_LINE_QUANTITY}
            onClick={() => step(1)}
            className={stepperButton}
          >
            <PlusIcon className="size-5" />
          </button>
        </div>
        <button
          type="submit"
          data-tour="add-to-cart"
          aria-disabled={pending || undefined}
          className={`${primaryButton} min-w-0 flex-1`}
        >
          {pending ? labels.adding : labels.addToCart}
        </button>
      </div>
    </form>
  );
}
