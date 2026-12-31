import type { ReactNode } from 'react';
import { cardSurface, monoLabel } from './classes';
import { useT } from '#language';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`${cardSurface} p-5 ${className}`}>{children}</section>;
}

// The mono label, the big number, and a small trend line under it.
export function StatCard({ label, value, trend }: { label: string; value: ReactNode; trend?: ReactNode }) {
  const t = useT();
  return (
    <div className={`${cardSurface} space-y-2 p-5`}>
      <p className={monoLabel}>{label}</p>
      <p className="text-[42px] font-semibold leading-none text-ink">{typeof value === 'string' ? t(value) : value}</p>
      {trend ? <div className="text-sm text-muted">{typeof trend === 'string' ? t(trend) : trend}</div> : null}
    </div>
  );
}
