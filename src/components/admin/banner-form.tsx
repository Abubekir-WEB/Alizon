import { getLocale, getTranslations } from 'next-intl/server';
import { saveBannerAction } from '@/actions/admin/banners';
import { inputField, primaryButton } from '@/components/ui/styles';
import {
  addisInputValue,
  BANNER_OCCASIONS,
  BANNER_PLACEMENTS,
  BANNER_THEMES,
  type CalendarWords,
  calendarLines,
} from '@/lib/banners';
import { type AdminBanner, ALT_MAX, BUTTON_MAX, type LinkOption, SUBTITLE_MAX, TITLE_MAX } from '@/server/admin/banners';
import { CalendarLines } from './calendar-lines';
import { Field } from './field';
import { Notice } from './notice';
import { fieldProblem, problemValues, queryCode, typedValue } from './query';
import { SubmitButton } from './submit-button';

type SearchParams = Record<string, string | string[] | undefined>;

const LANGUAGES = [
  ['en', 'En'],
  ['am', 'Am'],
  ['om', 'Om'],
] as const;
const LINK_KINDS = ['none', 'category', 'product', 'collection'] as const;
/** Swatch of each theme beside its name (colors only in globals.css). */
const SWATCH = { coffee: 'bg-coffee', indigo: 'bg-indigo', teff: 'bg-teff', sky: 'bg-sky' } as const;

/**
 * A banner's form (staff and the owner): occasion, place, colors, priority,
 * times on the Addis Ababa clock with both calendars below, the optional
 * holiday delivery date, the link, and the text in each language. Works
 * without JavaScript; a refused save opens the page again with the problems
 * and what was typed.
 */
