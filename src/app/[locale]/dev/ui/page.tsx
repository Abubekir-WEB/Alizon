import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { CategoryChip, CategoryTile } from '@/components/shop/category-links';
import { ProductGrid } from '@/components/shop/product-card';
import { bestSellers } from '@/components/shop/product-browser';
import { SectionHeading } from '@/components/shop/section-heading';
import { ProductGridSkeleton } from '@/components/shop/skeletons';
import { badge, pillAccent, pillOutline, pillPrimary, pillTonal } from '@/components/ui/styles';
import { getCachedCategories, getCachedShopProducts } from '@/server/catalog-cache';

// /<locale>/dev/ui: the Stitch shared components in their states, for checking them against the
// design (docs/stitch-home-step1.md). Development only: production builds answer 404. Captions are
// for developers (English only); the components' own text comes from the messages.

export const metadata: Metadata = { robots: { index: false } };

export default async function DevUiPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  const locale = await getLocale();
  const cart = await getTranslations('AddToCart');
  const browse = await getTranslations('Browse');
  const [categories, products] = await Promise.all([getCachedCategories(locale), getCachedShopProducts(locale)]);
  const real = await bestSellers(products, 2);
  const sample = real[0];
  // Made-up states for checking the card (their Add answers "no longer sold": the error state).
  const states = sample
    ? [
        { ...sample, id: -1, slug: 'dev-discount', oldPriceSantim: sample.priceSantim + 2500 },
        { ...sample, id: -2, slug: 'dev-out', inStock: false },
        { ...sample, id: -3, slug: 'dev-no-photo', imageKey: null },
        { ...sample, id: -4, slug: 'dev-long', name: `${sample.name} ${sample.name} ${sample.name} ${sample.name}` },
      ]
    : [];

  return (
    <main className="mx-auto flex max-w-[1200px] flex-col gap-section px-page-margin py-gutter-xl">
      <h1 className="font-headline text-headline-lg">Stitch components ({locale})</h1>

      <Group title="Buttons: default; tab to see focus, hover with a mouse; the third of each row is loading">
        {[pillPrimary, pillOutline, pillTonal, pillAccent].map((style) => (
          <div key={style} className="flex flex-wrap items-center gap-gutter-md">
            <button type="button" className={style}>
              {cart('addToCart')}
            </button>
            <button type="button" className={`${style} w-48`}>
              {cart('add')}
            </button>
            <button type="button" aria-disabled className={style}>
              {cart('adding')}
            </button>
          </div>
        ))}
      </Group>

      <Group title="Badge">
        <span className={`${badge} self-start bg-error text-on-error`}>Save ETB 25.00</span>
      </Group>

      <Group title="Section heading, without and with See all">
        <SectionHeading id="dev-h1" title={browse('bestSellers')} />
        <SectionHeading id="dev-h2" title={browse('bestSellers')} seeAll={{ href: '/products?sort=best', label: browse('bestSellers') }} />
      </Group>

      <Group title="Category chips (first selected) and tiles">
        <div className="flex gap-gutter-sm overflow-x-auto pb-gutter-xs">
          {categories.map((category, i) => (
            <CategoryChip key={category.slug} category={category} selected={i === 0} />
          ))}
        </div>
        <ul className="grid grid-cols-3 gap-gutter-md lg:grid-cols-6">
          {categories.map((category) => (
            <li key={category.slug} className="grid">
              <CategoryTile category={category} />
            </li>
          ))}
        </ul>
      </Group>

      <Group title="Product cards: two real products (Add, then the stepper), then discount, out of stock, no photo, long name">
        <ProductGrid products={[...real, ...states]} />
      </Group>

      <Group title="Skeleton">
        <ProductGridSkeleton />
      </Group>
    </main>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-gutter-md">
      <h2 className="font-label text-label-md text-on-surface-variant">{title}</h2>
      {children}
    </section>
  );
}
