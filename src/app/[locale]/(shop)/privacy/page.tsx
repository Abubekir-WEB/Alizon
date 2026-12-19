import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Privacy');
  return { title: t('title') };
}

/**
 * Privacy (Milestones 8 and 8.6): what the shop keeps (#keep) and the shopping
 * helper's section, which the helper links to (#voice). The rest of the policy
 * is the shop owner's to add.
 */
export default async function PrivacyPage() {
  const t = await getTranslations('Privacy');
  return (
    <>
      <ShopHeader path="/privacy" />
      <PageMain className="mx-auto max-w-xl px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('title')}</h1>
        <p className="mb-6 mt-2 text-on-surface-variant">{t('intro')}</p>
        <section id="keep" aria-labelledby="keep-heading" className="mb-6 flex scroll-mt-4 flex-col gap-3">
          <h2 id="keep-heading" className="text-xl font-semibold text-primary-container">
            {t('keepTitle')}
          </h2>
          <p>{t('keepSearch')}</p>
          <p>{t('keepHistory')}</p>
          <p>{t('keepLists')}</p>
          <p>{t('keepReorder')}</p>
        </section>
        <section id="voice" aria-labelledby="voice-heading" className="flex scroll-mt-4 flex-col gap-3">
          <h2 id="voice-heading" className="text-xl font-semibold text-primary-container">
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
