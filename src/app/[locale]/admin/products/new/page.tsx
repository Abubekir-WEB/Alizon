import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Notice } from '@/components/admin/notice';
import { ProductForm } from '@/components/admin/product-form';
import { PageMain } from '@/components/shop/page-main';
import { textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { listCategoryOptions } from '@/server/admin/catalog';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('product.newTitle') };
}

/** The owner adds a product; its photo is added on the product's page once it is saved. */
export default async function NewProductPage({ searchParams }: PageProps<'/[locale]/admin/products/new'>) {
  const admin = await requireAdmin('catalog.manage');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const categories = await listCategoryOptions({}, { ...(await adminContext()), locale });
  return (
    <>
      <AdminHeader admin={admin} path="/admin/products/new" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <Link href="/admin/products" className={`${textLink} self-start`}>
          {t('product.back')}
        </Link>
        <h1 className="text-2xl font-semibold text-primary-container">{t('product.newTitle')}</h1>
        <p className="text-on-surface-variant">{t('product.newIntro')}</p>
        {categories.length === 0 ? (
          <Notice tone="problem">
            {t('product.noCategories')}{' '}
            <Link href="/admin/categories" className="underline underline-offset-4">
              {t('nav.categories')}
            </Link>
          </Notice>
        ) : (
          <ProductForm product={null} categories={categories} params={await searchParams} />
        )}
      </PageMain>
    </>
  );
}
