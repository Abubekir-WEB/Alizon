import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { Locale } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { bannerAction } from '@/actions/admin/banners';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { BannerForm } from '@/components/admin/banner-form';
import { BannerStatus, BothCalendars, calendarWords } from '@/components/admin/banner-parts';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { PhotoInput } from '@/components/admin/photo-input';
import { queryCode } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { PageMain } from '@/components/shop/page-main';
import { SeasonalBanner } from '@/components/shop/seasonal-banner';
import { ChevronDownIcon } from '@/components/ui/icons';
import { dangerButton, outlineButton, primaryButton, textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import { BANNER_OVERRIDES, NEXT_YEAR_RULE, pickText } from '@/lib/banners';
import { type AdminBanner, getAdminBanner, listProductOptions } from '@/server/admin/banners';
import { listCategoryOptions } from '@/server/admin/catalog';
import { can } from '@/server/admin/permissions';
import { MAX_UPLOAD_BYTES } from '@/server/images/process';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('banners.title') };
}

const DONE = ['created', 'saved', 'approve', 'send_back', 'override', 'archive', 'copied', 'photo', 'remove_photo'] as const;
const ACTION_PROBLEMS = ['not_allowed', 'ended', 'no_date', 'failed'] as const;
const PHOTO_PROBLEMS = ['image_type', 'image_too_large', 'image_missing', 'image_storage', 'failed', 'not_allowed'] as const;
const sectionClass = 'flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4';
const disclosure =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary [&::-webkit-details-marker]:hidden';

/**
 * One seasonal banner: its status, a preview in each language, the owner's
 * decision (approve, send back, force on or off), the form, the picture, copy
 * to next year and archive. The server checks the role again for every form.
 */
export default async function AdminBannerPage({ params, searchParams }: PageProps<'/[locale]/admin/banners/[id]'>) {
  const admin = await requireAdmin('banners.edit');
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id)) notFound();
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const context = { ...(await adminContext()), locale };
  const banner = await getAdminBanner({ id }, context);
  if (!banner) notFound();
  const query = await searchParams;
  const owner = can(admin.role, 'banners.approve');
  const archived = banner.status === 'archived';
  const [categories, products, words] = await Promise.all([
    archived ? [] : listCategoryOptions({}, context),
    archived ? [] : listProductOptions({}, context),
    calendarWords(),
  ]);
  const done = queryCode(query, 'done', DONE);
  const problem = query.form === 'actions' ? queryCode(query, 'problem', ACTION_PROBLEMS) : undefined;
  const title = pickText(banner.texts, locale)?.title ?? '';
  const nextYear = NEXT_YEAR_RULE[banner.occasion];
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="id" value={banner.id} />
    </>
  );

  return (
    <>
      <AdminHeader admin={admin} path={`/admin/banners/${banner.id}`} />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <Link href="/admin/banners" className={`${textLink} self-start`}>
          {t('banners.back')}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-primary-container wrap-anywhere">{title}</h1>
          <BannerStatus status={banner.displayStatus} />
        </div>
        <p className="text-sm text-on-surface-variant">
          {t(`banners.statusHint.${banner.displayStatus}`)}{' '}
          {banner.createdByName && t('banners.createdBy', { name: banner.createdByName })}{' '}
          {banner.approvedByName && banner.approvedAt && t('banners.approvedBy', { name: banner.approvedByName })}
        </p>
        {done && <Notice tone="done">{t(`banners.done.${done}`)}</Notice>}
        {problem && <Notice tone="problem">{problem === 'failed' ? t('problems.failed') : t(`banners.problem.${problem}`)}</Notice>}
        {banner.reviewNote && banner.status === 'draft' && <Notice tone="problem">{t('banners.sentBack', { note: banner.reviewNote })}</Notice>}
        {banner.override !== 'none' && <p className="font-semibold">{t(`banners.forced.${banner.override}`)}</p>}

        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="font-semibold">{t('banners.form.startsAt')}</dt>
          <dd>
            <BothCalendars instant={banner.startsAt} locale={locale} words={words} />
          </dd>
          <dt className="font-semibold">{t('banners.form.endsAt')}</dt>
          <dd>
            <BothCalendars instant={banner.endsAt} locale={locale} words={words} />
          </dd>
          <dt className="font-semibold">{t('banners.form.placement')}</dt>
          <dd>{t(`banners.placements.${banner.placement}`)}</dd>
        </dl>

        <Preview banner={banner} />

        {owner && !archived && (
          <section className={sectionClass} aria-labelledby="decision-heading">
            <h2 id="decision-heading" className="text-lg font-semibold">
              {t('banners.decision')}
            </h2>
            {banner.status === 'draft' && (
              <form action={bannerAction} className="flex flex-col gap-2">
                {hidden}
                <p className="text-sm text-on-surface-variant">{t('banners.approveHint')}</p>
                <SubmitButton className={primaryButton} sending={t('sending')} name="do" value="approve">
                  {t('banners.approve')}
                </SubmitButton>
              </form>
            )}
            <details className="group border-t border-outline-variant">
              <summary className={disclosure}>
                {t('banners.sendBack')}
                <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
              </summary>
              <form action={bannerAction} className="flex flex-col gap-3 pb-2">
                {hidden}
                <Field id="banner-note" name="note" label={t('banners.note')} maxLength={300} autoComplete="off" />
                <SubmitButton className={outlineButton} sending={t('sending')} name="do" value="send_back">
                  {t('banners.sendBack')}
                </SubmitButton>
              </form>
            </details>
            <form action={bannerAction} className="flex flex-col gap-2 border-t border-outline-variant pt-2">
              {hidden}
              <fieldset className="flex flex-col">
                <legend className="mb-1 font-semibold">{t('banners.override')}</legend>
                {BANNER_OVERRIDES.map((value) => (
                  <label key={value} className="flex min-h-12 items-center gap-3">
                    <input type="radio" name="override" value={value} defaultChecked={banner.override === value} className="size-6 shrink-0 accent-primary" />
                    {t(`banners.overrides.${value}`)}
                  </label>
                ))}
              </fieldset>
              <SubmitButton className={outlineButton} sending={t('sending')} name="do" value="override">
                {t('banners.overrideSave')}
              </SubmitButton>
            </form>
          </section>
        )}

        {!archived && (
          <section className={sectionClass} aria-labelledby="edit-heading">
            <h2 id="edit-heading" className="text-lg font-semibold">
              {t('banners.edit')}
            </h2>
            <BannerForm banner={banner} categories={categories} products={products} params={query} words={words} />
          </section>
        )}

        {!archived && <PhotoSection banner={banner} query={query} locale={locale} />}

        {nextYear && (
          <form action={bannerAction} className={sectionClass}>
            {hidden}
            <h2 className="text-lg font-semibold">{t('banners.copy')}</h2>
            <p className="text-sm text-on-surface-variant">{t('banners.copyHint', { calendar: t(`banners.copyCalendar.${nextYear}`) })}</p>
            <SubmitButton className={outlineButton} sending={t('sending')} name="do" value="copy">
              {t('banners.copy')}
            </SubmitButton>
          </form>
        )}

        {!archived && (
          <details className={`${sectionClass} group`}>
            <summary className={disclosure}>
              {t('banners.archive')}
              <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <form action={bannerAction} className="flex flex-col gap-2 pb-2">
              {hidden}
              <p>{t('banners.archiveHint')}</p>
              <SubmitButton className={dangerButton} sending={t('sending')} name="do" value="archive">
                {t('banners.archive')}
              </SubmitButton>
            </form>
          </details>
        )}
      </PageMain>
    </>
  );
}

