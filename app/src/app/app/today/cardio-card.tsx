import { setCardioDone } from '@/app/app/_actions/cardio';
import { cardClass, sectionTitleClass } from '@/components/styles';
import { CARDIO_KIND_LABEL, type CardioKind } from '@/lib/cardio';
import { useT } from '#language';

export type ClientCardioRow = {
  id: string;
  name: string;
  kind: CardioKind;
  duration_minutes: number;
  intensity: string | null;
  notes: string | null;
  completed_at: string | null;
};

// The Cardio box on Today: this day's cardio sessions from the coach, each one tick away from done.
export function CardioCard({ sessions }: { sessions: ClientCardioRow[] }) {
  const t = useT();
  if (sessions.length === 0) return null;
  return (
    <section className={`${cardClass} space-y-4`} aria-labelledby="cardio-title">
      <h2 id="cardio-title" className={sectionTitleClass}>
        {t('Cardio')}
      </h2>
      <ul className="divide-y divide-neutral-200">
        {sessions.map((session) => (
          <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="space-y-1">
              <p className="font-semibold text-neutral-900">{session.name}</p>
              <p className="text-sm text-neutral-700">
                {t('{0} · {1} min{2}', t(CARDIO_KIND_LABEL[session.kind]), session.duration_minutes, session.intensity ? ` · ${t(session.intensity)}` : '')}
              </p>
              {session.notes ? <p className="text-sm text-neutral-700">{session.notes}</p> : null}
            </div>
            <form action={setCardioDone}>
              <input type="hidden" name="id" value={session.id} />
              <button
                type="submit"
                name="done"
                value={session.completed_at ? '' : 'yes'}
                className="min-h-11 rounded-md border border-neutral-300 px-4 text-sm font-medium"
              >
                {session.completed_at ? t('Mark not done') : t('Mark done')}
              </button>
            </form>
          </li>
        ))}
      </ul>
    </section>
  );
}
