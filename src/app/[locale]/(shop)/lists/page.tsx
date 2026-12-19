import type { Metadata } from 'next';
import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { readHistory } from '@/actions/request';
import { queryCode } from '@/components/admin/query';
import { LIST_DONE, LIST_ERRORS, ListNotice, NeedPhone, NewListForm } from '@/components/lists/list-parts';
import { LoadError } from '@/components/shop/load-error';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';
import { CartSkeleton } from '@/components/shop/skeletons';
import { Link } from '@/i18n/navigation';
import { logError } from '@/server/log-error';
import { getLists, MAX_LIST_ITEMS, MAX_LISTS } from '@/server/lists';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Lists');
  return { title: t('title'), robots: { index: false } };
}

/** "My lists": the lists of the phone proved with "Show my past orders". */
export default async function ListsPage({ searchParams }: PageProps<'/[locale]/lists'>) {
  const t = await getTranslations('Lists');
  return (
    <>
      <ShopHeader path="/lists" />
      <PageMain className="mx-auto max-w-xl px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('title')}</h1>
        <p className="text-on-surface-variant">{t('intro')}</p>
        <Suspense fallback={<CartSkeleton />}>
          <ListsContent searchParams={searchParams} />
        </Suspense>
      </PageMain>
    </>
  );
}

async function ListsContent({ searchParams }: Pick<PageProps<'/[locale]/lists'>, 'searchParams'>) {
  await connection();
  const [query, history, locale] = await Promise.all([searchParams, readHistory(), getLocale()]);
  let result: Awaited<ReturnType<typeof getLists>>;
  try {
    result = await getLists({}, { history, locale });
  } catch (error) {
    unstable_rethrow(error);
    logError('lists page', error);
    return <LoadError />;
  }
  if (result.status === 'no_owner') return <NeedPhone />;
  const t = await getTranslations('Lists');
  const error = queryCode(query, 'error', LIST_ERRORS);
  return (
    <>
      <ListNotice done={queryCode(query, 'done', LIST_DONE)} error={error} />
      {result.lists.length === 0 ? (
        <p className="my-4">{t('none')}</p>
      ) : (
        <ul className="my-4 divide-y divide-outline-variant rounded-md border border-outline-variant bg-surface px-3">
          {result.lists.map((list) => (
            <li key={list.id}>
              <Link
                href={`/lists/${list.id}`}
                prefetch={false}
                className="flex min-h-12 items-center justify-between gap-3 py-2 underline-offset-4 hover:underline"
              >
                <span className="font-medium wrap-anywhere">{list.name}</span>
                <span className="shrink-0 text-sm text-on-surface-variant">{t('itemCount', { count: list.itemCount })}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {result.lists.length < MAX_LISTS && (
        <section aria-labelledby="new-list" className="rounded-md border border-outline-variant bg-surface p-3">
          <h2 id="new-list" className="mb-1 text-xl font-semibold text-primary-container">
            {t('newTitle')}
          </h2>
          <NewListForm invalid={error === 'invalid'} />
        </section>
      )}
      <p className="mt-3 text-sm text-on-surface-variant">{t('limits', { lists: MAX_LISTS, items: MAX_LIST_ITEMS })}</p>
    </>
  );
}
