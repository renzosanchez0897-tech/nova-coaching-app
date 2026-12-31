import Link from 'next/link';
import { LocalTime } from '@/components/local-time';
import { cardClass, linkClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { loadRoster } from '@/lib/clients/workspace';
import { addDays, localIsoDate } from '@/lib/dates';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { CompetitionForm } from './competition-form';
import { CompetitionGradeForm } from './competition-grade-form';
import { getT } from '@/lib/language/server';

const WINDOW_DAYS = 28;
// Competitions from this many days back, up to today, are listed to grade.
const GRADE_LOOKBACK_DAYS = 60;

type BookedSession = { id: string; client_id: string; title: string; starts_at: string; duration_minutes: number; status: string };
type CardioRow = { id: string; client_id: string; name: string; duration_minutes: number; assigned_on: string };
type WorkoutRow = { id: string; client_id: string; workout_name: string; assigned_on: string };
type CompetitionRow = {
  id: string;
  client_id: string;
  name: string;
  event_date: string;
  location: string | null;
  result: string | null;
  grade: number | null;
};

type DayItem =
  | { kind: 'session'; key: string; clientId: string; title: string; startsAt: string; minutes: number; status: string }
  | { kind: 'cardio'; key: string; clientId: string; title: string; minutes: number }
  | { kind: 'workout'; key: string; clientId: string; title: string }
  | { kind: 'competition'; key: string; clientId: string; title: string; location: string | null; grade: number | null };

// The coach's calendar. Competitions are added here and graded after their date. Booked sessions, cardio and workouts
// show on their days for the next four weeks. Booking happens on a client's Sessions tab.
export default async function CalendarPage() {
  const t = await getT();
  await requireCoach();
  const today = localIsoDate();
  const last = addDays(today, WINDOW_DAYS - 1);
  const gradeFrom = addDays(today, -GRADE_LOOKBACK_DAYS);
  const supabase = await createClient();

  const [roster, sessions, cardio, workouts, competitions] = await Promise.all([
    loadRoster(supabase, today),
    supabase
      .from('coaching_sessions')
      .select('id, client_id, title, starts_at, duration_minutes, status')
      .gte('starts_at', `${today}T00:00:00Z`)
      .lt('starts_at', `${addDays(last, 1)}T00:00:00Z`)
      .order('starts_at'),
    supabase
      .from('cardio_sessions')
      .select('id, client_id, name, duration_minutes, assigned_on')
      .gte('assigned_on', today)
      .lte('assigned_on', last),
    supabase
      .from('assignments')
      .select('id, client_id, workout_name, assigned_on')
      .gte('assigned_on', today)
      .lte('assigned_on', last),
    supabase
      .from('competitions')
      .select('id, client_id, name, event_date, location, result, grade')
      .gte('event_date', gradeFrom)
      .lte('event_date', last)
      .order('event_date'),
  ]);
  for (const result of [sessions, cardio, workouts, competitions]) {
    if (result.error) throw result.error;
  }

  const names = new Map(roster.map((row) => [row.id, row.name]));
  const byDay = new Map<string, DayItem[]>();
  const add = (date: string, item: DayItem) => byDay.set(date, [...(byDay.get(date) ?? []), item]);

  for (const row of (sessions.data ?? []) as BookedSession[]) {
    if (row.status === 'cancelled') continue;
    const date = row.starts_at.slice(0, 10);
    add(date, { kind: 'session', key: row.id, clientId: row.client_id, title: t(row.title), startsAt: row.starts_at, minutes: row.duration_minutes, status: row.status });
  }
  for (const row of (cardio.data ?? []) as CardioRow[]) {
    add(row.assigned_on, { kind: 'cardio', key: row.id, clientId: row.client_id, title: row.name, minutes: row.duration_minutes });
  }
  for (const row of (workouts.data ?? []) as WorkoutRow[]) {
    add(row.assigned_on, { kind: 'workout', key: row.id, clientId: row.client_id, title: row.workout_name });
  }
  const competitionRows = (competitions.data ?? []) as CompetitionRow[];
  for (const row of competitionRows) {
    if (row.event_date < today) continue;
    add(row.event_date, {
      kind: 'competition',
      key: row.id,
      clientId: row.client_id,
      title: row.name,
      location: row.location,
      grade: row.grade,
    });
  }

  // Past competitions, from today back, newest first, each with its grade form.
  const toGrade = competitionRows.filter((row) => row.event_date <= today).sort((a, b) => b.event_date.localeCompare(a.event_date));
  const athletes = roster.map((row) => ({ id: row.id, name: row.name }));
  const days = Array.from({ length: WINDOW_DAYS }, (_, index) => addDays(today, index)).filter((date) => byDay.has(date));

  return (
    <div className="space-y-8">
      <PageHeader
        title={t('Calendar')}
        description={t('Competitions, booked sessions, cardio and workouts from {0} to {1}. Add a competition, then grade it after its date.', today, last)}
      />

      <section className="space-y-3" aria-labelledby="add-competition-title">
        <h2 id="add-competition-title" className={sectionTitleClass}>
          {t('Add a competition')}
        </h2>
        <div className={cardClass}>
          {athletes.length === 0 ? (
            <p className="text-sm text-neutral-700">{t('Add an athlete first, then you can add a competition for them.')}</p>
          ) : (
            <CompetitionForm athletes={athletes} today={today} />
          )}
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="grade-title">
        <h2 id="grade-title" className={sectionTitleClass}>
          {t('Grade competitions')}
        </h2>
        <p className="text-sm text-neutral-700">{t('Competitions from the last {0} days, up to today. Record the result and a grade from 1 to 10.', GRADE_LOOKBACK_DAYS)}</p>
        {toGrade.length === 0 ? (
          <EmptyState title={t('No competitions to grade')} body={t('Competitions from the last 60 days show here once their date has come.')} />
        ) : (
          <ul className="space-y-3">
            {toGrade.map((row) => (
              <li key={row.id} className={`${cardClass} space-y-3`}>
                <div className="space-y-1">
                  <p className="font-medium text-neutral-900">{row.name}</p>
                  <p className="text-sm text-neutral-700">
                    {row.event_date} · {names.get(row.client_id) ?? t('Athlete')}
                    {row.location ? ` · ${row.location}` : ''}
                  </p>
                </div>
                <CompetitionGradeForm id={row.id} result={row.result} grade={row.grade} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="coming-up-title">
        <h2 id="coming-up-title" className={sectionTitleClass}>
          {t('Coming up')}
        </h2>
        {days.length === 0 ? (
          <EmptyState title={t('Nothing in the next four weeks')} body={t('Add a competition above, book a session from a client’s Sessions tab, or assign a workout or cardio.')} />
        ) : (
          <div className="space-y-4">
            {days.map((date) => (
              <section key={date} className="space-y-2" aria-label={date}>
                <h3 className="text-base font-semibold text-neutral-900">{date}</h3>
                <ul className={`${cardClass} divide-y divide-neutral-200 p-0`}>
                  {(byDay.get(date) ?? []).map((item) => (
                    <li key={`${item.kind}-${item.key}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                      <span className="text-neutral-900">
                        {item.kind === 'session' ? (
                          <>
                            <LocalTime iso={item.startsAt} /> {t('· {0} ({1} min){2}', t(item.title), item.minutes, item.status === 'done' ? ` ${t('· done')}` : '')}
                          </>
                        ) : item.kind === 'cardio' ? (
                          t('Cardio: {0} ({1} min)', t(item.title), item.minutes)
                        ) : item.kind === 'competition' ? (
                          t('Competition: {0}{1}{2}', t(item.title), item.location ? ` · ${item.location}` : '', item.grade === null ? '' : t(' · grade {0} of 10', item.grade))
                        ) : (
                          t('Workout: {0}', t(item.title))
                        )}
                      </span>
                      <Link href={`/coach/clients/${item.clientId}`} className={linkClass}>
                        {names.get(item.clientId) ?? t('Client')}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
