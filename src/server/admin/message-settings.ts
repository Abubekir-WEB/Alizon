import 'server-only';
import { and, eq } from 'drizzle-orm';
import type { Locale } from 'next-intl';
import { getDb } from '@/db/client';
import { messageTemplates, shopSettings } from '@/db/schema';
import { routing } from '@/i18n/routing';
import { templateProblem } from '@/lib/message-template';
import { CUSTOMER_EVENTS, type CustomerEvent, isCustomerEvent } from '@/lib/notifications';
import { normalizeEthiopianMobile } from '@/lib/phone';
import { writeAudit } from '../audit';
import { defaultCustomerTemplate } from '../notifications/render';
import { type AdminContext, adminActor, authorize } from './auth';

// "Messages and contact" (Milestone 6, owner only, audited): the wording of
// each customer message per language, and the phone and Telegram shown under
// "Contact the store". A template equal to the default text is stored as no
// template, so a later change to the default reaches it.

const TELEGRAM = /^[A-Za-z][A-Za-z0-9_]{4,31}$/;

export type MessageSettings = {
  contactPhone: string;
  contactTelegram: string;
  templates: { event: CustomerEvent; locale: Locale; body: string; defaultBody: string; custom: boolean }[];
};

export async function getMessageSettings(context: AdminContext): Promise<MessageSettings> {
  await authorize(context, 'messages.settings');
  const db = getDb();
  const [[shop], saved] = await Promise.all([db.select().from(shopSettings).limit(1), db.select().from(messageTemplates)]);
  const templates: MessageSettings['templates'] = [];
  for (const event of CUSTOMER_EVENTS) {
    for (const locale of routing.locales) {
      const own = saved.find((row) => row.event === event && row.locale === locale);
      const defaultBody = defaultCustomerTemplate(event, locale);
      templates.push({ event, locale, body: own?.body ?? defaultBody, defaultBody, custom: Boolean(own) });
    }
  }
  return { contactPhone: shop?.contactPhone ?? '', contactTelegram: shop?.contactTelegram ?? '', templates };
}

export type TemplateResult =
  | { status: 'done' }
  | { status: 'not_found' }
  | { status: 'invalid'; problem: 'empty' | 'too_long' | 'unknown_placeholder'; name?: string };

export async function saveMessageTemplate(
  input: { event: unknown; locale: unknown; body: unknown },
  context: AdminContext,
): Promise<TemplateResult> {
  const admin = await authorize(context, 'messages.settings');
  const { event, locale } = input;
  if (!isCustomerEvent(event) || typeof locale !== 'string' || !(routing.locales as readonly string[]).includes(locale)) {
    return { status: 'not_found' };
  }
  const lang = locale as Locale;
  const body = typeof input.body === 'string' ? input.body.replace(/\r\n/g, '\n').trim() : '';
  const problem = templateProblem(body);
  if (problem) return { status: 'invalid', problem: problem.kind, name: problem.kind === 'unknown_placeholder' ? problem.name : undefined };

  const now = context.now ?? new Date();
  const isDefault = body === defaultCustomerTemplate(event, lang);
  await getDb().transaction(async (tx) => {
    const where = and(eq(messageTemplates.event, event), eq(messageTemplates.locale, lang));
    const [before] = await tx.select({ body: messageTemplates.body }).from(messageTemplates).where(where).for('update');
    if (isDefault) {
      await tx.delete(messageTemplates).where(where);
    } else {
      await tx
        .insert(messageTemplates)
        .values({ event, locale: lang, body, updatedBy: admin.id, updatedAt: now })
        .onConflictDoUpdate({ target: [messageTemplates.event, messageTemplates.locale], set: { body, updatedBy: admin.id, updatedAt: now } });
    }
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'message_template.updated',
        entityType: 'message_template',
        entityId: `${event}:${lang}`,
        before: { body: before?.body ?? null },
        after: { body: isDefault ? null : body },
      },
    ]);
  });
  return { status: 'done' };
}

export type ContactResult =
  | { status: 'done' }
  | { status: 'invalid'; fieldErrors: { phone?: 'phone_invalid'; telegram?: 'telegram_invalid' } };

export async function saveContactSettings(input: { phone: unknown; telegram: unknown }, context: AdminContext): Promise<ContactResult> {
  const admin = await authorize(context, 'messages.settings');
  const phoneText = typeof input.phone === 'string' ? input.phone.trim().slice(0, 40) : '';
  const telegramText = typeof input.telegram === 'string' ? input.telegram.trim().replace(/^@/, '').replace(/^https?:\/\/t\.me\//, '').slice(0, 64) : '';
  const phone = phoneText ? normalizeEthiopianMobile(phoneText) : '';
  const fieldErrors: { phone?: 'phone_invalid'; telegram?: 'telegram_invalid' } = {};
  if (phone === null) fieldErrors.phone = 'phone_invalid';
  if (telegramText && !TELEGRAM.test(telegramText)) fieldErrors.telegram = 'telegram_invalid';
  if (phone === null || fieldErrors.telegram) return { status: 'invalid', fieldErrors };

  const now = context.now ?? new Date();
  const next = { contactPhone: phone, contactTelegram: telegramText };
  await getDb().transaction(async (tx) => {
    const [before] = await tx
      .select({ contactPhone: shopSettings.contactPhone, contactTelegram: shopSettings.contactTelegram })
      .from(shopSettings)
      .for('update');
    await tx
      .insert(shopSettings)
      .values({ id: 1, ...next, updatedBy: admin.id, updatedAt: now })
      .onConflictDoUpdate({ target: shopSettings.id, set: { ...next, updatedBy: admin.id, updatedAt: now } });
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'shop_settings.updated',
        entityType: 'shop_settings',
        entityId: '1',
        before: before ?? null,
        after: next,
      },
    ]);
  });
  return { status: 'done' };
}
