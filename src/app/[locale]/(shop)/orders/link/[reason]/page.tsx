import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { LINK_PROBLEMS, type LinkProblem, OrderLookupView } from '@/components/orders/order-lookup-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('OrderLookup');
  return { title: t('title'), robots: { index: false } };
}

// The reason is read outside <Suspense> on purpose: a streamed page would answer a
// lookup posted before the JavaScript loads with a blank screen (CLAUDE.md).
export const instant = false;

export function generateStaticParams() {
  return LINK_PROBLEMS.map((reason) => ({ reason }));
}

/** Where a tracking link that doesn't open an order lands: the lookup, with the reason. */
export default async function TrackingLinkProblemPage({ params }: PageProps<'/[locale]/orders/link/[reason]'>) {
  const { reason } = await params;
  if (!(LINK_PROBLEMS as readonly string[]).includes(reason)) notFound();
  return <OrderLookupView link={reason as LinkProblem} />;
}
