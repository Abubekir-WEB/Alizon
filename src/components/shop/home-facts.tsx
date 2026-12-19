import type { ReactNode } from 'react';
import { unstable_rethrow } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { LocalShippingIcon, LocationOnIcon, PaymentsIcon, PhoneIcon, SupportAgentIcon } from '@/components/ui/icons';
import { formatEthiopianMobile } from '@/lib/phone';
import { getCachedHomeFacts } from '@/server/home-facts';
import { logError } from '@/server/log-error';

const link = 'inline-flex min-h-11 items-center text-primary underline underline-offset-4 hover:text-primary-container';

/**
 * Stitch's delivery, payment and contact box at the end of the home page: one bordered box of
 * rows on phones and tablets, three cards from 1024 px. Only what the shop has set: the areas,
 * the payment methods it offers, its phone and Telegram (no opening hours are stored). The
 * footer's "Delivery areas" leads here.
 */
export async function HomeFacts() {
  const locale = await getLocale();
  let facts: Awaited<ReturnType<typeof getCachedHomeFacts>>;
  try {
    facts = await getCachedHomeFacts(locale);
  } catch (error) {
    // A failed read leaves the box out; the rest of the home page still shows.
    unstable_rethrow(error);
    logError('home facts', error);
    return null;
  }
  const { areas, methods, contact } = facts;
  const [t, footer, order] = await Promise.all([
    getTranslations('HomePage'),
    getTranslations('Footer'),
    getTranslations('OrderPage'),
  ]);
  const separator = t('listSeparator');
  const hasContact = contact.phone !== null || contact.telegram !== null;
  if (areas.length === 0 && methods.length === 0 && !hasContact) return null;
  return (
    <section
      id="delivery-areas"
      aria-labelledby="facts-title"
      className="divide-y divide-outline-variant rounded-md border border-outline-variant bg-surface-container-lowest lg:grid lg:grid-cols-3 lg:gap-gutter-md lg:divide-y-0 lg:rounded-none lg:border-0 lg:bg-transparent"
    >
      <h2 id="facts-title" className="sr-only">
        {t('factsTitle')}
      </h2>
      {areas.length > 0 && (
        <Fact phoneIcon={LocalShippingIcon} desktopIcon={LocationOnIcon} title={footer('deliveryAreas')}>
          {t('areasText', { areas: areas.join(separator) })}
        </Fact>
      )}
      {methods.length > 0 && (
        <Fact phoneIcon={PaymentsIcon} desktopIcon={PaymentsIcon} title={t('paymentTitle')}>
          {methods.map((method) => order(`method.${method}`)).join(separator)}
        </Fact>
      )}
      {hasContact && (
        <Fact phoneIcon={SupportAgentIcon} desktopIcon={PhoneIcon} title={t('contactTitle')}>
          <span className="flex flex-wrap gap-x-gutter-md">
            {contact.phone && (
              <a href={`tel:${contact.phone}`} className={link}>
                {order('contact.call', { phone: formatEthiopianMobile(contact.phone) })}
              </a>
            )}
            {contact.telegram && (
              <a href={`https://t.me/${contact.telegram}`} rel="noopener noreferrer" className={link}>
                {order('contact.telegram')}
              </a>
            )}
          </span>
        </Fact>
      )}
    </section>
  );
}

type Icon = (props: { className?: string }) => ReactNode;

/** One row (a card from 1024 px): Stitch draws different icons for delivery and contact on the desktop. */
function Fact({ phoneIcon: Phone, desktopIcon: Desktop, title, children }: { phoneIcon: Icon; desktopIcon: Icon; title: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-gutter-md p-gutter-lg lg:rounded-md lg:border lg:border-outline-variant lg:bg-surface-container-low">
      <Phone className="mt-0.5 size-5.5 shrink-0 text-primary lg:hidden" />
      <Desktop className="mt-0.5 size-5.5 shrink-0 text-primary max-lg:hidden" />
      <div className="flex min-w-0 flex-col gap-gutter-xs">
        <h3 className="font-title text-title-sm text-on-surface">{title}</h3>
        <p className="font-body text-body-sm text-on-surface-variant wrap-anywhere">{children}</p>
      </div>
    </div>
  );
}
