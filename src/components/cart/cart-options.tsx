import { useLocale, useTranslations } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { savedLineAction, setSubstitutionAction } from '@/actions/cart';
import { AlertIcon, CheckIcon } from '@/components/ui/icons';
import { SizeText } from '@/components/ui/size-text';
import { outlineButton, textLink } from '@/components/ui/styles';
import { deliveryTimeText } from '@/i18n/delivery-text';
import { Link } from '@/i18n/navigation';
import { formatEtb, formatEtbInText } from '@/lib/money';
import type { PricedCart, PricedLine, SavedLine } from '@/server/cart';
import type { OrderCountdown } from '@/server/delivery-cache';

// The cart's extras (Milestone 8.6): "if it runs out", "Save for later", free
// delivery and the countdown. Server-rendered plain forms and text: no client
// JavaScript (the cart page is at the script budget, DESIGN.md §8).

/** "If it runs out, replace it" (a toggle; off = refund) and "Save for later", under a cart line. */
export function LineOptions({ line, canSave }: { line: PricedLine; canSave: boolean }) {
  const t = useTranslations('Cart');
  const locale = useLocale();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4">
      {/* A line that can't be bought now has nothing to replace. */}
      {line.quantity > 0 && (
        <form action={setSubstitutionAction}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="productId" value={line.productId} />
          <button
            type="submit"
            name="replace"
            value={line.replace ? '0' : '1'}
            aria-pressed={line.replace}
            aria-label={t('replaceIfOutName', { name: line.name })}
            className="inline-flex min-h-12 items-center gap-2 text-left text-sm underline-offset-4 hover:underline"
          >
            <span
              aria-hidden="true"
              className="flex size-6 shrink-0 items-center justify-center rounded-sm border-2 border-primary text-primary"
            >
              {line.replace && <CheckIcon className="size-4" />}
            </span>
            {t('replaceIfOut')}
          </button>
        </form>
      )}
      {canSave && (
        <form action={savedLineAction}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="productId" value={line.productId} />
          <button
            type="submit"
            name="intent"
            value="save"
            aria-label={t('saveForLaterName', { name: line.name })}
            className={`${textLink} text-sm`}
          >
            {t('saveForLater')}
          </button>
        </form>
      )}
    </div>
  );
}

/** The lines saved for later, with today's price, "Move to cart" and "Remove". */
export function SavedSection({ saved }: { saved: SavedLine[] }) {
  const t = useTranslations('Cart');
  const locale = useLocale();
  if (saved.length === 0) return null;
  return (
    <section aria-labelledby="saved-title" className="mt-6">
      <h2 id="saved-title" className="text-xl font-semibold text-primary-dark">
        {t('savedTitle')}
      </h2>
      <p className="mb-2 text-sm text-text-muted">{t('savedHint')}</p>
      <ul className="divide-y divide-border rounded-card border border-border bg-surface px-3">
        {saved.map((line) => (
          <li key={line.productId} className="flex flex-col gap-1 py-3">
            <p className="font-medium wrap-anywhere">
              {line.issue === 'unavailable' ? (
                line.name
              ) : (
                <Link
                  href={`/products/${line.slug}`}
                  prefetch={false}
                  className="inline-flex min-h-12 items-center underline-offset-4 hover:underline"
                >
                  {line.name}
                </Link>
              )}
            </p>
            <p className="text-sm text-text-muted">
              <SizeText value={line.sizeValue} unit={line.sizeUnit} /> ·{' '}
              <span className="whitespace-nowrap tabular-nums">
                {t('each', { price: formatEtb(line.unitPriceSantim) })}
              </span>{' '}
              · {t('itemCount', { count: line.quantity })}
            </p>
            {line.issue && (
              <p className="flex items-start gap-1.5 text-sm">
                <AlertIcon className="mt-0.5 size-4 shrink-0 text-error" />
                {line.issue === 'unavailable' ? t('issue.unavailable') : t('issue.outOfStock')}
              </p>
            )}
            <form action={savedLineAction} className="flex flex-wrap items-center gap-x-4">
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="productId" value={line.productId} />
              {!line.issue && (
                <button
                  type="submit"
                  name="intent"
                  value="move"
                  aria-label={t('moveToCartName', { name: line.name })}
                  className={outlineButton}
                >
                  {t('moveToCart')}
                </button>
              )}
              <button
                type="submit"
                name="intent"
                value="forget"
                aria-label={t('removeName', { name: line.name })}
                className={`${textLink} text-sm`}
              >
                {t('remove')}
              </button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** A bar for how far the items are toward an amount, read out with its text (`labelId`). */
export function ProgressBar({ value, max, labelId }: { value: number; max: number; labelId: string }) {
  const percent = max > 0 ? Math.min(100, Math.floor((value * 100) / max)) : 100;
  return (
    <div
      role="progressbar"
      aria-labelledby={labelId}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="mt-1 h-2 w-full overflow-hidden rounded-full bg-border"
    >
      <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
    </div>
  );
}

/** "Add ETB 120.00 more for free delivery" with a bar, or "Your delivery is free". Only for an area with free delivery. */
export function FreeDeliveryProgress({
  cart,
}: {
  cart: Pick<PricedCart, 'zone' | 'subtotalSantim' | 'freeDeliveryShortfallSantim'>;
}) {
  const t = useTranslations('Cart');
  const over = cart.zone?.freeDeliveryOverSantim;
  if (over == null || cart.freeDeliveryShortfallSantim === null) return null;
  if (cart.freeDeliveryShortfallSantim === 0) {
    return (
      <p className="mt-3 flex items-start gap-1.5">
        <CheckIcon className="mt-0.5 size-5 shrink-0 text-primary" />
        {t('freeDeliveryReached')}
      </p>
    );
  }
  return (
    <div className="mt-3">
      <p id="free-delivery-text">
        {t('freeDeliveryShortfall', {
          shortfall: formatEtbInText(cart.freeDeliveryShortfallSantim),
        })}
      </p>
      <ProgressBar value={cart.subtotalSantim} max={over} labelId="free-delivery-text" />
    </div>
  );
}

/** "Order within 1 h 20 min for today's 3:00–5:00 delivery": calm text, worked out when the page loads. */
export async function OrderCountdownText({ countdown }: { countdown: OrderCountdown | null }) {
  if (!countdown) return null;
  const [t, delivery, locale] = await Promise.all([getTranslations('Cart'), getTranslations('Delivery'), getLocale()]);
  const time = deliveryTimeText(delivery, locale, countdown.slot);
  const hours = Math.floor(countdown.minutes / 60);
  const minutes = countdown.minutes % 60;
  return (
    <p className="mt-3 text-sm text-text-muted">
      {hours > 0 ? t('orderWithinHours', { hours, minutes, time }) : t('orderWithinMinutes', { minutes, time })}
    </p>
  );
}
