import 'server-only';
import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { products } from '@/db/schema';
import { processProductPhoto } from '../images/process';
import { type ImageStorage, imageStorage } from '../images/storage';
import { writeAudit } from '../audit';
import { type AdminContext, adminActor, authorize } from './auth';

// A product's photo (Milestone 4): the owner uploads one, it is checked and
// turned into two WebP files (../images/process.ts), stored under a new key
// that is never reused, and the product points at it. Removing a photo only
// clears that pointer; stored files are kept (a few KB each), so an order
// page or a cached shop page that still names them keeps working.

export type PhotoResult =
  | { status: 'done'; imageKey: string | null }
  | { status: 'not_found' }
  | { status: 'invalid'; problem: 'image_missing' | 'image_type' | 'image_too_large' }
  /** No storage is set up (production without IMAGE_STORAGE). */
  | { status: 'not_configured' };

const idSchema = z.coerce.number().int().positive().max(2_147_483_647);

export async function uploadProductPhoto(
  input: { productId: unknown; bytes: Uint8Array | null },
  context: AdminContext & { storage?: ImageStorage },
): Promise<PhotoResult> {
  const admin = await authorize(context, 'catalog.manage');
  const productId = idSchema.safeParse(input.productId);
  if (!productId.success) return { status: 'not_found' };
  if (!input.bytes || input.bytes.byteLength === 0) return { status: 'invalid', problem: 'image_missing' };
  const storage = context.storage ?? imageStorage();
  if (!storage) return { status: 'not_configured' };

  const db = getDb();
  const [exists] = await db.select({ deletedAt: products.deletedAt }).from(products).where(eq(products.id, productId.data));
  if (!exists || exists.deletedAt) return { status: 'not_found' };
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
