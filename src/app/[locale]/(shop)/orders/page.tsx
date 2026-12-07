import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { OrderLookup } from '@/components/orders/order-lookup';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('OrderLookup');
  return { title: t('title'), robots: { index: false } };
}

/** "Find your order" for guests: order number and phone number open the order page. */
export default async function OrderLookupPage() {
  const t = await getTranslations('OrderLookup');
  return (
    <>
      <ShopHeader path="/orders" />
      <PageMain className="mx-auto max-w-xl px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-dark">{t('title')}</h1>
        <p className="mb-4 text-text-muted">{t('intro')}</p>
        <OrderLookup />
      </PageMain>
    </>
  );
}
