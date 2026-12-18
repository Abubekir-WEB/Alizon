import type { Metadata } from 'next';
import type { Locale } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { saveSlotAction } from '@/actions/admin/delivery';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { fieldProblem, problemValues, queryCode, typedValue } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { ZoneCheckboxes } from '@/components/admin/zone-checkboxes';
import { PageMain } from '@/components/shop/page-main';
import { ChevronDownIcon } from '@/components/ui/icons';
import { inputField, outlineButton, primaryButton, textLink } from '@/components/ui/styles';
import { deliveryDayText, deliveryTimeText } from '@/i18n/delivery-text';
import { Link } from '@/i18n/navigation';
import { addDays, type LocalDate, localDate } from '@/lib/addis-time';
import { CAPACITY_MAX, CUTOFF_MAX } from '@/lib/delivery-fields';
import { type AdminSlot, listAdminSlots, type ZoneOption } from '@/server/admin/delivery';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('slots.title') };
}

const disclosure =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary [&::-webkit-details-marker]:hidden';
const DONE = ['created', 'saved'] as const;

type SearchParams = Record<string, string | string[] | undefined>;

/**
 * One day's delivery times for the owner: places taken, the areas served,
 * open or closed. A time's capacity, cutoff and areas can change; a time can
 * be added by hand. Times are made from the weekly times (/admin/slot-templates).
 */
export default async function SlotsPage({ searchParams }: PageProps<'/[locale]/admin/slots'>) {
  const admin = await requireAdmin('delivery.manage');
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const query = await searchParams;
  const day = await listAdminSlots({ date: query.date }, { ...(await adminContext()), locale });
  const today = localDate(new Date());
  const done = queryCode(query, 'done', DONE);
  const form = typeof query.form === 'string' ? query.form : undefined;

  return (
    <>
      <AdminHeader admin={admin} path="/admin/slots" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('slots.title')}</h1>
        <p className="text-on-surface-variant">
          {t('slots.intro')}{' '}
          <Link href="/admin/slot-templates" className={textLink}>
            {t('slots.weekly')}
          </Link>
        </p>
        <p className="text-lg font-semibold">{deliveryDayText(delivery, locale, day.date, today)}</p>
        <nav aria-label={t('deliveries.days')} className="flex flex-wrap gap-2">
          <Link href={{ pathname: '/admin/slots', query: { date: addDays(day.date, -1) } }} className={outlineButton}>
            {t('deliveries.previousDay')}
          </Link>
          {day.date !== today && (
            <Link href="/admin/slots" className={outlineButton}>
              {t('deliveries.today')}
            </Link>
          )}
          <Link href={{ pathname: '/admin/slots', query: { date: addDays(day.date, 1) } }} className={outlineButton}>
            {t('deliveries.nextDay')}
          </Link>
        </nav>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="slots-day" className="font-semibold">
              {t('deliveries.day')}
            </label>
            <input id="slots-day" name="date" type="date" defaultValue={day.date} className={inputField} />
          </div>
          <button type="submit" className={outlineButton}>
            {t('deliveries.show')}
          </button>
        </form>

        {done && <Notice tone="done">{t(`slots.done.${done}`)}</Notice>}

        <details open={form === 'new'} className="group rounded-md border border-outline-variant bg-surface px-4">
          <summary className={disclosure}>
            {t('slots.add')}
            <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <SlotForm formId="new" slot={null} date={day.date} zones={day.zones} query={query} locale={locale} />
        </details>

        <p role="status" className="font-semibold">
          {t('slots.count', { count: day.slots.length })}
        </p>
        <ul className="flex flex-col gap-3">
          {day.slots.map((slot) => {
            const full = slot.placesTaken >= slot.capacity;
            const state = !slot.isActive
              ? t('slots.inactive')
              : slot.closed
                ? t('slots.closed')
                : full
                  ? t('slots.full')
                  : t('slots.open');
            const names = slot.zoneIds
              .map((id) => day.zones.find((zone) => zone.id === id)?.name)
              .filter(Boolean)
              .join(', ');
            return (
              <li key={slot.id} className="rounded-md border border-outline-variant bg-surface p-4">
                <p className="font-semibold">{deliveryTimeText(delivery, locale, slot)}</p>
                <p>
                  {t('slots.places', { taken: slot.placesTaken, capacity: slot.capacity })} · {state}
                </p>
                <p className="text-sm text-on-surface-variant wrap-anywhere">
                  {names}
                  {!slot.fromTemplate && ` · ${t('slots.byHand')}`}
                </p>
                <details open={form === `edit-${slot.id}`} className="group mt-2 border-t border-outline-variant">
                  <summary className={disclosure}>
                    {t('slots.change')}
                    <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <SlotForm
                    formId={`edit-${slot.id}`}
                    slot={slot}
                    date={day.date}
                    zones={day.zones}
                    query={query}
                    locale={locale}
                  />
                </details>
              </li>
            );
          })}
        </ul>
        {day.slots.length === 0 && <p>{t('slots.none')}</p>}
      </PageMain>
    </>
  );
}

