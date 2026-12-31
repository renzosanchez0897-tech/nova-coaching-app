import { AvatarButton } from '@/components/client-app/avatar-button';
import { Hero } from '@/components/client-app/hero';
import {
  DisclaimerCard,
  NextUpCard,
  ProgressCards,
  StatsGrid,
  TodayListCard,
  YourWeekCard,
} from '@/components/client-app/home-sections';
import { TimeGreeting } from '@/components/client-app/motion';
import { TabSkeleton } from '@/components/client-app/skeleton';
import { StepsCard } from '@/components/client-app/steps-card';
import { LocalDateRedirect } from '@/components/local-date-redirect';
import { homeDateLabel } from '@/lib/client-home';
import { loadAvatarUrl } from '@/lib/client-avatar';
import { loadHome } from '@/lib/client-home-data';
import { isIsoDate } from '@/lib/dates';
import { requireClient, signedInFirstName } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

export async function generateMetadata() {
  const t = await getT();
  return { title: t('Home') };
}

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  return (words[0][0] + (words.length > 1 ? words[words.length - 1][0] : '')).toUpperCase();
}

// Home: the greeting with the client's own photo (tap it to add or change it), what is next, the week at a glance,
// steps, the places to go today, progress, the coach's stats and the disclaimer. Everything is read for the device's own date.
export default async function HomePage({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const t = await getT();
  const viewer = await requireClient();
  const { date } = await searchParams;
  if (!date || !isIsoDate(date)) return <LocalDateRedirect path="/app/home" fallback={<TabSkeleton />} />;

  const supabase = await createClient();
  const [data, profileResult, greetingName, avatarUrl] = await Promise.all([
    loadHome(supabase, viewer, date),
    viewer.clientView
      ? { data: { display_name: viewer.clientView.name }, error: null }
      : supabase.from('profiles').select('display_name').eq('user_id', viewer.userId).maybeSingle(),
    signedInFirstName(),
    loadAvatarUrl(supabase, viewer.accountId, viewer.clientId),
  ]);
  if (profileResult.error) throw profileResult.error;
  const firstName = greetingName ?? 'there';
  const fullName = (profileResult.data as { display_name: string } | null)?.display_name ?? greetingName ?? '';

  return (
    <>
      <Hero
        overlap
        eyebrow={t(homeDateLabel(date))}
        title={
          <span className="font-semibold tracking-tight">
            <TimeGreeting />,
            <br />
            <span className="text-[#5eead4]">{firstName}</span>
          </span>
        }
        subtitle={t('A few small actions today keep your momentum going.')}
        aside={<AvatarButton initialUrl={avatarUrl} initials={initialsOf(fullName)} />}
      />
      <NextUpCard data={data} />
      <YourWeekCard data={data} />
      <StepsCard date={date} goal={data.steps.goal} today={data.steps.today} days={data.steps.days} />
      <TodayListCard data={data} />
      <ProgressCards data={data} />
      <StatsGrid data={data} />
      <DisclaimerCard />
    </>
  );
}