/** The real shop component, in each language (a language without text shows English, as in the shop). */
async function Preview({ banner }: { banner: AdminBanner }) {
  const t = await getTranslations('Admin');
  const languages = await getTranslations('LanguageNames');
  return (
    <section className={sectionClass} aria-labelledby="preview-heading">
      <h2 id="preview-heading" className="text-lg font-semibold">
        {t('banners.preview')}
      </h2>
      <p className="text-sm text-on-surface-variant">{t('banners.previewIntro')}</p>
      {routing.locales.map((language) => {
        const text = pickText(banner.texts, language);
        if (!text) return null;
        return (
          <div key={language} className="flex flex-col gap-1">
            <h3 className="font-semibold">
              {text.lang === language ? languages(language) : t('banners.previewFallback', { language: languages(language) })}
            </h3>
            <SeasonalBanner
              id={banner.id}
              placement={banner.placement}
              theme={banner.theme}
              text={text}
              href={banner.linkHref}
              imageKey={banner.imageKey}
              headingLevel={4}
              key={language}
            />
          </div>
        );
      })}
    </section>
  );
}

async function PhotoSection({ banner, query, locale }: { banner: AdminBanner; query: Record<string, string | string[] | undefined>; locale: Locale }) {
  const t = await getTranslations('Admin');
  const problem = query.form === 'photo' ? queryCode(query, 'problem', PHOTO_PROBLEMS) : undefined;
  const maxMegabytes = MAX_UPLOAD_BYTES / (1024 * 1024);
  const textOnly = banner.placement === 'cart' || banner.placement === 'checkout_side';
  return (
    <section className={sectionClass} aria-labelledby="photo-heading">
      <h2 id="photo-heading" className="text-lg font-semibold">
        {t('banners.photo')}
      </h2>
      {textOnly && <p className="text-sm text-on-surface-variant">{t('banners.photoTextOnly')}</p>}
      {!banner.imageKey && <p className="text-sm text-on-surface-variant">{t('banners.photoNone')}</p>}
      {problem && (
        <Notice tone="problem">
          {problem === 'not_allowed' ? t('banners.problem.not_allowed') : t(`product.photoProblem.${problem}`, { max: maxMegabytes })}
        </Notice>
      )}
      <form action="/api/admin/images" method="post" encType="multipart/form-data" className="flex flex-col gap-3">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="bannerId" value={banner.id} />
        <PhotoInput
          id="banner-photo-file"
          label={banner.imageKey ? t('banners.photoReplace') : t('banners.photoAdd')}
          hint={t('banners.photoHint', { max: maxMegabytes })}
          shrinking={t('product.photoShrinking')}
        />
        <button type="submit" className={outlineButton}>
          {t('banners.photoUpload')}
        </button>
      </form>
      {banner.imageKey && (
        <form action={bannerAction}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="id" value={banner.id} />
          <SubmitButton className={textLink} sending={t('sending')} name="do" value="remove_photo">
            {t('banners.photoRemove')}
          </SubmitButton>
        </form>
      )}
    </section>
  );
}