async function SlotForm({
  formId,
  slot,
  date,
  zones,
  query,
  locale,
}: {
  formId: string;
  slot: AdminSlot | null;
  date: LocalDate;
  zones: ZoneOption[];
  query: SearchParams;
  locale: string;
}) {
  const t = await getTranslations('Admin');
  const refused = query.form === formId;
  const problem = refused ? queryCode(query, 'problem', ['failed', 'not_found', 'not_allowed']) : undefined;
  const saved: Record<string, string> = {
    date,
    startTime: '',
    endTime: '',
    capacity: String(slot?.capacity ?? ''),
    cutoffMinutes: String(slot?.cutoffMinutes ?? 120),
  };
  const value = (field: string) => (refused ? (typedValue(query, field) ?? saved[field]) : saved[field]);
  const typedActive = refused ? typedValue(query, 'active') : undefined;
  const typedZones = refused ? typedValue(query, 'zones') : undefined;
  const checkedZones =
    typedZones !== undefined
      ? typedZones.split(',').filter(Boolean).map(Number)
      : (slot?.zoneIds ?? zones.filter((zone) => zone.isActive).map((zone) => zone.id));
  const error = (field: string) => {
    if (!refused) return undefined;
    const code = fieldProblem(query, field);
    return code && t(`problems.${code}`, problemValues('other'));
  };
  const prefix = `slot-${formId}`;

  return (
    <form action={saveSlotAction} className="flex flex-col gap-4 pb-4">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="day" value={date} />
      {slot && <input type="hidden" name="id" value={slot.id} />}
      {problem && (
        <Notice tone="problem">
          {problem === 'failed' ? t('problems.failed') : problem === 'not_allowed' ? t('slots.over') : t('slots.notFound')}
        </Notice>
      )}
      {slot ? (
        <p className="text-sm text-on-surface-variant">{t('slots.fixedTimes')}</p>
      ) : (
        <>
          <Field
            id={`${prefix}-date`}
            name="date"
            type="date"
            label={t('slots.date')}
            defaultValue={value('date')}
            required
            error={error('date')}
          />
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
        </>
      )}
      <Field
        id={`${prefix}-capacity`}
        name="capacity"
        label={t('slots.capacity')}
        hint={t('slots.capacityHint', { max: CAPACITY_MAX })}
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
          defaultChecked={typedActive === undefined ? (slot?.isActive ?? true) : typedActive === 'on'}
          className="size-6 shrink-0 accent-primary"
        />
        {t('slots.active')}
      </label>
      <SubmitButton className={slot ? outlineButton : primaryButton} sending={t('sending')}>
        {slot ? t('slots.save') : t('slots.create')}
      </SubmitButton>
    </form>
  );
}
