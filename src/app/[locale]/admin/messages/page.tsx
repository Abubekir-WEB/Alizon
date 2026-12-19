import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { saveContactAction, saveTemplateAction } from '@/actions/admin/messages';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { queryCode } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { PageMain } from '@/components/shop/page-main';
import { inputField, outlineButton, primaryButton } from '@/components/ui/styles';
import { formatEthiopianMobile } from '@/lib/phone';
import { TEMPLATE_MAX_LENGTH, TEMPLATE_PLACEHOLDERS } from '@/lib/message-template';
import { CUSTOMER_EVENTS } from '@/lib/notifications';
import { getMessageSettings } from '@/server/admin/message-settings';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('messageSettings.title') };
}

/**
 * "Messages and contact" (owner only, Milestone 6): the shop's phone and
 * Telegram for "Contact the store", and the wording of each customer message
 * in each language, with the placeholders it may use.
 */
export default async function MessageSettingsPage({ searchParams }: PageProps<'/[locale]/admin/messages'>) {
  const admin = await requireAdmin('messages.settings');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const languages = await getTranslations('LanguageNames');
  const query = await searchParams;
  const settings = await getMessageSettings(await adminContext());
  const done = queryCode(query, 'done', ['contact', 'template']);
  const problem = queryCode(query, 'problem', ['empty', 'too_long', 'unknown_placeholder', 'failed']);
  const phoneError = queryCode(query, 'error_phone', ['phone_invalid']);
  const telegramError = queryCode(query, 'error_telegram', ['telegram_invalid']);
  const target = typeof query.t === 'string' ? query.t : '';
  const name = typeof query.name === 'string' ? query.name.slice(0, 40) : '';
  const problemText =
    problem === 'failed'
      ? t('problems.failed')
      : problem === 'unknown_placeholder'
        ? t('messageSettings.problem.unknown_placeholder', { name })
        : problem
          ? t(`messageSettings.problem.${problem}`, { max: TEMPLATE_MAX_LENGTH })
          : null;
  const placeholders = TEMPLATE_PLACEHOLDERS.map((placeholder) => `{${placeholder}}`).join(', ');

  return (
    <>
      <AdminHeader admin={admin} path="/admin/messages" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('messageSettings.title')}</h1>
        <p className="text-on-surface-variant">{t('messageSettings.intro')}</p>
        {done && <Notice tone="done">{t(`messageSettings.done.${done}`)}</Notice>}
        {problemText && <Notice tone="problem">{problemText}</Notice>}

        <form action={saveContactAction} className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4">
          <input type="hidden" name="locale" value={locale} />
          <h2 className="text-lg font-semibold">{t('messageSettings.contact')}</h2>
          <p className="text-sm text-on-surface-variant">{t('messageSettings.contactHint')}</p>
          <Field
            id="contact-phone"
            name="phone"
            label={t('messageSettings.phone')}
            hint={t('messageSettings.phoneHint')}
            defaultValue={settings.contactPhone ? formatEthiopianMobile(settings.contactPhone) : ''}
            inputMode="tel"
            autoComplete="off"
            maxLength={20}
            error={phoneError && t('messageSettings.problem.phone_invalid')}
          />
          <Field
            id="contact-telegram"
            name="telegram"
            label={t('messageSettings.telegram')}
            hint={t('messageSettings.telegramHint')}
            defaultValue={settings.contactTelegram}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={64}
            error={telegramError && t('messageSettings.problem.telegram_invalid')}
          />
          <SubmitButton className={`${primaryButton} self-start`} sending={t('sending')}>
            {t('messageSettings.saveContact')}
          </SubmitButton>
        </form>

        <section aria-labelledby="templates" className="flex flex-col gap-3">
          <h2 id="templates" className="text-lg font-semibold">
            {t('messageSettings.templates')}
          </h2>
          <p className="text-sm text-on-surface-variant">{t('messageSettings.templatesHint', { placeholders })}</p>
          {CUSTOMER_EVENTS.map((event) => (
            <details key={event} open={target.startsWith(`${event}:`) || undefined} className="rounded-md border border-outline-variant bg-surface p-4">
              <summary className="flex min-h-12 cursor-pointer items-center font-semibold text-primary">
                {t(`messages.event.${event}`)}
              </summary>
              <div className="flex flex-col gap-4">
                {settings.templates
                  .filter((template) => template.event === event)
                  .map((template) => {
                    const id = `template-${event}-${template.locale}`;
                    return (
                      <form key={template.locale} action={saveTemplateAction} className="flex flex-col gap-1">
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="event" value={event} />
                        <input type="hidden" name="language" value={template.locale} />
                        <label htmlFor={id} className="font-semibold">
                          {languages(template.locale)}
                          {template.custom ? ` · ${t('messageSettings.custom')}` : ''}
                        </label>
                        <textarea
                          id={id}
                          name="body"
                          lang={template.locale}
                          rows={4}
                          maxLength={TEMPLATE_MAX_LENGTH}
                          required
                          defaultValue={template.body}
                          className={inputField}
                        />
                        <SubmitButton className={`${outlineButton} self-start`} sending={t('sending')}>
                          {t('messageSettings.saveTemplate')}
                        </SubmitButton>
                      </form>
                    );
                  })}
              </div>
            </details>
          ))}
          <p className="text-sm text-on-surface-variant">{t('messageSettings.resetHint')}</p>
        </section>
      </PageMain>
    </>
  );
}
