import { useTranslations } from 'next-intl';
import { CartCount } from '@/components/cart/cart-count';
import { CartIcon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';

/**
 * The header's cart button (data-tour="cart"), as in Stitch: on phones a round
 * icon button with the number of packs on it; from 1024 px a green pill with the
 * label and the number. The label is always there for screen readers.
 */
export function CartLink({ className = '' }: { className?: string }) {
  const t = useTranslations('Header');
  return (
    <Link
      href="/cart"
      data-tour="cart"
      className={`relative inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-gutter-sm rounded-full text-on-surface transition-colors duration-state-change hover:bg-surface-container lg:bg-primary lg:px-gutter-md lg:font-label lg:text-label-lg lg:text-on-primary lg:hover:bg-primary-container ${className}`}
    >
      <CartIcon className="size-5.5 shrink-0 lg:size-5" />
      <span className="sr-only lg:not-sr-only">{t('cart')}</span>
      {/* The client fills in the number: "Items in cart: 3". */}
      <CartCount
        srTemplate={t('cartCount', { count: '{count}' })}
        className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 font-label text-label-sm text-on-primary tabular-nums lg:static lg:bg-on-primary lg:text-primary"
      />
    </Link>
  );
}
