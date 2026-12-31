import { notFound } from 'next/navigation';
import { sectionTitleClass } from '@/components/styles';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { loadGoals } from '@/lib/clients/workspace';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { GoalForm } from './goal-forms';
import { getT } from '@/lib/language/server';

const STATUS: Record<'open' | 'done' | 'dropped', { label: string; tone: BadgeTone }> = {
  open: { label: 'Open', tone: 'accent' },
  done: { label: 'Done', tone: 'good' },
  dropped: { label: 'Dropped', tone: 'neutral' },
};

// The client's goals. Each goal has its own form to change it; the form at the top adds one.
export default async function GoalsPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const goals = await loadGoals(await createClient(), id);

  return (
    <section className="space-y-6" aria-labelledby="goals-title">
      <div className="space-y-3">
        <h2 id="goals-title" className={sectionTitleClass}>
          {t('Goals')}
        </h2>
        <GoalForm clientId={id} />
      </div>

      {goals.length === 0 ? (
        <EmptyState title={t('No goals yet')} body={t('Goals the coach sets with this client show here.')} />
      ) : (
        <ul className="space-y-3">
          {goals.map((goal) => (
            <li key={goal.id} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium text-neutral-900">{goal.title}</p>
                <Badge tone={STATUS[goal.status].tone}>{t(STATUS[goal.status].label)}</Badge>
              </div>
              <GoalForm key={`${goal.title}|${goal.target}|${goal.due_on}|${goal.status}`} clientId={id} goal={goal} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
