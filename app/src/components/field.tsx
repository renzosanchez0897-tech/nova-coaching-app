import type { ReactNode } from 'react';
import { useT } from '#language';

// A labelled form control with its hint and error. Works in server and client components.
export function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-neutral-800">
        {label}
      </label>
      {children}
      {hint ? <p className="text-sm text-neutral-600">{t(hint)}</p> : null}
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {t(error)}
        </p>
      ) : null}
    </div>
  );
}
