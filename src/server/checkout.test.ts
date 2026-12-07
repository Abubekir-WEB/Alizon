import { describe, expect, it } from 'vitest';
import { type CheckoutField, checkoutFieldErrors } from '@/lib/checkout-fields';
import { ORDER_FIELD_LIMITS, PHONE_INPUT_MAX_LENGTH } from '@/lib/order-fields';
import { checkCheckoutFields } from './checkout';

// The checkout form checks its fields in the browser before sending them
// (src/lib/checkout-fields.ts), so a mistake shows at once on slow data. Only
// the server's check counts, so the browser must never accept what the server
// refuses, nor refuse what it accepts, and both must name the same problem.
// These cases are compared field by field.

const { name, address, landmark, notes } = ORDER_FIELD_LIMITS;
const control = String.fromCharCode(7); // a bell character, removed by cleanText
const rightToLeft = String.fromCharCode(0x202e); // a text-direction mark, removed too

const cases: Record<CheckoutField, string[]> = {
  name: [
    '',
    '   ',
    'A',
    ' A ',
    `A${control}`,
    'Al',
    'Almaz Tesfaye',
    `  Almaz${control}   Tesfaye${rightToLeft} `,
    'አልማዝ ተስፋዬ',
    'x'.repeat(name.max),
    'x'.repeat(name.max + 1),
    `${'x'.repeat(name.max)}   `,
    'two\nlines',
  ],
  phone: [
    '',
    '   ',
    '0911234567',
    '+251911234567',
    '+251 911 234 567',
    '0711234567',
    '911234567',
    '0811234567',
    '091123456',
    '09112345678',
    'call me',
    ` ${'0'.repeat(PHONE_INPUT_MAX_LENGTH)} `,
    '0'.repeat(PHONE_INPUT_MAX_LENGTH + 1),
  ],
  address: [
    '',
    'ab',
    'abc',
    ' a  b ',
    'Kebele 05\nnear the market',
    'Kebele 05\n\n\n\nnear the market',
    '\n\n\n',
    'x'.repeat(address.max),
    'x'.repeat(address.max + 1),
    `${'x'.repeat(address.max)}\n\n`,
  ],
  landmark: ['', 'a', 'ab', 'Behind the blue mosque', 'x'.repeat(landmark.max + 1), `a${rightToLeft}`],
  notes: ['', '   ', 'Ring twice', 'x'.repeat(notes.max), 'x'.repeat(notes.max + 1), `${'x'.repeat(notes.max)}\n\n\n`],
};

describe('checkout fields: the browser check agrees with the server', () => {
  for (const [field, values] of Object.entries(cases) as [CheckoutField, string[]][]) {
    it(`${field}`, () => {
      for (const value of values) {
        const browser = checkoutFieldErrors({ [field]: value })[field];
        const server = checkCheckoutFields({ [field]: value })[field];
        expect({ field, value, problem: browser }).toEqual({ field, value, problem: server });
      }
    });
  }

  it('a whole form with several problems', () => {
    const form = { name: 'A', phone: '12345', address: '', landmark: 'Near the bank', notes: 'x'.repeat(notes.max + 1) };
    expect(checkoutFieldErrors(form)).toEqual(checkCheckoutFields(form));
    expect(checkoutFieldErrors(form)).toEqual({
      name: 'too_short',
      phone: 'phone_invalid',
      address: 'required',
      notes: 'too_long',
    });
  });

  it('a form the server accepts has no problems in the browser', () => {
    const form = { name: 'Almaz', phone: '0911234567', address: 'Kebele 05', landmark: 'Near the bank', notes: '' };
    expect(checkCheckoutFields(form)).toEqual({});
    expect(checkoutFieldErrors(form)).toEqual({});
  });
});
