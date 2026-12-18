'use client';

import { use, useEffect, useId, useRef } from 'react';
import { AlertIcon } from '@/components/ui/control-icons/alert';
import { ChevronDownIcon } from '@/components/ui/control-icons/chevron-down';
import { chooseTimeAgain } from './checkout-draft';
import { SlotErrorContext } from './slot-error';

export type SlotDay = {
  /** The Addis Ababa date (YYYY-MM-DD). */
  date: string;
  /** "Today, Tuesday 8 December". */
  label: string;
  /** `time`: "Morning 3:00–5:00 (9–11 AM)"; `note`: "Only 2 places left". */
  slots: { id: number; time: string; note?: string }[];
};

/** Days shown at once; the others open under "More days". */
const DAYS_SHOWN = 3;

/**
 * The delivery-time choice: radio buttons named slotId inside the checkout
 * form, grouped by day. The words come from the server; here the picker only
 * shows the form's "choose a time" error, marks the group with it (the form
 * then moves the focus to the first time) and clears it once a time is chosen.
 * The times arrive after the form is made: the time chosen before the page was
 * made again is chosen again here (checkout-draft.ts).
 */
export function SlotPicker({
  days,
  labelledBy,
  moreDays,
  chosen,
}: {
  days: SlotDay[];
  labelledBy: string;
  moreDays: string;
  /** Ticked from the start (the shopping helper's choice); only times on offer exist. */
  chosen?: number;
}) {
  const error = use(SlotErrorContext);
  const ids = useId();
  const errorId = `${ids}-error`;
  const invalid = error.message ? true : undefined;
  const group = useRef<HTMLFieldSetElement>(null);

  useEffect(() => {
    const form = group.current?.form;
    if (form) chooseTimeAgain(form);
  }, []);

  // Each time is read with its day ("Tomorrow, Wednesday 9 December, Morning
  // 3:00–5:00") and its note, so a screen reader that lands on one, or moves
  // to the next day's first time, still knows which day it is.
  const day = ({ date, label, slots }: SlotDay) => (
    <div key={date}>
      <h3 id={`${ids}-day-${date}`} className="mb-2 font-semibold text-on-surface">
        {label}
      </h3>
      <ul className="flex flex-col gap-2">
        {slots.map((slot) => (
          <li key={slot.id}>
            <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md border-2 border-outline-variant bg-surface px-3 py-2 hover:border-primary has-checked:border-primary">
              <input
                type="radio"
                name="slotId"
                value={slot.id}
                required
                defaultChecked={slot.id === chosen}
                onChange={error.clear}
                aria-labelledby={`${ids}-day-${date} ${ids}-time-${slot.id}`}
                aria-describedby={slot.note ? `${ids}-note-${slot.id}` : undefined}
                className="size-5 shrink-0 accent-primary"
              />
              <span className="flex min-w-0 flex-col">
                <span id={`${ids}-time-${slot.id}`}>{slot.time}</span>
                {slot.note && (
                  <span id={`${ids}-note-${slot.id}`} className="text-sm font-semibold text-on-surface">
                    {slot.note}
                  </span>
                )}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <fieldset
      ref={group}
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-required="true"
      aria-invalid={invalid}
      aria-describedby={invalid && errorId}
      className="flex min-w-0 flex-col gap-4"
    >
      {error.message && (
        <p id={errorId} className="flex items-start gap-1.5 text-sm font-semibold text-error">
          <AlertIcon className="mt-0.5 size-4 shrink-0" />
          {error.message}
        </p>
      )}
      {days.slice(0, DAYS_SHOWN).map(day)}
      {days.length > DAYS_SHOWN && (
        <details className="group" open={days.slice(DAYS_SHOWN).some((day) => day.slots.some((slot) => slot.id === chosen)) || undefined}>
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-1.5 font-semibold text-primary underline underline-offset-4 hover:text-primary-container [&::-webkit-details-marker]:hidden">
            <ChevronDownIcon className="size-4 shrink-0 transition-transform group-open:rotate-180" />
            {moreDays}
          </summary>
          <div className="mt-2 flex flex-col gap-4">{days.slice(DAYS_SHOWN).map(day)}</div>
        </details>
      )}
    </fieldset>
  );
}
