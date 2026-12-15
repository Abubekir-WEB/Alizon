'use server';

import { notFound } from 'next/navigation';
import { resolvePaymentReview, updatePaymentSettings } from '@/server/admin/payments';
import { formLocale, formText } from '../request';
import { adminRedirect, attemptAdminWork, fieldErrorQuery } from './session';

// The forms of the payment pages (Milestone 5): close a payment that needs
// review, and save the payment settings. Thin wrappers around
// src/server/admin/payments.ts, which checks the role and audits the change.

/** "Close this payment" on the review list (owner only). */
export async function resolveReviewAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const paymentId = formText(formData, 'paymentId');
  const result = await attemptAdminWork(locale, 'resolveReviewAction', (context) =>
    resolvePaymentReview({ paymentId, note: formText(formData, 'note') }, context),
  );
  if (result.status === 'done') return adminRedirect(locale, '/admin/payments', { done: 'resolved' });
  if (result.status === 'not_found') return adminRedirect(locale, '/admin/payments', { problem: 'not_found' });
  if (result.status === 'invalid') {
    return adminRedirect(locale, '/admin/payments', { form: paymentId, error_note: result.problem });
  }
  return adminRedirect(locale, '/admin/payments', { form: paymentId, problem: 'failed' });
}

const TYPED = [
  'bankName',
  'bankAccountName',
  'bankAccountNumber',
  'bankNote',
  'codMax',
  'chapaWindow',
  'bankWindow',
  'codConfirmWindow',
  'codEnabled',
  'codNewCustomerConfirmation',
] as const;

/** Saves the payment settings (owner only). A refused save keeps what was typed in the address. */
export async function savePaymentSettingsAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const input = Object.fromEntries(TYPED.map((field) => [field, formText(formData, field)]));
  const result = await attemptAdminWork(locale, 'savePaymentSettingsAction', (context) => updatePaymentSettings(input, context));
  if (result.status === 'done') return adminRedirect(locale, '/admin/payment-settings', { done: 'saved' });
  if (result.status === 'invalid') {
    const typed: Record<string, string> = {};
    for (const field of TYPED) typed[`v_${field}`] = input[field].slice(0, 300);
    return adminRedirect(locale, '/admin/payment-settings', { ...typed, ...fieldErrorQuery(result.fieldErrors) });
  }
  if (result.status === 'failed') return adminRedirect(locale, '/admin/payment-settings', { problem: 'failed' });
  return notFound();
}
