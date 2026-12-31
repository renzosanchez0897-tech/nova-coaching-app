import { notFound } from 'next/navigation';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { loadNotes } from '@/lib/clients/workspace';
import { isUuid } from '@/lib/input';
import { requireCoach } from '@/lib/session';
import { createClient } from '@/lib/supabase/server';
import { AddNoteForm, NoteSettingsForm } from './note-forms';
import { getT } from '@/lib/language/server';

// The coach's own notes about this client. Coach only: the client never sees them.
export default async function NotesPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  await requireCoach();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const notes = await loadNotes(await createClient(), id);

  return (
    <section className="space-y-6" aria-labelledby="notes-title">
      <div className="space-y-3">
        <h2 id="notes-title" className={sectionTitleClass}>
          {t('Notes')}
        </h2>
        <p className="text-sm text-neutral-700">{t('Only coaches see these notes.')}</p>
        <AddNoteForm clientId={id} />
      </div>

      {notes.length === 0 ? (
        <EmptyState title={t('No notes yet')} body={t('Notes the coach keeps about this client show here, pinned first.')} />
      ) : (
        <ul className="space-y-3">
          {notes.map((note) => (
            <li key={note.id} className={`${cardClass} space-y-2`}>
              <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-700">
                <time dateTime={note.log_date}>{note.log_date}</time>
                {note.pinned ? <Badge tone="accent">{t('Pinned')}</Badge> : null}
                {note.tags.map((tag) => (
                  <Badge key={tag} tone="neutral">
                    {tag}
                  </Badge>
                ))}
              </div>
              <p className="whitespace-pre-wrap text-sm text-neutral-900">{note.body}</p>
              <NoteSettingsForm key={`${note.pinned}|${note.tags.join('|')}`} clientId={id} note={note} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
