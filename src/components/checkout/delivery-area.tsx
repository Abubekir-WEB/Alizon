import { type Locale, useTranslations } from 'next-intl';
import { chooseDeliveryZoneAction } from '@/actions/delivery';
import type { AreaAnswer } from '@/actions/delivery-answer';
import { AlertIcon, CheckIcon, ChevronDownIcon } from '@/components/ui/icons';
import { inputField, textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { formatEtbInText } from '@/lib/money';
import type { DeliveryZone } from '@/server/delivery';
import { AreaOption, FindButton } from './area-buttons';

type Props = {
  /** The areas served, in display order. */
  zones: DeliveryZone[];
  /** The shopper's area (from its cookie), or null until one is chosen. */
  chosen: DeliveryZone | null;
  /** The answer to the last "Find" or area button, from the page's address. */
  answer: AreaAnswer | null;
  locale: Locale;
};

/**
 * The delivery area on the checkout page (data-tour="delivery-zone"): the
 * fee, minimum order and delivery times depend on it. The shopper finds it by
 * typing a neighborhood or picks it from the list; once chosen it folds away
 * behind "Change area". Plain forms: they work without JavaScript, and the
 * page opens again with the answer (src/actions/delivery.ts).
 */
export function DeliveryArea({ zones, chosen, answer, locale }: Props) {
  const t = useTranslations('Delivery');
  const chooser = <AreaChooser zones={zones} chosenId={chosen?.id} answer={answer} locale={locale} />;
  return (
    <section
      id="delivery-area"
      data-tour="delivery-zone"
      aria-labelledby="delivery-area-title"
      className="rounded-md border border-outline-variant bg-surface p-3"
    >
      <h2 id="delivery-area-title" className="mb-1 text-xl font-semibold text-primary-container">
        {t('areaTitle')}
      </h2>
      {zones.length === 0 ? (
        <p role="alert" className="flex items-start gap-2">
          <AlertIcon className="mt-0.5 size-5 shrink-0 text-error" />
          {t('noAreas')}
        </p>
      ) : chosen ? (
        <>
          <p>{t.rich('yourArea', { area: chosen.name, strong: (chunks) => <strong>{chunks}</strong> })}</p>
          <p className="text-sm text-on-surface-variant">{chosen.neighborhoods}</p>
          <p className="text-sm">
            <FeeText zone={chosen} />
          </p>
          <details className="group mt-1" open={answer !== null || undefined}>
            <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1.5 font-semibold text-primary underline underline-offset-4 hover:text-primary-container [&::-webkit-details-marker]:hidden">
              <ChevronDownIcon className="size-4 shrink-0 transition-transform group-open:rotate-180" />
              {t('changeArea')}
            </summary>
            <div className="mt-2">{chooser}</div>
          </details>
        </>
      ) : (
        <>
          <p className="mb-3">{t('areaIntro')}</p>
          {chooser}
        </>
      )}
    </section>
  );
}

function FeeText({ zone }: { zone: DeliveryZone }) {
  const t = useTranslations('Delivery');
  return zone.minimumOrderSantim > 0
    ? t('feeAndMinimum', { fee: formatEtbInText(zone.feeSantim), minimum: formatEtbInText(zone.minimumOrderSantim) })
    : t('fee', { fee: formatEtbInText(zone.feeSantim) });
}

function AreaChooser({
  zones,
  chosenId,
  answer,
  locale,
}: {
  zones: DeliveryZone[];
  chosenId: number | undefined;
  answer: AreaAnswer | null;
  locale: Locale;
}) {
  const t = useTranslations('Delivery');
  // A neighborhood in several areas: only those, with a way back to all of them.
  const several = answer?.status === 'several' ? zones.filter((zone) => answer.zoneIds.includes(zone.id)) : [];
  const listed = several.length > 0 ? several : zones;
  let problem: string | null = null;
  if (answer?.status === 'not_found') problem = t('areaAnswer.notFound');
  else if (answer?.status === 'unavailable') problem = t('areaAnswer.unavailable');
  else if (answer?.status === 'invalid') problem = t('areaAnswer.invalid');
  else if (answer?.status === 'failed') problem = t('areaAnswer.failed');
  else if (answer?.status === 'gone') problem = t('areaAnswer.gone');

  return (
    <div className="flex flex-col gap-4">
      {problem && (
        <p role="alert" className="flex items-start gap-2 rounded-md border-2 border-error bg-surface p-3">
          <AlertIcon className="mt-0.5 size-5 shrink-0 text-error" />
          {problem}
        </p>
      )}
      <form action={chooseDeliveryZoneAction} className="flex flex-col gap-1">
        <input type="hidden" name="locale" value={locale} />
        <label htmlFor="area-neighborhood" className="font-semibold text-on-surface">
          {t('findLabel')}
        </label>
        <p id="area-neighborhood-hint" className="text-sm text-on-surface-variant">
          {t('findHint')}
        </p>
        {/* The button goes under the field when both don't fit (longer words in om). */}
        <div className="flex flex-wrap gap-2">
          <input
            id="area-neighborhood"
            name="neighborhood"
            type="text"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={100}
            aria-describedby="area-neighborhood-hint"
            className={`${inputField} min-w-0 flex-[1_1_10rem]`}
          />
          <FindButton label={t('find')} pendingLabel={t('choosing')} />
        </div>
      </form>
      <form action={chooseDeliveryZoneAction}>
        <input type="hidden" name="locale" value={locale} />
        <p role={several.length > 0 ? 'alert' : undefined} className="mb-2 font-semibold text-on-surface">
          {several.length > 0 ? t('areaAnswer.several') : t('listTitle')}
        </p>
        <ul className="flex flex-col gap-2">
          {listed.map((zone) => (
            <li key={zone.id}>
              <AreaOption zoneId={zone.id} current={zone.id === chosenId} choosing={t('choosing')}>
                <span className="flex w-full items-start justify-between gap-2">
                  <span className="font-semibold text-on-surface">{zone.name}</span>
                  {zone.id === chosenId && (
                    <span className="flex shrink-0 items-center gap-1 text-sm text-primary">
                      <CheckIcon className="size-4 shrink-0" />
                      {t('chosen')}
                    </span>
                  )}
                </span>
                <span className="text-sm text-on-surface-variant">{zone.neighborhoods}</span>
                <span className="text-sm text-on-surface">
                  <FeeText zone={zone} />
                </span>
              </AreaOption>
            </li>
          ))}
        </ul>
        {several.length > 0 && (
          <Link href="/checkout" className={textLink}>
            {t('showAll')}
          </Link>
        )}
      </form>
    </div>
  );
}
