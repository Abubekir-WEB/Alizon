import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { deleteListAction, listToCartAction, renameListAction, setListItemAction } from '@/actions/lists';
import { readHistory } from '@/actions/request';
import { queryCode } from '@/components/admin/query';
import { LIST_DONE, LIST_ERRORS, ListNotice, NeedPhone } from '@/components/lists/list-parts';
import { LoadError } from '@/components/shop/load-error';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';
import { CartSkeleton } from '@/components/shop/skeletons';
import { AlertIcon, MinusIcon, PlusIcon } from '@/components/ui/icons';
import { SizeText } from '@/components/ui/size-text';
import { dangerButton, inputField, outlineButton, primaryButton, stepperButton, textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { MAX_LINE_QUANTITY } from '@/lib/cart-cookie';
import { formatEtb } from '@/lib/money';
import { logError } from '@/server/log-error';
import { historyPhone } from '@/server/order-access';
import { getList, LIST_NAME_MAX, type ListView } from '@/server/lists';

type Props = PageProps<'/[locale]/lists/[id]'>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Lists');
  return { title: t('title'), robots: { index: false } };
}

/** One saved list: its products at today's prices, "Add all to cart", rename and delete. */
export default function ListPage({ params, searchParams }: Props) {
  const path = params.then(({ id }) => `/lists/${encodeURIComponent(id)}`);
  return (
    <>
      <ShopHeader path={path} />
      <PageMain className="mx-auto max-w-xl px-4 pb-12 pt-4">
        <Suspense fallback={<CartSkeleton />}>
          <ListContent params={params} searchParams={searchParams} />
        </Suspense>
      </PageMain>
    </>
  );
}

async function ListContent({ params, searchParams }: Props) {
  await connection();
  const [{ id }, query, history, locale] = await Promise.all([params, searchParams, readHistory(), getLocale()]);
  const t = await getTranslations('Lists');
  let list: ListView | null;
  try {
    list = await getList({ id }, { history, locale });
  } catch (error) {
    unstable_rethrow(error);
    logError('list page', error);
    return <LoadError />;
  }
  const back = (
    <Link href="/lists" className={textLink}>
      {t('backToLists')}
    </Link>
  );
  if (!list) {
    return (
      <>
        <h1 className="text-2xl font-semibold text-primary-container">{t('title')}</h1>
        {historyPhone(history) ? <p className="my-3">{t('notFound')}</p> : <NeedPhone />}
        {back}
      </>
    );
  }

  const error = queryCode(query, 'error', LIST_ERRORS);
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="id" value={list.id} />
    </>
  );
  return (
    <>
      <h1 className="text-2xl font-semibold text-primary-container wrap-anywhere">{list.name}</h1>
      <ListNotice done={queryCode(query, 'done', LIST_DONE)} error={error} />

      {list.items.length === 0 ? (
        <p className="my-4">{t('empty')}</p>
      ) : (
        <>
          <ul className="my-4 divide-y divide-outline-variant rounded-md border border-outline-variant bg-surface px-3">
            {list.items.map((item) => (
              <li key={item.productId} className="flex flex-col gap-1 py-3">
                {item.issue === 'unavailable' ? (
                  <p className="font-medium wrap-anywhere">{item.name}</p>
                ) : (
                  <Link
                    href={`/products/${item.slug}`}
                    prefetch={false}
                    className="inline-flex min-h-12 items-center font-medium wrap-anywhere underline-offset-4 hover:underline"
                  >
                    {item.name}
                  </Link>
                )}
                <p className="text-sm text-on-surface-variant">
                  <SizeText value={item.sizeValue} unit={item.sizeUnit} /> ·{' '}
                  <span className="whitespace-nowrap tabular-nums">{formatEtb(item.priceSantim)}</span>
                </p>
                {item.issue && (
                  <p className="flex items-start gap-1.5 text-sm">
                    <AlertIcon className="mt-0.5 size-4 shrink-0 text-error" />
                    {t(item.issue === 'unavailable' ? 'issueUnavailable' : 'issueOutOfStock')}
                  </p>
                )}
                {/* Each button sends its own quantity, so the form works without JavaScript. */}
                <form action={setListItemAction} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  {hidden}
                  <input type="hidden" name="productId" value={item.productId} />
                  <span className="flex items-center gap-2">
                    <button
                      type="submit"
                      name="quantity"
                      value={item.quantity - 1}
                      disabled={item.quantity <= 1}
                      aria-label={t('decrease', { name: item.name })}
                      className={stepperButton}
                    >
                      <MinusIcon className="size-5" />
                    </button>
                    <span className="min-w-8 text-center text-lg font-semibold tabular-nums">
                      <span className="sr-only">{t('quantityOf', { name: item.name })} </span>
                      {item.quantity}
                    </span>
                    <button
                      type="submit"
                      name="quantity"
                      value={item.quantity + 1}
                      disabled={item.quantity >= MAX_LINE_QUANTITY}
                      aria-label={t('increase', { name: item.name })}
                      className={stepperButton}
                    >
                      <PlusIcon className="size-5" />
                    </button>
                  </span>
                  <button
                    type="submit"
                    name="quantity"
                    value="0"
                    aria-label={t('removeName', { name: item.name })}
                    className={`${textLink} text-sm`}
                  >
                    {t('remove')}
                  </button>
                </form>
              </li>
            ))}
          </ul>
          <form action={listToCartAction} className="mb-6">
            {hidden}
            <button type="submit" className={`${primaryButton} w-full`}>
              {t('addAll')}
            </button>
          </form>
        </>
      )}

      <section aria-labelledby="rename" className="mb-4 rounded-md border border-outline-variant bg-surface p-3">
        <h2 id="rename" className="mb-1 text-xl font-semibold text-primary-container">
          {t('renameTitle')}
        </h2>
        <form action={renameListAction} className="flex flex-col gap-2">
          {hidden}
          <label htmlFor="list-name" className="font-semibold">
            {t('nameLabel')}
          </label>
          <input
            id="list-name"
            name="name"
            required
            defaultValue={list.name}
            maxLength={LIST_NAME_MAX}
            autoComplete="off"
            aria-invalid={error === 'invalid' || undefined}
            className={inputField}
          />
          <button type="submit" className={outlineButton}>
            {t('save')}
          </button>
        </form>
      </section>

      {/* Deleting asks first (?delete=1): a tap by mistake deletes nothing. */}
      {query.delete === '1' ? (
        <section role="alert" className="mb-4 rounded-md border-2 border-error bg-surface p-3">
          <p className="mb-2 font-semibold">{t('deleteConfirm', { name: list.name })}</p>
          <div className="flex flex-wrap gap-3">
            <form action={deleteListAction}>
              {hidden}
              <button type="submit" className={dangerButton}>
                {t('deleteYes')}
              </button>
            </form>
            <Link href={`/lists/${list.id}`} className={outlineButton}>
              {t('deleteNo')}
            </Link>
          </div>
        </section>
      ) : (
        <Link href={{ pathname: `/lists/${list.id}`, query: { delete: '1' } }} prefetch={false} className={`${textLink} mb-2`}>
          {t('delete')}
        </Link>
      )}
      <div>{back}</div>
    </>
  );
}
