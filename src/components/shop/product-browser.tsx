import { getLocale, getTranslations } from 'next-intl/server';
import { ProductGrid } from '@/components/shop/product-card';
import { CheckIcon, CloseIcon } from '@/components/ui/icons';
import { inputField, outlineButton, primaryButton, textLink } from '@/components/ui/styles';
import { getPathname, Link } from '@/i18n/navigation';
import { formatEtb } from '@/lib/money';
import {
  browseProducts,
  type Filters,
  filtersQuery,
  NO_FILTERS,
  type Option,
  PAGE_SIZE,
  SORTS,
  type Sort,
  type UnitKind,
} from '@/lib/product-filters';
import type { ProductCard } from '@/server/catalog';
import { getCachedCategories, getCachedProductFacts } from '@/server/catalog-cache';

type Props = {
  /** The list in its own order: relevance on search, the shop's order elsewhere. */
  items: ProductCard[];
  filters: Filters;
  /** Where the filter form and links go. */
  path: '/products' | '/search';
  /** Kept in every link and in the form, e.g. the search words. */
  fixed?: Record<string, string>;
};

const panel = 'mt-2 w-full rounded-md border border-outline-variant bg-surface p-3';
const choice = 'flex min-h-12 items-center gap-3';
const box = 'size-6 shrink-0 accent-primary';

/**
 * A product list with sort, filters, the filters in use as chips, and "Show
 * more". All server-rendered links and a plain GET form in <details>: no
 * client JavaScript, and it works before any script loads (DESIGN.md §8).
 */
