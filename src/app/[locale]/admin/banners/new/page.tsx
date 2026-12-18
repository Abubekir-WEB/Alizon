import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { BannerForm } from '@/components/admin/banner-form';
import { calendarWords } from '@/components/admin/banner-parts';
import { PageMain } from '@/components/shop/page-main';
import { textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { listProductOptions } from '@/server/admin/banners';
import { listCategoryOptions } from '@/server/admin/catalog';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('banners.newTitle') };
}

/** Staff or the owner write a banner; it is saved as a draft, and its picture is added on its page. */
export default async function NewBannerPage({ searchParams }: PageProps<'/[locale]/admin/banners/new'>) {
  const admin = await requireAdmin('banners.edit');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const context = { ...(await adminContext()), locale };
  const [categories, products, words] = await Promise.all([
    listCategoryOptions({}, context),
    listProductOptions({}, context),
    calendarWords(),
  ]);
  return (
    <>
      <AdminHeader admin={admin} path="/admin/banners/new" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <Link href="/admin/banners" className={`${textLink} self-start`}>
          {t('banners.back')}
        </Link>
        <h1 className="text-2xl font-semibold text-primary-container">{t('banners.newTitle')}</h1>
        <p className="text-on-surface-variant">{t('banners.newIntro')}</p>
        <BannerForm banner={null} categories={categories} products={products} params={await searchParams} words={words} />
      </PageMain>
    </>
  );
}
