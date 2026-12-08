import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Notice } from '@/components/admin/notice';
import { queryCode } from '@/components/admin/query';
import { PageMain } from '@/components/shop/page-main';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('dashboard.title') };
}

/** The admin's start page. `?denied=1`: an admin page their role can't open sent them here. */
export default async function AdminDashboardPage({ searchParams }: PageProps<'/[locale]/admin'>) {
  const admin = await requireAdmin('orders.view');
  const t = await getTranslations('Admin');
  const denied = queryCode(await searchParams, 'denied', ['1']);

  return (
    <>
      <AdminHeader admin={admin} path="/admin" />
      <PageMain className="mx-auto flex max-w-5xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-dark">{t('dashboard.title')}</h1>
        {denied && <Notice tone="problem">{t('dashboard.denied')}</Notice>}
        <p>{t('dashboard.welcome', { name: admin.name })}</p>
      </PageMain>
    </>
  );
}
