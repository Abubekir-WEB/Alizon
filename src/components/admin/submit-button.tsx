'use client';

import type { MouseEvent, ReactNode } from 'react';
import { useFormStatus } from 'react-dom';

/**
 * An admin form's submit button. The form posts with or without JavaScript;
 * with it, the button says the form is on its way and ignores a second tap.
 */
export function SubmitButton({
  className,
  sending,
  name,
  value,
  children,
}: {
  className: string;
  /** "Sending…", shown while the answer is on its way. */
  sending: string;
  name?: string;
  value?: string;
  children: ReactNode;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name={name}
      value={value}
      className={className}
      aria-disabled={pending || undefined}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (pending) event.preventDefault();
      }}
    >
      {pending ? sending : children}
    </button>
  );
}
