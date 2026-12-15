import { getLocale, getTranslations } from 'next-intl/server';
import { changeOrderStatusAction } from '@/actions/admin/orders';
import { deliveryDayText, deliveryTimeText } from '@/i18n/delivery-text';
import { localDate } from '@/lib/addis-time';
import type { OrderStatus } from '@/lib/order-status';
import type { AdminOrderDelivery } from '@/server/admin/orders';
import { outlineButton, primaryButton } from '../ui/styles';
import { SubmitButton } from './submit-button';

// Pieces the admin's order pages share: the status badge, the delivery day
// and time, and the status buttons.

/** The statuses a status button moves an order to (paid and cancelled have their own forms). */
type MoveTo = 'packing' | 'out_for_delivery' | 'delivered';

const BADGE: Record<OrderStatus, string> = {
  pending_payment: 'border-accent bg-surface text-text',
  awaiting_delivery_payment: 'border-accent bg-surface text-text',
  paid: 'border-primary bg-surface text-primary-dark',
  packing: 'border-primary bg-primary text-white',
  out_for_delivery: 'border-primary-dark bg-primary-dark text-white',
  delivered: 'border-border bg-background text-text',
  cancelled: 'border-error bg-surface text-error',
  expired: 'border-text-muted bg-background text-text-muted',
};

/** The order's status as a word in a frame; the color only repeats the word. */
export async function StatusBadge({ status }: { status: OrderStatus }) {
  const t = await getTranslations('Admin');
  return (
    <span className={`inline-block rounded-card border-2 px-2 py-0.5 text-sm font-semibold ${BADGE[status]}`}>
      {t(`status.${status}`)}
    </span>
  );
}

/** "Today, Thursday 10 December, Morning 3:00–5:00 (9–11 AM)": an order's delivery time. */
export async function deliveryText(delivery: AdminOrderDelivery): Promise<string> {
  const t = await getTranslations('Delivery');
  const locale = await getLocale();
  const day = deliveryDayText(t, locale, delivery.date, localDate(new Date()));
  return t('moment', { date: day, time: deliveryTimeText(t, locale, delivery) });
}

/**
 * The buttons that move an order on (Start packing, Send out, Mark
 * delivered, back to packing). `back` returns to the deliveries page.
 */
export async function StatusButtons({
  number,
  status,
  next,
  back,
}: {
  number: string;
  status: OrderStatus;
  next: OrderStatus[];
  back?: { day: string };
}) {
  if (next.length === 0) return null;
  const t = await getTranslations('Admin');
  const locale = await getLocale();
  return (
    <div className="flex flex-wrap gap-2">
      {next.map((to, index) => (
        <form key={to} action={changeOrderStatusAction}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="number" value={number} />
          <input type="hidden" name="from" value={status} />
          <input type="hidden" name="to" value={to} />
          {back && (
            <>
              <input type="hidden" name="back" value="deliveries" />
              <input type="hidden" name="day" value={back.day} />
            </>
          )}
          <SubmitButton className={index === 0 ? primaryButton : outlineButton} sending={t('sending')}>
            {status === 'out_for_delivery' && to === 'packing' ? t('order.backToPacking') : t(`order.moveTo.${to as MoveTo}`)}
          </SubmitButton>
        </form>
      ))}
    </div>
  );
}
