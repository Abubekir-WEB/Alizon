import { afterEach, describe, expect, it, vi } from 'vitest';
import { offeredMethods, paymentOptionsFor } from './options';
import { DEFAULT_PAYMENT_SETTINGS } from './settings';

const bank = { bankName: 'CBE', bankAccountName: 'Alizon', bankAccountNumber: '1000123456789' };

afterEach(() => vi.unstubAllEnvs());

describe('offeredMethods', () => {
  it('lists Chapa only with a key, bank transfer only with all its details, cash only when on', () => {
    vi.stubEnv('CHAPA_MODE', 'test');
    vi.stubEnv('CHAPA_SECRET_KEY', '');
    expect(offeredMethods({ ...DEFAULT_PAYMENT_SETTINGS, codEnabled: false })).toEqual([]);
    expect(offeredMethods({ ...DEFAULT_PAYMENT_SETTINGS, ...bank, bankAccountNumber: '', codEnabled: true })).toEqual([
      'cash_on_delivery',
    ]);
    vi.stubEnv('CHAPA_SECRET_KEY', 'CHASECK_TEST-abc');
    expect(offeredMethods({ ...DEFAULT_PAYMENT_SETTINGS, ...bank, codEnabled: true })).toEqual([
      'chapa',
      'bank_transfer',
      'cash_on_delivery',
    ]);
  });

  it('offers every method some order total can use', () => {
    vi.stubEnv('CHAPA_MODE', 'test');
    vi.stubEnv('CHAPA_SECRET_KEY', 'CHASECK_TEST-abc');
    const settings = { ...DEFAULT_PAYMENT_SETTINGS, ...bank, codEnabled: true, codMaxSantim: 500_000 };
    expect(offeredMethods(settings)).toEqual(paymentOptionsFor(10_000, settings).methods);
  });
});
