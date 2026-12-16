import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Privacy');
  return { title: t('title') };
}

/**
 * Privacy (Milestone 8): for now only the shopping helper's section, which the
 * helper links to (#voice). The rest of the policy is the shop owner's to add.
 */
export default async function PrivacyPage() {
  const t = await getTranslations('Privacy');
  return (
    <>
      <ShopHeader path="/privacy" />
      <PageMain className="mx-auto max-w-xl px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-dark">{t('title')}</h1>
        <p className="mb-6 mt-2 text-text-muted">{t('intro')}</p>
        <section id="voice" aria-labelledby="voice-heading" className="flex scroll-mt-4 flex-col gap-3">
          <h2 id="voice-heading" className="text-xl font-semibold text-primary-dark">
            {t('voiceTitle')}
          </h2>
          <p>{t('voiceGoogle')}</p>
          <p className="font-semibold">{t('voiceFreeTier')}</p>
          <p>{t('voiceNoPersonal')}</p>
          <p>{t('voiceStorage')}</p>
          <p>{t('voiceOptional')}</p>
        </section>
      </PageMain>
    </>
  );
}
