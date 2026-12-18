import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { Locale } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { adjustStockAction, productStateAction, removeExtraPhotoAction, removePhotoAction } from '@/actions/admin/catalog';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { PhotoInput } from '@/components/admin/photo-input';
import { ProductForm } from '@/components/admin/product-form';
import { fieldProblem, problemValues, queryCode, typedValue } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { PageMain } from '@/components/shop/page-main';
import { BasketIcon, ChevronDownIcon } from '@/components/ui/icons';
import { SizeText } from '@/components/ui/size-text';
import { dangerButton, inputField, outlineButton, primaryButton, textLink } from '@/components/ui/styles';
import { type DeliveryTranslate, momentText } from '@/i18n/delivery-text';
import { Link } from '@/i18n/navigation';
import { localDate } from '@/lib/addis-time';
import { productImage } from '@/lib/image-url';
import { formatEtb } from '@/lib/money';
import { can } from '@/server/admin/permissions';
import { type AdminProduct, getAdminProduct, listCategoryOptions } from '@/server/admin/catalog';
import { MAX_EXTRA_PHOTOS } from '@/server/admin/product-photos';
import { MAX_UPLOAD_BYTES } from '@/server/images/process';
import { STOCK_REASONS } from '@/server/admin/stock';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('product.title') };
}

const DONE = ['created', 'saved', 'stock', 'photo', 'photo_removed', 'hide', 'show', 'delete', 'restore'] as const;
const PHOTO_PROBLEMS = [
  'image_type',
  'image_too_large',
  'image_missing',
  'image_storage',
  'failed',
  'not_found',
  'too_many_photos',
  'main_photo_first',
] as const;
const sectionClass = 'flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4';
const disclosure =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary [&::-webkit-details-marker]:hidden';

/**
 * One product. The owner edits it, its photo and whether the shop shows it;
 * staff see it and change its stock (with a reason). The server checks the
 * role again for every form.
 */
export default async function AdminProductPage({ params, searchParams }: PageProps<'/[locale]/admin/products/[id]'>) {
  const admin = await requireAdmin('stock.adjust');
  const { id } = await params;
  if (!/^\d{1,10}$/.test(id)) notFound();
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const context = { ...(await adminContext()), locale };
  const product = await getAdminProduct({ id }, context);
  if (!product) notFound();
  const owner = can(admin.role, 'catalog.manage');
  const categories = owner ? await listCategoryOptions({}, context) : [];
  const query = await searchParams;
  const done = queryCode(query, 'done', DONE);
  const name = product.translations[locale]?.name ?? product.translations.en?.name ?? product.slug;
  const doneText: Record<(typeof DONE)[number], string> = {
    created: t('product.done.created'),
    saved: t('product.done.saved'),
    stock: t('stock.done'),
    photo: t('product.done.photo'),
    photo_removed: t('product.done.photoRemoved'),
    hide: t('product.done.hide'),
    show: t('product.done.show'),
    delete: t('product.done.delete'),
    restore: t('product.done.restore'),
  };

  return (
    <>
      <AdminHeader admin={admin} path={`/admin/products/${product.id}`} />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <Link href="/admin/products" className={`${textLink} self-start`}>
          {t('product.back')}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-primary-container wrap-anywhere">{name}</h1>
          <StateBadge product={product} labels={{ hidden: t('products.hidden'), deleted: t('products.deleted') }} />
        </div>
        {done && <Notice tone="done">{doneText[done]}</Notice>}
        {product.deleted && <Notice tone="problem">{t('product.deletedNotice')}</Notice>}

        {!owner && (
          <section className={sectionClass}>
            <p>
              <SizeText value={product.sizeValue} unit={product.sizeUnit} /> ·{' '}
              <span className="tabular-nums">{formatEtb(product.priceSantim)}</span>
            </p>
            <p className="text-sm text-on-surface-variant">{t('product.staffNote')}</p>
          </section>
        )}

        <StockSection product={product} query={query} locale={locale} today={localDate(new Date())} delivery={delivery} />

        {owner && !product.deleted && (
          <>
            <PhotoSection product={product} query={query} locale={locale} />
            <section className={sectionClass} aria-labelledby="edit-heading">
              <h2 id="edit-heading" className="text-lg font-semibold">
                {t('product.edit')}
              </h2>
              <ProductForm product={product} categories={categories} params={query} />
            </section>
          </>
        )}
        {owner && <StateSection product={product} query={query} locale={locale} />}
      </PageMain>
    </>
  );
}

function StateBadge({ product, labels }: { product: AdminProduct; labels: { hidden: string; deleted: string } }) {
  if (product.deleted) {
    return <span className="rounded-md border-2 border-error px-2 text-sm font-semibold text-error">{labels.deleted}</span>;
  }
  if (!product.isActive) {
    return <span className="rounded-md border-2 border-outline px-2 text-sm font-semibold">{labels.hidden}</span>;
  }
  return null;
}

