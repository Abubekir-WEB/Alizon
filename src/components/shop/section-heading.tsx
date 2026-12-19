import { ArrowForwardIcon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';

/**
 * A home section's heading (Stitch): headline size, larger from 1024 px, with an optional
 * "See all" link at the end of the row.
 */
export function SectionHeading({
  id,
  title,
  seeAll,
}: {
  id: string;
  title: string;
  /** `prefetch: false` where the page's script would count against the home page's budget (DESIGN.md §8). */
  seeAll?: { href: string; label: string; prefetch?: false };
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-gutter-md">
      <h2 id={id} className="font-headline text-headline-md text-on-surface lg:text-headline-lg">
        {title}
      </h2>
      {seeAll && (
        <Link
          href={seeAll.href}
          prefetch={seeAll.prefetch}
          className="inline-flex min-h-11 items-center gap-gutter-xs font-label text-label-lg text-primary hover:underline"
        >
          {seeAll.label}
          <ArrowForwardIcon className="size-[18px] shrink-0" />
        </Link>
      )}
    </div>
  );
}
