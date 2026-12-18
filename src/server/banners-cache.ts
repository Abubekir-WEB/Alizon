import 'server-only';
import { revalidateTag, updateTag } from 'next/cache';
import { after } from 'next/server';

// The shop's cached seasonal banners (docs/seasonal-banners-plan.md §5, §13).
// Admin changes expire them at once with refreshBanners(), like the catalog
// (src/server/catalog-cache.ts).

/** Cache tag on all banner data. */
export const BANNERS_TAG = 'banners';

/** See SLOW_RENDER_MS in catalog-cache.ts: a render that started before the change may save after it. */
const SLOW_RENDER_MS = 15_000;

/** After an admin change to a banner: refresh the shop's cached banners now, and once more after slow renders. */
export function refreshBanners(from: 'action' | 'route'): void {
  if (from === 'action') updateTag(BANNERS_TAG);
  else revalidateTag(BANNERS_TAG, { expire: 0 });
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, SLOW_RENDER_MS));
    revalidateTag(BANNERS_TAG, { expire: 0 });
  });
}
