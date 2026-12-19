import type { ZoneOption } from '@/server/admin/delivery';

/**
 * The areas a delivery time serves, as checkboxes named zoneIds. `zonesShown`
 * tells the action the list was on the form (so "none ticked" is kept after a
 * refused save, not mistaken for "not asked").
 */
export function ZoneCheckboxes({
  id,
  zones,
  checked,
  legend,
  hint,
  hiddenName,
  error,
}: {
  id: string;
  zones: ZoneOption[];
  checked: number[];
  legend: string;
  hint: string;
  /** "{name} (hidden)" for an area shoppers can't choose now. */
  hiddenName: (name: string) => string;
  error?: string;
}) {
  return (
    <fieldset
      className="flex flex-col gap-1"
      aria-describedby={[`${id}-hint`, error ? `${id}-error` : ''].filter(Boolean).join(' ')}
    >
      <legend className="font-semibold">{legend}</legend>
      <input type="hidden" name="zonesShown" value="1" />
      <p id={`${id}-hint`} className="text-sm text-on-surface-variant">
        {hint}
      </p>
      {error && (
        <p id={`${id}-error`} className="font-semibold text-error">
          {error}
        </p>
      )}
      {zones.map((zone) => (
        <label key={zone.id} className="flex min-h-12 items-center gap-3">
          <input
            type="checkbox"
            name="zoneIds"
            value={zone.id}
            defaultChecked={checked.includes(zone.id)}
            className="size-6 shrink-0 accent-primary"
          />
          <span className="wrap-anywhere">{zone.isActive ? zone.name : hiddenName(zone.name)}</span>
        </label>
      ))}
    </fieldset>
  );
}
