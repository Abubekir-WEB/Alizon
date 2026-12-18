import type { Metadata } from 'next';
import type { Locale } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { deleteTemplateAction, makeSlotsAction, saveTemplateAction } from '@/actions/admin/delivery';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { fieldProblem, problemValues, queryCode, typedValue } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { ZoneCheckboxes } from '@/components/admin/zone-checkboxes';
import { PageMain } from '@/components/shop/page-main';
import { ChevronDownIcon } from '@/components/ui/icons';
import { dangerButton, inputField, outlineButton, primaryButton, textLink } from '@/components/ui/styles';
import { deliveryTimeText, weekdayText } from '@/i18n/delivery-text';
import { Link } from '@/i18n/navigation';
import { CAPACITY_MAX, CUTOFF_MAX, clockInput } from '@/lib/delivery-fields';
import { SLOT_DAYS_AHEAD } from '@/lib/delivery-rules';
import { type AdminSlotTemplate, listSlotTemplates, type ZoneOption } from '@/server/admin/delivery';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('templates.title') };
}

const disclosure =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary [&::-webkit-details-marker]:hidden';
const DONE = ['created', 'saved', 'deleted', 'made'] as const;
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * The weekly delivery times ("every Monday 09:00-11:00, 10 orders, these
 * areas"). The daily job makes the coming days' times from them; "Make times
 * now" does it at once.
 */
export default async function SlotTemplatesPage({ searchParams }: PageProps<'/[locale]/admin/slot-templates'>) {
  const admin = await requireAdmin('delivery.manage');
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const query = await searchParams;
  const { templates, zones } = await listSlotTemplates({}, { ...(await adminContext()), locale });
  const done = queryCode(query, 'done', DONE);
  const made = typeof query.made === 'string' && /^\d{1,6}$/.test(query.made) ? Number(query.made) : 0;
  const pageProblem = query.form === undefined ? queryCode(query, 'problem', ['failed']) : undefined;
  const form = typeof query.form === 'string' ? query.form : undefined;

  return (
    <>
      <AdminHeader admin={admin} path="/admin/slot-templates" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('templates.title')}</h1>
        <p className="text-on-surface-variant">
          {t('templates.intro', { days: SLOT_DAYS_AHEAD })}{' '}
          <Link href="/admin/slots" className={textLink}>
            {t('templates.daily')}
          </Link>
        </p>
        {done && (
          <Notice tone="done">{done === 'made' ? t('templates.done.made', { count: made }) : t(`templates.done.${done}`)}</Notice>
        )}
        {pageProblem && <Notice tone="problem">{t('problems.failed')}</Notice>}

        <form action={makeSlotsAction} className="flex flex-col gap-2 rounded-md border border-outline-variant bg-surface p-4">
          <input type="hidden" name="locale" value={locale} />
          <p className="text-sm text-on-surface-variant">{t('templates.makeHint')}</p>
          <SubmitButton className={outlineButton} sending={t('sending')}>
            {t('templates.make')}
          </SubmitButton>
        </form>

        <details open={form === 'new'} className="group rounded-md border border-outline-variant bg-surface px-4">
          <summary className={disclosure}>
            {t('templates.add')}
            <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <TemplateForm formId="new" template={null} zones={zones} query={query} locale={locale} />
        </details>

        {templates.length === 0 && <p>{t('templates.none')}</p>}
        {WEEKDAYS.filter((weekday) => templates.some((template) => template.weekday === weekday)).map((weekday) => (
          <section key={weekday} aria-labelledby={`weekday-${weekday}`} className="flex flex-col gap-3">
            <h2 id={`weekday-${weekday}`} className="text-lg font-semibold">
              {weekdayText(locale, weekday)}
            </h2>
            <ul className="flex flex-col gap-3">
              {templates
                .filter((template) => template.weekday === weekday)
                .map((template) => (
                  <li key={template.id} className="rounded-md border border-outline-variant bg-surface p-4">
                    <p className="font-semibold">
                      {deliveryTimeText(delivery, locale, template)}
                      {!template.isActive && (
                        <span className="font-normal text-on-surface-variant"> · {t('templates.paused')}</span>
                      )}
                    </p>
                    <p className="text-sm">
                      {t('templates.details', { capacity: template.capacity, cutoff: template.cutoffMinutes })}
                    </p>
                    <p className="text-sm text-on-surface-variant wrap-anywhere">
                      {template.zoneIds
                        .map((id) => zones.find((zone) => zone.id === id)?.name)
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                    <details open={form === `edit-${template.id}`} className="group mt-2 border-t border-outline-variant">
                      <summary className={disclosure}>
                        {t('templates.change')}
                        <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                      </summary>
                      <TemplateForm
                        formId={`edit-${template.id}`}
                        template={template}
                        zones={zones}
                        query={query}
                        locale={locale}
                      />
                      <form action={deleteTemplateAction} className="flex flex-col gap-2 border-t border-outline-variant py-4">
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="id" value={template.id} />
                        <p className="text-sm text-on-surface-variant">{t('templates.deleteHint')}</p>
                        <SubmitButton className={dangerButton} sending={t('sending')}>
                          {t('templates.delete')}
                        </SubmitButton>
                      </form>
                    </details>
                  </li>
                ))}
            </ul>
          </section>
        ))}
      </PageMain>
    </>
  );
}

async function TemplateForm({
  formId,
  template,
  zones,
  query,
  locale,
}: {
  formId: string;
  template: AdminSlotTemplate | null;
  zones: ZoneOption[];
  query: SearchParams;
  locale: Locale;
}) {
  const t = await getTranslations('Admin');
  const refused = query.form === formId;
  const problem = refused ? queryCode(query, 'problem', ['failed', 'not_found']) : undefined;
  const saved: Record<string, string> = {
    weekday: String(template?.weekday ?? 1),
    startTime: template ? clockInput(template.startMinute) : '',
    endTime: template ? clockInput(template.endMinute) : '',
    capacity: String(template?.capacity ?? ''),
    cutoffMinutes: String(template?.cutoffMinutes ?? 120),
  };
  const value = (field: string) => (refused ? (typedValue(query, field) ?? saved[field]) : saved[field]);
  const typedActive = refused ? typedValue(query, 'active') : undefined;
  const typedZones = refused ? typedValue(query, 'zones') : undefined;
  const checkedZones =
    typedZones !== undefined
      ? typedZones.split(',').filter(Boolean).map(Number)
      : (template?.zoneIds ?? zones.filter((zone) => zone.isActive).map((zone) => zone.id));
  const error = (field: string) => {
    if (!refused) return undefined;
    const code = fieldProblem(query, field);
    return code && t(`problems.${code}`, problemValues('other'));
  };
  const prefix = `template-${formId}`;

  return (
    <form action={saveTemplateAction} className="flex flex-col gap-4 pb-4">
      <input type="hidden" name="locale" value={locale} />
      {template && <input type="hidden" name="id" value={template.id} />}
      {problem && <Notice tone="problem">{problem === 'failed' ? t('problems.failed') : t('templates.notFound')}</Notice>}
      <div className="flex flex-col gap-1">
        <label htmlFor={`${prefix}-weekday`} className="font-semibold">
          {t('templates.weekday')}
        </label>
        <select id={`${prefix}-weekday`} name="weekday" defaultValue={value('weekday')} className={inputField}>
          {WEEKDAYS.map((weekday) => (
            <option key={weekday} value={weekday}>
              {weekdayText(locale, weekday)}
            </option>
          ))}
        </select>
      </div>
      <p className="text-sm text-on-surface-variant">{t('slots.clockHint')}</p>
      <div className="grid grid-cols-2 gap-4">
        <Field
          id={`${prefix}-start`}
          name="startTime"
          type="time"
          label={t('slots.start')}
          defaultValue={value('startTime')}
          required
          error={error('startTime')}
        />
        <Field
          id={`${prefix}-end`}
          name="endTime"
          type="time"
          label={t('slots.end')}
          defaultValue={value('endTime')}
          required
          error={error('endTime')}
        />
      </div>
      <Field
        id={`${prefix}-capacity`}
        name="capacity"
        label={t('slots.capacity')}
        hint={t('templates.capacityHint', { max: CAPACITY_MAX })}
        defaultValue={value('capacity')}
        inputMode="numeric"
        pattern="[0-9]{1,4}"
        maxLength={4}
        required
        autoComplete="off"
        error={error('capacity')}
      />
      <Field
        id={`${prefix}-cutoff`}
        name="cutoffMinutes"
        label={t('slots.cutoff')}
        hint={t('slots.cutoffHint', { max: CUTOFF_MAX })}
        defaultValue={value('cutoffMinutes')}
        inputMode="numeric"
        pattern="[0-9]{1,5}"
        maxLength={5}
        required
        autoComplete="off"
        error={error('cutoffMinutes')}
      />
      <ZoneCheckboxes
        id={`${prefix}-zones`}
        zones={zones}
        checked={checkedZones}
        legend={t('slots.zones')}
        hint={t('slots.zonesHint')}
        hiddenName={(name) => t('product.hiddenCategory', { name })}
        error={error('zones')}
      />
      <label className="flex min-h-12 items-center gap-3">
        <input
          type="checkbox"
          name="active"
          defaultChecked={typedActive === undefined ? (template?.isActive ?? true) : typedActive === 'on'}
          className="size-6 shrink-0 accent-primary"
        />
        {t('templates.active')}
      </label>
      <SubmitButton className={template ? outlineButton : primaryButton} sending={t('sending')}>
        {template ? t('templates.save') : t('templates.create')}
      </SubmitButton>
    </form>
  );
}
