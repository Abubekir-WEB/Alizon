import { describe, expect, it } from 'vitest';
import { CUSTOMER_EVENTS } from '@/lib/notifications';
import { defaultCustomerTemplate, renderNotification, type RenderContext, templateKey } from './render';

const payload = {
  number: '7KQ4M2XP',
  totalSantim: 125_000,
  paymentMethod: 'chapa' as const,
  zoneName: 'Hermata',
  // Thursday 17 Dec 2026, 9:00–11:00 in Addis Ababa (3:00–5:00 on the Ethiopian clock).
  startsAt: '2026-12-17T06:00:00.000Z',
  endsAt: '2026-12-17T08:00:00.000Z',
};
const context: RenderContext = {
  templates: new Map(),
  storePhone: '+251911234567',
  trackingLink: 'https://shop.example/om/t/1.abc',
  adminLink: 'https://shop.example/en/admin/orders/7KQ4M2XP',
};

describe('message text', () => {
  it('fills every customer message in each language, with no placeholder left', () => {
    for (const locale of ['am', 'om', 'en'] as const) {
      for (const event of CUSTOMER_EVENTS) {
        const text = renderNotification({ event, audience: 'customer', locale, payload }, context);
        expect(text, `${event} ${locale}`).toContain('7KQ4-M2XP');
        expect(text, `${event} ${locale}`).not.toMatch(/[{}]/);
      }
    }
  });

  it('writes the delivery time on the Ethiopian clock in the customer’s language', () => {
    const am = renderNotification({ event: 'order_placed', audience: 'customer', locale: 'am', payload }, context);
    expect(am).toContain('3:00');
    expect(am).toContain('ETB 1,250.00');
    expect(am).toContain(context.trackingLink);
    const en = renderNotification({ event: 'order_placed', audience: 'customer', locale: 'en', payload }, context);
    expect(en).toContain('(9–11 AM)');
  });

  it('uses the owner’s own wording when there is one', () => {
    const own: RenderContext = { ...context, templates: new Map([[templateKey('delivered', 'om'), 'Galatoomaa {order_number}! {store_phone}']]) };
    expect(renderNotification({ event: 'delivered', audience: 'customer', locale: 'om', payload }, own)).toBe(
      'Galatoomaa 7KQ4-M2XP! 0911 234 567',
    );
    expect(renderNotification({ event: 'delivered', audience: 'customer', locale: 'am', payload }, own)).toBe(
      defaultCustomerTemplate('delivered', 'am').replace('{order_number}', '7KQ4-M2XP'),
    );
  });

  it('gives staff the order, area, time, method and admin link, but no customer details', () => {
    const text = renderNotification({ event: 'order_placed', audience: 'staff', locale: 'en', payload }, context);
    expect(text).toContain('7KQ4-M2XP');
    expect(text).toContain('Hermata');
    expect(text).toContain('Chapa');
    expect(text).toContain(context.adminLink);
    expect(text).not.toContain(context.trackingLink);
  });
});
