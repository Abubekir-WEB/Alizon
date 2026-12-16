import { type NextRequest, NextResponse } from 'next/server';
import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';
import { gateNeeded, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE_SECONDS, localeInPath, validLocale } from './lib/locale-choice';

// Next.js 16 renamed Middleware to Proxy. next-intl checks the language prefix
// (/am/..., /om/..., /en/...); the bare address / is the language gate.
const intl = createMiddleware(routing);

export default function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const cookie = request.cookies.get(LOCALE_COOKIE)?.value;
  if (pathname === '/') {
    // Someone who chose goes to their language; anyone else gets the gate (src/app/(gate)).
    if (gateNeeded(pathname, cookie)) return NextResponse.next();
    return NextResponse.redirect(new URL(`/${validLocale(cookie)}`, request.url));
  }
  const response = intl(request);
  // The gate's links, followed before its JavaScript loads (/om?welcome=1), remember the choice.
  const chosen = searchParams.has('welcome') ? localeInPath(pathname) : null;
  if (chosen) {
    response.cookies.set(LOCALE_COOKIE, chosen, { path: '/', maxAge: LOCALE_COOKIE_MAX_AGE_SECONDS, sameSite: 'lax' });
  }
  return response;
}

export const config = {
  // Skip API routes (incl. payment webhooks), Next.js internals and files with an extension.
  matcher: '/((?!api|_next|_vercel|.*\\..*).*)',
};
