import { useTranslations } from 'next-intl';
import { textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';

/**
 * The footer on every shop page: the way back to an order placed as a guest,
 * and the ordering tour again (data-tour-start: src/components/tour/tour-loader.tsx;
 * before the JavaScript loads, ?tour=1 starts it on arrival), and the privacy page.
 */
export function ShopFooter() {
  const t = useTranslations('Footer');
  return (
    <footer className="mt-8 border-t border-outline-variant bg-surface">
      <nav aria-label={t('label')} className="mx-auto flex max-w-5xl flex-wrap gap-x-6 px-4 py-2">
        <Link href="/orders" className={textLink}>
          {t('findOrder')}
        </Link>
        {/* No prefetch: with JavaScript the tour starts on this page (the address is for a page without it). */}
        <Link href={{ pathname: '/', query: { tour: '1' } }} prefetch={false} data-tour-start className={textLink}>
          {t('tour')}
        </Link>
        <Link href="/lists" prefetch={false} className={textLink}>
          {t('lists')}
        </Link>
        <Link href="/privacy" className={textLink}>
          {t('privacy')}
        </Link>
      </nav>
    </footer>
  );
}
