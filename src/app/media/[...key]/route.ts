import { readLocalImage } from '@/server/images/storage';

// GET /media/products/<key>-<width>.webp: product photos kept on this
// server's disk (the 'local' image storage, for development and tests). With
// R2 the shop links to R2's public address instead and this answers 404.

export async function GET(_request: Request, { params }: RouteContext<'/media/[...key]'>): Promise<Response> {
  const { key } = await params;
  const body = await readLocalImage(key.join('/'));
  if (!body) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(body), {
    headers: {
      'content-type': 'image/webp',
      // A key is never reused for another picture.
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}
