import { useTranslations } from 'next-intl';
import { AlertIcon } from '@/components/ui/icons';
import { formatEtb } from '@/lib/money';
import type { PaymentMethod, PaymentOptions as Options } from '@/server/payments/options';

const TITLE_ID = 'payment-title';

/**
 * How to pay (data-tour="payment-options"), inside the order form: radio
 * buttons named paymentMethod for the methods the shop offers for this total
 * (src/server/payments/options.ts; placeOrder() checks the choice again). The
 * first is chosen already, so a form sent without a choice can't happen. Each
 * choice says in plain words what happens next (DESIGN.md §2).
 */
export function PaymentOptions({ options, chosen }: { options: Options; chosen?: PaymentMethod }) {
  const t = useTranslations('Checkout.payment');
  const selected = options.methods.includes(chosen as PaymentMethod) ? chosen : options.methods[0];
  return (
    <fieldset data-tour="payment-options" aria-labelledby={TITLE_ID} className="flex min-w-0 flex-col gap-3">
      <legend id={TITLE_ID} className="mb-1 text-xl font-semibold text-primary-container">
        {t('title')}
      </legend>
      {options.methods.length === 0 ? (
        <p role="alert" className="flex items-start gap-2 rounded-md border-2 border-error bg-surface p-3">
          <AlertIcon className="mt-0.5 size-5 shrink-0 text-error" />
          {t('none')}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {options.methods.map((method) => (
            <li key={method}>
              <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-md border-2 border-outline-variant bg-surface px-3 py-3 hover:border-primary has-checked:border-primary">
                <input
                  type="radio"
                  name="paymentMethod"
                  value={method}
                  defaultChecked={method === selected}
                  required
                  className="mt-0.5 size-5 shrink-0 accent-primary"
                />
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="font-semibold">{t(`methods.${method}.title`)}</span>
                  <span className="text-sm text-on-surface-variant">
                    {method === 'cash_on_delivery' && options.cod
                      ? t('methods.cash_on_delivery.text', { max: formatEtb(options.cod.maxSantim) })
                      : t(`methods.${method}.text`)}
                  </span>
                  {method === 'cash_on_delivery' && options.cod?.newCustomerConfirmation && (
                    <span className="text-sm text-on-surface-variant">{t('methods.cash_on_delivery.newCustomer')}</span>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}
