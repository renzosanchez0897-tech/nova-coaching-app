import Link from 'next/link';
import { useT } from '#language';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

// The segmented control under the Check-Ins title: two pages, one tab.
export function TabSwitch({ active, date }: { active: 'checkin' | 'daily'; date: string }) {
  const t = useT();
  const items = [
    { key: 'checkin', label: t('Check-In'), href: `/app/checkin?date=${date}` },
    { key: 'daily', label: t('Daily Log'), href: `/app/daily-log?date=${date}` },
  ] as const;
  return (
    <nav aria-label={t('Check-in views')}>
      <ul className="flex rounded-full bg-white/15 p-1">
        {items.map((item) => {
          const current = item.key === active;
          return (
            <li key={item.key} className="flex-1">
              <Link
                href={item.href}
                aria-current={current ? 'page' : undefined}
                className={`flex min-h-11 items-center justify-center rounded-full px-4 text-[15px] font-semibold transition-colors ${focus} ${
                  current ? 'bg-[#ffffff] text-[var(--brand-strong)] shadow-sm' : 'text-white'
                }`}
              >
                {t(item.label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
