import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { AddToCartBar } from '@/components/cart/add-to-cart';
import { Breadcrumbs } from '@/components/shop/breadcrumbs';
import { PageMain } from '@/components/shop/page-main';
import { bestSellers } from '@/components/shop/product-browser';
import { ProductGrid } from '@/components/shop/product-card';
import { ProductGallery } from '@/components/shop/product-gallery';
import { ShopHeader } from '@/components/shop/shop-header';
import { ProductDetailsSkeleton } from '@/components/shop/skeletons';
import { Price } from '@/components/ui/price';
import { SizeText } from '@/components/ui/size-text';
import { textLink } from '@/components/ui/styles';
import { getPathname, Link } from '@/i18n/navigation';
import { notFoundMetadata } from '@/lib/not-found-metadata';
import type { ProductDetails } from '@/server/catalog';
import { getCachedProduct, getCachedProductFacts, getCachedProductSlugs, getCachedShopProducts } from '@/server/catalog-cache';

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
      <ShopHeader path={path} deliveryLine={false} />
      <PageMain className="mx-auto max-w-5xl px-4">
        <Suspense fallback={<ProductDetailsSkeleton />}>
          <ProductDetails params={params} />
        </Suspense>
      </PageMain>
    </>
  );
}

async function ProductDetails({ params }: Pick<Props, 'params'>) {
  const { slug } = await params;
  const locale = await getLocale();
  const product = await getCachedProduct(slug, locale);
  if (!product) notFound();
  const t = await getTranslations('Catalog');
  const cart = await getTranslations('AddToCart');

  return (
    <>
      <Breadcrumbs items={[{ href: `/categories/${product.category.slug}`, label: product.category.name }]} />
      <div className="grid gap-4 sm:grid-cols-2">
        <ProductGallery product={product} />
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold text-primary-container wrap-anywhere">{product.name}</h1>
          <p className="text-on-surface-variant">
            <SizeText value={product.sizeValue} unit={product.sizeUnit} />
          </p>
          <Price priceSantim={product.priceSantim} oldPriceSantim={product.oldPriceSantim} large />
          {!product.inStock && <p className="font-semibold text-error">{t('outOfStock')}</p>}
          {product.description && <p className="mt-2">{product.description}</p>}
          <Link
            href={{ pathname: '/lists/add', query: { product: String(product.id) } }}
            prefetch={false}
            className={`${textLink} self-start`}
          >
            {t('addToList')}
          </Link>
        </div>
      </div>
      <Related product={product} />
      {/* Stock shown here can be up to an hour old (cached page): the server checks it again on "Add". */}
      {product.inStock && (
        <AddToCartBar
          productId={product.id}
          locale={locale}
          cartHref={getPathname({ href: '/cart', locale })}
          labels={{
            addToCart: cart('addToCart'),
            adding: cart('adding'),
            quantity: cart('quantity'),
            decrease: cart('decrease'),
            increase: cart('increase'),
            viewCart: cart('viewCart'),
            networkError: cart('networkError'),
          }}
        />
      )}
    </>
  );
}

const RELATED_COUNT = 4;

/** More from the same category, then best sellers: never this product, never twice. */
async function Related({ product }: { product: ProductDetails }) {
  const locale = await getLocale();
  const [t, browse, all, facts] = await Promise.all([
    getTranslations('Catalog'),
    getTranslations('Browse'),
    getCachedShopProducts(locale),
    getCachedProductFacts(),
  ]);
  const others = all.filter((p) => p.id !== product.id);
  const category = new Set(facts.filter((f) => f.categorySlug === product.category.slug).map((f) => f.id));
  const sameCategory = others.filter((p) => category.has(p.id) && p.inStock).slice(0, RELATED_COUNT);
  const taken = new Set(sameCategory.map((p) => p.id));
  const popular = await bestSellers(others.filter((p) => !taken.has(p.id)), RELATED_COUNT);
  const subheading = 'mb-3 text-xl font-semibold text-primary-container';
  return (
    <>
      {sameCategory.length > 0 && (
        <section aria-labelledby="related-category" className="mt-8">
          <h2 id="related-category" className={subheading}>
            {t('moreFrom', { category: product.category.name })}
          </h2>
          <ProductGrid products={sameCategory} />
        </section>
      )}
      {popular.length > 0 && (
        <section aria-labelledby="related-best" className="mt-8">
          <h2 id="related-best" className={subheading}>
            {browse('bestSellers')}
          </h2>
          <ProductGrid products={popular} />
        </section>
      )}
    </>
  );
}
