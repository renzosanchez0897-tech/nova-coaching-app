import { removeCardioSession } from '@/app/_actions/cardio';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { EmptyState } from '@/components/ui/empty-state';
import { CARDIO_KIND_LABEL, type CardioKind } from '@/lib/cardio';
import { CardioForm } from './cardio-form';
import { useT } from '#language';

export type CardioRow = {
  id: string;
  name: string;
  kind: CardioKind;
  duration_minutes: number;
  intensity: string | null;
  assigned_on: string;
  completed_at: string | null;
};

// The cardio box on a client's page: the sessions the coach has assigned, and a form to assign another.
export function CardioBox({ clientId, sessions, today }: { clientId: string; sessions: CardioRow[]; today: string }) {
  const t = useT();
  return (
    <section className="space-y-3" aria-labelledby="cardio-title">
      <h2 id="cardio-title" className={sectionTitleClass}>
        {t('Cardio')}
      </h2>
      <div className={`${cardClass} space-y-4`}>
        {sessions.length === 0 ? (
          <EmptyState title={t('No cardio yet')} body={t('Add a session below. The client sees it on Today.')} />
        ) : (
          <ul className="divide-y divide-neutral-200">
            {sessions.map((session) => (
              <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="space-y-1">
                  <p className="font-semibold text-neutral-900">{session.name}</p>
                  <p className="text-sm text-neutral-700">
                    {t('{0} · {1} · {2} min{3} · {4}', session.assigned_on, t(CARDIO_KIND_LABEL[session.kind]), session.duration_minutes, session.intensity ? ` · ${t(session.intensity)}` : '', session.completed_at ? t('Done') : t('Not done yet'))}
                  </p>
                </div>
                <form action={removeCardioSession}>
                  <input type="hidden" name="clientId" value={clientId} />
                  <input type="hidden" name="id" value={session.id} />
                  <button type="submit" className="min-h-11 text-sm font-medium text-red-800 underline">
                    {t('Remove')}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
        <div className="border-t border-neutral-200 pt-4">
          <CardioForm clientId={clientId} today={today} />
        </div>
      </div>
    </section>
  );
}
