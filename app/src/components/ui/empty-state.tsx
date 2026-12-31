import type { ReactNode } from 'react';

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="space-y-3 rounded-[var(--radius-card)] border border-dashed border-line bg-surface p-8 text-center">
      <p className="text-base font-semibold text-ink">{title}</p>
      <p className="mx-auto max-w-md text-sm text-muted">{body}</p>
      {action ? <div className="flex justify-center">{action}</div> : null}
    </div>
  );
}
