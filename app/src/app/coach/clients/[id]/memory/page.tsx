import { notFound } from 'next/navigation';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { getT } from '@/lib/language/server';

type NoteRow = { id: string; body: string; tags: string[]; log_date: string };
type GoalRow = { id: string; title: string; target: string | null; due_on: string | null };

// What the app keeps in mind about this client: the notes the coaches pinned and the goals still open. The client never
// sees this page. It reads the same rows as the Notes and Goals tabs, so nothing is stored twice.
export default async function MemoryPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const [notesResult, goalsResult] = await Promise.all([
    supabase
      .from('client_coach_notes')
      .select('id, body, tags, log_date')
      .eq('client_id', id)
      .eq('pinned', true)
      .order('updated_at', { ascending: false })
      .limit(20),
    supabase
      .from('goals')
      .select('id, title, target, due_on')
      .eq('client_id', id)
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(20),
  ]);
  if (notesResult.error) throw notesResult.error;
  if (goalsResult.error) throw goalsResult.error;
  const notes = (notesResult.data ?? []) as NoteRow[];
  const goals = (goalsResult.data ?? []) as GoalRow[];

  return (
    <div className="space-y-8">
      <p className="text-sm text-neutral-700">
        {t('Pinned notes and open goals for this client. Notes are for the coaches only.')}
      </p>

      <section className="space-y-3" aria-labelledby="memory-notes-title">
        <h2 id="memory-notes-title" className={sectionTitleClass}>
          {t('Pinned notes')}
        </h2>
        {notes.length === 0 ? (
          <EmptyState title={t('No pinned notes')} body={t('Pin a note on the Notes tab and it shows here.')} />
        ) : (
          <ul className="space-y-3">
            {notes.map((note) => (
              <li key={note.id} className={cardClass}>
                <p className="whitespace-pre-line text-sm text-neutral-900">{note.body}</p>
                <p className="mt-2 text-xs text-neutral-600">
                  {note.log_date}
                  {note.tags.length > 0 ? ` · ${note.tags.join(', ')}` : ''}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3" aria-labelledby="memory-goals-title">
        <h2 id="memory-goals-title" className={sectionTitleClass}>
          {t('Open goals')}
        </h2>
        {goals.length === 0 ? (
          <EmptyState title={t('No open goals')} body={t('Goals the client is working toward show here until they are done or dropped.')} />
        ) : (
          <ul className="space-y-3">
            {goals.map((goal) => (
              <li key={goal.id} className={cardClass}>
                <p className="font-medium text-neutral-900">{goal.title}</p>
                {goal.target ? <p className="text-sm text-neutral-700">{t('Target: {0}', goal.target)}</p> : null}
                {goal.due_on ? <p className="text-sm text-neutral-700">{t('Due {0}', goal.due_on)}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
