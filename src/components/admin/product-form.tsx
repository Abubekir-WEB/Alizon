import { getLocale, getTranslations } from 'next-intl/server';
import { saveProductAction } from '@/actions/admin/catalog';
import { inputField, primaryButton } from '@/components/ui/styles';
import { etbInputText } from '@/lib/money';
import { BRAND_MAX, DESCRIPTION_MAX, INPUT_UNITS, NAME_MAX, ALIASES_MAX, SLUG_MAX, sizeForInput } from '@/lib/product-fields';
import type { AdminProduct, CategoryOption } from '@/server/admin/catalog';
import { Field } from './field';
import { Notice } from './notice';
import { fieldProblem, problemValues, queryCode, typedValue } from './query';
import { SubmitButton } from './submit-button';

type SearchParams = Record<string, string | string[] | undefined>;

/** Browser checks (they work without JavaScript); the server checks again. */
const PRICE_PATTERN = '[0-9][0-9,]*([.][0-9]{1,2})?';
const SIZE_PATTERN = '[0-9]+([.,][0-9]{1,3})?';
const SLUG_PATTERN = '[a-z0-9]+(-[a-z0-9]+)*';

/**
 * The owner's product form: names and descriptions in the three languages,
 * category, pack size, price, stock counting, search words, position and
 * whether the shop shows it. After a refused save the page opens again with
 * the problems and what was typed (codes and values in the address).
 */
