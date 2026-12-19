import 'server-only';
import { and, eq, gt, inArray, ne, or, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { bannerTranslations, banners, categories, products } from '@/db/schema';
import {
  type BannerPlacement,
  type BannerText,
  type BannerTheme,
  type BannerTiming,
  chooseBanner,
  nextChangeAt,
} from '@/lib/banners';

// The shop's side of seasonal banners (docs/seasonal-banners-plan.md): the
// one banner a place shows now, and when that can next change, so the cached
// copy (src/server/banners-cache.ts) expires exactly then.

export type ShopBanner = BannerTiming & {
  theme: BannerTheme;
  imageKey: string | null;
  /** "Order before … for delivery by" this day (Addis Ababa), or null. */
  deliverBy: string | null;
  /** Without the language prefix; null: no link (none set, or its product or category is gone or hidden). */
  href: string | null;
  /** By language; English is always there (src/lib/banners.ts pickText). */
  texts: Partial<Record<string, BannerText>>;
};

export type PlacementBanner = { banner: ShopBanner | null; nextChangeAt: Date | null };

/** Approved banners of a place that show now or may later (not forced off, not ended unless forced on). */
async function candidates(placement: BannerPlacement, now: Date): Promise<ShopBanner[]> {
  const db = getDb();
  const rows = await db
    .select({
      banner: banners,
      categorySlug: categories.slug,
      categoryShown: sql<boolean>`(${categories.deletedAt} IS NULL AND ${categories.isActive})`,
      productSlug: products.slug,
      productShown: sql<boolean>`(${products.deletedAt} IS NULL AND ${products.isActive})`,
    })
    .from(banners)
    .leftJoin(categories, eq(categories.id, banners.linkCategoryId))
    .leftJoin(products, eq(products.id, banners.linkProductId))
    .where(
      and(
        eq(banners.placement, placement),
        eq(banners.status, 'scheduled'),
        ne(banners.override, 'force_off'),
        or(eq(banners.override, 'force_on'), gt(banners.endsAt, now)),
      ),
    );
  if (rows.length === 0) return [];
  const texts = await db
    .select()
    .from(bannerTranslations)
    .where(inArray(bannerTranslations.bannerId, rows.map((row) => row.banner.id)));

  return rows.map(({ banner, categorySlug, categoryShown, productSlug, productShown }) => {
    const href = bannerHref(banner.linkQuery, categoryShown ? categorySlug : null, productShown ? productSlug : null);
    return {
      id: banner.id,
      placement: banner.placement,
      status: banner.status,
      override: banner.override,
      priority: banner.priority,
      startsAt: banner.startsAt,
      endsAt: banner.endsAt,
      theme: banner.theme,
      imageKey: banner.imageKey,
      deliverBy: banner.deliverBy,
      href,
      texts: Object.fromEntries(
        texts
          .filter((text) => text.bannerId === banner.id)
          .map((text) => [text.locale, { title: text.title, subtitle: text.subtitle, buttonText: text.buttonText, imageAlt: text.imageAlt }]),
      ),
    };
  });
}

/** A banner's link in the shop (without the language prefix), from its collection query or a shown category or product. */
export function bannerHref(linkQuery: string | null, categorySlug: string | null, productSlug: string | null): string | null {
  if (linkQuery !== null) return linkQuery ? `/products?${linkQuery}` : '/products';
  if (categorySlug) return `/categories/${categorySlug}`;
  if (productSlug) return `/products/${productSlug}`;
  return null;
}

/** The banner a place shows at `now` (one at most), and when that can next change. */
export async function bannerForPlacement(input: { placement: BannerPlacement }, context: { now: Date }): Promise<PlacementBanner> {
  const list = await candidates(input.placement, context.now);
  return { banner: chooseBanner(list, input.placement, context.now), nextChangeAt: nextChangeAt(list, context.now) };
}
