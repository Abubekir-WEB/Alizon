import { getLocale, getTranslations } from 'next-intl/server';
import {
  addCommentAction,
  markMessageSentAction,
  resendTrackingLinkAction,
  retryMessageAction,
  revokeTrackingLinksAction,
} from '@/actions/admin/messages';
import { SubmitButton } from '@/components/admin/submit-button';
import { SendIcon } from '@/components/ui/icons';
import { dangerButton, inputField, outlineButton } from '@/components/ui/styles';
import { momentText } from '@/i18n/delivery-text';
import { localDate } from '@/lib/addis-time';
import { COMMENT_MAX_LENGTH, type OrderMessage, type OrderMessages } from '@/server/admin/order-messages';
import { siteUrl } from '@/server/payments/config';

const sectionClass = 'flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4';

/** Telegram's share page with the message filled in; staff pick the customer's chat and send it. */
function telegramShareUrl(manual: NonNullable<OrderMessage['manual']>): string {
  const url = manual.trackingLink ?? siteUrl();
  const text = manual.trackingLink ? manual.text.replace(manual.trackingLink, '').trim() : manual.text;
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
}

/**
 * The order's messages (sent, waiting for staff, failed, with "Try again"),
 * its tracking links and the staff comments (Milestone 6).
 */
export async function OrderMessagesSection({
  number,
  data,
  commentError,
}: {
  number: string;
  data: OrderMessages;
  commentError?: string;
}) {
  const t = await getTranslations('Admin.messages');
  const languages = await getTranslations('LanguageNames');
  const delivery = await getTranslations('Delivery');
  const locale = await getLocale();
  const today = localDate(new Date());
  const moment = (iso: string) => momentText(delivery, locale, new Date(iso), today);
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="number" value={number} />
    </>
  );

  return (
    <>
      <section aria-labelledby="messages" className={sectionClass}>
        <h2 id="messages" className="text-lg font-semibold">
          {t('title')}
        </h2>
        {data.messages.length === 0 ? (
          <p className="text-on-surface-variant">{t('none')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-outline-variant">
            {data.messages.map((message) => (
              <li key={message.id} className="flex flex-col gap-1 py-3" data-message-event={message.event} data-message-status={message.status}>
                <p className="font-semibold">
                  {t(`event.${message.event}`)} · {t(`audience.${message.audience}`)}
                </p>
                <p>
                  <strong>{t(`status.${message.status}`)}</strong>
                  {' · '}
                  {t('channel', { channel: t(`channels.${message.channel === 'telegram-link' || message.channel === 'telegram-bot' || message.channel === 'log' ? message.channel : 'other'}`) })}
                  {' · '}
                  {languages(message.locale)}
                </p>
                <p className="text-sm text-on-surface-variant">
                  {message.sentAt
                    ? message.sentBy
                      ? t('sentBy', { name: message.sentBy, time: moment(message.sentAt) })
                      : t('sentAt', { time: moment(message.sentAt) })
                    : t('queuedAt', { time: moment(message.createdAt) })}
                  {message.attempts > 0 && ` · ${t('attempts', { count: message.attempts })}`}
                  {message.lastError && ` · ${t('lastError', { code: message.lastError })}`}
                </p>
                {message.manual && (
                  <>
                    <p className="whitespace-pre-line wrap-anywhere rounded-md bg-surface-container-low p-2 text-sm" lang={message.locale}>
                      {message.manual.text}
                    </p>
                    {data.canChange && (
                      <div className="flex flex-wrap gap-2">
                        <a href={telegramShareUrl(message.manual)} target="_blank" rel="noopener noreferrer" className={outlineButton}>
                          <SendIcon className="size-5 shrink-0" />
                          {t('openTelegram')}
                        </a>
                        <form action={markMessageSentAction}>
                          {hidden}
                          <input type="hidden" name="id" value={message.id} />
                          <SubmitButton className={outlineButton} sending={t('sending')}>
                            {t('markSent')}
                          </SubmitButton>
                        </form>
                      </div>
                    )}
                  </>
                )}
                {data.canChange && (message.status === 'failed' || (message.status === 'pending' && message.attempts > 0)) && (
                  <form action={retryMessageAction} className="self-start">
                    {hidden}
                    <input type="hidden" name="id" value={message.id} />
                    <SubmitButton className={outlineButton} sending={t('sending')}>
                      {t('retry')}
                    </SubmitButton>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="tracking" className={sectionClass}>
        <h2 id="tracking" className="text-lg font-semibold">
          {t('tracking.title')}
        </h2>
        <p>
          {data.trackingLinks.live > 0 && data.trackingLinks.newestAt
            ? t('tracking.live', { count: data.trackingLinks.live, time: moment(data.trackingLinks.newestAt) })
            : t('tracking.none')}
        </p>
        {data.canChange && (
          <div className="flex flex-wrap gap-2">
            <form action={resendTrackingLinkAction}>
              {hidden}
              <SubmitButton className={outlineButton} sending={t('sending')}>
                {t('tracking.resend')}
              </SubmitButton>
            </form>
            {data.trackingLinks.live > 0 && (
              <form action={revokeTrackingLinksAction}>
                {hidden}
                <SubmitButton className={dangerButton} sending={t('sending')}>
                  {t('tracking.revoke')}
                </SubmitButton>
              </form>
            )}
          </div>
        )}
        <p className="text-sm text-on-surface-variant">{t('tracking.hint')}</p>
      </section>

      <section aria-labelledby="comments" className={sectionClass}>
        <h2 id="comments" className="text-lg font-semibold">
          {t('comments.title')}
        </h2>
        {data.comments.length === 0 ? (
          <p className="text-on-surface-variant">{t('comments.none')}</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {data.comments.map((comment) => (
              <li key={comment.id} className="border-l-2 border-outline-variant pl-3">
                <p className="whitespace-pre-line wrap-anywhere">{comment.body}</p>
                <p className="text-sm text-on-surface-variant">{t('comments.by', { name: comment.by, time: moment(comment.at) })}</p>
              </li>
            ))}
          </ol>
        )}
        {data.canChange && (
          <form action={addCommentAction} className="flex flex-col gap-2">
            {hidden}
            <label htmlFor="comment-body" className="font-semibold">
              {t('comments.label')}
            </label>
            <p id="comment-body-hint" className="text-sm text-on-surface-variant">
              {t('comments.hint')}
            </p>
            {commentError && (
              <p id="comment-body-error" className="font-semibold text-error">
                {t('comments.required')}
              </p>
            )}
            <textarea
              id="comment-body"
              name="body"
              rows={3}
              maxLength={COMMENT_MAX_LENGTH}
              required
              aria-invalid={commentError ? true : undefined}
              aria-describedby={commentError ? 'comment-body-hint comment-body-error' : 'comment-body-hint'}
              className={inputField}
            />
            <SubmitButton className={`${outlineButton} self-start`} sending={t('sending')}>
              {t('comments.add')}
            </SubmitButton>
          </form>
        )}
      </section>
    </>
  );
}
