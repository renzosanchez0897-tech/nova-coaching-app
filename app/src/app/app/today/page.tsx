import { InstallHint } from '@/components/install-hint';
import { LocalDateRedirect } from '@/components/local-date-redirect';
import { CheckinCard } from '@/components/today/checkin-card';
import { DietDayCard } from '@/components/today/diet-day-card';
import { StepsCard } from '@/components/today/steps-card';
import { TodayHeader } from '@/components/today/today-header';
import { TodaySkeleton } from '@/components/today/today-skeleton';
import { WorkoutLogCard } from '@/components/today/workout-log-card';
import { loadDayDiet } from '@/lib/client-diet';
import { loadTodayData } from '@/lib/client-today';
import { isWeightUnit } from '@/lib/constants';
import { addDays, isIsoDate, weekStartOf } from '@/lib/dates';
import { requireClient, signedInFirstName } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { CardioCard, type ClientCardioRow } from './cardio-card';
import { getT } from '@/lib/language/server';

// Today, in the order the client uses it: the greeting, the day plan, the steps, the workout log, cardio, and the weekly
// check-in. Everything is read for the date the device shows, so it follows the client's own day.
export default async function TodayPage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const t = await getT();
  const viewer = await requireClient();
  const { date } = await searchParams;
  // The server cannot know the device's date, so a missing or bad date sends the browser here with its own date.
  if (!date || !isIsoDate(date)) return <LocalDateRedirect path="/app/today" fallback={<TodaySkeleton />} />;

  const supabase = await createClient();
  const [accountResult, cardioResult, data, firstName, diet] = await Promise.all([
    supabase.from('accounts').select('weight_unit').eq('id', viewer.accountId).single(),
    supabase
      .from('cardio_sessions')
      .select('id, name, kind, duration_minutes, intensity, notes, completed_at')
      .eq('assigned_on', date)
      .order('name'),
    loadTodayData(supabase, viewer.clientId, date),
    signedInFirstName(),
    loadDayDiet(supabase, viewer.clientId, date),
  ]);
  if (accountResult.error) throw accountResult.error;
  if (cardioResult.error) throw cardioResult.error;
  const unitValue = accountResult.data.weight_unit;
  if (!isWeightUnit(unitValue)) throw new Error('Account weight unit is not kg or lb.');
  const cardioSessions = (cardioResult.data ?? []) as ClientCardioRow[];

  return (
    <>
      <TodayHeader firstName={firstName} date={date} />

      {viewer.clientView ? null : <InstallHint />}

      <DietDayCard date={date} diet={diet} />

      <StepsCard date={date} yesterday={addDays(date, -1)} steps={data.steps} />

      <WorkoutLogCard unit={unitValue} workouts={data.workouts} next={data.nextWorkout} week={data.week} streak={data.workoutStreak} />

      <CardioCard sessions={cardioSessions} />

      <CheckinCard date={date} weekStart={weekStartOf(date)} checkin={data.checkin} />

      <p className="text-sm text-neutral-600">{t('Educational wellness tool, not medical advice.')}</p>
    </>
  );
}
