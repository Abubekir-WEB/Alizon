'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { cartCookieValue, parseCart, serializeCart } from '@/lib/cart-cookie';

/**
 * Keeps a page made from the cart (cart, checkout) in step with the cart
 * cookie. Back and forward show pages as they were: Next.js keeps the last
 * pages, and the browser has its own back/forward cache. So after "Add" on a
 * product page (which only changes the cookie), going back to the cart could
 * show the old cart. When the page is shown again and the cookie no longer
 * matches the cart it was made from (`cart`, as serializeCart writes it), the
 * page is fetched again from the server.
 */
export function CartSync({ cart }: { cart: string }) {
  const router = useRouter();
  const refreshedFor = useRef<string | null>(null);

  useEffect(() => {
    function check() {
      if (document.visibilityState === 'hidden') return;
      const current = serializeCart(parseCart(cartCookieValue(document.cookie)));
      // At most once per page version, so the page can never refresh in a loop.
      if (current === cart || refreshedFor.current === cart) return;
      refreshedFor.current = cart;
      router.refresh();
    }
    // Effects run again each time Next.js shows a kept page (React Activity).
    check();
    window.addEventListener('pageshow', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('pageshow', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [cart, router]);

  return null;
}
