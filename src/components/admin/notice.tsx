import type { ReactNode } from 'react';
import { AlertIcon, CheckIcon } from '@/components/ui/icons';

/**
 * The answer to an admin form, at the top of the page or the form: a done
 * message (role="status") or a problem (role="alert"), with an icon so it
 * doesn't rely on color alone.
 */
export function Notice({ tone, children }: { tone: 'done' | 'problem'; children: ReactNode }) {
  const problem = tone === 'problem';
  return (
    <p
      role={problem ? 'alert' : 'status'}
      className={`flex items-start gap-2 rounded-card border-2 bg-surface p-3 font-semibold ${problem ? 'border-error' : 'border-primary'}`}
    >
      {problem ? (
        <AlertIcon className="mt-0.5 size-5 shrink-0 text-error" />
      ) : (
        <CheckIcon className="mt-0.5 size-5 shrink-0 text-primary" />
      )}
      <span>{children}</span>
    </p>
  );
}
