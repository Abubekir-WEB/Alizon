'use client';

import { type FocusEvent, type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { type CheckoutState, type CheckoutValues, placeOrderAction } from '@/actions/checkout';
import { useFormAction } from '@/components/forms/use-form-action';
import { AlertIcon } from '@/components/ui/control-icons/alert';
import { CheckIcon } from '@/components/ui/control-icons/check';
import { TrashIcon } from '@/components/ui/control-icons/trash';
import { inputField, primaryButton, stickyBar, textLink } from '@/components/ui/styles';
import { CHECKOUT_FIELDS, type CheckoutField, checkoutFieldError, type FieldError } from '@/lib/checkout-fields';
import { ORDER_FIELD_LIMITS, PHONE_INPUT_MAX_LENGTH } from '@/lib/order-fields';
import { type CheckoutDraft, chooseTimeAgain, discardDraft, keepDraft, readDraft } from './checkout-draft';
import { type SlotError, SlotErrorContext } from './slot-error';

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
  /** "Please choose a delivery time." */
  slotRequired: string;
  /** "Clear my details": empties the form (src/components/checkout/checkout-draft.ts). */
  clearDetails: string;
  /** Said once the details are cleared. */
  detailsCleared: string;
  /** What to say next to a field, per problem (the server's words). */
  errors: Record<CheckoutField, Partial<Record<FieldError, string>>>;
};

type Props = {
  locale: string;
  /** New for every render of the page: the same tap sent twice places one order. */
  checkoutKey: string;
  /** What the page shows (prices, fee, total), checked again by the server. */
  seen: string;
  /** The delivery area the fee is for (chosen above the form), checked again by the server. */
  zoneId: number;
  /** The formatted total for the bottom bar. */
  total: string;
  labels: CheckoutLabels;
  /** The order summary, rendered on the server. */
  summary: ReactNode;
  /** The delivery-time picker (radio buttons named slotId), rendered on the server. */
  delivery: ReactNode;
  /** Payment information, rendered on the server. */
  children: ReactNode;
  /** The answer to a post without JavaScript, from the page's address. */
  answer?: Pick<CheckoutState, 'status' | 'notices' | 'fieldErrors' | 'deliveryErrors'>;
};

/** The form's text fields, as typed now. */
function typedValues(form: HTMLFormElement): CheckoutValues {
  const formData = new FormData(form);
  return Object.fromEntries(CHECKOUT_FIELDS.map((field) => [field, String(formData.get(field) ?? '')])) as CheckoutValues;
}

/** What the page memory keeps (checkout-draft.ts): the text fields, how to pay, and the time with its area. */
function draftValues(form: HTMLFormElement): Record<string, string> {
  const formData = new FormData(form);
  const chosen = (name: string) => String(formData.get(name) ?? '');
  return { ...typedValues(form), paymentMethod: chosen('paymentMethod'), slotId: chosen('slotId'), zoneId: chosen('zoneId') };
}

