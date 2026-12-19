import { useLocale, useTranslations } from 'next-intl';
import { CheckIcon, ChevronDownIcon } from '@/components/ui/icons';
import { Link, type LocalizedHref } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

/**
 * The desktop language switcher (DESIGN.md §6), drawn like Stitch's pill select:
 * each language in its own name and script, never flags. Links go to the same
 * page in the other language. A <details> disclosure: it opens without JavaScript.
 * `data-dismiss`: closes on Escape or a tap outside; `data-choose-locale` saves
 * the choice (dismiss-menus-script.ts).
 */
export function LanguageMenu({ href }: { href: LocalizedHref }) {
  const locale = useLocale();
  const t = useTranslations('Header');
  const names = useTranslations('LanguageNames');

  return (
    <details data-dismiss className="group relative">
      <summary
        aria-label={t('languageMenu', { language: names(locale) })}
        className="flex min-h-11 cursor-pointer list-none items-center gap-gutter-xs rounded-full border border-outline-variant bg-surface-container-low px-gutter-md font-label text-label-md text-on-surface transition-colors duration-state-change hover:border-primary [&::-webkit-details-marker]:hidden"
      >
        <span lang={locale}>{names(locale)}</span>
        <ChevronDownIcon className="size-4 shrink-0 motion-safe:transition-transform group-open:rotate-180" />
      </summary>
      <ul className="absolute right-0 z-20 mt-gutter-xs min-w-48 rounded-md border border-outline-variant bg-surface-container-lowest py-gutter-xs shadow-md">
        {routing.locales.map((option) => (
          <li key={option}>
            <Link
              href={href}
              locale={option}
              lang={option}
              hrefLang={option}
              data-choose-locale={option}
              aria-current={option === locale ? 'true' : undefined}
              className="flex min-h-11 items-center justify-between gap-gutter-md px-gutter-lg font-label text-label-md text-on-surface hover:bg-surface-container-low"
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

/**
 * The phone and tablet language switcher, as in Stitch: the three languages side
 * by side, the current one filled. Plain links to the same page in each language.
 */
export function LanguageButtons({ href, className = '' }: { href: LocalizedHref; className?: string }) {
  const locale = useLocale();
  const t = useTranslations('Header');
  const names = useTranslations('LanguageNames');

  return (
    <nav aria-label={t('languageMenu', { language: names(locale) })} className={className}>
      <ul className="flex flex-wrap items-center gap-gutter-xs">
        {routing.locales.map((option) => (
          <li key={option}>
            {/* No prefetch: visible on every phone page, it would load this page in two more languages. */}
            <Link
              href={href}
              prefetch={false}
              locale={option}
              lang={option}
              hrefLang={option}
              data-choose-locale={option}
              aria-current={option === locale ? 'true' : undefined}
              className={`inline-flex min-h-11 items-center rounded-sm px-gutter-sm font-label text-label-sm transition-colors duration-state-change ${
                option === locale ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface-variant'
              }`}
            >
              {names(option)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
