import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { CsvImport } from '@/components/admin/csv-import';
import { PageMain } from '@/components/shop/page-main';
import { textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { CSV_COLUMNS } from '@/server/admin/product-import';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('import.title') };
}

const PROBLEMS = [
  'required',
  'too_long',
  'slug_invalid',
  'size_invalid',
  'unit_invalid',
  'amount_invalid',
  'old_price_not_above',
  'stock_invalid',
  'category_missing',
  'active_invalid',
  'slug_twice',
  'slug_deleted',
] as const;
const BAD_FILE = ['empty', 'too_large', 'unclosed_quote', 'too_many_rows', 'missing_columns'] as const;

/** The owner imports products from a CSV file: download, edit in a spreadsheet, check, save. */
export default async function ImportPage() {
  const admin = await requireAdmin('catalog.manage');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  return (
    <>
      <AdminHeader admin={admin} path="/admin/products/import" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <Link href="/admin/products" className={`${textLink} self-start`}>
          {t('product.back')}
        </Link>
        <h1 className="text-2xl font-semibold text-primary-container">{t('import.title')}</h1>
        <ol className="flex list-decimal flex-col gap-1 ps-6">
          <li>
            <a href={`/api/admin/products-csv?locale=${locale}`} className={`${textLink} justify-start text-start`} download>
              {t('import.download')}
            </a>
          </li>
          <li>{t('import.step2')}</li>
          <li>{t('import.step3')}</li>
        </ol>
        <details className="rounded-md border border-outline-variant bg-surface px-4">
          <summary className="flex min-h-12 cursor-pointer list-none items-center font-semibold text-primary [&::-webkit-details-marker]:hidden">
            {t('import.rulesTitle')}
          </summary>
          <ul className="flex list-disc flex-col gap-1 pb-4 ps-5 text-sm">
            <li>
              {t('import.columns')} <span translate="no">{CSV_COLUMNS.join(', ')}</span>
            </li>
            <li>{t('import.ruleRequired')}</li>
            <li>{t('import.ruleSlug')}</li>
            <li>{t('import.ruleEmpty')}</li>
            <li>{t('import.ruleStock')}</li>
            <li>{t('import.ruleUnits')}</li>
            <li>{t('import.ruleAll')}</li>
          </ul>
        </details>
        <noscript>
          <p className="rounded-md border-2 border-error bg-surface p-3 font-semibold">{t('import.needsScript')}</p>
        </noscript>
        <CsvImport
          locale={locale}
          labels={{
            file: t('import.file'),
            fileHint: t('import.fileHint'),
            check: t('import.check'),
            checking: t('import.checking'),
            save: t('import.save'),
            saving: t('sending'),
            failed: t('problems.failed'),
            saved: t.raw('import.saved') as string,
            hasErrors: t('import.hasErrors'),
            line: t.raw('import.line') as string,
            changes: t('import.changes'),
            kinds: {
              new: t('import.kinds.new'),
              update: t('import.kinds.update'),
              same: t('import.kinds.same'),
              error: t('import.kinds.error'),
            },
            badFile: Object.fromEntries(BAD_FILE.map((code) => [code, t(`import.badFile.${code}`)])),
            problems: Object.fromEntries(PROBLEMS.map((code) => [code, t(`import.problems.${code}`)])),
          }}
        />
      </PageMain>
    </>
  );
}
