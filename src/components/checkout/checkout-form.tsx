'use client';

import { type FocusEvent, type FormEvent, type ReactNode, useEffect, useId, useRef } from 'react';
import { type CheckoutState, type CheckoutValues, placeOrderAction } from '@/actions/checkout';
import { useFormAction } from '@/components/forms/use-form-action';
import { AlertIcon, CheckIcon } from '@/components/ui/icons';
import { inputField, primaryButton, stickyBar } from '@/components/ui/styles';
import { CHECKOUT_FIELDS, type CheckoutField, checkoutFieldError, type FieldError } from '@/lib/checkout-fields';
import { ORDER_FIELD_LIMITS, PHONE_INPUT_MAX_LENGTH } from '@/lib/order-fields';

type FieldLabels = { label: string; hint?: string };

export type CheckoutLabels = {
  detailsTitle: string;
  addressTitle: string;
  name: FieldLabels;
  phone: FieldLabels;
  address: FieldLabels;
  landmark: FieldLabels;
  notes: FieldLabels;
  optional: string;
  total: string;
  placeOrder: string;
  placing: string;
  networkError: string;
  fixFields: string;
  /** What to say next to a field, per problem (the server's words). */
  errors: Record<CheckoutField, Partial<Record<FieldError, string>>>;
};

type Props = {
  locale: string;
  /** New for every render of the page: the same tap sent twice places one order. */
  checkoutKey: string;
  /** What the page shows (prices, fee, total), checked again by the server. */
  seen: string;
  /** The formatted total for the bottom bar. */
  total: string;
  labels: CheckoutLabels;
  /** The order summary, rendered on the server. */
  summary: ReactNode;
  /** Delivery and payment information, rendered on the server. */
  children: ReactNode;
  /** The answer to a post without JavaScript, from the page's address. */
  answer?: Pick<CheckoutState, 'status' | 'notices' | 'fieldErrors'>;
};

const emptyValues: CheckoutState['values'] = { name: '', phone: '', address: '', landmark: '', notes: '' };
const idle: CheckoutState = { status: 'idle', notices: [], fieldErrors: {}, values: emptyValues, answeredAt: 0 };

/**
 * The checkout form (data-tour="checkout-form"). It posts to placeOrderAction,
 * so it also works without JavaScript (the page then opens again with the
 * answer, see isPlainFormPost); with it, a lost connection keeps what the
 * shopper typed and says what happened. The browser's own validation
 * messages are off (noValidate): they would be in the phone's language, not
 * the shop's. With JavaScript, the fields are checked here first with the
 * server's rules and words (src/lib/checkout-fields.ts), so a mistake shows
 * at once; the server checks every field again either way.
 */
