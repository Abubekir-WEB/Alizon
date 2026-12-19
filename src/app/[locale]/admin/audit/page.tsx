import type { Metadata } from 'next';
import type { Locale } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { PageMain } from '@/components/shop/page-main';
import { inputField, outlineButton, textLink } from '@/components/ui/styles';
import { momentText } from '@/i18n/delivery-text';
import { Link } from '@/i18n/navigation';
import { localDate } from '@/lib/addis-time';
import { type AuditEntryView, listAuditEntries } from '@/server/admin/audit-log';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('audit.title') };
}

/** Kinds of things the log names, with their translated label. Others show their code. */
const KNOWN_TYPES = [
  'order',
  'product',
  'category',
  'admin_user',
  'delivery_zone',
  'delivery_slot',
  'delivery_template',
  'payment',
  'payment_settings',
] as const;
type KnownType = (typeof KNOWN_TYPES)[number];
const isKnownType = (type: string): type is KnownType => (KNOWN_TYPES as readonly string[]).includes(type);

/** Where the owner can see the thing an entry is about. */
function entityHref(entry: AuditEntryView): string | null {
  switch (entry.entityType) {
    case 'order':
      return /^\d{1,12}$/.test(entry.entityId) ? `/admin/orders/${entry.entityId}` : null;
    case 'product':
      return /^\d{1,10}$/.test(entry.entityId) ? `/admin/products/${entry.entityId}` : null;
    case 'category':
      return '/admin/categories';
    case 'admin_user':
      return '/admin/users';
    case 'delivery_zone':
      return '/admin/zones';
    case 'delivery_slot':
      return '/admin/slots';
    case 'delivery_template':
      return '/admin/slot-templates';
    case 'payment_settings':
      return '/admin/payment-settings';
    default:
      return null;
  }
}

/** A before/after value as short JSON (the log never holds personal data or secrets). */
function compact(value: unknown): string {
  if (value === null || value === undefined) return '—';
  const text = JSON.stringify(value);
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
}

/** The owner's audit log: who changed what, before and after, newest first. */
export default async function AuditPage({ searchParams }: PageProps<'/[locale]/admin/audit'>) {
  const admin = await requireAdmin('audit.view');
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const query = await searchParams;
  const log = await listAuditEntries(
    { type: query.type, admin: query.admin, day: query.day, page: query.page },
    await adminContext(),
  );
  const today = localDate(new Date());
  const typeLabel = (type: string) => (isKnownType(type) ? t(`audit.types.${type}`) : type);
  const filterQuery: Record<string, string> = {};
  if (log.filter.type) filterQuery.type = log.filter.type;
  if (log.filter.admin !== null) filterQuery.admin = String(log.filter.admin);
  if (log.filter.day) filterQuery.day = log.filter.day;

  return (
    <>
      <AdminHeader admin={admin} path="/admin/audit" />
      <PageMain className="mx-auto flex max-w-5xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('audit.title')}</h1>
        <p className="text-on-surface-variant">{t('audit.intro')}</p>
        <form method="get" className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="audit-type" className="font-semibold">
                {t('audit.type')}
              </label>
              <select id="audit-type" name="type" defaultValue={log.filter.type} className={inputField}>
                <option value="">{t('audit.allTypes')}</option>
                {log.types.map((type) => (
                  <option key={type} value={type}>
                    {typeLabel(type)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="audit-admin" className="font-semibold">
                {t('audit.admin')}
              </label>
              <select id="audit-admin" name="admin" defaultValue={log.filter.admin ?? ''} className={inputField}>
                <option value="">{t('audit.allAdmins')}</option>
                {log.admins.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="audit-day" className="font-semibold">
                {t('deliveries.day')}
              </label>
              <input id="audit-day" name="day" type="date" defaultValue={log.filter.day ?? ''} className={inputField} />
            </div>
          </div>
          <button type="submit" className={outlineButton}>
            {t('audit.filter')}
          </button>
        </form>

        <p role="status" className="font-semibold">
          {t('audit.count', { count: log.total })}
        </p>
        {log.entries.length === 0 && <p>{t('audit.none')}</p>}
        <ol className="flex flex-col gap-3">
          {log.entries.map((entry) => {
            const href = entityHref(entry);
            const who =
              entry.actorType === 'admin'
                ? (entry.actorName ?? t('audit.removedAdmin'))
                : entry.actorType === 'system'
                  ? t('audit.system')
                  : t('audit.customer');
            return (
              <li key={entry.id} className="flex flex-col gap-1 rounded-md border border-outline-variant bg-surface p-4">
                <p className="text-sm text-on-surface-variant">{momentText(delivery, locale, entry.occurredAt, today)}</p>
                <p className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-semibold wrap-anywhere">{who}</span>
                  <code translate="no" className="wrap-anywhere">
                    {entry.action}
                  </code>
                </p>
                <p className="text-sm">
                  {typeLabel(entry.entityType)}{' '}
                  {href ? (
                    <Link href={href} className={textLink}>
                      <span translate="no">{entry.entityId}</span>
                    </Link>
                  ) : (
                    <span translate="no">{entry.entityId}</span>
                  )}
                </p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-sm">
                  <dt className="font-semibold">{t('audit.before')}</dt>
                  <dd translate="no" className="font-mono wrap-anywhere">
                    {compact(entry.before)}
                  </dd>
                  <dt className="font-semibold">{t('audit.after')}</dt>
                  <dd translate="no" className="font-mono wrap-anywhere">
                    {compact(entry.after)}
                  </dd>
                </dl>
              </li>
            );
          })}
        </ol>
        {log.pages > 1 && (
          <nav aria-label={t('audit.pages')} className="flex flex-wrap items-center gap-2">
            {log.page > 1 && (
              <Link
                href={{ pathname: '/admin/audit', query: { ...filterQuery, page: String(log.page - 1) } }}
                className={outlineButton}
              >
                {t('audit.newer')}
              </Link>
            )}
            <span>{t('orders.page', { page: log.page, pages: log.pages })}</span>
            {log.page < log.pages && (
              <Link
                href={{ pathname: '/admin/audit', query: { ...filterQuery, page: String(log.page + 1) } }}
                className={outlineButton}
              >
                {t('audit.older')}
              </Link>
            )}
          </nav>
        )}
      </PageMain>
    </>
  );
}
