'use client';

import type { MouseEvent, ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { SearchIcon } from '@/components/ui/control-icons/search';
import { outlineButton } from '@/components/ui/styles';

// The submit buttons of the delivery-area forms (src/components/checkout/delivery-area.tsx).
// The forms post to chooseDeliveryZoneAction with or without JavaScript; with
// it, these say that the choice is on its way and ignore a second tap.

function ignoreWhilePending(pending: boolean) {
  return (event: MouseEvent<HTMLButtonElement>) => {
    if (pending) event.preventDefault();
  };
}

/** One area in the list: the whole card is the button. */
export function AreaOption({
  zoneId,
  current,
  choosing,
  children,
}: {
  zoneId: number;
  /** The shopper's area now. */
  current: boolean;
  /** "Choosing…", shown on the tapped area while the answer is on its way. */
  choosing: string;
  children: ReactNode;
}) {
  const { pending, data } = useFormStatus();
  const tapped = pending && data?.get('zoneId') === String(zoneId);
  return (
    <button
      type="submit"
      name="zoneId"
      value={zoneId}
      onClick={ignoreWhilePending(pending)}
      aria-disabled={pending || undefined}
      aria-current={current || undefined}
      className="flex min-h-12 w-full flex-col items-start gap-0.5 rounded-md border-2 border-outline-variant bg-surface p-3 text-left hover:border-primary active:border-primary-container aria-disabled:cursor-wait aria-[current=true]:border-primary"
    >
      {children}
      {tapped && (
        <span role="status" className="text-sm font-semibold text-primary">
          {choosing}
        </span>
      )}
    </button>
  );
}

/** "Find" next to the neighborhood field. */
export function FindButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      onClick={ignoreWhilePending(pending)}
      aria-disabled={pending || undefined}
      className={outlineButton}
    >
      <SearchIcon className="size-5 shrink-0" />
      {pending ? pendingLabel : label}
    </button>
  );
}
