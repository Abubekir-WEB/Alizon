import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { AlertIcon, BasketIcon, ChevronRightIcon } from '@/components/ui/icons';
import { SizeText } from '@/components/ui/size-text';
import { outlineButton, primaryButton, stickyBar, textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { MAX_LINE_QUANTITY } from '@/lib/cart-cookie';
import { imageUrl } from '@/lib/image-url';
import { formatEtb } from '@/lib/money';
import type { CartView as Cart, PricedLine, RemovedProduct } from '@/server/cart';
import type { OrderCountdown } from '@/server/delivery-cache';
import { MAX_SAVED_LINES } from '@/lib/cart-cookie';
import type { ReorderNotice } from '@/server/buy-again';
import type { ProductCard } from '@/server/catalog';
import {
  BuyAgainSection,
  FreeDeliveryProgress,
  LineOptions,
  OrderCountdownText,
  ReorderNoticeBox,
  SavedSection,
} from './cart-options';
import { CartLineControls } from './cart-line-controls';
import { CartTotals, MinimumOrderNotice } from './cart-totals';
import { CartUndo } from './cart-undo';

/** The line the shopper removed last, shown with "Undo" where it was (0 = first). */
export type RemovedRow = RemovedProduct & { index: number };

// While a change is on its way to the server (a form in the cart has
// data-pending), the numbers that depend on it are dimmed: they are the
// server's, and its answer brings the new ones.
const dimWhilePending = 'transition-opacity duration-150 group-has-[form[data-pending]]/cart:opacity-60';
/** A row dims while its own change is on the way to the server. */
const dimLineWhilePending = 'transition-opacity duration-150 has-[form[data-pending]]:opacity-60';

/** The cart page's content (data-tour="cart-page"): lines, totals and the way to checkout. */
export function CartView({
  cart,
  removed,
  countdown,
  buyAgain = [],
  reorder = null,
}: {
  cart: Cart;
  removed: RemovedRow | null;
  countdown: OrderCountdown | null;
  /** Products bought before, not in the cart. */
  buyAgain?: ProductCard[];
  /** What "Order again" just did. */
  reorder?: ReorderNotice | null;
}) {
  const t = useTranslations('Cart');
  const locale = useLocale();
  const undo = removed && (
    <CartUndo
      productId={removed.productId}
      locale={locale}
      labels={{
        removed: t('removed', { name: removed.name }),
        undo: t('undo'),
        networkError: t('networkError'),
      }}
    />
  );

  if (cart.lines.length === 0) {
    return (
      <div data-tour="cart-page" className="group/cart mt-2 flex flex-col items-start gap-2">
        {reorder && <ReorderNoticeBox notice={reorder} />}
        {undo && <div className="mb-2 w-full rounded-md border border-outline-variant bg-surface p-3">{undo}</div>}
        <p className="text-lg">{t('empty')}</p>
        <p className="text-on-surface-variant">{t('emptyHint')}</p>
        <Link href="/" className={outlineButton}>
          {t('browse')}
        </Link>
        <div className="w-full">
          <SavedSection saved={cart.saved} />
          <BuyAgainSection products={buyAgain} />
        </div>
      </div>
    );
  }

  const canSave = cart.saved.length < MAX_SAVED_LINES;
  const rows: ReactNode[] = cart.lines.map((line) => (
    <CartLineItem key={line.productId} line={line} canSave={canSave} />
  ));
  if (removed && undo) {
    rows.splice(
      Math.min(removed.index, rows.length),
      0,
      <li key={`removed-${removed.productId}`} className={`py-3 ${dimLineWhilePending}`}>
        {undo}
      </li>,
    );
  }

  return (
    <div data-tour="cart-page" className="group/cart">
      {reorder && <ReorderNoticeBox notice={reorder} />}
      <p className={`mb-3 text-on-surface-variant ${dimWhilePending}`}>{t('itemCount', { count: cart.itemCount })}</p>
      <ul className="divide-y divide-outline-variant rounded-md border border-outline-variant bg-surface px-3">{rows}</ul>
      <section className="mt-6 rounded-md border border-outline-variant bg-surface p-3">
        <h2 className="mb-2 text-xl font-semibold text-primary-container">{t('summaryTitle')}</h2>
        <div className={dimWhilePending}>
          <CartTotals
            subtotalSantim={cart.subtotalSantim}
            deliveryFeeSantim={cart.deliveryFeeSantim}
            totalSantim={cart.totalSantim}
            delivery={cart.zone ? { areaName: cart.zone.name } : { fromSantim: cart.lowestFeeSantim, showNote: true }}
            freeDelivery={cart.freeDeliveryShortfallSantim === 0}
          />
          <MinimumOrderNotice cart={cart} />
          <FreeDeliveryProgress cart={cart} />
        </div>
        <OrderCountdownText countdown={countdown} />
        <Link href={{ pathname: '/lists/add', query: { cart: '1' } }} prefetch={false} className={`${textLink} mt-2`}>
          {t('saveAsList')}
        </Link>
      </section>
      <SavedSection saved={cart.saved} />
      <BuyAgainSection products={buyAgain} />
      {cart.canCheckout ? (
        <div className={`${stickyBar} flex items-center justify-between gap-3`}>
          <p className="flex flex-col">
            <span className="text-sm text-on-surface-variant">
              <span className="group-has-[form[data-pending]]/cart:hidden">
                {cart.zone ? t('total') : t('totalBeforeDelivery')}
              </span>
              <span className="hidden group-has-[form[data-pending]]/cart:inline">{t('updating')}</span>
            </span>
            <span className={`text-lg font-semibold whitespace-nowrap text-on-surface tabular-nums ${dimWhilePending}`}>
              {formatEtb(cart.totalSantim)}
            </span>
          </p>
          <Link href="/checkout" className={`${primaryButton} min-w-0 flex-1 text-center`}>
            {t('checkout')}
            <ChevronRightIcon className="size-5 shrink-0" />
          </Link>
        </div>
      ) : (
        <p className="mt-4 mb-8 flex items-start gap-2">
          <AlertIcon className="mt-0.5 size-5 shrink-0 text-error" />
          {t('nothingToBuy')}
        </p>
      )}
    </div>
  );
}

function CartLineItem({ line, canSave }: { line: PricedLine; canSave: boolean }) {
  const t = useTranslations('Cart');
  const locale = useLocale();
  const max = Math.min(line.stockQuantity ?? MAX_LINE_QUANTITY, MAX_LINE_QUANTITY);

  let notice: string | null = null;
  if (line.issue === 'unavailable') notice = t('issue.unavailable');
  else if (line.issue === 'out_of_stock') notice = t('issue.outOfStock');
  else if (line.issue === 'limited') notice = t('issue.limited', { count: line.quantity });
  // Few left (under 5), or the cart already has every pack left.
  else if (line.stockQuantity !== null && (line.stockQuantity < 5 || line.quantity >= line.stockQuantity)) {
    notice = t('issue.lastOnes', { count: line.stockQuantity });
  }

  return (
    <li className={`flex flex-col gap-2 py-3 ${dimLineWhilePending}`}>
      {/* The product link covers the picture, name and price (not the buttons); this row shows its focus ring. */}
      <div className="relative flex items-start gap-3 rounded-md has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-primary-container">
        {/* The product's card photo (the name follows), or a stand-in picture. */}
        <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-container-low text-on-surface-variant">
          {line.imageKey ? (
            // eslint-disable-next-line @next/next/no-img-element -- already a 320 px WebP file
            <img
              src={imageUrl(line.imageKey, 320)}
              width={56}
              height={56}
              alt=""
              loading="lazy"
              decoding="async"
              className="size-full object-contain"
            />
          ) : (
            <BasketIcon className="size-8" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-medium text-on-surface wrap-anywhere">
            {/* A product no longer sold has no page to open. Not prefetched: the cart's
                first view would otherwise download every line's product page and its
                script (DESIGN.md §8); "Go to checkout", the next step, still is. */}
            {line.issue === 'unavailable' ? (
              line.name
            ) : (
              <Link
                href={`/products/${line.slug}`}
                prefetch={false}
                className="underline-offset-4 after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:outline-none"
              >
                {line.name}
              </Link>
            )}
          </p>
          {/* One fact per line: next to the picture there is no room for both on narrow phones. */}
          <p className="text-sm text-on-surface-variant">
            <SizeText value={line.sizeValue} unit={line.sizeUnit} />
          </p>
          <p className="text-sm whitespace-nowrap text-on-surface-variant tabular-nums">
            {t('each', { price: formatEtb(line.unitPriceSantim) })}
          </p>
        </div>
        <p className="shrink-0 font-semibold whitespace-nowrap text-on-surface tabular-nums">
          {formatEtb(line.lineTotalSantim)}
        </p>
      </div>
      {notice && (
        <p className={`flex items-start gap-1.5 text-sm ${line.quantity === 0 ? 'font-semibold text-error' : ''}`}>
          <AlertIcon className={`mt-0.5 size-4 shrink-0 ${line.quantity === 0 ? '' : 'text-error'}`} />
          {notice}
        </p>
      )}
      <CartLineControls
        productId={line.productId}
        locale={locale}
        quantity={line.quantity}
        max={max}
        labels={{
          quantity: t('quantityOf', { name: line.name }),
          decrease: t('decrease', { name: line.name }),
          increase: t('increase', { name: line.name }),
          remove: t('remove'),
          removeName: t('removeName', { name: line.name }),
          networkError: t('networkError'),
        }}
      />
      <LineOptions line={line} canSave={canSave} />
    </li>
  );
}
