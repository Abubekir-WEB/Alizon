import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';

/**
 * Metadata for a page that shows the not-found page: the tab title becomes
 * "Page not found · Alizon" in the page's language. When a page calls
 * notFound() inside its content (an unknown product, category or address),
 * Next.js keeps that page's own metadata, not the one in not-found.tsx, so
 * those pages return this when the item is missing.
 */
export async function notFoundMetadata(): Promise<Metadata> {
  const t = await getTranslations('NotFound');
  return { title: t('title') };
}
