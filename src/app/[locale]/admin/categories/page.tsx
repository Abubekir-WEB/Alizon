import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { categoryStateAction, saveCategoryAction } from '@/actions/admin/catalog';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { fieldProblem, problemValues, queryCode, typedValue } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { PageMain } from '@/components/shop/page-main';
import { ChevronDownIcon } from '@/components/ui/icons';
import { dangerButton, outlineButton, primaryButton } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { NAME_MAX, SLUG_MAX } from '@/lib/product-fields';
import { type AdminCategory, listAdminCategories } from '@/server/admin/catalog';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('categories.title') };
}

const disclosure =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary [&::-webkit-details-marker]:hidden';
const DONE = ['created', 'saved', 'hide', 'show', 'delete', 'restore'] as const;
const PROBLEMS = ['failed', 'not_found', 'not_allowed', 'in_use'] as const;

type SearchParams = Record<string, string | string[] | undefined>;

/** The owner's categories: add, rename (three languages), order, hide, delete, restore. */
export default async function CategoriesPage({ searchParams }: PageProps<'/[locale]/admin/categories'>) {
  const admin = await requireAdmin('catalog.manage');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const query = await searchParams;
  const categories = await listAdminCategories({}, { ...(await adminContext()), locale });
  const done = queryCode(query, 'done', DONE);
  const doneText: Record<(typeof DONE)[number], string> = {
    created: t('categories.done.created'),
    saved: t('categories.done.saved'),
    hide: t('categories.done.hide'),
    show: t('categories.done.show'),
    delete: t('categories.done.delete'),
    restore: t('categories.done.restore'),
  };
  const form = typeof query.form === 'string' ? query.form : undefined;

  return (
    <>
      <AdminHeader admin={admin} path="/admin/categories" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('categories.title')}</h1>
        <p className="text-on-surface-variant">{t('categories.intro')}</p>
        {done && <Notice tone="done">{doneText[done]}</Notice>}

        <details open={form === 'new'} className="group rounded-md border border-outline-variant bg-surface px-4">
          <summary className={disclosure}>
            {t('categories.add')}
            <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <CategoryForm formId="new" category={null} query={query} locale={locale} />
        </details>

        <ul className="flex flex-col gap-3">
          {categories.map((category) => (
            <li key={category.id} className="rounded-md border border-outline-variant bg-surface p-4">
              <p className="font-semibold wrap-anywhere">
                {category.translations[locale]?.name ?? category.translations.en?.name ?? category.slug}
              </p>
              <p className="text-sm text-on-surface-variant">
                {t('categories.products', { count: category.productCount })}
                {category.deleted
                  ? ` · ${t('products.deleted')}`
                  : !category.isActive && ` · ${t('products.hidden')}`}
              </p>
              {category.productCount > 0 && (
                <Link
                  href={{ pathname: '/admin/products', query: { category: String(category.id) } }}
                  className="inline-flex min-h-12 items-center text-primary underline underline-offset-4"
                >
                  {t('categories.seeProducts')}
                </Link>
              )}
              <details open={form === `edit-${category.id}`} className="group mt-2 border-t border-outline-variant">
                <summary className={disclosure}>
                  {t('categories.change')}
                  <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                {!category.deleted && (
                  <CategoryForm formId={`edit-${category.id}`} category={category} query={query} locale={locale} />
                )}
                <CategoryState category={category} query={query} locale={locale} />
              </details>
            </li>
          ))}
        </ul>
      </PageMain>
    </>
  );
}

async function CategoryForm({
  formId,
  category,
  query,
  locale,
}: {
  formId: string;
  category: AdminCategory | null;
  query: SearchParams;
  locale: string;
}) {
  const t = await getTranslations('Admin');
  const languages = await getTranslations('LanguageNames');
  const refused = query.form === formId && !queryCode(query, 'problem', ['in_use', 'not_allowed']);
  const problem = refused ? queryCode(query, 'problem', ['failed', 'not_found']) : undefined;
  const saved: Record<string, string> = {
    slug: category?.slug ?? '',
    nameEn: category?.translations.en?.name ?? '',
    nameAm: category?.translations.am?.name ?? '',
    nameOm: category?.translations.om?.name ?? '',
    sortOrder: String(category?.sortOrder ?? 0),
  };
  const value = (field: string) => (refused ? (typedValue(query, field) ?? saved[field]) : saved[field]);
  const checked = (field: string, fallback: boolean) => {
    const typed = refused ? typedValue(query, field) : undefined;
    return typed === undefined ? fallback : typed === 'on';
  };
  const error = (field: string, max = NAME_MAX) => {
    if (!refused) return undefined;
    const code = fieldProblem(query, field);
    return code && t(`problems.${code}`, problemValues('other', max));
  };
  const prefix = `category-${formId}`;
  return (
    <form action={saveCategoryAction} className="flex flex-col gap-4 pb-4">
      <input type="hidden" name="locale" value={locale} />
      {category && <input type="hidden" name="id" value={category.id} />}
      {problem && <Notice tone="problem">{problem === 'failed' ? t('problems.failed') : t('categories.notFound')}</Notice>}
      <Field
        id={`${prefix}-name-en`}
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
        const translation = category?.translations[language];
        return (
          <div key={language} className="flex flex-col gap-1">
            <Field
              id={`${prefix}-name-${language}`}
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
                defaultChecked={checked(`reviewed${suffix}`, translation ? !translation.needsReview : false)}
                className="size-6 shrink-0 accent-primary"
              />
              {t('product.reviewed', { language: languages(language) })}
            </label>
          </div>
        );
      })}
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
      <label className="flex min-h-12 items-center gap-3">
        <input
          type="checkbox"
          name="active"
          defaultChecked={checked('active', category ? category.isActive : true)}
          className="size-6 shrink-0 accent-primary"
        />
        {t('categories.active')}
      </label>
      <SubmitButton className={category ? outlineButton : primaryButton} sending={t('sending')}>
        {category ? t('categories.save') : t('categories.create')}
      </SubmitButton>
    </form>
  );
}

async function CategoryState({ category, query, locale }: { category: AdminCategory; query: SearchParams; locale: string }) {
  const t = await getTranslations('Admin');
  const problem =
    query.form === `edit-${category.id}` ? queryCode(query, 'problem', PROBLEMS) : undefined;
  const stateProblem = problem === 'in_use' || problem === 'not_allowed' ? problem : undefined;
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="id" value={category.id} />
    </>
  );
  return (
    <div className="flex flex-col gap-2 border-t border-outline-variant py-4">
      {stateProblem && (
        <Notice tone="problem">
          {stateProblem === 'in_use'
            ? t('categories.inUse', { count: category.productCount })
            : t('product.stateNotAllowed')}
        </Notice>
      )}
      {category.deleted ? (
        <form action={categoryStateAction}>
          {hidden}
          <SubmitButton className={outlineButton} sending={t('sending')} name="action" value="restore">
            {t('product.restore')}
          </SubmitButton>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <form action={categoryStateAction}>
            {hidden}
            <SubmitButton className={outlineButton} sending={t('sending')} name="action" value={category.isActive ? 'hide' : 'show'}>
              {category.isActive ? t('product.hide') : t('product.show')}
            </SubmitButton>
          </form>
          <form action={categoryStateAction}>
            {hidden}
            <SubmitButton className={dangerButton} sending={t('sending')} name="action" value="delete">
              {t('categories.delete')}
            </SubmitButton>
          </form>
        </div>
      )}
    </div>
  );
}
