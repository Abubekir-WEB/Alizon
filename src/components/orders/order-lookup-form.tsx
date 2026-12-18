'use client';

import { useEffect, useId, useRef } from 'react';
import { type FindOrderState, findOrderAction } from '@/actions/orders';
import { useFormAction } from '@/components/forms/use-form-action';
import { AlertIcon } from '@/components/ui/control-icons/alert';
import { inputField, primaryButton } from '@/components/ui/styles';
import { PHONE_INPUT_MAX_LENGTH } from '@/lib/order-fields';
import type { LookupField } from '@/server/orders';

export type OrderLookupLabels = {
  number: { label: string; hint: string };
  phone: { label: string; hint: string };
  /** "Show my past orders": also use this phone for Buy again on this browser. */
  history: { label: string; hint: string };
  submit: string;
  finding: string;
  networkError: string;
};

export type OrderLookupAnswer = Pick<FindOrderState, 'status' | 'notice' | 'fieldErrors'>;

/**
 * "Find your order": order number + the phone number it was placed with. Posts
 * to findOrderAction, so it also works without JavaScript; a match opens the
 * order page.
 */
export function OrderLookupForm({
  locale,
  defaultNumber = '',
  orderPage,
  answer,
  labels,
}: {
  locale: string;
  defaultNumber?: string;
  /** On an order page: its order number, so a post without JavaScript comes back to it. */
  orderPage?: string;
  /** The answer to a post without JavaScript, from the page's address. */
  answer?: OrderLookupAnswer;
  labels: OrderLookupLabels;
}) {
  const initialState: FindOrderState = {
    status: 'idle',
    notice: '',
    fieldErrors: {},
    ...answer,
    values: { number: defaultNumber, phone: '' },
    // 1: an answer from the address gets the same focus as any other.
    answeredAt: answer ? 1 : 0,
  };
  const { state, formAction, onSubmit, pending } = useFormAction(findOrderAction, initialState, (previous): FindOrderState => ({
    ...previous,
    status: 'failed',
    notice: labels.networkError,
    fieldErrors: {},
    answeredAt: Date.now(),
  }));
  const formRef = useRef<HTMLFormElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const ids = useId();

  useEffect(() => {
    if (state.answeredAt === 0) return;
    const field = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (field ?? noticeRef.current)?.focus();
  }, [state.answeredAt]);

  const field = (name: LookupField, type: 'text' | 'tel') => {
    const id = `${ids}-${name}`;
    const error = state.fieldErrors[name];
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="font-semibold text-on-surface">
          {labels[name].label}
        </label>
        <p id={`${id}-hint`} className="text-sm text-on-surface-variant">
          {labels[name].hint}
        </p>
        <input
          id={id}
          name={name}
          type={type}
          required
          defaultValue={state.values[name]}
          maxLength={name === 'number' ? 20 : PHONE_INPUT_MAX_LENGTH}
          autoComplete={name === 'phone' ? 'tel' : 'off'}
          autoCapitalize={name === 'number' ? 'characters' : undefined}
          inputMode={name === 'phone' ? 'tel' : undefined}
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={[`${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ')}
          className={inputField}
        />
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
      onSubmit={onSubmit}
      noValidate
      className="flex flex-col gap-4"
      data-tour="track-order"
    >
      <input type="hidden" name="locale" value={locale} />
      {orderPage && <input type="hidden" name="orderPage" value={orderPage} />}
      {state.notice && (
        <p
          ref={noticeRef}
          tabIndex={-1}
          className="flex items-start gap-2 rounded-md border-2 border-error bg-surface p-3 font-semibold"
        >
          <AlertIcon className="mt-0.5 size-5 shrink-0 text-error" />
          {state.notice}
        </p>
      )}
      {field('number', 'text')}
      {field('phone', 'tel')}
      <div>
        <label className="flex min-h-12 items-center gap-3">
          <input
            type="checkbox"
            name="history"
            value="1"
            aria-describedby={`${ids}-history-hint`}
            className="size-6 shrink-0 accent-primary"
          />
          <span className="font-semibold">{labels.history.label}</span>
        </label>
        <p id={`${ids}-history-hint`} className="text-sm text-on-surface-variant">
          {labels.history.hint}
        </p>
      </div>
      <button type="submit" aria-disabled={pending || undefined} className={primaryButton}>
        {pending ? labels.finding : labels.submit}
      </button>
    </form>
  );
}
