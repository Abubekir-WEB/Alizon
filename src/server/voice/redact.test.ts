import { describe, expect, it } from 'vitest';
import { REMOVED, redactPersonalData } from './redact';

describe('redactPersonalData', () => {
  it.each([
    ['my phone is 0911 23 45 67', `my phone is ${REMOVED}`],
    ['call +251-911-234-567 please', `call ${REMOVED} please`],
    ['ስልኬ 0712345678 ነው', `ስልኬ ${REMOVED} ነው`],
    ['order 7KQ4-M2XP status', `order ${REMOVED} status`],
    ['order 7kq4m2xp', `order ${REMOVED}`],
    ['mail me at abebe.k@example.com', `mail me at ${REMOVED}`],
  ])('removes %s', (input, expected) => {
    expect(redactPersonalData(input)).toEqual({ text: expected, removed: true });
  });

  it.each(['add 2 kg rice', 'TOMATOES and potatoes', '3 ሩዝ ጨምርልኝ', 'Qullubbii 1kg 500 ml', 'ETB 1,250.00', 'slot 12345'])(
    'keeps shopping words: %s',
    (input) => {
      expect(redactPersonalData(input)).toEqual({ text: input, removed: false });
    },
  );
});
