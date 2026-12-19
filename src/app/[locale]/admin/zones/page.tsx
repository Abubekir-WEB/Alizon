import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { saveZoneAction } from '@/actions/admin/delivery';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { fieldProblem, problemValues, queryCode, typedValue } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { PageMain } from '@/components/shop/page-main';
import { ChevronDownIcon } from '@/components/ui/icons';
import { inputField, outlineButton, primaryButton } from '@/components/ui/styles';
import { NEIGHBORHOODS_MAX, NOTES_MAX, ZONE_ALIASES_MAX } from '@/lib/delivery-fields';
import { etbInputText, formatEtb } from '@/lib/money';
import { NAME_MAX, SLUG_MAX } from '@/lib/product-fields';
import { type AdminZone, listAdminZones } from '@/server/admin/delivery';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('zones.title') };
}

const disclosure =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary [&::-webkit-details-marker]:hidden';
const DONE = ['created', 'saved'] as const;

type SearchParams = Record<string, string | string[] | undefined>;

/** The owner's delivery areas: names and neighborhoods in three languages, fee, minimum order, shown or hidden. */
export default async function ZonesPage({ searchParams }: PageProps<'/[locale]/admin/zones'>) {
  const admin = await requireAdmin('delivery.manage');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const query = await searchParams;
  const zones = await listAdminZones({}, await adminContext());
  const done = queryCode(query, 'done', DONE);
  const form = typeof query.form === 'string' ? query.form : undefined;

  return (
    <>
      <AdminHeader admin={admin} path="/admin/zones" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('zones.title')}</h1>
        <p className="text-on-surface-variant">{t('zones.intro')}</p>
        {done && <Notice tone="done">{t(`zones.done.${done}`)}</Notice>}

        <details open={form === 'new'} className="group rounded-md border border-outline-variant bg-surface px-4">
          <summary className={disclosure}>
            {t('zones.add')}
            <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <ZoneForm formId="new" zone={null} query={query} locale={locale} />
        </details>

        {zones.length === 0 && <p>{t('zones.none')}</p>}
        <ul className="flex flex-col gap-3">
          {zones.map((zone) => {
            const text = zone.translations[locale as 'en'] ?? zone.translations.en;
            return (
              <li key={zone.id} className="rounded-md border border-outline-variant bg-surface p-4">
                <p className="font-semibold wrap-anywhere">
                  {text?.name ?? zone.slug}
                  {!zone.isActive && <span className="font-normal text-on-surface-variant"> · {t('products.hidden')}</span>}
                </p>
                <p className="text-sm">
                  {delivery('feeAndMinimum', { fee: formatEtb(zone.feeSantim), minimum: formatEtb(zone.minimumOrderSantim) })}
                </p>
                {zone.freeDeliveryOverSantim !== null && (
                  <p className="text-sm">{t('zones.freeDeliveryOver', { amount: formatEtb(zone.freeDeliveryOverSantim) })}</p>
                )}
                {text?.neighborhoods && <p className="text-sm text-on-surface-variant wrap-anywhere">{text.neighborhoods}</p>}
                <details open={form === `edit-${zone.id}`} className="group mt-2 border-t border-outline-variant">
                  <summary className={disclosure}>
                    {t('zones.change')}
                    <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                  </summary>
                  <ZoneForm formId={`edit-${zone.id}`} zone={zone} query={query} locale={locale} />
                </details>
              </li>
            );
          })}
        </ul>
      </PageMain>
    </>
  );
}

