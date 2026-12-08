import type { MetadataRoute } from 'next';
import { routing } from '@/i18n/routing';

/** robots.txt: the shop is open to search engines, the admin pages are not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: routing.locales.map((locale) => `/${locale}/admin`) },
  };
}
