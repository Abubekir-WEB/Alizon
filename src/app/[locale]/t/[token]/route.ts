import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { hasLocale } from 'next-intl';
import { clientAddress } from '@/actions/request';
import { routing } from '@/i18n/routing';
import { logError } from '@/server/log-error';
import { ORDER_ACCESS_COOKIE, ORDER_ACCESS_MAX_AGE_SECONDS, withOrderGrant } from '@/server/order-access';
import { openTrackingLink } from '@/server/tracking-links';

// GET /<locale>/t/<token>: a tracking link from a message (Milestone 6,
// src/server/tracking-links.ts). A genuine, live link gives this browser
// access to the order, like a lookup with the order number and phone, and
// opens the order page; so the token leaves the address bar at once. Any other
// link opens "Find your order" with a short notice. Never indexed, never sent
// on as a referrer, never logged.

export async function GET(request: Request, { params }: RouteContext<'/[locale]/t/[token]'>): Promise<Response> {
  await connection();
  const { locale: rawLocale, token } = await params;
  const locale = hasLocale(routing.locales, rawLocale) ? rawLocale : routing.defaultLocale;
  const origin = new URL(request.url).origin;
  let path = `/${locale}/orders/link/invalid`;
  try {
    const opened = await openTrackingLink({ token }, { clientKey: await clientAddress() });
    if (opened.status === 'found') {
      const jar = await cookies();
      jar.set(ORDER_ACCESS_COOKIE, withOrderGrant(jar.get(ORDER_ACCESS_COOKIE)?.value, opened.orderNumber), {
        path: '/',
        maxAge: ORDER_ACCESS_MAX_AGE_SECONDS,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        httpOnly: true,
      });
      path = `/${locale}/orders/${opened.orderNumber}`;
    } else if (opened.status === 'rate_limited') {
      path = `/${locale}/orders/link/limited`;
    }
  } catch (error) {
    logError('tracking link', error);
    path = `/${locale}/orders/link/failed`;
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location: `${origin}${path}`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}
