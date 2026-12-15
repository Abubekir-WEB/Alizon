import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { OrderLookupView } from '@/components/orders/order-lookup-view';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('OrderLookup');
  return { title: t('title') };
}

/** "Find your order" for guests: order number and phone number open the order page. */
export default function OrderLookupPage() {
  return <OrderLookupView />;
}
