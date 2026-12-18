import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { BannerStatus, BothCalendars, calendarWords } from '@/components/admin/banner-parts';
import { Notice } from '@/components/admin/notice';
import { queryCode } from '@/components/admin/query';
import { PageMain } from '@/components/shop/page-main';
import { primaryButton, textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { addisInputValue, calendarLines } from '@/lib/banners';
import { listBanners } from '@/server/admin/banners';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('banners.title') };
}

/**
 * Seasonal banners: the current ones (drafts, scheduled, live, ended) or the
 * archived ones, newest start first. Each says its place, its times in both
 * calendars, and any approved banner that hides it for part of its time.
 */
export default async function AdminBannersPage({ searchParams }: PageProps<'/[locale]/admin/banners'>) {
  const admin = await requireAdmin('banners.edit');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const query = await searchParams;
  const archived = query.show === 'archived';
  const banners = await listBanners({ archived }, { ...(await adminContext()), locale });
  const words = await calendarWords();
  const short = (instant: Date) => {
    const lines = calendarLines(addisInputValue(instant), locale, words);
    return locale === 'en' ? lines?.gregorian : lines?.ethiopian;
  };

  return (
    <>
      <AdminHeader admin={admin} path="/admin/banners" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('banners.title')}</h1>
        <p className="text-on-surface-variant">{t('banners.intro')}</p>
        {queryCode(query, 'problem', ['not_found']) && <Notice tone="problem">{t('banners.notFound')}</Notice>}
        <Link href="/admin/banners/new" className={`${primaryButton} self-start`}>
          {t('banners.add')}
        </Link>
        <nav aria-label={t('banners.lists')} className="flex gap-4">
          <Link href="/admin/banners" aria-current={archived ? undefined : 'page'} className={`${textLink} aria-[current=page]:font-semibold aria-[current=page]:no-underline`}>
            {t('banners.current')}
          </Link>
          <Link
            href={{ pathname: '/admin/banners', query: { show: 'archived' } }}
            aria-current={archived ? 'page' : undefined}
            className={`${textLink} aria-[current=page]:font-semibold aria-[current=page]:no-underline`}
          >
            {t('banners.archived')}
          </Link>
        </nav>

        {banners.length === 0 ? (
          <p>{archived ? t('banners.noneArchived') : t('banners.none')}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {banners.map((banner) => (
              <li key={banner.id} className="flex flex-col gap-2 rounded-md border border-outline-variant bg-surface p-4">
                <div className="flex items-start justify-between gap-3">
                  <Link href={`/admin/banners/${banner.id}`} className="min-h-12 font-semibold text-primary underline underline-offset-4 wrap-anywhere">
                    {banner.title}
                  </Link>
                  <BannerStatus status={banner.status} />
                </div>
                <p className="text-sm">
                  {t(`banners.occasions.${banner.occasion}`)} · {t(`banners.placements.${banner.placement}`)} ·{' '}
                  {t('banners.priorityValue', { priority: banner.priority })}
                </p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  <dt className="font-semibold">{t('banners.form.startsAt')}</dt>
                  <dd>
                    <BothCalendars instant={banner.startsAt} locale={locale} words={words} />
                  </dd>
                  <dt className="font-semibold">{t('banners.form.endsAt')}</dt>
                  <dd>
                    <BothCalendars instant={banner.endsAt} locale={locale} words={words} />
                  </dd>
                </dl>
                {banner.override !== 'none' && <p className="text-sm font-semibold">{t(`banners.forced.${banner.override}`)}</p>}
                {banner.needsReview && <p className="text-sm">{t('banners.needsReview')}</p>}
                {banner.hiddenBy.map((other) => (
                  <p key={other.id} className="flex gap-2 text-sm font-semibold">
                    {t('banners.hiddenBy', { from: short(other.from) ?? '', to: short(other.to) ?? '', title: other.title })}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        )}
      </PageMain>
    </>
  );
}
