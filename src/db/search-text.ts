// Rebuilds the stored search text of every product and delivery area from its
// names and aliases (npm run jobs -- rebuild-search-text), after a change to
// buildSearchText (src/lib/search-normalize.ts), e.g. Milestone 8.6's Latin
// spelling of Amharic names. Saving a product or an area in the admin does the
// same for that one row. Node runs this file as is (relative imports, `.ts`).
import { eq } from 'drizzle-orm';
import type { NeonDatabase } from 'drizzle-orm/neon-serverless';
import { buildSearchText } from '../lib/search-normalize.ts';
import * as schema from './schema/index.ts';

type Db = NeonDatabase<typeof schema>;
const { deliveryZones, deliveryZoneTranslations, products, productTranslations } = schema;

/** Returns how many rows got a new search text. */
export async function rebuildSearchText(db: Db): Promise<{ products: number; zones: number }> {
  const productRows = await db.select({ id: products.id, aliases: products.searchAliases, text: products.searchText }).from(products);
  const productNames = await db.select().from(productTranslations);
  let productCount = 0;
  for (const row of productRows) {
    const names = productNames.filter((name) => name.productId === row.id).map((name) => name.name);
    const text = buildSearchText([...names, row.aliases]);
    if (text === row.text) continue;
    await db.update(products).set({ searchText: text }).where(eq(products.id, row.id));
    productCount++;
  }

  const zoneRows = await db.select({ id: deliveryZones.id, aliases: deliveryZones.searchAliases, text: deliveryZones.searchText }).from(deliveryZones);
  const zoneNames = await db.select().from(deliveryZoneTranslations);
  let zoneCount = 0;
  for (const row of zoneRows) {
    const names = zoneNames.filter((name) => name.zoneId === row.id).flatMap((name) => [name.name, name.neighborhoods]);
    const text = buildSearchText([...names, row.aliases]);
    if (text === row.text) continue;
    await db.update(deliveryZones).set({ searchText: text }).where(eq(deliveryZones.id, row.id));
    zoneCount++;
  }
  return { products: productCount, zones: zoneCount };
}
