'use client';

import { type ReactNode, useSyncExternalStore } from 'react';
import { readCount, subscribeToCart } from './cart-count';

/**
 * Stitch's cart bar on the home page, below 1024 px: the number of packs and the
 * way to checkout (`children`, rendered on the server), stuck to the bottom of
 * the screen while the cart has something in it. No total (owner's choice): the
 * cart page shows the prices. Read from the cart cookie, like the header's count;
 * without JavaScript it stays hidden and the header's cart button does the job.
 */
export function CartBar({ countTemplate, children }: { countTemplate: string; children: ReactNode }) {
  const count = useSyncExternalStore(subscribeToCart, readCount, () => 0);
  if (count === 0) return null;
  return (
    <div className="sticky bottom-0 z-40 flex items-center justify-between gap-gutter-md border-t border-outline-variant bg-surface-container-lowest px-page-margin pb-[max(var(--spacing-gutter-md),env(safe-area-inset-bottom))] pt-gutter-md shadow-sm lg:hidden">
      <p className="font-label text-label-md text-on-surface-variant tabular-nums">{countTemplate.replace('{count}', String(count))}</p>
      {children}
    </div>
  );
}
