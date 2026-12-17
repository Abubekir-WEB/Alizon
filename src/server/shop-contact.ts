import 'server-only';
import { getDb } from '@/db/client';
import { shopSettings } from '@/db/schema';

export type StoreContact = { phone: string | null; telegram: string | null };

/** "Contact the store": the shop's phone (+251…) and Telegram username, when the owner set them. */
export async function getStoreContact(): Promise<StoreContact> {
  const [shop] = await getDb()
    .select({ phone: shopSettings.contactPhone, telegram: shopSettings.contactTelegram })
    .from(shopSettings)
    .limit(1);
  return { phone: shop?.phone || null, telegram: shop?.telegram || null };
}
