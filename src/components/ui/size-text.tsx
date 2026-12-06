import { useTranslations } from 'next-intl';
import { sizeLabel, type SizeUnit } from '@/lib/units';

/** Pack size in the shopper's language, e.g. "1 kg", "500 ግራም", "12 pieces". */
export function SizeText({ value, unit }: { value: number; unit: SizeUnit }) {
  const t = useTranslations('Size');
  const { key, amount } = sizeLabel(value, unit);
  return <>{t(key, { amount })}</>;
}
