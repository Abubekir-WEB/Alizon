import { useTranslations } from 'next-intl';
import { AlertIcon } from '@/components/ui/icons';

/** Shown when the shop's data could not be loaded (e.g. the database is unreachable). */
export function LoadError() {
  const t = useTranslations('Common');
  return (
    <p role="alert" className="flex items-start gap-2 rounded-card border-2 border-error bg-surface p-3">
      <AlertIcon className="mt-0.5 size-5 shrink-0 text-error" />
      {t('loadError')}
    </p>
  );
}
