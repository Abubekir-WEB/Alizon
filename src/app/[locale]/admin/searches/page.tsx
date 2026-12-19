import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { PageMain } from '@/components/shop/page-main';
import { outlineButton } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { getSearchReport, type SearchTermRow } from '@/server/admin/searches';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('searches.title') };
}

/** The owner's view of the anonymous search counts (src/server/search-log.ts). */
export default async function SearchesPage({ searchParams }: PageProps<'/[locale]/admin/searches'>) {
  const admin = await requireAdmin('catalog.manage');
  const t = await getTranslations('Admin');
  const { days } = await searchParams;
  const report = await getSearchReport({ days }, await adminContext());

  return (
    <>
      <AdminHeader admin={admin} path="/admin/searches" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('searches.title')}</h1>
        <p className="text-on-surface-variant">{t('searches.intro')}</p>
        <nav aria-label={t('searches.title')} className="flex flex-wrap gap-2">
          {([7, 30] as const).map((count) => (
            <Link
              key={count}
              href={{ pathname: '/admin/searches', query: { days: String(count) } }}
              aria-current={report.days === count ? 'page' : undefined}
              className={`${outlineButton} aria-[current=page]:bg-surface-container-low`}
            >
              {t('searches.days', { days: count })}
            </Link>
          ))}
        </nav>
        <Terms title={t('searches.top')} rows={report.top} labels={t} />
        <Terms title={t('searches.notFound')} rows={report.notFound} labels={t} />
      </PageMain>
    </>
  );
}

function Terms({ title, rows, labels: t }: { title: string; rows: SearchTermRow[]; labels: Awaited<ReturnType<typeof getTranslations<'Admin'>>> }) {
  const cell = 'border-b border-outline-variant px-2 py-2';
  return (
    <section aria-label={title} className="rounded-md border border-outline-variant bg-surface p-4">
      <h2 className="mb-2 text-xl font-semibold text-primary-container">{title}</h2>
      {rows.length === 0 ? (
        <p>{t('searches.none')}</p>
      ) : (
        <table className="w-full text-left">
          <thead>
            <tr>
              <th className={cell}>{t('searches.term')}</th>
              <th className={`${cell} text-right`}>{t('searches.searches')}</th>
              <th className={`${cell} text-right`}>{t('searches.zeroResults')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.term}>
                <td className={`${cell} wrap-anywhere`}>{row.term}</td>
                <td className={`${cell} text-right tabular-nums`}>{row.searches}</td>
                <td className={`${cell} text-right tabular-nums`}>{row.zeroResults}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
