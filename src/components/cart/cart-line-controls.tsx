'use client';

import { unstable_rethrow } from 'next/navigation';
import { type FormEvent, useEffect, useOptimistic, useRef, useState, useTransition } from 'react';
import { updateCartLineAction } from '@/actions/cart';
import { MinusIcon } from '@/components/ui/control-icons/minus';
import { PlusIcon } from '@/components/ui/control-icons/plus';
import { TrashIcon } from '@/components/ui/control-icons/trash';
import { stepperButton } from '@/components/ui/styles';
import { CART_CHANGED_EVENT } from '@/lib/cart-cookie';
import { cancelFocusRequest, requestFocus, takeFocusRequest } from './cart-focus';

/** Quick taps on − / + are sent as one request for the final quantity. */
const WAIT_FOR_MORE_TAPS_MS = 400;

type Labels = {
  quantity: string;
  decrease: string;
  increase: string;
  remove: string;
  removeName: string;
  networkError: string;
};

type Props = {
  productId: number;
  locale: string;
  /** Packs of this product that can be bought now; 0 offers only "Remove". */
  quantity: number;
  /** The most this line can hold: the stock left or the limit per product. */
  max: number;
  labels: Labels;
};

/**
 * − / + and Remove for one cart line. Without JavaScript every button posts
 * the form (− and + carry the new quantity). With JavaScript the new quantity
 * shows at once and is sent after a short pause; the server's answer (the cart
 * page rendered again) then replaces it, so the totals update too.
 */
export function CartLineControls({ productId, locale, quantity, max, labels }: Props) {
  const [shown, setShown] = useOptimistic(quantity);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const latestTap = useRef(0);
  const removeRef = useRef<HTMLButtonElement>(null);

  // After Undo, focus comes back to this line's Remove button.
  useEffect(() => {
    if (takeFocusRequest(productId, 'line')) removeRef.current?.focus();
  }, [productId]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const button = (event.nativeEvent as SubmitEvent).submitter;
    if (!(button instanceof HTMLButtonElement)) return;
    const remove = button.name === 'intent';
    const next = Number(button.value);
    const tap = ++latestTap.current;

    startTransition(async () => {
      setFailed(false);
      if (!remove) {
        setShown(next);
        await new Promise((resolve) => setTimeout(resolve, WAIT_FOR_MORE_TAPS_MS));
        if (tap !== latestTap.current) return; // a later tap sends its own quantity
      }
      const formData = new FormData();
      formData.set('productId', String(productId));
      formData.set('locale', locale);
      if (remove) {
        formData.set('intent', 'remove');
        requestFocus(productId, 'undo'); // the line becomes an "Undo" row
      } else {
        formData.set('quantity', String(next));
      }
      try {
        await updateCartLineAction(formData);
        window.dispatchEvent(new Event(CART_CHANGED_EVENT));
      } catch (error) {
        unstable_rethrow(error);
        if (remove) cancelFocusRequest();
        startTransition(() => setFailed(true));
      }
    });
  }

  return (
    <form
      action={updateCartLineAction}
      onSubmit={onSubmit}
      data-pending={pending || undefined}
      aria-busy={pending || undefined}
      className="flex flex-wrap items-center gap-x-2 gap-y-1"
    >
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="locale" value={locale} />
      {quantity > 0 && (
        <div className="flex items-center gap-1">
          <button
            type="submit"
            name="quantity"
            value={shown - 1}
            aria-label={labels.decrease}
            disabled={shown <= 1}
            className={stepperButton}
          >
            <MinusIcon className="size-5" />
          </button>
          <span aria-live="polite" className="min-w-10 text-center text-lg font-semibold text-on-surface tabular-nums">
            <span className="sr-only">{labels.quantity} </span>
            {shown}
          </span>
          <button
            type="submit"
            name="quantity"
            value={shown + 1}
            aria-label={labels.increase}
            disabled={shown >= max}
            className={stepperButton}
          >
            <PlusIcon className="size-5" />
          </button>
        </div>
      )}
      <button
        ref={removeRef}
        type="submit"
        name="intent"
        value="remove"
        aria-label={labels.removeName}
        className="ml-auto inline-flex min-h-12 items-center gap-1.5 rounded-md px-2 text-primary underline-offset-4 hover:underline active:text-primary-container"
      >
        <TrashIcon className="size-5 shrink-0" />
        {labels.remove}
      </button>
      {failed && (
        <p role="alert" className="w-full text-sm text-error">
          {labels.networkError}
        </p>
      )}
    </form>
  );
}
