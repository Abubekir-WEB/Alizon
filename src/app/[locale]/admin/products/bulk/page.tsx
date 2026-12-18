import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { bulkSaveAction } from '@/actions/admin/catalog';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Notice } from '@/components/admin/notice';
import { queryCode } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { PageMain } from '@/components/shop/page-main';
import { SizeText } from '@/components/ui/size-text';
import { inputField, outlineButton, primaryButton, stickyBar, textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { etbInputText, formatEtb } from '@/lib/money';
import { can } from '@/server/admin/permissions';
import { listAdminProducts, listCategoryOptions } from '@/server/admin/catalog';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('bulk.title') };
}

const PROBLEMS = ['amount_invalid', 'old_price_not_above', 'stock_invalid', 'not_counted', 'changed_meanwhile', 'not_found'] as const;

/**
 * The price and stock table: one category at a time, every price (owner) and
 * counted stock (owner and staff) in one form, saved in one transaction or
 * not at all. A stock number here is a count: the change is recorded with the
 * reason "count correction". Works without JavaScript.
 */
export default async function BulkPage({ searchParams }: PageProps<'/[locale]/admin/products/bulk'>) {
  const admin = await requireAdmin('stock.adjust');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const query = await searchParams;
  const context = { ...(await adminContext()), locale };
  const categories = await listCategoryOptions({}, context);
  const category = typeof query.category === 'string' && /^\d{1,10}$/.test(query.category) ? query.category : String(categories[0]?.id ?? '');
  const list = category ? await listAdminProducts({ category, show: 'current', page: 1, perPage: 200 }, context) : null;
  const prices = can(admin.role, 'catalog.manage');
  const done = queryCode(query, 'done', ['saved']);
  const problem = queryCode(query, 'problem', ['rows', 'failed']);
  const changed = typeof query.changed === 'string' ? Number(query.changed) || 0 : 0;
  const rowProblem = (field: 'price' | 'stock', id: number) => {
    const code = queryCode(query, `e_${field}_${id}`, PROBLEMS);
    return code && t(`bulk.problems.${code}`);
  };
  /** What was typed in a refused save; a value changed meanwhile shows the current one instead. */
  const typed = (field: 'price' | 'stock', id: number) => {
    if (queryCode(query, `e_${field}_${id}`, PROBLEMS) === 'changed_meanwhile') return undefined;
    const value = query[`${field === 'price' ? 'p' : 's'}_${id}`];
    return typeof value === 'string' ? value : undefined;
  };

  return (
    <>
      <AdminHeader admin={admin} path="/admin/products/bulk" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pt-4">
        <Link href="/admin/products" className={`${textLink} self-start`}>
          {t('product.back')}
        </Link>
        <h1 className="text-2xl font-semibold text-primary-container">{prices ? t('bulk.title') : t('bulk.titleStaff')}</h1>
        <p className="text-on-surface-variant">{prices ? t('bulk.intro') : t('bulk.introStaff')}</p>
        {done && <Notice tone="done">{t('bulk.saved', { count: changed })}</Notice>}
        {problem && <Notice tone="problem">{problem === 'failed' ? t('problems.failed') : t('bulk.rowsProblem')}</Notice>}

        <form method="get" className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-48 flex-1 flex-col gap-1">
            <label htmlFor="bulk-category" className="font-semibold">
              {t('products.category')}
            </label>
            <select id="bulk-category" name="category" defaultValue={category} className={inputField}>
              {categories.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" className={outlineButton}>
            {t('bulk.open')}
          </button>
        </form>

        {list && list.products.length === 0 && <p className="text-on-surface-variant">{t('bulk.empty')}</p>}
        {list && list.products.length > 0 && (
          <form action={bulkSaveAction} className="flex flex-col">
            <input type="hidden" name="locale" value={locale} />
            <input type="hidden" name="category" value={category} />
            {list.pageCount > 1 && <p className="mb-2 text-sm">{t('bulk.firstOnly', { count: list.products.length })}</p>}
            <ul className="flex flex-col divide-y divide-outline-variant rounded-md border border-outline-variant bg-surface">
              {list.products.map((product) => {
                const priceError = rowProblem('price', product.id);
                const stockError = rowProblem('stock', product.id);
                return (
                  <li key={product.id} className="flex flex-col gap-2 p-3">
                    <p>
                      <span className="font-semibold wrap-anywhere">{product.name}</span>{' '}
                      <span className="text-sm text-on-surface-variant">
                        <SizeText value={product.sizeValue} unit={product.sizeUnit} />
                        {!product.isActive && ` · ${t('products.hidden')}`}
                      </span>
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      {prices ? (
                        <div className="flex flex-col gap-1">
                          <label htmlFor={`price-${product.id}`} className="text-sm font-semibold">
                            {t('bulk.price')}
                          </label>
                          <input type="hidden" name={`was_price_${product.id}`} value={etbInputText(product.priceSantim)} />
                          <input
                            id={`price-${product.id}`}
                            name={`price_${product.id}`}
                            defaultValue={typed('price', product.id) ?? etbInputText(product.priceSantim)}
                            inputMode="decimal"
                            pattern="[0-9][0-9,]*([.][0-9]{1,2})?"
                            maxLength={14}
                            required
                            autoComplete="off"
                            aria-invalid={priceError ? true : undefined}
                            aria-describedby={priceError ? `price-${product.id}-error` : undefined}
                            className={`${inputField} tabular-nums`}
                          />
                          {priceError && (
                            <p id={`price-${product.id}-error`} className="text-sm font-semibold text-error">
                              {priceError}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="self-end pb-3 tabular-nums">{formatEtb(product.priceSantim)}</p>
                      )}
                      <div className="flex flex-col gap-1">
                        <label htmlFor={`stock-${product.id}`} className="text-sm font-semibold">
                          {t('bulk.stock')}
                        </label>
                        {product.stockQuantity === null ? (
                          <p className="flex min-h-12 items-center text-sm text-on-surface-variant">{t('stock.notCounted')}</p>
                        ) : (
                          <>
                            <input type="hidden" name={`was_stock_${product.id}`} value={product.stockQuantity} />
                            <input
                              id={`stock-${product.id}`}
                              name={`stock_${product.id}`}
                              defaultValue={typed('stock', product.id) ?? product.stockQuantity}
                              inputMode="numeric"
                              pattern="[0-9]{1,6}"
                              maxLength={6}
                              required
                              autoComplete="off"
                              aria-invalid={stockError ? true : undefined}
                              aria-describedby={stockError ? `stock-${product.id}-error` : undefined}
                              className={`${inputField} tabular-nums`}
                            />
                          </>
                        )}
                        {stockError && (
                          <p id={`stock-${product.id}-error`} className="text-sm font-semibold text-error">
                            {stockError}
                          </p>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className={stickyBar}>
              <SubmitButton className={`${primaryButton} w-full`} sending={t('sending')}>
                {t('bulk.save')}
              </SubmitButton>
            </div>
          </form>
        )}
      </PageMain>
    </>
  );
}
