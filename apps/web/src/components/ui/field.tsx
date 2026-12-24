import { useId, type InputHTMLAttributes } from 'react';
import { cn } from '../../lib/cn';

export interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
}

/** A labelled input with its error message wired up for screen readers. */
export function Field({ label, error, hint, className, ...props }: FieldProps) {
  const id = useId();
  const messageId = `${id}-message`;
  const message = error ?? hint;
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={message ? messageId : undefined}
        className={cn(
          'block w-full rounded-md border bg-white px-3 py-2 text-sm shadow-xs dark:bg-slate-900',
          'focus:outline-2 focus:outline-offset-0 focus:outline-brand-500',
          error ? 'border-red-500' : 'border-slate-300 dark:border-slate-700',
        )}
        {...props}
      />
      {message && (
        <p
          id={messageId}
          className={cn('text-sm', error ? 'text-red-600 dark:text-red-400' : 'text-slate-500')}
        >
          {message}
        </p>
      )}
    </div>
  );
}
