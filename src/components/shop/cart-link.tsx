import { useTranslations } from 'next-intl';
import { CartCount } from '@/components/cart/cart-count';
import { CartIcon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';

/**
 * The header's cart button (data-tour="cart"): icon with the number of packs,
 * label underneath, so it fits next to the language menu on a 360px phone in
 * every language.
 */
export function CartLink() {
  const t = useTranslations('Header');
  return (
    <Link
      href="/cart"
      data-tour="cart"
      className="flex min-h-12 min-w-12 shrink-0 flex-col items-center justify-center rounded-md px-2 text-sm leading-tight text-on-surface hover:bg-surface-container-low active:bg-surface-container-low"
    >
      <span className="relative">
        <CartIcon className="size-6 text-primary" />
        {/* The client fills in the number: "Items in cart: 3". */}
        <CartCount srTemplate={t('cartCount', { count: '{count}' })} />
      </span>
      {t('cart')}
    </Link>
  );
}
