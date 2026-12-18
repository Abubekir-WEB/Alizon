import { useLocale, useTranslations } from 'next-intl';
import { CheckIcon, ChevronDownIcon, GlobeIcon } from '@/components/ui/icons';
import { Link, type LocalizedHref } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

/**
 * Language switcher (DESIGN.md §6): each language in its own name and script,
 * never flags. Links go to the same page in the other language. A <details>
 * disclosure: it opens without JavaScript and keeps the header on one line.
 * `data-dismiss`: closes on Escape or a tap outside (dismiss-menus-script.ts).
 */
export function LanguageMenu({ href }: { href: LocalizedHref }) {
  const locale = useLocale();
  const t = useTranslations('Header');
  const names = useTranslations('LanguageNames');

  return (
    <details data-dismiss className="group relative">
      <summary
        aria-label={t('languageMenu', { language: names(locale) })}
        className="flex min-h-12 cursor-pointer list-none items-center gap-1.5 rounded-md px-2 text-on-surface hover:bg-surface-container-low active:bg-surface-container-low [&::-webkit-details-marker]:hidden"
      >
        <GlobeIcon className="size-5 shrink-0 text-primary" />
        <span lang={locale}>{names(locale)}</span>
        <ChevronDownIcon className="size-4 shrink-0 transition-transform group-open:rotate-180" />
      </summary>
      <ul className="absolute right-0 z-20 mt-1 min-w-48 rounded-md border border-outline-variant bg-surface py-1 shadow-md">
        {routing.locales.map((option) => (
          <li key={option}>
            <Link
              href={href}
              locale={option}
              lang={option}
              hrefLang={option}
              data-choose-locale={option}
              aria-current={option === locale ? 'true' : undefined}
              className="flex min-h-12 items-center justify-between gap-3 px-4 text-on-surface hover:bg-surface-container-low active:bg-surface-container-low"
            >
              {names(option)}
              {option === locale && <CheckIcon className="size-5 shrink-0 text-primary" />}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
