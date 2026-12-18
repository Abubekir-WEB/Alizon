import { hasLocale } from 'next-intl';
import { adminContext, clearAdminSession, refusalPath } from '@/actions/admin/session';
import { routing } from '@/i18n/routing';
import { AdminAuthError } from '@/server/admin/auth';
import { uploadBannerPhoto } from '@/server/admin/banners';
import { uploadProductPhoto } from '@/server/admin/product-photos';
import { refreshBanners } from '@/server/banners-cache';
import { refreshCatalog } from '@/server/catalog-cache';
import { MAX_UPLOAD_BYTES } from '@/server/images/process';
import { logError } from '@/server/log-error';

// POST /api/admin/images: the product page's photo form (multipart: locale,
// productId, photo), and a seasonal banner's picture form (bannerId instead
// of productId). A route handler, not a Server Action, because Server
// Actions accept 1 MB and raising that would raise it for the shop's forms
// too. Works without JavaScript: it answers with a redirect back to the
// product page, with a `done` or `problem` code in the address. With
// JavaScript the page shrinks big photos before they are sent.

/** Room for the form's other fields and multipart boundaries. */
const MAX_BODY_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;

export async function POST(request: Request): Promise<Response> {
  // An HTML form is a "simple" request (no CORS preflight), so the origin is
  // checked here, the same rule Next.js applies to Server Actions.
  if (!fromThisSite(request)) return new Response('Forbidden', { status: 403 });
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > MAX_BODY_BYTES) return back(routing.defaultLocale, null, { problem: 'image_too_large' });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return back(routing.defaultLocale, null, { problem: 'image_type' });
  }
  const localeField = form.get('locale');
  const locale = typeof localeField === 'string' && hasLocale(routing.locales, localeField) ? localeField : routing.defaultLocale;
  const productId = String(form.get('productId') ?? '');
  const file = form.get('photo');
  const bytes = file instanceof File && file.size > 0 ? new Uint8Array(await file.arrayBuffer()) : null;
  const bannerId = form.get('bannerId');
  if (typeof bannerId === 'string') return bannerPhoto(locale, bannerId, bytes);

  try {
    const extra = form.get('extra') === '1';
    const result = await uploadProductPhoto({ productId, bytes, extra }, await adminContext());
    switch (result.status) {
      case 'done':
        refreshCatalog('route');
        return back(locale, productId, { done: 'photo' });
      case 'invalid':
        return back(locale, productId, { problem: result.problem });
      case 'not_configured':
        return back(locale, productId, { problem: 'image_storage' });
      case 'not_found':
        return redirectTo(`/${locale}/admin/products`);
    }
  } catch (error) {
    if (error instanceof AdminAuthError) {
      if (error.problem === 'unauthenticated') await clearAdminSession();
      return redirectTo(`/${locale}${refusalPath(error)}`);
    }
    logError('POST /api/admin/images', error);
    return back(locale, productId, { problem: 'failed' });
  }
}

async function bannerPhoto(locale: string, bannerId: string, bytes: Uint8Array | null): Promise<Response> {
  const page = `/${locale}/admin/banners/${/^\d{1,10}$/.test(bannerId) ? bannerId : ''}`;
  try {
    const result = await uploadBannerPhoto({ bannerId, bytes }, await adminContext());
    switch (result.status) {
      case 'done':
        refreshBanners('route', result.shopPlace);
        return redirectTo(`${page}?done=photo`);
      case 'invalid':
        return redirectTo(`${page}?${new URLSearchParams({ form: 'photo', problem: result.problem })}`);
      case 'not_configured':
        return redirectTo(`${page}?form=photo&problem=image_storage`);
      case 'not_allowed':
      case 'ended':
        return redirectTo(`${page}?form=photo&problem=not_allowed`);
      case 'not_found':
        return redirectTo(`/${locale}/admin/banners`);
    }
  } catch (error) {
    if (error instanceof AdminAuthError) {
      if (error.problem === 'unauthenticated') await clearAdminSession();
      return redirectTo(`/${locale}${refusalPath(error)}`);
    }
    logError('POST /api/admin/images (banner)', error);
    return redirectTo(`${page}?form=photo&problem=failed`);
  }
}

function back(locale: string, productId: string | null, query: Record<string, string>): Response {
  const id = productId && /^\d{1,10}$/.test(productId) ? productId : null;
  const path = id ? `/${locale}/admin/products/${id}` : `/${locale}/admin/products`;
  return redirectTo(`${path}?${new URLSearchParams({ ...query, form: 'photo' })}`);
}

/** 303: the browser follows with a GET (post/redirect/get). A relative address is allowed. */
function redirectTo(location: string): Response {
  return new Response(null, { status: 303, headers: { location, 'cache-control': 'no-store' } });
}

/** Sec-Fetch-Site from current browsers, otherwise Origin; a POST with neither is refused. */
function fromThisSite(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
