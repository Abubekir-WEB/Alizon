import { getLocale, getTranslations } from 'next-intl/server';
import { AppsIcon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import { getCachedCategories } from '@/server/catalog-cache';

const link =
  'inline-flex min-h-11 items-center font-label text-label-md text-on-surface-variant transition-colors duration-state-change hover:text-primary';

/**
 * Stitch's desktop category row under the header (from 1024 px): "All categories"
 * (the All products page), then each category. Phones get the category chips on
 * the home page instead. Cached with the catalog: no request-time work.
 */
export async function CategoryBar() {
  const [locale, t, suggest] = await Promise.all([getLocale(), getTranslations('Header'), getTranslations('Suggest')]);
  const categories = await getCachedCategories(locale);

  return (
    <nav aria-label={suggest('categories')} className="border-t border-outline-variant bg-surface-container-low max-lg:hidden">
      <ul className="mx-auto flex max-w-page flex-wrap items-center gap-x-gutter-lg px-gutter-xl py-gutter-xs">
        <li>
          <Link
            href="/products"
            className="inline-flex min-h-11 items-center gap-gutter-xs rounded-full bg-secondary-container px-gutter-md font-label text-label-md text-on-secondary-container transition-colors duration-state-change hover:bg-primary hover:text-on-primary"
          >
            <AppsIcon className="size-4.5 shrink-0" />
            {t('allCategories')}
          </Link>
        </li>
        {categories.map((category) => (
          <li key={category.slug}>
            <Link href={`/categories/${category.slug}`} className={link}>
              {category.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
