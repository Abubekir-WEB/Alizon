import 'server-only';
import { randomBytes } from 'node:crypto';
import { and, count, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { productImages, products } from '@/db/schema';
import { processProductPhoto } from '../images/process';
import { type ImageStorage, imageStorage } from '../images/storage';
import { writeAudit } from '../audit';
import { type AdminContext, adminActor, authorize } from './auth';

// A product's photo (Milestone 4): the owner uploads one, it is checked and
// turned into two WebP files (../images/process.ts), stored under a new key
// that is never reused, and the product points at it. Removing a photo only
// clears that pointer; stored files are kept (a few KB each), so an order
// page or a cached shop page that still names them keeps working.
// Extra photos (Milestone 8.6) work the same way, in product_images: up to
// MAX_EXTRA_PHOTOS after the main one, for the product page's gallery.

/** Photos after the main one: five in all. */
export const MAX_EXTRA_PHOTOS = 4;

export type PhotoResult =
  | { status: 'done'; imageKey: string | null }
  | { status: 'not_found' }
  | { status: 'invalid'; problem: 'image_missing' | 'image_type' | 'image_too_large' | 'too_many_photos' | 'main_photo_first' }
  /** No storage is set up (production without IMAGE_STORAGE). */
  | { status: 'not_configured' };

const idSchema = z.coerce.number().int().positive().max(2_147_483_647);

export async function uploadProductPhoto(
  input: { productId: unknown; bytes: Uint8Array | null; extra?: boolean },
  context: AdminContext & { storage?: ImageStorage },
): Promise<PhotoResult> {
  const admin = await authorize(context, 'catalog.manage');
  const productId = idSchema.safeParse(input.productId);
  if (!productId.success) return { status: 'not_found' };
  if (!input.bytes || input.bytes.byteLength === 0) return { status: 'invalid', problem: 'image_missing' };
  const storage = context.storage ?? imageStorage();
  if (!storage) return { status: 'not_configured' };

  const db = getDb();
  const [exists] = await db
    .select({ deletedAt: products.deletedAt, imageKey: products.imageKey })
    .from(products)
    .where(eq(products.id, productId.data));
  if (!exists || exists.deletedAt) return { status: 'not_found' };
  if (input.extra && !exists.imageKey) return { status: 'invalid', problem: 'main_photo_first' };
  const photo = await processProductPhoto(input.bytes);
  if (!photo.ok) return { status: 'invalid', problem: photo.problem };

  const imageKey = `products/${randomBytes(16).toString('hex')}`;
  for (const file of photo.files) await storage.put(`${imageKey}-${file.width}.webp`, file.body, 'image/webp');

  return db.transaction(async (tx): Promise<PhotoResult> => {
    const [before] = await tx
      .select({ imageKey: products.imageKey, deletedAt: products.deletedAt })
      .from(products)
      .where(eq(products.id, productId.data))
      .for('update');
    if (!before || before.deletedAt) return { status: 'not_found' };
    if (input.extra) {
      // The product row is locked: two uploads at once can't both take the last place.
      const [{ extras }] = await tx
        .select({ extras: count() })
        .from(productImages)
        .where(eq(productImages.productId, productId.data));
      if (extras >= MAX_EXTRA_PHOTOS) return { status: 'invalid', problem: 'too_many_photos' };
      await tx.insert(productImages).values({ productId: productId.data, imageKey });
      await writeAudit(tx, [
        {
          ...adminActor(admin),
          action: 'product.photo_added',
          entityType: 'product',
          entityId: String(productId.data),
          before: null,
          after: { imageKey },
        },
      ]);
      return { status: 'done', imageKey };
    }
    await tx.update(products).set({ imageKey }).where(eq(products.id, productId.data));
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'product.photo_changed',
        entityType: 'product',
        entityId: String(productId.data),
        before: { imageKey: before.imageKey },
        after: { imageKey },
      },
    ]);
    return { status: 'done', imageKey };
  });
}

export async function removeProductPhoto(input: { productId: unknown }, context: AdminContext): Promise<PhotoResult> {
  const admin = await authorize(context, 'catalog.manage');
  const productId = idSchema.safeParse(input.productId);
  if (!productId.success) return { status: 'not_found' };
  return getDb().transaction(async (tx): Promise<PhotoResult> => {
    const [before] = await tx
      .select({ imageKey: products.imageKey })
      .from(products)
      .where(eq(products.id, productId.data))
      .for('update');
    if (!before) return { status: 'not_found' };
    if (before.imageKey === null) return { status: 'done', imageKey: null };
    await tx.update(products).set({ imageKey: null }).where(eq(products.id, productId.data));
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'product.photo_removed',
        entityType: 'product',
        entityId: String(productId.data),
        before: { imageKey: before.imageKey },
        after: { imageKey: null },
      },
    ]);
    return { status: 'done', imageKey: null };
  });
}

/** Removes one extra photo from the gallery. */
export async function removeExtraPhoto(input: { productId: unknown; photoId: unknown }, context: AdminContext): Promise<PhotoResult> {
  const admin = await authorize(context, 'catalog.manage');
  const productId = idSchema.safeParse(input.productId);
  const photoId = idSchema.safeParse(input.photoId);
  if (!productId.success || !photoId.success) return { status: 'not_found' };
  return getDb().transaction(async (tx): Promise<PhotoResult> => {
    const [removed] = await tx
      .delete(productImages)
      .where(and(eq(productImages.id, photoId.data), eq(productImages.productId, productId.data)))
      .returning({ imageKey: productImages.imageKey });
    if (!removed) return { status: 'not_found' };
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'product.photo_removed',
        entityType: 'product',
        entityId: String(productId.data),
        before: { imageKey: removed.imageKey },
        after: null,
      },
    ]);
    return { status: 'done', imageKey: null };
  });
}
