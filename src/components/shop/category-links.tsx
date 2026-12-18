import { Link } from '@/i18n/navigation';
import type { CategoryTile as CategoryData } from '@/server/catalog';

// The two Stitch category shapes: a chip (phones, in a row that scrolls sideways) and a tile
// (from 1024 px). Both are links to the category page. Stitch's tiles have a round photo; categories
// have no photo the admin can set yet, so tiles show the name only (Milestone 8.6 list).

/** A category chip; `selected` fills it (the category being shown). */
export function CategoryChip({ category, selected = false }: { category: CategoryData; selected?: boolean }) {
  return (
    <Link
      href={`/categories/${category.slug}`}
      aria-current={selected ? 'page' : undefined}
      className={`inline-flex min-h-11 shrink-0 items-center rounded-sm px-gutter-md py-gutter-xs font-label text-label-md whitespace-nowrap transition duration-state-change motion-safe:active:scale-[0.97] ${
        selected
          ? 'bg-primary text-on-primary'
          : 'border border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container'
      }`}
    >
      {category.name}
    </Link>
  );
}

/** A category tile: the name in a bordered box whose border turns green on hover. */
export function CategoryTile({ category }: { category: CategoryData }) {
  return (
    <Link
      href={`/categories/${category.slug}`}
      className="flex min-h-11 flex-col items-center justify-center gap-gutter-sm rounded-md border border-outline-variant bg-surface-container-low p-gutter-md text-center font-title text-title-sm text-on-surface transition-colors duration-state-change hover:border-primary wrap-anywhere"
    >
      {category.name}
    </Link>
  );
}