type SectionProps = {
  product: AdminProduct;
  query: Record<string, string | string[] | undefined>;
  locale: Locale;
};

async function StockSection({
  product,
  query,
  locale,
  today,
  delivery,
}: SectionProps & { today: string; delivery: DeliveryTranslate }) {
  const t = await getTranslations('Admin');
  const refused = query.form === 'stock';
  const problem = refused ? queryCode(query, 'problem', ['not_counted', 'failed']) : undefined;
  const error = (field: string, max = 500) => {
    if (!refused) return undefined;
    const code = fieldProblem(query, field);
    return code && t(`problems.${code}`, problemValues('other', max));
  };
  const typed = (field: string) => (refused ? typedValue(query, field) : undefined);
  const mode = typed('mode') ?? 'add';
  return (
    <section className={sectionClass} aria-labelledby="stock-heading">
      <h2 id="stock-heading" className="text-lg font-semibold">
        {t('stock.title')}
      </h2>
      <p className="text-xl font-semibold tabular-nums" data-testid="stock-now">
        {product.stockQuantity === null ? t('stock.notCounted') : t('stock.now', { count: product.stockQuantity })}
      </p>
      {problem && <Notice tone="problem">{problem === 'failed' ? t('problems.failed') : t('stock.notCountedProblem')}</Notice>}
      {product.stockQuantity !== null && !product.deleted && (
        <details open={refused || undefined} className="group">
          <summary className={disclosure}>
            {t('stock.change')}
            <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <form action={adjustStockAction} className="flex flex-col gap-4 pb-2">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="productId" value={product.id} />
            <fieldset className="flex flex-col">
              <legend className="mb-1 font-semibold">{t('stock.how')}</legend>
              {(['add', 'remove', 'set'] as const).map((value) => (
                <label key={value} className="flex min-h-12 items-center gap-3">
                  <input type="radio" name="mode" value={value} defaultChecked={mode === value} className="size-6 shrink-0 accent-primary" />
                  {t(`stock.mode.${value}`)}
                </label>
              ))}
            </fieldset>
            <Field
              id="stock-amount"
              name="amount"
              label={t('stock.amount')}
              defaultValue={typed('amount')}
              inputMode="numeric"
              pattern="[0-9]{1,6}"
              maxLength={6}
              required
              autoComplete="off"
              error={error('amount')}
            />
            <div className="flex flex-col gap-1">
              <label htmlFor="stock-reason" className="font-semibold">
                {t('stock.reason')}
              </label>
              {error('reason') && (
                <p id="stock-reason-error" className="font-semibold text-error">
                  {error('reason')}
                </p>
              )}
              <select
                id="stock-reason"
                name="reason"
                required
                defaultValue={typed('reason') ?? ''}
                aria-invalid={error('reason') ? true : undefined}
                aria-describedby={error('reason') ? 'stock-reason-error' : undefined}
                className={inputField}
              >
                <option value="">{t('stock.chooseReason')}</option>
                {STOCK_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {t(`reasons.${reason}`)}
                  </option>
                ))}
              </select>
            </div>
            <Field
              id="stock-note"
              name="note"
              label={t('stock.note')}
              hint={t('stock.noteHint')}
              defaultValue={typed('note')}
              maxLength={500}
              autoComplete="off"
              error={error('note')}
            />
            <SubmitButton className={outlineButton} sending={t('sending')}>
              {t('stock.save')}
            </SubmitButton>
          </form>
        </details>
      )}
      {product.stockHistory.length > 0 && (
        <>
          <h3 className="font-semibold">{t('stock.history')}</h3>
          <ol className="flex flex-col gap-2">
            {product.stockHistory.map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="border-l-2 border-outline-variant pl-3">
                <p>
                  <span className="font-semibold tabular-nums">{entry.change > 0 ? `+${entry.change}` : entry.change}</span>{' '}
                  {t('stock.historyLine', { after: entry.quantityAfter, reason: t(`reasons.${entry.reason as (typeof STOCK_REASONS)[number]}`), name: entry.adminName })}
                </p>
                {entry.note && <p className="text-sm italic">{entry.note}</p>}
                <p className="text-sm text-on-surface-variant">{momentText(delivery, locale, new Date(entry.at), today)}</p>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}

async function PhotoSection({ product, query, locale }: SectionProps) {
  const t = await getTranslations('Admin');
  const problem = query.form === 'photo' ? queryCode(query, 'problem', PHOTO_PROBLEMS) : undefined;
  const photo = product.imageKey ? productImage(product.imageKey) : null;
  const maxMegabytes = MAX_UPLOAD_BYTES / (1024 * 1024);
  return (
    <section className={sectionClass} aria-labelledby="photo-heading">
      <h2 id="photo-heading" className="text-lg font-semibold">
        {t('product.photo')}
      </h2>
      <div className="flex size-40 items-center justify-center overflow-hidden rounded-md bg-surface-container-low text-on-surface-variant">
        {photo ? (
          // eslint-disable-next-line @next/next/no-img-element -- already a sized WebP file
          <img src={photo.src} width={160} height={160} alt={t('product.photoAlt')} className="size-full object-contain" />
        ) : (
          <BasketIcon className="size-14" />
        )}
      </div>
      {problem && <Notice tone="problem">{t(`product.photoProblem.${problem}`, { max: maxMegabytes })}</Notice>}
      <form action="/api/admin/images" method="post" encType="multipart/form-data" className="flex flex-col gap-3">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="productId" value={product.id} />
        <PhotoInput
          id="photo-file"
          label={photo ? t('product.photoReplace') : t('product.photoAdd')}
          hint={t('product.photoHint', { max: maxMegabytes })}
          shrinking={t('product.photoShrinking')}
        />
        <button type="submit" className={outlineButton}>
          {t('product.photoUpload')}
        </button>
      </form>
      {photo && (
        <form action={removePhotoAction}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="productId" value={product.id} />
          <SubmitButton className={textLink} sending={t('sending')}>
            {t('product.photoRemove')}
          </SubmitButton>
        </form>
      )}
      {photo && (
        <>
          <h3 className="mt-2 font-semibold">{t('product.morePhotos', { max: MAX_EXTRA_PHOTOS })}</h3>
          {product.extraPhotos.length > 0 && (
            <ul className="flex flex-wrap gap-3">
              {product.extraPhotos.map((extra, index) => (
                <li key={extra.id} className="flex flex-col items-center">
                  <div className="flex size-24 items-center justify-center overflow-hidden rounded-md bg-surface-container-low">
                    {/* eslint-disable-next-line @next/next/no-img-element -- already a sized WebP file */}
                    <img
                      src={productImage(extra.imageKey).src}
                      width={96}
                      height={96}
                      alt={t('product.morePhotoAlt', { number: index + 2 })}
                      className="size-full object-contain"
                    />
                  </div>
                  <form action={removeExtraPhotoAction}>
                    <input type="hidden" name="locale" value={locale} />
                    <input type="hidden" name="productId" value={product.id} />
                    <input type="hidden" name="photoId" value={extra.id} />
                    <SubmitButton className={textLink} sending={t('sending')}>
                      {t('product.morePhotoRemove', { number: index + 2 })}
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
          {product.extraPhotos.length < MAX_EXTRA_PHOTOS && (
            <form action="/api/admin/images" method="post" encType="multipart/form-data" className="flex flex-col gap-3">
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="productId" value={product.id} />
              <input type="hidden" name="extra" value="1" />
              <PhotoInput
                id="extra-photo-file"
                label={t('product.morePhotoAdd')}
                hint={t('product.photoHint', { max: maxMegabytes })}
                shrinking={t('product.photoShrinking')}
              />
              <button type="submit" className={outlineButton}>
                {t('product.photoUpload')}
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}

async function StateSection({ product, query, locale }: SectionProps) {
  const t = await getTranslations('Admin');
  const problem = query.form === 'state' ? queryCode(query, 'problem', ['not_allowed', 'failed']) : undefined;
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="id" value={product.id} />
    </>
  );
  return (
    <section className={sectionClass} aria-labelledby="state-heading">
      <h2 id="state-heading" className="text-lg font-semibold">
        {t('product.state')}
      </h2>
      {problem && (
        <Notice tone="problem">{problem === 'failed' ? t('problems.failed') : t('product.stateNotAllowed')}</Notice>
      )}
      {product.deleted ? (
        <form action={productStateAction} className="flex flex-col gap-2">
          {hidden}
          <p className="text-sm text-on-surface-variant">{t('product.restoreHint')}</p>
          <SubmitButton className={primaryButton} sending={t('sending')} name="action" value="restore">
            {t('product.restore')}
          </SubmitButton>
        </form>
      ) : (
        <>
          <form action={productStateAction} className="flex flex-col gap-2">
            {hidden}
            <p className="text-sm text-on-surface-variant">{product.isActive ? t('product.hideHint') : t('product.showHint')}</p>
            <SubmitButton className={outlineButton} sending={t('sending')} name="action" value={product.isActive ? 'hide' : 'show'}>
              {product.isActive ? t('product.hide') : t('product.show')}
            </SubmitButton>
          </form>
          <details className="group border-t border-outline-variant">
            <summary className={disclosure}>
              {t('product.delete')}
              <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <form action={productStateAction} className="flex flex-col gap-2 pb-2">
              {hidden}
              <p>{t('product.deleteHint')}</p>
              <SubmitButton className={dangerButton} sending={t('sending')} name="action" value="delete">
                {t('product.deleteConfirm')}
              </SubmitButton>
            </form>
          </details>
        </>
      )}
    </section>
  );
}
