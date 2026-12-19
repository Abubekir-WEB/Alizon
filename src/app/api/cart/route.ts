import { hasLocale } from 'next-intl';
import { addToCartForShopper } from '@/actions/add-to-cart';
import { routing } from '@/i18n/routing';
import { answer, fromThisSite } from '../request-checks';

// POST /api/cart: "Add" on product cards and the product page when JavaScript
// runs. Same work as addToCartAction (both call addToCartForShopper, which wraps
// addToCart() in src/server/cart.ts), but the answer is a few hundred bytes of
// JSON. A Server Action that sets a cookie sends the whole current page back
// and empties the browser's page cache, so its links are fetched again: about
// 29 KB per tap on a category page, too much on slow mobile networks.
//
// Body: {"productId": "12", "quantity": "2", "locale": "am"} (quantity optional), or with
// "set": "1" instead of quantity to set the number in the cart (a card's − button; "0" removes).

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

  const { productId, quantity, set, locale } = body as Record<string, unknown>;
  const state = await addToCartForShopper({
    productId,
    quantity,
    set,
    locale: typeof locale === 'string' && hasLocale(routing.locales, locale) ? locale : routing.defaultLocale,
  });
  return answer(state, 200);
}
