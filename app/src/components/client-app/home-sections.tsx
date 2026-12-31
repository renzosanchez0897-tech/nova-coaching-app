import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  cadenceLabel,
  homeDateLabel,
  monthDayLabel,
  weekdayOf,
  weightIn,
  type MonthCheckIns,
  type TodoItem,
} from '@/lib/client-home';
import type { HomeData } from '@/lib/client-home-data';
import { dayOffset } from '@/lib/clients/schedule';
import { addDays, weekStartOf } from '@/lib/dates';
import { daysBetween } from '@/lib/today';
import { ArcGauge } from './arc-gauge';
import { Icon, type IconName } from './icons';
import { CountUp } from './motion';
import { useT } from '#language';

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)]';

type Tone = 'brand' | 'violet' | 'amber';

function Tile({ icon, tone = 'brand' }: { icon: IconName; tone?: Tone }) {
  return (
    <span className={`client-tile-${tone} flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl`}>
      <Icon name={icon} size={24} />
    </span>
  );
}

const KIND_ICON: Record<TodoItem['kind'], IconName> = { meal: 'utensils', workout: 'dumbbell', dailyLog: 'trend', checkin: 'calendar' };

export function HomeHeroDate({ date }: { date: string }) {
  const t = useT();
  return <>{t(homeDateLabel(date))}</>;
}

