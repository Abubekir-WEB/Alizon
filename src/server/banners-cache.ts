import 'server-only';
import { cacheLife, cacheTag, revalidateTag, updateTag } from 'next/cache';
import { after } from 'next/server';
import { type BannerPlacement, bannerCacheLife } from '@/lib/banners';
import { bannerForPlacement } from './banners';
import { CATALOG_TAG } from './catalog-cache';

// The shop's cached seasonal banners (docs/seasonal-banners-plan.md §5, §13).
// Admin changes expire them at once with refreshBanners(), like the catalog
// (src/server/catalog-cache.ts), one place at a time.

/** Cache tag on one place's banner: a change refreshes only the pages of that place. */
export function bannerTag(placement: BannerPlacement): string {
  return `banners-${placement}`;
}

/** See SLOW_RENDER_MS in catalog-cache.ts: a render that started before the change may save after it. */
const SLOW_RENDER_MS = 15_000;

/**
 * After an admin change the shop can see (a banner that was or now is
 * approved; drafts never show): refresh that place's cached banner now, and
 * once more after slow renders. Nothing for null, so drafts don't make every
 * shop page render again.
 */
export function refreshBanners(from: 'action' | 'route', placement: BannerPlacement | null): void {
  if (!placement) return;
  const tag = bannerTag(placement);
  if (from === 'action') updateTag(tag);
  else revalidateTag(tag, { expire: 0 });
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, SLOW_RENDER_MS));
    revalidateTag(tag, { expire: 0 });
  });
}

/**
 * The banner a place shows now, cached until what it shows can next change
 * (bannerCacheLife): no database read per visit, and shop pages stay static.
 * Also refreshed by catalog changes (a hidden product or category drops the link).
 */
export async function getCachedBanner(placement: BannerPlacement) {
  'use cache';
  cacheTag(bannerTag(placement), CATALOG_TAG);
  const now = new Date();
  const { banner, nextChangeAt } = await bannerForPlacement({ placement }, { now });
  cacheLife(bannerCacheLife(nextChangeAt, now));
  return banner;
}
