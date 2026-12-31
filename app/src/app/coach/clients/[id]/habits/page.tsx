import { notFound } from 'next/navigation';
import { endHabitAssignment } from '@/app/_actions/habits';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { AssignHabitForm, type HabitChoice } from '../assign-habit-form';
import { EndAssignmentForm } from '../end-assignment-form';
import { getT } from '@/lib/language/server';

type HabitAssignmentRow = { id: string; starts_on: string; ends_on: string | null; habits: { name: string } | null };

// The habits assigned to this client, and the form to assign one. The logs of the last 14 days are on the Supplements tab.
export default async function HabitsPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const [assignmentsResult, libraryResult] = await Promise.all([
    supabase
      .from('habit_assignments')
      .select('id, starts_on, ends_on, habits(name)')
      .eq('client_id', id)
      .order('starts_on', { ascending: false }),
    supabase.from('habits').select('id, name').order('name'),
  ]);
  if (assignmentsResult.error) throw assignmentsResult.error;
  if (libraryResult.error) throw libraryResult.error;
  const assignments = (assignmentsResult.data ?? []) as unknown as HabitAssignmentRow[];
  const habits = (libraryResult.data ?? []) as HabitChoice[];

  return (
    <>
      <section className="space-y-3" aria-labelledby="assign-habit-title">
        <h2 id="assign-habit-title" className={sectionTitleClass}>
          {t('Assign a habit')}
        </h2>
        <p className="text-sm text-neutral-700">{t('Educational wellness tool, not medical advice.')}</p>
        <div className={cardClass}>
          <AssignHabitForm clientId={id} habits={habits} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="habits-title">
        <h2 id="habits-title" className={sectionTitleClass}>
          {t('Assigned habits')}
        </h2>
        {assignments.length === 0 ? (
          <p className="text-neutral-700">{t('No habits assigned yet.')}</p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
            {assignments.map((row) => (
              <li key={row.id} className="space-y-3 px-4 py-3">
                <div>
                  <p className="font-medium text-neutral-900">{row.habits?.name ?? t('Habit')}</p>
                  <p className="text-sm text-neutral-700">
                    {t('From {0}{1}', row.starts_on, row.ends_on ? t(' to {0}', row.ends_on) : t(', open-ended'))}
                  </p>
                </div>
                <EndAssignmentForm
                  action={endHabitAssignment}
                  assignmentId={row.id}
                  clientId={id}
                  startsOn={row.starts_on}
                  endsOn={row.ends_on}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