export async function ProductBrowser({ items, filters, path, fixed = {} }: Props) {
  const [t, locale, factsList] = await Promise.all([getTranslations('Browse'), getLocale(), getCachedProductFacts()]);
  const categories = await getCachedCategories(locale);
  const facts = new Map(factsList.map((entry) => [entry.id, entry]));
  const result = browseProducts(items, facts, filters);
  const categoryName = new Map(categories.map((category) => [category.slug, category.name]));
  const href = (next: Filters) => {
    const query = filtersQuery(next, fixed);
    return query ? `${path}?${query}` : path;
  };
  const without = (change: Partial<Filters>) => href({ ...filters, ...change, show: PAGE_SIZE });
  const sortName = (sort: Sort | null) => t(`sort.${sort ?? (path === '/search' ? 'relevance' : 'shop')}`);
  const price = (santim: number) => formatEtb(santim);

  // One category on /products is the page's subject (its name is the heading, as on a
  // category page): not shown as a filter to remove, and kept by "Clear all".
  const subject = path === '/products' && filters.cat.length === 1 ? filters.cat[0] : null;
  const chips: { label: string; href: string }[] = [
    ...filters.cat.filter((slug) => slug !== subject).map((slug) => ({
      label: categoryName.get(slug) ?? slug,
      href: without({ cat: filters.cat.filter((other) => other !== slug) }),
    })),
    ...filters.brand.map((brand) => ({ label: brand, href: without({ brand: filters.brand.filter((other) => other !== brand) }) })),
    ...(filters.min !== null || filters.max !== null
      ? [
          {
            label:
              filters.min !== null && filters.max !== null
                ? t('priceRange', { min: price(filters.min), max: price(filters.max) })
                : filters.min !== null
                  ? t('priceFrom', { min: price(filters.min) })
                  : t('priceTo', { max: price(filters.max ?? 0) }),
            href: without({ min: null, max: null }),
          },
        ]
      : []),
    ...(filters.stock ? [{ label: t('stock'), href: without({ stock: false }) }] : []),
    ...(filters.organic ? [{ label: t('organic'), href: without({ organic: false }) }] : []),
    ...(filters.local ? [{ label: t('local'), href: without({ local: false }) }] : []),
    ...filters.unit.map((unit) => ({ label: t(`unit.${unit}`), href: without({ unit: filters.unit.filter((other) => other !== unit) }) })),
  ];
  const clearAll = href({ ...NO_FILTERS, sort: filters.sort, cat: subject ? [subject] : [] });
  const options = result.options;

  /** Ticked values with no checkbox on screen still go with the form. */
  const hiddenValues = (name: 'cat' | 'brand' | 'unit', shown: Option[]) =>
    (filters[name] as string[])
      .filter((value) => !shown.some((option) => option.value === value))
      .map((value) => <input key={`${name}-${value}`} type="hidden" name={name} value={value} />);

  const checkboxGroup = (name: 'cat' | 'brand' | 'unit', legend: string, list: Option[], label: (value: string) => string) =>
    list.length > 0 && (
      <fieldset className="mt-3">
        <legend className="font-semibold">{legend}</legend>
        {list.map((option) => (
          <label key={option.value} className={choice}>
            <input
              type="checkbox"
              name={name}
              value={option.value}
              defaultChecked={(filters[name] as string[]).includes(option.value)}
              className={box}
            />
            <span className="wrap-anywhere">{t('option', { name: label(option.value), count: option.count })}</span>
          </label>
        ))}
      </fieldset>
    );

  const flag = (name: 'stock' | 'organic' | 'local', count: number | null) =>
    count !== null && (
      <label key={name} className={choice}>
        <input type="checkbox" name={name} value="1" defaultChecked={filters[name]} className={box} />
        <span>{t('option', { name: t(name), count })}</span>
      </label>
    );
  const anyFlag = options.stock !== null || options.organic !== null || options.local !== null;

  return (
    <>
      <div data-tour="filters" className="mb-3 flex flex-wrap items-center gap-2">
        <p className="me-auto text-on-surface-variant" role="status">
          {t('count', { count: result.total })}
        </p>
        <details className="group open:w-full">
          <summary className={`${outlineButton} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
            {t('sortCurrent', { name: sortName(filters.sort) })}
          </summary>
          <ul className={panel}>
            {[null, ...SORTS].map((sort) => (
              <li key={sort ?? 'default'}>
                <Link
                  href={href({ ...filters, sort, show: PAGE_SIZE })}
                  aria-current={filters.sort === sort ? 'true' : undefined}
                  className="flex min-h-12 items-center gap-2 text-primary underline-offset-4 hover:underline aria-[current]:font-semibold aria-[current]:text-on-surface"
                >
                  <CheckIcon className={`size-5 shrink-0 ${filters.sort === sort ? '' : 'invisible'}`} />
                  {sortName(sort)}
                </Link>
              </li>
            ))}
          </ul>
        </details>
        <details className="group open:w-full">
          <summary className={`${outlineButton} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
            {chips.length > 0 ? t('filterCount', { count: chips.length }) : t('filter')}
          </summary>
          <form method="get" action={getPathname({ href: path, locale })} className={panel}>
            {Object.entries(fixed).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            {filters.sort && <input type="hidden" name="sort" value={filters.sort} />}
            {hiddenValues('cat', options.cat)}
            {hiddenValues('brand', options.brand)}
            {hiddenValues('unit', options.unit)}
            {checkboxGroup('cat', t('categories'), options.cat, (slug) => categoryName.get(slug) ?? slug)}
            {checkboxGroup('brand', t('brand'), options.brand, (brand) => brand)}
            <fieldset className="mt-3">
              <legend className="font-semibold">{t('price')}</legend>
              <div className="mt-1 grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  {t('min')}
                  <input
                    name="min"
                    inputMode="numeric"
                    pattern="[0-9]{1,7}"
                    maxLength={7}
                    autoComplete="off"
                    defaultValue={filters.min !== null ? String(filters.min / 100) : ''}
                    className={inputField}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  {t('max')}
                  <input
                    name="max"
                    inputMode="numeric"
                    pattern="[0-9]{1,7}"
                    maxLength={7}
                    autoComplete="off"
                    defaultValue={filters.max !== null ? String(filters.max / 100) : ''}
                    className={inputField}
                  />
                </label>
              </div>
            </fieldset>
            {anyFlag && (
              <fieldset className="mt-3">
                <legend className="font-semibold">{t('only')}</legend>
                {flag('stock', options.stock)}
                {flag('organic', options.organic)}
                {flag('local', options.local)}
              </fieldset>
            )}
            {checkboxGroup('unit', t('soldBy'), options.unit, (unit) => t(`unit.${unit as UnitKind}`))}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="submit" className={primaryButton}>
                {t('apply')}
              </button>
              {chips.length > 0 && (
                <Link href={clearAll} className={textLink}>
                  {t('clearAll')}
                </Link>
              )}
            </div>
          </form>
        </details>
      </div>

      {chips.length > 0 && (
        <ul aria-label={t('applied')} className="mb-3 flex flex-wrap items-center gap-2">
          {chips.map((chip) => (
            <li key={chip.href + chip.label}>
              <Link
                href={chip.href}
                aria-label={t('remove', { name: chip.label })}
                className="inline-flex min-h-12 items-center gap-2 rounded-md border border-primary bg-surface px-3 text-primary hover:bg-surface-container-low active:text-primary-container"
              >
                <span className="wrap-anywhere">{chip.label}</span>
                <CloseIcon className="size-5 shrink-0" />
              </Link>
            </li>
          ))}
          <li>
            <Link href={clearAll} className={textLink}>
              {t('clearAll')}
            </Link>
          </li>
        </ul>
      )}

      {result.shown.length > 0 ? (
        <ProductGrid products={result.shown} />
      ) : (
        <p className="mt-2">{t('noMatch')}</p>
      )}

      {result.total > result.shown.length && (
        <div className="mt-6 flex flex-col items-center gap-1">
          <p className="text-on-surface-variant">{t('shownOf', { shown: result.shown.length, total: result.total })}</p>
          <Link href={href({ ...filters, show: filters.show + PAGE_SIZE })} scroll={false} className={outlineButton}>
            {t('showMore')}
          </Link>
        </div>
      )}
    </>
  );
}

/** Up to `count` products by packs sold in the last 30 days (the shop's order when nothing sold yet). */
export async function bestSellers(items: ProductCard[], count: number): Promise<ProductCard[]> {
  const facts = new Map((await getCachedProductFacts()).map((entry) => [entry.id, entry]));
  return browseProducts(items, facts, { ...NO_FILTERS, sort: 'best', stock: true, show: count }).shown;
}
