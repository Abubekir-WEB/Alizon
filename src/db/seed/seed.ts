import { sql } from 'drizzle-orm';
import type { NeonDatabase } from 'drizzle-orm/neon-serverless';
import { buildSearchText } from '../../lib/search-normalize.ts';
import * as schema from '../schema/index.ts';
import { SEED_CATEGORIES, SEED_PRODUCTS, type Translated } from './data.ts';

type Db = NeonDatabase<typeof schema>;

const LOCALES = ['en', 'am', 'om'] as const;

function nameRows(names: Translated) {
  return LOCALES.map((locale) => ({
    locale,
    name: names[locale],
    // English is the source text; Amharic and Afaan Oromoo drafts wait for a native speaker.
    needsReview: locale !== 'en',
  }));
}

function idFor(ids: Map<string, number>, slug: string): number {
  const id = ids.get(slug);
  if (id === undefined) throw new Error(`Seed data refers to an unknown slug: "${slug}"`);
  return id;
}

/**
 * Inserts or updates the sample catalog in one transaction. Safe to run again:
 * rows are matched by slug (and locale), so re-running updates them in place.
 * For the dev and test databases only.
 */
export async function seedCatalog(db: Db): Promise<{ categories: number; products: number }> {
  return db.transaction(async (tx) => {
    const categoryRows = await tx
      .insert(schema.categories)
      .values(SEED_CATEGORIES.map((category, i) => ({ slug: category.slug, sortOrder: (i + 1) * 10 })))
      .onConflictDoUpdate({
        target: schema.categories.slug,
        set: { sortOrder: sql`excluded.sort_order`, isActive: true, updatedAt: sql`now()` },
      })
      .returning({ id: schema.categories.id, slug: schema.categories.slug });
    const categoryIds = new Map(categoryRows.map((row) => [row.slug, row.id]));

    await tx
      .insert(schema.categoryTranslations)
      .values(
        SEED_CATEGORIES.flatMap((category) =>
          nameRows(category.names).map((row) => ({ categoryId: idFor(categoryIds, category.slug), ...row })),
        ),
      )
      .onConflictDoUpdate({
        target: [schema.categoryTranslations.categoryId, schema.categoryTranslations.locale],
        set: { name: sql`excluded.name`, needsReview: sql`excluded.needs_review`, updatedAt: sql`now()` },
      });

    const productRows = await tx
      .insert(schema.products)
      .values(
        SEED_PRODUCTS.map((product, i) => ({
          slug: product.slug,
          categoryId: idFor(categoryIds, product.category),
          sizeValue: product.size,
          sizeUnit: product.unit,
          priceSantim: product.priceSantim,
          oldPriceSantim: product.oldPriceSantim ?? null,
          stockQuantity: product.stock ?? null,
          searchAliases: product.aliases ?? '',
          searchText: buildSearchText([product.names.en, product.names.am, product.names.om, product.aliases]),
          sortOrder: (i + 1) * 10,
        })),
      )
      .onConflictDoUpdate({
        target: schema.products.slug,
        set: {
          categoryId: sql`excluded.category_id`,
          sizeValue: sql`excluded.size_value`,
          sizeUnit: sql`excluded.size_unit`,
          priceSantim: sql`excluded.price_santim`,
          oldPriceSantim: sql`excluded.old_price_santim`,
          stockQuantity: sql`excluded.stock_quantity`,
          searchAliases: sql`excluded.search_aliases`,
          searchText: sql`excluded.search_text`,
          sortOrder: sql`excluded.sort_order`,
          isActive: true,
          updatedAt: sql`now()`,
        },
      })
      .returning({ id: schema.products.id, slug: schema.products.slug });
    const productIds = new Map(productRows.map((row) => [row.slug, row.id]));

    await tx
      .insert(schema.productTranslations)
      .values(
        SEED_PRODUCTS.flatMap((product) =>
          nameRows(product.names).map((row) => ({
            productId: idFor(productIds, product.slug),
            ...row,
            description: product.descriptions?.[row.locale] ?? null,
          })),
        ),
      )
      .onConflictDoUpdate({
        target: [schema.productTranslations.productId, schema.productTranslations.locale],
        set: {
          name: sql`excluded.name`,
          description: sql`excluded.description`,
          needsReview: sql`excluded.needs_review`,
          updatedAt: sql`now()`,
        },
      });

    return { categories: categoryRows.length, products: productRows.length };
  });
}
