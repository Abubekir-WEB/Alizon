'use client';

import { useEffect, useState } from 'react';
import { type CalendarWords, calendarLines } from '@/lib/banners';

/**
 * Under a banner's date field: the typed moment in the Gregorian and the
 * Ethiopian calendar (and clock), updated as staff type. Without JavaScript the
 * server-rendered lines for the saved value stay. Announced politely, so a
 * screen reader hears the Ethiopian date after a change.
 */
export function CalendarLines({
  inputId,
  locale,
  words,
  initial,
}: {
  inputId: string;
  locale: string;
  words: CalendarWords;
  initial: { gregorian: string; ethiopian: string } | null;
}) {
  const [lines, setLines] = useState(initial);
  useEffect(() => {
    const input = document.getElementById(inputId);
    if (!(input instanceof HTMLInputElement)) return;
    const update = () => setLines(calendarLines(input.value, locale, words));
    input.addEventListener('input', update);
    return () => input.removeEventListener('input', update);
  }, [inputId, locale, words]);
  if (!lines) return null;
  return (
    <p id={`${inputId}-calendars`} aria-live="polite" className="flex flex-col text-sm text-on-surface-variant">
      <span>{lines.gregorian}</span>
      <span>{lines.ethiopian}</span>
    </p>
  );
}
