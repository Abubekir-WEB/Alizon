import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

// Next.js 16 renamed Middleware to Proxy. This adds the locale prefix to URLs
// (e.g. / -> /am) and remembers the visitor's language choice.
export default createMiddleware(routing);

export const config = {
  // Skip API routes (incl. payment webhooks), Next.js internals and files with an extension.
  matcher: '/((?!api|_next|_vercel|.*\\..*).*)',
};
