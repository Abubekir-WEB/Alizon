import type { InputHTMLAttributes, ReactNode } from 'react';
import { inputField } from '@/components/ui/styles';

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'className' | 'aria-invalid'> & {
  id: string;
  label: string;
  hint?: ReactNode;
  /** The field's problem, translated ('' or undefined: none). */
  error?: string;
};

/** A labelled admin text field with an optional hint and its problem below the label. */
export function Field({ id, label, hint, error, ...input }: FieldProps) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean).join(' ');
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold text-on-surface">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-on-surface-variant">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="font-semibold text-error">
          {error}
        </p>
      )}
      <input
        id={id}
        className={inputField}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...input}
      />
    </div>
  );
}
