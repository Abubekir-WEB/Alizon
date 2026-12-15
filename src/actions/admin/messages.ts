'use server';

import { notFound } from 'next/navigation';
import type { Locale } from 'next-intl';
import { normalizeOrderNumber } from '@/lib/order-number';
import { saveContactSettings, saveMessageTemplate } from '@/server/admin/message-settings';
import {
  addOrderComment,
  markMessageSent,
  type MessageChangeResult,
  resendTrackingLink,
  retryMessage,
  revokeOrderTrackingLinks,
} from '@/server/admin/order-messages';
import { formLocale, formText } from '../request';
import { adminRedirect, attemptAdminWork, fieldErrorQuery } from './session';

// The order page's message, tracking link and comment forms, and the "Messages
// and contact" page (Milestone 6). Thin wrappers around
// src/server/admin/order-messages.ts and message-settings.ts, which check the
// role and audit each change. Answers are codes in the address.

function backToOrder(locale: Locale, typed: string, result: MessageChangeResult | { status: 'failed' }, done: string): never {
  const number = normalizeOrderNumber(typed);
  if (result.status === 'not_found' || !number) notFound();
  const query: Record<string, string> =
    result.status === 'done'
      ? { done }
      : result.status === 'invalid'
        ? { form: 'comment', ...fieldErrorQuery(result.fieldErrors) }
        : { problem: result.status === 'not_allowed' ? 'not_allowed' : 'failed' };
  return adminRedirect(locale, `/admin/orders/${number}`, query);
}

export async function retryMessageAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await attemptAdminWork(locale, 'retryMessageAction', (context) =>
    retryMessage({ number, id: formText(formData, 'id') }, context),
  );
  backToOrder(locale, number, result, 'message_retried');
}

export async function markMessageSentAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await attemptAdminWork(locale, 'markMessageSentAction', (context) =>
    markMessageSent({ number, id: formText(formData, 'id') }, context),
  );
  backToOrder(locale, number, result, 'message_sent');
}

export async function resendTrackingLinkAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await attemptAdminWork(locale, 'resendTrackingLinkAction', (context) => resendTrackingLink({ number }, context));
  backToOrder(locale, number, result, 'link_resent');
}

export async function revokeTrackingLinksAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await attemptAdminWork(locale, 'revokeTrackingLinksAction', (context) =>
    revokeOrderTrackingLinks({ number }, context),
  );
  backToOrder(locale, number, result, 'links_revoked');
}

export async function addCommentAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await attemptAdminWork(locale, 'addCommentAction', (context) =>
    addOrderComment({ number, body: formData.get('body') }, context),
  );
  backToOrder(locale, number, result, 'comment_added');
}

/** Saves one message template (owner only). A refused one says why and which template. */
export async function saveTemplateAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const event = formText(formData, 'event');
  const language = formText(formData, 'language');
  const result = await attemptAdminWork(locale, 'saveTemplateAction', (context) =>
    saveMessageTemplate({ event, locale: language, body: formData.get('body') }, context),
  );
  if (result.status === 'done') return adminRedirect(locale, '/admin/messages', { done: 'template', t: `${event}:${language}` });
  if (result.status === 'invalid') {
    return adminRedirect(locale, '/admin/messages', {
      t: `${event}:${language}`,
      problem: result.problem,
      ...(result.name ? { name: result.name.slice(0, 40) } : {}),
    });
  }
  if (result.status === 'failed') return adminRedirect(locale, '/admin/messages', { problem: 'failed' });
  return notFound();
}

export async function saveContactAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const result = await attemptAdminWork(locale, 'saveContactAction', (context) =>
    saveContactSettings({ phone: formText(formData, 'phone'), telegram: formText(formData, 'telegram') }, context),
  );
  if (result.status === 'done') return adminRedirect(locale, '/admin/messages', { done: 'contact' });
  if (result.status === 'invalid') return adminRedirect(locale, '/admin/messages', fieldErrorQuery(result.fieldErrors));
  return adminRedirect(locale, '/admin/messages', { problem: 'failed' });
}
