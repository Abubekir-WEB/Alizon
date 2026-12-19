import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { NeonDatabase } from 'drizzle-orm/neon-serverless';
import { addDays, localDate, localTimeToUtc } from '../../lib/addis-time.ts';
import { buildSearchText } from '../../lib/search-normalize.ts';
import { generateSlots } from '../delivery-slots.ts';
import * as schema from '../schema/index.ts';
import {
  SEED_BANNERS,
  SEED_CATEGORIES,
  SEED_PRODUCTS,
  SEED_SLOT_TEMPLATES,
  SEED_ZONES,
  type SeedSlotTemplate,
  type Translated,
} from './data.ts';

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

/** ISO weekdays, 1 = Monday ... 7 = Sunday: the sample times run every day. */
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

/**
 * Inserts or updates the sample delivery areas and weekly delivery times in one
 * transaction (areas matched by slug, times by weekday and clock times), then
 * makes the coming days' slots from the templates, as the daily job does. Safe
 * to run again. For the dev and test databases only.
 */
export async function seedDelivery(
  db: Db,
  { now }: { now: Date },
): Promise<{ zones: number; templates: number; slots: number }> {
  const counts = await db.transaction(async (tx) => {
    const zoneRows = await tx
      .insert(schema.deliveryZones)
      .values(
        SEED_ZONES.map((zone, i) => ({
          slug: zone.slug,
          feeSantim: zone.feeSantim,
          minimumOrderSantim: zone.minimumOrderSantim,
          searchAliases: zone.aliases,
          searchText: buildSearchText([
            ...LOCALES.flatMap((locale) => [zone.names[locale], zone.neighborhoods[locale]]),
            zone.aliases,
          ]),
          sortOrder: (i + 1) * 10,
        })),
      )
      .onConflictDoUpdate({
        target: schema.deliveryZones.slug,
        set: {
          feeSantim: sql`excluded.fee_santim`,
          minimumOrderSantim: sql`excluded.minimum_order_santim`,
          searchAliases: sql`excluded.search_aliases`,
          searchText: sql`excluded.search_text`,
          sortOrder: sql`excluded.sort_order`,
          isActive: true,
          updatedAt: sql`now()`,
        },
      })
      .returning({ id: schema.deliveryZones.id, slug: schema.deliveryZones.slug });
    const zoneIds = new Map(zoneRows.map((row) => [row.slug, row.id]));

    await tx
      .insert(schema.deliveryZoneTranslations)
      .values(
        SEED_ZONES.flatMap((zone) =>
          LOCALES.map((locale) => ({
            zoneId: idFor(zoneIds, zone.slug),
            locale,
            name: zone.names[locale],
            neighborhoods: zone.neighborhoods[locale],
            // English is the source text; Amharic and Afaan Oromoo drafts wait for a native speaker.
            needsReview: locale !== 'en',
          })),
        ),
      )
      .onConflictDoUpdate({
        target: [schema.deliveryZoneTranslations.zoneId, schema.deliveryZoneTranslations.locale],
        set: {
          name: sql`excluded.name`,
          neighborhoods: sql`excluded.neighborhoods`,
          needsReview: sql`excluded.needs_review`,
          updatedAt: sql`now()`,
        },
      });

    const templateRows = await tx
      .insert(schema.deliverySlotTemplates)
      .values(
        SEED_SLOT_TEMPLATES.flatMap(({ startMinute, endMinute, capacity, cutoffMinutes }) =>
          WEEKDAYS.map((weekday) => ({ weekday, startMinute, endMinute, capacity, cutoffMinutes })),
        ),
      )
      .onConflictDoUpdate({
        target: [
          schema.deliverySlotTemplates.weekday,
          schema.deliverySlotTemplates.startMinute,
          schema.deliverySlotTemplates.endMinute,
        ],
        set: {
          capacity: sql`excluded.capacity`,
          cutoffMinutes: sql`excluded.cutoff_minutes`,
          isActive: true,
          updatedAt: sql`now()`,
        },
      })
      .returning({
        id: schema.deliverySlotTemplates.id,
        startMinute: schema.deliverySlotTemplates.startMinute,
        endMinute: schema.deliverySlotTemplates.endMinute,
      });

    // Each template serves exactly the areas the sample data names.
    const byTimes = new Map<string, SeedSlotTemplate>(
      SEED_SLOT_TEMPLATES.map((template) => [`${template.startMinute}-${template.endMinute}`, template]),
    );
    await tx.delete(schema.deliverySlotTemplateZones).where(
      inArray(
        schema.deliverySlotTemplateZones.templateId,
        templateRows.map((row) => row.id),
      ),
    );
    await tx.insert(schema.deliverySlotTemplateZones).values(
      templateRows.flatMap((row) =>
        (byTimes.get(`${row.startMinute}-${row.endMinute}`)?.zones ?? []).map((slug) => ({
          templateId: row.id,
          zoneId: idFor(zoneIds, slug),
        })),
      ),
    );
    return { zones: zoneRows.length, templates: templateRows.length };
  });
  const { created } = await generateSlots(db, { now });
  return { ...counts, slots: created };
}

/**
 * Adds the sample banners as drafts (dev database only): each starts 30 days
 * after `now` and runs a week, written by the first owner account. A sample
 * whose occasion and place already have a banner is left out, so running it
 * again adds nothing. Null when there is no owner account yet.
 */
export async function seedBanners(db: Db, { now }: { now: Date }): Promise<number | null> {
  const [owner] = await db
    .select({ id: schema.adminUsers.id })
    .from(schema.adminUsers)
    .where(eq(schema.adminUsers.role, 'owner'))
    .orderBy(asc(schema.adminUsers.id))
    .limit(1);
  if (!owner) return null;
  const startDay = addDays(localDate(now), 30);
  return db.transaction(async (tx) => {
    let added = 0;
    for (const sample of SEED_BANNERS) {
      const [existing] = await tx
        .select({ id: schema.banners.id })
        .from(schema.banners)
        .where(and(eq(schema.banners.occasion, sample.occasion), eq(schema.banners.placement, sample.placement)))
        .limit(1);
      if (existing) continue;
      const [banner] = await tx
        .insert(schema.banners)
        .values({
          occasion: sample.occasion,
          placement: sample.placement,
          theme: sample.theme,
          status: 'draft',
          startsAt: localTimeToUtc(startDay, 0),
          endsAt: localTimeToUtc(addDays(startDay, 7), 0),
          linkQuery: sample.linkQuery ?? null,
          createdBy: owner.id,
          updatedBy: owner.id,
        })
        .returning({ id: schema.banners.id });
      await tx.insert(schema.bannerTranslations).values(
        LOCALES.map((locale) => ({
          bannerId: banner.id,
          locale,
          title: sample.text[locale].title,
          subtitle: sample.text[locale].subtitle ?? null,
          buttonText: sample.text[locale].button ?? null,
          // English is the source text; Amharic and Afaan Oromoo drafts wait for a native speaker.
          needsReview: locale !== 'en',
        })),
      );
      added += 1;
    }
    return added;
  });
}
