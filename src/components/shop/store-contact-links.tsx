import { useTranslations } from 'next-intl';
import { PhoneIcon, SendIcon } from '@/components/ui/icons';
import { outlineButton } from '@/components/ui/styles';
import { formatEthiopianMobile } from '@/lib/phone';
import type { StoreContact } from '@/server/shop-contact';

/** Call and Telegram buttons for the store, the ones the owner set (order page, search with no results). */
export function StoreContactLinks({ contact }: { contact: StoreContact }) {
  const t = useTranslations('OrderPage');
  return (
    <div className="flex flex-wrap gap-2">
      {contact.phone && (
        <a href={`tel:${contact.phone}`} className={outlineButton}>
          <PhoneIcon className="size-5 shrink-0" />
          {t('contact.call', { phone: formatEthiopianMobile(contact.phone) })}
        </a>
      )}
      {contact.telegram && (
        <a href={`https://t.me/${contact.telegram}`} rel="noopener noreferrer" className={outlineButton}>
          <SendIcon className="size-5 shrink-0" />
          {t('contact.telegram')}
        </a>
      )}
    </div>
  );
}
