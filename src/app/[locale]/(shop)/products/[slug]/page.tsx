import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { Breadcrumbs } from '@/components/shop/breadcrumbs';
import { PageMain } from '@/components/shop/page-main';
import { ProductPhoto } from '@/components/shop/product-card';
import { ShopHeader } from '@/components/shop/shop-header';
import { ProductDetailsSkeleton } from '@/components/shop/skeletons';
import { Price } from '@/components/ui/price';
import { SizeText } from '@/components/ui/size-text';
import { notFoundMetadata } from '@/lib/not-found-metadata';
import { getCachedProduct, getCachedProductSlugs } from '@/server/catalog-cache';

type Props = PageProps<'/[locale]/products/[slug]'>;

// Fully static, like category pages: known products are prerendered at build
// time, a new slug is rendered once on its first visit (unknown slug: 404).
export const ensureStatic = 'navigation';

export async function generateStaticParams() {
  const slugs = await getCachedProductSlugs();
  // Cache Components needs at least one value; an empty catalog gets a 404 placeholder.
  return slugs.length > 0 ? slugs.map((slug) => ({ slug })) : [{ slug: '__empty__' }];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const product = await getCachedProduct(slug, await getLocale());
  return product ? { title: product.name } : notFoundMetadata();
}

export default function ProductPage({ params }: Props) {
  // The URL is read inside <Suspense>, so the shared App Shell stays URL-free.
  const path = params.then(({ slug }) => `/products/${slug}`);
  return (
    <>
      <ShopHeader path={path} />
      <PageMain className="mx-auto max-w-5xl px-4 pb-12">
        <Suspense fallback={<ProductDetailsSkeleton />}>
          <ProductDetails params={params} />
        </Suspense>
      </PageMain>
    </>
  );
}

async function ProductDetails({ params }: Pick<Props, 'params'>) {
  const { slug } = await params;
  const product = await getCachedProduct(slug, await getLocale());
  if (!product) notFound();
  const t = await getTranslations('Catalog');

  // The "Add to cart" sticky bar (data-tour="add-to-cart") comes in Milestone 2.
  return (
    <>
      <Breadcrumbs items={[{ href: `/categories/${product.category.slug}`, label: product.category.name }]} />
      <div className="grid gap-4 sm:grid-cols-2">
        <ProductPhoto priceSantim={product.priceSantim} oldPriceSantim={product.oldPriceSantim} large />
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold text-primary-dark wrap-anywhere">{product.name}</h1>
          <p className="text-text-muted">
            <SizeText value={product.sizeValue} unit={product.sizeUnit} />
          </p>
          <Price priceSantim={product.priceSantim} oldPriceSantim={product.oldPriceSantim} large />
          {!product.inStock && <p className="font-semibold text-error">{t('outOfStock')}</p>}
          {product.description && <p className="mt-2">{product.description}</p>}
        </div>
      </div>
    </>
  );
}
