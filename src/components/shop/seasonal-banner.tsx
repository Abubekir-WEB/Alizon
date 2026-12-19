import type { ReactNode } from 'react';
import { Link } from '@/i18n/navigation';
import type { BannerPlacement, BannerText, BannerTheme } from '@/lib/banners';
import { productImage } from '@/lib/image-url';

// A seasonal banner (docs/seasonal-banners-plan.md §2): plain server HTML, no
// script, nothing that moves. One distinctive thing, the woven tibeb edge on
// the left (CSS only); everything else is quiet. The home and category places
// get a card with an outline button and an optional picture in a fixed 4:3
// box (nothing shifts when it loads); the cart and checkout get a text strip
// with a link, so the total and the main button keep their place.

/** Fill, text color and the edge's two threads of each theme (colors only in globals.css). */
const THEMES: Record<BannerTheme, string> = {
  coffee: 'bg-coffee text-white [--tibeb-a:var(--color-teff)] [--tibeb-b:var(--color-coffee)]',
  indigo: 'bg-indigo text-white [--tibeb-a:var(--color-sky)] [--tibeb-b:var(--color-indigo)]',
  teff: 'bg-teff text-on-surface [--tibeb-a:var(--color-coffee)] [--tibeb-b:var(--color-teff)]',
  sky: 'bg-sky text-on-surface [--tibeb-a:var(--color-indigo)] [--tibeb-b:var(--color-sky)]',
};

/** The focus ring in the banner's text color (the shop's green ring would vanish on coffee or indigo). */
const ring = 'focus-visible:outline-current';

export type SeasonalBannerProps = {
  id: number;
  placement: BannerPlacement;
  theme: BannerTheme;
  text: BannerText & { lang: string };
  href: string | null;
  imageKey: string | null;
  /** The "order before … for holiday delivery" line, read from real delivery times. */
  deliveryLine?: ReactNode;
  /** 2 in the shop; deeper inside the admin's preview. */
  headingLevel?: 2 | 3 | 4;
};

export function SeasonalBanner({ id, placement, theme, text, href, imageKey, deliveryLine, headingLevel = 2 }: SeasonalBannerProps) {
  const Heading = `h${headingLevel}` as const;
  const titleId = `banner-${id}-${placement}-title`;
  const link = href && text.buttonText ? { href, label: text.buttonText } : null;

  if (placement === 'cart' || placement === 'checkout_side') {
    return (
      <section aria-labelledby={titleId} lang={text.lang} className={`flex overflow-hidden rounded-md ${THEMES[theme]}`}>
        <div aria-hidden="true" className="tibeb w-3 shrink-0" />
        <div className="flex min-w-0 flex-col px-3 py-2">
          <Heading id={titleId} className="font-semibold wrap-anywhere">
            {text.title}
          </Heading>
          {link && (
            <Link href={link.href} className={`inline-flex min-h-12 items-center self-start underline underline-offset-4 ${ring}`}>
              {link.label}
            </Link>
          )}
          {deliveryLine}
        </div>
      </section>
    );
  }

  const photo = imageKey ? productImage(imageKey) : null;
  return (
    <section aria-labelledby={titleId} lang={text.lang} className={`flex overflow-hidden rounded-md ${THEMES[theme]}`}>
      <div aria-hidden="true" className="tibeb w-3 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">
        <div className="flex items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <Heading id={titleId} className="text-xl font-semibold wrap-anywhere">
              {text.title}
            </Heading>
            {text.subtitle && <p className="wrap-anywhere">{text.subtitle}</p>}
          </div>
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element -- already sized WebP files; the box keeps its place
            <img
              src={photo.src}
              srcSet={photo.srcSet}
              sizes="(min-width: 768px) 224px, 112px"
              width={112}
              height={84}
              // The home hero's banner is the first thing on the page: its photo doesn't wait.
              loading={placement === 'home_hero' ? 'eager' : 'lazy'}
              decoding="async"
              alt={text.imageAlt ?? ''}
              className="aspect-4/3 w-28 shrink-0 rounded-md object-cover md:w-56"
            />
          )}
        </div>
        {link && (
          <Link
            href={link.href}
            className={`inline-flex min-h-12 items-center justify-center rounded-md border-2 border-current px-4 font-semibold md:self-start ${ring}`}
          >
            {link.label}
          </Link>
        )}
        {deliveryLine}
      </div>
    </section>
  );
}
