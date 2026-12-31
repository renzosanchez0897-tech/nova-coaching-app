import type { ButtonHTMLAttributes } from 'react';

// A filter chip. Active chips are filled with the accent.
export function Chip({ active = false, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={`min-h-9 rounded-full border px-3 text-sm font-medium transition-colors ${
        active ? 'border-accent bg-accent text-white' : 'border-line bg-surface text-ink hover:bg-canvas'
      } focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${className}`}
      {...rest}
    />
  );
}
