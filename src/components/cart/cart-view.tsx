import { useLocale, useTranslations } from 'next-intl';
import { AlertIcon } from '@/components/ui/icons';
import { SizeText } from '@/components/ui/size-text';
import { outlineButton, primaryButton, stickyBar } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { MAX_LINE_QUANTITY } from '@/lib/cart-cookie';
import { formatEtb } from '@/lib/money';
import type { PricedCart, PricedLine } from '@/server/cart';
import { CartLineControls } from './cart-line-controls';
import { CartTotals } from './cart-totals';

/** The cart page's content (data-tour="cart-page"): lines, totals and the way to checkout. */
export function CartView({ cart }: { cart: PricedCart }) {
  const t = useTranslations('Cart');
  if (cart.lines.length === 0) {
    return (
      <div data-tour="cart-page" className="mt-2 flex flex-col items-start gap-2">
        <p className="text-lg">{t('empty')}</p>
        <p className="text-text-muted">{t('emptyHint')}</p>
        <Link href="/" className={outlineButton}>
          {t('browse')}
        </Link>
      </div>
    );
  }

  return (
    <div data-tour="cart-page">
      <p className="mb-3 text-text-muted">{t('itemCount', { count: cart.itemCount })}</p>
      <ul className="divide-y divide-border rounded-card border border-border bg-surface px-3">
        {cart.lines.map((line) => (
          <CartLineItem key={line.productId} line={line} />
        ))}
      </ul>
      <section className="mt-6 rounded-card border border-border bg-surface p-3">
        <h2 className="mb-2 text-xl font-semibold text-primary-dark">{t('summaryTitle')}</h2>
        <CartTotals
          subtotalSantim={cart.subtotalSantim}
          deliveryFeeSantim={cart.deliveryFeeSantim}
          totalSantim={cart.totalSantim}
        />
      </section>
      {cart.canCheckout ? (
        <div className={`${stickyBar} flex items-center justify-between gap-3`}>
          <p className="flex flex-col">
            <span className="text-sm text-text-muted">{t('total')}</span>
            <span className="text-lg font-semibold whitespace-nowrap text-text tabular-nums">
              {formatEtb(cart.totalSantim)}
            </span>
          </p>
          <Link href="/checkout" className={`${primaryButton} min-w-0 flex-1 text-center`}>
            {t('checkout')}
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

function CartLineItem({ line }: { line: PricedLine }) {
  const t = useTranslations('Cart');
  const locale = useLocale();
  const max = Math.min(line.stockQuantity ?? MAX_LINE_QUANTITY, MAX_LINE_QUANTITY);

  let notice: string | null = null;
  if (line.issue === 'unavailable') notice = t('issue.unavailable');
  else if (line.issue === 'out_of_stock') notice = t('issue.outOfStock');
  else if (line.issue === 'limited') notice = t('issue.limited', { count: line.quantity });
  else if (line.stockQuantity !== null && line.quantity >= line.stockQuantity) {
    notice = t('issue.lastOnes', { count: line.stockQuantity });
  }

  return (
    // Dimmed while its change is on the way to the server.
    <li className="flex flex-col gap-2 py-3 transition-opacity duration-150 has-[form[data-pending]]:opacity-60">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium text-text wrap-anywhere">{line.name}</p>
          <p className="text-sm text-text-muted">
            <SizeText value={line.sizeValue} unit={line.sizeUnit} />
            {' · '}
            <span className="whitespace-nowrap tabular-nums">
              {t('each', { price: formatEtb(line.unitPriceSantim) })}
            </span>
          </p>
        </div>
        <p className="shrink-0 font-semibold whitespace-nowrap text-text tabular-nums">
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
    </li>
  );
}
