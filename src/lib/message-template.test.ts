import { describe, expect, it } from 'vitest';
import { renderTemplate, TEMPLATE_MAX_LENGTH, templateProblem } from './message-template';

describe('message templates', () => {
  it('accepts the listed placeholders', () => {
    expect(templateProblem('Order {order_number}: {total}, {delivery_time}. {tracking_link} {store_phone}')).toBeNull();
  });

  it('refuses unknown placeholders, empty and too long text', () => {
    expect(templateProblem('Hello {customer_name}')).toEqual({ kind: 'unknown_placeholder', name: 'customer_name' });
    expect(templateProblem('{}')).toEqual({ kind: 'unknown_placeholder', name: '' });
    expect(templateProblem('  ')).toEqual({ kind: 'empty' });
    expect(templateProblem('x'.repeat(TEMPLATE_MAX_LENGTH + 1))).toEqual({ kind: 'too_long' });
  });

  it('only swaps placeholder names for their values', () => {
    expect(renderTemplate('Order {order_number} costs {total}.', { order_number: '7KQ4-M2XP', total: 'ETB 10.00' })).toBe(
      'Order 7KQ4-M2XP costs ETB 10.00.',
    );
    // A value is never read as a template again, and names without a value become empty.
    expect(renderTemplate('{order_number} {missing}', { order_number: '{total}', total: 'x' })).toBe('{total}');
    expect(renderTemplate('{constructor}{__proto__}', {})).toBe('');
  });
});
