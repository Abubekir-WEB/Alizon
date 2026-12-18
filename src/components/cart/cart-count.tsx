'use client';

import { useSyncExternalStore } from 'react';
import { CART_CHANGED_EVENT, cartCookieValue, cartItemCount, parseCart } from '@/lib/cart-cookie';

/**
 * The number of packs in the cart, on the header's cart button. Read from the
 * cart cookie in the browser, so shop pages stay static HTML; it appears once
 * JavaScript has loaded and updates after every cart change (CART_CHANGED_EVENT),
 * when the tab becomes visible again and when a page comes back from the
 * browser's back/forward cache.
 */
export function CartCount({ srTemplate }: { srTemplate: string }) {
  const count = useSyncExternalStore(subscribeToCart, readCount, () => 0);
  if (count === 0) return null;
  return (
    <>
      <span
        aria-hidden="true"
        className="absolute -right-2.5 -top-1.5 min-w-5 rounded-full bg-accent px-1 text-center text-xs leading-5 font-semibold text-on-surface tabular-nums"
      >
        {count > 99 ? '99+' : count}
      </span>
      <span className="sr-only">{srTemplate.replace('{count}', String(count))}</span>
    </>
  );
}

function readCount(): number {
  return cartItemCount(parseCart(cartCookieValue(document.cookie)));
}

/** Calls `onChange` whenever the cart cookie may have changed. */
export function subscribeToCart(onChange: () => void): () => void {
  window.addEventListener(CART_CHANGED_EVENT, onChange);
  window.addEventListener('pageshow', onChange);
  document.addEventListener('visibilitychange', onChange);
  return () => {
    window.removeEventListener(CART_CHANGED_EVENT, onChange);
    window.removeEventListener('pageshow', onChange);
    document.removeEventListener('visibilitychange', onChange);
  };
}