export function CheckoutForm({ locale, checkoutKey, seen, total, labels, summary, children, answer }: Props) {
  // answeredAt 1: an answer from the address gets the same focus as any other.
  const initialState = answer ? { ...idle, ...answer, answeredAt: 1 } : idle;
  const { state, formAction, onSubmit, pending, update } = useFormAction(
    placeOrderAction,
    initialState,
    (previous): CheckoutState => ({
      ...previous,
      status: 'failed',
      notices: [labels.networkError],
      fieldErrors: {},
      answeredAt: Date.now(),
    }),
  );
  const formRef = useRef<HTMLFormElement>(null);
  const noticesRef = useRef<HTMLDivElement>(null);
  const ids = useId();

  const errorFor = (field: CheckoutField, typed: string) => {
    const code = checkoutFieldError(field, typed);
    return code && (labels.errors[field][code] ?? labels.fixFields);
  };

  // Mistakes the browser can see are shown without a trip to the server.
  function checkThenSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending) return onSubmit(event);
    const formData = new FormData(event.currentTarget);
    const values = Object.fromEntries(
      CHECKOUT_FIELDS.map((field) => [field, String(formData.get(field) ?? '')]),
    ) as CheckoutValues;
    const fieldErrors: CheckoutState['fieldErrors'] = {};
    for (const field of CHECKOUT_FIELDS) {
      const error = errorFor(field, values[field]);
      if (error) fieldErrors[field] = error;
    }
    if (Object.keys(fieldErrors).length === 0) return onSubmit(event);
    event.preventDefault();
    update({ status: 'invalid', notices: [labels.fixFields], fieldErrors, values, answeredAt: Date.now() });
  }

  // A marked field is checked again when the shopper leaves it, so its mark
  // goes as soon as it is fixed.
  function recheck(event: FocusEvent<HTMLFormElement>) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    const field = target.name as CheckoutField;
    if (!CHECKOUT_FIELDS.includes(field) || !state.fieldErrors[field]) return;
    const error = errorFor(field, target.value);
    if (error === state.fieldErrors[field]) return;
    const fieldErrors = { ...state.fieldErrors };
    if (error) fieldErrors[field] = error;
    else delete fieldErrors[field];
    const allFixed = state.status === 'invalid' && Object.keys(fieldErrors).length === 0;
    update({ ...state, fieldErrors, notices: allFixed ? [] : state.notices });
  }

  // After each answer: go to the first field to fix, or to the messages.
  useEffect(() => {
    if (state.answeredAt === 0) return;
    const field = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (field ?? noticesRef.current)?.focus();
  }, [state.answeredAt]);

  const field = (name: CheckoutField, input: (props: InputProps) => ReactNode, required = true) => {
    const id = `${ids}-${name}`;
    const { label, hint } = labels[name];
    const error = state.fieldErrors[name];
    const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="font-semibold text-text">
          {label}
          {!required && <span className="font-normal text-text-muted"> {labels.optional}</span>}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-sm text-text-muted">
            {hint}
          </p>
        )}
        {input({
          id,
          name,
          required,
          defaultValue: state.values[name],
          'aria-invalid': error ? true : undefined,
          'aria-describedby': describedBy,
        })}
        {error && (
          <p id={`${id}-error`} className="flex items-start gap-1.5 text-sm font-semibold text-error">
            <AlertIcon className="mt-0.5 size-4 shrink-0" />
            {error}
          </p>
        )}
      </div>
    );
  };

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={checkThenSubmit}
      onBlur={recheck}
      noValidate
      data-tour="checkout-form"
      className="flex flex-col gap-6"
    >
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="checkoutKey" value={checkoutKey} />
      <input type="hidden" name="seen" value={seen} />

      <div ref={noticesRef} tabIndex={-1} className="empty:hidden">
        {state.notices.length > 0 && (
          <div className="flex items-start gap-2 rounded-card border-2 border-error bg-surface p-3">
            <AlertIcon className="mt-0.5 size-5 shrink-0 text-error" />
            <ul className="flex flex-col gap-1">
              {state.notices.map((notice, i) => (
                <li key={i} className={i === 0 ? 'font-semibold' : undefined}>
                  {notice}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {summary}

      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-xl font-semibold text-primary-dark">{labels.detailsTitle}</legend>
        {field('name', (props) => (
          <input {...props} type="text" autoComplete="name" maxLength={ORDER_FIELD_LIMITS.name.max} className={inputField} />
        ))}
        {field('phone', (props) => (
          <input {...props} type="tel" inputMode="tel" autoComplete="tel" maxLength={PHONE_INPUT_MAX_LENGTH} className={inputField} />
        ))}
      </fieldset>

      <fieldset data-tour="address" className="flex flex-col gap-4">
        <legend className="mb-3 text-xl font-semibold text-primary-dark">{labels.addressTitle}</legend>
        {field('address', (props) => (
          <textarea
            {...props}
            rows={3}
            autoComplete="street-address"
            maxLength={ORDER_FIELD_LIMITS.address.max}
            className={inputField}
          />
        ))}
        {/* No autocomplete token fits a landmark; the browser still offers what was typed here before. */}
        {field('landmark', (props) => (
          <input {...props} type="text" maxLength={ORDER_FIELD_LIMITS.landmark.max} className={inputField} />
        ))}
        {field(
          'notes',
          (props) => <textarea {...props} rows={2} maxLength={ORDER_FIELD_LIMITS.notes.max} className={inputField} />,
          false,
        )}
      </fieldset>

      {children}

      <div className={`${stickyBar} flex items-center justify-between gap-3`}>
        <p className="flex flex-col">
          <span className="text-sm text-text-muted">{labels.total}</span>
          <span className="text-lg font-semibold whitespace-nowrap text-text tabular-nums">{total}</span>
        </p>
        <button type="submit" aria-disabled={pending || undefined} className={`${primaryButton} min-w-0 flex-1`}>
          <CheckIcon className="size-5 shrink-0" />
          {pending ? labels.placing : labels.placeOrder}
        </button>
      </div>
    </form>
  );
}

type InputProps = {
  id: string;
  name: CheckoutField;
  required: boolean;
  defaultValue: string;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
};
