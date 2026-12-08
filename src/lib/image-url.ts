// Addresses of product photos. A photo is stored at two widths (320 px for
// cards and the cart, 960 px for the product page), as WebP, under a key that
// never changes (src/server/images/). Server code only: reads env variables.

export const IMAGE_WIDTHS = [320, 960] as const;
export type ImageWidth = (typeof IMAGE_WIDTHS)[number];

/** A photo's address at one width: R2's public address, or /media/ for local files. */
export function imageUrl(imageKey: string, width: ImageWidth): string {
  const base = process.env.IMAGE_STORAGE === 'r2' ? (process.env.R2_PUBLIC_URL ?? '').replace(/\/+$/, '') : '/media';
  return `${base}/${imageKey}-${width}.webp`;
}

/** src and srcSet for an <img> of a product photo. */
export function productImage(imageKey: string): { src: string; srcSet: string } {
  return {
    src: imageUrl(imageKey, 320),
    srcSet: IMAGE_WIDTHS.map((width) => `${imageUrl(imageKey, width)} ${width}w`).join(', '),
  };
}