// NEXT UP: the one thing to do next today (the next meal, workout or the daily log), and the check-in when it is due.
// When everything is done, one line says so.
export function NextUpCard({ data }: { data: HomeData }) {
  const t = useT();
  const next = data.todos.find((todo) => !todo.done && todo.kind !== 'checkin') ?? null;
  const checkinDue = data.schedule !== null && data.next !== null && data.next.dueNow && !data.submittedThisCycle;
  return (
    <section className="client-card relative z-10 !-mt-28 p-5" aria-labelledby="next-up-title">
      <h2 id="next-up-title" className="client-label">
        {t('Next up')}
      </h2>
      {next === null && !checkinDue ? (
        <p className="mt-4 flex items-center gap-3 text-lg font-semibold text-[var(--ink)]">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--good)] text-white">
            <Icon name="check" size={18} />
          </span>
          {t("You're all set for today")}
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-[var(--card-line)]">
          {next ? (
            <li>
              <Link href={next.href} className={`flex min-h-20 items-center gap-4 rounded-2xl py-3 ${focus}`}>
                <Tile icon={KIND_ICON[next.kind]} tone="violet" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[19px] font-bold text-[var(--ink)]">{t(next.label)}</span>
                  <span className="block truncate text-sm text-[var(--ink-3)]">{t(next.detail)}</span>
                </span>
                <span className="bg-primary flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-white shadow-md">
                  <Icon name="arrowRight" size={22} />
                </span>
              </Link>
            </li>
          ) : null}
          {checkinDue && data.schedule && data.next ? (
            <li>
              <Link href={`/app/checkin?date=${data.date}`} className={`flex min-h-20 items-center gap-4 rounded-2xl py-3 ${focus}`}>
                <Tile icon="calendar" tone="amber" />
                <span className="flex-1 text-[19px] font-bold leading-snug text-[var(--ink)]">
                  {t('{0} Check-In {1} {2}', t(cadenceLabel(data.schedule.everyWeeks)), data.next.daysLeft < 0 ? t('was due') : t('due'), t(weekdayOf(data.next.dueOn)))}
                </span>
                <Icon name="chevronRight" size={20} className="text-[var(--ink-3)]" />
              </Link>
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}

// YOUR WEEK: how much of the week's plan is done, today's meals eaten, and when the next check-in is.
export function YourWeekCard({ data }: { data: HomeData }) {
  const t = useT();
  const meals = data.todos.filter((todo) => todo.kind === 'meal');
  const eaten = meals.filter((meal) => meal.done).length;
  return (
    <section className="client-card p-5" aria-labelledby="your-week-title">
      <h2 id="your-week-title" className="client-label">
        {t('Your week')}
      </h2>
      <div className="mt-4 grid grid-cols-3 gap-1">
        <ArcGauge
          percent={data.week.consistency ?? 0}
          value={data.week.consistency === null ? '–' : <CountUp value={data.week.consistency} suffix="%" />}
          label={t('Consistency')}
        />
        <ArcGauge
          percent={meals.length === 0 ? 0 : (eaten / meals.length) * 100}
          value={meals.length === 0 ? '–' : <span className="text-base">{eaten}/{meals.length}</span>}
          label={t('Meals Eaten')}
        />
        <ArcGauge
          percent={data.next?.ringPercent ?? 0}
          value={data.next ? <span className="text-base">{t(monthDayLabel(data.next.dueOn))}</span> : '–'}
          label={t('Next Check-In')}
        />
      </div>
    </section>
  );
}

function ListRow({ href, icon, tone, title, subtitle, badge }: { href: string; icon: IconName; tone?: Tone; title: string; subtitle: string; badge?: ReactNode }) {
  return (
    <li>
      <Link href={href} className={`flex min-h-[4.5rem] items-center gap-4 px-5 py-3 hover:bg-[var(--brand-tint)] ${focus}`}>
        <Tile icon={icon} tone={tone} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-[17px] font-semibold text-[var(--ink)]">
            {title}
            {badge}
          </span>
          <span className="block text-sm text-[var(--ink-3)]">{subtitle}</span>
        </span>
        <Icon name="chevronRight" size={18} className="text-[var(--ink-3)]" />
      </Link>
    </li>
  );
}

// TODAY: the places the client goes most, one row each.
export function TodayListCard({ data }: { data: HomeData }) {
  const t = useT();
  const checkinDue = data.next !== null && data.next.dueNow && !data.submittedThisCycle;
  return (
    <section aria-labelledby="today-title" className="space-y-3">
      <h2 id="today-title" className="client-label px-1">
        {t('Today')}
      </h2>
      <ul className="client-card divide-y divide-[var(--card-line)] overflow-hidden">
        {data.schedule ? (
          <ListRow
            href={`/app/checkin?date=${data.date}`}
            icon="clipboard"
            title={t('{0} Check-In', t(cadenceLabel(data.schedule.everyWeeks)))}
            subtitle={t('Two minutes, due this cycle · {0}s', t(weekdayOf(addDays(weekStartOf(data.date), dayOffset(data.schedule.day)))))}
            badge={
              checkinDue ? (
                <span className="rounded-full bg-[var(--brand-tint)] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[var(--brand-text)]">{t('Due')}</span>
              ) : null
            }
          />
        ) : (
          <ListRow href={`/app/checkin?date=${data.date}`} icon="clipboard" title={t('Check-In')} subtitle={t('Your report for your coach')} />
        )}
        <ListRow href="/app/plans" icon="plans" tone="violet" title={t('Plans')} subtitle={t('Your assigned plans')} />
        <ListRow href={`/app/daily-log?date=${data.date}`} icon="trend" tone="amber" title={t('Daily Log')} subtitle={t("Log today's metrics")} />
        <ListRow href={`/app/diet?date=${data.date}`} icon="utensils" tone="violet" title={t('Meal plan')} subtitle={t('Meals and macros from your coach')} />
        <ListRow href="/app/labs" icon="folder" tone="amber" title={t('Resources')} subtitle={t('Labs, documents and files')} />
      </ul>
    </section>
  );
}

const DOT_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
const DOT_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

// PROGRESS: the latest weight, the last check-in and the check-in streak.
export function ProgressCards({ data }: { data: HomeData }) {
  const t = useT();
  const weight = weightIn(data.weight.latestKg, data.unit);
  const daysAgo = data.lastCheckIn ? daysBetween(data.lastCheckIn, data.date) : null;
  const lastWeekday = data.lastCheckIn && weekStartOf(data.lastCheckIn) === weekStartOf(data.date) ? (new Date(`${data.lastCheckIn}T00:00:00Z`).getUTCDay() + 6) % 7 : -1;
  const streak = data.streakWeeks;
  return (
    <section aria-labelledby="progress-title" className="space-y-3">
      <h2 id="progress-title" className="client-label px-1">
        {t('Progress')}
      </h2>
      <div className="client-card flex items-center gap-4 p-5">
        <Tile icon="scale" />
        <div className="min-w-0 flex-1">
          <p className="client-label !text-[var(--ink-3)]">{t('Weight')}</p>
          <p className="text-3xl font-bold text-[var(--ink)]">
            {weight === null ? '–' : weight.toLocaleString(t.locale, { maximumFractionDigits: 1 })}
            {weight === null ? null : <span className="ml-1 text-base font-semibold text-[var(--ink-3)]">{data.unit}</span>}
          </p>
          <p className="text-sm text-[var(--ink-3)]">{data.weight.latestOn ? t('Latest weight · {0}', t(monthDayLabel(data.weight.latestOn))) : t('Log your weight in the Daily Log')}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="client-card p-4">
          <p className="client-label !text-[var(--ink-3)]">{t('Last Check-In')}</p>
          <p className="mt-1 text-xl font-bold text-[var(--ink)]">
            {daysAgo === null ? t('None yet') : daysAgo === 0 ? t('Today') : t('{0} {1} ago', daysAgo, daysAgo === 1 ? t('day') : t('days'))}
          </p>
          <p className="text-sm text-[var(--ink-3)]">{data.lastCheckIn ? t(monthDayLabel(data.lastCheckIn)) : t('Your first one is coming')}</p>
          <ol className="mt-3 flex justify-between" aria-label={t('Check-in day this week')}>
            {DOT_DAYS.map((day, index) => {
              const isCheckinDay = data.schedule?.day === day;
              const sent = index === lastWeekday;
              return (
                <li
                  key={day}
                  className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                    sent ? 'bg-[var(--good)] text-white' : isCheckinDay ? 'text-[var(--brand-text)] ring-2 ring-[var(--brand)]' : 'text-[var(--ink-3)]'
                  }`}
                >
                  <span aria-hidden="true">{t(DOT_NAMES[index]).charAt(0)}</span>
                  <span className="sr-only">
                    {t(DOT_NAMES[index])}
                    {isCheckinDay ? t(', check-in day') : ''}
                    {sent ? t(', check-in sent') : ''}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
        <div className="client-card p-4">
          <p className="client-label !text-[var(--ink-3)]">{t('Streak')}</p>
          <p className="mt-1 text-xl font-bold text-[var(--ink)]">
            <CountUp value={streak} /> {streak === 1 ? t('week') : t('weeks')}
          </p>
          <p className="text-sm text-[var(--ink-3)]">{t('In a row, with a check-in')}</p>
          <div className="mt-3 flex h-8 items-end gap-1.5" aria-hidden="true">
            {[0.35, 0.55, 0.75, 1].map((height, index) => (
              <span
                key={height}
                className={`w-full rounded-t-[4px] ${index < Math.min(4, streak) ? 'bg-[var(--brand)]' : 'bg-[var(--track)]'}`}
                style={{ height: `${height * 100}%` }}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function StatTile({ label, icon, value, sub, children }: { label: string; icon: IconName; value: ReactNode; sub: string; children?: ReactNode }) {
  return (
    <div className="client-card flex flex-col p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-sm font-semibold text-[var(--ink-2)]">{label}</p>
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)]">
          <Icon name={icon} size={16} />
        </span>
      </div>
      <p className="mt-2 text-2xl font-bold text-[var(--ink)]">{value}</p>
      <p className="text-[13px] text-[var(--ink-3)]">{sub}</p>
      {children}
    </div>
  );
}

function MonthBars({ month }: { month: MonthCheckIns }) {
  if (month.due.length === 0) return null;
  return (
    <div className="mt-3 flex gap-1" aria-hidden="true">
      {month.due.map((slot) => (
        <span key={slot.date} className={`h-1.5 flex-1 rounded-full ${slot.done ? 'bg-[var(--brand)]' : 'bg-[var(--track)]'}`} />
      ))}
    </div>
  );
}

// YOUR STATS: four tiles. The coach will choose them per client in a later phase; these are the script's defaults.
export function StatsGrid({ data }: { data: HomeData }) {
  const t = useT();
  const weight = weightIn(data.weight.latestKg, data.unit);
  const first = weightIn(data.weight.firstCheckInKg, data.unit);
  const change = data.weight.checkInsWithWeight >= 2 && weight !== null && first !== null ? Math.round((weight - first) * 10) / 10 : null;
  const daysAgo = data.lastCheckIn ? daysBetween(data.lastCheckIn, data.date) : null;
  return (
    <section aria-labelledby="stats-title" className="space-y-3">
      <div className="flex items-baseline justify-between px-1">
        <h2 id="stats-title" className="client-label">
          {t('Your stats')}
        </h2>
        <p className="text-xs text-[var(--ink-3)]">{t('Set by your coach')}</p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <StatTile
          label={t('Weight')}
          icon="scale"
          value={weight === null ? '–' : `${weight.toLocaleString(t.locale, { maximumFractionDigits: 1 })} ${data.unit}`}
          sub={data.weight.latestOn ? t(monthDayLabel(data.weight.latestOn)) : t('No weight yet')}
        />
        <StatTile
          label={t('Last check-in')}
          icon="calendar"
          value={daysAgo === null ? '–' : daysAgo === 0 ? t('Today') : t('{0}d ago', daysAgo)}
          sub={data.lastCheckIn ? t(monthDayLabel(data.lastCheckIn)) : t('None yet')}
        />
        <StatTile
          label={t('Change')}
          icon="trend"
          value={
            change === null ? (
              '-'
            ) : (
              <span className="flex items-center gap-1">
                <span aria-hidden="true">{change < 0 ? '↓' : change > 0 ? '↑' : '→'}</span>
                {`${change > 0 ? '+' : ''}${change.toLocaleString(t.locale, { maximumFractionDigits: 1 })} ${data.unit}`}
              </span>
            )
          }
          sub={change === null ? t('After your second check-in') : t('Since your first check-in')}
        />
        <StatTile
          label={t('Check-ins')}
          icon="clipboard"
          value={data.month ? t('{0} this month', data.month.sent) : '–'}
          sub={
            data.month && data.month.remaining > 0 && data.month.nextDue
              ? t('{0} more due {1}', data.month.remaining, t(weekdayOf(data.month.nextDue)))
              : data.month
                ? t('All done this month')
                : t('No schedule set yet')
          }
        >
          {data.month ? <MonthBars month={data.month} /> : null}
        </StatTile>
      </div>
    </section>
  );
}

export function DisclaimerCard() {
  const t = useT();
  return (
    <aside className="flex gap-3 rounded-[20px] border border-[color-mix(in_srgb,#d97706_30%,var(--card-line))] bg-[color-mix(in_srgb,#f59e0b_10%,var(--card))] p-4 text-sm text-[var(--ink-2)]">
      <Icon name="alert" size={20} className="mt-0.5 shrink-0 text-[var(--warn-text)]" />
      <p>
        <strong className="text-[var(--ink)]">{t('Not medical advice.')}</strong> {t('This app is an educational wellness tool. Talk to your doctor before changing your diet, training or medicines. ')}
        <Link href="/app/privacy" className={`font-semibold text-[var(--brand-text)] underline underline-offset-2 ${focus}`}>
          {t('Full medical disclaimer')}
        </Link>
      </p>
    </aside>
  );
}
