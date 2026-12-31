import { createHabit } from '@/app/_actions/habits';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { HabitForm } from './habit-form';
import { getT } from '@/lib/language/server';

type HabitRow = { id: string; name: string; description: string | null };

// The coach's habit library. Assign a habit to a client from the client's page.
export default async function HabitsPage() {
  const t = await getT();
  await requireCoach();
  const supabase = await createClient();
  const { data, error } = await supabase.from('habits').select('id, name, description').order('name');
  if (error) throw error;
  const habits = (data ?? []) as HabitRow[];

  return (
    <>
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold">{t('Habits')}</h1>
        <p className="text-sm text-neutral-700">
          {t('Your library of habits. Assign one to a client with dates. The client ticks it off each day. Educational wellness tool, not medical advice.')}
        </p>
        <div className={cardClass}>
          <h2 className={`${sectionTitleClass} mb-3`}>{t('Add a habit')}</h2>
          <HabitForm action={createHabit} />
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="library-title">
        <h2 id="library-title" className={sectionTitleClass}>
          {t('Library')}
        </h2>
        {habits.length === 0 ? (
          <p className="text-neutral-700">{t('No habits yet.')}</p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
            {habits.map((habit) => (
              <li key={habit.id} className="px-4 py-3">
                <p className="font-medium text-neutral-900">{habit.name}</p>
                {habit.description ? <p className="text-sm text-neutral-700">{habit.description}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
