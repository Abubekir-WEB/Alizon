import 'server-only';
import { eq } from 'drizzle-orm';
import { type Db, getDb } from '@/db/client';
import { paymentSettings } from '@/db/schema';
import type { OrderPaymentMethod } from '@/lib/order-status';
import type { Tx } from '../audit';
import { orderPaymentWindowMinutes } from '../settings';

// The shop's payment settings (the payment_settings table, one row, edited by
// the owner in the admin area): the bank account, cash on delivery rules and
// the payment windows. See src/db/schema/payments.ts.

export type PaymentSettings = {
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankNote: string;
  codEnabled: boolean;
  codMaxSantim: number;
  codNewCustomerConfirmation: boolean;
  chapaWindowMinutes: number;
  bankWindowMinutes: number;
  codConfirmWindowMinutes: number;
};

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = {
  bankName: '',
  bankAccountName: '',
  bankAccountNumber: '',
  bankNote: '',
  codEnabled: false,
  codMaxSantim: 500_000,
  codNewCustomerConfirmation: true,
  chapaWindowMinutes: 60,
  bankWindowMinutes: 1440,
  codConfirmWindowMinutes: 1440,
};

/** The settings row (defaults if it is somehow missing). */
export async function loadPaymentSettings(db: Db | Tx = getDb()): Promise<PaymentSettings> {
  const [row] = await db.select().from(paymentSettings).where(eq(paymentSettings.id, 1)).limit(1);
  if (!row) return DEFAULT_PAYMENT_SETTINGS;
  return {
    bankName: row.bankName,
    bankAccountName: row.bankAccountName,
    bankAccountNumber: row.bankAccountNumber,
    bankNote: row.bankNote,
    codEnabled: row.codEnabled,
    codMaxSantim: row.codMaxSantim,
    codNewCustomerConfirmation: row.codNewCustomerConfirmation,
    chapaWindowMinutes: row.chapaWindowMinutes,
    bankWindowMinutes: row.bankWindowMinutes,
    codConfirmWindowMinutes: row.codConfirmWindowMinutes,
  };
}

/** The bank account is shown (and the bank transfer choice offered) only when all three parts are set. */
export function bankDetailsComplete(settings: PaymentSettings): boolean {
  return Boolean(settings.bankName && settings.bankAccountName && settings.bankAccountNumber);
}

/**
 * Minutes an order placed with `method` holds its delivery place and stock
 * before it expires; null: never (a cash order that needs no confirming call,
 * or a cash order once it is confirmed). `ORDER_PAYMENT_WINDOW_MINUTES`, when
 * set (development and tests), replaces the settings for every method.
 */
export function paymentWindowMinutes(
  method: OrderPaymentMethod,
  settings: PaymentSettings,
  { needsConfirmation }: { needsConfirmation: boolean },
): number | null {
  const fixed = orderPaymentWindowMinutes();
  if (method === 'cash_on_delivery') {
    if (!needsConfirmation) return null;
    return fixed ?? settings.codConfirmWindowMinutes;
  }
  if (fixed !== null) return fixed;
  return method === 'chapa' ? settings.chapaWindowMinutes : settings.bankWindowMinutes;
}