async function ZoneForm({
  formId,
  zone,
  query,
  locale,
}: {
  formId: string;
  zone: AdminZone | null;
  query: SearchParams;
  locale: string;
}) {
  const t = await getTranslations('Admin');
  const languages = await getTranslations('LanguageNames');
  const refused = query.form === formId;
  const problem = refused ? queryCode(query, 'problem', ['failed', 'not_found', 'not_allowed']) : undefined;
  const saved: Record<string, string> = {
    slug: zone?.slug ?? '',
    nameEn: zone?.translations.en?.name ?? '',
    nameAm: zone?.translations.am?.name ?? '',
    nameOm: zone?.translations.om?.name ?? '',
    neighborhoodsEn: zone?.translations.en?.neighborhoods ?? '',
    neighborhoodsAm: zone?.translations.am?.neighborhoods ?? '',
    neighborhoodsOm: zone?.translations.om?.neighborhoods ?? '',
    fee: zone ? etbInputText(zone.feeSantim) : '',
    minimumOrder: zone ? etbInputText(zone.minimumOrderSantim) : '',
    freeDelivery: zone?.freeDeliveryOverSantim == null ? '' : etbInputText(zone.freeDeliveryOverSantim),
    aliases: zone?.aliases ?? '',
    notes: zone?.notes ?? '',
    sortOrder: String(zone?.sortOrder ?? 0),
  };
  const value = (field: string) => (refused ? (typedValue(query, field) ?? saved[field]) : saved[field]);
  const checked = (field: string, fallback: boolean) => {
    const typed = refused ? typedValue(query, field) : undefined;
    return typed === undefined ? fallback : typed === 'on';
  };
  const error = (field: string, max = NAME_MAX) => {
    if (!refused) return undefined;
    const code = fieldProblem(query, field);
    if (code === 'slug_taken') return t('zones.slugTaken');
    return code && t(`problems.${code}`, problemValues('other', max));
  };
  const prefix = `zone-${formId}`;
  const moreOpen = refused && ['slug', 'aliases', 'notes', 'sortOrder'].some((field) => fieldProblem(query, field));

  return (
    <form action={saveZoneAction} className="flex flex-col gap-4 pb-4">
      <input type="hidden" name="locale" value={locale} />
      {zone && <input type="hidden" name="id" value={zone.id} />}
      {problem && <Notice tone="problem">{problem === 'failed' ? t('problems.failed') : t('zones.notFound')}</Notice>}
      {(['en', 'am', 'om'] as const).map((language) => {
        const suffix = language === 'en' ? 'En' : language === 'am' ? 'Am' : 'Om';
        const translation = zone?.translations[language];
        return (
          <fieldset key={language} className="flex flex-col gap-3">
            <legend className="mb-1 text-lg font-semibold">{languages(language)}</legend>
            <Field
              id={`${prefix}-name-${language}`}
              name={`name${suffix}`}
              lang={language}
              label={t('product.name', { language: languages(language) })}
              hint={language === 'en' ? undefined : t('product.nameOptional')}
              defaultValue={value(`name${suffix}`)}
              maxLength={NAME_MAX}
              required={language === 'en'}
              autoComplete="off"
              error={error(`name${suffix}`)}
            />
            <Field
              id={`${prefix}-neighborhoods-${language}`}
              name={`neighborhoods${suffix}`}
              lang={language}
              label={t('zones.neighborhoods', { language: languages(language) })}
              hint={t('zones.neighborhoodsHint')}
              defaultValue={value(`neighborhoods${suffix}`)}
              maxLength={NEIGHBORHOODS_MAX}
              autoComplete="off"
              error={error(`neighborhoods${suffix}`, NEIGHBORHOODS_MAX)}
            />
            {language !== 'en' && (
              <label className="flex min-h-12 items-center gap-3">
                <input
                  type="checkbox"
                  name={`reviewed${suffix}`}
                  defaultChecked={checked(`reviewed${suffix}`, translation ? !translation.needsReview : false)}
                  className="size-6 shrink-0 accent-primary"
                />
                {t('product.reviewed', { language: languages(language) })}
              </label>
            )}
          </fieldset>
        );
      })}
      <div className="grid grid-cols-1 gap-4 min-[360px]:grid-cols-2">
        <Field
          id={`${prefix}-fee`}
          name="fee"
          label={t('zones.fee')}
          hint={t('product.priceHint')}
          defaultValue={value('fee')}
          inputMode="decimal"
          maxLength={20}
          required
          autoComplete="off"
          error={error('fee')}
        />
        <Field
          id={`${prefix}-minimum`}
          name="minimumOrder"
          label={t('zones.minimumOrder')}
          hint={t('zones.minimumHint')}
          defaultValue={value('minimumOrder')}
          inputMode="decimal"
          maxLength={20}
          required
          autoComplete="off"
          error={error('minimumOrder')}
        />
      </div>
      <Field
        id={`${prefix}-free-delivery`}
        name="freeDelivery"
        label={t('zones.freeDelivery')}
        hint={t('zones.freeDeliveryHint')}
        defaultValue={value('freeDelivery')}
        inputMode="decimal"
        maxLength={20}
        autoComplete="off"
        error={error('freeDelivery')}
      />
      <label className="flex min-h-12 items-center gap-3">
        <input
          type="checkbox"
          name="active"
          defaultChecked={checked('active', zone ? zone.isActive : true)}
          className="size-6 shrink-0 accent-primary"
        />
        {t('zones.active')}
      </label>
      <details open={moreOpen} className="group border-t border-outline-variant">
        <summary className={disclosure}>
          {t('zones.more')}
          <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-4 pb-2">
          <Field
            id={`${prefix}-aliases`}
            name="aliases"
            label={t('product.aliases')}
            hint={t('zones.aliasesHint')}
            defaultValue={value('aliases')}
            maxLength={ZONE_ALIASES_MAX}
            autoComplete="off"
            error={error('aliases', ZONE_ALIASES_MAX)}
          />
          <div className="flex flex-col gap-1">
            <label htmlFor={`${prefix}-notes`} className="font-semibold">
              {t('zones.notes')}
            </label>
            <p id={`${prefix}-notes-hint`} className="text-sm text-on-surface-variant">
              {t('zones.notesHint')}
            </p>
            {error('notes', NOTES_MAX) && (
              <p id={`${prefix}-notes-error`} className="font-semibold text-error">
                {error('notes', NOTES_MAX)}
              </p>
            )}
            <textarea
              id={`${prefix}-notes`}
              name="notes"
              rows={3}
              maxLength={NOTES_MAX}
              defaultValue={value('notes')}
              aria-invalid={error('notes', NOTES_MAX) ? true : undefined}
              aria-describedby={`${prefix}-notes-hint${error('notes', NOTES_MAX) ? ` ${prefix}-notes-error` : ''}`}
              className={inputField}
            />
          </div>
          <Field
            id={`${prefix}-slug`}
            name="slug"
            label={t('product.slug')}
            hint={t('product.slugHint')}
            defaultValue={value('slug')}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            maxLength={SLUG_MAX}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            translate="no"
            error={error('slug', SLUG_MAX)}
          />
          <Field
            id={`${prefix}-sort`}
            name="sortOrder"
            label={t('product.sortOrder')}
            hint={t('product.sortOrderHint')}
            defaultValue={value('sortOrder')}
            inputMode="numeric"
            pattern="[0-9]{0,5}"
            maxLength={5}
            autoComplete="off"
            error={error('sortOrder')}
          />
        </div>
      </details>
      <SubmitButton className={zone ? outlineButton : primaryButton} sending={t('sending')}>
        {zone ? t('zones.save') : t('zones.create')}
      </SubmitButton>
    </form>
  );
}
