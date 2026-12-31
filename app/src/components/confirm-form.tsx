'use client';

import type { ReactNode } from 'react';
import { useT } from '#language';

// A form that asks the person to confirm before the server action runs.
export function ConfirmForm({
  action,
  message,
  className,
  children,
}: {
  action: (formData: FormData) => Promise<void>;
  message: string;
  className?: string;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <form
      action={action}
      className={className}
      onSubmit={(event) => {
        if (!window.confirm(t(message))) event.preventDefault();
      }}
    >
      {children}
    </form>
  );
}
