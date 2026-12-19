import 'server-only';
import sharp from 'sharp';
import { IMAGE_WIDTHS, type ImageWidth } from '@/lib/image-url';

// Turns an uploaded product photo into the two WebP files the shop shows
// (DESIGN.md §8: a card picture of 30 KB or less). The type is read from the
// file's content, never its name; the photo is turned upright, shrunk (never
// enlarged), and saved without its metadata (camera, GPS position).

/** Vercel refuses request bodies over 4.5 MB. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
/** Larger pictures are refused before they are decoded (memory). */
export const MAX_PIXELS = 40_000_000;
const CARD_MAX_BYTES = 30 * 1024;
const ACCEPTED = new Set(['jpeg', 'png', 'webp']);

export type ProcessedPhoto =
  | { ok: true; files: { width: ImageWidth; body: Buffer }[] }
  | { ok: false; problem: 'image_type' | 'image_too_large' };

/** square: the whole photo inside a square (products); banner: cropped to 4:3 from the middle (seasonal banners). */
type Shape = 'square' | 'banner';

async function encode(bytes: Uint8Array, width: ImageWidth, quality: number, shape: Shape): Promise<Buffer> {
  const box =
    shape === 'square'
      ? { width, height: width, fit: 'inside' as const }
      : { width, height: (width * 3) / 4, fit: 'cover' as const };
  return sharp(bytes, { limitInputPixels: MAX_PIXELS })
    .rotate()
    .resize({ ...box, withoutEnlargement: true })
    .webp({ quality, effort: 4 })
    .toBuffer();
}

export function processProductPhoto(bytes: Uint8Array): Promise<ProcessedPhoto> {
  return processPhoto(bytes, 'square');
}

/** A seasonal banner's picture: the same checks and budget, cropped to 4:3. */
export function processBannerPhoto(bytes: Uint8Array): Promise<ProcessedPhoto> {
  return processPhoto(bytes, 'banner');
}

async function processPhoto(bytes: Uint8Array, shape: Shape): Promise<ProcessedPhoto> {
  if (bytes.byteLength > MAX_UPLOAD_BYTES) return { ok: false, problem: 'image_too_large' };
  let format: string | undefined;
  let pixels = 0;
  try {
    const metadata = await sharp(bytes, { limitInputPixels: false }).metadata();
    format = metadata.format;
    pixels = (metadata.width ?? 0) * (metadata.height ?? 0);
  } catch {
    return { ok: false, problem: 'image_type' };
  }
  if (!format || !ACCEPTED.has(format)) return { ok: false, problem: 'image_type' };
  if (pixels === 0) return { ok: false, problem: 'image_type' };
  if (pixels > MAX_PIXELS) return { ok: false, problem: 'image_too_large' };

  try {
    const files = [];
    for (const width of IMAGE_WIDTHS) {
      let body = await encode(bytes, width, width === 320 ? 70 : 78, shape);
      // Busy pictures: lower the card picture's quality until it fits the budget.
      for (const quality of [55, 40]) {
        if (width !== 320 || body.byteLength <= CARD_MAX_BYTES) break;
        body = await encode(bytes, width, quality, shape);
      }
      files.push({ width, body });
    }
    return { ok: true, files };
  } catch {
    // A file that starts like a picture but is damaged.
    return { ok: false, problem: 'image_type' };
  }
}
