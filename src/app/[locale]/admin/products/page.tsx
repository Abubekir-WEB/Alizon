import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Notice } from '@/components/admin/notice';
import { queryCode } from '@/components/admin/query';
import { AdminHeaderSkeleton, AdminListSkeleton } from '@/components/admin/skeletons';
import { PageMain } from '@/components/shop/page-main';
import { BasketIcon, ChevronRightIcon } from '@/components/ui/icons';
import { SizeText } from '@/components/ui/size-text';
import { inputField, outlineButton, primaryButton, textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { imageUrl } from '@/lib/image-url';
import { formatEtb } from '@/lib/money';
import type { Admin } from '@/server/admin/auth';
import { can } from '@/server/admin/permissions';
import {
  type AdminProductRow,
  LOW_STOCK,
  listAdminProducts,
  listCategoryOptions,
  parseProductListFilter,
} from '@/server/admin/catalog';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('products.title') };
}

const SHOW = ['current', 'active', 'hidden', 'low', 'deleted'] as const;

/**
 * The products: search, filter by category and state (low stock, hidden,
 * deleted), 50 a page. The owner also adds products, opens the price and
 * stock table, and imports or downloads the catalog as CSV.
 */
export default async function AdminProductsPage({ searchParams }: PageProps<'/[locale]/admin/products'>) {
  const t = await getTranslations('Admin');
  const admin = requireAdmin('stock.adjust');
  return (
    <>
      <Suspense fallback={<AdminHeaderSkeleton />}>
        <ProductsHeader admin={admin} />
      </Suspense>
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('products.title')}</h1>
        <Suspense fallback={<AdminListSkeleton />}>
          <ProductList admin={admin} searchParams={searchParams} />
        </Suspense>
      </PageMain>
    </>
  );
}

async function ProductsHeader({ admin }: { admin: Promise<Admin> }) {
  return <AdminHeader admin={await admin} path="/admin/products" />;
}

async function ProductList({
  admin: adminPromise,
  searchParams,
}: {
  admin: Promise<Admin>;
  searchParams: PageProps<'/[locale]/admin/products'>['searchParams'];
}) {
  const admin = await adminPromise;
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const query = await searchParams;
  const context = { ...(await adminContext()), locale };
  const filter = parseProductListFilter(query);
  const [list, categories] = await Promise.all([listAdminProducts(filter, context), listCategoryOptions({}, context)]);
  const owner = can(admin.role, 'catalog.manage');
  const problem = queryCode(query, 'problem', ['not_found']);
  const pageLink = (page: number) => ({
    pathname: '/admin/products',
    query: {
      ...(list.q ? { q: list.q } : {}),
      ...(list.categoryId ? { category: String(list.categoryId) } : {}),
      ...(list.show !== 'current' ? { show: list.show } : {}),
      page: String(page),
    },
  });

  return (
    <>
      {problem && <Notice tone="problem">{t('product.notFound')}</Notice>}
      <div className="flex flex-wrap gap-2">
        {owner && (
          <Link href="/admin/products/new" className={primaryButton}>
            {t('products.add')}
          </Link>
        )}
        <Link href="/admin/products/bulk" className={outlineButton}>
          {owner ? t('bulk.title') : t('bulk.titleStaff')}
        </Link>
        {owner && (
          <Link href="/admin/products/import" className={outlineButton}>
            {t('import.title')}
          </Link>
        )}
      </div>

      <form method="get" className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="products-q" className="font-semibold">
            {t('products.search')}
          </label>
          <input id="products-q" name="q" type="search" defaultValue={list.q} maxLength={100} className={inputField} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="products-category" className="font-semibold">
            {t('products.category')}
          </label>
          <select id="products-category" name="category" defaultValue={list.categoryId ?? ''} className={inputField}>
            <option value="">{t('products.allCategories')}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="products-show" className="font-semibold">
            {t('products.show')}
          </label>
          <select id="products-show" name="show" defaultValue={list.show} className={inputField}>
            {SHOW.map((show) => (
              <option key={show} value={show}>
                {t(`products.shows.${show}`, { low: LOW_STOCK })}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={outlineButton}>
          {t('products.filter')}
        </button>
      </form>

      <p role="status" className="font-semibold">
        {t('products.count', { count: list.total })}
      </p>
      <ul className="flex flex-col gap-3">
        {list.products.map((product) => (
          <li key={product.id}>
            <ProductRow
              product={product}
              labels={{
                hidden: t('products.hidden'),
                deleted: t('products.deleted'),
                stock:
                  product.stockQuantity === null
                    ? t('stock.notCounted')
                    : t('stock.now', { count: product.stockQuantity }),
              }}
            />
          </li>
        ))}
      </ul>
      {list.pageCount > 1 && (
        <nav aria-label={t('orders.pages')} className="flex flex-wrap items-center justify-between gap-2">
          {list.page > 1 ? (
            <Link href={pageLink(list.page - 1)} className={textLink}>
              {t('orders.previous')}
            </Link>
          ) : (
            <span />
          )}
          <span>{t('orders.page', { page: list.page, pages: list.pageCount })}</span>
          {list.page < list.pageCount ? (
            <Link href={pageLink(list.page + 1)} className={textLink}>
              {t('orders.next')}
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
      {owner && (
        <a href={`/api/admin/products-csv?locale=${locale}`} className={`${textLink} self-start`} download>
          {t('import.download')}
        </a>
      )}
    </>
  );
}

function ProductRow({
  product,
  labels,
}: {
  product: AdminProductRow;
  labels: { hidden: string; deleted: string; stock: string };
}) {
  const low = product.stockQuantity !== null && product.stockQuantity <= LOW_STOCK;
  return (
    <Link
      href={`/admin/products/${product.id}`}
      className="flex items-center gap-3 rounded-md border border-outline-variant bg-surface p-3 hover:border-primary active:bg-surface-container-low"
    >
      <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-md bg-surface-container-low text-on-surface-variant">
        {product.imageKey ? (
          // eslint-disable-next-line @next/next/no-img-element -- already a 320 px WebP file
          <img src={imageUrl(product.imageKey, 320)} width={56} height={56} alt="" loading="lazy" className="size-full object-contain" />
        ) : (
          <BasketIcon className="size-8" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold text-on-surface wrap-anywhere">{product.name}</span>
        <span className="text-sm text-on-surface-variant">
          {product.categoryName} · <SizeText value={product.sizeValue} unit={product.sizeUnit} />
        </span>
        <span className="flex flex-wrap gap-x-3 text-sm">
          <span className="tabular-nums text-on-surface">{formatEtb(product.priceSantim)}</span>
          <span className={low ? 'font-semibold text-error' : 'text-on-surface'}>{labels.stock}</span>
          {product.deleted ? (
            <span className="font-semibold text-error">{labels.deleted}</span>
          ) : (
            !product.isActive && <span className="font-semibold">{labels.hidden}</span>
          )}
        </span>
      </span>
      <ChevronRightIcon className="size-5 shrink-0 text-primary" />
    </Link>
  );
}