export async function ProductForm({
  product,
  categories,
  params,
}: {
  product: AdminProduct | null;
  categories: CategoryOption[];
  params: SearchParams;
}) {
  const t = await getTranslations('Admin');
  const languages = await getTranslations('LanguageNames');
  const locale = await getLocale();
  const refused = params.form === 'product';
  const problem = refused ? queryCode(params, 'problem', ['failed']) : undefined;
  const size = product ? sizeForInput(product.sizeValue, product.sizeUnit) : { amount: '', unit: 'kg' };
  const saved: Record<string, string> = {
    categoryId: product ? String(product.categoryId) : '',
    slug: product?.slug ?? '',
    nameEn: product?.translations.en?.name ?? '',
    nameAm: product?.translations.am?.name ?? '',
    nameOm: product?.translations.om?.name ?? '',
    descriptionEn: product?.translations.en?.description ?? '',
    descriptionAm: product?.translations.am?.description ?? '',
    descriptionOm: product?.translations.om?.description ?? '',
    sizeAmount: size.amount,
    unit: size.unit,
    price: product ? etbInputText(product.priceSantim) : '',
    oldPrice: product?.oldPriceSantim ? etbInputText(product.oldPriceSantim) : '',
    aliases: product?.searchAliases ?? '',
    sortOrder: product ? String(product.sortOrder) : '0',
    stock: '',
    brand: product?.brand ?? '',
  };
  const checks: Record<string, boolean> = {
    active: product ? product.isActive : true,
    stockCounted: product ? product.stockQuantity !== null : true,
    organic: product?.isOrganic ?? false,
    local: product?.isLocal ?? false,
    reviewedAm: product?.translations.am ? !product.translations.am.needsReview : false,
    reviewedOm: product?.translations.om ? !product.translations.om.needsReview : false,
  };
  const value = (field: string) => (refused ? (typedValue(params, field) ?? saved[field]) : saved[field]);
  const checked = (field: string) => {
    const typed = refused ? typedValue(params, field) : undefined;
    return typed === undefined ? checks[field] : typed === 'on';
  };
  const error = (field: string, max = NAME_MAX) => {
    if (!refused) return undefined;
    const code = fieldProblem(params, field);
    return code && t(`problems.${code}`, problemValues('other', max));
  };
  const counted = product !== null && product.stockQuantity !== null;

  return (
    <form action={saveProductAction} className="flex flex-col gap-4" data-testid="product-form">
      <input type="hidden" name="locale" value={locale} />
      {product && <input type="hidden" name="id" value={product.id} />}
      {refused && <Notice tone="problem">{problem ? t('problems.failed') : t('product.fixBelow')}</Notice>}

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-lg font-semibold">{t('product.names')}</legend>
        <Field
          id="product-name-en"
          name="nameEn"
          label={t('product.name', { language: languages('en') })}
          defaultValue={value('nameEn')}
          maxLength={NAME_MAX}
          required
          autoComplete="off"
          error={error('nameEn')}
        />
        {(['am', 'om'] as const).map((language) => {
          const suffix = language === 'am' ? 'Am' : 'Om';
          return (
            <div key={language} className="flex flex-col gap-1">
              <Field
                id={`product-name-${language}`}
                name={`name${suffix}`}
                lang={language}
                label={t('product.name', { language: languages(language) })}
                hint={t('product.nameOptional')}
                defaultValue={value(`name${suffix}`)}
                maxLength={NAME_MAX}
                autoComplete="off"
                error={error(`name${suffix}`)}
              />
              <label className="flex min-h-12 items-center gap-3">
                <input
                  type="checkbox"
                  name={`reviewed${suffix}`}
                  defaultChecked={checked(`reviewed${suffix}`)}
                  className="size-6 shrink-0 accent-primary"
                />
                {t('product.reviewed', { language: languages(language) })}
              </label>
            </div>
          );
        })}
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-lg font-semibold">{t('product.descriptions')}</legend>
        {(['en', 'am', 'om'] as const).map((language) => {
          const field = `description${language === 'en' ? 'En' : language === 'am' ? 'Am' : 'Om'}`;
          const problem = error(field, DESCRIPTION_MAX);
          return (
            <div key={language} className="flex flex-col gap-1">
              <label htmlFor={`product-${field}`} className="font-semibold">
                {t('product.description', { language: languages(language) })}
              </label>
              {problem && (
                <p id={`product-${field}-error`} className="font-semibold text-error">
                  {problem}
                </p>
              )}
              <textarea
                id={`product-${field}`}
                name={field}
                lang={language}
                rows={3}
                maxLength={DESCRIPTION_MAX}
                defaultValue={value(field)}
                aria-invalid={problem ? true : undefined}
                aria-describedby={problem ? `product-${field}-error` : undefined}
                className={inputField}
              />
            </div>
          );
        })}
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-lg font-semibold">{t('product.sale')}</legend>
        <div className="flex flex-col gap-1">
          <label htmlFor="product-category" className="font-semibold">
            {t('product.category')}
          </label>
          {error('category') && (
            <p id="product-category-error" className="font-semibold text-error">
              {error('category')}
            </p>
          )}
          <select
            id="product-category"
            name="categoryId"
            required
            defaultValue={value('categoryId')}
            aria-invalid={error('category') ? true : undefined}
            aria-describedby={error('category') ? 'product-category-error' : undefined}
            className={inputField}
          >
            <option value="">{t('product.chooseCategory')}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.isActive ? category.name : t('product.hiddenCategory', { name: category.name })}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-32 flex-1">
            <Field
              id="product-size"
              name="sizeAmount"
              label={t('product.size')}
              defaultValue={value('sizeAmount')}
              inputMode="decimal"
              pattern={SIZE_PATTERN}
              maxLength={9}
              required
              autoComplete="off"
              error={error('size')}
            />
          </div>
          <div className="flex min-w-32 flex-1 flex-col gap-1">
            <label htmlFor="product-unit" className="font-semibold">
              {t('product.unit')}
            </label>
            <select id="product-unit" name="unit" defaultValue={value('unit')} className={inputField}>
              {INPUT_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {t(`units.${unit}`)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <Field
          id="product-price"
          name="price"
          label={t('product.price')}
          hint={t('product.priceHint')}
          defaultValue={value('price')}
          inputMode="decimal"
          pattern={PRICE_PATTERN}
          maxLength={14}
          required
          autoComplete="off"
          error={error('price')}
        />
        <Field
          id="product-old-price"
          name="oldPrice"
          label={t('product.oldPrice')}
          hint={t('product.oldPriceHint')}
          defaultValue={value('oldPrice')}
          inputMode="decimal"
          pattern={PRICE_PATTERN}
          maxLength={14}
          autoComplete="off"
          error={error('oldPrice')}
        />
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" name="stockCounted" defaultChecked={checked('stockCounted')} className="size-6 shrink-0 accent-primary" />
          {t('product.stockCounted')}
        </label>
        {counted ? (
          <p className="text-sm text-on-surface-variant">{t('product.stockElsewhere', { count: product.stockQuantity ?? 0 })}</p>
        ) : (
          <Field
            id="product-stock"
            name="stock"
            label={t('product.stock')}
            hint={t('product.stockHint')}
            defaultValue={value('stock')}
            inputMode="numeric"
            pattern="[0-9]{1,6}"
            maxLength={6}
            autoComplete="off"
            error={error('stock')}
          />
        )}
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" name="active" defaultChecked={checked('active')} className="size-6 shrink-0 accent-primary" />
          {t('product.active')}
        </label>
      </fieldset>

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-2 text-lg font-semibold">{t('product.filters')}</legend>
        <Field
          id="product-brand"
          name="brand"
          label={t('product.brand')}
          hint={t('product.brandHint')}
          defaultValue={value('brand')}
          maxLength={BRAND_MAX}
          autoComplete="off"
          error={error('brand', BRAND_MAX)}
        />
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" name="organic" defaultChecked={checked('organic')} className="size-6 shrink-0 accent-primary" />
          {t('product.organic')}
        </label>
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" name="local" defaultChecked={checked('local')} className="size-6 shrink-0 accent-primary" />
          {t('product.local')}
        </label>
      </fieldset>

      <details open={refused && (!!error('slug') || !!error('aliases', ALIASES_MAX) || !!error('sortOrder'))} className="group">
        <summary className="flex min-h-12 cursor-pointer list-none items-center font-semibold text-primary [&::-webkit-details-marker]:hidden">
          {t('product.more')}
        </summary>
        <div className="flex flex-col gap-4">
          <Field
            id="product-aliases"
            name="aliases"
            label={t('product.aliases')}
            hint={t('product.aliasesHint')}
            defaultValue={value('aliases')}
            maxLength={ALIASES_MAX}
            autoComplete="off"
            error={error('aliases', ALIASES_MAX)}
          />
          <Field
            id="product-slug"
            name="slug"
            label={t('product.slug')}
            hint={t('product.slugHint')}
            defaultValue={value('slug')}
            pattern={SLUG_PATTERN}
            maxLength={SLUG_MAX}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            translate="no"
            error={error('slug', SLUG_MAX)}
          />
          <Field
            id="product-sort"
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

      <SubmitButton className={primaryButton} sending={t('sending')}>
        {product ? t('product.save') : t('product.create')}
      </SubmitButton>
    </form>
  );
}
