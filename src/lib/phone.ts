// Ethiopian mobile numbers (Ethio Telecom 09…, Safaricom 07…). Stored in
// international form, +2519XXXXXXXX. No imports: the browser (checkout form)
// and the database schema use this file too.

/** A stored phone number (also a database CHECK). */
export const ETHIOPIAN_MOBILE_PATTERN = '^\\+251[79][0-9]{8}$';

/**
 * What a customer typed -> "+2519XXXXXXXX" / "+2517XXXXXXXX", or null if it is
 * not an Ethiopian mobile number. Accepts the usual ways of writing one:
 * "0911 23 45 67", "911234567", "+251 911 234 567", "251-911-234-567",
 * "00251911234567" and "+251 0911 234 567".
 */
export function normalizeEthiopianMobile(input: string): string | null {
  const compact = input.replace(/[\s\-().]/g, '');
  const match = /^(?:\+251|00251|251)?0?([79]\d{8})$/.exec(compact);
  return match ? `+251${match[1]}` : null;
}

/** "+251911234567" -> "0911 234 567", the way numbers are written in Ethiopia. */
export function formatEthiopianMobile(phone: string): string {
  const local = `0${phone.slice(4)}`;
  return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
}

/** "+251911234567" -> "09•• ••• 567": enough to recognize, not enough to call. */
export function maskEthiopianMobile(phone: string): string {
  const local = `0${phone.slice(4)}`;
  return `${local.slice(0, 2)}•• ••• ${local.slice(7)}`;
}
