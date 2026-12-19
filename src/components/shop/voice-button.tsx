import { useTranslations } from 'next-intl';
import { MicIcon } from '@/components/voice/icons';
import { Link } from '@/i18n/navigation';

/**
 * The header's "Talk" button: opens the shopping helper (Milestone 8). Its code
 * loads only on the tap (data-voice-start, src/components/tour/tour-loader.tsx).
 * Before the JavaScript loads, or without it, it is a link to search: the shop
 * works fully without the helper. Next to the search pill, label under the icon.
 */
export function VoiceButton() {
  const t = useTranslations('Voice');
  return (
    <Link
      href="/search"
      // Followed only without JavaScript: prefetching would load the search page's code on every page.
      prefetch={false}
      data-voice-start
      data-loading={t('loading')}
      data-close={t('close')}
      data-failed={t('errors.failed')}
      data-search={t('searchInstead')}
      className="flex min-h-11 min-w-11 shrink-0 flex-col items-center justify-center rounded-md px-gutter-xs font-label text-label-sm text-on-surface transition-colors duration-state-change hover:bg-surface-container"
    >
      <MicIcon className="size-5 text-primary" />
      {t('talk')}
    </Link>
  );
}