/** Radio buttons named `name` in the form. */
function radios(form: HTMLFormElement, name: string): HTMLInputElement[] {
  return [...form.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`)];
}

/**
 * Chooses again, in a form made from scratch, how the shopper wanted to pay
 * (from the page memory), if the shop still offers it and the shopper hasn't
 * chosen another meanwhile (before the JavaScript loaded); and the delivery
 * time, if its times are already there (chooseTimeAgain).
 */
function chooseAgain(form: HTMLFormElement, draft: CheckoutDraft): void {
  const methods = radios(form, 'paymentMethod');
  const method = methods.find((radio) => radio.value === draft.paymentMethod && !radio.disabled);
  const current = methods.find((radio) => radio.checked);
  if (method && (!current || current.defaultChecked)) method.checked = true;
  chooseTimeAgain(form);
}

const emptyValues: CheckoutState['values'] = { name: '', phone: '', address: '', landmark: '', notes: '' };
const idle: CheckoutState = {
  status: 'idle',
  notices: [],
  fieldErrors: {},
  deliveryErrors: {},
  values: emptyValues,
  answeredAt: 0,
};

/**
 * The checkout form (data-tour="checkout-form"). It posts to placeOrderAction,
 * so it also works without JavaScript (the page then opens again with the
 * answer, see isPlainFormPost); with it, a lost connection keeps what the
 * shopper typed and says what happened. The browser's own validation
 * messages are off (noValidate): they would be in the phone's language, not
 * the shop's. With JavaScript, the fields are checked here first with the
 * server's rules and words (src/lib/checkout-fields.ts), so a mistake shows
 * at once; the server checks every field again either way. The same goes for
 * the delivery time: the picker inside the form shows its error.
 */
export function CheckoutForm({
  locale,
  checkoutKey,
  seen,
  zoneId,
  total,
  labels,
  summary,
  delivery,
  children,
  answer,
}: Props) {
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
      deliveryErrors: {},
      answeredAt: Date.now(),
    }),
  );
  const formRef = useRef<HTMLFormElement>(null);
  const noticesRef = useRef<HTMLDivElement>(null);
  const ids = useId();
  const [cleared, setCleared] = useState(false);

  const errorFor = (field: CheckoutField, typed: string) => {
    const code = checkoutFieldError(field, typed);
    return code && (labels.errors[field][code] ?? labels.fixFields);
  };

  // Mistakes the browser can see are shown without a trip to the server.
  function checkThenSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending) return onSubmit(event);
    const formData = new FormData(event.currentTarget);
    const values = typedValues(event.currentTarget);
    const fieldErrors: CheckoutState['fieldErrors'] = {};
    for (const field of CHECKOUT_FIELDS) {
      const error = errorFor(field, values[field]);
      if (error) fieldErrors[field] = error;
    }
    const deliveryErrors: CheckoutState['deliveryErrors'] = formData.get('slotId') ? {} : { slot: labels.slotRequired };
    if (Object.keys(fieldErrors).length === 0 && !deliveryErrors.slot) {
      // Kept again from the form if the order isn't placed (see below).
      discardDraft();
      return onSubmit(event);
    }
    event.preventDefault();
    update({ status: 'invalid', notices: [labels.fixFields], fieldErrors, deliveryErrors, values, answeredAt: Date.now() });
  }

  // Choosing a time clears the picker's error.
  const slotError: SlotError = {
    message: state.deliveryErrors.slot,
    clear() {
      if (!state.deliveryErrors.slot) return;
      const allFixed = state.status === 'invalid' && Object.keys(state.fieldErrors).length === 0;
      update({ ...state, deliveryErrors: {}, notices: allFixed ? [] : state.notices });
    },
  };

  // A marked field is checked again as the shopper types, so its mark goes as
  // soon as it is fixed, and when they leave it, so its message says what is
  // still wrong. Fixed marks go while typing, never on leaving: the shopper
  // often leaves the last field by tapping "Place order", and a message that
  // vanished then would move the button from under the finger, losing the tap.
  function recheck(event: FormEvent<HTMLFormElement> | FocusEvent<HTMLFormElement>, onlyIfFixed: boolean) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    const field = target.name as CheckoutField;
    if (!CHECKOUT_FIELDS.includes(field) || !state.fieldErrors[field]) return;
    const error = errorFor(field, target.value);
    if (error === state.fieldErrors[field] || (error && onlyIfFixed) || (!error && !onlyIfFixed)) return;
    const fieldErrors = { ...state.fieldErrors };
    if (error) fieldErrors[field] = error;
    else delete fieldErrors[field];
    const allFixed = state.status === 'invalid' && Object.keys(fieldErrors).length === 0 && !state.deliveryErrors.slot;
    update({ ...state, fieldErrors, notices: allFixed ? [] : state.notices });
  }

  // "Clear my details" (a reset button, so it also works without JavaScript):
  // every field and the delivery time are emptied, not set back to what an
  // earlier answer filled in, and nothing typed is kept in memory.
  function discard(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    for (const name of CHECKOUT_FIELDS) {
      const element = form.elements.namedItem(name);
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) element.value = '';
    }
    for (const time of form.querySelectorAll<HTMLInputElement>('input[name="slotId"]')) time.checked = false;
    discardDraft();
    update({ ...idle, values: emptyValues });
    setCleared(true);
  }

  // Once per form: fill the fields that are still empty with what was typed
  // before the checkout page opened again (fields typed in before the
  // JavaScript loaded are left alone), and choose again how to pay and the
  // time. See checkout-draft.ts for what is kept, and for how long.
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const draft = readDraft();
    for (const name of CHECKOUT_FIELDS) {
      const element = form.elements.namedItem(name);
      const value = draft[name];
      if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) continue;
      if (element.value !== '' || typeof value !== 'string') continue;
      element.value = element.maxLength > 0 ? value.slice(0, element.maxLength) : value;
    }
    chooseAgain(form, draft);
  }, []);

  // After each answer: go to the first field to fix (in the delivery-time
  // group, its first time), or to the messages.
  useEffect(() => {
    if (state.answeredAt === 0) return;
    // An answer means no order was placed: keep what the form shows again.
    if (formRef.current) keepDraft(draftValues(formRef.current));
    const invalid = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    const field = invalid?.getAttribute('role') === 'radiogroup' ? invalid.querySelector<HTMLElement>('input') : invalid;
    (field ?? noticesRef.current)?.focus();
  }, [state.answeredAt]);

  const field = (name: CheckoutField, input: (props: InputProps) => ReactNode, required = true) => {
    const id = `${ids}-${name}`;
    const { label, hint } = labels[name];
    const error = state.fieldErrors[name];
    const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="font-semibold text-on-surface">
          {label}
          {!required && <span className="font-normal text-on-surface-variant"> {labels.optional}</span>}
        </label>
        {hint && (
          <p id={`${id}-hint`} className="text-sm text-on-surface-variant">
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
      onInput={(event) => {
        keepDraft(draftValues(event.currentTarget));
        setCleared(false);
        recheck(event, true);
      }}
      onReset={discard}
      onBlur={(event) => recheck(event, false)}
      noValidate
      data-tour="checkout-form"
      className="flex flex-col gap-6"
    >
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="checkoutKey" value={checkoutKey} />
      <input type="hidden" name="seen" value={seen} />
      <input type="hidden" name="zoneId" value={zoneId} />

      <div ref={noticesRef} tabIndex={-1} className="empty:hidden">
        {state.notices.length > 0 && (
          <div className="flex items-start gap-2 rounded-md border-2 border-error bg-surface p-3">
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

      <SlotErrorContext value={slotError}>{delivery}</SlotErrorContext>

      <fieldset data-tour="contact" className="flex flex-col gap-4">
        <legend className="mb-3 text-xl font-semibold text-primary-container">{labels.detailsTitle}</legend>
        {field('name', (props) => (
          <input {...props} type="text" autoComplete="name" maxLength={ORDER_FIELD_LIMITS.name.max} className={inputField} />
        ))}
        {field('phone', (props) => (
          <input {...props} type="tel" inputMode="tel" autoComplete="tel" maxLength={PHONE_INPUT_MAX_LENGTH} className={inputField} />
        ))}
      </fieldset>

      <fieldset data-tour="address" className="flex flex-col gap-4">
        <legend className="mb-3 text-xl font-semibold text-primary-container">{labels.addressTitle}</legend>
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

      <div className="flex flex-col items-start gap-1">
        <button type="reset" className={`${textLink} gap-1.5`}>
          <TrashIcon className="size-5 shrink-0" />
          {labels.clearDetails}
        </button>
        {/* Always there, so screen readers announce the text when it appears. */}
        <p role="status" className="text-sm text-on-surface-variant">
          {cleared ? labels.detailsCleared : ''}
        </p>
      </div>

      {children}

      {/* Hidden while the area has no delivery time left: "Place order" could
          only answer "choose a time", and the picker offers another area instead. */}
      <div className={`${stickyBar} flex items-center justify-between gap-3 [form:has([data-no-times])_&]:hidden`}>
        <p className="flex flex-col">
          <span className="text-sm text-on-surface-variant">{labels.total}</span>
          <span className="text-lg font-semibold whitespace-nowrap text-on-surface tabular-nums">{total}</span>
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
