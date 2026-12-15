import 'server-only';
import { createTranslator, type Locale } from 'next-intl';
import am from '../../../messages/am.json';
import en from '../../../messages/en.json';
import om from '../../../messages/om.json';
import { localDate, localEndMinute, localMinuteOfDay } from '@/lib/addis-time';
import { renderTemplate } from '@/lib/message-template';
import { formatEtb } from '@/lib/money';
import { isCustomerEvent, type NotificationEvent } from '@/lib/notifications';
import { formatOrderNumber } from '@/lib/order-number';
import { formatEthiopianMobile } from '@/lib/phone';
import { type DeliveryTranslate, deliveryDayText, deliveryTimeText } from '@/i18n/delivery-text';
import type { NotificationPayload } from './outbox';

// The text of a message, in its language: the owner's own template when there
// is one (message_templates), else the default from messages/*.json.
// Rendered when sent (or shown to staff), so a template change applies to
// messages not yet sent.

const MESSAGES = { am, om, en } as const;

export type RenderContext = {
  /** Owner templates by "event:locale". */
  templates: ReadonlyMap<string, string>;
  /** The shop's phone (+251…), or empty. */
  storePhone: string;
  /** The order's live tracking link, or null. */
  trackingLink: string | null;
  /** The admin order page, for staff alerts. */
  adminLink: string;
};

export function templateKey(event: NotificationEvent, locale: Locale): string {
  return `${event}:${locale}`;
}

/** The default customer text for an event and language (owners start from it). */
export function defaultCustomerTemplate(event: NotificationEvent, locale: Locale): string {
  if (!isCustomerEvent(event)) throw new Error(`${event} is not a customer message`);
  return MESSAGES[locale].Notifications.customer[event];
}

function deliveryTime(locale: Locale, payload: NotificationPayload): string {
  if (!payload.startsAt || !payload.endsAt) return '';
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: 'Delivery' }) as unknown as DeliveryTranslate;
  const startsAt = new Date(payload.startsAt);
  const endsAt = new Date(payload.endsAt);
  return t('moment', {
    date: deliveryDayText(t, locale, localDate(startsAt)),
    time: deliveryTimeText(t, locale, { startMinute: localMinuteOfDay(startsAt), endMinute: localEndMinute(startsAt, endsAt) }),
  });
}

export function renderNotification(
  row: { event: NotificationEvent; audience: 'customer' | 'staff'; locale: Locale; payload: NotificationPayload },
  context: RenderContext,
): string {
  const { payload, locale } = row;
  const values: Record<string, string> = {
    order_number: formatOrderNumber(payload.number),
    total: formatEtb(payload.totalSantim),
    delivery_time: deliveryTime(locale, payload),
    tracking_link: context.trackingLink ?? '',
    store_phone: context.storePhone ? formatEthiopianMobile(context.storePhone) : '',
  };
  if (row.audience === 'customer') {
    const body = context.templates.get(templateKey(row.event, locale)) ?? defaultCustomerTemplate(row.event, locale);
    return renderTemplate(body, values);
  }
  const staff = MESSAGES.en.Notifications.staff;
  const body = row.event === 'payment_needs_review' ? staff.payment_needs_review : staff.order_placed;
  return renderTemplate(body, {
    ...values,
    zone: payload.zoneName ?? '',
    payment_method: staff.paymentMethod[payload.paymentMethod],
    admin_link: context.adminLink,
  });
}
