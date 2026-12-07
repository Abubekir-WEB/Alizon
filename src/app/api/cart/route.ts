import { hasLocale } from 'next-intl';
import { addToCartForShopper } from '@/actions/add-to-cart';
import { routing } from '@/i18n/routing';

// POST /api/cart: "Add" on product cards and the product page when JavaScript
// runs. Same work as addToCartAction (both call addToCartForShopper, which wraps
// addToCart() in src/server/cart.ts), but the answer is a few hundred bytes of
// JSON. A Server Action that sets a cookie sends the whole current page back
// and empties the browser's page cache, so its links are fetched again: about
// 29 KB per tap on a category page, too much on slow mobile networks.
//
// Body: {"productId": "12", "quantity": "2", "locale": "am"} (quantity optional).

const MAX_BODY_LENGTH = 1024;

export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: 'forbidden' }, 403);
  const type = request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') return answer({ error: 'unsupported_media_type' }, 415);
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_LENGTH) {
    return answer({ error: 'too_large' }, 413);
  }

  const text = await request.text();
  if (text.length > MAX_BODY_LENGTH) return answer({ error: 'too_large' }, 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return answer({ error: 'bad_json' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return answer({ error: 'bad_json' }, 400);

  const { productId, quantity, locale } = body as Record<string, unknown>;
  const state = await addToCartForShopper({
    productId,
    quantity,
    locale: typeof locale === 'string' && hasLocale(routing.locales, locale) ? locale : routing.defaultLocale,
  });
  return answer(state, 200);
}

/**
 * Only this site's own pages may change the cart. Browsers send
 * Sec-Fetch-Site; older ones send Origin with every POST. A request with
 * neither comes from an old browser or a program, not from another site's
 * page: requiring a JSON body already means such a page would need a CORS
 * preflight, which this route never allows. Same rule as Next.js uses for
 * Server Actions (x-forwarded-host first, then host).
 */
function fromThisSite(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function answer(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}
