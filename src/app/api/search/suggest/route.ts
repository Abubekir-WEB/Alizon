import { getTranslations } from 'next-intl/server';
import { clientAddress } from '@/actions/request';
import { getPathname } from '@/i18n/pathname';
import { imageUrl } from '@/lib/image-url';
import { formatEtb } from '@/lib/money';
import { searchTokens } from '@/lib/search-normalize';
import { sizeLabel } from '@/lib/units';
import { getCachedSuggestions } from '@/server/catalog-cache';
import { logError } from '@/server/log-error';
import { consumeRateLimits, RATE_LIMITS } from '@/server/rate-limit';
import { answer, fromThisSite } from '../../request-checks';
import { localeOf } from '../../voice/voice-request';

// GET /api/search/suggest?q=…&locale=am: search as you type (the header's
// search field, src/components/shop/search-suggest.ts). Up to 6 products and 3
// categories, every text already in the shopper's language, so the browser
// needs no translations. What was typed is never logged or stored.

export async function GET(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: 'forbidden' }, 403);
  const params = new URL(request.url).searchParams;
  const locale = localeOf(params.get('locale'));
  if (!locale) return answer({ error: 'bad_locale' }, 400);
  const query = searchTokens((params.get('q') ?? '').slice(0, 100)).join(' ');
  const t = await getTranslations({ locale, namespace: 'Suggest' });
  const empty = { products: [], categories: [], status: t('none') };
  if (!query) return answer(empty, 200);

  try {
    const limit = await consumeRateLimits([{ rule: RATE_LIMITS.suggestPerAddress, identifier: await clientAddress() }]);
    if (!limit.allowed) return answer({ error: 'too_many' }, 429);
    const found = await getCachedSuggestions(query, locale);
    const size = await getTranslations({ locale, namespace: 'Size' });
    const catalog = await getTranslations({ locale, namespace: 'Catalog' });
    const products = found.products.map((card) => {
      const { key, amount } = sizeLabel(card.sizeValue, card.sizeUnit);
      return {
        name: card.name,
        size: size(key, { amount }),
        price: card.inStock ? formatEtb(card.priceSantim) : catalog('outOfStock'),
        href: getPathname({ href: `/products/${card.slug}`, locale }),
        image: card.imageKey ? imageUrl(card.imageKey, 320) : null,
      };
    });
    const categories = found.categories.map((category) => ({
      name: category.name,
      href: getPathname({ href: `/categories/${category.slug}`, locale }),
    }));
    const count = products.length + categories.length;
    return Response.json(
      {
        products,
        categories,
        labels: { list: t('list'), products: t('products'), categories: t('categories') },
        status: count ? t('count', { count }) : t('none'),
      },
      // Same answer for everyone: the browser may reuse it for a minute.
      { headers: { 'cache-control': 'public, max-age=60' } },
    );
  } catch (error) {
    logError('search suggest', error);
    return answer({ error: 'failed' }, 503);
  }
}
