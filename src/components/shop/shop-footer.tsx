import { useTranslations } from 'next-intl';
import { textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';

/** The footer on every shop page: the way back to an order placed as a guest. */
export function ShopFooter() {
  const t = useTranslations('Footer');
  return (
    <footer className="mt-8 border-t border-border bg-surface">
      <nav aria-label={t('label')} className="mx-auto max-w-5xl px-4 py-2">
        <Link href="/orders" className={textLink}>
          {t('findOrder')}
        </Link>
      </nav>
    </footer>
  );
}
