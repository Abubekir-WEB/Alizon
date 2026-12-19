import { useLocale, useTranslations } from 'next-intl';
import { createListAction } from '@/actions/lists';
import { AlertIcon, CheckIcon } from '@/components/ui/icons';
import { inputField, outlineButton, primaryButton } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import type { ListSource } from '@/server/lists';
import { LIST_NAME_MAX, MAX_LIST_ITEMS, MAX_LISTS } from '@/server/lists';

// Parts of the saved-list pages (Milestone 8.6). Server-rendered plain forms:
// no client JavaScript. Answers come back as codes in the address.

export const LIST_DONE = ['created', 'added', 'renamed', 'deleted'] as const;
export const LIST_ERRORS = ['invalid', 'too_many_lists', 'list_full', 'unavailable', 'rate_limited', 'not_found'] as const;

/** The answer to the last change ("List created.", "A list holds up to 50 products."). */
export function ListNotice({
  done,
  error,
}: {
  done?: (typeof LIST_DONE)[number];
  error?: (typeof LIST_ERRORS)[number];
}) {
  const t = useTranslations('Lists');
  if (error) {
    return (
      <p role="alert" className="my-3 flex items-start gap-2 rounded-md border-2 border-error bg-surface p-3 font-semibold">
        <AlertIcon className="mt-0.5 size-5 shrink-0 text-error" />
        {t(`error.${error}`, { lists: MAX_LISTS, items: MAX_LIST_ITEMS })}
      </p>
    );
  }
  if (done) {
    return (
      <p role="status" className="my-3 flex items-start gap-2 rounded-md border-2 border-primary bg-surface p-3">
        <CheckIcon className="mt-0.5 size-5 shrink-0 text-primary" />
        {t(`done.${done}`)}
      </p>
    );
  }
  return null;
}

/** Lists need a proved phone: how to get one ("Find your order" with the box ticked). */
export function NeedPhone() {
  const t = useTranslations('Lists');
  return (
    <section aria-labelledby="need-phone" className="my-4 rounded-md border border-outline-variant bg-surface p-3">
      <h2 id="need-phone" className="text-xl font-semibold text-primary-container">
        {t('needPhoneTitle')}
      </h2>
      <p className="mb-3">{t('needPhone')}</p>
      <Link href="/orders" className={outlineButton}>
        {t('findOrder')}
      </Link>
    </section>
  );
}

/** Hidden fields naming the products to add (the "Add to a list" page). */
export function SourceFields({ source }: { source?: ListSource }) {
  if (!source) return null;
  return (
    <>
      <input type="hidden" name="source" value={source.source} />
      {source.source === 'product' && <input type="hidden" name="productId" value={String(source.productId)} />}
      {source.source === 'order' && <input type="hidden" name="number" value={String(source.number)} />}
    </>
  );
}

/** "New list": a name, and with `source` the products go straight in. */
export function NewListForm({ source, invalid }: { source?: ListSource; invalid?: boolean }) {
  const t = useTranslations('Lists');
  const locale = useLocale();
  return (
    <form action={createListAction} className="flex flex-col gap-2">
      <input type="hidden" name="locale" value={locale} />
      <SourceFields source={source} />
      <label htmlFor="new-list-name" className="font-semibold">
        {t('nameLabel')}
      </label>
      <p id="new-list-name-hint" className="text-sm text-on-surface-variant">
        {t('nameHint', { max: LIST_NAME_MAX })}
      </p>
      <input
        id="new-list-name"
        name="name"
        required
        maxLength={LIST_NAME_MAX}
        autoComplete="off"
        aria-invalid={invalid || undefined}
        aria-describedby="new-list-name-hint"
        className={inputField}
      />
      <button type="submit" className={primaryButton}>
        {t('create')}
      </button>
    </form>
  );
}
