import { useLocale, useTranslations } from 'next-intl';
import { type OrderLookupAnswer, OrderLookupForm } from './order-lookup-form';

/** The "Find your order" form with its text, for the lookup page and the order page. */
export function OrderLookup({
  defaultNumber,
  orderPage,
  answer,
}: {
  defaultNumber?: string;
  orderPage?: string;
  answer?: OrderLookupAnswer;
}) {
  const t = useTranslations('OrderLookup');
  const locale = useLocale();
  return (
    <OrderLookupForm
      locale={locale}
      defaultNumber={defaultNumber}
      orderPage={orderPage}
      answer={answer}
      labels={{
        number: { label: t('number.label'), hint: t('number.hint') },
        phone: { label: t('phone.label'), hint: t('phone.hint') },
        history: { label: t('history.label'), hint: t('history.hint') },
        submit: t('submit'),
        finding: t('finding'),
        networkError: t('networkError'),
      }}
    />
  );
}
