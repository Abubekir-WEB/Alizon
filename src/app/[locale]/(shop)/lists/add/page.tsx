import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { addToListAction } from '@/actions/lists';
import { readCart, readHistory, readOrderAccess } from '@/actions/request';
import { queryCode } from '@/components/admin/query';
import { LIST_ERRORS, ListNotice, NeedPhone, NewListForm, SourceFields } from '@/components/lists/list-parts';
import { LoadError } from '@/components/shop/load-error';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';
import { CartSkeleton } from '@/components/shop/skeletons';
import { outlineButton, textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { formatOrderNumber } from '@/lib/order-number';
import { logError } from '@/server/log-error';
import { describeListSource, getLists, type ListSource, MAX_LISTS } from '@/server/lists';

type Props = PageProps<'/[locale]/lists/add'>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Lists');
  return { title: t('addTitle'), robots: { index: false } };
}

/** What the address asks to add: ?product=<id>, ?cart=1 or ?order=<number>. */
function sourceFrom(query: Awaited<Props['searchParams']>): ListSource | undefined {
  const one = (key: string) => (typeof query[key] === 'string' ? (query[key] as string).slice(0, 40) : undefined);
  const product = one('product');
  const order = one('order');
  if (product) return { source: 'product', productId: product };
  if (order) return { source: 'order', number: order };
  if (one('cart') === '1') return { source: 'cart' };
  return undefined;
}

/** "Add to a list": pick one of the owner's lists, or start a new one with these products. */
export default function AddToListPage({ searchParams }: Props) {
  return (
    <>
      <ShopHeader path="/lists/add" />
      <PageMain className="mx-auto max-w-xl px-4 pb-12 pt-4">
        <Suspense fallback={<CartSkeleton />}>
          <AddContent searchParams={searchParams} />
        </Suspense>
      </PageMain>
    </>
  );
}

async function AddContent({ searchParams }: Pick<Props, 'searchParams'>) {
  await connection();
  const [query, history, cart, orderAccess, locale] = await Promise.all([
    searchParams,
    readHistory(),
    readCart(),
    readOrderAccess(),
    getLocale(),
  ]);
  const t = await getTranslations('Lists');
  const source = sourceFrom(query);
  const context = { history, cart, orderAccess, locale };
  let lists: Awaited<ReturnType<typeof getLists>>;
  let what: Awaited<ReturnType<typeof describeListSource>> | undefined;
  try {
    [lists, what] = await Promise.all([getLists({}, context), source && describeListSource(source, context)]);
  } catch (error) {
    unstable_rethrow(error);
    logError('add to list page', error);
    return <LoadError />;
  }

  const heading = <h1 className="text-2xl font-semibold text-primary-container">{t('addTitle')}</h1>;
  if (lists.status === 'no_owner') {
    return (
      <>
        {heading}
        <NeedPhone />
      </>
    );
  }
  if (!source || !what || what.count === 0) {
    return (
      <>
        {heading}
        <p className="my-3">{t(!source || !what ? 'addNothing' : 'error.unavailable')}</p>
        <Link href="/lists" className={textLink}>
          {t('backToLists')}
        </Link>
      </>
    );
  }

  const error = queryCode(query, 'error', LIST_ERRORS);
  return (
    <>
      {heading}
      <p className="my-2">
        {source.source === 'product' && what.productName
          ? t('addProduct', { name: what.productName })
          : source.source === 'order'
            ? t('addOrder', { count: what.count, number: formatOrderNumber(String(source.number).toUpperCase()) })
            : t('addProducts', { count: what.count })}
      </p>
      <ListNotice error={error} />
      {lists.lists.length > 0 && (
        <section aria-labelledby="pick-list" className="my-4">
          <h2 id="pick-list" className="mb-2 text-xl font-semibold text-primary-container">
            {t('pickList')}
          </h2>
          <ul className="flex flex-col gap-2">
            {lists.lists.map((list) => (
              <li key={list.id}>
                <form action={addToListAction}>
                  <input type="hidden" name="locale" value={locale} />
                  <input type="hidden" name="id" value={list.id} />
                  <SourceFields source={source} />
                  <button type="submit" className={`${outlineButton} w-full justify-between`}>
                    <span className="wrap-anywhere text-start">{list.name}</span>
                    <span className="shrink-0 text-sm font-normal">{t('itemCount', { count: list.itemCount })}</span>
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
      {lists.lists.length < MAX_LISTS ? (
        <section aria-labelledby="new-list" className="rounded-md border border-outline-variant bg-surface p-3">
          <h2 id="new-list" className="mb-1 text-xl font-semibold text-primary-container">
            {t('newTitle')}
          </h2>
          <NewListForm source={source} invalid={error === 'invalid'} />
        </section>
      ) : (
        <p className="text-sm text-on-surface-variant">{t('error.too_many_lists', { lists: MAX_LISTS })}</p>
      )}
    </>
  );
}
