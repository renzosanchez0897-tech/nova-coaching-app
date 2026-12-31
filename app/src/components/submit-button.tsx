'use client';

import { useFormStatus } from 'react-dom';
import { buttonClass, secondaryButtonClass } from './styles';
import { useT } from '#language';

// Disables itself while its form is submitting. In a form with two buttons, name and value say which one was pressed, and
// only that one shows its pending label.
export function SubmitButton({
  label,
  pendingLabel = 'Saving...',
  variant = 'primary',
  name,
  value,
}: {
  label: string;
  pendingLabel?: string;
  variant?: 'primary' | 'secondary';
  name?: string;
  value?: string;
}) {
  const t = useT();
  const { pending, data } = useFormStatus();
  const pressed = pending && (!name || data?.get(name) === value);
  return (
    <button type="submit" name={name} value={value} disabled={pending} className={variant === 'primary' ? buttonClass : secondaryButtonClass}>
      {pressed ? t(pendingLabel) : label}
    </button>
  );
}
