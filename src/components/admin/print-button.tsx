'use client';

import { outlineButton } from '@/components/ui/styles';

/**
 * Opens the browser's print dialog. Only shown once JavaScript runs (the
 * `hidden` attribute is removed then); without it the browser's own Print
 * menu does the same.
 */
export function PrintButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      className={`${outlineButton} print:hidden`}
      ref={(button) => {
        if (button) button.hidden = false;
      }}
      hidden
      onClick={() => window.print()}
    >
      {label}
    </button>
  );
}