export async function BannerForm({
  banner,
  categories,
  products,
  params,
  words,
}: {
  banner: AdminBanner | null;
  categories: LinkOption[];
  products: LinkOption[];
  params: SearchParams;
  words: CalendarWords;
}) {
  const t = await getTranslations('Admin');
  const languages = await getTranslations('LanguageNames');
  const locale = await getLocale();
  const refused = params.form === 'banner';
  const problem = refused ? queryCode(params, 'problem', ['failed', 'not_allowed']) : undefined;
  const text = (l: 'en' | 'am' | 'om') => banner?.texts[l];
  const saved: Record<string, string> = {
    occasion: banner?.occasion ?? '',
    placement: banner?.placement ?? 'home_hero',
    theme: banner?.theme ?? 'teff',
    priority: String(banner?.priority ?? 0),
    startsAt: banner ? addisInputValue(banner.startsAt) : '',
    endsAt: banner ? addisInputValue(banner.endsAt) : '',
    deliverBy: banner?.deliverBy ?? '',
    linkKind: banner?.linkCategoryId ? 'category' : banner?.linkProductId ? 'product' : banner?.linkQuery !== null && banner?.linkQuery !== undefined ? 'collection' : 'none',
    linkCategoryId: banner?.linkCategoryId ? String(banner.linkCategoryId) : '',
    linkProductId: banner?.linkProductId ? String(banner.linkProductId) : '',
    linkQuery: banner?.linkQuery !== null && banner?.linkQuery !== undefined ? `/products${banner.linkQuery ? `?${banner.linkQuery}` : ''}` : '',
    ...Object.fromEntries(
      LANGUAGES.flatMap(([l, s]) => [
        [`title${s}`, text(l)?.title ?? ''],
        [`subtitle${s}`, text(l)?.subtitle ?? ''],
        [`button${s}`, text(l)?.buttonText ?? ''],
        [`alt${s}`, text(l)?.imageAlt ?? ''],
      ]),
    ),
  };
  const checks: Record<string, boolean> = {
    reviewedAm: text('am') ? !text('am')?.needsReview : false,
    reviewedOm: text('om') ? !text('om')?.needsReview : false,
  };
  const value = (field: string) => (refused ? (typedValue(params, field) ?? saved[field]) : saved[field]);
  const checked = (field: string) => {
    const typed = refused ? typedValue(params, field) : undefined;
    return typed === undefined ? checks[field] : typed === 'on';
  };
  const error = (field: string, max = TITLE_MAX) => {
    if (!refused) return undefined;
    const code = fieldProblem(params, field);
    return code && t(`problems.${code}`, problemValues('other', max));
  };
  const select = (id: string, name: string, label: string, options: { value: string; label: string }[], hint?: string, errorField = name) => {
    const problemText = error(errorField);
    const describedBy = [hint ? `${id}-hint` : '', problemText ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined;
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="font-semibold">
          {label}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-sm text-on-surface-variant">
            {hint}
          </p>
        )}
        {problemText && (
          <p id={`${id}-error`} className="font-semibold text-error">
            {problemText}
          </p>
        )}
        <select id={id} name={name} defaultValue={value(name)} aria-invalid={problemText ? true : undefined} aria-describedby={describedBy} className={inputField}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    );
  };
  const dateField = (field: 'startsAt' | 'endsAt') => (
    <div className="flex flex-col gap-1">
      <Field
        id={`banner-${field}`}
        name={field}
        type="datetime-local"
        label={t(`banners.form.${field}`)}
        hint={t('banners.form.timeHint')}
        defaultValue={value(field)}
        required
        error={error(field)}
      />
      <CalendarLines inputId={`banner-${field}`} locale={locale} words={words} initial={calendarLines(value(field) ?? '', locale, words)} />
    </div>
  );
  const option = (o: LinkOption) => ({ value: String(o.id), label: o.isActive ? o.name : t('banners.form.hiddenOption', { name: o.name }) });

  return (
    <form action={saveBannerAction} className="flex flex-col gap-6" data-testid="banner-form">
      <input type="hidden" name="locale" value={locale} />
      {banner && <input type="hidden" name="id" value={banner.id} />}
      {refused && <Notice tone="problem">{problem === 'failed' ? t('problems.failed') : problem ? t('banners.problem.not_allowed') : t('banners.fixBelow')}</Notice>}

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-lg font-semibold">{t('banners.form.what')}</legend>
        {select(
          'banner-occasion',
          'occasion',
          t('banners.form.occasion'),
          [{ value: '', label: t('banners.form.chooseOccasion') }, ...BANNER_OCCASIONS.map((o) => ({ value: o, label: t(`banners.occasions.${o}`) }))],
          t('banners.form.moonHint'),
        )}
        {select(
          'banner-placement',
          'placement',
          t('banners.form.placement'),
          BANNER_PLACEMENTS.map((p) => ({ value: p, label: t(`banners.placements.${p}`) })),
          t('banners.form.placementHint'),
        )}
        <fieldset className="flex flex-col">
          <legend className="mb-1 font-semibold">{t('banners.form.theme')}</legend>
          {BANNER_THEMES.map((theme) => (
            <label key={theme} className="flex min-h-12 items-center gap-3">
              <input type="radio" name="theme" value={theme} defaultChecked={value('theme') === theme} className="size-6 shrink-0 accent-primary" />
              <span aria-hidden="true" className={`size-8 shrink-0 rounded-md border border-outline ${SWATCH[theme]}`} />
              {t(`banners.themes.${theme}`)}
            </label>
          ))}
        </fieldset>
        <Field
          id="banner-priority"
          name="priority"
          label={t('banners.form.priority')}
          hint={t('banners.form.priorityHint')}
          defaultValue={value('priority')}
          inputMode="numeric"
          pattern="[0-9]{1,3}"
          maxLength={3}
          autoComplete="off"
          error={error('priority')}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-lg font-semibold">{t('banners.form.when')}</legend>
        {dateField('startsAt')}
        {dateField('endsAt')}
        <Field
          id="banner-deliver-by"
          name="deliverBy"
          type="date"
          label={t('banners.form.deliverBy')}
          hint={t('banners.form.deliverByHint')}
          defaultValue={value('deliverBy')}
          error={error('deliverBy')}
        />
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-lg font-semibold">{t('banners.form.link')}</legend>
        {error('link') && (
          <p id="banner-link-error" className="font-semibold text-error">
            {error('link')}
          </p>
        )}
        <fieldset className="flex flex-col" aria-describedby={error('link') ? 'banner-link-error' : undefined}>
          <legend className="sr-only">{t('banners.form.linkKind')}</legend>
          {LINK_KINDS.map((kind) => (
            <label key={kind} className="flex min-h-12 items-center gap-3">
              <input type="radio" name="linkKind" value={kind} defaultChecked={value('linkKind') === kind} className="size-6 shrink-0 accent-primary" />
              {t(`banners.form.linkKinds.${kind}`)}
            </label>
          ))}
        </fieldset>
        {select('banner-link-category', 'linkCategoryId', t('banners.form.linkCategory'), [{ value: '', label: t('banners.form.chooseCategory') }, ...categories.map(option)], undefined, 'linkCategory')}
        {select('banner-link-product', 'linkProductId', t('banners.form.linkProduct'), [{ value: '', label: t('banners.form.chooseProduct') }, ...products.map(option)], undefined, 'linkProduct')}
        <Field
          id="banner-link-query"
          name="linkQuery"
          label={t('banners.form.linkQuery')}
          hint={t('banners.form.linkQueryHint')}
          defaultValue={value('linkQuery')}
          maxLength={500}
          autoComplete="off"
          spellCheck={false}
        />
      </fieldset>

      {LANGUAGES.map(([language, suffix]) => (
        <fieldset key={language} className="flex flex-col gap-4">
          <legend className="mb-2 text-lg font-semibold">{t('banners.form.texts', { language: languages(language) })}</legend>
          {language !== 'en' && <p className="text-sm text-on-surface-variant">{t('banners.form.textOptional')}</p>}
          <Field
            id={`banner-title-${language}`}
            name={`title${suffix}`}
            lang={language}
            label={t('banners.form.title')}
            defaultValue={value(`title${suffix}`)}
            maxLength={TITLE_MAX}
            required={language === 'en'}
            autoComplete="off"
            error={error(`title${suffix}`)}
          />
          <Field
            id={`banner-subtitle-${language}`}
            name={`subtitle${suffix}`}
            lang={language}
            label={t('banners.form.subtitle')}
            defaultValue={value(`subtitle${suffix}`)}
            maxLength={SUBTITLE_MAX}
            autoComplete="off"
            error={error(`subtitle${suffix}`, SUBTITLE_MAX)}
          />
          <Field
            id={`banner-button-${language}`}
            name={`button${suffix}`}
            lang={language}
            label={t('banners.form.button')}
            hint={t('banners.form.buttonHint')}
            defaultValue={value(`button${suffix}`)}
            maxLength={BUTTON_MAX}
            autoComplete="off"
            error={error(`button${suffix}`, BUTTON_MAX)}
          />
          <Field
            id={`banner-alt-${language}`}
            name={`alt${suffix}`}
            lang={language}
            label={t('banners.form.alt')}
            hint={t('banners.form.altHint')}
            defaultValue={value(`alt${suffix}`)}
            maxLength={ALT_MAX}
            autoComplete="off"
            error={error(`alt${suffix}`, ALT_MAX)}
          />
          {language !== 'en' && (
            <label className="flex min-h-12 items-center gap-3">
              <input type="checkbox" name={`reviewed${suffix}`} defaultChecked={checked(`reviewed${suffix}`)} className="size-6 shrink-0 accent-primary" />
              {t('banners.form.reviewed', { language: languages(language) })}
            </label>
          )}
        </fieldset>
      ))}

      <p className="text-sm text-on-surface-variant">{t('banners.form.saveNote')}</p>
      <SubmitButton className={primaryButton} sending={t('sending')}>
        {banner ? t('banners.form.save') : t('banners.form.create')}
      </SubmitButton>
    </form>
  );
}
