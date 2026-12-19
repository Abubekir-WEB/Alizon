import 'server-only';
import type { Db } from '@/db/client';
import type { OrderPaymentMethod } from '@/lib/order-status';
import type { Tx } from '../audit';
import { chapaConfigured } from './config';
import { bankDetailsComplete, loadPaymentSettings, type PaymentSettings } from './settings';

// Which payment methods the shop offers for an order total right now. The
// checkout page shows only these, and placeOrder() checks the choice again
// with the same function, so a method the page didn't offer is refused.

export type PaymentMethod = OrderPaymentMethod;

/** Chapa won't take less than this (its minimum amount, in santim). */
const CHAPA_MINIMUM_SANTIM = 100;

export type PaymentOptions = {
  methods: PaymentMethod[];
  /** The bank account to show a bank-transfer customer; null when that method is off. */
  bank: { name: string; accountName: string; accountNumber: string; note: string } | null;
  /** Cash on delivery's largest order (santim), and whether a first-time customer is phoned first. */
  cod: { maxSantim: number; newCustomerConfirmation: boolean } | null;
};

/** The methods for an order total, from the settings (and whether Chapa has a key). */
export function paymentOptionsFor(totalSantim: number, settings: PaymentSettings): PaymentOptions {
  const methods: PaymentMethod[] = [];
  if (chapaConfigured() && totalSantim >= CHAPA_MINIMUM_SANTIM) methods.push('chapa');
  const bank = bankDetailsComplete(settings);
  if (bank) methods.push('bank_transfer');
  const cod = settings.codEnabled && totalSantim <= settings.codMaxSantim;
  if (cod) methods.push('cash_on_delivery');
  return {
    methods,
    bank: bank
      ? {
          name: settings.bankName,
          accountName: settings.bankAccountName,
          accountNumber: settings.bankAccountNumber,
          note: settings.bankNote,
        }
      : null,
    cod: cod ? { maxSantim: settings.codMaxSantim, newCustomerConfirmation: settings.codNewCustomerConfirmation } : null,
  };
}

/** The methods the shop offers for some order (the home page's payment line); the checkout still checks the total. */
export function offeredMethods(settings: PaymentSettings): PaymentMethod[] {
  const methods: PaymentMethod[] = [];
  if (chapaConfigured()) methods.push('chapa');
  if (bankDetailsComplete(settings)) methods.push('bank_transfer');
  if (settings.codEnabled) methods.push('cash_on_delivery');
  return methods;
}

export async function getPaymentOptions(
  input: { totalSantim: number },
  context: { db?: Db | Tx } = {},
): Promise<PaymentOptions> {
  return paymentOptionsFor(input.totalSantim, await loadPaymentSettings(context.db));
}
