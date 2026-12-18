import { useTranslations } from 'next-intl';
import { HelpIcon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';

const item = 'flex min-h-12 items-center px-4 text-on-surface hover:bg-surface-container-low active:bg-surface-container-low';

/**
 * The header's Help menu: the ordering tour again and the way to an order. A
 * <details> disclosure like the language menu (opens without JavaScript, closes
 * on a tap outside); label under the icon like the cart button, so the header
 * still fits a 360px phone.
 */
export function HelpMenu() {
  const t = useTranslations('Help');
  return (
    <details data-dismiss className="relative">
      <summary className="flex min-h-12 min-w-12 cursor-pointer list-none flex-col items-center justify-center rounded-md px-1 text-sm leading-tight text-on-surface hover:bg-surface-container-low active:bg-surface-container-low [&::-webkit-details-marker]:hidden">
        <HelpIcon className="size-6 text-primary" />
        {t('menu')}
      </summary>
      <ul className="absolute right-0 z-20 mt-1 min-w-56 rounded-md border border-outline-variant bg-surface py-1 shadow-md">
        <li>
          {/* No prefetch: with JavaScript the tour starts on this page (the address is for a page without it). */}
          <Link href={{ pathname: '/', query: { tour: '1' } }} prefetch={false} data-tour-start className={item}>
            {t('tour')}
          </Link>
        </li>
        <li>
          <Link href="/orders" className={item}>
            {t('findOrder')}
          </Link>
        </li>
      </ul>
    </details>
  );
}
