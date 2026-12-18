import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES, processBannerPhoto, processProductPhoto } from './process';

/** A noisy (hard to compress) photo of the given size and format. */
async function photo(width: number, height: number, format: 'jpeg' | 'png' | 'webp' | 'gif' | 'tiff') {
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7919 + (i >> 5) * 31) % 256;
  return new Uint8Array(await sharp(pixels, { raw: { width, height, channels: 3 } }).toFormat(format).toBuffer());
}

describe('processProductPhoto', () => {
  it('makes a 320 px card picture of 30 KB or less and a 960 px one, as WebP', async () => {
    const result = await processProductPhoto(await photo(1600, 1200, 'jpeg'));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [card, large] = result.files;
    expect(card.width).toBe(320);
    expect(card.body.byteLength).toBeLessThanOrEqual(30 * 1024);
    expect(await sharp(card.body).metadata()).toMatchObject({ format: 'webp', width: 320, height: 240 });
    expect(await sharp(large.body).metadata()).toMatchObject({ format: 'webp', width: 960, height: 720 });
  });

  it('never enlarges a small photo, and removes its metadata', async () => {
    const small = await sharp(await photo(200, 100, 'png'))
      .withMetadata({ exif: { IFD0: { Copyright: 'Camera owner' } } })
      .png()
      .toBuffer();
    const result = await processProductPhoto(new Uint8Array(small));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const file of result.files) {
      const metadata = await sharp(file.body).metadata();
      expect(metadata).toMatchObject({ width: 200, height: 100 });
      expect(metadata.exif).toBeUndefined();
    }
  });

  it('reads the type from the content: other formats and non-pictures are refused', async () => {
    expect(await processProductPhoto(await photo(50, 50, 'gif'))).toEqual({ ok: false, problem: 'image_type' });
    expect(await processProductPhoto(await photo(50, 50, 'tiff'))).toEqual({ ok: false, problem: 'image_type' });
    expect(await processProductPhoto(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toEqual({
      ok: false,
      problem: 'image_type',
    });
    expect(await processProductPhoto(new TextEncoder().encode('not a picture at all'))).toEqual({
      ok: false,
      problem: 'image_type',
    });
  });

  it('refuses files over 4 MB before reading them', async () => {
    expect(await processProductPhoto(new Uint8Array(MAX_UPLOAD_BYTES + 1))).toEqual({ ok: false, problem: 'image_too_large' });
  });

  it('refuses pictures over 40 megapixels without decoding them', async () => {
    // An 8000 x 6000 PNG of one color is small on disk but 48 megapixels.
    const huge = await sharp({ create: { width: 8000, height: 6000, channels: 3, background: { r: 255, g: 255, b: 255 } } })
      .png()
      .toBuffer();
    expect(await processProductPhoto(new Uint8Array(huge))).toEqual({ ok: false, problem: 'image_too_large' });
  });
});

describe('processBannerPhoto', () => {
  it('crops to 4:3 from the middle, 320 px within 30 KB and 960 px, as WebP', async () => {
    const result = await processBannerPhoto(await photo(3000, 1000, 'jpeg'));
    if (!result.ok) throw new Error(result.problem);
    const sizes = await Promise.all(result.files.map(async (file) => ({ ...(await sharp(file.body).metadata()), bytes: file.body.byteLength })));
    expect(sizes.map(({ width, height, format }) => ({ width, height, format }))).toEqual([
      { width: 320, height: 240, format: 'webp' },
      { width: 960, height: 720, format: 'webp' },
    ]);
    expect(sizes[0].bytes).toBeLessThanOrEqual(30 * 1024);
  });

  it('refuses what a product photo refuses', async () => {
    expect(await processBannerPhoto(new TextEncoder().encode('not a picture'))).toEqual({ ok: false, problem: 'image_type' });
  });
});
