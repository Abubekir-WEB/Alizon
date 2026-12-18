'use client';

import { unstable_rethrow } from 'next/navigation';
import { type FormEvent, useEffect, useId, useRef, useState, useTransition } from 'react';
import { undoRemoveAction } from '@/actions/cart';
import { UndoIcon } from '@/components/ui/control-icons/undo';
import { outlineButton } from '@/components/ui/styles';
import { CART_CHANGED_EVENT } from '@/lib/cart-cookie';
import { cancelFocusRequest, requestFocus, takeFocusRequest } from './cart-focus';

type Props = {
  productId: number;
  locale: string;
  labels: { removed: string; undo: string; networkError: string };
};

/**
 * The row left where a removed line was: "Tomatoes removed." and Undo. Without
 * JavaScript the form posts to undoRemoveAction and the cart page opens again;
 * with it, Undo is sent like − / +, and the server's answer (the cart page
 * rendered again) puts the line back in place.
 */
export function CartUndo({ productId, locale, labels }: Props) {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const textId = useId();

  // Right after Remove, focus moves here from the button that went away.
  useEffect(() => {
    if (takeFocusRequest(productId, 'undo')) buttonRef.current?.focus();
  }, [productId]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const formData = new FormData(event.currentTarget);
    startTransition(async () => {
      setFailed(false);
      requestFocus(productId, 'line');
      try {
        await undoRemoveAction(formData);
        window.dispatchEvent(new Event(CART_CHANGED_EVENT));
      } catch (error) {
        unstable_rethrow(error);
        cancelFocusRequest();
        startTransition(() => setFailed(true));
      }
    });
  }

  return (
    <form
      action={undoRemoveAction}
      onSubmit={onSubmit}
      data-pending={pending || undefined}
      aria-busy={pending || undefined}
      className="flex flex-wrap items-center gap-x-3 gap-y-2"
    >
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="locale" value={locale} />
      <p id={textId} className="min-w-0 flex-1 basis-40 text-on-surface wrap-anywhere">
        {labels.removed}
      </p>
      <button
        ref={buttonRef}
        type="submit"
        aria-describedby={textId}
        aria-disabled={pending || undefined}
        className={outlineButton}
      >
        <UndoIcon className="size-5 shrink-0" />
        {labels.undo}
      </button>
      {failed && (
        <p role="alert" className="w-full text-sm text-error">
          {labels.networkError}
        </p>
      )}
    </form>
  );
}
